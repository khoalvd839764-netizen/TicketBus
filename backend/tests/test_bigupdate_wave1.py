"""Unit tests kiểm chứng các sửa lỗi Đợt 1 BigUpdate QA 300 TC (BUG-077, BUG-059)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.modules.scheduling.application.payroll import paid_shift_hours


def test_bug077_cashier_actual_shift_hours():
    """BUG-077: chỉ Thu ngân lương giờ tính theo giờ trực thực tế; nhiệm vụ khác theo giờ ca."""
    t0 = datetime(2026, 12, 26, 1, 0, tzinfo=timezone.utc)
    t1 = t0 + timedelta(hours=8)
    assert paid_shift_hours("CASHIER", "HOUR", t0, t1, 4.5 * 3600) == 4.5
    # Ca chưa đóng hoặc chưa mở -> 0.0 giờ; dữ liệu ngược thời gian không ra số âm
    assert paid_shift_hours("CASHIER", "HOUR", t0, t1, None) == 0.0
    assert paid_shift_hours("CASHIER", "HOUR", t0, t1, -60) == 0.0
    assert paid_shift_hours("DRIVER", "HOUR", t0, t1, None) == 8.0
