from __future__ import annotations

import uuid
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.scheduling.application.staff_service import StaffAppService
from app.modules.scheduling.domain.staff_models import (
    AddStaffTicketNoteRequest,
    CreateStaffAbsenceRequest,
    CreateStaffTicketRequest,
    ReopenStaffTicketRequest,
)

router = APIRouter(prefix="/api/v1/staff", tags=["staff_app"])


@router.get("/me")
def staff_me(
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).get_me(scope)


@router.get("/shifts")
def staff_list_shifts(
    week_start: date | None = Query(default=None),
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).list_shifts(scope, week_start)


@router.get("/trips")
def staff_list_trips(
    month: str = Query(...),
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).list_trips(scope, month)


@router.get("/payroll")
def staff_get_payroll(
    month: str = Query(...),
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).get_payroll(scope, month)


@router.get("/absences")
def staff_list_absences(
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).list_absences(scope)


@router.get("/absences/preview")
def staff_preview_absence(
    from_date: date = Query(...),
    to_date: date = Query(...),
    kind: Literal["ANNUAL", "SICK", "PERSONAL"] = Query(default="ANNUAL"),
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).preview_absence(scope, from_date, to_date, kind)


@router.post("/absences", status_code=201)
def staff_create_absence(
    body: CreateStaffAbsenceRequest,
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).create_absence(scope, body)


@router.post("/absences/{absence_id}/withdraw")
def staff_withdraw_absence(
    absence_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).withdraw_absence(scope, absence_id)


@router.get("/absences/{absence_id}/attachments/{attachment_id}")
def staff_get_absence_attachment(
    absence_id: uuid.UUID,
    attachment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = StaffAppService(db).get_absence_attachment(scope, absence_id, attachment_id)
    return Response(
        content=data,
        media_type=media,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/support-tickets")
def staff_list_support_tickets(
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).list_support_tickets(scope)


@router.post("/support-tickets", status_code=201)
def staff_create_support_ticket(
    body: CreateStaffTicketRequest,
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).create_support_ticket(scope, body)


@router.post("/support-tickets/{ticket_id}/notes")
def staff_add_ticket_note(
    ticket_id: uuid.UUID,
    body: AddStaffTicketNoteRequest,
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).add_ticket_note(scope, ticket_id, body)


@router.post("/support-tickets/{ticket_id}/reopen")
def staff_reopen_support_ticket(
    ticket_id: uuid.UUID,
    body: ReopenStaffTicketRequest,
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return StaffAppService(db).reopen_support_ticket(scope, ticket_id, body)


@router.get("/support-tickets/{ticket_id}/attachments/{attachment_id}")
def staff_get_ticket_attachment(
    ticket_id: uuid.UUID,
    attachment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("CREW", "CASHIER")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = StaffAppService(db).get_ticket_attachment(scope, ticket_id, attachment_id)
    return Response(
        content=data,
        media_type=media,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
