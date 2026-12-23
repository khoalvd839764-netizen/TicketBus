from __future__ import annotations

import base64
import json
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope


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
                SELECT st.*, u.full_name AS user_name, h.full_name AS handled_by_name, d.name AS device_name
                FROM support_tickets st
                JOIN users u ON u.id = st.user_id
                LEFT JOIN users h ON h.id = st.handled_by
                LEFT JOIN devices d ON d.id = st.device_id
                WHERE {' AND '.join(clauses)}
                ORDER BY st.during_shift DESC, st.created_at DESC
                LIMIT :lim OFFSET :off
                """
            ),
            params,
        ).mappings().all()
        return {
            "items": [self._serialize(dict(r)) for r in rows[:safe_limit]],
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def get_ticket(self, scope: DataScope, ticket_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text(
                """
                SELECT st.*, u.full_name AS user_name, h.full_name AS handled_by_name, d.name AS device_name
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
        return self._serialize(dict(row))

    def create_ticket(
        self,
        scope: DataScope,
        *,
        kind: str,
        description: str,
        device_id: uuid.UUID | None = None,
        for_user_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        target_uid = for_user_id or scope.user_id
        user = self.db.execute(
            text("SELECT id, company_id FROM users WHERE id = :id"), {"id": target_uid}
        ).mappings().first()
        if not user or not user["company_id"]:
            raise not_found("Nhân viên")
        assert_company_access(scope, user["company_id"], "Nhân viên")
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

        # Đổi số điện thoại: IT đặt WAITING_MANAGER + pending_phone; MANAGER:COMPANY xác nhận áp dụng
        if status == "WAITING_MANAGER" and new_phone:
            if "IT" not in scope.roles:
                raise ProblemException(
                    status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ IT đơn vị tạo đề nghị đổi số."
                )
            self.db.execute(
                text("UPDATE users SET pending_phone = :p, pending_phone_by = :by WHERE id = :u"),
                {"p": new_phone.strip(), "by": scope.user_id, "u": row["user_id"]},
            )
        elif row["status"] == "WAITING_MANAGER" and status == "RESOLVED":
            if "MANAGER:COMPANY" not in scope.roles and not scope.global_access:
                raise ProblemException(
                    status=403,
                    code="FORBIDDEN",
                    title="Cần Quản lý đơn vị xác nhận",
                    detail="Đổi số điện thoại phải được Quản lý đơn vị xác nhận.",
                )
            u = self.db.execute(
                text("SELECT pending_phone FROM users WHERE id = :u FOR UPDATE"), {"u": row["user_id"]}
            ).mappings().first()
            if u and u["pending_phone"]:
                self.db.execute(
                    text("UPDATE users SET phone = :p, pending_phone = NULL, pending_phone_by = NULL WHERE id = :u"),
                    {"p": u["pending_phone"], "u": row["user_id"]},
                )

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
