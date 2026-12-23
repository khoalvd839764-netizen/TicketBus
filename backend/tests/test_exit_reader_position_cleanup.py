"""Sửa 2 lỗi có sẵn: submit_position bỏ cột source; job xóa vehicle_positions quá hạn."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app
from app.modules.pos_ops.application.exit_signal_service import run_vehicle_positions_cleanup_job
from test_dot6_fixes import _exit, _one, _passenger, _scan, _shift, _sql, _stop_route
from tests.device_auth_helpers import exit_reader_signed_auth, generate_device_keypair

POS_URL = "/api/v1/pos/exit-reader/positions"


def _enroll_reader_for_plate(client: TestClient, company_id: str, plate: str):
    priv, pub_raw, pub_b64 = generate_device_keypair()
    reader_id = uuid.uuid4()
    _sql(
        """
        INSERT INTO devices (id, kind, status, company_id, name, public_key, vehicle_plate, enrolled_at)
        VALUES (:i, 'EXIT_READER', 'ACTIVE', :c, 'Đầu đọc thử', :k, :p, now())
        """,
        i=reader_id,
        c=company_id,
        k=pub_raw,
        p=plate,
    )
    tok = exit_reader_signed_auth(client, priv, pub_b64)
    assert tok.status_code == 200, tok.text
    return str(reader_id), {"Authorization": f"Bearer {tok.json()['access_token']}"}


def test_exit_reader_submit_position_inserts_and_used_in_three_way_refund():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    company_id = str(_one("SELECT company_id FROM shifts WHERE id = CAST(:s AS uuid)", s=ctx["shift_id"]))
    reader_id, reader_headers = _enroll_reader_for_plate(client, company_id, ctx["plate"])

    pax = _passenger(client)
    trip_id = str(uuid.uuid4())
    scan_id = _scan(ctx, pax["id"], ago=120, trip_id=trip_id)["scan_id"]

    stop2 = route["stops"][2]
    stop4 = route["stops"][4]
    now = datetime.now(timezone.utc)

    # Đầu đọc gửi vị trí lúc xe ghé trạm 3 (stop2) rồi đã rời tới trạm 5 (stop4)
    for pt, ago_s in ((stop2, 45), (stop4, 2)):
        r = client.post(
            POS_URL,
            headers=reader_headers,
            json={
                "lat": pt[0],
                "lng": pt[1],
                "accuracy_m": 8,
                "recorded_at": (now - timedelta(seconds=ago_s)).isoformat(),
            },
        )
        assert r.status_code == 200, r.text
        pos_id = r.json()["id"]
        saved = _sql(
            "SELECT device_id, vehicle_plate, trip_id FROM vehicle_positions WHERE id = CAST(:i AS uuid)",
            i=pos_id,
        )
        assert len(saved) == 1
        assert (str(saved[0][0]), saved[0][1], saved[0][2]) == (reader_id, ctx["plate"], None)

    # Khách xuống tại trạm 3 (stop2), xe đã đi tới trạm 5 (stop4) -> so ba vị trí THREE_WAY và hoàn tiền
    exit_res = _exit(pax, stop2, client=client, scan_on_id=scan_id)
    assert exit_res.status_code == 200, exit_res.text
    body = exit_res.json()
    assert (body["status"], body["refund_amount"], body["gps_check"]) == ("REFUNDED", 2000, "THREE_WAY"), body
    verify_mode = _one(
        "SELECT gps_check FROM scan_logs WHERE matched_on_id = CAST(:s AS uuid) AND tap = 'OFF'",
        s=scan_id,
    )
    assert verify_mode == "THREE_WAY"


def test_vehicle_positions_cleanup_removes_only_expired_rows():
    client = TestClient(app)
    route = _stop_route()
    ctx = _shift(client, route)
    old_id, keep_id = uuid.uuid4(), uuid.uuid4()
    _sql(
        """
        INSERT INTO vehicle_positions (id, device_id, vehicle_plate, lat, lng, accuracy_m, recorded_at)
        VALUES
            (:old_id, :did, :plate, 10.77, 106.70, 10, now() - interval '36 days'),
            (:keep_id, :did, :plate, 10.77, 106.70, 10, now() - interval '34 days')
        """,
        old_id=old_id,
        keep_id=keep_id,
        did=ctx["device_id"],
        plate=ctx["plate"],
    )
    assert run_vehicle_positions_cleanup_job() >= 1
    left = {
        str(r[0])
        for r in _sql(
            "SELECT id FROM vehicle_positions WHERE id IN (:a, :b)",
            a=old_id,
            b=keep_id,
        )
    }
    assert left == {str(keep_id)}
