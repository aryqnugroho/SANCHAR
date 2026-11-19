param([int]$Port = 8765)
$ErrorActionPreference = 'Stop'
$dashboardRoot = Split-Path -Parent $PSScriptRoot
python (Join-Path $dashboardRoot 'run_dashboard.py') --port $Port
