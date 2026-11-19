"""Run from any directory: python dashboard/run_dashboard.py."""
import argparse
from backend.app.server import serve


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Local UGV telemetry and UART dashboard")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-scan", action="store_true", help="Do not index existing results on startup")
    args = parser.parse_args()
    serve(args.port, scan=not args.no_scan)
