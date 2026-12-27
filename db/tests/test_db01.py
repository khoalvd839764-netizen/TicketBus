"""Kiểm thử DB01 trên db_test (RAM): migration nâng/hạ, 26 bảng, seed idempotent, quyền tb_app/tb_report, ràng buộc."""
from __future__ import annotations

import os
import subprocess
import uuid
from datetime import date, datetime, timedelta, timezone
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
    migrate_url = _url("tb_migrate", "DB_MIGRATE_PASSWORD")
    app_url = _url("tb_app", "DB_APP_PASSWORD")
    report_url = _url("tb_report", "DB_REPORT_PASSWORD")
    return migrate_url, app_url, report_url


@pytest.fixture(scope="session", autouse=True)
def migrate_and_seed(env_urls):
    migrate_url, _, _ = env_urls
    env = {**os.environ, "DB_MIGRATE_URL": migrate_url}
    subprocess.run(["alembic", "upgrade", "head"], cwd=DB_DIR, env=env, check=True)
    subprocess.run(["python", "seed/seed_m1.py"], cwd=DB_DIR, env=env, check=True)
    # Chạy seed lần 2 để chắc chắn idempotent
    subprocess.run(["python", "seed/seed_m1.py"], cwd=DB_DIR, env=env, check=True)


EXPECTED_TABLES = {
    "transport_companies", "users", "user_roles", "devices", "sessions",
    "otp_challenges", "notifications", "audit_logs", "device_challenges",
    "wallets", "wallet_transactions", "payment_orders", "physical_cards",
    "fare_groups", "fare_group_prices", "fare_policies",
    "routes", "route_versions", "stops", "route_stops",
    "shift_assignments", "shifts", "trips", "scan_logs", "pos_events", "blacklist", "review_flags",
}


def test_seed_counts_and_idempotency(env_urls):
    migrate_url, _, _ = env_urls
    engine = create_engine(migrate_url)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM routes")).scalar_one() == 5
        assert conn.execute(text("SELECT count(*) FROM stops")).scalar_one() == 445
        assert conn.execute(text("SELECT count(*) FROM route_stops")).scalar_one() == 585
        assert conn.execute(text("SELECT count(*) FROM transport_companies WHERE status='ACTIVE'")).scalar_one() == 2
        assert conn.execute(text("SELECT count(*) FROM user_roles WHERE role='ADMIN'")).scalar_one() == 2
        assert conn.execute(text("SELECT count(*) FROM user_roles WHERE role='MANAGER' AND scope='CENTER_OPS'")).scalar_one() == 2
        assert conn.execute(text("SELECT count(*) FROM user_roles WHERE role='MANAGER' AND scope='CENTER_CARE'")).scalar_one() == 2
        center_roles = {
            r[0]: set(r[1])
            for r in conn.execute(
                text(
                    "SELECT u.username, array_agg(ur.scope) FROM users u "
                    "JOIN user_roles ur ON ur.user_id = u.id "
                    "WHERE u.username IN ('ql.trungtam', 'ql.khaithac', 'ql.khachhang') "
                    "GROUP BY u.username"
                )
            )
        }
        assert center_roles == {
            "ql.trungtam": {"CENTER_OPS", "CENTER_CARE"},
            "ql.khaithac": {"CENTER_OPS"},
            "ql.khachhang": {"CENTER_CARE"},
        }
        assert conn.execute(text("SELECT count(*) FROM user_roles WHERE role='MANAGER' AND scope='COMPANY'")).scalar_one() == 4
        assert conn.execute(text("SELECT count(*) FROM fare_group_prices")).scalar_one() == 2
        assert conn.execute(text("SELECT count(*) FROM physical_cards WHERE status='LOCKED'")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM devices WHERE status='PENDING' AND kind='POS'")).scalar_one() == 1
        assert (
            conn.execute(
                text(
                    "SELECT count(*) FROM users u JOIN user_roles ur ON ur.user_id = u.id "
                    "WHERE ur.role = 'PASSENGER' AND u.ekyc_verified = FALSE"
                )
            ).scalar_one()
            == 1
        )
        assert conn.execute(text("SELECT count(*) FROM wallets WHERE debt_balance > 0")).scalar_one() == 1

        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        work_dates = {r[0] for r in conn.execute(text("SELECT work_date FROM shift_assignments"))}
        assert work_dates == {today_vn}


def test_exact_26_tables_and_deferred_columns_absent(env_urls):
    migrate_url, _, _ = env_urls
    env = {**os.environ, "DB_MIGRATE_URL": migrate_url}
    # Danh sách bảng này là của mốc 1: kiểm ở revision 0007, xong trả lại head
    subprocess.run(["alembic", "downgrade", "0007_card_issued_at"], cwd=DB_DIR, env=env, check=True)
    engine = create_engine(migrate_url)
    with engine.connect() as conn:
        tables = {
            r[0] for r in conn.execute(
                text("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'alembic_version'")
            )
        }
        assert tables == EXPECTED_TABLES

        def cols(table: str) -> set[str]:
            return {
                r[0] for r in conn.execute(
                    text("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=:t"),
                    {"t": table},
                )
            }

        assert "complaint_id" not in cols("wallet_transactions")
        assert "pass_id" not in cols("wallet_transactions")
        assert "planned_trip_id" not in cols("trips")
        assert "child_pass_id" not in cols("scan_logs")
    engine.dispose()
    subprocess.run(["alembic", "upgrade", "head"], cwd=DB_DIR, env=env, check=True)


def test_app_role_permissions_and_append_only(env_urls):
    migrate_url, app_url, _ = env_urls
    mig = create_engine(migrate_url)
    app = create_engine(app_url)

    with mig.connect() as conn:
        dev_id = conn.execute(text("SELECT id FROM devices LIMIT 1")).scalar_one()
        wallet_id = conn.execute(text("SELECT id FROM wallets LIMIT 1")).scalar_one()

    scan_id = uuid.uuid4()
    scan_off_id = uuid.uuid4()
    wtx_id = uuid.uuid4()

    with app.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO scan_logs (id, device_id, device_seq, tap, method, scanned_at, mode) "
                "VALUES (:id, :dev, 1, 'ON', 'QR', now(), 'ONLINE')"
            ),
            {"id": scan_id, "dev": dev_id},
        )
        conn.execute(
            text(
                "INSERT INTO scan_logs (id, device_id, device_seq, tap, method, scanned_at, mode) "
                "VALUES (:id, :dev, 2, 'OFF', 'APP_GPS', now(), 'ONLINE')"
            ),
            {"id": scan_off_id, "dev": dev_id},
        )
        # Ngoại lệ theo cột: tb_app được sửa matched_on_id
        conn.execute(
            text("UPDATE scan_logs SET matched_on_id = :on_id WHERE id = :off_id"),
            {"on_id": scan_id, "off_id": scan_off_id},
        )
        conn.execute(
            text(
                "INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key) "
                "VALUES (:id, :wid, 'TOPUP', 10000, :idem)"
            ),
            {"id": wtx_id, "wid": wallet_id, "idem": f"test:{wtx_id}"},
        )

    # Chèn trùng ID lượt quét bị từ chối
    with pytest.raises(IntegrityError):
        with app.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO scan_logs (id, device_id, device_seq, tap, method, scanned_at, mode) "
                    "VALUES (:id, :dev, 3, 'ON', 'QR', now(), 'ONLINE')"
                ),
                {"id": scan_id, "dev": dev_id},
            )

    # tb_app không được sửa cột khác của scan_logs hoặc xóa
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("UPDATE scan_logs SET fare_charged = 1000 WHERE id = :id"), {"id": scan_id})
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("DELETE FROM scan_logs WHERE id = :id"), {"id": scan_id})

    # tb_app không được sửa/xóa wallet_transactions và audit_logs
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("UPDATE wallet_transactions SET amount = 0 WHERE id = :id"), {"id": wtx_id})
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("DELETE FROM wallet_transactions WHERE id = :id"), {"id": wtx_id})
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("DELETE FROM audit_logs"))


def test_report_role_column_and_table_restrictions(env_urls):
    _, _, report_url = env_urls
    rep = create_engine(report_url)

    with rep.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM routes")).scalar_one() == 5
        assert conn.execute(text("SELECT count(phone) FROM users")).scalar_one() > 0
        assert conn.execute(text("SELECT count(kind) FROM devices")).scalar_one() > 0

    for forbidden_sql in [
        "SELECT * FROM sessions",
        "SELECT * FROM otp_challenges",
        "SELECT password_hash FROM users",
        "SELECT hmac_key_enc FROM devices",
    ]:
        with pytest.raises(ProgrammingError):
            with rep.connect() as conn:
                conn.execute(text(forbidden_sql))


def test_multi_column_constraints(env_urls):
    migrate_url, _, _ = env_urls
    mig = create_engine(migrate_url)

    with mig.connect() as conn:
        u1, u2 = [r[0] for r in conn.execute(text("SELECT id FROM users LIMIT 2"))]
        fg_id = conn.execute(text("SELECT id FROM fare_groups LIMIT 1")).scalar_one()
        sa_id = conn.execute(text("SELECT id FROM shift_assignments LIMIT 1")).scalar_one()
        dev_id = conn.execute(text("SELECT id FROM devices LIMIT 1")).scalar_one()
        company_id = conn.execute(text("SELECT id FROM transport_companies LIMIT 1")).scalar_one()

    # approved_by == created_by bị từ chối
    with pytest.raises(IntegrityError):
        with mig.begin() as conn:
            uid = uuid.uuid4()
            conn.execute(
                text(
                    "INSERT INTO users (id, phone, status, created_by, approved_by) "
                    "VALUES (:id, :ph, 'ACTIVE', :u, :u)"
                ),
                {"id": uid, "ph": f"099{uid.int % 10_000_000:07d}", "u": u1},
            )

    # received_by == user_id bị từ chối
    with pytest.raises(IntegrityError):
        with mig.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO shifts (id, user_id, device_id, role, company_id, opened_at, shift_assignment_id, received_by, status) "
                    "VALUES (:id, :u, :d, 'CREW', :c, now(), :sa, :u, 'CLOSED')"
                ),
                {"id": uuid.uuid4(), "u": u1, "d": dev_id, "c": company_id, "sa": sa_id},
            )

    # resolved_by == received_by bị từ chối
    with pytest.raises(IntegrityError):
        with mig.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO shifts (id, user_id, device_id, role, company_id, opened_at, shift_assignment_id, received_by, resolved_by, status) "
                    "VALUES (:id, :u1, :d, 'CREW', :c, now(), :sa, :u2, :u2, 'DISCREPANCY')"
                ),
                {"id": uuid.uuid4(), "u1": u1, "u2": u2, "d": dev_id, "c": company_id, "sa": sa_id},
            )

    # Chồng khoảng ngày ở fare_group_prices bị từ chối
    with pytest.raises(Exception):
        with mig.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to) "
                    "VALUES (:id, :fg, 8000, :vf, NULL)"
                ),
                {"id": uuid.uuid4(), "fg": fg_id, "vf": date(2026, 8, 1)},
            )


def test_0003_dedupes_old_pos_keys(env_urls):
    """Database đang chạy có thể đã có hai dòng cùng khóa: 0003 phải nâng được và chỉ giữ một dòng."""
    migrate_url, _, _ = env_urls
    env = {**os.environ, "DB_MIGRATE_URL": migrate_url}
    mig = create_engine(migrate_url)
    key, old, new = uuid.uuid4().bytes, uuid.uuid4(), uuid.uuid4()
    subprocess.run(["alembic", "downgrade", "0002_be01_devices_and_challenges"], cwd=DB_DIR, env=env, check=True)
    with mig.begin() as conn:
        for device_id, age in ((old, 2), (new, 1)):
            conn.execute(
                text(
                    "INSERT INTO devices (id, kind, status, public_key, enrolled_at) "
                    "VALUES (:id, 'POS', 'PENDING', :k, now() - make_interval(days => :age))"
                ),
                {"id": device_id, "k": key, "age": age},
            )
    subprocess.run(["alembic", "upgrade", "head"], cwd=DB_DIR, env=env, check=True)
    with mig.connect() as conn:
        rows = dict(conn.execute(text("SELECT id, status FROM devices WHERE public_key = :k"), {"k": key}).all())
    assert rows == {old: "REVOKED", new: "PENDING"}
    with pytest.raises(IntegrityError):
        with mig.begin() as conn:
            conn.execute(
                text("INSERT INTO devices (id, kind, status, public_key) VALUES (:id, 'POS', 'PENDING', :k)"),
                {"id": uuid.uuid4(), "k": key},
            )


def test_downgrade_and_reupgrade(env_urls):
    migrate_url, _, _ = env_urls
    env = {**os.environ, "DB_MIGRATE_URL": migrate_url}
    subprocess.run(["alembic", "downgrade", "base"], cwd=DB_DIR, env=env, check=True)
    subprocess.run(["alembic", "upgrade", "head"], cwd=DB_DIR, env=env, check=True)
    subprocess.run(["python", "seed/seed_m1.py"], cwd=DB_DIR, env=env, check=True)


def test_0035_pay_bonus_and_adjustments_permissions_and_constraints(env_urls):
    migrate_url, app_url, _ = env_urls
    mig = create_engine(migrate_url)
    app = create_engine(app_url)
    with mig.connect() as conn:
        company_id = conn.execute(text("SELECT id FROM transport_companies LIMIT 1")).scalar_one()
        u1, u2 = [r[0] for r in conn.execute(text("SELECT id FROM users LIMIT 2"))]

    rule_id = uuid.uuid4()
    adj_id = uuid.uuid4()
    with app.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO pay_bonus_rules (id, company_id, duty, metric, threshold, amount, valid_from, created_by) "
                "VALUES (:id, :c, 'ATTENDANT', 'TRIPS', 200, 4000, '2026-12-01', :u)"
            ),
            {"id": rule_id, "c": company_id, "u": u1},
        )
        # Chỉ được UPDATE valid_to trên pay_bonus_rules
        conn.execute(text("UPDATE pay_bonus_rules SET valid_to = '2026-12-31' WHERE id = :id"), {"id": rule_id})
        conn.execute(
            text(
                "INSERT INTO pay_adjustments (id, company_id, user_id, month, kind, amount, reason, created_by) "
                "VALUES (:id, :c, :u2, '2026-12-01', 'ALLOWANCE', 300000, 'Phu cap', :u1)"
            ),
            {"id": adj_id, "c": company_id, "u1": u1, "u2": u2},
        )
        # Được UPDATE cột duyệt/hủy
        conn.execute(
            text("UPDATE pay_adjustments SET status = 'APPROVED', reviewed_by = :u2, reviewed_at = now() WHERE id = :id"),
            {"id": adj_id, "u2": u2},
        )

    # tb_app không được DELETE hay UPDATE cột số tiền/người tạo
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("DELETE FROM pay_bonus_rules WHERE id = :id"), {"id": rule_id})
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("UPDATE pay_bonus_rules SET amount = 1 WHERE id = :id"), {"id": rule_id})
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("DELETE FROM pay_adjustments WHERE id = :id"), {"id": adj_id})
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("UPDATE pay_adjustments SET amount = 999 WHERE id = :id"), {"id": adj_id})

    # Ràng buộc hai người và dấu số tiền
    with pytest.raises(IntegrityError):
        with app.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO pay_adjustments (id, company_id, user_id, month, kind, amount, reason, created_by, reviewed_by) "
                    "VALUES (:id, :c, :u2, '2026-12-01', 'BONUS', 100000, 'Thuong', :u1, :u1)"
                ),
                {"id": uuid.uuid4(), "c": company_id, "u1": u1, "u2": u2},
            )
    with pytest.raises(IntegrityError):
        with app.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO pay_adjustments (id, company_id, user_id, month, kind, amount, reason, created_by) "
                    "VALUES (:id, :c, :u2, '2026-12-01', 'CORRECTION', -100000, 'Tru', :u1)"
                ),
                {"id": uuid.uuid4(), "c": company_id, "u1": u1, "u2": u2},
            )
    with pytest.raises(IntegrityError):
        with app.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO pay_adjustments (id, company_id, user_id, month, kind, amount, reason, created_by) "
                    "VALUES (:id, :c, :u2, '2026-12-01', 'ALLOWANCE', -100000, 'Am', :u1)"
                ),
                {"id": uuid.uuid4(), "c": company_id, "u1": u1, "u2": u2},
            )
    mig.dispose()
    app.dispose()


def test_0036_ops_referrals_and_review_flag_columns(env_urls):
    migrate_url, app_url, report_url = env_urls
    mig = create_engine(migrate_url)
    app = create_engine(app_url)
    rep = create_engine(report_url)
    with mig.connect() as conn:
        u1, u2 = [r[0] for r in conn.execute(text("SELECT id FROM users LIMIT 2"))]
        route_id = conn.execute(text("SELECT id FROM routes LIMIT 1")).scalar_one()

    comp_id = uuid.uuid4()
    ref_id = uuid.uuid4()
    with app.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO complaints (id, user_id, channel, reason, status) "
                "VALUES (:id, :u, 'APP', 'WRONG_FARE', 'OPEN')"
            ),
            {"id": comp_id, "u": u1},
        )
        conn.execute(
            text(
                "INSERT INTO ops_referrals (id, complaint_id, route_id, kind, note, created_by) "
                "VALUES (:id, :c, :r, 'FARE', 'Kiểm tra bảng giá tuyến', :u)"
            ),
            {"id": ref_id, "c": comp_id, "r": route_id, "u": u1},
        )

    # Mỗi khiếu nại tối đa một dòng OPEN
    with pytest.raises(IntegrityError):
        with app.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO ops_referrals (id, complaint_id, route_id, kind, note, created_by) "
                    "VALUES (:id, :c, :r, 'STOP', 'Trùng dòng OPEN', :u)"
                ),
                {"id": uuid.uuid4(), "c": comp_id, "r": route_id, "u": u1},
            )

    # tb_app không được DELETE hay sửa note/kind
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("DELETE FROM ops_referrals WHERE id = :id"), {"id": ref_id})
    with pytest.raises(ProgrammingError):
        with app.begin() as conn:
            conn.execute(text("UPDATE ops_referrals SET note = 'Sửa' WHERE id = :id"), {"id": ref_id})

    # Trả lời hợp lệ + tb_report đọc được
    with app.begin() as conn:
        conn.execute(
            text(
                "UPDATE ops_referrals SET status = 'ANSWERED', answer = 'Giá đúng', "
                "answered_by = :u, answered_at = now() WHERE id = :id"
            ),
            {"id": ref_id, "u": u2},
        )
    with rep.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM ops_referrals WHERE id = :id"), {"id": ref_id}).scalar_one() == 1
        assert conn.execute(text("SELECT count(review_flag_id) FROM support_tickets")).scalar_one() >= 0
        assert conn.execute(text("SELECT count(company_seen_at) FROM review_flags")).scalar_one() >= 0

    mig.dispose()
    app.dispose()
    rep.dispose()
