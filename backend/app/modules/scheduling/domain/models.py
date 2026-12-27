from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class CreateAssignmentRequest(BaseModel):
    user_id: uuid.UUID
    role: Literal["CREW", "CASHIER"]
    duty: Literal["DRIVER", "ATTENDANT"] | None = None
    pos_holder: bool = False
    route_id: uuid.UUID | None = None
    vehicle_plate: str | None = Field(default=None, max_length=32)
    counter_location: str | None = Field(default=None, max_length=120)
    start_at: datetime
    end_at: datetime
    override_reason: str | None = Field(default=None, max_length=500)
