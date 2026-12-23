from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.security import DataScope, ExitReaderScope, create_exit_reader_token
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.pos_ops.domain.exit_reader_models import (
    AssignVehicleRequest,
    ExitReaderAuthRequest,
    ExitReaderPositionRequest,
    ExitReaderSyncRequest,
    ExitReaderTapRequest,
)


class ExitReaderService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.settings = get_settings()
        self.fare_svc = FareWalletService(db)

    def _today_vn(self):
        return datetime.now(ZoneInfo(self.settings.business_timezone)).date()

    # ---------- IT assigns EXIT_READER to vehicle (max 1 ACTIVE per plate in DB) ----------
    def assign_vehicle(self, scope: DataScope, device_id: uuid.UUID, body: AssignVehicleRequest) -> dict[str, Any]:
        plate = body.vehicle_plate.strip().upper()
        dev = (
            self.db.execute(
                text("SELECT id, company_id, kind, status, vehicle_plate FROM devices WHERE id = :id FOR UPDATE"),
                {"id": device_id},
            )
            .mappings()
            .first()
        )
        if not dev or dev["company_id"] != scope.company_id:
            raise not_found("Thiết bị")
        if dev["kind"] != "EXIT_READER":
            raise ProblemException(
                status=422,
                code="INVALID_DEVICE_KIND",
                title="Loại máy không hợp lệ",
                detail="Chỉ gắn biển số xe cho thiết bị loại EXIT_READER.",
            )
        try:
            with self.db.begin_nested():
                self.db.execute(
                    text("UPDATE devices SET vehicle_plate = :p WHERE id = :id"),
                    {"id": device_id, "p": plate},
                )
        except IntegrityError as exc:
            raise ProblemException(
                status=409,
                code="VEHICLE_HAS_EXIT_READER",
                title="Xe đã có đầu đọc",
                detail=f"Xe {plate} đã có một đầu đọc cửa ra đang hoạt động (tối đa 1 đầu đọc/xe).",
            ) from exc
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="DEVICE_ASSIGN_VEHICLE",
            entity="devices",
            entity_id=device_id,
            before={"vehicle_plate": dev["vehicle_plate"]},
            after={"vehicle_plate": plate},
        )
        return {"device_id": str(device_id), "vehicle_plate": plate, "status": dev["status"]}

    # ---------- Device-only auth ----------
    def auth(self, body: ExitReaderAuthRequest) -> dict[str, Any]:
        dev = (
            self.db.execute(
                text("SELECT id, company_id, kind, status, vehicle_plate, name FROM devices WHERE id = :id"),
                {"id": body.device_id},
            )
            .mappings()
            .first()
        )
        if not dev or dev["kind"] != "EXIT_READER" or dev["status"] != "ACTIVE":
            raise ProblemException(
                status=403,
                code="DEVICE_NOT_ACTIVE",
                title="Đầu đọc chưa sẵn sàng",
                detail="Thiết bị không phải đầu đọc cửa ra đang hoạt động.",
            )
        token, ttl = create_exit_reader_token(device_id=dev["id"], company_id=dev["company_id"])
        self.db.execute(text("UPDATE devices SET last_used_at = now() WHERE id = :id"), {"id": dev["id"]})
        return {
            "access_token": token,
            "token_type": "bearer",
            "expires_in": ttl,
            "device": {
                "id": str(dev["id"]),
                "name": dev["name"],
                "kind": dev["kind"],
                "vehicle_plate": dev["vehicle_plate"],
            },
        }

    # ---------- Daily vehicle schedule ----------
    def get_schedule(self, scope: ExitReaderScope) -> dict[str, Any]:
        if not scope.vehicle_plate:
            return {"items": []}
        today = self._today_vn()
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT DISTINCT r.id AS route_id, r.ref AS route_ref, r.name AS route_name,
                           rv.fare_mode, rv.exit_methods, r.exit_methods_suspended,
                           sa.vehicle_plate
                    FROM shift_assignments sa
                    JOIN routes r ON r.id = sa.route_id
                    LEFT JOIN LATERAL (
                        SELECT fare_mode, exit_methods FROM route_versions
                        WHERE route_id = r.id AND valid_from <= :today
                        ORDER BY valid_from DESC LIMIT 1
                    ) rv ON TRUE
                    WHERE sa.vehicle_plate = :plate
                      AND sa.work_date = :today
                      AND sa.status IN ('PUBLISHED', 'OPEN')
                    ORDER BY r.ref ASC
                    """
                ),
                {"plate": scope.vehicle_plate, "today": today},
            )
            .mappings()
            .all()
        )
        items = []
        for r in rows:
            raw_methods = (r["exit_methods"] or "APP,READER").strip()
            methods = [m.strip() for m in raw_methods.split(",") if m.strip() and m.strip() != "NONE"]
            suspended = {m.strip() for m in (r["exit_methods_suspended"] or "").split(",") if m.strip()}
            active_methods = [m for m in methods if m not in suspended]
            items.append(
                {
                    "route_id": str(r["route_id"]),
                    "route_ref": r["route_ref"],
                    "route_name": r["route_name"],
                    "direction": "OUT",
                    "fare_mode": r["fare_mode"] or "FLAT",
                    "exit_methods": active_methods,
                    "vehicle_plate": r["vehicle_plate"],
                    "reader_enabled": (r["fare_mode"] == "STOP_COUNT") and ("READER" in active_methods),
                }
            )
        return {"items": items}

    # ---------- Single exit tap (NEVER returns RED!) ----------
    def _resolve_user_from_tap(self, body: ExitReaderTapRequest) -> tuple[uuid.UUID | None, uuid.UUID | None]:
        user_id = body.user_id
        card_id: uuid.UUID | None = None
        if body.card_uid:
            c = (
                self.db.execute(
                    text("SELECT id, owner_user_id FROM physical_cards WHERE uid = :u"),
                    {"u": body.card_uid.strip()},
                )
                .mappings()
                .first()
            )
            if c:
                card_id = c["id"]
                if not user_id:
                    user_id = c["owner_user_id"]
        return user_id, card_id

    def _find_matching_boarding(
        self, user_id: uuid.UUID, vehicle_plate: str | None, tap_time: datetime
    ) -> dict[str, Any] | None:
        window_start = tap_time - timedelta(hours=4)
        row = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.trip_id, s.stop_seq, s.scanned_at, s.vehicle_plate,
                           s.fare_charged, COALESCE(t.incident, FALSE) AS incident
                    FROM scan_logs s
                    LEFT JOIN trips t ON t.id = s.trip_id
                    WHERE s.user_id = :uid
                      AND s.tap = 'ON'
                      AND s.scanned_at BETWEEN :ws AND :te
                      AND (
                          COALESCE(t.incident, FALSE) = TRUE
                          OR CAST(:plate AS text) IS NULL
                          OR s.vehicle_plate = CAST(:plate AS text)
                      )
                    ORDER BY s.scanned_at DESC
                    LIMIT 1
                    """
                ),
                {"uid": user_id, "ws": window_start, "te": tap_time, "plate": vehicle_plate},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def _wallet_balance(self, user_id: uuid.UUID) -> int:
        val = self.db.execute(
            text(
                """
                SELECT COALESCE(SUM(wt.amount), 0)
                FROM wallet_transactions wt
                JOIN wallets w ON w.id = wt.wallet_id
                WHERE w.user_id = :uid AND wt.type NOT IN ('CARD_DEPOSIT', 'DEPOSIT_REFUND')
                """
            ),
            {"uid": user_id},
        ).scalar_one()
        return int(val)

    def tap(self, scope: ExitReaderScope, body: ExitReaderTapRequest) -> dict[str, Any]:
        # 1. Idempotency: replay returns DUPLICATE without recalculating/refunding twice
        existing = (
            self.db.execute(
                text(
                    """
                    SELECT id, stop_seq, matched_on_id, mode, pos_result
                    FROM scan_logs WHERE id = :id
                    """
                ),
                {"id": body.event_id},
            )
            .mappings()
            .first()
        )
        if existing:
            return {
                "event_id": str(body.event_id),
                "result": "YELLOW" if existing["pos_result"] == "YELLOW" else "GREEN",
                "message": "Đã quẹt xuống",
                "mode": "DUPLICATE",
                "matched_on_id": str(existing["matched_on_id"]) if existing["matched_on_id"] else None,
                "stop_seq": existing["stop_seq"],
                "refund_amount": 0,
            }

        tap_time = body.scanned_at or datetime.now(timezone.utc)
        user_id, card_id = self._resolve_user_from_tap(body)
        if not user_id:
            return {
                "event_id": str(body.event_id),
                "result": "GRAY",
                "message": "Không tìm thấy lượt lên · không hoàn chênh",
                "mode": "PENDING",
                "matched_on_id": None,
                "stop_seq": body.stop_seq,
                "refund_amount": 0,
            }

        # 2. Anti-passback: duplicate exit tap within 10 minutes on same vehicle -> YELLOW (never RED!)
        recent_dup = self.db.execute(
            text(
                """
                SELECT 1 FROM scan_logs
                WHERE user_id = :uid AND tap = 'OFF'
                  AND vehicle_plate IS NOT DISTINCT FROM :plate
                  AND scanned_at BETWEEN :ws AND :te
                LIMIT 1
                """
            ),
            {
                "uid": user_id,
                "plate": scope.vehicle_plate,
                "ws": tap_time - timedelta(minutes=10),
                "te": tap_time,
            },
        ).scalar_one_or_none()
        if recent_dup:
            return {
                "event_id": str(body.event_id),
                "result": "YELLOW",
                "message": "Đã quẹt xuống",
                "mode": "DUPLICATE",
                "stop_seq": body.stop_seq,
                "refund_amount": 0,
            }

        # 3. Try matching boarding scan (same vehicle_plate unless incident)
        boarding = self._find_matching_boarding(user_id, scope.vehicle_plate, tap_time)
        if not boarding:
            # Lượt xuống về trước lượt lên: lưu PENDING để ghép khi lượt lên đồng bộ về
            self.db.execute(
                text(
                    """
                    INSERT INTO scan_logs (
                        id, device_id, device_seq, prev_hmac, trip_id, tap, vehicle_plate,
                        stop_seq, method, user_id, card_id, raw_card_uid, scanned_at,
                        lat, lng, mode, pos_result
                    ) VALUES (
                        :id, :did, :dseq, NULL, NULL, 'OFF', :plate,
                        :stop, :method, :uid, :cid, :raw_uid, :sat,
                        :lat, :lng, 'PENDING', 'GREEN'
                    )
                    """
                ),
                {
                    "id": body.event_id,
                    "did": scope.device_id,
                    "dseq": body.device_seq,
                    "plate": scope.vehicle_plate,
                    "stop": body.stop_seq,
                    "method": body.method,
                    "uid": user_id,
                    "cid": card_id,
                    "raw_uid": body.card_uid,
                    "sat": tap_time,
                    "lat": body.lat,
                    "lng": body.lng,
                },
            )
            return {
                "event_id": str(body.event_id),
                "result": "GREEN",
                "message": "Đã ghi nhận xuống · hoàn chênh tính sau",
                "mode": "PENDING",
                "matched_on_id": None,
                "stop_seq": body.stop_seq,
                "refund_amount": 0,
            }

        # 4. If APP_GPS already matched this boarding scan, reader takes priority!
        # Clear matched_on_id on prior APP_GPS exit (append-only safe: only matched_on_id is updatable).
        self.db.execute(
            text(
                """
                UPDATE scan_logs
                SET matched_on_id = NULL
                WHERE matched_on_id = :bid AND tap = 'OFF' AND method = 'APP_GPS'
                """
            ),
            {"bid": boarding["id"]},
        )

        # Insert EXIT_READER exit scan linked to boarding_id
        self.db.execute(
            text(
                """
                INSERT INTO scan_logs (
                    id, device_id, device_seq, prev_hmac, trip_id, tap, vehicle_plate,
                    stop_seq, matched_on_id, method, user_id, card_id, raw_card_uid,
                    scanned_at, lat, lng, mode, pos_result
                ) VALUES (
                    :id, :did, :dseq, NULL, NULL, 'OFF', :plate,
                    :stop, :bid, :method, :uid, :cid, :raw_uid,
                    :sat, :lat, :lng, 'ONLINE', 'GREEN'
                )
                """
            ),
            {
                "id": body.event_id,
                "did": scope.device_id,
                "dseq": body.device_seq,
                "plate": scope.vehicle_plate,
                "stop": body.stop_seq,
                "bid": boarding["id"],
                "method": body.method,
                "uid": user_id,
                "cid": card_id,
                "raw_uid": body.card_uid,
                "sat": tap_time,
                "lat": body.lat,
                "lng": body.lng,
            },
        )

        bal_before = self._wallet_balance(user_id)
        # Reuse canonical FareWalletService.recalculate_week_scans_in_tx (NO second fare path!)
        self.fare_svc.recalculate_week_scans_in_tx(
            user_id,
            boarding["scanned_at"],
            ledger_ids={boarding["id"]: body.event_id},
        )
        bal_after = self._wallet_balance(user_id)
        refund_delta = bal_after - bal_before
        stops_traveled = max(1, int(body.stop_seq) - int(boarding["stop_seq"] or 1))
        if refund_delta >= 0:
            msg = f"Đã ghi nhận xuống · Đi {stops_traveled} trạm · Hoàn {refund_delta:,}đ"
        else:
            msg = f"Đã ghi nhận xuống · Đi {stops_traveled} trạm · Điều chỉnh {abs(refund_delta):,}đ"
        return {
            "event_id": str(body.event_id),
            "result": "GREEN",
            "message": msg,
            "mode": "ONLINE",
            "matched_on_id": str(boarding["id"]),
            "stop_seq": body.stop_seq,
            "stops_traveled": stops_traveled,
            "refund_amount": refund_delta,
        }

    # ---------- Batch offline sync ----------
    def sync(self, scope: ExitReaderScope, body: ExitReaderSyncRequest) -> dict[str, Any]:
        results = [self.tap(scope, ev) for ev in body.events]
        return {"processed": len(results), "results": results}

    # ---------- Reconcile exit taps that arrived BEFORE boarding scans ----------
    def reconcile_pending_exit_taps(self, user_id: uuid.UUID) -> int:
        pending = (
            self.db.execute(
                text(
                    """
                    SELECT id, vehicle_plate, stop_seq, scanned_at
                    FROM scan_logs
                    WHERE user_id = :uid AND tap = 'OFF' AND matched_on_id IS NULL AND mode = 'PENDING'
                    ORDER BY scanned_at ASC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        matched_count = 0
        for p in pending:
            boarding = self._find_matching_boarding(user_id, p["vehicle_plate"], p["scanned_at"])
            if not boarding:
                continue
            self.db.execute(
                text(
                    """
                    UPDATE scan_logs SET matched_on_id = NULL
                    WHERE matched_on_id = :bid AND tap = 'OFF' AND method = 'APP_GPS'
                    """
                ),
                {"bid": boarding["id"]},
            )
            self.db.execute(
                text("UPDATE scan_logs SET matched_on_id = :bid WHERE id = :id"),
                {"id": p["id"], "bid": boarding["id"]},
            )
            self.fare_svc.recalculate_week_scans_in_tx(
                user_id,
                boarding["scanned_at"],
                ledger_ids={boarding["id"]: p["id"]},
            )
            matched_count += 1
        return matched_count

    # ---------- Vehicle positions (EXIT_READER priority over POS) ----------
    def submit_position(self, scope: ExitReaderScope, body: ExitReaderPositionRequest) -> dict[str, Any]:
        rec_at = body.recorded_at or datetime.now(timezone.utc)
        pos_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO vehicle_positions (id, device_id, vehicle_plate, lat, lng, accuracy_m, source, recorded_at)
                VALUES (:id, :did, :plate, :lat, :lng, :acc, 'EXIT_READER', :rat)
                """
            ),
            {
                "id": pos_id,
                "did": scope.device_id,
                "plate": scope.vehicle_plate,
                "lat": body.lat,
                "lng": body.lng,
                "acc": body.accuracy_m,
                "rat": rec_at,
            },
        )
        return {"id": str(pos_id), "source": "EXIT_READER", "recorded_at": rec_at.isoformat()}
