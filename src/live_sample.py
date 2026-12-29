"""Raw station readings shared by the dashboard and the mobile API."""

SAMPLE_SQL = """
SELECT ts, extract(epoch FROM (now()-ts))::float AS age, pm25, pm10, temp, hum
FROM measurements
WHERE device_id=%s AND ts BETWEEN now()-interval '120 seconds' AND now()
ORDER BY ts DESC LIMIT 120
"""

def latest_reading(rows):
    """Latest station sample for display. Keep the timestamp and all sensors together."""
    if not rows:
        return None
    row = rows[0]
    if not 0 <= row["age"] <= 120:
        return None

    def bounded(key, low, high):
        value = row.get(key)
        return float(value) if value is not None and low <= value <= high else None

    pm25, pm10 = bounded("pm25", 0, 999), bounded("pm10", 0, 999)
    if pm25 is not None and pm10 is not None and pm25 > pm10 + 1:
        pm25 = pm10 = None
    return dict(time=row["ts"].isoformat(), pm25=pm25, pm10=pm10,
                temp=bounded("temp", -10, 60), hum=bounded("hum", 0, 100))
