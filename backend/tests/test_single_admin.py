"""Kiểm tra quy tắc một Admin là đủ (bỏ bước Admin thứ hai xác nhận)."""
from __future__ import annotations

import threading
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope, RoleGrant, create_access_token, hash_secret
from app.main import create_app
from app.modules.identity.application.admin_extra_service import AdminExtraService
from app.modules.identity.application.service import IdentityService
from tests.test_dot8_be09 import _mk_company as _be09_mk_company


def _phone() -> str:
    return f"09{uuid.uuid4().int % 100_000_000:08d}"


def _sql(query: str, **params):
    with get_app_engine().begin() as conn:
        res = conn.execute(text(query), params)
        return res.fetchall() if res.returns_rows else []


def _mk_user(role: str, scope: str | None = None, company_id: uuid.UUID | None = None, status: str = "ACTIVE") -> tuple[uuid.UUID, str]:
    uid = uuid.uuid4()
    phone = _phone()
    _sql(
        "INSERT INTO users (id, phone, username, full_name, company_id, status) "
        "VALUES (:id, :ph, :un, :fn, :cid, :st)",
        id=uid,
        ph=phone,
        un=f"u_{uid.hex[:8]}",
        fn=f"Test {role}",
        cid=company_id,
        st=status,
    )
    _sql(
        "INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :r, :s)",
        uid=uid,
        r=role,
        s=scope,
    )
    return uid, phone


def _mk_company() -> uuid.UUID:
    with get_app_engine().begin() as conn:
        return _be09_mk_company(conn, uuid.uuid4().hex[:6])


def _mk_session(uid: uuid.UUID, client: str = "admin") -> uuid.UUID:
    sid = uuid.uuid4()
    _sql(
        "INSERT INTO sessions (id, user_id, client, expires_at) "
        "VALUES (:sid, :uid, :c, :exp)",
        sid=sid,
        uid=uid,
        c=client,
        exp=datetime.now(timezone.utc) + timedelta(hours=8),
    )
    return sid


def _mk_trusted_browser(uid: uuid.UUID) -> uuid.UUID:
    bid = uuid.uuid4()
    _sql(
        "INSERT INTO trusted_browsers (id, user_id, token_hash, device_label, expires_at) "
        "VALUES (:id, :uid, :h, 'Chrome', :exp)",
        id=bid,
        uid=uid,
        h=hash_secret(uuid.uuid4().hex),
        exp=datetime.now(timezone.utc) + timedelta(days=30),
    )
    return bid


def _admin_scope(uid: uuid.UUID) -> DataScope:
    return DataScope(
        session_id=uuid.uuid4(),
        user_id=uid,
        client="admin",
        company_id=None,
        roles=frozenset({RoleGrant(role="ADMIN", scope=None)}),
        global_access=True,
    )


def _auth_header(uid: uuid.UUID) -> dict[str, str]:
    sid = _mk_session(uid, "admin")
    return {"Authorization": f"Bearer {create_access_token(session_id=sid, user_id=uid, client='admin')}"}


def test_single_admin_create_privileged_accounts_immediately():
    client = TestClient(create_app())
    a1, _ = _mk_user("ADMIN")
    hdr = _auth_header(a1)
    for role_spec in (
        [{"role": "ADMIN"}],
        [{"role": "MANAGER", "scope": "CENTER_OPS"}],
        [{"role": "MANAGER", "scope": "CENTER_CARE"}],
        [{"role": "MANAGER", "scope": "CENTER_OPS"}, {"role": "MANAGER", "scope": "CENTER_CARE"}],
    ):
        r = client.post(
            "/api/v1/admin/users",
            json={"phone": _phone(), "full_name": "Immediate User", "roles": role_spec},
            headers=hdr,
        )
        assert r.status_code == 201, r.text
        data = r.json()
        assert data["status"] == "ACTIVE"
        uid = uuid.UUID(data["id"])
        assert _sql("SELECT count(*) FROM audit_logs WHERE entity_id = :u AND action = 'USER_CREATE'", u=uid)[0][0] == 1
        assert _sql("SELECT count(*) FROM notifications WHERE user_id = :u AND kind = 'ACCOUNT_CREATED'", u=uid)[0][0] == 1


def test_single_admin_phone_change_revokes_sessions_and_trusted_browsers():
    client = TestClient(create_app())
    a1, _ = _mk_user("ADMIN")
    mgr, _ = _mk_user("MANAGER", "CENTER_OPS")
    sid = _mk_session(mgr, "admin")
    bid = _mk_trusted_browser(mgr)
    new_phone = _phone()

    r = client.post(
        f"/api/v1/admin/users/{mgr}/phone-change",
        json={"new_phone": new_phone, "reason": "Mất SIM"},
        headers=_auth_header(a1),
    )
    assert r.status_code == 200, r.text
    assert r.json()["pending_phone"] is None
    assert r.json()["phone"].endswith(new_phone[-3:])
    assert _sql("SELECT phone, pending_phone FROM users WHERE id = :u", u=mgr)[0] == (new_phone, None)
    assert _sql("SELECT revoked_at IS NOT NULL FROM sessions WHERE id = :s", s=sid)[0][0] is True
    assert _sql("SELECT revoked_at IS NOT NULL FROM trusted_browsers WHERE id = :b", b=bid)[0][0] is True
    assert _sql("SELECT count(*) FROM audit_logs WHERE entity_id = :u AND action = 'USER_PHONE_CHANGE'", u=mgr)[0][0] == 1
    assert _sql("SELECT count(*) FROM notifications WHERE user_id = :u AND kind = 'PHONE_CHANGED'", u=mgr)[0][0] == 1


def test_self_phone_change_requires_otp_to_new_phone():
    client = TestClient(create_app())
    a1, old_phone = _mk_user("ADMIN")
    _, other_phone = _mk_user("MANAGER", "CENTER_CARE")
    a2, _ = _mk_user("ADMIN")
    hdr = _auth_header(a1)
    other_hdr = _auth_header(a2)
    bid = _mk_trusted_browser(a1)
    sid_old = _mk_session(a1, "admin")

    # Không OTP qua endpoint cũ -> 403 SELF_ACTION_FORBIDDEN
    r_direct = client.post(
        f"/api/v1/admin/users/{a1}/phone-change",
        json={"new_phone": _phone(), "reason": "tự đổi"},
        headers=hdr,
    )
    assert r_direct.status_code == 403 and r_direct.json()["code"] == "SELF_ACTION_FORBIDDEN"

    # Trùng số hiện tại -> 422 PHONE_SAME_AS_OLD
    r_same = client.post("/api/v1/admin/me/phone-change/otp", json={"new_phone": old_phone}, headers=hdr)
    assert r_same.status_code == 422 and r_same.json()["code"] == "PHONE_SAME_AS_OLD"

    # Trùng số người khác -> 409 PHONE_EXISTS
    r_taken = client.post("/api/v1/admin/me/phone-change/otp", json={"new_phone": other_phone}, headers=hdr)
    assert r_taken.status_code == 409 and r_taken.json()["code"] == "PHONE_EXISTS"

    new_phone = _phone()
    otp = client.post("/api/v1/admin/me/phone-change/otp", json={"new_phone": new_phone}, headers=hdr)
    assert otp.status_code == 200, otp.text
    ch_id = otp.json()["challenge_id"]
    code = otp.json()["dev_otp"]

    # OTP của Admin A không dùng được bởi Admin B
    r_other = client.post(
        "/api/v1/admin/me/phone-change",
        json={"new_phone": new_phone, "challenge_id": ch_id, "code": code},
        headers=other_hdr,
    )
    assert r_other.status_code == 400 and r_other.json()["code"] == "OTP_INVALID"

    # Sai mã OTP -> 400 OTP_WRONG
    wrong = "000000" if code != "000000" else "111111"
    r_wrong = client.post(
        "/api/v1/admin/me/phone-change",
        json={"new_phone": new_phone, "challenge_id": ch_id, "code": wrong},
        headers=hdr,
    )
    assert r_wrong.status_code == 400 and r_wrong.json()["code"] == "OTP_WRONG"

    # Đúng OTP -> đổi số, thu hồi toàn bộ phiên và trình duyệt đã nhớ
    r_ok = client.post(
        "/api/v1/admin/me/phone-change",
        json={"new_phone": new_phone, "challenge_id": ch_id, "code": code, "reason": "Đổi SIM mới"},
        headers=hdr,
    )
    assert r_ok.status_code == 200, r_ok.text
    assert _sql("SELECT phone FROM users WHERE id = :u", u=a1)[0][0] == new_phone
    assert _sql("SELECT revoked_at IS NOT NULL FROM sessions WHERE id = :s", s=sid_old)[0][0] is True
    assert _sql("SELECT revoked_at IS NOT NULL FROM trusted_browsers WHERE id = :b", b=bid)[0][0] is True
    assert _sql("SELECT count(*) FROM audit_logs WHERE entity_id = :u AND action = 'USER_PHONE_CHANGE'", u=a1)[0][0] == 1
    assert _sql("SELECT count(*) FROM notifications WHERE user_id = :u AND kind = 'PHONE_CHANGED'", u=a1)[0][0] == 1


def test_legacy_pending_user_confirm_reject_and_staff_untouched():
    client = TestClient(create_app())
    a1, _ = _mk_user("ADMIN")
    hdr = _auth_header(a1)
    cid = _mk_company()

    # 1. Dữ liệu cũ cấp quản lý PENDING do chính a1 tạo -> a1 tự xác nhận được (approved_by = NULL do ràng buộc DB)
    p1, _ = _mk_user("MANAGER", "CENTER_OPS", status="PENDING")
    _sql("UPDATE users SET created_by = :a WHERE id = :u", a=a1, u=p1)
    r_cf = client.post(f"/api/v1/admin/users/{p1}/confirm", headers=hdr)
    assert r_cf.status_code == 200, r_cf.text
    assert r_cf.json()["status"] == "ACTIVE"
    assert _sql("SELECT approved_by FROM users WHERE id = :u", u=p1)[0][0] is None
    assert _sql("SELECT after->>'self_confirmed' FROM audit_logs WHERE entity_id = :u AND action = 'USER_CONFIRM'", u=p1)[0][0] == "true"

    # 2. Dữ liệu cũ cấp quản lý PENDING do chính a1 tạo -> a1 tự từ chối được (chuyển LOCKED)
    p2, _ = _mk_user("ADMIN", status="PENDING")
    _sql("UPDATE users SET created_by = :a WHERE id = :u", a=a1, u=p2)
    r_rj = client.post(f"/api/v1/admin/users/{p2}/reject", json={"reason": "Tạo nhầm"}, headers=hdr)
    assert r_rj.status_code == 200, r_rj.text
    assert r_rj.json()["status"] == "LOCKED"
    assert _sql("SELECT count(*) FROM audit_logs WHERE entity_id = :u AND action = 'USER_REJECT'", u=p2)[0][0] == 1

    # 3. Nhân viên PENDING do chờ kích hoạt -> Admin confirm/reject trả 404 (không đụng)
    crew_pending, _ = _mk_user("CREW", company_id=cid, status="PENDING")
    assert client.post(f"/api/v1/admin/users/{crew_pending}/confirm", headers=hdr).status_code == 404
    assert client.post(f"/api/v1/admin/users/{crew_pending}/reject", json={"reason": "x"}, headers=hdr).status_code == 404
    assert _sql("SELECT status FROM users WHERE id = :u", u=crew_pending)[0][0] == "PENDING"


def test_concurrent_admin_lock_keeps_at_least_one_active_admin():
    # Cô lập DB còn đúng 2 Admin ACTIVE trong lúc chạy test này
    a1, _ = _mk_user("ADMIN")
    a2, _ = _mk_user("ADMIN")
    locked_others = [
        r[0]
        for r in _sql(
            "UPDATE users SET status = 'LOCKED' "
            "WHERE status = 'ACTIVE' AND id <> ALL(:keep) "
            "AND id IN (SELECT user_id FROM user_roles WHERE role = 'ADMIN') "
            "RETURNING id",
            keep=[a1, a2],
        )
    ]
    try:
        barrier = threading.Barrier(2)
        results: list[tuple[str, str | None]] = []
        lock = threading.Lock()

        def worker(actor: uuid.UUID, target: uuid.UUID):
            with Session(get_app_engine()) as db:
                barrier.wait()
                try:
                    IdentityService(db).lock_user(_admin_scope(actor), target, "concurrent test")
                    db.commit()
                    with lock:
                        results.append(("ok", None))
                except ProblemException as ex:
                    db.rollback()
                    with lock:
                        results.append(("err", ex.code))

        t1 = threading.Thread(target=worker, args=(a1, a2))
        t2 = threading.Thread(target=worker, args=(a2, a1))
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        statuses = sorted(results)
        assert statuses == [("err", "MIN_ACTIVE_ADMINS"), ("ok", None)], results
        active_cnt = _sql(
            "SELECT count(*) FROM users u JOIN user_roles ur ON ur.user_id = u.id "
            "WHERE ur.role = 'ADMIN' AND u.status = 'ACTIVE'"
        )[0][0]
        assert active_cnt == 1
    finally:
        if locked_others:
            _sql("UPDATE users SET status = 'ACTIVE' WHERE id = ANY(:ids)", ids=locked_others)


def test_concurrent_admin_demotion_keeps_at_least_one_active_admin():
    a1, _ = _mk_user("ADMIN")
    a2, _ = _mk_user("ADMIN")
    locked_others = [
        r[0]
        for r in _sql(
            "UPDATE users SET status = 'LOCKED' "
            "WHERE status = 'ACTIVE' AND id <> ALL(:keep) "
            "AND id IN (SELECT user_id FROM user_roles WHERE role = 'ADMIN') "
            "RETURNING id",
            keep=[a1, a2],
        )
    ]
    try:
        barrier = threading.Barrier(2)
        results: list[tuple[str, str | None]] = []
        lock = threading.Lock()

        def worker(actor: uuid.UUID, target: uuid.UUID):
            with Session(get_app_engine()) as db:
                barrier.wait()
                try:
                    AdminExtraService(db).update_user(
                        _admin_scope(actor),
                        user_id=target,
                        roles=[{"role": "MANAGER", "scope": "CENTER_OPS"}],
                    )
                    db.commit()
                    with lock:
                        results.append(("ok", None))
                except ProblemException as ex:
                    db.rollback()
                    with lock:
                        results.append(("err", ex.code))

        t1 = threading.Thread(target=worker, args=(a1, a2))
        t2 = threading.Thread(target=worker, args=(a2, a1))
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        assert sorted(results) == [("err", "MIN_ACTIVE_ADMINS"), ("ok", None)], results
        active_cnt = _sql(
            "SELECT count(*) FROM users u JOIN user_roles ur ON ur.user_id = u.id "
            "WHERE ur.role = 'ADMIN' AND u.status = 'ACTIVE'"
        )[0][0]
        assert active_cnt == 1
    finally:
        if locked_others:
            _sql("UPDATE users SET status = 'ACTIVE' WHERE id = ANY(:ids)", ids=locked_others)
