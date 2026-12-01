"""Regression coverage for the seven findings in the November runtime audit."""
import csv
import json
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

from dashboard.backend.app.analysis import metric, segment_series, summarize, thin
from dashboard.backend.app.capture import CaptureService
from dashboard.backend.app.config import Settings
from dashboard.backend.app.importers import ImportService
from dashboard.backend.app.latest_state import reconstruct_latest
from dashboard.backend.app.parsers import normalize, raw_spool_stats
from dashboard.backend.app.qos import compare_window
from dashboard.backend.app.store import Store

ROOT = Path(__file__).resolve().parents[3]


def packet(seq, run="RUN-A", boot="NODE-A", **extra):
    return normalize({"record_type": "udp_rx", "node_id": 1, "boot_id": boot, "seq": seq,
        "ugv_boot_id": run, "status": "ACCEPTED", "rx_uptime_ms": seq * 1000,
        "payload_json": json.dumps({"node_id": 1, "boot_id": boot, "seq": seq,
            "data": {"features": {"strain_ue": seq}, "decision": {"class": "AMAN", "score": 0.2}}}), **extra})


class RuntimeFixTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.store = Store(Settings(self.root, self.root / "dashboard/data"))
        self.imports = ImportService(self.store)

    def tearDown(self):
        self.imports.close()
        self.temp.cleanup()

    def test_last_poll_matches_its_payload_instead_of_future_telemetry(self):
        records = [packet(41), {"record_type": "wifi_status", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 41500,
            "nodes": [{"node_id": 1, "latest_seq": 41, "has_data": True, "age_ms": 500,
                       "state_version": 41, "data_state": "AVAILABLE"}]}, packet(42)]
        state = reconstruct_latest(records)[0][0]
        self.assertEqual(state["latest_seq"], 42)
        self.assertEqual(json.loads(state["payload_json"])["seq"], 42)
        self.assertIsNone(state["state_version"])
        self.assertTrue(state["derived"])
        records.append({"record_type": "wifi_status", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 42500,
            "nodes": [{"node_id": 1, "latest_seq": 41, "has_data": True, "age_ms": 1500}]})
        state = reconstruct_latest(records)[0][0]
        self.assertEqual(json.loads(state["payload_json"])["seq"], state["latest_seq"])
        self.assertFalse(state["age_is_estimate"])

    def test_no_payload_or_boot_is_carried_into_a_new_run(self):
        records = [packet(100, logger_timestamp_local="2026-11-11T01:00:00+07:00"),
            {"record_type": "wifi_status", "ugv_boot_id": "RUN-B", "rx_uptime_ms": 1,
             "logger_timestamp_local": "2026-11-11T01:01:00+07:00",
             "nodes": [{"node_id": 1, "has_data": False, "latest_seq": 0}]}]
        states, run = reconstruct_latest(records)
        self.assertEqual(run, "RUN-B")
        self.assertFalse(states[0]["has_data"])
        self.assertIsNone(states[0]["payload_json"])
        self.assertIsNone(states[0]["boot_id"])

    def test_missing_or_ambiguous_payload_is_explicit(self):
        records = [packet(8), {"record_type": "wifi_status", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 9000,
            "nodes": [{"node_id": 1, "has_data": True, "latest_seq": 9}]}]
        state = reconstruct_latest(records)[0][0]
        self.assertEqual(state["latest_seq"], 9)
        self.assertIsNone(state["payload_json"])
        self.assertEqual(state["payload_status"], "NOT AVAILABLE IN SOURCE")

    def test_duplicate_and_out_of_order_do_not_replace_latest_payload(self):
        state = reconstruct_latest([packet(10), packet(9, status="OUT_OF_ORDER", rx_uptime_ms=11000),
                                    packet(10, status="DUPLICATE", rx_uptime_ms=12000)])[0][0]
        self.assertEqual(state["latest_seq"], 10)
        self.assertEqual(json.loads(state["payload_json"])["seq"], 10)

    def test_payload_lookup_distinguishes_boots_and_replaces_same_identity(self):
        def poll(uptime, **node):
            return {"record_type": "wifi_status", "ugv_boot_id": "RUN-A", "rx_uptime_ms": uptime,
                    "nodes": [{"node_id": 1, "latest_seq": 8, **node}]}

        records = [
            packet(8, boot="NODE-A"),
            packet(8, boot="NODE-A", rx_uptime_ms=8100, payload_json='{"node_id":1,"seq":8,"variant":2}'),
            packet(8, boot="NODE-B", rx_uptime_ms=8200),
            poll(8300, has_data=False),  # Clear the current boot before resolving an unknown boot.
        ]
        ambiguous = reconstruct_latest([*records, poll(8400, has_data=True)])[0][0]
        self.assertIsNone(ambiguous["payload_json"])
        self.assertEqual(ambiguous["payload_status"], "NOT AVAILABLE IN SOURCE")
        matched = reconstruct_latest([*records, poll(8400, has_data=True, boot_id="NODE-A")])[0][0]
        self.assertEqual(json.loads(matched["payload_json"])["variant"], 2)
        self.assertEqual(matched["payload_source"], "MATCHED_TELEMETRY")

    def test_real_audit_sessions_have_consistent_latest_identity(self):
        for folder in ("20261111_040146_183515", "20261111_041826_445878"):
            with self.subTest(folder=folder):
                sid = self.imports.index_directory(ROOT / "results/raw_data/multi_node_telemetry" / folder)
                summary = summarize(self.store, sid)
                for state in summary["nodes"]:
                    if state.get("payload_json"):
                        payload = json.loads(state["payload_json"])
                        self.assertEqual(state["latest_seq"], payload["seq"])
                        self.assertEqual(state["boot_id"], payload["boot_id"])
                        self.assertEqual(state["node_id"], payload["node_id"])
                statuses = {q["node_id"]: q["comparison"]["status"] for q in summary["qos"]}
                self.assertEqual(statuses[1], "DIFFERENT_OBSERVATION_WINDOW")
                self.assertEqual(statuses[2], "MATCH" if folder == "20261111_040146_183515" else "DIFFERENT_OBSERVATION_WINDOW")
                self.assertEqual(statuses[3], statuses[2])

    def test_window_difference_is_separate_from_same_window_mismatch(self):
        source = dict(first_seq=1, highest_seq=100, expected_rx_window=100, unique_rx=100,
                      pdr_est_pct=100, plr_est_pct=0, qos_validation_status="REVIEW_DIFFERENCE")
        comparison = compare_window(source, 20, 100, 81, 81)
        self.assertEqual(comparison["status"], "DIFFERENT_OBSERVATION_WINDOW")
        self.assertEqual(comparison["source_logger_status"], "REVIEW_DIFFERENCE")
        self.assertEqual(compare_window(source, 1, 100, 100, 100)["status"], "MATCH")
        self.assertEqual(compare_window(source, 1, 100, 99, 100)["status"], "REVIEW_DIFFERENCE")
        self.assertEqual(compare_window({**source, "pdr_est_pct": 99.7, "plr_est_pct": .3}, 1, 100, 100, 100)["status"], "MATCH")

    def test_downsampling_preserves_real_gaps_without_inventing_new_ones(self):
        points = segment_series([[n, -70, "RUN", "BOOT"] for n in range(1300)])
        reduced = thin(points)
        self.assertLess(len(reduced), 600)
        self.assertTrue(any(b[0] - a[0] > 5 for a, b in zip(reduced, reduced[1:])))
        self.assertEqual(len({p[4] for p in reduced}), 1)
        gaps = segment_series([[0, 1, "R"], [1, 1, "R"], [20, 1, "R"], [21, None, "R"], [22, 1, "R"], [23, 1, "S"]])
        self.assertEqual(gaps[0][4], gaps[1][4])
        for i in range(2, len(gaps)):
            self.assertNotEqual(gaps[i - 1][4], gaps[i][4])
        self.assertLess(len(thin(segment_series([[n, None, "R"] for n in range(10000)]))), 600)

    def test_valid_metric_has_no_unavailability_reason(self):
        self.assertIsNone(metric(100, "%", "Missing telemetry")["reason"])
        self.assertEqual(metric(None, "%", "Missing telemetry")["reason"], "Missing telemetry")

    def test_stop_drains_existing_serial_bytes_then_preserves_partial(self):
        target = self.root / "analysis/python_scripts/multi_node_telemetry_logger.py"
        target.parent.mkdir(parents=True)
        shutil.copyfile(ROOT / "analysis/python_scripts/multi_node_telemetry_logger.py", target)
        lines = [("TELEMETRY_JSON:" + json.dumps(packet(n)) + "\n").encode() for n in range(1, 4)]
        data = b"".join(lines) + b"unfinished"

        class Serial:
            position = 0
            @property
            def in_waiting(self): return len(data) - self.position
            def read(self, size):
                if self.position == 0:
                    size = len(lines[0])
                    capture.stop_event.set()
                chunk = data[self.position:self.position + size]
                self.position += len(chunk)
                return chunk
            def close(self): pass

        port = SimpleNamespace(device="COM_TEST", description="Synthetic", serial_number="TEST", vid=0, pid=0)
        capture = CaptureService(self.store, serial_factory=lambda _: Serial(), port_provider=lambda: [port])
        try:
            started = capture.start("COM_TEST", "Drain regression", 20)
            capture.thread.join(5)
            final = capture.status()
            self.assertFalse(final["active"])
            self.assertEqual(final["status"], "completed", final["message"])
            self.assertEqual(final["records"], 3)
            self.assertEqual(final["raw_lines"], 4)
            self.assertEqual(final["partial_lines"], 1)
            self.assertEqual(final["drained_bytes"], len(data) - len(lines[0]))
            self.assertEqual(final["serial_pending_bytes"], 0)
            self.assertFalse(final["drain_limit_reached"])
            raw = [json.loads(l) for l in (Path(started["folder"]) / "serial_raw.jsonl").read_text().splitlines()]
            self.assertEqual([r["phase"] for r in raw], ["PROBE", "DRAIN", "DRAIN", "PARTIAL"])
        finally:
            capture.close()

    def test_reader_is_independent_of_slow_index_and_final_partial_is_counted(self):
        target = self.root / "analysis/python_scripts/multi_node_telemetry_logger.py"
        target.parent.mkdir(parents=True)
        shutil.copyfile(ROOT / "analysis/python_scripts/multi_node_telemetry_logger.py", target)
        count = 70
        data = b"debug\n" + b"".join(("TELEMETRY_JSON:" + json.dumps(packet(n)) + "\n").encode() for n in range(1, count + 1)) + b"unfinished"

        class Serial:
            def __init__(self): self.position = 0
            @property
            def in_waiting(self): return len(data) - self.position
            def read(self, size):
                chunk = data[self.position:self.position + size]
                self.position += len(chunk)
                if not chunk: time.sleep(.005)
                return chunk
            def close(self): pass

        original = self.store.insert
        def slow_insert(*args):
            time.sleep(.025)
            return original(*args)
        self.store.insert = slow_insert
        port = SimpleNamespace(device="COM_TEST", description="Synthetic", serial_number="TEST", vid=0, pid=0)
        capture = CaptureService(self.store, serial_factory=lambda _: Serial(), port_provider=lambda: [port])
        try:
            started = capture.start("COM_TEST", "Slow index regression", 1.35)
            deadline = time.monotonic() + 1
            while capture.status()["records_received"] < count and time.monotonic() < deadline:
                time.sleep(.01)
            during = capture.status()
            self.assertEqual(during["records_received"], count, "UART reading waited for SQLite")
            self.assertLess(during["records"], count)
            manifest = Path(started["folder"]) / "capture_manifest.json"
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline:
                progress = json.loads(manifest.read_text(encoding="utf-8"))
                if progress["records"] > 0: break
                time.sleep(.02)
            self.assertGreater(progress["records"], 0)
            self.assertTrue(capture.status()["active"])
            capture.thread.join(6)
            final = capture.status()
            self.assertFalse(final["active"])
            self.assertEqual(final["status"], "completed", final["message"])
            self.assertEqual(final["records"], count)
            self.assertEqual(final["raw_lines"], count + 2)
            self.assertEqual(final["partial_lines"], 1)
            self.assertEqual(final["index_pending_records"], 0)
            folder = Path(final["folder"])
            self.assertEqual(raw_spool_stats(folder / "serial_raw.jsonl")["raw_lines"], count + 2)
            raw = [json.loads(l) for l in (folder / "serial_raw.jsonl").read_text(encoding="utf-8").splitlines()]
            with (folder / "telemetry.csv").open(encoding="utf-8", newline="") as f: rows = list(csv.DictReader(f))
            self.assertEqual(len(rows), count)
            self.assertEqual(rows[0]["logger_timestamp_local"], raw[1]["timestamp_local"])
            self.assertEqual(rows[-1]["logger_timestamp_local"], raw[-2]["timestamp_local"])
            self.assertEqual(self.store.records(final["session_id"])["total"], count)
            self.store.update_session(final["session_id"], metadata={"raw_lines": 1, "user_notes": "Keep me"})
            before = {p: p.read_bytes() for p in folder.iterdir() if p.is_file()}
            self.imports.recover_captures()
            restored = CaptureService(self.store).status()
            self.assertEqual(restored["raw_lines"], count + 2)
            self.assertEqual(self.store.session(final["session_id"])["metadata"]["user_notes"], "Keep me")
            self.assertTrue(all(p.read_bytes() == data for p, data in before.items()))
        finally:
            capture.close()


if __name__ == "__main__":
    unittest.main()
