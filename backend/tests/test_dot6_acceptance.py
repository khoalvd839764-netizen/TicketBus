"""Đợt 6 qua API và database thật: tính lại khi lượt về muộn, xuống xe chờ ghép, trẻ em, nhắc hết hạn, cờ tỷ lệ."""
from __future__ import annotations

import base64
import json
import time
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

import test_be04_offline_sync as B
import test_ts01_be02_be03 as H
from app.core.crypto import canonical_exit_confirm_bytes, sign_child_qr
from app.main import app
from app.modules.fare_wallet.application import service as fare_service
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from qr_helper import make_real_qr
from test_dot6_fixes import (
    TZ, _balance, _buy_day, _exit, _iso, _one, _parallel, _passenger, _position, _route, _shift, _sql, _stop_route,
)

client = TestClient(app, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def _no_off_peak(monkeypatch):
    """Các ca ở đây không kiểm giờ thấp điểm: bỏ khung giờ của dữ liệu mẫu để kết quả không tùy giờ chạy."""
    monkeypatch.setattr(FareWalletRepository, "get_off_peak_percent_at", lambda self, day, local_time: 0)


# ---------- Helpers ----------
def _envelope(ctx: dict, event: dict) -> dict:
    ctx["seq"] += 1
    base = {"event_id": str(uuid.uuid4()), "seq": ctx["seq"], "shift_id": ctx["shift_id"],
            "trip_id": str(uuid.uuid4()), "occurred_at": int(time.time() * 1000)}
    env, ctx["prev"] = B._sign(ctx["hmac_key"], ctx["prev"], {**base, **event})
    return env


def _post(ctx: dict, *envs: dict, headers: dict | None = None) -> list[dict]:
    r = ctx["client"].post("/api/v1/pos/events/sync", headers=headers or ctx["pos_headers"], json={"events": list(envs)})
    assert r.status_code == 200, r.text
    return r.json()["acks"]


def _event(ctx: dict, method: str, *, at: int | None = None, mode: str = "OFFLINE", pos_result: str | None = "GREEN",
           trip_id: str | None = None, **fields) -> tuple[dict, str]:
    """Lượt quét tại giờ `at` (epoch giây). ONLINE: giờ hiện tại, không có kết quả POS."""
    at = int(time.time()) if at is None else at
    body = {
        "kind": "SCAN", "tap": "ON", "method": method, "occurred_at": at * 1000, "lat": 10.70, "lng": 106.70,
        "stop_seq": 1, "stop_source": "GPS", "mode": mode, "pos_result": pos_result if mode == "OFFLINE" else None,
        **fields,
    }
    if trip_id:
        body["trip_id"] = trip_id
    env = _envelope(ctx, body)
    return env, json.loads(env["payload"])["event_id"]


def _send(ctx: dict, method: str, **kw) -> dict:
    env, event_id = _event(ctx, method, **kw)
    ack = _post(ctx, env)[0]
    assert ack["status"] == "ACCEPTED", ack
    return {**ack["scan"], "scan_id": event_id}


def _qr(ctx: dict, pax: dict, at: int, **kw) -> dict:
    return _send(ctx, "QR", at=at, qr=make_real_qr(pax["id"], issued_at_sec=at), **kw)


def _fare(scan_id: str) -> tuple[int, str]:
    row = _sql("SELECT fare, fare_rule FROM v_ride_fares WHERE scan_log_id=:i", i=scan_id)[0]
    return int(row[0]), row[1]


def _ledger(pax: dict) -> int:
    """Số dư trừ nợ: không đổi theo thứ tự hoàn, thu."""
    return _balance(pax) - int(_one("SELECT debt_balance FROM wallets WHERE id=:w", w=pax["wallet"]))


def _kinds(user_id) -> list[str]:
    return [r[0] for r in _sql("SELECT kind FROM notifications WHERE user_id=:u ORDER BY created_at", u=user_id)]


def _base(hours_ago: float) -> int:
    return int(time.time() - hours_ago * 3600)


@contextmanager
def _policies(monkeypatch, **values):
    # Bản chính sách đã hiệu lực không sửa được nên đổi ở lớp đọc
    original = FareWalletRepository.get_policies_at
    with monkeypatch.context() as m:
        m.setattr(FareWalletRepository, "get_policies_at", lambda self, day: {**original(self, day), **values})
        yield


# ---------- A. Thứ tự đồng bộ ----------
def test_any_upload_order_gives_same_money_including_transfer_cap_stops_and_exit():
    flat = {k: _shift(client, _route(fare=7000)) for k in "BCD"}
    stop_route = _stop_route()
    stop_ctx = _shift(client, stop_route)
    now = int(time.time())
    # (nhãn, xe, số giây trước): B 7000, C chuyển tuyến, S số trạm 7000 -> xuống 1 trạm 5000,
    # B 7000, D chuyển tuyến, B chạm trần ngày (3 x 7000)
    rides = [(1, flat["B"], 9000), (2, flat["C"], 8400), (3, stop_ctx, 4800),
             (4, flat["B"], 1800), (5, flat["D"], 1200), (6, flat["B"], 600)]
    orders = [
        [1, 2, 3, 4, 5, 6, "X"],
        [6, 5, 4, 3, 2, 1, "X"],
        ["X", 1, 2, 3, 4, 5, 6],
        ["X", 6, 4, 2, 5, 3, 1],
        [3, "X", 6, 1, 5, 2, 4],
        [2, 4, 6, "X", 1, 3, 5],
    ]
    results = []
    for order in orders:
        pax = _passenger(client)
        ids = {}
        for step in order:
            if step == "X":
                stop = stop_route["stops"][1]
                res = _exit(pax, stop, client=client, measured_at1=_iso(4200), measured_at2=_iso(4170)).json()
                assert res["status"] in ("REFUNDED", "PENDING_OFFLINE_ON"), (order, res)
                continue
            _, ctx, ago = rides[step - 1]
            ids[step] = _qr(ctx, pax, now - ago)["scan_id"]
        results.append((order, _ledger(pax), [_fare(ids[i]) for i in range(1, 7)]))
    fares = results[0][2]
    for order, money, per_ride in results:
        assert (money, per_ride) == (results[0][1], fares), order
    assert results[0][1] == 200_000 - sum(f for f, _ in fares)
    days = {datetime.fromtimestamp(now - ago, TZ).date() for *_, ago in rides}
    if len(days) == 1:
        assert fares == [(7000, "BASE"), (0, "TRANSFER"), (5000, "BASE"), (7000, "BASE"), (0, "TRANSFER"), (2000, "CAP_DAY")]


def test_third_leg_pays_and_history_shows_recalculated_fare():
    a, b, c = (_shift(client, _route(fare=7000)) for _ in range(3))
    pax = _passenger(client)
    at = _base(30)
    third = _qr(c, pax, at + 1200)
    second = _qr(b, pax, at + 600)
    first = _qr(a, pax, at)
    assert [_fare(x["scan_id"])[0] for x in (first, second, third)] == [7000, 0, 7000]
    assert _ledger(pax) == 200_000 - 14_000
    trips = client.get("/api/v1/passenger/trips", headers=pax["headers"]).json()["items"]
    assert {t["id"]: (t["fare_charged"], t["fare_rule_applied"]) for t in trips}[second["scan_id"]] == (0, "TRANSFER")
    # Gửi lại cả hai lần không sinh thêm bút toán
    env, _ = _event(c, "QR", at=at + 4 * 3600, qr=make_real_qr(pax["id"], issued_at_sec=at + 4 * 3600))
    r1, r2 = _parallel(lambda: _post(c, env)[0]["status"], lambda: _post(c, env)[0]["status"])
    assert sorted([r1, r2]) == ["ACCEPTED", "DUPLICATE"]
    assert _ledger(pax) == 200_000 - 21_000


def test_ride_refunded_by_recalculation_is_not_refunded_again_on_exit():
    stop_route = _stop_route()
    stop_ctx = _shift(client, stop_route)
    other = _shift(client, _route(fare=7000))
    pax = _passenger(client)
    now = int(time.time())
    ride = _qr(stop_ctx, pax, now - 600)
    _qr(other, pax, now - 900)  # lượt sớm hơn về muộn: lượt số trạm thành chuyển tuyến miễn phí
    assert _fare(ride["scan_id"]) == (0, "TRANSFER")
    res = _exit(pax, stop_route["stops"][1], client=client, scan_on_id=ride["scan_id"]).json()
    assert (res["status"], res["refund_amount"], res["final_fare"]) == ("REFUNDED", 0, 0), res
    assert _ledger(pax) == 200_000 - 7000


def test_late_earlier_ride_moves_pass_activation_but_free_ride_stays_free():
    ctx = _shift(client, _route(fare=7000))
    base = _base(30)
    times = [base, base + 20 * 3600, base + 25 * 3600]

    def run(order: list[int], passes: int = 1) -> tuple[list[int], int, list[int | None]]:
        pax = _passenger(client)
        for _ in range(passes):
            assert _buy_day(client, pax).status_code == 201
        _sql("UPDATE passes SET purchased_at=to_timestamp(:t) WHERE user_id=:u", t=base - 3600, u=pax["id"])
        ids = {i: _qr(ctx, pax, times[i])["scan_id"] for i in order}
        rows = _sql("SELECT activated_at FROM passes WHERE user_id=:u ORDER BY activated_at NULLS LAST", u=pax["id"])
        return [_fare(ids[i])[0] for i in range(3)], _ledger(pax), [r[0] and int(r[0].timestamp()) for r in rows]

    # Đúng thứ tự: lượt thứ ba ngoài hạn nên thu tiền ngay từ đầu
    assert run([0, 1, 2]) == ([0, 0, 7000], 200_000 - 20_000 - 7000, [base])
    # Lượt sớm hơn về muộn: vé lùi hạn, lượt đã báo 0đ giữ 0đ, lượt về muộn được 0đ
    for order in ([1, 2, 0], [2, 1, 0]):
        assert run(order) == ([0, 0, 0], 200_000 - 20_000, [base])
    # Có hai vé: thứ tự nào cũng dùng như đi đúng thứ tự, vé hai kích hoạt ở lượt ngoài hạn vé một
    for order in ([0, 1, 2], [1, 2, 0], [2, 1, 0]):
        assert run(order, passes=2) == ([0, 0, 0], 200_000 - 40_000, [base, times[2]])


def test_each_direction_has_its_own_listed_fare_and_cash_matches():
    route = _stop_route()  # OUT: 6 trạm -> 7000; BACK: 3 trạm -> 5000
    for seq in range(1, 4):
        sid = uuid.uuid4()
        _sql("INSERT INTO stops (id, name, lat, lng) VALUES (:i, 'Về', 10.70, 106.70)", i=sid)
        _sql("INSERT INTO route_stops (route_id, stop_id, direction, seq, valid_from) VALUES (:r, :s, 'BACK', :q, '2025-01-01')",
             r=route["id"], s=sid, q=seq)
    ctx = _shift(client, route)
    ref = client.get(f"/api/v1/pos/reference?assignment_id={ctx['asg_id']}", headers=ctx["pos_headers"]).json()
    data = next(i["data"] for i in ref["items"] if i["kind"] == "ROUTE")
    assert (data["ticket_price"], data["ticket_price_by_direction"]) == (7000, {"OUT": 7000, "BACK": 5000})
    public = client.get(f"/api/v1/passenger/public/routes/{route['id']}").json()
    assert public["listed_fare"] == 7000
    assert [(d["direction"], d["listed_fare"]) for d in public["directions"]] == [("OUT", 7000), ("BACK", 5000)]
    listed = client.get("/api/v1/passenger/public/routes").json()["items"]
    assert next(x for x in listed if x["id"] == str(route["id"]))["listed_fare"] == 7000

    pax = _passenger(client)
    for direction, price in (("OUT", 7000), ("BACK", 5000)):
        trip = str(uuid.uuid4())
        _post(ctx, _envelope(ctx, {"kind": "TRIP_START", "trip_id": trip, "direction": direction}))
        assert _send(ctx, "CASH", trip_id=trip, receipt_no=uuid.uuid4().hex[:8])["fare_charged"] == price
    assert _qr(ctx, pax, int(time.time()) - 5, trip_id=trip)["fare_charged"] == 5000


# ---------- B. Xuống xe chờ ghép ----------
def test_pending_only_when_boarding_is_really_unseen():
    route = _stop_route()
    ctx = _shift(client, route)
    pax, other = _passenger(client), _passenger(client)
    stop = route["stops"][1]
    foreign = _qr(ctx, other, int(time.time()) - 600)
    old = _qr(ctx, pax, int(time.time()) - 4 * 3600)
    for scan_on_id in (foreign["scan_id"], old["scan_id"]):
        res = _exit(pax, stop, client=client, scan_on_id=scan_on_id).json()
        assert (res["status"], res["reason_code"]) == ("REJECTED", "NO_OPEN_BOARDING"), res

    exit_id, unseen = str(uuid.uuid4()), str(uuid.uuid4())
    for _ in range(2):
        res = _exit(pax, stop, client=client, exit_id=exit_id, scan_on_id=unseen).json()
        assert res["status"] == "PENDING_OFFLINE_ON", res
    stolen = _exit(other, stop, client=client, exit_id=exit_id).json()
    assert (stolen["status"], stolen["reason_code"]) == ("REJECTED", "EXIT_ID_CONFLICT")

    _sql("UPDATE pending_exit_requests SET expires_at = now() - interval '1 minute' WHERE exit_id=CAST(:e AS uuid)", e=exit_id)
    assert client.get("/api/v1/passenger/home", headers=pax["headers"]).status_code == 200
    assert _kinds(pax["id"]).count("EXIT_PENDING_EXPIRED") == 1
    client.get("/api/v1/passenger/active-trip", headers=pax["headers"])
    assert _kinds(pax["id"]).count("EXIT_PENDING_EXPIRED") == 1
    again = _exit(pax, stop, client=client, exit_id=exit_id).json()
    assert (again["status"], again["reason_code"]) == ("REJECTED", "EXIT_REQUEST_EXPIRED")


def test_pending_failure_or_revoked_phone_never_breaks_boarding_sync(monkeypatch):
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    stop = route["stops"][1]
    exit_id = str(uuid.uuid4())
    times = {"measured_at1": _iso(300), "measured_at2": _iso(270)}
    assert _exit(pax, stop, client=client, exit_id=exit_id, **times).json()["status"] == "PENDING_OFFLINE_ON"
    _sql("UPDATE devices SET status='REVOKED', revoked_at=now() WHERE user_id=:u", u=pax["id"])
    now = int(time.time())

    with monkeypatch.context() as m:
        def boom(**_):
            raise RuntimeError("lỗi ghép giả lập")

        m.setattr(fare_service, "evaluate_three_way_exit", boom)
        first = _qr(ctx, pax, now - 1200)
    assert first["fare_charged"] == 7000
    assert _one("SELECT status FROM pending_exit_requests WHERE exit_id=CAST(:e AS uuid)", e=exit_id) == "PENDING"

    # Lần sau ghép được, dùng điện thoại đã lưu trong yêu cầu dù nay đã bị thu hồi
    assert client.get("/api/v1/passenger/active-trip", headers=pax["headers"]).status_code == 200
    row = _sql("SELECT status, matched_scan_on_id FROM pending_exit_requests WHERE exit_id=CAST(:e AS uuid)", e=exit_id)[0]
    assert (row[0], str(row[1])) == ("MATCHED", first["scan_id"])
    assert _fare(first["scan_id"])[0] == 5000 and _ledger(pax) == 195_000
    done = _exit(pax, stop, client=client, exit_id=exit_id).json()
    assert done["duplicate"] is True and done["refund_amount"] == 2000


def test_pending_next_to_bus_is_concluded_and_customer_told():
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    stop = route["stops"][1]
    for ago in (60, 12):
        assert _position(ctx, stop, ago=ago).status_code == 200
    exit_id = str(uuid.uuid4())
    assert _exit(pax, stop, client=client, exit_id=exit_id).json()["status"] == "PENDING_OFFLINE_ON"
    ride = _qr(ctx, pax, int(time.time()) - 600)
    row = _sql("SELECT status, matched_scan_on_id, result_json FROM pending_exit_requests WHERE exit_id=CAST(:e AS uuid)", e=exit_id)[0]
    assert (row[0], str(row[1]), row[2]["reason_code"]) == ("REJECTED", ride["scan_id"], "VEHICLE_NEAR")
    assert "EXIT_REJECTED" in _kinds(pax["id"])
    again = _exit(pax, stop, client=client, exit_id=exit_id).json()
    assert (again["status"], again["reason_code"]) == ("REJECTED", "VEHICLE_NEAR")


def test_exit_signature_uses_shared_vector():
    at = lambda ms: datetime.fromtimestamp(ms / 1000, tz=timezone.utc)  # noqa: E731
    msg = canonical_exit_confirm_bytes(
        exit_id="0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B", scan_on_id=None,
        lat1=10.7769, lng1=106.7009, accuracy1_m=10, measured_at1=at(1766450400000),
        lat2=10.776912, lng2=106.700888, accuracy2_m=8.5, measured_at2=at(1766450430000),
        is_mocked=False,
        offline_samples=[{"lat": 10.7779, "lng": 106.7009, "accuracy_m": 12, "measured_at": at(1766450445000)}],
    )
    assert msg.decode() == (
        "TBEXIT1:0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b||"
        "10.776900,106.700900,10.0,1766450400000|"
        "10.776912,106.700888,8.5,1766450430000|0|"
        "e4aba5c1a1eb00e8f562e438fc1c1bce0fad50b0ae2c441f741abd37065cde9c"
    )


def test_exit_with_bad_signature_is_refused():
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    _qr(ctx, pax, int(time.time()) - 600)
    stop = route["stops"][1]
    _exit(pax, stop, client=client, is_mocked=True)  # gắn khóa thật vào điện thoại
    body = {"exit_id": str(uuid.uuid4()), "lat1": stop[0], "lng1": stop[1], "accuracy1_m": 10, "measured_at1": _iso(40),
            "lat2": stop[0], "lng2": stop[1], "accuracy2_m": 10, "measured_at2": _iso(10), "signature": "AAAA"}
    res = client.post("/api/v1/passenger/exit-confirm", headers=pax["headers"], json=body).json()
    assert res["reason_code"] == "EXIT_SIGNATURE_INVALID"


# ---------- C. Trẻ em ----------
def _parent(ctx: dict, pax: dict) -> tuple[str, str]:
    trip = str(uuid.uuid4())
    return trip, _qr(ctx, pax, int(time.time()) - 30, trip_id=trip)["scan_id"]


def test_companion_charges_limit_money_and_duplicates(monkeypatch):
    ctx = _shift(client, _route(fare=7000))
    pax = _passenger(client, money=13_000)
    trip, parent = _parent(ctx, pax)
    with _policies(monkeypatch, COMPANION_MAX_CHILDREN="2", CHILD_FARE="3000"):
        online = dict(mode="ONLINE", trip_id=trip, companion_of_id=parent)
        env, _ = _event(ctx, "COMPANION", **online)
        statuses = _parallel(lambda: _post(ctx, env)[0]["status"], lambda: _post(ctx, env)[0]["status"])
        assert sorted(statuses) == ["ACCEPTED", "DUPLICATE"] and _ledger(pax) == 3000
        assert _send(ctx, "COMPANION", **online)["result"] == "GREEN"  # 3000 còn lại
        assert _send(ctx, "COMPANION", **online)["code"] == "COMPANION_LIMIT_EXCEEDED"

        # Offline POS đã cho lên: quá số trẻ thì thất thu, không trừ ai
        over = _send(ctx, "COMPANION", trip_id=trip, companion_of_id=parent)
        assert (over["result"], over["code"]) == ("RED", "COMPANION_LIMIT_EXCEEDED")
        assert _sql("SELECT loss_reason, fare_charged, user_id FROM scan_logs WHERE id=:i", i=over["scan_id"])[0] == (
            "COMPANION_OVER_LIMIT", 0, None)
        lost = _send(ctx, "COMPANION", trip_id=trip, companion_of_id=str(uuid.uuid4()))
        assert _one("SELECT loss_reason FROM scan_logs WHERE id=:i", i=lost["scan_id"]) == "PARENT_SCAN_NOT_FOUND"
    assert _ledger(pax) == 0

    broke = _passenger(client, money=7000)
    trip, parent = _parent(ctx, broke)
    refused = _send(ctx, "COMPANION", mode="ONLINE", trip_id=trip, companion_of_id=parent)
    assert (refused["result"], refused["code"]) == ("RED", "INSUFFICIENT_BALANCE")
    assert _send(ctx, "COMPANION", trip_id=trip, companion_of_id=parent)["result"] == "GREEN"
    assert _ledger(broke) == -3000


def _child(pax: dict) -> dict:
    birth = date(datetime.now(TZ).year - 10, 1, 15).isoformat()
    r = client.post("/api/v1/passenger/child-passes", headers=pax["headers"], json={"display_name": "Bin", "birth_date": birth})
    assert r.status_code == 201, r.text
    return r.json()


def test_child_qr_charges_repeat_and_daily_limit_on_business_day():
    ctx = _shift(client, _route(fare=7000))
    pax = _passenger(client)
    child = _child(pax)
    code = {"qr": child["qr_payload"]}
    yesterday = datetime.now(TZ).date() - timedelta(days=1)
    morning = int(datetime.combine(yesterday, datetime.min.time(), tzinfo=TZ).timestamp()) + 8 * 3600
    trip = str(uuid.uuid4())
    first = _send(ctx, "CHILD_QR", at=morning, trip_id=trip, **code)
    assert (first["result"], first["fare_charged"]) == ("GREEN", 3000)
    repeat = _send(ctx, "CHILD_QR", at=morning + 60, trip_id=trip, **code)
    assert (repeat["result"], repeat["code"]) == ("YELLOW", "ALREADY_SCANNED")
    for i in range(1, 4):
        assert _send(ctx, "CHILD_QR", at=morning + i * 600, **code)["fare_charged"] == 3000
    # 0h30 cùng ngày Việt Nam (ngày UTC hôm trước) vẫn tính vào giới hạn của ngày
    over = _send(ctx, "CHILD_QR", at=morning - 8 * 3600 + 1800, **code)
    assert (over["result"], over["fare_charged"]) == ("GREEN", 0)
    assert _one("SELECT loss_reason FROM scan_logs WHERE id=:i", i=over["scan_id"]) == "CHILD_OVER_LIMIT"
    assert _sql("SELECT kind FROM review_flags WHERE target_id=CAST(:c AS uuid)", c=child["id"]) == [("CHILD_OVER_LIMIT",)]
    assert _ledger(pax) == 200_000 - 12_000


def test_child_qr_expires_on_sixteenth_birthday():
    ctx = _shift(client, _route(fare=7000))
    pax = _passenger(client)
    child = _child(pax)
    today = datetime.now(TZ).date()
    for valid_until, expected in ((today, ("RED", "CHILD_QR_EXPIRED")), (today + timedelta(days=1), ("GREEN", "OK"))):
        _sql("UPDATE child_passes SET valid_until=:v WHERE id=CAST(:c AS uuid)", v=valid_until, c=child["id"])
        qr = sign_child_qr(uuid.UUID(child["id"]), 1, valid_until.isoformat())
        res = _send(ctx, "CHILD_QR", mode="ONLINE", qr=qr)
        assert (res["result"], res["code"]) == expected


def test_child_qr_concurrent_buses_cannot_pass_daily_limit(monkeypatch):
    route = _route(fare=7000)
    a, b = _shift(client, route), _shift(client, route)
    pax = _passenger(client)
    code = {"qr": _child(pax)["qr_payload"], "mode": "ONLINE"}
    with _policies(monkeypatch, CHILD_DAILY_LIMIT="2"):
        assert _send(a, "CHILD_QR", **code)["result"] == "GREEN"
        r1, r2 = _parallel(lambda: _send(a, "CHILD_QR", **code), lambda: _send(b, "CHILD_QR", **code))
    assert sorted([r1["result"], r2["result"]]) == ["GREEN", "RED"], (r1, r2)
    assert {r1["code"], r2["code"]} == {"OK", "CHILD_DAILY_LIMIT"}
    assert _ledger(pax) == 200_000 - 6000


def test_child_qr_lock_before_or_after_trip_balance_and_disabled(monkeypatch):
    ctx = _shift(client, _route(fare=7000))
    pax = _passenger(client, money=0)
    child = _child(pax)
    code = {"qr": child["qr_payload"]}
    with _policies(monkeypatch, CHILD_NO_BALANCE_ACTION="REJECT"):
        assert _send(ctx, "CHILD_QR", mode="ONLINE", **code)["code"] == "INSUFFICIENT_BALANCE"
    assert _send(ctx, "CHILD_QR", mode="ONLINE", **code)["result"] == "GREEN"  # mặc định: ghi nợ
    assert _ledger(pax) == -3000
    with _policies(monkeypatch, CHILD_QR_ENABLED="false"):
        assert _send(ctx, "CHILD_QR", mode="ONLINE", **code)["code"] == "CHILD_QR_DISABLED"

    before_lock = int(time.time()) - 600
    assert client.post(f"/api/v1/passenger/child-passes/{child['id']}/lock", headers=pax["headers"]).status_code == 200
    assert _send(ctx, "CHILD_QR", mode="ONLINE", **code)["code"] == "CHILD_QR_LOCKED"
    paid = _send(ctx, "CHILD_QR", at=before_lock, **code)
    assert (paid["result"], paid["fare_charged"]) == ("GREEN", 3000)
    lost = _send(ctx, "CHILD_QR", at=int(time.time()) + 2, **code)
    assert (lost["result"], lost["code"]) == ("RED", "CHILD_QR_LOCKED")
    assert _sql("SELECT loss_reason, user_id FROM scan_logs WHERE id=:i", i=lost["scan_id"])[0] == ("CARD_LOCKED", None)
    junk = _send(ctx, "CHILD_QR", qr="TBC1:xxx")
    assert _one("SELECT loss_reason FROM scan_logs WHERE id=:i", i=junk["scan_id"]) == "CHILD_CODE_INVALID"
    assert _ledger(pax) == -6000


# ---------- D. Nhắc hết hạn ----------
def test_expiry_reminders_sent_once_from_home_and_notifications():
    pax = _passenger(client)
    child = _child(pax)
    _sql("UPDATE child_passes SET valid_until = CURRENT_DATE + 10 WHERE id=CAST(:i AS uuid)", i=child["id"])
    _sql("UPDATE users SET concession='STUDENT', concession_until=CURRENT_DATE + 5 WHERE id=:u", u=pax["id"])
    for path in ("/api/v1/passenger/home", "/api/v1/passenger/notifications", "/api/v1/passenger/home"):
        assert client.get(path, headers=pax["headers"]).status_code == 200
    assert sorted(_kinds(pax["id"])) == ["CHILD_EXPIRE", "STUDENT_EXPIRE"]


# ---------- E. MANUAL_HIGH theo tỷ lệ ----------
RATIO = {"MANUAL_HIGH_MIN_SCANS": "20", "MANUAL_HIGH_PERCENT": "30"}


def _ratio_flags(ctx: dict) -> list[dict]:
    rows = _sql(
        "SELECT evidence FROM review_flags WHERE kind='MANUAL_HIGH' AND target_id=CAST(:s AS uuid) "
        "AND evidence->>'reason'='HIGH_RATIO'",
        s=ctx["shift_id"],
    )
    return [r[0] for r in rows]


def _fill(ctx: dict, *, cash: int, manual: int, cccd: int = 0) -> None:
    envs = [_event(ctx, "CASH", receipt_no=uuid.uuid4().hex[:8])[0] for _ in range(cash)]
    envs += [_event(ctx, "MANUAL_FREE", manual_reason="UNDER_AGE")[0] for _ in range(manual)]
    envs += [_event(ctx, "CCCD", cccd_hash=uuid.uuid4().hex, birth_year=1940)[0] for _ in range(cccd)]
    assert {a["status"] for a in _post(ctx, *envs)} == {"ACCEPTED"}


def _close(ctx: dict):
    return client.post(f"/api/v1/pos/shifts/{ctx['shift_id']}/close", headers=ctx["pos_headers"],
                       json={"last_seq": ctx["seq"], "pending_count": 0})


@pytest.mark.parametrize(
    "cash,manual,cccd,policy,flagged",
    [
        (0, 19, 0, {}, False),  # 19 lượt
        (14, 4, 2, {}, False),  # 20 lượt, đúng 30%
        (13, 4, 3, {}, True),  # 35%
        (13, 4, 3, {"MANUAL_HIGH_PERCENT": "40"}, False),
        (6, 4, 0, {"MANUAL_HIGH_MIN_SCANS": "10"}, True),
    ],
)
def test_manual_ratio_threshold(monkeypatch, cash, manual, cccd, policy, flagged):
    ctx = _shift(client, _route(fare=7000))
    with _policies(monkeypatch, **{**RATIO, **policy}):
        _fill(ctx, cash=cash, manual=manual, cccd=cccd)
        assert _close(ctx).status_code == 200
    assert bool(_ratio_flags(ctx)) is flagged


def test_manual_ratio_detail_hides_counts_until_cash_received(monkeypatch):
    ctx = _shift(client, _route(fare=7000))
    with _policies(monkeypatch, **RATIO):
        _fill(ctx, cash=13, manual=7)
        assert _close(ctx).status_code == 200
    _, center, _ = H._create_user(role="MANAGER", scope="CENTER_CARE")
    flag = _one("SELECT id FROM review_flags WHERE target_id=CAST(:s AS uuid)", s=ctx["shift_id"])
    hdr = {"Authorization": f"Bearer {H._login_admin(client, center)}"}

    def evidence() -> dict:
        r = client.get(f"/api/v1/admin/review-flags/{flag}", headers=hdr)
        assert r.status_code == 200, r.text
        return r.json()["evidence"]

    before = evidence()
    assert (before["percent"], before["total_scans"], before["manual_scans"], before["cccd_scans"]) == (35.0, None, None, None)
    _sql("UPDATE shifts SET status='RECONCILED' WHERE id=CAST(:s AS uuid)", s=ctx["shift_id"])
    after = evidence()
    assert (after["total_scans"], after["manual_scans"], after["cccd_scans"]) == (20, 7, 0)


def test_manual_ratio_incident_transfer_excluded_and_other_manual_flag_independent(monkeypatch):
    route = _route(fare=7000)
    broken, ctx = _shift(client, route), _shift(client, route)
    now_ms = int(time.time() * 1000)
    trip = str(uuid.uuid4())
    with _policies(monkeypatch, **RATIO):
        # Chưa có chuyến sự cố: cờ NO_INCIDENT_TRIP không chặn cờ tỷ lệ
        _send(ctx, "MANUAL_FREE", manual_reason="VEHICLE_TRANSFER")
        _fill(ctx, cash=13, manual=6)
        assert _close(ctx).status_code == 200
        assert _ratio_flags(ctx)[0]["total_scans"] == 20
        assert _one("SELECT count(*) FROM review_flags WHERE kind='MANUAL_HIGH' AND target_id=CAST(:s AS uuid)",
                    s=ctx["shift_id"]) == 2

        _post(broken, _envelope(broken, {"kind": "TRIP_START", "trip_id": trip, "direction": "OUT", "occurred_at": now_ms - 1000}),
              _envelope(broken, {"kind": "TRIP_END", "trip_id": trip, "incident": True, "auto_closed": False}))
        rescue = _shift(client, route)
        for _ in range(10):
            _send(rescue, "MANUAL_FREE", manual_reason="VEHICLE_TRANSFER")
        _fill(rescue, cash=14, manual=6)
        assert _close(rescue).status_code == 200
    assert _ratio_flags(rescue) == []


def test_manual_ratio_late_offline_events_of_force_closed_shift_flag_once(monkeypatch):
    ctx = _shift(client, _route(fare=7000))
    before = int(time.time()) - 60
    with _policies(monkeypatch, **RATIO):
        _fill(ctx, cash=13, manual=6)
        r = client.post(f"/api/v1/admin/shifts/{ctx['shift_id']}/force-close", headers=ctx["mgr_headers"],
                        json={"reason_code": "DEVICE_BROKEN", "note": "hỏng", "confirm_recent_contact": True})
        assert r.status_code == 200, r.text
        assert _ratio_flags(ctx) == []  # mới 19 lượt
        token = client.post("/api/v1/pos/devices/sync-token", json=B._device_proof(client, ctx["priv"], ctx["pub_b64"]))
        headers = {"Authorization": f"Bearer {token.json()['sync_token']}"}
        for _ in range(3):
            env, _ = _event(ctx, "MANUAL_FREE", at=before, manual_reason="UNDER_AGE")
            assert _post(ctx, env, headers=headers)[0]["status"] == "ACCEPTED"
            assert _post(ctx, env, headers=headers)[0]["status"] == "DUPLICATE"
    assert [f["total_scans"] for f in _ratio_flags(ctx)] == [20]
