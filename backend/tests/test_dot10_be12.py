from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import hash_password
from app.main import app


def _seed_staff_env():
    engine = get_app_engine()
    suffix = uuid.uuid4().hex[:6]
    pw = "Staff@12345"
    pw_hash = hash_password(pw)
    plate = f"51B-{uuid.uuid4().int % 900 + 100}.{uuid.uuid4().int % 90 + 10}"
    with engine.begin() as conn:
        comp_id = uuid.uuid4()
        conn.execute(
            text(
                """
                INSERT INTO transport_companies (
                    id, name, business_code, address, legal_representative,
                    license_no, license_issued_at, license_issuer, license_document_url, status
                ) VALUES (
                    :id, :n, :bc, 'TP.HCM', 'Đại diện',
                    :ln, '2025-01-01', 'Sở GTVT', 'lic.pdf', 'ACTIVE'
                )
                """
            ),
            {
                "id": comp_id,
                "n": f"Đơn vị Staff Test {suffix}",
                "bc": f"037{uuid.uuid4().int % 10_000_000:07d}",
                "ln": f"GPS-{suffix}-{uuid.uuid4().hex[:4]}",
            },
        )
        u1 = uuid.uuid4()
        u2 = uuid.uuid4()
        un1 = f"nv1_{suffix}"
        un2 = f"nv2_{suffix}"
        for uid, un, name in [(u1, un1, "Nhân viên 1"), (u2, un2, "Nhân viên 2")]:
            conn.execute(
                text(
                    """
                    INSERT INTO users (id, username, full_name, phone, password_hash, status, company_id)
                    VALUES (:id, :u, :fn, :p, :ph, 'ACTIVE', :cid)
                    """
                ),
                {
                    "id": uid,
                    "u": un,
                    "fn": name,
                    "p": f"091{uuid.uuid4().int % 10_000_000:07d}",
                    "ph": pw_hash,
                    "cid": comp_id,
                },
            )
            conn.execute(
                text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, 'CREW', NULL)"),
                {"uid": uid},
            )
        # Mid-month pay rate change: 50,000 before 2026-12-15, 70,000 from 2026-12-15
        conn.execute(
            text(
                """
                INSERT INTO pay_rates (id, company_id, duty, unit, rate, valid_from, valid_to)
                VALUES (:id1, :cid, 'ATTENDANT', 'TRIP', 50000, '2026-12-01', '2026-12-14'),
                       (:id2, :cid, 'ATTENDANT', 'TRIP', 70000, '2026-12-15', NULL)
                """
            ),
            {"id1": uuid.uuid4(), "id2": uuid.uuid4(), "cid": comp_id},
        )
        dev_id = uuid.uuid4()
        conn.execute(
            text(
                """
                INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at)
                VALUES (:id, 'POS', 'ACTIVE', :cid, :n, :pk, now())
                """
            ),
            {"id": dev_id, "cid": comp_id, "n": f"POS-{suffix}", "pk": f"pk-{dev_id}".encode("utf-8")},
        )
    return {"comp_id": comp_id, "u1": u1, "u2": u2, "un1": un1, "un2": un2, "pw": pw, "plate": plate, "dev_id": dev_id}


def _login_staff(client: TestClient, username: str, password: str) -> str:
    r = client.post("/api/v1/staff/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def test_staff_token_isolation_and_idor():
    env = _seed_staff_env()
    with TestClient(app) as client:
        tok1 = _login_staff(client, env["un1"], env["pw"])
        tok2 = _login_staff(client, env["un2"], env["pw"])
        h1 = {"Authorization": f"Bearer {tok1}"}
        h2 = {"Authorization": f"Bearer {tok2}"}

        # Token client=staff calling outside /api/v1/staff/* -> 403 FORBIDDEN
        for path in [
            "/api/v1/pos/reference",
            "/api/v1/pos/shifts/current",
            "/api/v1/counter/shifts/current",
            "/api/v1/admin/devices",
        ]:
            res = client.get(path, headers=h1)
            assert res.status_code == 403 and res.json()["code"] == "FORBIDDEN", f"{path}: {res.status_code} {res.text}"

        # Staff 1 creates absence & ticket; Staff 2 cannot withdraw/reopen them (404)
        a = client.post(
            "/api/v1/staff/absences",
            json={"from_date": "2027-01-10", "to_date": "2027-01-11", "kind": "ANNUAL", "reason": "Về quê nghỉ phép"},
            headers=h1,
        )
        assert a.status_code == 201, a.text
        aid = a.json()["id"]
        assert client.post(f"/api/v1/staff/absences/{aid}/withdraw", headers=h2).status_code == 404

        t = client.post(
            "/api/v1/staff/support-tickets",
            json={"kind": "DEVICE", "description": "Máy in hết giấy"},
            headers=h1,
        )
        assert t.status_code == 201, t.text
        tid = t.json()["id"]
        assert client.post(f"/api/v1/staff/support-tickets/{tid}/reopen", json={}, headers=h2).status_code == 404

        # Overlap blocked
        ov = client.post(
            "/api/v1/staff/absences",
            json={"from_date": "2027-01-11", "to_date": "2027-01-12", "kind": "PERSONAL", "reason": "Trùng ngày"},
            headers=h1,
        )
        assert ov.status_code == 409 and ov.json()["code"] == "ABSENCE_OVERLAP"

        # Withdraw pending succeeds; approved cannot be withdrawn
        w = client.post(f"/api/v1/staff/absences/{aid}/withdraw", headers=h1)
        assert w.status_code == 200 and w.json()["status"] == "CANCELLED"

        a2 = client.post(
            "/api/v1/staff/absences",
            json={"from_date": "2027-01-15", "to_date": "2027-01-15", "kind": "ANNUAL", "reason": "Nghỉ phép duyệt"},
            headers=h1,
        )
        a2_id = a2.json()["id"]
        with get_app_engine().begin() as conn:
            conn.execute(
                text("UPDATE staff_absences SET status = 'APPROVED', reviewed_by = :by, reviewed_at = now() WHERE id = :id"),
                {"id": a2_id, "by": env["u2"]},
            )
        wb = client.post(f"/api/v1/staff/absences/{a2_id}/withdraw", headers=h1)
        assert wb.status_code == 409 and wb.json()["code"] == "CANNOT_WITHDRAW_APPROVED"


def test_staff_trip_swap_no_double_count_and_pay_rate_by_date():
    env = _seed_staff_env()
    sa1 = uuid.uuid4()
    sa2 = uuid.uuid4()
    sa3 = uuid.uuid4()
    sh1 = uuid.uuid4()
    sh3 = uuid.uuid4()
    with get_app_engine().begin() as conn:
        # Day 2026-12-10: u1 works 06:00-10:00, u2 works 10:00-14:00 (UTC+7 -> 23:00..03:00, 03:00..07:00)
        s1_start = datetime(2026, 12, 9, 23, 0, tzinfo=timezone.utc)
        s1_end = datetime(2026, 12, 10, 3, 0, tzinfo=timezone.utc)
        s2_start = datetime(2026, 12, 10, 3, 0, tzinfo=timezone.utc)
        s2_end = datetime(2026, 12, 10, 7, 0, tzinfo=timezone.utc)
        # Trip started at 09:40 (02:40 UTC) and ended at 10:30 (03:30 UTC) -> ONLY u1 gets credit!
        t1_start = datetime(2026, 12, 10, 2, 40, tzinfo=timezone.utc)
        t1_end = datetime(2026, 12, 10, 3, 30, tzinfo=timezone.utc)

        # Day 2026-12-16: u1 works 06:00-10:00 with 1 trip at new pay_rate 70,000!
        s3_start = datetime(2026, 12, 15, 23, 0, tzinfo=timezone.utc)
        s3_end = datetime(2026, 12, 16, 3, 0, tzinfo=timezone.utc)
        t3_start = datetime(2026, 12, 16, 0, 0, tzinfo=timezone.utc)
        t3_end = datetime(2026, 12, 16, 1, 0, tzinfo=timezone.utc)

        for sa_id, uid, wd, st, en in [
            (sa1, env["u1"], date(2026, 12, 10), s1_start, s1_end),
            (sa2, env["u2"], date(2026, 12, 10), s2_start, s2_end),
            (sa3, env["u1"], date(2026, 12, 16), s3_start, s3_end),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO shift_assignments (
                        id, user_id, company_id, vehicle_plate, work_date, role, duty,
                        pos_holder, start_at, end_at, status
                    ) VALUES (
                        :id, :uid, :cid, :plate, :wd, 'CREW', 'ATTENDANT',
                        FALSE, :st, :en, 'DONE'
                    )
                    """
                ),
                {"id": sa_id, "uid": uid, "cid": env["comp_id"], "plate": env["plate"], "wd": wd, "st": st, "en": en},
            )
        for sh_id, sa_id, op, cl in [
            (sh1, sa1, s1_start, s1_end),
            (sh3, sa3, s3_start, s3_end),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO shifts (
                        id, user_id, device_id, vehicle_plate, role, company_id,
                        opened_at, closed_at, shift_assignment_id, status
                    ) VALUES (
                        :id, :uid, :did, :plate, 'CREW', :cid, :op, :cl, :sa, 'CLOSED'
                    )
                    """
                ),
                {"id": sh_id, "uid": env["u1"], "did": env["dev_id"], "plate": env["plate"], "cid": env["comp_id"], "op": op, "cl": cl, "sa": sa_id},
            )
        conn.execute(
            text(
                """
                INSERT INTO trips (id, shift_id, direction, started_at, ended_at)
                VALUES (:t1, :s1, 'OUT', :t1s, :t1e),
                       (:t3, :s3, 'OUT', :t3s, :t3e)
                """
            ),
            {"t1": uuid.uuid4(), "s1": sh1, "t1s": t1_start, "t1e": t1_end, "t3": uuid.uuid4(), "s3": sh3, "t3s": t3_start, "t3e": t3_end},
        )

    with TestClient(app) as client:
        h1 = {"Authorization": f"Bearer {_login_staff(client, env['un1'], env['pw'])}"}
        h2 = {"Authorization": f"Bearer {_login_staff(client, env['un2'], env['pw'])}"}

        p1 = client.get("/api/v1/staff/payroll?month=2026-12", headers=h1)
        assert p1.status_code == 200, p1.text
        assert p1.json()["total_estimated_pay"] == 50_000 + 70_000  # 120,000 (rate by date!)

        p2 = client.get("/api/v1/staff/payroll?month=2026-12", headers=h2)
        assert p2.status_code == 200, p2.text
        assert p2.json()["total_estimated_pay"] == 0  # Trip started at 09:40 -> NOT counted for u2!


def test_staff_urgent_sick_leave_and_ticket_reopen_window():
    env = _seed_staff_env()
    with get_app_engine().begin() as conn:
        soon_start = datetime.now(timezone.utc) + timedelta(hours=2)
        soon_end = soon_start + timedelta(hours=8)
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, user_id, company_id, vehicle_plate, work_date, role, duty,
                    pos_holder, start_at, end_at, status
                ) VALUES (
                    :id, :uid, :cid, :plate, :wd, 'CREW', 'ATTENDANT',
                    FALSE, :st, :en, 'PUBLISHED'
                )
                """
            ),
            {
                "id": uuid.uuid4(),
                "uid": env["u1"],
                "cid": env["comp_id"],
                "plate": env["plate"],
                "wd": soon_start.date(),
                "st": soon_start,
                "en": soon_end,
            },
        )
    with TestClient(app) as client:
        h1 = {"Authorization": f"Bearer {_login_staff(client, env['un1'], env['pw'])}"}
        # < 24h non-SICK rejected
        r_bad = client.post(
            "/api/v1/staff/absences",
            json={
                "from_date": soon_start.date().isoformat(),
                "to_date": soon_start.date().isoformat(),
                "kind": "PERSONAL",
                "reason": "Việc gấp",
            },
            headers=h1,
        )
        assert r_bad.status_code == 422 and r_bad.json()["code"] == "NOTICE_TOO_SHORT"

        # < 24h SICK allowed and marked urgent=true
        r_ok = client.post(
            "/api/v1/staff/absences",
            json={
                "from_date": soon_start.date().isoformat(),
                "to_date": soon_start.date().isoformat(),
                "kind": "SICK",
                "reason": "Sốt đột ngột",
            },
            headers=h1,
        )
        assert r_ok.status_code == 201 and r_ok.json()["urgent"] is True

        # Ticket reopen within 24h works; expired window returns 409
        tid = client.post(
            "/api/v1/staff/support-tickets",
            json={"kind": "DEVICE", "description": "Lỗi màn hình"},
            headers=h1,
        ).json()["id"]
        with get_app_engine().begin() as conn:
            conn.execute(
                text(
                    "UPDATE support_tickets SET status = 'RESOLVED', handled_by = :by, "
                    "resolution = 'Đã thay linh kiện', resolved_at = now() - interval '2 hours' WHERE id = :id"
                ),
                {"id": tid, "by": env["u2"]},
            )
        assert client.post(f"/api/v1/staff/support-tickets/{tid}/reopen", json={}, headers=h1).status_code == 200

        with get_app_engine().begin() as conn:
            conn.execute(
                text(
                    "UPDATE support_tickets SET status = 'RESOLVED', handled_by = :by, "
                    "resolution = 'Đã đóng', resolved_at = now() - interval '30 hours' WHERE id = :id"
                ),
                {"id": tid, "by": env["u2"]},
            )
        re_exp = client.post(f"/api/v1/staff/support-tickets/{tid}/reopen", json={}, headers=h1)
        assert re_exp.status_code == 409 and re_exp.json()["code"] == "REOPEN_WINDOW_EXPIRED"
