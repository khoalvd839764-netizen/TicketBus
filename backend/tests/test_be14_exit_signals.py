"""BE14: khách bấm xuống xe thì đúng POS của chuyến nhận tín hiệu; không động tới tiền."""
from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.pos_ops.application.exit_signal_service import run_exit_signal_cleanup_job
from test_dot6_fixes import _balance, _exit, _one, _parallel, _passenger, _route, _scan, _shift, _sql, _stop_route

PAX = "/api/v1/passenger/exit-signals"
POS = "/api/v1/pos/exit-signals"


def _press(client, pax, scan_id, point=None, **extra):
    body = {"signal_id": str(uuid.uuid4()), "scan_on_id": scan_id, **extra}
    if point:
        body = {"lat": point[0], "lng": point[1], "accuracy_m": 10, **body}
    return client.post(PAX, headers=pax["headers"], json=body)


def _poll(ctx, trip_id):
    return ctx["client"].get(POS, headers=ctx["pos_headers"], params={"trip_id": trip_id})


def _code(r):
    return r.status_code, r.json()["code"]


@pytest.fixture
def ride():
    client = TestClient(app)
    route = _stop_route()
    ctx, trip = _shift(client, route), str(uuid.uuid4())
    pax = _passenger(client)
    scan = _scan(ctx, pax["id"], ago=60, trip_id=trip)["scan_id"]
    return {"client": client, "route": route, "ctx": ctx, "trip": trip, "pax": pax, "scan": scan}


def test_press_reaches_pos_of_that_trip_without_touching_money(ride):
    c, pax, stops = ride["client"], ride["pax"], ride["route"]["stops"]
    before = _balance(pax)
    r = _press(c, pax, ride["scan"], stops[2])
    assert r.status_code == 200, r.text
    sent = r.json()
    assert (sent["stop"], sent["delivered"]) == ({"seq": 3, "name": "Trạm 3"}, False)
    url = f"{PAX}/{sent['signal_id']}"
    assert c.get(url, headers=pax["headers"]).json()["delivered"] is False

    items = _poll(ride["ctx"], ride["trip"]).json()["items"]
    assert [(i["id"], i["stop"]) for i in items] == [(sent["signal_id"], {"seq": 3, "name": "Trạm 3"})]
    assert set(items[0]) == {"id", "stop", "created_at"}  # không lộ khách hay lượt
    assert c.get(url, headers=pax["headers"]).json()["delivered"] is True

    # Hỏi lại vẫn trả trong thời hạn, giữ nguyên giờ nhận đầu tiên
    at = _one("SELECT delivered_at FROM exit_signals WHERE id=:i", i=sent["signal_id"])
    assert len(_poll(ride["ctx"], ride["trip"]).json()["items"]) == 1
    assert _one("SELECT delivered_at FROM exit_signals WHERE id=:i", i=sent["signal_id"]) == at
    assert _balance(pax) == before
    assert _one("SELECT count(*) FROM scan_logs WHERE matched_on_id=:s", s=ride["scan"]) == 0


def test_refund_works_the_same_after_signal(ride):
    point = ride["route"]["stops"][2]
    assert _press(ride["client"], ride["pax"], ride["scan"], point).status_code == 200
    r = _exit(ride["pax"], point, client=ride["client"], scan_on_id=ride["scan"]).json()
    assert (r["status"], r["refund_amount"]) == ("REFUNDED", 2000), r
    # Đã xuống mà chưa từng báo thì không báo được nữa; đã báo thì gửi lại trả tín hiệu cũ
    assert _press(ride["client"], ride["pax"], ride["scan"], point).status_code == 200
    _sql("DELETE FROM exit_signals WHERE scan_on_id=:s", s=ride["scan"])
    assert _code(_press(ride["client"], ride["pax"], ride["scan"], point)) == (409, "NO_OPEN_BOARDING")


def test_other_pos_and_other_trip_get_nothing(ride):
    client = ride["client"]
    _press(client, ride["pax"], ride["scan"])
    other = _shift(client, ride["route"])
    assert _code(_poll(other, ride["trip"])) == (404, "TRIP_NOT_FOUND")
    assert _code(_poll(ride["ctx"], str(uuid.uuid4()))) == (404, "TRIP_NOT_FOUND")
    other_trip = str(uuid.uuid4())
    _scan(other, _passenger(client)["id"], ago=5, trip_id=other_trip)
    assert _poll(other, other_trip).json()["items"] == []
    # Chưa máy nào của chuyến hỏi nên vẫn là chưa nhận
    assert _one("SELECT delivered_at FROM exit_signals WHERE scan_on_id=:s", s=ride["scan"]) is None


def test_repeat_and_concurrent_presses_make_one_signal(ride):
    c, pax = ride["client"], ride["pax"]
    rs = _parallel(*[lambda: _press(c, pax, ride["scan"], ride["route"]["stops"][3]) for _ in range(6)])
    assert {r.status_code for r in rs} == {200}, [r.text for r in rs]
    assert len({r.json()["signal_id"] for r in rs}) == 1
    assert _press(c, pax, ride["scan"]).json() == rs[0].json()
    assert len(_poll(ride["ctx"], ride["trip"]).json()["items"]) == 1


def test_only_owner_can_press_or_read(ride):
    c = ride["client"]
    stranger = _passenger(c)
    unknown = _press(c, stranger, str(uuid.uuid4()))
    others = _press(c, stranger, ride["scan"])
    assert _code(others) == (409, "NO_OPEN_BOARDING")
    assert others.json() == unknown.json()  # không cho biết lượt của người khác có tồn tại
    sid = _press(c, ride["pax"], ride["scan"]).json()["signal_id"]
    assert _code(_press(c, stranger, ride["scan"])) == (409, "NO_OPEN_BOARDING")
    assert c.get(f"{PAX}/{sid}", headers=stranger["headers"]).status_code == 404
    assert c.post(PAX, json={}).status_code == 401
    assert c.get(POS, headers=ride["pax"]["headers"], params={"trip_id": ride["trip"]}).status_code == 403
    assert c.post(PAX, headers=ride["ctx"]["pos_headers"], json={}).status_code == 403


def test_signal_id_of_another_ride_is_rejected(ride):
    c, second = ride["client"], _passenger(ride["client"])
    scan2 = _scan(ride["ctx"], second["id"], ago=30, trip_id=ride["trip"])["scan_id"]
    sid = _press(c, ride["pax"], ride["scan"]).json()["signal_id"]
    assert _code(_press(c, second, scan2, signal_id=sid)) == (422, "VALIDATION_ERROR")
    assert _press(c, second, scan2).status_code == 200
    assert len(_poll(ride["ctx"], ride["trip"]).json()["items"]) == 2


def test_signal_expires_for_pos(ride):
    sid = _press(ride["client"], ride["pax"], ride["scan"]).json()["signal_id"]
    _sql("DELETE FROM exit_signals WHERE id=:i", i=sid)
    _sql(
        "INSERT INTO exit_signals (id, scan_on_id, trip_id, created_at) VALUES (:i, :s, :t, now() - interval '61 seconds')",
        i=sid, s=ride["scan"], t=ride["trip"],
    )
    assert _poll(ride["ctx"], ride["trip"]).json()["items"] == []
    r = ride["client"].get(f"{PAX}/{sid}", headers=ride["pax"]["headers"]).json()
    assert r["delivered"] is False


@pytest.mark.parametrize(
    "extra",
    [{}, {"lat": 10.72, "lng": 106.70}, {"lat": 10.72, "lng": 106.70, "accuracy_m": 51}],
    ids=["khong_toa_do", "khong_sai_so", "sai_so_lon"],
)
def test_unreliable_position_still_signals_without_stop(ride, extra):
    r = _press(ride["client"], ride["pax"], ride["scan"], **extra)
    assert (r.status_code, r.json()["stop"]) == (200, None), r.text
    assert _poll(ride["ctx"], ride["trip"]).json()["items"][0]["stop"] is None


def test_stop_is_always_after_boarding_stop_and_position_not_stored(ride):
    r = _press(ride["client"], ride["pax"], ride["scan"], ride["route"]["stops"][0])  # đứng ngay trạm lên
    assert r.json()["stop"]["seq"] == 2
    cols = {x[0] for x in _sql("SELECT column_name FROM information_schema.columns WHERE table_name='exit_signals'")}
    assert cols == {"id", "scan_on_id", "trip_id", "stop_seq", "created_at", "delivered_at"}


def test_bad_body_is_rejected(ride):
    for extra in ({"lat": 10.7}, {"lat": 91, "lng": 106.7}, {"signal_id": "x"}):
        r = _press(ride["client"], ride["pax"], ride["scan"], **extra)
        assert _code(r) == (422, "VALIDATION_ERROR"), r.text


def test_ended_trip_or_closed_shift_is_refused(ride):
    _sql("UPDATE trips SET ended_at=now() WHERE id=:t", t=ride["trip"])
    assert _code(_press(ride["client"], ride["pax"], ride["scan"])) == (409, "TRIP_ENDED")
    _sql("UPDATE trips SET ended_at=NULL WHERE id=:t", t=ride["trip"])
    _sql("UPDATE shifts SET status='CLOSED', closed_at=now() WHERE id=:s", s=ride["ctx"]["shift_id"])
    assert _code(_press(ride["client"], ride["pax"], ride["scan"])) == (409, "TRIP_ENDED")


def test_route_without_app_exit_and_old_boarding_are_refused(ride):
    c = ride["client"]
    flat, pax = _shift(c, _route()), _passenger(c)
    scan = _scan(flat, pax["id"], ago=5)["scan_id"]
    assert _code(_press(c, pax, scan)) == (409, "EXIT_METHOD_DISABLED")
    late = _passenger(c)
    old = _scan(ride["ctx"], late["id"], ago=3 * 3600 + 60, trip_id=ride["trip"])["scan_id"]
    assert _code(_press(c, late, old)) == (409, "NO_OPEN_BOARDING")


def test_cleanup_removes_only_old_signals(ride):
    c, second = ride["client"], _passenger(ride["client"])
    scan2 = _scan(ride["ctx"], second["id"], ago=30, trip_id=ride["trip"])["scan_id"]
    keep = _press(c, ride["pax"], ride["scan"]).json()["signal_id"]
    old = uuid.uuid4()
    _sql(
        "INSERT INTO exit_signals (id, scan_on_id, trip_id, created_at) VALUES (:i, :s, :t, now() - interval '36 days')",
        i=old, s=scan2, t=ride["trip"],
    )
    assert run_exit_signal_cleanup_job() >= 1
    left = {str(r[0]) for r in _sql("SELECT id FROM exit_signals WHERE id IN (:a, :b)", a=keep, b=old)}
    assert left == {keep}
