"""BE09 tests: lịch chạy, sinh ca, ràng buộc cứng/mềm, trùng giờ đồng thời, vắt nửa đêm, điều độ, nghỉ, lương, hỗ trợ, độ đông."""
from __future__ import annotations

import concurrent.futures
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope, create_access_token, RoleGrant
from app.main import create_app
from app.modules.identity.application.support_service import SupportTicketService
from app.modules.route_crowding.application.service import RouteService
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    CreatePayRateBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    ReplaceShiftBody,
    ReviewAbsenceBody,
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
        {"id": uid, "p": f"098{int(uhex, 16) % 10000000:07d}", "un": f"u_{uhex}", "fn": f"User {uhex}", "cid": company_id},
    )
    conn.execute(
        text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"),
        {"u": uid, "r": role, "s": scope},
    )
    return uid


def _mk_route(conn, company_id: uuid.UUID, ref_prefix: str = "T9") -> uuid.UUID:
    rid = uuid.uuid4()
    fg_id = uuid.uuid4()
    conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"), {"id": fg_id, "n": f"FG-{rid.hex[:6]}"})
    conn.execute(
        text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:id, 'HCMC', :ref, :n, :c)"),
        {"id": rid, "ref": f"{ref_prefix}{rid.hex[:3]}", "n": f"Tuyen {rid.hex[:4]}", "c": company_id},
    )
    conn.execute(
        text(
            "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) "
            "VALUES (:id, :r, :fg, 'FLAT', '2025-01-01')"
        ),
        {"id": uuid.uuid4(), "r": rid, "fg": fg_id},
    )
    return rid


def _scope(uid: uuid.UUID, roles: set[str], company_id: uuid.UUID | None = None, global_access: bool = False) -> DataScope:
    return DataScope(
        user_id=uid,
        session_id=uuid.uuid4(),
        client="admin",
        roles=tuple(RoleGrant(*r.split(":", 1)) for r in roles),
        company_id=company_id,
        global_access=global_access,
    )


def _mk_vehicle(conn, company_id: uuid.UUID, plate: str) -> None:
    conn.execute(
        text(
            "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
            "VALUES (:id, :c, :p, 45, :bn, '2029-12-31', 'ACTIVE')"
        ),
        {"id": uuid.uuid4(), "c": company_id, "p": plate, "bn": f"PH-{plate}"},
    )


def test_timetable_generate_shifts_idempotent_and_single_shift_per_trip():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B09A")
        center = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        rid = _mk_route(conn, cid)
        _mk_vehicle(conn, cid, "51B-9001")
        _mk_vehicle(conn, cid, "51B-9002")
        # Next Monday (WEEKDAY)
        d = date.today() + timedelta(days=(7 - date.today().weekday()) % 7 + 7)

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        tt_out = svc.create_timetable(
            _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True),
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="HEADWAY",
                headway_rules={"first_time": "06:00", "last_time": "09:00", "headway_min": 60, "duration_min": 45},
                valid_from=date.today() + timedelta(days=2),
            ),
        )
        assert tt_out["trips_count"] == 4  # 06:00, 07:00, 08:00, 09:00

        gen1 = svc.generate_shifts_from_timetable(
            _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
            GenerateShiftsBody(route_id=rid, work_date=d, num_vehicles=2, vehicle_plates=["51B-9001", "51B-9002"]),
        )
        assert gen1["idempotent"] is False
        assert len(gen1["items"]) == 2
        assert sum(x["planned_trip_count"] for x in gen1["items"]) == 4

        # Re-run is idempotent: no duplicate shifts
        gen2 = svc.generate_shifts_from_timetable(
            _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
            GenerateShiftsBody(route_id=rid, work_date=d, num_vehicles=2, vehicle_plates=["51B-9001", "51B-9002"]),
        )
        assert gen2["idempotent"] is True
        assert len(gen2["items"]) == 2


def test_concurrent_shift_overlap_and_overnight_blocked_and_soft_override():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B09B")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW")
        cashier = _mk_user(conn, cid, "CASHIER")
        rid = _mk_route(conn, cid)
        d = date.today() + timedelta(days=10)
        # Create two unassigned shifts with identical overlapping times
        sa1, sa2, sa3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        t_start = datetime(d.year, d.month, d.day, 15, 0, tzinfo=timezone.utc)  # 22:00 ICT
        t_end = t_start + timedelta(hours=6)  # 04:00 ICT next day (overnight!)
        t_next_start = t_start + timedelta(hours=4)  # 02:00 ICT next day (overlaps overnight!)
        t_next_end = t_next_start + timedelta(hours=6)
        for sid, s0, e0, wd, pl in [
            (sa1, t_start, t_end, d, "51B-OV1"),
            (sa2, t_start, t_end, d, "51B-OV2"),
            (sa3, t_next_start, t_next_end, d + timedelta(days=1), "51B-OV3"),
        ]:
            _mk_vehicle(conn, cid, pl)
            conn.execute(
                text(
                    "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                    "VALUES (:id, NULL, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', FALSE, :s, :e, 'DRAFT')"
                ),
                {"id": sid, "r": rid, "c": cid, "p": pl, "wd": wd, "s": s0, "e": e0},
            )

    # Wrong role blocked
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex:
            Be09Service(db).assign_shift(_scope(mgr, {"MANAGER:COMPANY"}, company_id=cid), sa1, AssignShiftBody(user_id=cashier))
        assert ex.value.code == "INVALID_ROLE"

    # Concurrent assignment to same crew on overlapping sa1 & sa2 -> exactly one succeeds, one fails SHIFT_OVERLAP
    def _try_assign(sid: uuid.UUID) -> str:
        with Session(get_app_engine()) as db:
            try:
                Be09Service(db).assign_shift(_scope(mgr, {"MANAGER:COMPANY"}, company_id=cid), sid, AssignShiftBody(user_id=crew))
                return "OK"
            except ProblemException as exc:
                return exc.code

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(_try_assign, [sa1, sa2]))
    assert sorted(results) == ["OK", "SHIFT_OVERLAP"]

    # Overnight overlap on next day (sa3) blocked
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex2:
            Be09Service(db).assign_shift(_scope(mgr, {"MANAGER:COMPANY"}, company_id=cid), sa3, AssignShiftBody(user_id=crew))
        assert ex2.value.code == "SHIFT_OVERLAP"

    # Soft constraint: shift with 12h (> 10h MAX_WORK_HOURS_DAY) blocked without override, allowed with override
    sa_long = uuid.uuid4()
    d2 = d + timedelta(days=3)
    with get_app_engine().begin() as conn:
        _mk_vehicle(conn, cid, "51B-LONG")
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, NULL, :r, :c, '51B-LONG', :wd, 'CREW', 'ATTENDANT', FALSE, :s, :e, 'DRAFT')"
            ),
            {
                "id": sa_long,
                "r": rid,
                "c": cid,
                "wd": d2,
                "s": datetime(d2.year, d2.month, d2.day, 0, 0, tzinfo=timezone.utc),
                "e": datetime(d2.year, d2.month, d2.day, 12, 0, tzinfo=timezone.utc),
            },
        )
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex3:
            Be09Service(db).assign_shift(_scope(mgr, {"MANAGER:COMPANY"}, company_id=cid), sa_long, AssignShiftBody(user_id=crew))
        assert ex3.value.code == "SOFT_CONSTRAINT_WARNING"
        ok = Be09Service(db).assign_shift(
            _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
            sa_long,
            AssignShiftBody(user_id=crew, override_reason="Tang cuong dip le"),
        )
        assert ok["status"] == "PUBLISHED" and len(ok["warnings"]) >= 1


def test_dispatch_mark_absent_replace_and_open_shift_blocked():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B09C")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew1 = _mk_user(conn, cid, "CREW")
        crew2 = _mk_user(conn, cid, "CREW")
        rid = _mk_route(conn, cid)
        d = date.today()
        sa_pub, sa_open = uuid.uuid4(), uuid.uuid4()
        _mk_vehicle(conn, cid, "51B-D1")
        _mk_vehicle(conn, cid, "51B-D2")
        s0 = datetime.now(timezone.utc)
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id1, :u1, :r, :c, '51B-D1', :d, 'CREW', 'ATTENDANT', FALSE, :s, :e, 'PUBLISHED'), "
                "       (:id2, :u1, :r, :c, '51B-D2', :d, 'CREW', 'ATTENDANT', FALSE, :s2, :e2, 'OPEN')"
            ),
            {"id1": sa_pub, "id2": sa_open, "u1": crew1, "r": rid, "c": cid, "d": d, "s": s0, "e": s0 + timedelta(hours=4), "s2": s0 + timedelta(hours=5), "e2": s0 + timedelta(hours=9)},
        )

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        mscope = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)
        res = svc.mark_absent(mscope, sa_pub, "Nghi om dot xuat")
        assert res["status"] == "NEEDS_REPLACEMENT"
        assert any(r["id"] == str(crew2) for r in res["replacements"])

        rep = svc.replace_shift_staff(mscope, sa_pub, ReplaceShiftBody(user_id=crew2))
        assert rep["user_id"] == str(crew2) and rep["status"] == "PUBLISHED"

        # Open shift cannot be marked absent or replaced
        with pytest.raises(ProblemException) as ex:
            svc.mark_absent(mscope, sa_open, "Thu bao vang ca dang mo")
        assert ex.value.code == "SHIFT_ALREADY_OPEN"


def test_it_isolation_and_forbidden_on_scheduling_payroll_and_crowding():
    with get_app_engine().begin() as conn:
        cid_a = _mk_company(conn, "B09ITA")
        cid_b = _mk_company(conn, "B09ITB")
        it_a = _mk_user(conn, cid_a, "IT")
        mgr_b = _mk_user(conn, cid_b, "MANAGER", "COMPANY")
        rid_a = _mk_route(conn, cid_a)
        # Seed a support ticket in company B
        t_b = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO support_tickets (id, user_id, company_id, kind, description, during_shift, status) "
                "VALUES (:id, :u, :c, 'DEVICE', 'May hong B', TRUE, 'OPEN')"
            ),
            {"id": t_b, "u": mgr_b, "c": cid_b},
        )

    # IT A cannot see company B ticket
    with Session(get_app_engine()) as db:
        tickets = SupportTicketService(db).list_tickets(_scope(it_a, {"IT"}, company_id=cid_a))
        assert all(x["id"] != str(t_b) for x in tickets["items"])
        with pytest.raises(ProblemException) as ex:
            SupportTicketService(db).get_ticket(_scope(it_a, {"IT"}, company_id=cid_a), t_b)
        assert ex.value.status in (403, 404)

    # IT token calling scheduling / dispatch / payroll -> 403 FORBIDDEN via FastAPI
    sess_id = uuid.uuid4()
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                "INSERT INTO sessions (id, user_id, client, refresh_hash, expires_at) "
                "VALUES (:s, :u, 'admin', :h, now() + interval '1 day')"
            ),
            {"s": sess_id, "u": it_a, "h": f"hash-{sess_id.hex}"},
        )
    app = create_app()
    client = TestClient(app)
    it_token = create_access_token(session_id=sess_id, user_id=it_a, client="admin")
    hdr = {"Authorization": f"Bearer {it_token}"}
    for path in [
        "/api/v1/admin/dispatch/today",
        "/api/v1/admin/payroll/preview?month=2026-12",
        "/api/v1/admin/pay-rates",
        "/api/v1/admin/absences",
        "/api/v1/admin/shifts",
    ]:
        resp = client.get(path, headers=hdr)
        assert resp.status_code == 403, f"IT should get 403 on {path}, got {resp.status_code}"

    # Public crowding endpoint returns valid structure
    r_crowd = client.get(f"/api/v1/passenger/public/routes/{rid_a}/crowding")
    assert r_crowd.status_code == 200
    assert r_crowd.json()["route_id"] == str(rid_a)
