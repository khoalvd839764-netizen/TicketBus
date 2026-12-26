from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.security import DataScope


class ScopedReportRepository:
    """Mọi truy vấn báo cáo bắt buộc đi qua lớp này (chỉ đọc tb_report + lọc theo phạm vi đơn vị)."""

    def __init__(self, db: Session, scope: DataScope, tz: str) -> None:
        self.db = db
        self.scope = scope
        self.tz = tz

    def _company_clause(self, alias: str, params: dict[str, object]) -> str:
        if self.scope.global_access:
            return "1=1"
        if self.scope.company_id is None:
            return "1=0"
        params["scope_company_id"] = self.scope.company_id
        return f"{alias}.company_id = :scope_company_id"

    def list_units(self, group_by: str) -> list[dict[str, str]]:
        params: dict[str, object] = {}
        if group_by == "route":
            cond = self._company_clause("r", params)
            if not self.scope.global_access and self.scope.company_id is not None:
                # Tuyến đã đổi đơn vị: số liệu cũ vẫn thuộc đơn vị cũ
                cond = f"({cond} OR EXISTS (SELECT 1 FROM shifts s WHERE s.route_id = r.id AND s.company_id = :scope_company_id))"
            rows = (
                self.db.execute(
                    text(
                        f"""
                        SELECT r.id::text AS key,
                               ('Tuyến ' || r.ref) AS label
                        FROM routes r
                        WHERE {cond}
                        ORDER BY r.ref ASC
                        """
                    ),
                    params,
                )
                .mappings()
                .all()
            )
        else:
            cond = self._company_clause("tc", params).replace("tc.company_id", "tc.id")
            rows = (
                self.db.execute(
                    text(
                        f"""
                        SELECT tc.id::text AS key, tc.name AS label
                        FROM transport_companies tc
                        WHERE {cond}
                        ORDER BY tc.name ASC
                        """
                    ),
                    params,
                )
                .mappings()
                .all()
            )
        return [dict(r) for r in rows]

    def query_revenue_rows(self, *, date_from: str, date_to: str, group_by: str) -> list[dict[str, object]]:
        """Doanh thu khớp sổ cái + tiền mặt CHỈ từ ca đã nhập tiền; loại VEHICLE_TRANSFER khỏi sản lượng."""
        params: dict[str, object] = {"d_from": date_from, "d_to": date_to, "tz": self.tz}
        cond = self._company_clause("s", params)
        key_expr = "s.route_id::text" if group_by == "route" else "s.company_id::text"
        label_expr = "COALESCE('Tuyến ' || r.ref, 'Không rõ')" if group_by == "route" else "COALESCE(tc.name, 'Không rõ')"

        rows = (
            self.db.execute(
                text(
                    f"""
                    WITH scoped_scans AS (
                        SELECT
                            {key_expr} AS key,
                            {label_expr} AS label,
                            sl.id,
                            sl.trip_id,
                            sl.method,
                            sl.mode,
                            COALESCE(v.fare, sl.fare_charged) AS fare_charged,
                            sl.manual_reason,
                            s.status AS shift_status
                        FROM scan_logs sl
                        LEFT JOIN v_ride_fares v ON v.scan_log_id = sl.id
                        JOIN trips t ON t.id = sl.trip_id
                        JOIN shifts s ON s.id = t.shift_id
                        LEFT JOIN routes r ON r.id = s.route_id
                        LEFT JOIN transport_companies tc ON tc.id = s.company_id
                        WHERE {cond}
                          AND sl.tap = 'ON'
                          AND sl.pos_result = 'GREEN'
                          AND (sl.scanned_at AT TIME ZONE :tz)::date BETWEEN CAST(:d_from AS date) AND CAST(:d_to AS date)
                          AND COALESCE(sl.manual_reason, '') <> 'VEHICLE_TRANSFER'
                          AND (sl.method <> 'CASH' OR s.status IN ('RECONCILED', 'DISCREPANCY'))
                    ),
                    ledger_rev AS (
                        SELECT
                            {key_expr} AS key,
                            COALESCE(SUM(-wt.amount), 0) AS ledger_amount
                        FROM wallet_transactions wt
                        JOIN scan_logs w_sl ON w_sl.id = wt.scan_log_id
                        -- Bút toán hoàn lúc xuống xe gắn vào lượt xuống: quy về lượt lên
                        JOIN scan_logs sl ON sl.id = COALESCE(w_sl.matched_on_id, w_sl.id)
                        JOIN trips t ON t.id = sl.trip_id
                        JOIN shifts s ON s.id = t.shift_id
                        WHERE {cond}
                          AND wt.type IN ('FARE', 'DEBT', 'FARE_ADJUST_REFUND', 'FARE_ADJUST_CHARGE')
                          AND (sl.scanned_at AT TIME ZONE :tz)::date BETWEEN CAST(:d_from AS date) AND CAST(:d_to AS date)
                        GROUP BY {key_expr}
                    )
                    SELECT
                        ss.key,
                        ss.label,
                        COUNT(*) FILTER (WHERE COALESCE(ss.fare_charged, 0) > 0) AS paid_rides,
                        COUNT(*) FILTER (WHERE COALESCE(ss.fare_charged, 0) = 0 AND ss.method <> 'CASH') AS free_rides,
                        COALESCE(SUM(CASE WHEN ss.method = 'CASH' THEN COALESCE(ss.fare_charged, 0) ELSE 0 END), 0)
                          + COALESCE(MAX(lr.ledger_amount), 0) AS revenue,
                        COUNT(DISTINCT ss.trip_id) AS trips,
                        COUNT(*) AS rides,
                        COUNT(*) FILTER (WHERE ss.mode = 'OFFLINE') AS offline_rides
                    FROM scoped_scans ss
                    LEFT JOIN ledger_rev lr ON lr.key = ss.key
                    GROUP BY ss.key, ss.label
                    ORDER BY ss.label ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def query_offline_rows(self, *, date_from: str, date_to: str, group_by: str) -> list[dict[str, object]]:
        """Bỏ vé lẻ của ca chưa nhận tiền, nếu không thì suy ngược ra số phải nộp."""
        params: dict[str, object] = {"d_from": date_from, "d_to": date_to, "tz": self.tz}
        cond = self._company_clause("s", params)
        key_expr = "s.route_id::text" if group_by == "route" else "s.company_id::text"
        label_expr = "COALESCE('Tuyến ' || r.ref, 'Không rõ')" if group_by == "route" else "COALESCE(tc.name, 'Không rõ')"
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT
                        {key_expr} AS key,
                        {label_expr} AS label,
                        COUNT(*) AS rides,
                        COUNT(*) FILTER (WHERE sl.mode = 'OFFLINE') AS offline_rides
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts s ON s.id = t.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN transport_companies tc ON tc.id = s.company_id
                    WHERE {cond}
                      AND sl.tap = 'ON'
                      AND sl.pos_result = 'GREEN'
                      AND COALESCE(sl.manual_reason, '') <> 'VEHICLE_TRANSFER'
                      AND (sl.method <> 'CASH' OR s.status IN ('RECONCILED', 'DISCREPANCY'))
                      AND (sl.scanned_at AT TIME ZONE :tz)::date BETWEEN CAST(:d_from AS date) AND CAST(:d_to AS date)
                    GROUP BY {key_expr}, {label_expr}
                    ORDER BY label ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def query_debt_rows(self, *, date_from: str, date_to: str, group_by: str) -> list[dict[str, object]]:
        """Nợ phát sinh trong kỳ và phần đã trả của chính các khoản đó (trả khoản cũ trước)."""
        params: dict[str, object] = {"d_from": date_from, "d_to": date_to, "tz": self.tz}
        cond = self._company_clause("s", params)
        key_expr = "s.route_id::text" if group_by == "route" else "s.company_id::text"
        label_expr = "COALESCE('Tuyến ' || r.ref, 'Không rõ')" if group_by == "route" else "COALESCE(tc.name, 'Không rõ')"
        rows = (
            self.db.execute(
                text(
                    f"""
                    WITH debts AS (
                        SELECT wt.wallet_id, wt.shift_id, wt.created_at, -wt.amount AS debt,
                               SUM(-wt.amount) OVER (
                                   PARTITION BY wt.wallet_id ORDER BY wt.created_at, wt.id
                               ) AS cum
                        FROM wallet_transactions wt
                        WHERE wt.type = 'DEBT'
                    ),
                    repaid AS (
                        SELECT wallet_id, SUM(-amount) AS paid
                        FROM wallet_transactions
                        WHERE type = 'DEBT_REPAY'
                        GROUP BY wallet_id
                    ),
                    alloc AS (
                        SELECT d.*, LEAST(d.debt, GREATEST(0, COALESCE(p.paid, 0) - (d.cum - d.debt))) AS collected
                        FROM debts d
                        LEFT JOIN repaid p ON p.wallet_id = d.wallet_id
                    )
                    SELECT
                        {key_expr} AS key,
                        {label_expr} AS label,
                        COALESCE(SUM(a.debt), 0) AS incurred,
                        COALESCE(SUM(a.collected), 0) AS collected,
                        COALESCE(
                            array_agg(DISTINCT a.wallet_id) FILTER (WHERE a.collected < a.debt),
                            ARRAY[]::uuid[]
                        ) AS owing_wallets
                    FROM alloc a
                    JOIN shifts s ON s.id = a.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN transport_companies tc ON tc.id = s.company_id
                    WHERE {cond}
                      AND (a.created_at AT TIME ZONE :tz)::date BETWEEN CAST(:d_from AS date) AND CAST(:d_to AS date)
                    GROUP BY {key_expr}, {label_expr}
                    ORDER BY label ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def query_reconciliation_rows(self, *, date_from: str, date_to: str, group_by: str) -> list[dict[str, object]]:
        """Chỉ cộng ca đã nhập tiền (RECONCILED / DISCREPANCY) để không lộ số phải nộp của ca CLOSED."""
        params: dict[str, object] = {"d_from": date_from, "d_to": date_to, "tz": self.tz}
        cond = self._company_clause("s", params)
        key_expr = "s.route_id::text" if group_by == "route" else "s.company_id::text"
        label_expr = "COALESCE('Tuyến ' || r.ref, 'Không rõ')" if group_by == "route" else "COALESCE(tc.name, 'Không rõ')"
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT
                        {key_expr} AS key,
                        {label_expr} AS label,
                        COUNT(*) AS closed_shifts,
                        COALESCE(SUM(s.cash_collected), 0) AS expected_cash,
                        COALESCE(SUM(s.cash_received), 0) AS received_cash,
                        COALESCE(SUM(s.cash_received - s.cash_collected), 0) AS difference,
                        COUNT(*) FILTER (WHERE s.status = 'DISCREPANCY') AS discrepancy_shifts,
                        COUNT(*) FILTER (WHERE s.force_closed_by IS NOT NULL) AS forced_closures
                    FROM shifts s
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN transport_companies tc ON tc.id = s.company_id
                    WHERE {cond}
                      AND s.status IN ('RECONCILED', 'DISCREPANCY')
                      AND (s.opened_at AT TIME ZONE :tz)::date BETWEEN CAST(:d_from AS date) AND CAST(:d_to AS date)
                    GROUP BY {key_expr}, {label_expr}
                    ORDER BY label ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def query_dashboard(self, *, today: str, prev_week: str) -> dict[str, object]:
        params: dict[str, object] = {"today": today, "prev": prev_week, "tz": self.tz}
        cond = self._company_clause("s", params)
        group_by = "company" if self.scope.global_access else "route"
        rev_rows = self.query_revenue_rows(date_from=today, date_to=today, group_by=group_by)
        prev_rows = self.query_revenue_rows(date_from=prev_week, date_to=prev_week, group_by=group_by)

        open_shift_rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT
                        {"s.company_id::text" if group_by == "company" else "s.route_id::text"} AS key,
                        COUNT(*) FILTER (WHERE s.status = 'OPEN') AS open_shifts,
                        COUNT(*) FILTER (WHERE s.status = 'DISCREPANCY' AND s.resolved_by IS NULL) AS discrepancy_shifts
                    FROM shifts s
                    WHERE {cond}
                    GROUP BY 1
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        shift_map = {str(r["key"]): r for r in open_shift_rows}

        rides_by_hour_rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT
                        EXTRACT(HOUR FROM (sl.scanned_at AT TIME ZONE :tz))::int AS hour,
                        COUNT(*) AS rides
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts s ON s.id = t.shift_id
                    WHERE {cond}
                      AND sl.tap = 'ON'
                      AND sl.pos_result = 'GREEN'
                      AND COALESCE(sl.manual_reason, '') <> 'VEHICLE_TRANSFER'
                      AND (sl.method <> 'CASH' OR s.status IN ('RECONCILED', 'DISCREPANCY'))
                      AND (sl.scanned_at AT TIME ZONE :tz)::date = CAST(:today AS date)
                    GROUP BY 1
                    ORDER BY 1 ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )

        debt_info = None
        open_flags = None
        if self.scope.global_access:
            debt_row = (
                self.db.execute(
                    text(
                        """
                        SELECT COUNT(*) AS accounts, COALESCE(SUM(debt_balance), 0) AS total
                        FROM wallets
                        WHERE debt_balance > 0
                        """
                    )
                )
                .mappings()
                .first()
            )
            debt_info = {
                "total": int(debt_row["total"]) if debt_row else 0,
                "accounts": int(debt_row["accounts"]) if debt_row else 0,
            }
            open_flags = int(
                self.db.execute(text("SELECT COUNT(*) FROM review_flags WHERE status = 'OPEN'")).scalar_one()
            )

        top_offline_route = None
        route_rows = self.query_offline_rows(date_from=today, date_to=today, group_by="route")
        if route_rows:
            best = max(
                route_rows,
                key=lambda r: (int(r["offline_rides"]) / int(r["rides"])) if int(r["rides"]) > 0 else 0.0,
            )
            if int(best["offline_rides"]) > 0:
                ref_row = (
                    self.db.execute(
                        text("SELECT id::text AS id, ref, name FROM routes WHERE id::text = :rid"),
                        {"rid": best["key"]},
                    )
                    .mappings()
                    .first()
                )
                if ref_row:
                    top_offline_route = dict(ref_row)

        return {
            "group_by": group_by,
            "rev_rows": rev_rows,
            "prev_revenue": sum(int(r["revenue"]) for r in prev_rows),
            "shift_map": shift_map,
            "open_shifts": sum(int(r["open_shifts"]) for r in open_shift_rows),
            "discrepancy_shifts": sum(int(r["discrepancy_shifts"]) for r in open_shift_rows),
            "rides_by_hour": [{"hour": int(r["hour"]), "rides": int(r["rides"])} for r in rides_by_hour_rows],
            "debt": debt_info,
            "open_review_flags": open_flags,
            "top_offline_route": top_offline_route,
        }
