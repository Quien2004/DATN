"""Unit tests for US EPA (May 2024) AQI, NowCast, and QC rules.

Uses plain Python `assert` statements (no pytest required).
Run with:
    python tests/test_aqi.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from aqi import (  # noqa: E402
    calc_nowcast,
    calc_overall_aqi,
    calc_pm10_aqi,
    calc_pm25_aqi,
    get_aqi_category,
)
from qc import (  # noqa: E402
    aggregate_and_flag_device,
    compute_daily_aqi,
    compute_hourly_aqi,
)


def test_pm25_breakpoints() -> None:
    expected = [
        (0.0, 0),
        (9.0, 50),
        (9.1, 51),
        (30.0, 90),
        (35.4, 100),
        (35.5, 101),
        (55.4, 150),
        (55.5, 151),
        (125.4, 200),
        (125.5, 201),
        (225.4, 300),
        (225.5, 301),
        (325.4, 500),
        (400.0, 500),  # capped at 500
    ]
    for conc, exp_aqi in expected:
        got = calc_pm25_aqi(conc)
        assert got == exp_aqi, f"PM2.5={conc}: expected AQI {exp_aqi}, got {got}"

    # Truncation to 1 decimal place before table lookup
    assert calc_pm25_aqi(9.09) == 50, "9.09 must truncate to 9.0 -> AQI 50"
    assert calc_pm25_aqi(35.49) == 100, "35.49 must truncate to 35.4 -> AQI 100"

    # Invalid / missing inputs
    assert calc_pm25_aqi(None) is None
    assert calc_pm25_aqi(float("nan")) is None
    assert calc_pm25_aqi(-0.1) is None


def test_pm10_breakpoints() -> None:
    expected = [
        (0, 0),
        (54, 50),
        (55, 51),
        (154, 100),
        (155, 101),
        (254, 150),
        (255, 151),
        (354, 200),
        (355, 201),
        (424, 300),
        (425, 301),
        (504, 400),
        (505, 401),
        (604, 500),
        (750, 500),  # capped at 500
    ]
    for conc, exp_aqi in expected:
        got = calc_pm10_aqi(conc)
        assert got == exp_aqi, f"PM10={conc}: expected AQI {exp_aqi}, got {got}"

    # Truncation to integer before table lookup
    assert calc_pm10_aqi(54.9) == 50, "54.9 must truncate to 54 -> AQI 50"
    assert calc_pm10_aqi(154.8) == 100, "154.8 must truncate to 154 -> AQI 100"

    # Invalid / missing inputs
    assert calc_pm10_aqi(None) is None
    assert calc_pm10_aqi(float("nan")) is None
    assert calc_pm10_aqi(-5.0) is None


def test_overall_aqi_and_categories() -> None:
    assert calc_overall_aqi(40, 55) == (55, "Moderate")
    assert calc_overall_aqi(120, None) == (120, "Unhealthy for Sensitive Groups")
    assert calc_overall_aqi(None, 180) == (180, "Unhealthy")
    assert calc_overall_aqi(None, None) == (None, None)

    assert get_aqi_category(50) == "Good"
    assert get_aqi_category(51) == "Moderate"
    assert get_aqi_category(150) == "Unhealthy for Sensitive Groups"
    assert get_aqi_category(200) == "Unhealthy"
    assert get_aqi_category(300) == "Very Unhealthy"
    assert get_aqi_category(301) == "Hazardous"
    assert get_aqi_category(500) == "Hazardous"


def test_nowcast() -> None:
    # 1. Constant sequence -> NowCast must equal that exact constant
    nc_const = calc_nowcast([25.0] * 12)
    assert nc_const is not None and math.isclose(nc_const, 25.0, rel_tol=1e-9), (
        f"Expected 25.0 for constant series, got {nc_const}"
    )

    nc_zero = calc_nowcast([0.0] * 12)
    assert nc_zero == 0.0, f"Expected 0.0 for all-zero series, got {nc_zero}"

    # 2. Missing newest hour (i=0 is None), but hours i=1 and i=2 exist (2 of 3 valid)
    nc_miss_latest = calc_nowcast([None, 30.0, 10.0, 10.0, 10.0, 10.0])
    # max=30, min=10 -> w = 1 - 20/30 = 1/3 -> clamped to 0.5
    # num = 0.5^1*30 + 0.5^2*10 + 0.5^3*10 + 0.5^4*10 + 0.5^5*10
    # den = 0.5^1 + 0.5^2 + 0.5^3 + 0.5^4 + 0.5^5
    w = 0.5
    vals = [(1, 30.0), (2, 10.0), (3, 10.0), (4, 10.0), (5, 10.0)]
    expected_nc = sum((w**i) * c for i, c in vals) / sum(w**i for i, _ in vals)
    assert nc_miss_latest is not None and math.isclose(
        nc_miss_latest, expected_nc, rel_tol=1e-9
    ), f"Expected {expected_nc}, got {nc_miss_latest}"

    # 3. Missing 2 of the 3 most recent hours -> must return None
    assert calc_nowcast([None, None, 20.0, 20.0, 20.0]) is None
    assert calc_nowcast([20.0, None, None, 20.0, 20.0]) is None
    assert calc_nowcast([None, 20.0, None, 20.0, 20.0]) is None
    assert calc_nowcast([None] * 12) is None


def test_qc_flags_and_hourly_daily_rules() -> None:
    """In-memory verification of QC flags, DHT11 separation, is_complete, and daily AQI."""
    base = pd.Timestamp("2026-11-24T00:00:00+00:00")
    rows = []
    # Build 20 hours of 1-minute samples so we can test hourly is_complete & daily >= 18h
    # Hour 0..18: 50 minutes each (complete); Hour 19: 30 minutes (incomplete)
    for h in range(20):
        n_mins = 50 if h < 19 else 30
        for m in range(n_mins):
            ts = base + pd.Timedelta(hours=h, minutes=m)
            pm25 = 12.0 + (m % 5) * 0.5  # varies so not stuck
            pm10 = pm25 + 8.0
            temp = 27.0 + (m % 3) * 0.2
            hum = 85.0  # > 80 -> pm_high_humidity (info only, must NOT drop AQI)
            if h == 0 and m == 10:
                hum = 94.0  # > 90 -> hum_above_range + pm_high_humidity, NOT out_of_range
            if h == 0 and m == 11:
                hum = 105.0  # > 100 -> DHT out_of_range, must NOT drop PM AQI
            if h == 0 and m == 20:
                pm25 = 50.0
                pm10 = 20.0  # pm25 > pm10 + 1.0 -> serious PM flag
            if h == 1 and m == 25:
                pm25 = 80.0
                pm10 = 95.0  # sudden spike > 5*MAD and > 15 -> spike flag only (not excluded)
            rows.append(
                {
                    "ts": ts,
                    "device_id": "node01",
                    "pm25": pm25,
                    "pm10": pm10,
                    "temp": temp,
                    "hum": hum,
                }
            )

    # Add a 35-minute stuck PM2.5 run in hour 20 (all 35 minutes stuck -> 0 valid minutes)
    for m in range(35):
        rows.append(
            {
                "ts": base + pd.Timedelta(hours=20, minutes=m),
                "device_id": "node01",
                "pm25": 15.0,
                "pm10": 25.0,
                "temp": 26.0,
                "hum": 70.0,
            }
        )

    raw_df = pd.DataFrame(rows)
    agg = aggregate_and_flag_device(raw_df)

    # Check humidity 94% gets hum_above_range & pm_high_humidity, NOT out_of_range, and keeps PM valid
    r_h94 = agg[agg["ts_minute"] == base + pd.Timedelta(minutes=10)].iloc[0]
    f_h94 = set(str(r_h94["flags"]).split(","))
    assert "hum_above_range" in f_h94 and "pm_high_humidity" in f_h94
    assert "out_of_range" not in f_h94
    assert bool(r_h94["pm_valid_for_aqi"]) is True

    # Check humidity 105% gets out_of_range, but does NOT drop PM from AQI
    r_h105 = agg[agg["ts_minute"] == base + pd.Timedelta(minutes=11)].iloc[0]
    f_h105 = set(str(r_h105["flags"]).split(","))
    assert "out_of_range" in f_h105
    assert bool(r_h105["pm_valid_for_aqi"]) is True

    # Check pm25 > pm10 + 1.0 gets pm25_gt_pm10 and IS excluded from AQI
    r_gt = agg[agg["ts_minute"] == base + pd.Timedelta(minutes=20)].iloc[0]
    assert "pm25_gt_pm10" in str(r_gt["flags"])
    assert bool(r_gt["pm_valid_for_aqi"]) is False

    # Check spike is flagged and NOT excluded from AQI
    r_sp = agg[agg["ts_minute"] == base + pd.Timedelta(hours=1, minutes=25)].iloc[0]
    assert "spike" in str(r_sp["flags"])
    assert bool(r_sp["pm_valid_for_aqi"]) is True

    # Check gap_before (> 5 min gap between hour 0 minute 49 and hour 1 minute 0 -> 11 min gap)
    r_gap = agg[agg["ts_minute"] == base + pd.Timedelta(hours=1, minutes=0)].iloc[0]
    assert "gap_before" in str(r_gap["flags"])

    # Check 35-min stuck PM2.5 is flagged and excluded from AQI
    stuck_rows = agg[agg["ts_minute"] >= base + pd.Timedelta(hours=20)]
    assert len(stuck_rows) == 35
    assert all("stuck" in str(f) for f in stuck_rows["flags"])
    assert not stuck_rows["pm_valid_for_aqi"].any()

    # Check hourly is_complete rule
    hourly = compute_hourly_aqi(agg)
    h0 = hourly[hourly["ts_hour"] == base].iloc[0]
    assert int(h0["n_minutes_valid"]) == 49  # 50 mins minus 1 pm25_gt_pm10
    assert bool(h0["is_complete"]) is True
    assert pd.isna(h0["pm25_nowcast"])  # only 1 complete hour so far (< 2 of 3 recent)

    h1 = hourly[hourly["ts_hour"] == base + pd.Timedelta(hours=1)].iloc[0]
    assert bool(h1["is_complete"]) is True
    assert pd.notna(h1["pm25_nowcast"]) and pd.notna(h1["aqi"])

    # Hour 19 has 30 valid mins (< 45): pm25_avg MUST be saved, is_complete=False, NowCast/AQI=NULL
    h19 = hourly[hourly["ts_hour"] == base + pd.Timedelta(hours=19)].iloc[0]
    assert int(h19["n_minutes_valid"]) == 30
    assert bool(h19["is_complete"]) is False
    assert pd.notna(h19["pm25_avg"]) and pd.notna(h19["pm10_avg"])
    assert pd.isna(h19["pm25_nowcast"]) and pd.isna(h19["aqi"]) and pd.isna(h19["category"])

    # Check daily AQI (UTC+7): hours 0..16 UTC are 07:00..23:00+07 on 2026-11-24 (17 complete hours < 18 -> NULL)
    daily = compute_daily_aqi(hourly)
    d24 = daily[daily["date_local"] == pd.Timestamp("2026-11-24").date()].iloc[0]
    assert int(d24["n_hours_valid"]) == 17
    assert pd.isna(d24["aqi"])

    # Also verify a local day with >= 18 complete hours computes daily AQI properly,
    # and DHT stuck >= 180 mins flags `stuck` without excluding PM from AQI.
    local_day_start_utc = pd.Timestamp("2026-11-23T17:00:00+00:00")  # 2026-11-24 00:00+07
    rows_full = []
    for h in range(18):
        for m in range(46):
            rows_full.append(
                {
                    "ts": local_day_start_utc + pd.Timedelta(hours=h, minutes=m),
                    "device_id": "node01",
                    "pm25": 20.0 + (m % 4) * 0.5,
                    "pm10": 35.0,
                    "temp": 26.0,  # constant across all minutes
                    "hum": 75.0,
                }
            )
    # Add 185 contiguous minutes with constant temp=26.0 so DHT stuck triggers
    for m in range(185):
        rows_full.append(
            {
                "ts": pd.Timestamp("2026-11-25T00:00:00+00:00") + pd.Timedelta(minutes=m),
                "device_id": "node01",
                "pm25": 18.0 + (m % 5) * 0.5,
                "pm10": 30.0,
                "temp": 26.0,
                "hum": 75.0,
            }
        )
    # Add a minute with null PM and null DHT to verify null_sensor
    rows_full.append(
        {
            "ts": pd.Timestamp("2026-11-25T04:00:00+00:00"),
            "device_id": "node01",
            "pm25": None,
            "pm10": None,
            "temp": None,
            "hum": None,
        }
    )

    agg_full = aggregate_and_flag_device(pd.DataFrame(rows_full))
    dht_stuck_slice = agg_full[
        (agg_full["ts_minute"] >= pd.Timestamp("2026-11-25T00:00:00+00:00"))
        & (agg_full["ts_minute"] < pd.Timestamp("2026-11-25T03:05:00+00:00"))
    ]
    assert len(dht_stuck_slice) == 185
    assert all("stuck" in str(f) for f in dht_stuck_slice["flags"])
    assert dht_stuck_slice["pm_valid_for_aqi"].all(), "DHT stuck must NOT drop valid PM AQI!"

    null_row = agg_full[agg_full["ts_minute"] == pd.Timestamp("2026-11-25T04:00:00+00:00")].iloc[0]
    assert "null_sensor" in str(null_row["flags"])
    assert bool(null_row["pm_valid_for_aqi"]) is False

    hourly_full = compute_hourly_aqi(agg_full)
    daily_full = compute_daily_aqi(hourly_full)
    d24_ok = daily_full[daily_full["date_local"] == pd.Timestamp("2026-11-24").date()].iloc[0]
    assert int(d24_ok["n_hours_valid"]) == 18
    assert pd.notna(d24_ok["pm25_avg24"]) and pd.notna(d24_ok["aqi"]) and d24_ok["category"] == "Moderate"


def main() -> int:
    tests = [
        test_pm25_breakpoints,
        test_pm10_breakpoints,
        test_overall_aqi_and_categories,
        test_nowcast,
        test_qc_flags_and_hourly_daily_rules,
    ]
    for fn in tests:
        fn()
        print(f"[PASS] {fn.__name__}")
    print(f"\nAll {len(tests)} test suites passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
