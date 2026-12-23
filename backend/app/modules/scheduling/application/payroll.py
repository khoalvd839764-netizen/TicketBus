from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session


def count_trips_for_assignment(
    db: Session,
    *,
    role: str,
    vehicle_plate: str | None,
    start_at: datetime,
    end_at: datetime,
) -> int:
    """Đếm số chuyến tính công cho một ca phân công (dùng chung Web Admin và App Nhân viên).

    Quy tắc theo staff-app.md:
    - Chỉ tính cho vai trò CREW (tài xế và tiếp viên đều được tính dù không giữ POS).
    - Khớp theo xe (shifts.vehicle_plate) trong nửa khoảng [start_at, end_at) để
      chuyến bắt đầu đúng giờ đổi ca không bị tính hai lần.
    """
    if role != "CREW" or not vehicle_plate:
        return 0
    cnt: Any = db.execute(
        text(
            """
            SELECT COUNT(DISTINCT t.id)
            FROM trips t
            JOIN shifts sh ON sh.id = t.shift_id
            WHERE sh.vehicle_plate = :plate
              AND t.started_at >= :start_at
              AND t.started_at < :end_at
            """
        ),
        {"plate": vehicle_plate, "start_at": start_at, "end_at": end_at},
    ).scalar_one()
    return int(cnt)


def has_earned(trips: int, start_at: datetime) -> bool:
    """Ca chưa bắt đầu thì chưa có công: không cộng giờ của lịch tương lai (dùng chung hai bên)."""
    return trips > 0 or start_at <= datetime.now(timezone.utc)
