@echo off
cd /d D:\DATN
call .venv\Scripts\activate.bat
:loop
python logger\serial_logger.py
timeout /t 10
goto loop
