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
        """Số dư khả dụng luôn tính từ sổ cái wallet_transactions.

        Loại trừ DEBT (ghi nợ riêng ở debt_balance) và tiền cọc thẻ
        (CARD_DEPOSIT, DEPOSIT_REFUND) vì tiền cọc không phải số dư để đi xe.
        """
        val = self.db.execute(
            text(
                """
                SELECT COALESCE(SUM(amount), 0)
                FROM wallet_transactions
                WHERE wallet_id = :wid
                  AND type NOT IN ('DEBT', 'CARD_DEPOSIT', 'DEPOSIT_REFUND')
                """
            ),
            {"wid": wallet_id},
        ).scalar_one()
        return int(val)

    def compute_today_spent(self, wallet_id: uuid.UUID, today_date: date, tz: str) -> int:
        """Tiền lượt đi trong ngày, đã trừ hoàn chênh; bút toán không gắn lượt tính theo ngày ghi."""
        val = self.db.execute(
            text(
                """
                SELECT COALESCE(SUM(-w.amount), 0)
                FROM wallet_transactions w
                LEFT JOIN scan_logs sl ON sl.id = w.scan_log_id
                LEFT JOIN scan_logs on_sl ON on_sl.id = sl.matched_on_id
                WHERE w.wallet_id = :wid
                  AND w.type IN ('FARE', 'FARE_ADJUST_CHARGE', 'FARE_ADJUST_REFUND')
                  AND (COALESCE(on_sl.scanned_at, sl.scanned_at, w.created_at) AT TIME ZONE :tz)::date = :today
                """
            ),
            {"wid": wallet_id, "today": today_date, "tz": tz},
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
                    WITH running AS (
                        SELECT wt.id, wt.type, wt.amount, wt.created_at,
                               wt.scan_log_id, wt.payment_order_id,
                               -- cùng bộ loại trừ với compute_balance
                               SUM(CASE WHEN wt.type IN ('DEBT', 'CARD_DEPOSIT', 'DEPOSIT_REFUND') THEN 0 ELSE wt.amount END) OVER (
                                   PARTITION BY wt.wallet_id
                                   ORDER BY wt.created_at ASC, wt.id ASC
                                   ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                               ) AS balance_after
                        FROM wallet_transactions wt
                        WHERE wt.wallet_id = :wid
                    )
                    SELECT r.id, r.type, r.amount, r.balance_after, r.created_at,
                           r.scan_log_id,
                           sl.scanned_at AS scan_scanned_at,
                           rt.id AS scan_route_id,
                           rt.ref AS scan_route_ref,
                           rt.name AS scan_route_name,
                           po.gateway
                    FROM running r
                    LEFT JOIN payment_orders po ON po.id = r.payment_order_id
                    LEFT JOIN scan_logs sl ON sl.id = r.scan_log_id
                    LEFT JOIN trips tp ON tp.id = sl.trip_id
                    LEFT JOIN shifts sh ON sh.id = tp.shift_id
                    LEFT JOIN routes rt ON rt.id = sh.route_id
                    ORDER BY r.created_at DESC, r.id DESC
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

    def get_managed_card_owner(self, card_id: uuid.UUID, manager_id: uuid.UUID) -> uuid.UUID | None:
        """Chủ của thẻ mà `manager_id` đang quản lý hộ; thẻ đã trả thì không còn quản lý."""
        return self.db.execute(
            text(
                """
                SELECT owner_user_id FROM physical_cards
                WHERE id = :cid AND managed_by_user_id = :uid AND status <> 'RETURNED'
                """
            ),
            {"cid": card_id, "uid": manager_id},
        ).scalar_one_or_none()

    def get_payee_account(self) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text("SELECT bank_bin, account_number, account_name FROM payee_accounts ORDER BY seq DESC LIMIT 1")
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_order_by_id_for_user(
        self, order_id: uuid.UUID, user_id: uuid.UUID, *, managed_key_prefix: str
    ) -> dict[str, Any] | None:
        """Lệnh của ví mình, hoặc lệnh chính mình nạp hộ khi vẫn đang quản lý thẻ của chủ ví."""
        row = (
            self.db.execute(
                text(
                    """
                    SELECT po.id, po.code, po.wallet_id, po.gateway, po.amount, po.status,
                           po.idempotency_key, po.gateway_tx_id, po.failure_reason,
                           po.created_at, po.settled_at, w.user_id
                    FROM payment_orders po
                    JOIN wallets w ON w.id = po.wallet_id
                    WHERE po.id = :oid
                      AND (w.user_id = :uid OR (
                          starts_with(po.idempotency_key, :prefix)
                          AND EXISTS (
                              SELECT 1 FROM physical_cards pc
                              WHERE pc.owner_user_id = w.user_id
                                AND pc.managed_by_user_id = :uid
                                AND pc.status <> 'RETURNED'
                          )
                      ))
                    """
                ),
                {"oid": order_id, "uid": user_id, "prefix": managed_key_prefix},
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
                      AND gateway <> 'VIETQR'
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

    # ---------- BE07: Stop bands, Time bands, Passes ----------
    def get_reachable_fare(self, fare_group_id: uuid.UUID, route_id: uuid.UUID, direction: str, at_date: date) -> int | None:
        return self.db.execute(
            text("SELECT tb_reachable_fare(:g, :r, :dir, :d)"),
            {"g": fare_group_id, "r": route_id, "dir": direction, "d": at_date},
        ).scalar()

    def list_route_directions(self, route_id: uuid.UUID, at_date: date) -> list[str]:
        return [
            str(x)
            for x in self.db.execute(
                text(
                    """
                    SELECT DISTINCT direction FROM route_stops
                    WHERE route_id = :r AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                    """
                ),
                {"r": route_id, "d": at_date},
            ).scalars()
        ]

    def list_passes_for_recalc(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT p.id, p.kind, p.purchased_at, p.activated_at, p.activate_before, p.valid_until,
                           p.fare_group_id,
                           ARRAY(SELECT pr.route_id FROM pass_routes pr WHERE pr.pass_id = p.id) AS route_ids
                    FROM passes p
                    WHERE p.user_id = :uid AND p.cancelled_at IS NULL
                    ORDER BY p.purchased_at, p.id
                    FOR UPDATE
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_stop_bands_at(self, fare_group_id: uuid.UUID, at_date: date) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, fare_group_id, from_stops, to_stops, fare
                    FROM fare_stop_bands
                    WHERE fare_group_id = :fg_id
                      AND valid_from <= :at_date
                      AND (valid_to IS NULL OR valid_to >= :at_date)
                    ORDER BY from_stops ASC
                    """
                ),
                {"fg_id": fare_group_id, "at_date": at_date},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_off_peak_percent_at(self, at_date: date, local_time: Any) -> int:
        val = self.db.execute(
            text(
                """
                SELECT discount_percent
                FROM time_bands
                WHERE valid_from <= :at_date
                  AND (valid_to IS NULL OR valid_to >= :at_date)
                  AND start_time <= :local_time
                  AND end_time > :local_time
                ORDER BY discount_percent DESC
                LIMIT 1
                """
            ),
            {"at_date": at_date, "local_time": local_time},
        ).scalar()
        return int(val) if val is not None else 0

    def list_pass_prices_at(self, at_date: date) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT DISTINCT ON (kind, COALESCE(fare_group_id, '00000000-0000-0000-0000-000000000000'::uuid))
                           id, kind, fare_group_id, price
                    FROM pass_prices
                    WHERE valid_from <= :at_date
                      AND (valid_to IS NULL OR valid_to >= :at_date)
                    ORDER BY kind, COALESCE(fare_group_id, '00000000-0000-0000-0000-000000000000'::uuid), valid_from DESC
                    """
                ),
                {"at_date": at_date},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_pass_price_at(self, kind: str, fare_group_id: uuid.UUID | None, at_date: date) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, kind, fare_group_id, price
                    FROM pass_prices
                    WHERE kind = :kind
                      AND (
                          (CAST(:fg_id AS uuid) IS NULL AND fare_group_id IS NULL)
                          OR fare_group_id = CAST(:fg_id AS uuid)
                      )
                      AND valid_from <= :at_date
                      AND (valid_to IS NULL OR valid_to >= :at_date)
                    ORDER BY valid_from DESC
                    LIMIT 1
                    """
                ),
                {"kind": kind, "fg_id": fare_group_id, "at_date": at_date},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_user_concession_at(self, user_id: uuid.UUID, at_date: date) -> str:
        row = (
            self.db.execute(
                text("SELECT concession, concession_until FROM users WHERE id = :uid"),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        if not row:
            return "NONE"
        concession = str(row["concession"] or "NONE")
        until = row.get("concession_until")
        if concession == "STUDENT" and until is not None and until < at_date:
            return "NONE"
        return concession

    def get_valid_pass_for_scan(
        self,
        user_id: uuid.UUID,
        route_id: uuid.UUID,
        fare_group_id: uuid.UUID | None,
        occurred_at: datetime,
    ) -> dict[str, Any] | None:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT p.id, p.kind, p.activated_at, p.activate_before, p.valid_until,
                           p.fare_group_id,
                           ARRAY(SELECT pr.route_id FROM pass_routes pr WHERE pr.pass_id = p.id) AS route_ids
                    FROM passes p
                    WHERE p.user_id = :uid
                      AND p.cancelled_at IS NULL
                      AND p.purchased_at <= :ts
                      AND (
                          (p.activated_at IS NOT NULL AND p.activated_at <= :ts AND p.valid_until >= :ts)
                          OR (p.activated_at IS NULL AND p.activate_before >= :ts)
                      )
                    ORDER BY (p.activated_at IS NOT NULL) DESC, p.purchased_at ASC
                    """
                ),
                {"uid": user_id, "ts": occurred_at},
            )
            .mappings()
            .all()
        )
        for r in rows:
            d = dict(r)
            if d["fare_group_id"] is not None and fare_group_id is not None and d["fare_group_id"] != fare_group_id:
                continue
            route_ids = [str(x) for x in (d.get("route_ids") or [])]
            if d["kind"] == "MONTH_ROUTE" and str(route_id) not in route_ids:
                continue
            return d
        return None

    def activate_pass_if_needed(self, pass_row: dict[str, Any], occurred_at: datetime) -> bool:
        """False nếu vé không còn kích hoạt được (vừa bị hủy)."""
        if pass_row.get("activated_at") is not None:
            return True
        kind = pass_row["kind"]
        if kind == "DAY":
            days = 1
        elif kind == "WEEK":
            days = 7
        else:
            days = 30
        res = self.db.execute(
            text(
                """
                UPDATE passes
                SET activated_at = :ts,
                    valid_until = :ts + make_interval(days => :days)
                WHERE id = :pid AND activated_at IS NULL AND cancelled_at IS NULL
                """
            ),
            {"pid": pass_row["id"], "ts": occurred_at, "days": days},
        )
        return res.rowcount > 0

    def list_user_passes(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT p.id, p.user_id, p.kind, p.price, p.purchased_at,
                           p.activated_at, p.activate_before, p.valid_until,
                           p.fare_group_id, p.cancelled_at,
                           ARRAY(SELECT pr.route_id FROM pass_routes pr WHERE pr.pass_id = p.id) AS route_ids
                    FROM passes p
                    WHERE p.user_id = :uid
                    ORDER BY p.purchased_at DESC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_pass_by_id_for_user(self, pass_id: uuid.UUID, user_id: uuid.UUID, *, for_update: bool = False) -> dict[str, Any] | None:
        suffix = " FOR UPDATE" if for_update else ""
        row = (
            self.db.execute(
                text(
                    f"""
                    SELECT p.id, p.user_id, p.kind, p.price, p.purchased_at,
                           p.activated_at, p.activate_before, p.valid_until,
                           p.fare_group_id, p.cancelled_at
                    FROM passes p
                    WHERE p.id = :pid AND p.user_id = :uid
                    {suffix}
                    """
                ),
                {"pid": pass_id, "uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_pass_by_tx_idem_key(self, idem_key: str) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT p.id, p.user_id, p.kind, p.price, p.purchased_at,
                           p.activated_at, p.activate_before, p.valid_until,
                           p.fare_group_id, p.cancelled_at,
                           ARRAY(SELECT pr.route_id FROM pass_routes pr WHERE pr.pass_id = p.id) AS route_ids
                    FROM wallet_transactions wt
                    JOIN passes p ON p.id = wt.pass_id
                    WHERE wt.idempotency_key = :idem
                    LIMIT 1
                    """
                ),
                {"idem": idem_key},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def insert_pass(
        self,
        *,
        pass_id: uuid.UUID,
        user_id: uuid.UUID,
        kind: str,
        price: int,
        activate_before: datetime,
        fare_group_id: uuid.UUID | None,
        route_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    INSERT INTO passes (id, user_id, kind, price, activate_before, fare_group_id)
                    VALUES (:id, :uid, :kind, :price, :ab, :fg_id)
                    RETURNING id, user_id, kind, price, purchased_at, activated_at,
                              activate_before, valid_until, fare_group_id, cancelled_at
                    """
                ),
                {
                    "id": pass_id,
                    "uid": user_id,
                    "kind": kind,
                    "price": price,
                    "ab": activate_before,
                    "fg_id": fare_group_id,
                },
            )
            .mappings()
            .one()
        )
        if route_id is not None:
            self.db.execute(
                text("INSERT INTO pass_routes (pass_id, route_id) VALUES (:pid, :rid) ON CONFLICT DO NOTHING"),
                {"pid": pass_id, "rid": route_id},
            )
        return dict(row)

    def insert_pass_ledger_tx(
        self,
        *,
        wallet_id: uuid.UUID,
        tx_type: str,
        amount: int,
        pass_id: uuid.UUID,
        idempotency_key: str,
    ) -> bool:
        res = self.db.execute(
            text(
                """
                INSERT INTO wallet_transactions (id, wallet_id, type, amount, pass_id, idempotency_key)
                VALUES (:id, :wid, :type, :amount, :pid, :idem)
                ON CONFLICT (idempotency_key) DO NOTHING
                """
            ),
            {
                "id": uuid.uuid4(),
                "wid": wallet_id,
                "type": tx_type,
                "amount": int(amount),
                "pid": pass_id,
                "idem": idempotency_key,
            },
        )
        return res.rowcount > 0

    def cancel_pass_row(self, pass_id: uuid.UUID) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE passes
                    SET cancelled_at = now()
                    WHERE id = :pid AND activated_at IS NULL AND cancelled_at IS NULL
                    RETURNING id, user_id, kind, price, purchased_at, activated_at,
                              activate_before, valid_until, fare_group_id, cancelled_at
                    """
                ),
                {"pid": pass_id},
            )
            .mappings()
            .one()
        )
        return dict(row)

    def get_route_stops_at(self, route_id: uuid.UUID, direction: str, at_date: date) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT rs.seq, s.name, s.lat, s.lng
                    FROM route_stops rs
                    JOIN stops s ON s.id = rs.stop_id
                    WHERE rs.route_id = :rid
                      AND rs.direction = :direction
                      AND rs.valid_from <= :at_date
                      AND (rs.valid_to IS NULL OR rs.valid_to >= :at_date)
                    ORDER BY rs.seq ASC
                    """
                ),
                {"rid": route_id, "direction": direction, "at_date": at_date},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    # ---------- BE07: Period spend for transfer & cap ----------
    def get_recent_boarding_for_transfer(
        self,
        user_id: uuid.UUID,
        before_time: datetime,
        window_minutes: int,
    ) -> dict[str, Any] | None:
        """Lượt gần nhất trong cửa sổ.

        transfer_used: lượt đó đã là chặng miễn phí, hoặc đã có chặng miễn phí dựa vào nó
        (kể cả lượt đi sau nhưng đồng bộ về trước).
        """
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sl.id, sl.scanned_at, t.shift_id, sh.route_id,
                           v.fare_rule = 'TRANSFER' OR EXISTS (
                               SELECT 1 FROM scan_logs used
                               JOIN v_ride_fares uv ON uv.scan_log_id = used.id
                               WHERE used.user_id = sl.user_id AND used.tap = 'ON' AND used.pos_result = 'GREEN'
                                 AND uv.fare_rule = 'TRANSFER'
                                 AND used.scanned_at > sl.scanned_at
                                 AND used.scanned_at <= sl.scanned_at + make_interval(mins => :mins)
                           ) AS transfer_used
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    JOIN v_ride_fares v ON v.scan_log_id = sl.id
                    WHERE sl.user_id = :uid
                      AND sl.tap = 'ON'
                      AND sl.pos_result = 'GREEN'
                      AND sl.method IN ('QR', 'NFC')
                      AND sl.scanned_at < :before_time
                      AND sl.scanned_at >= :before_time - make_interval(mins => :mins)
                      AND v.fare_rule NOT IN
                          ('PASS', 'AGE_FREE', 'ELDERLY_FLAT', 'CHILD_FLAT', 'CASH', 'MANUAL_FREE', 'VEHICLE_TRANSFER')
                    ORDER BY sl.scanned_at DESC
                    LIMIT 1
                    """
                ),
                {"uid": user_id, "before_time": before_time, "mins": window_minutes},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_cap_stats_in_range(
        self,
        user_id: uuid.UUID,
        start_ts: datetime,
        end_ts: datetime,
        *,
        before_ts: datetime,
        exclude_scan_id: uuid.UUID | None = None,
    ) -> tuple[int, int]:
        """(tổng đã thu, giá xét trần cao nhất) của các lượt tới bước 6, đi trước before_ts.

        Số đã thu và cách tính lấy từ v_ride_fares; dòng cũ chưa có cap_fare dùng số đã thu.
        """
        row = self.db.execute(
            text(
                """
                SELECT COALESCE(SUM(v.fare), 0) AS spent,
                       COALESCE(MAX(COALESCE(v.cap_fare, v.fare)), 0) AS max_fare
                FROM scan_logs sl
                JOIN v_ride_fares v ON v.scan_log_id = sl.id
                WHERE sl.user_id = :uid
                  AND sl.tap = 'ON'
                  AND sl.pos_result = 'GREEN'
                  AND sl.method IN ('QR', 'NFC')
                  AND sl.scanned_at >= :start_ts
                  AND sl.scanned_at < :end_ts
                  AND sl.scanned_at < :before_ts
                  AND (CAST(:exclude_id AS uuid) IS NULL OR sl.id <> CAST(:exclude_id AS uuid))
                  AND v.fare_rule NOT IN
                      ('PASS', 'AGE_FREE', 'ELDERLY_FLAT', 'CHILD_FLAT', 'CASH', 'MANUAL_FREE', 'VEHICLE_TRANSFER', 'TRANSFER')
                """
            ),
            {
                "uid": user_id,
                "start_ts": start_ts,
                "end_ts": end_ts,
                "before_ts": before_ts,
                "exclude_id": exclude_scan_id,
            },
        ).one()
        return int(row[0] or 0), int(row[1] or 0)

    # ---------- BE07: Active trip, vehicle positions, exit confirm, ratings ----------
    def get_active_boarding_for_user(
        self, user_id: uuid.UUID, window_hours: int = 3, *, at: datetime | None = None
    ) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sl.id AS scan_on_id,
                           sl.trip_id,
                           sh.route_id,
                           r.ref AS route_ref,
                           r.name AS route_name,
                           t.direction,
                           t.incident,
                           sh.vehicle_plate,
                           sl.scanned_at AS boarded_at,
                           sl.stop_seq AS board_stop_seq,
                           v.fare AS fare_charged,
                           sl.exit_methods,
                           sl.method,
                           sl.fare_rule_applied,
                           sl.concession
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    JOIN routes r ON r.id = sh.route_id
                    JOIN v_ride_fares v ON v.scan_log_id = sl.id
                    WHERE sl.user_id = :uid
                      AND sl.tap = 'ON'
                      AND sl.pos_result = 'GREEN'
                      AND sl.method IN ('QR', 'NFC')
                      AND sl.scanned_at >= COALESCE(CAST(:at AS timestamptz), now()) - make_interval(hours => :hrs)
                      AND (CAST(:at AS timestamptz) IS NULL OR sl.scanned_at < CAST(:at AS timestamptz))
                      AND NOT EXISTS (
                          SELECT 1 FROM scan_logs off_sl
                          WHERE off_sl.tap = 'OFF' AND off_sl.matched_on_id = sl.id
                      )
                    ORDER BY sl.scanned_at DESC
                    LIMIT 1
                    """
                ),
                {"uid": user_id, "hrs": window_hours, "at": at},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_boarding_scan_for_exit(self, scan_on_id: uuid.UUID, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sl.id AS scan_on_id,
                           sl.trip_id,
                           sh.route_id,
                           r.ref AS route_ref,
                           r.name AS route_name,
                           t.direction,
                           t.incident,
                           sh.vehicle_plate,
                           sl.scanned_at AS boarded_at,
                           sl.stop_seq AS board_stop_seq,
                           v.fare AS fare_charged,
                           sl.exit_methods,
                           sl.method,
                           sl.fare_rule_applied,
                           sl.concession,
                           EXISTS (
                               SELECT 1 FROM scan_logs off_sl
                               WHERE off_sl.tap = 'OFF' AND off_sl.matched_on_id = sl.id
                           ) AS already_exited
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    JOIN routes r ON r.id = sh.route_id
                    JOIN v_ride_fares v ON v.scan_log_id = sl.id
                    WHERE sl.id = :sid AND sl.user_id = :uid AND sl.tap = 'ON'
                      AND sl.pos_result = 'GREEN' AND sl.method IN ('QR', 'NFC')
                    """
                ),
                {"sid": scan_on_id, "uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_exit_by_id(self, exit_id: uuid.UUID, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT o.id, o.user_id, o.matched_on_id, o.stop_seq, o.gps_check, o.bus_distance_m, o.fare_charged,
                           COALESCE((SELECT SUM(w.amount) FROM wallet_transactions w
                                     WHERE w.scan_log_id = o.id AND w.type = 'FARE_ADJUST_REFUND'), 0) AS refunded
                    FROM scan_logs o
                    WHERE o.id = :id AND o.user_id = :uid AND o.tap = 'OFF'
                    """
                ),
                {"id": exit_id, "uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_vehicle_positions_for_trip(
        self,
        trip_id: uuid.UUID | None,
        vehicle_plate: str | None,
        since: datetime,
        until: datetime,
    ) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT lat, lng, COALESCE(accuracy_m, 10.0) AS accuracy_m, recorded_at
                    FROM vehicle_positions
                    WHERE recorded_at >= :since AND recorded_at <= :until
                      AND (
                          trip_id = CAST(:trip_id AS uuid)
                          OR vehicle_plate = CAST(:plate AS text)
                      )
                    ORDER BY recorded_at DESC
                    LIMIT 500
                    """
                ),
                {"trip_id": trip_id, "plate": vehicle_plate, "since": since, "until": until},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def insert_exit_scan_log(
        self,
        *,
        exit_id: uuid.UUID,
        device_id: uuid.UUID,
        matched_on_id: uuid.UUID,
        user_id: uuid.UUID,
        stop_seq: int,
        vehicle_plate: str | None,
        lat1: float,
        lng1: float,
        lat2: float,
        lng2: float,
        measured_at: datetime,
        gps_check: str,
        bus_distance_m: int | None,
        final_fare: int,
        rule_applied: str,
        cap_fare: int | None,
    ) -> bool:
        res = self.db.execute(
            text(
                """
                INSERT INTO scan_logs (
                    id, device_id, device_seq, tap, vehicle_plate, stop_seq, stop_source,
                    matched_on_id, method, user_id, scanned_at, lat, lng, confirm_lat, confirm_lng,
                    gps_check, bus_distance_m, mode, pos_result, fare_charged, fare_rule_applied, cap_fare, synced_at
                )
                VALUES (
                    :id, :device_id, NULL, 'OFF', :plate, :stop_seq, 'GPS',
                    :matched_on_id, 'APP_GPS', :uid, :scanned_at, :lat1, :lng1, :lat2, :lng2,
                    :gps_check, :bus_distance_m, 'ONLINE', 'GREEN', :final_fare, :rule, :cap_fare, now()
                )
                ON CONFLICT DO NOTHING
                """
            ),
            {
                "id": exit_id,
                "device_id": device_id,
                "plate": vehicle_plate,
                "stop_seq": stop_seq,
                "matched_on_id": matched_on_id,
                "uid": user_id,
                "scanned_at": measured_at,
                "lat1": lat1,
                "lng1": lng1,
                "lat2": lat2,
                "lng2": lng2,
                "gps_check": gps_check,
                "bus_distance_m": bus_distance_m,
                "final_fare": final_fare,
                "rule": rule_applied,
                "cap_fare": cap_fare,
            },
        )
        return res.rowcount > 0

    def upsert_trip_rating(
        self,
        *,
        scan_log_id: uuid.UUID,
        user_id: uuid.UUID,
        crowd: str | None,
        stars: int | None,
    ) -> bool:
        owned = self.db.execute(
            text("SELECT 1 FROM scan_logs WHERE id = :sid AND user_id = :uid"),
            {"sid": scan_log_id, "uid": user_id},
        ).scalar()
        if not owned:
            return False
        self.db.execute(
            text(
                """
                INSERT INTO trip_ratings (scan_log_id, crowd, stars)
                VALUES (:sid, :crowd, :stars)
                ON CONFLICT (scan_log_id) DO NOTHING
                """
            ),
            {"sid": scan_log_id, "crowd": crowd, "stars": stars},
        )
        return True

    def get_user_primary_device_id(self, user_id: uuid.UUID) -> uuid.UUID | None:
        return self.db.execute(
            text(
                """
                SELECT id FROM devices
                WHERE user_id = :uid AND kind = 'PASSENGER_PHONE' AND status = 'ACTIVE'
                ORDER BY last_used_at DESC NULLS LAST, enrolled_at DESC NULLS LAST
                LIMIT 1
                """
            ),
            {"uid": user_id},
        ).scalar_one_or_none()

    def add_exit_review_flag(
        self, *, kind: str, user_id: uuid.UUID, scan_log_id: uuid.UUID | None, evidence: str
    ) -> None:
        """Không tạo thêm khi cờ cùng loại, cùng lượt còn OPEN (người gọi đã khóa ví nên không đua)."""
        self.db.execute(
            text(
                """
                INSERT INTO review_flags (id, kind, target_type, target_id, scan_log_id, evidence, status)
                SELECT :id, :kind, 'USER', :uid, CAST(:scan_id AS uuid), CAST(:ev AS jsonb), 'OPEN'
                WHERE NOT EXISTS (
                    SELECT 1 FROM review_flags
                    WHERE kind = :kind AND target_type = 'USER' AND target_id = :uid AND status = 'OPEN'
                      AND scan_log_id IS NOT DISTINCT FROM CAST(:scan_id AS uuid)
                )
                """
            ),
            {"id": uuid.uuid4(), "kind": kind, "uid": user_id, "scan_id": scan_log_id, "ev": evidence},
        )

    # ---------- N2: Passenger cards ----------
    def list_passenger_cards(self, user_id: uuid.UUID) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        owned = (
            self.db.execute(
                text(
                    """
                    SELECT id, uid, card_type, status, owner_user_id, managed_by_user_id,
                           deposit_amount, expiry_date, issued_at, locked_at
                    FROM physical_cards
                    WHERE owner_user_id = :uid
                    ORDER BY issued_at DESC NULLS LAST, id ASC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        managed = (
            self.db.execute(
                text(
                    """
                    SELECT pc.id, pc.uid, pc.card_type, pc.status, pc.owner_user_id, pc.managed_by_user_id,
                           pc.deposit_amount, pc.expiry_date, pc.issued_at, pc.locked_at,
                           u.full_name AS owner_name,
                           COALESCE(w.debt_balance, 0)::integer AS debt_balance,
                           COALESCE((SELECT SUM(wt.amount) FROM wallet_transactions wt WHERE wt.wallet_id = w.id), 0)::integer AS balance
                    FROM physical_cards pc
                    JOIN users u ON u.id = pc.owner_user_id
                    LEFT JOIN wallets w ON w.user_id = pc.owner_user_id
                    WHERE pc.managed_by_user_id = :uid AND pc.owner_user_id <> :uid
                    ORDER BY pc.issued_at DESC NULLS LAST, pc.id ASC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in owned], [dict(r) for r in managed]

    def get_card_for_passenger(self, card_id: uuid.UUID, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, uid, card_type, status, owner_user_id, managed_by_user_id,
                           deposit_amount, expiry_date, issued_at, locked_at
                    FROM physical_cards
                    WHERE id = :cid AND (owner_user_id = :uid OR managed_by_user_id = :uid)
                    FOR UPDATE
                    """
                ),
                {"cid": card_id, "uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def lock_card_lost(self, card_id: uuid.UUID) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE physical_cards
                    SET status = 'LOCKED', locked_at = now()
                    WHERE id = :cid
                    RETURNING id, uid, card_type, status, owner_user_id, managed_by_user_id,
                              deposit_amount, expiry_date, issued_at, locked_at
                    """
                ),
                {"cid": card_id},
            )
            .mappings()
            .one()
        )
        self.db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, reason, version)
                VALUES (:id, 'CARD', :tid, 'LOST', :ver)
                """
            ),
            {"id": uuid.uuid4(), "tid": card_id, "ver": next_blacklist_version(self.db)},
        )
        return dict(row)

    def insert_review_flag(
        self,
        *,
        kind: str,
        target_type: str,
        target_id: uuid.UUID,
        scan_log_id: uuid.UUID | None,
        evidence: dict[str, Any],
    ) -> None:
        import json as _json
        self.db.execute(
            text(
                """
                INSERT INTO review_flags (id, kind, target_type, target_id, scan_log_id, evidence, status)
                VALUES (:id, :kind, :tt, :tid, :slid, CAST(:ev AS jsonb), 'OPEN')
                """
            ),
            {
                "id": uuid.uuid4(),
                "kind": kind,
                "tt": target_type,
                "tid": target_id,
                "slid": scan_log_id,
                "ev": _json.dumps(evidence, ensure_ascii=False),
            },
        )

    # ---------- BE07: Device key, pending exit requests, late offline recalc ----------
    def get_user_active_device(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, public_key, status
                    FROM devices
                    WHERE user_id = :uid AND kind = 'PASSENGER_PHONE' AND status = 'ACTIVE'
                    ORDER BY last_used_at DESC NULLS LAST, enrolled_at DESC NULLS LAST
                    LIMIT 1
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def upsert_pending_exit_request(
        self,
        *,
        exit_id: uuid.UUID,
        user_id: uuid.UUID,
        device_id: uuid.UUID,
        scan_on_id: uuid.UUID | None,
        lat1: float,
        lng1: float,
        accuracy1_m: float,
        measured_at1: datetime,
        lat2: float,
        lng2: float,
        accuracy2_m: float,
        measured_at2: datetime,
        is_mocked: bool,
        offline_samples_json: str,
        signature: str | None,
        expires_at: datetime,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO pending_exit_requests (
                    exit_id, user_id, device_id, scan_on_id,
                    lat1, lng1, accuracy1_m, measured_at1,
                    lat2, lng2, accuracy2_m, measured_at2,
                    is_mocked, offline_samples, signature, status, expires_at
                )
                VALUES (
                    :exit_id, :uid, :dev_id, :scan_on_id,
                    :lat1, :lng1, :acc1, :t1,
                    :lat2, :lng2, :acc2, :t2,
                    :mocked, CAST(:samples AS jsonb), :sig, 'PENDING', :exp
                )
                ON CONFLICT (exit_id) DO NOTHING
                """
            ),
            {
                "exit_id": exit_id,
                "uid": user_id,
                "dev_id": device_id,
                "scan_on_id": scan_on_id,
                "lat1": lat1,
                "lng1": lng1,
                "acc1": accuracy1_m,
                "t1": measured_at1,
                "lat2": lat2,
                "lng2": lng2,
                "acc2": accuracy2_m,
                "t2": measured_at2,
                "mocked": is_mocked,
                "samples": offline_samples_json,
                "sig": signature,
                "exp": expires_at,
            },
        )

    def list_pending_exits_for_user(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT *
                    FROM pending_exit_requests
                    WHERE user_id = :uid AND status = 'PENDING'
                    ORDER BY measured_at2 ASC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def mark_pending_exit(
        self,
        *,
        exit_id: uuid.UUID,
        status: str,
        result_json: str | None = None,
        matched_scan_on_id: uuid.UUID | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                UPDATE pending_exit_requests
                SET status = :status,
                    result_json = CAST(:res AS jsonb),
                    matched_scan_on_id = COALESCE(:on_id, matched_scan_on_id),
                    processed_at = now()
                WHERE exit_id = :exit_id
                """
            ),
            {
                "exit_id": exit_id,
                "status": status,
                "res": result_json,
                "on_id": matched_scan_on_id,
            },
        )

    def create_notification(
        self,
        *,
        user_id: uuid.UUID,
        kind: str,
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
    ) -> None:
        import json as _json
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :uid, :kind, :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "uid": user_id,
                "kind": kind,
                "title": title,
                "body": body,
                "data": _json.dumps(data or {}, ensure_ascii=False),
            },
        )

    def list_user_boarding_scans_since(self, user_id: uuid.UUID, start_ts: datetime) -> list[dict[str, Any]]:
        """Lượt QR/NFC hợp lệ từ start_ts, theo giờ đi, kèm số đã thu và cách tính hiện hành."""
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT sl.id, sl.scanned_at, sl.method, sl.concession, sl.stop_seq AS board_stop_seq,
                           sh.route_id, t.direction,
                           v.fare, v.fare_rule, v.cap_fare, v.complaint_refunded,
                           off_sl.id AS exit_id, off_sl.stop_seq AS off_stop_seq
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    JOIN v_ride_fares v ON v.scan_log_id = sl.id
                    LEFT JOIN LATERAL (
                        SELECT o.id, o.stop_seq
                        FROM scan_logs o
                        WHERE o.tap = 'OFF' AND o.matched_on_id = sl.id
                        ORDER BY o.scanned_at DESC
                        LIMIT 1
                    ) off_sl ON TRUE
                    WHERE sl.user_id = :uid
                      AND sl.tap = 'ON'
                      AND sl.pos_result = 'GREEN'
                      AND sl.method IN ('QR', 'NFC')
                      AND sl.scanned_at >= :start_ts
                    ORDER BY sl.scanned_at ASC, sl.id ASC
                    """
                ),
                {"uid": user_id, "start_ts": start_ts},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_last_transfer_candidate_before(self, user_id: uuid.UUID, ts: datetime) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sl.scanned_at, sh.route_id, v.fare_rule
                    FROM scan_logs sl
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    JOIN v_ride_fares v ON v.scan_log_id = sl.id
                    WHERE sl.user_id = :uid AND sl.tap = 'ON' AND sl.pos_result = 'GREEN'
                      AND sl.method IN ('QR', 'NFC') AND sl.scanned_at < :ts
                      AND v.fare_rule NOT IN
                          ('PASS', 'AGE_FREE', 'ELDERLY_FLAT', 'CHILD_FLAT', 'CASH', 'MANUAL_FREE', 'VEHICLE_TRANSFER')
                    ORDER BY sl.scanned_at DESC, sl.id DESC
                    LIMIT 1
                    """
                ),
                {"uid": user_id, "ts": ts},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def upsert_scan_fare_state(self, scan_log_id: uuid.UUID, fare_rule: str, cap_fare: int | None) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO scan_fare_states (scan_log_id, fare_rule, cap_fare)
                VALUES (:id, :rule, :cap)
                ON CONFLICT (scan_log_id) DO UPDATE
                SET fare_rule = EXCLUDED.fare_rule, cap_fare = EXCLUDED.cap_fare, updated_at = now()
                """
            ),
            {"id": scan_log_id, "rule": fare_rule, "cap": cap_fare},
        )

    def set_pass_activation(self, pass_id: uuid.UUID, activated_at: datetime | None, valid_until: datetime | None) -> None:
        self.db.execute(
            text("UPDATE passes SET activated_at = :a, valid_until = :v WHERE id = :pid AND cancelled_at IS NULL"),
            {"pid": pass_id, "a": activated_at, "v": valid_until},
        )

    def scan_log_exists(self, scan_id: uuid.UUID) -> bool:
        return self.db.execute(text("SELECT 1 FROM scan_logs WHERE id = :id"), {"id": scan_id}).scalar() is not None

    def has_exit_after(self, user_id: uuid.UUID, window_hours: int, at: datetime) -> bool:
        """Lượt lên gần nhất trước `at` đã được xác nhận xuống bằng lần đo sau `at` (cùng một lần xuống xe)."""
        val = self.db.execute(
            text(
                """
                SELECT (SELECT o.scanned_at FROM scan_logs o
                        WHERE o.tap = 'OFF' AND o.matched_on_id = sl.id
                        ORDER BY o.scanned_at DESC LIMIT 1) > :at
                FROM scan_logs sl
                WHERE sl.user_id = :uid AND sl.tap = 'ON' AND sl.pos_result = 'GREEN'
                  AND sl.method IN ('QR', 'NFC')
                  AND sl.scanned_at >= CAST(:at AS timestamptz) - make_interval(hours => :hrs)
                  AND sl.scanned_at < :at
                ORDER BY sl.scanned_at DESC
                LIMIT 1
                """
            ),
            {"uid": user_id, "hrs": window_hours, "at": at},
        ).scalar()
        return bool(val)

    def get_pending_exit(self, exit_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(text("SELECT * FROM pending_exit_requests WHERE exit_id = :id"), {"id": exit_id})
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_latest_recalc_seq(self, scan_on_id: uuid.UUID) -> int:
        val = self.db.execute(
            text(
                """
                SELECT COUNT(*) FROM wallet_transactions
                WHERE idempotency_key LIKE :prefix
                  AND (scan_log_id = :sid OR scan_log_id IN (SELECT id FROM scan_logs WHERE matched_on_id = :sid))
                """
            ),
            {"sid": scan_on_id, "prefix": f"recalc:{scan_on_id}:%"},
        ).scalar()
        return int(val or 0)
