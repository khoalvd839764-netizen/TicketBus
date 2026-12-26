from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    DataScope,
    ExitReaderScope,
    public_endpoint,
    require_exit_reader_scope,
    require_roles,
)
from app.modules.identity.application.device_service import DeviceService
from app.modules.pos_ops.application.exit_reader_service import ExitReaderService
from app.modules.pos_ops.domain.exit_reader_models import (
    AssignVehicleRequest,
    ExitReaderAuthRequest,
    ExitReaderPositionRequest,
    ExitReaderSyncRequest,
    ExitReaderTapRequest,
)

router = APIRouter(tags=["exit_reader"])


class ExitReaderChallengeBody(BaseModel):
    public_key: str = Field(min_length=16, max_length=4096)


@router.post("/api/v1/pos/exit-reader/challenge")
@public_endpoint
def exit_reader_challenge(
    body: ExitReaderChallengeBody,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return DeviceService(db).create_challenge(client="exit_reader", public_key=body.public_key)


@router.put("/api/v1/admin/devices/{device_id}/assign-vehicle")
def assign_exit_reader_vehicle(
    device_id: uuid.UUID,
    body: AssignVehicleRequest,
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitReaderService(db).assign_vehicle(scope, device_id, body)


@router.post("/api/v1/pos/exit-reader/auth")
@public_endpoint
def exit_reader_auth(
    body: ExitReaderAuthRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitReaderService(db).auth(body)


@router.get("/api/v1/pos/exit-reader/schedule")
def exit_reader_schedule(
    scope: ExitReaderScope = Depends(require_exit_reader_scope()),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitReaderService(db).get_schedule(scope)


@router.post("/api/v1/pos/exit-reader/tap")
def exit_reader_tap(
    body: ExitReaderTapRequest,
    scope: ExitReaderScope = Depends(require_exit_reader_scope()),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitReaderService(db).tap(scope, body)


@router.post("/api/v1/pos/exit-reader/sync")
def exit_reader_sync(
    body: ExitReaderSyncRequest,
    scope: ExitReaderScope = Depends(require_exit_reader_scope()),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitReaderService(db).sync(scope, body)


@router.post("/api/v1/pos/exit-reader/positions")
def exit_reader_position(
    body: ExitReaderPositionRequest,
    scope: ExitReaderScope = Depends(require_exit_reader_scope()),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitReaderService(db).submit_position(scope, body)
