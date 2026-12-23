from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class AssignVehicleRequest(BaseModel):
    vehicle_plate: str = Field(..., min_length=3, max_length=32)


class ExitReaderAuthRequest(BaseModel):
    public_key: str = Field(..., min_length=32, max_length=2048)
    challenge_id: uuid.UUID
    signature: str = Field(..., min_length=16, max_length=1024)


class ExitReaderTapRequest(BaseModel):
    event_id: uuid.UUID
    method: Literal["QR", "NFC"] = "NFC"
    card_uid: str | None = None
    qr_token: str | None = None
    stop_seq: int = Field(..., ge=1, le=500)
    scanned_at: datetime | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    device_seq: int | None = Field(default=None, ge=1)
    prev_hmac_hex: str | None = None
    hmac_hex: str | None = None


class ExitReaderSyncRequest(BaseModel):
    events: list[ExitReaderTapRequest] = Field(..., min_length=1, max_length=200)


class ExitReaderPositionRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, le=5000)
    recorded_at: datetime | None = None
