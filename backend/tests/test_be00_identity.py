"""Kiểm thử BE00: đăng nhập, phiên, RBAC ma trận vai trò x endpoint, cách ly đơn vị 404, thu hồi tức thì."""
from __future__ import annotations

import os
import uuid
from datetime import date
from urllib.parse import quote_plus

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import get_settings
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
        add_user("center_mgr", "MANAGER", "CENTER_OPS", None, f"098{base:05d}03")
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
    if client_kind == "counter":
        from sqlalchemy import text
        from app.core.database import get_app_engine
        from tests.device_auth_helpers import counter_signed_login, generate_device_keypair

        priv, der, pub_b64 = generate_device_keypair()
        with get_app_engine().begin() as conn:
            comp_id = conn.execute(
                text("SELECT company_id FROM users WHERE username = :u OR phone = :u LIMIT 1"),
                {"u": username},
            ).scalar_one_or_none()
            conn.execute(
                text(
                    "INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at) "
                    "VALUES (gen_random_uuid(), 'COUNTER', 'ACTIVE', :cid, :n, :pk, now())"
                ),
                {"cid": comp_id, "n": f"QUAY-ID-{uuid.uuid4().hex[:6]}", "pk": der},
            )
        r = counter_signed_login(client, username, password, priv, pub_b64)
    else:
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
    crew_a_tok = _login_staff(client, "staff", f"crew_a_{s}", pw)["access_token"]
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
    crew_b_tok = _login_staff(client, "staff", f"crew_b_{s}", pw)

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

    # Admin1 tạo MANAGER+CENTER_OPS -> ACTIVE ngay (không chờ Admin thứ hai, không gửi password)
    phone_cm = f"{env_data['new_phone_prefix']}77"
    r_pw = client.post(
        "/api/v1/admin/users",
        json={
            "phone": phone_cm,
            "username": f"cm_new_{s}",
            "password": "StrongPassword!1",
            "full_name": "New Center Manager",
            "roles": [{"role": "MANAGER", "scope": "CENTER_OPS"}],
        },
        headers=_hdr(admin1_tok),
    )
    assert r_pw.status_code == 422, r_pw.text

    r_c = client.post(
        "/api/v1/admin/users",
        json={
            "phone": phone_cm,
            "username": f"cm_new_{s}",
            "full_name": "New Center Manager",
            "roles": [{"role": "MANAGER", "scope": "CENTER_OPS"}],
        },
        headers=_hdr(admin1_tok),
    )
    assert r_c.status_code == 201, r_c.text
    assert r_c.json()["status"] == "ACTIVE"
    cm_id = r_c.json()["id"]

    # Dữ liệu cũ PENDING: Admin1 (kể cả người tạo) xác nhận được -> ACTIVE
    mig = create_engine(_migrate_url(), future=True)
    with mig.begin() as conn:
        conn.execute(text("UPDATE users SET status = 'PENDING' WHERE id = :id"), {"id": cm_id})
    r_ok = client.post(f"/api/v1/admin/users/{cm_id}/confirm", headers=_hdr(admin1_tok))
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "ACTIVE"
    # Do ràng buộc DB ck_users_approved_diff_creator: người tạo tự xác nhận giữ approved_by = NULL
    with mig.connect() as conn:
        approved_by = conn.execute(text("SELECT approved_by FROM users WHERE id = :id"), {"id": cm_id}).scalar_one()
        assert approved_by is None
        notif_cnt = conn.execute(
            text("SELECT count(*) FROM notifications WHERE user_id = :id AND kind IN ('ACCOUNT_CREATED', 'ACCOUNT_CONFIRMED')"),
            {"id": cm_id},
        ).scalar_one()
        assert notif_cnt >= 2

    # Đổi SĐT nhân viên: GIỮ NGUYÊN quy tắc cũ (IT đề xuất, Quản lý đơn vị xác nhận)
    new_phone_crew = f"{env_data['new_phone_prefix']}88"
    r_pc = client.post(
        f"/api/v1/admin/users/{env_data['cashier_a']}/phone-change",
        json={"new_phone": new_phone_crew, "reason": "đổi sim"},
        headers=_hdr(it_a_tok),
    )
    assert r_pc.status_code == 200
    assert r_pc.json()["pending_phone"] is not None
    r_cf = client.post(
        f"/api/v1/admin/users/{env_data['cashier_a']}/confirm-phone-change",
        headers=_hdr(mgr_a_tok),
    )
    assert r_cf.status_code == 200
    assert r_cf.json()["pending_phone"] is None

    # Kiểm tra audit_logs đã ghi
    with mig.connect() as conn:
        cnt = conn.execute(
            text("SELECT count(*) FROM audit_logs WHERE action IN ('USER_CREATE', 'USER_CONFIRM', 'USER_PHONE_CHANGE_CONFIRM')")
        ).scalar_one()
        assert cnt >= 3


def _login_passenger(client: TestClient, phone: str) -> dict:
    otp = client.post("/api/v1/passenger/auth/otp/request", json={"phone": phone}).json()
    r = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={"phone": phone, "challenge_id": otp["challenge_id"], "code": otp["dev_otp"]},
    )
    assert r.status_code == 200, r.text
    return r.json()


def test_wrong_otp_attempts_are_counted_and_blocked(client: TestClient, env_data):
    phone = f"{env_data['new_phone_prefix']}10"
    otp = client.post("/api/v1/passenger/auth/otp/request", json={"phone": phone}).json()
    wrong = "000000" if otp["dev_otp"] != "000000" else "111111"
    body = {"phone": phone, "challenge_id": otp["challenge_id"], "code": wrong}
    for _ in range(get_settings().otp_max_attempts):
        assert client.post("/api/v1/passenger/auth/otp/verify", json=body).json()["code"] == "OTP_WRONG"
    # Hết lượt thì mã đúng cũng bị từ chối
    r = client.post("/api/v1/passenger/auth/otp/verify", json={**body, "code": otp["dev_otp"]})
    assert (r.status_code, r.json()["code"]) == (429, "OTP_MAX_ATTEMPTS")


def test_passenger_session_cannot_use_staff_roles(client: TestClient, env_data):
    """Đăng nhập App Hành khách chỉ cần OTP, nên không được dùng quyền Admin của cùng tài khoản."""
    mig = create_engine(_migrate_url(), future=True)
    with mig.connect() as conn:
        phone = conn.execute(text("SELECT phone FROM users WHERE id = :id"), {"id": env_data["admin1"]}).scalar_one()
    token = _login_passenger(client, phone)["access_token"]
    assert client.get("/api/v1/admin/users", headers=_hdr(token)).status_code == 403
    # Nhân viên đi xe với tư cách khách thì có vai trò PASSENGER và ví trên cùng tài khoản
    with mig.connect() as conn:
        uid = {"id": env_data["admin1"]}
        assert conn.execute(text("SELECT count(*) FROM wallets WHERE user_id = :id"), uid).scalar_one() == 1
        roles = set(conn.execute(text("SELECT role FROM user_roles WHERE user_id = :id"), uid).scalars())
        assert roles == {"ADMIN", "PASSENGER"}


def test_unlock_cannot_replace_second_admin_confirmation(client: TestClient, env_data):
    s, pw = env_data["suffix"], env_data["pw"]
    tok = _login_admin(client, f"admin1_{s}", pw)["access_token"]
    created = client.post(
        "/api/v1/admin/users",
        json={"phone": f"{env_data['new_phone_prefix']}20", "roles": [{"role": "ADMIN"}]},
        headers=_hdr(tok),
    ).json()
    assert created["status"] == "ACTIVE"
    # Giả lập dữ liệu cũ PENDING: không thể mở khóa vòng qua confirm/reject
    mig = create_engine(_migrate_url(), future=True)
    with mig.begin() as conn:
        conn.execute(text("UPDATE users SET status = 'PENDING' WHERE id = :id"), {"id": created["id"]})
    for action in ("unlock", "lock", "unlock"):
        r = client.post(f"/api/v1/admin/users/{created['id']}/{action}", json={"reason": "x"}, headers=_hdr(tok))
        assert r.status_code == 409, f"{action}: {r.text}"
    r = client.get(f"/api/v1/admin/users/{created['id']}", headers=_hdr(tok))
    assert r.json()["status"] == "PENDING"


def test_it_cannot_touch_manager_account(client: TestClient, env_data):
    tok = _login_admin(client, f"it_a_{env_data['suffix']}", env_data["pw"])["access_token"]
    for action, body in [
        ("offboard", {"reason": "x"}),
        ("phone-change", {"new_phone": f"{env_data['new_phone_prefix']}30", "reason": "x"}),
    ]:
        r = client.post(f"/api/v1/admin/users/{env_data['mgr_a']}/{action}", json=body, headers=_hdr(tok))
        assert r.status_code == 404, f"{action}: {r.text}"


def test_phone_change_to_used_number_is_conflict(client: TestClient, env_data):
    tok = _login_admin(client, f"it_a_{env_data['suffix']}", env_data["pw"])["access_token"]
    r = client.post(
        f"/api/v1/admin/users/{env_data['crew_a']}/phone-change",
        json={"new_phone": env_data["pax_phone"], "reason": "x"},
        headers=_hdr(tok),
    )
    assert (r.status_code, r.json()["code"]) == (409, "PHONE_EXISTS")


def test_staff_moves_to_another_company(client: TestClient, env_data):
    s, pw = env_data["suffix"], env_data["pw"]
    it_a = _hdr(_login_admin(client, f"it_a_{s}", pw)["access_token"])
    it_b = _hdr(_login_admin(client, f"it_b_{s}", pw)["access_token"])
    phone = f"{env_data['new_phone_prefix']}40"
    new_staff = {"phone": phone, "full_name": "Nhân viên chuyển", "roles": [{"role": "CREW"}]}
    uid = client.post("/api/v1/admin/users", json=new_staff, headers=it_a).json()["id"]

    r = client.post("/api/v1/admin/users", json=new_staff, headers=it_b)
    assert (r.status_code, r.json()["code"]) == (409, "PHONE_IN_OTHER_COMPANY")

    assert client.post(f"/api/v1/admin/users/{uid}/offboard", json={"reason": "x"}, headers=it_a).status_code == 200
    r = client.post("/api/v1/admin/users", json={**new_staff, "roles": [{"role": "CASHIER"}]}, headers=it_b)
    assert r.status_code == 201, r.text
    assert r.json()["id"] == uid
    assert r.json()["company_id"] == str(env_data["company_b"])
    assert [x["role"] for x in r.json()["roles"]] == ["CASHIER"]
    assert client.get(f"/api/v1/admin/users/{uid}", headers=it_a).status_code == 404


def test_account_scope_follows_rbac_matrix(client: TestClient, env_data):
    s, pw = env_data["suffix"], env_data["pw"]
    admin = _hdr(_login_admin(client, f"admin1_{s}", pw)["access_token"])
    mgr_a = _hdr(_login_admin(client, f"mgr_a_{s}", pw)["access_token"])
    it_a = _hdr(_login_admin(client, f"it_a_{s}", pw)["access_token"])

    # Admin: chỉ tài khoản cấp quản lý; nhân viên và khách không nằm trong phạm vi
    listed = {u["id"] for u in client.get("/api/v1/admin/users?limit=200", headers=admin).json()["items"]}
    assert str(env_data["mgr_a"]) in listed
    assert not listed & {str(env_data["crew_a"]), str(env_data["pax"])}
    assert client.get(f"/api/v1/admin/users/{env_data['crew_a']}", headers=admin).status_code == 404
    new_crew = {
        "phone": f"{env_data['new_phone_prefix']}60",
        "company_id": str(env_data["company_a"]),
        "roles": [{"role": "CREW"}],
    }
    assert client.post("/api/v1/admin/users", json=new_crew, headers=admin).json()["code"] == "ADMIN_ROLE_LIMIT"
    no_company = {"phone": f"{env_data['new_phone_prefix']}61", "roles": [{"role": "IT"}]}
    assert client.post("/api/v1/admin/users", json=no_company, headers=admin).json()["code"] == "COMPANY_REQUIRED"

    # Quản lý đơn vị khóa khẩn cấp được, mở khóa phải nhờ IT
    created = client.post("/api/v1/admin/users", json=new_crew, headers=it_a).json()
    assert created["phone"] == "*******" + new_crew["phone"][-3:]
    url = f"/api/v1/admin/users/{created['id']}"
    assert client.post(f"{url}/lock", json={"reason": "x"}, headers=mgr_a).status_code == 200
    assert client.post(f"{url}/unlock", json={"reason": "x"}, headers=mgr_a).status_code == 403
    assert client.post(f"{url}/unlock", json={"reason": "x"}, headers=it_a).status_code == 200
