"""Chuyển Quản lý xác nhận đổi số: cần số mới, IT gửi được, Quản lý đơn vị xác nhận được."""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope, RoleGrant
from app.modules.identity.application.support_service import SupportTicketService
from tests.test_dot8_be09 import _mk_company, _mk_user


def _scope(uid: uuid.UUID, key: str, company_id: uuid.UUID) -> DataScope:
    """Vai trò dạng RoleGrant như phiên thật, không phải chuỗi."""
    role, _, scope = key.partition(":")
    return DataScope(
        user_id=uid, session_id=uuid.uuid4(), client="admin", company_id=company_id, roles=(RoleGrant(role, scope or None),)
    )


def _ticket(conn, cid, user) -> uuid.UUID:
    tid = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO support_tickets (id, user_id, company_id, kind, description, during_shift, status)"
            " VALUES (:id, :u, :c, 'ACCOUNT', 'Đổi số', FALSE, 'OPEN')"
        ),
        {"id": tid, "u": user, "c": cid},
    )
    return tid


def test_phone_change_needs_number_and_manager_confirms():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "SUPPH")
        it = _mk_user(conn, cid, "IT")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW")
        tid = _ticket(conn, cid, crew)
    it_scope = _scope(it, "IT", cid)
    mgr_scope = _scope(mgr, "MANAGER:COMPANY", cid)
    phone = f"09{uuid.uuid4().int % 10**8:08d}"

    with Session(get_app_engine()) as db:
        svc = SupportTicketService(db)
        with pytest.raises(ProblemException) as ex:
            svc.update_ticket(it_scope, tid, status="WAITING_MANAGER", resolution="hỏi lại")
        assert ex.value.status == 422
        db.rollback()
        svc.update_ticket(it_scope, tid, status="WAITING_MANAGER", new_phone=phone)
        with pytest.raises(ProblemException) as ex:
            svc.update_ticket(it_scope, tid, status="RESOLVED", resolution="xong")
        assert ex.value.status == 403
        db.rollback()
        assert svc.update_ticket(mgr_scope, tid, status="RESOLVED", resolution="đúng người")["status"] == "RESOLVED"
    with get_app_engine().connect() as conn:
        assert conn.execute(text("SELECT phone FROM users WHERE id = :u"), {"u": crew}).scalar_one() == phone


def test_waiting_ticket_without_pending_number_can_be_closed_by_it():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "SUPNO")
        it = _mk_user(conn, cid, "IT")
        crew = _mk_user(conn, cid, "CREW")
        tid = _ticket(conn, cid, crew)
        conn.execute(text("UPDATE support_tickets SET status = 'WAITING_MANAGER' WHERE id = :id"), {"id": tid})
    with Session(get_app_engine()) as db:
        res = SupportTicketService(db).update_ticket(_scope(it, "IT", cid), tid, status="RESOLVED", resolution="xong")
    assert res["status"] == "RESOLVED"


def _pending(uid):
    with get_app_engine().connect() as conn:
        return conn.execute(text("SELECT phone, pending_phone FROM users WHERE id = :u"), {"u": uid}).one()


def _phone() -> str:
    return f"09{uuid.uuid4().int % 10**8:08d}"


def _refused(svc, db, scope, tid, status_code, **kw):
    with pytest.raises(ProblemException) as ex:
        svc.update_ticket(scope, tid, **kw)
    db.rollback()
    assert ex.value.status == status_code, ex.value.code


def _setup():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "SUPSEC")
        it = _mk_user(conn, cid, "IT")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW")
        tid = _ticket(conn, cid, crew)
        mgr_tid = _ticket(conn, cid, mgr)
    return _scope(it, "IT", cid), _scope(mgr, "MANAGER:COMPANY", cid), crew, mgr, tid, mgr_tid


def test_it_cannot_change_manager_phone_through_ticket():
    it, _, _, mgr, _, mgr_tid = _setup()
    with Session(get_app_engine()) as db:
        _refused(SupportTicketService(db), db, it, mgr_tid, 403, status="WAITING_MANAGER", new_phone=_phone())
    assert _pending(mgr).pending_phone is None


def test_phone_already_used_is_refused_through_ticket():
    it, _, crew, mgr, tid, _ = _setup()
    with Session(get_app_engine()) as db:
        _refused(SupportTicketService(db), db, it, tid, 409, status="WAITING_MANAGER", new_phone=_pending(mgr).phone)
    assert _pending(crew).pending_phone is None


def test_manager_only_confirms_and_closed_ticket_stays_closed():
    it, mgr, _, _, tid, _ = _setup()
    with Session(get_app_engine()) as db:
        svc = SupportTicketService(db)
        _refused(svc, db, mgr, tid, 403, status="RESOLVED", resolution="tự đóng")
        _refused(svc, db, mgr, tid, 403, status="IN_PROGRESS")
        svc.update_ticket(it, tid, status="WAITING_MANAGER", new_phone=_phone())
        _refused(svc, db, it, tid, 409, status="IN_PROGRESS")
        svc.update_ticket(mgr, tid, status="RESOLVED", resolution="đúng người")
        _refused(svc, db, it, tid, 409, status="IN_PROGRESS")


def test_resolved_ticket_sorts_after_open_even_if_during_shift():
    it, _, _, _, tid, mgr_tid = _setup()
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                "UPDATE support_tickets SET during_shift = TRUE, status = 'RESOLVED', resolved_at = now(),"
                " resolution = 'xong', handled_by = :h WHERE id = :i"
            ),
            {"i": tid, "h": it.user_id},
        )
    with Session(get_app_engine()) as db:
        ids = [t["id"] for t in SupportTicketService(db).list_tickets(it)["items"]]
    assert ids == [str(mgr_tid), str(tid)]
