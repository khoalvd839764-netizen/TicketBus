"""Kiểm thử nhóm [B]: BUG-025 (IP & login sai), BUG-027 (SUSPENDED), BUG-028 (blacklist & lệch giờ),
BUG-029 (đổi xe đầu đọc), BUG-031 (lịch sử vòng đời thiết bị)."""
from __future__ import annotations

import base64
import json
import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text
from starlette.requests import Request

from app.core.client_ip import extract_client_ip
from app.core.crypto import encrypt_secret_key, generate_hmac_key_b64
from app.modules.pos_ops.domain.hmac_chain import compute_event_hmac_b64 as compute_event_hmac
from app.core.database import get_app_engine
from app.core.security import create_access_token, hash_password
from app.main import create_app
from tests.device_auth_helpers import (
    exit_reader_signed_auth,
    generate_device_keypair,
    sign_nonce,
)


def pos_signed_login(c: TestClient, username: str, password: str, priv, pub_b64: str):
    ch = c.post("/api/v1/pos/devices/challenge", json={"public_key": pub_b64})
    assert ch.status_code == 200, ch.text
    ch_data = ch.json()
    sig = sign_nonce(priv, ch_data["nonce"])
    return c.post(
        "/api/v1/pos/auth/login",
        json={
            "username": username,
            "password": password,
            "device": {
                "public_key": pub_b64,
                "challenge_id": ch_data["challenge_id"],
                "signature": sig,
            },
        },
    )

app = create_app()
client = TestClient(app)


def _make_request(peer_host: str | None, headers: dict[str, str]) -> Request:
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/v1/staff/auth/login",
        "headers": [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in headers.items()],
        "client": (peer_host, 12345) if peer_host else None,
    }
    return Request(scope)


def _seed_env():
    engine = get_app_engine()
    suffix = uuid.uuid4().hex[:6]
    pw = "Test@123456"
    pw_hash = hash_password(pw)
    cid = uuid.uuid4()
    other_cid = uuid.uuid4()
    it_id = uuid.uuid4()
    other_it_id = uuid.uuid4()
    mgr_id = uuid.uuid4()
    crew_id = uuid.uuid4()
    admin_id = uuid.uuid4()
    route_id = uuid.uuid4()
    fg_id = uuid.uuid4()
    plate1 = f"51B-{uuid.uuid4().int % 900 + 100}.{uuid.uuid4().int % 90 + 10}"
    plate2 = f"51B-{uuid.uuid4().int % 900 + 100}.{uuid.uuid4().int % 90 + 10}"
    pos_priv, pos_der, pos_pub = generate_device_keypair()
    er_priv, er_der, er_pub = generate_device_keypair()
    er2_priv, er2_der, er2_pub = generate_device_keypair()
    pos_id = uuid.uuid4()
    er_id = uuid.uuid4()
    er2_id = uuid.uuid4()
    hmac_b64 = generate_hmac_key_b64()
    hmac_enc = encrypt_secret_key(hmac_b64)
    now = datetime.now(timezone.utc)

    def _phone():
        return f"09{uuid.uuid4().int % 100_000_000:08d}"

    with engine.begin() as conn:
        for comp_id, name, code in [
            (cid, f"Đơn vị B-{suffix}", f"039{uuid.uuid4().int % 10_000_000:07d}"),
            (other_cid, f"Đơn vị Khác-{suffix}", f"038{uuid.uuid4().int % 10_000_000:07d}"),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO transport_companies (
                        id, name, business_code, address, legal_representative,
                        license_no, license_issued_at, license_issuer, license_document_url, status
                    ) VALUES (
                        :id, :n, :bc, 'TP.HCM', 'Đại diện', :ln, '2025-01-01', 'Sở GTVT', 'lic.pdf', 'ACTIVE'
                    )
                    """
                ),
                {"id": comp_id, "n": name, "bc": code, "ln": f"GP-{uuid.uuid4().hex[:8]}"},
            )
        for uid, uname, fname, comp_id, role, scope in [
            (it_id, f"it_{suffix}", "IT Một", cid, "IT", None),
            (other_it_id, f"it2_{suffix}", "IT Khác", other_cid, "IT", None),
            (mgr_id, f"mgr_{suffix}", "Quản lý Một", cid, "MANAGER", "COMPANY"),
            (crew_id, f"crew_{suffix}", "Tiếp viên Một", cid, "CREW", None),
            (admin_id, f"adm_{suffix}", "Admin Một", None, "ADMIN", None),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO users (id, username, full_name, phone, password_hash, status, company_id)
                    VALUES (:id, :u, :fn, :p, :ph, 'ACTIVE', :cid)
                    """
                ),
                {"id": uid, "u": uname, "fn": fname, "p": _phone(), "ph": pw_hash, "cid": comp_id},
            )
            conn.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :r, :s)"),
                {"uid": uid, "r": role, "s": scope},
            )
        conn.execute(
            text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"),
            {"id": fg_id, "n": f"FG-{suffix}"},
        )
        conn.execute(
            text(
                "INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from) "
                "VALUES (:id, :fg, 7000, '2025-01-01')"
            ),
            {"id": uuid.uuid4(), "fg": fg_id},
        )
        conn.execute(
            text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:id, 'TP.HCM', :ref, :n, :cid)"),
            {"id": route_id, "ref": f"B{suffix[:3]}", "n": f"Tuyến B-{suffix}", "cid": cid},
        )
        conn.execute(
            text(
                "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) "
                "VALUES (:id, :rid, :fg, 'FLAT', '2025-01-01')"
            ),
            {"id": uuid.uuid4(), "rid": route_id, "fg": fg_id},
        )
        for plate in (plate1, plate2):
            conn.execute(
                text(
                    "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
                    "VALUES (:id, :cid, :p, 40, :b, '2029-12-31', 'ACTIVE')"
                ),
                {"id": uuid.uuid4(), "cid": cid, "p": plate, "b": f"PH-{uuid.uuid4().hex[:6]}"},
            )
        for did, kind, name, pk, plate in [
            (pos_id, "POS", f"POS-{suffix}", pos_der, None),
            (er_id, "EXIT_READER", f"CUA1-{suffix}", er_der, plate1),
            (er2_id, "EXIT_READER", f"CUA2-{suffix}", er2_der, None),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO devices (
                        id, kind, name, status, company_id, public_key,
                        hmac_key_enc, cert_expires_at, vehicle_plate, enrolled_at
                    ) VALUES (
                        :id, :k, :n, 'ACTIVE', :cid, :pk,
                        :hm, :exp, :vp, :ea
                    )
                    """
                ),
                {
                    "id": did,
                    "k": kind,
                    "n": name,
                    "cid": cid,
                    "pk": pk,
                    "hm": hmac_enc,
                    "exp": now + timedelta(days=365),
                    "vp": plate,
                    "ea": now - timedelta(hours=1),
                },
            )
    return {
        "suffix": suffix,
        "pw": pw,
        "cid": cid,
        "other_cid": other_cid,
        "it_id": it_id,
        "other_it_id": other_it_id,
        "mgr_id": mgr_id,
        "crew_id": crew_id,
        "admin_id": admin_id,
        "crew_user": f"crew_{suffix}",
        "admin_user": f"adm_{suffix}",
        "route_id": route_id,
        "plate1": plate1,
        "plate2": plate2,
        "pos_id": pos_id,
        "pos_priv": pos_priv,
        "pos_pub": pos_pub,
        "er_id": er_id,
        "er_priv": er_priv,
        "er_pub": er_pub,
        "er2_id": er2_id,
        "er2_priv": er2_priv,
        "er2_pub": er2_pub,
        "hmac_b64": hmac_b64,
    }


def _bearer(uid: uuid.UUID, client_kind: str = "admin", device_id: uuid.UUID | None = None) -> dict[str, str]:
    sid = uuid.uuid4()
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO sessions (id, user_id, device_id, client, device_label, refresh_hash, expires_at)
                VALUES (:sid, :uid, :did, :cl, 'Test', :rh, now() + interval '8 hours')
                """
            ),
            {"sid": sid, "uid": uid, "did": device_id, "cl": client_kind, "rh": uuid.uuid4().bytes},
        )
    tok = create_access_token(session_id=sid, user_id=uid, client=client_kind)
    return {"Authorization": f"Bearer {tok}"}


def test_extract_client_ip_ignores_spoofed_headers():
    # Kết nối trực tiếp từ IP công khai không tin cậy: bỏ qua header giả
    req_direct = _make_request("203.0.113.10", {"X-Real-IP": "8.8.8.8", "X-Forwarded-For": "9.9.9.9"})
    assert extract_client_ip(req_direct, trusted_cidrs="172.16.0.0/12") == "203.0.113.10"

    # Peer không phải IP (vd testclient): trả None, không tin header
    req_tc = _make_request("testclient", {"X-Real-IP": "8.8.8.8", "X-Forwarded-For": "9.9.9.9"})
    assert extract_client_ip(req_tc, trusted_cidrs="172.16.0.0/12") is None

    # Đi qua nginx (172.18.0.2): nginx ghi đè X-Real-IP = IP thật, bỏ qua X-Forwarded-For giả ở đầu
    req_nginx = _make_request(
        "172.18.0.2",
        {"X-Real-IP": "203.0.113.5", "X-Forwarded-For": "9.9.9.9, 203.0.113.5"},
    )
    assert extract_client_ip(req_nginx, trusted_cidrs="172.16.0.0/12") == "203.0.113.5"

    # Chuỗi Caddy (172.18.0.5) -> nginx (172.18.0.2): duyệt XFF phải->trái, bỏ qua hop tin cậy
    req_chain = _make_request(
        "172.18.0.2",
        {"X-Real-IP": "172.18.0.5", "X-Forwarded-For": "9.9.9.9, 198.51.100.7, 172.18.0.5"},
    )
    assert extract_client_ip(req_chain, trusted_cidrs="172.16.0.0/12") == "198.51.100.7"

    # Không cấu hình trusted proxy: không tin header kể cả từ loopback
    req_none = _make_request("127.0.0.1", {"X-Real-IP": "203.0.113.5"})
    assert extract_client_ip(req_none, trusted_cidrs="") == "127.0.0.1"


def test_bug025_login_history_records_ip_and_failures_without_secrets():
    env = _seed_env()
    it_hdr = _bearer(env["it_id"])
    other_it_hdr = _bearer(env["other_it_id"])

    # Schema: không có cột mật khẩu hay tên đăng nhập trong login_attempts
    with get_app_engine().connect() as conn:
        cols = {
            r[0]
            for r in conn.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'login_attempts'"
                )
            ).all()
        }
    assert cols and "password" not in cols and "username" not in cols and "user_id" in cols

    # Tên đăng nhập không khớp bất kỳ tài khoản nào -> không ghi vào login_attempts
    with get_app_engine().connect() as conn:
        before_cnt = conn.execute(text("SELECT count(*) FROM login_attempts")).scalar_one()
    bad_user = client.post(
        "/api/v1/staff/auth/login",
        json={"username": f"nobody_{env['suffix']}", "password": "secret-password-123"},
    )
    assert bad_user.status_code == 401
    with get_app_engine().connect() as conn:
        after_cnt = conn.execute(text("SELECT count(*) FROM login_attempts")).scalar_one()
    assert after_cnt == before_cnt

    # Sai mật khẩu với tài khoản có thật -> ghi WRONG_PASSWORD
    bad_pw = client.post(
        "/api/v1/staff/auth/login",
        json={"username": env["crew_user"], "password": "wrong-password-xyz", "device_label": "Android Test"},
    )
    assert bad_pw.status_code == 401

    # Chèn trực tiếp session & attempt có IP để kiểm format trả về từ API
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO sessions (id, user_id, client, device_label, refresh_hash, expires_at, ip_address)
                VALUES (:id, :u, 'staff', 'Phone IP', :rh, now() + interval '1 hour', '203.0.113.42'::inet)
                """
            ),
            {"id": uuid.uuid4(), "u": env["crew_id"], "rh": uuid.uuid4().bytes},
        )
        conn.execute(
            text(
                """
                INSERT INTO login_attempts (id, user_id, client, reason, ip_address, device_label)
                VALUES (:id, :u, 'staff', 'WRONG_PASSWORD', '198.51.100.9'::inet, 'Phone Fail')
                """
            ),
            {"id": uuid.uuid4(), "u": env["crew_id"]},
        )

    # Đơn vị khác -> 404
    assert client.get(f"/api/v1/admin/users/{env['crew_id']}/login-history", headers=other_it_hdr).status_code == 404

    res = client.get(f"/api/v1/admin/users/{env['crew_id']}/login-history", headers=it_hdr)
    assert res.status_code == 200, res.text
    items = res.json()["items"]
    assert any(i["success"] is True and i["ip_address"] == "203.0.113.42" for i in items)
    assert any(
        i["success"] is False
        and i["failure_reason"] == "WRONG_PASSWORD"
        and i["ip_address"] == "198.51.100.9"
        for i in items
    )
    assert any(i["success"] is False and i["device_label"] == "Android Test" for i in items)

    # Admin sai OTP -> ghi WRONG_OTP trong login_attempts
    step1 = client.post(
        "/api/v1/admin/auth/login",
        json={"username": env["admin_user"], "password": env["pw"]},
    )
    assert step1.status_code == 200 and step1.json()["otp_required"] is True
    step2 = client.post(
        "/api/v1/admin/auth/login",
        json={
            "username": env["admin_user"],
            "password": env["pw"],
            "challenge_id": step1.json()["challenge_id"],
            "otp_code": "000000",
        },
    )
    assert step2.status_code == 400
    with get_app_engine().connect() as conn:
        otp_fail = conn.execute(
            text(
                "SELECT reason FROM login_attempts WHERE user_id = :u AND reason = 'WRONG_OTP'"
            ),
            {"u": env["admin_id"]},
        ).all()
    assert len(otp_fail) >= 1


def test_bug027_suspend_unsuspend_and_offline_sync_before_lock():
    env = _seed_env()
    it_hdr = _bearer(env["it_id"])
    other_it_hdr = _bearer(env["other_it_id"])
    mgr_hdr = _bearer(env["mgr_id"])

    # Tạo phiên POS đang mở và ca đã bị đóng cưỡng bức (giống kịch bản mất mạng trước khi khóa)
    pos_hdr = _bearer(env["crew_id"], "pos", device_id=env["pos_id"])
    sa_id = uuid.uuid4()
    shift_id = uuid.uuid4()
    trip_id = uuid.uuid4()
    before_lock = datetime.now(timezone.utc) - timedelta(minutes=10)
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, user_id, role, company_id, route_id, vehicle_plate,
                    work_date, start_at, end_at, status
                ) VALUES (
                    :id, :u, 'CREW', :cid, :rid, :plate,
                    CURRENT_DATE, now() - interval '1 hour', now() + interval '4 hours', 'OPEN'
                )
                """
            ),
            {"id": sa_id, "u": env["crew_id"], "cid": env["cid"], "rid": env["route_id"], "plate": env["plate1"]},
        )
        conn.execute(
            text(
                """
                INSERT INTO shifts (
                    id, user_id, device_id, route_id, vehicle_plate, role, company_id,
                    opened_at, closed_at, force_closed_by, force_close_reason,
                    clock_offset_ms, shift_assignment_id, slip_code, status
                ) VALUES (
                    :id, :u, :did, :rid, :plate, 'CREW', :cid,
                    :opened, now() - interval '5 minutes', :mgr, 'DEVICE_LOST',
                    0, :sa, :slip, 'CLOSED'
                )
                """
            ),
            {
                "id": shift_id,
                "u": env["crew_id"],
                "did": env["pos_id"],
                "rid": env["route_id"],
                "plate": env["plate1"],
                "cid": env["cid"],
                "opened": before_lock - timedelta(minutes=5),
                "mgr": env["mgr_id"],
                "sa": sa_id,
                "slip": f"CA-{env['suffix'].upper()}",
            },
        )

    # Phân quyền & bắt buộc lý do
    assert client.post(
        f"/api/v1/admin/devices/{env['pos_id']}/suspend", json={"reason": "test"}, headers=mgr_hdr
    ).status_code == 403
    assert client.post(
        f"/api/v1/admin/devices/{env['pos_id']}/suspend", json={"reason": "test"}, headers=other_it_hdr
    ).status_code == 404
    assert client.post(
        f"/api/v1/admin/devices/{env['pos_id']}/suspend", json={"reason": "   "}, headers=it_hdr
    ).status_code == 400

    # IT tạm khóa thiết bị -> thu hồi phiên, đặt SUSPENDED + suspended_at
    sus = client.post(
        f"/api/v1/admin/devices/{env['pos_id']}/suspend",
        json={"reason": "Nghi dùng sai máy"},
        headers=it_hdr,
    )
    assert sus.status_code == 200, sus.text
    assert sus.json()["status"] == "SUSPENDED"
    assert sus.json()["suspended_at"] is not None

    # Phiên POS cũ bị thu hồi ngay
    assert client.get("/api/v1/pos/shifts/current", headers=pos_hdr).status_code == 401

    # Chặn đăng nhập mới bằng máy đang tạm khóa
    relogin = pos_signed_login(client, env["crew_user"], env["pw"], env["pos_priv"], env["pos_pub"])
    assert relogin.status_code == 403 and relogin.json()["code"] == "DEVICE_SUSPENDED"

    # Vẫn xin được SYNC_ONLY token để gửi nốt hàng đợi
    ch = client.post("/api/v1/pos/devices/challenge", json={"public_key": env["pos_pub"]}).json()
    sig = sign_nonce(env["pos_priv"], ch["nonce"])
    tok_res = client.post(
        "/api/v1/pos/devices/sync-token",
        json={"public_key": env["pos_pub"], "challenge_id": ch["challenge_id"], "signature": sig},
    )
    assert tok_res.status_code == 200, tok_res.text
    sync_data = tok_res.json()
    assert sync_data["device_status"] == "SUSPENDED"
    assert sync_data["revoked_at"] is not None
    sync_hdr = {"Authorization": f"Bearer {sync_data['sync_token']}"}

    # Lượt ghi TRƯỚC lúc khóa -> ACCEPTED; lượt ghi SAU lúc khóa -> REJECTED DEVICE_SUSPENDED
    after_lock = datetime.now(timezone.utc) + timedelta(minutes=2)
    p1 = json.dumps({
        "event_id": str(uuid.uuid4()),
        "seq": 1,
        "shift_id": str(shift_id),
        "trip_id": str(trip_id),
        "occurred_at": int(before_lock.timestamp() * 1000),
        "kind": "TRIP_START",
        "direction": "OUT",
    })
    h1 = compute_event_hmac(env["hmac_b64"], None, p1)
    p2 = json.dumps({
        "event_id": str(uuid.uuid4()),
        "seq": 2,
        "shift_id": str(shift_id),
        "trip_id": str(trip_id),
        "occurred_at": int(after_lock.timestamp() * 1000),
        "kind": "SCAN",
        "tap": "ON",
        "method": "CASH",
        "receipt_no": f"R-{env['suffix']}",
        "mode": "OFFLINE",
    })
    h2 = compute_event_hmac(env["hmac_b64"], h1, p2)

    sync_res = client.post(
        "/api/v1/pos/events/sync",
        headers=sync_hdr,
        json={"events": [
            {"payload": p1, "prev_hmac": None, "hmac": h1},
            {"payload": p2, "prev_hmac": h1, "hmac": h2},
        ]},
    )
    assert sync_res.status_code == 200, sync_res.text
    acks = sync_res.json()["acks"]
    assert acks[0]["status"] == "ACCEPTED", acks[0]
    assert acks[1]["status"] == "REJECTED" and acks[1]["reject_code"] == "DEVICE_SUSPENDED", acks[1]

    # Mở khóa không cần đăng ký lại -> về ACTIVE, đăng nhập lại được ngay
    assert client.post(
        f"/api/v1/admin/devices/{env['pos_id']}/unsuspend", json={"reason": " "}, headers=it_hdr
    ).status_code == 400
    uns = client.post(
        f"/api/v1/admin/devices/{env['pos_id']}/unsuspend",
        json={"reason": "Đã kiểm tra xong, máy an toàn"},
        headers=it_hdr,
    )
    assert uns.status_code == 200 and uns.json()["status"] == "ACTIVE"
    assert uns.json()["suspended_at"] is None

    ok_login = pos_signed_login(client, env["crew_user"], env["pw"], env["pos_priv"], env["pos_pub"])
    assert ok_login.status_code == 200, ok_login.text
    assert ok_login.json()["device_status"] == "ACTIVE"


def test_bug028_pos_blacklist_version_and_clock_skew_warning():
    env = _seed_env()
    it_hdr = _bearer(env["it_id"])
    other_it_hdr = _bearer(env["other_it_id"])
    pos_hdr = _bearer(env["crew_id"], "pos", device_id=env["pos_id"])

    # App cũ không gửi 2 trường mới -> vẫn 200
    r_old = client.post(
        "/api/v1/pos/device-status",
        headers=pos_hdr,
        json={"app_version": "0.2.3", "pending_count": 2, "battery_pct": 80},
    )
    assert r_old.status_code == 200

    # Gửi lệch 6 phút (360s > 300s) + blacklist_version = 7 -> cảnh báo = True
    six_min_ago_ms = int((datetime.now(timezone.utc) - timedelta(minutes=6)).timestamp() * 1000)
    r_skew = client.post(
        "/api/v1/pos/device-status",
        headers=pos_hdr,
        json={
            "app_version": "0.2.4",
            "pending_count": 1,
            "battery_pct": 75,
            "blacklist_version": 7,
            "device_time_ms": six_min_ago_ms,
        },
    )
    assert r_skew.status_code == 200

    detail = client.get(f"/api/v1/admin/devices/{env['pos_id']}", headers=it_hdr)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["blacklist_version"] == 7
    assert isinstance(body["server_blacklist_version"], int)
    assert body["clock_offset_ms"] is not None and body["clock_offset_ms"] > 300_000
    assert body["clock_skew_warning"] is True

    # Gửi lại kiểu cũ không kèm trường mới -> KHÔNG xóa mất blacklist_version/clock_offset_ms đã có
    assert client.post(
        "/api/v1/pos/device-status",
        headers=pos_hdr,
        json={"app_version": "0.2.4", "pending_count": 0},
    ).status_code == 200
    kept = client.get(f"/api/v1/admin/devices/{env['pos_id']}", headers=it_hdr).json()
    assert kept["blacklist_version"] == 7 and kept["clock_skew_warning"] is True

    # Lệch 4 phút 30 giây (<= 5 phút) -> không cảnh báo
    within_ms = int((datetime.now(timezone.utc) - timedelta(seconds=270)).timestamp() * 1000)
    assert client.post(
        "/api/v1/pos/device-status",
        headers=pos_hdr,
        json={"app_version": "0.2.4", "pending_count": 0, "device_time_ms": within_ms},
    ).status_code == 200
    ok_skew = client.get(f"/api/v1/admin/devices/{env['pos_id']}", headers=it_hdr).json()
    assert ok_skew["clock_skew_warning"] is False

    # Chặn đọc chéo đơn vị
    assert client.get(f"/api/v1/admin/devices/{env['pos_id']}", headers=other_it_hdr).status_code == 404


def test_bug029_and_bug031_assign_vehicle_and_device_lifecycle_history():
    env = _seed_env()
    it_hdr = _bearer(env["it_id"])
    other_it_hdr = _bearer(env["other_it_id"])

    # Đầu đọc 1 đang gắn plate1 -> đổi sang plate2
    ch = client.put(
        f"/api/v1/admin/devices/{env['er_id']}/assign-vehicle",
        headers=it_hdr,
        json={"vehicle_plate": env["plate2"]},
    )
    assert ch.status_code == 200, ch.text
    assert ch.json()["vehicle_plate"] == env["plate2"]

    d1 = client.get(f"/api/v1/admin/devices/{env['er_id']}", headers=it_hdr).json()
    assert d1["vehicle_plate"] == env["plate2"] and d1["attached_to"] == env["plate2"]

    # Tạm khóa đầu đọc 2 rồi thử gắn vào plate2 (đang có đầu đọc 1 ACTIVE) -> 409 VEHICLE_HAS_EXIT_READER
    assert client.post(
        f"/api/v1/admin/devices/{env['er2_id']}/suspend", json={"reason": "Bảo trì"}, headers=it_hdr
    ).status_code == 200
    conflict = client.put(
        f"/api/v1/admin/devices/{env['er2_id']}/assign-vehicle",
        headers=it_hdr,
        json={"vehicle_plate": env["plate2"]},
    )
    assert conflict.status_code == 409 and conflict.json()["code"] == "VEHICLE_HAS_EXIT_READER"

    # Đầu đọc bị tạm khóa không đăng nhập được (DEVICE_NOT_ACTIVE)
    er_auth = exit_reader_signed_auth(client, env["er2_priv"], env["er2_pub"])
    assert er_auth.status_code == 403 and er_auth.json()["code"] == "DEVICE_NOT_ACTIVE"

    # Thu hồi đầu đọc 2 -> không cho đổi xe nữa
    assert client.post(
        f"/api/v1/admin/devices/{env['er2_id']}/revoke", json={"reason": "Hỏng hẳn"}, headers=it_hdr
    ).status_code == 200
    rev_assign = client.put(
        f"/api/v1/admin/devices/{env['er2_id']}/assign-vehicle",
        headers=it_hdr,
        json={"vehicle_plate": env["plate1"]},
    )
    assert rev_assign.status_code == 409 and rev_assign.json()["code"] == "DEVICE_ALREADY_REVOKED"

    # BUG-031: Lịch sử vòng đời thiết bị
    assert client.post(
        f"/api/v1/admin/devices/{env['er_id']}/suspend", json={"reason": "Kiểm tra cáp"}, headers=it_hdr
    ).status_code == 200
    assert client.post(
        f"/api/v1/admin/devices/{env['er_id']}/unsuspend", json={"reason": "Cáp ổn"}, headers=it_hdr
    ).status_code == 200

    hist_res = client.get(f"/api/v1/admin/devices/{env['er_id']}/history", headers=it_hdr)
    assert hist_res.status_code == 200, hist_res.text
    hist = hist_res.json()["items"]
    actions = [h["action"] for h in hist]
    assert actions[:3] == ["DEVICE_UNSUSPEND", "DEVICE_SUSPEND", "DEVICE_ASSIGN_VEHICLE"], actions
    assert hist[0]["before_status"] == "SUSPENDED" and hist[0]["after_status"] == "ACTIVE"
    assert hist[1]["before_status"] == "ACTIVE" and hist[1]["after_status"] == "SUSPENDED"
    assert hist[2]["before_vehicle_plate"] == env["plate1"] and hist[2]["after_vehicle_plate"] == env["plate2"]

    # Chặn đọc chéo đơn vị
    assert client.get(f"/api/v1/admin/devices/{env['er_id']}/history", headers=other_it_hdr).status_code == 404

    # Nhật ký đơn vị chứa cả DEVICE_SUSPEND, DEVICE_UNSUSPEND, DEVICE_ASSIGN_VEHICLE
    ua = client.get("/api/v1/admin/unit-audit-logs?group=device&limit=100", headers=it_hdr).json()["items"]
    ua_actions = {u["action"] for u in ua}
    assert {"DEVICE_SUSPEND", "DEVICE_UNSUSPEND", "DEVICE_ASSIGN_VEHICLE"} <= ua_actions
