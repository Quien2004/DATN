"""Quality control (QC) and US EPA (May 2024) AQI aggregation for node sensor data.

Reads raw sensor rows from PostgreSQL table `measurements` (STRICTLY read-only:
never modifies, deletes, or inserts into `measurements`), aggregates to 1-minute
UTC records with anomaly flags, computes hourly NowCast AQI (UTC) and daily AQI
(Asia/Ho_Chi_Minh, UTC+7), and upserts results into `agg_1min`, `aqi_hourly`,
and `aqi_daily`.

QUY TẮC QC & AQI QUAN TRỌNG:
1. AQI tính từ cảm biến giá rẻ (SDS011/DHT11) chỉ mang tính tham khảo
   (indicative only), không thay thế trạm quan trắc chuẩn.
2. Không xóa dữ liệu khi phát hiện bất thường — mọi phút đều được lưu vào
   `agg_1min` kèm chuỗi cờ trong cột `flags` (cách nhau bằng dấu phẩy).
3. Phân tách lỗi cảm biến bụi và DHT11 khi tính AQI:
   - Chỉ loại phút khỏi tính AQI PM khi gặp lỗi nghiêm trọng của cảm biến bụi:
     PM `out_of_range` (ngoài [0, 999]), `pm25_gt_pm10` (pm25 > pm10 + 1.0),
     `pm25` bị `stuck` (>= 30 phút liên tiếp), hoặc PM `null_sensor`.
   - Các lỗi/cảnh báo ở DHT11 (`temp`/`hum` bị `out_of_range` ngoài [-10, 60] /
     [0, 100], `hum_above_range` khi 90 < hum <= 100, `pm_high_humidity` khi
     80 < hum <= 100, DHT `stuck` >= 180 phút, DHT `null_sensor`) cũng như
     `spike` và `gap_before` chỉ gắn cờ thông tin, KHÔNG loại PM khỏi AQI.
4. Quy tắc bảng `aqi_hourly`:
   - Luôn lưu `pm25_avg` và `pm10_avg` (trung bình thô trên các phút PM hợp lệ)
     khi có ít nhất 1 phút hợp lệ, kèm `n_minutes_valid` và cột boolean
     `is_complete = (n_minutes_valid >= 45)`.
   - Các cột `pm25_nowcast`, `pm10_nowcast`, `aqi_pm25`, `aqi_pm10`, `aqi`,
     `category` CHỈ tính từ các giờ `is_complete = true` và để `NULL` ở những
     giờ không đầy đủ (`is_complete = false`).
   - Cả NowCast 12 giờ lẫn `aqi_daily` (yêu cầu >= 18 giờ hợp lệ theo ngày
     Asia/Ho_Chi_Minh) CHỈ sử dụng các giờ `is_complete = true`.
"""

from __future__ import annotations

import argparse
import os
import signal
import sys
import threading
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import numpy as np
import pandas as pd
import psycopg2
from dotenv import load_dotenv
from psycopg2.extras import execute_values

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from aqi import (  # noqa: E402
    calc_nowcast,
    calc_overall_aqi,
    calc_pm10_aqi,
    calc_pm25_aqi,
)

PROJECT_ROOT = SRC_DIR.parent
ENV_PATH = PROJECT_ROOT / ".env"
LOCAL_TIMEZONE = "Asia/Ho_Chi_Minh"

# =============================================================================
# Configurable QC & AQI Threshold Constants
# =============================================================================
PM_MIN = 0.0
PM_MAX = 999.0

# Physical sanity bounds for temp/hum out_of_range (DHT11 > 90% RH is normal in Da Nang)
TEMP_MIN = -10.0
TEMP_MAX = 60.0
HUM_MIN = 0.0
HUM_MAX = 100.0

# Informational humidity flags (do NOT exclude data from AQI)
HUM_ABOVE_RANGE_THRESHOLD = 90.0   # Above DHT11 rated 90% RH (<= 100%)
PM_HIGH_HUMIDITY_THRESHOLD = 80.0  # SDS011 hygroscopic bias warning (> 80%)

PM25_GT_PM10_TOLERANCE = 1.0       # pm25 > pm10 + 1.0 ug/m3 (serious PM flag)

STUCK_PM_MINUTES = 30              # pm25 identical >= 30 consecutive minutes (serious PM)
STUCK_DHT_MINUTES = 180            # temp or hum identical >= 180 consecutive minutes (info)

SPIKE_WINDOW_MINUTES = 15          # rolling window for median & MAD
SPIKE_MIN_PERIODS = 5
SPIKE_MAD_MULTIPLIER = 5.0         # |pm25 - median| > 5 * MAD
SPIKE_ABS_THRESHOLD = 15.0         # AND |pm25 - median| > 15 ug/m3 (info only)

GAP_THRESHOLD_MINUTES = 5          # gap from previous minute > 5 minutes (info only)

MIN_VALID_MINUTES_PER_HOUR = 45    # aqi_hourly.is_complete threshold
NOWCAST_WINDOW_HOURS = 12
MIN_VALID_HOURS_PER_DAY = 18       # aqi_daily validity threshold

DEFAULT_LOOKBACK_DAYS = 3
CONTEXT_PADDING_HOURS = 24         # padding before --since for stuck/spike/NowCast/UTC+7 day

ALL_FLAG_NAMES = (
    "out_of_range",
    "hum_above_range",
    "pm_high_humidity",
    "pm25_gt_pm10",
    "stuck",
    "spike",
    "gap_before",
    "null_sensor",
)

# =============================================================================
# DDL & Upsert SQL (NEVER touches `measurements`)
# =============================================================================
DDL_STATEMENTS = (
    """
    CREATE TABLE IF NOT EXISTS agg_1min (
        device_id  TEXT NOT NULL,
        ts_minute  TIMESTAMPTZ NOT NULL,
        pm25       REAL,
        pm10       REAL,
        temp       REAL,
        hum        REAL,
        n_samples  INTEGER NOT NULL,
        flags      TEXT,
        PRIMARY KEY (device_id, ts_minute)
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS aqi_hourly (
        device_id       TEXT NOT NULL,
        ts_hour         TIMESTAMPTZ NOT NULL,
        pm25_avg        REAL,
        pm10_avg        REAL,
        pm25_nowcast    REAL,
        pm10_nowcast    REAL,
        aqi_pm25        INTEGER,
        aqi_pm10        INTEGER,
        aqi             INTEGER,
        category        TEXT,
        n_minutes_valid INTEGER NOT NULL,
        is_complete     BOOLEAN NOT NULL,
        PRIMARY KEY (device_id, ts_hour)
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS aqi_daily (
        device_id     TEXT NOT NULL,
        date_local    DATE NOT NULL,
        pm25_avg24    REAL,
        pm10_avg24    REAL,
        aqi_pm25      INTEGER,
        aqi_pm10      INTEGER,
        aqi           INTEGER,
        category      TEXT,
        n_hours_valid INTEGER NOT NULL,
        PRIMARY KEY (device_id, date_local)
    );
    """,
)

UPSERT_AGG_1MIN_SQL = """
INSERT INTO agg_1min (device_id, ts_minute, pm25, pm10, temp, hum, n_samples, flags)
VALUES %s
ON CONFLICT (device_id, ts_minute) DO UPDATE SET
    pm25      = EXCLUDED.pm25,
    pm10      = EXCLUDED.pm10,
    temp      = EXCLUDED.temp,
    hum       = EXCLUDED.hum,
    n_samples = EXCLUDED.n_samples,
    flags     = EXCLUDED.flags;
"""

UPSERT_AQI_HOURLY_SQL = """
INSERT INTO aqi_hourly (
    device_id, ts_hour, pm25_avg, pm10_avg, pm25_nowcast, pm10_nowcast,
    aqi_pm25, aqi_pm10, aqi, category, n_minutes_valid, is_complete
)
VALUES %s
ON CONFLICT (device_id, ts_hour) DO UPDATE SET
    pm25_avg        = EXCLUDED.pm25_avg,
    pm10_avg        = EXCLUDED.pm10_avg,
    pm25_nowcast    = EXCLUDED.pm25_nowcast,
    pm10_nowcast    = EXCLUDED.pm10_nowcast,
    aqi_pm25        = EXCLUDED.aqi_pm25,
    aqi_pm10        = EXCLUDED.aqi_pm10,
    aqi             = EXCLUDED.aqi,
    category        = EXCLUDED.category,
    n_minutes_valid = EXCLUDED.n_minutes_valid,
    is_complete     = EXCLUDED.is_complete;
"""

UPSERT_AQI_DAILY_SQL = """
INSERT INTO aqi_daily (
    device_id, date_local, pm25_avg24, pm10_avg24,
    aqi_pm25, aqi_pm10, aqi, category, n_hours_valid
)
VALUES %s
ON CONFLICT (device_id, date_local) DO UPDATE SET
    pm25_avg24    = EXCLUDED.pm25_avg24,
    pm10_avg24    = EXCLUDED.pm10_avg24,
    aqi_pm25      = EXCLUDED.aqi_pm25,
    aqi_pm10      = EXCLUDED.aqi_pm10,
    aqi           = EXCLUDED.aqi,
    category      = EXCLUDED.category,
    n_hours_valid = EXCLUDED.n_hours_valid;
"""


def _load_db_config(env_path: Path = ENV_PATH) -> dict[str, Any]:
    load_dotenv(dotenv_path=env_path)
    required = ("DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME")
    missing = [name for name in required if not os.getenv(name, "").strip()]
    if missing:
        raise ValueError(
            f"Missing required DB variables in {env_path.name}: {', '.join(missing)}"
        )
    return {
        "host": os.getenv("DB_HOST", "").strip(),
        "port": int(os.getenv("DB_PORT", "").strip()),
        "user": os.getenv("DB_USER", "").strip(),
        "password": os.getenv("DB_PASSWORD", ""),
        "dbname": os.getenv("DB_NAME", "").strip(),
    }


def _to_py_float(val: Any) -> Optional[float]:
    if val is None or pd.isna(val):
        return None
    return float(val)


def _to_py_int(val: Any) -> Optional[int]:
    if val is None or pd.isna(val):
        return None
    return int(val)


def _detect_stuck_minutes(
    ts_minutes: pd.Series,
    values: pd.Series,
    min_run_minutes: int,
    round_decimals: int,
) -> np.ndarray:
    """Flag minutes belonging to contiguous 1-min constant runs >= min_run_minutes."""
    n = len(values)
    stuck = np.zeros(n, dtype=bool)
    if n < min_run_minutes:
        return stuck

    rounded = values.round(round_decimals).to_numpy(dtype=float)
    is_contiguous = (ts_minutes.diff() == pd.Timedelta(minutes=1)).fillna(False).to_numpy(dtype=bool)

    run_start = 0
    while run_start < n:
        if np.isnan(rounded[run_start]):
            run_start += 1
            continue
        run_end = run_start + 1
        while (
            run_end < n
            and is_contiguous[run_end]
            and not np.isnan(rounded[run_end])
            and rounded[run_end] == rounded[run_start]
        ):
            run_end += 1
        if (run_end - run_start) >= min_run_minutes:
            stuck[run_start:run_end] = True
        run_start = run_end

    return stuck


def _detect_pm25_spikes(ts_minutes: pd.Series, pm25: pd.Series) -> np.ndarray:
    """Flag pm25 spikes exceeding 5*MAD and 15 ug/m3 from 15-minute rolling median."""
    n = len(pm25)
    if n < SPIKE_MIN_PERIODS:
        return np.zeros(n, dtype=bool)

    s = pd.Series(pm25.to_numpy(dtype=float), index=ts_minutes)
    window_str = f"{SPIKE_WINDOW_MINUTES}min"
    roll_med = s.rolling(window_str, min_periods=SPIKE_MIN_PERIODS).median()

    def _window_mad(arr: np.ndarray) -> float:
        valid = arr[~np.isnan(arr)]
        if len(valid) < SPIKE_MIN_PERIODS:
            return np.nan
        med = float(np.median(valid))
        return float(np.median(np.abs(valid - med)))

    roll_mad = s.rolling(window_str, min_periods=SPIKE_MIN_PERIODS).apply(
        _window_mad, raw=True
    )

    diff = (s - roll_med).abs()
    is_spike = (
        s.notna()
        & roll_med.notna()
        & roll_mad.notna()
        & (diff > SPIKE_MAD_MULTIPLIER * roll_mad)
        & (diff > SPIKE_ABS_THRESHOLD)
    )
    return is_spike.to_numpy(dtype=bool)


def aggregate_and_flag_device(raw_device_df: pd.DataFrame) -> pd.DataFrame:
    """Aggregate raw 2s rows of a single device to 1-minute UTC records with QC flags.

    Returns a DataFrame containing agg_1min columns plus internal boolean columns
    (`pm25_valid_for_aqi`, `pm10_valid_for_aqi`, `pm_valid_for_aqi`) so DHT11
    anomalies never discard valid PM readings from AQI calculation.
    """
    df = raw_device_df.copy()
    df["ts"] = pd.to_datetime(df["ts"], utc=True)
    for col in ("pm25", "pm10", "temp", "hum"):
        df[col] = pd.to_numeric(df[col], errors="coerce")

    df["ts_minute"] = df["ts"].dt.floor("min")

    # Detect per-sample physical out-of-range separately for PM vs DHT11
    df["_raw_pm_oor"] = (
        (df["pm25"].notna() & ((df["pm25"] < PM_MIN) | (df["pm25"] > PM_MAX)))
        | (df["pm10"].notna() & ((df["pm10"] < PM_MIN) | (df["pm10"] > PM_MAX)))
    )
    df["_raw_dht_oor"] = (
        (df["temp"].notna() & ((df["temp"] < TEMP_MIN) | (df["temp"] > TEMP_MAX)))
        | (df["hum"].notna() & ((df["hum"] < HUM_MIN) | (df["hum"] > HUM_MAX)))
    )

    agg = (
        df.groupby(["device_id", "ts_minute"], as_index=False)
        .agg(
            pm25=("pm25", "mean"),
            pm10=("pm10", "mean"),
            temp=("temp", "mean"),
            hum=("hum", "mean"),
            n_samples=("ts", "size"),
            _pm_oor=("_raw_pm_oor", "any"),
            _dht_oor=("_raw_dht_oor", "any"),
        )
        .sort_values("ts_minute")
        .reset_index(drop=True)
    )

    # Also check minute-mean bounds in case of numeric edge cases
    agg["_pm_oor"] = (
        agg["_pm_oor"]
        | (agg["pm25"].notna() & ((agg["pm25"] < PM_MIN) | (agg["pm25"] > PM_MAX)))
        | (agg["pm10"].notna() & ((agg["pm10"] < PM_MIN) | (agg["pm10"] > PM_MAX)))
    )
    agg["_dht_oor"] = (
        agg["_dht_oor"]
        | (agg["temp"].notna() & ((agg["temp"] < TEMP_MIN) | (agg["temp"] > TEMP_MAX)))
        | (agg["hum"].notna() & ((agg["hum"] < HUM_MIN) | (agg["hum"] > HUM_MAX)))
    )

    flag_out_of_range = (agg["_pm_oor"] | agg["_dht_oor"]).to_numpy(dtype=bool)
    flag_hum_above_range = (
        agg["hum"].notna()
        & (agg["hum"] > HUM_ABOVE_RANGE_THRESHOLD)
        & (agg["hum"] <= HUM_MAX)
    ).to_numpy(dtype=bool)
    flag_pm_high_humidity = (
        agg["hum"].notna()
        & (agg["hum"] > PM_HIGH_HUMIDITY_THRESHOLD)
        & (agg["hum"] <= HUM_MAX)
    ).to_numpy(dtype=bool)
    flag_pm25_gt_pm10 = (
        agg["pm25"].notna()
        & agg["pm10"].notna()
        & (agg["pm25"] > agg["pm10"] + PM25_GT_PM10_TOLERANCE)
    ).to_numpy(dtype=bool)

    pm25_stuck = _detect_stuck_minutes(
        agg["ts_minute"], agg["pm25"], min_run_minutes=STUCK_PM_MINUTES, round_decimals=1
    )
    temp_stuck = _detect_stuck_minutes(
        agg["ts_minute"], agg["temp"], min_run_minutes=STUCK_DHT_MINUTES, round_decimals=1
    )
    hum_stuck = _detect_stuck_minutes(
        agg["ts_minute"], agg["hum"], min_run_minutes=STUCK_DHT_MINUTES, round_decimals=0
    )
    flag_stuck = pm25_stuck | temp_stuck | hum_stuck

    flag_spike = _detect_pm25_spikes(agg["ts_minute"], agg["pm25"])
    flag_gap_before = (
        agg["ts_minute"].diff() > pd.Timedelta(minutes=GAP_THRESHOLD_MINUTES)
    ).fillna(False).to_numpy(dtype=bool)

    pm_null = (agg["pm25"].isna() & agg["pm10"].isna()).to_numpy(dtype=bool)
    dht_null = (agg["temp"].isna() & agg["hum"].isna()).to_numpy(dtype=bool)
    flag_null_sensor = (
        agg["pm25"].isna() | agg["pm10"].isna() | agg["temp"].isna() | agg["hum"].isna()
    ).to_numpy(dtype=bool)

    # Combine comma-separated flag strings per minute (never delete rows)
    flag_arrays = [
        ("out_of_range", flag_out_of_range),
        ("hum_above_range", flag_hum_above_range),
        ("pm_high_humidity", flag_pm_high_humidity),
        ("pm25_gt_pm10", flag_pm25_gt_pm10),
        ("stuck", flag_stuck),
        ("spike", flag_spike),
        ("gap_before", flag_gap_before),
        ("null_sensor", flag_null_sensor),
    ]
    flags_list: list[Optional[str]] = []
    for i in range(len(agg)):
        row_flags = [name for name, arr in flag_arrays if arr[i]]
        flags_list.append(",".join(row_flags) if row_flags else None)
    agg["flags"] = flags_list

    # Serious PM flags ONLY exclude PM readings from AQI (DHT11 issues do NOT drop PM AQI)
    serious_pm_bad = (
        agg["_pm_oor"].to_numpy(dtype=bool)
        | flag_pm25_gt_pm10
        | pm25_stuck
        | pm_null
    )
    agg["pm_valid_for_aqi"] = (~serious_pm_bad) & (
        agg["pm25"].notna().to_numpy() | agg["pm10"].notna().to_numpy()
    )
    agg["pm25_valid_for_aqi"] = (~serious_pm_bad) & agg["pm25"].notna().to_numpy()
    agg["pm10_valid_for_aqi"] = (~serious_pm_bad) & agg["pm10"].notna().to_numpy()

    return agg.drop(columns=["_pm_oor", "_dht_oor"])


def compute_hourly_aqi(agg_1min_df: pd.DataFrame) -> pd.DataFrame:
    """Compute hourly averages, is_complete (>= 45 valid mins), and NowCast AQI.

    Rules:
    - pm25_avg and pm10_avg store raw averages over PM-valid minutes whenever
      at least 1 valid minute exists.
    - is_complete = (n_minutes_valid >= 45).
    - pm25_nowcast, pm10_nowcast, aqi_pm25, aqi_pm10, aqi, category are computed
      ONLY using is_complete=True hours in the 12-hour lookback window, and are
      NULL on hours with is_complete=False.
    """
    if agg_1min_df.empty:
        return pd.DataFrame(
            columns=[
                "device_id",
                "ts_hour",
                "pm25_avg",
                "pm10_avg",
                "pm25_nowcast",
                "pm10_nowcast",
                "aqi_pm25",
                "aqi_pm10",
                "aqi",
                "category",
                "n_minutes_valid",
                "is_complete",
            ]
        )

    device_id = str(agg_1min_df["device_id"].iloc[0])
    df = agg_1min_df.copy()
    df["ts_hour"] = df["ts_minute"].dt.floor("h")
    df["_pm25_clean"] = df["pm25"].where(df["pm25_valid_for_aqi"])
    df["_pm10_clean"] = df["pm10"].where(df["pm10_valid_for_aqi"])

    hourly = (
        df.groupby("ts_hour", as_index=False)
        .agg(
            pm25_avg=("_pm25_clean", "mean"),
            pm10_avg=("_pm10_clean", "mean"),
            n_minutes_valid=("pm_valid_for_aqi", "sum"),
        )
        .sort_values("ts_hour")
        .reset_index(drop=True)
    )
    hourly["device_id"] = device_id
    hourly["n_minutes_valid"] = hourly["n_minutes_valid"].astype(int)
    hourly["is_complete"] = hourly["n_minutes_valid"] >= MIN_VALID_MINUTES_PER_HOUR

    # Map complete hours ONLY for NowCast 12-hour lookback
    complete_pm25: dict[pd.Timestamp, Optional[float]] = {}
    complete_pm10: dict[pd.Timestamp, Optional[float]] = {}
    for row in hourly.itertuples(index=False):
        if row.is_complete:
            complete_pm25[row.ts_hour] = _to_py_float(row.pm25_avg)
            complete_pm10[row.ts_hour] = _to_py_float(row.pm10_avg)

    pm25_nc_list: list[Optional[float]] = []
    pm10_nc_list: list[Optional[float]] = []
    aqi_pm25_list: list[Optional[int]] = []
    aqi_pm10_list: list[Optional[int]] = []
    aqi_list: list[Optional[int]] = []
    cat_list: list[Optional[str]] = []

    for row in hourly.itertuples(index=False):
        if not row.is_complete:
            pm25_nc_list.append(None)
            pm10_nc_list.append(None)
            aqi_pm25_list.append(None)
            aqi_pm10_list.append(None)
            aqi_list.append(None)
            cat_list.append(None)
            continue

        window_hours = [
            row.ts_hour - pd.Timedelta(hours=i) for i in range(NOWCAST_WINDOW_HOURS)
        ]
        pm25_window = [complete_pm25.get(ts_h) for ts_h in window_hours]
        pm10_window = [complete_pm10.get(ts_h) for ts_h in window_hours]

        nc_pm25 = calc_nowcast(pm25_window)
        nc_pm10 = calc_nowcast(pm10_window)
        sub_pm25 = calc_pm25_aqi(nc_pm25)
        sub_pm10 = calc_pm10_aqi(nc_pm10)
        overall_aqi, category = calc_overall_aqi(sub_pm25, sub_pm10)

        pm25_nc_list.append(nc_pm25)
        pm10_nc_list.append(nc_pm10)
        aqi_pm25_list.append(sub_pm25)
        aqi_pm10_list.append(sub_pm10)
        aqi_list.append(overall_aqi)
        cat_list.append(category)

    hourly["pm25_nowcast"] = pm25_nc_list
    hourly["pm10_nowcast"] = pm10_nc_list
    hourly["aqi_pm25"] = aqi_pm25_list
    hourly["aqi_pm10"] = aqi_pm10_list
    hourly["aqi"] = aqi_list
    hourly["category"] = cat_list

    return hourly[
        [
            "device_id",
            "ts_hour",
            "pm25_avg",
            "pm10_avg",
            "pm25_nowcast",
            "pm10_nowcast",
            "aqi_pm25",
            "aqi_pm10",
            "aqi",
            "category",
            "n_minutes_valid",
            "is_complete",
        ]
    ]


def compute_daily_aqi(hourly_df: pd.DataFrame) -> pd.DataFrame:
    """Compute daily AQI grouped by Vietnam local date (Asia/Ho_Chi_Minh, UTC+7).

    Only hours with `is_complete = True` contribute; daily 24h averages and AQI
    are calculated only when `n_hours_valid >= 18` (otherwise NULL).
    """
    if hourly_df.empty:
        return pd.DataFrame(
            columns=[
                "device_id",
                "date_local",
                "pm25_avg24",
                "pm10_avg24",
                "aqi_pm25",
                "aqi_pm10",
                "aqi",
                "category",
                "n_hours_valid",
            ]
        )

    device_id = str(hourly_df["device_id"].iloc[0])
    df = hourly_df.copy()
    df["date_local"] = df["ts_hour"].dt.tz_convert(LOCAL_TIMEZONE).dt.date

    rows: list[dict[str, Any]] = []
    for local_day, grp in df.groupby("date_local", sort=True):
        complete_grp = grp[grp["is_complete"]]
        n_hours_valid = int(len(complete_grp))

        if n_hours_valid >= MIN_VALID_HOURS_PER_DAY:
            pm25_avg24 = _to_py_float(complete_grp["pm25_avg"].mean())
            pm10_avg24 = _to_py_float(complete_grp["pm10_avg"].mean())
            sub_pm25 = calc_pm25_aqi(pm25_avg24)
            sub_pm10 = calc_pm10_aqi(pm10_avg24)
            overall_aqi, category = calc_overall_aqi(sub_pm25, sub_pm10)
        else:
            pm25_avg24 = None
            pm10_avg24 = None
            sub_pm25 = None
            sub_pm10 = None
            overall_aqi = None
            category = None

        rows.append(
            {
                "device_id": device_id,
                "date_local": local_day,
                "pm25_avg24": pm25_avg24,
                "pm10_avg24": pm10_avg24,
                "aqi_pm25": sub_pm25,
                "aqi_pm10": sub_pm10,
                "aqi": overall_aqi,
                "category": category,
                "n_hours_valid": n_hours_valid,
            }
        )

    return pd.DataFrame(rows)


def read_measurements(
    conn: Any,
    query_start_utc: datetime,
    device_id: Optional[str] = None,
) -> pd.DataFrame:
    """Strictly SELECT-only query on `measurements`."""
    sql = """
        SELECT ts, device_id, pm25, pm10, temp, hum
        FROM measurements
        WHERE ts >= %s
    """
    params: list[Any] = [query_start_utc]
    if device_id:
        sql += " AND device_id = %s"
        params.append(device_id)
    sql += " ORDER BY device_id, ts;"

    with conn.cursor() as cur:
        cur.execute(sql, params)
        rows = cur.fetchall()
        cols = [desc[0] for desc in cur.description]

    if not rows:
        return pd.DataFrame(columns=["ts", "device_id", "pm25", "pm10", "temp", "hum"])
    return pd.DataFrame(rows, columns=cols)


def ensure_tables(conn: Any) -> None:
    with conn.cursor() as cur:
        for ddl in DDL_STATEMENTS:
            cur.execute(ddl)
    conn.commit()


def upsert_results(
    conn: Any,
    agg_df: pd.DataFrame,
    hourly_df: pd.DataFrame,
    daily_df: pd.DataFrame,
) -> None:
    with conn.cursor() as cur:
        if not agg_df.empty:
            agg_rows = [
                (
                    str(r.device_id),
                    r.ts_minute.to_pydatetime(),
                    _to_py_float(r.pm25),
                    _to_py_float(r.pm10),
                    _to_py_float(r.temp),
                    _to_py_float(r.hum),
                    int(r.n_samples),
                    None if pd.isna(r.flags) else str(r.flags),
                )
                for r in agg_df.itertuples(index=False)
            ]
            execute_values(cur, UPSERT_AGG_1MIN_SQL, agg_rows, page_size=1000)

        if not hourly_df.empty:
            hourly_rows = [
                (
                    str(r.device_id),
                    r.ts_hour.to_pydatetime(),
                    _to_py_float(r.pm25_avg),
                    _to_py_float(r.pm10_avg),
                    _to_py_float(r.pm25_nowcast),
                    _to_py_float(r.pm10_nowcast),
                    _to_py_int(r.aqi_pm25),
                    _to_py_int(r.aqi_pm10),
                    _to_py_int(r.aqi),
                    None if pd.isna(r.category) else str(r.category),
                    int(r.n_minutes_valid),
                    bool(r.is_complete),
                )
                for r in hourly_df.itertuples(index=False)
            ]
            execute_values(cur, UPSERT_AQI_HOURLY_SQL, hourly_rows, page_size=500)

        if not daily_df.empty:
            daily_rows = [
                (
                    str(r.device_id),
                    r.date_local,
                    _to_py_float(r.pm25_avg24),
                    _to_py_float(r.pm10_avg24),
                    _to_py_int(r.aqi_pm25),
                    _to_py_int(r.aqi_pm10),
                    _to_py_int(r.aqi),
                    None if pd.isna(r.category) else str(r.category),
                    int(r.n_hours_valid),
                )
                for r in daily_df.itertuples(index=False)
            ]
            execute_values(cur, UPSERT_AQI_DAILY_SQL, daily_rows, page_size=200)

    conn.commit()


def print_summary(
    since_utc: datetime,
    now_utc: datetime,
    raw_count: int,
    agg_df: pd.DataFrame,
    hourly_df: pd.DataFrame,
    daily_df: pd.DataFrame,
    dry_run: bool,
) -> None:
    mode = "DRY-RUN (không ghi DB)" if dry_run else "UPSERT DB"
    print("\n" + "=" * 76)
    print(f"TÓM TẮT QC & AQI ({mode})")
    print("=" * 76)
    print(
        f"Khoảng thời gian xử lý (UTC): "
        f"{since_utc.strftime('%Y-%m-%dT%H:%M:%S+00:00')} -> "
        f"{now_utc.strftime('%Y-%m-%dT%H:%M:%S+00:00')}"
    )
    print(f"Số dòng đọc từ measurements : {raw_count:,} (gồm đệm {CONTEXT_PADDING_HOURS}h)")
    print(f"Số phút (agg_1min)          : {len(agg_df):,}")

    if not agg_df.empty:
        devices = sorted(agg_df["device_id"].unique().tolist())
        t0 = agg_df["ts_minute"].min().strftime("%Y-%m-%dT%H:%M:%S+00:00")
        t1 = agg_df["ts_minute"].max().strftime("%Y-%m-%dT%H:%M:%S+00:00")
        print(f"Thiết bị                    : {', '.join(devices)}")
        print(f"Khoảng dữ liệu thực (UTC)   : {t0} -> {t1}")

    flag_counter: Counter[str] = Counter()
    if not agg_df.empty:
        for flag_str in agg_df["flags"].dropna():
            for token in str(flag_str).split(","):
                if token:
                    flag_counter[token] += 1

    print("\nSố cờ bất thường theo từng loại (trên agg_1min):")
    for fname in ALL_FLAG_NAMES:
        cnt = flag_counter.get(fname, 0)
        pct = (cnt / len(agg_df) * 100.0) if len(agg_df) > 0 else 0.0
        print(f"  - {fname:<18}: {cnt:6,} ({pct:5.2f}%)")

    n_hr = len(hourly_df)
    n_hr_complete = int(hourly_df["is_complete"].sum()) if n_hr > 0 else 0
    hr_aqi = hourly_df["aqi"].dropna() if n_hr > 0 else pd.Series(dtype=float)

    print(f"\nAQI theo giờ (aqi_hourly): {n_hr:,} giờ ({n_hr_complete:,} giờ is_complete=True)")
    if len(hr_aqi) > 0:
        print(f"  - AQI giờ trung bình : {hr_aqi.mean():.1f} (min={int(hr_aqi.min())}, max={int(hr_aqi.max())})")
        print("  - Phân bố category (giờ):")
        for cat, cnt in hourly_df["category"].dropna().value_counts().items():
            print(f"      * {cat:<30}: {int(cnt):,} ({cnt / len(hr_aqi) * 100:.1f}%)")
    else:
        print("  - Chưa có giờ nào đủ điều kiện tính NowCast AQI.")

    n_day = len(daily_df)
    day_aqi = daily_df["aqi"].dropna() if n_day > 0 else pd.Series(dtype=float)
    print(f"\nAQI theo ngày UTC+7 (aqi_daily): {n_day:,} ngày ({len(day_aqi):,} ngày đủ >= {MIN_VALID_HOURS_PER_DAY}h hợp lệ)")
    if len(day_aqi) > 0:
        print(f"  - AQI ngày trung bình: {day_aqi.mean():.1f} (min={int(day_aqi.min())}, max={int(day_aqi.max())})")
        print("  - Phân bố category (ngày):")
        for cat, cnt in daily_df["category"].dropna().value_counts().items():
            print(f"      * {cat:<30}: {int(cnt):,} ({cnt / len(day_aqi) * 100:.1f}%)")
    else:
        print("  - Chưa có ngày nào đủ điều kiện tính AQI 24 giờ.")

    print("\nLưu ý: AQI từ cảm biến giá rẻ chỉ mang tính tham khảo (US EPA May 2024).")
    print("=" * 76)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Aggregate node measurements (1-min QC, hourly NowCast AQI, daily AQI)."
    )
    parser.add_argument(
        "--since",
        type=str,
        default=None,
        help=f"Start date in UTC (YYYY-MM-DD). Default: {DEFAULT_LOOKBACK_DAYS} days ago.",
    )
    parser.add_argument(
        "--device",
        type=str,
        default=None,
        help="Optional device_id filter (e.g. node01). Default: all devices.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Compute QC/AQI and print summary without creating tables or writing to DB.",
    )
    parser.add_argument(
        "--watch",
        nargs="?",
        const=60,
        default=None,
        type=int,
        metavar="SECONDS",
        help="Run repeatedly every SECONDS (default 60s when flag is given). Stop cleanly with Ctrl+C.",
    )
    return parser.parse_args()


def _run_once(
    db_cfg: dict[str, Any],
    since_arg: Optional[str],
    device: Optional[str],
    dry_run: bool,
    verbose_summary: bool = True,
) -> int:
    now_utc = datetime.now(timezone.utc).replace(microsecond=0)

    if since_arg:
        since_date = date.fromisoformat(since_arg)
    else:
        since_date = (now_utc - timedelta(days=DEFAULT_LOOKBACK_DAYS)).date()
    since_utc = datetime(
        since_date.year, since_date.month, since_date.day, tzinfo=timezone.utc
    )
    query_start_utc = since_utc - timedelta(hours=CONTEXT_PADDING_HOURS)

    secret_pw = db_cfg["password"]
    try:
        conn = psycopg2.connect(
            host=db_cfg["host"],
            port=db_cfg["port"],
            dbname=db_cfg["dbname"],
            user=db_cfg["user"],
            password=secret_pw,
            connect_timeout=5,
        )
    except Exception as exc:
        safe_err = str(exc).replace(secret_pw, "***") if secret_pw else str(exc)
        print(f"[ERROR] Could not connect to PostgreSQL: {safe_err}", file=sys.stderr, flush=True)
        return 1

    try:
        raw_df = read_measurements(conn, query_start_utc=query_start_utc, device_id=device)
        if raw_df.empty:
            empty_agg = pd.DataFrame(
                columns=["device_id", "ts_minute", "pm25", "pm10", "temp", "hum", "n_samples", "flags"]
            )
            empty_hr = compute_hourly_aqi(pd.DataFrame())
            empty_day = compute_daily_aqi(empty_hr)
            if not dry_run:
                ensure_tables(conn)
            if verbose_summary:
                print_summary(since_utc, now_utc, 0, empty_agg, empty_hr, empty_day, dry_run)
            else:
                print(f"[{now_utc.isoformat()}] [QC] 0 rows in measurements.", flush=True)
            return 0

        agg_parts: list[pd.DataFrame] = []
        hourly_parts: list[pd.DataFrame] = []
        daily_parts: list[pd.DataFrame] = []

        for _dev_id, dev_raw in raw_df.groupby("device_id", sort=True):
            dev_agg = aggregate_and_flag_device(dev_raw)
            dev_hourly = compute_hourly_aqi(dev_agg)
            dev_daily = compute_daily_aqi(dev_hourly)

            # Filter padded context down to requested [since, now] window
            agg_parts.append(dev_agg[dev_agg["ts_minute"] >= since_utc])
            hourly_parts.append(dev_hourly[dev_hourly["ts_hour"] >= since_utc])
            daily_parts.append(dev_daily[dev_daily["date_local"] >= since_date])

        agg_out = pd.concat(agg_parts, ignore_index=True) if agg_parts else pd.DataFrame()
        hourly_out = pd.concat(hourly_parts, ignore_index=True) if hourly_parts else pd.DataFrame()
        daily_out = pd.concat(daily_parts, ignore_index=True) if daily_parts else pd.DataFrame()

        if not dry_run:
            ensure_tables(conn)
            upsert_results(conn, agg_out, hourly_out, daily_out)

        if verbose_summary:
            print_summary(since_utc, now_utc, len(raw_df), agg_out, hourly_out, daily_out, dry_run)
        else:
            latest_min = (
                agg_out["ts_minute"].max().tz_convert(LOCAL_TIMEZONE).strftime("%d/%m/%Y %H:%M:%S")
                if not agg_out.empty
                else "—"
            )
            hr_ok = int(hourly_out["is_complete"].sum()) if not hourly_out.empty else 0
            mode = "DRY-RUN" if dry_run else "UPSERT"
            print(
                f"[{now_utc.isoformat()}] [QC {mode}] agg_1min={len(agg_out):,} "
                f"(latest={latest_min} UTC+7), aqi_hourly_complete={hr_ok}, aqi_daily={len(daily_out)}",
                flush=True,
            )
        return 0
    except Exception as exc:
        safe_err = str(exc).replace(secret_pw, "***") if secret_pw else str(exc)
        print(f"[ERROR] QC processing failed: {safe_err}", file=sys.stderr, flush=True)
        return 1
    finally:
        conn.close()


def main() -> int:
    args = parse_args()

    if args.since:
        try:
            date.fromisoformat(args.since)
        except ValueError:
            print(
                f"[ERROR] Invalid --since format: {args.since!r}. Expected YYYY-MM-DD.",
                file=sys.stderr,
            )
            return 1

    if args.watch is not None and args.watch <= 0:
        print(f"[ERROR] --watch interval must be > 0, got {args.watch}.", file=sys.stderr)
        return 1

    try:
        db_cfg = _load_db_config()
    except Exception as exc:
        print(f"[ERROR] Configuration error: {exc}", file=sys.stderr)
        return 1

    if args.watch is None:
        return _run_once(db_cfg, args.since, args.device, args.dry_run, verbose_summary=True)

    stop_event = threading.Event()

    def _handle_stop(_signum: int, _frame: Any) -> None:
        stop_event.set()

    signal.signal(signal.SIGINT, _handle_stop)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_stop)

    print(
        f"[INFO] Starting QC watch mode every {args.watch}s "
        f"(dry_run={args.dry_run}, device={args.device or 'ALL'}). Press Ctrl+C to stop.",
        flush=True,
    )
    first_cycle = True
    try:
        while not stop_event.is_set():
            _run_once(
                db_cfg,
                args.since,
                args.device,
                args.dry_run,
                verbose_summary=first_cycle,
            )
            first_cycle = False
            stop_event.wait(args.watch)
    except KeyboardInterrupt:
        pass
    print("[INFO] QC watch mode stopped cleanly.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
