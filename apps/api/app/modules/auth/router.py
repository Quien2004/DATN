import hashlib
import secrets
import time
from threading import BoundedSemaphore

import pyotp
from argon2.exceptions import VerificationError
from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, SecretStr

from . import store

PREFIX = "/api/v1/admin"
LIFETIME = 8 * 3600
DUMMY = store.HASHER.hash(secrets.token_urlsafe())
SLOTS = BoundedSemaphore(3)
router = APIRouter(prefix=PREFIX + "/auth")


def cookie():
    return "nt_local_session" if store.local() else "__Host-nt_session"


def digest(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def check_origin(request: Request):
    allowed = {store.origin()}
    if store.local():
        allowed.add("http://localhost:3000")
    if request.headers.get("origin") not in allowed or request.headers.get("x-nhiptho") != "admin":
        raise HTTPException(403, "Nguồn yêu cầu không hợp lệ")


def bootstrap_allowed(request):
    return store.local() and request.client and request.client.host in ("127.0.0.1", "::1")


def current(request: Request):
    raw = request.cookies.get(cookie())
    if not raw:
        return None
    with store.transaction() as query:
        row = query("""SELECT a.login,a.role,s.expires FROM nt_sessions s
            JOIN nt_accounts a ON s.login=a.login
            WHERE digest=? AND expires>? AND enabled=1""",
            (digest(raw), int(time.time()))).fetchone()
    return dict(login=row[0], role=row[1], expires=row[2]) if row else None


def authorize(request: Request):
    user = current(request)
    if not user:
        raise HTTPException(401, "Phiên đã hết hạn. Vui lòng đăng nhập lại.")
    if request.method != "GET":
        check_origin(request)
    return user


def require_admin(user=Depends(authorize)):
    if user["role"] != "admin":
        raise HTTPException(403, "Chỉ quản trị viên được thực hiện thao tác này")


class Credentials(BaseModel):
    login: str
    password: SecretStr
    code: str = ""


@router.get("/session")
def session(request: Request):
    setup = False
    if bootstrap_allowed(request):
        with store.transaction() as query:
            setup = not query("SELECT 1 FROM nt_accounts LIMIT 1").fetchone()
    return {"user":current(request), "setup":setup}


@router.post("/setup", dependencies=[Depends(check_origin)])
def setup(data: Credentials, request: Request):
    if not bootstrap_allowed(request):
        raise HTTPException(403, "Không cho phép tạo tài khoản tại đây")
    with store.transaction() as query:
        if query("SELECT 1 FROM nt_accounts LIMIT 1").fetchone():
            raise HTTPException(409, "Đã có tài khoản. Hãy đăng nhập.")
    try:
        store.create(data.login, data.password.get_secret_value(), "admin", first=True)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    return {"created":True}


@router.post("/login", dependencies=[Depends(check_origin)])
def login(data: Credentials, request: Request, response: Response):
    invalid = HTTPException(401, "Tên đăng nhập, mật khẩu hoặc mã xác thực không đúng.")
    try:
        name = store.validate_login(data.login)
    except ValueError:
        raise invalid from None
    password = data.password.get_secret_value()
    if len(password)>128 or len(data.code)>6:
        raise invalid
    ip = request.client.host if request.client else "unknown"
    if not store.reserve(name,ip) or not SLOTS.acquire(blocking=False):
        raise HTTPException(429, "Quá nhiều lần thử. Vui lòng thử lại sau 5 phút.")
    try:
        with store.transaction() as query:
            account = query("""SELECT password_hash,role,otp,revision FROM nt_accounts
                               WHERE login=? AND enabled=1""", (name,)).fetchone()
        try:
            store.HASHER.verify(account[0] if account else DUMMY, password)
        except VerificationError:
            raise invalid from None
    finally:
        SLOTS.release()
    if not account:
        raise invalid
    _,role,encrypted,revision = account
    now = int(time.time())
    step = now//30
    if encrypted:
        try:
            secret = store.otp_box().decrypt(encrypted.encode()).decode()
        except (InvalidToken, ValueError, RuntimeError):
            raise HTTPException(503, "Không đọc được khóa xác thực hai lớp. Liên hệ quản trị hệ thống.") from None
        if not (data.code.isascii() and data.code.isdigit() and pyotp.TOTP(secret).verify(data.code, for_time=now)):
            raise invalid
    raw = secrets.token_urlsafe(32)
    with store.transaction() as query:
        # Recheck after Argon2: a concurrent reset or deactivation must win.
        if not query("""UPDATE nt_accounts SET last_step=?
            WHERE login=? AND revision=? AND enabled=1 AND (otp IS NULL OR last_step<?)""",
            (step if encrypted else -1,name,revision,step)).rowcount:
            raise invalid
        previous = request.cookies.get(cookie())
        if previous:
            query("DELETE FROM nt_sessions WHERE digest=?", (digest(previous),))
        query("DELETE FROM nt_limits WHERE bucket=?", ("user:"+name,))
        query("INSERT INTO nt_sessions(digest, login, expires) VALUES(?,?,?)",
              (digest(raw),name,now+LIFETIME))
    response.set_cookie(cookie(),raw,httponly=True,secure=not store.local(),samesite="strict",
                        max_age=LIFETIME,path=PREFIX if store.local() else "/")
    return dict(login=name,role=role,expires=now+LIFETIME)


@router.post("/logout", dependencies=[Depends(check_origin)])
def logout(request: Request, response: Response):
    raw = request.cookies.get(cookie())
    if raw:
        with store.transaction() as query:
            query("DELETE FROM nt_sessions WHERE digest=?", (digest(raw),))
    response.delete_cookie(cookie(),path=PREFIX if store.local() else "/",secure=not store.local(),
                           httponly=True,samesite="strict")
    return {"signedOut":True}
