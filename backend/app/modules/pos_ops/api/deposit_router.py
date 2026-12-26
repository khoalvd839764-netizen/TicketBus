from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.pos_ops.application.deposit_service import BankDepositService
from app.modules.pos_ops.domain.deposit_models import CreateBankDepositBody, VoidBankDepositBody

router = APIRouter(prefix="/api/v1/admin/bank-deposits", tags=["bank-deposits"])

_MANAGER = require_roles("MANAGER:COMPANY")


@router.get("")
def list_bank_deposits(
    cursor: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(_MANAGER),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return BankDepositService(db).list_deposits(scope, offset=cursor, limit=limit)


@router.get("/eligible-shifts")
def list_depositable_shifts(scope: DataScope = Depends(_MANAGER), db: Session = Depends(get_db)) -> dict[str, Any]:
    return BankDepositService(db).eligible_shifts(scope)


@router.post("", status_code=201)
def record_bank_deposit(
    body: CreateBankDepositBody, scope: DataScope = Depends(_MANAGER), db: Session = Depends(get_db)
) -> dict[str, Any]:
    return BankDepositService(db).create(scope, body)


@router.post("/{deposit_id}/void")
def void_bank_deposit(
    deposit_id: uuid.UUID,
    body: VoidBankDepositBody,
    scope: DataScope = Depends(_MANAGER),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return BankDepositService(db).void(scope, deposit_id, body.reason)


@router.get("/{deposit_id}/proof")
def get_bank_deposit_proof(
    deposit_id: uuid.UUID, scope: DataScope = Depends(_MANAGER), db: Session = Depends(get_db)
) -> Response:
    data, media = BankDepositService(db).proof(scope, deposit_id)
    return Response(content=data, media_type=media)
