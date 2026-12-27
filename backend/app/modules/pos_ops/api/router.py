from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, public_endpoint, require_pos_sync_scope, require_roles
from app.modules.pos_ops.application.service import PosOpsService
from app.modules.pos_ops.domain.models import (
    CardStatusRequest,
    CloseShiftRequest,
    ForceCloseShiftRequest,
    HoldAndNotifyRequest,
    NotifyDiscrepancyRequest,
    OpenShiftRequest,
    ReceiveCashRequest,
    ResolveReviewFlagRequest,
    ResolveShiftRequest,
    RevokedSyncTokenRequest,
    SyncEventsRequest,
    VehiclePositionRequest,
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


@router.post("/api/v1/pos/vehicle-positions")
def record_vehicle_position(
    body: VehiclePositionRequest,
    scope: DataScope = Depends(require_roles("CREW")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """BE07: nhận vị trí xe định kỳ (tách khỏi hàng đợi HMAC của lượt quét)."""
    return PosOpsService(db).record_vehicle_position(scope, body)


@router.post("/api/v1/admin/review-flags/{flag_id}/hold-and-notify")
def hold_and_notify_review_flag(
    flag_id: uuid.UUID,
    body: HoldAndNotifyRequest,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """AC8: Giữ khóa thẻ nghi vấn và gửi thông báo cho khách."""
    return PosOpsService(db).hold_and_notify_review_flag(scope, flag_id, body)


@router.post("/api/v1/admin/shifts/{shift_id}/notify-discrepancy")
def notify_shift_discrepancy(
    shift_id: uuid.UUID,
    body: NotifyDiscrepancyRequest,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Báo Quản lý khác khi có ca lệch tiền."""
    import json as _json
    from sqlalchemy import text as sql_text
    from app.core.errors import ProblemException
    from app.core.rbac import not_found
    note = body.note.strip()
    if not note:
        raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu nội dung", detail="Cần nhập nội dung thông báo.")
    shift = db.execute(
        sql_text("SELECT id, company_id, status FROM shifts WHERE id = :id"),
        {"id": shift_id},
    ).mappings().first()
    if not shift:
        raise not_found("Ca làm việc")
    if scope.company_id is not None and shift["company_id"] != scope.company_id:
        raise not_found("Ca làm việc")
    if shift["status"] != "DISCREPANCY":
        raise ProblemException(status=400, code="SHIFT_NOT_DISCREPANCY", title="Ca không lệch", detail="Chỉ gửi thông báo cho ca đang ở trạng thái DISCREPANCY.")
    # Người nhận chỉ là Quản lý đang hoạt động của cùng đơn vị hoặc của Trung tâm, không phải chính mình
    rows = db.execute(
        sql_text(
            """
            SELECT DISTINCT u.id FROM users u
            JOIN user_roles ur ON ur.user_id = u.id
            WHERE ur.role = 'MANAGER' AND u.status = 'ACTIVE' AND u.id <> :me
              AND (ur.scope = 'CENTER_OPS' OR (ur.scope = 'COMPANY' AND u.company_id = :cid))
            """
        ),
        {"me": scope.user_id, "cid": shift["company_id"]},
    ).all()
    recipients = [r[0] for r in rows]
    if body.recipient_user_id is not None:
        if body.recipient_user_id not in recipients:
            raise not_found("Người nhận")
        recipients = [body.recipient_user_id]
    for rid in recipients:
        db.execute(
            sql_text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :uid, 'SHIFT_DISCREPANCY', 'Thông báo ca làm việc lệch tiền', :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "uid": rid,
                "body": note,
                "data": _json.dumps({"shift_id": str(shift_id)}, ensure_ascii=False),
            },
        )
    return {"ok": True, "notified_count": len(recipients)}


# ---------- Admin force-close & reconciliation (BE05) ----------
@router.get("/api/v1/admin/shifts/counts")
def get_admin_shift_counts(
    date: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS")),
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
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS")),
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
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_blocked_items(q=q, cursor=cursor, limit=limit)


@router.post("/api/v1/admin/blocked/users/{user_id}/unblock")
def unblock_blocked_user(
    user_id: uuid.UUID,
    body: dict[str, Any],
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """BUG-021: Mở khóa tài khoản người dùng đang nằm trong Blacklist (không còn nợ)."""
    return PosOpsService(db).unblock_user(scope, user_id, str(body.get("reason") or ""))


@router.get("/api/v1/admin/debt-accounts")
def list_debt_accounts(
    q: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_debt_accounts(q=q, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/cards")
def list_admin_cards(
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_admin_cards(q=q, status=status, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/cards/{card_id}")
def get_admin_card_detail(
    card_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_admin_card_detail(card_id)


_PASSENGER_LOOKUP_REASONS = {"COMPLAINT", "CARD", "DEBT", "CONCESSION", "REVIEW_FLAG"}
_HISTORY_ALLOWED_REASONS = {"COMPLAINT", "REVIEW_FLAG"}


def _short_name(full_name: str | None) -> str:
    """Tên rút gọn (vd 'Nguyễn Văn An' -> 'Nguyễn V. An')."""
    parts = (full_name or "").strip().split()
    if not parts:
        return "Chưa cập nhật"
    if len(parts) == 1:
        return parts[0]
    if len(parts) == 2:
        return f"{parts[0]} {parts[1]}"
    mids = " ".join(f"{p[0]}." for p in parts[1:-1])
    return f"{parts[0]} {mids} {parts[-1]}"


def _require_lookup_reason(reason: str | None) -> str:
    from app.core.errors import ProblemException

    r = (reason or "").strip().upper()
    if r not in _PASSENGER_LOOKUP_REASONS:
        raise ProblemException(
            status=422,
            code="REASON_REQUIRED",
            title="Thiếu lý do tra cứu",
            detail="Bắt buộc chọn lý do hợp lệ: khiếu nại (COMPLAINT), thẻ (CARD), nợ (DEBT), hồ sơ ưu đãi (CONCESSION) hoặc lượt nghi vấn (REVIEW_FLAG).",
        )
    return r


@router.get("/api/v1/admin/center/passengers/lookup")
def lookup_center_passengers(
    q: str = Query(min_length=2, max_length=100),
    reason: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """B4 Bước 1: Tìm khách có lý do; chỉ trả tên rút gọn và số đã che (không trả số dư, thẻ, lịch sử)."""
    import re

    from sqlalchemy import text as sql_text
    from app.core.security import mask_phone
    from app.core.audit import write_audit_log

    clean_reason = _require_lookup_reason(reason)
    term = q.strip()
    if len(term) < 2:
        return {"items": []}
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    # Số điện thoại phải khớp trọn: số trả về bị che nên không cho dò từng mảnh
    phone = term.replace(" ", "").replace("-", "").replace(".", "")
    if phone.startswith("+84"):
        phone = "0" + phone[3:]
    users = (
        db.execute(
            sql_text(
                """
                SELECT DISTINCT u.id, u.full_name, u.phone, u.status
                FROM users u
                LEFT JOIN physical_cards pc ON pc.owner_user_id = u.id
                WHERE EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = 'PASSENGER')
                  AND (u.phone IN (:term, :phone)
                       OR COALESCE(u.full_name, '') ILIKE :like
                       OR (char_length(:term) = 4 AND UPPER(RIGHT(pc.uid, 4)) = UPPER(:term)))
                ORDER BY u.full_name ASC NULLS LAST
                LIMIT 10
                """
            ),
            {"like": f"%{escaped}%", "term": term, "phone": phone},
        )
        .mappings()
        .all()
    )
    items = [
        {
            "user_id": str(u["id"]),
            "short_name": _short_name(u["full_name"]),
            "phone_masked": mask_phone(u["phone"]),
            "status": u["status"],
        }
        for u in users
    ]
    write_audit_log(
        db,
        actor_id=scope.user_id,
        action="CENTER_PASSENGER_LOOKUP",
        entity="PASSENGER_SEARCH",
        reason=clean_reason,
        # Không lưu số điện thoại thô: che mọi dãy từ 5 chữ số
        after={
            "query": re.sub(r"\+?\d(?:[ .\-]?\d){4,}", lambda m: mask_phone(re.sub(r"\D", "", m[0])), term),
            "reason": clean_reason,
            "matched_count": len(items),
        },
    )
    db.commit()
    return {"items": items}


@router.get("/api/v1/admin/center/passengers/{user_id}")
def get_center_passenger_detail(
    user_id: uuid.UUID,
    reason: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """B4 Bước 2: Xem chi tiết 1 khách có lý do; không xem chính mình; lịch sử đi lại chỉ mở với COMPLAINT/REVIEW_FLAG."""
    from sqlalchemy import text as sql_text
    from app.core.audit import write_audit_log
    from app.core.errors import ProblemException
    from app.core.rbac import not_found
    from app.core.security import mask_phone
    from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository

    clean_reason = _require_lookup_reason(reason)
    if user_id == scope.user_id:
        raise ProblemException(
            status=403,
            code="SELF_ACTION_FORBIDDEN",
            title="Không mở chi tiết tài khoản của mình",
            detail="Bạn không thể tra cứu chi tiết tài khoản hành khách của chính mình.",
        )
    u = (
        db.execute(
            sql_text(
                """
                SELECT u.id, u.full_name, u.phone, u.status,
                       w.id AS wallet_id, COALESCE(w.debt_balance, 0) AS debt_balance
                FROM users u
                LEFT JOIN wallets w ON w.user_id = u.id
                WHERE u.id = :uid
                  AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = 'PASSENGER')
                """
            ),
            {"uid": user_id},
        )
        .mappings()
        .first()
    )
    if not u:
        raise not_found("Khách hàng")

    cards = (
        db.execute(
            sql_text(
                """
                SELECT c.id, RIGHT(c.uid, 4) AS uid_suffix, c.status, c.card_type, c.issued_at
                FROM physical_cards c
                WHERE c.owner_user_id = :uid
                ORDER BY c.issued_at DESC NULLS LAST
                LIMIT 20
                """
            ),
            {"uid": user_id},
        )
        .mappings()
        .all()
    )
    txs = (
        db.execute(
            sql_text(
                """
                SELECT id, type, amount, created_at
                FROM wallet_transactions
                WHERE wallet_id = :wid
                ORDER BY created_at DESC, id DESC
                LIMIT 20
                """
            ),
            {"wid": u["wallet_id"]},
        )
        .mappings()
        .all()
        if u["wallet_id"]
        else []
    )
    history_allowed = clean_reason in _HISTORY_ALLOWED_REASONS
    scans = (
        db.execute(
            sql_text(
                """
                SELECT sl.id, r.ref AS route_ref, sl.method, sl.fare_charged, sl.scanned_at, sl.pos_result
                FROM scan_logs sl
                LEFT JOIN trips tp ON tp.id = sl.trip_id
                LEFT JOIN shifts sh ON sh.id = tp.shift_id
                LEFT JOIN routes r ON r.id = sh.route_id
                WHERE sl.user_id = :uid
                ORDER BY sl.scanned_at DESC
                LIMIT 20
                """
            ),
            {"uid": user_id},
        )
        .mappings()
        .all()
        if history_allowed
        else None
    )

    write_audit_log(
        db,
        actor_id=scope.user_id,
        action="CENTER_PASSENGER_DETAIL",
        entity="USER",
        entity_id=user_id,
        reason=clean_reason,
        after={"reason": clean_reason, "history_allowed": history_allowed},
    )
    db.commit()
    return {
        "user_id": str(u["id"]),
        "short_name": _short_name(u["full_name"]),
        "full_name": u["full_name"],
        "phone_masked": mask_phone(u["phone"]),
        "status": u["status"],
        "wallet_balance": FareWalletRepository(db).compute_balance(u["wallet_id"]) if u["wallet_id"] else 0,
        "debt_balance": int(u["debt_balance"] or 0),
        "cards": [
            {
                "id": str(c["id"]),
                "uid_suffix": c["uid_suffix"],
                "status": c["status"],
                "card_type": c["card_type"],
                "issued_at": c["issued_at"].isoformat() if c["issued_at"] else "",
            }
            for c in cards
        ],
        "recent_transactions": [
            {
                "id": str(t["id"]),
                "type": t["type"],
                "amount": int(t["amount"]),
                "created_at": t["created_at"].isoformat(),
            }
            for t in txs
        ],
        "history_allowed": history_allowed,
        "recent_scans": (
            [
                {
                    "id": str(s["id"]),
                    "route_ref": s["route_ref"],
                    "method": s["method"],
                    "fare_charged": int(s["fare_charged"]) if s["fare_charged"] is not None else None,
                    "scanned_at": s["scanned_at"].isoformat(),
                    "pos_result": s["pos_result"],
                }
                for s in scans
            ]
            if scans is not None
            else None
        ),
    }


@router.post("/api/v1/admin/cards/{card_id}/lock")
def lock_admin_card(
    card_id: uuid.UUID,
    body: CardStatusRequest,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).set_admin_card_status(scope, card_id, status="LOCKED", reason=body.reason)


@router.post("/api/v1/admin/cards/{card_id}/unlock")
def unlock_admin_card(
    card_id: uuid.UUID,
    body: CardStatusRequest,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).set_admin_card_status(scope, card_id, status="ACTIVE", reason=body.reason)


@router.get("/api/v1/admin/review-flags")
def list_review_flags(
    status: str | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).list_review_flags(status=status, cursor=cursor, limit=limit)


@router.get("/api/v1/admin/review-flags/{flag_id}")
def get_review_flag_detail(
    flag_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).get_review_flag_detail(flag_id)


@router.post("/api/v1/admin/review-flags/{flag_id}/resolve")
def resolve_review_flag(
    flag_id: uuid.UUID,
    body: ResolveReviewFlagRequest,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).resolve_review_flag(scope, flag_id, body)


@router.post("/api/v1/admin/review-flags/{flag_id}/company-seen")
def mark_review_flag_company_seen(
    flag_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return PosOpsService(db).mark_review_flag_company_seen(scope, flag_id)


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
