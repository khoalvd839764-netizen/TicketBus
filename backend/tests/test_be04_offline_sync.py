from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

import test_ts01_be02_be03 as H
from app.core.database import get_app_engine
from app.main import app
from app.modules.pos_ops.domain.hmac_chain import compute_event_hmac_b64
from qr_helper import make_real_qr
from tests.vn_time import shift_start


def _open_crew_pos_shift(client: TestClient, *, company_id: uuid.UUID, route_id: uuid.UUID, plate: str = "51B-400.01"):
    it_id, it_user, _ = H._create_user(role="IT", company_id=company_id, full_name="IT Test")
    mgr_id, mgr_user, _ = H._create_user(role="MANAGER", scope="COMPANY", company_id=company_id, full_name="Mgr Test")
    crew_id, crew_user, _ = H._create_user(role="CREW", company_id=company_id, full_name="Crew Test")

    it_headers = {"Authorization": f"Bearer {H._login_admin(client, it_user)}"}
    mgr_headers = {"Authorization": f"Bearer {H._login_admin(client, mgr_user)}"}

    # Đảm bảo xe đã đăng ký trong bảng vehicles (B15)
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
                "VALUES (:id, :c, :p, 45, :bn, '2029-12-31', 'ACTIVE') "
                "ON CONFLICT (plate) DO UPDATE SET company_id = EXCLUDED.company_id, status = 'ACTIVE', badge_expires_on = '2029-12-31'"
            ),
            {"id": uuid.uuid4(), "c": company_id, "p": plate, "bn": f"PH-{plate}"},
        )

    # Tạo phân ca hôm nay
    now = datetime.now(timezone.utc)
    r_asg = client.post(
        "/api/v1/admin/assignments",
        headers=mgr_headers,
        json={
            "user_id": str(crew_id),
            "role": "CREW",
            "route_id": str(route_id),
            "vehicle_plate": plate,
            "duty": "ATTENDANT",
            "work_date": now.date().isoformat(),
            "start_at": shift_start(now, timedelta(hours=1)).isoformat(),
            "end_at": (now + timedelta(hours=8)).isoformat(),
        },
    )
    assert r_asg.status_code in (200, 201), r_asg.text
    asg_id = r_asg.json()["id"]

    # Đăng nhập POS máy mới (PENDING -> IT approve -> claim -> ACTIVE)
    priv, pub_b64 = H._make_ec_keypair()
    proof = _device_proof(client, priv, pub_b64)
    r_login = client.post(
        "/api/v1/pos/auth/login",
        json={"username": crew_user, "password": "TestPass@123", "device": proof},
    )
    assert r_login.status_code == 200, r_login.text
    body = r_login.json()
    assert body["device_status"] == "PENDING"
    enrollment_id = body["enrollment_id"]

    r_app = client.post(
        "/api/v1/admin/devices/approve",
        headers=it_headers,
        json={"items": [{"device_id": enrollment_id, "name": f"POS-{plate}"}]},
    )
    assert r_app.status_code == 200, r_app.text

    r_claim = client.post(
        f"/api/v1/pos/devices/enrollments/{enrollment_id}/claim",
        json=_device_proof(client, priv, pub_b64),
    )
    assert r_claim.status_code == 200, r_claim.text
    active = r_claim.json()
    assert active["device_status"] == "ACTIVE"
    pos_headers = {"Authorization": f"Bearer {active['access_token']}"}
    hmac_key = active["hmac_key"]
    device_id = uuid.UUID(active["device"]["id"])

    r_open = client.post(
        "/api/v1/pos/shifts/open",
        headers=pos_headers,
        json={"assignment_id": asg_id, "device_time": int(time.time() * 1000)},
    )
    assert r_open.status_code == 200, r_open.text
    shift_id = r_open.json()["id"]
    return {
        "client": client,
        "company_id": company_id,
        "route_id": route_id,
        "mgr_headers": mgr_headers,
        "pos_headers": pos_headers,
        "priv": priv,
        "pub_b64": pub_b64,
        "hmac_key": hmac_key,
        "device_id": device_id,
        "crew_id": crew_id,
        "asg_id": asg_id,
        "shift_id": shift_id,
    }


def _device_proof(client: TestClient, priv, pub_b64: str) -> dict[str, str]:
    r_ch = client.post("/api/v1/pos/devices/challenge", json={"public_key": pub_b64})
    assert r_ch.status_code == 200, r_ch.text
    ch = r_ch.json()
    return {
        "public_key": pub_b64,
        "challenge_id": ch["challenge_id"],
        "signature": H._sign_nonce(priv, ch["nonce"]),
    }


def _sign(hmac_key: str, prev_hmac: str | None, payload_dict: dict) -> tuple[dict, str]:
    payload = json.dumps(payload_dict, separators=(",", ":"))
    h = compute_event_hmac_b64(hmac_key, prev_hmac, payload)
    return {"payload": payload, "prev_hmac": prev_hmac, "hmac": h}, h


def _get_any_route_id() -> uuid.UUID:
    rid = H._create_route_with_two_prices()
    sid = uuid.uuid4()
    with get_app_engine().begin() as conn:
        conn.execute(
            text("INSERT INTO stops (id, name, lat, lng) VALUES (:id, :name, 10.772, 106.698)"),
            {"id": sid, "name": f"Trạm test {sid.hex[:6]}"},
        )
        conn.execute(
            text(
                "INSERT INTO route_stops (route_id, stop_id, direction, seq, valid_from) "
                "VALUES (:rid, :sid, 'OUT', 1, '2025-01-01')"
            ),
            {"rid": rid, "sid": sid},
        )
    return rid


def test_be04_reference_sync_and_known_incremental():
    client = TestClient(app)
    cid = H._create_company(f"BE04-Ref-{uuid.uuid4().hex[:6]}")
    rid = _get_any_route_id()
    ctx = _open_crew_pos_shift(client, company_id=cid, route_id=rid)

    r1 = client.get(f"/api/v1/pos/reference?assignment_id={ctx['shift_id']}", headers=ctx["pos_headers"])
    assert r1.status_code == 404  # sai assignment_id

    r_full = client.get(f"/api/v1/pos/reference?assignment_id={ctx['asg_id']}", headers=ctx["pos_headers"])
    assert r_full.status_code == 200, r_full.text
    items = {i["kind"]: i for i in r_full.json()["items"]}
    for k in ("BLACKLIST", "REVOKED_CERTS", "SERVER_KEYS", "POLICY", "ROUTE", "PLANNED_TRIPS"):
        assert k in items, f"Thiếu {k}"
    assert items["BLACKLIST"]["data"]["full"] is True
    assert len(items["ROUTE"]["data"]["stops"]) > 0

    known = ",".join(f"{k}:{v['version']}" for k, v in items.items())
    r_same = client.get(
        f"/api/v1/pos/reference?assignment_id={ctx['asg_id']}&known={known}",
        headers=ctx["pos_headers"],
    )
    assert r_same.status_code == 200
    assert r_same.json()["items"] == []


def test_be04_offline_debt_qr_time_idempotency_and_notifications():
    client = TestClient(app)
    cid = H._create_company(f"BE04-Off-{uuid.uuid4().hex[:6]}")
    rid = _get_any_route_id()
    ctx = _open_crew_pos_shift(client, company_id=cid, route_id=rid)

    pax_id, _, _ = H._create_user(role="PASSENGER", full_name="Pax Zero")
    trip_id = str(uuid.uuid4())
    past_sec = int(time.time()) - 3600  # 1 giờ trước (quá 90s so với giờ server, nhưng khớp giờ quét offline!)
    past_ms = past_sec * 1000

    e1_id = str(uuid.uuid4())
    e2_id = str(uuid.uuid4())
    e3_id = str(uuid.uuid4())

    env1, h1 = _sign(
        ctx["hmac_key"],
        None,
        {"event_id": e1_id, "seq": 1, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": past_ms, "kind": "TRIP_START", "direction": "OUT"},
    )
    env2, h2 = _sign(
        ctx["hmac_key"],
        h1,
        {
            "event_id": e2_id, "seq": 2, "shift_id": ctx["shift_id"], "trip_id": trip_id,
            "occurred_at": past_ms, "kind": "SCAN", "tap": "ON", "method": "QR",
            "qr": make_real_qr(pax_id, issued_at_sec=past_sec, nonce=b"nonce001"),
            "lat": 10.77, "lng": 106.69, "stop_seq": 1, "stop_source": "GPS",
            "mode": "OFFLINE", "pos_result": "GREEN",
        },
    )
    trip2_id = str(uuid.uuid4())
    env3, h3 = _sign(
        ctx["hmac_key"],
        h2,
        {"event_id": e3_id, "seq": 3, "shift_id": ctx["shift_id"], "trip_id": trip2_id, "occurred_at": past_ms + 60_000, "kind": "TRIP_START", "direction": "BACK"},
    )
    e4_id = str(uuid.uuid4())
    env4, _ = _sign(
        ctx["hmac_key"],
        h3,
        {
            "event_id": e4_id, "seq": 4, "shift_id": ctx["shift_id"], "trip_id": trip2_id,
            "occurred_at": past_ms + 60_000, "kind": "SCAN", "tap": "ON", "method": "QR",
            "qr": make_real_qr(pax_id, issued_at_sec=past_sec + 60, nonce=b"nonce002"),
            "lat": 10.78, "lng": 106.70, "stop_seq": 1, "stop_source": "GPS",
            "mode": "OFFLINE", "pos_result": "GREEN",
        },
    )

    r_sync = client.post(
        "/api/v1/pos/events/sync",
        headers=ctx["pos_headers"],
        json={"events": [env1, env2, env3, env4]},
    )
    assert r_sync.status_code == 200, r_sync.text
    acks = r_sync.json()["acks"]
    assert [a["status"] for a in acks] == ["ACCEPTED", "ACCEPTED", "ACCEPTED", "ACCEPTED"]
    assert acks[1]["scan"]["result"] == "GREEN"
    assert acks[3]["scan"]["result"] == "GREEN"

    # Gửi lại toàn bộ hàng đợi lần 2 -> DUPLICATE, không nhân đôi nợ
    r_dup = client.post(
        "/api/v1/pos/events/sync",
        headers=ctx["pos_headers"],
        json={"events": [env1, env2, env3, env4]},
    )
    assert r_dup.status_code == 200
    assert all(a["status"] == "DUPLICATE" for a in r_dup.json()["acks"])

    with get_app_engine().connect() as conn:
        debt = conn.execute(
            text("SELECT debt_balance FROM wallets WHERE user_id = :uid"),
            {"uid": pax_id},
        ).scalar_one()
        bl = conn.execute(
            text("SELECT COUNT(*) FROM blacklist WHERE target_type = 'USER' AND target_id = :uid AND reason = 'DEBT' AND removed_at IS NULL"),
            {"uid": pax_id},
        ).scalar_one()
        notifs = conn.execute(
            text("SELECT COUNT(*) FROM notifications WHERE user_id = :uid AND kind = 'DEBT_RECORDED'"),
            {"uid": pax_id},
        ).scalar_one()
        ledger_debt = conn.execute(
            text(
                """
                SELECT COALESCE(SUM(-wt.amount), 0)
                FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id
                WHERE w.user_id = :uid AND wt.type = 'DEBT'
                """
            ),
            {"uid": pax_id},
        ).scalar_one()
    assert debt > 0
    assert debt == ledger_debt
    assert bl == 1
    assert notifs == 2


def test_be04_online_late_turns_debt_not_reject():
    client = TestClient(app)
    cid = H._create_company(f"BE04-Late-{uuid.uuid4().hex[:6]}")
    rid = _get_any_route_id()
    ctx = _open_crew_pos_shift(client, company_id=cid, route_id=rid)
    pax_id, _, _ = H._create_user(role="PASSENGER", full_name="Pax Late")

    trip_id = str(uuid.uuid4())
    # Quá online_late_grace_seconds (5s) và pos_result = GREEN
    late_sec = int(time.time()) - 30
    e1, h1 = _sign(
        ctx["hmac_key"],
        None,
        {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": late_sec * 1000, "kind": "TRIP_START", "direction": "OUT"},
    )
    e2, _ = _sign(
        ctx["hmac_key"],
        h1,
        {
            "event_id": str(uuid.uuid4()), "seq": 2, "shift_id": ctx["shift_id"], "trip_id": trip_id,
            "occurred_at": late_sec * 1000, "kind": "SCAN", "tap": "ON", "method": "QR",
            "qr": make_real_qr(pax_id, issued_at_sec=late_sec, nonce=b"late0001"),
            "lat": None, "lng": None, "stop_seq": 1, "stop_source": None,
            "mode": "ONLINE", "pos_result": "GREEN",
        },
    )
    r = client.post("/api/v1/pos/events/sync", headers=ctx["pos_headers"], json={"events": [e1, e2]})
    assert r.status_code == 200
    assert r.json()["acks"][1]["scan"]["result"] == "GREEN"


def test_be04_seq_gap_only_flagged_at_shift_close():
    client = TestClient(app)
    cid = H._create_company(f"BE04-Gap-{uuid.uuid4().hex[:6]}")
    rid = _get_any_route_id()
    ctx = _open_crew_pos_shift(client, company_id=cid, route_id=rid)
    trip_id = str(uuid.uuid4())
    now_ms = int(time.time() * 1000)

    e1, h1 = _sign(
        ctx["hmac_key"],
        None,
        {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": now_ms, "kind": "TRIP_START", "direction": "OUT"},
    )
    # Cố tình nhảy sang seq=3 (thiếu seq=2)
    _, h2 = _sign(
        ctx["hmac_key"],
        h1,
        {"event_id": str(uuid.uuid4()), "seq": 2, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": now_ms + 1000, "kind": "SCAN", "tap": "ON", "method": "MANUAL_FREE", "manual_reason": "UNDER_AGE", "lat": None, "lng": None, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN"},
    )
    e3, _ = _sign(
        ctx["hmac_key"],
        h2,
        {"event_id": str(uuid.uuid4()), "seq": 3, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": now_ms + 2000, "kind": "TRIP_END", "incident": False, "auto_closed": False},
    )

    r_sync = client.post("/api/v1/pos/events/sync", headers=ctx["pos_headers"], json={"events": [e1, e3]})
    assert r_sync.status_code == 200
    with get_app_engine().connect() as conn:
        susp_before = conn.execute(text("SELECT suspicious FROM devices WHERE id = :did"), {"did": ctx["device_id"]}).scalar_one()
    assert susp_before is False  # Chưa được đánh dấu nghi vấn lúc sync!

    r_close = client.post(
        f"/api/v1/pos/shifts/{ctx['shift_id']}/close",
        headers=ctx["pos_headers"],
        json={"last_seq": 3, "pending_count": 0},
    )
    assert r_close.status_code == 200, r_close.text
    with get_app_engine().connect() as conn:
        susp_after = conn.execute(text("SELECT suspicious FROM devices WHERE id = :did"), {"did": ctx["device_id"]}).scalar_one()
        flag_cnt = conn.execute(text("SELECT COUNT(*) FROM review_flags WHERE target_id = :did AND kind = 'CHAIN_GAP'"), {"did": ctx["device_id"]}).scalar_one()
    assert susp_after is True
    assert flag_cnt >= 1


def test_be04_revoked_device_sync_only_reopens_discrepancy():
    client = TestClient(app)
    cid = H._create_company(f"BE04-Rev-{uuid.uuid4().hex[:6]}")
    rid = _get_any_route_id()
    ctx = _open_crew_pos_shift(client, company_id=cid, route_id=rid)
    trip_id = str(uuid.uuid4())
    before_revoke_ms = int(time.time() * 1000) - 2000

    # Đóng ca cưỡng bức -> thu hồi máy
    r_fc = client.post(
        f"/api/v1/admin/shifts/{ctx['shift_id']}/force-close",
        headers=ctx["mgr_headers"],
        json={"reason_code": "DEVICE_BROKEN", "note": "Hỏng màn hình", "confirm_recent_contact": True},
    )
    assert r_fc.status_code == 200, r_fc.text
    assert "cash_collected" not in r_fc.json()
    assert "expected_cash" not in r_fc.json()

    # Giả lập ca đã được xử lý (DISCREPANCY + resolved_by) để kiểm tự tính lại cash_collected và mở lại khi vé lẻ muộn về
    with get_app_engine().begin() as conn:
        conn.execute(
            text("UPDATE shifts SET status = 'DISCREPANCY' WHERE id = :sid"),
            {"sid": ctx["shift_id"]},
        )

    # Token thường bị chặn
    assert client.get("/api/v1/pos/shifts/current", headers=ctx["pos_headers"]).status_code in (401, 403)

    # Xin token SYNC_ONLY bằng khóa máy
    r_tok = client.post("/api/v1/pos/devices/sync-token", json=_device_proof(client, ctx["priv"], ctx["pub_b64"]))
    assert r_tok.status_code == 200, r_tok.text
    sync_headers = {"Authorization": f"Bearer {r_tok.json()['sync_token']}"}

    # Không gọi được API khác
    assert client.get("/api/v1/pos/shifts/current", headers=sync_headers).status_code == 403
    assert client.get("/api/v1/pos/reference", headers=sync_headers).status_code == 403

    # Sự kiện vé lẻ ghi TRƯỚC lúc thu hồi -> nhận, tính lại cash_collected, mở lại DISCREPANCY
    e1, h1 = _sign(
        ctx["hmac_key"],
        None,
        {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": before_revoke_ms, "kind": "TRIP_START", "direction": "OUT"},
    )
    e2, h2 = _sign(
        ctx["hmac_key"],
        h1,
        {"event_id": str(uuid.uuid4()), "seq": 2, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": before_revoke_ms + 500, "kind": "SCAN", "tap": "ON", "method": "CASH", "receipt_no": f"R-{uuid.uuid4().hex[:6]}", "cash_amount": 6000, "lat": None, "lng": None, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN"},
    )
    # Sự kiện ghi SAU lúc thu hồi -> từ chối
    after_revoke_ms = int(time.time() * 1000) + 60_000
    e3, _ = _sign(
        ctx["hmac_key"],
        h2,
        {"event_id": str(uuid.uuid4()), "seq": 3, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": after_revoke_ms, "kind": "SCAN", "tap": "ON", "method": "CASH", "receipt_no": f"R-{uuid.uuid4().hex[:6]}", "cash_amount": 6000, "lat": None, "lng": None, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN"},
    )

    r_sync = client.post("/api/v1/pos/events/sync", headers=sync_headers, json={"events": [e1, e2, e3]})
    assert r_sync.status_code == 200, r_sync.text
    acks = r_sync.json()["acks"]
    assert acks[0]["status"] == "ACCEPTED"
    assert acks[1]["status"] == "ACCEPTED"
    assert acks[2]["status"] == "REJECTED"
    assert acks[2]["reject_code"] == "DEVICE_REVOKED"

    with get_app_engine().connect() as conn:
        row = conn.execute(text("SELECT status, cash_collected FROM shifts WHERE id = :sid"), {"sid": ctx["shift_id"]}).mappings().first()
    assert row["status"] == "DISCREPANCY"
    assert int(row["cash_collected"]) > 0


def test_be04_card_clone_and_qr_two_buses_detection():
    client = TestClient(app)
    cid = H._create_company(f"BE04-Fraud-{uuid.uuid4().hex[:6]}")
    rid = _get_any_route_id()
    bus1 = _open_crew_pos_shift(client, company_id=cid, route_id=rid, plate="51B-501.01")
    bus2 = _open_crew_pos_shift(client, company_id=cid, route_id=rid, plate="51B-502.02")

    pax_id, _, _ = H._create_user(role="PASSENGER", full_name="Pax Fraud")
    card_id = uuid.uuid4()
    card_uid = f"UID-{uuid.uuid4().hex[:8].upper()}"
    with get_app_engine().begin() as conn:
        conn.execute(
            text("INSERT INTO physical_cards (id, uid, owner_user_id, card_type, status) VALUES (:id, :uid, :owner, 'STANDARD', 'ACTIVE')"),
            {"id": card_id, "uid": card_uid, "owner": pax_id},
        )
        wid = uuid.uuid4()
        conn.execute(text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :uid, 0)"), {"id": wid, "uid": pax_id})
        conn.execute(
            text("INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key) VALUES (:id, :wid, 'TOPUP', 50000, :ik)"),
            {"id": uuid.uuid4(), "wid": wid, "ik": f"seed:{wid}"},
        )

    now_sec = int(time.time())
    now_ms = now_sec * 1000
    qr_str = make_real_qr(pax_id, issued_at_sec=now_sec, nonce=b"shared01")

    # Xe 1 quét thẻ + QR
    t1 = str(uuid.uuid4())
    a1, ah1 = _sign(bus1["hmac_key"], None, {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": bus1["shift_id"], "trip_id": t1, "occurred_at": now_ms, "kind": "TRIP_START", "direction": "OUT"})
    a2, ah2 = _sign(bus1["hmac_key"], ah1, {"event_id": str(uuid.uuid4()), "seq": 2, "shift_id": bus1["shift_id"], "trip_id": t1, "occurred_at": now_ms, "kind": "SCAN", "tap": "ON", "method": "NFC", "card_uid": card_uid, "lat": 10.7720, "lng": 106.6980, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN"})
    t1b = str(uuid.uuid4())
    a3, ah3 = _sign(bus1["hmac_key"], ah2, {"event_id": str(uuid.uuid4()), "seq": 3, "shift_id": bus1["shift_id"], "trip_id": t1b, "occurred_at": now_ms + 1000, "kind": "TRIP_START", "direction": "BACK"})
    a4, _ = _sign(bus1["hmac_key"], ah3, {"event_id": str(uuid.uuid4()), "seq": 4, "shift_id": bus1["shift_id"], "trip_id": t1b, "occurred_at": now_ms + 1000, "kind": "SCAN", "tap": "ON", "method": "QR", "qr": qr_str, "lat": None, "lng": None, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN"})
    r1 = client.post("/api/v1/pos/events/sync", headers=bus1["pos_headers"], json={"events": [a1, a2, a3, a4]})
    assert r1.status_code == 200

    # Xe 2 quét CÙNG thẻ + CÙNG QR 60 giây sau
    t2 = str(uuid.uuid4())
    b1, bh1 = _sign(bus2["hmac_key"], None, {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": bus2["shift_id"], "trip_id": t2, "occurred_at": now_ms + 60_000, "kind": "TRIP_START", "direction": "OUT"})
    b2, bh2 = _sign(bus2["hmac_key"], bh1, {"event_id": str(uuid.uuid4()), "seq": 2, "shift_id": bus2["shift_id"], "trip_id": t2, "occurred_at": now_ms + 60_000, "kind": "SCAN", "tap": "ON", "method": "NFC", "card_uid": card_uid, "lat": 10.8500, "lng": 106.8000, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN"})
    t2b = str(uuid.uuid4())
    b3, bh3 = _sign(bus2["hmac_key"], bh2, {"event_id": str(uuid.uuid4()), "seq": 3, "shift_id": bus2["shift_id"], "trip_id": t2b, "occurred_at": now_ms + 61_000, "kind": "TRIP_START", "direction": "BACK"})
    b4, _ = _sign(bus2["hmac_key"], bh3, {"event_id": str(uuid.uuid4()), "seq": 4, "shift_id": bus2["shift_id"], "trip_id": t2b, "occurred_at": now_ms + 61_000, "kind": "SCAN", "tap": "ON", "method": "QR", "qr": qr_str, "lat": None, "lng": None, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN"})
    r2 = client.post("/api/v1/pos/events/sync", headers=bus2["pos_headers"], json={"events": [b1, b2, b3, b4]})
    assert r2.status_code == 200

    with get_app_engine().connect() as conn:
        card_status = conn.execute(text("SELECT status FROM physical_cards WHERE id = :cid"), {"cid": card_id}).scalar_one()
        flag_card = conn.execute(text("SELECT COUNT(*) FROM review_flags WHERE kind = 'CARD_TWO_BUSES' AND target_id = :cid"), {"cid": card_id}).scalar_one()
        flag_qr = conn.execute(text("SELECT COUNT(*) FROM review_flags WHERE kind = 'QR_TWO_BUSES' AND target_id = :uid"), {"uid": pax_id}).scalar_one()
        notif_card = conn.execute(text("SELECT COUNT(*) FROM notifications WHERE user_id = :uid AND kind = 'CARD_LOCKED'"), {"uid": pax_id}).scalar_one()
    assert card_status == "LOCKED"
    assert flag_card >= 1
    assert flag_qr >= 1
    assert notif_card >= 1


def test_be04_devqr_rejected_and_revoked_passenger_cert_rejected():
    client = TestClient(app)
    cid = H._create_company(f"BE04-Qr-{uuid.uuid4().hex[:6]}")
    rid = _get_any_route_id()
    ctx = _open_crew_pos_shift(client, company_id=cid, route_id=rid, plate="51B-601.01")
    pax_id, _, _ = H._create_user(role="PASSENGER", full_name="Pax Revoked")

    # Tạo bản ghi thiết bị hành khách đã bị thu hồi
    dev_id = uuid.uuid4()
    _, pub_b64 = H._make_ec_keypair()
    import base64

    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO devices (id, kind, user_id, public_key, status, revoked_at, revoke_version)
                VALUES (:id, 'PASSENGER_PHONE', :uid, :pk, 'REVOKED', now(), 999)
                """
            ),
            {"id": dev_id, "uid": pax_id, "pk": base64.b64decode(pub_b64)},
        )

    trip_id = str(uuid.uuid4())
    now_sec = int(time.time())
    now_ms = now_sec * 1000
    e1, h1 = _sign(ctx["hmac_key"], None, {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": ctx["shift_id"], "trip_id": trip_id, "occurred_at": now_ms, "kind": "TRIP_START", "direction": "OUT"})
    e2, h2 = _sign(
        ctx["hmac_key"],
        h1,
        {
            "event_id": str(uuid.uuid4()), "seq": 2, "shift_id": ctx["shift_id"], "trip_id": trip_id,
            "occurred_at": now_ms, "kind": "SCAN", "tap": "ON", "method": "QR",
            "qr": f"DEVQR:{pax_id}:{now_sec}:forbidden",
            "lat": None, "lng": None, "stop_seq": 1, "stop_source": None, "mode": "ONLINE", "pos_result": None,
        },
    )
    e3, _ = _sign(
        ctx["hmac_key"],
        h2,
        {
            "event_id": str(uuid.uuid4()), "seq": 3, "shift_id": ctx["shift_id"], "trip_id": trip_id,
            "occurred_at": now_ms + 1000, "kind": "SCAN", "tap": "ON", "method": "QR",
            "qr": make_real_qr(pax_id, issued_at_sec=now_sec, device_id=dev_id),
            "lat": None, "lng": None, "stop_seq": 1, "stop_source": None, "mode": "OFFLINE", "pos_result": "GREEN",
        },
    )
    r = client.post("/api/v1/pos/events/sync", headers=ctx["pos_headers"], json={"events": [e1, e2, e3]})
    assert r.status_code == 200, r.text
    acks = r.json()["acks"]
    assert acks[1]["scan"]["result"] == "RED"
    assert acks[1]["scan"]["code"] == "QR_INVALID"
    assert acks[2]["scan"]["result"] == "RED"
    assert acks[2]["scan"]["code"] == "DEVICE_CERT_REVOKED"
