@echo off
setlocal
cd /d "%~dp0"
title DATN - Dong bo Web va Expo Go
:retry
".venv\Scripts\python.exe" deploy\hosted\sync_app.py
if not errorlevel 1 goto done
choice /C YN /M "Dong bo chua duoc xac minh. Thu lai"
if errorlevel 2 exit /b 1
goto retry
:done
pause
