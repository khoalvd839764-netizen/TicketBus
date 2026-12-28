from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import public_endpoint
from app.modules.route_crowding.application.journey_service import JourneyService
from app.modules.route_crowding.application.service import RouteService
from app.modules.route_crowding.application.walk_service import walk_route
from app.modules.route_crowding.domain.journey_models import PlaceSearchRequest
from app.modules.route_crowding.domain.walk_models import WalkRouteRequest

router = APIRouter(prefix="/api/v1/passenger/public", tags=["routes"])


@router.get("/routes")
@public_endpoint
def list_public_routes(db: Session = Depends(get_db)) -> dict[str, Any]:
    return RouteService(db).list_public_routes()


@router.get("/stops")
@public_endpoint
def list_public_stops(db: Session = Depends(get_db)) -> dict[str, Any]:
    return RouteService(db).list_public_stops()


@router.get("/routes/{route_id}")
@public_endpoint
def get_public_route(route_id: uuid.UUID, db: Session = Depends(get_db)) -> dict[str, Any]:
    return RouteService(db).get_public_route(route_id)


@router.get("/routes/{route_id}/crowding")
@public_endpoint
def get_route_crowding(route_id: uuid.UUID, db: Session = Depends(get_db)) -> dict[str, Any]:
    return RouteService(db).get_route_crowding(route_id)


@router.get("/routes/{route_id}/shape")
@public_endpoint
def get_route_shape(
    route_id: uuid.UUID,
    direction: str = Query(default="OUT"),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return JourneyService(db).get_route_shape(route_id, direction)


@router.post("/places/search")
@public_endpoint
def search_places(body: PlaceSearchRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    return JourneyService(db).search_places(body)


@router.post("/walk-route")
@public_endpoint
def get_walk_route(body: WalkRouteRequest) -> dict[str, Any]:
    return walk_route(body)
