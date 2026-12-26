from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

IncidentKind = Literal["UNSPECIFIED", "ASSAULT", "MEDICAL", "FIRE", "ACCIDENT", "BREAKDOWN", "OTHER"]


class RaiseIncidentRequest(BaseModel):
    id: uuid.UUID
    shift_id: uuid.UUID
    trip_id: uuid.UUID | None = None
    kind: IncidentKind = "UNSPECIFIED"
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    pressed_at: datetime


class UpdateIncidentRequest(BaseModel):
    kind: IncidentKind | None = None
    false_alarm: bool | None = None


class ResolveIncidentRequest(BaseModel):
    note: str = Field(min_length=1, max_length=500)
    false_alarm: bool = False
