"""Synthetic benchmark isolated in a temporary directory; never adds real sessions."""
import argparse
import csv
import json
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from dashboard.backend.app.analysis import summarize
from dashboard.backend.app.config import Settings
from dashboard.backend.app.importers import ImportService
from dashboard.backend.app.store import Store


def run(count):
    with tempfile.TemporaryDirectory(prefix="ugv-benchmark-") as temporary:
        root = Path(temporary)
        source = root / "synthetic"; source.mkdir()
        path = source / "telemetry.csv"
        with path.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, ["record_type","node_id","boot_id","ugv_boot_id","seq","status","rx_uptime_ms","packet_bytes","rssi_dbm","rssi_valid"])
            writer.writeheader()
            for i in range(count):
                node = i % 3 + 1
                writer.writerow({"record_type":"udp_rx","node_id":node,"boot_id":f"{node:016X}","ugv_boot_id":"SYNTHETIC_BENCH","seq":i//3+1,"status":"ACCEPTED","rx_uptime_ms":i*333,"packet_bytes":100,"rssi_dbm":-60-i%15,"rssi_valid":True})
        store = Store(Settings(root, root / "data"))
        service = ImportService(store)
        try:
            start = time.perf_counter()
            sid = service.index_directory(source)
            import_seconds = time.perf_counter() - start
            start = time.perf_counter()
            analysis = summarize(store, sid)
            analysis_seconds = time.perf_counter() - start
            start = time.perf_counter()
            filtered = store.records(sid, {"node":1}, limit=50)
            page_seconds = time.perf_counter() - start
            assert analysis["overview"]["telemetry"] == count
            assert analysis["overview"]["unique"] == count
            assert all(q["pdr"]["value"] == 100 for q in analysis["qos"])
            assert filtered["total"] == (count + 2) // 3
            return {"synthetic_records":count,"source_bytes":path.stat().st_size,"import_seconds":round(import_seconds,3),"analysis_seconds":round(analysis_seconds,3),"filtered_page_seconds":round(page_seconds,3),"chart_points":sum(len(s["raw"]) for s in analysis["rssi"].values()),"real_results_modified":False}
        finally:
            service.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--records",type=int,default=100000)
    print(json.dumps(run(parser.parse_args().records),indent=2))
