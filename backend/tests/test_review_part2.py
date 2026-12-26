"""Kiểm lại review vòng 2: đầu đọc cửa ra, máy quầy, OTP quầy, đơn vị vận tải, điều độ."""
import uuid, base64, hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone, time
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.database import get_app_engine
from app.core.crypto import encrypt_secret_key
from app.core.security import DataScope, RoleGrant, hash_password
from app.main import app
from tests.test_review_part1_counter import _setup_env, _login_and_open, _otp_verify
from tests.test_dot9_be11_exit_reader import _seed_reader_env, _login_it
from tests.device_auth_helpers import *
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from app.modules.pos_ops.application.exit_reader_service import ExitReaderService
from app.modules.identity.application.be10_service import Be10Service, run_company_jobs
from app.modules.scheduling.application.be09_service import Be09Service
from app.modules.scheduling.domain.be09_models import GenerateShiftsBody, CreateTimetableBody
from app.modules.pos_ops.domain.hmac_chain import compute_exit_event_hmac_hex, exit_event_payload
U = lambda: uuid.uuid4()
NOW = lambda: datetime.now(timezone.utc)
def q(sql, **p):
    with get_app_engine().begin() as c:
        r = c.execute(text(sql), p); return r.all() if r.returns_rows else None
def K(h): return {**h, "Idempotency-Key": U().hex}
def reader(c):
    e = _seed_reader_env(); t = _login_it(c, e["it_user"], e["it_pw"])
    assert c.put(f"/api/v1/admin/devices/{e['r1']}/assign-vehicle", json={"vehicle_plate": e["plate"]}, headers={"Authorization": "Bearer "+t}).status_code == 200
    return e, {"Authorization": "Bearer "+exit_reader_signed_auth(c, e["p1"], e["pub1"]).json()["access_token"]}
def pax():
    u, w, uid = U(), U(), "N-"+U().hex[:8]
    q("insert into users(id,phone,status) values(:i,:p,'ACTIVE')", i=u, p=f"090{u.int%10**7:07d}")
    q("insert into wallets(id,user_id,debt_balance) values(:i,:u,0)", i=w, u=u)
    q("insert into physical_cards(id,uid,owner_user_id,card_type,deposit_amount,status) values(:i,:c,:u,'STANDARD',20000,'ACTIVE')", i=U(), c=uid, u=u)
    return u, w, uid
def board(e, u, w, em="APP,READER", mins=40):
    rid, sh, tr, sid, fg, sa, d = (U() for _ in range(7)); n = NOW()
    q("insert into fare_groups(id,name) values(:i,:n)", i=fg, n="G"+fg.hex[:6])
    q("insert into routes(id,network,ref,name) values(:i,'HCMC',:r,'P')", i=rid, r="R"+rid.hex[:5])
    q("insert into route_versions(id,route_id,fare_group_id,fare_mode,valid_from) values(:i,:r,:f,'STOP_COUNT','2025-01-01')", i=U(), r=rid, f=fg)
    q("insert into fare_group_prices(id,fare_group_id,base_fare,valid_from) values(:i,:f,15000,'2025-01-01')", i=U(), f=fg)
    q("insert into fare_stop_bands(id,fare_group_id,from_stops,to_stops,fare,valid_from) values(:a,:f,1,5,7000,'2025-01-01'),(:b,:f,6,null,15000,'2025-01-01')", a=U(), b=U(), f=fg)
    q("insert into devices(id,kind,status,company_id,name,public_key,enrolled_at) values(:i,'POS','ACTIVE',:c,'p',:k,now())", i=d, c=e["comp_id"], k=d.bytes)
    q("insert into shift_assignments(id,user_id,route_id,company_id,vehicle_plate,work_date,role,duty,pos_holder,start_at,end_at,status) values(:i,:u,:r,:c,:p,:d,'CREW','ATTENDANT',true,:s,:e,'OPEN')", i=sa, u=u, r=rid, c=e["comp_id"], p=e["plate"], d=n.date(), s=n-timedelta(hours=1), e=n+timedelta(hours=5))
    q("insert into shifts(id,device_id,user_id,company_id,route_id,vehicle_plate,status,opened_at,role,shift_assignment_id) values(:i,:d,:u,:c,:r,:p,'OPEN',:s,'CREW',:sa)", i=sh, d=d, u=u, c=e["comp_id"], r=rid, p=e["plate"], s=n-timedelta(hours=1), sa=sa)
    q("insert into trips(id,shift_id,direction,started_at) values(:i,:s,'OUT',:t)", i=tr, s=sh, t=n-timedelta(minutes=50))
    q("insert into scan_logs(id,trip_id,tap,method,user_id,vehicle_plate,scanned_at,mode,pos_result,fare_charged,fare_rule_applied,device_id,stop_seq,exit_methods) values(:i,:t,'ON','NFC',:u,:p,:s,'ONLINE','GREEN',15000,'MAX_BAND',:d,1,:em)", i=sid, t=tr, u=u, p=e["plate"], s=n-timedelta(minutes=mins), d=d, em=em)
    q("insert into wallet_transactions(id,wallet_id,type,amount,scan_log_id,idempotency_key) values(:a,:w,'CASH_TOPUP',100000,null,:k1),(:b,:w,'FARE',-15000,:s,:k2)", a=U(), b=U(), w=w, s=sid, k1=U().hex, k2=U().hex)
    return sid
def ev(card, stop=3, at=None, **k):
    return {"event_id": str(U()), "method": "NFC", "card_uid": card, "stop_seq": stop, "scanned_at": (at or NOW()).isoformat(), **k}
def bal(w):
    with Session(get_app_engine()) as db: return FareWalletRepository(db).compute_balance(w)
def rec(u):
    with Session(get_app_engine()) as db: ExitReaderService(db).reconcile_pending_exit_taps(u); db.commit()
TAP, SYNC = "/api/v1/pos/exit-reader/tap", "/api/v1/pos/exit-reader/sync"

def test_00_happy_path_refund():
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); board(e, u, w)
        r = c.post(TAP, json=ev(card), headers=h).json(); assert r["refund_amount"] == 8000 and bal(w) == 93000, r
def test_01_reconcile_respects_reader_off():
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); c.post(TAP, json=ev(card), headers=h); board(e, u, w, "APP"); rec(u)
        assert bal(w) == 85000, bal(w)
def test_02_reconcile_two_pending_one_boarding():
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax()
        for st, mi in ((8, 25), (3, 1)):
            q("insert into scan_logs(id,device_id,tap,vehicle_plate,stop_seq,method,user_id,scanned_at,mode,pos_result) values(:i,:d,'OFF',:p,:s,'NFC',:u,:t,'PENDING','GREEN')", i=U(), d=e["r1"], p=e["plate"], s=st, u=u, t=NOW()-timedelta(minutes=mi))
        s = board(e, u, w); rec(u)
        n = q("select count(*) from scan_logs where matched_on_id=:s and tap='OFF'", s=s)[0][0]; assert n == 1, (n, bal(w))
def test_03_terminate_after_reconcile():
    q("update transport_companies set status='SUSPENDED' where status='ACTIVE'")
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); c.post(TAP, json=ev(card), headers=h); board(e, u, w); rec(u)
        q("update shifts set status='RECONCILED' where company_id=:c", c=e["comp_id"])
        q("delete from contract_routes where contract_id in (select id from company_contracts where company_id=:c)", c=e["comp_id"])
        with Session(get_app_engine()) as db: Be10Service(db).validate_company_change(f"company:{e['comp_id']}:terminate", {"reason": "x"})
def test_04_sync_low_seq_new_event_without_hmac():
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); board(e, u, w)
        q("update devices set hmac_key_enc=:k,last_seq=5,last_hmac=:l where id=:i", k=encrypt_secret_key(base64.b64encode(b"k"*32).decode()), l=b"x"*32, i=e["r1"])
        r = c.post(SYNC, json={"events": [ev(card, device_seq=2, hmac_hex="00")]}, headers=h); assert bal(w) == 85000, (r.status_code, r.text[:200])
def test_05_sync_without_key_accepted():
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); board(e, u, w)
        r = c.post(SYNC, json={"events": [ev(card)]}, headers=h); assert bal(w) == 85000, (r.status_code, r.text[:200])
def test_06_concurrent_same_event():
    with TestClient(app, raise_server_exceptions=False) as c:
        for _ in range(4):
            e, h = reader(c); u, w, card = pax(); board(e, u, w); b = ev(card)
            with ThreadPoolExecutor(6) as p: st = [x.status_code for x in p.map(lambda _: c.post(TAP, json=b, headers=h), range(6))]
            assert set(st) == {200} and bal(w) == 93000, (st, bal(w))
def test_07_concurrent_diff_events_one_match():
    with TestClient(app, raise_server_exceptions=False) as c:
        for _ in range(4):
            e, h = reader(c); u, w, card = pax(); s = board(e, u, w)
            with ThreadPoolExecutor(6) as p: list(p.map(lambda i: c.post(TAP, json=ev(card, 3+i), headers=h), range(6)))
            n = q("select count(*) from scan_logs where matched_on_id=:s and tap='OFF'", s=s)[0][0]; assert n == 1, (n, bal(w))
def test_08_new_counter_device_needs_shift_today():
    e = _setup_env(assign_cashier=False); p, d, pub = generate_device_keypair()
    with TestClient(app) as c:
        r = counter_signed_login(c, e["uname"], e["pw"], p, pub); n = q("select count(*) from devices where public_key=:k", k=d)[0][0]
        assert n == 0, (r.status_code, r.text[:200])
def test_09_expired_pending_counter_not_stuck():
    e = _setup_env(); p, d, pub = generate_device_keypair()
    with TestClient(app) as c:
        counter_signed_login(c, e["uname"], e["pw"], p, pub)
        q("update devices set enrollment_expires_at=now()-interval '1 hour' where public_key=:k", k=d)
        counter_signed_login(c, e["uname"], e["pw"], p, pub)
        assert q("select enrollment_expires_at>now() from devices where public_key=:k", k=d)[0][0]
def test_10_issue_otp_single_use():
    e = _setup_env()
    with TestClient(app) as c:
        h = _login_and_open(c, e); o = _otp_verify(c, h, e["p_pax"], "CARD_ISSUE")
        s = [c.post("/api/v1/counter/cards/issue", json={"phone": e["p_pax"], "otp_challenge_id": o, "card_uid": "I-"+U().hex[:8]}, headers=K(h)).status_code for _ in range(2)]
        assert s[0] == 201 and s[1] >= 400, s
def test_11_report_lost_wrong_purpose():
    e = _setup_env()
    with TestClient(app) as c:
        h = _login_and_open(c, e); cid = U()
        q("insert into physical_cards(id,uid,owner_user_id,card_type,deposit_amount,status) values(:i,:c,:u,'STANDARD',20000,'ACTIVE')", i=cid, c="L-"+cid.hex[:8], u=e["pax_id"])
        o = _otp_verify(c, h, e["p_pax"], "LOOKUP"); r = c.post(f"/api/v1/counter/cards/{cid}/report-lost", json={"otp_challenge_id": o}, headers=h)
        assert r.status_code == 400, r.text[:200]
def test_12_center_manager_contract_reminder():
    m, co = U(), U()
    q("insert into users(id,phone,username,full_name,status) values(:i,:p,:n,'C','ACTIVE')", i=m, p=f"089{m.int%10**7:07d}", n="c"+m.hex[:8]); q("insert into user_roles(user_id,role,scope) values(:i,'MANAGER','CENTER_OPS')", i=m)
    q("insert into transport_companies(id,name,business_code,address,legal_representative,license_no,license_issued_at,license_issuer,license_document_url,status) values(:i,:n,:b,'a','b',:l,'2025-01-01','c','d','ACTIVE')", i=co, n="X"+co.hex[:5], b=co.hex[:10], l=co.hex[:9])
    q("insert into company_contracts(id,company_id,contract_no,award_type,decision_no,starts_on,ends_on) values(:i,:c,:n,'TENDER','q','2025-01-01',:e)", i=U(), c=co, n=co.hex[:9], e=date.today()+timedelta(days=60))
    run_company_jobs(); assert q("select count(*) from notifications where user_id=:u and kind='CONTRACT_EXPIRING'", u=m)[0][0] >= 1
def test_13_overnight_trips_not_overlapping():
    e = _seed_reader_env(); r, m = U(), q("select id from users where company_id=:c limit 1", c=e["comp_id"])[0][0]; wd = date(2027, 3, 3)
    q("insert into routes(id,network,ref,name,company_id) values(:i,'HCMC',:f,'P',:c)", i=r, f="N"+r.hex[:5], c=e["comp_id"])
    mk = lambda role, sc, g: DataScope(user_id=m, session_id=U(), client="admin", company_id=e["comp_id"], roles=(RoleGrant(role=role, scope=sc),), device_id=None, global_access=g)
    with Session(get_app_engine()) as db:
        s = Be09Service(db); s.create_timetable(mk("MANAGER", "CENTER_OPS", True), CreateTimetableBody(route_id=r, direction="OUT", day_type="WEEKDAY", mode="LIST", departure_times=["23:20", "23:40"], duration_min=45, valid_from=date(2027, 1, 1)))
        g = s.generate_shifts_from_timetable(mk("MANAGER", "COMPANY", False), GenerateShiftsBody(route_id=r, work_date=wd, num_vehicles=1, vehicle_plates=[e["plate"]]))
    assert g["items"][0]["planned_trip_count"] == 1, g
def test_14_old_deposit_and_bruteforce():
    e = _setup_env()
    with TestClient(app) as c:
        h = _login_and_open(c, e); o = _otp_verify(c, h, e["p_pax"], "CARD_ISSUE")
        c.post("/api/v1/counter/cards/issue", json={"phone": e["p_pax"], "otp_challenge_id": o, "card_uid": "D-"+U().hex[:8]}, headers=K(h))
        assert bal(q("select id from wallets where user_id=:u", u=e["pax_id"])[0][0]) == 0
        r = c.post("/api/v1/counter/customers/otp/request", json={"phone": e["p_pax"], "purpose": "LOOKUP"}, headers=h).json(); bad = "000000" if r["dev_otp"] != "000000" else "111111"
        assert 429 in [c.post("/api/v1/counter/customers/otp/verify", json={"challenge_id": r["challenge_id"], "otp_code": bad}, headers=h).status_code for _ in range(8)]
def test_15_bad_event_does_not_drop_good_ones():
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); board(e, u, w); key = b"k"*32
        q("update devices set hmac_key_enc=:k,last_seq=0,last_hmac=null where id=:i", k=encrypt_secret_key(base64.b64encode(key).decode()), i=e["r1"])
        import hmac as H
        at = NOW(); ms = (at - datetime(1970, 1, 1, tzinfo=timezone.utc)) // timedelta(milliseconds=1)
        a = ev(card, device_seq=1, at=at); a["hmac_hex"] = H.new(key, f"{a['event_id']}|1|NFC|{card}||3|{ms}||".encode(), hashlib.sha256).hexdigest()
        r = c.post(SYNC, json={"events": [a, ev(card, 4, device_seq=2, prev_hmac_hex=a["hmac_hex"], hmac_hex="00")]}, headers=h)
        assert bal(w) == 93000, (r.status_code, r.text[:200])

def test_16_all_exit_methods_off_at_boarding():
    # POS ghi exit_methods = NULL khi luc len xe khong cach nao bat
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); board(e, u, w, None); c.post(TAP, json=ev(card), headers=h); assert bal(w) == 85000, bal(w)
def test_17_online_tap_uses_server_time():
    with TestClient(app) as c:
        e, h = reader(c); u, w, card = pax(); b = ev(card, 3, NOW()-timedelta(hours=3)); c.post(TAP, json=b, headers=h)
        t = q("select scanned_at from scan_logs where id=:i", i=b["event_id"]); assert t and abs((NOW()-t[0][0]).total_seconds()) < 120, t


def test_18_it_prepares_reader_then_sync_accepted():
    e = _seed_reader_env(); priv, der, pub = generate_device_keypair()
    def pos_login(c, **extra):
        ch = c.post("/api/v1/pos/devices/challenge", json={"public_key": pub}).json()
        proof = {"public_key": pub, "challenge_id": ch["challenge_id"], "signature": sign_nonce(priv, ch["nonce"])}
        return c.post("/api/v1/pos/auth/login", json={"username": e["it_user"], "password": e["it_pw"], "device": proof, **extra})
    with TestClient(app) as c:
        need = pos_login(c, device_kind="EXIT_READER")
        assert need.status_code == 422 and need.json()["code"] == "VEHICLE_REQUIRED" and {"plate": e["plate"], "has_exit_reader": False} in need.json()["vehicles"], need.text
        r = pos_login(c, device_kind="EXIT_READER", vehicle_plate=e["plate"], device_name="Cua sau")
        assert r.status_code == 200 and r.json()["device_status"] == "PREPARED" and "access_token" not in r.json(), r.text
        auth = exit_reader_signed_auth(c, priv, pub).json()
        h = {"Authorization": "Bearer " + auth["access_token"]}; key = base64.b64decode(auth["hmac_key"])
        assert auth["device"]["certificate"] and auth["device"]["vehicle_plate"] == e["plate"]
        u, w, card = pax(); board(e, u, w)
        at = NOW(); eid = str(U())
        p = exit_event_payload(event_id=eid, device_seq=1, method="NFC", card_uid=card, qr_token=None, stop_seq=3, scanned_at=at, lat=10.5, lng=106.7)
        body = {"event_id": eid, "method": "NFC", "card_uid": card, "stop_seq": 3, "scanned_at": at.isoformat(), "lat": 10.5, "lng": 106.7,
                "device_seq": 1, "hmac_hex": compute_exit_event_hmac_hex(key, None, p)}
        tampered = c.post(SYNC, json={"events": [{**body, "lat": 10.6}]}, headers=h).json()["results"][0]
        assert tampered["status"] == "REJECTED" and bal(w) == 85000, tampered
        ok = c.post(SYNC, json={"events": [{"event_id": "x"}, body]}, headers=h).json()["results"]
        assert [x["status"] for x in ok] == ["REJECTED", "ACCEPTED"] and bal(w) == 93000, ok
        assert c.post(SYNC, json={"events": [body]}, headers=h).json()["results"][0]["status"] == "DUPLICATE" and bal(w) == 93000

def test_19_it_prepares_counter_and_replace_replay():
    e = _setup_env(); it, pw = U(), "It@123456"; uname = "it_q_" + it.hex[:8]
    q("insert into users(id,phone,username,full_name,password_hash,status,company_id) values(:i,:p,:n,'IT',:h,'ACTIVE',:c)", i=it, p=f"088{it.int%10**7:07d}", n=uname, h=hash_password(pw), c=e["comp_id"])
    q("insert into user_roles(user_id,role,scope) values(:i,'IT',NULL)", i=it)
    priv, der, pub = generate_device_keypair()
    with TestClient(app) as c:
        r = counter_signed_login(c, uname, pw, priv, pub, device_name="Quay 2")
        assert r.status_code == 200 and r.json()["device_status"] == "PREPARED" and "access_token" not in r.json(), r.text
        r = counter_signed_login(c, e["uname"], e["pw"], priv, pub).json()
        assert r["access_token"] and r["device"]["certificate"] and r["hmac_key"], r
        h = _login_and_open(c, e); cid = U()
        q("insert into physical_cards(id,uid,owner_user_id,card_type,deposit_amount,status) values(:i,:c,:u,'STANDARD',20000,'ACTIVE')", i=cid, c="F-" + cid.hex[:8], u=e["pax_id"])
        o = _otp_verify(c, h, e["p_pax"], "REPLACE_CARD"); key = K(h)
        body = {"new_card_uid": "G-" + cid.hex[:8], "otp_challenge_id": o, "reason": "chip hong"}
        a, b = (c.post(f"/api/v1/counter/cards/{cid}/replace", json=body, headers=key) for _ in range(2))
        assert a.status_code == 200 and b.status_code == 200 and a.json()["new_card_id"] == b.json()["new_card_id"], (a.text, b.text)
        other = c.post(f"/api/v1/counter/cards/{a.json()['new_card_id']}/replace", json={**body, "new_card_uid": "H-" + cid.hex[:8]}, headers=K(h))
        assert other.status_code == 400 and other.json()["code"] == "OTP_USED", other.text
