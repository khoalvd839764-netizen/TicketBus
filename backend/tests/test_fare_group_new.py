"""Thêm nhóm giá qua luồng duyệt (kind FARE, target_key fare_group:new:<mã>)."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from tests.vn_time import vn_today
from app.modules.reporting.application.be08_service import Be08Service
from tests.test_dot7_be08 import _create_user, _session_scope, db_ready  # noqa: F401

pytestmark = pytest.mark.usefixtures("db_ready")


def test_create_fare_group_through_approval():
    engine = get_app_engine()
    with engine.begin() as conn:
        center = _create_user(conn, f"0971{str(uuid.uuid4().int)[:6]}", "Center FG", "MANAGER", "CENTER_OPS")
        admin = _create_user(conn, f"0972{str(uuid.uuid4().int)[:6]}", "Admin FG", "ADMIN")
        route_id = conn.execute(text("SELECT route_id FROM route_versions LIMIT 1")).scalar_one()
    center_scope = _session_scope(center, "MANAGER:CENTER_OPS")
    admin_scope = _session_scope(admin, "ADMIN")

    eff = vn_today() + timedelta(days=30)
    name = f"Nhóm thử {uuid.uuid4().hex[:6]}"
    after = {
        "name": f"  {name}  ",
        "base_fare": 9000,
        "bands": [{"from_stops": 1, "to_stops": 5, "fare": 6000}, {"from_stops": 6, "to_stops": None, "fare": 9000}],
    }

    def create(svc, **kw):
        args = dict(
            kind="FARE",
            target_key=f"fare_group:new:{uuid.uuid4().hex[:8]}",
            company_id=None,
            after=after,
            reason="Thêm nhóm",
            decision_no="QĐ-1",
            effective_from=eff,
            submit=True,
        )
        args.update(kw)
        return svc.create_change_request(center_scope, **args)

    with Session(engine) as db:
        svc = Be08Service(db)
        for bad, code in (
            ({"decision_no": ""}, "DECISION_NO_REQUIRED"),
            ({"after": {**after, "name": "  "}}, "VALIDATION_ERROR"),
            ({"after": {"name": name}}, "VALIDATION_ERROR"),
        ):
            with pytest.raises(Exception) as exc:
                create(svc, **bad)
            assert exc.value.code == code
        cr = create(svc)
        assert cr["status"] == "PENDING" and cr["affected_routes"] == []
        # Trùng tên với yêu cầu đang chờ
        with pytest.raises(Exception) as exc:
            create(svc, after={**after, "name": name.upper()})
        assert exc.value.code == "PENDING_CHANGE_EXISTS"

    with Session(engine) as db:
        assert Be08Service(db).approve_change_request(admin_scope, uuid.UUID(cr["id"]))["status"] == "APPROVED"

    with Session(engine) as db:
        svc = Be08Service(db)
        group = next(g for g in svc.get_meta()["fare_groups"] if g["name"] == name)
        # Chưa tới ngày hiệu lực vẫn phải thấy đúng giá sắp áp dụng, không phải 0đ
        assert group["base_fare"] == 9000 and group["valid_from"] == eff.isoformat()
        rows = db.execute(
            text("SELECT count(*) FROM fare_stop_bands WHERE fare_group_id = :id AND valid_from = :d"),
            {"id": group["id"], "d": eff},
        ).scalar_one()
        assert rows == 2
        with pytest.raises(Exception) as exc:
            create(svc)
        assert exc.value.code == "VALIDATION_ERROR"  # tên đã có

        route = dict(kind="ROUTE", target_key=f"route:{route_id}", after={"fare_group_id": group["id"]}, submit=False)
        with pytest.raises(Exception) as exc:
            create(svc, effective_from=eff - timedelta(days=1), **route)
        assert "chưa có giá" in exc.value.detail
        assert create(svc, effective_from=eff, **route)["status"] == "DRAFT"
