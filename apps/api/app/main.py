import sqlite3

import psycopg2
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse
from .modules.auth.router import router as auth_router
from .modules.admin.router import router as admin_router
from .modules.stations.router import router

app = FastAPI(title="Nhịp Thở", version="2.0")
app.include_router(router)
app.include_router(auth_router)
app.include_router(admin_router)


@app.exception_handler(sqlite3.Error)
@app.exception_handler(psycopg2.Error)
async def database_error(request: Request, exc: Exception):
    return JSONResponse({"detail":"Không truy cập được cơ sở dữ liệu. Kiểm tra cấu hình máy chủ."},status_code=503)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    if request.url.path.startswith("/api/v1/admin/auth/"):
        return JSONResponse({"detail":"Kiểm tra lại thông tin đăng nhập."}, status_code=422)
    return await request_validation_exception_handler(request, exc)


@app.middleware("http")
async def no_store(request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/v1/health")
def health():
    return {"status": "ok"}
