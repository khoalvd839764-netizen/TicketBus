"""Build demo/all-routes.html: toàn bộ tuyến bus TP.HCM từ dữ liệu OSM thô.

Chạy: python3 data/etl/build_demo.py
"""
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw" / "hcm_bus_raw.json"
TEMPLATE = Path(__file__).with_name("all_routes_template.html")
OUT = ROOT / "demo" / "all-routes.html"


def rnd(lat, lon):
    return [round(lat, 5), round(lon, 5)]


def main():
    elements = json.loads(RAW.read_text(encoding="utf-8"))["elements"]
    nodes = {e["id"]: e for e in elements if e["type"] == "node"}

    stops = [
        rnd(n["lat"], n["lon"]) + [n.get("tags", {}).get("name", "")]
        for n in nodes.values()
    ]

    routes = []
    for e in elements:
        if e["type"] != "relation":
            continue
        t = e["tags"]
        lines = [
            [rnd(p["lat"], p["lon"]) for p in m["geometry"]]
            for m in e["members"]
            if m["type"] == "way" and "geometry" in m
        ]
        rstops = []
        for m in e["members"]:
            if m["type"] == "node" and "lat" in m:
                name = nodes.get(m["ref"], {}).get("tags", {}).get("name", "")
                rstops.append(rnd(m["lat"], m["lon"]) + [name])
        routes.append({
            "ref": t.get("ref", "?"),
            "name": t.get("name", ""),
            "operator": t.get("operator", ""),
            "charge": t.get("charge", ""),
            "interval": t.get("interval", ""),
            "hours": t.get("opening_hours", ""),
            "colour": t.get("colour", ""),
            "lines": lines,
            "stops": rstops,
        })

    def sort_key(r):
        digits = "".join(c for c in r["ref"] if c.isdigit())
        return (int(digits) if digits else 9999, r["ref"], r["name"])

    routes.sort(key=sort_key)

    dirs = defaultdict(int)
    for r in routes:
        dirs[r["ref"]] += 1

    stats = {
        "relations": len(routes),
        "refs": len(dirs),
        "stops": len(stops),
        "with_charge": sum(1 for r in routes if r["charge"]),
        "one_direction": sum(1 for v in dirs.values() if v == 1),
        "timestamp": json.loads(RAW.read_text(encoding="utf-8"))["osm3s"]["timestamp_osm_base"],
    }

    metro = {"lines": [], "stations": []}
    metro_file = ROOT / "data" / "raw" / "hcm_metro_raw.json"
    if metro_file.exists():
        els = json.loads(metro_file.read_text(encoding="utf-8"))["elements"]
        mnodes = {e["id"]: e for e in els if e["type"] == "node"}
        for r in els:
            t = r.get("tags", {})
            if r["type"] != "relation" or "construction:route" in t:
                continue  # bỏ tuyến đang xây
            metro["lines"] += [[rnd(p["lat"], p["lon"]) for p in m["geometry"]]
                               for m in r["members"] if m["type"] == "way" and "geometry" in m]
            if t.get("from") == "Bến Thành":
                metro["stations"] = [
                    rnd(m["lat"], m["lon"]) + [mnodes.get(m["ref"], {}).get("tags", {}).get("name", "")]
                    for m in r["members"] if m["type"] == "node"]

    data = json.dumps({"routes": routes, "stops": stops, "stats": stats, "metro": metro},
                      ensure_ascii=False, separators=(",", ":"))
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(TEMPLATE.read_text(encoding="utf-8").replace("__DATA__", data),
                   encoding="utf-8")
    print(f"Wrote {OUT} ({OUT.stat().st_size / 1e6:.1f} MB): {stats}")


if __name__ == "__main__":
    main()
