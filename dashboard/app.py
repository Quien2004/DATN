"""Streamlit air-quality monitoring & forecasting dashboard (read-only PostgreSQL).

Reads ONLY from PostgreSQL tables `agg_1min`, `aqi_hourly`, and `aqi_daily`
using credentials from `.env` (never prints DB_PASSWORD, never writes/alters/
deletes any table). Loads trained XGBoost models from `models/` and benchmark
metrics from `reports/metrics.csv`.

All timestamps are displayed in Vietnam time (`Asia/Ho_Chi_Minh`, `dd/mm/yyyy HH:MM:SS`).

Run locally (localhost only):
    streamlit run dashboard/app.py --server.address localhost
"""

from __future__ import annotations
import time

_t = time.perf_counter()

def mark(name):
    global _t
    now = time.perf_counter()
    print(f"[TIME] {name}: {now - _t:.2f}s", flush=True)
    _t = now

import os
import sys
from collections import Counter
from datetime import date, datetime, time as dt_time, timedelta, timezone
from pathlib import Path
from typing import Any, Optional
from zoneinfo import ZoneInfo

import pandas as pd
import plotly.graph_objects as go
import psycopg2
import streamlit as st
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from aqi import calc_pm25_aqi, get_aqi_category  # noqa: E402
from hourly_table import show_hourly_table  # noqa: E402
from forecast_snapshot import LATEST_ISSUE_SQL  # noqa: E402
from auto_sync import ensure_synced, show_sync_status  # noqa: E402
from predict import (  # noqa: E402
    PM25_ALERT_THRESHOLD,
    fetch_recent_openmeteo_weather,
    load_xgb_bundles,
    predict_from_node_history,
    run_what_if_simulation,
)

ENV_PATH = PROJECT_ROOT / ".env"
METRICS_CSV_PATH = PROJECT_ROOT / "reports" / "metrics.csv"

LOCAL_TZ_NAME = "Asia/Ho_Chi_Minh"
LOCAL_TZ = ZoneInfo(LOCAL_TZ_NAME)
DT_FMT = "%d/%m/%Y %H:%M:%S"
DATE_FMT = "%d/%m/%Y"

STALE_THRESHOLD_MINUTES = 5
GAP_THRESHOLD_MINUTES = 5
CACHE_TTL_SECONDS = 60
WEATHER_CACHE_TTL_SECONDS = 900

# Official US EPA AQI category colors, Vietnamese labels & health guidance
EPA_CATEGORIES: dict[str, dict[str, str]] = {
    "Good": {
        "vi": "Tốt",
        "bg": "#00E400",
        "fg": "#0B1120",
        "advice": "Không khí trong lành, phù hợp cho mọi hoạt động ngoài trời.",
    },
    "Moderate": {
        "vi": "Trung bình",
        "bg": "#FACC15",
        "fg": "#0B1120",
        "advice": "Chấp nhận được; nhóm cực kỳ nhạy cảm nên theo dõi nếu hoạt động lâu ngoài trời.",
    },
    "Unhealthy for Sensitive Groups": {
        "vi": "Kém",
        "bg": "#FB923C",
        "fg": "#0B1120",
        "advice": "Khuyến nghị: Nhóm nhạy cảm (trẻ em, người già, hô hấp) hạn chế hoạt động mạnh ngoài trời.",
    },
    "Unhealthy": {
        "vi": "Xấu",
        "bg": "#EF4444",
        "fg": "#FFFFFF",
        "advice": "Khuyến nghị: Hạn chế hoạt động mạnh ngoài trời; đeo khẩu trang lọc bụi mịn khi ra đường.",
    },
    "Very Unhealthy": {
        "vi": "Rất xấu",
        "bg": "#A855F7",
        "fg": "#FFFFFF",
        "advice": "Cảnh báo: Tránh hoạt động ngoài trời kéo dài; đóng cửa sổ và dùng máy lọc không khí.",
    },
    "Hazardous": {
        "vi": "Nguy hại",
        "bg": "#881337",
        "fg": "#FFFFFF",
        "advice": "Khẩn cấp: Ở trong nhà, tránh hoàn toàn các hoạt động thể chất ngoài trời.",
    },
}

# Subtle translucent US EPA bands tuned for dark background
PM25_EPA_BANDS = [
    (0.0, 9.0, "rgba(34, 197, 94, 0.10)", "Tốt (0–9.0)"),
    (9.0, 35.4, "rgba(250, 204, 21, 0.10)", "Trung bình (9.1–35.4)"),
    (35.4, 55.4, "rgba(251, 146, 60, 0.12)", "Kém (35.5–55.4)"),
    (55.4, 125.4, "rgba(239, 68, 68, 0.12)", "Xấu (55.5–125.4)"),
    (125.4, 225.4, "rgba(168, 85, 247, 0.12)", "Rất xấu (125.5–225.4)"),
    (225.4, 500.0, "rgba(136, 19, 55, 0.14)", "Nguy hại (>225.4)"),
]

AQI_EPA_BANDS = [
    (0.0, 50.0, "rgba(34, 197, 94, 0.10)", "Tốt (0–50)"),
    (50.0, 100.0, "rgba(250, 204, 21, 0.10)", "Trung bình (51–100)"),
    (100.0, 150.0, "rgba(251, 146, 60, 0.12)", "Kém (101–150)"),
    (150.0, 200.0, "rgba(239, 68, 68, 0.12)", "Xấu (151–200)"),
    (200.0, 300.0, "rgba(168, 85, 247, 0.12)", "Rất xấu (201–300)"),
    (300.0, 500.0, "rgba(136, 19, 55, 0.14)", "Nguy hại (301–500)"),
]

FLAG_DESCRIPTIONS: dict[str, str] = {
    "out_of_range": "Ngoài giới hạn vật lý (PM ngoài [0,999]; temp [-10,60]; hum [0,100])",
    "hum_above_range": "Độ ẩm > 90% (vượt dải DHT11, chỉ thông tin)",
    "pm_high_humidity": "Độ ẩm > 80% (cảnh báo sai số ẩm SDS011, chỉ thông tin)",
    "pm25_gt_pm10": "PM2.5 > PM10 + 1.0 µg/m³ (loại khỏi AQI)",
    "stuck": "Giá trị lặp cố định kéo dài (PM ≥ 30p hoặc DHT ≥ 180p)",
    "spike": "Đột biến PM2.5 > 5×MAD và > 15 µg/m³ (chỉ gắn cờ)",
    "gap_before": "Khoảng trống dữ liệu trước đó > 5 phút",
    "null_sensor": "Thiếu dữ liệu cảm biến trong phút",
}

DARK_LAYOUT_BASE = dict(
    template="plotly_dark",
    paper_bgcolor="rgba(0,0,0,0)",
    plot_bgcolor="rgba(15, 23, 42, 0.55)",
    font=dict(color="#E2E8F0", family="Inter, Segoe UI, sans-serif", size=12),
    hovermode="x unified",
)


def _inject_custom_css() -> None:
    st.markdown(
        """
        <style>
        .stApp {
            background-color: #0B1120;
            color: #E2E8F0;
        }
        [data-testid="stHeader"] {
            background-color: rgba(11, 17, 32, 0.85);
        }
        .block-container {
             padding-top: 3rem;
        }
        .aw-card {
            background: linear-gradient(180deg, #162032 0%, #111929 100%);
            border: 1px solid #25334D;
            border-radius: 12px;
            padding: 14px 16px;
            height: 100%;
        }
        .aw-card-title {
            font-size: 0.78rem;
            font-weight: 600;
            color: #94A3B8;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            margin-bottom: 6px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .aw-kpi-value {
            font-size: 1.75rem;
            font-weight: 700;
            color: #F8FAFC;
            line-height: 1.15;
        }
        .aw-kpi-unit {
            font-size: 0.95rem;
            font-weight: 500;
            color: #94A3B8;
            margin-left: 3px;
        }
        .aw-kpi-sub {
            font-size: 0.78rem;
            color: #94A3B8;
            margin-top: 6px;
        }
        .aw-pill {
            display: inline-block;
            padding: 2px 9px;
            border-radius: 999px;
            font-size: 0.75rem;
            font-weight: 600;
        }
        .aw-section-header {
            font-size: 0.86rem;
            font-weight: 700;
            color: #E2E8F0;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            margin-bottom: 6px;
        }
        .aw-badge-metric {
            display: inline-block;
            background: rgba(245, 158, 11, 0.12);
            border: 1px solid rgba(245, 158, 11, 0.35);
            color: #FBBF24;
            border-radius: 6px;
            padding: 3px 10px;
            font-size: 0.76rem;
            font-weight: 600;
        }
        .aw-model-box {
            background: #0F172A;
            border: 1px solid #25334D;
            border-radius: 10px;
            padding: 10px 12px;
        }
        .aw-model-box-active {
            border-color: #10B981;
            box-shadow: 0 0 0 1px rgba(16, 185, 129, 0.25);
        }
        .stTabs [data-baseweb="tab-list"] {
            gap: 6px;
        }
        .stTabs [data-baseweb="tab"] {
            background-color: #162032;
            border-radius: 8px 8px 0 0;
            padding: 6px 14px;
            color: #94A3B8;
        }
        .stTabs [aria-selected="true"] {
            background-color: #1E293B;
            color: #F8FAFC;
            border-bottom: 2px solid #38BDF8;
        }
        </style>
        """,
        unsafe_allow_html=True,
    )


# =============================================================================
# Read-only PostgreSQL & Cached Loaders
# =============================================================================
def _load_db_config(env_path: Path = ENV_PATH) -> dict[str, Any]:
    load_dotenv(dotenv_path=env_path)
    required = ("DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME")
    missing = [k for k in required if not os.getenv(k, "").strip()]
    if missing:
        raise ValueError(f"Thiếu biến môi trường trong .env: {', '.join(missing)}")
    return {
        "host": os.getenv("DB_HOST", "").strip(),
        "port": int(os.getenv("DB_PORT", "").strip()),
        "user": os.getenv("DB_USER", "").strip(),
        "password": os.getenv("DB_PASSWORD", ""),
        "dbname": os.getenv("DB_NAME", "").strip(),
        "default_device": os.getenv("DEVICE_ID", "").strip(),
    }


def _sanitize_error(exc: Exception, secret: str) -> str:
    msg = str(exc)
    if secret:
        msg = msg.replace(secret, "***")
    return msg


def _open_readonly_conn(cfg: dict[str, Any]) -> Any:
    conn = psycopg2.connect(
        host=cfg["host"],
        port=cfg["port"],
        dbname=cfg["dbname"],
        user=cfg["user"],
        password=cfg["password"],
        connect_timeout=5,
    )
    conn.set_session(readonly=True, autocommit=True)
    return conn


def _run_select_df(sql: str, params: tuple[Any, ...] = ()) -> tuple[pd.DataFrame, Optional[str]]:
    """Execute a read-only SELECT query and return (DataFrame, error_message)."""
    try:
        cfg = _load_db_config()
    except Exception as exc:
        return pd.DataFrame(), str(exc)

    secret = cfg["password"]
    conn = None
    try:
        conn = _open_readonly_conn(cfg)
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()
            cols = [desc[0] for desc in cur.description]
        return pd.DataFrame(rows, columns=cols), None
    except psycopg2.errors.UndefinedTable:
        return (
            pd.DataFrame(),
            "Chưa tìm thấy các bảng tổng hợp (`agg_1min`, `aqi_hourly`, `aqi_daily`). "
            "Hãy chạy `python src/qc.py` trước.",
        )
    except psycopg2.OperationalError as exc:
        return (
            pd.DataFrame(),
            f"Không kết nối được cơ sở dữ liệu: {_sanitize_error(exc, secret)}",
        )
    except Exception as exc:
        return (
            pd.DataFrame(),
            f"Không kết nối được cơ sở dữ liệu hoặc lỗi truy vấn: {_sanitize_error(exc, secret)}",
        )
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def latest_issue(device_id: str):
    frame, error = _run_select_df(LATEST_ISSUE_SQL, (device_id,))
    if error or frame.empty:
        return None
    row = frame.iloc[0]
    return row["issued_at"], row["origin_utc"]


@st.fragment(run_every=60)
def watch_forecast(device_id: str, current):
    """Refresh only for a newer complete publication, never on DB failure."""
    version = latest_issue(device_id)
    if version is not None and version > current:
        st.rerun()


@st.cache_data(ttl=CACHE_TTL_SECONDS, show_spinner=False)
def fetch_devices() -> tuple[list[str], Optional[str]]:
    sql = """
        SELECT DISTINCT device_id
        FROM (
            SELECT device_id FROM agg_1min
            UNION
            SELECT device_id FROM aqi_hourly
            UNION
            SELECT device_id FROM aqi_daily
        ) AS d
        ORDER BY device_id;
    """
    df, err = _run_select_df(sql)
    if err:
        return [], err
    if df.empty:
        return [], None
    return [str(x) for x in df["device_id"].dropna().tolist()], None


@st.cache_data(ttl=CACHE_TTL_SECONDS, show_spinner=False)
def fetch_latest_agg(device_id: str) -> tuple[pd.DataFrame, Optional[str]]:
    sql = """
        SELECT device_id, ts_minute, pm25, pm10, temp, hum, n_samples, flags
        FROM agg_1min
        WHERE device_id = %s
        ORDER BY ts_minute DESC
        LIMIT 1;
    """
    df, err = _run_select_df(sql, (device_id,))
    if not df.empty:
        df["ts_minute"] = pd.to_datetime(df["ts_minute"], utc=True)
    return df, err


@st.cache_data(ttl=CACHE_TTL_SECONDS, show_spinner=False)
def fetch_latest_aqi(device_id: str) -> tuple[pd.DataFrame, Optional[str]]:
    sql = """
        SELECT device_id, ts_hour, pm25_avg, pm10_avg, pm25_nowcast, pm10_nowcast,
               aqi_pm25, aqi_pm10, aqi, category, n_minutes_valid, is_complete
        FROM aqi_hourly
        WHERE device_id = %s AND aqi IS NOT NULL
        ORDER BY ts_hour DESC
        LIMIT 1;
    """
    df, err = _run_select_df(sql, (device_id,))
    if not df.empty:
        df["ts_hour"] = pd.to_datetime(df["ts_hour"], utc=True)
    return df, err


@st.cache_data(ttl=CACHE_TTL_SECONDS, show_spinner=False)
def fetch_agg_1min(
    device_id: str,
    start_utc_iso: str,
    end_utc_iso: str,
) -> tuple[pd.DataFrame, Optional[str]]:
    sql = """
        SELECT device_id, ts_minute, pm25, pm10, temp, hum, n_samples, flags
        FROM agg_1min
        WHERE device_id = %s AND ts_minute >= %s AND ts_minute <= %s
        ORDER BY ts_minute ASC;
    """
    df, err = _run_select_df(sql, (device_id, start_utc_iso, end_utc_iso))
    if not df.empty:
        df["ts_minute"] = pd.to_datetime(df["ts_minute"], utc=True)
        for col in ("pm25", "pm10", "temp", "hum"):
            df[col] = pd.to_numeric(df[col], errors="coerce")
    return df, err


@st.cache_data(ttl=CACHE_TTL_SECONDS, show_spinner=False)
def fetch_aqi_hourly(
    device_id: str,
    start_utc_iso: str,
    end_utc_iso: str,
) -> tuple[pd.DataFrame, Optional[str]]:
    sql = """
        SELECT device_id, ts_hour, pm25_avg, pm10_avg, pm25_nowcast, pm10_nowcast,
               aqi_pm25, aqi_pm10, aqi, category, n_minutes_valid, is_complete
        FROM aqi_hourly
        WHERE device_id = %s AND ts_hour >= %s AND ts_hour <= %s
        ORDER BY ts_hour ASC;
    """
    df, err = _run_select_df(sql, (device_id, start_utc_iso, end_utc_iso))
    if not df.empty:
        df["ts_hour"] = pd.to_datetime(df["ts_hour"], utc=True)
        df["is_complete"] = df["is_complete"].astype(bool)
    return df, err


@st.cache_data(ttl=CACHE_TTL_SECONDS, show_spinner=False)
def fetch_aqi_daily(
    device_id: str,
    start_date_local: str,
    end_date_local: str,
) -> tuple[pd.DataFrame, Optional[str]]:
    sql = """
        SELECT device_id, date_local, pm25_avg24, pm10_avg24,
               aqi_pm25, aqi_pm10, aqi, category, n_hours_valid
        FROM aqi_daily
        WHERE device_id = %s AND date_local >= %s AND date_local <= %s
        ORDER BY date_local DESC;
    """
    return _run_select_df(sql, (device_id, start_date_local, end_date_local))


@st.cache_resource(show_spinner=False)
def get_cached_xgb_bundles() -> dict[int, dict[str, Any]]:
    return load_xgb_bundles()


@st.cache_data(ttl=WEATHER_CACHE_TTL_SECONDS, show_spinner=False)
def get_cached_weather() -> tuple[pd.DataFrame, Optional[str]]:
    return fetch_recent_openmeteo_weather()


@st.cache_data(ttl=300, show_spinner=False)
def load_benchmark_metrics(path: Path = METRICS_CSV_PATH) -> pd.DataFrame:
    if not path.exists():
        return pd.DataFrame()
    return pd.read_csv(path)


# =============================================================================
# Pure Transformation & Chart Helpers (testable headlessly)
# =============================================================================
def to_vn_naive(ts_series: pd.Series) -> pd.Series:
    """Convert UTC timestamp Series to Asia/Ho_Chi_Minh wall-clock naive timestamps for Plotly."""
    return pd.to_datetime(ts_series, utc=True).dt.tz_convert(LOCAL_TZ_NAME).dt.tz_localize(None)


def fmt_vn_dt(ts: Any) -> str:
    if ts is None or pd.isna(ts):
        return "—"
    t = pd.Timestamp(ts)
    if t.tzinfo is None:
        t = t.tz_localize("UTC")
    return t.tz_convert(LOCAL_TZ_NAME).strftime(DT_FMT)


def fmt_vn_date(d: Any) -> str:
    if d is None or pd.isna(d):
        return "—"
    if isinstance(d, (datetime, date)):
        return d.strftime(DATE_FMT)
    return pd.Timestamp(d).strftime(DATE_FMT)


def choose_resample_rule(start_utc: datetime, end_utc: datetime) -> tuple[str, str]:
    """Select aggregation step by duration: <=6h -> 1min, <=48h -> 5min, >48h -> 1h."""
    hours = max(0.0, (end_utc - start_utc).total_seconds() / 3600.0)
    if hours <= 6.0:
        return "1min", "1 phút (agg_1min)"
    if hours <= 48.0:
        return "5min", "5 phút (trung bình)"
    return "1h", "1 giờ (trung bình)"


def resample_with_gaps(
    agg_df: pd.DataFrame,
    freq: str,
    start_utc: datetime,
    end_utc: datetime,
) -> pd.DataFrame:
    """Aggregate agg_1min by `freq` and reindex onto a regular grid so missing steps are NaN."""
    cols = ["ts_utc", "ts_vn", "pm25", "pm10", "temp", "hum"]
    if agg_df.empty:
        return pd.DataFrame(columns=cols)

    work = agg_df[["ts_minute", "pm25", "pm10", "temp", "hum"]].copy()
    work["ts_minute"] = pd.to_datetime(work["ts_minute"], utc=True)
    work = work.set_index("ts_minute").sort_index()

    if freq == "1min":
        grouped = work.groupby(level=0).mean(numeric_only=True)
    else:
        grouped = work.resample(freq).mean(numeric_only=True)

    grid_start = max(
        pd.Timestamp(start_utc).tz_convert("UTC").floor(freq),
        grouped.index.min().floor(freq),
    )
    grid_end = min(
        pd.Timestamp(end_utc).tz_convert("UTC").floor(freq),
        grouped.index.max().floor(freq),
    )
    if grid_end < grid_start:
        grid = grouped.index
    else:
        grid = pd.date_range(start=grid_start, end=grid_end, freq=freq, tz="UTC")

    reindexed = grouped.reindex(grid)
    reindexed.index.name = "ts_utc"
    out = reindexed.reset_index()
    out["ts_vn"] = to_vn_naive(out["ts_utc"])
    return out[cols]


def extract_gaps(
    agg_df: pd.DataFrame,
    start_utc: datetime,
    end_utc: datetime,
    now_utc: datetime,
    gap_threshold_min: int = GAP_THRESHOLD_MINUTES,
) -> tuple[list[tuple[pd.Timestamp, pd.Timestamp, float]], pd.DataFrame]:
    """Identify gaps > gap_threshold_min in the viewed window."""
    vrect_gaps: list[tuple[pd.Timestamp, pd.Timestamp, float]] = []
    gap_rows: list[dict[str, Any]] = []
    if agg_df.empty:
        return vrect_gaps, pd.DataFrame(
            columns=["Bắt đầu khoảng trống (UTC+7)", "Kết thúc khoảng trống (UTC+7)", "Độ dài (phút)"]
        )

    df = agg_df.sort_values("ts_minute").reset_index(drop=True)
    ts = pd.to_datetime(df["ts_minute"], utc=True)
    diffs_min = ts.diff().dt.total_seconds() / 60.0

    for idx in range(1, len(df)):
        dur = float(diffs_min.iloc[idx])
        if dur > gap_threshold_min:
            t_start = ts.iloc[idx - 1]
            t_end = ts.iloc[idx]
            s_vn = t_start.tz_convert(LOCAL_TZ_NAME).tz_localize(None)
            e_vn = t_end.tz_convert(LOCAL_TZ_NAME).tz_localize(None)
            vrect_gaps.append((s_vn, e_vn, dur))
            gap_rows.append(
                {
                    "Bắt đầu khoảng trống (UTC+7)": fmt_vn_dt(t_start),
                    "Kết thúc khoảng trống (UTC+7)": fmt_vn_dt(t_end),
                    "Độ dài (phút)": round(dur, 1),
                }
            )

    start_ts = pd.Timestamp(start_utc).tz_convert("UTC")
    eff_end_ts = min(pd.Timestamp(end_utc).tz_convert("UTC"), pd.Timestamp(now_utc).tz_convert("UTC"))

    lead_dur = (ts.iloc[0] - start_ts).total_seconds() / 60.0
    if lead_dur > gap_threshold_min:
        vrect_gaps.append(
            (
                start_ts.tz_convert(LOCAL_TZ_NAME).tz_localize(None),
                ts.iloc[0].tz_convert(LOCAL_TZ_NAME).tz_localize(None),
                lead_dur,
            )
        )

    trail_dur = (eff_end_ts - ts.iloc[-1]).total_seconds() / 60.0
    if trail_dur > gap_threshold_min:
        vrect_gaps.append(
            (
                ts.iloc[-1].tz_convert(LOCAL_TZ_NAME).tz_localize(None),
                eff_end_ts.tz_convert(LOCAL_TZ_NAME).tz_localize(None),
                trail_dur,
            )
        )

    gap_table = pd.DataFrame(
        gap_rows,
        columns=["Bắt đầu khoảng trống (UTC+7)", "Kết thúc khoảng trống (UTC+7)", "Độ dài (phút)"],
    )
    return vrect_gaps, gap_table


def _fmt_plotly_dt(ts: Any) -> str:
    return pd.Timestamp(ts).strftime("%Y-%m-%d %H:%M:%S")


def _dt_list(series: pd.Series) -> list[str]:
    return series.dt.strftime("%Y-%m-%d %H:%M:%S").tolist()


def _float_list(series: pd.Series) -> list[Optional[float]]:
    return [None if pd.isna(v) else float(v) for v in series]


def _add_gap_vrects(
    fig: go.Figure,
    vrect_gaps: list[tuple[pd.Timestamp, pd.Timestamp, float]],
) -> None:
    if not vrect_gaps:
        return
    shapes = tuple(
        dict(type="rect", xref="x", yref="paper",
             x0=_fmt_plotly_dt(x0), x1=_fmt_plotly_dt(x1), y0=0, y1=1,
             fillcolor="rgba(148, 163, 184, 0.16)",
             line=dict(width=0), layer="below")
        for x0, x1, _dur in vrect_gaps
    )
    fig.layout.shapes = fig.layout.shapes + shapes
    fig.add_trace(
        go.Scatter(
            x=[None], y=[None], mode="markers",
            marker=dict(symbol="square", size=10, color="rgba(148, 163, 184, 0.35)"),
            name="Mất dữ liệu (>5 phút)", showlegend=True, hoverinfo="skip",
        )
    )


def build_actual_vs_forecast_chart(
    resampled_df: pd.DataFrame,
    vrect_gaps: list[tuple[pd.Timestamp, pd.Timestamp, float]],
    forecast_res: dict[str, Any],
) -> go.Figure:
    """Main mockup-style chart: Real PM2.5 history transitioning into +3h/+6h/+24h forecast."""
    fig = go.Figure()

    vals_for_max: list[float] = []
    if not resampled_df.empty and resampled_df["pm25"].notna().any():
        vals_for_max.append(float(resampled_df["pm25"].max()))
    for fc in forecast_res.get("forecasts", []):
        vals_for_max.append(float(fc["pm25_pred"]))
    y_max = max(45.0, max(vals_for_max) * 1.25) if vals_for_max else 60.0

    # Actual measured PM2.5 line (cyan, connectgaps=False)
    if not resampled_df.empty:
        fig.add_trace(
            go.Scatter(
                x=_dt_list(resampled_df["ts_vn"]),
                y=_float_list(resampled_df["pm25"]),
                mode="lines",
                name="PM2.5 Thực tế (Node)",
                line=dict(color="#22D3EE", width=2.4),
                connectgaps=False,
                hovertemplate="<b>Thực tế</b>: %{y:.1f} µg/m³<br>%{x|%d/%m/%Y %H:%M:%S}<extra></extra>",
            )
        )

    # Forecast dashed amber line from origin to +3h, +6h, +24h
    if forecast_res.get("ok") and forecast_res.get("forecasts"):
        origin_utc = forecast_res["origin_utc"]
        origin_vn = origin_utc.tz_convert(LOCAL_TZ_NAME).tz_localize(None)
        fc_x = [_fmt_plotly_dt(origin_vn)]
        fc_y = [float(forecast_res["current_pm25"])]
        fc_text = ["Hiện tại"]

        for fc in forecast_res["forecasts"]:
            t_vn = fc["target_utc"].tz_convert(LOCAL_TZ_NAME).tz_localize(None)
            fc_x.append(_fmt_plotly_dt(t_vn))
            fc_y.append(float(fc["pm25_pred"]))
            fc_text.append(f"+{fc['horizon_hours']}h (AQI {fc['aqi_pred']})")

        fig.add_trace(
            go.Scatter(
                x=fc_x,
                y=fc_y,
                mode="lines+markers",
                name="PM2.5 Dự báo (XGBoost)",
                line=dict(color="#F59E0B", width=2.4, dash="dash"),
                marker=dict(color="#FBBF24", size=9, line=dict(color="#0B1120", width=1.5)),
                fill="tozeroy",
                fillcolor="rgba(245, 158, 11, 0.10)",
                text=fc_text,
                hovertemplate="<b>%{text}</b>: %{y:.1f} µg/m³<br>%{x|%d/%m/%Y %H:%M:%S}<extra></extra>",
            )
        )

        # Vertical marker at forecast origin ("Hiện tại")
        fig.add_vline(
            x=_fmt_plotly_dt(origin_vn),
            line_dash="dot",
            line_color="#38BDF8",
            line_width=1.4,
        )

    # Alert threshold 35 ug/m3
    fig.add_hline(
        y=PM25_ALERT_THRESHOLD,
        line_dash="dash",
        line_color="rgba(239, 68, 68, 0.55)",
        annotation_text="Ngưỡng cảnh báo 35 µg/m³",
        annotation_position="top left",
        annotation_font_color="#FCA5A5",
    )

    _add_gap_vrects(fig, vrect_gaps)

    fig.update_layout(
        **DARK_LAYOUT_BASE,
        xaxis_title="Thời gian (giờ Việt Nam, UTC+7)",
        yaxis_title="PM2.5 (µg/m³)",
        xaxis=dict(type="date", gridcolor="rgba(148, 163, 184, 0.10)"),
        yaxis=dict(range=[0, y_max], gridcolor="rgba(148, 163, 184, 0.10)"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=48, r=18, t=40, b=42),
        height=340,
    )
    fig.update_xaxes(tickformat="%d/%m %H:%M")
    return fig


def build_standards_comparison_chart(
    current_pm25: Optional[float],
    current_pm10: Optional[float],
    forecast_pm25: Optional[float],
    horizon_label: str,
) -> go.Figure:
    """Right-side grouped bar chart comparing real PM2.5 & PM10 against WHO 2021 / US EPA / QCVN."""
    fig = go.Figure()

    categories = ["PM2.5 (µg/m³)", "PM10 (µg/m³)"]
    now_vals = [
        None if current_pm25 is None else round(float(current_pm25), 1),
        None if current_pm10 is None else round(float(current_pm10), 1),
    ]
    who_vals = [15.0, 45.0]        # WHO 2021 24h guidelines
    qcvn_vals = [50.0, 100.0]      # QCVN 05:2023 24h limits

    fig.add_trace(
        go.Bar(
            x=categories,
            y=now_vals,
            name="Hiện tại (Node)",
            marker_color="#3B82F6",
            text=[f"{v:.1f}" if v is not None else "—" for v in now_vals],
            textposition="outside",
        )
    )

    if forecast_pm25 is not None:
        fc_vals = [round(float(forecast_pm25), 1), None]
        fig.add_trace(
            go.Bar(
                x=categories,
                y=fc_vals,
                name=f"Dự báo ({horizon_label})",
                marker_color="#F59E0B",
                text=[f"{v:.1f}" if v is not None else "" for v in fc_vals],
                textposition="outside",
            )
        )

    fig.add_trace(
        go.Bar(
            x=categories,
            y=who_vals,
            name="Ngưỡng WHO 2021 (24h)",
            marker_color="#10B981",
            opacity=0.75,
            text=["15", "45"],
            textposition="outside",
        )
    )
    fig.add_trace(
        go.Bar(
            x=categories,
            y=qcvn_vals,
            name="QCVN 05:2023 (24h)",
            marker_color="#64748B",
            opacity=0.75,
            text=["50", "100"],
            textposition="outside",
        )
    )

    fig.add_hline(
        y=35.4,
        line_dash="dot",
        line_color="rgba(251, 146, 60, 0.7)",
        annotation_text="US EPA Kém (PM2.5: 35.4)",
        annotation_position="top right",
        annotation_font_size=10,
        annotation_font_color="#FDBA74",
    )

    max_y = max([v for v in now_vals if v is not None] + ([forecast_pm25] if forecast_pm25 is not None else []) + qcvn_vals)
    fig.update_layout(
        **DARK_LAYOUT_BASE,
        barmode="group",
        yaxis_title="Nồng độ (µg/m³)",
        yaxis=dict(range=[0, max(115.0, float(max_y) * 1.18)], gridcolor="rgba(148, 163, 184, 0.10)"),
        xaxis=dict(gridcolor="rgba(148, 163, 184, 0.05)"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="center", x=0.5, font=dict(size=10)),
        margin=dict(l=46, r=14, t=55, b=36),
        height=340,
    )
    return fig


def build_pm_chart(
    resampled_df: pd.DataFrame,
    vrect_gaps: list[tuple[pd.Timestamp, pd.Timestamp, float]],
    step_label: str,
) -> go.Figure:
    """Chart: PM2.5 & PM10 over time with EPA PM2.5 background bands and connectgaps=False."""
    fig = go.Figure()

    max_pm = pd.concat([resampled_df["pm25"], resampled_df["pm10"]]).dropna().max()
    y_max = max(60.0, float(max_pm) * 1.15) if pd.notna(max_pm) else 60.0

    for y0, y1, color, _label in PM25_EPA_BANDS:
        if y0 >= y_max:
            break
        fig.add_hrect(
            y0=y0,
            y1=min(y1, y_max),
            fillcolor=color,
            line_width=0,
            layer="below",
        )

    x_vals = _dt_list(resampled_df["ts_vn"])
    fig.add_trace(
        go.Scatter(
            x=x_vals,
            y=_float_list(resampled_df["pm25"]),
            mode="lines",
            name="PM2.5 (µg/m³)",
            line=dict(color="#38BDF8", width=2.2),
            connectgaps=False,
            hovertemplate="<b>PM2.5</b>: %{y:.1f} µg/m³<br>%{x|%d/%m/%Y %H:%M:%S}<extra></extra>",
        )
    )
    fig.add_trace(
        go.Scatter(
            x=x_vals,
            y=_float_list(resampled_df["pm10"]),
            mode="lines",
            name="PM10 (µg/m³)",
            line=dict(color="#CBD5E1", width=1.6, dash="dot"),
            connectgaps=False,
            hovertemplate="<b>PM10</b>: %{y:.1f} µg/m³<br>%{x|%d/%m/%Y %H:%M:%S}<extra></extra>",
        )
    )

    _add_gap_vrects(fig, vrect_gaps)

    fig.update_layout(
        **DARK_LAYOUT_BASE,
        title=f"PM2.5 và PM10 theo thời gian — bước {step_label}",
        xaxis_title="Thời gian (giờ Việt Nam, UTC+7)",
        yaxis_title="Nồng độ (µg/m³)",
        xaxis=dict(type="date", gridcolor="rgba(148, 163, 184, 0.10)"),
        yaxis=dict(range=[0, y_max], gridcolor="rgba(148, 163, 184, 0.10)"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=48, r=18, t=58, b=42),
        height=340,
    )
    fig.update_xaxes(tickformat="%d/%m %H:%M")
    return fig


def build_temp_hum_chart(
    resampled_df: pd.DataFrame,
    vrect_gaps: list[tuple[pd.Timestamp, pd.Timestamp, float]],
    step_label: str,
) -> go.Figure:
    """Chart: Temperature & Humidity on a single Y-axis with connectgaps=False."""
    fig = go.Figure()

    x_vals = _dt_list(resampled_df["ts_vn"])
    fig.add_trace(
        go.Scatter(
            x=x_vals,
            y=_float_list(resampled_df["temp"]),
            mode="lines",
            name="Nhiệt độ (°C)",
            line=dict(color="#FB7185", width=2),
            connectgaps=False,
            hovertemplate="<b>Nhiệt độ</b>: %{y:.1f} °C<br>%{x|%d/%m/%Y %H:%M:%S}<extra></extra>",
        )
    )
    fig.add_trace(
        go.Scatter(
            x=x_vals,
            y=_float_list(resampled_df["hum"]),
            mode="lines",
            name="Độ ẩm (%)",
            line=dict(color="#38BDF8", width=2),
            connectgaps=False,
            hovertemplate="<b>Độ ẩm</b>: %{y:.0f}%<br>%{x|%d/%m/%Y %H:%M:%S}<extra></extra>",
        )
    )

    _add_gap_vrects(fig, vrect_gaps)

    fig.add_hline(
        y=80,
        line_dash="dash",
        line_color="rgba(56, 189, 248, 0.45)",
        annotation_text="80% RH (cảnh báo ẩm cao)",
        annotation_position="top right",
        annotation_font_color="#7DD3FC",
    )

    fig.update_layout(
        **DARK_LAYOUT_BASE,
        title=f"Nhiệt độ và Độ ẩm theo thời gian — bước {step_label}",
        xaxis_title="Thời gian (giờ Việt Nam, UTC+7)",
        yaxis_title="Nhiệt độ (°C) / Độ ẩm (%)",
        xaxis=dict(type="date", gridcolor="rgba(148, 163, 184, 0.10)"),
        yaxis=dict(range=[0, 105], gridcolor="rgba(148, 163, 184, 0.10)"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=48, r=18, t=58, b=42),
        height=340,
    )
    fig.update_xaxes(tickformat="%d/%m %H:%M")
    return fig


def build_hourly_aqi_chart(
    hourly_df: pd.DataFrame,
    vrect_gaps: list[tuple[pd.Timestamp, pd.Timestamp, float]],
    start_utc: datetime,
    end_utc: datetime,
) -> go.Figure:
    """Chart: Hourly AQI line+marker chart (only is_complete=True hours, connectgaps=False)."""
    fig = go.Figure()

    valid = hourly_df[hourly_df["is_complete"] & hourly_df["aqi"].notna()].copy()
    max_aqi = float(valid["aqi"].max()) if not valid.empty else 50.0
    y_max = max(60.0, min(500.0, max_aqi * 1.25))

    for y0, y1, color, _label in AQI_EPA_BANDS:
        if y0 >= y_max:
            break
        fig.add_hrect(
            y0=y0,
            y1=min(y1, y_max),
            fillcolor=color,
            line_width=0,
            layer="below",
        )

    if not valid.empty:
        valid["ts_hour"] = pd.to_datetime(valid["ts_hour"], utc=True)
        valid = valid.drop_duplicates(subset=["ts_hour"], keep="last").set_index("ts_hour").sort_index()
        grid = pd.date_range(start=valid.index.min(), end=valid.index.max(), freq="1h", tz="UTC")
        reindexed = valid.reindex(grid)
        reindexed.index.name = "ts_hour"
        reindexed = reindexed.reset_index()
        reindexed["ts_vn"] = to_vn_naive(reindexed["ts_hour"])

        colors = [
            EPA_CATEGORIES.get(str(cat), {"bg": "#94A3B8"})["bg"]
            if pd.notna(cat)
            else "#94A3B8"
            for cat in reindexed["category"]
        ]
        customdata = [
            [
                (
                    f"{EPA_CATEGORIES[str(cat)]['vi']} ({cat})"
                    if pd.notna(cat) and str(cat) in EPA_CATEGORIES
                    else "—"
                ),
                "—" if pd.isna(p25) else f"{float(p25):.1f}",
                "—" if pd.isna(p10) else f"{float(p10):.1f}",
                "—" if pd.isna(n_min) else f"{int(n_min)}",
            ]
            for cat, p25, p10, n_min in zip(
                reindexed["category"],
                reindexed["pm25_nowcast"],
                reindexed["pm10_nowcast"],
                reindexed["n_minutes_valid"],
            )
        ]
        fig.add_trace(
            go.Scatter(
                x=_dt_list(reindexed["ts_vn"]),
                y=_float_list(reindexed["aqi"]),
                mode="lines+markers",
                name="AQI giờ (NowCast)",
                line=dict(color="#E2E8F0", width=2),
                marker=dict(color=colors, size=9, line=dict(color="#0B1120", width=1.2)),
                connectgaps=False,
                customdata=customdata,
                hovertemplate=(
                    "<b>%{x|%d/%m/%Y %H:%M:%S}</b><br>"
                    "AQI: <b>%{y:.0f}</b> — %{customdata[0]}<br>"
                    "PM2.5 NowCast: %{customdata[1]} µg/m³<br>"
                    "PM10 NowCast: %{customdata[2]} µg/m³<br>"
                    "Phút hợp lệ: %{customdata[3]}/60<extra></extra>"
                ),
            )
        )

    _add_gap_vrects(fig, vrect_gaps)

    x_start = _fmt_plotly_dt(pd.Timestamp(start_utc).tz_convert(LOCAL_TZ_NAME).tz_localize(None))
    x_end = _fmt_plotly_dt(pd.Timestamp(end_utc).tz_convert(LOCAL_TZ_NAME).tz_localize(None))

    fig.update_layout(
        **DARK_LAYOUT_BASE,
        title="AQI theo giờ (NowCast US EPA 2024 — chỉ giờ đầy đủ ≥ 45 phút hợp lệ)",
        xaxis_title="Thời gian (giờ Việt Nam, UTC+7)",
        yaxis_title="AQI",
        xaxis=dict(type="date", range=[x_start, x_end], gridcolor="rgba(148, 163, 184, 0.10)"),
        yaxis=dict(range=[0, y_max], gridcolor="rgba(148, 163, 184, 0.10)"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=48, r=18, t=58, b=42),
        height=340,
    )
    fig.update_xaxes(tickformat="%d/%m %H:%M")
    return fig


def summarize_quality(
    agg_df: pd.DataFrame,
    start_utc: datetime,
    end_utc: datetime,
    now_utc: datetime,
) -> tuple[float, int, int, pd.DataFrame]:
    """Compute coverage percentage and flag counts over the selected window."""
    eff_end = min(end_utc, now_utc)
    expected_minutes = max(1, int((eff_end - start_utc).total_seconds() // 60) + 1)
    present_minutes = int(agg_df["ts_minute"].nunique()) if not agg_df.empty else 0
    coverage_pct = min(100.0, present_minutes / expected_minutes * 100.0)

    counts: Counter[str] = Counter()
    if not agg_df.empty and "flags" in agg_df.columns:
        for val in agg_df["flags"].dropna():
            for token in str(val).split(","):
                token = token.strip()
                if token:
                    counts[token] += 1

    flag_rows = []
    for fname, desc in FLAG_DESCRIPTIONS.items():
        cnt = counts.get(fname, 0)
        pct = (cnt / present_minutes * 100.0) if present_minutes > 0 else 0.0
        flag_rows.append(
            {
                "Loại cờ": fname,
                "Số phút": cnt,
                "Tỷ lệ (%)": round(pct, 2),
                "Ý nghĩa": desc,
            }
        )
    for fname, cnt in counts.items():
        if fname not in FLAG_DESCRIPTIONS:
            pct = (cnt / present_minutes * 100.0) if present_minutes > 0 else 0.0
            flag_rows.append(
                {
                    "Loại cờ": fname,
                    "Số phút": cnt,
                    "Tỷ lệ (%)": round(pct, 2),
                    "Ý nghĩa": "Cờ khác",
                }
            )

    return coverage_pct, present_minutes, expected_minutes, pd.DataFrame(flag_rows)


def format_daily_table(daily_df: pd.DataFrame) -> pd.DataFrame:
    if daily_df.empty:
        return pd.DataFrame()
    out = daily_df.copy()
    out["Ngày (UTC+7)"] = out["date_local"].apply(fmt_vn_date)
    out["PM2.5 TB 24h"] = out["pm25_avg24"].apply(
        lambda v: f"{v:.1f}" if pd.notna(v) else "—"
    )
    out["PM10 TB 24h"] = out["pm10_avg24"].apply(
        lambda v: f"{v:.1f}" if pd.notna(v) else "—"
    )
    out["AQI tổng"] = out["aqi"].apply(lambda v: f"{int(v)}" if pd.notna(v) else "—")
    out["Mức độ"] = out["category"].apply(
        lambda c: (
            f"{EPA_CATEGORIES[str(c)]['vi']} ({c})"
            if pd.notna(c) and str(c) in EPA_CATEGORIES
            else (str(c) if pd.notna(c) else "Thiếu (<18h)")
        )
    )
    out["Giờ hợp lệ"] = out["n_hours_valid"].astype(int).astype(str) + "/24"
    return out[["Ngày (UTC+7)", "AQI tổng", "PM2.5 TB 24h", "PM10 TB 24h", "Mức độ", "Giờ hợp lệ"]]


def format_forecast_table(forecast_res: dict[str, Any]) -> pd.DataFrame:
    if not forecast_res.get("ok") or not forecast_res.get("forecasts"):
        return pd.DataFrame()
    rows = []
    for fc in forecast_res["forecasts"]:
        cat = fc.get("category") or "—"
        vi_cat = EPA_CATEGORIES.get(str(cat), {"vi": str(cat)})["vi"]
        rows.append(
            {
                "Mốc": f"+{fc['horizon_hours']} giờ",
                "Thời điểm (UTC+7)": fmt_vn_dt(fc["target_utc"]),
                "AQI Dự báo": fc["aqi_pred"] if fc["aqi_pred"] is not None else "—",
                "PM2.5 (µg/m³)": f"{fc['pm25_pred']:.1f}",
                "Mức độ": f"{vi_cat} ({cat})",
                "Cảnh báo": "Vượt ≥35" if fc["is_alert"] else "Bình thường",
            }
        )
    return pd.DataFrame(rows)


def _render_metric_card(
    title: str,
    value_html: str,
    sub_html: str,
    badge_html: str = "",
) -> None:
    html = (
        '<div class="aw-card">'
        f'<div class="aw-card-title"><span>{title}</span>{badge_html}</div>'
        f'<div class="aw-kpi-value">{value_html}</div>'
        f'<div class="aw-kpi-sub">{sub_html}</div>'
        "</div>"
    )
    st.markdown(html, unsafe_allow_html=True)


# =============================================================================
# Streamlit UI Rendering
# =============================================================================
@st.fragment
def render_what_if(bundles, latest_pm25, latest_pm10, latest_temp, latest_hum, forecast_res):
    st.markdown(
        "<div class='aw-section-header'>MÔ PHỎNG DỰ ĐOÁN (WHAT-IF SIMULATION)</div>",
        unsafe_allow_html=True,
    )
    if not bundles:
        st.info("Không tìm thấy mô hình `models/xgb_h*.joblib` để mô phỏng.")
        return

    default_pm25 = round(float(latest_pm25 if latest_pm25 is not None else 15.0), 1)
    default_pm10 = round(float(latest_pm10 if latest_pm10 is not None else 25.0), 1)
    default_temp = round(float(latest_temp if latest_temp is not None else 27.0), 1)
    default_hum = int(round(float(latest_hum if latest_hum is not None else 80.0)))
    default_wind = round(
        float(forecast_res.get("weather_snapshot", {}).get("wind_speed_10m", 10.0)), 1
    )

    sc1, sc2 = st.columns(2)
    with sc1:
        sim_pm25 = st.slider("PM2.5 (µg/m³)", 0.0, 150.0, min(150.0, default_pm25), 0.5)
        sim_hum = st.slider("Độ ẩm (%)", 20, 100, max(20, min(100, default_hum)), 1)
    with sc2:
        sim_temp = st.slider("Nhiệt độ (°C)", 10.0, 45.0, max(10.0, min(45.0, default_temp)), 0.5)
        sim_wind = st.slider("Tốc độ gió (km/h)", 0.0, 50.0, max(0.0, min(50.0, default_wind)), 0.5)
    sim_pm10 = st.slider(
        "PM10 (µg/m³)", 0.0, 250.0, min(250.0, max(sim_pm25, default_pm10)), 0.5
    )

    sim_results = run_what_if_simulation(
        bundles=bundles,
        pm25_now=sim_pm25,
        pm10_now=sim_pm10,
        temp_now=sim_temp,
        hum_now=sim_hum,
        wind_speed_now=sim_wind,
        base_feature_row=forecast_res.get("feature_row"),
        origin_utc=forecast_res.get("origin_utc"),
    )
    if not sim_results:
        return

    sim_cols = st.columns(len(sim_results))
    for scol, res in zip(sim_cols, sim_results):
        cat = str(res.get("category") or "—")
        c_info = EPA_CATEGORIES.get(cat, {"vi": cat, "bg": "#64748B", "fg": "#FFFFFF"})
        with scol:
            st.markdown(
                f"""
                <div class="aw-model-box" style="text-align:center;">
                    <div style="font-size:0.72rem;color:#94A3B8;">+{res['horizon_hours']}h</div>
                    <div style="font-size:1.15rem;font-weight:800;color:#F8FAFC;">
                        {res['pm25_pred']:.1f} <span style="font-size:0.72rem;color:#94A3B8;">µg/m³</span>
                    </div>
                    <span class="aw-pill" style="background:{c_info['bg']};color:{c_info['fg']};font-size:0.7rem;">
                        AQI {res['aqi_pred']} ({c_info['vi']})
                    </span>
                </div>
                """,
                unsafe_allow_html=True,
            )
def render_app() -> None:
    st.set_page_config(
        page_title="AIRWATCH ĐÀ NẴNG — Giám sát & Dự báo Chất lượng Không khí",
        layout="wide",
        initial_sidebar_state="collapsed",
    )
    _inject_custom_css()
    ensure_synced()
    show_sync_status()

    now_utc = datetime.now(timezone.utc).replace(microsecond=0)
    now_vn = now_utc.astimezone(LOCAL_TZ)

    # Load benchmark metrics & XGBoost models
    metrics_df = load_benchmark_metrics()
    bundles = get_cached_xgb_bundles()

    # Check DB devices first
    devices, dev_err = fetch_devices()
    if dev_err:
        st.error(dev_err)
        st.stop()

    if not devices:
        st.info(
            "Chưa có dữ liệu trong các bảng `agg_1min`, `aqi_hourly`, `aqi_daily`. "
            "Hãy chạy `logger/serial_logger.py` và `src/qc.py` để nạp dữ liệu."
        )
        st.stop()

    # Top Header Bar (matching mockup layout)
    h_left, h_ctrl1, h_ctrl2, h_ctrl3, h_status, h_btn = st.columns([2.4, 1.1, 1.0, 1.1, 1.35, 0.55])

    with h_left:
        st.markdown(
            """
            <div style="display:flex;align-items:center;gap:12px;padding-top:2px;">
                <div style="background:linear-gradient(135deg,#10B981,#06B6D4);width:38px;height:38px;
                            border-radius:10px;display:flex;align-items:center;justify-content:center;
                            font-weight:800;color:#0B1120;font-size:1.1rem;">AQ</div>
                <div>
                    <div style="font-size:1.15rem;font-weight:800;color:#F8FAFC;letter-spacing:0.03em;">
                        AIRWATCH ĐÀ NẴNG
                    </div>
                    <div style="font-size:0.76rem;color:#94A3B8;">
                        Hệ thống Giám sát & Dự báo Chất lượng Không khí • ĐATN CNTT
                    </div>
                </div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    default_dev = os.getenv("DEVICE_ID", "").strip()
    default_idx = devices.index(default_dev) if default_dev in devices else 0

    with h_ctrl1:
        selected_device = st.selectbox(
            "Trạm đo",
            devices,
            index=default_idx,
            label_visibility="collapsed",
            format_func=lambda d: f"Trạm: {d} (Thanh Khê)",
        )

    with h_ctrl2:
        range_choice = st.selectbox(
            "Khoảng xem",
            ["6 giờ", "24 giờ", "7 ngày", "30 ngày", "Tùy chọn"],
            index=1,
            label_visibility="collapsed",
        )

    with h_ctrl3:
        selected_horizon = st.selectbox(
            "Mốc dự báo",
            [3, 6, 24],
            index=0,
            label_visibility="collapsed",
            format_func=lambda h: f"Dự báo +{h}h tới",
        )

    # Compute requested time window
    if range_choice == "6 giờ":
        end_utc = now_utc
        start_utc = now_utc - timedelta(hours=6)
    elif range_choice == "24 giờ":
        end_utc = now_utc
        start_utc = now_utc - timedelta(hours=24)
    elif range_choice == "7 ngày":
        end_utc = now_utc
        start_utc = now_utc - timedelta(days=7)
    elif range_choice == "30 ngày":
        end_utc = now_utc
        start_utc = now_utc - timedelta(days=30)
    else:
        default_start_d = (now_vn - timedelta(days=1)).date()
        default_end_d = now_vn.date()
        dc1, dc2, dc3, dc4 = st.columns(4)
        with dc1:
            start_d = st.date_input("Từ ngày", value=default_start_d)
        with dc2:
            start_t = st.time_input("Từ giờ", value=dt_time(0, 0))
        with dc3:
            end_d = st.date_input("Đến ngày", value=default_end_d)
        with dc4:
            end_t = st.time_input("Đến giờ", value=dt_time(23, 59))
        start_vn = datetime.combine(start_d, start_t, tzinfo=LOCAL_TZ)
        end_vn = datetime.combine(end_d, end_t, tzinfo=LOCAL_TZ)
        if end_vn <= start_vn:
            st.warning("Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu.")
            st.stop()
        start_utc = start_vn.astimezone(timezone.utc)
        end_utc = end_vn.astimezone(timezone.utc)

    freq, step_label = choose_resample_rule(start_utc, end_utc)

    # Fetch DB data (read-only, cached 60s)
    # Legacy installations may not have the published 24-hour feed yet.
    publication = latest_issue(selected_device)
    if publication is not None:
        watch_forecast(selected_device, publication)
    latest_agg_df, err1 = fetch_latest_agg(selected_device)
    latest_aqi_df, err2 = fetch_latest_aqi(selected_device)
    agg_df, err3 = fetch_agg_1min(selected_device, start_utc.isoformat(), end_utc.isoformat())
    hourly_df, err4 = fetch_aqi_hourly(selected_device, start_utc.isoformat(), end_utc.isoformat())

    # Always fetch last 27h of agg_1min for XGBoost lag features regardless of viewed range
    fc_hist_start = (now_utc - timedelta(hours=27)).isoformat()
    fc_hist_df, err_fc_hist = fetch_agg_1min(selected_device, fc_hist_start, now_utc.isoformat())

    start_local_date = start_utc.astimezone(LOCAL_TZ).date().isoformat()
    end_local_date = end_utc.astimezone(LOCAL_TZ).date().isoformat()
    daily_df, err5 = fetch_aqi_daily(selected_device, start_local_date, end_local_date)

    for err in (err1, err2, err3, err4, err5, err_fc_hist):
        if err:
            st.error(err)
            st.stop()

    latest_row = latest_agg_df.iloc[0] if not latest_agg_df.empty else None
    latest_ts = (
        pd.Timestamp(latest_row["ts_minute"]).tz_convert("UTC")
        if latest_row is not None
        else None
    )
    age_min = (
        (now_utc - latest_ts.to_pydatetime()).total_seconds() / 60.0
        if latest_ts is not None
        else None
    )
    is_live = age_min is not None and age_min <= STALE_THRESHOLD_MINUTES

    # Real model metrics badge for selected horizon
    xgb_row = pd.DataFrame()
    if not metrics_df.empty:
        xgb_row = metrics_df[
            (metrics_df["horizon_hours"] == selected_horizon) & (metrics_df["model"] == "xgboost")
        ]
    r2_badge = f"R² = {float(xgb_row['r2'].iloc[0]):.2f}" if not xgb_row.empty else "XGBoost"

    with h_status:
        status_color = "#10B981" if is_live else "#F59E0B"
        status_text = "Live" if is_live else (f"Trễ {age_min:.0f}p" if age_min is not None else "Trống")
        time_str = fmt_vn_dt(latest_ts) if latest_ts is not None else "—"
        st.markdown(
            f"""
            <div style="text-align:right;padding-top:2px;">
                <span class="aw-pill" style="background:rgba(16,185,129,0.14);color:#34D399;border:1px solid rgba(16,185,129,0.35);">
                    XGBoost ({r2_badge})
                </span>
                <div style="font-size:0.76rem;color:#CBD5E1;margin-top:4px;">
                    {time_str} &nbsp;
                    <span style="color:{status_color};font-weight:700;">● {status_text}</span>
                </div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    with h_btn:
        if st.button("Làm mới", use_container_width=True):
            st.cache_data.clear()
            st.rerun()


    # Run XGBoost forecast inference
    ext_wx_df, wx_warn = get_cached_weather()
    forecast_res = predict_from_node_history(fc_hist_df, bundles, ext_wx_df=ext_wx_df)
    fc_by_h = {fc["horizon_hours"]: fc for fc in forecast_res.get("forecasts", [])}
    selected_fc = fc_by_h.get(selected_horizon)

    # =========================================================================
    # ROW 1: Big Current & Forecast AQI Card + 6 Real Parameter Cards
    # =========================================================================
    col_big_aqi, col_grid = st.columns([1.25, 2.35], gap="medium")

    with col_big_aqi:
        if not latest_aqi_df.empty:
            aqi_row = latest_aqi_df.iloc[0]
            aqi_val = int(aqi_row["aqi"])
            cat_en = str(aqi_row["category"])
            cat_info = EPA_CATEGORIES.get(
                cat_en, {"vi": cat_en, "bg": "#94A3B8", "fg": "#0B1120", "advice": ""}
            )
            aqi_time_str = fmt_vn_dt(aqi_row["ts_hour"])
        else:
            aqi_val = None
            cat_en = "—"
            cat_info = {
                "vi": "Chưa đủ giờ",
                "bg": "#475569",
                "fg": "#F8FAFC",
                "advice": "Cần ít nhất 1 giờ đạt ≥ 45 phút hợp lệ và đủ NowCast để tính AQI.",
            }
            aqi_time_str = "—"

        fc_line = "Chưa đủ dữ liệu dự báo"
        fc_alert_banner = ""
        if selected_fc is not None:
            fc_aqi_s = selected_fc["aqi_pred"] if selected_fc["aqi_pred"] is not None else "—"
            arrow = "▲" if (aqi_val is not None and selected_fc["aqi_pred"] is not None and selected_fc["aqi_pred"] > aqi_val) else "▼"
            fc_color = "#F87171" if selected_fc["is_alert"] else "#FBBF24"
            fc_line = (
                f"+{selected_horizon}h Dự báo: <b style='color:{fc_color};'>AQI {fc_aqi_s}</b> "
                f"({selected_fc['pm25_pred']:.1f} µg/m³) <span style='color:{fc_color};'>{arrow}</span>"
            )
            if selected_fc["is_alert"]:
                fc_alert_banner = (
                    f"Cảnh báo: Dự báo +{selected_horizon}h vượt ngưỡng 35 µg/m³ ({selected_fc['pm25_pred']:.1f} µg/m³)."
                )

        advice_text = fc_alert_banner or cat_info["advice"]
        advice_border = "#EF4444" if fc_alert_banner else "rgba(245, 158, 11, 0.35)"
        advice_bg = "rgba(239, 68, 68, 0.12)" if fc_alert_banner else "rgba(245, 158, 11, 0.08)"
        advice_fg = "#FCA5A5" if fc_alert_banner else "#FCD34D"

        aqi_num_display = str(aqi_val) if aqi_val is not None else "—"
        st.markdown(
            f"""
            <div class="aw-card" style="background:linear-gradient(145deg,#1D2537 0%,#131B2B 100%);
                                        border-color:rgba(245,158,11,0.35);display:flex;flex-direction:column;justify-content:space-between;">
                <div>
                    <div class="aw-card-title">
                        <span>CHỈ SỐ AQI HIỆN TẠI & DỰ BÁO (US EPA 2024)</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:14px;margin:8px 0;">
                        <div style="font-size:3.2rem;font-weight:800;color:{cat_info['bg']};line-height:1;">
                            {aqi_num_display}
                        </div>
                        <div>
                            <span class="aw-pill" style="background:{cat_info['bg']};color:{cat_info['fg']};font-size:0.86rem;padding:4px 12px;">
                                {cat_info['vi'].upper()} ({cat_en})
                            </span>
                            <div style="font-size:0.75rem;color:#94A3B8;margin-top:5px;">
                                Giờ NowCast gần nhất: {aqi_time_str}
                            </div>
                        </div>
                    </div>
                    <div style="font-size:0.86rem;color:#CBD5E1;margin-top:6px;">
                        {fc_line}
                    </div>
                </div>
                <div style="margin-top:14px;padding:10px 12px;border-radius:8px;
                            background:{advice_bg};border:1px solid {advice_border};
                            color:{advice_fg};font-size:0.82rem;">
                    ⚠ {advice_text}
                </div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    # Prepare 6 real cards on the right (2 rows x 3 cols)
    coverage_pct, present_min, expected_min, flag_df = summarize_quality(
        agg_df, start_utc, end_utc, now_utc
    )
    vrect_gaps, gap_table = extract_gaps(agg_df, start_utc, end_utc, now_utc)
    resampled_df = resample_with_gaps(agg_df, freq, start_utc, end_utc)

    latest_pm25 = float(latest_row["pm25"]) if (latest_row is not None and pd.notna(latest_row["pm25"])) else None
    latest_pm10 = float(latest_row["pm10"]) if (latest_row is not None and pd.notna(latest_row["pm10"])) else None
    latest_temp = float(latest_row["temp"]) if (latest_row is not None and pd.notna(latest_row["temp"])) else None
    latest_hum = float(latest_row["hum"]) if (latest_row is not None and pd.notna(latest_row["hum"])) else None

    with col_grid:
        r1c1, r1c2, r1c3 = st.columns(3, gap="small")
        with r1c1:
            pm25_html = f"{latest_pm25:.1f}<span class='aw-kpi-unit'>µg/m³</span>" if latest_pm25 is not None else "—"
            if selected_fc is not None:
                delta_str = f"Dự báo +{selected_horizon}h: <b>{selected_fc['pm25_pred']:.1f} µg/m³</b>"
            else:
                delta_str = "Ngưỡng WHO 24h: &lt; 15 µg/m³"
            pm25_badge = (
                "<span class='aw-pill' style='background:rgba(239,68,68,0.18);color:#FCA5A5;'>Cao</span>"
                if (latest_pm25 is not None and latest_pm25 >= 35.0)
                else "<span class='aw-pill' style='background:rgba(16,185,129,0.16);color:#34D399;'>SDS011</span>"
            )
            _render_metric_card("PM2.5 MỚI NHẤT", pm25_html, delta_str, pm25_badge)

        with r1c2:
            pm10_html = f"{latest_pm10:.1f}<span class='aw-kpi-unit'>µg/m³</span>" if latest_pm10 is not None else "—"
            pm10_avg_str = (
                f"TB khoảng chọn: {agg_df['pm10'].mean():.1f} µg/m³"
                if (not agg_df.empty and agg_df["pm10"].notna().any())
                else "Ngưỡng WHO 24h: &lt; 45 µg/m³"
            )
            _render_metric_card("PM10 MỚI NHẤT", pm10_html, pm10_avg_str)

        with r1c3:
            if not daily_df.empty and pd.notna(daily_df["aqi"].iloc[0]):
                d_row = daily_df.iloc[0]
                d_aqi = int(d_row["aqi"])
                d_cat = str(d_row["category"])
                d_info = EPA_CATEGORIES.get(d_cat, {"vi": d_cat, "bg": "#94A3B8", "fg": "#0B1120"})
                d_val_html = f"{d_aqi}<span class='aw-kpi-unit'>{d_info['vi']}</span>"
                d_sub = f"Ngày {fmt_vn_date(d_row['date_local'])} ({int(d_row['n_hours_valid'])}/24h)"
                d_badge = f"<span class='aw-pill' style='background:{d_info['bg']};color:{d_info['fg']};'>24h</span>"
            else:
                d_val_html = "—"
                d_sub = (
                    f"Hôm nay mới đủ {int(daily_df['n_hours_valid'].iloc[0])}/18h hợp lệ"
                    if not daily_df.empty
                    else "Cần ≥ 18 giờ hợp lệ (UTC+7)"
                )
                d_badge = ""
            _render_metric_card("AQI NGÀY (UTC+7)", d_val_html, d_sub, d_badge)

        st.markdown("<div style='height:8px'></div>", unsafe_allow_html=True)
        r2c1, r2c2, r2c3 = st.columns(3, gap="small")
        with r2c1:
            t_html = f"{latest_temp:.1f}<span class='aw-kpi-unit'>°C</span>" if latest_temp is not None else "—"
            if not agg_df.empty and agg_df["temp"].notna().any():
                t_sub = f"Min {agg_df['temp'].min():.1f}°C • Max {agg_df['temp'].max():.1f}°C"
            else:
                t_sub = "Cảm biến DHT11"
            _render_metric_card("NHIỆT ĐỘ", t_html, t_sub)

        with r2c2:
            h_html = f"{latest_hum:.0f}<span class='aw-kpi-unit'>%</span>" if latest_hum is not None else "—"
            if latest_hum is not None and latest_hum > 80.0:
                h_badge = "<span class='aw-pill' style='background:rgba(245,158,11,0.18);color:#FCD34D;'>Ẩm cao</span>"
                h_sub = "Độ ẩm &gt; 80%: SDS011 có thể đọc cao hơn"
            else:
                h_badge = "<span class='aw-pill' style='background:rgba(56,189,248,0.16);color:#7DD3FC;'>Bình thường</span>"
                h_sub = "Ảnh hưởng tán xạ ẩm ở mức thấp"
            _render_metric_card("ĐỘ ẨM", h_html, h_sub, h_badge)

        with r2c3:
            qc_html = f"{coverage_pct:.1f}<span class='aw-kpi-unit'>%</span>"
            qc_sub = f"{present_min:,}/{expected_min:,} phút • {len(gap_table)} khoảng trống (&gt;5p)"
            qc_badge = (
                "<span class='aw-pill' style='background:rgba(16,185,129,0.16);color:#34D399;'>Tốt</span>"
                if coverage_pct >= 90.0
                else "<span class='aw-pill' style='background:rgba(245,158,11,0.18);color:#FCD34D;'>Thiếu</span>"
            )
            _render_metric_card("ĐỘ PHỦ DỮ LIỆU (QC)", qc_html, qc_sub, qc_badge)

    st.markdown("<div style='height:12px'></div>", unsafe_allow_html=True)

    # =========================================================================
    # ROW 2: Left Main Chart (with Tabs) + Right Standards Bar Comparison
    # =========================================================================
    c_main, c_std = st.columns([1.8, 1.0], gap="medium")

    with c_main:
        badge_text = (
            f"XGBoost +{selected_horizon}h • RMSE: {float(xgb_row['rmse'].iloc[0]):.2f} | "
            f"MAE: {float(xgb_row['mae'].iloc[0]):.2f} | R²: {float(xgb_row['r2'].iloc[0]):.2f}"
            if not xgb_row.empty
            else f"Bước gộp: {step_label}"
        )
        m_hdr1, m_hdr2 = st.columns([1.5, 1.3])
        with m_hdr1:
            st.markdown(
                f"<div class='aw-section-header'>SO SÁNH THỰC TẾ vs DỰ BÁO & DIỄN BIẾN ({range_choice.upper()})</div>",
                unsafe_allow_html=True,
            )
        with m_hdr2:
            st.markdown(
                f"<div style='text-align:right;'><span class='aw-badge-metric'>{badge_text}</span></div>",
                unsafe_allow_html=True,
            )

        tab_fc, tab_pm, tab_th, tab_aqi = st.tabs(
            ["Thực tế vs Dự báo", "PM2.5 & PM10 (Nền EPA)", "Nhiệt độ & Độ ẩm", "AQI theo giờ (NowCast)"]
        )

        with tab_fc:
            if resampled_df.empty and not forecast_res.get("ok"):
                st.info("Chưa có dữ liệu PM2.5 trong khoảng thời gian đã chọn.")
            else:
                st.plotly_chart(
                    build_actual_vs_forecast_chart(resampled_df, vrect_gaps, forecast_res),
                    use_container_width=True,
                )
                if forecast_res.get("ok"):
                    st.caption(
                        f"Đầu vào dự báo: {forecast_res['valid_anchors']}/{forecast_res['total_anchors']} mốc 3 giờ trong 24h gần nhất • "
                        f"Nguồn thời tiết: {forecast_res['weather_source']}"
                        + (f" ({wx_warn})" if wx_warn else "")
                    )

        with tab_pm:
            if resampled_df.empty or (resampled_df["pm25"].isna().all() and resampled_df["pm10"].isna().all()):
                st.info("Không có dữ liệu PM2.5/PM10 trong khoảng thời gian đã chọn.")
            else:
                st.plotly_chart(
                    build_pm_chart(resampled_df, vrect_gaps, step_label),
                    use_container_width=True,
                )

        with tab_th:
            if resampled_df.empty or (resampled_df["temp"].isna().all() and resampled_df["hum"].isna().all()):
                st.info("Không có dữ liệu nhiệt độ/độ ẩm trong khoảng thời gian đã chọn.")
            else:
                st.plotly_chart(
                    build_temp_hum_chart(resampled_df, vrect_gaps, step_label),
                    use_container_width=True,
                )

        with tab_aqi:
            complete_hourly = (
                hourly_df[hourly_df["is_complete"] & hourly_df["aqi"].notna()]
                if not hourly_df.empty
                else pd.DataFrame()
            )
            if complete_hourly.empty:
                st.info(
                    "Chưa có giờ nào đạt đủ điều kiện tính AQI theo giờ (`is_complete = true` ≥ 45 phút hợp lệ)."
                )
            else:
                st.plotly_chart(
                    build_hourly_aqi_chart(hourly_df, vrect_gaps, start_utc, end_utc),
                    use_container_width=True,
                )

    with c_std:
        st.markdown(
            "<div class='aw-section-header'>SO SÁNH NỒNG ĐỘ VỚI TIÊU CHUẨN WHO / QCVN</div>",
            unsafe_allow_html=True,
        )
        fc_pm25_val = float(selected_fc["pm25_pred"]) if selected_fc is not None else None
        st.plotly_chart(
            build_standards_comparison_chart(
                latest_pm25, latest_pm10, fc_pm25_val, f"+{selected_horizon}h"
            ),
            use_container_width=True,
        )
        st.caption("Chỉ so sánh 2 thông số thực đo của node (PM2.5 & PM10) với ngưỡng 24h WHO 2021 và QCVN 05:2023.")

    st.markdown("<div style='height:8px'></div>", unsafe_allow_html=True)

    # =========================================================================
    # ROW 3: What-If Simulation | Forecast & Daily Tables | Model Comparison
    # =========================================================================
    b_sim, b_tbl, b_mod = st.columns([1.05, 1.15, 1.0], gap="medium")

    with b_sim:
        render_what_if(bundles, latest_pm25, latest_pm10, latest_temp, latest_hum, forecast_res)

    with b_tbl:
        st.markdown(
            "<div class='aw-section-header'>BẢNG DỰ BÁO & AQI THEO NGÀY</div>",
            unsafe_allow_html=True,
        )
        t_fc_tbl, t_day_tbl = st.tabs(["Dự báo (+3h, +6h, +24h)", "AQI theo ngày (UTC+7)"])
        with t_fc_tbl:
            fc_df = format_forecast_table(forecast_res)
            if fc_df.empty:
                st.info("Chưa có kết quả dự báo.")
            else:
                st.dataframe(fc_df, use_container_width=True, hide_index=True)
        with t_day_tbl:
            daily_display = format_daily_table(daily_df)
            if daily_display.empty:
                st.info("Chưa có dữ liệu AQI theo ngày trong khoảng đã chọn.")
            else:
                st.dataframe(daily_display, use_container_width=True, hide_index=True)

    with b_mod:
        st.markdown(
            "<div class='aw-section-header'>ĐÁNH GIÁ & SO SÁNH MÔ HÌNH (THỰC TẾ)</div>",
            unsafe_allow_html=True,
        )
        if metrics_df.empty:
            st.info("Chưa tìm thấy file `reports/metrics.csv`. Hãy chạy `python src/train.py`.")
        else:
            mt3, mt6, mt24 = st.tabs(["Mốc +3h", "Mốc +6h", "Mốc +24h"])
            for tab_obj, h_val in ((mt3, 3), (mt6, 6), (mt24, 24)):
                with tab_obj:
                    sub = metrics_df[metrics_df["horizon_hours"] == h_val].copy()
                    # Show 4 main models in clean boxes
                    show_models = [
                        ("xgboost", "XGBoost", True),
                        ("random_forest", "Random Forest", False),
                        ("persistence", "Persistence", False),
                        ("seasonal_naive", "Seasonal Naive", False),
                    ]
                    mc1, mc2 = st.columns(2)
                    for idx, (m_key, m_label, highlight) in enumerate(show_models):
                        mrow = sub[sub["model"] == m_key]
                        if mrow.empty:
                            continue
                        r = mrow.iloc[0]
                        cls = "aw-model-box aw-model-box-active" if highlight else "aw-model-box"
                        target_col = mc1 if idx % 2 == 0 else mc2
                        with target_col:
                            st.markdown(
                                f"""
                                <div class="{cls}" style="margin-bottom:8px;">
                                    <div style="font-size:0.78rem;font-weight:700;color:#E2E8F0;">{m_label}</div>
                                    <div style="font-size:1.1rem;font-weight:800;color:#34D399;">
                                        MAE {float(r['mae']):.2f} <span style="font-size:0.75rem;color:#94A3B8;">µg/m³</span>
                                    </div>
                                    <div style="font-size:0.73rem;color:#94A3B8;">
                                        RMSE {float(r['rmse']):.2f} • R² {float(r['r2']):.2f} • Skill {float(r['skill'])*100:+.1f}%
                                    </div>
                                </div>
                                """,
                                unsafe_allow_html=True,
                            )

    st.markdown("<div style='height:8px'></div>", unsafe_allow_html=True)

    show_hourly_table(_run_select_df, selected_device)

    # =========================================================================
    # Data Quality Details (Collapsible)
    # =========================================================================
    with st.expander("Chi tiết Chất lượng dữ liệu (QC: cờ bất thường & khoảng trống > 5 phút)", expanded=False):
        qc_left, qc_right = st.columns([1.2, 1.0])
        with qc_left:
            st.markdown("**Thống kê cờ bất thường (`agg_1min.flags`)**")
            st.dataframe(flag_df, use_container_width=True, hide_index=True)
        with qc_right:
            st.markdown("**Danh sách khoảng trống dữ liệu (`gap_before` > 5 phút)**")
            if gap_table.empty:
                st.success("Không phát hiện khoảng trống dữ liệu dài hơn 5 phút trong khoảng đã chọn.")
            else:
                st.dataframe(gap_table, use_container_width=True, hide_index=True)

    # =========================================================================
    # Footer
    # =========================================================================
    st.caption(
        "AQI tính theo chuẩn US EPA 2024 từ cảm biến SDS011 giá rẻ, chỉ mang tính tham khảo. "
        "Cảm biến có thể đọc cao hơn khi độ ẩm cao. Mô hình dự báo huấn luyện trên dữ liệu Open-Meteo "
        "(CAMS Global & ERA5-Seamless); kết quả đánh giá đọc trực tiếp từ reports/metrics.csv."
    )


if __name__ == "__main__":
    render_app()
