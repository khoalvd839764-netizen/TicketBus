"""Kiểm thử B1 (Lượt nghi vấn có việc tiếp theo) và B2 (Admin từ chối khoản hoàn)."""
from __future__ import annotations

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import create_app
from tests.test_center_split_step1 import _make_headers, _mk_company, _mk_discrepancy_shift, _mk_route
from tests.test_it_support_actions import _sql

client = TestClient(create_app())


def _mk_device(company_id: uuid.UUID, name: str, suspicious: bool = True) -> uuid.UUID:
    did = uuid.uuid4()
    _sql(
        """
        INSERT INTO devices (id, kind, name, status, company_id, public_key, suspicious)
        VALUES (:d, 'POS', :n, 'ACTIVE', :c, :pk, :s)
        """,
        d=did,
        n=name,
        c=company_id,
        pk=f"pk-{did.hex}".encode(),
        s=suspicious,
    )
    return did


def _mk_card(owner_id: uuid.UUID, managed_by_id: uuid.UUID | None = None, status: str = "LOCKED") -> uuid.UUID:
    cid = uuid.uuid4()
    _sql(
        """
        INSERT INTO physical_cards (id, uid, card_type, owner_user_id, managed_by_user_id, status, deposit_amount)
        VALUES (:id, :uid, 'STANDARD', :o, :m, :st, 20000)
        """,
        id=cid,
        uid=f"CARD{cid.hex[:10].upper()}",
        o=owner_id,
        m=managed_by_id,
        st=status,
    )
    return cid


def _mk_child_pass(guardian_id: uuid.UUID) -> uuid.UUID:
    cp_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO child_passes (id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until)
        VALUES (:id, :g, 'Bé Thử', DATE '2019-05-01', 1, 'ACTIVE', CURRENT_DATE + 365)
        """,
        id=cp_id,
        g=guardian_id,
    )
    return cp_id


def test_b1_device_confirmed_creates_it_ticket_isolates_companies_and_clears_suspicious_safely():
    comp_a = _mk_company("Đơn Vị B1 A")
    comp_b = _mk_company("Đơn Vị B1 B")
    care_uid, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, it_a = _make_headers([("IT", None)], company_id=comp_a)
    _, it_b = _make_headers([("IT", None)], company_id=comp_b)

    dev_id = _mk_device(comp_a, "POS-B1-01", suspicious=True)
    flag1 = uuid.uuid4()
    flag2 = uuid.uuid4()
    _sql(
        """
        INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status)
        VALUES (:id, 'CHAIN_GAP', 'DEVICE', :d, CAST(:ev AS jsonb), 'OPEN')
        """,
        id=flag1,
        d=dev_id,
        ev=json.dumps({"missing_seqs": [5, 6, 7]}),
    )
    _sql(
        """
        INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status)
        VALUES (:id, 'CHAIN_GAP', 'DEVICE', :d, CAST(:ev AS jsonb), 'OPEN')
        """,
        id=flag2,
        d=dev_id,
        ev=json.dumps({"missing_seqs": [11]}),
    )

    # 1. Kết luận vi phạm flag1 -> tạo yêu cầu kiểm tra máy cho IT đơn vị A trong cùng giao dịch
    r = client.post(
        f"/api/v1/admin/review-flags/{flag1}/resolve",
        headers=care,
        json={"status": "CONFIRMED", "conclusion": "Thiếu lượt đồng bộ cần kiểm tra"},
    )
    assert r.status_code == 200, r.text

    # Có AuditLogs
    audits = _sql("SELECT action FROM audit_logs WHERE entity_id = :id", id=flag1)
    assert any(a[0] == "REVIEW_FLAG_RESOLVE" for a in audits)

    # Detail của review_flag hiện trạng thái support_ticket
    detail = client.get(f"/api/v1/admin/review-flags/{flag1}", headers=care).json()
    assert detail["support_ticket"] is not None
    ticket_id = detail["support_ticket"]["id"]
    assert detail["support_ticket"]["status"] == "OPEN"

    # IT đơn vị A thấy ticket; nội dung đúng mẫu và không lộ SĐT/tài khoản Trung tâm
    it_list = client.get("/api/v1/admin/support-tickets", headers=it_a).json()["items"]
    t_row = next((t for t in it_list if t["id"] == ticket_id), None)
    assert t_row is not None
    assert "Kiểm tra máy POS-B1-01, thiếu 3 lượt" in t_row["description"]
    assert t_row["pending_phone"] is None

    t_detail = client.get(f"/api/v1/admin/support-tickets/{ticket_id}", headers=it_a).json()
    assert t_detail["requester"] is None
    assert len(t_detail["related_devices"]) == 1
    assert t_detail["related_devices"][0]["id"] == str(dev_id)

    # IT đơn vị B KHÔNG thấy ticket
    it_b_list = client.get("/api/v1/admin/support-tickets", headers=it_b).json()["items"]
    assert all(t["id"] != ticket_id for t in it_b_list)
    assert client.get(f"/api/v1/admin/support-tickets/{ticket_id}", headers=it_b).status_code == 404

    # IT A nhận xử lý, KHÔNG được thao tác trên tài khoản người Trung tâm (đặt lại mật khẩu, mở khóa, đổi số)
    assert client.post(
        f"/api/v1/admin/support-tickets/{ticket_id}/update",
        headers=it_a,
        json={"status": "IN_PROGRESS"},
    ).status_code == 200
    assert client.post(
        f"/api/v1/admin/support-tickets/{ticket_id}/actions",
        headers=it_a,
        json={"action": "SEND_RESET_LINK"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/admin/support-tickets/{ticket_id}/actions",
        headers=it_a,
        json={"action": "UNLOCK", "reason": "Thử"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/admin/support-tickets/{ticket_id}/update",
        headers=it_a,
        json={"status": "WAITING_MANAGER", "new_phone": "0981112233"},
    ).status_code == 403

    # IT A xử lý xong ticket khi flag2 vẫn OPEN -> devices.suspicious VẪN TRUE
    assert client.post(
        f"/api/v1/admin/support-tickets/{ticket_id}/update",
        headers=it_a,
        json={"status": "RESOLVED", "resolution": "Đã kiểm tra dây và đồng bộ lại"},
    ).status_code == 200
    assert _sql("SELECT suspicious FROM devices WHERE id = :d", d=dev_id)[0][0] is True

    # Trung tâm xem detail thấy cách IT xử lý
    detail_after = client.get(f"/api/v1/admin/review-flags/{flag1}", headers=care).json()
    assert detail_after["support_ticket"]["status"] == "RESOLVED"
    assert detail_after["support_ticket"]["resolution"] == "Đã kiểm tra dây và đồng bộ lại"

    # Bỏ qua flag2 -> không còn flag OPEN và không còn ticket mở -> devices.suspicious trở thành FALSE
    assert client.post(
        f"/api/v1/admin/review-flags/{flag2}/resolve",
        headers=care,
        json={"status": "DISMISSED", "conclusion": "Đứt mạng tạm thời"},
    ).status_code == 200
    assert _sql("SELECT suspicious FROM devices WHERE id = :d", d=dev_id)[0][0] is False

    # Trung tâm mở lại ticket trong 24 giờ -> thành công và đặt lại suspicious = TRUE
    assert client.post(
        f"/api/v1/admin/support-tickets/{ticket_id}/reopen",
        headers=care,
        json={"reason": "Phát sinh thiếu tiếp"},
    ).status_code == 200
    assert _sql("SELECT suspicious FROM devices WHERE id = :d", d=dev_id)[0][0] is True


def test_b1_self_action_forbidden_for_all_target_types_and_hold_and_notify():
    comp = _mk_company("Đơn Vị B1 Self")
    route = _mk_route(comp, "88", "Tuyến 88 B1")
    care_uid, care = _make_headers([("MANAGER", "CENTER_CARE")])
    other_uid, _ = _make_headers([("PASSENGER", None)])

    # 1. Thẻ mình là chủ
    card_own = _mk_card(care_uid, None, status="LOCKED")
    # 2. Thẻ mình quản lý hộ
    card_managed = _mk_card(other_uid, care_uid, status="LOCKED")
    # 3. Mã trẻ em của con mình
    child_own = _mk_child_pass(care_uid)
    # 4. Ca mình chạy
    dev_id = _mk_device(comp, "POS-SELF", suspicious=False)
    assign_id = uuid.uuid4()
    shift_own = uuid.uuid4()
    _sql(
        """
        INSERT INTO shift_assignments (
            id, user_id, route_id, company_id, vehicle_plate, work_date,
            role, duty, pos_holder, start_at, end_at, status
        ) VALUES (:a, :u, :r, :c, '51B-99999', CURRENT_DATE, 'CREW', 'ATTENDANT', TRUE, now(), now() + interval '4 hours', 'DONE')
        """,
        a=assign_id,
        u=care_uid,
        r=route,
        c=comp,
    )
    _sql(
        """
        INSERT INTO shifts (id, user_id, device_id, route_id, vehicle_plate, role, company_id, shift_assignment_id, opened_at, status)
        VALUES (:s, :u, :d, :r, '51B-99999', 'CREW', :c, :a, now(), 'CLOSED')
        """,
        s=shift_own,
        u=care_uid,
        d=dev_id,
        r=route,
        c=comp,
        a=assign_id,
    )

    cases = [
        ("CARD_TWO_BUSES", "CARD", card_own, {"status": "DISMISSED", "conclusion": "Tự bỏ qua"}),
        ("CARD_TWO_BUSES", "CARD", card_managed, {"status": "DISMISSED", "conclusion": "Tự bỏ qua"}),
        ("QR_TWO_BUSES", "USER", care_uid, {"status": "DISMISSED", "conclusion": "Tự bỏ qua"}),
        ("CHILD_TWO_BUSES", "CHILD_PASS", child_own, {"status": "DISMISSED", "conclusion": "Tự bỏ qua"}),
        ("MANUAL_HIGH", "SHIFT", shift_own, {"status": "DISMISSED", "conclusion": "Tự bỏ qua"}),
    ]
    for kind, tt, tid, body in cases:
        fid = uuid.uuid4()
        _sql(
            "INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status) VALUES (:id, :k, :tt, :tid, '{}', 'OPEN')",
            id=fid,
            k=kind,
            tt=tt,
            tid=tid,
        )
        res = client.post(f"/api/v1/admin/review-flags/{fid}/resolve", headers=care, json=body)
        assert res.status_code == 403 and res.json()["code"] == "SELF_ACTION_FORBIDDEN", (tt, res.text)
        if tt in ("CARD", "USER"):
            res2 = client.post(
                f"/api/v1/admin/review-flags/{fid}/hold-and-notify",
                headers=care,
                json={"note": "Tự khóa"},
            )
            assert res2.status_code == 403 and res2.json()["code"] == "SELF_ACTION_FORBIDDEN"


def test_b1_concurrent_resolve_only_one_succeeds_and_hold_and_notify_audits():
    _, care1 = _make_headers([("MANAGER", "CENTER_CARE")])
    _, care2 = _make_headers([("MANAGER", "CENTER_CARE")])
    pax_uid, _ = _make_headers([("PASSENGER", None)])
    card_id = _mk_card(pax_uid, None, status="ACTIVE")

    flag_id = uuid.uuid4()
    _sql(
        "INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status) VALUES (:id, 'CARD_TWO_BUSES', 'CARD', :c, '{}', 'OPEN')",
        id=flag_id,
        c=card_id,
    )

    def _call(hdr):
        return client.post(
            f"/api/v1/admin/review-flags/{flag_id}/resolve",
            headers=hdr,
            json={
                "status": "CONFIRMED",
                "conclusion": "Sao chép thẻ",
                "card_action": "LOCK_AND_NOTIFY",
                "notify_message": "Thẻ bị tạm khóa để kiểm tra.",
            },
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as ex:
        codes = sorted(list(ex.map(_call, [care1, care2])))
    assert codes == [200, 409]
    assert _sql("SELECT status FROM physical_cards WHERE id = :c", c=card_id)[0][0] == "LOCKED"

    # Kiểm hold-and-notify ghi AuditLogs
    card2 = _mk_card(pax_uid, None, status="LOCKED")
    flag2 = uuid.uuid4()
    _sql(
        "INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status) VALUES (:id, 'CARD_TWO_BUSES', 'CARD', :c, '{}', 'OPEN')",
        id=flag2,
        c=card2,
    )
    r_hn = client.post(
        f"/api/v1/admin/review-flags/{flag2}/hold-and-notify",
        headers=care1,
        json={"note": "Giữ khóa thẻ để xác minh"},
    )
    assert r_hn.status_code == 200, r_hn.text
    audits = _sql("SELECT action FROM audit_logs WHERE entity_id = :id", id=flag2)
    assert any(a[0] == "REVIEW_FLAG_HOLD_AND_NOTIFY" for a in audits)


def test_b1_shift_violation_appears_in_company_attention_until_seen():
    comp = _mk_company("Đơn Vị B1 Shift")
    other_comp = _mk_company("Đơn Vị B1 Khác")
    route = _mk_route(comp, "89", "Tuyến 89 B1")
    shift_id = _mk_discrepancy_shift(comp, route, "Nhân viên Vi Phạm", f"094{uuid.uuid4().int % 10**7:07d}")
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, comp_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=comp)
    _, other_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=other_comp)

    flag_id = uuid.uuid4()
    _sql(
        "INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status) VALUES (:id, 'MANUAL_HIGH', 'SHIFT', :s, '{}', 'OPEN')",
        id=flag_id,
        s=shift_id,
    )
    assert client.post(
        f"/api/v1/admin/review-flags/{flag_id}/resolve",
        headers=care,
        json={"status": "CONFIRMED", "conclusion": "Tỷ lệ bấm thủ công bất thường"},
    ).status_code == 200

    att = client.get("/api/v1/admin/dashboard/company-attention", headers=comp_mgr).json()
    assert any(i["kind"] == "SHIFT_VIOLATION" and i["flag_id"] == str(flag_id) for i in att["items"])

    # Quản lý đơn vị khác không thấy và không bấm Đã xem được (404)
    att_other = client.get("/api/v1/admin/dashboard/company-attention", headers=other_mgr).json()
    assert all(i.get("flag_id") != str(flag_id) for i in att_other["items"])
    assert client.post(f"/api/v1/admin/review-flags/{flag_id}/company-seen", headers=other_mgr).status_code == 404

    # Quản lý đơn vị bấm Đã xem -> biến mất khỏi company-attention
    assert client.post(f"/api/v1/admin/review-flags/{flag_id}/company-seen", headers=comp_mgr).status_code == 200
    att_after = client.get("/api/v1/admin/dashboard/company-attention", headers=comp_mgr).json()
    assert all(i.get("flag_id") != str(flag_id) for i in att_after["items"])


def test_b2_admin_reject_refund_returns_complaint_to_open_without_notifying_passenger():
    pax_uid, _ = _make_headers([("PASSENGER", None)])
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, admin = _make_headers([("ADMIN", None)])

    # Tạo ví + nạp lịch sử hoàn 95.000đ để vượt ngưỡng 100.000đ
    wid = uuid.uuid4()
    _sql("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:w, :u, 0) ON CONFLICT (user_id) DO NOTHING", w=wid, u=pax_uid)
    wid = _sql("SELECT id FROM wallets WHERE user_id = :u", u=pax_uid)[0][0]
    _sql(
        "INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key) VALUES (:i, :w, 'COMPLAINT_REFUND', 95000, :k)",
        i=uuid.uuid4(),
        w=wid,
        k=f"b2-prior-{wid}",
    )

    # Tạo 1 lượt đi 20.000đ + khiếu nại OPEN
    comp = _mk_company("Đơn Vị B2")
    route = _mk_route(comp, "87", "Tuyến 87 B2")
    dev_id = _mk_device(comp, "POS-B2", suspicious=False)
    scan_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO scan_logs (id, device_id, device_seq, tap, method, user_id, scanned_at, mode, pos_result, fare_charged)
        VALUES (:s, :d, 1, 'ON', 'QR', :u, now() - interval '1 day', 'ONLINE', 'GREEN', 20000)
        """,
        s=scan_id,
        d=dev_id,
        u=pax_uid,
    )
    _sql(
        "INSERT INTO wallet_transactions (id, wallet_id, type, amount, scan_log_id, idempotency_key) VALUES (:i, :w, 'FARE', -20000, :s, :k)",
        i=uuid.uuid4(),
        w=wid,
        s=scan_id,
        k=f"b2-fare-{scan_id}",
    )
    comp_id = uuid.uuid4()
    due_at = datetime.now(timezone.utc) + timedelta(days=2)
    _sql(
        "INSERT INTO complaints (id, user_id, channel, reason, description, status, due_at) VALUES (:c, :u, 'APP', 'WRONG_FARE', 'Bị trừ sai', 'OPEN', :due)",
        c=comp_id,
        u=pax_uid,
        due=due_at,
    )
    _sql("INSERT INTO complaint_scans (complaint_id, scan_log_id) VALUES (:c, :s)", c=comp_id, s=scan_id)

    # Care đề xuất hoàn 15.000đ -> WAITING_ADMIN
    r1 = client.post(
        f"/api/v1/admin/complaints/{comp_id}/resolve",
        headers=care,
        json={"decision": "ACCEPTED", "refund_amount": 15000, "reply": "Đề xuất hoàn 15k"},
    )
    assert r1.status_code == 200 and r1.json()["status"] == "WAITING_ADMIN"
    cr_id = r1.json()["change_request"]["id"]

    notifs_before = _sql("SELECT count(*) FROM notifications WHERE user_id = :u", u=pax_uid)[0][0]
    ledger_before = _sql("SELECT count(*) FROM wallet_transactions WHERE complaint_id = :c", c=comp_id)[0][0]
    assert ledger_before == 0

    # Admin từ chối khoản hoàn với lý do nội bộ
    admin_reason = "Cần kiểm tra lại bậc trạm trước khi hoàn 15k"
    r_rej = client.post(
        f"/api/v1/admin/change-requests/{cr_id}/reject",
        headers=admin,
        json={"reject_reason": admin_reason},
    )
    assert r_rej.status_code == 200 and r_rej.json()["status"] == "REJECTED"

    # Kiểm tra kết quả B2:
    # 1. Khiếu nại về OPEN, refund_amount = NULL, reply KHÔNG chứa lý do của Admin
    c_row = _sql("SELECT status, refund_amount, reply, closed_at FROM complaints WHERE id = :c", c=comp_id)[0]
    assert c_row[0] == "OPEN"
    assert c_row[1] is None
    assert c_row[2] != admin_reason
    assert c_row[3] is None
    # 2. complaint_scans vẫn is_open = TRUE
    assert _sql("SELECT is_open FROM complaint_scans WHERE complaint_id = :c", c=comp_id)[0][0] is True
    # 3. KHÔNG báo khách, sổ cái KHÔNG đổi
    assert _sql("SELECT count(*) FROM notifications WHERE user_id = :u", u=pax_uid)[0][0] == notifs_before
    assert _sql("SELECT count(*) FROM wallet_transactions WHERE complaint_id = :c", c=comp_id)[0][0] == 0
    # 4. Trang chi tiết & danh sách hiện admin_returned + lý do Admin; center-attention hiện REFUND_RETURNED
    detail = client.get(f"/api/v1/admin/complaints/{comp_id}", headers=care).json()
    assert detail["admin_returned"] is True
    assert detail["admin_reject_reason"] == admin_reason
    att = client.get("/api/v1/admin/dashboard/center-attention", headers=care).json()
    assert any(i["kind"] == "REFUND_RETURNED" and i["id"] == f"comp-returned:{comp_id}" for i in att["care"]["items"])
    # 5. Care sửa số tiền gửi lại được (tạo yêu cầu mới, lịch sử giữ nguyên)
    r2 = client.post(
        f"/api/v1/admin/complaints/{comp_id}/resolve",
        headers=care,
        json={"decision": "ACCEPTED", "refund_amount": 10000, "reply": "Điều chỉnh hoàn 10k"},
    )
    assert r2.status_code == 200 and r2.json()["status"] == "WAITING_ADMIN"
    cr_id_2 = r2.json()["change_request"]["id"]
    assert cr_id_2 != cr_id
    assert _sql("SELECT count(*) FROM change_requests WHERE complaint_id = :c", c=comp_id)[0][0] == 2


def test_b1_flag_cannot_unlock_card_the_customer_reported_lost_nor_skip_follow_up():
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    pax_uid, _ = _make_headers([("PASSENGER", None)])
    card_id = _mk_card(pax_uid, None, status="LOCKED")
    _sql(
        "INSERT INTO blacklist (id, target_type, target_id, reason, version) "
        "VALUES (:i, 'CARD', :c, 'LOST', (SELECT COALESCE(MAX(version), 0) + 1 FROM blacklist))",
        i=uuid.uuid4(), c=card_id,
    )
    device_id = _mk_device(_mk_company("Đơn Vị B1 Máy"), "POS-B1-09")
    flags = {}
    for kind, target_type, target in (("CARD_TWO_BUSES", "CARD", card_id), ("CHAIN_GAP", "DEVICE", device_id)):
        flags[target_type] = uuid.uuid4()
        _sql(
            "INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status) "
            "VALUES (:i, :k, :tt, :t, '{}', 'OPEN')",
            i=flags[target_type], k=kind, tt=target_type, t=target,
        )
    r = client.post(
        f"/api/v1/admin/review-flags/{flags['CARD']}/resolve",
        headers=care,
        json={"status": "CONFIRMED", "conclusion": "Nhầm", "card_action": "UNLOCK"},
    )
    assert r.status_code == 409 and r.json()["code"] == "CARD_LOCKED_BY_CUSTOMER"
    assert _sql("SELECT status FROM physical_cards WHERE id = :c", c=card_id)[0][0] == "LOCKED"
    r = client.post(
        f"/api/v1/admin/review-flags/{flags['DEVICE']}/hold-and-notify", headers=care, json={"note": "x"}
    )
    assert r.status_code == 422
    assert {_sql("SELECT status FROM review_flags WHERE id = :i", i=f)[0][0] for f in flags.values()} == {"OPEN"}
