"""Hồi quy đợt 7: nạp hộ, trùng yêu cầu chờ duyệt, kiểm `after`, bản đã lên lịch, đua hoàn tiền, phân trang."""
from __future__ import annotations

import concurrent.futures
import time
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.security import DataScope
from app.main import app
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository
from app.modules.reporting.application.be08_service import Be08Service
from app.modules.route_crowding.application.service import RouteService
from test_dot6_fixes import _balance, _one, _passenger, _route, _sql
from test_dot7_be08 import _create_boarded_ride, _create_user, _create_wallet, _session_scope, db_ready  # noqa: F401

pytestmark = pytest.mark.usefixtures("db_ready")
client = TestClient(app, raise_server_exceptions=False)
TODAY = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date()
SCHEDULED = TODAY + timedelta(days=60)


def _withdraw_requests() -> None:
    """Rút yêu cầu của file này: mỗi mục chỉ một yêu cầu chờ, để sót thì ca sau xanh giả."""
    _sql("UPDATE change_requests SET status='CANCELLED' WHERE reason='Kiểm đợt 7' AND status IN ('DRAFT', 'PENDING')")


@pytest.fixture(autouse=True)
def _clean_requests():
    _withdraw_requests()
    yield
    _withdraw_requests()


def _user(role: str, scope: str | None = None) -> uuid.UUID:
    with get_app_engine().begin() as conn:
        return _create_user(conn, f"08{uuid.uuid4().int % 100_000_000:08d}", f"Đợt 7 {role}", role, scope)


def _center() -> DataScope:
    return _session_scope(_user("MANAGER", "CENTER_OPS"), "MANAGER:CENTER_OPS")


def _admin() -> DataScope:
    return _session_scope(_user("ADMIN"), "ADMIN")


def _call(method: str, *args, **kwargs):
    with Session(get_app_engine()) as db:
        return getattr(Be08Service(db), method)(*args, **kwargs)


def _code(method: str, *args, **kwargs) -> str:
    """Mã lỗi nghiệp vụ, hoặc OK. Lỗi khác (KeyError, lỗi DB...) để nổ cho ca kiểm đỏ."""
    try:
        _call(method, *args, **kwargs)
    except ProblemException as exc:
        return exc.code
    return "OK"


def _draft(scope: DataScope, kind: str, target_key: str, after: dict, *, eff: date | None = None, submit: bool = True) -> dict:
    return dict(
        scope=scope, kind=kind, target_key=target_key, company_id=None, after=after, reason="Kiểm đợt 7",
        decision_no="QD-07", effective_from=eff or TODAY + timedelta(days=30), submit=submit,
    )


def _create(scope: DataScope, kind: str, target_key: str, after: dict, **kw) -> dict:
    data = _draft(scope, kind, target_key, after, **kw)
    return _call("create_change_request", data.pop("scope"), **data)


def _create_code(scope: DataScope, kind: str, target_key: str, after: dict, **kw) -> str:
    try:
        _create(scope, kind, target_key, after, **kw)
    except ProblemException as exc:
        return exc.code
    return "OK"


def _key() -> str:
    return f"TEST_D7_{uuid.uuid4().hex[:10].upper()}"


# ---------- 1. Nạp hộ thẻ người thân ----------
def _order(pax: dict, key: str, amount: int = 50_000, card_id: uuid.UUID | None = None):
    body = {"amount": amount, "gateway": "MOMO", **({"card_id": str(card_id)} if card_id else {})}
    return client.post("/api/v1/passenger/topup/orders", headers={**pax["headers"], "Idempotency-Key": key}, json=body)


def _get_order(pax: dict, order_id: str):
    return client.get(f"/api/v1/passenger/topup/orders/{order_id}", headers=pax["headers"])


def _age(order_id: str) -> None:
    _sql("UPDATE payment_orders SET created_at = now() - interval '1 hour' WHERE id = CAST(:i AS uuid)", i=order_id)


def test_topup_for_managed_card_goes_to_owner_wallet():
    manager, owner, stranger = (_passenger(client, money=0, phone_device=False) for _ in range(3))
    _sql("UPDATE wallets SET debt_balance = 5000 WHERE id = :w", w=owner["wallet"])
    card = uuid.uuid4()
    _sql(
        "INSERT INTO physical_cards (id, uid, owner_user_id, managed_by_user_id, card_type, status) "
        "VALUES (:i, :u, :o, :m, 'STANDARD', 'ACTIVE')",
        i=card, u=uuid.uuid4().hex, o=owner["id"], m=manager["id"],
    )
    owner_own = _order(owner, "cung-khoa")
    mine = _order(manager, "cung-khoa")
    res = _order(manager, "cung-khoa", card_id=card)
    assert res.status_code == 201, res.text
    order = res.json()
    assert len({owner_own.json()["id"], mine.json()["id"], order["id"]}) == 3
    again = _order(manager, "cung-khoa", card_id=card)
    assert (again.status_code, again.json()["id"]) == (200, order["id"])
    assert _order(manager, "cung-khoa", 60_000, card_id=card).json()["code"] == "IDEMPOTENCY_KEY_REUSED"
    assert _one("SELECT wallet_id FROM payment_orders WHERE id = CAST(:i AS uuid)", i=order["id"]) == owner["wallet"]

    # Người lạ: không nạp hộ, không xem được; người quản lý không xem được lệnh chủ ví tự nạp
    assert _order(stranger, "k", card_id=card).status_code == 404
    assert _order(owner, "k", card_id=card).status_code == 404
    assert _get_order(stranger, order["id"]).status_code == 404
    assert _get_order(manager, owner_own.json()["id"]).status_code == 404

    _age(order["id"])
    assert _get_order(manager, order["id"]).json()["status"] == "SUCCEEDED"
    assert (_balance(owner), _balance(manager)) == (45_000, 0)
    assert _one("SELECT debt_balance FROM wallets WHERE id = :w", w=owner["wallet"]) == 0

    # Người quản lý đã thoát màn chờ: danh sách thẻ tự chốt lệnh quá hạn của chủ thẻ
    later = _order(manager, "lan-sau", 20_000, card_id=card).json()
    _age(later["id"])
    cards = client.get("/api/v1/passenger/cards", headers=manager["headers"]).json()
    assert cards["managed"][0]["balance"] == 65_000

    _sql("UPDATE physical_cards SET managed_by_user_id = NULL WHERE id = :i", i=card)
    assert _get_order(manager, order["id"]).status_code == 404
    assert _order(manager, "cung-khoa", card_id=card).status_code == 404


# ---------- 2. Hai yêu cầu chờ duyệt không được cùng sửa một mục ----------
def test_pending_requests_sharing_an_item_are_refused():
    scope = _center()
    a, b, c = _key(), _key(), _key()
    assert _create_code(scope, "POLICY", "policies:batch", {"policies": {a: "1", b: "2"}}) == "OK"
    assert _create_code(scope, "POLICY", f"policy:{a}", {"value": "3"}) == "PENDING_CHANGE_EXISTS"
    assert _create_code(scope, "POLICY", "policies:batch", {"policies": {b: "4", c: "5"}}) == "PENDING_CHANGE_EXISTS"
    draft = _create(scope, "POLICY", f"policy:{b}", {"value": "6"}, submit=False)
    assert _code("submit_change_request", scope, uuid.UUID(draft["id"])) == "PENDING_CHANGE_EXISTS"

    fg = _route()["fare_group_id"]
    assert _create_code(scope, "FARE", f"pass_price:MONTH_ROUTE:{fg}", {"price": 1000}) == "OK"
    assert _create_code(scope, "FARE", f"pass_price:MONTH_ROUTE:{str(fg).upper()}", {"price": 2000}) == "PENDING_CHANGE_EXISTS"


def test_concurrent_submits_of_overlapping_requests_let_only_one_through():
    scope = _center()
    for _ in range(5):
        a = _key()
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [
                pool.submit(_create_code, scope, "POLICY", "policies:batch", {"policies": {a: "1"}}),
                pool.submit(_create_code, scope, "POLICY", f"policy:{a}", {"value": "2"}),
            ]
        assert sorted(j.result() for j in jobs) == ["OK", "PENDING_CHANGE_EXISTS"]
        _withdraw_requests()


# ---------- 3. Nội dung sai bị chặn khi gửi ----------
def _band(lo, hi, fare) -> dict:
    return {"from_stops": lo, "to_stops": hi, "fare": fare}


def _time(start, end, pct) -> dict:
    return {"time_bands": [{"start_time": start, "end_time": end, "discount_percent": pct}]}


BAD_REQUESTS = [
    ("FARE", "fare_group:{fg}", {}),
    ("FARE", "fare_group:{fg}", {"base_fare": "abc"}),
    ("FARE", "fare_group:{fg}", {"base_fare": -1}),
    ("FARE", "fare_group:{fg}", {"base_fare": 10**12}),
    ("FARE", "fare_group:khong-phai-uuid", {"base_fare": 7000}),
    ("FARE", "route:{route}", {"base_fare": 7000}),
    ("FARE", "fare_stop_bands:{fg}", {}),
    ("FARE", "fare_stop_bands:{fg}", {"bands": [1]}),
    ("FARE", "fare_stop_bands:{fg}", {"bands": [_band(0, 3, 5000)]}),
    ("FARE", "fare_stop_bands:{fg}", {"bands": [_band(3, 2, 5000)]}),
    ("FARE", "fare_stop_bands:{fg}", {"bands": [_band(1, 3, None)]}),
    ("FARE", "fare_stop_bands:{fg}", {"bands": [_band(1, None, 5000), _band(4, None, 7000)]}),
    ("FARE", "pass_price:DAY", {}),
    ("FARE", "pass_price:YEAR", {"price": 1}),
    ("FARE", "pass_price:DAY:xyz", {"price": 1}),
    ("FARE", "time_bands", {}),
    ("FARE", "time_bands", _time("9 giờ", "16:00", 20)),
    ("FARE", "time_bands", _time("25:00", "26:00", 20)),
    ("FARE", "time_bands", _time("16:00", "09:00", 20)),
    ("FARE", "time_bands", _time("09:00", "16:00", 101)),
    ("POLICY", "policy:CHILD_FARE", {}),
    ("POLICY", "policy:CHILD_FARE", {"value": "ba nghìn"}),
    ("POLICY", "policy:CAP_DAY_ENABLED", {"value": "có lẽ"}),
    ("POLICY", "policies:batch", {}),
    ("POLICY", "policies:batch", {"policies": {"CHILD_FARE": None}}),
    ("ROUTE", "route:abc", {}),
    ("ROUTE", "route:{route}", {"fare_group_id": "abc"}),
    ("ROUTE", "route:{route}", {"fare_group_id": str(uuid.uuid4())}),
    ("ROUTE", "route:{route}", {"fare_mode": "FREE"}),
    ("ROUTE", "route:{route}", {"exit_methods": "BUTTON"}),
    ("ROUTE", "route:{route}", {"exit_methods": "APP,NONE"}),
    ("ROUTE", "route:{route}", {"exit_methods_suspended": "NONE"}),
    ("POLICY", "policy:EXIT_METHODS", {"value": "APP,NONE"}),
    ("ROUTE", "route:new:1", {"name": "Thiếu ref", "fare_group_id": "{fg}"}),
    ("ROUTE", "route:new:1", {"ref": "Z1", "name": "Thiếu nhóm giá"}),
]


@pytest.fixture(scope="module")
def target_route() -> dict:
    return _route()


@pytest.mark.parametrize("kind,target_key,after", BAD_REQUESTS)
def test_malformed_change_request_is_refused_with_422(target_route, kind, target_key, after):
    fill = {"fg": target_route["fare_group_id"], "route": target_route["id"]}
    after = {k: v.format(**fill) if isinstance(v, str) and "{" in v else v for k, v in after.items()}
    with pytest.raises(ProblemException) as exc:
        _create(_center(), kind, target_key.format(**fill), after, submit=False)
    assert (exc.value.status, exc.value.code) == (422, "VALIDATION_ERROR")


def test_editing_a_draft_and_approving_bad_stored_data_are_also_checked(target_route):
    scope, admin = _center(), _admin()
    fg = target_route["fare_group_id"]
    cr = _create(scope, "FARE", f"fare_group:{fg}", {"base_fare": 8000}, submit=False)
    cid = uuid.UUID(cr["id"])
    assert _code(
        "update_change_request", scope, cid, after={"base_fare": "x"}, reason=None, decision_no=None, effective_from=None
    ) == "VALIDATION_ERROR"
    # Dòng đã lưu từ trước khi có kiểm: duyệt cũng không được thành lỗi 500
    _sql("UPDATE change_requests SET status='PENDING', after='{}'::jsonb WHERE id=:i", i=cid)
    assert _code("approve_change_request", admin, cid) == "VALIDATION_ERROR"


@pytest.mark.parametrize("method", ["list_change_requests", "list_audit_logs", "list_admin_complaints"])
def test_bad_cursor_is_422(method):
    for cursor in ("abc", "2026-12-23T00:00:00+07:00", "////"):
        args = (_admin(),) if method == "list_change_requests" else ()
        assert _code(method, *args, cursor=cursor) == "VALIDATION_ERROR"


# ---------- 4. Đã có bản được lên lịch ----------
def _versioned(item: str) -> tuple[str, str, dict, str, str, dict]:
    """Một mục đã có bản đang chạy tới SCHEDULED-1 và bản lên lịch từ SCHEDULED (thêm bằng `plan`)."""
    route = _route(bands=[(1, None, 5000)]) if item == "stop_bands" else _route()
    fg, rid, key = route["fare_group_id"], route["id"], _key()
    old = SCHEDULED - timedelta(days=1)
    if item == "fare_group":
        return ("FARE", f"fare_group:{fg}", {"base_fare": 9000}, "fare_group_prices", "fare_group_id=:x",
                {"x": fg, "cols": "fare_group_id, base_fare", "vals": ":x, 8000"})
    if item == "stop_bands":
        return ("FARE", f"fare_stop_bands:{fg}", {"bands": [_band(1, None, 9000)]}, "fare_stop_bands", "fare_group_id=:x",
                {"x": fg, "cols": "fare_group_id, from_stops, fare", "vals": ":x, 1, 8000"})
    if item == "pass_price":
        _sql("INSERT INTO pass_prices (id, kind, fare_group_id, price, valid_from) VALUES (:i, 'MONTH_ROUTE', :x, 1000, '2025-01-01')",
             i=uuid.uuid4(), x=fg)
        return ("FARE", f"pass_price:MONTH_ROUTE:{fg}", {"price": 9000}, "pass_prices", "fare_group_id=:x",
                {"x": fg, "cols": "kind, fare_group_id, price", "vals": "'MONTH_ROUTE', :x, 8000"})
    if item == "policy":
        _sql("INSERT INTO fare_policies (id, key, value, valid_from) VALUES (:i, :x, '1', '2025-01-01')", i=uuid.uuid4(), x=key)
        return ("POLICY", f"policy:{key}", {"value": "9"}, "fare_policies", "key=:x",
                {"x": key, "cols": "key, value", "vals": ":x, '8'"})
    assert item == "route"
    return ("ROUTE", f"route:{rid}", {"fare_group_id": str(fg), "fare_mode": "FLAT"}, "route_versions", "route_id=:x",
            {"x": rid, "cols": "route_id, fare_group_id, fare_mode", "vals": f":x, '{fg}', 'FLAT'"})


def _plan(table: str, where: str, row: dict) -> None:
    _sql(f"UPDATE {table} SET valid_to=:v WHERE {where}", v=SCHEDULED - timedelta(days=1), x=row["x"])
    _sql(
        f"INSERT INTO {table} (id, {row['cols']}, valid_from) VALUES (:i, {row['vals']}, :f)",
        i=uuid.uuid4(), x=row["x"], f=SCHEDULED,
    )


@pytest.mark.parametrize("item", ["fare_group", "stop_bands", "pass_price", "policy", "route"])
def test_change_colliding_with_a_scheduled_version_is_409(item):
    scope, admin = _center(), _admin()
    kind, target_key, after, table, where, row = _versioned(item)
    waiting = _create(scope, kind, target_key, after)  # gửi trước khi có bản lên lịch
    _plan(table, where, row)
    assert _code("approve_change_request", admin, uuid.UUID(waiting["id"])) == "SCHEDULED_CHANGE_EXISTS"
    _call("cancel_change_request", scope, uuid.UUID(waiting["id"]))

    for eff in (TODAY + timedelta(days=30), SCHEDULED):
        with pytest.raises(ProblemException) as exc:
            _create(scope, kind, target_key, after, eff=eff)
        assert (exc.value.status, exc.value.code) == (409, "SCHEDULED_CHANGE_EXISTS")
        assert f"{SCHEDULED:%d/%m/%Y}" in exc.value.detail

    # Sau bản đã lên lịch thì được, khoảng ngày nối liền không chồng không hở
    later = SCHEDULED + timedelta(days=30)
    cr = _create(scope, kind, target_key, after, eff=later)
    assert _call("approve_change_request", admin, uuid.UUID(cr["id"]))["status"] == "APPROVED"
    spans = [tuple(r) for r in _sql(f"SELECT valid_from, valid_to FROM {table} WHERE {where} ORDER BY valid_from", x=row["x"])]
    assert [f for f, _ in spans[1:]] == [t + timedelta(days=1) for _, t in spans[:-1]]
    assert spans[-1] == (later, None)


@contextmanager
def _scheduled_time_band(valid_from: date, valid_to: date | None):
    band = uuid.uuid4()
    _sql(
        "INSERT INTO time_bands (id, start_time, end_time, discount_percent, valid_from, valid_to) "
        "VALUES (:i, '01:00', '02:00', 1, :f, :t)",
        i=band, f=valid_from, t=valid_to,
    )
    try:
        yield
    finally:
        # Tài khoản app không được xóa khung giờ: đóng về quá khứ
        _sql("UPDATE time_bands SET valid_from='2000-01-01', valid_to='2000-01-01' WHERE id=:i", i=band)


@pytest.mark.parametrize(
    "valid_from,valid_to",
    [(SCHEDULED, None), (date(2025, 1, 1), SCHEDULED - timedelta(days=1))],  # thêm khung mới; lên lịch bỏ hết khung
)
def test_time_bands_change_colliding_with_a_scheduled_one_is_409(valid_from, valid_to):
    with _scheduled_time_band(valid_from, valid_to):
        with pytest.raises(ProblemException) as exc:
            _create(_center(), "FARE", "time_bands", _time("09:00", "16:00", 20))
        assert (exc.value.status, exc.value.code) == (409, "SCHEDULED_CHANGE_EXISTS")
        assert f"{SCHEDULED:%d/%m/%Y}" in exc.value.detail


# ---------- 5. Tính lại cước chen vào lúc Admin duyệt hoàn tiền ----------
def test_admin_refund_approval_waits_for_wallet_before_reading_refundable():
    admin = _admin()
    pax = _user("PASSENGER")
    with get_app_engine().begin() as conn:
        wallet = _create_wallet(conn, pax)
        scan = _create_boarded_ride(conn, pax, wallet, fare=15000)
    scope = DataScope(user_id=pax, session_id=uuid.uuid4(), client="passenger", roles=frozenset({"PASSENGER"}),
                      company_id=None, global_access=False)
    complaint = uuid.UUID(_call("create_passenger_complaint", scope, scan_ids=[scan], reason="WRONG_FARE", description=None)["id"])
    _sql("UPDATE complaints SET status='WAITING_ADMIN', refund_amount=10000 WHERE id=:i", i=complaint)
    cr = uuid.uuid4()
    _sql(
        "INSERT INTO change_requests (id, kind, complaint_id, target_key, after, reason, created_by, status) "
        "VALUES (:i, 'REFUND', :c, :t, CAST('{\"refund_amount\": 10000}' AS jsonb), 'x', :u, 'PENDING')",
        i=cr, c=complaint, t=f"complaint:{complaint}", u=_center().user_id,
    )
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        with get_app_engine().begin() as conn:  # giả lập tính lại cước đang giữ khóa ví
            conn.execute(text("SELECT 1 FROM wallets WHERE id=:w FOR UPDATE"), {"w": wallet})
            conn.execute(
                text(
                    "INSERT INTO wallet_transactions (id, wallet_id, type, amount, scan_log_id, idempotency_key) "
                    "VALUES (:i, :w, 'FARE_ADJUST_REFUND', 10000, :s, :k)"
                ),
                {"i": uuid.uuid4(), "w": wallet, "s": scan, "k": f"d7-adjust:{scan}"},
            )
            job = pool.submit(_code, "approve_change_request", admin, cr)
            time.sleep(1.5)
            assert not job.done()
        assert job.result(timeout=30) == "REFUND_EXCEEDS_REMAINING"
    assert _one("SELECT COUNT(*) FROM wallet_transactions WHERE complaint_id=:c", c=complaint) == 0


# ---------- 6. Dòng trùng giờ không mất ở ranh giới trang ----------
def _all_pages(method: str, *args, **filters) -> list[str]:
    ids, cursor = [], None
    for _ in range(500):
        page = _call(method, *args, limit=2, cursor=cursor, **filters)
        ids += [x["id"] for x in page["items"]]
        cursor = page["next_cursor"]
        if not cursor:
            return ids
    raise AssertionError("Phân trang không dừng")


@pytest.mark.parametrize("source", ["audit_logs", "change_requests", "complaints"])
def test_rows_with_the_same_timestamp_survive_paging(source):
    user = _user("ADMIN")
    ids = [uuid.uuid4() for _ in range(5)]
    mark = f"D7_PAGE_{uuid.uuid4().hex[:8].upper()}"
    for i in ids:
        if source == "audit_logs":
            _sql("INSERT INTO audit_logs (id, actor_id, action, entity, at) VALUES (:i, :u, 'X', :m, '2001-01-01')",
                 i=i, u=user, m=mark)
        elif source == "change_requests":
            _sql("INSERT INTO change_requests (id, kind, target_key, reason, created_by, status, created_at) "
                 "VALUES (:i, 'COMPANY', :m, 'x', :u, 'DRAFT', '2001-01-01')", i=i, u=user, m=mark)
        else:
            _sql("INSERT INTO complaints (id, user_id, channel, reason, status, reply, created_at) "
                 "VALUES (:i, :u, 'APP', 'OTHER', 'REJECTED', 'x', '2001-01-01')", i=i, u=user)
    method, filters = {
        "audit_logs": ("list_audit_logs", {"entity": mark}),
        "change_requests": ("list_change_requests", {"status": "DRAFT"}),
        "complaints": ("list_admin_complaints", {"status": "REJECTED"}),
    }[source]
    seen = _all_pages(method, *((_admin(),) if source == "change_requests" else ()), **filters)
    assert len(seen) == len(set(seen))
    assert {str(i) for i in ids} <= set(seen)


# ---------- Cách xác nhận xuống: NONE và cờ tắt khẩn cấp ----------
def test_none_turns_exit_confirmation_off_for_route_and_default_policy():
    scope, admin = _center(), _admin()
    route = _route(bands=[(1, None, 5000)])
    assert _create_code(scope, "POLICY", "policy:EXIT_METHODS", {"value": "NONE"}, submit=False) == "OK"
    cr = _create(scope, "ROUTE", f"route:{route['id']}", {"exit_methods": "NONE"}, eff=TODAY + timedelta(days=30))
    assert _call("approve_change_request", admin, uuid.UUID(cr["id"]))["status"] == "APPROVED"
    # Người đọc: tới ngày hiệu lực thì NONE là tắt hết, không rơi về mặc định APP,READER
    with Session(get_app_engine()) as db:
        repo = FareWalletRepository(db)
        later = TODAY + timedelta(days=31)
        assert repo.get_route_fare_at(route["id"], later)["exit_methods"] == "NONE"
        assert PosOpsRepository(db).get_reference_route(route["id"], later)["exit_methods"] == []
        public = RouteService(db)._exit_methods(
            {"fare_mode": "STOP_COUNT", "exit_methods": "NONE", "exit_methods_suspended": None}
        )
        assert public == []
        _, methods = FareWalletService(db).calculate_trip_fare(
            route_id=route["id"], user_id=None, method="QR", occurred_at=datetime.now(timezone.utc) + timedelta(days=31)
        )
        assert methods == []


@pytest.mark.parametrize("extra,kept", [({}, "APP"), ({"exit_methods_suspended": ""}, None)])
def test_route_change_only_touches_emergency_switch_when_asked(extra, kept):
    scope, admin = _center(), _admin()
    route, other = _route(bands=[(1, None, 5000)]), _route(bands=[(1, None, 8000)])
    _call("suspend_exit_methods", scope, route["id"], ["APP"], "Gian lận GPS")
    after = {"fare_group_id": str(other["fare_group_id"]), "fare_mode": "STOP_COUNT", "exit_methods": "APP,READER", **extra}
    cr = _create(scope, "ROUTE", f"route:{route['id']}", after)
    _call("approve_change_request", admin, uuid.UUID(cr["id"]))
    assert _one("SELECT exit_methods_suspended FROM routes WHERE id=:i", i=route["id"]) == kept


def test_pos_reference_route_uses_default_exit_methods_when_route_empty():
    scope, admin = _center(), _admin()
    route = _route(bands=[(1, None, 5000)])
    cr = _create(scope, "ROUTE", f"route:{route['id']}", {"exit_methods": ""}, eff=TODAY + timedelta(days=30))
    assert _call("approve_change_request", admin, uuid.UUID(cr["id"]))["status"] == "APPROVED"
    with Session(get_app_engine()) as db:
        ref_route = PosOpsRepository(db).get_reference_route(route["id"], TODAY + timedelta(days=31))
        assert ref_route is not None
        assert ref_route["exit_methods"] == ["APP", "READER"]


def test_change_request_meta_includes_subsidized_and_pending():
    scope = _center()
    route = _route(bands=[(1, None, 5000)])
    cr = _create(scope, "ROUTE", f"route:{route['id']}", {"fare_mode": "STOP_COUNT"})
    meta = _call("get_meta")
    matched = [r for r in meta["routes"] if r["id"] == str(route["id"])]
    assert matched and matched[0]["subsidized"] is True
    assert any(p["id"] == cr["id"] and p["status"] == "PENDING" for p in meta["pending"])
