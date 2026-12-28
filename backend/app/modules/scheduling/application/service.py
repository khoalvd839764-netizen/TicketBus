from __future__ import annotations

import base64
import uuid
from datetime import date, datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope
from app.modules.scheduling.domain.models import CreateAssignmentRequest
from app.modules.scheduling.infrastructure.repository import SchedulingRepository


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(str(offset).encode("ascii")).decode("ascii")


def _decode_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        return max(0, int(base64.urlsafe_b64decode(cursor.encode("ascii")).decode("ascii")))
    except Exception:
        return 0


def _serialize_admin_assignment(row: dict[str, Any]) -> dict[str, Any]:
    route = None
    if row.get("route_id"):
        route = {"id": str(row["route_id"]), "ref": row["route_ref"] or "", "name": row["route_name"] or ""}
    return {
        "id": str(row["id"]),
        "user_id": str(row["user_id"]) if row.get("user_id") else None,
        "user_name": row.get("user_name"),
        "role": row["role"],
        "duty": row.get("duty"),
        "pos_holder": bool(row.get("pos_holder", False)),
        "route": route,
        "vehicle_plate": row.get("vehicle_plate"),
        "counter_location": row.get("counter_location"),
        "start_at": row["start_at"].isoformat(),
        "end_at": row["end_at"].isoformat(),
        "status": row["status"],
    }


def serialize_pos_assignment(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "route": {
            "id": str(row["route_id"]) if row.get("route_id") else "",
            "ref": row.get("route_ref") or "",
            "name": row.get("route_name") or "",
        },
        "fare_mode": row.get("fare_mode") or "FLAT",
        "vehicle_plate": row.get("vehicle_plate") or "",
        "has_exit_reader": bool(row.get("has_exit_reader", False)),
        "duty": row.get("duty"),
        "start_at": row["start_at"].isoformat(),
        "end_at": row["end_at"].isoformat(),
        "planned_trip_count": None,
    }


class SchedulingService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = SchedulingRepository(db)
        self.settings = get_settings()

    def list_admin_assignments(
        self,
        scope: DataScope,
        *,
        week_start: date | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        offset = _decode_cursor(cursor)
        safe_limit = min(max(1, limit), 100)
        rows = self.repo.list_assignments(scope, week_start=week_start, limit=safe_limit + 1, offset=offset)
        return {
            "items": [_serialize_admin_assignment(r) for r in rows[:safe_limit]],
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def create_admin_assignment(self, scope: DataScope, body: CreateAssignmentRequest) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.business_timezone)
        start_utc = body.start_at if body.start_at.tzinfo else body.start_at.replace(tzinfo=timezone.utc)
        end_utc = body.end_at if body.end_at.tzinfo else body.end_at.replace(tzinfo=timezone.utc)
        if end_utc <= start_utc:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thời gian ca không hợp lệ",
                detail="Giờ kết thúc phải sau giờ bắt đầu.",
            )
        if end_utc <= datetime.now(timezone.utc):
            raise ProblemException(
                status=422,
                code="ASSIGNMENT_IN_PAST",
                title="Ca đã qua thời gian kết thúc",
                detail="Không thể tạo phân ca có giờ kết thúc đã qua.",
            )
        user = self.repo.get_user_basic(body.user_id)
        if not user:
            raise not_found("Nhân viên")
        assert_company_access(scope, user.get("company_id"), "Nhân viên")
        if user["status"] != "ACTIVE":
            raise ProblemException(
                status=409,
                code="USER_NOT_ACTIVE",
                title="Nhân viên không hoạt động",
                detail="Chỉ phân ca được cho tài khoản đang hoạt động.",
            )
        counter = (body.counter_location or "").strip() or None
        missing = None
        if not self.repo.user_has_role(body.user_id, body.role):
            missing = "Nhân viên không có vai trò được phân."
        elif body.role == "CREW" and body.route_id is None:
            missing = "Ca nhân viên xe phải có tuyến."
        elif body.role == "CREW" and not (body.vehicle_plate or "").strip():
            missing = "Ca nhân viên xe phải có biển số xe."
        elif body.role == "CASHIER" and counter is None:
            missing = "Ca thu ngân phải có vị trí quầy."
        if missing:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Dữ liệu phân ca không hợp lệ", detail=missing
            )
        if body.route_id is not None and not self.repo.route_exists(body.route_id):
            raise not_found("Tuyến")
        work_date = start_utc.astimezone(tz).date()
        # Dùng chung bộ kiểm ràng buộc cứng và mềm với điều độ (be09_service)
        from app.modules.scheduling.application.be09_service import Be09Service

        be09 = Be09Service(self.db)
        clean_plate = (body.vehicle_plate or "").strip() or None
        clean_override = body.override_reason.strip() if body.override_reason and body.override_reason.strip() else None
        duty = body.duty if body.role == "CREW" else None
        warnings = be09.validate_assignment_constraints(
            company_id=user["company_id"],
            user_id=body.user_id,
            role=body.role,
            duty=duty,
            route_id=body.route_id,
            vehicle_plate=clean_plate,
            work_date=work_date,
            start_at=start_utc,
            end_at=end_utc,
            override_reason=clean_override,
            overlap_code="SHIFT_CONFLICT",
        )
        try:
            with self.db.begin_nested():
                created = self.repo.insert_assignment(
                    assignment_id=uuid.uuid4(),
                    user_id=body.user_id,
                    company_id=user["company_id"],
                    role=body.role,
                    duty=duty,
                    pos_holder=body.pos_holder,
                    route_id=body.route_id,
                    vehicle_plate=clean_plate,
                    counter_location=counter,
                    work_date=work_date,
                    start_at=start_utc,
                    end_at=end_utc,
                    override_reason=clean_override,
                )
        except DBAPIError as exc:
            msg = str(exc.orig or exc)
            if "pos_holder" in msg or "shift_assignments" in msg:
                raise ProblemException(
                    status=409,
                    code="SHIFT_CONFLICT",
                    title="Trùng ca hoặc pos_holder",
                    detail="Xe đã có người giữ máy POS trong khung giờ này.",
                ) from exc
            raise
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="ASSIGNMENT_CREATE",
            entity="shift_assignments",
            entity_id=created["id"],
            after={
                "user_id": str(body.user_id),
                "role": body.role,
                "work_date": work_date.isoformat(),
                "warnings": warnings,
            },
            reason=clean_override,
        )
        res = _serialize_admin_assignment(created)
        res["warnings"] = warnings
        return res

    def cancel_admin_assignment(self, scope: DataScope, assignment_id: uuid.UUID) -> dict[str, Any]:
        self.repo.lock_assignment(assignment_id)
        row = self.repo.get_assignment_by_id(assignment_id)
        if not row:
            raise not_found("Phân ca")
        assert_company_access(scope, row.get("company_id"), "Phân ca")
        if row["status"] not in ("DRAFT", "PUBLISHED"):
            raise ProblemException(
                status=409,
                code="ASSIGNMENT_NOT_CANCELLABLE",
                title="Không thể hủy phân ca",
                detail="Chỉ hủy được ca chưa mở.",
            )
        updated = self.repo.update_status(assignment_id, "CANCELLED")
        assert updated is not None
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="ASSIGNMENT_CANCEL",
            entity="shift_assignments",
            entity_id=assignment_id,
            before={"status": row["status"]},
            after={"status": "CANCELLED"},
        )
        return _serialize_admin_assignment(updated)

    # ---------- Called downward by pos_ops ----------
    def list_today_crew_assignments(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        return self.repo.list_today_crew_assignments(user_id)

    def get_assignment_by_id(self, assignment_id: uuid.UUID) -> dict[str, Any] | None:
        return self.repo.get_assignment_by_id(assignment_id)

    def get_company_status(self, company_id: uuid.UUID | None) -> str | None:
        return self.repo.get_company_status(company_id)

    def lock_assignment(self, assignment_id: uuid.UUID) -> None:
        self.repo.lock_assignment(assignment_id)

    def reopen_assignment(self, assignment_id: uuid.UUID) -> None:
        self.repo.update_status(assignment_id, "PUBLISHED")

    def mark_assignment_open(self, assignment_id: uuid.UUID) -> None:
        self.repo.update_status(assignment_id, "OPEN")

    def mark_assignment_done(self, assignment_id: uuid.UUID) -> None:
        self.repo.update_status(assignment_id, "DONE")
