from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.identity.application.support_service import SupportTicketService

router = APIRouter(prefix="/api/v1/admin/support-tickets", tags=["be09-support"])


class CreateAdminSupportTicketBody(BaseModel):
    kind: Literal["ACCOUNT", "DEVICE", "NETWORK", "OTHER"]
    description: str = Field(min_length=1, max_length=2000)
    device_id: uuid.UUID | None = None
    for_user_id: uuid.UUID | None = None


class UpdateSupportTicketBody(BaseModel):
    status: Literal["IN_PROGRESS", "WAITING_MANAGER", "RESOLVED"]
    resolution: str | None = Field(default=None, max_length=2000)
    new_phone: str | None = Field(default=None, max_length=20)


class SupportTicketActionBody(BaseModel):
    action: Literal["SEND_RESET_LINK", "UNLOCK", "APPROVE_DEVICE", "REVOKE_DEVICE"]
    device_id: uuid.UUID | None = None
    reason: str | None = Field(default=None, max_length=500)
    name: str | None = Field(default=None, max_length=100)


class SupportTicketMessageBody(BaseModel):
    body: str = Field(min_length=1, max_length=1000)
    images_base64: list[str] | None = Field(default=None, max_length=5)


class ReopenSupportTicketBody(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


@router.get("")
def list_support_tickets(
    status: str | None = Query(default=None),
    company_id: uuid.UUID | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SupportTicketService(db).list_tickets(
        scope, status=status, company_id=company_id, cursor=cursor, limit=limit
    )


@router.post("", status_code=201)
def create_support_ticket(
    body: CreateAdminSupportTicketBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "IT")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SupportTicketService(db).create_ticket(
        scope,
        kind=body.kind,
        description=body.description,
        device_id=body.device_id,
        for_user_id=body.for_user_id,
    )


@router.get("/{ticket_id}")
def get_support_ticket(
    ticket_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY", "MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SupportTicketService(db).get_ticket(scope, ticket_id)


@router.post("/{ticket_id}/update")
def update_support_ticket(
    ticket_id: uuid.UUID,
    body: UpdateSupportTicketBody,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SupportTicketService(db).update_ticket(
        scope,
        ticket_id,
        status=body.status,
        resolution=body.resolution,
        new_phone=body.new_phone,
    )


@router.post("/{ticket_id}/actions")
def run_support_ticket_action(
    ticket_id: uuid.UUID,
    body: SupportTicketActionBody,
    scope: DataScope = Depends(require_roles("IT")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SupportTicketService(db).run_action(
        scope, ticket_id, action=body.action, device_id=body.device_id, reason=body.reason, name=body.name
    )


@router.post("/{ticket_id}/messages", status_code=201)
def post_support_ticket_message(
    ticket_id: uuid.UUID,
    body: SupportTicketMessageBody,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SupportTicketService(db).post_message(
        scope, ticket_id, body.body, images_base64=body.images_base64
    )


@router.get("/{ticket_id}/attachments/{attachment_id}")
def get_support_ticket_attachment(
    ticket_id: uuid.UUID,
    attachment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("IT", "MANAGER:COMPANY", "MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = SupportTicketService(db).get_attachment(scope, ticket_id, attachment_id)
    return Response(
        content=data,
        media_type=media,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/{ticket_id}/reopen")
def reopen_support_ticket(
    ticket_id: uuid.UUID,
    body: ReopenSupportTicketBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return SupportTicketService(db).reopen_ticket(scope, ticket_id, body.reason)
