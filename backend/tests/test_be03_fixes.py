"""Ca thử cho các lỗi BE02, BE03 đã sửa: sự kiện POS, ca, phân ca, ví và app khách."""
from __future__ import annotations

import json
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

import test_ts01_be02_be03 as H
from app.core.database import get_app_engine
from app.main import app
from app.modules.fare_wallet.application.service import FareWalletService
from qr_helper import make_real_qr
from tests.vn_time import shift_start

client = TestClient(app, raise_server_exceptions=False)


def q(sql, **k):
    with get_app_engine().begin() as c:
        r = c.execute(text(sql), k); return r.fetchall() if r.returns_rows else None
def fund(uid, amt):
    with Session(get_app_engine()) as db:
        s=FareWalletService(db); w=s.repo.lock_wallet_by_user(uid)
        s.repo.insert_ledger_tx(wallet_id=w["id"],tx_type="TOPUP",amount=amt,idempotency_key=f"p:{uuid.uuid4()}"); db.commit()
def bal(uid):
    with Session(get_app_engine()) as db: return FareWalletService(db).get_wallet_snapshot(uid)
def pax(amt=0):
    uid,_,ph=H._create_user(role="PASSENGER",full_name="Khach Bi Mat")
    if amt: fund(uid,amt)
    return uid,ph

class Pos:
    def __init__(s, comp=None, rid=None, plate=None, open_=True):
        s.comp=comp or H._create_company("C"+uuid.uuid4().hex[:6]); s.rid=rid or H._create_route_with_two_prices()
        s.mgr=H._create_user(role="MANAGER",scope="COMPANY",company_id=s.comp)[1]
        s.it=H._create_user(role="IT",company_id=s.comp)[1]
        s.crew_id,s.crew,_=H._create_user(role="CREW",company_id=s.comp)
        s.hm={"Authorization":"Bearer "+H._login_admin(client,s.mgr)}
        s.plate=plate or "51B-"+uuid.uuid4().hex[:6]
        q(
            "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
            "VALUES (:id, :c, :p, 45, :bn, '2029-12-31', 'ACTIVE') "
            "ON CONFLICT (plate) DO UPDATE SET company_id = EXCLUDED.company_id, status = 'ACTIVE', badge_expires_on = '2029-12-31'",
            id=uuid.uuid4(), c=s.comp, p=s.plate, bn=f"PH-{s.plate}",
        )
        s.asg=s.assign().json()["id"]
        s.login()
        s.seq=0; s.prev=None; s.trip=str(uuid.uuid4())
        if open_:
            r=s.open(); assert r.status_code==200,r.text; s.shift=r.json()["id"]
            s.ev(kind="TRIP_START",direction="OUT")
    def login(s):
        t,s.key,s.priv,s.pub=H._prepare_and_login_pos(client,s.it,s.crew); s.h={"Authorization":"Bearer "+t}
    def assign(s, **o):
        n=datetime.now(timezone.utc)
        b=dict(user_id=str(s.crew_id),role="CREW",duty="ATTENDANT",pos_holder=True,route_id=str(s.rid),vehicle_plate=s.plate,start_at=shift_start(n,timedelta(minutes=5)).isoformat(),end_at=(n+timedelta(hours=1)).isoformat()); b.update(o)
        return client.post("/api/v1/admin/assignments",json=b,headers=s.hm)
    def open(s, asg=None, dt=None): return client.post("/api/v1/pos/shifts/open",json={"assignment_id":asg or s.asg,"device_time":int(time.time()*1000) if dt is None else dt},headers=s.h)
    def make(s, **o):
        s.seq+=1
        e=dict(event_id=str(uuid.uuid4()),seq=s.seq,shift_id=s.shift,trip_id=s.trip,occurred_at=int(time.time()*1000))
        if o.get("kind","SCAN")=="SCAN": e.update(kind="SCAN",tap="ON",lat=None,lng=None,stop_seq=None,stop_source=None,mode="ONLINE",pos_result=None)
        e.update(o); sg=H._make_signed_event(s.key,s.prev,e); s.prev=sg["hmac"]; return e,sg
    def send(s,*sg): return client.post("/api/v1/pos/events/sync",json={"events":list(sg)},headers=s.h)
    def ev(s,**o):
        e,sg=s.make(**o); r=s.send(sg); s.last=(e,sg); return r
    def qr(s,uid,**o): return s.ev(method="QR",qr=make_real_qr(uid),**o)
    def close(s,**o):
        b=dict(last_seq=s.seq,pending_count=0); b.update(o); return client.post(f"/api/v1/pos/shifts/{s.shift}/close",json=b,headers=s.h)
def ack(r): assert r.status_code==200,(r.status_code,r.text[:300]); return r.json()["acks"][0]

# ---------- Sự kiện POS ----------
def test_concurrent_same_event():
    p=Pos(); u,_=pax(50000); e,sg=p.make(method="QR",qr=make_real_qr(u))
    with ThreadPoolExecutor(8) as ex: rs=list(ex.map(lambda _:p.send(sg),range(8)))
    assert [r.status_code for r in rs]==[200]*8
    assert sorted(ack(r)["status"] for r in rs)==["ACCEPTED"]+["DUPLICATE"]*7
    assert bal(u)["balance"]==43000
def test_two_buses_same_wallet():
    a=Pos(); b=Pos(rid=a.rid); u,_=pax(10000)
    sa=a.make(method="QR",qr=make_real_qr(u))[1]; sb=b.make(method="QR",qr=make_real_qr(u))[1]
    with ThreadPoolExecutor(2) as ex: r=list(ex.map(lambda f:f(),[lambda:a.send(sa),lambda:b.send(sb)]))
    assert sorted(ack(x)["scan"]["result"] for x in r)==["GREEN","RED"]; assert bal(u)["balance"]==3000
def test_same_event_diff_content():
    p=Pos(); u,_=pax(50000); p.qr(u); e=dict(p.last[0]); e["method"]="CASH"; e["receipt_no"]="X"
    sg=H._make_signed_event(p.key,p.last[1]["prev_hmac"],e); a=ack(p.send(sg)); assert a["status"] in("DUPLICATE","REJECTED"); assert bal(u)["balance"]==43000
def test_event_id_of_other_device_no_leak():
    a,b=Pos(),Pos(); u,_=pax(50000); a.qr(u); eid=a.last[0]["event_id"]
    x=ack(b.ev(method="CASH",receipt_no="1",cash_amount=7000,event_id=eid)); assert x["status"]=="REJECTED",x
def test_same_seq_new_event():
    p=Pos(); p.ev(method="CASH",receipt_no="1",cash_amount=7000); p.seq-=1
    r=p.ev(method="CASH",receipt_no="2",cash_amount=7000); assert r.status_code<500,r.text; assert ack(r)["status"]=="REJECTED"
def test_bad_hmac():
    p=Pos(); u,_=pax(50000); e,sg=p.make(method="QR",qr=make_real_qr(u)); sg["hmac"]=sg["hmac"][:-4]+"AAA="
    a=ack(p.send(sg)); assert a["status"]=="REJECTED"; assert bal(u)["balance"]==50000
def test_chain_gap_flag():
    p=Pos(); p.seq+=3; p.ev(method="CASH",receipt_no="1",cash_amount=7000)
    assert p.close().status_code==200
    assert q("select suspicious from devices where id=(select device_id from shifts where id=:s)",s=p.shift)[0][0]
def test_trip_of_other_shift():
    a,b=Pos(),Pos(); b.trip=a.trip
    b.ev(method="CASH",receipt_no="9",cash_amount=7000)
    assert a.close().json()["cash_to_hand_in"]==0
def test_end_trip_of_other_shift():
    a,b=Pos(),Pos(); b.trip=a.trip; b.ev(kind="TRIP_END",incident=True,auto_closed=False)
    assert q("select ended_at,incident from trips where id=:t",t=a.trip)[0]==(None,False)
def test_other_shift_rejected():
    a,b=Pos(),Pos(); u,_=pax(50000); s=b.shift; b.shift=a.shift; x=ack(b.qr(u)); assert x["status"]=="REJECTED"; assert bal(u)["balance"]==50000
def test_scan_after_close():
    p=Pos(); assert p.close().status_code==200; u,_=pax(50000); x=ack(p.qr(u)); assert x["status"]=="REJECTED",x; assert bal(u)["balance"]==50000
@pytest.mark.parametrize("o",[dict(method="FOO"),dict(),dict(method="CCCD",cccd_hash="a",birth_year="x"),dict(method="CCCD",cccd_hash=None,birth_year=1950),dict(method="QR",qr="DEVQR:%s:1"%uuid.uuid4()),
  dict(method="CASH",receipt_no="1",mode="ZZ"),dict(method="MANUAL_FREE",manual_reason="ZZZ"),dict(method="CASH",receipt_no="1",occurred_at=10**18),dict(kind="TRIP_START",direction="XX"),dict(method="CASH",receipt_no="1",stop_seq="abc"),dict(method="CASH",receipt_no=None),dict(method="CASH",receipt_no="1",seq=10**30),dict(method="CASH",receipt_no="1",stop_source="ZZ")])
def test_bad_payload_no_500(o):
    p=Pos(); r=p.ev(**o); assert r.status_code<500,r.text
    if o.get("cccd_hash","")is None: assert r.status_code==422 or ack(r)["status"]=="REJECTED"
def test_payload_not_object():
    p=Pos(); pl="[1]"; r=p.send({"payload":pl,"prev_hmac":None,"hmac":"xx"}); assert r.status_code==422
def test_qr_unknown_user():
    p=Pos(); r=p.qr(uuid.uuid4()); assert ack(r)["scan"]["result"]=="RED"
@pytest.mark.parametrize("st",["LOCKED","DELETED"])
def test_qr_locked_user(st):
    p=Pos(); u,_=pax(50000); q("update users set status=:s where id=:u",s=st,u=u); assert ack(p.qr(u))["scan"]["result"]=="RED"
def test_qr_expired():
    p=Pos(); u,_=pax(50000); x=ack(p.ev(method="QR",qr=make_real_qr(u,issued_at_sec=int(time.time())-120))); assert x["scan"]["code"]=="QR_EXPIRED"
def test_companion_not_free_and_unpaid():
    p=Pos(); u,_=pax(50000); p.qr(u); r=p.ev(method="COMPANION",companion_of_id=p.last[0]["event_id"]); x=ack(r)
    assert not(x["scan"] and x["scan"]["result"]=="GREEN" and x["scan"]["fare_charged"] and bal(u)["balance"]==43000),x
def test_child_qr():
    p=Pos(); x=ack(p.ev(method="CHILD_QR",qr="garbage")); assert not(x["scan"] and x["scan"]["result"]=="GREEN"),x
def test_in_debt_blocks_qr_not_others():
    p=Pos(); u,_=pax(1000); assert ack(p.qr(u,mode="PENDING"))["scan"]["result"]=="GREEN"; assert bal(u)["debt_balance"]==6000 and bal(u)["balance"]==0
    p.trip=str(uuid.uuid4()); p.ev(kind="TRIP_START",direction="BACK"); assert ack(p.qr(u))["scan"]["code"]=="IN_DEBT"
    for o in (dict(method="CASH",receipt_no="1",cash_amount=7000),dict(method="CCCD",cccd_hash="h1",birth_year=1950),dict(method="MANUAL_FREE",manual_reason="UNDER_AGE")): assert ack(p.ev(**o))["scan"]["result"]=="GREEN"
def test_debt_paid_status_and_pending():
    p=Pos(); u,ph=pax(1000); p.qr(u,mode="PENDING"); t,_=H._login_passenger(client,ph); h={"Authorization":"Bearer "+t}
    assert client.get("/api/v1/passenger/trips",headers=h).json()["items"][0]["status"]=="DEBT"
    r=client.post("/api/v1/passenger/topup/orders",json={"amount":20000,"gateway":"MOMO"},headers={**h,"Idempotency-Key":uuid.uuid4().hex}); time.sleep(2.2)
    with ThreadPoolExecutor(5) as ex: o=list(ex.map(lambda _:client.get("/api/v1/passenger/topup/orders/"+r.json()["id"],headers=h).json()["status"],range(5)))
    assert o==["SUCCEEDED"]*5; b=bal(u); assert (b["balance"],b["debt_balance"])==(14000,0)
    assert client.get("/api/v1/passenger/trips",headers=h).json()["items"][0]["status"]=="DEBT_PAID"
def test_pending_mode_enough_money_shows_charged():
    p=Pos(); u,ph=pax(50000); p.qr(u,mode="PENDING"); t,_=H._login_passenger(client,ph)
    assert client.get("/api/v1/passenger/trips",headers={"Authorization":"Bearer "+t}).json()["items"][0]["status"]=="CHARGED"
def test_vehicle_transfer_flag():
    p=Pos(); p.ev(method="MANUAL_FREE",manual_reason="VEHICLE_TRANSFER"); assert q("select count(*) from review_flags where scan_log_id=:i or evidence::text like :l",i=p.last[0]["event_id"],l="%"+p.last[0]["event_id"]+"%")[0][0]==1
def test_low_balance():
    p=Pos(); u,ph=pax(7000); p.qr(u); t,_=H._login_passenger(client,ph); h=client.get("/api/v1/passenger/home",headers={"Authorization":"Bearer "+t}).json(); assert h["balance"]==0 and h["low_balance"],h
def test_direction_when_start_after_scan():
    p=Pos(); p.trip=str(uuid.uuid4()); p.ev(method="CASH",receipt_no="1"); p.ev(kind="TRIP_START",direction="BACK"); assert q("select direction from trips where id=:t",t=p.trip)[0][0]=="BACK"
def test_new_trip_closes_old():
    p=Pos(); o=p.trip; p.trip=str(uuid.uuid4()); p.ev(kind="TRIP_START",direction="BACK"); assert q("select ended_at from trips where id=:t",t=o)[0][0] is not None
def test_clock_skew():
    p=Pos(open_=False); r=p.open(dt=int(time.time()*1000)-3600_000); p.shift=r.json()["id"]; u,_=pax(50000)
    ack(p.qr(u,occurred_at=int(time.time()*1000)-3600_000)); s=q("select extract(epoch from now()-scanned_at) from scan_logs where id=:i",i=p.last[0]["event_id"])[0][0]; assert abs(s)<10
# ---------- Ca ----------
def test_open_bad_clock_no_500():
    p=Pos(open_=False); assert p.open(dt=0).status_code<500
def test_open_other_day():
    p=Pos(open_=False); n=datetime.now(timezone.utc); r=p.assign(start_at=(n+timedelta(days=2)).isoformat(),end_at=(n+timedelta(days=2,hours=5)).isoformat()); assert r.status_code==200
    assert p.open(asg=r.json()["id"]).status_code in(404,409)
def test_open_twice_concurrent():
    p=Pos(open_=False)
    with ThreadPoolExecutor(5) as ex: c=sorted(r.status_code for r in ex.map(lambda _:p.open(),range(5)))
    assert c==[200,409,409,409,409]
def test_close_with_missing_last_seq():
    p=Pos(); r=p.close(last_seq=p.seq+2); assert r.status_code==409 and r.json()["code"]=="SHIFT_EVENTS_PENDING",r.text
def test_close_from_other_device():
    p=Pos(); p.ev(method="CASH",receipt_no="1"); p.login(); assert p.close().status_code in(403,404,409)
def test_current_from_other_device():
    p=Pos(); p.login(); r=client.get("/api/v1/pos/shifts/current",headers=p.h).json(); assert r["shift"] is None
def fc(p,**o):
    b=dict(reason_code="DEVICE_LOST",note="mat may",confirm_recent_contact=True); b.update(o); return client.post(f"/api/v1/admin/shifts/{p.shift}/force-close",json=b,headers=p.hm)
def test_force_close_then_reopen():
    p=Pos(); assert fc(p).status_code==200; p.login(); r=client.get("/api/v1/pos/shifts/assignments",headers=p.h).json()["items"]
    if r: assert p.open(asg=r[0]["id"]).status_code==200
    else:
        r=p.assign(); assert r.status_code==200,("khong mo lai duoc",r.text); assert p.open(asg=r.json()["id"]).status_code==200
def test_force_close_other_company():
    a,b=Pos(),Pos(); a.hm=b.hm; assert fc(a).status_code==404
def test_force_close_blank_note():
    p=Pos(); assert fc(p,note="   ").json()["code"]=="REASON_REQUIRED"; r=fc(p,note=""); assert r.json()["code"]=="REASON_REQUIRED",r.text
def test_no_cash_leak_admin():
    p=Pos(); p.ev(method="CASH",receipt_no="1"); s=json.dumps(client.get("/api/v1/admin/assignments",headers=p.hm).json())+fc(p).text
    for k in("cash","count","expected"): assert k not in s.replace("counter_location","")
def test_cash_sum():
    p=Pos()
    for i in range(3): p.ev(method="CASH",receipt_no=str(i),cash_amount=1)
    j=p.close().json(); assert j["cash_to_hand_in"]==21000 and j["counts"]["CASH"]==3
# ---------- Phân ca ----------
def test_assign_missing_route():
    p=Pos(open_=False); n=datetime.now(timezone.utc)+timedelta(days=1); k=dict(start_at=n.isoformat(),end_at=(n+timedelta(hours=2)).isoformat())
    r=p.assign(route_id=str(uuid.uuid4()),**k); assert r.status_code==404,r.text
def test_assign_crew_without_route():
    p=Pos(open_=False); n=datetime.now(timezone.utc)+timedelta(days=1); r=p.assign(route_id=None,vehicle_plate=None,start_at=n.isoformat(),end_at=(n+timedelta(hours=2)).isoformat()); assert r.status_code==422,r.text
def test_assign_wrong_role():
    p=Pos(open_=False); uid=H._create_user(role="CASHIER",company_id=p.comp)[0]; r=p.assign(user_id=str(uid),pos_holder=False); assert r.status_code>=400,r.text
def test_assign_concurrent():
    p=Pos(open_=False); n=datetime.now(timezone.utc)+timedelta(days=1); k=dict(start_at=n.isoformat(),end_at=(n+timedelta(hours=2)).isoformat(),pos_holder=False)
    with ThreadPoolExecutor(5) as ex: c=sorted(r.status_code for r in ex.map(lambda _:p.assign(**k),range(5)))
    assert c==[200,409,409,409,409]
def test_assign_cross_company():
    a,b=Pos(open_=False),Pos(open_=False); assert a.assign(user_id=str(b.crew_id)).status_code==404
    assert client.post(f"/api/v1/admin/assignments/{a.asg}/cancel",headers=b.hm).status_code==404
    assert a.asg not in client.get("/api/v1/admin/assignments",headers=b.hm).text
# ---------- Ví và app khách ----------
def test_topup_huge():
    u,ph=pax(); t,_=H._login_passenger(client,ph); h={"Authorization":"Bearer "+t}
    for a in(10**12,2**31,-5,0): r=client.post("/api/v1/passenger/topup/orders",json={"amount":a,"gateway":"MOMO"},headers={**h,"Idempotency-Key":uuid.uuid4().hex}); assert r.status_code==400 and r.json()["code"]=="INVALID_AMOUNT",(a,r.text)
def test_topup_concurrent_same_key():
    u,ph=pax(); t,_=H._login_passenger(client,ph); h={"Authorization":"Bearer "+t,"Idempotency-Key":"k"}
    with ThreadPoolExecutor(6) as ex: r=list(ex.map(lambda _:client.post("/api/v1/passenger/topup/orders",json={"amount":20000,"gateway":"MOMO"},headers=h),range(6)))
    assert sorted(x.status_code for x in r)==[200]*5+[201]; assert len({x.json()["id"] for x in r})==1
def test_topup_other_user():
    u,ph=pax(); t,_=H._login_passenger(client,ph); r=client.post("/api/v1/passenger/topup/orders",json={"amount":20000,"gateway":"MOMO"},headers={"Authorization":"Bearer "+t,"Idempotency-Key":"k"})
    t2,_=H._login_passenger(client,pax()[1]); assert client.get("/api/v1/passenger/topup/orders/"+r.json()["id"],headers={"Authorization":"Bearer "+t2}).status_code==404
def test_topup_and_scan_concurrent():
    p=Pos(); u,ph=pax(7000); t,_=H._login_passenger(client,ph); h={"Authorization":"Bearer "+t}
    ids=[client.post("/api/v1/passenger/topup/orders",json={"amount":10000,"gateway":"MOMO"},headers={**h,"Idempotency-Key":uuid.uuid4().hex}).json()["id"] for _ in range(4)]; time.sleep(2.2)
    e,sg=p.make(method="QR",qr=make_real_qr(u))
    fs=[lambda i=i:client.get("/api/v1/passenger/topup/orders/"+i,headers=h) for i in ids*2]+[lambda:p.send(sg)]
    with ThreadPoolExecutor(9) as ex: rs=list(ex.map(lambda f:f(),fs))
    assert all(r.status_code==200 for r in rs),[r.text for r in rs]; assert bal(u)["balance"]==40000
def test_same_card_debt_race():
    a=Pos(); b=Pos(rid=a.rid); u,_=pax(0); sa=a.make(method="QR",qr=make_real_qr(u),mode="PENDING")[1]; sb=b.make(method="QR",qr=make_real_qr(u),mode="PENDING")[1]
    with ThreadPoolExecutor(2) as ex: r=list(ex.map(lambda f:f(),[lambda:a.send(sa),lambda:b.send(sb)]))
    assert bal(u)["debt_balance"]==14000; assert q("select count(*) from blacklist where target_id=:u and removed_at is null",u=u)[0][0]==1
def test_pos_no_leak():
    p=Pos(); u,ph=pax(50000); rs=[p.qr(u),client.get("/api/v1/pos/shifts/current",headers=p.h)]; x="".join(r.text for r in rs)
    # So từng giá trị của từng trường (không tìm chuỗi con: "50000" có thể nằm trong phần micro giây của giờ)
    def walk(v,k=""):
        if isinstance(v,dict): return [kv for kk,vv in v.items() for kv in walk(vv,kk)]
        if isinstance(v,list): return [kv for vv in v for kv in walk(vv,k)]
        return [(k,v)]
    kv=[i for r in rs for i in walk(r.json())]
    assert not [(k,v) for k,v in kv if "balance" in k.lower() or "debt" in k.lower() or str(v) in ("50000","43000","50,000","43,000")],kv
    assert ph not in x and "Khach" not in x
def test_devqr_only_dev(monkeypatch):
    from app.core.config import get_settings
    p=Pos(); u,_=pax(50000)
    # DEVQR bị từ chối ở cả dev và production (FE05)
    assert ack(p.ev(method="QR", qr=f"DEVQR:{u}:{int(time.time())}"))["scan"]["code"]=="QR_INVALID"
    monkeypatch.setattr(get_settings(),"app_env","production")
    assert ack(p.ev(method="QR", qr=f"DEVQR:{u}:{int(time.time())}"))["scan"]["code"]=="QR_INVALID"


# ---------- Bổ sung ----------
def _pax_headers(phone):
    token, _ = H._login_passenger(client, phone)
    return {"Authorization": "Bearer " + token}


def test_rejected_event_advances_chain_and_replays_code():
    p = Pos()
    x = ack(p.ev(kind="TRIP_END", trip_id=str(uuid.uuid4())))
    assert (x["status"], x["reject_code"]) == ("REJECTED", "TRIP_NOT_FOUND")
    again = ack(p.send(p.last[1]))
    assert (again["status"], again["reject_code"], again["scan"]) == ("DUPLICATE", "TRIP_NOT_FOUND", None)
    assert ack(p.ev(method="CASH", receipt_no="1"))["status"] == "ACCEPTED"
    assert q("select suspicious from devices where id=(select device_id from shifts where id=:s)", s=p.shift)[0][0] is False


def test_rejected_without_shift_keeps_chain():
    p = Pos()
    shift, p.shift = p.shift, str(uuid.uuid4())
    assert ack(p.ev(method="CASH", receipt_no="1"))["reject_code"] == "SHIFT_NOT_FOUND"
    assert ack(p.send(p.last[1]))["reject_code"] == "SHIFT_NOT_FOUND"
    p.shift = shift
    assert ack(p.ev(method="CASH", receipt_no="2"))["status"] == "ACCEPTED"
    assert q("select suspicious from devices where id=(select device_id from shifts where id=:s)", s=p.shift)[0][0] is False


def test_bad_event_does_not_block_batch():
    p = Pos()
    bad = p.make(method="FOO")[1]
    good = p.make(method="CASH", receipt_no="1")[1]
    acks = p.send(bad, good).json()["acks"]
    assert [a["status"] for a in acks] == ["REJECTED", "ACCEPTED"]
    assert acks[0]["reject_code"] == "EVENT_PAYLOAD_INVALID"


@pytest.mark.parametrize("o", [
    dict(method="CASH", receipt_no="a\u0000b"),
    dict(method="CASH", receipt_no="1", occurred_at=int(datetime(2021, 1, 1, tzinfo=timezone.utc).timestamp() * 1000)),
])
def test_unstorable_values_no_500(o):
    p = Pos()
    assert ack(p.ev(**o))["status"] == "REJECTED"


def test_vehicle_transfer_after_incident_not_flagged():
    p = Pos()
    p.ev(kind="TRIP_END", incident=True, auto_closed=False)
    p.trip = str(uuid.uuid4())
    p.ev(kind="TRIP_START", direction="OUT")
    assert ack(p.ev(method="MANUAL_FREE", manual_reason="VEHICLE_TRANSFER"))["status"] == "ACCEPTED"
    assert q("select count(*) from review_flags where scan_log_id=:i", i=p.last[0]["event_id"])[0][0] == 0


def test_assign_cashier_without_counter():
    p = Pos(open_=False)
    uid = H._create_user(role="CASHIER", company_id=p.comp)[0]
    r = p.assign(user_id=str(uid), role="CASHIER", duty=None, pos_holder=False, route_id=None, vehicle_plate=None)
    assert r.status_code == 422, r.text


def test_home_settles_due_orders_and_hides_expired_concession():
    uid, phone = pax()
    q("update users set concession='STUDENT', concession_until=current_date-1 where id=:u", u=uid)
    h = _pax_headers(phone)
    r = client.post("/api/v1/passenger/topup/orders", json={"amount": 20000, "gateway": "MOMO"},
                    headers={**h, "Idempotency-Key": uuid.uuid4().hex})
    assert r.status_code == 201
    time.sleep(2.2)
    home = client.get("/api/v1/passenger/home", headers=h).json()
    assert home["balance"] == 20000 and home["concession_label"] is None


def test_transactions_settle_due_orders():
    _, phone = pax()
    h = _pax_headers(phone)
    client.post("/api/v1/passenger/topup/orders", json={"amount": 20000, "gateway": "MOMO"},
                headers={**h, "Idempotency-Key": uuid.uuid4().hex})
    time.sleep(2.2)
    items = client.get("/api/v1/passenger/wallet/transactions", headers=h).json()["items"]
    assert [i["type"] for i in items] == ["TOPUP"]


def test_assign_crew_without_plate():
    p = Pos(open_=False)
    n = datetime.now(timezone.utc) + timedelta(days=1)
    r = p.assign(vehicle_plate="  ", start_at=n.isoformat(), end_at=(n + timedelta(hours=2)).isoformat())
    assert r.status_code == 422, r.text


def test_login_returns_chain_to_resume():
    p = Pos()
    p.ev(method="CASH", receipt_no="1")
    ch = client.post("/api/v1/pos/devices/challenge", json={"public_key": p.pub}).json()
    proof = {"public_key": p.pub, "challenge_id": ch["challenge_id"], "signature": H._sign_nonce(p.priv, ch["nonce"])}
    r = client.post("/api/v1/pos/auth/login", json={"username": p.crew, "password": "TestPass@123", "device": proof})
    assert r.json()["event_chain"] == {"last_seq": p.seq, "last_hmac": p.prev}
