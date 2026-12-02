# Starts GhostDesk on Windows: builds if needed, runs the production server, opens the browser.
# Usage: right-click > Run with PowerShell, or `.\start-ghostdesk.ps1` from a terminal. Ctrl+C stops the server.
$ErrorActionPreference = "Stop"
$url = "http://localhost:3000"
Set-Location $PSScriptRoot

if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) {
    Write-Host "Port 3000 is already in use. Opening $url in case GhostDesk is running there."
    Start-Process $url
    exit 0
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Warning "Docker Desktop is not running. Chat, memory and routines will work, but bot computers will not start until you launch Docker Desktop."
}

if (-not (Test-Path ".next\BUILD_ID")) {
    Write-Host "No production build found. Running npm run build (first time only, a few minutes)..."
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed." }
}

# Open the browser once the server answers; the server itself runs in this window so Ctrl+C stops it.
Start-Job -ArgumentList $url -ScriptBlock {
    param($url)
    while (-not (Test-NetConnection localhost -Port 3000 -InformationLevel Quiet -WarningAction SilentlyContinue)) { Start-Sleep 1 }
    Start-Process $url
} | Out-Null

Write-Host "Starting GhostDesk at $url (Ctrl+C to stop)..."
npm run start
