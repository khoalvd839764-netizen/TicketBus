from __future__ import annotations

import base64
import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import create_access_token, hash_password
from app.main import app
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from app.modules.identity.application.be13_service import _hash_cccd
from tests.device_auth_helpers import counter_signed_login, generate_device_keypair


def _setup_env(*, assign_cashier: bool = True):
    engine = get_app_engine()
    suffix = uuid.uuid4().hex[:6]
    pw = "RevPass@123"
    pw_hash = hash_password(pw)
    with engine.begin() as conn:
        comp_id = uuid.uuid4()
        conn.execute(
            text(
                """
                INSERT INTO transport_companies (
                    id, name, business_code, address, legal_representative,
                    license_no, license_issued_at, license_issuer, license_document_url, status
                ) VALUES (
                    :id, :n, :bc, 'TP.HCM', 'Đại diện',
                    :ln, '2025-01-01', 'Sở GTVT', 'lic.pdf', 'ACTIVE'
                )
                """
            ),
            {
                "id": comp_id,
                "n": f"CT Rev {suffix}",
                "bc": f"031{uuid.uuid4().int % 10_000_000:07d}",
                "ln": f"GPRV-{suffix}-{uuid.uuid4().hex[:4]}",
            },
        )
        cashier_id = uuid.uuid4()
        pax_id = uuid.uuid4()
        other_pax_id = uuid.uuid4()
        dev_id = uuid.uuid4()
        uname = f"rev_cashier_{suffix}"
        p_pax = f"094{uuid.uuid4().int % 10_000_000:07d}"
        p_other = f"093{uuid.uuid4().int % 10_000_000:07d}"
        for uid, un, phone, role, cid in [
            (cashier_id, uname, f"095{uuid.uuid4().int % 10_000_000:07d}", "CASHIER", comp_id),
            (pax_id, None, p_pax, "PASSENGER", None),
            (other_pax_id, None, p_other, "PASSENGER", None),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO users (id, username, full_name, phone, password_hash, status, company_id)
                    VALUES (:id, :u, :n, :p, :ph, 'ACTIVE', :cid)
                    """
                ),
                {"id": uid, "u": un, "n": f"User {role}", "p": phone, "ph": pw_hash if un else None, "cid": cid},
            )
            conn.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :r, NULL)"),
                {"uid": uid, "r": role},
            )
        priv, der, pub_b64 = generate_device_keypair()
        conn.execute(
            text(
                """
                INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at)
                VALUES (:id, 'COUNTER', 'ACTIVE', :cid, :n, :pk, now())
                """
            ),
            {"id": dev_id, "cid": comp_id, "n": f"QUAY-{suffix}", "pk": der},
        )
        if assign_cashier:
            now_utc = datetime.now(timezone.utc)
            conn.execute(
                text(
                    """
                    INSERT INTO shift_assignments (
                        id, user_id, company_id, work_date, role, duty, pos_holder,
                        start_at, end_at, counter_location, status
                    ) VALUES (
                        :id, :uid, :cid, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                        'CASHIER', NULL, FALSE, :sa, :ea, 'Quầy 1', 'PUBLISHED'
                    )
                    """
                ),
                {"id": uuid.uuid4(), "uid": cashier_id, "cid": comp_id, "sa": now_utc - timedelta(minutes=5), "ea": now_utc + timedelta(hours=8)},
            )
    return {
        "comp_id": comp_id,
        "cashier_id": cashier_id,
        "pax_id": pax_id,
        "other_pax_id": other_pax_id,
        "uname": uname,
        "pw": pw,
        "p_pax": p_pax,
        "p_other": p_other,
        "dev_id": dev_id,
        "priv": priv,
        "pub_b64": pub_b64,
        "suffix": suffix,
    }


def _login_and_open(client: TestClient, env: dict) -> dict[str, str]:
    tok = counter_signed_login(client, env["uname"], env["pw"], env["priv"], env["pub_b64"]).json()["access_token"]
    hdr = {"Authorization": f"Bearer {tok}"}
    r = client.post("/api/v1/counter/shifts/open", json={"opening_cash": 100_000}, headers=hdr)
    assert r.status_code == 201, r.text
    return hdr


def _otp_verify(client: TestClient, hdr: dict[str, str], phone: str, purpose: str) -> str:
    r = client.post("/api/v1/counter/customers/otp/request", json={"phone": phone, "purpose": purpose}, headers=hdr)
    assert r.status_code == 200, r.text
    cid = r.json()["challenge_id"]
    v = client.post("/api/v1/counter/customers/otp/verify", json={"challenge_id": cid, "otp_code": r.json()["dev_otp"]}, headers=hdr)
    assert v.status_code == 200, v.text
    return cid


def test_b19_cashier_without_assignment_cannot_open_shift():
    env = _setup_env(assign_cashier=False)
    with TestClient(app) as client:
        tok = counter_signed_login(client, env["uname"], env["pw"], env["priv"], env["pub_b64"]).json()["access_token"]
        r = client.post("/api/v1/counter/shifts/open", json={"opening_cash": 50_000}, headers={"Authorization": f"Bearer {tok}"})
        assert r.status_code == 409 and r.json()["code"] == "NO_ASSIGNMENT_TODAY"


def test_a1_a10_deposit_not_spendable_balance_and_shared_topup_debt_repay():
    env = _setup_env()
    with TestClient(app) as client:
        hdr = _login_and_open(client, env)
        otp = _otp_verify(client, hdr, env["p_pax"], "CARD_ISSUE")
        uid_card = f"DEP-{env['suffix']}"
        # A1: issue card with deposit=20k, initial_topup=0 -> balance must be 0 everywhere!
        iss = client.post(
            "/api/v1/counter/cards/issue",
            json={"phone": env["p_pax"], "otp_challenge_id": otp, "card_uid": uid_card, "initial_topup": 0},
            headers={**hdr, "Idempotency-Key": f"a1-{uuid.uuid4()}"},
        )
        assert iss.status_code == 201, iss.text
        assert iss.json()["balance"] == 0
        assert iss.json()["deposit_amount"] == 20_000

        # Canonical FareWalletRepository.compute_balance must ALSO return 0!
        from sqlalchemy.orm import Session
        with Session(get_app_engine()) as s:
            repo = FareWalletRepository(s)
            w = repo.ensure_wallet(env["pax_id"])
            assert repo.compute_balance(w["id"]) == 0

        # A10: issue card with initial_topup below MIN_TOPUP (10k) rejected
        otp2 = _otp_verify(client, hdr, env["p_other"], "CARD_ISSUE")
        bad_top = client.post(
            "/api/v1/counter/cards/issue",
            json={"phone": env["p_other"], "otp_challenge_id": otp2, "card_uid": f"BAD-{env['suffix']}", "initial_topup": 5000},
            headers={**hdr, "Idempotency-Key": f"a10-{uuid.uuid4()}"},
        )
        assert bad_top.status_code == 422 and bad_top.json()["code"] == "MINIMUM_AMOUNT"

        # A10: issue card with debt repays debt first & removes DEBT blacklist
        with get_app_engine().begin() as conn:
            conn.execute(
                text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :u, 15000) ON CONFLICT (user_id) DO UPDATE SET debt_balance = 15000"),
                {"id": uuid.uuid4(), "u": env["other_pax_id"]},
            )
            conn.execute(
                text("INSERT INTO blacklist (id, target_type, target_id, reason, version) VALUES (:id, 'USER', :u, 'DEBT', 999)"),
                {"id": uuid.uuid4(), "u": env["other_pax_id"]},
            )
        otp3 = _otp_verify(client, hdr, env["p_other"], "CARD_ISSUE")
        ok_top = client.post(
            "/api/v1/counter/cards/issue",
            json={"phone": env["p_other"], "otp_challenge_id": otp3, "card_uid": f"DEBT-{env['suffix']}", "initial_topup": 20_000},
            headers={**hdr, "Idempotency-Key": f"a10ok-{uuid.uuid4()}"},
        )
        assert ok_top.status_code == 201, ok_top.text
        assert ok_top.json()["balance"] == 5_000  # 20k - 15k debt!


def test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint():
    env = _setup_env()
    with TestClient(app) as client:
        hdr = _login_and_open(client, env)

        # A7: OTP wrong attempts persist even when returning 400!
        otp_req = client.post("/api/v1/counter/customers/otp/request", json={"phone": env["p_pax"], "purpose": "REPORT_LOST"}, headers=hdr)
        cid = otp_req.json()["challenge_id"]
        wrong = client.post("/api/v1/counter/customers/otp/verify", json={"challenge_id": cid, "otp_code": "000000"}, headers=hdr)
        assert wrong.status_code == 400
        with get_app_engine().connect() as conn:
            attempts = conn.execute(text("SELECT attempts FROM otp_challenges WHERE id = :id"), {"id": cid}).scalar_one()
        assert int(attempts) == 1

        # Issue card, then test A6 reissue requires LOCKED + OTP + single reissue
        otp_iss = _otp_verify(client, hdr, env["p_pax"], "CARD_ISSUE")
        card_id = client.post(
            "/api/v1/counter/cards/issue",
            json={"phone": env["p_pax"], "otp_challenge_id": otp_iss, "card_uid": f"RE-{env['suffix']}-1"},
            headers={**hdr, "Idempotency-Key": f"re0-{uuid.uuid4()}"},
        ).json()["card_id"]

        # ACTIVE card cannot be reissued
        otp_rl = _otp_verify(client, hdr, env["p_pax"], "REPORT_LOST")
        r_active = client.post(
            f"/api/v1/counter/cards/{card_id}/reissue",
            json={"new_card_uid": f"RE-{env['suffix']}-2", "otp_challenge_id": otp_rl},
            headers={**hdr, "Idempotency-Key": f"re1-{uuid.uuid4()}"},
        )
        assert r_active.status_code == 409 and r_active.json()["code"] == "CARD_NOT_LOCKED"

        # Report lost -> reissue once -> second reissue blocked (reuse verified otp_rl3)
        otp_rl2 = _otp_verify(client, hdr, env["p_pax"], "REPORT_LOST")
        assert client.post(f"/api/v1/counter/cards/{card_id}/report-lost", json={"otp_challenge_id": otp_rl2}, headers=hdr).status_code == 200
        otp_rl3 = _otp_verify(client, hdr, env["p_pax"], "REPORT_LOST")
        re_ok = client.post(
            f"/api/v1/counter/cards/{card_id}/reissue",
            json={"new_card_uid": f"RE-{env['suffix']}-2", "otp_challenge_id": otp_rl3},
            headers={**hdr, "Idempotency-Key": f"re2-{uuid.uuid4()}"},
        )
        assert re_ok.status_code == 201, re_ok.text
        re_dup = client.post(
            f"/api/v1/counter/cards/{card_id}/reissue",
            json={"new_card_uid": f"RE-{env['suffix']}-3", "otp_challenge_id": otp_rl3},
            headers={**hdr, "Idempotency-Key": f"re3-{uuid.uuid4()}"},
        )
        assert re_dup.status_code == 409 and re_dup.json()["code"] == "CARD_ALREADY_REISSUED"

        # A9: Elderly CCCD uses HMAC (_hash_cccd) and blocks duplicate CCCD
        cccd_num = f"079055{uuid.uuid4().int % 1_000_000:06d}"
        qr_raw = f"{cccd_num}||Nguyen Van Gia|01011955|Nam|TPHCM|01012020"
        e1 = client.post(
            "/api/v1/counter/elderly/verify-cccd",
            json={"user_id": str(env["pax_id"]), "cccd_qr_raw": qr_raw},
            headers=hdr,
        )
        assert e1.status_code == 200, e1.text
        with get_app_engine().connect() as conn:
            stored = conn.execute(text("SELECT cccd_hash FROM users WHERE id = :id"), {"id": env["pax_id"]}).scalar_one()
        assert stored == _hash_cccd(cccd_num)

        e2 = client.post(
            "/api/v1/counter/elderly/verify-cccd",
            json={"user_id": str(env["other_pax_id"]), "cccd_qr_raw": qr_raw},
            headers=hdr,
        )
        assert e2.status_code == 409 and e2.json()["code"] == "CCCD_ALREADY_USED"

        # B12: Concession HSSV (valid minimal PNG) -> no 500
        png_1x1 = base64.b64encode(
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
            b"\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
        ).decode("ascii")
        con = client.post(
            "/api/v1/counter/concession-applications",
            json={"user_id": str(env["pax_id"]), "school": "ĐH Bách Khoa", "school_year": "2026-2027", "document_base64": png_1x1},
            headers=hdr,
        )
        assert con.status_code == 201, con.text

        # B12: Counter complaint validates scan belongs to user & no 500
        scan_id = uuid.uuid4()
        with get_app_engine().begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO scan_logs (id, device_id, tap, method, user_id, scanned_at, mode, pos_result, fare_charged)
                    VALUES (:id, :did, 'ON', 'QR', :uid, now(), 'ONLINE', 'GREEN', 7000)
                    """
                ),
                {"id": scan_id, "did": env["dev_id"], "uid": env["pax_id"]},
            )
        comp = client.post(
            "/api/v1/counter/complaints",
            json={"user_id": str(env["pax_id"]), "reason": "WRONG_FARE", "scan_log_ids": [str(scan_id)], "description": "Sai bậc giá"},
            headers=hdr,
        )
        assert comp.status_code == 201, comp.text
        # Duplicate open complaint on same scan -> 409
        comp_dup = client.post(
            "/api/v1/counter/complaints",
            json={"user_id": str(env["pax_id"]), "reason": "WRONG_FARE", "scan_log_ids": [str(scan_id)]},
            headers=hdr,
        )
        assert comp_dup.status_code == 409 and comp_dup.json()["code"] == "COMPLAINT_ALREADY_OPEN"
