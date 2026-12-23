from __future__ import annotations

import base64
import hashlib
import hmac
import math
from datetime import datetime, timedelta, timezone


def compute_event_hmac_b64(hmac_key_b64: str, prev_hmac_b64: str | None, payload: str) -> str:
    """Tính HMAC-SHA256(khóa máy, prev_hmac + payload UTF-8), trả base64.

    Khớp với định nghĩa trong packages/api-client/src/types/pos.ts.
    """
    key = base64.b64decode(hmac_key_b64)
    msg = ((prev_hmac_b64 or "") + payload).encode("utf-8")
    digest = hmac.new(key, msg, hashlib.sha256).digest()
    return base64.b64encode(digest).decode("ascii")


def verify_event_hmac(hmac_key_b64: str, prev_hmac_b64: str | None, payload: str, signature_b64: str) -> bool:
    try:
        expected = compute_event_hmac_b64(hmac_key_b64, prev_hmac_b64, payload)
        return hmac.compare_digest(expected, signature_b64.strip())
    except Exception:
        return False


_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def exit_event_payload(
    *,
    event_id: str,
    device_seq: int,
    method: str,
    card_uid: str | None,
    qr_token: str | None,
    stop_seq: int,
    scanned_at: datetime | None,
    lat: float | None,
    lng: float | None,
) -> str:
    """Chuỗi được băm của sự kiện đầu đọc cửa ra (hợp đồng ở packages/api-client/src/types/dot9.ts).

    Giờ là mili giây Unix (cắt phần dư), tọa độ là floor(độ * 1e6 + 0.5): app và server tính ra cùng số nguyên.
    Trường không gửi thì để rỗng.
    """
    ms = "" if scanned_at is None else str((scanned_at - _EPOCH) // timedelta(milliseconds=1))
    lat_e6, lng_e6 = ("" if v is None else str(math.floor(v * 1e6 + 0.5)) for v in (lat, lng))
    return (
        f"{event_id}|{device_seq}|{method}|{card_uid or ''}|{qr_token or ''}|{stop_seq}|{ms}|{lat_e6}|{lng_e6}"
    )


def compute_exit_event_hmac_hex(key: bytes, prev_hmac_hex: str | None, payload: str) -> str:
    return hmac.new(key, ((prev_hmac_hex or "") + payload).encode("utf-8"), hashlib.sha256).hexdigest()
