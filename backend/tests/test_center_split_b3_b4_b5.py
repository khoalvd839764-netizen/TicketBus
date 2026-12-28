"""Kiểm thử B3 (Tính lại giá chỉ đọc), B4 (Tra cứu khách 2 bước có lý do), B5 (Chuyển Khai thác không lộ PII)."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import create_app
from tests.test_center_split_step1 import _make_headers, _mk_company, _mk_route
from tests.test_it_support_actions import _sql

client = TestClient(create_app())


def _mk_wallet(user_id: uuid.UUID, balance: int = 50000) -> uuid.UUID:
    wid = uuid.uuid4()
    _sql(
        "INSERT INTO wallets (id, user_id, debt_balance) VALUES (:w, :u, 0) ON CONFLICT (user_id) DO NOTHING",
        w=wid,
        u=user_id,
    )
    wid = _sql("SELECT id FROM wallets WHERE user_id = :u", u=user_id)[0][0]
    _sql(
        "INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key) VALUES (:i, :w, 'TOPUP', :a, :k)",
        i=uuid.uuid4(),
        w=wid,
        a=balance,
        k=f"b3-topup-{uuid.uuid4().hex}",
    )
    return wid


def test_b3_recalculate_is_strictly_readonly_and_honest_when_unavailable():
    pax_uid, _ = _make_headers([("PASSENGER", None)])
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    wid = _mk_wallet(pax_uid, 100000)

    # Vé kỳ chưa kích hoạt — chứng minh tính lại KHÔNG được kích hoạt vé!
    pass_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO passes (id, user_id, kind, price, purchased_at, activate_before, activated_at)
        VALUES (:id, :u, 'DAY', 25000, now() - interval '2 days', CURRENT_DATE + 10, NULL)
        """,
        id=pass_id,
        u=pax_uid,
    )

    # Tạo tuyến FLAT cô lập với bảng giá để không phụ thuộc seed hay đụng tuyến '01'
    comp_id = _mk_company("Đơn Vị B3")
    route_id = _mk_route(comp_id, f"B3-{uuid.uuid4().hex[:4].upper()}", "Tuyến B3")
    fg_id = uuid.uuid4()
    _sql(
        "INSERT INTO fare_groups (id, name) VALUES (:id, :n)",
        id=fg_id,
        n=f"Nhóm giá B3-{fg_id.hex[:6]}",
    )
    _sql(
        "INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from) VALUES (:id, :fg, 7000, '2025-01-01')",
        id=uuid.uuid4(),
        fg=fg_id,
    )
    _sql(
        "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from, name) VALUES (:id, :r, :fg, 'FLAT', '2025-01-01', 'Tuyến B3')",
        id=uuid.uuid4(),
        r=route_id,
        fg=fg_id,
    )
    dev_id = uuid.uuid4()
    _sql(
        "INSERT INTO devices (id, kind, name, status, company_id, public_key) VALUES (:d, 'POS', 'POS-B3', 'ACTIVE', :c, :pk)",
        d=dev_id,
        c=comp_id,
        pk=f"pk-{dev_id.hex}".encode(),
    )
    crew_uid, _ = _make_headers([("CREW", None)], company_id=comp_id)
    sa_id = uuid.uuid4()
    shift_id = uuid.uuid4()
    trip_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status)
        VALUES (:a, :u, :r, :c, '51B-B3001', CURRENT_DATE, 'CREW', 'ATTENDANT', TRUE, now()-interval '2h', now()+interval '4h', 'DONE')
        """,
        a=sa_id,
        u=crew_uid,
        r=route_id,
        c=comp_id,
    )
    _sql(
        """
        INSERT INTO shifts (id, user_id, device_id, route_id, vehicle_plate, role, company_id, shift_assignment_id, opened_at, status)
        VALUES (:s, :u, :d, :r, '51B-B3001', 'CREW', :c, :a, now()-interval '2h', 'RECONCILED')
        """,
        s=shift_id,
        u=crew_uid,
        d=dev_id,
        r=route_id,
        c=comp_id,
        a=sa_id,
    )
    _sql(
        "INSERT INTO trips (id, shift_id, direction, started_at) VALUES (:t, :s, 'OUT', now()-interval '1h')",
        t=trip_id,
        s=shift_id,
    )

    # Lượt 1: có tuyến 01, trừ 15.000đ (nhiều hơn giá thật)
    scan_ok = uuid.uuid4()
    _sql(
        """
        INSERT INTO scan_logs (id, device_id, device_seq, trip_id, tap, method, user_id, scanned_at, mode, pos_result, fare_charged, fare_rule_applied)
        VALUES (:id, :d, 1, :t, 'ON', 'QR', :u, now()-interval '30 minutes', 'ONLINE', 'GREEN', 15000, 'BASE_FARE')
        """,
        id=scan_ok,
        d=dev_id,
        t=trip_id,
        u=pax_uid,
    )
    _sql(
        "INSERT INTO wallet_transactions (id, wallet_id, type, amount, scan_log_id, idempotency_key) VALUES (:i, :w, 'FARE', -15000, :s, :k)",
        i=uuid.uuid4(),
        w=wid,
        s=scan_ok,
        k=f"b3-fare-{scan_ok}",
    )

    # Lượt 2: thiếu chuyến/tuyến -> không tính lại được, phải báo UNAVAILABLE (không đoán số)
    scan_missing = uuid.uuid4()
    _sql(
        """
        INSERT INTO scan_logs (id, device_id, device_seq, trip_id, tap, method, user_id, scanned_at, mode, pos_result, fare_charged)
        VALUES (:id, :d, 2, NULL, 'ON', 'QR', :u, now()-interval '20 minutes', 'ONLINE', 'GREEN', 7000)
        """,
        id=scan_missing,
        d=dev_id,
        u=pax_uid,
    )

    comp_id_rec = uuid.uuid4()
    _sql(
        "INSERT INTO complaints (id, user_id, channel, reason, description, status, due_at) VALUES (:c, :u, 'APP', 'WRONG_FARE', 'Kiểm tra giá', 'OPEN', now() + interval '2 days')",
        c=comp_id_rec,
        u=pax_uid,
    )
    _sql("INSERT INTO complaint_scans (complaint_id, scan_log_id) VALUES (:c, :s)", c=comp_id_rec, s=scan_ok)
    _sql("INSERT INTO complaint_scans (complaint_id, scan_log_id) VALUES (:c, :s)", c=comp_id_rec, s=scan_missing)

    tx_before = _sql("SELECT count(*) FROM wallet_transactions WHERE wallet_id = :w", w=wid)[0][0]
    wallet_before = _sql("SELECT debt_balance FROM wallets WHERE id = :w", w=wid)[0][0]
    pass_before = _sql("SELECT activated_at, valid_until FROM passes WHERE id = :p", p=pass_id)[0]

    res = client.get(f"/api/v1/admin/complaints/{comp_id_rec}", headers=care)
    assert res.status_code == 200, res.text
    scans_by_id = {s["scan_log_id"]: s for s in res.json()["scans"]}

    # Lượt 1 tính lại được (vé ngày chưa kích hoạt vẫn được tính 0đ khi chỉ đọc, NHƯNG vé không bị kích hoạt!)
    assert scans_by_id[str(scan_ok)]["recalc_status"] == "OK"
    assert scans_by_id[str(scan_ok)]["recalculated_fare"] is not None
    assert scans_by_id[str(scan_ok)]["recalc_diff"] == 15000 - scans_by_id[str(scan_ok)]["recalculated_fare"]

    # Lượt 2 không có tuyến -> UNAVAILABLE, không đoán số
    assert scans_by_id[str(scan_missing)]["recalc_status"] == "UNAVAILABLE"
    assert scans_by_id[str(scan_missing)]["recalculated_fare"] is None
    assert scans_by_id[str(scan_missing)]["recalc_diff"] is None
    assert scans_by_id[str(scan_missing)]["recalc_note"]

    # Chứng minh wallet_transactions, passes, wallets KHÔNG ĐỔI
    assert _sql("SELECT count(*) FROM wallet_transactions WHERE wallet_id = :w", w=wid)[0][0] == tx_before
    assert _sql("SELECT debt_balance FROM wallets WHERE id = :w", w=wid)[0][0] == wallet_before
    assert _sql("SELECT activated_at, valid_until FROM passes WHERE id = :p", p=pass_id)[0] == pass_before
    assert pass_before[0] is None


def test_b4_passenger_lookup_two_steps_reason_history_gate_and_no_self():
    care_uid, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'PASSENGER', NULL) ON CONFLICT DO NOTHING", u=care_uid)
    pax_uid, _ = _make_headers([("PASSENGER", None)])
    _mk_wallet(pax_uid, 30000)
    pax_phone = _sql("SELECT phone FROM users WHERE id = :u", u=pax_uid)[0][0]

    # 1. Thiếu lý do hoặc lý do lạ -> 422 REASON_REQUIRED
    r_no = client.get("/api/v1/admin/center/passengers/lookup", headers=care, params={"q": pax_phone})
    assert r_no.status_code == 422 and r_no.json()["code"] == "REASON_REQUIRED"
    r_bad = client.get(f"/api/v1/admin/center/passengers/{pax_uid}", headers=care, params={"reason": "CURIOUS"})
    assert r_bad.status_code == 422 and r_bad.json()["code"] == "REASON_REQUIRED"

    # 2. Bước tìm KHÔNG trả số dư, thẻ, lịch sử
    r_step1 = client.get("/api/v1/admin/center/passengers/lookup", headers=care, params={"q": pax_phone, "reason": "CARD"})
    assert r_step1.status_code == 200, r_step1.text
    hit = next(i for i in r_step1.json()["items"] if i["user_id"] == str(pax_uid))
    assert set(hit.keys()) == {"user_id", "short_name", "phone_masked", "status"}

    # 3. Bước chi tiết: lý do CARD/DEBT/CONCESSION KHÔNG mở lịch sử đi lại (recent_scans is None)
    for reason in ("CARD", "DEBT", "CONCESSION"):
        d = client.get(f"/api/v1/admin/center/passengers/{pax_uid}", headers=care, params={"reason": reason}).json()
        assert d["history_allowed"] is False
        assert d["recent_scans"] is None
        assert d["wallet_balance"] == 30000

    # Lý do COMPLAINT / REVIEW_FLAG mở lịch sử đi lại
    for reason in ("COMPLAINT", "REVIEW_FLAG"):
        d = client.get(f"/api/v1/admin/center/passengers/{pax_uid}", headers=care, params={"reason": reason}).json()
        assert d["history_allowed"] is True
        assert isinstance(d["recent_scans"], list)

    # 4. Không mở chi tiết của chính mình -> 403 SELF_ACTION_FORBIDDEN
    r_self = client.get(f"/api/v1/admin/center/passengers/{care_uid}", headers=care, params={"reason": "COMPLAINT"})
    assert r_self.status_code == 403 and r_self.json()["code"] == "SELF_ACTION_FORBIDDEN"


def test_b5_ops_referral_blocks_pii_isolates_ops_view_and_answers_once():
    pax_name = f"KháchB5-{uuid.uuid4().hex[:6]}"
    pax_phone = f"098{uuid.uuid4().int % 10**7:07d}"
    pax_uid = uuid.uuid4()
    _sql("INSERT INTO users (id, phone, full_name, status) VALUES (:u, :p, :n, 'ACTIVE')", u=pax_uid, p=pax_phone, n=pax_name)
    _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'PASSENGER', NULL)", u=pax_uid)

    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, ops = _make_headers([("MANAGER", "CENTER_OPS")])

    comp = _mk_company("Đơn Vị B5")
    route_id = _mk_route(comp, "95", "Tuyến 95 B5")
    comp_desc = f"Khách khiếu nại bí mật {uuid.uuid4().hex[:6]}"
    comp_id = uuid.uuid4()
    _sql(
        "INSERT INTO complaints (id, user_id, channel, reason, description, status, refund_amount, due_at) "
        "VALUES (:c, :u, 'APP', 'WRONG_FARE', :d, 'OPEN', NULL, now() + interval '2 days')",
        c=comp_id,
        u=pax_uid,
        d=comp_desc,
    )

    # 1. Ghi chú chứa >=9 chữ số (kể cả có dấu cách) -> 422 PERSONAL_DATA_NOT_ALLOWED
    for bad_note in ("Liên hệ 0981234567 gấp", "CCCD 079 199 001 234"):
        r_pii = client.post(
            f"/api/v1/admin/complaints/{comp_id}/referrals",
            headers=care,
            json={"route_id": str(route_id), "kind": "FARE", "note": bad_note},
        )
        assert r_pii.status_code == 422 and r_pii.json()["code"] == "PERSONAL_DATA_NOT_ALLOWED"

    # 2. Tạo referral hợp lệ; tạo lần 2 khi đang OPEN -> 409 REFERRAL_EXISTS
    r_ok = client.post(
        f"/api/v1/admin/complaints/{comp_id}/referrals",
        headers=care,
        json={"route_id": str(route_id), "kind": "FARE", "note": "Kiểm tra bậc giá trạm tuyến 95"},
    )
    assert r_ok.status_code == 201, r_ok.text
    ref_id = r_ok.json()["id"]

    r_dup = client.post(
        f"/api/v1/admin/complaints/{comp_id}/referrals",
        headers=care,
        json={"route_id": str(route_id), "kind": "STOP", "note": "Gửi trùng"},
    )
    assert r_dup.status_code == 409 and r_dup.json()["code"] == "REFERRAL_EXISTS"

    # 3. Phía Khai thác gọi GET /admin/ops-referrals: KHÔNG có mã khách, tên, SĐT, lượt, số tiền, mô tả khiếu nại
    r_list = client.get("/api/v1/admin/ops-referrals", headers=ops)
    assert r_list.status_code == 200, r_list.text
    raw_text = r_list.text
    for secret in (str(pax_uid), pax_name, pax_phone, pax_phone[-4:], comp_desc):
        assert secret not in raw_text, f"ops-referrals leaked {secret}"
    item = next(x for x in r_list.json()["items"] if x["id"] == ref_id)
    forbidden_keys = {"user_id", "user_name", "phone", "phone_masked", "scans", "scan_ids", "fare", "refund_amount", "description"}
    assert not (forbidden_keys & set(item.keys()))

    # CARE không xem được GET /admin/ops-referrals
    assert client.get("/api/v1/admin/ops-referrals", headers=care).status_code == 403

    # center-attention phía OPS có OPS_REFERRAL
    att_ops = client.get("/api/v1/admin/dashboard/center-attention", headers=ops).json()
    assert any(i["kind"] == "OPS_REFERRAL" and i["id"] == f"ops-ref:{ref_id}" for i in att_ops["ops"]["items"])

    # 4. Khai thác trả lời 1 lần; trả lời lần 2 -> 409
    r_ans = client.post(
        f"/api/v1/admin/ops-referrals/{ref_id}/answer",
        headers=ops,
        json={"answer": "Bậc giá tuyến 95 ngày đó đang là 7.000đ cho dưới 12 trạm."},
    )
    assert r_ans.status_code == 200 and r_ans.json()["status"] == "ANSWERED"
    assert client.post(
        f"/api/v1/admin/ops-referrals/{ref_id}/answer",
        headers=ops,
        json={"answer": "Trả lời lần 2"},
    ).status_code == 409

    # Phía CARE thấy câu trả lời ở center-attention và ở trang chi tiết khiếu nại
    att_care = client.get("/api/v1/admin/dashboard/center-attention", headers=care).json()
    assert any(i["kind"] == "OPS_REFERRAL_ANSWERED" and i["id"] == f"ops-ans:{ref_id}" for i in att_care["care"]["items"])
    comp_detail = client.get(f"/api/v1/admin/complaints/{comp_id}", headers=care).json()
    assert comp_detail["referrals"][0]["answer"] == "Bậc giá tuyến 95 ngày đó đang là 7.000đ cho dưới 12 trạm."
