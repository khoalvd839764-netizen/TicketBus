"""App Nhân viên: xem trước đơn nghỉ, /me, loại yêu cầu hỗ trợ, chuyến so với dự kiến, chờ đồng bộ."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.main import app
from app.modules.scheduling.application.staff_service import match_trips
from tests.test_dot10_be12 import _login_staff, _seed_staff_env


def _add_assignment(env, *, user, work_date, start, end, status="PUBLISHED") -> uuid.UUID:
    sa_id = uuid.uuid4()
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, user_id, company_id, vehicle_plate, work_date, role, duty, pos_holder,
                    start_at, end_at, status
                ) VALUES (
                    :id, :uid, :cid, :plate, :wd, 'CREW', 'ATTENDANT', FALSE, :st, :en, :status
                )
                """
            ),
            {
                "id": sa_id,
                "uid": env[user],
                "cid": env["comp_id"],
                "plate": env["plate"],
                "wd": work_date,
                "st": start,
                "en": end,
                "status": status,
            },
        )
    return sa_id


def _counts(user_id) -> tuple[int, int]:
    with get_app_engine().connect() as conn:
        a = conn.execute(text("SELECT COUNT(*) FROM staff_absences WHERE user_id = :u"), {"u": user_id}).scalar_one()
        n = conn.execute(text("SELECT COUNT(*) FROM notifications WHERE user_id = :u"), {"u": user_id}).scalar_one()
    return a, n


def test_absence_preview_uses_requested_range_and_writes_nothing():
    env = _seed_staff_env()
    today = date.today()
    far = today + timedelta(days=21)
    far_start = datetime.combine(far, datetime.min.time(), tzinfo=timezone.utc)
    _add_assignment(env, user="u1", work_date=far, start=far_start, end=far_start + timedelta(hours=8))
    soon = datetime.now(timezone.utc) + timedelta(hours=3)
    _add_assignment(env, user="u2", work_date=soon.date(), start=soon, end=soon + timedelta(hours=8))
    with TestClient(app) as client:
        h1 = {"Authorization": f"Bearer {_login_staff(client, env['un1'], env['pw'])}"}
        h2 = {"Authorization": f"Bearer {_login_staff(client, env['un2'], env['pw'])}"}
        before = _counts(env["u1"])
        url = f"/api/v1/staff/absences/preview?from_date={far}&to_date={far}&kind=ANNUAL"
        r = client.get(url, headers=h1)
        assert r.status_code == 200, r.text
        body = r.json()
        assert len(body["affected_shifts"]) == 1 and body["blocked_code"] is None and body["urgent"] is False
        assert _counts(env["u1"]) == before

        q = f"from_date={soon.date()}&to_date={soon.date()}"
        r = client.get(f"/api/v1/staff/absences/preview?{q}&kind=PERSONAL", headers=h2).json()
        assert r["blocked_code"] == "NOTICE_TOO_SHORT" and r["hours_until_first_shift"] in (2, 3)
        r = client.get(f"/api/v1/staff/absences/preview?{q}&kind=SICK", headers=h2).json()
        assert r["blocked_code"] is None and r["urgent"] is True

        bad = client.get(f"/api/v1/staff/absences/preview?from_date={far}&to_date={today}", headers=h1)
        assert bad.status_code == 422 and bad.json()["code"] == "VALIDATION_ERROR"
        assert client.get("/api/v1/staff/absences/preview?from_date=2027-02-30&to_date=2027-03-01", headers=h1).status_code == 422

        # Gửi và rút trả về cả đơn để app không mất trường
        c = client.post(
            "/api/v1/staff/absences",
            json={"from_date": far.isoformat(), "to_date": far.isoformat(), "kind": "ANNUAL", "reason": "Về quê"},
            headers=h1,
        )
        assert c.status_code == 201, c.text
        assert c.json()["created_at"] and len(c.json()["affected_shifts"]) == 1
        assert client.get(url, headers=h1).json()["blocked_code"] == "ABSENCE_OVERLAP"
        w = client.post(f"/api/v1/staff/absences/{c.json()['id']}/withdraw", headers=h1).json()
        assert w["status"] == "CANCELLED" and w["from_date"] == far.isoformat()


def test_me_and_ticket_kinds_device_and_notes():
    env = _seed_staff_env()
    sa = _add_assignment(
        env,
        user="u1",
        work_date=date(2026, 12, 1),
        start=datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc),
        end=datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc),
        status="DONE",
    )
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO shifts (id, user_id, device_id, vehicle_plate, role, company_id, opened_at, closed_at,
                                    shift_assignment_id, status)
                VALUES (:id, :u, :d, :p, 'CREW', :c, '2026-12-01T00:00:00Z', '2026-12-01T08:00:00Z', :sa, 'CLOSED')
                """
            ),
            {"id": uuid.uuid4(), "u": env["u1"], "d": env["dev_id"], "p": env["plate"], "c": env["comp_id"], "sa": sa},
        )
    with TestClient(app) as client:
        h1 = {"Authorization": f"Bearer {_login_staff(client, env['un1'], env['pw'])}"}
        h2 = {"Authorization": f"Bearer {_login_staff(client, env['un2'], env['pw'])}"}
        me = client.get("/api/v1/staff/me", headers=h1).json()
        assert me["full_name"] == "Nhân viên 1" and me["company_name"].startswith("Đơn vị Staff Test")
        assert me["last_device"]["id"] == str(env["dev_id"]) and me["open_shift"] is False
        assert me["phone_masked"].startswith("*")
        assert client.get("/api/v1/staff/me", headers=h2).json()["last_device"] is None

        for kind in ("ACCOUNT", "DEVICE", "NETWORK", "OTHER"):
            r = client.post("/api/v1/staff/support-tickets", json={"kind": kind, "description": "Mô tả lỗi"}, headers=h1)
            assert r.status_code == 201, r.text
            assert r.json()["kind"] == kind and r.json()["created_at"]
        assert client.post(
            "/api/v1/staff/support-tickets", json={"kind": "SHIFT", "description": "Sai loại"}, headers=h1
        ).status_code == 422

        body = {"kind": "DEVICE", "description": "Màn hình liệt", "device_id": str(env["dev_id"])}
        # Không gắn được máy mình chưa từng dùng
        assert client.post("/api/v1/staff/support-tickets", json=body, headers=h2).status_code == 422
        t = client.post("/api/v1/staff/support-tickets", json=body, headers=h1).json()
        assert t["device_name"].startswith("POS-")

        url = f"/api/v1/staff/support-tickets/{t['id']}/notes"
        assert client.post(url, json={"note": "Thêm thông tin"}, headers=h2).status_code == 404
        noted = client.post(url, json={"note": "Thêm thông tin"}, headers=h1).json()
        assert noted["description"] == "Màn hình liệt"
        assert [(m["from_it"], m["body"]) for m in noted["messages"]] == [(False, "Thêm thông tin")]


def test_trips_against_plan_and_pending_sync():
    env = _seed_staff_env()
    day = date(2026, 12, 2)
    start = datetime(2026, 12, 1, 22, 0, tzinfo=timezone.utc)  # 05:00 giờ Việt Nam
    end = start + timedelta(hours=8)
    sa = _add_assignment(env, user="u1", work_date=day, start=start, end=end, status="DONE")
    route_id, tt_id, shift_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    with get_app_engine().begin() as conn:
        route_id = conn.execute(text("SELECT id FROM routes LIMIT 1")).scalar_one_or_none() or route_id
        conn.execute(
            text(
                "INSERT INTO timetables (id, route_id, direction, day_type, mode, valid_from) "
                "VALUES (:id, :r, 'OUT', 'WEEKDAY', 'LIST', '2026-01-01')"
            ),
            {"id": tt_id, "r": route_id},
        )
        for dep in ("05:40", "07:00", "09:00"):
            pt = uuid.uuid4()
            conn.execute(
                text(
                    "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) "
                    "VALUES (:id, :t, :d, '23:00')"
                ),
                {"id": pt, "t": tt_id, "d": dep},
            )
            conn.execute(
                text("INSERT INTO shift_assignment_trips (shift_assignment_id, planned_trip_id) VALUES (:s, :p)"),
                {"s": sa, "p": pt},
            )
        conn.execute(
            text(
                """
                INSERT INTO shifts (id, user_id, device_id, vehicle_plate, role, company_id, opened_at,
                                    shift_assignment_id, status)
                VALUES (:id, :u, :d, :p, 'CREW', :c, :o, :sa, 'OPEN')
                """
            ),
            {"id": shift_id, "u": env["u1"], "d": env["dev_id"], "p": env["plate"], "c": env["comp_id"], "o": start, "sa": sa},
        )
        # 05:41 đúng giờ; 07:12 trễ 12 phút, bị đóng tự động
        for started, auto in ((datetime(2026, 12, 1, 22, 41, tzinfo=timezone.utc), False),
                              (datetime(2026, 12, 2, 0, 12, tzinfo=timezone.utc), True)):
            conn.execute(
                text(
                    "INSERT INTO trips (id, shift_id, direction, started_at, ended_at, auto_closed) "
                    "VALUES (:id, :s, 'OUT', :a, :b, :auto)"
                ),
                {"id": uuid.uuid4(), "s": shift_id, "a": started, "b": started + timedelta(minutes=40), "auto": auto},
            )
    try:
        with TestClient(app) as client:
            h1 = {"Authorization": f"Bearer {_login_staff(client, env['un1'], env['pw'])}"}
            body = client.get("/api/v1/staff/trips?month=2026-12", headers=h1).json()
            got = sorted((i["planned_departure"], i["punctuality"], i["late_minutes"], i["auto_closed"]) for i in body["items"])
            assert got == [("05:40", "ON_TIME", None, False), ("07:00", "LATE", 12, True)]
            assert [(m["planned_departure"], m["status"]) for m in body["planned_not_run"]] == [("09:00", "PENDING_SYNC")]
            assert body["sync_pending_assignments"] == [str(sa)]

            with get_app_engine().begin() as conn:
                conn.execute(text("UPDATE shifts SET status = 'CLOSED', closed_at = now() WHERE id = :id"), {"id": shift_id})
            body = client.get("/api/v1/staff/trips?month=2026-12", headers=h1).json()
            assert [m["status"] for m in body["planned_not_run"]] == ["MISSED"]
    finally:
        with get_app_engine().begin() as conn:
            conn.execute(text("UPDATE shifts SET status = 'CLOSED' WHERE id = :id"), {"id": shift_id})
            conn.execute(text("DELETE FROM shift_assignment_trips WHERE shift_assignment_id = :s"), {"s": sa})


def test_match_trips_respects_direction_and_window():
    at = datetime(2026, 12, 2, 5, 40, tzinfo=timezone.utc)
    planned = [{"id": 1, "direction": "OUT", "at": at}]
    assert match_trips(planned, [{"id": "a", "direction": "BACK", "started_at": at}], 30) == {}
    assert match_trips(planned, [{"id": "a", "direction": "OUT", "started_at": at + timedelta(minutes=31)}], 30) == {}
    assert match_trips(planned, [{"id": "a", "direction": "OUT", "started_at": at + timedelta(minutes=30)}], 30)["a"]["id"] == 1


def test_future_cashier_shift_not_paid_on_web_and_app():
    """Ca quầy chưa bắt đầu: Web Admin và App Nhân viên đều chưa cộng giờ."""
    from sqlalchemy.orm import Session

    from app.core.security import DataScope, RoleGrant
    from app.modules.scheduling.application.be09_service import Be09Service
    from app.modules.scheduling.application.staff_service import StaffAppService
    from tests.test_review_part1_counter import _setup_env

    env = _setup_env(assign_cashier=False)
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, company_id, work_date, role, pos_holder, start_at, end_at, "
                "counter_location, status) VALUES (gen_random_uuid(), :u, :c, '2032-05-05', 'CASHIER', FALSE, "
                "'2032-05-05 01:00+00', '2032-05-05 09:00+00', 'Q1', 'PUBLISHED')"
            ),
            {"u": env["cashier_id"], "c": env["comp_id"]},
        )

    def scope(role: str, sc: str | None) -> DataScope:
        return DataScope(
            user_id=env["cashier_id"], session_id=env["cashier_id"], client="admin", company_id=env["comp_id"],
            roles=(RoleGrant(role=role, scope=sc),), device_id=None, global_access=False,
        )

    with Session(get_app_engine()) as db:
        web = Be09Service(db).payroll_preview(scope("MANAGER", "COMPANY"), month="2032-05")
        app_view = StaffAppService(db).get_payroll(scope("CASHIER", None), "2032-05")
    assert web["items"] == [] and app_view["items"] == []
