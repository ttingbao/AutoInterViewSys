$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "test-artifacts"

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
& "$PSScriptRoot\stop-app.ps1"

Start-Process powershell -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "$PSScriptRoot\start-backend.ps1" -WorkingDirectory $root -RedirectStandardOutput "$logDir\backend.log" -RedirectStandardError "$logDir\backend.err.log"
Start-Process powershell -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "$PSScriptRoot\start-frontend.ps1" -WorkingDirectory $root -RedirectStandardOutput "$logDir\frontend.log" -RedirectStandardError "$logDir\frontend.err.log"

Write-Host "应用已重启，前端: http://127.0.0.1:4173，后端: http://127.0.0.1:8000"
