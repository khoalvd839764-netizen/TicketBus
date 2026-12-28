"""Tệp đã lưu cùng giao dịch thành công không bị xóa bởi lần rollback sau trên cùng Session."""
from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.storage import on_transaction_end


def test_cleanup_runs_once_for_its_own_transaction():
    calls: list[str] = []
    with Session(get_app_engine()) as db:
        db.execute(text("SELECT 1"))
        on_transaction_end(db, commit=lambda: calls.append("commit"), rollback=lambda: calls.append("rollback"))
        db.commit()
        db.execute(text("SELECT 1"))
        db.rollback()
        assert calls == ["commit"]

        db.execute(text("SELECT 1"))
        on_transaction_end(db, commit=lambda: calls.append("commit2"), rollback=lambda: calls.append("rollback2"))
        db.rollback()
        db.execute(text("SELECT 1"))
        db.commit()
        assert calls == ["commit", "rollback2"]
