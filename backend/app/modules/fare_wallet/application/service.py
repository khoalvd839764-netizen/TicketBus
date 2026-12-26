from __future__ import annotations

import base64
import json
import logging
import secrets
import uuid
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.crypto import canonical_exit_confirm_bytes, verify_ecdsa_p256_signature
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.security import DataScope
from app.modules.fare_wallet.domain.exit_geo import (
    ExitGeoConfig,
    GpsSample,
    StopPoint,
    evaluate_three_way_exit,
)
from app.modules.fare_wallet.domain.fare_engine import (
    FLAT_GROUP_RULES,
    FareContext,
    FarePolicyConfig,
    FareResult,
    FareStepState,
    calculate_fare,
    step_1_base_fare,
    round_down_1000,
    step_4_concession,
)
from app.modules.fare_wallet.domain.vietqr import BANKS, build_vietqr
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository

logger = logging.getLogger(__name__)

ALLOWED_GATEWAYS = {"MOMO", "VNPAY", "VIETQR"}
# Sai số giờ cho phép của điện thoại khách khi xác nhận xuống (giây)
EXIT_CLOCK_SKEW_S = 60
EXIT_MEASURE_GAP_TOLERANCE_S = 5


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

    def business_date_of(self, dt: datetime) -> date:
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
            "gateways": ["VIETQR"] if self._vietqr_account() else ["MOMO", "VNPAY"],
        }

    def create_topup_order(
        self,
        scope: DataScope,
        *,
        amount: int,
        gateway: str,
        idempotency_key: str | None,
        card_id: uuid.UUID | None = None,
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
        if gw not in ALLOWED_GATEWAYS or (gw == "VIETQR" and not self._vietqr_account()):
            raise ProblemException(
                status=400,
                code="INVALID_GATEWAY",
                title="Cổng thanh toán không hợp lệ",
                detail="Cổng thanh toán này chưa được bật.",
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

        wallet_owner_id = scope.user_id
        if card_id is not None:
            wallet_owner_id = self.repo.get_managed_card_owner(card_id, scope.user_id)
            if wallet_owner_id is None:
                raise not_found("Thẻ NFC")
            # Tách không gian khóa: khóa của người quản lý hộ không đụng khóa chủ ví tự nạp
            clean_key = self._managed_key_prefix(scope.user_id) + clean_key
        wallet = self.repo.ensure_wallet(wallet_owner_id)
        existing = self.repo.get_order_by_idem_key(wallet["id"], clean_key)
        if existing:
            if int(existing["amount"]) != int(amount) or existing["gateway"] != gw:
                raise ProblemException(
                    status=409,
                    code="IDEMPOTENCY_KEY_REUSED",
                    title="Mã Idempotency-Key đã dùng",
                    detail="Mã này đã được dùng cho một lệnh nạp có thông tin khác.",
                )
            return self._order_view(existing), 200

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
            return self._order_view(existing), 200

        return self._order_view(order), 201

    def _vietqr_account(self) -> dict[str, Any] | None:
        """Khách tự xác nhận đã chuyển nên chỉ bật ở dev và demo, khi đã có tài khoản được duyệt."""
        return self.repo.get_payee_account() if self.settings.mock_services else None

    def _order_view(self, order: dict[str, Any]) -> dict[str, Any]:
        """Lệnh VIETQR đang chờ thì kèm thông tin chuyển khoản."""
        data = _serialize_order(order)
        if order["gateway"] != "VIETQR" or order["status"] != "PENDING":
            return data
        account = self._vietqr_account()
        if account:
            content = order["code"].replace("-", "")  # nhiều ngân hàng bỏ dấu gạch trong nội dung
            data["transfer"] = {
                "qr_payload": build_vietqr(
                    bank_bin=account["bank_bin"],
                    account_number=account["account_number"],
                    amount=int(order["amount"]),
                    content=content,
                ),
                "bank_name": BANKS.get(account["bank_bin"], ""),
                "account_number": account["account_number"],
                "account_name": account["account_name"],
                "content": content,
            }
        return data

    def confirm_topup_order(self, scope: DataScope, order_id: uuid.UUID) -> dict[str, Any]:
        """Tạm thời cho bản dev và demo: khách tự bấm đã chuyển, KHÔNG kiểm tiền về.

        Vận hành thật thay bằng webhook đã kiểm chữ ký của cổng thanh toán.
        """
        order = self.repo.get_order_by_id_for_user(
            order_id, scope.user_id, managed_key_prefix=self._managed_key_prefix(scope.user_id)
        )
        # Ngoài dev và demo thì coi như không có đường này
        if not self.settings.mock_services or not order or order["gateway"] != "VIETQR":
            raise not_found("Lệnh nạp tiền")
        return self.settle_topup_order(order_id=order_id, status="SUCCEEDED", gateway_tx_id=f"SELF-{order['code']}")

    @staticmethod
    def _managed_key_prefix(manager_id: uuid.UUID) -> str:
        """Đầu khóa chống trùng của lệnh nạp hộ, cũng là dấu người nào đã tạo lệnh."""
        return f"managed:{manager_id}:"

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
        order = self.repo.get_order_by_id_for_user(
            order_id, scope.user_id, managed_key_prefix=self._managed_key_prefix(scope.user_id)
        )
        if not order:
            raise not_found("Lệnh nạp tiền")
        # Ở bản dev và demo, cổng giả lập tự chuyển PENDING -> SUCCEEDED sau mock_gateway_settle_seconds
        if self.settings.mock_services and order["status"] == "PENDING" and order["gateway"] != "VIETQR":
            age = (datetime.now(timezone.utc) - order["created_at"]).total_seconds()
            if age >= self.settings.mock_gateway_settle_seconds:
                return self.settle_topup_order(
                    order_id=order_id,
                    status="SUCCEEDED",
                    gateway_tx_id=f"MOCK-{order['code']}",
                )
        return self._order_view(order)

    def settle_due_orders(self, user_id: uuid.UUID) -> None:
        """Chỉ ở dev và demo: cổng giả lập chốt các lệnh PENDING quá hạn, kể cả khi khách đã thoát màn chờ."""
        if not self.settings.mock_services:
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
        today_spent = self.repo.compute_today_spent(
            wallet["id"], self.today_business_date(), self.settings.business_timezone
        )
        return {
            "wallet_id": wallet["id"],
            "balance": balance,
            "debt_balance": int(wallet["debt_balance"]),
            "today_spent": today_spent,
        }

    def daily_cap_limit(self, user_id: uuid.UUID) -> int | None:
        """Số tiền tối đa của hôm nay, cho Trang chủ (khung H1).

        Trần tính theo giá xét trần cao nhất đã đi trong ngày, nên chưa đi lượt nào thì chưa có số.
        """
        policy = _parse_policy_config(self.repo.get_policies_at(self.today_business_date()))
        if not policy.cap_day_enabled:
            return None
        day_start, day_end, _, _ = self._period_bounds(datetime.now(timezone.utc))
        _, max_fare = self.repo.get_cap_stats_in_range(user_id, day_start, day_end, before_ts=day_end)
        return policy.cap_day_rides * max_fare if max_fare > 0 else None

    def list_wallet_transactions(
        self, scope: DataScope, *, cursor: str | None = None, limit: int = 20
    ) -> dict[str, Any]:
        self.settle_due_orders(scope.user_id)
        wallet = self.repo.ensure_wallet(scope.user_id)
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_wallet_transactions(wallet["id"], limit=safe_limit + 1, offset=offset)
        items = []
        for r in rows[:safe_limit]:
            scan_info = None
            if r.get("scan_log_id"):
                scan_info = {
                    "id": str(r["scan_log_id"]),
                    "route": {
                        "id": str(r["scan_route_id"]) if r.get("scan_route_id") else "",
                        "ref": r.get("scan_route_ref") or "",
                        "name": r.get("scan_route_name") or "",
                    },
                    "scanned_at": (
                        r["scan_scanned_at"].isoformat()
                        if r.get("scan_scanned_at")
                        else r["created_at"].isoformat()
                    ),
                }
            items.append(
                {
                    "id": str(r["id"]),
                    "type": r["type"],
                    "amount": int(r["amount"]),
                    "balance_after": int(r["balance_after"]) if r.get("balance_after") is not None else 0,
                    "created_at": r["created_at"].isoformat(),
                    "scan_log_id": str(r["scan_log_id"]) if r.get("scan_log_id") else None,
                    "scan": scan_info,
                    "gateway": r.get("gateway"),
                }
            )
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    # ---------- Fare Calculation & Atomic Debit (called by pos_ops) ----------
    def _resolve_stop_band(
        self,
        fare_group_id: uuid.UUID | None,
        at_date: date,
        stops_count: int | None,
        fallback_base: int,
    ) -> tuple[int, int]:
        """Trả (giá bậc đang xét, giá bậc cao nhất). Đọc từ fare_stop_bands."""
        if fare_group_id is None:
            return fallback_base, fallback_base
        bands = self.repo.get_stop_bands_at(fare_group_id, at_date)
        if not bands:
            return fallback_base, fallback_base
        max_fare = max(int(b["fare"]) for b in bands)
        if stops_count is None:
            return max_fare, max_fare
        sc = max(1, int(stops_count))
        for b in bands:
            lo = int(b["from_stops"])
            hi = int(b["to_stops"]) if b.get("to_stops") is not None else None
            if sc >= lo and (hi is None or sc <= hi):
                return int(b["fare"]), max_fare
        return max_fare, max_fare

    def _max_reachable_band_fare(
        self,
        route_id: uuid.UUID,
        fare_group_id: uuid.UUID | None,
        at_date: date,
        direction: str,
        fallback_base: int,
    ) -> int:
        """Bậc cao nhất đi được theo số trạm của chiều đang chạy (tb_reachable_fare)."""
        if fare_group_id is None:
            return fallback_base
        fare = self.repo.get_reachable_fare(fare_group_id, route_id, direction, at_date)
        return fallback_base if fare is None else int(fare)

    def listed_fares_today(self, route_id: uuid.UUID) -> dict[str, int] | None:
        """Giá vé lẻ niêm yết theo chiều (OUT, BACK) và `max` để hiển thị khi chưa biết chiều."""
        today = self.today_business_date()
        info = self.repo.get_route_fare_at(route_id, today)
        if not info or info.get("base_fare") is None:
            return None
        base = int(info["base_fare"])
        if str(info.get("fare_mode") or "FLAT") != "STOP_COUNT":
            return {"OUT": base, "BACK": base, "max": base}
        fg_id = info.get("fare_group_id")
        fares = {d: self._max_reachable_band_fare(route_id, fg_id, today, d, base) for d in ("OUT", "BACK")}
        running = self.repo.list_route_directions(route_id, today)
        fares["max"] = max(fares[d] for d in (running or ["OUT"]))
        return fares

    def _period_bounds(self, occurred_at: datetime) -> tuple[datetime, datetime, datetime, datetime]:
        """Trả (day_start, day_end, week_start, week_end) theo múi giờ nghiệp vụ."""
        tz = ZoneInfo(self.settings.business_timezone)
        local_dt = (occurred_at if occurred_at.tzinfo else occurred_at.replace(tzinfo=timezone.utc)).astimezone(tz)
        day_start = datetime.combine(local_dt.date(), datetime.min.time(), tzinfo=tz)
        day_end = day_start + timedelta(days=1)
        monday = local_dt.date() - timedelta(days=local_dt.weekday())
        week_start = datetime.combine(monday, datetime.min.time(), tzinfo=tz)
        week_end = week_start + timedelta(days=7)
        return day_start, day_end, week_start, week_end

    def _policy_int(self, policies: dict[str, str], key: str, default: int) -> int:
        try:
            return int(policies[key])
        except (KeyError, ValueError, TypeError):
            return default

    def calculate_trip_fare(
        self,
        *,
        route_id: uuid.UUID,
        occurred_at: datetime,
        method: str,
        manual_reason: str | None = None,
        birth_year: int | None = None,
        user_id: uuid.UUID | None = None,
        stops_count: int | None = None,
        direction: str = "OUT",
        activate_pass: bool = False,
        use_pass: bool = True,
        concession_at_boarding: str | None = None,
        exclude_scan_id: uuid.UUID | None = None,
        use_full_rules: bool = False,
    ) -> tuple[FareResult, list[str]]:
        tz = ZoneInfo(self.settings.business_timezone)
        occ_aware = occurred_at if occurred_at.tzinfo else occurred_at.replace(tzinfo=timezone.utc)
        local_dt = occ_aware.astimezone(tz)
        trip_date = local_dt.date()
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
        fare_mode = str(route_info.get("fare_mode") or "FLAT")
        fg_id = route_info.get("fare_group_id")
        base_fare = int(route_info["base_fare"])

        # Vé lẻ cũng là bậc cao nhất của chiều, đúng giá niêm yết đã tải xuống POS
        if fare_mode == "STOP_COUNT" and use_full_rules:
            if stops_count is None:
                base_fare = self._max_reachable_band_fare(route_id, fg_id, trip_date, direction, base_fare)
            else:
                base_fare, _ = self._resolve_stop_band(fg_id, trip_date, stops_count, base_fare)

        has_valid_pass = False
        off_peak_percent = 0
        concession = "NONE"
        is_transfer_free = False
        day_spent = 0
        day_max_eligible = 0
        week_spent = 0
        week_max_eligible = 0
        this_elig: int | None = None

        if use_full_rules and method not in ("CASH", "MANUAL_FREE"):
            off_peak_percent = self.repo.get_off_peak_percent_at(trip_date, local_dt.time())
            if user_id is not None and method in ("QR", "NFC"):
                concession = concession_at_boarding or self.repo.get_user_concession_at(user_id, trip_date)
                valid_pass = (
                    self.repo.get_valid_pass_for_scan(user_id, route_id, fg_id, occ_aware) if use_pass else None
                )
                if valid_pass is not None and activate_pass:
                    if not self.repo.activate_pass_if_needed(valid_pass, occ_aware):
                        valid_pass = None
                if valid_pass is not None:
                    has_valid_pass = True
                else:
                    # Giá xét trần = bước 1 sau ưu đãi đối tượng (không trừ thấp điểm)
                    elig_ctx = FareContext(
                        method=method,
                        base_fare=base_fare,
                        fare_mode=fare_mode,
                        concession=concession,
                        policy=policy_cfg,
                    )
                    est = FareStepState(current_fare=base_fare)
                    step_1_base_fare(elig_ctx, est)
                    step_4_concession(elig_ctx, est)
                    this_elig = max(0, est.current_fare)

                    prev = self.repo.get_recent_boarding_for_transfer(user_id, occ_aware, policy_cfg.transfer_minutes)
                    if prev is not None and not prev["transfer_used"] and str(prev["route_id"]) != str(route_id):
                        is_transfer_free = True
                    else:
                        ds, de, ws, we = self._period_bounds(occ_aware)
                        day_spent, d_max = self.repo.get_cap_stats_in_range(
                            user_id, ds, de, before_ts=occ_aware, exclude_scan_id=exclude_scan_id
                        )
                        week_spent, w_max = self.repo.get_cap_stats_in_range(
                            user_id, ws, we, before_ts=occ_aware, exclude_scan_id=exclude_scan_id
                        )
                        day_max_eligible = max(d_max, this_elig)
                        week_max_eligible = max(w_max, this_elig)

        ctx = FareContext(
            method=method,
            base_fare=base_fare,
            fare_mode=fare_mode,
            manual_reason=manual_reason,
            birth_year=birth_year,
            trip_year=trip_date.year,
            policy=policy_cfg,
            has_valid_pass=has_valid_pass,
            off_peak_percent=off_peak_percent,
            concession=concession,
            is_transfer_free=is_transfer_free,
            day_spent=day_spent,
            day_max_eligible_fare=day_max_eligible,
            week_spent=week_spent,
            week_max_eligible_fare=week_max_eligible,
        )
        result = replace(calculate_fare(ctx), concession=concession)
        if this_elig is not None and result.rule_applied not in (*FLAT_GROUP_RULES, "TRANSFER"):
            result = replace(result, cap_fare=this_elig)
        exit_methods: list[str] = []
        if ctx.fare_mode != "FLAT" and result.rule_applied not in FLAT_GROUP_RULES:
            configured = _split_methods(route_info.get("exit_methods")) or _split_methods(
                policies.get("EXIT_METHODS")
            )
            suspended = _split_methods(route_info.get("exit_methods_suspended"))
            exit_methods = [m for m in ("APP", "READER") if m in configured and m not in suspended]
        return result, exit_methods

    def preview_fare(
        self,
        *,
        route_id: uuid.UUID,
        direction: str = "OUT",
        from_seq: int | None = None,
        to_seq: int | None = None,
        user_id: uuid.UUID | None = None,
        now: datetime | None = None,
    ) -> dict[str, Any]:
        now = now or datetime.now(timezone.utc)
        trip_date = self.business_date_of(now)
        route_info = self.repo.get_route_fare_at(route_id, trip_date)
        if not route_info or route_info.get("base_fare") is None:
            raise not_found("Tuyến xe")
        stops_count = None
        if from_seq is not None and to_seq is not None:
            stops_count = max(1, abs(to_seq - from_seq))
        fg_id = route_info.get("fare_group_id")
        fare_mode = str(route_info.get("fare_mode") or "FLAT")
        base_fare = int(route_info["base_fare"])
        if fare_mode == "STOP_COUNT":
            max_fare = self._max_reachable_band_fare(
                route_id, fg_id, trip_date, direction if direction in ("OUT", "BACK") else "OUT", base_fare
            )
            fare_by_stops = (
                max_fare if stops_count is None else self._resolve_stop_band(fg_id, trip_date, stops_count, base_fare)[0]
            )
        else:
            fare_by_stops, max_fare = base_fare, base_fare

        result, exit_methods = self.calculate_trip_fare(
            route_id=route_id,
            occurred_at=now,
            method="QR",
            user_id=user_id,
            stops_count=stops_count,
            direction=direction if direction in ("OUT", "BACK") else "OUT",
            use_full_rules=True,
        )
        tz = ZoneInfo(self.settings.business_timezone)
        local_time = now.astimezone(tz).time()
        off_peak_pct = self.repo.get_off_peak_percent_at(trip_date, local_time)
        concession = self.repo.get_user_concession_at(user_id, trip_date) if user_id else "NONE"
        lines = [{"label": lbl, "amount": amt} for lbl, amt in result.lines]
        if fare_mode == "STOP_COUNT" and stops_count is not None and lines:
            # Đã chọn đoạn thì dòng đầu là giá của đoạn, không phải mức tối đa
            lines[0]["label"] = f"Giá đi {stops_count} trạm"
        return {
            "route": {
                "id": str(route_info["route_id"]),
                "ref": route_info["route_ref"],
                "name": route_info["route_name"],
            },
            "fare_mode": fare_mode,
            "direction": direction if direction in ("OUT", "BACK") else "OUT",
            "from_seq": from_seq,
            "to_seq": to_seq,
            "stops_count": stops_count,
            "max_fare": max_fare,
            "fare_by_stops": fare_by_stops,
            "off_peak_percent": off_peak_pct,
            "concession": concession,
            "final_fare": result.fare_charged,
            "rule_applied": result.rule_applied,
            "exit_methods": exit_methods,
            "lines": lines,
        }

    # ---------- BE07: Passes ----------
    def _pass_price(self, base: int, user_id: uuid.UUID, today: date, policies: dict[str, Any]) -> tuple[int, int]:
        """(giá phải trả, % giảm HSSV); dùng chung khi hiện giá và khi trừ tiền."""
        percent = self._policy_int(policies, "STUDENT_PERCENT", 50)
        if percent <= 0 or self.repo.get_user_concession_at(user_id, today) != "STUDENT":
            return base, 0
        return round_down_1000(base * (100 - percent) // 100), percent

    def get_pass_options(self, scope: DataScope) -> dict[str, Any]:
        today = self.today_business_date()
        policies = self.repo.get_policies_at(today)
        activate_days = self._policy_int(policies, "PASS_ACTIVATE_DAYS", 30)
        labels = {
            "DAY": "Vé ngày",
            "WEEK": "Vé tuần",
            "MONTH_ROUTE": "Vé tháng 1 tuyến",
            "MONTH_ALL": "Vé tháng liên tuyến",
        }
        items = []
        for row in self.repo.list_pass_prices_at(today):
            kind = str(row["kind"])
            price, percent = self._pass_price(int(row["price"]), scope.user_id, today, policies)
            items.append(
                {
                    "id": str(row["id"]),
                    "kind": kind,
                    "name": labels.get(kind, kind),
                    "price": price,
                    "original_price": int(row["price"]),
                    "student_percent": percent,
                    "fare_group_id": str(row["fare_group_id"]) if row.get("fare_group_id") else None,
                    "activate_days": activate_days,
                    "requires_route": kind == "MONTH_ROUTE",
                }
            )
        return {"items": items}

    def _serialize_pass(self, row: dict[str, Any]) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        if row.get("cancelled_at") is not None:
            status = "CANCELLED"
        elif row.get("activated_at") is not None:
            vu = row.get("valid_until")
            status = "ACTIVE" if (vu is not None and vu >= now) else "EXPIRED"
        else:
            ab = row.get("activate_before")
            status = "NOT_ACTIVATED" if (ab is not None and ab >= now) else "EXPIRED"
        return {
            "id": str(row["id"]),
            "kind": row["kind"],
            "price": int(row["price"]),
            "status": status,
            "purchased_at": row["purchased_at"].isoformat(),
            "activated_at": row["activated_at"].isoformat() if row.get("activated_at") else None,
            "activate_before": row["activate_before"].isoformat(),
            "valid_until": row["valid_until"].isoformat() if row.get("valid_until") else None,
            "cancelled_at": row["cancelled_at"].isoformat() if row.get("cancelled_at") else None,
            "fare_group_id": str(row["fare_group_id"]) if row.get("fare_group_id") else None,
            "route_ids": [str(x) for x in (row.get("route_ids") or [])],
            "route_refs": [],
        }

    def list_passenger_passes(self, scope: DataScope) -> dict[str, Any]:
        rows = self.repo.list_user_passes(scope.user_id)
        return {"items": [self._serialize_pass(r) for r in rows], "next_cursor": None}

    def purchase_pass(
        self,
        scope: DataScope,
        *,
        kind: str,
        fare_group_id: uuid.UUID | None,
        route_id: uuid.UUID | None,
        idempotency_key: str | None,
    ) -> tuple[dict[str, Any], int]:
        clean_key = (idempotency_key or "").strip()
        if not clean_key:
            raise ProblemException(
                status=400,
                code="IDEMPOTENCY_KEY_REQUIRED",
                title="Thiếu Idempotency-Key",
                detail="Bắt buộc gửi header Idempotency-Key khi mua vé kỳ.",
            )
        norm_kind = kind.strip().upper()
        if norm_kind not in ("DAY", "WEEK", "MONTH_ROUTE", "MONTH_ALL"):
            raise ProblemException(
                status=422,
                code="INVALID_PASS_KIND",
                title="Loại vé kỳ không hợp lệ",
                detail="Chỉ hỗ trợ DAY, WEEK, MONTH_ROUTE, MONTH_ALL.",
            )
        idem = f"pass_purchase:{scope.user_id}:{clean_key}"
        existing = self.repo.get_pass_by_tx_idem_key(idem)
        if existing:
            return self._serialize_pass(existing), 200

        today = self.today_business_date()
        fg_uuid = fare_group_id
        route_uuid = route_id if norm_kind == "MONTH_ROUTE" else None
        if norm_kind == "MONTH_ROUTE":
            if route_uuid is None:
                raise ProblemException(
                    status=422,
                    code="ROUTE_REQUIRED",
                    title="Thiếu tuyến áp dụng",
                    detail="Vé tháng 1 tuyến bắt buộc chọn tuyến.",
                )
            r_info = self.repo.get_route_fare_at(route_uuid, today)
            if not r_info:
                raise not_found("Tuyến xe")
            if fg_uuid is not None and fg_uuid != r_info.get("fare_group_id"):
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Sai nhóm giá",
                    detail="Nhóm giá không khớp với tuyến đã chọn.",
                )
            fg_uuid = r_info.get("fare_group_id")

        price_row = self.repo.get_pass_price_at(norm_kind, fg_uuid, today)
        if not price_row:
            raise ProblemException(
                status=404,
                code="NOT_FOUND",
                title="Chưa cấu hình giá vé kỳ",
                detail="Không tìm thấy giá vé kỳ đang có hiệu lực.",
            )
        policies = self.repo.get_policies_at(today)
        price, _ = self._pass_price(int(price_row["price"]), scope.user_id, today, policies)
        activate_days = self._policy_int(policies, "PASS_ACTIVATE_DAYS", 30)

        wallet = self.repo.lock_wallet_by_user(scope.user_id)
        # Kiểm lại sau khi khóa ví: request đồng thời cùng khóa vừa mua xong
        existing = self.repo.get_pass_by_tx_idem_key(idem)
        if existing:
            return self._serialize_pass(existing), 200
        if int(wallet["debt_balance"]) > 0:
            raise ProblemException(
                status=400,
                code="ACCOUNT_HAS_DEBT",
                title="Tài khoản đang nợ",
                detail="Vui lòng nạp tiền trả nợ trước khi mua vé kỳ.",
            )
        balance = self.repo.compute_balance(wallet["id"])
        if balance < price:
            raise ProblemException(
                status=400,
                code="INSUFFICIENT_BALANCE",
                title="Số dư không đủ",
                detail=f"Cần {price:,}đ để mua vé kỳ này.",
            )
        pass_id = uuid.uuid4()
        ab = datetime.now(timezone.utc) + timedelta(days=activate_days)
        row = self.repo.insert_pass(
            pass_id=pass_id,
            user_id=scope.user_id,
            kind=norm_kind,
            price=price,
            activate_before=ab,
            fare_group_id=price_row.get("fare_group_id"),
            route_id=route_uuid,
        )
        if not self.repo.insert_pass_ledger_tx(
            wallet_id=wallet["id"],
            tx_type="PASS_PURCHASE",
            amount=-price,
            pass_id=pass_id,
            idempotency_key=idem,
        ):
            # Không trừ được tiền thì không được tạo vé
            raise ProblemException(
                status=409,
                code="IDEMPOTENCY_KEY_REUSED",
                title="Mã Idempotency-Key đã dùng",
                detail="Mã này đã được dùng cho một giao dịch khác.",
            )
        row["route_ids"] = [route_uuid] if route_uuid else []
        return self._serialize_pass(row), 201

    def cancel_pass(self, scope: DataScope, pass_id: uuid.UUID) -> dict[str, Any]:
        wallet = self.repo.lock_wallet_by_user(scope.user_id)
        p = self.repo.get_pass_by_id_for_user(pass_id, scope.user_id, for_update=True)
        if not p:
            raise not_found("Vé kỳ")
        if p.get("cancelled_at") is not None:
            raise ProblemException(
                status=400,
                code="PASS_ALREADY_CANCELLED",
                title="Vé đã hủy",
                detail="Vé kỳ này đã được hủy trước đó.",
            )
        if p.get("activated_at") is not None:
            raise ProblemException(
                status=400,
                code="PASS_ALREADY_ACTIVATED",
                title="Vé đã kích hoạt",
                detail="Không thể hủy vé kỳ đã được kích hoạt.",
            )
        if p["activate_before"] < datetime.now(timezone.utc):
            raise ProblemException(
                status=400,
                code="PASS_ACTIVATE_EXPIRED",
                title="Vé đã quá hạn kích hoạt",
                detail="Vé quá hạn kích hoạt không được hủy, không hoàn tiền.",
            )
        updated = self.repo.cancel_pass_row(pass_id)
        self.repo.insert_pass_ledger_tx(
            wallet_id=wallet["id"],
            tx_type="PASS_REFUND",
            amount=int(p["price"]),
            pass_id=pass_id,
            idempotency_key=f"pass_refund:{pass_id}",
        )
        updated["route_ids"] = []
        return self._serialize_pass(updated)

    # ---------- BE07: Active trip & Exit confirm ----------
    def get_active_trip(self, scope: DataScope) -> dict[str, Any]:
        # Ghép hoặc đóng hết hạn yêu cầu xuống xe đang chờ, không đợi lượt quét sau
        self.process_pending_exits_for_user(scope.user_id)
        policies = self.repo.get_policies_at(self.today_business_date())
        match_hours = self._policy_int(policies, "EXIT_MATCH_HOURS", 3)
        board = self.repo.get_active_boarding_for_user(scope.user_id, window_hours=match_hours)
        if not board:
            return {"active_trip": None}
        exit_methods = [m for m in _split_methods(board.get("exit_methods")) if m in ("APP", "READER")]
        if not exit_methods or board.get("fare_charged", 0) <= 0:
            return {"active_trip": None}
        stops = self.repo.get_route_stops_at(
            board["route_id"], board["direction"], self.business_date_of(board["boarded_at"])
        )
        board_stop = None
        for s in stops:
            if int(s["seq"]) == int(board["board_stop_seq"] or -1):
                board_stop = {
                    "seq": int(s["seq"]),
                    "name": s["name"],
                    "lat": float(s["lat"]),
                    "lng": float(s["lng"]),
                }
                break
        return {
            "active_trip": {
                "scan_on_id": str(board["scan_on_id"]),
                "trip_id": str(board["trip_id"]) if board.get("trip_id") else None,
                "route": {
                    "id": str(board["route_id"]),
                    "ref": board["route_ref"],
                    "name": board["route_name"],
                },
                "direction": board["direction"],
                "vehicle_plate": board.get("vehicle_plate"),
                "boarded_at": board["boarded_at"].isoformat(),
                "board_stop": board_stop,
                "fare_charged": int(board["fare_charged"]),
                "exit_methods": exit_methods,
                "countdown_seconds": self._policy_int(policies, "EXIT_COUNTDOWN_S", 35),
                "second_measure_seconds": self._policy_int(policies, "EXIT_SECOND_MEASURE_S", 30),
                "radius_m": self._policy_int(policies, "EXIT_RADIUS_M", 100),
                "max_accuracy_m": self._policy_int(policies, "EXIT_MAX_ACCURACY_M", 50),
                "poll_interval_seconds": self._policy_int(policies, "EXIT_POLL_INTERVAL_S", 15),
                "wait_seconds": self._policy_int(policies, "EXIT_WAIT_SECONDS", 180),
            }
        }

    @staticmethod
    def _exit_rejected(reason_code: str, message: str) -> dict[str, Any]:
        return {"status": "REJECTED", "reason_code": reason_code, "message": message}

    def _exit_duplicate(self, existing: dict[str, Any], wallet: dict[str, Any]) -> dict[str, Any]:
        return {
            "status": "REFUNDED",
            "duplicate": True,
            "reason_code": None,
            "message": "Yêu cầu xuống xe đã được xử lý trước đó.",
            "scan_off_id": str(existing["id"]),
            "gps_check": existing.get("gps_check"),
            "bus_distance_m": existing.get("bus_distance_m"),
            "final_fare": int(existing["fare_charged"] or 0),
            "refund_amount": int(existing["refunded"]),
            "wallet_balance": self.repo.compute_balance(wallet["id"]),
            "debt_balance": int(wallet["debt_balance"]),
        }

    def _verify_exit_signature(self, device: dict[str, Any], payload: dict[str, Any]) -> bool:
        """Chữ ký ECDSA P-256 của điện thoại khách trên chuỗi TBEXIT1 (moc-2-3.md)."""
        sig = (payload.get("signature") or "").strip()
        if not sig or not device.get("public_key"):
            return False
        msg = canonical_exit_confirm_bytes(
            exit_id=payload["exit_id"],
            scan_on_id=payload.get("scan_on_id"),
            lat1=float(payload["lat1"]),
            lng1=float(payload["lng1"]),
            accuracy1_m=float(payload["accuracy1_m"]),
            measured_at1=payload["measured_at1"],
            lat2=float(payload["lat2"]),
            lng2=float(payload["lng2"]),
            accuracy2_m=float(payload["accuracy2_m"]),
            measured_at2=payload["measured_at2"],
            is_mocked=bool(payload.get("is_mocked")),
            offline_samples=payload.get("offline_samples") or [],
        )
        return verify_ecdsa_p256_signature(bytes(device["public_key"]), msg.decode("utf-8"), sig)

    def _pending_answer(self, pending: dict[str, Any]) -> dict[str, Any]:
        """Trạng thái hiện có của yêu cầu chờ khi app gửi lại cùng exit_id."""
        if pending["status"] == "PENDING":
            return {
                "status": "PENDING_OFFLINE_ON",
                "reason_code": None,
                "message": "Đã ghi nhận yêu cầu xuống xe. Tiền hoàn sẽ được tính khi lượt lên đồng bộ về máy chủ.",
            }
        if pending["status"] == "EXPIRED":
            return self._exit_rejected("EXIT_REQUEST_EXPIRED", "Không tìm thấy lượt lên xe phù hợp trong thời gian quy định.")
        return dict(pending.get("result_json") or self._exit_rejected("NO_OPEN_BOARDING", "Yêu cầu đã bị từ chối."))

    def confirm_exit(
        self,
        scope: DataScope,
        payload: dict[str, Any],
        *,
        pending_device_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        """pending_device_id: đang ghép yêu cầu chờ (chữ ký đã kiểm lúc nhận)."""
        replay = pending_device_id is not None
        exit_id: uuid.UUID = payload["exit_id"]
        # Khóa ví trước mọi kiểm tra: hai yêu cầu đồng thời của một khách chạy lần lượt
        wallet = self.repo.lock_wallet_by_user(scope.user_id)
        existing = self.repo.get_exit_by_id(exit_id, scope.user_id)
        if existing is not None:
            return self._exit_duplicate(existing, wallet)

        def conflict() -> dict[str, Any]:
            return self._exit_rejected("EXIT_ID_CONFLICT", "Mã yêu cầu đã dùng. Vui lòng tạo yêu cầu xuống xe mới.")

        device: dict[str, Any] | None = None
        if not replay:
            pending = self.repo.get_pending_exit(exit_id)
            if pending is not None and pending["user_id"] != scope.user_id:
                return conflict()
            if pending is not None:
                self.process_pending_exits_for_user(scope.user_id)
                done = self.repo.get_exit_by_id(exit_id, scope.user_id)
                if done is not None:
                    return self._exit_duplicate(done, wallet)
                return self._pending_answer(self.repo.get_pending_exit(exit_id))  # type: ignore[arg-type]
            if self.repo.scan_log_exists(exit_id):
                return conflict()
            # Chưa đăng ký điện thoại thì không có khóa để kiểm, và không ghi được gì (DEVICE_REQUIRED bên dưới)
            device = self.repo.get_user_active_device(scope.user_id)
            if device is not None and not self._verify_exit_signature(device, payload):
                return self._exit_rejected(
                    "EXIT_SIGNATURE_INVALID", "Chữ ký thiết bị xác nhận xuống xe thiếu hoặc không hợp lệ."
                )

        def device_required() -> ProblemException:
            return ProblemException(
                status=400,
                code="DEVICE_REQUIRED",
                title="Chưa đăng ký điện thoại",
                detail="Cần đăng ký điện thoại này với tài khoản trước khi xác nhận xuống.",
            )

        if payload.get("is_mocked"):
            self.repo.add_exit_review_flag(
                kind="MOCK_LOCATION",
                user_id=scope.user_id,
                scan_log_id=None,
                evidence=json.dumps({"exit_id": str(exit_id)}),
            )
            return self._exit_rejected("MOCK_LOCATION_DETECTED", "Phát hiện vị trí giả lập. Không thể hoàn chênh lệch.")

        def aware(dt: datetime) -> datetime:
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)

        policies = self.repo.get_policies_at(self.today_business_date())
        match_hours = self._policy_int(policies, "EXIT_MATCH_HOURS", 3)
        now = datetime.now(timezone.utc)
        latest_ok = now + timedelta(seconds=EXIT_CLOCK_SKEW_S)
        t1 = aware(payload["measured_at1"])
        t2 = aware(payload["measured_at2"])
        max_age_hours = self._policy_int(policies, "OFFLINE_EXIT_MAX_HOURS", 24)
        max_age = timedelta(hours=max_age_hours)
        if t1 > latest_ok or t2 > latest_ok or t1 < now - max_age:
            return self._exit_rejected("MEASURE_TIME_INVALID", "Giờ đo vị trí không hợp lệ. Vui lòng đo lại.")
        min_gap = self._policy_int(policies, "EXIT_SECOND_MEASURE_S", 30) - EXIT_MEASURE_GAP_TOLERANCE_S
        if (t2 - t1).total_seconds() < min_gap:
            return self._exit_rejected("MEASURE_TOO_CLOSE", "Hai lần đo vị trí quá sát nhau. Vui lòng thử lại.")

        unseen = False
        if payload.get("scan_on_id"):
            board = self.repo.get_boarding_scan_for_exit(payload["scan_on_id"], scope.user_id)
            if board is None:
                # Có trong database mà không phải lượt lên hợp lệ của mình thì từ chối ngay
                unseen = not self.repo.scan_log_exists(payload["scan_on_id"])
            elif t1 - board["boarded_at"] > timedelta(hours=match_hours):
                board = None
        else:
            board = self.repo.get_active_boarding_for_user(scope.user_id, window_hours=match_hours, at=t1)
            if board is not None and "APP" not in _split_methods(board.get("exit_methods")):
                # Khách không chỉ rõ lượt: lượt gần nhất không xuống qua app được thì lượt đang đi chưa về server
                board, unseen = None, True
            elif board is None:
                if self.repo.has_exit_after(scope.user_id, match_hours, t1):
                    return self._exit_rejected("ALREADY_EXITED", "Lượt lên xe này đã được xác nhận xuống trước đó.")
                unseen = True

        if not board:
            if not unseen:
                return self._exit_rejected("NO_OPEN_BOARDING", "Không tìm thấy lượt lên xe chưa ghép trong thời gian quy định.")
            if replay:
                return {"status": "NOT_SEEN"}
            # Lượt lên chưa đồng bộ về (POS offline): lưu yêu cầu chờ ghép
            if device is None:
                raise device_required()
            serial_samples = [
                {
                    "lat": float(p["lat"]),
                    "lng": float(p["lng"]),
                    "accuracy_m": float(p["accuracy_m"]),
                    "measured_at": aware(p["measured_at"]).isoformat(),
                }
                for p in (payload.get("offline_samples") or [])
            ]
            self.repo.upsert_pending_exit_request(
                exit_id=exit_id,
                user_id=scope.user_id,
                device_id=device["id"],
                scan_on_id=payload.get("scan_on_id"),
                lat1=float(payload["lat1"]),
                lng1=float(payload["lng1"]),
                accuracy1_m=float(payload["accuracy1_m"]),
                measured_at1=t1,
                lat2=float(payload["lat2"]),
                lng2=float(payload["lng2"]),
                accuracy2_m=float(payload["accuracy2_m"]),
                measured_at2=t2,
                is_mocked=bool(payload.get("is_mocked")),
                offline_samples_json=json.dumps(serial_samples),
                signature=payload.get("signature"),
                expires_at=t2 + timedelta(hours=max_age_hours),
            )
            return self._pending_answer({"status": "PENDING"})
        if board.get("already_exited"):
            return self._exit_rejected("ALREADY_EXITED", "Lượt lên xe này đã được xác nhận xuống trước đó.")
        if t1 <= board["boarded_at"]:
            return self._exit_rejected("MEASURE_TIME_INVALID", "Giờ đo vị trí phải sau giờ lên xe.")
        if "APP" not in _split_methods(board.get("exit_methods")):
            return self._exit_rejected("EXIT_METHOD_DISABLED", "Tuyến này hiện không bật xác nhận xuống trên ứng dụng.")

        s1 = GpsSample(lat=payload["lat1"], lng=payload["lng1"], accuracy_m=payload["accuracy1_m"], measured_at=t1)
        s2 = GpsSample(lat=payload["lat2"], lng=payload["lng2"], accuracy_m=payload["accuracy2_m"], measured_at=t2)
        later = [
            GpsSample(lat=p["lat"], lng=p["lng"], accuracy_m=p["accuracy_m"], measured_at=aware(p["measured_at"]))
            for p in payload.get("offline_samples") or []
            if aware(p["measured_at"]) <= latest_ok
        ]

        stops_raw = self.repo.get_route_stops_at(
            board["route_id"], board["direction"], self.business_date_of(board["boarded_at"])
        )
        board_seq = int(board.get("board_stop_seq") or 0)
        last_seq = max((int(s["seq"]) for s in stops_raw), default=board_seq)
        stops_after = [
            StopPoint(seq=int(s["seq"]), name=s["name"], lat=float(s["lat"]), lng=float(s["lng"]))
            for s in stops_raw
            if int(s["seq"]) > board_seq
        ]
        geo_cfg = ExitGeoConfig(
            radius_m=float(self._policy_int(policies, "EXIT_RADIUS_M", 100)),
            max_accuracy_m=float(self._policy_int(policies, "EXIT_MAX_ACCURACY_M", 50)),
            leave_distance_m=float(self._policy_int(policies, "EXIT_LEAVE_DISTANCE_M", 100)),
            bus_visit_window_min=self._policy_int(policies, "EXIT_BUS_VISIT_WINDOW_MIN", 15),
            bus_stale_seconds=self._policy_int(policies, "EXIT_BUS_STALE_SECONDS", 60),
            wait_seconds=self._policy_int(policies, "EXIT_WAIT_SECONDS", 180),
        )
        bus_raw = self.repo.get_vehicle_positions_for_trip(
            board.get("trip_id"),
            board.get("vehicle_plate"),
            since=t2 - timedelta(minutes=geo_cfg.bus_visit_window_min + 2),
            until=t2 + timedelta(seconds=geo_cfg.wait_seconds + geo_cfg.bus_stale_seconds),
        )
        bus_samples = [
            GpsSample(
                lat=float(p["lat"]),
                lng=float(p["lng"]),
                accuracy_m=float(p["accuracy_m"]),
                measured_at=p["recorded_at"],
            )
            for p in bus_raw
        ]

        decision = evaluate_three_way_exit(
            sample1=s1,
            sample2=s2,
            stops_after_board=stops_after,
            last_seq_on_direction=last_seq,
            bus_positions=bus_samples,
            incident_trip=bool(board.get("incident")),
            later_samples=later,
            config=geo_cfg,
        )

        if decision.status != "REFUNDED" or decision.stop_off is None:
            if decision.flag_kind == "EXIT_NOT_ON_ROUTE":
                self.repo.add_exit_review_flag(
                    kind="EXIT_NOT_ON_ROUTE",
                    user_id=scope.user_id,
                    scan_log_id=board["scan_on_id"],
                    evidence=json.dumps(
                        {"stop_seq": decision.stop_off.seq, "stop_name": decision.stop_off.name}
                        if decision.stop_off
                        else {}
                    ),
                )
            return {
                "status": decision.status,
                "reason_code": decision.reason_code,
                "message": decision.message,
                "scan_on_id": str(board["scan_on_id"]),
                "bus_distance_m": decision.bus_distance_m,
                "stop_off": (
                    {"seq": decision.stop_off.seq, "name": decision.stop_off.name}
                    if decision.stop_off
                    else None
                ),
            }

        stops_traveled = max(1, decision.stop_off.seq - board_seq)
        fare_res, _ = self.calculate_trip_fare(
            route_id=board["route_id"],
            occurred_at=board["boarded_at"],
            method=str(board["method"]),
            user_id=scope.user_id,
            stops_count=stops_traveled,
            direction=board["direction"],
            # Lượt lên đã trả tiền thì không được đổi thành vé kỳ khi xuống
            use_pass=False,
            # Đúng ưu đãi lúc lên: eKYC hay duyệt hồ sơ sau đó không làm phát sinh tiền hoàn
            concession_at_boarding=board.get("concession") or "NONE",
            exclude_scan_id=board["scan_on_id"],
            use_full_rules=True,
        )
        original_fare = int(board["fare_charged"] or 0)

        device_id = pending_device_id
        if device_id is None:
            if device is None:
                raise device_required()
            device_id = scope.device_id or device["id"]

        inserted = self.repo.insert_exit_scan_log(
            exit_id=exit_id,
            device_id=device_id,
            matched_on_id=board["scan_on_id"],
            user_id=scope.user_id,
            stop_seq=decision.stop_off.seq,
            vehicle_plate=board.get("vehicle_plate"),
            lat1=s1.lat,
            lng1=s1.lng,
            lat2=s2.lat,
            lng2=s2.lng,
            measured_at=t2,
            gps_check=decision.gps_check or "PHONE_ONLY",
            bus_distance_m=decision.bus_distance_m,
            final_fare=min(original_fare, int(fare_res.fare_charged)),
            rule_applied=fare_res.rule_applied,
            cap_fare=fare_res.cap_fare,
        )
        if not inserted:
            # exit_id đã thuộc lượt khác
            raise ProblemException(
                status=409,
                code="EXIT_ID_CONFLICT",
                title="Mã yêu cầu đã dùng",
                detail="Vui lòng tạo yêu cầu xuống xe mới.",
            )
        # Một đường tính duy nhất: lượt này theo số trạm thực đi, các lượt sau trong tuần tính lại theo
        self.recalculate_week_scans_in_tx(
            scope.user_id, board["boarded_at"], ledger_ids={board["scan_on_id"]: exit_id}
        )
        after = self.repo.get_boarding_scan_for_exit(board["scan_on_id"], scope.user_id)
        final_fare = int(after["fare_charged"] or 0)  # type: ignore[index]
        refund_amount = max(0, original_fare - final_fare)

        updated_wallet = self.repo.ensure_wallet(scope.user_id)
        return {
            "status": "REFUNDED",
            "duplicate": False,
            "reason_code": None,
            "message": decision.message,
            "scan_on_id": str(board["scan_on_id"]),
            "scan_off_id": str(exit_id),
            "gps_check": decision.gps_check,
            "bus_distance_m": decision.bus_distance_m,
            "stop_off": {"seq": decision.stop_off.seq, "name": decision.stop_off.name},
            "stops_traveled": stops_traveled,
            "original_fare": original_fare,
            "final_fare": final_fare,
            "refund_amount": refund_amount,
            "wallet_balance": self.repo.compute_balance(updated_wallet["id"]),
            "debt_balance": int(updated_wallet["debt_balance"]),
        }

    def process_pending_exits_for_user(self, user_id: uuid.UUID) -> int:
        """Ghép hoặc đóng hết hạn các yêu cầu xuống xe đang chờ.

        Chạy trong giao dịch của bên gọi (đồng bộ POS, Trang chủ): mỗi yêu cầu một SAVEPOINT,
        lỗi của yêu cầu không làm hỏng việc ghi lượt quét.
        """
        if not self.repo.list_pending_exits_for_user(user_id):
            return 0
        self.repo.lock_wallet_by_user(user_id)
        matched_count = 0
        # Đọc lại sau khi khóa ví để hai giao dịch không xử lý cùng một yêu cầu
        for req in self.repo.list_pending_exits_for_user(user_id):
            try:
                with self.db.begin_nested():
                    matched_count += self._process_pending_exit(user_id, req)
            except Exception:
                logger.exception("Không ghép được yêu cầu xuống xe %s", req["exit_id"])
        return matched_count

    def _process_pending_exit(self, user_id: uuid.UUID, req: dict[str, Any]) -> int:
        if req["expires_at"] < datetime.now(timezone.utc):
            self.repo.mark_pending_exit(exit_id=req["exit_id"], status="EXPIRED")
            self.repo.create_notification(
                user_id=user_id,
                kind="EXIT_PENDING_EXPIRED",
                title="Yêu cầu xuống xe đã hết hạn",
                body="Không tìm thấy lượt lên xe phù hợp trong thời gian quy định.",
                data={"exit_id": str(req["exit_id"])},
            )
            return 0
        scope = DataScope(
            user_id=user_id,
            session_id=uuid.uuid4(),
            client="passenger",
            roles=("PASSENGER",),
            company_id=None,
            device_id=None,
        )
        samples = [
            {**s, "measured_at": datetime.fromisoformat(str(s["measured_at"]).replace("Z", "+00:00"))}
            for s in (req.get("offline_samples") or [])
        ]
        keys = ("exit_id", "scan_on_id", "lat1", "lng1", "accuracy1_m", "measured_at1",
                "lat2", "lng2", "accuracy2_m", "measured_at2", "is_mocked")
        res = self.confirm_exit(
            scope,
            {**{k: req.get(k) for k in keys}, "offline_samples": samples},
            pending_device_id=req["device_id"],
        )
        if res["status"] == "NOT_SEEN":
            return 0
        if res["status"] == "WAITING_BUS":
            # Không còn lần đo nào nữa: khách vẫn ở cạnh xe thì không hoàn
            res = {**res, "status": "REJECTED", "message": "Điện thoại vẫn ở gần xe nên chưa thể hoàn chênh lệch."}
        refunded = res["status"] == "REFUNDED"
        matched_on = res.get("scan_on_id")
        if not matched_on and req.get("scan_on_id"):
            matched_on = (self.repo.get_boarding_scan_for_exit(req["scan_on_id"], user_id) or {}).get("scan_on_id")
        self.repo.mark_pending_exit(
            exit_id=req["exit_id"],
            status="MATCHED" if refunded else "REJECTED",
            result_json=json.dumps(res, ensure_ascii=False),
            matched_scan_on_id=uuid.UUID(str(matched_on)) if matched_on else None,
        )
        refund_amt = int(res.get("refund_amount") or 0)
        if refunded:
            title = "Đã xác nhận xuống xe"
            body = f"Hoàn chênh lệch {refund_amt:,}đ vào ví của bạn." if refund_amt > 0 else "Đã ghi nhận xuống xe."
        else:
            title = "Không hoàn được tiền xuống xe"
            body = res.get("message") or "Yêu cầu xuống xe không hợp lệ."
        self.repo.create_notification(
            user_id=user_id,
            kind="EXIT_REFUNDED" if refunded else "EXIT_REJECTED",
            title=title,
            body=body,
            data={"exit_id": str(req["exit_id"]), "refund_amount": refund_amt, "reason_code": res.get("reason_code")},
        )
        return 1 if refunded else 0

    def recalculate_week_scans_in_tx(
        self,
        user_id: uuid.UUID,
        occurred_at: datetime,
        *,
        ledger_ids: dict[uuid.UUID, uuid.UUID] | None = None,
    ) -> list[dict[str, Any]]:
        """BE07: tính lại mọi lượt QR/NFC từ đầu tuần của occurred_at, theo thứ tự giờ đi.

        Đi tiếp sang các tuần sau vì vé tháng kích hoạt lại có thể đổi hạn. Kết quả không phụ thuộc
        thứ tự đồng bộ, trừ lượt đã được 0đ nhờ vé kỳ thì giữ 0đ. Không sửa dòng sổ cái cũ; chỉ ghi bút toán chênh lệch.
        ledger_ids: lượt cần gắn bút toán vào lượt xuống thay vì lượt lên.
        """
        wallet = self.repo.lock_wallet_by_user(user_id)
        _, _, window_start, _ = self._period_bounds(occurred_at)
        scans = self.repo.list_user_boarding_scans_since(user_id, window_start)
        if not scans:
            return []

        # Vé kích hoạt trước cửa sổ tính giữ nguyên; còn lại suy lại từ các lượt
        passes = self.repo.list_passes_for_recalc(user_id)
        active: dict[uuid.UUID, tuple[datetime, datetime]] = {
            p["id"]: (p["activated_at"], p["valid_until"])
            for p in passes
            if p["activated_at"] is not None and p["activated_at"] < window_start
        }
        fixed = set(active)

        tz = ZoneInfo(self.settings.business_timezone)
        day_spent: dict[date, int] = {}
        day_max_elig: dict[date, int] = {}
        week: date | None = None
        week_spent = 0
        week_max_elig = 0
        prev = self.repo.get_last_transfer_candidate_before(user_id, window_start)
        last_eligible: tuple[datetime, uuid.UUID] | None = (
            (prev["scanned_at"], prev["route_id"]) if prev and prev["fare_rule"] != "TRANSFER" else None
        )
        deltas: list[tuple[uuid.UUID, int]] = []

        for sc in scans:
            sc_id: uuid.UUID = sc["id"]
            occ = sc["scanned_at"]
            local_dt = occ.astimezone(tz)
            trip_date = local_dt.date()
            monday = trip_date - timedelta(days=trip_date.weekday())
            if monday != week:
                week, week_spent, week_max_elig = monday, 0, 0
            route_id: uuid.UUID = sc["route_id"]
            route_info = self.repo.get_route_fare_at(route_id, trip_date)
            if not route_info or route_info.get("base_fare") is None:
                continue
            policy_cfg = _parse_policy_config(self.repo.get_policies_at(trip_date))
            fare_mode = str(route_info.get("fare_mode") or "FLAT")
            fg_id = route_info.get("fare_group_id")
            base_fare = int(route_info["base_fare"])

            if fare_mode == "STOP_COUNT":
                if sc["exit_id"] is not None and sc["off_stop_seq"] is not None and sc["board_stop_seq"] is not None:
                    stops_count = max(1, int(sc["off_stop_seq"]) - int(sc["board_stop_seq"]))
                    base_fare, _ = self._resolve_stop_band(fg_id, trip_date, stops_count, base_fare)
                else:
                    base_fare = self._max_reachable_band_fare(route_id, fg_id, trip_date, sc["direction"], base_fare)

            # Lượt đã báo 0đ nhờ vé kỳ thì giữ 0đ, kể cả khi vé lùi hạn vì lượt sớm hơn về muộn
            was_pass = sc["fare_rule"] == "PASS"
            has_pass = self._cover_with_pass(passes, active, route_id, fg_id, occ, was_pass=was_pass) or was_pass
            concession = str(sc.get("concession") or "NONE")
            is_transfer_free = (
                not has_pass
                and concession != "ELDERLY"
                and last_eligible is not None
                and str(last_eligible[1]) != str(route_id)
                and (occ - last_eligible[0]).total_seconds() <= policy_cfg.transfer_minutes * 60
            )

            # Giá xét trần = bước 1 sau ưu đãi đối tượng (không trừ thấp điểm)
            est = FareStepState(current_fare=base_fare)
            elig_ctx = FareContext(
                method=str(sc["method"]),
                base_fare=base_fare,
                fare_mode=fare_mode,
                concession=concession,
                policy=policy_cfg,
            )
            step_1_base_fare(elig_ctx, est)
            step_4_concession(elig_ctx, est)
            this_elig = max(0, est.current_fare)

            counts = not has_pass and not is_transfer_free
            cur_day_spent = day_spent.get(trip_date, 0)
            cur_day_max = max(day_max_elig.get(trip_date, 0), this_elig) if counts else 0
            cur_week_max = max(week_max_elig, this_elig) if counts else 0
            res = calculate_fare(
                FareContext(
                    method=str(sc["method"]),
                    base_fare=base_fare,
                    fare_mode=fare_mode,
                    policy=policy_cfg,
                    has_valid_pass=has_pass,
                    off_peak_percent=self.repo.get_off_peak_percent_at(trip_date, local_dt.time()),
                    concession=concession,
                    is_transfer_free=is_transfer_free,
                    day_spent=cur_day_spent,
                    day_max_eligible_fare=cur_day_max,
                    week_spent=week_spent,
                    week_max_eligible_fare=cur_week_max,
                )
            )
            expected = int(res.fare_charged)
            rule = res.rule_applied
            flat = rule in FLAT_GROUP_RULES

            if not flat and rule not in ("PASS", "TRANSFER"):
                day_spent[trip_date] = cur_day_spent + expected
                day_max_elig[trip_date] = cur_day_max
                week_spent += expected
                week_max_elig = cur_week_max
                last_eligible = (occ, route_id)
            elif rule == "TRANSFER":
                # Chỉ miễn chặng 2
                last_eligible = None

            cap_fare = None if flat or rule in ("PASS", "TRANSFER") else this_elig
            if (rule, cap_fare) != (sc["fare_rule"], sc["cap_fare"]):
                self.repo.upsert_scan_fare_state(sc_id, rule, cap_fare)
            system_fare = int(sc["fare"] or 0)
            complaint_refunded = int(sc.get("complaint_refunded") or 0)
            system_delta = expected - system_fare
            if system_delta < 0:
                # Không hoàn hai lần phần đã hoàn qua khiếu nại; giữ nguyên hoàn khiếu nại nếu hệ thống không giảm giá
                remaining = max(0, system_fare - complaint_refunded)
                delta = min(0, expected - remaining)
            elif system_delta > 0:
                delta = system_delta
            else:
                delta = 0
            if delta:
                deltas.append((sc_id, delta))

        for p in passes:
            if p["id"] in fixed:
                continue
            activated_at, valid_until = active.get(p["id"], (None, None))
            if (activated_at, valid_until) != (p["activated_at"], p["valid_until"]):
                self.repo.set_pass_activation(p["id"], activated_at, valid_until)

        # Hoàn trước, thu sau: không sinh nợ tạm thời khi tiền hoàn đủ bù
        for sc_id, delta in sorted(deltas, key=lambda x: x[1]):
            self._post_adjustment(user_id, wallet, sc_id, (ledger_ids or {}).get(sc_id, sc_id), delta)
        return [
            {"scan_id": str(i), "delta": d, "type": "FARE_ADJUST_REFUND" if d < 0 else "FARE_ADJUST_CHARGE"}
            for i, d in deltas
        ]

    @staticmethod
    def _cover_with_pass(
        passes: list[dict[str, Any]],
        active: dict[uuid.UUID, tuple[datetime, datetime]],
        route_id: uuid.UUID,
        fare_group_id: uuid.UUID | None,
        occ: datetime,
        *,
        was_pass: bool = False,
    ) -> bool:
        """Cùng luật với get_valid_pass_for_scan; lượt đầu hợp lệ theo giờ đi kích hoạt vé.

        was_pass: lượt đã được 0đ, không lấy thêm vé khác khách chưa dùng tới.
        """

        def covers(p: dict[str, Any]) -> bool:
            if p["purchased_at"] > occ:
                return False
            if p["fare_group_id"] is not None and fare_group_id is not None and p["fare_group_id"] != fare_group_id:
                return False
            return p["kind"] != "MONTH_ROUTE" or str(route_id) in [str(x) for x in p.get("route_ids") or []]

        for p in passes:
            span = active.get(p["id"])
            if span and span[0] <= occ <= span[1] and covers(p):
                return True
        for p in passes:
            if was_pass and (p["activated_at"] is None or p["activated_at"] > occ):
                continue
            if p["id"] not in active and occ <= p["activate_before"] and covers(p):
                days = {"DAY": 1, "WEEK": 7}.get(p["kind"], 30)
                active[p["id"]] = (occ, occ + timedelta(days=days))
                return True
        return False

    def _post_adjustment(
        self,
        user_id: uuid.UUID,
        wallet: dict[str, Any],
        scan_on_id: uuid.UUID,
        ledger_id: uuid.UUID,
        delta: int,
    ) -> None:
        """Ghi chênh lệch: âm là hoàn (trừ vào nợ trước), dương là thu thêm (thiếu thì ghi nợ)."""
        idem = f"recalc:{scan_on_id}:{self.repo.get_latest_recalc_seq(scan_on_id) + 1}"

        def post(tx_type: str, amount: int, suffix: str = "") -> None:
            self.repo.insert_ledger_tx(
                wallet_id=wallet["id"],
                tx_type=tx_type,
                amount=amount,
                scan_log_id=ledger_id,
                idempotency_key=f"{idem}{suffix}",
            )

        if delta < 0:
            post("FARE_ADJUST_REFUND", -delta)
            debt = int(wallet["debt_balance"])
            if debt > 0:
                repay = min(debt, -delta)
                post("DEBT_REPAY", -repay, ":debt_repay")
                wallet["debt_balance"] = debt - repay
                self.repo.set_debt_balance(wallet["id"], wallet["debt_balance"])
                if wallet["debt_balance"] == 0:
                    self.repo.clear_user_debt_blacklist(user_id)
            return
        balance = max(0, self.repo.compute_balance(wallet["id"]))
        if balance >= delta:
            post("FARE_ADJUST_CHARGE", -delta)
            return
        if balance > 0:
            post("FARE_ADJUST_CHARGE", -balance, ":part")
        shortfall = delta - balance
        post("DEBT", -shortfall, ":debt")
        wallet["debt_balance"] = int(wallet["debt_balance"]) + shortfall
        self.repo.set_debt_balance(wallet["id"], wallet["debt_balance"])
        self.repo.add_user_debt_blacklist(user_id)
        self.repo.create_notification(
            user_id=user_id,
            kind="DEBT_RECORDED",
            title="Tài khoản phát sinh nợ chuyến đi",
            body="Tính lại các chuyến đi sau khi có dữ liệu gửi muộn, số dư không đủ nên đã ghi nợ.",
            data={"scan_log_id": str(scan_on_id), "amount": shortfall},
        )

    def rate_trip(self, scope: DataScope, scan_id: uuid.UUID, crowd: str | None, stars: int | None) -> dict[str, Any]:
        if crowd is not None and crowd not in ("LOW", "MEDIUM", "HIGH"):
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Mức độ đông không hợp lệ", detail="Chỉ chấp nhận LOW, MEDIUM, HIGH.")
        ok = self.repo.upsert_trip_rating(scan_log_id=scan_id, user_id=scope.user_id, crowd=crowd, stars=stars)
        if not ok:
            raise not_found("Lượt đi")
        return {"ok": True}

    # ---------- N2: Passenger cards ----------
    def _serialize_card(self, r: dict[str, Any]) -> dict[str, Any]:
        out: dict[str, Any] = {
            "id": str(r["id"]),
            "uid": r["uid"],
            "card_type": r["card_type"],
            "status": r["status"],
            "owner_user_id": str(r["owner_user_id"]),
            "managed_by_user_id": str(r["managed_by_user_id"]) if r.get("managed_by_user_id") else None,
            "deposit_amount": int(r["deposit_amount"]),
            "expiry_date": r["expiry_date"].isoformat() if r.get("expiry_date") else None,
            "issued_at": r["issued_at"].isoformat() if r.get("issued_at") else None,
            "locked_at": r["locked_at"].isoformat() if r.get("locked_at") else None,
        }
        if "owner_name" in r:
            out["owner_name"] = r["owner_name"]
        if "balance" in r and r["balance"] is not None:
            out["balance"] = int(r["balance"])
        if "debt_balance" in r and r["debt_balance"] is not None:
            out["debt_balance"] = int(r["debt_balance"])
        return out

    def list_passenger_cards(self, scope: DataScope) -> dict[str, Any]:
        owned, managed = self.repo.list_passenger_cards(scope.user_id)
        # Dev và demo: chốt lệnh nạp hộ quá hạn để số dư của người thân hiện đúng, rồi đọc lại
        if self.settings.mock_services and managed:
            for owner_id in sorted({r["owner_user_id"] for r in managed}):
                self.settle_due_orders(owner_id)
            owned, managed = self.repo.list_passenger_cards(scope.user_id)
        return {
            "owned": [self._serialize_card(r) for r in owned],
            "managed": [self._serialize_card(r) for r in managed],
        }

    def lock_passenger_card_lost(self, scope: DataScope, card_id: uuid.UUID) -> dict[str, Any]:
        card = self.repo.get_card_for_passenger(card_id, scope.user_id)
        if not card:
            raise not_found("Thẻ NFC")
        if card["status"] != "ACTIVE":
            raise ProblemException(
                status=400,
                code="CARD_NOT_ACTIVE",
                title="Thẻ không hoạt động",
                detail="Chỉ báo mất được thẻ đang hoạt động.",
            )
        locked = self.repo.lock_card_lost(card_id)
        return self._serialize_card(locked)

    def listed_fare_today(self, route_id: uuid.UUID) -> int | None:
        fares = self.listed_fares_today(route_id)
        return None if fares is None else fares["max"]

    def check_user_blacklist(self, user_id: uuid.UUID) -> str | None:
        return self.repo.is_user_blacklisted(user_id)

    def lock_wallet_for_fare(self, user_id: uuid.UUID) -> None:
        """Giữ khóa ví tới hết giao dịch trước khi đọc trần, chuyển tuyến, vé kỳ."""
        self.repo.lock_wallet_by_user(user_id)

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
