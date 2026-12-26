"""Domain models và thuật toán thuần cho tìm địa điểm, gợi ý tuyến (BE15). Không import FastAPI/SQLAlchemy."""
from __future__ import annotations

import math
import re
import unicodedata
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

# Khu vực phục vụ TP.HCM khớp phạm vi dữ liệu Overture đã nạp (DB04)
SERVICE_BBOX = {
    "lat_min": 10.35,
    "lat_max": 11.17,
    "lng_min": 106.35,
    "lng_max": 107.03,
}

# Đường thẳng -> đường đi bộ/xe thực tế ước lượng (journey-planning.md)
ROAD_FACTOR = 1.3

PRIMARY_CATEGORIES = {
    "market",
    "public_plaza",
    "hospital",
    "university",
    "college",
    "school",
    "park",
    "shopping_mall",
    "train_station",
    "bus_station",
    "airport",
    "stadium",
    "museum",
    "temple",
    "church",
    "pagoda",
    "landmark",
    "tourist_attraction",
    "library",
    "post_office",
}

SUB_ENTITY_CATEGORIES = {
    "pharmacy",
    "clinic",
    "dentist",
    "beauty_salon",
    "hostel",
    "hotel",
    "funeral_service",
    "veterinarian",
    "atm",
    "parking",
    "convenience_store",
    "coffee_shop",
    "cafe",
    "restaurant",
    "fast_food_restaurant",
    "grocery_store",
    "party_and_event_planning",
    "fairgrounds",
    "night_market",
    "outpatient_care_facility",
}

_SUB_ENTITY_PREFIXES = (
    "khoa ",
    "phong ",
    "cong so ",
    "cong ",
    "nha vinh biet ",
    "cafe ",
    "tiem ",
    "nha thuoc ",
    "bai giu xe ",
    "bai do xe ",
    "quay ",
    "vien tham my ",
    "trung tam ",
)


def normalize_search_text(value: str | None) -> str:
    """Giống hệt data/etl/normalize.py: bỏ dấu tiếng Việt (kể cả đ/Đ -> d), chữ thường, gom khoảng trắng."""
    if not value:
        return ""
    s = value.replace("đ", "d").replace("Đ", "d").lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(min(1.0, a)))


def is_in_service_area(lat: float, lng: float) -> bool:
    return (
        SERVICE_BBOX["lat_min"] <= lat <= SERVICE_BBOX["lat_max"]
        and SERVICE_BBOX["lng_min"] <= lng <= SERVICE_BBOX["lng_max"]
    )


def _contains_all(q_tokens: set[str], value: str | None) -> bool:
    return bool(q_tokens) and q_tokens.issubset((value or "").split())


def match_tier(q_norm: str, item: dict[str, Any]) -> int:
    """0 khớp cả tên, 1 bắt đầu bằng từ khóa, 2 tên chứa đủ từ, 3 địa chỉ chứa đủ từ, 4 gần đúng."""
    name_norm = item.get("name_search") or normalize_search_text(item.get("name"))
    q_tokens = set(q_norm.split())
    if name_norm == q_norm:
        return 0
    if name_norm.startswith(q_norm):
        return 1
    if _contains_all(q_tokens, name_norm):
        return 2
    if _contains_all(q_tokens, item.get("address_search")):
        return 3
    return 4


def _category_tier(item: dict[str, Any], tier: int) -> tuple[int, int]:
    """(bậc loại địa điểm, có phải tên bộ phận bên trong)."""
    name_norm = item.get("name_search") or normalize_search_text(item.get("name"))
    is_sub_prefix = any(name_norm.startswith(p) for p in _SUB_ENTITY_PREFIXES)
    has_gan = " gan " in f" {name_norm} "
    cat = (item.get("category") or "").lower()

    if item.get("kind") == "STOP" and tier <= 1:
        cat_tier = 0
    elif cat in PRIMARY_CATEGORIES and not is_sub_prefix and not has_gan:
        cat_tier = 1
    elif cat in SUB_ENTITY_CATEGORIES or is_sub_prefix or has_gan:
        cat_tier = 3
    else:
        cat_tier = 2
    return cat_tier, 1 if is_sub_prefix else 0


def place_rank_key(
    q_norm: str,
    item: dict[str, Any],
) -> tuple[Any, ...]:
    """
    Thứ tự theo docs/04-functions/journey-planning.md:
    1. mức khớp (match_tier); nhóm gần đúng xét độ giống trước, nhóm địa chỉ ưu tiên địa chỉ mở đầu bằng từ khóa
    2. loại địa điểm (nơi chính trước bộ phận bên trong / khoa / phòng / cổng)
    3. khoảng cách (chỉ khi có near)
    4. độ tin cậy, rồi tên ngắn gọn hơn
    """
    tier = match_tier(q_norm, item)
    name_norm = item.get("name_search") or normalize_search_text(item.get("name"))
    if tier == 4:
        primary = -round(float(item.get("similarity") or 0.0), 3)
    elif tier == 3:
        primary = 0 if (item.get("address_search") or "").startswith(q_norm) else 1
    else:
        primary = 0
    cat_tier, is_sub = _category_tier(item, tier)
    default_conf = 0.98 if item.get("kind") == "STOP" else 0.5
    conf = float(item.get("confidence") if item.get("confidence") is not None else default_conf)
    dist = float(item["distance_m"]) if item.get("distance_m") is not None else 0.0
    return (tier, primary, cat_tier, is_sub, dist, -round(conf, 3), len(name_norm))


# Nơi nổi tiếng: nhiều địa điểm có tên nhắc đủ từ khóa tụm quanh nó
HUB_RADIUS_M = 300.0
HUB_MIN_COUNT = 4
HUB_MIN_SHARE = 0.2
HUB_SAME_PLACE_M = 500.0
_HUB_CELL = 0.003  # độ, lớn hơn HUB_RADIUS_M


def hub_representative(
    q_norm: str,
    candidates: list[dict[str, Any]],
    mentions: list[tuple[float, float]],
    current: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], int] | None:
    """Mục đại diện của cụm đông nhất, nếu cụm đó chiếm phần đáng kể trong các nơi có tên chứa đủ từ khóa.

    `current` là mục đang đứng đầu; nó đã ở đúng nơi nổi tiếng thì giữ nguyên (trả None).
    """
    threshold = max(HUB_MIN_COUNT, HUB_MIN_SHARE * len(mentions))
    if len(mentions) < HUB_MIN_COUNT:
        return None
    grid: dict[tuple[int, int], list[tuple[float, float]]] = {}
    for lat, lng in mentions:
        grid.setdefault((int(lat / _HUB_CELL), int(lng / _HUB_CELL)), []).append((lat, lng))

    def count_around(lat: float, lng: float) -> int:
        ci, cj = int(lat / _HUB_CELL), int(lng / _HUB_CELL)
        return sum(
            1
            for di in (-1, 0, 1)
            for dj in (-1, 0, 1)
            for p in grid.get((ci + di, cj + dj), ())
            if haversine_m(lat, lng, p[0], p[1]) <= HUB_RADIUS_M
        )

    counted = [(count_around(it["lat"], it["lng"]), it) for it in candidates if match_tier(q_norm, it) <= 2]
    best = max((n for n, _ in counted), default=0)
    if best < threshold:
        return None

    def rep_key(it: dict[str, Any]) -> tuple[Any, ...]:
        key = place_rank_key(q_norm, it)
        return (0 if key[0] <= 1 else 1, key[2], key[0], *key[3:])

    # Trong các mục thuộc cụm đông nhất, lấy nơi chính
    in_hub = [it for n, it in counted if n >= max(threshold, best - 1)]
    rep = min(in_hub, key=rep_key)
    if current is not None and (
        haversine_m(current["lat"], current["lng"], rep["lat"], rep["lng"]) <= HUB_SAME_PLACE_M
        or count_around(current["lat"], current["lng"]) >= threshold
    ):
        return None
    return rep, best


class LatLng(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)


class PlaceSearchRequest(BaseModel):
    q: str = Field(min_length=2, max_length=80)
    near: LatLng | None = None
    limit: int = Field(default=10, ge=1, le=10)


class JourneySearchRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    origin: LatLng = Field(alias="from")
    dest: LatLng = Field(alias="to")


@dataclass(frozen=True)
class GraphStop:
    stop_id: str
    route_id: str
    route_ref: str
    route_name: str
    direction: str
    seq: int
    name: str
    lat: float
    lng: float


@dataclass(frozen=True)
class JourneyPolicy:
    walk_max_m: float = 700.0
    transfer_walk_m: float = 300.0
    walk_kmh: float = 4.5
    bus_kmh: float = 18.0
    wait_min: float = 10.0
    transfer_penalty_min: float = 10.0


def polyline_length_m(points: list[list[float]]) -> float:
    total = 0.0
    for i in range(1, len(points)):
        total += haversine_m(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])
    return total


# Trạm cách đường tuyến quá mức này thì coi như đường tuyến sai, nối thẳng các trạm
SHAPE_MAX_OFFSET_M = 500.0


@dataclass(frozen=True)
class RouteLine:
    """Một (tuyến, chiều): trạm theo seq, quãng lũy kế tại từng trạm và vị trí trạm trên đường tuyến."""

    stops: list[GraphStop]
    dist_m: list[float]
    path: list[list[float]] | None = None
    anchors: list[tuple[int, float, float]] | None = None  # (chỉ số đoạn, lat, lng)

    def slice(self, i: int, j: int) -> list[list[float]]:
        if self.path is None or self.anchors is None:
            return [[s.lat, s.lng] for s in self.stops[i : j + 1]]
        seg_on, lat_on, lng_on = self.anchors[i]
        seg_off, lat_off, lng_off = self.anchors[j]
        pts = [[lat_on, lng_on], *self.path[seg_on + 1 : seg_off + 1], [lat_off, lng_off]]
        out = [pts[0]]
        for p in pts[1:]:
            if p != out[-1]:
                out.append(p)
        return out if len(out) >= 2 else pts[:2]


def project_stops(stops: list[GraphStop], path: list[list[float]]) -> list[tuple[int, float, float, float, float]]:
    """Chiếu trạm lên đường tuyến, vị trí không lùi theo seq: (đoạn, quãng từ đầu, lat, lng, độ lệch).

    Quy hoạch động chọn cho cả dãy trạm, nên đường đi qua cùng một phố hai lần vẫn không nhảy đoạn.
    """
    kx = 111_195.0 * math.cos(math.radians(path[0][0]))
    ky = 111_195.0
    pts = [(p[1] * kx, p[0] * ky) for p in path]
    cum = [0.0]
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        cum.append(cum[-1] + math.hypot(bx - ax, by - ay))

    n_seg = len(pts) - 1
    cost = [0.0] * n_seg
    back: list[list[int]] = []
    hits: list[list[tuple[float, float]]] = []  # (t, độ lệch) theo từng trạm, từng đoạn
    for stop in stops:
        px, py = stop.lng * kx, stop.lat * ky
        row: list[tuple[float, float]] = []
        new_cost: list[float] = []
        parent: list[int] = []
        best, best_k = math.inf, 0
        for k in range(n_seg):
            ax, ay = pts[k]
            dx, dy = pts[k + 1][0] - ax, pts[k + 1][1] - ay
            length2 = dx * dx + dy * dy
            t = 0.0 if length2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length2))
            d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            row.append((t, d))
            if cost[k] < best:
                best, best_k = cost[k], k
            new_cost.append(best + d * d)
            parent.append(best_k)
        cost = new_cost
        hits.append(row)
        back.append(parent)

    k = min(range(n_seg), key=cost.__getitem__)
    chosen = [0] * len(stops)
    for i in range(len(stops) - 1, -1, -1):
        chosen[i] = k
        k = back[i][k]

    out: list[tuple[int, float, float, float, float]] = []
    prev_along = 0.0
    for i, k in enumerate(chosen):
        t, d = hits[i][k]
        along = max(prev_along, cum[k] + t * (cum[k + 1] - cum[k]))
        seg_len = cum[k + 1] - cum[k]
        t = 0.0 if seg_len == 0 else max(0.0, min(1.0, (along - cum[k]) / seg_len))
        a, b = path[k], path[k + 1]
        out.append((k, along, round(a[0] + t * (b[0] - a[0]), 6), round(a[1] + t * (b[1] - a[1]), 6), d))
        prev_along = along
    return out


def build_route_line(stops: list[GraphStop], shape: list[list[float]] | None) -> RouteLine:
    """Thiếu shape (hoặc shape không khớp trạm) thì nối các trạm × 1.3."""
    if shape and len(shape) >= 2:
        proj = project_stops(stops, shape)
        if max(p[4] for p in proj) <= SHAPE_MAX_OFFSET_M:
            return RouteLine(stops, [p[1] for p in proj], shape, [(p[0], p[2], p[3]) for p in proj])
    dist = [0.0]
    for a, b in zip(stops, stops[1:]):
        dist.append(dist[-1] + haversine_m(a.lat, a.lng, b.lat, b.lng) * ROAD_FACTOR)
    return RouteLine(stops, dist)


def transfer_pairs(a: RouteLine, b: RouteLine, max_walk_m: float) -> list[tuple[int, int, float]]:
    """Các cặp (trạm xuống của a, trạm lên của b) đủ gần để chuyển."""
    out: list[tuple[int, int, float]] = []
    for i, s1 in enumerate(a.stops):
        for j, s2 in enumerate(b.stops):
            if abs(s1.lat - s2.lat) * 111_000.0 > max_walk_m and s1.stop_id != s2.stop_id:
                continue
            d = 0.0 if s1.stop_id == s2.stop_id else haversine_m(s1.lat, s1.lng, s2.lat, s2.lng)
            if d <= max_walk_m:
                out.append((i, j, d))
    return out


def _walk_leg(p1: tuple[float, float], p2: tuple[float, float], walk_kmh: float) -> dict[str, Any]:
    dist = round(haversine_m(p1[0], p1[1], p2[0], p2[1]) * ROAD_FACTOR)
    dur = round(dist / (walk_kmh * 1000.0 / 60.0), 1)
    return {
        "mode": "WALK",
        "distance_m": int(dist),
        "duration_min": max(1, int(round(dur))) if dist > 0 else 0,
        "path": [[round(p1[0], 6), round(p1[1], 6)], [round(p2[0], 6), round(p2[1], 6)]],
    }


def _bus_leg(line: RouteLine, i: int, j: int, policy: JourneyPolicy) -> dict[str, Any]:
    s_from, s_to = line.stops[i], line.stops[j]
    ride_min = max(1, int(round((line.dist_m[j] - line.dist_m[i]) / (policy.bus_kmh * 1000.0 / 60.0))))
    wait_min = int(round(policy.wait_min))
    return {
        "mode": "BUS",
        "route": {"id": s_from.route_id, "ref": s_from.route_ref, "name": s_from.route_name},
        "direction": s_from.direction,
        "from_stop": {"seq": s_from.seq, "name": s_from.name, "lat": s_from.lat, "lng": s_from.lng},
        "to_stop": {"seq": s_to.seq, "name": s_to.name, "lat": s_to.lat, "lng": s_to.lng},
        "stops_count": s_to.seq - s_from.seq,
        "wait_min": wait_min,
        "duration_min": ride_min,
        "fare": {"on_board": 0, "expected": 0, "free_transfer": False},
        "path": line.slice(i, j),
    }


def _option(legs: list[dict[str, Any]], policy: JourneyPolicy) -> dict[str, Any]:
    transfers = max(0, sum(1 for leg in legs if leg["mode"] == "BUS") - 1)
    duration = sum(leg["duration_min"] + leg.get("wait_min", 0) for leg in legs)
    return {
        "labels": [],
        "duration_min": int(duration),
        "walk_m": int(sum(leg["distance_m"] for leg in legs if leg["mode"] == "WALK")),
        "transfers": transfers,
        "score": duration + transfers * policy.transfer_penalty_min,
        "fare": {"min_balance": 0, "expected": 0},
        "legs": [leg for leg in legs if leg["mode"] == "BUS" or leg["distance_m"] > 0],
    }


def _nearest_info(point: tuple[float, float], stops: list[GraphStop]) -> dict[str, Any] | None:
    if not stops:
        return None
    dist, stop = min(
        ((haversine_m(point[0], point[1], s.lat, s.lng), s) for s in stops), key=lambda x: x[0]
    )
    return {"name": stop.name, "lat": stop.lat, "lng": stop.lng, "distance_m": int(round(dist))}


def plan_journey_options(
    *,
    origin: tuple[float, float],
    dest: tuple[float, float],
    lines: dict[tuple[str, str], RouteLine],
    policy: JourneyPolicy,
    pair_cache: dict[Any, list[tuple[int, int, float]]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """Dựng mọi phương án đi thẳng và 1 chuyển (chưa lọc, chưa gắn giá), kèm trạm gần nhất.

    Mỗi (tuyến, chiều) hoặc cặp tuyến lấy cách lên/xuống có tổng thời gian nhỏ nhất, luôn đúng chiều seq.
    """
    all_stops = [s for line in lines.values() for s in line.stops]
    walk_speed = policy.walk_kmh * 1000.0 / 60.0
    bus_speed = policy.bus_kmh * 1000.0 / 60.0
    pair_cache = {} if pair_cache is None else pair_cache

    def near(point: tuple[float, float]) -> dict[tuple[str, str], dict[int, float]]:
        """{(tuyến, chiều): {chỉ số trạm: số phút đi bộ}} cho các trạm trong bán kính."""
        found: dict[tuple[str, str], dict[int, float]] = {}
        # Loại nhanh trạm nằm ngoài ô vuông bao bán kính (dư 1%) trước khi tính khoảng cách thật
        d_lat = policy.walk_max_m * 1.01 / 111_000.0
        d_lng = d_lat / math.cos(math.radians(abs(point[0]) + d_lat))
        for key, line in lines.items():
            for i, s in enumerate(line.stops):
                if abs(s.lat - point[0]) > d_lat or abs(s.lng - point[1]) > d_lng:
                    continue
                d = haversine_m(point[0], point[1], s.lat, s.lng)
                if d <= policy.walk_max_m:
                    found.setdefault(key, {})[i] = d * ROAD_FACTOR / walk_speed
        return found

    board = near(origin)
    alight = near(dest)
    candidates: list[dict[str, Any]] = []

    # best_on[key][i]: (chi phí, trạm lên) tốt nhất để đang trên xe tới trạm i
    best_on: dict[tuple[str, str], list[tuple[float, int] | None]] = {}
    for key, ons in board.items():
        line = lines[key]
        best: tuple[float, int] | None = None
        row: list[tuple[float, int] | None] = []
        for i in range(len(line.stops)):
            row.append(None if best is None else (best[0] + line.dist_m[i] / bus_speed, best[1]))
            if i in ons:
                cost = ons[i] - line.dist_m[i] / bus_speed
                if best is None or cost < best[0]:
                    best = (cost, i)
        best_on[key] = row

    # best_off[key][j]: (chi phí, trạm xuống) tốt nhất khi lên ở trạm j
    best_off: dict[tuple[str, str], list[tuple[float, int] | None]] = {}
    for key, offs in alight.items():
        line = lines[key]
        best = None
        row = [None] * len(line.stops)
        for j in range(len(line.stops) - 1, -1, -1):
            if best is not None:
                row[j] = (best[0] - line.dist_m[j] / bus_speed, best[1])
            if j in offs:
                cost = offs[j] + line.dist_m[j] / bus_speed
                if best is None or cost < best[0]:
                    best = (cost, j)
        best_off[key] = row

    # 1. Đi thẳng
    for key, row in best_on.items():
        if key not in alight:
            continue
        line = lines[key]
        pairs = [(row[j][0] + walk, row[j][1], j) for j, walk in alight[key].items() if row[j] is not None]
        if not pairs:
            continue
        _cost, i, j = min(pairs)
        s_on, s_off = line.stops[i], line.stops[j]
        candidates.append(
            _option(
                [
                    _walk_leg(origin, (s_on.lat, s_on.lng), policy.walk_kmh),
                    _bus_leg(line, i, j, policy),
                    _walk_leg((s_off.lat, s_off.lng), dest, policy.walk_kmh),
                ],
                policy,
            )
        )

    # 2. Chuyển 1 lần (không chuyển sang chính tuyến đó, kể cả chiều ngược)
    for k1, row1 in best_on.items():
        for k2, row2 in best_off.items():
            if k1[0] == k2[0]:
                continue
            cache_key = (k1, k2, policy.transfer_walk_m)
            pairs2 = pair_cache.get(cache_key)
            if pairs2 is None:
                pairs2 = pair_cache[cache_key] = transfer_pairs(lines[k1], lines[k2], policy.transfer_walk_m)
            best_tr: tuple[float, int, int, int, int] | None = None
            for off1, on2, d in pairs2:
                first, second = row1[off1], row2[on2]
                if first is None or second is None:
                    continue
                cost = first[0] + d * ROAD_FACTOR / walk_speed + second[0]
                if best_tr is None or cost < best_tr[0]:
                    best_tr = (cost, first[1], off1, on2, second[1])
            if best_tr is None:
                continue
            _cost, on1, off1, on2, off2 = best_tr
            l1, l2 = lines[k1], lines[k2]
            s_on1, s_off1, s_on2, s_off2 = l1.stops[on1], l1.stops[off1], l2.stops[on2], l2.stops[off2]
            candidates.append(
                _option(
                    [
                        _walk_leg(origin, (s_on1.lat, s_on1.lng), policy.walk_kmh),
                        _bus_leg(l1, on1, off1, policy),
                        _walk_leg((s_off1.lat, s_off1.lng), (s_on2.lat, s_on2.lng), policy.walk_kmh),
                        _bus_leg(l2, on2, off2, policy),
                        _walk_leg((s_off2.lat, s_off2.lng), dest, policy.walk_kmh),
                    ],
                    policy,
                )
            )

    # 3. Chỉ đi bộ: hai điểm gần hơn đường tới trạm gần nhất, hoặc một đầu không có trạm.
    # Không gợi ý đi bộ xa hơn mức chịu đi tới trạm.
    straight_od = haversine_m(origin[0], origin[1], dest[0], dest[1])
    nearest_origin = _nearest_info(origin, all_stops)
    if 0 < straight_od <= policy.walk_max_m and (
        not board or not alight or nearest_origin is None or straight_od < nearest_origin["distance_m"]
    ):
        candidates.append(_option([_walk_leg(origin, dest, policy.walk_kmh)], policy))

    # Báo trạm gần đầu đang thiếu trạm
    nearest = _nearest_info(dest, all_stops) if board and not alight else nearest_origin
    return candidates, (nearest if not candidates else None)


def select_options(candidates: list[dict[str, Any]], limit: int = 5) -> list[dict[str, Any]]:
    """Bỏ phương án bị trội (không hơn ở mục nào, kém ở ít nhất một mục) rồi xếp hạng. Cần gắn giá trước."""

    def metrics(o: dict[str, Any]) -> tuple[int, int, int, int]:
        return (o["duration_min"], o["walk_m"], o["fare"]["expected"], o["transfers"])

    values = [metrics(o) for o in candidates]
    kept = [
        o
        for o, v in zip(candidates, values)
        if not any(w != v and all(a <= b for a, b in zip(w, v)) for w in values)
    ]
    kept.sort(key=lambda o: (o["score"], o["transfers"], o["walk_m"]))
    top = kept[:limit]
    for o in top:
        o.pop("score", None)
    return top
