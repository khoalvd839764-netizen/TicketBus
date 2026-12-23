"""FE11: trạm xuống của đầu đọc cửa ra, lịch xe và danh sách xe khi gắn máy."""
import base64
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from app.core.crypto import encrypt_secret_key
from app.main import app
from app.modules.pos_ops.domain.hmac_chain import compute_exit_event_hmac_hex, exit_event_payload
from tests.device_auth_helpers import generate_device_keypair, sign_nonce
from tests.test_review_part2 import NOW, SYNC, TAP, U, bal, board, ev, pax, q, reader, rec

SCHEDULE = "/api/v1/pos/exit-reader/schedule"
# Chiều đi: trạm n ở vĩ độ 10.700 + n * 0.01 (cách nhau khoảng 1,1 km)
LAT = lambda n: 10.700 + n * 0.01


def add_stops(scan_id):
    route = q(
        "select sh.route_id from scan_logs s join trips t on t.id=s.trip_id join shifts sh on sh.id=t.shift_id where s.id=:i",
        i=scan_id,
    )[0][0]
    for direction in ("OUT", "BACK"):
        for seq in range(1, 11):
            sid = U()
            at = LAT(seq) if direction == "OUT" else LAT(11 - seq)
            q("insert into stops(id,name,lat,lng) values(:i,:n,:a,106.7)", i=sid, n=f"Trạm {direction}{seq}", a=at)
            q(
                "insert into route_stops(route_id,stop_id,direction,seq,valid_from) values(:r,:s,:d,:q,'2025-01-01')",
                r=route, s=sid, d=direction, q=seq,
            )
    return route


def test_unknown_stop_keeps_max_fare_and_allows_retap():
    with TestClient(app) as c:
        e, h = reader(c)
        u, w, card = pax()
        board_id = board(e, u, w)
        first = c.post(TAP, json={**ev(card), "stop_seq": None}, headers=h).json()
        assert first["result"] == "GRAY" and first["refund_amount"] == 0 and bal(w) == 85000, first
        assert q("select count(*) from scan_logs where matched_on_id=:i", i=board_id)[0][0] == 0
        rec(u)
        assert bal(w) == 85000
        # Có GPS lại thì quẹt lại được, không bị tính là quẹt trùng
        again = c.post(TAP, json=ev(card, 3), headers=h).json()
        assert again["result"] == "GREEN" and again["refund_amount"] == 8000 and bal(w) == 93000, again


def test_server_derives_stop_from_position_on_boarding_direction():
    with TestClient(app) as c:
        e, h = reader(c)
        u, w, card = pax()
        add_stops(board(e, u, w))
        # Máy không có lịch nên không gửi trạm, chỉ gửi vị trí ở trạm 3
        r = c.post(TAP, json={**ev(card), "stop_seq": None, "lat": LAT(3), "lng": 106.7}, headers=h).json()
        assert r["stop_seq"] == 3 and r["stop_name"] == "Trạm OUT3" and bal(w) == 93000, r
        # Máy hiểu sai chiều: gửi seq 2 nhưng xe đang ở trạm 9 chiều đi (đi 8 trạm, không hoàn)
        e, h = reader(c)
        u, w, card = pax()
        add_stops(board(e, u, w))
        r = c.post(TAP, json={**ev(card, 2), "lat": LAT(9), "lng": 106.7}, headers=h).json()
        assert r["stop_seq"] == 9 and bal(w) == 85000, r


def test_stop_before_boarding_is_not_one_stop():
    with TestClient(app) as c:
        e, h = reader(c)
        u, w, card = pax()
        board_id = board(e, u, w)
        # Lượt lên mới nhất ở trạm 5
        q(
            """insert into scan_logs(id,trip_id,tap,method,user_id,vehicle_plate,scanned_at,mode,pos_result,
                                     fare_charged,fare_rule_applied,device_id,stop_seq,exit_methods)
               select :n,trip_id,tap,method,user_id,vehicle_plate,now() - interval '5 minutes',mode,pos_result,
                      0,fare_rule_applied,device_id,5,exit_methods from scan_logs where id=:i""",
            n=U(), i=board_id,
        )
        r = c.post(TAP, json=ev(card, 2), headers=h).json()
        assert r["result"] == "GRAY" and r["reason"] == "NO_STOP" and bal(w) == 85000, r


def test_pending_exit_without_stop_is_never_given_a_cheap_fare():
    with TestClient(app) as c:
        e, h = reader(c)
        u, w, card = pax()
        r = c.post(TAP, json={**ev(card), "stop_seq": None, "lat": LAT(3), "lng": 106.7}, headers=h).json()
        assert r["result"] == "GRAY" and r["reason"] == "NO_STOP", r
        add_stops(board(e, u, w))
        rec(u)
        assert bal(w) == 85000


def test_sync_event_without_stop_has_valid_hmac():
    with TestClient(app) as c:
        e, h = reader(c)
        u, w, card = pax()
        board(e, u, w)
        key = b"k" * 32
        q("update devices set hmac_key_enc=:k,last_seq=0,last_hmac=null where id=:i",
          k=encrypt_secret_key(base64.b64encode(key).decode()), i=e["r1"])
        at = NOW()
        body = ev(card, at=at, device_seq=1)
        body["stop_seq"] = None
        payload = exit_event_payload(event_id=body["event_id"], device_seq=1, method="NFC", card_uid=card,
                                     qr_token=None, stop_seq="", scanned_at=at, lat=None, lng=None)
        body["hmac_hex"] = compute_exit_event_hmac_hex(key, None, payload)
        r = c.post(SYNC, json={"events": [body]}, headers=h).json()["results"][0]
        assert r["status"] == "ACCEPTED" and r["result"] == "GRAY" and bal(w) == 85000, r
        # /tap rồi /sync cùng event_id không hoàn hai lần
        e, h = reader(c)
        u2, w2, card2 = pax()
        board(e, u2, w2)
        q("update devices set hmac_key_enc=:k,last_seq=0,last_hmac=null where id=:i",
          k=encrypt_secret_key(base64.b64encode(key).decode()), i=e["r1"])
        online = ev(card2)
        c.post(TAP, json=online, headers=h)
        signed = {**online, "device_seq": 1}
        payload = exit_event_payload(event_id=online["event_id"], device_seq=1, method="NFC", card_uid=card2,
                                     qr_token=None, stop_seq=3, scanned_at=datetime.fromisoformat(online["scanned_at"]),
                                     lat=None, lng=None)
        signed["hmac_hex"] = compute_exit_event_hmac_hex(key, None, payload)
        r = c.post(SYNC, json={"events": [signed]}, headers=h).json()["results"][0]
        assert r["status"] == "DUPLICATE" and bal(w2) == 93000, r


def test_schedule_returns_direction_stops_and_keys():
    with TestClient(app) as c:
        e, h = reader(c)
        u, w, _ = pax()
        route = add_stops(board(e, u, w))
        sch = c.get(SCHEDULE, headers=h).json()
        assert sch["date"] and sch["server_time"] and sch["server_keys"][0]["public_key"]
        item = next(x for x in sch["items"] if x["route_id"] == str(route))
        assert item["direction"] == "OUT" and item["running_trip_id"], item
        assert {s["direction"] for s in item["stops"]} == {"OUT", "BACK"} and len(item["stops"]) == 20
        assert item["start_at"] < item["end_at"]

        # Không có chuyến đang chạy: chiều theo chuyến dự kiến của ca
        q("update trips set ended_at=now() where shift_id in (select id from shifts where route_id=:r)", r=route)
        item = next(x for x in c.get(SCHEDULE, headers=h).json()["items"] if x["route_id"] == str(route))
        assert item["direction"] is None and item["running_trip_id"] is None
        tt, pt = U(), U()
        q("insert into timetables(id,route_id,direction,day_type,mode,valid_from) values(:i,:r,'BACK','WEEKDAY','LIST','2025-01-01')", i=tt, r=route)
        local = (NOW() + timedelta(hours=7) - timedelta(minutes=10)).time().replace(microsecond=0)
        q("insert into planned_trips(id,timetable_id,departure_time,arrival_time) values(:i,:t,:d,:a)", i=pt, t=tt, d=local, a=local)
        assignment = q("select id from shift_assignments where route_id=:r", r=route)[0][0]
        q("insert into shift_assignment_trips(shift_assignment_id,planned_trip_id) values(:s,:p)", s=assignment, p=pt)
        item = next(x for x in c.get(SCHEDULE, headers=h).json()["items"] if x["route_id"] == str(route))
        assert item["direction"] == "BACK" and len(item["planned_trips"]) == 1, item


def test_vehicle_list_marks_cars_with_reader():
    with TestClient(app) as c:
        e, _ = reader(c)
        priv, _, pub = generate_device_keypair()
        ch = c.post("/api/v1/pos/devices/challenge", json={"public_key": pub}).json()
        need = c.post("/api/v1/pos/auth/login", json={
            "username": e["it_user"], "password": e["it_pw"], "device_kind": "EXIT_READER",
            "device": {"public_key": pub, "challenge_id": ch["challenge_id"], "signature": sign_nonce(priv, ch["nonce"])},
        })
        assert need.status_code == 422
        assert {"plate": e["plate"], "has_exit_reader": True} in need.json()["vehicles"], need.text
