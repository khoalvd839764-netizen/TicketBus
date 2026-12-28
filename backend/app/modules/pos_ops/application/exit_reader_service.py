from __future__ import annotations

import base64
import hmac
import math
import uuid
from datetime import datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.crypto import cert_key_id, decrypt_secret_key, get_cert_public_key_b64, verify_dynamic_qr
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
from app.modules.pos_ops.domain.hmac_chain import compute_exit_event_hmac_hex, exit_event_payload
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository

# Xa mọi trạm hơn mức này thì không suy ra trạm xuống từ GPS (cùng ngưỡng với app)
_MAX_STOP_DISTANCE_M = 500


def _distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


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
        if dev["status"] == "REVOKED":
            raise ProblemException(
                status=409,
                code="DEVICE_ALREADY_REVOKED",
                title="Thiết bị đã thu hồi",
                detail="Không thể đổi xe cho đầu đọc đã thu hồi.",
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
        if dev["vehicle_plate"] == plate:
            return {"device_id": str(device_id), "vehicle_plate": plate, "status": dev["status"]}
        other_active = self.db.execute(
            text(
                """
                SELECT 1 FROM devices
                WHERE kind = 'EXIT_READER' AND status = 'ACTIVE'
                  AND vehicle_plate = :p AND id <> :id
                LIMIT 1
                """
            ),
            {"p": plate, "id": device_id},
        ).first()
        if other_active:
            raise ProblemException(
                status=409,
                code="VEHICLE_HAS_EXIT_READER",
                title="Xe đã có đầu đọc",
                detail=f"Xe {plate} đã có một đầu đọc cửa ra đang hoạt động (tối đa 1 đầu đọc/xe).",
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
                    SELECT *
                    FROM devices WHERE public_key = :pk AND kind = 'EXIT_READER'
                    ORDER BY status = 'REVOKED', enrolled_at DESC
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
                detail=(
                    "Đầu đọc cửa ra đang bị tạm khóa, liên hệ IT đơn vị."
                    if dev and dev["status"] == "SUSPENDED"
                    else "Thiết bị không phải đầu đọc cửa ra đang hoạt động."
                ),
                extensions={"device_status": dev["status"]} if dev else None,
            )
        token, ttl = create_exit_reader_token(device_id=dev["id"], company_id=dev["company_id"])
        self.db.execute(text("UPDATE devices SET last_used_at = now() WHERE id = :id"), {"id": dev["id"]})
        certificate, hmac_key = DeviceService(self.db).device_credentials(dict(dev))
        return {
            "access_token": token,
            "token_type": "bearer",
            "expires_in": ttl,
            "device": {
                "id": str(dev["id"]),
                "name": dev["name"],
                "kind": dev["kind"],
                "vehicle_plate": dev["vehicle_plate"],
                "certificate": certificate,
            },
            # Giống POS: chỉ trả cho máy vừa ký nonce bằng khóa riêng
            "hmac_key": hmac_key,
            "event_chain": (
                {"last_seq": int(dev["last_seq"]), "last_hmac_hex": bytes(dev["last_hmac"]).hex()}
                if dev["last_seq"] is not None and dev["last_hmac"]
                else None
            ),
        }

    # ---------- Daily vehicle schedule ----------
    def get_schedule(self, scope: ExitReaderScope) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.business_timezone)
        now = datetime.now(timezone.utc)
        today = self._today_vn()
        spki_b64 = get_cert_public_key_b64()
        result: dict[str, Any] = {
            "date": today.isoformat(),
            "server_time": now.isoformat(),
            # Để đầu đọc kiểm chữ ký mã QR khi mất mạng
            "server_keys": [
                {"key_id": cert_key_id(base64.b64decode(spki_b64)).hex(), "public_key": spki_b64, "valid_to": None}
            ],
            "items": [],
        }
        if not scope.vehicle_plate:
            return result
        # Gồm cả ca qua đêm bắt đầu từ hôm trước còn đang chạy
        assignments = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.route_id, sa.work_date, sa.start_at, sa.end_at, r.ref AS route_ref,
                           r.name AS route_name, r.exit_methods_suspended, rv.fare_mode, rv.exit_methods
                    FROM shift_assignments sa
                    JOIN routes r ON r.id = sa.route_id
                    LEFT JOIN LATERAL (
                        SELECT fare_mode, exit_methods FROM route_versions
                        WHERE route_id = r.id AND valid_from <= :today
                        ORDER BY valid_from DESC LIMIT 1
                    ) rv ON TRUE
                    WHERE sa.vehicle_plate = :plate
                      AND sa.status IN ('PUBLISHED', 'OPEN')
                      AND (sa.work_date = :today OR (sa.start_at <= :now AND sa.end_at > :now))
                    ORDER BY sa.start_at, sa.id
                    """
                ),
                {"plate": scope.vehicle_plate, "today": today, "now": now},
            )
            .mappings()
            .all()
        )
        running = (
            self.db.execute(
                text(
                    """
                    SELECT t.id, t.direction, sh.route_id
                    FROM trips t
                    JOIN shifts sh ON sh.id = t.shift_id
                    WHERE sh.vehicle_plate = :plate AND sh.status = 'OPEN' AND t.ended_at IS NULL
                      AND t.started_at > :since
                    ORDER BY t.started_at DESC
                    LIMIT 1
                    """
                ),
                {"plate": scope.vehicle_plate, "since": now - timedelta(hours=12)},
            )
            .mappings()
            .first()
        )
        items: dict[tuple, dict[str, Any]] = {}
        for r in assignments:
            # Tài xế và tiếp viên cùng ca là một mục
            key = (r["route_id"], r["start_at"], r["end_at"])
            item = items.get(key)
            if item is None:
                raw_methods = (r["exit_methods"] or "APP,READER").strip()
                methods = [m.strip() for m in raw_methods.split(",") if m.strip() and m.strip() != "NONE"]
                suspended = {m.strip() for m in (r["exit_methods_suspended"] or "").split(",") if m.strip()}
                active_methods = [m for m in methods if m not in suspended]
                item = items[key] = {
                    "route_id": str(r["route_id"]),
                    "route_ref": r["route_ref"],
                    "route_name": r["route_name"],
                    "direction": None,
                    "fare_mode": r["fare_mode"] or "FLAT",
                    "exit_methods": active_methods,
                    "vehicle_plate": scope.vehicle_plate,
                    "accept_until": None
                    if r["fare_mode"] != "STOP_COUNT" or "READER" in active_methods
                    else self._accept_until(scope.vehicle_plate, r["route_id"], now),
                    "reader_enabled": (r["fare_mode"] == "STOP_COUNT") and ("READER" in active_methods),
                    "start_at": r["start_at"].isoformat(),
                    "end_at": r["end_at"].isoformat(),
                    "running_trip_id": None,
                    "planned_trips": [],
                    "stops": self._route_stops(r["route_id"], today),
                }
            trips = self.db.execute(
                text(
                    """
                    SELECT tt.direction, pt.departure_time, pt.arrival_time
                    FROM shift_assignment_trips sat
                    JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                    JOIN timetables tt ON tt.id = pt.timetable_id
                    WHERE sat.shift_assignment_id = :aid
                    """
                ),
                {"aid": r["id"]},
            ).mappings()
            for t in trips:
                dep = datetime.combine(r["work_date"], t["departure_time"], tz)
                if dep < r["start_at"] - timedelta(hours=6):
                    dep += timedelta(days=1)
                arr = datetime.combine(dep.date(), t["arrival_time"] or time(), tz)
                if arr < dep:
                    arr += timedelta(days=1)
                planned = {"direction": t["direction"], "departure_at": dep.isoformat(), "arrival_at": arr.isoformat()}
                if planned not in item["planned_trips"]:
                    item["planned_trips"].append(planned)
        for (route_id, _start, _end), item in items.items():
            item["planned_trips"].sort(key=lambda p: datetime.fromisoformat(p["departure_at"]))
            started = [p for p in item["planned_trips"] if datetime.fromisoformat(p["departure_at"]) <= now]
            planned = started[-1] if started else next(iter(item["planned_trips"]), None)
            item["direction"] = planned["direction"] if planned else None
            if running and running["route_id"] == route_id and _start <= now + timedelta(hours=1):
                # Một chuyến đang chạy chỉ gắn vào một ca: ca gần giờ hiện tại nhất
                if not any(x["running_trip_id"] for x in items.values()) or _start <= now < _end:
                    for other in items.values():
                        other["running_trip_id"] = None
                    item["running_trip_id"] = str(running["id"])
                    item["direction"] = running["direction"]
        result["items"] = list(items.values())
        return result

    def _accept_until(self, plate: str, route_id: uuid.UUID, now: datetime) -> str | None:
        """Đã tắt READER: khách lên trước lúc tắt vẫn quẹt xuống và được hoàn (exit-confirm.md).

        Trả mốc ngừng nhận quẹt; None là nghỉ ngay. Lấy mốc muộn hơn giữa giờ tắt khẩn cấp (POS mất mạng có thể
        chưa gửi lượt lên) và lượt lên gần nhất còn được dùng đầu đọc trên xe này.
        """
        hours = self.fare_svc._policy_int(self.fare_svc.repo.get_policies_at(self._today_vn()), "EXIT_MATCH_HOURS", 3)
        since = self.db.execute(
            text(
                """
                SELECT GREATEST(
                    (SELECT MAX(a.at) FROM audit_logs a
                     WHERE a.action = 'EXIT_METHOD_SUSPEND' AND a.entity_id = :rid
                       AND a.after ->> 'exit_methods_suspended' LIKE '%READER%'
                       AND COALESCE(a.before ->> 'exit_methods_suspended', '') NOT LIKE '%READER%'),
                    (SELECT MAX(s.scanned_at) FROM scan_logs s
                     JOIN trips t ON t.id = s.trip_id
                     JOIN shifts sh ON sh.id = t.shift_id
                     WHERE s.vehicle_plate = :plate AND sh.route_id = :rid AND s.tap = 'ON'
                       AND s.exit_methods LIKE '%READER%' AND s.scanned_at > :oldest)
                )
                """
            ),
            {"rid": route_id, "plate": plate, "oldest": now - timedelta(hours=hours)},
        ).scalar_one_or_none()
        until = since + timedelta(hours=hours) if since else None
        return until.isoformat() if until and until > now else None

    def _route_stops(self, route_id: uuid.UUID, on_date: Any) -> list[dict[str, Any]]:
        return [
            {"direction": d, "seq": int(s["seq"]), "name": s["name"], "lat": float(s["lat"]), "lng": float(s["lng"])}
            for d in ("OUT", "BACK")
            for s in self.fare_svc.repo.get_route_stops_at(route_id, d, on_date)
        ]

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
        policies = self.fare_svc.repo.get_policies_at(self.fare_svc.business_date_of(tap_time))
        match_hours = self.fare_svc._policy_int(policies, "EXIT_MATCH_HOURS", 3)
        row = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.trip_id, s.stop_seq, s.scanned_at, s.vehicle_plate,
                           s.fare_charged, s.exit_methods,
                           COALESCE(t.incident, FALSE) AS incident,
                           t.direction,
                           sh.route_id
                    FROM scan_logs s
                    LEFT JOIN trips t ON t.id = s.trip_id
                    LEFT JOIN shifts sh ON sh.id = t.shift_id
                    WHERE s.user_id = :uid
                      AND s.tap = 'ON'
                      AND s.pos_result = 'GREEN'
                      AND s.method IN ('QR', 'NFC')
                      AND s.companion_of_id IS NULL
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
                {"uid": user_id, "ws": tap_time - timedelta(hours=match_hours), "te": tap_time, "plate": vehicle_plate},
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
        # POS ghi NULL khi lúc lên xe không cách nào được bật
        if not raw_methods:
            return False
        methods = {m.strip().upper() for m in raw_methods.split(",") if m.strip()}
        return "READER" in methods

    def _exit_stop(
        self, seq: int | None, lat: float | None, lng: float | None, boarding: dict[str, Any]
    ) -> tuple[int | None, str | None]:
        """Trạm xuống theo chiều của LƯỢT LÊN. Ưu tiên vị trí đo được (fare-calculation.md), rồi tới trạm máy gửi.

        Không xác định được thì trả None: không ghép, giữ giá bậc cao nhất, không tự gán trạm đầu.
        """
        board_seq = int(boarding["stop_seq"] or 1)
        stops: list[dict[str, Any]] = []
        if boarding.get("route_id") and boarding.get("direction"):
            stops = self.fare_svc.repo.get_route_stops_at(
                boarding["route_id"], boarding["direction"], self.fare_svc.business_date_of(boarding["scanned_at"])
            )
        if lat is not None and lng is not None:
            near = min(
                (s for s in stops if int(s["seq"]) >= board_seq),
                key=lambda s: _distance_m(lat, lng, float(s["lat"]), float(s["lng"])),
                default=None,
            )
            if near and _distance_m(lat, lng, float(near["lat"]), float(near["lng"])) <= _MAX_STOP_DISTANCE_M:
                return int(near["seq"]), near["name"]
        # Trạm trước trạm lên nghĩa là máy đang hiểu sai chiều: không được tính thành đi 1 trạm
        if seq is None or seq < board_seq:
            return None, None
        return seq, next((s["name"] for s in stops if int(s["seq"]) == seq), None)

    def _wallet_balance(self, user_id: uuid.UUID) -> int:
        repo = FareWalletRepository(self.db)
        wallet = repo.ensure_wallet(user_id)
        return repo.compute_balance(wallet["id"])

    # ---------- Ghép lượt xuống với lượt lên: MỘT đường cho tap, sync và ghép bù ----------
    def _match_exit(
        self, user_id: uuid.UUID, vehicle_plate: str | None, tap_time: datetime
    ) -> tuple[str, dict[str, Any] | None]:
        """Gọi sau khi đã khóa ví. Trả NO_BOARDING | READER_OFF | ALREADY | OK."""
        boarding = self._find_matching_boarding(user_id, vehicle_plate, tap_time)
        if not boarding:
            return "NO_BOARDING", None
        # A4: cách READER phải bật lúc lên xe và tuyến tính theo số trạm
        if not self._is_reader_enabled_at_boarding(boarding):
            return "READER_OFF", boarding
        # A5: mỗi lượt lên chỉ một lượt xuống từ đầu đọc (kể cả quẹt lại sau 10 phút)
        already = self.db.execute(
            text(
                """
                SELECT 1 FROM scan_logs
                WHERE matched_on_id = :bid AND tap = 'OFF' AND method IN ('QR', 'NFC')
                LIMIT 1
                """
            ),
            {"bid": boarding["id"]},
        ).scalar_one_or_none()
        return ("ALREADY" if already else "OK"), boarding

    def _unlink_app_exit(self, boarding_id: uuid.UUID) -> None:
        """Đầu đọc được ưu tiên hơn lượt xuống qua app (chỉ sửa matched_on_id)."""
        self.db.execute(
            text(
                """
                UPDATE scan_logs SET matched_on_id = NULL
                WHERE matched_on_id = :bid AND tap = 'OFF' AND method = 'APP_GPS'
                """
            ),
            {"bid": boarding_id},
        )

    def _existing_tap(self, event_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text("SELECT id, device_id, stop_seq, matched_on_id, pos_result FROM scan_logs WHERE id = :id"),
                {"id": event_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    @staticmethod
    def _replay_response(existing: dict[str, Any]) -> dict[str, Any]:
        return {
            "event_id": str(existing["id"]),
            "result": "YELLOW" if existing["pos_result"] == "YELLOW" else "GREEN",
            "message": "Đã quẹt xuống",
            "mode": "DUPLICATE",
            "matched_on_id": str(existing["matched_on_id"]) if existing["matched_on_id"] else None,
            "stop_seq": existing["stop_seq"],
            "refund_amount": 0,
        }

    def _insert_exit(
        self,
        scope: ExitReaderScope,
        body: ExitReaderTapRequest,
        *,
        user_id: uuid.UUID,
        card_id: uuid.UUID | None,
        tap_time: datetime,
        device_seq: int | None,
        matched_on_id: uuid.UUID | None,
        stop_seq: int | None,
    ) -> None:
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
                    :sat, :lat, :lng, :mode, 'GREEN'
                )
                """
            ),
            {
                "id": body.event_id,
                "did": scope.device_id,
                "dseq": device_seq,
                "plate": scope.vehicle_plate,
                "stop": stop_seq,
                "bid": matched_on_id,
                "method": body.method,
                "uid": user_id,
                "cid": card_id,
                "raw_uid": body.card_uid,
                "sat": tap_time,
                "lat": body.lat,
                "lng": body.lng,
                "mode": "ONLINE" if matched_on_id else "PENDING",
            },
        )

    def tap(self, scope: ExitReaderScope, body: ExitReaderTapRequest) -> dict[str, Any]:
        """Quẹt online: luôn dùng giờ server, không tin scanned_at hay device_seq (chưa ký) của client."""
        return self._process_tap(scope, body, tap_time=None, device_seq=None)

    def _process_tap(
        self,
        scope: ExitReaderScope,
        body: ExitReaderTapRequest,
        *,
        tap_time: datetime | None,
        device_seq: int | None,
    ) -> dict[str, Any]:
        existing = self._existing_tap(body.event_id)
        if existing:
            return self._replay_response(existing)

        user_id, card_id = self._resolve_user_from_tap(body, tap_time or datetime.now(timezone.utc))
        if not user_id:
            return {
                "event_id": str(body.event_id),
                "result": "GRAY",
                "reason": "NO_BOARDING",
                "message": "Không tìm thấy lượt lên · không hoàn chênh",
                "mode": "PENDING",
                "matched_on_id": None,
                "stop_seq": body.stop_seq,
                "refund_amount": 0,
            }

        # Khóa ví TRƯỚC khi đọc lượt lên, lượt đã ghép, chống quẹt lại: các lượt của một khách chạy lần lượt,
        # kể cả với lượt lên POS đang ghi (POS cũng khóa ví trước khi ghi).
        self.fare_svc.lock_wallet_for_fare(user_id)
        existing = self._existing_tap(body.event_id)
        if existing:
            return self._replay_response(existing)
        tap_time = tap_time or datetime.now(timezone.utc)

        # Anti-passback: quẹt lại trong 10 phút trên cùng xe -> YELLOW (không bao giờ RED)
        recent_dup = self.db.execute(
            text(
                """
                SELECT 1 FROM scan_logs
                WHERE user_id = :uid AND tap = 'OFF' AND method IN ('QR', 'NFC')
                  AND vehicle_plate IS NOT DISTINCT FROM :plate
                  AND stop_seq IS NOT NULL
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
        yellow = {
            "event_id": str(body.event_id),
            "result": "YELLOW",
            "message": "Đã quẹt xuống",
            "mode": "DUPLICATE",
            "stop_seq": body.stop_seq,
            "refund_amount": 0,
        }
        if recent_dup:
            return yellow

        outcome, boarding = self._match_exit(user_id, scope.vehicle_plate, tap_time)
        if outcome == "READER_OFF":
            return {
                "event_id": str(body.event_id),
                "result": "GRAY",
                "reason": "READER_OFF",
                "message": "Không cần quẹt xuống",
                "mode": "ONLINE",
                "matched_on_id": str(boarding["id"]),
                "stop_seq": body.stop_seq,
                "refund_amount": 0,
            }
        if outcome == "ALREADY":
            return {**yellow, "matched_on_id": str(boarding["id"])}

        stop_seq, stop_name = body.stop_seq, None
        if boarding:
            stop_seq, stop_name = self._exit_stop(body.stop_seq, body.lat, body.lng, boarding)
        boarding_id = boarding["id"] if boarding and stop_seq is not None else None
        if boarding_id:
            self._unlink_app_exit(boarding_id)
        # Không có lượt lên: lưu PENDING để ghép khi lượt lên đồng bộ về
        self._insert_exit(
            scope,
            body,
            user_id=user_id,
            card_id=card_id,
            tap_time=tap_time,
            device_seq=device_seq,
            matched_on_id=boarding_id,
            stop_seq=stop_seq,
        )
        # Không biết trạm xuống: ghi lượt nhưng không hứa hoàn
        if stop_seq is None:
            return {
                "event_id": str(body.event_id),
                "result": "GRAY",
                "reason": "NO_STOP",
                "message": "Đã ghi nhận xuống · không rõ trạm, chưa hoàn chênh",
                "mode": "PENDING",
                "matched_on_id": None,
                "stop_seq": None,
                "refund_amount": 0,
            }
        if not boarding:
            return {
                "event_id": str(body.event_id),
                "result": "GREEN",
                "message": "Đã ghi nhận xuống · hoàn chênh tính sau",
                "mode": "PENDING",
                "matched_on_id": None,
                "stop_seq": body.stop_seq,
                "refund_amount": 0,
            }

        bal_before = self._wallet_balance(user_id)
        # Chỉ một đường tính tiền
        self.fare_svc.recalculate_week_scans_in_tx(
            user_id,
            boarding["scanned_at"],
            ledger_ids={boarding["id"]: body.event_id},
        )
        refund_delta = self._wallet_balance(user_id) - bal_before
        stops_traveled = max(1, stop_seq - int(boarding["stop_seq"] or 1))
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
            "stop_seq": stop_seq,
            "stop_name": stop_name,
            "stops_traveled": stops_traveled,
            "refund_amount": refund_delta,
        }

    # ---------- Batch offline sync: kiểm HMAC mọi sự kiện mới, lỗi thì chỉ từ chối riêng sự kiện đó ----------
    def sync(self, scope: ExitReaderScope, body: ExitReaderSyncRequest) -> dict[str, Any]:
        repo = PosOpsRepository(self.db)
        results: list[dict[str, Any]] = []
        for raw in body.events:
            # Mỗi sự kiện một giao dịch như POS. NO KEY UPDATE: không chặn khóa ngoại của /tap chạy song song
            device = (
                self.db.execute(
                    text(
                        "SELECT id, hmac_key_enc, last_seq, last_hmac FROM devices "
                        "WHERE id = :id FOR NO KEY UPDATE"
                    ),
                    {"id": scope.device_id},
                )
                .mappings()
                .one()
            )
            results.append(self._sync_one(repo, scope, dict(device), raw))
            self.db.commit()
        return {"processed": len(results), "results": results}

    def _sync_one(
        self, repo: PosOpsRepository, scope: ExitReaderScope, device: dict[str, Any], raw: dict[str, Any]
    ) -> dict[str, Any]:
        def flag(event_id: str | None, reason: str, **extra: Any) -> None:
            repo.mark_device_suspicious(device["id"])
            repo.insert_review_flag(
                kind="CHAIN_GAP",
                target_type="DEVICE",
                target_id=device["id"],
                evidence={"event_id": event_id, "reason": reason, **extra},
            )

        def rejected(event_id: str | None, code: str) -> dict[str, Any]:
            return {
                "event_id": event_id,
                "status": "REJECTED",
                "reject_code": code,
                "result": "GRAY",
                "message": "Sự kiện bị từ chối",
                "mode": "REJECTED",
                "refund_amount": 0,
            }

        try:
            ev = ExitReaderTapRequest.model_validate(raw)
        except ValidationError:
            try:
                bad_id = str(uuid.UUID(str(raw.get("event_id"))))
            except ValueError:
                bad_id = None
            flag(bad_id, "EVENT_PAYLOAD_INVALID")
            return rejected(bad_id, "EVENT_PAYLOAD_INVALID")
        event_id = str(ev.event_id)

        expected_hex: str | None = None
        if device["hmac_key_enc"] and ev.device_seq is not None and ev.hmac_hex:
            key = base64.b64decode(decrypt_secret_key(bytes(device["hmac_key_enc"])))
            payload = exit_event_payload(
                event_id=event_id,
                device_seq=ev.device_seq,
                method=ev.method,
                card_uid=ev.card_uid,
                qr_token=ev.qr_token,
                stop_seq="" if ev.stop_seq is None else ev.stop_seq,
                scanned_at=ev.scanned_at,
                lat=ev.lat,
                lng=ev.lng,
            )
            expected_hex = compute_exit_event_hmac_hex(key, ev.prev_hmac_hex, payload)
        valid = expected_hex is not None and hmac.compare_digest(
            expected_hex.encode(), (ev.hmac_hex or "").strip().lower().encode()
        )
        last_seq = int(device["last_seq"]) if device["last_seq"] is not None else 0
        last_hmac = bytes(device["last_hmac"]) if device["last_hmac"] else None

        def advance() -> None:
            if ev.device_seq > last_seq:
                repo.update_device_chain(device["id"], last_seq=ev.device_seq, last_hmac=bytes.fromhex(expected_hex))

        existing = self._existing_tap(ev.event_id)
        if existing and existing["device_id"] == device["id"]:
            if valid:
                advance()
            return {**self._replay_response(existing), "status": "DUPLICATE", "reject_code": None}
        if not valid:
            missing = device["hmac_key_enc"] and (ev.device_seq is None or not ev.hmac_hex)
            code = "MISSING_HMAC_CHAIN" if missing else "HMAC_INVALID"
            flag(event_id, code, seq=ev.device_seq)
            return rejected(event_id, code)
        if existing:  # event_id của máy khác: không trả kết quả của máy đó
            advance()
            return rejected(event_id, "EVENT_ID_CONFLICT")
        taken = self.db.execute(
            text("SELECT 1 FROM scan_logs WHERE device_id = :d AND device_seq = :s"),
            {"d": device["id"], "s": ev.device_seq},
        ).scalar_one_or_none()
        if taken:
            flag(event_id, "SEQ_CONFLICT", seq=ev.device_seq)
            return rejected(event_id, "SEQ_CONFLICT")
        # Thiếu số (seq > last_seq + 1) chỉ là "đang chờ"; liền số mà sai HMAC trước mới là đứt chuỗi
        if last_hmac and ev.device_seq == last_seq + 1 and (ev.prev_hmac_hex or "").lower() != last_hmac.hex():
            flag(event_id, "HMAC_CHAIN_MISMATCH", seq=ev.device_seq)

        savepoint = self.db.begin_nested()
        try:
            res = self._process_tap(
                scope, ev, tap_time=ev.scanned_at or datetime.now(timezone.utc), device_seq=ev.device_seq
            )
            savepoint.commit()
        except (IntegrityError, DataError):
            savepoint.rollback()
            advance()
            return rejected(event_id, "EVENT_CONFLICT")
        except ProblemException as exc:
            savepoint.rollback()
            if exc.code != "FARE_NOT_CONFIGURED":
                raise
            advance()
            return rejected(event_id, exc.code)
        advance()
        return {**res, "status": "ACCEPTED", "reject_code": None}

    # ---------- Reconcile exit taps that arrived BEFORE boarding scans ----------
    def reconcile_pending_exit_taps(self, user_id: uuid.UUID) -> int:
        self.fare_svc.lock_wallet_for_fare(user_id)
        pending = (
            self.db.execute(
                text(
                    """
                    SELECT id, vehicle_plate, scanned_at, stop_seq, lat, lng
                    FROM scan_logs
                    WHERE user_id = :uid AND tap = 'OFF' AND method IN ('QR', 'NFC')
                      AND matched_on_id IS NULL AND mode = 'PENDING'
                    ORDER BY scanned_at ASC, id ASC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        matched_count = 0
        for p in pending:
            outcome, boarding = self._match_exit(user_id, p["vehicle_plate"], p["scanned_at"])
            if outcome != "OK":
                continue
            # scan_logs chỉ thêm: không sửa stop_seq. Trạm đã lưu thiếu hoặc rẻ hơn trạm đo được thì không ghép.
            stop_seq, _ = self._exit_stop(p["stop_seq"], p["lat"], p["lng"], boarding)
            if p["stop_seq"] is None or stop_seq is None or p["stop_seq"] < stop_seq:
                continue
            self._unlink_app_exit(boarding["id"])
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
                INSERT INTO vehicle_positions (id, device_id, vehicle_plate, lat, lng, accuracy_m, recorded_at)
                VALUES (:id, :did, :plate, :lat, :lng, :acc, :rat)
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
