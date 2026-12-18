"""Serial logger for ESP8266 air-quality sensor readings.

Reads JSON lines from a serial port (115200 baud), attaches UTC timestamps
(truncated to seconds) and DEVICE_ID, appends each record to a daily UTC CSV
file (flushed per row), and inserts into PostgreSQL via a non-blocking worker
with automatic reconnection and a bounded in-memory backfill queue.
"""

from __future__ import annotations

import csv
import json
import math
import os
import signal
import sys
import threading
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Optional, TextIO

import psycopg2
import serial
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = PROJECT_ROOT / ".env"
RAW_DATA_DIR = PROJECT_ROOT / "data" / "raw"

BAUDRATE = 115200
SERIAL_TIMEOUT_SEC = 1.0
SERIAL_RECONNECT_DELAY_SEC = 3.0

DB_CONNECT_TIMEOUT_SEC = 3
DB_RECONNECT_DELAY_SEC = 3.0
DB_MAX_QUEUE_SIZE = 5000
DB_SHUTDOWN_DRAIN_SEC = 2.0

SENSOR_FIELDS = ("pm25", "pm10", "temp", "hum")
CSV_HEADER = ("ts", "device_id", "pm25", "pm10", "temp", "hum")

INSERT_SQL = """
INSERT INTO measurements (ts, device_id, pm25, pm10, temp, hum)
VALUES (%s, %s, %s, %s, %s, %s)
ON CONFLICT (device_id, ts) DO NOTHING;
"""


@dataclass(frozen=True)
class Config:
    serial_port: str
    device_id: str
    db_host: str
    db_port: int
    db_user: str
    db_password: str
    db_name: str


@dataclass(frozen=True)
class Measurement:
    ts: datetime
    device_id: str
    pm25: Optional[float]
    pm10: Optional[float]
    temp: Optional[float]
    hum: Optional[float]

    @property
    def ts_iso(self) -> str:
        return self.ts.isoformat()

    def format_values(self) -> str:
        return (
            f"ts={self.ts_iso} device={self.device_id} "
            f"pm25={self.pm25} pm10={self.pm10} temp={self.temp} hum={self.hum}"
        )


class ConsoleLogger:
    """Thread-safe console logger that masks the DB password if it ever appears."""

    def __init__(self, secret_to_mask: str = "") -> None:
        self._lock = threading.Lock()
        self._secret = secret_to_mask

    def _sanitize(self, message: str) -> str:
        if self._secret:
            return message.replace(self._secret, "***")
        return message

    def log(self, level: str, message: str) -> None:
        now = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
        safe_msg = self._sanitize(message)
        with self._lock:
            print(f"[{now}] [{level}] {safe_msg}", flush=True)


def load_config(env_path: Path = ENV_PATH) -> Config:
    """Load and validate required environment variables from .env."""
    load_dotenv(dotenv_path=env_path)

    required_vars = (
        "SERIAL_PORT",
        "DEVICE_ID",
        "DB_HOST",
        "DB_PORT",
        "DB_USER",
        "DB_PASSWORD",
        "DB_NAME",
    )
    missing = [name for name in required_vars if not os.getenv(name, "").strip()]
    if missing:
        raise ValueError(
            f"Missing required environment variables in {env_path.name}: "
            f"{', '.join(missing)}"
        )

    raw_port = os.getenv("DB_PORT", "").strip()
    try:
        db_port = int(raw_port)
    except ValueError as exc:
        raise ValueError(f"Invalid DB_PORT value: {raw_port!r}") from exc

    return Config(
        serial_port=os.getenv("SERIAL_PORT", "").strip(),
        device_id=os.getenv("DEVICE_ID", "").strip(),
        db_host=os.getenv("DB_HOST", "").strip(),
        db_port=db_port,
        db_user=os.getenv("DB_USER", "").strip(),
        db_password=os.getenv("DB_PASSWORD", ""),
        db_name=os.getenv("DB_NAME", "").strip(),
    )


def utc_now_truncated() -> datetime:
    """Return current UTC datetime truncated to whole seconds."""
    return datetime.now(timezone.utc).replace(microsecond=0)


def _parse_numeric_or_none(value: Any) -> tuple[bool, Optional[float]]:
    """Validate a JSON value as null or a finite number (excluding bool)."""
    if value is None:
        return True, None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False, None
    if not math.isfinite(value):
        return False, None
    return True, value


def parse_sensor_line(raw_line: bytes) -> Optional[dict[str, Optional[float]]]:
    """Parse a raw serial line if it starts with '{' and is valid sensor JSON.

    Non-JSON lines, boot garbage, and malformed payloads return None silently.
    """
    text = raw_line.decode("utf-8", errors="ignore").strip()
    if not text.startswith("{"):
        return None

    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        return None

    if not isinstance(payload, dict):
        return None

    if not any(field in payload for field in SENSOR_FIELDS):
        return None

    parsed: dict[str, Optional[float]] = {}
    for field in SENSOR_FIELDS:
        ok, num = _parse_numeric_or_none(payload.get(field))
        if not ok:
            return None
        parsed[field] = num
    return parsed


class CsvDailyWriter:
    """Appends measurements to daily UTC CSV files, flushing after every row."""

    def __init__(self, base_dir: Path = RAW_DATA_DIR) -> None:
        self._base_dir = base_dir
        self._current_date: Optional[str] = None
        self._file: Optional[TextIO] = None
        self._writer: Optional[Any] = None

    def _ensure_open(self, date_str: str) -> Path:
        self._base_dir.mkdir(parents=True, exist_ok=True)
        target_path = self._base_dir / f"{date_str}.csv"

        if (
            self._file is not None
            and self._current_date == date_str
            and target_path.exists()
        ):
            return target_path

        self.close()

        needs_header = (not target_path.exists()) or (target_path.stat().st_size == 0)
        self._file = target_path.open("a", encoding="utf-8", newline="")
        self._writer = csv.writer(self._file)
        if needs_header:
            self._writer.writerow(CSV_HEADER)
            self._file.flush()

        self._current_date = date_str
        return target_path

    def write(self, measurement: Measurement) -> Path:
        date_str = measurement.ts.strftime("%Y-%m-%d")
        try:
            path = self._ensure_open(date_str)
            assert self._writer is not None and self._file is not None
            self._writer.writerow(
                [
                    measurement.ts_iso,
                    measurement.device_id,
                    "" if measurement.pm25 is None else measurement.pm25,
                    "" if measurement.pm10 is None else measurement.pm10,
                    "" if measurement.temp is None else measurement.temp,
                    "" if measurement.hum is None else measurement.hum,
                ]
            )
            self._file.flush()
            return path
        except Exception:
            self.close()
            raise

    def close(self) -> None:
        if self._file is not None:
            try:
                self._file.flush()
            except Exception:
                pass
            try:
                self._file.close()
            except Exception:
                pass
        self._file = None
        self._writer = None
        self._current_date = None


class DbWriter:
    """Background PostgreSQL writer with non-blocking reconnect and bounded queue."""

    def __init__(
        self,
        config: Config,
        logger: ConsoleLogger,
        stop_event: threading.Event,
        max_queue_size: int = DB_MAX_QUEUE_SIZE,
    ) -> None:
        self._config = config
        self._logger = logger
        self._stop_event = stop_event
        self._max_queue_size = max_queue_size

        self._cond = threading.Condition()
        self._queue: Deque[Measurement] = deque()
        self._conn: Optional[Any] = None
        self._thread = threading.Thread(
            target=self._run, name="db-writer", daemon=False
        )

    def start(self) -> None:
        self._thread.start()

    def enqueue(self, measurement: Measurement) -> None:
        dropped: Optional[Measurement] = None
        with self._cond:
            if len(self._queue) >= self._max_queue_size:
                dropped = self._queue.popleft()
            self._queue.append(measurement)
            self._cond.notify()

        if dropped is not None:
            self._logger.log(
                "WARN",
                f"DB queue full ({self._max_queue_size}); "
                f"dropped oldest record ({dropped.format_values()})",
            )

    def stop_and_join(self) -> None:
        with self._cond:
            self._cond.notify_all()
        if self._thread.is_alive():
            self._thread.join(timeout=DB_CONNECT_TIMEOUT_SEC + DB_SHUTDOWN_DRAIN_SEC + 1.0)

    def _queue_len(self) -> int:
        with self._cond:
            return len(self._queue)

    def _close_conn(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception:
                pass
            self._conn = None

    def _connect(self) -> bool:
        try:
            self._conn = psycopg2.connect(
                host=self._config.db_host,
                port=self._config.db_port,
                dbname=self._config.db_name,
                user=self._config.db_user,
                password=self._config.db_password,
                connect_timeout=DB_CONNECT_TIMEOUT_SEC,
            )
            pending = self._queue_len()
            extra = f" (backfilling {pending} queued row(s))" if pending > 0 else ""
            self._logger.log(
                "INFO",
                f"Connected to PostgreSQL at "
                f"{self._config.db_host}:{self._config.db_port}/{self._config.db_name}{extra}",
            )
            return True
        except Exception as exc:
            self._close_conn()
            pending = self._queue_len()
            self._logger.log(
                "ERROR",
                f"DB connection failed: {exc} | "
                f"retrying in {DB_RECONNECT_DELAY_SEC:.0f}s (queued={pending})",
            )
            return False

    def _insert_one(self, item: Measurement) -> None:
        assert self._conn is not None
        with self._conn.cursor() as cur:
            cur.execute(
                INSERT_SQL,
                (
                    item.ts,
                    item.device_id,
                    item.pm25,
                    item.pm10,
                    item.temp,
                    item.hum,
                ),
            )
        self._conn.commit()

    def _run(self) -> None:
        shutdown_deadline: Optional[float] = None
        try:
            while True:
                if self._stop_event.is_set():
                    if self._conn is None or self._queue_len() == 0:
                        break
                    if shutdown_deadline is None:
                        shutdown_deadline = time.monotonic() + DB_SHUTDOWN_DRAIN_SEC
                    elif time.monotonic() >= shutdown_deadline:
                        break

                if self._conn is None:
                    if not self._connect():
                        self._stop_event.wait(DB_RECONNECT_DELAY_SEC)
                        continue

                with self._cond:
                    while not self._queue and not self._stop_event.is_set():
                        self._cond.wait(timeout=0.5)
                    if not self._queue:
                        if self._stop_event.is_set():
                            break
                        continue
                    item = self._queue[0]
                    queued_before = len(self._queue)

                try:
                    self._insert_one(item)
                except psycopg2.DataError as exc:
                    self._logger.log(
                        "ERROR",
                        f"DB data error for ({item.format_values()}): {exc}; skipping row",
                    )
                    if self._conn is not None:
                        try:
                            self._conn.rollback()
                        except Exception:
                            self._close_conn()
                    with self._cond:
                        if self._queue and self._queue[0] is item:
                            self._queue.popleft()
                except Exception as exc:
                    if self._conn is not None:
                        try:
                            self._conn.rollback()
                        except Exception:
                            pass
                    self._close_conn()
                    self._logger.log(
                        "ERROR",
                        f"DB write failed: {exc} | "
                        f"retrying in {DB_RECONNECT_DELAY_SEC:.0f}s "
                        f"(queued={self._queue_len()})",
                    )
                    self._stop_event.wait(DB_RECONNECT_DELAY_SEC)
                else:
                    with self._cond:
                        if self._queue and self._queue[0] is item:
                            self._queue.popleft()
                        remaining = len(self._queue)
                    suffix = (
                        f" (backfill, remaining={remaining})"
                        if queued_before > 1
                        else ""
                    )
                    self._logger.log("DB OK", f"{item.format_values()}{suffix}")
        finally:
            self._close_conn()
            leftover = self._queue_len()
            if leftover > 0:
                self._logger.log(
                    "WARN",
                    f"Exiting with {leftover} unsent DB row(s) in memory "
                    "(already saved in CSV).",
                )


def run_serial_loop(
    config: Config,
    logger: ConsoleLogger,
    csv_writer: CsvDailyWriter,
    db_writer: DbWriter,
    stop_event: threading.Event,
) -> None:
    """Continuously read serial port, write CSV, and enqueue rows for PostgreSQL."""
    ser: Optional[serial.Serial] = None
    try:
        while not stop_event.is_set():
            if ser is None:
                try:
                    ser = serial.Serial(
                        port=config.serial_port,
                        baudrate=BAUDRATE,
                        timeout=SERIAL_TIMEOUT_SEC,
                    )
                    logger.log(
                        "INFO",
                        f"Opened serial port {config.serial_port} at {BAUDRATE} baud",
                    )
                except (serial.SerialException, OSError) as exc:
                    logger.log(
                        "ERROR",
                        f"Serial open failed on {config.serial_port}: {exc} | "
                        f"retrying in {SERIAL_RECONNECT_DELAY_SEC:.0f}s",
                    )
                    stop_event.wait(SERIAL_RECONNECT_DELAY_SEC)
                    continue

            try:
                raw_line = ser.readline()
            except (serial.SerialException, OSError) as exc:
                logger.log(
                    "ERROR",
                    f"Serial read failed on {config.serial_port}: {exc} | "
                    f"reconnecting in {SERIAL_RECONNECT_DELAY_SEC:.0f}s",
                )
                try:
                    ser.close()
                except Exception:
                    pass
                ser = None
                stop_event.wait(SERIAL_RECONNECT_DELAY_SEC)
                continue

            if not raw_line:
                continue

            try:
                parsed = parse_sensor_line(raw_line)
                if parsed is None:
                    continue

                measurement = Measurement(
                    ts=utc_now_truncated(),
                    device_id=config.device_id,
                    pm25=parsed["pm25"],
                    pm10=parsed["pm10"],
                    temp=parsed["temp"],
                    hum=parsed["hum"],
                )

                try:
                    csv_path = csv_writer.write(measurement)
                    try:
                        display_path = csv_path.relative_to(PROJECT_ROOT).as_posix()
                    except ValueError:
                        display_path = str(csv_path)
                    logger.log(
                        "CSV OK",
                        f"{measurement.format_values()} -> {display_path}",
                    )
                except Exception as exc:
                    logger.log("ERROR", f"CSV write failed: {exc}")

                db_writer.enqueue(measurement)
            except Exception as exc:
                logger.log("ERROR", f"Unexpected processing error: {exc}")
    finally:
        if ser is not None:
            try:
                ser.close()
            except Exception:
                pass


def main() -> int:
    try:
        config = load_config()
    except Exception as exc:
        print(f"[ERROR] Configuration error: {exc}", file=sys.stderr)
        return 1

    logger = ConsoleLogger(secret_to_mask=config.db_password)
    stop_event = threading.Event()

    def _handle_stop(_signum: int, _frame: Any) -> None:
        stop_event.set()

    signal.signal(signal.SIGINT, _handle_stop)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_stop)

    logger.log(
        "INFO",
        f"Starting serial logger | port={config.serial_port} baud={BAUDRATE} "
        f"device_id={config.device_id} db={config.db_user}@{config.db_host}:"
        f"{config.db_port}/{config.db_name} csv_dir={RAW_DATA_DIR}",
    )

    csv_writer = CsvDailyWriter(RAW_DATA_DIR)
    db_writer = DbWriter(config=config, logger=logger, stop_event=stop_event)
    db_writer.start()

    try:
        run_serial_loop(
            config=config,
            logger=logger,
            csv_writer=csv_writer,
            db_writer=db_writer,
            stop_event=stop_event,
        )
    except KeyboardInterrupt:
        stop_event.set()
    finally:
        logger.log("INFO", "Stopping serial logger cleanly...")
        stop_event.set()
        db_writer.stop_and_join()
        csv_writer.close()
        logger.log("INFO", "Serial logger stopped cleanly.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
