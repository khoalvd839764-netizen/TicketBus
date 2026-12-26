"""Seed DB02 phần BE09 & BE10: lịch chạy, đơn giá lương, hợp đồng, tuyến hợp đồng và xe cho dữ liệu Mốc 1 (idempotent)."""
from __future__ import annotations

import json
import os
import uuid
from datetime import date, time

import psycopg

NS = uuid.UUID("a3f7b8e1-2d4c-4c8f-9b1e-0a1b2c3d4e5f")


def uid(name: str) -> uuid.UUID:
    return uuid.uuid5(NS, name)


def connect() -> psycopg.Connection:
    return psycopg.connect(
        host=os.environ.get("DB_HOST", "localhost"),
        port=int(os.environ.get("DB_PORT", "5432")),
        dbname=os.environ.get("DB_NAME", "ticketbus"),
        user="tb_migrate",
        password=os.environ["DB_MIGRATE_PASSWORD"],
    )


def seed() -> None:
    with connect() as conn, conn.cursor() as cur:
        # 1. Hợp đồng & tuyến hợp đồng cho mọi đơn vị có tuyến từ seed Mốc 1
        cur.execute("SELECT id, name FROM transport_companies")
        companies = cur.fetchall()
        for cid, _name in companies:
            c_id = uid(f"contract-m1-{cid}")
            c_no = f"HD-M1-{str(cid)[:8]}"
            cur.execute(
                """
                INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on)
                VALUES (%s, %s, %s, 'ORDER', 'QD-M1-SEED', %s, %s)
                ON CONFLICT (contract_no) DO NOTHING
                """,
                (c_id, cid, c_no, date(2025, 1, 1), date(2029, 12, 31)),
            )
            cur.execute("SELECT id FROM company_contracts WHERE contract_no = %s", (c_no,))
            actual_cid = cur.fetchone()[0]

            cur.execute("SELECT id FROM routes WHERE company_id = %s", (cid,))
            for (rid,) in cur.fetchall():
                cur.execute(
                    """
                    SELECT 1 FROM contract_routes
                    WHERE route_id = %s
                      AND daterange(valid_from, valid_to, '[]') && daterange(%s, %s, '[]')
                    LIMIT 1
                    """,
                    (rid, date(2025, 1, 1), date(2029, 12, 31)),
                )
                if not cur.fetchone():
                    cur.execute(
                        """
                        INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT DO NOTHING
                        """,
                        (actual_cid, rid, date(2025, 1, 1), date(2029, 12, 31)),
                    )

            # Đơn giá lương mặc định
            for duty, unit, rate in [("DRIVER", "TRIP", 80000), ("ATTENDANT", "TRIP", 55000), ("CASHIER", "HOUR", 45000)]:
                pr_id = uid(f"payrate-{cid}-{duty}")
                cur.execute(
                    """
                    INSERT INTO pay_rates (id, company_id, duty, unit, rate, valid_from)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO NOTHING
                    """,
                    (pr_id, cid, duty, unit, rate, date(2025, 1, 1)),
                )

        # 2. Xe mặc định cho các biển số từ shift_assignments và 2 xe mẫu mỗi đơn vị
        cur.execute(
            "SELECT DISTINCT company_id, vehicle_plate FROM shift_assignments "
            "WHERE vehicle_plate IS NOT NULL AND btrim(vehicle_plate) <> ''"
        )
        for cid, plate in cur.fetchall():
            cur.execute(
                """
                INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status)
                VALUES (%s, %s, %s, 45, %s, %s, 'ACTIVE')
                ON CONFLICT (plate) DO NOTHING
                """,
                (uid(f"veh-{plate}"), cid, plate, f"PH-{plate}", date(2029, 12, 31)),
            )

        # 3. Lịch chạy mẫu cho các tuyến seed
        cur.execute("SELECT id, ref FROM routes WHERE ref IN ('01', '19', '150')")
        for rid, ref in cur.fetchall():
            for day_type, hw in [("WEEKDAY", 20), ("SATURDAY", 25), ("SUNDAY_HOLIDAY", 30)]:
                for direction in ("OUT", "BACK"):
                    tt_id = uid(f"tt-{ref}-{day_type}-{direction}")
                    rules = {"first_time": "05:30", "last_time": "20:30", "headway_min": hw, "duration_min": 50}
                    cur.execute(
                        """
                        INSERT INTO timetables (id, route_id, direction, day_type, mode, headway_rules, valid_from)
                        VALUES (%s, %s, %s, %s, 'HEADWAY', %s::jsonb, %s)
                        ON CONFLICT (id) DO NOTHING
                        """,
                        (tt_id, rid, direction, day_type, json.dumps(rules), date(2025, 1, 1)),
                    )
                    # Sinh planned_trips nếu chưa có
                    cur.execute("SELECT COUNT(*) FROM planned_trips WHERE timetable_id = %s", (tt_id,))
                    if cur.fetchone()[0] == 0:
                        m = 5 * 60 + 30
                        while m <= 20 * 60 + 30:
                            dep = time(m // 60, m % 60)
                            arr_m = (m + 50) % (24 * 60)
                            arr = time(arr_m // 60, arr_m % 60)
                            cur.execute(
                                """
                                INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time)
                                VALUES (%s, %s, %s, %s)
                                ON CONFLICT (id) DO NOTHING
                                """,
                                (uid(f"pt-{tt_id}-{m}"), tt_id, dep, arr),
                            )
                            m += hw

        conn.commit()
    print("Seed DB02 (BE09 & BE10) hoàn tất.")


if __name__ == "__main__":
    seed()
