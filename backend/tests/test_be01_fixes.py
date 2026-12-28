"""Test tái hiện các lỗi bị trả lại khi review đợt 2 (BE01)."""
from __future__ import annotations

import base64
import threading
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core import database
from app.core.config import get_settings
from app.core.security import create_access_token
from app.main import app, create_app
from test_be01_devices_routes import (
    _add_today_shift,
    _create_company,
    _create_user_with_role,
    _get_pos_proof,
    _login_admin,
    _make_ec_keypair,
    _sign_nonce,
)

PW = "TestPass@123"


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


# ---------- tiện ích ----------
def _sql(query: str, **params):
    with database.get_app_engine().begin() as conn:
        res = conn.execute(text(query), params)
        return res.fetchall() if res.returns_rows else []


def _one(query: str, **params):
    return _sql(query, **params)[0][0]


def _h(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _admin(client: TestClient) -> tuple[uuid.UUID, str]:
    uid, name, _ = _create_user_with_role(role="ADMIN")
    return uid, _login_admin(client, name)


def _it(client: TestClient, company: uuid.UUID) -> tuple[uuid.UUID, str, str]:
    uid, name, _ = _create_user_with_role(role="IT", company_id=company)
    return uid, name, _login_admin(client, name)


def _crew(company: uuid.UUID, *, shift: bool = True) -> tuple[uuid.UUID, str]:
    uid, name, _ = _create_user_with_role(role="CREW", company_id=company)
    if shift:
        _add_today_shift(uid, company)
    return uid, name


def _pos_login(client, username, priv, pub, **extra):
    body = {"username": username, "password": PW, "device": _get_pos_proof(client, priv, pub), **extra}
    return client.post("/api/v1/pos/auth/login", json=body)


def _claim(client, enrollment_id, priv, pub):
    return client.post(
        f"/api/v1/pos/devices/enrollments/{enrollment_id}/claim", json=_get_pos_proof(client, priv, pub)
    )


def _approve(client, token, device_id, name="POS-T", **extra):
    body = {"items": [{"device_id": device_id, "name": name}], **extra}
    return client.post("/api/v1/admin/devices/approve", headers=_h(token), json=body)


def _pending(client, company):
    crew_id, crew = _crew(company)
    priv, pub = _make_ec_keypair()
    res = _pos_login(client, crew, priv, pub)
    assert res.status_code == 200, res.text
    return res.json()["enrollment_id"], crew_id, crew, priv, pub


def _expire(device_id: str) -> None:
    _sql("UPDATE devices SET enrollment_expires_at = now() - interval '1 minute' WHERE id = :id", id=device_id)


def _passenger(client) -> dict[str, str]:
    phone = f"09{uuid.uuid4().int % 100_000_000:08d}"
    req = client.post("/api/v1/passenger/auth/otp/request", json={"phone": phone}).json()
    ver = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={"phone": phone, "challenge_id": req["challenge_id"], "code": req["dev_otp"]},
    )
    assert ver.status_code == 200, ver.text
    return _h(ver.json()["access_token"])


def _register_body(client, headers, priv, pub) -> dict:
    ch = client.post("/api/v1/passenger/devices/challenge", headers=headers, json={"public_key": pub}).json()
    return {
        "public_key": pub,
        "challenge_id": ch["challenge_id"],
        "signature": _sign_nonce(priv, ch["nonce"]),
        "device_label": "Phone",
    }


# ---------- 1. Múi giờ nghiệp vụ ----------
def test_current_date_follows_business_timezone(monkeypatch) -> None:
    assert get_settings().business_timezone == "Asia/Ho_Chi_Minh"
    # Chọn múi giờ chắc chắn đang khác ngày với UTC để test không phụ thuộc giờ chạy
    tz = "Pacific/Kiritimati" if datetime.now(timezone.utc).hour >= 10 else "Pacific/Pago_Pago"
    local_day = datetime.now(ZoneInfo(tz)).date()
    assert local_day != datetime.now(timezone.utc).date()
    company = _create_company(f"TZ-{uuid.uuid4().hex[:6]}")
    crew_id, _ = _crew(company, shift=False)

    monkeypatch.setenv("BUSINESS_TIMEZONE", tz)
    get_settings.cache_clear()
    database.reset_engines()
    try:
        for engine in (database.get_app_engine(), database.get_report_engine()):
            with engine.connect() as conn:
                assert conn.execute(text("SELECT CURRENT_DATE")).scalar_one() == local_day
        _sql(
            "INSERT INTO shift_assignments (id, company_id, user_id, role, duty, pos_holder, work_date,"
            " start_at, end_at, status) VALUES (:id, :c, :u, 'CREW', 'ATTENDANT', TRUE, :d, now(),"
            " now() + interval '8 hour', 'PUBLISHED')",
            id=uuid.uuid4(), c=company, u=crew_id, d=local_day,
        )
        from app.modules.identity.infrastructure.device_repository import DeviceRepository
        from sqlalchemy.orm import Session

        with Session(database.get_app_engine()) as session:
            assert DeviceRepository(session).get_today_shift_for_user(crew_id) is not None
    finally:
        monkeypatch.delenv("BUSINESS_TIMEZONE")
        get_settings.cache_clear()
        database.reset_engines()


# ---------- 2. PATCH có hiệu lực ngay, không tự hạ quyền, luôn còn >= 1 Admin ----------
@pytest.mark.parametrize("new_role", [{"role": "ADMIN", "scope": None}, {"role": "MANAGER", "scope": "CENTER_OPS"}])
def test_patch_promotion_takes_effect_immediately_and_revokes_sessions(client, new_role) -> None:
    company = _create_company(f"P-{uuid.uuid4().hex[:6]}")
    a1, a1_tok = _admin(client)
    _, a2_tok = _admin(client)
    target, _, target_tok = _it(client, company)

    res = client.patch(f"/api/v1/admin/users/{target}", headers=_h(a1_tok), json={"roles": [new_role]})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "ACTIVE"
    assert body["company_id"] is None
    # Đổi vai trò cấp quản lý vẫn thu hồi phiên đang mở
    assert client.get("/api/v1/admin/me", headers=_h(target_tok)).status_code == 401

    # Dữ liệu cũ đang PENDING không được sửa tiếp, nhưng Admin bất kỳ (kể cả người tạo) xác nhận hoặc từ chối được
    _sql("UPDATE users SET status = 'PENDING', created_by = :a1, approved_by = NULL WHERE id = :i", a1=a1, i=target)
    again = client.patch(
        f"/api/v1/admin/users/{target}", headers=_h(a2_tok), json={"roles": [{"role": "IT", "scope": None}]}
    )
    assert again.status_code == 409, again.text
    self_ok = client.post(f"/api/v1/admin/users/{target}/confirm", headers=_h(a1_tok))
    assert self_ok.status_code == 200, self_ok.text
    assert self_ok.json()["status"] == "ACTIVE"
    assert _one("SELECT approved_by FROM users WHERE id = :i", i=target) is None


def test_patch_company_rules_and_min_admins(client) -> None:
    _, a1_tok = _admin(client)
    a2, _ = _admin(client)
    center, _, _ = _create_user_with_role(role="MANAGER", scope="CENTER_OPS")
    for role in ({"role": "IT", "scope": None}, {"role": "MANAGER", "scope": "COMPANY"}):
        res = client.patch(f"/api/v1/admin/users/{center}", headers=_h(a1_tok), json={"roles": [role]})
        assert res.status_code == 400, res.text
        assert res.json()["code"] == "COMPANY_REQUIRED"

    # Với 2 Admin (a1, a2): không ai tự đổi vai trò hay tự khóa chính mình -> không thể còn 0 Admin ACTIVE
    me = client.get("/api/v1/admin/me", headers=_h(a1_tok)).json()["session"]["user_id"]
    locked = [r[0] for r in _sql(
        "UPDATE users SET status = 'LOCKED' WHERE status = 'ACTIVE' AND id <> :a2 AND id <> :me AND id IN"
        " (SELECT user_id FROM user_roles WHERE role = 'ADMIN') AND id NOT IN"
        " (SELECT user_id FROM sessions WHERE revoked_at IS NULL) RETURNING id", a2=a2, me=me)]
    try:
        self_patch = client.patch(
            f"/api/v1/admin/users/{me}", headers=_h(a1_tok), json={"roles": [{"role": "MANAGER", "scope": "CENTER_OPS"}]}
        )
        assert self_patch.status_code == 403 and self_patch.json()["code"] == "SELF_ACTION_FORBIDDEN"
        self_lock = client.post(
            f"/api/v1/admin/users/{me}/lock", headers=_h(a1_tok), json={"reason": "tự khóa"}
        )
        assert self_lock.status_code == 403 and self_lock.json()["code"] == "SELF_ACTION_FORBIDDEN"
        # Còn 2 Admin thì a1 hạ quyền a2 được (còn lại 1 Admin ACTIVE)
        others = [r[0] for r in _sql(
            "SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id WHERE ur.role = 'ADMIN'"
            " AND u.status = 'ACTIVE' AND u.id <> :a2 AND u.id <> :me", a2=a2, me=me)]
        if not others:
            demote = client.patch(
                f"/api/v1/admin/users/{a2}", headers=_h(a1_tok), json={"roles": [{"role": "MANAGER", "scope": "CENTER_OPS"}]}
            )
            assert demote.status_code == 200, demote.text
            assert demote.json()["status"] == "ACTIVE"
            _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'ADMIN', NULL) ON CONFLICT DO NOTHING", u=a2)
            _sql("DELETE FROM user_roles WHERE user_id = :u AND role = 'MANAGER'", u=a2)
            _sql("UPDATE users SET status = 'ACTIVE' WHERE id = :u", u=a2)
    finally:
        _sql("UPDATE users SET status = 'ACTIVE' WHERE id = ANY(:ids)", ids=locked)


def test_patch_it_limited_to_unit_staff(client) -> None:
    c1 = _create_company(f"P1-{uuid.uuid4().hex[:6]}")
    c2 = _create_company(f"P2-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, c1)
    other, _ = _crew(c2, shift=False)
    mixed, _ = _crew(c1, shift=False)
    _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'MANAGER', 'COMPANY')", u=mixed)
    for target in (other, mixed):
        res = client.patch(f"/api/v1/admin/users/{target}", headers=_h(it_tok), json={"full_name": "X"})
        assert res.status_code == 404, res.text


# ---------- 3. Cách xuống ----------
def test_public_route_exit_methods(client) -> None:
    fg = uuid.uuid4()
    _sql("INSERT INTO fare_groups (id, name) VALUES (:i, :n)", i=fg, n=f"FG-{fg.hex}")
    policy_id = None
    if not _sql("SELECT 1 FROM fare_policies WHERE key = 'EXIT_METHODS'"):
        policy_id = uuid.uuid4()
        _sql("INSERT INTO fare_policies (id, key, value, valid_from) VALUES (:i, 'EXIT_METHODS', 'APP,READER',"
             " DATE '2026-01-01')", i=policy_id)

    def make(mode: str, methods: str | None, suspended: str | None = None) -> list[str]:
        rid = uuid.uuid4()
        _sql("INSERT INTO routes (id, network, ref, name, exit_methods_suspended) VALUES (:i, 'T', :r, 'T', :s)",
             i=rid, r=rid.hex, s=suspended)
        _sql("INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, exit_methods, valid_from)"
             " VALUES (:i, :r, :f, :m, :e, DATE '2026-01-01')", i=uuid.uuid4(), r=rid, f=fg, m=mode, e=methods)
        res = client.get(f"/api/v1/passenger/public/routes/{rid}")
        assert res.status_code == 200, res.text
        return res.json()["exit_methods"]

    try:
        assert make("STOP_COUNT", "APP,READER") == ["APP", "READER"]
        assert make("STOP_COUNT", "NONE") == []
        assert make("STOP_COUNT", None) == ["APP", "READER"]
        assert make("STOP_COUNT", "APP,READER", "READER") == ["APP"]
        assert make("FLAT", "APP,READER") == []
    finally:
        if policy_id:  # không để lại dòng chồng ngày với dữ liệu seed
            _sql("DELETE FROM fare_policies WHERE id = :i", i=policy_id)


# ---------- 4. Chứng chỉ CBOR ----------
def _check_cert(cert_b64: str, device_priv: ec.EllipticCurvePrivateKey) -> object:
    from app.core.crypto import get_cert_public_key_b64, verify_device_certificate

    server_key = base64.b64decode(get_cert_public_key_b64())
    raw = base64.b64decode(cert_b64)
    assert len(raw) <= 180, len(raw)
    cert = verify_device_certificate(cert_b64, server_key)
    message = b"qr-payload"
    cert.public_key.verify(device_priv.sign(message, ec.ECDSA(hashes.SHA256())), message, ec.ECDSA(hashes.SHA256()))
    for i in range(len(raw)):
        for mask in (0x01, 0x80):
            bad = bytearray(raw)
            bad[i] ^= mask
            with pytest.raises(ValueError):
                verify_device_certificate(base64.b64encode(bytes(bad)).decode(), server_key)
    with pytest.raises(ValueError):
        verify_device_certificate(base64.b64encode(raw + b"\x00").decode(), server_key)
    with pytest.raises(ValueError):
        verify_device_certificate(cert_b64, server_key, now=cert.expires_at + 1)
    return cert


def test_passenger_certificate_is_compact_and_renewed(client) -> None:
    headers = _passenger(client)
    priv, pub = _make_ec_keypair()
    res = client.post("/api/v1/passenger/devices", headers=headers, json=_register_body(client, headers, priv, pub))
    assert res.status_code == 200, res.text
    cert = _check_cert(res.json()["certificate"], priv)
    assert cert.kind == "PASSENGER_PHONE"
    assert str(cert.device_id) == res.json()["device_id"]

    _sql("UPDATE devices SET cert_expires_at = now() + interval '1 day' WHERE id = :i", i=res.json()["device_id"])
    again = client.post("/api/v1/passenger/devices", headers=headers, json=_register_body(client, headers, priv, pub))
    assert again.status_code == 200, again.text
    assert datetime.fromisoformat(again.json()["certificate_expires_at"]) > datetime.now(timezone.utc) + timedelta(days=300)


def test_pos_certificate_is_renewed_on_login(client) -> None:
    company = _create_company(f"CERT-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, company)
    did, _, crew, priv, pub = _pending(client, company)
    assert _approve(client, it_tok, did).json()["results"][0]["ok"]
    cert = _check_cert(_claim(client, did, priv, pub).json()["device"]["certificate"], priv)
    assert cert.kind == "POS" and cert.subject_id == company

    _sql("UPDATE devices SET cert_expires_at = now() - interval '1 day' WHERE id = :i", i=did)
    res = _pos_login(client, crew, priv, pub)
    assert res.status_code == 200, res.text
    _check_cert(res.json()["device"]["certificate"], priv)


# ---------- 5. claim kiểm lại người đăng ký ----------
@pytest.mark.parametrize(
    ("change", "code"),
    [
        ("UPDATE users SET status = 'LOCKED' WHERE id = :u", "ACCOUNT_NOT_ACTIVE"),
        ("DELETE FROM user_roles WHERE user_id = :u", "CLIENT_ROLE_MISMATCH"),
        ("UPDATE users SET company_id = :c2 WHERE id = :u", "COMPANY_MISMATCH"),
        ("UPDATE users SET company_id = NULL WHERE id = :u", "COMPANY_MISMATCH"),
        ("UPDATE transport_companies SET status = 'SUSPENDED' WHERE id = :c1", "COMPANY_SUSPENDED"),
    ],
)
def test_claim_rechecks_enrolling_user(client, change, code) -> None:
    c1 = _create_company(f"CL-{uuid.uuid4().hex[:6]}")
    c2 = _create_company(f"CL2-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, c1)
    did, crew_id, _, priv, pub = _pending(client, c1)
    assert _approve(client, it_tok, did).json()["results"][0]["ok"]
    _sql(change, u=crew_id, c1=c1, c2=c2)
    res = _claim(client, did, priv, pub)
    assert res.status_code == 403, res.text
    assert res.json()["code"] == code
    assert _one("SELECT count(*) FROM sessions WHERE device_id = :d", d=did) == 0


# ---------- 6. Yêu cầu quá hạn ----------
def test_expired_enrollment(client) -> None:
    company = _create_company(f"EXP-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, company)
    did, _, crew, priv, pub = _pending(client, company)
    _expire(did)

    res = _approve(client, it_tok, did)
    assert res.json()["results"][0] == {"device_id": did, "ok": False, "error_code": "ENROLLMENT_EXPIRED"}
    for query in ("", "?status=PENDING"):
        page = client.get(f"/api/v1/admin/devices{query}", headers=_h(it_tok)).json()
        assert did not in [d["id"] for d in page["items"]]
        assert page["counts"]["PENDING"] == 0

    again = _pos_login(client, crew, priv, pub)
    assert again.status_code == 200, again.text
    assert again.json()["device_status"] == "PENDING"
    assert again.json()["enrollment_id"] == did
    assert datetime.fromisoformat(again.json()["expires_at"]) > datetime.now(timezone.utc)
    assert _one("SELECT count(*) FROM devices WHERE company_id = :c", c=company) == 1
    assert _approve(client, it_tok, did).json()["results"][0]["ok"]


# ---------- 7. Duyệt lại máy bị từ chối, IT chuẩn bị máy ----------
def test_it_can_approve_rejected_device(client) -> None:
    company = _create_company(f"REJ-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, company)
    _, mgr, _ = _create_user_with_role(role="MANAGER", scope="COMPANY", company_id=company)
    mgr_tok = _login_admin(client, mgr)
    did, _, crew, priv, pub = _pending(client, company)
    rej = client.post(f"/api/v1/admin/devices/{did}/reject", headers=_h(it_tok), json={"reason": "Nhầm máy"})
    assert rej.status_code == 200, rej.text

    denied = _pos_login(client, crew, priv, pub)
    assert denied.status_code == 403, denied.text
    assert denied.json()["code"] == "DEVICE_REJECTED"
    assert denied.json()["reason"] == "Nhầm máy"

    by_mgr = _approve(client, mgr_tok, did, emergency_reason="Gấp").json()["results"][0]
    assert by_mgr == {"device_id": did, "ok": False, "error_code": "DEVICE_NOT_PENDING"}
    _expire(did)
    assert _approve(client, it_tok, did).json()["results"][0]["ok"]
    claimed = _claim(client, did, priv, pub)
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["access_token"]


@pytest.mark.parametrize("start", ["REJECTED", "PENDING"])
def test_it_prepare_really_activates(client, start) -> None:
    company = _create_company(f"PRE-{uuid.uuid4().hex[:6]}")
    _, it_name, it_tok = _it(client, company)
    did, _, crew, priv, pub = _pending(client, company)
    if start == "REJECTED":
        client.post(f"/api/v1/admin/devices/{did}/reject", headers=_h(it_tok), json={"reason": "x"})
    res = _pos_login(client, it_name, priv, pub, device_name="POS-KHO")
    assert res.status_code == 200, res.text
    assert res.json()["device_status"] == "PREPARED"
    assert _sql("SELECT status, name FROM devices WHERE id = :i", i=did)[0] == ("ACTIVE", "POS-KHO")
    # Máy đã chuẩn bị: không claim được, chỉ đăng nhập bằng mật khẩu
    assert _claim(client, did, priv, pub).status_code == 410
    assert _pos_login(client, crew, priv, pub).json()["device_status"] == "ACTIVE"


def test_password_login_closes_claim_and_company_mismatch(client) -> None:
    c1 = _create_company(f"M1-{uuid.uuid4().hex[:6]}")
    c2 = _create_company(f"M2-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, c1)
    did, _, crew, priv, pub = _pending(client, c1)
    _approve(client, it_tok, did)
    assert _pos_login(client, crew, priv, pub).status_code == 200
    assert _claim(client, did, priv, pub).status_code == 410

    _, other = _crew(c2)
    res = _pos_login(client, other, priv, pub)
    assert res.status_code == 403, res.text
    assert res.json()["code"] == "COMPANY_MISMATCH"
    assert res.json()["device_company_name"] and res.json()["user_company_name"]


def test_claim_on_pending_device_goes_to_latest_login(client) -> None:
    company = _create_company(f"LAST-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, company)
    did, _, _, priv, pub = _pending(client, company)
    second_id, second = _crew(company)
    assert _pos_login(client, second, priv, pub).json()["enrollment_id"] == did
    _approve(client, it_tok, did)
    claimed = _claim(client, did, priv, pub)
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["session"]["user_id"] == str(second_id)


# ---------- 8. Đồng thời ----------
def _race(monkeypatch, cls, method: str, calls) -> list:
    """Ép hai luồng cùng qua một điểm trước khi ghi."""
    barrier = threading.Barrier(2)
    lock = threading.Lock()
    seen = {"n": 0}
    original = getattr(cls, method)

    def synced(self, *args, **kwargs):
        with lock:
            seen["n"] += 1
            first_round = seen["n"] <= 2
        result = original(self, *args, **kwargs) if method.startswith("get_") else None
        if first_round:
            barrier.wait(timeout=10)
        return result if method.startswith("get_") else original(self, *args, **kwargs)

    monkeypatch.setattr(cls, method, synced)
    out: list = [None, None]

    def run(i: int) -> None:
        try:
            out[i] = calls[i]()
        except Exception as exc:  # TestClient ném lại lỗi 500
            out[i] = exc

    threads = [threading.Thread(target=run, args=(i,)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    monkeypatch.setattr(cls, method, original)
    return out


def _post(url: str, body: dict, headers: dict | None = None):
    return lambda: TestClient(app).post(url, json=body, headers=headers)


def test_concurrent_login_same_new_key_creates_one_device(client, monkeypatch) -> None:
    from app.modules.identity.infrastructure.device_repository import DeviceRepository

    company = _create_company(f"RACE-{uuid.uuid4().hex[:6]}")
    _, crew = _crew(company)
    priv, pub = _make_ec_keypair()
    calls = [
        _post("/api/v1/pos/auth/login",
              {"username": crew, "password": PW, "device": _get_pos_proof(client, priv, pub)})
        for _ in range(2)
    ]
    out = _race(monkeypatch, DeviceRepository, "get_by_public_key_and_kinds", calls)
    assert [getattr(r, "status_code", r) for r in out] == [200, 200]
    assert len({r.json()["enrollment_id"] for r in out}) == 1
    assert _one("SELECT count(*) FROM devices WHERE company_id = :c", c=company) == 1


def test_concurrent_claim_issues_one_token(client, monkeypatch) -> None:
    from app.modules.identity.infrastructure.device_repository import DeviceRepository

    company = _create_company(f"RACEC-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, company)
    did, _, _, priv, pub = _pending(client, company)
    _approve(client, it_tok, did)
    url = f"/api/v1/pos/devices/enrollments/{did}/claim"
    calls = [_post(url, _get_pos_proof(client, priv, pub)) for _ in range(2)]
    out = _race(monkeypatch, DeviceRepository, "claim_enrollment_once", calls)
    assert sorted(getattr(r, "status_code", 500) for r in out) == [200, 410]
    assert _one("SELECT count(*) FROM sessions WHERE device_id = :d", d=did) == 1


@pytest.mark.parametrize("same_key", [True, False])
def test_concurrent_passenger_register(client, monkeypatch, same_key) -> None:
    from app.modules.identity.infrastructure.device_repository import DeviceRepository

    headers = _passenger(client)
    k1 = _make_ec_keypair()
    k2 = k1 if same_key else _make_ec_keypair()
    calls = [_post("/api/v1/passenger/devices", _register_body(client, headers, *k), headers) for k in (k1, k2)]
    out = _race(monkeypatch, DeviceRepository, "get_active_passenger_device", calls)
    codes = sorted(getattr(r, "status_code", 500) for r in out)
    assert codes == ([200, 200] if same_key else [200, 409]), out
    if same_key:
        assert len({r.json()["device_id"] for r in out}) == 1
    else:
        assert next(r for r in out if r.status_code == 409).json()["code"] == "DEVICE_CHANGE_REQUIRED"


# ---------- 9. Thông báo ----------
def test_notifications_for_emergency_approval_and_wrong_company(client) -> None:
    company = _create_company(f"NOTI-{uuid.uuid4().hex[:6]}")
    other = _create_company(f"NOTI2-{uuid.uuid4().hex[:6]}")
    it1, _, it_tok = _it(client, company)
    it2, _, _ = _create_user_with_role(role="IT", company_id=company)
    it_other, _, _ = _create_user_with_role(role="IT", company_id=other)
    it_locked, _, _ = _create_user_with_role(role="IT", company_id=company)
    _sql("UPDATE users SET status = 'LOCKED' WHERE id = :i", i=it_locked)
    admin_id, _ = _admin(client)
    _, mgr, _ = _create_user_with_role(role="MANAGER", scope="COMPANY", company_id=company)
    mgr_tok = _login_admin(client, mgr)

    def count(user_id) -> int:
        return _one("SELECT count(*) FROM notifications WHERE user_id = :u", u=user_id)

    did, *_ = _pending(client, company)
    assert _approve(client, mgr_tok, did, emergency_reason="Ca sớm").json()["results"][0]["ok"]
    assert (count(it1), count(it2), count(it_other), count(it_locked)) == (1, 1, 0, 0)

    # IT ghi lý do thì không thành duyệt khẩn cấp
    did2, *_ = _pending(client, company)
    assert _approve(client, it_tok, did2, emergency_reason="ghi chú").json()["results"][0]["ok"]
    assert _one("SELECT approved_in_emergency FROM devices WHERE id = :i", i=did2) is False
    assert count(it2) == 1

    res = client.post("/api/v1/admin/auth/report-wrong-company", headers=_h(it_tok),
                      json={"claimed_company_id": str(other)})
    assert res.status_code == 200, res.text
    assert count(admin_id) == 1


# ---------- 10. Phân trang thiết bị ----------
def test_admin_devices_pagination(client) -> None:
    company = _create_company(f"PAGE-{uuid.uuid4().hex[:6]}")
    _, _, it_tok = _it(client, company)
    ids = {_pending(client, company)[0] for _ in range(3)}
    first = client.get("/api/v1/admin/devices?limit=2", headers=_h(it_tok)).json()
    assert len(first["items"]) == 2 and first["next_cursor"]
    second = client.get(f"/api/v1/admin/devices?limit=2&cursor={first['next_cursor']}", headers=_h(it_tok)).json()
    assert second["next_cursor"] is None
    assert {d["id"] for d in first["items"] + second["items"]} == ids
    assert first["counts"] == second["counts"] == {"POS": 0, "EXIT_READER": 0, "COUNTER": 0, "PENDING": 3}


# ---------- 11. Phiên POS không có máy ----------
def test_pos_session_without_device_is_rejected(client) -> None:
    company = _create_company(f"NODEV-{uuid.uuid4().hex[:6]}")
    crew_id, _ = _crew(company)
    sid = uuid.uuid4()
    _sql("INSERT INTO sessions (id, user_id, client, expires_at) VALUES (:s, :u, 'pos', now() + interval '1 hour')",
         s=sid, u=crew_id)
    token = create_access_token(session_id=sid, user_id=crew_id, client="pos")
    res = client.post("/api/v1/pos/auth/logout", headers=_h(token))
    assert res.status_code == 401, res.text

    from app.core.security import hash_secret

    _sql("UPDATE sessions SET refresh_hash = :h, revoked_at = NULL WHERE id = :s", h=hash_secret("r-" + sid.hex), s=sid)
    ref = client.post("/api/v1/pos/auth/refresh", json={"refresh_token": "r-" + sid.hex})
    assert ref.status_code == 401, ref.text


# ---------- 12. Bí mật khi không phải dev ----------
SECRETS = ["JWT_SECRET_KEY", "HMAC_ENC_KEY", "CCCD_HASH_KEY", "DEVICE_CERT_PRIVATE_KEY"]


@pytest.mark.parametrize(("name", "value"), [(n, "") for n in SECRETS] + [("JWT_SECRET_KEY", "dev-insecure-change-me-in-env")])
def test_non_dev_requires_secrets(monkeypatch, name, value) -> None:
    monkeypatch.setenv("APP_ENV", "prod")
    for n in SECRETS:
        monkeypatch.setenv(n, uuid.uuid4().hex)
    get_settings.cache_clear()
    try:
        create_app()
        monkeypatch.setenv(name, value)
        get_settings.cache_clear()
        with pytest.raises(RuntimeError, match=name):
            create_app()
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


def test_dev_allows_derived_secrets(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "dev")
    for n in SECRETS[1:]:
        monkeypatch.setenv(n, "")
    get_settings.cache_clear()
    try:
        create_app()
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
