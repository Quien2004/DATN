"""Data loading and leakage-free feature engineering for PM2.5 forecasting.

Key data principles:
- For source="external" (Open-Meteo CAMS Global), PM2.5/PM10 are natively 3-hourly
  (pm_is_native=True); other hours are interpolated and MUST NEVER be used as
  targets or as sources for PM lag/rolling features (enforced by assertions).
- Hourly weather variables (ERA5-Seamless, native 1-hourly) have backward-looking
  rolling features computed on the regular 1-hour series BEFORE filtering to native
  PM timestamps.
- All rolling windows end at forecast origin t (center=False, no future leakage).
- Cyclical calendar features (hour, day-of-week) are computed in Asia/Ho_Chi_Minh.
- Parameterized by step_hours (default 3 for external; 1 for future node hourly data).
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Sequence

import numpy as np
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = PROJECT_ROOT / ".env"
EXTERNAL_HOURLY_CSV = PROJECT_ROOT / "data" / "raw" / "external_hourly.csv"
EXTERNAL_WEATHER_CSV = PROJECT_ROOT / "data" / "raw" / "external_weather_hourly.csv"

LOCAL_TIMEZONE = "Asia/Ho_Chi_Minh"
DEFAULT_HORIZONS_HOURS = (3, 6, 24)
PM_LAG_STEPS = (1, 2, 4, 8)
PM_ROLL_STEPS = (2, 4, 8)

WEATHER_BASE_COLS = [
    "temperature_2m",
    "relative_humidity_2m",
    "wind_speed_10m",
    "wind_direction_10m",
    "precipitation",
    "surface_pressure",
]

FEATURE_COLUMNS = [
    # PM2.5 current + lags + backward rolling means (native step grid)
    "pm2_5",
    "pm2_5_lag1",
    "pm2_5_lag2",
    "pm2_5_lag4",
    "pm2_5_lag8",
    "pm2_5_roll_mean_2",
    "pm2_5_roll_mean_4",
    "pm2_5_roll_mean_8",
    # PM10 current + lags + backward rolling means (native step grid)
    "pm10",
    "pm10_lag1",
    "pm10_lag2",
    "pm10_lag4",
    "pm10_lag8",
    "pm10_roll_mean_2",
    "pm10_roll_mean_4",
    "pm10_roll_mean_8",
    # Cyclical calendar features in Asia/Ho_Chi_Minh
    "hour_sin",
    "hour_cos",
    "dow_sin",
    "dow_cos",
    # Weather at forecast origin t + hourly backward rolling features
    "temperature_2m",
    "relative_humidity_2m",
    "wind_speed_10m",
    "wind_dir_sin",
    "wind_dir_cos",
    "precipitation",
    "surface_pressure",
    "precip_sum_24h",
    "pressure_change_6h",
    "temp_mean_6h",
    "rh_mean_6h",
    "wind_speed_mean_6h",
]


def _load_external_data(csv_path: Path = EXTERNAL_HOURLY_CSV) -> pd.DataFrame:
    if not csv_path.exists():
        raise FileNotFoundError(f"External hourly CSV not found: {csv_path}")

    df = pd.read_csv(csv_path)
    required = {"ts_utc", "pm2_5", "pm10", "pm_is_native", *WEATHER_BASE_COLS}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(f"Missing required columns in {csv_path}: {sorted(missing)}")

    df["ts_utc"] = pd.to_datetime(df["ts_utc"], utc=True)
    df["pm_is_native"] = df["pm_is_native"].astype(bool)
    for col in ["pm2_5", "pm10", *WEATHER_BASE_COLS]:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    df = df.drop_duplicates(subset=["ts_utc"], keep="last")
    df = df.sort_values("ts_utc").reset_index(drop=True)
    return df


def _load_node_data(
    env_path: Path = ENV_PATH,
    weather_csv_path: Path = EXTERNAL_WEATHER_CSV,
) -> pd.DataFrame:
    """Load hourly aggregated sensor measurements from PostgreSQL (source='node')."""
    import psycopg2
    from dotenv import load_dotenv

    load_dotenv(dotenv_path=env_path)
    required_vars = ("DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME")
    missing = [v for v in required_vars if not os.getenv(v, "").strip()]
    if missing:
        raise ValueError(
            f"Missing DB environment variables for source='node': {', '.join(missing)}"
        )

    device_id = os.getenv("DEVICE_ID", "").strip()
    query = """
        SELECT
            date_trunc('hour', ts AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS ts_utc,
            AVG(pm25) AS pm2_5,
            AVG(pm10) AS pm10,
            AVG(temp) AS temperature_2m,
            AVG(hum)  AS relative_humidity_2m
        FROM measurements
    """
    params: tuple[object, ...] = ()
    if device_id:
        query += " WHERE device_id = %s"
        params = (device_id,)
    query += " GROUP BY 1 ORDER BY 1;"

    conn = psycopg2.connect(
        host=os.getenv("DB_HOST", "").strip(),
        port=int(os.getenv("DB_PORT", "").strip()),
        dbname=os.getenv("DB_NAME", "").strip(),
        user=os.getenv("DB_USER", "").strip(),
        password=os.getenv("DB_PASSWORD", ""),
        connect_timeout=5,
    )
    try:
        with conn.cursor() as cur:
            cur.execute(query, params)
            rows = cur.fetchall()
            cols = [desc[0] for desc in cur.description]
    finally:
        conn.close()

    if not rows:
        raise ValueError("No rows found in PostgreSQL measurements table for source='node'.")

    df = pd.DataFrame(rows, columns=cols)
    df["ts_utc"] = pd.to_datetime(df["ts_utc"], utc=True)
    for col in ("pm2_5", "pm10", "temperature_2m", "relative_humidity_2m"):
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Optionally attach external hourly weather variables not measured by the node
    extra_wx = ["wind_speed_10m", "wind_direction_10m", "precipitation", "surface_pressure"]
    if weather_csv_path.exists():
        wx = pd.read_csv(weather_csv_path)
        wx["ts_utc"] = pd.to_datetime(wx["ts_utc"], utc=True)
        keep = ["ts_utc", *[c for c in extra_wx if c in wx.columns]]
        df = pd.merge(df, wx[keep], on="ts_utc", how="left")

    for col in extra_wx:
        if col not in df.columns:
            df[col] = np.nan
        else:
            df[col] = pd.to_numeric(df[col], errors="coerce")

    df["pm_is_native"] = True
    df = df.drop_duplicates(subset=["ts_utc"], keep="last")
    df = df.sort_values("ts_utc").reset_index(drop=True)
    return df


def load_data(source: str = "external") -> pd.DataFrame:
    """Load hourly dataset from 'external' CSV or 'node' PostgreSQL database."""
    if source == "external":
        return _load_external_data()
    if source == "node":
        return _load_node_data()
    raise ValueError(f"Unsupported data source: {source!r}. Expected 'external' or 'node'.")


def _add_hourly_weather_features(df_hourly: pd.DataFrame) -> pd.DataFrame:
    """Compute strictly backward-looking weather features on a regular 1-hour grid."""
    df = df_hourly.sort_values("ts_utc").set_index("ts_utc")
    # Reindex onto a strict 1-hour grid so shift(6) / rolling(24) always match elapsed hours
    df = df.asfreq("1h")

    # Backward-looking rolling windows ending at t (center=False)
    df["precip_sum_24h"] = df["precipitation"].rolling(
        window=24, min_periods=24, center=False
    ).sum()
    df["pressure_change_6h"] = df["surface_pressure"] - df["surface_pressure"].shift(6)
    df["temp_mean_6h"] = df["temperature_2m"].rolling(
        window=6, min_periods=6, center=False
    ).mean()
    df["rh_mean_6h"] = df["relative_humidity_2m"].rolling(
        window=6, min_periods=6, center=False
    ).mean()
    df["wind_speed_mean_6h"] = df["wind_speed_10m"].rolling(
        window=6, min_periods=6, center=False
    ).mean()

    wind_rad = np.deg2rad(df["wind_direction_10m"])
    df["wind_dir_sin"] = np.sin(wind_rad)
    df["wind_dir_cos"] = np.cos(wind_rad)

    # Assert causality (backward-looking, not centered) on valid sample points
    valid_wx = df.dropna(subset=["precip_sum_24h", "pressure_change_6h", "temp_mean_6h"])
    if len(valid_wx) > 0:
        sample_ts = valid_wx.index[len(valid_wx) // 2]
        pos = df.index.get_loc(sample_ts)
        assert isinstance(pos, int) and pos >= 23

        expected_precip_24h = df["precipitation"].iloc[pos - 23 : pos + 1].sum()
        assert np.isclose(df["precip_sum_24h"].iloc[pos], expected_precip_24h, rtol=1e-9, atol=1e-9), (
            "precip_sum_24h is not strictly backward-looking [t-23h..t]"
        )
        expected_dp_6h = df["surface_pressure"].iloc[pos] - df["surface_pressure"].iloc[pos - 6]
        assert np.isclose(df["pressure_change_6h"].iloc[pos], expected_dp_6h, rtol=1e-9, atol=1e-9), (
            "pressure_change_6h is not strictly backward-looking p(t) - p(t-6h)"
        )
        for col, mean_col in (
            ("temperature_2m", "temp_mean_6h"),
            ("relative_humidity_2m", "rh_mean_6h"),
            ("wind_speed_10m", "wind_speed_mean_6h"),
        ):
            expected_mean_6h = df[col].iloc[pos - 5 : pos + 1].mean()
            assert np.isclose(df[mean_col].iloc[pos], expected_mean_6h, rtol=1e-9, atol=1e-9), (
                f"{mean_col} is not strictly backward-looking [t-5h..t]"
            )

    return df.reset_index()


def build_features(
    df_hourly: pd.DataFrame,
    source: str = "external",
    step_hours: int = 3,
    horizons_hours: Sequence[int] = DEFAULT_HORIZONS_HOURS,
) -> tuple[pd.DataFrame, list[str]]:
    """Build supervised feature/target DataFrame with strict native-PM and causality checks.

    Returns:
        (dataset_df, feature_columns)
    """
    if step_hours <= 0:
        raise ValueError(f"step_hours must be positive, got {step_hours}")
    for h in horizons_hours:
        if h % step_hours != 0:
            raise ValueError(
                f"Forecast horizon {h}h is not divisible by step_hours={step_hours}"
            )
    if 24 % step_hours != 0:
        raise ValueError(f"24h seasonal period must be divisible by step_hours={step_hours}")
    if source == "external" and step_hours % 3 != 0:
        raise ValueError(
            "For source='external', PM2.5/PM10 are natively 3-hourly (pm_is_native=True). "
            f"step_hours must be a multiple of 3, got {step_hours}."
        )

    # 1. Compute hourly weather rolling features FIRST on the full 1-hour series
    df_with_wx = _add_hourly_weather_features(df_hourly)

    # 2. Filter strictly to native PM timestamps BEFORE any PM lags/rolling/targets
    df_with_wx["pm_is_native"] = df_with_wx["pm_is_native"].fillna(False).astype(bool)
    df_native = df_with_wx[df_with_wx["pm_is_native"]].copy()
    assert len(df_native) > 0, "No rows with pm_is_native=True found."
    assert df_native["pm_is_native"].all(), "Non-native PM rows leaked into df_native!"
    if source == "external":
        assert (df_native["ts_utc"].dt.hour % 3 == 0).all(), (
            "External native PM timestamps must all have UTC hour divisible by 3!"
        )

    # Track set of strictly native timestamps to verify every PM lag and target
    native_ts_set = set(df_native["ts_utc"])

    # Put native series on a regular step_hours grid so shift(k) == k * step_hours
    df_native = df_native.sort_values("ts_utc").set_index("ts_utc")
    df_native = df_native.asfreq(f"{step_hours}h")
    # Any inserted missing-step rows have NaN pm2_5/pm10 and pm_is_native=False
    df_native["pm_is_native"] = df_native["pm_is_native"].fillna(False).astype(bool)

    # Verify that EVERY non-null pm2_5/pm10 value in df_native comes strictly from native timestamps
    non_null_pm_mask = df_native["pm2_5"].notna() | df_native["pm10"].notna()
    assert df_native.loc[non_null_pm_mask, "pm_is_native"].all(), (
        "Interpolated PM value detected on step grid!"
    )

    # 3. PM2.5 and PM10 lag features (steps: 1, 2, 4, 8) and backward rolling means (2, 4, 8)
    for col in ("pm2_5", "pm10"):
        for lag in PM_LAG_STEPS:
            df_native[f"{col}_lag{lag}"] = df_native[col].shift(lag)
        for window in PM_ROLL_STEPS:
            df_native[f"{col}_roll_mean_{window}"] = df_native[col].rolling(
                window=window, min_periods=window, center=False
            ).mean()

    # 4. Cyclical calendar features in Asia/Ho_Chi_Minh timezone (NOT UTC)
    ts_local = df_native.index.tz_convert(LOCAL_TIMEZONE)
    hour_local = ts_local.hour
    dow_local = ts_local.dayofweek

    df_native["hour_sin"] = np.sin(2.0 * np.pi * hour_local / 24.0)
    df_native["hour_cos"] = np.cos(2.0 * np.pi * hour_local / 24.0)
    df_native["dow_sin"] = np.sin(2.0 * np.pi * dow_local / 7.0)
    df_native["dow_cos"] = np.cos(2.0 * np.pi * dow_local / 7.0)

    # 5. Targets & baseline helper columns for each horizon
    for h in horizons_hours:
        h_steps = h // step_hours
        df_native[f"target_pm25_{h}h"] = df_native["pm2_5"].shift(-h_steps)
        # Seasonal naive: same clock hour yesterday relative to target timestamp (t + h - 24h)
        snaive_lag_steps = (24 - h) // step_hours
        df_native[f"seasonal_naive_{h}h"] = df_native["pm2_5"].shift(snaive_lag_steps)
        # Target local hour (Asia/Ho_Chi_Minh) for Baseline 3 (hourly mean)
        target_ts_local = (df_native.index + pd.Timedelta(hours=h)).tz_convert(LOCAL_TIMEZONE)
        df_native[f"target_local_hour_{h}h"] = target_ts_local.hour

    # 6. Causality and anti-leakage assertions on PM lags, rolling means, and targets
    valid_check = df_native.dropna(
        subset=[
            *FEATURE_COLUMNS,
            *[f"target_pm25_{h}h" for h in horizons_hours],
            *[f"seasonal_naive_{h}h" for h in horizons_hours],
        ]
    )
    assert len(valid_check) > 0, "No complete rows remain after feature/target construction."

    # Verify all remaining rows and all their lag/target timestamps are strictly native
    assert valid_check["pm_is_native"].all(), "Non-native row present in final dataset!"
    sample_ts = valid_check.index[len(valid_check) // 2]
    sample_pos = df_native.index.get_loc(sample_ts)
    assert isinstance(sample_pos, int)

    for lag in PM_LAG_STEPS:
        lag_ts = sample_ts - pd.Timedelta(hours=lag * step_hours)
        assert lag_ts in native_ts_set, f"Lag {lag} timestamp {lag_ts} is not pm_is_native=True!"
        assert np.isclose(
            df_native["pm2_5_lag" + str(lag)].iloc[sample_pos],
            df_native["pm2_5"].loc[lag_ts],
            rtol=1e-9,
            atol=1e-9,
        ), f"pm2_5_lag{lag} misaligned with native timestamp {lag_ts}"

    for window in PM_ROLL_STEPS:
        expected_pm_roll = df_native["pm2_5"].iloc[sample_pos - window + 1 : sample_pos + 1].mean()
        assert np.isclose(
            df_native[f"pm2_5_roll_mean_{window}"].iloc[sample_pos],
            expected_pm_roll,
            rtol=1e-9,
            atol=1e-9,
        ), f"pm2_5_roll_mean_{window} is not strictly backward-looking!"

    for h in horizons_hours:
        target_ts = sample_ts + pd.Timedelta(hours=h)
        assert target_ts in native_ts_set, (
            f"Target timestamp {target_ts} for horizon {h}h is not pm_is_native=True!"
        )
        assert np.isclose(
            df_native[f"target_pm25_{h}h"].iloc[sample_pos],
            df_native["pm2_5"].loc[target_ts],
            rtol=1e-9,
            atol=1e-9,
        ), f"target_pm25_{h}h misaligned with native timestamp {target_ts}"
        snaive_ts = sample_ts + pd.Timedelta(hours=h - 24)
        assert snaive_ts in native_ts_set, (
            f"Seasonal naive timestamp {snaive_ts} for horizon {h}h is not pm_is_native=True!"
        )
        assert np.isclose(
            df_native[f"seasonal_naive_{h}h"].iloc[sample_pos],
            df_native["pm2_5"].loc[snaive_ts],
            rtol=1e-9,
            atol=1e-9,
        ), f"seasonal_naive_{h}h misaligned with native timestamp {snaive_ts}"

    # Verify Asia/Ho_Chi_Minh hour differs from UTC by +7h
    expected_vn_hour = (sample_ts.hour + 7) % 24
    expected_hour_sin = np.sin(2.0 * np.pi * expected_vn_hour / 24.0)
    assert np.isclose(
        df_native["hour_sin"].iloc[sample_pos], expected_hour_sin, rtol=1e-9, atol=1e-9
    ), "hour_sin must be computed in Asia/Ho_Chi_Minh timezone, not UTC!"

    # Final clean modeling frame (common index across all horizons so comparisons match)
    out = valid_check.reset_index()
    assert out["pm_is_native"].all(), "Non-native PM rows found in output dataset!"
    return out, list(FEATURE_COLUMNS)


def assert_no_future_leakage_by_perturbation(
    df_hourly: pd.DataFrame,
    source: str = "external",
    step_hours: int = 3,
    horizons_hours: Sequence[int] = DEFAULT_HORIZONS_HOURS,
) -> None:
    """Empirical causality test: perturbing future rows (> t_cut) must NOT alter features at <= t_cut."""
    base_df, feat_cols = build_features(
        df_hourly, source=source, step_hours=step_hours, horizons_hours=horizons_hours
    )
    mid_idx = len(base_df) // 2
    t_cut = base_df["ts_utc"].iloc[mid_idx]

    perturbed = df_hourly.copy()
    future_mask = perturbed["ts_utc"] > t_cut
    for col in ("pm2_5", "pm10", *WEATHER_BASE_COLS):
        perturbed.loc[future_mask, col] = perturbed.loc[future_mask, col] * 10.0 + 999.0

    pert_df, _ = build_features(
        perturbed, source=source, step_hours=step_hours, horizons_hours=horizons_hours
    )

    base_past = base_df[base_df["ts_utc"] <= t_cut].reset_index(drop=True)
    pert_past = pert_df[pert_df["ts_utc"] <= t_cut].reset_index(drop=True)

    assert len(base_past) == len(pert_past), "Past row count changed after future perturbation!"
    for col in feat_cols:
        assert np.allclose(
            base_past[col].to_numpy(dtype=float),
            pert_past[col].to_numpy(dtype=float),
            rtol=1e-9,
            atol=1e-9,
            equal_nan=True,
        ), f"Future leakage detected in feature '{col}'!"


def assert_interpolated_pm_unused(
    df_hourly: pd.DataFrame,
    source: str = "external",
    step_hours: int = 3,
    horizons_hours: Sequence[int] = DEFAULT_HORIZONS_HOURS,
) -> None:
    """Empirical check: corrupting pm2_5/pm10 on pm_is_native=False rows changes NOTHING."""
    non_native_mask = ~df_hourly["pm_is_native"].fillna(False).astype(bool)
    if not non_native_mask.any():
        return

    base_df, feat_cols = build_features(
        df_hourly, source=source, step_hours=step_hours, horizons_hours=horizons_hours
    )
    corrupted = df_hourly.copy()
    corrupted.loc[non_native_mask, ["pm2_5", "pm10"]] = -99999.0

    corr_df, _ = build_features(
        corrupted, source=source, step_hours=step_hours, horizons_hours=horizons_hours
    )

    check_cols = [
        *feat_cols,
        *[f"target_pm25_{h}h" for h in horizons_hours],
        *[f"seasonal_naive_{h}h" for h in horizons_hours],
    ]
    assert len(base_df) == len(corr_df)
    for col in check_cols:
        assert np.allclose(
            base_df[col].to_numpy(dtype=float),
            corr_df[col].to_numpy(dtype=float),
            rtol=1e-9,
            atol=1e-9,
            equal_nan=True,
        ), f"Interpolated PM value leaked into column '{col}'!"

