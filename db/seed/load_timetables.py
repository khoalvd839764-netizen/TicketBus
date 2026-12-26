"""Nạp lịch chạy THAM KHẢO từ bộ dữ liệu mittohoa/toidi-data (không phải lịch chính thức).

File `data/raw/toidi/hcm-transit.json.gz` không commit (bản quyền thuộc đơn vị công bố). Tải:
https://github.com/mittohoa/toidi-data/releases (đã thử bản data-20260927-2251).
Chạy: bash scripts/tb.sh load-timetables [--dry-run]

Tuyến được ghép theo số hiệu, chiều ghép theo trạm đầu và cuối; tuyến không khớp bị bỏ qua và liệt kê ra.
Lịch cũ được đóng lại từ hôm trước (không xóa). Chạy lại cùng file không tạo trùng.
"""
from __future__ import annotations

import gzip
import json
import math
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from load_timetables_core import departures, rules_for
from seed_m2_be09_be10 import connect

DATA = Path(__file__).resolve().parents[2] / "data" / "raw" / "toidi" / "hcm-transit.json.gz"
NS = uuid.UUID("c2d9a0f4-6a55-4f0e-9a43-2f1a7f0b9d61")
NETWORK = "Xe buýt Thành phố Hồ Chí Minh"
MAX_END_GAP_M = 3000  # tổng lệch trạm đầu và trạm cuối
# Thứ đại diện trong chuỗi 7 ngày (thứ Hai đứng đầu); ngày lễ dùng lịch Chủ nhật
DAY_TYPES = (("WEEKDAY", 2), ("SATURDAY", 5), ("SUNDAY_HOLIDAY", 6))


def dist_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    x = (b[1] - a[1]) * 111_320 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(x, (b[0] - a[0]) * 111_320)


def match_directions(route: dict, stops: list, ends: dict) -> dict[str, dict]:
    """Chiều trong database -> mẫu lộ trình gần nhất (theo trạm đầu và cuối)."""
    best: dict[str, tuple[float, dict]] = {}
    for p in route["patterns"]:
        first, last = (tuple(stops[p["stops"][i]][2:4]) for i in (0, -1))
        score, direction = min((dist_m(first, a) + dist_m(last, b), d) for d, (a, b) in ends.items())
        if score <= MAX_END_GAP_M and (direction not in best or score < best[direction][0]):
            best[direction] = (score, p)
    return {d: p for d, (_, p) in best.items()}


def main() -> None:
    dry = "--dry-run" in sys.argv
    if not DATA.is_file():
        sys.exit(f"Không thấy {DATA}, xem cách tải ở đầu file này.")
    data = json.loads(gzip.decompress(DATA.read_bytes()))
    by_ref = {r["no"]: r for r in data["routes"]}
    today = datetime.now(timezone(timedelta(hours=7))).date()

    with connect() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT r.id, r.ref, rs.direction,
                   array_agg(s.lat ORDER BY rs.seq), array_agg(s.lng ORDER BY rs.seq)
            FROM routes r
            JOIN route_stops rs ON rs.route_id = r.id AND rs.valid_from <= %s
                 AND (rs.valid_to IS NULL OR rs.valid_to >= %s)
            JOIN stops s ON s.id = rs.stop_id
            WHERE r.network = %s
            GROUP BY r.id, r.ref, rs.direction
            """,
            (today, today, NETWORK),
        )
        routes: dict[tuple, dict] = {}
        for rid, ref, direction, lats, lngs in cur.fetchall():
            routes.setdefault((rid, ref), {})[direction] = ((lats[0], lngs[0]), (lats[-1], lngs[-1]))

        no_data, no_match, partial, loaded = [], [], [], set()
        tables = trips = 0
        for (rid, ref), ends in sorted(routes.items(), key=lambda x: x[0][1]):
            src = by_ref.get(ref)
            if not src:
                no_data.append(ref)
                continue
            matched = match_directions(src, data["stops"], ends)
            if not matched:
                no_match.append(ref)
                continue
            if len(matched) < len(ends):
                partial.append(ref)
            for direction, pattern in matched.items():
                duration = max(1, round(pattern["t"][-1] / 60))
                for day_type, weekday in DAY_TYPES:
                    deps = departures(pattern["sched"], weekday)
                    if not deps:
                        continue
                    tt_id = uuid.uuid5(NS, f"{rid}-{direction}-{day_type}-{data['updated']}")
                    cur.execute(
                        "SELECT 1 FROM timetables WHERE id = %s OR (route_id = %s AND direction = %s"
                        " AND day_type = %s AND valid_from >= %s)",
                        (tt_id, rid, direction, day_type, today),
                    )
                    if cur.fetchone():
                        continue  # đã nạp, hoặc đã có lịch mới hơn do người dùng soạn
                    mode, rules = rules_for(pattern["sched"], weekday, deps)
                    rules |= {"duration_min": duration, "source": f"toidi-data {data['updated']} (tham khảo)"}
                    cur.execute(
                        "UPDATE timetables SET valid_to = %s WHERE route_id = %s AND direction = %s AND day_type = %s"
                        " AND (valid_to IS NULL OR valid_to >= %s)",
                        (today - timedelta(days=1), rid, direction, day_type, today),
                    )
                    cur.execute(
                        "INSERT INTO timetables (id, route_id, direction, day_type, mode, headway_rules, valid_from)"
                        " VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)",
                        (tt_id, rid, direction, day_type, mode, json.dumps(rules, ensure_ascii=False), today),
                    )
                    cur.executemany(
                        "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) VALUES (%s, %s, %s, %s)",
                        [(uuid.uuid4(), tt_id, clock(m), clock(m + duration)) for m in deps],
                    )
                    tables += 1
                    trips += len(deps)
                    loaded.add(ref)
        if dry:
            conn.rollback()

    print(f"{'CHẠY THỬ, không ghi. ' if dry else ''}Tuyến được nạp: {len(loaded)}/{len(routes)}; "
          f"bảng lịch: {tables}; chuyến: {trips}")
    print(f"Không có trong dữ liệu ({len(no_data)}): {' '.join(no_data)}")
    print(f"Cùng số nhưng trạm đầu cuối lệch xa ({len(no_match)}): {' '.join(no_match)}")
    print(f"Chỉ khớp một chiều ({len(partial)}): {' '.join(partial)}")


def clock(minutes: int) -> str:
    return f"{minutes // 60 % 24:02d}:{minutes % 60:02d}"


if __name__ == "__main__":
    main()
