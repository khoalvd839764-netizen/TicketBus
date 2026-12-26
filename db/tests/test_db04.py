"""Test DB04: migration places/route_shapes, unaccent/pg_trgm index, chuẩn hóa đ/Đ, nạp idempotent và 10 đường tuyến."""
from __future__ import annotations

import json
import math
import os
import sys
import uuid
from datetime import date
from pathlib import Path

from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parents[2]
ETL_DIR = ROOT / "data/etl"
if str(ETL_DIR) not in sys.path:
    sys.path.insert(0, str(ETL_DIR))


def _migrate_engine():
    host = os.environ.get("TEST_DB_HOST", os.environ.get("DB_HOST", "db_test"))
    port = os.environ.get("TEST_DB_PORT", os.environ.get("DB_PORT", "5432"))
    name = os.environ.get("DB_NAME", "ticketbus")
    pwd = os.environ["DB_MIGRATE_PASSWORD"]
    return create_engine(f"postgresql+psycopg://tb_migrate:{pwd}@{host}:{port}/{name}", future=True)


def test_db04_places_schema_index_and_idempotency():
    from sqlalchemy import create_engine

    # Dùng hàm chuẩn hóa của ETL trực tiếp nếu có; fallback check inline khi container không mount data/etl
    try:
        from normalize import normalize_search_text
    except ImportError:
        import re, unicodedata

        def normalize_search_text(value: str | None) -> str:
            if not value:
                return ""
            s = value.replace("đ", "d").replace("Đ", "d").lower()
            s = unicodedata.normalize("NFD", s)
            s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
            return re.sub(r"[^a-z0-9]+", " ", s).strip()

    assert normalize_search_text("Đường Điện Biên Phủ") == "duong dien bien phu"
    assert normalize_search_text("Chợ Bến Thành") == "cho ben thanh"
    assert normalize_search_text("Bệnh viện Chợ Rẫy") == "benh vien cho ray"

    eng = _migrate_engine()
    with eng.begin() as conn:
        exts = {
            r[0]
            for r in conn.execute(
                text("SELECT extname FROM pg_extension WHERE extname IN ('unaccent', 'pg_trgm')")
            ).all()
        }
        assert exts == {"unaccent", "pg_trgm"}

        idxs = {
            r[0]
            for r in conn.execute(
                text("SELECT indexname FROM pg_indexes WHERE tablename = 'places'")
            ).all()
        }
        assert "idx_places_name_search_trgm" in idxs
        assert "idx_places_address_search_trgm" in idxs

        # Nạp tập nhỏ giả lập 2 lần -> cùng số dòng (idempotent qua source_ref)
        sample = [
            ("test-db04-1", "Chợ Bến Thành", "Lê Lợi, Quận 1", "market", 10.7725, 106.6980, 0.95),
            ("test-db04-2", "Bệnh viện Chợ Rẫy", "201B Nguyễn Chí Thanh", "hospital", 10.7579, 106.6596, 0.92),
            ("test-db04-3", "Đường Điện Biên Phủ", "Quận Bình Thạnh", "street", 10.8005, 106.7112, 0.85),
        ]
        for _ in range(2):
            for ref, name, addr, cat, lat, lng, conf in sample:
                conn.execute(
                    text(
                        """
                        INSERT INTO places (
                            id, source, source_ref, name, name_search,
                            address, address_search, category, lat, lng, confidence, data_release
                        )
                        VALUES (
                            :id, 'TEST', :ref, :name, :ns, :addr, :as_, :cat, :lat, :lng, :conf, 'test'
                        )
                        ON CONFLICT (source_ref) DO UPDATE SET
                            name = EXCLUDED.name,
                            name_search = EXCLUDED.name_search
                        """
                    ),
                    {
                        "id": uuid.uuid5(uuid.NAMESPACE_DNS, ref),
                        "ref": ref,
                        "name": name,
                        "ns": normalize_search_text(name),
                        "addr": addr,
                        "as_": normalize_search_text(addr),
                        "cat": cat,
                        "lat": lat,
                        "lng": lng,
                        "conf": conf,
                    },
                )
        cnt = conn.execute(
            text("SELECT count(*) FROM places WHERE source = 'TEST'")
        ).scalar()
        assert cnt == 3

        # Tìm không dấu kể cả đ/Đ
        hits = conn.execute(
            text("SELECT source_ref FROM places WHERE source = 'TEST' AND name_search % :q"),
            {"q": normalize_search_text("dien bien phu")},
        ).scalars().all()
        assert "test-db04-3" in hits

        # EXPLAIN kiểm chỉ mục trigram dùng được
        conn.execute(text("SET LOCAL enable_seqscan = off"))
        plan = "\n".join(
            r[0]
            for r in conn.execute(
                text("EXPLAIN SELECT id FROM places WHERE name_search % 'cho ben thanh'")
            ).all()
        )
        assert "idx_places_name_search_trgm" in plan

        # Dọn dữ liệu thử
        conn.execute(text("DELETE FROM places WHERE source = 'TEST'"))


def test_db04_route_shapes_load_ten_directions():
    shapes_path = Path("/app/data/processed/route_shapes.json")
    if not shapes_path.exists():
        shapes_path = ROOT / "data/processed/route_shapes.json"
    data = json.loads(shapes_path.read_text(encoding="utf-8"))
    shapes = data["shapes"]
    assert len(shapes) == 10
    keys = {(s["ref"], s["direction"]) for s in shapes}
    assert len(keys) == 10
    for s in shapes:
        assert len(s["path"]) >= 10
        assert all(len(pt) == 2 for pt in s["path"])

    eng = _migrate_engine()
    with eng.begin() as conn:
        for s in shapes:
            rid = conn.execute(
                text("SELECT id FROM routes WHERE network = :net AND ref = :ref LIMIT 1"),
                {"net": s["network"], "ref": s["ref"]},
            ).scalar_one_or_none()
            if rid is None:
                rid = uuid.uuid5(uuid.NAMESPACE_DNS, f"db04-route-{s['ref']}")
                conn.execute(
                    text("INSERT INTO routes (id, network, ref, name) VALUES (:id, :net, :ref, :name) ON CONFLICT DO NOTHING"),
                    {"id": rid, "net": s["network"], "ref": s["ref"], "name": f"Tuyến {s['ref']}"},
                )
            conn.execute(
                text(
                    """
                    INSERT INTO route_shapes (route_id, direction, valid_from, path)
                    VALUES (:rid, :dir, :vf, CAST(:path AS jsonb))
                    ON CONFLICT (route_id, direction, valid_from) DO UPDATE SET path = EXCLUDED.path
                    """
                ),
                {"rid": rid, "dir": s["direction"], "vf": date(2025, 1, 1), "path": json.dumps(s["path"])},
            )
        count = conn.execute(text("SELECT count(*) FROM route_shapes")).scalar()
        assert count == 10


def _data_file(name: str) -> dict:
    path = Path("/app/data/processed") / name
    if not path.exists():
        path = ROOT / "data/processed" / name
    return json.loads(path.read_text(encoding="utf-8"))


def _meters(a, b) -> float:
    kx = 111_195.0 * math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 111_195.0, (a[1] - b[1]) * kx)


def test_db04_route_shapes_match_length_continuity_and_stop_order():
    """Đủ 10 đường: đúng độ dài, không đứt quãng, đi qua các trạm đúng thứ tự."""
    shapes = {(s["ref"], s["direction"]): s["path"] for s in _data_file("route_shapes.json")["shapes"]}
    failed = []
    for route in _data_file("seed_routes.json")["routes"]:
        key = (route["ref"], route["direction"])
        path = shapes[key]
        hops = [_meters(a, b) for a, b in zip(path, path[1:])]
        if abs(sum(hops) / 1000 - route["length_km"]) > 0.05 * route["length_km"]:
            failed.append((key, "dai", round(sum(hops) / 1000, 1)))
        if max(hops) > 1500:
            failed.append((key, "ho", round(max(hops))))
        # Chia nhỏ đường mỗi ~25 m rồi đi tới theo từng trạm: lùi lại thì không còn điểm đủ gần
        dense = [
            (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
            for a, b, hop in zip(path, path[1:], hops)
            for n in [max(1, int(hop // 25))]
            for i in range(n + 1)
        ]
        at = 0
        for seq, stop in enumerate(route["stops"], start=1):
            point = (stop["lat"], stop["lng"])
            found = next((i for i in range(at, len(dense)) if _meters(point, dense[i]) <= 300), None)
            if found is None:
                failed.append((key, "tram lui", seq))
                break
            # Lấy điểm sát nhất của lần đi qua này
            while found + 1 < len(dense) and _meters(point, dense[found + 1]) <= _meters(point, dense[found]):
                found += 1
            at = found
    assert not failed, failed


def test_db04_new_release_removes_vanished_places():
    from load_overture_places import upsert_places

    url = _migrate_engine().url.render_as_string(hide_password=False).replace("+psycopg", "")

    def row(ref: str, release: str) -> dict:
        return {
            "id": uuid.uuid5(uuid.NAMESPACE_DNS, ref), "source": "OVERTURE", "source_ref": ref, "name": ref,
            "name_search": ref, "address": None, "address_search": None, "category": None,
            "lat": 10.7, "lng": 106.6, "confidence": 0.9, "data_release": release,
        }

    def refs() -> set[str]:
        with _migrate_engine().begin() as conn:
            return set(conn.execute(text("SELECT source_ref FROM places WHERE source_ref LIKE 'rel-%'")).scalars())

    try:
        upsert_places(url, [row("rel-a", "r1"), row("rel-b", "r1")])
        upsert_places(url, [row("rel-a", "r2")])
        assert refs() == {"rel-a"}
        # File rỗng không được xóa gì
        upsert_places(url, [])
        assert refs() == {"rel-a"}
    finally:
        with _migrate_engine().begin() as conn:
            conn.execute(text("DELETE FROM places WHERE source_ref LIKE 'rel-%'"))


def test_db04_fetch_query_yields_loader_columns():
    from fetch_overture_places import build_query

    query = build_query(5)
    for column in ("id", "name", "category", "confidence", "address", "lat", "lng"):
        assert f"AS {column}" in query or f" {column}," in query
    assert "BETWEEN 106.35 AND 107.03" in query and "BETWEEN 10.35 AND 11.17" in query
    assert query.endswith("LIMIT 5")
