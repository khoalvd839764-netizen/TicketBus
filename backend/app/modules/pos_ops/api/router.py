from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, public_endpoint, require_pos_sync_scope, require_roles
from app.modules.pos_ops.application.service import PosOpsService
from app.modules.pos_ops.domain.models import (
    CloseShiftRequest,
    ForceCloseShiftRequest,
    OpenShiftRequest,
    ReceiveCashRequest,
    ResolveReviewFlagRequest,
    ResolveShiftRequest,
    RevokedSyncTokenRequest,
    SyncEventsRequest,
)



router = APIRouter(tags=["pos_ops"])


# ---------- POS ----------
@router.get("/api/v1/pos/shifts/assignments")
def list_pos_assignments(
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_pos_assignments(scope)


@router.post("/api/v1/pos/shifts/open")
def open_pos_shift(
    body: OpenShiftRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).open_pos_shift(scope, body)


@router.get("/api/v1/pos/shifts/current")
def get_current_pos_shift(
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_current_pos_shift(scope)


@router.get("/api/v1/pos/reference")
def get_pos_reference(
    assignment_id: uuid.UUID | None = Query(default=None),
    known: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_pos_reference(scope, assignment_id=assignment_id, known=known)


@router.post("/api/v1/pos/devices/sync-token")
@public_endpoint
def create_revoked_device_sync_token(
    body: RevokedSyncTokenRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).issue_revoked_sync_token(
        public_key_pem=body.public_key,
        challenge_id=body.challenge_id,
        signature=body.signature,
    )


@router.post("/api/v1/pos/events/sync")
def sync_pos_events(
    body: SyncEventsRequest,
    scope: DataScope = Depends(require_pos_sync_scope()),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).sync_pos_events(scope, body.events)


@router.post("/api/v1/pos/shifts/{shift_id}/close")
def close_pos_shift(
    shift_id: uuid.UUID,
    body: CloseShiftRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).close_pos_shift(scope, shift_id, body)


# ---------- Admin force-close & reconciliation (BE05) ----------
@router.get("/api/v1/admin/shifts/counts")
def get_admin_shift_counts(
    date: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    return PosOpsService(db).get_admin_shift_counts(scope, work_date=date)


@router.get("/api/v1/admin/shifts")
def list_admin_shifts(
    status: str = Query(...),
    date: str | None = Query(default=None),
    resolved: bool | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_admin_shifts(
        scope, status=status, work_date=date, resolved=resolved, cursor=cursor, limit=limit
    )


@router.post("/api/v1/admin/shifts/{shift_id}/receive-cash")
def receive_shift_cash(
    shift_id: uuid.UUID,
    body: ReceiveCashRequest,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).receive_shift_cash(scope, shift_id, body)


@router.post("/api/v1/admin/shifts/{shift_id}/resolve")
def resolve_shift_discrepancy(
    shift_id: uuid.UUID,
    body: ResolveShiftRequest,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).resolve_shift_discrepancy(scope, shift_id, body)


@router.post("/api/v1/admin/shifts/{shift_id}/force-close")
def force_close_shift(
    shift_id: uuid.UUID,
    body: ForceCloseShiftRequest,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).force_close_shift(scope, shift_id, body)


# ---------- Admin Cards, Blacklist, Debt & Review Flags (BE05) ----------
@router.get("/api/v1/admin/blocked-items")
def list_blocked_items(
    q: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_blocked_items(q=q, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/debt-accounts")
def list_debt_accounts(
    q: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_debt_accounts(q=q, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/cards")
def list_admin_cards(
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_admin_cards(q=q, status=status, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/cards/{card_id}")
def get_admin_card_detail(
    card_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_admin_card_detail(card_id)


@router.post("/api/v1/admin/cards/{card_id}/lock")
def lock_admin_card(
    card_id: uuid.UUID,
    body: dict[str, Any],
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).set_admin_card_status(scope, card_id, status="LOCKED", reason=str(body.get("reason", "")))


@router.post("/api/v1/admin/cards/{card_id}/unlock")
def unlock_admin_card(
    card_id: uuid.UUID,
    body: dict[str, Any],
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).set_admin_card_status(scope, card_id, status="ACTIVE", reason=str(body.get("reason", "")))


@router.get("/api/v1/admin/review-flags")
def list_review_flags(
    status: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_review_flags(status=status, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/review-flags/{flag_id}")
def get_review_flag_detail(
    flag_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_review_flag_detail(flag_id)


@router.post("/api/v1/admin/review-flags/{flag_id}/resolve")
def resolve_review_flag(
    flag_id: uuid.UUID,
    body: ResolveReviewFlagRequest,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).resolve_review_flag(scope, flag_id, body)


# ---------- Passenger home, wallet ledger, trip history ----------
@router.get("/api/v1/passenger/home")
def get_passenger_home(
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_passenger_home(scope)


@router.get("/api/v1/passenger/wallet/transactions")
def list_passenger_wallet_transactions(
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_passenger_wallet_transactions(scope, cursor=cursor, limit=limit)


@router.get("/api/v1/passenger/trips")
def list_passenger_trips(
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_passenger_trips(scope, cursor=cursor, limit=limit)


@router.get("/api/v1/passenger/trips/{scan_id}")
def get_passenger_trip(
    scan_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("PASSENGER")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_passenger_trip(scope, scan_id)
