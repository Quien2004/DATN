<#
.SYNOPSIS
    Pull daily sensor CSV files from Raspberry Pi 4 into data\raw_pi\,
    optionally import new rows into local PostgreSQL and run src\qc.py.
#>

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$PiConfig    = Get-Content -LiteralPath (Join-Path $ProjectRoot "pi.local.json") -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
$PiUser      = $PiConfig.user
$PiHosts     = $PiConfig.hosts
$LocalPiDir  = Join-Path $ProjectRoot "data\raw_pi"
$PythonExe   = Join-Path $ProjectRoot ".venv\Scripts\python.exe"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  DONG BO DU LIEU TU RASPBERRY PI 4 VE LAPTOP" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Auto-detect reachable Pi address (Home Wi-Fi -> iPhone Hotspot -> mDNS)
$PiHost = $null
foreach ($candidate in $PiHosts) {
    Write-Host "[1/3] Dang kiem tra ket noi Pi tai $candidate ..."
    if (Test-Connection -ComputerName $candidate -Count 1 -Quiet -ErrorAction SilentlyContinue) {
        $PiHost = $candidate
        Write-Host "      -> Da tim thay Raspberry Pi tai: $PiHost" -ForegroundColor Green
        break
    }
}

if (-not $PiHost) {
    Write-Host ""
    Write-Host "[LOI] Khong tim thay Raspberry Pi. Kiem tra pi.local.json." -ForegroundColor Red
    Write-Host "      Kiem tra lai Pi da cam dien va Laptop dang dung chung Wi-Fi voi Pi." -ForegroundColor Yellow
    Write-Host ""
    Read-Host "Nhan Enter de dong cua so"
    exit 1
}

# 2. Pull CSV files from Pi into data\raw_pi\ (never overwrites data\raw\)
New-Item -ItemType Directory -Force -Path $LocalPiDir | Out-Null
Write-Host ""
Write-Host "[2/3] Dang tai cac file CSV tu Pi ve $LocalPiDir ..." -ForegroundColor Cyan
Write-Host "      (Nhap mat khau user '$PiUser' neu duoc hoi)" -ForegroundColor DarkGray

scp "${PiUser}@${PiHost}:~/DATN/data/raw/*.csv" "$LocalPiDir\"
if ($LASTEXITCODE -ne 0) {
    Write-Host "[LOI] Tai file CSV that bai (ma loi $LASTEXITCODE)." -ForegroundColor Red
    Read-Host "Nhan Enter de dong cua so"
    exit 1
}

$pulled = Get-ChildItem -Path $LocalPiDir -Filter "*.csv" -ErrorAction SilentlyContinue
Write-Host "      -> Da luu $($pulled.Count) file CSV trong $LocalPiDir" -ForegroundColor Green

# 3. Import into local PostgreSQL (if Docker/DB is running) and refresh QC/AQI
Write-Host ""
Write-Host "[3/3] Dang nap du lieu moi vao PostgreSQL tren Laptop & cap nhat AQI ..." -ForegroundColor Cyan

& $PythonExe (Join-Path $ProjectRoot "logger\import_csv.py") $LocalPiDir (Join-Path $ProjectRoot "data\raw")
$importExit = $LASTEXITCODE

if ($importExit -eq 0) {
    & $PythonExe (Join-Path $ProjectRoot "src\qc.py")
    Write-Host ""
    Write-Host "[HOAN TAT] Du lieu CSV va PostgreSQL/Dashboard tren Laptop da duoc cap nhat!" -ForegroundColor Green
} elseif ($importExit -eq 2) {
    Write-Host ""
    Write-Host "[LUU Y] File CSV da duoc sao luu an toan trong $LocalPiDir." -ForegroundColor Yellow
    Write-Host "        Khi nao bat Docker (aq_db), chay lai file nay de nap vao PostgreSQL." -ForegroundColor Yellow
} else {
    Write-Host "[LOI] Co loi khi nap du lieu vao PostgreSQL." -ForegroundColor Red
}

Write-Host ""
Read-Host "Nhan Enter de dong cua so"
