"""Match the dashboard's +1h target minutes and PM2.5 AQI calculation."""
from aqi import calc_pm25_aqi


def chart_history(cur, start, end):
    cur.execute("""SELECT extract(epoch FROM ts_minute)::bigint * 1000, pm25::float
                           FROM agg_1min WHERE device_id='node01' AND pm25>=0
                           AND pm25<'Infinity' AND ts_minute >= %s AND ts_minute < %s
                           AND ts_minute + interval '1 minute' <= now()
                           ORDER BY ts_minute""", (start, end))
    history = cur.fetchall()
    cur.execute("""SELECT DISTINCT ON (target_time)
                          extract(epoch FROM target_time) * 1000, aqi_pred
                   FROM forecasts
                   WHERE device_id='node01' AND model='xgb' AND horizon_h=1
                     AND run_source IN ('cli','dashboard') AND weather_source='node-only-24-v2'
                     AND issued_at BETWEEN origin_utc AND origin_utc + interval '15 minutes'
                     AND issued_at < target_time AND created_at < target_time
                     AND target_time >= %s AND target_time < %s AND aqi_pred IS NOT NULL
                   ORDER BY target_time, issued_at, created_at""", (start, end))
    return dict(history=history, chart=chart_samples(history, dict(cur.fetchall())))


def chart_samples(history, targets):
    # Rows are ordered by time. Prefer the first valid target per hour.
    selected = {}
    for t, pm in history:
        hour = t // 3600000
        previous = selected.get(hour)
        if previous and (previous[0] in targets or t not in targets):
            continue
        selected[hour] = [t, pm, calc_pm25_aqi(pm), targets.get(t)]
    return list(selected.values())
