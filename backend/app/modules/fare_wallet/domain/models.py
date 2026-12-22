from __future__ import annotations

from pydantic import BaseModel, Field


class CreateTopupOrderRequest(BaseModel):
    amount: int
    gateway: str = Field(min_length=1)
