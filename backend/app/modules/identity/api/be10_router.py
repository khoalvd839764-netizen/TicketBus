from __future__ import annotations

import uuid
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import DataScope, require_roles
from app.modules.identity.application.be10_service import Be10Service

router = APIRouter(prefix="/api/v1/admin", tags=["be10-companies"])


class UploadCompanyDocumentBody(BaseModel):
    document_base64: str = Field(min_length=16, max_length=15_000_000)


class SuspendCompanyBody(BaseModel):
    reason: str = Field(min_length=1, max_length=1000)


class CreateVehicleBody(BaseModel):
    plate: str = Field(min_length=4, max_length=32)
    seats: int = Field(ge=8, le=120)
    badge_no: str = Field(min_length=1, max_length=64)
    badge_expires_on: date


class UpdateVehicleBody(BaseModel):
    seats: int | None = Field(default=None, ge=8, le=120)
    badge_no: str | None = Field(default=None, min_length=1, max_length=64)
    badge_expires_on: date | None = None
    status: Literal["ACTIVE", "INACTIVE"] | None = None
    reason: str | None = Field(default=None, max_length=500)


@router.post("/company-documents", status_code=201)
def upload_company_document(
    body: UploadCompanyDocumentBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be10Service(db).upload_company_document(scope, body.document_base64)


@router.get("/company-documents/{doc_key:path}")
def download_company_document(
    doc_key: str,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = Be10Service(db).get_company_document(scope, doc_key)
    return Response(content=data, media_type=media)


@router.get("/companies/{company_id}/license-document")
def download_company_license_document(
    company_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> Response:
    data, media = Be10Service(db).get_company_license_document(scope, company_id)
    return Response(content=data, media_type=media)


@router.get("/companies/{company_id}")
def get_company_detail(
    company_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be10Service(db).get_company_detail(scope, company_id)


@router.post("/companies/{company_id}/suspend")
def suspend_company(
    company_id: uuid.UUID,
    body: SuspendCompanyBody,
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be10Service(db).suspend_company(scope, company_id, body.reason)


@router.get("/companies/{company_id}/contracts")
def list_company_contracts(
    company_id: uuid.UUID,
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be10Service(db).list_company_contracts(scope, company_id)


@router.get("/vehicles")
def list_vehicles(
    company_id: uuid.UUID | None = Query(default=None),
    status: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN", "IT")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be10Service(db).list_vehicles(scope, company_id=company_id, status=status)


@router.post("/vehicles", status_code=201)
def create_vehicle(
    body: CreateVehicleBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be10Service(db).create_vehicle(
        scope,
        plate=body.plate,
        seats=body.seats,
        badge_no=body.badge_no,
        badge_expires_on=body.badge_expires_on,
    )


@router.patch("/vehicles/{vehicle_id}")
def update_vehicle(
    vehicle_id: uuid.UUID,
    body: UpdateVehicleBody,
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return Be10Service(db).update_vehicle(
        scope,
        vehicle_id,
        seats=body.seats,
        badge_no=body.badge_no,
        badge_expires_on=body.badge_expires_on,
        status=body.status,
        reason=body.reason,
    )
