"""Kiểm thử C1 (Hồ sơ đơn vị, ảnh giấy phép thật, bỏ giá trị giả) và C2 (Vòng đời đơn vị, chấm dứt nêu đủ điều kiện)."""
from __future__ import annotations

import base64
import uuid
from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.main import create_app
from tests.test_center_split_step1 import _make_headers, _mk_company, _mk_discrepancy_shift, _mk_route
from tests.test_it_support_actions import _sql

client = TestClient(create_app())

_VALID_PNG_B64 = base64.b64encode(
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
).decode("ascii")


def test_c1_license_upload_magic_bytes_auth_ownership_and_no_fake_defaults():
    _, ops1 = _make_headers([("MANAGER", "CENTER_OPS")])
    _, ops2 = _make_headers([("MANAGER", "CENTER_OPS")])
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, admin = _make_headers([("ADMIN", None)])
    comp_existing = _mk_company("C1 Existing")
    route_id = _mk_route(comp_existing, "93", "Tuyến 93 C1")
    _, comp_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=comp_existing)

    # 1. CARE và ADMIN không được tải lên giấy phép
    assert client.post("/api/v1/admin/company-documents", headers=care, json={"document_base64": _VALID_PNG_B64}).status_code == 403
    assert client.post("/api/v1/admin/company-documents", headers=admin, json={"document_base64": _VALID_PNG_B64}).status_code == 403

    # 2. Tệp giả (text đổi đuôi) bị từ chối theo nội dung file
    fake_b64 = base64.b64encode(b"not an image at all").decode("ascii")
    r_bad = client.post("/api/v1/admin/company-documents", headers=ops1, json={"document_base64": fake_b64})
    assert r_bad.status_code == 422

    # 3. Tải PNG thật thành công; OPS và ADMIN tải lại được; CARE và COMPANY bị 403
    r_up = client.post("/api/v1/admin/company-documents", headers=ops1, json={"document_base64": _VALID_PNG_B64})
    assert r_up.status_code == 201, r_up.text
    doc_key = r_up.json()["document_key"]
    assert doc_key.startswith("company_licenses/")

    assert client.get(f"/api/v1/admin/company-documents/{doc_key}", headers=ops1).status_code == 200
    assert client.get(f"/api/v1/admin/company-documents/{doc_key}", headers=admin).status_code == 200
    assert client.get(f"/api/v1/admin/company-documents/{doc_key}", headers=care).status_code == 403
    assert client.get(f"/api/v1/admin/company-documents/{doc_key}", headers=comp_mgr).status_code == 403

    today = date.today()
    bc = f"039{uuid.uuid4().hex[:7]}"
    base_after = {
        "name": "Đơn Vị C1 Thật",
        "business_code": bc,
        "address": "456 Nguyễn Huệ, Q1",
        "legal_representative": "Trần Văn C1",
        "license_no": f"GP-C1-{bc[-5:]}",
        "license_issued_at": "2025-05-01",
        "license_issuer": "Sở GTVT TP.HCM",
        "has_bus_type": True,
        "contract": {
            "contract_no": f"HD-C1-{bc[-5:]}",
            "award_type": "ORDER",
            "decision_no": "QĐ-C1/2026",
            "starts_on": today.isoformat(),
            "ends_on": (today + timedelta(days=365)).isoformat(),
            "route_ids": [str(route_id)],
        },
    }

    # 4. Thiếu giấy phép hoặc đường dẫn tùy ý hoặc khóa của người khác -> đều bị 422
    for bad_key in (None, "uploaded-license.pdf", "/etc/passwd", "company_licenses/nonexistent.png"):
        r = client.post(
            "/api/v1/admin/change-requests",
            headers=ops1,
            json={
                "kind": "COMPANY",
                "target_key": f"company:new:{bc}",
                "after": {**base_after, "license_document_url": bad_key},
                "reason": "Thử đường dẫn giả",
                "submit": True,
            },
        )
        assert r.status_code == 422, (bad_key, r.text)

    # ops2 dùng doc_key của ops1 -> bị từ chối 422
    r_other = client.post(
        "/api/v1/admin/change-requests",
        headers=ops2,
        json={
            "kind": "COMPANY",
            "target_key": f"company:new:{bc}",
            "after": {**base_after, "license_document_url": doc_key},
            "reason": "Thử dùng khóa của người khác",
            "submit": True,
        },
    )
    assert r_other.status_code == 422, r_other.text

    # Thiếu số quyết định hợp đồng -> bị 422 (không tự điền QD-HD)
    no_dno = {**base_after, "license_document_url": doc_key, "contract": {**base_after["contract"], "decision_no": ""}}
    r_nodno = client.post(
        "/api/v1/admin/change-requests",
        headers=ops1,
        json={"kind": "COMPANY", "target_key": f"company:new:{bc}", "after": no_dno, "reason": "Thiếu QĐ", "submit": True},
    )
    assert r_nodno.status_code == 422

    # 5. Đủ giấy phép thật của ops1 -> tạo + Admin duyệt thành công + tải ảnh từ company detail
    r_ok = client.post(
        "/api/v1/admin/change-requests",
        headers=ops1,
        json={
            "kind": "COMPANY",
            "target_key": f"company:new:{bc}",
            "after": {**base_after, "license_document_url": doc_key},
            "reason": "Lập hồ sơ C1 hợp lệ",
            "decision_no": "QĐ-C1/2026",
            "submit": True,
        },
    )
    assert r_ok.status_code == 201, r_ok.text
    cr_id = r_ok.json()["id"]
    assert client.post(f"/api/v1/admin/change-requests/{cr_id}/approve", headers=admin).status_code == 200

    new_cid = _sql("SELECT id FROM transport_companies WHERE business_code = :bc", bc=bc)[0][0]
    detail = client.get(f"/api/v1/admin/companies/{new_cid}", headers=ops1).json()
    assert detail["has_license_document"] is True
    assert client.get(f"/api/v1/admin/companies/{new_cid}/license-document", headers=ops1).status_code == 200
    # Đơn vị cũ dùng "doc.pdf" giả -> has_license_document = False và 404 khi tải
    old_detail = client.get(f"/api/v1/admin/companies/{comp_existing}", headers=ops1).json()
    assert old_detail["has_license_document"] is False
    assert client.get(f"/api/v1/admin/companies/{comp_existing}/license-document", headers=ops1).status_code == 404


def test_c2_lifecycle_contract_reopen_terminate_and_all_blockers_reported_at_once():
    _, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    _, admin = _make_headers([("ADMIN", None)])
    comp = _mk_company("Đơn Vị C2", status="ACTIVE")
    route = _mk_route(comp, "94", "Tuyến 94 C2")
    today = date.today()

    # 1. Hợp đồng mới bắt buộc số HĐ, số QĐ, ít nhất 1 tuyến; gửi -> Admin duyệt thành công
    r_bad_ct = client.post(
        "/api/v1/admin/change-requests",
        headers=ops,
        json={
            "kind": "COMPANY",
            "target_key": f"company:{comp}:contract",
            "company_id": str(comp),
            "after": {
                "contract_no": "HD-C2-BAD",
                "award_type": "TENDER",
                "decision_no": "",
                "starts_on": today.isoformat(),
                "ends_on": (today + timedelta(days=30)).isoformat(),
                "route_ids": [str(route)],
            },
            "reason": "Thiếu QĐ",
            "submit": True,
        },
    )
    assert r_bad_ct.status_code == 422

    r_ct = client.post(
        "/api/v1/admin/change-requests",
        headers=ops,
        json={
            "kind": "COMPANY",
            "target_key": f"company:{comp}:contract",
            "company_id": str(comp),
            "after": {
                "contract_no": f"HD-C2-{uuid.uuid4().hex[:6]}",
                "award_type": "TENDER",
                "decision_no": "QĐ-C2-2026",
                "starts_on": today.isoformat(),
                "ends_on": (today + timedelta(days=60)).isoformat(),
                "route_ids": [str(route)],
            },
            "reason": "Gia hạn hợp đồng",
            "decision_no": "QĐ-C2-2026",
            "submit": True,
        },
    )
    assert r_ct.status_code == 201, r_ct.text
    assert client.post(f"/api/v1/admin/change-requests/{r_ct.json()['id']}/approve", headers=admin).status_code == 200

    # 2. Tạm ngừng -> Mở lại qua Admin duyệt
    assert client.post(f"/api/v1/admin/companies/{comp}/suspend", headers=ops, json={"reason": "Kiểm tra an toàn"}).status_code == 200
    assert client.get(f"/api/v1/admin/companies/{comp}", headers=ops).json()["status"] == "SUSPENDED"

    r_reopen = client.post(
        "/api/v1/admin/change-requests",
        headers=ops,
        json={
            "kind": "COMPANY",
            "target_key": f"company:{comp}:reopen",
            "company_id": str(comp),
            "after": {"reason": "Đã khắc phục"},
            "reason": "Mở lại đơn vị",
            "submit": True,
        },
    )
    assert r_reopen.status_code == 201, r_reopen.text
    assert client.post(f"/api/v1/admin/change-requests/{r_reopen.json()['id']}/approve", headers=admin).status_code == 200
    assert client.get(f"/api/v1/admin/companies/{comp}", headers=ops).json()["status"] in ("PENDING", "ACTIVE")

    # 3. Chấm dứt khi còn cả tuyến đang chạy VÀ ca chưa đối soát -> nêu ĐỦ cả hai điều kiện trong 1 lần
    shift_id = _mk_discrepancy_shift(comp, route, "NV C2", f"093{uuid.uuid4().int % 10**7:07d}")
    r_term_blocked = client.post(
        "/api/v1/admin/change-requests",
        headers=ops,
        json={
            "kind": "COMPANY",
            "target_key": f"company:{comp}:terminate",
            "company_id": str(comp),
            "after": {"reason": "Ngừng hợp tác"},
            "reason": "Chấm dứt đơn vị",
            "submit": True,
        },
    )
    assert r_term_blocked.status_code == 409
    detail_msg = r_term_blocked.json()["detail"]
    assert "tuyến" in detail_msg and "ca" in detail_msg, detail_msg

    # Gỡ hết điều kiện vướng -> chấm dứt đi hết luồng Admin duyệt -> TERMINATED
    _sql(
        "UPDATE contract_routes SET valid_from = :d1, valid_to = :d1 WHERE contract_id IN (SELECT id FROM company_contracts WHERE company_id = :c)",
        d1=today - timedelta(days=1),
        c=comp,
    )
    _sql("UPDATE shifts SET status = 'RECONCILED' WHERE id = :s", s=shift_id)
    r_term = client.post(
        "/api/v1/admin/change-requests",
        headers=ops,
        json={
            "kind": "COMPANY",
            "target_key": f"company:{comp}:terminate",
            "company_id": str(comp),
            "after": {"reason": "Kết thúc hợp đồng"},
            "reason": "Chấm dứt đơn vị C2",
            "submit": True,
        },
    )
    assert r_term.status_code == 201, r_term.text
    assert client.post(f"/api/v1/admin/change-requests/{r_term.json()['id']}/approve", headers=admin).status_code == 200
    assert client.get(f"/api/v1/admin/companies/{comp}", headers=ops).json()["status"] == "TERMINATED"
