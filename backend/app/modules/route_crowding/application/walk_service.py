"""Đường đi bộ theo phố, hỏi OSRM chạy trong mạng nội bộ. Không ghi tọa độ khách vào log hay database."""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any

from app.core.config import get_settings
from app.core.errors import ProblemException
from app.modules.route_crowding.domain.journey_models import haversine_m, is_in_service_area
from app.modules.route_crowding.domain.walk_models import WalkRouteRequest, parse_osrm

MAX_WALK_M = 5_000
# Xa lối đi hơn mức này thì kết quả của OSRM là đường của chỗ khác
MAX_SNAP_M = 300


def _unavailable() -> ProblemException:
    return ProblemException(
        status=503,
        code="WALK_ROUTE_UNAVAILABLE",
        title="Chưa có đường đi bộ",
        detail="Chưa tìm được đường đi bộ theo phố. Bản đồ chỉ hướng thẳng tới nơi.",
    )


def walk_route(body: WalkRouteRequest) -> dict[str, Any]:
    a, b = body.origin, body.dest
    if not is_in_service_area(a.lat, a.lng) or not is_in_service_area(b.lat, b.lng):
        raise ProblemException(
            status=422,
            code="OUT_OF_SERVICE_AREA",
            title="Ngoài khu vực phục vụ",
            detail="Điểm đi hoặc điểm đến nằm ngoài khu vực TP.HCM được hỗ trợ.",
        )
    if haversine_m(a.lat, a.lng, b.lat, b.lng) > MAX_WALK_M:
        raise ProblemException(
            status=422, code="VALIDATION_ERROR", title="Quá xa để đi bộ", detail="Chỉ dẫn đi bộ trong phạm vi 5 km."
        )
    settings = get_settings()
    if not settings.osrm_url:
        raise _unavailable()
    url = (
        f"{settings.osrm_url.rstrip('/')}/route/v1/foot/{a.lng:.6f},{a.lat:.6f};{b.lng:.6f},{b.lat:.6f}"
        "?steps=true&overview=full&geometries=geojson"
    )
    try:
        with urllib.request.urlopen(url, timeout=settings.osrm_timeout_seconds) as res:  # noqa: S310
            result = parse_osrm(json.load(res))
    except (urllib.error.URLError, OSError, ValueError, KeyError, IndexError, TypeError):
        # Không kèm lỗi gốc: địa chỉ gọi có tọa độ của khách
        raise _unavailable() from None
    if result.pop("snap_m") > MAX_SNAP_M:
        raise _unavailable()
    return result
