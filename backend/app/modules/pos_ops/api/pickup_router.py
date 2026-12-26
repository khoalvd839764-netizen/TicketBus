from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.pos_ops.application.pickup_service import PickupService
from app.modules.pos_ops.domain.pickup_models import PickupCloseRequest, PickupCreateRequest

router = APIRouter(tags=["pickup_requests"])


@router.post("/api/v1/passenger/pickup-requests")
def create_pickup_request(
    body: PickupCreateRequest,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PickupService(db).create(scope, body)


@router.get("/api/v1/passenger/pickup-requests/{request_id}")
def get_pickup_request(
    request_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PickupService(db).get(scope, request_id)


@router.post("/api/v1/passenger/pickup-requests/{request_id}/close")
def close_pickup_request(
    request_id: uuid.UUID,
    body: PickupCloseRequest,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PickupService(db).close(scope, request_id, body)


@router.get("/api/v1/pos/pickup-requests")
def list_pos_pickup_requests(
    trip_id: uuid.UUID = Query(),
    stop_seq: int = Query(ge=0, le=10_000),
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PickupService(db).list_for_pos(scope, trip_id, stop_seq)
