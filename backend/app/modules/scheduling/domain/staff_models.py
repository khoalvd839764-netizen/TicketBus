from __future__ import annotations

import uuid
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class CreateStaffAbsenceRequest(BaseModel):
    from_date: date
    to_date: date
    kind: Literal["ANNUAL", "SICK", "PERSONAL"]
    reason: str = Field(..., min_length=3, max_length=500)
    images_base64: list[str] | None = Field(default=None, max_length=5)


class CreateStaffTicketRequest(BaseModel):
    kind: Literal["ACCOUNT", "DEVICE", "NETWORK", "OTHER"] = "DEVICE"
    description: str = Field(..., min_length=3, max_length=1000)
    device_id: uuid.UUID | None = None
    images_base64: list[str] | None = Field(default=None, max_length=5)


class ReopenStaffTicketRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class AddStaffTicketNoteRequest(BaseModel):
    note: str = Field(..., min_length=3, max_length=500)
    images_base64: list[str] | None = Field(default=None, max_length=5)
