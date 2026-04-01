$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "test-artifacts"
$frontendUrl = "http://127.0.0.1:4173"
$backendUrl = "http://127.0.0.1:8000"
$backendHealthUrl = "$backendUrl/api/health"
$backendOutLog = Join-Path $logDir "backend.log"
$backendErrLog = Join-Path $logDir "backend.err.log"
$frontendOutLog = Join-Path $logDir "frontend.log"
$frontendErrLog = Join-Path $logDir "frontend.err.log"

function Resolve-ShellExe {
  $pwsh = Get-Command pwsh -ErrorAction SilentlyContinue
  if ($pwsh) {
    return $pwsh.Source
  }
  $powershell = Get-Command powershell -ErrorAction SilentlyContinue
  if ($powershell) {
    return $powershell.Source
  }
  throw "No PowerShell executable found (pwsh or powershell)."
}

function Wait-HttpReady {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Url,
    [int]$Retry = 60,
    [int]$SleepMs = 500,
    [scriptblock]$OkPredicate
  )

  for ($i = 0; $i -lt $Retry; $i++) {
    try {
      $resp = Invoke-WebRequest -UseBasicParsing $Url -TimeoutSec 2
      if (& $OkPredicate $resp) {
        return $true
      }
    } catch { }
    Start-Sleep -Milliseconds $SleepMs
  }
  return $false
}

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
foreach ($log in @($backendOutLog, $backendErrLog, $frontendOutLog, $frontendErrLog)) {
  if (Test-Path $log) {
    Clear-Content -Path $log -ErrorAction SilentlyContinue
  } else {
    New-Item -ItemType File -Path $log -Force | Out-Null
  }
}

$shellExe = Resolve-ShellExe
if (-not (Test-Path (Join-Path $root ".venv\Scripts\python.exe"))) {
  throw "Backend python not found: $root\.venv\Scripts\python.exe"
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw "npm not found. Install Node.js and ensure npm is in PATH."
}

Write-Host "[1/4] Stopping old processes..."
& "$PSScriptRoot\stop-app.ps1"

Write-Host "[2/4] Starting backend..."
$backendProc = Start-Process -FilePath $shellExe -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "$PSScriptRoot\start-backend.ps1" -WorkingDirectory $root -RedirectStandardOutput $backendOutLog -RedirectStandardError $backendErrLog -PassThru
Start-Sleep -Milliseconds 700
if ($backendProc.HasExited) {
  Write-Host "Backend process exited early (PID=$($backendProc.Id), code=$($backendProc.ExitCode))."
  Write-Host "Backend stderr tail:"
  Get-Content -Path $backendErrLog -Tail 40
}

Write-Host "[3/4] Starting frontend..."
$frontendProc = Start-Process -FilePath $shellExe -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "$PSScriptRoot\start-frontend.ps1" -WorkingDirectory $root -RedirectStandardOutput $frontendOutLog -RedirectStandardError $frontendErrLog -PassThru
Start-Sleep -Milliseconds 700
if ($frontendProc.HasExited) {
  Write-Host "Frontend process exited early (PID=$($frontendProc.Id), code=$($frontendProc.ExitCode))."
  Write-Host "Frontend stderr tail:"
  Get-Content -Path $frontendErrLog -Tail 40
}

Write-Host "[4/4] Checking service status..."

$backendOk = Wait-HttpReady -Url $backendHealthUrl -Retry 60 -SleepMs 500 -OkPredicate { param($resp) $resp.StatusCode -eq 200 }

$frontendOk = Wait-HttpReady -Url $frontendUrl -Retry 60 -SleepMs 500 -OkPredicate { param($resp) $resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500 }

if ($backendOk) {
  Write-Host "Backend is running: $backendUrl (health: $backendHealthUrl)"
} else {
  Write-Host "Backend may have failed. Check logs:"
  Write-Host "  - $backendOutLog"
  Write-Host "  - $backendErrLog"
  if (Test-Path $backendErrLog) {
    Write-Host "Backend stderr tail:"
    Get-Content -Path $backendErrLog -Tail 40
  }
}

if ($frontendOk) {
  Write-Host "Frontend is running: $frontendUrl"
} else {
  Write-Host "Frontend may have failed. Check logs:"
  Write-Host "  - $frontendOutLog"
  Write-Host "  - $frontendErrLog"
  if (Test-Path $frontendErrLog) {
    Write-Host "Frontend stderr tail:"
    Get-Content -Path $frontendErrLog -Tail 40
  }
}

Write-Host "Log directory: $logDir"
