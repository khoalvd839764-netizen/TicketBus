"""Phản ánh dịch vụ (docs/04-functions/service-feedback.md). Tách khỏi khiếu nại trừ tiền."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope, mask_phone
from app.modules.reporting.domain.feedback_models import CreateFeedbackBody

MAX_AGE = timedelta(days=30)
DAILY_LIMIT = 5

# Đơn vị khai thác tuyến vào ngày xảy ra: theo hợp đồng, không có hợp đồng thì theo tuyến
_COMPANY_ON = text(
    """
    SELECT COALESCE(
        (SELECT cc.company_id FROM contract_routes cr JOIN company_contracts cc ON cc.id = cr.contract_id
         WHERE cr.route_id = r.id AND cr.valid_from <= d.day AND cr.valid_to >= d.day
           AND cc.starts_on <= d.day AND cc.ends_on >= d.day
         ORDER BY cr.valid_from DESC LIMIT 1),
        r.company_id)
    FROM routes r, (SELECT (CAST(:at AS timestamptz) AT TIME ZONE :tz)::date AS day) d
    WHERE r.id = :route
    """
)

_SELECT = """
    SELECT f.*, r.ref AS route_ref, r.name AS route_name, c.name AS company_name,
           u.full_name, u.phone
    FROM service_feedback f
    JOIN routes r ON r.id = f.route_id
    JOIN transport_companies c ON c.id = f.company_id
    JOIN users u ON u.id = f.user_id
"""


def _short_name(full_name: str | None) -> str:
    parts = (full_name or "").split()
    if not parts:
        return "Khách hàng"
    return parts[0] if len(parts) == 1 else f"{parts[0][0]}. {parts[-1]}"


def _view(row: Any) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "number": int(row["number"]),
        "kind": row["kind"],
        "route": {"id": str(row["route_id"]), "ref": row["route_ref"], "name": row["route_name"]},
        "company_name": row["company_name"],
        "vehicle_plate": row["vehicle_plate"],
        "occurred_at": row["occurred_at"].isoformat(),
        "description": row["description"],
        "status": row["status"],
        "reply": row["reply"],
        "replied_at": row["replied_at"].isoformat() if row["replied_at"] else None,
        "created_at": row["created_at"].isoformat(),
    }


def _staff_view(row: Any) -> dict[str, Any]:
    return {**_view(row), "passenger_name": _short_name(row["full_name"]), "phone_masked": mask_phone(row["phone"])}


class FeedbackService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def _one(self, feedback_id: uuid.UUID) -> Any:
        return self.db.execute(text(_SELECT + " WHERE f.id = :id"), {"id": feedback_id}).mappings().first()

    # ---------- App Hành khách ----------
    def create(self, scope: DataScope, body: CreateFeedbackBody) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        if body.occurred_at > now + timedelta(minutes=5) or body.occurred_at < now - MAX_AGE:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thời điểm không hợp lệ",
                detail="Chỉ phản ánh việc xảy ra trong 30 ngày gần đây.",
            )
        description = body.description.strip()
        if not description:
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu mô tả", detail="Vui lòng mô tả sự việc.")
        company_id = self.db.execute(
            _COMPANY_ON, {"route": body.route_id, "at": body.occurred_at, "tz": get_settings().business_timezone}
        ).scalar_one_or_none()
        if company_id is None:
            raise not_found("Tuyến")
        # Khóa theo khách để hai yêu cầu song song không cùng lọt giới hạn
        self.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"feedback:{scope.user_id}"})
        sent = self.db.execute(
            text("SELECT count(*) FROM service_feedback WHERE user_id = :u AND created_at > now() - interval '1 day'"),
            {"u": scope.user_id},
        ).scalar_one()
        if sent >= DAILY_LIMIT:
            raise ProblemException(
                status=429,
                code="FEEDBACK_LIMIT",
                title="Gửi quá nhiều phản ánh",
                detail=f"Mỗi ngày gửi tối đa {DAILY_LIMIT} phản ánh.",
            )
        feedback_id = uuid.uuid4()
        self.db.execute(
            text(
                "INSERT INTO service_feedback (id, user_id, company_id, route_id, kind, vehicle_plate, occurred_at,"
                " description) VALUES (:id, :u, :c, :r, :k, :p, :at, :d)"
            ),
            {
                "id": feedback_id,
                "u": scope.user_id,
                "c": company_id,
                "r": body.route_id,
                "k": body.kind,
                "p": (body.vehicle_plate or "").strip().upper() or None,
                "at": body.occurred_at,
                "d": description,
            },
        )
        return _view(self._one(feedback_id))

    def list_mine(self, scope: DataScope) -> dict[str, Any]:
        rows = self.db.execute(
            text(_SELECT + " WHERE f.user_id = :u ORDER BY f.created_at DESC, f.id LIMIT 50"), {"u": scope.user_id}
        ).mappings().all()
        return {"items": [_view(r) for r in rows], "next_cursor": None}

    # ---------- Web Admin ----------
    def list_staff(self, scope: DataScope, *, status: str | None, offset: int, limit: int) -> dict[str, Any]:
        # global_access chỉ đúng với Trung tâm ở đây; Quản lý đơn vị bị lọc theo đơn vị của phiên
        company = None if scope.global_access else scope.company_id
        if company is None and not scope.global_access:
            return {"items": [], "next_cursor": None}
        rows = self.db.execute(
            text(
                _SELECT
                + " WHERE (CAST(:c AS uuid) IS NULL OR f.company_id = :c)"
                + " AND (CAST(:s AS text) IS NULL OR f.status = :s)"
                + " ORDER BY (f.status = 'ANSWERED'), f.created_at DESC, f.id LIMIT :lim OFFSET :off"
            ),
            {"c": company, "s": status, "lim": limit + 1, "off": offset},
        ).mappings().all()
        return {
            "items": [_staff_view(r) for r in rows[:limit]],
            "next_cursor": str(offset + limit) if len(rows) > limit else None,
        }

    def reply(self, scope: DataScope, feedback_id: uuid.UUID, reply: str) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT user_id, company_id, status, number FROM service_feedback WHERE id = :id FOR UPDATE"),
            {"id": feedback_id},
        ).mappings().first()
        if not row:
            raise not_found("Phản ánh")
        assert_company_access(scope, row["company_id"], "Phản ánh")
        if row["user_id"] == scope.user_id:
            raise ProblemException(
                status=403,
                code="SELF_ACTION_FORBIDDEN",
                title="Không được tự thao tác",
                detail="Không tự trả lời phản ánh của chính mình.",
            )
        if row["status"] != "OPEN":
            raise ProblemException(
                status=409, code="INVALID_STATUS", title="Đã trả lời", detail="Phản ánh này đã được trả lời."
            )
        clean = reply.strip()
        if not clean:
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu nội dung", detail="Nhập câu trả lời.")
        self.db.execute(
            text(
                "UPDATE service_feedback SET status = 'ANSWERED', reply = :r, replied_by = :by, replied_at = now()"
                " WHERE id = :id"
            ),
            {"r": clean, "by": scope.user_id, "id": feedback_id},
        )
        self.db.execute(
            text(
                "INSERT INTO notifications (id, user_id, kind, title, body, data)"
                " VALUES (:id, :u, 'FEEDBACK_REPLY', 'Phản ánh đã được trả lời', :body, CAST(:data AS jsonb))"
            ),
            {
                "id": uuid.uuid4(),
                "u": row["user_id"],
                "body": f"Phản ánh #{row['number']}: {clean}",
                "data": json.dumps({"feedback_id": str(feedback_id), "audience": "PASSENGER"}),
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="FEEDBACK_REPLY",
            entity="service_feedback",
            entity_id=feedback_id,
            after={"status": "ANSWERED"},
        )
        return _staff_view(self._one(feedback_id))
