"""Kiểm thử BE00: đăng nhập, phiên, RBAC ma trận vai trò x endpoint, cách ly đơn vị 404, thu hồi tức thì."""
from __future__ import annotations

import os
import uuid
from datetime import date, datetime, timedelta, timezone
from urllib.parse import quote_plus

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.database import reset_engines
from app.core.security import hash_password
from app.main import create_app


def _migrate_url() -> str:
    host = os.getenv("DB_HOST", "127.0.0.1")
    port = os.getenv("DB_PORT", "5432")
    db_name = os.getenv("DB_NAME", "ticketbus")
    pw = os.environ["DB_MIGRATE_PASSWORD"]
    return f"postgresql+psycopg://tb_migrate:{quote_plus(pw)}@{host}:{port}/{db_name}"


@pytest.fixture(scope="module")
def env_data():
    os.environ["APP_ENV"] = "dev"
    reset_engines()
    mig = create_engine(_migrate_url(), future=True)

    pw = "TestPass@12345"
    pw_hash = hash_password(pw)
    suffix = uuid.uuid4().hex[:6]

    c_a = uuid.uuid4()
    c_b = uuid.uuid4()
    ids = {
        "pw": pw,
        "company_a": c_a,
        "company_b": c_b,
        "admin1": uuid.uuid4(),
        "admin2": uuid.uuid4(),
        "center_mgr": uuid.uuid4(),
        "mgr_a": uuid.uuid4(),
        "it_a": uuid.uuid4(),
        "crew_a": uuid.uuid4(),
        "cashier_a": uuid.uuid4(),
        "mgr_b": uuid.uuid4(),
        "it_b": uuid.uuid4(),
        "crew_b": uuid.uuid4(),
        "pax": uuid.uuid4(),
        "device_a": uuid.uuid4(),
    }

    with mig.begin() as conn:
        for cid, tag in [(c_a, "A"), (c_b, "B")]:
            conn.execute(
                text(
                    """
                    INSERT INTO transport_companies (
                        id, name, business_code, address, legal_representative,
                        license_no, license_issued_at, license_issuer, license_document_url, status
                    ) VALUES (:id, :name, :bc, 'HCM', 'Rep', :lic, :dt, 'SGTVT', 'doc.pdf', 'ACTIVE')
                    """
                ),
                {
                    "id": cid,
                    "name": f"Company {tag} {suffix}",
                    "bc": f"BC-{tag}-{suffix}",
                    "lic": f"LIC-{tag}-{suffix}",
                    "dt": date(2025, 1, 1),
                },
            )

        def add_user(key: str, role: str, scope: str | None, company_id: uuid.UUID | None, phone_num: str):
            uid = ids[key]
            conn.execute(
                text(
                    """
                    INSERT INTO users (id, phone, username, password_hash, full_name, company_id, status)
                    VALUES (:id, :phone, :username, :pw, :name, :cid, 'ACTIVE')
                    """
                ),
                {
                    "id": uid,
                    "phone": phone_num,
                    "username": f"{key}_{suffix}",
                    "pw": pw_hash if role != "PASSENGER" else None,
                    "name": f"User {key}",
                    "cid": company_id,
                },
            )
            conn.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :role, :scope)"),
                {"uid": uid, "role": role, "scope": scope},
            )

        base = int(suffix, 16) % 90000
        add_user("admin1", "ADMIN", None, None, f"098{base:05d}01")
        add_user("admin2", "ADMIN", None, None, f"098{base:05d}02")
        add_user("center_mgr", "MANAGER", "CENTER", None, f"098{base:05d}03")
        add_user("mgr_a", "MANAGER", "COMPANY", c_a, f"098{base:05d}04")
        add_user("it_a", "IT", None, c_a, f"098{base:05d}05")
        add_user("crew_a", "CREW", None, c_a, f"098{base:05d}06")
        add_user("cashier_a", "CASHIER", None, c_a, f"098{base:05d}07")
        add_user("mgr_b", "MANAGER", "COMPANY", c_b, f"098{base:05d}08")
        add_user("it_b", "IT", None, c_b, f"098{base:05d}09")
        add_user("crew_b", "CREW", None, c_b, f"098{base:05d}10")
        add_user("pax", "PASSENGER", None, None, f"098{base:05d}11")
        ids["suffix"] = suffix
        ids["pax_phone"] = f"098{base:05d}11"
        ids["new_phone_prefix"] = f"097{base:05d}"

    return ids


@pytest.fixture(scope="module")
def client():
    app = create_app()
    with TestClient(app) as c:
        yield c


def _login_admin(client: TestClient, username: str, password: str) -> dict:
    r1 = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
    assert r1.status_code == 200, r1.text
    b1 = r1.json()
    assert b1["otp_required"] is True
    assert "dev_otp" in b1
    r2 = client.post(
        "/api/v1/admin/auth/login",
        json={
            "username": username,
            "password": password,
            "challenge_id": b1["challenge_id"],
            "otp_code": b1["dev_otp"],
        },
    )
    assert r2.status_code == 200, r2.text
    return r2.json()


def _login_staff(client: TestClient, client_kind: str, username: str, password: str) -> dict:
    r = client.post(f"/api/v1/{client_kind}/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def _hdr(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health_endpoint(client: TestClient):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["db"] == "ok"


def test_passenger_otp_register_and_login(client: TestClient, env_data):
    new_phone = f"{env_data['new_phone_prefix']}99"
    r1 = client.post("/api/v1/passenger/auth/otp/request", json={"phone": new_phone})
    assert r1.status_code == 200
    b1 = r1.json()
    r2 = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={"phone": new_phone, "challenge_id": b1["challenge_id"], "code": b1["dev_otp"]},
    )
    assert r2.status_code == 200
    b2 = r2.json()
    assert b2["session"]["roles"] == [{"role": "PASSENGER", "scope": None}]
    # OTP dùng lại lần 2 bị từ chối
    r3 = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={"phone": new_phone, "challenge_id": b1["challenge_id"], "code": b1["dev_otp"]},
    )
    assert r3.status_code == 400
    assert r3.headers["content-type"].startswith("application/problem+json")


def test_rbac_matrix_and_unauthenticated(client: TestClient, env_data):
    s = env_data["suffix"]
    pw = env_data["pw"]

    # Chưa đăng nhập -> 401
    assert client.get("/api/v1/admin/users").status_code == 401
    assert client.get("/api/v1/admin/sessions").status_code == 401

    admin1_tok = _login_admin(client, f"admin1_{s}", pw)["access_token"]
    center_tok = _login_admin(client, f"center_mgr_{s}", pw)["access_token"]
    mgr_a_tok = _login_admin(client, f"mgr_a_{s}", pw)["access_token"]
    it_a_tok = _login_admin(client, f"it_a_{s}", pw)["access_token"]
    crew_a_tok = _login_staff(client, "pos", f"crew_a_{s}", pw)["access_token"]
    cashier_a_tok = _login_staff(client, "counter", f"cashier_a_{s}", pw)["access_token"]

    otp = client.post("/api/v1/passenger/auth/otp/request", json={"phone": env_data["pax_phone"]}).json()
    pax_tok = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={"phone": env_data["pax_phone"], "challenge_id": otp["challenge_id"], "code": otp["dev_otp"]},
    ).json()["access_token"]

    # Ma trận vai trò x GET /admin/users
    for tok, expected in [
        (admin1_tok, 200),
        (center_tok, 200),
        (mgr_a_tok, 200),
        (it_a_tok, 200),
        (crew_a_tok, 403),
        (cashier_a_tok, 403),
        (pax_tok, 403),
    ]:
        assert client.get("/api/v1/admin/users", headers=_hdr(tok)).status_code == expected

    # Ma trận vai trò x GET /admin/sessions (chỉ ADMIN và IT)
    for tok, expected in [
        (admin1_tok, 200),
        (center_tok, 403),
        (mgr_a_tok, 403),
        (it_a_tok, 200),
        (crew_a_tok, 403),
        (cashier_a_tok, 403),
        (pax_tok, 403),
    ]:
        assert client.get("/api/v1/admin/sessions", headers=_hdr(tok)).status_code == expected


def test_company_isolation_returns_404(client: TestClient, env_data):
    s = env_data["suffix"]
    pw = env_data["pw"]
    mgr_a_tok = _login_admin(client, f"mgr_a_{s}", pw)["access_token"]
    it_a_tok = _login_admin(client, f"it_a_{s}", pw)["access_token"]
    crew_b_tok = _login_staff(client, "pos", f"crew_b_{s}", pw)

    # Quản lý đơn vị A không đọc được nhân viên đơn vị B -> 404 (không phải 403)
    r = client.get(f"/api/v1/admin/users/{env_data['crew_b']}", headers=_hdr(mgr_a_tok))
    assert r.status_code == 404

    # IT đơn vị A không khóa / không thu hồi phiên nhân viên đơn vị B -> 404
    r_lock = client.post(
        f"/api/v1/admin/users/{env_data['crew_b']}/lock",
        json={"reason": "test cross company"},
        headers=_hdr(it_a_tok),
    )
    assert r_lock.status_code == 404
    r_rev = client.post(
        f"/api/v1/admin/sessions/{crew_b_tok['session']['session_id']}/revoke",
        json={"reason": "test cross company"},
        headers=_hdr(it_a_tok),
    )
    assert r_rev.status_code == 404


def test_immediate_revocation_on_logout_and_lock(client: TestClient, env_data):
    s = env_data["suffix"]
    pw = env_data["pw"]
    it_a_tok = _login_admin(client, f"it_a_{s}", pw)["access_token"]

    # IT A không tự khóa mình
    r_self = client.post(
        f"/api/v1/admin/users/{env_data['it_a']}/lock",
        json={"reason": "self lock"},
        headers=_hdr(it_a_tok),
    )
    assert r_self.status_code == 403

    # Tạo CREW mới (không đặt mật khẩu theo luật IT) -> khóa và thu hồi tức thì
    phone_new = f"{env_data['new_phone_prefix']}55"
    r_create = client.post(
        "/api/v1/admin/users",
        json={"phone": phone_new, "full_name": "Crew Test", "roles": [{"role": "CREW"}]},
        headers=_hdr(it_a_tok),
    )
    assert r_create.status_code == 201, r_create.text
    new_uid = r_create.json()["id"]

    # Đặt mật khẩu qua OTP reset để test login -> remote revoke -> 401 ngay
    rp1 = client.post("/api/v1/auth/password-reset/request", json={"phone": phone_new}).json()
    rp2 = client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"phone": phone_new, "challenge_id": rp1["challenge_id"], "code": rp1["dev_otp"], "new_password": "NewPassword!9"},
    )
    assert rp2.status_code == 200

    crew_login = _login_staff(client, "staff", phone_new, "NewPassword!9")
    crew_tok = crew_login["access_token"]
    crew_sid = crew_login["session"]["session_id"]

    # IT A đăng xuất từ xa phiên CREW
    r_rev = client.post(
        f"/api/v1/admin/sessions/{crew_sid}/revoke",
        json={"reason": "lost phone"},
        headers=_hdr(it_a_tok),
    )
    assert r_rev.status_code == 200
    # Yêu cầu tiếp theo dùng token cũ bị từ chối 401 NGAY LẬP TỨC
    assert client.post("/api/v1/staff/auth/logout", headers=_hdr(crew_tok)).status_code == 401

    # Khóa tài khoản cũng có hiệu lực ngay
    crew_login2 = _login_staff(client, "staff", phone_new, "NewPassword!9")
    r_lock = client.post(
        f"/api/v1/admin/users/{new_uid}/lock",
        json={"reason": "security"},
        headers=_hdr(it_a_tok),
    )
    assert r_lock.status_code == 200
    assert client.post("/api/v1/staff/auth/logout", headers=_hdr(crew_login2["access_token"])).status_code == 401


def test_admin_second_confirmation_and_phone_change(client: TestClient, env_data):
    s = env_data["suffix"]
    pw = env_data["pw"]
    admin1_tok = _login_admin(client, f"admin1_{s}", pw)["access_token"]
    admin2_tok = _login_admin(client, f"admin2_{s}", pw)["access_token"]
    it_a_tok = _login_admin(client, f"it_a_{s}", pw)["access_token"]
    mgr_a_tok = _login_admin(client, f"mgr_a_{s}", pw)["access_token"]

    # Admin1 tạo MANAGER+CENTER -> PENDING
    phone_cm = f"{env_data['new_phone_prefix']}77"
    r_c = client.post(
        "/api/v1/admin/users",
        json={
            "phone": phone_cm,
            "username": f"cm_new_{s}",
            "password": "StrongPassword!1",
            "full_name": "New Center Manager",
            "roles": [{"role": "MANAGER", "scope": "CENTER"}],
        },
        headers=_hdr(admin1_tok),
    )
    assert r_c.status_code == 201, r_c.text
    cm_id = r_c.json()["id"]
    assert r_c.json()["status"] == "PENDING"

    # Admin1 tự xác nhận -> bị chặn 403
    assert client.post(f"/api/v1/admin/users/{cm_id}/confirm", headers=_hdr(admin1_tok)).status_code == 403
    # Admin2 xác nhận -> ACTIVE
    r_ok = client.post(f"/api/v1/admin/users/{cm_id}/confirm", headers=_hdr(admin2_tok))
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "ACTIVE"

    # Đổi SĐT nhân viên: IT đề xuất, Quản lý đơn vị xác nhận
    new_phone_crew = f"{env_data['new_phone_prefix']}88"
    r_pc = client.post(
        f"/api/v1/admin/users/{env_data['cashier_a']}/phone-change",
        json={"new_phone": new_phone_crew, "reason": "đổi sim"},
        headers=_hdr(it_a_tok),
    )
    assert r_pc.status_code == 200
    r_cf = client.post(
        f"/api/v1/admin/users/{env_data['cashier_a']}/confirm-phone-change",
        headers=_hdr(mgr_a_tok),
    )
    assert r_cf.status_code == 200
    assert r_cf.json()["pending_phone"] is None

    # Kiểm tra audit_logs đã ghi
    mig = create_engine(_migrate_url(), future=True)
    with mig.connect() as conn:
        cnt = conn.execute(
            text("SELECT count(*) FROM audit_logs WHERE action IN ('USER_CREATE', 'USER_CONFIRM', 'USER_PHONE_CHANGE_CONFIRM')")
        ).scalar_one()
        assert cnt >= 3
