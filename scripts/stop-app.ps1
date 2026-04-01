$ports = @(8000, 4173)

foreach ($port in $ports) {
  $lines = netstat -ano | Select-String ":$port" | Select-String "LISTENING"
  if (-not $lines) {
    Write-Host "No listening process on port $port"
    continue
  }

  foreach ($line in $lines) {
    $parts = (($line.ToString() -replace "\s+", " ").Trim().Split(" "))
    $procId = [int]$parts[-1]
    try {
      Stop-Process -Id $procId -Force -ErrorAction Stop
      Write-Host "Stopped port $port process: $procId"
    } catch {
      Write-Host "Failed to stop process $procId on port $port"
    }
  }
}
