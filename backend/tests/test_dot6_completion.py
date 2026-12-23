"""Kiểm thử tích hợp hoàn thiện Đợt 6 (BE07 & BE13): DB + API thật."""
from __future__ import annotations

import base64
import uuid
from datetime import date, datetime, timedelta, timezone

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.crypto import canonical_exit_confirm_bytes, get_cert_public_key_b64, sign_child_qr
from app.core.database import get_app_engine
from app.main import app
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository
from sqlalchemy.orm import Session
from tests.test_dot6_fixes import _passenger, _route, _scan, _shift, _sql


def _open_db() -> Session:
    return Session(get_app_engine())


def _sign_exit(priv_key: ec.EllipticCurvePrivateKey, body: dict) -> str:
    msg = canonical_exit_confirm_bytes(
        exit_id=str(body["exit_id"]),
        scan_on_id=str(body["scan_on_id"]) if body.get("scan_on_id") else None,
        lat1=float(body["lat1"]),
        lng1=float(body["lng1"]),
        accuracy1_m=float(body["accuracy1_m"]),
        measured_at1=str(body["measured_at1"]),
        lat2=float(body["lat2"]),
        lng2=float(body["lng2"]),
        accuracy2_m=float(body["accuracy2_m"]),
        measured_at2=str(body["measured_at2"]),
        is_mocked=bool(body.get("is_mocked")),
        offline_samples=body.get("offline_samples") or [],
    )
    sig = priv_key.sign(msg, ec.ECDSA(hashes.SHA256()))
    return base64.b64encode(sig).decode("ascii")


def _attach_device_key(user_id: uuid.UUID) -> tuple[uuid.UUID, ec.EllipticCurvePrivateKey]:
    priv = ec.generate_private_key(ec.SECP256R1())
    spki = priv.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    rows = _sql(
        """
        UPDATE devices
        SET public_key = :pk, last_used_at = now()
        WHERE user_id = :uid AND kind = 'PASSENGER_PHONE' AND status = 'ACTIVE'
        RETURNING id
        """,
        uid=user_id,
        pk=spki,
    )
    if rows:
        return rows[0][0], priv
    dev_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO devices (id, kind, name, status, user_id, public_key, enrolled_at, last_used_at)
        VALUES (:id, 'PASSENGER_PHONE', 'Test Phone', 'ACTIVE', :uid, :pk, now(), now())
        """,
        id=dev_id,
        uid=user_id,
        pk=spki,
    )
    return dev_id, priv


def test_stop_count_listed_fare_matches_max_band():
    route = _route(stops=10, bands=[(1, 5, 5000), (6, 8, 9000), (9, None, 15000)])
    with _open_db() as db:
        listed = FareWalletService(db).listed_fare_today(route["id"])
        ref_route = PosOpsRepository(db).get_reference_route(route["id"], date.today())
    assert listed == 15000
    assert ref_route is not None
    assert int(ref_route["ticket_price"]) == 15000


def test_exit_confirm_requires_valid_device_signature_and_stores_pending():
    client = TestClient(app)
    pax = _passenger(client)
    _, priv = _attach_device_key(pax["id"])
    now = datetime.now(timezone.utc)
    body = {
        "exit_id": str(uuid.uuid4()),
        "lat1": 10.7769,
        "lng1": 106.7009,
        "accuracy1_m": 10,
        "measured_at1": (now - timedelta(seconds=40)).isoformat(),
        "lat2": 10.7769,
        "lng2": 106.7009,
        "accuracy2_m": 10,
        "measured_at2": (now - timedelta(seconds=10)).isoformat(),
    }

    # Thiếu chữ ký -> từ chối
    r_missing = client.post("/api/v1/passenger/exit-confirm", headers=pax["headers"], json=body)
    assert r_missing.status_code == 200
    assert r_missing.json()["reason_code"] == "EXIT_SIGNATURE_INVALID"

    # Chữ ký sai -> từ chối
    r_bad = client.post(
        "/api/v1/passenger/exit-confirm",
        headers=pax["headers"],
        json={**body, "signature": base64.b64encode(b"bad-sig").decode("ascii")},
    )
    assert r_bad.status_code == 200
    assert r_bad.json()["reason_code"] == "EXIT_SIGNATURE_INVALID"

    # Chữ ký đúng nhưng chưa có lượt lên -> PENDING_OFFLINE_ON
    sig = _sign_exit(priv, body)
    r_ok = client.post(
        "/api/v1/passenger/exit-confirm",
        headers=pax["headers"],
        json={**body, "signature": sig},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "PENDING_OFFLINE_ON"


def test_companion_and_child_qr_and_blacklist():
    client = TestClient(app)
    route = _route(fare=7000)
    ctx = _shift(client, route)
    pax = _passenger(client)

    # Quét lượt phụ huynh trước
    parent_res = _scan(ctx, pax["id"], ago=30)
    assert parent_res["result"] == "GREEN"
    parent_scan_id = parent_res["event_id"]

    # Tạo mã QR trẻ em đã ký bằng khóa server
    child_id = uuid.uuid4()
    valid_until = (date.today() + timedelta(days=365)).isoformat()
    _sql(
        """
        INSERT INTO child_passes (id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until)
        VALUES (:id, :uid, 'Be Test', :bd, 1, 'ACTIVE', :vu)
        """,
        id=child_id,
        uid=pax["id"],
        bd=date.today() - timedelta(days=365 * 10),
        vu=date.fromisoformat(valid_until),
    )
    child_qr = sign_child_qr(child_id, 1, valid_until)

    # Khóa mã trẻ em vào blacklist -> POS phải tải được kèm child_qr_version
    with _open_db() as db:
        db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, child_qr_version, reason, version)
                VALUES (:id, 'CHILD_PASS', :tid, 1, 'LOCKED_BY_OWNER', 999999)
                """
            ),
            {"id": uuid.uuid4(), "tid": child_id},
        )
        db.commit()
        upserts, _ = PosOpsRepository(db).get_blacklist_entries(since_version=None)
    assert any(
        u["target_type"] == "CHILD_PASS" and u["match_key"] == str(child_id) and u["child_qr_version"] == 1
        for u in upserts
    )

    # Xác nhận nhắc hết hạn không gửi trùng
    with _open_db() as db:
        repo = PosOpsRepository(db)
        first = repo.send_expiry_reminder_once(
            user_id=pax["id"],
            kind="CHILD_EXPIRE",
            target_id=child_id,
            expiry_date=date.fromisoformat(valid_until),
            title="Nhắc hết hạn",
            body="Mã sắp hết hạn",
        )
        second = repo.send_expiry_reminder_once(
            user_id=pax["id"],
            kind="CHILD_EXPIRE",
            target_id=child_id,
            expiry_date=date.fromisoformat(valid_until),
            title="Nhắc hết hạn",
            body="Mã sắp hết hạn",
        )
        db.commit()
    assert first is True
    assert second is False
    assert parent_scan_id
    assert child_qr.startswith("TBC1:")
