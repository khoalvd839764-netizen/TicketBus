"""Seed Mốc 4 (DB04): tham số JOURNEY_* và 10 đường tuyến mẫu (route_shapes). KHÔNG chứa dữ liệu Overture."""
from __future__ import annotations

import json
import os
import sys
import uuid
from datetime import date
from pathlib import Path

from sqlalchemy import create_engine, text

SEED_NAMESPACE = uuid.UUID("c1b7b57a-4988-460a-a2a0-41fb0ea8c033")
VALID_FROM = date(2025, 1, 1)


def det_id(*parts: str) -> uuid.UUID:
    return uuid.uuid5(SEED_NAMESPACE, ":".join(parts))


def resolve_shapes_path() -> Path:
    candidates = [
        Path("/app/data/processed/route_shapes.json"),
        Path(__file__).resolve().parents[2] / "data/processed/route_shapes.json",
    ]
    for p in candidates:
        if p.exists():
            return p
    raise FileNotFoundError("Không tìm thấy data/processed/route_shapes.json")


def db_url() -> str:
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    host = os.environ.get("DB_HOST", "db")
    port = os.environ.get("DB_PORT", "5432")
    name = os.environ.get("DB_NAME", "ticketbus")
    pwd = os.environ["DB_MIGRATE_PASSWORD"]
    return f"postgresql+psycopg://tb_migrate:{pwd}@{host}:{port}/{name}"


def seed_m4_journey(engine) -> None:
    policies = [
        ("JOURNEY_WALK_MAX_M", "700"),
        ("JOURNEY_TRANSFER_WALK_M", "300"),
        ("JOURNEY_WALK_KMH", "4.5"),
        ("JOURNEY_BUS_KMH", "18"),
        ("JOURNEY_WAIT_MIN", "10"),
        ("JOURNEY_TRANSFER_PENALTY_MIN", "10"),
        ("PICKUP_TTL_MIN", "15"),
        ("PICKUP_SHOW_STOPS", "5"),
        ("PICKUP_RADIUS_M", "100"),
        ("PICKUP_MAX_PER_HOUR", "6"),
    ]
    shapes_data = json.loads(resolve_shapes_path().read_text(encoding="utf-8"))

    with engine.begin() as conn:
        for key, value in policies:
            exists = conn.execute(
                text("SELECT 1 FROM fare_policies WHERE key = :k LIMIT 1"),
                {"k": key},
            ).scalar()
            if not exists:
                conn.execute(
                    text(
                        """
                        INSERT INTO fare_policies (id, key, value, valid_from, valid_to)
                        VALUES (:id, :k, :v, :vf, NULL)
                        ON CONFLICT (id) DO NOTHING
                        """
                    ),
                    {"id": det_id("policy", key), "k": key, "v": value, "vf": VALID_FROM},
                )

        loaded = 0
        for shape in shapes_data.get("shapes", []):
            route_id = conn.execute(
                text("SELECT id FROM routes WHERE network = :net AND ref = :ref LIMIT 1"),
                {"net": shape["network"], "ref": shape["ref"]},
            ).scalar_one_or_none()
            if route_id is None:
                continue
            conn.execute(
                text(
                    """
                    INSERT INTO route_shapes (route_id, direction, valid_from, valid_to, path)
                    VALUES (:rid, :dir, :vf, NULL, CAST(:path AS jsonb))
                    ON CONFLICT (route_id, direction, valid_from) DO UPDATE
                    SET path = EXCLUDED.path
                    """
                ),
                {
                    "rid": route_id,
                    "dir": shape["direction"],
                    "vf": VALID_FROM,
                    "path": json.dumps(shape["path"]),
                },
            )
            loaded += 1
        print(f"seed_m4_journey: đã đảm bảo {len(policies)} tham số JOURNEY_* và {loaded} đường tuyến.")


def main() -> None:
    try:
        engine = create_engine(db_url(), future=True)
        seed_m4_journey(engine)
    except Exception as exc:
        print(f"seed_m4_journey error: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
