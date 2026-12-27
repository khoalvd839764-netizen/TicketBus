"""BE10 tests: company-onboarding qua ChangeRequests COMPANY, auto-ACTIVE, chồng hợp đồng đồng thời, chuyển tuyến B->A, phù hiệu, tạm ngừng & chấm dứt."""
from __future__ import annotations

import concurrent.futures
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope, RoleGrant
from app.modules.identity.application.be10_service import Be10Service
from app.modules.pos_ops.application.service import PosOpsService
from app.modules.pos_ops.domain.models import OpenShiftRequest
from app.modules.reporting.application.be08_service import Be08Service
from app.modules.reporting.application.service import ReportingService
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import AssignShiftBody


def _mk_user(conn, company_id: uuid.UUID | None, role: str, scope: str | None = None, with_session: bool = False) -> uuid.UUID:
    uid = uuid.uuid4()
    uhex = uid.hex[:8]
    conn.execute(
        text(
            "INSERT INTO users (id, phone, username, full_name, company_id, status) "
            "VALUES (:id, :p, :un, :fn, :cid, 'ACTIVE')"
        ),
        {"id": uid, "p": f"097{int(uhex, 16) % 10000000:07d}", "un": f"b10_{uhex}", "fn": f"B10 {uhex}", "cid": company_id},
    )
    conn.execute(
        text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"),
        {"u": uid, "r": role, "s": scope},
    )
    if with_session:
        conn.execute(
            text(
                "INSERT INTO sessions (id, user_id, client, refresh_hash, expires_at) "
                "VALUES (:s, :u, 'admin', :h, now() + interval '1 day')"
            ),
            {"s": uuid.uuid4(), "u": uid, "h": f"h-{uid.hex}"},
        )
    return uid


def _mk_route(conn, ref_prefix: str = "R10") -> uuid.UUID:
    rid = uuid.uuid4()
    fg = uuid.uuid4()
    conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"), {"id": fg, "n": f"FG10-{rid.hex[:6]}"})
    conn.execute(
        text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'HCMC', :ref, :n)"),
        {"id": rid, "ref": f"{ref_prefix}{rid.hex[:3]}", "n": f"Tuyen {rid.hex[:4]}"},
    )
    conn.execute(
        text(
            "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) "
            "VALUES (:id, :r, :fg, 'FLAT', '2025-01-01')"
        ),
        {"id": uuid.uuid4(), "r": rid, "fg": fg},
    )
    return rid


def _scope(uid: uuid.UUID, roles: set[str], company_id: uuid.UUID | None = None, global_access: bool = False, device_id: uuid.UUID | None = None) -> DataScope:
    return DataScope(
        user_id=uid,
        session_id=uuid.uuid4(),
        client="admin",
        roles=tuple(RoleGrant(*r.split(":", 1)) for r in roles),
        company_id=company_id,
        global_access=global_access,
        device_id=device_id,
    )


def test_onboarding_auto_active_suspend_reopen_and_open_shift_blocked():
    with get_app_engine().begin() as conn:
        center = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
        admin = _mk_user(conn, None, "ADMIN")
        rid = _mk_route(conn, "OB")

    today = date.today()
    bc = f"031{uuid.uuid4().hex[:7]}"
    ln = f"GP-{uuid.uuid4().hex[:6]}"
    cno = f"HD-{uuid.uuid4().hex[:6]}"

    # 1. Center uploads license image & drafts/submits COMPANY onboarding CR -> Admin approves -> PENDING
    import base64
    _png_1x1 = base64.b64encode(
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    ).decode("ascii")
    with Session(get_app_engine()) as db:
        center_scope = _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True)
        doc_key = Be10Service(db).upload_company_document(center_scope, _png_1x1)["document_key"]
        cr = Be08Service(db).create_change_request(
            center_scope,
            kind="COMPANY",
            target_key=f"company:new:{bc}",
            company_id=None,
            after={
                "name": "Cong ty Van tai Moi",
                "business_code": bc,
                "address": "123 Le Loi, Q1",
                "legal_representative": "Nguyen Van A",
                "license_no": ln,
                "license_issued_at": "2025-01-01",
                "license_issuer": "So GTVT TP.HCM",
                "license_document_url": doc_key,
                "has_bus_type": True,
                "contract": {
                    "contract_no": cno,
                    "award_type": "TENDER",
                    "decision_no": "QD-10/2026",
                    "starts_on": today.isoformat(),
                    "ends_on": (today + timedelta(days=365)).isoformat(),
                    "route_ids": [str(rid)],
                },
            },
            reason="Don vi trung thau moi",
            decision_no="QD-10/2026",
            effective_from=None,
            submit=True,
        )
        approved = Be08Service(db).approve_change_request(_scope(admin, {"ADMIN"}, global_access=True), uuid.UUID(cr["id"]))
        assert approved["status"] == "APPROVED"

    with get_app_engine().connect() as conn:
        cid = conn.execute(text("SELECT id FROM transport_companies WHERE business_code = :bc"), {"bc": bc}).scalar_one()

    # 2. Readiness shows missing 2 managers, 1 IT, 1 vehicle; PENDING cannot open shift
    with Session(get_app_engine()) as db:
        detail = Be10Service(db).get_company_detail(_scope(admin, {"ADMIN"}, global_access=True), cid)
        assert detail["status"] == "PENDING"
        assert detail["readiness"]["ready"] is False
        assert len(detail["readiness"]["missing"]) == 3

    with get_app_engine().begin() as conn:
        mgr1 = _mk_user(conn, cid, "MANAGER", "COMPANY", with_session=True)
        _mk_user(conn, cid, "MANAGER", "COMPANY", with_session=True)
        _mk_user(conn, cid, "IT", None, with_session=True)
        crew = _mk_user(conn, cid, "CREW")
        dev_id = uuid.uuid4()
        conn.execute(
            text("INSERT INTO devices (id, company_id, kind, name, public_key, status) VALUES (:d, :c, 'POS', 'POS-B10', :pk, 'ACTIVE')"),
            {"d": dev_id, "c": cid, "pk": b"test-pk-b10"},
        )
        sa_id = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, '51B-B10A', :d, 'CREW', 'ATTENDANT', TRUE, now()-interval '1h', now()+interval '5h', 'PUBLISHED')"
            ),
            {"id": sa_id, "u": crew, "r": rid, "c": cid, "d": today},
        )

    # Opening shift while PENDING is rejected
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex_p:
            PosOpsService(db).open_pos_shift(
                _scope(crew, {"CREW"}, company_id=cid, device_id=dev_id),
                OpenShiftRequest(assignment_id=sa_id, device_time=int(datetime.now(timezone.utc).timestamp() * 1000)),
            )
        assert ex_p.value.status == 403

    # 3. Adding active vehicle triggers automatic PENDING -> ACTIVE!
    with Session(get_app_engine()) as db:
        v = Be10Service(db).create_vehicle(
            _scope(mgr1, {"MANAGER:COMPANY"}, company_id=cid),
            plate="51B-B10A",
            seats=45,
            badge_no="PH-B10A",
            badge_expires_on=today + timedelta(days=180),
        )
        assert v["company_activated"] is True
        detail2 = Be10Service(db).get_company_detail(_scope(admin, {"ADMIN"}, global_access=True), cid)
        assert detail2["status"] == "ACTIVE"

    # 4. Suspend immediately by Center Manager -> blocks new shift open, then Reopen via ChangeRequest
    with Session(get_app_engine()) as db:
        susp = Be10Service(db).suspend_company(_scope(center, {"MANAGER:CENTER_OPS"}, global_access=True), cid, "Thu hoi giay phep")
        assert susp["status"] == "SUSPENDED"
        with pytest.raises(ProblemException) as ex_s:
            PosOpsService(db).open_pos_shift(
                _scope(crew, {"CREW"}, company_id=cid, device_id=dev_id),
                OpenShiftRequest(assignment_id=sa_id, device_time=int(datetime.now(timezone.utc).timestamp() * 1000)),
            )
        assert ex_s.value.status == 403

        cr_reopen = Be08Service(db).create_change_request(
            _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True),
            kind="COMPANY",
            target_key=f"company:{cid}:reopen",
            company_id=cid,
            after={"reason": "Da khac phuc"},
            reason="Mo lai don vi",
            decision_no=None,
            effective_from=None,
            submit=True,
        )
        Be08Service(db).approve_change_request(_scope(admin, {"ADMIN"}, global_access=True), uuid.UUID(cr_reopen["id"]))
        detail3 = Be10Service(db).get_company_detail(_scope(admin, {"ADMIN"}, global_access=True), cid)
        assert detail3["status"] == "ACTIVE"


def test_route_transfer_contract_date_scoping_and_report_isolation_and_concurrent_overlap():
    with get_app_engine().begin() as conn:
        center = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
        admin = _mk_user(conn, None, "ADMIN")
        rid = _mk_route(conn, "TR")
        # Company B runs route up to day+5; Company A takes over from day+6
        comp_b = uuid.uuid4()
        comp_a = uuid.uuid4()
        for cid, tag in [(comp_b, "B"), (comp_a, "A")]:
            conn.execute(
                text(
                    "INSERT INTO transport_companies (id, name, business_code, address, legal_representative, license_no, license_issued_at, license_issuer, license_document_url, status) "
                    "VALUES (:id, :n, :bc, 'HCM', 'Rep', :ln, '2025-01-01', 'So', 'doc.pdf', 'ACTIVE')"
                ),
                {"id": cid, "n": f"DV {tag}", "bc": f"BC-{tag}-{cid.hex[:6]}", "ln": f"LN-{tag}-{cid.hex[:6]}"},
            )
        mgr_a = _mk_user(conn, comp_a, "MANAGER", "COMPANY")
        mgr_b = _mk_user(conn, comp_b, "MANAGER", "COMPANY")
        crew_a = _mk_user(conn, comp_a, "CREW")
        crew_b = _mk_user(conn, comp_b, "CREW")
        today = date.today()
        d_b_end = today + timedelta(days=5)
        d_a_start = today + timedelta(days=6)
        d_a_end = today + timedelta(days=60)
        cc_b, cc_a = uuid.uuid4(), uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on) "
                "VALUES (:cb, :b, :nb, 'ORDER', 'QD-B', :s0, :e0), (:ca, :a, :na, 'TENDER', 'QD-A', :s1, :e1)"
            ),
            {"cb": cc_b, "b": comp_b, "nb": f"HD-B-{cc_b.hex[:6]}", "s0": today - timedelta(days=30), "e0": d_b_end,
             "ca": cc_a, "a": comp_a, "na": f"HD-A-{cc_a.hex[:6]}", "s1": d_a_start, "e1": d_a_end},
        )
        conn.execute(
            text(
                "INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) "
                "VALUES (:cb, :r, :s0, :e0), (:ca, :r, :s1, :e1)"
            ),
            {"cb": cc_b, "ca": cc_a, "r": rid, "s0": today - timedelta(days=30), "e0": d_b_end, "s1": d_a_start, "e1": d_a_end},
        )
        # Seed historical shift & scan for B yesterday
        dev_b = uuid.uuid4()
        sh_b = uuid.uuid4()
        tr_b = uuid.uuid4()
        sa_b_old = uuid.uuid4()
        conn.execute(
            text("INSERT INTO devices (id, company_id, kind, name, public_key, status) VALUES (:d, :c, 'POS', 'POS-OLD-B', :pk, 'ACTIVE')"),
            {"d": dev_b, "c": comp_b, "pk": b"test-pk-oldb"},
        )
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, :u, :r, :c, '51B-OLDB', :wd, 'CREW', 'ATTENDANT', TRUE, now()-interval '1 day', now()-interval '20 hours', 'DONE')"
            ),
            {"id": sa_b_old, "u": crew_b, "r": rid, "c": comp_b, "wd": today - timedelta(days=1)},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, device_id, user_id, company_id, route_id, vehicle_plate, status, opened_at, closed_at, received_at, role, shift_assignment_id, cash_collected, cash_received) "
                "VALUES (:sh, :d, :u, :c, :r, '51B-OLDB', 'RECONCILED', now()-interval '1 day', now()-interval '20 hours', now()-interval '19 hours', 'CREW', :sa, 7000, 7000)"
            ),
            {"sh": sh_b, "d": dev_b, "u": crew_b, "c": comp_b, "r": rid, "sa": sa_b_old},
        )
        conn.execute(
            text("INSERT INTO trips (id, shift_id, direction, started_at, ended_at) VALUES (:t, :sh, 'OUT', now()-interval '23 hours', now()-interval '22 hours')"),
            {"t": tr_b, "sh": sh_b},
        )
        conn.execute(
            text(
                "INSERT INTO scan_logs (id, device_id, trip_id, method, tap, stop_seq, mode, fare_charged, fare_rule_applied, pos_result, scanned_at) "
                "VALUES (:id, :d, :t, 'CASH', 'ON', 1, 'ONLINE', 7000, 'BASE', 'GREEN', now()-interval '23 hours')"
            ),
            {"id": uuid.uuid4(), "d": dev_b, "t": tr_b},
        )
        # Update routes.company_id to A to simulate route handoff
        conn.execute(text("UPDATE routes SET company_id = :a WHERE id = :r"), {"a": comp_a, "r": rid})

        # Seed expired vehicle for A
        conn.execute(
            text(
                "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
                "VALUES (:id, :c, '51B-EXPA', 45, 'PH-EXP', :exp, 'ACTIVE')"
            ),
            {"id": uuid.uuid4(), "c": comp_a, "exp": today - timedelta(days=1)},
        )

        # Seed active vehicles for A and B (B15 requires registered vehicles)
        for v_cid, v_pl in [(comp_a, "51B-OK1"), (comp_a, "51B-OK2"), (comp_b, "51B-OK3")]:
            conn.execute(
                text(
                    "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
                    "VALUES (:id, :c, :p, 45, :bn, '2029-12-31', 'ACTIVE')"
                ),
                {"id": uuid.uuid4(), "c": v_cid, "p": v_pl, "bn": f"PH-{v_pl}"},
            )

        # Create unassigned shifts to test contract date boundaries
        sa_a_early, sa_a_ok, sa_b_late = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        for sid, cid, wd, pl in [
            (sa_a_early, comp_a, d_b_end, "51B-OK1"),
            (sa_a_ok, comp_a, d_a_start, "51B-OK2"),
            (sa_b_late, comp_b, d_a_start, "51B-OK3"),
        ]:
            s_dt = datetime(wd.year, wd.month, wd.day, 1, 0, tzinfo=timezone.utc)
            conn.execute(
                text(
                    "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                    "VALUES (:id, NULL, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', FALSE, :s, :e, 'DRAFT')"
                ),
                {"id": sid, "r": rid, "c": cid, "p": pl, "wd": wd, "s": s_dt, "e": s_dt + timedelta(hours=4)},
            )

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        # A cannot schedule before d_a_start
        with pytest.raises(ProblemException) as ex1:
            svc.assign_shift(_scope(mgr_a, {"MANAGER:COMPANY"}, company_id=comp_a), sa_a_early, AssignShiftBody(user_id=crew_a))
        assert ex1.value.code == "CONTRACT_ROUTE_FORBIDDEN"

        # A cannot use expired badge vehicle
        with pytest.raises(ProblemException) as ex_v:
            svc.assign_shift(
                _scope(mgr_a, {"MANAGER:COMPANY"}, company_id=comp_a),
                sa_a_ok,
                AssignShiftBody(user_id=crew_a, vehicle_plate="51B-EXPA"),
            )
        assert ex_v.value.code == "VEHICLE_BADGE_EXPIRED"

        # A CAN schedule on d_a_start
        ok_a = svc.assign_shift(_scope(mgr_a, {"MANAGER:COMPANY"}, company_id=comp_a), sa_a_ok, AssignShiftBody(user_id=crew_a))
        assert ok_a["status"] == "PUBLISHED"

        # B CANNOT schedule on d_a_start (after B's contract ended)
        with pytest.raises(ProblemException) as ex2:
            svc.assign_shift(_scope(mgr_b, {"MANAGER:COMPANY"}, company_id=comp_b), sa_b_late, AssignShiftBody(user_id=crew_b))
        assert ex2.value.code == "CONTRACT_ROUTE_FORBIDDEN"

        # Report isolation: A sees 0 rides from yesterday; B still sees its 1 ride (7000d)
        rep_a = ReportingService(db).get_report(
            _scope(mgr_a, {"MANAGER:COMPANY"}, company_id=comp_a),
            kind="revenue",
            date_from=(today - timedelta(days=2)).isoformat(),
            date_to=today.isoformat(),
            group_by="route",
        )
        rep_b = ReportingService(db).get_report(
            _scope(mgr_b, {"MANAGER:COMPANY"}, company_id=comp_b),
            kind="revenue",
            date_from=(today - timedelta(days=2)).isoformat(),
            date_to=today.isoformat(),
            group_by="route",
        )
        assert sum(r.get("total_revenue", r.get("revenue", 0)) for r in rep_a["rows"]) == 0
        assert sum(r.get("total_revenue", r.get("revenue", 0)) for r in rep_b["rows"]) == 7000

    # Concurrent contract approval overlap on same route -> exactly one succeeds, one fails 409
    ov_s = (d_a_end + timedelta(days=1)).isoformat()
    ov_e = (d_a_end + timedelta(days=30)).isoformat()
    with Session(get_app_engine()) as db:
        cr1 = Be08Service(db).create_change_request(
            _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True),
            kind="COMPANY",
            target_key=f"company:{comp_a}:contract",
            company_id=comp_a,
            after={"contract_no": f"HD-OV1-{uuid.uuid4().hex[:6]}", "award_type": "TENDER", "decision_no": "QD1", "starts_on": ov_s, "ends_on": ov_e, "route_ids": [str(rid)]},
            reason="Hop dong 1",
            decision_no="QD1",
            effective_from=None,
            submit=True,
        )
        cr2 = Be08Service(db).create_change_request(
            _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True),
            kind="COMPANY",
            target_key=f"company:{comp_b}:contract",
            company_id=comp_b,
            after={"contract_no": f"HD-OV2-{uuid.uuid4().hex[:6]}", "award_type": "TENDER", "decision_no": "QD2", "starts_on": ov_s, "ends_on": ov_e, "route_ids": [str(rid)]},
            reason="Hop dong 2",
            decision_no="QD2",
            effective_from=None,
            submit=True,
        )

    def _approve(cid_str: str) -> str:
        with Session(get_app_engine()) as db:
            try:
                Be08Service(db).approve_change_request(_scope(admin, {"ADMIN"}, global_access=True), uuid.UUID(cid_str))
                return "OK"
            except ProblemException as exc:
                return exc.code

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        res_ov = list(pool.map(_approve, [cr1["id"], cr2["id"]]))
    assert sorted(res_ov) == ["CONTRACT_ROUTE_OVERLAP", "OK"]
