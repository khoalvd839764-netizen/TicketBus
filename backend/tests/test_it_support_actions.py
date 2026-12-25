"""IT1, IT2: xử lý ngay trong yêu cầu hỗ trợ và lịch sử đăng nhập của nhân viên."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import create_access_token
from app.main import create_app
from app.modules.identity.application.admin_extra_service import AdminExtraService
from app.modules.identity.application.support_service import SupportTicketService
from tests.test_dot8_be09 import _mk_company, _mk_user
from tests.test_support_phone_change import _scope, _ticket


def _sql(sql: str, **params):
    with get_app_engine().begin() as conn:
        res = conn.execute(text(sql), params)
        return res.all() if res.returns_rows else None


def _mk_device(cid, user, status: str = "PENDING") -> uuid.UUID:
    did = uuid.uuid4()
    _sql(
        "INSERT INTO devices (id, kind, name, status, company_id, public_key, enrolled_by_user_id,"
        " enrollment_expires_at, pairing_code)"
        " VALUES (:id, 'POS', 'POS-T', :st, :c, :k, :u, now() + interval '1 day', '123456')",
        id=did, st=status, c=cid, k=did.bytes, u=user,
    )
    return did


def _mk_session(user, client: str, *, device=None, label=None, ago: str = "0 minutes") -> uuid.UUID:
    sid = uuid.uuid4()
    _sql(
        "INSERT INTO sessions (id, user_id, client, device_id, device_label, created_at, last_seen_at, expires_at)"
        " VALUES (:id, :u, :cl, :d, :l, now() - CAST(:ago AS interval), now(), now() + interval '1 day')",
        id=sid, u=user, cl=client, d=device, l=label, ago=ago,
    )
    return sid


def _setup():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "ITACT")
        it = _mk_user(conn, cid, "IT")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW")
        tid = _ticket(conn, cid, crew)
        other = _mk_company(conn, "ITOTHER")
        other_it = _mk_user(conn, other, "IT")
        conn.execute(text("UPDATE support_tickets SET status = 'IN_PROGRESS' WHERE id = :i"), {"i": tid})
    return {
        "cid": cid, "crew": crew, "mgr": mgr, "tid": tid, "other": other,
        "it": _scope(it, "IT", cid), "other_it": _scope(other_it, "IT", other),
    }


def _refused(scope, tid, status: int, **kw):
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex:
            SupportTicketService(db).run_action(scope, tid, **kw)
    assert ex.value.status == status, ex.value.code


def _act(scope, tid, **kw):
    with Session(get_app_engine()) as db:
        return SupportTicketService(db).run_action(scope, tid, **kw)


def _audit(action: str, tid) -> int:
    return _sql("SELECT count(*) FROM audit_logs WHERE action = :a AND reference = :r", a=action, r=str(tid))[0][0]


def test_it_acts_inside_ticket_and_audit_keeps_ticket_id():
    e = _setup()
    tid = e["tid"]
    _act(e["it"], tid, action="SEND_RESET_LINK")
    assert _audit("USER_PASSWORD_RESET_LINK", tid) == 1

    _sql("UPDATE users SET status = 'LOCKED' WHERE id = :u", u=e["crew"])
    res = _act(e["it"], tid, action="UNLOCK")
    assert res["requester"]["status"] == "ACTIVE"
    assert _audit("USER_UNLOCK", tid) == 1

    did = _mk_device(e["cid"], e["crew"])
    res = _act(e["it"], tid, action="APPROVE_DEVICE", device_id=did)
    assert [d["status"] for d in res["related_devices"]] == ["ACTIVE"]
    assert _audit("DEVICE_APPROVE", tid) == 1
    _act(e["it"], tid, action="REVOKE_DEVICE", device_id=did, reason="Mất máy")
    assert _audit("DEVICE_REVOKE", tid) == 1


def test_ticket_actions_refuse_other_company_unrelated_device_and_wrong_status():
    e = _setup()
    tid = e["tid"]
    _refused(e["other_it"], tid, 404, action="SEND_RESET_LINK")
    _refused(e["it"], tid, 404, action="APPROVE_DEVICE", device_id=_mk_device(e["cid"], e["mgr"]))
    _refused(e["it"], tid, 404, action="REVOKE_DEVICE", device_id=_mk_device(e["other"], e["crew"]), reason="x")
    _refused(e["it"], tid, 400, action="REVOKE_DEVICE", device_id=_mk_device(e["cid"], e["crew"]), reason=" ")
    _sql("UPDATE support_tickets SET status = 'OPEN' WHERE id = :i", i=tid)
    _refused(e["it"], tid, 409, action="SEND_RESET_LINK")


def test_it_cannot_reset_or_unlock_manager_through_ticket():
    e = _setup()
    _sql("UPDATE support_tickets SET user_id = :u WHERE id = :i", u=e["mgr"], i=e["tid"])
    _sql("UPDATE users SET status = 'LOCKED' WHERE id = :u", u=e["mgr"])
    _refused(e["it"], e["tid"], 404, action="SEND_RESET_LINK")
    _refused(e["it"], e["tid"], 404, action="UNLOCK")
    with Session(get_app_engine()) as db:
        assert SupportTicketService(db).get_ticket(e["it"], e["tid"])["requester"] is None


def test_only_it_reaches_the_action_endpoint():
    e = _setup()
    client = TestClient(create_app())
    for user in (e["mgr"], e["crew"]):
        sid = _mk_session(user, "admin")
        token = create_access_token(session_id=sid, user_id=user, client="admin")
        res = client.post(
            f"/api/v1/admin/support-tickets/{e['tid']}/actions",
            json={"action": "SEND_RESET_LINK"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 403, res.text


def test_login_history_is_company_scoped_and_skips_passenger_app():
    e = _setup()
    did = _mk_device(e["cid"], e["crew"], "ACTIVE")
    _mk_session(e["crew"], "pos", device=did, ago="2 hours")
    _mk_session(e["crew"], "staff", label="Điện thoại A", ago="1 hour")
    _mk_session(e["crew"], "passenger", label="Máy riêng")
    with Session(get_app_engine()) as db:
        svc = AdminExtraService(db)
        page = svc.login_history(e["it"], e["crew"], limit=1)
        assert page["items"][0]["device_label"] == "Điện thoại A"
        rest = svc.login_history(e["it"], e["crew"], cursor=page["next_cursor"])
        assert [i["device_label"] for i in rest["items"]] == ["POS-T"] and rest["next_cursor"] is None
        for scope, user in ((e["other_it"], e["crew"]), (e["it"], e["mgr"])):
            with pytest.raises(ProblemException) as ex:
                svc.login_history(scope, user)
            assert ex.value.status == 404


def test_login_history_starts_after_last_offboarding():
    e = _setup()
    _mk_session(e["crew"], "staff", label="Đơn vị cũ", ago="2 days")
    _sql(
        "INSERT INTO audit_logs (id, action, entity, entity_id, at)"
        " VALUES (:id, 'USER_OFFBOARD', 'users', :u, now() - interval '1 day')",
        id=uuid.uuid4(), u=e["crew"],
    )
    with Session(get_app_engine()) as db:
        assert AdminExtraService(db).login_history(e["it"], e["crew"])["items"] == []
