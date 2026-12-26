from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import hash_password
from app.main import app
from tests.device_auth_helpers import counter_signed_login, generate_device_keypair


def _seed_counter_env():
    engine = get_app_engine()
    pw = "Cashier@123"
    pw_hash = hash_password(pw)
    suffix = uuid.uuid4().hex[:6]
    with engine.begin() as conn:
        comp_id = conn.execute(
            text("SELECT id FROM transport_companies WHERE status = 'ACTIVE' ORDER BY id LIMIT 1")
        ).scalar_one_or_none()
        if comp_id is None:
            comp_id = uuid.uuid4()
            conn.execute(
                text(
                    """
                    INSERT INTO transport_companies (
                        id, name, business_code, address, legal_representative,
                        license_no, license_issued_at, license_issuer, license_document_url, status
                    ) VALUES (
                        :id, :n, :bc, 'TP.HCM', 'Nguyễn Đại Diện',
                        :ln, '2025-01-01', 'Sở GTVT TP.HCM', 'license.pdf', 'ACTIVE'
                    )
                    """
                ),
                {
                    "id": comp_id,
                    "n": f"Đơn vị Quầy Test {suffix}",
                    "bc": f"039{uuid.uuid4().int % 10_000_000:07d}",
                    "ln": f"GP-{suffix}-{uuid.uuid4().hex[:4]}",
                },
            )
        cashier_id = uuid.uuid4()
        cashier2_id = uuid.uuid4()
        crew_id = uuid.uuid4()
        pax_id = uuid.uuid4()
        dev_active_id = uuid.uuid4()
        dev_pending_id = uuid.uuid4()
        uname1 = f"thu_ngan_{suffix}"
        uname2 = f"thu_ngan2_{suffix}"
        p1 = f"097{uuid.uuid4().int % 10_000_000:07d}"
        p2 = f"096{uuid.uuid4().int % 10_000_000:07d}"
        p_crew = f"095{uuid.uuid4().int % 10_000_000:07d}"
        p_pax = f"094{uuid.uuid4().int % 10_000_000:07d}"

        for uid, uname, phone, role, name in [
            (cashier_id, uname1, p1, "CASHIER", "Thu ngân Một"),
            (cashier2_id, uname2, p2, "CASHIER", "Thu ngân Hai"),
            (crew_id, f"crew_{suffix}", p_crew, "CREW", "Tiếp viên Test"),
            (pax_id, None, p_pax, "PASSENGER", "Nguyễn Khách Hàng"),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO users (id, username, full_name, phone, password_hash, status, company_id)
                    VALUES (:id, :u, :fn, :p, :ph, 'ACTIVE', :cid)
                    """
                ),
                {
                    "id": uid,
                    "u": uname,
                    "fn": name,
                    "p": phone,
                    "ph": pw_hash if uname else None,
                    "cid": comp_id if role != "PASSENGER" else None,
                },
            )
            conn.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :r, NULL)"),
                {"uid": uid, "r": role},
            )

        priv_active, der_active, pub_active = generate_device_keypair()
        priv_pending, der_pending, pub_pending = generate_device_keypair()
        for did, status, pk_der in [(dev_active_id, "ACTIVE", der_active), (dev_pending_id, "PENDING", der_pending)]:
            conn.execute(
                text(
                    """
                    INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at)
                    VALUES (:id, 'COUNTER', :st, :cid, :n, :pk, now())
                    """
                ),
                {
                    "id": did,
                    "st": status,
                    "cid": comp_id,
                    "n": f"QUAY-{suffix}-{status}",
                    "pk": pk_der,
                },
            )
        # B19: thu ngân phải có phân ca CASHIER trong ngày mới mở ca được
        now_utc = datetime.now(timezone.utc)
        for uid in (cashier_id, cashier2_id):
            conn.execute(
                text(
                    """
                    INSERT INTO shift_assignments (
                        id, user_id, company_id, work_date, role, duty, pos_holder,
                        start_at, end_at, counter_location, status
                    ) VALUES (
                        :id, :uid, :cid, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                        'CASHIER', NULL, FALSE, :sa, :ea, 'Quầy chính', 'PUBLISHED'
                    )
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "uid": uid,
                    "cid": comp_id,
                    "sa": now_utc - timedelta(minutes=10),
                    "ea": now_utc + timedelta(hours=8),
                },
            )
    return {
        "comp_id": comp_id,
        "cashier_id": cashier_id,
        "cashier2_id": cashier2_id,
        "crew_id": crew_id,
        "pax_id": pax_id,
        "uname1": uname1,
        "uname2": uname2,
        "p1": p1,
        "p_pax": p_pax,
        "pw": pw,
        "dev_active_id": dev_active_id,
        "dev_pending_id": dev_pending_id,
        "priv_active": priv_active,
        "pub_active": pub_active,
        "priv_pending": priv_pending,
        "pub_pending": pub_pending,
        "suffix": suffix,
    }


def _login_counter(client: TestClient, username: str, password: str, priv, pub_b64: str) -> str:
    r = counter_signed_login(client, username, password, priv, pub_b64)
    assert r.status_code == 200 and "access_token" in r.json(), r.text
    return r.json()["access_token"]


def _get_verified_otp(client: TestClient, headers: dict[str, str], phone: str, purpose: str) -> str:
    r = client.post(
        "/api/v1/counter/customers/otp/request",
        json={"phone": phone, "purpose": purpose},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    cid = r.json()["challenge_id"]
    code = r.json()["dev_otp"]
    v = client.post(
        "/api/v1/counter/customers/otp/verify",
        json={"challenge_id": cid, "otp_code": code},
        headers=headers,
    )
    assert v.status_code == 200, v.text
    return cid


def test_counter_three_conditions_and_self_action_forbidden():
    env = _seed_counter_env()
    with TestClient(app) as client:
        # Just knowing device_id (no signature) is rejected
        r_bad = client.post(
            "/api/v1/counter/auth/login",
            json={"username": env["uname1"], "password": env["pw"], "device_id": str(env["dev_active_id"])},
        )
        assert r_bad.status_code == 422

        # Pending device returns PENDING + pairing_code, NO token!
        r = counter_signed_login(client, env["uname1"], env["pw"], env["priv_pending"], env["pub_pending"])
        assert r.status_code == 200 and r.json()["status"] == "PENDING" and "access_token" not in r.json()

        tok = _login_counter(client, env["uname1"], env["pw"], env["priv_active"], env["pub_active"])
        hdr = {"Authorization": f"Bearer {tok}"}

        # Without open shift, counter operations fail 409 SHIFT_NOT_OPEN
        r = client.post(
            "/api/v1/counter/wallet/cash-topup",
            json={"amount": 20000, "phone": env["p_pax"]},
            headers={**hdr, "Idempotency-Key": f"k-{uuid.uuid4()}"},
        )
        assert r.status_code == 409 and r.json()["code"] == "SHIFT_NOT_OPEN"

        # Open shift
        r = client.post("/api/v1/counter/shifts/open", json={"opening_cash": 100000}, headers=hdr)
        assert r.status_code == 201, r.text

        # Self-action forbidden
        r = client.post(
            "/api/v1/counter/wallet/cash-topup",
            json={"amount": 20000, "phone": env["p1"]},
            headers={**hdr, "Idempotency-Key": f"self-{uuid.uuid4()}"},
        )
        assert r.status_code == 403 and r.json()["code"] == "SELF_ACTION_FORBIDDEN"

        # Missing Idempotency-Key rejected
        r = client.post(
            "/api/v1/counter/wallet/cash-topup",
            json={"amount": 20000, "phone": env["p_pax"]},
            headers=hdr,
        )
        assert r.status_code == 400 and r.json()["code"] == "IDEMPOTENCY_KEY_REQUIRED"


def test_counter_issue_topup_debt_lookup_replace_and_return_card():
    env = _seed_counter_env()
    with TestClient(app) as client:
        tok = _login_counter(client, env["uname1"], env["pw"], env["priv_active"], env["pub_active"])
        hdr = {"Authorization": f"Bearer {tok}"}
        open_r = client.post("/api/v1/counter/shifts/open", json={"opening_cash": 50_000}, headers=hdr)
        assert open_r.status_code == 201

        # 1. Lookup not-found still writes audit log
        r_nf = client.post(
            "/api/v1/counter/customers/lookup",
            json={"reason": "TOPUP", "card_uid": f"UNKNOWN-{env['suffix']}"},
            headers=hdr,
        )
        assert r_nf.status_code == 404
        with get_app_engine().connect() as conn:
            found_audit = conn.execute(
                text(
                    """
                    SELECT COUNT(*) FROM audit_logs
                    WHERE actor_id = :aid AND action = 'COUNTER_CUSTOMER_LOOKUP'
                      AND (after->>'found') = 'false'
                    """
                ),
                {"aid": env["cashier_id"]},
            ).scalar_one()
        assert found_audit >= 1

        # 2. Issue card with OTP + initial topup + idempotency replay
        otp_issue = _get_verified_otp(client, hdr, env["p_pax"], "CARD_ISSUE")
        uid1 = f"NFC-{env['suffix']}-1"
        idem_issue = f"issue-{uuid.uuid4()}"
        r1 = client.post(
            "/api/v1/counter/cards/issue",
            json={
                "phone": env["p_pax"],
                "otp_challenge_id": otp_issue,
                "card_uid": uid1,
                "initial_topup": 30_000,
            },
            headers={**hdr, "Idempotency-Key": idem_issue},
        )
        assert r1.status_code == 201, r1.text
        card1_id = r1.json()["card_id"]
        assert r1.json()["shift_cash"] == 100_000  # 50k + 20k + 30k

        r2 = client.post(
            "/api/v1/counter/cards/issue",
            json={
                "phone": env["p_pax"],
                "otp_challenge_id": otp_issue,
                "card_uid": uid1,
                "initial_topup": 30_000,
            },
            headers={**hdr, "Idempotency-Key": idem_issue},
        )
        assert r2.status_code == 201 and r2.json()["idempotent"] is True

        # 3. Lookup by card: recent_trips hidden unless reason == COMPLAINT
        l_topup = client.post(
            "/api/v1/counter/customers/lookup",
            json={"reason": "TOPUP", "card_uid": uid1},
            headers=hdr,
        )
        assert l_topup.status_code == 200 and l_topup.json()["recent_trips"] is None
        l_comp = client.post(
            "/api/v1/counter/customers/lookup",
            json={"reason": "COMPLAINT", "card_uid": uid1},
            headers=hdr,
        )
        assert l_comp.status_code == 200 and isinstance(l_comp.json()["recent_trips"], list)

        # 4. Replace faulty card: ZERO ledger entries, deposit carried over, old card blacklisted REPLACED
        otp_rep = _get_verified_otp(client, hdr, env["p_pax"], "REPLACE_CARD")
        uid2 = f"NFC-{env['suffix']}-2"
        with get_app_engine().connect() as conn:
            tx_before = conn.execute(
                text(
                    """
                    SELECT COUNT(*) FROM wallet_transactions wt
                    JOIN wallets w ON w.id = wt.wallet_id WHERE w.user_id = :u
                    """
                ),
                {"u": env["pax_id"]},
            ).scalar_one()

        r_rep = client.post(
            f"/api/v1/counter/cards/{card1_id}/replace",
            json={"new_card_uid": uid2, "otp_challenge_id": otp_rep, "reason": "Chip không đọc được"},
            headers={**hdr, "Idempotency-Key": f"rep-{uuid.uuid4()}"},
        )
        assert r_rep.status_code == 200, r_rep.text
        card2_id = r_rep.json()["new_card_id"]
        assert r_rep.json()["ledger_entries"] == 0
        assert r_rep.json()["deposit_amount"] == 20_000

        with get_app_engine().connect() as conn:
            tx_after = conn.execute(
                text(
                    """
                    SELECT COUNT(*) FROM wallet_transactions wt
                    JOIN wallets w ON w.id = wt.wallet_id WHERE w.user_id = :u
                    """
                ),
                {"u": env["pax_id"]},
            ).scalar_one()
            bl = conn.execute(
                text("SELECT reason FROM blacklist WHERE target_type='CARD' AND target_id=:cid"),
                {"cid": card1_id},
            ).scalar_one()
        assert tx_after == tx_before
        assert bl == "REPLACED"

        # 5. Topup big amount so balance exceeds shift_cash & refund limit
        r_top = client.post(
            "/api/v1/counter/wallet/cash-topup",
            json={"amount": 250_000, "card_uid": uid2},
            headers={**hdr, "Idempotency-Key": f"top-{uuid.uuid4()}"},
        )
        assert r_top.status_code == 200, r_top.text
        # wallet now has 20k deposit + 30k + 250k = 300k; shift_cash = 100k + 250k = 350k

        # Return requires consent
        r_noc = client.post(
            f"/api/v1/counter/cards/{card2_id}/return",
            json={"customer_consent": False},
            headers={**hdr, "Idempotency-Key": f"ret-{uuid.uuid4()}"},
        )
        assert r_noc.status_code == 400 and r_noc.json()["code"] == "CONSENT_REQUIRED"

        # Preview return: read-only, matches limit cap (200k paid, 100k kept)
        r_prev = client.get(f"/api/v1/counter/cards/{card2_id}/return-preview?card_damaged=false", headers=hdr)
        assert r_prev.status_code == 200, r_prev.text
        prev = r_prev.json()
        assert prev["deposit_refunded"] == 20_000
        assert prev["balance_refunded"] == 180_000
        assert prev["total_paid_out"] == 200_000
        assert prev["kept_in_wallet"] == 100_000
        assert prev["insufficient_shift_cash"] is False

        # Preview mismatch must be rejected with 409 RETURN_PREVIEW_CHANGED
        r_stale = client.post(
            f"/api/v1/counter/cards/{card2_id}/return",
            json={
                "customer_consent": True,
                "expected_total_paid_out": 199_000,
                "expected_kept_in_wallet": 100_000,
            },
            headers={**hdr, "Idempotency-Key": f"ret-stale-{uuid.uuid4()}"},
        )
        assert r_stale.status_code == 409 and r_stale.json()["code"] == "RETURN_PREVIEW_CHANGED"
        assert r_stale.json()["total_paid_out"] == 200_000
        assert r_stale.json()["kept_in_wallet"] == 100_000

        # Return caps at CARD_CASH_REFUND_LIMIT (200k), deposit first (20k) + balance (180k)
        r_ret = client.post(
            f"/api/v1/counter/cards/{card2_id}/return",
            json={
                "customer_consent": True,
                "expected_total_paid_out": prev["total_paid_out"],
                "expected_kept_in_wallet": prev["kept_in_wallet"],
            },
            headers={**hdr, "Idempotency-Key": f"ret-{uuid.uuid4()}"},
        )
        assert r_ret.status_code == 200, r_ret.text
        data = r_ret.json()
        assert data["deposit_refunded"] == 20_000
        assert data["total_paid_out"] == 200_000
        assert data["balance_refunded"] == 180_000
        assert data["kept_in_wallet"] == 100_000
        assert data["shift_cash"] == 150_000


def test_counter_blind_handover_and_force_close_discrepancy():
    env = _seed_counter_env()
    with TestClient(app) as client:
        tok1 = _login_counter(client, env["uname1"], env["pw"], env["priv_active"], env["pub_active"])
        hdr1 = {"Authorization": f"Bearer {tok1}"}
        s1 = client.post("/api/v1/counter/shifts/open", json={"opening_cash": 40_000}, headers=hdr1)
        assert s1.status_code == 201
        s1_id = s1.json()["id"]

        # Close shift 1: response must NOT contain cash_collected / expected_cash / ticket_count
        cl = client.post(f"/api/v1/counter/shifts/{s1_id}/close", json={}, headers=hdr1)
        assert cl.status_code == 200
        for forbidden in ("cash_collected", "expected_cash", "ticket_count"):
            assert forbidden not in cl.json()

        # Login cashier 2 on same active counter device after cashier 1 closed
        tok2 = _login_counter(client, env["uname2"], env["pw"], env["priv_active"], env["pub_active"])
        hdr2 = {"Authorization": f"Bearer {tok2}"}
        s2 = client.post("/api/v1/counter/shifts/open", json={"opening_cash": 10_000}, headers=hdr2)
        assert s2.status_code == 201

        pending = client.get("/api/v1/counter/shifts/pending-handover", headers=hdr2)
        assert pending.status_code == 200
        item = next(x for x in pending.json()["items"] if x["id"] == s1_id)
        for forbidden in ("cash_collected", "expected_cash", "ticket_count"):
            assert forbidden not in item

        # Mark shift 1 as force-closed so even matching cash goes to DISCREPANCY
        with get_app_engine().begin() as conn:
            conn.execute(
                text("UPDATE shifts SET force_closed_by = :by, force_close_reason = 'POS mất' WHERE id = :id"),
                {"by": env["crew_id"], "id": s1_id},
            )
        recv = client.post(
            f"/api/v1/counter/shifts/{s1_id}/receive-cash",
            json={"received_cash": 40_000},
            headers=hdr2,
        )
        assert recv.status_code == 200, recv.text
        assert recv.json()["status"] == "DISCREPANCY"
        assert recv.json()["counter_shift_cash"] == 50_000  # 10k + 40k
