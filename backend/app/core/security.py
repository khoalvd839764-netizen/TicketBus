from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, FastAPI, Request
from fastapi.routing import APIRoute
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.errors import ProblemException

_hasher = PasswordHasher()

# Vai trò dùng được ở từng loại client (docs/04-functions/auth-ekyc.md)
CLIENT_ALLOWED_ROLES: dict[str, set[str]] = {
    "passenger": {"PASSENGER"},
    "pos": {"CREW"},
    "counter": {"CASHIER"},
    "staff": {"CREW", "CASHIER"},
    "admin": {"IT", "MANAGER", "ADMIN"},
}


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    if not password_hash:
        return False
    try:
        return _hasher.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def hash_secret(value: str) -> bytes:
    """Băm OTP và refresh token bằng SHA-256 kèm khóa server."""
    settings = get_settings()
    return hmac.new(settings.jwt_secret_key.encode("utf-8"), value.encode("utf-8"), hashlib.sha256).digest()


def generate_otp_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(36)


def generate_trusted_browser_token() -> str:
    """Token ngẫu nhiên 256 bit cho cookie nhớ trình duyệt Web Admin."""
    return secrets.token_urlsafe(32)


def mask_phone(phone: str | None) -> str:
    if not phone:
        return ""
    # Chỉ hiện 3 số cuối (docs/03-rbac/duoc-lam-khong-duoc-lam.md)
    return "*" * max(len(phone) - 3, 3) + phone[-3:]


def create_access_token(*, session_id: uuid.UUID, user_id: uuid.UUID, client: str) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "sid": str(session_id),
        "client": client,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=settings.access_token_ttl_seconds)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    except jwt.PyJWTError as exc:
        raise ProblemException(
            status=401,
            code="INVALID_TOKEN",
            title="Phiên không hợp lệ",
            detail="Token không hợp lệ hoặc đã hết hạn.",
        ) from exc


# Quản lý Trung tâm tách thành hai phạm vi, không có vai trò cha (docs/03-rbac/README.md)
CENTER_SCOPES = ("CENTER_OPS", "CENTER_CARE")


@dataclass(frozen=True)
class RoleGrant:
    role: str
    scope: str | None = None

    @property
    def key(self) -> str:
        return f"{self.role}:{self.scope}" if self.scope else self.role


def create_exit_reader_token(*, device_id: uuid.UUID, company_id: uuid.UUID) -> tuple[str, int]:
    """Token chỉ của máy đầu đọc cửa ra (EXIT_READER). Không gọi được API ca/bán vé/quầy/admin."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    ttl = 12 * 3600
    payload = {
        "sub": str(uuid.UUID(int=0)),
        "sid": str(uuid.UUID(int=0)),
        "did": str(device_id),
        "cid": str(company_id),
        "client": "exit_reader",
        "scope": "EXIT_READER",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm), ttl


def create_revoked_sync_token(*, device_id: uuid.UUID) -> tuple[str, int]:
    """Token ngắn hạn CHỈ cho máy bị thu hồi gửi nốt hàng đợi /pos/events/sync."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    ttl = settings.revoked_sync_token_ttl_seconds
    payload = {
        "sub": str(uuid.UUID(int=0)),
        "sid": str(uuid.UUID(int=0)),
        "did": str(device_id),
        "client": "pos_revoked_sync",
        "scope": "SYNC_ONLY",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm), ttl


@dataclass(frozen=True)
class DataScope:
    """Phạm vi dữ liệu bắt buộc truyền vào repository và reporting."""

    user_id: uuid.UUID
    session_id: uuid.UUID
    client: str
    company_id: uuid.UUID | None
    roles: tuple[RoleGrant, ...]
    device_id: uuid.UUID | None = None
    global_access: bool = False
    sync_only: bool = False

    def has_role(self, role: str, scope: str | None = None) -> bool:
        for r in self.roles:
            if r.role == role and (scope is None or r.scope == scope):
                return True
        return False

    @property
    def is_center(self) -> bool:
        """Có ít nhất một phạm vi Trung tâm. Chỉ dùng cho việc chung của hai phạm vi."""
        return any(r.role == "MANAGER" and r.scope in CENTER_SCOPES for r in self.roles)

    @property
    def role_keys(self) -> set[str]:
        return {r.key for r in self.roles}


def public_endpoint(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Đánh dấu endpoint công khai để qua kiểm tra khởi động mặc định từ chối."""
    setattr(fn, "_tb_public", True)
    return fn


def resolve_current_scope(request: Request, db: Session = Depends(get_db)) -> DataScope:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise ProblemException(
            status=401,
            code="MISSING_TOKEN",
            title="Thiếu thông tin xác thực",
            detail="Vui lòng đăng nhập để truy cập.",
        )
    token = auth_header[7:].strip()
    payload = decode_access_token(token)
    if payload.get("client") == "pos_revoked_sync" or payload.get("scope") == "SYNC_ONLY":
        raise ProblemException(
            status=403,
            code="DEVICE_REVOKED",
            title="Thiết bị đã bị thu hồi",
            detail="Máy đã bị thu hồi chỉ được phép gửi nốt hàng đợi sự kiện.",
        )
    try:
        sid = uuid.UUID(str(payload["sid"]))
        uid = uuid.UUID(str(payload["sub"]))
    except (KeyError, ValueError) as exc:
        raise ProblemException(
            status=401,
            code="INVALID_TOKEN",
            title="Phiên không hợp lệ",
            detail="Mã phiên trong token không hợp lệ.",
        ) from exc

    row = (
        db.execute(
            text(
                """
                SELECT s.id AS session_id, s.user_id, s.device_id, s.client,
                       s.expires_at, s.revoked_at,
                       u.company_id, u.status AS user_status
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.id = :sid AND s.user_id = :uid
                """
            ),
            {"sid": sid, "uid": uid},
        )
        .mappings()
        .first()
    )
    if not row:
        raise ProblemException(
            status=401,
            code="SESSION_NOT_FOUND",
            title="Phiên không tồn tại",
            detail="Phiên đăng nhập không còn hiệu lực.",
        )
    if row["revoked_at"] is not None:
        raise ProblemException(
            status=401,
            code="SESSION_REVOKED",
            title="Phiên đã đăng xuất",
            detail="Phiên đăng nhập đã bị thu hồi.",
        )
    if row["expires_at"] <= datetime.now(timezone.utc):
        raise ProblemException(
            status=401,
            code="SESSION_EXPIRED",
            title="Phiên đã hết hạn",
            detail="Vui lòng đăng nhập lại.",
        )
    if row["user_status"] != "ACTIVE":
        raise ProblemException(
            status=401,
            code="ACCOUNT_NOT_ACTIVE",
            title="Tài khoản không hoạt động",
            detail="Tài khoản đang bị khóa hoặc chưa được xác nhận.",
        )

    # Token App Nhân viên chỉ dùng cho /staff/*: không được soát vé, bán vé, mở ca
    if row["client"] == "staff" and not request.url.path.startswith("/api/v1/staff/"):
        raise ProblemException(
            status=403,
            code="FORBIDDEN",
            title="Không đủ quyền",
            detail="Bạn không có quyền thực hiện thao tác này.",
        )

    # Token POS gắn với cả người và máy: kiểm lại máy còn ACTIVE trên mỗi yêu cầu
    if row["client"] == "pos":
        if row["device_id"] is None:
            raise ProblemException(
                status=401,
                code="SESSION_REVOKED",
                title="Phiên không hợp lệ",
                detail="Phiên App Soát vé phải gắn với một máy, vui lòng đăng nhập lại.",
            )
        dev_status = db.execute(
            text("SELECT status FROM devices WHERE id = :did"),
            {"did": row["device_id"]},
        ).scalar_one_or_none()
        if dev_status != "ACTIVE":
            if dev_status == "SUSPENDED":
                raise ProblemException(
                    status=403,
                    code="DEVICE_REVOKED",
                    title="Thiết bị đang tạm khóa",
                    detail="Thiết bị đang bị tạm khóa, liên hệ IT đơn vị.",
                    extensions={"device_status": "SUSPENDED"},
                )
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Thiết bị đã bị thu hồi",
                detail="Thiết bị không còn hoạt động, không thể tiếp tục sử dụng phiên này.",
            )

    # Token App Quầy gắn với người và máy COUNTER đang ACTIVE
    if row["client"] == "counter":
        if row["device_id"] is None:
            raise ProblemException(
                status=401,
                code="SESSION_REVOKED",
                title="Phiên không hợp lệ",
                detail="Phiên App Quầy phải gắn với một máy quầy đã duyệt.",
            )
        dev = (
            db.execute(
                text("SELECT kind, status FROM devices WHERE id = :did"),
                {"did": row["device_id"]},
            )
            .mappings()
            .first()
        )
        if not dev or dev["status"] != "ACTIVE" or dev["kind"] != "COUNTER":
            if dev and dev["status"] == "SUSPENDED":
                raise ProblemException(
                    status=403,
                    code="DEVICE_REVOKED",
                    title="Máy quầy đang tạm khóa",
                    detail="Máy quầy đang bị tạm khóa, liên hệ IT đơn vị.",
                    extensions={"device_status": "SUSPENDED"},
                )
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Máy quầy không hoạt động",
                detail="Máy quầy chưa được duyệt hoặc đã bị thu hồi.",
            )

    role_rows = db.execute(
        text("SELECT role, scope FROM user_roles WHERE user_id = :uid"),
        {"uid": uid},
    ).all()
    # Chỉ lấy vai trò hợp với client: phiên khách đăng nhập bằng mỗi OTP không được mang quyền quản trị
    allowed_roles = CLIENT_ALLOWED_ROLES.get(row["client"], set())
    roles = tuple(RoleGrant(role=r[0], scope=r[1]) for r in role_rows if r[0] in allowed_roles)

    db.execute(
        text("UPDATE sessions SET last_seen_at = now() WHERE id = :sid"),
        {"sid": sid},
    )

    global_access = any(r.role == "ADMIN" or (r.role == "MANAGER" and r.scope in CENTER_SCOPES) for r in roles)
    return DataScope(
        user_id=uid,
        session_id=sid,
        client=row["client"],
        company_id=row["company_id"],
        roles=roles,
        device_id=row["device_id"],
        global_access=global_access,
    )


def require_roles(*allowed_role_keys: str) -> Callable[..., DataScope]:
    """Khai báo quyền bắt buộc cho endpoint. Ví dụ: 'ADMIN', 'MANAGER:COMPANY', 'IT'."""
    allowed = set(allowed_role_keys)

    def dependency(scope: DataScope = Depends(resolve_current_scope)) -> DataScope:
        if not allowed:
            return scope
        if not (scope.role_keys & allowed):
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Không đủ quyền",
                detail="Bạn không có quyền thực hiện thao tác này.",
            )
        return scope

    setattr(dependency, "_tb_rbac_dep", True)
    return dependency


def require_authenticated() -> Callable[..., DataScope]:
    """Chỉ yêu cầu phiên hợp lệ (ví dụ: logout chính mình)."""
    return require_roles()


@dataclass(frozen=True)
class ExitReaderScope:
    device_id: uuid.UUID
    company_id: uuid.UUID
    vehicle_plate: str | None


def require_exit_reader_scope() -> Callable[..., ExitReaderScope]:
    """Token chỉ của máy đầu đọc cửa ra (EXIT_READER). Không gắn user_id nhân viên."""

    def dependency(request: Request, db: Session = Depends(get_db)) -> ExitReaderScope:
        auth = request.headers.get("Authorization") or ""
        if not auth.lower().startswith("bearer "):
            raise ProblemException(
                status=401,
                code="MISSING_TOKEN",
                title="Thiếu xác thực",
                detail="Thiếu token thiết bị đầu đọc cửa ra.",
            )
        token = auth.split(" ", 1)[1].strip()
        payload = decode_access_token(token)
        if payload.get("client") != "exit_reader" or payload.get("scope") != "EXIT_READER":
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Không đủ quyền",
                detail="Chỉ token đầu đọc cửa ra được phép gọi endpoint này.",
            )
        try:
            did = uuid.UUID(str(payload["did"]))
        except (KeyError, ValueError) as exc:
            raise ProblemException(
                status=401,
                code="INVALID_TOKEN",
                title="Token không hợp lệ",
                detail="Token đầu đọc không đúng định dạng.",
            ) from exc
        row = (
            db.execute(
                text("SELECT id, company_id, kind, status, vehicle_plate FROM devices WHERE id = :did"),
                {"did": did},
            )
            .mappings()
            .first()
        )
        if not row or row["kind"] != "EXIT_READER" or row["status"] != "ACTIVE":
            raise ProblemException(
                status=403,
                code="DEVICE_REVOKED",
                title="Đầu đọc không hoạt động",
                detail=(
                    "Đầu đọc cửa ra đang bị tạm khóa, liên hệ IT đơn vị."
                    if row and row["status"] == "SUSPENDED"
                    else "Đầu đọc cửa ra chưa được duyệt hoặc đã bị thu hồi."
                ),
                extensions={"device_status": row["status"]} if row else None,
            )
        return ExitReaderScope(
            device_id=row["id"],
            company_id=row["company_id"],
            vehicle_plate=row["vehicle_plate"],
        )

    setattr(dependency, "_tb_rbac_dep", True)
    return dependency


def require_pos_sync_scope() -> Callable[..., DataScope]:
    """Cho phép phiên CREW bình thường HOẶC token SYNC_ONLY của máy bị thu hồi."""

    def dependency(request: Request, db: Session = Depends(get_db)) -> DataScope:
        auth = request.headers.get("Authorization") or ""
        if not auth.lower().startswith("bearer "):
            raise ProblemException(
                status=401,
                code="MISSING_TOKEN",
                title="Thiếu xác thực",
                detail="Vui lòng đăng nhập trước khi tiếp tục.",
            )
        token = auth.split(" ", 1)[1].strip()
        payload = decode_access_token(token)
        if payload.get("client") == "pos_revoked_sync" and payload.get("scope") == "SYNC_ONLY":
            try:
                did = uuid.UUID(str(payload["did"]))
            except (KeyError, ValueError) as exc:
                raise ProblemException(
                    status=401,
                    code="INVALID_TOKEN",
                    title="Token không hợp lệ",
                    detail="Token đồng bộ không đúng định dạng.",
                ) from exc
            row = (
                db.execute(
                    text("SELECT id, company_id, status FROM devices WHERE id = :did"),
                    {"did": did},
                )
                .mappings()
                .first()
            )
            if not row or row["status"] not in ("REVOKED", "SUSPENDED"):
                raise ProblemException(
                    status=403,
                    code="DEVICE_REVOKED",
                    title="Thiết bị không hợp lệ",
                    detail="Token đồng bộ chỉ dành cho máy đã bị thu hồi hoặc đang tạm khóa.",
                )
            return DataScope(
                user_id=uuid.UUID(int=0),
                session_id=uuid.UUID(int=0),
                client="pos_revoked_sync",
                company_id=row["company_id"],
                roles=(RoleGrant(role="CREW"),),
                device_id=did,
                global_access=False,
                sync_only=True,
            )
        scope = resolve_current_scope(request, db)
        if "CREW" not in scope.role_keys:
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Không đủ quyền",
                detail="Bạn không có quyền thực hiện thao tác này.",
            )
        return scope

    setattr(dependency, "_tb_rbac_dep", True)
    return dependency


def _dep_has_rbac(dependant: Any) -> bool:
    call = getattr(dependant, "call", None)
    if call is not None and (getattr(call, "_tb_rbac_dep", False) or call is resolve_current_scope):
        return True
    return any(_dep_has_rbac(child) for child in getattr(dependant, "dependencies", []))


def verify_default_deny_routes(app: FastAPI) -> None:
    """Chặn khởi động nếu bất kỳ route /api/... nào chưa đánh dấu công khai hoặc khai báo quyền."""
    missing: list[str] = []
    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        if not route.path.startswith("/api/"):
            continue
        is_public = bool(getattr(route.endpoint, "_tb_public", False))
        has_rbac = _dep_has_rbac(route.dependant)
        if not is_public and not has_rbac:
            methods = ",".join(sorted(route.methods or []))
            missing.append(f"{methods} {route.path}")
    if missing:
        raise RuntimeError(
            "Từ chối khởi động (mặc định từ chối): các endpoint sau chưa khai báo quyền hoặc @public_endpoint: "
            + "; ".join(missing)
        )
