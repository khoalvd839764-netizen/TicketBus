from __future__ import annotations

import uuid
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.reporting.application.be08_service import Be08Service
from app.modules.reporting.domain.be08_models import (
    CreateChangeRequestBody,
    CreateComplaintBody,
    ExitSuspendBody,
    RejectChangeRequestBody,
    ResolveComplaintBody,
    UpdateChangeRequestBody,
    PayeeAccountBody,
)

router = APIRouter(tags=["be08"])


# ---------- Tài khoản nhận tiền nạp ví ----------
# Đổi tài khoản đi qua yêu cầu thay đổi loại PAYEE bên dưới


@router.get("/api/v1/admin/payee-account")
def get_payee_account(
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).get_payee_account()


@router.post("/api/v1/admin/payee-account/preview")
def preview_payee_qr(
    body: PayeeAccountBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).preview_payee_qr(body.model_dump())


# ---------- Change Requests (Admin & Center Manager) ----------
@router.get("/api/v1/admin/change-requests/meta")
def get_change_request_meta(
    _scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).get_meta()


@router.get("/api/v1/admin/change-requests")
def list_change_requests(
    status: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_change_requests(scope, status=status, kind=kind, cursor=cursor, limit=limit)


@router.post("/api/v1/admin/change-requests", status_code=201)
def create_change_request(
    body: CreateChangeRequestBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).create_change_request(
        scope,
        kind=body.kind,
        target_key=body.target_key,
        company_id=body.company_id,
        after=body.after,
        reason=body.reason,
        decision_no=body.decision_no,
        effective_from=body.effective_from,
        submit=body.submit,
    )


@router.get("/api/v1/admin/change-requests/{cr_id}")
def get_change_request(
    cr_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    service = Be08Service(db)
    service.assert_change_visible(scope, cr_id)
    return service.get_change_request(cr_id)


@router.put("/api/v1/admin/change-requests/{cr_id}")
def update_change_request(
    cr_id: uuid.UUID,
    body: UpdateChangeRequestBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).update_change_request(
        scope,
        cr_id,
        after=body.after,
        reason=body.reason,
        decision_no=body.decision_no,
        effective_from=body.effective_from,
    )


@router.post("/api/v1/admin/change-requests/{cr_id}/submit")
def submit_change_request(
    cr_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).submit_change_request(scope, cr_id)


@router.post("/api/v1/admin/change-requests/{cr_id}/cancel")
def cancel_change_request(
    cr_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).cancel_change_request(scope, cr_id)


@router.post("/api/v1/admin/change-requests/{cr_id}/approve")
def approve_change_request(
    cr_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).approve_change_request(scope, cr_id)


@router.post("/api/v1/admin/change-requests/{cr_id}/reject")
def reject_change_request(
    cr_id: uuid.UUID,
    body: RejectChangeRequestBody,
    scope: DataScope = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).reject_change_request(scope, cr_id, body.reject_reason)


# ---------- Emergency exit-method suspend ----------
@router.put("/api/v1/admin/routes/{route_id}/exit-suspend")
def suspend_exit_methods(
    route_id: uuid.UUID,
    body: ExitSuspendBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).suspend_exit_methods(scope, route_id, list(body.suspended), body.reason)


# ---------- Audit logs ----------
@router.get("/api/v1/admin/audit-logs")
def list_audit_logs(
    entity: str | None = Query(default=None),
    actor_id: uuid.UUID | None = Query(default=None),
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    _scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_audit_logs(
        entity=entity,
        actor_id=actor_id,
        date_from=date_from,
        date_to=date_to,
        cursor=cursor,
        limit=limit,
    )


# ---------- Complaints (Passenger) ----------
@router.get("/api/v1/passenger/complaints")
def list_passenger_complaints(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_passenger_complaints(scope)


@router.post("/api/v1/passenger/complaints", status_code=201)
def create_passenger_complaint(
    body: CreateComplaintBody,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).create_passenger_complaint(
        scope,
        scan_ids=body.scan_ids,
        reason=body.reason,
        description=body.description,
        images_base64=body.images_base64,
    )


@router.get("/api/v1/passenger/complaints/{complaint_id}/attachments/{attachment_id}")
def get_passenger_complaint_attachment(
    complaint_id: uuid.UUID,
    attachment_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = Be08Service(db).get_passenger_complaint_attachment(scope, complaint_id, attachment_id)
    return Response(
        content=data,
        media_type=media,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


# ---------- Complaints (Admin / Center Manager) ----------
@router.get("/api/v1/admin/complaints")
def list_admin_complaints(
    status: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_admin_complaints(status=status, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/complaints/{complaint_id}")
def get_admin_complaint(
    complaint_id: uuid.UUID,
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).get_admin_complaint(complaint_id)


@router.get("/api/v1/admin/complaints/{complaint_id}/attachments/{attachment_id}")
def get_admin_complaint_attachment(
    complaint_id: uuid.UUID,
    attachment_id: uuid.UUID,
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE", "ADMIN")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = Be08Service(db).get_admin_complaint_attachment(complaint_id, attachment_id)
    return Response(
        content=data,
        media_type=media,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/api/v1/admin/complaints/{complaint_id}/resolve")
def resolve_admin_complaint(
    complaint_id: uuid.UUID,
    body: ResolveComplaintBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).resolve_complaint(
        scope,
        complaint_id,
        decision=body.decision,
        refund_amount=body.refund_amount,
        reply=body.reply,
    )


class CreateOpsReferralBody(BaseModel):
    route_id: uuid.UUID
    kind: Literal["FARE", "STOP", "SCHEDULE"]
    note: str = Field(min_length=1, max_length=1000)


class AnswerOpsReferralBody(BaseModel):
    answer: str = Field(min_length=1, max_length=2000)


@router.post("/api/v1/admin/complaints/{complaint_id}/referrals", status_code=201)
def create_ops_referral(
    complaint_id: uuid.UUID,
    body: CreateOpsReferralBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).create_ops_referral(
        scope, complaint_id, route_id=body.route_id, kind=body.kind, note=body.note
    )


@router.get("/api/v1/admin/ops-referrals")
def list_ops_referrals(
    status: Literal["OPEN", "ANSWERED"] | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_ops_referrals(status=status, cursor=cursor, limit=limit)


@router.post("/api/v1/admin/ops-referrals/{referral_id}/answer")
def answer_ops_referral(
    referral_id: uuid.UUID,
    body: AnswerOpsReferralBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).answer_ops_referral(scope, referral_id, answer=body.answer)


# ---------- Phiên bản bảng giá, tuyến (BUG-038) & thông báo thay đổi (BUG-039) ----------
@router.get("/api/v1/admin/fare-groups/{fare_group_id}/versions")
def list_fare_group_versions(
    fare_group_id: uuid.UUID,
    _scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_fare_group_versions(fare_group_id)


@router.get("/api/v1/admin/routes/{route_id}/versions")
def list_route_versions(
    route_id: uuid.UUID,
    _scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_route_versions(route_id)


@router.get("/api/v1/admin/change-notices")
def list_change_notices(
    kind: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    _scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be08Service(db).list_change_notices(kind=kind, cursor=cursor, limit=limit)
