"""Mốc giờ cho test: container chạy giờ UTC, còn "hôm nay" của hệ thống là ngày Việt Nam."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

VN = timezone(timedelta(hours=7))


def vn_today() -> date:
    return datetime.now(VN).date()


def shift_start(now: datetime, back: timedelta) -> datetime:
    """Giờ bắt đầu ca trước `now` một khoảng, nhưng không lùi sang hôm qua (test chạy sau nửa đêm)."""
    midnight = now.astimezone(VN).replace(hour=0, minute=0, second=0, microsecond=0)
    return max(now - back, midnight.astimezone(timezone.utc))
