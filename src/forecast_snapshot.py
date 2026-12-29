"""One published 24-hour XGBoost run for the VPS dashboard and mobile app."""

_VALID = """
    device_id = %s AND model = 'xgb' AND run_source = 'cli'
    AND weather_source = 'node-only-24-v2'
    AND issued_at <= now() AND horizon_h BETWEEN 1 AND 24
    AND created_at < target_time AND issued_at < target_time
    AND target_time = origin_utc + horizon_h * interval '1 hour'
    AND pm25_pred >= 0 AND aqi_pred BETWEEN 0 AND 500
"""

LATEST_ISSUE_SQL = f"""
    SELECT issued_at, origin_utc FROM forecasts WHERE {_VALID}
    GROUP BY issued_at, origin_utc
    HAVING count(*) = 24 AND count(DISTINCT horizon_h) = 24
    ORDER BY issued_at DESC, origin_utc DESC LIMIT 1
"""

SNAPSHOT_SQL = f"""
    WITH latest AS ({LATEST_ISSUE_SQL})
    SELECT issued_at, origin_utc, pm25_now, valid_anchors, weather_source,
           horizon_h, target_time, pm25_pred, aqi_pred, input_features
    FROM forecasts JOIN latest USING (issued_at, origin_utc)
    WHERE {_VALID}
    ORDER BY horizon_h
"""
