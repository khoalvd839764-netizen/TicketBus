from __future__ import annotations

import base64
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.crypto import (
    decrypt_secret_key,
    derive_pairing_code,
    encrypt_secret_key,
    generate_hmac_key_b64,
    get_cccd_hash_key_b64,
    hash_public_key,
    parse_public_key_bytes,
    sign_device_certificate,
    verify_ecdsa_p256_signature,
)
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope, verify_password
from app.modules.identity.application.admin_extra_service import (
    _decode_offset_cursor,
    _encode_offset_cursor,
)
from app.modules.identity.application.service import IdentityService
from app.modules.identity.infrastructure.device_repository import DeviceRepository
from app.modules.identity.infrastructure.repository import IdentityRepository


def _device_proof_invalid(detail: str = "Chữ ký, nonce hoặc khóa công khai không hợp lệ.") -> ProblemException:
    return ProblemException(
        status=400,
        code="DEVICE_PROOF_INVALID",
        title="Chứng minh thiết bị thất bại",
        detail=detail,
    )


POS_KINDS = ["POS", "EXIT_READER", "COUNTER"]
CLOCK_SKEW_WARN_MS = 5 * 60 * 1000
_RECORDED_FAILURE_CODES = frozenset({
    "ACCOUNT_NOT_ACTIVE",
    "CLIENT_ROLE_MISMATCH",
    "COMPANY_MISMATCH",
    "COMPANY_SUSPENDED",
    "COMPANY_NOT_ACTIVE",
    "DEVICE_REJECTED",
    "DEVICE_REVOKED",
    "DEVICE_SUSPENDED",
    "DEVICE_KIND_MISMATCH",
    "NO_SHIFT_TODAY",
    "IT_REQUIRED",
})


def _is_expired(dev: dict[str, Any]) -> bool:
    exp = dev.get("enrollment_expires_at")
    return dev["status"] == "PENDING" and exp is not None and exp <= datetime.now(timezone.utc)


def _serialize_admin_device(
    row: dict[str, Any],
    repo: DeviceRepository,
    *,
    server_blacklist_version: int | None = None,
) -> dict[str, Any]:
    req_shift = None
    if row["status"] == "PENDING" and row.get("enrolled_by_user_id"):
        role = "CASHIER" if row["kind"] == "COUNTER" else "CREW"
        shift = repo.get_today_shift_for_user(row["enrolled_by_user_id"], role=role)
        if shift:
            req_shift = {
                "start_at": shift["start_at"].isoformat(),
                "route_ref": shift["route_ref"],
                "counter_location": shift["counter_location"],
            }
    raw_offset = row.get("effective_clock_offset_ms")
    if raw_offset is None:
        raw_offset = row.get("clock_offset_ms")
    clock_offset_ms = int(raw_offset) if raw_offset is not None else None
    attached_to = (
        row.get("vehicle_plate")
        if row["kind"] == "EXIT_READER" and row.get("vehicle_plate")
        else row.get("attached_to")
    )
    bl_ver = int(row["blacklist_version"]) if row.get("blacklist_version") is not None else None
    return {
        "id": str(row["id"]),
        "kind": row["kind"],
        "name": row["name"],
        "status": row["status"],
        "pairing_code": row.get("pairing_code") if row["status"] == "PENDING" else None,
        "attached_to": attached_to,
        "vehicle_plate": row.get("vehicle_plate"),
        "suspicious": bool(row.get("suspicious", False)),
        "enrolled_at": row["enrolled_at"].isoformat(),
        "approved_at": row["approved_at"].isoformat() if row.get("approved_at") else None,
        "approved_by_name": row.get("approved_by_name"),
        "last_used_at": row["last_used_at"].isoformat() if row.get("last_used_at") else None,
        "last_user_name": row.get("last_user_name"),
        "requested_shift": req_shift,
        "approved_in_emergency": bool(row.get("approved_in_emergency", False)),
        "decision_note": row.get("decision_note"),
        "suspended_at": row["suspended_at"].isoformat() if row.get("suspended_at") else None,
        "revoked_at": row["revoked_at"].isoformat() if row.get("revoked_at") else None,
        "last_contact_at": row["last_contact_at"].isoformat() if row.get("last_contact_at") else None,
        "app_version": row.get("app_version"),
        "battery_pct": row.get("battery_pct"),
        "pending_count": row.get("pending_count"),
        "blacklist_version": bl_ver,
        "server_blacklist_version": server_blacklist_version,
        "clock_offset_ms": clock_offset_ms,
        "clock_skew_warning": clock_offset_ms is not None and abs(clock_offset_ms) > CLOCK_SKEW_WARN_MS,
    }


def _build_device_cert(row: dict[str, Any]) -> str:
    return sign_device_certificate(
        kind=row["kind"],
        device_id=row["id"],
        subject_id=row["user_id"] if row["kind"] == "PASSENGER_PHONE" else row["company_id"],
        public_key_der=bytes(row["public_key"]),
        expires_at=int(row["cert_expires_at"].timestamp()),
    )


def _device_change_required() -> ProblemException:
    return ProblemException(
        status=409,
        code="DEVICE_CHANGE_REQUIRED",
        title="Cần xác nhận đổi máy",
        detail="Tài khoản đang hoạt động trên một thiết bị khác. Cần mã OTP đổi thiết bị.",
    )


def _account_not_active(detail: str) -> ProblemException:
    return ProblemException(status=403, code="ACCOUNT_NOT_ACTIVE", title="Tài khoản không hoạt động", detail=detail)


def _client_role_mismatch() -> ProblemException:
    return ProblemException(
        status=403,
        code="CLIENT_ROLE_MISMATCH",
        title="Sai loại ứng dụng",
        detail="Chỉ nhân viên xe (CREW) hoặc IT đơn vị (chuẩn bị máy) dùng được App Soát vé.",
    )


def _company_suspended() -> ProblemException:
    return ProblemException(
        status=403,
        code="COMPANY_SUSPENDED",
        title="Đơn vị đang tạm ngừng",
        detail="Đơn vị vận tải hiện không ở trạng thái hoạt động.",
    )


def _company_mismatch(device_company: str | None, user_company: str | None) -> ProblemException:
    return ProblemException(
        status=403,
        code="COMPANY_MISMATCH",
        title="Khác đơn vị với máy",
        detail="Nhân viên và máy không thuộc cùng đơn vị vận tải.",
        extensions={"device_company_name": device_company or "", "user_company_name": user_company or ""},
    )


def _device_kind_mismatch() -> ProblemException:
    return ProblemException(
        status=409,
        code="DEVICE_KIND_MISMATCH",
        title="Sai loại máy",
        detail="Máy này đang được ghi nhận là loại khác. Thu hồi và cài lại app nếu cần đổi loại máy.",
    )


def _device_rejected(dev: dict[str, Any]) -> ProblemException:
    return ProblemException(
        status=403,
        code="DEVICE_REJECTED",
        title="Máy không được duyệt",
        detail="Máy này không được duyệt, liên hệ IT đơn vị.",
        extensions={"reason": dev.get("decision_note") or ""},
    )


def _device_suspended(dev: dict[str, Any]) -> ProblemException:
    return ProblemException(
        status=403,
        code="DEVICE_SUSPENDED",
        title="Máy đang tạm khóa",
        detail="Máy này đang bị tạm khóa, liên hệ IT đơn vị.",
        extensions={"reason": dev.get("decision_note") or ""},
    )


class DeviceService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = DeviceRepository(db)
        self.identity_repo = IdentityRepository(db)
        self.identity_svc = IdentityService(db)
        self.settings = get_settings()

    # ---------- Challenge & Proof ----------
    def create_challenge(
        self,
        *,
        client: str,
        public_key: str,
        user_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        try:
            pk_der = parse_public_key_bytes(public_key)
        except ValueError as exc:
            raise _device_proof_invalid(str(exc)) from exc
        challenge_id = uuid.uuid4()
        nonce = secrets.token_urlsafe(32)
        ttl = self.settings.device_challenge_ttl_seconds
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl)
        self.repo.create_challenge(
            challenge_id=challenge_id,
            user_id=user_id,
            client=client,
            public_key_hash=hash_public_key(pk_der),
            nonce=nonce,
            expires_at=expires_at,
        )
        return {
            "challenge_id": str(challenge_id),
            "nonce": nonce,
            "expires_in": ttl,
        }

    def _verify_proof(
        self,
        *,
        client: str,
        public_key: str,
        challenge_id: uuid.UUID,
        signature: str,
        user_id: uuid.UUID | None = None,
    ) -> bytes:
        try:
            pk_der = parse_public_key_bytes(public_key)
        except ValueError as exc:
            raise _device_proof_invalid(str(exc)) from exc
        nonce = self.repo.consume_challenge(
            challenge_id=challenge_id,
            client=client,
            public_key_hash=hash_public_key(pk_der),
            user_id=user_id,
        )
        if not nonce:
            raise _device_proof_invalid("Nonce không tồn tại, đã dùng, hết hạn hoặc sai khóa công khai.")
        # Chốt used_at ngay cả khi kiểm chữ ký thất bại, để nonce không thể bị thử lại (replay).
        self.db.commit()
        if not verify_ecdsa_p256_signature(pk_der, nonce, signature):
            raise _device_proof_invalid("Chữ ký ECDSA P-256 không khớp nonce.")
        return pk_der

    # ---------- Passenger device (dynamic-qr.md) ----------
    def request_passenger_device_change_otp(self, scope: DataScope) -> dict[str, Any]:
        user = self.identity_repo.get_user_by_id_raw(scope.user_id)
        if not user:
            raise not_found("Tài khoản")
        return self.identity_svc._create_otp(phone=user.phone, purpose="CHANGE_DEVICE", user_id=user.id)

    def register_passenger_device(
        self,
        scope: DataScope,
        *,
        public_key: str,
        challenge_id: uuid.UUID,
        signature: str,
        device_label: str,
        change_otp_challenge_id: uuid.UUID | None = None,
        change_otp_code: str | None = None,
    ) -> dict[str, Any]:
        user = self.identity_repo.get_user_by_id_raw(scope.user_id)
        if not user:
            raise not_found("Tài khoản")
        pk_der = self._verify_proof(
            client="passenger",
            public_key=public_key,
            challenge_id=challenge_id,
            signature=signature,
            user_id=scope.user_id,
        )

        active = self.repo.get_active_passenger_device(scope.user_id)
        if active:
            if bytes(active["public_key"]) == pk_der:
                return self._passenger_response(active)
            if not change_otp_challenge_id or not change_otp_code:
                raise _device_change_required()
            self.identity_svc._verify_otp(
                challenge_id=change_otp_challenge_id,
                phone=user.phone,
                purpose="CHANGE_DEVICE",
                code=change_otp_code,
            )
            self.repo.revoke_device(device_id=active["id"], reason="Đổi điện thoại mới", actor_id=scope.user_id)
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="DEVICE_REVOKE",
                entity="devices",
                entity_id=active["id"],
                reason="Khách đổi điện thoại (CHANGE_DEVICE)",
            )

        try:
            with self.db.begin_nested():
                dev = self.repo.insert_passenger_device(
                    device_id=uuid.uuid4(),
                    user_id=scope.user_id,
                    name=device_label.strip() or "Điện thoại khách",
                    public_key_der=pk_der,
                    cert_expires_at=self._new_cert_expiry(),
                )
        except IntegrityError as exc:
            # Yêu cầu song song vừa đăng ký trước: cùng khóa thì trả máy đó, khác khóa thì 409
            winner = self.repo.get_active_passenger_device(scope.user_id)
            if winner and bytes(winner["public_key"]) == pk_der:
                return self._passenger_response(winner)
            raise _device_change_required() from exc
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="PASSENGER_DEVICE_REGISTER",
            entity="devices",
            entity_id=dev["id"],
            after={"name": dev["name"]},
        )
        return self._passenger_response(dev)

    def _passenger_response(self, dev: dict[str, Any]) -> dict[str, Any]:
        dev = self._renew_cert_if_needed(dev)
        return {
            "device_id": str(dev["id"]),
            "certificate": _build_device_cert(dev),
            "certificate_expires_at": dev["cert_expires_at"].isoformat(),
            "server_time": datetime.now(timezone.utc).isoformat(),
            "qr_refresh_seconds": 30,
        }

    def _new_cert_expiry(self) -> datetime:
        return datetime.now(timezone.utc) + timedelta(seconds=self.settings.device_cert_ttl_seconds)

    def _new_enrollment_expiry(self) -> datetime:
        return datetime.now(timezone.utc) + timedelta(seconds=self.settings.device_enrollment_ttl_seconds)

    def _renew_cert_if_needed(self, dev: dict[str, Any]) -> dict[str, Any]:
        limit = datetime.now(timezone.utc) + timedelta(seconds=self.settings.device_cert_renew_before_seconds)
        exp = dev.get("cert_expires_at")
        if exp is not None and exp > limit:
            return dev
        new_exp = self._new_cert_expiry()
        self.repo.set_cert_expiry(dev["id"], new_exp)
        return {**dev, "cert_expires_at": new_exp}

    def device_credentials(self, dev: dict[str, Any]) -> tuple[str, str]:
        """(chứng chỉ, khóa HMAC base64) của máy ACTIVE; chỉ gọi sau khi máy đã chứng minh khóa riêng."""
        dev = self._renew_cert_if_needed(dev)
        key = decrypt_secret_key(bytes(dev["hmac_key_enc"])) if dev.get("hmac_key_enc") else ""
        return _build_device_cert(dev), key

    # ---------- POS Login & Enrollment (device-enrollment.md) ----------
    def _build_active_pos_response(
        self, user: Any, dev: dict[str, Any], *, ip_address: str | None = None
    ) -> dict[str, Any]:
        dev = self._renew_cert_if_needed(dev)
        company_name, _ = self.repo.get_company_status(dev["company_id"])
        hmac_b64 = decrypt_secret_key(bytes(dev["hmac_key_enc"])) if dev.get("hmac_key_enc") else ""
        tokens = self.identity_svc._issue_session(
            user,
            client="pos",
            device_id=dev["id"],
            device_label=dev.get("name") or dev.get("pairing_code") or "POS",
            ip_address=ip_address,
        )
        return {
            **tokens,
            "device_status": "ACTIVE",
            "device": {
                "id": str(dev["id"]),
                "name": dev.get("name") or "",
                "kind": dev["kind"],
                "company_name": company_name or "",
                "certificate": _build_device_cert(dev),
            },
            "hmac_key": hmac_b64,
            "cccd_hash_key": get_cccd_hash_key_b64(),
            # Máy mất dữ liệu cục bộ thì đếm tiếp từ đây, không dùng lại seq cũ
            "event_chain": (
                {"last_seq": int(dev["last_seq"]), "last_hmac": base64.b64encode(bytes(dev["last_hmac"])).decode("ascii")}
                if dev.get("last_seq") is not None and dev.get("last_hmac")
                else None
            ),
        }

    def _pending_response(self, device_id: uuid.UUID, pairing_code: str, user: Any, expires_at: datetime | None):
        return {
            "device_status": "PENDING",
            "enrollment_id": str(device_id),
            "pairing_code": pairing_code,
            "user_name": (user.full_name or user.username or "") if user else "",
            "expires_at": expires_at.isoformat() if expires_at else "",
            "poll_after_seconds": self.settings.device_poll_after_seconds,
        }

    def pos_login(
        self,
        *,
        username: str,
        password: str,
        public_key: str,
        challenge_id: uuid.UUID,
        signature: str,
        device_name: str | None = None,
        device_kind: str | None = None,
        vehicle_plate: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        pk_der = self._verify_proof(
            client="pos",
            public_key=public_key,
            challenge_id=challenge_id,
            signature=signature,
            user_id=None,
        )

        user = self.identity_repo.get_user_by_username_or_phone(username.strip())
        if not user or not verify_password(user.password_hash, password):
            if user:
                self.identity_svc.record_failed_login(
                    user_id=user.id,
                    client="pos",
                    reason="WRONG_PASSWORD",
                    ip_address=ip_address,
                    device_label=device_name,
                )
            raise ProblemException(
                status=401,
                code="INVALID_CREDENTIALS",
                title="Sai tài khoản hoặc mật khẩu",
                detail="Thông tin đăng nhập không đúng.",
            )
        try:
            if user.status != "ACTIVE":
                raise _account_not_active("Tài khoản đang bị khóa hoặc chờ xác nhận.")

            role_names = {r.role for r in user.roles}
            is_it = "IT" in role_names
            if not is_it and "CREW" not in role_names:
                raise _client_role_mismatch()

            if user.company_id is None:
                raise ProblemException(
                    status=403,
                    code="COMPANY_MISMATCH",
                    title="Thiếu đơn vị vận tải",
                    detail="Tài khoản chưa gắn đơn vị vận tải.",
                )

            user_company_name, company_status = self.repo.get_company_status(user.company_id)
            if company_status != "ACTIVE":
                raise _company_suspended()

            kind = device_kind or "POS"  # app cũ không gửi loại máy
            if is_it and ("CREW" not in role_names or kind == "EXIT_READER"):
                return self.prepare_device(
                    user, pk_der, device_name, user_company_name or "", kind=kind, vehicle_plate=vehicle_plate
                )
            if kind != "POS":
                raise ProblemException(
                    status=403,
                    code="IT_REQUIRED",
                    title="Cần IT đơn vị",
                    detail="Đầu đọc cửa ra chỉ do IT đơn vị chuẩn bị.",
                )
            return self.staff_on_device(
                user,
                pk_der,
                None,
                user_company_name or "",
                kind="POS",
                shift_role="CREW",
                on_active=lambda u, d: self._build_active_pos_response(u, d, ip_address=ip_address),
            )
        except ProblemException as exc:
            if exc.code in _RECORDED_FAILURE_CODES:
                self.identity_svc.record_failed_login(
                    user_id=user.id,
                    client="pos",
                    reason=exc.code,
                    ip_address=ip_address,
                    device_label=device_name,
                )
            raise

    def prepare_device(
        self,
        user: Any,
        pk_der: bytes,
        device_name: str | None,
        user_company_name: str,
        *,
        kind: str,
        vehicle_plate: str | None = None,
    ) -> dict[str, Any]:
        args = (user, pk_der, device_name, user_company_name)
        try:
            return self._prepare_device(*args, kind=kind, vehicle_plate=vehicle_plate)
        except IntegrityError:
            # Yêu cầu song song vừa ghi cùng khóa: làm lại trên dòng đã có (chỉ lệnh chèn bị hoàn tác)
            return self._prepare_device(*args, kind=kind, vehicle_plate=vehicle_plate)

    def staff_on_device(
        self,
        user: Any,
        pk_der: bytes,
        device_name: str | None,
        user_company_name: str,
        *,
        kind: str,
        shift_role: str,
        on_active: Callable[[Any, dict[str, Any]], dict[str, Any]],
    ) -> dict[str, Any]:
        def run() -> dict[str, Any]:
            return self._staff_on_device(
                user, pk_der, device_name, user_company_name,
                kind=kind, shift_role=shift_role, on_active=on_active,
            )

        try:
            return run()
        except IntegrityError:
            return run()

    def _require_vehicle(self, company_id: uuid.UUID, vehicle_plate: str | None) -> str:
        plate = (vehicle_plate or "").strip().upper()
        if not plate:
            raise ProblemException(
                status=422,
                code="VEHICLE_REQUIRED",
                title="Chưa chọn xe",
                detail="Đầu đọc cửa ra phải gắn với một xe đang hoạt động của đơn vị.",
                extensions={"vehicles": self.repo.list_active_vehicle_plates(company_id)},
            )
        status = self.repo.get_vehicle_status(company_id, plate)
        if status is None:
            raise ProblemException(
                status=404,
                code="VEHICLE_NOT_FOUND",
                title="Không tìm thấy xe",
                detail=f"Biển số {plate} không thuộc danh sách xe của đơn vị.",
            )
        if status != "ACTIVE":
            raise ProblemException(
                status=409,
                code="VEHICLE_INACTIVE",
                title="Xe không hoạt động",
                detail=f"Xe {plate} đang ngừng hoạt động, không thể gắn đầu đọc.",
            )
        return plate

    def _check_same_company(self, user: Any, dev: dict[str, Any], user_company_name: str) -> None:
        if dev["company_id"] != user.company_id:
            raise _company_mismatch(dev.get("company_name"), user_company_name)

    def _prepare_device(
        self,
        user: Any,
        pk_der: bytes,
        device_name: str | None,
        user_company_name: str,
        *,
        kind: str,
        vehicle_plate: str | None,
    ) -> dict[str, Any]:
        """Cách 1: IT đơn vị chuẩn bị máy trước -> ACTIVE ngay, KHÔNG cấp token cho IT.

        Chứng chỉ và khóa HMAC máy nhận ở lần đăng nhập sau (đầu đọc: /pos/exit-reader/auth).
        """
        existing = self.repo.get_by_public_key_and_kinds(pk_der, POS_KINDS)
        if existing:
            self._check_same_company(user, existing, user_company_name)
            if existing["status"] == "REVOKED":
                raise ProblemException(
                    status=403,
                    code="DEVICE_REVOKED",
                    title="Máy đã thu hồi",
                    detail="Máy này đã bị thu hồi, không thể chuẩn bị lại.",
                )
            if existing["status"] == "SUSPENDED":
                raise _device_suspended(existing)
            if existing["kind"] != kind and existing["status"] == "ACTIVE":
                raise _device_kind_mismatch()
        plate = self._require_vehicle(user.company_id, vehicle_plate) if kind == "EXIT_READER" else None
        clean_name = (
            (device_name or "").strip()
            or (existing.get("name") if existing else None)
            or f"{kind}-{derive_pairing_code(pk_der)}"
        )
        if not existing:
            with self.db.begin_nested():
                dev = self.repo.insert_pos_device(
                    device_id=uuid.uuid4(),
                    kind=kind,
                    name=clean_name,
                    status="ACTIVE",
                    company_id=user.company_id,
                    public_key_der=pk_der,
                    pairing_code=derive_pairing_code(pk_der),
                    attached_to="Kho chung",
                    enrolled_by_user_id=user.id,
                    enrollment_expires_at=None,
                    approved_by=user.id,
                    approved_at=datetime.now(timezone.utc),
                    hmac_key_enc=encrypt_secret_key(generate_hmac_key_b64()),
                    cert_expires_at=self._new_cert_expiry(),
                )
        elif existing["status"] == "ACTIVE":
            self.repo.rename_device(existing["id"], clean_name)
            dev = existing
        else:
            dev = self.repo.approve_device(
                device_id=existing["id"],
                from_statuses=["PENDING", "REJECTED"],
                name=clean_name,
                approved_by=user.id,
                hmac_key_enc=encrypt_secret_key(generate_hmac_key_b64()),
                cert_expires_at=self._new_cert_expiry(),
                emergency_reason=None,
                enrollment_expires_at=None,
                allow_expired=True,
            )
            if not dev:  # vừa bị thu hồi hoặc duyệt song song
                raise ProblemException(
                    status=409,
                    code="DEVICE_NOT_PENDING",
                    title="Máy vừa đổi trạng thái",
                    detail="Vui lòng đăng nhập lại.",
                )
        if existing and existing["kind"] != kind:
            self.repo.set_device_kind(dev["id"], kind)
        if plate:
            try:
                with self.db.begin_nested():
                    self.repo.set_vehicle_plate(dev["id"], plate)
            except IntegrityError as exc:
                raise ProblemException(
                    status=409,
                    code="VEHICLE_HAS_EXIT_READER",
                    title="Xe đã có đầu đọc",
                    detail=f"Xe {plate} đã có một đầu đọc cửa ra đang hoạt động (tối đa 1 đầu đọc/xe).",
                ) from exc
        write_audit_log(
            self.db,
            actor_id=user.id,
            action="DEVICE_PREPARE",
            entity="devices",
            entity_id=dev["id"],
            after={"name": clean_name, "status": "ACTIVE", "kind": kind, "vehicle_plate": plate},
        )
        return {
            "device_status": "PREPARED",
            "device": {
                "id": str(dev["id"]),
                "name": clean_name,
                "kind": kind,
                "company_name": user_company_name,
                "vehicle_plate": plate,
            },
        }

    def _require_today_shift(self, user_id: uuid.UUID, role: str) -> None:
        if not self.repo.get_today_shift_for_user(user_id, role=role):
            raise ProblemException(
                status=403,
                code="NO_SHIFT_TODAY",
                title="Chưa được phân ca hôm nay",
                detail="Bạn chưa được phân ca hôm nay nên chưa thể đăng ký máy mới.",
            )

    def _staff_on_device(
        self,
        user: Any,
        pk_der: bytes,
        device_name: str | None,
        user_company_name: str,
        *,
        kind: str,
        shift_role: str,
        on_active: Callable[[Any, dict[str, Any]], dict[str, Any]],
    ) -> dict[str, Any]:
        """Cách 2 và các lần sau: nhân viên đăng nhập (dùng chung cho POS và máy quầy)."""
        existing = self.repo.get_by_public_key_and_kinds(pk_der, POS_KINDS)
        pairing_code = derive_pairing_code(pk_der)
        if existing:
            self._check_same_company(user, existing, user_company_name)
            if existing["status"] == "REVOKED":
                raise ProblemException(
                    status=403,
                    code="DEVICE_REVOKED",
                    title="Máy đã thu hồi",
                    detail="Máy này đã bị thu hồi, liên hệ IT đơn vị.",
                )
            if existing["status"] == "SUSPENDED":
                raise _device_suspended(existing)
            if existing["status"] == "REJECTED":
                raise _device_rejected(existing)
            if existing["kind"] != kind:
                raise _device_kind_mismatch()
            if existing["status"] == "ACTIVE":
                self.repo.touch_device_used(existing["id"])
                self.repo.close_claim(existing["id"])
                return on_active(user, existing)

            expired = _is_expired(existing)
            expires_at = existing.get("enrollment_expires_at")
            if expired or existing.get("enrolled_by_user_id") != user.id:
                self._require_today_shift(user.id, shift_role)
                if expired:
                    expires_at = self._new_enrollment_expiry()
                    self.repo.renew_enrollment(device_id=existing["id"], user_id=user.id, expires_at=expires_at)
                    self._audit_pending(user.id, existing["id"], pairing_code)
                else:
                    # Claim cấp token cho người đăng nhập sau cùng, không phải người trước
                    self.repo.set_enrolling_user(device_id=existing["id"], user_id=user.id)
            return self._pending_response(existing["id"], pairing_code, user, expires_at)

        # Máy lạ: kiểm ca hôm nay trước khi ghi nhận PENDING
        self._require_today_shift(user.id, shift_role)
        expires_at = self._new_enrollment_expiry()
        with self.db.begin_nested():
            dev = self.repo.insert_pos_device(
                device_id=uuid.uuid4(),
                kind=kind,
                name=device_name,
                status="PENDING",
                company_id=user.company_id,
                public_key_der=pk_der,
                pairing_code=pairing_code,
                attached_to="Kho chung",
                enrolled_by_user_id=user.id,
                enrollment_expires_at=expires_at,
            )
        self._audit_pending(user.id, dev["id"], pairing_code)
        return self._pending_response(dev["id"], pairing_code, user, expires_at)

    def _audit_pending(self, actor_id: uuid.UUID, device_id: uuid.UUID, pairing_code: str) -> None:
        write_audit_log(
            self.db,
            actor_id=actor_id,
            action="DEVICE_ENROLL_PENDING",
            entity="devices",
            entity_id=device_id,
            after={"pairing_code": pairing_code, "status": "PENDING"},
        )

    def claim_pos_enrollment(
        self,
        *,
        enrollment_id: uuid.UUID,
        public_key: str,
        challenge_id: uuid.UUID,
        signature: str,
    ) -> dict[str, Any]:
        pk_der = self._verify_proof(
            client="pos",
            public_key=public_key,
            challenge_id=challenge_id,
            signature=signature,
            user_id=None,
        )
        dev = self.repo.get_by_id_raw(enrollment_id)
        if not dev or dev["kind"] not in POS_KINDS or bytes(dev["public_key"]) != pk_der:
            raise not_found("Yêu cầu duyệt máy")

        if dev["status"] == "REJECTED":
            raise _device_rejected(dev)
        if dev["status"] == "REVOKED":
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Máy đã thu hồi",
                detail="Máy này đã bị thu hồi.",
            )
        if dev["status"] == "SUSPENDED":
            raise _device_suspended(dev)
        enr_exp = dev.get("enrollment_expires_at")
        if enr_exp is None or enr_exp <= datetime.now(timezone.utc):
            raise ProblemException(
                status=410,
                code="ENROLLMENT_EXPIRED",
                title="Yêu cầu đã hết hạn",
                detail="Yêu cầu duyệt máy không còn hiệu lực, vui lòng đăng nhập bằng mật khẩu.",
            )
        enrolled_by = dev.get("enrolled_by_user_id")
        user = self.identity_repo.get_user_by_id_raw(enrolled_by) if enrolled_by else None
        if dev["status"] == "PENDING":
            return self._pending_response(
                dev["id"], dev.get("pairing_code") or derive_pairing_code(pk_der), user, enr_exp
            )

        # Kiểm lại người đăng ký ngay trước khi cấp token: có thể đã nghỉ, đổi đơn vị sau khi gửi yêu cầu
        if not user or user.status != "ACTIVE":
            raise _account_not_active("Tài khoản đăng ký máy hiện không còn hoạt động.")
        if "CREW" not in {r.role for r in user.roles}:
            raise _client_role_mismatch()
        user_company_name, _ = (
            self.repo.get_company_status(user.company_id) if user.company_id else (None, None)
        )
        if user.company_id != dev["company_id"]:
            raise _company_mismatch(dev.get("company_name"), user_company_name)
        if self.repo.get_company_status(dev["company_id"])[1] != "ACTIVE":
            raise _company_suspended()

        # Chỉ cấp token MỘT LẦN (hai claim đồng thời chỉ 1 thành công)
        claimed = self.repo.claim_enrollment_once(device_id=enrollment_id, public_key_der=pk_der)
        if not claimed:
            raise ProblemException(
                status=410,
                code="ENROLLMENT_EXPIRED",
                title="Yêu cầu đã được nhận",
                detail="Token lần đầu đã được cấp. Vui lòng đăng nhập bằng tài khoản và mật khẩu.",
            )
        return self._build_active_pos_response(user, claimed)

    # ---------- Admin / IT / Manager device management ----------
    def list_admin_devices(
        self,
        scope: DataScope,
        *,
        q: str | None = None,
        status: str | None = None,
        kind: str | None = None,
        company_id: uuid.UUID | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        offset = _decode_offset_cursor(cursor)
        rows = self.repo.list_devices(
            scope, q=q, status=status, kind=kind, company_id=company_id, limit=limit + 1, offset=offset
        )
        server_bl_ver = self.repo.get_server_blacklist_version()
        return {
            "items": [
                _serialize_admin_device(r, self.repo, server_blacklist_version=server_bl_ver)
                for r in rows[:limit]
            ],
            "next_cursor": _encode_offset_cursor(offset + limit) if len(rows) > limit else None,
            "counts": self.repo.count_devices(scope),
        }

    def get_admin_device(self, scope: DataScope, device_id: uuid.UUID) -> dict[str, Any]:
        dev = self.repo.get_by_id_raw(device_id)
        if not dev or dev["kind"] not in POS_KINDS:
            raise not_found("Thiết bị")
        assert_company_access(scope, dev.get("company_id"), "Thiết bị")
        return _serialize_admin_device(
            dev,
            self.repo,
            server_blacklist_version=self.repo.get_server_blacklist_version(),
        )

    def list_device_history(
        self,
        scope: DataScope,
        device_id: uuid.UUID,
        *,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        dev = self.repo.get_by_id_raw(device_id)
        if not dev or dev["kind"] not in POS_KINDS:
            raise not_found("Thiết bị")
        assert_company_access(scope, dev.get("company_id"), "Thiết bị")
        offset = _decode_offset_cursor(cursor)
        rows = self.repo.list_device_history(device_id, limit=limit + 1, offset=offset)
        items: list[dict[str, Any]] = []
        for r in rows[:limit]:
            before = r.get("before_data") if isinstance(r.get("before_data"), dict) else {}
            after = r.get("after_data") if isinstance(r.get("after_data"), dict) else {}
            items.append(
                {
                    "id": str(r["id"]),
                    "at": r["at"].isoformat(),
                    "action": r["action"],
                    "actor_name": r.get("actor_name"),
                    "before_status": before.get("status"),
                    "after_status": after.get("status"),
                    "before_vehicle_plate": before.get("vehicle_plate"),
                    "after_vehicle_plate": after.get("vehicle_plate"),
                    "reason": r.get("reason"),
                    "reference": r.get("reference"),
                }
            )
        return {
            "items": items,
            "next_cursor": _encode_offset_cursor(offset + limit) if len(rows) > limit else None,
        }

    def report_status(
        self,
        scope: DataScope,
        *,
        app_version: str,
        battery_pct: int | None,
        pending_count: int,
        blacklist_version: int | None = None,
        device_time_ms: int | None = None,
    ) -> dict[str, str]:
        """Máy POS tự báo; máy lấy từ phiên, không nhận từ thân yêu cầu."""
        clock_offset_ms: int | None = None
        if device_time_ms is not None:
            server_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
            clock_offset_ms = server_ms - device_time_ms
        self.repo.save_status(
            scope.device_id,
            app_version,
            battery_pct,
            pending_count,
            blacklist_version=blacklist_version,
            clock_offset_ms=clock_offset_ms,
        )
        return {"status": "ok"}

    def suspend_device(self, scope: DataScope, *, device_id: uuid.UUID, reason: str) -> dict[str, Any]:
        clean_reason = reason.strip()
        if not clean_reason:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu lý do",
                detail="Vui lòng ghi lý do tạm khóa máy.",
            )
        dev = self.repo.get_by_id_raw(device_id)
        if not dev or dev["kind"] not in POS_KINDS:
            raise not_found("Thiết bị")
        assert_company_access(scope, dev.get("company_id"), "Thiết bị")
        if dev["status"] != "ACTIVE":
            raise ProblemException(
                status=409,
                code="DEVICE_NOT_ACTIVE",
                title="Thiết bị không đang hoạt động",
                detail="Chỉ tạm khóa được thiết bị đang ở trạng thái hoạt động.",
            )
        updated = self.repo.suspend_device(device_id=device_id, reason=clean_reason, actor_id=scope.user_id)
        if not updated:
            raise ProblemException(
                status=409,
                code="DEVICE_NOT_ACTIVE",
                title="Thiết bị không đang hoạt động",
                detail="Trạng thái thiết bị vừa thay đổi, vui lòng tải lại.",
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="DEVICE_SUSPEND",
            entity="devices",
            entity_id=device_id,
            before={"status": "ACTIVE"},
            after={"status": "SUSPENDED"},
            reason=clean_reason,
        )
        return self.get_admin_device(scope, device_id)

    def unsuspend_device(self, scope: DataScope, *, device_id: uuid.UUID, reason: str) -> dict[str, Any]:
        clean_reason = reason.strip()
        if not clean_reason:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu lý do",
                detail="Vui lòng ghi lý do mở khóa máy.",
            )
        dev = self.repo.get_by_id_raw(device_id)
        if not dev or dev["kind"] not in POS_KINDS:
            raise not_found("Thiết bị")
        assert_company_access(scope, dev.get("company_id"), "Thiết bị")
        if dev["status"] != "SUSPENDED":
            raise ProblemException(
                status=409,
                code="DEVICE_NOT_SUSPENDED",
                title="Thiết bị không bị tạm khóa",
                detail="Chỉ mở khóa được thiết bị đang bị tạm khóa.",
            )
        try:
            with self.db.begin_nested():
                updated = self.repo.unsuspend_device(device_id=device_id, reason=clean_reason)
        except IntegrityError as exc:
            raise ProblemException(
                status=409,
                code="VEHICLE_HAS_EXIT_READER",
                title="Xe đã có đầu đọc khác",
                detail="Xe gắn với đầu đọc này đã có một đầu đọc cửa ra khác đang hoạt động. Hãy đổi xe trước khi mở khóa.",
            ) from exc
        if not updated:
            raise ProblemException(
                status=409,
                code="DEVICE_NOT_SUSPENDED",
                title="Thiết bị không bị tạm khóa",
                detail="Trạng thái thiết bị vừa thay đổi, vui lòng tải lại.",
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="DEVICE_UNSUSPEND",
            entity="devices",
            entity_id=device_id,
            before={"status": "SUSPENDED"},
            after={"status": "ACTIVE"},
            reason=clean_reason,
        )
        return self.get_admin_device(scope, device_id)

    def approve_devices(
        self,
        scope: DataScope,
        *,
        items: list[dict[str, str]],
        emergency_reason: str | None = None,
    ) -> dict[str, Any]:
        is_it = scope.has_role("IT")
        clean_emg = None
        if not is_it:  # chỉ Quản lý đơn vị mới là duyệt khẩn cấp
            clean_emg = (emergency_reason or "").strip() or None
            if not clean_emg:
                raise ProblemException(
                    status=400,
                    code="REASON_REQUIRED",
                    title="Thiếu lý do khẩn cấp",
                    detail="Quản lý đơn vị duyệt khẩn cấp bắt buộc phải ghi lý do.",
                )
        # IT đổi ý thì duyệt lại được máy đã từ chối
        allowed = ["PENDING", "REJECTED"] if is_it else ["PENDING"]

        results: list[dict[str, Any]] = []
        for entry in items:
            did = uuid.UUID(entry["device_id"])
            dev = self.repo.get_by_id_raw(did)
            if not dev or dev["kind"] not in POS_KINDS:
                raise not_found("Thiết bị")
            assert_company_access(scope, dev.get("company_id"), "Thiết bị")

            name = (entry.get("name") or "").strip() or dev.get("name") or dev.get("pairing_code") or "POS"
            updated = None
            error_code = "DEVICE_NOT_PENDING"
            if _is_expired(dev):
                error_code = "ENROLLMENT_EXPIRED"
            elif dev["status"] in allowed:
                updated = self.repo.approve_device(
                    device_id=did,
                    from_statuses=[dev["status"]],
                    name=name,
                    approved_by=scope.user_id,
                    hmac_key_enc=encrypt_secret_key(generate_hmac_key_b64()),
                    cert_expires_at=self._new_cert_expiry(),
                    emergency_reason=clean_emg,
                    # Máy bị từ chối được duyệt lại: tính 24 giờ mới để claim
                    enrollment_expires_at=self._new_enrollment_expiry()
                    if dev["status"] == "REJECTED"
                    else dev.get("enrollment_expires_at"),
                )
            if not updated:
                results.append({"device_id": str(did), "ok": False, "error_code": error_code})
                continue
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="DEVICE_APPROVE_EMERGENCY" if clean_emg else "DEVICE_APPROVE",
                entity="devices",
                entity_id=did,
                before={"status": dev["status"]},
                after={"status": "ACTIVE", "name": name, "approved_in_emergency": bool(clean_emg)},
                reason=clean_emg,
            )
            if clean_emg:
                for it_id in self.identity_repo.list_active_user_ids("IT", dev["company_id"]):
                    self.identity_svc.create_notification(
                        user_id=it_id,
                        kind="DEVICE_EMERGENCY_APPROVAL",
                        title="Máy được duyệt khẩn cấp",
                        body=f"Quản lý đơn vị vừa duyệt khẩn cấp máy {name}. Lý do: {clean_emg}",
                        data={"device_id": str(did)},
                    )
            results.append({"device_id": str(did), "ok": True, "error_code": None})
        return {"results": results}

    def reject_device(self, scope: DataScope, *, device_id: uuid.UUID, reason: str) -> dict[str, Any]:
        clean_reason = reason.strip()
        if not clean_reason:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu lý do",
                detail="Vui lòng ghi lý do từ chối máy.",
            )
        dev = self.repo.get_by_id_raw(device_id)
        if not dev:
            raise not_found("Thiết bị")
        assert_company_access(scope, dev.get("company_id"), "Thiết bị")
        if dev["status"] != "PENDING" or _is_expired(dev):
            raise ProblemException(
                status=409,
                code="DEVICE_NOT_PENDING",
                title="Thiết bị không chờ duyệt",
                detail="Chỉ có thể từ chối máy đang ở trạng thái chờ duyệt.",
            )
        updated = self.repo.reject_device(device_id=device_id, rejected_by=scope.user_id, reason=clean_reason)
        assert updated is not None
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="DEVICE_REJECT",
            entity="devices",
            entity_id=device_id,
            before={"status": "PENDING"},
            after={"status": "REJECTED"},
            reason=clean_reason,
        )
        return _serialize_admin_device(updated, self.repo)

    def revoke_device(self, scope: DataScope, *, device_id: uuid.UUID, reason: str) -> dict[str, Any]:
        clean_reason = reason.strip()
        if not clean_reason:
            raise ProblemException(
                status=400,
                code="REASON_REQUIRED",
                title="Thiếu lý do",
                detail="Vui lòng ghi lý do thu hồi máy.",
            )
        dev = self.repo.get_by_id_raw(device_id)
        if not dev:
            raise not_found("Thiết bị")
        assert_company_access(scope, dev.get("company_id"), "Thiết bị")
        if dev["status"] == "REVOKED":
            raise ProblemException(
                status=409,
                code="DEVICE_ALREADY_REVOKED",
                title="Thiết bị đã thu hồi",
                detail="Thiết bị này đã được thu hồi trước đó.",
            )
        updated = self.repo.revoke_device(device_id=device_id, reason=clean_reason, actor_id=scope.user_id)
        assert updated is not None
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="DEVICE_REVOKE",
            entity="devices",
            entity_id=device_id,
            before={"status": dev["status"]},
            after={"status": "REVOKED"},
            reason=clean_reason,
        )
        return _serialize_admin_device(updated, self.repo)
