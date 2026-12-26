from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class AssignVehicleRequest(BaseModel):
    vehicle_plate: str = Field(..., min_length=3, max_length=32)


class ExitReaderAuthRequest(BaseModel):
    public_key: str = Field(..., min_length=32, max_length=2048)
    challenge_id: uuid.UUID
    signature: str = Field(..., min_length=16, max_length=1024)


class ExitReaderTapRequest(BaseModel):
    event_id: uuid.UUID
    method: Literal["QR", "NFC"] = "NFC"
    card_uid: str | None = Field(default=None, max_length=128)
    qr_token: str | None = Field(default=None, max_length=4096)
    # Rỗng khi đầu đọc không xác định được trạm: không được tự điền trạm đầu
    stop_seq: int | None = Field(default=None, ge=1, le=500)
    scanned_at: datetime | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    device_seq: int | None = Field(default=None, ge=1, le=2**62)
    prev_hmac_hex: str | None = Field(default=None, max_length=128)
    hmac_hex: str | None = Field(default=None, max_length=128)

    @field_validator("card_uid", "qr_token", "prev_hmac_hex", "hmac_hex")
    @classmethod
    def _no_nul(cls, v: str | None) -> str | None:
        if v is not None and "\x00" in v:
            raise ValueError("Chứa ký tự không hợp lệ.")
        return v

    @field_validator("scanned_at")
    @classmethod
    def _sane_time(cls, v: datetime | None) -> datetime | None:
        if v is None:
            return v
        if not 2000 <= v.year <= 2100:
            raise ValueError("Giờ ngoài khoảng hợp lệ.")
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


class ExitReaderSyncRequest(BaseModel):
    # Từng phần tử được kiểm riêng: một sự kiện hỏng không làm kẹt cả gói
    events: list[dict[str, Any]] = Field(..., min_length=1, max_length=200)


class ExitReaderPositionRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, le=5000)
    recorded_at: datetime | None = None
