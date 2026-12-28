"""Trao đổi giữa IT đơn vị và người gửi trong một yêu cầu hỗ trợ; chỉ thêm."""

from __future__ import annotations

import json
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.attachments import (
    ENTITY_TICKET_MESSAGE,
    list_attachments_map,
    save_attachments,
)
from app.core.audit import write_audit_log
from app.core.errors import ProblemException

MAX_MESSAGES = 100


def list_messages(db: Session, ticket_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[dict[str, Any]]]:
    found: dict[uuid.UUID, list[dict[str, Any]]] = {t: [] for t in ticket_ids}
    if not ticket_ids:
        return found
    rows = db.execute(
        text(
            "SELECT m.*, u.full_name AS author_name FROM support_ticket_messages m JOIN users u ON u.id = m.author_id"
            " WHERE m.ticket_id = ANY(:ids) ORDER BY m.created_at, m.id"
        ),
        {"ids": ticket_ids},
    ).mappings().all()
    att_map = list_attachments_map(db, ENTITY_TICKET_MESSAGE, [m["id"] for m in rows])
    for m in rows:
        found[m["ticket_id"]].append(
            {
                "id": str(m["id"]),
                "author_name": m["author_name"],
                "from_it": m["from_it"],
                "body": m["body"],
                "created_at": m["created_at"].isoformat(),
                "attachments": att_map[m["id"]],
            }
        )
    return found


def add_message(
    db: Session,
    *,
    ticket: Any,
    author_id: uuid.UUID,
    from_it: bool,
    body: str,
    images_base64: list[str] | None = None,
) -> uuid.UUID:
    """Người gọi đã kiểm quyền và khóa dòng yêu cầu."""
    if ticket["status"] == "RESOLVED":
        raise ProblemException(
            status=409,
            code="INVALID_STATUS",
            title="Yêu cầu đã xong",
            detail="Yêu cầu đã xử lý xong; hãy mở lại hoặc gửi yêu cầu mới.",
        )
    clean = body.strip()
    if len(clean) < 3:
        raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu nội dung", detail="Nhập ít nhất 3 ký tự.")
    count = db.execute(
        text("SELECT count(*) FROM support_ticket_messages WHERE ticket_id = :t"), {"t": ticket["id"]}
    ).scalar_one()
    if count >= MAX_MESSAGES:
        raise ProblemException(
            status=422,
            code="VALIDATION_ERROR",
            title="Trao đổi quá dài",
            detail="Yêu cầu này đã quá dài, hãy gửi yêu cầu mới.",
        )
    msg_id = uuid.uuid4()
    db.execute(
        text(
            "INSERT INTO support_ticket_messages (id, ticket_id, author_id, from_it, body)"
            " VALUES (:id, :t, :a, :it, :b)"
        ),
        {"id": msg_id, "t": ticket["id"], "a": author_id, "it": from_it, "b": clean},
    )
    if images_base64:
        save_attachments(
            db,
            entity_type=ENTITY_TICKET_MESSAGE,
            entity_id=msg_id,
            uploaded_by=author_id,
            images_base64=images_base64,
        )
    if from_it:
        is_flag = ticket.get("review_flag_id") is not None
        notif_data: dict[str, Any] = {
            "ticket_id": str(ticket["id"]),
            "audience": "CENTER_CARE" if is_flag else "STAFF",
        }
        if is_flag:
            notif_data["review_flag_id"] = str(ticket["review_flag_id"])
        db.execute(
            text(
                "INSERT INTO notifications (id, user_id, kind, title, body, data)"
                " VALUES (:id, :u, 'SUPPORT_QUESTION', 'IT đơn vị hỏi lại', :body, CAST(:data AS jsonb))"
            ),
            {
                "id": uuid.uuid4(),
                "u": ticket["user_id"],
                "body": clean,
                "data": json.dumps(notif_data),
            },
        )
    elif author_id != ticket["user_id"] and ticket["status"] == "WAITING_MANAGER":
        db.execute(
            text(
                "INSERT INTO notifications (id, user_id, kind, title, body, data)"
                " VALUES (:id, :u, 'SUPPORT_QUESTION', 'Quản lý đơn vị trả lời yêu cầu', :body, CAST(:data AS jsonb))"
            ),
            {
                "id": uuid.uuid4(),
                "u": ticket["user_id"],
                "body": clean,
                "data": json.dumps({"ticket_id": str(ticket["id"]), "audience": "STAFF"}),
            },
        )
    write_audit_log(
        db,
        actor_id=author_id,
        action="SUPPORT_TICKET_MESSAGE",
        entity="SUPPORT_TICKET",
        entity_id=ticket["id"],
        reference=str(ticket["id"]),
    )
    return msg_id
