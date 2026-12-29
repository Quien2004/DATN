"""One scheduled run, never started by the Web app. Dry run by default."""
import argparse
from contextlib import closing
from datetime import timedelta
import json
import math
import os
from pathlib import Path
import subprocess
import sys

import joblib
import pandas as pd
import psycopg2
from psycopg2.extras import Json, execute_values
from dotenv import load_dotenv

from src.aqi import calc_pm25_aqi
from src.node_inputs import HORIZONS, WIDTHS, NAMES, SOURCE, model_file, inputs, validate

ROOT = Path(__file__).resolve().parents[2]


def predict(frame, issued, load):
    if frame.empty:
        raise ValueError("no_samples")
    x, _ = inputs(frame)
    origin = x.index[-1].to_pydatetime()
    if not timedelta(0) <= issued - origin <= timedelta(minutes=15):
        raise ValueError("stale_origin")
    width = next((w for w in WIDTHS if all(math.isfinite(n) for n in x.iloc[-1, :w])), None)
    if width is None:
        raise ValueError("insufficient_valid_samples")
    features = x.loc[[x.index[-1]], NAMES[:width]]
    values = features.iloc[0].to_dict()
    rows = []
    for h in HORIZONS:
        model = validate(load(h, width), h, width)["model"]
        pm = float(model.predict(features)[0])
        if not math.isfinite(pm):
            raise ValueError("nonfinite_prediction")
        pm = max(pm, 0.0)
        rows.append(("node01", issued, h, "xgb", origin, origin + timedelta(hours=h),
                     pm, calc_pm25_aqi(pm), values["pm25"], width // 4, SOURCE, "cli", Json(values)))
    return rows


def collect():
    config = json.loads((ROOT / "pi.local.json").read_text(encoding="utf-8-sig"))
    dest = ROOT / "data/raw_pi"
    dest.mkdir(exist_ok=True, parents=True)
    remote = f"{config['user']}@{config['hosts'][0]}:~/DATN/data/raw/*.csv"
    for cmd in (["scp", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", remote, str(dest)],
                [sys.executable, "logger/import_csv.py"], [sys.executable, "src/qc.py"]):
        subprocess.run(cmd, check=True, timeout=600, cwd=ROOT)


def run(publish=False, sync=False):
    load_dotenv(ROOT / ".env")
    cfg = {k:os.environ["DB_"+k.upper()] for k in ("host","port","user","password")}
    cfg["dbname"] = os.environ["DB_NAME"]
    with closing(psycopg2.connect(**cfg,connect_timeout=5)) as db, db.cursor() as cur:
        db.set_session(readonly=not publish, autocommit=True)
        cur.execute("SELECT pg_try_advisory_lock(7242401)")
        if not cur.fetchone()[0]:
            return "another_worker_running"
        if sync:
            if not publish or os.getenv("NHIPTHO_EXTERNAL_SYNC") != "1":
                raise ValueError("external_sync_not_enabled")
            collect()
        with db:
            cur.execute("SELECT now()")
            issued = cur.fetchone()[0]
            cur.execute("""SELECT 1 FROM forecasts WHERE device_id='node01' AND model='xgb'
                AND run_source='cli' AND weather_source=%s
                AND issued_at >= date_trunc('hour', now()) LIMIT 1""", (SOURCE,))
            if cur.fetchone():
                return "already_published_or_partial_check_log"
            cur.execute("""SELECT ts_minute,pm25,pm10,temp,hum FROM agg_1min
                WHERE device_id='node01' AND ts_minute >= now()-interval '26 hours'
                AND ts_minute + interval '1 minute' <= now() ORDER BY ts_minute""")
            df = pd.DataFrame(cur.fetchall(),columns=["ts_minute","pm25","pm10","temp","hum"])
            rows = predict(df,issued,lambda h,w:joblib.load(ROOT/"models/node24"/model_file("xgb",h,w)))
            if not publish:
                return "validated_24_no_write"
            execute_values(cur, """INSERT INTO forecasts
                (device_id,issued_at,horizon_h,model,origin_utc,target_time,pm25_pred,aqi_pred,
                 pm25_now,valid_anchors,weather_source,run_source,input_features)
                VALUES %s RETURNING horizon_h""", rows, page_size=24)
            if sorted(r[0] for r in cur.fetchall()) != list(HORIZONS):
                raise ValueError("incomplete_publication")
            return "published_24"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--sync-pi", action="store_true")
    args = parser.parse_args()
    try:
        print(run(args.publish, args.sync_pi))
    except Exception as exc:
        # Do not log credentials or database error payloads.
        reason = str(exc) if type(exc) is ValueError and str(exc) in {
            "no_samples","stale_origin","insufficient_valid_samples","nonfinite_prediction",
            "external_sync_not_enabled","incomplete_publication"} else type(exc).__name__
        print("pipeline_failed:", reason, file=sys.stderr)
        sys.exit(1)
