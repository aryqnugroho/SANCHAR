#!/usr/bin/env sh
set -eu
dashboard_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
exec python3 "$dashboard_root/run_dashboard.py" --port "${1:-8765}"
