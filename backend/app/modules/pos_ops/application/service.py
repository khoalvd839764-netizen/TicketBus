from __future__ import annotations

import base64
import hashlib
import json
import math
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.versioning import next_blacklist_version
from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.crypto import (
    cert_key_id,
    decrypt_secret_key,
    get_cert_public_key_b64,
    hash_public_key,
    parse_public_key_bytes,
    verify_child_qr,
    verify_dynamic_qr,
    verify_ecdsa_p256_signature,
)
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope, create_revoked_sync_token, mask_phone
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.identity.application.be13_service import Be13Service
from app.modules.identity.infrastructure.device_repository import DeviceRepository
from app.modules.pos_ops.domain.hmac_chain import verify_event_hmac
from app.modules.pos_ops.domain.models import (
    POS_EVENT_ADAPTER,
    SEQ_ADAPTER,
    CloseShiftRequest,
    ForceCloseShiftRequest,
    HoldAndNotifyRequest,
    OpenShiftRequest,
    ReceiveCashRequest,
    ResolveReviewFlagRequest,
    ResolveShiftRequest,
    SignedEventInput,
    VehiclePositionRequest,
)
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository
from app.modules.scheduling.application.service import SchedulingService, serialize_pos_assignment


def not_found_trip() -> ProblemException:
    return ProblemException(
        status=404,
        code="TRIP_NOT_FOUND",
        title="Không tìm thấy chuyến",
        detail="Chuyến không thuộc ca đang mở của máy này.",
    )


class _Reject(Exception):
    """Từ chối riêng một sự kiện POS (ack REJECTED)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(str(offset).encode("ascii")).decode("ascii")


def _decode_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        return min(max(0, int(base64.urlsafe_b64decode(cursor.encode("ascii")).decode("ascii"))), 2**31)
    except Exception:
        return 0


def _parse_work_date(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as exc:
        raise ProblemException(
            status=422,
            code="VALIDATION_ERROR",
            title="Ngày không hợp lệ",
            detail="Tham số date phải có định dạng YYYY-MM-DD.",
        ) from exc


def _content_version(data: Any) -> int:
    """Phiên bản theo nội dung: 48 bit đầu SHA-256 của JSON chuẩn hóa (số nguyên an toàn của JavaScript)."""
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    return int.from_bytes(hashlib.sha256(raw.encode("utf-8")).digest()[:6], "big") or 1


def _gap_note(prev: dict[str, Any] | None, cur: dict[str, Any]) -> str | None:
    if not prev or prev.get("vehicle_plate") == cur.get("vehicle_plate"):
        return None
    minutes = round(abs((cur["scanned_at"] - prev["scanned_at"]).total_seconds()) / 60)
    return f"Cách lượt trước {minutes} phút, khác xe" if minutes else "Cách lượt trước dưới 1 phút, khác xe"


def _route_ref(row: dict[str, Any]) -> dict[str, str]:
    return {
        "id": str(row["route_id"]) if row.get("route_id") else "",
        "ref": row.get("route_ref") or "",
        "name": row.get("route_name") or "",
    }


def _trip_fare_status(row: dict[str, Any]) -> str:
    if row.get("mode") == "PENDING" and row.get("fare_charged") is None:
        return "PENDING"
    if row.get("has_debt"):
        return "DEBT_PAID" if row.get("debt_paid") else "DEBT"
    if int(row.get("fare_charged") or 0) == 0:
        return "FREE"
    return "CHARGED"


def _fare_rule_label(rule: str | None, fare: int | None) -> str:
    labels = {
        "BASE": "Giá vé lượt",
        "AGE_FREE": "Miễn vé người cao tuổi",
        "MANUAL_FREE": "Miễn vé thủ công",
        "VEHICLE_TRANSFER": "Chuyển xe do sự cố",
        "CASH": "Vé lẻ tiền mặt",
        "CHILD_FLAT": "Đồng giá trẻ em",
        "PASS": "Vé kỳ còn hạn",
        "OFF_PEAK": "Giảm giờ thấp điểm",
        "TRANSFER": "Miễn chuyển tuyến",
        "CAP_DAY": "Trần giá ngày",
        "CAP_WEEK": "Trần giá tuần",
    }
    return labels.get(rule or "BASE", rule or "Giá vé lượt")


class PosOpsService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = PosOpsRepository(db)
        self.fare_svc = FareWalletService(db)
        self.sched_svc = SchedulingService(db)
        self.settings = get_settings()

    # ---------- POS Shifts ----------
    def list_pos_assignments(self, scope: DataScope) -> dict[str, Any]:
        if scope.company_id is not None and self.sched_svc.get_company_status(scope.company_id) != "ACTIVE":
            raise ProblemException(
                status=403,
                code="COMPANY_SUSPENDED",
                title="Đơn vị đang tạm ngừng",
                detail="Đơn vị vận tải hiện không ở trạng thái hoạt động.",
            )
        rows = self.sched_svc.list_today_crew_assignments(scope.user_id)
        return {"items": [serialize_pos_assignment(r) for r in rows]}

    def open_pos_shift(self, scope: DataScope, body: OpenShiftRequest) -> dict[str, Any]:
        if scope.device_id is None:
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Thiếu thiết bị POS",
                detail="Phiên POS phải gắn với thiết bị đã duyệt.",
            )
        if scope.company_id is not None and self.sched_svc.get_company_status(scope.company_id) != "ACTIVE":
            raise ProblemException(
                status=403,
                code="COMPANY_SUSPENDED",
                title="Đơn vị đang tạm ngừng",
                detail="Đơn vị vận tải hiện không ở trạng thái hoạt động.",
            )
        # Khóa phân ca trước khi đọc, để mở và hủy không chạy chồng nhau
        self.sched_svc.lock_assignment(body.assignment_id)
        if self.repo.get_open_shift_for_user(scope.user_id):
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_OPEN",
                title="Đã có ca đang mở",
                detail="Một nhân viên không thể mở hai ca cùng lúc.",
            )
        assignment = self.sched_svc.get_assignment_by_id(body.assignment_id)
        if (
            not assignment
            or assignment["user_id"] != scope.user_id
            or assignment["role"] != "CREW"
            or assignment["status"] != "PUBLISHED"
            or assignment["work_date"] != self.fare_svc.today_business_date()
        ):
            raise ProblemException(
                status=404,
                code="ASSIGNMENT_NOT_FOUND",
                title="Không tìm thấy phân ca",
                detail="Ca phân công không tồn tại hoặc không khả dụng để mở.",
            )

        now_utc = datetime.now(timezone.utc)
        server_ms = int(now_utc.timestamp() * 1000)
        clock_offset_ms = server_ms - body.device_time
        if not -(2**31) <= clock_offset_ms < 2**31:  # cột integer
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Giờ máy không hợp lệ",
                detail="device_time lệch quá xa giờ server. Kiểm tra lại giờ của máy.",
            )
        shift_id = uuid.uuid4()
        slip_code = f"CA-{secrets.token_hex(3).upper()}"

        try:
            with self.db.begin_nested():
                self.repo.insert_shift(
                    shift_id=shift_id,
                    user_id=scope.user_id,
                    device_id=scope.device_id,
                    route_id=assignment["route_id"],
                    vehicle_plate=assignment["vehicle_plate"],
                    role="CREW",
                    company_id=assignment["company_id"],
                    opened_at=now_utc,
                    clock_offset_ms=clock_offset_ms,
                    shift_assignment_id=assignment["id"],
                    slip_code=slip_code,
                )
        except IntegrityError as exc:
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_OPEN",
                title="Đã có ca đang mở",
                detail="Một nhân viên không thể mở hai ca cùng lúc.",
            ) from exc

        self.sched_svc.mark_assignment_open(assignment["id"])
        self.repo.touch_device(scope.device_id, clock_offset_ms=clock_offset_ms)
        pos_assignment = serialize_pos_assignment(
            {
                **assignment,
                "has_exit_reader": False,
            }
        )
        return {
            "id": str(shift_id),
            "assignment": pos_assignment,
            "opened_at": now_utc.isoformat(),
            "clock_offset_ms": clock_offset_ms,
            "status": "OPEN",
        }

    def get_current_pos_shift(self, scope: DataScope) -> dict[str, Any]:
        row = self.repo.get_open_shift_for_user(scope.user_id)
        if not row or row["device_id"] != scope.device_id:  # ca đang giữ trên máy khác
            return {"shift": None, "open_trip": None}
        trip = self.repo.get_open_trip(row["id"])
        return {
            "shift": {
                "id": str(row["id"]),
                "assignment": {
                    "id": str(row["shift_assignment_id"]),
                    "route": _route_ref(row),
                    "fare_mode": row.get("fare_mode") or "FLAT",
                    "vehicle_plate": row.get("vehicle_plate") or "",
                    "has_exit_reader": bool(row.get("has_exit_reader", False)),
                    "duty": row.get("duty"),
                    "start_at": row["start_at"].isoformat(),
                    "end_at": row["end_at"].isoformat(),
                    "planned_trip_count": None,
                },
                "opened_at": row["opened_at"].isoformat(),
                "clock_offset_ms": int(row["clock_offset_ms"]),
                "status": row["status"],
            },
            "open_trip": (
                {
                    "id": str(trip["id"]),
                    "direction": trip["direction"],
                    "started_at": trip["started_at"].isoformat(),
                }
                if trip
                else None
            ),
        }

    def close_pos_shift(self, scope: DataScope, shift_id: uuid.UUID, body: CloseShiftRequest) -> dict[str, Any]:
        # Khóa máy rồi mới khóa ca (cùng thứ tự với sync và đóng cưỡng bức)
        device = self.repo.get_device_for_sync(scope.device_id) if scope.device_id else None
        shift = self.repo.get_shift_by_id(shift_id, for_update=True)
        if not shift or not device or shift["user_id"] != scope.user_id or shift["device_id"] != device["id"]:
            raise not_found("Ca làm việc")
        if shift["status"] != "OPEN":
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_CLOSED",
                title="Ca đã đóng",
                detail="Ca làm việc này đã được kết thúc trước đó.",
            )
        if body.pending_count != 0:
            raise ProblemException(
                status=409,
                code="SHIFT_EVENTS_PENDING",
                title="Còn lượt chưa gửi",
                detail=f"Còn {body.pending_count} lượt chưa đồng bộ. Vui lòng gửi hết trước khi kết ca.",
            )
        if body.last_seq > int(device["last_seq"] or 0):
            raise ProblemException(
                status=409,
                code="SHIFT_EVENTS_PENDING",
                title="Còn lượt chưa gửi",
                detail="Server chưa nhận đủ sự kiện của máy. Vui lòng đồng bộ trước khi kết ca.",
            )
        # Chỉ kết luận đứt chuỗi (thiếu seq) tại thời điểm kết ca (offline-sync.md)
        gaps = self.repo.has_seq_gap(device["id"], shift_id, max(body.last_seq, int(device["last_seq"] or 0)))
        if gaps:
            self._flag_chain(
                device,
                {"shift_id": str(shift_id), "missing_seqs": gaps, "reason": "SEQ_GAP_AT_CLOSE"},
            )
        closed_at = datetime.now(timezone.utc)
        self.repo.close_open_trips_in_shift(shift_id, closed_at)
        cash_collected, counts = self.repo.get_shift_scan_summary(shift_id)
        trip_count = self.repo.count_shift_trips(shift_id)
        self.repo.close_shift(shift_id, closed_at=closed_at, cash_collected=cash_collected)
        self._check_manual_ratio(shift)
        self.sched_svc.mark_assignment_done(shift["shift_assignment_id"])
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_CLOSE",
            entity="shifts",
            entity_id=shift_id,
            after={"status": "CLOSED", "slip_code": shift.get("slip_code")},
        )
        return {
            "shift_id": str(shift_id),
            "slip_code": shift.get("slip_code") or f"CA-{str(shift_id)[:6].upper()}",
            "user_name": shift.get("user_name") or "",
            "route": _route_ref(shift),
            "vehicle_plate": shift.get("vehicle_plate") or "",
            "opened_at": shift["opened_at"].isoformat(),
            "closed_at": closed_at.isoformat(),
            "cash_to_hand_in": cash_collected,
            "counts": counts,
            "trip_count": trip_count,
        }

    # ---------- Admin Force Close ----------
    def force_close_shift(
        self, scope: DataScope, shift_id: uuid.UUID, body: ForceCloseShiftRequest
    ) -> dict[str, Any]:
        clean_note = body.note.strip()
        if not clean_note:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu lý do",
                detail="Bắt buộc ghi lý do đóng ca cưỡng bức.",
            )
        shift = self.repo.get_shift_by_id(shift_id)
        if not shift:
            raise not_found("Ca làm việc")
        assert_company_access(scope, shift.get("company_id"), "Ca làm việc")
        self.repo.get_device_for_sync(shift["device_id"])
        shift = self.repo.get_shift_by_id(shift_id, for_update=True)
        assert shift is not None
        assert_company_access(scope, shift.get("company_id"), "Ca làm việc")
        if shift["status"] != "OPEN":
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_CLOSED",
                title="Ca đã đóng",
                detail="Ca làm việc này đã được kết thúc trước đó.",
            )
        last_seen = shift.get("device_last_seen_at")
        window = timedelta(minutes=self.settings.force_close_recent_contact_minutes)
        if last_seen is not None and (datetime.now(timezone.utc) - last_seen) <= window and not body.confirm_recent_contact:
            raise ProblemException(
                status=409,
                code="DEVICE_RECENTLY_SEEN",
                title="Máy vừa liên lạc gần đây",
                detail=(
                    f"Máy POS vừa liên lạc trong vòng {self.settings.force_close_recent_contact_minutes} phút. "
                    "Xác nhận trước khi đóng ca cưỡng bức."
                ),
            )

        closed_at = datetime.now(timezone.utc)
        device = self.repo.get_device_for_sync(shift["device_id"])
        if device is not None:
            gaps = self.repo.has_seq_gap(device["id"], shift_id, int(device["last_seq"] or 0))
            if gaps:
                self._flag_chain(
                    device,
                    {"shift_id": str(shift_id), "missing_seqs": gaps, "reason": "SEQ_GAP_AT_FORCE_CLOSE"},
                )
        self.repo.close_open_trips_in_shift(shift_id, closed_at)
        cash_collected, _ = self.repo.get_shift_scan_summary(shift_id)
        self.repo.close_shift(
            shift_id,
            closed_at=closed_at,
            cash_collected=cash_collected,
            force_closed_by=scope.user_id,
            force_close_reason=clean_note,
            force_close_reason_code=body.reason_code,
        )
        self._check_manual_ratio(shift)
        self.repo.revoke_device(shift["device_id"], reason=f"Đóng ca cưỡng bức: {clean_note}")
        # Phân ca về lại PUBLISHED để mở ca mới trên máy khác ngay
        self.sched_svc.reopen_assignment(shift["shift_assignment_id"])
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_FORCE_CLOSE",
            entity="shifts",
            entity_id=shift_id,
            after={"status": "CLOSED", "reason_code": body.reason_code, "device_revoked": str(shift["device_id"])},
            reason=clean_note,
        )
        # Tuyệt đối KHÔNG trả cash_collected / expected_cash / ticket_count / counts
        return {
            "id": str(shift_id),
            "slip_code": shift.get("slip_code") or f"CA-{str(shift_id)[:6].upper()}",
            "user_id": str(shift["user_id"]),
            "user_name": shift.get("user_name") or "",
            "role": shift["role"],
            "duty": shift.get("duty"),
            "company_id": str(shift["company_id"]),
            "route": _route_ref(shift) if shift.get("route_id") else None,
            "vehicle_plate": shift.get("vehicle_plate"),
            "device_name": shift.get("device_name") or "",
            "opened_at": shift["opened_at"].isoformat(),
            "status": "CLOSED",
            "closed_at": closed_at.isoformat(),
            "overdue": False,
            "force_closed": True,
        }

    # ---------- Reference Sync & Revoked Device Sync Auth ----------
    def get_pos_reference(
        self,
        scope: DataScope,
        *,
        assignment_id: uuid.UUID | None = None,
        known: str | None = None,
    ) -> dict[str, Any]:
        known_map: dict[str, int] = {}
        if known:
            for part in known.split(","):
                if ":" not in part:
                    continue
                k, v = part.split(":", 1)
                k = k.strip().upper()
                try:
                    known_map[k] = int(v.strip())
                except ValueError:
                    continue

        route_id: uuid.UUID | None = None
        if assignment_id is not None:
            assignment = self.sched_svc.get_assignment_by_id(assignment_id)
            if not assignment or assignment["user_id"] != scope.user_id:
                raise ProblemException(
                    status=404,
                    code="ASSIGNMENT_NOT_FOUND",
                    title="Không tìm thấy phân ca",
                    detail="Ca phân công không tồn tại.",
                )
            route_id = assignment["route_id"]
        else:
            open_shift = self.repo.get_open_shift_for_user(scope.user_id)
            if open_shift:
                route_id = open_shift["route_id"]

        today = self.fare_svc.today_business_date()
        now_iso = datetime.now(timezone.utc).isoformat()
        items: list[dict[str, Any]] = []

        # BLACKLIST (ưu tiên đầu tiên)
        bl_ver = self.repo.get_blacklist_version()
        known_bl = known_map.get("BLACKLIST")
        if known_bl is None or known_bl != bl_ver:
            if known_bl is not None and known_bl < bl_ver:
                upserts, removals = self.repo.get_blacklist_entries(since_version=known_bl)
                full = False
            else:
                upserts, removals = self.repo.get_blacklist_entries(since_version=None)
                full = True
            items.append(
                {
                    "kind": "BLACKLIST",
                    "version": bl_ver,
                    "data": {"full": full, "upserts": upserts, "removals": removals},
                }
            )

        # REVOKED_CERTS
        rev_ver = self.repo.get_revoked_certs_version()
        if known_map.get("REVOKED_CERTS") != rev_ver:
            items.append(
                {
                    "kind": "REVOKED_CERTS",
                    "version": rev_ver,
                    "data": self.repo.get_revoked_certs(),
                }
            )

        # SERVER_KEYS
        spki_b64 = get_cert_public_key_b64()
        keys = [
            {
                "key_id": cert_key_id(base64.b64decode(spki_b64)).hex(),
                "public_key": spki_b64,
                "valid_to": None,
            }
        ]
        keys_ver = _content_version(keys)
        if known_map.get("SERVER_KEYS") != keys_ver:
            items.append({"kind": "SERVER_KEYS", "version": keys_ver, "data": keys})

        # POLICY
        policy_data = self.repo.get_reference_policies(today)
        policy_ver = _content_version(policy_data)
        if known_map.get("POLICY") != policy_ver:
            items.append({"kind": "POLICY", "version": policy_ver, "data": policy_data})

        # ROUTE
        if route_id is not None:
            route_data = self.repo.get_reference_route(route_id, today)
            fares = self.fare_svc.listed_fares_today(route_id) if route_data else None
            if fares:
                # ticket_price giữ giá cao hơn; POS thu theo chiều chuyến đang chạy
                route_data["ticket_price"] = fares["max"]
                route_data["ticket_price_by_direction"] = {"OUT": fares["OUT"], "BACK": fares["BACK"]}
            if route_data:
                route_ver = _content_version(route_data)
                if known_map.get("ROUTE") != route_ver:
                    items.append({"kind": "ROUTE", "version": route_ver, "data": route_data})

        # PLANNED_TRIPS (mốc 1 để mảng rỗng)
        if known_map.get("PLANNED_TRIPS") != 1:
            items.append({"kind": "PLANNED_TRIPS", "version": 1, "data": []})

        return {"server_time": now_iso, "items": items}

    def issue_revoked_sync_token(
        self, *, public_key_pem: str, challenge_id: uuid.UUID, signature: str
    ) -> dict[str, Any]:
        """Xác thực khóa máy đã bị thu hồi để CHỈ gửi nốt hàng đợi /pos/events/sync."""
        try:
            spki = parse_public_key_bytes(public_key_pem)
        except Exception as exc:
            raise ProblemException(
                status=400,
                code="DEVICE_PROOF_INVALID",
                title="Chữ ký máy không hợp lệ",
                detail="Khóa công khai không đúng định dạng.",
            ) from exc

        dev_repo = DeviceRepository(self.db)
        nonce = dev_repo.consume_challenge(
            challenge_id=challenge_id,
            client="pos",
            public_key_hash=hash_public_key(spki),
        )
        if not nonce:
            raise ProblemException(
                status=400,
                code="DEVICE_PROOF_INVALID",
                title="Challenge không hợp lệ",
                detail="Challenge không tồn tại, đã dùng hoặc không khớp khóa.",
            )
        if not verify_ecdsa_p256_signature(spki, nonce, signature):
            raise ProblemException(
                status=400,
                code="DEVICE_PROOF_INVALID",
                title="Chữ ký máy không hợp lệ",
                detail="Chữ ký challenge không khớp.",
            )
        dev = self.repo.get_device_for_revoked_sync(spki)
        if not dev or dev["status"] not in ("REVOKED", "SUSPENDED"):
            raise ProblemException(
                status=403,
                code="DEVICE_PROOF_INVALID",
                title="Không đủ điều kiện đồng bộ bù",
                detail="Chỉ thiết bị đã bị thu hồi hoặc đang tạm khóa mới dùng luồng gửi nốt hàng đợi.",
            )
        token, ttl = create_revoked_sync_token(device_id=dev["id"])
        cutoff = dev.get("revoked_at") if dev["status"] == "REVOKED" else dev.get("suspended_at")
        return {
            "sync_token": token,
            "expires_in": ttl,
            # Giữ trường revoked_at để tương thích app POS hiện tại; bổ sung trường tùy chọn cho trạng thái tạm khóa
            "revoked_at": cutoff.isoformat() if cutoff else None,
            "suspended_at": dev["suspended_at"].isoformat() if dev.get("suspended_at") else None,
            "device_status": dev["status"],
        }

    # ---------- POS Events Sync & Online Scan ----------
    def record_vehicle_position(self, scope: DataScope, body: VehiclePositionRequest) -> dict[str, Any]:
        """Chỉ nhận từ máy của phiên đang giữ ca mở; biển số lấy từ ca."""
        shift = self.repo.get_open_shift_for_user(scope.user_id)
        if scope.device_id is None or not shift or shift["device_id"] != scope.device_id:
            raise not_found_trip()
        if body.trip_id is not None:
            trip = self.repo.get_trip(body.trip_id)
            if not trip or trip["shift_id"] != shift["id"]:
                raise not_found_trip()
        recorded_at = body.recorded_at
        if recorded_at.tzinfo is None:
            recorded_at = recorded_at.replace(tzinfo=timezone.utc)
        # Giờ máy POS chỉnh theo độ lệch của ca, giống sự kiện quét
        recorded_at += timedelta(milliseconds=int(shift["clock_offset_ms"] or 0))
        if recorded_at > datetime.now(timezone.utc) + timedelta(seconds=60):
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Giờ không hợp lệ",
                detail="recorded_at không được ở tương lai.",
            )
        self.repo.insert_vehicle_position(
            trip_id=body.trip_id,
            device_id=scope.device_id,
            vehicle_plate=shift["vehicle_plate"],
            lat=body.lat,
            lng=body.lng,
            accuracy_m=body.accuracy_m,
            recorded_at=recorded_at,
        )
        return {"ok": True}

    def sync_pos_events(self, scope: DataScope, events: list[SignedEventInput]) -> dict[str, Any]:
        if scope.device_id is None:
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Thiếu thiết bị POS",
                detail="Phiên POS phải gắn với thiết bị đã duyệt.",
            )
        self._lock_sync_device(scope)
        acks: list[dict[str, Any]] = []
        for env in events:
            # Mỗi sự kiện một giao dịch: khóa theo thứ tự máy, ca, ví, cấp số rồi nhả ngay, hai xe không deadlock
            device = self._lock_sync_device(scope)
            hmac_key_b64 = decrypt_secret_key(bytes(device["hmac_key_enc"])) if device.get("hmac_key_enc") else ""
            acks.append(self._process_one_event(scope, device, hmac_key_b64, env))
            self.db.commit()
        return {"acks": acks}

    def _lock_sync_device(self, scope: DataScope) -> dict[str, Any]:
        device = self.repo.get_device_for_sync(scope.device_id)  # type: ignore[arg-type]
        if not device:
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Thiết bị đã bị thu hồi",
                detail="Thiết bị không tồn tại.",
            )
        if device["status"] != "ACTIVE" and not (scope.sync_only and device["status"] in ("REVOKED", "SUSPENDED")):
            raise ProblemException(
                status=403,
                code="DEVICE_SUSPENDED" if device["status"] == "SUSPENDED" else "DEVICE_REVOKED",
                title="Thiết bị đang tạm khóa" if device["status"] == "SUSPENDED" else "Thiết bị đã bị thu hồi",
                detail=(
                    "Thiết bị đang bị tạm khóa, liên hệ IT đơn vị."
                    if device["status"] == "SUSPENDED"
                    else "Thiết bị không còn hoạt động."
                ),
            )
        return device

    def _process_one_event(
        self,
        scope: DataScope,
        device: dict[str, Any],
        hmac_key_b64: str,
        env: SignedEventInput,
    ) -> dict[str, Any]:
        try:
            raw: dict[str, Any] = json.loads(env.payload)
            event_id = uuid.UUID(str(raw["event_id"]))
        except Exception as exc:
            raise ProblemException(
                status=422,
                code="EVENT_PAYLOAD_INVALID",
                title="Payload sự kiện không hợp lệ",
                detail="Không thể đọc JSON sự kiện POS.",
            ) from exc

        # 1. Idempotency FIRST (gửi lại cùng event_id, kể cả đồng thời, trả kết quả cũ)
        existing = self.repo.get_pos_event(event_id)
        if existing and existing["device_id"] == device["id"]:
            return self._duplicate_ack(event_id, existing)

        try:
            seq: int | None = SEQ_ADAPTER.validate_python(raw.get("seq"))
        except ValidationError:
            seq = None

        # 2. Kiểm chữ ký HMAC; sai thì không đẩy chuỗi
        if not hmac_key_b64 or not verify_event_hmac(hmac_key_b64, env.prev_hmac, env.payload, env.hmac):
            self._flag_chain(device, {"event_id": str(event_id), "seq": seq, "reason": "HMAC_INVALID"})
            return self._rejected_ack(event_id, "HMAC_INVALID")

        try:
            hmac_bytes = base64.b64decode(env.hmac.strip())
            prev_hmac_bytes = base64.b64decode(env.prev_hmac.strip()) if env.prev_hmac else None
        except (ValueError, TypeError):
            return self._rejected_ack(event_id, "EVENT_PAYLOAD_INVALID")

        if existing:  # event_id của máy khác: không trả kết quả của máy đó
            self._advance_chain(device, seq, hmac_bytes)
            return self._rejected_ack(event_id, "EVENT_ID_CONFLICT")
        if seq is not None and self.repo.has_device_seq(device["id"], seq):
            self._flag_chain(device, {"event_id": str(event_id), "seq": seq, "reason": "SEQ_CONFLICT"})
            return self._rejected_ack(event_id, "SEQ_CONFLICT")

        # Gửi lại đúng sự kiện cuối (bị từ chối mà không lưu được) thì không tính đứt chuỗi.
        # Thiếu seq (seq > last_seq + 1) chỉ là "đang chờ" — chỉ kết luận đứt chuỗi lúc kết ca (offline-sync.md).
        last_seq = device.get("last_seq")
        last_hmac = bytes(device["last_hmac"]) if device.get("last_hmac") else None
        if seq is not None and last_seq is not None and hmac_bytes != last_hmac:
            if seq == int(last_seq) + 1 and prev_hmac_bytes != last_hmac:
                self._flag_chain(
                    device,
                    {"event_id": str(event_id), "expected_seq": int(last_seq) + 1, "got_seq": seq, "reason": "HMAC_CHAIN_MISMATCH"},
                )

        # 3. Kiểm nội dung, ca, chuyến; lỗi thì chỉ từ chối riêng sự kiện này
        reject_code: str | None = None
        ev = None
        shift: dict[str, Any] | None = None
        try:
            ev = POS_EVENT_ADAPTER.validate_python(raw)
        except ValidationError:
            reject_code = "EVENT_PAYLOAD_INVALID"

        try:
            shift_id = uuid.UUID(str(raw.get("shift_id")))
        except ValueError:
            shift_id = None
        if shift_id is not None:
            shift = self.repo.get_shift_by_id(shift_id, for_update=True)
        if shift and (shift["device_id"] != device["id"] or (not scope.sync_only and shift["user_id"] != scope.user_id)):
            shift = None

        occurred_at = datetime.now(timezone.utc)
        scan_result: dict[str, Any] | None = None
        if ev is not None:
            if not shift:
                reject_code = "SHIFT_NOT_FOUND"
            else:
                occurred_at = datetime.fromtimestamp(
                    (ev.occurred_at + int(shift["clock_offset_ms"])) / 1000.0, tz=timezone.utc
                )
                lock_cutoff = (
                    device.get("revoked_at")
                    if device["status"] == "REVOKED"
                    else device.get("suspended_at")
                )
                is_revoked_late = (
                    scope.sync_only
                    and shift.get("force_closed_by") is not None
                    and lock_cutoff is not None
                    and occurred_at <= lock_cutoff
                )
                if scope.sync_only and lock_cutoff is not None and occurred_at > lock_cutoff:
                    reject_code = "DEVICE_SUSPENDED" if device["status"] == "SUSPENDED" else "DEVICE_REVOKED"
                elif shift["status"] != "OPEN" and not is_revoked_late:
                    reject_code = "SHIFT_CLOSED"

        if ev is not None and reject_code is None:
            assert shift is not None
            # Savepoint: từ chối giữa chừng thì không để lại chuyến, lượt hay bút toán
            savepoint = self.db.begin_nested()
            try:
                scan_result = self._apply_event(
                    device=device,
                    shift=shift,
                    ev=ev,
                    occurred_at=occurred_at,
                    prev_hmac_bytes=prev_hmac_bytes,
                    hmac_bytes=hmac_bytes,
                )
                inserted = self.repo.insert_pos_event(
                    event_id=event_id,
                    device_id=device["id"],
                    shift_id=shift["id"],
                    trip_id=ev.trip_id,
                    seq=ev.seq,
                    kind=ev.kind,
                    payload=env.payload,
                    prev_hmac=prev_hmac_bytes,
                    hmac_bytes=hmac_bytes,
                    result_json=scan_result,
                    status="ACCEPTED",
                    reject_code=None,
                    occurred_at=occurred_at,
                )
                if not inserted:  # máy khác vừa ghi cùng event_id
                    raise _Reject("EVENT_ID_CONFLICT")
                savepoint.commit()
                # Lượt của ca đã đóng về muộn làm đổi tỷ lệ
                if ev.kind == "SCAN" and shift["status"] != "OPEN":
                    self._check_manual_ratio(shift)
                # Ca đóng cưỡng bức nhận thêm vé lẻ muộn -> tính lại cash_collected, mở lại DISCREPANCY nếu đã xử lý
                if scope.sync_only and ev.kind == "SCAN" and ev.method == "CASH" and shift.get("force_closed_by") is not None:
                    old_cash = int(shift.get("cash_collected") or 0)
                    new_cash, _ = self.repo.get_shift_scan_summary(shift["id"])
                    if new_cash > old_cash:
                        self._apply_late_cash(shift, old_cash=old_cash, new_cash=new_cash)
            except _Reject as exc:
                savepoint.rollback()
                reject_code, scan_result = exc.code, None
            except ProblemException as exc:
                savepoint.rollback()
                if exc.code != "FARE_NOT_CONFIGURED":
                    raise
                reject_code, scan_result = exc.code, None

        self._advance_chain(device, seq, hmac_bytes)
        if reject_code is None:
            return {"event_id": str(event_id), "status": "ACCEPTED", "scan": scan_result, "reject_code": None}

        # Lưu sự kiện bị từ chối để gửi lại vẫn nhận cùng câu trả lời
        kind = raw.get("kind")
        if seq is not None and kind in ("SCAN", "TRIP_START", "TRIP_END") and reject_code != "EVENT_ID_CONFLICT":
            # Ca lạ vẫn lưu (không kèm ca, chuyến) để không bị coi là thiếu seq lúc kết ca
            self.repo.insert_pos_event(
                event_id=event_id,
                device_id=device["id"],
                shift_id=shift["id"] if shift else None,
                trip_id=ev.trip_id if ev is not None and shift else None,
                seq=seq,
                kind=kind,
                payload=env.payload,
                prev_hmac=prev_hmac_bytes,
                hmac_bytes=hmac_bytes,
                result_json=None,
                status="REJECTED",
                reject_code=reject_code,
                occurred_at=occurred_at,
            )
        return self._rejected_ack(event_id, reject_code)

    def _check_manual_ratio(self, shift: dict[str, Any]) -> None:
        """Gắn cờ MANUAL_HIGH khi tỷ lệ lượt thủ công + CCCD của ca vượt ngưỡng (age-verification.md)."""
        shift_date = self.fare_svc.business_date_of(shift["opened_at"])
        policies = self.fare_svc.repo.get_policies_at(shift_date)
        try:
            min_scans = int(policies["MANUAL_HIGH_MIN_SCANS"])
            percent = int(policies["MANUAL_HIGH_PERCENT"])
        except (KeyError, ValueError):
            return
        total = manual = cccd = 0
        for scan in self.repo.list_shift_boarding_scans(shift["id"]):
            # Chuyển xe do sự cố có chuyến sự cố thật không phải lượt mới: bỏ khỏi cả tử và mẫu
            if scan["manual_reason"] == "VEHICLE_TRANSFER" and self.repo.has_recent_incident_trip(
                trip_id=scan["trip_id"],
                route_id=shift["route_id"],
                occurred_at=scan["scanned_at"],
                window=timedelta(hours=self.settings.vehicle_transfer_window_hours),
            ):
                continue
            total += 1
            manual += scan["method"] == "MANUAL_FREE"
            cccd += scan["method"] == "CCCD"
        if total < min_scans or (manual + cccd) * 100 <= percent * total:
            return
        if self.repo.has_open_manual_ratio_flag(shift["id"]):
            return
        self.repo.insert_review_flag(
            kind="MANUAL_HIGH",
            target_type="SHIFT",
            target_id=shift["id"],
            evidence={
                "reason": "HIGH_RATIO",
                "total_scans": total,
                "manual_scans": manual,
                "cccd_scans": cccd,
                "percent": round((manual + cccd) * 100 / total, 1),
                "min_scans": min_scans,
                "max_percent": percent,
            },
        )

    def _apply_late_cash(self, shift: dict[str, Any], *, old_cash: int, new_cash: int) -> None:
        reopen = shift["status"] == "RECONCILED" or shift.get("resolved_by") is not None
        self.repo.update_shift_cash_and_reopen_if_resolved(
            shift["id"], new_cash_collected=new_cash, reopen_discrepancy=reopen
        )
        write_audit_log(
            self.db,
            actor_id=shift["user_id"],
            action="SHIFT_LATE_CASH_SYNC",
            entity="shifts",
            entity_id=shift["id"],
            before=(
                {
                    "status": shift["status"],
                    "cash_collected": old_cash,
                    "resolved_by": str(shift["resolved_by"]) if shift.get("resolved_by") else None,
                    "resolution": shift.get("resolution"),
                    "discrepancy_reason": shift.get("discrepancy_reason"),
                }
                if reopen
                else None
            ),
            after={"old_cash": old_cash, "new_cash": new_cash, "reopened_discrepancy": reopen},
        )
        if not reopen:
            return
        slip = shift.get("slip_code") or str(shift["id"])[:6].upper()
        for manager_id in self.repo.list_company_manager_ids(shift["company_id"]):
            # Không ghi số tiền: người nhận tiền phải đếm trước khi thấy số phải nộp
            self.repo.create_notification(
                user_id=manager_id,
                kind="SHIFT_REOPENED",
                title="Ca đã xử lý được mở lại",
                body=f"Ca {slip} nhận thêm vé lẻ gửi muộn từ máy đã thu hồi. Vui lòng kiểm tra và xử lý lại.",
                data={"shift_id": str(shift["id"])},
            )

    @staticmethod
    def _rejected_ack(event_id: uuid.UUID, code: str) -> dict[str, Any]:
        return {"event_id": str(event_id), "status": "REJECTED", "scan": None, "reject_code": code}

    @staticmethod
    def _duplicate_ack(event_id: uuid.UUID, existing: dict[str, Any]) -> dict[str, Any]:
        return {
            "event_id": str(event_id),
            "status": "DUPLICATE",
            "scan": existing.get("result_json"),
            "reject_code": existing.get("reject_code"),
        }

    def _flag_chain(self, device: dict[str, Any], evidence: dict[str, Any]) -> None:
        self.repo.mark_device_suspicious(device["id"])
        self.repo.insert_review_flag(kind="CHAIN_GAP", target_type="DEVICE", target_id=device["id"], evidence=evidence)

    def _advance_chain(self, device: dict[str, Any], seq: int | None, hmac_bytes: bytes) -> None:
        """Đẩy chuỗi của máy, kể cả khi sự kiện bị từ chối (HMAC đã đúng)."""
        last_seq = device.get("last_seq")
        if seq is None or (last_seq is not None and seq <= int(last_seq)):
            return
        self.repo.update_device_chain(device["id"], last_seq=seq, last_hmac=hmac_bytes)
        device["last_seq"] = seq
        device["last_hmac"] = hmac_bytes

    def _apply_event(
        self,
        *,
        device: dict[str, Any],
        shift: dict[str, Any],
        ev: Any,
        occurred_at: datetime,
        prev_hmac_bytes: bytes | None,
        hmac_bytes: bytes,
    ) -> dict[str, Any] | None:
        trip = self.repo.get_trip(ev.trip_id)
        if (trip and trip["shift_id"] != shift["id"]) or (not trip and ev.kind == "TRIP_END"):
            raise _Reject("TRIP_NOT_FOUND")

        if ev.kind == "TRIP_END":
            self.repo.end_trip(
                trip_id=ev.trip_id, ended_at=occurred_at, incident=ev.incident, auto_closed=ev.auto_closed
            )
            return None
        if ev.kind == "TRIP_START":
            self.repo.start_trip(
                trip_id=ev.trip_id, shift_id=shift["id"], direction=ev.direction, started_at=occurred_at
            )
        else:
            # Lượt quét tới trước TRIP_START thì tạo chuyến tạm, TRIP_START sẽ ghi đè
            self.repo.ensure_trip(trip_id=ev.trip_id, shift_id=shift["id"], direction="OUT", started_at=occurred_at)
        # Chuyến cùng mã vừa được ca khác tạo đồng thời
        if self.repo.get_trip(ev.trip_id)["shift_id"] != shift["id"]:  # type: ignore[index]
            raise _Reject("TRIP_NOT_FOUND")
        if ev.kind == "TRIP_START":
            return None
        return self._handle_scan_event(
            device=device,
            shift=shift,
            ev=ev,
            occurred_at=occurred_at,
            prev_hmac_bytes=prev_hmac_bytes,
            hmac_bytes=hmac_bytes,
        )

    def _scan_response(
        self,
        *,
        event_id: uuid.UUID,
        result: str,
        code: str,
        method: str,
        fare_charged: int | None = None,
        fare_rule_applied: str | None = None,
        is_max_fare: bool = False,
        exit_methods: list[str] | None = None,
        previous_scanned_at: datetime | None = None,
    ) -> dict[str, Any]:
        """Tuyệt đối KHÔNG trả số dư, tên, số điện thoại khách cho POS."""
        return {
            "event_id": str(event_id),
            "result": result,
            "code": code,
            "method": method,
            "fare_charged": fare_charged,
            "fare_rule_applied": fare_rule_applied,
            "is_max_fare": is_max_fare,
            "exit_methods": exit_methods or [],
            "previous_scanned_at": previous_scanned_at.isoformat() if previous_scanned_at else None,
        }

    def _child_reply(
        self, scan: dict[str, Any], result: str, code: str, fare: int | None = None
    ) -> dict[str, Any]:
        return self._scan_response(
            event_id=scan["scan_id"],
            result=result,
            code=code,
            method=scan["method"],
            fare_charged=fare,
            fare_rule_applied="CHILD_FLAT" if result == "GREEN" else None,
        )

    def _child_refused(
        self, scan: dict[str, Any], code: str, *, boarded: bool, loss_reason: str, **ids: Any
    ) -> dict[str, Any]:
        """Online: Đỏ. POS đã cho lên trước khi server xét: ghi thất thu, không trừ ai."""
        if boarded:
            self.repo.insert_scan_log(
                **scan, **ids, pos_result="GREEN", fare_charged=0, fare_rule_applied="CHILD_FLAT",
                loss_reason=loss_reason,
            )
        return self._child_reply(scan, "RED", code)

    def _charge_child(
        self, scan: dict[str, Any], *, user_id: uuid.UUID, shift: dict[str, Any], fare: int, allow_debt: bool, **ids: Any
    ) -> None:
        self.repo.insert_scan_log(
            **scan, **ids, user_id=user_id, pos_result="GREEN", fare_charged=fare, fare_rule_applied="CHILD_FLAT"
        )
        if fare > 0:
            self.fare_svc.debit_for_scan_in_tx(
                user_id=user_id,
                amount=fare,
                scan_log_id=scan["scan_id"],
                shift_id=shift["id"],
                allow_debt=allow_debt,
                idempotency_key=f"scan:{scan['scan_id']}",
            )

    def _handle_companion(
        self, *, ev: Any, shift: dict[str, Any], occurred_at: datetime, allow_debt: bool, scan: dict[str, Any]
    ) -> dict[str, Any]:
        try:
            parent_id = uuid.UUID(str(ev.companion_of_id))
        except ValueError:
            parent_id = None
        parent = self.repo.get_parent_scan_in_trip(parent_id, scan["trip_id"]) if parent_id else None
        if not parent or parent.get("user_id") is None:
            return self._child_refused(
                scan, "PARENT_SCAN_NOT_FOUND", boarded=allow_debt, loss_reason="PARENT_SCAN_NOT_FOUND"
            )
        user_id = parent["user_id"]
        policies = self.fare_svc.repo.get_policies_at(self.fare_svc.business_date_of(occurred_at))
        max_children = int(policies.get("COMPANION_MAX_CHILDREN", "4"))
        child_fare = int(policies.get("CHILD_FARE", "3000"))
        # Khóa ví trước khi đếm: hai yêu cầu đồng thời không cùng vượt giới hạn
        self.fare_svc.lock_wallet_for_fare(user_id)
        count = self.repo.count_companions_for_scan(parent_id)
        if count >= max_children:
            reply = self._child_refused(
                scan, "COMPANION_LIMIT_EXCEEDED", boarded=allow_debt, loss_reason="COMPANION_OVER_LIMIT",
                companion_of_id=parent_id,
            )
            if allow_debt:
                self.repo.insert_review_flag(
                    kind="CHILD_OVER_LIMIT",
                    target_type="USER",
                    target_id=user_id,
                    scan_log_id=scan["scan_id"],
                    evidence={"reason": "COMPANION_OVER_LIMIT", "count": count + 1, "limit": max_children},
                )
            return reply
        if not allow_debt:
            _, avail = self.fare_svc.check_debit_availability_in_tx(user_id=user_id, amount=child_fare)
            if avail in ("IN_DEBT", "INSUFFICIENT_BALANCE"):
                return self._child_reply(scan, "RED", avail)
        self._charge_child(
            scan, user_id=user_id, shift=shift, fare=child_fare, allow_debt=allow_debt, companion_of_id=parent_id
        )
        self.repo.create_notification(
            user_id=user_id,
            kind="CHILD_BOARDED",
            title="Trẻ đi kèm đã lên xe",
            body=f"Ghi nhận 1 trẻ đi kèm ({child_fare:,}đ).",
            data={"scan_log_id": str(scan["scan_id"]), "companion_of_id": str(parent_id)},
        )
        return self._child_reply(scan, "GREEN", "OK", child_fare)

    def _handle_child_qr(
        self, *, ev: Any, shift: dict[str, Any], occurred_at: datetime, allow_debt: bool, scan: dict[str, Any]
    ) -> dict[str, Any]:
        # allow_debt ở đây đồng nghĩa POS đã cho lên (Đỏ, Vàng offline đã trả về sớm)
        event_id: uuid.UUID = scan["scan_id"]
        try:
            cp = verify_child_qr(ev.qr, base64.b64decode(get_cert_public_key_b64()))
        except ValueError:
            cp = None
        child = self.repo.get_child_pass(cp.child_pass_id) if cp else None
        if cp is None or child is None:
            return self._child_refused(scan, "CHILD_QR_INVALID", boarded=allow_debt, loss_reason="CHILD_CODE_INVALID")
        child_pass_id = cp.child_pass_id
        business_date = self.fare_svc.business_date_of(occurred_at)
        if cp.valid_until <= business_date.isoformat() or child["valid_until"] <= business_date:
            return self._child_refused(
                scan, "CHILD_QR_EXPIRED", boarded=allow_debt, loss_reason="CHILD_CODE_EXPIRED",
                child_pass_id=child_pass_id,
            )
        blocked = (
            child["status"] != "ACTIVE"
            or cp.qr_version != int(child["qr_version"])
            or self.repo.is_child_pass_blacklisted(child_pass_id, cp.qr_version) is not None
        )
        if blocked:
            blocked_at = self.repo.get_child_code_blocked_at(child_pass_id, cp.qr_version)
            # Khóa hoặc đổi mã SAU giờ đi thì lượt đã đi vẫn tính tiền
            if not allow_debt or blocked_at is None or blocked_at <= occurred_at:
                return self._child_refused(
                    scan, "CHILD_QR_LOCKED", boarded=allow_debt, loss_reason="CARD_LOCKED",
                    child_pass_id=child_pass_id,
                )
        policies = self.fare_svc.repo.get_policies_at(business_date)
        # Đã tắt mã in: online từ chối; lượt đã cho lên offline vẫn tính tiền
        if str(policies.get("CHILD_QR_ENABLED", "true")).strip().lower() not in ("true", "1", "yes") and not allow_debt:
            return self._child_reply(scan, "RED", "CHILD_QR_DISABLED")
        user_id = child["guardian_user_id"]
        daily_limit = int(policies.get("CHILD_DAILY_LIMIT", "4"))
        child_fare = int(policies.get("CHILD_FARE", "3000"))
        debt_ok = allow_debt or str(policies.get("CHILD_NO_BALANCE_ACTION", "ALLOW_DEBT")).upper() == "ALLOW_DEBT"
        # Khóa ví trước khi chống quét lặp và đếm lượt trong ngày
        self.fare_svc.lock_wallet_for_fare(user_id)
        previous = self.repo.find_previous_green_scan_in_trip(trip_id=scan["trip_id"], child_pass_id=child_pass_id)
        if previous:
            return self._scan_response(
                event_id=event_id,
                result="YELLOW",
                code="ALREADY_SCANNED",
                method="CHILD_QR",
                previous_scanned_at=previous["scanned_at"],
            )
        today_count = self.repo.count_child_scans_on_date(
            child_pass_id, business_date, self.settings.business_timezone
        )
        over_limit = today_count >= daily_limit
        if over_limit:
            if not allow_debt:
                return self._child_reply(scan, "RED", "CHILD_DAILY_LIMIT")
            child_fare = 0
            self.repo.insert_scan_log(
                **scan, user_id=user_id, child_pass_id=child_pass_id, pos_result="GREEN", fare_charged=0,
                fare_rule_applied="CHILD_FLAT", loss_reason="CHILD_OVER_LIMIT",
            )
            self.repo.insert_review_flag(
                kind="CHILD_OVER_LIMIT",
                target_type="CHILD_PASS",
                target_id=child_pass_id,
                scan_log_id=event_id,
                evidence={"reason": "CHILD_DAILY_LIMIT", "daily_count": today_count + 1, "daily_limit": daily_limit},
            )
        else:
            if not debt_ok:
                _, avail = self.fare_svc.check_debit_availability_in_tx(user_id=user_id, amount=child_fare)
                if avail == "INSUFFICIENT_BALANCE":
                    return self._child_reply(scan, "RED", avail)
            # Mã trẻ em không bị chặn vì phụ huynh nợ
            self._charge_child(
                scan, user_id=user_id, shift=shift, fare=child_fare, allow_debt=True, child_pass_id=child_pass_id
            )
        other = self.repo.find_child_scans_other_bus(
            child_pass_id=child_pass_id,
            vehicle_plate=shift.get("vehicle_plate"),
            occurred_at=occurred_at,
            window=timedelta(minutes=self.settings.card_clone_window_minutes),
            exclude_scan_id=event_id,
        )
        if other:
            self.repo.insert_review_flag(
                kind="CHILD_TWO_BUSES",
                target_type="CHILD_PASS",
                target_id=child_pass_id,
                scan_log_id=event_id,
                evidence={
                    "vehicle_plate": shift.get("vehicle_plate"),
                    "other_vehicle_plate": other["vehicle_plate"],
                    "other_scan_id": str(other["id"]),
                },
            )
        self.repo.create_notification(
            user_id=user_id,
            kind="CHILD_BOARDED",
            title=f"Bé {child['display_name']} đã lên xe",
            body="Lượt vượt giới hạn trong ngày, đã ghi nhận kiểm tra." if over_limit
            else f"Lượt đi bằng mã QR trẻ em ({child_fare:,}đ).",
            data={"scan_log_id": str(event_id), "child_pass_id": str(child_pass_id)},
        )
        return self._child_reply(scan, "GREEN", "OK", child_fare)

    def _handle_scan_event(
        self,
        *,
        device: dict[str, Any],
        shift: dict[str, Any],
        ev: Any,
        occurred_at: datetime,
        prev_hmac_bytes: bytes | None,
        hmac_bytes: bytes,
    ) -> dict[str, Any]:
        event_id: uuid.UUID = ev.event_id
        seq: int = ev.seq
        trip_id: uuid.UUID = ev.trip_id
        method: str = ev.method
        mode: str = ev.mode
        now_utc = datetime.now(timezone.utc)
        is_late_online = (
            mode == "ONLINE"
            and (
                (now_utc - occurred_at).total_seconds() > self.settings.online_late_grace_seconds
                or ev.pos_result == "GREEN"
            )
        )
        allow_debt = mode in ("OFFLINE", "PENDING") or is_late_online
        # POS đã cho lên trước khi server kịp xét: không từ chối suông, phải tính tiền hoặc ghi thất thu
        boarded = allow_debt and ev.pos_result not in ("RED", "YELLOW")
        # Sự kiện OFFLINE/PENDING mà POS đã từ chối hoặc cảnh báo -> KHÔNG trừ tiền
        if allow_debt and ev.pos_result in ("RED", "YELLOW"):
            code = "OFFLINE_REJECTED" if ev.pos_result == "RED" else "ALREADY_SCANNED"
            return self._scan_response(event_id=event_id, result=ev.pos_result, code=code, method=method)
        lat, lng, stop_seq, stop_source = ev.lat, ev.lng, ev.stop_seq, ev.stop_source
        route_id = shift["route_id"]

        user_id: uuid.UUID | None = None
        card_id: uuid.UUID | None = None
        raw_card_uid: str | None = None
        cccd_hash: str | None = None
        birth_year: int | None = None
        manual_reason: str | None = None
        receipt_no: str | None = None
        qr_nonce: str | None = None
        qr_issued_at: datetime | None = None

        if method in ("COMPANION", "CHILD_QR"):
            handler = self._handle_companion if method == "COMPANION" else self._handle_child_qr
            return handler(
                ev=ev,
                shift=shift,
                occurred_at=occurred_at,
                allow_debt=allow_debt,
                scan={
                    "scan_id": event_id,
                    "device_id": device["id"],
                    "device_seq": seq,
                    "prev_hmac": prev_hmac_bytes,
                    "event_hmac": hmac_bytes,
                    "trip_id": trip_id,
                    "vehicle_plate": shift.get("vehicle_plate"),
                    "stop_seq": stop_seq,
                    "stop_source": stop_source,
                    "method": method,
                    "scanned_at": occurred_at,
                    "lat": lat,
                    "lng": lng,
                    "mode": mode,
                },
            )

        if method == "QR":
            # Lượt được ghi nợ xét QR theo lúc đi; ONLINE đúng giờ xét theo giờ server
            ref_sec = int((occurred_at if allow_debt else now_utc).timestamp())
            server_spki = base64.b64decode(get_cert_public_key_b64())
            try:
                dyn = verify_dynamic_qr(
                    ev.qr,
                    server_spki,
                    now_sec=ref_sec,
                    max_skew_seconds=self.settings.qr_max_skew_seconds,
                )
            except ValueError as exc:
                code = "QR_EXPIRED" if str(exc) == "QR_EXPIRED" else "QR_INVALID"
                return self._scan_response(event_id=event_id, result="RED", code=code, method=method)
            if self.repo.is_device_revoked(dyn.cert.device_id, at=occurred_at if allow_debt else None):
                if boarded:
                    self.repo.insert_scan_log(
                        scan_id=event_id,
                        device_id=device["id"],
                        device_seq=seq,
                        prev_hmac=prev_hmac_bytes,
                        event_hmac=hmac_bytes,
                        trip_id=trip_id,
                        vehicle_plate=shift.get("vehicle_plate"),
                        stop_seq=stop_seq,
                        stop_source=stop_source,
                        method=method,
                        qr_nonce=dyn.nonce_hex,
                        qr_issued_at=datetime.fromtimestamp(dyn.issued_at_sec, tz=timezone.utc),
                        scanned_at=occurred_at,
                        lat=lat,
                        lng=lng,
                        mode=mode,
                        pos_result="GREEN",
                        fare_charged=0,
                        loss_reason="DEVICE_REVOKED",
                    )
                return self._scan_response(event_id=event_id, result="RED", code="DEVICE_CERT_REVOKED", method=method)
            user_id = dyn.cert.subject_id
            qr_nonce = dyn.nonce_hex
            qr_issued_at = datetime.fromtimestamp(dyn.issued_at_sec, tz=timezone.utc)
        elif method == "NFC":
            raw_card_uid = ev.card_uid.strip()
            card = self.fare_svc.lookup_card_for_scan(raw_card_uid)
            if not card:
                if not boarded:
                    return self._scan_response(event_id=event_id, result="RED", code="UNKNOWN_CARD", method=method)
            else:
                card_id = card["id"]
                user_id = card["owner_user_id"]
                card_bl = self.fare_svc.check_card_blacklist(card_id)
                if card["status"] != "ACTIVE" or card_bl is not None:
                    if not boarded:
                        code = "IN_DEBT" if card_bl == "DEBT" else "BLOCKED"
                        return self._scan_response(event_id=event_id, result="RED", code=code, method=method)
        elif method == "CCCD":
            cccd_hash = ev.cccd_hash
            birth_year = ev.birth_year
        elif method == "CASH":
            receipt_no = ev.receipt_no
        elif method == "MANUAL_FREE":
            manual_reason = ev.manual_reason

        loss: tuple[str, str] | None = None  # (loss_reason, mã trả POS)
        if method == "NFC" and boarded:
            if card_id is None:
                loss = ("UNKNOWN_CARD", "UNKNOWN_CARD")
            elif card["status"] != "ACTIVE" or card_bl not in (None, "DEBT"):
                blocked_at = self.repo.get_card_blocked_at(card_id)
                if blocked_at is None or blocked_at <= occurred_at:
                    loss = ("CARD_LOCKED", "BLOCKED")

        if user_id is not None and loss is None:
            profile = self.repo.get_user_profile_for_home(user_id)
            gone = not profile or profile["status"] == "DELETED"
            if gone and boarded:
                loss = ("DELETED_ACCOUNT", "BLOCKED" if profile else "QR_INVALID")
            elif not profile:
                return self._scan_response(event_id=event_id, result="RED", code="QR_INVALID", method=method)
            elif profile["status"] != "ACTIVE" and not boarded:
                # Tài khoản chỉ bị khóa vẫn đòi được nên lượt đã đi vẫn tính tiền
                return self._scan_response(event_id=event_id, result="RED", code="BLOCKED", method=method)

        if loss is not None:
            prev_scan = (
                self.repo.find_previous_green_scan_in_trip(trip_id=trip_id, card_id=card_id) if card_id else None
            )
            if prev_scan:
                return self._scan_response(
                    event_id=event_id,
                    result="YELLOW",
                    code="ALREADY_SCANNED",
                    method=method,
                    previous_scanned_at=prev_scan["scanned_at"],
                )
            # Thất thu: POS đã cho lên nhưng không trừ được ai, để trống user_id
            self.repo.insert_scan_log(
                scan_id=event_id,
                device_id=device["id"],
                device_seq=seq,
                prev_hmac=prev_hmac_bytes,
                event_hmac=hmac_bytes,
                trip_id=trip_id,
                vehicle_plate=shift.get("vehicle_plate"),
                stop_seq=stop_seq,
                stop_source=stop_source,
                method=method,
                card_id=card_id,
                raw_card_uid=raw_card_uid,
                qr_nonce=qr_nonce,
                qr_issued_at=qr_issued_at,
                scanned_at=occurred_at,
                lat=lat,
                lng=lng,
                mode=mode,
                pos_result="GREEN",
                fare_charged=0,
                loss_reason=loss[0],
            )
            return self._scan_response(event_id=event_id, result="RED", code=loss[1], method=method)

        # Blacklist user (trừ vé lẻ và miễn vé thủ công)
        if user_id is not None and method in ("QR", "NFC"):
            bl_reason = self.fare_svc.check_user_blacklist(user_id)
            if bl_reason is not None and not allow_debt:
                code = "IN_DEBT" if bl_reason == "DEBT" else "BLOCKED"
                return self._scan_response(event_id=event_id, result="RED", code=code, method=method)

        # Anti-passback trong cùng chuyến -> HTTP 200, YELLOW, KHÔNG trừ tiền
        if method in ("QR", "NFC", "CCCD"):
            prev_scan = self.repo.find_previous_green_scan_in_trip(
                trip_id=trip_id,
                user_id=user_id if method in ("QR", "NFC") else None,
                card_id=card_id if method == "NFC" else None,
                cccd_hash=cccd_hash if method == "CCCD" else None,
            )
            if prev_scan:
                return self._scan_response(
                    event_id=event_id,
                    result="YELLOW",
                    code="ALREADY_SCANNED",
                    method=method,
                    previous_scanned_at=prev_scan["scanned_at"],
                )

        # Tính giá theo thời điểm lượt đi; khóa ví trước để hai lượt đồng thời không đọc số cũ
        if user_id is not None and method in ("QR", "NFC"):
            self.fare_svc.lock_wallet_for_fare(user_id)
        fare_result, exit_methods = self.fare_svc.calculate_trip_fare(
            route_id=route_id,
            occurred_at=occurred_at,
            method=method,
            manual_reason=manual_reason,
            birth_year=birth_year,
            user_id=user_id,
            direction=self.repo.get_trip(trip_id)["direction"],  # type: ignore[index]
            activate_pass=True,
            use_full_rules=True,
        )

        # CCCD chưa đủ tuổi -> Đỏ
        if method == "CCCD" and fare_result.rule_applied != "AGE_FREE":
            return self._scan_response(event_id=event_id, result="RED", code="AGE_NOT_ELIGIBLE", method=method)

        # Khóa ví và kiểm số dư/nợ TRƯỚC khi ghi scan_logs (cùng giao dịch DB)
        needs_debit = user_id is not None and method in ("QR", "NFC") and fare_result.fare_charged > 0
        if needs_debit:
            _, avail_status = self.fare_svc.check_debit_availability_in_tx(
                user_id=user_id,  # type: ignore[arg-type]
                amount=fare_result.fare_charged,
                allow_debt=allow_debt,
            )
            if avail_status in ("IN_DEBT", "INSUFFICIENT_BALANCE"):
                self.repo.insert_scan_log(
                    scan_id=event_id,
                    device_id=device["id"],
                    device_seq=seq,
                    prev_hmac=prev_hmac_bytes,
                    event_hmac=hmac_bytes,
                    trip_id=trip_id,
                    vehicle_plate=shift.get("vehicle_plate"),
                    stop_seq=stop_seq,
                    stop_source=stop_source,
                    method=method,
                    user_id=user_id,
                    card_id=card_id,
                    raw_card_uid=raw_card_uid,
                    scanned_at=occurred_at,
                    lat=lat,
                    lng=lng,
                    mode=mode,
                    pos_result="RED",
                    fare_charged=0,
                    fare_rule_applied=avail_status,
                )
                return self._scan_response(event_id=event_id, result="RED", code=avail_status, method=method)

        # Ghi scan_logs trước, rồi ghi bút toán sổ cái (FK wallet_transactions.scan_log_id -> scan_logs.id)
        self.repo.insert_scan_log(
            scan_id=event_id,
            device_id=device["id"],
            device_seq=seq,
            prev_hmac=prev_hmac_bytes,
            event_hmac=hmac_bytes,
            trip_id=trip_id,
            vehicle_plate=shift.get("vehicle_plate"),
            stop_seq=stop_seq,
            stop_source=stop_source,
            method=method,
            user_id=user_id,
            card_id=card_id,
            raw_card_uid=raw_card_uid,
            cccd_hash=cccd_hash,
            manual_reason=manual_reason,
            receipt_no=receipt_no,
            qr_nonce=qr_nonce,
            qr_issued_at=qr_issued_at,
            scanned_at=occurred_at,
            lat=lat,
            lng=lng,
            exit_methods=",".join(exit_methods) if exit_methods else None,
            mode=mode,
            pos_result="GREEN",
            fare_charged=fare_result.fare_charged,
            fare_rule_applied=fare_result.rule_applied,
            cap_fare=fare_result.cap_fare,
            concession=fare_result.concession,
        )
        if manual_reason == "VEHICLE_TRANSFER" and not self.repo.has_recent_incident_trip(
            trip_id=trip_id,
            route_id=route_id,
            occurred_at=occurred_at,
            window=timedelta(hours=self.settings.vehicle_transfer_window_hours),
        ):
            self.repo.insert_review_flag(
                kind="MANUAL_HIGH",
                target_type="SHIFT",
                target_id=shift["id"],
                scan_log_id=event_id,
                evidence={"reason": "NO_INCIDENT_TRIP", "event_id": str(event_id)},
            )
        if needs_debit:
            debit_status = self.fare_svc.debit_for_scan_in_tx(
                user_id=user_id,  # type: ignore[arg-type]
                amount=fare_result.fare_charged,
                scan_log_id=event_id,
                shift_id=shift["id"],
                allow_debt=allow_debt,
                idempotency_key=f"scan:{event_id}",
            )
            if debit_status == "DEBT_RECORDED":
                self.repo.create_notification(
                    user_id=user_id,  # type: ignore[arg-type]
                    kind="DEBT_RECORDED",
                    title="Tài khoản phát sinh nợ chuyến đi",
                    body="Chuyến đi lúc mất mạng hoặc xác nhận trễ không đủ số dư nên đã ghi nợ. Vui lòng nạp tiền để tiếp tục sử dụng.",
                    data={"scan_log_id": str(event_id), "amount": fare_result.fare_charged},
                )

        # Phát hiện gian lận: cùng thẻ NFC trên 2 xe quá gần nhau (nghi sao chép)
        if method == "NFC" and card_id is not None:
            others = self.repo.find_card_scans_other_bus(
                card_id=card_id,
                vehicle_plate=shift.get("vehicle_plate"),
                occurred_at=occurred_at,
                window=timedelta(minutes=self.settings.card_clone_window_minutes),
                exclude_scan_id=event_id,
            )
            if others:
                # Lượt gần nhất về thời gian; có lượt nào không thể đi kịp thì lấy lượt đó
                checked = [(o, *self._travel_check(lat, lng, occurred_at, o)) for o in others]
                other_card, dt_sec, dist_m, speed_kmh, impossible_travel = next(
                    (c for c in checked if c[4]), checked[0]
                )
                if impossible_travel:
                    self.repo.lock_card_suspected_clone(card_id)
                self.repo.insert_review_flag(
                    kind="CARD_TWO_BUSES",
                    target_type="CARD",
                    target_id=card_id,
                    scan_log_id=event_id,
                    evidence={
                        "vehicle_plate": shift.get("vehicle_plate"),
                        "other_vehicle_plate": other_card["vehicle_plate"],
                        "other_scan_id": str(other_card["id"]),
                        "other_scanned_at": other_card["scanned_at"].isoformat(),
                        "distance_m": round(dist_m, 1) if dist_m is not None else None,
                        "elapsed_seconds": round(dt_sec, 1),
                        "speed_kmh": round(speed_kmh, 1) if speed_kmh is not None else None,
                        "auto_locked": impossible_travel,
                    },
                )
                if impossible_travel and user_id is not None:
                    self.repo.create_notification(
                        user_id=user_id,
                        kind="CARD_LOCKED",
                        title="Thẻ tạm khóa do nghi sao chép",
                        body="Thẻ của bạn được ghi nhận trên hai xe ở hai vị trí không thể di chuyển kịp. Thẻ đã tạm khóa để bảo vệ tài khoản.",
                        data={"card_id": str(card_id), "scan_log_id": str(event_id)},
                    )

        # Phát hiện gian lận: cùng QR (cùng nonce + issued_at) trên 2 xe khác nhau
        if method == "QR" and user_id is not None and qr_nonce and qr_issued_at is not None:
            other_qr = self.repo.find_recent_qr_scan_other_bus(
                user_id=user_id,
                qr_nonce=qr_nonce,
                qr_issued_at=qr_issued_at,
                vehicle_plate=shift.get("vehicle_plate"),
                exclude_scan_id=event_id,
            )
            if other_qr:
                self.repo.insert_review_flag(
                    kind="QR_TWO_BUSES",
                    target_type="USER",
                    target_id=user_id,
                    scan_log_id=event_id,
                    evidence={
                        "vehicle_plate": shift.get("vehicle_plate"),
                        "other_vehicle_plate": other_qr["vehicle_plate"],
                        "other_scan_id": str(other_qr["id"]),
                        "qr_nonce": qr_nonce,
                        "qr_issued_at": qr_issued_at.isoformat(),
                    },
                )

        # BE13: Phát hiện cùng CCCD trên 2 xe khác nhau
        if method == "CCCD" and cccd_hash:
            other_cccd = self.repo.find_cccd_scans_other_bus(
                cccd_hash=cccd_hash,
                vehicle_plate=shift.get("vehicle_plate"),
                occurred_at=occurred_at,
                window=timedelta(minutes=self.settings.card_clone_window_minutes),
                exclude_scan_id=event_id,
            )
            if other_cccd:
                self.repo.insert_review_flag(
                    kind="CCCD_TWO_BUSES",
                    target_type="USER",
                    target_id=shift["user_id"],
                    scan_log_id=event_id,
                    evidence={
                        "vehicle_plate": shift.get("vehicle_plate"),
                        "other_vehicle_plate": other_cccd["vehicle_plate"],
                        "other_scan_id": str(other_cccd["id"]),
                    },
                )

        # BE07: lượt offline về muộn -> tính lại các lượt sau trong tuần & xử lý yêu cầu xuống xe chờ ghép
        if method in ("QR", "NFC") and user_id is not None:
            self.repo.close_pickup_on_boarding(user_id, occurred_at)
            if self.repo.has_later_boarding_scan(user_id, occurred_at, exclude=event_id):
                self.fare_svc.recalculate_week_scans_in_tx(user_id, occurred_at)
            self.fare_svc.process_pending_exits_for_user(user_id)
            # A5: ghép lượt xuống từ đầu đọc cửa ra về trước lượt lên trong cùng giao dịch
            from app.modules.pos_ops.application.exit_reader_service import ExitReaderService
            ExitReaderService(self.db).reconcile_pending_exit_taps(user_id)

        return self._scan_response(
            event_id=event_id,
            result="GREEN",
            code="OK",
            method=method,
            fare_charged=fare_result.fare_charged,
            fare_rule_applied=fare_result.rule_applied,
            is_max_fare=fare_result.is_max_fare,
            exit_methods=exit_methods,
        )

    def _travel_check(
        self, lat: float | None, lng: float | None, at: datetime, other: dict[str, Any]
    ) -> tuple[float, float | None, float | None, bool]:
        """(giây, mét, km/h, không thể đi kịp); thiếu GPS ở một lượt thì không kết luận."""
        dt_sec = abs((at - other["scanned_at"]).total_seconds())
        if lat is None or lng is None or other.get("lat") is None or other.get("lng") is None:
            return dt_sec, None, None, False
        dist_m = _haversine_meters(float(lat), float(lng), float(other["lat"]), float(other["lng"]))
        if dist_m < self.settings.card_clone_min_distance_m:
            return dt_sec, dist_m, None, False
        speed_kmh = (dist_m / 1000.0) / max(dt_sec / 3600.0, 1e-6)
        return dt_sec, dist_m, speed_kmh, speed_kmh > self.settings.card_clone_max_speed_kmh

    # ---------- Passenger Home, Wallet Ledger & Trip History ----------
    def get_passenger_home(self, scope: DataScope) -> dict[str, Any]:
        self.fare_svc.process_pending_exits_for_user(scope.user_id)
        Be13Service(self.db).send_expiry_reminders(scope.user_id)
        profile = self.repo.get_user_profile_for_home(scope.user_id)
        self.fare_svc.settle_due_orders(scope.user_id)
        snap = self.fare_svc.get_wallet_snapshot(scope.user_id)
        debt = None
        if snap["debt_balance"] > 0:
            latest = self.repo.get_latest_debt_scan(scope.user_id)
            debt = {
                "amount": snap["debt_balance"],
                "latest": (
                    {
                        "scan_id": str(latest["scan_id"]),
                        "route": _route_ref(latest),
                        "scanned_at": latest["scanned_at"].isoformat(),
                    }
                    if latest and latest.get("route_id")
                    else None
                ),
            }
        freq_rows = self.repo.get_frequent_routes(scope.user_id, limit=3)
        frequent_routes = [{"id": str(r["id"]), "ref": r["ref"], "name": r["name"]} for r in freq_rows]
        concession = profile.get("concession") if profile else "NONE"
        until = profile.get("concession_until") if profile else None
        if until is not None and until < self.fare_svc.today_business_date():
            concession = "NONE"
        low_balance = None
        if snap["debt_balance"] <= 0:
            priced = [(self.fare_svc.listed_fare_today(r["id"]), r) for r in freq_rows]
            short = [(fare, r) for fare, r in priced if fare is not None and fare > snap["balance"]]
            if short:
                fare, row = max(short, key=lambda x: x[0])
                low_balance = {"route": {"id": str(row["id"]), "ref": row["ref"], "name": row["name"]}, "required": fare}
        concession_label = (
            "Người cao tuổi"
            if concession == "ELDERLY"
            else "Học sinh, sinh viên"
            if concession == "STUDENT"
            else None
        )
        return {
            "full_name": profile.get("full_name") if profile else None,
            "balance": snap["balance"],
            "debt": debt,
            "low_balance": low_balance,
            "frequent_routes": frequent_routes,
            "today_spent": snap["today_spent"],
            "daily_cap": self.fare_svc.daily_cap_limit(scope.user_id),
            "concession_label": concession_label,
        }

    def list_passenger_wallet_transactions(
        self, scope: DataScope, *, cursor: str | None = None, limit: int = 20
    ) -> dict[str, Any]:
        page = self.fare_svc.list_wallet_transactions(scope, cursor=cursor, limit=limit)
        items = []
        for it in page["items"]:
            scan_info = None
            if it.get("scan_log_id"):
                sb = self.repo.get_scan_brief(uuid.UUID(it["scan_log_id"]))
                if sb and sb.get("route_id"):
                    scan_info = {
                        "id": str(sb["id"]),
                        "route": _route_ref(sb),
                        "scanned_at": sb["scanned_at"].isoformat(),
                    }
            items.append(
                {
                    "id": it["id"],
                    "type": it["type"],
                    "amount": it["amount"],
                    "balance_after": it["balance_after"],
                    "created_at": it["created_at"],
                    "scan": scan_info,
                    "gateway": it["gateway"],
                }
            )
        return {"items": items, "next_cursor": page["next_cursor"]}

    def list_passenger_trips(
        self, scope: DataScope, *, cursor: str | None = None, limit: int = 20
    ) -> dict[str, Any]:
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_passenger_trips(scope.user_id, limit=safe_limit + 1, offset=offset)
        items = [self._serialize_trip(r) for r in rows[:safe_limit]]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def get_passenger_trip(self, scope: DataScope, scan_id: uuid.UUID) -> dict[str, Any]:
        row = self.repo.get_passenger_trip_detail(scope.user_id, scan_id)
        if not row:
            raise not_found("Chuyến đi")
        base = self._serialize_trip(row)
        fare = base["fare_charged"]
        return {
            **base,
            "direction": row.get("direction") or "OUT",
            "vehicle_plate": row.get("vehicle_plate"),
            "fare_lines": (
                [{"label": _fare_rule_label(row.get("fare_rule_applied"), fare), "amount": fare}]
                if fare is not None
                else []
            ),
        }

    def _serialize_trip(self, row: dict[str, Any]) -> dict[str, Any]:
        status = _trip_fare_status(row)
        board_stop = None
        if row.get("stop_seq") is not None:
            board_stop = {"seq": int(row["stop_seq"]), "name": row.get("stop_name") or f"Trạm #{row['stop_seq']}"}
        return {
            "id": str(row["id"]),
            "route": _route_ref(row),
            "method": row["method"],
            "boarded_at": row["scanned_at"].isoformat(),
            "board_stop": board_stop,
            "status": status,
            "fare_charged": None if status == "PENDING" else (int(row["fare_charged"]) if row.get("fare_charged") is not None else None),
            "fare_rule_applied": row.get("fare_rule_applied"),
        }

    # ---------- BE05: Admin Shift Reconciliation ----------
    def _serialize_admin_shift(self, scope: DataScope, row: dict[str, Any]) -> dict[str, Any]:
        """Tuyệt đối KHÔNG trả expected_cash/cash_collected/ticket_count/counts khi ca OPEN hoặc CLOSED."""
        base: dict[str, Any] = {
            "id": str(row["id"]),
            "slip_code": row.get("slip_code") or f"CA-{str(row['id'])[:6].upper()}",
            "user_id": str(row["user_id"]),
            "user_name": row.get("user_name") or "",
            "role": row["role"],
            "duty": row.get("duty"),
            "company_id": str(row["company_id"]),
            "route": _route_ref(row) if row.get("route_id") else None,
            "vehicle_plate": row.get("vehicle_plate"),
            "device_name": row.get("device_name") or "",
            "opened_at": row["opened_at"].isoformat(),
        }
        status = row["status"]
        if status == "OPEN":
            last_seen = row.get("device_last_seen_at")
            return {
                **base,
                "status": "OPEN",
                "device_last_seen_at": last_seen.isoformat() if last_seen else None,
            }
        closed_at = row.get("closed_at")
        closed_iso = closed_at.isoformat() if closed_at else row["opened_at"].isoformat()
        force_closed = row.get("force_closed_by") is not None
        if status == "CLOSED":
            overdue = False
            if closed_at is not None:
                overdue = (datetime.now(timezone.utc) - closed_at) > timedelta(hours=self.settings.shift_overdue_hours)
            return {
                **base,
                "status": "CLOSED",
                "closed_at": closed_iso,
                "overdue": overdue,
                "force_closed": force_closed,
            }
        expected = int(row.get("cash_collected") or 0)
        received = int(row.get("cash_received") or 0)
        can_resolve = (
            status == "DISCREPANCY"
            and row.get("resolved_by") is None
            and scope.has_role("MANAGER", "COMPANY")
            and scope.user_id not in (row["user_id"], row.get("received_by"), row.get("force_closed_by"))
        )
        return {
            **base,
            "status": status,
            "closed_at": closed_iso,
            "force_closed": force_closed,
            "ticket_count": int(row.get("ticket_count") or 0),
            "expected_cash": expected,
            "received_cash": received,
            "difference": received - expected,
            "received_by_name": row.get("received_by_name") or "",
            "received_at": row["received_at"].isoformat() if row.get("received_at") else closed_iso,
            "received_note": row.get("received_note"),
            "reprint_count": int(row["reprint_count"]) if row.get("reprint_count") is not None else None,
            "resolution": row.get("resolution"),
            "discrepancy_reason": row.get("discrepancy_reason"),
            "resolved_by_name": row.get("resolved_by_name"),
            "can_resolve": can_resolve,
        }

    def get_admin_shift_counts(self, scope: DataScope, *, work_date: str | None) -> dict[str, int]:
        work_date = _parse_work_date(work_date)
        return self.repo.count_admin_shifts(
            company_id=scope.company_id,
            global_access=scope.global_access,
            work_date=work_date,
            tz=self.settings.business_timezone,
        )

    def list_admin_shifts(
        self,
        scope: DataScope,
        *,
        status: str,
        work_date: str | None,
        resolved: bool | None,
        cursor: str | None,
        limit: int,
    ) -> dict[str, Any]:
        if status not in ("OPEN", "CLOSED", "RECONCILED", "DISCREPANCY"):
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Trạng thái ca không hợp lệ",
                detail="Trạng thái ca phải là OPEN, CLOSED, RECONCILED hoặc DISCREPANCY.",
            )
        work_date = _parse_work_date(work_date)
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_admin_shifts(
            company_id=scope.company_id,
            global_access=scope.global_access,
            status=status,
            work_date=work_date,
            resolved=resolved,
            tz=self.settings.business_timezone,
            limit=safe_limit + 1,
            offset=offset,
        )
        items = [self._serialize_admin_shift(scope, r) for r in rows[:safe_limit]]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def receive_shift_cash(
        self, scope: DataScope, shift_id: uuid.UUID, body: ReceiveCashRequest
    ) -> dict[str, Any]:
        shift = self.repo.get_shift_by_id(shift_id, for_update=True)
        if not shift:
            raise not_found("Ca làm việc")
        assert_company_access(scope, shift.get("company_id"), "Ca làm việc")
        if shift["status"] != "CLOSED":
            raise ProblemException(
                status=409,
                code="SHIFT_NOT_CLOSED",
                title="Ca chưa sẵn sàng nhận tiền",
                detail="Ca không ở trạng thái chờ nộp tiền.",
            )
        if shift["user_id"] == scope.user_id:
            raise ProblemException(
                status=403,
                code="SELF_RECEIVE_FORBIDDEN",
                title="Không được tự nhận tiền",
                detail="Người nộp tiền không được tự nhận tiền ca của chính mình.",
            )
        expected = int(shift.get("cash_collected") or 0)
        received = int(body.received_cash)
        closer = shift.get("force_closed_by")
        force_closed = closer is not None
        # Ca đóng cưỡng bức luôn thành ca lệch: người đóng nhận tiền thì vẫn còn Quản lý khác xử lý
        if force_closed and closer != scope.user_id:
            managers = self.repo.active_company_manager_ids(shift["company_id"]) - {shift["user_id"]}
            if closer in managers and not managers - {closer, scope.user_id}:
                raise ProblemException(
                    status=409,
                    code="NO_RESOLVER_LEFT",
                    title="Không còn ai xử lý lệch",
                    detail="Đơn vị chỉ có 2 Quản lý: thu ngân hoặc người đã đóng ca phải nhận tiền, để bạn xử lý lệch.",
                )
        # Máy còn đứt chuỗi chưa xem xét thì số phải nộp chưa chắc đủ: không tự đối soát
        chain_open = self.repo.has_open_chain_flag(shift["device_id"])
        matched = received == expected and not force_closed and not chain_open
        new_status = "RECONCILED" if matched else "DISCREPANCY"
        now_utc = datetime.now(timezone.utc)
        ok = self.repo.receive_shift_cash(
            shift_id,
            received_cash=received,
            received_by=scope.user_id,
            received_note=(body.note or "").strip() or None,
            new_status=new_status,
            received_at=now_utc,
        )
        if not ok:
            raise ProblemException(
                status=409,
                code="SHIFT_NOT_CLOSED",
                title="Ca chưa sẵn sàng nhận tiền",
                detail="Ca đã được nhận tiền trước đó.",
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_RECEIVE_CASH",
            entity="shifts",
            entity_id=shift_id,
            after={"status": new_status, "received_cash": received, "expected_cash": expected, "difference": received - expected, "chain_flag_open": chain_open},
            reason=(body.note or "").strip() or None,
        )
        updated = self.repo.get_shift_by_id(shift_id)
        assert updated is not None
        updated["ticket_count"] = self.repo.get_cash_ticket_count(shift_id)
        return self._serialize_admin_shift(scope, updated)

    def resolve_shift_discrepancy(
        self, scope: DataScope, shift_id: uuid.UUID, body: ResolveShiftRequest
    ) -> dict[str, Any]:
        reason = body.reason.strip()
        if not reason:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu lý do",
                detail="Bắt buộc ghi lý do xử lý lệch tiền.",
            )
        shift = self.repo.get_shift_by_id(shift_id, for_update=True)
        if not shift:
            raise not_found("Ca làm việc")
        assert_company_access(scope, shift.get("company_id"), "Ca làm việc")
        if shift["status"] != "DISCREPANCY":
            raise ProblemException(
                status=409,
                code="SHIFT_NOT_DISCREPANCY",
                title="Ca không bị lệch",
                detail="Chỉ xử lý các ca ở trạng thái DISCREPANCY.",
            )
        if shift.get("resolved_by") is not None:
            raise ProblemException(
                status=409,
                code="ALREADY_RESOLVED",
                title="Ca đã xử lý",
                detail="Ca lệch này đã được xử lý trước đó.",
            )
        if scope.user_id in (shift["user_id"], shift.get("received_by"), shift.get("force_closed_by")):
            raise ProblemException(
                status=403,
                code="SELF_RESOLVE_FORBIDDEN",
                title="Không được tự xử lý lệch",
                detail="Người nộp tiền, người nhận tiền và người đóng ca cưỡng bức không được tự xử lý lệch.",
            )
        now_utc = datetime.now(timezone.utc)
        ok = self.repo.resolve_shift_discrepancy(
            shift_id,
            resolved_by=scope.user_id,
            resolution=body.resolution,
            reason=reason,
            resolved_at=now_utc,
        )
        if not ok:
            raise ProblemException(
                status=409,
                code="ALREADY_RESOLVED",
                title="Ca đã xử lý",
                detail="Ca lệch này đã được xử lý trước đó.",
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_RESOLVE_DISCREPANCY",
            entity="shifts",
            entity_id=shift_id,
            after={"resolution": body.resolution},
            reason=reason,
        )
        updated = self.repo.get_shift_by_id(shift_id)
        assert updated is not None
        updated["ticket_count"] = self.repo.get_cash_ticket_count(shift_id)
        return self._serialize_admin_shift(scope, updated)

    # ---------- BE05: Cards, Blacklist, Debt & Review Flags ----------
    def list_blocked_items(self, *, q: str | None, cursor: str | None, limit: int) -> dict[str, Any]:
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_blocked_items(q=(q or "").strip() or None, limit=safe_limit + 1, offset=offset)
        items = []
        for r in rows[:safe_limit]:
            if r["target_type"] == "CARD":
                uid = str(r.get("card_uid") or "")
                label = f"Thẻ {uid[-4:]}" if uid else "Thẻ"
                state = "UNDER_REVIEW" if r.get("under_review") else ("LOCKED" if r.get("card_status") == "LOCKED" else "BLOCKED")
            else:
                label = mask_phone(r.get("phone")) or str(r["target_id"])[:8]
                state = "UNDER_REVIEW" if r.get("under_review") else "BLOCKED"
            items.append(
                {
                    "id": str(r["id"]),
                    "target_type": r["target_type"],
                    "target_id": str(r["target_id"]),
                    "label": label,
                    "reason": r["reason"],
                    "debt": int(r.get("debt") or 0),
                    "blocked_at": r["blocked_at"].isoformat(),
                    "state": state,
                }
            )
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def unblock_user(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        clean = reason.strip()
        if len(clean) < 5:
            raise ProblemException(
                status=422,
                code="REASON_REQUIRED",
                title="Thiếu lý do mở khóa",
                detail="Vui lòng nhập lý do rõ ràng (ít nhất 5 ký tự).",
            )
        # Lấy khóa cấp số trước khi khóa dòng ví, cùng thứ tự với mở khóa thẻ
        version = next_blacklist_version(self.db)
        debt = self.db.execute(
            text("SELECT debt_balance FROM wallets WHERE user_id = :uid FOR UPDATE"), {"uid": user_id}
        ).scalar_one_or_none()
        if int(debt or 0) > 0:
            raise ProblemException(
                status=409,
                code="USER_HAS_DEBT",
                title="Tài khoản còn nợ",
                detail="Tài khoản vẫn còn nợ chưa thanh toán, khách cần nạp tiền để tự động gỡ chặn.",
            )
        # Không xóa dòng: POS đồng bộ phần thay đổi cần dòng đã gỡ kèm số phiên bản mới
        removed = self.db.execute(
            text(
                """
                UPDATE blacklist SET removed_at = now(), version = :ver
                WHERE target_type = 'USER' AND target_id = :uid AND removed_at IS NULL
                RETURNING reason
                """
            ),
            {"uid": user_id, "ver": version},
        ).scalars().all()
        if not removed:
            raise ProblemException(
                status=404,
                code="NOT_FOUND",
                title="Không tìm thấy mục chặn",
                detail="Tài khoản không nằm trong danh sách đang chặn.",
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="UNBLOCK_USER",
            entity="users",
            entity_id=user_id,
            reason=clean,
            before={"blocked_reasons": list(removed)},
            after={"blocked": False},
        )
        return {"user_id": str(user_id), "unblocked": True, "removed_count": len(removed)}

    def list_debt_accounts(self, *, q: str | None, cursor: str | None, limit: int) -> dict[str, Any]:
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows, total_accounts, total_debt = self.repo.list_debt_accounts(
            q=(q or "").strip() or None, limit=safe_limit + 1, offset=offset
        )
        items = [
            {
                "user_id": str(r["user_id"]),
                "phone_masked": mask_phone(r.get("phone")),
                "debt": int(r["debt"]),
                "scan_count": int(r.get("scan_count") or 0),
                "routes": r.get("routes") or [],
                "since": r["since"].isoformat(),
            }
            for r in rows[:safe_limit]
        ]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
            "total_accounts": total_accounts,
            "total_debt": total_debt,
        }

    def list_admin_cards(
        self, *, q: str | None, status: str | None, cursor: str | None, limit: int
    ) -> dict[str, Any]:
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_admin_cards(
            q=(q or "").strip() or None, status=status or None, limit=safe_limit + 1, offset=offset
        )
        items = [
            {
                "id": str(r["id"]),
                "uid_suffix": str(r["uid"])[-4:],
                "owner_phone_masked": mask_phone(r.get("owner_phone")),
                "manager_phone_masked": mask_phone(r.get("manager_phone")) if r.get("manager_phone") else None,
                "card_type": r["card_type"],
                "status": r["status"],
                "under_review": bool(r.get("under_review")),
                "issued_at": r["issued_at"].isoformat() if r.get("issued_at") else None,
            }
            for r in rows[:safe_limit]
        ]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def get_admin_card_detail(self, card_id: uuid.UUID) -> dict[str, Any]:
        r = self.repo.get_admin_card_detail(card_id)
        if not r:
            raise not_found("Thẻ")
        scans: list[dict[str, Any]] = r.get("suspicious_scans") or []
        return {
            "id": str(r["id"]),
            "uid_suffix": str(r["uid"])[-4:],
            "owner_phone_masked": mask_phone(r.get("owner_phone")),
            "manager_phone_masked": mask_phone(r.get("manager_phone")) if r.get("manager_phone") else None,
            "card_type": r["card_type"],
            "status": r["status"],
            "under_review": bool(r.get("under_review")),
            "issued_at": r["issued_at"].isoformat() if r.get("issued_at") else None,
            "locked_at": r["locked_at"].isoformat() if r.get("locked_at") else None,
            "lock_reason": r.get("lock_reason"),
            "balance": int(r.get("balance") or 0),
            "suspicious_scans": [
                self._scan_evidence(s, _gap_note(prev, s))
                for prev, s in zip([None, *scans[:-1]], scans)
            ],
        }

    def set_admin_card_status(
        self, scope: DataScope, card_id: uuid.UUID, *, status: str, reason: str
    ) -> dict[str, Any]:
        clean_reason = reason.strip()
        if not clean_reason:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu lý do",
                detail="Bắt buộc ghi lý do khi khóa hoặc mở khóa thẻ.",
            )
        card = self.repo.lock_card_row(card_id)
        if not card:
            raise not_found("Thẻ")
        if scope.user_id in (card["owner_user_id"], card["managed_by_user_id"]):
            raise ProblemException(
                status=403,
                code="SELF_ACTION_FORBIDDEN",
                title="Không thao tác trên thẻ của mình",
                detail="Bạn là chủ hoặc người quản lý hộ thẻ này nên không được khóa, mở khóa.",
            )
        if card["status"] == "RETURNED" or card["retired"]:
            raise ProblemException(
                status=409,
                code="CARD_RETIRED",
                title="Thẻ không còn dùng",
                detail="Thẻ đã trả hoặc đã đổi sang thẻ khác nên không khóa, mở khóa được.",
            )
        if status == "LOCKED":
            self.repo.admin_lock_card(card_id, reason="SUSPECTED_CLONE")
            action = "CARD_LOCK"
        else:
            self.repo.admin_unlock_card(card_id)
            action = "CARD_UNLOCK"
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action=action,
            entity="physical_cards",
            entity_id=card_id,
            after={"status": status},
            reason=clean_reason,
        )
        return {"id": str(card_id), "status": status}

    @staticmethod
    def _format_flag_summary(r: dict[str, Any]) -> dict[str, Any]:
        ev = r.get("evidence") or {}
        if r["target_type"] == "CARD":
            uid = str(r.get("card_uid") or "")
            target_label = f"Thẻ {uid[-4:]}" if uid else "Thẻ"
        elif r["target_type"] == "USER":
            target_label = mask_phone(r.get("user_phone")) or "Khách"
        elif r["target_type"] == "CHILD_PASS":
            target_label = "Mã trẻ em"
        elif r["target_type"] == "DEVICE":
            target_label = r.get("device_name") or "Thiết bị POS"
        else:
            target_label = r.get("shift_slip") or "Ca làm việc"
        missing = ev.get("missing_seqs") if isinstance(ev, dict) else None
        scan_count = len(missing) if isinstance(missing, list) else (
            (2 if isinstance(ev, dict) and ev.get("other_scan_id") else 1) if r.get("scan_log_id") else 0
        )
        return {
            "id": str(r["id"]),
            "kind": r["kind"],
            "target_type": r["target_type"],
            "target_label": target_label,
            "scan_count": scan_count,
            "occurred_at": r["created_at"].isoformat(),
            "status": r["status"],
            "conclusion": r.get("conclusion"),
        }

    def list_review_flags(self, *, status: str | None, cursor: str | None, limit: int) -> dict[str, Any]:
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_review_flags(status=status or None, limit=safe_limit + 1, offset=offset)
        items = [self._format_flag_summary(r) for r in rows[:safe_limit]]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def get_review_flag_detail(self, flag_id: uuid.UUID) -> dict[str, Any]:
        r = self.repo.get_review_flag_by_id(flag_id)
        if not r:
            raise not_found("Lượt nghi vấn")
        ev = r["evidence"] if isinstance(r.get("evidence"), dict) else {}
        missing = ev.get("missing_seqs")
        shift = self.repo.get_flag_shift(uuid.UUID(ev["shift_id"])) if ev.get("shift_id") else None
        scans: list[dict[str, Any]] = []
        if isinstance(missing, list):
            seqs = sorted(int(x) for x in missing)
            rows = self.repo.list_scan_evidence(device_id=r["target_id"], around=(seqs[0], seqs[-1])) if seqs else []
            scans = [self._scan_evidence(s) for s in rows] + [
                {
                    "scan_id": None,
                    "device_seq": seq,
                    "scanned_at": None,
                    "method": None,
                    "route": None,
                    "vehicle_plate": None,
                    "direction": None,
                    "stop_name": None,
                    "note": "Máy chủ chưa nhận được",
                    "missing": True,
                }
                for seq in seqs
            ]
            scans.sort(key=lambda s: s["device_seq"] or 0)
        elif r.get("scan_log_id"):
            ids = [r["scan_log_id"], *([uuid.UUID(ev["other_scan_id"])] if ev.get("other_scan_id") else [])]
            rows = self.repo.list_scan_evidence(scan_ids=ids)
            scans = [self._scan_evidence(s, _gap_note(prev, s)) for prev, s in zip([None, *rows[:-1]], rows)]
        ticket = self.repo.get_latest_flag_support_ticket(flag_id)
        return {
            **self._format_flag_summary(r),
            "target_id": str(r["target_id"]),
            "card_status": r.get("card_status") if r["target_type"] == "CARD" else None,
            "company": {"id": str(r["company_id"]), "name": r["company_name"]} if r.get("company_id") else None,
            "user_name": shift["user_name"] if shift else r.get("user_name"),
            "missing_count": len(missing) if isinstance(missing, list) else None,
            # Tổng lượt gồm cả vé lẻ: chỉ hiện sau khi đã nhận tiền ca
            "shift_scan_count": (
                int(shift["scan_count"]) if shift and shift["status"] in ("RECONCILED", "DISCREPANCY") else None
            ),
            "scans": scans,
            "evidence": self._ratio_evidence(r["target_id"], ev) if ev.get("reason") == "HIGH_RATIO" else None,
            "support_ticket": (
                {
                    "id": str(ticket["id"]),
                    "status": ticket["status"],
                    "resolution": ticket["resolution"],
                    "handled_by_name": ticket["handled_by_name"],
                    "created_at": ticket["created_at"].isoformat(),
                    "resolved_at": ticket["resolved_at"].isoformat() if ticket.get("resolved_at") else None,
                }
                if ticket
                else None
            ),
            "company_seen_at": r["company_seen_at"].isoformat() if r.get("company_seen_at") else None,
            "company_seen_by_name": r.get("company_seen_by_name"),
        }

    def _ratio_evidence(self, shift_id: uuid.UUID, ev: dict[str, Any]) -> dict[str, Any]:
        """Số lượt của ca lộ số vé lẻ, nên chỉ trả sau khi đã nhận tiền ca; trước đó chỉ có tỷ lệ."""
        shift = self.repo.get_flag_shift(shift_id)
        settled = shift is not None and shift["status"] in ("RECONCILED", "DISCREPANCY")
        counts = {k: ev.get(k) if settled else None for k in ("total_scans", "manual_scans", "cccd_scans")}
        return {"reason": "HIGH_RATIO", "percent": ev.get("percent"), "min_scans": ev.get("min_scans"),
                "max_percent": ev.get("max_percent"), **counts}

    @staticmethod
    def _scan_evidence(s: dict[str, Any], note: str | None = None) -> dict[str, Any]:
        return {
            "scan_id": str(s["scan_id"]),
            "device_seq": int(s["device_seq"]) if s.get("device_seq") is not None else None,
            "scanned_at": s["scanned_at"].isoformat(),
            "method": s["method"],
            "route": _route_ref(s) if s.get("route_id") else None,
            "vehicle_plate": s.get("vehicle_plate"),
            "direction": s.get("direction"),
            "stop_name": s.get("stop_name"),
            "note": note,
            "missing": False,
        }

    def _assert_not_self_flag(self, scope: DataScope, r: dict[str, Any]) -> None:
        """Không kết luận lượt của chính mình: thẻ là chủ/quản lý hộ, tài khoản mình, mã trẻ em của con, ca mình chạy."""
        tt = r["target_type"]
        tid = r["target_id"]
        is_self = False
        if tt == "USER" and tid == scope.user_id:
            is_self = True
        elif tt == "CARD" and scope.user_id in (r.get("card_owner_id"), r.get("card_managed_by_id")):
            is_self = True
        elif tt == "CHILD_PASS" and r.get("child_guardian_id") == scope.user_id:
            is_self = True
        elif tt == "SHIFT" and r.get("shift_user_id") == scope.user_id:
            is_self = True
        elif tt == "DEVICE":
            ev = r["evidence"] if isinstance(r.get("evidence"), dict) else {}
            if ev.get("shift_id"):
                sh_uid = self.db.execute(
                    text("SELECT user_id FROM shifts WHERE id = :sid"),
                    {"sid": uuid.UUID(str(ev["shift_id"]))},
                ).scalar_one_or_none()
                if sh_uid == scope.user_id:
                    is_self = True
        if not is_self and r.get("scan_log_id"):
            scan_owner = self.db.execute(
                text(
                    """
                    SELECT sl.user_id, sh.user_id AS shift_user_id,
                           pc.owner_user_id, pc.managed_by_user_id, cp.guardian_user_id
                    FROM scan_logs sl
                    LEFT JOIN trips t ON t.id = sl.trip_id
                    LEFT JOIN shifts sh ON sh.id = t.shift_id
                    LEFT JOIN physical_cards pc ON pc.id = sl.card_id
                    LEFT JOIN child_passes cp ON cp.id = sl.child_pass_id
                    WHERE sl.id = :sid
                    """
                ),
                {"sid": r["scan_log_id"]},
            ).mappings().first()
            if scan_owner and scope.user_id in (
                scan_owner["user_id"],
                scan_owner["shift_user_id"],
                scan_owner["owner_user_id"],
                scan_owner["managed_by_user_id"],
                scan_owner["guardian_user_id"],
            ):
                is_self = True
        if is_self:
            raise ProblemException(
                status=403,
                code="SELF_ACTION_FORBIDDEN",
                title="Không tự kết luận lượt của mình",
                detail="Bạn không thể xử lý lượt nghi vấn liên quan tới thẻ, tài khoản, mã trẻ em hoặc ca làm của chính mình.",
            )

    def resolve_review_flag(
        self, scope: DataScope, flag_id: uuid.UUID, body: ResolveReviewFlagRequest
    ) -> dict[str, Any]:
        conclusion = body.conclusion.strip()
        if not conclusion:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu kết luận",
                detail="Bắt buộc ghi kết luận khi xử lý lượt nghi vấn.",
            )
        locked = self.repo.lock_review_flag_row(flag_id)
        if not locked:
            raise not_found("Lượt nghi vấn")
        r = self.repo.get_review_flag_by_id(flag_id)
        assert r is not None
        self._assert_not_self_flag(scope, r)
        if locked["status"] != "OPEN":
            raise ProblemException(
                status=409,
                code="ALREADY_RESOLVED",
                title="Đã xử lý",
                detail="Lượt nghi vấn này đã được xử lý trước đó.",
            )

        tt = r["target_type"]
        tid = r["target_id"]
        notify_msg = (body.notify_message or "").strip()
        after_meta: dict[str, Any] = {"status": body.status}

        # Kiểm tra đầu vào của việc tiếp theo trước khi ghi (mọi thứ trong cùng một giao dịch)
        if body.status == "CONFIRMED":
            if tt == "CARD":
                if body.card_action not in ("HOLD_AND_NOTIFY", "LOCK_AND_NOTIFY", "UNLOCK"):
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Thiếu hướng xử lý thẻ",
                        detail="Chọn giữ khóa và báo khách, khóa thẻ, hoặc mở khóa thẻ.",
                    )
                if body.card_action in ("HOLD_AND_NOTIFY", "LOCK_AND_NOTIFY") and not notify_msg:
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Thiếu nội dung gửi khách",
                        detail="Bắt buộc nhập nội dung thông báo gửi khách hàng.",
                    )
            elif tt in ("USER", "CHILD_PASS"):
                if not notify_msg:
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Thiếu nội dung gửi khách",
                        detail="Bắt buộc nhập nội dung thông báo gửi khách hoặc phụ huynh.",
                    )

        ok = self.repo.resolve_review_flag(
            flag_id, status=body.status, conclusion=conclusion, reviewed_by=scope.user_id
        )
        if not ok:
            raise ProblemException(
                status=409,
                code="ALREADY_RESOLVED",
                title="Đã xử lý",
                detail="Lượt nghi vấn này đã được xử lý trước đó.",
            )

        # Việc tiếp theo trong cùng giao dịch (KHÔNG sửa scan_logs)
        if body.status == "CONFIRMED":
            if tt == "DEVICE":
                comp_id = r.get("device_company_id")
                if not comp_id:
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Thiết bị chưa thuộc đơn vị",
                        detail="Không xác định được đơn vị vận tải của máy để chuyển IT kiểm tra.",
                    )
                ev = r["evidence"] if isinstance(r.get("evidence"), dict) else {}
                missing = ev.get("missing_seqs")
                dev_name = r.get("device_name") or "POS"
                if isinstance(missing, list) and len(missing) > 0:
                    desc = f"Kiểm tra máy {dev_name}, thiếu {len(missing)} lượt"
                else:
                    desc = f"Kiểm tra máy {dev_name} theo kết luận nghi vấn"
                ticket_id = uuid.uuid4()
                self.db.execute(
                    text(
                        """
                        INSERT INTO support_tickets
                            (id, user_id, company_id, device_id, review_flag_id, kind, description, during_shift, status)
                        VALUES
                            (:id, :uid, :cid, :did, :fid, 'DEVICE', :desc, FALSE, 'OPEN')
                        """
                    ),
                    {
                        "id": ticket_id,
                        "uid": scope.user_id,
                        "cid": comp_id,
                        "did": tid,
                        "fid": flag_id,
                        "desc": desc,
                    },
                )
                write_audit_log(
                    self.db,
                    actor_id=scope.user_id,
                    action="SUPPORT_TICKET_CREATE",
                    entity="SUPPORT_TICKET",
                    entity_id=ticket_id,
                    after={"kind": "DEVICE", "device_id": str(tid), "review_flag_id": str(flag_id)},
                    reference=str(flag_id),
                )
                after_meta["support_ticket_id"] = str(ticket_id)
            elif tt == "CARD":
                card = self.repo.lock_card_row(tid)
                if not card:
                    raise not_found("Thẻ")
                if card["status"] == "RETURNED" or card["retired"]:
                    raise ProblemException(
                        status=409,
                        code="CARD_RETIRED",
                        title="Thẻ không còn dùng",
                        detail="Thẻ đã trả hoặc đã đổi sang thẻ khác nên không khóa, mở khóa được.",
                    )
                after_meta["card_action"] = body.card_action
                if body.card_action == "UNLOCK":
                    if self.repo.card_locked_by_customer(tid):
                        raise ProblemException(
                            status=409,
                            code="CARD_LOCKED_BY_CUSTOMER",
                            title="Khách đã báo khóa thẻ này",
                            detail="Khách báo mất hoặc tự khóa thẻ nên không mở khóa từ lượt nghi vấn được. Chọn giữ khóa và báo khách.",
                        )
                    self.repo.admin_unlock_card(tid)
                    write_audit_log(
                        self.db,
                        actor_id=scope.user_id,
                        action="CARD_UNLOCK",
                        entity="physical_cards",
                        entity_id=tid,
                        after={"status": "ACTIVE"},
                        reason=conclusion,
                        reference=str(flag_id),
                    )
                    if notify_msg and card["owner_user_id"]:
                        self.repo.create_notification(
                            user_id=card["owner_user_id"],
                            kind="CARD_UNLOCKED",
                            title="Thẻ của bạn đã được mở khóa",
                            body=notify_msg,
                            data={"flag_id": str(flag_id), "card_id": str(tid)},
                        )
                else:
                    if card["status"] == "ACTIVE":
                        self.repo.admin_lock_card(tid, reason="SUSPECTED_CLONE")
                        write_audit_log(
                            self.db,
                            actor_id=scope.user_id,
                            action="CARD_LOCK",
                            entity="physical_cards",
                            entity_id=tid,
                            after={"status": "LOCKED"},
                            reason=conclusion,
                            reference=str(flag_id),
                        )
                    recipients = [u for u in (card["owner_user_id"], card["managed_by_user_id"]) if u is not None]
                    for uid in dict.fromkeys(recipients):
                        self.repo.create_notification(
                            user_id=uid,
                            kind="CARD_HOLD",
                            title="Thẻ đang được tạm khóa để kiểm tra",
                            body=notify_msg,
                            data={"flag_id": str(flag_id), "card_id": str(tid)},
                        )
            elif tt == "USER":
                self.repo.create_notification(
                    user_id=tid,
                    kind="REVIEW_VIOLATION",
                    title="Thông báo về lượt đi bất thường",
                    body=notify_msg,
                    data={"flag_id": str(flag_id), "target_type": "USER"},
                )
            elif tt == "CHILD_PASS":
                guardian = r.get("child_guardian_id")
                if guardian:
                    self.repo.create_notification(
                        user_id=guardian,
                        kind="REVIEW_VIOLATION",
                        title="Thông báo về mã trẻ em",
                        body=notify_msg,
                        data={"flag_id": str(flag_id), "target_type": "CHILD_PASS", "child_pass_id": str(tid)},
                    )
            elif tt == "SHIFT":
                comp_id = r.get("shift_company_id")
                if comp_id:
                    for mid in self.repo.list_company_manager_ids(comp_id):
                        self.repo.create_notification(
                            user_id=mid,
                            kind="SHIFT_VIOLATION",
                            title="Ca làm việc bị kết luận vi phạm",
                            body=conclusion,
                            data={"flag_id": str(flag_id), "shift_id": str(tid)},
                        )
        elif body.status == "DISMISSED" and tt == "DEVICE":
            self.repo.maybe_clear_device_suspicious(tid)

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="REVIEW_FLAG_RESOLVE",
            entity="review_flags",
            entity_id=flag_id,
            after=after_meta,
            reason=conclusion,
        )
        updated = self.repo.get_review_flag_by_id(flag_id)
        assert updated is not None
        return self._format_flag_summary(updated)

    def hold_and_notify_review_flag(
        self, scope: DataScope, flag_id: uuid.UUID, body: HoldAndNotifyRequest
    ) -> dict[str, Any]:
        """Giữ khóa thẻ nghi vấn và gửi thông báo cho khách trong một giao dịch, có kiểm tự xử lý và nhật ký."""
        note = body.note.strip()
        if not note:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thiếu nội dung",
                detail="Cần nhập ghi chú gửi khách.",
            )
        locked = self.repo.lock_review_flag_row(flag_id)
        if not locked:
            raise not_found("Lượt nghi vấn")
        r = self.repo.get_review_flag_by_id(flag_id)
        assert r is not None
        self._assert_not_self_flag(scope, r)
        if locked["status"] != "OPEN":
            raise ProblemException(
                status=409,
                code="ALREADY_RESOLVED",
                title="Đã xử lý",
                detail="Lượt nghi vấn này đã được kết luận.",
            )
        if r["target_type"] in ("DEVICE", "SHIFT"):
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Không dùng cho máy hoặc ca",
                detail="Lượt nghi vấn của máy, ca phải kết luận ở màn chi tiết để báo đúng đơn vị.",
            )
        ok = self.repo.resolve_review_flag(
            flag_id, status="CONFIRMED", conclusion=note, reviewed_by=scope.user_id
        )
        if not ok:
            raise ProblemException(
                status=409,
                code="ALREADY_RESOLVED",
                title="Đã xử lý",
                detail="Lượt nghi vấn này đã được kết luận.",
            )
        recipients: list[uuid.UUID] = []
        if r["target_type"] == "CARD":
            card = self.repo.lock_card_row(r["target_id"])
            if card:
                if card["status"] == "RETURNED" or card["retired"]:
                    raise ProblemException(
                        status=409,
                        code="CARD_RETIRED",
                        title="Thẻ không còn dùng",
                        detail="Thẻ đã trả hoặc đã đổi sang thẻ khác nên không khóa được.",
                    )
                if card["status"] == "ACTIVE":
                    self.repo.admin_lock_card(r["target_id"], reason="SUSPECTED_CLONE")
                    write_audit_log(
                        self.db,
                        actor_id=scope.user_id,
                        action="CARD_LOCK",
                        entity="physical_cards",
                        entity_id=r["target_id"],
                        after={"status": "LOCKED"},
                        reason=note,
                        reference=str(flag_id),
                    )
                recipients = [u for u in (card["owner_user_id"], card["managed_by_user_id"]) if u is not None]
        elif r["target_type"] == "USER":
            recipients = [r["target_id"]]
        elif r["target_type"] == "CHILD_PASS" and r.get("child_guardian_id"):
            recipients = [r["child_guardian_id"]]
        for uid in dict.fromkeys(recipients):
            self.repo.create_notification(
                user_id=uid,
                kind="CARD_HOLD",
                title="Thẻ đang được tạm khóa để kiểm tra",
                body=note,
                data={"flag_id": str(flag_id)},
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="REVIEW_FLAG_HOLD_AND_NOTIFY",
            entity="review_flags",
            entity_id=flag_id,
            after={"status": "CONFIRMED", "card_action": "HOLD_AND_NOTIFY"},
            reason=note,
        )
        return {"ok": True, "status": "CONFIRMED"}

    def mark_review_flag_company_seen(self, scope: DataScope, flag_id: uuid.UUID) -> dict[str, Any]:
        """Quản lý đơn vị xác nhận đã xem ca bị kết luận vi phạm."""
        locked = self.repo.lock_review_flag_row(flag_id)
        if not locked:
            raise not_found("Lượt nghi vấn")
        if locked["target_type"] != "SHIFT" or locked["status"] != "CONFIRMED":
            raise not_found("Lượt nghi vấn")
        shift_company = self.db.execute(
            text("SELECT company_id FROM shifts WHERE id = :sid"),
            {"sid": locked["target_id"]},
        ).scalar_one_or_none()
        if not shift_company or (scope.company_id is not None and shift_company != scope.company_id):
            raise not_found("Lượt nghi vấn")
        self.repo.mark_review_flag_company_seen(flag_id, scope.user_id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="REVIEW_FLAG_COMPANY_SEEN",
            entity="review_flags",
            entity_id=flag_id,
            after={"company_seen_by": str(scope.user_id)},
            reference=str(locked["target_id"]),
        )
        return {"ok": True, "flag_id": str(flag_id)}
