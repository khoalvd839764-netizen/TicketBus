"""Ca thử cho các lỗi đồng bộ offline (BE04) đã sửa sau đợt review."""
from __future__ import annotations

import re
import base64
import secrets
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import cbor2
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from app.core.crypto import base45_encode, sign_device_certificate
from qr_helper import make_real_qr
from test_be03_fixes import H, Pos, ack, bal, client, pax, q


def now() -> int:
    return int(time.time())


def one(sql, **k):
    rows = q(sql, **k)
    return rows[0] if rows else None


def debt(uid) -> int:
    row = one("select debt_balance from wallets where user_id=:u", u=uid)
    return int(row[0]) if row else 0


def qr_scan(p, uid, ago=0, **o):
    t = now() - ago
    o.setdefault("mode", "OFFLINE")
    o.setdefault("pos_result", "GREEN")
    qr = o.pop("qr", None) or make_real_qr(uid, issued_at_sec=t)
    return p.make(method="QR", qr=qr, occurred_at=t * 1000, **o)


def nfc_scan(p, card_uid, ago=0, **o):
    o.setdefault("mode", "OFFLINE")
    o.setdefault("pos_result", "GREEN")
    return p.make(method="NFC", card_uid=card_uid, occurred_at=(now() - ago) * 1000, **o)


def card(uid, status="ACTIVE", locked_ago=None):
    cid, cuid = uuid.uuid4(), "UID" + uuid.uuid4().hex[:10].upper()
    q(
        "insert into physical_cards(id,uid,owner_user_id,card_type,status) values(:c,:x,:u,'STANDARD',:s)",
        c=cid, x=cuid, u=uid, s=status,
    )
    if locked_ago is not None:
        q("update physical_cards set locked_at=now()-make_interval(secs=>:a) where id=:c", c=cid, a=locked_ago)
    return cid, cuid


def scan_row(event_id):
    return one(
        "select pos_result,fare_charged,loss_reason,user_id,card_id,raw_card_uid from scan_logs where id=:i",
        i=event_id,
    )


def passenger_phone(uid, revoked_ago=None):
    did = uuid.uuid4()
    q(
        "insert into devices(id,kind,user_id,public_key,status,revoked_at,revoke_version) "
        "values(:d,'PASSENGER_PHONE',:u,:k,'REVOKED',now()-make_interval(secs=>:a),"
        "(select coalesce(max(revoke_version),0)+1 from devices))",
        d=did, u=uid, k=secrets.token_bytes(91), a=revoked_ago,
    )
    return did


# ---------- 1. Lượt ONLINE tới muộn ----------
def test_late_online_qr_checked_at_ride_time():
    p = Pos(); u, _ = pax(50000)
    _, sg = qr_scan(p, u, 120, mode="ONLINE", pos_result=None)
    a = ack(p.send(sg))
    assert a["scan"]["result"] == "GREEN", a
    assert bal(u)["balance"] == 43000


def test_on_time_online_qr_still_checked_at_server_time():
    p = Pos(); u, _ = pax(50000)
    qr = make_real_qr(u, issued_at_sec=now() - 200)
    a = ack(p.ev(method="QR", qr=qr))
    assert a["scan"]["code"] == "QR_EXPIRED", a


# ---------- 2. Đổi điện thoại sau lượt đi ----------
def test_offline_scan_before_phone_revoked_is_charged():
    p = Pos(); u, _ = pax(50000); d = passenger_phone(u, 60)
    t = now() - 600
    _, sg = qr_scan(p, u, 600, qr=make_real_qr(u, issued_at_sec=t, device_id=d))
    a = ack(p.send(sg))
    assert a["scan"]["result"] == "GREEN", a
    assert bal(u)["balance"] == 43000


def test_offline_scan_after_phone_revoked_is_red():
    p = Pos(); u, _ = pax(50000); d = passenger_phone(u, 1200)
    t = now() - 600
    _, sg = qr_scan(p, u, 600, qr=make_real_qr(u, issued_at_sec=t, device_id=d))
    assert ack(p.send(sg))["scan"]["code"] == "DEVICE_CERT_REVOKED"


# ---------- 3. Chỉ chứng chỉ điện thoại khách ----------
def _qr_of_kind(uid, kind):
    ts, nonce = now(), secrets.token_bytes(8)
    key = ec.generate_private_key(ec.SECP256R1())
    der = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    cert = base64.b64decode(
        sign_device_certificate(kind=kind, device_id=uuid.uuid4(), subject_id=uid, public_key_der=der, expires_at=ts + 999)
    )
    r, s = decode_dss_signature(key.sign(base64.b64encode(cbor2.dumps([cert, ts, nonce])), ec.ECDSA(hashes.SHA256())))
    return "TB1:" + base45_encode(cbor2.dumps([cert, ts, nonce, r.to_bytes(32, "big") + s.to_bytes(32, "big")]))


@pytest.mark.parametrize("kind", ["POS", "COUNTER", "STAFF_PHONE", "EXIT_READER"])
def test_qr_of_staff_device_is_invalid(kind):
    p = Pos(); u, _ = pax(50000)
    a = ack(p.ev(method="QR", qr=_qr_of_kind(u, kind)))
    assert a["scan"]["code"] == "QR_INVALID", a
    assert bal(u)["balance"] == 50000


# ---------- 4. Lượt đã cho lên mà server không trừ được ----------
def test_card_locked_after_ride_is_charged():
    p = Pos(); u, _ = pax(50000); _, x = card(u, "LOCKED", 60)
    a = ack(p.send(nfc_scan(p, x, 600)[1]))
    assert a["scan"]["result"] == "GREEN", a
    assert bal(u)["balance"] == 43000


def test_card_blacklisted_after_ride_is_charged():
    p = Pos(); u, _ = pax(50000); c, x = card(u)
    q(
        "insert into blacklist(id,target_type,target_id,reason,version) "
        "values(:i,'CARD',:c,'LOST',(select coalesce(max(version),0)+1 from blacklist))",
        i=uuid.uuid4(), c=c,
    )
    assert ack(p.send(nfc_scan(p, x, 600)[1]))["scan"]["result"] == "GREEN"
    assert bal(u)["balance"] == 43000


def test_card_locked_before_ride_is_loss():
    p = Pos(); u, _ = pax(50000); c, x = card(u, "LOCKED", 3600)
    e, sg = nfc_scan(p, x, 60)
    a = ack(p.send(sg))
    assert (a["scan"]["result"], a["scan"]["code"]) == ("RED", "BLOCKED"), a
    assert tuple(scan_row(e["event_id"])) == ("GREEN", 0, "CARD_LOCKED", None, c, x)
    assert bal(u)["balance"] == 50000
    assert p.close().status_code == 200


def test_unknown_card_is_loss():
    p = Pos(); e, sg = nfc_scan(p, "KHONGCO" + uuid.uuid4().hex[:6])
    assert ack(p.send(sg))["scan"]["code"] == "UNKNOWN_CARD"
    row = scan_row(e["event_id"])
    assert row[2] == "UNKNOWN_CARD" and row[5] == e["card_uid"]


@pytest.mark.parametrize("method", ["QR", "NFC"])
def test_deleted_account_is_loss(method):
    p = Pos(); u, _ = pax(50000)
    e, sg = qr_scan(p, u, 60) if method == "QR" else nfc_scan(p, card(u)[1], 60)
    q("update users set status='DELETED' where id=:u", u=u)
    a = ack(p.send(sg))
    assert a["scan"]["result"] == "RED", a
    row = scan_row(e["event_id"])
    assert row[2] == "DELETED_ACCOUNT" and row[3] is None
    assert bal(u)["balance"] == 50000


def test_locked_account_is_still_charged():
    p = Pos(); u, _ = pax(50000); _, sg = qr_scan(p, u, 60)
    q("update users set status='LOCKED' where id=:u", u=u)
    assert ack(p.send(sg))["scan"]["result"] == "GREEN"
    assert bal(u)["balance"] == 43000


def test_on_time_online_refusal_records_no_loss():
    p = Pos(); u, _ = pax(50000); _, x = card(u, "LOCKED", 3600)
    e, sg = nfc_scan(p, x, 0, mode="ONLINE", pos_result=None)
    assert ack(p.send(sg))["scan"]["code"] == "BLOCKED"
    assert scan_row(e["event_id"]) is None
    e, sg = nfc_scan(p, "KHONGCO" + uuid.uuid4().hex[:6], 0, mode="ONLINE", pos_result=None)
    assert ack(p.send(sg))["scan"]["code"] == "UNKNOWN_CARD"
    assert scan_row(e["event_id"]) is None


def test_refused_on_pos_records_no_loss():
    p = Pos(); u, _ = pax(50000); _, x = card(u, "LOCKED", 3600)
    e, sg = nfc_scan(p, x, 60, pos_result="RED")
    assert ack(p.send(sg))["scan"]["result"] == "RED"
    assert scan_row(e["event_id"]) is None


def test_loss_rows_hidden_from_passenger_history():
    p = Pos(); u, ph = pax(50000); _, x = card(u, "LOCKED", 3600)
    ack(p.send(nfc_scan(p, x, 60)[1]))
    token, _ = H._login_passenger(client, ph)
    h = {"Authorization": "Bearer " + token}
    assert client.get("/api/v1/passenger/trips", headers=h).json()["items"] == []
    assert client.get("/api/v1/passenger/home", headers=h).status_code == 200


def test_clone_lock_sets_locked_at_and_older_rides_still_charged():
    a = Pos(); b, c = Pos(rid=a.rid), Pos(rid=a.rid); u, _ = pax(50000); cid, x = card(u)
    ack(a.send(nfc_scan(a, x, 300, lat=10.7720, lng=106.6980)[1]))
    ack(b.send(nfc_scan(b, x, 200, lat=10.8500, lng=106.8000)[1]))
    row = one("select status, locked_at from physical_cards where id=:c", c=cid)
    assert row[0] == "LOCKED" and row[1] is not None
    r = ack(c.send(nfc_scan(c, x, 250)[1]))
    assert r["scan"]["result"] == "GREEN", r
    assert bal(u)["balance"] == 29000


# ---------- 5. Đứt chuỗi lúc kết ca ----------
def suspicious(p) -> bool:
    return one("select d.suspicious from devices d join shifts s on s.device_id=d.id where s.id=:s", s=p.shift)[0]


def chain_flags(p) -> int:
    return one(
        "select count(*) from review_flags f join shifts s on s.device_id=f.target_id "
        "where s.id=:s and f.kind='CHAIN_GAP'", s=p.shift,
    )[0]


VN = timezone(timedelta(hours=7))


def next_shift(p):
    n = datetime.now(timezone.utc)
    start, end = n + timedelta(hours=1, minutes=1), n + timedelta(hours=2)
    if start.astimezone(VN).date() != n.astimezone(VN).date():  # gần nửa đêm: lấy ca trước đó để vẫn là ca hôm nay
        # Lùi ca cũ để ca kế không chồng giờ và chưa kết thúc (server không nhận ca đã qua)
        q("update shift_assignments set start_at=:s, end_at=:e where id=:a",
          s=n - timedelta(hours=3), e=n - timedelta(minutes=5), a=p.asg)
        start, end = n - timedelta(minutes=4), n + timedelta(minutes=5)
    r = p.assign(start_at=start.isoformat(), end_at=end.isoformat(), override_reason="Ca ke tiep")
    assert r.status_code < 300, r.text
    p.asg = r.json()["id"]
    r = p.open(); assert r.status_code == 200, r.text
    p.shift, p.trip = r.json()["id"], str(uuid.uuid4())
    p.ev(kind="TRIP_START", direction="OUT")


def cash(p, receipt, **o):
    return p.ev(method="CASH", receipt_no=receipt, cash_amount=7000, **o)


def test_deleted_first_event_of_device_is_flagged():
    p = Pos(open_=False); p.shift = p.open().json()["id"]
    p.make(kind="TRIP_START", direction="OUT")
    cash(p, "R1")
    assert p.close().status_code == 200
    assert suspicious(p)


def test_old_gap_flagged_only_once():
    p = Pos()
    p.make(method="CASH", receipt_no="x", cash_amount=7000)
    cash(p, "y")
    assert p.close().status_code == 200
    n = chain_flags(p)
    assert n == 1
    next_shift(p)
    assert p.close().status_code == 200
    assert chain_flags(p) == n


def test_gap_in_later_shift_still_flagged():
    p = Pos()
    assert p.close().status_code == 200
    next_shift(p)
    p.make(method="CASH", receipt_no="x", cash_amount=7000)
    cash(p, "y")
    assert p.close().status_code == 200
    assert chain_flags(p) == 1


def test_unknown_shift_event_is_stored_not_a_gap():
    p = Pos()
    e, sg = p.make(method="CASH", receipt_no="1", cash_amount=7000, shift_id=str(uuid.uuid4()))
    a = ack(p.send(sg))
    assert (a["status"], a["reject_code"]) == ("REJECTED", "SHIFT_NOT_FOUND")
    again = ack(p.send(sg))
    assert (again["status"], again["reject_code"]) == ("DUPLICATE", "SHIFT_NOT_FOUND")
    row = one("select shift_id, trip_id from pos_events where event_id=:e", e=e["event_id"])
    assert tuple(row) == (None, None)
    cash(p, "2")
    assert p.close().status_code == 200
    assert not suspicious(p)


def test_huge_seq_does_not_hang_close():
    p = Pos(); p.seq = 2**40
    cash(p, "big")
    started = time.time()
    assert p.close().status_code == 200
    assert time.time() - started < 5
    assert suspicious(p)


# ---------- 6. Phiên bản blacklist ----------
def reference(p, known=None):
    r = client.get("/api/v1/pos/reference", params={"known": known} if known else {}, headers=p.h)
    assert r.status_code == 200, r.text
    return {i["kind"]: i for i in r.json()["items"]}


def topup(uid, phone, amount=20000):
    token, _ = H._login_passenger(client, phone)
    h = {"Authorization": "Bearer " + token}
    oid = client.post(
        "/api/v1/passenger/topup/orders", json={"amount": amount, "gateway": "MOMO"},
        headers={**h, "Idempotency-Key": uuid.uuid4().hex},
    ).json()["id"]
    time.sleep(2.3)
    assert client.get("/api/v1/passenger/topup/orders/" + oid, headers=h).status_code == 200


def test_unblock_reaches_pos():
    p = Pos(); u, ph = pax(0)
    ack(p.send(qr_scan(p, u, 60)[1]))
    v = reference(p)["BLACKLIST"]["version"]
    topup(u, ph)
    assert debt(u) == 0
    data = reference(p, f"BLACKLIST:{v}")["BLACKLIST"]["data"]
    assert any(x["match_key"] == str(u) for x in data["removals"]), data


def test_removal_keeps_other_active_reason():
    p = Pos(); u, _ = pax(0)
    top = one("select coalesce(max(version),0) from blacklist")[0]
    ins = "insert into blacklist(id,target_type,target_id,reason,version,removed_at) values(:i,'USER',:u,:r,:v,%s)"
    q(ins % "null", i=uuid.uuid4(), u=u, r="LOCKED_BY_OWNER", v=top + 1)
    q(ins % "now()", i=uuid.uuid4(), u=u, r="DEBT", v=top + 2)
    data = reference(p, f"BLACKLIST:{top + 1}")["BLACKLIST"]["data"]
    assert not any(x["match_key"] == str(u) for x in data["removals"])
    assert [x["reason"] for x in data["upserts"] if x["match_key"] == str(u)] == ["LOCKED_BY_OWNER"]


def test_blacklist_versions_unique_under_concurrency():
    buses = [Pos() for _ in range(6)]
    for _ in range(3):
        users = [pax(0)[0] for _ in buses]
        events = [qr_scan(p, u, 60)[1] for p, u in zip(buses, users)]
        with ThreadPoolExecutor(6) as ex:
            rs = list(ex.map(lambda x: x[0].send(x[1]), zip(buses, events)))
        assert all(r.status_code == 200 for r in rs)
        versions = [one("select version from blacklist where target_id=:u", u=u)[0] for u in users]
        assert len(set(versions)) == len(versions), versions


def test_revoke_versions_unique_under_concurrency():
    buses = [Pos() for _ in range(5)]

    def force(p):
        return client.post(
            f"/api/v1/admin/shifts/{p.shift}/force-close", headers=p.hm,
            json={"reason_code": "DEVICE_BROKEN", "note": "hong", "confirm_recent_contact": True},
        )

    with ThreadPoolExecutor(5) as ex:
        assert [r.status_code for r in ex.map(force, buses)] == [200] * 5
    vs = [one("select d.revoke_version from devices d join shifts s on s.device_id=d.id where s.id=:s", s=p.shift)[0] for p in buses]
    assert len(set(vs)) == len(vs), vs


# ---------- 7. Phiên bản dữ liệu tham chiếu ----------
def test_reference_versions_follow_content():
    a, b = Pos(), Pos()
    ra, rb = reference(a), reference(b)
    assert ra["ROUTE"]["data"]["id"] != rb["ROUTE"]["data"]["id"]
    assert ra["ROUTE"]["version"] != rb["ROUTE"]["version"]
    for kind in ("ROUTE", "POLICY", "SERVER_KEYS"):
        assert 0 < ra[kind]["version"] <= 2**48
    known = ",".join(f"{k}:{ra[k]['version']}" for k in ("ROUTE", "POLICY", "SERVER_KEYS"))
    again = reference(a, known)
    assert not {"ROUTE", "POLICY", "SERVER_KEYS"} & set(again)


def test_content_version_changes_with_same_length_value():
    from app.modules.pos_ops.application.service import _content_version

    assert _content_version({"A": "60"}) != _content_version({"A": "65"})
    assert _content_version({"A": "1", "B": "2"}) == _content_version({"B": "2", "A": "1"})


# ---------- 8. Commit từng sự kiện ----------
def test_reverse_batches_do_not_deadlock():
    a, b = Pos(), Pos()
    users = [pax(100000)[0] for _ in range(8)]
    for _ in range(6):
        batches = []
        for bus, order in ((a, users), (b, list(reversed(users)))):
            bus.trip = str(uuid.uuid4())
            batch = [bus.make(kind="TRIP_START", direction="OUT", occurred_at=(now() - 90) * 1000)[1]]
            batches.append((bus, batch + [qr_scan(bus, u, 60)[1] for u in order]))
        with ThreadPoolExecutor(2) as ex:
            rs = list(ex.map(lambda x: x[0].send(*x[1]), batches))
        assert [r.status_code for r in rs] == [200, 200], [r.text[:200] for r in rs]


def test_failure_mid_batch_keeps_earlier_events():
    p = Pos(); u, _ = pax(50000)
    _, good = qr_scan(p, u, 1)
    bad = {"payload": "khong phai json", "prev_hmac": None, "hmac": "AAAA"}
    assert p.send(good, bad).status_code == 422
    assert bal(u)["balance"] == 43000
    assert ack(p.send(good))["status"] == "DUPLICATE"


# ---------- 9. Vé lẻ muộn vào ca đã xử lý ----------
def test_late_cash_reopens_resolved_shift_and_notifies_manager():
    p = Pos()
    cash(p, "A")
    late = p.make(method="CASH", receipt_no="B", cash_amount=7000, mode="OFFLINE", pos_result="GREEN")[1]
    time.sleep(1.1)
    r = client.post(
        f"/api/v1/admin/shifts/{p.shift}/force-close", headers=p.hm,
        json={"reason_code": "DEVICE_BROKEN", "note": "hong", "confirm_recent_contact": True},
    )
    assert r.status_code == 200, r.text
    mgr = one(
        "select u.id from users u join user_roles r on r.user_id=u.id where u.company_id=:c and r.role='MANAGER'",
        c=p.comp,
    )[0]
    receiver = H._create_user(role="MANAGER", scope="COMPANY", company_id=p.comp)[0]
    resolver = H._create_user(role="MANAGER", scope="COMPANY", company_id=p.comp)[0]
    q(
        "update shifts set status='DISCREPANCY',cash_received=7000,received_by=:a,resolved_by=:b,"
        "resolution='PAID_BACK',discrepancy_reason='Thieu' where id=:s",
        a=receiver, b=resolver, s=p.shift,
    )
    ch = client.post("/api/v1/pos/devices/challenge", json={"public_key": p.pub}).json()
    token = client.post(
        "/api/v1/pos/devices/sync-token",
        json={"public_key": p.pub, "challenge_id": ch["challenge_id"], "signature": H._sign_nonce(p.priv, ch["nonce"])},
    ).json()["sync_token"]
    r = client.post("/api/v1/pos/events/sync", json={"events": [late]}, headers={"Authorization": "Bearer " + token})
    assert ack(r)["status"] == "ACCEPTED"
    row = one(
        "select status,cash_collected,resolved_by,resolution,discrepancy_reason from shifts where id=:s", s=p.shift
    )
    assert tuple(row) == ("DISCREPANCY", 14000, None, None, None)
    before = one("select before from audit_logs where entity_id=:s and action='SHIFT_LATE_CASH_SYNC'", s=p.shift)[0]
    assert before["resolved_by"] == str(resolver) and before["resolution"] == "PAID_BACK"
    notes = q("select title, body from notifications where user_id=:u and kind='SHIFT_REOPENED'", u=mgr)
    assert len(notes) == 1
    body = re.sub(r"CA-\w+", "", notes[0][1])  # mã ca ngẫu nhiên có thể chứa đúng các chữ số này
    assert "14" not in body and "000" not in body
