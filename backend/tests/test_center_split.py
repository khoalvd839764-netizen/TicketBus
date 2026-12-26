"""Tách Quản lý Trung tâm: Khai thác và Vé và khách hàng, không có vai trò cha."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.rbac import validate_role_combination
from app.core.security import RoleGrant, create_access_token
from app.main import create_app
from app.modules.identity.application.admin_extra_service import AdminExtraService
from app.modules.identity.application.service import IdentityService
from tests.test_dot8_be09 import _mk_user
from tests.test_it_support_actions import _mk_session, _sql
from tests.test_pay_rate_and_admin_phone import _admin

client = TestClient(create_app())

OPS_ONLY = [
    ("GET", "/api/v1/admin/payee-account"),
    ("GET", "/api/v1/admin/change-requests/meta"),
    ("GET", "/api/v1/admin/timetables"),
    ("GET", "/api/v1/admin/ops-settings"),
]
CARE_ONLY = [
    ("GET", "/api/v1/admin/complaints"),
    ("GET", "/api/v1/admin/blocked-items"),
    ("GET", "/api/v1/admin/debt-accounts"),
    ("GET", "/api/v1/admin/cards"),
    ("GET", "/api/v1/admin/review-flags"),
    ("GET", "/api/v1/admin/concession-applications"),
]
SHARED = [
    ("GET", "/api/v1/admin/me"),
    ("GET", "/api/v1/admin/incidents"),
    ("GET", "/api/v1/admin/dashboard"),
    ("GET", "/api/v1/admin/users"),
    ("GET", "/api/v1/admin/devices"),
    ("GET", "/api/v1/admin/change-requests"),
    ("GET", "/api/v1/admin/audit-logs"),
]


def _headers(*scopes: str) -> dict[str, str]:
    with get_app_engine().begin() as conn:
        uid = _mk_user(conn, None, "MANAGER", scopes[0])
    for extra in scopes[1:]:
        _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'MANAGER', :s)", u=uid, s=extra)
    sid = _mk_session(uid, "admin")
    return {"Authorization": f"Bearer {create_access_token(session_id=sid, user_id=uid, client='admin')}"}


def _statuses(headers, endpoints) -> dict[str, int]:
    return {path: client.request(method, path, headers=headers).status_code for method, path in endpoints}


@pytest.mark.parametrize(
    "scopes,allowed,denied",
    [
        (("CENTER_OPS",), OPS_ONLY + SHARED, CARE_ONLY),
        (("CENTER_CARE",), CARE_ONLY + SHARED, OPS_ONLY),
        (("CENTER_OPS", "CENTER_CARE"), OPS_ONLY + CARE_ONLY + SHARED, []),
    ],
)
def test_each_center_scope_reaches_only_its_own_work(scopes, allowed, denied):
    headers = _headers(*scopes)
    assert set(_statuses(headers, allowed).values()) <= {200}, _statuses(headers, allowed)
    assert set(_statuses(headers, denied).values()) <= {403}, _statuses(headers, denied)


def test_only_care_reveals_customer_phone_and_only_ops_composes_changes():
    with get_app_engine().begin() as conn:
        pax = _mk_user(conn, None, "PASSENGER")
    reveal = f"/api/v1/admin/users/{pax}/reveal-phone"
    ops, care = _headers("CENTER_OPS"), _headers("CENTER_CARE")
    assert client.post(reveal, headers=ops, json={"reason": "x"}).status_code == 403
    assert client.post(reveal, headers=care, json={"reason": "khiếu nại"}).status_code == 200
    assert client.post("/api/v1/admin/change-requests", headers=care, json={}).status_code == 403
    exit_url = f"/api/v1/admin/routes/{uuid.uuid4()}/exit-suspend"
    assert client.put(exit_url, headers=care, json={}).status_code == 403


def test_refund_requests_belong_to_care_and_others_to_ops():
    with get_app_engine().begin() as conn:
        author = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
    cr = uuid.uuid4()
    _sql(
        "INSERT INTO change_requests (id, kind, target_key, after, reason, created_by, status)"
        " VALUES (:i, 'POLICY', 'policy:X', CAST('{}' AS jsonb), 'x', :u, 'DRAFT')",
        i=cr, u=author,
    )
    care = _headers("CENTER_CARE")
    assert client.get(f"/api/v1/admin/change-requests/{cr}", headers=care).status_code == 404
    assert client.post(f"/api/v1/admin/change-requests/{cr}/cancel", headers=care).status_code == 404
    listed = client.get("/api/v1/admin/change-requests?limit=100", headers=care).json()["items"]
    assert str(cr) not in {i["id"] for i in listed}
    assert client.get(f"/api/v1/admin/change-requests/{cr}", headers=_headers("CENTER_OPS")).status_code == 200


def test_company_manager_cannot_also_be_center_manager():
    with pytest.raises(ProblemException) as ex:
        validate_role_combination([RoleGrant("MANAGER", "COMPANY"), RoleGrant("MANAGER", "CENTER_CARE")])
    assert ex.value.code == "INVALID_ROLE_COMBINATION"
    both = [RoleGrant("MANAGER", "CENTER_OPS"), RoleGrant("MANAGER", "CENTER_CARE")]
    assert validate_role_combination(both + both) == both


def test_adding_the_second_center_scope_needs_another_admin():
    with get_app_engine().begin() as conn:
        a, b = _mk_user(conn, None, "ADMIN"), _mk_user(conn, None, "ADMIN")
        mgr = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
    sid = _mk_session(mgr, "admin")
    both = [{"role": "MANAGER", "scope": "CENTER_OPS"}, {"role": "MANAGER", "scope": "CENTER_CARE"}]
    with Session(get_app_engine()) as db:
        res = AdminExtraService(db).update_user(_admin(a), user_id=mgr, roles=both)
        db.commit()
    assert res["status"] == "PENDING" and len(res["roles"]) == 2
    assert _sql("SELECT revoked_at IS NOT NULL FROM sessions WHERE id = :s", s=sid)[0][0]
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex:
            IdentityService(db).confirm_user(_admin(a), mgr)
        assert ex.value.code == "SELF_APPROVAL_FORBIDDEN"
    with Session(get_app_engine()) as db:
        assert IdentityService(db).confirm_user(_admin(b), mgr)["status"] == "ACTIVE"
        db.commit()
    # Gỡ bớt phạm vi thì không cần xác nhận
    with Session(get_app_engine()) as db:
        res = AdminExtraService(db).update_user(_admin(a), user_id=mgr, roles=both[:1])
        db.commit()
    assert res["status"] == "ACTIVE"
