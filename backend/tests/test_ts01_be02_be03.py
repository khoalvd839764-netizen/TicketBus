from __future__ import annotations

import base64
import json
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine, get_report_engine
from app.core.security import DataScope, RoleGrant, hash_password
from app.main import app
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.fare_wallet.domain.fare_engine import (
    FareContext,
    FarePolicyConfig,
    calculate_fare,
    round_down_1000,
)
from app.modules.pos_ops.domain.hmac_chain import compute_event_hmac_b64
from qr_helper import make_real_qr
from sqlalchemy.orm import Session
from tests.vn_time import shift_start


# ---------- Helpers ----------
def _make_ec_keypair() -> tuple[ec.EllipticCurvePrivateKey, str]:
    priv = ec.generate_private_key(ec.SECP256R1())
    pub_der = priv.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    return priv, base64.b64encode(pub_der).decode("ascii")


def _sign_nonce(priv: ec.EllipticCurvePrivateKey, nonce: str) -> str:
    sig = priv.sign(nonce.encode("utf-8"), ec.ECDSA(hashes.SHA256()))
    return base64.b64encode(sig).decode("ascii")


def _create_company(name: str, status: str = "ACTIVE") -> uuid.UUID:
    cid = uuid.uuid4()
    code = cid.hex[:8]
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO transport_companies (
                    id, name, business_code, address, legal_representative,
                    license_no, license_issued_at, license_issuer, license_document_url, status
                ) VALUES (
                    :id, :name, :bc, 'TP.HCM', 'Đại diện',
                    :lic, CURRENT_DATE, 'Sở GTVT', 'local://lic', :status
                )
                """
            ),
            {"id": cid, "name": name, "bc": f"BC-{code}", "lic": f"LIC-{code}", "status": status},
        )
    return cid


def _create_user(
    *,
    role: str,
    scope: str | None = None,
    company_id: uuid.UUID | None = None,
    password: str = "TestPass@123",
    full_name: str = "Test User",
) -> tuple[uuid.UUID, str, str]:
    uid = uuid.uuid4()
    uname = f"u_{uid.hex[:8]}"
    ph = f"09{uid.int % 100_000_000:08d}"
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO users (id, phone, username, password_hash, full_name, company_id, status)
                VALUES (:id, :phone, :username, :pw, :name, :cid, 'ACTIVE')
                """
            ),
            {
                "id": uid,
                "phone": ph,
                "username": uname,
                "pw": hash_password(password),
                "name": full_name,
                "cid": company_id,
            },
        )
        conn.execute(
            text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :role, :scope)"),
            {"uid": uid, "role": role, "scope": scope},
        )
    return uid, uname, ph


def _login_passenger(client: TestClient, phone: str) -> tuple[str, str]:
    r1 = client.post("/api/v1/passenger/auth/otp/request", json={"phone": phone})
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    r2 = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={"phone": phone, "challenge_id": d1["challenge_id"], "code": d1["dev_otp"]},
    )
    assert r2.status_code == 200, r2.text
    body = r2.json()
    return body["access_token"], body["session"]["user_id"]


def _login_admin(client: TestClient, username: str, password: str = "TestPass@123") -> str:
    r1 = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    r2 = client.post(
        "/api/v1/admin/auth/login",
        json={
            "username": username,
            "password": password,
            "challenge_id": d1["challenge_id"],
            "otp_code": d1["dev_otp"],
        },
    )
    assert r2.status_code == 200, r2.text
    return r2.json()["access_token"]


def _prepare_and_login_pos(
    client: TestClient, it_username: str, crew_username: str, password: str = "TestPass@123"
) -> tuple[str, str, ec.EllipticCurvePrivateKey, str]:
    priv, pub_b64 = _make_ec_keypair()
    ch1 = client.post("/api/v1/pos/devices/challenge", json={"public_key": pub_b64}).json()
    prep = client.post(
        "/api/v1/pos/auth/login",
        json={
            "username": it_username,
            "password": password,
            "device": {
                "public_key": pub_b64,
                "challenge_id": ch1["challenge_id"],
                "signature": _sign_nonce(priv, ch1["nonce"]),
            },
            "device_name": f"POS-{uuid.uuid4().hex[:4]}",
        },
    )
    assert prep.status_code == 200, prep.text
    assert prep.json()["device_status"] == "PREPARED"

    ch2 = client.post("/api/v1/pos/devices/challenge", json={"public_key": pub_b64}).json()
    login = client.post(
        "/api/v1/pos/auth/login",
        json={
            "username": crew_username,
            "password": password,
            "device": {
                "public_key": pub_b64,
                "challenge_id": ch2["challenge_id"],
                "signature": _sign_nonce(priv, ch2["nonce"]),
            },
        },
    )
    assert login.status_code == 200, login.text
    data = login.json()
    assert data["device_status"] == "ACTIVE"
    return data["access_token"], data["hmac_key"], priv, pub_b64


def _create_route_with_two_prices() -> uuid.UUID:
    rid = uuid.uuid4()
    fg_id = uuid.uuid4()
    ref = f"T{rid.hex[:10]}"
    with get_app_engine().begin() as conn:
        conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:id, :name)"), {"id": fg_id, "name": f"FG-{rid.hex[:6]}"})
        conn.execute(
            text(
                """
                INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to)
                VALUES (:id1, :fg, 6000, '2025-01-01', '2026-06-30'),
                       (:id2, :fg, 7000, '2026-07-01', NULL)
                """
            ),
            {"id1": uuid.uuid4(), "id2": uuid.uuid4(), "fg": fg_id},
        )
        conn.execute(
            text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'TEST', :ref, :name)"),
            {"id": rid, "ref": ref, "name": f"Tuyến test {ref}"},
        )
        conn.execute(
            text(
                """
                INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from, valid_to)
                VALUES (:id, :rid, :fg, 'FLAT', '2025-01-01', NULL)
                """
            ),
            {"id": uuid.uuid4(), "rid": rid, "fg": fg_id},
        )
    return rid


def _make_signed_event(hmac_key: str, prev_hmac: str | None, event: dict) -> dict:
    payload = json.dumps(event, separators=(",", ":"), ensure_ascii=False)
    sig = compute_event_hmac_b64(hmac_key, prev_hmac, payload)
    return {"payload": payload, "prev_hmac": prev_hmac, "hmac": sig}


# ---------- 1. Fare engine unit tests (pure domain) ----------
def test_fare_engine_rounding_and_steps():
    assert round_down_1000(5600) == 5000
    assert round_down_1000(6000) == 6000
    assert round_down_1000(999) == 0
    assert round_down_1000(-500) == 0

    policy = FarePolicyConfig(elderly_min_age=60, elderly_fare=0, child_fare=3000)

    # BASE flat
    r = calculate_fare(FareContext(method="QR", base_fare=7000, policy=policy))
    assert r.fare_charged == 7000 and r.rule_applied == "BASE"

    # CCCD elderly free
    r = calculate_fare(FareContext(method="CCCD", base_fare=7000, birth_year=1960, trip_year=2026, policy=policy))
    assert r.fare_charged == 0 and r.rule_applied == "AGE_FREE"

    # CCCD under age stays base
    r = calculate_fare(FareContext(method="CCCD", base_fare=7000, birth_year=2000, trip_year=2026, policy=policy))
    assert r.fare_charged == 7000 and r.rule_applied == "BASE"

    # CASH stops at step 1 (ignores off-peak/pass/transfer/cap)
    r = calculate_fare(FareContext(method="CASH", base_fare=7000, has_valid_pass=True, off_peak_percent=20, policy=policy))
    assert r.fare_charged == 7000 and r.rule_applied == "CASH"

    # MANUAL_FREE vehicle transfer
    r = calculate_fare(FareContext(method="MANUAL_FREE", base_fare=7000, manual_reason="VEHICLE_TRANSFER", policy=policy))
    assert r.fare_charged == 0 and r.rule_applied == "VEHICLE_TRANSFER"

    # Daily cap table check (BE07 ready)
    r = calculate_fare(
        FareContext(
            method="QR",
            base_fare=15000,
            day_spent=33000,
            day_max_eligible_fare=15000,
            policy=FarePolicyConfig(cap_day_enabled=True, cap_day_rides=3, cap_week_enabled=False),
        )
    )
    assert r.fare_charged == 12000 and r.rule_applied == "CAP_DAY"


def test_historical_fare_by_trip_date():
    rid = _create_route_with_two_prices()
    with Session(get_app_engine()) as db:
        svc = FareWalletService(db)
        before, _ = svc.calculate_trip_fare(
            route_id=rid,
            occurred_at=datetime(2026, 6, 15, 8, 0, tzinfo=timezone.utc),
            method="QR",
        )
        after, _ = svc.calculate_trip_fare(
            route_id=rid,
            occurred_at=datetime(2026, 7, 15, 8, 0, tzinfo=timezone.utc),
            method="QR",
        )
        assert before.fare_charged == 6000
        assert after.fare_charged == 7000


# ---------- 2. BE02 topup idempotency, auto debt-repay & concurrent debit ----------
def test_topup_idempotency_and_debt_repayment():
    client = TestClient(app)
    pax_id, _, pax_phone = _create_user(role="PASSENGER")
    token, _ = _login_passenger(client, pax_phone)
    hdrs = {"Authorization": f"Bearer {token}"}

    # Options
    opt = client.get("/api/v1/passenger/topup/options", headers=hdrs)
    assert opt.status_code == 200
    assert opt.json()["min_amount"] >= 1000

    # Missing Idempotency-Key -> 400
    r_missing = client.post("/api/v1/passenger/topup/orders", json={"amount": 20000, "gateway": "MOMO"}, headers=hdrs)
    assert r_missing.status_code == 400
    assert r_missing.json()["code"] == "IDEMPOTENCY_KEY_REQUIRED"

    # Invalid amount / gateway
    r_amt = client.post(
        "/api/v1/passenger/topup/orders",
        json={"amount": 1000, "gateway": "MOMO"},
        headers={**hdrs, "Idempotency-Key": "k-amt"},
    )
    assert r_amt.status_code == 400 and r_amt.json()["code"] == "INVALID_AMOUNT"
    r_gw = client.post(
        "/api/v1/passenger/topup/orders",
        json={"amount": 20000, "gateway": "ZALOPAY"},
        headers={**hdrs, "Idempotency-Key": "k-gw"},
    )
    assert r_gw.status_code == 400 and r_gw.json()["code"] == "INVALID_GATEWAY"

    # Create order -> 201, replay -> 200, reuse with different amount -> 409
    idem = f"idem-{uuid.uuid4().hex}"
    r1 = client.post(
        "/api/v1/passenger/topup/orders",
        json={"amount": 20000, "gateway": "MOMO"},
        headers={**hdrs, "Idempotency-Key": idem},
    )
    assert r1.status_code == 201, r1.text
    order_id = r1.json()["id"]

    r2 = client.post(
        "/api/v1/passenger/topup/orders",
        json={"amount": 20000, "gateway": "MOMO"},
        headers={**hdrs, "Idempotency-Key": idem},
    )
    assert r2.status_code == 200 and r2.json()["id"] == order_id

    r3 = client.post(
        "/api/v1/passenger/topup/orders",
        json={"amount": 50000, "gateway": "MOMO"},
        headers={**hdrs, "Idempotency-Key": idem},
    )
    assert r3.status_code == 409 and r3.json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    # Simulate existing debt + blacklist, then settle twice -> only credited once & debt repaid
    with Session(get_app_engine()) as db:
        svc = FareWalletService(db)
        w = svc.repo.lock_wallet_by_user(pax_id)
        svc.repo.insert_ledger_tx(
            wallet_id=w["id"], tx_type="DEBT", amount=-15000, idempotency_key=f"test-debt:{pax_id}"
        )
        svc.repo.set_debt_balance(w["id"], 15000)
        svc.repo.add_user_debt_blacklist(pax_id)
        db.commit()

        s1 = svc.settle_topup_order(order_id=uuid.UUID(order_id), status="SUCCEEDED", gateway_tx_id=f"GTX-{order_id}")
        db.commit()
        s2 = svc.settle_topup_order(order_id=uuid.UUID(order_id), status="SUCCEEDED", gateway_tx_id=f"GTX-{order_id}")
        db.commit()
        assert s1["status"] == "SUCCEEDED" and s2["status"] == "SUCCEEDED"
        snap = svc.get_wallet_snapshot(pax_id)
        assert snap["balance"] == 5000  # 20,000 - 15,000 debt repaid
        assert snap["debt_balance"] == 0
        assert svc.check_user_blacklist(pax_id) is None

    # FAILED order does not credit ledger
    rf = client.post(
        "/api/v1/passenger/topup/orders",
        json={"amount": 30000, "gateway": "VNPAY"},
        headers={**hdrs, "Idempotency-Key": f"fail-{uuid.uuid4().hex}"},
    )
    fail_id = uuid.UUID(rf.json()["id"])
    with Session(get_app_engine()) as db:
        svc = FareWalletService(db)
        res = svc.settle_topup_order(order_id=fail_id, status="FAILED", failure_reason="Hủy")
        db.commit()
        assert res["status"] == "FAILED"
        assert svc.get_wallet_snapshot(pax_id)["balance"] == 5000


def test_concurrent_wallet_debits_never_overdraw():
    pax_id, _, _ = _create_user(role="PASSENGER")
    shift_id = None
    with Session(get_app_engine()) as db:
        svc = FareWalletService(db)
        w = svc.repo.lock_wallet_by_user(pax_id)
        svc.repo.insert_ledger_tx(
            wallet_id=w["id"], tx_type="TOPUP", amount=10000, idempotency_key=f"conc-topup:{pax_id}"
        )
        db.commit()

    def _attempt(i: int) -> str:
        with Session(get_app_engine()) as db:
            svc = FareWalletService(db)
            res = svc.debit_for_scan_in_tx(
                user_id=pax_id,
                amount=7000,
                scan_log_id=None,
                shift_id=shift_id,
                allow_debt=False,
                idempotency_key=f"conc-debit:{pax_id}:{i}",
            )
            db.commit()
            return res

    with ThreadPoolExecutor(max_workers=5) as ex:
        results = list(ex.map(_attempt, range(5)))

    assert results.count("OK") == 1
    assert results.count("INSUFFICIENT_BALANCE") == 4
    with Session(get_app_engine()) as db:
        assert FareWalletService(db).get_wallet_snapshot(pax_id)["balance"] == 3000


# ---------- 3. BE03 full lifecycle: scheduling, open, scan, anti-passback, idempotency, close, force-close ----------
def test_be03_full_shift_scan_and_force_close():
    client = TestClient(app)
    comp_a = _create_company("Company A")
    comp_b = _create_company("Company B")
    rid = _create_route_with_two_prices()

    _, mgr_a, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=comp_a)
    _, mgr_b, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=comp_b)
    _, it_a, _ = _create_user(role="IT", company_id=comp_a)
    crew_id, crew_a, _ = _create_user(role="CREW", company_id=comp_a, full_name="Tiếp viên A")

    pax_id, _, pax_phone = _create_user(role="PASSENGER", full_name="Nguyễn Bảo Mật")
    pax_zero_id, _, pax_zero_phone = _create_user(role="PASSENGER")

    with Session(get_app_engine()) as db:
        svc = FareWalletService(db)
        w = svc.repo.lock_wallet_by_user(pax_id)
        svc.repo.insert_ledger_tx(wallet_id=w["id"], tx_type="TOPUP", amount=50000, idempotency_key=f"b3:{pax_id}")
        db.commit()

    tok_mgr_a = _login_admin(client, mgr_a)
    tok_mgr_b = _login_admin(client, mgr_b)
    hdr_mgr_a = {"Authorization": f"Bearer {tok_mgr_a}"}
    hdr_mgr_b = {"Authorization": f"Bearer {tok_mgr_b}"}

    # Đảm bảo xe đã đăng ký trong bảng vehicles (B15)
    with get_app_engine().begin() as conn:
        for _pl in ("51B-999.01", "51B-999.02"):
            conn.execute(
                text(
                    "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
                    "VALUES (:id, :c, :p, 45, :bn, '2029-12-31', 'ACTIVE') ON CONFLICT (plate) DO NOTHING"
                ),
                {"id": uuid.uuid4(), "c": comp_a, "p": _pl, "bn": f"PH-{_pl}"},
            )

    # Schedule assignment via AD2 API
    now = datetime.now(timezone.utc)
    start_at = shift_start(now, timedelta(minutes=30)).isoformat()
    end_at = (now + timedelta(hours=6)).isoformat()
    r_asg = client.post(
        "/api/v1/admin/assignments",
        json={
            "user_id": str(crew_id),
            "role": "CREW",
            "duty": "ATTENDANT",
            "pos_holder": True,
            "route_id": str(rid),
            "vehicle_plate": "51B-999.01",
            "start_at": start_at,
            "end_at": end_at,
        },
        headers=hdr_mgr_a,
    )
    assert r_asg.status_code == 200, r_asg.text
    asg_id = r_asg.json()["id"]

    # Overlapping assignment -> 409 SHIFT_CONFLICT
    r_dup = client.post(
        "/api/v1/admin/assignments",
        json={
            "user_id": str(crew_id),
            "role": "CREW",
            "duty": "ATTENDANT",
            "pos_holder": False,
            "route_id": str(rid),
            "vehicle_plate": "51B-999.02",
            "start_at": start_at,
            "end_at": end_at,
        },
        headers=hdr_mgr_a,
    )
    assert r_dup.status_code == 409 and r_dup.json()["code"] == "SHIFT_CONFLICT"

    # Cross-company cancel -> 404
    r_cross = client.post(f"/api/v1/admin/assignments/{asg_id}/cancel", headers=hdr_mgr_b)
    assert r_cross.status_code == 404

    # Prepare & login POS
    tok_pos, hmac_key, _, _ = _prepare_and_login_pos(client, it_a, crew_a)
    hdr_pos = {"Authorization": f"Bearer {tok_pos}"}

    # Open shift
    r_open = client.post(
        "/api/v1/pos/shifts/open",
        json={"assignment_id": asg_id, "device_time": int(time.time() * 1000)},
        headers=hdr_pos,
    )
    assert r_open.status_code == 200, r_open.text
    shift_id = r_open.json()["id"]

    # Second open shift forbidden -> 409
    r_open2 = client.post(
        "/api/v1/pos/shifts/open",
        json={"assignment_id": asg_id, "device_time": int(time.time() * 1000)},
        headers=hdr_pos,
    )
    assert r_open2.status_code == 409 and r_open2.json()["code"] == "SHIFT_ALREADY_OPEN"

    # Start trip
    trip_id = str(uuid.uuid4())
    now_ms = int(time.time() * 1000)
    ev1 = _make_signed_event(
        hmac_key,
        None,
        {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": shift_id, "trip_id": trip_id, "occurred_at": now_ms, "kind": "TRIP_START", "direction": "OUT"},
    )
    r_sync1 = client.post("/api/v1/pos/events/sync", json={"events": [ev1]}, headers=hdr_pos)
    assert r_sync1.status_code == 200 and r_sync1.json()["acks"][0]["status"] == "ACCEPTED"

    # Scan valid QR (measure < 700 ms)
    scan_eid = str(uuid.uuid4())
    ev2 = _make_signed_event(
        hmac_key,
        ev1["hmac"],
        {
            "event_id": scan_eid,
            "seq": 2,
            "shift_id": shift_id,
            "trip_id": trip_id,
            "occurred_at": now_ms + 1000,
            "kind": "SCAN",
            "tap": "ON",
            "method": "QR",
            "qr": make_real_qr(pax_id),
            "lat": 10.77,
            "lng": 106.70,
            "stop_seq": 1,
            "stop_source": "MANUAL",
            "mode": "ONLINE",
            "pos_result": None,
        },
    )
    t0 = time.perf_counter()
    r_sync2 = client.post("/api/v1/pos/events/sync", json={"events": [ev2]}, headers=hdr_pos)
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert r_sync2.status_code == 200
    ack2 = r_sync2.json()["acks"][0]
    assert ack2["status"] == "ACCEPTED"
    assert ack2["scan"]["result"] == "GREEN"
    assert ack2["scan"]["fare_charged"] == 7000
    assert elapsed_ms < 700, f"Scan latency too high: {elapsed_ms:.1f} ms"
    # Never leak balance, name, phone to POS
    raw_ack = json.dumps(ack2)
    assert "Nguyễn Bảo Mật" not in raw_ack
    assert pax_phone not in raw_ack
    assert "balance" not in raw_ack

    # Replay same event_id concurrently -> DUPLICATE, charged only once
    def _replay(_: int):
        return client.post("/api/v1/pos/events/sync", json={"events": [ev2]}, headers=hdr_pos)

    with ThreadPoolExecutor(max_workers=3) as ex:
        replays = list(ex.map(_replay, range(3)))
    for rr in replays:
        assert rr.status_code == 200
        assert rr.json()["acks"][0]["status"] == "DUPLICATE"
        assert rr.json()["acks"][0]["scan"]["fare_charged"] == 7000

    # Anti-passback same trip -> HTTP 200, YELLOW, no charge
    ev3 = _make_signed_event(
        hmac_key,
        ev2["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 3,
            "shift_id": shift_id,
            "trip_id": trip_id,
            "occurred_at": now_ms + 5000,
            "kind": "SCAN",
            "tap": "ON",
            "method": "QR",
            "qr": make_real_qr(pax_id),
            "lat": 10.77,
            "lng": 106.70,
            "stop_seq": 1,
            "stop_source": "MANUAL",
            "mode": "ONLINE",
            "pos_result": None,
        },
    )
    r_sync3 = client.post("/api/v1/pos/events/sync", json={"events": [ev3]}, headers=hdr_pos)
    assert r_sync3.status_code == 200
    assert r_sync3.json()["acks"][0]["scan"]["result"] == "YELLOW"
    assert r_sync3.json()["acks"][0]["scan"]["code"] == "ALREADY_SCANNED"

    # Zero-balance passenger online -> HTTP 200, RED, INSUFFICIENT_BALANCE
    ev4 = _make_signed_event(
        hmac_key,
        ev3["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 4,
            "shift_id": shift_id,
            "trip_id": trip_id,
            "occurred_at": now_ms + 6000,
            "kind": "SCAN",
            "tap": "ON",
            "method": "QR",
            "qr": make_real_qr(pax_zero_id),
            "lat": None,
            "lng": None,
            "stop_seq": None,
            "stop_source": None,
            "mode": "ONLINE",
            "pos_result": None,
        },
    )
    r_sync4 = client.post("/api/v1/pos/events/sync", json={"events": [ev4]}, headers=hdr_pos)
    assert r_sync4.status_code == 200
    assert r_sync4.json()["acks"][0]["scan"]["result"] == "RED"
    assert r_sync4.json()["acks"][0]["scan"]["code"] == "INSUFFICIENT_BALANCE"

    # CCCD elderly -> GREEN 0đ; young -> RED AGE_NOT_ELIGIBLE
    ev5 = _make_signed_event(
        hmac_key,
        ev4["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 5,
            "shift_id": shift_id,
            "trip_id": trip_id,
            "occurred_at": now_ms + 7000,
            "kind": "SCAN",
            "tap": "ON",
            "method": "CCCD",
            "cccd_hash": f"hash-{uuid.uuid4().hex[:8]}",
            "birth_year": 1955,
            "lat": None,
            "lng": None,
            "stop_seq": None,
            "stop_source": None,
            "mode": "ONLINE",
            "pos_result": None,
        },
    )
    ev6 = _make_signed_event(
        hmac_key,
        ev5["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 6,
            "shift_id": shift_id,
            "trip_id": trip_id,
            "occurred_at": now_ms + 8000,
            "kind": "SCAN",
            "tap": "ON",
            "method": "CCCD",
            "cccd_hash": f"hash-{uuid.uuid4().hex[:8]}",
            "birth_year": 2002,
            "lat": None,
            "lng": None,
            "stop_seq": None,
            "stop_source": None,
            "mode": "ONLINE",
            "pos_result": None,
        },
    )
    ev7 = _make_signed_event(
        hmac_key,
        ev6["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 7,
            "shift_id": shift_id,
            "trip_id": trip_id,
            "occurred_at": now_ms + 9000,
            "kind": "SCAN",
            "tap": "ON",
            "method": "CASH",
            "receipt_no": f"HD-{uuid.uuid4().hex[:6]}",
            "cash_amount": 7000,
            "lat": None,
            "lng": None,
            "stop_seq": None,
            "stop_source": None,
            "mode": "ONLINE",
            "pos_result": None,
        },
    )
    r_batch = client.post("/api/v1/pos/events/sync", json={"events": [ev5, ev6, ev7]}, headers=hdr_pos)
    acks = r_batch.json()["acks"]
    assert acks[0]["scan"]["result"] == "GREEN" and acks[0]["scan"]["fare_charged"] == 0
    assert acks[1]["scan"]["result"] == "RED" and acks[1]["scan"]["code"] == "AGE_NOT_ELIGIBLE"
    assert acks[2]["scan"]["result"] == "GREEN" and acks[2]["scan"]["method"] == "CASH"

    # Close shift with pending_count > 0 -> 409 SHIFT_EVENTS_PENDING
    r_pending = client.post(
        f"/api/v1/pos/shifts/{shift_id}/close",
        json={"last_seq": 7, "pending_count": 2},
        headers=hdr_pos,
    )
    assert r_pending.status_code == 409 and r_pending.json()["code"] == "SHIFT_EVENTS_PENDING"

    # Force-close warns DEVICE_RECENTLY_SEEN first, then succeeds without leaking expected_cash
    r_fc1 = client.post(
        f"/api/v1/admin/shifts/{shift_id}/force-close",
        json={"reason_code": "DEVICE_BROKEN", "note": "Hỏng màn hình"},
        headers=hdr_mgr_a,
    )
    assert r_fc1.status_code == 409 and r_fc1.json()["code"] == "DEVICE_RECENTLY_SEEN"

    r_fc2 = client.post(
        f"/api/v1/admin/shifts/{shift_id}/force-close",
        json={"reason_code": "DEVICE_BROKEN", "note": "Hỏng màn hình", "confirm_recent_contact": True},
        headers=hdr_mgr_a,
    )
    assert r_fc2.status_code == 200, r_fc2.text
    fc_body = r_fc2.json()
    assert fc_body["status"] == "CLOSED" and fc_body["force_closed"] is True
    for forbidden in ("expected_cash", "cash_collected", "cash_to_hand_in", "ticket_count", "counts"):
        assert forbidden not in fc_body

    # Old POS token rejected after force-close revoked device & session
    r_old = client.get("/api/v1/pos/shifts/current", headers=hdr_pos)
    assert r_old.status_code in (401, 403)
    assert r_old.json()["code"] in ("SESSION_REVOKED", "DEVICE_REVOKED")

    # Verify passenger wallet & trip history match
    tok_pax, _ = _login_passenger(client, pax_phone)
    hdr_pax = {"Authorization": f"Bearer {tok_pax}"}
    home = client.get("/api/v1/passenger/home", headers=hdr_pax).json()
    assert home["balance"] == 43000  # 50,000 - 7,000
    assert home["today_spent"] == 7000
    trips = client.get("/api/v1/passenger/trips", headers=hdr_pax).json()["items"]
    assert len(trips) == 1 and trips[0]["id"] == scan_eid and trips[0]["fare_charged"] == 7000
    detail = client.get(f"/api/v1/passenger/trips/{scan_eid}", headers=hdr_pax).json()
    assert detail["id"] == scan_eid and len(detail["fare_lines"]) >= 1
    wtx = client.get("/api/v1/passenger/wallet/transactions", headers=hdr_pax).json()["items"]
    assert any(t["type"] == "FARE" and t["amount"] == -7000 for t in wtx)


def test_db_append_only_and_report_permissions():
    with get_app_engine().begin() as conn:
        for tbl in ("pos_events", "wallet_transactions", "audit_logs"):
            with pytest.raises(Exception):
                with conn.begin_nested():
                    conn.execute(text(f"DELETE FROM {tbl} WHERE false"))

    with get_report_engine().connect() as conn:
        for tbl in ("sessions", "otp_challenges", "device_challenges"):
            with pytest.raises(Exception):
                conn.execute(text(f"SELECT 1 FROM {tbl} LIMIT 1"))
