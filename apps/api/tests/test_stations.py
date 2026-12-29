from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from apps.api.app.main import app
from apps.api.app.modules.stations import repository

client = TestClient(app)
root = "/api/v1/stations/node01/"
now = datetime.now(timezone.utc).replace(microsecond=0)


def batch():
    return [dict(issued=now.isoformat(), origin=now.isoformat(), horizon=h,
                 time=(now + timedelta(hours=h)).isoformat(), pm=12, band=56)
            for h in range(1, 25)]


def feed(monkeypatch, value):
    monkeypatch.setattr(repository, "read", lambda *args: value)


def test_snapshot(monkeypatch):
    feed(monkeypatch, dict(latest=dict(time=now.isoformat(), pm25=9, pm10=15, temp=None, hum=75),
                           hourly=None, forecasts=batch(), history=[]))
    r = client.get(root + "snapshot")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert r.json()["latest"]["aqi"] == 50
    assert r.json()["latest"]["temp"] is None
    assert len(r.json()["forecasts"]) == 24


@pytest.mark.parametrize("problem", ["short", "duplicate", "mixed", "target", "backfill", "future"])
def test_invalid_batch_preserves_measurements(monkeypatch, problem):
    rows = batch()
    if problem == "short":
        rows.pop()
    elif problem == "duplicate":
        rows[-1] = rows[0]
    elif problem == "mixed":
        rows[2]["issued"] = (now - timedelta(minutes=1)).isoformat()
    elif problem == "target":
        rows[4]["time"] = now.isoformat()
    elif problem == "backfill":
        rows[3]["run_source"] = "backfill"
    else:
        for row in rows:
            row["issued"] = (now + timedelta(minutes=2)).isoformat()
    feed(monkeypatch, dict(latest=None, hourly=dict(time=now.isoformat(), aqi=42),
                           forecasts=rows, history=[]))
    data = client.get(root + "snapshot").json()
    assert data["forecasts"] == [] and data["hourly"]["aqi"] == 42


def test_late_sample(monkeypatch):
    feed(monkeypatch, dict(latest=dict(time=(now - timedelta(seconds=121)).isoformat(),
                                       pm25=7, pm10=10), status="unavailable"))
    assert client.get(root + "dust").json()["latest"] is None


def test_missing_database(monkeypatch):
    monkeypatch.delenv("STATION_ORIGIN", raising=False)
    monkeypatch.delenv("STATION_DSN", raising=False)
    assert client.get(root + "snapshot").status_code == 503
    assert client.get("/api/v1/stations/node02/dust").status_code == 404


def test_day(monkeypatch):
    assert client.get(root + "history?day=2026-02-30").status_code == 422
    assert client.get(root + "history?day=1700000000").status_code == 422
    feed(monkeypatch, dict(day="2026-12-29", history=[], chart=[]))
    assert client.get(root + "history?day=2026-12-29").json()["history"] == []
    assert repository.day_start("2026-12-29").astimezone(timezone.utc).isoformat() == "2026-12-28T17:00:00+00:00"


def test_shap_never_invalidates_forecast(monkeypatch):
    rows = batch()
    rows[0]["shap"] = {"base": 10, "effects": {"pm25": 2}}
    rows[1]["shap"] = {"base": 10, "effects": {"pm25": 7}}
    rows[2]["shap"] = {"invalid": True}
    feed(monkeypatch, dict(latest=None, hourly=None, forecasts=rows, history=[]))
    points = client.get(root + "snapshot").json()["forecasts"]
    assert len(points) == 24
    assert points[0]["shap"]["base"] == 10
    assert points[1]["shap"] is None and points[2]["shap"] is None


def test_shap_cache_tied_to_issue(monkeypatch, tmp_path):
    import json
    monkeypatch.setenv("NHIPTHO_STATE", str(tmp_path))
    path = tmp_path / "mobile-shap.json"
    path.write_text(json.dumps({"issued": now.isoformat(), "items": {"1": {"base": 10}}}))
    assert repository.cached_effects(now)["1"]["base"] == 10
    assert repository.cached_effects(now + timedelta(hours=1)) == {}


def test_remote_contract(monkeypatch):
    import httpx
    monkeypatch.delenv("STATION_DSN", raising=False)
    monkeypatch.setenv("STATION_ORIGIN", "https://example.invalid")

    def mock_get(url, **options):
        assert url == "https://example.invalid/station/node01"
        assert options["follow_redirects"] is False
        return httpx.Response(200, request=httpx.Request("GET", url),
                              json=dict(latest=None, hourly=None, forecasts=batch(), history=[],
                                        quality={"1": {"samples": 12, "p90": None, "mae": 5}}))
    monkeypatch.setattr(repository.httpx, "get", mock_get)
    result = client.get(root + "snapshot").json()
    assert result["quality"]["1"]["samples"] == 12
    assert result["forecasts"][0]["run_source"] is None
