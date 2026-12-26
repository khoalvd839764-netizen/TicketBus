"""Kiểm thử tích hợp BE08 (Đợt 7): duyệt thay đổi, nhật ký, khiếu nại, tắt khẩn cấp xác nhận xuống."""
from __future__ import annotations

import concurrent.futures
import os
import subprocess
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote_plus

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.database import get_app_engine
from app.core.security import DataScope, RoleGrant
from app.main import app
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.reporting.application.be08_service import Be08Service
from tests.vn_time import vn_today

pytestmark = pytest.mark.usefixtures("db_ready")


@pytest.fixture(scope="module")
def db_ready():
    # File chạy riêng vẫn cần tuyến 150, nhóm giá và máy POS: nạp bằng chính script seed (chạy lại được)
    password = quote_plus(os.environ["DB_MIGRATE_PASSWORD"])
    host, port, name = os.getenv("DB_HOST", "127.0.0.1"), os.getenv("DB_PORT", "5432"), os.getenv("DB_NAME", "ticketbus")
    env = {**os.environ, "DB_MIGRATE_URL": f"postgresql+psycopg://tb_migrate:{password}@{host}:{port}/{name}"}
    here = Path(__file__).resolve()
    # Trong container: /app/db; trên máy: gốc repo
    seed = next(p / "db/seed/seed_m1.py" for p in here.parents[1:3] if (p / "db/seed/seed_m1.py").exists())
    subprocess.run([sys.executable, str(seed)], env=env, check=True, capture_output=True)
    with get_app_engine().connect() as conn:
        conn.execute(text("SELECT 1 FROM change_requests LIMIT 0"))
        conn.execute(text("SELECT 1 FROM complaints LIMIT 0"))
        conn.execute(text("SELECT 1 FROM complaint_scans LIMIT 0"))
    yield


def _session_scope(user_id: uuid.UUID, *roles: str) -> DataScope:
    return DataScope(
        user_id=user_id,
        session_id=uuid.uuid4(),
        client="admin",
        roles=tuple(RoleGrant(*r.split(":", 1)) for r in roles),
        company_id=None,
        global_access=True,
    )


def _create_user(conn, phone: str, full_name: str, role: str, scope: str | None = None) -> uuid.UUID:
    uid = uuid.uuid4()
    conn.execute(
        text(
            """
            INSERT INTO users (id, phone, full_name, status)
            VALUES (:id, :phone, :name, 'ACTIVE')
            ON CONFLICT (phone) DO UPDATE SET full_name = EXCLUDED.full_name
            """
        ),
        {"id": uid, "phone": phone, "name": full_name},
    )
    actual_id = conn.execute(text("SELECT id FROM users WHERE phone = :phone"), {"phone": phone}).scalar_one()
    conn.execute(
        text(
            """
            INSERT INTO user_roles (user_id, role, scope)
            VALUES (:uid, :role, :scope)
            ON CONFLICT DO NOTHING
            """
        ),
        {"uid": actual_id, "role": role, "scope": scope},
    )
    return actual_id


def _create_wallet(conn, user_id: uuid.UUID, initial_topup: int = 200000, debt: int = 0) -> uuid.UUID:
    wid = conn.execute(text("SELECT id FROM wallets WHERE user_id = :uid"), {"uid": user_id}).scalar_one_or_none()
    if wid is None:
        wid = uuid.uuid4()
        conn.execute(
            text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :uid, :debt)"),
            {"id": wid, "uid": user_id, "debt": debt},
        )
    else:
        conn.execute(text("UPDATE wallets SET debt_balance = :debt WHERE id = :id"), {"id": wid, "debt": debt})
    if initial_topup > 0:
        conn.execute(
            text(
                """
                INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key)
                VALUES (:id, :wid, 'TOPUP', :amt, :ikey)
                ON CONFLICT (idempotency_key) DO NOTHING
                """
            ),
            {"id": uuid.uuid4(), "wid": wid, "amt": initial_topup, "ikey": f"t7-topup-{wid}-{uuid.uuid4()}"},
        )
    return wid


def _create_boarded_ride(conn, user_id: uuid.UUID, wallet_id: uuid.UUID, route_ref: str = "150", fare: int = 15000, age_days: int = 1) -> uuid.UUID:
    route_id = conn.execute(text("SELECT id FROM routes WHERE ref = :ref LIMIT 1"), {"ref": route_ref}).scalar_one()
    company_id = conn.execute(text("SELECT company_id FROM routes WHERE id = :id"), {"id": route_id}).scalar_one()
    if company_id is None:
        company_id = conn.execute(text("SELECT id FROM transport_companies LIMIT 1")).scalar_one()
    crew_id = _create_user(conn, f"0988{str(uuid.uuid4().int)[:6]}", "Crew T7", "CREW")
    device_id = conn.execute(text("SELECT id FROM devices WHERE kind = 'POS' LIMIT 1")).scalar_one()

    sh_id = uuid.uuid4()
    tr_id = uuid.uuid4()
    sc_id = uuid.uuid4()
    sa_id = uuid.uuid4()
    occ = datetime.now(timezone.utc) - timedelta(days=age_days)
    plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
    conn.execute(
        text(
            """
            INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status)
            VALUES (:id, :uid, :rid, :cid, :plate, :wd, 'CREW', 'ATTENDANT', TRUE, :s_at, :e_at, 'OPEN')
            """
        ),
        {"id": sa_id, "uid": crew_id, "cid": company_id, "rid": route_id, "plate": plate, "wd": occ.date(), "s_at": occ - timedelta(hours=1), "e_at": occ + timedelta(hours=7)},
    )
    conn.execute(
        text(
            """
            INSERT INTO shifts (id, device_id, user_id, company_id, route_id, vehicle_plate, status, opened_at, role, shift_assignment_id)
            VALUES (:id, :dev, :uid, :cid, :rid, :plate, 'OPEN', :occ, 'CREW', :said)
            """
        ),
        {"id": sh_id, "dev": device_id, "uid": crew_id, "cid": company_id, "rid": route_id, "plate": plate, "occ": occ - timedelta(minutes=10), "said": sa_id},
    )
    conn.execute(
        text(
            """
            INSERT INTO trips (id, shift_id, direction, started_at)
            VALUES (:id, :sid, 'OUT', :occ)
            """
        ),
        {"id": tr_id, "sid": sh_id, "occ": occ - timedelta(minutes=5)},
    )
    conn.execute(
        text(
            """
            INSERT INTO scan_logs (id, device_id, trip_id, user_id, method, tap, stop_seq, mode, fare_charged, fare_rule_applied, pos_result, scanned_at, cap_fare, concession)
            VALUES (:id, :dev, :tid, :uid, 'QR', 'ON', 1, 'ONLINE', :fare, 'STOP_COUNT_MAX', 'GREEN', :occ, :fare, 'NONE')
            """
        ),
        {"id": sc_id, "dev": device_id, "tid": tr_id, "uid": user_id, "fare": fare, "occ": occ},
    )
    conn.execute(
        text(
            """
            INSERT INTO wallet_transactions (id, wallet_id, type, amount, scan_log_id, idempotency_key)
            VALUES (:id, :wid, 'FARE', :amt, :sid, :ikey)
            """
        ),
        {"id": uuid.uuid4(), "wid": wallet_id, "amt": -fare, "sid": sc_id, "ikey": f"t7-fare-{sc_id}"},
    )
    return sc_id


def _next_monday(after_date: date) -> date:
    days = (7 - after_date.weekday()) % 7
    return after_date + timedelta(days=days or 7)


def test_a1_db_blocks_self_review_and_duplicate_open_complaint():
    engine = get_app_engine()
    with engine.begin() as conn:
        u1 = _create_user(conn, f"0971{str(uuid.uuid4().int)[:6]}", "Center T7", "MANAGER", "CENTER_OPS")
        pax = _create_user(conn, f"0972{str(uuid.uuid4().int)[:6]}", "Pax T7", "PASSENGER")
        wid = _create_wallet(conn, pax)
        sc_id = _create_boarded_ride(conn, pax, wid)

    # DB blocks reviewed_by = created_by
    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO change_requests (id, kind, target_key, reason, created_by, reviewed_by, status)
                    VALUES (:id, 'POLICY', 'policy:TEST_SELF', 'test', :u, :u, 'APPROVED')
                    """
                ),
                {"id": uuid.uuid4(), "u": u1},
            )

    # DB blocks two OPEN complaints on the same scan
    c1 = uuid.uuid4()
    c2 = uuid.uuid4()
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO complaints (id, user_id, channel, reason, status) VALUES (:id, :u, 'APP', 'WRONG_FARE', 'OPEN')"),
            {"id": c1, "u": pax},
        )
        conn.execute(
            text("INSERT INTO complaint_scans (complaint_id, scan_log_id) VALUES (:c, :s)"),
            {"c": c1, "s": sc_id},
        )

    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(
                text("INSERT INTO complaints (id, user_id, channel, reason, status) VALUES (:id, :u, 'APP', 'WRONG_FARE', 'OPEN')"),
                {"id": c2, "u": pax},
            )
            conn.execute(
                text("INSERT INTO complaint_scans (complaint_id, scan_log_id) VALUES (:c, :s)"),
                {"c": c2, "s": sc_id},
            )

    # After closing c1, c2 can be opened
    with engine.begin() as conn:
        conn.execute(text("UPDATE complaints SET status = 'REJECTED', reply = 'done' WHERE id = :id"), {"id": c1})
        conn.execute(
            text("INSERT INTO complaints (id, user_id, channel, reason, status) VALUES (:id, :u, 'APP', 'WRONG_FARE', 'OPEN')"),
            {"id": c2, "u": pax},
        )
        conn.execute(
            text("INSERT INTO complaint_scans (complaint_id, scan_log_id) VALUES (:c, :s)"),
            {"c": c2, "s": sc_id},
        )


def test_a2_a3_a4_a5_change_request_lifecycle_and_concurrency():
    from sqlalchemy.orm import Session

    engine = get_app_engine()
    with engine.begin() as conn:
        center = _create_user(conn, f"0961{str(uuid.uuid4().int)[:6]}", "Center CR", "MANAGER", "CENTER_OPS")
        admin1 = _create_user(conn, f"0962{str(uuid.uuid4().int)[:6]}", "Admin 1", "ADMIN")
        admin2 = _create_user(conn, f"0963{str(uuid.uuid4().int)[:6]}", "Admin 2", "ADMIN")
        fg_id = conn.execute(text("SELECT id FROM fare_groups LIMIT 1")).scalar_one()

    center_scope = _session_scope(center, "MANAGER:CENTER_OPS")
    admin1_scope = _session_scope(admin1, "ADMIN")
    admin2_scope = _session_scope(admin2, "ADMIN")

    today = vn_today()
    eff_future = today + timedelta(days=30)

    # A5: FARE subsidized requires decision_no
    with Session(engine) as db:
        svc = Be08Service(db)
        with pytest.raises(Exception) as exc:
            svc.create_change_request(
                center_scope,
                kind="FARE",
                target_key=f"fare_group:{fg_id}",
                company_id=None,
                after={"base_fare": 9000, "subsidized": True},
                reason="Tăng giá thử",
                decision_no="",
                effective_from=eff_future,
                submit=True,
            )
        assert getattr(exc.value, "code", "") == "DECISION_NO_REQUIRED"

    # A5: Weekly cap must start on Monday
    non_monday = today + timedelta(days=1)
    if non_monday.weekday() == 0:
        non_monday += timedelta(days=1)
    with Session(engine) as db:
        svc = Be08Service(db)
        with pytest.raises(Exception) as exc:
            svc.create_change_request(
                center_scope,
                kind="POLICY",
                target_key="policy:CAP_WEEK_RIDES",
                company_id=None,
                after={"value": "18"},
                reason="Đổi trần tuần",
                decision_no=None,
                effective_from=non_monday,
                submit=True,
            )
        assert getattr(exc.value, "code", "") == "WEEK_CAP_MONDAY_ONLY"

    # A2/A3/A4: Create unique policy key, draft -> submit -> duplicate pending blocked -> self-approve blocked -> concurrent approve only once
    pol_key = f"TEST_BE08_{uuid.uuid4().hex[:6].upper()}"
    eff_mon = _next_monday(today + timedelta(days=7))
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO fare_policies (id, key, value, valid_from, valid_to) VALUES (:id, :k, '10', :vf, NULL)"),
            {"id": uuid.uuid4(), "k": pol_key, "vf": today - timedelta(days=10)},
        )

    with Session(engine) as db:
        svc = Be08Service(db)
        cr = svc.create_change_request(
            center_scope,
            kind="POLICY",
            target_key=f"policy:{pol_key}",
            company_id=None,
            after={"value": "25"},
            reason="Test lifecycle",
            decision_no=None,
            effective_from=eff_mon,
            submit=False,
        )
        assert cr["status"] == "DRAFT"
        cr = svc.submit_change_request(center_scope, uuid.UUID(cr["id"]))
        assert cr["status"] == "PENDING"

        # Duplicate pending blocked
        with pytest.raises(Exception) as exc:
            svc.create_change_request(
                center_scope,
                kind="POLICY",
                target_key=f"policy:{pol_key}",
                company_id=None,
                after={"value": "30"},
                reason="Duplicate",
                decision_no=None,
                effective_from=eff_mon,
                submit=True,
            )
        assert getattr(exc.value, "code", "") == "PENDING_CHANGE_EXISTS"

    # Self-approval blocked
    with Session(engine) as db:
        with pytest.raises(Exception) as exc:
            Be08Service(db).approve_change_request(center_scope, uuid.UUID(cr["id"]))
        assert getattr(exc.value, "code", "") == "SELF_APPROVAL_FORBIDDEN"

    # Concurrent approval: exactly one succeeds
    def _try_approve(scope: DataScope) -> str:
        with Session(engine) as db:
            try:
                Be08Service(db).approve_change_request(scope, uuid.UUID(cr["id"]))
                return "OK"
            except Exception as e:
                return getattr(e, "code", str(e))

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(_try_approve, [admin1_scope, admin2_scope]))
    assert sorted(results) == ["INVALID_STATUS", "OK"]

    # Verify old row closed at eff_mon - 1, new row starts at eff_mon (no gap, no overlap)
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT value, valid_from, valid_to FROM fare_policies WHERE key = :k ORDER BY valid_from ASC"),
            {"k": pol_key},
        ).mappings().all()
    assert len(rows) == 2
    assert rows[0]["value"] == "10" and rows[0]["valid_to"] == eff_mon - timedelta(days=1)
    assert rows[1]["value"] == "25" and rows[1]["valid_from"] == eff_mon and rows[1]["valid_to"] is None


def test_a6_emergency_exit_suspend_and_reenable_requires_approval():
    from sqlalchemy.orm import Session

    engine = get_app_engine()
    with engine.begin() as conn:
        center = _create_user(conn, f"0951{str(uuid.uuid4().int)[:6]}", "Center Susp", "MANAGER", "CENTER_OPS")
        route_id = conn.execute(text("SELECT id FROM routes WHERE ref = '150' LIMIT 1")).scalar_one()
        orig_susp = conn.execute(text("SELECT exit_methods_suspended FROM routes WHERE id = :id"), {"id": route_id}).scalar_one()
        conn.execute(text("UPDATE routes SET exit_methods_suspended = NULL WHERE id = :id"), {"id": route_id})

    scope = _session_scope(center, "MANAGER:CENTER_OPS")
    try:
        with Session(engine) as db:
            res = Be08Service(db).suspend_exit_methods(scope, route_id, ["APP"], "Gian lận GPS")
            assert res["exit_methods_suspended"] == "APP"
            # Attempting to re-enable directly must fail
            with pytest.raises(Exception) as exc:
                Be08Service(db).suspend_exit_methods(scope, route_id, [], "Bật lại")
            assert getattr(exc.value, "code", "") == "REENABLE_REQUIRES_APPROVAL"
    finally:
        with engine.begin() as conn:
            conn.execute(text("UPDATE routes SET exit_methods_suspended = :s WHERE id = :id"), {"id": route_id, "s": orig_susp})


def test_a7_a8_a9_complaint_refund_threshold_debt_and_no_double_refund():
    from sqlalchemy.orm import Session

    engine = get_app_engine()
    with engine.begin() as conn:
        center = _create_user(conn, f"0941{str(uuid.uuid4().int)[:6]}", "Center Comp", "MANAGER", "CENTER_OPS")
        admin = _create_user(conn, f"0942{str(uuid.uuid4().int)[:6]}", "Admin Comp", "ADMIN")
        pax = _create_user(conn, f"0943{str(uuid.uuid4().int)[:6]}", "Pax Comp", "PASSENGER")
        wid = _create_wallet(conn, pax, initial_topup=200000, debt=4000)
        sc1 = _create_boarded_ride(conn, pax, wid, route_ref="150", fare=15000, age_days=1)

    center_scope = _session_scope(center, "MANAGER:CENTER_OPS")
    admin_scope = _session_scope(admin, "ADMIN")
    pax_scope = DataScope(user_id=pax, session_id=uuid.uuid4(), client="passenger", roles=frozenset({"PASSENGER"}), company_id=None, global_access=False)

    # A7: Create complaint for sc1
    with Session(engine) as db:
        comp = Be08Service(db).create_passenger_complaint(
            pax_scope, scan_ids=[sc1], reason="WRONG_FARE", description="Sai giá tuyến 150"
        )
        assert comp["status"] == "OPEN"

    # A7: Reject refund exceeding remaining
    with Session(engine) as db:
        with pytest.raises(Exception) as exc:
            Be08Service(db).resolve_complaint(
                center_scope, uuid.UUID(comp["id"]), decision="ACCEPTED", refund_amount=20000, reply="quá số thu"
            )
        assert getattr(exc.value, "code", "") == "REFUND_EXCEEDS_REMAINING"

    # A8: Accept small refund (9,000đ <= limit) -> immediate refund, repays debt 4,000đ first
    with Session(engine) as db:
        resolved = Be08Service(db).resolve_complaint(
            center_scope, uuid.UUID(comp["id"]), decision="ACCEPTED", refund_amount=9000, reply="Hoàn 9k"
        )
        assert resolved["status"] == "ACCEPTED"

    with engine.connect() as conn:
        debt_after = conn.execute(text("SELECT debt_balance FROM wallets WHERE id = :wid"), {"wid": wid}).scalar_one()
        v_row = conn.execute(text("SELECT fare, complaint_refunded FROM v_ride_fares WHERE scan_log_id = :sid"), {"sid": sc1}).mappings().one()
    assert debt_after == 0
    assert v_row["fare"] == 15000
    assert v_row["complaint_refunded"] == 9000

    # A9: Recalculate week scans after complaint refund MUST NOT double-refund OR claw back
    with Session(engine) as db:
        deltas = FareWalletService(db).recalculate_week_scans_in_tx(pax, datetime.now(timezone.utc) - timedelta(days=1))
        db.commit()
    with engine.connect() as conn:
        refund_count = conn.execute(
            text("SELECT COUNT(*) FROM wallet_transactions WHERE scan_log_id = :sid AND type = 'COMPLAINT_REFUND'"),
            {"sid": sc1},
        ).scalar_one()
        adjust_sum = conn.execute(
            text("SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE scan_log_id = :sid AND type IN ('FARE_ADJUST_REFUND', 'FARE_ADJUST_CHARGE')"),
            {"sid": sc1},
        ).scalar_one()
    assert refund_count == 1
    assert adjust_sum == 0

    # A8: Exceed REFUND_APPROVAL_LIMIT -> WAITING_ADMIN (no ledger write until Admin approves)
    # Seed prior refund of 95,000đ so adding 10,000đ exceeds 100,000đ limit
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key)
                VALUES (:id, :wid, 'COMPLAINT_REFUND', 95000, :ikey)
                """
            ),
            {"id": uuid.uuid4(), "wid": wid, "ikey": f"t7-prior-ref-{wid}"},
        )
    # Tạo lượt thứ hai SAU bước tính lại cước, để giá còn hoàn được không tùy thứ trong tuần lúc chạy
    with engine.begin() as conn:
        sc2 = _create_boarded_ride(conn, pax, wid, route_ref="150", fare=15000, age_days=2)
    with Session(engine) as db:
        comp2 = Be08Service(db).create_passenger_complaint(
            pax_scope, scan_ids=[sc2], reason="WRONG_FARE", description="Sai giá lần 2"
        )
        res2 = Be08Service(db).resolve_complaint(
            center_scope, uuid.UUID(comp2["id"]), decision="ACCEPTED", refund_amount=10000, reply="Hoàn 10k"
        )
        assert res2["status"] == "WAITING_ADMIN"
        assert res2["change_request"] is not None
        cr_ref_id = uuid.UUID(res2["change_request"]["id"])

    # Verify NO ledger row written yet for comp2
    with engine.connect() as conn:
        cnt_before = conn.execute(
            text("SELECT COUNT(*) FROM wallet_transactions WHERE complaint_id = :cid AND type = 'COMPLAINT_REFUND'"),
            {"cid": uuid.UUID(comp2["id"])},
        ).scalar_one()
    assert cnt_before == 0

    # Admin approves -> ledger written now
    with Session(engine) as db:
        approved = Be08Service(db).approve_change_request(admin_scope, cr_ref_id)
        assert approved["status"] == "APPROVED"

    with engine.connect() as conn:
        cnt_after = conn.execute(
            text("SELECT COUNT(*) FROM wallet_transactions WHERE complaint_id = :cid AND type = 'COMPLAINT_REFUND'"),
            {"cid": uuid.UUID(comp2["id"])},
        ).scalar_one()
        st_after = conn.execute(
            text("SELECT status FROM complaints WHERE id = :cid"),
            {"cid": uuid.UUID(comp2["id"])},
        ).scalar_one()
    assert cnt_after == 1
    assert st_after == "ACCEPTED"


def test_a10_audit_logs_redact_sensitive_fields():
    from sqlalchemy.orm import Session

    engine = get_app_engine()
    with engine.begin() as conn:
        actor = _create_user(conn, f"0931{str(uuid.uuid4().int)[:6]}", "Actor Audit", "ADMIN")
        conn.execute(
            text(
                """
                INSERT INTO audit_logs (id, actor_id, action, entity, after)
                VALUES (:id, :actor, 'TEST_REDACT', 'SECURITY', CAST(:after AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "actor": actor,
                "after": '{"password": "secret-pw", "hmac_key": "abc", "note": "ok"}',
            },
        )
    with Session(engine) as db:
        res = Be08Service(db).list_audit_logs(entity="SECURITY", actor_id=actor, limit=10)
    assert len(res["items"]) >= 1
    after = res["items"][0]["after"]
    assert after["password"] == "***"
    assert after["hmac_key"] == "***"
    assert after["note"] == "ok"
