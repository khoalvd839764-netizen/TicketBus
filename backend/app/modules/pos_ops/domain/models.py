from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal, Union

from pydantic import AfterValidator, BaseModel, Field, TypeAdapter


def _storable(value: str) -> str:
    """Chặn ký tự PostgreSQL không lưu được."""
    if "\x00" in value or any("\ud800" <= c <= "\udfff" for c in value):
        raise ValueError("chuỗi chứa ký tự không hợp lệ")
    return value


def _text(max_length: int, min_length: int = 1) -> type[str]:
    return Annotated[str, Field(min_length=min_length, max_length=max_length), AfterValidator(_storable)]  # type: ignore[return-value]


class OpenShiftRequest(BaseModel):
    assignment_id: uuid.UUID
    device_time: int


class SignedEventInput(BaseModel):
    payload: str
    prev_hmac: str | None = None
    hmac: str


class SyncEventsRequest(BaseModel):
    events: list[SignedEventInput] = Field(default_factory=list)


class RevokedSyncTokenRequest(BaseModel):
    public_key: str
    challenge_id: uuid.UUID
    signature: str


class CloseShiftRequest(BaseModel):
    last_seq: int
    pending_count: int = 0


class ForceCloseShiftRequest(BaseModel):
    reason_code: Literal["DEVICE_BROKEN", "DEVICE_LOST", "OTHER"]
    note: _text(500, 0)  # rỗng -> 400 REASON_REQUIRED ở service
    confirm_recent_contact: bool = False


class ReceiveCashRequest(BaseModel):
    received_cash: int = Field(ge=0, le=1_000_000_000, strict=True)
    note: _text(500, 0) | None = None


class ResolveShiftRequest(BaseModel):
    resolution: Literal["PAID_BACK", "MISCOUNT", "COMPANY_BEARS"]
    reason: _text(500, 0)


class ResolveReviewFlagRequest(BaseModel):
    status: Literal["DISMISSED", "CONFIRMED"]
    conclusion: _text(500, 0)
    card_action: Literal["HOLD_AND_NOTIFY", "LOCK_AND_NOTIFY", "UNLOCK"] | None = None
    notify_message: _text(1000, 0) | None = None


class CardStatusRequest(BaseModel):
    reason: _text(500, 0)  # rỗng -> 400 REASON_REQUIRED ở service


# ---------- Nội dung sự kiện POS (khớp packages/api-client/src/types/pos.ts) ----------
# Khoảng occurred_at chấp nhận: 2020-01-01 .. 2100-01-01 (mili giây UTC)
MIN_EVENT_MS = 1_577_836_800_000
MAX_EVENT_MS = 4_102_444_800_000


Seq = Annotated[int, Field(ge=0, le=2**53)]
SEQ_ADAPTER: TypeAdapter[int] = TypeAdapter(Seq)


class _EventBase(BaseModel):
    event_id: uuid.UUID
    seq: Seq
    shift_id: uuid.UUID
    trip_id: uuid.UUID
    occurred_at: int = Field(ge=MIN_EVENT_MS, le=MAX_EVENT_MS)


class TripStartEvent(_EventBase):
    kind: Literal["TRIP_START"]
    direction: Literal["OUT", "BACK"]


class TripEndEvent(_EventBase):
    kind: Literal["TRIP_END"]
    incident: bool = False
    auto_closed: bool = False


class _ScanBase(_EventBase):
    kind: Literal["SCAN"]
    tap: Literal["ON"] = "ON"
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    stop_seq: int | None = Field(default=None, ge=0, le=10_000)
    stop_source: Literal["GPS", "MANUAL"] | None = None
    mode: Literal["ONLINE", "OFFLINE", "PENDING"] = "ONLINE"
    pos_result: Literal["GREEN", "RED", "YELLOW"] | None = None


class QrScan(_ScanBase):
    method: Literal["QR"]
    qr: _text(4096, 0)


class ChildQrScan(_ScanBase):
    method: Literal["CHILD_QR"]
    qr: _text(4096, 0)


class NfcScan(_ScanBase):
    method: Literal["NFC"]
    card_uid: _text(128)


class CccdScan(_ScanBase):
    method: Literal["CCCD"]
    cccd_hash: _text(256)
    birth_year: int = Field(ge=1900, le=2100)


class CashScan(_ScanBase):
    method: Literal["CASH"]
    receipt_no: _text(64)
    cash_amount: int | None = None  # server tự tính giá, không tin số máy gửi


class ManualFreeScan(_ScanBase):
    method: Literal["MANUAL_FREE"]
    manual_reason: Literal["UNDER_AGE", "ELDERLY_VNEID", "CCCD_UNREADABLE", "VEHICLE_TRANSFER", "OTHER"]
    note: _text(500, 0) | None = None


class CompanionScan(_ScanBase):
    method: Literal["COMPANION"]
    companion_of_id: _text(64)


ScanEvent = Annotated[
    Union[QrScan, ChildQrScan, NfcScan, CccdScan, CashScan, ManualFreeScan, CompanionScan],
    Field(discriminator="method"),
]
PosEvent = Union[TripStartEvent, TripEndEvent, ScanEvent]
POS_EVENT_ADAPTER: TypeAdapter = TypeAdapter(PosEvent)


class VehiclePositionRequest(BaseModel):
    trip_id: uuid.UUID | None = None
    vehicle_plate: str | None = None  # bỏ qua: biển số lấy từ ca
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    recorded_at: datetime


class HoldAndNotifyRequest(BaseModel):
    note: _text(1000)


class NotifyDiscrepancyRequest(BaseModel):
    recipient_user_id: uuid.UUID | None = None
    note: _text(1000)
