"""Import daily sensor CSV files into PostgreSQL `measurements` table.

Idempotent: uses `INSERT ... ON CONFLICT (device_id, ts) DO NOTHING`, so
re-running on the same CSV files never creates duplicates or alters existing rows.
Reads DB credentials from `.env` (never prints DB_PASSWORD).

Usage:
    python logger/import_csv.py [PATH ...]
Default path when none provided: data/raw_pi
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import psycopg2
from dotenv import load_dotenv
from psycopg2.extras import execute_values

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = PROJECT_ROOT / ".env"
DEFAULT_CSV_DIR = PROJECT_ROOT / "data" / "raw_pi"

INSERT_SQL = """
INSERT INTO measurements (ts, device_id, pm25, pm10, temp, hum)
VALUES %s
ON CONFLICT (device_id, ts) DO NOTHING;
"""


def _load_db_config(env_path: Path = ENV_PATH) -> dict[str, Any]:
    load_dotenv(dotenv_path=env_path)
    required = ("DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME")
    missing = [k for k in required if not os.getenv(k, "").strip()]
    if missing:
        raise ValueError(f"Missing required DB variables in {env_path.name}: {', '.join(missing)}")
    return {
        "host": os.getenv("DB_HOST", "").strip(),
        "port": int(os.getenv("DB_PORT", "").strip()),
        "user": os.getenv("DB_USER", "").strip(),
        "password": os.getenv("DB_PASSWORD", ""),
        "dbname": os.getenv("DB_NAME", "").strip(),
    }


def _parse_float(val: str) -> Optional[float]:
    s = val.strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _collect_csv_files(paths: list[str]) -> list[Path]:
    files: list[Path] = []
    for raw_p in paths:
        p = Path(raw_p)
        if p.is_file() and p.suffix.lower() == ".csv":
            files.append(p)
        elif p.is_dir():
            # Only import daily logger CSVs (YYYY-MM-DD.csv), skip external_*.csv
            for f in sorted(p.glob("*.csv")):
                if f.name[:4].isdigit() and len(f.stem) == 10 and f.stem[4] == "-":
                    files.append(f)
    # Deduplicate preserving order
    seen: set[Path] = set()
    unique: list[Path] = []
    for f in files:
        rf = f.resolve()
        if rf not in seen:
            seen.add(rf)
            unique.append(f)
    return unique


def _read_csv_rows(csv_path: Path) -> list[tuple[Any, ...]]:
    rows: list[tuple[Any, ...]] = []
    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        if not reader.fieldnames or not {"ts", "device_id"}.issubset(set(reader.fieldnames)):
            return rows
        for rec in reader:
            ts_raw = (rec.get("ts") or "").strip()
            dev = (rec.get("device_id") or "").strip()
            if not ts_raw or not dev:
                continue
            try:
                ts = datetime.fromisoformat(ts_raw)
            except ValueError:
                continue
            rows.append(
                (
                    ts,
                    dev,
                    _parse_float(rec.get("pm25") or ""),
                    _parse_float(rec.get("pm10") or ""),
                    _parse_float(rec.get("temp") or ""),
                    _parse_float(rec.get("hum") or ""),
                )
            )
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Import daily sensor CSV files into PostgreSQL measurements (ON CONFLICT DO NOTHING)."
    )
    parser.add_argument(
        "paths",
        nargs="*",
        default=[str(DEFAULT_CSV_DIR)],
        help="CSV file(s) or directory(ies) to import (default: data/raw_pi).",
    )
    args = parser.parse_args()

    csv_files = _collect_csv_files(args.paths)
    if not csv_files:
        print("[INFO] Khong tim thay file CSV ngay (YYYY-MM-DD.csv) de nap.")
        return 0

    try:
        cfg = _load_db_config()
    except Exception as exc:
        print(f"[ERROR] Cau hinh .env loi: {exc}", file=sys.stderr)
        return 1

    secret = cfg["password"]
    try:
        conn = psycopg2.connect(
            host=cfg["host"],
            port=cfg["port"],
            dbname=cfg["dbname"],
            user=cfg["user"],
            password=secret,
            connect_timeout=5,
        )
    except Exception as exc:
        safe = str(exc).replace(secret, "***") if secret else str(exc)
        print(f"[WARN] Khong ket noi duoc PostgreSQL tren laptop (Docker da bat chua?): {safe}")
        return 2

    total_read = 0
    total_inserted = 0
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM measurements;")
            before_count = int(cur.fetchone()[0])

            for csv_path in csv_files:
                rows = _read_csv_rows(csv_path)
                total_read += len(rows)
                if not rows:
                    continue
                execute_values(cur, INSERT_SQL, rows, page_size=2000)

            conn.commit()
            cur.execute("SELECT COUNT(*) FROM measurements;")
            after_count = int(cur.fetchone()[0])
            total_inserted = after_count - before_count

        print(
            f"[OK] Da doc {len(csv_files)} file CSV ({total_read:,} dong) -> "
            f"nap moi {total_inserted:,} dong vao measurements (tong hien tai: {after_count:,})."
        )
        return 0
    except Exception as exc:
        conn.rollback()
        safe = str(exc).replace(secret, "***") if secret else str(exc)
        print(f"[ERROR] Loi nap CSV vao PostgreSQL: {safe}", file=sys.stderr)
        return 1
    finally:
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
