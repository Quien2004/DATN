import time

import pyotp
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from apps.api.app.main import app
from apps.api.app.modules.auth import store

BASE = "/api/v1/admin"
AUTH = BASE+"/auth"
HEADERS = {"Origin":"http://127.0.0.1:3000","X-Nhiptho":"admin"}
DATA = {"login":"operator@example.org","password":"only-in-this-test"}


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.delenv("AUTH_DSN", raising=False)
    monkeypatch.setenv("APP_ENV","local")
    monkeypatch.setenv("AUTH_SQLITE",str(tmp_path / "accounts.sqlite3"))
    monkeypatch.setenv("AUTH_OTP_KEY",Fernet.generate_key().decode())
    with TestClient(app,client=("127.0.0.1",12345),headers=HEADERS) as browser:
        yield browser


def test_bootstrap_session_signout(client):
    assert client.get(AUTH+"/session").json() == {"setup":True,"user":None}
    assert client.post(AUTH+"/setup", json={**DATA,"password":"short"}).status_code == 400
    assert client.post(AUTH+"/setup", json=DATA).status_code == 200
    assert client.post(AUTH+"/setup", json=DATA).status_code == 409
    response = client.post(AUTH+"/login", json=DATA)
    assert response.status_code == 200
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "max-age=28800" in cookie
    assert client.get(AUTH+"/session").json()["user"]["role"] == "admin"
    assert client.get(BASE+"/metrics").status_code == 200
    old = client.cookies.get("nt_local_session")
    with store.transaction() as query:
        assert query("SELECT password_hash FROM nt_accounts").fetchone()[0].startswith("$argon2id$")
        assert query("SELECT digest FROM nt_sessions").fetchone()[0] != old
    assert client.post(AUTH+"/logout",json={}).status_code == 200
    assert not client.cookies
    client.cookies.set("nt_local_session",old)
    assert client.get(BASE+"/metrics").status_code == 401


def test_role_and_revocation(client):
    store.create(DATA["login"],DATA["password"],"viewer")
    assert client.post(AUTH+"/login",json=DATA).json()["role"] == "viewer"
    assert client.get(BASE+"/metrics").status_code == 200
    assert client.get(BASE+"/hourly?day=2026-01-01&download=true").status_code == 403
    assert client.post(BASE+"/simulate",json={}).status_code == 403
    store.update(DATA["login"],"role","admin")
    assert client.get(BASE+"/metrics").status_code == 401
    assert client.post(AUTH+"/login",json=DATA).status_code == 200
    with store.transaction() as query:
        query("UPDATE nt_sessions SET expires=0")
    assert client.get(BASE+"/metrics").status_code == 401
    store.update(DATA["login"],"disable")
    assert client.post(AUTH+"/login",json=DATA).status_code == 401
    store.update(DATA["login"],"enable")
    assert client.post(AUTH+"/login",json=DATA).status_code == 200
    store.update(DATA["login"],"reset",store.hash_password("new-test-password"))
    assert client.get(BASE+"/metrics").status_code == 401
    assert client.post(AUTH+"/login",json=DATA).status_code == 401


def test_csrf_rate_limit_and_private_errors(client):
    assert client.post(AUTH+"/setup",headers={"Origin":"https://example.org"},json=DATA).status_code == 403
    assert client.post(AUTH+"/login",headers={"X-Nhiptho":""},json=DATA).status_code == 403
    bad = client.post(AUTH+"/login",json={"password":DATA["password"]})
    assert bad.status_code == 422 and DATA["password"] not in bad.text
    for _ in range(6):
        assert client.post(AUTH+"/login",json=DATA).status_code == 401
    assert client.post(AUTH+"/login",json=DATA).status_code == 429


def test_totp_single_use(client,monkeypatch):
    store.create(DATA["login"],DATA["password"],"admin")
    secret = pyotp.random_base32()
    store.update(DATA["login"],"otp",store.otp_box().encrypt(secret.encode()).decode())
    assert client.post(AUTH+"/login",json=DATA).status_code == 401
    current = int(time.time())
    monkeypatch.setattr(time,"time",lambda: current)
    verified = {**DATA,"code":pyotp.TOTP(secret).at(current)}
    assert client.post(AUTH+"/login",json=verified).status_code == 200
    assert client.post(AUTH+"/login",json=verified).status_code == 401


def test_no_public_setup_in_production(client,monkeypatch):
    monkeypatch.setenv("APP_ENV","production")
    monkeypatch.setenv("APP_ORIGIN","https://station.example")
    client.headers["origin"]="https://station.example"
    assert client.get(AUTH+"/session").json()["setup"] is False
    assert client.post(AUTH+"/setup",json=DATA).status_code == 403
    with pytest.raises(RuntimeError):
        store.initialize()
