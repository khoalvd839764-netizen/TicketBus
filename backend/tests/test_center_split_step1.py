"""Bước 1 tách Quản lý Trung tâm: bảng quyền A1, báo cáo mới, dashboard tách phạm vi, center-attention A2."""
from __future__ import annotations

import io
import uuid
import zipfile
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.core.database import get_app_engine
from app.core.security import create_access_token
from app.main import create_app
from tests.test_dot8_be09 import _mk_user
from tests.test_it_support_actions import _mk_session, _sql

client = TestClient(create_app())
VN = ZoneInfo("Asia/Ho_Chi_Minh")


def _today() -> date:
    return datetime.now(VN).date()


def _make_headers(roles: list[tuple[str, str | None]], company_id: uuid.UUID | None = None) -> tuple[uuid.UUID, dict[str, str]]:
    with get_app_engine().begin() as conn:
        first_role, first_scope = roles[0]
        uid = _mk_user(conn, company_id, first_role, first_scope)
    for role, scope in roles[1:]:
        _sql(
            "INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s) ON CONFLICT DO NOTHING",
            u=uid,
            r=role,
            s=scope,
        )
    sid = _mk_session(uid, "admin")
    return uid, {"Authorization": f"Bearer {create_access_token(session_id=sid, user_id=uid, client='admin')}"}


def _mk_company(name: str, status: str = "ACTIVE") -> uuid.UUID:
    cid = uuid.uuid4()
    code = f"03{cid.int % 10**8:08d}"
    _sql(
        """
        INSERT INTO transport_companies (
            id, name, business_code, address, legal_representative,
            license_no, license_issued_at, license_issuer, license_document_url, status
        )
        VALUES (:i, :n, :bc, 'TP.HCM', 'Đại diện', :ln, DATE '2025-01-01', 'Sở GTVT', 'doc.pdf', :st)
        """,
        i=cid,
        n=name,
        bc=code,
        ln=f"GP-{cid.hex[:8]}",
        st=status,
    )
    return cid


def _mk_route(company_id: uuid.UUID, ref: str, name: str) -> uuid.UUID:
    rid = uuid.uuid4()
    _sql(
        "INSERT INTO routes (id, network, ref, name, company_id) VALUES (:i, :net, :r, :n, :c)",
        i=rid,
        net=f"t-{rid.hex[:6]}",
        r=ref,
        n=name,
        c=company_id,
    )
    return rid


def _mk_discrepancy_shift(company_id: uuid.UUID, route_id: uuid.UUID, staff_name: str, staff_phone: str) -> uuid.UUID:
    crew_id = uuid.uuid4()
    dev_id = uuid.uuid4()
    assign_id = uuid.uuid4()
    shift_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO users (id, phone, username, full_name, company_id, status)
        VALUES (:u, :p, :un, :fn, :c, 'ACTIVE')
        """,
        u=crew_id,
        p=staff_phone,
        un=f"crew_{crew_id.hex[:8]}",
        fn=staff_name,
        c=company_id,
    )
    _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'CREW', NULL)", u=crew_id)
    _sql(
        """
        INSERT INTO devices (id, kind, name, status, company_id, public_key)
        VALUES (:d, 'POS', :dn, 'ACTIVE', :c, :pk)
        """,
        d=dev_id,
        dn=f"POS-{dev_id.hex[:4]}",
        c=company_id,
        pk=f"pk-{dev_id.hex}".encode(),
    )
    _sql(
        """
        INSERT INTO shift_assignments (
            id, user_id, route_id, company_id, vehicle_plate, work_date,
            role, duty, pos_holder, start_at, end_at, status
        )
        VALUES (
            :a, :u, :r, :c, :vp, :wd,
            'CREW', 'ATTENDANT', TRUE, now() - interval '2 hours', now() + interval '4 hours', 'DONE'
        )
        """,
        a=assign_id,
        u=crew_id,
        r=route_id,
        c=company_id,
        vp=f"51B-{shift_id.int % 90000 + 10000}",
        wd=_today(),
    )
    _sql(
        """
        INSERT INTO shifts (
            id, user_id, device_id, route_id, vehicle_plate, role, company_id, shift_assignment_id,
            opened_at, closed_at, cash_collected, cash_received, status, slip_code
        )
        VALUES (
            :s, :u, :d, :r, :vp, 'CREW', :c, :a,
            now() - interval '2 hours', now() - interval '1 hour', 70000, 60000, 'DISCREPANCY', :sc
        )
        """,
        s=shift_id,
        u=crew_id,
        d=dev_id,
        r=route_id,
        vp=f"51B-{shift_id.int % 90000 + 10000}",
        c=company_id,
        a=assign_id,
        sc=f"CA-{shift_id.hex[:6].upper()}",
    )
    return shift_id


def _xlsx_text(content: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(content)) as zf:
        parts = [zf.read(name).decode("utf-8", errors="ignore") for name in zf.namelist() if name.endswith(".xml")]
    return "\n".join(parts)


def test_a1_matrix_all_rows_four_actors_and_union_roles():
    """Mỗi dòng bảng A1 kiểm đủ 4 trường hợp: chỉ CENTER_OPS, chỉ CENTER_CARE, cả hai, ADMIN (+ xuất Excel)."""
    comp_id = _mk_company("A1 Test Co")
    route_id = _mk_route(comp_id, "91", "Tuyến 91 A1")
    shift_id = _mk_discrepancy_shift(comp_id, route_id, "Nhân viên Lệch", f"097{uuid.uuid4().int % 10**7:07d}")
    _, comp_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=comp_id)
    _, _peer_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=comp_id)

    _, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, both = _make_headers([("MANAGER", "CENTER_OPS"), ("MANAGER", "CENTER_CARE")])
    _, admin = _make_headers([("ADMIN", None)])
    _, admin_plus_ops = _make_headers([("ADMIN", None), ("MANAGER", "CENTER_OPS")])

    d = _today().isoformat()
    span_std = f"from={d}&to={d}&group_by=company"
    span_dt = f"from_date={d}&to_date={d}"

    # (method, path, body, expected_status_by_actor: ops, care, both, admin)
    cases: list[tuple[str, str, dict | None, int, int, int, int]] = [
        # Dòng 1: Doanh thu, đối soát, offline, đúng lịch, mất mạng, xác nhận xuống chỉ bằng điện thoại (+ Excel)
        ("GET", f"/api/v1/admin/reports/revenue?{span_std}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/revenue/export?{span_std}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/reconciliation?{span_std}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/reconciliation/export?{span_std}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/offline?{span_std}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/offline/export?{span_std}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/schedule-adherence?{span_dt}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/schedule-adherence/export?{span_dt}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/offline-sync?{span_dt}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/offline-sync/export?{span_dt}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/phone-only-exits?{span_dt}", None, 200, 403, 200, 200),
        # Dòng 2: Nợ và thất thu, thu hộ tại quầy (+ Excel)
        ("GET", f"/api/v1/admin/reports/debt?{span_std}", None, 403, 200, 200, 200),
        ("GET", f"/api/v1/admin/reports/debt/export?{span_std}", None, 403, 200, 200, 200),
        ("GET", f"/api/v1/admin/reports/counter-collections?{span_dt}", None, 403, 200, 200, 200),
        ("GET", f"/api/v1/admin/reports/counter-collections/export?{span_dt}", None, 403, 200, 200, 200),
        # Dòng 3: Khiếu nại và hoàn tiền (mới + Excel)
        ("GET", f"/api/v1/admin/reports/complaints?{span_dt}", None, 403, 200, 200, 200),
        ("GET", f"/api/v1/admin/reports/complaints/export?{span_dt}", None, 403, 200, 200, 200),
        # Dòng 4: Chất lượng phục vụ (mới + Excel)
        ("GET", f"/api/v1/admin/reports/service-quality?{span_dt}", None, 200, 403, 200, 200),
        ("GET", f"/api/v1/admin/reports/service-quality/export?{span_dt}", None, 200, 403, 200, 200),
        # Dòng 5: Ca lệch: xem
        ("GET", "/api/v1/admin/shifts?status=DISCREPANCY", None, 200, 403, 200, 403),
        ("GET", "/api/v1/admin/shifts/counts", None, 200, 403, 200, 403),
        # Dòng 6: Báo ca lệch (chỉ MANAGER:COMPANY)
        ("POST", f"/api/v1/admin/shifts/{shift_id}/notify-discrepancy", {"note": "Kiểm tra ca lệch"}, 403, 403, 403, 403),
        # Dòng 7: Ngưỡng phân ca: sửa (bỏ ADMIN)
        ("PUT", "/api/v1/admin/ops-settings", {"settings": {"MAX_WORK_HOURS_DAY": "10"}}, 200, 403, 200, 403),
    ]

    actors = [("ops", ops), ("care", care), ("both", both), ("admin", admin)]
    for method, path, body, exp_ops, exp_care, exp_both, exp_admin in cases:
        expected = {"ops": exp_ops, "care": exp_care, "both": exp_both, "admin": exp_admin}
        for name, hdr in actors:
            resp = client.request(method, path, headers=hdr, json=body)
            assert resp.status_code == expected[name], f"{name} {method} {path} -> {resp.status_code} ({resp.text})"
            if resp.status_code == 200 and "/export?" in path:
                assert resp.content.startswith(b"PK"), f"XLSX invalid for {name} {path}"

    # MANAGER:COMPANY vẫn gọi được notify-discrepancy và không xem được complaints/service-quality
    assert client.post(
        f"/api/v1/admin/shifts/{shift_id}/notify-discrepancy",
        headers=comp_mgr,
        json={"note": "Kiểm tra ca lệch"},
    ).status_code == 200
    assert client.get(f"/api/v1/admin/reports/complaints?{span_dt}", headers=comp_mgr).status_code == 403
    assert client.get(f"/api/v1/admin/reports/service-quality?{span_dt}", headers=comp_mgr).status_code == 403
    # API admin/feedback vẫn 403 với Khai thác
    assert client.get("/api/v1/admin/feedback", headers=ops).status_code == 403

    # Hợp quyền: người có ADMIN + CENTER_OPS không mất quyền ADMIN (vẫn xem được debt, complaints) và có thêm PUT ops-settings
    assert client.get(f"/api/v1/admin/reports/debt?{span_std}", headers=admin_plus_ops).status_code == 200
    assert client.get(f"/api/v1/admin/reports/complaints?{span_dt}", headers=admin_plus_ops).status_code == 200
    assert client.put(
        "/api/v1/admin/ops-settings",
        headers=admin_plus_ops,
        json={"settings": {"MAX_WORK_HOURS_DAY": "10"}},
    ).status_code == 200


def test_a1_dashboard_splits_fields_by_scope_and_unions_both():
    """GET /admin/dashboard tách số liệu theo phạm vi và giữ đủ khi hợp quyền."""
    _, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, both = _make_headers([("MANAGER", "CENTER_OPS"), ("MANAGER", "CENTER_CARE")])
    _, admin = _make_headers([("ADMIN", None)])

    d_ops = client.get("/api/v1/admin/dashboard", headers=ops).json()
    assert d_ops["debt"] is None
    assert d_ops["open_review_flags"] is None
    assert isinstance(d_ops["revenue"], int)
    assert isinstance(d_ops["discrepancy_shifts"], int)
    assert d_ops["compare"] is not None

    d_care = client.get("/api/v1/admin/dashboard", headers=care).json()
    assert d_care["revenue"] is None
    assert d_care["revenue_prev_week"] is None
    assert d_care["compare"] is None
    assert d_care["discrepancy_shifts"] is None
    assert all(row["revenue"] is None for row in d_care["breakdown"])
    assert d_care["debt"] is not None
    assert isinstance(d_care["open_review_flags"], int)

    for hdr in (both, admin):
        d_full = client.get("/api/v1/admin/dashboard", headers=hdr).json()
        assert isinstance(d_full["revenue"], int)
        assert isinstance(d_full["discrepancy_shifts"], int)
        assert d_full["compare"] is not None
        assert d_full["debt"] is not None
        assert isinstance(d_full["open_review_flags"], int)


def test_a1_service_quality_complaints_and_a2_center_attention_no_pii_leak():
    """Kiểm số liệu reports/complaints, reports/service-quality, center-attention và bảo đảm KHÔNG lộ tên, SĐT, nội dung."""
    comp_active = _mk_company("Chất Lượng Co", status="ACTIVE")
    comp_susp = _mk_company("Đơn Vị Tạm Ngừng A2", status="SUSPENDED")
    route_id = _mk_route(comp_active, "92", "Tuyến 92 Chất Lượng")

    sentinel_pax_name = f"KháchMật{uuid.uuid4().hex[:6]}"
    sentinel_pax_phone = f"096{uuid.uuid4().int % 10**7:07d}"
    sentinel_crew_name = f"TàiXếMật{uuid.uuid4().hex[:6]}"
    sentinel_crew_phone = f"095{uuid.uuid4().int % 10**7:07d}"
    sentinel_fb_text = f"NộiDungPhảnÁnhBíMật-{uuid.uuid4().hex[:8]}"
    sentinel_comp_text = f"NộiDungKhiếuNạiBíMật-{uuid.uuid4().hex[:8]}"
    sentinel_flag_conclusion = f"KếtLuậnNghiVấnBíMật-{uuid.uuid4().hex[:8]}"

    pax_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO users (id, phone, full_name, status, ekyc_status, ekyc_submitted_at)
        VALUES (:u, :p, :fn, 'ACTIVE', 'PENDING_REVIEW', now() - interval '2 hours')
        """,
        u=pax_id,
        p=sentinel_pax_phone,
        fn=sentinel_pax_name,
    )
    _sql("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, 'PASSENGER', NULL)", u=pax_id)

    # 1. Phản ánh dịch vụ
    _sql(
        """
        INSERT INTO service_feedback (id, user_id, company_id, route_id, kind, occurred_at, description, status)
        VALUES (:i, :u, :c, :r, 'ATTITUDE', now(), :d, 'OPEN')
        """,
        i=uuid.uuid4(),
        u=pax_id,
        c=comp_active,
        r=route_id,
        d=sentinel_fb_text,
    )

    # 2. Ca lệch + lượt nghi vấn đã kết luận vi phạm (CONFIRMED) và đang mở (OPEN)
    shift_id = _mk_discrepancy_shift(comp_active, route_id, sentinel_crew_name, sentinel_crew_phone)
    _sql(
        """
        INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status, conclusion, created_at)
        VALUES (:i, 'MANUAL_HIGH', 'SHIFT', :s, '{}', 'CONFIRMED', :c, now())
        """,
        i=uuid.uuid4(),
        s=shift_id,
        c=sentinel_flag_conclusion,
    )
    _sql(
        """
        INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status, created_at)
        VALUES (:i, 'QR_TWO_BUSES', 'USER', :u, '{}', 'OPEN', now())
        """,
        i=uuid.uuid4(),
        u=pax_id,
    )

    # 3. Khiếu nại quá hạn (OPEN) + khiếu nại đã chấp nhận hoàn 15.000đ
    _sql(
        """
        INSERT INTO complaints (id, user_id, channel, reason, description, status, due_at, created_at)
        VALUES (:i, :u, 'APP', 'WRONG_FARE', :d, 'OPEN', now() - interval '3 hours', now())
        """,
        i=uuid.uuid4(),
        u=pax_id,
        d=sentinel_comp_text,
    )
    _sql(
        """
        INSERT INTO complaints (id, user_id, channel, reason, description, status, refund_amount, created_at, closed_at)
        VALUES (:i, :u, 'APP', 'DOUBLE_CHARGE', :d, 'ACCEPTED', 15000, now(), now())
        """,
        i=uuid.uuid4(),
        u=pax_id,
        d=sentinel_comp_text,
    )

    # 4. Hồ sơ HSSV chờ duyệt
    _sql(
        """
        INSERT INTO card_applications (id, user_id, kind, school, school_year, document_url, status)
        VALUES (:i, :u, 'STUDENT', 'ĐH Bách Khoa', '2026-2027', 'doc.jpg', 'SUBMITTED')
        """,
        i=uuid.uuid4(),
        u=pax_id,
    )

    # 5. Hợp đồng sắp hết hạn trong 25 ngày
    _sql(
        """
        INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on)
        VALUES (:i, :c, :cn, 'TENDER', 'QD-92', :s, :e)
        """,
        i=uuid.uuid4(),
        c=comp_active,
        cn=f"HD-{uuid.uuid4().hex[:6]}",
        s=_today() - timedelta(days=30),
        e=_today() + timedelta(days=25),
    )

    # 6. Yêu cầu thay đổi bị Admin từ chối
    ops_uid, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    admin_uid, admin = _make_headers([("ADMIN", None)])
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, both = _make_headers([("MANAGER", "CENTER_OPS"), ("MANAGER", "CENTER_CARE")])
    _, comp_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=comp_active)
    _, it_hdr = _make_headers([("IT", None)], company_id=comp_active)

    _sql(
        """
        INSERT INTO change_requests (
            id, kind, target_key, after, reason, created_by, reviewed_by, status, reject_reason, reviewed_at
        )
        VALUES (
            :i, 'FARE', :tk, CAST('{}' AS jsonb), 'Đổi giá', :cb, :rb, 'REJECTED', 'Thiếu số quyết định', now()
        )
        """,
        i=uuid.uuid4(),
        tk=f"fare_group:{uuid.uuid4()}",
        cb=ops_uid,
        rb=admin_uid,
    )

    # 7. SOS đang mở
    _sql(
        """
        INSERT INTO incidents (
            id, company_id, shift_id, user_id, device_id, route_id, vehicle_plate, kind, pressed_at, received_at, status
        )
        SELECT :i, s.company_id, s.id, s.user_id, s.device_id, s.route_id, s.vehicle_plate, 'BREAKDOWN', now(), now(), 'NEW'
        FROM shifts s WHERE s.id = :sh
        """,
        i=uuid.uuid4(),
        sh=shift_id,
    )

    sentinels = [
        sentinel_pax_name,
        sentinel_pax_phone,
        sentinel_pax_phone[-4:],
        sentinel_crew_name,
        sentinel_crew_phone,
        sentinel_fb_text,
        sentinel_comp_text,
        sentinel_flag_conclusion,
    ]

    d = _today().isoformat()
    # Kiểm reports/service-quality (JSON + Excel)
    sq_resp = client.get(
        f"/api/v1/admin/reports/service-quality?from_date={d}&to_date={d}&company_id={comp_active}",
        headers=ops,
    )
    assert sq_resp.status_code == 200, sq_resp.text
    sq = sq_resp.json()
    assert sq["totals"]["total_feedback"] == 1
    assert sq["totals"]["open_feedback"] == 1
    assert sq["totals"]["by_kind"]["ATTITUDE"] == 1
    assert sq["totals"]["confirmed_violations"] == 1
    assert len(sq["by_company"]) == 1 and len(sq["by_route"]) == 1
    for secret in sentinels:
        assert secret not in sq_resp.text, f"service-quality JSON leaked {secret}"

    sq_xlsx = client.get(
        f"/api/v1/admin/reports/service-quality/export?from_date={d}&to_date={d}&company_id={comp_active}",
        headers=ops,
    )
    assert sq_xlsx.status_code == 200 and sq_xlsx.content.startswith(b"PK")
    sq_xml = _xlsx_text(sq_xlsx.content)
    for secret in sentinels:
        assert secret not in sq_xml, f"service-quality XLSX leaked {secret}"

    # Kiểm reports/complaints (JSON + Excel)
    comp_resp = client.get(f"/api/v1/admin/reports/complaints?from_date={d}&to_date={d}", headers=care)
    assert comp_resp.status_code == 200, comp_resp.text
    cr_data = comp_resp.json()
    assert cr_data["totals"]["total"] >= 2
    assert cr_data["totals"]["accepted"] >= 1
    assert cr_data["totals"]["overdue"] >= 1
    assert cr_data["totals"]["refunded_amount"] >= 15000
    for secret in sentinels:
        assert secret not in comp_resp.text, f"complaints report leaked {secret}"

    comp_xlsx = client.get(f"/api/v1/admin/reports/complaints/export?from_date={d}&to_date={d}", headers=care)
    assert comp_xlsx.status_code == 200 and comp_xlsx.content.startswith(b"PK")
    for secret in sentinels:
        assert secret not in _xlsx_text(comp_xlsx.content)

    # Kiểm A2: GET /api/v1/admin/dashboard/center-attention
    assert client.get("/api/v1/admin/dashboard/center-attention", headers=admin).status_code == 403
    assert client.get("/api/v1/admin/dashboard/center-attention", headers=comp_mgr).status_code == 403
    assert client.get("/api/v1/admin/dashboard/center-attention", headers=it_hdr).status_code == 403

    att_ops_resp = client.get("/api/v1/admin/dashboard/center-attention", headers=ops)
    assert att_ops_resp.status_code == 200, att_ops_resp.text
    att_ops = att_ops_resp.json()
    assert att_ops["ops"] is not None and att_ops["care"] is None
    ops_kinds = {i["kind"] for i in att_ops["ops"]["items"]}
    assert {"SOS", "COMPANY_SUSPENDED", "CONTRACT_EXPIRING", "CHANGE_REQUEST_REJECTED", "DISCREPANCY_SHIFT"} <= ops_kinds
    assert att_ops["ops"]["counts"]["companies"] >= 2
    assert att_ops["ops"]["counts"]["discrepancy_shifts"] >= 1
    assert any(i["id"] == f"comp-susp:{comp_susp}" for i in att_ops["ops"]["items"])

    att_care_resp = client.get("/api/v1/admin/dashboard/center-attention", headers=care)
    assert att_care_resp.status_code == 200, att_care_resp.text
    att_care = att_care_resp.json()
    assert att_care["ops"] is None and att_care["care"] is not None
    care_kinds = {i["kind"] for i in att_care["care"]["items"]}
    assert {"SOS", "COMPLAINT_OVERDUE", "PENDING_CONCESSION", "PENDING_EKYC", "OPEN_REVIEW_FLAG"} <= care_kinds
    assert att_care["care"]["counts"]["concessions"] >= 1
    assert att_care["care"]["counts"]["ekyc"] >= 1
    assert att_care["care"]["counts"]["review_flags"] >= 1

    att_both_resp = client.get("/api/v1/admin/dashboard/center-attention", headers=both)
    assert att_both_resp.status_code == 200, att_both_resp.text
    att_both = att_both_resp.json()
    assert att_both["ops"] is not None and att_both["care"] is not None

    for resp in (att_ops_resp, att_care_resp, att_both_resp):
        for secret in sentinels:
            assert secret not in resp.text, f"center-attention leaked {secret}"


def test_service_quality_counts_only_company_violations_and_rows_match_total():
    """Gian lận của khách không tính cho đơn vị; máy không gắn tuyến vẫn có dòng riêng để cộng khớp tổng."""
    comp = _mk_company(f"Đơn vị {uuid.uuid4().hex[:6]}")
    route_id = _sql("SELECT id FROM routes ORDER BY ref LIMIT 1")[0][0]
    shift_id = _mk_discrepancy_shift(comp, route_id, "Người Ca", f"09{uuid.uuid4().int % 10**8:08d}")
    dev_id = _sql("SELECT device_id FROM shifts WHERE id = :s", s=shift_id)[0][0]
    pax_id, _ = _make_headers([("PASSENGER", None)])
    for kind, target_type, target in (
        ("MANUAL_HIGH", "SHIFT", shift_id),
        ("CHAIN_GAP", "DEVICE", dev_id),
        ("QR_TWO_BUSES", "USER", pax_id),
    ):
        _sql(
            "INSERT INTO review_flags (id, kind, target_type, target_id, evidence, status, conclusion) "
            "VALUES (:i, :k, :tt, :t, '{}', 'CONFIRMED', 'x')",
            i=uuid.uuid4(), k=kind, tt=target_type, t=target,
        )
    _, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    d = _today().isoformat()
    body = client.get(
        f"/api/v1/admin/reports/service-quality?from_date={d}&to_date={d}&company_id={comp}", headers=ops
    ).json()
    assert body["totals"]["confirmed_violations"] == 2
    assert sum(r["confirmed_violations"] for r in body["by_route"]) == 2
    assert any(r["route_id"] == "" and r["confirmed_violations"] == 1 for r in body["by_route"])


def test_attention_stops_reminding_when_handled_and_puts_urgent_first():
    """Hợp đồng đã nối tiếp, yêu cầu đã soạn lại hoặc quá 14 ngày thì thôi nhắc; việc gấp đứng trước."""
    ops_uid, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    admin_uid, _ = _make_headers([("ADMIN", None)])
    comp = _mk_company(f"Đơn vị {uuid.uuid4().hex[:6]}")
    route_id = uuid.uuid4()
    _sql("INSERT INTO routes (id, network, ref, name) VALUES (:i, 'TEST', :r, 'Tuyến thử')", i=route_id, r=route_id.hex[:6])
    ends = _today() + timedelta(days=20)

    def contract(starts: date, until: date) -> uuid.UUID:
        cid = uuid.uuid4()
        _sql(
            "INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on) "
            "VALUES (:i, :c, :n, 'TENDER', 'QD', :s, :e)",
            i=cid, c=comp, n=f"HD-{cid.hex[:8]}", s=starts, e=until,
        )
        _sql(
            "INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) VALUES (:i, :r, :s, :e)",
            i=cid, r=route_id, s=starts, e=until,
        )
        return cid

    def rejected(days_ago: int, key: str) -> uuid.UUID:
        rid = uuid.uuid4()
        _sql(
            "INSERT INTO change_requests (id, kind, target_key, after, reason, created_by, reviewed_by, status, "
            "reject_reason, created_at, reviewed_at) VALUES (:i, 'FARE', :k, '{}', 'x', :c, :a, 'REJECTED', 'x', "
            "now() - make_interval(days => :d), now() - make_interval(days => :d))",
            i=rid, k=key, c=ops_uid, a=admin_uid, d=days_ago,
        )
        return rid

    def items() -> list[dict]:
        return client.get("/api/v1/admin/dashboard/center-attention", headers=ops).json()["ops"]["items"]

    old = contract(_today() - timedelta(days=100), ends)
    key = f"fare_group:{uuid.uuid4()}"
    fresh, stale = rejected(2, key), rejected(20, f"fare_group:{uuid.uuid4()}")
    ids = {i["id"] for i in items()}
    assert f"contract-exp:{old}" in ids and f"cr-rejected:{fresh}" in ids
    assert f"cr-rejected:{stale}" not in ids

    contract(ends + timedelta(days=1), ends + timedelta(days=400))
    _sql(
        "INSERT INTO change_requests (id, kind, target_key, after, reason, created_by, status) "
        "VALUES (:i, 'FARE', :k, '{}', 'soạn lại', :c, 'DRAFT')",
        i=uuid.uuid4(), k=key, c=ops_uid,
    )
    now_items = items()
    ids = {i["id"] for i in now_items}
    assert f"contract-exp:{old}" not in ids and f"cr-rejected:{fresh}" not in ids
    urgent = [i["urgent"] for i in now_items]
    assert urgent == sorted(urgent, reverse=True)
