from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, public_endpoint, require_roles
from app.modules.fare_wallet.application.journey_fare_service import JourneyFareService
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.route_crowding.domain.journey_models import JourneySearchRequest
from app.modules.fare_wallet.domain.models import (
    CreateTopupOrderRequest,
    ExitConfirmRequest,
    PurchasePassRequest,
    ReportLostCardRequest,
    TripRatingRequest,
)
from app.modules.identity.application.service import IdentityService

router = APIRouter(prefix="/api/v1/passenger", tags=["fare_wallet"])


@router.get("/topup/options")
def get_topup_options(
    _scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).get_topup_options()


@router.post("/topup/orders")
def create_topup_order(
    body: CreateTopupOrderRequest,
    response: Response,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    data, status_code = FareWalletService(db).create_topup_order(
        scope,
        amount=body.amount,
        gateway=body.gateway,
        idempotency_key=idempotency_key,
        card_id=body.card_id,
    )
    response.status_code = status_code
    return data


@router.get("/topup/orders/{order_id}")
def get_topup_order(
    order_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).get_topup_order(scope, order_id)


@router.post("/topup/orders/{order_id}/confirm")
def confirm_topup_order(
    order_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).confirm_topup_order(scope, order_id)


# ---------- BE07: Xem trước giá (công khai) ----------
@router.get("/public/fare-preview")
@public_endpoint
def preview_fare(
    route_id: uuid.UUID,
    direction: str = Query(default="OUT"),
    from_seq: int | None = Query(default=None),
    to_seq: int | None = Query(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).preview_fare(
        route_id=route_id,
        direction=direction,
        from_seq=from_seq,
        to_seq=to_seq,
        user_id=None,
    )


@router.post("/public/journeys/search")
@public_endpoint
def search_journeys(body: JourneySearchRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    return JourneyFareService(db).search_journeys(body)


# ---------- BE07: Vé kỳ ----------
@router.get("/passes/options")
def get_pass_options(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).get_pass_options(scope)


@router.get("/passes")
def list_passenger_passes(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).list_passenger_passes(scope)


@router.post("/passes")
def purchase_pass(
    body: PurchasePassRequest,
    response: Response,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    data, status_code = FareWalletService(db).purchase_pass(
        scope,
        kind=body.kind,
        fare_group_id=body.fare_group_id,
        route_id=body.route_id,
        idempotency_key=idempotency_key,
    )
    response.status_code = status_code
    return data


@router.post("/passes/{pass_id}/cancel")
def cancel_pass(
    pass_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).cancel_pass(scope, pass_id)


# ---------- BE07: Chuyến đang đi, xác nhận xuống & đánh giá ----------
@router.get("/active-trip")
def get_active_trip(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).get_active_trip(scope)


@router.post("/exit-confirm")
def confirm_exit(
    body: ExitConfirmRequest,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).confirm_exit(scope, body.model_dump())


@router.post("/trips/{scan_id}/rating")
def rate_trip(
    scan_id: uuid.UUID,
    body: TripRatingRequest,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).rate_trip(scope, scan_id, body.crowd, body.stars)


# ---------- N2: Thẻ của mình & thẻ quản lý hộ ----------
@router.get("/cards")
def list_passenger_cards(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return FareWalletService(db).list_passenger_cards(scope)


@router.post("/cards/{card_id}/report-lost/otp")
def request_report_lost_otp(
    card_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    svc = FareWalletService(db)
    card = svc.repo.get_card_for_passenger(card_id, scope.user_id)
    if not card:
        from app.core.rbac import not_found
        raise not_found("Thẻ NFC")
    if card["status"] != "ACTIVE":
        from app.core.errors import ProblemException
        raise ProblemException(status=400, code="CARD_NOT_ACTIVE", title="Thẻ không hoạt động", detail="Chỉ báo mất được thẻ đang hoạt động.")
    return IdentityService(db).request_user_otp(scope.user_id, purpose="REPORT_LOST")


@router.post("/cards/{card_id}/report-lost")
def report_lost_card(
    card_id: uuid.UUID,
    body: ReportLostCardRequest,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    IdentityService(db).verify_user_otp(
        scope.user_id,
        purpose="REPORT_LOST",
        otp_challenge_id=body.otp_challenge_id,
        code=body.code,
    )
    return FareWalletService(db).lock_passenger_card_lost(scope, card_id)
