"""Chạy dự báo +3h/+6h/+24h từ dữ liệu node và ghi vào bảng `forecasts`.

Chạy 1 lần rồi thoát, nên đặt lịch chạy mỗi giờ (Task Scheduler trên Windows).

Dùng:
    python src/log_forecast.py                    # chạy và ghi DB
    python src/log_forecast.py --dry-run          # chỉ in, không ghi
    python src/log_forecast.py --device node01
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import joblib
import pandas as pd
import psycopg2
from dotenv import load_dotenv
from psycopg2.extras import execute_values

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from predict import (  # noqa: E402
    HORIZONS_HOURS,
    MODELS_DIR,
    fetch_recent_openmeteo_weather,
    load_xgb_bundles,
    predict_from_node_history,
)

ENV_PATH = SRC_DIR.parent / ".env"
DEFAULT_DEVICE = "node01"
MAX_STALE_MIN = 15  # dữ liệu node cũ hơn mức này thì không dự báo

DDL = """
CREATE TABLE IF NOT EXISTS forecasts (
    device_id      TEXT        NOT NULL,
    issued_at      TIMESTAMPTZ NOT NULL,  -- giờ chạy dự báo (làm tròn xuống giờ)
    horizon_h      SMALLINT    NOT NULL,  -- 3, 6, 24
    model          TEXT        NOT NULL,  -- 'xgb'
    origin_utc     TIMESTAMPTZ NOT NULL,  -- phút dữ liệu cuối cùng dùng làm đầu vào
    target_time    TIMESTAMPTZ NOT NULL,  -- origin_utc + horizon_h
    pm25_pred      DOUBLE PRECISION NOT NULL,
    aqi_pred       INTEGER,
    pm25_now       DOUBLE PRECISION,
    valid_anchors  SMALLINT,              -- số mốc 3h có dữ liệu thật (tối đa 9)
    weather_source TEXT,                  -- để lọc dòng dùng thời tiết mặc định
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (device_id, issued_at, horizon_h, model)
);
CREATE INDEX IF NOT EXISTS idx_forecasts_target ON forecasts (device_id, target_time);
"""

SQL_RECENT = """
SELECT ts_minute, pm25, pm10, temp, hum
FROM agg_1min
WHERE device_id = %s
  AND ts_minute > now() - interval '30 hours'
ORDER BY ts_minute
"""

INSERT_SQL = """
INSERT INTO forecasts
    (device_id, issued_at, horizon_h, model, origin_utc, target_time,
     pm25_pred, aqi_pred, pm25_now, valid_anchors, weather_source)
VALUES %s
ON CONFLICT (device_id, issued_at, horizon_h, model) DO NOTHING
"""


def load_rf_bundles(models_dir: Path = MODELS_DIR) -> dict:
    """Nạp models/rf_h{3,6,24}h.joblib (cùng định dạng bundle với XGBoost)."""
    bundles = {}
    for h in HORIZONS_HOURS:
        path = models_dir / f"rf_h{h}h.joblib"
        if path.exists():
            bundles[h] = joblib.load(path)
    return bundles


def load_all_bundles() -> dict:
    """{tên model: bundles}. Tên này được ghi vào cột `model` của bảng forecasts."""
    all_b = {"xgb": load_xgb_bundles(), "rf": load_rf_bundles()}
    return {name: b for name, b in all_b.items() if b}


def load_db_config() -> dict:
    """Đọc cấu hình DB từ .env, giống src/qc.py."""
    load_dotenv(dotenv_path=ENV_PATH)
    required = ("DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME")
    missing = [n for n in required if not os.getenv(n, "").strip()]
    if missing:
        raise ValueError(f"Thiếu biến trong .env: {', '.join(missing)}")
    return {
        "host": os.getenv("DB_HOST", "").strip(),
        "port": int(os.getenv("DB_PORT", "").strip()),
        "user": os.getenv("DB_USER", "").strip(),
        "password": os.getenv("DB_PASSWORD", ""),
        "dbname": os.getenv("DB_NAME", "").strip(),
        "connect_timeout": 5,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--device", default=DEFAULT_DEVICE)
    args = ap.parse_args()

    all_bundles = load_all_bundles()
    if not all_bundles:
        print("Không tìm thấy mô hình trong models/", file=sys.stderr)
        return 1
    print("Mô hình dùng:", ", ".join(all_bundles))

    try:
        cfg = load_db_config()
        conn = psycopg2.connect(**cfg)
    except Exception as exc:
        pw = os.getenv("DB_PASSWORD", "")
        msg = str(exc).replace(pw, "***") if pw else str(exc)
        print(f"[ERROR] Không kết nối được DB: {msg}", file=sys.stderr)
        return 1

    try:
        with conn.cursor() as cur:
            cur.execute(DDL)
            cur.execute(SQL_RECENT, (args.device,))
            rows = cur.fetchall()
        conn.commit()

        df = pd.DataFrame(rows, columns=["ts_minute", "pm25", "pm10", "temp", "hum"])
        for c in ("pm25", "pm10", "temp", "hum"):
            df[c] = pd.to_numeric(df[c], errors="coerce")

        ext_wx, wx_warn = fetch_recent_openmeteo_weather()
        if wx_warn:
            print("Cảnh báo:", wx_warn)

        now_utc = pd.Timestamp.now(tz="UTC")
        issued_at = now_utc.floor("h")
        out = []
        for name, bundles in all_bundles.items():
            res = predict_from_node_history(df, bundles, ext_wx)
            if not res["ok"]:
                print("Bỏ qua:", res["reason"])
                return 0
            origin = res["origin_utc"]
            age_min = (now_utc - origin).total_seconds() / 60
            if age_min > MAX_STALE_MIN:
                print(f"Bỏ qua: dữ liệu node cũ {age_min:.0f} phút (origin={origin}).")
                return 0
            for f in res["forecasts"]:
                aqi = f["aqi_pred"]
                out.append((
                    args.device, issued_at.to_pydatetime(), int(f["horizon_hours"]), name,
                    origin.to_pydatetime(), f["target_utc"].to_pydatetime(),
                    float(f["pm25_pred"]),
                    None if aqi is None else int(round(float(aqi))),
                    float(res["current_pm25"]),
                    int(res["valid_anchors"]),
                    res["weather_source"],
                ))
            print(f"Nguồn thời tiết: {res['weather_source']} | mốc hợp lệ: {res['valid_anchors']}/9")

        for r in out:
            print(f"{r[3]:>4} +{r[2]:>2}h -> {r[6]:.1f} ug/m3 (AQI {r[7]}) | {r[5]:%Y-%m-%d %H:%M} UTC")

        if args.dry_run:
            print("--dry-run: không ghi DB.")
            return 0

        with conn.cursor() as cur:
            execute_values(cur, INSERT_SQL, out)
        conn.commit()
        print(f"Đã ghi {len(out)} dòng (issued_at={issued_at}).")
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())