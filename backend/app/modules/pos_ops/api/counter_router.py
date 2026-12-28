from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.client_ip import extract_client_ip
from app.core.database import get_db
from app.core.security import DataScope, public_endpoint, require_roles
from app.core.xlsx import XLSX_MEDIA_TYPE, build_xlsx_bytes
from app.modules.identity.application.device_service import DeviceService
from app.modules.pos_ops.application.counter_service import CounterService
from app.modules.pos_ops.domain.counter_models import (
    CounterCashTopupRequest,
    CounterCloseShiftRequest,
    CounterComplaintRequest,
    CounterConcessionRequest,
    CounterElderlyVerifyRequest,
    CounterIssueCardRequest,
    CounterIssueQuoteRequest,
    CounterLoginRequest,
    CounterLookupRequest,
    CounterOpenShiftRequest,
    CounterOtpRequest,
    CounterOtpVerifyRequest,
    CounterReceiveCashRequest,
    CounterReissueCardRequest,
    CounterReplaceCardRequest,
    CounterReportLostRequest,
    CounterReturnCardRequest,
    CounterTopupSuggestionsRequest,
)

router = APIRouter(tags=["counter"])


class CounterChallengeBody(BaseModel):
    public_key: str = Field(min_length=16, max_length=4096)


@router.post("/api/v1/counter/devices/challenge")
@public_endpoint
def counter_device_challenge(body: CounterChallengeBody, db: Session = Depends(get_db)) -> dict[str, Any]:
    return DeviceService(db).create_challenge(client="counter", public_key=body.public_key)


@router.post("/api/v1/counter/auth/login")
@public_endpoint
def counter_login(body: CounterLoginRequest, request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    return CounterService(db).login(body, ip_address=extract_client_ip(request))


@router.get("/api/v1/counter/shifts/current")
def counter_current_shift(
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).get_current_shift(scope)


@router.post("/api/v1/counter/shifts/open", status_code=201)
def counter_open_shift(
    body: CounterOpenShiftRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).open_shift(scope, body)


@router.post("/api/v1/counter/shifts/{shift_id}/close")
def counter_close_shift(
    shift_id: uuid.UUID,
    body: CounterCloseShiftRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).close_shift(scope, shift_id, body)


@router.get("/api/v1/counter/shifts/pending-handover")
def counter_pending_handover(
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).list_pending_handover(scope)


@router.post("/api/v1/counter/shifts/{shift_id}/receive-cash")
def counter_receive_cash(
    shift_id: uuid.UUID,
    body: CounterReceiveCashRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).receive_cash(scope, shift_id, body, idempotency_key)


@router.post("/api/v1/counter/customers/otp/request")
def counter_request_otp(
    body: CounterOtpRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).request_otp(scope, body)


@router.post("/api/v1/counter/customers/otp/verify")
def counter_verify_otp(
    body: CounterOtpVerifyRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).verify_otp(scope, body)


@router.post("/api/v1/counter/customers/lookup")
def counter_lookup_customer(
    body: CounterLookupRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).lookup_customer(scope, body)


@router.post("/api/v1/counter/wallet/topup-suggestions")
def counter_topup_suggestions(
    body: CounterTopupSuggestionsRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).topup_suggestions(scope, body)


@router.post("/api/v1/counter/wallet/cash-topup")
def counter_cash_topup(
    body: CounterCashTopupRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).cash_topup(scope, body, idempotency_key)


@router.post("/api/v1/counter/cards/issue-quote")
def counter_issue_quote(
    body: CounterIssueQuoteRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).issue_quote(scope, body)


@router.post("/api/v1/counter/cards/issue", status_code=201)
def counter_issue_card(
    body: CounterIssueCardRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).issue_card(scope, body, idempotency_key)


@router.post("/api/v1/counter/cards/{card_id}/report-lost")
def counter_report_lost(
    card_id: uuid.UUID,
    body: CounterReportLostRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).report_lost(scope, card_id, body)


@router.post("/api/v1/counter/cards/{card_id}/reissue", status_code=201)
def counter_reissue_card(
    card_id: uuid.UUID,
    body: CounterReissueCardRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).reissue_card(scope, card_id, body, idempotency_key)


@router.post("/api/v1/counter/cards/{card_id}/replace")
def counter_replace_faulty_card(
    card_id: uuid.UUID,
    body: CounterReplaceCardRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).replace_faulty_card(scope, card_id, body, idempotency_key)


@router.get("/api/v1/counter/cards/{card_id}/return-preview")
def counter_preview_return_card(
    card_id: uuid.UUID,
    card_damaged: bool = Query(default=False),
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).preview_return_card(scope, card_id, card_damaged=card_damaged)


@router.post("/api/v1/counter/cards/{card_id}/return")
def counter_return_card(
    card_id: uuid.UUID,
    body: CounterReturnCardRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).return_card(scope, card_id, body, idempotency_key)


@router.post("/api/v1/counter/concession-applications", status_code=201)
def counter_submit_concession(
    body: CounterConcessionRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).submit_concession(scope, body)


@router.post("/api/v1/counter/elderly/verify-cccd")
def counter_verify_elderly_cccd(
    body: CounterElderlyVerifyRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).verify_elderly_cccd(scope, body)


@router.post("/api/v1/counter/complaints", status_code=201)
def counter_create_complaint(
    body: CounterComplaintRequest,
    scope: DataScope = Depends(require_roles("CASHIER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).create_complaint(scope, body)


@router.get("/api/v1/admin/reports/counter-collections/export")
def admin_counter_collections_report_export(
    from_date: date = Query(...),
    to_date: date = Query(...),
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_CARE", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> Response:
    report = CounterService(db).counter_collections_report(scope, from_date, to_date, company_id)
    items = report["items"]
    headers = ["Đơn vị vận tải", "Nạp tiền mặt (đ)", "Cọc thẻ (đ)", "Hoàn cọc / trả thẻ (đ)", "Thực thu ròng (đ)"]
    rows = [
        [r["company_name"], r["cash_topup"], r["card_deposit"], r["card_refund"], r["net_collected"]]
        for r in items
    ]
    rows.append(
        [
            "Tổng cộng",
            sum(r["cash_topup"] for r in items),
            sum(r["card_deposit"] for r in items),
            sum(r["card_refund"] for r in items),
            sum(r["net_collected"] for r in items),
        ]
    )
    content = build_xlsx_bytes("thu-ho-tai-quay", headers, rows)
    filename = f"ticketbus-counter-collections-{from_date.isoformat()}-{to_date.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/v1/admin/reports/counter-collections")
def admin_counter_collections_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    company_id: uuid.UUID | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_CARE", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return CounterService(db).counter_collections_report(scope, from_date, to_date, company_id)
