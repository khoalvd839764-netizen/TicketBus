from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import hash_password
from app.main import app
from tests.device_auth_helpers import counter_signed_login, exit_reader_signed_auth, generate_device_keypair


def test_ts05_cross_app_milestone3_end_to_end():
    """TS05: luồng liên app Mốc 3 (App Quầy + Đầu đọc cửa ra + App Nhân viên + Web Admin)."""
    engine = get_app_engine()
    suffix = uuid.uuid4().hex[:6]
    pw = "Ts05Pass@123"
    pw_hash = hash_password(pw)
    plate = f"51B-{uuid.uuid4().int % 900 + 100}.{uuid.uuid4().int % 90 + 10}"

    with engine.begin() as conn:
        comp_id = uuid.uuid4()
        conn.execute(
            text(
                """
                INSERT INTO transport_companies (
                    id, name, business_code, address, legal_representative,
                    license_no, license_issued_at, license_issuer, license_document_url, status
                ) VALUES (
                    :id, :n, :bc, 'TP.HCM', 'Đại diện TS05',
                    :ln, '2025-01-01', 'Sở GTVT TP.HCM', 'ts05.pdf', 'ACTIVE'
                )
                """
            ),
            {
                "id": comp_id,
                "n": f"Công ty TS05 {suffix}",
                "bc": f"036{uuid.uuid4().int % 10_000_000:07d}",
                "ln": f"GP5-{suffix}-{uuid.uuid4().hex[:4]}",
            },
        )
        cashier_id = uuid.uuid4()
        crew_id = uuid.uuid4()
        it_id = uuid.uuid4()
        pax_id = uuid.uuid4()
        c_user = f"ts05_cashier_{suffix}"
        cr_user = f"ts05_crew_{suffix}"
        it_user = f"ts05_it_{suffix}"
        p_pax = f"098{uuid.uuid4().int % 10_000_000:07d}"

        for uid, un, phone, role, cid in [
            (cashier_id, c_user, f"097{uuid.uuid4().int % 10_000_000:07d}", "CASHIER", comp_id),
            (crew_id, cr_user, f"096{uuid.uuid4().int % 10_000_000:07d}", "CREW", comp_id),
            (it_id, it_user, f"095{uuid.uuid4().int % 10_000_000:07d}", "IT", comp_id),
            (pax_id, None, p_pax, "PASSENGER", None),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO users (id, username, full_name, phone, password_hash, status, company_id)
                    VALUES (:id, :u, :n, :p, :ph, 'ACTIVE', :cid)
                    """
                ),
                {"id": uid, "u": un, "n": role, "p": phone, "ph": pw_hash if un else None, "cid": cid},
            )
            conn.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :r, NULL)"),
                {"uid": uid, "r": role},
            )

        c_priv, c_der, c_pub = generate_device_keypair()
        r_priv, r_der, r_pub = generate_device_keypair()
        counter_dev = uuid.uuid4()
        reader_dev = uuid.uuid4()
        for did, kind, pk in [(counter_dev, "COUNTER", c_der), (reader_dev, "EXIT_READER", r_der)]:
            conn.execute(
                text(
                    """
                    INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at)
                    VALUES (:id, :k, 'ACTIVE', :cid, :n, :pk, now())
                    """
                ),
                {"id": did, "k": kind, "cid": comp_id, "n": f"{kind}-{suffix}", "pk": pk},
            )
        # B19 & A8: phân ca CASHIER và tạo xe ACTIVE thuộc đơn vị
        now_utc = datetime.now(timezone.utc)
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, user_id, company_id, work_date, role, duty, pos_holder,
                    start_at, end_at, counter_location, status
                ) VALUES (
                    :id, :uid, :cid, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                    'CASHIER', NULL, FALSE, :sa, :ea, 'Quầy TS05', 'PUBLISHED'
                )
                """
            ),
            {"id": uuid.uuid4(), "uid": cashier_id, "cid": comp_id, "sa": now_utc - timedelta(minutes=5), "ea": now_utc + timedelta(hours=8)},
        )
        conn.execute(
            text(
                """
                INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status)
                VALUES (:id, :cid, :plate, 45, :bn, '2029-12-31', 'ACTIVE')
                """
            ),
            {"id": uuid.uuid4(), "cid": comp_id, "plate": plate, "bn": f"PH5-{suffix}"},
        )

    with TestClient(app) as client:
        # 1. Counter lifecycle: signed login -> open -> OTP -> issue -> topup -> replace -> return
        c_tok = counter_signed_login(client, c_user, pw, c_priv, c_pub).json()["access_token"]
        ch = {"Authorization": f"Bearer {c_tok}"}
        s_open = client.post("/api/v1/counter/shifts/open", json={"opening_cash": 100_000}, headers=ch)
        assert s_open.status_code == 201

        otp_req = client.post("/api/v1/counter/customers/otp/request", json={"phone": p_pax, "purpose": "CARD_ISSUE"}, headers=ch).json()
        client.post(
            "/api/v1/counter/customers/otp/verify",
            json={"challenge_id": otp_req["challenge_id"], "otp_code": otp_req["dev_otp"]},
            headers=ch,
        )
        uid_card = f"TS05-CARD-{suffix}"
        issued = client.post(
            "/api/v1/counter/cards/issue",
            json={
                "phone": p_pax,
                "otp_challenge_id": otp_req["challenge_id"],
                "card_uid": uid_card,
                "initial_topup": 50_000,
            },
            headers={**ch, "Idempotency-Key": f"ts05-iss-{uuid.uuid4()}"},
        )
        assert issued.status_code == 201
        card_id = issued.json()["card_id"]

        # 2. Exit reader lifecycle: IT assigns vehicle -> reader auth -> tap (never Red)
        it_l1 = client.post("/api/v1/admin/auth/login", json={"username": it_user, "password": pw}).json()
        it_tok = (
            it_l1["access_token"]
            if "access_token" in it_l1
            else client.post(
                "/api/v1/admin/auth/login",
                json={"username": it_user, "password": pw, "challenge_id": it_l1["challenge_id"], "otp_code": it_l1["dev_otp"]},
            ).json()["access_token"]
        )
        it_hdr = {"Authorization": f"Bearer {it_tok}"}
        assert client.put(f"/api/v1/admin/devices/{reader_dev}/assign-vehicle", json={"vehicle_plate": plate}, headers=it_hdr).status_code == 200

        rtok = exit_reader_signed_auth(client, r_priv, r_pub).json()["access_token"]
        rhdr = {"Authorization": f"Bearer {rtok}"}
        tap = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={
                "event_id": str(uuid.uuid4()),
                "card_uid": uid_card,
                "stop_seq": 6,
                "scanned_at": datetime.now(timezone.utc).isoformat(),
            },
            headers=rhdr,
        )
        assert tap.status_code == 200 and tap.json()["result"] in ("GREEN", "YELLOW", "GRAY")

        # 3. Return card at counter -> payout <= limit & shift cash, deposit first
        ret = client.post(
            f"/api/v1/counter/cards/{card_id}/return",
            json={"customer_consent": True},
            headers={**ch, "Idempotency-Key": f"ts05-ret-{uuid.uuid4()}"},
        )
        assert ret.status_code == 200
        assert ret.json()["deposit_refunded"] == 20_000
        assert ret.json()["balance_refunded"] == 50_000

        # 4. Staff app lifecycle: isolated token -> absence -> ticket -> payroll disclaimer
        st_tok = client.post("/api/v1/staff/auth/login", json={"username": cr_user, "password": pw}).json()["access_token"]
        sh = {"Authorization": f"Bearer {st_tok}"}
        assert client.get("/api/v1/counter/shifts/current", headers=sh).status_code == 403
        assert client.get("/api/v1/pos/shifts/current", headers=sh).status_code == 403

        ab = client.post(
            "/api/v1/staff/absences",
            json={"from_date": "2027-02-01", "to_date": "2027-02-01", "kind": "ANNUAL", "reason": "Nghỉ phép TS05"},
            headers=sh,
        )
        assert ab.status_code == 201
        tk = client.post(
            "/api/v1/staff/support-tickets",
            json={"kind": "DEVICE", "description": "Kiểm thử TS05"},
            headers=sh,
        )
        assert tk.status_code == 201
        # IT sees the staff ticket
        it_tks = client.get("/api/v1/admin/support-tickets", headers=it_hdr)
        assert it_tks.status_code == 200 and any(x["id"] == tk.json()["id"] for x in it_tks.json()["items"])

        pay = client.get("/api/v1/staff/payroll?month=2026-12", headers=sh)
        assert pay.status_code == 200 and "Tạm tính" in pay.json()["disclaimer"]
