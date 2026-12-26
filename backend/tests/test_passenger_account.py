"""Thông tin tài khoản khách: ngày tạo, thiết bị, thông báo, ưu đãi đối tượng; trần ngày ở Trang chủ."""

import uuid

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.main import app
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from tests.test_dot6_fixes import JPEG
from tests.test_ts01_be02_be03 import _create_user, _login_admin, _login_passenger

client = TestClient(app)


def _passenger() -> tuple[uuid.UUID, dict[str, str]]:
    user_id, _, phone = _create_user(role="PASSENGER")
    token, _ = _login_passenger(client, phone)
    return user_id, {"Authorization": f"Bearer {token}"}


def _me(headers) -> dict:
    res = client.get("/api/v1/passenger/me", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_new_account_has_no_concession_and_no_cap():
    _, hdrs = _passenger()
    me = _me(hdrs)
    assert me["status"] == "ACTIVE" and me["created_at"]
    assert me["concession"] is None and me["birth_year"] is None
    assert me["unread_notifications"] == 0
    assert me["concession_rules"]["elderly_min_age"] >= 1
    assert client.get("/api/v1/passenger/home", headers=hdrs).json()["daily_cap"] is None


def test_elderly_ekyc_records_activation_date_once():
    user_id, hdrs = _passenger()
    body = {"cccd_number": f"{uuid.uuid4().int % 10**12:012d}", "birth_year": 1950, "cccd_front_base64": JPEG}
    assert client.post("/api/v1/passenger/ekyc/verify", json=body, headers=hdrs).status_code == 200
    assert _me(hdrs)["concession"] is None  # người cao tuổi chờ duyệt
    _, username, _ = _create_user(role="MANAGER", scope="CENTER_CARE")
    care = {"Authorization": f"Bearer {_login_admin(client, username)}"}
    assert client.post(f"/api/v1/admin/ekyc-profiles/{user_id}/approve", headers=care).status_code == 200
    first = _me(hdrs)["concession"]
    assert first["kind"] == "ELDERLY" and first["since"] and first["until"] is None
    assert client.post("/api/v1/passenger/ekyc/verify", json=body, headers=hdrs).status_code == 200
    assert _me(hdrs)["concession"]["since"] == first["since"]


def test_expired_student_concession_is_hidden_and_staff_notices_not_counted():
    user_id, hdrs = _passenger()
    with Session(get_app_engine()) as db:
        db.execute(
            text("UPDATE users SET concession = 'STUDENT', concession_until = DATE '2020-09-30' WHERE id = :id"),
            {"id": user_id},
        )
        db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:a, :id, 'INFO', 'a', 'a', NULL), (:b, :id, 'INFO', 'b', 'b', '{"audience": "STAFF"}')
                """
            ),
            {"a": uuid.uuid4(), "b": uuid.uuid4(), "id": user_id},
        )
        db.commit()
    me = _me(hdrs)
    assert me["concession"] is None
    assert me["unread_notifications"] == 1


def test_home_daily_cap_is_rides_times_highest_fare_today(monkeypatch):
    monkeypatch.setattr(FareWalletRepository, "get_cap_stats_in_range", lambda self, *a, **k: (6000, 6000))
    _, hdrs = _passenger()
    with Session(get_app_engine()) as db:
        rides = db.execute(
            text("SELECT value FROM fare_policies WHERE key = 'CAP_DAY_RIDES' ORDER BY valid_from DESC LIMIT 1")
        ).scalar()
    assert client.get("/api/v1/passenger/home", headers=hdrs).json()["daily_cap"] == int(rides or 3) * 6000
