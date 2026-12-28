from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.core.errors import ProblemException
from app.modules.route_crowding.infrastructure.repository import RouteRepository


def _split_methods(value: str | None) -> set[str]:
    return {x.strip().upper() for x in (value or "").split(",") if x.strip()}


class RouteService:
    def __init__(self, db: Session) -> None:
        self.repo = RouteRepository(db)

    def list_public_routes(self) -> dict[str, Any]:
        rows = self.repo.list_routes()
        items = [
            {
                "id": str(r["id"]),
                "ref": r["ref"],
                "name": r["name"],
                "company_name": r["company_name"],
                "fare_mode": r["fare_mode"],
                "listed_fare": int(r["listed_fare"]),
                "fare_group_id": str(r["fare_group_id"]) if r.get("fare_group_id") else None,
            }
            for r in rows
        ]
        return {"items": items, "next_cursor": None}

    def list_public_stops(self) -> dict[str, Any]:
        """Trả danh sách trạm không trùng và chỉ số trạm theo từng tuyến."""
        rows = self.repo.list_all_route_stops()
        stops: list[dict[str, Any]] = []
        stop_index: dict[str, int] = {}
        routes: dict[str, list[int]] = {}
        seen_in_route: dict[str, set[int]] = {}
        for r in rows:
            rid = str(r["route_id"])
            if rid not in routes:
                routes[rid] = []
                seen_in_route[rid] = set()
            if r["stop_id"] is None:
                continue
            sid = str(r["stop_id"])
            idx = stop_index.get(sid)
            if idx is None:
                idx = len(stops)
                stop_index[sid] = idx
                stops.append({"name": r["name"], "lat": round(float(r["lat"]), 5), "lng": round(float(r["lng"]), 5)})
            if idx not in seen_in_route[rid]:
                seen_in_route[rid].add(idx)
                routes[rid].append(idx)
        return {"stops": stops, "routes": routes}

    def _exit_methods(self, row: dict[str, Any]) -> list[str]:
        """ERD RouteVersions: NONE = tắt hết, rỗng = theo FarePolicies; trừ cách đang tắt khẩn cấp."""
        if row["fare_mode"] == "FLAT":
            return []
        configured = _split_methods(row["exit_methods"]) or _split_methods(self.repo.get_policy("EXIT_METHODS"))
        suspended = _split_methods(row["exit_methods_suspended"])
        return [m for m in ("APP", "READER") if m in configured and m not in suspended]

    def get_public_route(self, route_id: uuid.UUID) -> dict[str, Any]:
        row = self.repo.get_route(route_id)
        if not row:
            raise ProblemException(
                status=404,
                code="NOT_FOUND",
                title="Không tìm thấy",
                detail="Tuyến không tồn tại.",
            )
        stops_rows = self.repo.get_route_stops(route_id)
        by_dir: dict[str, list[dict[str, Any]]] = {"OUT": [], "BACK": []}
        for s in stops_rows:
            d = s["direction"]
            by_dir.setdefault(d, []).append(
                {
                    "id": str(s["id"]),
                    "seq": int(s["seq"]),
                    "name": s["name"],
                    "lat": float(s["lat"]),
                    "lng": float(s["lng"]),
                }
            )
        def listed(direction: str) -> int:
            if row["fare_mode"] != "STOP_COUNT":
                return int(row["base_fare"])
            fare = self.repo.get_reachable_fare(row["fare_group_id"], route_id, direction)
            return int(row["base_fare"] if fare is None else fare)

        directions = []
        for direction in ("OUT", "BACK"):
            st = by_dir.get(direction, [])
            if st:
                directions.append(
                    {
                        "direction": direction,
                        "from": st[0]["name"],
                        "to": st[-1]["name"],
                        "stops": st,
                        "listed_fare": listed(direction),
                    }
                )
        exit_methods = self._exit_methods(row)
        return {
            "id": str(row["id"]),
            "ref": row["ref"],
            "name": row["name"],
            "company_name": row["company_name"],
            "fare_mode": row["fare_mode"],
            "listed_fare": max((d["listed_fare"] for d in directions), default=listed("OUT")),
            "exit_methods": exit_methods,
            "directions": directions,
        }

    def get_route_crowding(self, route_id: uuid.UUID) -> dict[str, Any]:
        from datetime import datetime, timezone
        from sqlalchemy import text

        row = self.repo.get_route(route_id)
        if not row:
            raise ProblemException(
                status=404, code="NOT_FOUND", title="Không tìm thấy", detail="Tuyến không tồn tại."
            )
        low_pct = int(self.repo.get_policy("CROWDING_LOW_PCT") or "40")
        high_pct = int(self.repo.get_policy("CROWDING_HIGH_PCT") or "75")
        default_seats = max(1, int(self.repo.get_policy("CROWDING_DEFAULT_SEATS") or "50"))

        occ_rows = self.repo.db.execute(
            text(
                """
                SELECT o.boarded, o.exited, o.updated_at, sh.vehicle_plate
                FROM trip_occupancy o
                JOIN trips t ON t.id = o.trip_id
                JOIN shifts sh ON sh.id = t.shift_id
                WHERE sh.route_id = :rid AND t.ended_at IS NULL AND sh.status = 'OPEN'
                ORDER BY o.updated_at DESC
                LIMIT 10
                """
            ),
            {"rid": route_id},
        ).mappings().all()

        has_vehicles = bool(
            self.repo.db.execute(text("SELECT to_regclass('public.vehicles') IS NOT NULL")).scalar_one()
        )
        if occ_rows:
            pcts: list[float] = []
            latest_at = occ_rows[0]["updated_at"]
            for o in occ_rows:
                seats = default_seats
                if has_vehicles and o["vehicle_plate"]:
                    s = self.repo.db.execute(
                        text("SELECT seats FROM vehicles WHERE plate = :p"), {"p": o["vehicle_plate"]}
                    ).scalar_one_or_none()
                    if s and int(s) > 0:
                        seats = int(s)
                onboard = max(0, int(o["boarded"]) - int(o["exited"]))
                pcts.append(min(100.0, onboard * 100.0 / seats))
            avg_pct = round(sum(pcts) / len(pcts))
            if avg_pct < low_pct:
                level, label = "LOW", "Vắng"
            elif avg_pct <= high_pct:
                level, label = "MEDIUM", "Vừa"
            else:
                level, label = "HIGH", "Đông"
            return {
                "route_id": str(route_id),
                "level": level,
                "label": label,
                "occupancy_pct": avg_pct,
                "updated_at": latest_at.isoformat(),
            }

        rating = self.repo.db.execute(
            text(
                """
                SELECT tr.crowd, tr.created_at
                FROM trip_ratings tr
                JOIN scan_logs sl ON sl.id = tr.scan_log_id
                JOIN trips t ON t.id = sl.trip_id
                JOIN shifts sh ON sh.id = t.shift_id
                WHERE sh.route_id = :rid AND tr.created_at >= now() - interval '60 minutes'
                ORDER BY tr.created_at DESC
                LIMIT 1
                """
            ),
            {"rid": route_id},
        ).mappings().first()
        if rating:
            lvl = str(rating["crowd"])
            lbl = {"LOW": "Vắng", "MEDIUM": "Vừa", "HIGH": "Đông"}.get(lvl, "Chưa rõ")
            pct = {"LOW": 25, "MEDIUM": 55, "HIGH": 85}.get(lvl, 0)
            return {
                "route_id": str(route_id),
                "level": lvl,
                "label": lbl,
                "occupancy_pct": pct,
                "updated_at": rating["created_at"].isoformat(),
            }

        return {
            "route_id": str(route_id),
            "level": "UNKNOWN",
            "label": "Chưa có dữ liệu",
            "occupancy_pct": None,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
