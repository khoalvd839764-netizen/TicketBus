"""Tên tuyến theo ngày hiệu lực và thông báo thay đổi tuyến, giá (change-approval)."""
from __future__ import annotations

import asyncio
import concurrent.futures
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.scheduler import AdvisoryLockScheduler
from app.core.security import DataScope, hash_password
from app.main import app
from app.modules.reporting.application.be08_service import Be08Service
from app.modules.reporting.application.change_notice import CUSTOMER_POLICIES, run_change_jobs
from test_dot6_fixes import _one, _passenger, _route, _sql
from test_dot7_be08 import _create_boarded_ride, _create_user, _session_scope, db_ready  # noqa: F401

pytestmark = pytest.mark.usefixtures("db_ready")
client = TestClient(app, raise_server_exceptions=False)
TODAY = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date()
EFF = TODAY + timedelta(days=5)
PASSWORD = "MatKhau!Dot8"
REASON = "Kiểm đợt 8"


@pytest.fixture(autouse=True)
def _clean_requests():
    yield
    _sql("UPDATE change_requests SET status='CANCELLED' WHERE reason=:r AND status IN ('DRAFT', 'PENDING')", r=REASON)


# ---------- Dựng dữ liệu ----------
def _user(role: str, scope: str | None = None, company: uuid.UUID | None = None) -> dict:
    name = f"d8{uuid.uuid4().hex[:12]}"
    with get_app_engine().begin() as conn:
        uid = _create_user(conn, f"08{uuid.uuid4().int % 100_000_000:08d}", f"Đợt 8 {role}", role, scope)
    _sql(
        "UPDATE users SET username=:n, password_hash=:p, company_id=:c WHERE id=:i",
        n=name, p=hash_password(PASSWORD), c=company, i=uid,
    )
    return {"id": uid, "username": name}


def _company() -> uuid.UUID:
    cid = uuid.uuid4()
    _sql(
        "INSERT INTO transport_companies (id, name, business_code, address, legal_representative, license_no, "
        "license_issued_at, license_issuer, license_document_url, status) "
        "VALUES (:i, :n, :b, 'x', 'x', :l, '2025-01-01', 'x', 'x', 'ACTIVE')",
        i=cid, n=f"Đơn vị {cid.hex[:6]}", b=cid.hex[:12], l=cid.hex[12:24],
    )
    return cid


def _assign(user: dict, company: uuid.UUID, *, route: dict | None, on: date, status: str = "PUBLISHED") -> None:
    start = datetime.combine(on, datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=1)
    _sql(
        "INSERT INTO shift_assignments (id, user_id, route_id, company_id, vehicle_plate, counter_location, work_date, role, start_at, end_at, status) "
        "VALUES (:i, :u, :r, :c, :v, :q, :d, :role, :s, :e, :st)",
        i=uuid.uuid4(), u=user["id"], r=route and route["id"], c=company, v="51B-D8" if route else None,
        q=None if route else "Quầy 1", d=on, role="CREW" if route else "CASHIER", s=start, e=start + timedelta(hours=4), st=status,
    )


def _new_route(**kw) -> dict:
    r = _route(**kw)
    rid = r.get("id") or r.get("route_id")
    ref, fg = _sql(
        "SELECT r.ref, v.fare_group_id FROM routes r JOIN route_versions v ON v.route_id=r.id WHERE r.id=:i", i=rid
    )[0]
    return {"id": rid, "ref": ref, "fg": fg}


def _rider(route: dict, *, age_days: int = 1, pax: dict | None = None) -> dict:
    pax = pax or _passenger(client)
    with get_app_engine().begin() as conn:
        _create_boarded_ride(conn, pax["id"], pax["wallet"], route_ref=route["ref"], fare=7000, age_days=age_days)
    return pax


def _pass(kind: str, *, routes: tuple = (), group: uuid.UUID | None = None, expired: bool = False) -> dict:
    pax = _passenger(client)
    pid = uuid.uuid4()
    before = datetime.now(timezone.utc) + timedelta(days=-1 if expired else 60)
    _sql(
        "INSERT INTO passes (id, user_id, kind, price, activate_before, fare_group_id) VALUES (:i, :u, :k, 1000, :b, :g)",
        i=pid, u=pax["id"], k=kind, b=before, g=group,
    )
    for r in routes:
        _sql("INSERT INTO pass_routes (pass_id, route_id) VALUES (:p, :r)", p=pid, r=r["id"])
    return pax


def _managed_card(owner: dict) -> dict:
    manager = _passenger(client)
    _sql(
        "INSERT INTO physical_cards (id, uid, owner_user_id, managed_by_user_id, card_type, status) "
        "VALUES (:i, :u, :o, :m, 'STANDARD', 'ACTIVE')",
        i=uuid.uuid4(), u=uuid.uuid4().hex, o=owner["id"], m=manager["id"],
    )
    return manager


# ---------- Duyệt thay đổi ----------
def _call(method: str, *args, **kwargs):
    with Session(get_app_engine()) as db:
        return getattr(Be08Service(db), method)(*args, **kwargs)


def _center() -> DataScope:
    return _session_scope(_user("MANAGER", "CENTER_OPS")["id"], "MANAGER:CENTER_OPS")


def _admin() -> DataScope:
    return _session_scope(_user("ADMIN")["id"], "ADMIN")


def _submit(kind: str, key: str, after: dict, eff: date = EFF) -> uuid.UUID:
    cr = _call(
        "create_change_request", _center(), kind=kind, target_key=key, company_id=None, after=after,
        reason=REASON, decision_no="QD-08", effective_from=eff, submit=True,
    )
    return uuid.UUID(cr["id"])


def _approve(kind: str, key: str, after: dict, eff: date = EFF) -> uuid.UUID:
    cr = _submit(kind, key, after, eff)
    _call("approve_change_request", _admin(), cr)
    return cr


def _fare(route: dict, price: int, eff: date = EFF) -> uuid.UUID:
    return _approve("FARE", f"fare_group:{route['fg']}", {"base_fare": price}, eff)


def _sent(cr: uuid.UUID, phase: str = "APPROVED", audience: str = "PASSENGER") -> dict:
    """{user_id: nội dung}; một người hai dòng là lỗi."""
    rows = _sql(
        "SELECT user_id, body FROM notifications WHERE data->>'change_request_id'=:c "
        "AND data->>'phase'=:p AND data->>'audience'=:a",
        c=str(cr), p=phase, a=audience,
    )
    out = {r[0]: r[1] for r in rows}
    assert len(out) == len(rows)
    return out


def _count(cr: uuid.UUID) -> int:
    return _one("SELECT count(*) FROM notifications WHERE data->>'change_request_id'=:c", c=str(cr))


def _name(route: dict) -> str:
    return _one("SELECT name FROM routes WHERE id=:i", i=route["id"])


def _rename(route: dict, name: str | None, eff: date, **extra) -> uuid.UUID:
    return _approve("ROUTE", f"route:{route['id']}", {**({"name": name} if name else {}), **extra}, eff)


def _dmy(d: date) -> str:
    return d.strftime("%d/%m/%Y")


# ---------- 1. Tên tuyến theo ngày hiệu lực ----------
def test_route_name_changes_only_on_effective_date_and_catches_up():
    route, late = _new_route(), _new_route()
    old = _name(route)
    _rename(route, "Tên mới", EFF)
    _rename(late, "Tên bắt kịp", EFF)
    assert _name(route) == old
    run_change_jobs(EFF - timedelta(days=1))
    assert _name(route) == old
    run_change_jobs(EFF)
    run_change_jobs(EFF)
    assert _name(route) == "Tên mới"
    # Server tắt qua ngày: lần chạy sau vẫn đổi
    _sql("UPDATE routes SET name=:n WHERE id=:i", n=old, i=late["id"])
    run_change_jobs(EFF + timedelta(days=40))
    assert _name(late) == "Tên bắt kịp"


def test_successive_versions_keep_the_latest_given_name():
    route = _new_route()
    old = _name(route)
    a, b, c = (TODAY + timedelta(days=n) for n in (10, 20, 30))
    _rename(route, "Tên A", a)
    _rename(route, None, b)
    _rename(route, "Tên A", c)  # trùng tên đang có hiệu lực ngay trước đó: không lưu
    assert [r[0] for r in _sql("SELECT name FROM route_versions WHERE route_id=:i ORDER BY valid_from", i=route["id"])] == [
        None, "Tên A", None, None,
    ]
    d = TODAY + timedelta(days=40)
    _rename(route, old, d)  # quay lại tên cũ là một lần đổi thật
    for on, expected in ((a - timedelta(days=1), old), (a, "Tên A"), (b, "Tên A"), (c, "Tên A"), (d, old)):
        run_change_jobs(on)
        assert _name(route) == expected, on


def test_source_changed_and_scheduled_checks_hold_around_the_name_switch():
    route = _new_route()
    key = f"route:{route['id']}"
    _rename(route, "Tên hẹn", EFF)
    with pytest.raises(ProblemException) as exc:
        _submit("ROUTE", key, {"name": "Chen ngang"}, EFF)
    assert exc.value.code == "SCHEDULED_CHANGE_EXISTS"
    pending = _submit("ROUTE", key, {"name": "Sau đó"}, EFF + timedelta(days=5))
    # Giả lập đã tới ngày hiệu lực của bản trước
    _sql("UPDATE route_versions SET valid_to=CAST(:t AS date) - 1 WHERE route_id=:i AND valid_to IS NOT NULL", t=TODAY, i=route["id"])
    _sql("UPDATE route_versions SET valid_from=:t WHERE route_id=:i AND name='Tên hẹn'", t=TODAY, i=route["id"])
    for _ in range(2):  # trước và sau khi bộ hẹn giờ đổi routes.name đều cho cùng kết quả
        with pytest.raises(ProblemException) as exc:
            _call("approve_change_request", _admin(), pending)
        assert exc.value.code == "SOURCE_CHANGED"
        run_change_jobs(TODAY)
    assert _name(route) == "Tên hẹn"
    fresh = _new_route()
    keep = _submit("ROUTE", f"route:{fresh['id']}", {"name": "Đổi"})
    run_change_jobs(TODAY)
    _call("approve_change_request", _admin(), keep)


# ---------- 2. Ai nhận, khi nào ----------
def test_fare_change_reaches_only_affected_people_once_then_reminds_once():
    route, other = _new_route(fare=7000), _new_route(fare=7000)
    company = _company()

    rider = _rider(route)
    manager = _managed_card(rider)
    _sql("INSERT INTO passes (id, user_id, kind, price, activate_before) VALUES (:i, :u, 'MONTH_ALL', 1, now() + interval '30 days')",
         i=uuid.uuid4(), u=rider["id"])  # khớp hai điều kiện vẫn chỉ một thông báo
    all_pass = _pass("MONTH_ALL")
    group_pass = _pass("WEEK", group=route["fg"])
    route_pass = _pass("MONTH_ROUTE", routes=(route,))
    outsiders = [
        _rider(other), _rider(route, age_days=40), _pass("MONTH_ROUTE", routes=(other,)),
        _pass("WEEK", group=other["fg"]), _pass("MONTH_ALL", expired=True),
    ]

    crew, gone, early, elsewhere = (_user("CREW", company=company) for _ in range(4))
    cashier = _user("CASHIER", company=company)
    _assign(crew, company, route=route, on=EFF)
    _assign(crew, company, route=route, on=EFF + timedelta(days=1))
    _assign(gone, company, route=route, on=EFF, status="CANCELLED")
    _assign(early, company, route=route, on=EFF - timedelta(days=1))
    _assign(elsewhere, company, route=other, on=EFF)
    _assign(cashier, company, route=None, on=EFF)

    cr = _fare(route, 8000)
    expected = {p["id"] for p in (rider, manager, all_pass, group_pass, route_pass)}
    got = _sent(cr)
    assert expected <= set(got)
    assert not {p["id"] for p in outsiders} & set(got)
    body = f"Tuyến {route['ref']}: giá vé đổi từ 7.000đ thành 8.000đ từ {_dmy(EFF)}."
    assert set(got.values()) == {body}
    assert set(_sent(cr, audience="STAFF")) == {crew["id"]}

    run_change_jobs(EFF - timedelta(days=1))
    assert not _sent(cr, "EFFECTIVE")
    late_rider = _rider(route)  # người mới đi sau khi duyệt: chỉ nhận lần nhắc
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(run_change_jobs, [EFF] * 4))
    reminded = _sent(cr, "EFFECTIVE")
    assert expected | {late_rider["id"]} <= set(reminded)
    assert not {p["id"] for p in outsiders} & set(reminded)
    assert set(reminded.values()) == {body}
    assert set(_sent(cr, "EFFECTIVE", "STAFF")) == {crew["id"]}
    total = _count(cr)
    _rider(route)
    run_change_jobs(EFF)
    run_change_jobs(EFF + timedelta(days=1))
    assert _count(cr) == total


def test_reminder_catches_up_but_skips_stale_requests():
    fresh, stale = _new_route(), _new_route()
    rider = _rider(fresh)
    _rider(stale, pax=rider)
    a, b = _fare(fresh, 9000), _fare(stale, 9000)
    _sql("UPDATE change_requests SET effective_from = effective_from - 1 WHERE id=:i", i=b)
    run_change_jobs(EFF + timedelta(days=7))
    assert rider["id"] in _sent(a, "EFFECTIVE")
    assert not _sent(b, "EFFECTIVE")


def test_general_policy_change_and_silent_cases():
    route = _new_route()
    company = _company()
    rider, stranger = _rider(route), _passenger(client)
    cashier = _user("CASHIER", company=company)
    _assign(cashier, company, route=None, on=EFF)
    old = int(_one("SELECT value FROM fare_policies WHERE key='MIN_TOPUP' AND valid_from<=:t AND (valid_to IS NULL OR valid_to>=:t)", t=TODAY))
    try:
        cr = _approve("POLICY", "policy:MIN_TOPUP", {"value": str(old + 10000)})
        got = _sent(cr)
        assert rider["id"] in got and stranger["id"] not in got
        money = lambda n: f"{n:,}".replace(",", ".") + "đ"
        assert got[rider["id"]] == f"Từ {_dmy(EFF)}: số tiền nạp tối thiểu đổi từ {money(old)} thành {money(old + 10000)}."
        assert cashier["id"] in _sent(cr, audience="STAFF")
        # Giá trị không đổi thì không báo
        same = _approve("POLICY", "policy:MIN_TOPUP", {"value": str(old + 10000)}, EFF + timedelta(days=1))
        assert _count(same) == 0
    finally:
        _sql("DELETE FROM fare_policies WHERE key='MIN_TOPUP' AND valid_from >= :e", e=EFF)
        _sql("UPDATE fare_policies SET valid_to=NULL WHERE key='MIN_TOPUP' AND valid_to=CAST(:e AS date) - 1", e=EFF)

    key = f"TEST_D8_{uuid.uuid4().hex[:8].upper()}"
    assert _count(_approve("POLICY", f"policy:{key}", {"value": "1"})) == 0
    assert not {"REFUND_APPROVAL_LIMIT", "EXIT_RADIUS_M", "POS_GPS_INTERVAL_S"} & set(CUSTOMER_POLICIES)
    assert _count(_fare(route, 7000)) == 0  # giá mới bằng giá cũ

    quiet = _new_route()
    _rider(quiet, pax=rider)
    rejected = _submit("FARE", f"fare_group:{quiet['fg']}", {"base_fare": 9000})
    _call("reject_change_request", _admin(), rejected, "Chưa đủ căn cứ")
    scope = _center()
    cancelled = uuid.UUID(_call(
        "create_change_request", scope, kind="FARE", target_key=f"fare_group:{quiet['fg']}", company_id=None,
        after={"base_fare": 9000}, reason=REASON, decision_no="QD-08", effective_from=EFF, submit=True,
    )["id"])
    _call("cancel_change_request", scope, cancelled)
    run_change_jobs(EFF)
    assert _count(rejected) == _count(cancelled) == 0


def test_route_change_body_lists_real_changes_without_technical_keys():
    route = _new_route(fare=7000, stops=3, bands=((1, 2, 5000), (3, None, 9000)))
    rider = _rider(route)
    _sql("UPDATE routes SET exit_methods_suspended='APP' WHERE id=:i", i=route["id"])
    target = _new_route(fare=12000)
    key = f"route:{route['id']}"
    old = _name(route)
    cr = _approve("ROUTE", key, {
        "name": "Chợ Lớn - Tân Vạn", "fare_group_id": str(target["fg"]), "fare_mode": "FLAT",
        "exit_methods": None, "exit_methods_suspended": "",
    })
    body = _sent(cr)[rider["id"]]
    assert body == (
        f"Tuyến {route['ref']}: tên tuyến đổi từ “{old}” thành “Chợ Lớn - Tân Vạn”; "
        "cách tính giá đổi từ theo số trạm thành đồng giá; "
        f"giá vé đổi từ (1–2 trạm 5.000đ, từ 3 trạm 9.000đ) thành 12.000đ từ {_dmy(EFF)}. "
        "Bật lại xác nhận xuống xe trên ứng dụng, có hiệu lực ngay."
    )
    run_change_jobs(EFF)
    assert "hiệu lực ngay" not in _sent(cr, "EFFECTIVE")[rider["id"]]
    for title, text_body in _sql("SELECT title, body FROM notifications WHERE data->>'change_request_id' IS NOT NULL"):
        assert not re.search(r"[0-9a-f]{8}-[0-9a-f]{4}|[A-Z]{2,}_[A-Z]|[a-z]+_[a-z]+", f"{title} {text_body}"), text_body

    # Chỉ bật lại cách xuống: báo ngay, không có gì để nhắc
    only = _new_route(fare=7000, stops=3, bands=((1, None, 5000),))
    _rider(only, pax=rider)
    _sql("UPDATE routes SET exit_methods_suspended='APP' WHERE id=:i", i=only["id"])
    cr = _approve("ROUTE", f"route:{only['id']}", {"exit_methods": "APP", "exit_methods_suspended": ""})
    assert _sent(cr)[rider["id"]] == (
        f"Tuyến {only['ref']}: bật lại xác nhận xuống xe trên ứng dụng, có hiệu lực ngay."
    )
    run_change_jobs(EFF)
    assert not _sent(cr, "EFFECTIVE")
    # Không đổi gì đáng báo
    assert _count(_approve("ROUTE", f"route:{target['id']}", {"name": _name(target)})) == 0


# ---------- 3. API: khách và nhân viên tách nhau ----------
def _token(kind: str, user: dict) -> dict:
    if kind == "counter":
        from tests.device_auth_helpers import counter_signed_login, generate_device_keypair

        priv, der, pub_b64 = generate_device_keypair()
        comp_id = _one("SELECT company_id FROM users WHERE username=:u", u=user["username"])
        _sql(
            "INSERT INTO devices (id, kind, status, company_id, name, public_key, enrolled_at) "
            "VALUES (:i, 'COUNTER', 'ACTIVE', :c, :n, :pk, now())",
            i=uuid.uuid4(), c=comp_id, n=f"QUAY-D8-{uuid.uuid4().hex[:6]}", pk=der,
        )
        r = counter_signed_login(client, user["username"], PASSWORD, priv, pub_b64)
    else:
        r = client.post(f"/api/v1/{kind}/auth/login", json={"username": user["username"], "password": PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_staff_and_passenger_notification_apis_are_separate():
    route = _new_route()
    company = _company()
    dual = _passenger(client)
    crew = {"id": dual["id"], "username": f"d8{uuid.uuid4().hex[:12]}"}
    _sql("UPDATE users SET username=:n, password_hash=:p, company_id=:c WHERE id=:i",
         n=crew["username"], p=hash_password(PASSWORD), c=company, i=dual["id"])
    _sql("INSERT INTO user_roles (user_id, role) VALUES (:u, 'CREW') ON CONFLICT DO NOTHING", u=dual["id"])
    _assign(crew, company, route=route, on=EFF)
    _rider(route, pax=dual)
    other = _user("CASHIER", company=company)
    cr = _fare(route, 8000)
    mine = {
        a: str(_one("SELECT id FROM notifications WHERE data->>'change_request_id'=:c AND data->>'audience'=:a AND user_id=:u",
                    c=str(cr), a=a, u=dual["id"]))
        for a in ("PASSENGER", "STAFF")
    }
    staff, stranger = _token("staff", crew), _token("staff", other)

    def ids(path: str, headers: dict) -> set[str]:
        r = client.get(path, headers=headers)
        assert r.status_code == 200, r.text
        return {x["id"] for x in r.json()["items"]}

    pax_ids = ids("/api/v1/passenger/notifications", dual["headers"])
    assert mine["PASSENGER"] in pax_ids and mine["STAFF"] not in pax_ids
    assert ids("/api/v1/staff/notifications", staff) == {mine["STAFF"]}
    assert ids("/api/v1/staff/notifications", stranger) == set()
    assert client.post(f"/api/v1/staff/notifications/{mine['STAFF']}/read", headers=stranger).status_code == 404
    assert client.post(f"/api/v1/staff/notifications/{mine['PASSENGER']}/read", headers=staff).status_code == 404
    assert client.post(f"/api/v1/passenger/notifications/{mine['STAFF']}/read", headers=dual["headers"]).status_code == 404
    read = client.post(f"/api/v1/staff/notifications/{mine['STAFF']}/read", headers=staff)
    assert read.status_code == 200 and read.json()["read_at"]

    # Phiên khác không xem được thông báo nhân viên; token App Nhân viên không gọi được API soát vé, bán vé
    counter = _token("counter", other)
    for headers in (dual["headers"], counter):
        assert client.get("/api/v1/staff/notifications", headers=headers).status_code == 403
    for path in ("/api/v1/pos/reference", "/api/v1/pos/shifts/current"):
        r = client.get(path, headers=staff)
        assert (r.status_code, r.json()["code"]) == (403, "FORBIDDEN"), (path, r.text)


def test_bodies_for_bands_pass_price_time_bands_policy_batch_and_new_route():
    stops = _new_route(fare=7000, stops=3, bands=((1, None, 9000),))
    # Tuyến đồng giá cùng nhóm giá
    flat = {"id": uuid.uuid4(), "ref": f"F{uuid.uuid4().hex[:8]}", "fg": stops["fg"]}
    _sql("INSERT INTO routes (id, network, ref, name) VALUES (:i, 'TEST', :r, 'Đồng giá')", i=flat["id"], r=flat["ref"])
    _sql("INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) VALUES (:i, :r, :g, 'FLAT', '2025-01-01')",
         i=uuid.uuid4(), r=flat["id"], g=stops["fg"])
    stop_rider, flat_rider = _rider(stops), _rider(flat)

    cr = _approve("FARE", f"fare_stop_bands:{stops['fg']}", {"bands": [{"from_stops": 1, "to_stops": None, "fare": 10000}]})
    got = _sent(cr)
    assert stop_rider["id"] in got and flat_rider["id"] not in got  # bậc trạm không đụng tuyến đồng giá
    assert got[stop_rider["id"]] == (
        f"Tuyến {stops['ref']}: giá theo số trạm đổi từ (từ 1 trạm 9.000đ) thành (từ 1 trạm 10.000đ) từ {_dmy(EFF)}."
    )
    cr = _approve("FARE", f"fare_group:{stops['fg']}", {"base_fare": 8000})
    got = _sent(cr)
    assert flat_rider["id"] in got and stop_rider["id"] not in got  # giá gốc không đụng tuyến đã có bậc

    group = _one("SELECT name FROM fare_groups WHERE id=:i", i=stops["fg"])
    cr = _approve("FARE", f"pass_price:WEEK:{stops['fg']}", {"price": 100000})
    got = _sent(cr)
    assert got[stop_rider["id"]] == got[flat_rider["id"]] == f"Vé tuần (nhóm giá {group}): giá là 100.000đ từ {_dmy(EFF)}."

    try:
        cr = _approve("FARE", "time_bands", {"time_bands": [{"start_time": "01:00", "end_time": "02:00", "discount_percent": 15}]})
        assert "01:00–02:00 giảm 15%" in _sent(cr)[stop_rider["id"]]
    finally:
        _sql("UPDATE time_bands SET valid_from='2000-01-01', valid_to='2000-01-01' WHERE valid_from >= :e", e=EFF)
        _sql("UPDATE time_bands SET valid_to=NULL WHERE valid_to=CAST(:e AS date) - 1", e=EFF)

    keys = {"CAP_DAY_ENABLED": "false", "CHILD_FARE": "4000", "REFUND_APPROVAL_LIMIT": "1"}
    before = {r[0] for r in _sql("SELECT id FROM fare_policies")}
    try:
        cr = _approve("POLICY", "policies:batch", {"policies": keys})
        body = _sent(cr)[stop_rider["id"]]
        assert "ngừng áp dụng trần giá ngày" in body and "giá vé trẻ em" in body and "4.000đ" in body
        assert body.count(";") == 1  # ngưỡng hoàn tiền nội bộ không được nêu
    finally:
        for row in _sql("SELECT id, key FROM fare_policies WHERE valid_from=:e", e=EFF) or []:
            if row[0] not in before:
                _sql("DELETE FROM fare_policies WHERE id=:i", i=row[0])
                _sql("UPDATE fare_policies SET valid_to=NULL WHERE key=:k AND valid_to=CAST(:e AS date) - 1", k=row[1], e=EFF)

    holder = _pass("MONTH_ALL")
    ref = f"N{uuid.uuid4().hex[:6]}"
    cr = _approve("ROUTE", f"route:new:{ref}", {"ref": ref, "name": "Tuyến mở mới", "fare_group_id": str(flat["fg"])})
    assert _sent(cr)[holder["id"]] == f"Tuyến {ref}: mở tuyến “Tuyến mở mới”, giá vé 8.000đ từ {_dmy(EFF)}."


def test_scheduler_runs_jobs_at_startup_and_each_lifespan_stops_its_own():
    calls: list[int] = []
    scheduler = AdvisoryLockScheduler(lock_id=8801999)
    scheduler.register("kiem", 3600, lambda: calls.append(1))

    async def life() -> None:
        tasks = scheduler.start()
        for _ in range(200):
            if calls:
                break
            await asyncio.sleep(0.02)
        await scheduler.stop(tasks)

    asyncio.run(life())
    assert calls == [1]
