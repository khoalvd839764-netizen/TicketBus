"""Kiểm lại gói BigUpdate qua API và database thật: mở khóa, tra cứu, eKYC, báo mất, đổi xe, lương,
chuyển giao tuyến, Force Update, SOS, xe, yêu cầu hỗ trợ."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core import app_version
from app.core.database import get_app_engine
from app.main import app
from app.modules.fare_wallet.infrastructure.repository import FareWalletRepository
from app.modules.identity.application.be13_service import _hash_cccd
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository
from test_dot10_be12 import _login_staff, _seed_staff_env
from test_dot6_fixes import JPEG, _buy_day, _one, _passenger, _route, _shift, _sql
from test_review_part1_counter import _login_and_open, _otp_verify, _setup_env
from test_ts01_be02_be03 import _create_company, _create_user, _login_admin

client = TestClient(app)
TZ = ZoneInfo("Asia/Ho_Chi_Minh")


# ---------- Helpers ----------
def _admin(role: str, scope: str | None = None, company_id: uuid.UUID | None = None) -> dict[str, str]:
    _, username, _ = _create_user(role=role, scope=scope, company_id=company_id)
    return {"Authorization": f"Bearer {_login_admin(client, username)}"}


def _care() -> dict[str, str]:
    return _admin("MANAGER", "CENTER_CARE")


def _ops() -> dict[str, str]:
    return _admin("MANAGER", "CENTER_OPS")


def _company_mgr(cid: uuid.UUID) -> dict[str, str]:
    return _admin("MANAGER", "COMPANY", cid)


def _company() -> uuid.UUID:
    return _create_company(f"BU-{uuid.uuid4().hex[:8]}")


def _cccd() -> str:
    return f"0790{uuid.uuid4().int % 10**8:08d}"


def _vehicle(cid: uuid.UUID) -> tuple[uuid.UUID, str]:
    vid, plate = uuid.uuid4(), f"51B-{uuid.uuid4().hex[:6].upper()}"
    _sql(
        "INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status) "
        "VALUES (:i, :c, :p, 45, :b, '2030-12-31', 'ACTIVE')",
        i=vid, c=cid, p=plate, b=f"PH-{plate}",
    )
    return vid, plate


def _assignment(cid, *, user=None, plate=None, role="CREW", duty="ATTENDANT", start=None, hours=8, status="PUBLISHED") -> uuid.UUID:
    sa = uuid.uuid4()
    start = start or datetime.now(timezone.utc) + timedelta(days=3)
    user = user or _create_user(role=role, company_id=cid)[0]
    _sql(
        "INSERT INTO shift_assignments (id, user_id, company_id, vehicle_plate, work_date, role, duty, pos_holder, "
        "start_at, end_at, status) VALUES (:i, :u, :c, :p, :d, :r, :du, FALSE, :s, :e, :st)",
        i=sa, u=user, c=cid, p=plate, d=start.astimezone(TZ).date(), r=role,
        du=None if role == "CASHIER" else duty, s=start, e=start + timedelta(hours=hours), st=status,
    )
    return sa


# ---------- 3: không còn liên kết thẻ từ App ----------
def test_passenger_cannot_create_card():
    pax = _passenger(client, money=0, phone_device=False)
    res = client.post("/api/v1/passenger/cards/link", headers=pax["headers"], json={"card_uid": "ABCDEF12"})
    assert res.status_code in (404, 405), res.text
    assert _one("SELECT count(*) FROM physical_cards WHERE owner_user_id = :u", u=pax["id"]) == 0


# ---------- 4: mở khóa tài khoản ----------
def test_unblock_keeps_row_and_reaches_pos_as_removal():
    pax = _passenger(client, money=0, phone_device=False)
    care = _care()
    url = f"/api/v1/admin/blocked/users/{pax['id']}/unblock"
    body = {"reason": "Đã xác minh khách"}
    assert client.post(url, headers=pax["headers"], json=body).status_code == 403
    assert client.post(url, headers=care, json={"reason": "x"}).status_code == 422
    assert client.post(url, headers=care, json=body).status_code == 404

    with Session(get_app_engine()) as db:
        FareWalletRepository(db).add_user_debt_blacklist(pax["id"])
        db.commit()
    since = _one("SELECT MAX(version) FROM blacklist")
    _sql("UPDATE wallets SET debt_balance = 5000 WHERE id = :w", w=pax["wallet"])
    blocked = client.post(url, headers=care, json=body)
    assert blocked.status_code == 409 and blocked.json()["code"] == "USER_HAS_DEBT", blocked.text

    _sql("UPDATE wallets SET debt_balance = 0 WHERE id = :w", w=pax["wallet"])
    ok = client.post(url, headers=care, json=body)
    assert ok.status_code == 200 and ok.json()["removed_count"] == 1, ok.text
    with Session(get_app_engine()) as db:
        upserts, removals = PosOpsRepository(db).get_blacklist_entries(since_version=since)
    assert {"target_type": "USER", "match_key": str(pax["id"])} in removals
    assert all(u["match_key"] != str(pax["id"]) for u in upserts)
    assert _one("SELECT count(*) FROM audit_logs WHERE action = 'UNBLOCK_USER' AND entity_id = :i", i=pax["id"]) == 1
    assert client.post(url, headers=care, json=body).status_code == 404


# ---------- 5, 6: tra cứu khách và số dư sau giao dịch ----------
def test_lookup_exact_phone_balance_and_masked_audit():
    pax = _passenger(client, money=50_000, phone_device=False)
    uid = f"LK{uuid.uuid4().hex[:10].upper()}"
    card = uuid.uuid4()
    _sql(
        "INSERT INTO physical_cards (id, uid, owner_user_id, card_type, deposit_amount, status) "
        "VALUES (:i, :c, :u, 'STANDARD', 20000, 'ACTIVE')",
        i=card, c=uid, u=pax["id"],
    )
    _sql(
        "INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key, created_at) "
        "VALUES (:i, :w, 'CARD_DEPOSIT', 20000, :k, now() + interval '1 second')",
        i=uuid.uuid4(), w=pax["wallet"], k=uuid.uuid4().hex,
    )
    care = _care()
    url = "/api/v1/admin/center/passengers/lookup"

    def found(q: str) -> list[dict]:
        res = client.get(url, headers=care, params={"q": q, "reason": "COMPLAINT"})
        assert res.status_code == 200, res.text
        return [i for i in res.json()["items"] if i["user_id"] == str(pax["id"])]

    # B4: bước tìm không trả số dư, thẻ, lịch sử; bước chi tiết mới trả theo lý do
    hit = found(pax["phone"])
    assert len(hit) == 1 and "wallet_balance" not in hit[0] and "cards" not in hit[0]
    assert hit[0]["phone_masked"].endswith(pax["phone"][-3:]) and pax["phone"] not in json.dumps(hit)
    detail = client.get(
        f"/api/v1/admin/center/passengers/{pax['id']}",
        headers=care,
        params={"reason": "COMPLAINT"},
    )
    assert detail.status_code == 200, detail.text
    d = detail.json()
    assert d["wallet_balance"] == 50_000
    assert d["cards"][0]["uid_suffix"] == uid[-4:]
    assert found(pax["phone"][:7]) == [] and found(pax["phone"][-6:]) == []
    assert found(uid[-4:])
    assert client.get(url, headers=care, params={"q": "%%", "reason": "COMPLAINT"}).json()["items"] == []
    assert client.get(url, headers=care, params={"q": "__", "reason": "COMPLAINT"}).json()["items"] == []
    assert client.get(url, headers=_ops(), params={"q": "ab", "reason": "COMPLAINT"}).status_code == 403
    assert _one("SELECT count(*) FROM audit_logs WHERE action = 'CENTER_PASSENGER_LOOKUP'") > 0
    assert _one("SELECT count(*) FROM audit_logs WHERE after::text LIKE :p", p=f"%{pax['phone']}%") == 0

    history = client.get("/api/v1/passenger/wallet/transactions", headers=pax["headers"]).json()["items"]
    assert [(t["type"], t["balance_after"]) for t in history] == [("CARD_DEPOSIT", 50_000), ("TOPUP", 50_000)]


# ---------- 7: giá vé kỳ hiển thị đúng số sẽ trừ ----------
def test_pass_price_shown_equals_price_charged_for_student():
    pax = _passenger(client)
    _sql("UPDATE users SET concession = 'STUDENT', concession_until = DATE '2099-09-30' WHERE id = :u", u=pax["id"])
    bought = _buy_day(client, pax)
    assert bought.status_code in (200, 201), bought.text
    options = client.get("/api/v1/passenger/passes/options", headers=pax["headers"]).json()["items"]
    day = next(o for o in options if o["kind"] == "DAY" and o["fare_group_id"] is None)
    spent = -_one("SELECT SUM(amount) FROM wallet_transactions WHERE wallet_id = :w AND amount < 0", w=pax["wallet"])
    assert day["price"] == spent == day["original_price"] * 50 // 100 // 1000 * 1000
    assert day["student_percent"] == 50
    # Hủy vé hoàn đúng số đã trả, không hoàn giá gốc
    assert client.post(f"/api/v1/passenger/passes/{bought.json()['id']}/cancel", headers=pax["headers"]).status_code == 200
    assert _one("SELECT amount FROM wallet_transactions WHERE wallet_id = :w AND type = 'PASS_REFUND'", w=pax["wallet"]) == spent
    # Hết hạn ưu đãi thì về giá gốc
    _sql("UPDATE users SET concession_until = DATE '2020-09-30' WHERE id = :u", u=pax["id"])
    options = client.get("/api/v1/passenger/passes/options", headers=pax["headers"]).json()["items"]
    expired = next(o for o in options if o["id"] == day["id"])
    assert expired["price"] == expired["original_price"] == day["original_price"] and expired["student_percent"] == 0


# ---------- 8: eKYC ----------
def _verify(pax: dict, **extra):
    body = {"cccd_number": extra.pop("number", None) or _cccd(), "birth_year": 1990, **extra}
    return client.post("/api/v1/passenger/ekyc/verify", headers=pax["headers"], json=body)


def _me(pax: dict) -> dict:
    return client.get("/api/v1/passenger/me", headers=pax["headers"]).json()


def test_ekyc_does_not_trust_client():
    pax = _passenger(client, money=0, phone_device=False)
    no_image = _verify(pax, birth_year=1950)
    assert no_image.status_code == 422 and no_image.json()["code"] == "CCCD_IMAGE_REQUIRED", no_image.text
    assert _verify(pax, birth_date="2999-01-01").status_code == 422
    assert _verify(pax, cccd_front_base64="aGVsbG8=").status_code == 422
    assert _me(pax)["ekyc_status"] == "NONE"
    # Người thường: thiếu ảnh hoặc không quét QR thì chờ duyệt
    for extra in ({}, {"qr_verified": True}, {"cccd_front_base64": JPEG}):
        assert _verify(pax, **extra).json()["ekyc_status"] == "PENDING_REVIEW", extra
    ok = _verify(pax, qr_verified=True, cccd_front_base64=JPEG, hometown="Huế", birth_date="1990-05-06", birth_year=2000)
    assert ok.json()["ekyc_status"] == "AUTO_APPROVED" and ok.json()["birth_year"] == 1990, ok.text
    # Lần nộp mới thay hẳn lần cũ
    assert _verify(pax).status_code == 200
    assert _one(
        "SELECT count(*) FROM users WHERE id = :u AND cccd_front_image_url IS NULL AND hometown IS NULL AND birth_date IS NULL",
        u=pax["id"],
    ) == 1


def _ekyc_row(care: dict, pax: dict, status: str = "") -> dict | None:
    items = client.get("/api/v1/admin/ekyc-profiles", params={"status": status}, headers=care).json()["items"]
    return next((i for i in items if i["user_id"] == str(pax["id"])), None)


def test_ekyc_resubmit_is_flagged_until_approved():
    pax = _passenger(client, money=0, phone_device=False)
    care = _care()
    base = f"/api/v1/admin/ekyc-profiles/{pax['id']}"
    titles = "SELECT string_agg(title, '|' ORDER BY created_at) FROM notifications WHERE user_id = :u AND kind = 'EKYC_REVIEW'"
    number = _cccd()
    assert _verify(pax, number=number, cccd_front_base64=JPEG, qr_verified=True).json()["ekyc_status"] == "AUTO_APPROVED"
    assert _ekyc_row(care, pax)["resubmitted"] is False
    assert client.post(f"{base}/revoke", headers=care, json={"reason": "Ảnh bị mờ"}).status_code == 200
    me = _me(pax)
    assert (me["ekyc_status"], me["ekyc_revoked_reason"]) == ("REVOKED", "Ảnh bị mờ")
    assert _ekyc_row(care, pax, "RESUBMITTED") is None

    # Quét QR lại đúng vẫn chờ người duyệt, web thấy là đã bổ sung kèm lý do lần trước
    assert _verify(pax, number=number, cccd_front_base64=JPEG, qr_verified=True).json()["ekyc_status"] == "PENDING_REVIEW"
    row = _ekyc_row(care, pax, "RESUBMITTED")
    assert row and row["resubmitted"] and row["ekyc_revoked_reason"] == "Ảnh bị mờ" and row["submitted_at"]
    # Bổ sung chưa đạt thì yêu cầu tiếp, chữ báo khác với thu hồi
    assert client.post(f"{base}/revoke", headers=care, json={"reason": "Thiếu mặt sau"}).status_code == 200
    assert _one(titles, u=pax["id"]) == "Xác minh danh tính bị thu hồi|Hồ sơ danh tính cần bổ sung"
    assert _verify(pax, number=number, cccd_front_base64=JPEG).status_code == 200
    assert client.post(f"{base}/approve", headers=care).status_code == 200
    row = _ekyc_row(care, pax)
    assert row["ekyc_status"] == "APPROVED" and row["resubmitted"] is False and row["ekyc_revoked_reason"] is None


def test_ekyc_review_revoke_and_images():
    pax = _passenger(client, money=0, phone_device=False)
    care, ops = _care(), _ops()
    base = f"/api/v1/admin/ekyc-profiles/{pax['id']}"
    reason = {"reason": "Ảnh không khớp người"}
    sent = _verify(pax, birth_year=1950, cccd_front_base64=JPEG, qr_verified=True)
    assert sent.json()["ekyc_status"] == "PENDING_REVIEW" and sent.json()["concession"] == "NONE", sent.text

    for query in ("", "?status=PENDING_REVIEW"):
        listed = client.get(f"/api/v1/admin/ekyc-profiles{query}", headers=care)
        assert listed.status_code == 200, listed.text
        assert any(i["user_id"] == str(pax["id"]) and i["has_front_image"] for i in listed.json()["items"])
        for item in listed.json()["items"]:  # không lẫn tài khoản nhân viên, quản trị
            assert _one("SELECT count(*) FROM user_roles WHERE user_id = :u AND role = 'PASSENGER'", u=item["user_id"]) > 0
    assert client.get("/api/v1/admin/ekyc-profiles", headers=ops).status_code == 403

    image = client.get(f"{base}/images/front", headers=care)
    assert image.status_code == 200 and image.content.startswith(b"\xff\xd8\xff"), image.text
    assert image.headers["content-type"] == "image/jpeg"
    assert client.get(f"{base}/images/back", headers=care).status_code == 404
    assert client.get(f"{base}/images/selfie", headers=care).status_code == 422
    assert client.get(f"{base}/images/front", headers=ops).status_code == 403
    assert client.get(f"{base}/images/front", headers=pax["headers"]).status_code == 403
    assert _one("SELECT count(*) FROM audit_logs WHERE action = 'EKYC_IMAGE_VIEW' AND entity_id = :u", u=pax["id"]) == 1

    assert client.post(f"{base}/approve", headers=ops).status_code == 403
    seen = {"submitted_at": _ekyc_row(care, pax)["submitted_at"]}
    assert _verify(pax, birth_year=1950, cccd_front_base64=JPEG).status_code == 200
    stale = client.post(f"{base}/approve", headers=care, json=seen)
    assert (stale.status_code, stale.json()["code"]) == (409, "EKYC_CHANGED")
    ok = client.post(f"{base}/approve", headers=care, json={"submitted_at": _ekyc_row(care, pax)["submitted_at"]})
    assert ok.status_code == 200 and ok.json()["concession"] == "ELDERLY", ok.text
    again = client.post(f"{base}/approve", headers=care)
    assert again.status_code == 409 and again.json()["code"] == "EKYC_NOT_PENDING"
    since = _me(pax)["concession"]["since"]

    # Nộp lại: chờ duyệt nhưng giữ ưu đãi đang có
    assert _verify(pax, birth_year=1950, cccd_front_base64=JPEG).json()["ekyc_status"] == "PENDING_REVIEW"
    assert _me(pax)["concession"] == {**_me(pax)["concession"], "kind": "ELDERLY", "since": since}

    assert client.post(f"{base}/revoke", headers=ops, json=reason).status_code == 403
    assert client.post(f"{base}/revoke", headers=care, json=reason).status_code == 200
    twice = client.post(f"{base}/revoke", headers=care, json=reason)
    assert twice.status_code == 409 and twice.json()["code"] == "EKYC_ALREADY_REVOKED"
    me = _me(pax)
    assert (me["ekyc_status"], me["ekyc_revoked_reason"], me["concession"]) == ("REVOKED", reason["reason"], None)
    assert _one("SELECT concession_since FROM users WHERE id = :u", u=pax["id"]) is None
    # Đã bị thu hồi thì không còn đường tự duyệt, kể cả nộp nhiều lần
    for _ in range(2):
        assert _verify(pax, qr_verified=True, cccd_front_base64=JPEG).json()["ekyc_status"] == "PENDING_REVIEW"
    assert _one("SELECT count(*) FROM notifications WHERE user_id = :u AND kind = 'EKYC_REVIEW'", u=pax["id"]) == 2


def test_student_application_cccd_document():
    pax = _passenger(client, money=0, phone_device=False)
    year = datetime.now(TZ).year
    body = {"school": "ĐH Bách khoa", "school_year": f"{year}-{year + 1}", "document_base64": JPEG, "cccd_document_base64": JPEG}
    res = client.post("/api/v1/passenger/concession-applications", headers=pax["headers"], json=body)
    assert res.status_code == 201, res.text
    assert res.json()["has_cccd_document"] is True
    mine = client.get("/api/v1/passenger/concession-applications", headers=pax["headers"]).json()["items"]
    assert mine[0]["has_cccd_document"] is True
    care = _care()
    url = f"/api/v1/admin/concession-applications/{res.json()['id']}/cccd-document"
    assert client.get(url, headers=care).content.startswith(b"\xff\xd8\xff")
    assert client.get(url, headers=pax["headers"]).status_code == 403
    assert client.get(url.replace(res.json()["id"], str(uuid.uuid4())), headers=care).status_code == 404


# ---------- 8 (quầy) và 9: báo mất bằng CCCD ----------
def test_counter_concession_and_report_lost_by_cccd():
    env = _setup_env()
    hdr = _login_and_open(client, env)
    year = datetime.now(TZ).year
    res = client.post(
        "/api/v1/counter/concession-applications",
        headers=hdr,
        json={
            "user_id": str(env["pax_id"]), "school": "ĐH Sư phạm", "school_year": f"{year}-{year + 1}",
            "document_base64": JPEG, "cccd_document_base64": JPEG,
        },
    )
    assert res.status_code == 201 and res.json()["has_cccd_document"], res.text

    card = uuid.uuid4()
    _sql(
        "INSERT INTO physical_cards (id, uid, owner_user_id, card_type, deposit_amount, status) "
        "VALUES (:i, :c, :u, 'STANDARD', 20000, 'ACTIVE')",
        i=card, c=f"RL{card.hex[:10]}", u=env["pax_id"],
    )
    url = f"/api/v1/counter/cards/{card}/report-lost"
    number = _cccd()

    def code(body: dict) -> str:
        r = client.post(url, headers=hdr, json=body)
        assert r.status_code == 422, r.text
        return r.json()["code"]

    assert code({}) == "VALIDATION_ERROR"
    assert code({"cccd_number": number, "otp_challenge_id": str(uuid.uuid4())}) == "VALIDATION_ERROR"
    assert code({"cccd_number": number[:4]}) == "VALIDATION_ERROR"
    assert code({"cccd_number": number}) == "CCCD_NOT_MATCHED"  # chủ thẻ chưa gắn CCCD
    _sql("UPDATE users SET cccd_hash = :h WHERE id = :u", h=_hash_cccd(number), u=env["pax_id"])
    assert code({"cccd_number": _cccd()}) == "CCCD_NOT_MATCHED"

    first = client.post(url, headers=hdr, json={"cccd_number": number})
    assert first.status_code == 200, first.text
    retry = client.post(url, headers=hdr, json={"cccd_number": number})
    assert retry.status_code == 200 and retry.json()["locked_at"] == first.json()["locked_at"], retry.text
    after = _one("SELECT after::text FROM audit_logs WHERE action = 'COUNTER_CARD_REPORT_LOST' AND entity_id = :c", c=card)
    assert json.loads(after)["method"] == "CCCD"
    assert _one("SELECT count(*) FROM audit_logs WHERE after::text LIKE :p OR before::text LIKE :p", p=f"%{number}%") == 0
    # Làm lại thẻ vẫn cần OTP
    reissue = client.post(
        f"/api/v1/counter/cards/{card}/reissue",
        headers={**hdr, "Idempotency-Key": uuid.uuid4().hex},
        json={"new_card_uid": f"NEW{uuid.uuid4().hex[:8]}"},
    )
    assert reissue.status_code == 422
    assert _otp_verify(client, hdr, env["p_pax"], "REPORT_LOST")


# ---------- 10: đổi xe ----------
def test_swap_vehicle_moves_whole_crew_and_never_touches_open_shift():
    cid = _company()
    mgr = _company_mgr(cid)
    _, old = _vehicle(cid)
    _, spare = _vehicle(cid)
    _, busy = _vehicle(cid)
    start = datetime.now(timezone.utc) + timedelta(days=5)
    driver = _assignment(cid, plate=old, duty="DRIVER", start=start)
    attendant = _assignment(cid, plate=old, start=start + timedelta(hours=1))
    _assignment(cid, plate=busy, start=start)
    url = f"/api/v1/admin/dispatch/{driver}/swap-vehicle"

    assert client.post(url, headers=_company_mgr(_company()), json={"vehicle_plate": spare}).status_code == 404
    assert client.post(url, headers=_ops(), json={"vehicle_plate": spare}).status_code == 403
    taken = client.post(url, headers=mgr, json={"vehicle_plate": busy})
    assert taken.status_code == 409 and taken.json()["code"] == "VEHICLE_BUSY", taken.text

    res = client.post(url, headers=mgr, json={"vehicle_plate": spare.lower()})
    assert res.status_code == 200, res.text
    assert res.json()["updated_assignments"] == 2 and res.json()["vehicle_plate"] == spare
    assert "updated_open_shifts" not in res.json()
    for sa in (driver, attendant):
        assert _one("SELECT vehicle_plate FROM shift_assignments WHERE id = :i", i=sa) == spare
    assert _one("SELECT count(*) FROM notifications WHERE data->>'assignment_id' IN (:a, :b)", a=str(driver), b=str(attendant)) == 2

    # Một người trong tổ đã mở ca thì không tách tổ
    _sql("UPDATE shift_assignments SET status = 'OPEN' WHERE id = :i", i=attendant)
    for target in (driver, attendant):
        locked = client.post(f"/api/v1/admin/dispatch/{target}/swap-vehicle", headers=mgr, json={"vehicle_plate": old})
        assert locked.status_code == 409 and locked.json()["code"] == "ASSIGNMENT_NOT_CHANGEABLE", locked.text
    assert _one("SELECT vehicle_plate FROM shift_assignments WHERE id = :i", i=driver) == spare


# ---------- 11: lương theo giờ ----------
def test_hourly_pay_uses_actual_hours_only_for_cashier():
    env = _seed_staff_env()
    cid = env["comp_id"]
    mgr = _company_mgr(cid)
    _sql("DELETE FROM pay_rates WHERE company_id = :c", c=cid)
    for duty, rate in (("DRIVER", 40_000), ("CASHIER", 30_000)):
        _sql(
            "INSERT INTO pay_rates (id, company_id, duty, unit, rate, valid_from) VALUES (:i, :c, :d, 'HOUR', :r, '2025-01-01')",
            i=uuid.uuid4(), c=cid, d=duty, r=rate,
        )
    _sql("UPDATE user_roles SET role = 'CASHIER' WHERE user_id = :u", u=env["u2"])
    start = datetime(2026, 11, 10, 1, 0, tzinfo=timezone.utc)
    _assignment(cid, user=env["u1"], duty="DRIVER", start=start)
    cashier_sa = _assignment(cid, user=env["u2"], role="CASHIER", start=start, status="DONE")
    for offset, hours in ((0, 2), (3, 3)):  # hai ca quầy trong một phân công
        opened = start + timedelta(hours=offset)
        _sql(
            "INSERT INTO shifts (id, user_id, device_id, role, company_id, opened_at, closed_at, shift_assignment_id, status) "
            "VALUES (:i, :u, :d, 'CASHIER', :c, :o, :cl, :sa, 'CLOSED')",
            i=uuid.uuid4(), u=env["u2"], d=env["dev_id"], c=cid, o=opened, cl=opened + timedelta(hours=hours), sa=cashier_sa,
        )

    web = client.get("/api/v1/admin/payroll/preview?month=2026-11", headers=mgr).json()["items"]
    by_user = {i["user_id"]: (i["hours"], i["estimated_pay"]) for i in web}
    assert by_user[str(env["u1"])] == (8.0, 320_000)
    assert by_user[str(env["u2"])] == (5.0, 150_000)
    for username, expected in ((env["un1"], 320_000), (env["un2"], 150_000)):
        hdr = {"Authorization": f"Bearer {_login_staff(client, username, env['pw'])}"}
        pay = client.get("/api/v1/staff/payroll?month=2026-11", headers=hdr).json()
        assert pay["total_estimated_pay"] == expected, pay


# ---------- 12: chuyển giao tuyến ----------
def _contract(cid: uuid.UUID, rid: uuid.UUID, start, end) -> str:
    contract, number = uuid.uuid4(), f"HD-{uuid.uuid4().hex[:10]}"
    _sql(
        "INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on) "
        "VALUES (:i, :c, :n, 'ORDER', 'QD', :s, :e)",
        i=contract, c=cid, n=number, s=start, e=end,
    )
    _sql("INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) VALUES (:i, :r, :s, :e)",
         i=contract, r=rid, s=start, e=end)
    return number


def test_route_transfer_validation_and_apply():
    ops, admin = _ops(), _admin("ADMIN")
    old, new, suspended = _company(), _company(), _company()
    _sql("UPDATE transport_companies SET status = 'SUSPENDED' WHERE id = :i", i=suspended)
    rid = _route()["id"]
    today = datetime.now(TZ).date()
    number = _contract(old, rid, today - timedelta(days=30), today + timedelta(days=300))
    _sql("UPDATE routes SET company_id = :c WHERE id = :r", c=old, r=rid)
    handover = today + timedelta(days=10)
    base = {"to_company_id": str(new), "handover_date": handover.isoformat(), "ends_on": (today + timedelta(days=400)).isoformat()}

    def create(headers=ops, **change):
        return client.post(
            "/api/v1/admin/change-requests",
            headers=headers,
            json={"kind": "COMPANY", "target_key": f"route_transfer:{rid}", "after": {**base, **change},
                  "reason": "Chuyển giao", "submit": True},
        )

    for change in (
        {"to_company_id": "khong-phai-uuid"},
        {"to_company_id": str(suspended)},
        {"to_company_id": str(old)},
        {"handover_date": (today - timedelta(days=1)).isoformat()},
        {"award_type": "KHAC"},
    ):
        bad = create(**change)
        assert bad.status_code == 422, (change, bad.text)
    dup = create(contract_no=number)
    assert dup.status_code == 409 and dup.json()["code"] == "CONTRACT_NO_EXISTS", dup.text
    assert create(headers=_care()).status_code == 403

    made = create()
    assert made.status_code == 201, made.text
    ok = client.post(f"/api/v1/admin/change-requests/{made.json()['id']}/approve", headers=admin)
    assert ok.status_code == 200, ok.text
    assert _one(
        "SELECT cr.valid_to FROM contract_routes cr JOIN company_contracts cc ON cc.id = cr.contract_id "
        "WHERE cr.route_id = :r AND cc.company_id = :c", r=rid, c=old,
    ) == handover - timedelta(days=1)
    assert _one("SELECT company_id FROM routes WHERE id = :r", r=rid) == old  # chưa tới ngày bàn giao

    again = create(to_company_id=str(_company()), handover_date=(handover + timedelta(days=20)).isoformat())
    assert again.status_code == 409 and again.json()["code"] == "ROUTE_HAS_FUTURE_CONTRACT", again.text


# ---------- 13: Force Update ----------
def test_app_version_never_locks_without_downloadable_apk(tmp_path, monkeypatch):
    monkeypatch.setattr(app_version, "APPS_JSON_PATHS", (tmp_path / "apps.json",))
    monkeypatch.setenv("APP_MIN_VERSION", "")
    monkeypatch.setenv("APP_FORCE_UPDATE", "")

    def get(name: str) -> dict:
        res = client.get("/api/v1/app-version", params={"app_name": name})
        assert res.status_code == 200, res.text
        return res.json()

    empty = get("pos")
    assert (empty["latest_version"], empty["min_supported_version"], empty["force_update"]) == ("0.0.0", "0.0.0", False)
    (tmp_path / "apps.json").write_text(json.dumps([{"id": "pos", "file": "ticketbus-pos.apk", "version": "1.2.0"}]))
    assert get("pos")["force_update"] is False  # có khai báo nhưng chưa có tệp
    (tmp_path / "ticketbus-pos.apk").write_bytes(b"apk")
    ready = get("pos")
    assert (ready["latest_version"], ready["min_supported_version"], ready["force_update"]) == ("1.2.0", "1.2.0", True)
    assert get("staff")["latest_version"] == "0.0.0"
    monkeypatch.setenv("APP_MIN_VERSION", "1.0.0")
    monkeypatch.setenv("APP_FORCE_UPDATE", "false")
    relaxed = get("pos")
    assert (relaxed["min_supported_version"], relaxed["force_update"]) == ("1.0.0", False)
    assert client.get("/api/v1/app-version", params={"app_name": "la"}).status_code == 422


def test_old_app_cannot_sign_in_but_pos_can_still_finish(tmp_path, monkeypatch):
    pax = _passenger(client)
    monkeypatch.setattr(app_version, "APPS_JSON_PATHS", (tmp_path / "apps.json",))
    monkeypatch.setenv("APP_MIN_VERSION", "")
    monkeypatch.setenv("APP_FORCE_UPDATE", "")
    apps = ("passenger", "pos", "counter", "staff")
    (tmp_path / "apps.json").write_text(json.dumps([{"id": a, "file": f"{a}.apk", "version": "0.2.1"} for a in apps]))
    for a in apps:
        (tmp_path / f"{a}.apk").write_bytes(b"apk")

    def code(path: str, version: str | None) -> int:
        headers = {"X-App-Version": version} if version else {}
        return client.post(f"/api/v1/{path}", json={}, headers=headers).status_code

    # 0.1.0 không gửi phiên bản: 401 để app tự đăng xuất; bản sau đã có màn bắt cập nhật nên không bị đăng xuất
    for path in ("passenger/auth/refresh", "staff/auth/refresh"):
        assert (code(path, None), code(path, "0.2.0")) == (401, 426), path
    me = "/api/v1/passenger/me"
    kicked = client.get(me, headers=pax["headers"])
    assert (kicked.status_code, kicked.json()["code"]) == (401, "APP_UPDATE_REQUIRED")
    assert client.get(me, headers={**pax["headers"], "X-App-Version": "0.2.0"}).status_code == 200
    # Khách đang đi vẫn gửi được xác nhận xuống xe; xem tuyến không cần đăng nhập
    late = client.post("/api/v1/passenger/exit-confirm", json={}, headers=pax["headers"])
    assert late.json().get("code") != "APP_UPDATE_REQUIRED"
    assert client.get("/api/v1/passenger/public/routes").status_code == 200

    for path in ("passenger/auth/otp/request", "staff/auth/login", "pos/auth/login", "counter/auth/login"):
        assert code(path, None) == code(path, "0.2.0") == 426, path
        assert code(path, "0.2.1") != 426 and code(path, "0.10.0") != 426, path
    # Máy đang mở ca còn phải kết ca, gửi nốt lượt; web không bị ảnh hưởng
    for path in ("pos/auth/refresh", "counter/auth/refresh", "pos/events/sync", "admin/auth/login"):
        assert code(path, None) != 426, path
    blocked = client.post("/api/v1/pos/auth/login", json={}).json()
    assert blocked["code"] == "APP_UPDATE_REQUIRED" and "/downloads/pos.apk" in blocked["detail"]
    monkeypatch.setenv("APP_FORCE_UPDATE", "false")
    assert code("pos/auth/login", None) != 426


# ---------- 14, 15: SOS ----------
def test_admin_reads_sos_but_cannot_handle_and_manager_marks_false_alarm():
    ctx = _shift(client, _route())
    company = _one("SELECT company_id FROM shifts WHERE id = :i", i=ctx["shift_id"])
    body = {"id": str(uuid.uuid4()), "shift_id": ctx["shift_id"], "pressed_at": datetime.now(timezone.utc).isoformat()}
    assert client.post("/api/v1/pos/incidents", headers=ctx["pos_headers"], json=body).status_code == 200
    admin, mgr = _admin("ADMIN"), _company_mgr(company)
    for url in ("/api/v1/admin/incidents", "/api/v1/admin/incidents/history"):
        res = client.get(url, headers=admin)
        assert res.status_code == 200 and body["id"] in [i["id"] for i in res.json()["items"]], res.text
        assert client.get(url, headers=_admin("IT", company_id=company)).status_code == 403
    url = f"/api/v1/admin/incidents/{body['id']}"
    assert client.post(f"{url}/ack", headers=admin).status_code == 403
    assert client.post(f"{url}/resolve", headers=admin, json={"note": "x"}).status_code == 403
    done = client.post(f"{url}/resolve", headers=mgr, json={"note": "Bấm nhầm", "false_alarm": True})
    assert done.status_code == 200 and done.json()["false_alarm"] is True, done.text
    assert _one("SELECT after->>'false_alarm' FROM audit_logs WHERE action = 'INCIDENT_RESOLVE' AND entity_id = :i", i=body["id"]) == "true"


# ---------- 16: ngừng xe phải có lý do ----------
def test_vehicle_deactivation_needs_reason():
    cid = _company()
    mgr = _company_mgr(cid)
    vid, _ = _vehicle(cid)
    url = f"/api/v1/admin/vehicles/{vid}"
    missing = client.patch(url, headers=mgr, json={"status": "INACTIVE", "reason": "  "})
    assert missing.status_code == 422 and missing.json()["code"] == "REASON_REQUIRED", missing.text
    assert client.patch(url, headers=mgr, json={"status": "INACTIVE", "reason": "x" * 501}).status_code == 422
    assert client.patch(url, headers=_ops(), json={"status": "INACTIVE", "reason": "Hỏng"}).status_code == 403
    assert client.patch(url, headers=mgr, json={"status": "INACTIVE", "reason": "Hỏng máy"}).status_code == 200
    assert _one("SELECT reason FROM audit_logs WHERE action = 'VEHICLE_UPDATE' AND entity_id = :i", i=vid) == "Hỏng máy"


# ---------- 17: IT tạo yêu cầu hỗ trợ ----------
def test_it_creates_ticket_only_inside_own_company():
    cid = _company()
    it = _admin("IT", company_id=cid)
    mine = _create_user(role="CREW", company_id=cid)[0]
    other = _create_user(role="CREW", company_id=_company())[0]
    url = "/api/v1/admin/support-tickets"
    body = {"kind": "DEVICE", "description": "Máy không lên nguồn", "for_user_id": str(mine)}
    made = client.post(url, headers=it, json=body)
    assert made.status_code == 201, made.text
    assert client.post(url, headers=it, json={**body, "for_user_id": str(other)}).status_code == 404
    assert client.post(url, headers=_admin("ADMIN"), json=body).status_code == 403
