"""US EPA AQI (May 2024 PM2.5 update) and 12-hour NowCast calculations.

GHI CHÚ QUAN TRỌNG:
AQI tính từ cảm biến giá rẻ (như SDS011, DHT11) chỉ mang tính tham khảo
(indicative only), không thay thế số liệu từ trạm quan trắc chuẩn EPA/QCVN.
"""

from __future__ import annotations

import math
import sys
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP
from pathlib import Path
from typing import Optional, Sequence

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from aqi_breakpoints import AQI_STANDARDS, DEFAULT_STANDARD  # noqa: E402


def _is_valid_non_negative(value: object) -> bool:
    if value is None or isinstance(value, bool):
        return False
    try:
        fval = float(value)
    except (TypeError, ValueError):
        return False
    return math.isfinite(fval) and fval >= 0.0


def _truncate_concentration(value: float, decimals: int) -> Decimal:
    """Truncate non-negative concentration to the required decimal places."""
    dec = Decimal(str(float(value)))
    quant = Decimal("1") if decimals == 0 else Decimal(f"1e-{decimals}")
    return dec.quantize(quant, rounding=ROUND_DOWN)


def calc_sub_aqi(
    concentration: Optional[float],
    pollutant: str,
    standard: str = DEFAULT_STANDARD,
) -> Optional[int]:
    """Calculate sub-index AQI for a single pollutant using linear interpolation.

    Returns None when concentration is None, NaN, infinite, or negative.
    Values above the highest breakpoint are capped at max_aqi (500).
    """
    if not _is_valid_non_negative(concentration):
        return None
    if standard not in AQI_STANDARDS:
        raise ValueError(f"Unknown AQI standard: {standard!r}")

    pollutants = AQI_STANDARDS[standard]["pollutants"]
    if pollutant not in pollutants:
        raise ValueError(f"Unknown pollutant {pollutant!r} for standard {standard!r}")

    spec = pollutants[pollutant]
    decimals: int = int(spec["truncate_decimals"])
    max_aqi: int = int(spec["max_aqi"])
    breakpoints = spec["breakpoints"]

    c = _truncate_concentration(float(concentration), decimals)

    highest_bp = Decimal(str(breakpoints[-1][1]))
    if c > highest_bp:
        return max_aqi

    for bp_lo_raw, bp_hi_raw, i_lo_raw, i_hi_raw in breakpoints:
        bp_lo = Decimal(str(bp_lo_raw))
        bp_hi = Decimal(str(bp_hi_raw))
        if bp_lo <= c <= bp_hi:
            i_lo = Decimal(i_lo_raw)
            i_hi = Decimal(i_hi_raw)
            if bp_hi == bp_lo:
                return int(i_hi)
            aqi_dec = ((i_hi - i_lo) / (bp_hi - bp_lo)) * (c - bp_lo) + i_lo
            return int(aqi_dec.quantize(Decimal("1"), rounding=ROUND_HALF_UP))

    return None


def calc_pm25_aqi(
    pm25: Optional[float],
    standard: str = DEFAULT_STANDARD,
) -> Optional[int]:
    """Calculate US EPA (May 2024) AQI from PM2.5 (µg/m³), truncated to 0.1."""
    return calc_sub_aqi(pm25, pollutant="pm25", standard=standard)


def calc_pm10_aqi(
    pm10: Optional[float],
    standard: str = DEFAULT_STANDARD,
) -> Optional[int]:
    """Calculate US EPA AQI from PM10 (µg/m³), truncated to integer."""
    return calc_sub_aqi(pm10, pollutant="pm10", standard=standard)


def get_aqi_category(
    aqi: Optional[int],
    standard: str = DEFAULT_STANDARD,
) -> Optional[str]:
    """Map an integer AQI value to its official category string."""
    if aqi is None or isinstance(aqi, bool):
        return None
    if standard not in AQI_STANDARDS:
        raise ValueError(f"Unknown AQI standard: {standard!r}")

    categories = AQI_STANDARDS[standard]["categories"]
    if aqi < categories[0][0]:
        return None
    for lo, hi, label in categories:
        if lo <= aqi <= hi:
            return label
    if aqi > categories[-1][1]:
        return categories[-1][2]
    return None


def calc_overall_aqi(
    aqi_pm25: Optional[int],
    aqi_pm10: Optional[int],
    standard: str = DEFAULT_STANDARD,
) -> tuple[Optional[int], Optional[str]]:
    """Compute overall AQI = max(aqi_pm25, aqi_pm10) and its category."""
    valid = [v for v in (aqi_pm25, aqi_pm10) if v is not None]
    if not valid:
        return None, None
    overall = max(valid)
    return overall, get_aqi_category(overall, standard=standard)


def calc_nowcast(values_newest_first: Sequence[Optional[float]]) -> Optional[float]:
    """Compute US EPA 12-hour NowCast concentration for particulate matter.

    Args:
        values_newest_first: Up to 12 hourly concentrations ordered newest-first,
            where index i=0 is the most recent hour (t), i=1 is (t-1h), ...,
            and i=11 is (t-11h). Missing hours should be None or NaN.

    Rules:
        - Requires at least 2 valid values among the 3 most recent hours (i=0, 1, 2);
          otherwise returns None.
        - Weight factor w = 1 - (c_max - c_min) / c_max over all valid hours in
          the 12-hour window, clamped to w >= 0.5.
        - NowCast = sum(w^i * c_i) / sum(w^i) over valid hours.
    """
    window = list(values_newest_first)[:12]
    if not window:
        return None

    recent_3 = window[:3]
    valid_recent_3 = sum(1 for v in recent_3 if _is_valid_non_negative(v))
    if valid_recent_3 < 2:
        return None

    valid_pairs = [
        (i, float(v)) for i, v in enumerate(window) if _is_valid_non_negative(v)
    ]
    c_max = max(v for _, v in valid_pairs)
    c_min = min(v for _, v in valid_pairs)
    if c_max == 0.0:
        return 0.0

    w = 1.0 - (c_max - c_min) / c_max
    if w < 0.5:
        w = 0.5

    numerator = sum((w**i) * c for i, c in valid_pairs)
    denominator = sum(w**i for i, _ in valid_pairs)
    if denominator == 0.0:
        return None
    return numerator / denominator
