"""Ca thử cho các lỗi BE05 đã sửa: lộ số phải nộp, máy nghi vấn, báo cáo nợ, thẻ, tham số xấu."""
from __future__ import annotations

import io
import re
import time
import uuid
import xml.dom.minidom as minidom
import zipfile
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from qr_helper import make_real_qr
from test_be03_fixes import H, Pos, ack, client, pax, q
from test_be04_fixes import card, topup

ADMIN = "/api/v1/admin/"
VN = ZoneInfo("Asia/Ho_Chi_Minh")


def day(offset: int = 0) -> str:
    return (datetime.now(VN) + timedelta(days=offset)).date().isoformat()


def login(role, scope=None, company=None):
    user = H._create_user(role=role, scope=scope, company_id=company)
    return {"Authorization": "Bearer " + H._login_admin(client, user[1])}, user[0]


def manager(p):
    return login("MANAGER", "COMPANY", p.comp)[0]


def center():
    return login("MANAGER", "CENTER_CARE")[0]


def get(path, headers):
    r = client.get(ADMIN + path, headers=headers)
    assert r.status_code == 200, (path, r.text)
    return r.json()


def report(kind, headers, group="company"):
    return get(f"reports/{kind}?from={day()}&to={day()}&group_by={group}", headers)


def cash(p, count=1):
    for _ in range(count):
        assert ack(p.ev(method="CASH", receipt_no=uuid.uuid4().hex[:6]))["scan"]["result"] == "GREEN"


def receive(p, amount, headers=None):
    return client.post(
        ADMIN + f"shifts/{p.shift}/receive-cash", json={"received_cash": amount}, headers=headers or manager(p)
    )


def offline(p, ago=0, **o):
    return p.make(
        occurred_at=(int(time.time()) - ago) * 1000, mode="OFFLINE", pos_result="GREEN", **o
    )[1]


def debt_ride(p, uid, ago=0):
    at = int(time.time()) - ago
    assert ack(p.send(offline(p, ago, method="QR", qr=make_real_qr(uid, issued_at_sec=at))))["scan"]["result"] == "GREEN"


def new_trip(p):
    p.trip = str(uuid.uuid4())
    p.ev(kind="TRIP_START", direction="OUT")


def device_of(p):
    return q("SELECT device_id FROM shifts WHERE id = :s", s=p.shift)[0][0]


def card_status(card_id):
    return q("SELECT status FROM physical_cards WHERE id = :c", c=card_id)[0][0]


def set_card(card_id, action, headers, reason="Đã xác minh"):
    return client.post(ADMIN + f"cards/{card_id}/{action}", json={"reason": reason}, headers=headers)


# ---------- Số phải nộp ----------
def test_cash_sales_change_nothing_managers_can_see_before_counting():
    """Bán thêm vé lẻ khi ca chưa nhận tiền: mọi API đọc của Quản lý phải trả y như cũ."""
    p = Pos()
    h = manager(p)
    uid, _ = pax(50000)
    ack(p.qr(uid))
    span = f"from={day()}&to={day()}&group_by=route"
    paths = [
        "dashboard", "shifts?status=OPEN", "shifts?status=CLOSED", "shifts/counts",
        f"users/{p.crew_id}/offboard-check",
        *(f"reports/{k}?{span}" for k in ("revenue", "offline", "debt", "reconciliation")),
        f"reports/offline-sync?from_date={day()}&to_date={day()}",
    ]

    def snapshot():
        # Chỉ bỏ hai mốc giờ; mọi con số vẫn phải y nguyên
        clock = r'"(device_last_seen_at|as_of)":"[^"]*"'
        return {x: re.sub(clock, "", client.get(ADMIN + x, headers=h).text) for x in paths}

    before = snapshot()
    cash(p, 5)
    after = snapshot()
    assert [x for x in paths if before[x] != after[x]] == []


def test_suspicious_device_shift_is_not_reconciled_until_reviewed():
    p = Pos()
    cash(p)
    p.seq += 2
    cash(p)
    assert p.close().status_code == 200
    flags = q("SELECT id FROM review_flags WHERE target_id = :d", d=device_of(p))
    assert len(flags) == 1
    r = receive(p, 14000).json()
    assert (r["status"], r["difference"]) == ("DISCREPANCY", 0)


def test_reviewed_device_shift_is_reconciled():
    p = Pos()
    cash(p)
    p.seq += 2
    cash(p)
    p.close()
    flag = q("SELECT id FROM review_flags WHERE target_id = :d", d=device_of(p))[0][0]
    body = {"status": "DISMISSED", "conclusion": "Đã kiểm máy"}
    assert client.post(ADMIN + f"review-flags/{flag}/resolve", json=body, headers=center()).status_code == 200
    assert receive(p, 14000).json()["status"] == "RECONCILED"


def test_many_missing_seqs_create_one_flag():
    p = Pos()
    cash(p)
    p.seq += 30
    cash(p)
    p.close()
    rows = q("SELECT evidence->>'reason' FROM review_flags WHERE target_id = :d", d=device_of(p))
    assert [r[0] for r in rows] == ["SEQ_GAP_AT_CLOSE"]


@pytest.mark.parametrize("value", [10**12, True, 1.5, "7000", None, -1])
def test_bad_received_cash_is_422(value):
    p = Pos()
    p.close()
    assert receive(p, value).status_code == 422


@pytest.mark.parametrize(
    "path",
    ["shifts?status=OPEN&date=abc", "shifts/counts?date=2026-13-45", "shifts?status=OPEN&cursor=OTk5OTk5OTk5OTk5OTk5OTk5OTk5OTk5"],
)
def test_bad_query_is_not_500(path):
    assert client.get(ADMIN + path, headers=manager(Pos())).status_code < 500


# ---------- Báo cáo ----------
def test_debt_report_counts_repayment_per_company():
    p = Pos()
    h = manager(p)
    (a, phone), (b, _) = pax(0), pax(0)
    debt_ride(p, a, 60)
    debt_ride(p, b, 60)
    topup(a, phone)
    assert report("debt", h)["totals"] == {"incurred": 14000, "collected": 7000, "outstanding": 7000, "accounts": 1}


def test_debt_accounts_list_only_unpaid_rides():
    p = Pos()
    uid, phone = pax(0)
    debt_ride(p, uid, 60)
    topup(uid, phone, 10000)
    new_trip(p)
    debt_ride(p, uid)
    item = get(f"debt-accounts?q={phone[-9:]}", center())["items"][0]
    assert (item["scan_count"], item["debt"]) == (1, 4000)


def test_revenue_by_route_keeps_routes_of_other_owner():
    """Tuyến không còn thuộc đơn vị: số liệu cũ vẫn phải hiện ở đơn vị đã chạy."""
    p = Pos()
    h = manager(p)
    uid, _ = pax(50000)
    ack(p.qr(uid))
    assert report("revenue", h, "route")["totals"]["revenue"] == 7000
    assert get("dashboard", h)["revenue"] == 7000


def test_xlsx_survives_control_characters_and_formulas():
    p = Pos()
    q("UPDATE transport_companies SET name = :n WHERE id = :c", n='=HYPERLINK("x")<&>\x0b', c=p.comp)
    r = client.get(ADMIN + f"reports/revenue/export?from={day()}&to={day()}", headers=manager(p))
    sheet = zipfile.ZipFile(io.BytesIO(r.content)).read("xl/worksheets/sheet1.xml")
    minidom.parseString(sheet)
    assert b"=HYPERLINK" in sheet and b"<f>" not in sheet


# ---------- Thẻ và lượt nghi vấn ----------
def test_returned_or_replaced_card_cannot_be_unlocked():
    h = center()
    uid, _ = pax(0)
    returned, replaced = card(uid, "RETURNED")[0], card(uid, "LOCKED")[0]
    q(
        "INSERT INTO blacklist (id, target_type, target_id, reason, version) "
        "VALUES (:i, 'CARD', :c, 'REPLACED', (SELECT COALESCE(MAX(version), 0) + 1 FROM blacklist))",
        i=uuid.uuid4(), c=replaced,
    )
    for c, status in ((returned, "RETURNED"), (replaced, "LOCKED")):
        for action in ("lock", "unlock"):
            assert set_card(c, action, h).json()["code"] == "CARD_RETIRED"
        assert card_status(c) == status


def test_cannot_lock_own_card_or_without_reason():
    h, uid = login("MANAGER", "CENTER_CARE")
    c = card(uid)[0]
    assert set_card(c, "lock", h).json()["code"] == "SELF_ACTION_FORBIDDEN"
    other = center()
    assert set_card(c, "lock", other, None).status_code == 422
    assert set_card(c, "lock", other, " ").json()["code"] == "REASON_REQUIRED"
    assert card_status(c) == "ACTIVE"


def test_card_issued_at_is_real():
    c = card(pax(0)[0])[0]
    issued = datetime.fromisoformat(get(f"cards/{c}", center())["issued_at"])
    assert issued == q("SELECT issued_at FROM physical_cards WHERE id = :c", c=c)[0][0]
    q("UPDATE physical_cards SET issued_at = NULL WHERE id = :c", c=c)
    assert get(f"cards/{c}", center())["issued_at"] is None


def test_clone_check_looks_past_scan_without_gps():
    a, b, d = Pos(), Pos(), Pos()
    c, card_uid = card(pax(50000)[0])
    ack(a.send(offline(a, 300, method="NFC", card_uid=card_uid, lat=10.77, lng=106.70)))
    ack(d.send(offline(d, 200, method="NFC", card_uid=card_uid)))
    assert card_status(c) == "ACTIVE"
    ack(b.send(offline(b, 120, method="NFC", card_uid=card_uid, lat=10.95, lng=106.85)))
    assert card_status(c) == "LOCKED"


def test_two_bus_flag_shows_both_scans():
    a, b = Pos(), Pos()
    c, card_uid = card(pax(50000)[0])
    ack(a.send(offline(a, 300, method="NFC", card_uid=card_uid)))
    ack(b.send(offline(b, 120, method="NFC", card_uid=card_uid)))
    h = center()
    flag = q("SELECT id FROM review_flags WHERE target_id = :c", c=c)[0][0]
    for scans in (get(f"review-flags/{flag}", h)["scans"], get(f"cards/{c}", h)["suspicious_scans"]):
        assert [(s["vehicle_plate"], s["method"]) for s in scans] == [(a.plate, "NFC"), (b.plate, "NFC")]
        assert scans[1]["note"] == "Cách lượt trước 3 phút, khác xe"


def test_gap_flag_shows_neighbours_and_hides_count_until_cash_received():
    p = Pos()
    cash(p)
    p.seq += 2
    cash(p)
    p.close()
    h = center()
    path = f"review-flags/{q('SELECT id FROM review_flags WHERE target_id = :d', d=device_of(p))[0][0]}"
    d = get(path, h)
    assert [(s["device_seq"], s["missing"]) for s in d["scans"]] == [(2, False), (3, True), (4, True), (5, False)]
    assert d["shift_scan_count"] is None and d["user_name"]
    receive(p, 14000)
    assert get(path, h)["shift_scan_count"] == 2
