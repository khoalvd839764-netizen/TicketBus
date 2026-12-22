from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session


# Trả nợ theo thứ tự cũ trước: nợ cộng dồn tới lượt này không vượt tổng đã trả thì lượt đã trả xong
_DEBT_PAID_SQL = """
(
    SELECT bool_and(
        (SELECT SUM(-d.amount) FROM wallet_transactions d
         WHERE d.wallet_id = m.wallet_id AND d.type = 'DEBT'
           AND (d.created_at, d.id) <= (m.created_at, m.id))
        <= (SELECT COALESCE(SUM(-p.amount), 0) FROM wallet_transactions p
            WHERE p.wallet_id = m.wallet_id AND p.type = 'DEBT_REPAY')
    )
    FROM wallet_transactions m
    WHERE m.scan_log_id = sl.id AND m.type = 'DEBT'
)
"""


class PosOpsRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ---------- Device ----------
    def get_device_for_sync(self, device_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, name, kind, status, company_id, hmac_key_enc,
                           last_seq, last_hmac, last_used_at, suspicious
                    FROM devices
                    WHERE id = :did
                    FOR UPDATE
                    """
                ),
                {"did": device_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def update_device_chain(
        self, device_id: uuid.UUID, *, last_seq: int, last_hmac: bytes
    ) -> None:
        self.db.execute(
            text(
                """
                UPDATE devices
                SET last_seq = :seq, last_hmac = :hmac, last_used_at = now()
                WHERE id = :did
                """
            ),
            {"did": device_id, "seq": last_seq, "hmac": last_hmac},
        )

    def mark_device_suspicious(self, device_id: uuid.UUID) -> None:
        self.db.execute(
            text("UPDATE devices SET suspicious = TRUE, last_used_at = now() WHERE id = :did"),
            {"did": device_id},
        )

    def touch_device(self, device_id: uuid.UUID) -> None:
        self.db.execute(text("UPDATE devices SET last_used_at = now() WHERE id = :did"), {"did": device_id})

    def revoke_device(self, device_id: uuid.UUID, *, reason: str) -> None:
        next_ver = self.db.execute(text("SELECT COALESCE(MAX(revoke_version), 0) + 1 FROM devices")).scalar_one()
        self.db.execute(
            text(
                """
                UPDATE devices
                SET status = 'REVOKED',
                    revoked_at = now(),
                    decision_note = :reason,
                    revoke_version = :ver
                WHERE id = :did
                """
            ),
            {"did": device_id, "reason": reason, "ver": int(next_ver)},
        )
        self.db.execute(
            text("UPDATE sessions SET revoked_at = now() WHERE device_id = :did AND revoked_at IS NULL"),
            {"did": device_id},
        )

    # ---------- Shifts & Trips ----------
    def get_open_shift_for_user(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.user_id, s.device_id, s.route_id, s.vehicle_plate,
                           s.role, s.company_id, s.opened_at, s.closed_at,
                           s.clock_offset_ms, s.shift_assignment_id, s.status, s.slip_code,
                           r.ref AS route_ref, r.name AS route_name,
                           COALESCE(rv.fare_mode, 'FLAT') AS fare_mode,
                           sa.duty, sa.start_at, sa.end_at,
                           EXISTS (
                               SELECT 1 FROM devices d
                               WHERE d.kind = 'EXIT_READER'
                                 AND d.status = 'ACTIVE'
                                 AND d.vehicle_plate = s.vehicle_plate
                           ) AS has_exit_reader
                    FROM shifts s
                    JOIN shift_assignments sa ON sa.id = s.shift_assignment_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN LATERAL (
                        SELECT rv2.fare_mode
                        FROM route_versions rv2
                        WHERE rv2.route_id = s.route_id
                          AND rv2.valid_from <= CURRENT_DATE
                          AND (rv2.valid_to IS NULL OR rv2.valid_to >= CURRENT_DATE)
                        ORDER BY rv2.valid_from DESC
                        LIMIT 1
                    ) rv ON TRUE
                    WHERE s.user_id = :uid AND s.status = 'OPEN'
                    LIMIT 1
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_shift_by_id(self, shift_id: uuid.UUID, *, for_update: bool = False) -> dict[str, Any] | None:
        lock_sql = "FOR UPDATE OF s" if for_update else ""
        row = (
            self.db.execute(
                text(
                    f"""
                    SELECT s.id, s.user_id, COALESCE(u.full_name, u.username, '') AS user_name,
                           s.device_id, d.name AS device_name, d.last_used_at AS device_last_seen_at,
                           s.route_id, r.ref AS route_ref, r.name AS route_name,
                           s.vehicle_plate, s.role, s.company_id,
                           s.opened_at, s.closed_at, s.clock_offset_ms,
                           s.shift_assignment_id, s.status, s.slip_code,
                           s.cash_collected, s.force_closed_by, s.force_close_reason,
                           sa.duty
                    FROM shifts s
                    JOIN users u ON u.id = s.user_id
                    JOIN devices d ON d.id = s.device_id
                    JOIN shift_assignments sa ON sa.id = s.shift_assignment_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    WHERE s.id = :sid
                    {lock_sql}
                    """
                ),
                {"sid": shift_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def insert_shift(
        self,
        *,
        shift_id: uuid.UUID,
        user_id: uuid.UUID,
        device_id: uuid.UUID,
        route_id: uuid.UUID | None,
        vehicle_plate: str | None,
        role: str,
        company_id: uuid.UUID,
        opened_at: datetime,
        clock_offset_ms: int,
        shift_assignment_id: uuid.UUID,
        slip_code: str,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO shifts (
                    id, user_id, device_id, route_id, vehicle_plate, role, company_id,
                    opened_at, clock_offset_ms, shift_assignment_id, slip_code, status
                )
                VALUES (
                    :id, :uid, :did, :rid, :plate, :role, :cid,
                    :opened_at, :offset, :aid, :slip, 'OPEN'
                )
                """
            ),
            {
                "id": shift_id,
                "uid": user_id,
                "did": device_id,
                "rid": route_id,
                "plate": vehicle_plate,
                "role": role,
                "cid": company_id,
                "opened_at": opened_at,
                "offset": int(clock_offset_ms),
                "aid": shift_assignment_id,
                "slip": slip_code,
            },
        )

    def get_open_trip(self, shift_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, shift_id, direction, started_at, ended_at, auto_closed, incident
                    FROM trips
                    WHERE shift_id = :sid AND ended_at IS NULL
                    ORDER BY started_at DESC
                    LIMIT 1
                    """
                ),
                {"sid": shift_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_trip(self, trip_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text("SELECT id, shift_id, direction FROM trips WHERE id = :tid"),
                {"tid": trip_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def ensure_trip(
        self, *, trip_id: uuid.UUID, shift_id: uuid.UUID, direction: str, started_at: datetime
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO trips (id, shift_id, direction, started_at, auto_closed, incident)
                VALUES (:tid, :sid, :dir, :started_at, FALSE, FALSE)
                ON CONFLICT (id) DO NOTHING
                """
            ),
            {"tid": trip_id, "sid": shift_id, "dir": direction, "started_at": started_at},
        )

    def start_trip(
        self, *, trip_id: uuid.UUID, shift_id: uuid.UUID, direction: str, started_at: datetime
    ) -> None:
        """Ghi chuyến theo TRIP_START (đè chuyến tạm) và đóng các chuyến còn mở khác của ca."""
        params = {"tid": trip_id, "sid": shift_id, "dir": direction, "at": started_at}
        self.db.execute(
            text(
                """
                INSERT INTO trips (id, shift_id, direction, started_at, auto_closed, incident)
                VALUES (:tid, :sid, :dir, :at, FALSE, FALSE)
                ON CONFLICT (id) DO UPDATE SET direction = :dir, started_at = :at
                WHERE trips.shift_id = :sid
                """
            ),
            params,
        )
        self.db.execute(
            text(
                """
                UPDATE trips SET ended_at = :at, auto_closed = TRUE
                WHERE shift_id = :sid AND id <> :tid AND ended_at IS NULL AND started_at <= :at
                """
            ),
            params,
        )
        # TRIP_START cũ tới muộn: đã có chuyến mới hơn thì chuyến này đóng luôn
        self.db.execute(
            text(
                """
                UPDATE trips t SET ended_at = n.started_at, auto_closed = TRUE
                FROM (
                    SELECT MIN(started_at) AS started_at FROM trips
                    WHERE shift_id = :sid AND id <> :tid AND started_at > :at
                ) n
                WHERE t.id = :tid AND t.ended_at IS NULL AND n.started_at IS NOT NULL
                """
            ),
            params,
        )

    def has_recent_incident_trip(
        self, *, trip_id: uuid.UUID, route_id: uuid.UUID, occurred_at: datetime, window: timedelta
    ) -> bool:
        """Có chuyến sự cố cùng tuyến, cùng chiều với chuyến đang ghi, trong khoảng trước đó."""
        val = self.db.execute(
            text(
                """
                SELECT 1 FROM trips cur
                JOIN trips t ON t.direction = cur.direction AND t.id <> cur.id AND t.incident
                JOIN shifts s ON s.id = t.shift_id AND s.route_id = :rid
                WHERE cur.id = :tid
                  AND t.started_at <= :at
                  AND COALESCE(t.ended_at, t.started_at) >= :since
                LIMIT 1
                """
            ),
            {"tid": trip_id, "rid": route_id, "at": occurred_at, "since": occurred_at - window},
        ).scalar_one_or_none()
        return val is not None

    def end_trip(
        self, *, trip_id: uuid.UUID, ended_at: datetime, incident: bool, auto_closed: bool
    ) -> None:
        self.db.execute(
            text(
                """
                UPDATE trips
                SET ended_at = COALESCE(ended_at, :ended_at),
                    incident = incident OR :incident,
                    auto_closed = auto_closed OR :auto_closed
                WHERE id = :tid
                """
            ),
            {
                "tid": trip_id,
                "ended_at": ended_at,
                "incident": incident,
                "auto_closed": auto_closed,
            },
        )

    def close_open_trips_in_shift(self, shift_id: uuid.UUID, ended_at: datetime) -> None:
        self.db.execute(
            text(
                """
                UPDATE trips
                SET ended_at = :ended_at, auto_closed = TRUE
                WHERE shift_id = :sid AND ended_at IS NULL
                """
            ),
            {"sid": shift_id, "ended_at": ended_at},
        )

    def count_shift_trips(self, shift_id: uuid.UUID) -> int:
        return int(
            self.db.execute(
                text("SELECT COUNT(*) FROM trips WHERE shift_id = :sid"),
                {"sid": shift_id},
            ).scalar_one()
        )

    def get_shift_scan_summary(self, shift_id: uuid.UUID) -> tuple[int, dict[str, int]]:
        rows = self.db.execute(
            text(
                """
                SELECT sl.method,
                       COUNT(*) AS cnt,
                       COALESCE(SUM(CASE WHEN sl.method = 'CASH' THEN COALESCE(sl.fare_charged, 0) ELSE 0 END), 0) AS cash_sum
                FROM scan_logs sl
                JOIN trips t ON t.id = sl.trip_id
                WHERE t.shift_id = :sid
                  AND (sl.pos_result IS NULL OR sl.pos_result = 'GREEN')
                GROUP BY sl.method
                """
            ),
            {"sid": shift_id},
        ).all()
        counts: dict[str, int] = {}
        total_cash = 0
        for method, cnt, cash_sum in rows:
            counts[str(method)] = int(cnt)
            total_cash += int(cash_sum)
        return total_cash, counts

    def close_shift(
        self,
        shift_id: uuid.UUID,
        *,
        closed_at: datetime,
        cash_collected: int,
        force_closed_by: uuid.UUID | None = None,
        force_close_reason: str | None = None,
        force_close_reason_code: str | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                UPDATE shifts
                SET status = 'CLOSED',
                    closed_at = :closed_at,
                    cash_collected = :cash,
                    force_closed_by = :fcb,
                    force_close_reason = :fcr,
                    force_close_reason_code = :fcrc
                WHERE id = :sid
                """
            ),
            {
                "sid": shift_id,
                "closed_at": closed_at,
                "cash": int(cash_collected),
                "fcb": force_closed_by,
                "fcr": force_close_reason,
                "fcrc": force_close_reason_code,
            },
        )

    # ---------- Events & Scan Logs ----------
    def get_pos_event(self, event_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT event_id, device_id, shift_id, trip_id, seq, kind,
                           status, reject_code, result_json
                    FROM pos_events
                    WHERE event_id = :eid
                    """
                ),
                {"eid": event_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def has_device_seq(self, device_id: uuid.UUID, seq: int) -> bool:
        val = self.db.execute(
            text("SELECT 1 FROM pos_events WHERE device_id = :did AND seq = :seq"),
            {"did": device_id, "seq": seq},
        ).scalar_one_or_none()
        return val is not None

    def insert_pos_event(
        self,
        *,
        event_id: uuid.UUID,
        device_id: uuid.UUID,
        shift_id: uuid.UUID,
        trip_id: uuid.UUID | None,
        seq: int,
        kind: str,
        payload: str,
        prev_hmac: bytes | None,
        hmac_bytes: bytes,
        result_json: dict[str, Any] | None,
        status: str,
        reject_code: str | None,
        occurred_at: datetime,
    ) -> bool:
        res = self.db.execute(
            text(
                """
                INSERT INTO pos_events (
                    event_id, device_id, shift_id, trip_id, seq, kind, payload,
                    prev_hmac, hmac, result_json, status, reject_code, occurred_at
                )
                VALUES (
                    :eid, :did, :sid, :tid, :seq, :kind, :payload,
                    :prev_hmac, :hmac, CAST(:rjson AS jsonb), :status, :rc, :occ
                )
                ON CONFLICT (event_id) DO NOTHING
                RETURNING event_id
                """
            ),
            {
                "eid": event_id,
                "did": device_id,
                "sid": shift_id,
                "tid": trip_id,
                "seq": seq,
                "kind": kind,
                "payload": payload,
                "prev_hmac": prev_hmac,
                "hmac": hmac_bytes,
                "rjson": json.dumps(result_json) if result_json is not None else None,
                "status": status,
                "rc": reject_code,
                "occ": occurred_at,
            },
        ).scalar_one_or_none()
        return res is not None

    def find_previous_green_scan_in_trip(
        self,
        *,
        trip_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
        card_id: uuid.UUID | None = None,
        cccd_hash: str | None = None,
    ) -> dict[str, Any] | None:
        clauses = ["trip_id = :tid", "tap = 'ON'", "pos_result = 'GREEN'"]
        params: dict[str, Any] = {"tid": trip_id}
        if user_id is not None:
            clauses.append("user_id = :uid")
            params["uid"] = user_id
        elif card_id is not None:
            clauses.append("card_id = :cid")
            params["cid"] = card_id
        elif cccd_hash is not None:
            clauses.append("cccd_hash = :ch")
            params["ch"] = cccd_hash
        else:
            return None
        where_sql = " AND ".join(clauses)
        row = (
            self.db.execute(
                text(
                    f"""
                    SELECT id, scanned_at FROM scan_logs
                    WHERE {where_sql}
                    ORDER BY scanned_at DESC
                    LIMIT 1
                    """
                ),
                params,
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def insert_scan_log(
        self,
        *,
        scan_id: uuid.UUID,
        device_id: uuid.UUID,
        device_seq: int,
        prev_hmac: bytes | None,
        event_hmac: bytes,
        trip_id: uuid.UUID,
        vehicle_plate: str | None,
        stop_seq: int | None,
        stop_source: str | None,
        method: str,
        user_id: uuid.UUID | None = None,
        card_id: uuid.UUID | None = None,
        raw_card_uid: str | None = None,
        companion_of_id: uuid.UUID | None = None,
        cccd_hash: str | None = None,
        manual_reason: str | None = None,
        receipt_no: str | None = None,
        qr_nonce: str | None = None,
        qr_issued_at: datetime | None = None,
        scanned_at: datetime,
        lat: float | None = None,
        lng: float | None = None,
        exit_methods: str | None = None,
        mode: str = "ONLINE",
        pos_result: str = "GREEN",
        fare_charged: int | None = None,
        fare_rule_applied: str | None = None,
        loss_reason: str | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO scan_logs (
                    id, device_id, device_seq, prev_hmac, event_hmac, trip_id, tap,
                    vehicle_plate, stop_seq, stop_source, method, user_id, card_id,
                    raw_card_uid, companion_of_id, cccd_hash, manual_reason, receipt_no,
                    qr_nonce, qr_issued_at, scanned_at, lat, lng, exit_methods,
                    mode, pos_result, fare_charged, fare_rule_applied, loss_reason
                )
                VALUES (
                    :id, :did, :seq, :prev_hmac, :event_hmac, :tid, 'ON',
                    :plate, :stop_seq, :stop_source, :method, :uid, :cid,
                    :raw_uid, :comp_id, :cccd_hash, :manual_reason, :receipt_no,
                    :qr_nonce, :qr_issued_at, :scanned_at, :lat, :lng, :exit_methods,
                    :mode, :pos_result, :fare_charged, :fare_rule, :loss_reason
                )
                ON CONFLICT (id) DO NOTHING
                """
            ),
            {
                "id": scan_id,
                "did": device_id,
                "seq": device_seq,
                "prev_hmac": prev_hmac,
                "event_hmac": event_hmac,
                "tid": trip_id,
                "plate": vehicle_plate,
                "stop_seq": stop_seq,
                "stop_source": stop_source,
                "method": method,
                "uid": user_id,
                "cid": card_id,
                "raw_uid": raw_card_uid,
                "comp_id": companion_of_id,
                "cccd_hash": cccd_hash,
                "manual_reason": manual_reason,
                "receipt_no": receipt_no,
                "qr_nonce": qr_nonce,
                "qr_issued_at": qr_issued_at,
                "scanned_at": scanned_at,
                "lat": lat,
                "lng": lng,
                "exit_methods": exit_methods,
                "mode": mode,
                "pos_result": pos_result,
                "fare_charged": fare_charged,
                "fare_rule": fare_rule_applied,
                "loss_reason": loss_reason,
            },
        )

    def insert_review_flag(
        self,
        *,
        kind: str,
        target_type: str,
        target_id: uuid.UUID,
        evidence: dict[str, Any],
        scan_log_id: uuid.UUID | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO review_flags (id, kind, target_type, target_id, scan_log_id, evidence, status)
                VALUES (:id, :kind, :tt, :tid, :scan_id, CAST(:ev AS jsonb), 'OPEN')
                """
            ),
            {
                "id": uuid.uuid4(),
                "kind": kind,
                "tt": target_type,
                "tid": target_id,
                "scan_id": scan_log_id,
                "ev": json.dumps(evidence),
            },
        )

    # ---------- Passenger Home & Trip History ----------
    def get_user_profile_for_home(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT full_name, concession, concession_until, status
                    FROM users WHERE id = :uid
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_latest_debt_scan(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sl.id AS scan_id, sl.scanned_at,
                           r.id AS route_id, r.ref AS route_ref, r.name AS route_name
                    FROM wallet_transactions wt
                    JOIN wallets w ON w.id = wt.wallet_id
                    JOIN scan_logs sl ON sl.id = wt.scan_log_id
                    LEFT JOIN trips t ON t.id = sl.trip_id
                    LEFT JOIN shifts s ON s.id = t.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    WHERE w.user_id = :uid AND wt.type = 'DEBT'
                    ORDER BY wt.created_at DESC
                    LIMIT 1
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_frequent_routes(self, user_id: uuid.UUID, limit: int = 3) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT r.id, r.ref, r.name, COUNT(*) AS cnt
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts s ON s.id = t.shift_id
                    JOIN routes r ON r.id = s.route_id
                    WHERE sl.user_id = :uid AND sl.tap = 'ON' AND sl.pos_result = 'GREEN'
                    GROUP BY r.id, r.ref, r.name
                    ORDER BY cnt DESC, r.ref ASC
                    LIMIT :limit
                    """
                ),
                {"uid": user_id, "limit": limit},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_scan_brief(self, scan_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sl.id, sl.scanned_at,
                           r.id AS route_id, r.ref AS route_ref, r.name AS route_name
                    FROM scan_logs sl
                    LEFT JOIN trips t ON t.id = sl.trip_id
                    LEFT JOIN shifts s ON s.id = t.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    WHERE sl.id = :sid
                    """
                ),
                {"sid": scan_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def list_passenger_trips(
        self, user_id: uuid.UUID, *, limit: int, offset: int
    ) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT sl.id, sl.method, sl.scanned_at, sl.stop_seq,
                           sl.mode, sl.pos_result, sl.fare_charged, sl.fare_rule_applied,
                           sl.vehicle_plate,
                           t.direction,
                           r.id AS route_id, r.ref AS route_ref, r.name AS route_name,
                           rs_stop.name AS stop_name,
                           EXISTS (
                               SELECT 1 FROM wallet_transactions wt
                               WHERE wt.scan_log_id = sl.id AND wt.type = 'DEBT'
                           ) AS has_debt,
                           {_DEBT_PAID_SQL} AS debt_paid
                    FROM scan_logs sl
                    LEFT JOIN trips t ON t.id = sl.trip_id
                    LEFT JOIN shifts s ON s.id = t.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN LATERAL (
                        SELECT st.name
                        FROM route_stops rs
                        JOIN stops st ON st.id = rs.stop_id
                        WHERE rs.route_id = s.route_id
                          AND rs.direction = COALESCE(t.direction, 'OUT')
                          AND rs.seq = sl.stop_seq
                        LIMIT 1
                    ) rs_stop ON TRUE
                    WHERE sl.user_id = :uid
                      AND sl.tap = 'ON'
                      AND (sl.pos_result IS NULL OR sl.pos_result = 'GREEN')
                    ORDER BY sl.scanned_at DESC, sl.id DESC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                {"uid": user_id, "limit": limit, "offset": offset},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_passenger_trip_detail(self, user_id: uuid.UUID, scan_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    f"""
                    SELECT sl.id, sl.method, sl.scanned_at, sl.stop_seq,
                           sl.mode, sl.pos_result, sl.fare_charged, sl.fare_rule_applied,
                           sl.vehicle_plate,
                           t.direction,
                           r.id AS route_id, r.ref AS route_ref, r.name AS route_name,
                           rs_stop.name AS stop_name,
                           EXISTS (
                               SELECT 1 FROM wallet_transactions wt
                               WHERE wt.scan_log_id = sl.id AND wt.type = 'DEBT'
                           ) AS has_debt,
                           {_DEBT_PAID_SQL} AS debt_paid
                    FROM scan_logs sl
                    LEFT JOIN trips t ON t.id = sl.trip_id
                    LEFT JOIN shifts s ON s.id = t.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN LATERAL (
                        SELECT st.name
                        FROM route_stops rs
                        JOIN stops st ON st.id = rs.stop_id
                        WHERE rs.route_id = s.route_id
                          AND rs.direction = COALESCE(t.direction, 'OUT')
                          AND rs.seq = sl.stop_seq
                        LIMIT 1
                    ) rs_stop ON TRUE
                    WHERE sl.id = :sid AND sl.user_id = :uid AND sl.tap = 'ON'
                    """
                ),
                {"sid": scan_id, "uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None
