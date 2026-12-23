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


def place_rank_key(
    q_norm: str,
    item: dict[str, Any],
) -> tuple[Any, ...]:
    """
    Thứ tự theo docs/04-functions/journey-planning.md:
    1. khớp cả tên -> bắt đầu bằng từ khóa -> chứa đủ từ -> gần đúng
    2. loại địa điểm (nơi chính trước bộ phận bên trong / khoa / phòng / cổng)
    3. độ tin cậy cao hơn
    4. tên ngắn gọn hơn (nơi chính trước tên phụ dài)
    5. khoảng cách gần hơn (nếu có near)
    """
    name_norm = item.get("name_search") or normalize_search_text(item.get("name"))
    q_tokens = set(q_norm.split())
    name_tokens = set(name_norm.split())

    if name_norm == q_norm:
        match_tier = 0
    elif name_norm.startswith(q_norm + " ") or name_norm.startswith(q_norm):
        match_tier = 1
    elif q_tokens and q_tokens.issubset(name_tokens):
        match_tier = 2
    else:
        match_tier = 3

    is_sub_prefix = any(name_norm.startswith(p) for p in _SUB_ENTITY_PREFIXES)
    has_gan = " gan " in f" {name_norm} "
    cat = (item.get("category") or "").lower()
    kind = item.get("kind")

    if kind == "STOP" and match_tier <= 1:
        cat_tier = 0
    elif cat in PRIMARY_CATEGORIES and not is_sub_prefix and not has_gan:
        cat_tier = 1
    elif cat in SUB_ENTITY_CATEGORIES or is_sub_prefix or has_gan:
        cat_tier = 3
    else:
        cat_tier = 2

    conf = float(item.get("confidence") if item.get("confidence") is not None else (0.98 if kind == "STOP" else 0.5))
    dist = float(item["distance_m"]) if item.get("distance_m") is not None else 1e9
    return (match_tier, cat_tier, 1 if is_sub_prefix else 0, -round(conf, 3), len(name_norm), dist)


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


def slice_shape_between(
    shape_path: list[list[float]] | None,
    stops_slice: list[GraphStop],
) -> tuple[list[list[float]], float]:
    """Cắt đoạn đường tuyến giữa trạm lên và trạm xuống; thiếu shape thì nối các trạm × 1.3."""
    if not shape_path or len(shape_path) < 2:
        pts = [[s.lat, s.lng] for s in stops_slice]
        return pts, polyline_length_m(pts) * ROAD_FACTOR

    first, last = stops_slice[0], stops_slice[-1]
    start_idx = min(range(len(shape_path)), key=lambda i: haversine_m(first.lat, first.lng, shape_path[i][0], shape_path[i][1]))
    # Chỉ tìm trạm xuống từ start_idx trở đi để luôn đúng chiều chạy
    end_idx = min(
        range(start_idx, len(shape_path)),
        key=lambda i: haversine_m(last.lat, last.lng, shape_path[i][0], shape_path[i][1]),
    )
    seg = shape_path[start_idx : end_idx + 1]
    if len(seg) < 2:
        pts = [[s.lat, s.lng] for s in stops_slice]
        return pts, polyline_length_m(pts) * ROAD_FACTOR
    return seg, polyline_length_m(seg)


def _walk_leg(p1: tuple[float, float], p2: tuple[float, float], walk_kmh: float) -> dict[str, Any]:
    dist = round(haversine_m(p1[0], p1[1], p2[0], p2[1]) * ROAD_FACTOR)
    dur = round(dist / (walk_kmh * 1000.0 / 60.0), 1)
    return {
        "mode": "WALK",
        "distance_m": int(dist),
        "duration_min": max(1, int(round(dur))) if dist > 0 else 0,
        "path": [[round(p1[0], 6), round(p1[1], 6)], [round(p2[0], 6), round(p2[1], 6)]],
    }


def _bus_leg(
    stops_slice: list[GraphStop],
    shape_path: list[list[float]] | None,
    policy: JourneyPolicy,
) -> dict[str, Any]:
    s_from, s_to = stops_slice[0], stops_slice[-1]
    seg_path, dist_m = slice_shape_between(shape_path, stops_slice)
    ride_min = max(1, int(round(dist_m / (policy.bus_kmh * 1000.0 / 60.0))))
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
        "path": seg_path,
    }


def plan_journey_options(
    *,
    origin: tuple[float, float],
    dest: tuple[float, float],
    route_stops: dict[tuple[str, str], list[GraphStop]],
    shapes: dict[tuple[str, str], list[list[float]]],
    policy: JourneyPolicy,
) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """Dựng phương án đi thẳng (0 chuyển) và 1 chuyển tuyến. Không đi ngược seq, không chuyển sang chiều ngược cùng tuyến."""
    all_stops: list[GraphStop] = [s for sl in route_stops.values() for s in sl]
    if not all_stops:
        return [], None

    origin_near: list[tuple[float, GraphStop]] = []
    dest_near: list[tuple[float, GraphStop]] = []
    nearest_stop: GraphStop | None = None
    nearest_dist = float("inf")

    for s in all_stops:
        d_orig = haversine_m(origin[0], origin[1], s.lat, s.lng)
        if d_orig < nearest_dist:
            nearest_dist = d_orig
            nearest_stop = s
        if d_orig <= policy.walk_max_m:
            origin_near.append((d_orig, s))
        d_dest = haversine_m(dest[0], dest[1], s.lat, s.lng)
        if d_dest <= policy.walk_max_m:
            dest_near.append((d_dest, s))

    nearest_info = (
        {
            "name": nearest_stop.name,
            "lat": nearest_stop.lat,
            "lng": nearest_stop.lng,
            "distance_m": int(round(nearest_dist)),
        }
        if nearest_stop
        else None
    )

    if not origin_near or not dest_near:
        return [], nearest_info

    # Với mỗi (tuyến, chiều): giữ trạm gần điểm đi nhất và trạm gần điểm đến nhất
    best_board: dict[tuple[str, str], tuple[float, GraphStop]] = {}
    for d, s in origin_near:
        key = (s.route_id, s.direction)
        if key not in best_board or d < best_board[key][0]:
            best_board[key] = (d, s)

    best_alight: dict[tuple[str, str], tuple[float, GraphStop]] = {}
    for d, s in dest_near:
        key = (s.route_id, s.direction)
        if key not in best_alight or d < best_alight[key][0]:
            best_alight[key] = (d, s)

    stop_index: dict[tuple[str, str], dict[int, int]] = {
        k: {s.seq: idx for idx, s in enumerate(v)} for k, v in route_stops.items()
    }

    candidates: list[dict[str, Any]] = []
    seen_keys: set[tuple[Any, ...]] = set()

    # 1. Phương án đi thẳng (0 chuyển)
    for key, (d_o, s_on) in best_board.items():
        if key not in best_alight:
            continue
        d_d, s_off = best_alight[key]
        if s_off.seq <= s_on.seq:
            continue
        sig = (key[0], key[1], s_on.seq, s_off.seq)
        if sig in seen_keys:
            continue
        seen_keys.add(sig)
        sl = route_stops[key]
        idx_on, idx_off = stop_index[key][s_on.seq], stop_index[key][s_off.seq]
        w1 = _walk_leg(origin, (s_on.lat, s_on.lng), policy.walk_kmh)
        b1 = _bus_leg(sl[idx_on : idx_off + 1], shapes.get(key), policy)
        w2 = _walk_leg((s_off.lat, s_off.lng), dest, policy.walk_kmh)
        legs = [leg for leg in (w1, b1, w2) if leg["mode"] == "BUS" or leg["distance_m"] > 0]
        walk_m = w1["distance_m"] + w2["distance_m"]
        dur_min = w1["duration_min"] + b1["wait_min"] + b1["duration_min"] + w2["duration_min"]
        candidates.append(
            {
                "labels": [],
                "duration_min": int(dur_min),
                "walk_m": int(walk_m),
                "transfers": 0,
                "score": dur_min,
                "fare": {"min_balance": 0, "expected": 0},
                "legs": legs,
            }
        )

    # 2. Phương án chuyển 1 lần
    for k1, (_d_o, s_on1) in best_board.items():
        sl1 = route_stops[k1]
        idx_on1 = stop_index[k1][s_on1.seq]
        for k2, (_d_d, s_off2) in best_alight.items():
            # Không chuyển sang chính tuyến đó (kể cả chiều ngược)
            if k2[0] == k1[0]:
                continue
            sl2 = route_stops[k2]
            idx_off2 = stop_index[k2][s_off2.seq]
            best_pair: tuple[float, GraphStop, GraphStop] | None = None
            for s1 in sl1[idx_on1 + 1 :]:
                for s2 in sl2[:idx_off2]:
                    if s2.seq >= s_off2.seq:
                        continue
                    d_tr = (
                        0.0
                        if s1.stop_id == s2.stop_id
                        else haversine_m(s1.lat, s1.lng, s2.lat, s2.lng)
                    )
                    if d_tr <= policy.transfer_walk_m:
                        if best_pair is None or d_tr < best_pair[0]:
                            best_pair = (d_tr, s1, s2)
            if best_pair is None:
                continue
            _d_tr, s_off1, s_on2 = best_pair
            if s_off1.seq <= s_on1.seq or s_off2.seq <= s_on2.seq:
                continue
            sig = (k1[0], k1[1], s_on1.seq, s_off1.seq, k2[0], k2[1], s_on2.seq, s_off2.seq)
            if sig in seen_keys:
                continue
            seen_keys.add(sig)
            idx_off1 = stop_index[k1][s_off1.seq]
            idx_on2 = stop_index[k2][s_on2.seq]
            w1 = _walk_leg(origin, (s_on1.lat, s_on1.lng), policy.walk_kmh)
            b1 = _bus_leg(sl1[idx_on1 : idx_off1 + 1], shapes.get(k1), policy)
            wt = _walk_leg((s_off1.lat, s_off1.lng), (s_on2.lat, s_on2.lng), policy.walk_kmh)
            b2 = _bus_leg(sl2[idx_on2 : idx_off2 + 1], shapes.get(k2), policy)
            w2 = _walk_leg((s_off2.lat, s_off2.lng), dest, policy.walk_kmh)
            legs = [leg for leg in (w1, b1, wt, b2, w2) if leg["mode"] == "BUS" or leg["distance_m"] > 0]
            walk_m = w1["distance_m"] + wt["distance_m"] + w2["distance_m"]
            dur_min = (
                w1["duration_min"]
                + b1["wait_min"]
                + b1["duration_min"]
                + wt["duration_min"]
                + b2["wait_min"]
                + b2["duration_min"]
                + w2["duration_min"]
            )
            candidates.append(
                {
                    "labels": [],
                    "duration_min": int(dur_min),
                    "walk_m": int(walk_m),
                    "transfers": 1,
                    "score": dur_min + policy.transfer_penalty_min,
                    "fare": {"min_balance": 0, "expected": 0},
                    "legs": legs,
                }
            )

    # 3. Nếu 2 điểm gần hơn quãng đi bộ tối thiểu tới trạm: thêm phương án chỉ đi bộ
    straight_od = haversine_m(origin[0], origin[1], dest[0], dest[1])
    min_walk_to_stop = min(d for d, _ in origin_near)
    if straight_od < min_walk_to_stop and straight_od > 0:
        wo = _walk_leg(origin, dest, policy.walk_kmh)
        candidates.append(
            {
                "labels": [],
                "duration_min": wo["duration_min"],
                "walk_m": wo["distance_m"],
                "transfers": 0,
                "score": wo["duration_min"],
                "fare": {"min_balance": 0, "expected": 0},
                "legs": [wo],
            }
        )

    candidates.sort(key=lambda o: (o["score"], o["transfers"], o["walk_m"]))
    top = candidates[:5]
    for opt in top:
        opt.pop("score", None)
    return top, (nearest_info if not top else None)
