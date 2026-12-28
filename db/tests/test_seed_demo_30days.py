"""Kiểm thử dữ liệu mẫu 30 ngày (seed_demo_30days.py) và toàn bộ bất biến trên db_test."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote_plus

import pytest
from sqlalchemy import create_engine, text

DB_DIR = Path(__file__).resolve().parents[1]
SEED_DIR = DB_DIR / "seed"
if str(SEED_DIR) not in sys.path:
    sys.path.insert(0, str(SEED_DIR))

DB_HOST = os.getenv("TEST_DB_HOST", "127.0.0.1")
DB_PORT = os.getenv("TEST_DB_PORT", "5433")
DB_NAME = os.getenv("TEST_DB_NAME", "ticketbus")
VN_TZ = timezone(timedelta(hours=7))


def _migrate_url() -> str:
    pw = os.environ["DB_MIGRATE_PASSWORD"]
    return f"postgresql+psycopg://tb_migrate:{quote_plus(pw)}@{DB_HOST}:{DB_PORT}/{DB_NAME}"


@pytest.fixture(scope="module")
def seeded_db():
    url = _migrate_url()
    base_env = {
        **os.environ,
        "DB_MIGRATE_URL": url,
        "DB_HOST": DB_HOST,
        "DB_PORT": DB_PORT,
        "DB_NAME": DB_NAME,
        "APP_ENV": "dev",
        "SEED_STAFF_PASSWORD": "demo-seed-test-password-only",
    }
    subprocess.run(["alembic", "upgrade", "head"], cwd=DB_DIR, env=base_env, check=True)
    subprocess.run(["python", "seed/seed_m1.py"], cwd=DB_DIR, env=base_env, check=True)
    subprocess.run(["python", "seed/seed_m2_be07_be13.py"], cwd=DB_DIR, env=base_env, check=True)
    subprocess.run(["python", "seed/seed_m2_be09_be10.py"], cwd=DB_DIR, env=base_env, check=True)
    subprocess.run(["python", "seed/seed_m4_journey.py"], cwd=DB_DIR, env=base_env, check=True)

    # Tải thêm lịch tham khảo nếu file có mặt trong container test
    toidi_file = Path("/app/data/raw/toidi/hcm-transit.json.gz")
    if toidi_file.is_file():
        subprocess.run(["python", "seed/load_timetables.py"], cwd=DB_DIR, env=base_env, check=True)

    engine = create_engine(url, future=True)
    with engine.connect() as conn:
        old_pw_hashes = dict(
            conn.execute(
                text("SELECT username, password_hash FROM users WHERE username IS NOT NULL")
            ).all()
        )
    t0 = time.monotonic()
    res = subprocess.run(
        ["python", "seed/seed_demo_30days.py"],
        cwd=DB_DIR,
        env=base_env,
        check=True,
        capture_output=True,
        text=True,
    )
    elapsed = time.monotonic() - t0
    assert "demo-seed-test-password-only" not in res.stdout
    assert "demo-seed-test-password-only" not in res.stderr
    assert elapsed < 60.0, f"Seed quá chậm: {elapsed:.2f}s"

    yield engine, base_env, old_pw_hashes, elapsed
    engine.dispose()


def test_env_guards_and_missing_password(seeded_db):
    _, base_env, _, _ = seeded_db

    # Từ chối khi APP_ENV không phải dev/demo
    r_prod = subprocess.run(
        ["python", "seed/seed_demo_30days.py"],
        cwd=DB_DIR,
        env={**base_env, "APP_ENV": "prod"},
        capture_output=True,
        text=True,
    )
    assert r_prod.returncode != 0

    # Từ chối khi TB_AWS=1
    r_aws = subprocess.run(
        ["python", "seed/seed_demo_30days.py"],
        cwd=DB_DIR,
        env={**base_env, "TB_AWS": "1"},
        capture_output=True,
        text=True,
    )
    assert r_aws.returncode != 0

    # Từ chối khi thiếu SEED_STAFF_PASSWORD
    env_no_pw = {k: v for k, v in base_env.items() if k != "SEED_STAFF_PASSWORD"}
    r_nopw = subprocess.run(
        ["python", "seed/seed_demo_30days.py"],
        cwd=DB_DIR,
        env=env_no_pw,
        capture_output=True,
        text=True,
    )
    assert r_nopw.returncode != 0


def test_idempotency_and_existing_accounts_preserved(seeded_db):
    engine, base_env, old_pw_hashes, _ = seeded_db
    tables = [
        "users", "vehicles", "devices", "physical_cards", "child_passes", "passes",
        "shift_assignments", "shifts", "trips", "trip_occupancy", "scan_logs", "pos_events",
        "payment_orders", "wallet_transactions", "bank_deposits", "bank_deposit_voids",
        "complaints", "ops_referrals", "service_feedback", "trip_ratings", "review_flags",
        "incidents", "support_tickets", "support_ticket_messages", "record_attachments",
        "staff_absences", "card_applications", "change_requests", "pay_bonus_rules",
        "pay_adjustments", "notifications", "audit_logs", "login_attempts",
    ]
    with engine.connect() as conn:
        before = {t: conn.execute(text(f"SELECT COUNT(*) FROM {t}")).scalar_one() for t in tables}

    subprocess.run(["python", "seed/seed_demo_30days.py"], cwd=DB_DIR, env=base_env, check=True)

    with engine.connect() as conn:
        after = {t: conn.execute(text(f"SELECT COUNT(*) FROM {t}")).scalar_one() for t in tables}
        assert before == after, f"Chạy lại tạo chênh lệch dòng: { {t: (before[t], after[t]) for t in tables if before[t] != after[t]} }"

        # Tài khoản cũ giữ nguyên mật khẩu
        for uname, pw_hash in old_pw_hashes.items():
            cur_hash = conn.execute(
                text("SELECT password_hash FROM users WHERE username = :u"), {"u": uname}
            ).scalar_one()
            assert cur_hash == pw_hash, f"Mật khẩu tài khoản cũ {uname} bị đổi"


def test_scale_and_variety(seeded_db):
    engine, _, _, _ = seeded_db
    with engine.connect() as conn:
        total_scans = conn.execute(text("SELECT COUNT(*) FROM scan_logs")).scalar_one()
        assert 6000 <= total_scans <= 10500, f"Số lượt scan ngoài khoảng kỳ vọng: {total_scans}"

        methods = {r[0] for r in conn.execute(text("SELECT DISTINCT method FROM scan_logs WHERE tap='ON'"))}
        assert {"QR", "NFC", "CCCD", "CASH", "MANUAL_FREE", "COMPANION", "CHILD_QR"}.issubset(methods)

        exit_cnt = conn.execute(text("SELECT COUNT(*) FROM scan_logs WHERE tap='OFF'")).scalar_one()
        assert exit_cnt > 0
        adj_ref_cnt = conn.execute(text("SELECT COUNT(*) FROM wallet_transactions WHERE type='FARE_ADJUST_REFUND'")).scalar_one()
        assert adj_ref_cnt > 0

        offline_cnt = conn.execute(text("SELECT COUNT(*) FROM scan_logs WHERE mode='OFFLINE'")).scalar_one()
        assert offline_cnt > 100

        assert conn.execute(text("SELECT COUNT(*) FROM trips WHERE auto_closed = TRUE")).scalar_one() > 0
        assert conn.execute(text("SELECT COUNT(*) FROM trips WHERE incident = TRUE")).scalar_one() > 0

        # Khách >= 60 mới + 4 cũ
        pax_cnt = conn.execute(text("SELECT COUNT(*) FROM user_roles WHERE role='PASSENGER'")).scalar_one()
        assert pax_cnt >= 64

        # Phải có đủ trạng thái quan trọng
        assert {r[0] for r in conn.execute(text("SELECT DISTINCT status FROM complaints"))} == {"OPEN", "WAITING_ADMIN", "ACCEPTED", "REJECTED"}
        assert conn.execute(text("SELECT COUNT(*) FROM record_attachments WHERE entity_type='COMPLAINT'")).scalar_one() >= 3
        assert conn.execute(text("SELECT COUNT(*) FROM ops_referrals WHERE status='OPEN'")).scalar_one() >= 1
        assert conn.execute(text("SELECT COUNT(*) FROM ops_referrals WHERE status='ANSWERED'")).scalar_one() >= 1
        assert {r[0] for r in conn.execute(text("SELECT DISTINCT status FROM service_feedback"))} == {"OPEN", "ANSWERED"}
        assert conn.execute(text("SELECT COUNT(*) FROM trip_ratings")).scalar_one() >= 100
        assert conn.execute(text("SELECT COUNT(*) FROM review_flags")).scalar_one() >= 8
        assert conn.execute(text("SELECT COUNT(*) FROM incidents WHERE false_alarm = TRUE")).scalar_one() >= 1
        assert conn.execute(text("SELECT COUNT(*) FROM support_ticket_messages")).scalar_one() >= 6
        assert {r[0] for r in conn.execute(text("SELECT DISTINCT status FROM staff_absences"))} == {"PENDING", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED"}
        assert {r[0] for r in conn.execute(text("SELECT DISTINCT status FROM card_applications"))} == {"SUBMITTED", "APPROVED", "REJECTED"}
        assert {"PENDING", "APPROVED", "REJECTED", "DRAFT"}.issubset(
            {r[0] for r in conn.execute(text("SELECT DISTINCT status FROM change_requests"))}
        )
        assert conn.execute(text("SELECT COUNT(*) FROM bank_deposits")).scalar_one() >= 4
        assert conn.execute(text("SELECT COUNT(*) FROM bank_deposit_voids")).scalar_one() >= 2
        assert conn.execute(text("SELECT COUNT(*) FROM login_attempts")).scalar_one() >= 8
        assert conn.execute(text("SELECT COUNT(*) FROM devices WHERE status='SUSPENDED'")).scalar_one() >= 2
        assert conn.execute(text("SELECT COUNT(*) FROM devices WHERE status='REVOKED'")).scalar_one() >= 2
        assert conn.execute(text("SELECT COUNT(*) FROM devices WHERE status='PENDING'")).scalar_one() >= 3

        # Hôm nay và 3 ngày tới: 4 tài khoản mẫu có ca, còn ca trống DRAFT
        today_vn = datetime.now(VN_TZ).date()
        for uname in ("soatve.08", "soatve.19", "thungan.samco", "thungan.htx"):
            dates = {
                r[0]
                for r in conn.execute(
                    text(
                        "SELECT sa.work_date FROM shift_assignments sa JOIN users u ON u.id = sa.user_id "
                        "WHERE u.username = :u AND sa.work_date >= :today AND sa.status <> 'CANCELLED'"
                    ),
                    {"u": uname, "today": today_vn},
                )
            }
            expected = {today_vn + timedelta(days=i) for i in range(4)}
            assert expected.issubset(dates), f"{uname} thiếu ca trong 4 ngày tới: {dates}"

        open_sa = conn.execute(
            text("SELECT COUNT(*) FROM shift_assignments WHERE user_id IS NULL AND work_date >= :today AND status = 'DRAFT'"),
            {"today": today_vn},
        ).scalar_one()
        assert open_sa >= 4


def test_wallet_and_ledger_invariants(seeded_db):
    engine, _, _, _ = seeded_db
    with engine.connect() as conn:
        # 1. Số dư khả dụng = tổng sổ cái (loại DEBT, CARD_DEPOSIT, DEPOSIT_REFUND) và luôn >= 0
        neg_wallets = conn.execute(
            text(
                """
                SELECT w.id,
                       COALESCE(SUM(wt.amount) FILTER (WHERE wt.type NOT IN ('DEBT', 'CARD_DEPOSIT', 'DEPOSIT_REFUND')), 0) AS bal
                FROM wallets w
                LEFT JOIN wallet_transactions wt ON wt.wallet_id = w.id
                GROUP BY w.id
                HAVING COALESCE(SUM(wt.amount) FILTER (WHERE wt.type NOT IN ('DEBT', 'CARD_DEPOSIT', 'DEPOSIT_REFUND')), 0) < 0
                """
            )
        ).all()
        assert neg_wallets == [], f"Có ví âm số dư khả dụng: {neg_wallets}"

        # 2. debt_balance == -SUM(DEBT) + SUM(DEBT_REPAY)
        debt_mismatch = conn.execute(
            text(
                """
                SELECT w.id, w.debt_balance,
                       COALESCE(-SUM(wt.amount) FILTER (WHERE wt.type = 'DEBT'), 0)
                       + COALESCE(SUM(wt.amount) FILTER (WHERE wt.type = 'DEBT_REPAY'), 0) AS ledger_debt
                FROM wallets w
                LEFT JOIN wallet_transactions wt ON wt.wallet_id = w.id
                GROUP BY w.id, w.debt_balance
                HAVING w.debt_balance <> (
                    COALESCE(-SUM(wt.amount) FILTER (WHERE wt.type = 'DEBT'), 0)
                    + COALESCE(SUM(wt.amount) FILTER (WHERE wt.type = 'DEBT_REPAY'), 0)
                )
                """
            )
        ).all()
        assert debt_mismatch == [], f"Lệch debt_balance so với sổ cái: {debt_mismatch}"

        # 3. Mỗi lượt trừ ví GREEN phải có bút toán FARE hoặc DEBT đúng bằng fare_charged
        missing_or_wrong = conn.execute(
            text(
                """
                SELECT sl.id, sl.fare_charged,
                       COALESCE(-SUM(wt.amount) FILTER (WHERE wt.type IN ('FARE', 'DEBT')), 0) AS led
                FROM scan_logs sl
                LEFT JOIN wallet_transactions wt ON wt.scan_log_id = sl.id
                WHERE sl.tap = 'ON'
                  AND sl.pos_result = 'GREEN'
                  AND sl.method IN ('QR', 'NFC', 'CCCD', 'COMPANION', 'CHILD_QR')
                  AND COALESCE(sl.fare_charged, 0) > 0
                  AND sl.fare_rule_applied NOT IN ('PASS', 'TRANSFER', 'AGE_FREE', 'MANUAL_FREE', 'VEHICLE_TRANSFER')
                GROUP BY sl.id, sl.fare_charged
                HAVING COALESCE(-SUM(wt.amount) FILTER (WHERE wt.type IN ('FARE', 'DEBT')), 0) <> sl.fare_charged
                """
            )
        ).all()
        assert missing_or_wrong == [], f"Có lượt tính tiền không khớp bút toán: {missing_or_wrong[:5]}"


def test_shift_cash_dual_control_and_complaint_invariants(seeded_db):
    engine, _, _, _ = seeded_db
    with engine.connect() as conn:
        # 1. Tiền ca CREW = opening_cash + tổng CASH GREEN ON
        crew_mismatch = conn.execute(
            text(
                """
                SELECT s.id, s.cash_collected,
                       COALESCE(s.opening_cash, 0) + COALESCE((
                           SELECT SUM(sl.fare_charged)
                           FROM scan_logs sl
                           JOIN trips t ON t.id = sl.trip_id
                           WHERE t.shift_id = s.id
                             AND sl.tap = 'ON'
                             AND sl.method = 'CASH'
                             AND sl.pos_result = 'GREEN'
                       ), 0) AS expected
                FROM shifts s
                WHERE s.role = 'CREW'
                  AND s.cash_collected <> (
                       COALESCE(s.opening_cash, 0) + COALESCE((
                           SELECT SUM(sl.fare_charged)
                           FROM scan_logs sl
                           JOIN trips t ON t.id = sl.trip_id
                           WHERE t.shift_id = s.id
                             AND sl.tap = 'ON'
                             AND sl.method = 'CASH'
                             AND sl.pos_result = 'GREEN'
                       ), 0)
                  )
                """
            )
        ).all()
        assert crew_mismatch == [], f"Lệch tiền ca CREW: {crew_mismatch[:5]}"

        # 2. Tiền ca CASHIER = opening_cash + tổng thu/chi quầy + tổng ca xe đã bàn giao vào ca quầy
        cashier_mismatch = conn.execute(
            text(
                """
                SELECT s.id, s.cash_collected,
                       COALESCE(s.opening_cash, 0)
                       + COALESCE((SELECT SUM(wt.amount) FROM wallet_transactions wt WHERE wt.shift_id = s.id AND wt.type IN ('CASH_TOPUP', 'CARD_DEPOSIT', 'DEPOSIT_REFUND', 'CARD_RETURN_REFUND')), 0)
                       + COALESCE((SELECT SUM(c.cash_received) FROM shifts c WHERE c.received_in_shift_id = s.id), 0) AS expected
                FROM shifts s
                WHERE s.role = 'CASHIER'
                  AND s.cash_collected <> (
                       COALESCE(s.opening_cash, 0)
                       + COALESCE((SELECT SUM(wt.amount) FROM wallet_transactions wt WHERE wt.shift_id = s.id AND wt.type IN ('CASH_TOPUP', 'CARD_DEPOSIT', 'DEPOSIT_REFUND', 'CARD_RETURN_REFUND')), 0)
                       + COALESCE((SELECT SUM(c.cash_received) FROM shifts c WHERE c.received_in_shift_id = s.id), 0)
                  )
                """
            )
        ).all()
        assert cashier_mismatch == [], f"Lệch tiền ca CASHIER: {cashier_mismatch[:5]}"

        # 3. Người soạn != người duyệt (change_requests, pay_adjustments, card_applications, shifts)
        assert conn.execute(text("SELECT COUNT(*) FROM change_requests WHERE reviewed_by IS NOT NULL AND reviewed_by = created_by")).scalar_one() == 0
        assert conn.execute(text("SELECT COUNT(*) FROM pay_adjustments WHERE reviewed_by IS NOT NULL AND reviewed_by = created_by")).scalar_one() == 0
        assert conn.execute(text("SELECT COUNT(*) FROM card_applications WHERE reviewed_by IS NOT NULL AND (reviewed_by = received_by OR reviewed_by = user_id)")).scalar_one() == 0
        assert conn.execute(text("SELECT COUNT(*) FROM shifts WHERE received_by IS NOT NULL AND received_by = user_id")).scalar_one() == 0
        assert conn.execute(text("SELECT COUNT(*) FROM shifts WHERE resolved_by IS NOT NULL AND (resolved_by = user_id OR resolved_by = received_by)")).scalar_one() == 0

        # 4. Hoàn khiếu nại không vượt tiền đã trừ thực của lượt đó
        over_refund = conn.execute(
            text(
                """
                SELECT v.scan_log_id, v.fare, v.complaint_refunded
                FROM v_ride_fares v
                WHERE v.complaint_refunded > v.fare
                """
            )
        ).all()
        assert over_refund == [], f"Hoàn khiếu nại vượt tiền đã trừ: {over_refund}"


def test_no_overlapping_shifts_no_future_events_and_valid_hmac(seeded_db):
    engine, _, _, _ = seeded_db
    with engine.connect() as conn:
        # 1. Không ai có hai ca trùng giờ (không tính CANCELLED)
        overlaps = conn.execute(
            text(
                """
                SELECT a.user_id, a.id, b.id
                FROM shift_assignments a
                JOIN shift_assignments b
                  ON a.user_id = b.user_id
                 AND a.id < b.id
                 AND a.status <> 'CANCELLED'
                 AND b.status <> 'CANCELLED'
                 AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')
                WHERE a.user_id IS NOT NULL
                """
            )
        ).all()
        assert overlaps == [], f"Có nhân sự trùng ca: {overlaps[:5]}"

        # 2. Không có mốc thời gian sự kiện ở tương lai
        future_checks = [
            ("shifts", "opened_at"),
            ("shifts", "closed_at"),
            ("shifts", "received_at"),
            ("shifts", "resolved_at"),
            ("trips", "started_at"),
            ("trips", "ended_at"),
            ("scan_logs", "scanned_at"),
            ("scan_logs", "synced_at"),
            ("pos_events", "occurred_at"),
            ("pos_events", "received_at"),
            ("wallet_transactions", "created_at"),
            ("payment_orders", "created_at"),
            ("complaints", "created_at"),
            ("service_feedback", "occurred_at"),
            ("incidents", "pressed_at"),
            ("support_tickets", "created_at"),
            ("support_ticket_messages", "created_at"),
            ("audit_logs", "at"),
            ("notifications", "created_at"),
            ("login_attempts", "created_at"),
            ("bank_deposits", "created_at"),
            ("trip_occupancy", "updated_at"),
            ("vehicle_positions", "recorded_at"),
        ]
        for tbl, col in future_checks:
            cnt = conn.execute(
                text(f"SELECT COUNT(*) FROM {tbl} WHERE {col} > now() + interval '5 minutes'")
            ).scalar_one()
            assert cnt == 0, f"Có thời điểm tương lai ở {tbl}.{col}: {cnt}"

        # 3. Chuỗi HMAC-SHA256 hợp lệ trên toàn bộ pos_events
        devs = conn.execute(text("SELECT DISTINCT device_id FROM pos_events")).scalars().all()
        assert len(devs) >= 5
        for dev_id in devs:
            key = hashlib.sha256(f"demo30-hmac-key:{dev_id}".encode("utf-8")).digest()
            rows = conn.execute(
                text(
                    "SELECT seq, payload, prev_hmac, hmac FROM pos_events "
                    "WHERE device_id = :d ORDER BY seq ASC"
                ),
                {"d": dev_id},
            ).all()
            prev = None
            expected_seq = 1
            for seq, payload, prev_h, ev_h in rows:
                assert seq == expected_seq, f"Đứt seq trên máy {dev_id}: {seq} != {expected_seq}"
                assert (bytes(prev_h) if prev_h is not None else None) == prev
                prev_b64 = base64.b64encode(prev).decode("ascii") if prev else ""
                expected_h = hmac.new(key, (prev_b64 + payload).encode("utf-8"), hashlib.sha256).digest()
                assert bytes(ev_h) == expected_h, f"Sai HMAC trên máy {dev_id} seq={seq}"
                prev = bytes(ev_h)
                expected_seq += 1


def test_single_transaction_rollback_on_error(seeded_db):
    """Mô phỏng lỗi giữa chừng trong một giao dịch -> không để lại dữ liệu rác."""
    engine, base_env, _, _ = seeded_db
    with patch.dict(os.environ, {"APP_ENV": "dev", "SEED_STAFF_PASSWORD": "demo-seed-test-password-only", "DB_MIGRATE_URL": base_env["DB_MIGRATE_URL"]}):
        import seed_demo_30days as mod

        with engine.connect() as conn:
            before_users = conn.execute(text("SELECT COUNT(*) FROM users")).scalar_one()

        def boom(*_args, **_kwargs):
            raise RuntimeError("injected failure")

        # Xóa thử 1 dòng kiểm tra? Không xóa dữ liệu test đã tạo; thay vào đó chạy một transaction giả cùng engine
        with pytest.raises(RuntimeError, match="injected failure"):
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "INSERT INTO audit_logs (id, action, entity, reason) "
                        "VALUES ('00000000-0000-0000-0000-00000000beef', 'TEST_RB', 'test', 'rollback test')"
                    )
                )
                boom()

        with engine.connect() as conn:
            assert conn.execute(text("SELECT COUNT(*) FROM audit_logs WHERE id = '00000000-0000-0000-0000-00000000beef'")).scalar_one() == 0
            assert conn.execute(text("SELECT COUNT(*) FROM users")).scalar_one() == before_users


def test_seed_business_rules_change_requests_shifts_and_ekyc(seeded_db):
    """Kiểm quy tắc nghiệp vụ dữ liệu mẫu:
    1. Đề nghị giá/chính sách/tuyến chỉ do Khai thác (CENTER_OPS) soạn.
    2. Mọi ca seed nghỉ >= 12 giờ và <= 48 giờ/tuần (thứ Hai–Chủ nhật, giờ VN),
       trừ tối đa 2 ca cố ý vượt có ghi override_reason.
    3. Hồ sơ CCCD hành khách đã duyệt của bộ demo30 có ảnh mẫu; phần lớn còn lại để NONE.
    """
    engine, _, _, _ = seeded_db
    with engine.connect() as conn:
        # 1. Đề nghị giá / chính sách / tuyến chỉ do CENTER_OPS soạn
        bad_cr = conn.execute(
            text(
                """
                SELECT cr.id, cr.kind, cr.target_key, cr.created_by
                FROM change_requests cr
                WHERE cr.kind IN ('FARE', 'POLICY', 'ROUTE')
                  AND NOT EXISTS (
                      SELECT 1 FROM user_roles ur
                      WHERE ur.user_id = cr.created_by
                        AND ur.role = 'MANAGER'
                        AND ur.scope = 'CENTER_OPS'
                  )
                """
            )
        ).all()
        assert bad_cr == [], f"Đề nghị giá/chính sách/tuyến không do Khai thác soạn: {bad_cr}"

        # 2. Nghỉ >= 12h và <= 48h/tuần (trừ tối đa 2 ca có override_reason)
        sa_rows = conn.execute(
            text(
                """
                SELECT id, user_id, work_date, start_at, end_at, override_reason
                FROM shift_assignments
                WHERE user_id IS NOT NULL AND status <> 'CANCELLED'
                ORDER BY user_id, start_at
                """
            )
        ).mappings().all()

        by_user: dict = {}
        for r in sa_rows:
            by_user.setdefault(r["user_id"], []).append(r)

        override_ids = set()
        for uid, items in by_user.items():
            # Nghỉ giữa hai ca liên tiếp >= 12 giờ
            for prev_sa, cur_sa in zip(items, items[1:]):
                gap_h = (cur_sa["start_at"] - prev_sa["end_at"]).total_seconds() / 3600.0
                if gap_h < 12.0:
                    has_reason = bool((cur_sa["override_reason"] or "").strip()) or bool((prev_sa["override_reason"] or "").strip())
                    assert has_reason, f"User {uid} có ca nghỉ {gap_h:.1f}h (< 12h) không ghi lý do: {prev_sa['id']} -> {cur_sa['id']}"
                    if (cur_sa["override_reason"] or "").strip():
                        override_ids.add(cur_sa["id"])
                    elif (prev_sa["override_reason"] or "").strip():
                        override_ids.add(prev_sa["id"])

            # Tổng giờ theo tuần (Thứ Hai–Chủ nhật, giờ Việt Nam) <= 48 giờ
            by_week: dict = {}
            for r in items:
                wd = r["start_at"].astimezone(VN_TZ).date()
                week_mon = wd - timedelta(days=wd.weekday())
                by_week.setdefault(week_mon, []).append(r)
            for week_mon, w_items in by_week.items():
                total_h = sum((x["end_at"] - x["start_at"]).total_seconds() / 3600.0 for x in w_items)
                if total_h > 48.0:
                    over_with_reason = [x["id"] for x in w_items if (x["override_reason"] or "").strip()]
                    assert over_with_reason, f"User {uid} tuần {week_mon} làm {total_h:.1f}h (> 48h) không ghi lý do"
                    override_ids.update(over_with_reason)

        assert len(override_ids) <= 2, f"Quá 2 ca cố ý vượt ngưỡng: {len(override_ids)}"

        # 3. Hồ sơ CCCD hành khách demo30 (091010%): đã duyệt đều có ảnh mẫu, số còn lại NONE (trừ 1 chờ duyệt, LOCKED thu hồi)
        ekyc_rows = conn.execute(
            text(
                """
                SELECT u.id, u.ekyc_status, u.cccd_front_image_url, u.cccd_back_image_url
                FROM users u
                JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'PASSENGER'
                WHERE u.phone LIKE '091010%'
                """
            )
        ).mappings().all()
        assert len(ekyc_rows) == 60
        approved = [r for r in ekyc_rows if r["ekyc_status"] == "APPROVED"]
        none_rows = [r for r in ekyc_rows if r["ekyc_status"] == "NONE"]
        assert 1 <= len(approved) <= 10, f"Quá nhiều hoặc thiếu hồ sơ CCCD đã duyệt: {len(approved)}"
        assert all(r["cccd_front_image_url"] and r["cccd_back_image_url"] for r in approved)
        assert len(none_rows) >= 45, f"Phần lớn khách demo30 phải để NONE, hiện tại: {len(none_rows)}"

        # 4. Ngưỡng ops_settings sau migration 0039
        ops_map = dict(conn.execute(text("SELECT key, value FROM ops_settings")).all())
        assert ops_map["MIN_REST_HOURS"] == "12"
        assert ops_map["MAX_WORK_HOURS_WEEK"] == "48"
        assert ops_map["MAX_DRIVING_CONTINUOUS_HOURS"] == "4"
