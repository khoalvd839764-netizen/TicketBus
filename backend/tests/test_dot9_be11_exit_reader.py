from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import hash_password
from app.main import app


def _seed_reader_env():
    engine = get_app_engine()
    suffix = uuid.uuid4().hex[:6]
    plate = f"51B-{uuid.uuid4().int % 900 + 100}.{uuid.uuid4().int % 90 + 10}"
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
                    "n": f"Đơn vị Reader Test {suffix}",
                    "bc": f"038{uuid.uuid4().int % 10_000_000:07d}",
                    "ln": f"GPR-{suffix}-{uuid.uuid4().hex[:4]}",
                },
            )
        it_id = uuid.uuid4()
        it_user = f"it_reader_{suffix}"
        it_pw = "It@123456"
        conn.execute(
            text(
                """
                INSERT INTO users (id, username, full_name, phone, password_hash, status, company_id)
                VALUES (:id, :u, 'IT Test', :p, :ph, 'ACTIVE', :cid)
                """
            ),
            {
                "id": it_id,
                "u": it_user,
                "p": f"093{uuid.uuid4().int % 10_000_000:07d}",
                "ph": hash_password(it_pw),
                "cid": comp_id,
            },
        )
        conn.execute(
            text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, 'IT', NULL)"),
            {"uid": it_id},
        )
        r1 = uuid.uuid4()
        r2 = uuid.uuid4()
        for did, name in [(r1, f"CUA-1-{suffix}"), (r2, f"CUA-2-{suffix}")]:
            conn.execute(
                text(
                    """
                    INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at)
                    VALUES (:id, 'EXIT_READER', 'ACTIVE', :cid, :n, :pk, now())
                    """
                ),
                {"id": did, "cid": comp_id, "n": name, "pk": f"pk-{did}".encode("utf-8")},
            )
    return {
        "comp_id": comp_id,
        "it_user": it_user,
        "it_pw": it_pw,
        "r1": r1,
        "r2": r2,
        "plate": plate,
        "suffix": suffix,
    }


def _login_it(client: TestClient, username: str, password: str) -> str:
    r = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    d = r.json()
    if "access_token" in d:
        return d["access_token"]
    r2 = client.post(
        "/api/v1/admin/auth/login",
        json={
            "username": username,
            "password": password,
            "challenge_id": d["challenge_id"],
            "otp_code": d["dev_otp"],
        },
    )
    assert r2.status_code == 200, r2.text
    return r2.json()["access_token"]


def test_exit_reader_unique_per_vehicle_and_token_isolation():
    env = _seed_reader_env()
    with TestClient(app) as client:
        it_tok = _login_it(client, env["it_user"], env["it_pw"])
        it_hdr = {"Authorization": f"Bearer {it_tok}"}

        # Assign first reader -> OK
        a1 = client.put(
            f"/api/v1/admin/devices/{env['r1']}/assign-vehicle",
            json={"vehicle_plate": env["plate"]},
            headers=it_hdr,
        )
        assert a1.status_code == 200, a1.text

        # Assign second ACTIVE reader to same plate -> 409 VEHICLE_HAS_EXIT_READER
        a2 = client.put(
            f"/api/v1/admin/devices/{env['r2']}/assign-vehicle",
            json={"vehicle_plate": env["plate"]},
            headers=it_hdr,
        )
        assert a2.status_code == 409 and a2.json()["code"] == "VEHICLE_HAS_EXIT_READER"

        # Device-only auth
        auth = client.post("/api/v1/pos/exit-reader/auth", json={"device_id": str(env["r1"])})
        assert auth.status_code == 200, auth.text
        rtok = auth.json()["access_token"]
        rhdr = {"Authorization": f"Bearer {rtok}"}

        # Reader token cannot call shift, counter, admin, or staff APIs
        for path in [
            "/api/v1/pos/shifts/assignments",
            "/api/v1/counter/shifts/current",
            "/api/v1/admin/devices",
            "/api/v1/staff/notifications",
        ]:
            res = client.get(path, headers=rhdr)
            assert res.status_code in (401, 403), f"Expected 401/403 on {path}, got {res.status_code}"

        # Schedule returns 200
        sched = client.get("/api/v1/pos/exit-reader/schedule", headers=rhdr)
        assert sched.status_code == 200


def test_exit_reader_never_red_idempotent_and_offline_pending():
    env = _seed_reader_env()
    with TestClient(app) as client:
        it_tok = _login_it(client, env["it_user"], env["it_pw"])
        client.put(
            f"/api/v1/admin/devices/{env['r1']}/assign-vehicle",
            json={"vehicle_plate": env["plate"]},
            headers={"Authorization": f"Bearer {it_tok}"},
        )
        rtok = client.post("/api/v1/pos/exit-reader/auth", json={"device_id": str(env["r1"])}).json()["access_token"]
        rhdr = {"Authorization": f"Bearer {rtok}"}

        # Unknown card -> GRAY (never RED!)
        t_unk = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={"event_id": str(uuid.uuid4()), "card_uid": "NO-SUCH-CARD", "stop_seq": 5},
            headers=rhdr,
        )
        assert t_unk.status_code == 200 and t_unk.json()["result"] == "GRAY"

        # Known passenger without boarding yet -> GREEN PENDING (never RED!)
        pax_id = uuid.uuid4()
        with get_app_engine().begin() as conn:
            conn.execute(
                text("INSERT INTO users (id, phone, status) VALUES (:id, :p, 'ACTIVE')"),
                {"id": pax_id, "p": f"092{uuid.uuid4().int % 10_000_000:07d}"},
            )
            conn.execute(
                text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :u, 50000)"),
                {"id": uuid.uuid4(), "u": pax_id},
            )

        ev1 = str(uuid.uuid4())
        t1 = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={
                "event_id": ev1,
                "user_id": str(pax_id),
                "stop_seq": 7,
                "scanned_at": datetime.now(timezone.utc).isoformat(),
            },
            headers=rhdr,
        )
        assert t1.status_code == 200
        assert t1.json()["result"] == "GREEN"
        assert t1.json()["mode"] == "PENDING"

        # Replay same event_id -> DUPLICATE (not refunded twice)
        t1_dup = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={"event_id": ev1, "user_id": str(pax_id), "stop_seq": 7},
            headers=rhdr,
        )
        assert t1_dup.status_code == 200 and t1_dup.json()["mode"] == "DUPLICATE"
        assert t1_dup.json()["refund_amount"] == 0

        # Anti-passback within 10 minutes with different event_id -> YELLOW (never RED!)
        t2 = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={"event_id": str(uuid.uuid4()), "user_id": str(pax_id), "stop_seq": 7},
            headers=rhdr,
        )
        assert t2.status_code == 200 and t2.json()["result"] == "YELLOW"
