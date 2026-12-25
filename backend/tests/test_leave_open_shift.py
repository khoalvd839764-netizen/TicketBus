"""Ca đang mở chỉ chặn xin nghỉ cho ngày của ca đó, không chặn ngày khác."""

import uuid
from datetime import timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.modules.scheduling.application.staff_service import StaffAppService
from tests.test_dot8_be09 import _mk_company, _mk_route, _mk_user, _scope
from tests.vn_time import vn_today


def test_open_shift_blocks_only_its_own_day():
    today = vn_today()
    with get_app_engine().begin() as conn:
        cid = _mk_company(conn, "LEAVE")
        crew = _mk_user(conn, cid, "CREW")
        rid = _mk_route(conn, cid)
        sa = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty,"
                " pos_holder, start_at, end_at, status) VALUES (:id, :u, :r, :c, '51B-LV', :d, 'CREW', 'ATTENDANT',"
                " TRUE, now(), now() + interval '4 hours', 'OPEN')"
            ),
            {"id": sa, "u": crew, "r": rid, "c": cid, "d": today},
        )
        device = uuid.uuid4()
        conn.execute(
            text("INSERT INTO devices (id, company_id, kind, name, public_key, status) VALUES (:d, :c, 'POS', 'POS-LV', :pk, 'ACTIVE')"),
            {"d": device, "c": cid, "pk": device.bytes},
        )
        conn.execute(
            text(
                "INSERT INTO shifts (id, user_id, company_id, route_id, shift_assignment_id, vehicle_plate, role, status,"
                " opened_at, device_id) VALUES (:id, :u, :c, :r, :sa, '51B-LV', 'CREW', 'OPEN', now(), :dev)"
            ),
            {"id": uuid.uuid4(), "u": crew, "c": cid, "r": rid, "sa": sa, "dev": device},
        )
    scope = _scope(crew, {"CREW"}, company_id=cid)
    with Session(get_app_engine()) as db:
        svc = StaffAppService(db)
        later = today + timedelta(days=3)
        assert svc.preview_absence(scope, later, later, "ANNUAL")["blocked_code"] is None
        for first, last in ((today, today), (today, later), (today - timedelta(days=1), today)):
            assert svc.preview_absence(scope, first, last, "SICK")["blocked_code"] == "SHIFT_ALREADY_OPEN"
