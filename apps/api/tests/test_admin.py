import csv
import io
from datetime import date

import pytest
from fastapi.testclient import TestClient

from apps.api.app.main import app
from apps.api.app.modules.admin import router as admin
from apps.api.app.modules.auth import store

client = TestClient(app)
base = "/api/v1/admin"
auth = {"Origin":"http://127.0.0.1:3000", "X-Nhiptho":"admin"}
credentials = {"login":"operator", "password":"test-only-credential"}


@pytest.fixture(autouse=True)
def config(monkeypatch,tmp_path):
    monkeypatch.setenv("APP_ENV","local")
    monkeypatch.delenv("AUTH_DSN",raising=False)
    monkeypatch.setenv("AUTH_SQLITE",str(tmp_path/"test.sqlite3"))
    client.cookies.clear()
    store.create(credentials["login"],credentials["password"],"admin")
    assert client.post(base+"/auth/login",headers=auth,json=credentials).status_code==200


def test_default_deny(monkeypatch):
    client.cookies.clear()
    assert client.get(base + "/metrics").status_code == 401
    assert client.get(base + "/metrics", headers={"Authorization": "Bearer wrong"}).status_code == 401
    monkeypatch.setenv("ADMIN_TOKEN","test-only")
    assert client.get(base + "/metrics", headers={"Authorization":"Bearer test-only"}).status_code == 401


def test_metrics():
    result = client.get(base + "/metrics", headers=auth)
    assert result.status_code == 200 and result.headers["cache-control"] == "no-store"
    assert {m["horizon_hours"] for m in result.json()} == {"3", "6", "24"}


def test_filter_export(monkeypatch):
    rows = [dict(hour=h, minutes=n, pm25=9.5, pm10=15, temp=27, hum=67, flagged=1, gap=7)
            for h, n in [(0, 45), (1, 44), (2, 58)]]
    monkeypatch.setattr(admin, "hourly", lambda day: rows)
    url = base + "/hourly?day=2026-12-29&first=1&last=2&complete=true"
    assert client.get(url, headers=auth).json() == rows[2:]
    data = client.get(url + "&download=true", headers=auth)
    assert list(csv.DictReader(io.StringIO(data.content.decode("utf-8-sig"))))[0]["hour"] == "2"
    assert client.get(url.replace("last=2", "last=0"), headers=auth).status_code == 422


def test_simulation_missing_model(monkeypatch):
    monkeypatch.setattr(admin, "simulate", lambda **kwargs: [])
    payload = dict(pm25=10, pm10=15, temp=30, hum=50, wind=0)
    assert client.post(base + "/simulate", headers=auth, json=payload).status_code == 503
    assert client.post(base + "/simulate", headers=auth, json={**payload,"pm25":-1}).status_code == 422


def test_station_hours_only_valid_minutes(monkeypatch, tmp_path):
    from types import SimpleNamespace

    monkeypatch.delenv("STATION_DSN", raising=False)
    monkeypatch.setenv("STATION_ORIGIN", "https://station.invalid")
    monkeypatch.setattr(admin, "ROOT", tmp_path)
    assert TestClient(app).get(base + "/capabilities").status_code == 401
    assert client.get(base + "/capabilities", headers=auth).json() == {"source":"station", "simulation":[]}
    assert client.get(base + "/metrics", headers=auth).status_code == 503
    start = int(admin.day_start("2025-02-03").timestamp()) * 1000
    samples = [(start + i*60000, 10) for i in range(45)]
    samples += [(start, 55), (start-60000, 35), (start+1440*60000, 20),
                (start+61*60000, 0), (start+62*60000, -1)]
    monkeypatch.setattr(admin, "station_history", lambda *_: SimpleNamespace(history=samples))
    url = base + "/hourly?day=2025-02-03&first=0&last=1"
    assert client.get(url, headers=auth).json() == [
        {"hour":1,"minutes":1,"pm25":0,"gap":58},
        {"hour":0,"minutes":45,"pm25":11,"gap":15},
    ]
    result = client.get(url+"&complete=true&download=true", headers=auth)
    rows = list(csv.DictReader(io.StringIO(result.content.decode("utf-8-sig"))))
    assert rows == [dict(hour="0",minutes="45",pm25="11.0",gap="15")]
    samples.clear()
    assert client.get(url, headers=auth).json() == []
