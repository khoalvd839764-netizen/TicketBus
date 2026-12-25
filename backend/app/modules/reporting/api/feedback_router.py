from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.reporting.application.feedback_service import FeedbackService
from app.modules.reporting.domain.feedback_models import CreateFeedbackBody, ReplyFeedbackBody

router = APIRouter(tags=["feedback"])


@router.get("/api/v1/passenger/feedback")
def list_my_feedback(
    scope: DataScope = Depends(require_roles("PASSENGER")), db: Session = Depends(get_db)
) -> dict[str, Any]:
    return FeedbackService(db).list_mine(scope)


@router.post("/api/v1/passenger/feedback", status_code=201)
def create_feedback(
    body: CreateFeedbackBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FeedbackService(db).create(scope, body)


@router.get("/api/v1/admin/feedback")
def list_feedback(
    status: Literal["OPEN", "ANSWERED"] | None = Query(default=None),
    cursor: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FeedbackService(db).list_staff(scope, status=status, offset=cursor, limit=limit)


@router.post("/api/v1/admin/feedback/{feedback_id}/reply")
def reply_feedback(
    feedback_id: uuid.UUID,
    body: ReplyFeedbackBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FeedbackService(db).reply(scope, feedback_id, body.reply)
