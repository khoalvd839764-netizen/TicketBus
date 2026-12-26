"""Kiểm thử hộp thư OTP in-memory, API /api/v1/dev/otps và trang /dev-otp."""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import quote_plus

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_app_engine, reset_engines
from app.core.dev_otp_inbox import MAX_DEV_OTPS, clear_otps, list_otps, mark_otp_used, record_otp
from app.core.errors import ProblemException
from app.core.security import verify_default_deny_routes
from app.main import create_app
from app.modules.identity.application.service import IdentityService
from app.modules.pos_ops.application.counter_service import CounterService
from app.modules.pos_ops.domain.counter_models import CounterOtpVerifyRequest

NON_DEV_SECRETS = ("JWT_SECRET_KEY", "HMAC_ENC_KEY", "CCCD_HASH_KEY", "DEVICE_CERT_PRIVATE_KEY")


def _migrate_url() -> str:
    host = os.getenv("DB_HOST", "127.0.0.1")
    port = os.getenv("DB_PORT", "5432")
    db_name = os.getenv("DB_NAME", "ticketbus")
    pw = os.environ["DB_MIGRATE_PASSWORD"]
    return f"postgresql+psycopg://tb_migrate:{quote_plus(pw)}@{host}:{port}/{db_name}"


@pytest.fixture(autouse=True)
def _reset_inbox(monkeypatch):
    clear_otps()
    get_settings.cache_clear()
    yield
    clear_otps()
    monkeypatch.undo()
    get_settings.cache_clear()


def _set_env(monkeypatch, env: str, token: str = "") -> None:
    monkeypatch.setenv("APP_ENV", env)
    monkeypatch.setenv("DEV_OTP_TOKEN", token)
    if env != "dev":
        for name in NON_DEV_SECRETS:
            monkeypatch.setenv(name, f"test-{name.lower()}-{uuid.uuid4().hex}")
    get_settings.cache_clear()


def test_dev_otp_records_filters_and_clears_in_dev(monkeypatch) -> None:
    _set_env(monkeypatch, "dev")
    app = create_app()
    verify_default_deny_routes(app)
    client = TestClient(app)

    # Tạo OTP qua API thật ở dev -> vẫn trả dev_otp và ghi vào inbox
    p1 = f"09{uuid.uuid4().int % 100_000_000:08d}"
    p2 = f"08{uuid.uuid4().int % 100_000_000:08d}"
    r1 = client.post("/api/v1/passenger/auth/otp/request", json={"phone": p1})
    assert r1.status_code == 200
    d1 = r1.json()
    assert "dev_otp" in d1

    r2 = client.post("/api/v1/passenger/auth/otp/request", json={"phone": p2})
    assert r2.status_code == 200
    d2 = r2.json()
    assert "dev_otp" in d2

    # Danh sách mới nhất trước
    resp = client.get("/api/v1/dev/otps")
    assert resp.status_code == 200
    body = resp.json()
    assert body["env"] == "dev"
    assert body["token_required"] is False
    assert [it["challenge_id"] for it in body["items"][:2]] == [d2["challenge_id"], d1["challenge_id"]]
    assert body["items"][1]["code"] == d1["dev_otp"]
    assert body["items"][1]["used_at"] is None

    # Lọc theo số điện thoại
    by_phone = client.get("/api/v1/dev/otps", params={"phone": p1[-6:]})
    assert by_phone.status_code == 200
    items = by_phone.json()["items"]
    assert len(items) == 1
    assert items[0]["phone"] == p1

    # Lọc theo mục đích
    by_purpose = client.get("/api/v1/dev/otps", params={"purpose": "RESET_PASSWORD"})
    assert by_purpose.status_code == 200
    assert by_purpose.json()["items"] == []

    # Verify thành công -> cập nhật used_at trong inbox
    rv = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={"phone": p1, "challenge_id": d1["challenge_id"], "code": d1["dev_otp"]},
    )
    assert rv.status_code == 200

    after_verify = client.get("/api/v1/dev/otps", params={"phone": p1}).json()["items"]
    assert len(after_verify) == 1
    assert after_verify[0]["used_at"] is not None

    # Trang HTML /dev-otp
    page = client.get("/dev-otp")
    assert page.status_code == 200
    assert "text/html" in page.headers["content-type"]
    assert page.headers.get("cache-control") == "no-store"
    assert "TicketBus" in page.text

    # Xóa danh sách
    deleted = client.delete("/api/v1/dev/otps")
    assert deleted.status_code == 200
    assert deleted.json()["cleared"] == 2
    assert client.get("/api/v1/dev/otps").json()["items"] == []


def test_demo_records_otp_without_exposing_dev_otp(monkeypatch, caplog) -> None:
    _set_env(monkeypatch, "demo", token="secret-otp-token")
    app = create_app()
    client = TestClient(app)

    phone = f"09{uuid.uuid4().int % 100_000_000:08d}"
    with caplog.at_level("INFO"):
        r = client.post("/api/v1/passenger/auth/otp/request", json={"phone": phone})
    assert r.status_code == 200
    data = r.json()
    assert "dev_otp" not in data
    assert any("OTP demo" in rec.message for rec in caplog.records)

    items = client.get(
        "/api/v1/dev/otps", params={"phone": phone}, headers={"X-Dev-Otp-Token": "secret-otp-token"}
    ).json()["items"]
    assert len(items) == 1
    assert items[0]["challenge_id"] == data["challenge_id"]
    assert len(items[0]["code"]) == 6
    assert items[0]["used_at"] is None


def test_dev_otp_token_protection(monkeypatch) -> None:
    _set_env(monkeypatch, "demo", token="secret-otp-token")
    app = create_app()
    client = TestClient(app)

    record_otp(
        challenge_id=uuid.uuid4(),
        phone="0912345678",
        purpose="LOGIN",
        code="123456",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    )

    # Thiếu token -> 401
    assert client.get("/api/v1/dev/otps").status_code == 401
    assert client.delete("/api/v1/dev/otps").status_code == 401

    # Sai token -> 403
    assert client.get("/api/v1/dev/otps", headers={"X-Dev-Otp-Token": "wrong"}).status_code == 403
    assert client.delete("/api/v1/dev/otps", headers={"X-Dev-Otp-Token": "wrong"}).status_code == 403

    # Đúng token qua header
    ok_hdr = client.get("/api/v1/dev/otps", headers={"X-Dev-Otp-Token": "secret-otp-token"})
    assert ok_hdr.status_code == 200
    assert ok_hdr.json()["token_required"] is True
    assert len(ok_hdr.json()["items"]) == 1

    # Không nhận token qua query (tránh lọt vào access log)
    by_query = client.get("/api/v1/dev/otps", params={"token": "secret-otp-token"})
    assert by_query.status_code == 401
    assert client.delete("/api/v1/dev/otps", params={"token": "secret-otp-token"}).status_code == 401
    assert len(list_otps()) == 1

    # Trang HTML vẫn mở được để người dùng nhập token (không lộ mã OTP trong HTML)
    page = client.get("/dev-otp")
    assert page.status_code == 200
    assert "123456" not in page.text

    # Xóa với token hợp lệ
    assert client.delete("/api/v1/dev/otps", headers={"X-Dev-Otp-Token": "secret-otp-token"}).status_code == 200


@pytest.mark.parametrize("token", ["", "   "])
def test_demo_without_token_is_closed(monkeypatch, token) -> None:
    _set_env(monkeypatch, "demo", token=token)
    client = TestClient(create_app())
    record_otp(
        challenge_id=uuid.uuid4(),
        phone="0912345678",
        purpose="LOGIN",
        code="123456",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    )

    for method in ("GET", "DELETE"):
        for headers in ({}, {"X-Dev-Otp-Token": "anything"}):
            resp = client.request(method, "/api/v1/dev/otps", headers=headers)
            assert resp.status_code == 403
            assert resp.headers["content-type"].startswith("application/problem+json")
            assert resp.json()["code"] == "DEV_OTP_TOKEN_NOT_CONFIGURED"
            assert "bash scripts/tb.sh init" in resp.json()["detail"]
            assert "123456" not in resp.text
    assert len(list_otps()) == 1
    assert client.get("/dev-otp").status_code == 200


def test_wrong_code_locks_entry_passenger(monkeypatch) -> None:
    _set_env(monkeypatch, "dev")
    client = TestClient(create_app())
    phone = f"09{uuid.uuid4().int % 100_000_000:08d}"
    data = client.post("/api/v1/passenger/auth/otp/request", json={"phone": phone}).json()
    wrong = "000000" if data["dev_otp"] != "000000" else "111111"
    body = {"phone": phone, "challenge_id": data["challenge_id"], "code": wrong}

    max_attempts = get_settings().otp_max_attempts
    for i in range(max_attempts):
        assert client.post("/api/v1/passenger/auth/otp/verify", json=body).status_code == 400
        item = client.get("/api/v1/dev/otps", params={"phone": phone}).json()["items"][0]
        assert item["locked"] is (i + 1 >= max_attempts)


def test_wrong_code_locks_entry_counter(monkeypatch) -> None:
    _set_env(monkeypatch, "dev")
    reset_engines()
    # Chỉ kiểm hộp thư, không cần dựng ca quầy
    monkeypatch.setattr(CounterService, "_require_open_counter_shift", lambda self, scope: None)
    phone = f"09{uuid.uuid4().int % 100_000_000:08d}"

    with Session(get_app_engine()) as db:
        created = IdentityService(db)._create_otp(phone=phone, purpose="CARD_ISSUE", user_id=None)
        db.commit()
        wrong = "000000" if created["dev_otp"] != "000000" else "111111"
        body = CounterOtpVerifyRequest(challenge_id=created["challenge_id"], otp_code=wrong)

        max_attempts = get_settings().otp_max_attempts
        for i in range(max_attempts):
            with pytest.raises(ProblemException) as exc:
                CounterService(db).verify_otp(None, body)
            assert exc.value.code == "INVALID_OTP"
            assert list_otps(phone=phone)[0]["locked"] is (i + 1 >= max_attempts)


def test_prod_returns_404_and_never_records(monkeypatch) -> None:
    _set_env(monkeypatch, "prod", token="ignored")
    app = create_app()
    client = TestClient(app)

    cid = uuid.uuid4()
    record_otp(
        challenge_id=cid,
        phone="0988776655",
        purpose="LOGIN",
        code="654321",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    )
    assert list_otps() == []
    assert client.get("/api/v1/dev/otps").status_code == 404
    assert client.delete("/api/v1/dev/otps").status_code == 404
    assert client.get("/dev-otp").status_code == 404


def test_counter_consume_otp_and_ring_buffer_limit(monkeypatch) -> None:
    _set_env(monkeypatch, "dev")
    reset_engines()
    phone = f"09{uuid.uuid4().int % 100_000_000:08d}"

    with Session(get_app_engine()) as db:
        created = IdentityService(db)._create_otp(phone=phone, purpose="CARD_ISSUE", user_id=None)
        cid = uuid.UUID(created["challenge_id"])
        db.commit()

        assert list_otps(phone=phone)[0]["used_at"] is None
        CounterService(db)._consume_otp(cid, "CARD_ISSUE", card_uid="DEMO")
        db.commit()

    assert list_otps(phone=phone)[0]["used_at"] is not None

    # Kiểm tra ring buffer giới hạn maxlen=200
    clear_otps()
    exp = datetime.now(timezone.utc) + timedelta(minutes=5)
    for i in range(MAX_DEV_OTPS + 25):
        record_otp(
            challenge_id=uuid.uuid4(),
            phone=f"090000{i:04d}",
            purpose="LOGIN",
            code=f"{i % 1_000_000:06d}",
            expires_at=exp,
        )
    all_items = list_otps(limit=MAX_DEV_OTPS)
    assert len(all_items) == MAX_DEV_OTPS
    assert all_items[0]["phone"] == f"090000{MAX_DEV_OTPS + 24:04d}"

    # mark_otp_used idempotent
    first_cid = all_items[0]["challenge_id"]
    mark_otp_used(first_cid)
    t1 = list_otps(limit=1)[0]["used_at"]
    assert t1 is not None
    mark_otp_used(first_cid)
    assert list_otps(limit=1)[0]["used_at"] == t1

    # Đảm bảo otp_challenges không lưu plaintext OTP trong PostgreSQL
    mig = create_engine(_migrate_url(), future=True)
    with mig.connect() as conn:
        cols = {
            row[0]
            for row in conn.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'otp_challenges'"
                )
            ).all()
        }
    assert "code_hash" in cols
    assert "code" not in cols
