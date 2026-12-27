from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.dev_otp_inbox import mark_otp_used, record_failed_attempt, record_otp
from app.core.errors import ProblemException
from app.core.phone import require_valid_vn_phone
from app.core.rbac import (
    assert_company_access,
    ensure_min_active_admins,
    forbid_self_action,
    forbid_self_approval,
    not_found,
    validate_role_combination,
)
from app.core.security import (
    CENTER_SCOPES,
    CLIENT_ALLOWED_ROLES,
    DataScope,
    RoleGrant,
    create_access_token,
    generate_otp_code,
    generate_refresh_token,
    hash_password,
    hash_secret,
    mask_phone,
    verify_password,
)
from app.modules.identity.domain.models import (
    SessionEntity,
    UserEntity,
    UserRoleEntity,
    refresh_ttl_for_client,
)
from app.modules.identity.infrastructure.repository import IdentityRepository

logger = logging.getLogger("uvicorn.error")  # logger mức INFO sẵn có của uvicorn


def assert_unit_staff(scope: DataScope, user: UserEntity) -> None:
    """IT, Quản lý đơn vị chỉ thao tác trên CREW, CASHIER cùng đơn vị (docs/03-rbac/README.md)."""
    assert_company_access(scope, user.company_id, "Tài khoản")
    if not ({r.role for r in user.roles} <= {"CREW", "CASHIER", "PASSENGER"}):
        raise not_found("Tài khoản")


PRIVILEGED_ROLES = {"MANAGER", "IT", "ADMIN"}


def phone_exists() -> ProblemException:
    return ProblemException(
        status=409,
        code="PHONE_EXISTS",
        title="Số điện thoại đã tồn tại",
        detail="Số điện thoại đã được đăng ký.",
    )


def serialize_user(user: UserEntity, *, full_phone: bool = False) -> dict[str, Any]:
    return {
        "id": str(user.id),
        "phone": user.phone if full_phone else mask_phone(user.phone),
        "username": user.username,
        "full_name": user.full_name,
        "company_id": str(user.company_id) if user.company_id else None,
        "pending_phone": mask_phone(user.pending_phone) if user.pending_phone else None,
        "ekyc_verified": user.ekyc_verified,
        "status": user.status,
        "roles": [{"role": r.role, "scope": r.scope} for r in user.roles],
        "created_at": user.created_at.isoformat(),
    }


def serialize_session(
    session: SessionEntity,
    user: UserEntity,
    *,
    multi_device: bool = False,
) -> dict[str, Any]:
    return {
        "session_id": str(session.id),
        "user_id": str(user.id),
        "full_name": user.full_name,
        "phone_masked": mask_phone(user.phone),
        "roles": [{"role": r.role, "scope": r.scope} for r in user.roles],
        "company_id": str(user.company_id) if user.company_id else None,
        "client": session.client,
        "device_label": session.device_label,
        "last_seen_at": session.last_seen_at.isoformat(),
        "expires_at": session.expires_at.isoformat(),
        "multi_device": multi_device,
    }


class IdentityService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = IdentityRepository(db)
        self.settings = get_settings()

    def _issue_session(
        self,
        user: UserEntity,
        *,
        client: str,
        device_id: uuid.UUID | None = None,
        device_label: str | None = None,
    ) -> dict[str, Any]:
        ttl = refresh_ttl_for_client(
            client,
            passenger_ttl=self.settings.refresh_ttl_passenger_seconds,
            staff_app_ttl=self.settings.refresh_ttl_staff_app_seconds,
            pos_counter_ttl=self.settings.refresh_ttl_pos_counter_seconds,
            admin_ttl=self.settings.refresh_ttl_admin_seconds,
        )
        sid = uuid.uuid4()
        refresh_token = generate_refresh_token()
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl)
        self.repo.create_session(
            session_id=sid,
            user_id=user.id,
            client=client,
            device_id=device_id,
            device_label=device_label,
            refresh_hash=hash_secret(refresh_token),
            expires_at=expires_at,
        )
        access_token = create_access_token(session_id=sid, user_id=user.id, client=client)
        session = self.repo.get_session_by_id(sid)
        assert session is not None
        return {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "token_type": "bearer",
            "expires_in": self.settings.access_token_ttl_seconds,
            "session": serialize_session(session, user),
        }

    def _create_otp(self, *, phone: str, purpose: str, user_id: uuid.UUID | None) -> dict[str, Any]:
        code = generate_otp_code()
        challenge_id = uuid.uuid4()
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=self.settings.otp_ttl_seconds)
        self.repo.create_otp_challenge(
            challenge_id=challenge_id,
            user_id=user_id,
            phone=phone,
            purpose=purpose,
            code_hash=hash_secret(code),
            expires_at=expires_at,
        )
        resp: dict[str, Any] = {
            "challenge_id": str(challenge_id),
            "expires_in": self.settings.otp_ttl_seconds,
        }
        if self.settings.mock_services:
            record_otp(
                challenge_id=challenge_id,
                phone=phone,
                purpose=purpose,
                code=code,
                expires_at=expires_at,
            )
        if self.settings.is_dev:
            resp["dev_otp"] = code
        elif self.settings.mock_services:
            # Bản demo không gửi SMS: chỉ người ngồi ở máy chủ xem được mã, bằng `tb.sh otp`
            logger.info("OTP demo %s %s: %s", mask_phone(phone), purpose, code)
        return resp

    def _verify_otp(self, *, challenge_id: uuid.UUID, phone: str, purpose: str, code: str) -> dict[str, Any]:
        ch = self.repo.get_otp_challenge(challenge_id)
        if not ch or ch["phone"] != phone or ch["purpose"] != purpose:
            raise ProblemException(
                status=400,
                code="OTP_INVALID",
                title="OTP không hợp lệ",
                detail="Không tìm thấy yêu cầu OTP phù hợp.",
            )
        if ch["used_at"] is not None:
            raise ProblemException(
                status=400,
                code="OTP_USED",
                title="OTP đã dùng",
                detail="Mã OTP này đã được sử dụng.",
            )
        if ch["expires_at"] <= datetime.now(timezone.utc):
            raise ProblemException(
                status=400,
                code="OTP_EXPIRED",
                title="OTP hết hạn",
                detail="Mã OTP đã hết hạn, vui lòng yêu cầu mã mới.",
            )
        if ch["attempts"] >= self.settings.otp_max_attempts:
            raise ProblemException(
                status=429,
                code="OTP_MAX_ATTEMPTS",
                title="Quá số lần thử",
                detail="Bạn đã nhập sai OTP quá số lần cho phép.",
            )
        if hash_secret(code) != bytes(ch["code_hash"]):
            self.repo.increment_otp_attempts(challenge_id)
            # Lưu ngay: lỗi ném ra bên dưới làm giao dịch bị hủy, số lần thử sẽ mất
            self.db.commit()
            record_failed_attempt(challenge_id)
            raise ProblemException(
                status=400,
                code="OTP_WRONG",
                title="Sai mã OTP",
                detail="Mã OTP không chính xác.",
            )
        self.repo.mark_otp_used(challenge_id)
        if self.settings.mock_services:
            mark_otp_used(challenge_id)
        return ch

    # ---------------- Auth ----------------
    def request_passenger_otp(self, phone: str) -> dict[str, Any]:
        user = self.repo.get_user_by_phone(phone)
        return self._create_otp(phone=phone, purpose="LOGIN", user_id=user.id if user else None)

    def request_user_otp(self, user_id: uuid.UUID, *, purpose: str) -> dict[str, Any]:
        user = self.repo.get_user_by_id_raw(user_id)
        if not user:
            raise not_found("Tài khoản")
        resp = self._create_otp(phone=user.phone, purpose=purpose, user_id=user.id)
        resp["otp_challenge_id"] = resp["challenge_id"]
        resp.setdefault("resend_after", 60)
        return resp

    def verify_user_otp(
        self,
        user_id: uuid.UUID,
        *,
        purpose: str,
        otp_challenge_id: uuid.UUID,
        code: str,
    ) -> dict[str, Any]:
        user = self.repo.get_user_by_id_raw(user_id)
        if not user:
            raise not_found("Tài khoản")
        return self._verify_otp(challenge_id=otp_challenge_id, phone=user.phone, purpose=purpose, code=code)

    def reveal_user_phone(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        clean_reason = reason.strip()
        if not clean_reason:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thiếu lý do",
                detail="Cần nhập lý do khi xem đủ số điện thoại khách hàng.",
            )
        user = self.repo.get_user_by_id_raw(user_id)
        if not user:
            raise not_found("Tài khoản")
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="REVEAL_PHONE",
            entity="users",
            entity_id=user.id,
            reason=clean_reason,
        )
        return {"phone": user.phone}

    def verify_passenger_otp(
        self,
        *,
        phone: str,
        challenge_id: uuid.UUID,
        code: str,
        device_label: str | None = None,
    ) -> dict[str, Any]:
        self._verify_otp(challenge_id=challenge_id, phone=phone, purpose="LOGIN", code=code)
        user = self.repo.get_user_by_phone(phone)
        if user is None:
            user = self.repo.create_user(
                user_id=uuid.uuid4(),
                phone=phone,
                username=None,
                password_hash=None,
                full_name=None,
                company_id=None,
                status="ACTIVE",
                created_by=None,
                roles=[UserRoleEntity(role="PASSENGER")],
                create_wallet=True,
            )
            write_audit_log(
                self.db,
                actor_id=user.id,
                action="PASSENGER_REGISTER",
                entity="users",
                entity_id=user.id,
            )
        elif user.status != "ACTIVE":
            raise ProblemException(
                status=403,
                code="ACCOUNT_NOT_ACTIVE",
                title="Tài khoản không hoạt động",
                detail="Tài khoản đang bị khóa.",
            )
        elif not any(r.role == "PASSENGER" for r in user.roles):
            # Nhân viên đi xe với tư cách khách: dùng phần PASSENGER của cùng tài khoản
            self.repo.add_passenger_role(user.id)
            user = self.repo.get_user_by_id_raw(user.id)
            assert user is not None
        return self._issue_session(user, client="passenger", device_label=device_label)

    def staff_login(
        self,
        *,
        client: str,
        username: str,
        password: str,
        otp_code: str | None = None,
        challenge_id: uuid.UUID | None = None,
        device_label: str | None = None,
    ) -> dict[str, Any]:
        user = self.repo.get_user_by_username_or_phone(username)
        if not user or not verify_password(user.password_hash, password):
            raise ProblemException(
                status=401,
                code="INVALID_CREDENTIALS",
                title="Sai thông tin đăng nhập",
                detail="Tài khoản hoặc mật khẩu không đúng.",
            )
        if user.status != "ACTIVE":
            raise ProblemException(
                status=403,
                code="ACCOUNT_NOT_ACTIVE",
                title="Tài khoản không hoạt động",
                detail="Tài khoản đang bị khóa hoặc chờ Admin thứ hai xác nhận.",
            )
        allowed = CLIENT_ALLOWED_ROLES.get(client, set())
        if not ({r.role for r in user.roles} & allowed):
            raise ProblemException(
                status=403,
                code="CLIENT_ROLE_MISMATCH",
                title="Vai trò không phù hợp",
                detail=f"Tài khoản không có quyền đăng nhập ứng dụng {client}.",
            )

        # Web Admin bắt buộc OTP mỗi lần đăng nhập (docs/08-security/README.md)
        if client == "admin":
            if not challenge_id or not otp_code:
                otp_info = self._create_otp(phone=user.phone, purpose="LOGIN", user_id=user.id)
                return {"otp_required": True, **otp_info}
            self._verify_otp(challenge_id=challenge_id, phone=user.phone, purpose="LOGIN", code=otp_code)

        token_data = self._issue_session(user, client=client, device_label=device_label)
        if client == "admin":
            write_audit_log(
                self.db,
                actor_id=user.id,
                action="ADMIN_LOGIN",
                entity="sessions",
                entity_id=uuid.UUID(token_data["session"]["session_id"]),
            )
        return token_data

    def refresh_session(self, *, client: str, refresh_token: str) -> dict[str, Any]:
        session = self.repo.get_session_by_refresh_hash(hash_secret(refresh_token))
        if not session or session.client != client:
            raise ProblemException(
                status=401,
                code="INVALID_REFRESH_TOKEN",
                title="Phiên không hợp lệ",
                detail="Refresh token không hợp lệ.",
            )
        if session.revoked_at is not None:
            raise ProblemException(
                status=401,
                code="SESSION_REVOKED",
                title="Phiên đã đăng xuất",
                detail="Phiên đăng nhập đã bị thu hồi.",
            )
        if session.expires_at <= datetime.now(timezone.utc):
            raise ProblemException(
                status=401,
                code="SESSION_EXPIRED",
                title="Phiên hết hạn",
                detail="Vui lòng đăng nhập lại.",
            )
        if client == "pos" and session.device_id is None:
            raise ProblemException(
                status=401,
                code="SESSION_REVOKED",
                title="Phiên không hợp lệ",
                detail="Phiên App Soát vé phải gắn với một máy, vui lòng đăng nhập lại.",
            )
        user = self.repo.get_user_by_id_raw(session.user_id)
        if not user or user.status != "ACTIVE":
            raise ProblemException(
                status=401,
                code="ACCOUNT_NOT_ACTIVE",
                title="Tài khoản không hoạt động",
                detail="Tài khoản đang bị khóa.",
            )
        new_refresh = generate_refresh_token()
        self.repo.rotate_refresh_hash(session.id, hash_secret(new_refresh))
        access_token = create_access_token(session_id=session.id, user_id=user.id, client=client)
        return {
            "access_token": access_token,
            "refresh_token": new_refresh,
            "token_type": "bearer",
            "expires_in": self.settings.access_token_ttl_seconds,
            "session": serialize_session(session, user),
        }

    def logout(self, scope: DataScope) -> None:
        self.repo.revoke_session(scope.session_id, scope.user_id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="LOGOUT",
            entity="sessions",
            entity_id=scope.session_id,
        )

    def request_password_reset(self, phone: str) -> dict[str, Any]:
        user = self.repo.get_user_by_phone(phone)
        if not user:
            # Không lộ tài khoản có tồn tại hay không
            return {"challenge_id": str(uuid.uuid4()), "expires_in": self.settings.otp_ttl_seconds}
        return self._create_otp(phone=phone, purpose="RESET_PASSWORD", user_id=user.id)

    def confirm_password_reset(
        self,
        *,
        phone: str,
        challenge_id: uuid.UUID,
        code: str,
        new_password: str,
    ) -> dict[str, Any]:
        ch = self._verify_otp(challenge_id=challenge_id, phone=phone, purpose="RESET_PASSWORD", code=code)
        if not ch["user_id"]:
            raise not_found("Tài khoản")
        user_id: uuid.UUID = ch["user_id"]
        self.repo.update_user_fields(user_id, {"password_hash": hash_password(new_password)})
        revoked = self.repo.revoke_all_user_sessions(user_id, user_id)
        write_audit_log(
            self.db,
            actor_id=user_id,
            action="PASSWORD_RESET",
            entity="users",
            entity_id=user_id,
            after={"revoked_sessions": revoked},
        )
        return {"status": "ok", "revoked_sessions": revoked}

    # ---------------- Quản lý tài khoản ----------------
    def list_users(self, scope: DataScope, limit: int = 50) -> list[dict[str, Any]]:
        users = self.repo.list_users(scope, limit=limit)
        return [serialize_user(u) for u in users]

    def get_user(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        return serialize_user(user)

    def create_user(
        self,
        scope: DataScope,
        *,
        phone: str,
        username: str | None,
        full_name: str | None,
        company_id: uuid.UUID | None,
        roles: list[dict[str, str | None]],
    ) -> dict[str, Any]:
        phone = require_valid_vn_phone(phone)
        grants = validate_role_combination([RoleGrant(role=r["role"] or "", scope=r.get("scope")) for r in roles])
        role_names = {g.role for g in grants}

        if scope.has_role("IT") and not scope.has_role("ADMIN"):
            # IT đơn vị chỉ tạo CREW, CASHIER cùng đơn vị; người dùng tự đặt mật khẩu qua OTP
            if not role_names.issubset({"CREW", "CASHIER"}):
                raise ProblemException(
                    status=403,
                    code="IT_ROLE_LIMIT",
                    title="Vượt quyền IT đơn vị",
                    detail="IT đơn vị chỉ được tạo tài khoản CREW hoặc CASHIER.",
                )
            target_company_id = scope.company_id
            status = "ACTIVE"
        elif scope.has_role("ADMIN"):
            if not role_names <= {"MANAGER", "IT", "ADMIN"}:
                raise ProblemException(
                    status=403,
                    code="ADMIN_ROLE_LIMIT",
                    title="Ngoài quyền của Admin",
                    detail="Admin chỉ tạo tài khoản cấp quản lý; nhân viên do IT đơn vị tạo.",
                )
            in_company = any(g.role == "IT" or (g.role == "MANAGER" and g.scope == "COMPANY") for g in grants)
            if in_company != (company_id is not None):
                raise ProblemException(
                    status=400,
                    code="COMPANY_REQUIRED" if in_company else "COMPANY_NOT_ALLOWED",
                    title="Sai đơn vị vận tải",
                    detail="Quản lý đơn vị và IT phải thuộc một đơn vị vận tải; Admin và Quản lý Trung tâm thì không.",
                )
            target_company_id = company_id
            # Tạo ADMIN hoặc Quản lý Trung tâm (phạm vi nào cũng vậy) cần Admin thứ hai xác nhận
            needs_second_admin = any(
                g.role == "ADMIN" or (g.role == "MANAGER" and g.scope in CENTER_SCOPES) for g in grants
            )
            status = "PENDING" if needs_second_admin else "ACTIVE"
        else:
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Không đủ quyền",
                detail="Bạn không có quyền tạo tài khoản.",
            )

        existing = self.repo.get_user_by_phone(phone)
        if existing:
            if existing.company_id is not None and not scope.global_access and existing.company_id != scope.company_id:
                raise ProblemException(
                    status=409,
                    code="PHONE_IN_OTHER_COMPANY",
                    title="Số điện thoại đang thuộc đơn vị khác",
                    detail="Số này đang thuộc đơn vị khác, cần đơn vị cũ cho nghỉ việc trước.",
                )
            can_join = (
                existing.company_id is None
                and existing.status == "ACTIVE"
                and {r.role for r in existing.roles} <= {"PASSENGER"}
                and role_names <= {"CREW", "CASHIER"}
                and existing.id != scope.user_id
            )
            if not can_join or target_company_id is None:
                raise phone_exists()
            return self._add_staff_to_existing(scope, existing, target_company_id, grants)

        try:
            user = self.repo.create_user(
                user_id=uuid.uuid4(),
                phone=phone,
                username=username,
                password_hash=None,
                full_name=full_name,
                company_id=target_company_id,
                status=status,
                created_by=scope.user_id,
                roles=[UserRoleEntity(role=g.role, scope=g.scope) for g in grants],
                create_wallet="PASSENGER" in role_names,
            )
        except IntegrityError as exc:
            raise ProblemException(
                status=409,
                code="USER_CONFLICT",
                title="Dữ liệu trùng lặp",
                detail="Số điện thoại hoặc tên đăng nhập đã tồn tại.",
            ) from exc

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_CREATE",
            entity="users",
            entity_id=user.id,
            after={"status": user.status, "roles": [{"role": r.role, "scope": r.scope} for r in user.roles]},
        )
        return serialize_user(user)

    def _add_staff_to_existing(
        self,
        scope: DataScope,
        user: UserEntity,
        company_id: uuid.UUID,
        grants: list[RoleGrant],
    ) -> dict[str, Any]:
        """Nhân viên chuyển đơn vị, hoặc khách thành nhân viên: giữ tài khoản, ví, thẻ (docs/03-rbac/README.md)."""
        self.repo.update_user_fields(user.id, {"company_id": company_id})
        self.repo.add_roles(user.id, [UserRoleEntity(role=g.role, scope=g.scope) for g in grants])
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_JOIN_COMPANY",
            entity="users",
            entity_id=user.id,
            after={"company_id": str(company_id), "roles": [g.role for g in grants]},
        )
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return serialize_user(updated)

    def confirm_user(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        if user.status != "PENDING":
            raise ProblemException(
                status=409,
                code="USER_NOT_PENDING",
                title="Không ở trạng thái chờ xác nhận",
                detail="Tài khoản này không chờ Admin thứ hai xác nhận.",
            )
        forbid_self_approval(user.created_by, scope.user_id)
        self.repo.update_user_fields(user.id, {"status": "ACTIVE", "approved_by": scope.user_id})
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_CONFIRM",
            entity="users",
            entity_id=user.id,
            before={"status": "PENDING"},
            after={"status": "ACTIVE"},
        )
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return serialize_user(updated)

    def lock_user(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        forbid_self_action(scope.user_id, user_id, "khóa")
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        if not scope.has_role("ADMIN"):
            assert_unit_staff(scope, user)
        if user.status != "ACTIVE":
            raise ProblemException(
                status=409,
                code="USER_NOT_ACTIVE",
                title="Tài khoản không đang hoạt động",
                detail="Chỉ khóa được tài khoản đang hoạt động.",
            )
        if any(r.role == "ADMIN" for r in user.roles):
            ensure_min_active_admins(self.repo.count_active_admins() - 1)
        self.repo.update_user_fields(user.id, {"status": "LOCKED"})
        revoked = self.repo.revoke_all_user_sessions(user.id, scope.user_id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_LOCK",
            entity="users",
            entity_id=user.id,
            before={"status": user.status},
            after={"status": "LOCKED", "revoked_sessions": revoked},
            reason=reason,
        )
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return serialize_user(updated)

    def unlock_user(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        if not scope.has_role("ADMIN"):
            assert_unit_staff(scope, user)
        # Tài khoản PENDING phải qua confirm_user, không đi vòng bằng mở khóa
        if user.status != "LOCKED":
            raise ProblemException(
                status=409,
                code="USER_NOT_LOCKED",
                title="Tài khoản không bị khóa",
                detail="Chỉ mở khóa được tài khoản đang bị khóa.",
            )
        self.repo.update_user_fields(user.id, {"status": "ACTIVE"})
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_UNLOCK",
            entity="users",
            entity_id=user.id,
            before={"status": user.status},
            after={"status": "ACTIVE"},
            reason=reason,
        )
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return serialize_user(updated)

    def _phone_change_target(
        self, scope: DataScope, user_id: uuid.UUID, *, answering: bool = False
    ) -> tuple[UserEntity, bool]:
        """Admin đổi số của Quản lý, IT, Admin; IT và Quản lý đơn vị đổi số của nhân viên đơn vị.

        Trả thêm True khi là tài khoản cấp quản lý.
        """
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        if not scope.has_role("ADMIN"):
            assert_unit_staff(scope, user)
            return user, False
        # Không tự đề nghị đổi số của mình; chủ tài khoản Admin được trả lời đề nghị do Admin khác lập,
        # để chỉ có 2 Admin vẫn đổi được số mà vẫn cần hai người
        if not (answering and any(r.role == "ADMIN" for r in user.roles)):
            forbid_self_action(scope.user_id, user.id, "đổi số điện thoại")
        if not ({r.role for r in user.roles} & PRIVILEGED_ROLES):
            raise not_found("Tài khoản")
        if user.status == "PENDING":
            raise ProblemException(
                status=409,
                code="USER_NOT_ACTIVE",
                title="Tài khoản đang chờ xác nhận",
                detail="Xác nhận tài khoản trước rồi mới đổi số.",
            )
        return user, True

    def request_phone_change(
        self,
        scope: DataScope,
        user_id: uuid.UUID,
        new_phone: str,
        reason: str,
        *,
        replace_pending: bool = False,
    ) -> dict[str, Any]:
        user, _ = self._phone_change_target(scope, user_id)
        normalized = require_valid_vn_phone(new_phone)
        if user.pending_phone and not replace_pending:
            raise ProblemException(
                status=409,
                code="PHONE_CHANGE_EXISTS",
                title="Đang có đề nghị đổi số chờ xác nhận",
                detail="Tài khoản đang có đề nghị đổi số chờ xác nhận.",
            )
        if self.repo.get_user_by_phone(normalized):
            raise phone_exists()
        self.repo.update_user_fields(
            user.id,
            {
                "pending_phone": normalized,
                "pending_phone_by": scope.user_id,
                "pending_phone_requested_at": datetime.now(timezone.utc),
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_PHONE_CHANGE_REQUEST",
            entity="users",
            entity_id=user.id,
            after={"pending_phone": mask_phone(normalized)},
            reason=reason,
        )
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return serialize_user(updated)

    def confirm_phone_change(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user, privileged = self._phone_change_target(scope, user_id, answering=True)
        # Số do IT đề nghị lúc người này còn là nhân viên không được Admin xác nhận thay
        if privileged and user.pending_phone and not self.repo.has_role(user.pending_phone_by, "ADMIN"):
            raise ProblemException(
                status=409,
                code="PHONE_CHANGE_STALE",
                title="Đề nghị không còn dùng được",
                detail="Đề nghị đổi số này không do Admin lập; từ chối rồi đề nghị lại.",
            )
        if not user.pending_phone:
            raise ProblemException(
                status=400,
                code="NO_PENDING_PHONE",
                title="Không có yêu cầu đổi số",
                detail="Tài khoản không có số điện thoại chờ xác nhận.",
            )
        forbid_self_approval(user.pending_phone_by, scope.user_id)
        old_phone = user.phone
        try:
            self.repo.update_user_fields(
                user.id,
                {
                    "phone": user.pending_phone,
                    "pending_phone": None,
                    "pending_phone_by": None,
                    "pending_phone_requested_at": None,
                },
            )
        except IntegrityError as exc:  # số vừa bị người khác đăng ký trong lúc chờ xác nhận
            raise phone_exists() from exc
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_PHONE_CHANGE_CONFIRM",
            entity="users",
            entity_id=user.id,
            before={"phone": mask_phone(old_phone)},
            after={"phone": mask_phone(user.pending_phone)},
        )
        if privileged:
            # Đăng nhập Web Admin dựa vào OTP gửi tới số: đổi số thì đăng xuất mọi phiên
            self.repo.revoke_all_user_sessions(user.id, scope.user_id)
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return serialize_user(updated)

    def offboard_user(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        forbid_self_action(scope.user_id, user_id, "cho nghỉ việc")
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        assert_unit_staff(scope, user)
        blocker = self.repo.has_open_shift_or_unreconciled_or_pos_session(user.id)
        if blocker:
            raise ProblemException(
                status=409,
                code="OFFBOARD_BLOCKED",
                title="Chưa thể cho nghỉ việc",
                detail=blocker,
            )
        self.repo.revoke_all_user_sessions(user.id, scope.user_id)
        self.repo.remove_staff_roles(user.id)
        self.repo.cancel_future_shift_assignments(user.id)
        self.repo.update_user_fields(
            user.id,
            {"company_id": None, "pending_phone": None, "pending_phone_by": None, "pending_phone_requested_at": None},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_OFFBOARD",
            entity="users",
            entity_id=user.id,
            reason=reason,
        )
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return serialize_user(updated)

    # ---------------- Phiên đang mở ----------------
    def list_sessions(self, scope: DataScope) -> list[dict[str, Any]]:
        sessions = self.repo.list_active_sessions(scope)
        count_by_user: dict[uuid.UUID, int] = {}
        for s in sessions:
            count_by_user[s.user_id] = count_by_user.get(s.user_id, 0) + 1
        result: list[dict[str, Any]] = []
        for s in sessions:
            u = self.repo.get_user_by_id_raw(s.user_id)
            if not u:
                continue
            result.append(serialize_session(s, u, multi_device=count_by_user.get(s.user_id, 0) >= 2))
        return result

    def revoke_session_remote(self, scope: DataScope, session_id: uuid.UUID, reason: str) -> dict[str, Any]:
        session = self.repo.get_session_by_id(session_id)
        if not session:
            raise not_found("Phiên")
        target_user = self.repo.get_user_by_id_raw(session.user_id)
        if not target_user:
            raise not_found("Phiên")
        if scope.has_role("ADMIN"):
            if not ({r.role for r in target_user.roles} & {"MANAGER", "IT", "ADMIN"}):
                raise not_found("Phiên")
        else:
            assert_company_access(scope, target_user.company_id, "Phiên")
            if not ({r.role for r in target_user.roles} & {"CREW", "CASHIER"}):
                raise not_found("Phiên")
        self.repo.revoke_session(session.id, scope.user_id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SESSION_REVOKE_REMOTE",
            entity="sessions",
            entity_id=session.id,
            reason=reason,
        )
        return {"status": "revoked", "session_id": str(session.id)}

    # ---------------- Thông báo (dùng chung cho các gói sau) ----------------
    def create_notification(
        self,
        *,
        user_id: uuid.UUID,
        kind: str,
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
    ) -> uuid.UUID:
        return self.repo.create_notification(
            notification_id=uuid.uuid4(),
            user_id=user_id,
            kind=kind,
            title=title,
            body=body,
            data=data,
        )
