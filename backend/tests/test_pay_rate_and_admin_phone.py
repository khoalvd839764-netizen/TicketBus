"""Đơn giá lương không lùi ngày; đổi số của Quản lý, IT, Admin cần hai Admin."""

import uuid
from dataclasses import replace
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import create_access_token
from app.main import create_app
from app.modules.identity.application.service import IdentityService
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import CreatePayRateBody
from tests.test_dot8_be09 import _mk_company, _mk_user
from tests.test_it_support_actions import _mk_session, _sql
from tests.test_support_phone_change import _phone, _scope


def _today() -> date:
    return _sql("SELECT CURRENT_DATE")[0][0]


def _rate(scope, valid_from: date, duty: str = "DRIVER"):
    with Session(get_app_engine()) as db:
        return Be09Service(db).create_pay_rate(
            scope, CreatePayRateBody(duty=duty, unit="TRIP", rate=50000, valid_from=valid_from)
        )


def test_pay_rate_backdates_only_on_first_setup():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "PAYBK")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
    scope = _scope(mgr, "MANAGER:COMPANY", cid)
    today = _today()
    _rate(scope, today - timedelta(days=60))
    with pytest.raises(ProblemException) as ex:
        _rate(scope, today - timedelta(days=1))
    assert ex.value.code == "PAY_RATE_BACKDATED" and ex.value.status == 422
    _rate(scope, today)
    _rate(scope, today + timedelta(days=30))
    # Chức danh khác chưa đặt lần nào thì vẫn được lùi
    _rate(scope, today - timedelta(days=60), duty="ATTENDANT")


def _admin(uid):
    """Phiên Admin thật luôn thấy toàn hệ thống."""
    return replace(_scope(uid, "ADMIN", None), global_access=True)


def _people():
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "ADPH")
        ids = {
            "a": _mk_user(conn, None, "ADMIN"),
            "b": _mk_user(conn, None, "ADMIN"),
            "mgr": _mk_user(conn, cid, "MANAGER", "COMPANY"),
            "it": _mk_user(conn, cid, "IT"),
            "crew": _mk_user(conn, cid, "CREW"),
        }
    scopes = {
        "a": _admin(ids["a"]),
        "b": _admin(ids["b"]),
        "mgr": _scope(ids["mgr"], "MANAGER:COMPANY", cid),
        "it": _scope(ids["it"], "IT", cid),
    }
    return ids, scopes


def _run(method: str, scope, *args):
    with Session(get_app_engine()) as db:
        result = getattr(IdentityService(db), method)(scope, *args)
        db.commit()
        return result


def _refused(method: str, status: int, scope, *args):
    with pytest.raises(ProblemException) as ex:
        _run(method, scope, *args)
    assert ex.value.status == status, ex.value.code
    return ex.value.code


def test_manager_phone_takes_effect_immediately_and_logs_out():
    ids, s = _people()
    sid = _mk_session(ids["mgr"], "admin")
    phone = _phone()
    _run("request_phone_change", s["a"], ids["mgr"], phone, "Mất số")
    assert _sql("SELECT phone, pending_phone FROM users WHERE id = :u", u=ids["mgr"])[0] == (phone, None)
    assert _sql("SELECT revoked_at IS NOT NULL FROM sessions WHERE id = :s", s=sid)[0][0]
    actions = {r[0] for r in _sql("SELECT action FROM audit_logs WHERE entity_id = :u", u=ids["mgr"])}
    assert "USER_PHONE_CHANGE" in actions
    assert _sql("SELECT count(*) FROM notifications WHERE user_id = :u AND kind = 'PHONE_CHANGED'", u=ids["mgr"])[0][0] >= 1


def test_admin_phone_change_refusals():
    ids, s = _people()
    _refused("request_phone_change", 403, s["a"], ids["a"], _phone(), "x")  # tự đổi số không qua OTP
    _refused("request_phone_change", 404, s["a"], ids["crew"], _phone(), "x")  # nhân viên: việc của IT
    _refused("request_phone_change", 404, s["it"], ids["mgr"], _phone(), "x")
    taken = _sql("SELECT phone FROM users WHERE id = :u", u=ids["it"])[0][0]
    assert _refused("request_phone_change", 409, s["a"], ids["mgr"], taken, "x") == "PHONE_EXISTS"
    # Dữ liệu cũ đang chờ đổi số của IT: Quản lý đơn vị không xác nhận được
    pending_phone = _phone()
    _sql(
        "UPDATE users SET pending_phone = :p, pending_phone_by = :by WHERE id = :u",
        p=pending_phone, by=ids["a"], u=ids["it"],
    )
    _refused("confirm_phone_change", 404, s["mgr"], ids["it"])
    # Một Admin bất kỳ (kể cả người đề nghị) xác nhận được dữ liệu cũ
    _run("confirm_phone_change", s["a"], ids["it"])
    assert _sql("SELECT phone, pending_phone FROM users WHERE id = :u", u=ids["it"])[0] == (pending_phone, None)


def test_number_proposed_by_it_cannot_be_confirmed_by_admin_after_promotion():
    ids, s = _people()
    _run("request_phone_change", s["it"], ids["crew"], _phone(), "x")
    _sql("UPDATE user_roles SET role = 'IT' WHERE user_id = :u", u=ids["crew"])
    assert _refused("confirm_phone_change", 409, s["a"], ids["crew"]) == "PHONE_CHANGE_STALE"


def test_phone_change_endpoints_refuse_wrong_role():
    ids, _ = _people()
    client = TestClient(create_app())
    for who, path in (("mgr", "phone-change"), ("it", "confirm-phone-change")):
        sid = _mk_session(ids[who], "admin")
        token = create_access_token(session_id=sid, user_id=ids[who], client="admin")
        res = client.post(
            f"/api/v1/admin/users/{ids['crew']}/{path}",
            json={"new_phone": _phone(), "reason": "x"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 403, res.text


def test_admin_changes_other_admin_phone_immediately_and_cannot_skip_otp_for_self():
    ids, s = _people()
    phone = _phone()
    sid = _mk_session(ids["b"], "admin")
    _run("request_phone_change", s["a"], ids["b"], phone, "Đổi SIM")
    assert _sql("SELECT phone, pending_phone FROM users WHERE id = :u", u=ids["b"])[0] == (phone, None)
    assert _sql("SELECT revoked_at IS NOT NULL FROM sessions WHERE id = :s", s=sid)[0][0]
    assert _refused("request_phone_change", 403, s["b"], ids["b"], _phone(), "x") == "SELF_ACTION_FORBIDDEN"
