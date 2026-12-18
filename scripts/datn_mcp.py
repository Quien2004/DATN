"""Project-only stdio tools. No arbitrary SQL, remote commands or file paths."""
import json
import subprocess
import sys
from contextlib import closing
from pathlib import Path
from typing import Literal

import psycopg2
from dotenv import dotenv_values
from mcp.server.fastmcp import FastMCP
from psycopg2 import sql
from psycopg2.extras import RealDictCursor

ROOT = Path(__file__).resolve().parents[1]
TABLES = {
    "measurements": "ts", "agg_1min": "ts_minute", "aqi_hourly": "ts_hour",
    "aqi_daily": "date_local", "forecasts": "issued_at",
}
mode = sys.argv[1]
server = FastMCP("datn_" + mode)

if mode == "postgres":
    @server.tool()
    def latest_rows(
        table: Literal["measurements", "agg_1min", "aqi_hourly", "aqi_daily", "forecasts"],
        limit: int = 5, device: str = "node01",
    ) -> list[dict]:
        """Read up to 100 newest records for a device in a DATN table."""
        if not 1 <= limit <= 100:
            raise ValueError("limit must be 1..100")
        cfg = dotenv_values(ROOT / ".env")
        with closing(psycopg2.connect(
            host="127.0.0.1", port=5433, dbname=cfg["DB_NAME"],
            user=cfg["DB_USER"], password=cfg["DB_PASSWORD"], connect_timeout=5,
            options="-c default_transaction_read_only=on -c statement_timeout=5000",
        )) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql.SQL(
                "SELECT * FROM public.{} WHERE device_id = %s ORDER BY {} DESC LIMIT %s"
            ).format(sql.Identifier(table), sql.Identifier(TABLES[table])), (device, limit))
            return [dict(row) for row in cur.fetchall()]

elif mode == "pi":
    @server.tool()
    def pi_status() -> str:
        """Read Pi uptime, disk space and latest sensor sample over SSH."""
        pi = json.loads((ROOT / "pi.local.json").read_text(encoding="utf-8-sig"))
        result = subprocess.run([
            r"C:\Windows\System32\OpenSSH\ssh.exe", "-T", "-o", "BatchMode=yes",
            "-o", "StrictHostKeyChecking=yes", "-o", "UpdateHostKeys=no",
            "-o", "ConnectTimeout=5", "-o", "ClearAllForwardings=yes",
            "--", f"{pi['user']}@{pi['hosts'][0]}",
            'cd ~/DATN/data/raw && uptime && df -h . && '
            'set -- 20??-??-??.csv && for f do :; done && tail -n 1 "$f"',
        ], stdin=subprocess.DEVNULL, capture_output=True, timeout=12,
            text=True, encoding="utf-8", errors="replace")
        if result.returncode:
            raise RuntimeError(f"SSH exit {result.returncode}: {result.stderr[:300]}")
        return result.stdout
else:
    raise ValueError("Expected postgres or pi")

server.run(transport="stdio")
