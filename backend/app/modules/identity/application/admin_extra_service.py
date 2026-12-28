from __future__ import annotations

import unicodedata
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import (
    assert_company_access,
    ensure_min_active_admins,
    forbid_self_action,
    not_found,
    validate_role_combination,
)
from app.core.security import CENTER_SCOPES, DataScope, RoleGrant, mask_phone
from app.modules.identity.application.be13_service import _policy_int
from app.modules.identity.application.service import (
    IdentityService,
    assert_unit_staff,
    serialize_user,
)
from app.modules.identity.domain.models import UserEntity, UserRoleEntity
from app.modules.identity.infrastructure.repository import IdentityRepository


ACTIVATION_COOLDOWN_SECONDS = 60
ACTIVATION_HOURLY_LIMIT = 5


def _normalize_display_name(value: str) -> str:
    return " ".join(unicodedata.normalize("NFC", value).split()).casefold()


def _encode_offset_cursor(offset: int) -> str:
    return str(offset)


def _decode_offset_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        val = int(cursor)
        return max(val, 0)
    except ValueError:
        return 0


# Người trong đơn vị làm, hoặc Admin làm trên nhân viên đang thuộc đơn vị (từ sau lần cho nghỉ gần nhất)
_UNIT_AUDIT_SELECT = """
    SELECT a.id, a.at, a.action, a.entity, a.reason, a.reference,
           CASE WHEN a.action = 'USER_UPDATE' THEN a.before ELSE NULL END AS before_data,
           CASE WHEN a.action = 'USER_UPDATE' THEN a.after ELSE NULL END AS after_data,
           actor.full_name AS actor_name,
           COALESCE(target.full_name, d.name) AS target_name
    FROM audit_logs a
    LEFT JOIN users actor ON actor.id = a.actor_id
    LEFT JOIN devices d ON a.entity = 'devices' AND d.id = a.entity_id
    LEFT JOIN sessions se ON a.entity = 'sessions' AND se.id = a.entity_id
    LEFT JOIN users target ON target.id = CASE a.entity WHEN 'users' THEN a.entity_id WHEN 'sessions' THEN se.user_id END
"""

_UNIT_AUDIT_BASE_WHERE = """
    a.action IN (
        'USER_CREATE', 'USER_UPDATE', 'USER_LOCK', 'USER_UNLOCK', 'USER_PASSWORD_RESET_LINK',
        'USER_PHONE_CHANGE_REQUEST', 'USER_PHONE_CHANGE_CONFIRM', 'USER_PHONE_CHANGE_REJECT',
        'USER_OFFBOARD', 'USER_JOIN_COMPANY', 'SESSION_REVOKE_REMOTE',
        'DEVICE_APPROVE', 'DEVICE_APPROVE_EMERGENCY', 'DEVICE_REJECT',
        'DEVICE_SUSPEND', 'DEVICE_UNSUSPEND', 'DEVICE_REVOKE', 'DEVICE_ASSIGN_VEHICLE')
    AND (
        d.company_id = :cid
        OR (a.entity <> 'devices' AND actor.company_id = :cid)
        OR (a.entity <> 'devices' AND actor.company_id IS NULL AND target.company_id = :cid
            AND NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = target.id
                            AND r.role IN ('MANAGER', 'IT', 'ADMIN'))
            AND a.at > COALESCE((SELECT max(o.at) FROM audit_logs o
                                 WHERE o.action = 'USER_OFFBOARD' AND o.entity_id = target.id), '-infinity'))
    )
"""

_UNIT_AUDIT_GROUP_ENTITY = {
    "account": "users",
    "device": "devices",
    "session": "sessions",
}


def _extract_staff_roles(payload: Any) -> list[str] | None:
    if not isinstance(payload, dict):
        return None
    raw = payload.get("roles")
    if not isinstance(raw, list):
        return None
    roles: list[str] = []
    for item in raw:
        role = item.get("role") if isinstance(item, dict) else item
        if isinstance(role, str) and role != "PASSENGER" and role not in roles:
            roles.append(role)
    return roles


class AdminExtraService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = IdentityRepository(db)
        self.identity_svc = IdentityService(db)

    def _enrich_user(self, user: UserEntity, *, include_week_hours: bool = True) -> dict[str, Any]:
        base = serialize_user(user)
        company_name = None
        if user.company_id:
            company_name = self.db.execute(
                text("SELECT name FROM transport_companies WHERE id = :cid"),
                {"cid": user.company_id},
            ).scalar_one_or_none()
        last_session = (
            self.db.execute(
                text(
                    """
                    SELECT last_seen_at, device_label
                    FROM sessions
                    WHERE user_id = :uid
                    ORDER BY last_seen_at DESC
                    LIMIT 1
                    """
                ),
                {"uid": user.id},
            )
            .mappings()
            .first()
        )
        req_by_name = None
        req_at = None
        if user.pending_phone and user.pending_phone_by:
            req_by_name = self.db.execute(
                text("SELECT full_name FROM users WHERE id = :id"),
                {"id": user.pending_phone_by},
            ).scalar_one_or_none()
            req_at_row = self.db.execute(
                text("SELECT pending_phone_requested_at FROM users WHERE id = :id"),
                {"id": user.id},
            ).scalar_one_or_none()
            req_at = req_at_row.isoformat() if req_at_row else None

        is_staff = any(r.role in {"CREW", "CASHIER"} for r in user.roles)
        week_hours: float | None = None
        if is_staff and include_week_hours:
            wh = self.db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (end_at - start_at)) / 3600.0), 0)
                    FROM shift_assignments
                    WHERE user_id = :uid
                      AND status <> 'CANCELLED'
                      AND work_date >= date_trunc('week', CURRENT_DATE)::date
                      AND work_date < (date_trunc('week', CURRENT_DATE)::date + 7)
                    """
                ),
                {"uid": user.id},
            ).scalar_one()
            week_hours = round(float(wh or 0), 1)

        base.update(
            {
                "company_name": company_name,
                "created_by": str(user.created_by) if user.created_by else None,
                "last_login_at": last_session["last_seen_at"].isoformat() if last_session else None,
                "last_login_device": last_session["device_label"] if last_session else None,
                "week_hours": week_hours,
                "pending_phone_requested_by_name": req_by_name,
                "pending_phone_requested_at": req_at,
            }
        )
        return base

    def get_passenger_me(self, scope: DataScope) -> dict[str, Any]:
        user = self.repo.get_user_by_id_raw(scope.user_id)
        if not user:
            raise not_found("Tài khoản")
        return {
            "user_id": str(user.id),
            "full_name": user.full_name,
            "phone_masked": mask_phone(user.phone),
            "ekyc_verified": user.ekyc_verified,
            **self._passenger_account(user),
        }

    def update_passenger_me(self, scope: DataScope, full_name: str) -> dict[str, Any]:
        clean = " ".join(unicodedata.normalize("NFC", full_name).strip().split())
        if len(clean) < 2 or len(clean) > 100:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Họ tên không hợp lệ",
                detail="Họ tên hiển thị phải từ 2 đến 100 ký tự.",
            )
        row = (
            self.db.execute(
                text(
                    "SELECT id, full_name, ekyc_verified, ekyc_status "
                    "FROM users WHERE id = :uid FOR UPDATE"
                ),
                {"uid": scope.user_id},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Tài khoản")
        verified = bool(row["ekyc_verified"]) or row["ekyc_status"] in ("AUTO_APPROVED", "APPROVED")
        current_name = (row["full_name"] or "").strip()
        if verified and current_name and _normalize_display_name(clean) != _normalize_display_name(current_name):
            raise ProblemException(
                status=409,
                code="NAME_LOCKED_BY_EKYC",
                title="Không thể đổi tên khác CCCD",
                detail="Hồ sơ đã định danh CCCD nên không thể đổi sang tên khác với tên trên giấy tờ.",
            )
        if not (verified and current_name):
            self.repo.update_user_fields(scope.user_id, {"full_name": clean})
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="PASSENGER_UPDATE_PROFILE",
                entity="users",
                entity_id=scope.user_id,
                before={"full_name": row["full_name"]},
                after={"full_name": clean},
            )
        return self.get_passenger_me(scope)

    def _passenger_account(self, user: UserEntity) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    "SELECT birth_year, concession, concession_since, concession_until, ekyc_status, ekyc_revoked_reason"
                    " FROM users WHERE id = :id"
                ),
                {"id": user.id},
            )
            .mappings()
            .one()
        )
        device = (
            self.db.execute(
                text(
                    """
                    SELECT name, enrolled_at, last_used_at FROM devices
                    WHERE user_id = :id AND kind = 'PASSENGER_PHONE' AND status = 'ACTIVE'
                    ORDER BY enrolled_at DESC
                    LIMIT 1
                    """
                ),
                {"id": user.id},
            )
            .mappings()
            .first()
        )
        unread = self.db.execute(
            text(
                """
                SELECT count(*) FROM notifications
                WHERE user_id = :id AND read_at IS NULL AND COALESCE(data->>'audience', '') <> 'STAFF'
                """
            ),
            {"id": user.id},
        ).scalar_one()

        kind = row["concession"] or "NONE"
        until = row["concession_until"]
        today = datetime.now(ZoneInfo(get_settings().business_timezone)).date()
        concession = None
        if kind != "NONE" and (until is None or until >= today):
            school = None
            if kind == "STUDENT":
                school = (
                    self.db.execute(
                        text(
                            """
                            SELECT school, school_year FROM card_applications
                            WHERE user_id = :id AND status = 'APPROVED'
                            ORDER BY reviewed_at DESC
                            LIMIT 1
                            """
                        ),
                        {"id": user.id},
                    )
                    .mappings()
                    .first()
                )
            concession = {
                "kind": kind,
                "since": row["concession_since"].isoformat() if row["concession_since"] else None,
                "until": until.isoformat() if until else None,
                "school": school["school"] if school else None,
                "school_year": school["school_year"] if school else None,
            }
        return {
            "status": user.status,
            "created_at": user.created_at.isoformat(),
            "birth_year": row["birth_year"],
            "device": (
                {
                    "name": device["name"],
                    "enrolled_at": device["enrolled_at"].isoformat(),
                    "last_used_at": device["last_used_at"].isoformat() if device["last_used_at"] else None,
                }
                if device
                else None
            ),
            "unread_notifications": unread,
            "ekyc_status": row["ekyc_status"],
            "ekyc_revoked_reason": row["ekyc_revoked_reason"] if row["ekyc_status"] == "REVOKED" else None,
            "concession": concession,
            "concession_rules": {
                "student_percent": _policy_int(self.db, "STUDENT_PERCENT", 50),
                "elderly_min_age": _policy_int(self.db, "ELDERLY_MIN_AGE", 60),
                "elderly_fare": _policy_int(self.db, "ELDERLY_FARE", 0),
            },
        }

    def get_admin_me(self, scope: DataScope) -> dict[str, Any]:
        user = self.repo.get_user_by_id_raw(scope.user_id)
        if not user:
            raise not_found("Tài khoản")
        session = self.repo.get_session_by_id(scope.session_id)
        if not session:
            raise not_found("Phiên")
        company = None
        staff_count = None
        if user.company_id:
            cname = self.db.execute(
                text("SELECT name FROM transport_companies WHERE id = :cid"),
                {"cid": user.company_id},
            ).scalar_one_or_none()
            if cname:
                company = {"id": str(user.company_id), "name": str(cname)}
            staff_count = int(
                self.db.execute(
                    text(
                        """
                        SELECT COUNT(DISTINCT u.id)
                        FROM users u
                        JOIN user_roles ur ON ur.user_id = u.id
                        WHERE u.company_id = :cid
                          AND ur.role IN ('CREW', 'CASHIER')
                          AND u.status <> 'DELETED'
                        """
                    ),
                    {"cid": user.company_id},
                ).scalar_one()
            )
        return {
            "session": {
                "session_id": str(session.id),
                "user_id": str(user.id),
                "full_name": user.full_name,
                "phone_masked": mask_phone(user.phone),
                "roles": [{"role": r.role, "scope": r.scope} for r in user.roles],
                "company_id": str(user.company_id) if user.company_id else None,
                "client": session.client,
                "device_label": session.device_label,
                "last_seen_at": session.last_seen_at.isoformat(),
                "expires_at": session.expires_at.isoformat(),
            },
            "company": company,
            "staff_count": staff_count,
        }

    def list_companies(self, scope: DataScope) -> dict[str, Any]:
        is_admin = scope.has_role("ADMIN")
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT tc.id, tc.name, tc.status,
                           (
                               SELECT COUNT(DISTINCT u.id)
                               FROM users u
                               JOIN user_roles ur ON ur.user_id = u.id
                               WHERE u.company_id = tc.id
                                 AND ur.role = 'MANAGER'
                                 AND ur.scope = 'COMPANY'
                                 AND u.status = 'ACTIVE'
                           ) AS manager_count
                    FROM transport_companies tc
                    ORDER BY tc.name ASC
                    """
                )
            )
            .mappings()
            .all()
        )
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "name": r["name"],
                    "status": r["status"],
                    "manager_count": int(r["manager_count"]) if is_admin else None,
                }
                for r in rows
            ]
        }

    def report_wrong_company(self, scope: DataScope, claimed_company_id: uuid.UUID) -> dict[str, str]:
        claimed_name = self.db.execute(
            text("SELECT name FROM transport_companies WHERE id = :cid"),
            {"cid": claimed_company_id},
        ).scalar_one_or_none()
        if claimed_name is None:
            raise not_found("Đơn vị vận tải")
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="AUTH_REPORT_WRONG_COMPANY",
            entity="transport_companies",
            entity_id=claimed_company_id,
            before={"company_id": str(scope.company_id) if scope.company_id else None},
            after={"claimed_company_id": str(claimed_company_id)},
            reason="Người dùng báo sai đơn vị ở màn xác nhận phiên (AG10)",
        )
        self.repo.revoke_session(scope.session_id, scope.user_id)
        reporter = self.repo.get_user_by_id_raw(scope.user_id)
        for admin_id in self.repo.list_active_user_ids("ADMIN"):
            self.identity_svc.create_notification(
                user_id=admin_id,
                kind="WRONG_COMPANY_REPORT",
                title="Có người báo tài khoản gắn sai đơn vị",
                body=f"{(reporter and reporter.full_name) or 'Một tài khoản'} báo mình thuộc đơn vị {claimed_name}.",
                data={"user_id": str(scope.user_id), "claimed_company_id": str(claimed_company_id)},
            )
        return {"status": "reported"}

    def list_users_enriched(
        self,
        scope: DataScope,
        *,
        q: str | None = None,
        status: str | None = None,
        company_id: uuid.UUID | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        where, params = self.repo._visible_users(scope)
        clauses = [where]
        if company_id and scope.global_access:
            clauses.append("users.company_id = :filter_cid")
            params["filter_cid"] = company_id
        if status:
            clauses.append("users.status = :status")
            params["status"] = status
        if q and q.strip():
            clauses.append("(users.full_name ILIKE :q OR users.username ILIKE :q OR users.phone LIKE :q_raw)")
            params["q"] = f"%{q.strip()}%"
            params["q_raw"] = f"%{q.strip()}%"
        offset = _decode_offset_cursor(cursor)
        sql_where = " AND ".join(clauses)
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT * FROM users
                    WHERE {sql_where}
                    ORDER BY created_at DESC, id ASC
                    LIMIT :fetch_limit OFFSET :offset
                    """
                ),
                {**params, "fetch_limit": limit + 1, "offset": offset},
            )
            .mappings()
            .all()
        )
        has_more = len(rows) > limit
        page_rows = rows[:limit]
        include_week_hours = not (scope.has_role("IT") and not scope.has_role("ADMIN"))
        items = [self._enrich_user(self.repo._row_to_user(r), include_week_hours=include_week_hours) for r in page_rows]
        next_cursor = _encode_offset_cursor(offset + limit) if has_more else None
        return {"items": items, "next_cursor": next_cursor}

    def get_user_enriched(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        include_week_hours = not (scope.has_role("IT") and not scope.has_role("ADMIN"))
        return self._enrich_user(user, include_week_hours=include_week_hours)

    def update_user(
        self,
        scope: DataScope,
        *,
        user_id: uuid.UUID,
        full_name: str | None = None,
        roles: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        forbid_self_action(scope.user_id, user_id, "sửa vai trò")
        is_it = scope.has_role("IT") and not scope.has_role("ADMIN")
        if not is_it and roles is not None:
            self.repo.lock_active_admin_guard()
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")

        if is_it:
            assert_unit_staff(scope, user)  # kể cả khi chỉ đổi tên
        # Đang chờ xác nhận (dữ liệu cũ) thì không sửa gì, kẻo người xác nhận duyệt thứ khác bản đã đề nghị
        if user.status != "ACTIVE" and (user.status != "LOCKED" or roles is not None and not is_it):
            raise ProblemException(
                status=409,
                code="USER_NOT_ACTIVE",
                title="Tài khoản không đang hoạt động",
                detail="Không sửa được tài khoản đang chờ xác nhận; vai trò quản lý chỉ đổi khi tài khoản hoạt động.",
            )

        before = {
            "full_name": user.full_name,
            "status": user.status,
            "roles": [{"role": r.role, "scope": r.scope} for r in user.roles],
        }
        fields: dict[str, Any] = {}
        revoke_sessions = False
        roles_changed = False
        if full_name is not None:
            fields["full_name"] = full_name.strip()

        if roles is not None:
            grants = validate_role_combination([RoleGrant(role=r["role"], scope=r.get("scope")) for r in roles])
            role_names = {g.role for g in grants}
            if is_it:
                if not (role_names <= {"CREW", "CASHIER"}):
                    raise ProblemException(
                        status=403,
                        code="IT_ROLE_LIMIT",
                        title="Vượt quyền IT",
                        detail="IT đơn vị chỉ được gán vai trò CREW hoặc CASHIER.",
                    )
            else:
                if not (role_names <= {"MANAGER", "IT", "ADMIN"}):
                    raise ProblemException(
                        status=403,
                        code="ADMIN_ROLE_LIMIT",
                        title="Vượt phạm vi Admin",
                        detail="Admin chỉ sửa vai trò cấp quản lý (MANAGER, IT, ADMIN).",
                    )
                old = {(r.role, r.scope) for r in user.roles}
                new = {(g.role, g.scope) for g in grants}
                central = {("ADMIN", None), *(("MANAGER", s) for s in CENTER_SCOPES)}
                if new & central:
                    fields["company_id"] = None
                elif user.company_id is None:
                    raise ProblemException(
                        status=400,
                        code="COMPANY_REQUIRED",
                        title="Thiếu đơn vị vận tải",
                        detail="Quản lý đơn vị và IT phải thuộc một đơn vị vận tải.",
                    )
                if ("ADMIN", None) in old and ("ADMIN", None) not in new:
                    ensure_min_active_admins(self.repo.count_active_admins() - 1)
                # Thêm quyền toàn hệ thống: hiệu lực ngay, thu hồi phiên đang mở của tài khoản đó
                if (new - old) & central:
                    revoke_sessions = True
            removed_staff_roles = ({r.role for r in user.roles} - role_names) & {"CREW", "CASHIER"}
            if removed_staff_roles:
                has_open = self.db.execute(
                    text("SELECT 1 FROM shifts WHERE user_id = :uid AND status = 'OPEN' AND role = ANY(:roles) LIMIT 1"),
                    {"uid": user.id, "roles": list(removed_staff_roles)},
                ).first()
                if has_open:
                    raise ProblemException(
                        status=409,
                        code="ROLE_IN_OPEN_SHIFT",
                        title="Đang mở ca với vai trò bị bỏ",
                        detail="Nhân viên đang mở ca với vai trò này. Kết ca trước rồi mới bỏ vai trò.",
                    )
                revoke_sessions = True
            old_role_set = {(r.role, r.scope) for r in user.roles if r.role != "PASSENGER"}
            new_role_set = {(g.role, g.scope) for g in grants if g.role != "PASSENGER"}
            self.db.execute(
                text("DELETE FROM user_roles WHERE user_id = :uid AND role <> 'PASSENGER'"),
                {"uid": user.id},
            )
            self.repo.add_roles(user.id, [UserRoleEntity(role=g.role, scope=g.scope) for g in grants])
            if old_role_set != new_role_set:
                roles_changed = True
                self.repo.revoke_all_trusted_browsers(user.id, "ROLE_CHANGE")

        self.repo.update_user_fields(user.id, fields)
        if revoke_sessions:
            self.repo.revoke_all_user_sessions(user.id, scope.user_id)

        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_UPDATE",
            entity="users",
            entity_id=user.id,
            before=before,
            after={
                "full_name": updated.full_name,
                "status": updated.status,
                "roles": [{"role": r.role, "scope": r.scope} for r in updated.roles],
            },
        )
        if roles_changed and not is_it:
            self.identity_svc.create_notification(
                user_id=user.id,
                kind="ROLE_CHANGED",
                title="Vai trò hoặc phạm vi tài khoản đã được cập nhật",
                body="Quyền truy cập của bạn đã thay đổi và có hiệu lực ngay. Mọi phiên đăng nhập và trình duyệt đã nhớ đã bị thu hồi.",
                data={"roles": [{"role": r.role, "scope": r.scope} for r in updated.roles]},
            )
        return self._enrich_user(updated, include_week_hours=not is_it)

    def login_history(
        self, scope: DataScope, user_id: uuid.UUID, *, cursor: str | None = None, limit: int = 20
    ) -> dict[str, Any]:
        """Lịch sử đăng nhập (cả thành công, thất bại, kèm IP) của nhân viên xe, thu ngân cùng đơn vị.

        Không gồm App Hành khách (việc cá nhân). Không bao giờ lưu/trả mật khẩu hay tên đăng nhập lạ.
        """
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        assert_unit_staff(scope, user)
        offset = _decode_offset_cursor(cursor)
        now = datetime.now(timezone.utc)
        rows = (
            self.db.execute(
                text(
                    """
                    WITH cutoff AS (
                        SELECT COALESCE(
                            (SELECT max(a.at) FROM audit_logs a
                             WHERE a.action = 'USER_OFFBOARD' AND a.entity_id = :uid),
                            '-infinity'::timestamptz
                        ) AS since_at
                    ),
                    combined AS (
                        SELECT s.id AS sort_id,
                               s.created_at AS at,
                               s.last_seen_at AS last_seen_at,
                               s.client AS client,
                               COALESCE(d.name, s.device_label) AS device_label,
                               host(s.ip_address) AS ip_address,
                               TRUE AS success,
                               NULL::text AS failure_reason,
                               (s.revoked_at IS NULL AND s.expires_at > :now) AS active
                        FROM sessions s
                        CROSS JOIN cutoff c
                        LEFT JOIN devices d ON d.id = s.device_id
                        WHERE s.user_id = :uid
                          AND s.client IN ('pos', 'counter', 'staff', 'admin')
                          AND s.created_at > c.since_at

                        UNION ALL

                        SELECT la.id AS sort_id,
                               la.created_at AS at,
                               la.created_at AS last_seen_at,
                               la.client AS client,
                               la.device_label AS device_label,
                               host(la.ip_address) AS ip_address,
                               FALSE AS success,
                               la.reason AS failure_reason,
                               FALSE AS active
                        FROM login_attempts la
                        CROSS JOIN cutoff c
                        WHERE la.user_id = :uid
                          AND la.client IN ('pos', 'counter', 'staff', 'admin')
                          AND la.created_at > c.since_at
                    )
                    SELECT at, last_seen_at, client, device_label, ip_address, success, failure_reason, active
                    FROM combined
                    ORDER BY at DESC, sort_id DESC
                    LIMIT :lim OFFSET :off
                    """
                ),
                {"uid": user.id, "now": now, "lim": limit + 1, "off": offset},
            )
            .mappings()
            .all()
        )
        return {
            "items": [
                {
                    "at": r["at"].isoformat(),
                    "last_seen_at": r["last_seen_at"].isoformat(),
                    "client": r["client"],
                    "device_label": r["device_label"],
                    "ip_address": r["ip_address"],
                    "success": bool(r["success"]),
                    "failure_reason": r["failure_reason"],
                    "active": bool(r["active"]),
                }
                for r in rows[:limit]
            ],
            "next_cursor": _encode_offset_cursor(offset + limit) if len(rows) > limit else None,
        }

    def unit_audit_log(
        self,
        scope: DataScope,
        *,
        group: str | None = None,
        from_date: date | None = None,
        to_date: date | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        """Nhật ký tài khoản, thiết bị, phiên của riêng đơn vị; riêng USER_UPDATE chỉ trả thêm vai trò trước/sau."""
        if scope.company_id is None:
            raise not_found("Đơn vị")
        offset = _decode_offset_cursor(cursor)
        clauses = [_UNIT_AUDIT_BASE_WHERE]
        params: dict[str, Any] = {"cid": scope.company_id, "lim": limit + 1, "off": offset}
        if group and group in _UNIT_AUDIT_GROUP_ENTITY:
            clauses.append("a.entity = :group_entity")
            params["group_entity"] = _UNIT_AUDIT_GROUP_ENTITY[group]
        tz = ZoneInfo(get_settings().business_timezone)
        if from_date is not None:
            clauses.append("a.at >= :from_ts")
            params["from_ts"] = datetime.combine(from_date, time.min, tzinfo=tz)
        if to_date is not None:
            clauses.append("a.at < :to_ts")
            params["to_ts"] = datetime.combine(to_date + timedelta(days=1), time.min, tzinfo=tz)
        sql = f"{_UNIT_AUDIT_SELECT} WHERE {' AND '.join(clauses)} ORDER BY a.at DESC, a.id LIMIT :lim OFFSET :off"
        rows = self.db.execute(text(sql), params).mappings().all()
        items: list[dict[str, Any]] = []
        for r in rows[:limit]:
            item: dict[str, Any] = {
                "id": str(r["id"]),
                "at": r["at"].isoformat(),
                "action": r["action"],
                "entity": r["entity"],
                "actor_name": r["actor_name"],
                "target_name": r["target_name"],
                "reason": r["reason"],
                "reference": r["reference"],
            }
            if r["action"] == "USER_UPDATE":
                item["roles_before"] = _extract_staff_roles(r["before_data"])
                item["roles_after"] = _extract_staff_roles(r["after_data"])
            else:
                item["roles_before"] = None
                item["roles_after"] = None
            items.append(item)
        return {
            "items": items,
            "next_cursor": _encode_offset_cursor(offset + limit) if len(rows) > limit else None,
        }

    def _check_activation_rate_limit(self, user_id: uuid.UUID) -> None:
        now = datetime.now(timezone.utc)
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT at FROM audit_logs
                    WHERE entity = 'users'
                      AND entity_id = :uid
                      AND action = 'USER_PASSWORD_RESET_LINK'
                      AND at >= :since
                    ORDER BY at DESC
                    """
                ),
                {"uid": user_id, "since": now - timedelta(hours=1)},
            )
            .scalars()
            .all()
        )
        if rows:
            elapsed = (now - rows[0]).total_seconds()
            if elapsed < ACTIVATION_COOLDOWN_SECONDS:
                retry_after = max(1, int(ACTIVATION_COOLDOWN_SECONDS - elapsed))
                raise ProblemException(
                    status=429,
                    code="RATE_LIMITED",
                    title="Gửi quá nhanh",
                    detail=f"Vui lòng chờ {retry_after} giây trước khi gửi lại.",
                    extensions={"retry_after": retry_after},
                )
        if len(rows) >= ACTIVATION_HOURLY_LIMIT:
            oldest = rows[-1]
            retry_after = max(1, int(3600 - (now - oldest).total_seconds()))
            raise ProblemException(
                status=429,
                code="RATE_LIMITED",
                title="Quá số lần gửi trong giờ",
                detail=f"Chỉ được gửi tối đa {ACTIVATION_HOURLY_LIMIT} lần trong 1 giờ.",
                extensions={"retry_after": retry_after},
            )

    def send_password_reset_link(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        is_it = scope.has_role("IT") and not scope.has_role("ADMIN")
        if is_it:
            assert_unit_staff(scope, user)
        if user.status == "DELETED" or (not is_it and user.status == "PENDING"):
            raise ProblemException(
                status=409,
                code="USER_NOT_ACTIVE",
                title="Tài khoản không ở trạng thái phù hợp",
                detail="Không thể gửi liên kết đặt lại mật khẩu cho tài khoản này.",
            )
        self._check_activation_rate_limit(user.id)
        self.identity_svc._create_otp(phone=user.phone, purpose="RESET_PASSWORD", user_id=user.id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_PASSWORD_RESET_LINK",
            entity="users",
            entity_id=user.id,
        )
        return {"status": "sent"}

    def resend_staff_activation(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        assert_unit_staff(scope, user)
        if user.status != "PENDING":
            raise ProblemException(
                status=409,
                code="USER_NOT_PENDING",
                title="Không ở trạng thái chờ kích hoạt",
                detail="Chỉ gửi lại kích hoạt cho tài khoản nhân viên đang chờ kích hoạt (PENDING).",
            )
        self._check_activation_rate_limit(user.id)
        otp = self.identity_svc._create_otp(phone=user.phone, purpose="RESET_PASSWORD", user_id=user.id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_PASSWORD_RESET_LINK",
            entity="users",
            entity_id=user.id,
            reason="Gửi lại kích hoạt tài khoản chờ kích hoạt",
            after={"kind": "RESEND_ACTIVATION"},
        )
        return {
            "status": "sent",
            "expires_in": int(otp["expires_in"]),
            "resend_after": ACTIVATION_COOLDOWN_SECONDS,
        }

    def reject_phone_change(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        user, _ = self.identity_svc._phone_change_target(scope, user_id, answering=True)
        if not user.pending_phone:
            raise ProblemException(
                status=400,
                code="NO_PENDING_PHONE",
                title="Không có yêu cầu đổi số",
                detail="Tài khoản không có số điện thoại chờ xác nhận.",
            )
        old_pending = user.pending_phone
        self.repo.update_user_fields(
            user.id,
            {"pending_phone": None, "pending_phone_by": None, "pending_phone_requested_at": None},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_PHONE_CHANGE_REJECT",
            entity="users",
            entity_id=user.id,
            before={"pending_phone": mask_phone(old_pending)},
            reason=reason,
        )
        updated = self.repo.get_user_by_id_raw(user.id)
        assert updated is not None
        return self._enrich_user(updated)

    def get_offboard_check(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        assert_unit_staff(scope, user)
        assert_company_access(scope, user.company_id, "Tài khoản")

        open_shift = self.db.execute(
            text("SELECT 1 FROM shifts WHERE user_id = :uid AND status = 'OPEN' LIMIT 1"),
            {"uid": user.id},
        ).scalar()
        pending_recon = self.db.execute(
            text(
                "SELECT 1 FROM shifts WHERE user_id = :uid "
                "AND (status = 'CLOSED' OR (status = 'DISCREPANCY' AND resolved_by IS NULL)) LIMIT 1"
            ),
            {"uid": user.id},
        ).scalar()
        pos_session = self.db.execute(
            text(
                """
                SELECT 1 FROM sessions
                WHERE user_id = :uid AND client IN ('pos', 'counter')
                  AND revoked_at IS NULL AND expires_at > now()
                LIMIT 1
                """
            ),
            {"uid": user.id},
        ).scalar()

        conditions = [
            {
                "code": "NO_OPEN_SHIFT",
                "ok": not bool(open_shift),
                "detail": "Nhân viên còn ca đang mở." if open_shift else None,
            },
            {
                "code": "SHIFTS_SETTLED",
                "ok": not bool(pending_recon),
                "detail": "Còn ca chưa đối soát xong hoặc lệch tiền chưa xử lý." if pending_recon else None,
            },
            {
                "code": "SIGNED_OUT_OF_DEVICES",
                "ok": not bool(pos_session),
                "detail": "Còn phiên mở trên POS hoặc máy quầy." if pos_session else None,
            },
        ]
        return {
            "can_offboard": all(c["ok"] for c in conditions),
            "conditions": conditions,
        }

    def list_sessions_enriched(
        self,
        scope: DataScope,
        *,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        all_sessions = self.repo.list_active_sessions(scope)
        count_by_user: dict[uuid.UUID, int] = {}
        for s in all_sessions:
            count_by_user[s.user_id] = count_by_user.get(s.user_id, 0) + 1

        offset = _decode_offset_cursor(cursor)
        page_sessions = all_sessions[offset : offset + limit]
        has_more = len(all_sessions) > offset + limit

        items: list[dict[str, Any]] = []
        for s in page_sessions:
            u = self.repo.get_user_by_id_raw(s.user_id)
            if not u:
                continue
            company_name = None
            if u.company_id:
                company_name = self.db.execute(
                    text("SELECT name FROM transport_companies WHERE id = :cid"),
                    {"cid": u.company_id},
                ).scalar_one_or_none()
            shift_match = None
            if s.client in {"pos", "counter"}:
                sh = (
                    self.db.execute(
                        text(
                            """
                            SELECT sa.start_at, sa.counter_location, r.ref AS route_ref
                            FROM shift_assignments sa
                            LEFT JOIN routes r ON r.id = sa.route_id
                            WHERE sa.user_id = :uid
                              AND sa.work_date = CURRENT_DATE
                              AND sa.status IN ('PUBLISHED', 'OPEN')
                            ORDER BY sa.start_at ASC
                            LIMIT 1
                            """
                        ),
                        {"uid": u.id},
                    )
                    .mappings()
                    .first()
                )
                if sh:
                    shift_match = {
                        "start_at": sh["start_at"].isoformat(),
                        "route_ref": sh["route_ref"],
                        "counter_location": sh["counter_location"],
                    }
            items.append(
                {
                    "session_id": str(s.id),
                    "user_id": str(u.id),
                    "full_name": u.full_name,
                    "phone_masked": mask_phone(u.phone),
                    "roles": [{"role": r.role, "scope": r.scope} for r in u.roles],
                    "company_id": str(u.company_id) if u.company_id else None,
                    "company_name": company_name,
                    "client": s.client,
                    "device_label": s.device_label,
                    "created_at": s.created_at.isoformat(),
                    "last_seen_at": s.last_seen_at.isoformat(),
                    "expires_at": s.expires_at.isoformat(),
                    "multi_device": count_by_user.get(s.user_id, 0) >= 2,
                    "is_current": s.id == scope.session_id,
                    "shift_match": shift_match,
                }
            )
        return {
            "items": items,
            "next_cursor": _encode_offset_cursor(offset + limit) if has_more else None,
        }
