from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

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
                               ('Tuyến ' || r.ref) AS label,
                               r.name AS route_name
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

    def _effective_company_clause(
        self, alias: str, company_id: uuid.UUID | None, params: dict[str, object]
    ) -> str:
        if self.scope.global_access:
            if company_id is None:
                return "1=1"
            params["cid"] = company_id
            return f"{alias}.company_id = :cid"
        if self.scope.company_id is None:
            return "1=0"
        params["cid"] = self.scope.company_id
        return f"{alias}.company_id = :cid"

    def query_wallet_revenue_until(self, *, target_date: str, cutoff_at: datetime) -> int:
        """Phần thu qua ví từ sổ cái (cùng công thức ledger_rev trong query_revenue_rows), cắt tới cutoff_at."""
        params: dict[str, object] = {
            "target_date": target_date,
            "cutoff_at": cutoff_at,
            "tz": self.tz,
        }
        cond = self._company_clause("s", params)
        val = self.db.execute(
            text(
                f"""
                SELECT COALESCE(SUM(-wt.amount), 0) AS ledger_amount
                FROM wallet_transactions wt
                JOIN scan_logs w_sl ON w_sl.id = wt.scan_log_id
                -- Bút toán hoàn lúc xuống xe gắn vào lượt xuống: quy về lượt lên
                JOIN scan_logs sl ON sl.id = COALESCE(w_sl.matched_on_id, w_sl.id)
                JOIN trips t ON t.id = sl.trip_id
                JOIN shifts s ON s.id = t.shift_id
                WHERE {cond}
                  AND wt.type IN ('FARE', 'DEBT', 'FARE_ADJUST_REFUND', 'FARE_ADJUST_CHARGE')
                  AND (sl.scanned_at AT TIME ZONE :tz)::date = CAST(:target_date AS date)
                  AND sl.scanned_at <= :cutoff_at
                """
            ),
            params,
        ).scalar_one()
        return int(val or 0)

    def query_top_routes(self, *, today: str, limit: int = 5) -> list[dict[str, Any]]:
        """Tối đa 5 tuyến có lượt > 0 hôm nay kèm mức độ đông (chỉ mức LOW/MEDIUM/HIGH/UNKNOWN)."""
        if not self.scope.global_access:
            return []
        params: dict[str, object] = {"today": today, "tz": self.tz, "lim": limit}
        route_rows = (
            self.db.execute(
                text(
                    """
                    WITH scoped_scans AS (
                        SELECT
                            s.route_id,
                            r.ref,
                            r.name,
                            sl.method,
                            COALESCE(v.fare, sl.fare_charged) AS fare_charged
                        FROM scan_logs sl
                        LEFT JOIN v_ride_fares v ON v.scan_log_id = sl.id
                        JOIN trips t ON t.id = sl.trip_id
                        JOIN shifts s ON s.id = t.shift_id
                        JOIN routes r ON r.id = s.route_id
                        WHERE sl.tap = 'ON'
                          AND sl.pos_result = 'GREEN'
                          AND (sl.scanned_at AT TIME ZONE :tz)::date = CAST(:today AS date)
                          AND COALESCE(sl.manual_reason, '') <> 'VEHICLE_TRANSFER'
                          AND (sl.method <> 'CASH' OR s.status IN ('RECONCILED', 'DISCREPANCY'))
                    ),
                    ledger_rev AS (
                        SELECT
                            s.route_id,
                            COALESCE(SUM(-wt.amount), 0) AS ledger_amount
                        FROM wallet_transactions wt
                        JOIN scan_logs w_sl ON w_sl.id = wt.scan_log_id
                        -- Bút toán hoàn lúc xuống xe gắn vào lượt xuống: quy về lượt lên
                        JOIN scan_logs sl ON sl.id = COALESCE(w_sl.matched_on_id, w_sl.id)
                        JOIN trips t ON t.id = sl.trip_id
                        JOIN shifts s ON s.id = t.shift_id
                        WHERE wt.type IN ('FARE', 'DEBT', 'FARE_ADJUST_REFUND', 'FARE_ADJUST_CHARGE')
                          AND (sl.scanned_at AT TIME ZONE :tz)::date = CAST(:today AS date)
                        GROUP BY s.route_id
                    )
                    SELECT
                        ss.route_id,
                        ss.ref,
                        ss.name,
                        COUNT(*) AS rides,
                        COALESCE(SUM(CASE WHEN ss.method = 'CASH' THEN COALESCE(ss.fare_charged, 0) ELSE 0 END), 0)
                          + COALESCE(MAX(lr.ledger_amount), 0) AS revenue
                    FROM scoped_scans ss
                    LEFT JOIN ledger_rev lr ON lr.route_id = ss.route_id
                    GROUP BY ss.route_id, ss.ref, ss.name
                    HAVING COUNT(*) > 0
                    ORDER BY rides DESC, revenue DESC, ss.ref ASC
                    LIMIT :lim
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        if not route_rows:
            return []

        policy_rows = (
            self.db.execute(
                text(
                    """
                    SELECT DISTINCT ON (key) key, value
                    FROM fare_policies
                    WHERE key IN ('CROWDING_LOW_PCT', 'CROWDING_HIGH_PCT', 'CROWDING_DEFAULT_SEATS')
                      AND valid_from <= CAST(:today AS date)
                      AND (valid_to IS NULL OR valid_to >= CAST(:today AS date))
                    ORDER BY key ASC, valid_from DESC
                    """
                ),
                {"today": today},
            )
            .mappings()
            .all()
        )
        policies = {str(p["key"]): str(p["value"]) for p in policy_rows}
        low_pct = int(policies.get("CROWDING_LOW_PCT") or "40")
        high_pct = int(policies.get("CROWDING_HIGH_PCT") or "75")
        default_seats = max(1, int(policies.get("CROWDING_DEFAULT_SEATS") or "50"))

        has_vehicles = bool(
            self.db.execute(text("SELECT to_regclass('public.vehicles') IS NOT NULL")).scalar_one()
        )
        vehicles_join = "LEFT JOIN vehicles v ON v.plate = ro.vehicle_plate" if has_vehicles else ""
        seats_expr = (
            "CASE WHEN v.seats > 0 THEN v.seats ELSE :default_seats END"
            if has_vehicles
            else ":default_seats"
        )
        route_ids = [r["route_id"] for r in route_rows]
        crowd_rows = (
            self.db.execute(
                text(
                    f"""
                    WITH ranked_occ AS (
                        SELECT
                            sh.route_id,
                            GREATEST(0, o.boarded - o.exited) AS onboard,
                            sh.vehicle_plate,
                            ROW_NUMBER() OVER (PARTITION BY sh.route_id ORDER BY o.updated_at DESC) AS rn
                        FROM trip_occupancy o
                        JOIN trips t ON t.id = o.trip_id
                        JOIN shifts sh ON sh.id = t.shift_id
                        WHERE sh.route_id = ANY(:rids)
                          AND t.ended_at IS NULL
                          AND sh.status = 'OPEN'
                    ),
                    occ_pct AS (
                        SELECT
                            ro.route_id,
                            AVG(LEAST(100.0, ro.onboard * 100.0 / {seats_expr})) AS avg_pct
                        FROM ranked_occ ro
                        {vehicles_join}
                        WHERE ro.rn <= 10
                        GROUP BY ro.route_id
                    ),
                    latest_rating AS (
                        SELECT DISTINCT ON (sh.route_id)
                            sh.route_id,
                            tr.crowd
                        FROM trip_ratings tr
                        JOIN scan_logs sl ON sl.id = tr.scan_log_id
                        JOIN trips t ON t.id = sl.trip_id
                        JOIN shifts sh ON sh.id = t.shift_id
                        WHERE sh.route_id = ANY(:rids)
                          AND tr.created_at >= now() - interval '60 minutes'
                        ORDER BY sh.route_id, tr.created_at DESC
                    )
                    SELECT
                        r.id AS route_id,
                        op.avg_pct,
                        lr.crowd
                    FROM routes r
                    LEFT JOIN occ_pct op ON op.route_id = r.id
                    LEFT JOIN latest_rating lr ON lr.route_id = r.id
                    WHERE r.id = ANY(:rids)
                    """
                ),
                {"rids": route_ids, "default_seats": default_seats},
            )
            .mappings()
            .all()
        )
        crowd_map: dict[uuid.UUID, str] = {}
        for cr in crowd_rows:
            if cr["avg_pct"] is not None:
                avg_pct = round(float(cr["avg_pct"]))
                if avg_pct < low_pct:
                    lvl = "LOW"
                elif avg_pct <= high_pct:
                    lvl = "MEDIUM"
                else:
                    lvl = "HIGH"
            elif cr["crowd"] in ("LOW", "MEDIUM", "HIGH"):
                lvl = str(cr["crowd"])
            else:
                lvl = "UNKNOWN"
            crowd_map[cr["route_id"]] = lvl

        return [
            {
                "route_id": str(r["route_id"]),
                "ref": r["ref"],
                "name": r["name"],
                "rides": int(r["rides"]),
                "revenue": int(r["revenue"]),
                "crowding": crowd_map.get(r["route_id"], "UNKNOWN"),
            }
            for r in route_rows
        ]

    def query_phone_only_exits(self, *, from_date: date, to_date: date) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT r.id AS route_id, r.ref, r.name,
                           COUNT(off_sl.id) AS total_app_exits,
                           COUNT(off_sl.id) FILTER (WHERE off_sl.gps_check = 'PHONE_ONLY') AS phone_only_exits
                    FROM scan_logs off_sl
                    JOIN scan_logs on_sl ON on_sl.id = off_sl.matched_on_id
                    JOIN trips t ON t.id = on_sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    JOIN routes r ON r.id = sh.route_id
                    WHERE off_sl.tap = 'OFF'
                      AND off_sl.method = 'APP_GPS'
                      AND (off_sl.scanned_at AT TIME ZONE :tz)::date BETWEEN :d1 AND :d2
                    GROUP BY r.id, r.ref, r.name
                    ORDER BY r.ref ASC
                    """
                ),
                {"d1": from_date, "d2": to_date, "tz": self.tz},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_trip_match_minutes(self) -> int:
        val = self.db.execute(
            text("SELECT value FROM ops_settings WHERE key = 'TRIP_MATCH_MINUTES'")
        ).scalar_one_or_none()
        return int(val or "30")

    def query_schedule_adherence(
        self,
        *,
        from_date: date,
        to_date: date,
        route_id: uuid.UUID | None = None,
        company_id: uuid.UUID | None = None,
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        params: dict[str, object] = {"d1": from_date, "d2": to_date, "tz": self.tz}
        sa_clauses = [
            "sa.work_date BETWEEN :d1 AND :d2",
            "sa.status <> 'CANCELLED'",
            self._effective_company_clause("sa", company_id, params),
        ]
        trip_clauses = [
            "(tr.started_at AT TIME ZONE :tz)::date BETWEEN :d1 AND :d2",
            self._effective_company_clause("sh", company_id, params),
        ]
        if route_id is not None:
            sa_clauses.append("sa.route_id = :rid")
            trip_clauses.append("sh.route_id = :rid")
            params["rid"] = route_id

        planned_rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT sa.id AS sa_id, sa.work_date, sa.route_id, r.ref AS route_ref, r.name AS route_name,
                           pt.id AS pt_id, pt.departure_time, tt.direction
                    FROM shift_assignments sa
                    JOIN shift_assignment_trips sat ON sat.shift_assignment_id = sa.id
                    JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                    JOIN timetables tt ON tt.id = pt.timetable_id
                    JOIN routes r ON r.id = sa.route_id
                    WHERE {' AND '.join(sa_clauses)}
                    ORDER BY sa.work_date ASC, pt.departure_time ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        actual_rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT tr.id, tr.shift_id, tr.planned_trip_id, tr.direction, tr.started_at,
                           sh.shift_assignment_id, sh.route_id, r.ref AS route_ref, r.name AS route_name,
                           (tr.started_at AT TIME ZONE :tz)::date AS trip_date,
                           (tr.started_at AT TIME ZONE :tz)::time AS trip_time
                    FROM trips tr
                    JOIN shifts sh ON sh.id = tr.shift_id
                    JOIN routes r ON r.id = sh.route_id
                    WHERE {' AND '.join(trip_clauses)}
                    ORDER BY tr.started_at ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in planned_rows], [dict(r) for r in actual_rows]

    def query_offline_sync(
        self,
        *,
        from_date: date,
        to_date: date,
        company_id: uuid.UUID | None = None,
    ) -> list[dict[str, Any]]:
        """Lọc giống query_offline_rows: chỉ lượt lên hợp lệ, bỏ VEHICLE_TRANSFER và vé lẻ ca chưa nhận tiền."""
        params: dict[str, object] = {"d1": from_date, "d2": to_date, "tz": self.tz}
        clauses = [
            "(sl.scanned_at AT TIME ZONE :tz)::date BETWEEN :d1 AND :d2",
            self._effective_company_clause("sh", company_id, params),
            "sl.tap = 'ON'",
            "sl.pos_result = 'GREEN'",
            "COALESCE(sl.manual_reason, '') <> 'VEHICLE_TRANSFER'",
            "(sl.method <> 'CASH' OR sh.status IN ('RECONCILED', 'DISCREPANCY'))",
        ]
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT d.id AS device_id, d.name AS device_name,
                           COUNT(sl.id) AS total_scans,
                           COUNT(sl.id) FILTER (WHERE sl.mode = 'OFFLINE') AS offline_scans,
                           AVG(EXTRACT(EPOCH FROM (sl.synced_at - sl.scanned_at)))
                               FILTER (WHERE sl.mode = 'OFFLINE' AND sl.synced_at IS NOT NULL) AS avg_delay_s
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    JOIN devices d ON d.id = sl.device_id
                    WHERE {' AND '.join(clauses)}
                    GROUP BY d.id, d.name
                    ORDER BY offline_scans DESC, total_scans DESC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def query_dashboard(self, *, today: str, prev_week: str, as_of: datetime, prev_as_of: datetime) -> dict[str, object]:
        params: dict[str, object] = {"today": today, "prev": prev_week, "tz": self.tz}
        cond = self._company_clause("s", params)
        group_by = "company" if self.scope.global_access else "route"
        rev_rows = self.query_revenue_rows(date_from=today, date_to=today, group_by=group_by)
        prev_rows = self.query_revenue_rows(date_from=prev_week, date_to=prev_week, group_by=group_by)
        wallet_today = self.query_wallet_revenue_until(target_date=today, cutoff_at=as_of)
        wallet_prev_week = self.query_wallet_revenue_until(target_date=prev_week, cutoff_at=prev_as_of)
        top_routes = self.query_top_routes(today=today, limit=5) if self.scope.global_access else None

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
        if self.scope.role_keys & {"ADMIN", "MANAGER:CENTER_CARE"}:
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
            "compare": {
                "wallet_today": wallet_today,
                "wallet_prev_week": wallet_prev_week,
            },
            "top_routes": top_routes,
            "shift_map": shift_map,
            "open_shifts": sum(int(r["open_shifts"]) for r in open_shift_rows),
            "discrepancy_shifts": sum(int(r["discrepancy_shifts"]) for r in open_shift_rows),
            "rides_by_hour": [{"hour": int(r["hour"]), "rides": int(r["rides"])} for r in rides_by_hour_rows],
            "debt": debt_info,
            "open_review_flags": open_flags,
            "top_offline_route": top_offline_route,
        }

    def query_attention(self, *, today: str) -> dict[str, object]:
        """Số liệu khối Cần xử lý cho Admin; chỉ đọc qua tb_report."""
        params: dict[str, object] = {"today": today, "uid": self.scope.user_id}

        open_sos = int(
            self.db.execute(
                text("SELECT COUNT(*) FROM incidents WHERE status <> 'RESOLVED'")
            ).scalar_one()
        )

        cr_row = (
            self.db.execute(
                text(
                    """
                    SELECT
                        COUNT(*) AS total,
                        COUNT(*) FILTER (
                            WHERE kind NOT IN ('REFUND', 'COMPANY', 'PAYEE')
                              AND (effective_from IS NULL OR effective_from <= CAST(:today AS date))
                        ) AS overdue,
                        COUNT(*) FILTER (
                            WHERE NOT (
                                kind NOT IN ('REFUND', 'COMPANY', 'PAYEE')
                                AND (effective_from IS NULL OR effective_from <= CAST(:today AS date))
                            )
                              AND created_by <> :uid
                        ) AS actionable,
                        MIN(effective_from) FILTER (
                            WHERE kind NOT IN ('REFUND', 'COMPANY', 'PAYEE')
                              AND effective_from > CAST(:today AS date)
                        ) AS nearest_effective_from
                    FROM change_requests
                    WHERE status = 'PENDING'
                    """
                ),
                params,
            )
            .mappings()
            .one()
        )

        # Dữ liệu cũ đang PENDING: mọi Admin (kể cả người tạo) đều xử lý được
        pending_users = int(
            self.db.execute(
                text(
                    """
                    SELECT COUNT(*) FROM users u
                    WHERE u.status = 'PENDING'
                      AND EXISTS (
                          SELECT 1 FROM user_roles ur
                          WHERE ur.user_id = u.id AND ur.role IN ('MANAGER', 'IT', 'ADMIN')
                      )
                    """
                ),
            ).scalar_one()
        )

        # Dữ liệu cũ đang chờ đổi số (loại đề nghị do IT lập cho nhân viên cũ): mọi Admin đều xử lý được
        pending_phone_changes = int(
            self.db.execute(
                text(
                    """
                    SELECT COUNT(*) FROM users u
                    WHERE u.pending_phone IS NOT NULL
                      AND u.status <> 'PENDING'
                      AND EXISTS (
                          SELECT 1 FROM user_roles ur
                          WHERE ur.user_id = u.id AND ur.role IN ('MANAGER', 'IT', 'ADMIN')
                      )
                      AND u.pending_phone_by IS NOT NULL
                      AND EXISTS (
                          SELECT 1 FROM user_roles ur2
                          WHERE ur2.user_id = u.pending_phone_by AND ur2.role = 'ADMIN'
                      )
                    """
                ),
            ).scalar_one()
        )

        discrepancy_shifts = int(
            self.db.execute(
                text("SELECT COUNT(*) FROM shifts WHERE status = 'DISCREPANCY' AND resolved_by IS NULL")
            ).scalar_one()
        )

        open_review_flags = int(
            self.db.execute(text("SELECT COUNT(*) FROM review_flags WHERE status = 'OPEN'")).scalar_one()
        )

        nearest = cr_row["nearest_effective_from"]
        return {
            "open_sos": open_sos,
            "change_requests": {
                "total": int(cr_row["total"]),
                "actionable": int(cr_row["actionable"]),
                "overdue": int(cr_row["overdue"]),
                "nearest_effective_from": nearest.isoformat() if nearest is not None else None,
            },
            "pending_users": pending_users,
            "pending_phone_changes": pending_phone_changes,
            "discrepancy_shifts": discrepancy_shifts,
            "open_review_flags": open_review_flags,
        }

    def query_company_attention(self, *, today: str, now_utc: Any) -> dict[str, object]:
        """Danh sách việc cần xử lý và bộ đếm menu cho Quản lý đơn vị; luôn lọc chặt theo company_id."""
        cid = self.scope.company_id
        uid = self.scope.user_id
        if cid is None:
            return {
                "counts": {"sos": 0, "dispatch": 0, "cash": 0, "payroll": 0, "staff": 0},
                "items": [],
            }
        tz = ZoneInfo(self.tz)
        params: dict[str, object] = {"cid": cid, "today": today, "uid": uid}
        items: list[dict[str, object]] = []

        # 1. SOS mở
        sos_rows = (
            self.db.execute(
                text(
                    """
                    SELECT i.id, i.kind, i.vehicle_plate, i.received_at,
                           r.ref AS route_ref, COALESCE(u.full_name, u.username, '') AS staff_name
                    FROM incidents i
                    LEFT JOIN routes r ON r.id = i.route_id
                    LEFT JOIN shifts s ON s.id = i.shift_id
                    LEFT JOIN users u ON u.id = s.user_id
                    WHERE i.company_id = :cid AND i.status <> 'RESOLVED'
                    ORDER BY i.received_at ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in sos_rows:
            t_vn = r["received_at"].astimezone(tz).strftime("%H:%M")
            parts = [
                f"Tuyến {r['route_ref']}" if r["route_ref"] else None,
                f"xe {r['vehicle_plate']}" if r["vehicle_plate"] else None,
                r["staff_name"] or None,
            ]
            items.append(
                {
                    "id": f"sos:{r['id']}",
                    "kind": "SOS",
                    "urgent": True,
                    "time_label": t_vn,
                    "title": f"Báo động SOS: {', '.join(p for p in parts if p) or 'khẩn cấp'}",
                    "action_label": "Xem báo động",
                    "action_path": "/company/sos",
                    "waiting_other_manager": False,
                }
            )

        # 2. Ca thiếu người (giờ gần nhất trước)
        miss_rows = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.work_date, sa.start_at, sa.vehicle_plate, sa.counter_location,
                           r.ref AS route_ref, COALESCE(u.full_name, u.username) AS user_name
                    FROM shift_assignments sa
                    LEFT JOIN routes r ON r.id = sa.route_id
                    LEFT JOIN users u ON u.id = sa.user_id
                    WHERE sa.company_id = :cid
                      AND sa.work_date >= CAST(:today AS date)
                      AND sa.status = 'NEEDS_REPLACEMENT'
                      AND sa.end_at > now()
                    ORDER BY sa.start_at ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in miss_rows:
            start_vn = r["start_at"].astimezone(tz)
            is_today = r["work_date"].isoformat() == today
            t_vn = start_vn.strftime("%H:%M" if is_today else "%d/%m %H:%M")
            where = (
                f"Ca {r['route_ref']}, xe {r['vehicle_plate']}"
                if r["route_ref"] and r["vehicle_plate"]
                else (f"Ca {r['route_ref']}" if r["route_ref"] else (r["counter_location"] or "Ca quầy"))
            )
            items.append(
                {
                    "id": f"shift-miss:{r['id']}",
                    "kind": "SHIFT_NEEDS_REPLACEMENT",
                    "urgent": True,
                    "time_label": t_vn,
                    "title": f"{where} thiếu người",
                    "action_label": "Chọn người thay",
                    "action_path": f"/company/dispatch?date={r['work_date'].isoformat()}&shift={r['id']}",
                    "waiting_other_manager": False,
                }
            )

        # 3. Máy chờ duyệt khẩn cấp
        dev_rows = (
            self.db.execute(
                text(
                    """
                    SELECT d.id, d.kind, d.pairing_code, d.enrolled_at,
                           COALESCE(u.full_name, u.username) AS user_name
                    FROM devices d
                    LEFT JOIN users u ON u.id = d.enrolled_by_user_id
                    WHERE d.company_id = :cid AND d.status = 'PENDING'
                    ORDER BY d.enrolled_at ASC NULLS LAST
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        kind_labels = {"POS": "Máy POS", "EXIT_READER": "Đầu đọc cửa ra", "COUNTER": "Máy quầy"}
        for r in dev_rows:
            t_vn = r["enrolled_at"].astimezone(tz).strftime("%H:%M") if r["enrolled_at"] else "Chờ duyệt"
            who = f" ({r['user_name']})" if r["user_name"] else ""
            code = f" mã {r['pairing_code']}" if r["pairing_code"] else ""
            items.append(
                {
                    "id": f"dev:{r['id']}",
                    "kind": "PENDING_DEVICE",
                    "urgent": False,
                    "time_label": t_vn,
                    "title": f"{kind_labels.get(r['kind'], 'Thiết bị')}{code}{who} chờ duyệt",
                    "action_label": "Duyệt khẩn cấp",
                    "action_path": f"/company/devices/{r['id']}/approve",
                    "waiting_other_manager": False,
                }
            )

        # 4. Tiền quá hạn nộp (> 12 giờ từ lúc kết ca)
        overdue_rows = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.user_id, s.closed_at,
                           COALESCE(u.full_name, u.username, '') AS user_name
                    FROM shifts s
                    JOIN users u ON u.id = s.user_id
                    WHERE s.company_id = :cid
                      AND s.status = 'CLOSED'
                      AND s.closed_at < now() - INTERVAL '12 hours'
                    ORDER BY s.closed_at ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in overdue_rows:
            over_h = max(1, int((now_utc - r["closed_at"]).total_seconds() // 3600) - 12)
            wait_other = r["user_id"] == uid
            items.append(
                {
                    "id": f"cash-overdue:{r['id']}",
                    "kind": "OVERDUE_CASH",
                    "urgent": True,
                    "time_label": f"Quá hạn {over_h} giờ",
                    "title": f"{r['user_name']} chưa nộp tiền ca",
                    "action_label": None if wait_other else "Nhận tiền",
                    "action_path": None if wait_other else f"/company/shifts/{r['id']}/receive-cash",
                    "waiting_other_manager": wait_other,
                }
            )

        # 5. Ca lệch chưa xử lý
        disc_rows = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.slip_code, s.user_id, s.received_by, s.force_closed_by, s.opened_at,
                           COALESCE(u.full_name, u.username, '') AS user_name
                    FROM shifts s
                    JOIN users u ON u.id = s.user_id
                    WHERE s.company_id = :cid
                      AND s.status = 'DISCREPANCY'
                      AND s.resolved_by IS NULL
                    ORDER BY s.opened_at DESC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in disc_rows:
            wait_other = uid in (r["user_id"], r["received_by"], r["force_closed_by"])
            t_vn = r["opened_at"].astimezone(tz).strftime("%d/%m")
            items.append(
                {
                    "id": f"disc:{r['id']}",
                    "kind": "DISCREPANCY_SHIFT",
                    "urgent": False,
                    "time_label": t_vn,
                    "title": f"Ca lệch tiền của {r['user_name']} ({r['slip_code'] or 'chưa có mã'})",
                    "action_label": None if wait_other else "Xử lý lệch",
                    "action_path": None if wait_other else "/company/shifts",
                    "waiting_other_manager": wait_other,
                }
            )

        # 6. Đơn nghỉ chờ duyệt
        abs_rows = (
            self.db.execute(
                text(
                    """
                    SELECT ab.id, ab.urgent, ab.from_date, ab.to_date,
                           COALESCE(u.full_name, u.username, '') AS user_name
                    FROM staff_absences ab
                    JOIN users u ON u.id = ab.user_id
                    WHERE ab.company_id = :cid AND ab.status = 'PENDING'
                    ORDER BY ab.urgent DESC, ab.created_at ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in abs_rows:
            items.append(
                {
                    "id": f"abs:{r['id']}",
                    "kind": "PENDING_ABSENCE",
                    "urgent": bool(r["urgent"]),
                    "time_label": "Gấp" if r["urgent"] else r["from_date"].strftime("%d/%m"),
                    "title": f"Đơn nghỉ{' gấp' if r['urgent'] else ''} của {r['user_name']}",
                    "action_label": "Xem đơn",
                    "action_path": "/company/absences",
                    "waiting_other_manager": False,
                }
            )

        # 7. Khoản lương chờ duyệt
        adj_rows = (
            self.db.execute(
                text(
                    """
                    SELECT pa.id, pa.kind, pa.amount, pa.month, pa.created_by,
                           COALESCE(u.full_name, u.username, '') AS user_name
                    FROM pay_adjustments pa
                    JOIN users u ON u.id = pa.user_id
                    WHERE pa.company_id = :cid AND pa.status = 'PENDING'
                    ORDER BY pa.created_at ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        payroll_for_me = 0
        for r in adj_rows:
            wait_other = r["created_by"] == uid
            if not wait_other:
                payroll_for_me += 1
            amt_txt = f"{abs(int(r['amount'])):,}đ".replace(",", ".")
            sign = "-" if int(r["amount"]) < 0 else "+"
            items.append(
                {
                    "id": f"pay-adj:{r['id']}",
                    "kind": "PENDING_PAY_ADJUSTMENT",
                    "urgent": False,
                    "time_label": r["month"].strftime("%m/%Y"),
                    "title": f"Khoản lương {sign}{amt_txt} của {r['user_name']} chờ duyệt",
                    "action_label": None if wait_other else "Xem khoản",
                    "action_path": None if wait_other else "/company/payroll",
                    "waiting_other_manager": wait_other,
                }
            )

        # 8. Đổi số điện thoại nhân viên chờ xác nhận
        phone_rows = (
            self.db.execute(
                text(
                    """
                    SELECT u.id, COALESCE(u.full_name, u.username, '') AS user_name
                    FROM users u
                    WHERE u.company_id = :cid
                      AND u.pending_phone IS NOT NULL
                      AND u.status <> 'PENDING'
                      AND EXISTS (
                          SELECT 1 FROM user_roles ur
                          WHERE ur.user_id = u.id AND ur.role IN ('CREW', 'CASHIER')
                      )
                    ORDER BY u.pending_phone_requested_at ASC NULLS LAST
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in phone_rows:
            items.append(
                {
                    "id": f"phone:{r['id']}",
                    "kind": "PENDING_PHONE_CHANGE",
                    "urgent": False,
                    "time_label": "Đổi số",
                    "title": f"Xác nhận đổi số điện thoại của {r['user_name']}",
                    "action_label": "Xác nhận",
                    "action_path": f"/company/staff/{r['id']}",
                    "waiting_other_manager": False,
                }
            )

        # 9. Phản ánh dịch vụ chưa trả lời
        fb_rows = (
            self.db.execute(
                text(
                    """
                    SELECT f.id, f.number, f.occurred_at, r.ref AS route_ref
                    FROM service_feedback f
                    LEFT JOIN routes r ON r.id = f.route_id
                    WHERE f.company_id = :cid AND f.status = 'OPEN'
                    ORDER BY f.occurred_at DESC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in fb_rows:
            t_vn = r["occurred_at"].astimezone(tz).strftime("%d/%m")
            rt = f" tuyến {r['route_ref']}" if r["route_ref"] else ""
            items.append(
                {
                    "id": f"fb:{r['id']}",
                    "kind": "OPEN_FEEDBACK",
                    "urgent": False,
                    "time_label": t_vn,
                    "title": f"Phản ánh #{r['number']}{rt} chưa trả lời",
                    "action_label": "Trả lời",
                    "action_path": "/company/feedback",
                    "waiting_other_manager": False,
                }
            )

        # 10. Ca bị Trung tâm kết luận vi phạm, chưa bấm "Đã xem"
        viol_rows = (
            self.db.execute(
                text(
                    """
                    SELECT rf.id, rf.reviewed_at, rf.conclusion,
                           s.slip_code, r.ref AS route_ref,
                           COALESCE(u.full_name, u.username, '') AS staff_name
                    FROM review_flags rf
                    JOIN shifts s ON s.id = rf.target_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN users u ON u.id = s.user_id
                    WHERE rf.target_type = 'SHIFT'
                      AND rf.status = 'CONFIRMED'
                      AND rf.company_seen_at IS NULL
                      AND s.company_id = :cid
                    ORDER BY rf.reviewed_at DESC NULLS LAST, rf.created_at DESC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        for r in viol_rows:
            t_vn = (r["reviewed_at"] or now_utc).astimezone(tz).strftime("%d/%m")
            parts = [
                f"ca {r['slip_code']}" if r["slip_code"] else "ca làm việc",
                f"tuyến {r['route_ref']}" if r["route_ref"] else None,
                r["staff_name"] or None,
            ]
            items.append(
                {
                    "id": f"shift-viol:{r['id']}",
                    "kind": "SHIFT_VIOLATION",
                    "flag_id": str(r["id"]),
                    "urgent": True,
                    "time_label": t_vn,
                    "title": f"Trung tâm kết luận vi phạm: {', '.join(p for p in parts if p)}",
                    "action_label": "Đã xem",
                    "action_path": None,
                    "waiting_other_manager": False,
                }
            )

        return {
            "counts": {
                "sos": len(sos_rows),
                "dispatch": len(miss_rows) + len(abs_rows),
                "cash": len(disc_rows) + len(overdue_rows),
                "payroll": payroll_for_me,
                "staff": len(phone_rows),
            },
            "items": items,
        }

    def query_debt_aging(self, *, as_of_date: str) -> list[dict[str, object]]:
        """Phân tích tuổi nợ gộp theo các mốc 0–7, 8–30, 31–90, >90 ngày (không trả PII)."""
        params: dict[str, object] = {"as_of": as_of_date, "tz": self.tz}
        cond = self._company_clause("s", params)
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
                        SELECT
                            d.wallet_id,
                            d.debt - LEAST(d.debt, GREATEST(0, COALESCE(p.paid, 0) - (d.cum - d.debt))) AS unpaid,
                            GREATEST(0, (CAST(:as_of AS date) - (d.created_at AT TIME ZONE :tz)::date)) AS age_days
                        FROM debts d
                        JOIN shifts s ON s.id = d.shift_id
                        LEFT JOIN repaid p ON p.wallet_id = d.wallet_id
                        WHERE {cond}
                    ),
                    bucketed AS (
                        SELECT
                            wallet_id,
                            unpaid,
                            CASE
                                WHEN age_days <= 7 THEN '0_7'
                                WHEN age_days <= 30 THEN '8_30'
                                WHEN age_days <= 90 THEN '31_90'
                                ELSE 'OVER_90'
                            END AS bucket
                        FROM alloc
                        WHERE unpaid > 0
                    )
                    SELECT
                        bucket,
                        COUNT(DISTINCT wallet_id) AS accounts,
                        COALESCE(SUM(unpaid), 0) AS outstanding
                    FROM bucketed
                    GROUP BY bucket
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def query_complaints_ride_count(self, *, from_date: date, to_date: date) -> int:
        """Đếm tổng lượt lên xe hợp lệ trong kỳ để tính tỷ lệ khiếu nại."""
        count = self.db.execute(
            text(
                """
                SELECT COUNT(*)
                FROM scan_logs
                WHERE tap = 'ON'
                  AND pos_result = 'GREEN'
                  AND (scanned_at AT TIME ZONE :tz)::date BETWEEN :d1 AND :d2
                """
            ),
            {"d1": from_date, "d2": to_date, "tz": self.tz},
        ).scalar()
        return int(count or 0)

    def query_complaints_report(self, *, from_date: date, to_date: date) -> list[dict[str, Any]]:
        """Thống kê khiếu nại và số tiền hoàn theo lý do (không trả thông tin cá nhân)."""
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT
                        c.reason,
                        COUNT(*) AS total,
                        COUNT(*) FILTER (WHERE c.status = 'OPEN') AS open_count,
                        COUNT(*) FILTER (WHERE c.status = 'WAITING_ADMIN') AS waiting_admin,
                        COUNT(*) FILTER (WHERE c.status = 'ACCEPTED') AS accepted,
                        COUNT(*) FILTER (WHERE c.status = 'REJECTED') AS rejected,
                        COUNT(*) FILTER (
                            WHERE c.status IN ('OPEN', 'WAITING_ADMIN')
                              AND c.due_at IS NOT NULL
                              AND c.due_at < now()
                        ) AS overdue,
                        COALESCE(SUM(c.refund_amount) FILTER (WHERE c.status = 'ACCEPTED'), 0) AS refunded_amount
                    FROM complaints c
                    WHERE (c.created_at AT TIME ZONE :tz)::date BETWEEN :d1 AND :d2
                    GROUP BY c.reason
                    ORDER BY c.reason ASC
                    """
                ),
                {"d1": from_date, "d2": to_date, "tz": self.tz},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def query_service_quality_report(
        self,
        *,
        from_date: date,
        to_date: date,
        company_id: uuid.UUID | None = None,
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Số liệu tổng hợp phản ánh dịch vụ và lượt vi phạm theo đơn vị, tuyến; không lộ nội dung hay người gửi."""
        fb_params: dict[str, object] = {"d1": from_date, "d2": to_date, "tz": self.tz}
        fb_cond = "1=1"
        if company_id is not None:
            fb_params["cid"] = company_id
            fb_cond = "sf.company_id = :cid"

        feedback_rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT
                        sf.company_id,
                        tc.name AS company_name,
                        sf.route_id,
                        r.ref AS route_ref,
                        r.name AS route_name,
                        COUNT(*) AS total_feedback,
                        COUNT(*) FILTER (WHERE sf.status = 'OPEN') AS open_feedback,
                        COUNT(*) FILTER (WHERE sf.kind = 'ATTITUDE') AS attitude,
                        COUNT(*) FILTER (WHERE sf.kind = 'SKIPPED_STOP') AS skipped_stop,
                        COUNT(*) FILTER (WHERE sf.kind = 'LOST_ITEM') AS lost_item,
                        COUNT(*) FILTER (WHERE sf.kind = 'OTHER') AS other_kind
                    FROM service_feedback sf
                    JOIN transport_companies tc ON tc.id = sf.company_id
                    JOIN routes r ON r.id = sf.route_id
                    WHERE (sf.occurred_at AT TIME ZONE :tz)::date BETWEEN :d1 AND :d2
                      AND {fb_cond}
                    GROUP BY sf.company_id, tc.name, sf.route_id, r.ref, r.name
                    ORDER BY tc.name ASC, r.ref ASC
                    """
                ),
                fb_params,
            )
            .mappings()
            .all()
        )

        rf_params: dict[str, object] = {"d1": from_date, "d2": to_date, "tz": self.tz}
        rf_cond = "1=1"
        if company_id is not None:
            rf_params["cid"] = company_id
            rf_cond = "rf.company_id = :cid"

        violation_rows = (
            self.db.execute(
                text(
                    f"""
                    WITH resolved_flags AS (
                        SELECT
                            rf.id,
                            COALESCE(sh_scan.company_id, sh_direct.company_id, dev.company_id) AS company_id,
                            COALESCE(sh_scan.route_id, sh_direct.route_id) AS route_id
                        FROM review_flags rf
                        LEFT JOIN scan_logs sl ON sl.id = rf.scan_log_id
                        LEFT JOIN trips t ON t.id = sl.trip_id
                        LEFT JOIN shifts sh_scan ON sh_scan.id = t.shift_id
                        LEFT JOIN shifts sh_direct ON rf.target_type = 'SHIFT' AND sh_direct.id = rf.target_id
                        LEFT JOIN devices dev ON rf.target_type = 'DEVICE' AND dev.id = rf.target_id
                        WHERE rf.status = 'CONFIRMED'
                          -- Gian lận của khách (thẻ, tài khoản, mã trẻ em) không phải lỗi của đơn vị
                          AND rf.target_type IN ('DEVICE', 'SHIFT')
                          AND (rf.created_at AT TIME ZONE :tz)::date BETWEEN :d1 AND :d2
                    )
                    SELECT
                        rf.company_id,
                        tc.name AS company_name,
                        rf.route_id,
                        r.ref AS route_ref,
                        r.name AS route_name,
                        COUNT(*) AS confirmed_violations
                    FROM resolved_flags rf
                    LEFT JOIN transport_companies tc ON tc.id = rf.company_id
                    LEFT JOIN routes r ON r.id = rf.route_id
                    WHERE {rf_cond}
                    GROUP BY rf.company_id, tc.name, rf.route_id, r.ref, r.name
                    ORDER BY tc.name ASC NULLS LAST, r.ref ASC NULLS LAST
                    """
                ),
                rf_params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in feedback_rows], [dict(r) for r in violation_rows]

    def query_center_attention(
        self,
        *,
        today: str,
        now_utc: datetime,
        include_ops: bool,
        include_care: bool,
        missed_routes: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Danh sách việc cần xử lý cho Trung tâm theo phạm vi; không trả tên, SĐT hay nội dung phản ánh."""
        tz = ZoneInfo(self.tz)
        today_d = date.fromisoformat(today)

        sos_rows = (
            self.db.execute(
                text(
                    """
                    SELECT i.id, i.kind, i.vehicle_plate, i.received_at, r.ref AS route_ref
                    FROM incidents i
                    LEFT JOIN routes r ON r.id = i.route_id
                    WHERE i.status <> 'RESOLVED'
                    ORDER BY i.received_at ASC
                    """
                )
            )
            .mappings()
            .all()
        )

        def _sos_items() -> list[dict[str, Any]]:
            out: list[dict[str, Any]] = []
            for r in sos_rows:
                t_vn = r["received_at"].astimezone(tz).strftime("%H:%M")
                parts = [
                    f"Tuyến {r['route_ref']}" if r["route_ref"] else None,
                    f"xe {r['vehicle_plate']}" if r["vehicle_plate"] else None,
                ]
                out.append(
                    {
                        "id": f"sos:{r['id']}",
                        "kind": "SOS",
                        "urgent": True,
                        "due_at": None,
                        "time_label": t_vn,
                        "title": f"Báo động SOS: {', '.join(p for p in parts if p) or 'khẩn cấp'}",
                        "action_label": "Xem báo động",
                        "action_path": "/center/sos",
                    }
                )
            return out

        ops_block: dict[str, Any] | None = None
        if include_ops:
            ops_items: list[dict[str, Any]] = _sos_items()

            # 1. Đơn vị đang tạm ngừng
            susp_rows = (
                self.db.execute(
                    text(
                        """
                        SELECT id, name
                        FROM transport_companies
                        WHERE status = 'SUSPENDED'
                        ORDER BY name ASC
                        """
                    )
                )
                .mappings()
                .all()
            )
            for r in susp_rows:
                ops_items.append(
                    {
                        "id": f"comp-susp:{r['id']}",
                        "kind": "COMPANY_SUSPENDED",
                        "urgent": True,
                        "due_at": None,
                        "time_label": "Tạm ngừng",
                        "title": f"Đơn vị {r['name']} đang tạm ngừng",
                        "action_label": "Xem đơn vị",
                        "action_path": "/center/companies",
                    }
                )

            # 2. Hợp đồng còn 90 / 30 ngày
            exp_cutoff = today_d + timedelta(days=90)
            contract_rows = (
                self.db.execute(
                    text(
                        """
                        SELECT cc.id, cc.contract_no, cc.ends_on, tc.name AS company_name
                        FROM company_contracts cc
                        JOIN transport_companies tc ON tc.id = cc.company_id
                        WHERE tc.status IN ('ACTIVE', 'PENDING')
                          AND cc.ends_on >= :today
                          AND cc.ends_on <= :cutoff
                          -- Mọi tuyến đã có hợp đồng nối tiếp (đơn vị nào cũng được) thì không nhắc nữa
                          AND (
                              NOT EXISTS (SELECT 1 FROM contract_routes cr WHERE cr.contract_id = cc.id)
                              OR EXISTS (
                                  SELECT 1 FROM contract_routes cr
                                  WHERE cr.contract_id = cc.id AND cr.valid_to = cc.ends_on
                                    AND NOT EXISTS (
                                        SELECT 1 FROM contract_routes nx
                                        WHERE nx.route_id = cr.route_id AND nx.valid_from = cr.valid_to + 1
                                    )
                              )
                          )
                        ORDER BY cc.ends_on ASC
                        """
                    ),
                    {"today": today_d, "cutoff": exp_cutoff},
                )
                .mappings()
                .all()
            )
            for r in contract_rows:
                days_left = (r["ends_on"] - today_d).days
                ops_items.append(
                    {
                        "id": f"contract-exp:{r['id']}",
                        "kind": "CONTRACT_EXPIRING",
                        "urgent": days_left <= 30,
                        "due_at": r["ends_on"].isoformat(),
                        "time_label": "Hết hạn hôm nay" if days_left == 0 else f"Còn {days_left} ngày",
                        "title": f"Hợp đồng {r['contract_no']} ({r['company_name']}) sắp hết hạn",
                        "action_label": "Xem đơn vị",
                        "action_path": "/center/companies",
                    }
                )

            # 3. Tuyến bỏ chuyến hôm nay
            missed_list = [m for m in (missed_routes or []) if int(m.get("missed", 0)) > 0]
            for m in missed_list:
                cnt = int(m["missed"])
                ops_items.append(
                    {
                        "id": f"missed:{m['route_id']}",
                        "kind": "ROUTE_MISSED_TRIPS",
                        "urgent": True,
                        "due_at": today,
                        "time_label": f"Bỏ {cnt} chuyến",
                        "title": f"Tuyến {m['ref']} bỏ {cnt} chuyến hôm nay",
                        "action_label": "Xem báo cáo",
                        "action_path": "/center/reports?tab=adherence",
                    }
                )

            # 4. Yêu cầu bị Admin từ chối hoặc quá ngày hiệu lực (loại trừ REFUND)
            cr_kind_label = {
                "FARE": "đổi giá vé",
                "POLICY": "đổi chính sách",
                "ROUTE": "đổi tuyến",
                "COMPANY": "đơn vị vận tải",
                "PAYEE": "tài khoản nhận tiền",
            }
            cr_path = {
                "FARE": "/center/fares",
                "POLICY": "/center/fares",
                "ROUTE": "/center/routes",
                "COMPANY": "/center/companies",
                "PAYEE": "/center/payee-account",
            }
            overdue_cr = (
                self.db.execute(
                    text(
                        """
                        SELECT id, kind, effective_from
                        FROM change_requests
                        WHERE status = 'PENDING'
                          AND kind IN ('FARE', 'POLICY', 'ROUTE')
                          AND (effective_from IS NULL OR effective_from <= :today)
                        ORDER BY effective_from ASC NULLS FIRST, created_at ASC
                        LIMIT 20
                        """
                    ),
                    {"today": today_d},
                )
                .mappings()
                .all()
            )
            for r in overdue_cr:
                k = str(r["kind"])
                ops_items.append(
                    {
                        "id": f"cr-overdue:{r['id']}",
                        "kind": "CHANGE_REQUEST_OVERDUE",
                        "urgent": True,
                        "due_at": r["effective_from"].isoformat() if r["effective_from"] else None,
                        "time_label": "Quá hạn hiệu lực",
                        "title": f"Yêu cầu {cr_kind_label.get(k, 'thay đổi')} quá ngày hiệu lực",
                        "action_label": "Xem yêu cầu",
                        "action_path": cr_path.get(k, "/center/fares"),
                    }
                )

            rejected_cr = (
                self.db.execute(
                    text(
                        """
                        SELECT cr.id, cr.kind, cr.reviewed_at
                        FROM change_requests cr
                        WHERE cr.status = 'REJECTED'
                          AND cr.kind IN ('FARE', 'POLICY', 'ROUTE', 'COMPANY', 'PAYEE')
                          -- Đã soạn lại cùng mục hoặc quá 14 ngày thì không nhắc nữa
                          AND cr.reviewed_at >= :now - interval '14 days'
                          AND NOT EXISTS (
                              SELECT 1 FROM change_requests nx
                              WHERE nx.target_key = cr.target_key AND nx.created_at > cr.created_at
                                AND nx.status <> 'CANCELLED'
                          )
                        ORDER BY cr.reviewed_at DESC, cr.created_at DESC
                        LIMIT 20
                        """
                    ),
                    {"now": now_utc},
                )
                .mappings()
                .all()
            )
            for r in rejected_cr:
                k = str(r["kind"])
                ops_items.append(
                    {
                        "id": f"cr-rejected:{r['id']}",
                        "kind": "CHANGE_REQUEST_REJECTED",
                        "urgent": False,
                        "due_at": None,
                        "time_label": "Admin từ chối",
                        "title": f"Yêu cầu {cr_kind_label.get(k, 'thay đổi')} bị Admin từ chối",
                        "action_label": "Xem lại",
                        "action_path": cr_path.get(k, "/center/fares"),
                    }
                )

            # 4b. Việc Vé và khách hàng chuyển sang (chỉ hiện số khiếu nại, tuyến, loại — không lộ PII)
            ref_rows = (
                self.db.execute(
                    text(
                        """
                        SELECT op.id, op.kind, op.created_at, c.number AS complaint_number, r.ref AS route_ref
                        FROM ops_referrals op
                        JOIN complaints c ON c.id = op.complaint_id
                        JOIN routes r ON r.id = op.route_id
                        WHERE op.status = 'OPEN'
                        ORDER BY op.created_at ASC
                        LIMIT 20
                        """
                    )
                )
                .mappings()
                .all()
            )
            ref_kind_vi = {"FARE": "giá vé", "STOP": "trạm", "SCHEDULE": "lịch chạy"}
            for r in ref_rows:
                t_vn = r["created_at"].astimezone(tz).strftime("%d/%m")
                ops_items.append(
                    {
                        "id": f"ops-ref:{r['id']}",
                        "kind": "OPS_REFERRAL",
                        "urgent": False,
                        "due_at": None,
                        "time_label": t_vn,
                        "title": f"Khiếu nại #{r['complaint_number']} chuyển xác minh {ref_kind_vi.get(r['kind'], 'tuyến')} tuyến {r['route_ref']}",
                        "action_label": "Trả lời",
                        "action_path": "/center/ops-referrals",
                    }
                )

            # 5. Ca lệch chưa xử lý (chỉ xem, không lộ tên nhân viên)
            disc_total = int(
                self.db.execute(
                    text("SELECT COUNT(*) FROM shifts WHERE status = 'DISCREPANCY' AND resolved_by IS NULL")
                ).scalar_one()
            )
            disc_rows = (
                self.db.execute(
                    text(
                        """
                        SELECT s.id, s.slip_code, s.opened_at, tc.name AS company_name
                        FROM shifts s
                        LEFT JOIN transport_companies tc ON tc.id = s.company_id
                        WHERE s.status = 'DISCREPANCY'
                          AND s.resolved_by IS NULL
                        ORDER BY s.opened_at DESC
                        LIMIT 20
                        """
                    )
                )
                .mappings()
                .all()
            )
            for r in disc_rows:
                t_vn = r["opened_at"].astimezone(tz).strftime("%d/%m")
                slip = f" {r['slip_code']}" if r["slip_code"] else ""
                comp = f" ({r['company_name']})" if r["company_name"] else ""
                ops_items.append(
                    {
                        "id": f"disc:{r['id']}",
                        "kind": "DISCREPANCY_SHIFT",
                        "urgent": False,
                        "due_at": None,
                        "time_label": t_vn,
                        "title": f"Ca lệch tiền{slip}{comp} chưa xử lý",
                        "action_label": "Xem báo cáo",
                        "action_path": "/center/reports?tab=reconciliation",
                    }
                )

            # Gấp trước; cùng mức thì theo thứ tự việc ở đây (sort giữ thứ tự đã truy vấn)
            ops_rank = {
                "SOS": 0,
                "ROUTE_MISSED_TRIPS": 1,
                "CHANGE_REQUEST_OVERDUE": 2,
                "CONTRACT_EXPIRING": 3,
                "COMPANY_SUSPENDED": 4,
                "OPS_REFERRAL": 5,
                "CHANGE_REQUEST_REJECTED": 6,
                "DISCREPANCY_SHIFT": 7,
            }
            ops_items.sort(key=lambda i: (not i["urgent"], ops_rank[i["kind"]]))

            ops_block = {
                "counts": {
                    "sos": len(sos_rows),
                    "companies": len(susp_rows) + len(contract_rows),
                    "routes": len(missed_list),
                    "requests": len(overdue_cr) + len(rejected_cr),
                    "referrals": len(ref_rows),
                    "discrepancy_shifts": disc_total,
                },
                "items": ops_items,
            }

        care_block: dict[str, Any] | None = None
        if include_care:
            care_items: list[dict[str, Any]] = _sos_items()

            # 1. Khiếu nại quá hạn hoặc còn dưới 24 giờ (không lộ tên, SĐT, nội dung)
            open_complaints_count = int(
                self.db.execute(
                    text("SELECT COUNT(*) FROM complaints WHERE status = 'OPEN'")
                ).scalar_one()
            )
            soon_cutoff = now_utc + timedelta(hours=24)
            urgent_complaints = (
                self.db.execute(
                    text(
                        """
                        SELECT id, number, due_at
                        FROM complaints
                        WHERE status = 'OPEN'
                          AND due_at IS NOT NULL
                          AND due_at <= :cutoff
                        ORDER BY due_at ASC
                        LIMIT 20
                        """
                    ),
                    {"cutoff": soon_cutoff},
                )
                .mappings()
                .all()
            )
            for r in urgent_complaints:
                due_at = r["due_at"]
                if due_at < now_utc:
                    over_h = max(1, int((now_utc - due_at).total_seconds() // 3600))
                    care_items.append(
                        {
                            "id": f"comp-overdue:{r['id']}",
                            "kind": "COMPLAINT_OVERDUE",
                            "urgent": True,
                            "due_at": due_at.isoformat(),
                            "time_label": f"Quá {over_h} giờ",
                            "title": f"Khiếu nại #{r['number']} quá hạn xử lý",
                            "action_label": "Xử lý",
                            "action_path": "/center/complaints",
                        }
                    )
                else:
                    left_h = max(1, int((due_at - now_utc).total_seconds() // 3600))
                    care_items.append(
                        {
                            "id": f"comp-soon:{r['id']}",
                            "kind": "COMPLAINT_DUE_SOON",
                            "urgent": True,
                            "due_at": due_at.isoformat(),
                            "time_label": f"Còn {left_h} giờ",
                            "title": f"Khiếu nại #{r['number']} sắp đến hạn",
                            "action_label": "Xử lý",
                            "action_path": "/center/complaints",
                        }
                    )

            # 1b. Khoản hoàn bị Admin trả lại (khiếu nại về OPEN, CR gần nhất REJECTED)
            returned_complaints = (
                self.db.execute(
                    text(
                        """
                        SELECT c.id, c.number, c.due_at
                        FROM complaints c
                        JOIN LATERAL (
                            SELECT cr.status, cr.reviewed_at
                            FROM change_requests cr
                            WHERE cr.complaint_id = c.id AND cr.kind = 'REFUND'
                            ORDER BY cr.created_at DESC
                            LIMIT 1
                        ) lcr ON TRUE
                        WHERE c.status = 'OPEN'
                          AND lcr.status = 'REJECTED'
                        ORDER BY lcr.reviewed_at DESC NULLS LAST, c.due_at ASC NULLS LAST
                        LIMIT 20
                        """
                    )
                )
                .mappings()
                .all()
            )
            # Một khiếu nại chỉ một dòng: đã có "Admin trả lại" thì bỏ dòng quá hạn, sắp đến hạn
            returned_ids = {str(r["id"]) for r in returned_complaints}
            care_items = [
                i
                for i in care_items
                if not (i["kind"] in ("COMPLAINT_OVERDUE", "COMPLAINT_DUE_SOON") and i["id"].split(":")[1] in returned_ids)
            ]
            for r in returned_complaints:
                overdue = r["due_at"] is not None and r["due_at"] < now_utc
                care_items.append(
                    {
                        "id": f"comp-returned:{r['id']}",
                        "kind": "REFUND_RETURNED",
                        "urgent": True,
                        "due_at": r["due_at"].isoformat() if r["due_at"] else None,
                        "time_label": (
                            f"Quá {max(1, int((now_utc - r['due_at']).total_seconds() // 3600))} giờ"
                            if overdue
                            else "Admin trả lại"
                        ),
                        "title": f"Khiếu nại #{r['number']}: Admin trả lại khoản hoàn",
                        "action_label": "Sửa",
                        "action_path": f"/center/complaints/{r['id']}",
                    }
                )

            # 1c. Câu trả lời của Khai thác cho khiếu nại đang OPEN
            answered_refs = (
                self.db.execute(
                    text(
                        """
                        SELECT op.id, op.complaint_id, op.answered_at, c.number AS complaint_number, r.ref AS route_ref
                        FROM ops_referrals op
                        JOIN complaints c ON c.id = op.complaint_id
                        JOIN routes r ON r.id = op.route_id
                        WHERE op.status = 'ANSWERED' AND c.status = 'OPEN'
                        ORDER BY op.answered_at DESC NULLS LAST
                        LIMIT 20
                        """
                    )
                )
                .mappings()
                .all()
            )
            for r in answered_refs:
                t_vn = (r["answered_at"] or now_utc).astimezone(tz).strftime("%d/%m")
                care_items.append(
                    {
                        "id": f"ops-ans:{r['id']}",
                        "kind": "OPS_REFERRAL_ANSWERED",
                        "urgent": False,
                        "due_at": None,
                        "time_label": t_vn,
                        "title": f"Khai thác đã trả lời khiếu nại #{r['complaint_number']} (tuyến {r['route_ref']})",
                        "action_label": "Xem trả lời",
                        "action_path": f"/center/complaints/{r['complaint_id']}",
                    }
                )

            # 2. Hồ sơ HSSV chờ duyệt (gộp theo số lượng, không lộ tên/SĐT)
            conc_row = (
                self.db.execute(
                    text(
                        """
                        SELECT COUNT(*) AS cnt, MIN(created_at) AS oldest
                        FROM card_applications
                        WHERE status = 'SUBMITTED'
                        """
                    )
                )
                .mappings()
                .one()
            )
            conc_cnt = int(conc_row["cnt"])
            if conc_cnt > 0:
                care_items.append(
                    {
                        "id": "concessions:pending",
                        "kind": "PENDING_CONCESSION",
                        "urgent": False,
                        "due_at": conc_row["oldest"].isoformat() if conc_row["oldest"] else None,
                        "time_label": f"{conc_cnt} hồ sơ",
                        "title": f"{conc_cnt} hồ sơ ưu đãi HSSV chờ duyệt",
                        "action_label": "Duyệt hồ sơ",
                        "action_path": "/center/concessions",
                    }
                )

            # 3. Hồ sơ CCCD chờ duyệt (gộp theo số lượng, không lộ tên/SĐT)
            ekyc_row = (
                self.db.execute(
                    text(
                        """
                        SELECT COUNT(*) AS cnt, MIN(COALESCE(ekyc_submitted_at, created_at)) AS oldest
                        FROM users
                        WHERE ekyc_status = 'PENDING_REVIEW'
                        """
                    )
                )
                .mappings()
                .one()
            )
            ekyc_cnt = int(ekyc_row["cnt"])
            if ekyc_cnt > 0:
                care_items.append(
                    {
                        "id": "ekyc:pending",
                        "kind": "PENDING_EKYC",
                        "urgent": False,
                        "due_at": ekyc_row["oldest"].isoformat() if ekyc_row["oldest"] else None,
                        "time_label": f"{ekyc_cnt} hồ sơ",
                        "title": f"{ekyc_cnt} hồ sơ CCCD chờ duyệt",
                        "action_label": "Duyệt CCCD",
                        "action_path": "/center/ekyc",
                    }
                )

            # 4. Lượt nghi vấn chờ xem (không lộ tên/SĐT)
            flag_total = int(
                self.db.execute(text("SELECT COUNT(*) FROM review_flags WHERE status = 'OPEN'")).scalar_one()
            )
            flag_rows = (
                self.db.execute(
                    text(
                        """
                        SELECT id, kind, created_at
                        FROM review_flags
                        WHERE status = 'OPEN'
                        ORDER BY created_at ASC
                        LIMIT 20
                        """
                    )
                )
                .mappings()
                .all()
            )
            flag_kind_labels = {
                "CARD_TWO_BUSES": "Nghi vấn một thẻ trên hai xe",
                "QR_TWO_BUSES": "Nghi vấn một mã QR trên hai xe",
                "CCCD_TWO_BUSES": "Nghi vấn một CCCD trên hai xe",
                "CHILD_TWO_BUSES": "Nghi vấn một mã trẻ em trên hai xe",
                "CHILD_OVER_LIMIT": "Nghi vấn lượt trẻ em vượt giới hạn",
                "MANUAL_HIGH": "Nghi vấn lượt thủ công cao bất thường",
                "CHAIN_GAP": "Nghi vấn thiếu lượt trong chuỗi ghi",
                "EXIT_NOT_ON_ROUTE": "Nghi vấn xác nhận xuống sai trạm",
                "MOCK_LOCATION": "Nghi vấn vị trí giả lập khi xuống xe",
            }
            for r in flag_rows:
                t_vn = r["created_at"].astimezone(tz).strftime("%d/%m")
                care_items.append(
                    {
                        "id": f"flag:{r['id']}",
                        "kind": "OPEN_REVIEW_FLAG",
                        "urgent": False,
                        "due_at": None,
                        "time_label": t_vn,
                        "title": flag_kind_labels.get(str(r["kind"]), "Lượt nghi vấn chờ xem"),
                        "action_label": "Xem lượt",
                        "action_path": f"/center/review-flags/{r['id']}",
                    }
                )

            care_block = {
                "counts": {
                    "sos": len(sos_rows),
                    "complaints": open_complaints_count,
                    "concessions": conc_cnt,
                    "ekyc": ekyc_cnt,
                    "review_flags": flag_total,
                },
                "items": care_items,
            }

        return {
            "ops": ops_block,
            "care": care_block,
        }
