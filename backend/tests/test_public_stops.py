"""Test endpoint công khai GET /api/v1/passenger/public/stops."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_public_stops_matches_routes_and_details() -> None:
    client = TestClient(app)

    routes_res = client.get("/api/v1/passenger/public/routes")
    assert routes_res.status_code == 200
    route_items = routes_res.json()["items"]
    route_ids = {r["id"] for r in route_items}

    # Không cần đăng nhập vẫn lấy được danh sách trạm
    stops_res = client.get("/api/v1/passenger/public/stops")
    assert stops_res.status_code == 200
    body = stops_res.json()
    stops = body["stops"]
    routes_map = body["routes"]

    assert set(routes_map.keys()) == route_ids
    for s in stops:
        assert "name" in s and "lat" in s and "lng" in s

    for rid in route_ids:
        indices = routes_map[rid]
        assert len(indices) == len(set(indices))
        assert all(0 <= i < len(stops) for i in indices)

        detail_res = client.get(f"/api/v1/passenger/public/routes/{rid}")
        assert detail_res.status_code == 200
        expected = {
            (s["name"], round(float(s["lat"]), 5), round(float(s["lng"]), 5))
            for d in detail_res.json()["directions"]
            for s in d["stops"]
        }
        actual = {
            (stops[i]["name"], float(stops[i]["lat"]), float(stops[i]["lng"]))
            for i in indices
        }
        assert actual == expected
