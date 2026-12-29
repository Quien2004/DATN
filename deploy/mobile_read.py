"""Read-only snapshots shared by the LAN development server and the VPS."""
import os
import json
import subprocess
import time
import sys
from pathlib import Path
import psycopg2
from psycopg2.extras import RealDictCursor


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from live_sample import SAMPLE_SQL, latest_reading
from dust_alert import detect_dust
from forecast_snapshot import SNAPSHOT_SQL

STATE = Path(os.environ.get("NHIPTHO_STATE", Path(__file__).parent / "private"))


def explanations(rows):
    if not rows:
        return
    cache = STATE / "mobile-shap.json"
    key = rows[0]["issued"].isoformat()
    try:
        saved = json.loads(cache.read_text())
        if saved["issued"] == key:
            for row in rows:
                row["shap"] = saved["items"].get(str(row["horizon"]))
            if saved["items"] or time.time() - cache.stat().st_mtime < 300:
                return
    except (OSError, ValueError, KeyError):
        pass
    # Cold imports can take longer than Metro's request timeout.
    request = cache.with_suffix(".request")
    try:
        if request.exists() and time.time() - request.stat().st_mtime < 120:
            return
        with request.open("w") as file:
            json.dump(rows, file, default=lambda t: t.isoformat())
        subprocess.Popen([sys.executable, str(Path(__file__).with_name("mobile_shap.py"))],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError:
        pass


def snapshot(dust_only=False):
    remote = os.environ.get("NHIPTHO_STATE")
    with psycopg2.connect(host="127.0.0.1", port=5432 if remote else 15432, dbname="air_quality",
                          user="datn_view", connect_timeout=4,
                          password=os.environ["DB_PASSWORD"] if remote else (STATE / "reader").read_text().strip(),
                          options="-c statement_timeout=4000 -c timezone=UTC") as db:
        db.set_session(readonly=True, isolation_level="REPEATABLE READ")
        with db.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(SAMPLE_SQL, ("node01",))
            samples = cur.fetchall()
            latest = latest_reading(samples)
            if dust_only:
                return dict(detect_dust(samples), latest=latest)
            cur.execute("""SELECT ts_hour AS time, CASE WHEN is_complete THEN aqi END AS aqi FROM aqi_hourly
                           WHERE device_id='node01'
                           AND ts_hour + interval '1 hour' <= now()
                           ORDER BY ts_hour DESC LIMIT 1""")
            hourly = cur.fetchone()
            cur.execute(SNAPSHOT_SQL, ("node01", "node01"))
            forecasts = [
                dict(issued=row["issued_at"], origin=row["origin_utc"], time=row["target_time"],
                     horizon=row["horizon_h"], pm=row["pm25_pred"], band=row["aqi_pred"],
                     features=row["valid_anchors"] * 4 if row["valid_anchors"] is not None else None,
                     input_features=row["input_features"], native=True)
                for row in cur.fetchall()
            ]
            explanations(forecasts)
            for row in forecasts:
                row.pop("input_features", None)
            cur.execute("""WITH errors AS (
                           SELECT DISTINCT ON (f.horizon_h,f.target_time)
                            f.horizon_h, abs(f.pm25_pred-a.pm25)::float AS error
                           FROM forecasts f JOIN agg_1min a
                           ON a.device_id=f.device_id AND a.ts_minute=f.target_time
                           WHERE f.device_id='node01' AND run_source='cli' AND model='xgb'
                           AND weather_source='node-only-24-v2' AND a.pm25 >= 0 AND f.pm25_pred >= 0
                           AND f.target_time = f.origin_utc + f.horizon_h * interval '1 hour'
                           AND issued_at < target_time AND created_at < target_time
                           AND target_time BETWEEN now()-interval '30 days' AND now()-interval '1 minute'
                           ORDER BY f.horizon_h, f.target_time, f.issued_at)
                           SELECT horizon_h, count(*) AS samples, avg(error) AS mae,
                             CASE WHEN count(*) >= 30 THEN
                               percentile_disc(0.90) WITHIN GROUP (ORDER BY error)
                             END AS p90
                           FROM errors GROUP BY horizon_h""")
            quality = {row['horizon_h']:row for row in cur.fetchall()}
            cur.execute("""SELECT extract(epoch from ts_minute)::bigint * 1000 AS t, pm25
                           FROM agg_1min WHERE device_id='node01' AND pm25 >= 0
                           AND ts_minute >= now()-interval '24 hours'
                           AND ts_minute + interval '1 minute' <= now() ORDER BY ts_minute""")
            return dict(latest=latest, hourly=hourly, forecasts=forecasts,
                        quality=quality, history=[[r["t"], r["pm25"]] for r in cur.fetchall()])


def read_for_metro(dust_only=False, day=None):
    keys = STATE / "expo-go-keys.json"
    if os.environ.get("NHIPTHO_STATE") or not keys.exists():
        if day:
            from datetime import datetime, timezone, timedelta
            start = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=timezone(timedelta(hours=7)))
            with psycopg2.connect(host="127.0.0.1", port=15432, dbname="air_quality", user="datn_view",
                                  password=(STATE/"reader").read_text().strip(), connect_timeout=4) as db:
                db.set_session(readonly=True)
                with db.cursor() as cur:
                    from chart_history import chart_history
                    return dict(day=day, **chart_history(cur, start, start+timedelta(days=1)))
        return snapshot(dust_only)

    import requests
    from vps import HOST

    _, key = json.loads(keys.read_text())
    endpoint = "/go-api/station/node01" + ("/dust" if dust_only else "")
    response = requests.get(
        "https://" + HOST + endpoint, headers={"X-Station-Key": key},
        params={"day":day} if day else None, timeout=(2, 6), allow_redirects=False,
    )
    response.raise_for_status()
    data = response.json()
    if day and data.get("day")==day:
        return data
    if response.status_code != 200 or "latest" not in data or (
        not dust_only and not isinstance(data.get("forecasts"), list)
    ):
        raise ValueError("Invalid station response")
    return data


if __name__ == "__main__":
    print(json.dumps(read_for_metro("--dust" in sys.argv, sys.argv[2] if len(sys.argv)==3 and sys.argv[1]=="--day" else None), default=lambda t: t.isoformat(), allow_nan=False))
