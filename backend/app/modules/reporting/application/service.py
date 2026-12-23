from __future__ import annotations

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


class ReportingService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.settings = get_settings()

    def _repo(self, scope: DataScope) -> ScopedReportRepository:
        return ScopedReportRepository(self.db, scope, self.settings.business_timezone)

    def get_dashboard(self, scope: DataScope) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.business_timezone)
        today_d = datetime.now(tz).date()
        prev_d = today_d - timedelta(days=7)
        repo = self._repo(scope)
        raw = repo.query_dashboard(today=today_d.isoformat(), prev_week=prev_d.isoformat())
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
                    "rides": rides,
                    "revenue": rev,
                    "offline_ratio": (off / rides) if rides else 0.0,
                    "open_shifts": int(sm["open_shifts"]) if sm else 0,
                }
            )

        return {
            "date": today_d.isoformat(),
            "revenue": total_rev,
            "revenue_prev_week": int(raw["prev_revenue"]) if raw["prev_revenue"] else None,  # type: ignore[arg-type]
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
