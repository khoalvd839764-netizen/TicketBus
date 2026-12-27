from __future__ import annotations

import re

from app.core.errors import ProblemException

_VN_PHONE_RE = re.compile(r"^0\d{9}$")


def normalize_phone(phone: str) -> str:
    cleaned = re.sub(r"[\s-]+", "", phone.strip())
    if cleaned.startswith("+84"):
        cleaned = "0" + cleaned[3:]
    return cleaned


def require_valid_vn_phone(phone: str) -> str:
    normalized = normalize_phone(phone)
    if not _VN_PHONE_RE.match(normalized):
        raise ProblemException(
            status=422,
            code="PHONE_INVALID",
            title="Số điện thoại không hợp lệ",
            detail="Số điện thoại phải gồm 10 chữ số và bắt đầu bằng số 0.",
        )
    return normalized
