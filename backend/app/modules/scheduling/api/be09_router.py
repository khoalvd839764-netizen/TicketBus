from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    CreatePayRateBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    MarkAbsentBody,
    MoveShiftTripsBody,
    ReplaceShiftBody,
    ReviewAbsenceBody,
    UpdateOpsSettingsBody,
)

router = APIRouter(prefix="/api/v1/admin", tags=["be09-scheduling"])


# ---------- Timetables ----------
@router.get("/timetables")
def list_timetables(
    route_id: uuid.UUID | None = Query(default=None),
    day_type: str | None = Query(default=None),
    direction: str | None = Query(default=None),
    on_date: date | None = Query(default=None),
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_timetables(route_id=route_id, day_type=day_type, direction=direction, on_date=on_date)


@router.post("/timetables", status_code=201)
def create_timetable(
    body: CreateTimetableBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).create_timetable(scope, body)


@router.get("/timetables/{timetable_id}/trips")
def list_timetable_trips(
    timetable_id: uuid.UUID,
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_timetable_trips(timetable_id)


@router.post("/timetables/{timetable_id}/generate-trips")
def generate_timetable_trips(
    timetable_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).regenerate_timetable_trips(scope, timetable_id)


# ---------- Shift Generation & Assignment ----------
@router.post("/assignments/generate-shifts", status_code=201)
def generate_shifts(
    body: GenerateShiftsBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).generate_shifts_from_timetable(scope, body)


@router.post("/assignments/{assignment_id}/trips")
def move_shift_trips(
    assignment_id: uuid.UUID,
    body: MoveShiftTripsBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).move_shift_trips(scope, assignment_id, body)


@router.put("/assignments/{assignment_id}/assign")
def assign_shift(
    assignment_id: uuid.UUID,
    body: AssignShiftBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).assign_shift(scope, assignment_id, body)


# ---------- Dispatch Today ----------
@router.get("/dispatch/today")
def dispatch_today(
    work_date: date | None = Query(default=None, alias="date"),
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).dispatch_today(scope, work_date=work_date, company_id=company_id)


@router.post("/dispatch/{assignment_id}/mark-absent")
def mark_absent(
    assignment_id: uuid.UUID,
    body: MarkAbsentBody = MarkAbsentBody(),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).mark_absent(scope, assignment_id, body.reason)


@router.get("/dispatch/{assignment_id}/replacements")
def list_replacements(
    assignment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_replacements(scope, assignment_id)


@router.post("/dispatch/{assignment_id}/replace")
def replace_shift(
    assignment_id: uuid.UUID,
    body: ReplaceShiftBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).replace_shift_staff(scope, assignment_id, body)


@router.post("/dispatch/{assignment_id}/swap-vehicle")
def swap_shift_vehicle(
    assignment_id: uuid.UUID,
    body: dict[str, Any],
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """BUG-011: Đổi xe cho ca chưa mở (xe hỏng), cả tổ cùng xe đi theo."""
    return Be09Service(db).swap_vehicle(
        scope,
        assignment_id,
        vehicle_plate=str(body.get("vehicle_plate") or ""),
        reason=str(body.get("reason") or ""),
    )


# ---------- Absences ----------
@router.get("/absences")
def list_absences(
    status: str | None = Query(default=None),
    company_id: uuid.UUID | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_absences(scope, status=status, company_id=company_id, cursor=cursor, limit=limit)


@router.post("/absences/{absence_id}/review")
def review_absence(
    absence_id: uuid.UUID,
    body: ReviewAbsenceBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).review_absence(scope, absence_id, body)


# ---------- Pay Rates & Payroll ----------
@router.get("/pay-rates")
def list_pay_rates(
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_pay_rates(scope, company_id=company_id)


@router.post("/pay-rates", status_code=201)
def create_pay_rate(
    body: CreatePayRateBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).create_pay_rate(scope, body)


@router.get("/payroll/preview")
def payroll_preview(
    month: str = Query(..., description="YYYY-MM"),
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).payroll_preview(scope, month=month, company_id=company_id)


# ---------- Ops Settings ----------
@router.get("/ops-settings")
def get_ops_settings(
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return {"settings": Be09Service(db).get_ops_settings()}


@router.put("/ops-settings")
def update_ops_settings(
    body: UpdateOpsSettingsBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return {"settings": Be09Service(db).update_ops_settings(scope, body.settings)}
