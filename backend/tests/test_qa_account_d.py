"""Tests for QA group [D]: BUG-026, BUG-036, BUG-056, BUG-072, BUG-076, BUG-080."""

from __future__ import annotations

import time
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import create_access_token, hash_password
from app.main import app
from tests.device_auth_helpers import counter_signed_login, generate_device_keypair
from tests.qr_helper import make_real_qr
from tests.test_dot8_be09 import _mk_user
from tests.test_it_support_actions import _mk_session, _sql

client = TestClient(app)


def _ensure_company(name_prefix: str = "QA-D") -> uuid.UUID:
    eng = get_app_engine()
    cid = uuid.uuid4()
    s = uuid.uuid4().hex[:6]
    with eng.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO transport_companies (
                    id, name, business_code, address, legal_representative,
                    license_no, license_issued_at, license_issuer, license_document_url, status
                ) VALUES (
                    :id, :n, :bc, 'TP.HCM', 'Đại diện QA',
                    :ln, '2025-01-01', 'Sở GTVT TP.HCM', 'license.pdf', 'ACTIVE'
                )
                """
            ),
            {
                "id": cid,
                "n": f"{name_prefix} {s}",
                "bc": f"038{uuid.uuid4().int % 10_000_000:07d}",
                "ln": f"GP-{s}-{uuid.uuid4().hex[:4]}",
            },
        )
    return cid


def _bearer(uid: uuid.UUID, cli: str, device_id: uuid.UUID | None = None) -> dict[str, str]:
    sid = _mk_session(uid, cli)
    if device_id is not None:
        _sql("UPDATE sessions SET device_id = :d WHERE id = :s", d=device_id, s=sid)
    return {"Authorization": f"Bearer {create_access_token(session_id=sid, user_id=uid, client=cli)}"}


def test_bug026_it_resend_activation_pending_and_rate_limit():
    c1 = _ensure_company("QA-D-C1")
    c2 = _ensure_company("QA-D-C2")
    with get_app_engine().begin() as conn:
        it_id = _mk_user(conn, c1, "IT")
        staff_pending = _mk_user(conn, c1, "CREW")
        staff_hourly = _mk_user(conn, c1, "CREW")
        staff_active = _mk_user(conn, c1, "CREW")
        other_pending = _mk_user(conn, c2, "CREW")
    _sql("UPDATE users SET status = 'PENDING' WHERE id IN (:a, :b, :c)", a=staff_pending, b=staff_hourly, c=other_pending)
    it_h = _bearer(it_id, "admin")

    # Cross-company PENDING user returns 404
    r_cross = client.post(f"/api/v1/admin/users/{other_pending}/resend-activation", headers=it_h)
    assert r_cross.status_code == 404

    # ACTIVE staff user rejected with USER_NOT_PENDING
    r_act = client.post(f"/api/v1/admin/users/{staff_active}/resend-activation", headers=it_h)
    assert r_act.status_code == 409
    assert r_act.json()["code"] == "USER_NOT_PENDING"

    # First resend succeeds, no dev_otp leaked to IT
    r1 = client.post(f"/api/v1/admin/users/{staff_pending}/resend-activation", headers=it_h)
    assert r1.status_code == 200, r1.text
    body = r1.json()
    assert body["status"] == "sent"
    assert body["resend_after"] == 60
    assert "dev_otp" not in body

    # Immediate second resend hits 429 cooldown
    r2 = client.post(f"/api/v1/admin/users/{staff_pending}/resend-activation", headers=it_h)
    assert r2.status_code == 429
    assert r2.json()["code"] == "RATE_LIMITED"

    # Hourly cap (5 per hour) via separate append-only audit log entries
    for i in range(5):
        with get_app_engine().begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO audit_logs (id, actor_id, action, entity, entity_id, at)
                    VALUES (:id, :actor, 'USER_PASSWORD_RESET_LINK', 'users', :u, now() - make_interval(mins => :m))
                    """
                ),
                {"id": uuid.uuid4(), "actor": it_id, "u": staff_hourly, "m": 10 + i},
            )
    r_cap = client.post(f"/api/v1/admin/users/{staff_hourly}/resend-activation", headers=it_h)
    assert r_cap.status_code == 429
    assert r_cap.json()["code"] == "RATE_LIMITED"

    # Also verify OTP challenge was created with RESET_PASSWORD purpose
    otp_cnt = _sql(
        "SELECT COUNT(*) FROM otp_challenges WHERE user_id = :u AND purpose = 'RESET_PASSWORD'",
        u=staff_pending,
    )[0][0]
    assert otp_cnt == 1


def test_bug036_admin_remove_single_center_scope_immediate():
    with get_app_engine().begin() as conn:
        admin_id = _mk_user(conn, None, "ADMIN")
        center_id = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
    _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'MANAGER', 'CENTER_CARE')", u=center_id)

    admin_h = _bearer(admin_id, "admin")
    center_h = _bearer(center_id, "admin")

    # Initially has both scopes
    assert client.get("/api/v1/admin/timetables", headers=center_h).status_code == 200
    assert client.get("/api/v1/admin/complaints", headers=center_h).status_code == 200

    # Admin removes CENTER_CARE -> takes effect immediately, status stays ACTIVE
    res = client.patch(
        f"/api/v1/admin/users/{center_id}",
        headers=admin_h,
        json={"roles": [{"role": "MANAGER", "scope": "CENTER_OPS"}]},
    )
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "ACTIVE"
    assert res.json()["roles"] == [{"role": "MANAGER", "scope": "CENTER_OPS"}]

    # Existing token immediately loses CENTER_CARE but keeps CENTER_OPS
    assert client.get("/api/v1/admin/timetables", headers=center_h).status_code == 200
    assert client.get("/api/v1/admin/complaints", headers=center_h).status_code == 403


def test_bug056_passenger_update_display_name_and_ekyc_lock():
    with get_app_engine().begin() as conn:
        pax_plain = _mk_user(conn, None, "PASSENGER")
        pax_ekyc = _mk_user(conn, None, "PASSENGER")
    _sql("UPDATE users SET full_name = 'Tên Cũ', ekyc_verified = FALSE, ekyc_status = 'NONE' WHERE id = :u", u=pax_plain)
    _sql(
        "UPDATE users SET full_name = 'Nguyễn Văn Thật', ekyc_verified = TRUE, ekyc_status = 'APPROVED' WHERE id = :u",
        u=pax_ekyc,
    )

    h_plain = _bearer(pax_plain, "passenger")
    h_ekyc = _bearer(pax_ekyc, "passenger")

    # Validation rejects too-short name
    r_bad = client.patch("/api/v1/passenger/me", headers=h_plain, json={"full_name": "A"})
    assert r_bad.status_code == 422

    # Unverified passenger can change display name
    r_ok = client.patch("/api/v1/passenger/me", headers=h_plain, json={"full_name": "  Trần   Minh Anh  "})
    assert r_ok.status_code == 200, r_ok.text
    assert r_ok.json()["full_name"] == "Trần Minh Anh"

    # Verified passenger cannot change to a different name
    r_lock = client.patch("/api/v1/passenger/me", headers=h_ekyc, json={"full_name": "Người Khác"})
    assert r_lock.status_code == 409
    assert r_lock.json()["code"] == "NAME_LOCKED_BY_EKYC"

    # Verified passenger submitting same name (different case/spaces) succeeds without changing canonical name
    r_same = client.patch("/api/v1/passenger/me", headers=h_ekyc, json={"full_name": "  nguyễn   văn thật "})
    assert r_same.status_code == 200
    assert r_same.json()["full_name"] == "Nguyễn Văn Thật"


def test_bug072_change_password_revokes_sessions_and_rate_limits():
    cid = _ensure_company("QA-D-PW")
    old_pw = "OldPass@123"
    new_pw = "NewPass@456"
    with get_app_engine().begin() as conn:
        uid = _mk_user(conn, cid, "CREW")
        uid2 = _mk_user(conn, cid, "CREW")
    pw_hash = hash_password(old_pw)
    _sql("UPDATE users SET password_hash = :ph WHERE id IN (:u, :u2)", ph=pw_hash, u=uid, u2=uid2)

    h_staff1 = _bearer(uid, "staff")

    # Wrong client blocked
    r_wrong_cli = client.post(
        "/api/v1/admin/auth/change-password",
        headers=h_staff1,
        json={"old_password": old_pw, "new_password": new_pw},
    )
    assert r_wrong_cli.status_code == 403

    # Same password rejected
    r_same = client.post(
        "/api/v1/staff/auth/change-password",
        headers=h_staff1,
        json={"old_password": old_pw, "new_password": old_pw},
    )
    assert r_same.status_code == 422
    assert r_same.json()["code"] == "PASSWORD_SAME_AS_OLD"

    # 5 wrong attempts allowed as 400 WRONG_OLD_PASSWORD, 6th triggers 429 RATE_LIMITED
    for _ in range(5):
        r_bad = client.post(
            "/api/v1/staff/auth/change-password",
            headers=h_staff1,
            json={"old_password": "WrongPassword!", "new_password": new_pw},
        )
        assert r_bad.status_code == 400
        assert r_bad.json()["code"] == "WRONG_OLD_PASSWORD"

    r_limited = client.post(
        "/api/v1/staff/auth/change-password",
        headers=h_staff1,
        json={"old_password": old_pw, "new_password": new_pw},
    )
    assert r_limited.status_code == 429
    assert r_limited.json()["code"] == "RATE_LIMITED"

    # Separate user succeeds -> revokes ALL old sessions immediately
    h2_a = _bearer(uid2, "staff")
    h2_b = _bearer(uid2, "staff")
    r_ok = client.post(
        "/api/v1/staff/auth/change-password",
        headers=h2_a,
        json={"old_password": old_pw, "new_password": new_pw},
    )
    assert r_ok.status_code == 200, r_ok.text
    assert r_ok.json()["revoked_sessions"] >= 2
    assert r_ok.json()["relogin_required"] is True

    # Both old sessions are revoked immediately
    assert client.get("/api/v1/staff/me", headers=h2_a).status_code == 401
    assert client.get("/api/v1/staff/me", headers=h2_b).status_code == 401


def test_bug076_trip_credit_once_and_handover_display_metadata():
    cid = _ensure_company("QA-D-TRIP")
    plate = f"51B-{uuid.uuid4().int % 900 + 100}.{uuid.uuid4().int % 90 + 10}"
    vn_tz = timezone(timedelta(hours=7))
    work_date = date(2026, 12, 20)
    month_str = "2026-12"
    a_start = datetime(2026, 12, 20, 6, 0, tzinfo=vn_tz)
    a_end = datetime(2026, 12, 20, 10, 0, tzinfo=vn_tz)
    b_start = datetime(2026, 12, 20, 10, 0, tzinfo=vn_tz)
    b_end = datetime(2026, 12, 20, 14, 0, tzinfo=vn_tz)

    with get_app_engine().begin() as conn:
        crew_a = _mk_user(conn, cid, "CREW")
        crew_b = _mk_user(conn, cid, "CREW")
        route_id = uuid.uuid4()
        sa_a = uuid.uuid4()
        sa_b = uuid.uuid4()
        shift_id = uuid.uuid4()
        dev_id = uuid.uuid4()
        trip_id = uuid.uuid4()

        conn.execute(
            text(
                "INSERT INTO routes (id, network, ref, name, company_id) "
                "VALUES (:id, 'HCMC', :ref, 'Tuyến Handover', :cid)"
            ),
            {"id": route_id, "ref": f"H{uuid.uuid4().hex[:3]}", "cid": cid},
        )
        conn.execute(
            text(
                "INSERT INTO devices (id, kind, name, status, company_id, public_key) "
                "VALUES (:id, 'POS', 'POS-HO', 'ACTIVE', :cid, :pk)"
            ),
            {"id": dev_id, "cid": cid, "pk": uuid.uuid4().bytes},
        )
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, company_id, user_id, role, duty, pos_holder, route_id,
                    vehicle_plate, work_date, start_at, end_at, status
                ) VALUES
                    (:sa_a, :cid, :ua, 'CREW', 'ATTENDANT', TRUE, :rid, :plate, :wd, :a1, :a2, 'DONE'),
                    (:sa_b, :cid, :ub, 'CREW', 'ATTENDANT', TRUE, :rid, :plate, :wd, :b1, :b2, 'DONE')
                """
            ),
            {
                "sa_a": sa_a, "sa_b": sa_b, "cid": cid, "ua": crew_a, "ub": crew_b,
                "rid": route_id, "plate": plate, "wd": work_date,
                "a1": a_start, "a2": a_end, "b1": b_start, "b2": b_end,
            },
        )
        conn.execute(
            text(
                """
                INSERT INTO shifts (
                    id, user_id, device_id, role, company_id, route_id, vehicle_plate,
                    opened_at, closed_at, clock_offset_ms, shift_assignment_id, status
                ) VALUES (
                    :sid, :ua, :did, 'CREW', :cid, :rid, :plate,
                    :a1, :a2, 0, :sa_a, 'RECONCILED'
                )
                """
            ),
            {"sid": shift_id, "ua": crew_a, "did": dev_id, "cid": cid, "rid": route_id, "plate": plate, "a1": a_start, "a2": a_end, "sa_a": sa_a},
        )
        # Trip starts 09:40 (in A's shift) and ends 10:30 (in B's shift)
        conn.execute(
            text(
                """
                INSERT INTO trips (id, shift_id, direction, started_at, ended_at, auto_closed)
                VALUES (:tid, :sid, 'OUT', :t1, :t2, FALSE)
                """
            ),
            {
                "tid": trip_id,
                "sid": shift_id,
                "t1": datetime(2026, 12, 20, 9, 40, tzinfo=vn_tz),
                "t2": datetime(2026, 12, 20, 10, 30, tzinfo=vn_tz),
            },
        )

    ha = _bearer(crew_a, "staff")
    hb = _bearer(crew_b, "staff")

    trips_a = client.get(f"/api/v1/staff/trips?month={month_str}", headers=ha)
    assert trips_a.status_code == 200, trips_a.text
    data_a = trips_a.json()
    assert len(data_a["items"]) == 1
    assert data_a["items"][0]["trip_id"] == str(trip_id)
    assert data_a["items"][0]["handover_mid_trip"] is True
    assert data_a["items"][0]["credit_rule"] == "DEPARTURE_SHIFT"
    assert data_a["excluded_handover_trips"] == []

    trips_b = client.get(f"/api/v1/staff/trips?month={month_str}", headers=hb)
    assert trips_b.status_code == 200, trips_b.text
    data_b = trips_b.json()
    assert data_b["items"] == []
    assert len(data_b["excluded_handover_trips"]) == 1
    assert data_b["excluded_handover_trips"][0]["trip_id"] == str(trip_id)
    assert data_b["excluded_handover_trips"][0]["reason"] == "STARTED_BEFORE_SHIFT"

    pay_a = client.get(f"/api/v1/staff/payroll?month={month_str}", headers=ha).json()
    pay_b = client.get(f"/api/v1/staff/payroll?month={month_str}", headers=hb).json()
    assert pay_a["items"][0]["trips_count"] == 1
    assert pay_a["items"][0]["handover_trips_count"] == 1
    assert pay_b["items"][0]["trips_count"] == 0
    assert pay_b["items"][0]["handover_trips_count"] == 0


def test_bug080_counter_lookup_by_dynamic_qr_audited_no_scan_log():
    cid = _ensure_company("QA-D-QR")
    pw = "Cashier@123"
    priv, pub_der, pub_b64 = generate_device_keypair()
    dev_id = uuid.uuid4()
    uname = f"qr_cashier_{uuid.uuid4().hex[:6]}"
    with get_app_engine().begin() as conn:
        cashier_id = _mk_user(conn, cid, "CASHIER")
        pax_id = _mk_user(conn, None, "PASSENGER")
        conn.execute(
            text("UPDATE users SET username = :u, password_hash = :ph WHERE id = :id"),
            {"u": uname, "ph": hash_password(pw), "id": cashier_id},
        )
        conn.execute(text("UPDATE users SET full_name = 'Trần Khách QR' WHERE id = :id"), {"id": pax_id})
        conn.execute(text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :u, 0)"), {"id": uuid.uuid4(), "u": pax_id})
        conn.execute(
            text(
                "INSERT INTO devices (id, kind, name, status, company_id, public_key) "
                "VALUES (:id, 'COUNTER', 'QUAY-QR', 'ACTIVE', :cid, :pk)"
            ),
            {"id": dev_id, "cid": cid, "pk": pub_der},
        )
        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        now_utc = datetime.now(timezone.utc)
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, company_id, user_id, role, counter_location,
                    work_date, start_at, end_at, status
                ) VALUES (
                    :id, :cid, :u, 'CASHIER', 'Quầy QR', :wd, :s1, :s2, 'PUBLISHED'
                )
                """
            ),
            {
                "id": uuid.uuid4(), "cid": cid, "u": cashier_id, "wd": today_vn,
                "s1": now_utc - timedelta(hours=1), "s2": now_utc + timedelta(hours=4),
            },
        )

    login_r = counter_signed_login(client, uname, pw, priv, pub_b64)
    assert login_r.status_code == 200, login_r.text
    h = {"Authorization": f"Bearer {login_r.json()['access_token']}"}
    assert client.post("/api/v1/counter/shifts/open", headers=h, json={"opening_cash": 100000}).status_code == 201

    scans_before = _sql("SELECT COUNT(*) FROM scan_logs WHERE user_id = :u", u=pax_id)[0][0]
    tx_before = _sql(
        "SELECT COUNT(*) FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id WHERE w.user_id = :u",
        u=pax_id,
    )[0][0]

    # Invalid QR -> 400 QR_INVALID + audit
    r_inv = client.post("/api/v1/counter/customers/lookup", headers=h, json={"reason": "TOPUP", "qr": "BAD-QR"})
    assert r_inv.status_code == 400
    assert r_inv.json()["code"] == "QR_INVALID"

    # Expired QR -> 400 QR_EXPIRED + audit
    qr_exp = make_real_qr(pax_id, issued_at_sec=int(time.time()) - 300)
    r_exp = client.post("/api/v1/counter/customers/lookup", headers=h, json={"reason": "TOPUP", "qr": qr_exp})
    assert r_exp.status_code == 400
    assert r_exp.json()["code"] == "QR_EXPIRED"

    # Revoked passenger device -> 400 DEVICE_CERT_REVOKED
    rev_dev = uuid.uuid4()
    _, rev_pub_der, _ = generate_device_keypair()
    _sql(
        "INSERT INTO devices (id, kind, name, status, user_id, public_key, revoked_at) "
        "VALUES (:id, 'PASSENGER_PHONE', 'OLD-PHONE', 'REVOKED', :u, :pk, now())",
        id=rev_dev, u=pax_id, pk=rev_pub_der,
    )
    qr_rev = make_real_qr(pax_id, device_id=rev_dev)
    r_rev = client.post("/api/v1/counter/customers/lookup", headers=h, json={"reason": "TOPUP", "qr": qr_rev})
    assert r_rev.status_code == 400
    assert r_rev.json()["code"] == "DEVICE_CERT_REVOKED"

    # Self lookup via QR forbidden
    qr_self = make_real_qr(cashier_id)
    r_self = client.post("/api/v1/counter/customers/lookup", headers=h, json={"reason": "TOPUP", "qr": qr_self})
    assert r_self.status_code == 403
    assert r_self.json()["code"] == "SELF_ACTION_FORBIDDEN"

    # Valid QR with TOPUP hides recent_trips
    qr_ok = make_real_qr(pax_id)
    r_topup = client.post("/api/v1/counter/customers/lookup", headers=h, json={"reason": "TOPUP", "qr": qr_ok})
    assert r_topup.status_code == 200, r_topup.text
    assert r_topup.json()["user_id"] == str(pax_id)
    assert r_topup.json()["recent_trips"] is None

    # Valid QR with COMPLAINT returns recent_trips list
    r_cmp = client.post("/api/v1/counter/customers/lookup", headers=h, json={"reason": "COMPLAINT", "qr": qr_ok})
    assert r_cmp.status_code == 200
    assert isinstance(r_cmp.json()["recent_trips"], list)

    # No scan_logs or wallet_transactions created
    scans_after = _sql("SELECT COUNT(*) FROM scan_logs WHERE user_id = :u", u=pax_id)[0][0]
    tx_after = _sql(
        "SELECT COUNT(*) FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id WHERE w.user_id = :u",
        u=pax_id,
    )[0][0]
    assert scans_after == scans_before
    assert tx_after == tx_before

    # Audit log recorded without storing raw QR string
    audits = _sql(
        "SELECT after::text FROM audit_logs WHERE actor_id = :a AND action = 'COUNTER_CUSTOMER_LOOKUP'",
        a=cashier_id,
    )
    assert len(audits) >= 5
    for (raw_after,) in audits:
        assert qr_ok not in raw_after
        assert qr_exp not in raw_after
