from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field


class CounterLoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=128)
    password: str = Field(..., min_length=1, max_length=256)
    public_key: str = Field(..., min_length=32, max_length=2048)
    challenge_id: uuid.UUID
    signature: str = Field(..., min_length=16, max_length=1024)
    device_name: str | None = Field(default=None, max_length=128)
    device_label: str | None = Field(default=None, max_length=128)


class CounterOpenShiftRequest(BaseModel):
    opening_cash: int = Field(..., ge=0, le=50_000_000)
    device_time: int | None = None


class CounterCloseShiftRequest(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class CounterReceiveCashRequest(BaseModel):
    received_cash: int = Field(..., ge=0, le=500_000_000)
    note: str | None = Field(default=None, max_length=500)


class CounterOtpRequest(BaseModel):
    phone: str = Field(..., min_length=9, max_length=20)
    purpose: Literal["CARD_ISSUE", "REPORT_LOST", "REPLACE_CARD", "LOOKUP"] = "LOOKUP"


class CounterOtpVerifyRequest(BaseModel):
    challenge_id: uuid.UUID
    otp_code: str = Field(..., min_length=6, max_length=6)


LookupReason = Literal[
    "TOPUP",
    "CARD_ISSUE_REPLACE",
    "REPORT_LOST",
    "CARD_RETURN",
    "CONCESSION",
    "COMPLAINT",
]


class CounterLookupRequest(BaseModel):
    reason: LookupReason
    card_uid: str | None = None
    phone: str | None = None
    otp_challenge_id: uuid.UUID | None = None
    complaint_id: uuid.UUID | None = None
    qr: str | None = Field(default=None, max_length=2048)


class CounterTopupSuggestionsRequest(BaseModel):
    user_id: uuid.UUID | None = None
    card_uid: str | None = None
    phone: str | None = None
    otp_challenge_id: uuid.UUID | None = None
    amount: int | None = Field(default=None, gt=0, le=50_000_000)


class CounterCashTopupRequest(BaseModel):
    amount: int = Field(..., gt=0, le=50_000_000)
    card_uid: str | None = None
    phone: str | None = None
    user_id: uuid.UUID | None = None
    otp_challenge_id: uuid.UUID | None = None


class CounterIssueQuoteRequest(BaseModel):
    initial_topup: int = Field(default=0, ge=0, le=50_000_000)


class CounterIssueCardRequest(BaseModel):
    phone: str = Field(..., min_length=9, max_length=20)
    otp_challenge_id: uuid.UUID
    card_uid: str = Field(..., min_length=3, max_length=128)
    initial_topup: int = Field(default=0, ge=0, le=50_000_000)
    card_type: Literal["STANDARD", "CONCESSION"] = "STANDARD"
    managed_by_phone: str | None = None
    print_guide: bool = True


class CounterReportLostRequest(BaseModel):
    otp_challenge_id: uuid.UUID | None = None
    # Đúng một trong hai: otp_challenge_id hoặc số CCCD trên thẻ gốc (mất SIM)
    cccd_number: str | None = Field(default=None, max_length=32)
    reason: str | None = Field(default=None, max_length=500)


class CounterReissueCardRequest(BaseModel):
    new_card_uid: str = Field(..., min_length=3, max_length=128)
    otp_challenge_id: uuid.UUID
    print_guide: bool = True


class CounterReplaceCardRequest(BaseModel):
    new_card_uid: str = Field(..., min_length=3, max_length=128)
    otp_challenge_id: uuid.UUID
    reason: str = Field(..., min_length=1, max_length=500)
    print_guide: bool = True


class CounterReturnCardRequest(BaseModel):
    customer_consent: bool
    card_damaged: bool = False
    reason: str | None = Field(default=None, max_length=500)
    expected_total_paid_out: int | None = Field(default=None, ge=0)
    expected_kept_in_wallet: int | None = Field(default=None, ge=0)


class CounterConcessionRequest(BaseModel):
    user_id: uuid.UUID
    school: str = Field(..., min_length=2, max_length=200)
    school_year: str = Field(..., min_length=9, max_length=9)
    document_base64: str = Field(..., min_length=10)
    cccd_document_base64: str | None = Field(default=None, max_length=8_000_000)


class CounterElderlyVerifyRequest(BaseModel):
    user_id: uuid.UUID
    cccd_qr_raw: str = Field(..., min_length=10, max_length=1024)
    preview: bool = False


class CounterComplaintRequest(BaseModel):
    user_id: uuid.UUID
    reason: Literal["DOUBLE_CHARGE", "WRONG_FARE", "NO_EXIT_REFUND", "NOT_MY_TRIP", "OTHER"] = "WRONG_FARE"
    scan_log_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=20)
    description: str | None = Field(default=None, max_length=1000)
