from __future__ import annotations

import uuid
from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field

FeedbackKind = Literal["ATTITUDE", "SKIPPED_STOP", "LOST_ITEM", "OTHER"]


class CreateFeedbackBody(BaseModel):
    kind: FeedbackKind
    route_id: uuid.UUID
    occurred_at: AwareDatetime
    description: str = Field(min_length=1, max_length=1000)
    vehicle_plate: str | None = Field(default=None, max_length=20)


class ReplyFeedbackBody(BaseModel):
    reply: str = Field(min_length=1, max_length=1000)
