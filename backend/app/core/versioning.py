"""Cấp số phiên bản đồng bộ xuống POS, không trùng khi nhiều giao dịch chạy cùng lúc."""
from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session


def _next(db: Session, table: str, column: str) -> int:
    # Khóa giữ tới hết giao dịch: số nhỏ luôn commit trước số lớn, POS hỏi phần thay đổi không bỏ sót
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"{table}.{column}"})
    return int(db.execute(text(f"SELECT COALESCE(MAX({column}), 0) + 1 FROM {table}")).scalar_one())


def next_blacklist_version(db: Session) -> int:
    return _next(db, "blacklist", "version")


def next_revoke_version(db: Session) -> int:
    return _next(db, "devices", "revoke_version")
