from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import public_endpoint
from app.modules.route_crowding.application.service import RouteService

router = APIRouter(prefix="/api/v1/passenger/public", tags=["routes"])


@router.get("/routes")
@public_endpoint
def list_public_routes(db: Session = Depends(get_db)) -> dict[str, Any]:
    return RouteService(db).list_public_routes()


@router.get("/routes/{route_id}")
@public_endpoint
def get_public_route(route_id: uuid.UUID, db: Session = Depends(get_db)) -> dict[str, Any]:
    return RouteService(db).get_public_route(route_id)


@router.get("/routes/{route_id}/crowding")
@public_endpoint
def get_route_crowding(route_id: uuid.UUID, db: Session = Depends(get_db)) -> dict[str, Any]:
    return RouteService(db).get_route_crowding(route_id)
