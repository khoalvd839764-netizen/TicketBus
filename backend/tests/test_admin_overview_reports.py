"""Kiểm thử tổng quan Admin (compare, top_routes), độ đông 75%/50 ghế, và báo cáo R1/R2/R4."""
from __future__ import annotations

import ast
import pathlib
import uuid
from datetime import date, datetime, time, timezone
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.core.database import get_db, get_report_db
from app.core.security import DataScope, RoleGrant, resolve_current_scope
from app.core.xlsx import XLSX_MEDIA_TYPE
from app.main import create_app
from app.modules.pos_ops.application.counter_service import CounterService
from app.modules.reporting.application.service import ReportingService
from app.modules.reporting.infrastructure.repository import ScopedReportRepository
from app.modules.route_crowding.application.service import RouteService

VN = ZoneInfo("Asia/Ho_Chi_Minh")


class _Result:
    def __init__(self, *, rows: list[dict[str, Any]] | None = None, scalar: Any = None) -> None:
        self._rows = rows or []
        self._scalar = scalar

    def mappings(self) -> "_Result":
        return self

    def all(self) -> list[dict[str, Any]]:
        return self._rows

    def first(self) -> dict[str, Any] | None:
        return self._rows[0] if self._rows else None

    def scalar_one(self) -> Any:
        return self._scalar

    def scalar_one_or_none(self) -> Any:
        return self._scalar


class _FakeDb:
    def __init__(self, handler) -> None:
        self._handler = handler
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def execute(self, stmt, params: dict[str, Any] | None = None) -> _Result:
        sql = str(stmt)
        p = dict(params or {})
        self.calls.append((sql, p))
        return self._handler(sql, p)


def _scope(*role_keys: str, company_id: uuid.UUID | None = None, global_access: bool = False) -> DataScope:
    grants = tuple(
        RoleGrant(role=k.split(":")[0], scope=k.split(":")[1] if ":" in k else None)
        for k in role_keys
    )
    return DataScope(
        user_id=uuid.uuid4(),
        session_id=uuid.uuid4(),
        client="admin",
        company_id=company_id,
        roles=grants,
        global_access=global_access,
    )


def test_reporting_module_does_not_import_route_crowding() -> None:
    root = pathlib.Path(__file__).resolve().parents[1] / "app" / "modules" / "reporting"
    for py_file in root.rglob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert "route_crowding" not in alias.name, f"{py_file} imports {alias.name}"
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert "route_crowding" not in node.module, f"{py_file} imports from {node.module}"


def test_route_crowding_exact_75_is_medium_76_is_high_and_default_seats_50() -> None:
    route_id = uuid.uuid4()
    now_utc = datetime.now(timezone.utc)

    def _run(boarded: int, policies: dict[str, str]) -> dict[str, Any]:
        def handler(sql: str, params: dict[str, Any]) -> _Result:
            if "FROM trip_occupancy" in sql:
                return _Result(
                    rows=[{"boarded": boarded, "exited": 0, "updated_at": now_utc, "vehicle_plate": None}]
                )
            if "to_regclass('public.vehicles')" in sql:
                return _Result(scalar=False)
            return _Result()

        svc = RouteService(_FakeDb(handler))  # type: ignore[arg-type]
        svc.repo.get_route = lambda _rid: {"id": route_id, "ref": "150", "name": "Test"}  # type: ignore[method-assign]
        svc.repo.get_policy = lambda key: policies.get(key)  # type: ignore[method-assign]
        return svc.get_route_crowding(route_id)

    # Mặc định CROWDING_DEFAULT_SEATS=50: 38/50 = 76% -> HIGH; 75/100 = 75% -> MEDIUM
    r_default_high = _run(38, {})
    assert r_default_high["occupancy_pct"] == 76
    assert r_default_high["level"] == "HIGH"
    assert r_default_high["label"] == "Đông"

    r_exact_75 = _run(75, {"CROWDING_DEFAULT_SEATS": "100"})
    assert r_exact_75["occupancy_pct"] == 75
    assert r_exact_75["level"] == "MEDIUM"
    assert r_exact_75["label"] == "Vừa"

    r_default_37 = _run(37, {})
    assert r_default_37["occupancy_pct"] == 74
    assert r_default_37["level"] == "MEDIUM"


def test_dashboard_compare_same_hour_and_company_top_routes_none(monkeypatch) -> None:
    as_of = datetime(2026, 12, 27, 10, 30, tzinfo=VN)
    captured: dict[str, Any] = {}

    def fake_query_dashboard(self, *, today: str, prev_week: str, as_of: datetime, prev_as_of: datetime):
        captured["today"] = today
        captured["prev_week"] = prev_week
        captured["as_of"] = as_of
        captured["prev_as_of"] = prev_as_of
        return {
            "group_by": "company" if self.scope.global_access else "route",
            "rev_rows": [{"key": "c1", "paid_rides": 10, "free_rides": 2, "revenue": 140000, "offline_rides": 1}],
            "prev_revenue": 130000,
            "compare": {"wallet_today": 90000, "wallet_prev_week": 80000},
            "top_routes": [{"route_id": "r1", "ref": "150", "name": "A", "rides": 12, "revenue": 140000, "crowding": "MEDIUM"}]
            if self.scope.global_access
            else None,
            "shift_map": {},
            "open_shifts": 1,
            "discrepancy_shifts": 0,
            "rides_by_hour": [{"hour": 10, "rides": 12}],
            "debt": {"total": 20000, "accounts": 1} if self.scope.global_access else None,
            "open_review_flags": 2 if self.scope.global_access else None,
            "top_offline_route": None,
        }

    monkeypatch.setattr(ScopedReportRepository, "query_dashboard", fake_query_dashboard)
    monkeypatch.setattr(ScopedReportRepository, "list_units", lambda self, _g: [{"key": "c1", "label": "SAMCO"}])

    admin_res = ReportingService(_FakeDb(lambda *_: _Result())).get_dashboard(  # type: ignore[arg-type]
        _scope("ADMIN", global_access=True), as_of=as_of
    )
    assert admin_res["date"] == "2026-12-27"
    assert admin_res["as_of"] == as_of.isoformat()
    assert captured["prev_week"] == "2026-12-20"
    assert captured["prev_as_of"] == datetime(2026, 12, 20, 10, 30, tzinfo=VN)
    assert admin_res["revenue_prev_week"] == 130000
    assert admin_res["compare"] == {"wallet_today": 90000, "wallet_prev_week": 80000}
    assert admin_res["top_routes"] is not None
    assert set(admin_res["top_routes"][0].keys()) == {"route_id", "ref", "name", "rides", "revenue", "crowding"}

    comp_res = ReportingService(_FakeDb(lambda *_: _Result())).get_dashboard(  # type: ignore[arg-type]
        _scope("MANAGER:COMPANY", company_id=uuid.uuid4(), global_access=False), as_of=as_of
    )
    assert comp_res["top_routes"] is None


def test_query_top_routes_filters_unreceived_cash_and_hides_occupancy_numbers() -> None:
    # Quản lý đơn vị không được trả top_routes
    comp_db = _FakeDb(lambda *_: _Result())
    comp_repo = ScopedReportRepository(
        comp_db,  # type: ignore[arg-type]
        _scope("MANAGER:COMPANY", company_id=uuid.uuid4(), global_access=False),
        "Asia/Ho_Chi_Minh",
    )
    assert comp_repo.query_top_routes(today="2026-12-27") == []
    assert comp_db.calls == []

    rid = uuid.uuid4()

    def handler(sql: str, params: dict[str, Any]) -> _Result:
        if "WITH scoped_scans AS" in sql:
            return _Result(rows=[{"route_id": rid, "ref": "150", "name": "Chợ Lớn", "rides": 12, "revenue": 140000}])
        if "FROM fare_policies" in sql:
            return _Result(rows=[])
        if "to_regclass('public.vehicles')" in sql:
            return _Result(scalar=True)
        if "WITH ranked_occ AS" in sql:
            return _Result(rows=[{"route_id": rid, "avg_pct": 75.0, "crowd": None}])
        return _Result()

    admin_db = _FakeDb(handler)
    admin_repo = ScopedReportRepository(
        admin_db,  # type: ignore[arg-type]
        _scope("ADMIN", global_access=True),
        "Asia/Ho_Chi_Minh",
    )
    rows = admin_repo.query_top_routes(today="2026-12-27", limit=5)
    assert rows == [{"route_id": str(rid), "ref": "150", "name": "Chợ Lớn", "rides": 12, "revenue": 140000, "crowding": "MEDIUM"}]
    # Kiểm SQL bảo đảm không lộ vé lẻ ca chưa nhận tiền và bỏ tuyến 0 lượt
    route_sql = admin_db.calls[0][0]
    assert "sl.method <> 'CASH' OR s.status IN ('RECONCILED', 'DISCREPANCY')" in route_sql
    assert "COALESCE(sl.manual_reason, '') <> 'VEHICLE_TRANSFER'" in route_sql
    assert "HAVING COUNT(*) > 0" in route_sql
    assert "LIMIT :lim" in route_sql
    # Chính sách mặc định ghế dự phòng là 50
    crowd_params = admin_db.calls[3][1]
    assert crowd_params["default_seats"] == 50


def test_r1_offline_sync_sql_matches_query_offline_rows_filter() -> None:
    db = _FakeDb(lambda *_: _Result(rows=[]))
    repo = ScopedReportRepository(db, _scope("ADMIN", global_access=True), "Asia/Ho_Chi_Minh")  # type: ignore[arg-type]
    repo.query_offline_sync(from_date=date(2026, 12, 1), to_date=date(2026, 12, 27))
    sql = db.calls[0][0]
    assert "sl.tap = 'ON'" in sql
    assert "sl.pos_result = 'GREEN'" in sql
    assert "COALESCE(sl.manual_reason, '') <> 'VEHICLE_TRANSFER'" in sql
    assert "(sl.method <> 'CASH' OR sh.status IN ('RECONCILED', 'DISCREPANCY'))" in sql


def test_r2_schedule_adherence_skips_future_unrun_trips_but_counts_run_ones(monkeypatch) -> None:
    route_id = uuid.uuid4()
    day = date(2026, 12, 27)
    now_vn = datetime(2026, 12, 27, 10, 0, tzinfo=VN)
    pt_past_missed = uuid.uuid4()
    pt_future_unrun = uuid.uuid4()
    pt_future_run = uuid.uuid4()

    planned = [
        # Đã quá giờ chạy (09:00 + 30p = 09:30 < 10:00) -> tính bỏ chuyến
        {"sa_id": uuid.uuid4(), "work_date": day, "route_id": route_id, "route_ref": "150", "route_name": "T150", "pt_id": pt_past_missed, "departure_time": time(9, 0), "direction": "OUT"},
        # Chưa quá giờ chạy (09:45 + 30p = 10:15 >= 10:00) và chưa chạy -> bỏ khỏi missed và mẫu số
        {"sa_id": uuid.uuid4(), "work_date": day, "route_id": route_id, "route_ref": "150", "route_name": "T150", "pt_id": pt_future_unrun, "departure_time": time(9, 45), "direction": "OUT"},
        # Chưa quá giờ chạy (10:00 + 30p = 10:30 >= 10:00) nhưng đã chạy -> vẫn tính
        {"sa_id": uuid.uuid4(), "work_date": day, "route_id": route_id, "route_ref": "150", "route_name": "T150", "pt_id": pt_future_run, "departure_time": time(10, 0), "direction": "OUT"},
    ]
    actual = [
        {
            "id": uuid.uuid4(),
            "shift_id": uuid.uuid4(),
            "planned_trip_id": pt_future_run,
            "direction": "OUT",
            "started_at": now_vn,
            "shift_assignment_id": uuid.uuid4(),
            "route_id": route_id,
            "route_ref": "150",
            "route_name": "T150",
            "trip_date": day,
            "trip_time": time(10, 2),
        }
    ]
    monkeypatch.setattr(ScopedReportRepository, "get_trip_match_minutes", lambda self: 30)
    monkeypatch.setattr(ScopedReportRepository, "query_schedule_adherence", lambda self, **_: (planned, actual))

    res = ReportingService(_FakeDb(lambda *_: _Result())).get_schedule_adherence_report(  # type: ignore[arg-type]
        _scope("ADMIN", global_access=True),
        from_date=day,
        to_date=day,
        now=now_vn,
    )
    assert res["total_planned"] == 2
    assert res["on_time"] == 1
    assert res["late"] == 0
    assert res["missed"] == 1
    assert res["unscheduled"] == 0
    assert res["adherence_pct"] == 50.0


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/admin/reports/schedule-adherence/export?from_date=2026-12-01&to_date=2026-12-27",
        "/api/v1/admin/reports/offline-sync/export?from_date=2026-12-01&to_date=2026-12-27",
        "/api/v1/admin/reports/counter-collections/export?from_date=2026-12-01&to_date=2026-12-27",
    ],
)
def test_r4_export_routes_xlsx_rbac_and_company_scope(monkeypatch, path: str) -> None:
    app = create_app()
    fake_db = _FakeDb(lambda *_: _Result())
    own_company = uuid.uuid4()
    other_company = uuid.uuid4()
    seen_company: list[uuid.UUID | None] = []

    def fake_adherence(self, scope: DataScope, *, from_date: date, to_date: date, route_id=None, company_id=None, now=None):
        seen_company.append(uuid.UUID(company_id) if (scope.global_access and company_id) else scope.company_id)
        return {"from_date": from_date.isoformat(), "to_date": to_date.isoformat(), "total_planned": 0, "on_time": 0, "late": 0, "missed": 0, "unscheduled": 0, "adherence_pct": 100.0, "by_route": []}

    def fake_offline(self, scope: DataScope, *, from_date: date, to_date: date, company_id=None):
        seen_company.append(uuid.UUID(company_id) if (scope.global_access and company_id) else scope.company_id)
        return {"from_date": from_date.isoformat(), "to_date": to_date.isoformat(), "total_scans": 0, "offline_scans": 0, "offline_pct": 0.0, "by_device": []}

    def fake_counter(self, scope: DataScope, from_date: date, to_date: date, company_id=None):
        seen_company.append(company_id if scope.global_access else scope.company_id)
        return {"from_date": from_date.isoformat(), "to_date": to_date.isoformat(), "items": []}

    monkeypatch.setattr(ReportingService, "get_schedule_adherence_report", fake_adherence)
    monkeypatch.setattr(ReportingService, "get_offline_sync_report", fake_offline)
    monkeypatch.setattr(CounterService, "counter_collections_report", fake_counter)

    app.dependency_overrides[get_report_db] = lambda: fake_db
    app.dependency_overrides[get_db] = lambda: fake_db
    client = TestClient(app)

    # IT / CREW bị từ chối 403
    for role in ("IT", "CREW"):
        app.dependency_overrides[resolve_current_scope] = lambda r=role: _scope(r, company_id=own_company)
        assert client.get(path).status_code == 403

    # MANAGER:COMPANY truyền company_id khác vẫn bị ép về đơn vị của mình
    app.dependency_overrides[resolve_current_scope] = lambda: _scope("MANAGER:COMPANY", company_id=own_company)
    resp = client.get(f"{path}&company_id={other_company}")
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    assert resp.content.startswith(b"PK")
    assert seen_company[-1] == own_company

    # ADMIN xuất toàn hệ thống thành công
    app.dependency_overrides[resolve_current_scope] = lambda: _scope("ADMIN", global_access=True)
    resp_admin = client.get(path)
    assert resp_admin.status_code == 200
    assert resp_admin.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    assert resp_admin.content.startswith(b"PK")
