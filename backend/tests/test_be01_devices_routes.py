from __future__ import annotations

import base64
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import get_app_engine
from app.core.security import hash_password
from app.main import app


def _make_ec_keypair() -> tuple[ec.EllipticCurvePrivateKey, str]:
    priv = ec.generate_private_key(ec.SECP256R1())
    pub_der = priv.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    return priv, base64.b64encode(pub_der).decode("ascii")


def _sign_nonce(priv: ec.EllipticCurvePrivateKey, nonce: str) -> str:
    sig = priv.sign(nonce.encode("utf-8"), ec.ECDSA(hashes.SHA256()))
    return base64.b64encode(sig).decode("ascii")


def _create_company(name: str, status: str = "ACTIVE") -> uuid.UUID:
    cid = uuid.uuid4()
    code = cid.hex[:8]
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO transport_companies (
                    id, name, business_code, address, legal_representative,
                    license_no, license_issued_at, license_issuer, license_document_url, status
                ) VALUES (
                    :id, :name, :bc, 'TP.HCM', 'Đại diện',
                    :lic, CURRENT_DATE, 'Sở GTVT', 'local://lic', :status
                )
                """
            ),
            {"id": cid, "name": name, "bc": f"BC-{code}", "lic": f"LIC-{code}", "status": status},
        )
    return cid


def _create_user_with_role(
    *,
    role: str,
    scope: str | None = None,
    company_id: uuid.UUID | None = None,
    password: str = "TestPass@123",
    username: str | None = None,
    phone: str | None = None,
    full_name: str = "Test User",
) -> tuple[uuid.UUID, str, str]:
    uid = uuid.uuid4()
    uname = username or f"u_{uid.hex[:8]}"
    ph = phone or f"09{uid.int % 100_000_000:08d}"
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO users (id, phone, username, password_hash, full_name, company_id, status)
                VALUES (:id, :phone, :username, :pw, :name, :cid, 'ACTIVE')
                """
            ),
            {
                "id": uid,
                "phone": ph,
                "username": uname,
                "pw": hash_password(password),
                "name": full_name,
                "cid": company_id,
            },
        )
        conn.execute(
            text("INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :role, :scope)"),
            {"uid": uid, "role": role, "scope": scope},
        )
    return uid, uname, ph


def _login_admin(client: TestClient, username: str, password: str = "TestPass@123") -> str:
    r1 = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert d1["otp_required"] is True
    r2 = client.post(
        "/api/v1/admin/auth/login",
        json={
            "username": username,
            "password": password,
            "challenge_id": d1["challenge_id"],
            "otp_code": d1["dev_otp"],
        },
    )
    assert r2.status_code == 200, r2.text
    return r2.json()["access_token"]


def _add_today_shift(user_id: uuid.UUID, company_id: uuid.UUID) -> uuid.UUID:
    aid = uuid.uuid4()
    now = datetime.now(timezone.utc)
    start_at = now.replace(hour=5, minute=30, second=0, microsecond=0)
    end_at = start_at + timedelta(hours=8)
    with get_app_engine().begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO shift_assignments (
                    id, company_id, user_id, role, duty, pos_holder,
                    work_date, start_at, end_at, status
                ) VALUES (
                    :id, :cid, :uid, 'CREW', 'ATTENDANT', TRUE,
                    CURRENT_DATE, :start_at, :end_at, 'PUBLISHED'
                )
                """
            ),
            {"id": aid, "cid": company_id, "uid": user_id, "start_at": start_at, "end_at": end_at},
        )
    return aid


def _get_pos_proof(client: TestClient, priv: ec.EllipticCurvePrivateKey, pub_b64: str) -> dict[str, str]:
    ch = client.post("/api/v1/pos/devices/challenge", json={"public_key": pub_b64})
    assert ch.status_code == 200, ch.text
    data = ch.json()
    return {
        "public_key": pub_b64,
        "challenge_id": data["challenge_id"],
        "signature": _sign_nonce(priv, data["nonce"]),
    }


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


def test_challenge_single_use_and_bad_signature(client: TestClient) -> None:
    priv, pub_b64 = _make_ec_keypair()
    other_priv, _ = _make_ec_keypair()

    ch = client.post("/api/v1/pos/devices/challenge", json={"public_key": pub_b64})
    assert ch.status_code == 200
    cid = ch.json()["challenge_id"]
    nonce = ch.json()["nonce"]

    # Bad signature from a different private key -> 400 DEVICE_PROOF_INVALID
    bad = client.post(
        "/api/v1/pos/auth/login",
        json={
            "username": "nobody",
            "password": "wrong",
            "device": {
                "public_key": pub_b64,
                "challenge_id": cid,
                "signature": _sign_nonce(other_priv, nonce),
            },
        },
    )
    assert bad.status_code == 400
    assert bad.json()["code"] == "DEVICE_PROOF_INVALID"

    # Nonce was consumed once -> replay with correct signature still fails
    replay = client.post(
        "/api/v1/pos/auth/login",
        json={
            "username": "nobody",
            "password": "wrong",
            "device": {
                "public_key": pub_b64,
                "challenge_id": cid,
                "signature": _sign_nonce(priv, nonce),
            },
        },
    )
    assert replay.status_code == 400
    assert replay.json()["code"] == "DEVICE_PROOF_INVALID"


def test_pos_enrollment_approve_claim_once_and_revoke(client: TestClient) -> None:
    c1 = _create_company(f"SAMCO-{uuid.uuid4().hex[:4]}")
    c2 = _create_company(f"HTX-{uuid.uuid4().hex[:4]}")
    crew_id, crew_u, _ = _create_user_with_role(role="CREW", company_id=c1, full_name="Tài Xế A")
    _, it1_u, _ = _create_user_with_role(role="IT", company_id=c1, full_name="IT A")
    _, it2_u, _ = _create_user_with_role(role="IT", company_id=c2, full_name="IT B")
    _, mgr1_u, _ = _create_user_with_role(role="MANAGER", scope="COMPANY", company_id=c1, full_name="QL A")

    priv, pub_b64 = _make_ec_keypair()

    # 1. Crew without shift today -> 403 NO_SHIFT_TODAY
    no_shift = client.post(
        "/api/v1/pos/auth/login",
        json={
            "username": crew_u,
            "password": "TestPass@123",
            "device": _get_pos_proof(client, priv, pub_b64),
        },
    )
    assert no_shift.status_code == 403
    assert no_shift.json()["code"] == "NO_SHIFT_TODAY"

    # 2. Add shift today -> PENDING with NO token/cert/hmac
    _add_today_shift(crew_id, c1)
    pending = client.post(
        "/api/v1/pos/auth/login",
        json={
            "username": crew_u,
            "password": "TestPass@123",
            "device": _get_pos_proof(client, priv, pub_b64),
        },
    )
    assert pending.status_code == 200, pending.text
    pdata = pending.json()
    assert pdata["device_status"] == "PENDING"
    assert "access_token" not in pdata
    assert "refresh_token" not in pdata
    assert "hmac_key" not in pdata
    assert "cccd_hash_key" not in pdata
    enrollment_id = pdata["enrollment_id"]

    # 3. IT of another company cannot approve -> 404
    it2_tok = _login_admin(client, it2_u)
    cross = client.post(
        "/api/v1/admin/devices/approve",
        headers={"Authorization": f"Bearer {it2_tok}"},
        json={"items": [{"device_id": enrollment_id, "name": "POS-HACK"}]},
    )
    assert cross.status_code == 404

    # 4. Manager approve without emergency_reason -> 400 REASON_REQUIRED
    mgr1_tok = _login_admin(client, mgr1_u)
    no_reason = client.post(
        "/api/v1/admin/devices/approve",
        headers={"Authorization": f"Bearer {mgr1_tok}"},
        json={"items": [{"device_id": enrollment_id, "name": "POS-EMG"}]},
    )
    assert no_reason.status_code == 400
    assert no_reason.json()["code"] == "REASON_REQUIRED"

    # 5. IT of same company approves
    it1_tok = _login_admin(client, it1_u)
    ok_app = client.post(
        "/api/v1/admin/devices/approve",
        headers={"Authorization": f"Bearer {it1_tok}"},
        json={"items": [{"device_id": enrollment_id, "name": "POS-001"}]},
    )
    assert ok_app.status_code == 200, ok_app.text
    assert ok_app.json()["results"][0]["ok"] is True

    # 6. First claim succeeds with token, cert, hmac_key, cccd_hash_key
    claim1 = client.post(
        f"/api/v1/pos/devices/enrollments/{enrollment_id}/claim",
        json=_get_pos_proof(client, priv, pub_b64),
    )
    assert claim1.status_code == 200, claim1.text
    c1_data = claim1.json()
    assert c1_data["device_status"] == "ACTIVE"
    assert c1_data["access_token"]
    assert c1_data["hmac_key"]
    assert c1_data["cccd_hash_key"]
    assert c1_data["device"]["certificate"]
    pos_tok = c1_data["access_token"]

    # 7. Second claim MUST fail (single-use!)
    claim2 = client.post(
        f"/api/v1/pos/devices/enrollments/{enrollment_id}/claim",
        json=_get_pos_proof(client, priv, pub_b64),
    )
    assert claim2.status_code == 410

    # 8. IT revokes device -> existing POS token immediately gets 403 DEVICE_REVOKED
    rev = client.post(
        f"/api/v1/admin/devices/{enrollment_id}/revoke",
        headers={"Authorization": f"Bearer {it1_tok}"},
        json={"reason": "Mất máy khi thử nghiệm"},
    )
    assert rev.status_code == 200, rev.text

    after_rev = client.post(
        "/api/v1/pos/auth/logout",
        headers={"Authorization": f"Bearer {pos_tok}"},
    )
    assert after_rev.status_code in (401, 403)

    # 9. IT prepares a new device -> PREPARED with NO token
    prep_priv, prep_pub = _make_ec_keypair()
    prep = client.post(
        "/api/v1/pos/auth/login",
        json={
            "username": it1_u,
            "password": "TestPass@123",
            "device": _get_pos_proof(client, prep_priv, prep_pub),
            "device_name": "POS-PREP-1",
        },
    )
    assert prep.status_code == 200, prep.text
    assert prep.json()["device_status"] == "PREPARED"
    assert "access_token" not in prep.json()


def test_passenger_device_single_active_and_change_otp(client: TestClient) -> None:
    phone = f"09{uuid.uuid4().int % 100_000_000:08d}"
    r_req = client.post("/api/v1/passenger/auth/otp/request", json={"phone": phone})
    assert r_req.status_code == 200
    r_ver = client.post(
        "/api/v1/passenger/auth/otp/verify",
        json={
            "phone": phone,
            "challenge_id": r_req.json()["challenge_id"],
            "code": r_req.json()["dev_otp"],
        },
    )
    assert r_ver.status_code == 200
    tok = r_ver.json()["access_token"]
    headers = {"Authorization": f"Bearer {tok}"}

    priv1, pub1 = _make_ec_keypair()
    ch1 = client.post("/api/v1/passenger/devices/challenge", headers=headers, json={"public_key": pub1})
    assert ch1.status_code == 200
    reg1 = client.post(
        "/api/v1/passenger/devices",
        headers=headers,
        json={
            "public_key": pub1,
            "challenge_id": ch1.json()["challenge_id"],
            "signature": _sign_nonce(priv1, ch1.json()["nonce"]),
            "device_label": "Phone 1",
        },
    )
    assert reg1.status_code == 200, reg1.text
    dev1_id = reg1.json()["device_id"]

    # Second device without OTP -> 409 DEVICE_CHANGE_REQUIRED
    priv2, pub2 = _make_ec_keypair()
    ch2 = client.post("/api/v1/passenger/devices/challenge", headers=headers, json={"public_key": pub2})
    reg2_fail = client.post(
        "/api/v1/passenger/devices",
        headers=headers,
        json={
            "public_key": pub2,
            "challenge_id": ch2.json()["challenge_id"],
            "signature": _sign_nonce(priv2, ch2.json()["nonce"]),
            "device_label": "Phone 2",
        },
    )
    assert reg2_fail.status_code == 409
    assert reg2_fail.json()["code"] == "DEVICE_CHANGE_REQUIRED"

    # Request CHANGE_DEVICE OTP and register Phone 2
    otp_ch = client.post("/api/v1/passenger/devices/change-otp", headers=headers)
    assert otp_ch.status_code == 200
    ch3 = client.post("/api/v1/passenger/devices/challenge", headers=headers, json={"public_key": pub2})
    reg2_ok = client.post(
        "/api/v1/passenger/devices",
        headers=headers,
        json={
            "public_key": pub2,
            "challenge_id": ch3.json()["challenge_id"],
            "signature": _sign_nonce(priv2, ch3.json()["nonce"]),
            "device_label": "Phone 2",
            "change": {
                "challenge_id": otp_ch.json()["challenge_id"],
                "code": otp_ch.json()["dev_otp"],
            },
        },
    )
    assert reg2_ok.status_code == 200, reg2_ok.text
    with get_app_engine().connect() as conn:
        old_status = conn.execute(
            text("SELECT status FROM devices WHERE id = :id"), {"id": uuid.UUID(dev1_id)}
        ).scalar_one()
    assert old_status == "REVOKED"


def test_public_routes_seeded_and_ordered(client: TestClient) -> None:
    # Đảm bảo có ít nhất 1 tuyến để kiểm cấu trúc nếu DB test chưa chạy seed
    with get_app_engine().connect() as conn:
        cnt = conn.execute(text("SELECT COUNT(*) FROM routes")).scalar_one()
    if cnt == 0:
        rid = uuid.uuid4()
        fg = uuid.uuid4()
        s1, s2 = uuid.uuid4(), uuid.uuid4()
        with get_app_engine().begin() as conn:
            conn.execute(text("INSERT INTO fare_groups (id, name) VALUES (:id, :n)"), {"id": fg, "n": f"FG-{fg.hex[:6]}"})
            conn.execute(
                text("INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from) VALUES (:id, :fg, 7000, :vf)"),
                {"id": uuid.uuid4(), "fg": fg, "vf": date.today()},
            )
            conn.execute(
                text("INSERT INTO routes (id, network, ref, name) VALUES (:id, 'HCMC_BUS', :ref, 'Tuyến Test')"),
                {"id": rid, "ref": f"T{rid.hex[:3]}"},
            )
            conn.execute(
                text("INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, valid_from) VALUES (:id, :rid, :fg, 'FLAT', :vf)"),
                {"id": uuid.uuid4(), "rid": rid, "fg": fg, "vf": date.today()},
            )
            conn.execute(text("INSERT INTO stops (id, name, lat, lng) VALUES (:id, 'Trạm 1', 10.77, 106.70)"), {"id": s1})
            conn.execute(text("INSERT INTO stops (id, name, lat, lng) VALUES (:id, 'Trạm 2', 10.78, 106.71)"), {"id": s2})
            conn.execute(
                text("INSERT INTO route_stops (route_id, direction, seq, stop_id, valid_from) VALUES (:r, 'OUT', 1, :s1, :vf), (:r, 'OUT', 2, :s2, :vf), (:r, 'BACK', 1, :s2, :vf), (:r, 'BACK', 2, :s1, :vf)"),
                {"r": rid, "s1": s1, "s2": s2, "vf": date.today()},
            )

    res = client.get("/api/v1/passenger/public/routes")
    assert res.status_code == 200
    items = res.json()["items"]
    assert len(items) >= 1
    first_id = items[0]["id"]

    det = client.get(f"/api/v1/passenger/public/routes/{first_id}")
    assert det.status_code == 200
    d = det.json()
    assert d["listed_fare"] >= 0
    for dr in d["directions"]:
        seqs = [s["seq"] for s in dr["stops"]]
        assert seqs == sorted(seqs)


def test_admin_me_companies_and_new_be01_endpoints(client: TestClient) -> None:
    c1 = _create_company(f"C1-{uuid.uuid4().hex[:4]}")
    _, it_u, _ = _create_user_with_role(role="IT", company_id=c1, full_name="IT Test")
    _, mgr_u, _ = _create_user_with_role(role="MANAGER", scope="COMPANY", company_id=c1, full_name="QL Test")
    crew_id, _, _ = _create_user_with_role(role="CREW", company_id=c1, full_name="NV Test")

    it_tok = _login_admin(client, it_u)
    mgr_tok = _login_admin(client, mgr_u)
    it_h = {"Authorization": f"Bearer {it_tok}"}
    mgr_h = {"Authorization": f"Bearer {mgr_tok}"}

    me = client.get("/api/v1/admin/me", headers=it_h)
    assert me.status_code == 200
    assert me.json()["company"]["id"] == str(c1)

    comps = client.get("/api/v1/admin/companies", headers=it_h)
    assert comps.status_code == 200
    assert len(comps.json()["items"]) >= 1

    # PATCH user
    upd = client.patch(
        f"/api/v1/admin/users/{crew_id}",
        headers=it_h,
        json={"full_name": "NV Đã Sửa", "roles": [{"role": "CREW", "scope": None}, {"role": "CASHIER", "scope": None}]},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["full_name"] == "NV Đã Sửa"

    # offboard-check
    chk = client.get(f"/api/v1/admin/users/{crew_id}/offboard-check", headers=it_h)
    assert chk.status_code == 200
    assert chk.json()["can_offboard"] is True

    # phone-change -> reject-phone-change
    new_phone = f"09{uuid.uuid4().int % 100_000_000:08d}"
    req_ph = client.post(
        f"/api/v1/admin/users/{crew_id}/phone-change",
        headers=it_h,
        json={"new_phone": new_phone, "reason": "Mất SIM"},
    )
    assert req_ph.status_code == 200
    rej_ph = client.post(
        f"/api/v1/admin/users/{crew_id}/reject-phone-change",
        headers=mgr_h,
        json={"reason": "Chưa xác minh"},
    )
    assert rej_ph.status_code == 200
    assert rej_ph.json()["pending_phone"] is None

    # password-reset-link
    rst = client.post(f"/api/v1/admin/users/{crew_id}/password-reset-link", headers=it_h)
    assert rst.status_code == 200

    # report-wrong-company revokes session
    rep = client.post(
        "/api/v1/admin/auth/report-wrong-company",
        headers=it_h,
        json={"claimed_company_id": str(c1)},
    )
    assert rep.status_code == 200
    after_rep = client.get("/api/v1/admin/me", headers=it_h)
    assert after_rep.status_code == 401
