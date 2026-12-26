"""Nạp dữ liệu mẫu DB02 cho BE07 & BE13 (idempotent, chạy lại không tạo trùng).

Không ghi mật khẩu hay dữ liệu nhạy cảm.
"""
from __future__ import annotations

import os
import uuid
from datetime import date, time
from urllib.parse import quote_plus

from sqlalchemy import create_engine, text

NAMESPACE = uuid.UUID("a3f7e810-4b92-4c11-9d2a-77e01c2d0002")


def det_id(*parts: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, "|".join(parts))


def get_database_url() -> str:
    explicit_url = os.getenv("DB_MIGRATE_URL")
    if explicit_url:
        return explicit_url
    host = os.getenv("DB_HOST", "db")
    port = os.getenv("DB_PORT", "5432")
    db_name = os.getenv("DB_NAME", "ticketbus")
    user = os.getenv("DB_MIGRATE_USER", "tb_migrate")
    password = os.environ.get("DB_MIGRATE_PASSWORD")
    if not password:
        raise RuntimeError("Thiếu DB_MIGRATE_URL hoặc DB_MIGRATE_PASSWORD để chạy seed.")
    return f"postgresql+psycopg://{quote_plus(user)}:{quote_plus(password)}@{host}:{port}/{db_name}"


def seed_m2_be07_be13() -> None:
    engine = create_engine(get_database_url(), future=True)
    with engine.begin() as conn:
        fg_id = conn.execute(
            text("SELECT id FROM fare_groups WHERE name = :name"),
            {"name": "Nội thành TP.HCM"},
        ).scalar_one_or_none()
        if fg_id is None:
            raise RuntimeError("Chưa có dữ liệu nhóm giá từ seed_m1.py")

        # 1. Bậc giá số trạm cho nhóm Nội thành TP.HCM (phục vụ tuyến 150)
        bands = [
            ("b1", 1, 5, 5000),
            ("b2", 6, 15, 7000),
            ("b3", 16, 25, 10000),
            ("b4", 26, None, 15000),
        ]
        for key, from_s, to_s, fare in bands:
            bid = det_id("stop_band", "noi-thanh", key)
            conn.execute(
                text(
                    """
                    INSERT INTO fare_stop_bands (id, fare_group_id, from_stops, to_stops, fare, valid_from, valid_to)
                    VALUES (:id, :fg_id, :from_s, :to_s, :fare, :vf, NULL)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "id": bid,
                    "fg_id": fg_id,
                    "from_s": from_s,
                    "to_s": to_s,
                    "fare": fare,
                    "vf": date(2025, 1, 1),
                },
            )

        # 2. Khung giờ thấp điểm (-20%)
        time_bands = [
            ("midday", time(9, 0), time(16, 0), 20),
        ]
        for key, st, et, pct in time_bands:
            tid = det_id("time_band", key)
            conn.execute(
                text(
                    """
                    INSERT INTO time_bands (id, start_time, end_time, discount_percent, valid_from, valid_to)
                    VALUES (:id, :st, :et, :pct, :vf, NULL)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {"id": tid, "st": st, "et": et, "pct": pct, "vf": date(2025, 1, 1)},
            )

        # 3. Bảng giá vé kỳ
        pass_prices = [
            ("day", "DAY", None, 20000),
            ("week", "WEEK", None, 90000),
            ("month_route", "MONTH_ROUTE", fg_id, 150000),
            ("month_all", "MONTH_ALL", None, 300000),
        ]
        for key, kind, p_fg_id, price in pass_prices:
            pid = det_id("pass_price", key)
            conn.execute(
                text(
                    """
                    INSERT INTO pass_prices (id, kind, fare_group_id, price, valid_from, valid_to)
                    VALUES (:id, :kind, :fg_id, :price, :vf, NULL)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {"id": pid, "kind": kind, "fg_id": p_fg_id, "price": price, "vf": date(2025, 1, 1)},
            )

        # 4. Bổ sung các chính sách còn thiếu của BE07 / BE13
        extra_policies = [
            ("CHILD_QR_ENABLED", "true"),
            ("CHILD_DAILY_LIMIT", "4"),
            ("CHILD_NO_BALANCE_ACTION", "ALLOW_DEBT"),
            ("EXIT_SECOND_MEASURE_S", "30"),
            ("EXIT_COUNTDOWN_S", "35"),
            ("EXIT_LEAVE_DISTANCE_M", "100"),
            ("EXIT_POLL_INTERVAL_S", "15"),
            ("EXIT_BUS_VISIT_WINDOW_MIN", "15"),
            ("EXIT_BUS_STALE_SECONDS", "60"),
            ("VEHICLE_POS_RETENTION_DAYS", "35"),
            ("POS_GPS_INTERVAL_S", "15"),
            ("EXIT_MATCH_HOURS", "3"),
            ("EXIT_SIGNAL_TTL_S", "60"),
            ("STOP_MISMATCH_THRESHOLD", "3"),
            ("OFFLINE_EXIT_MAX_HOURS", "24"),
            ("STUDENT_EXPIRE_REMIND_DAYS", "14"),
            ("CHILD_EXPIRE_REMIND_DAYS", "30"),
            ("COMPANION_MAX_CHILDREN", "4"),
            ("MANUAL_HIGH_MIN_SCANS", "20"),
            ("MANUAL_HIGH_PERCENT", "30"),
        ]
        for key, value in extra_policies:
            existing = conn.execute(
                text("SELECT 1 FROM fare_policies WHERE key = :key LIMIT 1"),
                {"key": key},
            ).scalar()
            if not existing:
                conn.execute(
                    text(
                        """
                        INSERT INTO fare_policies (id, key, value, valid_from, valid_to)
                        VALUES (:id, :key, :value, :vf, NULL)
                        ON CONFLICT (id) DO NOTHING
                        """
                    ),
                    {"id": det_id("policy", key), "key": key, "value": value, "vf": date(2025, 1, 1)},
                )

        # 5. Một hồ sơ HSSV mẫu (nếu có hành khách mẫu từ seed_m1)
        passenger_id = conn.execute(
            text(
                """
                SELECT u.id FROM users u
                JOIN user_roles ur ON ur.user_id = u.id
                WHERE ur.role = 'PASSENGER' AND u.status = 'ACTIVE'
                ORDER BY u.created_at ASC
                LIMIT 1
                """
            )
        ).scalar_one_or_none()
        if passenger_id is not None:
            app_id = det_id("card_application", "sample_student_1")
            conn.execute(
                text(
                    """
                    INSERT INTO card_applications (
                        id, user_id, kind, school, school_year, document_url, status
                    )
                    VALUES (
                        :id, :uid, 'STUDENT', 'Đại học Bách Khoa TP.HCM', '2026-2027',
                        'seed/applications/sample-student.jpg', 'SUBMITTED'
                    )
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {"id": app_id, "uid": passenger_id},
            )


if __name__ == "__main__":
    seed_m2_be07_be13()
    print("Seed DB02 (BE07 & BE13) hoàn tất.")
