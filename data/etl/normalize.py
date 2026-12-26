"""Chuẩn hóa chuỗi tìm kiếm tiếng Việt (dùng chung cho ETL nạp dữ liệu và kiểm thử khớp BE15)."""
from __future__ import annotations

import re
import unicodedata


def normalize_search_text(value: str | None) -> str:
    """Bỏ dấu tiếng Việt (gồm cả đ/Đ -> d), hạ chữ thường, gom khoảng trắng."""
    if not value:
        return ""
    s = value.replace("đ", "d").replace("Đ", "d").lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()
