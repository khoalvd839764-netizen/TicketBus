"""Kiểm thử nâng cấp Web Quản lý đơn vị (Nhóm A, B4, B7, C, D)."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine, get_report_engine
from app.core.errors import ProblemException
from app.core.security import DataScope, RoleGrant
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.application.service import SchedulingService
from app.modules.scheduling.application.staff_service import StaffAppService
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    ClosePayBonusRuleBody,
    CreatePayAdjustmentBody,
    CreatePayBonusRuleBody,
    CreatePayRateBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    ReviewPayAdjustmentBody,
    VoidPayAdjustmentBody,
)
from app.modules.scheduling.domain.models import CreateAssignmentRequest
from fastapi.testclient import TestClient
from app.main import app

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


def _scope(
    uid: uuid.UUID,
    roles: set[str],
    company_id: uuid.UUID | None = None,
    global_access: bool = False,
    client: str = "admin",
) -> DataScope:
    return DataScope(
        user_id=uid,
        session_id=uuid.uuid4(),
        client=client,
        roles=tuple(RoleGrant(*r.split(":", 1)) for r in roles),
        company_id=company_id,
        global_access=global_access,
    )


def _mk_company(conn, tag: str) -> uuid.UUID:
    cid = uuid.uuid4()
    code = f"039{int(cid.hex[:7], 16) % 10000000:07d}"
    conn.execute(
        text(
            "INSERT INTO transport_companies (id, name, business_code, address, legal_representative, license_no, license_issued_at, license_issuer, license_document_url, status) "
            "VALUES (:i, :n, :bc, 'TP.HCM', 'Dai dien', :ln, '2025-01-01', 'So GTVT', 'doc.pdf', 'ACTIVE')"
        ),
        {"i": cid, "n": f"Don vi {tag} {cid.hex[:4]}", "bc": code, "ln": f"GP-{tag}-{cid.hex[:5]}"},
    )
    return cid


def _mk_user(conn, company_id: uuid.UUID | None, role: str, scope: str | None = None, name: str | None = None) -> uuid.UUID:
    uid = uuid.uuid4()
    phone = f"091{int(uid.hex[:7], 16) % 10000000:07d}"
    conn.execute(
        text(
            "INSERT INTO users (id, phone, username, full_name, company_id, status) "
            "VALUES (:i, :p, :u, :f, :c, 'ACTIVE')"
        ),
        {"i": uid, "p": phone, "u": f"u_{uid.hex[:8]}", "f": name or f"User {uid.hex[:4]}", "c": company_id},
    )
    conn.execute(
        text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"),
        {"u": uid, "r": role, "s": scope},
    )
    return uid


def _mk_vehicle(conn, company_id: uuid.UUID, plate: str) -> uuid.UUID:
    vid = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
            "VALUES (:i, :c, :p, 45, :bn, '2029-12-31', 'ACTIVE')"
        ),
        {"i": vid, "c": company_id, "p": plate, "bn": f"PH-{plate}"},
    )
    return vid


def _mk_route_with_contract(conn, company_id: uuid.UUID, ref: str, starts_on: date, ends_on: date) -> uuid.UUID:
    rid = uuid.uuid4()
    ccid = uuid.uuid4()
    conn.execute(
        text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:i, 'HCMC', :r, :n, :c)"),
        {"i": rid, "r": ref, "n": f"Tuyen {ref}", "c": company_id},
    )
    conn.execute(
        text(
            "INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on) "
            "VALUES (:i, :c, :cn, 'TENDER', 'QD-1', :s, :e)"
        ),
        {"i": ccid, "c": company_id, "cn": f"HD-{ccid.hex[:8]}", "s": starts_on, "e": ends_on},
    )
    conn.execute(
        text(
            "INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) "
            "VALUES (:cc, :r, :s, :e)"
        ),
        {"cc": ccid, "r": rid, "s": starts_on, "e": ends_on},
    )
    return rid


def test_a1_a2_weekly_assignment_constraints_and_past_blocked():
    today = datetime.now(VN_TZ).date()
    future_day = today + timedelta(days=5)
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "A1A2")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW")
        plate1 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        plate2 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate1)
        _mk_vehicle(conn, cid, plate2)
        rid = _mk_route_with_contract(conn, cid, f"A1{uuid.uuid4().hex[:3]}", today - timedelta(days=30), today + timedelta(days=90))
        # Đơn nghỉ đã duyệt cho future_day + 1
        leave_day = future_day + timedelta(days=1)
        conn.execute(
            text(
                "INSERT INTO staff_absences (id, user_id, company_id, from_date, to_date, kind, reason, urgent, status) "
                "VALUES (:i, :u, :c, :d, :d, 'ANNUAL', 'Nghi phep', FALSE, 'APPROVED')"
            ),
            {"i": uuid.uuid4(), "u": crew, "c": cid, "d": leave_day},
        )

    mgr_sc = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)
    with Session(get_app_engine()) as db:
        svc = SchedulingService(db)
        # A2: Ca kết thúc trong quá khứ -> 422 ASSIGNMENT_IN_PAST
        now_utc = datetime.now(timezone.utc)
        with pytest.raises(ProblemException) as ex_past:
            svc.create_admin_assignment(
                mgr_sc,
                CreateAssignmentRequest(
                    user_id=crew,
                    role="CREW",
                    duty="ATTENDANT",
                    pos_holder=True,
                    route_id=rid,
                    vehicle_plate=plate1,
                    start_at=now_utc - timedelta(hours=5),
                    end_at=now_utc - timedelta(hours=1),
                ),
            )
        assert ex_past.value.code == "ASSIGNMENT_IN_PAST" and ex_past.value.status == 422

        # A2: Ca đang trong khung giờ vẫn tạo được (xe hỏng chạy tiếp)
        ongoing = svc.create_admin_assignment(
            mgr_sc,
            CreateAssignmentRequest(
                user_id=crew,
                role="CREW",
                duty="ATTENDANT",
                pos_holder=True,
                route_id=rid,
                vehicle_plate=plate1,
                start_at=now_utc - timedelta(minutes=20),
                end_at=now_utc + timedelta(hours=2),
            ),
        )
        assert ongoing["status"] == "PUBLISHED"

        # A1: Nhân viên đang nghỉ phép đã duyệt -> 409 STAFF_ON_LEAVE
        s_leave = datetime(leave_day.year, leave_day.month, leave_day.day, 6, 0, tzinfo=VN_TZ)
        with pytest.raises(ProblemException) as ex_leave:
            svc.create_admin_assignment(
                mgr_sc,
                CreateAssignmentRequest(
                    user_id=crew,
                    role="CREW",
                    duty="ATTENDANT",
                    pos_holder=True,
                    route_id=rid,
                    vehicle_plate=plate2,
                    start_at=s_leave,
                    end_at=s_leave + timedelta(hours=6),
                ),
            )
        assert ex_leave.value.code == "STAFF_ON_LEAVE"

        # A1: Vi phạm mềm (> 10h/ngày) -> 422 SOFT_CONSTRAINT_WARNING; gửi kèm override_reason -> lưu & ghi audit
        s_long = datetime(future_day.year, future_day.month, future_day.day, 5, 30, tzinfo=VN_TZ)
        with pytest.raises(ProblemException) as ex_soft:
            svc.create_admin_assignment(
                mgr_sc,
                CreateAssignmentRequest(
                    user_id=crew,
                    role="CREW",
                    duty="ATTENDANT",
                    pos_holder=True,
                    route_id=rid,
                    vehicle_plate=plate2,
                    start_at=s_long,
                    end_at=s_long + timedelta(hours=12),
                ),
            )
        assert ex_soft.value.code == "SOFT_CONSTRAINT_WARNING" and ex_soft.value.status == 422

        created = svc.create_admin_assignment(
            mgr_sc,
            CreateAssignmentRequest(
                user_id=crew,
                role="CREW",
                duty="ATTENDANT",
                pos_holder=True,
                route_id=rid,
                vehicle_plate=plate2,
                start_at=s_long,
                end_at=s_long + timedelta(hours=12),
                override_reason="Tang cuong cao diem",
            ),
        )
        db.commit()
        assert created["status"] == "PUBLISHED" and len(created["warnings"]) >= 1
        audit_reason = db.execute(
            text("SELECT reason FROM audit_logs WHERE action = 'ASSIGNMENT_CREATE' AND entity_id = :eid ORDER BY at DESC LIMIT 1"),
            {"eid": uuid.UUID(created["id"])},
        ).scalar_one_or_none()
        assert audit_reason == "Tang cuong cao diem"


def test_a2_generate_shifts_in_past_blocked():
    today = datetime.now(VN_TZ).date()
    past_day = today - timedelta(days=3)
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "A2GEN")
        center = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate)
        rid = _mk_route_with_contract(conn, cid, f"A2{uuid.uuid4().hex[:3]}", past_day - timedelta(days=10), today + timedelta(days=30))

    with get_app_engine().begin() as conn:
        day_type = "SATURDAY" if past_day.weekday() == 5 else "SUNDAY_HOLIDAY" if past_day.weekday() == 6 else "WEEKDAY"
        tt_id = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO timetables (id, route_id, direction, day_type, mode, headway_rules, valid_from) "
                "VALUES (:id, :r, 'OUT', :dt, 'LIST', '{\"duration_min\": 45}'::jsonb, :vf)"
            ),
            {"id": tt_id, "r": rid, "dt": day_type, "vf": past_day - timedelta(days=5)},
        )
        for dep, arr in [("06:00:00", "06:45:00"), ("08:00:00", "08:45:00")]:
            conn.execute(
                text("INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) VALUES (:i, :t, :d, :a)"),
                {"i": uuid.uuid4(), "t": tt_id, "d": dep, "a": arr},
            )

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        with pytest.raises(ProblemException) as ex:
            svc.generate_shifts_from_timetable(
                _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid),
                GenerateShiftsBody(route_id=rid, work_date=past_day, num_vehicles=1, vehicle_plates=[plate]),
            )
        assert ex.value.code == "ASSIGNMENT_IN_PAST" and ex.value.status == 422


def test_a3_unmark_absent_rules_and_audit():
    today = datetime.now(VN_TZ).date()
    d = today + timedelta(days=4)
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "A3UNM")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW")
        plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate)
        rid = _mk_route_with_contract(conn, cid, f"A3{uuid.uuid4().hex[:3]}", today - timedelta(days=10), today + timedelta(days=30))

    mgr_sc = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)
    with Session(get_app_engine()) as db:
        s_at = datetime(d.year, d.month, d.day, 6, 0, tzinfo=VN_TZ)
        created = SchedulingService(db).create_admin_assignment(
            mgr_sc,
            CreateAssignmentRequest(
                user_id=crew,
                role="CREW",
                duty="ATTENDANT",
                pos_holder=True,
                route_id=rid,
                vehicle_plate=plate,
                start_at=s_at,
                end_at=s_at + timedelta(hours=6),
            ),
        )
        db.commit()
        aid = uuid.UUID(created["id"])

        be09 = Be09Service(db)
        be09.mark_absent(mgr_sc, aid, "Ban dot xuat")
        out = be09.unmark_absent(mgr_sc, aid, "Nhan vien di lam lai")
        assert out["status"] == "PUBLISHED"
        audit = db.execute(
            text("SELECT reason FROM audit_logs WHERE action = 'SHIFT_UNMARK_ABSENT' AND entity_id = :eid"),
            {"eid": aid},
        ).scalar_one_or_none()
        assert audit == "Nhan vien di lam lai"

        # Nếu có đơn nghỉ đã duyệt thì không bỏ báo vắng được
        be09.mark_absent(mgr_sc, aid, "Nghi")
        db.execute(
            text(
                "INSERT INTO staff_absences (id, user_id, company_id, from_date, to_date, kind, reason, urgent, status) "
                "VALUES (:i, :u, :c, :d, :d, 'SICK', 'Om', TRUE, 'APPROVED')"
            ),
            {"i": uuid.uuid4(), "u": crew, "c": cid, "d": d},
        )
        db.commit()
        with pytest.raises(ProblemException) as ex:
            be09.unmark_absent(mgr_sc, aid)
        assert ex.value.code == "STAFF_ON_LEAVE"


def test_a6_company_routes_filtered_by_contract_date():
    today = datetime.now(VN_TZ).date()
    with get_app_engine().begin() as conn:
        cid_a = _mk_company(conn, "A6A")
        cid_b = _mk_company(conn, "A6B")
        mgr_a = _mk_user(conn, cid_a, "MANAGER", "COMPANY")
        r_active = _mk_route_with_contract(conn, cid_a, f"ACT{uuid.uuid4().hex[:3]}", today - timedelta(days=5), today + timedelta(days=30))
        r_future = _mk_route_with_contract(conn, cid_a, f"FUT{uuid.uuid4().hex[:3]}", today + timedelta(days=10), today + timedelta(days=60))
        r_other = _mk_route_with_contract(conn, cid_b, f"OTH{uuid.uuid4().hex[:3]}", today - timedelta(days=5), today + timedelta(days=30))

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        res_today = svc.list_company_routes(_scope(mgr_a, {"MANAGER:COMPANY"}, company_id=cid_a), on_date=today)
        ids_today = {x["id"] for x in res_today["items"]}
        assert str(r_active) in ids_today
        assert str(r_future) not in ids_today
        assert str(r_other) not in ids_today

        res_future = svc.list_company_routes(_scope(mgr_a, {"MANAGER:COMPANY"}, company_id=cid_a), on_date=today + timedelta(days=15))
        ids_future = {x["id"] for x in res_future["items"]}
        assert str(r_active) in ids_future and str(r_future) in ids_future and str(r_other) not in ids_future


def test_a8_missing_pay_rate_warning_web_and_staff():
    today = datetime.now(VN_TZ).date()
    month_str = today.strftime("%Y-%m")
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "A8RATE")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW", name="Tai xe thieu gia")
        plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate)
        rid = _mk_route_with_contract(conn, cid, f"A8{uuid.uuid4().hex[:3]}", today - timedelta(days=30), today + timedelta(days=30))
        # Ca đã bắt đầu trong tháng này nhưng chưa đặt đơn giá DRIVER
        sa_id = uuid.uuid4()
        start_at = datetime.now(timezone.utc) - timedelta(hours=3)
        end_at = datetime.now(timezone.utc) - timedelta(hours=1)
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'DRIVER', FALSE, :s, :e, 'DONE')"
            ),
            {"id": sa_id, "u": crew, "r": rid, "c": cid, "p": plate, "wd": today, "s": start_at, "e": end_at},
        )

    with Session(get_app_engine()) as db:
        web_res = Be09Service(db).payroll_preview(_scope(mgr, {"MANAGER:COMPANY"}, company_id=cid), month=month_str)
        assert "DRIVER" in web_res["missing_rate_duties"]
        assert web_res["items"][0]["missing_rate"] is True

        app_res = StaffAppService(db).get_payroll(_scope(crew, {"CREW"}, company_id=cid, client="staff"), month=month_str)
        assert "DRIVER" in app_res["missing_rate_duties"]
        assert app_res["items"][0]["missing_rate"] is True


def test_b4_shift_counts_only_unresolved_discrepancies():
    from app.modules.pos_ops.infrastructure.repository import PosOpsRepository

    today = datetime.now(VN_TZ).date()
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B4CNT")
        mgr1 = _mk_user(conn, cid, "MANAGER", "COMPANY")
        mgr2 = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew1 = _mk_user(conn, cid, "CREW")
        crew2 = _mk_user(conn, cid, "CREW")
        plate1 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        plate2 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate1)
        _mk_vehicle(conn, cid, plate2)
        rid = _mk_route_with_contract(conn, cid, f"B4{uuid.uuid4().hex[:3]}", today - timedelta(days=5), today + timedelta(days=30))
        dev1, dev2 = uuid.uuid4(), uuid.uuid4()
        for did, pl in ((dev1, plate1), (dev2, plate2)):
            conn.execute(
                text("INSERT INTO devices (id, company_id, kind, name, status, vehicle_plate, public_key) VALUES (:i, :c, 'POS', :n, 'ACTIVE', :p, :pk)"),
                {"i": did, "c": cid, "n": f"POS-{pl}", "p": pl, "pk": b"pk-" + did.bytes},
            )
        now_utc = datetime.now(timezone.utc)
        for idx, (u, did, pl, resolved_by) in enumerate(
            [(crew1, dev1, plate1, None), (crew2, dev2, plate2, mgr2)]
        ):
            sa_id = uuid.uuid4()
            sh_id = uuid.uuid4()
            conn.execute(
                text(
                    "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                    "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'DONE')"
                ),
                {"id": sa_id, "u": u, "r": rid, "c": cid, "p": pl, "wd": today, "s": now_utc - timedelta(hours=5), "e": now_utc - timedelta(hours=1)},
            )
            conn.execute(
                text(
                    "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, closed_at, status, cash_collected, cash_received, received_by, received_at, resolved_by, resolution, discrepancy_reason) "
                    "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :op, :cl, 'DISCREPANCY', 50000, 45000, :rb, :cl, :resb, :res, :rsn)"
                ),
                {
                    "id": sh_id,
                    "u": u,
                    "d": did,
                    "c": cid,
                    "r": rid,
                    "p": pl,
                    "sa": sa_id,
                    "op": now_utc - timedelta(hours=5),
                    "cl": now_utc - timedelta(hours=1),
                    "rb": mgr1,
                    "resb": resolved_by,
                    "res": "PAID_BACK" if resolved_by else None,
                    "rsn": "Da thu bu" if resolved_by else None,
                },
            )

    with Session(get_app_engine()) as db:
        repo = PosOpsRepository(db)
        counts = repo.count_admin_shifts(company_id=cid, global_access=False, work_date=None, tz="Asia/Ho_Chi_Minh")
        assert counts["discrepancy"] == 1
        rows = repo.list_admin_shifts(
            company_id=cid, global_access=False, status="DISCREPANCY", work_date=None, resolved=None, tz="Asia/Ho_Chi_Minh", limit=20, offset=0
        )
        assert len(rows) == 2


def test_c_payroll_bonuses_adjustments_two_person_multi_duty_and_rbac():
    today = datetime.now(VN_TZ).date()
    first_of_month = date(today.year, today.month, 1)
    month_str = first_of_month.strftime("%Y-%m")
    two_months_ago = (first_of_month - timedelta(days=45)).strftime("%Y-%m")

    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "CPAY")
        cid_other = _mk_company(conn, "COTH")
        mgr1 = _mk_user(conn, cid, "MANAGER", "COMPANY", name="QL 1")
        mgr2 = _mk_user(conn, cid, "MANAGER", "COMPANY", name="QL 2")
        mgr_other = _mk_user(conn, cid_other, "MANAGER", "COMPANY", name="QL Khac")
        it_user = _mk_user(conn, cid, "IT", name="IT Don vi")
        crew = _mk_user(conn, cid, "CREW", name="Tiep vien 210")
        crew_multi = _mk_user(conn, cid, "CREW", name="Da chuc danh")
        plate1 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        plate2 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate1)
        _mk_vehicle(conn, cid, plate2)
        rid = _mk_route_with_contract(conn, cid, f"CP{uuid.uuid4().hex[:3]}", first_of_month - timedelta(days=30), first_of_month + timedelta(days=90))
        dev1, dev2 = uuid.uuid4(), uuid.uuid4()
        for did, pl in ((dev1, plate1), (dev2, plate2)):
            conn.execute(
                text("INSERT INTO devices (id, company_id, kind, name, status, vehicle_plate, public_key) VALUES (:i, :c, 'POS', :n, 'ACTIVE', :p, :pk)"),
                {"i": did, "c": cid, "n": f"POS-{pl}", "p": pl, "pk": b"pk-" + did.bytes},
            )

        # Ca cho tiep vien: 210 chuyen trong thang
        sa1, sh1 = uuid.uuid4(), uuid.uuid4()
        s_start = datetime(first_of_month.year, first_of_month.month, first_of_month.day, 0, 0, tzinfo=timezone.utc)
        s_end = s_start + timedelta(hours=10)
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'DONE')"
            ),
            {"id": sa1, "u": crew, "r": rid, "c": cid, "p": plate1, "wd": first_of_month, "s": s_start, "e": s_end},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, closed_at, status) "
                "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :s, :e, 'RECONCILED')"
            ),
            {"id": sh1, "u": crew, "d": dev1, "c": cid, "r": rid, "p": plate1, "sa": sa1, "s": s_start, "e": s_end},
        )
        trip_params = [
            {"id": uuid.uuid4(), "sh": sh1, "st": s_start + timedelta(seconds=i * 60), "en": s_start + timedelta(seconds=i * 60 + 30)}
            for i in range(210)
        ]
        conn.execute(
            text("INSERT INTO trips (id, shift_id, direction, started_at, ended_at) VALUES (:id, :sh, 'OUT', :st, :en)"),
            trip_params,
        )

        # Nhan vien da chuc danh: 1 ca DRIVER (2 chuyen) + 1 ca ATTENDANT (3 chuyen)
        sa_d, sh_d = uuid.uuid4(), uuid.uuid4()
        sa_a, sh_a = uuid.uuid4(), uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'DRIVER', TRUE, :s, :e, 'DONE')"
            ),
            {"id": sa_d, "u": crew_multi, "r": rid, "c": cid, "p": plate2, "wd": first_of_month, "s": s_start, "e": s_start + timedelta(hours=4)},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, closed_at, status) "
                "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :s, :e, 'RECONCILED')"
            ),
            {"id": sh_d, "u": crew_multi, "d": dev2, "c": cid, "r": rid, "p": plate2, "sa": sa_d, "s": s_start, "e": s_start + timedelta(hours=4)},
        )
        for i in range(2):
            conn.execute(
                text("INSERT INTO trips (id, shift_id, direction, started_at, ended_at) VALUES (:id, :sh, 'OUT', :st, :en)"),
                {"id": uuid.uuid4(), "sh": sh_d, "st": s_start + timedelta(minutes=i * 20), "en": s_start + timedelta(minutes=i * 20 + 10)},
            )
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'DONE')"
            ),
            {"id": sa_a, "u": crew_multi, "r": rid, "c": cid, "p": plate2, "wd": first_of_month, "s": s_start + timedelta(hours=5), "e": s_start + timedelta(hours=9)},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, closed_at, status) "
                "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :s, :e, 'RECONCILED')"
            ),
            {"id": sh_a, "u": crew_multi, "d": dev2, "c": cid, "r": rid, "p": plate2, "sa": sa_a, "s": s_start + timedelta(hours=5), "e": s_start + timedelta(hours=9)},
        )
        for i in range(3):
            conn.execute(
                text("INSERT INTO trips (id, shift_id, direction, started_at, ended_at) VALUES (:id, :sh, 'OUT', :st, :en)"),
                {"id": uuid.uuid4(), "sh": sh_a, "st": s_start + timedelta(hours=5, minutes=i * 20), "en": s_start + timedelta(hours=5, minutes=i * 20 + 10)},
            )

    sc_m1 = _scope(mgr1, {"MANAGER:COMPANY"}, company_id=cid)
    sc_m2 = _scope(mgr2, {"MANAGER:COMPANY"}, company_id=cid)
    sc_other = _scope(mgr_other, {"MANAGER:COMPANY"}, company_id=cid_other)
    sc_crew = _scope(crew, {"CREW"}, company_id=cid, client="staff")

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        # Don gia: ATTENDANT 55.000/chuyen, DRIVER 80.000/chuyen
        svc.create_pay_rate(sc_m1, CreatePayRateBody(duty="ATTENDANT", unit="TRIP", rate=55000, valid_from=first_of_month))
        svc.create_pay_rate(sc_m1, CreatePayRateBody(duty="DRIVER", unit="TRIP", rate=80000, valid_from=first_of_month))

        # Moc thuong: 150 chuyen (+2.000) va 200 chuyen (+4.000) -> 210 chuyen chi lay moc cao nhat 200 (+4.000 x 210 = 840.000)
        svc.create_pay_bonus_rule(sc_m1, CreatePayBonusRuleBody(duty="ATTENDANT", metric="TRIPS", threshold=150, amount=2000, valid_from=first_of_month))
        r200 = svc.create_pay_bonus_rule(sc_m1, CreatePayBonusRuleBody(duty="ATTENDANT", metric="TRIPS", threshold=200, amount=4000, valid_from=first_of_month))
        # Lan dat thu 2 lui ve thang da qua -> 422 BONUS_RULE_BACKDATED
        prev_first = date(first_of_month.year - 1, 12, 1) if first_of_month.month == 1 else date(first_of_month.year, first_of_month.month - 1, 1)
        with pytest.raises(ProblemException) as ex_bd:
            svc.create_pay_bonus_rule(sc_m1, CreatePayBonusRuleBody(duty="ATTENDANT", metric="TRIPS", threshold=250, amount=5000, valid_from=prev_first))
        assert ex_bd.value.code == "BONUS_RULE_BACKDATED"

        # Khoan phu cap 300.000 do mgr1 tao -> PENDING
        adj = svc.create_pay_adjustment(
            sc_m1,
            CreatePayAdjustmentBody(user_id=crew, month=month_str, kind="ALLOWANCE", amount=300000, reason="Phu cap le"),
        )
        adj_id = uuid.UUID(adj["id"])
        assert adj["status"] == "PENDING"

        # Thang qua cu -> 422 ADJUSTMENT_MONTH_OUT_OF_RANGE
        with pytest.raises(ProblemException) as ex_old:
            svc.create_pay_adjustment(
                sc_m1,
                CreatePayAdjustmentBody(user_id=crew, month=two_months_ago, kind="BONUS", amount=100000, reason="Cu"),
            )
        assert ex_old.value.code == "ADJUSTMENT_MONTH_OUT_OF_RANGE"

        # Hai nguoi: mgr1 tu duyet -> 403 SELF_APPROVAL_FORBIDDEN
        with pytest.raises(ProblemException) as ex_self:
            svc.review_pay_adjustment(sc_m1, adj_id, ReviewPayAdjustmentBody(decision="APPROVED"))
        assert ex_self.value.code == "SELF_APPROVAL_FORBIDDEN" and ex_self.value.status == 403

        # Don vi khac duyet -> 404
        with pytest.raises(ProblemException) as ex_cross:
            svc.review_pay_adjustment(sc_other, adj_id, ReviewPayAdjustmentBody(decision="APPROVED"))
        assert ex_cross.value.status == 404

        # Khi dang PENDING: App Nhan vien KHONG thay khoan cho duyet
        app_pending = StaffAppService(db).get_payroll(sc_crew, month=month_str)
        assert app_pending["adjustments"] == []
        assert app_pending["total_estimated_pay"] == 11_550_000 + 840_000

        # mgr2 duyet -> APPROVED, co thong bao, Web va App cung ra dung 12.690.000
        svc.review_pay_adjustment(sc_m2, adj_id, ReviewPayAdjustmentBody(decision="APPROVED"))
        web_pay = svc.payroll_preview(sc_m1, month=month_str)
        app_pay = StaffAppService(db).get_payroll(sc_crew, month=month_str)
        crew_row = next(x for x in web_pay["items"] if x["user_id"] == str(crew))
        assert crew_row["base_pay"] == 11_550_000
        assert crew_row["bonus_pay"] == 840_000
        assert crew_row["adjustment_pay"] == 300_000
        assert crew_row["estimated_pay"] == 12_690_000
        assert app_pay["total_estimated_pay"] == 12_690_000
        assert len(app_pay["adjustments"]) == 1 and app_pay["adjustments"][0]["reason"] == "Phu cap le"

        # Da chuc danh: 2 * 80.000 + 3 * 55.000 = 160.000 + 165.000 = 325.000 (khong gop vao 1 chuc danh)
        multi_row = next(x for x in web_pay["items"] if x["user_id"] == str(crew_multi))
        assert multi_row["base_pay"] == 325_000
        assert len(multi_row["by_duty"]) == 2

        # CORRECTION: tru qua khoan goc (300.000) -> 422 CORRECTION_EXCEEDS_ORIGINAL
        with pytest.raises(ProblemException) as ex_exc:
            svc.create_pay_adjustment(
                sc_m1,
                CreatePayAdjustmentBody(
                    user_id=crew, month=month_str, kind="CORRECTION", amount=-350000, reason="Tru qua", corrects_id=adj_id
                ),
            )
        assert ex_exc.value.code == "CORRECTION_EXCEEDS_ORIGINAL"

        # CORRECTION hop le (-100.000) -> rut lai boi nguoi tao
        corr = svc.create_pay_adjustment(
            sc_m1,
            CreatePayAdjustmentBody(
                user_id=crew, month=month_str, kind="CORRECTION", amount=-100000, reason="Dieu chinh nham", corrects_id=adj_id
            ),
        )
        withdrawn = svc.withdraw_pay_adjustment(sc_m1, uuid.UUID(corr["id"]))
        assert withdrawn["status"] == "WITHDRAWN"

        # Huy khoan da duyet: nguoi tao (mgr1) khong duoc huy -> 403; mgr2 huy duoc -> VOIDED
        with pytest.raises(ProblemException) as ex_sv:
            svc.void_pay_adjustment(sc_m1, adj_id, VoidPayAdjustmentBody(reason="Tu huy"))
        assert ex_sv.value.code == "SELF_APPROVAL_FORBIDDEN" and ex_sv.value.status == 403
        voided = svc.void_pay_adjustment(sc_m2, adj_id, VoidPayAdjustmentBody(reason="Nhap nham thang"))
        assert voided["status"] == "VOIDED"

        # Dong han moc thuong
        closed = svc.close_pay_bonus_rule(sc_m1, uuid.UUID(r200["id"]), ClosePayBonusRuleBody())
        assert closed["valid_to"] is not None

    # IT bi 403 tren cac API luong/thuong/khoan rieng
    from app.core.security import create_access_token
    it_sid = uuid.uuid4()
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                "INSERT INTO sessions (id, user_id, client, refresh_hash, expires_at) "
                "VALUES (:sid, :u, 'admin', :rh, now() + INTERVAL '1 hour')"
            ),
            {"sid": it_sid, "u": it_user, "rh": f"rh-{it_sid}".encode()},
        )
    it_tok = create_access_token(
        user_id=it_user,
        session_id=it_sid,
        client="admin",
    )
    with TestClient(app) as tc:
        for path in ("/api/v1/admin/pay-bonus-rules", "/api/v1/admin/pay-adjustments", f"/api/v1/admin/payroll/preview?month={month_str}"):
            r = tc.get(path, headers={"Authorization": f"Bearer {it_tok}"})
            assert r.status_code == 403, f"IT should get 403 on {path}, got {r.status_code}"


def test_c_wrong_numbers_can_be_fixed_and_units_kept_apart():
    """Nhập nhầm sửa được ngay trong tháng; đóng mốc không đụng tháng cũ; người chuyển đơn vị tính mốc riêng từng nơi."""
    today = datetime.now(VN_TZ).date()
    first = date(today.year, today.month, 1)
    month = first.strftime("%Y-%m")
    start = datetime(first.year, first.month, 1, 0, 0, tzinfo=timezone.utc)
    with get_app_engine().begin() as conn:
        cid, cid2 = _mk_company(conn, "CFIX"), _mk_company(conn, "CNEW")
        mgr1 = _mk_user(conn, cid, "MANAGER", "COMPANY")
        mgr2 = _mk_user(conn, cid, "MANAGER", "COMPANY")
        mgr_new = _mk_user(conn, cid2, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW", name="Chuyen don vi")
        # 3 chuyến ở đơn vị cũ, 2 chuyến ở đơn vị mới, cùng tháng
        for n, (c, trips) in enumerate(((cid, 3), (cid2, 2))):
            plate = f"51B-{uuid.uuid4().hex[:6].upper()}"
            _mk_vehicle(conn, c, plate)
            rid = _mk_route_with_contract(conn, c, f"F{uuid.uuid4().hex[:4]}", first - timedelta(days=30), first + timedelta(days=90))
            did, sa, sh = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
            s, e = start + timedelta(hours=n * 5), start + timedelta(hours=n * 5 + 4)
            conn.execute(
                text("INSERT INTO devices (id, company_id, kind, name, status, vehicle_plate, public_key) VALUES (:i, :c, 'POS', :n, 'ACTIVE', :p, :pk)"),
                {"i": did, "c": c, "n": f"POS-{plate}", "p": plate, "pk": b"pk-" + did.bytes},
            )
            conn.execute(
                text(
                    "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                    "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'DONE')"
                ),
                {"id": sa, "u": crew, "r": rid, "c": c, "p": plate, "wd": first, "s": s, "e": e},
            )
            conn.execute(
                text(
                    "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, closed_at, status) "
                    "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :s, :e, 'RECONCILED')"
                ),
                {"id": sh, "u": crew, "d": did, "c": c, "r": rid, "p": plate, "sa": sa, "s": s, "e": e},
            )
            for i in range(trips):
                conn.execute(
                    text("INSERT INTO trips (id, shift_id, direction, started_at, ended_at) VALUES (:id, :sh, 'OUT', :st, :en)"),
                    {"id": uuid.uuid4(), "sh": sh, "st": s + timedelta(minutes=i * 20), "en": s + timedelta(minutes=i * 20 + 10)},
                )
    m1 = _scope(mgr1, {"MANAGER:COMPANY"}, company_id=cid)
    m2 = _scope(mgr2, {"MANAGER:COMPANY"}, company_id=cid)
    m_new = _scope(mgr_new, {"MANAGER:COMPANY"}, company_id=cid2)

    def rule(scope, threshold, amount):
        with Session(get_app_engine()) as db:
            return Be09Service(db).create_pay_bonus_rule(
                scope,
                CreatePayBonusRuleBody(duty="ATTENDANT", metric="TRIPS", threshold=threshold, amount=amount, valid_from=first),
            )

    def rate(scope, amount):
        with Session(get_app_engine()) as db:
            Be09Service(db).create_pay_rate(
                scope, CreatePayRateBody(duty="ATTENDANT", unit="TRIP", rate=amount, valid_from=today)
            )

    # Đơn giá đặt hai lần cùng ngày: bản sau thắng, danh sách chỉ còn một dòng
    rate(m1, 990_000)
    rate(m1, 55_000)
    # Mốc nhập nhầm số to rồi sửa lại số nhỏ
    rule(m1, 3, 40_000)
    fixed = rule(m1, 3, 4_000)
    rule(m_new, 5, 9_000)  # 3 + 2 = 5 chuyến nhưng ở hai đơn vị nên không đạt
    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        rates = svc.list_pay_rates(m1)["items"]
        assert [r["rate"] for r in rates] == [55_000]
        rules = svc.list_pay_bonus_rules(m1)["items"]
        assert [(r["id"], r["amount"]) for r in rules] == [(fixed["id"], 4_000)]
        old_unit = svc.payroll_preview(m1, month=month)["items"][0]
        assert (old_unit["trips_count"], old_unit["bonus_pay"]) == (3, 12_000)
        assert svc.payroll_preview(m_new, month=month)["items"][0]["bonus_pay"] == 0
        both = StaffAppService(db).get_payroll(_scope(crew, {"CREW"}, company_id=cid, client="staff"), month)
        assert both["bonus_pay"] == 12_000
        # Đóng mốc lùi vào tháng cũ thì chặn
        with pytest.raises(ProblemException) as ex:
            svc.close_pay_bonus_rule(
                m1, uuid.UUID(fixed["id"]), ClosePayBonusRuleBody(valid_to=first - timedelta(days=2))
            )
        assert ex.value.code == "BONUS_RULE_BACKDATED"
        # Lý do giữ nguyên dấu phẩy trong thông báo
        adj = svc.create_pay_adjustment(
            m1, CreatePayAdjustmentBody(user_id=crew, month=month, kind="ALLOWANCE", amount=300_000, reason="Trực lễ, Tết")
        )
        svc.review_pay_adjustment(m2, uuid.UUID(adj["id"]), ReviewPayAdjustmentBody(decision="APPROVED"))
        body = db.execute(
            text("SELECT body FROM notifications WHERE user_id = :u AND kind = 'PAY_ADJUSTMENT'"), {"u": crew}
        ).scalar_one()
        assert "+300.000đ (Trực lễ, Tết)" in body
    with pytest.raises(ValueError):
        CreatePayAdjustmentBody(user_id=crew, month=month, kind="BONUS", amount=3_000_000_000, reason="Quá lớn")


def test_b7_move_trips_between_shifts():
    from app.modules.scheduling.domain.be09_models import MoveShiftTripsBody

    today = datetime.now(VN_TZ).date()
    d = today + timedelta(days=3)
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "B7A")
        cid_other = _mk_company(conn, "B7B")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        mgr_other = _mk_user(conn, cid_other, "MANAGER", "COMPANY")
        center = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
        crew2 = _mk_user(conn, cid, "CREW")
        plate1 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        plate2 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate1)
        _mk_vehicle(conn, cid, plate2)
        rid1 = _mk_route_with_contract(conn, cid, f"B71{uuid.uuid4().hex[:2]}", today - timedelta(days=5), today + timedelta(days=30))
        rid2 = _mk_route_with_contract(conn, cid, f"B72{uuid.uuid4().hex[:2]}", today - timedelta(days=5), today + timedelta(days=30))

    sc_mgr = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)
    sc_other = _scope(mgr_other, {"MANAGER:COMPANY"}, company_id=cid_other)
    sc_center = _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True)
    day_type = "SATURDAY" if d.weekday() == 5 else "SUNDAY_HOLIDAY" if d.weekday() == 6 else "WEEKDAY"

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        svc.create_timetable(
            sc_center,
            CreateTimetableBody(
                route_id=rid1,
                direction="OUT",
                day_type=day_type,
                mode="LIST",
                departure_times=["06:00", "08:00", "10:00", "12:00"],
                duration_min=50,
                valid_from=today + timedelta(days=1),
            ),
        )
        svc.create_timetable(
            sc_center,
            CreateTimetableBody(
                route_id=rid2,
                direction="OUT",
                day_type=day_type,
                mode="LIST",
                departure_times=["15:00", "17:00"],
                duration_min=50,
                valid_from=today + timedelta(days=1),
            ),
        )
        gen1 = svc.generate_shifts_from_timetable(
            sc_mgr,
            GenerateShiftsBody(route_id=rid1, work_date=d, num_vehicles=2, vehicle_plates=[plate1, plate2]),
        )
        gen2 = svc.generate_shifts_from_timetable(
            sc_mgr,
            GenerateShiftsBody(route_id=rid2, work_date=d, num_vehicles=1, vehicle_plates=[plate1]),
        )
        sa1 = uuid.UUID(gen1["items"][0]["id"])
        sa2 = uuid.UUID(gen1["items"][1]["id"])
        sa_other_route = uuid.UUID(gen2["items"][0]["id"])

        trips1 = svc.list_shift_trips(sc_mgr, sa1)["items"]
        trips2 = svc.list_shift_trips(sc_mgr, sa2)["items"]
        assert len(trips1) == 2 and len(trips2) == 2

        # Chuyển 1 chuyến từ sa1 sang sa2 (cùng tuyến, cùng ngày, không trùng giờ)
        moved_trip_id = uuid.UUID(trips1[0]["id"])
        res = svc.move_shift_trips(sc_mgr, sa2, MoveShiftTripsBody(planned_trip_ids=[moved_trip_id]))
        assert res["planned_trip_count"] == 3
        assert len(svc.list_shift_trips(sc_mgr, sa1)["items"]) == 1
        audit_cnt = db.execute(
            text("SELECT COUNT(*) FROM audit_logs WHERE action = 'SHIFT_MOVE_TRIPS' AND entity_id = :eid"),
            {"eid": sa2},
        ).scalar_one()
        assert audit_cnt >= 1

        # Khác tuyến -> 422
        with pytest.raises(ProblemException) as ex_rt:
            svc.move_shift_trips(sc_mgr, sa_other_route, MoveShiftTripsBody(planned_trip_ids=[moved_trip_id]))
        assert ex_rt.value.status == 422

        # Đơn vị khác -> 404
        with pytest.raises(ProblemException) as ex_co:
            svc.move_shift_trips(sc_other, sa2, MoveShiftTripsBody(planned_trip_ids=[moved_trip_id]))
        assert ex_co.value.status == 404

        # Trùng giờ với chuyến đang có ở ca đích -> 409 SHIFT_OVERLAP
        tt_overlap = db.execute(
            text("SELECT id FROM timetables WHERE route_id = :r LIMIT 1"),
            {"r": rid1},
        ).scalar_one()
        overlap_pt = uuid.uuid4()
        target_first_dep = svc.list_shift_trips(sc_mgr, sa2)["items"][0]["departure_time"]
        db.execute(
            text(
                "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) "
                "VALUES (:id, :tt, CAST(:dep AS time) + INTERVAL '10 minutes', CAST(:dep AS time) + INTERVAL '50 minutes')"
            ),
            {"id": overlap_pt, "tt": tt_overlap, "dep": target_first_dep},
        )
        db.execute(
            text("INSERT INTO shift_assignment_trips (shift_assignment_id, planned_trip_id) VALUES (:sa, :pt)"),
            {"sa": sa1, "pt": overlap_pt},
        )
        db.commit()
        with pytest.raises(ProblemException) as ex_ov:
            svc.move_shift_trips(sc_mgr, sa2, MoveShiftTripsBody(planned_trip_ids=[overlap_pt]))
        assert ex_ov.value.code == "SHIFT_OVERLAP" and ex_ov.value.status == 409

        # Ca đích đã mở -> 409 SHIFT_ALREADY_OPEN
        db.execute(text("UPDATE shift_assignments SET status = 'OPEN', user_id = :u WHERE id = :id"), {"u": crew2, "id": sa2})
        db.commit()
        rem_id = uuid.UUID(svc.list_shift_trips(sc_mgr, sa1)["items"][0]["id"])
        with pytest.raises(ProblemException) as ex_open:
            svc.move_shift_trips(sc_mgr, sa2, MoveShiftTripsBody(planned_trip_ids=[rem_id]))
        assert ex_open.value.code == "SHIFT_ALREADY_OPEN" and ex_open.value.status == 409


def test_d2_company_attention_priority_isolation_and_rbac():
    from app.core.security import create_access_token
    from app.modules.reporting.application.service import ReportingService

    today = datetime.now(VN_TZ).date()
    first_of_month = date(today.year, today.month, 1)
    now_utc = datetime.now(timezone.utc)

    with get_app_engine().begin() as conn:
        cid_a = _mk_company(conn, "D2A")
        cid_b = _mk_company(conn, "D2B")
        mgr1 = _mk_user(conn, cid_a, "MANAGER", "COMPANY", name="QL A1")
        mgr2 = _mk_user(conn, cid_a, "MANAGER", "COMPANY", name="QL A2")
        mgr_b = _mk_user(conn, cid_b, "MANAGER", "COMPANY", name="QL B1")
        it_a = _mk_user(conn, cid_a, "IT", name="IT A")
        crew_a = _mk_user(conn, cid_a, "CREW", name="NV A")
        pax = _mk_user(conn, None, "PASSENGER", name="Khach D2")
        plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
        plate2 = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid_a, plate)
        _mk_vehicle(conn, cid_a, plate2)
        rid_a = _mk_route_with_contract(conn, cid_a, f"D2{uuid.uuid4().hex[:3]}", today - timedelta(days=5), today + timedelta(days=30))

        dev_active = uuid.uuid4()
        dev_pending = uuid.uuid4()
        conn.execute(
            text("INSERT INTO devices (id, company_id, kind, name, status, vehicle_plate, public_key) VALUES (:i, :c, 'POS', 'POS-D2', 'ACTIVE', :p, :pk)"),
            {"i": dev_active, "c": cid_a, "p": plate, "pk": b"pk-" + dev_active.bytes},
        )
        conn.execute(
            text("INSERT INTO devices (id, company_id, kind, name, status, pairing_code, public_key) VALUES (:i, :c, 'POS', NULL, 'PENDING', :pc, :pk)"),
            {"i": dev_pending, "c": cid_a, "pc": f"D2{uuid.uuid4().hex[:4].upper()}", "pk": b"pk-" + dev_pending.bytes},
        )

        # 1. SOS mở
        sa_open = uuid.uuid4()
        sh_open = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'OPEN')"
            ),
            {"id": sa_open, "u": crew_a, "r": rid_a, "c": cid_a, "p": plate, "wd": today, "s": now_utc - timedelta(hours=1), "e": now_utc + timedelta(hours=4)},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, status) "
                "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :op, 'OPEN')"
            ),
            {"id": sh_open, "u": crew_a, "d": dev_active, "c": cid_a, "r": rid_a, "p": plate, "sa": sa_open, "op": now_utc - timedelta(hours=1)},
        )
        conn.execute(
            text(
                "INSERT INTO incidents (id, shift_id, user_id, device_id, company_id, route_id, vehicle_plate, kind, status, pressed_at) "
                "VALUES (:id, :sh, :u, :d, :c, :r, :p, 'BREAKDOWN', 'NEW', :pr)"
            ),
            {"id": uuid.uuid4(), "sh": sh_open, "u": crew_a, "d": dev_active, "c": cid_a, "r": rid_a, "p": plate, "pr": now_utc},
        )

        # 2. Ca thiếu người hôm nay
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'NEEDS_REPLACEMENT')"
            ),
            {"id": uuid.uuid4(), "u": crew_a, "r": rid_a, "c": cid_a, "p": plate2, "wd": today, "s": now_utc + timedelta(hours=1), "e": now_utc + timedelta(hours=6)},
        )

        # 4. Ca CLOSED quá hạn > 12h
        sa_closed = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'DONE')"
            ),
            {"id": sa_closed, "u": crew_a, "r": rid_a, "c": cid_a, "p": plate, "wd": today - timedelta(days=1), "s": now_utc - timedelta(hours=24), "e": now_utc - timedelta(hours=16)},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, closed_at, status, cash_collected) "
                "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :op, :cl, 'CLOSED', 50000)"
            ),
            {"id": uuid.uuid4(), "u": crew_a, "d": dev_active, "c": cid_a, "r": rid_a, "p": plate, "sa": sa_closed, "op": now_utc - timedelta(hours=24), "cl": now_utc - timedelta(hours=16)},
        )

        # 5. Ca DISCREPANCY chưa xử lý do mgr1 nhận tiền
        sa_disc = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', TRUE, :s, :e, 'DONE')"
            ),
            {"id": sa_disc, "u": crew_a, "r": rid_a, "c": cid_a, "p": plate, "wd": today, "s": now_utc - timedelta(hours=8), "e": now_utc - timedelta(hours=2)},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, user_id, device_id, role, company_id, route_id, vehicle_plate, shift_assignment_id, opened_at, closed_at, status, cash_collected, cash_received, received_by, received_at) "
                "VALUES (:id, :u, :d, 'CREW', :c, :r, :p, :sa, :op, :cl, 'DISCREPANCY', 80000, 75000, :rb, :cl)"
            ),
            {"id": uuid.uuid4(), "u": crew_a, "d": dev_active, "c": cid_a, "r": rid_a, "p": plate, "sa": sa_disc, "op": now_utc - timedelta(hours=8), "cl": now_utc - timedelta(hours=2), "rb": mgr1},
        )

        # 6. Đơn nghỉ chờ duyệt
        conn.execute(
            text(
                "INSERT INTO staff_absences (id, user_id, company_id, from_date, to_date, kind, reason, urgent, status) "
                "VALUES (:i, :u, :c, :d, :d, 'SICK', 'Om', TRUE, 'PENDING')"
            ),
            {"i": uuid.uuid4(), "u": crew_a, "c": cid_a, "d": today + timedelta(days=1)},
        )

        # 7. Khoản lương chờ duyệt do mgr1 tạo
        conn.execute(
            text(
                "INSERT INTO pay_adjustments (id, company_id, user_id, month, kind, amount, reason, status, created_by) "
                "VALUES (:i, :c, :u, :m, 'ALLOWANCE', 200000, 'Phu cap D2', 'PENDING', :cb)"
            ),
            {"i": uuid.uuid4(), "c": cid_a, "u": crew_a, "m": first_of_month, "cb": mgr1},
        )

        # 8. Đề nghị đổi số chờ xác nhận (do IT tạo)
        conn.execute(
            text("UPDATE users SET pending_phone = :np, pending_phone_by = :by, pending_phone_requested_at = :at WHERE id = :u"),
            {"np": f"098{int(uuid.uuid4().hex[:7], 16) % 10000000:07d}", "by": it_a, "at": now_utc, "u": crew_a},
        )

        # 9. Phản ánh mở
        conn.execute(
            text(
                "INSERT INTO service_feedback (id, user_id, company_id, route_id, kind, occurred_at, description, status) "
                "VALUES (:i, :u, :c, :r, 'LOST_ITEM', :occ, 'Quen do', 'OPEN')"
            ),
            {"i": uuid.uuid4(), "u": pax, "c": cid_a, "r": rid_a, "occ": now_utc - timedelta(hours=1)},
        )

        it_sid = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO sessions (id, user_id, client, refresh_hash, expires_at) "
                "VALUES (:sid, :u, 'admin', :rh, now() + INTERVAL '1 hour')"
            ),
            {"sid": it_sid, "u": it_a, "rh": f"rh-{it_sid}".encode()},
        )

    # Dùng get_report_engine() để kiểm luôn quyền SELECT của tb_report trên mọi bảng liên quan
    with Session(get_report_engine()) as db:
        svc = ReportingService(db)
        res_m1 = svc.get_company_attention(_scope(mgr1, {"MANAGER:COMPANY"}, company_id=cid_a))
        res_m2 = svc.get_company_attention(_scope(mgr2, {"MANAGER:COMPANY"}, company_id=cid_a))
        res_b = svc.get_company_attention(_scope(mgr_b, {"MANAGER:COMPANY"}, company_id=cid_b))

        # Đúng thứ tự ưu tiên 9 mức
        kinds = [x["kind"] for x in res_m1["items"]]
        assert kinds == [
            "SOS",
            "SHIFT_NEEDS_REPLACEMENT",
            "PENDING_DEVICE",
            "OVERDUE_CASH",
            "DISCREPANCY_SHIFT",
            "PENDING_ABSENCE",
            "PENDING_PAY_ADJUSTMENT",
            "PENDING_PHONE_CHANGE",
            "OPEN_FEEDBACK",
        ]

        # mgr1 tự nhận tiền ca lệch và tự tạo khoản lương -> waiting_other_manager=True; mgr2 -> False
        disc_m1 = next(x for x in res_m1["items"] if x["kind"] == "DISCREPANCY_SHIFT")
        disc_m2 = next(x for x in res_m2["items"] if x["kind"] == "DISCREPANCY_SHIFT")
        assert disc_m1["waiting_other_manager"] is True and disc_m1["action_path"] is None
        assert disc_m2["waiting_other_manager"] is False and disc_m2["action_path"] is not None

        pay_m1 = next(x for x in res_m1["items"] if x["kind"] == "PENDING_PAY_ADJUSTMENT")
        pay_m2 = next(x for x in res_m2["items"] if x["kind"] == "PENDING_PAY_ADJUSTMENT")
        assert pay_m1["waiting_other_manager"] is True and res_m1["counts"]["payroll"] == 0
        assert pay_m2["waiting_other_manager"] is False and res_m2["counts"]["payroll"] == 1

        # Đơn vị B không thấy bất kỳ dữ liệu nào của đơn vị A
        assert res_b["items"] == []
        assert res_b["counts"] == {"sos": 0, "dispatch": 0, "cash": 0, "payroll": 0, "staff": 0}

    # IT gọi HTTP /dashboard/company-attention -> 403
    it_tok = create_access_token(
        user_id=it_a,
        session_id=it_sid,
        client="admin",
    )
    with TestClient(app) as tc:
        r = tc.get("/api/v1/admin/dashboard/company-attention", headers={"Authorization": f"Bearer {it_tok}"})
        assert r.status_code == 403


