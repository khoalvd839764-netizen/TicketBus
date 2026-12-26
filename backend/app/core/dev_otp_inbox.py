"""Hộp thư OTP in-memory chỉ phục vụ dev/demo; không lưu plaintext OTP vào PostgreSQL."""
from __future__ import annotations

import threading
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any

from app.core.config import get_settings

MAX_DEV_OTPS = 200

_lock = threading.Lock()
_buffer: deque[dict[str, Any]] = deque(maxlen=MAX_DEV_OTPS)


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _serialize(entry: dict[str, Any]) -> dict[str, Any]:
    return {
        "challenge_id": entry["challenge_id"],
        "phone": entry["phone"],
        "purpose": entry["purpose"],
        "code": entry["code"],
        "created_at": entry["created_at"].isoformat(),
        "expires_at": entry["expires_at"].isoformat(),
        "used_at": entry["used_at"].isoformat() if entry["used_at"] is not None else None,
        "locked": entry["failed_attempts"] >= get_settings().otp_max_attempts,
    }


def record_otp(
    *,
    challenge_id: uuid.UUID | str,
    phone: str,
    purpose: str,
    code: str,
    expires_at: datetime,
    created_at: datetime | None = None,
) -> None:
    if not get_settings().mock_services:
        return
    entry: dict[str, Any] = {
        "challenge_id": str(challenge_id),
        "phone": phone,
        "purpose": purpose,
        "code": code,
        "created_at": _to_utc(created_at or datetime.now(timezone.utc)),
        "expires_at": _to_utc(expires_at),
        "used_at": None,
        "failed_attempts": 0,
    }
    with _lock:
        _buffer.append(entry)


def mark_otp_used(challenge_id: uuid.UUID | str) -> None:
    if not get_settings().mock_services:
        return
    cid = str(challenge_id)
    now = datetime.now(timezone.utc)
    with _lock:
        for entry in reversed(_buffer):
            if entry["challenge_id"] == cid:
                if entry["used_at"] is None:
                    entry["used_at"] = now
                break


def record_failed_attempt(challenge_id: uuid.UUID | str) -> None:
    """Đếm số lần nhập sai, để hộp thư biết mã đã bị khóa."""
    if not get_settings().mock_services:
        return
    cid = str(challenge_id)
    with _lock:
        for entry in reversed(_buffer):
            if entry["challenge_id"] == cid:
                entry["failed_attempts"] += 1
                break


def list_otps(
    *,
    phone: str | None = None,
    purpose: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    if not get_settings().mock_services:
        return []
    safe_limit = max(1, min(limit, MAX_DEV_OTPS))
    phone_q = (phone or "").strip()
    purpose_q = (purpose or "").strip().upper()
    results: list[dict[str, Any]] = []
    with _lock:
        for entry in reversed(_buffer):
            if phone_q and phone_q not in entry["phone"]:
                continue
            if purpose_q and entry["purpose"].upper() != purpose_q:
                continue
            results.append(_serialize(entry))
            if len(results) >= safe_limit:
                break
    return results


def clear_otps() -> int:
    with _lock:
        count = len(_buffer)
        _buffer.clear()
        return count
