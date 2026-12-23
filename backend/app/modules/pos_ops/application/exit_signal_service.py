"""Báo xuống xe lên POS (BE14): chỉ để POS kêu, không động tới ví, lượt đi hay tiền hoàn."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.security import DataScope
from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.fare_wallet.domain.exit_geo import haversine_m
from app.modules.pos_ops.application.service import not_found_trip
from app.modules.pos_ops.domain.exit_signal_models import ExitSignalRequest
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository

# Tên trạm theo danh sách trạm có hiệu lực ngày khách lên xe
_SELECT_SIGNAL = """
    SELECT es.id, es.stop_seq, es.created_at, es.delivered_at, stop.name AS stop_name
    FROM exit_signals es
    JOIN scan_logs sl ON sl.id = es.scan_on_id
    JOIN trips t ON t.id = es.trip_id
    JOIN shifts sh ON sh.id = t.shift_id
    LEFT JOIN LATERAL (
        SELECT s.name
        FROM route_stops rs
        JOIN stops s ON s.id = rs.stop_id
        WHERE rs.route_id = sh.route_id AND rs.direction = t.direction AND rs.seq = es.stop_seq
          AND rs.valid_from <= (sl.scanned_at AT TIME ZONE :tz)::date
          AND (rs.valid_to IS NULL OR rs.valid_to >= (sl.scanned_at AT TIME ZONE :tz)::date)
        LIMIT 1
    ) stop ON TRUE
"""


def _conflict(code: str, title: str, detail: str) -> ProblemException:
    return ProblemException(status=409, code=code, title=title, detail=detail)


def _stop(row: dict[str, Any]) -> dict[str, Any] | None:
    if row["stop_seq"] is None or row["stop_name"] is None:
        return None
    return {"seq": int(row["stop_seq"]), "name": row["stop_name"]}


class ExitSignalService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = PosOpsRepository(db)
        self.fare_svc = FareWalletService(db)
        self.tz = self.fare_svc.settings.business_timezone

    def _policy(self, key: str, default: int) -> int:
        policies = self.fare_svc.repo.get_policies_at(self.fare_svc.today_business_date())
        return self.fare_svc._policy_int(policies, key, default)

    def _find(self, where: str, **params: Any) -> dict[str, Any] | None:
        row = self.db.execute(text(f"{_SELECT_SIGNAL} WHERE {where}"), {"tz": self.tz, **params}).mappings().first()
        return dict(row) if row else None

    @staticmethod
    def _passenger_view(row: dict[str, Any]) -> dict[str, Any]:
        return {"signal_id": str(row["id"]), "stop": _stop(row), "delivered": row["delivered_at"] is not None}

    # ---------- App Hành khách ----------
    def create(self, scope: DataScope, body: ExitSignalRequest) -> dict[str, Any]:
        existing = self._find("es.scan_on_id = :sid AND sl.user_id = :uid", sid=body.scan_on_id, uid=scope.user_id)
        if existing:
            return self._passenger_view(existing)

        board = self.fare_svc.repo.get_boarding_scan_for_exit(body.scan_on_id, scope.user_id)
        match_window = timedelta(hours=self._policy("EXIT_MATCH_HOURS", 3))
        if (
            board is None
            or board["already_exited"]
            or datetime.now(timezone.utc) - board["boarded_at"] > match_window
        ):
            raise _conflict(
                "NO_OPEN_BOARDING", "Không có lượt đang đi", "Không tìm thấy lượt lên xe đang chờ xác nhận xuống."
            )
        if "APP" not in {m.strip().upper() for m in (board["exit_methods"] or "").split(",")}:
            raise _conflict(
                "EXIT_METHOD_DISABLED",
                "Tuyến không bật xuống qua ứng dụng",
                "Tuyến này không bật xác nhận xuống trên ứng dụng.",
            )
        running = self.db.execute(
            text(
                "SELECT 1 FROM trips t JOIN shifts sh ON sh.id = t.shift_id "
                "WHERE t.id = :tid AND t.ended_at IS NULL AND sh.status = 'OPEN'"
            ),
            {"tid": board["trip_id"]},
        ).first()
        if running is None:
            raise _conflict("TRIP_ENDED", "Chuyến đã kết thúc", "Chuyến xe đã kết thúc nên không báo tới xe được nữa.")

        # Gửi trùng hoặc đồng thời: dòng đầu tiên thắng, các yêu cầu sau đọc lại dòng đó
        self.db.execute(
            text(
                "INSERT INTO exit_signals (id, scan_on_id, trip_id, stop_seq) "
                "VALUES (:id, :sid, :tid, :seq) ON CONFLICT DO NOTHING"
            ),
            {
                "id": body.signal_id,
                "sid": body.scan_on_id,
                "tid": board["trip_id"],
                "seq": self._nearest_stop_seq(board, body),
            },
        )
        saved = self._find("es.scan_on_id = :sid", sid=body.scan_on_id)
        if saved is None:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Mã tín hiệu đã dùng",
                detail="signal_id đã thuộc lượt khác. Tạo mã mới rồi gửi lại.",
            )
        return self._passenger_view(saved)

    def _nearest_stop_seq(self, board: dict[str, Any], body: ExitSignalRequest) -> int | None:
        """Trạm gần khách nhất nằm sau trạm lên; không đủ tin cậy thì để trống, POS tự hiện trạm kế."""
        if body.lat is None or body.lng is None or body.accuracy_m is None:
            return None
        if body.accuracy_m > self._policy("EXIT_MAX_ACCURACY_M", 50):
            return None
        lat, lng = body.lat, body.lng
        stops = self.fare_svc.repo.get_route_stops_at(
            board["route_id"], board["direction"], self.fare_svc.business_date_of(board["boarded_at"])
        )
        ahead = [s for s in stops if int(s["seq"]) > int(board["board_stop_seq"] or 0)]
        nearest = min(ahead, key=lambda s: haversine_m(lat, lng, float(s["lat"]), float(s["lng"])), default=None)
        return int(nearest["seq"]) if nearest else None

    def get(self, scope: DataScope, signal_id: uuid.UUID) -> dict[str, Any]:
        row = self._find("es.id = :id AND sl.user_id = :uid", id=signal_id, uid=scope.user_id)
        if row is None:
            raise not_found("Tín hiệu")
        return self._passenger_view(row)

    # ---------- POS ----------
    def list_for_pos(self, scope: DataScope, trip_id: uuid.UUID) -> dict[str, Any]:
        """Chỉ máy đang giữ ca mở có chuyến này. Trả mọi tín hiệu còn hạn, POS tự bỏ mã đã hiện."""
        shift = self.repo.get_open_shift_for_user(scope.user_id)
        trip = self.repo.get_trip(trip_id)
        if (
            scope.device_id is None
            or not shift
            or shift["device_id"] != scope.device_id
            or not trip
            or trip["shift_id"] != shift["id"]
        ):
            raise not_found_trip()
        rows = (
            self.db.execute(
                text(
                    f"{_SELECT_SIGNAL} WHERE es.trip_id = :tid "
                    "AND es.created_at >= now() - make_interval(secs => :ttl) ORDER BY es.created_at, es.id"
                ),
                {"tz": self.tz, "tid": trip_id, "ttl": self._policy("EXIT_SIGNAL_TTL_S", 60)},
            )
            .mappings()
            .all()
        )
        fresh = [r["id"] for r in rows if r["delivered_at"] is None]
        if fresh:
            self.db.execute(
                text("UPDATE exit_signals SET delivered_at = now() WHERE id = ANY(:ids) AND delivered_at IS NULL"),
                {"ids": fresh},
            )
        return {
            "items": [
                {"id": str(r["id"]), "stop": _stop(dict(r)), "created_at": r["created_at"].isoformat()} for r in rows
            ]
        }


def run_exit_signal_cleanup_job() -> int:
    """Việc định kỳ: xóa tín hiệu quá hạn lưu, cùng hạn với vị trí xe."""
    with Session(get_app_engine()) as db:
        days = max(1, ExitSignalService(db)._policy("VEHICLE_POS_RETENTION_DAYS", 35))
        deleted = db.execute(
            text("DELETE FROM exit_signals WHERE created_at < now() - make_interval(days => :d)"), {"d": days}
        ).rowcount
        db.commit()
        return deleted


def run_vehicle_positions_cleanup_job() -> int:
    """Việc định kỳ: xóa vị trí xe quá hạn lưu VEHICLE_POS_RETENTION_DAYS."""
    with Session(get_app_engine()) as db:
        days = max(1, ExitSignalService(db)._policy("VEHICLE_POS_RETENTION_DAYS", 35))
        deleted = db.execute(
            text("DELETE FROM vehicle_positions WHERE recorded_at < now() - make_interval(days => :d)"), {"d": days}
        ).rowcount
        db.commit()
        return deleted
