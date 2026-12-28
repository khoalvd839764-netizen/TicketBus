from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.versioning import next_blacklist_version, next_revoke_version
from app.modules.identity.application.be13_service import Be13Service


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
                           last_seq, last_hmac, last_used_at, suspicious, revoked_at, suspended_at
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

    def touch_device(self, device_id: uuid.UUID, *, clock_offset_ms: int | None = None) -> None:
        if clock_offset_ms is None:
            self.db.execute(text("UPDATE devices SET last_used_at = now() WHERE id = :did"), {"did": device_id})
        else:
            self.db.execute(
                text("UPDATE devices SET last_used_at = now(), clock_offset_ms = :co WHERE id = :did"),
                {"did": device_id, "co": int(clock_offset_ms)},
            )

    def revoke_device(self, device_id: uuid.UUID, *, reason: str) -> None:
        next_ver = next_revoke_version(self.db)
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
            {"did": device_id, "reason": reason, "ver": next_ver},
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
                           s.cash_collected, s.cash_received, s.received_by,
                           s.received_at, s.received_note, s.reprint_count,
                           ru.full_name AS received_by_name,
                           s.force_closed_by, s.force_close_reason,
                           s.resolved_by, s.resolved_at, s.resolution, s.discrepancy_reason,
                           rsu.full_name AS resolved_by_name,
                           sa.duty
                    FROM shifts s
                    JOIN users u ON u.id = s.user_id
                    LEFT JOIN users ru ON ru.id = s.received_by
                    LEFT JOIN users rsu ON rsu.id = s.resolved_by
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

    def close_pickup_on_boarding(self, user_id: uuid.UUID, boarded_at: datetime) -> None:
        """Khách đã lên xe, kể cả lượt offline về sau. Lượt đi trước lúc báo xe thì không gỡ yêu cầu đang mở."""
        self.db.execute(
            text(
                "UPDATE pickup_requests SET closed_at = now(), close_reason = 'BOARDED' "
                "WHERE user_id = :uid AND closed_at IS NULL AND created_at <= :at"
            ),
            # Dư một phút cho đồng hồ POS lệch
            {"uid": user_id, "at": boarded_at + timedelta(minutes=1)},
        )

    def get_line_stops(self, route_id: uuid.UUID, direction: str, at_date: date) -> list[dict[str, Any]]:
        return self._stops_at("rs.route_id = :rid AND rs.direction = :dir", at_date, rid=route_id, dir=direction)

    def get_stops_near(self, points: list[dict[str, Any]], at_date: date) -> list[dict[str, Any]]:
        """Trạm của mọi tuyến trong khoảng 50 m quanh các điểm."""
        near = " OR ".join(
            f"(abs(s.lat - :lat{i}) < 0.0005 AND abs(s.lng - :lng{i}) < 0.0005)" for i in range(len(points))
        )
        params = {f"{k}{i}": float(p[k]) for i, p in enumerate(points) for k in ("lat", "lng")}
        return self._stops_at(f"({near})", at_date, **params)

    def _stops_at(self, where: str, at_date: date, **params: Any) -> list[dict[str, Any]]:
        # where chỉ ghép từ chuỗi cố định trong file này
        rows = self.db.execute(
            text(
                f"""
                SELECT rs.route_id, rs.direction, rs.seq, s.id AS stop_id, s.name, s.lat, s.lng
                FROM route_stops rs JOIN stops s ON s.id = rs.stop_id
                WHERE {where}
                  AND rs.valid_from <= :d AND (rs.valid_to IS NULL OR rs.valid_to >= :d)
                """
            ),
            {**params, "d": at_date},
        )
        return [dict(r) for r in rows.mappings()]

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
        shift_id: uuid.UUID | None,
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
        child_pass_id: uuid.UUID | None = None,
        user_id: uuid.UUID | None = None,
        card_id: uuid.UUID | None = None,
        cccd_hash: str | None = None,
    ) -> dict[str, Any] | None:
        clauses = ["trip_id = :tid", "tap = 'ON'", "pos_result = 'GREEN'"]
        params: dict[str, Any] = {"tid": trip_id}
        if child_pass_id is not None:
            clauses.append("child_pass_id = :child")
            params["child"] = child_pass_id
        elif user_id is not None:
            # Lượt trẻ đi cùng mã cũng mang user_id phụ huynh nhưng không phải lượt của chính họ
            clauses.append("user_id = :uid AND method IN ('QR', 'NFC')")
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
        child_pass_id: uuid.UUID | None = None,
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
        cap_fare: int | None = None,
        concession: str | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO scan_logs (
                    id, device_id, device_seq, prev_hmac, event_hmac, trip_id, tap,
                    vehicle_plate, stop_seq, stop_source, method, user_id, card_id,
                    raw_card_uid, child_pass_id, companion_of_id, cccd_hash, manual_reason, receipt_no,
                    qr_nonce, qr_issued_at, scanned_at, lat, lng, exit_methods,
                    mode, pos_result, fare_charged, fare_rule_applied, loss_reason, cap_fare, concession
                )
                VALUES (
                    :id, :did, :seq, :prev_hmac, :event_hmac, :tid, 'ON',
                    :plate, :stop_seq, :stop_source, :method, :uid, :cid,
                    :raw_uid, :child_pass_id, :comp_id, :cccd_hash, :manual_reason, :receipt_no,
                    :qr_nonce, :qr_issued_at, :scanned_at, :lat, :lng, :exit_methods,
                    :mode, :pos_result, :fare_charged, :fare_rule, :loss_reason, :cap_fare, :concession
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
                "child_pass_id": child_pass_id,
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
                "cap_fare": cap_fare,
                "concession": concession,
            },
        )

    def insert_vehicle_position(
        self,
        *,
        trip_id: uuid.UUID | None,
        device_id: uuid.UUID,
        vehicle_plate: str | None,
        lat: float,
        lng: float,
        accuracy_m: float | None,
        recorded_at: datetime,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO vehicle_positions (id, trip_id, device_id, vehicle_plate, lat, lng, accuracy_m, recorded_at)
                VALUES (:id, :trip_id, :device_id, :plate, :lat, :lng, :acc, :ts)
                """
            ),
            {
                "id": uuid.uuid4(),
                "trip_id": trip_id,
                "device_id": device_id,
                "plate": vehicle_plate,
                "lat": lat,
                "lng": lng,
                "acc": accuracy_m,
                "ts": recorded_at,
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

    def has_seq_gap(self, device_id: uuid.UUID, shift_id: uuid.UUID, last_seq: int) -> list[int]:
        """Seq bị thiếu từ sau các ca trước của máy tới last_seq, bỏ số đã đánh dấu (kết luận lúc kết ca)."""
        params = {"did": device_id, "sid": shift_id}
        start = 1 + int(
            self.db.execute(
                text(
                    """
                    SELECT COALESCE(MAX(pe.seq), 0)
                    FROM pos_events pe
                    JOIN shifts prev ON prev.id = pe.shift_id
                    JOIN shifts cur ON cur.id = :sid
                    WHERE pe.device_id = :did AND prev.id <> cur.id AND prev.opened_at < cur.opened_at
                    """
                ),
                params,
            ).scalar_one()
        )
        flagged = {
            int(r[0])
            for r in self.db.execute(
                text(
                    """
                    SELECT jsonb_array_elements_text(evidence->'missing_seqs')
                    FROM review_flags
                    WHERE kind = 'CHAIN_GAP' AND target_type = 'DEVICE' AND target_id = :did
                      AND evidence->'missing_seqs' IS NOT NULL
                    """
                ),
                params,
            ).all()
        }
        present = self.db.execute(
            text("SELECT seq FROM pos_events WHERE device_id = :did AND seq BETWEEN :start AND :end ORDER BY seq"),
            {"did": device_id, "start": start, "end": last_seq},
        ).scalars()
        # Duyệt theo khoảng giữa hai số đã có: seq máy gửi có thể rất lớn, không sinh cả dãy
        gaps: list[int] = []
        expected = start
        for seq in [*(int(x) for x in present), last_seq + 1]:
            while expected < seq and len(gaps) < 20:
                if expected not in flagged:
                    gaps.append(expected)
                expected += 1
            expected = seq + 1
        return gaps

    def update_shift_cash_and_reopen_if_resolved(
        self, shift_id: uuid.UUID, *, new_cash_collected: int, reopen_discrepancy: bool
    ) -> None:
        if reopen_discrepancy:
            # Xóa kết luận cũ để ca hiện lại là chưa xử lý; giá trị cũ nằm trong audit log
            self.db.execute(
                text(
                    """
                    UPDATE shifts
                    SET cash_collected = :cash,
                        status = 'DISCREPANCY',
                        resolved_by = NULL,
                        resolved_at = NULL,
                        resolution = NULL,
                        discrepancy_reason = NULL
                    WHERE id = :sid
                    """
                ),
                {"sid": shift_id, "cash": int(new_cash_collected)},
            )
        else:
            self.db.execute(
                text("UPDATE shifts SET cash_collected = :cash WHERE id = :sid"),
                {"sid": shift_id, "cash": int(new_cash_collected)},
            )

    def find_card_scans_other_bus(
        self,
        *,
        card_id: uuid.UUID,
        vehicle_plate: str | None,
        occurred_at: datetime,
        window: timedelta,
        exclude_scan_id: uuid.UUID,
    ) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, vehicle_plate, scanned_at, lat, lng
                    FROM scan_logs
                    WHERE card_id = :cid
                      AND id <> :eid
                      AND pos_result = 'GREEN'
                      AND vehicle_plate IS NOT NULL
                      AND vehicle_plate <> COALESCE(:plate, '')
                      AND scanned_at BETWEEN :since AND :until
                    ORDER BY abs(extract(epoch FROM scanned_at - CAST(:at AS timestamptz))), id
                    LIMIT 50
                    """
                ),
                {
                    "cid": card_id,
                    "eid": exclude_scan_id,
                    "plate": vehicle_plate,
                    "since": occurred_at - window,
                    "until": occurred_at + window,
                    "at": occurred_at,
                },
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def find_recent_qr_scan_other_bus(
        self,
        *,
        user_id: uuid.UUID,
        qr_nonce: str,
        qr_issued_at: datetime,
        vehicle_plate: str | None,
        exclude_scan_id: uuid.UUID,
    ) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, vehicle_plate, scanned_at, lat, lng
                    FROM scan_logs
                    WHERE user_id = :uid
                      AND id <> :eid
                      AND method = 'QR'
                      AND qr_nonce = :nonce
                      AND qr_issued_at = :issued
                      AND pos_result = 'GREEN'
                      AND vehicle_plate IS NOT NULL
                      AND vehicle_plate <> COALESCE(:plate, '')
                    ORDER BY scanned_at DESC
                    LIMIT 1
                    """
                ),
                {
                    "uid": user_id,
                    "eid": exclude_scan_id,
                    "nonce": qr_nonce,
                    "issued": qr_issued_at,
                    "plate": vehicle_plate,
                },
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def lock_card_suspected_clone(self, card_id: uuid.UUID) -> None:
        # Lấy khóa cấp số trước dòng thẻ: giao dịch ghi nợ đã giữ khóa này từ trước
        next_ver = next_blacklist_version(self.db)
        self.db.execute(
            text(
                "UPDATE physical_cards SET status = 'LOCKED', locked_at = now() "
                "WHERE id = :cid AND status = 'ACTIVE'"
            ),
            {"cid": card_id},
        )
        exists = self.db.execute(
            text(
                """
                SELECT 1 FROM blacklist
                WHERE target_type = 'CARD' AND target_id = :cid
                  AND reason = 'SUSPECTED_CLONE' AND removed_at IS NULL
                """
            ),
            {"cid": card_id},
        ).scalar_one_or_none()
        if exists is None:
            self.db.execute(
                text(
                    """
                    INSERT INTO blacklist (id, target_type, target_id, reason, version)
                    VALUES (:id, 'CARD', :cid, 'SUSPECTED_CLONE', :ver)
                    """
                ),
                {"id": uuid.uuid4(), "cid": card_id, "ver": next_ver},
            )

    def get_card_blocked_at(self, card_id: uuid.UUID) -> datetime | None:
        """Lúc thẻ bắt đầu bị khóa hoặc chặn (không tính chặn vì nợ); None = không rõ lúc nào."""
        return self.db.execute(
            text(
                """
                SELECT MIN(at) FROM (
                    SELECT locked_at AS at FROM physical_cards WHERE id = :cid AND status <> 'ACTIVE'
                    UNION ALL
                    SELECT created_at FROM blacklist
                    WHERE target_type = 'CARD' AND target_id = :cid
                      AND removed_at IS NULL AND reason <> 'DEBT'
                ) x
                """
            ),
            {"cid": card_id},
        ).scalar_one_or_none()

    def list_company_manager_ids(self, company_id: uuid.UUID) -> list[uuid.UUID]:
        rows = self.db.execute(
            text(
                """
                SELECT u.id FROM users u
                JOIN user_roles ur ON ur.user_id = u.id
                WHERE ur.role = 'MANAGER' AND ur.scope = 'COMPANY'
                  AND u.company_id = :cid AND u.status = 'ACTIVE'
                """
            ),
            {"cid": company_id},
        ).all()
        return [r[0] for r in rows]

    def create_notification(
        self,
        *,
        user_id: uuid.UUID,
        kind: str,
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :uid, :kind, :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "uid": user_id,
                "kind": kind,
                "title": title,
                "body": body,
                "data": json.dumps(data) if data is not None else None,
            },
        )

    # ---------- Reference Sync ----------
    def get_blacklist_version(self) -> int:
        return int(self.db.execute(text("SELECT COALESCE(MAX(version), 0) FROM blacklist")).scalar_one())

    def get_blacklist_entries(self, *, since_version: int | None) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Mỗi mục tiêu một dòng (POS lưu theo target_type + match_key): còn chặn thì upsert, hết thì removal."""
        cond = (
            "(b.target_type, b.target_id) IN (SELECT target_type, target_id FROM blacklist WHERE version > :ver)"
            if since_version is not None
            else "b.removed_at IS NULL"
        )
        params: dict[str, Any] = {"ver": since_version} if since_version is not None else {}
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT DISTINCT ON (b.target_type, b.target_id)
                           b.target_type, b.target_id, b.reason, b.child_qr_version,
                           b.removed_at, pc.uid AS card_uid
                    FROM blacklist b
                    LEFT JOIN physical_cards pc ON b.target_type = 'CARD' AND pc.id = b.target_id
                    WHERE {cond}
                    ORDER BY b.target_type, b.target_id,
                             (b.removed_at IS NOT NULL), (b.reason <> 'DEBT'), b.created_at DESC, b.version DESC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        upserts: list[dict[str, Any]] = []
        removals: list[dict[str, Any]] = []
        for r in rows:
            match_key = r["card_uid"] if r["target_type"] == "CARD" and r.get("card_uid") else str(r["target_id"])
            if r["removed_at"] is not None:
                removals.append({"target_type": r["target_type"], "match_key": match_key})
            else:
                upserts.append(
                    {
                        "target_type": r["target_type"],
                        "match_key": match_key,
                        "reason": r["reason"],
                        "child_qr_version": r["child_qr_version"],
                    }
                )
        return upserts, removals

    def get_revoked_certs_version(self) -> int:
        return int(
            self.db.execute(text("SELECT COALESCE(MAX(revoke_version), 0) FROM devices")).scalar_one()
        )

    def get_revoked_certs(self) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, revoked_at
                    FROM devices
                    WHERE status = 'REVOKED' AND revoked_at IS NOT NULL
                    ORDER BY revoke_version ASC
                    """
                )
            )
            .mappings()
            .all()
        )
        return [
            {"device_id": str(r["id"]), "revoked_at": r["revoked_at"].isoformat()}
            for r in rows
        ]

    def get_reference_route(self, route_id: uuid.UUID, on_date: Any) -> dict[str, Any] | None:
        r = (
            self.db.execute(
                text(
                    """
                    SELECT r.id, r.ref, r.name,
                           COALESCE(rv.fare_mode, 'FLAT') AS fare_mode,
                           COALESCE(rv.exit_methods, '') AS exit_methods,
                           COALESCE(r.exit_methods_suspended, '') AS exit_methods_suspended,
                           CASE
                               WHEN COALESCE(rv.fare_mode, 'FLAT') = 'STOP_COUNT' THEN COALESCE(
                                   (
                                       SELECT MAX(fsb.fare)
                                       FROM fare_stop_bands fsb
                                       WHERE fsb.fare_group_id = rv.fare_group_id
                                         AND fsb.valid_from <= :d
                                         AND (fsb.valid_to IS NULL OR fsb.valid_to >= :d)
                                   ),
                                   fgp.base_fare,
                                   0
                               )
                               ELSE COALESCE(fgp.base_fare, 0)
                           END AS ticket_price
                    FROM routes r
                    LEFT JOIN LATERAL (
                        SELECT rv2.*
                        FROM route_versions rv2
                        WHERE rv2.route_id = r.id
                          AND rv2.valid_from <= :d
                          AND (rv2.valid_to IS NULL OR rv2.valid_to >= :d)
                        ORDER BY rv2.valid_from DESC
                        LIMIT 1
                    ) rv ON TRUE
                    LEFT JOIN LATERAL (
                        SELECT fgp2.base_fare
                        FROM fare_group_prices fgp2
                        WHERE fgp2.fare_group_id = rv.fare_group_id
                          AND fgp2.valid_from <= :d
                          AND (fgp2.valid_to IS NULL OR fgp2.valid_to >= :d)
                        ORDER BY fgp2.valid_from DESC
                        LIMIT 1
                    ) fgp ON TRUE
                    WHERE r.id = :rid
                    """
                ),
                {"rid": route_id, "d": on_date},
            )
            .mappings()
            .first()
        )
        if not r:
            return None
        stop_rows = (
            self.db.execute(
                text(
                    """
                    SELECT rs.direction, rs.seq, rs.stop_id, s.name, s.lat, s.lng
                    FROM route_stops rs
                    JOIN stops s ON s.id = rs.stop_id
                    WHERE rs.route_id = :rid
                    ORDER BY rs.direction, rs.seq
                    """
                ),
                {"rid": route_id},
            )
            .mappings()
            .all()
        )
        configured = {x.strip().upper() for x in (r["exit_methods"] or "").split(",") if x.strip()}
        if not configured and r["fare_mode"] != "FLAT":
            default_methods = self.get_reference_policies(on_date).get("EXIT_METHODS", "")
            configured = {x.strip().upper() for x in default_methods.split(",") if x.strip()}
        suspended = {x.strip().upper() for x in (r["exit_methods_suspended"] or "").split(",") if x.strip()}
        exit_methods = [m for m in ("APP", "READER") if m in configured and m not in suspended] if r["fare_mode"] != "FLAT" else []
        return {
            "id": str(r["id"]),
            "ref": r["ref"],
            "name": r["name"],
            "fare_mode": r["fare_mode"],
            "exit_methods": exit_methods,
            "ticket_price": int(r["ticket_price"] or 0),
            "stops": [
                {
                    "direction": s["direction"],
                    "seq": int(s["seq"]),
                    "stop_id": str(s["stop_id"]),
                    "name": s["name"],
                    "lat": float(s["lat"]),
                    "lng": float(s["lng"]),
                }
                for s in stop_rows
            ],
        }

    def get_reference_policies(self, on_date: Any) -> dict[str, str]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT DISTINCT ON (key) key, value
                    FROM fare_policies
                    WHERE valid_from <= :d
                      AND (valid_to IS NULL OR valid_to >= :d)
                    ORDER BY key, valid_from DESC
                    """
                ),
                {"d": on_date},
            )
            .all()
        )
        return {str(k): str(v) for k, v in rows}

    def is_device_revoked(self, device_id: uuid.UUID, *, at: datetime | None = None) -> bool:
        """at = None: đang bị thu hồi; có at: đã bị thu hồi từ lúc đó (lượt đồng bộ muộn)."""
        row = self.db.execute(
            text("SELECT status, revoked_at FROM devices WHERE id = :did"),
            {"did": device_id},
        ).first()
        if row is None or row[0] != "REVOKED":
            return False
        return at is None or row[1] is None or row[1] <= at

    def get_device_for_revoked_sync(self, public_key_bytes: bytes) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, company_id, status, revoked_at, suspended_at, public_key
                    FROM devices
                    WHERE public_key = :pk
                    LIMIT 1
                    """
                ),
                {"pk": public_key_bytes},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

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
                           sl.mode, sl.pos_result, v.fare AS fare_charged, v.fare_rule AS fare_rule_applied,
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
                    JOIN v_ride_fares v ON v.scan_log_id = sl.id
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
                           sl.mode, sl.pos_result, v.fare AS fare_charged, v.fare_rule AS fare_rule_applied,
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
                    JOIN v_ride_fares v ON v.scan_log_id = sl.id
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

    # ---------- BE05: Admin Shift Reconciliation ----------
    def count_admin_shifts(
        self, *, company_id: uuid.UUID | None, global_access: bool, work_date: str | None, tz: str
    ) -> dict[str, int]:
        params: dict[str, Any] = {"tz": tz}
        clauses = ["1=1"]
        if not global_access:
            if company_id is None:
                return {"open": 0, "awaiting_cash": 0, "discrepancy": 0, "reconciled": 0}
            clauses.append("s.company_id = :cid")
            params["cid"] = company_id
        if work_date:
            clauses.append("(s.opened_at AT TIME ZONE :tz)::date = CAST(:d AS date)")
            params["d"] = work_date
        where_sql = " AND ".join(clauses)
        row = (
            self.db.execute(
                text(
                    f"""
                    SELECT
                        COUNT(*) FILTER (WHERE s.status = 'OPEN') AS open,
                        COUNT(*) FILTER (WHERE s.status = 'CLOSED') AS awaiting_cash,
                        COUNT(*) FILTER (WHERE s.status = 'DISCREPANCY' AND s.resolved_by IS NULL) AS discrepancy,
                        COUNT(*) FILTER (WHERE s.status = 'RECONCILED') AS reconciled
                    FROM shifts s
                    WHERE {where_sql}
                    """
                ),
                params,
            )
            .mappings()
            .first()
        )
        return {
            "open": int(row["open"]) if row else 0,
            "awaiting_cash": int(row["awaiting_cash"]) if row else 0,
            "discrepancy": int(row["discrepancy"]) if row else 0,
            "reconciled": int(row["reconciled"]) if row else 0,
        }

    def list_admin_shifts(
        self,
        *,
        company_id: uuid.UUID | None,
        global_access: bool,
        status: str,
        work_date: str | None,
        resolved: bool | None,
        tz: str,
        limit: int,
        offset: int,
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"status": status, "tz": tz, "limit": limit, "offset": offset}
        clauses = ["s.status = :status"]
        if not global_access:
            if company_id is None:
                return []
            clauses.append("s.company_id = :cid")
            params["cid"] = company_id
        if work_date:
            clauses.append("(s.opened_at AT TIME ZONE :tz)::date = CAST(:d AS date)")
            params["d"] = work_date
        if status == "DISCREPANCY" and resolved is not None:
            clauses.append("s.resolved_by IS NOT NULL" if resolved else "s.resolved_by IS NULL")
        where_sql = " AND ".join(clauses)
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT s.id, s.slip_code, s.user_id,
                           COALESCE(u.full_name, u.username, '') AS user_name,
                           s.role, sa.duty, s.company_id,
                           s.route_id, r.ref AS route_ref, r.name AS route_name,
                           s.vehicle_plate, d.name AS device_name, d.last_used_at AS device_last_seen_at,
                           s.opened_at, s.closed_at, s.status,
                           s.force_closed_by, s.cash_collected, s.cash_received,
                           s.received_by, ru.full_name AS received_by_name,
                           s.received_at, s.received_note, s.reprint_count,
                           s.resolution, s.discrepancy_reason,
                           s.resolved_by, rsu.full_name AS resolved_by_name,
                           (
                               SELECT COUNT(*)::int FROM scan_logs sl
                               JOIN trips t ON t.id = sl.trip_id
                               WHERE t.shift_id = s.id AND sl.method = 'CASH'
                                 AND (sl.pos_result IS NULL OR sl.pos_result = 'GREEN')
                           ) AS ticket_count
                    FROM shifts s
                    JOIN users u ON u.id = s.user_id
                    LEFT JOIN users ru ON ru.id = s.received_by
                    LEFT JOIN users rsu ON rsu.id = s.resolved_by
                    JOIN devices d ON d.id = s.device_id
                    JOIN shift_assignments sa ON sa.id = s.shift_assignment_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    WHERE {where_sql}
                    ORDER BY s.opened_at DESC, s.id DESC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def active_company_manager_ids(self, company_id: uuid.UUID) -> set[uuid.UUID]:
        rows = self.db.execute(
            text(
                """
                SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
                WHERE u.company_id = :cid AND u.status = 'ACTIVE' AND r.role = 'MANAGER' AND r.scope = 'COMPANY'
                """
            ),
            {"cid": company_id},
        )
        return {r[0] for r in rows}

    def receive_shift_cash(
        self,
        shift_id: uuid.UUID,
        *,
        received_cash: int,
        received_by: uuid.UUID,
        received_note: str | None,
        new_status: str,
        received_at: datetime,
    ) -> bool:
        row = self.db.execute(
            text(
                """
                UPDATE shifts
                SET cash_received = :cash,
                    received_by = :by,
                    received_at = :at,
                    received_note = :note,
                    status = :status
                WHERE id = :sid AND status = 'CLOSED'
                RETURNING id
                """
            ),
            {
                "sid": shift_id,
                "cash": int(received_cash),
                "by": received_by,
                "at": received_at,
                "note": received_note,
                "status": new_status,
            },
        ).scalar_one_or_none()
        return row is not None

    def resolve_shift_discrepancy(
        self,
        shift_id: uuid.UUID,
        *,
        resolved_by: uuid.UUID,
        resolution: str,
        reason: str,
        resolved_at: datetime,
    ) -> bool:
        row = self.db.execute(
            text(
                """
                UPDATE shifts
                SET resolved_by = :by,
                    resolved_at = :at,
                    resolution = :res,
                    discrepancy_reason = :reason
                WHERE id = :sid AND status = 'DISCREPANCY' AND resolved_by IS NULL
                RETURNING id
                """
            ),
            {
                "sid": shift_id,
                "by": resolved_by,
                "at": resolved_at,
                "res": resolution,
                "reason": reason,
            },
        ).scalar_one_or_none()
        return row is not None

    def get_cash_ticket_count(self, shift_id: uuid.UUID) -> int:
        return int(
            self.db.execute(
                text(
                    """
                    SELECT COUNT(*) FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    WHERE t.shift_id = :sid AND sl.method = 'CASH'
                      AND (sl.pos_result IS NULL OR sl.pos_result = 'GREEN')
                    """
                ),
                {"sid": shift_id},
            ).scalar_one()
        )

    # ---------- BE05: Cards, Blacklist, Debt ----------
    def list_blocked_items(self, *, q: str | None, limit: int, offset: int) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        cond = "b.removed_at IS NULL"
        if q:
            cond += " AND (COALESCE(pc.uid, '') ILIKE :q OR COALESCE(u.phone, '') ILIKE :q OR COALESCE(pc_u.phone, '') ILIKE :q)"
            params["q"] = f"%{q}%"
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT b.id, b.target_type, b.target_id, b.reason, b.created_at AS blocked_at,
                           pc.uid AS card_uid, pc.status AS card_status,
                           COALESCE(u.phone, pc_u.phone) AS phone,
                           COALESCE(w.debt_balance, 0) AS debt,
                           EXISTS (
                               SELECT 1 FROM review_flags rf
                               WHERE rf.status = 'OPEN' AND rf.target_id = b.target_id
                           ) AS under_review
                    FROM blacklist b
                    LEFT JOIN physical_cards pc ON b.target_type = 'CARD' AND pc.id = b.target_id
                    LEFT JOIN users pc_u ON pc_u.id = pc.owner_user_id
                    LEFT JOIN users u ON b.target_type = 'USER' AND u.id = b.target_id
                    LEFT JOIN wallets w ON w.user_id = COALESCE(u.id, pc.owner_user_id)
                    WHERE {cond}
                    ORDER BY b.created_at DESC, b.id DESC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def list_debt_accounts(self, *, q: str | None, limit: int, offset: int) -> tuple[list[dict[str, Any]], int, int]:
        summary = (
            self.db.execute(
                text("SELECT COUNT(*) AS cnt, COALESCE(SUM(debt_balance), 0) AS total FROM wallets WHERE debt_balance > 0")
            )
            .mappings()
            .first()
        )
        total_accounts = int(summary["cnt"]) if summary else 0
        total_debt = int(summary["total"]) if summary else 0
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        cond = "w.debt_balance > 0"
        if q:
            cond += " AND COALESCE(u.phone, '') ILIKE :q"
            params["q"] = f"%{q}%"
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT w.user_id, u.phone, w.debt_balance AS debt,
                           COUNT(o.id) AS scan_count,
                           COALESCE(MIN(o.created_at), now()) AS since,
                           COALESCE(
                               jsonb_agg(DISTINCT jsonb_build_object('id', r.id, 'ref', r.ref, 'name', r.name))
                                   FILTER (WHERE r.id IS NOT NULL),
                               '[]'::jsonb
                           ) AS routes
                    FROM wallets w
                    JOIN users u ON u.id = w.user_id
                    LEFT JOIN LATERAL (
                        -- Trả nợ theo thứ tự cũ trước: chỉ giữ các lượt chưa trả xong
                        SELECT d.id, d.created_at, d.shift_id
                        FROM (
                            SELECT wt.id, wt.created_at, wt.shift_id,
                                   SUM(-wt.amount) OVER (ORDER BY wt.created_at, wt.id) AS cum
                            FROM wallet_transactions wt
                            WHERE wt.wallet_id = w.id AND wt.type = 'DEBT'
                        ) d
                        WHERE d.cum > (
                            SELECT COALESCE(SUM(-p.amount), 0) FROM wallet_transactions p
                            WHERE p.wallet_id = w.id AND p.type = 'DEBT_REPAY'
                        )
                    ) o ON TRUE
                    LEFT JOIN shifts s ON s.id = o.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    WHERE {cond}
                    GROUP BY w.id, w.user_id, u.phone, w.debt_balance
                    ORDER BY w.debt_balance DESC, w.user_id ASC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows], total_accounts, total_debt

    def list_admin_cards(
        self, *, q: str | None, status: str | None, limit: int, offset: int
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        clauses = ["1=1"]
        if status:
            clauses.append("pc.status = :status")
            params["status"] = status
        if q:
            clauses.append("(pc.uid ILIKE :q OR COALESCE(o.phone, '') ILIKE :q OR COALESCE(m.phone, '') ILIKE :q)")
            params["q"] = f"%{q}%"
        where_sql = " AND ".join(clauses)
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT pc.id, pc.uid, pc.owner_user_id, o.phone AS owner_phone,
                           m.phone AS manager_phone, pc.card_type, pc.status, pc.locked_at,
                           EXISTS (
                               SELECT 1 FROM review_flags rf
                               WHERE rf.status = 'OPEN' AND rf.target_type = 'CARD' AND rf.target_id = pc.id
                           ) AS under_review,
                           pc.issued_at
                    FROM physical_cards pc
                    JOIN users o ON o.id = pc.owner_user_id
                    LEFT JOIN users m ON m.id = pc.managed_by_user_id
                    WHERE {where_sql}
                    ORDER BY pc.status DESC, pc.id ASC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_admin_card_detail(self, card_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT pc.id, pc.uid, pc.owner_user_id, o.phone AS owner_phone,
                           m.phone AS manager_phone, pc.card_type, pc.status, pc.locked_at,
                           EXISTS (
                               SELECT 1 FROM review_flags rf
                               WHERE rf.status = 'OPEN' AND rf.target_type = 'CARD' AND rf.target_id = pc.id
                           ) AS under_review,
                           (
                               SELECT b.reason FROM blacklist b
                               WHERE b.target_type = 'CARD' AND b.target_id = pc.id AND b.removed_at IS NULL
                               ORDER BY b.created_at DESC LIMIT 1
                           ) AS lock_reason,
                           COALESCE((
                               SELECT SUM(wt.amount) FROM wallet_transactions wt
                               JOIN wallets w ON w.id = wt.wallet_id
                               WHERE w.user_id = pc.owner_user_id
                           ), 0) AS balance,
                           pc.issued_at
                    FROM physical_cards pc
                    JOIN users o ON o.id = pc.owner_user_id
                    LEFT JOIN users m ON m.id = pc.managed_by_user_id
                    WHERE pc.id = :cid
                    """
                ),
                {"cid": card_id},
            )
            .mappings()
            .first()
        )
        if not row:
            return None
        ids = self.db.execute(
            text(
                """
                SELECT scan_log_id FROM review_flags
                WHERE target_type = 'CARD' AND target_id = :cid AND scan_log_id IS NOT NULL
                UNION
                SELECT CAST(evidence->>'other_scan_id' AS uuid) FROM review_flags
                WHERE target_type = 'CARD' AND target_id = :cid AND evidence->>'other_scan_id' IS NOT NULL
                """
            ),
            {"cid": card_id},
        ).scalars()
        return {**dict(row), "suspicious_scans": self.list_scan_evidence(scan_ids=list(ids))}

    def list_scan_evidence(
        self,
        *,
        scan_ids: list[uuid.UUID] | None = None,
        device_id: uuid.UUID | None = None,
        around: tuple[int, int] | None = None,
    ) -> list[dict[str, Any]]:
        """Các lượt theo mã, hoặc hai lượt sát trước và sau khoảng `seq` bị thiếu của một máy."""
        if around is not None:
            cond = """sl.device_id = :did AND sl.device_seq IN (
                (SELECT MAX(device_seq) FROM scan_logs WHERE device_id = :did AND device_seq < :lo),
                (SELECT MIN(device_seq) FROM scan_logs WHERE device_id = :did AND device_seq > :hi)
            )"""
            params: dict[str, Any] = {"did": device_id, "lo": around[0], "hi": around[1]}
        else:
            cond, params = "sl.id = ANY(:ids)", {"ids": scan_ids or []}
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT sl.id AS scan_id, sl.device_seq, sl.scanned_at, sl.method,
                           r.id AS route_id, r.ref AS route_ref, r.name AS route_name,
                           sl.vehicle_plate, t.direction, rs_stop.name AS stop_name
                    FROM scan_logs sl
                    LEFT JOIN trips t ON t.id = sl.trip_id
                    LEFT JOIN shifts s ON s.id = t.shift_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    LEFT JOIN LATERAL (
                        SELECT st.name FROM route_stops rs
                        JOIN stops st ON st.id = rs.stop_id
                        WHERE rs.route_id = s.route_id
                          AND rs.direction = COALESCE(t.direction, 'OUT')
                          AND rs.seq = sl.stop_seq
                        LIMIT 1
                    ) rs_stop ON TRUE
                    WHERE {cond}
                    ORDER BY sl.scanned_at ASC, sl.id ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def lock_card_row(self, card_id: uuid.UUID) -> dict[str, Any] | None:
        # Lấy khóa cấp số trước dòng thẻ, cùng thứ tự với lock_card_suspected_clone
        next_blacklist_version(self.db)
        row = (
            self.db.execute(
                text(
                    """
                    SELECT pc.owner_user_id, pc.managed_by_user_id, pc.status,
                           EXISTS (
                               SELECT 1 FROM blacklist b
                               WHERE b.target_type = 'CARD' AND b.target_id = pc.id
                                 AND b.removed_at IS NULL AND b.reason IN ('RETURNED', 'REPLACED')
                           ) AS retired
                    FROM physical_cards pc
                    WHERE pc.id = :cid
                    FOR UPDATE OF pc
                    """
                ),
                {"cid": card_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def admin_lock_card(self, card_id: uuid.UUID, *, reason: str = "SUSPECTED_CLONE") -> bool:
        next_ver = next_blacklist_version(self.db)
        updated = self.db.execute(
            text(
                """
                UPDATE physical_cards
                SET status = 'LOCKED', locked_at = COALESCE(locked_at, now())
                WHERE id = :cid
                RETURNING id
                """
            ),
            {"cid": card_id},
        ).scalar_one_or_none()
        if updated is None:
            return False
        exists = self.db.execute(
            text(
                """
                SELECT id FROM blacklist
                WHERE target_type = 'CARD' AND target_id = :cid
                  AND removed_at IS NULL AND reason <> 'DEBT'
                LIMIT 1
                """
            ),
            {"cid": card_id},
        ).scalar_one_or_none()
        if exists is None:
            self.db.execute(
                text(
                    """
                    INSERT INTO blacklist (id, target_type, target_id, reason, version)
                    VALUES (:id, 'CARD', :cid, :reason, :ver)
                    """
                ),
                {"id": uuid.uuid4(), "cid": card_id, "reason": reason, "ver": next_ver},
            )
        else:
            self.db.execute(
                text("UPDATE blacklist SET version = :ver WHERE id = :id"),
                {"ver": next_ver, "id": exists},
            )
        return True

    def admin_unlock_card(self, card_id: uuid.UUID) -> bool:
        next_ver = next_blacklist_version(self.db)
        updated = self.db.execute(
            text(
                """
                UPDATE physical_cards
                SET status = 'ACTIVE', locked_at = NULL
                WHERE id = :cid
                RETURNING id
                """
            ),
            {"cid": card_id},
        ).scalar_one_or_none()
        if updated is None:
            return False
        self.db.execute(
            text(
                """
                UPDATE blacklist
                SET removed_at = now(), version = :ver
                WHERE target_type = 'CARD' AND target_id = :cid
                  AND removed_at IS NULL AND reason <> 'DEBT'
                """
            ),
            {"cid": card_id, "ver": next_ver},
        )
        return True

    # ---------- BE05: Review Flags ----------
    def has_open_chain_flag(self, device_id: uuid.UUID) -> bool:
        return bool(
            self.db.execute(
                text(
                    """
                    SELECT EXISTS (
                        SELECT 1 FROM review_flags
                        WHERE kind = 'CHAIN_GAP' AND target_type = 'DEVICE'
                          AND target_id = :did AND status = 'OPEN'
                    )
                    """
                ),
                {"did": device_id},
            ).scalar_one()
        )

    def get_flag_shift(self, shift_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT s.status, COALESCE(u.full_name, u.username, '') AS user_name,
                           (
                               SELECT COUNT(*) FROM scan_logs sl JOIN trips t ON t.id = sl.trip_id
                               WHERE t.shift_id = s.id AND sl.pos_result = 'GREEN'
                           ) AS scan_count
                    FROM shifts s JOIN users u ON u.id = s.user_id
                    WHERE s.id = :sid
                    """
                ),
                {"sid": shift_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def list_review_flags(
        self, *, status: str | None, limit: int, offset: int
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        cond = "1=1"
        if status:
            cond = "rf.status = :status"
            params["status"] = status
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT rf.id, rf.kind, rf.target_type, rf.target_id, rf.scan_log_id,
                           rf.evidence, rf.status, rf.conclusion, rf.created_at,
                           pc.uid AS card_uid,
                           u.phone AS user_phone, u.full_name AS user_name,
                           d.name AS device_name,
                           s.slip_code AS shift_slip,
                           tc.id AS company_id, tc.name AS company_name
                    FROM review_flags rf
                    LEFT JOIN physical_cards pc ON rf.target_type = 'CARD' AND pc.id = rf.target_id
                    LEFT JOIN users u ON rf.target_type = 'USER' AND u.id = rf.target_id
                    LEFT JOIN devices d ON rf.target_type = 'DEVICE' AND d.id = rf.target_id
                    LEFT JOIN shifts s ON rf.target_type = 'SHIFT' AND s.id = rf.target_id
                    LEFT JOIN transport_companies tc ON tc.id = COALESCE(d.company_id, s.company_id)
                    WHERE {cond}
                    ORDER BY rf.created_at DESC, rf.id DESC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_review_flag_by_id(self, flag_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT rf.id, rf.kind, rf.target_type, rf.target_id, rf.scan_log_id,
                           rf.evidence, rf.status, rf.conclusion, rf.created_at,
                           rf.company_seen_by, rf.company_seen_at,
                           seen_u.full_name AS company_seen_by_name,
                           pc.uid AS card_uid, pc.status AS card_status,
                           pc.owner_user_id AS card_owner_id, pc.managed_by_user_id AS card_managed_by_id,
                           u.phone AS user_phone, u.full_name AS user_name,
                           cp.guardian_user_id AS child_guardian_id, cp.display_name AS child_name,
                           d.name AS device_name, d.company_id AS device_company_id,
                           s.slip_code AS shift_slip, s.user_id AS shift_user_id, s.company_id AS shift_company_id,
                           tc.id AS company_id, tc.name AS company_name
                    FROM review_flags rf
                    LEFT JOIN physical_cards pc ON rf.target_type = 'CARD' AND pc.id = rf.target_id
                    LEFT JOIN users u ON rf.target_type = 'USER' AND u.id = rf.target_id
                    LEFT JOIN child_passes cp ON rf.target_type = 'CHILD_PASS' AND cp.id = rf.target_id
                    LEFT JOIN devices d ON rf.target_type = 'DEVICE' AND d.id = rf.target_id
                    LEFT JOIN shifts s ON rf.target_type = 'SHIFT' AND s.id = rf.target_id
                    LEFT JOIN users seen_u ON seen_u.id = rf.company_seen_by
                    LEFT JOIN transport_companies tc ON tc.id = COALESCE(d.company_id, s.company_id)
                    WHERE rf.id = :fid
                    """
                ),
                {"fid": flag_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def lock_review_flag_row(self, flag_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text("SELECT * FROM review_flags WHERE id = :fid FOR UPDATE"),
                {"fid": flag_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_latest_flag_support_ticket(self, flag_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT st.id, st.status, st.resolution, st.created_at, st.resolved_at,
                           st.user_id, h.full_name AS handled_by_name
                    FROM support_tickets st
                    LEFT JOIN users h ON h.id = st.handled_by
                    WHERE st.review_flag_id = :fid
                    ORDER BY st.created_at DESC
                    LIMIT 1
                    """
                ),
                {"fid": flag_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def card_locked_by_customer(self, card_id: uuid.UUID) -> bool:
        return bool(
            self.db.execute(
                text(
                    "SELECT 1 FROM blacklist WHERE target_type = 'CARD' AND target_id = :cid "
                    "AND removed_at IS NULL AND reason IN ('LOST', 'LOCKED_BY_OWNER') LIMIT 1"
                ),
                {"cid": card_id},
            ).first()
        )

    def maybe_clear_device_suspicious(self, device_id: uuid.UUID) -> bool:
        """Gỡ nhãn suspicious chỉ khi máy không còn lượt nghi vấn OPEN và không còn yêu cầu kiểm tra chưa xong."""
        locked = self.db.execute(
            text("SELECT id FROM devices WHERE id = :did FOR UPDATE"),
            {"did": device_id},
        ).first()
        if not locked:
            return False
        has_open_flag = self.db.execute(
            text(
                """
                SELECT 1 FROM review_flags
                WHERE target_type = 'DEVICE' AND target_id = :did AND status = 'OPEN'
                LIMIT 1
                """
            ),
            {"did": device_id},
        ).first()
        if has_open_flag:
            return False
        has_open_ticket = self.db.execute(
            text(
                """
                SELECT 1 FROM support_tickets
                WHERE device_id = :did AND review_flag_id IS NOT NULL AND status <> 'RESOLVED'
                LIMIT 1
                """
            ),
            {"did": device_id},
        ).first()
        if has_open_ticket:
            return False
        self.db.execute(
            text("UPDATE devices SET suspicious = FALSE WHERE id = :did"),
            {"did": device_id},
        )
        return True

    def mark_review_flag_company_seen(self, flag_id: uuid.UUID, seen_by: uuid.UUID) -> bool:
        updated = self.db.execute(
            text(
                """
                UPDATE review_flags
                SET company_seen_by = COALESCE(company_seen_by, :by),
                    company_seen_at = COALESCE(company_seen_at, now())
                WHERE id = :fid AND target_type = 'SHIFT' AND status = 'CONFIRMED'
                RETURNING id
                """
            ),
            {"fid": flag_id, "by": seen_by},
        ).scalar_one_or_none()
        return updated is not None

    def resolve_review_flag(
        self, flag_id: uuid.UUID, *, status: str, conclusion: str, reviewed_by: uuid.UUID
    ) -> bool:
        updated = self.db.execute(
            text(
                """
                UPDATE review_flags
                SET status = :status,
                    conclusion = :conclusion,
                    reviewed_by = :by,
                    reviewed_at = now()
                WHERE id = :fid AND status = 'OPEN'
                RETURNING id
                """
            ),
            {"fid": flag_id, "status": status, "conclusion": conclusion, "by": reviewed_by},
        ).scalar_one_or_none()
        return updated is not None

    # ---------- BE13: COMPANION, CHILD_QR, chống khai khống, nhắc hết hạn ----------
    def get_parent_scan_in_trip(self, parent_scan_id: uuid.UUID, trip_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, user_id, trip_id, pos_result, method
                    FROM scan_logs
                    WHERE id = :sid AND trip_id = :tid AND tap = 'ON'
                      AND pos_result = 'GREEN' AND method IN ('QR', 'NFC')
                    """
                ),
                {"sid": parent_scan_id, "tid": trip_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def count_companions_for_scan(self, parent_scan_id: uuid.UUID) -> int:
        val = self.db.execute(
            text(
                """
                SELECT COUNT(*) FROM scan_logs
                WHERE companion_of_id = :sid AND method = 'COMPANION' AND pos_result = 'GREEN'
                """
            ),
            {"sid": parent_scan_id},
        ).scalar()
        return int(val or 0)

    def get_child_pass(self, child_pass_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until
                    FROM child_passes
                    WHERE id = :cid
                    """
                ),
                {"cid": child_pass_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def is_child_pass_blacklisted(self, child_pass_id: uuid.UUID, qr_version: int) -> str | None:
        row = self.db.execute(
            text(
                """
                SELECT reason FROM blacklist
                WHERE target_type = 'CHILD_PASS'
                  AND target_id = :tid
                  AND removed_at IS NULL
                  AND (child_qr_version IS NULL OR child_qr_version >= :ver)
                ORDER BY created_at DESC
                LIMIT 1
                """
            ),
            {"tid": child_pass_id, "ver": qr_version},
        ).scalar_one_or_none()
        return str(row) if row else None

    def get_child_code_blocked_at(self, child_pass_id: uuid.UUID, qr_version: int) -> datetime | None:
        """Lúc mã phiên bản này bắt đầu bị khóa hoặc đổi; None = không rõ."""
        return self.db.execute(
            text(
                """
                SELECT MIN(created_at) FROM blacklist
                WHERE target_type = 'CHILD_PASS' AND target_id = :tid AND removed_at IS NULL
                  AND (child_qr_version IS NULL OR child_qr_version >= :ver)
                """
            ),
            {"tid": child_pass_id, "ver": qr_version},
        ).scalar_one_or_none()

    def count_child_scans_on_date(self, child_pass_id: uuid.UUID, business_date: date, tz: str) -> int:
        val = self.db.execute(
            text(
                """
                SELECT COUNT(*) FROM scan_logs
                WHERE child_pass_id = :cid
                  AND method = 'CHILD_QR'
                  AND pos_result = 'GREEN'
                  AND (scanned_at AT TIME ZONE :tz)::date = :d
                """
            ),
            {"cid": child_pass_id, "d": business_date, "tz": tz},
        ).scalar()
        return int(val or 0)

    def find_cccd_scans_other_bus(
        self,
        *,
        cccd_hash: str,
        vehicle_plate: str | None,
        occurred_at: datetime,
        window: timedelta,
        exclude_scan_id: uuid.UUID,
    ) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, vehicle_plate, scanned_at
                    FROM scan_logs
                    WHERE method = 'CCCD'
                      AND cccd_hash = :h
                      AND pos_result = 'GREEN'
                      AND id <> :excl
                      AND vehicle_plate IS DISTINCT FROM :plate
                      AND scanned_at BETWEEN :lo AND :hi
                    ORDER BY scanned_at DESC
                    LIMIT 1
                    """
                ),
                {
                    "h": cccd_hash,
                    "plate": vehicle_plate,
                    "excl": exclude_scan_id,
                    "lo": occurred_at - window,
                    "hi": occurred_at + window,
                },
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def find_child_scans_other_bus(
        self,
        *,
        child_pass_id: uuid.UUID,
        vehicle_plate: str | None,
        occurred_at: datetime,
        window: timedelta,
        exclude_scan_id: uuid.UUID,
    ) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, vehicle_plate, scanned_at
                    FROM scan_logs
                    WHERE method = 'CHILD_QR'
                      AND child_pass_id = :cid
                      AND pos_result = 'GREEN'
                      AND id <> :excl
                      AND vehicle_plate IS DISTINCT FROM :plate
                      AND scanned_at BETWEEN :lo AND :hi
                    ORDER BY scanned_at DESC
                    LIMIT 1
                    """
                ),
                {
                    "cid": child_pass_id,
                    "plate": vehicle_plate,
                    "excl": exclude_scan_id,
                    "lo": occurred_at - window,
                    "hi": occurred_at + window,
                },
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def has_later_boarding_scan(self, user_id: uuid.UUID, occurred_at: datetime, *, exclude: uuid.UUID) -> bool:
        val = self.db.execute(
            text(
                """
                SELECT 1 FROM scan_logs
                WHERE user_id = :uid
                  AND tap = 'ON'
                  AND pos_result = 'GREEN'
                  AND method IN ('QR', 'NFC')
                  AND scanned_at >= :ts
                  AND id <> :excl
                LIMIT 1
                """
            ),
            {"uid": user_id, "ts": occurred_at, "excl": exclude},
        ).scalar()
        return bool(val)

    def send_expiry_reminder_once(
        self, *, user_id: uuid.UUID, kind: str, target_id: uuid.UUID, expiry_date: date, title: str, body: str
    ) -> bool:
        return Be13Service(self.db).remind_once(user_id, kind, target_id, expiry_date, title, body)

    # ---------- MANUAL_HIGH theo tỷ lệ ----------
    def list_shift_boarding_scans(self, shift_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT sl.method, sl.manual_reason, sl.trip_id, sl.scanned_at
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    WHERE t.shift_id = :sid AND sl.tap = 'ON' AND sl.pos_result = 'GREEN'
                    """
                ),
                {"sid": shift_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def has_open_manual_ratio_flag(self, shift_id: uuid.UUID) -> bool:
        return (
            self.db.execute(
                text(
                    """
                    SELECT 1 FROM review_flags
                    WHERE kind = 'MANUAL_HIGH' AND target_type = 'SHIFT' AND target_id = :sid
                      AND status = 'OPEN' AND evidence->>'reason' = 'HIGH_RATIO'
                    LIMIT 1
                    """
                ),
                {"sid": shift_id},
            ).scalar()
            is not None
        )
