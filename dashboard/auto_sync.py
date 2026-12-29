"""Tự đồng bộ dữ liệu từ Pi: chạy một lần ngay khi mở web (web đợi), rồi định kỳ."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

import streamlit as st

ROOT = Path(__file__).resolve().parent.parent

PI_CONFIG = ROOT / "pi.local.json"
INTERVAL_SECONDS = 120

STEPS = [
    ("Nạp vào DB", [sys.executable, "logger/import_csv.py"]),
    ("Chạy QC", [sys.executable, "src/qc.py"]),
]


def _run_once(status: dict) -> None:
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    try:
        pi = json.loads(PI_CONFIG.read_text(encoding="utf-8-sig"))
        source = f"{pi['user']}@{pi['hosts'][0]}:~/DATN/data/raw/*.csv"
        (ROOT / "data/raw_pi").mkdir(parents=True, exist_ok=True)
        pull = ("Kéo dữ liệu từ Pi", ["scp", "-o", "BatchMode=yes", "-o",
                                      "ConnectTimeout=10", source, "data/raw_pi/"])
        for name, cmd in [pull, *STEPS]:
            result = subprocess.run(
                cmd, cwd=ROOT, env=env, capture_output=True, text=True,
                encoding="utf-8", errors="replace", timeout=180,
            )
            if result.returncode != 0:
                detail = (result.stderr or result.stdout).strip()[-400:]
                raise RuntimeError(f"{name}: {detail}")
        status.update(ok_at=datetime.now(), error=None)
    except Exception as exc:
        status["error"] = str(exc)


def _loop(status: dict) -> None:
    while True:
        time.sleep(INTERVAL_SECONDS)
        _run_once(status)


@st.cache_resource(show_spinner="Đang đồng bộ dữ liệu mới nhất từ Pi...")
def ensure_synced() -> dict:
    """Lần đầu: đồng bộ xong rồi mới trả về (web chờ). Sau đó chạy nền định kỳ."""
    status = {"ok_at": None, "error": None}
    if os.getenv("NHIPTHO_EXTERNAL_SYNC") == "1" or not PI_CONFIG.exists():
        return status
    _run_once(status)
    threading.Thread(target=_loop, args=(status,), daemon=True).start()
    return status


@st.fragment(run_every=10)
def show_sync_status() -> None:
    status = ensure_synced()
    ok_at = status["ok_at"]
    last = ok_at.strftime("%d/%m/%Y %H:%M:%S") if ok_at else "chưa có"
    if status["error"]:
        st.error(f"Đồng bộ lỗi. Lần thành công gần nhất: {last}")
        st.code(status["error"], language=None)
    elif ok_at:
        st.caption(f"Đã đồng bộ từ Pi lúc {last}")
