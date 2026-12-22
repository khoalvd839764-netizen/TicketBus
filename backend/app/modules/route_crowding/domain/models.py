from __future__ import annotations

import uuid
from dataclasses import dataclass


@dataclass(frozen=True)
class StopView:
    id: uuid.UUID
    seq: int
    name: str
    lat: float
    lng: float


@dataclass(frozen=True)
class DirectionView:
    direction: str
    origin: str
    destination: str
    stops: list[StopView]


@dataclass(frozen=True)
class RouteSummaryView:
    id: uuid.UUID
    ref: str
    name: str
    company_name: str | None
    fare_mode: str
    listed_fare: int


@dataclass(frozen=True)
class RouteDetailView(RouteSummaryView):
    exit_methods: list[str]
    directions: list[DirectionView]
