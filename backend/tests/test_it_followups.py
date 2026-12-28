"""IT8 hỏi lại người gửi, IT9 tình trạng máy, IT10 nhật ký của đơn vị."""

import uuid

from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.main import create_app
from tests.test_it_support_actions import _mk_device, _mk_session, _setup, _sql
from tests.test_service_feedback import _headers

client = TestClient(create_app())
TICKETS = "/api/v1/admin/support-tickets"


def _env():
    e = _setup()
    e["h"] = {
        "it": _headers(e["it"].user_id),
        "other_it": _headers(e["other_it"].user_id),
        "mgr": _headers(e["mgr"]),
        "crew": _headers(e["crew"], "staff"),
    }
    return e


def test_it_asks_and_sender_answers():
    e = _env()
    url = f"{TICKETS}/{e['tid']}/messages"
    asked = client.post(url, headers=e["h"]["it"], json={"body": "Máy số mấy?"})
    assert asked.status_code == 201, asked.text
    assert client.post(url, headers=e["h"]["other_it"], json={"body": "xin chào"}).status_code == 404
    # Quản lý không gửi yêu cầu này thì không chen vào
    assert client.post(url, headers=e["h"]["mgr"], json={"body": "xin chào"}).status_code == 403
    notified = _sql("SELECT count(*) FROM notifications WHERE user_id = :u AND kind = 'SUPPORT_QUESTION'", u=e["crew"])
    assert notified[0][0] == 1

    answered = client.post(
        f"/api/v1/staff/support-tickets/{e['tid']}/notes", headers=e["h"]["crew"], json={"note": "Máy số 3"}
    )
    assert answered.status_code == 200, answered.text
    thread = client.get(f"{TICKETS}/{e['tid']}", headers=e["h"]["it"]).json()["messages"]
    assert [(m["from_it"], m["body"]) for m in thread] == [(True, "Máy số mấy?"), (False, "Máy số 3")]

    _sql(
        "UPDATE support_tickets SET status = 'RESOLVED', resolved_at = now(), resolution = 'x' WHERE id = :i",
        i=e["tid"],
    )
    assert client.post(url, headers=e["h"]["it"], json={"body": "còn lỗi?"}).status_code == 409


def test_manager_can_message_while_ticket_waits_for_manager():
    e = _env()
    url, detail = f"{TICKETS}/{e['tid']}/messages", f"{TICKETS}/{e['tid']}"
    assert client.get(detail, headers=e["h"]["mgr"]).json()["can_message"] is False
    assert client.get(detail, headers=e["h"]["it"]).json()["can_message"] is True

    _sql("UPDATE support_tickets SET status = 'WAITING_MANAGER' WHERE id = :i", i=e["tid"])
    assert client.get(detail, headers=e["h"]["mgr"]).json()["can_message"] is True
    listed = client.get(TICKETS, headers=e["h"]["mgr"]).json()["items"]
    assert next(t for t in listed if t["id"] == str(e["tid"]))["can_message"] is True
    sent = client.post(url, headers=e["h"]["mgr"], json={"body": "Tôi đã gọi xác nhận số mới"})
    assert sent.status_code == 201, sent.text
    last = sent.json()["messages"][-1]
    assert (last["from_it"], last["body"]) == (False, "Tôi đã gọi xác nhận số mới") and last["author_name"]
    told = _sql("SELECT title FROM notifications WHERE user_id = :u ORDER BY created_at DESC LIMIT 1", u=e["crew"])
    assert told[0][0] == "Quản lý đơn vị trả lời yêu cầu"
    # IT đơn vị khác vẫn không thấy yêu cầu
    assert client.post(url, headers=e["h"]["other_it"], json={"body": "xin chào"}).status_code == 404

    _sql("UPDATE support_tickets SET status = 'IN_PROGRESS' WHERE id = :i", i=e["tid"])
    assert client.post(url, headers=e["h"]["mgr"], json={"body": "nhắn thêm"}).status_code == 403


def test_pos_reports_status_and_it_sees_no_money():
    e = _env()
    did = _mk_device(e["cid"], e["crew"], "ACTIVE")
    sid = _mk_session(e["crew"], "pos", device=did)
    token = create_access_token(session_id=sid, user_id=e["crew"], client="pos")
    head = {"Authorization": f"Bearer {token}"}
    body = {"app_version": "1.2.0", "pending_count": 4, "battery_pct": 55}
    assert client.post("/api/v1/pos/device-status", headers=head, json=body).status_code == 200
    assert client.post("/api/v1/pos/device-status", headers=e["h"]["it"], json=body).status_code == 403

    listed = client.get("/api/v1/admin/devices", headers=e["h"]["it"]).json()["items"]
    item = next(d for d in listed if d["id"] == str(did))
    assert (item["app_version"], item["pending_count"], item["battery_pct"]) == ("1.2.0", 4, 55)
    assert item["last_contact_at"] and not [k for k in item if "cash" in k or "amount" in k]
    other = client.get("/api/v1/admin/devices", headers=e["h"]["other_it"]).json()["items"]
    assert str(did) not in {d["id"] for d in other}


def _log(action: str, entity: str, entity_id, actor) -> str:
    log_id = uuid.uuid4()
    _sql(
        "INSERT INTO audit_logs (id, actor_id, action, entity, entity_id) VALUES (:id, :a, :ac, :en, :eid)",
        id=log_id, a=actor, ac=action, en=entity, eid=entity_id,
    )
    return str(log_id)


def test_unit_audit_log_stays_inside_the_unit():
    e = _env()
    it, other_it = e["it"].user_id, e["other_it"].user_id
    did = _mk_device(e["cid"], e["crew"], "ACTIVE")
    mine = {_log("USER_LOCK", "users", e["crew"], it), _log("DEVICE_REVOKE", "devices", did, it)}
    hidden = {
        _log("REVEAL_PHONE", "users", e["crew"], it),  # không thuộc loại IT được xem
        _log("USER_PHONE_CHANGE_CONFIRM", "users", e["mgr"], None),  # Admin làm trên tài khoản quản lý
        _log("USER_LOCK", "users", uuid.uuid4(), other_it),
    }
    res = client.get("/api/v1/admin/unit-audit-logs?limit=100", headers=e["h"]["it"])
    assert res.status_code == 200, res.text
    ids = {i["id"] for i in res.json()["items"]}
    assert mine <= ids and not ids & hidden
    other = client.get("/api/v1/admin/unit-audit-logs?limit=100", headers=e["h"]["other_it"]).json()["items"]
    assert not mine & {i["id"] for i in other}
    assert client.get("/api/v1/admin/unit-audit-logs", headers=e["h"]["mgr"]).status_code == 403
