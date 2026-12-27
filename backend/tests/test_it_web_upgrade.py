"""Kiểm tra nâng cấp Web IT đơn vị (nhóm A: A1, A2, A3, A4, A5, A7)."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.phone import normalize_phone, require_valid_vn_phone
from app.main import create_app
from app.modules.identity.application.admin_extra_service import AdminExtraService
from app.modules.identity.application.service import IdentityService
from app.modules.identity.application.support_service import SupportTicketService
from tests.test_dot8_be09 import _mk_company, _mk_route, _mk_user
from tests.test_it_support_actions import _mk_device, _mk_session, _setup, _sql
from tests.test_service_feedback import _headers
from tests.test_support_phone_change import _scope, _ticket
from tests.vn_time import vn_today

client = TestClient(create_app())


def _rand_phone() -> str:
    return f"09{uuid.uuid4().int % 10**8:08d}"


def test_a1_phone_normalization_and_validation():
    assert normalize_phone(" +84 912-345 678 ") == "0912345678"
    assert require_valid_vn_phone("+84 912-345-678") == "0912345678"
    for bad in ("1234567890", "091234567", "09123456789", "09abc12345", ""):
        with pytest.raises(ProblemException) as ex:
            require_valid_vn_phone(bad)
        assert ex.value.status == 422 and ex.value.code == "PHONE_INVALID"

    e = _setup()
    it_h = _headers(e["it"].user_id)
    # Sai định dạng -> 422 PHONE_INVALID
    res_bad = client.post(
        "/api/v1/admin/users",
        headers=it_h,
        json={"phone": "12345", "full_name": "Sai số", "roles": [{"role": "CREW"}]},
    )
    assert res_bad.status_code == 422 and res_bad.json()["code"] == "PHONE_INVALID"

    # Tạo bằng dạng +84 có khoảng trắng/gạch nối -> lưu chuẩn hóa 0xxxxxxxxx, trùng số dạng 0... bị chặn
    p = _rand_phone()
    formatted = f"+84 {p[1:4]}-{p[4:7]} {p[7:]}"
    res_ok = client.post(
        "/api/v1/admin/users",
        headers=it_h,
        json={"phone": formatted, "full_name": "Nhân viên chuẩn hóa", "roles": [{"role": "CREW"}]},
    )
    assert res_ok.status_code == 201, res_ok.text
    uid = res_ok.json()["id"]
    stored = _sql("SELECT phone FROM users WHERE id = :u", u=uuid.UUID(uid))[0][0]
    assert stored == p

    res_dup = client.post(
        "/api/v1/admin/users",
        headers=it_h,
        json={"phone": p, "full_name": "Trùng số", "roles": [{"role": "CREW"}]},
    )
    assert res_dup.status_code == 409 and res_dup.json()["code"] == "PHONE_EXISTS"

    # Đề nghị đổi số sai định dạng và qua yêu cầu hỗ trợ sai định dạng -> 422 PHONE_INVALID
    res_bad_chg = client.post(
        f"/api/v1/admin/users/{e['crew']}/phone-change",
        headers=it_h,
        json={"new_phone": "09123", "reason": "Đổi số"},
    )
    assert res_bad_chg.status_code == 422 and res_bad_chg.json()["code"] == "PHONE_INVALID"

    res_bad_tk = client.post(
        f"/api/v1/admin/support-tickets/{e['tid']}/update",
        headers=it_h,
        json={"status": "WAITING_MANAGER", "new_phone": "1234567890"},
    )
    assert res_bad_tk.status_code == 422 and res_bad_tk.json()["code"] == "PHONE_INVALID"


def test_a2_phone_change_replace_pending_and_ticket_refusal():
    e = _setup()
    it_h = _headers(e["it"].user_id)
    p1, p2, p3 = _rand_phone(), _rand_phone(), _rand_phone()

    r1 = client.post(
        f"/api/v1/admin/users/{e['crew']}/phone-change",
        headers=it_h,
        json={"new_phone": f"+84 {p1[1:4]} {p1[4:]}", "reason": "Đổi lần 1"},
    )
    assert r1.status_code == 200, r1.text

    # Đã có pending_phone mà không gửi replace_pending -> 409 PHONE_CHANGE_EXISTS
    r2 = client.post(
        f"/api/v1/admin/users/{e['crew']}/phone-change",
        headers=it_h,
        json={"new_phone": p2, "reason": "Đổi lần 2"},
    )
    assert r2.status_code == 409 and r2.json()["code"] == "PHONE_CHANGE_EXISTS"

    # Trong yêu cầu hỗ trợ cũng bị 409 PHONE_CHANGE_EXISTS, không cho thay
    rt = client.post(
        f"/api/v1/admin/support-tickets/{e['tid']}/update",
        headers=it_h,
        json={"status": "WAITING_MANAGER", "new_phone": p2},
    )
    assert rt.status_code == 409 and rt.json()["code"] == "PHONE_CHANGE_EXISTS"

    # Bật replace_pending=true -> thay thành công
    r3 = client.post(
        f"/api/v1/admin/users/{e['crew']}/phone-change",
        headers=it_h,
        json={"new_phone": p3, "reason": "Sửa nhầm số", "replace_pending": True},
    )
    assert r3.status_code == 200, r3.text
    assert _sql("SELECT pending_phone FROM users WHERE id = :u", u=e["crew"])[0][0] == p3


def test_a3_support_ticket_approve_device_accepts_name():
    e = _setup()
    did = _mk_device(e["cid"], e["crew"], "PENDING")
    res = client.post(
        f"/api/v1/admin/support-tickets/{e['tid']}/actions",
        headers=_headers(e["it"].user_id),
        json={"action": "APPROVE_DEVICE", "device_id": str(did), "name": "POS-MOI-09"},
    )
    assert res.status_code == 200, res.text
    name = _sql("SELECT name FROM devices WHERE id = :d", d=did)[0][0]
    assert name == "POS-MOI-09"


def test_a4_role_change_blocks_open_shift_and_revokes_sessions_on_remove():
    e = _setup()
    # Cho nhân viên kiêm CREW + CASHIER
    _sql(
        "INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'CASHIER', NULL) ON CONFLICT DO NOTHING",
        u=e["crew"],
    )
    did = _mk_device(e["cid"], e["crew"], "ACTIVE")
    sid = _mk_session(e["crew"], "pos", device=did)
    with get_app_engine().begin() as conn:
        rid = _mk_route(conn, e["cid"])
    sa_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty,
                                       pos_holder, start_at, end_at, status)
        VALUES (:id, :u, :r, :c, '51B-A4', :d, 'CREW', 'ATTENDANT', TRUE, now(), now() + interval '4 hours', 'OPEN')
        """,
        id=sa_id, u=e["crew"], r=rid, c=e["cid"], d=vn_today(),
    )
    shift_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO shifts (id, slip_code, user_id, company_id, route_id, shift_assignment_id, vehicle_plate,
                            role, device_id, opened_at, status)
        VALUES (:id, :sc, :u, :c, :r, :sa, '51B-A4', 'CREW', :d, now(), 'OPEN')
        """,
        id=shift_id, sc=f"CA-A4-{str(shift_id)[:6]}", u=e["crew"], c=e["cid"], r=rid, sa=sa_id, d=did,
    )

    it_h = _headers(e["it"].user_id)
    # Bỏ CREW khi đang mở ca CREW -> 409 ROLE_IN_OPEN_SHIFT
    r_blocked = client.patch(
        f"/api/v1/admin/users/{e['crew']}",
        headers=it_h,
        json={"roles": [{"role": "CASHIER"}]},
    )
    assert r_blocked.status_code == 409 and r_blocked.json()["code"] == "ROLE_IN_OPEN_SHIFT"

    # Bỏ CASHIER (không mở ca CASHIER) -> thành công và đăng xuất phiên đang mở
    r_ok = client.patch(
        f"/api/v1/admin/users/{e['crew']}",
        headers=it_h,
        json={"roles": [{"role": "CREW"}]},
    )
    assert r_ok.status_code == 200, r_ok.text
    revoked_at = _sql("SELECT revoked_at FROM sessions WHERE id = :s", s=sid)[0][0]
    assert revoked_at is not None


def test_a5_it_creates_support_ticket_only_for_own_unit_staff():
    e = _setup()
    with get_app_engine().begin() as conn:
        other_crew = _mk_user(conn, e["other"], "CREW")
    it_h = _headers(e["it"].user_id)

    # Thiếu for_user_id -> 422
    r_missing = client.post(
        "/api/v1/admin/support-tickets",
        headers=it_h,
        json={"kind": "DEVICE", "description": "Hỏng máy"},
    )
    assert r_missing.status_code == 422

    # Ghi cho chính mình -> 403
    r_self = client.post(
        "/api/v1/admin/support-tickets",
        headers=it_h,
        json={"kind": "DEVICE", "description": "Tự ghi", "for_user_id": str(e["it"].user_id)},
    )
    assert r_self.status_code == 403 and r_self.json()["code"] == "SELF_ACTION_FORBIDDEN"

    # Ghi cho nhân viên đơn vị khác -> 404 (chống rò dữ liệu)
    r_other = client.post(
        "/api/v1/admin/support-tickets",
        headers=it_h,
        json={"kind": "DEVICE", "description": "Chéo đơn vị", "for_user_id": str(other_crew)},
    )
    assert r_other.status_code == 404

    # Ghi cho quản lý cùng đơn vị -> 403 IT_ROLE_LIMIT
    r_mgr = client.post(
        "/api/v1/admin/support-tickets",
        headers=it_h,
        json={"kind": "ACCOUNT", "description": "Cho quản lý", "for_user_id": str(e["mgr"])},
    )
    assert r_mgr.status_code == 403 and r_mgr.json()["code"] == "IT_ROLE_LIMIT"

    # Ghi hộ CREW cùng đơn vị -> 201
    r_ok = client.post(
        "/api/v1/admin/support-tickets",
        headers=it_h,
        json={"kind": "DEVICE", "description": "POS kẹt giấy", "for_user_id": str(e["crew"])},
    )
    assert r_ok.status_code == 201, r_ok.text
    assert r_ok.json()["user_id"] == str(e["crew"])

    # Quản lý đơn vị vẫn gửi được không cần for_user_id
    r_mgr_create = client.post(
        "/api/v1/admin/support-tickets",
        headers=_headers(e["mgr"]),
        json={"kind": "NETWORK", "description": "Mất mạng bến"},
    )
    assert r_mgr_create.status_code == 201, r_mgr_create.text
    assert r_mgr_create.json()["user_id"] == str(e["mgr"])


def test_a7_week_hours_hidden_for_it_but_visible_for_company_manager():
    e = _setup()
    with Session(get_app_engine()) as db:
        svc = AdminExtraService(db)
        it_user = svc.get_user_enriched(e["it"], e["crew"])
        assert it_user["week_hours"] is None
        it_list = svc.list_users_enriched(e["it"], limit=50)["items"]
        assert all(u["week_hours"] is None for u in it_list)

        mgr_scope = _scope(e["mgr"], "MANAGER:COMPANY", e["cid"])
        mgr_user = svc.get_user_enriched(mgr_scope, e["crew"])
        assert mgr_user["week_hours"] is not None


def test_b2_unit_audit_logs_filters_and_user_update_roles():
    e = _setup()
    it_h = _headers(e["it"].user_id)
    did = _mk_device(e["cid"], e["crew"], "ACTIVE")
    sid = _mk_session(e["crew"], "pos", device=did)

    # Tạo bản ghi đủ 3 nhóm: account (USER_UPDATE), device (DEVICE_REVOKE), session (SESSION_REVOKE_REMOTE)
    r_upd = client.patch(
        f"/api/v1/admin/users/{e['crew']}",
        headers=it_h,
        json={"full_name": "Tên mới nhạy cảm", "roles": [{"role": "CREW"}, {"role": "CASHIER"}]},
    )
    assert r_upd.status_code == 200, r_upd.text
    r_rev = client.post(
        f"/api/v1/admin/devices/{did}/revoke",
        headers=it_h,
        json={"reason": "Hỏng màn hình"},
    )
    assert r_rev.status_code == 200, r_rev.text
    r_ses = client.post(
        f"/api/v1/admin/sessions/{sid}/revoke",
        headers=it_h,
        json={"reason": "Đăng xuất từ xa"},
    )
    assert r_ses.status_code == 200, r_ses.text

    # Lọc theo nhóm
    acc = client.get("/api/v1/admin/unit-audit-logs?group=account", headers=it_h).json()["items"]
    assert acc and all(i["entity"] == "users" for i in acc)
    upd_log = next(i for i in acc if i["action"] == "USER_UPDATE")
    assert upd_log["roles_before"] == ["CREW"]
    assert set(upd_log["roles_after"]) == {"CREW", "CASHIER"}
    assert "before" not in upd_log and "after" not in upd_log and "full_name" not in str(upd_log)

    dev_logs = client.get("/api/v1/admin/unit-audit-logs?group=device", headers=it_h).json()["items"]
    assert dev_logs and all(i["entity"] == "devices" for i in dev_logs)
    assert all(i["roles_before"] is None and i["roles_after"] is None for i in dev_logs)

    ses_logs = client.get("/api/v1/admin/unit-audit-logs?group=session", headers=it_h).json()["items"]
    assert ses_logs and all(i["entity"] == "sessions" for i in ses_logs)

    # Lọc theo khoảng ngày
    today_iso = vn_today().isoformat()
    today_logs = client.get(
        f"/api/v1/admin/unit-audit-logs?from={today_iso}&to={today_iso}", headers=it_h
    ).json()["items"]
    assert len(today_logs) >= 3
    past_logs = client.get(
        "/api/v1/admin/unit-audit-logs?from=2020-01-01&to=2020-01-02", headers=it_h
    ).json()["items"]
    assert past_logs == []


def test_c5_device_search_matches_name_code_and_user():
    e = _setup()
    it_h = _headers(e["it"].user_id)
    d1 = _mk_device(e["cid"], e["crew"], "PENDING")
    _sql("UPDATE devices SET name = 'POS-TIM-88', pairing_code = 'ZZ9988' WHERE id = :d", d=d1)
    d2 = _mk_device(e["cid"], e["mgr"], "ACTIVE")
    _sql("UPDATE devices SET name = 'QUAY-KHAC-01', pairing_code = 'AA1122' WHERE id = :d", d=d2)
    _sql("UPDATE users SET full_name = 'Nguyễn Tìm Máy' WHERE id = :u", u=e["crew"])

    by_name = client.get("/api/v1/admin/devices?q=TIM-88", headers=it_h).json()["items"]
    assert [d["id"] for d in by_name] == [str(d1)]

    by_code = client.get("/api/v1/admin/devices?q=ZZ9988", headers=it_h).json()["items"]
    assert [d["id"] for d in by_code] == [str(d1)]

    by_user = client.get("/api/v1/admin/devices?q=Tìm Máy", headers=it_h).json()["items"]
    assert [d["id"] for d in by_user] == [str(d1)]
