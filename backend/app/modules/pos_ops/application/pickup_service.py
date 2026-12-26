"""Khách ở trạm báo xe đón: POS của xe chưa qua trạm thấy có bao nhiêu khách chờ. Không động tới ví hay lượt đi."""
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
from app.modules.pos_ops.domain.pickup_models import PickupCloseRequest, PickupCreateRequest, matching_lines
from app.modules.pos_ops.infrastructure.repository import PosOpsRepository

# POS hỏi 5 giây một lần; quá mức này coi như xe mất liên lạc, không tính là xe sắp tới
BUS_FRESH_S = 20


class PickupService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = PosOpsRepository(db)
        self.fare_svc = FareWalletService(db)

    def _policy(self, key: str, default: int) -> int:
        policies = self.fare_svc.repo.get_policies_at(self.fare_svc.today_business_date())
        value = self.fare_svc._policy_int(policies, key, default)
        return value if value > 0 else default

    # ---------- App Hành khách ----------
    def create(self, scope: DataScope, body: PickupCreateRequest) -> dict[str, Any]:
        # Hai lần bấm đồng thời của một tài khoản đi lần lượt
        self.db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"pickup:{scope.user_id}"}
        )
        owner = self.db.execute(
            text("SELECT user_id FROM pickup_requests WHERE id = :id"), {"id": body.request_id}
        ).scalar_one_or_none()
        if owner is not None:
            if owner != scope.user_id:
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Mã yêu cầu đã dùng",
                    detail="Tạo mã mới rồi gửi lại.",
                )
            return self.get(scope, body.request_id)

        limit = self._policy("PICKUP_MAX_PER_HOUR", 6)
        recent = self.db.execute(
            text(
                "SELECT count(*) FROM pickup_requests "
                "WHERE user_id = :uid AND created_at > now() - interval '1 hour'"
            ),
            {"uid": scope.user_id},
        ).scalar_one()
        if recent >= limit:
            raise ProblemException(
                status=429,
                code="PICKUP_RATE_LIMITED",
                title="Báo quá nhiều lần",
                detail=f"Bạn chỉ báo xe được {limit} lần mỗi giờ. Hãy vẫy xe khi xe tới.",
            )

        lines = self._lines(body)
        self.db.execute(
            text(
                "UPDATE pickup_requests SET closed_at = now(), "
                "close_reason = CASE WHEN expires_at <= now() THEN 'EXPIRED' ELSE 'REPLACED' END "
                "WHERE user_id = :uid AND closed_at IS NULL"
            ),
            {"uid": scope.user_id},
        )
        self.db.execute(
            text(
                "INSERT INTO pickup_requests (id, user_id, expires_at) "
                "VALUES (:id, :uid, now() + make_interval(mins => :ttl))"
            ),
            {"id": body.request_id, "uid": scope.user_id, "ttl": self._policy("PICKUP_TTL_MIN", 15)},
        )
        self.db.execute(
            text(
                "INSERT INTO pickup_request_lines (request_id, line_no, route_id, direction, stop_seq, stop_name) "
                "VALUES (:rid, :no, :route, :dir, :seq, :name)"
            ),
            [{"rid": body.request_id, "no": i, **line} for i, line in enumerate(lines)],
        )
        return self.get(scope, body.request_id)

    def _lines(self, body: PickupCreateRequest) -> list[dict[str, Any]]:
        today = self.fare_svc.today_business_date()
        chosen = {int(s["seq"]): s for s in self.repo.get_line_stops(body.route_id, body.direction, today)}
        board, alight = chosen.get(body.from_seq), chosen.get(body.to_seq)
        if board is None or alight is None or body.to_seq <= body.from_seq:
            raise ProblemException(
                status=409,
                code="PICKUP_ROUTE_CHANGED",
                title="Tuyến đã thay đổi",
                detail="Trạm lên hoặc trạm xuống không còn đúng. Hãy tìm đường lại.",
            )
        if body.is_mocked or body.accuracy_m > self._policy("EXIT_MAX_ACCURACY_M", 50):
            raise ProblemException(
                status=409,
                code="PICKUP_LOCATION_UNSURE",
                title="Chưa chắc vị trí của bạn",
                detail="Tín hiệu GPS yếu hoặc vị trí không thật. Ra chỗ thoáng rồi thử lại.",
            )
        away = haversine_m(body.lat, body.lng, float(board["lat"]), float(board["lng"]))
        if away > self._policy("PICKUP_RADIUS_M", 100):
            raise ProblemException(
                status=409,
                code="PICKUP_TOO_FAR",
                title="Bạn chưa ở trạm",
                detail=f"Hãy tới trạm {board['name']} rồi báo xe.",
            )
        found = matching_lines(self.repo.get_stops_near([board, alight], today), board, alight)
        key = (body.route_id, body.direction)
        found.pop(key, None)
        ordered = [(key, board), *sorted(found.items(), key=lambda kv: (str(kv[0][0]), kv[0][1]))]
        return [
            {"route": route, "dir": direction, "seq": int(stop["seq"]), "name": stop["name"]}
            for (route, direction), stop in ordered
        ]

    def get(self, scope: DataScope, request_id: uuid.UUID) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    "SELECT id, expires_at, close_reason, expires_at <= now() AS expired "
                    "FROM pickup_requests WHERE id = :id AND user_id = :uid"
                ),
                {"id": request_id, "uid": scope.user_id},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise not_found("Yêu cầu báo xe")
        lines = (
            self.db.execute(
                text(
                    "SELECT l.stop_seq, l.stop_name, r.ref FROM pickup_request_lines l "
                    "JOIN routes r ON r.id = l.route_id WHERE l.request_id = :id ORDER BY l.line_no"
                ),
                {"id": request_id},
            )
            .mappings()
            .all()
        )
        status = row["close_reason"] or ("EXPIRED" if row["expired"] else "OPEN")
        show = self._policy("PICKUP_SHOW_STOPS", 5)
        bus = self._nearest_bus(request_id) if status == "OPEN" else None
        return {
            "request_id": str(row["id"]),
            "status": status,
            "stop": {"seq": int(lines[0]["stop_seq"]), "name": lines[0]["stop_name"]},
            "routes": list(dict.fromkeys(line["ref"] for line in lines)),
            "expires_at": row["expires_at"].isoformat(),
            # Đang hiện trên POS của ít nhất một xe
            "delivered": bus is not None and bus["stops_away"] <= show,
            "nearest_bus": bus,
            "show_stops": show,
        }

    def _nearest_bus(self, request_id: uuid.UUID) -> dict[str, Any] | None:
        row = self.db.execute(
            text(
                "SELECT r.ref, b.stops_away FROM pickup_request_buses b "
                "JOIN trips t ON t.id = b.trip_id JOIN shifts sh ON sh.id = t.shift_id "
                "JOIN routes r ON r.id = sh.route_id "
                "WHERE b.request_id = :id AND b.seen_at > now() - make_interval(secs => :fresh) "
                "AND t.ended_at IS NULL AND sh.status = 'OPEN' "
                "ORDER BY b.stops_away, b.seen_at DESC LIMIT 1"
            ),
            {"id": request_id, "fresh": BUS_FRESH_S},
        ).first()
        return {"route_ref": row[0], "stops_away": int(row[1])} if row else None

    def close(self, scope: DataScope, request_id: uuid.UUID, body: PickupCloseRequest) -> dict[str, Any]:
        self.db.execute(
            text(
                "UPDATE pickup_requests SET closed_at = now(), "
                "close_reason = CASE WHEN expires_at <= now() THEN 'EXPIRED' ELSE :reason END "
                "WHERE id = :id AND user_id = :uid AND closed_at IS NULL"
            ),
            {"id": request_id, "uid": scope.user_id, "reason": body.reason},
        )
        return self.get(scope, request_id)

    # ---------- POS ----------
    def list_for_pos(self, scope: DataScope, trip_id: uuid.UUID, stop_seq: int) -> dict[str, Any]:
        """Số khách chờ ở từng trạm phía trước. `stop_seq` là trạm POS đang ở; chỉ máy đang giữ chuyến mới hỏi được."""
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
                    """
                    SELECT p.id, l.stop_seq, l.stop_name,
                           (SELECT count(*) FROM route_stops rs
                            WHERE rs.route_id = l.route_id AND rs.direction = l.direction
                              AND rs.seq > :seq AND rs.seq <= l.stop_seq
                              AND rs.valid_from <= :today AND (rs.valid_to IS NULL OR rs.valid_to >= :today)
                           ) AS stops_away
                    FROM pickup_request_lines l
                    JOIN pickup_requests p ON p.id = l.request_id
                    WHERE l.route_id = :route AND l.direction = :dir AND l.stop_seq >= :seq
                      AND p.closed_at IS NULL AND p.expires_at > now()
                    ORDER BY l.stop_seq, p.id
                    """
                ),
                {
                    "route": shift["route_id"],
                    "dir": trip["direction"],
                    "seq": stop_seq,
                    "today": self.fare_svc.today_business_date(),
                },
            )
            .mappings()
            .all()
        )
        if rows:
            self.db.execute(
                text(
                    "INSERT INTO pickup_request_buses (request_id, trip_id, stops_away) VALUES (:rid, :tid, :away) "
                    "ON CONFLICT (request_id, trip_id) DO UPDATE SET stops_away = EXCLUDED.stops_away, seen_at = now()"
                ),
                [{"rid": r["id"], "tid": trip_id, "away": r["stops_away"]} for r in sorted(rows, key=lambda r: r["id"])],
            )
        # Xe đã qua trạm thì thôi tính là xe sắp tới
        self.db.execute(
            text("DELETE FROM pickup_request_buses WHERE trip_id = :tid AND NOT (request_id = ANY(:ids))"),
            {"tid": trip_id, "ids": [r["id"] for r in rows]},
        )
        show = self._policy("PICKUP_SHOW_STOPS", 5)
        stops: dict[int, dict[str, Any]] = {}
        for r in rows:
            if r["stops_away"] > show:
                continue
            item = stops.setdefault(
                int(r["stop_seq"]),
                {
                    "stop": {"seq": int(r["stop_seq"]), "name": r["stop_name"]},
                    "stops_away": int(r["stops_away"]),
                    "waiting": 0,
                },
            )
            item["waiting"] += 1
        return {"items": list(stops.values())}


def run_pickup_cleanup_job() -> int:
    """Việc định kỳ: xóa yêu cầu quá hạn lưu, cùng hạn với vị trí xe."""
    with Session(get_app_engine()) as db:
        days = PickupService(db)._policy("VEHICLE_POS_RETENTION_DAYS", 35)
        deleted = db.execute(
            text("DELETE FROM pickup_requests WHERE created_at < :before"),
            {"before": datetime.now(timezone.utc) - timedelta(days=days)},
        ).rowcount
        db.commit()
        return deleted
