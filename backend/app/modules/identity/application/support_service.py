from __future__ import annotations

import base64
import json
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import audit_reference, write_audit_log
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope
from app.modules.identity.application.admin_extra_service import AdminExtraService
from app.modules.identity.application.device_service import DeviceService
from app.modules.identity.application.service import IdentityService, mask_phone
from app.modules.identity.application.ticket_messages import add_message, list_messages

# Máy liên quan tới yêu cầu: máy ghi trên yêu cầu, máy người gửi đăng ký hoặc từng đăng nhập
_RELATED_DEVICES = """
    SELECT d.id, d.name, d.kind, d.status, d.pairing_code, d.enrolled_at
    FROM devices d
    WHERE d.company_id = :cid AND d.kind IN ('POS', 'EXIT_READER', 'COUNTER')
      AND (d.id = :did OR d.enrolled_by_user_id = :uid
           OR EXISTS (SELECT 1 FROM sessions s WHERE s.device_id = d.id AND s.user_id = :uid))
    ORDER BY (d.id = :did) DESC NULLS LAST, d.enrolled_at DESC, d.id
    LIMIT 10
"""


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(str(offset).encode("ascii")).decode("ascii")


def _decode_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        return max(0, int(base64.urlsafe_b64decode(cursor.encode("ascii")).decode("ascii")))
    except Exception as exc:
        raise ProblemException(
            status=422, code="VALIDATION_ERROR", title="cursor không hợp lệ", detail="cursor sai định dạng."
        ) from exc


class SupportTicketService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def _serialize(self, r: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(r["id"]),
            "user_id": str(r["user_id"]),
            "user_name": r.get("user_name"),
            "company_id": str(r["company_id"]),
            "device_id": str(r["device_id"]) if r.get("device_id") else None,
            "device_name": r.get("device_name"),
            "kind": r["kind"],
            "description": r["description"],
            "during_shift": bool(r["during_shift"]),
            "status": r["status"],
            "handled_by": str(r["handled_by"]) if r.get("handled_by") else None,
            "handled_by_name": r.get("handled_by_name"),
            "resolution": r.get("resolution"),
            # Quản lý cần thấy số mới trước khi xác nhận
            "pending_phone": mask_phone(r["pending_phone"])
            if r["status"] == "WAITING_MANAGER" and r.get("pending_phone")
            else None,
            "created_at": r["created_at"].isoformat(),
            "resolved_at": r["resolved_at"].isoformat() if r.get("resolved_at") else None,
        }

    def list_tickets(
        self,
        scope: DataScope,
        *,
        status: str | None = None,
        company_id: uuid.UUID | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        cid = company_id if scope.global_access else scope.company_id
        clauses = ["1=1"]
        params: dict[str, Any] = {"lim": safe_limit + 1, "off": offset}
        if cid:
            clauses.append("st.company_id = :cid")
            params["cid"] = cid
        if status:
            clauses.append("st.status = :st")
            params["st"] = status
        rows = self.db.execute(
            text(
                f"""
                SELECT st.*, u.full_name AS user_name, u.pending_phone, h.full_name AS handled_by_name, d.name AS device_name
                FROM support_tickets st
                JOIN users u ON u.id = st.user_id
                LEFT JOIN users h ON h.id = st.handled_by
                LEFT JOIN devices d ON d.id = st.device_id
                WHERE {' AND '.join(clauses)}
                ORDER BY (st.status = 'RESOLVED'), st.during_shift DESC, st.created_at DESC, st.id
                LIMIT :lim OFFSET :off
                """
            ),
            params,
        ).mappings().all()
        messages = list_messages(self.db, [r["id"] for r in rows[:safe_limit]])
        return {
            "items": [{**self._serialize(dict(r)), "messages": messages[r["id"]]} for r in rows[:safe_limit]],
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def get_ticket(self, scope: DataScope, ticket_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text(
                """
                SELECT st.*, u.full_name AS user_name, u.pending_phone, h.full_name AS handled_by_name, d.name AS device_name
                FROM support_tickets st
                JOIN users u ON u.id = st.user_id
                LEFT JOIN users h ON h.id = st.handled_by
                LEFT JOIN devices d ON d.id = st.device_id
                WHERE st.id = :id
                """
            ),
            {"id": ticket_id},
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu hỗ trợ")
        assert_company_access(scope, row["company_id"], "Yêu cầu hỗ trợ")
        result = self._serialize(dict(row))
        result["messages"] = list_messages(self.db, [row["id"]])[row["id"]]
        if scope.has_role("IT"):
            result["requester"] = self._requester(scope, row["user_id"])
            result["related_devices"] = self._related_devices(row)
        return result

    def _requester(self, scope: DataScope, user_id: uuid.UUID) -> dict[str, Any] | None:
        """Thông tin người gửi cho IT. None khi người gửi không còn là nhân viên IT được quản lý."""
        extra = AdminExtraService(self.db)
        try:
            last = extra.login_history(scope, user_id, limit=1)["items"]
        except ProblemException:
            return None
        user = extra.repo.get_user_by_id(scope, user_id)
        assert user is not None
        return {
            "user_id": str(user.id),
            "roles": [r.role for r in user.roles if r.role != "PASSENGER"],
            "phone_masked": mask_phone(user.phone),
            "status": user.status,
            "last_login_at": last[0]["at"] if last else None,
            "last_login_device": last[0]["device_label"] if last else None,
        }

    def _related_devices(self, ticket: Any) -> list[dict[str, Any]]:
        rows = self.db.execute(
            text(_RELATED_DEVICES),
            {"cid": ticket["company_id"], "did": ticket["device_id"], "uid": ticket["user_id"]},
        ).mappings().all()
        return [
            {
                "id": str(d["id"]),
                "name": d["name"],
                "kind": d["kind"],
                "status": d["status"],
                "pairing_code": d["pairing_code"] if d["status"] == "PENDING" else None,
            }
            for d in rows
        ]

    def run_action(
        self,
        scope: DataScope,
        ticket_id: uuid.UUID,
        *,
        action: str,
        device_id: uuid.UUID | None = None,
        reason: str | None = None,
        name: str | None = None,
    ) -> dict[str, Any]:
        """IT xử lý ngay trong yêu cầu. Quyền do chính service của từng thao tác kiểm."""
        row = self.db.execute(
            text("SELECT * FROM support_tickets WHERE id = :id FOR UPDATE"), {"id": ticket_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu hỗ trợ")
        assert_company_access(scope, row["company_id"], "Yêu cầu hỗ trợ")
        if row["status"] != "IN_PROGRESS":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Chưa xử lý được",
                detail="Chỉ thao tác được khi yêu cầu đang xử lý; nhận yêu cầu trước.",
            )
        note = (reason or "").strip()
        is_device_action = action in ("APPROVE_DEVICE", "REVOKE_DEVICE")
        if is_device_action and str(device_id) not in {d["id"] for d in self._related_devices(row)}:
            raise not_found("Thiết bị")

        with audit_reference(str(ticket_id)):
            if action == "SEND_RESET_LINK":
                AdminExtraService(self.db).send_password_reset_link(scope, row["user_id"])
            elif action == "UNLOCK":
                IdentityService(self.db).unlock_user(scope, row["user_id"], note or f"Yêu cầu hỗ trợ {ticket_id}")
            elif action == "APPROVE_DEVICE":
                outcome = DeviceService(self.db).approve_devices(
                    scope, items=[{"device_id": str(device_id), "name": (name or "").strip()}]
                )["results"][0]
                if not outcome["ok"]:
                    raise ProblemException(
                        status=409,
                        code=outcome["error_code"],
                        title="Không duyệt được máy",
                        detail="Máy không ở trạng thái chờ duyệt hoặc yêu cầu đăng ký đã hết hạn.",
                    )
            else:
                DeviceService(self.db).revoke_device(scope, device_id=device_id, reason=note)
        self.db.commit()
        return self.get_ticket(scope, ticket_id)

    def post_message(self, scope: DataScope, ticket_id: uuid.UUID, body: str) -> dict[str, Any]:
        """IT hỏi lại; Quản lý đơn vị trả lời yêu cầu do chính mình gửi (kể cả gửi hộ)."""
        row = self.db.execute(
            text("SELECT * FROM support_tickets WHERE id = :id FOR UPDATE"), {"id": ticket_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu hỗ trợ")
        assert_company_access(scope, row["company_id"], "Yêu cầu hỗ trợ")
        from_it = scope.has_role("IT")
        if not from_it and row["user_id"] != scope.user_id and not self._created_by(ticket_id, scope.user_id):
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Không có quyền",
                detail="Chỉ IT đơn vị và người gửi trao đổi trong yêu cầu.",
            )
        add_message(self.db, ticket=row, author_id=scope.user_id, from_it=from_it, body=body)
        self.db.commit()
        return self.get_ticket(scope, ticket_id)

    def _created_by(self, ticket_id: uuid.UUID, user_id: uuid.UUID) -> bool:
        return bool(
            self.db.execute(
                text(
                    "SELECT 1 FROM audit_logs WHERE action = 'SUPPORT_TICKET_CREATE' AND entity_id = :t"
                    " AND actor_id = :u"
                ),
                {"t": ticket_id, "u": user_id},
            ).first()
        )

    def create_ticket(
        self,
        scope: DataScope,
        *,
        kind: str,
        description: str,
        device_id: uuid.UUID | None = None,
        for_user_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        is_it = scope.has_role("IT") and not scope.has_role("MANAGER:COMPANY")
        if is_it:
            if not for_user_id:
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Thiếu nhân viên",
                    detail="IT đơn vị bắt buộc chọn nhân viên trong đơn vị khi ghi nhận sự cố hộ.",
                )
            if for_user_id == scope.user_id:
                raise ProblemException(
                    status=403,
                    code="SELF_ACTION_FORBIDDEN",
                    title="Không được ghi cho chính mình",
                    detail="IT đơn vị chỉ ghi nhận sự cố hộ nhân viên trong đơn vị.",
                )
        target_uid = for_user_id or scope.user_id
        user = self.db.execute(
            text("SELECT id, company_id FROM users WHERE id = :id"), {"id": target_uid}
        ).mappings().first()
        if not user or not user["company_id"]:
            raise not_found("Nhân viên")
        assert_company_access(scope, user["company_id"], "Nhân viên")
        if is_it:
            roles = {
                r[0]
                for r in self.db.execute(
                    text("SELECT role FROM user_roles WHERE user_id = :id"), {"id": target_uid}
                ).all()
            }
            if not (roles & {"CREW", "CASHIER"}) or not (roles <= {"CREW", "CASHIER", "PASSENGER"}):
                raise ProblemException(
                    status=403,
                    code="IT_ROLE_LIMIT",
                    title="Vượt quyền IT",
                    detail="IT đơn vị chỉ ghi nhận sự cố hộ nhân viên xe và thu ngân trong đơn vị.",
                )
        if device_id:
            dev = self.db.execute(
                text("SELECT company_id FROM devices WHERE id = :id"), {"id": device_id}
            ).mappings().first()
            if not dev:
                raise not_found("Thiết bị")
            assert_company_access(scope, dev["company_id"], "Thiết bị")
        during = bool(
            self.db.execute(
                text("SELECT 1 FROM shifts WHERE user_id = :u AND status = 'OPEN' LIMIT 1"),
                {"u": target_uid},
            ).first()
        )
        tid = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO support_tickets (id, user_id, company_id, device_id, kind, description, during_shift, status)
                VALUES (:id, :u, :c, :d, :k, :desc, :ds, 'OPEN')
                """
            ),
            {
                "id": tid,
                "u": target_uid,
                "c": user["company_id"],
                "d": device_id,
                "k": kind,
                "desc": description.strip(),
                "ds": during,
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SUPPORT_TICKET_CREATE",
            entity="SUPPORT_TICKET",
            entity_id=tid,
            after={"kind": kind, "during_shift": during},
            reference=str(tid),
        )
        self.db.commit()
        return self.get_ticket(scope, tid)

    def update_ticket(
        self,
        scope: DataScope,
        ticket_id: uuid.UUID,
        *,
        status: str,
        resolution: str | None = None,
        new_phone: str | None = None,
    ) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM support_tickets WHERE id = :id FOR UPDATE"), {"id": ticket_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu hỗ trợ")
        assert_company_access(scope, row["company_id"], "Yêu cầu hỗ trợ")

        if status == "RESOLVED" and not (resolution and resolution.strip()):
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu cách xử lý", detail="Bắt buộc ghi cách xử lý khi hoàn tất."
            )

        if row["status"] == "RESOLVED":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Yêu cầu đã xong",
                detail="Yêu cầu đã xử lý xong; người gửi mở lại hoặc gửi yêu cầu mới.",
            )
        is_it = scope.has_role("IT")
        if not is_it and not (row["status"] == "WAITING_MANAGER" and status == "RESOLVED"):
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Không có quyền",
                detail="Quản lý đơn vị chỉ xác nhận đổi số; IT đơn vị xử lý yêu cầu.",
            )

        target = self.db.execute(
            text(
                """
                SELECT u.pending_phone, EXISTS (
                    SELECT 1 FROM user_roles r
                    WHERE r.user_id = u.id AND r.role NOT IN ('CREW', 'CASHIER', 'PASSENGER')
                ) AS is_manager
                FROM users u WHERE u.id = :u FOR UPDATE OF u
                """
            ),
            {"u": row["user_id"]},
        ).mappings().one()
        # Đổi số đi qua cùng luồng với màn Nhân viên, để không lách được kiểm vai trò, trùng số và người duyệt
        if status == "WAITING_MANAGER":
            if not (new_phone and new_phone.strip()):
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Thiếu số điện thoại mới",
                    detail="Chỉ chuyển Quản lý khi đổi số điện thoại; nhập số mới trước.",
                )
            if target["is_manager"]:
                raise ProblemException(
                    status=403,
                    code="IT_ROLE_LIMIT",
                    title="Vượt quyền IT",
                    detail="IT đơn vị chỉ đổi số cho nhân viên xe và thu ngân.",
                )
            IdentityService(self.db).request_phone_change(
                scope, row["user_id"], new_phone.strip(), f"Yêu cầu hỗ trợ {ticket_id}"
            )
        elif row["status"] == "WAITING_MANAGER" and target["pending_phone"]:
            if status != "RESOLVED":
                raise ProblemException(
                    status=409,
                    code="PHONE_CHANGE_PENDING",
                    title="Đang chờ Quản lý đơn vị",
                    detail="Quản lý đơn vị phải xác nhận hoặc từ chối đổi số trước.",
                )
            if is_it:
                raise ProblemException(
                    status=403,
                    code="FORBIDDEN",
                    title="Cần Quản lý đơn vị xác nhận",
                    detail="Đổi số điện thoại phải được Quản lý đơn vị xác nhận.",
                )
            IdentityService(self.db).confirm_phone_change(scope, row["user_id"])

        self.db.execute(
            text(
                """
                UPDATE support_tickets
                SET status = :st,
                    handled_by = :hb,
                    resolution = COALESCE(:res, resolution),
                    resolved_at = CASE WHEN :st = 'RESOLVED' THEN now() ELSE resolved_at END
                WHERE id = :id
                """
            ),
            {
                "id": ticket_id,
                "st": status,
                "hb": scope.user_id,
                "res": resolution.strip() if resolution else None,
            },
        )
        if status == "RESOLVED":
            self.db.execute(
                text(
                    """
                    INSERT INTO notifications (id, user_id, kind, title, body, data)
                    VALUES (:id, :u, 'SUPPORT_RESOLVED', 'Yêu cầu hỗ trợ đã xử lý', :body, CAST(:data AS jsonb))
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "u": row["user_id"],
                    "body": resolution.strip() if resolution else "Yêu cầu hỗ trợ của bạn đã hoàn tất.",
                    "data": json.dumps({"ticket_id": str(ticket_id), "audience": "STAFF"}),
                },
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action=f"SUPPORT_TICKET_{status}",
            entity="SUPPORT_TICKET",
            entity_id=ticket_id,
            before={"status": row["status"]},
            after={"status": status, "resolution": resolution},
            reference=str(ticket_id),
        )
        self.db.commit()
        return self.get_ticket(scope, ticket_id)
