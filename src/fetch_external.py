"""Fetch historical hourly air-quality and weather data for Da Nang from Open-Meteo.

Data sources (no API key required, CC BY 4.0 for non-commercial/academic use):
- Air Quality API: CAMS Global Atmospheric Composition Forecasts
  (~0.4 deg / 45 km, native 3-hourly interpolated to 1-hourly by Open-Meteo).
- Historical Weather API: Open-Meteo Archive with models=era5_seamless
  (ERA5-Land 0.1 deg / ~11 km + ERA5 0.25 deg / ~25 km, native 1-hourly).
"""

from __future__ import annotations

import calendar
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

import matplotlib
import pandas as pd
import requests

matplotlib.use("Agg")
import matplotlib.dates as mdates  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402

PROJECT_ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = PROJECT_ROOT / "data" / "raw"
REPORTS_DIR = PROJECT_ROOT / "reports"

AIR_CSV_PATH = RAW_DIR / "external_air_hourly.csv"
WEATHER_CSV_PATH = RAW_DIR / "external_weather_hourly.csv"
MERGED_CSV_PATH = RAW_DIR / "external_hourly.csv"
README_PATH = RAW_DIR / "external_README.md"
PM25_PLOT_PATH = REPORTS_DIR / "external_pm25.png"

LATITUDE = 16.0544
LONGITUDE = 108.2022
START_DATE = date(2023, 1, 1)
END_LAG_DAYS = 6

AIR_API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
WEATHER_API_URL = "https://archive-api.open-meteo.com/v1/archive"
WEATHER_MODEL = "era5_seamless"

AIR_VARS = ["pm2_5", "pm10"]
WEATHER_VARS = [
    "temperature_2m",
    "relative_humidity_2m",
    "wind_speed_10m",
    "wind_direction_10m",
    "precipitation",
    "surface_pressure",
]
MERGED_COLUMNS = ["ts_utc", *AIR_VARS, *WEATHER_VARS, "pm_is_native"]

REQUEST_TIMEOUT_SEC = 30
REQUEST_DELAY_SEC = 0.5
MAX_RETRIES = 5
BASE_BACKOFF_SEC = 2.0

SOURCE_ATTRIBUTION = (
    "Nguồn dữ liệu: Open-Meteo.com (CC BY 4.0; Zippenfenig 2023, doi:10.5281/zenodo.7970649) | "
    "Bụi (pm2_5, pm10): Copernicus Atmosphere Monitoring Service (CAMS Global Atmospheric "
    "Composition Forecasts, ~0.4°/~45 km, độ phân giải gốc 3 giờ nội suy sang 1 giờ) | "
    "Thời tiết: Open-Meteo Historical Weather Archive (models=era5_seamless: ERA5-Land 0.1°/~11 km "
    "và ERA5 0.25°/~25 km, Copernicus C3S/ECMWF, độ phân giải gốc 1 giờ)."
)


def iter_month_ranges(start: date, end: date) -> Iterator[tuple[date, date]]:
    """Yield inclusive (month_start, month_end) pairs covering [start, end]."""
    year, month = start.year, start.month
    while True:
        first_day = date(year, month, 1)
        if first_day > end:
            break
        last_dom = calendar.monthrange(year, month)[1]
        chunk_start = max(start, first_day)
        chunk_end = min(end, date(year, month, last_dom))
        yield chunk_start, chunk_end
        if month == 12:
            year += 1
            month = 1
        else:
            month += 1


def fetch_json_with_retry(
    session: requests.Session,
    url: str,
    params: dict[str, Any],
    label: str,
) -> dict[str, Any]:
    """Perform GET request with exponential backoff on network/429/5xx errors."""
    last_error: Exception | None = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            resp = session.get(url, params=params, timeout=REQUEST_TIMEOUT_SEC)
            if resp.status_code == 200:
                data = resp.json()
                if isinstance(data, dict) and data.get("error"):
                    raise RuntimeError(
                        f"API error for {label}: {data.get('reason', data)}"
                    )
                return data

            if resp.status_code == 429 or 500 <= resp.status_code < 600:
                retry_after = resp.headers.get("Retry-After")
                if retry_after and retry_after.isdigit():
                    wait_sec = float(retry_after)
                else:
                    wait_sec = BASE_BACKOFF_SEC * (2 ** (attempt - 1))
                print(
                    f"[WARN] {label} HTTP {resp.status_code} "
                    f"(attempt {attempt}/{MAX_RETRIES}); retrying in {wait_sec:.1f}s...",
                    flush=True,
                )
                time.sleep(wait_sec)
                last_error = RuntimeError(f"HTTP {resp.status_code}: {resp.text[:200]}")
                continue

            raise RuntimeError(
                f"HTTP {resp.status_code} for {label}: {resp.text[:300]}"
            )
        except (requests.RequestException, ValueError) as exc:
            last_error = exc
            if attempt == MAX_RETRIES:
                break
            wait_sec = BASE_BACKOFF_SEC * (2 ** (attempt - 1))
            print(
                f"[WARN] {label} network/parse error: {exc} "
                f"(attempt {attempt}/{MAX_RETRIES}); retrying in {wait_sec:.1f}s...",
                flush=True,
            )
            time.sleep(wait_sec)

    raise RuntimeError(f"Failed after {MAX_RETRIES} attempts for {label}: {last_error}")


def parse_hourly_payload(payload: dict[str, Any], variables: list[str]) -> pd.DataFrame:
    """Convert an Open-Meteo hourly JSON payload into a normalized DataFrame."""
    hourly = payload.get("hourly")
    if not isinstance(hourly, dict) or "time" not in hourly:
        raise ValueError("Missing 'hourly.time' in Open-Meteo response")

    df = pd.DataFrame({"ts_utc": pd.to_datetime(hourly["time"], utc=True)})
    for var in variables:
        df[var] = pd.to_numeric(hourly.get(var), errors="coerce")
    return df


def fetch_dataset_monthly(
    session: requests.Session,
    url: str,
    variables: list[str],
    month_ranges: list[tuple[date, date]],
    dataset_name: str,
    extra_params: dict[str, Any] | None = None,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Fetch a multi-year hourly dataset month-by-month with polite pacing."""
    frames: list[pd.DataFrame] = []
    meta: dict[str, Any] = {}
    total = len(month_ranges)

    for idx, (chunk_start, chunk_end) in enumerate(month_ranges, start=1):
        label = f"{dataset_name} {chunk_start.isoformat()}..{chunk_end.isoformat()}"
        params: dict[str, Any] = {
            "latitude": LATITUDE,
            "longitude": LONGITUDE,
            "hourly": ",".join(variables),
            "start_date": chunk_start.isoformat(),
            "end_date": chunk_end.isoformat(),
            "timezone": "UTC",
        }
        if extra_params:
            params.update(extra_params)

        payload = fetch_json_with_retry(session, url, params, label=label)
        if not meta:
            meta = {
                "latitude": payload.get("latitude"),
                "longitude": payload.get("longitude"),
                "elevation": payload.get("elevation"),
                "hourly_units": payload.get("hourly_units", {}),
            }

        chunk_df = parse_hourly_payload(payload, variables)
        frames.append(chunk_df)

        if idx == 1 or idx % 6 == 0 or idx == total:
            print(
                f"[{dataset_name}] {idx}/{total} months fetched "
                f"(latest: {chunk_start:%Y-%m}, rows={len(chunk_df)})",
                flush=True,
            )

        if idx < total:
            time.sleep(REQUEST_DELAY_SEC)

    df = pd.concat(frames, ignore_index=True)
    df = df.drop_duplicates(subset=["ts_utc"], keep="last")
    df = df.sort_values("ts_utc").reset_index(drop=True)
    return df, meta


def format_ts_iso_utc(df: pd.DataFrame) -> pd.DataFrame:
    """Return a copy with ts_utc formatted as ISO 8601 UTC strings."""
    out = df.copy()
    out["ts_utc"] = out["ts_utc"].dt.strftime("%Y-%m-%dT%H:%M:%S+00:00")
    return out


def plot_pm25_timeseries(df: pd.DataFrame, output_path: Path) -> None:
    """Plot hourly PM2.5 and 7-day rolling mean over time and save to PNG."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    plot_df = df[["ts_utc", "pm2_5"]].dropna().sort_values("ts_utc").copy()
    plot_df["pm2_5_7d"] = plot_df["pm2_5"].rolling(window=168, min_periods=24).mean()

    fig, ax = plt.subplots(figsize=(13, 5))
    ax.plot(
        plot_df["ts_utc"],
        plot_df["pm2_5"],
        color="#4C78A8",
        alpha=0.35,
        linewidth=0.6,
        label="PM2.5 theo giờ (CAMS Global nội suy 1h)",
    )
    ax.plot(
        plot_df["ts_utc"],
        plot_df["pm2_5_7d"],
        color="#E45756",
        linewidth=1.5,
        label="Trung bình trượt 7 ngày (168 giờ)",
    )

    ax.set_title(
        f"Đà Nẵng ({LATITUDE}, {LONGITUDE}) — Nồng độ PM2.5 theo giờ (UTC)",
        fontsize=12,
        fontweight="bold",
        pad=10,
    )
    ax.set_xlabel("Thời gian (UTC)")
    ax.set_ylabel("PM2.5 (μg/m³)")
    ax.grid(True, linestyle="--", alpha=0.35)
    ax.legend(loc="upper right", frameon=True)

    ax.xaxis.set_major_locator(mdates.AutoDateLocator(minticks=6, maxticks=12))
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%Y-%m"))
    fig.autofmt_xdate()

    fig.text(
        0.01,
        0.01,
        "Nguồn: Open-Meteo.com (CC BY 4.0) — CAMS Global (~0.4°/~45 km, gốc 3h nội suy 1h) & ERA5-Seamless.",
        fontsize=8,
        color="#555555",
    )
    fig.tight_layout(rect=(0, 0.04, 1, 1))
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def write_external_readme(
    readme_path: Path,
    fetched_at_utc: datetime,
    merged_df: pd.DataFrame,
    air_meta: dict[str, Any],
    weather_meta: dict[str, Any],
) -> None:
    """Write data/raw/external_README.md documenting sources, resolution, units, and citations."""
    ts_min = merged_df["ts_utc"].min().strftime("%Y-%m-%dT%H:%M:%S+00:00")
    ts_max = merged_df["ts_utc"].max().strftime("%Y-%m-%dT%H:%M:%S+00:00")
    total_rows = len(merged_df)
    native_rows = int(merged_df["pm_is_native"].sum())

    air_units = air_meta.get("hourly_units", {})
    wx_units = weather_meta.get("hourly_units", {})
    air_grid = f"({air_meta.get('latitude')}, {air_meta.get('longitude')})"
    wx_grid = f"({weather_meta.get('latitude')}, {weather_meta.get('longitude')})"

    fetched_utc_str = fetched_at_utc.strftime("%Y-%m-%dT%H:%M:%S+00:00")
    fetched_vn_str = fetched_at_utc.astimezone(
        timezone(timedelta(hours=7))
    ).strftime("%Y-%m-%d %H:%M:%S+07:00")

    content = f"""# Dữ liệu ngoài theo giờ — Đà Nẵng (Open-Meteo)

Tài liệu mô tả bộ dữ liệu chất lượng không khí và khí tượng lịch sử tải tự động bởi `src/fetch_external.py`.

## 1. Thông tin chung
- **Địa điểm yêu cầu**: Đà Nẵng (`latitude={LATITUDE}`, `longitude={LONGITUDE}`)
- **Điểm lưới trả về gần nhất**:
  - Air Quality API (`cams_global`): `{air_grid}`, độ cao `{air_meta.get('elevation')} m`
  - Historical Weather API (`models={WEATHER_MODEL}`): `{wx_grid}`, độ cao `{weather_meta.get('elevation')} m`
- **Khoảng thời gian (UTC)**: `{ts_min}` → `{ts_max}`
- **Tổng số dòng (`external_hourly.csv`)**: `{total_rows:,}` giờ (trong đó `{native_rows:,}` mốc `pm_is_native=True`, tương ứng bước 3 giờ gốc của CAMS)
- **Thời điểm lấy dữ liệu**:
  - UTC: `{fetched_utc_str}`
  - Giờ Việt Nam: `{fetched_vn_str}`
- **Các file đầu ra**:
  - `data/raw/external_air_hourly.csv`: dữ liệu bụi (`ts_utc`, `pm2_5`, `pm10`)
  - `data/raw/external_weather_hourly.csv`: dữ liệu thời tiết (`ts_utc` + 6 biến khí tượng)
  - `data/raw/external_hourly.csv`: bản gộp theo `ts_utc`, bổ sung cột `pm_is_native`
  - `reports/external_pm25.png`: biểu đồ chuỗi thời gian `pm2_5`

## 2. Nguồn dữ liệu, mô hình, độ phân giải thật & đơn vị từng biến

| Cột | Nguồn / Mô hình | Độ phân giải không gian thật | Độ phân giải thời gian thật | Đơn vị | Ghi chú |
|---|---|---|---|---|---|
| `ts_utc` | Open-Meteo (`timezone=UTC`) | — | 1 giờ | ISO 8601 UTC (`YYYY-MM-DDTHH:MM:SS+00:00`) | Khớp cột `ts` (`TIMESTAMPTZ`) trong PostgreSQL |
| `pm2_5` | CAMS Global Atmospheric Composition Forecasts (`cams_global`) | 0.4° (~45 km) | **Gốc 3 giờ** (`00, 03, ..., 21 UTC`), Open-Meteo nội suy sang 1 giờ | `{air_units.get('pm2_5', 'μg/m³')}` | Giá trị tức thời gần mặt đất |
| `pm10` | CAMS Global Atmospheric Composition Forecasts (`cams_global`) | 0.4° (~45 km) | **Gốc 3 giờ** (`00, 03, ..., 21 UTC`), Open-Meteo nội suy sang 1 giờ | `{air_units.get('pm10', 'μg/m³')}` | Giá trị tức thời gần mặt đất |
| `pm_is_native` | Cờ dẫn xuất bởi `src/fetch_external.py` | — | — | Boolean (`True`/`False`) | `True` khi giờ UTC chia hết cho 3 (mốc gốc CAMS), `False` khi nội suy |
| `temperature_2m` | ERA5-Seamless (ưu tiên ERA5-Land, bổ sung ERA5) | 0.1° (~11 km, ERA5-Land) / 0.25° (~25 km, ERA5) | **Gốc 1 giờ** | `{wx_units.get('temperature_2m', '°C')}` | Nhiệt độ không khí ở độ cao 2 m (tức thời) |
| `relative_humidity_2m` | ERA5-Seamless (ERA5-Land / ERA5) | 0.1° (~11 km) / 0.25° (~25 km) | **Gốc 1 giờ** | `{wx_units.get('relative_humidity_2m', '%')}` | Độ ẩm tương đối ở độ cao 2 m (tức thời) |
| `wind_speed_10m` | ERA5-Seamless (ERA5 / ERA5-Land) | 0.25° (~25 km) / 0.1° (~11 km) | **Gốc 1 giờ** | `{wx_units.get('wind_speed_10m', 'km/h')}` | Tốc độ gió ở độ cao 10 m (tức thời) |
| `wind_direction_10m` | ERA5-Seamless (ERA5 / ERA5-Land) | 0.25° (~25 km) / 0.1° (~11 km) | **Gốc 1 giờ** | `{wx_units.get('wind_direction_10m', '°')}` | Hướng gió ở độ cao 10 m (tức thời) |
| `precipitation` | ERA5-Seamless (ERA5-Land / ERA5) | 0.1° (~11 km) / 0.25° (~25 km) | **Gốc 1 giờ** | `{wx_units.get('precipitation', 'mm')}` | Tổng lượng mưa của 1 giờ liền trước |
| `surface_pressure` | ERA5-Seamless (ERA5-Land / ERA5) | 0.1° (~11 km) / 0.25° (~25 km) | **Gốc 1 giờ** | `{wx_units.get('surface_pressure', 'hPa')}` | Áp suất khí quyển tại mặt đất (tức thời) |

> **Lưu ý khoa học khi phân tích/huấn luyện mô hình:**
> - Với dữ liệu bụi (`pm2_5`, `pm10`), khu vực ngoài châu Âu dùng **CAMS Global** có độ phân giải không gian thô (~45 km) và độ phân giải thời gian gốc **3 giờ**. Các dòng có `pm_is_native=False` là giá trị nội suy của Open-Meteo; nên kiểm tra độ nhạy hoặc đánh giá riêng trên tập `pm_is_native=True` khi làm mô hình dự báo hoặc đối chiếu với cảm biến thực địa.
> - Với dữ liệu thời tiết, `models=era5_seamless` kết hợp liền mạch ERA5-Land (0.1°) và ERA5 (0.25°), đảm bảo tính nhất quán tái phân tích theo thời gian (độ trễ cập nhật ~5 ngày, nên script dừng ở 6 ngày trước ngày hiện tại).

## 3. Giấy phép & Ghi nguồn trích dẫn bắt buộc (CC BY 4.0)

Dữ liệu từ Open-Meteo được cấp phép miễn phí cho mục đích phi thương mại / nghiên cứu / học thuật theo giấy phép **Creative Commons Attribution 4.0 International (CC BY 4.0)**. Khi công bố hoặc đưa vào báo cáo ĐATN, cần ghi rõ các nguồn sau:

1. **Nền tảng API (Open-Meteo)**:
   > Weather and air quality data by Open-Meteo.com (CC BY 4.0).
   > Zippenfenig, P. (2023). *Open-Meteo.com Weather API* [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.7970649

2. **Dữ liệu bụi (`pm2_5`, `pm10` — CAMS Global)**:
   > Contains modified Copernicus Atmosphere Monitoring Service (CAMS) information ({START_DATE.year}–{fetched_at_utc.year}). Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.

3. **Dữ liệu khí tượng tái phân tích (`era5_seamless` — ERA5 & ERA5-Land)**:
   > Generated using Copernicus Climate Change Service (C3S) information ({START_DATE.year}–{fetched_at_utc.year}).
   > - Hersbach, H., et al. (2023). *ERA5 hourly data on single levels from 1940 to present* [Data set]. ECMWF. https://doi.org/10.24381/cds.adbb2d47
   > - Muñoz Sabater, J. (2019). *ERA5-Land hourly data from 2001 to present* [Data set]. ECMWF. https://doi.org/10.24381/cds.e2161bac
"""
    readme_path.parent.mkdir(parents=True, exist_ok=True)
    readme_path.write_text(content, encoding="utf-8")


def print_summary(
    air_df: pd.DataFrame,
    weather_df: pd.DataFrame,
    merged_df: pd.DataFrame,
) -> None:
    """Print dataset summary statistics (overall and pm_is_native=True) and attribution."""
    total_rows = len(merged_df)
    ts_min = merged_df["ts_utc"].min().strftime("%Y-%m-%dT%H:%M:%S+00:00")
    ts_max = merged_df["ts_utc"].max().strftime("%Y-%m-%dT%H:%M:%S+00:00")

    native_df = merged_df[merged_df["pm_is_native"]]
    native_rows = len(native_df)

    print("\n" + "=" * 76)
    print("TÓM TẮT DỮ LIỆU NGOÀI (OPEN-METEO — ĐÀ NẴNG)")
    print("=" * 76)
    print(f"Số dòng external_air_hourly.csv     : {len(air_df):,}")
    print(f"Số dòng external_weather_hourly.csv : {len(weather_df):,}")
    print(f"Số dòng external_hourly.csv (gộp)   : {total_rows:,}")
    print(f"  - Trong đó pm_is_native=True      : {native_rows:,} ({native_rows / total_rows * 100:.2f}%)")
    print(f"  - Trong đó pm_is_native=False     : {total_rows - native_rows:,} ({(total_rows - native_rows) / total_rows * 100:.2f}%)")
    print(f"Khoảng thời gian (UTC)              : {ts_min} -> {ts_max}")

    print("\nTỷ lệ giá trị thiếu mỗi cột (toàn bộ tập dữ liệu):")
    for col in MERGED_COLUMNS:
        n_miss = int(merged_df[col].isna().sum())
        pct = (n_miss / total_rows * 100.0) if total_rows > 0 else 0.0
        print(f"  - {col:<22}: {pct:6.2f}% ({n_miss:,}/{total_rows:,})")

    pm25_all = merged_df["pm2_5"].dropna()
    print("\nThống kê PM2.5 — Toàn bộ theo giờ (μg/m³):")
    if len(pm25_all) > 0:
        print(f"  - Số mẫu hợp lệ : {len(pm25_all):,}")
        print(f"  - Min           : {pm25_all.min():.2f}")
        print(f"  - Max           : {pm25_all.max():.2f}")
        print(f"  - Trung bình    : {pm25_all.mean():.2f}")
    else:
        print("  - Không có giá trị hợp lệ.")

    print("\n--- BÁO CÁO RIÊNG CHO CÁC DÒNG pm_is_native=True (MỐC GỐC 3 GIỜ CAMS) ---")
    print(f"Số dòng pm_is_native=True           : {native_rows:,}")
    if native_rows > 0:
        nt_min = native_df["ts_utc"].min().strftime("%Y-%m-%dT%H:%M:%S+00:00")
        nt_max = native_df["ts_utc"].max().strftime("%Y-%m-%dT%H:%M:%S+00:00")
        print(f"Khoảng thời gian (UTC)              : {nt_min} -> {nt_max}")
        print("Tỷ lệ giá trị thiếu mỗi cột (pm_is_native=True):")
        for col in MERGED_COLUMNS:
            n_miss = int(native_df[col].isna().sum())
            pct = n_miss / native_rows * 100.0
            print(f"  - {col:<22}: {pct:6.2f}% ({n_miss:,}/{native_rows:,})")
        pm25_native = native_df["pm2_5"].dropna()
        print("Thống kê PM2.5 — Chỉ mốc gốc pm_is_native=True (μg/m³):")
        if len(pm25_native) > 0:
            print(f"  - Số mẫu hợp lệ : {len(pm25_native):,}")
            print(f"  - Min           : {pm25_native.min():.2f}")
            print(f"  - Max           : {pm25_native.max():.2f}")
            print(f"  - Trung bình    : {pm25_native.mean():.2f}")
        else:
            print("  - Không có giá trị hợp lệ.")

    print(f"\nBiểu đồ đã lưu  : {PM25_PLOT_PATH.relative_to(PROJECT_ROOT).as_posix()}")
    print(f"README đã lưu   : {README_PATH.relative_to(PROJECT_ROOT).as_posix()}")
    print(f"\n{SOURCE_ATTRIBUTION}")
    print("=" * 76)


def main() -> int:
    fetched_at_utc = datetime.now(timezone.utc).replace(microsecond=0)
    end_date = fetched_at_utc.date() - timedelta(days=END_LAG_DAYS)
    if end_date < START_DATE:
        raise ValueError(f"end_date ({end_date}) is earlier than START_DATE ({START_DATE})")

    month_ranges = list(iter_month_ranges(START_DATE, end_date))
    print(
        f"Fetching Open-Meteo hourly data for Da Nang ({LATITUDE}, {LONGITUDE}) "
        f"from {START_DATE.isoformat()} to {end_date.isoformat()} UTC "
        f"({len(month_ranges)} months, weather model={WEATHER_MODEL})...",
        flush=True,
    )

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)

    with requests.Session() as session:
        session.headers.update({"User-Agent": "DATN-AirQuality-Fetcher/1.0"})
        air_df, air_meta = fetch_dataset_monthly(
            session=session,
            url=AIR_API_URL,
            variables=AIR_VARS,
            month_ranges=month_ranges,
            dataset_name="AIR",
        )
        time.sleep(REQUEST_DELAY_SEC)
        weather_df, weather_meta = fetch_dataset_monthly(
            session=session,
            url=WEATHER_API_URL,
            variables=WEATHER_VARS,
            month_ranges=month_ranges,
            dataset_name="WEATHER",
            extra_params={"models": WEATHER_MODEL},
        )

    merged_df = pd.merge(air_df, weather_df, on="ts_utc", how="outer")
    merged_df = merged_df.sort_values("ts_utc").reset_index(drop=True)
    merged_df["pm_is_native"] = (merged_df["ts_utc"].dt.hour % 3) == 0
    merged_df = merged_df[MERGED_COLUMNS]

    format_ts_iso_utc(air_df).to_csv(AIR_CSV_PATH, index=False, encoding="utf-8")
    format_ts_iso_utc(weather_df).to_csv(WEATHER_CSV_PATH, index=False, encoding="utf-8")
    format_ts_iso_utc(merged_df).to_csv(MERGED_CSV_PATH, index=False, encoding="utf-8")

    plot_pm25_timeseries(merged_df, PM25_PLOT_PATH)
    write_external_readme(
        readme_path=README_PATH,
        fetched_at_utc=fetched_at_utc,
        merged_df=merged_df,
        air_meta=air_meta,
        weather_meta=weather_meta,
    )
    print_summary(air_df, weather_df, merged_df)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
