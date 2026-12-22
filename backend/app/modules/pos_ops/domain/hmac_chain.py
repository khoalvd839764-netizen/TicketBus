from __future__ import annotations

import base64
import hashlib
import hmac
import json
import uuid
from dataclasses import dataclass
from typing import Any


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


@dataclass(frozen=True)
class ParsedDevQr:
    user_id: uuid.UUID
    issued_at_sec: int
    nonce: str


def parse_dev_qr(qr_text: str) -> ParsedDevQr | None:
    """Phân tích QR dạng tạm CHỈ DÙNG Ở MÔI TRƯỜNG DEV (ký thật ECDSA/CBOR làm ở đợt 4).

    Hỗ trợ:
    - 'DEVQR:<user_uuid>:<unix_ts>[:<nonce>]'
    - JSON '{"dev_qr": true, "user_id": "...", "ts": 1234567890, "nonce": "..."}'
    """
    raw = (qr_text or "").strip()
    if not raw:
        return None
    if raw.startswith("DEVQR:"):
        parts = raw.split(":")
        if len(parts) < 3:
            return None
        try:
            uid = uuid.UUID(parts[1])
            ts = int(parts[2])
            nonce = parts[3] if len(parts) >= 4 else f"n-{ts}"
            return ParsedDevQr(user_id=uid, issued_at_sec=ts, nonce=nonce)
        except (ValueError, TypeError):
            return None
    if raw.startswith("{"):
        try:
            obj: dict[str, Any] = json.loads(raw)
            if not obj.get("dev_qr"):
                return None
            uid = uuid.UUID(str(obj["user_id"]))
            ts = int(obj["ts"])
            nonce = str(obj.get("nonce") or f"n-{ts}")
            return ParsedDevQr(user_id=uid, issued_at_sec=ts, nonce=nonce)
        except (ValueError, TypeError, KeyError, json.JSONDecodeError):
            return None
    return None
