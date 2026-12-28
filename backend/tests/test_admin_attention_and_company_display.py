"""Kiểm thử GET /api/v1/admin/dashboard/attention và company_change của yêu cầu COMPANY."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.main import app
from test_dot6_fixes import _one, _route, _shift, _sql
from test_ts01_be02_be03 import _create_company, _create_user, _login_admin, _login_passenger
from tests.vn_time import vn_today

client = TestClient(app)


def _auth(username: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {_login_admin(client, username)}"}


@pytest.fixture(autouse=True)
def _close_leftover_change_requests():
    """Đóng yêu cầu PENDING do bài test chèn, để không lẫn sang bài khác (vd tài khoản nhận tiền)."""
    before = {str(r) for r in _pending_cr_ids()}
    yield
    for cr_id in {str(r) for r in _pending_cr_ids()} - before:
        _sql("UPDATE change_requests SET status = 'CANCELLED' WHERE id = :id", id=uuid.UUID(cr_id))


def _pending_cr_ids() -> list[uuid.UUID]:
    with get_app_engine().connect() as conn:
        return list(conn.execute(text("SELECT id FROM change_requests WHERE status = 'PENDING'")).scalars())


def _insert_cr(
    *,
    kind: str,
    target_key: str,
    created_by: uuid.UUID,
    effective_from: str | None = None,
    after: dict | None = None,
    before: dict | None = None,
    reason: str = "Kiểm thử",
    status: str = "PENDING",
    company_id: uuid.UUID | None = None,
) -> uuid.UUID:
    cr_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO change_requests
            (id, kind, company_id, target_key, before, after, reason, effective_from, created_by, status)
        VALUES
            (:id, :kind, :cid, :tkey, CAST(:before AS jsonb), CAST(:after AS jsonb),
             :reason, CAST(:eff AS date), :uid, :status)
        """,
        id=cr_id,
        kind=kind,
        cid=company_id,
        tkey=target_key,
        before=json.dumps(before or {}, ensure_ascii=False),
        after=json.dumps(after or {}, ensure_ascii=False),
        reason=reason,
        eff=effective_from,
        uid=created_by,
        status=status,
    )
    return cr_id


def _insert_contract(company_id: uuid.UUID, route_id: uuid.UUID, starts_on, ends_on) -> None:
    cc_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on)
        VALUES (:id, :cid, :cno, 'ORDER', 'QD-TEST', :s, :e)
        """,
        id=cc_id,
        cid=company_id,
        cno=f"HD-{cc_id.hex[:10]}",
        s=starts_on,
        e=ends_on,
    )
    _sql(
        """
        INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to)
        VALUES (:cc, :r, :s, :e)
        """,
        cc=cc_id,
        r=route_id,
        s=starts_on,
        e=ends_on,
    )


def test_attention_rbac_only_admin():
    assert client.get("/api/v1/admin/dashboard/attention").status_code == 401

    cid = _create_company(f"ATT-RBAC-{uuid.uuid4().hex[:6]}")
    _, u_admin, _ = _create_user(role="ADMIN")
    _, u_ops, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    _, u_care, _ = _create_user(role="MANAGER", scope="CENTER_CARE")
    _, u_comp, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=cid)
    _, u_it, _ = _create_user(role="IT", company_id=cid)
    pax_token, _ = _login_passenger(client, f"09{uuid.uuid4().int % 100_000_000:08d}")

    assert client.get("/api/v1/admin/dashboard/attention", headers=_auth(u_admin)).status_code == 200
    for uname in (u_ops, u_care, u_comp, u_it):
        res = client.get("/api/v1/admin/dashboard/attention", headers=_auth(uname))
        assert res.status_code == 403, f"expected 403 for {uname}, got {res.status_code}"
    assert (
        client.get(
            "/api/v1/admin/dashboard/attention",
            headers={"Authorization": f"Bearer {pax_token}"},
        ).status_code
        == 403
    )


def test_attention_counts_pending_users_and_phone_changes_match_identity_rules():
    cid = _create_company(f"ATT-USR-{uuid.uuid4().hex[:6]}")
    admin_a_id, admin_a, _ = _create_user(role="ADMIN")
    admin_b_id, admin_b, _ = _create_user(role="ADMIN")
    it_id, _, _ = _create_user(role="IT", company_id=cid)
    mgr_id, _, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=cid)
    mgr_pending_id, _, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=cid)
    crew_id, _, _ = _create_user(role="CREW", company_id=cid)

    h_a = _auth(admin_a)
    h_b = _auth(admin_b)

    before_a = client.get("/api/v1/admin/dashboard/attention", headers=h_a).json()
    before_b = client.get("/api/v1/admin/dashboard/attention", headers=h_b).json()

    # 1. Tài khoản PENDING do Admin A tạo: A không đếm, B đếm +1
    pending_center_id, _, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    _sql("UPDATE users SET status = 'PENDING', created_by = :by WHERE id = :id", by=admin_a_id, id=pending_center_id)

    # 2. Đề nghị đổi số của quản lý do Admin A lập: A không đếm, B đếm +1
    _sql(
        "UPDATE users SET pending_phone = :ph, pending_phone_by = :by WHERE id = :id",
        ph=f"09{uuid.uuid4().int % 100_000_000:08d}",
        by=admin_a_id,
        id=mgr_id,
    )

    # 3. Đề nghị đổi số chính tài khoản Admin B do Admin A lập: A không đếm, B ĐƯỢC đếm (+1)
    _sql(
        "UPDATE users SET pending_phone = :ph, pending_phone_by = :by WHERE id = :id",
        ph=f"09{uuid.uuid4().int % 100_000_000:08d}",
        by=admin_a_id,
        id=admin_b_id,
    )

    # 4. Đề nghị đổi số do IT lập cho quản lý (PHONE_CHANGE_STALE): không Admin nào đếm
    stale_mgr_id, _, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=cid)
    _sql(
        "UPDATE users SET pending_phone = :ph, pending_phone_by = :by WHERE id = :id",
        ph=f"09{uuid.uuid4().int % 100_000_000:08d}",
        by=it_id,
        id=stale_mgr_id,
    )

    # 5. Đề nghị đổi số trên tài khoản đang PENDING: không đếm
    _sql(
        "UPDATE users SET status = 'PENDING', created_by = :cby, pending_phone = :ph, pending_phone_by = :pby WHERE id = :id",
        cby=admin_a_id,
        ph=f"09{uuid.uuid4().int % 100_000_000:08d}",
        pby=admin_a_id,
        id=mgr_pending_id,
    )

    # 6. Đề nghị đổi số của nhân viên CREW: không thuộc phạm vi Admin
    _sql(
        "UPDATE users SET pending_phone = :ph, pending_phone_by = :by WHERE id = :id",
        ph=f"09{uuid.uuid4().int % 100_000_000:08d}",
        by=it_id,
        id=crew_id,
    )

    after_a = client.get("/api/v1/admin/dashboard/attention", headers=h_a).json()
    after_b = client.get("/api/v1/admin/dashboard/attention", headers=h_b).json()

    # Dữ liệu cũ PENDING và đổi số: mọi Admin (kể cả người tạo/đề nghị) đều thấy
    # mgr_pending_id là tài khoản cấp quản lý PENDING -> cả A và B thấy +2 (pending_center + mgr_pending)
    assert after_a["pending_users"] - before_a["pending_users"] == 2
    assert after_b["pending_users"] - before_b["pending_users"] == 2

    # Cả A và B thấy +2 đề nghị đổi số do Admin A lập (mgr_id + admin_b_id); loại stale IT và PENDING
    assert after_a["pending_phone_changes"] - before_a["pending_phone_changes"] == 2
    assert after_b["pending_phone_changes"] - before_b["pending_phone_changes"] == 2


def test_attention_change_requests_overdue_and_sos_match_server_rules():
    admin_a_id, admin_a, _ = _create_user(role="ADMIN")
    _, admin_b, _ = _create_user(role="ADMIN")
    ops_id, _, _ = _create_user(role="MANAGER", scope="CENTER_OPS")

    h_a = _auth(admin_a)
    h_b = _auth(admin_b)

    today = vn_today()
    tomorrow = today + timedelta(days=1)

    before_a = client.get("/api/v1/admin/dashboard/attention", headers=h_a).json()
    before_b = client.get("/api/v1/admin/dashboard/attention", headers=h_b).json()
    dash = client.get("/api/v1/admin/dashboard", headers=h_a).json()

    assert before_a["discrepancy_shifts"] == dash["discrepancy_shifts"]
    assert before_a["open_review_flags"] == dash["open_review_flags"]

    # Quá hạn: hiệu lực đúng hôm nay (giờ VN)
    overdue_id = _insert_cr(
        kind="POLICY",
        target_key=f"policy:TEST_OD_{uuid.uuid4().hex[:6]}",
        created_by=ops_id,
        effective_from=today.isoformat(),
        after={"key": "TEST", "value": "1"},
    )
    # Còn hạn do Trung tâm soạn
    _insert_cr(
        kind="POLICY",
        target_key=f"policy:TEST_OK_{uuid.uuid4().hex[:6]}",
        created_by=ops_id,
        effective_from=tomorrow.isoformat(),
        after={"key": "TEST", "value": "2"},
    )
    # Còn hạn nhưng do chính Admin A soạn: không tính actionable cho A, có cho B
    _insert_cr(
        kind="POLICY",
        target_key=f"policy:TEST_SELF_{uuid.uuid4().hex[:6]}",
        created_by=admin_a_id,
        effective_from=tomorrow.isoformat(),
        after={"key": "TEST", "value": "3"},
    )
    # Loại không quá hạn dù không có ngày hiệu lực
    _insert_cr(
        kind="PAYEE",
        target_key=f"payee:TEST_{uuid.uuid4().hex[:6]}",
        created_by=ops_id,
        effective_from=None,
    )
    _insert_cr(
        kind="COMPANY",
        target_key=f"company:test:{uuid.uuid4().hex[:6]}:reopen",
        created_by=ops_id,
        effective_from=None,
    )
    _insert_cr(
        kind="REFUND",
        target_key=f"complaint:test:{uuid.uuid4().hex[:6]}",
        created_by=ops_id,
        effective_from=None,
    )

    after_a = client.get("/api/v1/admin/dashboard/attention", headers=h_a).json()
    after_b = client.get("/api/v1/admin/dashboard/attention", headers=h_b).json()

    assert after_a["change_requests"]["total"] - before_a["change_requests"]["total"] == 6
    assert after_a["change_requests"]["overdue"] - before_a["change_requests"]["overdue"] == 1
    assert after_a["change_requests"]["actionable"] - before_a["change_requests"]["actionable"] == 4
    assert after_b["change_requests"]["actionable"] - before_b["change_requests"]["actionable"] == 5

    # Xác nhận điều kiện quá hạn khớp đúng approve_change_request
    approve_res = client.post(f"/api/v1/admin/change-requests/{overdue_id}/approve", headers=h_a)
    assert approve_res.status_code == 409
    assert approve_res.json()["code"] == "EFFECTIVE_DATE_EXPIRED"

    # Kiểm open_sos tăng khi có báo động và giảm khi đóng
    ctx = _shift(client, _route())
    comp_id = _one("SELECT company_id FROM shifts WHERE id = :i", i=ctx["shift_id"])
    _, mgr_user, _ = _create_user(role="MANAGER", scope="COMPANY", company_id=comp_id)
    h_mgr = _auth(mgr_user)
    sos_id = str(uuid.uuid4())
    sos_before = client.get("/api/v1/admin/dashboard/attention", headers=h_a).json()["open_sos"]
    assert (
        client.post(
            "/api/v1/pos/incidents",
            headers=ctx["pos_headers"],
            json={"id": sos_id, "shift_id": ctx["shift_id"], "pressed_at": datetime.now(timezone.utc).isoformat()},
        ).status_code
        == 200
    )
    assert client.get("/api/v1/admin/dashboard/attention", headers=h_a).json()["open_sos"] == sos_before + 1
    assert client.post(f"/api/v1/admin/incidents/{sos_id}/resolve", headers=h_mgr, json={"note": "Xong"}).status_code == 200
    assert client.get("/api/v1/admin/dashboard/attention", headers=h_a).json()["open_sos"] == sos_before


def test_company_change_display_all_forms_without_mutating_before_after():
    _, admin_name, _ = _create_user(role="ADMIN")
    ops_id, _, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    h_admin = _auth(admin_name)

    today = vn_today()
    c_old = _create_company(f"DV Cũ {uuid.uuid4().hex[:6]}")
    c_new = _create_company(f"DV Mới {uuid.uuid4().hex[:6]}")
    c_old_name = _one("SELECT name FROM transport_companies WHERE id = :id", id=c_old)
    c_new_name = _one("SELECT name FROM transport_companies WHERE id = :id", id=c_new)

    route = _route()
    rid = route["id"]
    r_ref = _one("SELECT ref FROM routes WHERE id = :id", id=rid)
    r_name = _one("SELECT name FROM routes WHERE id = :id", id=rid)
    _sql("UPDATE routes SET company_id = :c WHERE id = :r", c=c_old, r=rid)
    _insert_contract(c_old, rid, today - timedelta(days=10), today + timedelta(days=365))

    # 1. route_transfer
    tr_after = {
        "to_company_id": str(c_new),
        "handover_date": (today + timedelta(days=10)).isoformat(),
        "ends_on": (today + timedelta(days=400)).isoformat(),
    }
    tr_before = {"target_key": f"route_transfer:{rid}", "deferred_to": "BE10"}
    cr_tr = _insert_cr(
        kind="COMPANY",
        target_key=f"route_transfer:{rid}",
        created_by=ops_id,
        before=tr_before,
        after=tr_after,
    )

    # 2. company:new
    new_after = {
        "name": "Đơn vị Tuyến Xanh",
        "business_code": f"BC-{uuid.uuid4().hex[:6]}",
        "contract": {
            "contract_no": "HD-MOI-01",
            "starts_on": today.isoformat(),
            "ends_on": (today + timedelta(days=365)).isoformat(),
            "route_ids": [str(rid)],
        },
    }
    cr_new = _insert_cr(
        kind="COMPANY",
        target_key=f"company:new:{new_after['business_code']}",
        created_by=ops_id,
        after=new_after,
    )

    # 3. company:<id>:contract
    ct_after = {
        "contract_no": "HD-BO-SUNG",
        "starts_on": today.isoformat(),
        "ends_on": (today + timedelta(days=365)).isoformat(),
        "route_ids": [str(rid)],
    }
    cr_ct = _insert_cr(
        kind="COMPANY",
        target_key=f"company:{c_old}:contract",
        created_by=ops_id,
        after=ct_after,
    )

    # 4. company:<id>:reopen
    cr_reopen = _insert_cr(
        kind="COMPANY",
        target_key=f"company:{c_old}:reopen",
        created_by=ops_id,
        after={"reason": "Đã khắc phục"},
    )

    # 5. company:<id>:terminate
    cr_term = _insert_cr(
        kind="COMPANY",
        target_key=f"company:{c_new}:terminate",
        created_by=ops_id,
        after={"reason": "Hết hạn hợp đồng"},
    )

    # Kiểm API chi tiết và bảo toàn nguyên vẹn before/after
    d_tr = client.get(f"/api/v1/admin/change-requests/{cr_tr}", headers=h_admin).json()
    assert d_tr["before"] == tr_before
    assert d_tr["after"] == tr_after
    assert d_tr["company_change"] == {
        "action": "ROUTE_TRANSFER",
        "route": {"id": str(rid), "ref": r_ref, "name": r_name},
        "from_company": {"id": str(c_old), "name": c_old_name},
        "to_company": {"id": str(c_new), "name": c_new_name},
    }

    d_new = client.get(f"/api/v1/admin/change-requests/{cr_new}", headers=h_admin).json()
    assert d_new["after"] == new_after
    assert d_new["company_change"]["action"] == "NEW_COMPANY"
    assert d_new["company_change"]["company"]["name"] == "Đơn vị Tuyến Xanh"
    assert d_new["company_change"]["routes"] == [{"id": str(rid), "ref": r_ref, "name": r_name}]

    d_ct = client.get(f"/api/v1/admin/change-requests/{cr_ct}", headers=h_admin).json()
    assert d_ct["after"] == ct_after
    assert d_ct["company_change"]["action"] == "ADD_CONTRACT"
    assert d_ct["company_change"]["company"] == {"id": str(c_old), "name": c_old_name}
    assert d_ct["company_change"]["routes"] == [{"id": str(rid), "ref": r_ref, "name": r_name}]

    d_reopen = client.get(f"/api/v1/admin/change-requests/{cr_reopen}", headers=h_admin).json()
    assert d_reopen["company_change"] == {
        "action": "REOPEN",
        "company": {"id": str(c_old), "name": c_old_name},
        "routes": [],
    }

    d_term = client.get(f"/api/v1/admin/change-requests/{cr_term}", headers=h_admin).json()
    assert d_term["company_change"] == {
        "action": "TERMINATE",
        "company": {"id": str(c_new), "name": c_new_name},
        "routes": [],
    }

    # Danh sách COMPANY cũng trả kèm company_change
    listed = client.get("/api/v1/admin/change-requests?kind=COMPANY&limit=100", headers=h_admin).json()["items"]
    by_id = {x["id"]: x for x in listed}
    assert by_id[str(cr_tr)]["company_change"]["route"]["ref"] == r_ref
    assert by_id[str(cr_term)]["company_change"]["company"]["name"] == c_new_name
