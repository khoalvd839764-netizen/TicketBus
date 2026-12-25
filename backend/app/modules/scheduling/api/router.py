from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.scheduling.application.service import SchedulingService
from app.modules.scheduling.domain.models import CreateAssignmentRequest

router = APIRouter(prefix="/api/v1/admin/assignments", tags=["scheduling"])


@router.get("")
def list_admin_assignments(
    week_start: date | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SchedulingService(db).list_admin_assignments(scope, week_start=week_start, cursor=cursor, limit=limit)


@router.post("")
def create_admin_assignment(
    body: CreateAssignmentRequest,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SchedulingService(db).create_admin_assignment(scope, body)


@router.post("/{assignment_id}/cancel")
def cancel_admin_assignment(
    assignment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SchedulingService(db).cancel_admin_assignment(scope, assignment_id)
