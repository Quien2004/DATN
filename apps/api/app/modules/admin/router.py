"""Read-only operations. Simulations never publish forecasts."""
import csv
import io
import os
from contextlib import closing
from datetime import date, datetime, timedelta
from importlib.util import find_spec
from pathlib import Path

import psycopg2
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from ..stations.repository import day_start
from ..stations.router import history as station_history


from ..auth.router import authorize, require_admin


router = APIRouter(prefix="/api/v1/admin", dependencies=[Depends(authorize)])
ROOT = Path(__file__).resolve().parents[5]


@router.get("/capabilities")
def capabilities():
    """Check access independently of the availability of optional reports."""
    models = [h for h in (3, 6, 24) if (ROOT / f"models/xgb_h{h}h.joblib").is_file()]
    dependencies = ("joblib", "numpy", "pandas", "requests", "xgboost")
    return {
        "source": "postgres" if os.getenv("STATION_DSN") else "station" if os.getenv("STATION_ORIGIN") else "none",
        "simulation": models if models and all(find_spec(pkg) for pkg in dependencies) else [],
    }


@router.get("/metrics")
def metrics():
    fields = ["model", "horizon_hours", "mae", "rmse", "r2", "high_pm25_n"]
    try:
        with (ROOT / "reports/metrics.csv").open(encoding="utf-8-sig") as file:
            return [{k: row[k] for k in fields} for row in csv.DictReader(file)]
    except (OSError, KeyError):
        raise HTTPException(503, "Thiếu báo cáo đánh giá") from None


def station_hours(day):
    """One valid PM2.5 value per completed local minute. Never infer QC flags."""
    start = day_start(day.isoformat())
    elapsed = min(1440, int((datetime.now(start.tzinfo) - start).total_seconds() // 60))
    if elapsed <= 0:
        return []
    feed = station_history("node01", day.isoformat())
    origin = int(start.timestamp()) * 1000
    minutes = {}
    for timestamp, pm in feed.history:
        slot = (timestamp - origin) // 60000
        if 0 <= slot < elapsed and pm >= 0:
            minutes[slot] = pm
    if not minutes:
        return []
    rows = []
    for first in range(0, elapsed, 60):
        samples = []
        longest = gap = 0
        for slot in range(first, min(first + 60, elapsed)):
            if slot in minutes:
                samples.append(minutes[slot])
                gap = 0
            else:
                gap += 1
                longest = max(longest, gap)
        rows.append(dict(hour=first // 60, minutes=len(samples),
                         pm25=sum(samples) / len(samples) if samples else None, gap=longest))
    return rows[::-1]


def hourly(day):
    dsn = os.getenv("STATION_DSN")
    if not dsn:
        if os.getenv("STATION_ORIGIN"):
            return station_hours(day)
        raise HTTPException(503, "Chưa cấu hình nguồn dữ liệu trạm")
    start = day_start(day.isoformat())
    try:
        with closing(psycopg2.connect(dsn, connect_timeout=4,
                     options="-c default_transaction_read_only=on -c statement_timeout=5000")) as db:
            with db.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute("""
                    WITH minutes AS (
                        SELECT generate_series(%s::timestamptz, least(%s::timestamptz, date_trunc('minute', now()))
                            - interval '1 minute', interval '1 minute') AS t
                    ), samples AS (
                        SELECT extract(hour from t AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour,
                            t, a.ts_minute, pm25, pm10, temp, hum, flags,
                            count(a.ts_minute) OVER (ORDER BY t) AS seq
                        FROM minutes LEFT JOIN agg_1min a ON a.ts_minute=t AND device_id='node01'
                    ), gaps AS (
                        SELECT *, count(*) FILTER (WHERE ts_minute IS NULL) OVER (PARTITION BY hour, seq) AS missing
                        FROM samples
                    )
                    SELECT hour, count(ts_minute) AS minutes, avg(pm25) AS pm25, avg(pm10) AS pm10,
                        avg(temp) AS temp, avg(hum) AS hum,
                        count(*) FILTER (WHERE coalesce(flags, '') <> '') AS flagged,
                        max(CASE WHEN ts_minute IS NULL THEN missing ELSE 0 END) AS gap
                    FROM gaps GROUP BY hour ORDER BY hour DESC
                """, (start, start + timedelta(days=1)))
                return cur.fetchall()
    except psycopg2.Error:
        raise HTTPException(503, "Không thể đọc bảng tổng hợp") from None


@router.get("/hourly")
def hours(day: date, first: int = Query(0, ge=0, le=23), last: int = Query(23, ge=0, le=23),
          complete: bool = False, download: bool = False, user=Depends(authorize)):
    if download:
        require_admin(user)
    if first > last:
        raise HTTPException(422, "Khung giờ không hợp lệ")
    rows = [r for r in hourly(day) if first <= r["hour"] <= last and (not complete or r["minutes"] >= 45)]
    if not download:
        return rows
    buffer = io.StringIO()
    fields = ["hour","minutes","pm25","pm10","temp","hum","flagged","gap"]
    if not os.getenv("STATION_DSN") and os.getenv("STATION_ORIGIN"):
        fields = ["hour","minutes","pm25","gap"]
    writer = csv.DictWriter(buffer, fieldnames=fields)
    writer.writeheader()
    writer.writerows(rows)
    return Response(buffer.getvalue().encode("utf-8-sig"), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="node01-{day}.csv"'})


class Scenario(BaseModel):
    pm25: float = Field(ge=0, le=999)
    pm10: float = Field(ge=0, le=999)
    temp: float = Field(ge=-10, le=60)
    hum: float = Field(ge=0, le=100)
    wind: float = Field(ge=0, le=300)


def simulate(**values):
    from src.predict import load_xgb_bundles, run_what_if_simulation
    return run_what_if_simulation(load_xgb_bundles(), **values)


@router.post("/simulate", dependencies=[Depends(require_admin)])
def scenario(v: Scenario):
    try:
        results = simulate(pm25_now=v.pm25, pm10_now=v.pm10, temp_now=v.temp,
                           hum_now=v.hum, wind_speed_now=v.wind)
    except (ImportError, OSError, ValueError, KeyError):
        results = []
    if not results:
        raise HTTPException(503, "Chưa có mô hình mô phỏng phù hợp")
    return [{"horizon":r["horizon_hours"], "pm":r["pm25_pred"], "aqi":r["aqi_pred"]} for r in results]
