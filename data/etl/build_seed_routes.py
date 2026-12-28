"""Build data/processed/seed_routes.json: các tuyến demo với trạm xếp đúng thứ tự xe chạy.

Thứ tự trạm trong quan hệ OSM không tin được, nên script nối các đoạn đường của tuyến
thành một đường chạy, chiếu từng trạm lên đó rồi xếp theo khoảng cách từ đầu tuyến.
Kết quả không đạt các ngưỡng kiểm ở dưới thì script dừng, không ghi file.

Chạy: python3 data/etl/build_seed_routes.py
Dữ liệu: © OpenStreetMap contributors (ODbL).
"""
import json
import math
import sys
from itertools import permutations
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw" / "hcm_bus_raw.json"
OUT = ROOT / "data" / "processed" / "seed_routes.json"

NETWORK = "Xe buýt Thành phố Hồ Chí Minh"
REFS = ["01", "08", "19", "53", "150"]

BLOCK_GAP_KM = 1.0       # đứt đoạn dài hơn mức này là đoạn đường bị xếp lạc
SAME_PASS_KM = 0.03      # hai lần đi qua một chỗ: chênh khoảng cách tới trạm trong mức này thì xét bên phải
MAX_OFF_ROUTE_KM = 0.12  # trạm xa đường chạy nhất
MAX_JUMP_KM = 5.0        # hai trạm liền nhau xa nhất, tính theo đường chạy
MAX_END_KM = 1.0         # trạm đầu, trạm cuối cách hai đầu đường chạy

LAT_KM, LNG_KM = 110.57, 111.32 * math.cos(math.radians(10.8))


def xy(p):
    return p[1] * LNG_KM, p[0] * LAT_KM


def dist(a, b):
    (ax, ay), (bx, by) = xy(a), xy(b)
    return math.hypot(ax - bx, ay - by)


def join_ways(ways):
    """Nối các đoạn theo thứ tự OSM, đảo chiều khi cần; trả về các khối liền nhau."""
    blocks = []
    for i, way in enumerate(ways):
        if not blocks:
            nxt = ways[i + 1] if i + 1 < len(ways) else way
            if min(dist(way[0], nxt[0]), dist(way[0], nxt[-1])) < min(dist(way[-1], nxt[0]), dist(way[-1], nxt[-1])):
                way = way[::-1]
            blocks.append(list(way))
            continue
        tail = blocks[-1][-1]
        if dist(tail, way[-1]) < dist(tail, way[0]):
            way = way[::-1]
        if dist(tail, way[0]) > BLOCK_GAP_KM:
            blocks.append(list(way))
        else:
            blocks[-1] += way
    return blocks


def order_blocks(blocks, first_stop, last_stop, max_blocks=4):
    """Chọn thứ tự, chiều của các khối, và bỏ mẩu đường lạc, sao cho tổng khoảng nhảy nhỏ nhất.

    Bỏ một khối thì cộng chiều dài của nó vào chi phí, nên chỉ mẩu ngắn nằm sai chỗ mới bị bỏ.
    """
    if len(blocks) > max_blocks:
        sys.exit(f"quá nhiều đoạn đứt: {len(blocks)}")
    length = [sum(dist(a, b) for a, b in zip(block, block[1:])) for block in blocks]
    best = None
    for size in range(1, len(blocks) + 1):
        for perm in permutations(range(len(blocks)), size):
            dropped = sum(length) - sum(length[k] for k in perm)
            for flips in range(2 ** size):
                seq = [blocks[k][::-1] if flips >> n & 1 else blocks[k] for n, k in enumerate(perm)]
                cost = (dropped + dist(first_stop, seq[0][0]) + dist(seq[-1][-1], last_stop)
                        + sum(dist(a[-1], b[0]) for a, b in zip(seq, seq[1:])))
                if best is None or cost < best[0]:
                    best = (cost, seq)
    return [p for block in best[1] for p in block]


def project(stop, line, cum):
    """Trả (km từ đầu tuyến, khoảng cách tới đường). Đi qua hai lần thì chọn lần trạm nằm bên phải."""
    sx, sy = xy(stop)
    found = []
    for i, (a, b) in enumerate(zip(line, line[1:])):
        (ax, ay), (bx, by) = xy(a), xy(b)
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        if not length2:
            continue
        t = max(0.0, min(1.0, ((sx - ax) * dx + (sy - ay) * dy) / length2))
        off = math.hypot(sx - ax - t * dx, sy - ay - t * dy)
        right = dx * (sy - ay) - dy * (sx - ax) <= 0
        found.append((off, right, cum[i] + t * math.sqrt(length2)))
    nearest = min(f[0] for f in found)
    near = [f for f in found if f[0] <= nearest + SAME_PASS_KM]
    off, _, km = min((f for f in near if f[1]), default=min(near))
    return km, off


def arrange(rel, nodes, max_blocks=4):
    """Trả (trạm đã xếp, đường chạy, số đo) của một chiều."""
    ways = [[(p["lat"], p["lon"]) for p in m["geometry"] if p]
            for m in rel["members"] if m["type"] == "way" and m.get("geometry")]
    members = [m for m in rel["members"] if m["type"] == "node" and m["role"].startswith("platform")]
    entry = next((m for m in members if m["role"] == "platform_entry_only"), members[0])
    exit_ = next((m for m in members if m["role"] == "platform_exit_only"), members[-1])
    line = order_blocks(join_ways(ways), (entry["lat"], entry["lon"]), (exit_["lat"], exit_["lon"]), max_blocks)
    cum = [0.0]
    for a, b in zip(line, line[1:]):
        cum.append(cum[-1] + dist(a, b))

    rows, seen = [], set()
    for m in members:
        if m["ref"] in seen:
            continue
        seen.add(m["ref"])
        km, off = project((m["lat"], m["lon"]), line, cum)
        if m["role"] == "platform_entry_only":
            km = 0.0
        elif m["role"] == "platform_exit_only":
            km = cum[-1]
        rows.append((km, off, m))
    rows.sort(key=lambda r: r[0])

    stops = []
    for seq, (km, off, m) in enumerate(rows, 1):
        name = nodes.get(m["ref"], {}).get("tags", {}).get("name")
        # trạm không có tên trên OSM: đầu tuyến lấy tên bến, còn lại lấy theo trạm liền trước
        fallback = f"Gần {stops[-1]['name'].removeprefix('Gần ')}" if stops else rel["tags"]["from"]
        stops.append({"seq": seq, "osm_id": m["ref"], "name": name or fallback,
                      "name_from_osm": bool(name), "lat": m["lat"], "lng": m["lon"], "km": round(km, 3)})

    jump = max(b["km"] - a["km"] for a, b in zip(stops, stops[1:]))
    ends = max(dist((stops[0]["lat"], stops[0]["lng"]), line[0]), dist((stops[-1]["lat"], stops[-1]["lng"]), line[-1]))
    off = max(r[1] for r in rows)
    return stops, line, {"km": round(cum[-1], 1), "jump": round(jump, 2), "off": round(off, 3), "ends": round(ends, 2)}


def build(rel, nodes):
    stops, _, info = arrange(rel, nodes)
    off, jump, ends = info["off"], info["jump"], info["ends"]
    errors = [text for bad, text in [
        (off > MAX_OFF_ROUTE_KM, f"trạm cách đường {off:.2f} km"),
        (jump > MAX_JUMP_KM, f"hai trạm liền nhau cách {jump:.1f} km"),
        (ends > MAX_END_KM, f"trạm đầu hoặc cuối cách đầu đường {ends:.2f} km"),
    ] if bad]
    return stops, info, errors


def main():
    elements = json.loads(RAW.read_text(encoding="utf-8"))["elements"]
    nodes = {e["id"]: e for e in elements if e["type"] == "node"}
    routes, failed = [], False
    for ref in REFS:
        rels = [e for e in elements if e["type"] == "relation"
                and e["tags"].get("ref") == ref and e["tags"].get("network") == NETWORK]
        if len(rels) != 2:
            sys.exit(f"tuyến {ref}: cần đúng 2 chiều, có {len(rels)}")
        # chiều đi là quan hệ có tên bắt đầu trước theo dữ liệu gốc
        for direction, rel in zip(("OUT", "BACK"), rels):
            stops, info, errors = build(rel, nodes)
            unnamed = sum(not s["name_from_osm"] for s in stops)
            print(f"{ref:>3} {direction:<4} {rel['tags']['from']} → {rel['tags']['to']}: {len(stops)} trạm, {info}, thiếu tên {unnamed}",
                  *(f"LỖI {e}" for e in errors), sep=" | " if errors else " ")
            failed |= bool(errors)
            routes.append({"network": NETWORK, "ref": ref, "direction": direction, "osm_relation_id": rel["id"],
                           "from": rel["tags"]["from"], "to": rel["tags"]["to"], "length_km": info["km"], "stops": stops})
    if failed:
        sys.exit("Không ghi file vì có chiều chưa đạt.")
    OUT.write_text(json.dumps({"attribution": "© OpenStreetMap contributors (ODbL)", "routes": routes},
                              ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Đã ghi {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
