#!/usr/bin/env python3
"""DB03: nạp 1.000.000 lượt quét vào cụm Docker riêng và đo EXPLAIN (ANALYZE, BUFFERS)."""
from __future__ import annotations

import os
import re
import sys
import time
import uuid

import psycopg

HOST = os.environ.get("DB_HOST", "db_test")
PORT = int(os.environ.get("DB_PORT", "5432"))
NAME = os.environ.get("DB_NAME", "ticketbus")
USER = os.environ.get("DB_USER", "tb_migrate")
PASSWORD = os.environ.get("DB_PASSWORD", os.environ.get("DB_MIGRATE_PASSWORD", ""))
TARGET_SCANS = int(os.environ.get("DB03_SCANS", "1000000"))

DSN = f"host={HOST} port={PORT} dbname={NAME} user={USER} password={PASSWORD}"


def seed_1m(conn: psycopg.Connection) -> tuple[str, str, str, str]:
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) FROM scan_logs")
        existing = int(cur.fetchone()[0])
        if existing >= TARGET_SCANS:
            cur.execute("SELECT id FROM wallets LIMIT 1")
            w_id = str(cur.fetchone()[0])
            cur.execute("SELECT user_id FROM wallets WHERE id = %s", (w_id,))
            u_id = str(cur.fetchone()[0])
            cur.execute("SELECT trip_id FROM scan_logs WHERE trip_id IS NOT NULL LIMIT 1")
            t_id = str(cur.fetchone()[0])
            cur.execute("SELECT shift_id FROM trips WHERE id = %s", (t_id,))
            sh_id = str(cur.fetchone()[0])
            print(f"[seed] Đã có {existing:,} dòng scan_logs, bỏ qua bước nạp.")
            return w_id, u_id, t_id, sh_id

        cur.execute("SELECT id FROM devices WHERE kind = 'POS' LIMIT 1")
        dev_id = cur.fetchone()[0]
        cur.execute("SELECT id, company_id FROM routes LIMIT 1")
        route_id, comp_id = cur.fetchone()
        if comp_id is None:
            cur.execute("SELECT id FROM transport_companies LIMIT 1")
            comp_id = cur.fetchone()[0]

        # Tạo 1.000 hành khách + ví mẫu
        print("[seed] Tạo 1.000 hành khách và ví...")
        cur.execute(
            """
            INSERT INTO users (id, phone, full_name, status)
            SELECT gen_random_uuid(), '0800' || lpad(g::text, 6, '0'), 'Bench User ' || g, 'ACTIVE'
            FROM generate_series(1, 1000) g
            ON CONFLICT (phone) DO NOTHING
            """
        )
        cur.execute(
            """
            INSERT INTO wallets (id, user_id, debt_balance)
            SELECT gen_random_uuid(), u.id, 0
            FROM users u
            WHERE u.phone LIKE '0800%'
            ON CONFLICT (user_id) DO NOTHING
            """
        )
        cur.execute("SELECT array_agg(u.id), array_agg(w.id) FROM users u JOIN wallets w ON w.user_id = u.id WHERE u.phone LIKE '0800%'")
        user_ids, wallet_ids = cur.fetchone()
        sample_user = str(user_ids[0])
        sample_wallet = str(wallet_ids[0])

        # Tạo 1 ca + 1 chuyến mẫu cho đối soát và kiểm trùng
        cur.execute("SELECT id FROM users WHERE phone LIKE '0800%' OFFSET 1 LIMIT 1")
        crew_id = cur.fetchone()[0]
        sa_id = uuid.uuid4()
        sh_id = uuid.uuid4()
        tr_id = uuid.uuid4()
        plate = f"51B-DB03{uuid.uuid4().hex[:3].upper()}"
        cur.execute(
            """
            INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status)
            VALUES (%s, %s, %s, %s, %s, CURRENT_DATE, 'CREW', 'ATTENDANT', TRUE, now() - interval '2 hours', now() + interval '6 hours', 'OPEN')
            """,
            (sa_id, crew_id, route_id, comp_id, plate),
        )
        cur.execute(
            """
            INSERT INTO shifts (id, device_id, user_id, company_id, route_id, vehicle_plate, status, opened_at, role, shift_assignment_id)
            VALUES (%s, %s, %s, %s, %s, %s, 'OPEN', now() - interval '2 hours', 'CREW', %s)
            """,
            (sh_id, dev_id, crew_id, comp_id, route_id, plate, sa_id),
        )
        cur.execute(
            "INSERT INTO trips (id, shift_id, direction, started_at) VALUES (%s, %s, 'OUT', now() - interval '1 hour')",
            (tr_id, sh_id),
        )

        # Nạp TARGET_SCANS theo lô 200.000
        batch = 200000
        t0 = time.perf_counter()
        left = TARGET_SCANS - existing
        done = 0
        while done < left:
            n = min(batch, left - done)
            cur.execute(
                """
                INSERT INTO scan_logs (
                    id, device_id, trip_id, user_id, method, tap, stop_seq, mode,
                    fare_charged, fare_rule_applied, pos_result, scanned_at, cap_fare, concession
                )
                SELECT
                    gen_random_uuid(),
                    %s,
                    %s,
                    (%s::uuid[])[1 + (g %% 1000)],
                    'QR',
                    'ON',
                    1 + (g %% 20),
                    'ONLINE',
                    7000,
                    'BASE_FARE',
                    'GREEN',
                    now() - ((g %% 86400) || ' seconds')::interval - ((g / 86400) || ' days')::interval,
                    7000,
                    'NONE'
                FROM generate_series(1, %s) g
                """,
                (dev_id, tr_id, user_ids, n),
            )
            done += n
            print(f"[seed] scan_logs: {existing + done:,}/{TARGET_SCANS:,} ({time.perf_counter() - t0:.1f}s)")

        # Nạp 200.000 wallet_transactions cho các ví mẫu
        cur.execute("SELECT COUNT(*) FROM wallet_transactions")
        if int(cur.fetchone()[0]) < 200000:
            cur.execute(
                """
                INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key, created_at)
                SELECT
                    gen_random_uuid(),
                    (%s::uuid[])[1 + (g %% 1000)],
                    'FARE',
                    -7000,
                    'db03-wt-' || g || '-' || gen_random_uuid()::text,
                    now() - ((g %% 86400) || ' seconds')::interval
                FROM generate_series(1, 200000) g
                """,
                (wallet_ids,),
            )
            print(f"[seed] wallet_transactions: +200,000 ({time.perf_counter() - t0:.1f}s)")

        cur.execute("ANALYZE scan_logs; ANALYZE wallet_transactions; ANALYZE blacklist;")
        conn.commit()
        return sample_wallet, sample_user, str(tr_id), str(sh_id)


def measure(conn: psycopg.Connection, label: str, sql: str, params: tuple) -> float:
    with conn.cursor() as cur:
        cur.execute(f"EXPLAIN (ANALYZE, BUFFERS) {sql}", params)
        plan = "\n".join(r[0] for r in cur.fetchall())
    m = re.search(r"Execution Time:\s*([0-9.]+)\s*ms", plan)
    exec_ms = float(m.group(1)) if m else -1.0
    first_line = plan.splitlines()[0] if plan else ""
    print(f"  {label:<38} {exec_ms:>9.2f} ms | {first_line[:70]}")
    return exec_ms


def main() -> None:
    tag = sys.argv[1] if len(sys.argv) > 1 else "RUN"
    with psycopg.connect(DSN, autocommit=False) as conn:
        w_id, u_id, t_id, sh_id = seed_1m(conn)
        print(f"\n=== DB03 BENCHMARK [{tag}] ({TARGET_SCANS:,} scan_logs) ===")
        measure(
            conn,
            "1. So du vi (SUM wallet_tx)",
            "SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE wallet_id = %s",
            (w_id,),
        )
        measure(
            conn,
            "2. Luot trung trong chuyen",
            "SELECT 1 FROM scan_logs WHERE trip_id = %s AND user_id = %s AND tap = 'ON' LIMIT 1",
            (t_id, u_id),
        )
        measure(
            conn,
            "3. Kiem blacklist (target_id)",
            "SELECT 1 FROM blacklist WHERE target_type = 'CARD' AND target_id = %s AND removed_at IS NULL LIMIT 1",
            (u_id,),
        )
        measure(
            conn,
            "4. Lich su khach (LIMIT 20)",
            "SELECT id, scanned_at, fare_charged FROM scan_logs WHERE user_id = %s ORDER BY scanned_at DESC LIMIT 20",
            (u_id,),
        )
        measure(
            conn,
            "5. Doi soat theo ca",
            "SELECT COUNT(*), COALESCE(SUM(sl.fare_charged), 0) FROM scan_logs sl JOIN trips t ON t.id = sl.trip_id WHERE t.shift_id = %s",
            (sh_id,),
        )
        measure(
            conn,
            "6. v_ride_fares (20 luot gan nhat)",
            "SELECT v.scan_log_id, v.fare, v.complaint_refunded FROM scan_logs sl JOIN v_ride_fares v ON v.scan_log_id = sl.id WHERE sl.user_id = %s ORDER BY sl.scanned_at DESC LIMIT 20",
            (u_id,),
        )
        measure(
            conn,
            "7. recalc_week_scans query",
            "SELECT sl.id, sl.scanned_at, v.fare, v.complaint_refunded FROM scan_logs sl JOIN v_ride_fares v ON v.scan_log_id = sl.id WHERE sl.user_id = %s AND sl.tap = 'ON' AND sl.pos_result = 'GREEN' AND sl.method IN ('QR', 'NFC') AND sl.scanned_at >= now() - interval '7 days' ORDER BY sl.scanned_at ASC, sl.id ASC",
            (u_id,),
        )


if __name__ == "__main__":
    main()
