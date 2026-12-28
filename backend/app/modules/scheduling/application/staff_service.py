from __future__ import annotations

import calendar
import json
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.attachments import (
    ENTITY_STAFF_ABSENCE,
    ENTITY_SUPPORT_TICKET,
    get_entity_attachment,
    get_ticket_attachment,
    list_attachments_map,
    save_attachments,
)
from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.security import DataScope, mask_phone
from app.modules.identity.application.ticket_messages import add_message, list_messages
from app.modules.scheduling.application.payroll import count_trips_for_assignment, has_earned, paid_shift_hours
from app.modules.scheduling.domain.staff_models import (
    AddStaffTicketNoteRequest,
    CreateStaffAbsenceRequest,
    CreateStaffTicketRequest,
    ReopenStaffTicketRequest,
)


# Trễ quá số phút này mới ghi "trễ" (cùng ngưỡng với báo cáo kế hoạch so với thực tế của Web Admin)
LATE_AFTER_MINUTES = 5
MAX_TICKET_DESCRIPTION = 4000
ABSENCE_KIND_LABELS = {"ANNUAL": "nghỉ phép", "SICK": "nghỉ ốm", "PERSONAL": "nghỉ việc riêng"}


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


def match_trips(
    planned: list[dict[str, Any]], actual: list[dict[str, Any]], match_minutes: int
) -> dict[Any, dict[str, Any]]:
    """Ghép chuyến thực với chuyến dự kiến (timetable-dispatch mục 6): id chuyến thực -> chuyến dự kiến."""
    result: dict[Any, dict[str, Any]] = {}
    used: set[Any] = set()
    by_id = {p["id"]: p for p in planned}
    for t in actual:
        p = by_id.get(t.get("planned_trip_id"))
        if p is not None and p["id"] not in used:
            result[t["id"]] = p
            used.add(p["id"])
    limit = timedelta(minutes=match_minutes)
    for t in actual:
        if t["id"] in result:
            continue
        near = [
            p
            for p in planned
            if p["id"] not in used and p["direction"] == t["direction"] and abs(t["started_at"] - p["at"]) <= limit
        ]
        if near:
            best = min(near, key=lambda p: abs(t["started_at"] - p["at"]))
            result[t["id"]] = best
            used.add(best["id"])
    return result


class StaffAppService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.settings = get_settings()

    def _today_vn(self) -> date:
        return datetime.now(ZoneInfo(self.settings.business_timezone)).date()

    def _tz(self) -> ZoneInfo:
        return ZoneInfo(self.settings.business_timezone)

    def _int_setting(self, key: str, default: int) -> int:
        val = self.db.execute(
            text("SELECT value FROM ops_settings WHERE key = :k"), {"k": key}
        ).scalar_one_or_none()
        try:
            return int(str(val).strip('"')) if val is not None else default
        except (TypeError, ValueError):
            return default

    def _leave_notice_hours(self) -> int:
        return self._int_setting("LEAVE_NOTICE_HOURS", 24)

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

    def get_me(self, scope: DataScope) -> dict[str, Any]:
        """Thông tin của chính người đăng nhập: đơn vị, máy dùng gần nhất, có đang trong ca."""
        u = (
            self.db.execute(
                text(
                    """
                    SELECT u.id, u.username, u.full_name, u.phone, u.company_id, c.name AS company_name
                    FROM users u
                    LEFT JOIN transport_companies c ON c.id = u.company_id
                    WHERE u.id = :uid
                    """
                ),
                {"uid": scope.user_id},
            )
            .mappings()
            .first()
        )
        if not u:
            raise not_found("Tài khoản")
        dev = (
            self.db.execute(
                text(
                    """
                    SELECT d.id, d.name, d.kind, s.opened_at
                    FROM shifts s JOIN devices d ON d.id = s.device_id
                    WHERE s.user_id = :uid
                    ORDER BY s.opened_at DESC LIMIT 1
                    """
                ),
                {"uid": scope.user_id},
            )
            .mappings()
            .first()
        )
        pay_rates = []
        if u["company_id"]:
            today = datetime.now(timezone(timedelta(hours=7))).date()
            pr_rows = (
                self.db.execute(
                    text(
                        """
                        SELECT DISTINCT ON (duty) duty, unit, rate, valid_from
                        FROM pay_rates
                        WHERE company_id = :cid
                          AND valid_from <= :today
                          AND (valid_to IS NULL OR valid_to >= :today)
                        ORDER BY duty, valid_from DESC
                        """
                    ),
                    {"cid": u["company_id"], "today": today},
                )
                .mappings()
                .all()
            )
            pay_rates = [
                {
                    "duty": r["duty"],
                    "unit": r["unit"],
                    "rate": int(r["rate"]),
                    "valid_from": r["valid_from"].isoformat(),
                }
                for r in pr_rows
            ]
        return {
            "user_id": str(u["id"]),
            "username": u["username"],
            "full_name": u["full_name"],
            "phone": u["phone"],
            "phone_masked": mask_phone(u["phone"]),
            "company_id": str(u["company_id"]) if u["company_id"] else None,
            "company_name": u["company_name"],
            "roles": sorted({r.role for r in scope.roles}),
            "pay_rates": pay_rates,
            "open_shift": self._has_open_shift(scope.user_id),
            "last_device": (
                {
                    "id": str(dev["id"]),
                    "name": dev["name"],
                    "kind": dev["kind"],
                    "used_at": dev["opened_at"].isoformat(),
                }
                if dev
                else None
            ),
        }

    def _has_open_shift(self, user_id: uuid.UUID) -> bool:
        return (
            self.db.execute(
                text("SELECT 1 FROM shifts WHERE user_id = :uid AND status = 'OPEN' LIMIT 1"),
                {"uid": user_id},
            ).scalar_one_or_none()
            is not None
        )

    def _open_shift_within(self, user_id: uuid.UUID, from_date: date, to_date: date) -> bool:
        """Ca đang mở có ngày làm nằm trong khoảng xin nghỉ (ca không phân công thì lấy ngày mở ca)."""
        return (
            self.db.execute(
                text(
                    """
                    SELECT 1 FROM shifts s
                    LEFT JOIN shift_assignments sa ON sa.id = s.shift_assignment_id
                    WHERE s.user_id = :uid AND s.status = 'OPEN'
                      AND COALESCE(sa.work_date, (s.opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                          BETWEEN :fd AND :td
                    LIMIT 1
                    """
                ),
                {"uid": user_id, "fd": from_date, "td": to_date},
            ).scalar_one_or_none()
            is not None
        )

    def _planned_for_assignment(self, sa: dict[str, Any]) -> list[dict[str, Any]]:
        """Chuyến dự kiến nằm trong khung giờ của ca, trên cùng xe.

        Mỗi chuyến dự kiến chỉ gắn với một ca phân công (thường của người giữ POS),
        nên tài xế lấy theo xe và khung giờ chứ không theo đúng dòng phân ca của mình.
        """
        if sa["role"] != "CREW" or not sa["vehicle_plate"]:
            return []
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT DISTINCT pt.id, pt.departure_time, tt.direction
                    FROM shift_assignments x
                    JOIN shift_assignment_trips sat ON sat.shift_assignment_id = x.id
                    JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                    JOIN timetables tt ON tt.id = pt.timetable_id
                    WHERE x.vehicle_plate = :plate AND x.company_id = :cid
                      AND x.work_date = :wd AND x.status <> 'CANCELLED'
                    ORDER BY pt.departure_time ASC
                    """
                ),
                {"plate": sa["vehicle_plate"], "cid": sa["company_id"], "wd": sa["work_date"]},
            )
            .mappings()
            .all()
        )
        out = []
        for r in rows:
            at = datetime.combine(sa["work_date"], r["departure_time"], tzinfo=self._tz())
            if sa["start_at"] <= at < sa["end_at"]:
                out.append({**dict(r), "at": at})
        return out

    def _sync_pending(self, sa: dict[str, Any]) -> bool:
        """Ca đã hết giờ mà máy POS của xe chưa kết ca: chuyến có thể chưa gửi hết về."""
        if sa["role"] != "CREW" or not sa["vehicle_plate"] or sa["end_at"] > datetime.now(timezone.utc):
            return False
        return (
            self.db.execute(
                text(
                    """
                    SELECT 1 FROM shifts
                    WHERE vehicle_plate = :plate AND status = 'OPEN'
                      AND opened_at < :end_at AND opened_at > :since
                    LIMIT 1
                    """
                ),
                {
                    "plate": sa["vehicle_plate"],
                    "end_at": sa["end_at"],
                    "since": sa["start_at"] - timedelta(hours=12),
                },
            ).scalar_one_or_none()
            is not None
        )

    def _shift_people(self, sa: dict[str, Any]) -> dict[str, Any]:
        """Người đi cùng, người giữ POS (ca xe); người giao và nhận quầy (thu ngân)."""
        info: dict[str, Any] = {
            "companions": [],
            "pos_holder_name": None,
            "counter_device_name": None,
            "handover_from": None,
            "handover_to": None,
        }
        if sa["role"] == "CREW" and sa["vehicle_plate"]:
            rows = (
                self.db.execute(
                    text(
                        """
                        SELECT u.full_name, x.duty, x.pos_holder
                        FROM shift_assignments x JOIN users u ON u.id = x.user_id
                        WHERE x.company_id = :cid AND x.vehicle_plate = :plate AND x.work_date = :wd
                          AND x.role = 'CREW' AND x.user_id <> :uid
                          AND x.status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT', 'DRAFT')
                          AND x.start_at < :end_at AND x.end_at > :start_at
                        ORDER BY x.start_at, u.full_name
                        """
                    ),
                    {
                        "cid": sa["company_id"],
                        "plate": sa["vehicle_plate"],
                        "wd": sa["work_date"],
                        "uid": sa["user_id"],
                        "start_at": sa["start_at"],
                        "end_at": sa["end_at"],
                    },
                )
                .mappings()
                .all()
            )
            info["companions"] = [{"full_name": r["full_name"], "duty": r["duty"]} for r in rows]
            info["pos_holder_name"] = next((r["full_name"] for r in rows if r["pos_holder"]), None)
        elif sa["role"] == "CASHIER" and sa["counter_location"]:
            params = {
                "cid": sa["company_id"],
                "loc": sa["counter_location"],
                "wd": sa["work_date"],
                "uid": sa["user_id"],
                "start_at": sa["start_at"],
                "end_at": sa["end_at"],
            }
            base = """
                SELECT u.full_name FROM shift_assignments x JOIN users u ON u.id = x.user_id
                WHERE x.company_id = :cid AND x.counter_location = :loc AND x.work_date = :wd
                  AND x.role = 'CASHIER' AND x.user_id <> :uid
                  AND x.status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT', 'DRAFT')
            """
            info["handover_from"] = self.db.execute(
                text(base + " AND x.end_at <= :start_at ORDER BY x.end_at DESC LIMIT 1"), params
            ).scalar_one_or_none()
            info["handover_to"] = self.db.execute(
                text(base + " AND x.start_at >= :end_at ORDER BY x.start_at ASC LIMIT 1"), params
            ).scalar_one_or_none()
            info["counter_device_name"] = self.db.execute(
                text(
                    "SELECT name FROM devices WHERE company_id = :cid AND kind = 'COUNTER' "
                    "AND counter_location = :loc AND status = 'ACTIVE' ORDER BY name LIMIT 1"
                ),
                {"cid": sa["company_id"], "loc": sa["counter_location"]},
            ).scalar_one_or_none()
        return info

    def _assignment_rows(
        self, user_id: uuid.UUID, from_date: date, to_date: date, *, only_working: bool = False
    ) -> list[dict[str, Any]]:
        status_clause = "AND sa.status IN ('DRAFT', 'PUBLISHED')" if only_working else ""
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT sa.id, sa.user_id, sa.company_id, sa.work_date, sa.role, sa.duty, sa.pos_holder,
                           sa.vehicle_plate, sa.counter_location, sa.start_at, sa.end_at, sa.status,
                           r.ref AS route_ref, r.name AS route_name
                    FROM shift_assignments sa
                    LEFT JOIN routes r ON r.id = sa.route_id
                    WHERE sa.user_id = :uid
                      AND sa.work_date BETWEEN :fd AND :td
                      {status_clause}
                    ORDER BY sa.start_at ASC
                    """
                ),
                {"uid": user_id, "fd": from_date, "td": to_date},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def _shift_item(self, r: dict[str, Any]) -> dict[str, Any]:
        return {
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

    def list_shifts(self, scope: DataScope, week_start: date | None) -> dict[str, Any]:
        ws = week_start or (self._today_vn() - timedelta(days=self._today_vn().weekday()))
        we = ws + timedelta(days=6)
        rows = self._assignment_rows(scope.user_id, ws, we)
        new_ids = set(
            self.db.execute(
                text(
                    "SELECT data->>'assignment_id' FROM notifications "
                    "WHERE user_id = :uid AND kind = 'SHIFT_ASSIGNED' AND read_at IS NULL"
                ),
                {"uid": scope.user_id},
            ).scalars()
        )
        items = [
            {
                **self._shift_item(r),
                **self._shift_people(r),
                "pos_holder": bool(r["pos_holder"]),
                "planned_trips_count": len(self._planned_for_assignment(r)),
                "is_new": str(r["id"]) in new_ids,
            }
            for r in rows
        ]
        return {"week_start": ws.isoformat(), "week_end": we.isoformat(), "items": items}

    def list_trips(self, scope: DataScope, month: str) -> dict[str, Any]:
        m_start, m_end = _month_range(month)
        assignments = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.company_id, sa.work_date, sa.role, sa.duty, sa.vehicle_plate,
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
        match_min = self._int_setting("TRIP_MATCH_MINUTES", 30)
        now_utc = datetime.now(timezone.utc)
        items: list[dict[str, Any]] = []
        not_run: list[dict[str, Any]] = []
        pending_ids: list[str] = []
        excluded_handover: list[dict[str, Any]] = []
        for sa in assignments:
            if sa["role"] != "CREW" or not sa["vehicle_plate"]:
                continue
            pending = self._sync_pending(dict(sa))
            if pending:
                pending_ids.append(str(sa["id"]))
            trips = (
                self.db.execute(
                    text(
                        """
                        SELECT DISTINCT t.id, t.direction, t.started_at, t.ended_at, t.auto_closed, t.planned_trip_id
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
            # Chuyến xuất bến trước giờ vào ca nhưng kết thúc sau giờ vào ca: chỉ tính cho ca xuất bến
            carried_over = (
                self.db.execute(
                    text(
                        """
                        SELECT DISTINCT t.id, t.direction, t.started_at, t.ended_at
                        FROM trips t
                        JOIN shifts sh ON sh.id = t.shift_id
                        WHERE sh.vehicle_plate = :plate
                          AND t.started_at < :start_at
                          AND t.ended_at IS NOT NULL
                          AND t.ended_at > :start_at
                        ORDER BY t.started_at ASC
                        """
                    ),
                    {"plate": sa["vehicle_plate"], "start_at": sa["start_at"]},
                )
                .mappings()
                .all()
            )
            for ct in carried_over:
                excluded_handover.append(
                    {
                        "trip_id": str(ct["id"]),
                        "assignment_id": str(sa["id"]),
                        "work_date": sa["work_date"].isoformat(),
                        "route_ref": sa["route_ref"],
                        "vehicle_plate": sa["vehicle_plate"],
                        "direction": ct["direction"],
                        "started_at": ct["started_at"].isoformat(),
                        "ended_at": ct["ended_at"].isoformat() if ct["ended_at"] else None,
                        "reason": "STARTED_BEFORE_SHIFT",
                    }
                )
            planned = self._planned_for_assignment(dict(sa))
            matches = match_trips(planned, [dict(t) for t in trips], match_min)
            used = set()
            for t in trips:
                p = matches.get(t["id"])
                late = None
                punctuality = None
                if p is not None:
                    used.add(p["id"])
                    late = int((t["started_at"] - p["at"]).total_seconds() // 60)
                    punctuality = "LATE" if late > LATE_AFTER_MINUTES else "ON_TIME"
                elif planned:
                    punctuality = "UNSCHEDULED"
                handover_mid_trip = bool(t["ended_at"] is not None and t["ended_at"] > sa["end_at"])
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
                        "planned_departure": p["departure_time"].strftime("%H:%M") if p else None,
                        "punctuality": punctuality,
                        "late_minutes": late if punctuality == "LATE" else None,
                        "handover_mid_trip": handover_mid_trip,
                        "credit_rule": "DEPARTURE_SHIFT",
                        "shift_start_at": sa["start_at"].isoformat(),
                        "shift_end_at": sa["end_at"].isoformat(),
                    }
                )
            for p in planned:
                if p["id"] in used:
                    continue
                if pending:
                    state = "PENDING_SYNC"
                elif now_utc > p["at"] + timedelta(minutes=match_min):
                    state = "MISSED"
                else:
                    state = "UPCOMING"
                not_run.append(
                    {
                        "assignment_id": str(sa["id"]),
                        "work_date": sa["work_date"].isoformat(),
                        "planned_departure": p["departure_time"].strftime("%H:%M"),
                        "direction": p["direction"],
                        "status": state,
                    }
                )
        return {
            "month": month,
            "items": items,
            "planned_not_run": not_run,
            "sync_pending_assignments": pending_ids,
            "excluded_handover_trips": excluded_handover,
        }

    def get_payroll(self, scope: DataScope, month: str) -> dict[str, Any]:
        from app.modules.scheduling.application.payroll import compute_monthly_payroll

        calc = compute_monthly_payroll(self.db, month=month, user_id=scope.user_id)
        uid_s = str(scope.user_id)
        summary = next((x for x in calc["items"] if x["user_id"] == uid_s), None)
        raw_lines = calc["shift_lines_by_user"].get(uid_s, [])
        lines = []
        for ln in raw_lines:
            sa_stub = {
                "role": ln["role"],
                "vehicle_plate": ln["vehicle_plate"],
                "company_id": ln["company_id"],
                "work_date": ln["work_date"],
                "start_at": ln["start_at"],
                "end_at": ln["end_at"],
            }
            pending = ln["unit"] == "TRIP" and self._sync_pending(sa_stub)
            handover_trips_count = 0
            if ln["role"] == "CREW" and ln["vehicle_plate"]:
                handover_trips_count = int(
                    self.db.execute(
                        text(
                            """
                            SELECT COUNT(DISTINCT t.id)
                            FROM trips t
                            JOIN shifts sh ON sh.id = t.shift_id
                            WHERE sh.vehicle_plate = :plate
                              AND t.started_at >= :start_at
                              AND t.started_at < :end_at
                              AND t.ended_at IS NOT NULL
                              AND t.ended_at > :end_at
                            """
                        ),
                        {
                            "plate": ln["vehicle_plate"],
                            "start_at": ln["start_at"],
                            "end_at": ln["end_at"],
                        },
                    ).scalar_one()
                )
            lines.append(
                {
                    "assignment_id": ln["assignment_id"],
                    "work_date": ln["work_date"].isoformat(),
                    "role": ln["role"],
                    "duty": ln["duty"],
                    "unit": ln["unit"],
                    "rate": ln["rate"],
                    "missing_rate": ln["missing_rate"],
                    "trips_count": ln["trips_count"],
                    "hours": ln["hours"],
                    "amount": ln["amount"],
                    "sync_pending": pending,
                    "planned_trips_count": len(self._planned_for_assignment(sa_stub)),
                    "handover_trips_count": handover_trips_count,
                    "route_ref": ln["route_ref"],
                    "counter_location": ln["counter_location"],
                    "start_at": ln["start_at"].isoformat(),
                    "end_at": ln["end_at"].isoformat(),
                    "opened_at": ln["opened_at"].isoformat() if ln["opened_at"] else None,
                    "closed_at": ln["closed_at"].isoformat() if ln["closed_at"] else None,
                }
            )
        # Chỉ trả khoản đã duyệt (APPROVED) cho App Nhân viên; không trả khoản chờ duyệt
        approved_adjs = [
            {
                "id": a["id"],
                "kind": a["kind"],
                "amount": a["amount"],
                "reason": a["reason"],
                "reviewed_at": a["reviewed_at"],
            }
            for a in (summary["approved_adjustments"] if summary else [])
        ]
        return {
            "month": calc["month"],
            "disclaimer": "Tạm tính, số chính thức theo bảng lương của đơn vị.",
            "base_pay": summary["base_pay"] if summary else 0,
            "bonus_pay": summary["bonus_pay"] if summary else 0,
            "adjustment_pay": summary["adjustment_pay"] if summary else 0,
            "total_estimated_pay": summary["estimated_pay"] if summary else 0,
            "missing_rate_duties": calc["missing_rate_duties"],
            "bonuses": summary["bonuses"] if summary else [],
            "next_milestones": summary["next_milestones"] if summary else [],
            "adjustments": approved_adjs,
            "by_duty": summary["by_duty"] if summary else [],
            "items": lines,
        }

    def _absence_item(self, r: dict[str, Any], attachments: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        affected = [
            self._shift_item(x)
            for x in self._assignment_rows(r["user_id"], r["from_date"], r["to_date"])
            if x["status"] != "CANCELLED"
        ]
        return {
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
            "affected_shifts": affected,
            "attachments": attachments if attachments is not None else [],
        }

    def _absence_rows(self, user_id: uuid.UUID, absence_id: uuid.UUID | None = None) -> list[dict[str, Any]]:
        clause = "AND id = :id" if absence_id else ""
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT id, user_id, from_date, to_date, kind, reason, urgent, status,
                           reject_reason, created_at, reviewed_at
                    FROM staff_absences
                    WHERE user_id = :uid {clause}
                    ORDER BY created_at DESC
                    """
                ),
                {"uid": user_id, "id": absence_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def list_absences(self, scope: DataScope) -> dict[str, Any]:
        self._expire_stale_absences(scope.user_id)
        rows = self._absence_rows(scope.user_id)
        att_map = list_attachments_map(self.db, ENTITY_STAFF_ABSENCE, [r["id"] for r in rows])
        return {"items": [self._absence_item(r, att_map[r["id"]]) for r in rows]}

    def _evaluate_absence(self, scope: DataScope, from_date: date, to_date: date, kind: str) -> dict[str, Any]:
        """Xét đơn nghỉ mà không ghi gì; dùng chung cho xem trước và gửi đơn."""
        if to_date < from_date:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Ngày không hợp lệ",
                detail="Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.",
            )
        notice_h = self._leave_notice_hours()
        affected = self._assignment_rows(scope.user_id, from_date, to_date, only_working=True)
        first_start = affected[0]["start_at"] if affected else None
        hours_before = (
            (first_start - datetime.now(timezone.utc)).total_seconds() / 3600.0 if first_start else None
        )
        late = hours_before is not None and hours_before < notice_h
        blocked: tuple[int, str, str, str] | None = None
        # Ca đang mở thì ngày đó không xin nghỉ qua app; ngày khác vẫn gửi được
        if self._open_shift_within(scope.user_id, from_date, to_date):
            blocked = (
                409,
                "SHIFT_ALREADY_OPEN",
                "Đang trong ca làm",
                "Ngày của ca đang mở không xin nghỉ qua app được; vui lòng liên hệ điều hành.",
            )
        # Chặn trùng ngày với đơn PENDING / APPROVED
        elif self.db.execute(
            text(
                """
                SELECT 1 FROM staff_absences
                WHERE user_id = :uid AND status IN ('PENDING', 'APPROVED')
                  AND daterange(from_date, to_date, '[]') && daterange(:fd, :td, '[]')
                LIMIT 1
                """
            ),
            {"uid": scope.user_id, "fd": from_date, "td": to_date},
        ).scalar_one_or_none():
            blocked = (
                409,
                "ABSENCE_OVERLAP",
                "Trùng ngày xin nghỉ",
                "Đã có đơn xin nghỉ chờ duyệt hoặc đã duyệt trùng với khoảng ngày này.",
            )
        # Kiểm thời gian báo trước (LEAVE_NOTICE_HOURS, mặc định 24h)
        elif late and kind != "SICK":
            blocked = (
                422,
                "NOTICE_TOO_SHORT",
                "Gửi quá sát giờ ca",
                f"Phải gửi đơn trước ca ít nhất {notice_h} giờ; dưới {notice_h} giờ chỉ nhận nghỉ ốm.",
            )
        return {
            "affected": affected,
            "notice_hours": notice_h,
            "hours_before": hours_before,
            "urgent": late and kind == "SICK",
            "blocked": blocked,
        }

    def preview_absence(self, scope: DataScope, from_date: date, to_date: date, kind: str) -> dict[str, Any]:
        ev = self._evaluate_absence(scope, from_date, to_date, kind)
        blocked = ev["blocked"]
        return {
            "from_date": from_date.isoformat(),
            "to_date": to_date.isoformat(),
            "affected_shifts": [self._shift_item(x) for x in ev["affected"]],
            "urgent": ev["urgent"],
            "notice_hours": ev["notice_hours"],
            "hours_until_first_shift": (
                None if ev["hours_before"] is None else max(0, int(ev["hours_before"]))
            ),
            "blocked_code": blocked[1] if blocked else None,
            "blocked_message": blocked[3] if blocked else None,
        }

    def create_absence(self, scope: DataScope, body: CreateStaffAbsenceRequest) -> dict[str, Any]:
        ev = self._evaluate_absence(scope, body.from_date, body.to_date, body.kind)
        if ev["blocked"]:
            status, code, title, detail = ev["blocked"]
            raise ProblemException(status=status, code=code, title=title, detail=detail)
        urgent = ev["urgent"]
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
        if body.images_base64:
            save_attachments(
                self.db,
                entity_type=ENTITY_STAFF_ABSENCE,
                entity_id=aid,
                uploaded_by=scope.user_id,
                images_base64=body.images_base64,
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
                        "body": f"Nhân viên gửi đơn {ABSENCE_KIND_LABELS[body.kind]} từ {body.from_date:%d/%m} đến {body.to_date:%d/%m}.",
                        "data": json.dumps({"absence_id": str(aid), "urgent": urgent, "audience": "ADMIN"}),
                    },
                )
        row = self._absence_rows(scope.user_id, aid)[0]
        att_map = list_attachments_map(self.db, ENTITY_STAFF_ABSENCE, [aid])
        return self._absence_item(row, att_map[aid])

    def get_absence_attachment(
        self, scope: DataScope, absence_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> tuple[bytes, str]:
        owner = self.db.execute(
            text("SELECT user_id FROM staff_absences WHERE id = :id"),
            {"id": absence_id},
        ).scalar_one_or_none()
        if owner is None or owner != scope.user_id:
            raise not_found("Đơn xin nghỉ")
        return get_entity_attachment(
            self.db,
            entity_type=ENTITY_STAFF_ABSENCE,
            entity_id=absence_id,
            attachment_id=attachment_id,
        )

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
        return self._absence_item(self._absence_rows(scope.user_id, absence_id)[0])

    def _ticket_items(self, user_id: uuid.UUID, ticket_id: uuid.UUID | None = None) -> list[dict[str, Any]]:
        clause = "AND st.id = :id" if ticket_id else ""
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT st.id, st.kind, st.description, st.during_shift, st.status, st.resolution,
                           st.created_at, st.resolved_at, st.device_id, d.name AS device_name,
                           h.full_name AS handled_by_name
                    FROM support_tickets st
                    LEFT JOIN devices d ON d.id = st.device_id
                    LEFT JOIN users h ON h.id = st.handled_by
                    WHERE st.user_id = :uid {clause}
                    ORDER BY st.created_at DESC
                    """
                ),
                {"uid": user_id, "id": ticket_id},
            )
            .mappings()
            .all()
        )
        ticket_ids = [r["id"] for r in rows]
        messages = list_messages(self.db, ticket_ids)
        attachments = list_attachments_map(self.db, ENTITY_SUPPORT_TICKET, ticket_ids)
        return [
            {
                "id": str(r["id"]),
                "messages": messages[r["id"]],
                "attachments": attachments[r["id"]],
                "kind": r["kind"],
                "description": r["description"],
                "during_shift": bool(r["during_shift"]),
                "status": r["status"],
                "resolution": r["resolution"],
                "device_id": str(r["device_id"]) if r["device_id"] else None,
                "device_name": r["device_name"],
                "handled_by_name": r["handled_by_name"],
                "created_at": r["created_at"].isoformat(),
                "resolved_at": r["resolved_at"].isoformat() if r["resolved_at"] else None,
            }
            for r in rows
        ]

    def list_support_tickets(self, scope: DataScope) -> dict[str, Any]:
        return {"items": self._ticket_items(scope.user_id)}

    def create_support_ticket(self, scope: DataScope, body: CreateStaffTicketRequest) -> dict[str, Any]:
        if body.device_id is not None:
            # Chỉ gắn được máy chính người gửi đã từng mở ca
            used = self.db.execute(
                text("SELECT 1 FROM shifts WHERE user_id = :uid AND device_id = :did LIMIT 1"),
                {"uid": scope.user_id, "did": body.device_id},
            ).scalar_one_or_none()
            if not used:
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Máy không hợp lệ",
                    detail="Chỉ gắn được máy bạn đã dùng.",
                )
        tid = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO support_tickets (
                    id, user_id, company_id, device_id, kind, description, during_shift, status
                ) VALUES (
                    :id, :uid, :cid, :did, :kind, :desc, :during, 'OPEN'
                )
                """
            ),
            {
                "id": tid,
                "uid": scope.user_id,
                "cid": scope.company_id,
                "did": body.device_id,
                "kind": body.kind,
                "desc": body.description.strip(),
                "during": self._has_open_shift(scope.user_id),
            },
        )
        if body.images_base64:
            save_attachments(
                self.db,
                entity_type=ENTITY_SUPPORT_TICKET,
                entity_id=tid,
                uploaded_by=scope.user_id,
                images_base64=body.images_base64,
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SUPPORT_TICKET_CREATE",
            entity="SUPPORT_TICKET",
            entity_id=tid,
            after={"kind": body.kind},
            reference=str(tid),
        )
        return self._ticket_items(scope.user_id, tid)[0]

    def _own_ticket_for_update(self, scope: DataScope, ticket_id: uuid.UUID) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    "SELECT id, user_id, status, description, resolved_at FROM support_tickets "
                    "WHERE id = :id FOR UPDATE"
                ),
                {"id": ticket_id},
            )
            .mappings()
            .first()
        )
        if not row or row["user_id"] != scope.user_id:
            raise not_found("Yêu cầu hỗ trợ")
        return dict(row)

    def _append_note(self, row: dict[str, Any], label: str, note: str) -> None:
        stamp = datetime.now(self._tz()).strftime("%d/%m %H:%M")
        desc = f"{row['description']}\n[{label} {stamp}] {note}"
        if len(desc) > MAX_TICKET_DESCRIPTION:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Nội dung quá dài",
                detail="Yêu cầu này đã quá dài, hãy gửi yêu cầu mới.",
            )
        self.db.execute(
            text("UPDATE support_tickets SET description = :d WHERE id = :id"),
            {"id": row["id"], "d": desc},
        )

    def add_ticket_note(
        self, scope: DataScope, ticket_id: uuid.UUID, body: AddStaffTicketNoteRequest
    ) -> dict[str, Any]:
        row = self._own_ticket_for_update(scope, ticket_id)
        if row["status"] == "RESOLVED":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Yêu cầu đã xong",
                detail="Yêu cầu đã xử lý xong; hãy mở lại hoặc gửi yêu cầu mới.",
            )
        add_message(
            self.db,
            ticket=row,
            author_id=scope.user_id,
            from_it=False,
            body=body.note,
            images_base64=body.images_base64,
        )
        return self._ticket_items(scope.user_id, ticket_id)[0]

    def get_ticket_attachment(
        self, scope: DataScope, ticket_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> tuple[bytes, str]:
        owner = self.db.execute(
            text("SELECT user_id FROM support_tickets WHERE id = :id"),
            {"id": ticket_id},
        ).scalar_one_or_none()
        if owner is None or owner != scope.user_id:
            raise not_found("Yêu cầu hỗ trợ")
        return get_ticket_attachment(self.db, ticket_id=ticket_id, attachment_id=attachment_id)

    def reopen_support_ticket(
        self, scope: DataScope, ticket_id: uuid.UUID, body: ReopenStaffTicketRequest
    ) -> dict[str, Any]:
        row = self._own_ticket_for_update(scope, ticket_id)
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
        if body.reason and body.reason.strip():
            self._append_note(row, "Mở lại", body.reason.strip())
        self.db.execute(
            text("UPDATE support_tickets SET status = 'OPEN', resolved_at = NULL WHERE id = :id"),
            {"id": ticket_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SUPPORT_TICKET_REOPEN",
            entity="SUPPORT_TICKET",
            entity_id=ticket_id,
            reference=str(ticket_id),
        )
        return self._ticket_items(scope.user_id, ticket_id)[0]
