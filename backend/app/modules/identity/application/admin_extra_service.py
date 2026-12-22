from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.errors import ProblemException
from app.core.rbac import (
    assert_company_access,
    ensure_min_active_admins,
    forbid_self_action,
    not_found,
    validate_role_combination,
)
from app.core.security import DataScope, RoleGrant, mask_phone
from app.modules.identity.application.service import (
    IdentityService,
    assert_unit_staff,
    serialize_user,
)
from app.modules.identity.domain.models import UserEntity, UserRoleEntity
from app.modules.identity.infrastructure.repository import IdentityRepository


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


class AdminExtraService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = IdentityRepository(db)
        self.identity_svc = IdentityService(db)

    def _enrich_user(self, user: UserEntity) -> dict[str, Any]:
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
        if is_staff:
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
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        where, params = self.repo._visible_users(scope)
        clauses = [where]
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
        items = [self._enrich_user(self.repo._row_to_user(r)) for r in page_rows]
        next_cursor = _encode_offset_cursor(offset + limit) if has_more else None
        return {"items": items, "next_cursor": next_cursor}

    def get_user_enriched(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        return self._enrich_user(user)

    def update_user(
        self,
        scope: DataScope,
        *,
        user_id: uuid.UUID,
        full_name: str | None = None,
        roles: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        forbid_self_action(scope.user_id, user_id, "sửa vai trò")
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")

        is_it = scope.has_role("IT") and not scope.has_role("ADMIN")
        if is_it:
            assert_unit_staff(scope, user)  # kể cả khi chỉ đổi tên
        # Đang chờ Admin thứ hai thì không sửa gì, kẻo người xác nhận duyệt thứ khác bản đã đề nghị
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
                central = {("ADMIN", None), ("MANAGER", "CENTER")}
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
                # Thêm quyền toàn hệ thống: chờ Admin KHÁC xác nhận, như khi tạo mới
                if (new - old) & central:
                    fields.update(status="PENDING", created_by=scope.user_id, approved_by=None)
                    revoke_sessions = True
            self.db.execute(
                text("DELETE FROM user_roles WHERE user_id = :uid AND role <> 'PASSENGER'"),
                {"uid": user.id},
            )
            self.repo.add_roles(user.id, [UserRoleEntity(role=g.role, scope=g.scope) for g in grants])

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
        return self._enrich_user(updated)

    def send_password_reset_link(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        if scope.has_role("IT") and not scope.has_role("ADMIN"):
            assert_unit_staff(scope, user)
        self.identity_svc._create_otp(phone=user.phone, purpose="RESET_PASSWORD", user_id=user.id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="USER_PASSWORD_RESET_LINK",
            entity="users",
            entity_id=user.id,
        )
        return {"status": "sent"}

    def reject_phone_change(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        user = self.repo.get_user_by_id(scope, user_id)
        if not user:
            raise not_found("Tài khoản")
        assert_unit_staff(scope, user)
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
