from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.pos_ops.application.service import PosOpsService
from app.modules.pos_ops.domain.models import (
    CloseShiftRequest,
    ForceCloseShiftRequest,
    OpenShiftRequest,
    SyncEventsRequest,
)

router = APIRouter(tags=["pos_ops"])


# ---------- POS ----------
@router.get("/api/v1/pos/shifts/assignments")
def list_pos_assignments(
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_pos_assignments(scope)


@router.post("/api/v1/pos/shifts/open")
def open_pos_shift(
    body: OpenShiftRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).open_pos_shift(scope, body)


@router.get("/api/v1/pos/shifts/current")
def get_current_pos_shift(
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_current_pos_shift(scope)


@router.post("/api/v1/pos/events/sync")
def sync_pos_events(
    body: SyncEventsRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).sync_pos_events(scope, body.events)


@router.post("/api/v1/pos/shifts/{shift_id}/close")
def close_pos_shift(
    shift_id: uuid.UUID,
    body: CloseShiftRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).close_pos_shift(scope, shift_id, body)


# ---------- Admin force-close ----------
@router.post("/api/v1/admin/shifts/{shift_id}/force-close")
def force_close_shift(
    shift_id: uuid.UUID,
    body: ForceCloseShiftRequest,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).force_close_shift(scope, shift_id, body)


# ---------- Passenger home, wallet ledger, trip history ----------
@router.get("/api/v1/passenger/home")
def get_passenger_home(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_passenger_home(scope)


@router.get("/api/v1/passenger/wallet/transactions")
def list_passenger_wallet_transactions(
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_passenger_wallet_transactions(scope, cursor=cursor, limit=limit)


@router.get("/api/v1/passenger/trips")
def list_passenger_trips(
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_passenger_trips(scope, cursor=cursor, limit=limit)


@router.get("/api/v1/passenger/trips/{scan_id}")
def get_passenger_trip(
    scan_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_passenger_trip(scope, scan_id)
