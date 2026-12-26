from __future__ import annotations

from fastapi.testclient import TestClient
from test_ts01_be02_be03 import _create_company, _create_user, _login_admin

from app.main import app

REFRESH = "/api/v1/admin/auth/refresh"


def _login() -> tuple[TestClient, str]:
    client = TestClient(app)
    _, username, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=_create_company("Cookie"))
    return client, _login_admin(client, username)


def test_refresh_token_only_in_httponly_cookie():
    client, _ = _login()
    old = client.cookies.get("tb_admin_refresh", path="/api/v1/admin/auth")
    assert old
    r = client.post(REFRESH, json={})
    assert r.status_code == 200, r.text
    assert r.json()["refresh_token"] == "" and old not in r.text
    header = r.headers["set-cookie"].lower()
    assert "httponly" in header and "samesite=strict" in header and "path=/api/v1/admin/auth" in header
    # Token cũ đã đổi, không dùng lại được
    stale = TestClient(app, cookies={"tb_admin_refresh": old}).post(REFRESH, json={})
    assert stale.status_code == 401


def test_refresh_without_cookie_or_with_body_token_rejected():
    client, _ = _login()
    token = client.cookies.get("tb_admin_refresh", path="/api/v1/admin/auth")
    assert TestClient(app).post(REFRESH, json={}).status_code == 401
    assert TestClient(app).post(REFRESH, json={"refresh_token": token}).status_code == 401


def test_logout_clears_cookie_and_session():
    client, access = _login()
    token = client.cookies.get("tb_admin_refresh", path="/api/v1/admin/auth")
    assert client.post("/api/v1/admin/auth/logout", headers={"Authorization": f"Bearer {access}"}).status_code == 200
    assert not client.cookies.get("tb_admin_refresh", path="/api/v1/admin/auth")
    assert TestClient(app, cookies={"tb_admin_refresh": token}).post(REFRESH, json={}).status_code == 401


def test_other_clients_keep_token_in_body():
    r = TestClient(app).post("/api/v1/passenger/auth/refresh", json={"refresh_token": ""})
    assert r.status_code == 401 and "set-cookie" not in r.headers
