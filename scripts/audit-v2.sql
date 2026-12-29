-- Read-only T002 audit. Run on the intended DB with a read-only role.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL TIME ZONE 'UTC';
SELECT current_database(), now() AS checked_at;
SELECT table_name,column_name,data_type,is_nullable
FROM information_schema.columns
WHERE table_schema=current_schema()
  AND table_name IN ('forecasts','agg_1min','aqi_hourly','measurements')
ORDER BY table_name,ordinal_position;
SELECT indexname,indexdef FROM pg_indexes
WHERE schemaname=current_schema() AND tablename='forecasts';
-- JSON lookup intentionally permits legacy schemas without run_source.
WITH batches AS (
  SELECT date_trunc('hour', issued_at) AS slot,issued_at,origin_utc,
         to_jsonb(f)->>'run_source' AS source,weather_source,model,
         count(*) AS n,count(DISTINCT horizon_h) AS horizons,
         min(horizon_h) AS lo,max(horizon_h) AS hi,
         bool_and(created_at < target_time AND issued_at < target_time
                  AND target_time=origin_utc+horizon_h*interval '1 hour'
                  AND pm25_pred>=0 AND aqi_pred BETWEEN 0 AND 500) AS valid
  FROM forecasts f
  WHERE device_id='node01' AND issued_at>=date_trunc('hour',now())-interval '24 hours'
    AND issued_at<=now()
  GROUP BY 1,2,3,4,5,6
), hours AS (
  SELECT generate_series(date_trunc('hour',now())-interval '24 hours',
                         date_trunc('hour',now()),interval '1 hour') AS slot
)
SELECT h.slot,b.issued_at,b.origin_utc,b.source,b.weather_source,b.model,b.n,b.horizons,
       coalesce(b.n=24 AND b.horizons=24 AND b.lo=1 AND b.hi=24 AND b.valid
         AND b.source='cli' AND b.weather_source='node-only-24-v2' AND b.model='xgb',false) AS complete
FROM hours h LEFT JOIN batches b ON b.slot=h.slot ORDER BY h.slot DESC,b.issued_at;
ROLLBACK;
