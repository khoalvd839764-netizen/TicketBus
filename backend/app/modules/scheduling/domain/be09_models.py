from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


TimetableMode = Literal["HEADWAY", "LIST"]


class CreateTimetableBody(BaseModel):
    route_id: uuid.UUID
    direction: Literal["OUT", "BACK"]
    day_type: Literal["WEEKDAY", "SATURDAY", "SUNDAY_HOLIDAY"]
    mode: TimetableMode
    headway_rules: dict[str, Any] = Field(default_factory=dict)
    departure_times: list[str] | None = None
    duration_min: int | None = Field(default=None, ge=5, le=300)
    valid_from: date


class UpdateTimetableBody(BaseModel):
    mode: TimetableMode | None = None
    headway_rules: dict[str, Any] | None = None
    departure_times: list[str] | None = None
    duration_min: int | None = Field(default=None, ge=5, le=300)
    valid_from: date | None = None


class ImportTimetablesCsvBody(BaseModel):
    csv_text: str = Field(min_length=1, max_length=200_000)
    dry_run: bool = True


class GenerateShiftsBody(BaseModel):
    route_id: uuid.UUID
    work_date: date
    num_vehicles: int = Field(ge=1, le=50)
    vehicle_plates: list[str] | None = None
    duty: Literal["DRIVER", "ATTENDANT"] = "ATTENDANT"


class MoveShiftTripsBody(BaseModel):
    planned_trip_ids: list[uuid.UUID] = Field(min_length=1)
    override_reason: str | None = None


class AssignShiftBody(BaseModel):
    user_id: uuid.UUID
    vehicle_plate: str | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    override_reason: str | None = None


class MarkAbsentBody(BaseModel):
    reason: str | None = None


class ReplaceShiftBody(BaseModel):
    user_id: uuid.UUID
    override_reason: str | None = None


class ReviewAbsenceBody(BaseModel):
    decision: Literal["APPROVED", "REJECTED"]
    reject_reason: str | None = None


class CreatePayRateBody(BaseModel):
    duty: Literal["DRIVER", "ATTENDANT", "CASHIER"]
    unit: Literal["TRIP", "HOUR"]
    rate: int = Field(ge=0, le=50_000_000)
    valid_from: date


class CreatePayBonusRuleBody(BaseModel):
    duty: Literal["DRIVER", "ATTENDANT", "CASHIER"]
    metric: Literal["TRIPS", "DAYS"]
    threshold: int = Field(ge=1, le=100_000)
    amount: int = Field(ge=1, le=50_000_000)
    valid_from: date


class ClosePayBonusRuleBody(BaseModel):
    valid_to: date | None = None


class CreatePayAdjustmentBody(BaseModel):
    user_id: uuid.UUID
    month: str = Field(min_length=7, max_length=10)
    kind: Literal["ALLOWANCE", "BONUS", "BACKPAY", "CORRECTION"]
    amount: int = Field(ge=-50_000_000, le=50_000_000)
    reason: str = Field(min_length=1, max_length=500)
    corrects_id: uuid.UUID | None = None


class ReviewPayAdjustmentBody(BaseModel):
    decision: Literal["APPROVED", "REJECTED"]
    note: str | None = Field(default=None, max_length=500)


class VoidPayAdjustmentBody(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


class UpdateOpsSettingsBody(BaseModel):
    settings: dict[str, str]
