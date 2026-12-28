from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session


class RouteRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_routes(self) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT r.id, r.ref, r.name,
                           tc.name AS company_name,
                           rv.fare_group_id,
                           COALESCE(rv.fare_mode, 'FLAT') AS fare_mode,
                           CASE
                               WHEN COALESCE(rv.fare_mode, 'FLAT') = 'STOP_COUNT' THEN COALESCE(
                                   (
                                       SELECT MAX(tb_reachable_fare(rv.fare_group_id, r.id, d.direction, CURRENT_DATE))
                                       FROM (
                                           SELECT DISTINCT direction FROM route_stops
                                           WHERE route_id = r.id AND valid_from <= CURRENT_DATE
                                             AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
                                       ) d
                                   ),
                                   tb_reachable_fare(rv.fare_group_id, r.id, 'OUT', CURRENT_DATE),
                                   fgp.base_fare,
                                   0
                               )
                               ELSE COALESCE(fgp.base_fare, 0)
                           END AS listed_fare
                    FROM routes r
                    LEFT JOIN transport_companies tc ON tc.id = r.company_id
                    LEFT JOIN LATERAL (
                        SELECT rv2.fare_group_id, rv2.fare_mode, rv2.exit_methods
                        FROM route_versions rv2
                        WHERE rv2.route_id = r.id
                          AND rv2.valid_from <= CURRENT_DATE
                          AND (rv2.valid_to IS NULL OR rv2.valid_to >= CURRENT_DATE)
                        ORDER BY rv2.valid_from DESC
                        LIMIT 1
                    ) rv ON TRUE
                    LEFT JOIN LATERAL (
                        SELECT fgp2.base_fare
                        FROM fare_group_prices fgp2
                        WHERE fgp2.fare_group_id = rv.fare_group_id
                          AND fgp2.valid_from <= CURRENT_DATE
                          AND (fgp2.valid_to IS NULL OR fgp2.valid_to >= CURRENT_DATE)
                        ORDER BY fgp2.valid_from DESC
                        LIMIT 1
                    ) fgp ON TRUE
                    ORDER BY r.ref ASC
                    """
                )
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def get_route(self, route_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT r.id, r.ref, r.name,
                           tc.name AS company_name,
                           COALESCE(rv.fare_mode, 'FLAT') AS fare_mode,
                           rv.exit_methods,
                           r.exit_methods_suspended,
                           rv.fare_group_id,
                           COALESCE(fgp.base_fare, 0) AS base_fare
                    FROM routes r
                    LEFT JOIN transport_companies tc ON tc.id = r.company_id
                    LEFT JOIN LATERAL (
                        SELECT rv2.fare_group_id, rv2.fare_mode, rv2.exit_methods
                        FROM route_versions rv2
                        WHERE rv2.route_id = r.id
                          AND rv2.valid_from <= CURRENT_DATE
                          AND (rv2.valid_to IS NULL OR rv2.valid_to >= CURRENT_DATE)
                        ORDER BY rv2.valid_from DESC
                        LIMIT 1
                    ) rv ON TRUE
                    LEFT JOIN LATERAL (
                        SELECT fgp2.base_fare
                        FROM fare_group_prices fgp2
                        WHERE fgp2.fare_group_id = rv.fare_group_id
                          AND fgp2.valid_from <= CURRENT_DATE
                          AND (fgp2.valid_to IS NULL OR fgp2.valid_to >= CURRENT_DATE)
                        ORDER BY fgp2.valid_from DESC
                        LIMIT 1
                    ) fgp ON TRUE
                    WHERE r.id = :rid
                    """
                ),
                {"rid": route_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_reachable_fare(self, fare_group_id: uuid.UUID, route_id: uuid.UUID, direction: str) -> int | None:
        return self.db.execute(
            text("SELECT tb_reachable_fare(:g, :r, :d, CURRENT_DATE)"),
            {"g": fare_group_id, "r": route_id, "d": direction},
        ).scalar()

    def get_policy(self, key: str) -> str | None:
        return self.db.execute(
            text(
                """
                SELECT value FROM fare_policies
                WHERE key = :key AND valid_from <= CURRENT_DATE
                  AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
                ORDER BY valid_from DESC
                LIMIT 1
                """
            ),
            {"key": key},
        ).scalar_one_or_none()

    def get_route_stops(self, route_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT rs.direction, rs.seq, s.id, s.name, s.lat, s.lng
                    FROM route_stops rs
                    JOIN stops s ON s.id = rs.stop_id
                    WHERE rs.route_id = :rid
                      AND rs.valid_from <= CURRENT_DATE
                      AND (rs.valid_to IS NULL OR rs.valid_to >= CURRENT_DATE)
                    ORDER BY rs.direction ASC, rs.seq ASC
                    """
                ),
                {"rid": route_id},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def list_all_route_stops(self) -> list[dict[str, Any]]:
        """Lấy trạm đang hiệu lực của mọi tuyến, cả hai chiều, trong một truy vấn."""
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT r.id AS route_id, s.id AS stop_id, s.name, s.lat, s.lng
                    FROM routes r
                    LEFT JOIN route_stops rs
                      ON rs.route_id = r.id
                     AND rs.valid_from <= CURRENT_DATE
                     AND (rs.valid_to IS NULL OR rs.valid_to >= CURRENT_DATE)
                    LEFT JOIN stops s ON s.id = rs.stop_id
                    ORDER BY r.ref ASC, rs.direction ASC, rs.seq ASC
                    """
                )
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]
