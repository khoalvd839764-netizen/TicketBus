"""Kiểm thử C3 (Lịch chạy: ngày hiệu lực, khóa trùng đồng thời, ca bị ảnh hưởng) và C4 (Bậc số trạm, khung giờ)."""
from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope, RoleGrant
from app.modules.reporting.application.be08_service import Be08Service
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import CreateTimetableBody, GenerateShiftsBody

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


def _scope(
    uid: uuid.UUID,
    roles: set[str],
    company_id: uuid.UUID | None = None,
    global_access: bool = False,
) -> DataScope:
    return DataScope(
        user_id=uid,
        session_id=uuid.uuid4(),
        client="admin",
        roles=tuple(RoleGrant(*r.split(":", 1)) for r in roles),
        company_id=company_id,
        global_access=global_access,
    )


def _setup_route_and_users():
    today = datetime.now(VN_TZ).date()
    with get_app_engine().begin() as conn:
        cid = uuid.uuid4()
        bc = f"039{uuid.uuid4().hex[:7]}"
        conn.execute(
            text(
                "INSERT INTO transport_companies "
                "(id, name, business_code, address, legal_representative, license_no, license_issued_at, license_issuer, license_document_url, status) "
                "VALUES (:i, :n, :bc, 'TP.HCM', 'Nguoi dai dien', :lic, '2025-01-01', 'So GTVT', 'company_licenses/test.png', 'ACTIVE')"
            ),
            {"i": cid, "n": f"DV C34 {bc[-4:]}", "bc": bc, "lic": f"GP-{bc[-5:]}"},
        )
        ops = uuid.uuid4()
        admin = uuid.uuid4()
        mgr = uuid.uuid4()
        for uid, role, sc, comp in [
            (ops, "MANAGER", "CENTER_OPS", None),
            (admin, "ADMIN", None, None),
            (mgr, "MANAGER", "COMPANY", cid),
        ]:
            conn.execute(
                text(
                    "INSERT INTO users (id, phone, username, full_name, company_id, status) "
                    "VALUES (:i, :p, :u, :f, :c, 'ACTIVE')"
                ),
                {
                    "i": uid,
                    "p": f"094{int(uid.hex[:7], 16) % 10000000:07d}",
                    "u": f"c34_{uid.hex[:8]}",
                    "f": f"C34 {role}",
                    "c": comp,
                },
            )
            conn.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"),
                {"u": uid, "r": role, "s": sc},
            )
        fg = uuid.uuid4()
        conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:i, :n)"), {"i": fg, "n": f"FG-C34-{fg.hex[:6]}"})
        conn.execute(
            text("INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from) VALUES (:i, :f, 7000, '2025-01-01')"),
            {"i": uuid.uuid4(), "f": fg},
        )
        rid = uuid.uuid4()
        conn.execute(
            text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:i, 'HCMC', :r, 'Tuyen C34', :c)"),
            {"i": rid, "r": f"C3{rid.hex[:3]}", "c": cid},
        )
        conn.execute(
            text(
                "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) "
                "VALUES (:i, :r, :f, 'STOP_COUNT', '2025-01-01')"
            ),
            {"i": uuid.uuid4(), "r": rid, "f": fg},
        )
        plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
        conn.execute(
            text(
                "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
                "VALUES (:i, :c, :p, 40, :b, :exp, 'ACTIVE')"
            ),
            {"i": uuid.uuid4(), "c": cid, "p": plate, "b": f"PH-{rid.hex[:5]}", "exp": today + timedelta(days=365)},
        )
    return cid, ops, admin, mgr, fg, rid, plate, today


def test_c3_valid_from_must_be_after_today_and_duration_required():
    _, ops, _, _, _, rid, _, today = _setup_route_and_users()
    sc = _scope(ops, {"MANAGER:CENTER_OPS"}, global_access=True)

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        for bad_date in (today, today - timedelta(days=1)):
            with pytest.raises(ProblemException) as exc:
                svc.create_timetable(
                    sc,
                    CreateTimetableBody(
                        route_id=rid,
                        direction="OUT",
                        day_type="WEEKDAY",
                        mode="HEADWAY",
                        headway_rules={"first_time": "06:00", "last_time": "08:00", "headway_min": 30},
                        duration_min=45,
                        valid_from=bad_date,
                    ),
                )
            assert exc.value.status == 422 and exc.value.code == "EFFECTIVE_DATE_INVALID"

        with pytest.raises(ProblemException) as exc:
            svc.create_timetable(
                sc,
                CreateTimetableBody(
                    route_id=rid,
                    direction="OUT",
                    day_type="WEEKDAY",
                    mode="HEADWAY",
                    headway_rules={"first_time": "06:00", "last_time": "08:00", "headway_min": 30},
                    valid_from=today + timedelta(days=2),
                ),
            )
        assert exc.value.status == 422 and exc.value.code == "VALIDATION_ERROR"


def test_c3_concurrent_create_timetable_only_one_succeeds():
    _, ops, _, _, _, rid, _, today = _setup_route_and_users()
    sc = _scope(ops, {"MANAGER:CENTER_OPS"}, global_access=True)
    vf = today + timedelta(days=5)

    def _call(_idx: int):
        with Session(get_app_engine()) as db:
            try:
                res = Be09Service(db).create_timetable(
                    sc,
                    CreateTimetableBody(
                        route_id=rid,
                        direction="OUT",
                        day_type="WEEKDAY",
                        mode="HEADWAY",
                        headway_rules={
                            "first_time": "06:00",
                            "last_time": "08:00",
                            "headway_min": 30,
                            "peak_headway_min": 15,
                            "peak_ranges": [["06:30", "07:30"]],
                        },
                        duration_min=45,
                        valid_from=vf,
                    ),
                )
                return ("OK", res["id"], res["trips_count"])
            except ProblemException as exc:
                return ("ERR", exc.status, exc.code)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(_call, [0, 1]))

    oks = [r for r in results if r[0] == "OK"]
    errs = [r for r in results if r[0] == "ERR"]
    assert len(oks) == 1
    assert len(errs) == 1 and errs[0] == ("ERR", 409, "TIMETABLE_EXISTS")
    # 06:00, 06:30, 06:45, 07:00, 07:15, 07:30, 07:45 = 7 chuyến
    assert oks[0][2] == 7

    with get_app_engine().connect() as conn:
        cnt = conn.execute(
            text(
                "SELECT COUNT(*) FROM timetables "
                "WHERE route_id = :r AND direction = 'OUT' AND day_type = 'WEEKDAY' AND valid_from = :vf"
            ),
            {"r": rid, "vf": vf},
        ).scalar_one()
    assert cnt == 1


def test_c3_new_timetable_reports_affected_shift_dates_without_modifying_shifts():
    cid, ops, _, mgr, _, rid, plate, today = _setup_route_and_users()
    sc_ops = _scope(ops, {"MANAGER:CENTER_OPS"}, global_access=True)
    sc_mgr = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)
    # Next Monday >= today + 7
    work_day = today + timedelta(days=(7 - today.weekday()) % 7 + 7)

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        svc.create_timetable(
            sc_ops,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["06:00", "07:00"],
                duration_min=45,
                valid_from=today + timedelta(days=1),
            ),
        )
        gen = svc.generate_shifts_from_timetable(
            sc_mgr,
            GenerateShiftsBody(route_id=rid, work_date=work_day, num_vehicles=1, vehicle_plates=[plate]),
        )
        sa_id = gen["items"][0]["id"]
        assert gen["items"][0]["planned_trip_count"] == 2

        # Tạo lịch mới có hiệu lực từ trước work_day -> phải liệt kê work_day và không tự sửa ca đã sinh
        created = svc.create_timetable(
            sc_ops,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="LIST",
                departure_times=["06:15", "07:15", "08:15"],
                duration_min=50,
                valid_from=today + timedelta(days=3),
            ),
        )
        assert work_day.isoformat() in created["affected_shift_dates"]

    with get_app_engine().connect() as conn:
        cnt = conn.execute(
            text("SELECT COUNT(*) FROM shift_assignment_trips WHERE shift_assignment_id = :id"),
            {"id": uuid.UUID(sa_id)},
        ).scalar_one()
    assert cnt == 2  # Ca cũ giữ nguyên, không bị đổi


def test_c4_stop_bands_gap_overlap_and_time_bands_overlap_validated_on_server():
    _, ops, admin, _, fg, _, _, today = _setup_route_and_users()
    sc_ops = _scope(ops, {"MANAGER:CENTER_OPS"}, global_access=True)
    sc_admin = _scope(admin, {"ADMIN"}, global_access=True)
    eff = today + timedelta(days=20)

    with Session(get_app_engine()) as db:
        svc = Be08Service(db)
        # Bậc trạm bị hở, không bắt đầu từ 1, chồng nhau, hoặc bậc cuối bị chặn
        bad_stop_bands = [
            [{"from_stops": 2, "to_stops": None, "fare": 7000}],
            [{"from_stops": 1, "to_stops": 3, "fare": 5000}, {"from_stops": 5, "to_stops": None, "fare": 9000}],
            [{"from_stops": 1, "to_stops": 5, "fare": 5000}, {"from_stops": 5, "to_stops": None, "fare": 9000}],
            [{"from_stops": 1, "to_stops": 5, "fare": 5000}],
        ]
        for bands in bad_stop_bands:
            with pytest.raises(ProblemException) as exc:
                svc.create_change_request(
                    sc_ops,
                    kind="FARE",
                    target_key=f"fare_stop_bands:{fg}",
                    company_id=None,
                    after={"bands": bands},
                    reason="Kiem bac tram",
                    decision_no="QD-C4-1",
                    effective_from=eff,
                    submit=True,
                )
            assert exc.value.status == 422 and exc.value.code == "VALIDATION_ERROR"

        # Bậc hợp lệ liền nhau -> tạo và Admin duyệt thành công
        cr_sb = svc.create_change_request(
            sc_ops,
            kind="FARE",
            target_key=f"fare_stop_bands:{fg}",
            company_id=None,
            after={
                "bands": [
                    {"from_stops": 1, "to_stops": 5, "fare": 6000},
                    {"from_stops": 6, "to_stops": 10, "fare": 8000},
                    {"from_stops": 11, "to_stops": None, "fare": 10000},
                ]
            },
            reason="Cap nhat bac tram hop le",
            decision_no="QD-C4-2",
            effective_from=eff,
            submit=True,
        )
        assert svc.approve_change_request(sc_admin, uuid.UUID(cr_sb["id"]))["status"] == "APPROVED"

        # Khung giờ giảm giá chồng nhau bị chặn 422
        with pytest.raises(ProblemException) as exc:
            svc.create_change_request(
                sc_ops,
                kind="FARE",
                target_key="time_bands",
                company_id=None,
                after={
                    "time_bands": [
                        {"start_time": "09:00", "end_time": "12:00", "discount_percent": 15},
                        {"start_time": "11:30", "end_time": "15:00", "discount_percent": 20},
                    ]
                },
                reason="Khung gio chong",
                decision_no="QD-C4-TB1",
                effective_from=eff,
                submit=True,
            )
        assert exc.value.status == 422 and exc.value.code == "VALIDATION_ERROR"

        # Khung giờ nối tiếp không chồng -> hợp lệ (lưu nháp để không đụng time_bands toàn cục của test khác)
        cr_tb = svc.create_change_request(
            sc_ops,
            kind="FARE",
            target_key="time_bands",
            company_id=None,
            after={
                "time_bands": [
                    {"start_time": "09:00", "end_time": "11:30", "discount_percent": 15},
                    {"start_time": "11:30", "end_time": "15:00", "discount_percent": 20},
                ]
            },
            reason="Khung gio hop le",
            decision_no="QD-C4-TB2",
            effective_from=eff,
            submit=False,
        )
        assert cr_tb["status"] == "DRAFT"
