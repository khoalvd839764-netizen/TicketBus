from __future__ import annotations

import base64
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
from app.core.crypto import get_cert_public_key_b64, verify_dynamic_qr
from app.core.security import DataScope, ExitReaderScope, create_exit_reader_token
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from app.modules.identity.application.device_service import DeviceService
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
        # A8: xe phải thuộc đơn vị vận tải của IT và đang hoạt động
        veh = (
            self.db.execute(
                text("SELECT id, status FROM vehicles WHERE company_id = :cid AND plate = :p"),
                {"cid": scope.company_id, "p": plate},
            )
            .mappings()
            .first()
        )
        if not veh:
            raise ProblemException(
                status=404,
                code="VEHICLE_NOT_FOUND",
                title="Không tìm thấy xe",
                detail=f"Biển số {plate} không thuộc danh sách xe của đơn vị.",
            )
        if veh["status"] != "ACTIVE":
            raise ProblemException(
                status=409,
                code="VEHICLE_INACTIVE",
                title="Xe không hoạt động",
                detail=f"Xe {plate} đang ngừng hoạt động, không thể gắn đầu đọc.",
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

    # ---------- Device-only auth (chữ ký ECDSA P-256 trên nonce dùng một lần) ----------
    def auth(self, body: ExitReaderAuthRequest) -> dict[str, Any]:
        pk_der = DeviceService(self.db)._verify_proof(
            client="exit_reader",
            public_key=body.public_key,
            challenge_id=body.challenge_id,
            signature=body.signature,
            user_id=None,
        )
        dev = (
            self.db.execute(
                text(
                    """
                    SELECT id, company_id, kind, status, vehicle_plate, name
                    FROM devices WHERE public_key = :pk AND kind = 'EXIT_READER'
                    LIMIT 1
                    """
                ),
                {"pk": pk_der},
            )
            .mappings()
            .first()
        )
        if not dev or dev["status"] != "ACTIVE":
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

    # ---------- Single exit tap (NEVER returns RED!; A3: không nhận user_id từ client) ----------
    def _resolve_user_from_tap(self, body: ExitReaderTapRequest, tap_time: datetime) -> tuple[uuid.UUID | None, uuid.UUID | None]:
        if body.method == "QR":
            if not body.qr_token:
                return None, None
            try:
                payload = verify_dynamic_qr(
                    body.qr_token,
                    base64.b64decode(get_cert_public_key_b64()),
                    now_sec=int(tap_time.timestamp()),
                )
                return payload.subject_id, None
            except ValueError:
                return None, None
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
                return c["owner_user_id"], c["id"]
        return None, None

    def _find_matching_boarding(
        self, user_id: uuid.UUID, vehicle_plate: str | None, tap_time: datetime
    ) -> dict[str, Any] | None:
        window_start = tap_time - timedelta(hours=4)
        row = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.trip_id, s.stop_seq, s.scanned_at, s.vehicle_plate,
                           s.fare_charged, s.exit_methods,
                           COALESCE(t.incident, FALSE) AS incident,
                           sh.route_id
                    FROM scan_logs s
                    LEFT JOIN trips t ON t.id = s.trip_id
                    LEFT JOIN shifts sh ON sh.id = t.shift_id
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

    def _is_reader_enabled_at_boarding(self, boarding: dict[str, Any]) -> bool:
        """A4: kiểm cách READER đã bật LÚC LÊN XE và tuyến tính theo số trạm."""
        route_id = boarding.get("route_id")
        if not route_id:
            return False
        board_date = boarding["scanned_at"].astimezone(ZoneInfo(self.settings.business_timezone)).date()
        fare_mode = self.db.execute(
            text(
                """
                SELECT fare_mode FROM route_versions
                WHERE route_id = :rid AND valid_from <= :d
                ORDER BY valid_from DESC LIMIT 1
                """
            ),
            {"rid": route_id, "d": board_date},
        ).scalar_one_or_none()
        if fare_mode != "STOP_COUNT":
            return False
        raw_methods = (boarding.get("exit_methods") or "").strip()
        if not raw_methods:
            return True
        if raw_methods.upper() == "NONE":
            return False
        methods = {m.strip().upper() for m in raw_methods.split(",") if m.strip()}
        return "READER" in methods

    def _wallet_balance(self, user_id: uuid.UUID) -> int:
        repo = FareWalletRepository(self.db)
        wallet = repo.ensure_wallet(user_id)
        return repo.compute_balance(wallet["id"])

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
        user_id, card_id = self._resolve_user_from_tap(body, tap_time)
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

        # A4: kiểm cách READER đã bật lúc lên xe và tuyến tính theo số trạm
        if not self._is_reader_enabled_at_boarding(boarding):
            return {
                "event_id": str(body.event_id),
                "result": "GRAY",
                "message": "Không cần quẹt xuống",
                "mode": "ONLINE",
                "matched_on_id": str(boarding["id"]),
                "stop_seq": body.stop_seq,
                "refund_amount": 0,
            }

        # A5: đã quẹt đầu đọc cửa ra cho cùng lượt lên (kể cả sau 10 phút) -> không hoàn thêm
        already_reader = self.db.execute(
            text(
                """
                SELECT 1 FROM scan_logs
                WHERE matched_on_id = :bid AND tap = 'OFF' AND method IN ('QR', 'NFC')
                LIMIT 1
                """
            ),
            {"bid": boarding["id"]},
        ).scalar_one_or_none()
        if already_reader:
            return {
                "event_id": str(body.event_id),
                "result": "YELLOW",
                "message": "Đã quẹt xuống",
                "mode": "DUPLICATE",
                "matched_on_id": str(boarding["id"]),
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

    # ---------- Batch offline sync (A3: kiểm device_seq & chuỗi băm khi thiết bị có hmac_key_enc) ----------
    def sync(self, scope: ExitReaderScope, body: ExitReaderSyncRequest) -> dict[str, Any]:
        import hashlib
        import hmac

        from app.core.crypto import decrypt_secret_key

        dev = (
            self.db.execute(
                text("SELECT id, hmac_key_enc, last_seq, last_hmac FROM devices WHERE id = :id FOR UPDATE"),
                {"id": scope.device_id},
            )
            .mappings()
            .first()
        )
        hmac_key = base64.b64decode(decrypt_secret_key(bytes(dev["hmac_key_enc"]))) if dev and dev["hmac_key_enc"] else None
        last_seq = int(dev["last_seq"]) if dev and dev["last_seq"] is not None else 0
        last_hmac_hex = bytes(dev["last_hmac"]).hex() if dev and dev["last_hmac"] else None

        results: list[dict[str, Any]] = []
        for ev in body.events:
            if hmac_key is not None:
                if ev.device_seq is None or not ev.hmac_hex:
                    raise ProblemException(
                        status=422,
                        code="MISSING_HMAC_CHAIN",
                        title="Thiếu chuỗi băm thiết bị",
                        detail="Sự kiện offline bắt buộc có device_seq và hmac_hex.",
                    )
                if ev.device_seq <= last_seq:
                    # Event cũ đã xử lý -> idempotency qua tap()
                    results.append(self.tap(scope, ev))
                    continue
                if ev.device_seq != last_seq + 1 or (last_hmac_hex and (ev.prev_hmac_hex or "").lower() != last_hmac_hex):
                    raise ProblemException(
                        status=409,
                        code="HMAC_CHAIN_BROKEN",
                        title="Chuỗi băm không hợp lệ",
                        detail=f"Kỳ vọng device_seq={last_seq + 1}, nhận được {ev.device_seq}.",
                    )
                payload = f"{ev.event_id}|{ev.device_seq}|{ev.method}|{ev.card_uid or ''}|{ev.qr_token or ''}|{ev.stop_seq}"
                msg = ((ev.prev_hmac_hex or "") + payload).encode("utf-8")
                expected_hex = hmac.new(hmac_key, msg, hashlib.sha256).hexdigest()
                if not hmac.compare_digest(expected_hex, ev.hmac_hex.strip().lower()):
                    raise ProblemException(
                        status=409,
                        code="HMAC_INVALID",
                        title="Chữ ký HMAC không khớp",
                        detail=f"Sự kiện {ev.event_id} có hmac_hex không hợp lệ.",
                    )
                res = self.tap(scope, ev)
                last_seq = ev.device_seq
                last_hmac_hex = expected_hex
                self.db.execute(
                    text("UPDATE devices SET last_seq = :seq, last_hmac = :lh WHERE id = :id"),
                    {"id": scope.device_id, "seq": last_seq, "lh": bytes.fromhex(last_hmac_hex)},
                )
                results.append(res)
            else:
                results.append(self.tap(scope, ev))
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
