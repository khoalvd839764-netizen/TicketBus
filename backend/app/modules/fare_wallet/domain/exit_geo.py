"""Hàm thuần kiểm tra vị trí GPS xác nhận xuống xe (so 3 vị trí: điện thoại, trạm, xe).

Không phụ thuộc FastAPI, SQLAlchemy hay thiết bị thật để unit test trực tiếp.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Sequence


@dataclass(frozen=True)
class StopPoint:
    seq: int
    name: str
    lat: float
    lng: float


@dataclass(frozen=True)
class GpsSample:
    lat: float
    lng: float
    accuracy_m: float
    measured_at: datetime


@dataclass(frozen=True)
class ExitGeoConfig:
    radius_m: float = 100.0
    max_accuracy_m: float = 50.0
    leave_distance_m: float = 100.0
    bus_visit_window_min: int = 15
    bus_stale_seconds: int = 60
    wait_seconds: int = 180


@dataclass(frozen=True)
class ThreeWayExitDecision:
    status: str  # REFUNDED | WAITING_BUS | REJECTED
    reason_code: str | None
    message: str
    gps_check: str | None = None  # THREE_WAY | PHONE_ONLY
    stop_off: StopPoint | None = None
    bus_distance_m: int | None = None
    flag_kind: str | None = None  # EXIT_NOT_ON_ROUTE | MOCK_LOCATION


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Khoảng cách bề mặt Trái Đất (mét) giữa hai tọa độ WGS84."""
    r = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def find_nearest_stop_within(
    sample: GpsSample,
    candidates: Sequence[StopPoint],
    radius_m: float,
) -> StopPoint | None:
    best: StopPoint | None = None
    best_dist = float("inf")
    for stop in candidates:
        d = haversine_m(sample.lat, sample.lng, stop.lat, stop.lng)
        if d <= radius_m and d < best_dist:
            best = stop
            best_dist = d
    return best


def evaluate_three_way_exit(
    *,
    sample1: GpsSample,
    sample2: GpsSample,
    stops_after_board: Sequence[StopPoint],
    last_seq_on_direction: int,
    bus_positions: Sequence[GpsSample],
    incident_trip: bool = False,
    is_mocked: bool = False,
    later_samples: Sequence[GpsSample] = (),
    config: ExitGeoConfig = ExitGeoConfig(),
) -> ThreeWayExitDecision:
    """Đánh giá yêu cầu xác nhận xuống bằng GPS theo đặc tả exit-confirm.md."""
    if is_mocked:
        return ThreeWayExitDecision(
            status="REJECTED",
            reason_code="MOCK_LOCATION_DETECTED",
            message="Phát hiện vị trí giả lập. Không thể hoàn chênh lệch.",
            flag_kind="MOCK_LOCATION",
        )

    if sample1.accuracy_m > config.max_accuracy_m or sample2.accuracy_m > config.max_accuracy_m:
        return ThreeWayExitDecision(
            status="REJECTED",
            reason_code="GPS_ACCURACY_LOW",
            message="Tín hiệu GPS yếu, ra chỗ thoáng và thử lại.",
        )

    if not stops_after_board:
        return ThreeWayExitDecision(
            status="REJECTED",
            reason_code="EXIT_STOP_NOT_FOUND",
            message="Không tìm thấy trạm xuống hợp lệ sau trạm lên theo chiều chạy.",
        )

    stop1 = find_nearest_stop_within(sample1, stops_after_board, config.radius_m)
    if stop1 is None:
        return ThreeWayExitDecision(
            status="REJECTED",
            reason_code="EXIT_STOP_NOT_FOUND",
            message="Bạn chưa đứng trong bán kính trạm xuống hợp lệ.",
        )

    dist2_to_stop = haversine_m(sample2.lat, sample2.lng, stop1.lat, stop1.lng)
    if dist2_to_stop > config.radius_m:
        return ThreeWayExitDecision(
            status="REJECTED",
            reason_code="LEFT_STOP_EARLY",
            message="Bạn đã rời trạm trước lần đo thứ hai. Quay lại trạm để thử lại.",
        )

    # Trạm cuối tuyến: không cần chờ tách khỏi xe
    is_last_stop = stop1.seq >= last_seq_on_direction

    # Chuyến bị sự cố: không so với xe cũ, chỉ dùng GPS điện thoại
    if incident_trip:
        return ThreeWayExitDecision(
            status="REFUNDED",
            reason_code=None,
            message="Đã xác nhận xuống xe (chuyến sự cố).",
            gps_check="PHONE_ONLY",
            stop_off=stop1,
            bus_distance_m=None,
        )

    # Chỉ dùng vị trí xe đủ chính xác; vị trí của một mẫu là vị trí gần giờ đo nhất và còn mới
    usable = [p for p in bus_positions if p.accuracy_m <= config.max_accuracy_m]

    def bus_near(sample: GpsSample) -> GpsSample | None:
        fresh = [
            p
            for p in usable
            if -15 <= (sample.measured_at - p.measured_at).total_seconds() <= config.bus_stale_seconds
        ]
        return min(fresh, key=lambda p: abs((sample.measured_at - p.measured_at).total_seconds()), default=None)

    def refunded(message: str, gps_check: str, distance: float | None) -> ThreeWayExitDecision:
        return ThreeWayExitDecision(
            status="REFUNDED",
            reason_code=None,
            message=message,
            gps_check=gps_check,
            stop_off=stop1,
            bus_distance_m=None if distance is None else int(round(distance)),
        )

    bus2 = bus_near(sample2)
    if bus2 is None:
        return refunded("Đã xác nhận xuống xe theo GPS điện thoại.", "PHONE_ONLY", None)
    dist2 = haversine_m(sample2.lat, sample2.lng, bus2.lat, bus2.lng)
    if is_last_stop:
        return refunded("Đã xác nhận xuống tại trạm cuối.", "THREE_WAY", dist2)

    ref_time = sample2.measured_at
    bus_visited_stop = any(
        haversine_m(p.lat, p.lng, stop1.lat, stop1.lng) <= config.radius_m
        for p in usable
        if -15 <= (ref_time - p.measured_at).total_seconds() <= config.bus_visit_window_min * 60
    )
    if not bus_visited_stop:
        return ThreeWayExitDecision(
            status="REJECTED",
            reason_code="EXIT_NOT_ON_ROUTE",
            message="Xe chưa ghé trạm này trong thời gian gần đây.",
            stop_off=stop1,
            flag_kind="EXIT_NOT_ON_ROUTE",
        )

    # Lần đo 2 hoặc một lần đo lại sau đó (không cần gần trạm) đã cách xe đủ xa
    deadline = ref_time + timedelta(seconds=config.wait_seconds)
    later = sorted(
        (
            p
            for p in later_samples
            if p.accuracy_m <= config.max_accuracy_m and ref_time < p.measured_at <= deadline
        ),
        key=lambda p: p.measured_at,
    )
    last_dist = dist2
    for sample in (sample2, *later):
        bus = bus_near(sample)
        if bus is None:
            continue
        last_dist = haversine_m(sample.lat, sample.lng, bus.lat, bus.lng)
        if last_dist >= config.leave_distance_m:
            return refunded("Đã xác nhận xuống xe và hoàn chênh lệch.", "THREE_WAY", last_dist)

    return ThreeWayExitDecision(
        status="WAITING_BUS",
        reason_code="VEHICLE_NEAR",
        message="Đang chờ xe rời trạm. Vui lòng giữ ứng dụng mở.",
        stop_off=stop1,
        bus_distance_m=int(round(last_dist)),
    )
