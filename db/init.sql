CREATE TABLE IF NOT EXISTS measurements (
  ts        TIMESTAMPTZ NOT NULL,
  device_id TEXT NOT NULL,
  pm25      REAL,
  pm10      REAL,
  temp      REAL,
  hum       REAL,
  PRIMARY KEY (device_id, ts)
);
