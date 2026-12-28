from __future__ import annotations

import uuid
from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field

ChangeKind = Literal["FARE", "POLICY", "ROUTE", "REFUND", "COMPANY", "PAYEE"]
ComplaintReason = Literal[
    "DOUBLE_CHARGE",
    "WRONG_FARE",
    "NO_EXIT_REFUND",
    "NOT_MY_TRIP",
    "OTHER",
]
ExitMethod = Literal["APP", "READER"]


class CreateChangeRequestBody(BaseModel):
    kind: ChangeKind
    target_key: str = Field(..., min_length=1, max_length=200)
    company_id: uuid.UUID | None = None
    after: dict[str, Any]
    reason: str = Field(..., min_length=1, max_length=1000)
    decision_no: str | None = Field(default=None, max_length=120)
    effective_from: date | None = None
    submit: bool = False


class PayeeAccountBody(BaseModel):
    bank_bin: str = Field(..., max_length=10)
    account_number: str = Field(..., max_length=30)
    account_name: str = Field(..., max_length=100)


class UpdateChangeRequestBody(BaseModel):
    after: dict[str, Any] | None = None
    reason: str | None = Field(default=None, min_length=1, max_length=1000)
    decision_no: str | None = Field(default=None, max_length=120)
    effective_from: date | None = None


class RejectChangeRequestBody(BaseModel):
    reject_reason: str = Field(..., min_length=1, max_length=1000)


class ExitSuspendBody(BaseModel):
    suspended: list[ExitMethod]
    reason: str = Field(..., min_length=1, max_length=1000)


class CreateComplaintBody(BaseModel):
    scan_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=20)
    reason: ComplaintReason
    description: str | None = Field(default=None, max_length=1000)
    images_base64: list[str] | None = Field(default=None, max_length=5)


class ResolveComplaintBody(BaseModel):
    decision: Literal["ACCEPTED", "REJECTED"]
    refund_amount: int | None = Field(default=None, ge=0)
    reply: str | None = Field(default=None, max_length=1000)
