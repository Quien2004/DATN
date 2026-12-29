$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } |
    Sort-Object @{Expression={$_.InterfaceAlias -ne 'Wi-Fi'}} | Select-Object -First 1).IPv4Address.IPAddress
if (!$ip) { throw 'Connect to Wi-Fi first.' }
$env:REACT_NATIVE_PACKAGER_HOSTNAME = "$ip"
$env:EXPO_NO_TELEMETRY = '1'
if (!(Test-Path mobile\node_modules\.bin\expo.cmd)) {
    npm.cmd --prefix mobile ci --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'npm ci failed' }
}
Push-Location mobile
try {
    Write-Host 'Expo Go on iPhone requires the same Expo account on the laptop and phone.'
    & .\node_modules\.bin\expo.cmd whoami
    if ($LASTEXITCODE -ne 0) {
        $choice = Read-Host 'Press Enter to sign in with Expo in your browser, or S to skip for Android/web'
        if ($choice -ne 'S') {
            & .\node_modules\.bin\expo.cmd login --browser
            if ($LASTEXITCODE -ne 0) { throw 'Expo login failed. Run npx expo login from the mobile folder.' }
            & .\node_modules\.bin\expo.cmd whoami
        }
    }
    & .\node_modules\.bin\qrcode.cmd -o qr-web.png -w 512 "http://$($ip):8081/"
    Write-Host "Web preview: http://$($ip):8081/ (mobile\qr-web.png)"
} finally {
    Pop-Location
}
$tunnel = $null
try {
    if (Test-Path deploy\private\expo-go-keys.json) {
        Write-Host 'Reading station data over VPS HTTPS.'
    } elseif (!(Get-NetTCPConnection -LocalPort 15432 -State Listen -ErrorAction SilentlyContinue)) {
        $server = & .\.venv\Scripts\python.exe -c "from deploy.vps import HOST; print(HOST)"
        if (!$server) { throw 'Check Python venv.' }
        Write-Host 'Enter VPS SSH password for the read-only data connection.'
        $tunnel = Start-Process ssh.exe -NoNewWindow -PassThru -ArgumentList '-o','StrictHostKeyChecking=yes','-o','ServerAliveInterval=30','-o','ExitOnForwardFailure=yes','-N','-L','127.0.0.1:15432:127.0.0.1:5432',"root@$server"
        while (!(Get-NetTCPConnection -LocalPort 15432 -State Listen -ErrorAction SilentlyContinue)) {
            if ($tunnel.HasExited) { throw 'SSH failed. See README.md.' }
            Start-Sleep -Seconds 1
        }
    }
    & .\.venv\Scripts\python.exe deploy\mobile_read.py > $null
    if ($LASTEXITCODE) { throw 'Cannot read the station. Check VPS HTTPS and Expo keys or the SSH tunnel if no keys are installed.' }
    Set-Location mobile
    $url = "exp://$($ip):8081"
    if (Get-NetTCPConnection -LocalPort 8081 -State Listen -ErrorAction SilentlyContinue) {
        $manifest = Invoke-RestMethod 'http://127.0.0.1:8081/' -Headers @{'expo-platform'='android'} -TimeoutSec 15
        if ($manifest.extra.expoClient.slug -ne 'nhip-tho-datn') { throw 'Port 8081 is used by another project.' }
        Write-Host "Already running. Open $url"
        & .\node_modules\.bin\qrcode.cmd -o qr.png -w 512 $url
        Invoke-Item qr.png
        if ($tunnel) {
            Write-Host 'Keep this window open for VPS data. Press Ctrl+C to close.'
            while (!$tunnel.HasExited) { Start-Sleep -Seconds 2 }
        }
        return
    }
    & .\node_modules\.bin\qrcode.cmd -o qr.png -w 512 $url
    Write-Host "Open mobile\qr.png in Expo Go on the same Wi-Fi: $url"
    & .\node_modules\.bin\expo.cmd start --go --lan --port 8081
} finally {
    if ($tunnel -and !$tunnel.HasExited) { $tunnel.Kill() }
}
