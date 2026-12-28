from __future__ import annotations

import base64
import hmac
import re
import hashlib
import json
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.crypto import get_cert_public_key_b64, verify_dynamic_qr
from app.core.dev_otp_inbox import mark_otp_used, record_failed_attempt
from app.core.errors import ProblemException
from app.core.phone import normalize_phone as _normalize_phone
from app.core.rbac import not_found
from app.core.security import (
    DataScope,
    create_access_token,
    generate_otp_code,
    generate_refresh_token,
    hash_secret,
    verify_password,
)
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from app.modules.identity.application.be13_service import Be13Service, _hash_cccd
from app.modules.identity.application.device_service import DeviceService
from app.modules.identity.application.service import IdentityService
from app.modules.identity.infrastructure.repository import IdentityRepository
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository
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


def _short_name(full_name: str | None) -> str:
    if not full_name:
        return "Khách hàng"
    parts = full_name.strip().split()
    if len(parts) <= 1:
        return full_name.strip()
    return f"{parts[0][0]}. {parts[-1]}"


def _parse_cccd_dob(raw: str) -> date | None:
    """Parse DDMMYYYY birth date from Vietnamese CCCD QR format (id|old|name|ddmmyyyy|...)."""
    parts = raw.split("|")
    if len(parts) >= 4 and len(parts[3]) == 8 and parts[3].isdigit():
        d = parts[3]
        try:
            return date(int(d[4:8]), int(d[2:4]), int(d[0:2]))
        except ValueError:
            return None
    return None


# Tra cứu theo lý do chấp nhận OTP tra cứu hoặc OTP của đúng nghiệp vụ đó, khỏi bắt khách nhập hai mã
LOOKUP_OTP_PURPOSES: dict[str, tuple[str, ...]] = {
    "TOPUP": ("LOOKUP",),
    "CARD_ISSUE_REPLACE": ("LOOKUP", "CARD_ISSUE", "REPLACE_CARD", "REPORT_LOST"),
    "REPORT_LOST": ("LOOKUP", "REPORT_LOST"),
    "CARD_RETURN": ("LOOKUP",),
    "CONCESSION": ("LOOKUP",),
    "COMPLAINT": ("LOOKUP",),
}


# Không gian tên để suy ra mã dòng nhật ký từ Idempotency-Key: tra theo khóa chính, không cần thêm cột
_IDEMPOTENCY_NS = uuid.UUID("5d8e3b1a-6c2f-4f0e-9a57-0b6f3c1d2e94")
_IDEMPOTENCY_ACTION = "COUNTER_IDEMPOTENCY"


def _fingerprint(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, sort_keys=True, default=str, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class CounterService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.settings = get_settings()

    # ---------- Config helpers ----------
    def _get_policy_int(self, key: str, default: int) -> int:
        val = self.db.execute(
            text(
                """
                SELECT value FROM fare_policies
                WHERE key = :k AND valid_from <= :today
                  AND (valid_to IS NULL OR valid_to >= :today)
                ORDER BY valid_from DESC LIMIT 1
                """
            ),
            {"k": key, "today": self._today_vn()},
        ).scalar_one_or_none()
        if val is None:
            return default
        try:
            return int(str(val).strip('"'))
        except (TypeError, ValueError):
            return default

    def _today_vn(self) -> date:
        return datetime.now(ZoneInfo(self.settings.business_timezone)).date()

    def _next_blacklist_version(self) -> int:
        cur = self.db.execute(text("SELECT COALESCE(MAX(version), 0) FROM blacklist")).scalar_one()
        return int(cur) + 1

    # ---------- Guard: all 3 counter conditions ----------
    def _require_open_counter_shift(self, scope: DataScope, *, for_update: bool = False) -> dict[str, Any]:
        if "CASHIER" not in scope.role_keys or scope.client != "counter":
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Không đủ quyền",
                detail="Chỉ thu ngân trên App Quầy mới được thực hiện thao tác này.",
            )
        if not scope.device_id:
            raise ProblemException(
                status=403,
                code="DEVICE_NOT_ACTIVE",
                title="Thiếu máy quầy",
                detail="Phiên phải gắn với một máy quầy đã duyệt.",
            )
        dev = (
            self.db.execute(
                text("SELECT id, kind, status, company_id, name FROM devices WHERE id = :did"),
                {"did": scope.device_id},
            )
            .mappings()
            .first()
        )
        if not dev or dev["kind"] != "COUNTER" or dev["status"] != "ACTIVE":
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Máy quầy không hoạt động",
                detail="Máy quầy chưa được duyệt hoặc đã bị thu hồi.",
            )
        lock_sql = "FOR UPDATE" if for_update else ""
        shift = (
            self.db.execute(
                text(
                    f"""
                    SELECT id, user_id, device_id, company_id, role, status, slip_code,
                           opened_at, closed_at, opening_cash, cash_collected
                    FROM shifts
                    WHERE user_id = :uid AND device_id = :did AND role = 'CASHIER' AND status = 'OPEN'
                    ORDER BY opened_at DESC LIMIT 1
                    {lock_sql}
                    """
                ),
                {"uid": scope.user_id, "did": scope.device_id},
            )
            .mappings()
            .first()
        )
        if not shift:
            raise ProblemException(
                status=409,
                code="SHIFT_NOT_OPEN",
                title="Chưa mở ca quầy",
                detail="Vui lòng mở ca quầy trên máy này trước khi thao tác.",
            )
        return dict(shift)

    # ---------- Idempotency: lưu kết quả lần đầu để gửi lại trả đúng như vậy ----------
    def _replay(self, scope: DataScope, key: str, operation: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        """Gọi hai lần: trước khi đòi ca đang mở, và sau khi đã khóa ca quầy (FOR UPDATE) để hai lần gửi
        cùng lúc không cùng ghi. Vì vậy SHIFT_NOT_OPEN nghĩa là chắc chắn chưa ghi.

        Khóa đã dùng cho người, thao tác hoặc nội dung khác thì 409, không trả kết quả của thao tác khác.
        """
        row = (
            self.db.execute(
                text("SELECT actor_id, after FROM audit_logs WHERE id = :id AND action = :act"),
                {"id": uuid.uuid5(_IDEMPOTENCY_NS, key), "act": _IDEMPOTENCY_ACTION},
            )
            .mappings()
            .first()
        )
        if not row:
            return None
        saved = row["after"]
        if (
            row["actor_id"] != scope.user_id
            or saved["operation"] != operation
            or saved["fingerprint"] != _fingerprint(payload)
        ):
            raise ProblemException(
                status=409,
                code="IDEMPOTENCY_KEY_REUSED",
                title="Mã chống trùng đã dùng",
                detail="Mã chống trùng này đã dùng cho một thao tác hoặc nội dung khác.",
            )
        return {**saved["result"], "idempotent": True}

    def _remember(
        self, scope: DataScope, key: str, operation: str, payload: dict[str, Any], result: dict[str, Any]
    ) -> dict[str, Any]:
        self.db.execute(
            text(
                """
                INSERT INTO audit_logs (id, actor_id, action, entity, after)
                VALUES (:id, :actor, :act, 'counter_operation', CAST(:after AS jsonb))
                """
            ),
            {
                "id": uuid.uuid5(_IDEMPOTENCY_NS, key),
                "actor": scope.user_id,
                "act": _IDEMPOTENCY_ACTION,
                "after": json.dumps(
                    {"operation": operation, "fingerprint": _fingerprint(payload), "result": result}, default=str
                ),
            },
        )
        return result

    def _require_idempotency_key(self, key: str | None) -> str:
        clean = (key or "").strip()
        if not clean or len(clean) > 128:
            raise ProblemException(
                status=400,
                code="IDEMPOTENCY_KEY_REQUIRED",
                title="Thiếu mã chống trùng",
                detail="Bắt buộc truyền header Idempotency-Key cho mọi thao tác tiền.",
            )
        return clean

    def _forbid_self(self, scope: DataScope, target_user_id: uuid.UUID | None, managed_by_user_id: uuid.UUID | None = None) -> None:
        if target_user_id == scope.user_id or (managed_by_user_id is not None and managed_by_user_id == scope.user_id):
            raise ProblemException(
                status=403,
                code="SELF_ACTION_FORBIDDEN",
                title="Không thao tác trên tài khoản của mình",
                detail="Thu ngân không được thực hiện nghiệp vụ trên ví hoặc thẻ của chính mình.",
            )

    def _ensure_wallet(self, user_id: uuid.UUID, *, for_update: bool = False) -> dict[str, Any]:
        lock_sql = "FOR UPDATE" if for_update else ""
        row = (
            self.db.execute(
                text(f"SELECT id, user_id, debt_balance FROM wallets WHERE user_id = :uid {lock_sql}"),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        if not row:
            wid = uuid.uuid4()
            self.db.execute(
                text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :uid, 0) ON CONFLICT (user_id) DO NOTHING"),
                {"id": wid, "uid": user_id},
            )
            row = (
                self.db.execute(
                    text(f"SELECT id, user_id, debt_balance FROM wallets WHERE user_id = :uid {lock_sql}"),
                    {"uid": user_id},
                )
                .mappings()
                .first()
            )
        assert row is not None
        return dict(row)

    def _wallet_balance(self, wallet_id: uuid.UUID) -> int:
        return FareWalletRepository(self.db).compute_balance(wallet_id)

    def _verify_otp_challenge(
        self, challenge_id: uuid.UUID, *, phone: str, purposes: tuple[str, ...]
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, phone, purpose, expires_at, used_at
                    FROM otp_challenges WHERE id = :cid
                    """
                ),
                {"cid": challenge_id},
            )
            .mappings()
            .first()
        )
        if not row or row["used_at"] is None:
            raise ProblemException(
                status=400,
                code="OTP_REQUIRED",
                title="Chưa xác nhận OTP",
                detail="Cần xác nhận mã OTP của khách hàng trước khi thực hiện thao tác này.",
            )
        if row["purpose"] not in purposes:
            raise ProblemException(
                status=400,
                code="OTP_REQUIRED",
                title="OTP sai mục đích",
                detail="Mã OTP không dùng cho nghiệp vụ này.",
            )
        if _normalize_phone(row["phone"]) != _normalize_phone(phone):
            raise ProblemException(
                status=400,
                code="OTP_REQUIRED",
                title="OTP không khớp số điện thoại",
                detail="Mã OTP không thuộc số điện thoại đang thao tác.",
            )
        if row["expires_at"] + timedelta(minutes=15) < datetime.now(timezone.utc):
            raise ProblemException(
                status=400,
                code="OTP_EXPIRED",
                title="OTP đã hết hạn",
                detail="Phiên xác nhận OTP đã quá hạn, vui lòng gửi lại mã mới.",
            )
        return dict(row)

    def _consume_otp(self, challenge_id: uuid.UUID, operation: str, **data: Any) -> None:
        """Mỗi mã OTP chỉ dùng một lần cho mỗi thao tác; lỗi về sau thì rollback cùng giao dịch."""
        done = self.db.execute(
            text(
                """
                UPDATE otp_challenges
                SET consumed_ops = consumed_ops || jsonb_build_object(CAST(:op AS text), CAST(:data AS jsonb))
                WHERE id = :cid AND consumed_ops -> CAST(:op AS text) IS NULL
                RETURNING 1
                """
            ),
            {"cid": challenge_id, "op": operation, "data": json.dumps(data)},
        ).scalar_one_or_none()
        if done is None:
            raise ProblemException(
                status=400,
                code="OTP_USED",
                title="OTP đã dùng",
                detail="Mã OTP này đã được dùng cho thao tác này, vui lòng gửi mã mới.",
            )
        if self.settings.mock_services:
            mark_otp_used(challenge_id)

    # ---------- Auth (theo device-enrollment.md: chữ ký ECDSA P-256 trên nonce dùng một lần) ----------
    def login(self, body: CounterLoginRequest, *, ip_address: str | None = None) -> dict[str, Any]:
        pk_der = DeviceService(self.db)._verify_proof(
            client="counter",
            public_key=body.public_key,
            challenge_id=body.challenge_id,
            signature=body.signature,
            user_id=None,
        )
        user = (
            self.db.execute(
                text(
                    """
                    SELECT id, username, full_name, password_hash, status, company_id
                    FROM users WHERE username = :u
                    """
                ),
                {"u": body.username.strip()},
            )
            .mappings()
            .first()
        )
        identity_svc = IdentityService(self.db)
        if not user or not verify_password(user["password_hash"], body.password):
            if user:
                identity_svc.record_failed_login(
                    user_id=user["id"],
                    client="counter",
                    reason="WRONG_PASSWORD",
                    ip_address=ip_address,
                    device_label=body.device_label or body.device_name,
                )
            raise ProblemException(
                status=401,
                code="INVALID_CREDENTIALS",
                title="Sai thông tin đăng nhập",
                detail="Tên đăng nhập hoặc mật khẩu không đúng.",
            )
        recorded_codes = {
            "ACCOUNT_NOT_ACTIVE",
            "CLIENT_ROLE_MISMATCH",
            "COMPANY_MISMATCH",
            "COMPANY_SUSPENDED",
            "COMPANY_NOT_ACTIVE",
            "DEVICE_REJECTED",
            "DEVICE_REVOKED",
            "DEVICE_SUSPENDED",
            "DEVICE_KIND_MISMATCH",
            "NO_SHIFT_TODAY",
        }
        try:
            if user["status"] != "ACTIVE":
                raise ProblemException(
                    status=403,
                    code="ACCOUNT_NOT_ACTIVE",
                    title="Tài khoản không hoạt động",
                    detail="Tài khoản đang bị khóa hoặc chưa kích hoạt.",
                )
            roles = self.db.execute(
                text("SELECT role FROM user_roles WHERE user_id = :uid"),
                {"uid": user["id"]},
            ).scalars().all()
            is_it_only = "IT" in roles and "CASHIER" not in roles
            if "CASHIER" not in roles and not is_it_only:
                raise ProblemException(
                    status=403,
                    code="CLIENT_ROLE_MISMATCH",
                    title="Sai loại ứng dụng",
                    detail="Chỉ Thu ngân (CASHIER) hoặc IT đơn vị (chuẩn bị máy) được đăng nhập App Quầy.",
                )
            comp_status = self.db.execute(
                text("SELECT status FROM transport_companies WHERE id = :cid"),
                {"cid": user["company_id"]},
            ).scalar_one_or_none()
            if comp_status != "ACTIVE":
                raise ProblemException(
                    status=403,
                    code="COMPANY_NOT_ACTIVE",
                    title="Đơn vị chưa hoạt động",
                    detail="Đơn vị vận tải hiện không ở trạng thái hoạt động.",
                )
            company_name = self.db.execute(
                text("SELECT name FROM transport_companies WHERE id = :cid"), {"cid": user["company_id"]}
            ).scalar_one()
            device_svc = DeviceService(self.db)
            account = IdentityRepository(self.db).get_user_by_id_raw(user["id"])
            if is_it_only:
                res = device_svc.prepare_device(account, pk_der, body.device_name, company_name, kind="COUNTER")
                return {"status": "PREPARED", **res}

            def open_session(_: Any, dev: dict[str, Any]) -> dict[str, Any]:
                return self._open_counter_session(user, dev, body.device_label, ip_address=ip_address)

            res = device_svc.staff_on_device(
                account, pk_der, body.device_name or "Máy quầy mới", company_name,
                kind="COUNTER", shift_role="CASHIER", on_active=open_session,
            )
            if res["device_status"] == "PENDING":
                return {
                    **res,
                    "status": "PENDING",
                    "device_id": res["enrollment_id"],
                    "message": "Máy quầy đang chờ IT đơn vị duyệt.",
                }
            return res
        except ProblemException as exc:
            if exc.code in recorded_codes:
                identity_svc.record_failed_login(
                    user_id=user["id"],
                    client="counter",
                    reason=exc.code,
                    ip_address=ip_address,
                    device_label=body.device_label or body.device_name,
                )
            raise

    def _open_counter_session(
        self, user: Any, dev: dict[str, Any], device_label: str | None, *, ip_address: str | None = None
    ) -> dict[str, Any]:
        certificate, hmac_key = DeviceService(self.db).device_credentials(dev)
        now_utc = datetime.now(timezone.utc)
        sid = uuid.uuid4()
        refresh_token = generate_refresh_token()
        expires_at = now_utc + timedelta(seconds=self.settings.refresh_ttl_pos_counter_seconds)
        self.db.execute(
            text(
                """
                INSERT INTO sessions (id, user_id, client, device_id, device_label, refresh_hash, expires_at, ip_address)
                VALUES (:id, :uid, 'counter', :did, :label, :rh, :exp, CAST(:ip AS inet))
                """
            ),
            {
                "id": sid,
                "uid": user["id"],
                "did": dev["id"],
                "label": device_label or dev["name"] or "COUNTER",
                "rh": hash_secret(refresh_token),
                "exp": expires_at,
                "ip": ip_address,
            },
        )
        access_token = create_access_token(
            user_id=user["id"],
            session_id=sid,
            client="counter",
        )
        company_name = self.db.execute(
            text("SELECT name FROM transport_companies WHERE id = :cid"), {"cid": user["company_id"]}
        ).scalar_one()
        return {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "token_type": "bearer",
            "user": {
                "id": str(user["id"]),
                "username": user["username"],
                "full_name": user["full_name"],
                "company_id": str(user["company_id"]),
            },
            "device": {
                "id": str(dev["id"]),
                "name": dev["name"],
                "kind": dev["kind"],
                "status": dev["status"],
                "certificate": certificate,
                "company_name": company_name,
            },
            "device_status": "ACTIVE",
            "hmac_key": hmac_key,
        }

    # ---------- Shifts ----------
    def get_current_shift(self, scope: DataScope) -> dict[str, Any]:
        if "CASHIER" not in scope.role_keys or scope.client != "counter":
            raise ProblemException(status=403, code="FORBIDDEN", title="Không đủ quyền", detail="Chỉ thu ngân.")
        shift = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.slip_code, s.status, s.opened_at, s.opening_cash, s.cash_collected,
                           s.device_id, a.counter_location
                    FROM shifts s
                    LEFT JOIN shift_assignments a ON a.id = s.shift_assignment_id
                    WHERE s.user_id = :uid AND s.device_id = :did AND s.role = 'CASHIER' AND s.status = 'OPEN'
                    ORDER BY s.opened_at DESC LIMIT 1
                    """
                ),
                {"uid": scope.user_id, "did": scope.device_id},
            )
            .mappings()
            .first()
        )
        if not shift:
            return {"shift": None, "assignment": self._today_assignment(scope)}
        return {
            "shift": {
                "id": str(shift["id"]),
                "slip_code": shift["slip_code"],
                "status": shift["status"],
                "opened_at": shift["opened_at"].isoformat(),
                "opening_cash": int(shift["opening_cash"] or 0),
                "cash_collected": int(shift["cash_collected"] or 0),
                "device_id": str(shift["device_id"]),
                "counter_location": shift["counter_location"],
                "breakdown": self._shift_breakdown(shift["id"]),
            },
            "assignment": None,
        }

    def _today_assignment(self, scope: DataScope) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT start_at, end_at, counter_location FROM shift_assignments
                    WHERE user_id = :uid AND role = 'CASHIER' AND work_date = :d
                      AND status IN ('PUBLISHED', 'DRAFT')
                    ORDER BY start_at ASC LIMIT 1
                    """
                ),
                {"uid": scope.user_id, "d": self._today_vn()},
            )
            .mappings()
            .first()
        )
        if not row:
            return None
        return {
            "start_at": row["start_at"].isoformat(),
            "end_at": row["end_at"].isoformat(),
            "counter_location": row["counter_location"],
        }

    def _shift_breakdown(self, shift_id: uuid.UUID) -> dict[str, int]:
        """Thu chi trong ca của chính mình (màn kết ca U4); app không tự cộng."""
        tx = (
            self.db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(amount) FILTER (WHERE type = 'CASH_TOPUP'), 0) AS cash_topup,
                           COALESCE(SUM(amount) FILTER (WHERE type = 'CARD_DEPOSIT'), 0) AS card_deposit,
                           COALESCE(SUM(amount) FILTER (WHERE type IN ('DEPOSIT_REFUND', 'CARD_RETURN_REFUND')), 0) AS refunds
                    FROM wallet_transactions WHERE shift_id = :sid
                    """
                ),
                {"sid": shift_id},
            )
            .mappings()
            .one()
        )
        received = (
            self.db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(cash_received), 0) AS total, COUNT(*) AS n
                    FROM shifts WHERE received_in_shift_id = :sid
                    """
                ),
                {"sid": shift_id},
            )
            .mappings()
            .one()
        )
        return {
            "cash_topup": int(tx["cash_topup"]),
            "card_deposit": int(tx["card_deposit"]),
            "refunds": int(tx["refunds"]),
            "handover_received": int(received["total"]),
            "handover_count": int(received["n"]),
        }

    def open_shift(self, scope: DataScope, body: CounterOpenShiftRequest) -> dict[str, Any]:
        if "CASHIER" not in scope.role_keys or scope.client != "counter" or not scope.device_id:
            raise ProblemException(status=403, code="FORBIDDEN", title="Không đủ quyền", detail="Chỉ thu ngân trên máy quầy.")
        comp_status = self.db.execute(
            text("SELECT status FROM transport_companies WHERE id = :cid"),
            {"cid": scope.company_id},
        ).scalar_one_or_none()
        if comp_status != "ACTIVE":
            raise ProblemException(
                status=403,
                code="COMPANY_NOT_ACTIVE",
                title="Đơn vị chưa hoạt động",
                detail="Đơn vị vận tải hiện không ở trạng thái hoạt động, không thể mở ca mới.",
            )
        today = self._today_vn()
        now_utc = datetime.now(timezone.utc)
        sa = (
            self.db.execute(
                text(
                    """
                    SELECT id FROM shift_assignments
                    WHERE user_id = :uid AND role = 'CASHIER' AND work_date = :d
                      AND status IN ('PUBLISHED', 'DRAFT')
                    ORDER BY start_at ASC LIMIT 1
                    """
                ),
                {"uid": scope.user_id, "d": today},
            )
            .mappings()
            .first()
        )
        if not sa:
            raise ProblemException(
                status=409,
                code="NO_ASSIGNMENT_TODAY",
                title="Chưa được phân ca",
                detail="Bạn chưa có phân ca thu ngân (CASHIER) trong ngày hôm nay.",
            )
        sa_id = sa["id"]
        self.db.execute(text("UPDATE shift_assignments SET status = 'OPEN' WHERE id = :id"), {"id": sa_id})
        shift_id = uuid.uuid4()
        slip_code = f"CQ-{secrets.token_hex(3).upper()}"
        try:
            with self.db.begin_nested():
                self.db.execute(
                    text(
                        """
                        INSERT INTO shifts (
                            id, user_id, device_id, role, company_id, opened_at,
                            clock_offset_ms, opening_cash, cash_collected, shift_assignment_id,
                            status, slip_code
                        ) VALUES (
                            :id, :uid, :did, 'CASHIER', :cid, :now,
                            0, :open_cash, :open_cash, :sa_id,
                            'OPEN', :slip
                        )
                        """
                    ),
                    {
                        "id": shift_id,
                        "uid": scope.user_id,
                        "did": scope.device_id,
                        "cid": scope.company_id,
                        "now": now_utc,
                        "open_cash": int(body.opening_cash),
                        "sa_id": sa_id,
                        "slip": slip_code,
                    },
                )
        except IntegrityError as exc:
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_OPEN",
                title="Đã có ca đang mở",
                detail="Mỗi nhân viên chỉ được mở một ca tại một thời điểm.",
            ) from exc
        return {
            "id": str(shift_id),
            "slip_code": slip_code,
            "status": "OPEN",
            "opened_at": now_utc.isoformat(),
            "opening_cash": int(body.opening_cash),
            "cash_collected": int(body.opening_cash),
            "device_id": str(scope.device_id),
        }

    def close_shift(self, scope: DataScope, shift_id: uuid.UUID, body: CounterCloseShiftRequest) -> dict[str, Any]:
        shift = self._require_open_counter_shift(scope, for_update=True)
        if shift["id"] != shift_id:
            raise ProblemException(
                status=409,
                code="SHIFT_NOT_OPEN",
                title="Ca không khớp",
                detail="Ca cần kết không phải là ca quầy đang mở trên máy này.",
            )
        now_utc = datetime.now(timezone.utc)
        self.db.execute(
            text("UPDATE shifts SET status = 'CLOSED', closed_at = :now WHERE id = :id"),
            {"id": shift_id, "now": now_utc},
        )
        self.db.execute(
            text(
                """
                UPDATE shift_assignments SET status = 'DONE'
                WHERE id = (SELECT shift_assignment_id FROM shifts WHERE id = :id)
                """
            ),
            {"id": shift_id},
        )
        # Phiếu kết ca KHÔNG bao giờ in/trả cash_collected hay số vé lẻ
        return {
            "id": str(shift_id),
            "slip_code": shift["slip_code"],
            "status": "CLOSED",
            "opened_at": shift["opened_at"].isoformat(),
            "closed_at": now_utc.isoformat(),
            "receipt_note": "Phiếu bàn giao không in số tiền phải nộp; người nhận phải tự đếm trước khi xác nhận.",
        }

    def list_pending_handover(self, scope: DataScope) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT s.id, s.slip_code, s.role, s.vehicle_plate, s.opened_at, s.closed_at,
                           s.user_id, u.full_name AS staff_name, r.ref AS route_ref,
                           (s.force_closed_by IS NOT NULL) AS force_closed
                    FROM shifts s
                    JOIN users u ON u.id = s.user_id
                    LEFT JOIN routes r ON r.id = s.route_id
                    WHERE s.company_id = :cid AND s.status = 'CLOSED' AND s.user_id <> :uid
                    ORDER BY s.closed_at ASC NULLS LAST
                    LIMIT 100
                    """
                ),
                {"cid": scope.company_id, "uid": scope.user_id},
            )
            .mappings()
            .all()
        )
        # TUYỆT ĐỐI KHÔNG trả cash_collected, expected_cash hay ticket_count!
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "slip_code": r["slip_code"],
                    "role": r["role"],
                    "staff_name": r["staff_name"],
                    "route_ref": r["route_ref"],
                    "vehicle_plate": r["vehicle_plate"],
                    "opened_at": r["opened_at"].isoformat(),
                    "closed_at": r["closed_at"].isoformat() if r["closed_at"] else None,
                    "force_closed": bool(r["force_closed"]),
                }
                for r in rows
            ]
        }

    def receive_cash(
        self,
        scope: DataScope,
        shift_id: uuid.UUID,
        body: CounterReceiveCashRequest,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        idem = self._require_idempotency_key(idempotency_key) if idempotency_key is not None else None
        payload = {**body.model_dump(), "shift_id": shift_id}
        # Hỏi lại kết quả thì không cần ca còn mở (ca có thể vừa bị đóng cưỡng bức)
        if idem and (replayed := self._replay(scope, idem, "RECEIVE_CASH", payload)):
            return replayed
        counter_shift = self._require_open_counter_shift(scope, for_update=True)
        if idem and (replayed := self._replay(scope, idem, "RECEIVE_CASH", payload)):
            return replayed
        target = (
            self.db.execute(
                text(
                    """
                    SELECT id, user_id, device_id, company_id, status, cash_collected,
                           force_closed_by, slip_code
                    FROM shifts WHERE id = :id FOR UPDATE
                    """
                ),
                {"id": shift_id},
            )
            .mappings()
            .first()
        )
        if not target or target["company_id"] != scope.company_id:
            raise not_found("Ca làm việc")
        if target["status"] != "CLOSED":
            raise ProblemException(
                status=409,
                code="SHIFT_NOT_CLOSED",
                title="Ca không chờ bàn giao",
                detail="Chỉ nhận tiền cho ca đã kết (CLOSED).",
            )
        if target["user_id"] == scope.user_id:
            raise ProblemException(
                status=403,
                code="SELF_RECEIVE_FORBIDDEN",
                title="Không tự nhận tiền",
                detail="Người nhận tiền phải khác người nộp tiền.",
            )
        chain_open = (
            self.db.execute(
                text(
                    """
                    SELECT 1 FROM review_flags
                    WHERE kind = 'CHAIN_GAP' AND target_type = 'DEVICE'
                      AND target_id = :did AND status = 'OPEN'
                    LIMIT 1
                    """
                ),
                {"did": target["device_id"]},
            ).scalar_one_or_none()
            is not None
        )
        expected = int(target["cash_collected"] or 0)
        received = int(body.received_cash)
        force_closed = target["force_closed_by"] is not None
        matched = received == expected and not force_closed and not chain_open
        new_status = "RECONCILED" if matched else "DISCREPANCY"
        self.db.execute(
            text(
                """
                UPDATE shifts
                SET cash_received = :recv,
                    received_by = :by,
                    received_at = now(),
                    received_in_shift_id = :in_shift,
                    status = :st
                WHERE id = :id
                """
            ),
            {
                "id": shift_id,
                "recv": received,
                "by": scope.user_id,
                "in_shift": counter_shift["id"],
                "st": new_status,
            },
        )
        # Cộng tiền thực nhận vào quỹ của ca quầy hiện tại
        new_counter_cash = int(counter_shift["cash_collected"] or 0) + received
        self.db.execute(
            text("UPDATE shifts SET cash_collected = :c WHERE id = :id"),
            {"id": counter_shift["id"], "c": new_counter_cash},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_RECEIVE_CASH",
            entity="shifts",
            entity_id=shift_id,
            after={
                "status": new_status,
                "received_cash": received,
                "expected_cash": expected,
                "difference": received - expected,
                "received_in_shift_id": str(counter_shift["id"]),
                "force_closed": force_closed,
                "chain_flag_open": chain_open,
            },
            reason=(body.note or "").strip() or None,
        )
        result = {
            "id": str(shift_id),
            "slip_code": target["slip_code"],
            "status": new_status,
            "received_cash": received,
            "expected_cash": expected,
            "difference": received - expected,
            "force_closed": force_closed,
            "chain_flag_open": chain_open,
            "counter_shift_cash": new_counter_cash,
        }
        return self._remember(scope, idem, "RECEIVE_CASH", payload, result) if idem else result

    # ---------- OTP (dùng chung IdentityService._create_otp, lưu số lần sai khi lỗi) ----------
    def request_otp(self, scope: DataScope, body: CounterOtpRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        phone = _normalize_phone(body.phone)
        user = (
            self.db.execute(text("SELECT id FROM users WHERE phone = :p"), {"p": phone})
            .mappings()
            .first()
        )
        if user:
            self._forbid_self(scope, user["id"])
        # Giới hạn số lần gửi OTP theo số điện thoại (5 lần / 10 phút)
        recent = self.db.execute(
            text(
                """
                SELECT COUNT(*) FROM otp_challenges
                WHERE phone = :p AND expires_at >= now() - interval '10 minutes'
                """
            ),
            {"p": phone},
        ).scalar_one()
        if int(recent) >= 5:
            raise ProblemException(
                status=429,
                code="OTP_RATE_LIMITED",
                title="Gửi OTP quá nhanh",
                detail="Số điện thoại này đã nhận quá số mã OTP cho phép, vui lòng chờ ít phút.",
            )
        res = IdentityService(self.db)._create_otp(
            phone=phone,
            purpose=body.purpose,
            user_id=user["id"] if user else None,
        )
        res["phone"] = phone
        return res

    def verify_otp(self, scope: DataScope, body: CounterOtpVerifyRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        row = (
            self.db.execute(
                text(
                    """
                    SELECT id, phone, purpose, code_hash, attempts, expires_at, used_at
                    FROM otp_challenges WHERE id = :cid FOR UPDATE
                    """
                ),
                {"cid": body.challenge_id},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Yêu cầu OTP")
        if row["used_at"] is not None:
            raise ProblemException(
                status=400,
                code="OTP_USED",
                title="OTP đã dùng",
                detail="Mã OTP này đã được sử dụng.",
            )
        if row["expires_at"] <= datetime.now(timezone.utc):
            raise ProblemException(status=400, code="OTP_EXPIRED", title="OTP hết hạn", detail="Mã OTP đã hết hạn.")
        if int(row["attempts"]) >= self.settings.otp_max_attempts:
            raise ProblemException(status=429, code="OTP_MAX_ATTEMPTS", title="Sai quá số lần", detail="Yêu cầu OTP đã bị khóa.")
        if bytes(row["code_hash"]) != hash_secret(body.otp_code):
            self.db.execute(
                text("UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = :cid"),
                {"cid": body.challenge_id},
            )
            # Commit ngay để số lần sai không bị rollback khi trả lỗi 400
            self.db.commit()
            record_failed_attempt(body.challenge_id)
            raise ProblemException(status=400, code="INVALID_OTP", title="Sai mã OTP", detail="Mã OTP không đúng.")
        self.db.execute(
            text("UPDATE otp_challenges SET used_at = now() WHERE id = :cid"),
            {"cid": body.challenge_id},
        )
        if self.settings.mock_services:
            mark_otp_used(body.challenge_id)
        return {"verified": True, "challenge_id": str(row["id"]), "phone": row["phone"], "purpose": row["purpose"]}

    # ---------- Customer lookup (mandatory reason + audit even when not found) ----------
    def lookup_customer(self, scope: DataScope, body: CounterLookupRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        user_id: uuid.UUID | None = None
        card_row: dict[str, Any] | None = None
        used_otp: uuid.UUID | None = None
        lookup_by = (
            "qr"
            if body.qr and body.qr.strip()
            else "card_uid"
            if body.card_uid
            else "phone"
            if body.phone
            else "complaint_id"
        )
        qr_device_id: uuid.UUID | None = None

        if body.qr and body.qr.strip():
            server_spki = base64.b64decode(get_cert_public_key_b64())
            ref_sec = int(datetime.now(timezone.utc).timestamp())
            try:
                dyn = verify_dynamic_qr(
                    body.qr.strip(),
                    server_spki,
                    now_sec=ref_sec,
                    max_skew_seconds=self.settings.qr_max_skew_seconds,
                )
            except ValueError as exc:
                err_code = "QR_EXPIRED" if str(exc) == "QR_EXPIRED" else "QR_INVALID"
                write_audit_log(
                    self.db,
                    actor_id=scope.user_id,
                    action="COUNTER_CUSTOMER_LOOKUP",
                    entity="users",
                    entity_id=None,
                    after={"reason": body.reason, "found": False, "by": "qr", "error_code": err_code},
                    reason=body.reason,
                )
                self.db.commit()
                if err_code == "QR_EXPIRED":
                    raise ProblemException(
                        status=400,
                        code="QR_EXPIRED",
                        title="Mã QR đã hết hạn",
                        detail="Mã QR động đã hết hạn. Vui lòng yêu cầu khách mở lại mã mới.",
                    ) from exc
                raise ProblemException(
                    status=400,
                    code="QR_INVALID",
                    title="Mã QR không hợp lệ",
                    detail="Không xác thực được mã QR động của khách. Vui lòng yêu cầu khách mở lại mã.",
                ) from exc
            if PosOpsRepository(self.db).is_device_revoked(dyn.cert.device_id):
                write_audit_log(
                    self.db,
                    actor_id=scope.user_id,
                    action="COUNTER_CUSTOMER_LOOKUP",
                    entity="users",
                    entity_id=None,
                    after={
                        "reason": body.reason,
                        "found": False,
                        "by": "qr",
                        "device_id": str(dyn.cert.device_id),
                        "error_code": "DEVICE_CERT_REVOKED",
                    },
                    reason=body.reason,
                )
                self.db.commit()
                raise ProblemException(
                    status=400,
                    code="DEVICE_CERT_REVOKED",
                    title="Thiết bị đã bị thu hồi",
                    detail="Chứng chỉ thiết bị của mã QR này đã bị thu hồi. Vui lòng dùng cách xác thực khác.",
                )
            qr_device_id = dyn.cert.device_id
            user_id = dyn.cert.subject_id
        elif body.card_uid:
            cr = (
                self.db.execute(
                    text(
                        """
                        SELECT id, uid, owner_user_id, managed_by_user_id, card_type,
                               deposit_amount, status, locked_at
                        FROM physical_cards WHERE uid = :uid
                        """
                    ),
                    {"uid": body.card_uid.strip()},
                )
                .mappings()
                .first()
            )
            if cr:
                card_row = dict(cr)
                user_id = cr["owner_user_id"]
        elif body.phone:
            phone = _normalize_phone(body.phone)
            # Nạp tiền không cần OTP, nhưng đã đưa mã thì mã phải đúng mới được xem đầy đủ
            if body.reason != "TOPUP" or body.otp_challenge_id:
                if not body.otp_challenge_id:
                    raise ProblemException(
                        status=400,
                        code="OTP_REQUIRED",
                        title="Cần xác nhận OTP",
                        detail="Tra cứu bằng số điện thoại cho nghiệp vụ này cần OTP.",
                    )
                self._verify_otp_challenge(
                    body.otp_challenge_id, phone=phone, purposes=LOOKUP_OTP_PURPOSES[body.reason]
                )
                used_otp = body.otp_challenge_id
            ur = self.db.execute(text("SELECT id FROM users WHERE phone = :p"), {"p": phone}).scalar_one_or_none()
            user_id = ur
        elif body.complaint_id:
            ur = self.db.execute(
                text("SELECT user_id FROM complaints WHERE id = :id"),
                {"id": body.complaint_id},
            ).scalar_one_or_none()
            user_id = ur

        # Ghi audit log KỂ CẢ KHI KHÔNG TÌM THẤY (commit trước khi raise 404 để không bị rollback)
        if not user_id:
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="COUNTER_CUSTOMER_LOOKUP",
                entity="users",
                entity_id=None,
                after={
                    "reason": body.reason,
                    "found": False,
                    "by": lookup_by,
                },
                reason=body.reason,
            )
            self.db.commit()
            raise not_found("Khách hàng")

        user = (
            self.db.execute(
                text(
                    """
                    SELECT id, full_name, phone, status, concession, concession_until
                    FROM users WHERE id = :uid
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        if not user:
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="COUNTER_CUSTOMER_LOOKUP",
                entity="users",
                entity_id=None,
                after={
                    "reason": body.reason,
                    "found": False,
                    "by": lookup_by,
                    **({"device_id": str(qr_device_id)} if qr_device_id else {}),
                },
                reason=body.reason,
            )
            self.db.commit()
            raise not_found("Khách hàng")
        self._forbid_self(scope, user["id"], card_row["managed_by_user_id"] if card_row else None)

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_CUSTOMER_LOOKUP",
            entity="users",
            entity_id=user["id"],
            after={
                "reason": body.reason,
                "found": True,
                "by": lookup_by,
                **({"device_id": str(qr_device_id)} if qr_device_id else {}),
            },
            reason=body.reason,
        )
        # Chỉ tiêu thụ khi tra được: lượt không thấy khách đã commit nhật ký trước khi trả 404
        if used_otp:
            self._consume_otp(used_otp, "LOOKUP")

        # Nạp tiền bằng SĐT không OTP: chỉ hiện tên rút gọn
        if body.phone and body.reason == "TOPUP" and not body.otp_challenge_id:
            return {
                "user_id": str(user["id"]),
                "short_name": _short_name(user["full_name"]),
                "limited_view": True,
                "recent_trips": None,
            }

        wallet = self._ensure_wallet(user["id"])
        balance = self._wallet_balance(wallet["id"])
        cards = (
            self.db.execute(
                text(
                    """
                    SELECT id, uid, card_type, deposit_amount, status, managed_by_user_id, locked_at
                    FROM physical_cards WHERE owner_user_id = :uid
                    ORDER BY id DESC
                    """
                ),
                {"uid": user["id"]},
            )
            .mappings()
            .all()
        )
        passes = (
            self.db.execute(
                text(
                    """
                    SELECT id, kind, activated_at, valid_until
                    FROM passes
                    WHERE user_id = :uid AND cancelled_at IS NULL
                      AND (valid_until IS NULL OR valid_until >= now())
                    ORDER BY valid_until DESC NULLS LAST
                    """
                ),
                {"uid": user["id"]},
            )
            .mappings()
            .all()
        )
        # 20 lượt gần nhất CHỈ trả khi lý do là COMPLAINT
        recent_trips = None
        if body.reason == "COMPLAINT":
            trip_rows = (
                self.db.execute(
                    text(
                        """
                        SELECT s.id, s.scanned_at, s.fare_charged, s.fare_rule_applied,
                               s.method, s.stop_seq,
                               r.ref AS route_ref, r.name AS route_name,
                               v.fare AS paid, v.complaint_refunded, o.stop_seq AS exit_stop_seq
                        FROM scan_logs s
                        LEFT JOIN v_ride_fares v ON v.scan_log_id = s.id
                        LEFT JOIN LATERAL (
                            SELECT stop_seq FROM scan_logs
                            WHERE matched_on_id = s.id AND tap = 'OFF'
                            ORDER BY scanned_at DESC LIMIT 1
                        ) o ON TRUE
                        LEFT JOIN trips t ON t.id = s.trip_id
                        LEFT JOIN shifts sh ON sh.id = t.shift_id
                        LEFT JOIN routes r ON r.id = sh.route_id
                        WHERE s.user_id = :uid AND s.tap = 'ON'
                        ORDER BY s.scanned_at DESC
                        LIMIT 20
                        """
                    ),
                    {"uid": user["id"]},
                )
                .mappings()
                .all()
            )
            recent_trips = [
                {
                    "id": str(tr["id"]),
                    "scanned_at": tr["scanned_at"].isoformat(),
                    "route_ref": tr["route_ref"],
                    "route_name": tr["route_name"],
                    "method": tr["method"],
                    "board_stop_seq": tr["stop_seq"],
                    "exit_stop_seq": tr["exit_stop_seq"],
                    # Số thực trả lấy từ sổ cái; fare_charged chỉ là giá lúc lên xe
                    "fare_paid": max(0, int(tr["paid"] or 0) - int(tr["complaint_refunded"] or 0)),
                    "fare_charged": int(tr["fare_charged"] or 0),
                    "fare_rule_applied": tr["fare_rule_applied"],
                }
                for tr in trip_rows
            ]

        return {
            "user_id": str(user["id"]),
            "short_name": _short_name(user["full_name"]),
            "phone": user["phone"],
            "status": user["status"],
            "balance": balance,
            "debt_balance": int(wallet["debt_balance"]),
            "concession_type": user["concession"],
            "concession_valid_until": user["concession_until"].isoformat() if user["concession_until"] else None,
            "cards": [
                {
                    "id": str(c["id"]),
                    "uid": c["uid"],
                    "card_type": c["card_type"],
                    "deposit_amount": int(c["deposit_amount"]),
                    "status": c["status"],
                    "is_managed": c["managed_by_user_id"] is not None,
                    "locked_at": c["locked_at"].isoformat() if c["locked_at"] else None,
                }
                for c in cards
            ],
            "passes": [
                {
                    "id": str(p["id"]),
                    "pass_type": p["kind"],
                    "status": "ACTIVE" if p["activated_at"] else "UNUSED",
                    "valid_until": p["valid_until"].isoformat() if p["valid_until"] else None,
                }
                for p in passes
            ],
            "recent_trips": recent_trips,
        }

    # ---------- Topup suggestions & cash topup ----------
    def topup_suggestions(self, scope: DataScope, body: CounterTopupSuggestionsRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        uid = body.user_id
        if not uid and body.card_uid:
            uid = self.db.execute(
                text("SELECT owner_user_id FROM physical_cards WHERE uid = :u"),
                {"u": body.card_uid.strip()},
            ).scalar_one_or_none()
        if not uid and body.phone:
            uid = self.db.execute(
                text("SELECT id FROM users WHERE phone = :p"),
                {"p": _normalize_phone(body.phone)},
            ).scalar_one_or_none()
        if not uid:
            raise not_found("Khách hàng")
        self._forbid_self(scope, uid)
        full_view = self._topup_full_view(uid, body.card_uid, body.otp_challenge_id)
        wallet = self._ensure_wallet(uid)
        balance = self._wallet_balance(wallet["id"])
        debt = int(wallet["debt_balance"])
        min_topup = self._get_policy_int("MIN_TOPUP", 10_000)
        # Số dư tối thiểu lấy từ mức giá cao nhất đang hiệu lực (bậc số trạm hoặc nhóm giá)
        max_band = self.db.execute(
            text(
                """
                SELECT GREATEST(
                    COALESCE((SELECT MAX(fare) FROM fare_stop_bands WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)), 0),
                    COALESCE((SELECT MAX(base_fare) FROM fare_group_prices WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)), 0)
                )
                """
            ),
            {"d": self._today_vn()},
        ).scalar_one()
        min_required = int(max_band) if int(max_band) > 0 else min_topup
        common = {
            "user_id": str(uid),
            "min_topup": min_topup,
            "min_boarding_balance": min_required,
        }
        if not full_view:
            # Chỉ biết số điện thoại: gợi ý không phụ thuộc số dư, nợ (kẻo suy ra được)
            return {
                **common,
                "limited_view": True,
                "suggested_amounts": sorted({max(min_topup, min_required), 50_000, 100_000, 200_000}),
            }
        base_suggest = max(min_topup, min_required + debt - max(0, balance))
        quick = sorted({
            max(min_topup, min_required),
            max(min_topup, base_suggest),
            50_000,
            100_000,
            200_000,
        })
        preview: dict[str, int] = {}
        if body.amount is not None:
            repaid = min(debt, body.amount)
            preview = {"preview_debt_repaid": repaid, "preview_balance_after": balance + body.amount - repaid}
        return {
            **common,
            "limited_view": False,
            "balance": balance,
            "debt_balance": debt,
            "low_balance_warning": balance < min_required or debt > 0,
            "suggested_amounts": quick,
            **preview,
        }

    def _topup_full_view(self, user_id: uuid.UUID, card_uid: str | None, otp_challenge_id: uuid.UUID | None) -> bool:
        """Số dư, nợ chỉ lộ khi khách đã chứng minh: chạm thẻ của chính ví đó, hoặc OTP gửi tới số của ví."""
        if card_uid:
            owner = self.db.execute(
                text("SELECT owner_user_id FROM physical_cards WHERE uid = :u AND status = 'ACTIVE'"),
                {"u": card_uid.strip()},
            ).scalar_one_or_none()
            if owner == user_id:
                return True
        if otp_challenge_id:
            phone = self.db.execute(text("SELECT phone FROM users WHERE id = :u"), {"u": user_id}).scalar_one_or_none()
            if phone:
                try:
                    self._verify_otp_challenge(
                        otp_challenge_id, phone=phone, purposes=("LOOKUP", "REPORT_LOST", "REPLACE_CARD", "CARD_ISSUE")
                    )
                    return True
                except ProblemException:
                    return False
        return False

    def _apply_cash_topup_in_tx(
        self,
        *,
        wallet: dict[str, Any],
        user_id: uuid.UUID,
        shift_id: uuid.UUID,
        amount: int,
        idem_prefix: str,
    ) -> tuple[uuid.UUID, int, int]:
        """Dùng chung cho nạp tiền mặt tại quầy và nạp ban đầu khi phát thẻ."""
        min_topup = self._get_policy_int("MIN_TOPUP", 10_000)
        if amount < min_topup:
            raise ProblemException(
                status=422,
                code="MINIMUM_AMOUNT",
                title="Số tiền quá thấp",
                detail=f"Số tiền nạp tối thiểu là {min_topup:,}đ.",
            )
        tx_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO wallet_transactions (id, wallet_id, type, amount, shift_id, idempotency_key)
                VALUES (:id, :wid, 'CASH_TOPUP', :amt, :sid, :k)
                """
            ),
            {"id": tx_id, "wid": wallet["id"], "amt": int(amount), "sid": shift_id, "k": idem_prefix},
        )
        debt = int(wallet["debt_balance"])
        debt_repaid = 0
        if debt > 0:
            debt_repaid = min(debt, int(amount))
            new_debt = debt - debt_repaid
            self.db.execute(
                text("UPDATE wallets SET debt_balance = :d WHERE id = :id"),
                {"id": wallet["id"], "d": new_debt},
            )
            self.db.execute(
                text(
                    """
                    INSERT INTO wallet_transactions (id, wallet_id, type, amount, shift_id, idempotency_key)
                    VALUES (:id, :wid, 'DEBT_REPAY', :amt, :sid, :k)
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "wid": wallet["id"],
                    "amt": -debt_repaid,
                    "sid": shift_id,
                    "k": f"{idem_prefix}:debt",
                },
            )
            debt = new_debt
            if debt == 0:
                self.db.execute(
                    text("DELETE FROM blacklist WHERE target_type = 'USER' AND target_id = :uid AND reason = 'DEBT'"),
                    {"uid": user_id},
                )
        return tx_id, debt_repaid, debt

    def cash_topup(
        self, scope: DataScope, body: CounterCashTopupRequest, idempotency_key: str | None
    ) -> dict[str, Any]:
        idem = self._require_idempotency_key(idempotency_key)
        payload = body.model_dump()
        # Hỏi lại kết quả thì không cần ca còn mở (ca có thể vừa bị đóng cưỡng bức)
        if replayed := self._replay(scope, idem, "TOPUP", payload):
            return replayed
        shift = self._require_open_counter_shift(scope, for_update=True)
        if replayed := self._replay(scope, idem, "TOPUP", payload):
            return replayed

        uid = body.user_id
        if not uid and body.card_uid:
            uid = self.db.execute(
                text("SELECT owner_user_id FROM physical_cards WHERE uid = :u"),
                {"u": body.card_uid.strip()},
            ).scalar_one_or_none()
        if not uid and body.phone:
            uid = self.db.execute(
                text("SELECT id FROM users WHERE phone = :p"),
                {"p": _normalize_phone(body.phone)},
            ).scalar_one_or_none()
        if not uid:
            raise not_found("Khách hàng")
        self._forbid_self(scope, uid)

        wallet = self._ensure_wallet(uid, for_update=True)
        tx_id, debt_repaid, debt = self._apply_cash_topup_in_tx(
            wallet=wallet,
            user_id=uid,
            shift_id=shift["id"],
            amount=int(body.amount),
            idem_prefix=f"counter:topup:{idem}",
        )
        new_shift_cash = int(shift["cash_collected"] or 0) + int(body.amount)
        self.db.execute(
            text("UPDATE shifts SET cash_collected = :c WHERE id = :id"),
            {"id": shift["id"], "c": new_shift_cash},
        )
        result: dict[str, Any] = {
            "idempotent": False,
            "transaction_id": str(tx_id),
            "amount": int(body.amount),
            "shift_id": str(shift["id"]),
            "shift_cash": new_shift_cash,
            "limited_view": not self._topup_full_view(uid, body.card_uid, body.otp_challenge_id),
        }
        if not result["limited_view"]:
            result.update(
                debt_repaid=debt_repaid, balance=self._wallet_balance(wallet["id"]), debt_balance=debt
            )
        return self._remember(scope, idem, "TOPUP", payload, result)

    # ---------- Cards ----------
    def issue_quote(self, scope: DataScope, body: CounterIssueQuoteRequest) -> dict[str, Any]:
        """Số phải thu khi làm thẻ (W1, W2, W3): app không tự cộng. Chỉ đọc."""
        self._require_open_counter_shift(scope)
        min_topup = self._get_policy_int("MIN_TOPUP", 10_000)
        if 0 < body.initial_topup < min_topup:
            raise ProblemException(
                status=422,
                code="MINIMUM_AMOUNT",
                title="Số tiền quá thấp",
                detail=f"Số tiền nạp tối thiểu là {min_topup:,}đ.",
            )
        deposit = self._get_policy_int("CARD_DEPOSIT", 20_000)
        return {
            "deposit_amount": deposit,
            "initial_topup": body.initial_topup,
            "total_due": deposit + body.initial_topup,
            "min_topup": min_topup,
            "topup_options": sorted({max(min_topup, 20_000), max(min_topup, 50_000)}),
        }

    def issue_card(
        self, scope: DataScope, body: CounterIssueCardRequest, idempotency_key: str | None
    ) -> dict[str, Any]:
        idem = self._require_idempotency_key(idempotency_key)
        payload = body.model_dump()
        # Hỏi lại kết quả thì không cần ca còn mở (ca có thể vừa bị đóng cưỡng bức)
        if replayed := self._replay(scope, idem, "ISSUE", payload):
            return replayed
        shift = self._require_open_counter_shift(scope, for_update=True)
        if replayed := self._replay(scope, idem, "ISSUE", payload):
            return replayed

        phone = _normalize_phone(body.phone)
        self._verify_otp_challenge(body.otp_challenge_id, phone=phone, purposes=("CARD_ISSUE",))

        dup = self.db.execute(
            text("SELECT id FROM physical_cards WHERE uid = :u"),
            {"u": body.card_uid.strip()},
        ).scalar_one_or_none()
        if dup:
            raise ProblemException(
                status=409,
                code="CARD_UID_EXISTS",
                title="Thẻ đã được đăng ký",
                detail="Mã thẻ NFC này đã gắn với một tài khoản khác.",
            )

        user = (
            self.db.execute(text("SELECT id FROM users WHERE phone = :p"), {"p": phone})
            .mappings()
            .first()
        )
        if user:
            uid = user["id"]
            self._forbid_self(scope, uid)
        else:
            uid = uuid.uuid4()
            self.db.execute(
                text("INSERT INTO users (id, phone, status) VALUES (:id, :p, 'ACTIVE')"),
                {"id": uid, "p": phone},
            )
            self.db.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, 'PASSENGER', NULL) ON CONFLICT DO NOTHING"),
                {"uid": uid},
            )

        managed_by_id: uuid.UUID | None = None
        if body.managed_by_phone:
            mp = _normalize_phone(body.managed_by_phone)
            managed_by_id = self.db.execute(text("SELECT id FROM users WHERE phone = :p"), {"p": mp}).scalar_one_or_none()
            if not managed_by_id:
                raise ProblemException(
                    status=404,
                    code="MANAGER_NOT_FOUND",
                    title="Không thấy người quản lý hộ",
                    detail="Số điện thoại người quản lý hộ chưa có tài khoản. Nhờ người đó đăng nhập App Hành khách trước.",
                )
            self._forbid_self(scope, uid, managed_by_id)

        self._consume_otp(body.otp_challenge_id, "CARD_ISSUE")

        # Tiền cọc luôn lấy từ cấu hình CARD_DEPOSIT, không nhận từ client
        deposit = self._get_policy_int("CARD_DEPOSIT", 20_000)
        wallet = self._ensure_wallet(uid, for_update=True)
        card_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO physical_cards (
                    id, uid, owner_user_id, managed_by_user_id, card_type,
                    deposit_amount, status, issued_at
                ) VALUES (
                    :id, :cuid, :uid, :mid, :ctype, :dep, 'ACTIVE', now()
                )
                """
            ),
            {
                "id": card_id,
                "cuid": body.card_uid.strip(),
                "uid": uid,
                "mid": managed_by_id,
                "ctype": body.card_type,
                "dep": deposit,
            },
        )
        # Ghi sổ cọc thẻ (thu tiền mặt tại quầy)
        self.db.execute(
            text(
                """
                INSERT INTO wallet_transactions (id, wallet_id, type, amount, shift_id, idempotency_key)
                VALUES (:id, :wid, 'CARD_DEPOSIT', :amt, :sid, :k)
                """
            ),
            {
                "id": uuid.uuid4(),
                "wid": wallet["id"],
                "amt": deposit,
                "sid": shift["id"],
                "k": f"counter:issue-dep:{idem}",
            },
        )
        cash_in = deposit
        if body.initial_topup > 0:
            self._apply_cash_topup_in_tx(
                wallet=wallet,
                user_id=uid,
                shift_id=shift["id"],
                amount=int(body.initial_topup),
                idem_prefix=f"counter:issue-topup:{idem}",
            )
            cash_in += int(body.initial_topup)

        new_shift_cash = int(shift["cash_collected"] or 0) + cash_in
        self.db.execute(
            text("UPDATE shifts SET cash_collected = :c WHERE id = :id"),
            {"id": shift["id"], "c": new_shift_cash},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_CARD_ISSUE",
            entity="physical_cards",
            entity_id=card_id,
            after={"card_uid": body.card_uid.strip(), "deposit_amount": deposit, "initial_topup": body.initial_topup},
        )
        result = {
            "idempotent": False,
            "card_id": str(card_id),
            "card_uid": body.card_uid.strip(),
            "user_id": str(uid),
            "deposit_amount": deposit,
            "initial_topup": int(body.initial_topup),
            "total_collected": cash_in,
            "balance": self._wallet_balance(wallet["id"]),
            "shift_id": str(shift["id"]),
            "shift_cash": new_shift_cash,
            "guide_slip": body.print_guide,
        }
        return self._remember(scope, idem, "ISSUE", payload, result)

    def report_lost(self, scope: DataScope, card_id: uuid.UUID, body: CounterReportLostRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        card = (
            self.db.execute(
                text(
                    """
                    SELECT c.id, c.owner_user_id, c.managed_by_user_id, c.status, u.phone, u.cccd_hash
                    FROM physical_cards c JOIN users u ON u.id = c.owner_user_id
                    WHERE c.id = :id FOR UPDATE OF c
                    """
                ),
                {"id": card_id},
            )
            .mappings()
            .first()
        )
        if not card:
            raise not_found("Thẻ NFC")
        self._forbid_self(scope, card["owner_user_id"], card["managed_by_user_id"])
        if (body.otp_challenge_id is None) == (body.cccd_number is None):
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Xác thực không hợp lệ",
                detail="Cần đúng một trong hai: mã OTP hoặc số CCCD trên thẻ gốc.",
            )
        replayed = False
        if body.cccd_number is not None:
            if not re.fullmatch(r"[0-9]{12}", body.cccd_number):
                raise ProblemException(
                    status=422, code="VALIDATION_ERROR", title="Số CCCD không hợp lệ", detail="Số CCCD phải gồm đúng 12 chữ số."
                )
            if not card["cccd_hash"] or not hmac.compare_digest(str(card["cccd_hash"]), _hash_cccd(body.cccd_number)):
                raise ProblemException(
                    status=422,
                    code="CCCD_NOT_MATCHED",
                    title="CCCD không khớp",
                    detail="Số CCCD không khớp với chủ thẻ, hoặc tài khoản chưa gắn CCCD. Hãy xác nhận bằng OTP.",
                )
            # Gửi lại sau khi mất phản hồi: thẻ đã khóa vì báo mất thì trả lại kết quả
            replayed = card["status"] == "LOCKED" and bool(
                self.db.execute(
                    text(
                        "SELECT 1 FROM blacklist WHERE target_type = 'CARD' AND target_id = :id"
                        " AND reason = 'LOST' AND removed_at IS NULL LIMIT 1"
                    ),
                    {"id": card_id},
                ).first()
            )
        else:
            self._verify_otp_challenge(body.otp_challenge_id, phone=card["phone"], purposes=("REPORT_LOST",))
            # Gửi lại sau khi mất phản hồi: cùng mã OTP đã khóa đúng thẻ này thì trả lại kết quả
            locked_by = self.db.execute(
                text("SELECT consumed_ops -> 'REPORT_LOST' ->> 'card_id' FROM otp_challenges WHERE id = :cid"),
                {"cid": body.otp_challenge_id},
            ).scalar_one_or_none()
            replayed = locked_by == str(card_id) and card["status"] == "LOCKED"
        if replayed:
            locked_at = self.db.execute(
                text("SELECT locked_at FROM physical_cards WHERE id = :id"), {"id": card_id}
            ).scalar_one()
            return {"card_id": str(card_id), "status": "LOCKED", "locked_at": locked_at.astimezone(timezone.utc).isoformat()}
        if card["status"] != "ACTIVE":
            raise ProblemException(status=409, code="CARD_NOT_ACTIVE", title="Thẻ không hoạt động", detail="Chỉ báo mất được thẻ đang ACTIVE.")
        if body.otp_challenge_id:
            self._consume_otp(body.otp_challenge_id, "REPORT_LOST", card_id=str(card_id))
        now_utc = datetime.now(timezone.utc)
        self.db.execute(
            text("UPDATE physical_cards SET status = 'LOCKED', locked_at = :now WHERE id = :id"),
            {"id": card_id, "now": now_utc},
        )
        self.db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, reason, version)
                VALUES (:id, 'CARD', :tid, 'LOST', :ver)
                """
            ),
            {"id": uuid.uuid4(), "tid": card_id, "ver": self._next_blacklist_version()},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_CARD_REPORT_LOST",
            entity="physical_cards",
            entity_id=card_id,
            after={
                "status": "LOCKED",
                "locked_at": now_utc.isoformat(),
                "method": "OTP" if body.otp_challenge_id else "CCCD",
            },
            reason=(body.reason or "").strip() or "Khách báo mất tại quầy",
        )
        return {"card_id": str(card_id), "status": "LOCKED", "locked_at": now_utc.isoformat()}

    def reissue_card(
        self, scope: DataScope, old_card_id: uuid.UUID, body: CounterReissueCardRequest, idempotency_key: str | None
    ) -> dict[str, Any]:
        idem = self._require_idempotency_key(idempotency_key)
        payload = {**body.model_dump(), "old_card_id": old_card_id}
        # Hỏi lại kết quả thì không cần ca còn mở (ca có thể vừa bị đóng cưỡng bức)
        if replayed := self._replay(scope, idem, "REISSUE", payload):
            return replayed
        shift = self._require_open_counter_shift(scope, for_update=True)
        if replayed := self._replay(scope, idem, "REISSUE", payload):
            return replayed

        old = (
            self.db.execute(
                text(
                    """
                    SELECT c.id, c.owner_user_id, c.managed_by_user_id, c.card_type, c.status, u.phone
                    FROM physical_cards c JOIN users u ON u.id = c.owner_user_id
                    WHERE c.id = :id FOR UPDATE OF c
                    """
                ),
                {"id": old_card_id},
            )
            .mappings()
            .first()
        )
        if not old:
            raise not_found("Thẻ cũ")
        self._forbid_self(scope, old["owner_user_id"], old["managed_by_user_id"])
        self._verify_otp_challenge(body.otp_challenge_id, phone=old["phone"], purposes=("REPORT_LOST",))
        if old["status"] != "LOCKED":
            raise ProblemException(
                status=409,
                code="CARD_NOT_LOCKED",
                title="Thẻ cũ chưa báo mất",
                detail="Chỉ làm lại thẻ mới khi thẻ cũ đang ở trạng thái LOCKED (đã báo mất).",
            )
        already = self.db.execute(
            text(
                """
                SELECT 1 FROM audit_logs
                WHERE action = 'COUNTER_CARD_REISSUE' AND (before->>'old_card_id') = :oid
                LIMIT 1
                """
            ),
            {"oid": str(old_card_id)},
        ).scalar_one_or_none()
        if already:
            raise ProblemException(
                status=409,
                code="CARD_ALREADY_REISSUED",
                title="Đã làm lại thẻ rồi",
                detail="Mỗi thẻ báo mất chỉ được làm lại một lần.",
            )
        dup = self.db.execute(text("SELECT id FROM physical_cards WHERE uid = :u"), {"u": body.new_card_uid.strip()}).scalar_one_or_none()
        if dup:
            raise ProblemException(status=409, code="CARD_UID_EXISTS", title="Thẻ mới đã tồn tại", detail="Mã thẻ mới đã gắn tài khoản khác.")

        self._consume_otp(body.otp_challenge_id, "REISSUE")

        # Tiền cọc luôn lấy từ cấu hình CARD_DEPOSIT, không nhận từ client
        deposit = self._get_policy_int("CARD_DEPOSIT", 20_000)
        wallet = self._ensure_wallet(old["owner_user_id"], for_update=True)
        new_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO physical_cards (id, uid, owner_user_id, managed_by_user_id, card_type, deposit_amount, status, issued_at)
                VALUES (:id, :cuid, :uid, :mid, :ctype, :dep, 'ACTIVE', now())
                """
            ),
            {
                "id": new_id,
                "cuid": body.new_card_uid.strip(),
                "uid": old["owner_user_id"],
                "mid": old["managed_by_user_id"],
                "ctype": old["card_type"],
                "dep": deposit,
            },
        )
        self.db.execute(
            text(
                """
                INSERT INTO wallet_transactions (id, wallet_id, type, amount, shift_id, idempotency_key)
                VALUES (:id, :wid, 'CARD_DEPOSIT', :amt, :sid, :k)
                """
            ),
            {"id": uuid.uuid4(), "wid": wallet["id"], "amt": deposit, "sid": shift["id"], "k": f"counter:reissue:{idem}"},
        )
        new_shift_cash = int(shift["cash_collected"] or 0) + deposit
        self.db.execute(text("UPDATE shifts SET cash_collected = :c WHERE id = :id"), {"id": shift["id"], "c": new_shift_cash})
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_CARD_REISSUE",
            entity="physical_cards",
            entity_id=new_id,
            before={"old_card_id": str(old_card_id), "old_status": "LOCKED"},
            after={"new_card_id": str(new_id), "new_card_uid": body.new_card_uid.strip(), "deposit_amount": deposit},
        )
        result = {
            "idempotent": False,
            "old_card_id": str(old_card_id),
            "new_card_id": str(new_id),
            "new_card_uid": body.new_card_uid.strip(),
            "deposit_amount": deposit,
            "balance": self._wallet_balance(wallet["id"]),
            "shift_id": str(shift["id"]),
            "shift_cash": new_shift_cash,
            "guide_slip": body.print_guide,
        }
        return self._remember(scope, idem, "REISSUE", payload, result)

    def replace_faulty_card(
        self, scope: DataScope, old_card_id: uuid.UUID, body: CounterReplaceCardRequest, idempotency_key: str | None
    ) -> dict[str, Any]:
        """Đổi thẻ lỗi không do khách: KHÔNG ghi bút toán tiền, chuyển cọc, blacklist REPLACED, ghi audit log."""
        idem = self._require_idempotency_key(idempotency_key)
        payload = {**body.model_dump(), "old_card_id": old_card_id}
        # Hỏi lại kết quả thì không cần ca còn mở (ca có thể vừa bị đóng cưỡng bức)
        if replayed := self._replay(scope, idem, "REPLACE", payload):
            return replayed
        self._require_open_counter_shift(scope, for_update=True)
        if replayed := self._replay(scope, idem, "REPLACE", payload):
            return replayed
        reason = body.reason.strip()
        if not reason:
            raise ProblemException(status=400, code="REASON_REQUIRED", title="Thiếu ghi chú", detail="Bắt buộc ghi rõ lý do lỗi thẻ.")
        old = (
            self.db.execute(
                text(
                    """
                    SELECT c.id, c.owner_user_id, c.managed_by_user_id, c.card_type,
                           c.deposit_amount, c.status, u.phone
                    FROM physical_cards c JOIN users u ON u.id = c.owner_user_id
                    WHERE c.id = :id FOR UPDATE OF c
                    """
                ),
                {"id": old_card_id},
            )
            .mappings()
            .first()
        )
        if not old:
            raise not_found("Thẻ cũ")
        self._forbid_self(scope, old["owner_user_id"], old["managed_by_user_id"])
        self._verify_otp_challenge(body.otp_challenge_id, phone=old["phone"], purposes=("REPLACE_CARD",))
        if old["status"] != "ACTIVE":
            raise ProblemException(status=409, code="CARD_NOT_ACTIVE", title="Thẻ không hoạt động", detail="Thẻ cũ không ở trạng thái ACTIVE.")
        dup = self.db.execute(text("SELECT id FROM physical_cards WHERE uid = :u"), {"u": body.new_card_uid.strip()}).scalar_one_or_none()
        if dup:
            raise ProblemException(status=409, code="CARD_UID_EXISTS", title="Thẻ mới đã tồn tại", detail="Mã thẻ mới đã gắn tài khoản khác.")

        new_id = uuid.uuid4()
        self.db.execute(text("UPDATE physical_cards SET status = 'RETURNED' WHERE id = :id"), {"id": old_card_id})
        self.db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, reason, version)
                VALUES (:id, 'CARD', :tid, 'REPLACED', :ver)
                """
            ),
            {"id": uuid.uuid4(), "tid": old_card_id, "ver": self._next_blacklist_version()},
        )
        self.db.execute(
            text(
                """
                INSERT INTO physical_cards (id, uid, owner_user_id, managed_by_user_id, card_type, deposit_amount, status, issued_at)
                VALUES (:id, :cuid, :uid, :mid, :ctype, :dep, 'ACTIVE', now())
                """
            ),
            {
                "id": new_id,
                "cuid": body.new_card_uid.strip(),
                "uid": old["owner_user_id"],
                "mid": old["managed_by_user_id"],
                "ctype": old["card_type"],
                "dep": int(old["deposit_amount"]),
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_CARD_REPLACE_FAULTY",
            entity="physical_cards",
            entity_id=new_id,
            before={"old_card_id": str(old_card_id), "status": "ACTIVE"},
            after={"old_card_status": "RETURNED", "new_card_id": str(new_id), "new_card_uid": body.new_card_uid.strip(), "deposit_carried": int(old["deposit_amount"])},
            reason=reason,
        )
        result = {
            "old_card_id": str(old_card_id),
            "new_card_id": str(new_id),
            "new_card_uid": body.new_card_uid.strip(),
            "deposit_amount": int(old["deposit_amount"]),
            "ledger_entries": 0,
            "guide_slip": body.print_guide,
        }
        self._consume_otp(body.otp_challenge_id, "REPLACE_CARD")
        return self._remember(scope, idem, "REPLACE", payload, result)

    def _compute_card_return_quote(
        self,
        *,
        card: Any,
        wallet: Any,
        shift_cash: int,
        card_damaged: bool,
    ) -> dict[str, Any]:
        balance = self._wallet_balance(wallet["id"])
        debt = int(wallet["debt_balance"])
        deposit = 0 if card_damaged else int(card["deposit_amount"])
        limit = self._get_policy_int("CARD_CASH_REFUND_LIMIT", 200_000)
        insufficient_shift_cash = deposit > 0 and shift_cash < deposit
        refundable_total = max(0, deposit + balance - debt)
        payout = 0 if insufficient_shift_cash else min(refundable_total, limit, shift_cash)
        deposit_paid = min(deposit, payout)
        balance_paid = max(0, payout - deposit_paid)
        kept_in_wallet = max(0, balance - debt - balance_paid)
        return {
            "deposit_amount": int(card["deposit_amount"]),
            "deposit_eligible": deposit,
            "balance": balance,
            "debt_balance": debt,
            "card_damaged": bool(card_damaged),
            "shift_cash": shift_cash,
            "refund_limit": limit,
            "insufficient_shift_cash": insufficient_shift_cash,
            "refundable_total": refundable_total,
            "deposit_refunded": deposit_paid,
            "balance_refunded": balance_paid,
            "total_paid_out": payout,
            "kept_in_wallet": kept_in_wallet,
        }

    def preview_return_card(
        self, scope: DataScope, card_id: uuid.UUID, *, card_damaged: bool = False
    ) -> dict[str, Any]:
        """Xem trước số chi và số giữ lại trong ví khi trả thẻ; KHÔNG ghi gì xuống DB."""
        shift = self._require_open_counter_shift(scope, for_update=False)
        card = (
            self.db.execute(
                text(
                    """
                    SELECT id, uid, owner_user_id, managed_by_user_id, deposit_amount, status
                    FROM physical_cards WHERE id = :id
                    """
                ),
                {"id": card_id},
            )
            .mappings()
            .first()
        )
        if not card:
            raise not_found("Thẻ NFC")
        self._forbid_self(scope, card["owner_user_id"], card["managed_by_user_id"])
        if card["managed_by_user_id"] is not None:
            raise ProblemException(
                status=403,
                code="MANAGED_CARD_RETURN_FORBIDDEN",
                title="Không trả được thẻ quản lý hộ",
                detail="Người quản lý hộ không được trả thẻ lấy tiền; chỉ chủ thẻ trực tiếp trả.",
            )
        if card["status"] != "ACTIVE":
            raise ProblemException(
                status=409,
                code="CARD_NOT_ACTIVE",
                title="Thẻ không hoạt động",
                detail="Chỉ trả được thẻ đang ACTIVE.",
            )
        wallet = self._ensure_wallet(card["owner_user_id"], for_update=False)
        quote = self._compute_card_return_quote(
            card=card,
            wallet=wallet,
            shift_cash=int(shift["cash_collected"] or 0),
            card_damaged=card_damaged,
        )
        return {"card_id": str(card_id), "card_uid": card["uid"], **quote}

    def return_card(
        self, scope: DataScope, card_id: uuid.UUID, body: CounterReturnCardRequest, idempotency_key: str | None
    ) -> dict[str, Any]:
        """Trả thẻ: khóa dòng ca FOR UPDATE, không bao giờ để cash_collected âm."""
        idem = self._require_idempotency_key(idempotency_key)
        payload = {**body.model_dump(), "card_id": card_id}
        # Hỏi lại kết quả thì không cần ca còn mở (ca có thể vừa bị đóng cưỡng bức)
        if replayed := self._replay(scope, idem, "RETURN", payload):
            return replayed
        shift = self._require_open_counter_shift(scope, for_update=True)
        if replayed := self._replay(scope, idem, "RETURN", payload):
            return replayed

        if not body.customer_consent:
            raise ProblemException(
                status=400,
                code="CONSENT_REQUIRED",
                title="Cần khách đồng ý",
                detail="Khách hàng phải đồng ý phương án hoàn tiền trước khi trả thẻ.",
            )

        card = (
            self.db.execute(
                text(
                    """
                    SELECT id, owner_user_id, managed_by_user_id, deposit_amount, status
                    FROM physical_cards WHERE id = :id FOR UPDATE
                    """
                ),
                {"id": card_id},
            )
            .mappings()
            .first()
        )
        if not card:
            raise not_found("Thẻ NFC")
        self._forbid_self(scope, card["owner_user_id"], card["managed_by_user_id"])
        if card["managed_by_user_id"] is not None:
            raise ProblemException(
                status=403,
                code="MANAGED_CARD_RETURN_FORBIDDEN",
                title="Không trả được thẻ quản lý hộ",
                detail="Người quản lý hộ không được trả thẻ lấy tiền; chỉ chủ thẻ trực tiếp trả.",
            )
        if card["status"] != "ACTIVE":
            raise ProblemException(status=409, code="CARD_NOT_ACTIVE", title="Thẻ không hoạt động", detail="Chỉ trả được thẻ đang ACTIVE.")

        wallet = self._ensure_wallet(card["owner_user_id"], for_update=True)
        shift_cash = int(shift["cash_collected"] or 0)
        quote = self._compute_card_return_quote(
            card=card,
            wallet=wallet,
            shift_cash=shift_cash,
            card_damaged=body.card_damaged,
        )

        # Nếu quỹ không đủ trả cả tiền cọc → chưa nhận thẻ
        if quote["insufficient_shift_cash"]:
            raise ProblemException(
                status=409,
                code="INSUFFICIENT_SHIFT_CASH",
                title="Quỹ ca không đủ tiền cọc",
                detail="Quỹ ca hiện tại không đủ hoàn tiền cọc thẻ; chưa nhận lại thẻ.",
            )

        if (
            (body.expected_total_paid_out is not None and body.expected_total_paid_out != quote["total_paid_out"])
            or (body.expected_kept_in_wallet is not None and body.expected_kept_in_wallet != quote["kept_in_wallet"])
        ):
            raise ProblemException(
                status=409,
                code="RETURN_PREVIEW_CHANGED",
                title="Số tiền hoàn đã thay đổi",
                detail="Số tiền chi hoặc giữ lại trong ví đã thay đổi. Vui lòng xem lại và xác nhận cùng khách hàng.",
                extensions=quote,
            )

        deposit_paid = int(quote["deposit_refunded"])
        balance_paid = int(quote["balance_refunded"])
        payout = int(quote["total_paid_out"])
        kept_in_wallet = int(quote["kept_in_wallet"])
        limit = int(quote["refund_limit"])

        if deposit_paid > 0:
            self.db.execute(
                text(
                    """
                    INSERT INTO wallet_transactions (id, wallet_id, type, amount, shift_id, idempotency_key)
                    VALUES (:id, :wid, 'DEPOSIT_REFUND', :amt, :sid, :k)
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "wid": wallet["id"],
                    "amt": -deposit_paid,
                    "sid": shift["id"],
                    "k": f"counter:ret-dep:{idem}",
                },
            )
        if balance_paid > 0:
            self.db.execute(
                text(
                    """
                    INSERT INTO wallet_transactions (id, wallet_id, type, amount, shift_id, idempotency_key)
                    VALUES (:id, :wid, 'CARD_RETURN_REFUND', :amt, :sid, :k)
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "wid": wallet["id"],
                    "amt": -balance_paid,
                    "sid": shift["id"],
                    "k": f"counter:ret-bal:{idem}",
                },
            )
        new_shift_cash = shift_cash - payout
        assert new_shift_cash >= 0
        self.db.execute(text("UPDATE shifts SET cash_collected = :c WHERE id = :id"), {"id": shift["id"], "c": new_shift_cash})
        self.db.execute(text("UPDATE physical_cards SET status = 'RETURNED' WHERE id = :id"), {"id": card_id})
        self.db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, reason, version)
                VALUES (:id, 'CARD', :tid, 'RETURNED', :ver)
                """
            ),
            {"id": uuid.uuid4(), "tid": card_id, "ver": self._next_blacklist_version()},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_CARD_RETURN",
            entity="physical_cards",
            entity_id=card_id,
            after={
                "deposit_paid": deposit_paid,
                "balance_paid": balance_paid,
                "total_paid_out": payout,
                "kept_in_wallet": kept_in_wallet,
                "refund_limit": limit,
            },
            reason=(body.reason or "").strip() or None,
        )
        result = {
            "idempotent": False,
            "card_id": str(card_id),
            "status": "RETURNED",
            "deposit_refunded": deposit_paid,
            "balance_refunded": balance_paid,
            "total_paid_out": payout,
            "kept_in_wallet": kept_in_wallet,
            "refund_limit": limit,
            "shift_id": str(shift["id"]),
            "shift_cash": new_shift_cash,
        }
        return self._remember(scope, idem, "RETURN", payload, result)

    # ---------- Concessions, Elderly CCCD, Complaints (dùng lại logic BE13 & BE08) ----------
    def submit_concession(self, scope: DataScope, body: CounterConcessionRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        self._forbid_self(scope, body.user_id)
        exists = self.db.execute(text("SELECT id FROM users WHERE id = :uid"), {"uid": body.user_id}).scalar_one_or_none()
        if not exists:
            raise not_found("Khách hàng")
        pax_scope = DataScope(
            user_id=body.user_id,
            session_id=scope.session_id,
            client="passenger",
            company_id=None,
            roles=(),
            device_id=None,
            global_access=False,
        )
        res = Be13Service(self.db).submit_application(
            pax_scope,
            school=body.school,
            school_year=body.school_year,
            document_base64=body.document_base64,
            cccd_document_base64=body.cccd_document_base64,
        )
        self.db.execute(
            text("UPDATE card_applications SET received_by = :by WHERE id = :id"),
            {"by": scope.user_id, "id": uuid.UUID(res["id"])},
        )
        res["received_by"] = str(scope.user_id)
        return res

    def verify_elderly_cccd(self, scope: DataScope, body: CounterElderlyVerifyRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        self._forbid_self(scope, body.user_id)
        dob = _parse_cccd_dob(body.cccd_qr_raw)
        if not dob:
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="QR CCCD không hợp lệ", detail="Không đọc được ngày sinh từ mã QR CCCD.")
        today = self._today_vn()
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        min_age = self._get_policy_int("ELDERLY_MIN_AGE", 60)
        if age < min_age:
            raise ProblemException(status=422, code="AGE_NOT_ELIGIBLE", title="Chưa đủ tuổi ưu đãi", detail=f"Cần từ {min_age} tuổi trở lên.")
        cccd_number = body.cccd_qr_raw.split("|")[0].strip()
        cccd_hash = _hash_cccd(cccd_number)
        dup = self.db.execute(
            text("SELECT id FROM users WHERE cccd_hash = :h AND id <> :uid"),
            {"h": cccd_hash, "uid": body.user_id},
        ).scalar_one_or_none()
        if dup:
            raise ProblemException(
                status=409,
                code="CCCD_ALREADY_USED",
                title="CCCD đã được dùng",
                detail="Số CCCD này đã được gắn cho một tài khoản khác.",
            )
        result = {
            "user_id": str(body.user_id),
            "concession_type": "ELDERLY",
            "age": age,
            "birth_year": dob.year,
            "preview": body.preview,
        }
        if body.preview:  # X2: cho thu ngân xem tuổi trước khi gắn, không ghi gì
            return result
        self.db.execute(
            text(
                """
                UPDATE users
                SET concession = 'ELDERLY', cccd_hash = :h, birth_year = :by, ekyc_verified = TRUE,
                    ekyc_status = 'APPROVED', ekyc_revoked_reason = NULL
                WHERE id = :uid
                """
            ),
            {"uid": body.user_id, "h": cccd_hash, "by": dob.year},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_ELDERLY_VERIFY",
            entity="users",
            entity_id=body.user_id,
            after={"concession_type": "ELDERLY", "age": age},
        )
        return result

    def create_complaint(self, scope: DataScope, body: CounterComplaintRequest) -> dict[str, Any]:
        self._require_open_counter_shift(scope)
        self._forbid_self(scope, body.user_id)
        exists = self.db.execute(text("SELECT id FROM users WHERE id = :uid"), {"uid": body.user_id}).scalar_one_or_none()
        if not exists:
            raise not_found("Khách hàng")
        scan_ids = list(dict.fromkeys(body.scan_log_ids))
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, user_id, scanned_at FROM scan_logs
                    WHERE id = ANY(:ids) AND tap = 'ON'
                    """
                ),
                {"ids": scan_ids},
            )
            .mappings()
            .all()
        )
        if len(rows) != len(scan_ids) or any(r["user_id"] != body.user_id for r in rows):
            raise ProblemException(
                status=404,
                code="SCAN_NOT_FOUND",
                title="Không tìm thấy lượt đi",
                detail="Một hoặc nhiều lượt đi không tồn tại hoặc không thuộc khách hàng này.",
            )
        now_utc = datetime.now(timezone.utc)
        cutoff = now_utc - timedelta(days=30)
        if any(r["scanned_at"] < cutoff for r in rows):
            raise ProblemException(
                status=422,
                code="COMPLAINT_WINDOW_EXPIRED",
                title="Quá hạn khiếu nại",
                detail="Chỉ được khiếu nại lượt đi trong vòng 30 ngày.",
            )
        dup_open = self.db.execute(
            text(
                """
                SELECT 1 FROM complaint_scans
                WHERE scan_log_id = ANY(:ids) AND is_open = TRUE
                LIMIT 1
                """
            ),
            {"ids": scan_ids},
        ).scalar_one_or_none()
        if dup_open:
            raise ProblemException(
                status=409,
                code="COMPLAINT_ALREADY_OPEN",
                title="Đang có khiếu nại mở",
                detail="Một hoặc nhiều lượt đi đã có khiếu nại đang chờ xử lý.",
            )
        cid = uuid.uuid4()
        due_at = now_utc + timedelta(days=3)
        self.db.execute(
            text(
                """
                INSERT INTO complaints (id, user_id, channel, reason, description, status, due_at)
                VALUES (:id, :uid, 'COUNTER', :reason, :desc, 'OPEN', :due)
                """
            ),
            {
                "id": cid,
                "uid": body.user_id,
                "reason": body.reason,
                "desc": (body.description or "").strip() or None,
                "due": due_at,
            },
        )
        for sid in scan_ids:
            self.db.execute(
                text(
                    """
                    INSERT INTO complaint_scans (complaint_id, scan_log_id)
                    VALUES (:cid, :sid)
                    """
                ),
                {"cid": cid, "sid": sid},
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COUNTER_COMPLAINT_CREATE",
            entity="complaints",
            entity_id=cid,
            after={"user_id": str(body.user_id), "reason": body.reason, "scan_count": len(scan_ids)},
        )
        return {"id": str(cid), "status": "OPEN", "channel": "COUNTER", "reason": body.reason, "scan_count": len(scan_ids)}

    # ---------- Admin report: counter collections ----------
    def counter_collections_report(
        self, scope: DataScope, from_date: date, to_date: date, company_id: uuid.UUID | None = None
    ) -> dict[str, Any]:
        effective_cid = company_id if scope.global_access else scope.company_id
        params: dict[str, Any] = {"fd": from_date, "td": to_date}
        where = "s.role = 'CASHIER' AND (s.opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN :fd AND :td"
        if effective_cid is not None:
            where += " AND s.company_id = :cid"
            params["cid"] = effective_cid
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT s.company_id, c.name AS company_name,
                           COALESCE(SUM(CASE WHEN wt.type = 'CASH_TOPUP' THEN wt.amount ELSE 0 END), 0) AS cash_topup,
                           COALESCE(SUM(CASE WHEN wt.type = 'CARD_DEPOSIT' THEN wt.amount ELSE 0 END), 0) AS card_deposit,
                           COALESCE(SUM(CASE WHEN wt.type IN ('DEPOSIT_REFUND', 'CARD_RETURN_REFUND') THEN -wt.amount ELSE 0 END), 0) AS card_refund
                    FROM shifts s
                    JOIN transport_companies c ON c.id = s.company_id
                    LEFT JOIN wallet_transactions wt ON wt.shift_id = s.id
                    WHERE {where}
                    GROUP BY s.company_id, c.name
                    ORDER BY c.name ASC
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        items = [
            {
                "company_id": str(r["company_id"]),
                "company_name": r["company_name"],
                "cash_topup": int(r["cash_topup"]),
                "card_deposit": int(r["card_deposit"]),
                "card_refund": int(r["card_refund"]),
                "net_collected": int(r["cash_topup"]) + int(r["card_deposit"]) - int(r["card_refund"]),
            }
            for r in rows
        ]
        return {"from_date": from_date.isoformat(), "to_date": to_date.isoformat(), "items": items}
