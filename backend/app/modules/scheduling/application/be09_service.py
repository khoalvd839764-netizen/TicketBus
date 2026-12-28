from __future__ import annotations

import base64
import calendar
import csv
import io
import json
import re
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.attachments import (
    ENTITY_STAFF_ABSENCE,
    get_entity_attachment,
    list_attachments_map,
)
from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    ClosePayBonusRuleBody,
    CreatePayAdjustmentBody,
    CreatePayBonusRuleBody,
    CreatePayRateBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    ImportTimetablesCsvBody,
    MoveShiftTripsBody,
    ReplaceShiftBody,
    ReviewAbsenceBody,
    ReviewPayAdjustmentBody,
    UpdateTimetableBody,
    VoidPayAdjustmentBody,
)

OPS_SETTING_KEYS = {
    "MAX_WORK_HOURS_DAY": (1, 24),
    "MAX_WORK_HOURS_WEEK": (1, 168),
    "MIN_REST_HOURS": (0, 24),
    "MAX_DRIVING_CONTINUOUS_HOURS": (1, 12),
    "LEAVE_NOTICE_HOURS": (0, 168),
    "TRIP_MATCH_MINUTES": (5, 180),
}

DEFAULT_OPS_SETTINGS = {
    "MAX_WORK_HOURS_DAY": "10",
    "MAX_WORK_HOURS_WEEK": "48",
    "MIN_REST_HOURS": "12",
    "MAX_DRIVING_CONTINUOUS_HOURS": "4",
    "LEAVE_NOTICE_HOURS": "24",
    "TRIP_MATCH_MINUTES": "30",
}

CONTINUOUS_DRIVING_BREAK_MINUTES = 15


def _max_continuous_driving_seconds(
    intervals: list[tuple[datetime, datetime]],
    break_minutes: int = CONTINUOUS_DRIVING_BREAK_MINUTES,
) -> float:
    """Tổng thời lượng chuỗi lái liên tục dài nhất.
    Hai chuyến có khoảng nghỉ giữa giờ đến chuyến trước và giờ đi chuyến sau dưới 15 phút tính là lái liên tục.
    """
    if not intervals:
        return 0.0
    ordered = sorted(intervals, key=lambda x: (x[0], x[1]))
    break_sec = break_minutes * 60
    cur_sum = (ordered[0][1] - ordered[0][0]).total_seconds()
    cur_end = ordered[0][1]
    best = cur_sum
    for dep, arr in ordered[1:]:
        dur = (arr - dep).total_seconds()
        gap = (dep - cur_end).total_seconds()
        if gap < break_sec:
            cur_sum += dur
            if arr > cur_end:
                cur_end = arr
        else:
            cur_sum = dur
            cur_end = arr
        if cur_sum > best:
            best = cur_sum
    return best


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
        out = dict(DEFAULT_OPS_SETTINGS)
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
                m0, m1 = p0.hour * 60 + p0.minute, p1.hour * 60 + p1.minute
                if m1 < m0:
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Khung giờ cao điểm không hợp lệ",
                        detail="Giờ kết thúc cao điểm phải lớn hơn hoặc bằng giờ bắt đầu.",
                    )
                parsed_peaks.append((m0, m1))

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

    def _timetable_in_use(self, timetable_id: uuid.UUID) -> bool:
        used_sat = self.db.execute(
            text(
                """
                SELECT 1 FROM shift_assignment_trips sat
                JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                WHERE pt.timetable_id = :id
                LIMIT 1
                """
            ),
            {"id": timetable_id},
        ).first()
        if used_sat:
            return True
        used_trips = self.db.execute(
            text(
                """
                SELECT 1 FROM trips t
                JOIN planned_trips pt ON pt.id = t.planned_trip_id
                WHERE pt.timetable_id = :id
                LIMIT 1
                """
            ),
            {"id": timetable_id},
        ).first()
        return bool(used_trips)

    def _validate_duration_min(self, raw_dur: Any) -> int:
        if raw_dur is None or str(raw_dur).strip() == "":
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thiếu thời gian chạy",
                detail="Bắt buộc nhập thời gian chạy một chuyến (từ 5 đến 300 phút).",
            )
        try:
            dur = int(raw_dur)
        except (TypeError, ValueError) as exc:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thời gian chạy không hợp lệ",
                detail="Thời gian chạy một chuyến phải là số nguyên từ 5 đến 300 phút.",
            ) from exc
        if not (5 <= dur <= 300):
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thời gian chạy không hợp lệ",
                detail="Thời gian chạy một chuyến phải từ 5 đến 300 phút.",
            )
        return dur

    def _lock_timetable_chain(self, route_id: uuid.UUID, direction: str, day_type: str) -> None:
        lock_key = f"timetable:{route_id}:{direction}:{day_type}"
        self.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": lock_key})

    def _recompute_timetable_chain(
        self,
        route_id: uuid.UUID,
        direction: str,
        day_type: str,
        *,
        released_prev_end: date | None = None,
        released_new_to: date | None = None,
        reset_id: uuid.UUID | None = None,
    ) -> dict[uuid.UUID, date | None]:
        """Sắp lại valid_to cho cả chuỗi (tuyến, chiều, loại ngày) theo thứ tự valid_from tăng dần.

        - Bản sau bắt đầu ngày nào thì bản trước kết thúc ngày hôm trước (không chồng khoảng ngày).
        - Không đổi valid_from hay nội dung của phiên bản nào.
        - Giữ nguyên khoảng trống có chủ ý (valid_to < valid_from kế tiếp - 1), trừ khi
          released_prev_end khớp đúng valid_to của bản liền trước của bản vừa bị xóa/dời.
        """
        rows = self.db.execute(
            text(
                """
                SELECT id, valid_from, valid_to
                FROM timetables
                WHERE route_id = :rid AND direction = :dir AND day_type = :dt
                ORDER BY valid_from ASC, id ASC
                FOR UPDATE
                """
            ),
            {"rid": route_id, "dir": direction, "dt": day_type},
        ).mappings().all()

        chain: list[dict[str, Any]] = [
            {"id": r["id"], "valid_from": r["valid_from"], "valid_to": r["valid_to"], "orig_vt": r["valid_to"]}
            for r in rows
        ]
        if released_prev_end is not None:
            for item in chain:
                if item["id"] != reset_id and item["valid_to"] == released_prev_end:
                    item["valid_to"] = released_new_to

        result: dict[uuid.UUID, date | None] = {}
        n = len(chain)
        for i, item in enumerate(chain):
            cur_vt: date | None = item["valid_to"]
            orig_vt: date | None = item["orig_vt"]
            is_reset = reset_id is not None and item["id"] == reset_id
            if i == n - 1:
                new_vt = None if (is_reset or cur_vt is None) else cur_vt
            else:
                next_vf: date = chain[i + 1]["valid_from"]
                max_vt = next_vf - timedelta(days=1)
                if is_reset or cur_vt is None or cur_vt > max_vt:
                    new_vt = max_vt
                else:
                    new_vt = cur_vt
            if new_vt != orig_vt:
                self.db.execute(
                    text("UPDATE timetables SET valid_to = :vt WHERE id = :id"),
                    {"vt": new_vt, "id": item["id"]},
                )
            result[item["id"]] = new_vt
        return result

    def _create_timetable_internal(
        self, scope: DataScope, body: CreateTimetableBody, *, commit: bool = True
    ) -> dict[str, Any]:
        if body.valid_from <= _today_vn():
            raise ProblemException(
                status=422,
                code="EFFECTIVE_DATE_INVALID",
                title="Ngày hiệu lực không hợp lệ",
                detail="Ngày hiệu lực của lịch chạy mới phải sau hôm nay.",
            )
        route = self.db.execute(
            text("SELECT id, ref, name FROM routes WHERE id = :id"), {"id": body.route_id}
        ).mappings().first()
        if not route:
            raise not_found("Tuyến")
        rules = dict(body.headway_rules or {})
        raw_dur = body.duration_min if body.duration_min is not None else rules.get("duration_min")
        dur = self._validate_duration_min(raw_dur)
        rules["duration_min"] = dur
        if body.departure_times:
            rules["departure_times"] = body.departure_times
        deps = self._build_departure_times(body.mode, rules, body.departure_times)
        if not deps:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Không sinh được chuyến", detail="Lịch chạy không có chuyến nào."
            )
        # Khóa theo cả chuỗi (tuyến, chiều, loại ngày) để thao tác đồng thời không tạo trùng hoặc chồng khoảng ngày
        self._lock_timetable_chain(body.route_id, body.direction, body.day_type)
        exists_dup = self.db.execute(
            text(
                """
                SELECT 1 FROM timetables
                WHERE route_id = :rid AND direction = :dir AND day_type = :dt AND valid_from = :vf
                LIMIT 1
                """
            ),
            {
                "rid": body.route_id,
                "dir": body.direction,
                "dt": body.day_type,
                "vf": body.valid_from,
            },
        ).first()
        if exists_dup:
            raise ProblemException(
                status=409,
                code="TIMETABLE_EXISTS",
                title="Lịch chạy đã tồn tại",
                detail="Đã có lịch chạy cùng tuyến, chiều, loại ngày và ngày hiệu lực này.",
            )
        tt_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO timetables (id, route_id, direction, day_type, mode, headway_rules, valid_from, valid_to)
                VALUES (:id, :rid, :dir, :dt, :mode, CAST(:rules AS jsonb), :vf, NULL)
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
        chain_vt = self._recompute_timetable_chain(
            body.route_id, body.direction, body.day_type, reset_id=tt_id
        )
        new_valid_to = chain_vt.get(tt_id)
        for dep in deps:
            arr = _add_minutes(dep, dur)
            self.db.execute(
                text(
                    "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) "
                    "VALUES (:id, :tid, :dep, :arr)"
                ),
                {"id": uuid.uuid4(), "tid": tt_id, "dep": dep, "arr": arr},
            )
        affected_rows = self.db.execute(
            text(
                """
                SELECT DISTINCT sa.work_date
                FROM shift_assignments sa
                JOIN shift_assignment_trips sat ON sat.shift_assignment_id = sa.id
                JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                JOIN timetables tt ON tt.id = pt.timetable_id
                WHERE sa.route_id = :rid
                  AND sa.work_date >= :vf
                  AND sa.status <> 'CANCELLED'
                  AND tt.direction = :dir
                  AND tt.day_type = :dt
                  AND tt.id <> :new_tid
                ORDER BY sa.work_date ASC
                """
            ),
            {
                "rid": body.route_id,
                "vf": body.valid_from,
                "dir": body.direction,
                "dt": body.day_type,
                "new_tid": tt_id,
            },
        ).all()
        affected_shift_dates = [r[0].isoformat() for r in affected_rows]
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="TIMETABLE_CREATE",
            entity="TIMETABLE",
            entity_id=tt_id,
            after={
                "route_id": str(body.route_id),
                "direction": body.direction,
                "day_type": body.day_type,
                "mode": body.mode,
                "valid_from": body.valid_from.isoformat(),
                "trips": len(deps),
                "affected_shift_dates": affected_shift_dates,
            },
        )
        if commit:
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
            "valid_to": new_valid_to.isoformat() if new_valid_to else None,
            "trips_count": len(deps),
            "affected_shift_dates": affected_shift_dates,
        }

    def create_timetable(self, scope: DataScope, body: CreateTimetableBody) -> dict[str, Any]:
        return self._create_timetable_internal(scope, body, commit=True)

    def update_timetable(
        self, scope: DataScope, timetable_id: uuid.UUID, body: UpdateTimetableBody
    ) -> dict[str, Any]:
        meta = self.db.execute(
            text("SELECT route_id, direction, day_type FROM timetables WHERE id = :id"),
            {"id": timetable_id},
        ).mappings().first()
        if not meta:
            raise not_found("Lịch chạy")
        self._lock_timetable_chain(meta["route_id"], meta["direction"], meta["day_type"])
        tt = self.db.execute(
            text(
                """
                SELECT t.*, r.ref AS route_ref, r.name AS route_name
                FROM timetables t
                JOIN routes r ON r.id = t.route_id
                WHERE t.id = :id
                FOR UPDATE OF t
                """
            ),
            {"id": timetable_id},
        ).mappings().first()
        if not tt:
            raise not_found("Lịch chạy")
        old_vf: date = tt["valid_from"]
        old_vt: date | None = tt["valid_to"]
        if old_vf <= _today_vn():
            raise ProblemException(
                status=409,
                code="TIMETABLE_ACTIVE",
                title="Lịch chạy đã có hiệu lực",
                detail="Lịch chạy đã có hiệu lực không thể sửa trực tiếp; hãy tạo phiên bản mới.",
            )
        if self._timetable_in_use(timetable_id):
            raise ProblemException(
                status=409,
                code="TIMETABLE_IN_USE",
                title="Lịch chạy đã sinh ca",
                detail="Lịch chạy đã được dùng để sinh ca nên không thể sửa trực tiếp; hãy tạo phiên bản mới.",
            )

        new_mode = body.mode or tt["mode"]
        new_vf = body.valid_from or old_vf
        if new_vf <= _today_vn():
            raise ProblemException(
                status=422,
                code="EFFECTIVE_DATE_INVALID",
                title="Ngày hiệu lực không hợp lệ",
                detail="Ngày hiệu lực của lịch chạy phải sau hôm nay.",
            )

        base_rules = dict(tt["headway_rules"] or {})
        new_rules = dict(body.headway_rules) if body.headway_rules is not None else base_rules
        raw_dur = (
            body.duration_min
            if body.duration_min is not None
            else (new_rules.get("duration_min") if "duration_min" in new_rules else base_rules.get("duration_min"))
        )
        dur = self._validate_duration_min(raw_dur)
        new_rules["duration_min"] = dur
        dep_times = body.departure_times
        if dep_times is not None:
            new_rules["departure_times"] = dep_times
        elif new_mode == "LIST" and "departure_times" not in new_rules and "departure_times" in base_rules:
            new_rules["departure_times"] = base_rules["departure_times"]

        deps = self._build_departure_times(new_mode, new_rules, dep_times)
        if not deps:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Không sinh được chuyến", detail="Lịch chạy không có chuyến nào."
            )

        if new_vf != old_vf:
            dup = self.db.execute(
                text(
                    """
                    SELECT 1 FROM timetables
                    WHERE route_id = :rid AND direction = :dir AND day_type = :dt
                      AND valid_from = :vf AND id <> :id
                    LIMIT 1
                    """
                ),
                {
                    "rid": tt["route_id"],
                    "dir": tt["direction"],
                    "dt": tt["day_type"],
                    "vf": new_vf,
                    "id": timetable_id,
                },
            ).first()
            if dup:
                raise ProblemException(
                    status=409,
                    code="TIMETABLE_EXISTS",
                    title="Lịch chạy đã tồn tại",
                    detail="Đã có lịch chạy cùng tuyến, chiều, loại ngày và ngày hiệu lực này.",
                )

        before = {
            "mode": tt["mode"],
            "valid_from": old_vf.isoformat(),
            "headway_rules": tt["headway_rules"],
        }
        self.db.execute(
            text(
                """
                UPDATE timetables
                SET mode = :mode, headway_rules = CAST(:rules AS jsonb), valid_from = :vf
                WHERE id = :id
                """
            ),
            {
                "id": timetable_id,
                "mode": new_mode,
                "rules": json.dumps(new_rules, ensure_ascii=False),
                "vf": new_vf,
            },
        )
        if new_vf != old_vf:
            chain_vt = self._recompute_timetable_chain(
                tt["route_id"],
                tt["direction"],
                tt["day_type"],
                released_prev_end=old_vf - timedelta(days=1),
                released_new_to=old_vt,
                reset_id=timetable_id,
            )
            new_vt = chain_vt.get(timetable_id)
        else:
            new_vt = old_vt
        self.db.execute(text("DELETE FROM planned_trips WHERE timetable_id = :id"), {"id": timetable_id})
        for dep in deps:
            self.db.execute(
                text(
                    "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) "
                    "VALUES (:id, :tid, :dep, :arr)"
                ),
                {"id": uuid.uuid4(), "tid": timetable_id, "dep": dep, "arr": _add_minutes(dep, dur)},
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="TIMETABLE_UPDATE",
            entity="TIMETABLE",
            entity_id=timetable_id,
            before=before,
            after={
                "mode": new_mode,
                "valid_from": new_vf.isoformat(),
                "trips": len(deps),
            },
        )
        self.db.commit()
        return {
            "id": str(timetable_id),
            "route_id": str(tt["route_id"]),
            "route_ref": tt["route_ref"],
            "route_name": tt["route_name"],
            "direction": tt["direction"],
            "day_type": tt["day_type"],
            "mode": new_mode,
            "headway_rules": new_rules,
            "valid_from": new_vf.isoformat(),
            "valid_to": new_vt.isoformat() if new_vt else None,
            "trips_count": len(deps),
            "affected_shift_dates": [],
        }

    def delete_timetable(self, scope: DataScope, timetable_id: uuid.UUID) -> dict[str, Any]:
        meta = self.db.execute(
            text("SELECT route_id, direction, day_type FROM timetables WHERE id = :id"),
            {"id": timetable_id},
        ).mappings().first()
        if not meta:
            raise not_found("Lịch chạy")
        self._lock_timetable_chain(meta["route_id"], meta["direction"], meta["day_type"])
        tt = self.db.execute(
            text("SELECT * FROM timetables WHERE id = :id FOR UPDATE"),
            {"id": timetable_id},
        ).mappings().first()
        if not tt:
            raise not_found("Lịch chạy")
        old_vf: date = tt["valid_from"]
        old_vt: date | None = tt["valid_to"]
        if old_vf <= _today_vn():
            raise ProblemException(
                status=409,
                code="TIMETABLE_ACTIVE",
                title="Lịch chạy đã có hiệu lực",
                detail="Chỉ được xóa lịch chạy chưa có hiệu lực; lịch đã hiệu lực phải tạo phiên bản mới.",
            )
        if self._timetable_in_use(timetable_id):
            raise ProblemException(
                status=409,
                code="TIMETABLE_IN_USE",
                title="Lịch chạy đã sinh ca",
                detail="Lịch chạy đã được dùng để sinh ca nên không thể xóa.",
            )
        self.db.execute(text("DELETE FROM timetables WHERE id = :id"), {"id": timetable_id})
        self._recompute_timetable_chain(
            tt["route_id"],
            tt["direction"],
            tt["day_type"],
            released_prev_end=old_vf - timedelta(days=1),
            released_new_to=old_vt,
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="TIMETABLE_DELETE",
            entity="TIMETABLE",
            entity_id=timetable_id,
            before={
                "route_id": str(tt["route_id"]),
                "direction": tt["direction"],
                "day_type": tt["day_type"],
                "mode": tt["mode"],
                "valid_from": old_vf.isoformat(),
            },
        )
        self.db.commit()
        return {"deleted": True, "id": str(timetable_id)}

    def import_timetables_csv(self, scope: DataScope, body: ImportTimetablesCsvBody) -> dict[str, Any]:
        raw_text = body.csv_text.lstrip("\ufeff").strip()
        if not raw_text:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Tệp CSV rỗng",
                detail="Vui lòng cung cấp nội dung CSV có dòng tiêu đề và ít nhất một dòng dữ liệu.",
            )
        reader = csv.DictReader(io.StringIO(raw_text))
        if not reader.fieldnames:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thiếu dòng tiêu đề",
                detail="Tệp CSV phải có dòng tiêu đề cột.",
            )
        norm_headers = {str(h).strip().lower() for h in reader.fieldnames if h}
        has_route_col = "route_ref" in norm_headers or "route_id" in norm_headers
        required_cols = {"direction", "day_type", "mode", "duration_min", "valid_from"}
        missing = sorted(required_cols - norm_headers)
        if not has_route_col:
            missing.insert(0, "route_ref")
        if missing:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thiếu cột bắt buộc",
                detail=f"Tệp CSV thiếu cột: {', '.join(missing)}.",
            )

        routes_rows = self.db.execute(text("SELECT id, ref, name FROM routes")).mappings().all()
        route_by_id = {str(r["id"]): r for r in routes_rows}
        route_by_ref = {str(r["ref"]).strip().upper(): r for r in routes_rows}

        raw_rows = list(reader)
        if not raw_rows:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Không có dòng dữ liệu",
                detail="Tệp CSV chỉ có dòng tiêu đề, chưa có dữ liệu lịch chạy.",
            )
        if len(raw_rows) > 200:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Vượt quá số dòng cho phép",
                detail="Mỗi lần nhập CSV tối đa 200 dòng.",
            )

        today = _today_vn()
        seen_keys: set[tuple[str, str, str, str]] = set()
        preview_items: list[dict[str, Any]] = []
        valid_bodies: list[CreateTimetableBody] = []

        for idx, raw in enumerate(raw_rows, start=2):
            row = {str(k).strip().lower(): (str(v).strip() if v is not None else "") for k, v in raw.items() if k}
            if not any(row.values()):
                continue
            r_ref_in = row.get("route_ref", "")
            r_id_in = row.get("route_id", "")
            direction = row.get("direction", "").upper()
            day_type = row.get("day_type", "").upper()
            mode = row.get("mode", "").upper()
            valid_from_s = row.get("valid_from", "")
            dur_s = row.get("duration_min", "")

            route = None
            err_code: str | None = None
            err_msg: str | None = None
            trips_count = 0
            first_time_out: str | None = None
            last_time_out: str | None = None
            parsed_dur: int | None = None
            parsed_vf: date | None = None
            tt_body: CreateTimetableBody | None = None

            try:
                if r_id_in:
                    route = route_by_id.get(r_id_in)
                elif r_ref_in:
                    route = route_by_ref.get(r_ref_in.upper())
                if not route:
                    raise ProblemException(
                        status=422,
                        code="NOT_FOUND",
                        title="Không tìm thấy tuyến",
                        detail=f"Không tìm thấy tuyến '{r_ref_in or r_id_in}'.",
                    )
                if direction not in ("OUT", "BACK"):
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Chiều không hợp lệ",
                        detail="Chiều (direction) phải là OUT hoặc BACK.",
                    )
                if day_type not in ("WEEKDAY", "SATURDAY", "SUNDAY_HOLIDAY"):
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Loại ngày không hợp lệ",
                        detail="day_type phải là WEEKDAY, SATURDAY hoặc SUNDAY_HOLIDAY.",
                    )
                if mode not in ("HEADWAY", "LIST"):
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Chế độ không hợp lệ",
                        detail="mode phải là HEADWAY hoặc LIST.",
                    )
                parsed_dur = self._validate_duration_min(dur_s)
                try:
                    parsed_vf = date.fromisoformat(valid_from_s)
                except ValueError as exc:
                    raise ProblemException(
                        status=422,
                        code="EFFECTIVE_DATE_INVALID",
                        title="Ngày hiệu lực sai định dạng",
                        detail="valid_from phải có dạng YYYY-MM-DD.",
                    ) from exc
                if parsed_vf <= today:
                    raise ProblemException(
                        status=422,
                        code="EFFECTIVE_DATE_INVALID",
                        title="Ngày hiệu lực không hợp lệ",
                        detail="Ngày hiệu lực của lịch chạy mới phải sau hôm nay.",
                    )

                rules: dict[str, Any] = {"duration_min": parsed_dur}
                dep_list: list[str] | None = None
                if mode == "LIST":
                    raw_deps = row.get("departure_times", "")
                    tokens = [t.strip() for t in re.split(r"[\s,;|]+", raw_deps) if t.strip()]
                    if not tokens:
                        raise ProblemException(
                            status=422,
                            code="VALIDATION_ERROR",
                            title="Thiếu giờ xuất bến",
                            detail="Chế độ LIST bắt buộc có cột departure_times.",
                        )
                    dep_list = [t for t in tokens]
                    rules["departure_times"] = dep_list
                else:
                    first_s = row.get("first_time", "")
                    last_s = row.get("last_time", "")
                    hw_s = row.get("headway_min", "")
                    if not first_s or not last_s or not hw_s:
                        raise ProblemException(
                            status=422,
                            code="VALIDATION_ERROR",
                            title="Thiếu thông số tần suất",
                            detail="Chế độ HEADWAY cần first_time, last_time và headway_min.",
                        )
                    try:
                        hw_i = int(hw_s)
                    except ValueError as exc:
                        raise ProblemException(
                            status=422,
                            code="VALIDATION_ERROR",
                            title="Tần suất không hợp lệ",
                            detail="headway_min phải là số nguyên.",
                        ) from exc
                    rules["first_time"] = first_s
                    rules["last_time"] = last_s
                    rules["headway_min"] = hw_i
                    peak_hw_s = row.get("peak_headway_min", "")
                    peak_ranges_s = row.get("peak_ranges", "")
                    if peak_hw_s:
                        try:
                            rules["peak_headway_min"] = int(peak_hw_s)
                        except ValueError as exc:
                            raise ProblemException(
                                status=422,
                                code="VALIDATION_ERROR",
                                title="Tần suất cao điểm không hợp lệ",
                                detail="peak_headway_min phải là số nguyên.",
                            ) from exc
                    if peak_ranges_s:
                        parsed_pr: list[list[str]] = []
                        for part in re.split(r"[;|]+", peak_ranges_s):
                            p = part.strip()
                            if not p:
                                continue
                            pair = [x.strip() for x in p.split("-")]
                            if len(pair) != 2:
                                raise ProblemException(
                                    status=422,
                                    code="VALIDATION_ERROR",
                                    title="Khung giờ cao điểm sai định dạng",
                                    detail=f"Khung cao điểm '{p}' phải có dạng HH:MM-HH:MM.",
                                )
                            parsed_pr.append(pair)
                        rules["peak_ranges"] = parsed_pr
                    else:
                        rules["peak_ranges"] = []

                deps = self._build_departure_times(mode, rules, dep_list)
                if not deps:
                    raise ProblemException(
                        status=422,
                        code="VALIDATION_ERROR",
                        title="Không sinh được chuyến",
                        detail="Dòng lịch chạy không sinh được chuyến nào.",
                    )
                trips_count = len(deps)
                first_time_out = deps[0].strftime("%H:%M")
                last_time_out = deps[-1].strftime("%H:%M")

                key = (str(route["id"]), direction, day_type, parsed_vf.isoformat())
                if key in seen_keys:
                    raise ProblemException(
                        status=409,
                        code="TIMETABLE_EXISTS",
                        title="Trùng dòng trong CSV",
                        detail="Trùng tuyến, chiều, loại ngày và ngày hiệu lực với dòng trước đó trong tệp CSV.",
                    )
                exists_dup = self.db.execute(
                    text(
                        """
                        SELECT 1 FROM timetables
                        WHERE route_id = :rid AND direction = :dir AND day_type = :dt AND valid_from = :vf
                        LIMIT 1
                        """
                    ),
                    {"rid": route["id"], "dir": direction, "dt": day_type, "vf": parsed_vf},
                ).first()
                if exists_dup:
                    raise ProblemException(
                        status=409,
                        code="TIMETABLE_EXISTS",
                        title="Lịch chạy đã tồn tại",
                        detail="Đã có lịch chạy cùng tuyến, chiều, loại ngày và ngày hiệu lực này.",
                    )
                seen_keys.add(key)
                tt_body = CreateTimetableBody(
                    route_id=route["id"],
                    direction=direction,  # type: ignore[arg-type]
                    day_type=day_type,  # type: ignore[arg-type]
                    mode=mode,  # type: ignore[arg-type]
                    headway_rules=rules,
                    departure_times=[d.strftime("%H:%M") for d in deps] if mode == "LIST" else None,
                    duration_min=parsed_dur,
                    valid_from=parsed_vf,
                )
            except ProblemException as exc:
                err_code = exc.code
                err_msg = exc.detail

            ok = err_code is None and tt_body is not None
            if ok and tt_body is not None:
                valid_bodies.append(tt_body)
            preview_items.append(
                {
                    "row": idx,
                    "route_ref": route["ref"] if route else (r_ref_in or r_id_in),
                    "route_name": route["name"] if route else None,
                    "direction": direction,
                    "day_type": day_type,
                    "mode": mode,
                    "valid_from": valid_from_s,
                    "duration_min": parsed_dur,
                    "trips_count": trips_count,
                    "first_time": first_time_out,
                    "last_time": last_time_out,
                    "ok": ok,
                    "error_code": err_code,
                    "error_message": err_msg,
                }
            )

        error_count = sum(1 for item in preview_items if not item["ok"])
        valid_count = sum(1 for item in preview_items if item["ok"])

        if body.dry_run:
            return {
                "dry_run": True,
                "total": len(preview_items),
                "valid_count": valid_count,
                "error_count": error_count,
                "created_count": 0,
                "affected_shift_dates": [],
                "items": preview_items,
            }

        if error_count > 0:
            raise ProblemException(
                status=422,
                code="CSV_IMPORT_INVALID",
                title="Tệp CSV còn dòng lỗi",
                detail=f"Tệp CSV có {error_count} dòng lỗi. Vui lòng xem lại và sửa trước khi nhập.",
            )

        # Khóa các chuỗi liên quan theo thứ tự cố định để tránh deadlock, rồi tạo theo valid_from tăng dần
        chain_keys = sorted({(b.route_id, b.direction, b.day_type) for b in valid_bodies}, key=lambda k: (str(k[0]), k[1], k[2]))
        for rid, direction, day_type in chain_keys:
            self._lock_timetable_chain(rid, direction, day_type)
        valid_bodies.sort(key=lambda b: b.valid_from)
        affected_set: set[str] = set()
        for tb in valid_bodies:
            created = self._create_timetable_internal(scope, tb, commit=False)
            for d in created.get("affected_shift_dates") or []:
                affected_set.add(d)
        self.db.commit()
        return {
            "dry_run": False,
            "total": len(preview_items),
            "valid_count": valid_count,
            "error_count": 0,
            "created_count": len(valid_bodies),
            "affected_shift_dates": sorted(affected_set),
            "items": preview_items,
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
    def _trip_interval(self, work_date: date, dep_t: time, arr_t: time) -> tuple[datetime, datetime]:
        dep = datetime.combine(work_date, dep_t, tzinfo=self.tz)
        arr = datetime.combine(work_date, arr_t, tzinfo=self.tz)
        if arr <= dep:
            arr += timedelta(days=1)
        return dep, arr

    def _load_shift_trip_intervals(
        self, assignment_id: uuid.UUID, work_date: date
    ) -> list[tuple[datetime, datetime]]:
        rows = self.db.execute(
            text(
                """
                SELECT pt.departure_time, pt.arrival_time
                FROM shift_assignment_trips sat
                JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                WHERE sat.shift_assignment_id = :sa
                ORDER BY pt.departure_time ASC
                """
            ),
            {"sa": assignment_id},
        ).mappings().all()
        return [self._trip_interval(work_date, r["departure_time"], r["arrival_time"]) for r in rows]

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
        duty: str | None = None,
        planned_trip_intervals: list[tuple[datetime, datetime]] | None = None,
        exclude_assignment_id: uuid.UUID | None = None,
        override_reason: str | None = None,
        overlap_code: str = "SHIFT_OVERLAP",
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
        ex_clause = "AND id <> :ex" if exclude_assignment_id is not None else ""
        ex_params: dict[str, Any] = {"ex": exclude_assignment_id} if exclude_assignment_id is not None else {}
        overlap = self.db.execute(
            text(
                f"""
                SELECT id, start_at, end_at FROM shift_assignments
                WHERE user_id = :u
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  {ex_clause}
                  AND start_at < :end_at AND end_at > :start_at
                LIMIT 1
                """
            ),
            {"u": user_id, "start_at": start_at, "end_at": end_at, **ex_params},
        ).first()
        if overlap:
            raise ProblemException(
                status=409,
                code=overlap_code,
                title="Trùng giờ ca làm",
                detail="Nhân viên đã có ca làm trùng khung giờ này (kể cả ca vắt qua nửa đêm).",
            )

        # 6. Soft constraints: MAX_WORK_HOURS_DAY, MAX_WORK_HOURS_WEEK, MIN_REST_HOURS, MAX_DRIVING_CONTINUOUS_HOURS
        max_hours = self._ops_int("MAX_WORK_HOURS_DAY", 10)
        max_week_hours = self._ops_int("MAX_WORK_HOURS_WEEK", 48)
        min_rest = self._ops_int("MIN_REST_HOURS", 12)
        max_cont_hours = self._ops_int("MAX_DRIVING_CONTINUOUS_HOURS", 4)
        warnings: list[str] = []

        same_day = self.db.execute(
            text(
                f"""
                SELECT start_at, end_at FROM shift_assignments
                WHERE user_id = :u
                  AND work_date = :d
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  {ex_clause}
                """
            ),
            {"u": user_id, "d": work_date, **ex_params},
        ).mappings().all()
        total_sec = (end_at - start_at).total_seconds() + sum(
            (r["end_at"] - r["start_at"]).total_seconds() for r in same_day
        )
        if total_sec > max_hours * 3600:
            warnings.append(
                f"Vượt số giờ làm tối đa trong ngày ({total_sec / 3600:.1f}/{max_hours} giờ)."
            )

        week_start = work_date - timedelta(days=work_date.weekday())
        week_end = week_start + timedelta(days=6)
        same_week = self.db.execute(
            text(
                f"""
                SELECT start_at, end_at FROM shift_assignments
                WHERE user_id = :u
                  AND work_date BETWEEN :ws AND :we
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  {ex_clause}
                """
            ),
            {"u": user_id, "ws": week_start, "we": week_end, **ex_params},
        ).mappings().all()
        week_total_sec = (end_at - start_at).total_seconds() + sum(
            (r["end_at"] - r["start_at"]).total_seconds() for r in same_week
        )
        if week_total_sec > max_week_hours * 3600:
            warnings.append(
                f"Vượt số giờ làm tối đa trong tuần ({week_total_sec / 3600:.1f}/{max_week_hours} giờ, thứ Hai–Chủ nhật)."
            )

        nearby = self.db.execute(
            text(
                f"""
                SELECT start_at, end_at FROM shift_assignments
                WHERE user_id = :u
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  {ex_clause}
                  AND end_at >= :win_lo AND start_at <= :win_hi
                """
            ),
            {
                "u": user_id,
                "win_lo": start_at - timedelta(hours=min_rest + 1),
                "win_hi": end_at + timedelta(hours=min_rest + 1),
                **ex_params,
            },
        ).mappings().all()
        min_gap_sec: float | None = None
        for r in nearby:
            gap_before = (start_at - r["end_at"]).total_seconds()
            gap_after = (r["start_at"] - end_at).total_seconds()
            if 0 <= gap_before < min_rest * 3600:
                min_gap_sec = gap_before if min_gap_sec is None else min(min_gap_sec, gap_before)
            if 0 <= gap_after < min_rest * 3600:
                min_gap_sec = gap_after if min_gap_sec is None else min(min_gap_sec, gap_after)
        if min_gap_sec is not None:
            warnings.append(
                f"Thời gian nghỉ giữa hai ca dưới {min_rest} giờ (hiện tại {min_gap_sec / 3600:.1f}/{min_rest} giờ)."
            )

        if duty == "DRIVER":
            trip_ivs = (
                planned_trip_intervals
                if planned_trip_intervals is not None
                else (self._load_shift_trip_intervals(exclude_assignment_id, work_date) if exclude_assignment_id else [])
            )
            if trip_ivs:
                cont_sec = _max_continuous_driving_seconds(trip_ivs)
                if cont_sec > max_cont_hours * 3600:
                    warnings.append(
                        f"Tài xế vượt giờ lái xe liên tục tối đa ({cont_sec / 3600:.1f}/{max_cont_hours} giờ, "
                        f"nghỉ dưới {CONTINUOUS_DRIVING_BREAK_MINUTES} phút tính là liên tục)."
                    )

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
            if body.work_date < _today_vn():
                raise ProblemException(
                    status=422,
                    code="ASSIGNMENT_IN_PAST",
                    title="Ngày sinh ca đã qua",
                    detail="Không thể sinh ca cho ngày đã qua.",
                )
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
        # Chia tự động không được tự vượt MAX_WORK_HOURS_DAY và (với tài xế) MAX_DRIVING_CONTINUOUS_HOURS
        max_day_sec = self._ops_int("MAX_WORK_HOURS_DAY", 10) * 3600
        max_cont_sec = self._ops_int("MAX_DRIVING_CONTINUOUS_HOURS", 4) * 3600
        vehicle_states: list[dict[str, Any]] = [
            {"plate": pl, "free_at": None, "last_dir": None, "trips": []}
            for pl in plates
        ]
        unassigned_trips: list[dict[str, Any]] = []
        skipped_by_threshold = 0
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

            safe_candidates: list[dict[str, Any]] = []
            for vs in free_candidates:
                new_ivs = [(x["starts_at"], x["ends_at"]) for x in vs["trips"]] + [(dep, arr)]
                span_sec = (max(x[1] for x in new_ivs) - min(x[0] for x in new_ivs)).total_seconds()
                if span_sec > max_day_sec:
                    continue
                if body.duty == "DRIVER" and _max_continuous_driving_seconds(new_ivs) > max_cont_sec:
                    continue
                safe_candidates.append(vs)

            if not safe_candidates:
                skipped_by_threshold += 1
                unassigned_trips.append(
                    {
                        "planned_trip_id": str(pt["id"]),
                        "departure_time": dep.strftime("%H:%M"),
                        "arrival_time": arr.strftime("%H:%M"),
                        "direction": direction,
                        "reason": "THRESHOLD_EXCEEDED",
                    }
                )
                continue

            # Ưu tiên xe có chiều gần nhất khác chiều chuyến hiện tại (xen kẽ đi/về)
            alt_candidates = [vs for vs in safe_candidates if vs["last_dir"] != direction]
            chosen = min(
                alt_candidates if alt_candidates else safe_candidates,
                key=lambda vs: (len(vs["trips"]), vs["free_at"] or datetime.min.replace(tzinfo=self.tz)),
            )
            chosen["trips"].append(pt)
            chosen["free_at"] = arr
            chosen["last_dir"] = direction

        buckets: list[list[dict[str, Any]]] = [vs["trips"] for vs in vehicle_states]

        now_utc = datetime.now(timezone.utc)
        for bucket in buckets:
            if not bucket:
                continue
            if max(x["ends_at"] for x in bucket).astimezone(timezone.utc) <= now_utc:
                raise ProblemException(
                    status=422,
                    code="ASSIGNMENT_IN_PAST",
                    title="Ca đã qua thời gian kết thúc",
                    detail="Không thể sinh ca có giờ kết thúc đã qua.",
                )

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
            if skipped_by_threshold > 0:
                warnings.append(
                    f"Còn {len(unassigned_trips)} chuyến chưa xếp được (trong đó {skipped_by_threshold} chuyến "
                    "để tránh vượt ngưỡng giờ làm mỗi ngày hoặc lái liên tục)."
                )
            else:
                warnings.append(f"Còn {len(unassigned_trips)} chuyến chưa xếp được do thiếu xe khả dụng.")
        return {"idempotent": False, "warnings": warnings, "unassigned_trips": unassigned_trips, "items": created_items}

    def list_shift_trips(self, scope: DataScope, assignment_id: uuid.UUID) -> dict[str, Any]:
        sa = self.db.execute(
            text("SELECT id, company_id FROM shift_assignments WHERE id = :id"), {"id": assignment_id}
        ).mappings().first()
        if not sa:
            raise not_found("Ca phân công")
        assert_company_access(scope, sa["company_id"], "Ca phân công")
        rows = self.db.execute(
            text(
                """
                SELECT pt.id, pt.departure_time, pt.arrival_time, t.direction
                FROM shift_assignment_trips sat
                JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                JOIN timetables t ON t.id = pt.timetable_id
                WHERE sat.shift_assignment_id = :sa
                ORDER BY pt.departure_time ASC
                """
            ),
            {"sa": assignment_id},
        ).mappings().all()
        return {
            "shift_assignment_id": str(assignment_id),
            "items": [
                {
                    "id": str(r["id"]),
                    "departure_time": r["departure_time"].strftime("%H:%M"),
                    "arrival_time": r["arrival_time"].strftime("%H:%M"),
                    "direction": r["direction"],
                }
                for r in rows
            ],
        }

    def move_shift_trips(self, scope: DataScope, target_shift_id: uuid.UUID, body: MoveShiftTripsBody) -> dict[str, Any]:
        target = self.db.execute(
            text("SELECT * FROM shift_assignments WHERE id = :id FOR UPDATE"), {"id": target_shift_id}
        ).mappings().first()
        if not target:
            raise not_found("Ca phân công")
        assert_company_access(scope, target["company_id"], "Ca phân công")
        target_opened = self.db.execute(
            text("SELECT 1 FROM shifts WHERE shift_assignment_id = :id LIMIT 1"), {"id": target_shift_id}
        ).first()
        if target_opened or target["status"] in ("OPEN", "DONE", "CANCELLED"):
            raise ProblemException(
                status=409, code="SHIFT_ALREADY_OPEN", title="Không thể sửa ca", detail="Ca đích đang mở hoặc đã đóng."
            )
        if not target["route_id"]:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Ca đích không có tuyến", detail="Chỉ chuyển chuyến giữa hai ca xe cùng tuyến."
            )

        def _trip_interval(work_date: date, dep_t: time, arr_t: time) -> tuple[datetime, datetime]:
            dep = datetime.combine(work_date, dep_t, tzinfo=self.tz)
            arr = datetime.combine(work_date, arr_t, tzinfo=self.tz)
            if arr <= dep:
                arr += timedelta(days=1)
            return dep, arr

        # Tải các chuyến đang có của ca đích để kiểm không trùng giờ
        target_existing = self.db.execute(
            text(
                """
                SELECT pt.id, pt.departure_time, pt.arrival_time
                FROM shift_assignment_trips sat
                JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                WHERE sat.shift_assignment_id = :sa
                """
            ),
            {"sa": target_shift_id},
        ).mappings().all()
        target_intervals: list[tuple[uuid.UUID, datetime, datetime]] = [
            (r["id"], *_trip_interval(target["work_date"], r["departure_time"], r["arrival_time"]))
            for r in target_existing
        ]

        moved_ids: list[str] = []
        touched_sources: set[uuid.UUID] = set()
        for pt_id in body.planned_trip_ids:
            pt = self.db.execute(
                text(
                    """
                    SELECT pt.id, pt.departure_time, pt.arrival_time, t.route_id
                    FROM planned_trips pt
                    JOIN timetables t ON t.id = pt.timetable_id
                    WHERE pt.id = :pt
                    """
                ),
                {"pt": pt_id},
            ).mappings().first()
            if not pt:
                raise not_found("Chuyến dự kiến")
            if pt["route_id"] != target["route_id"]:
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Khác tuyến",
                    detail="Chỉ chuyển được chuyến dự kiến thuộc cùng tuyến với ca đích.",
                )
            dep, arr = _trip_interval(target["work_date"], pt["departure_time"], pt["arrival_time"])
            # Kiểm trùng giờ với các chuyến hiện có của ca đích (trừ chính chuyến đó nếu đã ở ca đích)
            for ex_id, ex_dep, ex_arr in target_intervals:
                if ex_id != pt_id and dep < ex_arr and ex_dep < arr:
                    raise ProblemException(
                        status=409,
                        code="SHIFT_OVERLAP",
                        title="Trùng giờ chuyến dự kiến",
                        detail="Chuyến được chuyển bị trùng giờ với chuyến đã có trong ca đích.",
                    )

            # Kiểm tra ca nguồn cùng ngày chưa mở và cùng đơn vị, cùng tuyến
            src = self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.status, sa.company_id, sa.route_id
                    FROM shift_assignment_trips sat
                    JOIN shift_assignments sa ON sa.id = sat.shift_assignment_id
                    WHERE sat.planned_trip_id = :pt AND sa.work_date = :d AND sa.status <> 'CANCELLED'
                    FOR UPDATE OF sa
                    """
                ),
                {"pt": pt_id, "d": target["work_date"]},
            ).mappings().first()
            if src and src["id"] != target_shift_id:
                assert_company_access(scope, src["company_id"], "Ca nguồn")
                if src["route_id"] != target["route_id"]:
                    raise ProblemException(
                        status=422, code="VALIDATION_ERROR", title="Khác tuyến", detail="Hai ca phải thuộc cùng một tuyến."
                    )
                src_opened = self.db.execute(
                    text("SELECT 1 FROM shifts WHERE shift_assignment_id = :id LIMIT 1"), {"id": src["id"]}
                ).first()
                if src_opened or src["status"] in ("OPEN", "DONE"):
                    raise ProblemException(
                        status=409,
                        code="SHIFT_ALREADY_OPEN",
                        title="Ca nguồn đang mở",
                        detail="Không thể chuyển chuyến khỏi ca đang chạy hoặc đã kết.",
                    )
                self.db.execute(
                    text("DELETE FROM shift_assignment_trips WHERE shift_assignment_id = :sa AND planned_trip_id = :pt"),
                    {"sa": src["id"], "pt": pt_id},
                )
                touched_sources.add(src["id"])

            self.db.execute(
                text(
                    "INSERT INTO shift_assignment_trips (shift_assignment_id, planned_trip_id) "
                    "VALUES (:sa, :pt) ON CONFLICT DO NOTHING"
                ),
                {"sa": target_shift_id, "pt": pt_id},
            )
            if not any(ex_id == pt_id for ex_id, _, _ in target_intervals):
                target_intervals.append((pt_id, dep, arr))
            moved_ids.append(str(pt_id))

        # Kiểm tra ngưỡng mềm trước khi chuyển chuyến (nếu ca đích đã gán người hoặc là ca tài xế)
        if target_intervals:
            new_s_utc = min(x[1] for x in target_intervals).astimezone(timezone.utc)
            new_e_utc = max(x[2] for x in target_intervals).astimezone(timezone.utc)
            trip_ivs_only = [(d, a) for _, d, a in target_intervals]
            if target["user_id"] is not None:
                self.validate_assignment_constraints(
                    company_id=target["company_id"],
                    user_id=target["user_id"],
                    role=target["role"],
                    duty=target["duty"],
                    route_id=target["route_id"],
                    vehicle_plate=target["vehicle_plate"],
                    work_date=target["work_date"],
                    start_at=new_s_utc,
                    end_at=new_e_utc,
                    planned_trip_intervals=trip_ivs_only,
                    exclude_assignment_id=target_shift_id,
                    override_reason=body.override_reason,
                )
            elif target["duty"] == "DRIVER":
                max_cont = self._ops_int("MAX_DRIVING_CONTINUOUS_HOURS", 4)
                cont_sec = _max_continuous_driving_seconds(trip_ivs_only)
                if cont_sec > max_cont * 3600 and not (body.override_reason and body.override_reason.strip()):
                    raise ProblemException(
                        status=422,
                        code="SOFT_CONSTRAINT_WARNING",
                        title="Cảnh báo ràng buộc mềm",
                        detail=(
                            f"Tài xế vượt giờ lái xe liên tục tối đa ({cont_sec / 3600:.1f}/{max_cont} giờ, "
                            f"nghỉ dưới {CONTINUOUS_DRIVING_BREAK_MINUTES} phút tính là liên tục)."
                        ),
                    )

        # Cập nhật khung giờ start_at/end_at cho ca đích (và ca nguồn nếu còn chuyến)
        for sa_id in {target_shift_id, *touched_sources}:
            rem = self.db.execute(
                text(
                    """
                    SELECT pt.departure_time, pt.arrival_time, sa.work_date
                    FROM shift_assignment_trips sat
                    JOIN planned_trips pt ON pt.id = sat.planned_trip_id
                    JOIN shift_assignments sa ON sa.id = sat.shift_assignment_id
                    WHERE sat.shift_assignment_id = :sa
                    """
                ),
                {"sa": sa_id},
            ).mappings().all()
            if rem:
                ivs = [_trip_interval(r["work_date"], r["departure_time"], r["arrival_time"]) for r in rem]
                new_s = min(x[0] for x in ivs).astimezone(timezone.utc)
                new_e = max(x[1] for x in ivs).astimezone(timezone.utc)
                self.db.execute(
                    text("UPDATE shift_assignments SET start_at = :s, end_at = :e WHERE id = :id"),
                    {"s": new_s, "e": new_e, "id": sa_id},
                )

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_MOVE_TRIPS",
            entity="SHIFT_ASSIGNMENT",
            entity_id=target_shift_id,
            after={"target_shift_id": str(target_shift_id), "planned_trip_ids": moved_ids},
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
            duty=sa["duty"],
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

    def list_company_routes(
        self, scope: DataScope, *, on_date: date | None = None, company_id: uuid.UUID | None = None
    ) -> dict[str, Any]:
        d = on_date or _today_vn()
        cid = company_id if scope.global_access else scope.company_id
        if not cid:
            return {"date": d.isoformat(), "items": []}
        if self._table_exists("contract_routes"):
            rows = self.db.execute(
                text(
                    """
                    SELECT DISTINCT r.id, r.ref, r.name
                    FROM routes r
                    WHERE EXISTS (
                        SELECT 1
                        FROM contract_routes cr
                        JOIN company_contracts cc ON cc.id = cr.contract_id
                        WHERE cc.company_id = :cid
                          AND cr.route_id = r.id
                          AND cr.valid_from <= :d AND cr.valid_to >= :d
                          AND cc.starts_on <= :d AND cc.ends_on >= :d
                    )
                    OR (
                        r.company_id = :cid
                        AND NOT EXISTS (SELECT 1 FROM contract_routes cr2 WHERE cr2.route_id = r.id)
                    )
                    ORDER BY r.ref ASC
                    """
                ),
                {"cid": cid, "d": d},
            ).mappings().all()
        else:
            rows = self.db.execute(
                text("SELECT id, ref, name FROM routes WHERE company_id = :cid ORDER BY ref ASC"),
                {"cid": cid},
            ).mappings().all()
        return {
            "date": d.isoformat(),
            "items": [{"id": str(r["id"]), "ref": r["ref"], "name": r["name"]} for r in rows],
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
                       (SELECT COUNT(*) FROM trips tr WHERE tr.shift_id = sh.id) AS actual_trips,
                       EXISTS (
                           SELECT 1 FROM staff_absences ab
                           WHERE ab.user_id = sa.user_id AND ab.status = 'APPROVED'
                             AND ab.from_date <= sa.work_date AND ab.to_date >= sa.work_date
                       ) AS has_approved_absence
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
                    "pos_holder": bool(r.get("pos_holder", False)),
                    "route": {"id": str(r["route_id"]), "ref": r["route_ref"], "name": r["route_name"]}
                    if r["route_id"]
                    else None,
                    "vehicle_plate": r["vehicle_plate"],
                    "counter_location": r.get("counter_location"),
                    "start_at": r["start_at"].isoformat(),
                    "end_at": r["end_at"].isoformat(),
                    "status": r["status"],
                    "shift_id": str(r["shift_id"]) if r["shift_id"] else None,
                    "shift_status": r["shift_status"],
                    "planned_trips": int(r["planned_trips"]),
                    "actual_trips": int(r["actual_trips"]),
                    "has_approved_absence": bool(r["has_approved_absence"]),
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
        cur_clause = "AND u.id <> :cur_u" if sa["user_id"] is not None else ""
        repl_params: dict[str, Any] = {
            "role": sa["role"],
            "cid": sa["company_id"],
            "aid": assignment_id,
            "start_at": sa["start_at"],
            "end_at": sa["end_at"],
            "wd": sa["work_date"],
        }
        if sa["user_id"] is not None:
            repl_params["cur_u"] = sa["user_id"]
        candidates = self.db.execute(
            text(
                f"""
                SELECT u.id, u.full_name, u.username
                FROM users u
                JOIN user_roles ur ON ur.user_id = u.id AND ur.role = :role
                WHERE u.company_id = :cid
                  AND u.status = 'ACTIVE'
                  {cur_clause}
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
            repl_params,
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

    def unmark_absent(self, scope: DataScope, assignment_id: uuid.UUID, reason: str | None = None) -> dict[str, Any]:
        sa = self.db.execute(
            text("SELECT * FROM shift_assignments WHERE id = :id FOR UPDATE"), {"id": assignment_id}
        ).mappings().first()
        if not sa:
            raise not_found("Ca phân công")
        assert_company_access(scope, sa["company_id"], "Ca phân công")
        if sa["status"] != "NEEDS_REPLACEMENT" or sa["user_id"] is None:
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Không thể bỏ báo vắng",
                detail="Chỉ bỏ báo vắng khi ca đang chờ người thay và chưa đổi sang người khác.",
            )
        on_leave = self.db.execute(
            text(
                """
                SELECT 1 FROM staff_absences
                WHERE user_id = :u AND status = 'APPROVED'
                  AND from_date <= :wd AND to_date >= :wd
                LIMIT 1
                """
            ),
            {"u": sa["user_id"], "wd": sa["work_date"]},
        ).first()
        if on_leave:
            raise ProblemException(
                status=409,
                code="STAFF_ON_LEAVE",
                title="Nhân viên đang nghỉ phép đã duyệt",
                detail="Không thể bỏ báo vắng vì nhân viên đang có đơn nghỉ đã duyệt trong ngày này.",
            )
        overlap = self.db.execute(
            text(
                """
                SELECT 1 FROM shift_assignments
                WHERE user_id = :u AND id <> :aid
                  AND status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')
                  AND start_at < :e AND end_at > :s
                LIMIT 1
                """
            ),
            {"u": sa["user_id"], "aid": assignment_id, "s": sa["start_at"], "e": sa["end_at"]},
        ).first()
        if overlap:
            raise ProblemException(
                status=409,
                code="SHIFT_OVERLAP",
                title="Trùng giờ ca làm",
                detail="Nhân viên đã được phân ca khác trùng khung giờ này.",
            )
        self.db.execute(
            text("UPDATE shift_assignments SET status = 'PUBLISHED' WHERE id = :id"),
            {"id": assignment_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SHIFT_UNMARK_ABSENT",
            entity="SHIFT_ASSIGNMENT",
            entity_id=assignment_id,
            before={"user_id": str(sa["user_id"]), "status": "NEEDS_REPLACEMENT"},
            after={"user_id": str(sa["user_id"]), "status": "PUBLISHED"},
            reason=reason.strip() if reason and reason.strip() else None,
        )
        self.db.commit()
        return {"id": str(assignment_id), "status": "PUBLISHED"}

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
                SELECT ab.*, u.full_name AS user_name, ur.full_name AS reviewed_by_name,
                       (
                           SELECT COUNT(*) FROM shift_assignments sa
                           WHERE sa.user_id = ab.user_id
                             AND sa.work_date BETWEEN ab.from_date AND ab.to_date
                             AND sa.status IN ('DRAFT', 'PUBLISHED')
                       ) AS affected_shifts_count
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
        page = rows[:safe_limit]
        att_map = list_attachments_map(self.db, ENTITY_STAFF_ABSENCE, [r["id"] for r in page])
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
                "affected_shifts_count": int(r["affected_shifts_count"]),
                "attachments": att_map[r["id"]],
            }
            for r in page
        ]
        return {
            "items": items,
            "next_cursor": _encode_cursor(offset + safe_limit) if len(rows) > safe_limit else None,
        }

    def get_absence_attachment(
        self, scope: DataScope, absence_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> tuple[bytes, str]:
        ab = self.db.execute(
            text("SELECT company_id FROM staff_absences WHERE id = :id"),
            {"id": absence_id},
        ).mappings().first()
        if not ab:
            raise not_found("Đơn xin nghỉ")
        assert_company_access(scope, ab["company_id"], "Đơn xin nghỉ")
        return get_entity_attachment(
            self.db,
            entity_type=ENTITY_STAFF_ABSENCE,
            entity_id=absence_id,
            attachment_id=attachment_id,
        )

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
            text(
                "SELECT DISTINCT ON (company_id, duty, valid_from) * FROM pay_rates"
                f" WHERE {' AND '.join(clauses)}"
                " ORDER BY company_id, duty, valid_from DESC, created_at DESC"
            ),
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

    # ---------- Pay Bonus Rules (C) ----------
    def list_pay_bonus_rules(self, scope: DataScope, company_id: uuid.UUID | None = None) -> dict[str, Any]:
        cid = company_id if scope.global_access else scope.company_id
        clauses = ["1=1"]
        params: dict[str, Any] = {}
        if cid:
            clauses.append("company_id = :cid")
            params["cid"] = cid
        rows = self.db.execute(
            text(
                f"""
                SELECT DISTINCT ON (company_id, duty, metric, threshold, valid_from) *
                FROM pay_bonus_rules
                WHERE {' AND '.join(clauses)}
                ORDER BY company_id, duty, metric, threshold, valid_from DESC, created_at DESC
                """
            ),
            params,
        ).mappings().all()
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "company_id": str(r["company_id"]),
                    "duty": r["duty"],
                    "metric": r["metric"],
                    "threshold": int(r["threshold"]),
                    "amount": int(r["amount"]),
                    "valid_from": r["valid_from"].isoformat(),
                    "valid_to": r["valid_to"].isoformat() if r["valid_to"] else None,
                    "created_by": str(r["created_by"]),
                    "created_at": r["created_at"].isoformat(),
                }
                for r in rows
            ]
        }

    def create_pay_bonus_rule(self, scope: DataScope, body: CreatePayBonusRuleBody) -> dict[str, Any]:
        if not scope.company_id:
            raise ProblemException(
                status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ Quản lý đơn vị đặt mốc thưởng."
            )
        if body.valid_from.day != 1:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Ngày hiệu lực phải là đầu tháng",
                detail="Mốc thưởng chỉ có hiệu lực từ ngày mùng 1 của tháng.",
            )
        self.db.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:k))"),
            {"k": f"pay_bonus:{scope.company_id}:{body.duty}:{body.metric}"},
        )
        today = _today_vn()
        cur_month_first = date(today.year, today.month, 1)
        has_any = self.db.execute(
            text("SELECT 1 FROM pay_bonus_rules WHERE company_id = :cid AND duty = :duty AND metric = :metric LIMIT 1"),
            {"cid": scope.company_id, "duty": body.duty, "metric": body.metric},
        ).first()
        if body.valid_from < cur_month_first and has_any:
            raise ProblemException(
                status=422,
                code="BONUS_RULE_BACKDATED",
                title="Tháng hiệu lực đã qua",
                detail="Mốc thưởng không được lùi về tháng đã qua; chỉ lần đặt đầu của chức danh và loại mốc mới được lùi.",
            )
        # Đóng bản cũ trùng (duty, metric, threshold) nếu có
        self.db.execute(
            text(
                """
                UPDATE pay_bonus_rules
                SET valid_to = :prev_to
                WHERE company_id = :cid AND duty = :duty AND metric = :metric AND threshold = :th
                  AND valid_from < :vf AND (valid_to IS NULL OR valid_to >= :vf)
                """
            ),
            {
                "prev_to": body.valid_from - timedelta(days=1),
                "cid": scope.company_id,
                "duty": body.duty,
                "metric": body.metric,
                "th": body.threshold,
                "vf": body.valid_from,
            },
        )
        rule_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO pay_bonus_rules
                    (id, company_id, duty, metric, threshold, amount, valid_from, created_by)
                VALUES (:id, :cid, :duty, :metric, :th, :amt, :vf, :cb)
                """
            ),
            {
                "id": rule_id,
                "cid": scope.company_id,
                "duty": body.duty,
                "metric": body.metric,
                "th": body.threshold,
                "amt": body.amount,
                "vf": body.valid_from,
                "cb": scope.user_id,
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="PAY_BONUS_RULE_CREATE",
            entity="PAY_BONUS_RULE",
            entity_id=rule_id,
            after={
                "duty": body.duty,
                "metric": body.metric,
                "threshold": body.threshold,
                "amount": body.amount,
                "valid_from": body.valid_from.isoformat(),
            },
        )
        self.db.commit()
        return {
            "id": str(rule_id),
            "company_id": str(scope.company_id),
            "duty": body.duty,
            "metric": body.metric,
            "threshold": body.threshold,
            "amount": body.amount,
            "valid_from": body.valid_from.isoformat(),
            "valid_to": None,
            "created_by": str(scope.user_id),
        }

    def close_pay_bonus_rule(
        self, scope: DataScope, rule_id: uuid.UUID, body: ClosePayBonusRuleBody
    ) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM pay_bonus_rules WHERE id = :id FOR UPDATE"), {"id": rule_id}
        ).mappings().first()
        if not row:
            raise not_found("Mốc thưởng")
        assert_company_access(scope, row["company_id"], "Mốc thưởng")
        today = _today_vn()
        last_of_cur = date(today.year, today.month, calendar.monthrange(today.year, today.month)[1])
        vt = body.valid_to or max(row["valid_from"], last_of_cur)
        if vt < date(today.year, today.month, 1) - timedelta(days=1):
            raise ProblemException(
                status=422,
                code="BONUS_RULE_BACKDATED",
                title="Tháng đã qua",
                detail="Không đóng mốc lùi vào tháng đã qua vì sẽ đổi lương tạm tính của tháng đó.",
            )
        if vt < row["valid_from"]:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Ngày hết hiệu lực không hợp lệ",
                detail="Ngày đóng hạn không được trước ngày bắt đầu hiệu lực.",
            )
        self.db.execute(
            text("UPDATE pay_bonus_rules SET valid_to = :vt WHERE id = :id"),
            {"vt": vt, "id": rule_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="PAY_BONUS_RULE_CLOSE",
            entity="PAY_BONUS_RULE",
            entity_id=rule_id,
            before={"valid_to": row["valid_to"].isoformat() if row["valid_to"] else None},
            after={"valid_to": vt.isoformat()},
        )
        self.db.commit()
        return {
            "id": str(rule_id),
            "company_id": str(row["company_id"]),
            "duty": row["duty"],
            "metric": row["metric"],
            "threshold": int(row["threshold"]),
            "amount": int(row["amount"]),
            "valid_from": row["valid_from"].isoformat(),
            "valid_to": vt.isoformat(),
        }

    # ---------- Pay Adjustments (C) ----------
    def _serialize_pay_adjustment_row(self, r: Any) -> dict[str, Any]:
        return {
            "id": str(r["id"]),
            "company_id": str(r["company_id"]),
            "user_id": str(r["user_id"]),
            "user_name": r["user_name"],
            "month": r["month"].strftime("%Y-%m"),
            "kind": r["kind"],
            "amount": int(r["amount"]),
            "reason": r["reason"],
            "corrects_id": str(r["corrects_id"]) if r["corrects_id"] else None,
            "status": r["status"],
            "created_by": str(r["created_by"]),
            "created_by_name": r["created_by_name"],
            "created_at": r["created_at"].isoformat(),
            "reviewed_by": str(r["reviewed_by"]) if r["reviewed_by"] else None,
            "reviewed_by_name": r["reviewed_by_name"],
            "reviewed_at": r["reviewed_at"].isoformat() if r["reviewed_at"] else None,
            "review_note": r["review_note"],
            "voided_by": str(r["voided_by"]) if r["voided_by"] else None,
            "voided_by_name": r["voided_by_name"],
            "voided_at": r["voided_at"].isoformat() if r["voided_at"] else None,
            "void_reason": r["void_reason"],
        }

    def list_pay_adjustments(
        self,
        scope: DataScope,
        *,
        month: str | None = None,
        status: str | None = None,
        user_id: uuid.UUID | None = None,
        company_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        from app.modules.scheduling.application.payroll import parse_month_range

        cid = company_id if scope.global_access else scope.company_id
        clauses = ["1=1"]
        params: dict[str, Any] = {}
        if cid:
            clauses.append("pa.company_id = :cid")
            params["cid"] = cid
        if month:
            first_day, _ = parse_month_range(month)
            clauses.append("pa.month = :m")
            params["m"] = first_day
        if status:
            clauses.append("pa.status = :st")
            params["st"] = status
        if user_id:
            clauses.append("pa.user_id = :uid")
            params["uid"] = user_id
        rows = self.db.execute(
            text(
                f"""
                SELECT pa.*,
                       COALESCE(u.full_name, u.username, '') AS user_name,
                       COALESCE(uc.full_name, uc.username, '') AS created_by_name,
                       COALESCE(ur.full_name, ur.username) AS reviewed_by_name,
                       COALESCE(uv.full_name, uv.username) AS voided_by_name
                FROM pay_adjustments pa
                JOIN users u ON u.id = pa.user_id
                JOIN users uc ON uc.id = pa.created_by
                LEFT JOIN users ur ON ur.id = pa.reviewed_by
                LEFT JOIN users uv ON uv.id = pa.voided_by
                WHERE {' AND '.join(clauses)}
                ORDER BY pa.created_at DESC
                """
            ),
            params,
        ).mappings().all()
        return {"items": [self._serialize_pay_adjustment_row(r) for r in rows]}

    def _get_adjustment_detail(self, adj_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text(
                """
                SELECT pa.*,
                       COALESCE(u.full_name, u.username, '') AS user_name,
                       COALESCE(uc.full_name, uc.username, '') AS created_by_name,
                       COALESCE(ur.full_name, ur.username) AS reviewed_by_name,
                       COALESCE(uv.full_name, uv.username) AS voided_by_name
                FROM pay_adjustments pa
                JOIN users u ON u.id = pa.user_id
                JOIN users uc ON uc.id = pa.created_by
                LEFT JOIN users ur ON ur.id = pa.reviewed_by
                LEFT JOIN users uv ON uv.id = pa.voided_by
                WHERE pa.id = :id
                """
            ),
            {"id": adj_id},
        ).mappings().first()
        assert row is not None
        return self._serialize_pay_adjustment_row(row)

    def create_pay_adjustment(self, scope: DataScope, body: CreatePayAdjustmentBody) -> dict[str, Any]:
        from app.modules.scheduling.application.payroll import parse_month_range

        if not scope.company_id:
            raise ProblemException(
                status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ Quản lý đơn vị tạo khoản lương riêng."
            )
        reason = body.reason.strip()
        if not reason:
            raise ProblemException(
                status=422, code="REASON_REQUIRED", title="Thiếu lý do", detail="Bắt buộc nhập lý do cho khoản lương."
            )
        first_day, _ = parse_month_range(body.month)
        today = _today_vn()
        cur_first = date(today.year, today.month, 1)
        prev_first = date(today.year - 1, 12, 1) if today.month == 1 else date(today.year, today.month - 1, 1)
        if first_day not in (cur_first, prev_first):
            raise ProblemException(
                status=422,
                code="ADJUSTMENT_MONTH_OUT_OF_RANGE",
                title="Tháng ngoài phạm vi cho phép",
                detail="Chỉ được tạo khoản riêng cho tháng hiện tại hoặc tháng trước.",
            )
        user = self.db.execute(
            text("SELECT id, company_id, full_name FROM users WHERE id = :uid"),
            {"uid": body.user_id},
        ).mappings().first()
        if not user or user["company_id"] != scope.company_id:
            raise not_found("Nhân viên")

        if body.kind == "CORRECTION":
            if body.amount >= 0:
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Số tiền không hợp lệ",
                    detail="Khoản điều chỉnh trừ cộng nhầm phải là số âm.",
                )
            if not body.corrects_id:
                raise ProblemException(
                    status=422,
                    code="CORRECTION_TARGET_INVALID",
                    title="Thiếu khoản gốc cần điều chỉnh",
                    detail="Khoản trừ cộng nhầm bắt buộc chọn khoản đã duyệt cần trừ.",
                )
            target = self.db.execute(
                text("SELECT * FROM pay_adjustments WHERE id = :id FOR UPDATE"),
                {"id": body.corrects_id},
            ).mappings().first()
            if not target or target["company_id"] != scope.company_id:
                raise not_found("Khoản lương gốc")
            if target["user_id"] != body.user_id or target["status"] != "APPROVED" or target["kind"] == "CORRECTION":
                raise ProblemException(
                    status=422,
                    code="CORRECTION_TARGET_INVALID",
                    title="Khoản gốc không hợp lệ",
                    detail="Chỉ được trừ lại từ một khoản cộng đã duyệt của cùng nhân viên.",
                )
            already_corrected = self.db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(ABS(amount)), 0)
                    FROM pay_adjustments
                    WHERE corrects_id = :tid AND status IN ('PENDING', 'APPROVED')
                    """
                ),
                {"tid": body.corrects_id},
            ).scalar_one()
            if int(already_corrected) + abs(body.amount) > int(target["amount"]):
                raise ProblemException(
                    status=422,
                    code="CORRECTION_EXCEEDS_ORIGINAL",
                    title="Số trừ vượt khoản gốc",
                    detail="Tổng số tiền trừ không được vượt quá số tiền của khoản đã duyệt ban đầu.",
                )
        else:
            if body.amount <= 0 or body.corrects_id is not None:
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Số tiền không hợp lệ",
                    detail="Phụ cấp, thưởng, bù thiếu phải là số dương và không trỏ khoản gốc.",
                )

        adj_id = uuid.uuid4()
        self.db.execute(
            text(
                """
                INSERT INTO pay_adjustments
                    (id, company_id, user_id, month, kind, amount, reason, corrects_id, status, created_by)
                VALUES
                    (:id, :cid, :uid, :m, :kind, :amt, :reason, :corr, 'PENDING', :cb)
                """
            ),
            {
                "id": adj_id,
                "cid": scope.company_id,
                "uid": body.user_id,
                "m": first_day,
                "kind": body.kind,
                "amt": body.amount,
                "reason": reason,
                "corr": body.corrects_id,
                "cb": scope.user_id,
            },
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="PAY_ADJUSTMENT_CREATE",
            entity="PAY_ADJUSTMENT",
            entity_id=adj_id,
            after={
                "user_id": str(body.user_id),
                "month": first_day.strftime("%Y-%m"),
                "kind": body.kind,
                "amount": body.amount,
                "corrects_id": str(body.corrects_id) if body.corrects_id else None,
            },
            reason=reason,
        )
        self.db.commit()
        return self._get_adjustment_detail(adj_id)

    def review_pay_adjustment(
        self, scope: DataScope, adj_id: uuid.UUID, body: ReviewPayAdjustmentBody
    ) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM pay_adjustments WHERE id = :id FOR UPDATE"), {"id": adj_id}
        ).mappings().first()
        if not row:
            raise not_found("Khoản lương")
        assert_company_access(scope, row["company_id"], "Khoản lương")
        if row["status"] != "PENDING":
            raise ProblemException(
                status=409, code="INVALID_STATUS", title="Khoản không còn chờ duyệt", detail=f"Trạng thái hiện tại: {row['status']}."
            )
        if row["created_by"] == scope.user_id:
            raise ProblemException(
                status=403,
                code="SELF_APPROVAL_FORBIDDEN",
                title="Không thể tự duyệt",
                detail="Quản lý khác trong đơn vị phải duyệt hoặc từ chối khoản bạn đã tạo.",
            )
        note = body.note.strip() if body.note else None
        if body.decision == "REJECTED" and not note:
            raise ProblemException(
                status=422, code="REASON_REQUIRED", title="Thiếu lý do từ chối", detail="Bắt buộc ghi lý do từ chối."
            )
        if body.decision == "APPROVED" and row["kind"] == "CORRECTION" and row["corrects_id"]:
            target = self.db.execute(
                text("SELECT * FROM pay_adjustments WHERE id = :id FOR UPDATE"),
                {"id": row["corrects_id"]},
            ).mappings().first()
            if not target or target["status"] != "APPROVED":
                raise ProblemException(
                    status=422,
                    code="CORRECTION_TARGET_INVALID",
                    title="Khoản gốc không còn hiệu lực",
                    detail="Khoản gốc đã bị hủy nên không thể duyệt khoản điều chỉnh này.",
                )
            approved_sum = self.db.execute(
                text(
                    "SELECT COALESCE(SUM(ABS(amount)), 0) FROM pay_adjustments "
                    "WHERE corrects_id = :tid AND status = 'APPROVED'"
                ),
                {"tid": row["corrects_id"]},
            ).scalar_one()
            if int(approved_sum) + abs(int(row["amount"])) > int(target["amount"]):
                raise ProblemException(
                    status=422,
                    code="CORRECTION_EXCEEDS_ORIGINAL",
                    title="Số trừ vượt khoản gốc",
                    detail="Tổng số tiền trừ đã duyệt vượt quá khoản gốc.",
                )

        self.db.execute(
            text(
                """
                UPDATE pay_adjustments
                SET status = :st, reviewed_by = :rb, reviewed_at = now(), review_note = :note
                WHERE id = :id
                """
            ),
            {"id": adj_id, "st": body.decision, "rb": scope.user_id, "note": note},
        )
        action = "PAY_ADJUSTMENT_APPROVE" if body.decision == "APPROVED" else "PAY_ADJUSTMENT_REJECT"
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action=action,
            entity="PAY_ADJUSTMENT",
            entity_id=adj_id,
            before={"status": "PENDING"},
            after={"status": body.decision, "amount": int(row["amount"]), "kind": row["kind"]},
            reason=note,
        )
        if body.decision == "APPROVED":
            amt = int(row["amount"])
            sign = "+" if amt > 0 else "-"
            amt_text = f"{abs(amt):,}".replace(",", ".")
            self.db.execute(
                text(
                    """
                    INSERT INTO notifications (id, user_id, kind, title, body, data)
                    VALUES (:id, :u, 'PAY_ADJUSTMENT', :title, :body, CAST(:data AS jsonb))
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "u": row["user_id"],
                    "title": "Cập nhật khoản lương tháng",
                    "body": f"Khoản lương tháng {row['month'].strftime('%m/%Y')}: {sign}{amt_text}đ ({row['reason']}).",
                    "data": json.dumps({"adjustment_id": str(adj_id), "month": row["month"].strftime("%Y-%m"), "audience": "STAFF"}),
                },
            )
        self.db.commit()
        return self._get_adjustment_detail(adj_id)

    def withdraw_pay_adjustment(self, scope: DataScope, adj_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM pay_adjustments WHERE id = :id FOR UPDATE"), {"id": adj_id}
        ).mappings().first()
        if not row:
            raise not_found("Khoản lương")
        assert_company_access(scope, row["company_id"], "Khoản lương")
        if row["status"] != "PENDING":
            raise ProblemException(
                status=409, code="INVALID_STATUS", title="Không thể rút khoản này", detail="Chỉ rút được khoản đang chờ duyệt."
            )
        if row["created_by"] != scope.user_id:
            raise ProblemException(
                status=403, code="FORBIDDEN", title="Không có quyền rút", detail="Chỉ người tạo mới rút được khoản đang chờ duyệt."
            )
        self.db.execute(
            text("UPDATE pay_adjustments SET status = 'WITHDRAWN' WHERE id = :id"),
            {"id": adj_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="PAY_ADJUSTMENT_WITHDRAW",
            entity="PAY_ADJUSTMENT",
            entity_id=adj_id,
            before={"status": "PENDING"},
            after={"status": "WITHDRAWN"},
        )
        self.db.commit()
        return self._get_adjustment_detail(adj_id)

    def void_pay_adjustment(
        self, scope: DataScope, adj_id: uuid.UUID, body: VoidPayAdjustmentBody
    ) -> dict[str, Any]:
        reason = body.reason.strip()
        if not reason:
            raise ProblemException(
                status=422, code="REASON_REQUIRED", title="Thiếu lý do hủy", detail="Bắt buộc nhập lý do hủy khoản đã duyệt."
            )
        row = self.db.execute(
            text("SELECT * FROM pay_adjustments WHERE id = :id FOR UPDATE"), {"id": adj_id}
        ).mappings().first()
        if not row:
            raise not_found("Khoản lương")
        assert_company_access(scope, row["company_id"], "Khoản lương")
        if row["status"] == "VOIDED":
            raise ProblemException(
                status=409, code="ALREADY_VOIDED", title="Khoản đã bị hủy", detail="Khoản này đã bị hủy trước đó."
            )
        if row["status"] != "APPROVED":
            raise ProblemException(
                status=409, code="INVALID_STATUS", title="Không thể hủy", detail="Chỉ hủy được khoản đã duyệt."
            )
        if row["created_by"] == scope.user_id:
            raise ProblemException(
                status=403,
                code="SELF_APPROVAL_FORBIDDEN",
                title="Không thể tự hủy",
                detail="Quản lý khác người tạo mới được hủy khoản đã duyệt.",
            )
        has_child = self.db.execute(
            text(
                "SELECT 1 FROM pay_adjustments WHERE corrects_id = :id AND status IN ('PENDING', 'APPROVED') LIMIT 1"
            ),
            {"id": adj_id},
        ).first()
        if has_child:
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Đang có khoản điều chỉnh liên quan",
                detail="Hãy xử lý hoặc hủy khoản trừ cộng nhầm liên quan trước khi hủy khoản này.",
            )
        self.db.execute(
            text(
                """
                UPDATE pay_adjustments
                SET status = 'VOIDED', voided_by = :vb, voided_at = now(), void_reason = :vr
                WHERE id = :id
                """
            ),
            {"id": adj_id, "vb": scope.user_id, "vr": reason},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="PAY_ADJUSTMENT_VOID",
            entity="PAY_ADJUSTMENT",
            entity_id=adj_id,
            before={"status": "APPROVED"},
            after={"status": "VOIDED"},
            reason=reason,
        )
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :u, 'PAY_ADJUSTMENT', :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "u": row["user_id"],
                "title": "Khoản lương tháng đã bị hủy",
                "body": f"Khoản lương tháng {row['month'].strftime('%m/%Y')} ({row['reason']}) đã bị hủy. Lý do: {reason}.",
                "data": json.dumps({"adjustment_id": str(adj_id), "month": row["month"].strftime("%Y-%m"), "audience": "STAFF"}),
            },
        )
        self.db.commit()
        return self._get_adjustment_detail(adj_id)

    def payroll_preview(
        self, scope: DataScope, *, month: str, company_id: uuid.UUID | None = None
    ) -> dict[str, Any]:
        from app.modules.scheduling.application.payroll import compute_monthly_payroll

        cid = company_id if scope.global_access else scope.company_id
        calc = compute_monthly_payroll(self.db, month=month, company_id=cid)
        return {
            "month": calc["month"],
            "total_estimated_pay": calc["total_estimated_pay"],
            "pending_adjustments_count": calc["pending_adjustments_count"],
            "missing_rate_duties": calc["missing_rate_duties"],
            "pending_adjustments": calc["pending_adjustments"],
            "items": calc["items"],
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
