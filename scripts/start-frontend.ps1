$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
npm --prefix frontend run dev -- --host 127.0.0.1 --port 4173
