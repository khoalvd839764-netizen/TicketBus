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
