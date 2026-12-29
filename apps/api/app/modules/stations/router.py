from typing import Annotated
from datetime import timedelta

import httpx
import psycopg2 as psycopg
from fastapi import APIRouter, HTTPException, Query

from . import repository
from .schemas import Dust, History, Snapshot

router = APIRouter(prefix="/api/v1/stations/{station_id}")


def load(station_id, resource, schema, day=None):
    if station_id != "node01":
        raise HTTPException(404, "Trạm không tồn tại")
    try:
        return schema.model_validate(repository.read(resource, day))
    except (ValueError, psycopg.Error, httpx.HTTPError):
        raise HTTPException(503, "Chưa thể đọc dữ liệu trạm") from None


@router.get("/snapshot")
def snapshot(station_id: str) -> Snapshot:
    return load(station_id, "snapshot", Snapshot)


@router.get("/dust")
def dust(station_id: str) -> Dust:
    return load(station_id, "dust", Dust)


@router.get("/history")
def history(station_id: str, day: Annotated[str, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")]) -> History:
    try:
        repository.day_start(day) + timedelta(days=1)
    except (ValueError, OverflowError):
        raise HTTPException(422, "Ngày không hợp lệ") from None
    return load(station_id, "history", History, day)
