from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope, hash_password, RoleGrant
from app.modules.identity.application.be10_service import Be10Service, run_company_jobs
from app.modules.scheduling.application.be09_service import Be09Service, run_absence_expiry_job
from app.modules.scheduling.application.staff_service import StaffAppService
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    ReviewAbsenceBody,
)
from app.modules.scheduling.domain.staff_models import CreateStaffAbsenceRequest


def _scope(uid: uuid.UUID, roles: set[str], *, company_id: uuid.UUID | None = None, global_access: bool = False) -> DataScope:
    return DataScope(
        user_id=uid,
        session_id=uuid.uuid4(),
        client="admin",
        roles=tuple(RoleGrant(*r.split(":", 1)) for r in roles),
        company_id=company_id,
        global_access=global_access,
    )


def _mk_company(conn, suffix: str) -> uuid.UUID:
    cid = uuid.uuid4()
    conn.execute(
        text(
            """
            INSERT INTO transport_companies
                (id, name, business_code, address, legal_representative, license_no,
                 license_issued_at, license_issuer, license_document_url, status)
            VALUES (:id, :n, :bc, 'TP.HCM', 'Nguyễn Đại Diện', :ln, '2025-01-01', 'Sở GTVT', 'lic.pdf', 'ACTIVE')
            """
        ),
        {
            "id": cid,
            "n": f"ĐV Ops {suffix}",
            "bc": f"039{uuid.uuid4().int % 10_000_000:07d}",
            "ln": f"GP-{suffix}-{uuid.uuid4().hex[:4]}",
        },
    )
    return cid


def _mk_user(conn, company_id: uuid.UUID | None, role: str, scope: str | None = None) -> uuid.UUID:
    uid = uuid.uuid4()
    conn.execute(
        text("INSERT INTO users (id, username, full_name, phone, password_hash, status, company_id) VALUES (:id, :u, :fn, :p, :ph, 'ACTIVE', :cid)"),
        {
            "id": uid,
            "u": f"u_{role.lower()}_{uuid.uuid4().hex[:8]}",
            "fn": f"{role} Test",
            "p": f"094{uuid.uuid4().int % 10_000_000:07d}",
            "ph": hash_password("Test@123"),
            "cid": company_id,
        },
    )
    conn.execute(
        text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"),
        {"u": uid, "r": role, "s": scope},
    )
    return uid


def _mk_route_with_contract(conn, company_id: uuid.UUID, ref: str, starts_on: date, ends_on: date) -> uuid.UUID:
    rid = uuid.uuid4()
    conn.execute(
        text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:id, 'TEST', :r, :n, :cid)"),
        {"id": rid, "r": ref, "n": f"Tuyến {ref}", "cid": company_id},
    )
    cc_id = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on) "
            "VALUES (:id, :cid, :cno, 'TENDER', :dno, :s, :e)"
        ),
        {"id": cc_id, "cid": company_id, "cno": f"HD-{ref}-{uuid.uuid4().hex[:4]}", "dno": "QD-1", "s": starts_on, "e": ends_on},
    )
    conn.execute(
        text("INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) VALUES (:cc, :r, :s, :e)"),
        {"cc": cc_id, "r": rid, "s": starts_on, "e": ends_on},
    )
    return rid


def _mk_vehicle(conn, company_id: uuid.UUID, plate: str, badge_expires: date = date(2029, 12, 31)) -> uuid.UUID:
    vid = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
            "VALUES (:id, :c, :p, 45, :bn, :exp, 'ACTIVE')"
        ),
        {"id": vid, "c": company_id, "p": plate, "bn": f"PH-{plate}", "exp": badge_expires},
    )
    return vid


def test_b13_shared_payroll_driver_without_pos_and_half_open_boundary():
    today = date.today()
    month_str = f"{today.year:04d}-{today.month:02d}"
    plate = f"51B-B13-{uuid.uuid4().hex[:4]}"
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B13")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        driver = _mk_user(conn, cid, "CREW")
        attendant = _mk_user(conn, cid, "CREW")
        rid = _mk_route_with_contract(conn, cid, f"B13{uuid.uuid4().hex[:4]}", today - timedelta(days=30), today + timedelta(days=30))
        _mk_vehicle(conn, cid, plate)
        _, pk_der = b"x", b"pk-" + uuid.uuid4().bytes
        dev_id = uuid.uuid4()
        conn.execute(
            text("INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at) VALUES (:id, 'POS', 'ACTIVE', :c, :n, :pk, now())"),
            {"id": dev_id, "c": cid, "n": f"POS-{uuid.uuid4().hex[:6]}", "pk": pk_der},
        )
        # Pay rate: 50,000 / TRIP for both DRIVER and ATTENDANT
        conn.execute(
            text(
                "INSERT INTO pay_rates (id, company_id, duty, unit, rate, valid_from) "
                "VALUES (:id1, :c, 'DRIVER', 'TRIP', 50000, '2025-01-01'), "
                "       (:id2, :c, 'ATTENDANT', 'TRIP', 50000, '2025-01-01')"
            ),
            {"id1": uuid.uuid4(), "id2": uuid.uuid4(), "c": cid},
        )
        # Ca sáng [06:00, 10:00), ca chiều [10:00, 14:00)
        t_06 = datetime(today.year, today.month, today.day, 6, 0, tzinfo=timezone.utc)
        t_10 = t_06 + timedelta(hours=4)
        t_14 = t_06 + timedelta(hours=8)
        sa_driver, sa_att_1, sa_att_2 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id1, :d, :r, :c, :p, :wd, 'CREW', 'DRIVER', FALSE, :t06, :t10, 'PUBLISHED'), "
                "       (:id2, :a, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :t06, :t10, 'PUBLISHED'), "
                "       (:id3, :a, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :t10, :t14, 'PUBLISHED')"
            ),
            {"id1": sa_driver, "id2": sa_att_1, "id3": sa_att_2, "d": driver, "a": attendant, "r": rid, "c": cid, "p": plate, "wd": today, "t06": t_06, "t10": t_10, "t14": t_14},
        )
        sh_id = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shifts (id, shift_assignment_id, company_id, route_id, device_id, user_id, vehicle_plate, role, status, opened_at) "
                "VALUES (:id, :sa, :c, :r, :dev, :a, :p, 'CREW', 'OPEN', :t06)"
            ),
            {"id": sh_id, "sa": sa_att_1, "c": cid, "r": rid, "dev": dev_id, "a": attendant, "p": plate, "t06": t_06},
        )
        # Trip 1 starts at 07:00 (morning shift only)
        # Trip 2 starts EXACTLY at 10:00 (afternoon shift only because [start, end)!)
        conn.execute(
            text("INSERT INTO trips (id, shift_id, direction, started_at) VALUES (:t1, :s, 'OUT', :st1), (:t2, :s, 'BACK', :st2)"),
            {"t1": uuid.uuid4(), "t2": uuid.uuid4(), "s": sh_id, "st1": t_06 + timedelta(hours=1), "st2": t_10},
        )

    with Session(get_app_engine()) as db:
        web_pay = Be09Service(db).payroll_preview(_scope(mgr, {"MANAGER:COMPANY"}, company_id=cid), month=month_str)
        drv_web = next(x for x in web_pay["items"] if x["user_id"] == str(driver))
        att_web = next(x for x in web_pay["items"] if x["user_id"] == str(attendant))
        # Driver without POS gets Trip 1 (NOT Trip 2 at boundary 10:00)
        assert drv_web["trips_count"] == 1 and drv_web["estimated_pay"] == 50000
        # Attendant across both shifts gets Trip 1 + Trip 2 = 2 (NOT 3!)
        assert att_web["trips_count"] == 2 and att_web["estimated_pay"] == 100000

        drv_staff = StaffAppService(db).get_payroll(_scope(driver, {"CREW"}, company_id=cid), month_str)
        assert drv_staff["total_estimated_pay"] == drv_web["estimated_pay"]
        assert drv_staff["items"][0]["trips_count"] == 1


def test_b14_absence_expiry_and_notifications():
    today = date.today()
    past_start = datetime.now(timezone.utc) - timedelta(minutes=30)
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B14")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew1 = _mk_user(conn, cid, "CREW")
        crew2 = _mk_user(conn, cid, "CREW")
        rid = _mk_route_with_contract(conn, cid, f"B14{uuid.uuid4().hex[:4]}", today - timedelta(days=5), today + timedelta(days=5))
        plate = f"51B-B14-{uuid.uuid4().hex[:4]}"
        _mk_vehicle(conn, cid, plate)
        # Past shift assignment so absence expires
        sa_past = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', FALSE, :s, :e, 'PUBLISHED')"
            ),
            {"id": sa_past, "u": crew1, "r": rid, "c": cid, "p": plate, "wd": today, "s": past_start, "e": past_start + timedelta(hours=4)},
        )
        # Future unassigned shift for replacement notification check
        sa_future = uuid.uuid4()
        fut_start = datetime.now(timezone.utc) + timedelta(days=2)
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, NULL, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', FALSE, :s, :e, 'DRAFT')"
            ),
            {"id": sa_future, "r": rid, "c": cid, "p": plate, "wd": today + timedelta(days=2), "s": fut_start, "e": fut_start + timedelta(hours=4)},
        )

    # Create absence -> manager receives ABSENCE_REQUESTED notification
    with Session(get_app_engine()) as db:
        ab = StaffAppService(db).create_absence(
            _scope(crew1, {"CREW"}, company_id=cid),
            CreateStaffAbsenceRequest(from_date=today, to_date=today, kind="SICK", reason="Sốt cao"),
        )
        db.commit()
        ab_id = uuid.UUID(ab["id"])
        mgr_notif = db.execute(
            text("SELECT 1 FROM notifications WHERE user_id = :u AND kind = 'ABSENCE_REQUESTED'"),
            {"u": mgr},
        ).first()
        assert mgr_notif is not None

        # Reviewing expired absence fails with ABSENCE_EXPIRED and updates status to EXPIRED
        with pytest.raises(ProblemException) as ex:
            Be09Service(db).review_absence(
                _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
                ab_id,
                ReviewAbsenceBody(decision="APPROVED"),
            )
        assert ex.value.code == "ABSENCE_EXPIRED"
        st = db.execute(text("SELECT status FROM staff_absences WHERE id = :id"), {"id": ab_id}).scalar_one()
        assert st == "EXPIRED"

        # Assign replacement -> crew2 receives SHIFT_ASSIGNED notification
        Be09Service(db).assign_shift(
            _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
            sa_future,
            AssignShiftBody(user_id=crew2),
        )
        crew2_notif = db.execute(
            text("SELECT 1 FROM notifications WHERE user_id = :u AND kind = 'SHIFT_ASSIGNED'"),
            {"u": crew2},
        ).first()
        assert crew2_notif is not None

    # Scheduler job runs cleanly
    assert run_absence_expiry_job() >= 0


def test_b15_b16_no_fake_plates_no_overlap_alternate_dir_and_unassigned_reported():
    # Next Monday (WEEKDAY)
    d = date.today() + timedelta(days=(7 - date.today().weekday()) % 7 + 7)
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B16")
        center = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        rid = _mk_route_with_contract(conn, cid, f"B16{uuid.uuid4().hex[:4]}", date(2025, 1, 1), date(2029, 12, 31))

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        svc.create_timetable(
            _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True),
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="HEADWAY",
                headway_rules={"first_time": "06:00", "last_time": "06:30", "headway_min": 30, "duration_min": 60},
                valid_from=date.today() + timedelta(days=2),
            ),
        )
        svc.create_timetable(
            _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True),
            CreateTimetableBody(
                route_id=rid,
                direction="BACK",
                day_type="WEEKDAY",
                mode="HEADWAY",
                headway_rules={"first_time": "07:00", "last_time": "07:00", "headway_min": 30, "duration_min": 60},
                valid_from=date.today() + timedelta(days=2),
            ),
        )
        # B15: No vehicles registered -> NO_VEHICLES_AVAILABLE (NO "XE-01" auto-generation!)
        with pytest.raises(ProblemException) as ex:
            svc.generate_shifts_from_timetable(
                _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
                GenerateShiftsBody(route_id=rid, work_date=d, num_vehicles=2),
            )
        assert ex.value.code == "NO_VEHICLES_AVAILABLE"

    # Now add only 1 vehicle for 3 trips (06:00-07:00 OUT, 06:30-07:30 OUT, 07:00-08:00 BACK)
    with get_app_engine().begin() as conn:
        _mk_vehicle(conn, cid, f"51B-B16-{uuid.uuid4().hex[:4]}")
    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        gen = svc.generate_shifts_from_timetable(
            _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
            GenerateShiftsBody(route_id=rid, work_date=d, num_vehicles=1),
        )
        # B16: 06:00 OUT + 07:00 BACK assigned (alternating, no overlap); 06:30 OUT reported unassigned!
        assert len(gen["items"]) == 1
        assert gen["items"][0]["planned_trip_count"] == 2
        assert len(gen["unassigned_trips"]) == 1
        assert gen["unassigned_trips"][0]["departure_time"] == "06:30"


def test_b17_b18_jobs_reminders_route_switch_and_terminate_discrepancy():
    today = date.today()
    with get_app_engine().begin() as conn:
        comp_a = _mk_company(conn, "B17A")
        comp_b = _mk_company(conn, "B17B")
        mgr_a = _mk_user(conn, comp_a, "MANAGER", "COMPANY")
        mgr_b = _mk_user(conn, comp_b, "MANAGER", "COMPANY")
        admin = _mk_user(conn, None, "ADMIN")
        # Route 19 currently points to B, but contract for A starts today!
        rid = uuid.uuid4()
        conn.execute(
            text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:id, 'TEST', :r, 'Tuyến 19', :cid)"),
            {"id": rid, "r": f"T19{uuid.uuid4().hex[:3]}", "cid": comp_b},
        )
        cc_a = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on) "
                "VALUES (:id, :cid, :cno, 'TENDER', 'QD-19', :s, :e)"
            ),
            {"id": cc_a, "cid": comp_a, "cno": f"HD-19-{uuid.uuid4().hex[:4]}", "s": today, "e": today + timedelta(days=25)},
        )
        conn.execute(
            text("INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) VALUES (:cc, :r, :s, :e)"),
            {"cc": cc_a, "r": rid, "s": today, "e": today + timedelta(days=25)},
        )
        # Vehicle badge expiring in 20 days
        vid_a = _mk_vehicle(conn, comp_a, f"51B-B17-{uuid.uuid4().hex[:4]}", badge_expires=today + timedelta(days=20))

        # Company B has a resolved DISCREPANCY shift (resolved_by NOT NULL) -> allowed to terminate!
        dev_b = uuid.uuid4()
        conn.execute(
            text("INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at) VALUES (:id, 'POS', 'ACTIVE', :c, :n, :pk, now())"),
            {"id": dev_b, "c": comp_b, "n": f"POS-B18-{uuid.uuid4().hex[:5]}", "pk": b"pk-" + uuid.uuid4().bytes},
        )
        sa_b = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, '51B-T18', :wd, 'CREW', 'ATTENDANT', FALSE, now() - interval '2 day', now() - interval '1 day', 'DONE')"
            ),
            {"id": sa_b, "u": mgr_b, "r": rid, "c": comp_b, "wd": today - timedelta(days=2)},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, shift_assignment_id, company_id, route_id, device_id, user_id, vehicle_plate, role, status, opened_at, closed_at, resolved_by, resolved_at) "
                "VALUES (:id, :sa, :c, :r, :dev, :u, '51B-T18', 'CREW', 'DISCREPANCY', now() - interval '2 day', now() - interval '1 day', :rb, now())"
            ),
            {"id": uuid.uuid4(), "sa": sa_b, "c": comp_b, "r": rid, "dev": dev_b, "u": mgr_b, "rb": admin},
        )

    # Run BE10 jobs twice -> route switched to A, reminders sent ONCE each!
    run_company_jobs()
    run_company_jobs()
    with Session(get_app_engine()) as db:
        owner = db.execute(text("SELECT company_id FROM routes WHERE id = :r"), {"r": rid}).scalar_one()
        assert owner == comp_a

        c_notifs = db.execute(
            text("SELECT COUNT(*) FROM notifications WHERE user_id = :u AND kind = 'CONTRACT_EXPIRING' AND data->>'target_id' = :tid"),
            {"u": mgr_a, "tid": str(cc_a)},
        ).scalar_one()
        assert c_notifs == 1

        v_notifs = db.execute(
            text("SELECT COUNT(*) FROM notifications WHERE user_id = :u AND kind = 'VEHICLE_BADGE_EXPIRING' AND data->>'target_id' = :tid"),
            {"u": mgr_a, "tid": str(vid_a)},
        ).scalar_one()
        assert v_notifs == 1

        # B18: terminate B passes when DISCREPANCY shift has resolved_by and no pending events
        Be10Service(db).validate_company_change(f"company:{comp_b}:terminate", {"reason": "Kết thúc hợp đồng"})
        # Add a PENDING scan_log on B's device -> terminate blocked with COMPANY_HAS_PENDING_EVENTS
        db.execute(
            text(
                "INSERT INTO scan_logs (id, device_id, tap, method, scanned_at, mode, pos_result) "
                "VALUES (:id, :dev, 'OFF', 'NFC', now(), 'PENDING', 'GREEN')"
            ),
            {"id": uuid.uuid4(), "dev": dev_b},
        )
        db.flush()
        with pytest.raises(ProblemException) as ex_p:
            Be10Service(db).validate_company_change(f"company:{comp_b}:terminate", {"reason": "Kết thúc hợp đồng"})
        assert ex_p.value.code == "COMPANY_HAS_PENDING_EVENTS"
