from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.pos_ops.application.exit_signal_service import ExitSignalService
from app.modules.pos_ops.domain.exit_signal_models import ExitSignalRequest

router = APIRouter(tags=["exit_signals"])


@router.post("/api/v1/passenger/exit-signals")
def create_exit_signal(
    body: ExitSignalRequest,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitSignalService(db).create(scope, body)


@router.get("/api/v1/passenger/exit-signals/{signal_id}")
def get_exit_signal(
    signal_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitSignalService(db).get(scope, signal_id)


@router.get("/api/v1/pos/exit-signals")
def list_pos_exit_signals(
    trip_id: uuid.UUID = Query(),
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ExitSignalService(db).list_for_pos(scope, trip_id)
