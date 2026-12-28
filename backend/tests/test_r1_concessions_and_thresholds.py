"""Kiểm thử: (1) full_name + phone_masked cho hồ sơ HSSV, (2) ngưỡng phân ca mới."""
from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import create_access_token
from app.main import create_app
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.application.service import SchedulingService
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    GenerateShiftsBody,
    MoveShiftTripsBody,
    ReplaceShiftBody,
)
from app.modules.scheduling.domain.models import CreateAssignmentRequest
from tests.test_dot8_be09 import _mk_company, _mk_route, _mk_user, _mk_vehicle, _scope
from tests.test_it_support_actions import _mk_session

client = TestClient(create_app())
VN_TZ = ZoneInfo(get_settings().business_timezone)


def _auth(user_id: uuid.UUID, role_client: str = "admin") -> dict[str, str]:
    sid = _mk_session(user_id, role_client)
    return {"Authorization": f"Bearer {create_access_token(session_id=sid, user_id=user_id, client=role_client)}"}


def test_concession_applications_pii_only_for_center_care():
    raw_phone = f"097{uuid.uuid4().int % 10**7:07d}"
    full_name = f"Học Sinh {uuid.uuid4().hex[:5]}"
    app_id = uuid.uuid4()
    with get_app_engine().begin() as conn:
        pax = _mk_user(conn, None, "PASSENGER")
        conn.execute(
            text("UPDATE users SET phone = :p, full_name = :fn WHERE id = :u"),
            {"p": raw_phone, "fn": full_name, "u": pax},
        )
        care = _mk_user(conn, None, "MANAGER", "CENTER_CARE")
        ops = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
        admin = _mk_user(conn, None, "ADMIN")
        conn.execute(
            text(
                "INSERT INTO card_applications (id, user_id, kind, school, school_year, document_url, status) "
                "VALUES (:id, :u, 'STUDENT', 'THPT Test', '2026-2027', 'doc.jpg', 'SUBMITTED')"
            ),
            {"id": app_id, "u": pax},
        )

    care_hdr = _auth(care)
    admin_hdr = _auth(admin)
    ops_hdr = _auth(ops)
    pax_hdr = _auth(pax, "passenger")

    # CENTER_CARE: list & detail return full_name and masked phone (never raw phone)
    care_list = client.get("/api/v1/admin/concession-applications?limit=100", headers=care_hdr)
    assert care_list.status_code == 200
    care_item = next(x for x in care_list.json()["items"] if x["id"] == str(app_id))
    assert care_item["full_name"] == full_name
    assert care_item["phone_masked"].endswith(raw_phone[-3:])
    assert raw_phone not in care_item["phone_masked"]

    care_detail = client.get(f"/api/v1/admin/concession-applications/{app_id}", headers=care_hdr)
    assert care_detail.status_code == 200
    assert care_detail.json()["full_name"] == full_name
    assert care_detail.json()["phone_masked"].endswith(raw_phone[-3:])

    # ADMIN (without CENTER_CARE): list & detail do NOT contain full_name or phone_masked
    admin_list = client.get("/api/v1/admin/concession-applications?limit=100", headers=admin_hdr)
    assert admin_list.status_code == 200
    admin_item = next(x for x in admin_list.json()["items"] if x["id"] == str(app_id))
    assert "full_name" not in admin_item
    assert "phone_masked" not in admin_item

    admin_detail = client.get(f"/api/v1/admin/concession-applications/{app_id}", headers=admin_hdr)
    assert admin_detail.status_code == 200
    assert "full_name" not in admin_detail.json()
    assert "phone_masked" not in admin_detail.json()

    # CENTER_OPS: 403
    assert client.get("/api/v1/admin/concession-applications", headers=ops_hdr).status_code == 403
    assert client.get(f"/api/v1/admin/concession-applications/{app_id}", headers=ops_hdr).status_code == 403

    # Passenger list: unchanged, no admin PII fields
    pax_list = client.get("/api/v1/passenger/concession-applications", headers=pax_hdr)
    assert pax_list.status_code == 200
    pax_item = next(x for x in pax_list.json()["items"] if x["id"] == str(app_id))
    assert "phone_masked" not in pax_item


def test_ops_settings_defaults_and_fallback_when_keys_missing():
    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        cfg = svc.get_ops_settings()
        assert cfg["MIN_REST_HOURS"] == "12"
        assert cfg["MAX_WORK_HOURS_WEEK"] == "48"
        assert cfg["MAX_DRIVING_CONTINUOUS_HOURS"] == "4"

    # Mô phỏng chưa chạy migration 0039: xóa tạm hai khóa mới rồi đọc lại (dùng rollback)
    with get_app_engine().connect() as conn:
        trans = conn.begin()
        conn.execute(text("DELETE FROM ops_settings WHERE key IN ('MAX_WORK_HOURS_WEEK', 'MAX_DRIVING_CONTINUOUS_HOURS', 'MIN_REST_HOURS')"))
        with Session(bind=conn) as db:
            cfg = Be09Service(db).get_ops_settings()
            assert cfg["MIN_REST_HOURS"] == "12"
            assert cfg["MAX_WORK_HOURS_WEEK"] == "48"
            assert cfg["MAX_DRIVING_CONTINUOUS_HOURS"] == "4"
        trans.rollback()

    # Kiểm validation khi cập nhật ngưỡng mới
    with get_app_engine().begin() as conn:
        ops = _mk_user(conn, None, "MANAGER", "CENTER_OPS")
    ops_hdr = _auth(ops)
    bad = client.put("/api/v1/admin/ops-settings", headers=ops_hdr, json={"settings": {"MAX_DRIVING_CONTINUOUS_HOURS": "20"}})
    assert bad.status_code == 422


def test_rest_12h_and_weekly_48h_soft_constraints():
    today_vn = datetime.now(VN_TZ).date()
    # Chọn thứ Hai tuần sau để kiểm sạch tuần Thứ Hai–Chủ nhật
    next_mon = today_vn + timedelta(days=(7 - today_vn.weekday()))

    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "THR")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        crew = _mk_user(conn, cid, "CREW")
        rid = _mk_route(conn, cid)
        p1, p2 = f"51B-{uuid.uuid4().hex[:5].upper()}", f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, p1)
        _mk_vehicle(conn, cid, p2)

    mscope = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)

    # 1. Nghỉ 11h (< 12h) cảnh báo; nghỉ 12h không cảnh báo
    with Session(get_app_engine()) as db:
        svc = SchedulingService(db)
        # Thứ Hai 08:00–16:00 (8h)
        s1 = datetime.combine(next_mon, time(8, 0), tzinfo=VN_TZ)
        e1 = datetime.combine(next_mon, time(16, 0), tzinfo=VN_TZ)
        svc.create_admin_assignment(
            mscope,
            CreateAssignmentRequest(user_id=crew, role="CREW", duty="ATTENDANT", pos_holder=True, route_id=rid, vehicle_plate=p1, start_at=s1, end_at=e1),
        )
        # Thứ Ba 03:00–11:00 -> nghỉ đúng 11h (< 12h)
        s2_bad = datetime.combine(next_mon + timedelta(days=1), time(3, 0), tzinfo=VN_TZ)
        e2_bad = datetime.combine(next_mon + timedelta(days=1), time(11, 0), tzinfo=VN_TZ)
        with pytest.raises(ProblemException) as ex_rest:
            svc.create_admin_assignment(
                mscope,
                CreateAssignmentRequest(user_id=crew, role="CREW", duty="ATTENDANT", pos_holder=True, route_id=rid, vehicle_plate=p1, start_at=s2_bad, end_at=e2_bad),
            )
        assert ex_rest.value.code == "SOFT_CONSTRAINT_WARNING"
        assert "12" in ex_rest.value.detail

        # Thứ Ba 04:00–12:00 -> nghỉ đúng 12h, hợp lệ
        s2_ok = datetime.combine(next_mon + timedelta(days=1), time(4, 0), tzinfo=VN_TZ)
        e2_ok = datetime.combine(next_mon + timedelta(days=1), time(12, 0), tzinfo=VN_TZ)
        svc.create_admin_assignment(
            mscope,
            CreateAssignmentRequest(user_id=crew, role="CREW", duty="ATTENDANT", pos_holder=True, route_id=rid, vehicle_plate=p1, start_at=s2_ok, end_at=e2_ok),
        )

        # 2. Thứ Tư..Thứ Bảy mỗi ngày 8h -> tổng T2..T7 = 48h (ok)
        for day_off in (2, 3, 4, 5):
            d = next_mon + timedelta(days=day_off)
            svc.create_admin_assignment(
                mscope,
                CreateAssignmentRequest(
                    user_id=crew,
                    role="CREW",
                    duty="ATTENDANT",
                    pos_holder=True,
                    route_id=rid,
                    vehicle_plate=p1,
                    start_at=datetime.combine(d, time(6, 0), tzinfo=VN_TZ),
                    end_at=datetime.combine(d, time(14, 0), tzinfo=VN_TZ),
                ),
            )
        db.commit()

    # Chủ nhật thêm 4h -> tổng 52/48h -> cảnh báo SOFT_CONSTRAINT_WARNING, kèm override_reason thì lưu được
    sun = next_mon + timedelta(days=6)
    with Session(get_app_engine()) as db:
        svc = SchedulingService(db)
        with pytest.raises(ProblemException) as ex_wk:
            svc.create_admin_assignment(
                mscope,
                CreateAssignmentRequest(
                    user_id=crew,
                    role="CREW",
                    duty="ATTENDANT",
                    pos_holder=True,
                    route_id=rid,
                    vehicle_plate=p2,
                    start_at=datetime.combine(sun, time(6, 0), tzinfo=VN_TZ),
                    end_at=datetime.combine(sun, time(10, 0), tzinfo=VN_TZ),
                ),
            )
        assert ex_wk.value.code == "SOFT_CONSTRAINT_WARNING"
        assert "52.0/48" in ex_wk.value.detail

        # Thứ Hai tuần kế tiếp (khác tuần!) thêm 8h -> KHÔNG bị cảnh báo 48h
        mon2 = next_mon + timedelta(days=7)
        created_next_week = svc.create_admin_assignment(
            mscope,
            CreateAssignmentRequest(
                user_id=crew,
                role="CREW",
                duty="ATTENDANT",
                pos_holder=True,
                route_id=rid,
                vehicle_plate=p2,
                start_at=datetime.combine(mon2, time(6, 0), tzinfo=VN_TZ),
                end_at=datetime.combine(mon2, time(14, 0), tzinfo=VN_TZ),
            ),
        )
        assert created_next_week["warnings"] == []
        db.commit()

    # Áp cả cho đường replace / assign
    with get_app_engine().begin() as conn:
        sa_sun = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                "VALUES (:id, NULL, :r, :c, :p, :wd, 'CREW', 'ATTENDANT', FALSE, :s, :e, 'DRAFT')"
            ),
            {
                "id": sa_sun,
                "r": rid,
                "c": cid,
                "p": p2,
                "wd": sun,
                "s": datetime.combine(sun, time(6, 0), tzinfo=VN_TZ).astimezone(timezone.utc),
                "e": datetime.combine(sun, time(10, 0), tzinfo=VN_TZ).astimezone(timezone.utc),
            },
        )
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex_rep:
            Be09Service(db).replace_shift_staff(mscope, sa_sun, ReplaceShiftBody(user_id=crew))
        assert ex_rep.value.code == "SOFT_CONSTRAINT_WARNING"
        assert "48" in ex_rep.value.detail


def test_continuous_driving_4h_driver_only_and_auto_generate():
    today_vn = datetime.now(VN_TZ).date()
    work_day = today_vn + timedelta(days=14)
    day_type = "SATURDAY" if work_day.weekday() == 5 else "SUNDAY_HOLIDAY" if work_day.weekday() == 6 else "WEEKDAY"

    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "DRV")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        driver = _mk_user(conn, cid, "CREW")
        attendant = _mk_user(conn, cid, "CREW")
        rid = _mk_route(conn, cid)
        plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
        _mk_vehicle(conn, cid, plate)

        # Tạo lịch chạy với 2 chuyến 2h10m cách nhau 10 phút (< 15 phút -> 4h20m liên tục!)
        tt_id = uuid.uuid4()
        pt1, pt2, pt3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO timetables (id, route_id, direction, day_type, mode, headway_rules, valid_from) "
                "VALUES (:id, :r, 'OUT', :dt, 'LIST', '{}'::jsonb, :vf)"
            ),
            {"id": tt_id, "r": rid, "dt": day_type, "vf": work_day - timedelta(days=2)},
        )
        conn.execute(
            text(
                "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) VALUES "
                "(:p1, :t, '06:00', '08:10'), "
                "(:p2, :t, '08:20', '10:30'), "
                "(:p3, :t, '10:45', '12:55')"
            ),
            {"p1": pt1, "p2": pt2, "p3": pt3, "t": tt_id},
        )

    mscope = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)

    # 1. Chia ca tự động cho DRIVER với 1 xe: KHÔNG được tự nhét 2 chuyến cách 10 phút vượt 4h!
    with Session(get_app_engine()) as db:
        gen = Be09Service(db).generate_shifts_from_timetable(
            mscope,
            GenerateShiftsBody(route_id=rid, work_date=work_day, num_vehicles=1, vehicle_plates=[plate], duty="DRIVER"),
        )
        assert len(gen["items"]) == 1
        assert gen["items"][0]["planned_trip_count"] == 2  # pt1 (06:00-08:10) + pt3 (10:45-12:55, nghỉ > 15m)
        unassigned_ids = {u["planned_trip_id"] for u in gen["unassigned_trips"]}
        assert str(pt2) in unassigned_ids
        assert any("lái liên tục" in w for w in gen["warnings"])
        sa_drv_id = uuid.UUID(gen["items"][0]["id"])

    # 2. Chuyển pt2 vào ca DRIVER đang có pt1+pt3 -> vượt 4h lái liên tục -> 422 SOFT_CONSTRAINT_WARNING
    with Session(get_app_engine()) as db:
        with pytest.raises(ProblemException) as ex_move:
            Be09Service(db).move_shift_trips(mscope, sa_drv_id, MoveShiftTripsBody(planned_trip_ids=[pt2]))
        assert ex_move.value.code == "SOFT_CONSTRAINT_WARNING"
        assert "lái xe liên tục" in ex_move.value.detail

    # 3. Gán ca có pt1+pt2 (nghỉ 10 phút): cảnh báo cho DRIVER, KHÔNG cảnh báo cho ATTENDANT
    sa_drv2, sa_att2 = uuid.uuid4(), uuid.uuid4()
    day2 = work_day + timedelta(days=7)
    day3 = day2 + timedelta(days=7)
    with get_app_engine().begin() as conn:
        for sid, duty, wd in ((sa_drv2, "DRIVER", day2), (sa_att2, "ATTENDANT", day3)):
            s_at = datetime.combine(wd, time(6, 0), tzinfo=VN_TZ).astimezone(timezone.utc)
            e_at = datetime.combine(wd, time(10, 30), tzinfo=VN_TZ).astimezone(timezone.utc)
            conn.execute(
                text(
                    "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, start_at, end_at, status) "
                    "VALUES (:id, NULL, :r, :c, :p, :wd, 'CREW', :duty, FALSE, :s, :e, 'DRAFT')"
                ),
                {"id": sid, "r": rid, "c": cid, "p": plate, "wd": wd, "duty": duty, "s": s_at, "e": e_at},
            )
            conn.execute(
                text("INSERT INTO shift_assignment_trips (shift_assignment_id, planned_trip_id) VALUES (:sa, :p1), (:sa, :p2)"),
                {"sa": sid, "p1": pt1, "p2": pt2},
            )

    with Session(get_app_engine()) as db:
        svc = Be09Service(db)
        with pytest.raises(ProblemException) as ex_drv:
            svc.assign_shift(mscope, sa_drv2, AssignShiftBody(user_id=driver))
        assert ex_drv.value.code == "SOFT_CONSTRAINT_WARNING"
        assert "lái xe liên tục" in ex_drv.value.detail

        ok_att = svc.assign_shift(mscope, sa_att2, AssignShiftBody(user_id=attendant))
        assert ok_att["status"] == "PUBLISHED"
        assert ok_att["warnings"] == []
