"""Tiện ích dùng chung cho dữ liệu mẫu 30 ngày (không chứa mật khẩu hay bí mật)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import random
import struct
import uuid
import zlib
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from urllib.parse import quote_plus

NAMESPACE = uuid.UUID("d30a7f10-8b2c-4e55-9a11-30d000002026")
VN_TZ = timezone(timedelta(hours=7))
SEED_RNG_VALUE = 20261228
EPOCH_UTC = datetime(1970, 1, 1, tzinfo=timezone.utc)


def det_id(*parts: object) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, "|".join(str(p) for p in parts))


def new_rng() -> random.Random:
    return random.Random(SEED_RNG_VALUE)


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


def check_allowed_env() -> None:
    if os.getenv("TB_AWS", "").strip() == "1":
        raise RuntimeError("Từ chối chạy seed_demo_30days trên máy chủ (TB_AWS=1).")
    app_env = os.getenv("APP_ENV", "").strip().lower()
    if app_env not in ("dev", "demo"):
        raise RuntimeError(
            f"Chỉ cho phép chạy seed_demo_30days khi APP_ENV là dev hoặc demo (hiện tại: {app_env!r})."
        )


def resolve_cccd_hash_key() -> bytes:
    """Cùng cách rút khóa với backend/app/core/crypto.py (_derive_32_byte_key)."""
    raw = (os.getenv("CCCD_HASH_KEY") or "").strip()
    jwt_secret = os.getenv("JWT_SECRET_KEY", "dev-insecure-change-me-in-env")
    source = raw if raw else f"{jwt_secret}:cccd-hash"
    return hashlib.sha256(source.encode("utf-8")).digest()


def hash_cccd(cccd_number: str, key: bytes) -> str:
    """HMAC-SHA256 hex, khớp backend/app/modules/identity/application/be13_service.py."""
    return hmac.new(key, cccd_number.encode("utf-8"), hashlib.sha256).hexdigest()


def device_hmac_key_b64(device_id: uuid.UUID) -> str:
    """Khóa HMAC xác định riêng cho mỗi máy mẫu (chỉ dùng nội bộ tạo chuỗi chữ ký mẫu)."""
    digest = hashlib.sha256(f"demo30-hmac-key:{device_id}".encode("utf-8")).digest()
    return base64.b64encode(digest).decode("ascii")


def compute_event_hmac_bytes(hmac_key_b64: str, prev_hmac: bytes | None, payload: str) -> bytes:
    """Khớp backend/app/modules/pos_ops/domain/hmac_chain.py (compute_event_hmac_b64)."""
    key = base64.b64decode(hmac_key_b64)
    prev_b64 = base64.b64encode(prev_hmac).decode("ascii") if prev_hmac else ""
    msg = (prev_b64 + payload).encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).digest()


def dt_vn(d: date, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime.combine(d, time(hour, minute, second), tzinfo=VN_TZ)


def make_png_bytes(width: int = 64, height: int = 40, rgb: tuple[int, int, int] = (46, 125, 91)) -> bytes:
    """Tạo ảnh PNG hợp lệ tối giản chỉ bằng thư viện chuẩn Python."""
    r, g, b = rgb
    raw_rows = bytearray()
    for y in range(height):
        raw_rows.append(0)  # filter type None
        for x in range(width):
            border = x < 2 or x >= width - 2 or y < 2 or y >= height - 2
            stripe = (y // 8) % 2 == 0 and 8 <= x < width - 8 and 8 <= y < height - 8
            if border:
                raw_rows.extend((24, 62, 46))
            elif stripe:
                raw_rows.extend((235, 244, 240))
            else:
                raw_rows.extend((r, g, b))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=6)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def write_upload_file(uploads_dir: str | None, storage_key: str, content: bytes) -> bool:
    """Ghi tệp ảnh mẫu vào thư mục uploads nếu cấu hình và ghi được."""
    if not uploads_dir:
        return False
    base = Path(uploads_dir).resolve()
    try:
        full = (base / storage_key).resolve()
        if not str(full).startswith(str(base)):
            return False
        full.parent.mkdir(parents=True, exist_ok=True)
        if not full.exists():
            full.write_bytes(content)
        return True
    except OSError:
        return False


def day_type_for(d: date) -> str:
    wd = d.weekday()
    if wd == 5:
        return "SATURDAY"
    if wd == 6:
        return "SUNDAY_HOLIDAY"
    return "WEEKDAY"


def week_monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def chunked(items: list, size: int = 500):
    for i in range(0, len(items), size):
        yield items[i : i + size]

# Mã ngắn của đơn vị trong tên máy, ghi chú
COMPANY_CODE = {"samco": "SGB", "htx195": "FUTA"}
