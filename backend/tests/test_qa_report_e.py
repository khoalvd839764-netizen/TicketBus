"""Kiểm thử nhóm [E]: scheduler lock riêng, BUG-020, BUG-022, BUG-038, BUG-039."""
from __future__ import annotations

import uuid
from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.core.scheduler import AdvisoryLockScheduler
from app.main import create_app
from tests.test_center_split_step1 import _make_headers, _mk_company, _mk_route
from tests.test_it_support_actions import _sql

client = TestClient(create_app())


def test_scheduler_lock_key_is_stable_and_per_job():
    s = AdvisoryLockScheduler(lock_id=8801001)
    k1 = s.lock_key("auto_close_shifts")
    k2 = s.lock_key("send_change_notices")
    assert isinstance(k1, int) and isinstance(k2, int)
    assert -(2**63) <= k1 <= 2**63 - 1
    assert -(2**63) <= k2 <= 2**63 - 1
    assert k1 != k2
    assert k1 == s.lock_key("auto_close_shifts")


def test_bug020_change_request_history_filter_and_pagination():
    ops_uid, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    for i in range(3):
        _sql(
            """
            INSERT INTO change_requests (id, kind, target_key, after, reason, created_by, status)
            VALUES (:id, :k, :tk, '{}'::jsonb, :r, :u, 'DRAFT')
            """,
            id=uuid.uuid4(),
            k="POLICY" if i < 2 else "ROUTE",
            tk=f"test-e20-{uuid.uuid4().hex[:6]}",
            r=f"Test BUG-020 #{i}",
            u=ops_uid,
        )

    r_page1 = client.get("/api/v1/admin/change-requests", headers=ops, params={"kind": "POLICY", "limit": 1})
    assert r_page1.status_code == 200, r_page1.text
    body1 = r_page1.json()
    assert len(body1["items"]) == 1
    assert body1["items"][0]["kind"] == "POLICY"
    assert body1["next_cursor"] is not None

    r_page2 = client.get(
        "/api/v1/admin/change-requests",
        headers=ops,
        params={"kind": "POLICY", "limit": 1, "cursor": body1["next_cursor"]},
    )
    assert r_page2.status_code == 200, r_page2.text
    assert r_page2.json()["items"][0]["id"] != body1["items"][0]["id"]


def test_bug022_complaints_rates_and_debt_aging_aggregates():
    _, care = _make_headers([("MANAGER", "CENTER_CARE")])
    _, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    today = date.today().isoformat()
    d_from = (date.today() - timedelta(days=30)).isoformat()

    r_comp = client.get(
        "/api/v1/admin/reports/complaints",
        headers=care,
        params={"from_date": d_from, "to_date": today},
    )
    assert r_comp.status_code == 200, r_comp.text
    totals = r_comp.json()["totals"]
    assert "total_rides" in totals
    assert "complaint_rate" in totals
    assert "acceptance_rate" in totals
    assert "avg_refund_amount" in totals

    r_debt = client.get(
        "/api/v1/admin/reports/debt",
        headers=care,
        params={"from": d_from, "to": today, "group_by": "company"},
    )
    assert r_debt.status_code == 200, r_debt.text
    aging = r_debt.json()["aging"]
    assert [b["bucket"] for b in aging] == ["0_7", "8_30", "31_90", "OVER_90"]

    assert (
        client.get(
            "/api/v1/admin/reports/debt",
            headers=ops,
            params={"from": d_from, "to": today, "group_by": "company"},
        ).status_code
        == 403
    )


def test_bug038_fare_group_and_route_versions():
    _, admin = _make_headers([("ADMIN", None)])
    _, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    comp_id = _mk_company("Đơn Vị E38")
    _, company_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=comp_id)
    route_id = _mk_route(comp_id, f"E38-{uuid.uuid4().hex[:4].upper()}", "Tuyến E38")

    fg_id = uuid.uuid4()
    _sql("INSERT INTO fare_groups (id, name) VALUES (:id, :n)", id=fg_id, n=f"Nhóm giá E38-{fg_id.hex[:6]}")
    _sql(
        "INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to) VALUES (:id, :fg, 6000, '2024-01-01', '2024-12-31')",
        id=uuid.uuid4(),
        fg=fg_id,
    )
    _sql(
        "INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to) VALUES (:id, :fg, 7000, '2025-01-01', NULL)",
        id=uuid.uuid4(),
        fg=fg_id,
    )
    _sql(
        "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from, valid_to, name) VALUES (:id, :r, :fg, 'FLAT', '2025-01-01', NULL, 'Tuyến E38')",
        id=uuid.uuid4(),
        r=route_id,
        fg=fg_id,
    )

    r_fg = client.get(f"/api/v1/admin/fare-groups/{fg_id}/versions", headers=ops)
    assert r_fg.status_code == 200, r_fg.text
    items = r_fg.json()["items"]
    assert len(items) == 2
    assert [i["status"] for i in items] == ["ACTIVE", "EXPIRED"]

    r_rt = client.get(f"/api/v1/admin/routes/{route_id}/versions", headers=admin)
    assert r_rt.status_code == 200, r_rt.text
    assert len(r_rt.json()["items"]) == 1
    assert r_rt.json()["items"][0]["fare_group_name"] is not None

    assert client.get(f"/api/v1/admin/fare-groups/{fg_id}/versions", headers=company_mgr).status_code == 403
    assert client.get(f"/api/v1/admin/routes/{route_id}/versions", headers=company_mgr).status_code == 403


def test_bug039_change_notices_list_and_rbac():
    ops_uid, ops = _make_headers([("MANAGER", "CENTER_OPS")])
    adm_uid, admin = _make_headers([("ADMIN", None)])
    comp_id = _mk_company("Đơn Vị E39")
    _, company_mgr = _make_headers([("MANAGER", "COMPANY")], company_id=comp_id)

    cr_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO change_requests (id, kind, target_key, after, reason, created_by, reviewed_by, status, reviewed_at)
        VALUES (:id, 'POLICY', :tk, '{}'::jsonb, 'Thông báo thay đổi thử E39', :u1, :u2, 'APPROVED', now())
        """,
        id=cr_id,
        tk=f"policy:E39_{uuid.uuid4().hex[:6]}",
        u1=ops_uid,
        u2=adm_uid,
    )

    r_ops = client.get("/api/v1/admin/change-notices", headers=ops, params={"kind": "POLICY"})
    assert r_ops.status_code == 200, r_ops.text
    found = next(i for i in r_ops.json()["items"] if i["change_request_id"] == str(cr_id))
    assert found["reason"] == "Thông báo thay đổi thử E39"
    assert found["notification_count"] == 0

    assert client.get("/api/v1/admin/change-notices", headers=admin).status_code == 200
    assert client.get("/api/v1/admin/change-notices", headers=company_mgr).status_code == 403
