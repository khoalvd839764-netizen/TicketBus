from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.versioning import next_blacklist_version


class FareWalletRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ---------- Policies & Historical Prices ----------
    def get_policies_at(self, at_date: date) -> dict[str, str]:
        rows = self.db.execute(
            text(
                """
                SELECT DISTINCT ON (key) key, value
                FROM fare_policies
                WHERE valid_from <= :at_date
                  AND (valid_to IS NULL OR valid_to >= :at_date)
                ORDER BY key, valid_from DESC
                """
            ),
            {"at_date": at_date},
        ).all()
        return {str(r[0]): str(r[1]) for r in rows}

    def get_route_fare_at(self, route_id: uuid.UUID, at_date: date) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT r.id AS route_id,
                           r.ref AS route_ref,
                           r.name AS route_name,
                           rv.fare_group_id,
                           rv.fare_mode,
                           rv.exit_methods,
                           r.exit_methods_suspended,
                           fgp.base_fare
                    FROM routes r
                    LEFT JOIN LATERAL (
                        SELECT rv2.fare_group_id, rv2.fare_mode, rv2.exit_methods
                        FROM route_versions rv2
                        WHERE rv2.route_id = r.id
                          AND rv2.valid_from <= :at_date
                          AND (rv2.valid_to IS NULL OR rv2.valid_to >= :at_date)
                        ORDER BY rv2.valid_from DESC
                        LIMIT 1
                    ) rv ON TRUE
                    LEFT JOIN LATERAL (
                        SELECT fgp2.base_fare
                        FROM fare_group_prices fgp2
                        WHERE fgp2.fare_group_id = rv.fare_group_id
                          AND fgp2.valid_from <= :at_date
                          AND (fgp2.valid_to IS NULL OR fgp2.valid_to >= :at_date)
                        ORDER BY fgp2.valid_from DESC
                        LIMIT 1
                    ) fgp ON TRUE
                    WHERE r.id = :rid
                    """
                ),
                {"rid": route_id, "at_date": at_date},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    # ---------- Wallets & Ledger ----------
    def ensure_wallet(self, user_id: uuid.UUID) -> dict[str, Any]:
        self.db.execute(
            text(
                """
                INSERT INTO wallets (id, user_id, debt_balance)
                VALUES (:id, :uid, 0)
                ON CONFLICT (user_id) DO NOTHING
                """
            ),
            {"id": uuid.uuid4(), "uid": user_id},
        )
        row = (
            self.db.execute(
                text("SELECT id, user_id, debt_balance FROM wallets WHERE user_id = :uid"),
                {"uid": user_id},
            )
            .mappings()
            .one()
        )
        return dict(row)

    def lock_wallet_by_user(self, user_id: uuid.UUID) -> dict[str, Any]:
        self.ensure_wallet(user_id)
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, user_id, debt_balance
                    FROM wallets
                    WHERE user_id = :uid
                    FOR UPDATE
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .one()
        )
        return dict(row)

    def lock_wallet_by_id(self, wallet_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, user_id, debt_balance
                    FROM wallets
                    WHERE id = :wid
                    FOR UPDATE
                    """
                ),
                {"wid": wallet_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def compute_balance(self, wallet_id: uuid.UUID) -> int:
        """Số dư luôn tính từ sổ cái wallet_transactions; DEBT không làm đổi số dư tiền mặt."""
        val = self.db.execute(
            text(
                """
                SELECT COALESCE(SUM(amount), 0)
                FROM wallet_transactions
                WHERE wallet_id = :wid AND type <> 'DEBT'
                """
            ),
            {"wid": wallet_id},
        ).scalar_one()
        return int(val)

    def compute_today_spent(self, wallet_id: uuid.UUID, today_date: date) -> int:
        val = self.db.execute(
            text(
                """
                SELECT COALESCE(SUM(-amount), 0)
                FROM wallet_transactions
                WHERE wallet_id = :wid
                  AND type IN ('FARE', 'FARE_ADJUST_CHARGE')
                  AND amount < 0
                  AND (created_at AT TIME ZONE current_setting('TimeZone'))::date = :today
                """
            ),
            {"wid": wallet_id, "today": today_date},
        ).scalar_one()
        return max(0, int(val))

    def insert_ledger_tx(
        self,
        *,
        wallet_id: uuid.UUID,
        tx_type: str,
        amount: int,
        idempotency_key: str,
        scan_log_id: uuid.UUID | None = None,
        shift_id: uuid.UUID | None = None,
        payment_order_id: uuid.UUID | None = None,
    ) -> bool:
        """Thêm một dòng sổ cái (chỉ thêm). Trả True nếu mới ghi, False nếu đã tồn tại idempotency_key."""
        res = self.db.execute(
            text(
                """
                INSERT INTO wallet_transactions (
                    id, wallet_id, type, amount, scan_log_id, shift_id, payment_order_id, idempotency_key
                )
                VALUES (:id, :wid, :type, :amount, :scan_id, :shift_id, :order_id, :idem_key)
                ON CONFLICT (idempotency_key) DO NOTHING
                RETURNING id
                """
            ),
            {
                "id": uuid.uuid4(),
                "wid": wallet_id,
                "type": tx_type,
                "amount": int(amount),
                "scan_id": scan_log_id,
                "shift_id": shift_id,
                "order_id": payment_order_id,
                "idem_key": idempotency_key,
            },
        ).scalar_one_or_none()
        return res is not None

    def set_debt_balance(self, wallet_id: uuid.UUID, new_debt: int) -> None:
        self.db.execute(
            text("UPDATE wallets SET debt_balance = :debt WHERE id = :wid"),
            {"wid": wallet_id, "debt": max(0, int(new_debt))},
        )

    def clear_user_debt_blacklist(self, user_id: uuid.UUID) -> None:
        self.db.execute(
            text(
                """
                UPDATE blacklist
                SET removed_at = now(), version = :ver
                WHERE target_type = 'USER'
                  AND target_id = :uid
                  AND reason = 'DEBT'
                  AND removed_at IS NULL
                """
            ),
            # Gỡ chặn cũng là thay đổi: phải có số mới thì POS mới nhận
            {"uid": user_id, "ver": next_blacklist_version(self.db)},
        )

    def add_user_debt_blacklist(self, user_id: uuid.UUID) -> None:
        exists = self.db.execute(
            text(
                """
                SELECT 1 FROM blacklist
                WHERE target_type = 'USER' AND target_id = :uid
                  AND reason = 'DEBT' AND removed_at IS NULL
                """
            ),
            {"uid": user_id},
        ).scalar_one_or_none()
        if exists:
            return
        next_ver = next_blacklist_version(self.db)
        self.db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, reason, version)
                VALUES (:id, 'USER', :uid, 'DEBT', :ver)
                """
            ),
            {"id": uuid.uuid4(), "uid": user_id, "ver": next_ver},
        )

    def is_user_blacklisted(self, user_id: uuid.UUID) -> str | None:
        return self.db.execute(
            text(
                """
                SELECT reason FROM blacklist
                WHERE target_type = 'USER' AND target_id = :uid AND removed_at IS NULL
                ORDER BY CASE WHEN reason = 'DEBT' THEN 0 ELSE 1 END, created_at DESC
                LIMIT 1
                """
            ),
            {"uid": user_id},
        ).scalar_one_or_none()

    def get_card_by_uid(self, uid: str) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, uid, owner_user_id, managed_by_user_id, card_type, status, locked_at
                    FROM physical_cards
                    WHERE uid = :uid
                    """
                ),
                {"uid": uid},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def is_card_blacklisted(self, card_id: uuid.UUID) -> str | None:
        return self.db.execute(
            text(
                """
                SELECT reason FROM blacklist
                WHERE target_type = 'CARD' AND target_id = :cid AND removed_at IS NULL
                ORDER BY created_at DESC
                LIMIT 1
                """
            ),
            {"cid": card_id},
        ).scalar_one_or_none()

    def list_wallet_transactions(
        self, wallet_id: uuid.UUID, *, limit: int, offset: int
    ) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT wt.id, wt.type, wt.amount, wt.created_at,
                           wt.scan_log_id,
                           po.gateway
                    FROM wallet_transactions wt
                    LEFT JOIN payment_orders po ON po.id = wt.payment_order_id
                    WHERE wt.wallet_id = :wid
                    ORDER BY wt.created_at DESC, wt.id DESC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                {"wid": wallet_id, "limit": limit, "offset": offset},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    # ---------- Payment Orders ----------
    def get_order_by_idem_key(self, wallet_id: uuid.UUID, idempotency_key: str) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, code, wallet_id, gateway, amount, status,
                           idempotency_key, gateway_tx_id, failure_reason,
                           created_at, settled_at
                    FROM payment_orders
                    WHERE wallet_id = :wid AND idempotency_key = :idem
                    """
                ),
                {"wid": wallet_id, "idem": idempotency_key},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_order_by_id_for_user(self, order_id: uuid.UUID, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT po.id, po.code, po.wallet_id, po.gateway, po.amount, po.status,
                           po.idempotency_key, po.gateway_tx_id, po.failure_reason,
                           po.created_at, po.settled_at, w.user_id
                    FROM payment_orders po
                    JOIN wallets w ON w.id = po.wallet_id
                    WHERE po.id = :oid AND w.user_id = :uid
                    """
                ),
                {"oid": order_id, "uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def insert_payment_order(
        self,
        *,
        order_id: uuid.UUID,
        code: str,
        wallet_id: uuid.UUID,
        gateway: str,
        amount: int,
        idempotency_key: str,
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    INSERT INTO payment_orders (
                        id, code, wallet_id, gateway, amount, status, idempotency_key
                    )
                    VALUES (:id, :code, :wid, :gateway, :amount, 'PENDING', :idem)
                    RETURNING id, code, wallet_id, gateway, amount, status,
                              idempotency_key, gateway_tx_id, failure_reason,
                              created_at, settled_at
                    """
                ),
                {
                    "id": order_id,
                    "code": code,
                    "wid": wallet_id,
                    "gateway": gateway,
                    "amount": int(amount),
                    "idem": idempotency_key,
                },
            )
            .mappings()
            .one()
        )
        return dict(row)

    def lock_payment_order(self, order_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, code, wallet_id, gateway, amount, status,
                           idempotency_key, gateway_tx_id, failure_reason,
                           created_at, settled_at
                    FROM payment_orders
                    WHERE id = :oid
                    FOR UPDATE
                    """
                ),
                {"oid": order_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def lock_due_orders(self, wallet_id: uuid.UUID, created_before: datetime) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, code FROM payment_orders
                    WHERE wallet_id = :wid AND status = 'PENDING' AND created_at <= :before
                    ORDER BY id
                    FOR UPDATE
                    """
                ),
                {"wid": wallet_id, "before": created_before},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def mark_order_settled(
        self,
        *,
        order_id: uuid.UUID,
        status: str,
        gateway_tx_id: str | None = None,
        failure_reason: str | None = None,
        settled_at: datetime | None = None,
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE payment_orders
                    SET status = :status,
                        gateway_tx_id = COALESCE(:gtx, gateway_tx_id),
                        failure_reason = :reason,
                        settled_at = COALESCE(:settled_at, now())
                    WHERE id = :oid
                    RETURNING id, code, wallet_id, gateway, amount, status,
                              idempotency_key, gateway_tx_id, failure_reason,
                              created_at, settled_at
                    """
                ),
                {
                    "oid": order_id,
                    "status": status,
                    "gtx": gateway_tx_id,
                    "reason": failure_reason,
                    "settled_at": settled_at,
                },
            )
            .mappings()
            .one()
        )
        return dict(row)
