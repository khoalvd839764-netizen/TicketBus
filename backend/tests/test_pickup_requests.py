"""Báo xe đón: POS của xe chưa qua trạm thấy số khách chờ; lên xe, hủy, quá hạn thì gỡ."""
from __future__ import annotations

import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.modules.pos_ops.application.pickup_service import run_pickup_cleanup_job
from app.modules.route_crowding.domain.walk_models import parse_osrm
from test_dot6_fixes import _balance, _one, _parallel, _passenger, _route, _scan, _shift, _sql

PAX = "/api/v1/passenger/pickup-requests"
POS = "/api/v1/pos/pickup-requests"
WALK = "/api/v1/passenger/public/walk-route"


def _ask(client, pax, route, *, frm=8, to=9, at=None, **extra):
    lat, lng = at or route["stops"][frm - 1]
    body = {
        "request_id": str(uuid.uuid4()), "route_id": str(route["id"]), "direction": "OUT",
        "from_seq": frm, "to_seq": to, "lat": lat, "lng": lng, "accuracy_m": 10, **extra,
    }
    return client.post(PAX, headers=pax["headers"], json=body)


def _poll(ctx, trip, seq):
    r = ctx["client"].get(POS, headers=ctx["pos_headers"], params={"trip_id": trip, "stop_seq": seq})
    assert r.status_code == 200, r.text
    return r.json()["items"]


def _bus(client, route):
    """Xe đang chạy chiều đi: một khách khác quét lên để server có chuyến."""
    ctx, trip = _shift(client, route), str(uuid.uuid4())
    _scan(ctx, _passenger(client)["id"], ago=60, trip_id=trip)
    return ctx, trip


def _get(client, pax, rid):
    return client.get(f"{PAX}/{rid}", headers=pax["headers"]).json()


def _code(r):
    return r.status_code, r.json()["code"]


def _share_stops(route, other, pairs):
    """Cho tuyến `other` dùng chung trạm với `route`: [(seq bên kia, seq bên này)]."""
    for theirs, ours in pairs:
        _sql(
            "UPDATE route_stops SET stop_id=(SELECT stop_id FROM route_stops WHERE route_id=:a AND seq=:x) "
            "WHERE route_id=:b AND seq=:y",
            a=route["id"], x=ours, b=other["id"], y=theirs,
        )


@pytest.fixture
def wait():
    client = TestClient(app)
    route = _route(stops=10)
    ctx, trip = _bus(client, route)
    return {"client": client, "route": route, "ctx": ctx, "trip": trip, "pax": _passenger(client)}


def test_flat_route_bus_sees_waiting_count_until_it_passes(wait):
    c, pax, ctx, trip = wait["client"], wait["pax"], wait["ctx"], wait["trip"]
    before = _balance(pax)
    r = _ask(c, pax, wait["route"])
    assert r.status_code == 200, r.text
    body = r.json()
    rid = body["request_id"]
    assert (body["status"], body["stop"], body["delivered"], body["nearest_bus"]) == (
        "OPEN", {"seq": 8, "name": "Trạm 8"}, False, None,
    )
    # Còn 7 trạm: khách biết xe ở đâu nhưng POS chưa hiện
    assert _poll(ctx, trip, 1) == []
    got = _get(c, pax, rid)
    assert (got["delivered"], got["nearest_bus"]["stops_away"]) == (False, 7)

    _ask(c, _passenger(c), wait["route"])
    items = _poll(ctx, trip, 3)
    assert items == [{"stop": {"seq": 8, "name": "Trạm 8"}, "stops_away": 5, "waiting": 2}]
    assert _get(c, pax, rid)["delivered"] is True
    assert _poll(ctx, trip, 8)[0]["stops_away"] == 0

    assert _poll(ctx, trip, 9) == []
    got = _get(c, pax, rid)
    assert (got["status"], got["delivered"], got["nearest_bus"]) == ("OPEN", False, None)
    assert _balance(pax) == before


@pytest.mark.parametrize("mode", ["ONLINE", "OFFLINE"])
def test_boarding_removes_request_everywhere(wait, mode):
    c, pax = wait["client"], wait["pax"]
    second, trip2 = _bus(c, wait["route"])
    rid = _ask(c, pax, wait["route"]).json()["request_id"]
    assert _poll(wait["ctx"], wait["trip"], 5) and _poll(second, trip2, 4)
    if mode == "OFFLINE":
        # Báo xe lúc 10 phút trước, quét offline 5 phút trước, giờ mới đồng bộ
        _backdate(rid, 10)
        _scan(wait["ctx"], pax["id"], ago=300, trip_id=wait["trip"])
    else:
        _scan(wait["ctx"], pax["id"], trip_id=wait["trip"], mode="ONLINE")
    assert _get(c, pax, rid)["status"] == "BOARDED"
    assert _poll(second, trip2, 4) == []


def _backdate(rid, minutes):
    """Dựng lại yêu cầu như đã báo từ trước (tài khoản ứng dụng không sửa được giờ báo)."""
    row = _sql("SELECT user_id FROM pickup_requests WHERE id=:i", i=rid)[0]
    lines = _sql(
        "SELECT line_no, route_id, direction, stop_seq, stop_name FROM pickup_request_lines WHERE request_id=:i", i=rid
    )
    _sql("DELETE FROM pickup_requests WHERE id=:i", i=rid)
    _sql(
        "INSERT INTO pickup_requests (id, user_id, created_at, expires_at) VALUES "
        "(:i, :u, now() - make_interval(mins => :m), now() - make_interval(mins => :m) + interval '15 minutes')",
        i=rid, u=row[0], m=minutes,
    )
    for no, route, direction, seq, name in lines:
        _sql(
            "INSERT INTO pickup_request_lines VALUES (:i, :n, :r, :d, :s, :m)",
            i=rid, n=no, r=route, d=direction, s=seq, m=name,
        )


def test_old_offline_scan_does_not_remove_new_request(wait):
    rid = _ask(wait["client"], wait["pax"], wait["route"]).json()["request_id"]
    _scan(wait["ctx"], wait["pax"]["id"], ago=3600, trip_id=wait["trip"])
    assert _get(wait["client"], wait["pax"], rid)["status"] == "OPEN"


def test_other_boarding_of_someone_else_keeps_request(wait):
    rid = _ask(wait["client"], wait["pax"], wait["route"]).json()["request_id"]
    _scan(wait["ctx"], _passenger(wait["client"])["id"], trip_id=wait["trip"])
    assert _get(wait["client"], wait["pax"], rid)["status"] == "OPEN"


@pytest.mark.parametrize("reason", ["CANCELLED", "LEFT_STOP", "BOARDED"])
def test_passenger_closes_request(wait, reason):
    c, pax = wait["client"], wait["pax"]
    rid = _ask(c, pax, wait["route"]).json()["request_id"]
    r = c.post(f"{PAX}/{rid}/close", headers=pax["headers"], json={"reason": reason})
    assert (r.status_code, r.json()["status"]) == (200, reason)
    assert c.post(f"{PAX}/{rid}/close", headers=pax["headers"], json={"reason": "CANCELLED"}).json()["status"] == reason
    assert _poll(wait["ctx"], wait["trip"], 5) == []


def test_expired_request_disappears(wait):
    c, pax = wait["client"], wait["pax"]
    rid = _ask(c, pax, wait["route"]).json()["request_id"]
    _backdate(rid, 16)
    assert _get(c, pax, rid)["status"] == "EXPIRED"
    assert _poll(wait["ctx"], wait["trip"], 5) == []
    assert _ask(c, pax, wait["route"]).status_code == 200  # quá hạn thì báo lại được


def test_one_open_request_per_account(wait):
    c, pax = wait["client"], wait["pax"]
    rs = _parallel(*[lambda: _ask(c, pax, wait["route"]) for _ in range(4)])
    assert {r.status_code for r in rs} == {200}, [r.text for r in rs]
    assert _one("SELECT count(*) FROM pickup_requests WHERE user_id=:u AND closed_at IS NULL", u=pax["id"]) == 1
    assert _poll(wait["ctx"], wait["trip"], 5)[0]["waiting"] == 1


def test_resend_same_id_is_idempotent_and_rate_limited(wait):
    c, pax, rid = wait["client"], wait["pax"], str(uuid.uuid4())
    for _ in range(8):
        assert _ask(c, pax, wait["route"], request_id=rid).status_code == 200
    for _ in range(5):
        assert _ask(c, pax, wait["route"]).status_code == 200
    assert _code(_ask(c, pax, wait["route"])) == (429, "PICKUP_RATE_LIMITED")
    assert _code(_ask(c, _passenger(c), wait["route"], request_id=rid)) == (422, "VALIDATION_ERROR")


def test_position_is_checked_and_not_stored(wait):
    c, pax, route = wait["client"], wait["pax"], wait["route"]
    lat, lng = route["stops"][7]
    assert _ask(c, pax, route, at=(lat + 0.0005, lng)).status_code == 200  # khoảng 55 m
    assert _code(_ask(c, pax, route, at=(lat + 0.0015, lng))) == (409, "PICKUP_TOO_FAR")
    assert _code(_ask(c, pax, route, accuracy_m=80)) == (409, "PICKUP_LOCATION_UNSURE")
    assert _code(_ask(c, pax, route, is_mocked=True)) == (409, "PICKUP_LOCATION_UNSURE")
    assert _code(_ask(c, pax, route, frm=8, to=8)) == (409, "PICKUP_ROUTE_CHANGED")
    assert _code(_ask(c, pax, route, to=11)) == (409, "PICKUP_ROUTE_CHANGED")
    cols = {
        x[0] for x in _sql("SELECT column_name FROM information_schema.columns WHERE table_name LIKE 'pickup_request%'")
    }
    assert not cols & {"lat", "lng", "accuracy_m"}


def test_other_routes_serving_both_stops_are_told_too(wait):
    c, route = wait["client"], wait["route"]
    same, wrong_way, only_board = _route(stops=6), _route(stops=6), _route(stops=6)
    _share_stops(route, same, [(3, 8), (5, 9)])
    _share_stops(route, wrong_way, [(3, 9), (5, 8)])
    _share_stops(route, only_board, [(3, 8)])
    # Các trạm còn lại của ba tuyến nằm xa để không trùng chỗ với trạm lên, trạm xuống
    for r in (same, wrong_way, only_board):
        _sql(
            "UPDATE stops SET lng=lng+0.05 WHERE name NOT IN ('Trạm 8','Trạm 9') "
            "AND id IN (SELECT stop_id FROM route_stops WHERE route_id=:r)", r=r["id"],
        )
    body = _ask(c, wait["pax"], route).json()
    refs = [_one("SELECT ref FROM routes WHERE id=:i", i=r["id"]) for r in (route, same)]
    assert body["routes"][0] == refs[0] and refs[1] in body["routes"]
    for r, seen in ((same, True), (wrong_way, False), (only_board, False)):
        ctx, trip = _bus(c, r)
        assert bool(_poll(ctx, trip, 1)) is seen


def test_opposite_direction_bus_sees_nothing(wait):
    _ask(wait["client"], wait["pax"], wait["route"])
    _sql("UPDATE trips SET direction='BACK' WHERE id=:t", t=wait["trip"])
    assert _poll(wait["ctx"], wait["trip"], 5) == []


def test_only_owner_and_own_pos(wait):
    c, pax = wait["client"], wait["pax"]
    rid = _ask(c, pax, wait["route"]).json()["request_id"]
    stranger = _passenger(c)
    assert c.get(f"{PAX}/{rid}", headers=stranger["headers"]).status_code == 404
    r = c.post(f"{PAX}/{rid}/close", headers=stranger["headers"], json={"reason": "CANCELLED"})
    assert r.status_code == 404 and _get(c, pax, rid)["status"] == "OPEN"
    assert c.post(PAX, json={}).status_code == 401
    other = _shift(c, wait["route"])
    r = c.get(POS, headers=other["pos_headers"], params={"trip_id": wait["trip"], "stop_seq": 1})
    assert _code(r) == (404, "TRIP_NOT_FOUND")
    assert c.get(POS, headers=pax["headers"], params={"trip_id": wait["trip"], "stop_seq": 1}).status_code == 403


def test_silent_or_ended_bus_is_not_promised(wait):
    c, pax = wait["client"], wait["pax"]
    rid = _ask(c, pax, wait["route"]).json()["request_id"]
    _poll(wait["ctx"], wait["trip"], 5)
    assert _get(c, pax, rid)["delivered"] is True
    _sql("UPDATE pickup_request_buses SET seen_at=now() - interval '30 seconds' WHERE request_id=:i", i=rid)
    assert (_get(c, pax, rid)["delivered"], _get(c, pax, rid)["nearest_bus"]) == (False, None)
    _poll(wait["ctx"], wait["trip"], 5)
    _sql("UPDATE trips SET ended_at=now() WHERE id=:t", t=wait["trip"])
    assert _get(c, pax, rid)["delivered"] is False


def test_cleanup_removes_only_old(wait):
    c = wait["client"]
    old = _ask(c, wait["pax"], wait["route"]).json()["request_id"]
    keep = _ask(c, _passenger(c), wait["route"]).json()["request_id"]
    _backdate(old, 36 * 24 * 60)
    assert run_pickup_cleanup_job() >= 1
    assert {str(r[0]) for r in _sql("SELECT id FROM pickup_requests WHERE id IN (:a,:b)", a=old, b=keep)} == {keep}


# ---------- Đường đi bộ ----------
OSRM = {
    "routes": [{
        "distance": 210.4,
        "geometry": {"coordinates": [[106.70, 10.77], [106.701, 10.77], [106.701, 10.771]]},
        "legs": [{"steps": [
            {"distance": 60, "name": "Lê Lợi", "maneuver": {"type": "depart", "location": [106.70, 10.77]}},
            {"distance": 50, "name": "Lê Lợi 2", "maneuver": {"type": "new name", "modifier": "straight", "location": [106.7005, 10.77]}},
            {"distance": 100.4, "name": "", "maneuver": {"type": "turn", "modifier": "left", "location": [106.701, 10.77]}},
            {"distance": 0, "name": "", "maneuver": {"type": "arrive", "location": [106.701, 10.771]}},
        ]}],
    }],
    "waypoints": [{"distance": 5}, {"distance": 8}],
}


def test_osrm_answer_becomes_vietnamese_steps():
    out = parse_osrm(OSRM)
    assert [(s["text"], s["distance_m"]) for s in out["steps"]] == [
        ("Đi theo Lê Lợi", 110), ("Rẽ trái", 100), ("Tới nơi", 0),
    ]
    assert (out["distance_m"], out["path"][0], out["snap_m"]) == (210, [10.77, 106.70], 8)


def _walk(monkeypatch, answer, body=None):
    import io
    import urllib.request

    def fake(url, timeout):
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(json.dumps(answer).encode())

    monkeypatch.setattr(get_settings(), "osrm_url", "http://osrm:5000")
    monkeypatch.setattr(urllib.request, "urlopen", fake)
    return TestClient(app).post(
        WALK, json=body or {"from": {"lat": 10.77, "lng": 106.70}, "to": {"lat": 10.771, "lng": 106.701}}
    )


def test_walk_route_endpoint(monkeypatch):
    r = _walk(monkeypatch, OSRM)
    assert r.status_code == 200 and set(r.json()) == {"distance_m", "path", "steps"}
    far = {"from": {"lat": 10.77, "lng": 106.70}, "to": {"lat": 10.90, "lng": 106.70}}
    assert _code(_walk(monkeypatch, OSRM, far)) == (422, "VALIDATION_ERROR")
    out = {"from": {"lat": 21.0, "lng": 105.8}, "to": {"lat": 21.0, "lng": 105.8}}
    assert _code(_walk(monkeypatch, OSRM, out)) == (422, "OUT_OF_SERVICE_AREA")


@pytest.mark.parametrize(
    "answer",
    [TimeoutError(), OSError("x"), {"code": "NoRoute"}, {**OSRM, "waypoints": [{"distance": 900}]}],
    ids=["cham", "tat", "khong_co_duong", "xa_loi_di"],
)
def test_walk_route_down_is_a_clean_503(monkeypatch, answer):
    r = _walk(monkeypatch, answer)
    assert _code(r) == (503, "WALK_ROUTE_UNAVAILABLE")
    assert "10.77" not in r.text
