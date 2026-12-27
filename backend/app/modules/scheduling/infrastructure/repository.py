from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.security import DataScope


class SchedulingRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_assignments(
        self,
        scope: DataScope,
        *,
        week_start: date | None,
        limit: int,
        offset: int,
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        clauses = ["1=1"]
        if not scope.global_access:
            clauses.append("sa.company_id = :cid")
            params["cid"] = scope.company_id
        if week_start is not None:
            clauses.append("sa.work_date >= :w_start AND sa.work_date < (:w_start + INTERVAL '7 days')")
            params["w_start"] = week_start
        where_sql = " AND ".join(clauses)
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT sa.id, sa.user_id, COALESCE(u.full_name, u.username, '') AS user_name,
                           sa.role, sa.duty, sa.pos_holder,
                           sa.route_id, r.ref AS route_ref, r.name AS route_name,
                           sa.vehicle_plate, sa.counter_location,
                           sa.start_at, sa.end_at, sa.status, sa.company_id
                    FROM shift_assignments sa
                    JOIN users u ON u.id = sa.user_id
                    LEFT JOIN routes r ON r.id = sa.route_id
                    WHERE {where_sql}
                    ORDER BY sa.start_at ASC, sa.id ASC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def lock_assignment(self, assignment_id: uuid.UUID) -> None:
        self.db.execute(
            text("SELECT id FROM shift_assignments WHERE id = :aid FOR UPDATE"),
            {"aid": assignment_id},
        )

    def route_exists(self, route_id: uuid.UUID) -> bool:
        val = self.db.execute(text("SELECT 1 FROM routes WHERE id = :rid"), {"rid": route_id}).scalar_one_or_none()
        return val is not None

    def user_has_role(self, user_id: uuid.UUID, role: str) -> bool:
        val = self.db.execute(
            text("SELECT 1 FROM user_roles WHERE user_id = :uid AND role = :role"),
            {"uid": user_id, "role": role},
        ).scalar_one_or_none()
        return val is not None

    def get_assignment_by_id(self, assignment_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.user_id, COALESCE(u.full_name, u.username, '') AS user_name,
                           sa.role, sa.duty, sa.pos_holder,
                           sa.route_id, r.ref AS route_ref, r.name AS route_name,
                           sa.vehicle_plate, sa.counter_location,
                           sa.start_at, sa.end_at, sa.status, sa.company_id, sa.work_date,
                           COALESCE(rv.fare_mode, 'FLAT') AS fare_mode
                    FROM shift_assignments sa
                    JOIN users u ON u.id = sa.user_id
                    LEFT JOIN routes r ON r.id = sa.route_id
                    LEFT JOIN LATERAL (
                        SELECT rv2.fare_mode
                        FROM route_versions rv2
                        WHERE rv2.route_id = sa.route_id
                          AND rv2.valid_from <= sa.work_date
                          AND (rv2.valid_to IS NULL OR rv2.valid_to >= sa.work_date)
                        ORDER BY rv2.valid_from DESC
                        LIMIT 1
                    ) rv ON TRUE
                    WHERE sa.id = :aid
                    """
                ),
                {"aid": assignment_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def has_user_time_conflict(self, user_id: uuid.UUID, start_at: datetime, end_at: datetime) -> bool:
        val = self.db.execute(
            text(
                """
                SELECT 1 FROM shift_assignments
                WHERE user_id = :uid
                  AND status <> 'CANCELLED'
                  AND tstzrange(start_at, end_at, '[)') && tstzrange(:s, :e, '[)')
                LIMIT 1
                """
            ),
            {"uid": user_id, "s": start_at, "e": end_at},
        ).scalar_one_or_none()
        return val is not None

    def insert_assignment(
        self,
        *,
        assignment_id: uuid.UUID,
        user_id: uuid.UUID,
        company_id: uuid.UUID,
        role: str,
        duty: str | None,
        pos_holder: bool,
        route_id: uuid.UUID | None,
        vehicle_plate: str | None,
        counter_location: str | None,
        work_date: date,
        start_at: datetime,
        end_at: datetime,
        override_reason: str | None = None,
    ) -> dict[str, Any]:
        self.db.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, user_id, route_id, company_id, vehicle_plate, work_date,
                    role, duty, pos_holder, start_at, end_at, counter_location, status, override_reason
                )
                VALUES (
                    :id, :uid, :rid, :cid, :plate, :wdate,
                    :role, :duty, :pos_holder, :s, :e, :counter, 'PUBLISHED', :override_reason
                )
                """
            ),
            {
                "id": assignment_id,
                "uid": user_id,
                "rid": route_id,
                "cid": company_id,
                "plate": vehicle_plate,
                "wdate": work_date,
                "role": role,
                "duty": duty,
                "pos_holder": pos_holder,
                "s": start_at,
                "e": end_at,
                "counter": counter_location,
                "override_reason": override_reason,
            },
        )
        res = self.get_assignment_by_id(assignment_id)
        assert res is not None
        return res

    def update_status(self, assignment_id: uuid.UUID, new_status: str) -> dict[str, Any] | None:
        self.db.execute(
            text("UPDATE shift_assignments SET status = :st WHERE id = :aid"),
            {"aid": assignment_id, "st": new_status},
        )
        return self.get_assignment_by_id(assignment_id)

    def list_today_crew_assignments(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.route_id, r.ref AS route_ref, r.name AS route_name,
                           COALESCE(rv.fare_mode, 'FLAT') AS fare_mode,
                           sa.vehicle_plate, sa.duty, sa.start_at, sa.end_at, sa.status,
                           EXISTS (
                               SELECT 1 FROM devices d
                               WHERE d.kind = 'EXIT_READER'
                                 AND d.status = 'ACTIVE'
                                 AND d.vehicle_plate = sa.vehicle_plate
                           ) AS has_exit_reader
                    FROM shift_assignments sa
                    LEFT JOIN routes r ON r.id = sa.route_id
                    LEFT JOIN LATERAL (
                        SELECT rv2.fare_mode
                        FROM route_versions rv2
                        WHERE rv2.route_id = sa.route_id
                          AND rv2.valid_from <= CURRENT_DATE
                          AND (rv2.valid_to IS NULL OR rv2.valid_to >= CURRENT_DATE)
                        ORDER BY rv2.valid_from DESC
                        LIMIT 1
                    ) rv ON TRUE
                    WHERE sa.user_id = :uid
                      AND sa.role = 'CREW'
                      AND sa.work_date = CURRENT_DATE
                      AND sa.status IN ('PUBLISHED', 'OPEN')
                    ORDER BY sa.start_at ASC
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_user_basic(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        # Khóa dòng người dùng: hai yêu cầu phân ca đồng thời phải lần lượt kiểm trùng giờ
        row = (
            self.db.execute(
                text("SELECT id, company_id, status FROM users WHERE id = :uid FOR UPDATE"),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_company_status(self, company_id: uuid.UUID | None) -> str | None:
        if company_id is None:
            return None
        return self.db.execute(
            text("SELECT status FROM transport_companies WHERE id = :cid"),
            {"cid": company_id},
        ).scalar_one_or_none()
