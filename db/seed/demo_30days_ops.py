"""Tạo nhân sự, xe, thiết bị, hành khách, thẻ, lương và lịch chạy bổ sung cho demo 30 ngày."""
from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import text

from demo_30days_common import COMPANY_CODE, VN_TZ, det_id, dt_vn, hash_cccd, make_png_bytes, write_upload_file

# Tên hoàn toàn hư cấu cho dữ liệu mẫu
LAST_NAMES = [
    "Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng",
    "Bùi", "Đỗ", "Hồ", "Ngô", "Dương", "Lý",
]
MID_NAMES_M = ["Văn", "Minh", "Hoàng", "Đức", "Quốc", "Gia", "Hữu", "Thành", "Tuấn", "Anh"]
MID_NAMES_F = ["Thị", "Ngọc", "Thu", "Minh", "Thanh", "Phương", "Thảo", "Khánh", "Mỹ", "Hà"]
FIRST_NAMES_M = ["An", "Bảo", "Cường", "Dũng", "Đạt", "Hải", "Huy", "Khoa", "Long", "Nam", "Phúc", "Quân", "Sơn", "Tài", "Tùng", "Việt"]
FIRST_NAMES_F = ["Anh", "Bình", "Châu", "Dung", "Hà", "Hạnh", "Hương", "Lan", "Linh", "Mai", "Ngân", "Nhung", "Phương", "Quyên", "Thảo", "Trang", "Vy", "Yến"]


def _fictional_name(idx: int, female: bool) -> str:
    ln = LAST_NAMES[idx % len(LAST_NAMES)]
    if female:
        mn = MID_NAMES_F[(idx // 2) % len(MID_NAMES_F)]
        fn = FIRST_NAMES_F[(idx * 3 + 1) % len(FIRST_NAMES_F)]
    else:
        mn = MID_NAMES_M[(idx // 2) % len(MID_NAMES_M)]
        fn = FIRST_NAMES_M[(idx * 3 + 2) % len(FIRST_NAMES_M)]
    return f"{ln} {mn} {fn}"


@dataclass
class CompanyCtx:
    key: str
    id: uuid.UUID
    name: str
    mgr1_id: uuid.UUID
    mgr2_id: uuid.UUID
    it_id: uuid.UUID
    base_crew_id: uuid.UUID
    base_cashier_id: uuid.UUID
    route_refs: list[str]
    drivers: list[uuid.UUID] = field(default_factory=list)
    attendants: list[uuid.UUID] = field(default_factory=list)
    cashiers: list[uuid.UUID] = field(default_factory=list)
    active_plates: list[str] = field(default_factory=list)
    all_plates: list[str] = field(default_factory=list)
    pos_by_plate: dict[str, uuid.UUID] = field(default_factory=dict)
    exit_reader_by_plate: dict[str, uuid.UUID] = field(default_factory=dict)
    counter_devices: list[uuid.UUID] = field(default_factory=list)
    counter_locations: list[str] = field(default_factory=list)


@dataclass
class PassengerCtx:
    id: uuid.UUID
    wallet_id: uuid.UUID
    phone: str
    full_name: str
    kind: str  # NORMAL, STUDENT, ELDERLY, PARENT, DEBT, LOCKED
    concession: str
    birth_year: int
    cccd_hash: str | None = None
    card_id: uuid.UUID | None = None
    card_uid: str | None = None
    child_pass_id: uuid.UUID | None = None
    child_birth_date: date | None = None
    phone_device_id: uuid.UUID | None = None
    pass_id: uuid.UUID | None = None
    pass_kind: str | None = None
    pass_fg_id: uuid.UUID | None = None
    pass_route_ids: set[uuid.UUID] = field(default_factory=set)
    pass_valid_from: datetime | None = None
    pass_valid_until: datetime | None = None


@dataclass
class WorldCtx:
    today: date
    now: datetime
    admin1_id: uuid.UUID
    admin2_id: uuid.UUID
    center_mgr_id: uuid.UUID
    center_ops_id: uuid.UUID
    center_care_id: uuid.UUID
    fg_id: uuid.UUID
    companies: dict[str, CompanyCtx]
    routes_by_ref: dict[str, dict[str, Any]]
    stops_by_route_dir: dict[tuple[uuid.UUID, str], list[dict[str, Any]]]
    passengers: list[PassengerCtx]
    planned_trips_by_route: dict[tuple[uuid.UUID, str, str], list[dict[str, Any]]]


def _get_user_id(conn, username: str) -> uuid.UUID:
    uid = conn.execute(
        text("SELECT id FROM users WHERE username = :u"), {"u": username}
    ).scalar_one_or_none()
    if uid is None:
        raise RuntimeError(f"Thiếu tài khoản nền '{username}'. Hãy chạy seed_m1.py trước.")
    return uid


def _insert_user(
    conn,
    uid: uuid.UUID,
    *,
    phone: str,
    username: str | None,
    password_hash: str | None,
    full_name: str,
    company_id: uuid.UUID | None,
    role: str,
    role_scope: str | None = None,
    birth_year: int | None = None,
    birth_date: date | None = None,
    concession: str = "NONE",
    concession_until: date | None = None,
    cccd_hash_val: str | None = None,
    ekyc_verified: bool = False,
    ekyc_status: str = "NONE",
    status: str = "ACTIVE",
    created_by: uuid.UUID | None = None,
    approved_by: uuid.UUID | None = None,
    created_at: datetime | None = None,
    ekyc_reviewed_by: uuid.UUID | None = None,
    ekyc_reviewed_at: datetime | None = None,
    ekyc_submitted_at: datetime | None = None,
    cccd_front_image_url: str | None = None,
    cccd_back_image_url: str | None = None,
    hometown: str | None = None,
) -> uuid.UUID:
    conn.execute(
        text(
            """
            INSERT INTO users (
                id, phone, username, password_hash, full_name, company_id,
                cccd_hash, birth_year, birth_date, hometown, concession, concession_until,
                ekyc_verified, ekyc_status, ekyc_reviewed_by, ekyc_reviewed_at, ekyc_submitted_at,
                cccd_front_image_url, cccd_back_image_url,
                status, created_by, approved_by, created_at
            )
            VALUES (
                :id, :phone, :username, :password_hash, :full_name, :company_id,
                :cccd_hash, :birth_year, :birth_date, :hometown, :concession, :concession_until,
                :ekyc_verified, :ekyc_status, :ekyc_reviewed_by, :ekyc_reviewed_at, :ekyc_submitted_at,
                :cccd_front_image_url, :cccd_back_image_url,
                :status, :created_by, :approved_by, COALESCE(:created_at, now())
            )
            ON CONFLICT (id) DO NOTHING
            """
        ),
        {
            "id": uid,
            "phone": phone,
            "username": username,
            "password_hash": password_hash,
            "full_name": full_name,
            "company_id": company_id,
            "cccd_hash": cccd_hash_val,
            "birth_year": birth_year,
            "birth_date": birth_date,
            "hometown": hometown,
            "concession": concession,
            "concession_until": concession_until,
            "ekyc_verified": ekyc_verified,
            "ekyc_status": ekyc_status,
            "ekyc_reviewed_by": ekyc_reviewed_by,
            "ekyc_reviewed_at": ekyc_reviewed_at,
            "ekyc_submitted_at": ekyc_submitted_at,
            "cccd_front_image_url": cccd_front_image_url,
            "cccd_back_image_url": cccd_back_image_url,
            "status": status,
            "created_by": created_by,
            "approved_by": approved_by,
            "created_at": created_at,
        },
    )
    actual_uid = conn.execute(text("SELECT id FROM users WHERE id = :id"), {"id": uid}).scalar_one()
    conn.execute(
        text(
            "INSERT INTO user_roles (user_id, role, scope) VALUES (:uid, :role, :scope) "
            "ON CONFLICT DO NOTHING"
        ),
        {"uid": actual_uid, "role": role, "scope": role_scope},
    )
    return actual_uid


def _ensure_wallet(conn, user_id: uuid.UUID, key: str) -> uuid.UUID:
    wid = det_id("wallet", key)
    conn.execute(
        text("INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :uid, 0) ON CONFLICT (user_id) DO NOTHING"),
        {"id": wid, "uid": user_id},
    )
    return conn.execute(text("SELECT id FROM wallets WHERE user_id = :uid"), {"uid": user_id}).scalar_one()


def _insert_device(
    conn,
    dev_id: uuid.UUID,
    *,
    kind: str,
    name: str,
    status: str,
    company_id: uuid.UUID | None,
    user_id: uuid.UUID | None = None,
    vehicle_plate: str | None = None,
    counter_location: str | None = None,
    approved_by: uuid.UUID | None = None,
    approved_at: datetime | None = None,
    enrolled_by_user_id: uuid.UUID | None = None,
    enrolled_at: datetime | None = None,
    last_used_at: datetime | None = None,
    revoked_at: datetime | None = None,
    suspended_at: datetime | None = None,
    decision_note: str | None = None,
    battery_pct: int | None = None,
    pending_count: int | None = None,
    app_version: str | None = None,
    clock_offset_ms: int | None = None,
    cert_expires_at: datetime | None = None,
    blacklist_version: int | None = None,
    suspicious: bool = False,
) -> uuid.UUID:
    pub_key = f"DEMO30-PUBKEY-{dev_id}".encode("ascii")
    pairing = dev_id.hex[:6].upper()
    conn.execute(
        text(
            """
            INSERT INTO devices (
                id, kind, name, status, approved_by, approved_at, decision_note,
                enrolled_at, last_used_at, user_id, company_id, vehicle_plate,
                counter_location, public_key, cert_expires_at, revoked_at, suspended_at,
                suspicious, pairing_code, enrolled_by_user_id, status_reported_at,
                app_version, battery_pct, pending_count, blacklist_version, clock_offset_ms
            )
            VALUES (
                :id, :kind, :name, :status, :approved_by, :approved_at, :decision_note,
                COALESCE(:enrolled_at, now()), :last_used_at, :user_id, :company_id, :vehicle_plate,
                :counter_location, :public_key, :cert_expires_at, :revoked_at, :suspended_at,
                :suspicious, :pairing_code, :enrolled_by_user_id, :last_used_at,
                :app_version, :battery_pct, :pending_count, :blacklist_version, :clock_offset_ms
            )
            ON CONFLICT (id) DO NOTHING
            """
        ),
        {
            "id": dev_id,
            "kind": kind,
            "name": name,
            "status": status,
            "approved_by": approved_by,
            "approved_at": approved_at,
            "decision_note": decision_note,
            "enrolled_at": enrolled_at,
            "last_used_at": last_used_at,
            "user_id": user_id,
            "company_id": company_id,
            "vehicle_plate": vehicle_plate,
            "counter_location": counter_location,
            "public_key": pub_key,
            "cert_expires_at": cert_expires_at,
            "revoked_at": revoked_at,
            "suspended_at": suspended_at,
            "suspicious": suspicious,
            "pairing_code": pairing,
            "enrolled_by_user_id": enrolled_by_user_id,
            "app_version": app_version,
            "battery_pct": battery_pct,
            "pending_count": pending_count,
            "blacklist_version": blacklist_version,
            "clock_offset_ms": clock_offset_ms,
        },
    )
    return dev_id


def setup_world(
    conn,
    *,
    staff_pw_hash: str,
    cccd_key: bytes,
    today: date,
    now: datetime,
    uploads_dir: str | None = None,
) -> WorldCtx:
    admin1_id = _get_user_id(conn, "admin1")
    admin2_id = _get_user_id(conn, "admin2")
    center_mgr_id = _get_user_id(conn, "ql.trungtam")
    center_ops_id = _get_user_id(conn, "ql.khaithac")
    center_care_id = _get_user_id(conn, "ql.khachhang")

    fg_id = conn.execute(
        text("SELECT id FROM fare_groups WHERE name = 'Nội thành TP.HCM'")
    ).scalar_one()

    company_rows = conn.execute(
        text("SELECT id, name, business_code FROM transport_companies WHERE business_code IN ('0300481551', '0301950195')")
    ).mappings().all()
    by_code = {r["business_code"]: r for r in company_rows}
    if len(by_code) < 2:
        raise RuntimeError("Thiếu đơn vị SaigonBus hoặc Phương Trang từ seed_m1.py")

    samco_row = by_code["0300481551"]
    htx_row = by_code["0301950195"]

    routes_rows = conn.execute(
        text(
            "SELECT id, ref, name, company_id FROM routes "
            "WHERE ref IN ('01', '08', '19', '53', '150') AND network = 'Xe buýt Thành phố Hồ Chí Minh'"
        )
    ).mappings().all()
    if len(routes_rows) < 5:
        raise RuntimeError("Thiếu 5 tuyến mẫu (01, 08, 19, 53, 150). Hãy chạy seed_m1.py trước.")
    routes_by_ref = {r["ref"]: dict(r) for r in routes_rows}

    # Đọc danh sách trạm cho từng tuyến/chiều
    stops_by_route_dir: dict[tuple[uuid.UUID, str], list[dict[str, Any]]] = {}
    rs_rows = conn.execute(
        text(
            """
            SELECT rs.route_id, rs.direction, rs.seq, s.id AS stop_id, s.name, s.lat, s.lng
            FROM route_stops rs
            JOIN stops s ON s.id = rs.stop_id
            WHERE rs.route_id = ANY(:rids)
              AND rs.valid_from <= :today AND (rs.valid_to IS NULL OR rs.valid_to >= :today)
            ORDER BY rs.route_id, rs.direction, rs.seq
            """
        ),
        {"rids": [r["id"] for r in routes_rows], "today": today},
    ).mappings().all()
    for sr in rs_rows:
        stops_by_route_dir.setdefault((sr["route_id"], sr["direction"]), []).append(dict(sr))

    companies: dict[str, CompanyCtx] = {
        "samco": CompanyCtx(
            key="samco",
            id=samco_row["id"],
            name=samco_row["name"],
            mgr1_id=_get_user_id(conn, "ql.samco1"),
            mgr2_id=_get_user_id(conn, "ql.samco2"),
            it_id=_get_user_id(conn, "it.samco"),
            base_crew_id=_get_user_id(conn, "soatve.08"),
            base_cashier_id=_get_user_id(conn, "thungan.samco"),
            route_refs=[ref for ref in ("01", "08", "150") if routes_by_ref[ref]["company_id"] == samco_row["id"]],
            counter_locations=["Quầy Bến xe Bến Thành", "Quầy Bến xe Chợ Lớn"],
        ),
        "htx195": CompanyCtx(
            key="htx195",
            id=htx_row["id"],
            name=htx_row["name"],
            mgr1_id=_get_user_id(conn, "ql.htx1"),
            mgr2_id=_get_user_id(conn, "ql.htx2"),
            it_id=_get_user_id(conn, "it.htx"),
            base_crew_id=_get_user_id(conn, "soatve.19"),
            base_cashier_id=_get_user_id(conn, "thungan.htx"),
            route_refs=[ref for ref in ("19", "53") if routes_by_ref[ref]["company_id"] == htx_row["id"]],
            counter_locations=["Quầy Bến Thành - Cửa Đông", "Quầy Đại học Quốc gia"],
        ),
    }

    # Đảm bảo xe mặc định của seed_m1 có trong active_plates
    existing_veh = conn.execute(
        text("SELECT company_id, plate, status FROM vehicles WHERE plate IN ('51B-123.45', '51B-678.90')")
    ).mappings().all()
    for v in existing_veh:
        for c in companies.values():
            if c.id == v["company_id"]:
                c.all_plates.append(v["plate"])
                if v["status"] == "ACTIVE":
                    c.active_plates.append(v["plate"])

    # 1. Thêm 6 xe mới mỗi đơn vị (4 ACTIVE thường, 1 sắp hết phù hiệu, 1 bảo dưỡng INACTIVE)
    veh_specs = {
        "samco": [
            ("51B-201.11", 50, today + timedelta(days=420), "ACTIVE"),
            ("51B-201.12", 50, today + timedelta(days=365), "ACTIVE"),
            ("51B-201.13", 45, today + timedelta(days=500), "ACTIVE"),
            ("51B-201.14", 60, today + timedelta(days=290), "ACTIVE"),
            ("51B-201.15", 45, today + timedelta(days=12), "ACTIVE"),  # sắp hết phù hiệu
            ("51B-201.16", 45, today + timedelta(days=180), "INACTIVE"),  # bảo dưỡng
        ],
        "htx195": [
            ("51B-302.21", 45, today + timedelta(days=380), "ACTIVE"),
            ("51B-302.22", 50, today + timedelta(days=410), "ACTIVE"),
            ("51B-302.23", 45, today + timedelta(days=270), "ACTIVE"),
            ("51B-302.24", 50, today + timedelta(days=330), "ACTIVE"),
            ("51B-302.25", 45, today + timedelta(days=18), "ACTIVE"),  # sắp hết phù hiệu
            ("51B-302.26", 45, today + timedelta(days=120), "INACTIVE"),  # bảo dưỡng
        ],
    }
    for ckey, specs in veh_specs.items():
        comp = companies[ckey]
        for plate, seats, exp, status in specs:
            conn.execute(
                text(
                    """
                    INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status)
                    VALUES (:id, :cid, :plate, :seats, :badge, :exp, :status)
                    ON CONFLICT (plate) DO NOTHING
                    """
                ),
                {
                    "id": det_id("vehicle", plate),
                    "cid": comp.id,
                    "plate": plate,
                    "seats": seats,
                    "badge": f"PH-{plate}",
                    "exp": exp,
                    "status": status,
                },
            )
            if plate not in comp.all_plates:
                comp.all_plates.append(plate)
            if status == "ACTIVE" and plate not in comp.active_plates:
                comp.active_plates.append(plate)

    # 2. Thêm nhân sự mỗi đơn vị: 6 tài xế, 6 tiếp viên, 3 thu ngân (giữ nguyên tài khoản cũ)
    staff_created_at = dt_vn(today - timedelta(days=60), 9, 0)
    for cidx, (ckey, comp) in enumerate(companies.items()):
        phone_base = "0900100" if ckey == "samco" else "0900200"
        seq_no = 101
        for i in range(6):
            uid = det_id("staff", ckey, f"driver_{i+1}")
            uname = f"taixe.{ckey}.{i+1:02d}"
            _insert_user(
                conn,
                uid,
                phone=f"{phone_base}{seq_no:03d}",
                username=uname,
                password_hash=staff_pw_hash,
                full_name=_fictional_name(cidx * 40 + i, female=False),
                company_id=comp.id,
                role="CREW",
                birth_year=1982 + i * 2,
                ekyc_verified=True,
                ekyc_status="APPROVED",
                created_by=comp.it_id,
                approved_by=comp.mgr1_id,
                created_at=staff_created_at,
                ekyc_reviewed_by=comp.mgr1_id,
                ekyc_reviewed_at=staff_created_at + timedelta(hours=1),
                ekyc_submitted_at=staff_created_at,
            )
            comp.drivers.append(uid)
            seq_no += 1

        for i in range(6):
            uid = det_id("staff", ckey, f"attendant_{i+1}")
            uname = f"tiepvien.{ckey}.{i+1:02d}"
            _insert_user(
                conn,
                uid,
                phone=f"{phone_base}{seq_no:03d}",
                username=uname,
                password_hash=staff_pw_hash,
                full_name=_fictional_name(cidx * 40 + 12 + i, female=(i % 2 == 0)),
                company_id=comp.id,
                role="CREW",
                birth_year=1990 + i,
                ekyc_verified=True,
                ekyc_status="APPROVED",
                created_by=comp.it_id,
                approved_by=comp.mgr1_id,
                created_at=staff_created_at,
                ekyc_reviewed_by=comp.mgr1_id,
                ekyc_reviewed_at=staff_created_at + timedelta(hours=1),
                ekyc_submitted_at=staff_created_at,
            )
            comp.attendants.append(uid)
            seq_no += 1

        for i in range(3):
            uid = det_id("staff", ckey, f"cashier_{i+1}")
            uname = f"thungan.{ckey}.{i+1:02d}"
            _insert_user(
                conn,
                uid,
                phone=f"{phone_base}{seq_no:03d}",
                username=uname,
                password_hash=staff_pw_hash,
                full_name=_fictional_name(cidx * 40 + 25 + i, female=True),
                company_id=comp.id,
                role="CASHIER",
                birth_year=1993 + i,
                ekyc_verified=True,
                ekyc_status="APPROVED",
                created_by=comp.it_id,
                approved_by=comp.mgr1_id,
                created_at=staff_created_at,
                ekyc_reviewed_by=comp.mgr1_id,
                ekyc_reviewed_at=staff_created_at + timedelta(hours=1),
                ekyc_submitted_at=staff_created_at,
            )
            comp.cashiers.append(uid)
            seq_no += 1

    # 3. Thiết bị: POS cho từng xe active, EXIT_READER cho xe SaigonBus (tuyến 150), COUNTER, và máy PENDING/SUSPENDED/REVOKED/REJECTED
    enrolled_at = dt_vn(today - timedelta(days=45), 8, 30)
    last_seen = min(now - timedelta(minutes=15), dt_vn(today, max(0, now.hour), max(0, now.minute)))
    cert_exp = now + timedelta(days=300)

    for ckey, comp in companies.items():
        for idx, plate in enumerate(comp.active_plates):
            pos_id = det_id("device", "pos", ckey, plate)
            _insert_device(
                conn,
                pos_id,
                kind="POS",
                name=f"POS-{plate}",
                status="ACTIVE",
                company_id=comp.id,
                vehicle_plate=plate,
                approved_by=comp.mgr1_id,
                approved_at=enrolled_at + timedelta(hours=1),
                enrolled_by_user_id=comp.it_id,
                enrolled_at=enrolled_at,
                last_used_at=last_seen - timedelta(minutes=idx * 7),
                app_version="1.4.0",
                battery_pct=max(22, 92 - idx * 11),
                pending_count=0 if idx != 2 else 3,
                cert_expires_at=cert_exp,
                blacklist_version=12,
                clock_offset_ms=(idx - 2) * 180,
            )
            comp.pos_by_plate[plate] = pos_id

            # Đầu đọc cửa ra cho xe hoạt động tuyến 150 (SaigonBus) và 2 xe Phương Trang để thử nghiệm
            if ckey == "samco" or idx < 2:
                er_id = det_id("device", "exit_reader", ckey, plate)
                _insert_device(
                    conn,
                    er_id,
                    kind="EXIT_READER",
                    name=f"DR-{plate}",
                    status="ACTIVE",
                    company_id=comp.id,
                    vehicle_plate=plate,
                    approved_by=comp.mgr1_id,
                    approved_at=enrolled_at + timedelta(hours=2),
                    enrolled_by_user_id=comp.it_id,
                    enrolled_at=enrolled_at,
                    last_used_at=last_seen - timedelta(minutes=idx * 5 + 3),
                    app_version="1.4.0",
                    battery_pct=max(30, 88 - idx * 9),
                    pending_count=0,
                    cert_expires_at=cert_exp,
                    blacklist_version=12,
                    clock_offset_ms=50,
                )
                comp.exit_reader_by_plate[plate] = er_id

        for idx, loc in enumerate(comp.counter_locations):
            cid = det_id("device", "counter", ckey, idx + 1)
            _insert_device(
                conn,
                cid,
                kind="COUNTER",
                name=f"QUAY-{COMPANY_CODE[ckey]}-{idx+1:02d}",
                status="ACTIVE",
                company_id=comp.id,
                counter_location=loc,
                approved_by=comp.mgr1_id,
                approved_at=enrolled_at + timedelta(hours=1),
                enrolled_by_user_id=comp.it_id,
                enrolled_at=enrolled_at,
                last_used_at=last_seen - timedelta(minutes=10 + idx * 12),
                app_version="1.4.0",
                battery_pct=96,
                pending_count=0,
                cert_expires_at=cert_exp,
                blacklist_version=12,
                clock_offset_ms=20,
            )
            comp.counter_devices.append(cid)

        # Máy chờ duyệt, tạm khóa, thu hồi, từ chối
        _insert_device(
            conn,
            det_id("device", "pos_pending", ckey),
            kind="POS",
            name=f"POS-{COMPANY_CODE[ckey]}-CHO-DUYET",
            status="PENDING",
            company_id=comp.id,
            enrolled_by_user_id=comp.it_id,
            enrolled_at=now - timedelta(hours=6),
            app_version="1.4.0",
            battery_pct=78,
        )
        _insert_device(
            conn,
            det_id("device", "pos_suspended", ckey),
            kind="POS",
            name=f"POS-{COMPANY_CODE[ckey]}-TAM-KHOA",
            status="SUSPENDED",
            company_id=comp.id,
            vehicle_plate=comp.all_plates[-1],  # xe bảo dưỡng
            approved_by=comp.mgr1_id,
            approved_at=enrolled_at,
            enrolled_by_user_id=comp.it_id,
            enrolled_at=enrolled_at - timedelta(hours=2),
            suspended_at=now - timedelta(days=2),
            decision_note="Tạm khóa trong thời gian xe bảo dưỡng định kỳ.",
            last_used_at=now - timedelta(days=2, hours=1),
            app_version="1.3.8",
            battery_pct=41,
            pending_count=0,
            blacklist_version=10,
            clock_offset_ms=1450,
            suspicious=True,
        )
        _insert_device(
            conn,
            det_id("device", "pos_revoked", ckey),
            kind="POS",
            name=f"POS-{COMPANY_CODE[ckey]}-THU-HOI",
            status="REVOKED",
            company_id=comp.id,
            approved_by=comp.mgr1_id,
            approved_at=enrolled_at - timedelta(days=10),
            enrolled_by_user_id=comp.it_id,
            enrolled_at=enrolled_at - timedelta(days=11),
            revoked_at=now - timedelta(days=9),
            decision_note="Máy hỏng màn hình, đã thu hồi và đổi máy mới.",
            last_used_at=now - timedelta(days=9, hours=2),
            app_version="1.3.5",
            cert_expires_at=now - timedelta(days=9),
        )
        _insert_device(
            conn,
            det_id("device", "er_rejected", ckey),
            kind="EXIT_READER",
            name=f"DR-{COMPANY_CODE[ckey]}-TU-CHOI",
            status="REJECTED",
            company_id=comp.id,
            enrolled_by_user_id=comp.it_id,
            enrolled_at=now - timedelta(days=5),
            approved_by=comp.mgr1_id,
            approved_at=now - timedelta(days=4, hours=20),
            decision_note="Sai mã thiết bị đối chiếu của xe.",
            app_version="1.4.0",
        )

    # 4. Đảm bảo mọi tuyến đều có timetable (không đè lịch từ load_timetables)
    planned_trips_by_route: dict[tuple[uuid.UUID, str, str], list[dict[str, Any]]] = {}
    for ref, rinfo in routes_by_ref.items():
        rid = rinfo["id"]
        for day_type, hw in [("WEEKDAY", 20), ("SATURDAY", 25), ("SUNDAY_HOLIDAY", 30)]:
            for direction in ("OUT", "BACK"):
                existing_tt = conn.execute(
                    text(
                        """
                        SELECT id FROM timetables
                        WHERE route_id = :rid AND direction = :dir AND day_type = :dt
                          AND valid_from <= :today AND (valid_to IS NULL OR valid_to >= :today)
                        ORDER BY valid_from DESC LIMIT 1
                        """
                    ),
                    {"rid": rid, "dir": direction, "dt": day_type, "today": today},
                ).scalar_one_or_none()
                if existing_tt is None:
                    existing_tt = det_id("timetable", ref, day_type, direction)
                    rules = {"first_time": "05:30", "last_time": "20:30", "headway_min": hw, "duration_min": 50}
                    conn.execute(
                        text(
                            """
                            INSERT INTO timetables (id, route_id, direction, day_type, mode, headway_rules, valid_from)
                            VALUES (:id, :rid, :dir, :dt, 'HEADWAY', CAST(:rules AS jsonb), :vf)
                            ON CONFLICT (id) DO NOTHING
                            """
                        ),
                        {
                            "id": existing_tt,
                            "rid": rid,
                            "dir": direction,
                            "dt": day_type,
                            "rules": json.dumps(rules),
                            "vf": date(2025, 1, 1),
                        },
                    )
                    pt_count = conn.execute(
                        text("SELECT count(*) FROM planned_trips WHERE timetable_id = :tid"),
                        {"tid": existing_tt},
                    ).scalar_one()
                    if pt_count == 0:
                        m = 5 * 60 + 30
                        batch = []
                        while m <= 20 * 60 + 30:
                            dep = time(m // 60, m % 60)
                            arr_m = (m + 50) % (24 * 60)
                            arr = time(arr_m // 60, arr_m % 60)
                            batch.append({
                                "id": det_id("pt", existing_tt, m),
                                "tid": existing_tt,
                                "dep": dep,
                                "arr": arr,
                            })
                            m += hw
                        conn.execute(
                            text(
                                "INSERT INTO planned_trips (id, timetable_id, departure_time, arrival_time) "
                                "VALUES (:id, :tid, :dep, :arr) ON CONFLICT (id) DO NOTHING"
                            ),
                            batch,
                        )
                pts = conn.execute(
                    text(
                        "SELECT id, departure_time, arrival_time FROM planned_trips "
                        "WHERE timetable_id = :tid ORDER BY departure_time"
                    ),
                    {"tid": existing_tt},
                ).mappings().all()
                planned_trips_by_route[(rid, direction, day_type)] = [dict(p) for p in pts]

    # 5. Mốc thưởng và khoản riêng cho lương (pay_rates đã có từ seed_m2_be09_be10)
    month_first = date(today.year, today.month, 1)
    prev_month_first = (month_first - timedelta(days=1)).replace(day=1)
    for ckey, comp in companies.items():
        # Đảm bảo đơn giá tồn tại
        for duty, unit, rate in [("DRIVER", "TRIP", 80000), ("ATTENDANT", "TRIP", 55000), ("CASHIER", "HOUR", 45000)]:
            has_pr = conn.execute(
                text(
                    "SELECT 1 FROM pay_rates WHERE company_id = :cid AND duty = :duty "
                    "AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d) LIMIT 1"
                ),
                {"cid": comp.id, "duty": duty, "d": prev_month_first},
            ).scalar()
            if not has_pr:
                conn.execute(
                    text(
                        "INSERT INTO pay_rates (id, company_id, duty, unit, rate, valid_from) "
                        "VALUES (:id, :cid, :duty, :unit, :rate, :vf) ON CONFLICT (id) DO NOTHING"
                    ),
                    {
                        "id": det_id("pay_rate", ckey, duty),
                        "cid": comp.id,
                        "duty": duty,
                        "unit": unit,
                        "rate": rate,
                        "vf": date(2025, 1, 1),
                    },
                )
        for duty, metric, threshold, amount in [
            ("DRIVER", "TRIPS", 20, 5000),
            ("DRIVER", "DAYS", 15, 400000),
            ("ATTENDANT", "TRIPS", 20, 4000),
            ("ATTENDANT", "DAYS", 15, 300000),
            ("CASHIER", "DAYS", 12, 250000),
        ]:
            conn.execute(
                text(
                    """
                    INSERT INTO pay_bonus_rules (id, company_id, duty, metric, threshold, amount, valid_from, created_by)
                    VALUES (:id, :cid, :duty, :metric, :threshold, :amount, :vf, :cb)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "id": det_id("pay_bonus", ckey, duty, metric, threshold),
                    "cid": comp.id,
                    "duty": duty,
                    "metric": metric,
                    "threshold": threshold,
                    "amount": amount,
                    "vf": prev_month_first,
                    "cb": comp.mgr1_id,
                },
            )

        # Khoản riêng: người duyệt/hủy khác người tạo
        adj_approved_id = det_id("pay_adj", ckey, "allowance_approved")
        adj_specs = [
            (
                adj_approved_id,
                comp.drivers[0],
                month_first,
                "ALLOWANCE",
                350000,
                "Phụ cấp trực ca cao điểm tháng này.",
                None,
                "APPROVED",
                comp.mgr1_id,
                comp.mgr2_id,
                "Đã đối chiếu bảng phân ca.",
                None,
                None,
            ),
            (
                det_id("pay_adj", ckey, "bonus_pending"),
                comp.attendants[0],
                month_first,
                "BONUS",
                200000,
                "Thưởng thái độ phục vụ tốt, khách khen trên hệ thống.",
                None,
                "PENDING",
                comp.mgr1_id,
                None,
                None,
                None,
                None,
            ),
            (
                det_id("pay_adj", ckey, "backpay_rejected"),
                comp.drivers[1],
                month_first,
                "BACKPAY",
                150000,
                "Đề nghị truy lĩnh chuyến đổi xe.",
                None,
                "REJECTED",
                comp.mgr1_id,
                comp.mgr2_id,
                "Chuyến đã được tính đủ trong bảng công.",
                None,
                None,
            ),
            (
                det_id("pay_adj", ckey, "correction_approved"),
                comp.drivers[0],
                month_first,
                "CORRECTION",
                -50000,
                "Điều chỉnh chênh lệch phụ cấp nhập dư.",
                adj_approved_id,
                "APPROVED",
                comp.mgr1_id,
                comp.mgr2_id,
                "Đồng ý điều chỉnh.",
                None,
                None,
            ),
        ]
        for (
            aid, uid, mon, kind, amt, reason, corr, st, cb, rb, rnote, vb, vreason
        ) in adj_specs:
            cat = now - timedelta(days=3)
            rat = (now - timedelta(days=2)) if rb else None
            vat = (now - timedelta(days=1)) if vb else None
            conn.execute(
                text(
                    """
                    INSERT INTO pay_adjustments (
                        id, company_id, user_id, month, kind, amount, reason, corrects_id, status,
                        created_by, created_at, reviewed_by, reviewed_at, review_note,
                        voided_by, voided_at, void_reason
                    )
                    VALUES (
                        :id, :cid, :uid, :mon, :kind, :amt, :reason, :corr, :st,
                        :cb, :cat, :rb, :rat, :rnote, :vb, :vat, :vreason
                    )
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "id": aid, "cid": comp.id, "uid": uid, "mon": mon, "kind": kind,
                    "amt": amt, "reason": reason, "corr": corr, "st": st,
                    "cb": cb, "cat": cat, "rb": rb, "rat": rat, "rnote": rnote,
                    "vb": vb, "vat": vat, "vreason": vreason,
                },
            )

    # 6. Tài khoản nhận tiền VietQR nếu chưa có
    has_payee = conn.execute(text("SELECT 1 FROM payee_accounts LIMIT 1")).scalar()
    if not has_payee:
        cr_payee = det_id("change_request", "seed_payee_vietqr")
        conn.execute(
            text(
                """
                INSERT INTO change_requests (
                    id, kind, target_key, before, after, reason, decision_no, effective_from,
                    created_by, reviewed_by, status, created_at, reviewed_at
                )
                VALUES (
                    :id, 'PAYEE', 'payee:VIETQR', NULL, CAST(:after AS jsonb),
                    'Thiết lập tài khoản nhận tiền nạp ví ban đầu.', 'QD-PAYEE-DEMO', :ef,
                    :cb, :rb, 'APPROVED', :cat, :rat
                )
                ON CONFLICT (id) DO NOTHING
                """
            ),
            {
                "id": cr_payee,
                "after": json.dumps({
                    "bank_bin": "970436",
                    "account_number": "0071001234567",
                    "account_name": "TT QUAN LY GIAO THONG CONG CONG",
                }),
                "ef": today - timedelta(days=40),
                "cb": admin1_id,
                "rb": admin2_id,
                "cat": now - timedelta(days=41),
                "rat": now - timedelta(days=40),
            },
        )
        conn.execute(
            text(
                """
                INSERT INTO payee_accounts (bank_bin, account_number, account_name, change_request_id, created_at)
                VALUES ('970436', '0071001234567', 'TT QUAN LY GIAO THONG CONG CONG', :cr, :cat)
                """
            ),
            {"cr": cr_payee, "cat": now - timedelta(days=40)},
        )

    # 7. 60 hành khách hư cấu
    # 0..27 NORMAL (28), 28..39 STUDENT (12), 40..47 ELDERLY (8), 48..53 PARENT (6), 54..56 DEBT (3), 57..59 LOCKED (3)
    passengers: list[PassengerCtx] = []
    pax_created_base = dt_vn(today - timedelta(days=45), 10, 0)
    hometowns = ["TP. Hồ Chí Minh", "Đồng Nai", "Bình Dương", "Long An", "Tiền Giang", "Cần Thơ", "Bến Tre", "Vĩnh Long"]
    route_01_id = routes_by_ref["01"]["id"]
    route_08_id = routes_by_ref["08"]["id"]

    for i in range(60):
        if i < 28:
            kind, concession, birth_year, status = "NORMAL", "NONE", 1986 + (i % 16), "ACTIVE"
        elif i < 40:
            kind, concession, birth_year, status = "STUDENT", "STUDENT", 2003 + (i % 5), "ACTIVE"
        elif i < 48:
            kind, concession, birth_year, status = "ELDERLY", "ELDERLY", 1951 + (i % 13), "ACTIVE"
        elif i < 54:
            kind, concession, birth_year, status = "PARENT", "NONE", 1984 + (i % 8), "ACTIVE"
        elif i < 57:
            kind, concession, birth_year, status = "DEBT", "NONE", 1991 + (i % 6), "ACTIVE"
        else:
            kind, concession, birth_year, status = "LOCKED", "NONE", 1990 + (i % 8), "LOCKED"

        uid = det_id("passenger", i + 1)
        phone = f"091010{i + 1:04d}"
        full_name = _fictional_name(200 + i, female=(i % 2 == 1))
        cccd_plain = f"079{(birth_year % 100):02d}0{(i + 100001):06d}"
        cccd_h = hash_cccd(cccd_plain, cccd_key) if (kind in ("ELDERLY", "STUDENT", "PARENT") or i % 3 == 0) else None
        concession_until = None
        if kind == "STUDENT":
            # 2 sinh viên sắp hết hạn trong 10 ngày tới
            concession_until = today + timedelta(days=9) if i in (38, 39) else date(today.year + 1, 9, 30)

        p_created = pax_created_base + timedelta(hours=i * 3)
        # Chỉ tạo ảnh CCCD mẫu và duyệt cho vài khách (0,1,28,29,40,41); chờ duyệt (37); thu hồi (LOCKED); còn lại chưa định danh
        approved_ekyc_indices = {0, 1, 28, 29, 40, 41}
        pending_ekyc_indices = {37}
        front_key: str | None = None
        back_key: str | None = None
        if i in approved_ekyc_indices:
            ekyc_ok = True
            ekyc_status = "APPROVED"
        elif i in pending_ekyc_indices:
            ekyc_ok = False
            ekyc_status = "PENDING_REVIEW"
        elif kind == "LOCKED":
            ekyc_ok = False
            ekyc_status = "REVOKED"
        else:
            ekyc_ok = False
            ekyc_status = "NONE"

        if ekyc_status in ("APPROVED", "PENDING_REVIEW"):
            front_key = f"ekyc-demo30-{i + 1}-front.png"
            back_key = f"ekyc-demo30-{i + 1}-back.png"
            write_upload_file(uploads_dir, f"concessions/{front_key}", make_png_bytes(160, 100, (32, 92, 74)))
            write_upload_file(uploads_dir, f"concessions/{back_key}", make_png_bytes(160, 100, (54, 110, 92)))

        _insert_user(
            conn,
            uid,
            phone=phone,
            username=None,
            password_hash=None,
            full_name=full_name,
            company_id=None,
            role="PASSENGER",
            birth_year=birth_year,
            birth_date=date(birth_year, (i % 12) + 1, min(28, (i % 25) + 1)),
            hometown=hometowns[i % len(hometowns)],
            concession=concession,
            concession_until=concession_until,
            cccd_hash_val=cccd_h,
            ekyc_verified=ekyc_ok,
            ekyc_status=ekyc_status,
            status=status,
            created_at=p_created,
            ekyc_reviewed_by=center_care_id if ekyc_status in ("APPROVED", "REVOKED") else None,
            ekyc_reviewed_at=(p_created + timedelta(hours=4)) if ekyc_status in ("APPROVED", "REVOKED") else None,
            ekyc_submitted_at=(p_created + timedelta(hours=1)) if ekyc_status != "NONE" else None,
            cccd_front_image_url=front_key,
            cccd_back_image_url=back_key,
        )
        wid = _ensure_wallet(conn, uid, f"demo30_pax_{i + 1}")

        # Điện thoại hành khách mẫu (30 máy active đầu tiên để quét QR)
        phone_dev_id = None
        if i < 36 and status == "ACTIVE":
            phone_dev_id = det_id("device", "pax_phone", i + 1)
            _insert_device(
                conn,
                phone_dev_id,
                kind="PASSENGER_PHONE",
                name=f"ĐTDĐ {full_name}",
                status="ACTIVE",
                company_id=None,
                user_id=uid,
                enrolled_at=p_created + timedelta(minutes=20),
                last_used_at=now - timedelta(hours=(i % 24) + 1),
                cert_expires_at=now + timedelta(days=320),
            )

        # Thẻ vật lý NFC cho một nhóm khách (gồm cả thẻ khóa, trả lại)
        card_id = None
        card_uid = None
        if i in range(0, 18) or i in (28, 29, 40, 41, 48, 54):
            card_id = det_id("card", "demo30", i + 1)
            card_uid = f"NFC-D30-{i + 1:04d}"
            c_type = "CONCESSION" if kind in ("STUDENT", "ELDERLY") else "STANDARD"
            c_status = "LOCKED" if i == 17 else "ACTIVE"
            conn.execute(
                text(
                    """
                    INSERT INTO physical_cards (
                        id, uid, owner_user_id, card_type, expiry_date, deposit_amount,
                        status, locked_at, issued_at
                    )
                    VALUES (:id, :uid, :owner, :ctype, :exp, 20000, :status, :locked_at, :issued_at)
                    ON CONFLICT (uid) DO NOTHING
                    """
                ),
                {
                    "id": card_id,
                    "uid": card_uid,
                    "owner": uid,
                    "ctype": c_type,
                    "exp": concession_until or (today + timedelta(days=700)),
                    "status": c_status,
                    "locked_at": (now - timedelta(days=4)) if c_status == "LOCKED" else None,
                    "issued_at": p_created + timedelta(days=1),
                },
            )
            if c_status == "LOCKED":
                conn.execute(
                    text(
                        "INSERT INTO blacklist (id, target_type, target_id, reason, version, created_at) "
                        "VALUES (:id, 'CARD', :tid, 'LOST', 10, :cat) ON CONFLICT (id) DO NOTHING"
                    ),
                    {"id": det_id("blacklist", "card_locked", i + 1), "tid": card_id, "cat": now - timedelta(days=4)},
                )

        # Khách bị khóa
        if kind == "LOCKED":
            conn.execute(
                text(
                    "INSERT INTO blacklist (id, target_type, target_id, reason, version, created_at) "
                    "VALUES (:id, 'USER', :tid, 'SUSPECTED_CLONE', 11, :cat) ON CONFLICT (id) DO NOTHING"
                ),
                {"id": det_id("blacklist", "user_locked", i + 1), "tid": uid, "cat": now - timedelta(days=6)},
            )

        # Trẻ em đi kèm cho nhóm PARENT
        child_pass_id = None
        child_bd = None
        if kind == "PARENT":
            child_pass_id = det_id("child_pass", i + 1)
            child_bd = date(today.year - (8 + (i % 5)), 5, 15)
            cp_status = "LOCKED" if i == 53 else "ACTIVE"
            cp_valid = today + timedelta(days=12) if i == 52 else date(today.year + 1, 5, 15)
            conn.execute(
                text(
                    """
                    INSERT INTO child_passes (id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until)
                    VALUES (:id, :gid, :name, :bd, 1, :st, :vu)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "id": child_pass_id,
                    "gid": uid,
                    "name": f"Bé {full_name.split()[-1]}",
                    "bd": child_bd,
                    "st": cp_status,
                    "vu": cp_valid,
                },
            )
            if cp_status == "LOCKED":
                conn.execute(
                    text(
                        "INSERT INTO blacklist (id, target_type, target_id, child_qr_version, reason, version, created_at) "
                        "VALUES (:id, 'CHILD_PASS', :tid, 1, 'LOCKED_BY_OWNER', 12, :cat) ON CONFLICT (id) DO NOTHING"
                    ),
                    {"id": det_id("blacklist", "child_locked", i + 1), "tid": child_pass_id, "cat": now - timedelta(days=3)},
                )

        pctx = PassengerCtx(
            id=uid,
            wallet_id=wid,
            phone=phone,
            full_name=full_name,
            kind=kind,
            concession=concession,
            birth_year=birth_year,
            cccd_hash=cccd_h,
            card_id=card_id,
            card_uid=card_uid,
            child_pass_id=child_pass_id,
            child_birth_date=child_bd,
            phone_device_id=phone_dev_id,
        )
        # Đặt kế hoạch vé kỳ (sẽ ghi giao dịch mua vé đúng thứ tự trong traffic module)
        if i in (0, 1, 2, 28, 29):
            pctx.pass_kind = "MONTH_ALL"
            pctx.pass_fg_id = None
        elif i in (3, 4, 30):
            pctx.pass_kind = "MONTH_ROUTE"
            pctx.pass_fg_id = fg_id
            pctx.pass_route_ids = {route_01_id if i % 2 == 0 else route_08_id}
        elif i in (5, 6, 31):
            pctx.pass_kind = "WEEK"
            pctx.pass_fg_id = None

        passengers.append(pctx)

    # 8. Hồ sơ HSSV chờ duyệt và đã xử lý (riêng của demo30, giữ nguyên hồ sơ seed_m2)
    schools = [
        "Đại học Khoa học Tự nhiên TP.HCM",
        "Đại học Kinh tế TP.HCM",
        "Đại học Sư phạm Kỹ thuật TP.HCM",
        "THPT Lê Hồng Phong",
        "THPT Nguyễn Thị Minh Khai",
    ]
    sy_start = today.year if today.month >= 10 else today.year - 1
    school_year = f"{sy_start}-{sy_start + 1}"
    app_specs = [
        (37, "SUBMITTED", None, None, None, 2),
        (38, "SUBMITTED", None, None, None, 1),
        (28, "APPROVED", companies["samco"].base_cashier_id, center_care_id, None, 20),
        (29, "APPROVED", companies["htx195"].base_cashier_id, center_care_id, None, 18),
        (30, "APPROVED", None, center_care_id, None, 14),
        (35, "REJECTED", companies["samco"].base_cashier_id, center_care_id, "Ảnh thẻ sinh viên bị mờ, không đọc được niên khóa.", 10),
        (36, "REJECTED", None, center_care_id, "Thiếu mặt sau thẻ học sinh.", 7),
    ]
    for pax_idx, st, recv_by, rev_by, rej_reason, days_ago in app_specs:
        p = passengers[pax_idx]
        cat = now - timedelta(days=days_ago)
        rat = (cat + timedelta(hours=8)) if rev_by else None
        conn.execute(
            text(
                """
                INSERT INTO card_applications (
                    id, user_id, kind, school, school_year, document_url,
                    received_by, reviewed_by, status, reject_reason, created_at, reviewed_at
                )
                VALUES (
                    :id, :uid, 'STUDENT', :school, :sy, :doc,
                    :recv, :rev, :st, :rej, :cat, :rat
                )
                ON CONFLICT (id) DO NOTHING
                """
            ),
            {
                "id": det_id("card_app", pax_idx, st, days_ago),
                "uid": p.id,
                "school": schools[pax_idx % len(schools)],
                "sy": school_year,
                "doc": f"seed/applications/demo30-student-{pax_idx}.jpg",
                "recv": recv_by,
                "rev": rev_by,
                "st": st,
                "rej": rej_reason,
                "cat": cat,
                "rat": rat,
            },
        )

    return WorldCtx(
        today=today,
        now=now,
        admin1_id=admin1_id,
        admin2_id=admin2_id,
        center_mgr_id=center_mgr_id,
        center_ops_id=center_ops_id,
        center_care_id=center_care_id,
        fg_id=fg_id,
        companies=companies,
        routes_by_ref=routes_by_ref,
        stops_by_route_dir=stops_by_route_dir,
        passengers=passengers,
        planned_trips_by_route=planned_trips_by_route,
    )
