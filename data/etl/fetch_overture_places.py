"""Tải địa điểm Overture trong khu vực TP.HCM và làm phẳng thành parquet cho load_overture_places.py."""
from __future__ import annotations

import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RELEASE = "2026-12-16.0"
SOURCE = "s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*"
# Khớp phạm vi phục vụ của BE15
LNG_MIN, LNG_MAX, LAT_MIN, LAT_MAX = 106.35, 107.03, 10.35, 11.17


def build_query(limit: int | None = None) -> str:
    """Tham số: nguồn parquet. Cột ra đúng những cột script nạp cần."""
    query = f"""
        SELECT id,
               names.primary AS name,
               basic_category AS category,
               confidence,
               addresses[1].freeform AS address,
               (bbox.ymin + bbox.ymax) / 2 AS lat,
               (bbox.xmin + bbox.xmax) / 2 AS lng
        FROM read_parquet(?, hive_partitioning = 1)
        WHERE bbox.xmin BETWEEN {LNG_MIN} AND {LNG_MAX}
          AND bbox.ymin BETWEEN {LAT_MIN} AND {LAT_MAX}
    """
    return query if limit is None else f"{query} LIMIT {int(limit)}"


def main() -> None:
    import duckdb

    parser = argparse.ArgumentParser(description="Tải Overture Places khu vực TP.HCM.")
    parser.add_argument("--release", default=DEFAULT_RELEASE)
    parser.add_argument("--source", help="nguồn parquet khác (mặc định: S3 công khai của Overture)")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--limit", type=int, help="chỉ lấy vài dòng để thử")
    args = parser.parse_args()

    source = args.source or SOURCE.format(release=args.release)
    out = args.out or ROOT / f"data/raw/overture/hcm_places_{args.release}.parquet"
    out.parent.mkdir(parents=True, exist_ok=True)

    con = duckdb.connect()
    if source.startswith("s3://"):
        # Bucket công khai, không cần tài khoản
        con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region = 'us-west-2'")
    # Ghi file tạm rồi đổi tên, tải dở không đè bản đang có
    tmp = out.with_name(out.name + ".part")
    target = str(tmp).replace("'", "''")
    con.execute(f"COPY ({build_query(args.limit)}) TO '{target}' (FORMAT parquet)", [source])
    count = con.execute("SELECT count(*) FROM read_parquet(?)", [str(tmp)]).fetchone()[0]
    if count == 0:
        tmp.unlink()
        raise SystemExit("Không lấy được địa điểm nào, không ghi file.")
    tmp.replace(out)
    print(f"Đã ghi {count} địa điểm vào {out}")


if __name__ == "__main__":
    main()
