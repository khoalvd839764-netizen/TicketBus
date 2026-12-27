from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.security import DataScope
from app.core.xlsx import build_xlsx_bytes
from app.modules.reporting.infrastructure.repository import ScopedReportRepository

VALID_REPORT_KINDS = ("revenue", "debt", "reconciliation", "offline")


def _validate_date(value: str, field_name: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise ProblemException(
            status=422,
            code="VALIDATION_ERROR",
            title="Ngày không hợp lệ",
            detail=f"Tham số {field_name} phải có định dạng YYYY-MM-DD.",
        ) from exc


def _validate_uuid(value: str | None, field_name: str) -> uuid.UUID | None:
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise ProblemException(
            status=422,
            code="VALIDATION_ERROR",
            title="Mã không hợp lệ",
            detail=f"Tham số {field_name} không đúng định dạng UUID.",
        ) from exc


class ReportingService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.settings = get_settings()

    def _repo(self, scope: DataScope) -> ScopedReportRepository:
        return ScopedReportRepository(self.db, scope, self.settings.business_timezone)

    def get_dashboard(self, scope: DataScope, *, as_of: datetime | None = None) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.business_timezone)
        now = as_of.astimezone(tz) if as_of is not None else datetime.now(tz)
        today_d = now.date()
        prev_d = today_d - timedelta(days=7)
        prev_as_of = now - timedelta(days=7)
        repo = self._repo(scope)
        raw = repo.query_dashboard(
            today=today_d.isoformat(),
            prev_week=prev_d.isoformat(),
            as_of=now,
            prev_as_of=prev_as_of,
        )
        units = repo.list_units(str(raw["group_by"]))

        rev_map = {str(r["key"]): r for r in raw["rev_rows"]}  # type: ignore[union-attr]
        shift_map: dict[str, Any] = raw["shift_map"]  # type: ignore[assignment]

        breakdown = []
        total_rev = 0
        total_rides = 0
        total_free = 0
        total_offline = 0
        for u in units:
            rv = rev_map.get(u["key"])
            sm = shift_map.get(u["key"])
            paid = int(rv["paid_rides"]) if rv else 0
            free = int(rv["free_rides"]) if rv else 0
            rides = paid + free
            rev = int(rv["revenue"]) if rv else 0
            off = int(rv["offline_rides"]) if rv else 0
            total_rev += rev
            total_rides += rides
            total_free += free
            total_offline += off
            breakdown.append(
                {
                    "key": u["key"],
                    "label": u["label"],
                    "route_name": u.get("route_name"),
                    "rides": rides,
                    "revenue": rev,
                    "offline_ratio": (off / rides) if rides else 0.0,
                    "open_shifts": int(sm["open_shifts"]) if sm else 0,
                }
            )

        return {
            "date": today_d.isoformat(),
            "as_of": now.isoformat(),
            "revenue": total_rev,
            "revenue_prev_week": int(raw["prev_revenue"]) if raw["prev_revenue"] else None,  # type: ignore[arg-type]
            "compare": raw["compare"],
            "top_routes": raw["top_routes"],
            "rides": total_rides,
            "free_rides": total_free,
            "offline_ratio": (total_offline / total_rides) if total_rides else 0.0,
            "top_offline_route": raw["top_offline_route"],
            "open_shifts": int(raw["open_shifts"]),  # type: ignore[arg-type]
            "discrepancy_shifts": int(raw["discrepancy_shifts"]),  # type: ignore[arg-type]
            "debt": raw["debt"],
            "open_review_flags": raw["open_review_flags"],
            "rides_by_hour": raw["rides_by_hour"],
            "breakdown": breakdown,
        }

    def get_phone_only_exits_report(
        self, scope: DataScope, *, from_date: date, to_date: date
    ) -> dict[str, Any]:
        rows = self._repo(scope).query_phone_only_exits(from_date=from_date, to_date=to_date)
        total = sum(int(r["total_app_exits"]) for r in rows)
        phone_only = sum(int(r["phone_only_exits"]) for r in rows)
        by_route = [
            {
                "route_id": str(r["route_id"]),
                "ref": r["ref"],
                "name": r["name"],
                "total_app_exits": int(r["total_app_exits"]),
                "phone_only_exits": int(r["phone_only_exits"]),
                "phone_only_pct": round(int(r["phone_only_exits"]) * 100.0 / int(r["total_app_exits"]), 1)
                if int(r["total_app_exits"]) > 0
                else 0.0,
            }
            for r in rows
        ]
        return {
            "from_date": from_date.isoformat(),
            "to_date": to_date.isoformat(),
            "total_app_exits": total,
            "phone_only_exits": phone_only,
            "phone_only_pct": round(phone_only * 100.0 / total, 1) if total > 0 else 0.0,
            "by_route": by_route,
        }

    def get_schedule_adherence_report(
        self,
        scope: DataScope,
        *,
        from_date: date,
        to_date: date,
        route_id: str | None = None,
        company_id: str | None = None,
        now: datetime | None = None,
    ) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.business_timezone)
        now_vn = now.astimezone(tz) if now is not None else datetime.now(tz)
        cid = _validate_uuid(company_id, "company_id") if scope.global_access else scope.company_id
        rid = _validate_uuid(route_id, "route_id")

        repo = self._repo(scope)
        match_min = repo.get_trip_match_minutes()
        planned_rows, actual_rows = repo.query_schedule_adherence(
            from_date=from_date,
            to_date=to_date,
            route_id=rid,
            company_id=cid,
        )

        used_actual: set[str] = set()
        on_time = late = missed = unscheduled = 0
        by_route: dict[str, dict[str, Any]] = {}

        def _rb(r_id: str, r_ref: str, r_name: str) -> dict[str, Any]:
            return by_route.setdefault(
                r_id,
                {
                    "route_id": r_id,
                    "ref": r_ref,
                    "name": r_name,
                    "planned": 0,
                    "on_time": 0,
                    "late": 0,
                    "missed": 0,
                    "unscheduled": 0,
                },
            )

        planned_keys = {(p["pt_id"], p["work_date"]) for p in planned_rows}
        total_planned = 0
        for p in planned_rows:
            p_min = p["departure_time"].hour * 60 + p["departure_time"].minute
            best = None
            best_diff = 10**9
            for a in actual_rows:
                aid = str(a["id"])
                if aid in used_actual:
                    continue
                if a["planned_trip_id"] == p["pt_id"] and a["trip_date"] == p["work_date"]:
                    best = a
                    a_min = a["trip_time"].hour * 60 + a["trip_time"].minute
                    best_diff = a_min - p_min
                    break
                # Chuyến đã gắn với lịch khác thì không ghép theo giờ gần nhất
                if (a["planned_trip_id"], a["trip_date"]) in planned_keys:
                    continue
                if (
                    a["trip_date"] == p["work_date"]
                    and a["route_id"] == p["route_id"]
                    and a["direction"] == p["direction"]
                ):
                    a_min = a["trip_time"].hour * 60 + a["trip_time"].minute
                    diff = abs(a_min - p_min)
                    if diff <= match_min and diff < abs(best_diff):
                        best = a
                        best_diff = a_min - p_min

            if best is None:
                # Chuyến chưa quá giờ chạy + TRIP_MATCH_MINUTES (giờ Việt Nam) không tính bỏ chuyến và không vào mẫu số
                planned_dt = datetime.combine(p["work_date"], p["departure_time"], tzinfo=tz)
                if now_vn <= planned_dt + timedelta(minutes=match_min):
                    continue
                rb = _rb(str(p["route_id"]), p["route_ref"], p["route_name"])
                rb["planned"] += 1
                rb["missed"] += 1
                total_planned += 1
                missed += 1
            else:
                used_actual.add(str(best["id"]))
                rb = _rb(str(p["route_id"]), p["route_ref"], p["route_name"])
                rb["planned"] += 1
                total_planned += 1
                if best_diff <= 5:
                    on_time += 1
                    rb["on_time"] += 1
                else:
                    late += 1
                    rb["late"] += 1

        for a in actual_rows:
            if str(a["id"]) not in used_actual:
                unscheduled += 1
                rb = _rb(str(a["route_id"]), a["route_ref"], a["route_name"])
                rb["unscheduled"] += 1

        adherence_pct = round((on_time + late) * 100.0 / total_planned, 1) if total_planned > 0 else 100.0
        return {
            "from_date": from_date.isoformat(),
            "to_date": to_date.isoformat(),
            "total_planned": total_planned,
            "on_time": on_time,
            "late": late,
            "missed": missed,
            "unscheduled": unscheduled,
            "adherence_pct": adherence_pct,
            "by_route": list(by_route.values()),
        }

    def export_schedule_adherence_xlsx(
        self,
        scope: DataScope,
        *,
        from_date: date,
        to_date: date,
        route_id: str | None = None,
        company_id: str | None = None,
        now: datetime | None = None,
    ) -> bytes:
        report = self.get_schedule_adherence_report(
            scope,
            from_date=from_date,
            to_date=to_date,
            route_id=route_id,
            company_id=company_id,
            now=now,
        )
        headers = ["Tuyến", "Tên tuyến", "Kế hoạch", "Đúng giờ", "Trễ", "Bỏ chuyến", "Ngoài lịch"]
        rows = [
            [r["ref"], r["name"], r["planned"], r["on_time"], r["late"], r["missed"], r["unscheduled"]]
            for r in report["by_route"]
        ]
        rows.append(
            [
                "Tổng cộng",
                "",
                report["total_planned"],
                report["on_time"],
                report["late"],
                report["missed"],
                report["unscheduled"],
            ]
        )
        return build_xlsx_bytes("dung-lich", headers, rows)

    def get_offline_sync_report(
        self,
        scope: DataScope,
        *,
        from_date: date,
        to_date: date,
        company_id: str | None = None,
    ) -> dict[str, Any]:
        cid = _validate_uuid(company_id, "company_id") if scope.global_access else scope.company_id
        rows = self._repo(scope).query_offline_sync(
            from_date=from_date,
            to_date=to_date,
            company_id=cid,
        )
        total = sum(int(r["total_scans"]) for r in rows)
        offline = sum(int(r["offline_scans"]) for r in rows)
        return {
            "from_date": from_date.isoformat(),
            "to_date": to_date.isoformat(),
            "total_scans": total,
            "offline_scans": offline,
            "offline_pct": round(offline * 100.0 / total, 1) if total > 0 else 0.0,
            "by_device": [
                {
                    "device_id": str(r["device_id"]),
                    "device_name": r["device_name"],
                    "total_scans": int(r["total_scans"]),
                    "offline_scans": int(r["offline_scans"]),
                    "avg_delay_s": round(float(r["avg_delay_s"]), 1) if r["avg_delay_s"] is not None else 0.0,
                }
                for r in rows
            ],
        }

    def export_offline_sync_xlsx(
        self,
        scope: DataScope,
        *,
        from_date: date,
        to_date: date,
        company_id: str | None = None,
    ) -> bytes:
        report = self.get_offline_sync_report(
            scope,
            from_date=from_date,
            to_date=to_date,
            company_id=company_id,
        )
        headers = ["Thiết bị POS", "Tổng lượt", "Lượt mất mạng", "Trễ đồng bộ TB (giây)"]
        rows = [
            [d["device_name"], d["total_scans"], d["offline_scans"], d["avg_delay_s"]]
            for d in report["by_device"]
        ]
        rows.append(["Tổng cộng", report["total_scans"], report["offline_scans"], ""])
        return build_xlsx_bytes("mat-mang-dong-bo", headers, rows)

    def get_attention(self, scope: DataScope) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.business_timezone)
        now = datetime.now(tz)
        repo = self._repo(scope)
        data = repo.query_attention(today=now.date().isoformat())
        return {
            "as_of": now.isoformat(),
            **data,
        }

    def get_company_attention(self, scope: DataScope) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.business_timezone)
        now = datetime.now(tz)
        repo = self._repo(scope)
        data = repo.query_company_attention(today=now.date().isoformat(), now_utc=now.astimezone(ZoneInfo("UTC")))
        return {
            "as_of": now.isoformat(),
            **data,
        }

    def get_report(
        self,
        scope: DataScope,
        *,
        kind: str,
        date_from: str,
        date_to: str,
        group_by: str,
    ) -> dict[str, Any]:
        if kind not in VALID_REPORT_KINDS:
            raise ProblemException(
                status=400,
                code="INVALID_REPORT_KIND",
                title="Loại báo cáo không hợp lệ",
                detail=f"Không hỗ trợ loại báo cáo {kind}.",
            )
        d_from = _validate_date(date_from, "from")
        d_to = _validate_date(date_to, "to")
        if d_from > d_to:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Khoảng ngày không hợp lệ",
                detail="Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.",
            )
        date_from, date_to = d_from.isoformat(), d_to.isoformat()
        norm_group = "route" if group_by == "route" else "company"
        repo = self._repo(scope)
        units = repo.list_units(norm_group)

        rows: list[dict[str, Any]] = []
        if kind == "revenue":
            data = {str(r["key"]): r for r in repo.query_revenue_rows(date_from=date_from, date_to=date_to, group_by=norm_group)}
            total_paid = total_free = total_rev = total_trips = total_rides = total_off = 0
            for u in units:
                d = data.get(u["key"])
                paid = int(d["paid_rides"]) if d else 0
                free = int(d["free_rides"]) if d else 0
                rev = int(d["revenue"]) if d else 0
                trips = int(d["trips"]) if d else 0
                rides = int(d["rides"]) if d else 0
                off = int(d["offline_rides"]) if d else 0
                total_paid += paid
                total_free += free
                total_rev += rev
                total_trips += trips
                total_rides += rides
                total_off += off
                rows.append(
                    {
                        "key": u["key"],
                        "label": u["label"],
                        "route_name": u.get("route_name"),
                        "paid_rides": paid,
                        "free_rides": free,
                        "revenue": rev,
                        "trips": trips,
                        "offline_ratio": (off / rides) if rides else 0.0,
                    }
                )
            totals = {
                "paid_rides": total_paid,
                "free_rides": total_free,
                "revenue": total_rev,
                "trips": total_trips,
                "offline_ratio": (total_off / total_rides) if total_rides else 0.0,
            }
        elif kind == "offline":
            data = {str(r["key"]): r for r in repo.query_offline_rows(date_from=date_from, date_to=date_to, group_by=norm_group)}
            total_rides = total_off = 0
            for u in units:
                d = data.get(u["key"])
                rides = int(d["rides"]) if d else 0
                off = int(d["offline_rides"]) if d else 0
                total_rides += rides
                total_off += off
                rows.append(
                    {
                        "key": u["key"],
                        "label": u["label"],
                        "route_name": u.get("route_name"),
                        "rides": rides,
                        "offline_rides": off,
                        "offline_ratio": (off / rides) if rides else 0.0,
                    }
                )
            totals = {
                "rides": total_rides,
                "offline_rides": total_off,
                "offline_ratio": (total_off / total_rides) if total_rides else 0.0,
            }
        elif kind == "debt":
            data = {str(r["key"]): r for r in repo.query_debt_rows(date_from=date_from, date_to=date_to, group_by=norm_group)}
            total_inc = total_col = 0
            owing: set[Any] = set()
            for u in units:
                d = data.get(u["key"])
                inc = int(d["incurred"]) if d else 0
                col = int(d["collected"]) if d else 0
                wallets = set(d["owing_wallets"]) if d else set()
                total_inc += inc
                total_col += col
                owing |= wallets
                rows.append(
                    {
                        "key": u["key"],
                        "label": u["label"],
                        "route_name": u.get("route_name"),
                        "incurred": inc,
                        "collected": col,
                        "outstanding": max(0, inc - col),
                        "accounts": len(wallets),
                    }
                )
            totals = {
                "incurred": total_inc,
                "collected": total_col,
                "outstanding": max(0, total_inc - total_col),
                "accounts": len(owing),
            }
        else:  # reconciliation
            data = {str(r["key"]): r for r in repo.query_reconciliation_rows(date_from=date_from, date_to=date_to, group_by=norm_group)}
            t_closed = t_exp = t_rec = t_diff = t_disc = t_fc = 0
            for u in units:
                d = data.get(u["key"])
                closed = int(d["closed_shifts"]) if d else 0
                exp = int(d["expected_cash"]) if d else 0
                rec = int(d["received_cash"]) if d else 0
                diff = int(d["difference"]) if d else 0
                disc = int(d["discrepancy_shifts"]) if d else 0
                fc = int(d["forced_closures"]) if d else 0
                t_closed += closed
                t_exp += exp
                t_rec += rec
                t_diff += diff
                t_disc += disc
                t_fc += fc
                rows.append(
                    {
                        "key": u["key"],
                        "label": u["label"],
                        "route_name": u.get("route_name"),
                        "closed_shifts": closed,
                        "expected_cash": exp,
                        "received_cash": rec,
                        "difference": diff,
                        "discrepancy_shifts": disc,
                        "forced_closures": fc,
                    }
                )
            totals = {
                "closed_shifts": t_closed,
                "expected_cash": t_exp,
                "received_cash": t_rec,
                "difference": t_diff,
                "discrepancy_shifts": t_disc,
                "forced_closures": t_fc,
            }

        return {
            "kind": kind,
            "from": date_from,
            "to": date_to,
            "group_by": norm_group,
            "totals": totals,
            "rows": rows,
        }

    def export_report_xlsx(
        self,
        scope: DataScope,
        *,
        kind: str,
        date_from: str,
        date_to: str,
        group_by: str,
    ) -> bytes:
        report = self.get_report(scope, kind=kind, date_from=date_from, date_to=date_to, group_by=group_by)
        col_defs: dict[str, list[tuple[str, str]]] = {
            "revenue": [
                ("label", "Đơn vị / Tuyến"),
                ("paid_rides", "Lượt trả tiền"),
                ("free_rides", "Lượt miễn phí"),
                ("revenue", "Doanh thu (đ)"),
                ("trips", "Số chuyến"),
                ("offline_ratio", "Tỷ lệ mất mạng"),
            ],
            "debt": [
                ("label", "Đơn vị / Tuyến"),
                ("incurred", "Nợ phát sinh (đ)"),
                ("collected", "Đã thu (đ)"),
                ("outstanding", "Còn nợ (đ)"),
                ("accounts", "Số tài khoản"),
            ],
            "reconciliation": [
                ("label", "Đơn vị / Tuyến"),
                ("closed_shifts", "Ca đã nhận tiền"),
                ("expected_cash", "Phải nộp (đ)"),
                ("received_cash", "Thực nhận (đ)"),
                ("difference", "Chênh lệch (đ)"),
                ("discrepancy_shifts", "Ca lệch"),
                ("forced_closures", "Đóng cưỡng bức"),
            ],
            "offline": [
                ("label", "Đơn vị / Tuyến"),
                ("rides", "Tổng lượt"),
                ("offline_rides", "Lượt mất mạng"),
                ("offline_ratio", "Tỷ lệ mất mạng"),
            ],
        }
        cols = col_defs[kind]
        headers = [h for _, h in cols]
        sheet_rows = [[r.get(k) for k, _ in cols] for r in report["rows"]]
        sheet_rows.append(["Tổng cộng" if k == "label" else report["totals"].get(k) for k, _ in cols])
        return build_xlsx_bytes(f"bao-cao-{kind}", headers, sheet_rows)
