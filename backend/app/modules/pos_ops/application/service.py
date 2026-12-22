from __future__ import annotations

import base64
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.crypto import decrypt_secret_key
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.pos_ops.domain.hmac_chain import parse_dev_qr, verify_event_hmac
from app.modules.pos_ops.domain.models import (
    POS_EVENT_ADAPTER,
    SEQ_ADAPTER,
    CloseShiftRequest,
    ForceCloseShiftRequest,
    OpenShiftRequest,
    SignedEventInput,
)
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository
from app.modules.scheduling.application.service import SchedulingService, serialize_pos_assignment


class _Reject(Exception):
    """Từ chối riêng một sự kiện POS (ack REJECTED)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(str(offset).encode("ascii")).decode("ascii")


def _decode_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        return max(0, int(base64.urlsafe_b64decode(cursor.encode("ascii")).decode("ascii")))
    except Exception:
        return 0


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
        self.repo.touch_device(scope.device_id)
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
        closed_at = datetime.now(timezone.utc)
        self.repo.close_open_trips_in_shift(shift_id, closed_at)
        cash_collected, counts = self.repo.get_shift_scan_summary(shift_id)
        trip_count = self.repo.count_shift_trips(shift_id)
        self.repo.close_shift(shift_id, closed_at=closed_at, cash_collected=cash_collected)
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

    # ---------- POS Events Sync & Online Scan ----------
    def sync_pos_events(self, scope: DataScope, events: list[SignedEventInput]) -> dict[str, Any]:
        if scope.device_id is None:
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Thiếu thiết bị POS",
                detail="Phiên POS phải gắn với thiết bị đã duyệt.",
            )
        device = self.repo.get_device_for_sync(scope.device_id)
        if not device or device["status"] != "ACTIVE":
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Thiết bị đã bị thu hồi",
                detail="Thiết bị không còn hoạt động.",
            )
        hmac_key_b64 = decrypt_secret_key(bytes(device["hmac_key_enc"])) if device.get("hmac_key_enc") else ""
        acks: list[dict[str, Any]] = []
        for env in events:
            ack = self._process_one_event(scope, device, hmac_key_b64, env)
            acks.append(ack)
        return {"acks": acks}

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

        # Gửi lại đúng sự kiện cuối (bị từ chối mà không lưu được) thì không tính đứt chuỗi
        last_seq = device.get("last_seq")
        last_hmac = bytes(device["last_hmac"]) if device.get("last_hmac") else None
        if seq is not None and last_seq is not None and hmac_bytes != last_hmac:
            if seq != int(last_seq) + 1 or prev_hmac_bytes != last_hmac:
                self._flag_chain(device, {"event_id": str(event_id), "expected_seq": int(last_seq) + 1, "got_seq": seq})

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
        if shift and (shift["user_id"] != scope.user_id or shift["device_id"] != device["id"]):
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
                if shift["status"] != "OPEN":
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
        if shift and seq is not None and kind in ("SCAN", "TRIP_START", "TRIP_END") and reject_code != "EVENT_ID_CONFLICT":
            self.repo.insert_pos_event(
                event_id=event_id,
                device_id=device["id"],
                shift_id=shift["id"],
                trip_id=ev.trip_id if ev is not None else None,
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
        if ev.kind == "SCAN" and ev.method in ("COMPANION", "CHILD_QR"):
            raise _Reject("METHOD_NOT_SUPPORTED")  # làm ở BE13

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
        allow_debt = mode in ("OFFLINE", "PENDING")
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

        if method == "QR":
            if self.settings.app_env.strip().lower() != "dev":
                return self._scan_response(event_id=event_id, result="RED", code="QR_INVALID", method=method)
            parsed = parse_dev_qr(ev.qr)
            if not parsed:
                return self._scan_response(event_id=event_id, result="RED", code="QR_INVALID", method=method)
            now_sec = int(datetime.now(timezone.utc).timestamp())
            if abs(now_sec - parsed.issued_at_sec) > self.settings.qr_max_skew_seconds:
                return self._scan_response(event_id=event_id, result="RED", code="QR_EXPIRED", method=method)
            user_id = parsed.user_id
            qr_nonce = parsed.nonce
            if "\x00" in qr_nonce:
                return self._scan_response(event_id=event_id, result="RED", code="QR_INVALID", method=method)
            qr_issued_at = datetime.fromtimestamp(parsed.issued_at_sec, tz=timezone.utc)
        elif method == "NFC":
            raw_card_uid = ev.card_uid.strip()
            card = self.fare_svc.lookup_card_for_scan(raw_card_uid)
            if not card:
                return self._scan_response(event_id=event_id, result="RED", code="UNKNOWN_CARD", method=method)
            card_id = card["id"]
            user_id = card["owner_user_id"]
            card_bl = self.fare_svc.check_card_blacklist(card_id)
            if card["status"] != "ACTIVE" or card_bl is not None:
                code = "IN_DEBT" if card_bl == "DEBT" else "BLOCKED"
                return self._scan_response(event_id=event_id, result="RED", code=code, method=method)
        elif method == "CCCD":
            cccd_hash = ev.cccd_hash
            birth_year = ev.birth_year
        elif method == "CASH":
            receipt_no = ev.receipt_no
        elif method == "MANUAL_FREE":
            manual_reason = ev.manual_reason

        if user_id is not None:
            profile = self.repo.get_user_profile_for_home(user_id)
            if not profile:
                return self._scan_response(event_id=event_id, result="RED", code="QR_INVALID", method=method)
            if profile["status"] != "ACTIVE":
                return self._scan_response(event_id=event_id, result="RED", code="BLOCKED", method=method)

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

        # Tính giá theo thời điểm lượt đi
        fare_result, exit_methods = self.fare_svc.calculate_trip_fare(
            route_id=route_id,
            occurred_at=occurred_at,
            method=method,
            manual_reason=manual_reason,
            birth_year=birth_year,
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
            self.fare_svc.debit_for_scan_in_tx(
                user_id=user_id,  # type: ignore[arg-type]
                amount=fare_result.fare_charged,
                scan_log_id=event_id,
                shift_id=shift["id"],
                allow_debt=allow_debt,
                idempotency_key=f"scan:{event_id}",
            )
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

    # ---------- Passenger Home, Wallet Ledger & Trip History ----------
    def get_passenger_home(self, scope: DataScope) -> dict[str, Any]:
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
            "daily_cap": None,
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
