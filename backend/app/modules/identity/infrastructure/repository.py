from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.security import DataScope
from app.modules.identity.domain.models import SessionEntity, UserEntity, UserRoleEntity


def revoke_trusted_browsers(db: Session, user_id: uuid.UUID, reason: str) -> int:
    """Thu hồi mọi trình duyệt đã nhớ còn hiệu lực của một tài khoản."""
    res = db.execute(
        text(
            """
            UPDATE trusted_browsers
            SET revoked_at = now(), revoked_reason = :reason
            WHERE user_id = :uid AND revoked_at IS NULL AND expires_at > now()
            """
        ),
        {"uid": user_id, "reason": reason},
    )
    return res.rowcount or 0


class IdentityRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def _load_roles(self, user_id: uuid.UUID) -> tuple[UserRoleEntity, ...]:
        rows = self.db.execute(
            text("SELECT role, scope FROM user_roles WHERE user_id = :uid ORDER BY role"),
            {"uid": user_id},
        ).all()
        return tuple(UserRoleEntity(role=r[0], scope=r[1]) for r in rows)

    def _row_to_user(self, row: Any) -> UserEntity:
        return UserEntity(
            id=row["id"],
            phone=row["phone"],
            username=row["username"],
            password_hash=row["password_hash"],
            pending_phone=row["pending_phone"],
            pending_phone_by=row["pending_phone_by"],
            full_name=row["full_name"],
            company_id=row["company_id"],
            ekyc_verified=row["ekyc_verified"],
            status=row["status"],
            created_by=row["created_by"],
            approved_by=row["approved_by"],
            created_at=row["created_at"],
            roles=self._load_roles(row["id"]),
        )

    def get_user_by_id_raw(self, user_id: uuid.UUID) -> UserEntity | None:
        row = self.db.execute(text("SELECT * FROM users WHERE id = :id"), {"id": user_id}).mappings().first()
        return self._row_to_user(row) if row else None

    @staticmethod
    def _visible_users(scope: DataScope) -> tuple[str, dict[str, Any]]:
        """Admin thấy tài khoản cấp quản lý; vai trò khác thấy nhân viên, theo đơn vị (docs/03-rbac/README.md)."""
        roles = ["MANAGER", "IT", "ADMIN"] if scope.has_role("ADMIN") else ["CREW", "CASHIER"]
        where = "EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = users.id AND ur.role = ANY(:visible_roles))"
        params: dict[str, Any] = {"visible_roles": roles}
        if not scope.global_access:
            where += " AND company_id = :cid"
            params["cid"] = scope.company_id
        return where, params

    def get_user_by_id(self, scope: DataScope, user_id: uuid.UUID) -> UserEntity | None:
        where, params = self._visible_users(scope)
        row = (
            self.db.execute(text(f"SELECT * FROM users WHERE id = :id AND {where}"), {**params, "id": user_id})
            .mappings()
            .first()
        )
        return self._row_to_user(row) if row else None

    def get_user_by_phone(self, phone: str) -> UserEntity | None:
        row = (
            self.db.execute(text("SELECT * FROM users WHERE phone = :phone"), {"phone": phone})
            .mappings()
            .first()
        )
        return self._row_to_user(row) if row else None

    def get_user_by_username_or_phone(self, identifier: str) -> UserEntity | None:
        row = (
            self.db.execute(
                text("SELECT * FROM users WHERE username = :ident OR phone = :ident"),
                {"ident": identifier},
            )
            .mappings()
            .first()
        )
        return self._row_to_user(row) if row else None

    def list_users(self, scope: DataScope, *, limit: int = 50) -> list[UserEntity]:
        where, params = self._visible_users(scope)
        rows = (
            self.db.execute(
                text(f"SELECT * FROM users WHERE {where} ORDER BY created_at DESC LIMIT :limit"),
                {**params, "limit": limit},
            )
            .mappings()
            .all()
        )
        return [self._row_to_user(r) for r in rows]

    def create_user(
        self,
        *,
        user_id: uuid.UUID,
        phone: str,
        username: str | None,
        password_hash: str | None,
        full_name: str | None,
        company_id: uuid.UUID | None,
        status: str,
        created_by: uuid.UUID | None,
        roles: list[UserRoleEntity],
        create_wallet: bool = False,
    ) -> UserEntity:
        self.db.execute(
            text(
                """
                INSERT INTO users (id, phone, username, password_hash, full_name, company_id, status, created_by)
                VALUES (:id, :phone, :username, :password_hash, :full_name, :company_id, :status, :created_by)
                """
            ),
            {
                "id": user_id,
                "phone": phone,
                "username": username,
                "password_hash": password_hash,
                "full_name": full_name,
                "company_id": company_id,
                "status": status,
                "created_by": created_by,
            },
        )
        self.add_roles(user_id, roles)
        if create_wallet:
            self._ensure_wallet(user_id)
        user = self.get_user_by_id_raw(user_id)
        assert user is not None
        return user

    def add_roles(self, user_id: uuid.UUID, roles: list[UserRoleEntity]) -> None:
        for r in roles:
            self.db.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :role, :scope) ON CONFLICT DO NOTHING"),
                {"uid": user_id, "role": r.role, "scope": r.scope},
            )

    def _ensure_wallet(self, user_id: uuid.UUID) -> None:
        self.db.execute(
            text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:wid, :uid, 0) ON CONFLICT DO NOTHING"),
            {"wid": uuid.uuid4(), "uid": user_id},
        )

    def add_passenger_role(self, user_id: uuid.UUID) -> None:
        self.add_roles(user_id, [UserRoleEntity(role="PASSENGER")])
        self._ensure_wallet(user_id)

    def update_user_fields(self, user_id: uuid.UUID, fields: dict[str, Any]) -> None:
        if not fields:
            return
        set_clause = ", ".join(f"{k} = :{k}" for k in fields)
        params = {**fields, "id": user_id}
        self.db.execute(text(f"UPDATE users SET {set_clause} WHERE id = :id"), params)

    def has_role(self, user_id: uuid.UUID | None, role: str) -> bool:
        return bool(
            self.db.execute(
                text("SELECT 1 FROM user_roles WHERE user_id = :uid AND role = :role"),
                {"uid": user_id, "role": role},
            ).first()
        )

    def remove_staff_roles(self, user_id: uuid.UUID) -> None:
        self.db.execute(
            text("DELETE FROM user_roles WHERE user_id = :uid AND role <> 'PASSENGER'"),
            {"uid": user_id},
        )

    def list_active_user_ids(self, role: str, company_id: uuid.UUID | None = None) -> list[uuid.UUID]:
        where = "ur.role = :role AND u.status = 'ACTIVE'"
        params: dict[str, Any] = {"role": role}
        if company_id is not None:
            where += " AND u.company_id = :cid"
            params["cid"] = company_id
        rows = self.db.execute(
            text(f"SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id WHERE {where}"), params
        )
        return [r[0] for r in rows]

    def lock_active_admin_guard(self) -> None:
        self.db.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:k))"),
            {"k": "identity.min_active_admins"},
        )

    def count_active_admins(self) -> int:
        return int(
            self.db.execute(
                text(
                    """
                    SELECT count(*) FROM users u
                    JOIN user_roles ur ON ur.user_id = u.id
                    WHERE ur.role = 'ADMIN' AND u.status = 'ACTIVE'
                    """
                )
            ).scalar_one()
        )

    def create_otp_challenge(
        self,
        *,
        challenge_id: uuid.UUID,
        user_id: uuid.UUID | None,
        phone: str,
        purpose: str,
        code_hash: bytes,
        expires_at: datetime,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO otp_challenges (id, user_id, phone, purpose, code_hash, attempts, expires_at)
                VALUES (:id, :user_id, :phone, :purpose, :code_hash, 0, :expires_at)
                """
            ),
            {
                "id": challenge_id,
                "user_id": user_id,
                "phone": phone,
                "purpose": purpose,
                "code_hash": code_hash,
                "expires_at": expires_at,
            },
        )

    def get_otp_challenge(self, challenge_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(text("SELECT * FROM otp_challenges WHERE id = :id"), {"id": challenge_id})
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def increment_otp_attempts(self, challenge_id: uuid.UUID) -> None:
        self.db.execute(
            text("UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = :id"),
            {"id": challenge_id},
        )

    def mark_otp_used(self, challenge_id: uuid.UUID) -> None:
        self.db.execute(
            text("UPDATE otp_challenges SET used_at = now() WHERE id = :id"),
            {"id": challenge_id},
        )

    def create_session(
        self,
        *,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        client: str,
        device_id: uuid.UUID | None,
        device_label: str | None,
        refresh_hash: bytes,
        expires_at: datetime,
        ip_address: str | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO sessions (id, user_id, device_id, client, device_label, refresh_hash, expires_at, ip_address)
                VALUES (:id, :user_id, :device_id, :client, :device_label, :refresh_hash, :expires_at, CAST(:ip_address AS inet))
                """
            ),
            {
                "id": session_id,
                "user_id": user_id,
                "device_id": device_id,
                "client": client,
                "device_label": device_label,
                "refresh_hash": refresh_hash,
                "expires_at": expires_at,
                "ip_address": ip_address,
            },
        )

    def record_login_attempt(
        self,
        *,
        user_id: uuid.UUID,
        client: str,
        reason: str,
        ip_address: str | None = None,
        device_label: str | None = None,
    ) -> None:
        """Chỉ ghi lượt đăng nhập sai của tài khoản có thật; không lưu mật khẩu hay tên đăng nhập lạ."""
        self.db.execute(
            text(
                """
                INSERT INTO login_attempts (id, user_id, client, reason, ip_address, device_label)
                VALUES (:id, :user_id, :client, :reason, CAST(:ip_address AS inet), :device_label)
                """
            ),
            {
                "id": uuid.uuid4(),
                "user_id": user_id,
                "client": client,
                "reason": reason,
                "ip_address": ip_address,
                "device_label": device_label,
            },
        )

    def get_session_by_id(self, session_id: uuid.UUID) -> SessionEntity | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT s.*, u.company_id AS user_company_id, u.phone AS user_phone, u.full_name AS user_full_name
                    FROM sessions s
                    JOIN users u ON u.id = s.user_id
                    WHERE s.id = :sid
                    """
                ),
                {"sid": session_id},
            )
            .mappings()
            .first()
        )
        return SessionEntity(**dict(row)) if row else None

    def get_session_by_refresh_hash(self, refresh_hash: bytes) -> SessionEntity | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT s.*, u.company_id AS user_company_id, u.phone AS user_phone, u.full_name AS user_full_name
                    FROM sessions s
                    JOIN users u ON u.id = s.user_id
                    WHERE s.refresh_hash = :rh
                    """
                ),
                {"rh": refresh_hash},
            )
            .mappings()
            .first()
        )
        return SessionEntity(**dict(row)) if row else None

    def rotate_refresh_hash(self, session_id: uuid.UUID, new_refresh_hash: bytes) -> None:
        self.db.execute(
            text("UPDATE sessions SET refresh_hash = :rh, last_seen_at = now() WHERE id = :sid"),
            {"sid": session_id, "rh": new_refresh_hash},
        )

    def revoke_session(self, session_id: uuid.UUID, revoked_by: uuid.UUID) -> None:
        self.db.execute(
            text("UPDATE sessions SET revoked_at = now(), revoked_by = :by WHERE id = :sid AND revoked_at IS NULL"),
            {"sid": session_id, "by": revoked_by},
        )

    def revoke_all_user_sessions(self, user_id: uuid.UUID, revoked_by: uuid.UUID | None) -> int:
        res = self.db.execute(
            text("UPDATE sessions SET revoked_at = now(), revoked_by = :by WHERE user_id = :uid AND revoked_at IS NULL"),
            {"uid": user_id, "by": revoked_by},
        )
        return res.rowcount or 0

    def find_active_trusted_browser(self, user_id: uuid.UUID, token_hashes: list[bytes]) -> uuid.UUID | None:
        if not token_hashes:
            return None
        return self.db.execute(
            text(
                """
                SELECT id FROM trusted_browsers
                WHERE user_id = :uid
                  AND token_hash = ANY(:hashes)
                  AND revoked_at IS NULL
                  AND expires_at > now()
                ORDER BY last_used_at DESC
                LIMIT 1
                """
            ),
            {"uid": user_id, "hashes": token_hashes},
        ).scalar_one_or_none()

    def find_trusted_browser_hashes_for_user(self, user_id: uuid.UUID, token_hashes: list[bytes]) -> set[bytes]:
        if not token_hashes:
            return set()
        rows = self.db.execute(
            text(
                """
                SELECT token_hash FROM trusted_browsers
                WHERE user_id = :uid AND token_hash = ANY(:hashes)
                """
            ),
            {"uid": user_id, "hashes": token_hashes},
        ).scalars()
        return {bytes(h) for h in rows}

    def revoke_trusted_browser_by_hashes(self, user_id: uuid.UUID, token_hashes: list[bytes], reason: str) -> int:
        if not token_hashes:
            return 0
        res = self.db.execute(
            text(
                """
                UPDATE trusted_browsers
                SET revoked_at = now(), revoked_reason = :reason
                WHERE user_id = :uid
                  AND token_hash = ANY(:hashes)
                  AND revoked_at IS NULL
                  AND expires_at > now()
                """
            ),
            {"uid": user_id, "hashes": token_hashes, "reason": reason},
        )
        return res.rowcount or 0

    def create_trusted_browser(
        self,
        *,
        browser_id: uuid.UUID,
        user_id: uuid.UUID,
        token_hash: bytes,
        device_label: str | None,
        ip_address: str | None,
        expires_at: datetime,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO trusted_browsers (id, user_id, token_hash, device_label, ip_address, expires_at)
                VALUES (:id, :user_id, :token_hash, :device_label, CAST(:ip_address AS inet), :expires_at)
                """
            ),
            {
                "id": browser_id,
                "user_id": user_id,
                "token_hash": token_hash,
                "device_label": (device_label or "")[:120] or None,
                "ip_address": ip_address,
                "expires_at": expires_at,
            },
        )

    def touch_trusted_browser(self, browser_id: uuid.UUID, ip_address: str | None) -> None:
        """Cập nhật lần dùng gần nhất; không gia hạn expires_at."""
        self.db.execute(
            text(
                """
                UPDATE trusted_browsers
                SET last_used_at = now(), ip_address = COALESCE(CAST(:ip_address AS inet), ip_address)
                WHERE id = :id
                """
            ),
            {"id": browser_id, "ip_address": ip_address},
        )

    def count_active_trusted_browsers(self, user_id: uuid.UUID) -> int:
        return int(
            self.db.execute(
                text(
                    """
                    SELECT count(*) FROM trusted_browsers
                    WHERE user_id = :uid AND revoked_at IS NULL AND expires_at > now()
                    """
                ),
                {"uid": user_id},
            ).scalar_one()
        )

    def revoke_all_trusted_browsers(self, user_id: uuid.UUID, reason: str) -> int:
        return revoke_trusted_browsers(self.db, user_id, reason)

    def list_active_sessions(self, scope: DataScope) -> list[SessionEntity]:
        if scope.has_role("ADMIN"):
            # Admin xem phiên MANAGER, IT, ADMIN
            rows = (
                self.db.execute(
                    text(
                        """
                        SELECT DISTINCT s.*, u.company_id AS user_company_id, u.phone AS user_phone, u.full_name AS user_full_name
                        FROM sessions s
                        JOIN users u ON u.id = s.user_id
                        JOIN user_roles ur ON ur.user_id = u.id
                        WHERE s.revoked_at IS NULL
                          AND s.expires_at > now()
                          AND ur.role IN ('MANAGER', 'IT', 'ADMIN')
                        ORDER BY s.last_seen_at DESC
                        """
                    )
                )
                .mappings()
                .all()
            )
        else:
            # IT đơn vị chỉ xem phiên CREW, CASHIER của đơn vị mình
            rows = (
                self.db.execute(
                    text(
                        """
                        SELECT DISTINCT s.*, u.company_id AS user_company_id, u.phone AS user_phone, u.full_name AS user_full_name
                        FROM sessions s
                        JOIN users u ON u.id = s.user_id
                        JOIN user_roles ur ON ur.user_id = u.id
                        WHERE s.revoked_at IS NULL
                          AND s.expires_at > now()
                          AND u.company_id = :cid
                          AND ur.role IN ('CREW', 'CASHIER')
                        ORDER BY s.last_seen_at DESC
                        """
                    ),
                    {"cid": scope.company_id},
                )
                .mappings()
                .all()
            )
        return [SessionEntity(**dict(r)) for r in rows]

    def has_open_shift_or_unreconciled_or_pos_session(self, user_id: uuid.UUID) -> str | None:
        open_shift = self.db.execute(
            text("SELECT 1 FROM shifts WHERE user_id = :uid AND status = 'OPEN' LIMIT 1"),
            {"uid": user_id},
        ).scalar()
        if open_shift:
            return "Nhân viên còn ca đang mở."
        pending_recon = self.db.execute(
            text(
                "SELECT 1 FROM shifts WHERE user_id = :uid "
                "AND (status = 'CLOSED' OR (status = 'DISCREPANCY' AND resolved_by IS NULL)) LIMIT 1"
            ),
            {"uid": user_id},
        ).scalar()
        if pending_recon:
            return "Nhân viên còn ca chưa đối soát hoặc còn lệch tiền chưa xử lý."
        pos_session = self.db.execute(
            text(
                """
                SELECT 1 FROM sessions
                WHERE user_id = :uid AND client IN ('pos', 'counter')
                  AND revoked_at IS NULL AND expires_at > now()
                LIMIT 1
                """
            ),
            {"uid": user_id},
        ).scalar()
        if pos_session:
            return "Nhân viên còn phiên mở trên POS hoặc máy quầy."
        return None

    def cancel_future_shift_assignments(self, user_id: uuid.UUID) -> None:
        self.db.execute(
            text(
                """
                UPDATE shift_assignments
                SET status = 'NEEDS_REPLACEMENT'
                WHERE user_id = :uid
                  AND start_at > now()
                  AND status IN ('DRAFT', 'PUBLISHED')
                """
            ),
            {"uid": user_id},
        )

    def create_notification(
        self,
        *,
        notification_id: uuid.UUID,
        user_id: uuid.UUID,
        kind: str,
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
    ) -> uuid.UUID:
        import json

        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :user_id, :kind, :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": notification_id,
                "user_id": user_id,
                "kind": kind,
                "title": title,
                "body": body,
                "data": json.dumps(data) if data is not None else None,
            },
        )
        return notification_id
