"""BE15: tìm địa điểm, xếp hạng, gợi ý tuyến (0/1 chuyển), khớp giá preview_fare, miễn chuyển tuyến, hết điểm phù hợp."""
from __future__ import annotations

import json
import os
import uuid
from contextlib import contextmanager
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.errors import ProblemException
from app.main import app
from app.modules.reporting.domain.be08_targets import Target, validate_after
from app.modules.route_crowding.domain.journey_models import (
    GraphStop,
    JourneyPolicy,
    build_route_line,
    normalize_search_text,
    plan_journey_options,
    polyline_length_m,
    select_options,
)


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
        # Đảm bảo TRANSFER_MINUTES và JOURNEY_* có trong DB test
        for k, v in (
            ("TRANSFER_MINUTES", "45"),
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
    on_board = c.get(
        PREVIEW_URL, params={"route_id": bus_leg["route"]["id"], "direction": bus_leg["direction"]}
    ).json()
    assert bus_leg["fare"]["on_board"] == on_board["final_fare"]

    # Chuyển tuyến 1 lần R1 -> R2: <= 1 lần chuyển, chặng 2 miễn phí trong thời hạn TRANSFER_MINUTES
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


# ---------- Giá ----------
def _add_route(conn, stops, *, mode="FLAT", base_fare=7000, shape=None, name="Tuyến review"):
    """stops: [(tên, lat, lng)]. Mỗi test dùng một vùng tọa độ riêng để không lẫn nhau."""
    rid, fg = uuid.uuid4(), uuid.uuid4()
    conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"), {"id": fg, "n": f"FG-{fg.hex[:8]}"})
    conn.execute(
        text("INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from) VALUES (:id, :fg, :f, '2025-01-01')"),
        {"id": uuid.uuid4(), "fg": fg, "f": base_fare},
    )
    conn.execute(
        text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'HCMC', :ref, :name)"),
        {"id": rid, "ref": f"R{rid.hex[:5]}", "name": name},
    )
    conn.execute(
        text(
            """
            INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from, exit_methods)
            VALUES (:id, :rid, :fg, :mode, '2025-01-01', 'APP')
            """
        ),
        {"id": uuid.uuid4(), "rid": rid, "fg": fg, "mode": mode},
    )
    for seq, (sname, lat, lng) in enumerate(stops, start=1):
        sid = uuid.uuid4()
        conn.execute(
            text("INSERT INTO stops (id, name, lat, lng) VALUES (:id, :n, :lat, :lng)"),
            {"id": sid, "n": sname, "lat": lat, "lng": lng},
        )
        conn.execute(
            text(
                "INSERT INTO route_stops (route_id, direction, seq, stop_id, valid_from) "
                "VALUES (:rid, 'OUT', :seq, :sid, '2025-01-01')"
            ),
            {"rid": rid, "seq": seq, "sid": sid},
        )
    if shape:
        conn.execute(
            text(
                "INSERT INTO route_shapes (route_id, direction, valid_from, path) "
                "VALUES (:rid, 'OUT', '2025-01-01', CAST(:p AS jsonb))"
            ),
            {"rid": rid, "p": json.dumps(shape)},
        )
    return str(rid)


@contextmanager
def _policies(values):
    """Đặt tạm giá trị chính sách trên db test, xong trả lại. Tắt trigger vì nó cấm sửa bản đã hiệu lực."""
    old, added = {}, []
    off = text("ALTER TABLE fare_policies DISABLE TRIGGER trg_fare_policies_check")
    on = text("ALTER TABLE fare_policies ENABLE TRIGGER trg_fare_policies_check")
    with _migrate_engine().begin() as conn:
        conn.execute(off)
        for key, value in values.items():
            rows = conn.execute(text("SELECT id, value FROM fare_policies WHERE key = :k"), {"k": key}).all()
            if rows:
                old.update({r[0]: r[1] for r in rows})
                conn.execute(text("UPDATE fare_policies SET value = :v WHERE key = :k"), {"v": value, "k": key})
            else:
                added.append(uuid.uuid4())
                conn.execute(
                    text("INSERT INTO fare_policies (id, key, value, valid_from) VALUES (:id, :k, :v, '2025-01-01')"),
                    {"id": added[-1], "k": key, "v": value},
                )
        conn.execute(on)
    try:
        yield
    finally:
        with _migrate_engine().begin() as conn:
            conn.execute(off)
            for pid, value in old.items():
                conn.execute(text("UPDATE fare_policies SET value = :v WHERE id = :id"), {"v": value, "id": pid})
            conn.execute(on)
        _delete("fare_policies", added)


def _delete(table, ids):
    with _migrate_engine().begin() as conn:
        for i in ids:
            conn.execute(text(f"DELETE FROM {table} WHERE id = :id"), {"id": i})


def _search(c, origin, dest):
    r = c.post(
        JOURNEYS_URL,
        json={"from": {"lat": origin[0], "lng": origin[1]}, "to": {"lat": dest[0], "lng": dest[1]}},
    )
    assert r.status_code == 200, r.text
    return r.json()


def _bus(option):
    return [leg for leg in option["legs"] if leg["mode"] == "BUS"]


def _two_leg_env(lat, leg1_km):
    """Hai tuyến đồng giá nối tiếp nhau, chặng đầu dài leg1_km."""
    step = leg1_km / 111.0
    a = (lat, 106.45)
    b = (lat + step, 106.45)
    b2 = (b[0] + 0.0005, 106.45)
    end = (b2[0] + 0.03, 106.45)
    with _migrate_engine().begin() as conn:
        _add_route(conn, [("A", *a), ("B", *b)])
        _add_route(conn, [("B2", *b2), ("C", *end)])
    return a, end


def test_transfer_window_uses_real_policy_key():
    # Chặng đầu 14 km ~ 47 phút: quá 45 phút thật nhưng còn trong 60 phút
    origin, dest = _two_leg_env(11.00, 14.0)
    c = TestClient(app)
    with _policies({"TRANSFER_WINDOW_MIN": "600", "TRANSFER_MINUTES": "45"}):
        assert _bus(_search(c, origin, dest)["options"][0])[1]["fare"]["free_transfer"] is False
    with _policies({"TRANSFER_MINUTES": "90"}):
        second = _bus(_search(c, origin, dest)["options"][0])[1]["fare"]
        # Chặng miễn phí không thu gì khi lên
        assert second == {"on_board": 0, "expected": 0, "free_transfer": True}


def test_on_board_fare_includes_off_peak_discount():
    with _migrate_engine().begin() as conn:
        rid = _add_route(conn, [("A", 10.45, 106.45), ("B", 10.47, 106.45)], base_fare=10000)
        band = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO time_bands (id, start_time, end_time, discount_percent, valid_from) "
                "VALUES (:id, '00:00', '23:59:59.999999', 30, '2025-01-01')"
            ),
            {"id": band},
        )
    try:
        c = TestClient(app)
        opt = _search(c, (10.45, 106.45), (10.47, 106.45))["options"][0]
        preview = c.get(PREVIEW_URL, params={"route_id": rid}).json()
        assert preview["final_fare"] == 7000
        assert _bus(opt)[0]["fare"] == {"on_board": 7000, "expected": 7000, "free_transfer": False}
        assert opt["fare"] == {"min_balance": 7000, "expected": 7000}
    finally:
        _delete("time_bands", [band])


def test_broken_journey_policies_fall_back_to_defaults():
    with _migrate_engine().begin() as conn:
        _add_route(conn, [("A", 10.45, 106.40), ("B", 10.47, 106.40)])
    c = TestClient(app, raise_server_exceptions=False)
    keys = (
        "JOURNEY_WALK_MAX_M", "JOURNEY_TRANSFER_WALK_M", "JOURNEY_WALK_KMH",
        "JOURNEY_BUS_KMH", "JOURNEY_WAIT_MIN", "JOURNEY_TRANSFER_PENALTY_MIN",
    )
    expected = _search(c, (10.451, 106.40), (10.47, 106.40))["options"][0]["duration_min"]
    for bad in ("0", "-5", "abc", "nan", "inf", "1e-320"):
        with _policies({key: bad for key in keys}):
            body = _search(c, (10.451, 106.40), (10.47, 106.40))
            assert body["options"][0]["duration_min"] == expected, bad


def test_journey_policy_values_validated_on_change_request():
    target = Target("policy", name="JOURNEY_WALK_KMH")
    validate_after(target, {"value": "4.5"})
    validate_after(Target("policy", name="JOURNEY_WAIT_MIN"), {"value": 10})
    for key, bad in (
        ("JOURNEY_WALK_KMH", "0"), ("JOURNEY_BUS_KMH", "nan"), ("JOURNEY_BUS_KMH", "-18"),
        ("JOURNEY_WALK_MAX_M", "0"), ("JOURNEY_WAIT_MIN", "abc"), ("JOURNEY_TRANSFER_WALK_M", "2.5"),
    ):
        with pytest.raises(ProblemException):
            validate_after(Target("policy", name=key), {"value": bad})


# ---------- Dựng phương án (thuần) ----------
def _line(route, stops, shape=None):
    return build_route_line(
        [GraphStop(f"{route}-{i}", route, route, route, "OUT", i, f"{route}{i}", lat, lng)
         for i, (lat, lng) in enumerate(stops, start=1)],
        shape,
    )


def _plan(lines, origin, dest):
    options, nearest = plan_journey_options(
        origin=origin, dest=dest, lines={(k, "OUT"): v for k, v in lines.items()}, policy=JourneyPolicy()
    )
    return options, nearest


def test_picks_best_valid_pair_when_nearest_stops_are_reversed():
    # Tuyến vòng: trạm gần điểm đi nhất (seq 3) đứng sau trạm gần điểm đến nhất (seq 2)
    loop = _line("L", [(10.800, 106.600), (10.800, 106.650), (10.801, 106.601), (10.801, 106.651)])
    options, _ = _plan({"L": loop}, (10.8011, 106.601), (10.7999, 106.650))
    assert options
    leg = _bus(options[0])[0]
    assert leg["to_stop"]["seq"] > leg["from_stop"]["seq"]


def test_transfer_point_chosen_by_total_time_not_shortest_walk():
    # Hai điểm chuyển được: ở gần (đi bộ 100 m) và ở rất xa (trùng trạm, đi bộ 0 m)
    r1 = _line("A", [(10.80, 106.60), (10.80, 106.62), (10.80, 106.72)])
    r2 = _line("B", [(10.80, 106.7200), (10.8009, 106.62), (10.83, 106.62)])
    options, _ = _plan({"A": r1, "B": r2}, (10.80, 106.60), (10.83, 106.62))
    first, second = _bus(options[0])
    assert (first["to_stop"]["seq"], second["from_stop"]["seq"]) == (2, 2)


def test_dominated_options_are_removed_before_cutting_to_five():
    def option(duration, walk, fare, transfers):
        return {"duration_min": duration, "walk_m": walk, "transfers": transfers,
                "score": duration + 10 * transfers, "fare": {"expected": fare}, "name": (duration, walk, fare, transfers)}

    good = option(30, 200, 7000, 0)
    cheaper = option(60, 200, 5000, 0)
    dominated = [option(31 + i, 200, 7000, 1) for i in range(6)]
    kept = select_options([*dominated, good, cheaper])
    assert [o["name"] for o in kept] == [(30, 200, 7000, 0), (60, 200, 5000, 0)]


def test_nearest_stop_follows_the_end_without_stops():
    line = _line("A", [(10.80, 106.60), (10.80, 106.62)])
    options, nearest = _plan({"A": line}, (10.80, 106.60), (10.90, 106.62))
    assert options == [] and nearest["name"] == "A2"


def test_walk_only_when_an_end_has_no_stop():
    line = _line("A", [(10.80, 106.60), (10.80, 106.62)])
    options, nearest = _plan({"A": line}, (10.90, 106.60), (10.901, 106.60))
    assert nearest is None
    assert [leg["mode"] for leg in options[0]["legs"]] == ["WALK"]
    # Xa hơn mức chịu đi bộ thì không gợi ý
    assert _plan({"A": line}, (10.90, 106.60), (10.92, 106.60))[0] == []


def test_shape_slice_when_route_uses_same_street_twice():
    # Đi về phía đông, quay đầu trở lại cùng phố (lệch vài mét), rồi rẽ bắc
    shape = [[10.80000, 106.600], [10.80000, 106.620], [10.80003, 106.620], [10.80003, 106.610], [10.82, 106.610]]
    # Trạm 1 đứng sát lượt về hơn lượt đi
    line = _line("A", [(10.80002, 106.605), (10.80001, 106.618), (10.81, 106.610)], shape)
    assert line.dist_m == sorted(line.dist_m)
    path = line.slice(0, 1)
    assert polyline_length_m(path) < 1600, path


def test_graph_cache_notices_content_changes():
    with _migrate_engine().begin() as conn:
        rid = _add_route(conn, [("Trạm cũ", 10.45, 106.36), ("Trạm cuối", 10.47, 106.36)], name="Tên cũ")
    c = TestClient(app)

    def first_leg():
        return _bus(_search(c, (10.45, 106.36), (10.47, 106.36))["options"][0])[0]

    assert first_leg()["route"]["name"] == "Tên cũ"
    with _migrate_engine().begin() as conn:
        conn.execute(text("UPDATE routes SET name = 'Tên mới' WHERE id = :id"), {"id": rid})
    assert first_leg()["route"]["name"] == "Tên mới"
    with _migrate_engine().begin() as conn:
        conn.execute(
            text("UPDATE stops SET name = 'Trạm dời' WHERE id IN "
                 "(SELECT stop_id FROM route_stops WHERE route_id = :id AND seq = 1)"),
            {"id": rid},
        )
    assert first_leg()["from_stop"]["name"] == "Trạm dời"


# ---------- Tìm địa điểm ----------
def _add_places(rows):
    """rows: [(tên, loại, lat, lng, độ tin cậy, địa chỉ)]."""
    ids = []
    with _migrate_engine().begin() as conn:
        for name, cat, lat, lng, conf, address in rows:
            pid = uuid.uuid4()
            ids.append(pid)
            conn.execute(
                text(
                    """
                    INSERT INTO places (id, source, source_ref, name, name_search, address, address_search,
                                        category, lat, lng, confidence, data_release)
                    VALUES (:id, 'TEST', :ref, :name, :ns, :a, :as_, :cat, :lat, :lng, :conf, 'test')
                    """
                ),
                {"id": pid, "ref": str(pid), "name": name, "ns": normalize_search_text(name), "a": address,
                 "as_": normalize_search_text(address) if address else None, "cat": cat, "lat": lat, "lng": lng,
                 "conf": conf},
            )
    return ids


def _names(q, **extra):
    r = TestClient(app).post(PLACES_URL, json={"q": q, **extra})
    assert r.status_code == 200, r.text
    return r.json()["items"]


def _market_rows():
    # Chợ giả: một cửa hàng trùng đúng tên ở xa, chợ thật có nhiều nơi nhắc tới quanh nó
    return [
        ("Chợ Vĩnh Lộc", "grocery_store", 10.60, 106.90, 0.99, None),
        ("Chợ Vĩnh Lộc - Cổng chính TP", "public_plaza", 10.62000, 106.95000, 0.60, None),
        ("Bún Cô Ba chợ Vĩnh Lộc", "restaurant", 10.62040, 106.95010, 0.90, None),
        ("Cửa Đông Chợ Vĩnh Lộc", "diner", 10.62020, 106.95060, 0.80, None),
        ("Chè chợ Vĩnh Lộc", "dessert_shop", 10.61970, 106.95030, 0.80, None),
    ]


def test_famous_place_beats_same_name_elsewhere_and_survives_typo():
    ids = _add_places(_market_rows())
    try:
        assert _names("cho vinh loc")[0]["name"] == "Chợ Vĩnh Lộc - Cổng chính TP"
        assert _names("cho vinh loc", near={"lat": 10.60, "lng": 106.90})[0]["name"] == "Chợ Vĩnh Lộc - Cổng chính TP"
        assert _names("cho vnh loc")[0]["name"] == "Chợ Vĩnh Lộc - Cổng chính TP"
    finally:
        _delete("places", ids)


def test_fuzzy_matches_ordered_by_similarity_first():
    ids = _add_places([
        ("Quán Hương Tràm Xanh", "market", 10.55, 106.91, 0.99, None),
        ("Quán Hương Trầm", "restaurant", 10.56, 106.92, 0.45, None),
    ])
    try:
        assert _names("quan hung tram")[0]["name"] == "Quán Hương Trầm"
    finally:
        _delete("places", ids)


def test_address_search_ranks_before_fuzzy():
    ids = _add_places([
        ("Quán Bảy Tư", "cafe", 10.54, 106.91, 0.60, "Hẻm 9731 Đường Phạm Đôn Thuấn"),
        ("Trường Phạm Đôn Thuấn", "school", 10.55, 106.92, 0.99, "12 Đường Số 4"),
    ])
    try:
        assert _names("hem 9731 pham don thuan")[0]["name"] == "Quán Bảy Tư"
    finally:
        _delete("places", ids)


def test_long_name_containing_all_words_is_found():
    long_name = "Trung tâm giới thiệu và trưng bày sản phẩm thủ công mỹ nghệ truyền thống Zyqo Vinh của hợp tác xã"
    ids = _add_places([(long_name, "shopping", 10.53, 106.91, 0.70, None)])
    try:
        assert [i["name"] for i in _names("vinh zyqo")] == [long_name]
    finally:
        _delete("places", ids)


def test_near_distance_beats_confidence_and_fetches_nearby():
    rows = [("Qwek Coffee", "coffee_shop", 10.40 + i * 0.001, 106.99, 0.99, None) for i in range(45)]
    rows.append(("Qwek Coffee", "coffee_shop", 10.95, 106.99, 0.41, None))
    ids = _add_places(rows)
    try:
        first = _names("qwek coffee", near={"lat": 10.95, "lng": 106.99})[0]
        assert first["distance_m"] < 100, first
    finally:
        _delete("places", ids)
