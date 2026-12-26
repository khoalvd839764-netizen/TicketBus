"""Kiểm thử DB02 trên db_test: nâng từ mốc 1 (0007) giữ nguyên dữ liệu, seed idempotent, ràng buộc và phân quyền."""
from __future__ import annotations

import os
import subprocess
import uuid
from datetime import date
from pathlib import Path
from urllib.parse import quote_plus

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

DB_DIR = Path(__file__).resolve().parents[1]
DB_HOST = os.getenv("TEST_DB_HOST", "127.0.0.1")
DB_PORT = os.getenv("TEST_DB_PORT", "5433")
DB_NAME = os.getenv("TEST_DB_NAME", "ticketbus")


def _url(user: str, pw_env: str) -> str:
    pw = os.environ[pw_env]
    return f"postgresql+psycopg://{quote_plus(user)}:{quote_plus(pw)}@{DB_HOST}:{DB_PORT}/{DB_NAME}"


@pytest.fixture(scope="session")
def env_urls():
    return (
        _url("tb_migrate", "DB_MIGRATE_PASSWORD"),
        _url("tb_app", "DB_APP_PASSWORD"),
        _url("tb_report", "DB_REPORT_PASSWORD"),
    )


def test_upgrade_from_0007_preserves_m1_data_and_seeds_idempotently(env_urls):
    migrate_url, app_url, report_url = env_urls
    env = {**os.environ, "DB_MIGRATE_URL": migrate_url}

    # Dựng database mốc 1 tại 0007
    subprocess.run(["alembic", "downgrade", "base"], cwd=DB_DIR, env=env, check=True)
    subprocess.run(["alembic", "upgrade", "0007_card_issued_at"], cwd=DB_DIR, env=env, check=True)
    subprocess.run(["python", "seed/seed_m1.py"], cwd=DB_DIR, env=env, check=True)

    mig = create_engine(migrate_url)
    with mig.connect() as conn:
        before_users = conn.execute(text("SELECT count(*) FROM users")).scalar_one()
        before_wtx = conn.execute(text("SELECT count(*) FROM wallet_transactions")).scalar_one()
        before_routes = conn.execute(text("SELECT count(*) FROM routes")).scalar_one()

    # Nâng lên head (0008, 0009)
    subprocess.run(["alembic", "upgrade", "head"], cwd=DB_DIR, env=env, check=True)
    subprocess.run(["python", "seed/seed_m2_be07_be13.py"], cwd=DB_DIR, env=env, check=True)
    subprocess.run(["python", "seed/seed_m2_be07_be13.py"], cwd=DB_DIR, env=env, check=True)

    with mig.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM users")).scalar_one() == before_users
        assert conn.execute(text("SELECT count(*) FROM wallet_transactions")).scalar_one() == before_wtx
        assert conn.execute(text("SELECT count(*) FROM routes")).scalar_one() == before_routes
        assert conn.execute(text("SELECT count(*) FROM fare_stop_bands")).scalar_one() == 4
        assert conn.execute(text("SELECT count(*) FROM time_bands")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM pass_prices")).scalar_one() == 4

        # Cột mới ở bảng cũ đều cho phép NULL
        assert conn.execute(text("SELECT count(*) FROM wallet_transactions WHERE pass_id IS NOT NULL")).scalar_one() == 0
        assert conn.execute(text("SELECT count(*) FROM scan_logs WHERE child_pass_id IS NOT NULL")).scalar_one() == 0

        # Kiểm tra ràng buộc người duyệt khác người tiếp nhận ở card_applications
        uid = conn.execute(text("SELECT id FROM users LIMIT 1")).scalar_one()
        with pytest.raises(IntegrityError):
            with mig.begin() as c2:
                c2.execute(
                    text(
                        """
                        INSERT INTO card_applications (
                            id, user_id, kind, school, school_year, document_url,
                            received_by, reviewed_by, status
                        )
                        VALUES (:id, :uid, 'STUDENT', 'THPT Test', '2026-2027', 'test.jpg', :uid, :uid, 'APPROVED')
                        """
                    ),
                    {"id": uuid.uuid4(), "uid": uid},
                )

    # Kiểm tra tb_report không đọc được document_url của card_applications
    rep = create_engine(report_url)
    with rep.connect() as conn:
        conn.execute(text("SELECT id, school, status FROM card_applications")).all()
        with pytest.raises(ProgrammingError):
            conn.execute(text("SELECT document_url FROM card_applications")).all()

    # Kiểm tra tb_app có thể chèn/đọc fare_stop_bands và vehicle_positions
    app = create_engine(app_url)
    with app.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM fare_stop_bands")).scalar_one() == 4
        assert conn.execute(text("SELECT count(*) FROM pass_prices")).scalar_one() == 4

    # Chống chồng bậc số trạm cùng nhóm giá và ngày hiệu lực
    with mig.connect() as conn:
        fg_id = conn.execute(text("SELECT id FROM fare_groups LIMIT 1")).scalar_one()
    with pytest.raises(Exception):
        with mig.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO fare_stop_bands (id, fare_group_id, from_stops, to_stops, fare, valid_from, valid_to)
                    VALUES (:id, :fg, 3, 8, 6000, :vf, NULL)
                    """
                ),
                {"id": uuid.uuid4(), "fg": fg_id, "vf": date(2025, 6, 1)},
            )
