"""Build data/processed/more_routes.json.gz: mọi tuyến buýt OSM còn lại, ngoài các tuyến mẫu ở seed_routes.json.

Dùng lại cách xếp trạm của build_seed_routes.py. Các tuyến này đều đồng giá, nên thiếu trạm giữa đường
(OSM chưa vẽ hết ở tuyến ngoại tỉnh) không làm sai tiền; chỉ sai thứ tự trạm mới bị loại.
Tuyến hỏng một chiều thì giữ chiều đúng, ghi là chiều đi.

Chạy: python3 data/etl/build_more_routes.py
Dữ liệu: © OpenStreetMap contributors (ODbL).
"""
import gzip
import json
import math
from collections import defaultdict
from multiprocessing import Pool

from build_route_shapes import check_path
from build_seed_routes import NETWORK, RAW, REFS, ROOT, arrange, dist, xy

OUT = ROOT / "data" / "processed" / "more_routes.json.gz"

MAX_BLOCKS = 6
SIMPLIFY_M = 4
MAX_OFF_KM = 0.3   # trạm xa đường chạy nhất; quá mức này thường là đường bị đứt đúng chỗ có trạm
MAX_END_KM = 2.5   # OSM có thể vẽ thiếu đoạn ra vào bến
MAX_GAP_KM = 2.6   # đoạn đường OSM bỏ trống, nối thẳng


def simplify(path):
    """Bỏ điểm nằm cách đường không quá SIMPLIFY_M (Douglas-Peucker)."""
    pts = [xy(p) for p in path]
    keep, todo = {0, len(path) - 1}, [(0, len(path) - 1)]
    while todo:
        a, b = todo.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        far, at = 0.0, None
        for i in range(a + 1, b):
            px, py = pts[i][0] - ax, pts[i][1] - ay
            t = max(0.0, min(1.0, (px * dx + py * dy) / length2)) if length2 else 0.0
            d = math.hypot(px - t * dx, py - t * dy)
            if d > far:
                far, at = d, i
        if far * 1000 > SIMPLIFY_M:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [path[i] for i in sorted(keep)]


def one(args):
    rel, nodes = args
    try:
        stops, line, info = arrange(rel, nodes, MAX_BLOCKS)
    except (SystemExit, ValueError, IndexError) as exc:
        return None, f"không dựng được: {exc}"
    errors = [text for bad, text in [
        (info["off"] > MAX_OFF_KM, f"trạm cách đường {info['off']} km"),
        (info["ends"] > MAX_END_KM, f"bến cách đầu đường {info['ends']} km"),
    ] if bad]
    path = [[round(a, 6), round(b, 6)] for a, b in line]
    path = [p for i, p in enumerate(path) if not i or p != path[i - 1]]
    gap = max(dist(a, b) for a, b in zip(path, path[1:]))
    if gap > MAX_GAP_KM:
        errors.append(f"đường hở {gap:.1f} km")
    # Bến đầu, bến cuối đã xét ở MAX_END_KM; ở đây chỉ xét thứ tự các trạm giữa
    points = [(s["lat"], s["lng"]) for s in stops]
    errors += [e for e in check_path(path, points[1:-1] or points, info["km"]) if e.startswith("trạm")][:2]
    if errors:
        return None, "; ".join(errors)
    return {"length_km": info["km"], "stops": [{k: s[k] for k in ("seq", "osm_id", "name", "lat", "lng")} for s in stops],
            "path": simplify(path)}, None


def main():
    elements = json.loads(RAW.read_text(encoding="utf-8"))["elements"]
    nodes = {e["id"]: e for e in elements if e["type"] == "node"}
    groups = defaultdict(list)
    for e in elements:
        t = e.get("tags", {})
        if e["type"] == "relation" and t.get("route") == "bus" and t.get("network") and t.get("ref"):
            if (t["network"], t["ref"]) not in {(NETWORK, ref) for ref in REFS}:
                groups[t["network"], t["ref"]].append(e)

    jobs = [(key, rel) for key, rels in groups.items() for rel in rels]
    with Pool(6) as pool:
        results = pool.map(one, [(rel, {m["ref"]: nodes[m["ref"]] for m in rel["members"] if m["ref"] in nodes})
                                 for _, rel in jobs], chunksize=2)
    built, reasons = defaultdict(list), defaultdict(list)
    for (key, rel), (data, reason) in zip(jobs, results):
        built[key].append((rel, data))
        if reason:
            reasons[key].append(f"{rel['tags']['from']} → {rel['tags']['to']}: {reason}")

    routes = []
    for key, items in sorted(built.items()):
        good = [(rel, data) for rel, data in items if data] if len(items) <= 2 else []
        if len(good) < len(items):
            print(f"{'THIẾU CHIỀU' if good else 'BỎ'} {key[0]} {key[1]}:",
                  *(reasons[key] or [f"có {len(items)} chiều"]), sep="\n   ")
        # như tuyến mẫu: chiều đi là quan hệ đứng trước trong dữ liệu gốc; tuyến vòng chỉ có chiều đi
        for direction, (rel, data) in zip(("OUT", "BACK"), good):
            routes.append({"network": key[0], "ref": key[1], "direction": direction, "osm_relation_id": rel["id"],
                           "from": rel["tags"]["from"], "to": rel["tags"]["to"], **data})
    payload = json.dumps({"attribution": "© OpenStreetMap contributors (ODbL)", "routes": routes},
                         ensure_ascii=False, separators=(",", ":")).encode()
    OUT.write_bytes(gzip.compress(payload, mtime=0))
    kept = len({(r["network"], r["ref"]) for r in routes})
    print(f"Giữ {kept}/{len(groups)} tuyến, {len(routes)} chiều, {sum(len(r['stops']) for r in routes)} dòng trạm "
          f"→ {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
