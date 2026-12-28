from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class UserRoleEntity:
    role: str
    scope: str | None = None


@dataclass(frozen=True)
class UserEntity:
    id: uuid.UUID
    phone: str
    username: str | None
    password_hash: str | None
    pending_phone: str | None
    pending_phone_by: uuid.UUID | None
    full_name: str | None
    company_id: uuid.UUID | None
    ekyc_verified: bool
    status: str
    created_by: uuid.UUID | None
    approved_by: uuid.UUID | None
    created_at: datetime
    roles: tuple[UserRoleEntity, ...]


@dataclass(frozen=True)
class SessionEntity:
    id: uuid.UUID
    user_id: uuid.UUID
    device_id: uuid.UUID | None
    client: str
    device_label: str | None
    refresh_hash: bytes | None
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    revoked_at: datetime | None
    revoked_by: uuid.UUID | None
    user_company_id: uuid.UUID | None = None
    user_phone: str | None = None
    user_full_name: str | None = None
    ip_address: object | None = None


def refresh_ttl_for_client(
    client: str,
    *,
    passenger_ttl: int,
    staff_app_ttl: int,
    pos_counter_ttl: int,
    admin_ttl: int,
) -> int:
    if client == "passenger":
        return passenger_ttl
    if client == "staff":
        return staff_app_ttl
    if client in {"pos", "counter"}:
        return pos_counter_ttl
    return admin_ttl
