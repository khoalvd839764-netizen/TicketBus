from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text
from test_ts01_be02_be03 import _create_company, _create_user, _login_admin

from app.core.config import get_settings
from app.core.database import get_app_engine
from app.core.security import hash_secret
from app.main import app

LOGIN = "/api/v1/admin/auth/login"
LOGOUT = "/api/v1/admin/auth/logout"
TRUSTED = "/api/v1/admin/auth/trusted-browsers"
TRUSTED_COOKIE = "tb_admin_trusted"
TRUSTED_PATH = "/api/v1/admin/auth/login"
PW = "TestPass@123"


def _hdr(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login_otp(
    client: TestClient,
    username: str,
    password: str = PW,
    *,
    remember_browser: bool | None = None,
) -> tuple[dict, object]:
    r1 = client.post(LOGIN, json={"username": username, "password": password})
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert d1.get("otp_required") is True
    payload: dict[str, object] = {
        "username": username,
        "password": password,
        "challenge_id": d1["challenge_id"],
        "otp_code": d1["dev_otp"],
    }
    if remember_browser is not None:
        payload["remember_browser"] = remember_browser
    r2 = client.post(LOGIN, json=payload)
    assert r2.status_code == 200, r2.text
    return r2.json(), r2


def _get_trusted_cookie_header(resp: object) -> str:
    set_cookies = resp.headers.get_list("set-cookie")  # type: ignore[attr-defined]
    for sc in set_cookies:
        if sc.startswith(f"{TRUSTED_COOKIE}="):
            return sc
    return ""


def _active_rows(user_id: uuid.UUID) -> list[dict]:
    with get_app_engine().connect() as conn:
        rows = (
            conn.execute(
                text(
                    """
                    SELECT * FROM trusted_browsers
                    WHERE user_id = :uid AND revoked_at IS NULL AND expires_at > now()
                    ORDER BY created_at DESC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
    return [dict(r) for r in rows]


def _all_rows(user_id: uuid.UUID) -> list[dict]:
    with get_app_engine().connect() as conn:
        rows = (
            conn.execute(
                text("SELECT * FROM trusted_browsers WHERE user_id = :uid ORDER BY created_at DESC"),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
    return [dict(r) for r in rows]


def test_no_remember_checkbox_still_requires_otp():
    uid, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    client = TestClient(app)
    body, resp = _login_otp(client, uname)
    assert _get_trusted_cookie_header(resp) == ""
    assert _all_rows(uid) == []
    assert client.post(LOGOUT, headers=_hdr(body["access_token"])).status_code == 200

    nxt = client.post(LOGIN, json={"username": uname, "password": PW})
    assert nxt.status_code == 200
    assert nxt.json()["otp_required"] is True

    _, resp2 = _login_otp(client, uname, remember_browser=False)
    assert _get_trusted_cookie_header(resp2) == ""
    assert _all_rows(uid) == []


def test_remember_browser_skips_otp_logs_audit_no_token_leak_no_expiry_extension():
    uid, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    client = TestClient(app)
    body1, resp1 = _login_otp(client, uname, remember_browser=True)

    sc = _get_trusted_cookie_header(resp1)
    assert sc, "Expected tb_admin_trusted Set-Cookie header"
    sc_l = sc.lower()
    assert "httponly" in sc_l
    assert "samesite=strict" in sc_l
    assert f"path={TRUSTED_PATH}" in sc_l
    assert f"max-age={get_settings().trusted_browser_ttl_seconds}" in sc_l

    raw_cookie = client.cookies.get(TRUSTED_COOKIE, path=TRUSTED_PATH)
    assert raw_cookie and len(raw_cookie) >= 43
    assert raw_cookie not in resp1.text
    assert "trusted_token" not in body1

    rows = _active_rows(uid)
    assert len(rows) == 1
    row = rows[0]
    assert bytes(row["token_hash"]) == hash_secret(raw_cookie)
    assert bytes(row["token_hash"]) != raw_cookie.encode()
    original_expires = row["expires_at"]
    assert timedelta(days=29) < (original_expires - row["created_at"]) <= timedelta(days=30, seconds=5)

    # Đăng xuất thường KHÔNG xóa ghi nhớ
    assert client.post(LOGOUT, headers=_hdr(body1["access_token"])).status_code == 200
    assert len(_active_rows(uid)) == 1

    # Lần sau chỉ cần mật khẩu, không hỏi OTP, không gia hạn expires_at
    r_skip = client.post(LOGIN, json={"username": uname, "password": PW})
    assert r_skip.status_code == 200, r_skip.text
    b_skip = r_skip.json()
    assert "otp_required" not in b_skip
    assert b_skip["access_token"]
    assert b_skip["refresh_token"] == ""
    assert raw_cookie not in r_skip.text

    after_rows = _active_rows(uid)
    assert len(after_rows) == 1
    assert after_rows[0]["expires_at"] == original_expires

    # Audit ADMIN_LOGIN ghi rõ cách xác thực, KHÔNG chứa token
    with get_app_engine().connect() as conn:
        audits = (
            conn.execute(
                text(
                    """
                    SELECT entity_id, after FROM audit_logs
                    WHERE actor_id = :uid AND action = 'ADMIN_LOGIN'
                    ORDER BY at ASC
                    """
                ),
                {"uid": uid},
            )
            .mappings()
            .all()
        )
    assert len(audits) == 2
    assert audits[0]["after"]["auth_method"] == "password_otp"
    assert audits[0]["after"]["remember_browser"] is True
    assert audits[1]["after"]["auth_method"] == "password_trusted_browser"
    assert audits[1]["after"]["trusted_browser_id"] == str(row["id"])
    for a in audits:
        assert raw_cookie not in str(a["after"])


def test_wrong_password_with_trusted_cookie_identical_response():
    _, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    trusted_client = TestClient(app)
    _login_otp(trusted_client, uname, remember_browser=True)
    plain_client = TestClient(app)

    r_trusted = trusted_client.post(LOGIN, json={"username": uname, "password": "WrongPassword!"})
    r_plain = plain_client.post(LOGIN, json={"username": uname, "password": "WrongPassword!"})

    assert r_trusted.status_code == 401
    assert r_plain.status_code == 401
    assert r_trusted.json() == r_plain.json()
    assert "set-cookie" not in r_trusted.headers
    assert "set-cookie" not in r_plain.headers


def test_trusted_cookie_secure_flag_outside_dev(monkeypatch):
    _, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    client = TestClient(app)
    r1 = client.post(LOGIN, json={"username": uname, "password": PW})
    assert r1.status_code == 200 and r1.json()["otp_required"] is True
    d1 = r1.json()
    monkeypatch.setattr(get_settings(), "app_env", "demo")
    resp = client.post(
        LOGIN,
        json={
            "username": uname,
            "password": PW,
            "challenge_id": d1["challenge_id"],
            "otp_code": d1["dev_otp"],
            "remember_browser": True,
        },
    )
    assert resp.status_code == 200, resp.text
    sc = _get_trusted_cookie_header(resp).lower()
    assert "secure" in sc
    assert "httponly" in sc
    assert "samesite=strict" in sc


def test_shared_browser_multiple_accounts_isolated_and_preserved():
    uid_a, uname_a, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    uid_b, uname_b, _ = _create_user(role="MANAGER", scope="CENTER_CARE")
    shared = TestClient(app)

    tok_a_body, _ = _login_otp(shared, uname_a, remember_browser=True)
    assert shared.post(LOGOUT, headers=_hdr(tok_a_body["access_token"])).status_code == 200

    # Tài khoản B không dùng được ghi nhớ của A
    b_step1 = shared.post(LOGIN, json={"username": uname_b, "password": PW})
    assert b_step1.status_code == 200
    assert b_step1.json()["otp_required"] is True

    # Tài khoản B chọn nhớ -> không đè mất ghi nhớ của A
    tok_b_body, _ = _login_otp(shared, uname_b, remember_browser=True)
    cookie_val = shared.cookies.get(TRUSTED_COOKIE, path=TRUSTED_PATH)
    assert cookie_val and len(cookie_val.split(".")) == 2

    # Cả A và B đều bỏ qua OTP trên cùng trình duyệt
    assert "otp_required" not in shared.post(LOGIN, json={"username": uname_a, "password": PW}).json()
    assert "otp_required" not in shared.post(LOGIN, json={"username": uname_b, "password": PW}).json()

    # A tự quên mọi trình duyệt -> A phải OTP, B vẫn vào được ngay
    a_login = shared.post(LOGIN, json={"username": uname_a, "password": PW}).json()
    assert shared.delete(TRUSTED, headers=_hdr(a_login["access_token"])).json() == {
        "status": "ok",
        "revoked_count": 1,
    }
    assert shared.post(LOGIN, json={"username": uname_a, "password": PW}).json()["otp_required"] is True
    assert "otp_required" not in shared.post(LOGIN, json={"username": uname_b, "password": PW}).json()
    assert len(_active_rows(uid_a)) == 0
    assert len(_active_rows(uid_b)) == 1
    assert tok_b_body["access_token"]


def test_tampered_expired_revoked_cookie_requires_otp():
    uid, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    client = TestClient(app)
    _login_otp(client, uname, remember_browser=True)
    good = client.cookies.get(TRUSTED_COOKIE, path=TRUSTED_PATH)
    assert good

    # Bị sửa
    tampered = TestClient(app, cookies={TRUSTED_COOKIE: good[:-2] + ("AA" if not good.endswith("AA") else "BB")})
    assert tampered.post(LOGIN, json={"username": uname, "password": PW}).json()["otp_required"] is True

    # Rác / quá dài không gây 500
    junk = TestClient(app, cookies={TRUSTED_COOKIE: "x" * 5000})
    r_junk = junk.post(LOGIN, json={"username": uname, "password": PW})
    assert r_junk.status_code == 200 and r_junk.json()["otp_required"] is True

    # Hết hạn
    with get_app_engine().begin() as conn:
        conn.execute(
            text("UPDATE trusted_browsers SET created_at = now() - interval '31 days', expires_at = now() - interval '1 minute' WHERE user_id = :uid"),
            {"uid": uid},
        )
    assert client.post(LOGIN, json={"username": uname, "password": PW}).json()["otp_required"] is True

    # Đã thu hồi
    client2 = TestClient(app)
    _login_otp(client2, uname, remember_browser=True)
    with get_app_engine().begin() as conn:
        conn.execute(
            text("UPDATE trusted_browsers SET revoked_at = now(), revoked_reason = 'TEST' WHERE user_id = :uid AND revoked_at IS NULL"),
            {"uid": uid},
        )
    assert client2.post(LOGIN, json={"username": uname, "password": PW}).json()["otp_required"] is True


def test_revoke_on_password_change():
    uid, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    client = TestClient(app)
    body, _ = _login_otp(client, uname, remember_browser=True)
    new_pw = "NewStrong@456"
    r = client.post(
        "/api/v1/admin/auth/change-password",
        headers=_hdr(body["access_token"]),
        json={"old_password": PW, "new_password": new_pw},
    )
    assert r.status_code == 200, r.text
    assert _all_rows(uid)[0]["revoked_reason"] == "PASSWORD_CHANGE"
    assert client.post(LOGIN, json={"username": uname, "password": new_pw}).json()["otp_required"] is True


def test_revoke_on_password_reset():
    uid, uname, phone = _create_user(role="MANAGER", scope="CENTER_OPS")
    client = TestClient(app)
    _login_otp(client, uname, remember_browser=True)
    req = client.post("/api/v1/auth/password-reset/request", json={"phone": phone}).json()
    new_pw = "ResetPass@789"
    r = client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"phone": phone, "challenge_id": req["challenge_id"], "code": req["dev_otp"], "new_password": new_pw},
    )
    assert r.status_code == 200, r.text
    assert _all_rows(uid)[0]["revoked_reason"] == "PASSWORD_RESET"
    assert client.post(LOGIN, json={"username": uname, "password": new_pw}).json()["otp_required"] is True


def test_revoke_on_phone_change():
    _, admin1_u, _ = _create_user(role="ADMIN")
    uid, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    admin1 = _login_admin(TestClient(app), admin1_u)

    target_client = TestClient(app)
    _login_otp(target_client, uname, remember_browser=True)

    new_phone = f"09{uuid.uuid4().int % 100_000_000:08d}"
    r_req = TestClient(app).post(
        f"/api/v1/admin/users/{uid}/phone-change",
        headers=_hdr(admin1),
        json={"new_phone": new_phone, "reason": "Đổi số công tác"},
    )
    assert r_req.status_code == 200, r_req.text
    assert r_req.json()["pending_phone"] is None
    assert _all_rows(uid)[0]["revoked_reason"] == "PHONE_CHANGE"
    assert target_client.post(LOGIN, json={"username": uname, "password": PW}).json()["otp_required"] is True


def test_revoke_on_lock_and_unlock_still_requires_otp():
    _, admin_u, _ = _create_user(role="ADMIN")
    uid, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    admin = _login_admin(TestClient(app), admin_u)
    target_client = TestClient(app)
    _login_otp(target_client, uname, remember_browser=True)

    assert (
        TestClient(app)
        .post(f"/api/v1/admin/users/{uid}/lock", headers=_hdr(admin), json={"reason": "Nghi lộ mật khẩu"})
        .status_code
        == 200
    )
    assert _all_rows(uid)[0]["revoked_reason"] == "USER_LOCK"
    assert (
        TestClient(app)
        .post(f"/api/v1/admin/users/{uid}/unlock", headers=_hdr(admin), json={"reason": "Đã xác minh"})
        .status_code
        == 200
    )
    assert target_client.post(LOGIN, json={"username": uname, "password": PW}).json()["otp_required"] is True


def test_revoke_on_role_and_scope_change():
    _, admin_u, _ = _create_user(role="ADMIN")
    cid = _create_company("TB Role")
    uid, uname, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=cid)
    admin = _login_admin(TestClient(app), admin_u)
    target_client = TestClient(app)
    _login_otp(target_client, uname, remember_browser=True)

    # Đổi vai trò COMPANY MANAGER -> IT
    r1 = TestClient(app).patch(
        f"/api/v1/admin/users/{uid}",
        headers=_hdr(admin),
        json={"roles": [{"role": "IT", "scope": None}]},
    )
    assert r1.status_code == 200, r1.text
    assert _all_rows(uid)[0]["revoked_reason"] == "ROLE_CHANGE"
    assert target_client.post(LOGIN, json={"username": uname, "password": PW}).json()["otp_required"] is True

    # Đổi phạm vi Trung tâm CENTER_OPS -> CENTER_CARE (có hiệu lực ngay, thu hồi trình duyệt đã nhớ)
    uid2, uname2, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    c2 = TestClient(app)
    _login_otp(c2, uname2, remember_browser=True)
    r2 = TestClient(app).patch(
        f"/api/v1/admin/users/{uid2}",
        headers=_hdr(admin),
        json={"roles": [{"role": "MANAGER", "scope": "CENTER_CARE"}]},
    )
    assert r2.status_code == 200, r2.text
    assert r2.json()["status"] == "ACTIVE"
    assert _all_rows(uid2)[0]["revoked_reason"] == "ROLE_CHANGE"
    assert c2.post(LOGIN, json={"username": uname2, "password": PW}).json()["otp_required"] is True


def test_revoke_on_offboard():
    cid = _create_company("TB Offboard")
    _, it_u, _ = _create_user(role="IT", company_id=cid)
    uid, _, _ = _create_user(role="CREW", company_id=cid)
    it_tok = _login_admin(TestClient(app), it_u)
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO trusted_browsers (id, user_id, token_hash, device_label, expires_at)
                VALUES (:id, :uid, :th, 'Chrome', now() + interval '30 days')
                """
            ),
            {"id": uuid.uuid4(), "uid": uid, "th": hash_secret(f"off-{uuid.uuid4().hex}")},
        )
    r = TestClient(app).post(
        f"/api/v1/admin/users/{uid}/offboard",
        headers=_hdr(it_tok),
        json={"reason": "Nghỉ việc"},
    )
    assert r.status_code == 200, r.text
    assert _all_rows(uid)[0]["revoked_reason"] == "USER_OFFBOARD"


def test_revoke_on_remote_session_revoke():
    _, admin_u, _ = _create_user(role="ADMIN")
    uid, uname, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    admin = _login_admin(TestClient(app), admin_u)
    target_client = TestClient(app)
    body, _ = _login_otp(target_client, uname, remember_browser=True)
    sid = body["session"]["session_id"]

    r = TestClient(app).post(
        f"/api/v1/admin/sessions/{sid}/revoke",
        headers=_hdr(admin),
        json={"reason": "Nghi ngờ truy cập lạ"},
    )
    assert r.status_code == 200, r.text
    assert _all_rows(uid)[0]["revoked_reason"] == "SESSION_REVOKE_REMOTE"
    assert target_client.post(LOGIN, json={"username": uname, "password": PW}).json()["otp_required"] is True


def test_forget_trusted_browsers_self_only_and_count():
    uid_a, uname_a, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    uid_b, uname_b, _ = _create_user(role="MANAGER", scope="CENTER_CARE")
    ca1, ca2, cb = TestClient(app), TestClient(app), TestClient(app)

    ba1, _ = _login_otp(ca1, uname_a, remember_browser=True)
    _login_otp(ca2, uname_a, remember_browser=True)
    bb, _ = _login_otp(cb, uname_b, remember_browser=True)

    # Thêm 1 dòng hết hạn không được tính vào count
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO trusted_browsers (id, user_id, token_hash, device_label, created_at, expires_at)
                VALUES (:id, :uid, :th, 'Old', now() - interval '35 days', now() - interval '5 days')
                """
            ),
            {"id": uuid.uuid4(), "uid": uid_a, "th": hash_secret(f"exp-{uuid.uuid4().hex}")},
        )

    assert ca1.get(TRUSTED, headers=_hdr(ba1["access_token"])).json() == {"count": 2}
    assert cb.get(TRUSTED, headers=_hdr(bb["access_token"])).json() == {"count": 1}

    # A xóa chỉ ảnh hưởng A, phiên hiện tại của A vẫn dùng được
    res = ca1.delete(TRUSTED, headers=_hdr(ba1["access_token"]))
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "revoked_count": 2}
    assert ca1.get(TRUSTED, headers=_hdr(ba1["access_token"])).json() == {"count": 0}
    assert cb.get(TRUSTED, headers=_hdr(bb["access_token"])).json() == {"count": 1}
    assert len(_active_rows(uid_a)) == 0
    assert len(_active_rows(uid_b)) == 1


def test_revoke_helper_on_company_terminate():
    from sqlalchemy.orm import Session
    from app.modules.identity.application.be10_service import Be10Service

    cid = _create_company("TB Term")
    mgr_id, mgr_u, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=cid)
    it_id, it_u, _ = _create_user(role="IT", company_id=cid)
    _login_otp(TestClient(app), mgr_u, remember_browser=True)
    _login_otp(TestClient(app), it_u, remember_browser=True)
    assert len(_active_rows(mgr_id)) == 1
    assert len(_active_rows(it_id)) == 1

    # Gọi trực tiếp logic terminate của Be10Service
    with Session(get_app_engine()) as db:
        Be10Service(db).apply_company_change(
            f"company:{cid}:terminate",
            {"reason": "Hết hợp đồng"},
        )
        db.commit()

    assert len(_active_rows(mgr_id)) == 0
    assert len(_active_rows(it_id)) == 0
    assert _all_rows(mgr_id)[0]["revoked_reason"] == "COMPANY_TERMINATED"
    assert _all_rows(it_id)[0]["revoked_reason"] == "COMPANY_TERMINATED"
