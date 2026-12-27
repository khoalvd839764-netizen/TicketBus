"""Tổng quan Admin và báo cáo chạy trên database thật: thu qua ví cùng giờ, tuyến nhiều lượt, xuất Excel."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.core.database import get_report_engine
from app.core.security import DataScope, RoleGrant
from app.modules.reporting.infrastructure.repository import ScopedReportRepository
from test_be03_fixes import Pos, ack, client, pax, q
from test_be05_fixes import ADMIN, VN, cash, day, get, login, manager, receive


def _route_row(p: Pos) -> dict | None:
    route_id = str(q("SELECT route_id FROM shifts WHERE id = :s", s=p.shift)[0][0])
    scope = DataScope(
        user_id=uuid.uuid4(), session_id=uuid.uuid4(), client="admin",
        roles=(RoleGrant("ADMIN", None),), company_id=None, global_access=True,
    )
    with Session(get_report_engine()) as db:
        rows = ScopedReportRepository(db, scope, "Asia/Ho_Chi_Minh").query_top_routes(today=day(), limit=10_000)
    return next((r for r in rows if r["route_id"] == route_id), None)


def test_compare_counts_wallet_only_and_cuts_at_the_same_time():
    admin = login("ADMIN")[0]
    p = Pos()
    h = manager(p)
    uid, _ = pax(50000)
    ack(p.qr(uid))
    before = get("dashboard", h)
    assert before["compare"]["wallet_today"] == before["revenue"] > 0
    assert before["compare"]["wallet_prev_week"] == 0
    assert before["top_routes"] is None

    # Vé lẻ đã nhận tiền vào doanh thu nhưng không vào phần so sánh qua ví
    cash(p, 2)
    assert p.close().status_code == 200
    assert receive(p, 14000, h).status_code == 200
    after = get("dashboard", h)
    assert after["revenue"] == before["revenue"] + 14000
    assert after["compare"] == before["compare"]

    # Cắt trước lúc lên xe thì chưa có tiền của lượt đó
    scope = DataScope(
        user_id=uuid.uuid4(), session_id=uuid.uuid4(), client="admin",
        roles=(RoleGrant("MANAGER", "COMPANY"),), company_id=p.comp, global_access=False,
    )
    with Session(get_report_engine()) as db:
        repo = ScopedReportRepository(db, scope, "Asia/Ho_Chi_Minh")
        now = datetime.now(VN)
        assert repo.query_wallet_revenue_until(target_date=day(), cutoff_at=now - timedelta(hours=3)) == 0
        assert repo.query_wallet_revenue_until(target_date=day(), cutoff_at=now) == before["compare"]["wallet_today"]

    assert len(get("dashboard", admin)["top_routes"]) <= 5


def test_top_routes_hide_cash_until_money_is_received():
    p = Pos()
    uid, _ = pax(50000)
    ack(p.qr(uid))
    first = _route_row(p)
    assert first and first["rides"] == 1
    assert set(first) == {"route_id", "ref", "name", "rides", "revenue", "crowding"}
    assert first["crowding"] in {"LOW", "MEDIUM", "HIGH", "UNKNOWN"}

    cash(p, 3)
    during = _route_row(p)
    assert (during["rides"], during["revenue"]) == (first["rides"], first["revenue"])

    assert p.close().status_code == 200
    assert receive(p, 21000).status_code == 200
    done = _route_row(p)
    assert (done["rides"], done["revenue"]) == (first["rides"] + 3, first["revenue"] + 21000)


def test_exports_run_on_real_queries():
    p = Pos()
    uid, _ = pax(50000)
    ack(p.qr(uid))
    h = manager(p)
    for kind in ("offline-sync", "schedule-adherence", "counter-collections"):
        r = client.get(f"{ADMIN}reports/{kind}/export?from_date={day()}&to_date={day()}", headers=h)
        assert r.status_code == 200, (kind, r.text)
        assert r.content.startswith(b"PK")
