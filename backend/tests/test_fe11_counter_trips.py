"""Khiếu nại ở quầy: chuyến hiện số khách thực trả, không phải giá lúc lên xe."""
import uuid

from fastapi.testclient import TestClient

from app.main import app
from tests.test_review_part1_counter import _login_and_open, _setup_env
from tests.test_review_part2 import U, board, pax, q


def test_recent_trips_show_paid_fare_after_exit_refund():
    env = _setup_env()
    user, wallet, card = pax()
    ride = {"comp_id": env["comp_id"], "plate": f"51B-{uuid.uuid4().hex[:6]}"}
    scan = board(ride, user, wallet)
    exit_id = U()
    q(
        "insert into scan_logs(id,tap,method,user_id,vehicle_plate,scanned_at,mode,pos_result,stop_seq,matched_on_id,device_id) "
        "select :i,'OFF','NFC',:u,:p,now(),'ONLINE','GREEN',4,:s,device_id from scan_logs where id=:s",
        i=exit_id, u=user, p=ride["plate"], s=scan,
    )
    q(
        "insert into wallet_transactions(id,wallet_id,type,amount,scan_log_id,idempotency_key) "
        "values(:i,:w,'FARE_ADJUST_REFUND',8000,:s,:k)",
        i=U(), w=wallet, s=exit_id, k=U().hex,
    )
    with TestClient(app) as c:
        h = _login_and_open(c, env)
        r = c.post("/api/v1/counter/customers/lookup", json={"reason": "COMPLAINT", "card_uid": card}, headers=h)
        assert r.status_code == 200, r.text
        trip = r.json()["recent_trips"][0]
        assert (trip["fare_paid"], trip["fare_charged"]) == (7000, 15000), trip
        assert (trip["board_stop_seq"], trip["exit_stop_seq"]) == (1, 4), trip
