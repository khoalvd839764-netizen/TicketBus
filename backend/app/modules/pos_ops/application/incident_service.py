"""Báo động SOS (docs/04-functions/sos-incident.md): chỉ báo và theo dõi, không tự đổi ca."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope
from app.modules.pos_ops.domain.incident_models import RaiseIncidentRequest, UpdateIncidentRequest
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository

_SELECT = """
    SELECT i.*, r.ref AS route_ref, u.full_name AS user_name, a.full_name AS acked_by_name,
           d.full_name AS resolved_by_name, c.name AS company_name,
           (i.status = 'NEW' AND (i.kind NOT IN ('BREAKDOWN', 'OTHER')
               OR i.received_at < now() - make_interval(secs => :escalate))) AS escalated
    FROM incidents i
    JOIN routes r ON r.id = i.route_id
    JOIN users u ON u.id = i.user_id
    JOIN transport_companies c ON c.id = i.company_id
    LEFT JOIN users a ON a.id = i.acked_by
    LEFT JOIN users d ON d.id = i.resolved_by
"""


def _view(row: Any) -> dict[str, Any]:
    iso = lambda v: v.isoformat() if v else None
    return {
        "id": str(row["id"]),
        "kind": row["kind"],
        "status": row["status"],
        "false_alarm": row["false_alarm"],
        "pressed_at": row["pressed_at"].isoformat(),
        "received_at": row["received_at"].isoformat(),
        "route_ref": row["route_ref"],
        "vehicle_plate": row["vehicle_plate"],
        "user_name": row["user_name"],
        "lat": row["lat"],
        "lng": row["lng"],
        "acked_at": iso(row["acked_at"]),
        "acked_by_name": row["acked_by_name"],
        "resolved_at": iso(row["resolved_at"]),
        "resolution_note": row["resolution_note"],
        "resolved_by_name": row["resolved_by_name"],
        "company_name": row["company_name"],
        "escalated": row["escalated"],
    }


class IncidentService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = PosOpsRepository(db)
        self.escalate = get_settings().sos_escalate_seconds

    def _row(self, incident_id: uuid.UUID, *, lock: bool = False) -> Any:
        if lock:
            self.db.execute(text("SELECT 1 FROM incidents WHERE id = :id FOR UPDATE"), {"id": incident_id})
        return (
            self.db.execute(text(_SELECT + " WHERE i.id = :id"), {"id": incident_id, "escalate": self.escalate})
            .mappings()
            .first()
        )

    # ---------- POS ----------
    def raise_incident(self, scope: DataScope, body: RaiseIncidentRequest) -> dict[str, Any]:
        shift = self.repo.get_shift_by_id(body.shift_id)
        # Chỉ ca của chính mình trên chính máy này; ca của người khác coi như không có
        if not shift or shift["user_id"] != scope.user_id or shift["device_id"] != scope.device_id:
            raise not_found("Ca làm việc")
        # Gửi lại cùng mã không tạo bản ghi mới, cũng không ghi đè loại đã chọn
        if not self._row(body.id):
            if shift["status"] != "OPEN":
                raise ProblemException(status=409, code="SHIFT_ALREADY_CLOSED", title="Ca đã đóng",
                                       detail="Chỉ báo SOS được khi ca đang mở.")
            pressed = body.pressed_at if body.pressed_at.tzinfo else body.pressed_at.replace(tzinfo=timezone.utc)
            self.db.execute(
                text(
                    """
                    INSERT INTO incidents (id, company_id, shift_id, trip_id, user_id, device_id, route_id,
                                           vehicle_plate, kind, lat, lng, pressed_at)
                    VALUES (:id, :company, :shift, :trip, :user, :device, :route, :plate, :kind, :lat, :lng, :pressed)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "id": body.id, "company": shift["company_id"], "shift": body.shift_id, "trip": body.trip_id,
                    "user": scope.user_id, "device": scope.device_id, "route": shift["route_id"],
                    "plate": shift["vehicle_plate"], "kind": body.kind, "lat": body.lat, "lng": body.lng,
                    # Giờ máy chạy nhanh thì lấy giờ server
                    "pressed": min(pressed, datetime.now(timezone.utc)),
                },
            )
        return self.get_for_pos(scope, body.id)

    def get_for_pos(self, scope: DataScope, incident_id: uuid.UUID, *, lock: bool = False) -> dict[str, Any]:
        row = self._row(incident_id, lock=lock)
        if not row or row["user_id"] != scope.user_id:
            raise not_found("Báo động")
        return _view(row)

    def update_from_pos(self, scope: DataScope, incident_id: uuid.UUID, body: UpdateIncidentRequest) -> dict[str, Any]:
        if self.get_for_pos(scope, incident_id, lock=True)["status"] == "RESOLVED":
            raise ProblemException(status=409, code="INCIDENT_RESOLVED", title="Báo động đã đóng",
                                   detail="Quản lý đã đóng báo động này.")
        self.db.execute(
            text("UPDATE incidents SET kind = COALESCE(:kind, kind), false_alarm = COALESCE(:fa, false_alarm) WHERE id = :id"),
            {"kind": body.kind, "fa": body.false_alarm, "id": incident_id},
        )
        return self.get_for_pos(scope, incident_id)

    # ---------- Web Admin ----------
    def _company_filter(self, scope: DataScope) -> tuple[bool, uuid.UUID | None]:
        """(có được xem không, lọc theo đơn vị nào); Trung tâm xem mọi đơn vị."""
        if scope.is_center or "ADMIN" in scope.role_keys:
            return True, None
        return scope.company_id is not None, scope.company_id

    def _list(self, where: str, params: dict[str, Any]) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    _SELECT
                    + " WHERE (CAST(:company AS uuid) IS NULL OR i.company_id = :company) "
                    + where
                    + " ORDER BY i.received_at DESC, i.id LIMIT :limit OFFSET :offset"
                ),
                {"escalate": self.escalate, **params},
            )
            .mappings()
            .all()
        )
        return [_view(r) for r in rows]

    def list_open(self, scope: DataScope) -> dict[str, Any]:
        allowed, company = self._company_filter(scope)
        if not allowed:
            return {"items": [], "next_cursor": None}
        items = self._list("AND i.status <> 'RESOLVED'", {"company": company, "limit": 50, "offset": 0})
        return {"items": items, "next_cursor": None}

    def list_history(
        self, scope: DataScope, *, from_date: date | None, to_date: date | None, kind: str | None,
        cursor: str | None, limit: int,
    ) -> dict[str, Any]:
        allowed, company = self._company_filter(scope)
        if not allowed:
            return {"items": [], "next_cursor": None}
        offset = int(cursor) if cursor and cursor.isdigit() else 0
        # Ngày theo múi giờ nghiệp vụ, không phải UTC
        items = self._list(
            """
            AND (CAST(:from_date AS date) IS NULL OR (i.pressed_at AT TIME ZONE :tz)::date >= :from_date)
            AND (CAST(:to_date AS date) IS NULL OR (i.pressed_at AT TIME ZONE :tz)::date <= :to_date)
            AND (CAST(:kind AS text) IS NULL OR i.kind = :kind)
            """,
            {
                "company": company, "from_date": from_date, "to_date": to_date, "kind": kind,
                "tz": get_settings().business_timezone, "limit": limit + 1, "offset": offset,
            },
        )
        return {"items": items[:limit], "next_cursor": str(offset + limit) if len(items) > limit else None}

    def _managed(self, scope: DataScope, incident_id: uuid.UUID) -> Any:
        row = self._row(incident_id, lock=True)
        if not row:
            raise not_found("Báo động")
        if not scope.is_center:
            assert_company_access(scope, row["company_id"], "Báo động")
        return row

    def acknowledge(self, scope: DataScope, incident_id: uuid.UUID) -> dict[str, Any]:
        if self._managed(scope, incident_id)["status"] == "NEW":
            self.db.execute(
                text("UPDATE incidents SET status = 'ACKNOWLEDGED', acked_by = :by, acked_at = now() WHERE id = :id"),
                {"by": scope.user_id, "id": incident_id},
            )
            write_audit_log(self.db, actor_id=scope.user_id, action="INCIDENT_ACK", entity="incidents",
                            entity_id=incident_id, after={"status": "ACKNOWLEDGED"})
        return _view(self._row(incident_id))

    def resolve(
        self, scope: DataScope, incident_id: uuid.UUID, note: str, *, false_alarm: bool = False
    ) -> dict[str, Any]:
        clean = note.strip()
        if not clean:
            raise ProblemException(status=400, code="REASON_REQUIRED", title="Thiếu cách xử lý",
                                   detail="Ghi lại đã xử lý thế nào trước khi đóng.")
        if self._managed(scope, incident_id)["status"] != "RESOLVED":
            self.db.execute(
                text(
                    """
                    UPDATE incidents
                    SET status = 'RESOLVED', resolved_by = :by, resolved_at = now(), resolution_note = :note,
                        false_alarm = CASE WHEN :fa THEN TRUE ELSE false_alarm END
                    WHERE id = :id
                    """
                ),
                {"by": scope.user_id, "id": incident_id, "fa": false_alarm, "note": clean},
            )
            write_audit_log(self.db, actor_id=scope.user_id, action="INCIDENT_RESOLVE", entity="incidents",
                            entity_id=incident_id, after={"status": "RESOLVED", "false_alarm": false_alarm}, reason=clean)
        return _view(self._row(incident_id))
