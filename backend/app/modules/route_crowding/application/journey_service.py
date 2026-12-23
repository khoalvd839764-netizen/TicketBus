"""BE15: tìm địa điểm (Overture Places + Stops), đường tuyến (RouteShapes), dựng phương án (không tính giá)."""
from __future__ import annotations

import threading
import uuid
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.modules.route_crowding.domain.journey_models import (
    GraphStop,
    JourneyPolicy,
    PlaceSearchRequest,
    haversine_m,
    is_in_service_area,
    normalize_search_text,
    place_rank_key,
    plan_journey_options,
)

# Bộ nhớ đệm đồ thị trạm theo ngày hiệu lực và dấu vân tay bảng tuyến/trạm
_GRAPH_LOCK = threading.Lock()
_GRAPH_CACHE: dict[str, Any] = {
    "key": None,
    "route_stops": {},
    "shapes": {},
}


class JourneyService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.settings = get_settings()

    def today_business_date(self) -> date:
        return datetime.now(ZoneInfo(self.settings.business_timezone)).date()

    # ---------- 1. Tìm địa điểm (không ghi từ khóa hay tọa độ vào log) ----------
    def search_places(self, body: PlaceSearchRequest) -> dict[str, Any]:
        q_norm = normalize_search_text(body.q)
        if len(q_norm) < 2:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Từ khóa chưa hợp lệ",
                detail="Từ khóa tìm kiếm cần ít nhất 2 ký tự chữ hoặc số.",
            )

        today = self.today_business_date()
        near_lat = body.near.lat if body.near else None
        near_lng = body.near.lng if body.near else None

        # Ứng viên từ bảng places: khớp chính xác/tiền tố + gần đúng trigram
        exact_prefix_rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, name, name_search, address, category, lat, lng, confidence
                    FROM places
                    WHERE name_search = :q OR name_search LIKE :prefix
                    ORDER BY confidence DESC NULLS LAST
                    LIMIT 40
                    """
                ),
                {"q": q_norm, "prefix": f"{q_norm}%"},
            )
            .mappings()
            .all()
        )
        trgm_rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, name, name_search, address, category, lat, lng, confidence
                    FROM places
                    WHERE name_search % :q
                    ORDER BY similarity(name_search, :q) DESC, confidence DESC NULLS LAST
                    LIMIT 60
                    """
                ),
                {"q": q_norm},
            )
            .mappings()
            .all()
        )

        # Trạm xe buýt đang hiệu lực
        stop_rows = (
            self.db.execute(
                text(
                    """
                    SELECT DISTINCT s.id, s.name, s.lat, s.lng
                    FROM stops s
                    JOIN route_stops rs ON rs.stop_id = s.id
                    WHERE rs.valid_from <= :d AND (rs.valid_to IS NULL OR rs.valid_to >= :d)
                    """
                ),
                {"d": today},
            )
            .mappings()
            .all()
        )

        items_by_key: dict[tuple[str, str], dict[str, Any]] = {}
        for row in (*exact_prefix_rows, *trgm_rows):
            sid = str(row["id"])
            lat, lng = float(row["lat"]), float(row["lng"])
            dist = int(round(haversine_m(near_lat, near_lng, lat, lng))) if near_lat is not None and near_lng is not None else None
            items_by_key[("PLACE", sid)] = {
                "id": sid,
                "kind": "PLACE",
                "name": row["name"],
                "name_search": row["name_search"],
                "address": row["address"],
                "category": row["category"],
                "lat": lat,
                "lng": lng,
                "distance_m": dist,
                "confidence": float(row["confidence"]) if row["confidence"] is not None else None,
            }

        q_tokens = set(q_norm.split())
        for row in stop_rows:
            s_norm = normalize_search_text(row["name"])
            if not (s_norm == q_norm or s_norm.startswith(q_norm) or (q_tokens and q_tokens.issubset(set(s_norm.split())))):
                continue
            sid = str(row["id"])
            lat, lng = float(row["lat"]), float(row["lng"])
            dist = int(round(haversine_m(near_lat, near_lng, lat, lng))) if near_lat is not None and near_lng is not None else None
            items_by_key[("STOP", sid)] = {
                "id": sid,
                "kind": "STOP",
                "name": row["name"],
                "name_search": s_norm,
                "address": "Trạm xe buýt",
                "category": "bus_stop",
                "lat": lat,
                "lng": lng,
                "distance_m": dist,
                "confidence": 0.99,
            }

        ranked = sorted(items_by_key.values(), key=lambda x: place_rank_key(q_norm, x))
        out = []
        for it in ranked[: body.limit]:
            out.append(
                {
                    "id": it["id"],
                    "kind": it["kind"],
                    "name": it["name"],
                    "address": it["address"],
                    "category": it["category"],
                    "lat": it["lat"],
                    "lng": it["lng"],
                    "distance_m": it["distance_m"],
                }
            )
        return {"items": out}

    # ---------- 2. Đường tuyến ----------
    def get_route_shape(self, route_id: uuid.UUID, direction: str) -> dict[str, Any]:
        dir_norm = direction.upper().strip()
        if dir_norm not in ("OUT", "BACK"):
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Chiều tuyến không hợp lệ",
                detail="direction phải là OUT hoặc BACK.",
            )
        today = self.today_business_date()
        row = (
            self.db.execute(
                text(
                    """
                    SELECT route_id, direction, path
                    FROM route_shapes
                    WHERE route_id = :rid AND direction = :dir
                      AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                    ORDER BY valid_from DESC
                    LIMIT 1
                    """
                ),
                {"rid": route_id, "dir": dir_norm, "d": today},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Đường tuyến")
        return {"route_id": str(row["route_id"]), "direction": row["direction"], "path": row["path"]}

    # ---------- 3. Đồ thị trạm + dựng phương án (chưa gắn giá) ----------
    def _load_graph(self, on_date: date) -> tuple[dict[tuple[str, str], list[GraphStop]], dict[tuple[str, str], list[list[float]]]]:
        fp_row = self.db.execute(
            text(
                """
                SELECT
                    (SELECT count(*) FROM route_stops WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)),
                    (SELECT count(*) FROM route_shapes WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)),
                    (SELECT count(*) FROM routes)
                """
            ),
            {"d": on_date},
        ).first()
        cache_key = (on_date.isoformat(), tuple(fp_row) if fp_row else (0, 0, 0))
        with _GRAPH_LOCK:
            if _GRAPH_CACHE["key"] == cache_key:
                return _GRAPH_CACHE["route_stops"], _GRAPH_CACHE["shapes"]

        rows = (
            self.db.execute(
                text(
                    """
                    SELECT rs.route_id, r.ref AS route_ref, r.name AS route_name,
                           rs.direction, rs.seq, s.id AS stop_id, s.name AS stop_name,
                           s.lat, s.lng
                    FROM route_stops rs
                    JOIN routes r ON r.id = rs.route_id
                    JOIN stops s ON s.id = rs.stop_id
                    WHERE rs.valid_from <= :d AND (rs.valid_to IS NULL OR rs.valid_to >= :d)
                    ORDER BY rs.route_id, rs.direction, rs.seq ASC
                    """
                ),
                {"d": on_date},
            )
            .mappings()
            .all()
        )
        route_stops: dict[tuple[str, str], list[GraphStop]] = {}
        for r in rows:
            key = (str(r["route_id"]), str(r["direction"]))
            route_stops.setdefault(key, []).append(
                GraphStop(
                    stop_id=str(r["stop_id"]),
                    route_id=str(r["route_id"]),
                    route_ref=str(r["route_ref"]),
                    route_name=str(r["route_name"]),
                    direction=str(r["direction"]),
                    seq=int(r["seq"]),
                    name=str(r["stop_name"]),
                    lat=float(r["lat"]),
                    lng=float(r["lng"]),
                )
            )

        shape_rows = (
            self.db.execute(
                text(
                    """
                    SELECT DISTINCT ON (route_id, direction) route_id, direction, path
                    FROM route_shapes
                    WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                    ORDER BY route_id, direction, valid_from DESC
                    """
                ),
                {"d": on_date},
            )
            .mappings()
            .all()
        )
        shapes = {(str(r["route_id"]), str(r["direction"])): r["path"] for r in shape_rows}

        with _GRAPH_LOCK:
            _GRAPH_CACHE["key"] = cache_key
            _GRAPH_CACHE["route_stops"] = route_stops
            _GRAPH_CACHE["shapes"] = shapes
        return route_stops, shapes

    def plan_candidates(
        self,
        *,
        origin: tuple[float, float],
        dest: tuple[float, float],
        on_date: date,
        policy: JourneyPolicy,
    ) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
        if not is_in_service_area(origin[0], origin[1]) or not is_in_service_area(dest[0], dest[1]):
            raise ProblemException(
                status=422,
                code="OUT_OF_SERVICE_AREA",
                title="Ngoài khu vực phục vụ",
                detail="Điểm đi hoặc điểm đến nằm ngoài khu vực TP.HCM được hỗ trợ.",
            )
        route_stops, shapes = self._load_graph(on_date)
        return plan_journey_options(
            origin=origin,
            dest=dest,
            route_stops=route_stops,
            shapes=shapes,
            policy=policy,
        )
