from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.fare_wallet.domain.models import CreateTopupOrderRequest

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
