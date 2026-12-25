"""Nạp ví bằng VietQR: chuỗi QR, tự xác nhận ở dev/demo, không cộng hai lần."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.modules.fare_wallet.domain.vietqr import build_vietqr, crc16_ccitt
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from tests.test_ts01_be02_be03 import _create_user, _login_admin, _login_passenger

client = TestClient(app)


def test_vietqr_payload_fields_and_crc():
    assert crc16_ccitt("123456789") == "29B1"  # giá trị chuẩn của CRC-16/CCITT-FALSE
    qr = build_vietqr(bank_bin="970436", account_number="0123456789", amount=50000, content="TB1A2B3C4D")
    assert qr.startswith("000201010212")
    assert "0010A000000727" in qr and "0006970436" + "01100123456789" in qr and "0208QRIBFTTA" in qr
    assert "530370454055000058" in qr and "62140810TB1A2B3C4D" in qr
    assert qr[-4:] == crc16_ccitt(qr[:-4])


@pytest.fixture
def vietqr(monkeypatch):
    account = {"bank_bin": "970436", "account_number": "0123456789", "account_name": "TRUNG TAM"}
    monkeypatch.setattr(FareWalletRepository, "get_payee_account", lambda self: account)
    settings = get_settings()
    monkeypatch.setattr(settings, "mock_gateway_settle_seconds", 0)
    return settings


def _passenger() -> dict[str, str]:
    _, _, phone = _create_user(role="PASSENGER")
    token, _ = _login_passenger(client, phone)
    return {"Authorization": f"Bearer {token}"}


def _create(headers):
    return client.post(
        "/api/v1/passenger/topup/orders",
        json={"amount": 20000, "gateway": "VIETQR"},
        headers={**headers, "Idempotency-Key": uuid.uuid4().hex},
    )


def _balance(headers) -> int:
    return client.get("/api/v1/passenger/home", headers=headers).json()["balance"]


def test_vietqr_credits_only_on_confirm_and_only_once(vietqr):
    hdrs = _passenger()
    assert client.get("/api/v1/passenger/topup/options", headers=hdrs).json()["gateways"] == ["VIETQR"]
    order = _create(hdrs).json()
    assert order["transfer"]["content"] == order["code"].replace("-", "")
    url = f"/api/v1/passenger/topup/orders/{order['id']}"

    # Hỏi lệnh hay mở trang chủ không được tự cộng tiền, kể cả khi cổng giả lập đã quá hạn chờ
    assert client.get(url, headers=hdrs).json()["status"] == "PENDING"
    assert _balance(hdrs) == 0

    assert client.post(f"{url}/confirm", headers=_passenger()).status_code == 404
    for _ in range(2):
        done = client.post(f"{url}/confirm", headers=hdrs)
        assert done.status_code == 200 and done.json()["status"] == "SUCCEEDED"
    assert _balance(hdrs) == 20000


def test_vietqr_is_off_outside_dev_and_demo(vietqr, monkeypatch):
    hdrs = _passenger()
    order = _create(hdrs).json()
    monkeypatch.setattr(vietqr, "app_env", "prod")
    assert client.post(f"/api/v1/passenger/topup/orders/{order['id']}/confirm", headers=hdrs).status_code == 404
    assert _create(hdrs).json()["code"] == "INVALID_GATEWAY"
    assert _balance(hdrs) == 0


def test_payee_account_takes_effect_only_after_admin_approval(monkeypatch):
    _, center_name, _ = _create_user(role="MANAGER", scope="CENTER_OPS")
    _, admin_name, _ = _create_user(role="ADMIN")
    center, admin = ({"Authorization": f"Bearer {_login_admin(client, n)}"} for n in (center_name, admin_name))
    hdrs = _passenger()
    number = str(uuid.uuid4().int)[:12]
    after = {"bank_bin": "970422", "account_number": number, "account_name": "TRUNG TAM DIEU HANH"}

    bad = client.post("/api/v1/admin/payee-account/preview", json={**after, "bank_bin": "111111"}, headers=center)
    assert bad.status_code == 422
    assert client.post("/api/v1/admin/payee-account/preview", json=after, headers=center).json()["qr_payload"][-4:]
    assert client.get("/api/v1/admin/payee-account", headers=hdrs).status_code == 403

    body = {"kind": "PAYEE", "target_key": "payee:VIETQR", "after": after, "reason": "Tài khoản thu", "submit": True}
    cr = client.post("/api/v1/admin/change-requests", json=body, headers=center)
    assert cr.status_code == 201, cr.text
    cr_id = cr.json()["id"]
    state = client.get("/api/v1/admin/payee-account", headers=center).json()
    assert state["pending_request_id"] == cr_id and (state["current"] or {}).get("account_number") != number
    assert client.post(f"/api/v1/admin/change-requests/{cr_id}/approve", headers=center).status_code == 403

    done = client.post(f"/api/v1/admin/change-requests/{cr_id}/approve", headers=admin)
    assert done.status_code == 200, done.text
    assert client.get("/api/v1/admin/payee-account", headers=center).json()["current"]["account_number"] == number
    order = _create(hdrs).json()
    assert order["transfer"]["account_number"] == number and order["transfer"]["bank_name"] == "MB Bank"
