"""Lọc và nạp Overture Places (data/raw/overture/*.parquet) vào bảng places, chạy lại idempotent."""
from __future__ import annotations

import argparse
import math
import os
import sys
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Any

from normalize import normalize_search_text

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PARQUET = ROOT / "data/raw/overture/hcm_places_2026-12-16.0.parquet"
NAMESPACE = uuid.UUID("6b9c8e2a-1d44-4f6a-8c3e-0e7b5a11f404")

# Loại địa điểm "nơi chính" ưu tiên giữ khi gộp trùng trong 100 m
PRIMARY_CATEGORIES = {
    "market",
    "hospital",
    "university",
    "college",
    "school",
    "park",
    "shopping_mall",
    "train_station",
    "bus_station",
    "airport",
    "stadium",
    "museum",
    "temple",
    "church",
    "pagoda",
    "landmark",
    "tourist_attraction",
    "library",
    "post_office",
}


def approx_dist_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    dx = (lng2 - lng1) * 111_320.0 * math.cos(math.radians((lat1 + lat2) / 2.0))
    dy = (lat2 - lat1) * 111_320.0
    return math.hypot(dx, dy)


def dedup_places(rows: list[dict[str, Any]], radius_m: float = 100.0) -> list[dict[str, Any]]:
    """Gộp mục trùng tên không dấu trong khoảng ~100 m, ưu tiên nơi chính rồi độ tin cậy cao hơn."""
    ranked = sorted(
        rows,
        key=lambda r: (
            1 if (r.get("category") or "") in PRIMARY_CATEGORIES else 0,
            float(r.get("confidence") or 0.0),
            1 if r.get("address") else 0,
            r["source_ref"],
        ),
        reverse=True,
    )
    by_name: dict[str, list[tuple[float, float]]] = defaultdict(list)
    kept: list[dict[str, Any]] = []
    for r in ranked:
        key = r["name_search"]
        if not key:
            continue
        lat, lng = float(r["lat"]), float(r["lng"])
        if any(approx_dist_m(lat, lng, plat, plng) <= radius_m for plat, plng in by_name[key]):
            continue
        by_name[key].append((lat, lng))
        kept.append(r)
    return kept


def load_rows_from_parquet(parquet_path: Path, release: str, min_confidence: float) -> list[dict[str, Any]]:
    import duckdb

    con = duckdb.connect()
    raw = con.execute(
        """
        SELECT id, name, category, confidence, address, lat, lng
        FROM read_parquet(?)
        WHERE name IS NOT NULL
          AND confidence IS NOT NULL
          AND confidence >= ?
          AND lat BETWEEN -90 AND 90
          AND lng BETWEEN -180 AND 180
        """,
        [str(parquet_path), min_confidence],
    ).fetchall()
    rows: list[dict[str, Any]] = []
    for sid, name, category, confidence, address, lat, lng in raw:
        name_clean = str(name).strip()
        if not name_clean:
            continue
        addr_clean = str(address).strip() if address else None
        rows.append(
            {
                "id": uuid.uuid5(NAMESPACE, f"OVERTURE:{sid}"),
                "source": "OVERTURE",
                "source_ref": str(sid),
                "name": name_clean,
                "name_search": normalize_search_text(name_clean),
                "address": addr_clean,
                "address_search": normalize_search_text(addr_clean) if addr_clean else None,
                "category": str(category).strip() if category else None,
                "lat": float(lat),
                "lng": float(lng),
                "confidence": float(confidence),
                "data_release": release,
            }
        )
    return dedup_places(rows)


def upsert_places(db_url: str, rows: list[dict[str, Any]], batch_size: int = 2000) -> int:
    import psycopg

    sql = """
        INSERT INTO places (
            id, source, source_ref, name, name_search,
            address, address_search, category, lat, lng, confidence, data_release
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (source_ref) DO UPDATE SET
            name = EXCLUDED.name,
            name_search = EXCLUDED.name_search,
            address = EXCLUDED.address,
            address_search = EXCLUDED.address_search,
            category = EXCLUDED.category,
            lat = EXCLUDED.lat,
            lng = EXCLUDED.lng,
            confidence = EXCLUDED.confidence,
            data_release = EXCLUDED.data_release
    """
    total = 0
    with psycopg.connect(db_url, autocommit=False) as conn:
        with conn.cursor() as cur:
            for i in range(0, len(rows), batch_size):
                batch = rows[i : i + batch_size]
                params = [
                    (
                        r["id"],
                        r["source"],
                        r["source_ref"],
                        r["name"],
                        r["name_search"],
                        r["address"],
                        r["address_search"],
                        r["category"],
                        r["lat"],
                        r["lng"],
                        r["confidence"],
                        r["data_release"],
                    )
                    for r in batch
                ]
                cur.executemany(sql, params)
                total += len(batch)
            # Cùng giao dịch: bỏ địa điểm không còn trong bản phát hành vừa nạp. File rỗng thì giữ nguyên.
            if rows:
                cur.execute(
                    "DELETE FROM places WHERE source = 'OVERTURE' AND data_release IS DISTINCT FROM %s",
                    (rows[0]["data_release"],),
                )
            conn.commit()
    return total


def main() -> None:
    parser = argparse.ArgumentParser(description="Nạp Overture Places vào bảng places.")
    parser.add_argument("--parquet", type=Path, default=DEFAULT_PARQUET)
    parser.add_argument("--release", default="2026-12-16.0")
    parser.add_argument("--min-confidence", type=float, default=0.4)
    parser.add_argument("--db-url", default=os.environ.get("DATABASE_URL"))
    args = parser.parse_args()

    if not args.parquet.exists():
        print(f"Không tìm thấy file parquet: {args.parquet}", file=sys.stderr)
        sys.exit(1)
    if not args.db_url:
        host = os.environ.get("DB_HOST", "127.0.0.1")
        port = os.environ.get("DB_PORT", "5432")
        name = os.environ.get("DB_NAME", "ticketbus")
        user = os.environ.get("DB_USER", "tb_migrate")
        pwd = os.environ.get("DB_MIGRATE_PASSWORD", "")
        args.db_url = f"postgresql://{user}:{pwd}@{host}:{port}/{name}"

    rows = load_rows_from_parquet(args.parquet, args.release, args.min_confidence)
    count = upsert_places(args.db_url, rows)
    print(f"Đã nạp/cập nhật {count} địa điểm (release={args.release}, min_confidence={args.min_confidence}).")


if __name__ == "__main__":
    main()
