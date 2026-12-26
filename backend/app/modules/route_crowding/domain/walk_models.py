"""Đổi kết quả OSRM (đi bộ) thành chỉ dẫn tiếng Việt."""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.modules.route_crowding.domain.journey_models import LatLng

_TURNS = {
    "left": "Rẽ trái",
    "slight left": "Chếch sang trái",
    "sharp left": "Rẽ gắt sang trái",
    "right": "Rẽ phải",
    "slight right": "Chếch sang phải",
    "sharp right": "Rẽ gắt sang phải",
    "uturn": "Quay lại",
    "straight": "Đi thẳng",
}


class WalkRouteRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    origin: LatLng = Field(alias="from")
    dest: LatLng = Field(alias="to")


def step_text(kind: str, modifier: str | None, road: str) -> str:
    if kind == "arrive":
        return "Tới nơi"
    if kind == "depart":
        return f"Đi theo {road}" if road else "Bắt đầu đi"
    if kind in ("roundabout", "rotary", "roundabout turn"):
        return f"Qua vòng xoay vào {road}" if road else "Qua vòng xoay"
    turn = _TURNS.get(modifier or "straight", "Đi tiếp")
    return f"{turn} vào {road}" if road else turn


def parse_osrm(payload: dict[str, Any]) -> dict[str, Any]:
    route = payload["routes"][0]
    steps = []
    for step in route["legs"][0]["steps"]:
        man = step["maneuver"]
        kind, modifier = str(man["type"]), man.get("modifier")
        # Đường đổi tên hoặc hơi cong mà vẫn đi tiếp thì không cần nhắc
        if kind in ("new name", "continue") and modifier in (None, "straight", "slight left", "slight right") and steps:
            steps[-1]["distance_m"] += round(step["distance"])
            continue
        steps.append(
            {
                "text": step_text(kind, modifier, (step.get("name") or "").strip()),
                "turn": "arrive" if kind == "arrive" else "depart" if kind == "depart" else modifier or "straight",
                "distance_m": round(step["distance"]),
                "lat": float(man["location"][1]),
                "lng": float(man["location"][0]),
            }
        )
    return {
        "distance_m": round(route["distance"]),
        "path": [[float(lat), float(lng)] for lng, lat in route["geometry"]["coordinates"]],
        "steps": steps,
        # Điểm đi, điểm đến cách lối đi gần nhất bao xa
        "snap_m": round(max(float(w["distance"]) for w in payload["waypoints"])),
    }
