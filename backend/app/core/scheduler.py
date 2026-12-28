from __future__ import annotations

import asyncio
import hashlib
import logging
from collections.abc import Callable

from sqlalchemy import text

from app.core.database import get_app_engine

logger = logging.getLogger(__name__)


class AdvisoryLockScheduler:
    """Bộ hẹn giờ nhẹ dùng PostgreSQL advisory lock để tránh chạy trùng (đặc tả 8.25)."""

    def __init__(self, lock_id: int = 8801001) -> None:
        self.lock_id = lock_id
        self._jobs: list[tuple[str, int, Callable[[], None]]] = []

    def lock_key(self, name: str) -> int:
        """Sinh khóa 64-bit có dấu ổn định giữa các tiến trình cho từng việc riêng."""
        digest = hashlib.blake2b(f"{self.lock_id}:{name}".encode("utf-8"), digest_size=8).digest()
        return int.from_bytes(digest, byteorder="big", signed=True)

    def register(self, name: str, interval_seconds: int, fn: Callable[[], None]) -> None:
        self._jobs.append((name, interval_seconds, fn))

    def _run_with_lock(self, name: str, fn: Callable[[], None]) -> None:
        engine = get_app_engine()
        key = self.lock_key(name)
        with engine.connect() as conn:
            locked = conn.execute(
                text("SELECT pg_try_advisory_lock(:id)"), {"id": key}
            ).scalar()
            if not locked:
                return
            try:
                fn()
            except Exception:
                logger.exception("Lỗi khi chạy tác vụ định kỳ: %s", name)
            finally:
                conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": key})

    async def _loop(self, name: str, interval_seconds: int, fn: Callable[[], None]) -> None:
        # Chạy ngay lúc khởi động để bắt kịp thời gian server tắt, rồi mới định kỳ
        while True:
            try:
                await asyncio.to_thread(self._run_with_lock, name, fn)
            except Exception:
                logger.exception("Không chạy được tác vụ định kỳ: %s", name)
            await asyncio.sleep(interval_seconds)

    def start(self) -> list[asyncio.Task[None]]:
        """Trả về tác vụ của riêng vòng đời này: mỗi event loop tự dừng tác vụ của mình."""
        return [asyncio.create_task(self._loop(*job)) for job in self._jobs]

    async def stop(self, tasks: list[asyncio.Task[None]]) -> None:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
