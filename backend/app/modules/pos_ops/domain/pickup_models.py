from __future__ import annotations

import uuid
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.modules.fare_wallet.domain.exit_geo import haversine_m

# Hai điểm trong dữ liệu trạm cách nhau tới mức này coi là cùng một chỗ đứng chờ
SAME_STOP_M = 30.0


class PickupCreateRequest(BaseModel):
    request_id: uuid.UUID
    route_id: uuid.UUID
    direction: Literal["OUT", "BACK"]
    from_seq: int = Field(ge=0, le=10_000)
    to_seq: int = Field(ge=0, le=10_000)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    accuracy_m: float = Field(ge=0, allow_inf_nan=False)
    is_mocked: bool = False


class PickupCloseRequest(BaseModel):
    reason: Literal["CANCELLED", "LEFT_STOP", "BOARDED"]


def _same_place(a: dict[str, Any], b: dict[str, Any]) -> bool:
    return a["stop_id"] == b["stop_id"] or (
        haversine_m(float(a["lat"]), float(a["lng"]), float(b["lat"]), float(b["lng"])) <= SAME_STOP_M
    )


def matching_lines(
    stops: list[dict[str, Any]], board: dict[str, Any], alight: dict[str, Any]
) -> dict[tuple[Any, str], dict[str, Any]]:
    """Tuyến và chiều đi thẳng được từ trạm lên tới trạm xuống: {(tuyến, chiều): trạm lên của tuyến đó}."""
    groups: dict[tuple[Any, str], tuple[list[dict[str, Any]], list[int]]] = {}
    for s in stops:
        boards, alights = groups.setdefault((s["route_id"], s["direction"]), ([], []))
        if _same_place(s, board):
            boards.append(s)
        if _same_place(s, alight):
            alights.append(int(s["seq"]))
    found = {}
    for key, (boards, alights) in groups.items():
        # Tuyến ghé trạm hai lần thì lấy lần sau cùng còn đi tới được trạm xuống
        usable = [b for b in boards if any(seq > int(b["seq"]) for seq in alights)]
        if usable:
            found[key] = max(usable, key=lambda b: int(b["seq"]))
    return found
