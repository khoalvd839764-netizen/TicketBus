"""Ca quầy bị đóng cưỡng bức lúc thu ngân chưa rõ kết quả: vẫn hỏi lại được, không ghi lần hai."""
import uuid

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.main import app
from tests.test_review_part1_counter import _login_and_open, _otp_verify, _setup_env


def test_replay_after_shift_closed_and_unknown_manager_rejected():
    env = _setup_env()
    with TestClient(app) as c:
        h = _login_and_open(c, env)
        key = {**h, "Idempotency-Key": uuid.uuid4().hex}
        body = {"user_id": str(env["pax_id"]), "amount": 50_000}
        first = c.post("/api/v1/counter/wallet/cash-topup", json=body, headers=key)
        assert first.status_code == 200, first.text

        otp = _otp_verify(c, h, env["p_pax"], "CARD_ISSUE")
        issue = {"phone": env["p_pax"], "otp_challenge_id": otp, "card_uid": f"Q-{uuid.uuid4().hex[:8]}"}
        r = c.post(
            "/api/v1/counter/cards/issue",
            json={**issue, "managed_by_phone": "0800000001"},
            headers={**h, "Idempotency-Key": uuid.uuid4().hex},
        )
        assert r.status_code == 404 and r.json()["code"] == "MANAGER_NOT_FOUND", r.text
        # Mã OTP chưa bị dùng mất vì thao tác hỏng
        r = c.post("/api/v1/counter/cards/issue", json=issue, headers={**h, "Idempotency-Key": uuid.uuid4().hex})
        assert r.status_code == 201, r.text

        with get_app_engine().begin() as conn:
            conn.execute(
                text("UPDATE shifts SET status = 'CLOSED', closed_at = now() WHERE user_id = :u AND status = 'OPEN'"),
                {"u": env["cashier_id"]},
            )
        again = c.post("/api/v1/counter/wallet/cash-topup", json=body, headers=key)
        assert again.status_code == 200 and again.json()["transaction_id"] == first.json()["transaction_id"], again.text
        new = c.post("/api/v1/counter/wallet/cash-topup", json=body, headers={**h, "Idempotency-Key": uuid.uuid4().hex})
        assert new.status_code == 409 and new.json()["code"] == "SHIFT_NOT_OPEN", new.text
