from __future__ import annotations

import base64
import hashlib
import hmac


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
