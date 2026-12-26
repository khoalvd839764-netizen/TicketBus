from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.pos_ops.application.incident_service import IncidentService
from app.modules.pos_ops.domain.incident_models import (
    IncidentKind,
    RaiseIncidentRequest,
    ResolveIncidentRequest,
    UpdateIncidentRequest,
)

router = APIRouter(tags=["incidents"])
_MANAGER_ROLES = ("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")
_MANAGER = require_roles(*_MANAGER_ROLES)
_VIEWER = require_roles(*_MANAGER_ROLES, "ADMIN")  # Admin chỉ xem, không nhận hay đóng


@router.post("/api/v1/pos/incidents")
def raise_incident(
    body: RaiseIncidentRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return IncidentService(db).raise_incident(scope, body)


@router.post("/api/v1/pos/incidents/{incident_id}")
def update_incident(
    incident_id: uuid.UUID,
    body: UpdateIncidentRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return IncidentService(db).update_from_pos(scope, incident_id, body)


@router.get("/api/v1/pos/incidents/{incident_id}")
def get_incident(
    incident_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return IncidentService(db).get_for_pos(scope, incident_id)


@router.get("/api/v1/admin/incidents/history")
def incident_history(
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    kind: IncidentKind | None = None,
    cursor: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    scope: DataScope = Depends(_VIEWER),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return IncidentService(db).list_history(
        scope, from_date=from_date, to_date=to_date, kind=kind, cursor=cursor, limit=limit
    )


@router.get("/api/v1/admin/incidents")
def list_incidents(scope: DataScope = Depends(_VIEWER), db: Session = Depends(get_db)) -> dict[str, Any]:
    return IncidentService(db).list_open(scope)


@router.post("/api/v1/admin/incidents/{incident_id}/ack")
def ack_incident(
    incident_id: uuid.UUID, scope: DataScope = Depends(_MANAGER), db: Session = Depends(get_db)
) -> dict[str, Any]:
    return IncidentService(db).acknowledge(scope, incident_id)


@router.post("/api/v1/admin/incidents/{incident_id}/resolve")
def resolve_incident(
    incident_id: uuid.UUID,
    body: ResolveIncidentRequest,
    scope: DataScope = Depends(_MANAGER),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return IncidentService(db).resolve(scope, incident_id, body.note, false_alarm=body.false_alarm)
