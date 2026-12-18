"""Inference helper for multi-horizon (+3h, +6h, +24h) PM2.5 forecasting.

Loads the trained XGBoost bundles (`models/xgb_h{3,6,24}h.joblib`), constructs
the 32 leakage-free features expected by the models from recent node 1-minute
data (plus optional recent Da Nang weather context from Open-Meteo Forecast API
with graceful offline fallback), and supports What-If scenario simulation.

Does NOT write to PostgreSQL.
"""

from __future__ import annotations

import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import joblib
import numpy as np
import pandas as pd
import requests

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from aqi import calc_pm25_aqi, get_aqi_category  # noqa: E402

PROJECT_ROOT = SRC_DIR.parent
MODELS_DIR = PROJECT_ROOT / "models"
LOCAL_TZ_NAME = "Asia/Ho_Chi_Minh"

HORIZONS_HOURS = (3, 6, 24)
PM25_ALERT_THRESHOLD = 35.0

DANANG_LAT = 16.0564
DANANG_LON = 108.1892
OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

# Default Da Nang meteorological fallbacks when Open-Meteo is unreachable
DEFAULT_WEATHER = {
    "temperature_2m": 27.0,
    "relative_humidity_2m": 80.0,
    "wind_speed_10m": 10.0,
    "wind_direction_10m": 120.0,
    "precipitation": 0.0,
    "surface_pressure": 1012.0,
    "precip_sum_24h": 0.0,
    "pressure_change_6h": 0.0,
    "temp_mean_6h": 27.0,
    "rh_mean_6h": 80.0,
    "wind_speed_mean_6h": 10.0,
}


def load_xgb_bundles(models_dir: Path = MODELS_DIR) -> dict[int, dict[str, Any]]:
    """Load saved XGBoost model bundles for +3h, +6h, +24h horizons."""
    bundles: dict[int, dict[str, Any]] = {}
    for h in HORIZONS_HOURS:
        path = models_dir / f"xgb_h{h}h.joblib"
        if path.exists():
            bundles[h] = joblib.load(path)
    return bundles


def fetch_recent_openmeteo_weather(
    lat: float = DANANG_LAT,
    lon: float = DANANG_LON,
    timeout_sec: float = 4.0,
) -> tuple[pd.DataFrame, Optional[str]]:
    """Fetch past 48h hourly weather from Open-Meteo Forecast API (no API key)."""
    params = {
        "latitude": lat,
        "longitude": lon,
        "hourly": (
            "temperature_2m,relative_humidity_2m,wind_speed_10m,"
            "wind_direction_10m,precipitation,surface_pressure"
        ),
        "past_days": 2,
        "forecast_days": 1,
        "timezone": "UTC",
    }
    try:
        resp = requests.get(OPEN_METEO_FORECAST_URL, params=params, timeout=timeout_sec)
        resp.raise_for_status()
        payload = resp.json()
        hourly = payload.get("hourly", {})
        if "time" not in hourly:
            return pd.DataFrame(), "Open-Meteo thiếu dữ liệu giờ."
        df = pd.DataFrame({"ts_utc": pd.to_datetime(hourly["time"], utc=True)})
        for col in (
            "temperature_2m",
            "relative_humidity_2m",
            "wind_speed_10m",
            "wind_direction_10m",
            "precipitation",
            "surface_pressure",
        ):
            df[col] = pd.to_numeric(hourly.get(col), errors="coerce")
        df = df.sort_values("ts_utc").set_index("ts_utc").asfreq("1h")
        df["precip_sum_24h"] = df["precipitation"].rolling(24, min_periods=1).sum()
        df["pressure_change_6h"] = df["surface_pressure"] - df["surface_pressure"].shift(6)
        df["temp_mean_6h"] = df["temperature_2m"].rolling(6, min_periods=1).mean()
        df["rh_mean_6h"] = df["relative_humidity_2m"].rolling(6, min_periods=1).mean()
        df["wind_speed_mean_6h"] = df["wind_speed_10m"].rolling(6, min_periods=1).mean()
        return df.reset_index(), None
    except Exception as exc:
        return pd.DataFrame(), f"Dùng giá trị thời tiết dự phòng (không gọi được Open-Meteo: {exc})"


def _build_weather_snapshot(
    origin_utc: pd.Timestamp,
    node_agg_df: pd.DataFrame,
    ext_wx_df: pd.DataFrame,
) -> tuple[dict[str, float], str]:
    """Combine node temperature/humidity with Open-Meteo wind/rain/pressure."""
    wx = dict(DEFAULT_WEATHER)
    wx_source = "Cảm biến node + mặc định thời tiết"

    if not ext_wx_df.empty:
        past_wx = ext_wx_df[ext_wx_df["ts_utc"] <= origin_utc].dropna(
            subset=["wind_speed_10m", "surface_pressure"], how="all"
        )
        if not past_wx.empty:
            row = past_wx.iloc[-1]
            for k in DEFAULT_WEATHER:
                if k in row and pd.notna(row[k]):
                    wx[k] = float(row[k])
            wx_source = "Cảm biến node + Open-Meteo (gió/mưa/áp suất)"

    # Override temperature and humidity with actual node DHT11 readings when available
    if not node_agg_df.empty:
        recent = node_agg_df[node_agg_df["ts_minute"] <= origin_utc].sort_values("ts_minute")
        if not recent.empty:
            last = recent.iloc[-1]
            if pd.notna(last["temp"]):
                wx["temperature_2m"] = float(last["temp"])
            if pd.notna(last["hum"]):
                wx["relative_humidity_2m"] = float(last["hum"])

            win6 = recent[recent["ts_minute"] > origin_utc - pd.Timedelta(hours=6)]
            if not win6.empty:
                if win6["temp"].notna().any():
                    wx["temp_mean_6h"] = float(win6["temp"].mean())
                if win6["hum"].notna().any():
                    wx["rh_mean_6h"] = float(win6["hum"].mean())

    return wx, wx_source


def _pm_series_3h_anchors(
    agg_df: pd.DataFrame,
    origin_utc: pd.Timestamp,
) -> tuple[list[float], list[float], int]:
    """Extract 9 backward 3-hour anchor points [t, t-3h, ..., t-24h] for PM2.5 & PM10.

    Returns (pm25_anchors_oldest_to_newest, pm10_anchors_oldest_to_newest, valid_anchor_count).
    Note: index 8 (last element) is origin t, index 7 is t-3h (lag1), ..., index 0 is t-24h (lag8).
    """
    df = agg_df[agg_df["ts_minute"] <= origin_utc].copy()
    df["ts_minute"] = pd.to_datetime(df["ts_minute"], utc=True)
    df = df.sort_values("ts_minute")

    # Compute hourly mean around each 3-hour anchor: (anchor - 60min, anchor]
    anchors_ts = [origin_utc - pd.Timedelta(hours=3 * k) for k in range(8, -1, -1)]
    pm25_vals: list[Optional[float]] = []
    pm10_vals: list[Optional[float]] = []
    valid_count = 0

    for a_ts in anchors_ts:
        win = df[(df["ts_minute"] > a_ts - pd.Timedelta(minutes=60)) & (df["ts_minute"] <= a_ts)]
        p25 = float(win["pm25"].mean()) if not win.empty and win["pm25"].notna().any() else None
        p10 = float(win["pm10"].mean()) if not win.empty and win["pm10"].notna().any() else None
        if p25 is not None or p10 is not None:
            valid_count += 1
        pm25_vals.append(p25)
        pm10_vals.append(p10)

    # Fill missing lag anchors gracefully (nearest neighbor / fallback to latest node mean)
    s25 = pd.Series(pm25_vals, dtype="float64")
    s10 = pd.Series(pm10_vals, dtype="float64")
    if s25.isna().all():
        fallback_25 = float(df["pm25"].dropna().iloc[-1]) if df["pm25"].notna().any() else 15.0
        s25 = s25.fillna(fallback_25)
    else:
        s25 = s25.ffill().bfill()

    if s10.isna().all():
        fallback_10 = float(df["pm10"].dropna().iloc[-1]) if df["pm10"].notna().any() else 25.0
        s10 = s10.fillna(fallback_10)
    else:
        s10 = s10.ffill().bfill()

    return s25.tolist(), s10.tolist(), valid_count


def _assemble_feature_row(
    origin_utc: pd.Timestamp,
    pm25_9: list[float],
    pm10_9: list[float],
    wx: dict[str, float],
) -> dict[str, float]:
    """Assemble the exact 32-feature dictionary expected by xgb_h{3,6,24}h.joblib.

    pm25_9 and pm10_9 must be ordered oldest-to-newest:
      index 8 -> t (current), index 7 -> lag1 (-3h), index 6 -> lag2 (-6h),
      index 4 -> lag4 (-12h), index 0 -> lag8 (-24h).
    """
    ts_vn = origin_utc.tz_convert(LOCAL_TZ_NAME)
    hour_vn = ts_vn.hour
    dow_vn = ts_vn.dayofweek

    wind_rad = math.radians(wx["wind_direction_10m"])

    return {
        "pm2_5": float(pm25_9[8]),
        "pm2_5_lag1": float(pm25_9[7]),
        "pm2_5_lag2": float(pm25_9[6]),
        "pm2_5_lag4": float(pm25_9[4]),
        "pm2_5_lag8": float(pm25_9[0]),
        "pm2_5_roll_mean_2": float(np.mean(pm25_9[7:9])),
        "pm2_5_roll_mean_4": float(np.mean(pm25_9[5:9])),
        "pm2_5_roll_mean_8": float(np.mean(pm25_9[1:9])),
        "pm10": float(pm10_9[8]),
        "pm10_lag1": float(pm10_9[7]),
        "pm10_lag2": float(pm10_9[6]),
        "pm10_lag4": float(pm10_9[4]),
        "pm10_lag8": float(pm10_9[0]),
        "pm10_roll_mean_2": float(np.mean(pm10_9[7:9])),
        "pm10_roll_mean_4": float(np.mean(pm10_9[5:9])),
        "pm10_roll_mean_8": float(np.mean(pm10_9[1:9])),
        "hour_sin": math.sin(2.0 * math.pi * hour_vn / 24.0),
        "hour_cos": math.cos(2.0 * math.pi * hour_vn / 24.0),
        "dow_sin": math.sin(2.0 * math.pi * dow_vn / 7.0),
        "dow_cos": math.cos(2.0 * math.pi * dow_vn / 7.0),
        "temperature_2m": float(wx["temperature_2m"]),
        "relative_humidity_2m": float(wx["relative_humidity_2m"]),
        "wind_speed_10m": float(wx["wind_speed_10m"]),
        "wind_dir_sin": math.sin(wind_rad),
        "wind_dir_cos": math.cos(wind_rad),
        "precipitation": float(wx["precipitation"]),
        "surface_pressure": float(wx["surface_pressure"]),
        "precip_sum_24h": float(wx["precip_sum_24h"]),
        "pressure_change_6h": float(wx["pressure_change_6h"]),
        "temp_mean_6h": float(wx["temp_mean_6h"]),
        "rh_mean_6h": float(wx["rh_mean_6h"]),
        "wind_speed_mean_6h": float(wx["wind_speed_mean_6h"]),
    }


def predict_from_node_history(
    agg_recent_df: pd.DataFrame,
    bundles: dict[int, dict[str, Any]],
    ext_wx_df: Optional[pd.DataFrame] = None,
) -> dict[str, Any]:
    """Run +3h, +6h, +24h PM2.5 forecasts from the latest 24h of agg_1min data."""
    if agg_recent_df.empty or not bundles:
        return {"ok": False, "reason": "Thiếu dữ liệu agg_1min hoặc chưa có file mô hình.", "forecasts": []}

    df = agg_recent_df.copy()
    df["ts_minute"] = pd.to_datetime(df["ts_minute"], utc=True)
    df = df.sort_values("ts_minute")
    valid_pm = df.dropna(subset=["pm25"])
    if valid_pm.empty:
        return {"ok": False, "reason": "Chưa có giá trị PM2.5 hợp lệ.", "forecasts": []}

    origin_utc = pd.Timestamp(valid_pm["ts_minute"].iloc[-1]).tz_convert("UTC")
    pm25_9, pm10_9, valid_anchors = _pm_series_3h_anchors(df, origin_utc)

    if ext_wx_df is None:
        ext_wx_df = pd.DataFrame()
    wx, wx_source = _build_weather_snapshot(origin_utc, df, ext_wx_df)
    feat_dict = _assemble_feature_row(origin_utc, pm25_9, pm10_9, wx)

    forecasts: list[dict[str, Any]] = []
    for h in HORIZONS_HOURS:
        bundle = bundles.get(h)
        if not bundle:
            continue
        feature_names: list[str] = list(bundle["feature_names"])
        X = pd.DataFrame([[feat_dict[col] for col in feature_names]], columns=feature_names)
        pred_pm25 = max(0.0, float(bundle["model"].predict(X)[0]))
        pred_aqi = calc_pm25_aqi(pred_pm25)
        pred_cat = get_aqi_category(pred_aqi)
        target_utc = origin_utc + pd.Timedelta(hours=h)
        forecasts.append(
            {
                "horizon_hours": h,
                "target_utc": target_utc,
                "pm25_pred": pred_pm25,
                "aqi_pred": pred_aqi,
                "category": pred_cat,
                "is_alert": pred_pm25 >= PM25_ALERT_THRESHOLD,
            }
        )

    return {
        "ok": True,
        "origin_utc": origin_utc,
        "current_pm25": pm25_9[8],
        "current_pm10": pm10_9[8],
        "valid_anchors": valid_anchors,
        "total_anchors": 9,
        "weather_source": wx_source,
        "weather_snapshot": wx,
        "feature_row": feat_dict,
        "forecasts": forecasts,
    }


def run_what_if_simulation(
    bundles: dict[int, dict[str, Any]],
    pm25_now: float,
    pm10_now: float,
    temp_now: float,
    hum_now: float,
    wind_speed_now: float,
    base_feature_row: Optional[dict[str, float]] = None,
    origin_utc: Optional[pd.Timestamp] = None,
) -> list[dict[str, Any]]:
    """Run What-If prediction by overriding PM2.5, PM10, temp, humidity, and wind speed."""
    if not bundles:
        return []

    if origin_utc is None:
        origin_utc = pd.Timestamp(datetime.now(timezone.utc).replace(microsecond=0))

    if base_feature_row is not None:
        feat = dict(base_feature_row)
        # Scale lag features proportionally if user shifted current PM significantly
        base_25 = max(0.5, float(feat.get("pm2_5", pm25_now)))
        ratio_25 = pm25_now / base_25
        base_10 = max(0.5, float(feat.get("pm10", pm10_now)))
        ratio_10 = pm10_now / base_10
        feat["pm2_5"] = float(pm25_now)
        feat["pm10"] = float(pm10_now)
        for k in ("pm2_5_lag1", "pm2_5_lag2", "pm2_5_lag4", "pm2_5_lag8", "pm2_5_roll_mean_2", "pm2_5_roll_mean_4", "pm2_5_roll_mean_8"):
            feat[k] = max(0.0, float(feat[k]) * (0.5 + 0.5 * ratio_25))
        for k in ("pm10_lag1", "pm10_lag2", "pm10_lag4", "pm10_lag8", "pm10_roll_mean_2", "pm10_roll_mean_4", "pm10_roll_mean_8"):
            feat[k] = max(0.0, float(feat[k]) * (0.5 + 0.5 * ratio_10))
    else:
        wx = dict(DEFAULT_WEATHER)
        wx["temperature_2m"] = float(temp_now)
        wx["relative_humidity_2m"] = float(hum_now)
        wx["wind_speed_10m"] = float(wind_speed_now)
        wx["temp_mean_6h"] = float(temp_now)
        wx["rh_mean_6h"] = float(hum_now)
        wx["wind_speed_mean_6h"] = float(wind_speed_now)
        feat = _assemble_feature_row(origin_utc, [pm25_now] * 9, [pm10_now] * 9, wx)

    feat["temperature_2m"] = float(temp_now)
    feat["temp_mean_6h"] = float(temp_now)
    feat["relative_humidity_2m"] = float(hum_now)
    feat["rh_mean_6h"] = float(hum_now)
    feat["wind_speed_10m"] = float(wind_speed_now)
    feat["wind_speed_mean_6h"] = float(wind_speed_now)

    results: list[dict[str, Any]] = []
    for h in HORIZONS_HOURS:
        bundle = bundles.get(h)
        if not bundle:
            continue
        feature_names: list[str] = list(bundle["feature_names"])
        X = pd.DataFrame([[feat[col] for col in feature_names]], columns=feature_names)
        pred_pm25 = max(0.0, float(bundle["model"].predict(X)[0]))
        pred_aqi = calc_pm25_aqi(pred_pm25)
        pred_cat = get_aqi_category(pred_aqi)
        results.append(
            {
                "horizon_hours": h,
                "target_utc": origin_utc + pd.Timedelta(hours=h),
                "pm25_pred": pred_pm25,
                "aqi_pred": pred_aqi,
                "category": pred_cat,
                "is_alert": pred_pm25 >= PM25_ALERT_THRESHOLD,
            }
        )
    return results
