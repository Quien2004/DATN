"""So sánh số đo của node với dữ liệu mô hình CAMS (PM) và ERA5 (nhiệt độ, độ ẩm).

Chạy (trong thư mục dự án, đã bật .venv):
    python src/compare_external.py data/raw/2026-11-25.csv
    python src/compare_external.py --from 2026-11-25 --to 2026-11-26 data/raw/*.csv
(--from/--to là NGÀY THEO GIỜ VIỆT NAM, gồm cả hai đầu. Có thể truyền nhiều file CSV,
 kể cả dấu *. File CSV được đặt tên theo ngày UTC nên một ngày giờ Việt Nam thường nằm
 trong 2 file.)

Nguồn ngoài: Open-Meteo (không cần khóa API).
  - PM2.5, PM10: CAMS Global (~45 km, gốc 3 giờ, các giờ xen giữa là nội suy)
  - Nhiệt độ, độ ẩm: ERA5 (era5_seamless)
Mọi thời gian xử lý theo UTC, khi in ra đổi sang giờ Việt Nam.
Ghi nguồn khi dùng trong báo cáo: Open-Meteo.com, CAMS, Copernicus C3S/ECMWF (CC BY 4.0).
"""

from __future__ import annotations

import argparse
import glob
import time
from pathlib import Path

import pandas as pd
import requests

LAT, LON = 16.0544, 108.2022  # Đà Nẵng
AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
WX_URL = "https://archive-api.open-meteo.com/v1/archive"
MIN_SAMPLES_PER_HOUR = 1350  # ~45 phút dữ liệu 2 giây
VN_TZ = "Asia/Ho_Chi_Minh"


def load_node_hourly(csv_paths: list[Path], vn_from: str | None, vn_to: str | None) -> pd.DataFrame:
    """Trung bình node theo cửa sổ [t-30', t+30') để so với giá trị tức thời tại giờ t."""
    frames = [pd.read_csv(p) for p in csv_paths]
    df = pd.concat(frames, ignore_index=True)
    df["ts"] = pd.to_datetime(df["ts"], utc=True)
    df = df.drop_duplicates(subset=["device_id", "ts"]).sort_values("ts")
    if vn_from:
        lo = pd.Timestamp(vn_from, tz=VN_TZ).tz_convert("UTC")
        df = df[df["ts"] >= lo]
    if vn_to:
        hi = (pd.Timestamp(vn_to, tz=VN_TZ) + pd.Timedelta(days=1)).tz_convert("UTC")
        df = df[df["ts"] < hi]
    df["bin"] = (df["ts"] + pd.Timedelta(minutes=30)).dt.floor("h")
    g = df.groupby("bin")
    out = g[["pm25", "pm10", "temp", "hum"]].mean()
    out["n_samples"] = g.size()
    out = out.rename(columns={"pm25": "node_pm25", "pm10": "node_pm10",
                              "temp": "node_temp", "hum": "node_hum"})
    out.index.name = "ts_utc"
    return out


def fetch_json(url: str, params: dict, attempts: int = 4) -> dict:
    """Gọi API, tự thử lại khi hết thời gian chờ hoặc máy chủ bận (429/5xx)."""
    last: Exception | None = None
    for i in range(attempts):
        try:
            resp = requests.get(url, params=params, timeout=(10, 90))
            if resp.status_code == 429 or resp.status_code >= 500:
                raise requests.HTTPError(f"HTTP {resp.status_code}", response=resp)
            resp.raise_for_status()
            return resp.json()
        except requests.RequestException as exc:
            last = exc
            if i < attempts - 1:
                wait = 5 * (2 ** i)
                print(f"  Lỗi mạng ({type(exc).__name__}), thử lại sau {wait}s ({i + 1}/{attempts - 1})...")
                time.sleep(wait)
    raise SystemExit(f"Không tải được dữ liệu từ {url}\nLỗi cuối: {last}\n"
                     "Kiểm tra kết nối mạng hoặc thử lại sau vài phút.")


def fetch_external(start: str, end: str) -> pd.DataFrame:
    base = {"latitude": LAT, "longitude": LON, "start_date": start,
            "end_date": end, "timezone": "UTC"}
    air = fetch_json(AIR_URL, {**base, "hourly": "pm2_5,pm10"})
    wx = fetch_json(WX_URL, {**base, "hourly": "temperature_2m,relative_humidity_2m",
                             "models": "era5_seamless"})

    a = pd.DataFrame(air["hourly"])
    w = pd.DataFrame(wx["hourly"])
    a["time"] = pd.to_datetime(a["time"], utc=True)
    w["time"] = pd.to_datetime(w["time"], utc=True)
    ext = a.merge(w, on="time", how="outer").set_index("time").sort_index()
    ext.index.name = "ts_utc"
    ext = ext.rename(columns={"pm2_5": "cams_pm25", "pm10": "cams_pm10",
                              "temperature_2m": "era5_temp",
                              "relative_humidity_2m": "era5_hum"})
    ext["cams_native"] = (ext.index.hour % 3 == 0)
    return ext


def summarize(cmp: pd.DataFrame, a: str, b: str, label: str, unit: str) -> None:
    d = cmp[[a, b]].dropna()
    if len(d) < 2:
        print(f"  {label}: không đủ dữ liệu để so sánh")
        return
    bias = (d[a] - d[b]).mean()
    mae = (d[a] - d[b]).abs().mean()
    corr = d[a].corr(d[b]) if d[a].std() > 0 and d[b].std() > 0 else float("nan")
    print(f"  {label}: n={len(d)} | node TB={d[a].mean():.1f} | ngoài TB={d[b].mean():.1f} {unit} "
          f"| lệch TB (node - ngoài)={bias:+.1f} | MAE={mae:.1f} | tương quan={corr:.2f}")


def main() -> int:
    ap = argparse.ArgumentParser(description="So sánh số đo node với CAMS/ERA5 (Open-Meteo)")
    ap.add_argument("csv", nargs="+", help="một hoặc nhiều file CSV của node (hỗ trợ dấu *)")
    ap.add_argument("--from", dest="vn_from", help="ngày bắt đầu theo giờ VN, YYYY-MM-DD")
    ap.add_argument("--to", dest="vn_to", help="ngày kết thúc theo giờ VN, YYYY-MM-DD")
    args = ap.parse_args()

    paths: list[Path] = []
    for pattern in args.csv:
        found = sorted(glob.glob(pattern))
        paths.extend(Path(f) for f in (found or [pattern]))
    missing = [str(p) for p in paths if not p.exists()]
    if missing:
        print("Không tìm thấy file:", ", ".join(missing))
        return 1

    node = load_node_hourly(paths, args.vn_from, args.vn_to)
    node = node[node["n_samples"] >= MIN_SAMPLES_PER_HOUR]
    if node.empty:
        print("Không có giờ nào đủ dữ liệu (>= 45 phút) trong khoảng đã chọn.")
        return 1

    start = node.index.min().strftime("%Y-%m-%d")
    end = node.index.max().strftime("%Y-%m-%d")
    print(f"Node: {len(node)} giờ đủ dữ liệu từ {len(paths)} file, "
          f"{start} đến {end} (UTC). Đang tải dữ liệu ngoài...")
    ext = fetch_external(start, end)

    cmp = node.join(ext, how="left")
    show = cmp.copy()
    show.index = show.index.tz_convert(VN_TZ).strftime("%d/%m %H:%M")
    show.index.name = "gio_VN"
    cols = ["node_pm25", "cams_pm25", "node_pm10", "cams_pm10",
            "node_temp", "era5_temp", "node_hum", "era5_hum", "cams_native"]
    print("\n" + show[cols].round(1).to_string())

    def block(title: str, d: pd.DataFrame) -> None:
        print(f"\n{title} ({len(d)} giờ):")
        summarize(d, "node_pm25", "cams_pm25", "PM2.5", "µg/m³")
        summarize(d, "node_pm10", "cams_pm10", "PM10 ", "µg/m³")
        summarize(d, "node_temp", "era5_temp", "Nhiệt độ", "°C")
        summarize(d, "node_hum", "era5_hum", "Độ ẩm", "%")

    cmp["ngay_VN"] = cmp.index.tz_convert(VN_TZ).strftime("%d/%m/%Y")
    for day, d in cmp.groupby("ngay_VN"):
        block(f"Ngày {day} (giờ VN)", d)
    if cmp["ngay_VN"].nunique() > 1:
        block("Tất cả các ngày", cmp)

    nat = cmp[cmp["cams_native"].fillna(False)]
    print(f"\nChỉ các giờ là mốc gốc 3 giờ của CAMS, không nội suy ({len(nat)} giờ):")
    summarize(nat, "node_pm25", "cams_pm25", "PM2.5", "µg/m³")
    summarize(nat, "node_pm10", "cams_pm10", "PM10 ", "µg/m³")

    out_dir = Path("reports")
    out_dir.mkdir(exist_ok=True)
    tag = f"{args.vn_from or start}_{args.vn_to or end}"
    out = out_dir / f"so_sanh_{tag}.csv"
    cmp.reset_index().to_csv(out, index=False)
    print(f"\nĐã lưu bảng so sánh: {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())