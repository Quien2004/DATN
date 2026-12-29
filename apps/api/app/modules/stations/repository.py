"""Explicit read-only sources. A failing source never switches to another one."""
import os
import json
from pathlib import Path
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import httpx
import psycopg2 as psycopg
from psycopg2.extras import RealDictCursor
from contextlib import closing

from src.aqi import calc_pm25_aqi  # loads shared AQI breakpoints
from src.dust_alert import detect_dust
from src.forecast_snapshot import SNAPSHOT_SQL
from src.live_sample import SAMPLE_SQL, latest_reading
from deploy.chart_history import chart_history


QUALITY_SQL = """WITH errors AS (
    SELECT DISTINCT ON (f.horizon_h,f.target_time)
     f.horizon_h, abs(f.pm25_pred-a.pm25)::float AS error
    FROM forecasts f JOIN agg_1min a
    ON a.device_id=f.device_id AND a.ts_minute=f.target_time
    WHERE f.device_id='node01' AND run_source='cli' AND model='xgb'
    AND weather_source='node-only-24-v2' AND a.pm25 >= 0 AND f.pm25_pred >= 0
    AND f.target_time = f.origin_utc + f.horizon_h * interval '1 hour'
    AND issued_at < target_time AND created_at < target_time
    AND target_time BETWEEN now()-interval '30 days' AND now()-interval '1 minute'
    ORDER BY f.horizon_h, f.target_time, f.issued_at)
    SELECT horizon_h, count(*) AS samples, avg(error) AS mae,
      CASE WHEN count(*) >= 30 THEN
        percentile_disc(0.90) WITHIN GROUP (ORDER BY error)
      END AS p90
    FROM errors GROUP BY horizon_h"""


def cached_effects(issued):
    """Use the existing SHAP worker cache only for the matching issue."""
    state = Path(os.environ.get("NHIPTHO_STATE", Path(__file__).resolve().parents[5] / "deploy/private"))
    try:
        raw = json.loads((state / "mobile-shap.json").read_text(encoding="utf-8"))
        if datetime.fromisoformat(raw["issued"]) == issued and isinstance(raw["items"], dict):
            return raw["items"]
    except (OSError, KeyError, TypeError, ValueError):
        pass
    return {}


def day_start(day):
    return datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=timezone(timedelta(hours=7)))


def read(resource, day=None):
    origin = os.getenv("STATION_ORIGIN", "").rstrip("/")
    dsn = os.getenv("STATION_DSN")
    if bool(dsn) == bool(origin):
        raise ValueError("Select exactly one source")
    if dsn:
        return from_db(dsn, resource, day)
    url = urlsplit(origin)
    if url.scheme != "https" or not url.hostname or url.username or url.path or url.query or url.fragment:
        raise ValueError("Invalid station origin")
    path = "/station/node01" + ("/dust" if resource == "dust" else "")
    result = httpx.get(origin + path, params={"day": day} if day else None,
                       timeout=7, follow_redirects=False)
    result.raise_for_status()
    data = result.json()
    if not isinstance(data, dict) or (day and data.get("day") != day):
        raise ValueError("Unexpected station response")
    return data


def from_db(dsn, resource, day):
    with closing(psycopg.connect(dsn, connect_timeout=4,
                         options="-c default_transaction_read_only=on -c statement_timeout=4000 -c timezone=UTC")) as db, db.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        if day:
            start = day_start(day)
            with db.cursor() as cur:
                return dict(day=day, **chart_history(cur, start, start + timedelta(days=1)))
        cur.execute(SAMPLE_SQL, ("node01",))
        rows = cur.fetchall()
        latest = latest_reading(rows)
        if resource == "dust":
            return dict(latest=latest, **detect_dust(rows))
        cur.execute("""
            SELECT ts_hour AS time, CASE WHEN is_complete THEN aqi END AS aqi
            FROM aqi_hourly WHERE device_id = 'node01' AND ts_hour + interval '1 hour' <= now()
            ORDER BY ts_hour DESC LIMIT 1
        """)
        hourly = cur.fetchone()
        forecasts = []
        quality = {}
        try:
            cur.execute("SAVEPOINT snapshot_read")
            cur.execute(SNAPSHOT_SQL, ("node01", "node01"))
            forecasts = [dict(issued=r["issued_at"], origin=r["origin_utc"], time=r["target_time"],
                              horizon=r["horizon_h"], pm=r["pm25_pred"], band=r["aqi_pred"],
                              run_source="cli", weather_source=r["weather_source"], native=True)
                         for r in cur.fetchall()]
            if forecasts:
                effects = cached_effects(forecasts[0]["issued"])
                for point in forecasts:
                    point["shap"] = effects.get(str(point["horizon"]))
                cur.execute(QUALITY_SQL)
                quality = {str(row["horizon_h"]): dict(row) for row in cur.fetchall()}
        except (psycopg.errors.UndefinedColumn, psycopg.errors.UndefinedTable):
            # A legacy DB cannot prove the run source. Never substitute a backfill.
            cur.execute("ROLLBACK TO SAVEPOINT snapshot_read")
        with db.cursor() as cur:
            cur.execute("""
                SELECT extract(epoch FROM ts_minute)::bigint * 1000, pm25::float
                FROM agg_1min WHERE device_id='node01' AND pm25 >= 0 AND pm25 < 'Infinity'
                AND ts_minute >= now()-interval '24 hours'
                AND ts_minute + interval '1 minute' <= now() ORDER BY ts_minute
            """)
            return dict(latest=latest, hourly=hourly, forecasts=forecasts, quality=quality, history=cur.fetchall())
