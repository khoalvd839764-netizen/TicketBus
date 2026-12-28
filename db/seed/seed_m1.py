"""Nạp dữ liệu mẫu mốc 1 (idempotent, chạy lại không tạo trùng, ngày ca luôn là hôm nay).

Mật khẩu nhân viên không lưu trong repo: nếu không đặt SEED_STAFF_PASSWORD trong môi trường,
script sẽ sinh ngẫu nhiên lúc chạy và in ra stdout một lần để phục vụ dev/demo.
"""
from __future__ import annotations

import json
import os
import secrets
import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from urllib.parse import quote_plus

from argon2 import PasswordHasher
from sqlalchemy import create_engine, text

NAMESPACE = uuid.UUID("a3f7e810-4b92-4c11-9d2a-77e01c2d0001")
VN_TZ = timezone(timedelta(hours=7))


def det_id(*parts: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, "|".join(parts))


def get_database_url() -> str:
    explicit_url = os.getenv("DB_MIGRATE_URL")
    if explicit_url:
        return explicit_url
    host = os.getenv("DB_HOST", "db")
    port = os.getenv("DB_PORT", "5432")
    db_name = os.getenv("DB_NAME", "ticketbus")
    user = os.getenv("DB_MIGRATE_USER", "tb_migrate")
    password = os.environ.get("DB_MIGRATE_PASSWORD")
    if not password:
        raise RuntimeError("Thiếu DB_MIGRATE_URL hoặc DB_MIGRATE_PASSWORD để chạy seed.")
    return f"postgresql+psycopg://{quote_plus(user)}:{quote_plus(password)}@{host}:{port}/{db_name}"


def resolve_seed_routes_path() -> Path:
    candidates = [
        Path("/app/data/processed/seed_routes.json"),
        Path(__file__).resolve().parents[2] / "data" / "processed" / "seed_routes.json",
    ]
    for path in candidates:
        if path.exists():
            return path
    raise FileNotFoundError("Không tìm thấy data/processed/seed_routes.json")


def upsert_company(conn, key: str, name: str, business_code: str, license_no: str, rep: str, address: str) -> uuid.UUID:
    cid = det_id("company", key)
    conn.execute(
        text(
            """
            INSERT INTO transport_companies (
                id, name, business_code, address, legal_representative,
                license_no, license_issued_at, license_issuer, license_document_url, status
            )
            VALUES (
                :id, :name, :business_code, :address, :rep,
                :license_no, :issued_at, :issuer, :doc_url, 'ACTIVE'
            )
            ON CONFLICT (id) DO NOTHING
            """
        ),
        {
            "id": cid,
            "name": name,
            "business_code": business_code,
            "address": address,
            "rep": rep,
            "license_no": license_no,
            "issued_at": date(2024, 1, 15),
            "issuer": "Sở GTVT TP.HCM",
            "doc_url": f"seed/licenses/{key}.pdf",
        },
    )
    return cid


def rename_old_companies(conn) -> None:
    """Database đã nạp trước 2026-12-28 còn tên đơn vị cũ. Chỉ đổi đúng giá trị mẫu cũ, không đụng tên người dùng tự sửa."""
    for old, new, old_rep, old_address in (
        ("Công ty TNHH MTV Xe khách Sài Gòn (SAMCO)", "CTCP Xe khách Sài Gòn (SaigonBus)",
         "Nguyễn Văn An", "262-264 Trần Hưng Đạo, Q.1, TP.HCM"),
        ("Hợp tác xã Vận tải 19/5", "CTCP Xe khách Phương Trang (FUTA Bus Lines)",
         "Trần Thị Bình", "105 Hồng Bàng, Q.5, TP.HCM"),
    ):
        conn.execute(
            text(
                """
                UPDATE transport_companies
                SET name = :new,
                    legal_representative = CASE WHEN legal_representative = :rep THEN 'Người đại diện (mẫu)' ELSE legal_representative END,
                    address = CASE WHEN address = :addr THEN 'TP.HCM (địa chỉ mẫu)' ELSE address END
                WHERE name = :old
                """
            ),
            {"old": old, "new": new, "rep": old_rep, "addr": old_address},
        )
    for old, new in (("SAMCO", "SaigonBus"), ("HTX 19/5", "Phương Trang")):
        conn.execute(
            text(
                "UPDATE users SET full_name = replace(full_name, :old, :new) "
                "WHERE username LIKE ANY(ARRAY['ql.%', 'it.%']) AND full_name LIKE '%' || :old || '%'"
            ),
            {"old": old, "new": new},
        )


def upsert_user(
    conn,
    key: str,
    phone: str,
    full_name: str,
    *,
    username: str | None = None,
    password_hash: str | None = None,
    company_id: uuid.UUID | None = None,
    ekyc_verified: bool = False,
    birth_year: int | None = None,
    concession: str = "NONE",
    created_by: uuid.UUID | None = None,
    approved_by: uuid.UUID | None = None,
) -> uuid.UUID:
    uid = det_id("user", key)
    conn.execute(
        text(
            """
            INSERT INTO users (
                id, phone, username, password_hash, full_name, company_id,
                birth_year, concession, ekyc_verified, status, created_by, approved_by
            )
            VALUES (
                :id, :phone, :username, :password_hash, :full_name, :company_id,
                :birth_year, :concession, :ekyc_verified, 'ACTIVE', :created_by, :approved_by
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
            "birth_year": birth_year,
            "concession": concession,
            "ekyc_verified": ekyc_verified,
            "created_by": created_by,
            "approved_by": approved_by,
        },
    )
    return uid


def center_scopes(conn) -> tuple[str, ...]:
    """Database còn ở trước 0026 (kiểm thử nâng cấp) chỉ nhận một phạm vi Trung tâm."""
    split = conn.execute(
        text("SELECT 1 FROM pg_constraint WHERE conname = 'uq_user_roles_user_role_scope'")
    ).first()
    return ("CENTER_OPS", "CENTER_CARE") if split else ("CENTER",)


def upsert_role(conn, user_id: uuid.UUID, role: str, scope: str | None = None) -> None:
    conn.execute(
        text(
            """
            INSERT INTO user_roles (user_id, role, scope)
            VALUES (:user_id, :role, :scope)
            ON CONFLICT DO NOTHING
            """
        ),
        {"user_id": user_id, "role": role, "scope": scope},
    )


def upsert_wallet(conn, key: str, user_id: uuid.UUID, debt_balance: int = 0) -> uuid.UUID:
    wid = det_id("wallet", key)
    conn.execute(
        text(
            """
            INSERT INTO wallets (id, user_id, debt_balance)
            VALUES (:id, :user_id, :debt_balance)
            ON CONFLICT (user_id) DO NOTHING
            """
        ),
        {"id": wid, "user_id": user_id, "debt_balance": debt_balance},
    )
    row = conn.execute(text("SELECT id FROM wallets WHERE user_id = :uid"), {"uid": user_id}).scalar_one()
    return row


def upsert_wallet_tx(
    conn,
    idem_key: str,
    wallet_id: uuid.UUID,
    tx_type: str,
    amount: int,
) -> None:
    conn.execute(
        text(
            """
            INSERT INTO wallet_transactions (id, wallet_id, type, amount, idempotency_key)
            VALUES (:id, :wallet_id, :type, :amount, :idem_key)
            ON CONFLICT (idempotency_key) DO NOTHING
            """
        ),
        {
            "id": det_id("wtx", idem_key),
            "wallet_id": wallet_id,
            "type": tx_type,
            "amount": amount,
            "idem_key": idem_key,
        },
    )


def seed_routes(conn, seed_path: Path, samco_id: uuid.UUID, htx_id: uuid.UUID, fg_noi_thanh_id: uuid.UUID) -> dict[str, uuid.UUID]:
    with seed_path.open("r", encoding="utf-8") as f:
        data = json.load(f)

    route_company = {
        "01": samco_id,
        "08": samco_id,
        "19": htx_id,
        "53": htx_id,
        "150": samco_id,
    }
    route_names: dict[tuple[str, str], str] = {}
    for entry in data["routes"]:
        key = (entry["network"], entry["ref"])
        if entry["direction"] == "OUT" or key not in route_names:
            route_names[key] = f"{entry['from']} - {entry['to']}"

    route_ids: dict[str, uuid.UUID] = {}
    for (network, ref), name in sorted(route_names.items()):
        rid = det_id("route", network, ref)
        route_ids[ref] = rid
        conn.execute(
            text(
                """
                INSERT INTO routes (id, network, ref, name, company_id)
                VALUES (:id, :network, :ref, :name, :company_id)
                ON CONFLICT (network, ref) DO NOTHING
                """
            ),
            {
                "id": rid,
                "network": network,
                "ref": ref,
                "name": name,
                "company_id": route_company.get(ref, samco_id),
            },
        )
        # Đảm bảo lấy đúng id nếu đã tồn tại
        existing_rid = conn.execute(
            text("SELECT id FROM routes WHERE network = :network AND ref = :ref"),
            {"network": network, "ref": ref},
        ).scalar_one()
        route_ids[ref] = existing_rid

        fare_mode = "STOP_COUNT" if ref == "150" else "FLAT"
        rv_id = det_id("route_version", ref, "v1")
        if not conn.execute(text("SELECT 1 FROM route_versions WHERE id = :id"), {"id": rv_id}).scalar():
            conn.execute(
                text(
                    """
                    INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, exit_methods, valid_from, valid_to)
                    VALUES (:id, :route_id, :fg_id, :fare_mode, :exit_methods, :valid_from, NULL)
                    """
                ),
                {
                    "id": rv_id,
                    "route_id": existing_rid,
                    "fg_id": fg_noi_thanh_id,
                    "fare_mode": fare_mode,
                    "exit_methods": "APP,READER" if fare_mode == "STOP_COUNT" else None,
                    "valid_from": date(2026, 1, 1),
                },
            )

    valid_from = date(2026, 1, 1)
    for entry in data["routes"]:
        rid = route_ids[entry["ref"]]
        direction = entry["direction"]
        for s in entry["stops"]:
            osm_id = str(s["osm_id"])
            sid = det_id("stop", osm_id)
            conn.execute(
                text(
                    """
                    INSERT INTO stops (id, osm_id, name, lat, lng)
                    VALUES (:id, :osm_id, :name, :lat, :lng)
                    ON CONFLICT (osm_id) WHERE osm_id IS NOT NULL DO NOTHING
                    """
                ),
                {
                    "id": sid,
                    "osm_id": osm_id,
                    "name": s["name"],
                    "lat": s["lat"],
                    "lng": s["lng"],
                },
            )
            existing_sid = conn.execute(
                text("SELECT id FROM stops WHERE osm_id = :osm_id"),
                {"osm_id": osm_id},
            ).scalar_one()
            exists_rs = conn.execute(
                text(
                    """
                    SELECT 1 FROM route_stops
                    WHERE route_id = :route_id AND direction = :direction
                      AND seq = :seq AND valid_from = :valid_from
                    """
                ),
                {
                    "route_id": rid,
                    "direction": direction,
                    "seq": s["seq"],
                    "valid_from": valid_from,
                },
            ).scalar()
            if not exists_rs:
                conn.execute(
                    text(
                        """
                        INSERT INTO route_stops (route_id, stop_id, direction, seq, valid_from, valid_to)
                        VALUES (:route_id, :stop_id, :direction, :seq, :valid_from, NULL)
                        """
                    ),
                    {
                        "route_id": rid,
                        "stop_id": existing_sid,
                        "direction": direction,
                        "seq": s["seq"],
                        "valid_from": valid_from,
                    },
                )
    return route_ids


def seed_all() -> None:
    engine = create_engine(get_database_url(), future=True)
    seed_path = resolve_seed_routes_path()

    generated_pw = False
    staff_password = os.getenv("SEED_STAFF_PASSWORD")
    if not staff_password:
        staff_password = secrets.token_urlsafe(12)
        generated_pw = True

    ph = PasswordHasher()
    staff_pw_hash = ph.hash(staff_password)

    today = datetime.now(VN_TZ).date()
    shift_start = datetime.combine(today, time(5, 30), tzinfo=VN_TZ)
    shift_end = datetime.combine(today, time(13, 30), tzinfo=VN_TZ)

    with engine.begin() as conn:
        # Tài khoản đã có thì giữ mật khẩu cũ, mật khẩu vừa sinh không có tác dụng
        had_staff = conn.execute(text("SELECT EXISTS (SELECT 1 FROM users WHERE password_hash IS NOT NULL)")).scalar_one()

        # 1. Đơn vị vận tải (2 đơn vị hoạt động)
        samco_id = upsert_company(
            conn, "samco", "CTCP Xe khách Sài Gòn (SaigonBus)",
            "0300481551", "GP-VT-HCM-001", "Người đại diện (mẫu)", "TP.HCM (địa chỉ mẫu)",
        )
        htx_id = upsert_company(
            conn, "htx195", "CTCP Xe khách Phương Trang (FUTA Bus Lines)",
            "0301950195", "GP-VT-HCM-002", "Người đại diện (mẫu)", "TP.HCM (địa chỉ mẫu)",
        )

        rename_old_companies(conn)

        # 2. Nhóm giá (1 nhóm có 2 mức giá ở 2 thời kỳ để thử offline về sau ngày đổi giá)
        fg_id = det_id("fare_group", "noi-thanh")
        conn.execute(
            text(
                """
                INSERT INTO fare_groups (id, name)
                VALUES (:id, :name)
                ON CONFLICT (name) DO NOTHING
                """
            ),
            {"id": fg_id, "name": "Nội thành TP.HCM"},
        )
        fg_id = conn.execute(
            text("SELECT id FROM fare_groups WHERE name = :name"),
            {"name": "Nội thành TP.HCM"},
        ).scalar_one()

        for pid, fare, vf, vt in [
            (det_id("fg_price", "noi-thanh", "period1"), 6000, date(2025, 1, 1), date(2026, 6, 30)),
            (det_id("fg_price", "noi-thanh", "period2"), 7000, date(2026, 7, 1), None),
        ]:
            if not conn.execute(text("SELECT 1 FROM fare_group_prices WHERE id = :id"), {"id": pid}).scalar():
                conn.execute(
                    text(
                        """
                        INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to)
                        VALUES (:id, :fg_id, :fare, :vf, :vt)
                        """
                    ),
                    {"id": pid, "fg_id": fg_id, "fare": fare, "vf": vf, "vt": vt},
                )

        # 3. Chính sách giá mặc định (bao gồm ngưỡng độ đông đã chốt)
        policies = [
            ("TRANSFER_MINUTES", "45"),
            ("CAP_DAY_ENABLED", "true"),
            ("CAP_WEEK_ENABLED", "true"),
            ("CAP_DAY_RIDES", "3"),
            ("CAP_WEEK_RIDES", "15"),
            ("PASS_ACTIVATE_DAYS", "30"),
            ("STUDENT_PERCENT", "50"),
            ("CARD_DEPOSIT", "20000"),
            ("CARD_CASH_REFUND_LIMIT", "200000"),
            ("MIN_TOPUP", "10000"),
            ("REFUND_APPROVAL_LIMIT", "100000"),
            ("CHILD_FARE", "3000"),
            ("ELDERLY_FARE", "0"),
            ("INFANT_MAX_AGE", "6"),
            ("CHILD_MAX_AGE", "16"),
            ("ELDERLY_MIN_AGE", "60"),
            ("EXIT_METHODS", "APP,READER"),
            ("EXIT_WAIT_SECONDS", "180"),
            ("EXIT_RADIUS_M", "100"),
            ("EXIT_MAX_ACCURACY_M", "50"),
            ("CROWDING_LOW_PCT", "40"),
            ("CROWDING_HIGH_PCT", "75"),
            ("CROWDING_DEFAULT_SEATS", "50"),
            ("DEVICE_PENDING_HOURS", "24"),
        ]
        for key, value in policies:
            pol_id = det_id("policy", key)
            if not conn.execute(text("SELECT 1 FROM fare_policies WHERE id = :id"), {"id": pol_id}).scalar():
                conn.execute(
                    text(
                        """
                        INSERT INTO fare_policies (id, key, value, valid_from, valid_to)
                        VALUES (:id, :key, :value, :vf, NULL)
                        """
                    ),
                    {"id": pol_id, "key": key, "value": value, "vf": date(2026, 1, 1)},
                )

        # 4. 5 tuyến demo từ seed_routes.json
        route_ids = seed_routes(conn, seed_path, samco_id, htx_id, fg_id)

        # 5. Tài khoản mẫu đủ vai trò (2 Admin, 1 Quản lý Trung tâm, 2 Quản lý/đơn vị, IT, CREW, CASHIER)
        admin1 = upsert_user(
            conn, "admin1", "0900000001", "Quản trị Hệ thống 1",
            username="admin1", password_hash=staff_pw_hash, ekyc_verified=True,
        )
        upsert_role(conn, admin1, "ADMIN")

        admin2 = upsert_user(
            conn, "admin2", "0900000002", "Quản trị Hệ thống 2",
            username="admin2", password_hash=staff_pw_hash, ekyc_verified=True,
            created_by=admin1, approved_by=admin2 if False else None,
        )
        upsert_role(conn, admin2, "ADMIN")

        center_mgr = upsert_user(
            conn, "center_mgr", "0900000003", "Quản lý Trung tâm",
            username="ql.trungtam", password_hash=staff_pw_hash, ekyc_verified=True,
            created_by=admin1, approved_by=admin2,
        )
        scopes = center_scopes(conn)
        for scope in scopes:
            upsert_role(conn, center_mgr, "MANAGER", scope)
        if scopes == ("CENTER_OPS", "CENTER_CARE"):
            center_ops = upsert_user(
                conn, "center_ops", "0900000005", "Quản lý Khai thác",
                username="ql.khaithac", password_hash=staff_pw_hash, ekyc_verified=True,
                created_by=admin1, approved_by=admin2,
            )
            upsert_role(conn, center_ops, "MANAGER", "CENTER_OPS")

            center_care = upsert_user(
                conn, "center_care", "0900000006", "Quản lý Vé và khách hàng",
                username="ql.khachhang", password_hash=staff_pw_hash, ekyc_verified=True,
                created_by=admin1, approved_by=admin2,
            )
            upsert_role(conn, center_care, "MANAGER", "CENTER_CARE")

        # Đơn vị 1 (SaigonBus): 2 Quản lý, 1 IT, 1 CREW, 1 CASHIER
        samco_mgr1 = upsert_user(
            conn, "samco_mgr1", "0900000101", "Quản lý SaigonBus 1",
            username="ql.samco1", password_hash=staff_pw_hash, company_id=samco_id, created_by=admin1,
        )
        upsert_role(conn, samco_mgr1, "MANAGER", "COMPANY")
        samco_mgr2 = upsert_user(
            conn, "samco_mgr2", "0900000102", "Quản lý SaigonBus 2",
            username="ql.samco2", password_hash=staff_pw_hash, company_id=samco_id, created_by=admin1,
        )
        upsert_role(conn, samco_mgr2, "MANAGER", "COMPANY")
        samco_it = upsert_user(
            conn, "samco_it", "0900000103", "IT SaigonBus",
            username="it.samco", password_hash=staff_pw_hash, company_id=samco_id, created_by=admin1,
        )
        upsert_role(conn, samco_it, "IT")
        samco_crew = upsert_user(
            conn, "samco_crew1", "0900000104", "Nguyễn Minh Quân",
            username="soatve.08", password_hash=staff_pw_hash, company_id=samco_id, created_by=samco_it,
        )
        upsert_role(conn, samco_crew, "CREW")
        samco_cashier = upsert_user(
            conn, "samco_cashier1", "0900000105", "Lê Thu Hà",
            username="thungan.samco", password_hash=staff_pw_hash, company_id=samco_id, created_by=samco_it,
        )
        upsert_role(conn, samco_cashier, "CASHIER")

        # Đơn vị 2 (Phương Trang): 2 Quản lý, 1 IT, 1 CREW, 1 CASHIER
        htx_mgr1 = upsert_user(
            conn, "htx_mgr1", "0900000201", "Quản lý Phương Trang 1",
            username="ql.htx1", password_hash=staff_pw_hash, company_id=htx_id, created_by=admin1,
        )
        upsert_role(conn, htx_mgr1, "MANAGER", "COMPANY")
        htx_mgr2 = upsert_user(
            conn, "htx_mgr2", "0900000202", "Quản lý Phương Trang 2",
            username="ql.htx2", password_hash=staff_pw_hash, company_id=htx_id, created_by=admin1,
        )
        upsert_role(conn, htx_mgr2, "MANAGER", "COMPANY")
        htx_it = upsert_user(
            conn, "htx_it", "0900000203", "IT Phương Trang",
            username="it.htx", password_hash=staff_pw_hash, company_id=htx_id, created_by=admin1,
        )
        upsert_role(conn, htx_it, "IT")
        htx_crew = upsert_user(
            conn, "htx_crew1", "0900000204", "Phạm Đức Anh",
            username="soatve.19", password_hash=staff_pw_hash, company_id=htx_id, created_by=htx_it,
        )
        upsert_role(conn, htx_crew, "CREW")
        htx_cashier = upsert_user(
            conn, "htx_cashier1", "0900000205", "Võ Thị Mai",
            username="thungan.htx", password_hash=staff_pw_hash, company_id=htx_id, created_by=htx_it,
        )
        upsert_role(conn, htx_cashier, "CASHIER")

        # 6. Khách mẫu: đủ tiền, 0đ, đang nợ (đều đã eKYC), và 1 khách chưa eKYC
        pax_ok = upsert_user(conn, "pax_ok", "0910000001", "Trần Gia Bảo", ekyc_verified=True, birth_year=1998)
        upsert_role(conn, pax_ok, "PASSENGER")
        w_ok = upsert_wallet(conn, "pax_ok", pax_ok)
        upsert_wallet_tx(conn, "seed:topup:pax_ok", w_ok, "TOPUP", 150000)

        pax_zero = upsert_user(conn, "pax_zero", "0910000002", "Nguyễn Thanh Tùng", ekyc_verified=True, birth_year=1995)
        upsert_role(conn, pax_zero, "PASSENGER")
        upsert_wallet(conn, "pax_zero", pax_zero)

        pax_debt = upsert_user(conn, "pax_debt", "0910000003", "Huỳnh Thị Lan", ekyc_verified=True, birth_year=1992)
        upsert_role(conn, pax_debt, "PASSENGER")
        w_debt = upsert_wallet(conn, "pax_debt", pax_debt, debt_balance=15000)
        upsert_wallet_tx(conn, "seed:debt:pax_debt", w_debt, "DEBT", -15000)
        conn.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, reason, version)
                VALUES (:id, 'USER', :target_id, 'DEBT', 1)
                ON CONFLICT (id) DO NOTHING
                """
            ),
            {"id": det_id("blacklist", "pax_debt"), "target_id": pax_debt},
        )

        pax_no_ekyc = upsert_user(conn, "pax_no_ekyc", "0910000004", "Đỗ Hoàng Nam", ekyc_verified=False, birth_year=2002)
        upsert_role(conn, pax_no_ekyc, "PASSENGER")
        w_no_ekyc = upsert_wallet(conn, "pax_no_ekyc", pax_no_ekyc)
        upsert_wallet_tx(conn, "seed:topup:pax_no_ekyc", w_no_ekyc, "TOPUP", 50000)

        # 7. 1 thẻ NFC bị khóa
        conn.execute(
            text(
                """
                INSERT INTO physical_cards (
                    id, uid, owner_user_id, card_type, deposit_amount, status, locked_at
                )
                VALUES (:id, :uid, :owner, 'STANDARD', 20000, 'LOCKED', now())
                ON CONFLICT (uid) DO NOTHING
                """
            ),
            {
                "id": det_id("card", "locked-001"),
                "uid": "NFC-SEED-LOCKED-001",
                "owner": pax_ok,
            },
        )

        # 8. 1 máy POS chờ duyệt (tạo public_key giả định chỉ dùng làm dữ liệu mẫu)
        conn.execute(
            text(
                """
                INSERT INTO devices (
                    id, kind, name, status, company_id, public_key
                )
                VALUES (:id, 'POS', 'POS-PENDING-001', 'PENDING', :company_id, :pub_key)
                ON CONFLICT (id) DO NOTHING
                """
            ),
            {
                "id": det_id("device", "pos-pending-001"),
                "company_id": samco_id,
                "pub_key": b"SEED-PLACEHOLDER-PUBLIC-KEY-POS-PENDING-001",
            },
        )

        # 9. Ca phân hôm nay (luôn đảm bảo work_date = hôm nay mỗi lần chạy seed)
        for sa_id, sa_user, sa_route, sa_company, sa_plate in [
            (det_id("shift_assignment", "samco_crew1_today"), samco_crew, route_ids["08"], samco_id, "51B-123.45"),
            (det_id("shift_assignment", "htx_crew1_today"), htx_crew, route_ids["19"], htx_id, "51B-678.90"),
        ]:
            if conn.execute(text("SELECT 1 FROM shift_assignments WHERE id = :id"), {"id": sa_id}).scalar():
                conn.execute(
                    text(
                        """
                        UPDATE shift_assignments
                        SET work_date = :work_date, start_at = :start_at, end_at = :end_at
                        WHERE id = :id
                        """
                    ),
                    {"id": sa_id, "work_date": today, "start_at": shift_start, "end_at": shift_end},
                )
            else:
                conn.execute(
                    text(
                        """
                        INSERT INTO shift_assignments (
                            id, user_id, route_id, company_id, vehicle_plate, work_date,
                            role, duty, pos_holder, start_at, end_at, status
                        )
                        VALUES (
                            :id, :user_id, :route_id, :company_id, :plate, :work_date,
                            'CREW', 'ATTENDANT', TRUE, :start_at, :end_at, 'PUBLISHED'
                        )
                        """
                    ),
                    {
                        "id": sa_id,
                        "user_id": sa_user,
                        "route_id": sa_route,
                        "company_id": sa_company,
                        "plate": sa_plate,
                        "work_date": today,
                        "start_at": shift_start,
                        "end_at": shift_end,
                    },
                )

    print("Seed mốc 1 hoàn tất (idempotent). Ngày ca phân:", today.isoformat())
    if generated_pw and had_staff:
        print("Tài khoản mẫu đã có từ trước, giữ mật khẩu cũ. Quên thì dùng 'Quên mật khẩu' trên Web Admin.")
    elif generated_pw:
        print("Mật khẩu nhân viên mẫu vừa sinh (chỉ hiện lần này, không lưu file):", staff_password)


if __name__ == "__main__":
    seed_all()
