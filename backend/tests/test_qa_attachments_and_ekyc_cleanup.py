"""Ảnh đính kèm dùng chung (BUG-032, BUG-063, BUG-079) và xóa ảnh CCCD cũ khi nộp lại eKYC."""

from __future__ import annotations

import base64
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.database import get_app_engine
from app.main import create_app
from tests.test_it_support_actions import _mk_device, _mk_user as _mk_role_user, _setup, _sql
from tests.test_service_feedback import _headers

client = TestClient(create_app())

# 1x1 PNG / JPEG / WebP minimal valid magic bytes
PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
JPEG_BYTES = b"\xff\xd8\xff\xe0" + b"\x00" * 32
WEBP_BYTES = b"RIFF" + (32).to_bytes(4, "little") + b"WEBP" + b"\x00" * 24

PNG_B64 = base64.b64encode(PNG_BYTES).decode("ascii")
JPEG_B64 = base64.b64encode(JPEG_BYTES).decode("ascii")
WEBP_B64 = base64.b64encode(WEBP_BYTES).decode("ascii")
FAKE_B64 = base64.b64encode(b"NOT_AN_IMAGE_AT_ALL").decode("ascii")


def _mk_user(role: str, scope: str | None = None, company_id=None) -> uuid.UUID:
    with get_app_engine().begin() as conn:
        return _mk_role_user(conn, company_id, role, scope)


def _mk_scan(user_id: uuid.UUID, company_id: uuid.UUID, crew_id: uuid.UUID) -> uuid.UUID:
    from sqlalchemy import text

    dev_id = _mk_device(company_id, crew_id, "ACTIVE")
    route_id = uuid.uuid4()
    fg_id = uuid.uuid4()
    sa_id = uuid.uuid4()
    sh_id = uuid.uuid4()
    tr_id = uuid.uuid4()
    sc_id = uuid.uuid4()
    occ = datetime.now(timezone.utc) - timedelta(hours=2)
    plate = f"51B-{uuid.uuid4().hex[:5].upper()}"
    with get_app_engine().begin() as conn:
        conn.execute(
            text("INSERT INTO fare_groups (id, name) VALUES (:id, :name)"),
            {"id": fg_id, "name": f"FG-{fg_id.hex[:6]}"},
        )
        conn.execute(
            text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'HCMC_BUS', :ref, :name)"),
            {"id": route_id, "ref": f"T{route_id.hex[:4]}", "name": "Tuyến thử nghiệm"},
        )
        conn.execute(
            text(
                "INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from)"
                " VALUES (:id, :rid, :fg, 'FLAT', DATE '2026-01-01')"
            ),
            {"id": uuid.uuid4(), "rid": route_id, "fg": fg_id},
        )
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, user_id, route_id, company_id, vehicle_plate, work_date, role, duty, pos_holder,
                    start_at, end_at, status
                ) VALUES (
                    :id, :uid, :rid, :cid, :plate, :wd, 'CREW', 'ATTENDANT', TRUE, :s_at, :e_at, 'OPEN'
                )
                """
            ),
            {
                "id": sa_id,
                "uid": crew_id,
                "rid": route_id,
                "cid": company_id,
                "plate": plate,
                "wd": occ.date(),
                "s_at": occ - timedelta(hours=1),
                "e_at": occ + timedelta(hours=7),
            },
        )
        conn.execute(
            text(
                """
                INSERT INTO shifts (
                    id, device_id, user_id, company_id, route_id, vehicle_plate, status, opened_at, role, shift_assignment_id
                ) VALUES (
                    :id, :dev, :uid, :cid, :rid, :plate, 'OPEN', :occ, 'CREW', :said
                )
                """
            ),
            {
                "id": sh_id,
                "dev": dev_id,
                "uid": crew_id,
                "cid": company_id,
                "rid": route_id,
                "plate": plate,
                "occ": occ - timedelta(minutes=10),
                "said": sa_id,
            },
        )
        conn.execute(
            text("INSERT INTO trips (id, shift_id, direction, started_at) VALUES (:id, :sid, 'OUT', :occ)"),
            {"id": tr_id, "sid": sh_id, "occ": occ - timedelta(minutes=5)},
        )
        conn.execute(
            text(
                """
                INSERT INTO scan_logs (
                    id, device_id, trip_id, user_id, method, tap, stop_seq, mode,
                    fare_charged, fare_rule_applied, pos_result, scanned_at, cap_fare, concession
                ) VALUES (
                    :id, :dev, :tid, :uid, 'QR', 'ON', 1, 'ONLINE',
                    7000, 'FLAT', 'GREEN', :occ, 7000, 'NONE'
                )
                """
            ),
            {"id": sc_id, "dev": dev_id, "tid": tr_id, "uid": user_id, "occ": occ},
        )
    return sc_id


def test_support_ticket_attachments_validation_and_access():
    e = _setup()
    h_it = _headers(e["it"].user_id)
    h_other_it = _headers(e["other_it"].user_id)
    h_crew = _headers(e["crew"], "staff")
    other_crew = _mk_user("CREW", company_id=e["cid"])
    h_other_crew = _headers(other_crew, "staff")

    # 1. Invalid magic bytes rejected
    r_bad = client.post(
        f"/api/v1/admin/support-tickets/{e['tid']}/messages",
        headers=h_it,
        json={"body": "Thử ảnh giả", "images_base64": [FAKE_B64]},
    )
    assert r_bad.status_code == 422, r_bad.text
    assert r_bad.json()["code"] == "ATTACHMENT_INVALID_TYPE"

    # 2. Too many images rejected
    r_many = client.post(
        f"/api/v1/admin/support-tickets/{e['tid']}/messages",
        headers=h_it,
        json={"body": "Quá 5 ảnh", "images_base64": [PNG_B64] * 6},
    )
    assert r_many.status_code == 422, r_many.text

    # 3. Oversized image rejected
    too_big = base64.b64encode(
        PNG_BYTES + b"\x00" * (get_settings().concession_document_max_bytes + 1)
    ).decode("ascii")
    r_big = client.post(
        f"/api/v1/admin/support-tickets/{e['tid']}/messages",
        headers=h_it,
        json={"body": "Ảnh quá lớn", "images_base64": [too_big]},
    )
    assert r_big.status_code == 422, r_big.text
    assert r_big.json()["code"] == "ATTACHMENT_TOO_LARGE"

    # 4. Valid PNG + WebP attached by IT
    r_ok = client.post(
        f"/api/v1/admin/support-tickets/{e['tid']}/messages",
        headers=h_it,
        json={"body": "Xem ảnh hướng dẫn", "images_base64": [f"data:image/png;base64,{PNG_B64}", WEBP_B64]},
    )
    assert r_ok.status_code == 201, r_ok.text
    msgs = r_ok.json()["messages"]
    assert len(msgs) == 1
    atts = msgs[0]["attachments"]
    assert [a["content_type"] for a in atts] == ["image/png", "image/webp"]

    att_id = atts[0]["id"]
    dl_admin = client.get(
        f"/api/v1/admin/support-tickets/{e['tid']}/attachments/{att_id}",
        headers=h_it,
    )
    assert dl_admin.status_code == 200
    assert dl_admin.content == PNG_BYTES
    assert dl_admin.headers["content-type"] == "image/png"
    assert dl_admin.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in dl_admin.headers["cache-control"]

    # Owner crew can download
    dl_crew = client.get(
        f"/api/v1/staff/support-tickets/{e['tid']}/attachments/{att_id}",
        headers=h_crew,
    )
    assert dl_crew.status_code == 200
    assert dl_crew.content == PNG_BYTES

    # Cross-company IT and other crew cannot download
    assert (
        client.get(
            f"/api/v1/admin/support-tickets/{e['tid']}/attachments/{att_id}",
            headers=h_other_it,
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/staff/support-tickets/{e['tid']}/attachments/{att_id}",
            headers=h_other_crew,
        ).status_code
        == 404
    )

    # 5. Staff creates new ticket with JPEG attachment
    r_staff_ticket = client.post(
        "/api/v1/staff/support-tickets",
        headers=h_crew,
        json={"kind": "DEVICE", "description": "Màn hình POS bị sọc", "images_base64": [JPEG_B64]},
    )
    assert r_staff_ticket.status_code == 201, r_staff_ticket.text
    t2 = r_staff_ticket.json()
    assert len(t2["attachments"]) == 1
    att2_id = t2["attachments"][0]["id"]

    # Attachment from ticket 2 is NOT accessible under ticket 1
    assert (
        client.get(
            f"/api/v1/admin/support-tickets/{e['tid']}/attachments/{att2_id}",
            headers=h_it,
        ).status_code
        == 404
    )
    dl_t2 = client.get(
        f"/api/v1/admin/support-tickets/{t2['id']}/attachments/{att2_id}",
        headers=h_it,
    )
    assert dl_t2.status_code == 200
    assert dl_t2.content == JPEG_BYTES


def test_complaint_attachments_and_rbac():
    e = _setup()
    pax1 = _mk_user("PASSENGER")
    pax2 = _mk_user("PASSENGER")
    care = _mk_user("MANAGER", scope="CENTER_CARE")
    ops = _mk_user("MANAGER", scope="CENTER_OPS")
    admin = _mk_user("ADMIN")

    scan_id = _mk_scan(pax1, e["cid"], e["crew"])
    h_pax1 = _headers(pax1, "passenger")
    h_pax2 = _headers(pax2, "passenger")
    h_care = _headers(care)
    h_ops = _headers(ops)
    h_admin = _headers(admin)

    created = client.post(
        "/api/v1/passenger/complaints",
        headers=h_pax1,
        json={
            "scan_ids": [str(scan_id)],
            "reason": "WRONG_FARE",
            "description": "Bị trừ sai giá vé",
            "images_base64": [JPEG_B64],
        },
    )
    assert created.status_code == 201, created.text
    comp = created.json()
    assert len(comp["attachments"]) == 1
    att_id = comp["attachments"][0]["id"]

    # Passenger list includes attachment metadata
    plist = client.get("/api/v1/passenger/complaints", headers=h_pax1).json()["items"]
    assert plist[0]["attachments"][0]["id"] == att_id

    # Admin detail includes attachment metadata
    detail = client.get(f"/api/v1/admin/complaints/{comp['id']}", headers=h_care)
    assert detail.status_code == 200
    assert detail.json()["attachments"][0]["id"] == att_id

    # Authorized downloads
    assert (
        client.get(
            f"/api/v1/passenger/complaints/{comp['id']}/attachments/{att_id}",
            headers=h_pax1,
        ).content
        == JPEG_BYTES
    )
    assert (
        client.get(
            f"/api/v1/admin/complaints/{comp['id']}/attachments/{att_id}",
            headers=h_care,
        ).content
        == JPEG_BYTES
    )
    assert (
        client.get(
            f"/api/v1/admin/complaints/{comp['id']}/attachments/{att_id}",
            headers=h_admin,
        ).content
        == JPEG_BYTES
    )

    # Unauthorized downloads
    assert (
        client.get(
            f"/api/v1/passenger/complaints/{comp['id']}/attachments/{att_id}",
            headers=h_pax2,
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/admin/complaints/{comp['id']}/attachments/{att_id}",
            headers=h_ops,
        ).status_code
        == 403
    )


def test_absence_attachments_and_company_isolation():
    e = _setup()
    h_crew = _headers(e["crew"], "staff")
    h_mgr = _headers(e["mgr"])
    other_cid = e["other"]
    other_mgr = _mk_user("MANAGER", scope="COMPANY", company_id=other_cid)
    h_other_mgr = _headers(other_mgr)
    other_crew = _mk_user("CREW", company_id=e["cid"])
    h_other_crew = _headers(other_crew, "staff")

    today = date.today() + timedelta(days=5)
    created = client.post(
        "/api/v1/staff/absences",
        headers=h_crew,
        json={
            "from_date": today.isoformat(),
            "to_date": today.isoformat(),
            "kind": "SICK",
            "reason": "Sốt cao có giấy khám",
            "images_base64": [PNG_B64],
        },
    )
    assert created.status_code == 201, created.text
    ab = created.json()
    assert len(ab["attachments"]) == 1
    att_id = ab["attachments"][0]["id"]

    # Admin list includes attachments
    alist = client.get("/api/v1/admin/absences", headers=h_mgr).json()["items"]
    found = next(x for x in alist if x["id"] == ab["id"])
    assert found["attachments"][0]["id"] == att_id

    # Owner and company manager can download
    assert (
        client.get(
            f"/api/v1/staff/absences/{ab['id']}/attachments/{att_id}",
            headers=h_crew,
        ).content
        == PNG_BYTES
    )
    assert (
        client.get(
            f"/api/v1/admin/absences/{ab['id']}/attachments/{att_id}",
            headers=h_mgr,
        ).content
        == PNG_BYTES
    )

    # Other crew and other company manager blocked
    assert (
        client.get(
            f"/api/v1/staff/absences/{ab['id']}/attachments/{att_id}",
            headers=h_other_crew,
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/admin/absences/{ab['id']}/attachments/{att_id}",
            headers=h_other_mgr,
        ).status_code
        == 404
    )


def test_ekyc_resubmit_deletes_old_cccd_images_after_commit():
    pax1 = _mk_user("PASSENGER")
    pax2 = _mk_user("PASSENGER")
    h1 = _headers(pax1, "passenger")
    h2 = _headers(pax2, "passenger")
    root = Path(get_settings().uploads_dir) / "concessions"

    cccd1 = f"079{pax1.int % 1000000000:09d}"
    cccd2 = f"079{pax2.int % 1000000000:09d}"

    # First submission
    r1 = client.post(
        "/api/v1/passenger/ekyc/verify",
        headers=h1,
        json={
            "cccd_number": cccd1,
            "birth_year": 1995,
            "qr_verified": False,
            "cccd_front_base64": PNG_B64,
            "cccd_back_base64": JPEG_B64,
        },
    )
    assert r1.status_code == 200, r1.text
    old_front, old_back = _sql(
        "SELECT cccd_front_image_url, cccd_back_image_url FROM users WHERE id = :u", u=pax1
    )[0]
    assert old_front and old_back
    assert (root / old_front).is_file()
    assert (root / old_back).is_file()

    # Bind cccd2 to pax2 so a conflict test can run next
    r_p2 = client.post(
        "/api/v1/passenger/ekyc/verify",
        headers=h2,
        json={
            "cccd_number": cccd2,
            "birth_year": 1994,
            "qr_verified": False,
            "cccd_front_base64": PNG_B64,
        },
    )
    assert r_p2.status_code == 200, r_p2.text

    # Conflict resubmit by pax1 must NOT delete old committed images
    before_files = set(p.name for p in root.glob("*")) if root.exists() else set()
    r_conflict = client.post(
        "/api/v1/passenger/ekyc/verify",
        headers=h1,
        json={
            "cccd_number": cccd2,
            "birth_year": 1995,
            "qr_verified": False,
            "cccd_front_base64": JPEG_B64,
        },
    )
    assert r_conflict.status_code == 409, r_conflict.text
    assert (root / old_front).is_file()
    assert (root / old_back).is_file()
    after_conflict_files = set(p.name for p in root.glob("*")) if root.exists() else set()
    assert before_files == after_conflict_files

    # Valid resubmit by pax1 replaces images and removes old files after commit
    r2 = client.post(
        "/api/v1/passenger/ekyc/verify",
        headers=h1,
        json={
            "cccd_number": cccd1,
            "birth_year": 1995,
            "qr_verified": False,
            "cccd_front_base64": JPEG_B64,
        },
    )
    assert r2.status_code == 200, r2.text
    new_front, new_back = _sql(
        "SELECT cccd_front_image_url, cccd_back_image_url FROM users WHERE id = :u", u=pax1
    )[0]
    assert new_front and new_front != old_front
    assert new_back is None
    assert (root / new_front).is_file()
    assert not (root / old_front).exists()
    assert not (root / old_back).exists()
