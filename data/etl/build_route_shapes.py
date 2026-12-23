"""Dựng 10 đường tuyến (5 tuyến × 2 chiều) từ data/raw/hcm_bus_raw.json theo osm_relation_id trong seed_routes.json."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
RAW_PATH = ROOT / "data/raw/hcm_bus_raw.json"
SEED_ROUTES_PATH = ROOT / "data/processed/seed_routes.json"
OUT_PATH = ROOT / "data/processed/route_shapes.json"


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def stitch_ways(ways: list[list[list[float]]], first_stop: tuple[float, float]) -> list[list[float]]:
    """Ghép các đoạn way theo thứ tự liên tiếp; đảo chiều nếu điểm đầu xa trạm đầu hơn điểm cuối."""
    if not ways:
        return []
    chain: list[list[float]] = [list(pt) for pt in ways[0]]
    remaining = [[list(pt) for pt in w] for w in ways[1:] if len(w) >= 2]

    while remaining:
        end = chain[-1]
        best_idx = 0
        best_rev = False
        best_dist = float("inf")
        for idx, w in enumerate(remaining):
            d_start = haversine_m(end[0], end[1], w[0][0], w[0][1])
            d_end = haversine_m(end[0], end[1], w[-1][0], w[-1][1])
            if d_start < best_dist:
                best_dist = d_start
                best_idx = idx
                best_rev = False
            if d_end < best_dist:
                best_dist = d_end
                best_idx = idx
                best_rev = True
        nxt = remaining.pop(best_idx)
        if best_rev:
            nxt.reverse()
        if haversine_m(chain[-1][0], chain[-1][1], nxt[0][0], nxt[0][1]) < 5.0:
            chain.extend(nxt[1:])
        else:
            chain.extend(nxt)

    d_first = haversine_m(chain[0][0], chain[0][1], first_stop[0], first_stop[1])
    d_last = haversine_m(chain[-1][0], chain[-1][1], first_stop[0], first_stop[1])
    if d_last < d_first:
        chain.reverse()
    return [[round(p[0], 6), round(p[1], 6)] for p in chain]


def main() -> None:
    raw = json.loads(RAW_PATH.read_text(encoding="utf-8"))
    seed = json.loads(SEED_ROUTES_PATH.read_text(encoding="utf-8"))
    elements = raw["elements"]
    ways_by_id: dict[int, list[list[float]]] = {}
    rels_by_id: dict[int, dict[str, Any]] = {}
    for el in elements:
        if el["type"] == "way" and el.get("geometry"):
            ways_by_id[el["id"]] = [[float(p["lat"]), float(p["lon"])] for p in el["geometry"]]
        elif el["type"] == "relation":
            rels_by_id[el["id"]] = el

    out_shapes = []
    for entry in seed["routes"]:
        rel_id = int(entry["osm_relation_id"])
        stops = entry["stops"]
        rel = rels_by_id.get(rel_id)
        if rel is None:
            raise SystemExit(f"Thiếu OSM relation {rel_id} cho tuyến {entry['ref']} {entry['direction']}")

        way_geoms: list[list[list[float]]] = []
        for m in rel.get("members", []):
            if m.get("type") != "way":
                continue
            role = (m.get("role") or "").strip().lower()
            if "platform" in role or "stop" in role:
                continue
            geom = m.get("geometry")
            if geom and len(geom) >= 2:
                way_geoms.append([[float(p["lat"]), float(p["lon"])] for p in geom])
            elif m.get("ref") in ways_by_id:
                way_geoms.append(ways_by_id[m["ref"]])

        first_stop = (float(stops[0]["lat"]), float(stops[0]["lng"]))
        path = stitch_ways(way_geoms, first_stop)
        if not path:
            raise SystemExit(f"Không ghép được đường tuyến cho {entry['ref']} {entry['direction']}")

        # Kiểm tra độ phủ: khoảng cách từ mỗi trạm tới điểm gần nhất trên đường tuyến
        max_dist = 0.0
        for st in stops:
            slat, slng = float(st["lat"]), float(st["lng"])
            d = min(haversine_m(slat, slng, p[0], p[1]) for p in path)
            if d > max_dist:
                max_dist = d
        print(
            f"route {entry['ref']:>3} {entry['direction']:<4} rel={rel_id} "
            f"pts={len(path):>4} stops={len(stops):>2} max_stop_dist={max_dist:.0f}m"
        )
        out_shapes.append(
            {
                "network": entry["network"],
                "ref": entry["ref"],
                "direction": entry["direction"],
                "osm_relation_id": rel_id,
                "path": path,
            }
        )

    OUT_PATH.write_text(
        json.dumps({"attribution": "© OpenStreetMap contributors", "shapes": out_shapes}, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"Đã ghi {len(out_shapes)} đường tuyến vào {OUT_PATH}")


if __name__ == "__main__":
    main()
