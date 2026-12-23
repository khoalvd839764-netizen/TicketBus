"""FE11 App Quầy: gửi lại cùng Idempotency-Key, nhận bàn giao, và phần được xem khi chỉ biết số điện thoại."""
from __future__ import annotations

import uuid

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.main import app
from tests.test_dot9_be11_counter import _get_verified_otp, _login_counter, _seed_counter_env


def _open(client: TestClient, env: dict, uname_key: str, opening: int) -> tuple[dict[str, str], str]:
    tok = _login_counter(client, env[uname_key], env["pw"], env["priv_active"], env["pub_active"])
    hdr = {"Authorization": f"Bearer {tok}"}
    r = client.post("/api/v1/counter/shifts/open", json={"opening_cash": opening}, headers=hdr)
    assert r.status_code == 201, r.text
    return hdr, r.json()["id"]


def _twice(client: TestClient, url: str, body: dict, hdr: dict[str, str]) -> dict:
    """Gửi hai lần cùng khóa: lần hai phải trả đúng mọi trường của lần đầu."""
    h = {**hdr, "Idempotency-Key": f"k-{uuid.uuid4()}"}
    first = client.post(url, json=body, headers=h)
    assert first.status_code in (200, 201), first.text
    again = client.post(url, json=body, headers=h)
    assert again.status_code == first.status_code, again.text
    assert again.json() == {**first.json(), "idempotent": True}
    return {**first.json(), "key": h["Idempotency-Key"]}


def _assert_reused(client: TestClient, url: str, body: dict, hdr: dict[str, str], key: str) -> None:
    r = client.post(url, json=body, headers={**hdr, "Idempotency-Key": key})
    assert r.status_code == 409 and r.json()["code"] == "IDEMPOTENCY_KEY_REUSED", r.text


def _shift_cash(shift_id: str) -> int:
    with get_app_engine().connect() as conn:
        return int(conn.execute(text("SELECT cash_collected FROM shifts WHERE id = :i"), {"i": shift_id}).scalar_one())


def test_every_money_operation_replays_the_first_result_and_rejects_reused_key():
    env = _seed_counter_env()
    with TestClient(app) as client:
        hdr, shift_id = _open(client, env, "uname1", 500_000)

        otp = _get_verified_otp(client, hdr, env["p_pax"], "CARD_ISSUE")
        issue_body = {"phone": env["p_pax"], "otp_challenge_id": otp, "card_uid": f"R-{env['suffix']}-1", "initial_topup": 30_000}
        issued = _twice(client, "/api/v1/counter/cards/issue", issue_body, hdr)
        assert issued["total_collected"] == 50_000 and issued["shift_cash"] == 550_000
        _assert_reused(client, "/api/v1/counter/cards/issue", {**issue_body, "card_uid": "KHAC-1"}, hdr, issued["key"])

        top_url = "/api/v1/counter/wallet/cash-topup"
        top_body = {"amount": 20_000, "card_uid": issue_body["card_uid"]}
        topped = _twice(client, top_url, top_body, hdr)
        assert topped["balance"] == 50_000 and topped["shift_cash"] == 570_000
        _assert_reused(client, top_url, {**top_body, "amount": 30_000}, hdr, topped["key"])
        # Khóa của thao tác này không dùng được cho thao tác khác
        _assert_reused(client, "/api/v1/counter/cards/issue", issue_body, hdr, topped["key"])

        otp = _get_verified_otp(client, hdr, env["p_pax"], "REPLACE_CARD")
        rep_body = {"new_card_uid": f"R-{env['suffix']}-2", "otp_challenge_id": otp, "reason": "Chip lỗi"}
        rep_url = f"/api/v1/counter/cards/{issued['card_id']}/replace"
        replaced = _twice(client, rep_url, rep_body, hdr)
        _assert_reused(client, rep_url, {**rep_body, "reason": "Khác"}, hdr, replaced["key"])

        otp = _get_verified_otp(client, hdr, env["p_pax"], "REPORT_LOST")
        lost_url = f"/api/v1/counter/cards/{replaced['new_card_id']}/report-lost"
        lost = client.post(lost_url, json={"otp_challenge_id": otp}, headers=hdr)
        lost_again = client.post(lost_url, json={"otp_challenge_id": otp}, headers=hdr)
        assert lost.status_code == 200 and lost_again.status_code == 200, lost_again.text
        assert lost_again.json() == lost.json()

        re_body = {"new_card_uid": f"R-{env['suffix']}-3", "otp_challenge_id": otp}
        re_url = f"/api/v1/counter/cards/{replaced['new_card_id']}/reissue"
        reissued = _twice(client, re_url, re_body, hdr)
        assert reissued["shift_cash"] == 590_000
        _assert_reused(client, re_url, {**re_body, "new_card_uid": "KHAC-3"}, hdr, reissued["key"])

        ret_url = f"/api/v1/counter/cards/{reissued['new_card_id']}/return"
        returned = _twice(client, ret_url, {"customer_consent": True}, hdr)
        assert returned["total_paid_out"] == 70_000 and returned["kept_in_wallet"] == 0
        assert returned["status"] == "RETURNED" and returned["shift_cash"] == 520_000
        _assert_reused(client, f"/api/v1/counter/cards/{issued['card_id']}/return", {"customer_consent": True}, hdr, returned["key"])

        assert _shift_cash(shift_id) == 520_000  # mỗi thao tác chỉ cộng trừ một lần
        current = client.get("/api/v1/counter/shifts/current", headers=hdr).json()["shift"]
        assert current["breakdown"] == {
            "cash_topup": 50_000,
            "card_deposit": 40_000,
            "refunds": -70_000,
            "handover_received": 0,
            "handover_count": 0,
        }


def test_receive_cash_replay_keeps_result_and_adds_to_shift_once():
    env = _seed_counter_env()
    with TestClient(app) as client:
        hdr1, s1 = _open(client, env, "uname1", 40_000)
        assert client.post(f"/api/v1/counter/shifts/{s1}/close", json={}, headers=hdr1).status_code == 200
        hdr2, s2 = _open(client, env, "uname2", 10_000)
        url = f"/api/v1/counter/shifts/{s1}/receive-cash"
        got = _twice(client, url, {"received_cash": 35_000}, hdr2)
        assert got["status"] == "DISCREPANCY" and got["expected_cash"] == 40_000
        assert got["counter_shift_cash"] == 45_000 and _shift_cash(s2) == 45_000
        # Đổi số đếm với cùng khóa không được lấy lại kết quả (không sửa được số đã nhập)
        _assert_reused(client, url, {"received_cash": 40_000}, hdr2, got["key"])
        # Khóa mới cho ca đã nhận: vẫn từ chối
        r = client.post(url, json={"received_cash": 35_000}, headers={**hdr2, "Idempotency-Key": f"n-{uuid.uuid4()}"})
        assert r.status_code == 409 and r.json()["code"] == "SHIFT_NOT_CLOSED"
        current = client.get("/api/v1/counter/shifts/current", headers=hdr2).json()["shift"]
        assert current["breakdown"]["handover_received"] == 35_000 and current["breakdown"]["handover_count"] == 1


def test_phone_only_topup_never_reveals_balance_or_debt():
    env = _seed_counter_env()
    with TestClient(app) as client:
        hdr, _ = _open(client, env, "uname1", 100_000)
        otp = _get_verified_otp(client, hdr, env["p_pax"], "CARD_ISSUE")
        card = f"L-{env['suffix']}"
        r = client.post(
            "/api/v1/counter/cards/issue",
            json={"phone": env["p_pax"], "otp_challenge_id": otp, "card_uid": card},
            headers={**hdr, "Idempotency-Key": f"i-{uuid.uuid4()}"},
        )
        assert r.status_code == 201, r.text
        secret = ("balance", "debt_balance", "debt_repaid", "low_balance_warning", "preview_balance_after")
        url = "/api/v1/counter/wallet/topup-suggestions"

        for body in ({"phone": env["p_pax"]}, {"user_id": str(env["pax_id"]), "amount": 20_000},
                     {"user_id": str(env["pax_id"]), "card_uid": "KHONG-CO"}):
            s = client.post(url, json=body, headers=hdr)
            assert s.status_code == 200, s.text
            assert s.json()["limited_view"] is True
            assert not any(k in s.json() for k in secret)

        full = client.post(url, json={"card_uid": card, "amount": 20_000}, headers=hdr).json()
        assert full["limited_view"] is False and full["balance"] == 0 and full["preview_balance_after"] == 20_000
        lookup_otp = _get_verified_otp(client, hdr, env["p_pax"], "LOOKUP")
        by_otp = client.post(url, json={"phone": env["p_pax"], "otp_challenge_id": lookup_otp}, headers=hdr).json()
        assert by_otp["limited_view"] is False and "balance" in by_otp

        t = client.post(
            "/api/v1/counter/wallet/cash-topup",
            json={"amount": 20_000, "phone": env["p_pax"]},
            headers={**hdr, "Idempotency-Key": f"t-{uuid.uuid4()}"},
        )
        assert t.status_code == 200 and t.json()["limited_view"] is True
        assert not any(k in t.json() for k in secret)


def test_issue_quote_and_elderly_preview_do_not_write():
    env = _seed_counter_env()
    with TestClient(app) as client:
        hdr, shift_id = _open(client, env, "uname1", 0)
        q = client.post("/api/v1/counter/cards/issue-quote", json={"initial_topup": 50_000}, headers=hdr)
        assert q.status_code == 200, q.text
        assert q.json()["total_due"] == q.json()["deposit_amount"] + 50_000
        low = client.post("/api/v1/counter/cards/issue-quote", json={"initial_topup": 1}, headers=hdr)
        assert low.status_code == 422 and low.json()["code"] == "MINIMUM_AMOUNT"
        assert _shift_cash(shift_id) == 0

        number = f"079050{uuid.uuid4().int % 1_000_000:06d}"
        raw = f"{number}||Khach Thu|01011950|Nam|TPHCM|01012020"
        p = client.post(
            "/api/v1/counter/elderly/verify-cccd",
            json={"user_id": str(env["pax_id"]), "cccd_qr_raw": raw, "preview": True},
            headers=hdr,
        )
        assert p.status_code == 200 and p.json()["birth_year"] == 1950 and p.json()["preview"] is True, p.text
        with get_app_engine().connect() as conn:
            row = conn.execute(
                text("SELECT concession, cccd_hash FROM users WHERE id = :i"), {"i": env["pax_id"]}
            ).one()
        assert row.cccd_hash is None and row.concession != "ELDERLY"
