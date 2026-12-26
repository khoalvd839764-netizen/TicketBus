from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class CreateTopupOrderRequest(BaseModel):
    amount: int
    gateway: str = Field(min_length=1)
    # Nạp vào ví chủ của thẻ mà người gọi quản lý hộ; bỏ trống thì nạp ví của mình
    card_id: uuid.UUID | None = None


class ReportLostCardRequest(BaseModel):
    otp_challenge_id: uuid.UUID
    code: str = Field(min_length=1)
    reason: str | None = None


class PurchasePassRequest(BaseModel):
    kind: str = Field(min_length=1)
    fare_group_id: uuid.UUID | None = None
    route_id: uuid.UUID | None = None

    @field_validator("fare_group_id", "route_id", mode="before")
    @classmethod
    def _blank_is_none(cls, value: object) -> object:
        return value or None


class ExitSampleInput(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    accuracy_m: float = Field(ge=0, allow_inf_nan=False)
    measured_at: datetime


class ExitConfirmRequest(BaseModel):
    exit_id: uuid.UUID
    scan_on_id: uuid.UUID | None = None
    lat1: float = Field(ge=-90, le=90)
    lng1: float = Field(ge=-180, le=180)
    accuracy1_m: float = Field(ge=0, allow_inf_nan=False)
    measured_at1: datetime
    lat2: float = Field(ge=-90, le=90)
    lng2: float = Field(ge=-180, le=180)
    accuracy2_m: float = Field(ge=0, allow_inf_nan=False)
    measured_at2: datetime
    is_mocked: bool = False
    offline_samples: list[ExitSampleInput] = Field(default_factory=list, max_length=200)
    signature: str | None = None


class TripRatingRequest(BaseModel):
    crowd: str | None = None
    stars: int | None = Field(default=None, ge=1, le=5)
