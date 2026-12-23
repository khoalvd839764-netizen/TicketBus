from __future__ import annotations

import uuid

from pydantic import BaseModel, Field, model_validator


class ExitSignalRequest(BaseModel):
    signal_id: uuid.UUID
    scan_on_id: uuid.UUID
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def _both_coordinates(self) -> ExitSignalRequest:
        if (self.lat is None) != (self.lng is None):
            raise ValueError("lat và lng phải đi cùng nhau.")
        return self
