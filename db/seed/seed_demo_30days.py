"""Nạp dữ liệu mẫu vận hành 30 ngày gần nhất (idempotent, 1 giao dịch, chỉ chạy ở dev/demo).

Chạy qua: bash scripts/tb.sh load-demo
Hoặc trực tiếp: APP_ENV=dev SEED_STAFF_PASSWORD=... python seed/seed_demo_30days.py
"""
from __future__ import annotations

import os
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

# Đảm bảo import được các module cùng thư mục dù chạy từ thư mục nào
_SEED_DIR = Path(__file__).resolve().parent
if str(_SEED_DIR) not in sys.path:
    sys.path.insert(0, str(_SEED_DIR))

from argon2 import PasswordHasher
from sqlalchemy import create_engine, text

from demo_30days_common import (
    VN_TZ,
    check_allowed_env,
    get_database_url,
    new_rng,
    resolve_cccd_hash_key,
)
from demo_30days_ops import setup_world
from demo_30days_support import generate_support_data
from demo_30days_traffic import generate_traffic

SUMMARY_TABLES = (
    "transport_companies",
    "users",
    "vehicles",
    "devices",
    "physical_cards",
    "child_passes",
    "passes",
    "shift_assignments",
    "shifts",
    "trips",
    "trip_occupancy",
    "scan_logs",
    "pos_events",
    "payment_orders",
    "wallet_transactions",
    "bank_deposits",
    "bank_deposit_voids",
    "complaints",
    "ops_referrals",
    "service_feedback",
    "trip_ratings",
    "review_flags",
    "incidents",
    "support_tickets",
    "support_ticket_messages",
    "record_attachments",
    "staff_absences",
    "card_applications",
    "change_requests",
    "pay_bonus_rules",
    "pay_adjustments",
    "notifications",
    "audit_logs",
    "login_attempts",
)


def seed_demo_30days() -> dict[str, int]:
    check_allowed_env()

    staff_password = os.getenv("SEED_STAFF_PASSWORD", "")
    if not staff_password:
        raise RuntimeError(
            "Thiếu SEED_STAFF_PASSWORD trong môi trường. Không tự sinh hay in mật khẩu ra màn hình."
        )

    t0 = time.monotonic()
    engine = create_engine(get_database_url(), future=True)
    staff_pw_hash = PasswordHasher().hash(staff_password)
    cccd_key = resolve_cccd_hash_key()
    uploads_dir = os.getenv("UPLOADS_DIR") or None
    now = datetime.now(VN_TZ).replace(microsecond=0)
    today = now.date()
    rng = new_rng()

    # Một giao dịch duy nhất: có lỗi ở bất kỳ bước nào sẽ rollback toàn bộ
    with engine.begin() as conn:
        world = setup_world(
            conn,
            staff_pw_hash=staff_pw_hash,
            cccd_key=cccd_key,
            today=today,
            now=now,
            uploads_dir=uploads_dir,
        )
        traffic = generate_traffic(conn, world, rng, uploads_dir=uploads_dir)
        generate_support_data(conn, world, traffic, rng, uploads_dir=uploads_dir)

        row_counts: dict[str, int] = {}
        for tbl in SUMMARY_TABLES:
            row_counts[tbl] = int(conn.execute(text(f"SELECT COUNT(*) FROM {tbl}")).scalar_one())

    elapsed = time.monotonic() - t0
    mode_note = "đã có sẵn, giữ nguyên không trùng" if traffic.skipped_already_seeded else "đã nạp mới"
    print(f"seed_demo_30days hoàn tất ({mode_note}) trong {elapsed:.2f}s (ngày gốc: {today.isoformat()}).")
    print("Số dòng hiện có:")
    for tbl, cnt in row_counts.items():
        print(f"  {tbl:<28} {cnt:>8}")
    return row_counts


if __name__ == "__main__":
    seed_demo_30days()
