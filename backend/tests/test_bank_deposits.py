"""Nộp ngân hàng: một ca một lần, chỉ thêm, chỉ tiền đang ở tay đơn vị."""

import base64
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from app.core.database import get_app_engine
from app.main import create_app
from tests.test_dot8_be09 import _mk_company, _mk_user
from tests.test_it_support_actions import _sql
from tests.test_service_feedback import _headers

client = TestClient(create_app())
URL = "/api/v1/admin/bank-deposits"
PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 32).decode()


def _shift(cid, user, *, cash=100_000, status="RECONCILED", received_by=None, into=None) -> uuid.UUID:
    sid, aid, did = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    _sql(
        "INSERT INTO devices (id, kind, name, status, company_id, public_key) VALUES (:id, 'POS', 'D', 'ACTIVE', :c, :k)",
        id=did, c=cid, k=did.bytes,
    )
    _sql(
        "INSERT INTO shift_assignments (id, user_id, company_id, work_date, role, pos_holder, start_at, end_at, status,"
        " vehicle_plate, duty)"
        " VALUES (:id, :u, :c, CURRENT_DATE, 'CASHIER', FALSE, now() - interval '3 hours', now(), 'PUBLISHED',"
        " NULL, NULL)",
        id=aid, u=user, c=cid,
    )
    _sql(
        "INSERT INTO shifts (id, user_id, device_id, role, company_id, opened_at, closed_at, cash_collected,"
        " cash_received, received_by, received_at, received_in_shift_id, shift_assignment_id, status)"
        " VALUES (:id, :u, :d, 'CASHIER', :c, now() - interval '2 hours', now(), :cash, :cash, :rb, now(), :into,"
        " :a, :st)",
        id=sid, u=user, d=did, c=cid, cash=cash, rb=received_by, into=into, a=aid, st=status,
    )
    return sid


def _setup():
    with get_app_engine().begin() as conn:
        cid, other = _mk_company(conn, "BDA"), _mk_company(conn, "BDB")
        mgr = _mk_user(conn, cid, "MANAGER", "COMPANY")
        cashier = _mk_user(conn, cid, "CASHIER")
        other_mgr = _mk_user(conn, other, "MANAGER", "COMPANY")
        center = _mk_user(conn, None, "MANAGER", "CENTER_CARE")
    heads = {k: _headers(v) for k, v in {"mgr": mgr, "other": other_mgr, "center": center}.items()}
    return cid, mgr, cashier, heads


def _body(*shifts, amount=100_000, **kw):
    today = _sql("SELECT CURRENT_DATE")[0][0].isoformat()
    return {"amount": amount, "deposited_on": today, "shift_ids": [str(s) for s in shifts], "proof_base64": PNG, **kw}


def test_record_once_and_keep_proof_private():
    cid, mgr, cashier, h = _setup()
    shift = _shift(cid, cashier, received_by=mgr)
    eligible = client.get(f"{URL}/eligible-shifts", headers=h["mgr"]).json()["items"]
    assert [i["shift_id"] for i in eligible] == [str(shift)]

    created = client.post(URL, headers=h["mgr"], json=_body(shift))
    assert created.status_code == 201, created.text
    did = created.json()["id"]
    assert created.json()["expected_amount"] == 100_000 and len(created.json()["shifts"]) == 1
    assert client.post(URL, headers=h["mgr"], json=_body(shift)).status_code == 409
    assert client.get(f"{URL}/eligible-shifts", headers=h["mgr"]).json()["items"] == []

    assert client.get(f"{URL}/{did}/proof", headers=h["mgr"]).headers["content-type"] == "image/png"
    assert client.get(f"{URL}/{did}/proof", headers=h["other"]).status_code == 404
    assert client.get(URL, headers=h["other"]).json()["items"] == []
    assert client.post(URL, headers=h["center"], json=_body(shift)).status_code == 403
    assert client.get(URL, headers=h["center"]).status_code == 403

    for sql in ("UPDATE bank_deposits SET amount = 1", "DELETE FROM bank_deposit_shifts"):
        with pytest.raises(ProgrammingError), get_app_engine().begin() as conn:
            conn.execute(text(sql))


def test_refuses_ineligible_shifts_and_unexplained_difference():
    cid, mgr, cashier, h = _setup()
    ok = _shift(cid, cashier, received_by=mgr)
    open_gap = _shift(cid, cashier, status="DISCREPANCY", received_by=mgr)
    folded = _shift(cid, cashier, received_by=mgr, into=ok)
    for bad in (open_gap, folded):
        assert client.post(URL, headers=h["mgr"], json=_body(bad)).status_code == 409
    assert client.post(URL, headers=h["other"], json=_body(ok)).status_code == 404
    assert client.post(URL, headers=h["mgr"], json=_body(ok, amount=90_000)).status_code == 422
    assert client.post(URL, headers=h["mgr"], json=_body(ok, proof_base64="aGVsbG8=")).status_code == 422
    future = _body(ok, deposited_on="2099-01-01")
    assert client.post(URL, headers=h["mgr"], json=future).status_code == 422
    assert client.post(URL, headers=h["mgr"], json=_body(ok, amount=90_000, note="Phí")).status_code == 201




def test_void_by_another_manager_keeps_record_and_frees_shift():
    cid, mgr, cashier, h = _setup()
    with get_app_engine().begin() as conn:
        second = _mk_user(conn, cid, "MANAGER", "COMPANY")
    other = _headers(second)
    shift = _shift(cid, cashier, received_by=mgr)
    did = client.post(URL, headers=h["mgr"], json=_body(shift, amount=10_000, note="gõ nhầm")).json()["id"]
    url = f"{URL}/{did}/void"

    assert client.post(url, headers=h["mgr"], json={"reason": "nhầm"}).status_code == 403
    assert client.post(url, headers=h["other"], json={"reason": "nhầm"}).status_code == 404
    assert client.post(url, headers=h["center"], json={"reason": "nhầm"}).status_code == 403
    assert client.post(url, headers=other, json={"reason": "  "}).status_code == 422
    done = client.post(url, headers=other, json={"reason": "Gõ nhầm số tiền"})
    assert done.status_code == 200, done.text
    assert done.json()["voided"]["reason"] == "Gõ nhầm số tiền" and len(done.json()["shifts"]) == 1
    assert client.post(url, headers=other, json={"reason": "lần nữa"}).status_code == 409

    again = client.post(URL, headers=h["mgr"], json=_body(shift))
    assert again.status_code == 201, again.text
    listed = client.get(URL, headers=h["mgr"]).json()["items"]
    assert [bool(i["voided"]) for i in listed] == [False, True]
    for sql in ("UPDATE bank_deposit_shifts SET amount = 1", "DELETE FROM bank_deposit_voids"):
        with pytest.raises(ProgrammingError), get_app_engine().begin() as conn:
            conn.execute(text(sql))
