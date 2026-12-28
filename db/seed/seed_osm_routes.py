"""Nạp mọi tuyến buýt OSM ngoài 5 tuyến mẫu (chạy lại không tạo trùng, không sửa tuyến đã có).

Giá là GIÁ MẪU: đồng giá theo nhóm "Nội thành TP.HCM", đơn vị vận tải là SaigonBus. Không nằm trong seed mặc định,
chạy riêng bằng: bash scripts/tb.sh load-routes
"""
from __future__ import annotations

import gzip
import json
from collections import defaultdict
from datetime import date
from pathlib import Path

from sqlalchemy import create_engine, text

from seed_m1 import det_id, get_database_url

DATA = Path(__file__).resolve().parents[2] / "data" / "processed" / "more_routes.json.gz"
FARE_GROUP = "Nội thành TP.HCM"
VALID_FROM = date(2026, 1, 1)


def main() -> None:
    entries = json.loads(gzip.decompress(DATA.read_bytes()))["routes"]
    by_route: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for e in entries:
        by_route[e["network"], e["ref"]].append(e)

    with create_engine(get_database_url(), future=True).begin() as conn:
        fare_group = conn.execute(text("SELECT id FROM fare_groups WHERE name = :n"), {"n": FARE_GROUP}).scalar_one()
        company = conn.execute(
            text("SELECT id FROM transport_companies WHERE id = :id"), {"id": det_id("company", "samco")}
        ).scalar_one()
        existing = {tuple(r) for r in conn.execute(text("SELECT network, ref FROM routes"))}
        new = {k: v for k, v in by_route.items() if k not in existing}
        if not new:
            print(f"Đã có đủ {len(by_route)} tuyến, không nạp thêm.")
            return

        stops = {str(s["osm_id"]): s for items in new.values() for e in items for s in e["stops"]}
        conn.execute(
            text(
                """
                INSERT INTO stops (id, osm_id, name, lat, lng) VALUES (:id, :osm_id, :name, :lat, :lng)
                ON CONFLICT (osm_id) WHERE osm_id IS NOT NULL DO NOTHING
                """
            ),
            [{"id": det_id("stop", osm_id), "osm_id": osm_id, "name": s["name"], "lat": s["lat"], "lng": s["lng"]}
             for osm_id, s in stops.items()],
        )
        stop_ids = dict(conn.execute(text("SELECT osm_id, id FROM stops WHERE osm_id IS NOT NULL")).tuples().all())

        routes, versions, route_stops, shapes = [], [], [], []
        for (network, ref), items in new.items():
            rid = det_id("route", network, ref)
            routes.append({"id": rid, "network": network, "ref": ref, "company": company,
                           "name": f"{items[0]['from']} - {items[0]['to']}"})
            versions.append({"id": det_id("route_version", network, ref, "v1"), "rid": rid, "fg": fare_group, "vf": VALID_FROM})
            for e in items:
                shapes.append({"rid": rid, "dir": e["direction"], "vf": VALID_FROM, "path": json.dumps(e["path"])})
                route_stops += [{"rid": rid, "sid": stop_ids[str(s["osm_id"])], "dir": e["direction"], "seq": s["seq"],
                                 "vf": VALID_FROM} for s in e["stops"]]
        conn.execute(text("INSERT INTO routes (id, network, ref, name, company_id) VALUES (:id, :network, :ref, :name, :company)"), routes)
        conn.execute(
            text("INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) VALUES (:id, :rid, :fg, 'FLAT', :vf)"),
            versions,
        )
        conn.execute(
            text("INSERT INTO route_stops (route_id, stop_id, direction, seq, valid_from) VALUES (:rid, :sid, :dir, :seq, :vf)"),
            route_stops,
        )
        conn.execute(
            text("INSERT INTO route_shapes (route_id, direction, valid_from, path) VALUES (:rid, :dir, :vf, CAST(:path AS jsonb))"),
            shapes,
        )
    print(f"Đã nạp {len(routes)} tuyến, {len(shapes)} chiều, {len(route_stops)} dòng trạm.")


if __name__ == "__main__":
    main()
