"""Regression and Rust-vs-Python equivalence tests for SANCHAR performance optimizations."""
import csv
import gzip
import io
import json
import os
import tempfile
import threading
import time
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from dashboard.backend.app import accel
from dashboard.backend.app.analysis import summarize
from dashboard.backend.app.ble_transport import BleLineStream
from dashboard.backend.app.config import Settings
from dashboard.backend.app.importers import ImportService
from dashboard.backend.app.server import Application, make_handler
from dashboard.backend.app.store import Store


def _strip_float_noise(value):
    """Normalize trivial float rounding differences if any while keeping exact types/structure."""
    if isinstance(value, dict):
        return {k: _strip_float_noise(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_strip_float_noise(v) for v in value]
    if isinstance(value, float):
        if value.is_integer():
            return int(value)
        return round(value, 9)
    return value


class PerformanceAndAccelTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.settings = Settings(self.root, self.root / "dashboard" / "data")
        self.store = Store(self.settings)
        self.imports = ImportService(self.store)

    def tearDown(self):
        self.imports.close()
        self.tmp.cleanup()

    def _import_records(self, records, name="exp"):
        folder = self.root / name
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "telemetry_0001.jsonl").write_text(
            "".join(json.dumps(r) + "\n" for r in records),
            encoding="utf-8",
        )
        return self.imports.index_directory(folder)

    def test_ble_devices_timeout_query_parses_full_number(self):
        app = Application(self.settings)
        seen_timeouts = []

        def fake_ble_devices(timeout_s=4.0):
            seen_timeouts.append(timeout_s)
            return []

        app.capture.ble_devices = fake_ble_devices
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{httpd.server_port}"
            with urllib.request.urlopen(f"{base}/api/ble/devices?timeout=10", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
            with urllib.request.urlopen(f"{base}/api/ble/devices?timeout=2.5", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
            self.assertEqual(seen_timeouts, [10.0, 2.5])
        finally:
            app.close()
            httpd.shutdown()
            httpd.server_close()

    def test_ble_line_stream_read_waits_instead_of_busy_spinning(self):
        stream = BleLineStream.__new__(BleLineStream)
        stream.address = "AA:BB:CC:DD:EE:FF"
        stream.timeout_s = 1.0
        stream._lock = threading.Lock()
        stream._cond = threading.Condition(stream._lock)
        stream._rx_buf = bytearray()
        stream._disconnected = False
        stream._closed = False

        t0 = time.monotonic()
        chunk = stream.read(1024, timeout=0.05)
        elapsed = time.monotonic() - t0
        self.assertEqual(chunk, b"")
        self.assertGreaterEqual(elapsed, 0.035)

        def wake():
            time.sleep(0.01)
            with stream._cond:
                stream._rx_buf.extend(b"OK\n")
                stream._cond.notify_all()

        threading.Thread(target=wake, daemon=True).start()
        t1 = time.monotonic()
        chunk2 = stream.read(1024, timeout=0.5)
        wake_elapsed = time.monotonic() - t1
        self.assertEqual(chunk2, b"OK\n")
        self.assertLess(wake_elapsed, 0.25)

    def test_health_endpoint_reports_engine_and_python_override_works(self):
        app = Application(self.settings)
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{httpd.server_port}"
            with patch.dict(os.environ, {"SANCHAR_ENGINE": "python"}):
                with urllib.request.urlopen(f"{base}/api/health", timeout=5) as resp:
                    body = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(body["engine"], "python")
                self.assertTrue(body["ok"])
            if accel._load_lib() is not None:
                with patch.dict(os.environ, {"SANCHAR_ENGINE": "rust"}):
                    with urllib.request.urlopen(f"{base}/api/health", timeout=5) as resp:
                        body = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(body["engine"], "rust")
        finally:
            app.close()
            httpd.shutdown()
            httpd.server_close()

    def test_rust_and_python_equivalence_edge_cases_and_exports(self):
        if accel._load_lib() is None:
            self.skipTest("Native sanchar_accel library not built")

        records = [
            # Time ties, boot changes, clock rewind, duplicate/out-of-order, cluster_snapshot with & without payload
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 1000, "logger_timestamp_local": "2026-11-20T10:00:00+07:00", "fix_valid": True, "fix_type": "3D", "latitude_deg": -7.2767, "longitude_deg": 112.7948, "altitude_m": 25.0, "satellites_used": 10, "gps_rx_bytes": 512, "gps_nmea_ok": 12},
            {"record_type": "sd_status", "ugv_id": "UGV-01", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 1050, "logger_timestamp_local": "2026-11-20T10:00:00+07:00", "sd_ready": True, "storage_mode": "FULL_LOG", "sd_queue_dropped": 0, "sd_write_errors": 0},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-A", "ugv_boot_id": "RUN-A", "status": "ACCEPTED", "seq": 1, "packet_bytes": 120, "rx_uptime_ms": 1100, "logger_timestamp_local": "2026-11-20T10:00:01+07:00", "rssi_valid": True, "rssi_dbm": -62, "payload_json": json.dumps({"node_id": 1, "boot_id": "N1-A", "seq": 1, "wifi_ssid": "lab-ap", "data": {"features": {"strain_ue": 11.5}, "decision": {"class": "AMAN", "score": 0.1}}})},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-A", "ugv_boot_id": "RUN-A", "status": "ACCEPTED", "seq": 3, "packet_bytes": 120, "rx_uptime_ms": 2100, "logger_timestamp_local": "2026-11-20T10:00:02+07:00", "rssi_valid": True, "rssi_dbm": -64, "payload_json": json.dumps({"node_id": 1, "boot_id": "N1-A", "seq": 3, "password": "secret", "data": {"features": {"strain_ue": 12.5}, "decision": {"class": "WASPADA", "score": 0.7}}})},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-A", "ugv_boot_id": "RUN-A", "status": "OUT_OF_ORDER", "seq": 2, "packet_bytes": 120, "rx_uptime_ms": 2200, "logger_timestamp_local": "2026-11-20T10:00:02+07:00"},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-A", "ugv_boot_id": "RUN-A", "status": "DUPLICATE", "seq": 3, "packet_bytes": 120, "rx_uptime_ms": 2300, "logger_timestamp_local": "2026-11-20T10:00:02+07:00"},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-B", "ugv_boot_id": "RUN-A", "status": "ACCEPTED", "seq": 3, "packet_bytes": 120, "rx_uptime_ms": 2400, "logger_timestamp_local": "2026-11-20T10:00:03+07:00", "payload_json": json.dumps({"node_id": 1, "boot_id": "N1-B", "seq": 3, "data": {"decision": {"class": "AMAN", "score": 0.2}}})},
            {"record_type": "wifi_status", "ugv_id": "UGV-01", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 2500, "logger_timestamp_local": "2026-11-20T10:00:03+07:00", "wifi_monitor_ok": True, "zone_id": 1, "connected_mask": 1, "usable_mask": 1, "station_count": 1, "nodes": [{"node_id": 1, "has_data": False, "latest_seq": 3}, {"node_id": 2, "has_data": True, "latest_seq": 1, "payload_json": json.dumps({"node_id": 99, "seq": 1})}]},
            {"record_type": "wifi_status", "ugv_id": "UGV-01", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 2600, "logger_timestamp_local": "2026-11-20T10:00:04+07:00", "wifi_monitor_ok": True, "zone_id": 3, "connected_mask": 3, "usable_mask": 3, "station_count": 2, "nodes": [{"node_id": 1, "has_data": True, "latest_seq": 3, "rssi_valid": True, "rssi_dbm": -65, "rssi_ema_valid": True, "rssi_ema_dbm": -64.5}]},
            {"record_type": "cluster_snapshot", "ugv_boot_id": "RUN-A", "rx_uptime_ms": 3000, "logger_timestamp_local": "2026-11-20T10:00:05+07:00", "nodes": [{"node_id": 3, "has_data": True, "latest_seq": 5, "boot_id": "N3-A", "payload_json": json.dumps({"node_id": 3, "boot_id": "N3-A", "seq": 5, "data": {"decision": {"class": "SCREAM", "score": 0.9}}})}]},
            {"record_type": "sik_tx", "ugv_id": "UGV-01", "ugv_boot_id": "=SUM(A1)", "rx_uptime_ms": 3100, "logger_timestamp_local": "2026-11-20T10:00:06+07:00", "sik_seq": 1, "frame_type": "sik_hb", "frame_bytes": 120, "sik_rf_state": "CONNECTED", "sik_rssi_valid": True, "sik_rssi_dbm": -25.0, "sik_rem_rssi_dbm": -28.0, "sik_snr_db": 70.0, "throughput_bps": 1500.0},
            {"record_type": "uav_ack", "ugv_id": "UGV-01", "ugv_boot_id": "RUN-A", "uav_id": "UAV-01", "uav_boot_id": "UAV-1", "uav_platform": "RASPI5", "ack_seq": 1, "sik_seq": 1, "rx_uptime_ms": 3500, "logger_timestamp_local": "2026-11-20T10:00:07+07:00", "link_state": "CONNECTED", "unique_rx": 1, "expected_rx_window": 1, "pdr_est_pct": 100.0, "throughput_bps": 1500.0, "owd_ms": 88.0, "fix_valid": True, "latitude_deg": -7.2764, "longitude_deg": 112.7948, "altitude_m": 40.0, "api_token": "tok-123"},
        ]
        sid = self._import_records(records, "equiv_edge")
        self.store.update_session(sid, metadata={"map_pins": {"node_1": {"lat": -7.2768, "lon": 112.7948, "note": "SHM", "source": "USER PROVIDED"}}})

        for flt in ({}, {"node": "1"}, {"from": "1", "to": "4"}):
            with patch.dict(os.environ, {"SANCHAR_ENGINE": "python"}):
                py_sum = _strip_float_noise(summarize(self.store, sid, flt))
            with patch.dict(os.environ, {"SANCHAR_ENGINE": "rust"}):
                rs_sum = _strip_float_noise(summarize(self.store, sid, flt))
            self.assertEqual(rs_sum, py_sum, f"Mismatch for filter={flt}")

        app = Application(self.settings)
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{httpd.server_port}"
            with patch.dict(os.environ, {"SANCHAR_ENGINE": "python"}):
                app.cache.clear()
                with urllib.request.urlopen(f"{base}/api/sessions/{sid}/export?format=csv", timeout=5) as r:
                    py_csv = r.read().decode("utf-8-sig")
                with urllib.request.urlopen(urllib.request.Request(f"{base}/api/sessions/{sid}/export?format=json", headers={"Accept-Encoding": "gzip"}), timeout=5) as r:
                    py_json = json.loads(gzip.decompress(r.read()).decode("utf-8"))
            with patch.dict(os.environ, {"SANCHAR_ENGINE": "rust"}):
                app.cache.clear()
                with urllib.request.urlopen(urllib.request.Request(f"{base}/api/sessions/{sid}/export?format=csv", headers={"Accept-Encoding": "gzip"}), timeout=5) as r:
                    self.assertEqual(r.headers.get("Content-Encoding"), "gzip")
                    rs_csv = gzip.decompress(r.read()).decode("utf-8-sig")
                with urllib.request.urlopen(urllib.request.Request(f"{base}/api/sessions/{sid}/export?format=json", headers={"Accept-Encoding": "gzip"}), timeout=5) as r:
                    self.assertEqual(r.headers.get("Content-Encoding"), "gzip")
                    rs_json = json.loads(gzip.decompress(r.read()).decode("utf-8"))

            py_rows = list(csv.DictReader(io.StringIO(py_csv)))
            rs_rows = list(csv.DictReader(io.StringIO(rs_csv)))
            self.assertEqual(len(rs_rows), len(py_rows))
            for idx, (pr, rr) in enumerate(zip(py_rows, rs_rows)):
                for col in ("record_type", "ugv_boot_id", "node_id", "boot_id", "status", "seq"):
                    self.assertEqual(rr[col], pr[col], f"Row {idx} col {col}")
                p_obj, r_obj = json.loads(pr["raw_json"]), json.loads(rr["raw_json"])
                for jkey in ("payload_json", "features_json", "decision_json"):
                    if isinstance(p_obj.get(jkey), str) and p_obj[jkey].lstrip().startswith("{"):
                        p_obj[jkey] = json.loads(p_obj[jkey])
                    if isinstance(r_obj.get(jkey), str) and r_obj[jkey].lstrip().startswith("{"):
                        r_obj[jkey] = json.loads(r_obj[jkey])
                self.assertEqual(r_obj, p_obj)
            self.assertIn("'=SUM(A1)", rs_csv)
            self.assertNotIn("secret", rs_csv)
            self.assertNotIn("tok-123", rs_csv)
            self.assertEqual(_strip_float_noise(rs_json), _strip_float_noise(py_json))
        finally:
            app.close()
            httpd.shutdown()
            httpd.server_close()

    def test_incremental_raw_cache_updates_and_evicts_cleanly(self):
        sid = self._import_records([
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "B1", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 100, "rx_uptime_ms": 1000}
        ], "inc_cache")
        app = Application(self.settings)
        try:
            s1 = app.summary(sid, {})
            self.assertEqual(s1["overview"]["telemetry"], 1)
            self.assertIn(sid, app._raw_session_cache)

            fid = self.store.files(sid)[0]["id"]
            with self.store.connect() as db:
                self.store.insert(
                    db, sid, fid, 2, 2, 2,
                    {"record_type": "udp_rx", "node_id": 1, "boot_id": "B1", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 2, "packet_bytes": 100, "rx_uptime_ms": 2000},
                    "inc_key_2", 0,
                )
            self.store.update_session(sid, status="completed")
            s2 = app.summary(sid, {})
            self.assertEqual(s2["overview"]["telemetry"], 2)
            self.assertEqual(s2["qos"][0]["last_seq"], 2)

            app.cache.clear()
            self.assertEqual(len(app._raw_session_cache), 0)

            app.summary(sid, {})
            self.assertIn(sid, app._raw_session_cache)
            app.delete_session(sid, delete_files=False)
            self.assertNotIn(sid, app._raw_session_cache)
        finally:
            app.close()

    def test_concurrent_summary_and_cache_clear_is_thread_safe(self):
        records = [
            {
                "record_type": "udp_rx",
                "node_id": (i % 3) + 1,
                "boot_id": f"B{(i % 3) + 1}",
                "ugv_boot_id": "U1",
                "status": "ACCEPTED",
                "seq": (i // 3) + 1,
                "packet_bytes": 100,
                "rx_uptime_ms": 1000 + i * 250,
            }
            for i in range(180)
        ]
        sid = self._import_records(records, "concurrent_cache")
        app = Application(self.settings)
        errors = []
        try:
            def worker(idx):
                try:
                    for j in range(15):
                        res = app.summary(sid, {"node": str((idx + j) % 3 + 1)})
                        self.assertGreater(res["overview"]["telemetry"], 0)
                except Exception as exc:  # pragma: no cover
                    errors.append(exc)

            def clearer():
                try:
                    for _ in range(25):
                        app.cache.clear()
                        app.summary(sid, {})
                except Exception as exc:  # pragma: no cover
                    errors.append(exc)

            threads = [threading.Thread(target=worker, args=(i,)) for i in range(4)] + [threading.Thread(target=clearer)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=15)
            self.assertEqual(errors, [])
        finally:
            app.close()

    def test_metadata_patch_and_progress_preserve_each_other(self):
        from dashboard.backend.app.capture import CaptureService

        folder = self.root / "live_meta"
        folder.mkdir(parents=True, exist_ok=True)
        sid = self.store.create_session(
            "Live",
            folder,
            mode="live",
            status="recording",
            metadata={"map_pins": {"node_1": {"lat": -7.27, "lon": 112.79, "note": "N1", "source": "USER PROVIDED"}}},
        )
        capture = CaptureService(self.store)
        capture.current = {"session_id": sid, "folder": str(folder), "status": "recording", "records": 5}
        with self.store.connect() as db:
            capture._progress(db)
        self.store.update_session_metadata(sid, {"user_notes": "uji lapangan", "notes_origin": "USER PROVIDED"}, name="Live Renamed")
        capture.current["records"] = 12
        with self.store.connect() as db:
            capture._progress(db)

        updated = self.store.session(sid)
        self.assertEqual(updated["name"], "Live Renamed")
        self.assertEqual(updated["metadata"]["user_notes"], "uji lapangan")
        self.assertEqual(updated["metadata"]["notes_origin"], "USER PROVIDED")
        self.assertEqual(updated["metadata"]["map_pins"]["node_1"]["note"], "N1")
        self.assertEqual(updated["metadata"]["records"], 12)

    def test_extract_zip_enforces_actual_decompressed_limit_and_cleans_failed_upload(self):
        import types
        import zipfile

        small_settings = Settings(self.root, self.root / "dashboard" / "data", max_extract_bytes=512)
        small_store = Store(small_settings)
        small_imports = ImportService(small_store)
        try:
            job = small_imports.create_upload("trunc")
            with self.assertRaises(ValueError):
                small_imports.save_upload(job["id"], "part.jsonl", io.BytesIO(b"abc"), 100)
            self.assertFalse((Path(job["folder"]) / "part.jsonl").exists())

            archive = self.root / "bomb.zip"
            with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as zf:
                zf.writestr("telemetry.jsonl", b"x" * 2048)

            real_open = zipfile.ZipFile
            class SpoofedZip(real_open):
                def infolist(self):
                    infos = super().infolist()
                    self._real_sizes = {info.filename: info.file_size for info in infos}
                    for info in infos:
                        info.file_size = 10
                    return infos

                def open(self, name, mode="r", pwd=None, *, force_zip64=False):
                    if hasattr(self, "_real_sizes") and getattr(name, "filename", None) in self._real_sizes:
                        name.file_size = self._real_sizes[name.filename]
                    return super().open(name, mode=mode, pwd=pwd, force_zip64=force_zip64)

            with patch("dashboard.backend.app.importers.zipfile.ZipFile", SpoofedZip):
                with self.assertRaises(ValueError):
                    small_imports.extract_zip(archive, self.root / "out")
            self.assertFalse((self.root / "out" / "telemetry.jsonl").exists())
        finally:
            small_imports.close()

    def test_ble_disconnect_callback_handles_closed_loop(self):
        import asyncio
        import sys
        import types

        captured_cb = {}

        class FakeBleakClient:
            def __init__(self, address, timeout=12.0, disconnected_callback=None):
                captured_cb["fn"] = disconnected_callback
                self.is_connected = False

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def start_notify(self, uuid, cb):
                return None

            async def stop_notify(self, uuid):
                return None

        fake_bleak = types.ModuleType("bleak")
        fake_bleak.BleakClient = FakeBleakClient
        with patch.dict(sys.modules, {"bleak": fake_bleak}):
            stream = BleLineStream("AA:BB:CC:DD:EE:FF", timeout_s=2.0)
            loop = stream._loop
            stream.close()
            self.assertTrue(loop.is_closed())
            # Must not raise RuntimeError: Event loop is closed
            captured_cb["fn"](None)

    def test_rust_stateful_cache_matches_python_across_filters(self):
        records = [
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-A", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 100, "rx_uptime_ms": 1000, "rssi_dbm": -55, "features": {"vibration_rms": 0.12}},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-A", "ugv_boot_id": "U1", "status": "CRC_FAIL", "seq": 2, "packet_bytes": 100, "rx_uptime_ms": 1500, "rssi_dbm": -58},
            {"record_type": "udp_rx", "node_id": 2, "boot_id": "N2-B", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 120, "rx_uptime_ms": 2000, "rssi_dbm": -62, "features": {"tilt_deg": 1.5}},
            {"record_type": "wifi_status", "ugv_boot_id": "U1", "rx_uptime_ms": 2100, "wifi_monitor_ok": True, "zone_id": 2, "connected_mask": 3, "usable_mask": 3},
            {"record_type": "sd_status", "ugv_boot_id": "U1", "rx_uptime_ms": 2200, "sd_ready": True, "storage_mode": "FULL_LOG"},
            {"record_type": "sik_rx", "uav_boot_id": "UAV-1", "ugv_boot_id": "U1", "frame_type": "sik_node", "node_id": 1, "boot_id": "N1-A", "status": "ACCEPTED", "seq": 1, "packet_bytes": 100, "rx_uptime_ms": 2300, "rssi_dbm": -70},
        ]
        sid = self._import_records(records, "stateful_parity")
        with self.store.connect(readonly=True) as db:
            cnt, max_id = db.execute(
                "SELECT COUNT(*), COALESCE(MAX(id), 0) FROM records WHERE session_id=?",
                (sid,),
            ).fetchone()
        expected_key = f"{self.store.path}:{sid}:{cnt}:{max_id}"
        accel.clear_cache()

        filter_cases = [{}, {"node": "1"}, {"boot": "N1-A"}, {"status": "ACCEPTED"}]
        with patch.dict(os.environ, {"SANCHAR_ENGINE": "rust"}):
            self.assertEqual(accel.active_engine(), "rust")
            self.assertTrue(accel.has_stateful_cache())
            rust_before = [summarize(self.store, sid, f) for f in filter_cases]
            self.assertIsNotNone(accel.analyze_cached(expected_key, {}))

        with patch.dict(os.environ, {"SANCHAR_ENGINE": "python"}):
            self.assertEqual(accel.active_engine(), "python")
            py_before = [summarize(self.store, sid, f) for f in filter_cases]

        self.store.update_session_metadata(
            sid,
            {"map_pins": {"node_1": {"lat": -7.27, "lon": 112.79, "note": "N1", "source": "USER PROVIDED"}}},
        )
        with patch.dict(os.environ, {"SANCHAR_ENGINE": "rust"}):
            rust_with_pin = summarize(self.store, sid, {})
        with patch.dict(os.environ, {"SANCHAR_ENGINE": "python"}):
            py_with_pin = summarize(self.store, sid, {})

        for flt, rs, py in zip(filter_cases, rust_before, py_before):
            with self.subTest(filters=flt):
                self.assertEqual(_strip_float_noise(rs), _strip_float_noise(py))
        self.assertEqual(_strip_float_noise(rust_with_pin), _strip_float_noise(py_with_pin))

        accel.clear_cache()
        self.assertIsNone(accel.analyze_cached(expected_key, {}))

    def test_store_insert_returns_id_on_insert_and_conflict(self):
        folder = self.root / "insert_conflict"
        folder.mkdir(parents=True, exist_ok=True)
        sid = self.store.create_session("Insert Test", folder, mode="archive", status="importing")
        fid = self.store.add_file(sid, folder / "telemetry.jsonl", "telemetry.jsonl", sha256="abc", size=64)
        rec = {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1-A", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "rx_uptime_ms": 1000}
        with self.store.connect() as db:
            id1 = self.store.insert(db, sid, fid, 1, 1, 1, rec, "dup_key_1", 0)
            id2 = self.store.insert(db, sid, fid, 1, 1, 1, rec, "dup_key_1", 0)
            count = db.execute("SELECT COUNT(*) FROM records WHERE session_id=?", (sid,)).fetchone()[0]
        self.assertIsInstance(id1, int)
        self.assertGreater(id1, 0)
        self.assertEqual(id1, id2)
        self.assertEqual(count, 1)



if __name__ == "__main__":
    unittest.main()
