from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable

from sqlalchemy import text

from app.core.database import get_app_engine

logger = logging.getLogger(__name__)


class AdvisoryLockScheduler:
    """Bộ hẹn giờ nhẹ dùng PostgreSQL advisory lock để tránh chạy trùng (đặc tả 8.25)."""

    def __init__(self, lock_id: int = 8801001) -> None:
        self.lock_id = lock_id
        self._tasks: list[asyncio.Task[None]] = []
        self._jobs: list[tuple[str, int, Callable[[], None]]] = []

    def register(self, name: str, interval_seconds: int, fn: Callable[[], None]) -> None:
        self._jobs.append((name, interval_seconds, fn))

    def _run_with_lock(self, name: str, fn: Callable[[], None]) -> None:
        engine = get_app_engine()
        with engine.connect() as conn:
            locked = conn.execute(
                text("SELECT pg_try_advisory_lock(:id)"), {"id": self.lock_id}
            ).scalar()
            if not locked:
                return
            try:
                fn()
            except Exception:
                logger.exception("Lỗi khi chạy tác vụ định kỳ: %s", name)
            finally:
                conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": self.lock_id})

    async def _loop(self, name: str, interval_seconds: int, fn: Callable[[], None]) -> None:
        while True:
            await asyncio.sleep(interval_seconds)
            await asyncio.to_thread(self._run_with_lock, name, fn)

    def start(self) -> None:
        for name, interval_seconds, fn in self._jobs:
            self._tasks.append(asyncio.create_task(self._loop(name, interval_seconds, fn)))

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
