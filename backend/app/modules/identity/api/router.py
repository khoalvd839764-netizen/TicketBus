from __future__ import annotations

import re
import uuid
from datetime import date, datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Cookie, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.client_ip import extract_client_ip
from app.core.config import get_settings
from app.core.database import get_db
from app.core.errors import ProblemException
from app.core.security import (
    DataScope,
    public_endpoint,
    require_authenticated,
    require_roles,
)
from app.modules.identity.application.admin_extra_service import AdminExtraService
from app.modules.identity.application.device_service import DeviceService
from app.modules.identity.application.service import IdentityService

router = APIRouter(prefix="/api/v1", tags=["identity"])


class OtpRequestBody(BaseModel):
    phone: str = Field(min_length=8, max_length=20)


class OtpVerifyBody(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    challenge_id: uuid.UUID
    code: str = Field(min_length=4, max_length=10)
    device_label: str | None = None


class StaffLoginBody(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=200)
    otp_code: str | None = None
    challenge_id: uuid.UUID | None = None
    device_label: str | None = None
    remember_browser: bool = False


class DeviceProofBody(BaseModel):
    public_key: str = Field(min_length=16, max_length=4096)
    challenge_id: uuid.UUID
    signature: str = Field(min_length=16, max_length=2048)


class DeviceChallengeBody(BaseModel):
    public_key: str = Field(min_length=16, max_length=4096)


class OtpProofBody(BaseModel):
    challenge_id: uuid.UUID
    code: str = Field(min_length=4, max_length=10)


class RegisterPassengerDeviceBody(DeviceProofBody):
    device_label: str = Field(default="Điện thoại khách", max_length=120)
    change: OtpProofBody | None = None


class PosLoginBody(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=200)
    device: DeviceProofBody
    device_name: str | None = Field(default=None, max_length=120)
    # Chỉ IT đơn vị dùng khi chuẩn bị máy; app cũ không gửi thì là POS
    device_kind: Literal["POS", "EXIT_READER"] | None = None
    vehicle_plate: str | None = Field(default=None, max_length=32)


class ApproveDeviceItem(BaseModel):
    device_id: uuid.UUID
    name: str = Field(min_length=1, max_length=120)


class ApproveDevicesBody(BaseModel):
    items: list[ApproveDeviceItem] = Field(min_length=1, max_length=50)
    emergency_reason: str | None = Field(default=None, max_length=500)


class RefreshBody(BaseModel):
    refresh_token: str = ""  # Web Admin để trống, token nằm trong cookie


class PasswordResetConfirmBody(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    challenge_id: uuid.UUID
    code: str = Field(min_length=4, max_length=10)
    new_password: str = Field(min_length=8, max_length=200)


class ChangePasswordBody(BaseModel):
    old_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


class UpdatePassengerMeBody(BaseModel):
    full_name: str = Field(min_length=1, max_length=200)


class RoleInput(BaseModel):
    role: Literal["PASSENGER", "CREW", "CASHIER", "MANAGER", "IT", "ADMIN"]
    scope: Literal["COMPANY", "CENTER_OPS", "CENTER_CARE"] | None = None


class CreateUserBody(BaseModel):
    model_config = {"extra": "forbid"}

    phone: str = Field(min_length=1, max_length=20)
    username: str | None = None
    full_name: str | None = None
    company_id: uuid.UUID | None = None
    roles: list[RoleInput]


class UpdateUserBody(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=200)
    roles: list[RoleInput] | None = None


class EkycVerifyBody(BaseModel):
    cccd_number: str = Field(pattern=r"^[0-9]{12}$")
    birth_year: int
    birth_date: date | None = None
    full_name: str | None = Field(default=None, max_length=200)
    hometown: str | None = Field(default=None, max_length=300)
    qr_verified: bool = False
    cccd_front_base64: str | None = Field(default=None, max_length=8_000_000)
    cccd_back_base64: str | None = Field(default=None, max_length=8_000_000)
    selfie_base64: str | None = Field(default=None, max_length=8_000_000)


class ConcessionApplicationBody(BaseModel):
    school: str = Field(min_length=1, max_length=200)
    school_year: str = Field(min_length=1, max_length=20)
    # Chặn sớm chuỗi quá lớn; dung lượng ảnh thật kiểm sau khi giải mã
    document_base64: str = Field(min_length=1, max_length=8_000_000)
    cccd_document_base64: str | None = Field(default=None, max_length=8_000_000)


class ConcessionReviewBody(BaseModel):
    decision: str
    reject_reason: str | None = Field(default=None, max_length=1000)


class ChildPassBody(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    birth_date: date


class ApproveEkycBody(BaseModel):
    # Lần nộp người duyệt đã xem; khách gửi lại giữa chừng thì từ chối duyệt
    submitted_at: datetime | None = None


class ReasonBody(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


class PhoneChangeBody(BaseModel):
    new_phone: str = Field(min_length=1, max_length=20)
    reason: str = Field(min_length=1, max_length=500)
    replace_pending: bool = False


class SelfPhoneChangeOtpBody(BaseModel):
    new_phone: str = Field(min_length=1, max_length=20)


class SelfPhoneChangeConfirmBody(BaseModel):
    new_phone: str = Field(min_length=1, max_length=20)
    challenge_id: uuid.UUID
    code: str = Field(min_length=4, max_length=10)
    reason: str = Field(default="Admin tự đổi số điện thoại", min_length=1, max_length=500)


class ReportWrongCompanyBody(BaseModel):
    claimed_company_id: uuid.UUID


# ---------- Passenger Auth & Devices ----------
@router.post("/passenger/auth/otp/request")
@public_endpoint
def passenger_otp_request(body: OtpRequestBody, db: Session = Depends(get_db)):
    return IdentityService(db).request_passenger_otp(body.phone)


@router.post("/passenger/auth/otp/verify")
@public_endpoint
def passenger_otp_verify(body: OtpVerifyBody, db: Session = Depends(get_db)):
    return IdentityService(db).verify_passenger_otp(
        phone=body.phone,
        challenge_id=body.challenge_id,
        code=body.code,
        device_label=body.device_label,
    )


@router.get("/passenger/me")
def passenger_me(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).get_passenger_me(scope)


@router.patch("/passenger/me")
def update_passenger_me(
    body: UpdatePassengerMeBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).update_passenger_me(scope, body.full_name)


@router.post("/passenger/devices/challenge")
def passenger_device_challenge(
    body: DeviceChallengeBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).create_challenge(
        client="passenger",
        public_key=body.public_key,
        user_id=scope.user_id,
    )


@router.post("/passenger/devices/change-otp")
def passenger_device_change_otp(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).request_passenger_device_change_otp(scope)


@router.post("/passenger/devices")
def passenger_device_register(
    body: RegisterPassengerDeviceBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).register_passenger_device(
        scope,
        public_key=body.public_key,
        challenge_id=body.challenge_id,
        signature=body.signature,
        device_label=body.device_label,
        change_otp_challenge_id=body.change.challenge_id if body.change else None,
        change_otp_code=body.change.code if body.change else None,
    )


# ---------- POS Devices & Login ----------
@router.post("/pos/devices/challenge")
@public_endpoint
def pos_device_challenge(body: DeviceChallengeBody, db: Session = Depends(get_db)):
    return DeviceService(db).create_challenge(
        client="pos",
        public_key=body.public_key,
        user_id=None,
    )


@router.post("/pos/auth/login")
@public_endpoint
def pos_login(body: PosLoginBody, request: Request, db: Session = Depends(get_db)):
    return DeviceService(db).pos_login(
        username=body.username,
        password=body.password,
        public_key=body.device.public_key,
        challenge_id=body.device.challenge_id,
        signature=body.device.signature,
        device_name=body.device_name,
        device_kind=body.device_kind,
        vehicle_plate=body.vehicle_plate,
        ip_address=extract_client_ip(request),
    )


@router.post("/pos/devices/enrollments/{enrollment_id}/claim")
@public_endpoint
def pos_enrollment_claim(
    enrollment_id: uuid.UUID,
    body: DeviceProofBody,
    db: Session = Depends(get_db),
):
    return DeviceService(db).claim_pos_enrollment(
        enrollment_id=enrollment_id,
        public_key=body.public_key,
        challenge_id=body.challenge_id,
        signature=body.signature,
    )


# ---------- Staff / Admin Login, Refresh, Logout ----------
ADMIN_REFRESH_COOKIE = "tb_admin_refresh"
ADMIN_COOKIE_PATH = "/api/v1/admin/auth"
ADMIN_TRUSTED_COOKIE = "tb_admin_trusted"
ADMIN_TRUSTED_COOKIE_PATH = "/api/v1/admin/auth/login"
_TRUSTED_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{32,128}$")


def _parse_trusted_tokens(raw: str | None) -> list[str]:
    if not raw or len(raw) > 4096:
        return []
    seen: list[str] = []
    for part in raw.split("."):
        if _TRUSTED_TOKEN_RE.match(part) and part not in seen:
            seen.append(part)
    return seen[-10:]


def _set_trusted_browser_cookie(response: Response, cookie_value: str) -> None:
    """Cookie riêng chỉ gửi tới /api/v1/admin/auth/login để nhớ nhiều tài khoản trên cùng trình duyệt."""
    settings = get_settings()
    response.set_cookie(
        ADMIN_TRUSTED_COOKIE,
        cookie_value,
        max_age=settings.trusted_browser_ttl_seconds,
        path=ADMIN_TRUSTED_COOKIE_PATH,
        httponly=True,
        samesite="strict",
        secure=settings.app_env.strip().lower() != "dev",
    )


def _move_refresh_to_cookie(response: Response, client: str, res: dict[str, Any]) -> dict[str, Any]:
    """Web Admin: refresh token chỉ nằm trong cookie HttpOnly, JavaScript không đọc được."""
    if client != "admin" or not res.get("refresh_token"):
        return res
    expires_at = datetime.fromisoformat(res["session"]["expires_at"])
    response.set_cookie(
        ADMIN_REFRESH_COOKIE,
        res["refresh_token"],
        max_age=max(0, int((expires_at - datetime.now(timezone.utc)).total_seconds())),
        path=ADMIN_COOKIE_PATH,
        httponly=True,
        samesite="strict",
        secure=get_settings().app_env.strip().lower() != "dev",
    )
    return {**res, "refresh_token": ""}


@router.post("/{client}/auth/login")
@public_endpoint
def staff_login(
    client: Literal["staff", "admin"],
    body: StaffLoginBody,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    admin_trusted: str | None = Cookie(default=None, alias=ADMIN_TRUSTED_COOKIE),
):
    trusted_cookie_out: list[str] = []
    res = IdentityService(db).staff_login(
        client=client,
        username=body.username,
        password=body.password,
        otp_code=body.otp_code,
        challenge_id=body.challenge_id,
        device_label=body.device_label,
        ip_address=extract_client_ip(request),
        trusted_tokens=_parse_trusted_tokens(admin_trusted) if client == "admin" else None,
        remember_browser=body.remember_browser if client == "admin" else False,
        trusted_cookie_out=trusted_cookie_out if client == "admin" else None,
    )
    if client == "admin" and trusted_cookie_out:
        _set_trusted_browser_cookie(response, trusted_cookie_out[0])
    return _move_refresh_to_cookie(response, client, res)


@router.get("/admin/auth/trusted-browsers")
def count_trusted_browsers(
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).count_trusted_browsers(scope)


@router.delete("/admin/auth/trusted-browsers")
def forget_trusted_browsers(
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).forget_trusted_browsers(scope)


@router.post("/{client}/auth/refresh")
@public_endpoint
def refresh_token(
    client: Literal["passenger", "pos", "counter", "staff", "admin"],
    body: RefreshBody,
    response: Response,
    db: Session = Depends(get_db),
    admin_refresh: str | None = Cookie(default=None, alias=ADMIN_REFRESH_COOKIE),
):
    token = (admin_refresh or "") if client == "admin" else body.refresh_token
    res = IdentityService(db).refresh_session(client=client, refresh_token=token)
    return _move_refresh_to_cookie(response, client, res)


@router.post("/{client}/auth/logout")
def logout(
    client: Literal["passenger", "pos", "counter", "staff", "admin"],
    response: Response,
    scope: DataScope = Depends(require_authenticated()),
    db: Session = Depends(get_db),
):
    IdentityService(db).logout(scope)
    if client == "admin":
        response.delete_cookie(ADMIN_REFRESH_COOKIE, path=ADMIN_COOKIE_PATH, httponly=True, samesite="strict")
    return {"status": "ok"}


@router.post("/{client}/auth/change-password")
def change_password(
    client: Literal["pos", "counter", "staff", "admin"],
    body: ChangePasswordBody,
    response: Response,
    scope: DataScope = Depends(require_authenticated()),
    db: Session = Depends(get_db),
):
    res = IdentityService(db).change_password(
        scope,
        client=client,
        old_password=body.old_password,
        new_password=body.new_password,
    )
    if client == "admin":
        response.delete_cookie(ADMIN_REFRESH_COOKIE, path=ADMIN_COOKIE_PATH, httponly=True, samesite="strict")
    return res


@router.post("/auth/password-reset/request")
@public_endpoint
def password_reset_request(body: OtpRequestBody, db: Session = Depends(get_db)):
    return IdentityService(db).request_password_reset(body.phone)


@router.post("/auth/password-reset/confirm")
@public_endpoint
def password_reset_confirm(body: PasswordResetConfirmBody, db: Session = Depends(get_db)):
    return IdentityService(db).confirm_password_reset(
        phone=body.phone,
        challenge_id=body.challenge_id,
        code=body.code,
        new_password=body.new_password,
    )


# ---------- Admin Me & Companies ----------
@router.get("/admin/me")
def admin_me(
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).get_admin_me(scope)


@router.get("/admin/companies")
def list_companies(
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be10_service import Be10Service
    return Be10Service(db).list_companies(scope)


@router.post("/admin/auth/report-wrong-company")
def report_wrong_company(
    body: ReportWrongCompanyBody,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).report_wrong_company(scope, body.claimed_company_id)


# ---------- Users (RBAC theo 03-rbac/README.md) ----------
@router.get("/admin/users")
def list_users(
    q: str | None = Query(default=None),
    status: Literal["PENDING", "ACTIVE", "LOCKED", "DELETED"] | None = Query(default=None),
    company_id: uuid.UUID | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).list_users_enriched(
        scope, q=q, status=status, company_id=company_id, cursor=cursor, limit=limit
    )


@router.get("/admin/users/{user_id}")
def get_user(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).get_user_enriched(scope, user_id)


@router.post("/admin/users", status_code=201)
def create_user(
    body: CreateUserBody,
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).create_user(
        scope,
        phone=body.phone,
        username=body.username,
        full_name=body.full_name,
        company_id=body.company_id,
        roles=[r.model_dump() for r in body.roles],
    )


@router.patch("/admin/users/{user_id}")
def update_user(
    user_id: uuid.UUID,
    body: UpdateUserBody,
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).update_user(
        scope,
        user_id=user_id,
        full_name=body.full_name,
        roles=[r.model_dump() for r in body.roles] if body.roles is not None else None,
    )


@router.post("/admin/users/{user_id}/confirm")
def confirm_user(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).confirm_user(scope, user_id)


@router.post("/admin/users/{user_id}/reject")
def reject_user(
    user_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).reject_user(scope, user_id, body.reason)


@router.post("/admin/me/phone-change/otp")
def request_self_phone_change_otp(
    body: SelfPhoneChangeOtpBody,
    scope: DataScope = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).request_self_phone_change_otp(scope, body.new_phone)


@router.post("/admin/me/phone-change")
def confirm_self_phone_change(
    body: SelfPhoneChangeConfirmBody,
    response: Response,
    scope: DataScope = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    res = IdentityService(db).confirm_self_phone_change(
        scope,
        new_phone=body.new_phone,
        challenge_id=body.challenge_id,
        code=body.code,
        reason=body.reason,
    )
    response.delete_cookie(ADMIN_REFRESH_COOKIE, path=ADMIN_COOKIE_PATH, httponly=True, samesite="strict")
    return res


@router.post("/admin/users/{user_id}/lock")
def lock_user(
    user_id: uuid.UUID,
    body: ReasonBody,
    # Quản lý đơn vị: khóa khẩn cấp, không mở khóa được
    scope: DataScope = Depends(require_roles("ADMIN", "IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).lock_user(scope, user_id, body.reason)


@router.post("/admin/users/{user_id}/unlock")
def unlock_user(
    user_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).unlock_user(scope, user_id, body.reason)


@router.get("/admin/users/{user_id}/login-history")
def get_login_history(
    user_id: uuid.UUID,
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).login_history(scope, user_id, cursor=cursor, limit=limit)


@router.get("/admin/unit-audit-logs")
def list_unit_audit_logs(
    group: Literal["account", "device", "session"] | None = Query(default=None),
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).unit_audit_log(
        scope, group=group, from_date=from_date, to_date=to_date, cursor=cursor, limit=limit
    )


@router.post("/admin/users/{user_id}/password-reset-link")
def send_password_reset_link(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).send_password_reset_link(scope, user_id)


@router.post("/admin/users/{user_id}/resend-activation")
def resend_staff_activation(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).resend_staff_activation(scope, user_id)


@router.post("/admin/users/{user_id}/phone-change")
def request_phone_change(
    user_id: uuid.UUID,
    body: PhoneChangeBody,
    scope: DataScope = Depends(require_roles("IT", "ADMIN")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).request_phone_change(
        scope, user_id, body.new_phone, body.reason, replace_pending=body.replace_pending
    )


@router.post("/admin/users/{user_id}/confirm-phone-change")
def confirm_phone_change(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "ADMIN")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).confirm_phone_change(scope, user_id)


@router.post("/admin/users/{user_id}/reject-phone-change")
def reject_phone_change(
    user_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "ADMIN")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).reject_phone_change(scope, user_id, body.reason)


@router.get("/admin/users/{user_id}/offboard-check")
def offboard_check(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).get_offboard_check(scope, user_id)


@router.post("/admin/users/{user_id}/offboard")
def offboard_user(
    user_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).offboard_user(scope, user_id, body.reason)


# ---------- Sessions ----------
@router.get("/admin/sessions")
def list_sessions(
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return AdminExtraService(db).list_sessions_enriched(scope, cursor=cursor, limit=limit)


@router.post("/admin/sessions/{session_id}/revoke")
def revoke_session(
    session_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).revoke_session_remote(scope, session_id, body.reason)


class DeviceStatusBody(BaseModel):
    app_version: str = Field(min_length=1, max_length=40)
    battery_pct: int | None = Field(default=None, ge=0, le=100)
    pending_count: int = Field(ge=0, le=1_000_000)
    # BUG-028: trường tùy chọn để giữ tương thích với app POS hiện tại
    blacklist_version: int | None = Field(default=None, ge=0)
    device_time_ms: int | None = Field(default=None, ge=0)


@router.post("/pos/device-status")
def report_pos_device_status(
    body: DeviceStatusBody,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).report_status(
        scope,
        app_version=body.app_version,
        battery_pct=body.battery_pct,
        pending_count=body.pending_count,
        blacklist_version=body.blacklist_version,
        device_time_ms=body.device_time_ms,
    )


# ---------- Devices ----------
@router.get("/admin/devices")
def list_admin_devices(
    q: str | None = Query(default=None),
    status: Literal["PENDING", "ACTIVE", "SUSPENDED", "REJECTED", "REVOKED"] | None = Query(default=None),
    kind: Literal["PASSENGER_PHONE", "POS", "EXIT_READER", "COUNTER", "STAFF_PHONE"] | None = Query(default=None),
    company_id: uuid.UUID | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).list_admin_devices(
        scope, q=q, status=status, kind=kind, company_id=company_id, cursor=cursor, limit=limit
    )


@router.get("/admin/devices/{device_id}")
def get_admin_device(
    device_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).get_admin_device(scope, device_id)


@router.get("/admin/devices/{device_id}/history")
def list_admin_device_history(
    device_id: uuid.UUID,
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).list_device_history(scope, device_id, cursor=cursor, limit=limit)


@router.post("/admin/devices/{device_id}/suspend")
def suspend_admin_device(
    device_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).suspend_device(scope, device_id=device_id, reason=body.reason)


@router.post("/admin/devices/{device_id}/unsuspend")
def unsuspend_admin_device(
    device_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).unsuspend_device(scope, device_id=device_id, reason=body.reason)


@router.post("/admin/devices/approve")
def approve_admin_devices(
    body: ApproveDevicesBody,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).approve_devices(
        scope,
        items=[{"device_id": str(i.device_id), "name": i.name} for i in body.items],
        emergency_reason=body.emergency_reason,
    )


@router.post("/admin/devices/{device_id}/reject")
def reject_admin_device(
    device_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).reject_device(scope, device_id=device_id, reason=body.reason)


@router.post("/admin/devices/{device_id}/revoke")
def revoke_admin_device(
    device_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return DeviceService(db).revoke_device(scope, device_id=device_id, reason=body.reason)


# ---------- BE05 bổ sung: xem đủ SĐT có nhật ký ----------
@router.post("/admin/users/{user_id}/reveal-phone")
def reveal_admin_user_phone(
    user_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).reveal_user_phone(scope, user_id, body.reason)


# ---------- BE13: eKYC giả lập, hồ sơ HSSV, mã QR trẻ em, thông báo ----------
@router.post("/passenger/ekyc/verify")
def verify_passenger_ekyc(
    body: EkycVerifyBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).verify_ekyc(
        scope,
        cccd_number=body.cccd_number,
        birth_year=body.birth_year,
        birth_date=body.birth_date,
        full_name=body.full_name,
        hometown=body.hometown,
        qr_verified=body.qr_verified,
        cccd_front_base64=body.cccd_front_base64,
        cccd_back_base64=body.cccd_back_base64,
        selfie_base64=body.selfie_base64,
    )


@router.get("/admin/ekyc-profiles")
def list_admin_ekyc_profiles(
    status: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).list_admin_ekyc_profiles(status=status)


@router.post("/admin/ekyc-profiles/{user_id}/approve")
def approve_admin_ekyc(
    user_id: uuid.UUID,
    body: ApproveEkycBody | None = None,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).approve_ekyc(scope, user_id, submitted_at=body.submitted_at if body else None)


@router.post("/admin/ekyc-profiles/{user_id}/revoke")
def revoke_admin_ekyc(
    user_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).revoke_ekyc(scope, user_id, body.reason)


@router.get("/admin/ekyc-profiles/{user_id}/images/{side}")
def view_admin_ekyc_image(
    user_id: uuid.UUID,
    side: Literal["front", "back"],
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from app.modules.identity.application.be13_service import Be13Service
    data, media = Be13Service(db).get_ekyc_image(scope, user_id, side)
    return Response(content=data, media_type=media, headers={"Cache-Control": "no-store"})


@router.get("/passenger/concession-applications")
def list_passenger_concession_applications(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).list_passenger_applications(scope)


@router.post("/passenger/concession-applications", status_code=201)
def submit_passenger_concession_application(
    body: ConcessionApplicationBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).submit_application(
        scope,
        school=body.school,
        school_year=body.school_year,
        document_base64=body.document_base64,
        cccd_document_base64=body.cccd_document_base64,
    )


@router.get("/passenger/concession-applications/{app_id}/document")
def download_passenger_application_document(
    app_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from app.modules.identity.application.be13_service import Be13Service
    data, media = Be13Service(db).get_application_document(scope, app_id, is_admin=False)
    return Response(content=data, media_type=media)


@router.get("/admin/concession-applications")
def list_admin_concession_applications(
    status: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).list_admin_applications(
        status=status, limit=limit, include_pii=scope.has_role("MANAGER", "CENTER_CARE")
    )


@router.get("/admin/concession-applications/{app_id}")
def get_admin_concession_application(
    app_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).get_admin_application(
        app_id, include_pii=scope.has_role("MANAGER", "CENTER_CARE")
    )


@router.get("/admin/concession-applications/{app_id}/document")
def download_admin_application_document(
    app_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from app.modules.identity.application.be13_service import Be13Service
    data, media = Be13Service(db).get_application_document(scope, app_id, is_admin=True)
    return Response(content=data, media_type=media)


@router.get("/admin/concession-applications/{app_id}/cccd-document")
def download_admin_application_cccd(
    app_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from app.modules.identity.application.be13_service import Be13Service
    data, media = Be13Service(db).get_application_cccd_document(scope, app_id)
    return Response(content=data, media_type=media, headers={"Cache-Control": "no-store"})


@router.post("/admin/concession-applications/{app_id}/review")
def review_admin_concession_application(
    app_id: uuid.UUID,
    body: ConcessionReviewBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).review_application(
        scope,
        app_id,
        decision=body.decision,
        reject_reason=body.reject_reason,
    )


@router.get("/passenger/child-passes")
def list_passenger_child_passes(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).list_child_passes(scope)


@router.post("/passenger/child-passes", status_code=201)
def create_passenger_child_pass(
    body: ChildPassBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).create_child_pass(
        scope,
        display_name=body.display_name,
        birth_date=body.birth_date,
    )


@router.post("/passenger/child-passes/{child_pass_id}/lock")
def lock_passenger_child_pass(
    child_pass_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).lock_child_pass(scope, child_pass_id)


@router.post("/passenger/child-passes/{child_pass_id}/rotate")
def rotate_passenger_child_pass(
    child_pass_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).rotate_child_pass(scope, child_pass_id)


@router.get("/passenger/notifications")
def list_passenger_notifications(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).list_notifications(scope)


@router.post("/passenger/notifications/{notification_id}/read")
def mark_passenger_notification_read(
    notification_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).mark_notification_read(scope, notification_id)


def _staff_app_scope(scope: DataScope = Depends(require_roles("CREW", "CASHIER"))) -> DataScope:
    """Chỉ phiên App Nhân viên; phiên máy soát vé, máy quầy không xem được."""
    if scope.client != "staff":
        raise ProblemException(
            status=403, code="FORBIDDEN", title="Không đủ quyền", detail="Chỉ dùng trên App Nhân viên."
        )
    return scope


@router.get("/staff/notifications")
def list_staff_notifications(
    scope: DataScope = Depends(_staff_app_scope),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).list_notifications(scope, staff=True)


@router.post("/staff/notifications/{notification_id}/read")
def mark_staff_notification_read(
    notification_id: uuid.UUID,
    scope: DataScope = Depends(_staff_app_scope),
    db: Session = Depends(get_db),
):
    from app.modules.identity.application.be13_service import Be13Service
    return Be13Service(db).mark_notification_read(scope, notification_id, staff=True)
