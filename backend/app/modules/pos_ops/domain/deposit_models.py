from __future__ import annotations

import uuid
from datetime import date

from pydantic import BaseModel, Field


class VoidBankDepositBody(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


class CreateBankDepositBody(BaseModel):
    amount: int = Field(gt=0, le=2_000_000_000)
    deposited_on: date
    shift_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    proof_base64: str = Field(min_length=1, max_length=8_000_000)
    note: str | None = Field(default=None, max_length=500)
