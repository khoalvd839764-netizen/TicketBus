from __future__ import annotations

import base64
import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    CreatePayRateBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    MoveShiftTripsBody,
    ReplaceShiftBody,
    ReviewAbsenceBody,
)

OPS_SETTING_KEYS = {
    "MAX_WORK_HOURS_DAY": (1, 24),
    "MIN_REST_HOURS": (0, 24),
    "LEAVE_NOTICE_HOURS": (0, 168),
    "TRIP_MATCH_MINUTES": (5, 180),
}


def _today_vn() -> date:
    return datetime.now(ZoneInfo(get_settings().business_timezone)).date()


def _day_type_for(d: date) -> str:
    wd = d.weekday()
    if wd == 5:
        return "SATURDAY"
    if wd == 6:
        return "SUNDAY_HOLIDAY"
    return "WEEKDAY"


def _parse_hhmm(val: str) -> time:
    try:
        parts = val.strip().split(":")
        return time(int(parts[0]), int(parts[1]))
    except Exception as exc:
        raise ProblemException(
            status=422,
            code="VALIDATION_ERROR",
            title="Giờ không hợp lệ",
            detail=f"Giờ '{val}' phải có dạng HH:MM.",
        ) from exc


def _add_minutes(t: time, minutes: int) -> time:
    total = t.hour * 60 + t.minute + minutes
    total = total % (24 * 60)
    return time(total // 60, total % 60)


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


class Be09Service:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.tz = ZoneInfo(get_settings().business_timezone)

    # ---------- OpsSettings ----------
    def get_ops_settings(self) -> dict[str, str]:
        rows = self.db.execute(text("SELECT key, value FROM ops_settings ORDER BY key")).all()
        out = {
            "MAX_WORK_HOURS_DAY": "10",
            "MIN_REST_HOURS": "10",
            "LEAVE_NOTICE_HOURS": "24",
            "TRIP_MATCH_MINUTES": "30",
        }
        for k, v in rows:
            out[str(k)] = str(v)
        return out

    def _ops_int(self, key: str, default: int) -> int:
        val = self.db.execute(text("SELECT value FROM ops_settings WHERE key = :k"), {"k": key}).scalar_one_or_none()
        try:
            return int(val) if val is not None else default
        except ValueError:
            return default

    def update_ops_settings(self, scope: DataScope, settings: dict[str, str]) -> dict[str, str]:
        if not settings:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu dữ liệu", detail="Cần ít nhất một khóa cấu hình."
            )
        before = self.get_ops_settings()
        for k, v in settings.items():
            if k not in OPS_SETTING_KEYS:
                raise ProblemException(
                    status=422, code="VALIDATION_ERROR", title="Khóa không hợp lệ", detail=f"Không hỗ trợ khóa {k}."
                )
            lo, hi = OPS_SETTING_KEYS[k]
            try:
                iv = int(str(v).strip())
            except ValueError as exc:
                raise ProblemException(
                    status=422, code="VALIDATION_ERROR", title="Giá trị không hợp lệ", detail=f"{k} phải là số nguyên."
                ) from exc
            if not (lo <= iv <= hi):
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Giá trị ngoài phạm vi",
                    detail=f"{k} phải nằm trong [{lo}, {hi}].",
                )
            self.db.execute(
                text(
                    "INSERT INTO ops_settings (key, value) VALUES (:k, :v) "
                    "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value"
                ),
                {"k": k, "v": str(iv)},
            )
        after = self.get_ops_settings()
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="OPS_SETTINGS_UPDATE",
            entity="OPS_SETTINGS",
            entity_id=None,
            before=before,
            after=after,
        )
        self.db.commit()
        return after

    # ---------- Timetables & PlannedTrips ----------
    def _build_departure_times(self, mode: str, rules: dict[str, Any], departure_times: list[str] | None) -> list[time]:
        if mode == "LIST":
            raw = departure_times or rules.get("departure_times") or []
            if not isinstance(raw, list) or not raw:
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Thiếu giờ xuất bến",
                    detail="Chế độ LIST bắt buộc có danh sách departure_times.",
                )
            return sorted({_parse_hhmm(str(x)) for x in raw})

        first_s = rules.get("first_time") or "05:30"
        last_s = rules.get("last_time") or "21:00"
        headway = int(rules.get("headway_min") or 15)
        peak_headway = int(rules.get("peak_headway_min") or headway)
        peak_ranges = rules.get("peak_ranges") or [["06:30", "08:30"], ["16:30", "18:30"]]
        if headway < 1 or headway > 240 or peak_headway < 1 or peak_headway > 240:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Tần suất không hợp lệ", detail="Số phút mỗi chuyến phải từ 1 đến 240."
            )
        t_first = _parse_hhmm(str(first_s))
        t_last = _parse_hhmm(str(last_s))
        m_first = t_first.hour * 60 + t_first.minute
        m_last = t_last.hour * 60 + t_last.minute
        if m_last < m_first:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Khung giờ không hợp lệ", detail="Giờ cuối phải >= giờ đầu."
            )
        parsed_peaks: list[tuple[int, int]] = []
        for pr in peak_ranges:
            if isinstance(pr, (list, tuple)) and len(pr) == 2:
                p0, p1 = _parse_hhmm(str(pr[0])), _parse_hhmm(str(pr[1]))
                parsed_peaks.append((p0.hour * 60 + p0.minute, p1.hour * 60 + p1.minute))

        out: list[time] = []
        cur = m_first
        while cur <= m_last and len(out) < 300:
            out.append(time(cur // 60, cur % 60))
            in_peak = any(p0 <= cur <= p1 for p0, p1 in parsed_peaks)
            cur += peak_headway if in_peak else headway
        return out

    def list_timetables(
        self,
        *,
        route_id: uuid.UUID | None = None,
        day_type: str | None = None,
        direction: str | None = None,
        on_date: date | None = None,
    ) -> dict[str, Any]:
        clauses = ["1=1"]
        params: dict[str, Any] = {}
        if route_id:
            clauses.append("t.route_id = :rid")
            params["rid"] = route_id
        if day_type:
            clauses.append("t.day_type = :dt")
            params["dt"] = day_type
        if direction:
            clauses.append("t.direction = :dir")
            params["dir"] = direction
        if on_date:
            clauses.append("t.valid_from <= :d AND (t.valid_to IS NULL OR t.valid_to >= :d)")
            params["d"] = on_date
        rows = self.db.execute(
            text(
                f"""
                SELECT t.*, r.ref AS route_ref, r.name AS route_name,
                       (SELECT COUNT(*) FROM planned_trips pt WHERE pt.timetable_id = t.id) AS trips_count
                FROM timetables t
                JOIN routes r ON r.id = t.route_id
                WHERE {' AND '.join(clauses)}
                ORDER BY r.ref ASC, t.day_type ASC, t.direction ASC, t.valid_from DESC
                """
            ),
            params,
        ).mappings().all()
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "route_id": str(r["route_id"]),
                    "route_ref": r["route_ref"],
                    "route_name": r["route_name"],
                    "direction": r["direction"],
                    "day_type": r["day_type"],
                    "mode": r["mode"],
                    "headway_rules": r["headway_rules"],
                    "valid_from": r["valid_from"].isoformat(),
                    "valid_to": r["valid_to"].isoformat() if r["valid_to"] else None,
                    "trips_count": int(r["trips_count"]),
                }
                for r in rows
            ]
        }

    def create_timetable(self, scope: DataScope, body: CreateTimetableBody) -> dict[str, Any]:
        route = self.db.execute(
            text("SELECT id, ref, name FROM routes WHERE id = :id"), {"id": body.route_id}
        ).mappings().first()
        if not route:
            raise not_found("Tuyến")
        rules = dict(body.headway_rules or {})
        rules.setdefault("duration_min", body.duration_min)
        if body.departure_times:
            rules["departure_times"] = body.departure_times
        deps = self._build_departure_times(body.mode, rules, body.departure_times)
        if not deps:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Không sinh được chuyến", detail="Lịch chạy không có chuyến nào."
            )
        # Đóng bản cũ có hiệu lực trước valid_from
        self.db.execute(
            text(
                """
                UPDATE timetables
                SET valid_to = :prev_to
                WHERE route_id = :rid AND direction = :dir AND day_type = :dt
                  AND valid_from < :vf AND (valid_to IS NULL OR valid_to >= :vf)
                """
            ),
            {
                "prev_to": body.valid_from - timedelta(days=1),
                "rid": body.route_id,
                "dir": body.direction,
                "dt": body.day_type,
                "vf": body.valid_from,
            },
        )
        tt_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO timetables (id, route_id, direction, day_type, mode, headway_rules, valid_from)
                VALUES (:id, :rid, :dir, :dt, :mode, CAST(:rules AS jsonb), :vf)
                """
            ),
            {
                "id": tt_id,
                "rid": body.route_id,
                "dir": body.direction,
                "dt": body.day_type,
                "mode": body.mode,
                "rules": json.dumps(rules, ensure_ascii=False),
                "vf": body.valid_from,
            },
        )
        dur = int(rules.get("duration_min") or body.duration_min or 60)
        for dep in deps:
            arr = _add_minutes(dep, dur)
            self.db.execute(
                text(
                    "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) "
                    "VALUES (:id, :tid, :dep, :arr)"
                ),
                {"id": uuid.uuid4(), "tid": tt_id, "dep": dep, "arr": arr},
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="TIMETABLE_CREATE",
            entity="TIMETABLE",
            entity_id=tt_id,
            after={"route_id": str(body.route_id), "direction": body.direction, "day_type": body.day_type, "trips": len(deps)},
        )
        self.db.commit()
        return {
            "id": str(tt_id),
            "route_id": str(body.route_id),
            "route_ref": route["ref"],
            "route_name": route["name"],
            "direction": body.direction,
            "day_type": body.day_type,
            "mode": body.mode,
            "headway_rules": rules,
            "valid_from": body.valid_from.isoformat(),
            "valid_to": None,
            "trips_count": len(deps),
        }

    def list_timetable_trips(self, timetable_id: uuid.UUID) -> dict[str, Any]:
        tt = self.db.execute(text("SELECT id FROM timetables WHERE id = :id"), {"id": timetable_id}).first()
        if not tt:
            raise not_found("Lịch chạy")
        rows = self.db.execute(
            text(
                "SELECT id, departure_time, arrival_time FROM planned_trips "
                "WHERE timetable_id = :id ORDER BY departure_time ASC"
            ),
            {"id": timetable_id},
        ).mappings().all()
        return {
            "timetable_id": str(timetable_id),
            "items": [
                {
                    "id": str(r["id"]),
                    "departure_time": r["departure_time"].strftime("%H:%M"),
                    "arrival_time": r["arrival_time"].strftime("%H:%M"),
                }
                for r in rows
            ],
        }

    def regenerate_timetable_trips(self, scope: DataScope, timetable_id: uuid.UUID) -> dict[str, Any]:
        tt = self.db.execute(text("SELECT * FROM timetables WHERE id = :id"), {"id": timetable_id}).mappings().first()
        if not tt:
            raise not_found("Lịch chạy")
        used = self.db.execute(
            text(
                """
                SELECT COUNT(*) FROM shift_assignment_trips sat
                JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                WHERE pt.timetable_id = :id
                """
            ),
            {"id": timetable_id},
        ).scalar_one()
        if int(used) > 0:
            return self.list_timetable_trips(timetable_id)
        rules = tt["headway_rules"] or {}
        deps = self._build_departure_times(tt["mode"], rules, rules.get("departure_times"))
        dur = int(rules.get("duration_min") or 60)
        self.db.execute(text("DELETE FROM planned_trips WHERE timetable_id = :id"), {"id": timetable_id})
        for dep in deps:
            self.db.execute(
                text(
                    "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) "
                    "VALUES (:id, :tid, :dep, :arr)"
                ),
                {"id": uuid.uuid4(), "tid": timetable_id, "dep": dep, "arr": _add_minutes(dep, dur)},
            )
        self.db.commit()
        return self.list_timetable_trips(timetable_id)

    # ---------- Contract & Vehicle helpers (active once BE10 tables exist) ----------
    def _table_exists(self, name: str) -> bool:
        return bool(
            self.db.execute(text("SELECT to_regclass(:n) IS NOT NULL"), {"n": f"public.{name}"}).scalar_one()
        )

    def _check_company_route_contract(self, company_id: uuid.UUID, route_id: uuid.UUID, work_date: date) -> None:
        if self._table_exists("contract_routes"):
            has_any_contract = bool(
                self.db.execute(
                    text("SELECT 1 FROM contract_routes WHERE route_id = :rid LIMIT 1"),
                    {"rid": route_id},
                ).first()
            )
            if has_any_contract:
                ok = self.db.execute(
                    text(
                        """
                        SELECT 1
                        FROM contract_routes cr
                        JOIN company_contracts cc ON cc.id = cr.contract_id
                        WHERE cc.company_id = :cid
                          AND cr.route_id = :rid
                          AND cr.valid_from <= :d AND cr.valid_to >= :d
                          AND cc.starts_on <= :d AND cc.ends_on >= :d
                        LIMIT 1
                        """
                    ),
                    {"cid": company_id, "rid": route_id, "d": work_date},
                ).first()
                if not ok:
                    raise ProblemException(
                        status=403,
                        code="CONTRACT_ROUTE_FORBIDDEN",
                        title="Tuyến ngoài hợp đồng tại ngày phân ca",
                        detail=f"Đơn vị không có hợp đồng khai thác tuyến này vào ngày {work_date:%d/%m/%Y}.",
                    )
                return
        r_comp = self.db.execute(
            text("SELECT company_id FROM routes WHERE id = :rid"), {"rid": route_id}
        ).scalar_one_or_none()
        if r_comp and r_comp != company_id:
            raise ProblemException(
                status=403,
                code="CONTRACT_ROUTE_FORBIDDEN",
                title="Tuyến không thuộc đơn vị",
                detail="Đơn vị không khai thác tuyến này.",
            )

    def _check_vehicle_badge(self, company_id: uuid.UUID, vehicle_plate: str | None, work_date: date) -> None:
        if not vehicle_plate or not self._table_exists("vehicles"):
            return
        v = self.db.execute(
            text("SELECT id, company_id, status, badge_expires_on FROM vehicles WHERE plate = :p"),
            {"p": vehicle_plate.strip()},
        ).mappings().first()
        if not v:
            raise ProblemException(
                status=422,
                code="VEHICLE_NOT_FOUND",
                title="Xe không có trong danh sách",
                detail=f"Biển số {vehicle_plate} chưa được đăng ký trong danh sách xe của đơn vị.",
            )
        if v["company_id"] != company_id:
            raise ProblemException(
                status=403,
                code="FORBIDDEN",
                title="Xe không thuộc đơn vị",
                detail="Biển số xe thuộc đơn vị vận tải khác.",
            )
        if v["status"] != "ACTIVE" or v["badge_expires_on"] < work_date:
            raise ProblemException(
                status=422,
                code="VEHICLE_BADGE_EXPIRED",
                title="Xe ngừng hoạt động hoặc hết hạn phù hiệu",
                detail=f"Xe {vehicle_plate} đã ngừng dùng hoặc hết hạn phù hiệu vào ngày {work_date:%d/%m/%Y}.",
            )

    # ---------- Constraint Engine (Hard + Soft) ----------
    def validate_assignment_constraints(
        self,
        *,
        company_id: uuid.UUID,
        user_id: uuid.UUID,
        role: str,
        route_id: uuid.UUID | None,
        vehicle_plate: str | None,
        work_date: date,
        start_at: datetime,
        end_at: datetime,
        exclude_assignment_id: uuid.UUID | None = None,
        override_reason: str | None = None,
    ) -> list[str]:
        """Kiểm ràng buộc cứng (chặn ngay) và ràng buộc mềm (trả 422 nếu thiếu override_reason).
        Khóa hàng `users` FOR UPDATE để hai yêu cầu đồng thời không thể tạo ca trùng giờ.
        """
        # 1. Lock target user row to serialize concurrent assignments
        user = self.db.execute(
            text("SELECT id, company_id, status, full_name FROM users WHERE id = :uid FOR UPDATE"),
            {"uid": user_id},
        ).mappings().first()
        if not user:
            raise not_found("Nhân viên")
        if user["company_id"] != company_id:
            raise ProblemException(
                status=403, code="FORBIDDEN", title="Sai đơn vị", detail="Nhân viên không thuộc đơn vị này."
            )
        if user["status"] != "ACTIVE":
            raise ProblemException(
                status=409, code="USER_NOT_ACTIVE", title="Tài khoản không hoạt động", detail="Nhân viên đang bị khóa."
            )

        # 2. Hard: Role check
        has_role = self.db.execute(
            text("SELECT 1 FROM user_roles WHERE user_id = :u AND role = :r LIMIT 1"),
            {"u": user_id, "r": role},
        ).first()
        if not has_role:
            raise ProblemException(
                status=422,
                code="INVALID_ROLE",
                title="Sai vai trò",
                detail=f"Nhân viên không có vai trò {role} cho ca này.",
            )

        # 3. Hard: Contract route & vehicle badge
        if route_id:
            self._check_company_route_contract(company_id, route_id, work_date)
        self._check_vehicle_badge(company_id, vehicle_plate, work_date)

        # 4. Hard: Approved absence covering work_date
        on_leave = self.db.execute(
            text(
                """
                SELECT id FROM staff_absences
                WHERE user_id = :u AND status = 'APPROVED'
                  AND from_date <= :d AND to_date >= :d
                LIMIT 1
                """
            ),
            {"u": user_id, "d": work_date},
        ).first()
        if on_leave:
            raise ProblemException(
                status=409,
                code="STAFF_ON_LEAVE",
                title="Nhân viên đang nghỉ phép",
                detail=f"Nhân viên đã được duyệt nghỉ vào ngày {work_date:%d/%m/%Y}.",
            )

        # 5. Hard: Overlapping shift (supports overnight shifts across work_date boundary)
        overlap = self.db.execute(
            text(
                """
                SELECT id, start_at, end_at FROM shift_assignments
                WHERE user_id = :u
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  AND (:ex IS NULL OR id <> :ex)
                  AND start_at < :end_at AND end_at > :start_at
                LIMIT 1
                """
            ),
            {"u": user_id, "ex": exclude_assignment_id, "start_at": start_at, "end_at": end_at},
        ).first()
        if overlap:
            raise ProblemException(
                status=409,
                code="SHIFT_OVERLAP",
                title="Trùng giờ ca làm",
                detail="Nhân viên đã có ca làm trùng khung giờ này (kể cả ca vắt qua nửa đêm).",
            )

        # 6. Soft constraints: MAX_WORK_HOURS_DAY & MIN_REST_HOURS
        max_hours = self._ops_int("MAX_WORK_HOURS_DAY", 10)
        min_rest = self._ops_int("MIN_REST_HOURS", 10)
        warnings: list[str] = []

        same_day = self.db.execute(
            text(
                """
                SELECT start_at, end_at FROM shift_assignments
                WHERE user_id = :u
                  AND work_date = :d
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  AND (:ex IS NULL OR id <> :ex)
                """
            ),
            {"u": user_id, "d": work_date, "ex": exclude_assignment_id},
        ).mappings().all()
        total_sec = (end_at - start_at).total_seconds() + sum(
            (r["end_at"] - r["start_at"]).total_seconds() for r in same_day
        )
        if total_sec > max_hours * 3600:
            warnings.append(
                f"Vượt số giờ làm tối đa trong ngày ({total_sec / 3600:.1f}h > {max_hours}h)."
            )

        nearby = self.db.execute(
            text(
                """
                SELECT start_at, end_at FROM shift_assignments
                WHERE user_id = :u
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  AND (:ex IS NULL OR id <> :ex)
                  AND end_at >= :win_lo AND start_at <= :win_hi
                """
            ),
            {
                "u": user_id,
                "ex": exclude_assignment_id,
                "win_lo": start_at - timedelta(hours=min_rest + 1),
                "win_hi": end_at + timedelta(hours=min_rest + 1),
            },
        ).mappings().all()
        for r in nearby:
            gap_before = (start_at - r["end_at"]).total_seconds()
            gap_after = (r["start_at"] - end_at).total_seconds()
            if 0 <= gap_before < min_rest * 3600 or 0 <= gap_after < min_rest * 3600:
                warnings.append(f"Thời gian nghỉ giữa hai ca dưới {min_rest} giờ.")
                break

        if warnings and not (override_reason and override_reason.strip()):
            raise ProblemException(
                status=422,
                code="SOFT_CONSTRAINT_WARNING",
                title="Cảnh báo ràng buộc mềm",
                detail="; ".join(warnings),
            )
        return warnings

    # ---------- Generate shifts from timetable (AD9) ----------
    def generate_shifts_from_timetable(self, scope: DataScope, body: GenerateShiftsBody) -> dict[str, Any]:
        if not scope.company_id:
            raise ProblemException(status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ Quản lý đơn vị mới sinh ca.")
        self._check_company_route_contract(scope.company_id, body.route_id, body.work_date)

        # Idempotent check: if shifts with planned trips already exist for (company, route, work_date), return them
        existing = self.db.execute(
            text(
                """
                SELECT DISTINCT sa.id, sa.vehicle_plate, sa.start_at, sa.end_at, sa.status, sa.user_id,
                       (SELECT COUNT(*) FROM shift_assignment_trips sat WHERE sat.shift_assignment_id = sa.id) AS trip_count
                FROM shift_assignments sa
                JOIN shift_assignment_trips sat ON sat.shift_assignment_id = sa.id
                WHERE sa.company_id = :cid AND sa.route_id = :rid
                  AND sa.work_date = :d AND sa.status <> 'CANCELLED'
                ORDER BY sa.start_at ASC
                """
            ),
            {"cid": scope.company_id, "rid": body.route_id, "d": body.work_date},
        ).mappings().all()
        if existing:
            return {
                "idempotent": True,
                "warnings": [],
                "items": [
                    {
                        "id": str(r["id"]),
                        "vehicle_plate": r["vehicle_plate"],
                        "user_id": str(r["user_id"]) if r["user_id"] else None,
                        "start_at": r["start_at"].isoformat(),
                        "end_at": r["end_at"].isoformat(),
                        "status": r["status"],
                        "planned_trip_count": int(r["trip_count"]),
                    }
                    for r in existing
                ],
            }

        day_type = _day_type_for(body.work_date)
        planned = self.db.execute(
            text(
                """
                SELECT pt.id, pt.departure_time, pt.arrival_time, t.direction
                FROM planned_trips pt
                JOIN (
                    SELECT DISTINCT ON (direction) id, direction
                    FROM timetables
                    WHERE route_id = :rid AND day_type = :dt
                      AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                    ORDER BY direction, valid_from DESC
                ) t ON t.id = pt.timetable_id
                ORDER BY pt.departure_time ASC, t.direction ASC
                """
            ),
            {"rid": body.route_id, "dt": day_type, "d": body.work_date},
        ).mappings().all()
        if not planned:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Chưa có lịch chạy",
                detail=f"Tuyến chưa có lịch chạy áp dụng cho {day_type} ngày {body.work_date:%d/%m/%Y}.",
            )

        # B15: không tự sinh biển số tạm "XE-01"; thiếu xe thì báo lỗi
        plates = [p.strip() for p in (body.vehicle_plates or []) if p.strip()]
        if not plates and self._table_exists("vehicles"):
            v_rows = self.db.execute(
                text(
                    "SELECT plate FROM vehicles WHERE company_id = :cid AND status = 'ACTIVE' "
                    "AND badge_expires_on >= :d ORDER BY plate ASC LIMIT :n"
                ),
                {"cid": scope.company_id, "d": body.work_date, "n": body.num_vehicles},
            ).all()
            plates = [str(r[0]) for r in v_rows]
        if not plates:
            raise ProblemException(
                status=422,
                code="NO_VEHICLES_AVAILABLE",
                title="Không có xe khả dụng",
                detail="Đơn vị chưa có xe hoạt động và còn hạn phù hiệu để sinh ca.",
            )
        plates = plates[: body.num_vehicles]
        for pl in plates:
            self._check_vehicle_badge(scope.company_id, pl, body.work_date)

        # B16: xếp chuyến không chồng giờ trên cùng xe, ưu tiên xen kẽ chiều OUT/BACK
        # Nếu không đủ xe thì báo chuyến chưa xếp được
        vehicle_states: list[dict[str, Any]] = [
            {"plate": pl, "free_at": None, "last_dir": None, "trips": []}
            for pl in plates
        ]
        unassigned_trips: list[dict[str, Any]] = []
        for pt_row in planned:
            pt = dict(pt_row)
            # So bằng ngày giờ đầy đủ: chuyến qua nửa đêm kết thúc vào hôm sau
            dep = datetime.combine(body.work_date, pt["departure_time"], tzinfo=self.tz)
            arr = datetime.combine(body.work_date, pt["arrival_time"], tzinfo=self.tz)
            if arr <= dep:
                arr += timedelta(days=1)
            pt["starts_at"], pt["ends_at"] = dep, arr
            direction = pt["direction"]
            free_candidates = [
                vs for vs in vehicle_states if vs["free_at"] is None or vs["free_at"] <= dep
            ]
            if not free_candidates:
                unassigned_trips.append(
                    {
                        "planned_trip_id": str(pt["id"]),
                        "departure_time": dep.strftime("%H:%M"),
                        "arrival_time": arr.strftime("%H:%M"),
                        "direction": direction,
                    }
                )
                continue
            # Ưu tiên xe có chiều gần nhất khác chiều chuyến hiện tại (xen kẽ đi/về)
            alt_candidates = [vs for vs in free_candidates if vs["last_dir"] != direction]
            chosen = min(
                alt_candidates if alt_candidates else free_candidates,
                key=lambda vs: (len(vs["trips"]), vs["free_at"] or datetime.min.replace(tzinfo=self.tz)),
            )
            chosen["trips"].append(pt)
            chosen["free_at"] = arr
            chosen["last_dir"] = direction

        buckets: list[list[dict[str, Any]]] = [vs["trips"] for vs in vehicle_states]

        # Check reader warning for STOP_COUNT routes with READER enabled
        warnings: list[str] = []
        rv = self.db.execute(
            text(
                """
                SELECT rv.fare_mode, rv.exit_methods, r.exit_methods_suspended
                FROM routes r
                LEFT JOIN LATERAL (
                    SELECT fare_mode, exit_methods FROM route_versions
                    WHERE route_id = r.id AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                    ORDER BY valid_from DESC LIMIT 1
                ) rv ON TRUE
                WHERE r.id = :rid
                """
            ),
            {"rid": body.route_id, "d": body.work_date},
        ).mappings().first()
        reader_needed = bool(
            rv
            and rv["fare_mode"] == "STOP_COUNT"
            and "READER" not in (rv["exit_methods_suspended"] or "")
            and ((rv["exit_methods"] or "") == "" or "READER" in (rv["exit_methods"] or ""))
        )

        created_items: list[dict[str, Any]] = []
        for idx, bucket in enumerate(buckets):
            if not bucket:
                continue
            plate = plates[idx]
            if reader_needed:
                has_reader = self.db.execute(
                    text(
                        "SELECT 1 FROM devices WHERE kind = 'EXIT_READER' AND status = 'ACTIVE' "
                        "AND vehicle_plate = :p LIMIT 1"
                    ),
                    {"p": plate},
                ).first()
                if not has_reader:
                    warnings.append(f"Xe {plate} chưa có đầu đọc cửa ra đang hoạt động.")

            start_dt = min(x["starts_at"] for x in bucket)
            end_dt = max(x["ends_at"] for x in bucket)

            sa_id = uuid.uuid4()
            self.db.execute(
                text(
                    """
                    INSERT INTO shift_assignments
                        (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status)
                    VALUES (:id, NULL, :rid, :cid, :plate, :wd, 'CREW', :duty, TRUE, :s, :e, 'DRAFT')
                    """
                ),
                {
                    "id": sa_id,
                    "rid": body.route_id,
                    "cid": scope.company_id,
                    "plate": plate,
                    "wd": body.work_date,
                    "duty": body.duty,
                    "s": start_dt.astimezone(timezone.utc),
                    "e": end_dt.astimezone(timezone.utc),
                },
            )
            for pt in bucket:
                self.db.execute(
                    text(
                        "INSERT INTO shift_assignment_trips (shift_assignment_id, planned_trip_id) "
                        "VALUES (:sa, :pt)"
                    ),
                    {"sa": sa_id, "pt": pt["id"]},
                )
            created_items.append(
                {
                    "id": str(sa_id),
                    "vehicle_plate": plate,
                    "user_id": None,
                    "start_at": start_dt.astimezone(timezone.utc).isoformat(),
                    "end_at": end_dt.astimezone(timezone.utc).isoformat(),
                    "status": "DRAFT",
                    "planned_trip_count": len(bucket),
                }
            )

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFTS_GENERATE",
            entity="SHIFT_ASSIGNMENT",
            entity_id=None,
            after={"route_id": str(body.route_id), "work_date": body.work_date.isoformat(), "count": len(created_items)},
        )
        self.db.commit()
        if unassigned_trips:
            warnings.append(f"Còn {len(unassigned_trips)} chuyến chưa xếp được do thiếu xe khả dụng.")
        return {"idempotent": False, "warnings": warnings, "unassigned_trips": unassigned_trips, "items": created_items}

    def move_shift_trips(self, scope: DataScope, target_shift_id: uuid.UUID, body: MoveShiftTripsBody) -> dict[str, Any]:
        target = self.db.execute(
            text("SELECT * FROM shift_assignments WHERE id = :id FOR UPDATE"), {"id": target_shift_id}
        ).mappings().first()
        if not target:
            raise not_found("Ca phân công")
        assert_company_access(scope, target["company_id"], "Ca phân công")
        if target["status"] in ("OPEN", "DONE", "CANCELLED"):
            raise ProblemException(
                status=409, code="SHIFT_ALREADY_OPEN", title="Không thể sửa ca", detail="Ca đang mở hoặc đã đóng."
            )
        for pt_id in body.planned_trip_ids:
            # Kiểm tra ca nguồn chưa mở
            src = self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.status FROM shift_assignment_trips sat
                    JOIN shift_assignments sa ON sa.id = sat.shift_assignment_id
                    WHERE sat.planned_trip_id = :pt AND sa.work_date = :d AND sa.status <> 'CANCELLED'
                    """
                ),
                {"pt": pt_id, "d": target["work_date"]},
            ).mappings().first()
            if src and src["id"] != target_shift_id:
                if src["status"] in ("OPEN", "DONE"):
                    raise ProblemException(
                        status=409,
                        code="SHIFT_ALREADY_OPEN",
                        title="Ca nguồn đang mở",
                        detail="Không thể chuyển chuyến khỏi ca đang chạy.",
                    )
                self.db.execute(
                    text("DELETE FROM shift_assignment_trips WHERE shift_assignment_id = :sa AND planned_trip_id = :pt"),
                    {"sa": src["id"], "pt": pt_id},
                )
            self.db.execute(
                text(
                    "INSERT INTO shift_assignment_trips (shift_assignment_id, planned_trip_id) "
                    "VALUES (:sa, :pt) ON CONFLICT DO NOTHING"
                ),
                {"sa": target_shift_id, "pt": pt_id},
            )
        self.db.commit()
        cnt = self.db.execute(
            text("SELECT COUNT(*) FROM shift_assignment_trips WHERE shift_assignment_id = :id"),
            {"id": target_shift_id},
        ).scalar_one()
        return {"shift_assignment_id": str(target_shift_id), "planned_trip_count": int(cnt)}

    def assign_shift(self, scope: DataScope, assignment_id: uuid.UUID, body: AssignShiftBody) -> dict[str, Any]:
        sa = self.db.execute(
            text("SELECT * FROM shift_assignments WHERE id = :id FOR UPDATE"), {"id": assignment_id}
        ).mappings().first()
        if not sa:
            raise not_found("Ca phân công")
        assert_company_access(scope, sa["company_id"], "Ca phân công")
        if sa["status"] in ("OPEN", "DONE", "CANCELLED"):
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_OPEN",
                title="Ca đang mở hoặc đã đóng",
                detail="Không thể đổi người hay sửa ca đang chạy.",
            )
        start_at = body.start_at or sa["start_at"]
        end_at = body.end_at or sa["end_at"]
        if start_at.tzinfo is None:
            start_at = start_at.replace(tzinfo=timezone.utc)
        if end_at.tzinfo is None:
            end_at = end_at.replace(tzinfo=timezone.utc)
        if end_at <= start_at:
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Giờ không hợp lệ", detail="end_at phải > start_at.")
        plate = body.vehicle_plate.strip() if body.vehicle_plate else sa["vehicle_plate"]

        warnings = self.validate_assignment_constraints(
            company_id=sa["company_id"],
            user_id=body.user_id,
            role=sa["role"],
            route_id=sa["route_id"],
            vehicle_plate=plate,
            work_date=sa["work_date"],
            start_at=start_at,
            end_at=end_at,
            exclude_assignment_id=assignment_id,
            override_reason=body.override_reason,
        )
        self.db.execute(
            text(
                """
                UPDATE shift_assignments
                SET user_id = :uid, vehicle_plate = :plate, start_at = :s, end_at = :e,
                    status = 'PUBLISHED', override_reason = :ov
                WHERE id = :id
                """
            ),
            {
                "id": assignment_id,
                "uid": body.user_id,
                "plate": plate,
                "s": start_at,
                "e": end_at,
                "ov": body.override_reason.strip() if body.override_reason else None,
            },
        )
        # B14: gửi thông báo ca mới cho nhân viên được gán / thay ca
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :u, 'SHIFT_ASSIGNED', :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "u": body.user_id,
                "title": "Bạn có ca làm việc mới",
                "body": f"Ca ngày {sa['work_date']:%d/%m/%Y} (xe {plate or 'chưa gắn'}).",
                "data": json.dumps({"assignment_id": str(assignment_id), "audience": "STAFF"}),
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_ASSIGN",
            entity="SHIFT_ASSIGNMENT",
            entity_id=assignment_id,
            before={"user_id": str(sa["user_id"]) if sa["user_id"] else None, "vehicle_plate": sa["vehicle_plate"]},
            after={"user_id": str(body.user_id), "vehicle_plate": plate, "warnings": warnings},
            reason=body.override_reason,
        )
        self.db.commit()
        return {
            "id": str(assignment_id),
            "user_id": str(body.user_id),
            "vehicle_plate": plate,
            "start_at": start_at.isoformat(),
            "end_at": end_at.isoformat(),
            "status": "PUBLISHED",
            "warnings": warnings,
        }

    # ---------- Dispatch Today (AD1) ----------
    def dispatch_today(
        self, scope: DataScope, *, work_date: date | None = None, company_id: uuid.UUID | None = None
    ) -> dict[str, Any]:
        d = work_date or _today_vn()
        cid = company_id if scope.global_access else scope.company_id
        clauses = ["sa.work_date = :d", "sa.status <> 'CANCELLED'"]
        params: dict[str, Any] = {"d": d}
        if cid:
            clauses.append("sa.company_id = :cid")
            params["cid"] = cid
        rows = self.db.execute(
            text(
                f"""
                SELECT sa.*, u.full_name AS user_name, r.ref AS route_ref, r.name AS route_name,
                       sh.id AS shift_id, sh.status AS shift_status, sh.opened_at, sh.closed_at,
                       (SELECT COUNT(*) FROM shift_assignment_trips sat WHERE sat.shift_assignment_id = sa.id) AS planned_trips,
                       (SELECT COUNT(*) FROM trips tr WHERE tr.shift_id = sh.id) AS actual_trips
                FROM shift_assignments sa
                LEFT JOIN users u ON u.id = sa.user_id
                LEFT JOIN routes r ON r.id = sa.route_id
                LEFT JOIN LATERAL (
                    SELECT id, status, opened_at, closed_at FROM shifts
                    WHERE shift_assignment_id = sa.id ORDER BY opened_at DESC LIMIT 1
                ) sh ON TRUE
                WHERE {' AND '.join(clauses)}
                ORDER BY sa.start_at ASC, r.ref ASC
                """
            ),
            params,
        ).mappings().all()
        return {
            "date": d.isoformat(),
            "items": [
                {
                    "id": str(r["id"]),
                    "company_id": str(r["company_id"]),
                    "user_id": str(r["user_id"]) if r["user_id"] else None,
                    "user_name": r["user_name"],
                    "role": r["role"],
                    "duty": r["duty"],
                    "route": {"id": str(r["route_id"]), "ref": r["route_ref"], "name": r["route_name"]}
                    if r["route_id"]
                    else None,
                    "vehicle_plate": r["vehicle_plate"],
                    "start_at": r["start_at"].isoformat(),
                    "end_at": r["end_at"].isoformat(),
                    "status": r["status"],
                    "shift_id": str(r["shift_id"]) if r["shift_id"] else None,
                    "shift_status": r["shift_status"],
                    "planned_trips": int(r["planned_trips"]),
                    "actual_trips": int(r["actual_trips"]),
                }
                for r in rows
            ],
        }

    def list_replacements(self, scope: DataScope, assignment_id: uuid.UUID) -> dict[str, Any]:
        sa = self.db.execute(
            text("SELECT * FROM shift_assignments WHERE id = :id"), {"id": assignment_id}
        ).mappings().first()
        if not sa:
            raise not_found("Ca phân công")
        assert_company_access(scope, sa["company_id"], "Ca phân công")
        candidates = self.db.execute(
            text(
                """
                SELECT u.id, u.full_name, u.username
                FROM users u
                JOIN user_roles ur ON ur.user_id = u.id AND ur.role = :role
                WHERE u.company_id = :cid
                  AND u.status = 'ACTIVE'
                  AND (:cur_u IS NULL OR u.id <> :cur_u)
                  AND NOT EXISTS (
                      SELECT 1 FROM shift_assignments sa2
                      WHERE sa2.user_id = u.id
                        AND sa2.status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                        AND sa2.id <> :aid
                        AND sa2.start_at < :end_at AND sa2.end_at > :start_at
                  )
                  AND NOT EXISTS (
                      SELECT 1 FROM staff_absences ab
                      WHERE ab.user_id = u.id AND ab.status = 'APPROVED'
                        AND ab.from_date <= :wd AND ab.to_date >= :wd
                  )
                ORDER BY u.full_name ASC
                """
            ),
            {
                "role": sa["role"],
                "cid": sa["company_id"],
                "cur_u": sa["user_id"],
                "aid": assignment_id,
                "start_at": sa["start_at"],
                "end_at": sa["end_at"],
                "wd": sa["work_date"],
            },
        ).mappings().all()
        return {
            "assignment_id": str(assignment_id),
            "items": [
                {"id": str(c["id"]), "full_name": c["full_name"] or c["username"], "username": c["username"]}
                for c in candidates
            ],
        }

    def mark_absent(self, scope: DataScope, assignment_id: uuid.UUID, reason: str | None) -> dict[str, Any]:
        sa = self.db.execute(
            text("SELECT * FROM shift_assignments WHERE id = :id FOR UPDATE"), {"id": assignment_id}
        ).mappings().first()
        if not sa:
            raise not_found("Ca phân công")
        assert_company_access(scope, sa["company_id"], "Ca phân công")
        if sa["status"] in ("OPEN", "DONE"):
            raise ProblemException(
                status=409,
                code="SHIFT_ALREADY_OPEN",
                title="Ca đang chạy",
                detail="Không thể báo vắng hoặc đổi người cho ca đang mở.",
            )
        self.db.execute(
            text("UPDATE shift_assignments SET status = 'NEEDS_REPLACEMENT' WHERE id = :id"),
            {"id": assignment_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_MARK_ABSENT",
            entity="SHIFT_ASSIGNMENT",
            entity_id=assignment_id,
            before={"user_id": str(sa["user_id"]) if sa["user_id"] else None, "status": sa["status"]},
            after={"status": "NEEDS_REPLACEMENT"},
            reason=reason,
        )
        self.db.commit()
        repls = self.list_replacements(scope, assignment_id)["items"]
        return {"id": str(assignment_id), "status": "NEEDS_REPLACEMENT", "replacements": repls}

    def replace_shift_staff(self, scope: DataScope, assignment_id: uuid.UUID, body: ReplaceShiftBody) -> dict[str, Any]:
        return self.assign_shift(
            scope,
            assignment_id,
            AssignShiftBody(user_id=body.user_id, override_reason=body.override_reason),
        )

    def swap_vehicle(
        self, scope: DataScope, assignment_id: uuid.UUID, *, vehicle_plate: str, reason: str
    ) -> dict[str, Any]:
        """Ca đang mở không sửa (timetable-dispatch mục 5): kết ca rồi tạo ca mới."""
        new_plate = vehicle_plate.strip().upper()
        clean_reason = reason.strip() or "BREAKDOWN"
        if not new_plate:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu biển số xe thay thế", detail="Vui lòng chọn biển số xe thay thế."
            )
        # Khóa cả tổ (cùng xe, giờ chồng nhau) một lần theo id để hai yêu cầu không khóa chéo
        rows = self.db.execute(
            text(
                """
                SELECT s.* FROM shift_assignments t
                JOIN shift_assignments s ON s.id = t.id
                    OR (s.company_id = t.company_id AND s.vehicle_plate = t.vehicle_plate
                        AND s.status <> 'CANCELLED' AND s.start_at < t.end_at AND s.end_at > t.start_at)
                WHERE t.id = :id
                ORDER BY s.id
                FOR UPDATE OF s
                """
            ),
            {"id": assignment_id},
        ).mappings().all()
        target = next((r for r in rows if r["id"] == assignment_id), None)
        if not target:
            raise not_found("Ca phân công")
        assert_company_access(scope, target["company_id"], "Ca phân công")
        ids = [r["id"] for r in rows]
        started = self.db.execute(
            text("SELECT 1 FROM shifts WHERE shift_assignment_id = ANY(:ids) LIMIT 1"), {"ids": ids}
        ).first()
        if started or any(r["status"] in ("OPEN", "DONE", "CANCELLED") for r in rows):
            raise ProblemException(
                status=409,
                code="ASSIGNMENT_NOT_CHANGEABLE",
                title="Không đổi được xe của ca này",
                detail="Ca của tổ xe đã mở hoặc đã đóng. Hãy kết ca rồi tạo ca mới trên xe thay thế.",
            )
        old_plate = target["vehicle_plate"]
        vehicle = self.db.execute(
            text("SELECT plate, status FROM vehicles WHERE company_id = :cid AND UPPER(plate) = :plate FOR UPDATE"),
            {"cid": target["company_id"], "plate": new_plate},
        ).mappings().first()
        if not vehicle:
            raise not_found("Xe thay thế")
        plate = vehicle["plate"]
        if plate == old_plate:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Trùng xe hiện tại", detail="Ca đang dùng đúng xe này."
            )
        for r in rows:
            self._check_vehicle_badge(r["company_id"], plate, r["work_date"])
            busy = self.db.execute(
                text(
                    """
                    SELECT 1 FROM shift_assignments
                    WHERE vehicle_plate = :p AND id <> ALL(:ids) AND status NOT IN ('CANCELLED', 'DONE')
                      AND start_at < :e AND end_at > :s
                    LIMIT 1
                    """
                ),
                {"p": plate, "ids": ids, "s": r["start_at"], "e": r["end_at"]},
            ).first()
            if busy:
                raise ProblemException(
                    status=409,
                    code="VEHICLE_BUSY",
                    title="Xe đã có ca khác",
                    detail=f"Xe {plate} đã được phân cho ca khác trùng khung giờ.",
                )
        self.db.execute(
            text("UPDATE shift_assignments SET vehicle_plate = :plate WHERE id = ANY(:ids)"),
            {"plate": plate, "ids": ids},
        )
        for r in rows:
            if r["user_id"] and r["status"] == "PUBLISHED":
                self.db.execute(
                    text(
                        """
                        INSERT INTO notifications (id, user_id, kind, title, body, data)
                        VALUES (:id, :u, 'SHIFT_ASSIGNED', 'Ca của bạn đổi xe', :body, CAST(:data AS jsonb))
                        """
                    ),
                    {
                        "id": uuid.uuid4(),
                        "u": r["user_id"],
                        "body": f"Ca ngày {r['work_date']:%d/%m/%Y} chuyển sang xe {plate}.",
                        "data": json.dumps({"assignment_id": str(r["id"]), "audience": "STAFF"}),
                    },
                )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="DISPATCH_SWAP_VEHICLE",
            entity="SHIFT_ASSIGNMENT",
            entity_id=assignment_id,
            reason=clean_reason,
            before={"vehicle_plate": old_plate},
            after={"vehicle_plate": plate, "assignment_ids": [str(i) for i in ids]},
        )
        self.db.commit()
        return {
            "assignment_id": str(assignment_id),
            "old_vehicle_plate": old_plate,
            "vehicle_plate": plate,
            "updated_assignments": len(ids),
            "reason": clean_reason,
        }

    # ---------- Staff Absences (AD3) ----------
    def list_absences(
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
            clauses.append("ab.company_id = :cid")
            params["cid"] = cid
        if status:
            clauses.append("ab.status = :st")
            params["st"] = status
        rows = self.db.execute(
            text(
                f"""
                SELECT ab.*, u.full_name AS user_name, ur.full_name AS reviewed_by_name
                FROM staff_absences ab
                JOIN users u ON u.id = ab.user_id
                LEFT JOIN users ur ON ur.id = ab.reviewed_by
                WHERE {' AND '.join(clauses)}
                ORDER BY ab.urgent DESC, ab.created_at DESC
                LIMIT :lim OFFSET :off
                """
            ),
            params,
        ).mappings().all()
        items = [
            {
                "id": str(r["id"]),
                "user_id": str(r["user_id"]),
                "user_name": r["user_name"],
                "company_id": str(r["company_id"]),
                "from_date": r["from_date"].isoformat(),
                "to_date": r["to_date"].isoformat(),
                "kind": r["kind"],
                "reason": r["reason"],
                "urgent": bool(r["urgent"]),
                "status": r["status"],
                "reject_reason": r["reject_reason"],
                "reviewed_by_name": r["reviewed_by_name"],
                "created_at": r["created_at"].isoformat(),
                "reviewed_at": r["reviewed_at"].isoformat() if r["reviewed_at"] else None,
            }
            for r in rows[:safe_limit]
        ]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def review_absence(self, scope: DataScope, absence_id: uuid.UUID, body: ReviewAbsenceBody) -> dict[str, Any]:
        ab = self.db.execute(
            text("SELECT * FROM staff_absences WHERE id = :id FOR UPDATE"), {"id": absence_id}
        ).mappings().first()
        if not ab:
            raise not_found("Đơn xin nghỉ")
        assert_company_access(scope, ab["company_id"], "Đơn xin nghỉ")
        if ab["status"] != "PENDING":
            raise ProblemException(
                status=409, code="INVALID_STATUS", title="Đơn không còn chờ duyệt", detail=f"Trạng thái hiện tại: {ab['status']}."
            )
        # B14: đơn PENDING đã tới giờ ca đầu tiên bị ảnh hưởng → chuyển EXPIRED và chặn duyệt
        first_start = self.db.execute(
            text(
                """
                SELECT MIN(start_at) FROM shift_assignments
                WHERE user_id = :u AND work_date BETWEEN :d1 AND :d2
                  AND status IN ('DRAFT', 'PUBLISHED')
                """
            ),
            {"u": ab["user_id"], "d1": ab["from_date"], "d2": ab["to_date"]},
        ).scalar_one_or_none()
        if first_start is not None and first_start <= datetime.now(timezone.utc):
            self.db.execute(
                text("UPDATE staff_absences SET status = 'EXPIRED' WHERE id = :id"),
                {"id": absence_id},
            )
            self.db.commit()
            raise ProblemException(
                status=409,
                code="ABSENCE_EXPIRED",
                title="Đơn xin nghỉ đã hết hạn",
                detail="Đã tới giờ bắt đầu ca mà đơn chưa được xử lý.",
            )
        if body.decision == "REJECTED" and not (body.reject_reason and body.reject_reason.strip()):
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu lý do từ chối", detail="Bắt buộc ghi lý do từ chối."
            )
        self.db.execute(
            text(
                """
                UPDATE staff_absences
                SET status = :st, reviewed_by = :rb, reject_reason = :rr, reviewed_at = now()
                WHERE id = :id
                """
            ),
            {
                "id": absence_id,
                "st": body.decision,
                "rb": scope.user_id,
                "rr": body.reject_reason.strip() if body.decision == "REJECTED" and body.reject_reason else None,
            },
        )
        affected_shifts = 0
        if body.decision == "APPROVED":
            res = self.db.execute(
                text(
                    """
                    UPDATE shift_assignments
                    SET status = 'NEEDS_REPLACEMENT'
                    WHERE user_id = :u AND work_date BETWEEN :d1 AND :d2
                      AND status IN ('DRAFT', 'PUBLISHED')
                    """
                ),
                {"u": ab["user_id"], "d1": ab["from_date"], "d2": ab["to_date"]},
            )
            affected_shifts = res.rowcount or 0
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :u, 'ABSENCE_REVIEWED', :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "u": ab["user_id"],
                "title": "Đơn xin nghỉ đã được duyệt" if body.decision == "APPROVED" else "Đơn xin nghỉ bị từ chối",
                "body": (
                    f"Đơn nghỉ từ {ab['from_date']:%d/%m} đến {ab['to_date']:%d/%m} đã được duyệt."
                    if body.decision == "APPROVED"
                    else f"Lý do: {body.reject_reason}"
                ),
                "data": json.dumps({"absence_id": str(absence_id), "audience": "STAFF"}),
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action=f"ABSENCE_{body.decision}",
            entity="STAFF_ABSENCE",
            entity_id=absence_id,
            after={"decision": body.decision, "affected_shifts": affected_shifts},
            reason=body.reject_reason,
        )
        self.db.commit()
        return {"id": str(absence_id), "status": body.decision, "affected_shifts": affected_shifts}

    # ---------- PayRates & Payroll Preview (AD4, AD10) ----------
    def list_pay_rates(self, scope: DataScope, company_id: uuid.UUID | None = None) -> dict[str, Any]:
        cid = company_id if scope.global_access else scope.company_id
        clauses = ["1=1"]
        params: dict[str, Any] = {}
        if cid:
            clauses.append("company_id = :cid")
            params["cid"] = cid
        rows = self.db.execute(
            text(f"SELECT * FROM pay_rates WHERE {' AND '.join(clauses)} ORDER BY duty ASC, valid_from DESC"),
            params,
        ).mappings().all()
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "company_id": str(r["company_id"]),
                    "duty": r["duty"],
                    "unit": r["unit"],
                    "rate": int(r["rate"]),
                    "valid_from": r["valid_from"].isoformat(),
                    "valid_to": r["valid_to"].isoformat() if r["valid_to"] else None,
                }
                for r in rows
            ]
        }

    def create_pay_rate(self, scope: DataScope, body: CreatePayRateBody) -> dict[str, Any]:
        if not scope.company_id:
            raise ProblemException(status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ Quản lý đơn vị đặt đơn giá.")
        # Hai yêu cầu song song không được cùng tính là "lần đặt đầu tiên"
        self.db.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"pay_rate:{scope.company_id}:{body.duty}"}
        )
        # Đơn giá lùi ngày làm đổi lương tạm tính đã qua: chỉ lần đặt đầu tiên được lùi. CURRENT_DATE là ngày Việt Nam.
        backdated = self.db.execute(
            text(
                "SELECT CAST(:vf AS date) < CURRENT_DATE AND EXISTS"
                " (SELECT 1 FROM pay_rates WHERE company_id = :cid AND duty = :duty)"
            ),
            {"vf": body.valid_from, "cid": scope.company_id, "duty": body.duty},
        ).scalar_one()
        if backdated:
            raise ProblemException(
                status=422,
                code="PAY_RATE_BACKDATED",
                title="Ngày hiệu lực đã qua",
                detail="Đơn giá mới chỉ có hiệu lực từ hôm nay trở đi; chỉ lần đặt đầu tiên được lùi ngày.",
            )
        self.db.execute(
            text(
                """
                UPDATE pay_rates
                SET valid_to = :prev_to
                WHERE company_id = :cid AND duty = :duty
                  AND valid_from < :vf AND (valid_to IS NULL OR valid_to >= :vf)
                """
            ),
            {"prev_to": body.valid_from - timedelta(days=1), "cid": scope.company_id, "duty": body.duty, "vf": body.valid_from},
        )
        pr_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO pay_rates (id, company_id, duty, unit, rate, valid_from)
                VALUES (:id, :cid, :duty, :unit, :rate, :vf)
                """
            ),
            {
                "id": pr_id,
                "cid": scope.company_id,
                "duty": body.duty,
                "unit": body.unit,
                "rate": body.rate,
                "vf": body.valid_from,
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="PAY_RATE_CREATE",
            entity="PAY_RATE",
            entity_id=pr_id,
            after={"duty": body.duty, "unit": body.unit, "rate": body.rate, "valid_from": body.valid_from.isoformat()},
        )
        self.db.commit()
        return {
            "id": str(pr_id),
            "company_id": str(scope.company_id),
            "duty": body.duty,
            "unit": body.unit,
            "rate": body.rate,
            "valid_from": body.valid_from.isoformat(),
            "valid_to": None,
        }

    def payroll_preview(
        self, scope: DataScope, *, month: str, company_id: uuid.UUID | None = None
    ) -> dict[str, Any]:
        try:
            year_s, month_s = month.split("-")
            first_day = date(int(year_s), int(month_s), 1)
            next_month = date(int(year_s) + (1 if int(month_s) == 12 else 0), 1 if int(month_s) == 12 else int(month_s) + 1, 1)
            last_day = next_month - timedelta(days=1)
        except Exception as exc:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Tháng không hợp lệ", detail="month phải có dạng YYYY-MM."
            ) from exc

        cid = company_id if scope.global_access else scope.company_id
        clauses = ["sa.work_date BETWEEN :d1 AND :d2", "sa.user_id IS NOT NULL", "sa.status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')"]
        params: dict[str, Any] = {"d1": first_day, "d2": last_day}
        if cid:
            clauses.append("sa.company_id = :cid")
            params["cid"] = cid

        # B13: dùng chung hàm count_trips_for_assignment với App Nhân viên ([start_at, end_at), tài xế không giữ POS vẫn tính)
        from app.modules.scheduling.application.payroll import (
            count_trips_for_assignment,
            has_earned,
            paid_shift_hours,
        )

        rows = self.db.execute(
            text(
                f"""
                SELECT sa.id AS sa_id, sa.user_id, u.full_name, sa.company_id, sa.work_date,
                       sa.role, sa.vehicle_plate, sa.start_at, sa.end_at,
                       COALESCE(sa.duty, CASE WHEN sa.role = 'CASHIER' THEN 'CASHIER' ELSE 'ATTENDANT' END) AS eff_duty,
                       sh.worked_seconds,
                       pr.unit, COALESCE(pr.rate, 0) AS rate
                FROM shift_assignments sa
                JOIN users u ON u.id = sa.user_id
                LEFT JOIN LATERAL (
                    SELECT SUM(EXTRACT(EPOCH FROM (closed_at - opened_at))) AS worked_seconds FROM shifts
                    WHERE shift_assignment_id = sa.id AND closed_at IS NOT NULL
                ) sh ON TRUE
                LEFT JOIN LATERAL (
                    SELECT unit, rate FROM pay_rates
                    WHERE company_id = sa.company_id
                      AND duty = COALESCE(sa.duty, CASE WHEN sa.role = 'CASHIER' THEN 'CASHIER' ELSE 'ATTENDANT' END)
                      AND valid_from <= sa.work_date AND (valid_to IS NULL OR valid_to >= sa.work_date)
                    ORDER BY valid_from DESC LIMIT 1
                ) pr ON TRUE
                WHERE {' AND '.join(clauses)}
                  AND NOT EXISTS (
                      SELECT 1 FROM staff_absences ab
                      WHERE ab.user_id = sa.user_id AND ab.status = 'APPROVED'
                        AND ab.from_date <= sa.work_date AND ab.to_date >= sa.work_date
                  )
                ORDER BY u.full_name ASC, sa.work_date ASC
                """
            ),
            params,
        ).mappings().all()

        by_user: dict[str, dict[str, Any]] = {}
        for r in rows:
            trips_c = count_trips_for_assignment(
                self.db,
                role=r["role"],
                vehicle_plate=r["vehicle_plate"],
                start_at=r["start_at"],
                end_at=r["end_at"],
            )
            if not has_earned(trips_c, r["start_at"]):
                continue
            uid = str(r["user_id"])
            entry = by_user.setdefault(
                uid,
                {
                    "user_id": uid,
                    "full_name": r["full_name"],
                    "duty": r["eff_duty"],
                    "shifts_count": 0,
                    "trips_count": 0,
                    "hours": 0.0,
                    "estimated_pay": 0,
                },
            )
            rate = int(r["rate"] or 0)
            unit = r["unit"] or ("HOUR" if r["eff_duty"] == "CASHIER" else "TRIP")
            hrs = paid_shift_hours(r["eff_duty"], unit, r["start_at"], r["end_at"], r["worked_seconds"])
            pay = trips_c * rate if unit == "TRIP" else int(round(hrs * rate))
            entry["shifts_count"] += 1
            entry["trips_count"] += trips_c
            entry["hours"] = round(entry["hours"] + hrs, 2)
            entry["estimated_pay"] += pay

        items = list(by_user.values())
        return {
            "month": month,
            "total_estimated_pay": sum(x["estimated_pay"] for x in items),
            "items": items,
        }


def run_absence_expiry_job() -> int:
    """Việc định kỳ: chuyển đơn xin nghỉ PENDING đã tới giờ ca sang EXPIRED."""
    from app.core.database import get_app_engine

    now_utc = datetime.now(timezone.utc)
    expired = 0
    with Session(get_app_engine()) as db:
        rows = (
            db.execute(
                text(
                    """
                    SELECT a.id,
                           (SELECT MIN(sa.start_at) FROM shift_assignments sa
                            WHERE sa.user_id = a.user_id
                              AND sa.work_date BETWEEN a.from_date AND a.to_date
                              AND sa.status IN ('DRAFT', 'PUBLISHED')) AS first_start
                    FROM staff_absences a
                    WHERE a.status = 'PENDING'
                    """
                )
            )
            .mappings()
            .all()
        )
        for r in rows:
            if r["first_start"] is not None and r["first_start"] <= now_utc:
                db.execute(
                    text("UPDATE staff_absences SET status = 'EXPIRED' WHERE id = :id"),
                    {"id": r["id"]},
                )
                expired += 1
        if expired:
            db.commit()
    return expired
