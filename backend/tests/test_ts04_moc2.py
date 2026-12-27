"""TS04: Kiểm thử nghiệm thu tích hợp Mốc 2 (BE07-BE10, BE13 liên thông)."""
from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.security import DataScope, RoleGrant
from app.modules.identity.application.be10_service import Be10Service
from app.modules.reporting.application.be08_service import Be08Service
from app.modules.reporting.application.service import ReportingService
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import (
    AssignShiftBody,
    CreatePayRateBody,
    CreateTimetableBody,
    GenerateShiftsBody,
    ReplaceShiftBody,
    ReviewAbsenceBody,
)


def _scope(uid: uuid.UUID, roles: set[str], company_id: uuid.UUID | None = None, global_access: bool = False) -> DataScope:
    return DataScope(
        user_id=uid,
        session_id=uuid.uuid4(),
        client="admin",
        roles=tuple(RoleGrant(*r.split(":", 1)) for r in roles),
        company_id=company_id,
        global_access=global_access,
    )


def test_ts04_end_to_end_timetable_dispatch_adherence_payroll_and_company_lifecycle():
    """Luồng liên thông Mốc 2:
    Lập hồ sơ đơn vị -> Admin duyệt -> đủ điều kiện tự ACTIVE -> tạo lịch chạy -> sinh ca ->
    gán người -> báo vắng -> thay người -> chạy chuyến thực tế -> báo cáo đúng lịch -> tính lương tạm tính.
    """
    today = date.today()
    # Chọn ngày Thứ Hai tuần sau (WEEKDAY) trong thời hạn hợp đồng
    work_day = today + timedelta(days=(7 - today.weekday()) % 7 + 7)
    with get_app_engine().begin() as conn:
        center = uuid.uuid4()
        admin = uuid.uuid4()
        for uid, role, sc, tag in [(center, "MANAGER", "CENTER_OPS", "c"), (admin, "ADMIN", None, "a")]:
            conn.execute(
                text("INSERT INTO users (id, phone, username, full_name, status) VALUES (:i, :p, :u, :f, 'ACTIVE')"),
                {"i": uid, "p": f"096{int(uid.hex[:7], 16) % 10000000:07d}", "u": f"ts4_{tag}_{uid.hex[:5]}", "f": f"TS4 {tag}"},
            )
            conn.execute(text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"), {"u": uid, "r": role, "s": sc})

        fg = uuid.uuid4()
        rid = uuid.uuid4()
        conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:i, :n)"), {"i": fg, "n": f"FG-TS4-{fg.hex[:5]}"})
        conn.execute(text("INSERT INTO routes (id, network, ref, name) VALUES (:i, 'HCMC', :r, 'Tuyen TS04')"), {"i": rid, "r": f"T4{rid.hex[:3]}"})
        conn.execute(
            text("INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) VALUES (:i, :r, :f, 'FLAT', '2025-01-01')"),
            {"i": uuid.uuid4(), "r": rid, "f": fg},
        )

    import base64
    _png_1x1 = base64.b64encode(
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    ).decode("ascii")
    bc = f"034{uuid.uuid4().hex[:7]}"
    with Session(get_app_engine()) as db:
        center_scope = _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True)
        doc_key = Be10Service(db).upload_company_document(center_scope, _png_1x1)["document_key"]
        # 1. Onboarding đơn vị mới qua ChangeRequests kind=COMPANY
        cr = Be08Service(db).create_change_request(
            center_scope,
            kind="COMPANY",
            target_key=f"company:new:{bc}",
            company_id=None,
            after={
                "name": "Don vi TS04",
                "business_code": bc,
                "address": "TP.HCM",
                "legal_representative": "Le Van TS4",
                "license_no": f"GP-TS4-{bc[-5:]}",
                "license_issued_at": "2025-01-01",
                "license_issuer": "So GTVT",
                "license_document_url": doc_key,
                "has_bus_type": True,
                "contract": {
                    "contract_no": f"HD-TS4-{bc[-5:]}",
                    "award_type": "TENDER",
                    "decision_no": "QD-TS4",
                    "starts_on": today.isoformat(),
                    "ends_on": (today + timedelta(days=180)).isoformat(),
                    "route_ids": [str(rid)],
                },
            },
            reason="Nghiem thu TS04",
            decision_no="QD-TS4",
            effective_from=None,
            submit=True,
        )
        Be08Service(db).approve_change_request(_scope(admin, {"ADMIN"}, global_access=True), uuid.UUID(cr["id"]))

    with get_app_engine().begin() as conn:
        cid = conn.execute(text("SELECT id FROM transport_companies WHERE business_code = :bc"), {"bc": bc}).scalar_one()
        # Tạo 2 Quản lý + 1 IT có phiên đăng nhập + 2 tiếp viên
        staff_ids: list[uuid.UUID] = []
        for role, sc, with_sess in [
            ("MANAGER", "COMPANY", True),
            ("MANAGER", "COMPANY", True),
            ("IT", None, True),
            ("CREW", None, False),
            ("CREW", None, False),
        ]:
            u = uuid.uuid4()
            conn.execute(
                text("INSERT INTO users (id, phone, username, full_name, company_id, status) VALUES (:i, :p, :u, :f, :c, 'ACTIVE')"),
                {"i": u, "p": f"095{int(u.hex[:7], 16) % 10000000:07d}", "u": f"ts4s_{u.hex[:6]}", "f": f"NV {u.hex[:4]}", "c": cid},
            )
            conn.execute(text("INSERT INTO user_roles (user_id, role, scope) VALUES (:u, :r, :s)"), {"u": u, "r": role, "s": sc})
            if with_sess:
                conn.execute(
                    text("INSERT INTO sessions (id, user_id, client, refresh_hash, expires_at) VALUES (:s, :u, 'admin', :h, now()+interval '1 day')"),
                    {"s": uuid.uuid4(), "u": u, "h": f"h-{u.hex}"},
                )
            staff_ids.append(u)
        mgr, crew1, crew2 = staff_ids[0], staff_ids[3], staff_ids[4]
        dev_id = uuid.uuid4()
        conn.execute(
            text("INSERT INTO devices (id, company_id, kind, name, public_key, status) VALUES (:d, :c, 'POS', 'POS-TS4', :pk, 'ACTIVE')"),
            {"d": dev_id, "c": cid, "pk": b"ts4-pk"},
        )

    with Session(get_app_engine()) as db:
        mgr_sc = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)
        ctr_sc = _scope(center, {"MANAGER:CENTER_OPS"}, global_access=True)

        # 2. Thêm xe -> đơn vị tự chuyển ACTIVE
        v = Be10Service(db).create_vehicle(
            mgr_sc, plate=f"51B-T4{bc[-3:]}", seats=45, badge_no=f"PH-T4{bc[-3:]}", badge_expires_on=today + timedelta(days=300)
        )
        assert v["company_activated"] is True

        # 3. Đặt đơn giá lương 60.000đ/chuyến cho tiếp viên
        Be09Service(db).create_pay_rate(
            mgr_sc, CreatePayRateBody(duty="ATTENDANT", unit="TRIP", rate=60000, valid_from=today)
        )

        # 4. Tạo lịch chạy & sinh ca cho work_day
        Be09Service(db).create_timetable(
            ctr_sc,
            CreateTimetableBody(
                route_id=rid,
                direction="OUT",
                day_type="WEEKDAY",
                mode="HEADWAY",
                headway_rules={"first_time": "06:00", "last_time": "08:00", "headway_min": 60, "duration_min": 45},
                valid_from=today + timedelta(days=2),
            ),
        )
        gen = Be09Service(db).generate_shifts_from_timetable(
            mgr_sc, GenerateShiftsBody(route_id=rid, work_date=work_day, num_vehicles=1, vehicle_plates=[v["plate"]])
        )
        assert len(gen["items"]) == 1 and gen["items"][0]["planned_trip_count"] == 3
        sa_id = uuid.UUID(gen["items"][0]["id"])

        # 5. Gán crew1 -> báo vắng -> thay bằng crew2
        Be09Service(db).assign_shift(mgr_sc, sa_id, AssignShiftBody(user_id=crew1))
        abs_res = Be09Service(db).mark_absent(mgr_sc, sa_id, "Nghi dot xuat")
        assert any(r["id"] == str(crew2) for r in abs_res["replacements"])
        Be09Service(db).replace_shift_staff(mgr_sc, sa_id, ReplaceShiftBody(user_id=crew2))

    # 6. Giả lập crew2 mở ca và chạy 2 chuyến thực tế (đúng giờ 06:00 và trễ 10 phút 07:10)
    with get_app_engine().begin() as conn:
        sh_id = uuid.uuid4()
        t_open = datetime(work_day.year, work_day.month, work_day.day, 5, 50, tzinfo=timezone(timedelta(hours=7))).astimezone(timezone.utc)
        t_trip1 = datetime(work_day.year, work_day.month, work_day.day, 6, 2, tzinfo=timezone(timedelta(hours=7))).astimezone(timezone.utc)
        t_trip2 = datetime(work_day.year, work_day.month, work_day.day, 7, 10, tzinfo=timezone(timedelta(hours=7))).astimezone(timezone.utc)
        conn.execute(
            text(
                "INSERT INTO shifts (id, device_id, user_id, company_id, route_id, vehicle_plate, status, opened_at, closed_at, role, shift_assignment_id) "
                "VALUES (:sh, :d, :u, :c, :r, :p, 'CLOSED', :o, :cl, 'CREW', :sa)"
            ),
            {"sh": sh_id, "d": dev_id, "u": crew2, "c": cid, "r": rid, "p": v["plate"], "o": t_open, "cl": t_trip2 + timedelta(hours=1), "sa": sa_id},
        )
        conn.execute(
            text("INSERT INTO trips (id, shift_id, direction, started_at, ended_at) VALUES (:t1, :sh, 'OUT', :s1, :e1), (:t2, :sh, 'OUT', :s2, :e2)"),
            {"t1": uuid.uuid4(), "t2": uuid.uuid4(), "sh": sh_id, "s1": t_trip1, "e1": t_trip1 + timedelta(minutes=45), "s2": t_trip2, "e2": t_trip2 + timedelta(minutes=45)},
        )

    with Session(get_app_engine()) as db:
        mgr_sc = _scope(mgr, {"MANAGER:COMPANY"}, company_id=cid)
        # 7. Kiểm báo cáo đúng lịch: 3 kế hoạch -> 1 đúng giờ (06:02), 1 trễ (07:10), 1 bỏ chuyến (08:00)
        # work_day là tuần sau: xem từ cuối ngày đó, vì chuyến chưa tới giờ không tính là bỏ chuyến
        end_of_day = datetime.combine(work_day, time(23, 59), tzinfo=ZoneInfo("Asia/Ho_Chi_Minh"))
        adh = ReportingService(db).get_schedule_adherence_report(
            mgr_sc, from_date=work_day, to_date=work_day, route_id=str(rid), now=end_of_day
        )
        assert adh["total_planned"] == 3
        assert adh["on_time"] == 1 and adh["late"] == 1 and adh["missed"] == 1

        # 8. Kiểm lương tạm tính: crew2 chạy 2 chuyến x 60.000đ = 120.000đ; crew1 = 0
        pay = Be09Service(db).payroll_preview(mgr_sc, month=work_day.strftime("%Y-%m"))
        p2 = next(x for x in pay["items"] if x["user_id"] == str(crew2))
        assert p2["trips_count"] == 2 and p2["estimated_pay"] == 120000
        assert all(x["user_id"] != str(crew1) for x in pay["items"])
