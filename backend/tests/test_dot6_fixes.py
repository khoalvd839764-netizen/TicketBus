"""Đợt 6: kiểm qua API và database thật — giá khi quét, vé kỳ, xuống xe, vị trí xe, eKYC, HSSV, mã trẻ em."""
from __future__ import annotations

import base64
import hashlib
import hmac
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

import test_be04_offline_sync as B
import test_ts01_be02_be03 as H
from app.core.crypto import canonical_exit_confirm_bytes, get_cccd_hash_key_b64, get_cert_public_key_b64, verify_child_qr
from app.core.database import get_app_engine
from app.main import app
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from qr_helper import make_real_qr

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 64).decode()
TZ = ZoneInfo("Asia/Ho_Chi_Minh")


# ---------- Helpers ----------
def _sql(query: str, **params):
    with get_app_engine().begin() as conn:
        res = conn.execute(text(query), params)
        return res.fetchall() if res.returns_rows else None


def _one(query: str, **params):
    return _sql(query, **params)[0][0]


def _route(*, fare: int = 7000, stops: int = 0, bands=()) -> dict:
    """Tuyến FLAT, hoặc STOP_COUNT khi có bậc số trạm; trạm cách nhau khoảng 1,1 km."""
    rid, fg = uuid.uuid4(), uuid.uuid4()
    _sql("INSERT INTO fare_groups (id, name) VALUES (:i, :n)", i=fg, n=f"FG6-{fg.hex[:8]}")
    _sql(
        "INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from) VALUES (:i, :fg, :f, '2025-01-01')",
        i=uuid.uuid4(), fg=fg, f=fare,
    )
    _sql("INSERT INTO routes (id, network, ref, name) VALUES (:i, 'TEST', :r, 'Tuyến đợt 6')", i=rid, r=f"D{rid.hex[:10]}")
    _sql(
        "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, exit_methods, valid_from) "
        "VALUES (:i, :r, :fg, :m, :e, '2025-01-01')",
        i=uuid.uuid4(), r=rid, fg=fg, m="STOP_COUNT" if bands else "FLAT", e="APP" if bands else None,
    )
    for lo, hi, band_fare in bands:
        _sql(
            "INSERT INTO fare_stop_bands (id, fare_group_id, from_stops, to_stops, fare, valid_from) "
            "VALUES (:i, :fg, :lo, :hi, :f, '2025-01-01')",
            i=uuid.uuid4(), fg=fg, lo=lo, hi=hi, f=band_fare,
        )
    points = []
    for seq in range(1, stops + 1):
        sid = uuid.uuid4()
        lat, lng = 10.70 + 0.01 * (seq - 1), 106.70
        _sql("INSERT INTO stops (id, name, lat, lng) VALUES (:i, :n, :a, :o)", i=sid, n=f"Trạm {seq}", a=lat, o=lng)
        _sql(
            "INSERT INTO route_stops (route_id, stop_id, direction, seq, valid_from) "
            "VALUES (:r, :s, 'OUT', :q, '2025-01-01')",
            r=rid, s=sid, q=seq,
        )
        points.append((lat, lng))
    return {"id": rid, "fare_group_id": fg, "stops": points}


def _shift(client: TestClient, route: dict) -> dict:
    cid = H._create_company(f"D6-{uuid.uuid4().hex[:8]}")
    plate = f"51B-{uuid.uuid4().int % 1000:03d}.{uuid.uuid4().int % 100:02d}"
    ctx = B._open_crew_pos_shift(client, company_id=cid, route_id=route["id"], plate=plate)
    ctx.update(plate=plate, seq=0, prev=None)
    return ctx


def _scan(ctx: dict, user_id: uuid.UUID, *, ago: int = 0, trip_id: str | None = None, mode: str = "OFFLINE") -> dict:
    ts = int(time.time()) - ago
    ctx["seq"] += 1
    event_id = str(uuid.uuid4())
    env, ctx["prev"] = B._sign(
        ctx["hmac_key"],
        ctx["prev"],
        {
            "event_id": event_id, "seq": ctx["seq"], "shift_id": ctx["shift_id"],
            "trip_id": trip_id or str(uuid.uuid4()), "occurred_at": ts * 1000, "kind": "SCAN", "tap": "ON",
            "method": "QR", "qr": make_real_qr(user_id, issued_at_sec=ts),
            "lat": 10.70, "lng": 106.70, "stop_seq": 1, "stop_source": "GPS",
            "mode": mode, "pos_result": "GREEN" if mode == "OFFLINE" else None,
        },
    )
    r = ctx["client"].post("/api/v1/pos/events/sync", headers=ctx["pos_headers"], json={"events": [env]})
    assert r.status_code == 200, r.text
    ack = r.json()["acks"][0]
    assert ack["status"] == "ACCEPTED", ack
    return {**ack["scan"], "scan_id": event_id}


def _passenger(client: TestClient, *, money: int = 200_000, phone_device: bool = True) -> dict:
    uid, _, phone = H._create_user(role="PASSENGER", full_name="Khách đợt 6")
    token, _ = H._login_passenger(client, phone)
    wid = uuid.uuid4()
    _sql("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:i, :u, 0)", i=wid, u=uid)
    if money:
        _sql(
            "INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key) "
            "VALUES (:i, :w, 'TOPUP', :a, :k)",
            i=uuid.uuid4(), w=wid, a=money, k=f"d6:{wid}",
        )
    if phone_device:
        _sql(
            "INSERT INTO devices (id, kind, status, user_id, public_key) VALUES (:i, 'PASSENGER_PHONE', 'ACTIVE', :u, :k)",
            i=uuid.uuid4(), u=uid, k=b"test-key",
        )
    return {"id": uid, "wallet": wid, "phone": phone, "headers": {"Authorization": f"Bearer {token}"}}


def _balance(pax: dict) -> int:
    return int(_one("SELECT COALESCE(SUM(amount),0) FROM wallet_transactions WHERE wallet_id=:w AND type<>'DEBT'", w=pax["wallet"]))


def _day_price() -> None:
    if not _sql("SELECT 1 FROM pass_prices WHERE kind='DAY' AND fare_group_id IS NULL"):
        _sql("INSERT INTO pass_prices (id, kind, price, valid_from) VALUES (:i, 'DAY', 20000, '2025-01-01')", i=uuid.uuid4())


def _buy_day(client: TestClient, pax: dict, key: str | None = None):
    _day_price()
    return client.post(
        "/api/v1/passenger/passes",
        headers={**pax["headers"], "Idempotency-Key": key or uuid.uuid4().hex},
        json={"kind": "DAY"},
    )


@contextmanager
def _off_peak_all_day(percent: int = 20):
    band = uuid.uuid4()
    today = datetime.now(TZ).date()
    _sql(
        "INSERT INTO time_bands (id, start_time, end_time, discount_percent, valid_from, valid_to) "
        "VALUES (:i, '00:00', '23:59:59.999999', :p, :d, :d)",
        i=band, p=percent, d=today,
    )
    try:
        yield
    finally:
        _sql("UPDATE time_bands SET valid_from='2000-01-01', valid_to='2000-01-01' WHERE id=:i", i=band)


def _parallel(*calls):
    with ThreadPoolExecutor(max_workers=len(calls)) as pool:
        return [f.result() for f in [pool.submit(c) for c in calls]]


def _iso(ago: float) -> str:
    return (datetime.now(timezone.utc) - timedelta(seconds=ago)).isoformat()


def _position(ctx: dict, point, *, ago: float, **extra):
    return ctx["client"].post(
        "/api/v1/pos/vehicle-positions",
        headers=ctx["pos_headers"],
        json={"lat": point[0], "lng": point[1], "accuracy_m": 10, "recorded_at": _iso(ago), **extra},
    )


_PHONE_KEY = ec.generate_private_key(ec.SECP256R1())


def _sign_exit(pax: dict, body: dict) -> str:
    """Gắn khóa thật vào điện thoại đã đăng ký rồi ký chuỗi TBEXIT1. Thân cố ý sai thì gửi chữ ký giả."""
    spki = _PHONE_KEY.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    _sql("UPDATE devices SET public_key=:k WHERE user_id=:u AND kind='PASSENGER_PHONE'", k=spki, u=pax["id"])
    try:
        msg = canonical_exit_confirm_bytes(
            scan_on_id=body.get("scan_on_id"),
            is_mocked=bool(body.get("is_mocked")),
            offline_samples=body.get("offline_samples"),
            **{k: body[k] for k in ("exit_id", "lat1", "lng1", "accuracy1_m", "measured_at1", "lat2", "lng2", "accuracy2_m", "measured_at2")},
        )
    except ValueError:
        return "sai"
    return base64.b64encode(_PHONE_KEY.sign(msg, ec.ECDSA(hashes.SHA256()))).decode("ascii")


def _exit(pax: dict, point, *, client: TestClient, exit_id: str | None = None, **extra):
    body = {
        "exit_id": exit_id or str(uuid.uuid4()),
        "lat1": point[0], "lng1": point[1], "accuracy1_m": 10, "measured_at1": _iso(40),
        "lat2": point[0], "lng2": point[1], "accuracy2_m": 10, "measured_at2": _iso(10),
        **extra,
    }
    body["signature"] = _sign_exit(pax, body)
    return client.post("/api/v1/passenger/exit-confirm", headers=pax["headers"], json=body)


def _stop_route() -> dict:
    # 6 trạm: đi được tối đa 5 trạm, bậc 6+ trạm không được dùng khi lên
    return _route(stops=6, bands=[(1, 3, 5000), (4, 5, 7000), (6, None, 15000)])


# ---------- Giá khi quét thật ----------
def test_scan_applies_off_peak_student_and_cap_on_undiscounted_fare():
    client = TestClient(app)
    ctx = _shift(client, _route(fare=7000))
    pax = _passenger(client)
    student = _passenger(client)
    _sql("UPDATE users SET concession='STUDENT', concession_until=CURRENT_DATE + 100 WHERE id=:u", u=student["id"])
    with _off_peak_all_day():
        rides = [_scan(ctx, pax["id"], ago=60 - i * 10) for i in range(5)]
        s = _scan(ctx, student["id"], ago=5)
    # Trần ngày = 3 x 7.000đ (giá xét trần không trừ thấp điểm)
    assert [r["fare_charged"] for r in rides] == [5000, 5000, 5000, 5000, 1000]
    assert [r["fare_rule_applied"] for r in rides][-1] == "CAP_DAY"
    assert (s["fare_charged"], s["fare_rule_applied"]) == (2000, "STUDENT")
    assert _one("SELECT cap_fare FROM scan_logs WHERE id=:i", i=s["scan_id"]) == 3000


def test_scan_transfer_frees_only_second_leg():
    client = TestClient(app)
    a, b, c = (_shift(client, _route(fare=7000)) for _ in range(3))
    pax = _passenger(client)
    r1 = _scan(a, pax["id"], ago=60)
    r2 = _scan(b, pax["id"], ago=40)
    r3 = _scan(c, pax["id"], ago=20)
    assert [r["fare_charged"] for r in (r1, r2, r3)] == [7000, 0, 7000]
    assert r2["fare_rule_applied"] == "TRANSFER"
    # Lượt chen giữa về muộn: lượt gốc đã cho một chặng miễn phí nên lượt này phải trả
    late = _passenger(client)
    _scan(a, late["id"], ago=60)
    _scan(b, late["id"], ago=20)
    assert _scan(c, late["id"], ago=40)["fare_charged"] == 7000


def test_scan_uses_and_activates_pass_but_not_one_bought_later():
    client = TestClient(app)
    ctx = _shift(client, _route(fare=7000))
    pax = _passenger(client)
    assert _buy_day(client, pax).status_code == 201
    # Lượt đi trước lúc mua vé (đồng bộ muộn) vẫn tính tiền, không kích hoạt
    early = _scan(ctx, pax["id"], ago=600)
    assert early["fare_charged"] == 7000
    assert _one("SELECT activated_at FROM passes WHERE user_id=:u", u=pax["id"]) is None
    time.sleep(1.1)
    ride = _scan(ctx, pax["id"], mode="ONLINE")
    assert (ride["fare_charged"], ride["fare_rule_applied"]) == (0, "PASS")
    assert _one("SELECT activated_at FROM passes WHERE user_id=:u", u=pax["id"]) is not None


def test_flat_elderly_group_stops_at_concession_step(monkeypatch):
    client = TestClient(app)
    original = FareWalletRepository.get_policies_at
    # Bảng fare_policies không cho sửa lại bản đã hiệu lực nên đổi tham số ngay ở lớp đọc
    monkeypatch.setattr(
        FareWalletRepository,
        "get_policies_at",
        lambda self, day: {**original(self, day), "ELDERLY_FARE": "2000"},
    )
    stop_ctx = _shift(client, _stop_route())
    other = _shift(client, _route(fare=7000))
    pax = _passenger(client)
    _sql("UPDATE users SET concession='ELDERLY' WHERE id=:u", u=pax["id"])
    first = _scan(stop_ctx, pax["id"], ago=40)
    second = _scan(other, pax["id"], ago=20)
    assert [first["fare_rule_applied"], second["fare_rule_applied"]] == ["ELDERLY_FLAT", "ELDERLY_FLAT"]
    assert second["fare_charged"] == 2000
    assert first["exit_methods"] == [] and first["is_max_fare"] is False
    assert _one("SELECT cap_fare FROM scan_logs WHERE id=:i", i=first["scan_id"]) is None


def test_stop_count_charges_reachable_max_and_exit_refunds_difference():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    ride = _scan(ctx, pax["id"], ago=600)
    assert (ride["fare_charged"], ride["is_max_fare"], ride["exit_methods"]) == (7000, True, ["APP"])

    stop2 = route["stops"][1]
    trip = str(_one("SELECT trip_id FROM scan_logs WHERE id=:i", i=ride["scan_id"]))
    assert _position(ctx, stop2, ago=45, trip_id=trip).status_code == 200
    assert _position(ctx, stop2, ago=12, trip_id=trip, vehicle_plate="BIEN-GIA").status_code == 200
    assert _sql("SELECT DISTINCT vehicle_plate FROM vehicle_positions WHERE trip_id=CAST(:t AS uuid)", t=trip) == [(ctx["plate"],)]

    exit_id = str(uuid.uuid4())
    first = {"measured_at1": _iso(40), "measured_at2": _iso(10)}
    wait = _exit(pax, stop2, client=client, exit_id=exit_id, **first).json()
    assert wait["status"] == "WAITING_BUS", wait
    # Đi bộ khỏi trạm khi xe còn đỗ: lần đo sau không cần gần trạm
    walked = {"lat": stop2[0] + 0.002, "lng": stop2[1], "accuracy_m": 10, "measured_at": _iso(2)}
    done = _exit(pax, stop2, client=client, exit_id=exit_id, offline_samples=[walked], **first).json()
    assert (done["status"], done["gps_check"], done["refund_amount"], done["final_fare"]) == ("REFUNDED", "THREE_WAY", 2000, 5000)
    assert _balance(pax) == 200_000 - 5000

    again = _exit(pax, stop2, client=client, exit_id=exit_id).json()
    assert again["duplicate"] is True and again["refund_amount"] == 2000 and _balance(pax) == 195_000
    # Người khác gửi cùng exit_id không thấy được lượt này
    stranger = _passenger(client)
    other = _exit(stranger, stop2, client=client, exit_id=exit_id).json()
    assert other["status"] == "REJECTED" and "scan_off_id" not in other

    # Trần lấy giá cuối sau hoàn: 5.000 đã thu, trần 3 x 7.000 (lượt sau đi tuyến đồng giá 7.000)
    flat = _shift(client, _route(fare=7000))
    fares = [_scan(flat, pax["id"], ago=30 - i * 5)["fare_charged"] for i in range(4)]
    assert fares[0] == 0  # chuyển tuyến từ lượt số trạm
    assert fares[1:] == [7000, 7000, 2000]  # 5.000 + 7.000 + 7.000 + 2.000 = 21.000


def test_pass_bought_after_boarding_gives_no_refund():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    _scan(ctx, pax["id"], ago=600)
    assert _buy_day(client, pax).status_code == 201
    res = _exit(pax, route["stops"][1], client=client).json()
    assert (res["status"], res["refund_amount"], res["final_fare"]) == ("REFUNDED", 2000, 5000)
    assert _one("SELECT activated_at FROM passes WHERE user_id=:u", u=pax["id"]) is None


# ---------- Vé kỳ ----------
def test_purchase_pass_validation_and_concurrent_same_key():
    client = TestClient(app)
    pax = _passenger(client)
    key = uuid.uuid4().hex
    _day_price()
    a, b = _parallel(lambda: _buy_day(client, pax, key), lambda: _buy_day(client, pax, key))
    assert sorted([a.status_code, b.status_code]) == [200, 201], (a.text, b.text)
    assert a.json()["id"] == b.json()["id"]
    assert _one("SELECT count(*) FROM passes WHERE user_id=:u", u=pax["id"]) == 1
    assert _balance(pax) == 180_000

    hdr = {**pax["headers"], "Idempotency-Key": uuid.uuid4().hex}
    for body in ({"kind": "DAY", "fare_group_id": "abc"}, {"kind": "MONTH_ROUTE", "route_id": "abc"}):
        assert client.post("/api/v1/passenger/passes", headers=hdr, json=body).status_code == 422
    route = _route()
    wrong = client.post(
        "/api/v1/passenger/passes",
        headers=hdr,
        json={"kind": "MONTH_ROUTE", "route_id": str(route["id"]), "fare_group_id": str(uuid.uuid4())},
    )
    assert wrong.status_code == 422, wrong.text

    pass_id = a.json()["id"]
    _sql("UPDATE passes SET activate_before = now() - interval '1 day' WHERE id=CAST(:i AS uuid)", i=pass_id)
    late = client.post(f"/api/v1/passenger/passes/{pass_id}/cancel", headers=pax["headers"])
    assert late.status_code == 400 and late.json()["code"] == "PASS_ACTIVATE_EXPIRED"
    assert _balance(pax) == 180_000

    _sql("UPDATE wallets SET debt_balance=1000 WHERE id=:w", w=pax["wallet"])
    debt = _buy_day(client, pax)
    assert debt.status_code == 400 and debt.json()["code"] == "ACCOUNT_HAS_DEBT"


# ---------- Xác nhận xuống ----------
def test_exit_concurrent_requests_refund_once():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    _scan(ctx, pax["id"], ago=600)
    stop = route["stops"][1]
    a, b = _parallel(lambda: _exit(pax, stop, client=client), lambda: _exit(pax, stop, client=client))
    statuses = sorted([a.json()["status"], b.json()["status"]])
    assert statuses == ["REFUNDED", "REJECTED"], (a.text, b.text)
    assert _balance(pax) == 195_000


def test_exit_rejects_bad_times_input_and_missing_device():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client, phone_device=False)
    ride = _scan(ctx, pax["id"], ago=4 * 3600)
    stop = route["stops"][1]

    def reason(**extra):
        return _exit(pax, stop, client=client, **extra).json().get("reason_code")

    # Quá EXIT_MATCH_HOURS kể cả khi chỉ rõ lượt lên
    assert reason(scan_on_id=ride["scan_id"]) == "NO_OPEN_BOARDING"
    assert reason(measured_at1=_iso(-3600), measured_at2=_iso(-3700)) == "MEASURE_TIME_INVALID"
    assert reason(measured_at1=_iso(90000), measured_at2=_iso(89900)) == "MEASURE_TIME_INVALID"
    assert reason(measured_at1=_iso(20), measured_at2=_iso(10)) == "MEASURE_TOO_CLOSE"
    assert reason(scan_on_id=ride["scan_id"], measured_at1=_iso(5 * 3600), measured_at2=_iso(5 * 3600 - 30)) == "MEASURE_TIME_INVALID"
    for bad in ({"exit_id": "x"}, {"scan_on_id": "x"}, {"lat1": 200}, {"measured_at1": "hôm qua"}):
        body_exit = bad.pop("exit_id", None)
        assert _exit(pax, stop, client=client, exit_id=body_exit, **bad).status_code == 422

    _scan(ctx, pax["id"], ago=300)
    res = _exit(pax, stop, client=client)
    assert res.status_code == 400 and res.json()["code"] == "DEVICE_REQUIRED"


def test_exit_flags_mock_location_and_off_route_once():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    for _ in range(2):
        assert _exit(pax, route["stops"][1], client=client, is_mocked=True).json()["reason_code"] == "MOCK_LOCATION_DETECTED"
    ride = _scan(ctx, pax["id"], ago=600)
    trip = str(_one("SELECT trip_id FROM scan_logs WHERE id=:i", i=ride["scan_id"]))
    assert _position(ctx, route["stops"][5], ago=12, trip_id=trip).status_code == 200
    for _ in range(2):
        assert _exit(pax, route["stops"][1], client=client).json()["reason_code"] == "EXIT_NOT_ON_ROUTE"
    kinds = _sql("SELECT kind, count(*) FROM review_flags WHERE target_id=:u GROUP BY kind ORDER BY kind", u=pax["id"])
    assert [tuple(r) for r in kinds] == [("EXIT_NOT_ON_ROUTE", 1), ("MOCK_LOCATION", 1)]


# ---------- Vị trí xe, quản lý, báo cáo ----------
def test_vehicle_positions_only_from_open_shift():
    client = TestClient(app)
    route = _stop_route()
    ctx, other = _shift(client, route), _shift(client, route)
    pax = _passenger(client)
    ride = _scan(other, pax["id"])
    other_trip = str(_one("SELECT trip_id FROM scan_logs WHERE id=:i", i=ride["scan_id"]))
    stop = route["stops"][0]

    stolen = _position(ctx, stop, ago=1, trip_id=other_trip)
    assert stolen.status_code == 404 and stolen.json()["code"] == "TRIP_NOT_FOUND"
    assert _position(ctx, stop, ago=-3600).status_code == 422
    assert _position(ctx, ("abc", 1), ago=1).status_code == 422

    crew_id, crew, _ = H._create_user(role="CREW", company_id=ctx["company_id"])
    it_id, it_user, _ = H._create_user(role="IT", company_id=ctx["company_id"])
    token = H._prepare_and_login_pos(client, it_user, crew)[0]
    idle = _position({**ctx, "pos_headers": {"Authorization": f"Bearer {token}"}}, stop, ago=1)
    assert idle.status_code == 404


def test_notify_discrepancy_recipient_reveal_phone_and_report_dates():
    client = TestClient(app)
    ctx = _shift(client, _route())
    cid = ctx["company_id"]
    _sql("UPDATE shifts SET status='DISCREPANCY' WHERE id=CAST(:i AS uuid)", i=ctx["shift_id"])
    peer_id, _, _ = H._create_user(role="MANAGER", scope="COMPANY", company_id=cid)
    foreign_id, _, _ = H._create_user(role="MANAGER", scope="COMPANY", company_id=H._create_company("D6-khac"))
    pax_id, _, pax_phone = H._create_user(role="PASSENGER")
    url = f"/api/v1/admin/shifts/{ctx['shift_id']}/notify-discrepancy"
    for bad in (pax_id, foreign_id):
        r = client.post(url, headers=ctx["mgr_headers"], json={"note": "lệch", "recipient_user_id": str(bad)})
        assert r.status_code == 404, r.text
    assert client.post(url, headers=ctx["mgr_headers"], json={"note": "lệch", "recipient_user_id": "x"}).status_code == 422
    ok = client.post(url, headers=ctx["mgr_headers"], json={"note": "lệch", "recipient_user_id": str(peer_id)})
    assert ok.status_code == 200 and ok.json()["notified_count"] == 1

    reveal = f"/api/v1/admin/users/{pax_id}/reveal-phone"
    assert client.post(reveal, headers=ctx["mgr_headers"], json={"reason": "tra cứu"}).status_code == 403
    _, center, _ = H._create_user(role="MANAGER", scope="CENTER_CARE")
    hdr = {"Authorization": f"Bearer {H._login_admin(client, center)}"}
    assert client.post(reveal, headers=hdr, json={"reason": "khiếu nại"}).json() == {"phone": pax_phone}

    report = "/api/v1/admin/reports/phone-only-exits"
    assert client.get(f"{report}?from_date=2026-01-01&to_date=2027-01-01", headers=hdr).status_code == 403
    _, ops_user, _ = H._create_user(role="MANAGER", scope="CENTER_OPS")
    ops_hdr = {"Authorization": f"Bearer {H._login_admin(client, ops_user)}"}
    assert client.get(f"{report}?from_date=abc&to_date=2026-01-01", headers=ops_hdr).status_code == 422
    assert client.get(f"{report}?from_date=2026-01-01&to_date=2027-01-01", headers=ops_hdr).status_code == 200


# ---------- eKYC, HSSV, trẻ em ----------
def test_ekyc_hash_matches_pos_and_binds_one_account():
    client = TestClient(app)
    a, b = _passenger(client), _passenger(client)
    number = f"0790{uuid.uuid4().int % 10**8:08d}"
    url = "/api/v1/passenger/ekyc/verify"
    for bad in ({"cccd_number": number[:9], "birth_year": 1990}, {"cccd_number": number, "birth_year": "abc"}, {}):
        assert client.post(url, headers=a["headers"], json=bad).status_code == 422
    body = {"cccd_number": number, "birth_year": 1950, "cccd_front_base64": JPEG}
    r1, r2 = _parallel(
        lambda: client.post(url, headers=a["headers"], json=body),
        lambda: client.post(url, headers=b["headers"], json=body),
    )
    assert sorted([r1.status_code, r2.status_code]) == [200, 409], (r1.text, r2.text)
    stored = _one("SELECT cccd_hash FROM users WHERE cccd_hash IS NOT NULL AND id IN (:a, :b)", a=a["id"], b=b["id"])
    # Đúng công thức cccdHash của POS: HMAC-SHA256(khóa tải xuống POS, 12 chữ số)
    assert stored == hmac.new(base64.b64decode(get_cccd_hash_key_b64()), number.encode(), hashlib.sha256).hexdigest()


def test_child_pass_qr_is_verifiable_with_server_public_key():
    client = TestClient(app)
    pax = _passenger(client)
    today = datetime.now(TZ).date()
    r = client.post(
        "/api/v1/passenger/child-passes",
        headers=pax["headers"],
        json={"display_name": "Bin", "birth_date": today.replace(year=today.year - 10, day=1).isoformat()},
    )
    assert r.status_code == 201, r.text
    spki = base64.b64decode(get_cert_public_key_b64())
    payload = verify_child_qr(r.json()["qr_payload"], spki)
    assert (str(payload.child_pass_id), payload.qr_version, payload.valid_until) == (r.json()["id"], 1, r.json()["valid_until"])
    bad = client.post("/api/v1/passenger/child-passes", headers=pax["headers"], json={"display_name": "Bin", "birth_date": "x"})
    assert bad.status_code == 422


def test_student_application_validation_and_keeps_elderly():
    client = TestClient(app)
    pax = _passenger(client)
    url = "/api/v1/passenger/concession-applications"
    today = datetime.now(TZ).date()
    start = today.year if today.month >= 10 else today.year - 1
    good = {"school": "ĐH Test", "school_year": f"{start}-{start + 1}", "document_base64": JPEG}
    for bad in (
        {**good, "school_year": "2099"},
        {**good, "school_year": f"{start}-{start + 2}"},
        {**good, "school_year": f"{start + 2}-{start + 3}"},
        {**good, "document_base64": "@@@@"},
        {**good, "document_base64": base64.b64encode(b"GIF89a....").decode()},
        {**good, "document_base64": base64.b64encode(b"\xff\xd8\xff" + b"0" * (5 * 1024 * 1024)).decode()},
        {**good, "school": 5},
    ):
        r = client.post(url, headers=pax["headers"], json=bad)
        assert r.status_code == 422, r.text[:200]

    made = client.post(url, headers=pax["headers"], json=good)
    assert made.status_code == 201, made.text
    doc = client.get(f"{url}/{made.json()['id']}/document", headers=pax["headers"])
    assert doc.status_code == 200 and doc.content == base64.b64decode(JPEG)

    _sql("UPDATE users SET concession='ELDERLY' WHERE id=:u", u=pax["id"])
    _, center, _ = H._create_user(role="MANAGER", scope="CENTER_CARE")
    hdr = {"Authorization": f"Bearer {H._login_admin(client, center)}"}
    review = f"/api/v1/admin/concession-applications/{made.json()['id']}/review"
    assert client.post(review, headers=hdr, json={"decision": 1}).status_code == 422
    assert client.post(review, headers=hdr, json={"decision": "APPROVED"}).status_code == 200
    assert _one("SELECT concession FROM users WHERE id=:u", u=pax["id"]) == "ELDERLY"


def test_report_lost_card_with_otp():
    client = TestClient(app)
    pax = _passenger(client)
    card = uuid.uuid4()
    _sql(
        "INSERT INTO physical_cards (id, uid, owner_user_id, card_type, status, deposit_amount) "
        "VALUES (:i, :uid, :u, 'STANDARD', 'ACTIVE', 20000)",
        i=card, uid=card.hex[:14], u=pax["id"],
    )
    base = f"/api/v1/passenger/cards/{card}/report-lost"
    otp = client.post(f"{base}/otp", headers=pax["headers"])
    assert otp.status_code == 200, otp.text
    bad = client.post(base, headers=pax["headers"], json={"otp_challenge_id": "x", "code": "1"})
    assert bad.status_code == 422, bad.text
    done = client.post(
        base,
        headers=pax["headers"],
        json={"otp_challenge_id": otp.json()["challenge_id"], "code": otp.json()["dev_otp"]},
    )
    assert done.status_code == 200 and done.json()["status"] == "LOCKED", done.text


def test_exit_recalculates_with_concession_applied_at_boarding():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    pax = _passenger(client)
    ride = _scan(ctx, pax["id"], ago=600)
    assert ride["fare_charged"] == 7000
    assert _one("SELECT concession FROM scan_logs WHERE id=:i", i=ride["scan_id"]) == "NONE"
    # Lên xe giá thường rồi mới được ưu đãi: chỉ hoàn phần chênh theo số trạm
    _sql("UPDATE users SET concession='ELDERLY' WHERE id=:u", u=pax["id"])
    res = _exit(pax, route["stops"][1], client=client).json()
    assert (res["status"], res["refund_amount"], res["final_fare"]) == ("REFUNDED", 2000, 5000)

    student = _passenger(client)
    _sql("UPDATE users SET concession='STUDENT', concession_until=CURRENT_DATE + 100 WHERE id=:u", u=student["id"])
    ride = _scan(ctx, student["id"], ago=600)
    assert ride["fare_charged"] == 3000
    _sql("UPDATE users SET concession='NONE', concession_until=NULL WHERE id=:u", u=student["id"])
    res = _exit(student, route["stops"][1], client=client).json()
    assert (res["refund_amount"], res["final_fare"]) == (1000, 2000)


def test_reviewer_cannot_review_own_application():
    client = TestClient(app)
    uid, center, _ = H._create_user(role="MANAGER", scope="CENTER_CARE")
    app_id = uuid.uuid4()
    _sql(
        "INSERT INTO card_applications (id, user_id, kind, school, school_year, document_url) "
        "VALUES (:i, :u, 'STUDENT', 'ĐH Test', '2026-2027', 'x.jpg')",
        i=app_id, u=uid,
    )
    hdr = {"Authorization": f"Bearer {H._login_admin(client, center)}"}
    for body in ({"decision": "APPROVED"}, {"decision": "REJECTED", "reject_reason": "x"}):
        r = client.post(f"/api/v1/admin/concession-applications/{app_id}/review", headers=hdr, json=body)
        assert r.status_code == 403 and r.json()["code"] == "SELF_REVIEW_FORBIDDEN", r.text
    with pytest.raises(IntegrityError):
        _sql("UPDATE card_applications SET status='APPROVED', reviewed_by=user_id WHERE id=:i", i=app_id)
