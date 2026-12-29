"""Authentication storage. Never use the station DSN for writes."""
import os
import re
import sqlite3
import time
from contextlib import closing, contextmanager
from pathlib import Path

import psycopg2
from argon2 import PasswordHasher
from argon2.low_level import Type
from cryptography.fernet import Fernet

HASHER = PasswordHasher(type=Type.ID, memory_cost=65536, time_cost=3, parallelism=2)
SCHEMA = (
    """CREATE TABLE IF NOT EXISTS nt_accounts (
        login TEXT PRIMARY KEY, password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin','viewer')),
        enabled INTEGER NOT NULL DEFAULT 1, otp TEXT, last_step BIGINT NOT NULL DEFAULT -1,
        revision INTEGER NOT NULL DEFAULT 1)""",
    """CREATE TABLE IF NOT EXISTS nt_sessions (
        digest TEXT PRIMARY KEY, login TEXT NOT NULL REFERENCES nt_accounts(login) ON DELETE CASCADE,
        expires BIGINT NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS nt_session_expiry ON nt_sessions(expires)",
    """CREATE TABLE IF NOT EXISTS nt_limits (
        bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_ts BIGINT NOT NULL)""",
)


def local():
    return os.getenv("APP_ENV") == "local" and not os.getenv("AUTH_DSN")


def origin():
    if local():
        return "http://127.0.0.1:3000"
    url = os.getenv("APP_ORIGIN", "")
    if not re.fullmatch(r"https://[a-zA-Z0-9.-]+(:[0-9]+)?", url):
        raise RuntimeError("APP_ORIGIN phải là HTTPS, không có đường dẫn")
    return url


def otp_box():
    key = os.getenv("AUTH_OTP_KEY")
    if not key:
        raise RuntimeError("Chưa cấu hình AUTH_OTP_KEY")
    return Fernet(key.encode())


def validate_login(raw):
    name = raw.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9._+-]{2,63}|[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}", name) or len(name)>160:
        raise ValueError("Dùng email hoặc tên 3–64 ký tự không dấu, bắt đầu bằng chữ hoặc số.")
    return name


def hash_password(password):
    if not 12 <= len(password) <= 128 or not password.strip():
        raise ValueError("Mật khẩu cần từ 12 đến 128 ký tự và không được chỉ có khoảng trắng.")
    return HASHER.hash(password)


@contextmanager
def transaction():
    if local():
        path = Path(os.getenv("AUTH_SQLITE", str(Path.home()/".nhiptho"/"accounts.sqlite3")))
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        db = sqlite3.connect(path, timeout=5)
        db.execute("PRAGMA foreign_keys=ON")
    else:
        dsn = os.getenv("AUTH_DSN")
        if os.getenv("APP_ENV") != "production" or not dsn or dsn == os.getenv("STATION_DSN"):
            raise RuntimeError("Cần APP_ENV và AUTH_DSN riêng cho quản trị")
        db = psycopg2.connect(dsn, connect_timeout=4, options="-c statement_timeout=5000")
    with closing(db), db, closing(db.cursor()) as cur:
        def execute(sql, params=()):
            cur.execute(sql.replace("?", "%s") if isinstance(db, psycopg2.extensions.connection) else sql, params)
            return cur
        if isinstance(db, sqlite3.Connection):
            for statement in SCHEMA:
                execute(statement)
        yield execute


def initialize():
    with transaction() as query:
        for statement in SCHEMA:
            query(statement)


def create(login, password, role, *, first=False):
    login = validate_login(login)
    if role not in ("admin", "viewer"):
        raise ValueError("Vai trò không hợp lệ")
    encoded = hash_password(password)
    with transaction() as query:
        if first:
            if not local():
                raise ValueError("Khởi tạo qua trình duyệt chỉ dành cho bản cá nhân")
            # Serialize two concurrent first-run submissions before checking emptiness.
            query("BEGIN IMMEDIATE")
            if query("SELECT 1 FROM nt_accounts LIMIT 1").fetchone():
                raise ValueError("Tài khoản đầu tiên đã được tạo. Hãy đăng nhập.")
        result = query("""INSERT INTO nt_accounts(login,password_hash,role)
                          VALUES(?,?,?) ON CONFLICT(login) DO NOTHING""", (login, encoded, role))
        if not result.rowcount:
            raise ValueError("Tên đăng nhập đã tồn tại")


def update(login, operation, value=None):
    changes = {
        "reset": "password_hash=?", "role": "role=?", "enable": "enabled=1",
        "disable": "enabled=0", "otp": "otp=?, last_step=-1",
    }
    change = changes[operation]
    login = validate_login(login)
    with transaction() as query:
        args = (value, login) if "?" in change else (login,)
        if not query("UPDATE nt_accounts SET "+change+", revision=revision+1 WHERE login=?", args).rowcount:
            raise ValueError("Không tìm thấy tài khoản")
        query("DELETE FROM nt_sessions WHERE login=?", (login,))
        query("DELETE FROM nt_limits WHERE bucket=?", ("user:"+login,))


def reserve(login, ip):
    """Count attempts before expensive Argon2 work, shared across API workers."""
    now = int(time.time())
    with transaction() as query:
        query("DELETE FROM nt_limits WHERE until_ts<=?", (now,))
        query("DELETE FROM nt_sessions WHERE expires<=?", (now,))
        for bucket, limit in (("ip:"+ip,30), ("user:"+login,6)):
            result = query("""INSERT INTO nt_limits(bucket,attempts,until_ts) VALUES(?,1,?)
                ON CONFLICT(bucket) DO UPDATE SET attempts=nt_limits.attempts+1
                RETURNING attempts""", (bucket, now+300))
            if result.fetchone()[0] > limit:
                return False
    return True
