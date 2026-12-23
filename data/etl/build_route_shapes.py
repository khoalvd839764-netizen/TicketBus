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


# Khoảng nhảy lớn hơn mức này giữa hai way liền nhau: quan hệ OSM bị xoay vòng thành viên
MAX_GAP_M = 1500.0
MAX_LENGTH_DIFF = 0.05
MAX_STRAY_M = 100.0
# Trạm lệch khỏi đường quá mức này, hoặc bị đẩy xa thêm do phải chiếu không lùi, là sai
MAX_STOP_OFFSET_M = 300.0
MAX_BACKTRACK_M = 150.0


def join_ways(ways: list[list[list[float]]]) -> list[list[list[float]]]:
    """Nối way đúng thứ tự thành viên (chỉ đảo chiều từng way cho liền), tách khúc tại bước nhảy lớn."""

    def dist(a: list[float], b: list[float]) -> float:
        return haversine_m(a[0], a[1], b[0], b[1])

    def gap_to(point: list[float], way: list[list[float]]) -> float:
        return min(dist(point, way[0]), dist(point, way[-1]))

    chunks: list[list[list[float]]] = []
    chain: list[list[float]] = []
    for i, way in enumerate(ways):
        way = [list(pt) for pt in way]
        if chain and gap_to(chain[-1], way) <= MAX_GAP_M:
            if dist(chain[-1], way[-1]) < dist(chain[-1], way[0]):
                way.reverse()
            chain.extend(way[1:] if dist(chain[-1], way[0]) < 5.0 else way)
            continue
        if chain:
            chunks.append(chain)
        # Way đầu khúc: quay đầu nào nối với way kế tiếp ra phía sau
        if i + 1 < len(ways) and gap_to(way[0], ways[i + 1]) < gap_to(way[-1], ways[i + 1]):
            way.reverse()
        chain = way
    if chain:
        chunks.append(chain)
    return chunks


def order_chunks(chunks: list[list[list[float]]], stops: list[tuple[float, float]]) -> list[list[float]]:
    """Quay đường theo chiều chạy rồi sắp các khúc theo thứ tự trạm."""
    owned: list[list[int]] = [[] for _ in chunks]  # chỉ số điểm trên khúc, theo thứ tự trạm
    first_stop: list[list[int]] = [[] for _ in chunks]
    for i, (lat, lng) in enumerate(stops):
        _d, c, k = min(
            (haversine_m(lat, lng, p[0], p[1]), c, k) for c, chunk in enumerate(chunks) for k, p in enumerate(chunk)
        )
        owned[c].append(k)
        first_stop[c].append(i)
    # Các khúc cùng chiều với nhau, nên xét khúc nhiều trạm nhất: trạm đi lùi là quan hệ ghi ngược chiều
    main_chunk = owned[max(range(len(chunks)), key=lambda c: len(owned[c]))]
    if sum((b > a) - (b < a) for a, b in zip(main_chunk, main_chunk[1:])) < 0:
        chunks = [chunk[::-1] for chunk in chunks]
    # Way lạc vài chục mét không chứa trạm nào: bỏ, không nối vào cuối đường
    keep = [
        c for c, chunk in enumerate(chunks)
        if first_stop[c] or sum(haversine_m(*a, *b) for a, b in zip(chunk, chunk[1:])) > MAX_STRAY_M
    ]
    order = sorted(
        keep,
        key=lambda c: first_stop[c][len(first_stop[c]) // 2] if first_stop[c] else len(stops),
    )
    return [[round(p[0], 6), round(p[1], 6)] for c in order for p in chunks[c]]


def _segment_offsets(point: tuple[float, float], path: list[list[float]]) -> list[float]:
    """Khoảng cách (m) từ trạm tới từng đoạn của đường (xấp xỉ phẳng)."""
    kx = 111_195.0 * math.cos(math.radians(point[0]))
    ky = 111_195.0
    pts = [((p[1] - point[1]) * kx, (p[0] - point[0]) * ky) for p in path]
    out = []
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        t = 0.0 if length2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / length2))
        out.append(math.hypot(ax + t * dx, ay + t * dy))
    return out


def check_path(path: list[list[float]], stops: list[tuple[float, float]], length_km: float) -> list[str]:
    """Lỗi của đường đã ghép: sai độ dài, đứt quãng, hoặc trạm chiếu lên đường bị lùi."""
    errors: list[str] = []
    hops = [haversine_m(a[0], a[1], b[0], b[1]) for a, b in zip(path, path[1:])]
    length = sum(hops) / 1000.0
    if abs(length - length_km) > MAX_LENGTH_DIFF * length_km:
        errors.append(f"dài {length:.1f} km, lệch quá 5% so với {length_km} km")
    if max(hops) > MAX_GAP_M:
        errors.append(f"khoảng hở {max(hops):.0f} m")

    # Chiếu các trạm lên đường sao cho đoạn không lùi theo thứ tự trạm
    rows = [_segment_offsets(s, path) for s in stops]
    cost = [0.0] * (len(path) - 1)
    back: list[list[int]] = []
    for row in rows:
        best, best_k, parent, new_cost = math.inf, 0, [], []
        for k, d in enumerate(row):
            if cost[k] < best:
                best, best_k = cost[k], k
            new_cost.append(best + d * d)
            parent.append(best_k)
        cost = new_cost
        back.append(parent)
    k = min(range(len(cost)), key=cost.__getitem__)
    for i in range(len(stops) - 1, -1, -1):
        offset, free = rows[i][k], min(rows[i])
        if offset > MAX_STOP_OFFSET_M or offset - free > MAX_BACKTRACK_M:
            errors.append(f"trạm thứ {i + 1} chiếu lên đường bị lùi hoặc lệch {offset:.0f} m")
        k = back[i][k]
    return errors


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

        if not way_geoms:
            raise SystemExit(f"Không có way cho tuyến {entry['ref']} {entry['direction']}")
        stop_points = [(float(st["lat"]), float(st["lng"])) for st in stops]
        chunks = join_ways(way_geoms)
        path = order_chunks(chunks, stop_points)
        errors = check_path(path, stop_points, float(entry["length_km"]))
        if errors:
            raise SystemExit(f"Đường tuyến {entry['ref']} {entry['direction']} sai: " + "; ".join(errors[:5]))
        print(
            f"route {entry['ref']:>3} {entry['direction']:<4} rel={rel_id} "
            f"pts={len(path):>4} stops={len(stops):>2} chunks={len(chunks)}"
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
