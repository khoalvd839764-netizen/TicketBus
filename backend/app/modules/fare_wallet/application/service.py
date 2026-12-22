from __future__ import annotations

import base64
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.security import DataScope
from app.modules.fare_wallet.domain.fare_engine import FareContext, FarePolicyConfig, FareResult, calculate_fare
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository

ALLOWED_GATEWAYS = {"MOMO", "VNPAY"}


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(str(offset).encode("ascii")).decode("ascii")


def _decode_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        val = int(base64.urlsafe_b64decode(cursor.encode("ascii")).decode("ascii"))
        return max(0, val)
    except Exception:
        return 0


def _serialize_order(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "code": row["code"],
        "amount": int(row["amount"]),
        "gateway": row["gateway"],
        "status": row["status"],
        "created_at": row["created_at"].isoformat(),
        "settled_at": row["settled_at"].isoformat() if row.get("settled_at") else None,
    }


def _split_methods(value: str | None) -> set[str]:
    return {x.strip().upper() for x in (value or "").split(",") if x.strip()}


def _parse_policy_config(raw: dict[str, str]) -> FarePolicyConfig:
    def _int(key: str, default: int) -> int:
        try:
            return int(raw[key])
        except (KeyError, ValueError, TypeError):
            return default

    def _bool(key: str, default: bool) -> bool:
        val = raw.get(key)
        if val is None:
            return default
        return val.strip().lower() in ("true", "1", "yes")

    return FarePolicyConfig(
        elderly_min_age=_int("ELDERLY_MIN_AGE", 60),
        elderly_fare=_int("ELDERLY_FARE", 0),
        infant_max_age=_int("INFANT_MAX_AGE", 6),
        child_max_age=_int("CHILD_MAX_AGE", 16),
        child_fare=_int("CHILD_FARE", 3000),
        student_percent=_int("STUDENT_PERCENT", 50),
        transfer_minutes=_int("TRANSFER_MINUTES", 45),
        cap_day_enabled=_bool("CAP_DAY_ENABLED", True),
        cap_week_enabled=_bool("CAP_WEEK_ENABLED", True),
        cap_day_rides=_int("CAP_DAY_RIDES", 3),
        cap_week_rides=_int("CAP_WEEK_RIDES", 15),
    )


class FareWalletService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = FareWalletRepository(db)
        self.settings = get_settings()

    def today_business_date(self) -> date:
        tz = ZoneInfo(self.settings.business_timezone)
        return datetime.now(tz).date()

    def _business_date_of(self, dt: datetime) -> date:
        tz = ZoneInfo(self.settings.business_timezone)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(tz).date()

    def _get_min_topup(self) -> int:
        raw = self.repo.get_policies_at(self.today_business_date())
        try:
            return max(1000, int(raw.get("MIN_TOPUP", "10000")))
        except ValueError:
            return 10000

    # ---------- Topup ----------
    def get_topup_options(self) -> dict[str, Any]:
        suggested = []
        for part in self.settings.topup_suggested_amounts.split(","):
            part = part.strip()
            if part.isdigit():
                suggested.append(int(part))
        return {
            "min_amount": self._get_min_topup(),
            "suggested_amounts": suggested or [20000, 50000, 100000, 200000],
            "gateways": ["MOMO", "VNPAY"],
        }

    def create_topup_order(
        self,
        scope: DataScope,
        *,
        amount: int,
        gateway: str,
        idempotency_key: str | None,
    ) -> tuple[dict[str, Any], int]:
        clean_key = (idempotency_key or "").strip()
        if not clean_key:
            raise ProblemException(
                status=400,
                code="IDEMPOTENCY_KEY_REQUIRED",
                title="Thiếu Idempotency-Key",
                detail="Bắt buộc gửi header Idempotency-Key khi tạo lệnh nạp tiền.",
            )
        gw = gateway.strip().upper()
        if gw not in ALLOWED_GATEWAYS:
            raise ProblemException(
                status=400,
                code="INVALID_GATEWAY",
                title="Cổng thanh toán không hợp lệ",
                detail="Chỉ hỗ trợ MOMO hoặc VNPAY.",
            )
        min_amount = self._get_min_topup()
        if amount < min_amount:
            raise ProblemException(
                status=400,
                code="INVALID_AMOUNT",
                title="Số tiền không hợp lệ",
                detail=f"Số tiền nạp tối thiểu là {min_amount:,}đ.",
            )

        if amount > self.settings.topup_max_amount:
            raise ProblemException(
                status=400,
                code="INVALID_AMOUNT",
                title="Số tiền không hợp lệ",
                detail=f"Số tiền nạp tối đa là {self.settings.topup_max_amount:,}đ.",
            )

        wallet = self.repo.ensure_wallet(scope.user_id)
        existing = self.repo.get_order_by_idem_key(wallet["id"], clean_key)
        if existing:
            if int(existing["amount"]) != int(amount) or existing["gateway"] != gw:
                raise ProblemException(
                    status=409,
                    code="IDEMPOTENCY_KEY_REUSED",
                    title="Mã Idempotency-Key đã dùng",
                    detail="Mã này đã được dùng cho một lệnh nạp có thông tin khác.",
                )
            return _serialize_order(existing), 200

        code = f"TB-{secrets.token_hex(4).upper()}"
        try:
            with self.db.begin_nested():
                order = self.repo.insert_payment_order(
                    order_id=uuid.uuid4(),
                    code=code,
                    wallet_id=wallet["id"],
                    gateway=gw,
                    amount=amount,
                    idempotency_key=clean_key,
                )
        except IntegrityError as exc:
            existing = self.repo.get_order_by_idem_key(wallet["id"], clean_key)
            if not existing:
                raise
            if int(existing["amount"]) != int(amount) or existing["gateway"] != gw:
                raise ProblemException(
                    status=409,
                    code="IDEMPOTENCY_KEY_REUSED",
                    title="Mã Idempotency-Key đã dùng",
                    detail="Mã này đã được dùng cho một lệnh nạp có thông tin khác.",
                ) from exc
            return _serialize_order(existing), 200

        return _serialize_order(order), 201

    def settle_topup_order(
        self,
        *,
        order_id: uuid.UUID,
        status: str,
        gateway_tx_id: str | None = None,
        failure_reason: str | None = None,
    ) -> dict[str, Any]:
        """Xử lý callback cổng thanh toán giả lập (idempotent, tự trừ nợ khi nạp thành công)."""
        target_status = status.strip().upper()
        if target_status not in ("SUCCEEDED", "FAILED", "PENDING"):
            raise ProblemException(
                status=400,
                code="VALIDATION_ERROR",
                title="Trạng thái không hợp lệ",
                detail="Trạng thái phải là PENDING, SUCCEEDED hoặc FAILED.",
            )
        order = self.repo.lock_payment_order(order_id)
        if not order:
            raise not_found("Lệnh nạp tiền")
        if target_status == "PENDING":
            return _serialize_order(order)
        if order["status"] != "PENDING":
            # Gọi lại lần 2 (kể cả cùng gateway_tx_id): trả kết quả cũ, không cộng lại
            return _serialize_order(order)

        if target_status == "FAILED":
            updated = self.repo.mark_order_settled(
                order_id=order_id,
                status="FAILED",
                gateway_tx_id=gateway_tx_id,
                failure_reason=failure_reason or "Thanh toán thất bại",
            )
            return _serialize_order(updated)

        # Khóa ví trước khi cộng tiền và tự trừ nợ
        wallet = self.repo.lock_wallet_by_id(order["wallet_id"])
        assert wallet is not None
        updated = self.repo.mark_order_settled(
            order_id=order_id,
            status="SUCCEEDED",
            gateway_tx_id=gateway_tx_id or f"MOCK-{order['code']}",
        )
        inserted = self.repo.insert_ledger_tx(
            wallet_id=wallet["id"],
            tx_type="TOPUP",
            amount=int(order["amount"]),
            payment_order_id=order["id"],
            idempotency_key=f"topup:{order['id']}",
        )
        if inserted:
            debt = int(wallet["debt_balance"])
            if debt > 0:
                balance_after_topup = self.repo.compute_balance(wallet["id"])
                repay = min(max(0, balance_after_topup), debt)
                if repay > 0:
                    self.repo.insert_ledger_tx(
                        wallet_id=wallet["id"],
                        tx_type="DEBT_REPAY",
                        amount=-repay,
                        payment_order_id=order["id"],
                        idempotency_key=f"debt_repay:{order['id']}",
                    )
                    new_debt = debt - repay
                    self.repo.set_debt_balance(wallet["id"], new_debt)
                    if new_debt == 0:
                        self.repo.clear_user_debt_blacklist(wallet["user_id"])
        return _serialize_order(updated)

    def get_topup_order(self, scope: DataScope, order_id: uuid.UUID) -> dict[str, Any]:
        order = self.repo.get_order_by_id_for_user(order_id, scope.user_id)
        if not order:
            raise not_found("Lệnh nạp tiền")
        # Ở môi trường dev, cổng giả lập tự chuyển PENDING -> SUCCEEDED sau mock_gateway_settle_seconds
        if self.settings.app_env.strip().lower() == "dev" and order["status"] == "PENDING":
            age = (datetime.now(timezone.utc) - order["created_at"]).total_seconds()
            if age >= self.settings.mock_gateway_settle_seconds:
                return self.settle_topup_order(
                    order_id=order_id,
                    status="SUCCEEDED",
                    gateway_tx_id=f"MOCK-{order['code']}",
                )
        return _serialize_order(order)

    def settle_due_orders(self, user_id: uuid.UUID) -> None:
        """Chỉ ở dev: cổng giả lập chốt các lệnh PENDING quá hạn, kể cả khi khách đã thoát màn chờ."""
        if self.settings.app_env.strip().lower() != "dev":
            return
        wallet = self.repo.ensure_wallet(user_id)
        before = datetime.now(timezone.utc) - timedelta(seconds=self.settings.mock_gateway_settle_seconds)
        # Khóa hết các lệnh trước rồi mới khóa ví, cùng thứ tự với get_topup_order
        for order in self.repo.lock_due_orders(wallet["id"], before):
            self.settle_topup_order(order_id=order["id"], status="SUCCEEDED", gateway_tx_id=f"MOCK-{order['code']}")

    # ---------- Wallet Info & Ledger ----------
    def get_wallet_snapshot(self, user_id: uuid.UUID) -> dict[str, Any]:
        wallet = self.repo.ensure_wallet(user_id)
        balance = self.repo.compute_balance(wallet["id"])
        today_spent = self.repo.compute_today_spent(wallet["id"], self.today_business_date())
        return {
            "wallet_id": wallet["id"],
            "balance": balance,
            "debt_balance": int(wallet["debt_balance"]),
            "today_spent": today_spent,
        }

    def list_wallet_transactions(
        self, scope: DataScope, *, cursor: str | None = None, limit: int = 20
    ) -> dict[str, Any]:
        self.settle_due_orders(scope.user_id)
        wallet = self.repo.ensure_wallet(scope.user_id)
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_wallet_transactions(wallet["id"], limit=safe_limit + 1, offset=offset)
        items = [
            {
                "id": str(r["id"]),
                "type": r["type"],
                "amount": int(r["amount"]),
                "created_at": r["created_at"].isoformat(),
                "scan_log_id": str(r["scan_log_id"]) if r.get("scan_log_id") else None,
                "gateway": r.get("gateway"),
            }
            for r in rows[:safe_limit]
        ]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    # ---------- Fare Calculation & Atomic Debit (called by pos_ops) ----------
    def calculate_trip_fare(
        self,
        *,
        route_id: uuid.UUID,
        occurred_at: datetime,
        method: str,
        manual_reason: str | None = None,
        birth_year: int | None = None,
    ) -> tuple[FareResult, list[str]]:
        trip_date = self._business_date_of(occurred_at)
        route_info = self.repo.get_route_fare_at(route_id, trip_date)
        if not route_info or route_info.get("base_fare") is None:
            raise ProblemException(
                status=400,
                code="FARE_NOT_CONFIGURED",
                title="Chưa cấu hình giá tuyến",
                detail="Không tìm thấy bảng giá có hiệu lực tại thời điểm lượt đi.",
            )
        policies = self.repo.get_policies_at(trip_date)
        policy_cfg = _parse_policy_config(policies)
        ctx = FareContext(
            method=method,
            base_fare=int(route_info["base_fare"]),
            fare_mode=str(route_info.get("fare_mode") or "FLAT"),
            manual_reason=manual_reason,
            birth_year=birth_year,
            trip_year=trip_date.year,
            policy=policy_cfg,
        )
        result = calculate_fare(ctx)
        exit_methods: list[str] = []
        if ctx.fare_mode != "FLAT":
            configured = _split_methods(route_info.get("exit_methods")) or _split_methods(
                policies.get("EXIT_METHODS")
            )
            suspended = _split_methods(route_info.get("exit_methods_suspended"))
            exit_methods = [m for m in ("APP", "READER") if m in configured and m not in suspended]
        return result, exit_methods

    def listed_fare_today(self, route_id: uuid.UUID) -> int | None:
        info = self.repo.get_route_fare_at(route_id, self.today_business_date())
        return int(info["base_fare"]) if info and info.get("base_fare") is not None else None

    def check_user_blacklist(self, user_id: uuid.UUID) -> str | None:
        return self.repo.is_user_blacklisted(user_id)

    def lookup_card_for_scan(self, card_uid: str) -> dict[str, Any] | None:
        return self.repo.get_card_by_uid(card_uid)

    def check_card_blacklist(self, card_id: uuid.UUID) -> str | None:
        return self.repo.is_card_blacklisted(card_id)

    def check_debit_availability_in_tx(
        self,
        *,
        user_id: uuid.UUID,
        amount: int,
        allow_debt: bool = False,
    ) -> tuple[dict[str, Any], str]:
        """Khóa ví và kiểm tra khả năng trừ tiền TRƯỚC khi ghi scan_logs (cùng giao dịch DB).

        Trả về: (wallet_row, 'OK' | 'IN_DEBT' | 'INSUFFICIENT_BALANCE' | 'DEBT_RECORDED')
        """
        wallet = self.repo.lock_wallet_by_user(user_id)
        if int(wallet["debt_balance"]) > 0 and not allow_debt:
            return wallet, "IN_DEBT"
        if amount <= 0:
            return wallet, "OK"
        balance = self.repo.compute_balance(wallet["id"])
        if balance >= amount:
            return wallet, "OK"
        if not allow_debt:
            return wallet, "INSUFFICIENT_BALANCE"
        return wallet, "DEBT_RECORDED"

    def debit_for_scan_in_tx(
        self,
        *,
        user_id: uuid.UUID,
        amount: int,
        scan_log_id: uuid.UUID | None,
        shift_id: uuid.UUID | None,
        allow_debt: bool = False,
        idempotency_key: str,
    ) -> str:
        """Trừ tiền ví trong CÙNG giao dịch DB với pos_ops, khóa dòng ví bằng FOR UPDATE.

        Lưu ý: scan_log_id phải đã tồn tại trong scan_logs trước khi gọi hàm này.
        Trả về: 'OK' | 'IN_DEBT' | 'INSUFFICIENT_BALANCE' | 'DEBT_RECORDED'
        """
        wallet, status = self.check_debit_availability_in_tx(
            user_id=user_id, amount=amount, allow_debt=allow_debt
        )
        if status in ("IN_DEBT", "INSUFFICIENT_BALANCE") or amount <= 0:
            return status
        balance = self.repo.compute_balance(wallet["id"])
        if status == "OK":
            self.repo.insert_ledger_tx(
                wallet_id=wallet["id"],
                tx_type="FARE",
                amount=-int(amount),
                scan_log_id=scan_log_id,
                shift_id=shift_id,
                idempotency_key=idempotency_key,
            )
            return "OK"

        # Offline / PENDING thiếu tiền: trừ hết phần còn lại và ghi nợ phần thiếu
        shortfall = int(amount) - max(0, balance)
        if balance > 0:
            self.repo.insert_ledger_tx(
                wallet_id=wallet["id"],
                tx_type="FARE",
                amount=-int(balance),
                scan_log_id=scan_log_id,
                shift_id=shift_id,
                idempotency_key=f"{idempotency_key}:part",
            )
        self.repo.insert_ledger_tx(
            wallet_id=wallet["id"],
            tx_type="DEBT",
            amount=-shortfall,
            scan_log_id=scan_log_id,
            shift_id=shift_id,
            idempotency_key=f"{idempotency_key}:debt",
        )
        self.repo.set_debt_balance(wallet["id"], int(wallet["debt_balance"]) + shortfall)
        self.repo.add_user_debt_blacklist(user_id)
        return "DEBT_RECORDED"
