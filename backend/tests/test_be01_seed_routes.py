"""So API tuyến công khai với data/processed/seed_routes.json, nạp bằng chính script seed."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote_plus

import pytest
from fastapi.testclient import TestClient

from app.main import app

HERE = Path(__file__).resolve()


def _find(relative: str) -> Path:
    # Trong container: /app/<relative>; trên máy: gốc repo
    for base in HERE.parents[1:3]:
        if (base / relative).exists():
            return base / relative
    raise FileNotFoundError(f"Không thấy {relative}; bash scripts/tb.sh test gắn sẵn thư mục này.")


@pytest.fixture(scope="module")
def seeded() -> dict:
    host = os.getenv("DB_HOST", "127.0.0.1")
    port = os.getenv("DB_PORT", "5432")
    name = os.getenv("DB_NAME", "ticketbus")
    password = quote_plus(os.environ["DB_MIGRATE_PASSWORD"])
    env = {**os.environ, "DB_MIGRATE_URL": f"postgresql+psycopg://tb_migrate:{password}@{host}:{port}/{name}"}
    subprocess.run([sys.executable, str(_find("db/seed/seed_m1.py"))], env=env, check=True, capture_output=True)
    return json.loads(_find("data/processed/seed_routes.json").read_text(encoding="utf-8"))


def test_seed_routes_match_stop_by_stop(seeded) -> None:
    client = TestClient(app)
    by_ref = {r["ref"]: r for r in client.get("/api/v1/passenger/public/routes").json()["items"]}
    expected: dict[str, dict[str, list]] = {}
    for entry in seeded["routes"]:
        expected.setdefault(entry["ref"], {})[entry["direction"]] = entry["stops"]
    assert len(expected) == 5
    # Trạm dùng chung giữa các tuyến lấy tên, tọa độ của lần gặp đầu (seed gộp theo osm_id)
    stops: dict[int, dict] = {}
    for entry in seeded["routes"]:
        for s in entry["stops"]:
            stops.setdefault(s["osm_id"], s)

    for ref, directions in expected.items():
        detail = client.get(f"/api/v1/passenger/public/routes/{by_ref[ref]['id']}").json()
        assert [d["direction"] for d in detail["directions"]] == [d for d in ("OUT", "BACK") if d in directions]
        for block in detail["directions"]:
            want = [
                (s["seq"], stops[s["osm_id"]]["name"], stops[s["osm_id"]]["lat"], stops[s["osm_id"]]["lng"])
                for s in sorted(directions[block["direction"]], key=lambda s: s["seq"])
            ]
            got = [(s["seq"], s["name"], s["lat"], s["lng"]) for s in block["stops"]]
            assert got == want, f"tuyến {ref} chiều {block['direction']}"
            assert (block["from"], block["to"]) == (want[0][1], want[-1][1])
        assert detail["exit_methods"] == (["APP", "READER"] if ref == "150" else [])
        assert detail["fare_mode"] == ("STOP_COUNT" if ref == "150" else "FLAT")
