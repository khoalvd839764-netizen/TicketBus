"""BUG-019 tests: LIST mode (không còn EXACT_TIMES), sắp lại valid_to cả chuỗi phiên bản, nhập CSV có xem trước & báo lỗi từng dòng."""
from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import pytest
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import (
    CreateTimetableBody,
    GenerateShiftsBody,
    ImportTimetablesCsvBody,
    UpdateTimetableBody,
)


def _mk_company(conn, suffix: str) -> uuid.UUID:
    cid = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO transport_companies (id, name, business_code, address, legal_representative, license_no, license_issued_at, license_issuer, license_document_url, status) "
            "VALUES (:id, :n, :bc, 'HCM', 'Rep', :ln, '2025-01-01', 'So GTVT', 'doc.pdf', 'ACTIVE')"
        ),
        {"id": cid, "n": f"DV {suffix}", "bc": f"BC-{suffix}-{cid.hex[:6]}", "ln": f"LN-{suffix}-{cid.hex[:6]}"},
    )
    return cid


def _mk_user(conn, company_id: uuid.UUID | None, role: str, scope: str | None = None) -> uuid.UUID:
    uid = uuid.uuid4()
    uhex = uid.hex[:8]
    conn.execute(
        text(
            "INSERT INTO users (id, phone, username, full_name, company_id, status) "
            "VALUES (:id, :p, :un, :fn, :cid, 'ACTIVE')"
        ),
        {"id": uid, "p": f"097{int(uhex, 16) % 10000000:07d}", "un": f"u_{uhex}", "fn": f"User {uhex}", "cid": company_id},
    )
    conn.execute(
        text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"),
        {"u": uid, "r": role, "s": scope},
    )
    return uid


def _mk_route(conn, company_id: uuid.UUID, ref: str) -> uuid.UUID:
    rid = uuid.uuid4()
    fg_id = uuid.uuid4()
    conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"), {"id": fg_id, "n": f"FG-{rid.hex[:6]}"})
    conn.execute(
        text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:id, 'HCMC', :ref, :n, :c)"),
        {"id": rid, "ref": ref, "n": f"Tuyen {ref}", "c": company_id},
    )
    conn.execute(
        text(
            "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) "
            "VALUES (:id, :r, :fg, 'FLAT', '2025-01-01')"
        ),
        {"id": uuid.uuid4(), "r": rid, "fg": fg_id},
    )
    return rid


def _scope(uid: uuid.UUID, roles: set[str], company_id: uuid.UUID | None = None) -> DataScope:
    return DataScope(
        user_id=uid,
        session_id=uuid.uuid4(),
        client="WEB_ADMIN",
        roles=frozenset(roles),
        company_id=company_id,
        global_access=company_id is None,
    )


def _next_weekday(min_days_ahead: int = 3) -> date:
    d = date.today() + timedelta(days=min_days_ahead)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def _assert_no_overlap(db: Session, route_id: uuid.UUID, direction: str = "OUT", day_type: str = "WEEKDAY") -> list[dict]:
    rows = db.execute(
        text(
            "SELECT id, valid_from, valid_to FROM timetables "
            "WHERE route_id = :rid AND direction = :dir AND day_type = :dt "
            "ORDER BY valid_from ASC"
        ),
        {"rid": route_id, "dir": direction, "dt": day_type},
    ).mappings().all()
    for i in range(len(rows) - 1):
        vt = rows[i]["valid_to"]
        next_vf = rows[i + 1]["valid_from"]
        assert vt is not None, f"Phiên bản {rows[i]['id']} có valid_to NULL trước phiên bản kế tiếp"
        assert vt < next_vf, f"Khoảng ngày chồng nhau: {rows[i]['valid_from']}..{vt} vs {next_vf}"
    return [dict(r) for r in rows]


def test_list_mode_create_and_generate_shifts():
    engine = get_app_engine()
    with Session(engine) as db:
        cid = _mk_company(db, "list")
        ops_id = _mk_user(db, None, "MANAGER", "CENTER_OPS")
        mgr_id = _mk_user(db, cid, "MANAGER", "COMPANY")
        rid = _mk_route(db, cid, f"L{uuid.uuid4().hex[:4]}")
        db.commit()

        ops_scope = _scope(ops_id, {"MANAGER:CENTER_OPS"})
        mgr_scope = _scope(mgr_id, {"MANAGER:COMPANY"}, company_id=cid)
        svc = Be09Service(db)
        vf = _next_weekday(2)

        # EXACT_TIMES đã bị bỏ hẳn
        with pytest.raises(ValidationError):
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="EXACT_TIMES",  # type: ignore[arg-type]
                departure_times=["06:00"],
                duration_min=45,
                valid_from=vf,
            )

        tt = svc.create_timetable(
            ops_scope,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["06:00", "07:15", "06:30", "07:15"],
                duration_min=45,
                valid_from=vf,
            ),
        )
        assert tt["mode"] == "LIST"
        assert tt["trips_count"] == 3
        trips = svc.list_timetable_trips(uuid.UUID(tt["id"]))["items"]
        assert [t["departure_time"] for t in trips] == ["06:00", "06:30", "07:15"]
        assert [t["arrival_time"] for t in trips] == ["06:45", "07:15", "08:00"]

        # Thêm xe hoạt động còn hạn phù hiệu trước khi sinh ca
        p1 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        p2 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        for plate in (p1, p2):
            db.execute(
                text(
                    "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
                    "VALUES (:id, :cid, :plate, 40, :bno, :exp, 'ACTIVE')"
                ),
                {"id": uuid.uuid4(), "cid": cid, "plate": plate, "bno": f"PH-{plate}", "exp": vf + timedelta(days=365)},
            )
        db.commit()

        # Sinh ca đúng từ lịch LIST
        gen = svc.generate_shifts_from_timetable(
            mgr_scope,
            GenerateShiftsBody(
                route_id=rid,
                work_date=vf,
                num_vehicles=2,
                vehicle_plates=[p1, p2],
            ),
        )
        assert sum(s["planned_trip_count"] for s in gen["items"]) == 3

        # Lịch đã sinh ca thì không sửa/xóa được (409 TIMETABLE_IN_USE)
        with pytest.raises(ProblemException) as exc_upd:
            svc.update_timetable(ops_scope, uuid.UUID(tt["id"]), UpdateTimetableBody(duration_min=50))
        assert exc_upd.value.code == "TIMETABLE_IN_USE"

        with pytest.raises(ProblemException) as exc_del:
            svc.delete_timetable(ops_scope, uuid.UUID(tt["id"]))
        assert exc_del.value.code == "TIMETABLE_IN_USE"


def test_update_and_delete_future_vs_active_timetable():
    engine = get_app_engine()
    with Session(engine) as db:
        cid = _mk_company(db, "upddel")
        ops_id = _mk_user(db, None, "MANAGER", "CENTER_OPS")
        rid = _mk_route(db, cid, f"U{uuid.uuid4().hex[:4]}")
        db.commit()

        ops_scope = _scope(ops_id, {"MANAGER:CENTER_OPS"})
        svc = Be09Service(db)
        vf1 = date.today() + timedelta(days=5)
        vf2 = date.today() + timedelta(days=10)

        t1 = svc.create_timetable(
            ops_scope,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="HEADWAY",
                headway_rules={"first_time": "06:00", "last_time": "08:00", "headway_min": 60, "duration_min": 40, "peak_ranges": []},
                duration_min=40,
                valid_from=vf1,
            ),
        )
        t2 = svc.create_timetable(
            ops_scope,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["06:00", "07:00"],
                duration_min=45,
                valid_from=vf2,
            ),
        )
        # t1 bị đóng vào vf2 - 1
        t1_vt = db.execute(text("SELECT valid_to FROM timetables WHERE id = :id"), {"id": uuid.UUID(t1["id"])}).scalar_one()
        assert t1_vt == vf2 - timedelta(days=1)

        # Sửa t2 (chưa hiệu lực, chưa sinh ca) thành công
        t2_upd = svc.update_timetable(
            ops_scope,
            uuid.UUID(t2["id"]),
            UpdateTimetableBody(
                mode="LIST",
                departure_times=["06:00", "06:30", "07:00", "07:30"],
                duration_min=50,
            ),
        )
        assert t2_upd["trips_count"] == 4
        assert t2_upd["headway_rules"]["duration_min"] == 50

        # Xóa t2 -> mở lại valid_to cho t1 thành NULL
        res_del = svc.delete_timetable(ops_scope, uuid.UUID(t2["id"]))
        assert res_del["deleted"] is True
        t1_vt_after = db.execute(text("SELECT valid_to FROM timetables WHERE id = :id"), {"id": uuid.UUID(t1["id"])}).scalar_one()
        assert t1_vt_after is None

        # Ép t1 về quá khứ (đang hiệu lực) -> sửa/xóa phải báo 409 TIMETABLE_ACTIVE
        db.execute(
            text("UPDATE timetables SET valid_from = :d WHERE id = :id"),
            {"d": date.today() - timedelta(days=1), "id": uuid.UUID(t1["id"])},
        )
        db.commit()

        with pytest.raises(ProblemException) as exc1:
            svc.update_timetable(ops_scope, uuid.UUID(t1["id"]), UpdateTimetableBody(duration_min=55))
        assert exc1.value.code == "TIMETABLE_ACTIVE"

        with pytest.raises(ProblemException) as exc2:
            svc.delete_timetable(ops_scope, uuid.UUID(t1["id"]))
        assert exc2.value.code == "TIMETABLE_ACTIVE"


def test_csv_import_preview_errors_and_commit():
    engine = get_app_engine()
    with Session(engine) as db:
        cid = _mk_company(db, "csv")
        ops_id = _mk_user(db, None, "MANAGER", "CENTER_OPS")
        ref = f"C{uuid.uuid4().hex[:4]}"
        rid = _mk_route(db, cid, ref)
        db.commit()

        ops_scope = _scope(ops_id, {"MANAGER:CENTER_OPS"})
        svc = Be09Service(db)
        vf1 = (date.today() + timedelta(days=4)).isoformat()
        vf2 = (date.today() + timedelta(days=10)).isoformat()
        past = date.today().isoformat()

        # CSV có 2 dòng hợp lệ, 1 dòng sai ngày hiệu lực, 1 dòng trùng trong file, 1 dòng EXACT_TIMES cũ bị từ chối
        bad_csv = "\n".join(
            [
                "route_ref,direction,day_type,mode,first_time,last_time,headway_min,peak_headway_min,peak_ranges,departure_times,duration_min,valid_from",
                f"{ref},OUT,WEEKDAY,HEADWAY,06:00,08:00,30,,,,45,{vf1}",
                f"{ref},BACK,WEEKDAY,LIST,,,,,,06:00;06:45;07:30,50,{vf2}",
                f"{ref},OUT,SATURDAY,HEADWAY,06:00,08:00,30,,,,45,{past}",
                f"{ref},OUT,WEEKDAY,HEADWAY,06:00,08:00,30,,,,45,{vf1}",
                f"{ref},BACK,SATURDAY,EXACT_TIMES,,,,,,06:00;07:00,50,{vf2}",
            ]
        )
        preview = svc.import_timetables_csv(ops_scope, ImportTimetablesCsvBody(csv_text=bad_csv, dry_run=True))
        assert preview["dry_run"] is True
        assert preview["total"] == 5
        assert preview["valid_count"] == 2
        assert preview["error_count"] == 3
        assert preview["items"][2]["error_code"] == "EFFECTIVE_DATE_INVALID"
        assert preview["items"][3]["error_code"] == "TIMETABLE_EXISTS"
        assert preview["items"][4]["error_code"] == "VALIDATION_ERROR"

        # Nhập thật khi còn lỗi -> từ chối, không ghi dòng nào
        with pytest.raises(ProblemException) as exc:
            svc.import_timetables_csv(ops_scope, ImportTimetablesCsvBody(csv_text=bad_csv, dry_run=False))
        assert exc.value.code == "CSV_IMPORT_INVALID"
        cnt_before = db.execute(text("SELECT COUNT(*) FROM timetables WHERE route_id = :r"), {"r": rid}).scalar_one()
        assert cnt_before == 0

        # CSV sạch -> nhập thành công cả HEADWAY & LIST, versioning đúng
        good_csv = "\n".join(
            [
                "route_ref,direction,day_type,mode,first_time,last_time,headway_min,peak_headway_min,peak_ranges,departure_times,duration_min,valid_from",
                f"{ref},OUT,WEEKDAY,HEADWAY,06:00,08:00,30,,,,45,{vf1}",
                f"{ref},OUT,WEEKDAY,LIST,,,,,,06:00;06:45;07:30,50,{vf2}",
            ]
        )
        imported = svc.import_timetables_csv(ops_scope, ImportTimetablesCsvBody(csv_text=good_csv, dry_run=False))
        assert imported["dry_run"] is False
        assert imported["created_count"] == 2
        assert imported["error_count"] == 0

        rows = db.execute(
            text("SELECT mode, valid_from, valid_to FROM timetables WHERE route_id = :r ORDER BY valid_from ASC"),
            {"r": rid},
        ).mappings().all()
        assert len(rows) == 2
        assert rows[0]["mode"] == "HEADWAY"
        assert rows[0]["valid_to"] == date.fromisoformat(vf2) - timedelta(days=1)
        assert rows[1]["mode"] == "LIST"
        assert rows[1]["valid_to"] is None


def test_version_chain_move_delete_insert_and_gap():
    engine = get_app_engine()
    with Session(engine) as db:
        cid = _mk_company(db, "chain")
        ops_id = _mk_user(db, None, "MANAGER", "CENTER_OPS")
        rid = _mk_route(db, cid, f"V{uuid.uuid4().hex[:4]}")
        db.commit()

        ops_scope = _scope(ops_id, {"MANAGER:CENTER_OPS"})
        svc = Be09Service(db)
        base = date.today() + timedelta(days=20)
        d_feb = base
        d_mar = base + timedelta(days=30)
        d_apr = base + timedelta(days=60)
        d_before_feb = base - timedelta(days=5)
        d_after_mar = base + timedelta(days=45)
        d_mid = base + timedelta(days=15)

        t_feb = svc.create_timetable(
            ops_scope,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["06:00", "07:00"],
                duration_min=40,
                valid_from=d_feb,
            ),
        )
        t_mar = svc.create_timetable(
            ops_scope,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["06:30", "07:30"],
                duration_min=40,
                valid_from=d_mar,
            ),
        )
        rows = _assert_no_overlap(db, rid)
        assert [(r["valid_from"], r["valid_to"]) for r in rows] == [
            (d_feb, d_mar - timedelta(days=1)),
            (d_mar, None),
        ]

        # 1. Dời bản tháng 3 về trước bản tháng 2
        upd = svc.update_timetable(
            ops_scope,
            uuid.UUID(t_mar["id"]),
            UpdateTimetableBody(valid_from=d_before_feb),
        )
        assert upd["valid_to"] == (d_feb - timedelta(days=1)).isoformat()
        rows = _assert_no_overlap(db, rid)
        assert [(r["id"], r["valid_from"], r["valid_to"]) for r in rows] == [
            (uuid.UUID(t_mar["id"]), d_before_feb, d_feb - timedelta(days=1)),
            (uuid.UUID(t_feb["id"]), d_feb, None),
        ]

        # 2. Dời ngược lại: bản tháng 2 về sau (tới d_after_mar)
        upd2 = svc.update_timetable(
            ops_scope,
            uuid.UUID(t_feb["id"]),
            UpdateTimetableBody(valid_from=d_after_mar),
        )
        assert upd2["valid_to"] is None
        rows = _assert_no_overlap(db, rid)
        assert [(r["id"], r["valid_from"], r["valid_to"]) for r in rows] == [
            (uuid.UUID(t_mar["id"]), d_before_feb, d_after_mar - timedelta(days=1)),
            (uuid.UUID(t_feb["id"]), d_after_mar, None),
        ]

        # 3. Chèn bản giữa (d_mid)
        t_mid = svc.create_timetable(
            ops_scope,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["08:00"],
                duration_min=35,
                valid_from=d_mid,
            ),
        )
        rows = _assert_no_overlap(db, rid)
        assert [(r["valid_from"], r["valid_to"]) for r in rows] == [
            (d_before_feb, d_mid - timedelta(days=1)),
            (d_mid, d_after_mar - timedelta(days=1)),
            (d_after_mar, None),
        ]

        # 4. Xóa bản giữa (t_mid)
        svc.delete_timetable(ops_scope, uuid.UUID(t_mid["id"]))
        rows = _assert_no_overlap(db, rid)
        assert [(r["valid_from"], r["valid_to"]) for r in rows] == [
            (d_before_feb, d_after_mar - timedelta(days=1)),
            (d_after_mar, None),
        ]

        # 5. Giữ nguyên khoảng trống có chủ ý của dữ liệu cũ
        gap_end = d_feb - timedelta(days=1)
        db.execute(
            text("UPDATE timetables SET valid_to = :vt WHERE id = :id"),
            {"vt": gap_end, "id": uuid.UUID(t_mar["id"])},
        )
        db.commit()
        svc.create_timetable(
            ops_scope,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["09:00"],
                duration_min=30,
                valid_from=d_apr,
            ),
        )
        rows = _assert_no_overlap(db, rid)
        assert [(r["valid_from"], r["valid_to"]) for r in rows] == [
            (d_before_feb, gap_end),
            (d_after_mar, d_apr - timedelta(days=1)),
            (d_apr, None),
        ]


def test_concurrent_chain_operations_no_overlap():
    engine = get_app_engine()
    with Session(engine) as db:
        cid = _mk_company(db, "conc")
        ops_id = _mk_user(db, None, "MANAGER", "CENTER_OPS")
        rid = _mk_route(db, cid, f"K{uuid.uuid4().hex[:4]}")
        db.commit()

    ops_scope = _scope(ops_id, {"MANAGER:CENTER_OPS"})
    d1 = date.today() + timedelta(days=10)
    d2 = date.today() + timedelta(days=20)
    d3 = date.today() + timedelta(days=30)

    def _create(vf: date) -> str:
        with Session(engine) as s:
            res = Be09Service(s).create_timetable(
                ops_scope,
                CreateTimetableBody(
                    route_id=rid,
                    direction="OUT",
                    day_type="WEEKDAY",
                    mode="LIST",
                    departure_times=["06:00", "07:00"],
                    duration_min=40,
                    valid_from=vf,
                ),
            )
            return res["id"]

    with ThreadPoolExecutor(max_workers=3) as pool:
        ids = list(pool.map(_create, [d3, d1, d2]))

    assert len(set(ids)) == 3
    with Session(engine) as db:
        rows = _assert_no_overlap(db, rid)
        assert [(r["valid_from"], r["valid_to"]) for r in rows] == [
            (d1, d2 - timedelta(days=1)),
            (d2, d3 - timedelta(days=1)),
            (d3, None),
        ]
