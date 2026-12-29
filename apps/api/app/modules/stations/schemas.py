"""Public station fields only. Never forward internal features or credentials."""
from datetime import datetime, timedelta, timezone
from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field, FiniteFloat, computed_field, field_validator

from src.aqi import calc_pm25_aqi


class Sample(BaseModel):
    time: AwareDatetime
    pm25: FiniteFloat | None = Field(None, ge=0, le=999)
    pm10: FiniteFloat | None = Field(None, ge=0, le=999)
    temp: FiniteFloat | None = Field(None, ge=-10, le=60)
    hum: FiniteFloat | None = Field(None, ge=0, le=100)

    @computed_field
    @property
    def aqi(self) -> int | None:
        return calc_pm25_aqi(self.pm25) if self.pm25 is not None else None


class Feed(BaseModel):
    latest: Sample | None

    @field_validator("latest")
    @classmethod
    def fresh(cls, row):
        if row and -5 <= (datetime.now(timezone.utc) - row.time).total_seconds() <= 120:
            return row
        return None


class Dust(Feed):
    status: Literal["alert", "normal", "unavailable"]
    spike: bool = False
    time: AwareDatetime | None = None


class Hour(BaseModel):
    time: AwareDatetime
    aqi: int | None = Field(ge=0, le=500)


class Explanation(BaseModel):
    base: FiniteFloat
    effects: dict[str, FiniteFloat]


class Quality(BaseModel):
    samples: int
    mae: FiniteFloat | None = None
    p90: FiniteFloat | None = None


class Point(BaseModel):
    shap: Explanation | None = None
    native: bool = False
    issued: AwareDatetime
    origin: AwareDatetime
    time: AwareDatetime
    horizon: int
    pm: FiniteFloat = Field(ge=0)
    band: int = Field(ge=0, le=500)
    run_source: Literal["cli"] | None = None
    weather_source: Literal["node-only-24-v2"] | None = None

    @field_validator("shap", mode="before")
    @classmethod
    def optional_explanation(cls, raw):
        if raw is None:
            return None
        try:
            return Explanation.model_validate(raw)
        except ValueError:
            return None


class Snapshot(Feed):
    quality: dict[str, Quality] = Field(default_factory=dict)
    hourly: Hour | None
    forecasts: list[Point]
    history: list[tuple[int, FiniteFloat]]

    @field_validator("forecasts", mode="before")
    @classmethod
    def complete_issue(cls, rows):
        if not isinstance(rows, list) or len(rows) != 24:
            return []
        try:
            points = sorted((Point.model_validate(r) for r in rows), key=lambda p: p.horizon)
        except ValueError:
            return []
        first = points[0]
        if first.issued > datetime.now(timezone.utc):
            return []
        for h, p in enumerate(points, 1):
            if (p.horizon != h or p.issued != first.issued or p.origin != first.origin
                    or p.time != first.origin + timedelta(hours=h) or p.time <= p.issued):
                return []
            if p.shap and abs(p.shap.base + sum(p.shap.effects.values()) - p.pm) > max(0.0001, p.pm * 1e-5):
                p.shap = None
        return points


class History(BaseModel):
    day: str
    history: list[tuple[int, FiniteFloat]]
    chart: list[tuple[int, FiniteFloat, int | None, int | None]]
