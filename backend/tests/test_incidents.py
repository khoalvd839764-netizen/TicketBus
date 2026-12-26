"""SOS: chỉ quản lý đúng đơn vị (và Trung tâm) thấy; gửi lại không trùng; không đóng thiếu cách xử lý."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.main import app
from test_dot6_fixes import _one, _route, _shift, _sql
from test_ts01_be02_be03 import _create_company, _create_user, _login_admin

client = TestClient(app)


def _manager(company_id: uuid.UUID | None) -> dict[str, str]:
    _, username, _ = _create_user(role="MANAGER", scope="COMPANY" if company_id else "CENTER_OPS", company_id=company_id)
    return {"Authorization": f"Bearer {_login_admin(client, username)}"}


def _ids(headers) -> list[str]:
    res = client.get("/api/v1/admin/incidents", headers=headers)
    assert res.status_code == 200, res.text
    return [i["id"] for i in res.json()["items"]]


def test_sos_reaches_only_own_company_and_center():
    ctx = _shift(client, _route())
    company = _one("SELECT company_id FROM shifts WHERE id=:i", i=ctx["shift_id"])
    own, center = _manager(company), _manager(None)
    other = _manager(_create_company(f"SOS-{uuid.uuid4().hex[:8]}"))
    body = {"id": str(uuid.uuid4()), "shift_id": ctx["shift_id"], "pressed_at": datetime.now(timezone.utc).isoformat()}

    for _ in range(2):  # gửi lại cùng mã
        sent = client.post("/api/v1/pos/incidents", headers=ctx["pos_headers"], json=body)
        assert sent.status_code == 200, sent.text
    assert sent.json()["status"] == "NEW" and sent.json()["kind"] == "UNSPECIFIED"
    assert _one("SELECT count(*) FROM incidents WHERE shift_id=:i", i=ctx["shift_id"]) == 1

    url = f"/api/v1/pos/incidents/{body['id']}"
    assert client.post(url, headers=ctx["pos_headers"], json={"kind": "MEDICAL"}).json()["kind"] == "MEDICAL"
    assert client.post("/api/v1/pos/incidents", headers=ctx["pos_headers"], json=body).json()["kind"] == "MEDICAL"
    flagged = client.post(url, headers=ctx["pos_headers"], json={"false_alarm": True}).json()
    assert (flagged["false_alarm"], flagged["status"]) == (True, "NEW")  # máy không tự hủy được

    assert body["id"] in _ids(own) and body["id"] in _ids(center) and body["id"] not in _ids(other)
    admin_url = f"/api/v1/admin/incidents/{body['id']}"
    assert client.post(f"{admin_url}/ack", headers=other).status_code == 404

    acked = client.post(f"{admin_url}/ack", headers=own).json()
    assert acked["status"] == "ACKNOWLEDGED"
    assert client.get(url, headers=ctx["pos_headers"]).json()["acked_by_name"] == acked["acked_by_name"]
    assert client.post(f"{admin_url}/resolve", headers=own, json={"note": "   "}).status_code == 400
    assert client.post(f"{admin_url}/resolve", headers=own, json={"note": "Đã gọi 115"}).json()["status"] == "RESOLVED"
    assert body["id"] not in _ids(own)
    assert client.post(url, headers=ctx["pos_headers"], json={"kind": "FIRE"}).status_code == 409
    assert _one("SELECT count(*) FROM audit_logs WHERE entity_id=:i", i=body["id"]) == 2


def test_history_keeps_closed_alarms_and_filters_by_company_and_kind():
    ctx = _shift(client, _route())
    company = _one("SELECT company_id FROM shifts WHERE id=:i", i=ctx["shift_id"])
    own, other = _manager(company), _manager(_create_company(f"SOS-{uuid.uuid4().hex[:8]}"))
    ids = []
    for kind in ("FIRE", "BREAKDOWN"):
        body = {"id": str(uuid.uuid4()), "shift_id": ctx["shift_id"], "kind": kind,
                "pressed_at": datetime.now(timezone.utc).isoformat()}
        assert client.post("/api/v1/pos/incidents", headers=ctx["pos_headers"], json=body).status_code == 200
        ids.append(body["id"])
    client.post(f"/api/v1/admin/incidents/{ids[0]}/resolve", headers=own, json={"note": "Đã dập"})

    url = "/api/v1/admin/incidents/history"
    all_mine = client.get(url, headers=own).json()["items"]
    assert [i["id"] for i in all_mine] == ids[::-1]
    closed = all_mine[1]
    assert (closed["status"], closed["resolution_note"], bool(closed["resolved_by_name"])) == ("RESOLVED", "Đã dập", True)
    assert [i["id"] for i in client.get(url, headers=own, params={"kind": "FIRE"}).json()["items"]] == [ids[0]]
    assert client.get(url, headers=own, params={"to": "2000-01-01"}).json()["items"] == []
    page = client.get(url, headers=own, params={"limit": 1}).json()
    rest = client.get(url, headers=own, params={"limit": 1, "cursor": page["next_cursor"]}).json()
    assert [page["items"][0]["id"], rest["items"][0]["id"]] == ids[::-1] and rest["next_cursor"] is None
    assert client.get(url, headers=other).json()["items"] == []


def test_emergency_escalates_at_once_and_breakdown_only_after_deadline():
    ctx = _shift(client, _route())
    body = {"id": str(uuid.uuid4()), "shift_id": ctx["shift_id"], "pressed_at": datetime.now(timezone.utc).isoformat()}
    url = f"/api/v1/pos/incidents/{body['id']}"
    # Lúc mới bấm chưa chọn loại: coi là khẩn cấp
    assert client.post("/api/v1/pos/incidents", headers=ctx["pos_headers"], json=body).json()["escalated"] is True
    for kind in ("BREAKDOWN", "OTHER"):
        assert client.post(url, headers=ctx["pos_headers"], json={"kind": kind}).json()["escalated"] is False
    _sql("UPDATE incidents SET received_at = now() - interval '10 minutes' WHERE id=:i", i=body["id"])
    assert client.get(url, headers=ctx["pos_headers"]).json()["escalated"] is True


def test_cannot_raise_for_another_crew_shift():
    mine, theirs = _shift(client, _route()), _shift(client, _route())
    body = {"id": str(uuid.uuid4()), "shift_id": theirs["shift_id"], "pressed_at": datetime.now(timezone.utc).isoformat()}
    assert client.post("/api/v1/pos/incidents", headers=mine["pos_headers"], json=body).status_code == 404
