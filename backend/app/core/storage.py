from __future__ import annotations

import os
import re
import uuid
from collections.abc import Callable
from pathlib import Path

from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.config import get_settings

_SAFE_NAME = re.compile(r"[^a-zA-Z0-9._-]")


def on_transaction_end(
    db: Session, *, commit: Callable[[], None] | None = None, rollback: Callable[[], None] | None = None
) -> None:
    """Chạy đúng một trong hai việc khi giao dịch hiện tại kết thúc.

    Chỉ tính lần kết thúc đầu tiên: rollback của giao dịch sau trên cùng Session không được xóa tệp đã lưu.
    """
    done = False

    def _finish(fn: Callable[[], None] | None) -> None:
        nonlocal done
        if done:
            return
        done = True
        if fn:
            fn()

    event.listen(db, "after_commit", lambda _session: _finish(commit))
    event.listen(db, "after_rollback", lambda _session: _finish(rollback))


class FileStorage:
    """Lưu tệp ảnh giấy tờ vào volume Docker; chỉ tải qua API có kiểm quyền."""

    def __init__(self, base_dir: str | None = None) -> None:
        self.base_dir = Path(base_dir or get_settings().uploads_dir).resolve()

    def save_bytes(self, category: str, filename: str, content: bytes) -> str:
        safe_cat = _SAFE_NAME.sub("_", category)
        safe_name = _SAFE_NAME.sub("_", filename)
        rel = Path(safe_cat) / f"{uuid.uuid4()}_{safe_name}"
        full = (self.base_dir / rel).resolve()
        if not str(full).startswith(str(self.base_dir)):
            raise ValueError("Đường dẫn tệp không hợp lệ.")
        os.makedirs(full.parent, exist_ok=True)
        full.write_bytes(content)
        return str(rel)

    def read_bytes(self, rel_path: str) -> bytes:
        full = (self.base_dir / rel_path).resolve()
        if not str(full).startswith(str(self.base_dir)) or not full.is_file():
            raise FileNotFoundError("Không tìm thấy tệp.")
        return full.read_bytes()

    def delete(self, rel_path: str) -> None:
        full = (self.base_dir / rel_path).resolve()
        if not str(full).startswith(str(self.base_dir)):
            raise ValueError("Đường dẫn tệp không hợp lệ.")
        full.unlink(missing_ok=True)
