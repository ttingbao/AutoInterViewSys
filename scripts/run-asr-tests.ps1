$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "[1/2] Running ASR service unit-like test..."
& "$root\.venv\Scripts\python.exe" -m backend.app.testing.asr_service_test
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

Write-Host "[2/2] Running ASR API E2E test (requires backend on :8000)..."
& "$root\.venv\Scripts\python.exe" -m backend.app.testing.asr_api_e2e_test
exit $LASTEXITCODE
