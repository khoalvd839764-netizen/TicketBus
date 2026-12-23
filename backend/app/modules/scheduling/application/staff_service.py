from __future__ import annotations

import calendar
import json
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.security import DataScope
from app.modules.scheduling.application.payroll import count_trips_for_assignment
from app.modules.scheduling.domain.staff_models import (
    CreateStaffAbsenceRequest,
    CreateStaffTicketRequest,
    ReopenStaffTicketRequest,
)


def _month_range(month: str) -> tuple[date, date]:
    try:
        y_s, m_s = month.split("-")
        y, m = int(y_s), int(m_s)
        last = calendar.monthrange(y, m)[1]
        return date(y, m, 1), date(y, m, last)
    except Exception as exc:
        raise ProblemException(
            status=422,
            code="VALIDATION_ERROR",
            title="Tháng không hợp lệ",
            detail="Định dạng tháng phải là YYYY-MM.",
        ) from exc


class StaffAppService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.settings = get_settings()

    def _today_vn(self) -> date:
        return datetime.now(ZoneInfo(self.settings.business_timezone)).date()

    def _leave_notice_hours(self) -> int:
        val = self.db.execute(
            text("SELECT value FROM ops_settings WHERE key = 'LEAVE_NOTICE_HOURS'")
        ).scalar_one_or_none()
        try:
            return int(str(val).strip('"')) if val is not None else 24
        except (TypeError, ValueError):
            return 24

    def _expire_stale_absences(self, user_id: uuid.UUID) -> None:
        """Tới giờ ca đầu tiên bị ảnh hưởng mà đơn vẫn PENDING → EXPIRED."""
        now_utc = datetime.now(timezone.utc)
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT a.id,
                           (SELECT MIN(sa.start_at) FROM shift_assignments sa
                            WHERE sa.user_id = a.user_id
                              AND sa.work_date BETWEEN a.from_date AND a.to_date
                              AND sa.status IN ('DRAFT', 'PUBLISHED')) AS first_start
                    FROM staff_absences a
                    WHERE a.user_id = :uid AND a.status = 'PENDING'
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        for r in rows:
            if r["first_start"] is not None and r["first_start"] <= now_utc:
                self.db.execute(
                    text("UPDATE staff_absences SET status = 'EXPIRED' WHERE id = :id"),
                    {"id": r["id"]},
                )

    def _count_trips_for_assignment(self, sa: dict[str, Any]) -> int:
        """Dùng chung hàm tính chuyến với Web Admin (staff-app.md)."""
        return count_trips_for_assignment(
            self.db,
            role=sa["role"],
            vehicle_plate=sa.get("vehicle_plate"),
            start_at=sa["start_at"],
            end_at=sa["end_at"],
        )

    def list_shifts(self, scope: DataScope, week_start: date | None) -> dict[str, Any]:
        ws = week_start or (self._today_vn() - timedelta(days=self._today_vn().weekday()))
        we = ws + timedelta(days=6)
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.work_date, sa.role, sa.duty, sa.vehicle_plate,
                           sa.counter_location, sa.start_at, sa.end_at, sa.status,
                           r.ref AS route_ref, r.name AS route_name
                    FROM shift_assignments sa
                    LEFT JOIN routes r ON r.id = sa.route_id
                    WHERE sa.user_id = :uid
                      AND sa.work_date BETWEEN :ws AND :we
                      AND sa.status <> 'CANCELLED'
                    ORDER BY sa.start_at ASC
                    """
                ),
                {"uid": scope.user_id, "ws": ws, "we": we},
            )
            .mappings()
            .all()
        )
        return {
            "week_start": ws.isoformat(),
            "week_end": we.isoformat(),
            "items": [
                {
                    "id": str(r["id"]),
                    "work_date": r["work_date"].isoformat(),
                    "role": r["role"],
                    "duty": r["duty"],
                    "route_ref": r["route_ref"],
                    "route_name": r["route_name"],
                    "vehicle_plate": r["vehicle_plate"],
                    "counter_location": r["counter_location"],
                    "start_at": r["start_at"].isoformat(),
                    "end_at": r["end_at"].isoformat(),
                    "status": r["status"],
                }
                for r in rows
            ],
        }

    def list_trips(self, scope: DataScope, month: str) -> dict[str, Any]:
        m_start, m_end = _month_range(month)
        assignments = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.work_date, sa.role, sa.duty, sa.vehicle_plate,
                           sa.start_at, sa.end_at, sa.status, r.ref AS route_ref
                    FROM shift_assignments sa
                    LEFT JOIN routes r ON r.id = sa.route_id
                    WHERE sa.user_id = :uid
                      AND sa.work_date BETWEEN :ms AND :me
                      AND sa.status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                      AND NOT EXISTS (
                          SELECT 1 FROM staff_absences a
                          WHERE a.user_id = :uid AND a.status = 'APPROVED'
                            AND sa.work_date BETWEEN a.from_date AND a.to_date
                      )
                    ORDER BY sa.start_at DESC
                    """
                ),
                {"uid": scope.user_id, "ms": m_start, "me": m_end},
            )
            .mappings()
            .all()
        )
        items = []
        for sa in assignments:
            if sa["role"] != "CREW" or not sa["vehicle_plate"]:
                continue
            trips = (
                self.db.execute(
                    text(
                        """
                        SELECT DISTINCT t.id, t.direction, t.started_at, t.ended_at, t.auto_closed
                        FROM trips t
                        JOIN shifts sh ON sh.id = t.shift_id
                        WHERE sh.vehicle_plate = :plate
                          AND t.started_at >= :start_at
                          AND t.started_at < :end_at
                        ORDER BY t.started_at ASC
                        """
                    ),
                    {"plate": sa["vehicle_plate"], "start_at": sa["start_at"], "end_at": sa["end_at"]},
                )
                .mappings()
                .all()
            )
            for t in trips:
                items.append(
                    {
                        "trip_id": str(t["id"]),
                        "assignment_id": str(sa["id"]),
                        "work_date": sa["work_date"].isoformat(),
                        "route_ref": sa["route_ref"],
                        "vehicle_plate": sa["vehicle_plate"],
                        "direction": t["direction"],
                        "started_at": t["started_at"].isoformat(),
                        "ended_at": t["ended_at"].isoformat() if t["ended_at"] else None,
                        "auto_closed": bool(t["auto_closed"]),
                    }
                )
        return {"month": month, "items": items}

    def get_payroll(self, scope: DataScope, month: str) -> dict[str, Any]:
        m_start, m_end = _month_range(month)
        assignments = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.company_id, sa.work_date, sa.role, sa.duty,
                           sa.vehicle_plate, sa.start_at, sa.end_at, sa.status
                    FROM shift_assignments sa
                    WHERE sa.user_id = :uid
                      AND sa.work_date BETWEEN :ms AND :me
                      AND sa.status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                      AND NOT EXISTS (
                          SELECT 1 FROM staff_absences a
                          WHERE a.user_id = :uid AND a.status = 'APPROVED'
                            AND sa.work_date BETWEEN a.from_date AND a.to_date
                      )
                    ORDER BY sa.work_date ASC, sa.start_at ASC
                    """
                ),
                {"uid": scope.user_id, "ms": m_start, "me": m_end},
            )
            .mappings()
            .all()
        )
        lines = []
        total_pay = 0
        for sa in assignments:
            duty_key = sa["duty"] or ("CASHIER" if sa["role"] == "CASHIER" else "ATTENDANT")
            rate_row = (
                self.db.execute(
                    text(
                        """
                        SELECT unit, rate FROM pay_rates
                        WHERE company_id = :cid AND duty = :duty
                          AND valid_from <= :wd
                          AND (valid_to IS NULL OR valid_to >= :wd)
                        ORDER BY valid_from DESC LIMIT 1
                        """
                    ),
                    {"cid": sa["company_id"], "duty": duty_key, "wd": sa["work_date"]},
                )
                .mappings()
                .first()
            )
            unit = rate_row["unit"] if rate_row else ("HOUR" if duty_key == "CASHIER" else "TRIP")
            rate = int(rate_row["rate"]) if rate_row else 0
            hours = round((sa["end_at"] - sa["start_at"]).total_seconds() / 3600.0, 2)
            trips = self._count_trips_for_assignment(dict(sa))
            qty = trips if unit == "TRIP" else hours
            amount = int(round(qty * rate))
            total_pay += amount
            lines.append(
                {
                    "assignment_id": str(sa["id"]),
                    "work_date": sa["work_date"].isoformat(),
                    "role": sa["role"],
                    "duty": duty_key,
                    "unit": unit,
                    "rate": rate,
                    "trips_count": trips,
                    "hours": hours,
                    "amount": amount,
                }
            )
        return {
            "month": month,
            "disclaimer": "Tạm tính, số chính thức theo bảng lương của đơn vị.",
            "total_estimated_pay": total_pay,
            "items": lines,
        }

    def list_absences(self, scope: DataScope) -> dict[str, Any]:
        self._expire_stale_absences(scope.user_id)
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, from_date, to_date, kind, reason, urgent, status,
                           reject_reason, created_at, reviewed_at
                    FROM staff_absences
                    WHERE user_id = :uid
                    ORDER BY created_at DESC
                    """
                ),
                {"uid": scope.user_id},
            )
            .mappings()
            .all()
        )
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "from_date": r["from_date"].isoformat(),
                    "to_date": r["to_date"].isoformat(),
                    "kind": r["kind"],
                    "reason": r["reason"],
                    "urgent": bool(r["urgent"]),
                    "status": r["status"],
                    "reject_reason": r["reject_reason"],
                    "created_at": r["created_at"].isoformat(),
                    "reviewed_at": r["reviewed_at"].isoformat() if r["reviewed_at"] else None,
                }
                for r in rows
            ]
        }

    def create_absence(self, scope: DataScope, body: CreateStaffAbsenceRequest) -> dict[str, Any]:
        if body.to_date < body.from_date:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Ngày không hợp lệ",
                detail="Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.",
            )
        # Không cho xin nghỉ khi đang có ca OPEN
        open_shift = self.db.execute(
            text("SELECT 1 FROM shifts WHERE user_id = :uid AND status = 'OPEN' LIMIT 1"),
            {"uid": scope.user_id},
        ).scalar_one_or_none()
        if open_shift:
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_OPEN",
                title="Đang trong ca làm",
                detail="Ca đang mở không thể xin nghỉ qua app; vui lòng liên hệ điều hành.",
            )
        # Chặn trùng ngày với đơn PENDING / APPROVED
        overlap = self.db.execute(
            text(
                """
                SELECT 1 FROM staff_absences
                WHERE user_id = :uid AND status IN ('PENDING', 'APPROVED')
                  AND daterange(from_date, to_date, '[]') && daterange(:fd, :td, '[]')
                LIMIT 1
                """
            ),
            {"uid": scope.user_id, "fd": body.from_date, "td": body.to_date},
        ).scalar_one_or_none()
        if overlap:
            raise ProblemException(
                status=409,
                code="ABSENCE_OVERLAP",
                title="Trùng ngày xin nghỉ",
                detail="Đã có đơn xin nghỉ chờ duyệt hoặc đã duyệt trùng với khoảng ngày này.",
            )
        # Kiểm thời gian báo trước (LEAVE_NOTICE_HOURS, mặc định 24h)
        notice_h = self._leave_notice_hours()
        first_start = self.db.execute(
            text(
                """
                SELECT MIN(start_at) FROM shift_assignments
                WHERE user_id = :uid AND work_date BETWEEN :fd AND :td
                  AND status IN ('DRAFT', 'PUBLISHED')
                """
            ),
            {"uid": scope.user_id, "fd": body.from_date, "td": body.to_date},
        ).scalar_one_or_none()
        now_utc = datetime.now(timezone.utc)
        urgent = False
        if first_start is not None:
            hours_before = (first_start - now_utc).total_seconds() / 3600.0
            if hours_before < notice_h:
                if body.kind != "SICK":
                    raise ProblemException(
                        status=422,
                        code="NOTICE_TOO_SHORT",
                        title="Gửi quá sát giờ ca",
                        detail=f"Phải gửi đơn trước ca ít nhất {notice_h} giờ; dưới {notice_h} giờ chỉ nhận nghỉ ốm.",
                    )
                urgent = True
        aid = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO staff_absences (
                    id, user_id, company_id, from_date, to_date, kind, reason, urgent, status
                ) VALUES (
                    :id, :uid, :cid, :fd, :td, :kind, :reason, :urgent, 'PENDING'
                )
                """
            ),
            {
                "id": aid,
                "uid": scope.user_id,
                "cid": scope.company_id,
                "fd": body.from_date,
                "td": body.to_date,
                "kind": body.kind,
                "reason": body.reason.strip(),
                "urgent": urgent,
            },
        )
        # B14: thông báo cho Quản lý đơn vị vận tải khi có đơn xin nghỉ mới
        if scope.company_id:
            mgr_rows = self.db.execute(
                text(
                    """
                    SELECT DISTINCT u.id
                    FROM users u
                    JOIN user_roles ur ON ur.user_id = u.id
                    WHERE u.company_id = :cid AND u.status = 'ACTIVE' AND ur.role = 'MANAGER'
                    """
                ),
                {"cid": scope.company_id},
            ).all()
            for (mgr_id,) in mgr_rows:
                self.db.execute(
                    text(
                        """
                        INSERT INTO notifications (id, user_id, kind, title, body, data)
                        VALUES (:id, :u, 'ABSENCE_REQUESTED', :title, :body, CAST(:data AS jsonb))
                        """
                    ),
                    {
                        "id": uuid.uuid4(),
                        "u": mgr_id,
                        "title": "Có đơn xin nghỉ mới" + (" (Gấp)" if urgent else ""),
                        "body": f"Nhân viên gửi đơn nghỉ {body.kind} từ {body.from_date:%d/%m} đến {body.to_date:%d/%m}.",
                        "data": json.dumps({"absence_id": str(aid), "urgent": urgent, "audience": "ADMIN"}),
                    },
                )
        return {
            "id": str(aid),
            "from_date": body.from_date.isoformat(),
            "to_date": body.to_date.isoformat(),
            "kind": body.kind,
            "reason": body.reason.strip(),
            "urgent": urgent,
            "status": "PENDING",
        }

    def withdraw_absence(self, scope: DataScope, absence_id: uuid.UUID) -> dict[str, Any]:
        row = (
            self.db.execute(
                text("SELECT id, user_id, status FROM staff_absences WHERE id = :id FOR UPDATE"),
                {"id": absence_id},
            )
            .mappings()
            .first()
        )
        if not row or row["user_id"] != scope.user_id:
            raise not_found("Đơn xin nghỉ")
        if row["status"] == "APPROVED":
            raise ProblemException(
                status=409,
                code="CANNOT_WITHDRAW_APPROVED",
                title="Không thể rút đơn đã duyệt",
                detail="Đơn đã duyệt không rút được trên app; vui lòng liên hệ Quản lý đơn vị.",
            )
        if row["status"] != "PENDING":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Không thể rút đơn",
                detail="Chỉ rút được đơn đang chờ duyệt (PENDING).",
            )
        self.db.execute(
            text("UPDATE staff_absences SET status = 'CANCELLED' WHERE id = :id"),
            {"id": absence_id},
        )
        return {"id": str(absence_id), "status": "CANCELLED"}

    def list_support_tickets(self, scope: DataScope) -> dict[str, Any]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, kind, description, during_shift, status, resolution, created_at, resolved_at
                    FROM support_tickets
                    WHERE user_id = :uid
                    ORDER BY created_at DESC
                    """
                ),
                {"uid": scope.user_id},
            )
            .mappings()
            .all()
        )
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "kind": r["kind"],
                    "description": r["description"],
                    "during_shift": bool(r["during_shift"]),
                    "status": r["status"],
                    "resolution": r["resolution"],
                    "created_at": r["created_at"].isoformat(),
                    "resolved_at": r["resolved_at"].isoformat() if r["resolved_at"] else None,
                }
                for r in rows
            ]
        }

    def create_support_ticket(self, scope: DataScope, body: CreateStaffTicketRequest) -> dict[str, Any]:
        during = (
            self.db.execute(
                text("SELECT 1 FROM shifts WHERE user_id = :uid AND status = 'OPEN' LIMIT 1"),
                {"uid": scope.user_id},
            ).scalar_one_or_none()
            is not None
        )
        tid = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO support_tickets (
                    id, user_id, company_id, kind, description, during_shift, status
                ) VALUES (
                    :id, :uid, :cid, :kind, :desc, :during, 'OPEN'
                )
                """
            ),
            {
                "id": tid,
                "uid": scope.user_id,
                "cid": scope.company_id,
                "kind": body.kind,
                "desc": body.description.strip(),
                "during": during,
            },
        )
        return {
            "id": str(tid),
            "kind": body.kind,
            "description": body.description.strip(),
            "during_shift": during,
            "status": "OPEN",
        }

    def reopen_support_ticket(
        self, scope: DataScope, ticket_id: uuid.UUID, body: ReopenStaffTicketRequest
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text("SELECT id, user_id, status, resolved_at FROM support_tickets WHERE id = :id FOR UPDATE"),
                {"id": ticket_id},
            )
            .mappings()
            .first()
        )
        if not row or row["user_id"] != scope.user_id:
            raise not_found("Yêu cầu hỗ trợ")
        if row["status"] != "RESOLVED":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Không thể mở lại",
                detail="Chỉ mở lại được yêu cầu ở trạng thái đã xử lý (RESOLVED).",
            )
        if row["resolved_at"] is None or (datetime.now(timezone.utc) - row["resolved_at"]) > timedelta(hours=24):
            raise ProblemException(
                status=409,
                code="REOPEN_WINDOW_EXPIRED",
                title="Đã quá hạn mở lại",
                detail="Chỉ mở lại được yêu cầu hỗ trợ trong vòng 24 giờ sau khi xử lý.",
            )
        self.db.execute(
            text("UPDATE support_tickets SET status = 'OPEN', resolved_at = NULL WHERE id = :id"),
            {"id": ticket_id},
        )
        return {"id": str(ticket_id), "status": "OPEN"}
