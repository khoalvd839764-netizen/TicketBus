"""BE15: tìm địa điểm, xếp hạng, gợi ý tuyến (0/1 chuyển), khớp giá preview_fare, miễn chuyển tuyến, hết điểm phù hợp."""
from __future__ import annotations

import json
import os
import uuid
from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.main import app
from app.modules.route_crowding.domain.journey_models import normalize_search_text


def _migrate_engine():
    host = os.environ.get("DB_HOST", "db_test")
    port = os.environ.get("DB_PORT", "5432")
    name = os.environ.get("DB_NAME", "ticketbus")
    pwd = os.environ["DB_MIGRATE_PASSWORD"]
    return create_engine(f"postgresql+psycopg://tb_migrate:{pwd}@{host}:{port}/{name}", future=True)

PLACES_URL = "/api/v1/passenger/public/places/search"
JOURNEYS_URL = "/api/v1/passenger/public/journeys/search"
PREVIEW_URL = "/api/v1/passenger/public/fare-preview"


def _setup_two_routes():
    """Tạo 2 tuyến cắt nhau tại trạm trung chuyển chung (không cần Internet hay Overture thật)."""
    r1, r2 = uuid.uuid4(), uuid.uuid4()
    fg = uuid.uuid4()
    stops_r1 = [uuid.uuid4() for _ in range(4)]
    stops_r2 = [uuid.uuid4() for _ in range(4)]
    # Trạm cuối gần nhau để test chuyển tuyến (cùng tọa độ tại điểm giao)
    coords_r1 = [
        ("Chợ Bến Thành", 10.7725, 106.6980),
        ("Trạm Trung Gian A", 10.7680, 106.6900),
        ("Điểm Chuyển Tuyến", 10.7630, 106.6800),
        ("Đầu R1 Cuối", 10.7580, 106.6700),
    ]
    coords_r2 = [
        ("Đầu R2", 10.7660, 106.6790),
        ("Điểm Chuyển Tuyến 2", 10.7632, 106.6801),  # cách trạm chuyển R1 ~25m
        ("Bệnh viện Chợ Rẫy", 10.7579, 106.6596),
        ("Cuối R2", 10.7540, 106.6500),
    ]
    with _migrate_engine().begin() as conn:
        conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"), {"id": fg, "n": f"FG-{fg.hex[:6]}"})
        conn.execute(
            text(
                """
                INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from)
                VALUES (:id, :fg, 7000, '2025-01-01')
                """
            ),
            {"id": uuid.uuid4(), "fg": fg},
        )
        conn.execute(
            text(
                """
                INSERT INTO fare_stop_bands (id, fare_group_id, from_stops, to_stops, fare, valid_from)
                VALUES (:a, :fg, 1, 2, 5000, '2025-01-01'),
                       (:b, :fg, 3, NULL, 9000, '2025-01-01')
                """
            ),
            {"a": uuid.uuid4(), "b": uuid.uuid4(), "fg": fg},
        )
        for rid, ref, name, mode in ((r1, f"T{r1.hex[:4]}", "Tuyến thử 1", "STOP_COUNT"), (r2, f"T{r2.hex[:4]}", "Tuyến thử 2", "FLAT")):
            conn.execute(
                text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'HCMC', :ref, :name)"),
                {"id": rid, "ref": ref, "name": name},
            )
            conn.execute(
                text(
                    """
                    INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from, exit_methods)
                    VALUES (:id, :rid, :fg, :mode, '2025-01-01', 'APP,READER')
                    """
                ),
                {"id": uuid.uuid4(), "rid": rid, "fg": fg, "mode": mode},
            )
        for seq, (sid, (sname, lat, lng)) in enumerate(zip(stops_r1, coords_r1), start=1):
            conn.execute(
                text("INSERT INTO stops (id, name, lat, lng) VALUES (:id, :n, :lat, :lng)"),
                {"id": sid, "n": sname, "lat": lat, "lng": lng},
            )
            conn.execute(
                text(
                    """
                    INSERT INTO route_stops (route_id, direction, seq, stop_id, valid_from)
                    VALUES (:rid, 'OUT', :seq, :sid, '2025-01-01')
                    """
                ),
                {"rid": r1, "seq": seq, "sid": sid},
            )
        for seq, (sid, (sname, lat, lng)) in enumerate(zip(stops_r2, coords_r2), start=1):
            conn.execute(
                text("INSERT INTO stops (id, name, lat, lng) VALUES (:id, :n, :lat, :lng)"),
                {"id": sid, "n": sname, "lat": lat, "lng": lng},
            )
            conn.execute(
                text(
                    """
                    INSERT INTO route_stops (route_id, direction, seq, stop_id, valid_from)
                    VALUES (:rid, 'OUT', :seq, :sid, '2025-01-01')
                    """
                ),
                {"rid": r2, "seq": seq, "sid": sid},
            )
        # Thêm shape cho tuyến 1
        conn.execute(
            text(
                """
                INSERT INTO route_shapes (route_id, direction, valid_from, path)
                VALUES (:rid, 'OUT', :vf, CAST(:path AS jsonb))
                """
            ),
            {"rid": r1, "vf": date(2025, 1, 1), "path": json.dumps([[c[1], c[2]] for c in coords_r1])},
        )
        # Đảm bảo TRANSFER_WINDOW_MIN và JOURNEY_* có trong DB test
        for k, v in (
            ("TRANSFER_WINDOW_MIN", "60"),
            ("JOURNEY_WALK_MAX_M", "700"),
            ("JOURNEY_TRANSFER_WALK_M", "300"),
            ("JOURNEY_WALK_KMH", "4.5"),
            ("JOURNEY_BUS_KMH", "18"),
            ("JOURNEY_WAIT_MIN", "10"),
            ("JOURNEY_TRANSFER_PENALTY_MIN", "10"),
        ):
            exists = conn.execute(text("SELECT 1 FROM fare_policies WHERE key = :k LIMIT 1"), {"k": k}).scalar()
            if not exists:
                conn.execute(
                    text("INSERT INTO fare_policies (id, key, value, valid_from) VALUES (:id, :k, :v, '2025-01-01')"),
                    {"id": uuid.uuid4(), "k": k, "v": v},
                )
        # Thêm vài địa điểm giả lập (gồm khoa phụ và nơi chính + chữ Đ)
        for ref, name, cat, lat, lng, conf in (
            (f"p1-{r1.hex[:6]}", "Chợ Bến Thành", "market", 10.7725, 106.6980, 0.90),
            (f"p2-{r1.hex[:6]}", "Chợ Bến Thành - Quầy ăn", "food_stand", 10.7726, 106.6981, 0.99),
            (f"p3-{r1.hex[:6]}", "Bệnh viện Chợ Rẫy - Khoa Cấp Cứu", "hospital", 10.7580, 106.6597, 0.85),
            (f"p4-{r1.hex[:6]}", "Đường Điện Biên Phủ", "street", 10.8000, 106.7100, 0.90),
        ):
            conn.execute(
                text(
                    """
                    INSERT INTO places (id, source, source_ref, name, name_search, category, lat, lng, confidence, data_release)
                    VALUES (:id, 'TEST', :ref, :name, :ns, :cat, :lat, :lng, :conf, 'test')
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "ref": ref,
                    "name": name,
                    "ns": normalize_search_text(name),
                    "cat": cat,
                    "lat": lat,
                    "lng": lng,
                    "conf": conf,
                },
            )
    return {"r1": str(r1), "r2": str(r2), "origin": (10.7725, 106.6980), "dest": (10.7579, 106.6596)}


def test_place_search_ranking_and_d_normalization():
    _setup_two_routes()
    c = TestClient(app)

    r_bt = c.post(PLACES_URL, json={"q": "cho ben thanh"})
    assert r_bt.status_code == 200, r_bt.text
    assert r_bt.json()["items"][0]["name"] == "Chợ Bến Thành"

    r_cr = c.post(PLACES_URL, json={"q": "benh vien cho ray"})
    assert r_cr.status_code == 200, r_cr.text
    assert r_cr.json()["items"][0]["name"] == "Bệnh viện Chợ Rẫy"

    r_dbp = c.post(PLACES_URL, json={"q": "dien bien phu"})
    assert r_dbp.status_code == 200, r_dbp.text
    assert any("Điện Biên Phủ" in it["name"] for it in r_dbp.json()["items"])

    assert c.post(PLACES_URL, json={"q": "a"}).status_code == 422


def test_journey_direct_transfer_fare_match_and_empty_cases():
    env = _setup_two_routes()
    c = TestClient(app)

    # Đi thẳng trên R1 (không đi ngược seq, giá khớp preview-fare)
    direct = c.post(
        JOURNEYS_URL,
        json={"from": {"lat": 10.7725, "lng": 106.6980}, "to": {"lat": 10.7630, "lng": 106.6800}},
    )
    assert direct.status_code == 200, direct.text
    opts = direct.json()["options"]
    assert opts, direct.json()
    d_opt = next(o for o in opts if o["transfers"] == 0)
    bus_leg = next(leg for leg in d_opt["legs"] if leg["mode"] == "BUS")
    assert bus_leg["to_stop"]["seq"] > bus_leg["from_stop"]["seq"]
    prev = c.get(
        PREVIEW_URL,
        params={
            "route_id": bus_leg["route"]["id"],
            "direction": bus_leg["direction"],
            "from_seq": bus_leg["from_stop"]["seq"],
            "to_seq": bus_leg["to_stop"]["seq"],
        },
    ).json()
    assert bus_leg["fare"]["expected"] == prev["final_fare"]
    assert bus_leg["fare"]["on_board"] == prev["max_fare"]

    # Chuyển tuyến 1 lần R1 -> R2: <= 1 lần chuyển, chặng 2 miễn phí trong thời hạn TRANSFER_WINDOW_MIN
    tr = c.post(
        JOURNEYS_URL,
        json={"from": {"lat": env["origin"][0], "lng": env["origin"][1]}, "to": {"lat": env["dest"][0], "lng": env["dest"][1]}},
    )
    assert tr.status_code == 200, tr.text
    tr_opts = tr.json()["options"]
    assert tr_opts, tr.json()
    for o in tr_opts:
        assert o["transfers"] <= 1
        for leg in o["legs"]:
            if leg["mode"] == "BUS":
                assert leg["to_stop"]["seq"] > leg["from_stop"]["seq"]
    one_tr = next(o for o in tr_opts if o["transfers"] == 1)
    bus_legs = [leg for leg in one_tr["legs"] if leg["mode"] == "BUS"]
    assert len(bus_legs) == 2
    assert bus_legs[1]["fare"]["free_transfer"] is True
    assert bus_legs[1]["fare"]["expected"] == 0

    # Không có trạm nào trong bán kính -> HTTP 200, options: [], kèm nearest_stop
    empty = c.post(
        JOURNEYS_URL,
        json={"from": {"lat": 10.95, "lng": 106.50}, "to": {"lat": 10.96, "lng": 106.51}},
    )
    assert empty.status_code == 200, empty.text
    assert empty.json()["options"] == []
    assert empty.json()["nearest_stop"]["distance_m"] > 700

    # Ngoài khu vực TP.HCM -> 422 OUT_OF_SERVICE_AREA
    oos = c.post(
        JOURNEYS_URL,
        json={"from": {"lat": 21.0285, "lng": 105.8542}, "to": {"lat": 10.7725, "lng": 106.6980}},
    )
    assert (oos.status_code, oos.json()["code"]) == (422, "OUT_OF_SERVICE_AREA")


def test_route_shape_endpoint():
    env = _setup_two_routes()
    c = TestClient(app)
    r = c.get(f"/api/v1/passenger/public/routes/{env['r1']}/shape", params={"direction": "OUT"})
    assert r.status_code == 200, r.text
    assert len(r.json()["path"]) == 4
    assert c.get(f"/api/v1/passenger/public/routes/{uuid.uuid4()}/shape").status_code == 404
