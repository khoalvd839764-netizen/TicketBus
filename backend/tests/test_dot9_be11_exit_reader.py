from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import hash_password
from app.main import app
from tests.device_auth_helpers import exit_reader_signed_auth, generate_device_keypair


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
        p1, d1, pub1 = generate_device_keypair()
        p2, d2, pub2 = generate_device_keypair()
        for did, name, pk in [(r1, f"CUA-1-{suffix}", d1), (r2, f"CUA-2-{suffix}", d2)]:
            conn.execute(
                text(
                    """
                    INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at)
                    VALUES (:id, 'EXIT_READER', 'ACTIVE', :cid, :n, :pk, now())
                    """
                ),
                {"id": did, "cid": comp_id, "n": name, "pk": pk},
            )
        # A8: tạo xe ACTIVE thuộc đơn vị để gắn đầu đọc
        conn.execute(
            text(
                """
                INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status)
                VALUES (:id, :cid, :plate, 45, :bn, '2029-12-31', 'ACTIVE')
                """
            ),
            {"id": uuid.uuid4(), "cid": comp_id, "plate": plate, "bn": f"PH-{suffix}"},
        )
    return {
        "comp_id": comp_id,
        "it_user": it_user,
        "it_pw": it_pw,
        "r1": r1,
        "r2": r2,
        "p1": p1,
        "pub1": pub1,
        "p2": p2,
        "pub2": pub2,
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

        # A8: assigning non-existent vehicle plate -> 404 VEHICLE_NOT_FOUND
        a_bad = client.put(
            f"/api/v1/admin/devices/{env['r1']}/assign-vehicle",
            json={"vehicle_plate": "51B-999.99"},
            headers=it_hdr,
        )
        assert a_bad.status_code == 404 and a_bad.json()["code"] == "VEHICLE_NOT_FOUND"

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

        # Just knowing device_id (no signature) is rejected!
        auth_bad = client.post("/api/v1/pos/exit-reader/auth", json={"device_id": str(env["r1"])})
        assert auth_bad.status_code == 422

        # Device-only auth with real ECDSA P-256 signature
        auth = exit_reader_signed_auth(client, env["p1"], env["pub1"])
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
        rtok = exit_reader_signed_auth(client, env["p1"], env["pub1"]).json()["access_token"]
        rhdr = {"Authorization": f"Bearer {rtok}"}

        # Unknown card -> GRAY (never RED!)
        t_unk = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={"event_id": str(uuid.uuid4()), "card_uid": "NO-SUCH-CARD", "stop_seq": 5},
            headers=rhdr,
        )
        assert t_unk.status_code == 200 and t_unk.json()["result"] == "GRAY"

        # A3: client spoofing user_id without valid QR or card_uid -> GRAY (never trusted!)
        pax_id = uuid.uuid4()
        card_uid = f"NFC-R-{env['suffix']}"
        with get_app_engine().begin() as conn:
            conn.execute(
                text("INSERT INTO users (id, phone, status) VALUES (:id, :p, 'ACTIVE')"),
                {"id": pax_id, "p": f"092{uuid.uuid4().int % 10_000_000:07d}"},
            )
            conn.execute(
                text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :u, 50000)"),
                {"id": uuid.uuid4(), "u": pax_id},
            )
            conn.execute(
                text(
                    """
                    INSERT INTO physical_cards (id, uid, owner_user_id, card_type, deposit_amount, status)
                    VALUES (:id, :uid, :u, 'STANDARD', 20000, 'ACTIVE')
                    """
                ),
                {"id": uuid.uuid4(), "uid": card_uid, "u": pax_id},
            )

        t_spoof = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={"event_id": str(uuid.uuid4()), "method": "QR", "user_id": str(pax_id), "stop_seq": 7},
            headers=rhdr,
        )
        assert t_spoof.status_code == 200 and t_spoof.json()["result"] == "GRAY"

        ev1 = str(uuid.uuid4())
        t1 = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={
                "event_id": ev1,
                "method": "NFC",
                "card_uid": card_uid,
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
            json={"event_id": ev1, "method": "NFC", "card_uid": card_uid, "stop_seq": 7},
            headers=rhdr,
        )
        assert t1_dup.status_code == 200 and t1_dup.json()["mode"] == "DUPLICATE"
        assert t1_dup.json()["refund_amount"] == 0

        # Anti-passback within 10 minutes with different event_id -> YELLOW (never RED!)
        t2 = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={"event_id": str(uuid.uuid4()), "method": "NFC", "card_uid": card_uid, "stop_seq": 7},
            headers=rhdr,
        )
        assert t2.status_code == 200 and t2.json()["result"] == "YELLOW"


def test_a3_a4_a5_hmac_sync_reader_disabled_and_double_tap_after_10m():
    import base64
    import hashlib
    import hmac
    from datetime import timedelta
    from app.core.crypto import encrypt_secret_key

    env = _seed_reader_env()
    hmac_key = uuid.uuid4().bytes + uuid.uuid4().bytes
    hmac_key_enc = encrypt_secret_key(base64.b64encode(hmac_key).decode("ascii"))
    pax_id = uuid.uuid4()
    card_uid = f"NFC-A4-{env['suffix']}"
    route_id = uuid.uuid4()
    fg_id = uuid.uuid4()
    shift_id = uuid.uuid4()
    trip_id = uuid.uuid4()
    boarding_id = uuid.uuid4()
    board_time = datetime.now(timezone.utc) - timedelta(minutes=25)
    pos_dev_id = uuid.uuid4()
    staff_id = uuid.uuid4()

    with get_app_engine().begin() as conn:
        conn.execute(
            text("UPDATE devices SET hmac_key_enc = :k, last_seq = 0, last_hmac = NULL WHERE id = :id"),
            {"k": hmac_key_enc, "id": env["r1"]},
        )
        conn.execute(
            text("INSERT INTO users (id, phone, status) VALUES (:id, :p, 'ACTIVE')"),
            {"id": pax_id, "p": f"092{uuid.uuid4().int % 10_000_000:07d}"},
        )
        conn.execute(
            text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :u, 0)"),
            {"id": uuid.uuid4(), "u": pax_id},
        )
        conn.execute(
            text(
                """
                INSERT INTO physical_cards (id, uid, owner_user_id, card_type, deposit_amount, status)
                VALUES (:id, :uid, :u, 'STANDARD', 20000, 'ACTIVE')
                """
            ),
            {"id": uuid.uuid4(), "uid": card_uid, "u": pax_id},
        )
        conn.execute(
            text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"),
            {"id": fg_id, "n": f"FG-A4-{env['suffix']}"},
        )
        conn.execute(
            text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'TEST', :r, 'Tuyến A4')"),
            {"id": route_id, "r": f"A4{env['suffix'][:4]}"},
        )
        # Tuyến FLAT -> không cần quẹt xuống (A4)
        conn.execute(
            text(
                """
                INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from)
                VALUES (:id, :rid, :fg, 'FLAT', '2025-01-01')
                """
            ),
            {"id": uuid.uuid4(), "rid": route_id, "fg": fg_id},
        )
        conn.execute(
            text("INSERT INTO users (id, username, full_name, phone, status, company_id) VALUES (:id, :u, 'POS A4', :p, 'ACTIVE', :cid)"),
            {"id": staff_id, "u": f"pos_a4_{env['suffix']}", "p": f"091{uuid.uuid4().int % 10_000_000:07d}", "cid": env["comp_id"]},
        )
        _, pos_pk, _ = generate_device_keypair()
        conn.execute(
            text("INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at) VALUES (:id, 'POS', 'ACTIVE', :cid, :n, :pk, now())"),
            {"id": pos_dev_id, "cid": env["comp_id"], "n": f"POS-A4-{env['suffix']}", "pk": pos_pk},
        )
        sa_id = uuid.uuid4()
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status)
                VALUES (:id, :uid, :rid, :cid, :plate, :wd, 'CREW', 'ATTENDANT', TRUE, :sa, :ea, 'PUBLISHED')
                """
            ),
            {
                "id": sa_id,
                "uid": staff_id,
                "rid": route_id,
                "cid": env["comp_id"],
                "plate": env["plate"],
                "wd": board_time.date(),
                "sa": board_time - timedelta(hours=1),
                "ea": board_time + timedelta(hours=4),
            },
        )
        conn.execute(
            text(
                """
                INSERT INTO shifts (id, shift_assignment_id, company_id, route_id, device_id, user_id, vehicle_plate, role, status, opened_at)
                VALUES (:id, :said, :cid, :rid, :did, :uid, :plate, 'CREW', 'OPEN', :oa)
                """
            ),
            {"id": shift_id, "said": sa_id, "cid": env["comp_id"], "rid": route_id, "did": pos_dev_id, "uid": staff_id, "plate": env["plate"], "oa": board_time - timedelta(minutes=5)},
        )
        conn.execute(
            text(
                """
                INSERT INTO trips (id, shift_id, direction, started_at)
                VALUES (:id, :sid, 'OUT', :sa)
                """
            ),
            {"id": trip_id, "sid": shift_id, "sa": board_time - timedelta(minutes=2)},
        )
        conn.execute(
            text(
                """
                INSERT INTO scan_logs (id, device_id, trip_id, tap, vehicle_plate, stop_seq, method, user_id, scanned_at, mode, pos_result, fare_charged, exit_methods)
                VALUES (:id, :did, :tid, 'ON', :plate, 1, 'NFC', :uid, :sa, 'ONLINE', 'GREEN', 7000, 'APP,READER')
                """
            ),
            {"id": boarding_id, "did": pos_dev_id, "tid": trip_id, "plate": env["plate"], "uid": pax_id, "sa": board_time},
        )

    with TestClient(app) as client:
        it_tok = _login_it(client, env["it_user"], env["it_pw"])
        client.put(
            f"/api/v1/admin/devices/{env['r1']}/assign-vehicle",
            json={"vehicle_plate": env["plate"]},
            headers={"Authorization": f"Bearer {it_tok}"},
        )
        rtok = exit_reader_signed_auth(client, env["p1"], env["pub1"]).json()["access_token"]
        rhdr = {"Authorization": f"Bearer {rtok}"}

        # A4: FLAT route -> GRAY "Không cần quẹt xuống", never Red
        t_flat = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={"event_id": str(uuid.uuid4()), "method": "NFC", "card_uid": card_uid, "stop_seq": 5},
            headers=rhdr,
        )
        assert t_flat.status_code == 200, t_flat.text
        assert t_flat.json()["result"] == "GRAY"
        assert "Không cần quẹt xuống" in t_flat.json()["message"]

        # Switch to a STOP_COUNT route and test A5 (double tap after >10 min for same boarding)
        route_sc = uuid.uuid4()
        shift_sc = uuid.uuid4()
        trip_sc = uuid.uuid4()
        boarding_sc = uuid.uuid4()
        with get_app_engine().begin() as conn:
            conn.execute(
                text("UPDATE shifts SET status = 'CLOSED', closed_at = now() WHERE id = :id"),
                {"id": shift_id},
            )
            conn.execute(
                text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'TEST', :r, 'Tuyến A5')"),
                {"id": route_sc, "r": f"A5{env['suffix'][:4]}"},
            )
            conn.execute(
                text(
                    """
                    INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from)
                    VALUES (:id, :rid, :fg, 'STOP_COUNT', '2025-01-01')
                    """
                ),
                {"id": uuid.uuid4(), "rid": route_sc, "fg": fg_id},
            )
            sa_sc = uuid.uuid4()
            conn.execute(
                text(
                    """
                    INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status)
                    VALUES (:id, :uid, :rid, :cid, :plate, :wd, 'CREW', 'ATTENDANT', FALSE, :sa, :ea, 'PUBLISHED')
                    """
                ),
                {
                    "id": sa_sc,
                    "uid": staff_id,
                    "rid": route_sc,
                    "cid": env["comp_id"],
                    "plate": env["plate"],
                    "wd": board_time.date(),
                    "sa": board_time - timedelta(hours=1),
                    "ea": board_time + timedelta(hours=4),
                },
            )
            conn.execute(
                text(
                    """
                    INSERT INTO shifts (id, shift_assignment_id, company_id, route_id, device_id, user_id, vehicle_plate, role, status, opened_at)
                    VALUES (:id, :said, :cid, :rid, :did, :uid, :plate, 'CREW', 'OPEN', :oa)
                    """
                ),
                {"id": shift_sc, "said": sa_sc, "cid": env["comp_id"], "rid": route_sc, "did": pos_dev_id, "uid": staff_id, "plate": env["plate"], "oa": board_time - timedelta(minutes=5)},
            )
            conn.execute(
                text("INSERT INTO trips (id, shift_id, direction, started_at) VALUES (:id, :sid, 'OUT', :sa)"),
                {"id": trip_sc, "sid": shift_sc, "sa": board_time - timedelta(minutes=1)},
            )
            conn.execute(
                text(
                    """
                    INSERT INTO scan_logs (id, device_id, trip_id, tap, vehicle_plate, stop_seq, method, user_id, scanned_at, mode, pos_result, fare_charged, exit_methods)
                    VALUES (:id, :did, :tid, 'ON', :plate, 1, 'NFC', :uid, :sa, 'ONLINE', 'GREEN', 7000, 'APP,READER')
                    """
                ),
                {"id": boarding_sc, "did": pos_dev_id, "tid": trip_sc, "plate": env["plate"], "uid": pax_id, "sa": board_time + timedelta(minutes=1)},
            )
            # First exit tap already recorded 15 min ago for same boarding_sc
            conn.execute(
                text(
                    """
                    INSERT INTO scan_logs (id, device_id, tap, vehicle_plate, stop_seq, matched_on_id, method, user_id, scanned_at, mode, pos_result)
                    VALUES (:id, :did, 'OFF', :plate, 4, :bid, 'NFC', :uid, :sa, 'ONLINE', 'GREEN')
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "did": env["r1"],
                    "plate": env["plate"],
                    "bid": boarding_sc,
                    "uid": pax_id,
                    "sa": board_time + timedelta(minutes=5),
                },
            )

        t_dup_late = client.post(
            "/api/v1/pos/exit-reader/tap",
            json={
                "event_id": str(uuid.uuid4()),
                "method": "NFC",
                "card_uid": card_uid,
                "stop_seq": 8,
                "scanned_at": (board_time + timedelta(minutes=20)).isoformat(),
            },
            headers=rhdr,
        )
        assert t_dup_late.status_code == 200, t_dup_late.text
        assert t_dup_late.json()["result"] == "YELLOW"
        assert t_dup_late.json()["refund_amount"] == 0

        # A3: offline sync requires valid HMAC chain when hmac_key is set
        ev_id = str(uuid.uuid4())
        bad_sync = client.post(
            "/api/v1/pos/exit-reader/sync",
            json={"events": [{"event_id": ev_id, "method": "NFC", "card_uid": card_uid, "stop_seq": 8, "device_seq": 1, "hmac_hex": "deadbeef"}]},
            headers=rhdr,
        )
        assert bad_sync.status_code == 200, bad_sync.text
        bad = bad_sync.json()["results"][0]
        assert (bad["status"], bad["reject_code"]) == ("REJECTED", "HMAC_INVALID")

        payload = f"{ev_id}|1|NFC|{card_uid}||8|||"
        good_hmac = hmac.new(hmac_key, payload.encode("utf-8"), hashlib.sha256).hexdigest()
        good_sync = client.post(
            "/api/v1/pos/exit-reader/sync",
            json={"events": [{"event_id": ev_id, "method": "NFC", "card_uid": card_uid, "stop_seq": 8, "device_seq": 1, "hmac_hex": good_hmac}]},
            headers=rhdr,
        )
        assert good_sync.status_code == 200, good_sync.text
        assert good_sync.json()["processed"] == 1
