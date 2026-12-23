from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class CreateStaffAbsenceRequest(BaseModel):
    from_date: date
    to_date: date
    kind: Literal["ANNUAL", "SICK", "PERSONAL"]
    reason: str = Field(..., min_length=3, max_length=500)


class CreateStaffTicketRequest(BaseModel):
    kind: Literal["DEVICE", "SHIFT", "OTHER"] = "DEVICE"
    description: str = Field(..., min_length=3, max_length=1000)


class ReopenStaffTicketRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=500)
