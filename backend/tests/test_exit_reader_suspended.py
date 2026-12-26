"""Tắt READER giữa ngày: khách lên trước vẫn được hoàn, khách lên sau thì không."""
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app
from tests.test_review_part2 import TAP, U, bal, board, ev, pax, q, reader

SCHEDULE = "/api/v1/pos/exit-reader/schedule"


def _route_of(scan_id):
    return q(
        "select sh.route_id from scan_logs s join trips t on t.id=s.trip_id join shifts sh on sh.id=t.shift_id where s.id=:s",
        s=scan_id,
    )[0][0]


def _item(client, headers, route_id):
    items = client.get(SCHEDULE, headers=headers).json()["items"]
    return next(i for i in items if i["route_id"] == str(route_id))


def _suspend(route_id, at):
    q("update routes set exit_methods_suspended='READER' where id=:r", r=route_id)
    q(
        "insert into audit_logs(id,action,entity,entity_id,before,after,at) values(:i,'EXIT_METHOD_SUSPEND','ROUTE',:r,"
        "'{\"exit_methods_suspended\": null}','{\"exit_methods_suspended\": \"READER\"}',:t)",
        i=U(), r=route_id, t=at,
    )


def test_boarded_before_suspension_still_refunded_later_boarding_not():
    now = datetime.now(timezone.utc)
    with TestClient(app) as c:
        env, h = reader(c)
        u1, w1, card1 = pax()
        s1 = board(env, u1, w1, "APP,READER")
        route = _route_of(s1)
        assert _item(c, h, route)["accept_until"] is None  # đang bật: không cần mốc

        _suspend(route, now - timedelta(minutes=5))
        item = _item(c, h, route)
        assert item["reader_enabled"] is False
        until = datetime.fromisoformat(item["accept_until"])
        assert timedelta(hours=2, minutes=50) < until - now < timedelta(hours=3), item

        assert c.post(TAP, json=ev(card1), headers=h).json()["refund_amount"] == 8000
        assert bal(w1) == 93000

        # Lên sau khi tắt: POS ghi exit_methods không có READER
        u2, w2, card2 = pax()
        s2 = U()
        q(
            "insert into scan_logs(id,trip_id,tap,method,user_id,vehicle_plate,scanned_at,mode,pos_result,fare_charged,"
            "fare_rule_applied,device_id,stop_seq,exit_methods) select :i,trip_id,'ON','NFC',:u,vehicle_plate,"
            "now()-interval '2 minutes','ONLINE','GREEN',15000,'MAX_BAND',device_id,1,'APP' from scan_logs where id=:s",
            i=s2, u=u2, s=s1,
        )
        q(
            "insert into wallet_transactions(id,wallet_id,type,amount,scan_log_id,idempotency_key) "
            "values(:a,:w,'CASH_TOPUP',100000,null,:k1),(:b,:w,'FARE',-15000,:s,:k2)",
            a=U(), b=U(), w=w2, s=s2, k1=U().hex, k2=U().hex,
        )
        r = c.post(TAP, json=ev(card2), headers=h).json()
        assert (r["result"], r["reason"], bal(w2)) == ("GRAY", "READER_OFF", 85000), r


def test_reader_rests_when_match_window_is_over():
    now = datetime.now(timezone.utc)
    with TestClient(app) as c:
        env, h = reader(c)
        user, wallet, _ = pax()
        scan = board(env, user, wallet, "APP,READER", mins=250)
        route = _route_of(scan)
        _suspend(route, now - timedelta(hours=4))
        assert _item(c, h, route)["accept_until"] is None
