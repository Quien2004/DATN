"""Chen dong do thoi gian vao dashboard/app.py. Chay: python add_timing.py"""
import shutil
from pathlib import Path

APP = Path("dashboard/app.py")
BACKUP = Path("dashboard/app_truoc_khi_do.py")

HELPER = '''import time

_t = time.perf_counter()


def mark(name):
    global _t
    now = time.perf_counter()
    print(f"[TIME] {name}: {now - _t:.2f}s", flush=True)
    _t = now

'''

# (dau dong can tim, "after"/"before", ten buoc)
STEPS = [
    ("def render_app(", "after", "import"),
    ("bundles = get_cached_xgb_bundles()", "after", "load model"),
    ("daily_df, err5 = fetch_aqi_daily(", "after", "query DB"),
    ("ext_wx_df, wx_warn = get_cached_weather()", "after", "thoi tiet"),
    ("forecast_res = predict_from_node_history(", "after", "du bao"),
    ("with b_sim:", "before", "bieu do"),
    ('if __name__ == "__main__":', "before", "phan cuoi"),
]

src = APP.read_text(encoding="utf-8-sig")
if "def mark(" in src:
    raise SystemExit("app.py da co ham mark, khong chen them.")

lines = src.splitlines(keepends=True)


def find(prefix):
    hits = [i for i, s in enumerate(lines) if s.strip().startswith(prefix)]
    if len(hits) != 1:
        raise SystemExit(f"Tim thay {len(hits)} dong '{prefix}', chua sua gi ca.")
    return hits[0]


for prefix, where, name in STEPS:
    i = find(prefix)
    lines.insert(i + 1 if where == "after" else i, f'    mark("{name}")\n')

# Sua luon loi cache: lam tron thoi gian ve phut
i = find("now_utc = datetime.now(")
lines[i] = lines[i].replace("replace(microsecond=0)", "replace(second=0, microsecond=0)")

i = find("from __future__ import annotations")
lines.insert(i + 1, "\n" + HELPER)

out = "".join(lines)
compile(out, str(APP), "exec")  # loi cu phap thi dung, khong ghi file
shutil.copy(APP, BACKUP)
APP.write_text(out, encoding="utf-8")
print(f"Xong. Ban cu luu tai {BACKUP}")