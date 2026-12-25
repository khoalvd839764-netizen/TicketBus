"""Phản ánh dịch vụ: khách gửi, đơn vị của tuyến trả lời, Trung tâm (Vé và khách hàng) theo dõi."""

import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.core.database import get_app_engine
from app.core.security import create_access_token
from app.main import create_app
from tests.test_dot8_be09 import _mk_company, _mk_route, _mk_user
from tests.test_it_support_actions import _mk_session, _sql

client = TestClient(create_app())
ADMIN_URL = "/api/v1/admin/feedback"


def _headers(uid, app: str = "admin") -> dict[str, str]:
    sid = _mk_session(uid, app)
    return {"Authorization": f"Bearer {create_access_token(session_id=sid, user_id=uid, client=app)}"}


def _setup():
    with get_app_engine().begin() as conn:
        cid, other = _mk_company(conn, "FBA"), _mk_company(conn, "FBB")
        route = _mk_route(conn, cid)
        pax = _mk_user(conn, None, "PASSENGER")
        ids = {
            "mgr": _mk_user(conn, cid, "MANAGER", "COMPANY"),
            "other": _mk_user(conn, other, "MANAGER", "COMPANY"),
            "care": _mk_user(conn, None, "MANAGER", "CENTER_CARE"),
            "ops": _mk_user(conn, None, "MANAGER", "CENTER_OPS"),
            "it": _mk_user(conn, cid, "IT"),
        }
    headers = {k: _headers(v) for k, v in ids.items()}
    headers["pax"] = _headers(pax, "passenger")
    return route, pax, ids, headers


def _body(route, **kw):
    at = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    return {"kind": "LOST_ITEM", "route_id": str(route), "occurred_at": at, "description": "Quên túi", **kw}


def _listed(headers) -> list[str]:
    res = client.get(ADMIN_URL, headers=headers)
    assert res.status_code == 200, res.text
    return [i["id"] for i in res.json()["items"]]


def test_passenger_sends_company_of_route_replies_and_care_follows():
    route, pax, ids, h = _setup()
    created = client.post("/api/v1/passenger/feedback", headers=h["pax"], json=_body(route, vehicle_plate="51b-1"))
    assert created.status_code == 201, created.text
    fid = created.json()["id"]
    assert created.json()["vehicle_plate"] == "51B-1"

    item = next(i for i in client.get(ADMIN_URL, headers=h["mgr"]).json()["items"] if i["id"] == fid)
    phone = _sql("SELECT phone FROM users WHERE id = :u", u=pax)[0][0]
    assert item["phone_masked"].endswith(phone[-3:]) and phone not in str(item)
    assert fid in _listed(h["care"]) and fid not in _listed(h["other"])

    reply = f"{ADMIN_URL}/{fid}/reply"
    assert client.post(reply, headers=h["other"], json={"reply": "x"}).status_code == 404
    for who in ("care", "ops", "it"):
        assert client.post(reply, headers=h[who], json={"reply": "x"}).status_code == 403
    assert client.get(ADMIN_URL, headers=h["ops"]).status_code == 403
    assert client.get(ADMIN_URL, headers=h["it"]).status_code == 403
    assert client.post(reply, headers=h["mgr"], json={"reply": "Đã tìm thấy"}).status_code == 200
    assert client.post(reply, headers=h["mgr"], json={"reply": "lần hai"}).status_code == 409

    mine = client.get("/api/v1/passenger/feedback", headers=h["pax"]).json()["items"]
    assert mine[0]["status"] == "ANSWERED" and mine[0]["reply"] == "Đã tìm thấy"
    assert _sql("SELECT count(*) FROM notifications WHERE user_id = :u AND kind = 'FEEDBACK_REPLY'", u=pax)[0][0] == 1
    # Không đụng tới khiếu nại trừ tiền
    assert _sql("SELECT count(*) FROM complaints WHERE user_id = :u", u=pax)[0][0] == 0


def test_manager_cannot_reply_own_feedback():
    route, _, ids, h = _setup()
    _sql("INSERT INTO user_roles (user_id, role) VALUES (:u, 'PASSENGER')", u=ids["mgr"])
    mine = client.post("/api/v1/passenger/feedback", headers=_headers(ids["mgr"], "passenger"), json=_body(route))
    res = client.post(f"{ADMIN_URL}/{mine.json()['id']}/reply", headers=h["mgr"], json={"reply": "x"})
    assert res.status_code == 403, res.text


def test_feedback_input_limits():
    route, _, _, h = _setup()
    url = "/api/v1/passenger/feedback"
    old = (datetime.now(timezone.utc) - timedelta(days=31)).isoformat()
    assert client.post(url, headers=h["pax"], json=_body(route, occurred_at=old)).status_code == 422
    assert client.post(url, headers=h["pax"], json=_body(uuid.uuid4())).status_code == 404
    assert client.post(url, headers=h["pax"], json=_body(route, description="   ")).status_code == 422
    codes = [client.post(url, headers=h["pax"], json=_body(route)).status_code for _ in range(6)]
    assert codes == [201] * 5 + [429]
