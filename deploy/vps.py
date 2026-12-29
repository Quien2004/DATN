"""Run from Windows with the project venv. No password is passed on the command line."""
import argparse
import json
import os
import secrets
import subprocess
import sys
import tarfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
sys.path.insert(0, str(ROOT / "src"))
import psycopg2
from log_forecast import DDL, load_db_config
from qc import DDL_STATEMENTS

PRIVATE = ROOT / "deploy/private"
HOST = "180.93.207.78"
SSH = ["ssh", "-o", "StrictHostKeyChecking=yes", "root@" + HOST]
TABLES = {
    "measurements": "device_id,ts",
    "agg_1min": "device_id,ts_minute",
    "aqi_hourly": "device_id,ts_hour",
    "aqi_daily": "device_id,date_local",
    "forecasts": "device_id,issued_at,horizon_h,model",
}


def snapshot():
    folder = PRIVATE / datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    folder.mkdir(parents=True)
    sql = ["BEGIN;", (ROOT / "db/init.sql").read_text(), *DDL_STATEMENTS, DDL,
           "CREATE INDEX IF NOT EXISTS datn_raw_time ON measurements(ts);"]
    cfg = load_db_config()
    if cfg["host"] not in ("127.0.0.1", "localhost", "::1") or str(cfg["port"]) != "5433":
        raise RuntimeError("Expected the original laptop database on localhost:5433")
    with psycopg2.connect(**cfg) as db:
        db.set_session(isolation_level="REPEATABLE READ", readonly=True)
        with db.cursor() as cur:
            cur.execute("SET LOCAL TIME ZONE 'UTC'")
            for table, keys in TABLES.items():
                cur.execute(f"SELECT * FROM {table} LIMIT 0")
                cols = [d.name for d in cur.description]
                if not all(c.isidentifier() and c.isascii() for c in cols):
                    raise ValueError("Unexpected identifier")
                names = ",".join(cols)
                with (folder / (table + ".csv")).open("wb") as file:
                    cur.copy_expert(f"COPY {table}({names}) TO STDOUT CSV", file)
                count = cur.rowcount
                print(table, count, flush=True)
                stage = "incoming_" + table
                sql.extend([
                    f"CREATE TEMP TABLE {stage} ON COMMIT DROP AS SELECT {names} FROM {table} WITH NO DATA;",
                    f"\\copy {stage} FROM '{table}.csv' CSV",
                    f"INSERT INTO {table}({names}) SELECT * FROM {stage} ON CONFLICT ({keys}) DO NOTHING;",
                    f"""DO $$ DECLARE matched bigint; different bigint; BEGIN
                        SELECT count(*), count(*) FILTER (WHERE ROW({','.join('s.'+x for x in cols)})
                        IS DISTINCT FROM ROW({','.join('d.'+x for x in cols)}))
                        INTO matched, different FROM {stage} s JOIN {table} d USING ({keys});
                        IF matched <> {count} THEN RAISE EXCEPTION 'Incomplete import {table}'; END IF;
                        RAISE NOTICE '{table} keys verified %, existing values retained on % differences',matched,different;
                    END $$;"""])
    (folder / "import.sql").write_text("\n".join(sql + ["COMMIT;"]), encoding="utf8", newline="\n")
    return folder


def credentials():
    PRIVATE.mkdir(exist_ok=True)
    for key in ["reader", "worker", "node", "logger"]:
        path = PRIVATE / key
        if not path.exists():
            with path.open("x") as f:
                f.write(secrets.token_hex(24))
    keyfile = PRIVATE / "broker.key"
    ssl = r"C:\Program Files\Git\usr\bin\openssl.exe"
    if not keyfile.exists():
        subprocess.run([ssl,"genrsa","-out",keyfile,"2048"], check=True)
    if not (PRIVATE / "broker.crt").exists():
        subprocess.run([ssl,"req","-config",r"C:\Program Files\Git\usr\ssl\openssl.cnf","-new","-x509","-key",keyfile,"-days","730",
                        "-subj","/CN="+HOST,"-addext","subjectAltName=IP:"+HOST,
                        "-out",PRIVATE/"broker.crt"],check=True)
    pub = subprocess.check_output([ssl,"pkey","-in",keyfile,"-pubout"]).decode()
    header = ROOT/"firmware/node/node/node_secrets.h"
    wifi = PRIVATE/"wifi.json"
    if not wifi.exists():
        wifi.write_text('{"ssid":"","password":""}')
    cfg = json.loads(wifi.read_text(encoding="utf-8-sig"))
    vals = dict(BROKER_KEY=pub, BROKER_HOST=HOST, BROKER_PASS=(PRIVATE/"node").read_text(),
                WIFI_SSID=cfg["ssid"], WIFI_PASS=cfg["password"])
    header.write_text("".join(f"#define {k} {json.dumps(v,ensure_ascii=False)}\n" for k,v in vals.items()),encoding="utf8")


def deploy(sync_only=False):
    if not sync_only:
        credentials()
    folder = snapshot()
    archive = folder / "bundle.tar.gz"
    with tarfile.open(archive, "w:gz", compresslevel=2) as tar:
        for f in [*folder.glob("*.csv"), folder/"import.sql"]:
            tar.add(f, arcname=f.name)
        if not sync_only:
            add_pipeline(tar)
    print("Snapshot:", folder, flush=True)
    if sync_only:
        cmd = ('set -e; umask 077; dir=$(mktemp -d /var/lib/postgresql/datn.XXXXXXXX); '
               'cd "$dir"; tar xzf -; chown postgres:postgres "$dir" *.csv import.sql; '
               'runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -d air_quality -f import.sql')
    else:
        cmd = 'set -e; umask 077; dir=$(mktemp -d /root/datn.XXXXXXXX); cd "$dir"; tar xzf -; bash install.sh'
    with archive.open("rb") as stream:
        subprocess.run(SSH+[cmd],stdin=stream,check=True)
    (folder / ("synced.ok" if sync_only else "installed.ok")).write_text("Completed")


def add_models(tar):
    from node_inputs import WIDTHS, HORIZONS, model_file
    for width in WIDTHS:
        for name in ("xgb", "rf"):
            for h in HORIZONS:
                path = "models/node24/" + model_file(name, h, width)
                tar.add(ROOT/path, arcname=path)


def add_pipeline(tar):
    for f in [ROOT/"deploy/install.sh", ROOT/"deploy/backup.sh",
              ROOT/"deploy/mqtt_logger.py", ROOT/"deploy/requirements.txt"]:
        tar.add(f, arcname=f.name)
    for base, names in [(PRIVATE, ["reader","worker","node","logger","broker.crt","broker.key"]),
                        (ROOT/"src",["node_inputs.py","qc.py","aqi.py","aqi_breakpoints.py","log_forecast.py","backfill_forecast.py","predict.py"])]:
        for name in names:
            tar.add(base/name, arcname=name if base == PRIVATE else "src/"+name)
    add_models(tar)


def dashboard():
    import time
    import webbrowser
    import urllib.request
    def running():
        try:
            with urllib.request.urlopen("http://127.0.0.1:8502/_stcore/health",timeout=2) as r:
                return r.read().strip()==b"ok"
        except OSError:
            return False
    env = dict(os.environ, DB_HOST="127.0.0.1", DB_PORT="15432", DB_USER="datn_view",
               DB_NAME="air_quality", DB_PASSWORD=(PRIVATE/"reader").read_text(), DATN_VPS="1")
    if running():
        try:
            existing = psycopg2.connect(host="127.0.0.1",port=15432,user="datn_view",
                        password=env["DB_PASSWORD"],dbname="air_quality",connect_timeout=3)
        except psycopg2.OperationalError:
            pass
        else:
            existing.close()
            webbrowser.open("http://127.0.0.1:8502")
            return
    with subprocess.Popen(SSH[:-1]+["-o","ServerAliveInterval=30","-o","ExitOnForwardFailure=yes","-N","-L",
                          "127.0.0.1:15432:127.0.0.1:5432",SSH[-1]]) as tunnel:
        try:
            deadline = time.monotonic() + 150
            while tunnel.poll() is None:
                try:
                    check = psycopg2.connect(host="127.0.0.1",port=15432,user="datn_view",
                        password=env["DB_PASSWORD"],dbname="air_quality",connect_timeout=3)
                    with check.cursor() as cur:
                        cur.execute("SET TRANSACTION READ ONLY")
                        report = []
                        for table in TABLES:
                            cur.execute(f"SELECT count(*) FROM {table}")
                            report.append(f"{table}: {cur.fetchone()[0]}")
                        cur.execute("SELECT max(ts), now() - max(ts) FROM measurements")
                        report.append(f"Latest UTC and age: {cur.fetchone()}")
                        cur.execute("SELECT max(issued_at) FROM forecasts WHERE run_source='cli'")
                        report.append(f"Latest CLI: {cur.fetchone()[0]}")
                        print("\n".join(report),flush=True)
                        (PRIVATE/"verified-vps.txt").write_text("\n".join(report))
                    check.close()
                    break
                except psycopg2.OperationalError:
                    if time.monotonic() > deadline:
                        raise
                    time.sleep(1)
            if tunnel.poll() is not None:
                raise RuntimeError("SSH tunnel failed")
            if running():
                webbrowser.open("http://127.0.0.1:8502")
                tunnel.wait()
                return
            subprocess.run([sys.executable,"-m","streamlit","run","dashboard/app.py",
                            "--server.address","127.0.0.1","--server.port","8502"],env=env,check=True)
        finally:
            tunnel.terminate()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("action",choices=["deploy","sync","dashboard","snapshot","firmware"])
    action = ap.parse_args().action
    if action == "snapshot":
        print(snapshot())
    elif action == "firmware":
        credentials()
    elif action == "deploy":
        deploy()
    elif action == "sync":
        deploy(sync_only=True)
    else:
        dashboard()
