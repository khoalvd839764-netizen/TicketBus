from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    DataScope,
    public_endpoint,
    require_authenticated,
    require_roles,
)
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


class RefreshBody(BaseModel):
    refresh_token: str = Field(min_length=10)


class PasswordResetConfirmBody(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    challenge_id: uuid.UUID
    code: str = Field(min_length=4, max_length=10)
    new_password: str = Field(min_length=8, max_length=200)


class RoleInput(BaseModel):
    role: Literal["PASSENGER", "CREW", "CASHIER", "MANAGER", "IT", "ADMIN"]
    scope: Literal["COMPANY", "CENTER"] | None = None


class CreateUserBody(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    username: str | None = None
    password: str | None = None
    full_name: str | None = None
    company_id: uuid.UUID | None = None
    roles: list[RoleInput]


class ReasonBody(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


class PhoneChangeBody(BaseModel):
    new_phone: str = Field(min_length=8, max_length=20)
    reason: str = Field(min_length=1, max_length=500)


# ---------- Passenger Auth ----------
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


# ---------- Staff / Admin Login, Refresh, Logout ----------
@router.post("/{client}/auth/login")
@public_endpoint
def staff_login(
    client: Literal["pos", "counter", "staff", "admin"],
    body: StaffLoginBody,
    db: Session = Depends(get_db),
):
    return IdentityService(db).staff_login(
        client=client,
        username=body.username,
        password=body.password,
        otp_code=body.otp_code,
        challenge_id=body.challenge_id,
        device_label=body.device_label,
    )


@router.post("/{client}/auth/refresh")
@public_endpoint
def refresh_token(
    client: Literal["passenger", "pos", "counter", "staff", "admin"],
    body: RefreshBody,
    db: Session = Depends(get_db),
):
    return IdentityService(db).refresh_session(client=client, refresh_token=body.refresh_token)


@router.post("/{client}/auth/logout")
def logout(
    client: Literal["passenger", "pos", "counter", "staff", "admin"],
    scope: DataScope = Depends(require_authenticated()),
    db: Session = Depends(get_db),
):
    _ = client
    IdentityService(db).logout(scope)
    return {"status": "ok"}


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


# ---------- Users (RBAC theo 03-rbac/README.md) ----------
@router.get("/admin/users")
def list_users(
    limit: int = Query(default=50, ge=1, le=200),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    return {"items": IdentityService(db).list_users(scope, limit=limit)}


@router.get("/admin/users/{user_id}")
def get_user(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER", "MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).get_user(scope, user_id)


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
        password=body.password,
        full_name=body.full_name,
        company_id=body.company_id,
        roles=[r.model_dump() for r in body.roles],
    )


@router.post("/admin/users/{user_id}/confirm")
def confirm_user(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).confirm_user(scope, user_id)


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


@router.post("/admin/users/{user_id}/phone-change")
def request_phone_change(
    user_id: uuid.UUID,
    body: PhoneChangeBody,
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).request_phone_change(scope, user_id, body.new_phone, body.reason)


@router.post("/admin/users/{user_id}/confirm-phone-change")
def confirm_phone_change(
    user_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).confirm_phone_change(scope, user_id)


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
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return {"items": IdentityService(db).list_sessions(scope)}


@router.post("/admin/sessions/{session_id}/revoke")
def revoke_session(
    session_id: uuid.UUID,
    body: ReasonBody,
    scope: DataScope = Depends(require_roles("ADMIN", "IT")),
    db: Session = Depends(get_db),
):
    return IdentityService(db).revoke_session_remote(scope, session_id, body.reason)
