"""Dự báo lại (backfill) cho các giờ trong quá khứ và lưu vào bảng `forecasts`.

Với mỗi giờ T từ --since đến hiện tại, script chỉ dùng dữ liệu node có thời điểm <= T
(giống như lúc đó đang chạy thật), chạy mô hình XGBoost, rồi ghi dự báo cho +3h/+6h/+24h
với model = 'xgb_backfill' (tách riêng khỏi dự báo thật model = 'xgb').

Dùng:
    python src/backfill_forecast.py --since 2026-12-11 --dry-run
    python src/backfill_forecast.py --since 2026-12-11
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd
import psycopg2
import requests
from psycopg2.extras import execute_values

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from log_forecast import (  # noqa: E402
    DDL,
    DEFAULT_DEVICE,
    INSERT_SQL,
    MAX_STALE_MIN,
    load_all_bundles,
    load_db_config,
)
from predict import (  # noqa: E402
    DANANG_LAT,
    DANANG_LON,
    OPEN_METEO_FORECAST_URL,
    predict_from_node_history,
)

SUFFIX = ""  
HISTORY_HOURS = 26   # lượng dữ liệu node đưa vào mỗi lần dự báo
CUT_MINUTES = 2      # giả lập cron chạy ở phút thứ 2 của mỗi giờ


def fetch_weather_history(past_days: int) -> pd.DataFrame:
    """Lấy thời tiết theo giờ của nhiều ngày trước từ Open-Meteo (cùng API với predict.py)."""
    params = {
        "latitude": DANANG_LAT,
        "longitude": DANANG_LON,
        "hourly": (
            "temperature_2m,relative_humidity_2m,wind_speed_10m,"
            "wind_direction_10m,precipitation,surface_pressure"
        ),
        "past_days": past_days,
        "forecast_days": 1,
        "timezone": "UTC",
    }
    resp = requests.get(OPEN_METEO_FORECAST_URL, params=params, timeout=30)
    resp.raise_for_status()
    hourly = resp.json()["hourly"]
    df = pd.DataFrame({"ts_utc": pd.to_datetime(hourly["time"], utc=True)})
    for col in (
        "temperature_2m", "relative_humidity_2m", "wind_speed_10m",
        "wind_direction_10m", "precipitation", "surface_pressure",
    ):
        df[col] = pd.to_numeric(hourly.get(col), errors="coerce")
    df = df.sort_values("ts_utc").set_index("ts_utc").asfreq("1h")
    df["precip_sum_24h"] = df["precipitation"].rolling(24, min_periods=1).sum()
    df["pressure_change_6h"] = df["surface_pressure"] - df["surface_pressure"].shift(6)
    df["temp_mean_6h"] = df["temperature_2m"].rolling(6, min_periods=1).mean()
    df["rh_mean_6h"] = df["relative_humidity_2m"].rolling(6, min_periods=1).mean()
    df["wind_speed_mean_6h"] = df["wind_speed_10m"].rolling(6, min_periods=1).mean()
    return df.reset_index()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", required=True, help="Ngày bắt đầu (UTC), dạng YYYY-MM-DD")
    ap.add_argument("--device", default=DEFAULT_DEVICE)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    all_bundles = load_all_bundles()
    if not all_bundles:
        print("Không tìm thấy mô hình trong models/", file=sys.stderr)
        return 1
    print("Mô hình dùng:", ", ".join(all_bundles))
    first_model = next(iter(all_bundles))

    since_ts = pd.Timestamp(args.since, tz="UTC")
    now_utc = pd.Timestamp.now(tz="UTC")
    past_days = min(92, int((now_utc - since_ts).days) + 3)

    conn = psycopg2.connect(**load_db_config())
    try:
        with conn.cursor() as cur:
            cur.execute(DDL)
            cur.execute(
                """
                SELECT ts_minute, pm25, pm10, temp, hum
                FROM agg_1min
                WHERE device_id = %s AND ts_minute >= %s
                ORDER BY ts_minute
                """,
                (args.device, (since_ts - pd.Timedelta(hours=HISTORY_HOURS)).to_pydatetime()),
            )
            rows = cur.fetchall()
        conn.commit()

        df = pd.DataFrame(rows, columns=["ts_minute", "pm25", "pm10", "temp", "hum"])
        if df.empty:
            print("agg_1min không có dữ liệu trong khoảng này.")
            return 0
        df["ts_minute"] = pd.to_datetime(df["ts_minute"], utc=True)
        for c in ("pm25", "pm10", "temp", "hum"):
            df[c] = pd.to_numeric(df[c], errors="coerce")
        print(f"Dữ liệu node: {len(df):,} phút, từ {df['ts_minute'].min()} đến {df['ts_minute'].max()}")

        print(f"Đang tải thời tiết {past_days} ngày gần nhất từ Open-Meteo...")
        try:
            ext_wx = fetch_weather_history(past_days)
        except Exception as exc:
            print(f"[ERROR] Không tải được thời tiết, dừng để tránh ghi dự báo sai: {exc}", file=sys.stderr)
            return 1

        out = []
        skipped = {"không đủ dữ liệu": 0, "dữ liệu cũ": 0}
        for T in pd.date_range(since_ts, now_utc.floor("h"), freq="1h"):
            cut = T + pd.Timedelta(minutes=CUT_MINUTES)
            if cut > now_utc:
                break
            win = df[(df["ts_minute"] <= cut) & (df["ts_minute"] > cut - pd.Timedelta(hours=HISTORY_HOURS))]
            if win.empty:
                skipped["không đủ dữ liệu"] += 1
                continue
            for name, bundles in all_bundles.items():
                res = predict_from_node_history(win, bundles, ext_wx)
                if not res["ok"]:
                    if name == first_model:
                        skipped["không đủ dữ liệu"] += 1
                    continue
                origin = res["origin_utc"]
                if (cut - origin).total_seconds() / 60 > MAX_STALE_MIN:
                    if name == first_model:
                        skipped["dữ liệu cũ"] += 1
                    continue
                for f in res["forecasts"]:
                    aqi = f["aqi_pred"]
                    out.append((
                        args.device, T.to_pydatetime(), int(f["horizon_hours"]), name + SUFFIX,
                        origin.to_pydatetime(), f["target_utc"].to_pydatetime(),
                        float(f["pm25_pred"]),
                        None if aqi is None else int(round(float(aqi))),
                        float(res["current_pm25"]),
                        int(res["valid_anchors"]),
                        res["weather_source"],
                    ))

        n_hours = len(out) // (3 * len(all_bundles))
        print(f"Tạo được {len(out)} dòng dự báo (~{n_hours} giờ x {len(all_bundles)} mô hình). Bỏ qua: {skipped}")
        if out:
            print("Ví dụ dòng đầu:", out[0][:7])

        if args.dry_run:
            print("--dry-run: không ghi DB.")
            return 0

        with conn.cursor() as cur:
            execute_values(cur, INSERT_SQL, out, page_size=500)
        conn.commit()
        print("Đã ghi xong (dòng nào đã tồn tại thì được giữ nguyên).")
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())