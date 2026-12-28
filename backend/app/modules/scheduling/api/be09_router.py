from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    ClosePayBonusRuleBody,
    CreatePayAdjustmentBody,
    CreatePayBonusRuleBody,
    CreatePayRateBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    ImportTimetablesCsvBody,
    MarkAbsentBody,
    MoveShiftTripsBody,
    ReplaceShiftBody,
    ReviewAbsenceBody,
    ReviewPayAdjustmentBody,
    UpdateOpsSettingsBody,
    UpdateTimetableBody,
    VoidPayAdjustmentBody,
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


@router.post("/timetables/import-csv")
def import_timetables_csv(
    body: ImportTimetablesCsvBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).import_timetables_csv(scope, body)


@router.patch("/timetables/{timetable_id}")
def update_timetable(
    timetable_id: uuid.UUID,
    body: UpdateTimetableBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).update_timetable(scope, timetable_id, body)


@router.delete("/timetables/{timetable_id}")
def delete_timetable(
    timetable_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).delete_timetable(scope, timetable_id)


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


@router.get("/assignments/{assignment_id}/trips")
def list_shift_trips(
    assignment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_shift_trips(scope, assignment_id)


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


# ---------- Company Routes ----------
@router.get("/company/routes")
def list_company_routes(
    on_date: date | None = Query(default=None, alias="date"),
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_company_routes(scope, on_date=on_date, company_id=company_id)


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


@router.post("/dispatch/{assignment_id}/unmark-absent")
def unmark_absent(
    assignment_id: uuid.UUID,
    body: MarkAbsentBody = MarkAbsentBody(),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).unmark_absent(scope, assignment_id, body.reason)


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


@router.get("/absences/{absence_id}/attachments/{attachment_id}")
def get_absence_attachment(
    absence_id: uuid.UUID,
    attachment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = Be09Service(db).get_absence_attachment(scope, absence_id, attachment_id)
    return Response(
        content=data,
        media_type=media,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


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


@router.get("/pay-bonus-rules")
def list_pay_bonus_rules(
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_pay_bonus_rules(scope, company_id=company_id)


@router.post("/pay-bonus-rules", status_code=201)
def create_pay_bonus_rule(
    body: CreatePayBonusRuleBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).create_pay_bonus_rule(scope, body)


@router.post("/pay-bonus-rules/{rule_id}/close")
def close_pay_bonus_rule(
    rule_id: uuid.UUID,
    body: ClosePayBonusRuleBody = ClosePayBonusRuleBody(),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).close_pay_bonus_rule(scope, rule_id, body)


@router.get("/pay-adjustments")
def list_pay_adjustments(
    month: str | None = Query(default=None),
    status: str | None = Query(default=None),
    user_id: uuid.UUID | None = Query(default=None),
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).list_pay_adjustments(
        scope, month=month, status=status, user_id=user_id, company_id=company_id
    )


@router.post("/pay-adjustments", status_code=201)
def create_pay_adjustment(
    body: CreatePayAdjustmentBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).create_pay_adjustment(scope, body)


@router.post("/pay-adjustments/{adjustment_id}/review")
def review_pay_adjustment(
    adjustment_id: uuid.UUID,
    body: ReviewPayAdjustmentBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).review_pay_adjustment(scope, adjustment_id, body)


@router.post("/pay-adjustments/{adjustment_id}/withdraw")
def withdraw_pay_adjustment(
    adjustment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).withdraw_pay_adjustment(scope, adjustment_id)


@router.post("/pay-adjustments/{adjustment_id}/void")
def void_pay_adjustment(
    adjustment_id: uuid.UUID,
    body: VoidPayAdjustmentBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be09Service(db).void_pay_adjustment(scope, adjustment_id, body)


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
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return {"settings": Be09Service(db).update_ops_settings(scope, body.settings)}
