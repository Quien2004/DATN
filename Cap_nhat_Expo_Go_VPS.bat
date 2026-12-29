@echo off
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if not exist "deploy\private\expo-go.tar.gz" goto failed
:install
echo Nhap mat khau SSH ngay khi duoc hoi. Khi go se khong hien ky tu.
"%PY%" deploy\hosted\expo_go.py --install
if "%errorlevel%"=="255" goto disconnected
if errorlevel 1 goto failed
"%PY%" deploy\hosted\expo_go.py --verify
if errorlevel 1 goto failed
echo Da cap nhat va kiem tra Expo Go VPS.
start "" "deploy\private\Expo-Go-iPhone.png"
pause
exit /b 0
:disconnected
echo Phien SSH da dong hoac chua dang nhap duoc. Khong can dong goi lai.
choice /C YN /M "Mo lai ket noi SSH bay gio"
if errorlevel 2 exit /b 255
goto install
:failed
echo Chua xac minh duoc ban VPS. Kiem tra goi cai va deploy\private\expo-go-install.log
pause
exit /b 1
