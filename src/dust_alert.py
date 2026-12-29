"""Short-window sensor alerts, independent of hourly AQI and forecasting."""
from statistics import median

# Project settings for detecting unusual readings, not exposure limits.
PM25_HIGH = 35
PM10_HIGH = 150


def detect_dust(rows):
    """Input is newest first. Retain confirmed events for up to 30 seconds."""
    valid = [r for r in rows if r["pm25"] is not None and r["pm10"] is not None
             and 0 <= r["pm25"] <= 999 and 0 <= r["pm10"] <= 999
             and r["pm25"] <= r["pm10"] + 1 and 0 <= r["age"] <= 120]
    recent = [r for r in valid if r["age"] <= 30]
    if len(recent) < 3 or recent[0]["age"] > 15:
        return {"status": "unavailable"}
    baseline = [r["pm25"] for r in valid if r["age"] > 30]
    center = median(baseline) if len(baseline) >= 10 else None
    jump = max(15, 5 * median(abs(x - center) for x in baseline)) if center is not None else None
    result = {"status": "unavailable"}
    for i in range(len(recent) - 2):
        group = recent[i:i + 3]
        if group[-1]["age"] - group[0]["age"] > 10:
            continue
        fine = median(r["pm25"] for r in group)
        coarse = median(r["pm10"] for r in group)
        spike = center is not None and fine - center > jump
        high = fine >= PM25_HIGH or coarse >= PM10_HIGH
        if high or spike or result["status"] == "unavailable":
            result = dict(status="alert" if high or spike else "normal",
                          time=group[0]["ts"].isoformat(), pm25=round(fine, 1),
                          pm10=round(coarse, 1), spike=spike, high=high,
                          baseline=round(center, 1) if center is not None else None)
        if high or spike:
            break
    return result
