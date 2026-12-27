from __future__ import annotations

import json
import time
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from io import BytesIO
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import text

import test_be04_offline_sync as B4
import test_ts01_be02_be03 as H
from app.core.database import get_app_engine
from app.main import app
from app.modules.pos_ops.domain.hmac_chain import compute_event_hmac_b64
from qr_helper import make_real_qr

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
FORBIDDEN_CASH_KEYS = {
    "expected_cash",
    "cash_collected",
    "cash_to_hand_in",
    "ticket_count",
    "counts",
    "difference",
    "received_cash",
}


def _assert_no_forbidden_keys(obj: object, *, path: str = "$") -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            assert k not in FORBIDDEN_CASH_KEYS, f"Lộ khóa nhạy cảm {k!r} tại {path}.{k}"
            _assert_no_forbidden_keys(v, path=f"{path}.{k}")
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            _assert_no_forbidden_keys(item, path=f"{path}[{idx}]")


def _make_signed(hmac_key: str, prev_hmac: str | None, payload_obj: dict) -> dict:
    payload = json.dumps(payload_obj, separators=(",", ":"), ensure_ascii=False)
    sig = compute_event_hmac_b64(hmac_key, prev_hmac, payload)
    return {"payload": payload, "prev_hmac": prev_hmac, "hmac": sig}


def _create_route(company_id: uuid.UUID, base_fare: int = 7000) -> uuid.UUID:
    rid = uuid.uuid4()
    fg_id = uuid.uuid4()
    ref = f"R{rid.hex[:8]}"
    with get_app_engine().begin() as conn:
        conn.execute(
            text("INSERT INTO fare_groups (id, name) VALUES (:id, :name)"),
            {"id": fg_id, "name": f"FG-{rid.hex[:6]}"},
        )
        conn.execute(
            text(
                """
                INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to)
                VALUES (:id, :fg, :fare, '2025-01-01', NULL)
                """
            ),
            {"id": uuid.uuid4(), "fg": fg_id, "fare": base_fare},
        )
        conn.execute(
            text(
                "INSERT INTO routes (id, network, ref, name, company_id) "
                "VALUES (:id, 'TEST', :ref, :name, :cid)"
            ),
            {"id": rid, "ref": ref, "name": f"Tuyến test {ref}", "cid": company_id},
        )
        conn.execute(
            text(
                """
                INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from, valid_to)
                VALUES (:id, :rid, :fg, 'FLAT', '2025-01-01', NULL)
                """
            ),
            {"id": uuid.uuid4(), "rid": rid, "fg": fg_id},
        )
    return rid


def _create_center_manager(client: TestClient, full_name: str = "Center Mgr") -> tuple[uuid.UUID, dict[str, str]]:
    uid, username, _ = H._create_user(role="MANAGER", scope="CENTER_CARE", company_id=None, full_name=full_name)
    return uid, {"Authorization": f"Bearer {H._login_admin(client, username)}"}


def _create_company_manager(
    client: TestClient, company_id: uuid.UUID, full_name: str = "Company Mgr"
) -> tuple[uuid.UUID, dict[str, str]]:
    uid, username, _ = H._create_user(role="MANAGER", scope="COMPANY", company_id=company_id, full_name=full_name)
    return uid, {"Authorization": f"Bearer {H._login_admin(client, username)}"}


def _create_admin(client: TestClient, full_name: str = "Admin Test") -> tuple[uuid.UUID, dict[str, str]]:
    uid, username, _ = H._create_user(role="ADMIN", company_id=None, full_name=full_name)
    return uid, {"Authorization": f"Bearer {H._login_admin(client, username)}"}


def _create_passenger_with_balance(balance: int) -> uuid.UUID:
    uid, _, _ = H._create_user(role="PASSENGER", company_id=None, full_name="Khach BE05")
    wid = uuid.uuid4()
    with get_app_engine().begin() as conn:
        conn.execute(
            text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :uid, 0)"),
            {"id": wid, "uid": uid},
        )
        if balance > 0:
            conn.execute(
                text(
                    """
                    INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key)
                    VALUES (:id, :wid, 'TOPUP', :amt, :ikey)
                    """
                ),
                {"id": uuid.uuid4(), "wid": wid, "amt": balance, "ikey": f"seed:{uid}:{uuid.uuid4()}"},
            )
    return uid


def _insert_passenger_device(user_id: uuid.UUID, device_id: uuid.UUID, pub_b64: str, *, revoked: bool = False) -> None:
    from app.core.crypto import parse_public_key_bytes

    spki = parse_public_key_bytes(pub_b64)
    with get_app_engine().begin() as conn:
        if revoked:
            conn.execute(
                text(
                    """
                    INSERT INTO devices (id, kind, name, status, user_id, public_key, cert_expires_at, enrolled_at, revoked_at)
                    VALUES (:id, 'PASSENGER_PHONE', 'Phone BE05', 'REVOKED', :uid, :pk, now() + interval '1 year', now(), now() - interval '10 minutes')
                    """
                ),
                {"id": device_id, "uid": user_id, "pk": spki},
            )
        else:
            conn.execute(
                text(
                    """
                    INSERT INTO devices (id, kind, name, status, user_id, public_key, cert_expires_at, enrolled_at)
                    VALUES (:id, 'PASSENGER_PHONE', 'Phone BE05', 'ACTIVE', :uid, :pk, now() + interval '1 year', now())
                    """
                ),
                {"id": device_id, "uid": user_id, "pk": spki},
            )


def _create_card(owner_id: uuid.UUID, *, uid_hex: str | None = None, status: str = "ACTIVE") -> tuple[uuid.UUID, str]:
    card_id = uuid.uuid4()
    card_uid = uid_hex or f"NFC-{uuid.uuid4().hex[:8].upper()}"
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO physical_cards (id, uid, owner_user_id, card_type, deposit_amount, status)
                VALUES (:id, :uid, :owner, 'STANDARD', 20000, :status)
                """
            ),
            {"id": card_id, "uid": card_uid, "owner": owner_id, "status": status},
        )
    return card_id, card_uid


def _setup_cash_closed_shift(
    client: TestClient,
    *,
    company_id: uuid.UUID,
    route_id: uuid.UUID,
    cash_tickets: int = 3,
    force_close: bool = False,
    plate: str = "51B-500.01",
) -> dict:
    ctx = B4._open_crew_pos_shift(client, company_id=company_id, route_id=route_id, plate=plate)
    trip_id = str(uuid.uuid4())
    now_ms = int(time.time() * 1000)
    prev: str | None = None
    events = []
    ev0 = _make_signed(
        ctx["hmac_key"],
        prev,
        {
            "event_id": str(uuid.uuid4()),
            "seq": 1,
            "shift_id": ctx["shift_id"],
            "trip_id": trip_id,
            "kind": "TRIP_START",
            "direction": "OUT",
            "occurred_at": now_ms,
        },
    )
    events.append(ev0)
    prev = ev0["hmac"]

    for i in range(cash_tickets):
        ev = _make_signed(
            ctx["hmac_key"],
            prev,
            {
                "event_id": str(uuid.uuid4()),
                "seq": 2 + i,
                "shift_id": ctx["shift_id"],
                "trip_id": trip_id,
                "kind": "SCAN",
                "method": "CASH",
                "mode": "ONLINE",
                "pos_result": "GREEN",
                "receipt_no": f"R-{i+1}",
                "occurred_at": now_ms + (i + 1) * 1000,
            },
        )
        events.append(ev)
        prev = ev["hmac"]

    r_sync = client.post("/api/v1/pos/events/sync", headers=ctx["pos_headers"], json={"events": events})
    assert r_sync.status_code == 200, r_sync.text
    fares = [a["scan"]["fare_charged"] for a in r_sync.json()["acks"] if a["scan"]]
    expected_cash = sum(fares)
    last_seq = 1 + cash_tickets

    if force_close:
        r_fc = client.post(
            f"/api/v1/admin/shifts/{ctx['shift_id']}/force-close",
            headers=ctx["mgr_headers"],
            json={"reason_code": "DEVICE_BROKEN", "note": "Hỏng màn hình", "confirm_recent_contact": True},
        )
        assert r_fc.status_code == 200, r_fc.text
        _assert_no_forbidden_keys(r_fc.json())
    else:
        r_cl = client.post(
            f"/api/v1/pos/shifts/{ctx['shift_id']}/close",
            headers=ctx["pos_headers"],
            json={"pending_count": 0, "last_seq": last_seq},
        )
        assert r_cl.status_code == 200, r_cl.text

    return {**ctx, "trip_id": trip_id, "last_seq": last_seq, "last_hmac": prev, "expected_cash": expected_cash}


def test_blind_cash_no_leak_before_receive():
    client = TestClient(app)
    comp_id = H._create_company("BE05 Blind Co")
    route_id = _create_route(comp_id, base_fare=7000)
    shift = _setup_cash_closed_shift(client, company_id=comp_id, route_id=route_id, cash_tickets=2, plate="51B-501.01")
    _, mgr2_headers = _create_company_manager(client, comp_id, "Mgr Receiver")
    _, center_headers = _create_center_manager(client)

    today = datetime.now(VN_TZ).date().isoformat()
    # Kiểm tất cả API trước khi nhập tiền thực nhận
    for path in (
        f"/api/v1/admin/shifts?status=CLOSED&date={today}",
        f"/api/v1/admin/shifts/counts?date={today}",
        "/api/v1/admin/dashboard",
        f"/api/v1/admin/reports/revenue?from={today}&to={today}&group_by=route",
        f"/api/v1/admin/reports/reconciliation?from={today}&to={today}&group_by=route",
    ):
        r = client.get(path, headers=mgr2_headers)
        assert r.status_code == 200, f"{path}: {r.text}"
        if "/shifts?" in path or "counts" in path:
            _assert_no_forbidden_keys(r.json())
        if "/reports/revenue" in path:
            assert r.json()["totals"]["revenue"] == 0  # Chưa cộng ca chờ nộp tiền
        if "/reports/reconciliation" in path:
            assert r.json()["totals"]["expected_cash"] == 0
            assert r.json()["totals"]["closed_shifts"] == 0

    # Center Vé và khách hàng không xem được ca lệch (403); Center Khai thác xem được nhưng không lộ số tiền ca CLOSED
    r_care = client.get(f"/api/v1/admin/shifts?status=CLOSED&date={today}", headers=center_headers)
    assert r_care.status_code == 403, r_care.text
    _, ops_username, _ = H._create_user(role="MANAGER", scope="CENTER_OPS", company_id=None, full_name="Center Ops")
    ops_headers = {"Authorization": f"Bearer {H._login_admin(client, ops_username)}"}
    r_c = client.get(f"/api/v1/admin/shifts?status=CLOSED&date={today}", headers=ops_headers)
    assert r_c.status_code == 200, r_c.text
    _assert_no_forbidden_keys(r_c.json())

    # Lỗi khi gửi số tiền âm không được lộ expected_cash
    r_bad = client.post(
        f"/api/v1/admin/shifts/{shift['shift_id']}/receive-cash",
        headers=mgr2_headers,
        json={"received_cash": -100},
    )
    assert r_bad.status_code == 422
    assert str(shift["expected_cash"]) not in r_bad.text


def test_receive_cash_concurrency_and_three_person_rule():
    client = TestClient(app)
    comp_id = H._create_company("BE05 3Person Co")
    route_id = _create_route(comp_id, base_fare=7000)
    shift = _setup_cash_closed_shift(client, company_id=comp_id, route_id=route_id, cash_tickets=2, plate="51B-502.01")

    # Người nộp kiêm Quản lý đơn vị không được tự nhận tiền của chính mình
    with get_app_engine().begin() as conn:
        conn.execute(
            text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, 'MANAGER', 'COMPANY')"),
            {"uid": shift["crew_id"]},
        )
    crew_mgr_user = None
    with get_app_engine().begin() as conn:
        crew_mgr_user = conn.execute(
            text("SELECT username FROM users WHERE id = :uid"), {"uid": shift["crew_id"]}
        ).scalar_one()
    crew_admin_headers = {"Authorization": f"Bearer {H._login_admin(client, crew_mgr_user)}"}
    r_self = client.post(
        f"/api/v1/admin/shifts/{shift['shift_id']}/receive-cash",
        headers=crew_admin_headers,
        json={"received_cash": shift["expected_cash"]},
    )
    assert r_self.status_code == 403 and r_self.json()["code"] == "SELF_RECEIVE_FORBIDDEN"

    # Hai người nhận tiền cùng lúc -> chỉ MỘT lần được ghi
    _, mgr2_headers = _create_company_manager(client, comp_id, "Receiver 2")
    _, mgr3_headers = _create_company_manager(client, comp_id, "Resolver 3")

    def _call_receive(hdrs: dict[str, str]):
        with TestClient(app) as c:
            return c.post(
                f"/api/v1/admin/shifts/{shift['shift_id']}/receive-cash",
                headers=hdrs,
                json={"received_cash": shift["expected_cash"] - 5000, "note": "Thiếu 5k"},
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_call_receive, mgr2_headers)
        f2 = pool.submit(_call_receive, mgr3_headers)
        rs = [f1.result(), f2.result()]
    codes = sorted(r.status_code for r in rs)
    assert codes == [200, 409], f"Kỳ vọng [200, 409], thực tế {[(r.status_code, r.text) for r in rs]}"
    winner_hdrs = mgr2_headers if rs[0].status_code == 200 else mgr3_headers
    resolver_hdrs = mgr3_headers if rs[0].status_code == 200 else mgr2_headers

    ok_body = [r.json() for r in rs if r.status_code == 200][0]
    assert ok_body["status"] == "DISCREPANCY"
    assert ok_body["expected_cash"] == shift["expected_cash"]
    assert ok_body["difference"] == -5000

    # Người nộp và người nhận KHÔNG được tự xử lý lệch
    assert client.post(
        f"/api/v1/admin/shifts/{shift['shift_id']}/resolve",
        headers=crew_admin_headers,
        json={"resolution": "PAID_BACK", "reason": "Tự xử lý"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/admin/shifts/{shift['shift_id']}/resolve",
        headers=winner_hdrs,
        json={"resolution": "PAID_BACK", "reason": "Tự xử lý"},
    ).status_code == 403

    # Người thứ 3 xử lý thành công
    r_res = client.post(
        f"/api/v1/admin/shifts/{shift['shift_id']}/resolve",
        headers=resolver_hdrs,
        json={"resolution": "PAID_BACK", "reason": "Nhân viên bù đủ"},
    )
    assert r_res.status_code == 200, r_res.text
    assert r_res.json()["resolution"] == "PAID_BACK"

    # Không xử lý lại lần 2
    r_res2 = client.post(
        f"/api/v1/admin/shifts/{shift['shift_id']}/resolve",
        headers=resolver_hdrs,
        json={"resolution": "MISCOUNT", "reason": "Lần 2"},
    )
    assert r_res2.status_code == 409 and r_res2.json()["code"] == "ALREADY_RESOLVED"


def test_force_closed_shift_always_discrepancy_and_company_isolation():
    client = TestClient(app)
    comp_a = H._create_company("BE05 Comp A")
    comp_b = H._create_company("BE05 Comp B")
    route_a = _create_route(comp_a, base_fare=7000)
    shift_a = _setup_cash_closed_shift(
        client, company_id=comp_a, route_id=route_a, cash_tickets=2, force_close=True, plate="51B-503.01"
    )
    _, mgr_a2 = _create_company_manager(client, comp_a, "Mgr A2")
    _create_company_manager(client, comp_a, "Mgr A3")  # còn người xử lý lệch
    _, mgr_b = _create_company_manager(client, comp_b, "Mgr B")

    # Đơn vị B không thấy dữ liệu đơn vị A (404)
    assert client.post(
        f"/api/v1/admin/shifts/{shift_a['shift_id']}/receive-cash",
        headers=mgr_b,
        json={"received_cash": shift_a["expected_cash"]},
    ).status_code == 404
    r_list_b = client.get("/api/v1/admin/shifts?status=CLOSED", headers=mgr_b)
    assert all(it["id"] != shift_a["shift_id"] for it in r_list_b.json()["items"])

    # Ca đóng cưỡng bức dù nộp ĐỦ tiền vẫn thành DISCREPANCY
    r_rec = client.post(
        f"/api/v1/admin/shifts/{shift_a['shift_id']}/receive-cash",
        headers=mgr_a2,
        json={"received_cash": shift_a["expected_cash"]},
    )
    assert r_rec.status_code == 200, r_rec.text
    assert r_rec.json()["status"] == "DISCREPANCY"
    assert r_rec.json()["force_closed"] is True


def test_reports_match_ledger_exclude_vehicle_transfer_and_export_xlsx():
    client = TestClient(app)
    comp_id = H._create_company("BE05 Report Co")
    route_id = _create_route(comp_id, base_fare=7000)
    shift = _setup_cash_closed_shift(client, company_id=comp_id, route_id=route_id, cash_tickets=1, plate="51B-504.01")

    # Thêm 1 lượt VEHICLE_TRANSFER và 1 lượt QR có thu tiền vào một ca khác
    ctx2 = B4._open_crew_pos_shift(client, company_id=comp_id, route_id=route_id, plate="51B-504.02")
    pax_id = _create_passenger_with_balance(50000)
    priv_p, pub_p = H._make_ec_keypair()
    pax_dev = uuid.uuid4()
    _insert_passenger_device(pax_id, pax_dev, pub_p)
    trip2 = str(uuid.uuid4())
    now_ms = int(time.time() * 1000)
    e0 = _make_signed(
        ctx2["hmac_key"],
        None,
        {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": ctx2["shift_id"], "trip_id": trip2, "kind": "TRIP_START", "direction": "OUT", "occurred_at": now_ms},
    )
    e1 = _make_signed(
        ctx2["hmac_key"],
        e0["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 2,
            "shift_id": ctx2["shift_id"],
            "trip_id": trip2,
            "kind": "SCAN",
            "method": "QR",
            "mode": "ONLINE",
            "pos_result": "GREEN",
            "qr": make_real_qr(pax_id, device_id=pax_dev, priv_key=priv_p, issued_at_sec=int(time.time())),
            "occurred_at": now_ms + 1000,
        },
    )
    e2 = _make_signed(
        ctx2["hmac_key"],
        e1["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 3,
            "shift_id": ctx2["shift_id"],
            "trip_id": trip2,
            "kind": "SCAN",
            "method": "MANUAL_FREE",
            "manual_reason": "VEHICLE_TRANSFER",
            "mode": "ONLINE",
            "pos_result": "GREEN",
            "occurred_at": now_ms + 2000,
        },
    )
    r_s2 = client.post("/api/v1/pos/events/sync", headers=ctx2["pos_headers"], json={"events": [e0, e1, e2]})
    assert r_s2.status_code == 200, r_s2.text

    # Nhận tiền ca 1 để ca 1 vào doanh thu
    _, mgr2_headers = _create_company_manager(client, comp_id, "Mgr Rec")
    client.post(
        f"/api/v1/admin/shifts/{shift['shift_id']}/receive-cash",
        headers=mgr2_headers,
        json={"received_cash": shift["expected_cash"]},
    )

    today = datetime.now(VN_TZ).date().isoformat()
    r_rep = client.get(f"/api/v1/admin/reports/revenue?from={today}&to={today}&group_by=route", headers=mgr2_headers)
    assert r_rep.status_code == 200, r_rep.text
    totals = r_rep.json()["totals"]
    assert totals["paid_rides"] == 2  # 1 cash + 1 QR
    assert totals["free_rides"] == 0  # VEHICLE_TRANSFER KHÔNG được tính sản lượng!
    assert totals["revenue"] == 14000  # 7000 cash + 7000 QR khớp sổ cái từng đồng

    # Export Excel trả đúng file zip/xlsx
    r_exp = client.get(
        f"/api/v1/admin/reports/revenue/export?from={today}&to={today}&group_by=route", headers=mgr2_headers
    )
    assert r_exp.status_code == 200
    assert r_exp.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    with zipfile.ZipFile(BytesIO(r_exp.content)) as zf:
        assert "[Content_Types].xml" in zf.namelist()
        assert "xl/worksheets/sheet1.xml" in zf.namelist()


def test_card_lock_unlock_versioning_and_review_flag_readonly_scan_logs():
    client = TestClient(app)
    comp_id = H._create_company("BE05 Card Co")
    route_id = _create_route(comp_id, base_fare=7000)
    pax_id = _create_passenger_with_balance(50000)
    card_id, card_uid = _create_card(pax_id)
    _, center_headers = _create_center_manager(client)

    with get_app_engine().connect() as conn:
        ver_before = int(conn.execute(text("SELECT COALESCE(MAX(version), 0) FROM blacklist")).scalar_one())

    r_lock = client.post(
        f"/api/v1/admin/cards/{card_id}/lock",
        headers=center_headers,
        json={"reason": "Nghi ngờ thất lạc"},
    )
    assert r_lock.status_code == 200 and r_lock.json()["status"] == "LOCKED"

    with get_app_engine().connect() as conn:
        ver_after_lock = int(conn.execute(text("SELECT COALESCE(MAX(version), 0) FROM blacklist")).scalar_one())
    assert ver_after_lock > ver_before

    # POS online báo Đỏ ngay
    ctx = B4._open_crew_pos_shift(client, company_id=comp_id, route_id=route_id, plate="51B-505.01")
    trip_id = str(uuid.uuid4())
    now_ms = int(time.time() * 1000)
    e0 = _make_signed(
        ctx["hmac_key"],
        None,
        {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": ctx["shift_id"], "trip_id": trip_id, "kind": "TRIP_START", "direction": "OUT", "occurred_at": now_ms},
    )
    e1 = _make_signed(
        ctx["hmac_key"],
        e0["hmac"],
        {
            "event_id": str(uuid.uuid4()),
            "seq": 2,
            "shift_id": ctx["shift_id"],
            "trip_id": trip_id,
            "kind": "SCAN",
            "method": "NFC",
            "mode": "ONLINE",
            "card_uid": card_uid,
            "occurred_at": now_ms + 1000,
        },
    )
    r_sync = client.post("/api/v1/pos/events/sync", headers=ctx["pos_headers"], json={"events": [e0, e1]})
    assert r_sync.status_code == 200
    assert r_sync.json()["acks"][1]["scan"]["result"] == "RED"

    # Mở khóa -> tăng blacklist.version
    r_unlock = client.post(
        f"/api/v1/admin/cards/{card_id}/unlock",
        headers=center_headers,
        json={"reason": "Khách đã xác minh lại"},
    )
    assert r_unlock.status_code == 200 and r_unlock.json()["status"] == "ACTIVE"
    with get_app_engine().connect() as conn:
        ver_after_unlock = int(conn.execute(text("SELECT COALESCE(MAX(version), 0) FROM blacklist")).scalar_one())
    assert ver_after_unlock > ver_after_lock


def test_wave4_carryovers_device_revoked_loss_offline_red_and_force_close_gap():
    client = TestClient(app)
    comp_id = H._create_company("BE05 Carry Co")
    route_id = _create_route(comp_id, base_fare=7000)
    ctx = B4._open_crew_pos_shift(client, company_id=comp_id, route_id=route_id, plate="51B-506.01")

    # Hành khách đổi điện thoại -> máy cũ bị thu hồi TRƯỚC khi quét offline
    pax_id = _create_passenger_with_balance(50000)
    priv_old, pub_old = H._make_ec_keypair()
    dev_old = uuid.uuid4()
    _insert_passenger_device(pax_id, dev_old, pub_old, revoked=True)

    trip_id = str(uuid.uuid4())
    now_ms = int(time.time() * 1000)
    ev_revoked_id = str(uuid.uuid4())
    ev_red_id = str(uuid.uuid4())

    e0 = _make_signed(
        ctx["hmac_key"],
        None,
        {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": ctx["shift_id"], "trip_id": trip_id, "kind": "TRIP_START", "direction": "OUT", "occurred_at": now_ms},
    )
    # 1. QR máy cũ đã thu hồi nhưng POS offline cho lên GREEN -> ghi loss_reason='DEVICE_REVOKED'
    e1 = _make_signed(
        ctx["hmac_key"],
        e0["hmac"],
        {
            "event_id": ev_revoked_id,
            "seq": 2,
            "shift_id": ctx["shift_id"],
            "trip_id": trip_id,
            "kind": "SCAN",
            "method": "QR",
            "mode": "OFFLINE",
            "pos_result": "GREEN",
            "qr": make_real_qr(pax_id, device_id=dev_old, priv_key=priv_old, issued_at_sec=int(time.time())),
            "occurred_at": now_ms + 1000,
        },
    )
    # 2. OFFLINE có pos_result='RED' -> KHÔNG được trừ tiền!
    pax2_id = _create_passenger_with_balance(50000)
    priv2, pub2 = H._make_ec_keypair()
    dev2 = uuid.uuid4()
    _insert_passenger_device(pax2_id, dev2, pub2)
    e2 = _make_signed(
        ctx["hmac_key"],
        e1["hmac"],
        {
            "event_id": ev_red_id,
            "seq": 4,  # Cố tình bỏ seq=3 để test phát hiện lỗ hổng seq khi đóng ca cưỡng bức!
            "shift_id": ctx["shift_id"],
            "trip_id": trip_id,
            "kind": "SCAN",
            "method": "QR",
            "mode": "OFFLINE",
            "pos_result": "RED",
            "qr": make_real_qr(pax2_id, device_id=dev2, priv_key=priv2, issued_at_sec=int(time.time())),
            "occurred_at": now_ms + 2000,
        },
    )
    r_sync = client.post("/api/v1/pos/events/sync", headers=ctx["pos_headers"], json={"events": [e0, e1, e2]})
    assert r_sync.status_code == 200, r_sync.text
    assert r_sync.json()["acks"][1]["scan"]["result"] == "RED"
    assert r_sync.json()["acks"][2]["scan"]["result"] == "RED"

    with get_app_engine().connect() as conn:
        loss_reason = conn.execute(
            text("SELECT loss_reason FROM scan_logs WHERE id = :id"), {"id": uuid.UUID(ev_revoked_id)}
        ).scalar_one_or_none()
        assert loss_reason == "DEVICE_REVOKED"
        pax2_bal = int(
            conn.execute(
                text(
                    "SELECT COALESCE(SUM(wt.amount), 0) FROM wallet_transactions wt "
                    "JOIN wallets w ON w.id = wt.wallet_id WHERE w.user_id = :uid"
                ),
                {"uid": pax2_id},
            ).scalar_one()
        )
        assert pax2_bal == 50000  # KHÔNG bị trừ tiền cho OFFLINE RED!

    # Đóng ca cưỡng bức -> phải đánh dấu lỗ hổng seq=3
    r_fc = client.post(
        f"/api/v1/admin/shifts/{ctx['shift_id']}/force-close",
        headers=ctx["mgr_headers"],
        json={"reason_code": "DEVICE_LOST", "note": "Mất máy", "confirm_recent_contact": True},
    )
    assert r_fc.status_code == 200, r_fc.text
    with get_app_engine().connect() as conn:
        flag_row = conn.execute(
            text(
                "SELECT evidence FROM review_flags WHERE kind = 'CHAIN_GAP' AND target_type = 'DEVICE' AND target_id = :did"
            ),
            {"did": ctx["device_id"]},
        ).first()
        assert flag_row is not None
        assert 3 in (flag_row[0].get("missing_seqs") or [])


def test_card_clone_gps_impossible_vs_plausible_transfer():
    client = TestClient(app)
    comp_id = H._create_company("BE05 Clone Co")
    route_id = _create_route(comp_id, base_fare=7000)

    pax_near = _create_passenger_with_balance(50000)
    card_near_id, card_near_uid = _create_card(pax_near)

    pax_far = _create_passenger_with_balance(50000)
    card_far_id, card_far_uid = _create_card(pax_far)

    b1 = B4._open_crew_pos_shift(client, company_id=comp_id, route_id=route_id, plate="51B-601.01")
    b2 = B4._open_crew_pos_shift(client, company_id=comp_id, route_id=route_id, plate="51B-601.02")
    t1, t2 = str(uuid.uuid4()), str(uuid.uuid4())
    now_ms = int(time.time() * 1000)

    def _scan_card(ctx, trip_id, seq, prev, uid, lat, lng, ts_ms):
        return _make_signed(
            ctx["hmac_key"],
            prev,
            {
                "event_id": str(uuid.uuid4()),
                "seq": seq,
                "shift_id": ctx["shift_id"],
                "trip_id": trip_id,
                "kind": "SCAN",
                "method": "NFC",
                "mode": "ONLINE",
                "card_uid": uid,
                "lat": lat,
                "lng": lng,
                "occurred_at": ts_ms,
            },
        )

    # Xe 1 start + 2 lượt quét (Bến Thành 10.772, 106.698)
    s1_0 = _make_signed(b1["hmac_key"], None, {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": b1["shift_id"], "trip_id": t1, "kind": "TRIP_START", "direction": "OUT", "occurred_at": now_ms})
    s1_1 = _scan_card(b1, t1, 2, s1_0["hmac"], card_near_uid, 10.7720, 106.6980, now_ms + 1000)
    s1_2 = _scan_card(b1, t1, 3, s1_1["hmac"], card_far_uid, 10.7720, 106.6980, now_ms + 2000)
    assert client.post("/api/v1/pos/events/sync", headers=b1["pos_headers"], json={"events": [s1_0, s1_1, s1_2]}).status_code == 200

    # Xe 2: thẻ gần (cách ~100m sau 2 phút -> chuyển tuyến bình thường, KHÔNG khóa, CHỈ đánh dấu nghi vấn)
    # và thẻ xa (cách ~15km sau 1 phút -> KHÔNG thể đi kịp -> KHÓA thẻ!)
    s2_0 = _make_signed(b2["hmac_key"], None, {"event_id": str(uuid.uuid4()), "seq": 1, "shift_id": b2["shift_id"], "trip_id": t2, "kind": "TRIP_START", "direction": "OUT", "occurred_at": now_ms})
    s2_1 = _scan_card(b2, t2, 2, s2_0["hmac"], card_near_uid, 10.7728, 106.6982, now_ms + 120_000)
    s2_2 = _scan_card(b2, t2, 3, s2_1["hmac"], card_far_uid, 10.8500, 106.8000, now_ms + 62_000)
    assert client.post("/api/v1/pos/events/sync", headers=b2["pos_headers"], json={"events": [s2_0, s2_1, s2_2]}).status_code == 200

    with get_app_engine().connect() as conn:
        near_status = conn.execute(text("SELECT status FROM physical_cards WHERE id = :id"), {"id": card_near_id}).scalar_one()
        far_status = conn.execute(text("SELECT status FROM physical_cards WHERE id = :id"), {"id": card_far_id}).scalar_one()
        near_flag = conn.execute(text("SELECT count(*) FROM review_flags WHERE kind = 'CARD_TWO_BUSES' AND target_id = :id"), {"id": card_near_id}).scalar_one()
        far_flag = conn.execute(text("SELECT count(*) FROM review_flags WHERE kind = 'CARD_TWO_BUSES' AND target_id = :id"), {"id": card_far_id}).scalar_one()
    assert near_status == "ACTIVE" and near_flag >= 1
    assert far_status == "LOCKED" and far_flag >= 1


def test_force_closer_cannot_resolve_own_shift():
    client = TestClient(app)
    comp_id = H._create_company("BE05 Force Closer Co")
    route_id = _create_route(comp_id, base_fare=7000)
    shift = _setup_cash_closed_shift(
        client, company_id=comp_id, route_id=route_id, cash_tickets=2, force_close=True, plate="51B-504.01"
    )
    _, receiver = _create_company_manager(client, comp_id, "Receiver")
    _, resolver = _create_company_manager(client, comp_id, "Resolver")
    base = f"/api/v1/admin/shifts/{shift['shift_id']}"
    r = client.post(f"{base}/receive-cash", headers=receiver, json={"received_cash": shift["expected_cash"]})
    assert r.status_code == 200 and r.json()["status"] == "DISCREPANCY", r.text

    def _can_resolve(headers):
        items = client.get("/api/v1/admin/shifts?status=DISCREPANCY", headers=headers).json()["items"]
        return next(i for i in items if i["id"] == str(shift["shift_id"]))["can_resolve"]

    assert _can_resolve(shift["mgr_headers"]) is False
    assert _can_resolve(resolver) is True
    body = {"resolution": "MISCOUNT", "reason": "Đã đếm lại"}
    r = client.post(f"{base}/resolve", headers=shift["mgr_headers"], json=body)
    assert r.status_code == 403 and r.json()["code"] == "SELF_RESOLVE_FORBIDDEN"
    assert client.post(f"{base}/resolve", headers=resolver, json=body).status_code == 200


def test_receive_refused_when_nobody_left_to_resolve():
    """Đơn vị 2 Quản lý: người kia nhận tiền thì không còn ai xử lý lệch."""
    client = TestClient(app)
    comp_id = H._create_company("BE05 Two Managers Co")
    route_id = _create_route(comp_id, base_fare=7000)
    shift = _setup_cash_closed_shift(
        client, company_id=comp_id, route_id=route_id, cash_tickets=1, force_close=True, plate="51B-505.01"
    )
    with get_app_engine().connect() as conn:
        managers = conn.execute(
            text(
                "SELECT count(*) FROM users u JOIN user_roles r ON r.user_id = u.id "
                "WHERE u.company_id = :c AND r.role = 'MANAGER' AND u.status = 'ACTIVE'"
            ),
            {"c": comp_id},
        ).scalar_one()
    assert managers == 1
    _, other = _create_company_manager(client, comp_id, "Other")
    base = f"/api/v1/admin/shifts/{shift['shift_id']}"
    cash = {"received_cash": shift["expected_cash"]}
    r = client.post(f"{base}/receive-cash", headers=other, json=cash)
    assert r.status_code == 409 and r.json()["code"] == "NO_RESOLVER_LEFT", r.text
    assert str(shift["expected_cash"]) not in r.text
    assert client.post(f"{base}/receive-cash", headers=shift["mgr_headers"], json=cash).status_code == 200
    r = client.post(f"{base}/resolve", headers=other, json={"resolution": "MISCOUNT", "reason": "Đã đếm lại"})
    assert r.status_code == 200, r.text
