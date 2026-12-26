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
from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.modules.route_crowding.domain.journey_models import (
    GraphStop,
    JourneyPolicy,
    PlaceSearchRequest,
    RouteLine,
    build_route_line,
    haversine_m,
    hub_representative,
    is_in_service_area,
    match_tier,
    normalize_search_text,
    place_rank_key,
    plan_journey_options,
)

_PLACE_COLUMNS = "id, name, name_search, address, address_search, category, lat, lng, confidence"
_CONTAINING_CAP = 2000

# Bộ nhớ đệm đồ thị trạm theo ngày hiệu lực và băm nội dung tuyến/trạm/đường tuyến
_GRAPH_LOCK = threading.Lock()
_GRAPH_CACHE: dict[str, Any] = {
    "key": None,
    "lines": {},
    "pairs": {},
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
        near = (body.near.lat, body.near.lng) if body.near else None
        q_tokens = q_norm.split()
        items: dict[tuple[str, str], dict[str, Any]] = {}

        def add(rows: list[Any]) -> list[dict[str, Any]]:
            return [items.setdefault(("PLACE", str(r["id"])), self._place_item(r, near)) for r in rows]

        # Khớp cả tên hoặc đầu tên
        add(self._places("(name_search = :q OR name_search LIKE :prefix)", {"q": q_norm, "prefix": f"{q_norm}%"}, near))
        # Mọi nơi có tên chứa đủ từ (tên dài vẫn ra); đủ ít thì lấy hết để đếm độ nổi tiếng
        containing, complete = self._containing(q_tokens, near)
        containing_items = add(containing)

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
        stop_items: list[dict[str, Any]] = []
        for row in stop_rows:
            item = self._place_item(
                {**row, "name_search": normalize_search_text(row["name"]), "address": "Trạm xe buýt",
                 "category": "bus_stop", "confidence": 0.99},
                near,
                kind="STOP",
            )
            if match_tier(q_norm, item) <= 2:
                items[("STOP", item["id"])] = item
                stop_items.append(item)

        # Chưa đủ kết quả theo tên: tìm theo địa chỉ, rồi gần đúng
        if len(items) < body.limit and len(q_tokens) >= 2:
            add(self._places_by_words("address_search", q_tokens, near, limit=100))
        has_match = any(match_tier(q_norm, it) <= 3 for it in items.values())
        fuzzy: list[dict[str, Any]] = []
        if len(items) < body.limit:
            fuzzy = self._fuzzy(q_norm, body.limit)
            for row in fuzzy:
                item = add([row])[0]
                item["similarity"] = float(row["sim"])

        ranked = sorted(items.values(), key=lambda x: place_rank_key(q_norm, x))
        current = ranked[0] if ranked else None
        hub = None
        if complete:
            mentions = [(float(r["lat"]), float(r["lng"])) for r in containing]
            hub = hub_representative(q_norm, containing_items + stop_items, mentions, current)
        if not has_match and fuzzy:
            hub = self._corrected_hub(fuzzy, near, current)
        if hub is not None:
            ranked = [hub[0], *(it for it in ranked if it["id"] != hub[0]["id"])]
        fields = ("id", "kind", "name", "address", "category", "lat", "lng", "distance_m")
        return {"items": [{f: it[f] for f in fields} for it in ranked[: body.limit]]}

    def _corrected_hub(
        self,
        fuzzy: list[Any],
        near: tuple[float, float] | None,
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any], int] | None:
        """Gõ sai: thử các tên giống nhất, tên nào có cụm nổi tiếng lớn nhất thì đưa nơi đó lên đầu."""
        top = float(fuzzy[0]["sim"])
        names = list(dict.fromkeys(r["name_search"] for r in fuzzy if float(r["sim"]) >= top - 0.01))[:5]
        best: tuple[dict[str, Any], int] | None = None
        for name in names:
            rows, complete = self._containing(name.split(), near)
            if not complete:
                continue
            found = hub_representative(
                name,
                [self._place_item(r, near) for r in rows],
                [(float(r["lat"]), float(r["lng"])) for r in rows],
                current,
            )
            if found is not None and (best is None or found[1] > best[1]):
                best = found
        return best

    @staticmethod
    def _place_item(row: Any, near: tuple[float, float] | None, *, kind: str = "PLACE") -> dict[str, Any]:
        lat, lng = float(row["lat"]), float(row["lng"])
        return {
            "id": str(row["id"]),
            "kind": kind,
            "name": row["name"],
            "name_search": row["name_search"],
            "address": row["address"],
            "address_search": row.get("address_search"),
            "category": row["category"],
            "lat": lat,
            "lng": lng,
            "distance_m": int(round(haversine_m(near[0], near[1], lat, lng))) if near else None,
            "confidence": float(row["confidence"]) if row["confidence"] is not None else None,
        }

    def _select_places(self, where: str, params: dict[str, Any], order: str, limit: int) -> list[Any]:
        # where/order chỉ ghép từ chuỗi cố định trong file này, giá trị luôn qua tham số
        sql = f"SELECT {_PLACE_COLUMNS} FROM places WHERE {where} {order} LIMIT :lim"
        return list(self.db.execute(text(sql), {**params, "lim": limit}).mappings().all())

    def _nearby_places(self, where: str, params: dict[str, Any], near: tuple[float, float]) -> list[Any]:
        return self._select_places(
            f"{where} AND lat BETWEEN :la - 0.1 AND :la + 0.1 AND lng BETWEEN :ln - 0.1 AND :ln + 0.1",
            {**params, "la": near[0], "ln": near[1]},
            "ORDER BY (lat - :la) * (lat - :la) + (lng - :ln) * (lng - :ln)",
            40,
        )

    def _places(
        self, where: str, params: dict[str, Any], near: tuple[float, float] | None, limit: int = 40
    ) -> list[Any]:
        """Lấy theo độ tin cậy; bị cắt bớt mà có near thì lấy thêm các nơi gần."""
        rows = self._select_places(where, params, "ORDER BY confidence DESC NULLS LAST", limit)
        if near and len(rows) == limit:
            rows += self._nearby_places(where, params, near)
        return rows

    @staticmethod
    def _word_filter(column: str, tokens: list[str]) -> tuple[str, dict[str, Any]] | None:
        """Cột chứa đủ từng từ. LIKE '%từ%' dùng được chỉ mục trigram khi có từ >= 3 ký tự."""
        if not any(len(t) >= 3 for t in tokens):
            return None
        where, params = [], {}
        for i, token in enumerate(tokens):  # token chỉ gồm a-z0-9 nên không cần thoát ký tự LIKE
            where.append(f"{column} LIKE :c{i} AND (' ' || {column} || ' ') LIKE :w{i}")
            params[f"c{i}"], params[f"w{i}"] = f"%{token}%", f"% {token} %"
        return " AND ".join(where), params

    def _places_by_words(
        self, column: str, tokens: list[str], near: tuple[float, float] | None, limit: int
    ) -> list[Any]:
        flt = self._word_filter(column, tokens)
        return self._places(flt[0], flt[1], near, limit) if flt else []

    def _containing(self, tokens: list[str], near: tuple[float, float] | None) -> tuple[list[Any], bool]:
        """Nơi có tên chứa đủ từ, và đã lấy đủ hay chưa (từ khóa quá chung thì không)."""
        flt = self._word_filter("name_search", tokens)
        if flt is None:
            return [], False
        rows = self._select_places(flt[0], flt[1], "", _CONTAINING_CAP + 1)
        if len(rows) <= _CONTAINING_CAP:
            return rows, True
        return self._places(flt[0], flt[1], near, 60), False

    def _fuzzy(self, q_norm: str, limit: int) -> list[Any]:
        sql = text(
            f"""
            SELECT {_PLACE_COLUMNS}, similarity(name_search, :q) AS sim
            FROM places
            WHERE name_search % :q
            ORDER BY sim DESC, confidence DESC NULLS LAST
            LIMIT 60
            """
        )
        rows: list[Any] = []
        # Ngưỡng cao quét ít dòng hơn nhiều; không đủ mới hạ về mặc định của pg_trgm
        for threshold in ("0.45", "0.3"):
            self.db.execute(text("SELECT set_config('pg_trgm.similarity_threshold', :t, true)"), {"t": threshold})
            rows = list(self.db.execute(sql, {"q": q_norm}).mappings().all())
            if len(rows) >= limit:
                break
        return rows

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
    def _load_graph(
        self, on_date: date
    ) -> tuple[dict[tuple[str, str], RouteLine], dict[Any, list[tuple[int, int, float]]]]:
        fingerprint = self.db.execute(
            text(
                """
                SELECT
                    (SELECT md5(coalesce(string_agg(
                                md5(concat_ws('|', rs.route_id, rs.direction, rs.seq, r.ref, r.name,
                                              s.id, s.name, s.lat, s.lng)),
                                '' ORDER BY rs.route_id, rs.direction, rs.seq, s.id), ''))
                     FROM route_stops rs
                     JOIN routes r ON r.id = rs.route_id
                     JOIN stops s ON s.id = rs.stop_id
                     WHERE rs.valid_from <= :d AND (rs.valid_to IS NULL OR rs.valid_to >= :d)),
                    (SELECT md5(coalesce(string_agg(
                                md5(concat_ws('|', route_id, direction, valid_from, path::text)),
                                '' ORDER BY route_id, direction, valid_from), ''))
                     FROM route_shapes
                     WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d))
                """
            ),
            {"d": on_date},
        ).one()
        cache_key = (on_date.isoformat(), tuple(fingerprint))
        with _GRAPH_LOCK:
            if _GRAPH_CACHE["key"] == cache_key:
                return _GRAPH_CACHE["lines"], _GRAPH_CACHE["pairs"]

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

        lines = {key: build_route_line(stops, shapes.get(key)) for key, stops in route_stops.items()}
        pairs: dict[Any, list[tuple[int, int, float]]] = {}

        with _GRAPH_LOCK:
            _GRAPH_CACHE["key"] = cache_key
            _GRAPH_CACHE["lines"] = lines
            _GRAPH_CACHE["pairs"] = pairs
        return lines, pairs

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
        lines, pairs = self._load_graph(on_date)
        return plan_journey_options(origin=origin, dest=dest, lines=lines, policy=policy, pair_cache=pairs)


def warm_journey_graph() -> None:
    """Dựng sẵn sơ đồ tuyến để khách đầu tiên sau khi bật máy chủ, hoặc sang ngày mới, không phải chờ."""
    with Session(get_app_engine()) as db:
        svc = JourneyService(db)
        svc._load_graph(svc.today_business_date())
