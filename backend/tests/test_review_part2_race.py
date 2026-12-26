"""Lượt xuống ở đầu đọc và lượt lên POS qua API thật: đúng thứ tự, ngược thứ tự, cùng lúc."""
import time as T
import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from app.main import app
from tests.device_auth_helpers import exit_reader_signed_auth, generate_device_keypair
from tests.test_review_part2 import TAP, U, bal, ev, pax, q
from tests.test_be03_fixes import Pos
def route():
    rid, fg = U(), U()
    q("insert into fare_groups(id,name) values(:i,:n)", i=fg, n="G"+fg.hex[:6])
    q("insert into routes(id,network,ref,name) values(:i,'HCMC',:r,'P')", i=rid, r="Z"+rid.hex[:5])
    q("insert into route_versions(id,route_id,fare_group_id,fare_mode,valid_from,exit_methods) values(:i,:r,:f,'STOP_COUNT','2025-01-01','APP,READER')", i=U(), r=rid, f=fg)
    q("insert into fare_group_prices(id,fare_group_id,base_fare,valid_from) values(:i,:f,15000,'2025-01-01')", i=U(), f=fg)
    q("insert into fare_stop_bands(id,fare_group_id,from_stops,to_stops,fare,valid_from) values(:a,:f,1,5,7000,'2025-01-01'),(:b,:f,6,null,15000,'2025-01-01')", a=U(), b=U(), f=fg)
    for i in range(1, 11):
        st = U(); q("insert into stops(id,name,lat,lng) values(:i,:n,10.7,106.7)", i=st, n=f"S{i}") ; q("insert into route_stops(route_id,direction,seq,stop_id,valid_from) values(:r,'OUT',:s,:t,'2025-01-01')", s=i, t=st, r=rid)
    return rid
def setup(c):
    p = Pos(rid=route()); did, (priv, der, pub) = U(), generate_device_keypair()
    q("insert into devices(id,kind,status,company_id,name,public_key,enrolled_at,vehicle_plate) values(:i,'EXIT_READER','ACTIVE',:c,'R',:k,now(),:p)", i=did, c=p.comp, k=der, p=p.plate)
    h = {"Authorization": "Bearer "+exit_reader_signed_auth(c, priv, pub).json()["access_token"]}
    u, w, card = pax(); q("insert into wallet_transactions(id,wallet_id,type,amount,idempotency_key) values(:i,:w,'CASH_TOPUP',100000,:k)", i=U(), w=w, k=U().hex)
    return p, h, u, w, card
def boarding(p, card):
    return p.make(method="NFC", card_uid=card, stop_seq=1, stop_source="GPS", occurred_at=int(T.time()*1000)-1500)[1]
def test_order_exit_then_board_api():
    with TestClient(app) as c:
        p, h, u, w, card = setup(c); sg = boarding(p, card)
        r = c.post(TAP, json=ev(card, 3), headers=h).json(); a = p.send(sg)
        assert bal(w) == 93000, (r, a.text[:500], bal(w))
def test_order_board_then_exit_api():
    with TestClient(app) as c:
        p, h, u, w, card = setup(c); a = p.send(boarding(p, card)); r = c.post(TAP, json=ev(card, 3), headers=h).json()
        assert bal(w) == 93000, (r, a.text[:500], bal(w))
def test_race_board_vs_exit_api():
    with TestClient(app, raise_server_exceptions=False) as c:
        for i in range(12):
            p, h, u, w, card = setup(c); sg = boarding(p, card)
            with ThreadPoolExecutor(2) as x:
                a = x.submit(p.send, sg); T.sleep((i % 6)*0.004); b = x.submit(lambda: c.post(TAP, json=ev(card, 3), headers=h))
            assert (a.result().status_code, b.result().status_code, bal(w)) == (200, 200, 93000), (i, a.result().text[:300], b.result().text, bal(w))
