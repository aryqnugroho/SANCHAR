import gzip
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from dashboard.backend.app.analysis import haversine_m, summarize
from dashboard.backend.app.capture import CaptureService
from dashboard.backend.app.config import Settings
from dashboard.backend.app.importers import ImportService
from dashboard.backend.app.parsers import normalize
from dashboard.backend.app.server import Application, make_handler
from dashboard.backend.app.store import Store


class SpatialAndMapTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.settings = Settings(self.root, self.root / "dashboard" / "data")
        self.store = Store(self.settings)
        self.imports = ImportService(self.store)

    def tearDown(self):
        self.imports.close()
        self.temporary.cleanup()

    def _import_jsonl(self, records, name="gnss_exp"):
        folder = self.root / name
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "telemetry_0001.jsonl").write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
        return self.imports.index_directory(folder)

    def test_gnss_optional_parsing_and_no_fix_guard(self):
        legacy = normalize({"record_type": "udp_rx", "node_id": 1, "boot_id": "abc", "seq": 1, "status": "ACCEPTED"})
        self.assertNotIn("gnss", legacy)

        no_fix = normalize({"record_type": "udp_rx", "node_id": 1, "lat": 0.0, "lon": 0.0, "fix_valid": False, "satellites_used": 0})
        self.assertFalse(no_fix["gnss"]["fix_valid"])
        self.assertIsNone(no_fix["gnss"]["lat"])
        self.assertIsNone(no_fix["gnss"]["lon"])

        out_of_range = normalize({"record_type": "uav_telemetry", "uav_id": "1", "lat": 120.5, "lon": 107.6})
        self.assertFalse(out_of_range["gnss"]["fix_valid"])
        self.assertIsNone(out_of_range["gnss"]["lat"])

        valid_uav = normalize({
            "record_type": "uav_telemetry",
            "uav_id": "2",
            "latitude_deg": -6.914744,
            "longitude_deg": 107.60981,
            "altitude_m": 45.2,
            "fix_valid": True,
            "satellites_used": 11,
            "hdop": 0.9,
            "speed_m_s": 5.4,
            "course_deg": 90.0,
        })
        self.assertTrue(valid_uav["gnss"]["fix_valid"])
        self.assertAlmostEqual(valid_uav["gnss"]["lat"], -6.914744)
        self.assertAlmostEqual(valid_uav["gnss"]["lon"], 107.60981)
        self.assertEqual(valid_uav["gnss"]["satellites_used"], 11)
        self.assertEqual(valid_uav["uav_id"], "2")

    def test_spatial_summary_legacy_and_gnss_haversine(self):
        sid_legacy = self._import_jsonl([
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "b1", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 64, "rx_uptime_ms": 1000},
        ], "legacy_only")
        summary_legacy = summarize(self.store, sid_legacy)
        self.assertFalse(summary_legacy["capabilities"]["gnss"])
        self.assertFalse(summary_legacy["spatial"]["has_gnss"])
        self.assertEqual(summary_legacy["spatial"]["gnss_status"], "NOT MEASURED")
        self.assertEqual(len(summary_legacy["spatial"]["nodes"]), 3)
        self.assertEqual(summary_legacy["spatial"]["ugvs"][0]["label"], "UGV 1")
        self.assertEqual(summary_legacy["spatial"]["uavs"][0]["label"], "UAV 1")

        sid_gnss = self._import_jsonl([
            {"record_type": "ugv_status", "ugv_id": "1", "ugv_boot_id": "U1", "rx_uptime_ms": 1000, "lat": -6.915000, "lon": 107.610000, "fix_valid": True},
            {"record_type": "ugv_status", "ugv_id": "1", "ugv_boot_id": "U1", "rx_uptime_ms": 3000, "lat": -6.914744, "lon": 107.609810, "fix_valid": True, "course_deg": 45},
            {"record_type": "udp_rx", "node_id": 2, "boot_id": "b2", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 80, "rx_uptime_ms": 3500,
             "payload_json": json.dumps({"node_id": 2, "data": {"gps": {"lat": -6.915644, "lon": 107.609810, "fix_valid": True, "sats": 9}}})},
            {"record_type": "uav_telemetry", "uav_id": "1", "ugv_boot_id": "U1", "rx_uptime_ms": 4000, "lat": -6.913844, "lon": 107.609810, "alt_m": 30.0, "fix_valid": True},
        ], "with_gnss")
        summary_gnss = summarize(self.store, sid_gnss)
        self.assertTrue(summary_gnss["capabilities"]["gnss"])
        self.assertTrue(summary_gnss["spatial"]["has_gnss"])
        self.assertEqual(len(summary_gnss["spatial"]["ugvs"][0]["trajectory"]), 2)
        node2 = next(n for n in summary_gnss["spatial"]["nodes"] if n["node_id"] == 2)
        self.assertTrue(node2["has_gnss"])
        expected_dist = haversine_m(-6.915644, 107.609810, -6.914744, 107.609810)
        self.assertAlmostEqual(node2["distance_to_ugv_m"], round(expected_dist, 2))
        self.assertEqual(summary_gnss["spatial"]["uavs"][0]["link_state"], "CONNECTED")

    def test_http_map_pins_and_tile_proxy_cache_security(self):
        sid = self._import_jsonl([
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "b1", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 64, "rx_uptime_ms": 1000},
        ], "http_map")
        app = Application(self.settings)
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{server.server_port}"

            # Save notes first, then save map_pins separately — notes must be preserved.
            req_notes = urllib.request.Request(f"{base}/api/sessions/{sid}", data=json.dumps({"notes": "Catatan lapangan"}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req_notes) as resp:
                self.assertEqual(resp.status, 200)

            pins_payload = {"map_pins": {"node_1": {"lat": -6.9144, "lon": 107.6102, "note": "Gedung A"}}}
            req_pins = urllib.request.Request(f"{base}/api/sessions/{sid}", data=json.dumps(pins_payload).encode(), method="PATCH", headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req_pins) as resp:
                updated = json.loads(resp.read().decode())
                self.assertEqual(updated["metadata"]["user_notes"], "Catatan lapangan")
                self.assertEqual(updated["metadata"]["map_pins"]["node_1"]["source"], "USER PROVIDED")

            with urllib.request.urlopen(f"{base}/api/sessions/{sid}/analysis") as resp:
                analysis = json.loads(resp.read().decode())
                self.assertIn("node_1", analysis["spatial"]["manual_pins"])

            # Invalid tile coordinates or provider (including removed carto_light/opentopomap) -> 400
            for bad_path in (
                "/api/map/tile/bad_provider/1/0/0.png",
                "/api/map/tile/carto_light/10/818/531.png",
                "/api/map/tile/opentopomap/10/818/531.png",
                "/api/map/tile/osm/2/9/0.png",
            ):
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(f"{base}{bad_path}")
                self.assertEqual(ctx.exception.code, 400)
                ctx.exception.close()

            # Cached PNG tile -> served locally with HIT header
            tile_file = self.settings.data / "tile_cache" / "osm" / "10" / "818" / "531.tile"
            tile_file.parent.mkdir(parents=True, exist_ok=True)
            fake_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            tile_file.write_bytes(fake_png)
            with urllib.request.urlopen(f"{base}/api/map/tile/osm/10/818/531.png") as resp:
                self.assertEqual(resp.status, 200)
                self.assertEqual(resp.headers.get("X-Tile-Cache"), "HIT")
                self.assertEqual(resp.read(), fake_png)

            # Offline upstream fallback -> clean 204 without error
            import http.client
            with patch("dashboard.backend.app.server.urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
                conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                conn.request("GET", "/api/map/tile/osm/5/25/16.png")
                resp = conn.getresponse()
                self.assertEqual(resp.status, 204)
                conn.close()
        finally:
            app.close()
            server.shutdown()
            server.server_close()

    def test_uav_spatial_entry_reflects_real_sik_link_and_qos(self):
        sid = self._import_jsonl([
            {"record_type": "uav_ready", "uav_id": "UAV-01", "uav_boot_id": "UAVS1", "rx_uptime_ms": 300, "wifi_enabled": False, "mode": "RX_ONLY"},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVS1", "ugv_id": "UGV-01", "ugv_boot_id": "UGVS1", "frame_type": "sik_node", "status": "ACCEPTED", "sik_seq": 1, "rx_uptime_ms": 1000, "frame_bytes": 250, "node_id": 1, "node_name": "SHM", "boot_id": "NB1", "node_seq": 1, "state_version": 1, "node_link_state": "CONNECTED", "node_data_state": "AVAILABLE"},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVS1", "ugv_id": "UGV-01", "ugv_boot_id": "UGVS1", "frame_type": "sik_node", "status": "ACCEPTED", "sik_seq": 2, "rx_uptime_ms": 2000, "frame_bytes": 250, "node_id": 1, "node_name": "SHM", "boot_id": "NB1", "node_seq": 2, "state_version": 2, "node_link_state": "CONNECTED", "node_data_state": "AVAILABLE"},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVS1", "ugv_id": "UGV-01", "ugv_boot_id": "UGVS1", "status": "CRC_ERROR", "sik_seq": 0, "rx_uptime_ms": 2200, "frame_bytes": 250},
            {"record_type": "uav_status", "uav_id": "UAV-01", "uav_boot_id": "UAVS1", "ugv_boot_id": "UGVS1", "rx_uptime_ms": 2500, "link_state": "CONNECTED", "last_rx_age_ms": 500, "wifi_enabled": False, "mode": "RX_ONLY", "crc_errors": 1},
        ], "spatial_sik")
        summary = summarize(self.store, sid)
        uav = summary["spatial"]["uavs"][0]
        self.assertEqual(uav["link_state"], "CONNECTED")
        self.assertEqual(uav["radio_label"], "SiK Radio 433 MHz")
        self.assertEqual(uav["pdr_pct"], 100.0)
        self.assertEqual(uav["crc_errors"], 1)
        self.assertGreater(uav["throughput_bps"], 0)

    def test_sik_multi_boot_uses_latest_run_not_higher_stale_uptime(self):
        sid = self._import_jsonl([
            {"record_type": "sik_status", "ugv_id": "UGV-01", "ugv_boot_id": "RUN1", "rx_uptime_ms": 900000,
             "logger_timestamp_local": "2026-11-20T16:15:00+07:00", "sik_rf_state": "CONNECTED",
             "sik_rssi_valid": True, "sik_rssi_dbm": -65.0, "sik_rem_rssi_dbm": -68.0, "sik_noise_dbm": -100.0, "sik_snr_db": 35.0},
            {"record_type": "sik_status", "ugv_id": "UGV-01", "ugv_boot_id": "RUN2", "rx_uptime_ms": 150000,
             "logger_timestamp_local": "2026-11-20T16:20:00+07:00", "sik_rf_state": "DISCONNECTED",
             "sik_rssi_valid": True, "sik_rssi_dbm": -115.0, "sik_rem_rssi_dbm": None, "sik_noise_dbm": -116.0, "sik_snr_db": 1.0},
        ], "sik_multiboot")
        summary = summarize(self.store, sid)
        self.assertEqual(summary["sik"]["link"]["state"], "DISCONNECTED")
        self.assertEqual(summary["sik"]["link"]["ugv_boot_id"], "RUN2")
        self.assertEqual(summary["sik"]["rssi"]["latest"]["rf_state"], "DISCONNECTED")
        self.assertEqual(summary["sik"]["rssi"]["latest"]["ugv_rssi_dbm"], -115.0)
        self.assertIsNone(summary["sik"]["rssi"]["latest"]["uav_rssi_dbm"])
        self.assertEqual(summary["spatial"]["uavs"][0]["link_state"], "DISCONNECTED")

    def test_http_map_pins_accepts_ugv_and_uav_string_ids(self):
        sid = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "U2", "rx_uptime_ms": 1000, "fix_valid": False},
        ], "http_map_str_ids")
        app = Application(self.settings)
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{server.server_port}"
            pins_payload = {
                "map_pins": {
                    "ugv_UGV-01": {"lat": -7.276700, "lon": 112.794800, "note": "Pos UGV"},
                    "uav_UAV-01": {"lat": -7.276500, "lon": 112.794700, "note": "Pos UAV"},
                }
            }
            req = urllib.request.Request(
                f"{base}/api/sessions/{sid}",
                data=json.dumps(pins_payload).encode(),
                method="PATCH",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req) as resp:
                self.assertEqual(resp.status, 200)
                updated = json.loads(resp.read().decode())
                self.assertIn("ugv_UGV-01", updated["metadata"]["map_pins"])
                self.assertIn("uav_UAV-01", updated["metadata"]["map_pins"])

            bad_req = urllib.request.Request(
                f"{base}/api/sessions/{sid}",
                data=json.dumps({"map_pins": {"ugv_../bad": {"lat": -7.2, "lon": 112.7}}}).encode(),
                method="PATCH",
                headers={"Content-Type": "application/json"},
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_req)
            self.assertEqual(ctx.exception.code, 400)
            ctx.exception.close()
        finally:
            app.close()
            server.shutdown()
            server.server_close()

    def test_hardware_detection_states_for_microsd_and_ugv_gps(self):
        sid_not_detected = self._import_jsonl([
            {"record_type": "sd_status", "ugv_id": "UGV-01", "ugv_boot_id": "B1", "rx_uptime_ms": 1000, "sd_ready": False, "storage_mode": "FULL_LOG", "sd_queue_dropped": 5, "sd_write_errors": 0},
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B1", "rx_uptime_ms": 1200, "gps_ready": True, "gps_baud": 9600, "gps_rx_gpio": 16, "gps_tx_gpio": 15, "fix_valid": False, "fix_type": "NO_FIX", "gps_rx_bytes": 0, "gps_nmea_ok": 0, "gps_checksum_err": 0, "position_source": "AUTO"},
        ], "hw_not_detected")
        s1 = summarize(self.store, sid_not_detected)
        self.assertEqual(s1["hardware"]["microsd"]["state"], "NOT_DETECTED")
        self.assertFalse(s1["hardware"]["microsd"]["detected"])
        self.assertEqual(s1["hardware"]["ugv_gps"]["state"], "NOT_DETECTED")
        self.assertFalse(s1["hardware"]["ugv_gps"]["detected"])
        self.assertIsNone(s1["hardware"]["ugv_gps"]["source"])
        self.assertEqual(s1["spatial"]["ugvs"][0]["gps_state"], "NOT_DETECTED")

        sid_searching = self._import_jsonl([
            {"record_type": "sd_status", "ugv_id": "UGV-01", "ugv_boot_id": "B2", "rx_uptime_ms": 1000, "sd_ready": True, "storage_mode": "FULL_LOG", "sd_queue_dropped": 0, "sd_write_errors": 0},
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B2", "rx_uptime_ms": 1200, "gps_ready": True, "gps_baud": 9600, "gps_rx_gpio": 16, "gps_tx_gpio": 15, "fix_valid": False, "fix_type": "NO_FIX", "gps_rx_bytes": 512, "gps_nmea_ok": 8, "gps_checksum_err": 0, "position_source": "NEO-6M"},
        ], "hw_searching")
        s2 = summarize(self.store, sid_searching)
        self.assertEqual(s2["hardware"]["microsd"]["state"], "CONNECTED")
        self.assertTrue(s2["hardware"]["microsd"]["detected"])
        self.assertEqual(s2["hardware"]["ugv_gps"]["state"], "SEARCHING")
        self.assertTrue(s2["hardware"]["ugv_gps"]["detected"])
        self.assertEqual(s2["hardware"]["ugv_gps"]["source"], "NEO-6M")

        sid_invalid_uart = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B3", "rx_uptime_ms": 1200, "gps_ready": True, "gps_baud": 9600, "fix_valid": False, "gps_rx_bytes": 240, "gps_nmea_ok": 0, "gps_checksum_err": 4},
        ], "hw_invalid_uart")
        s3 = summarize(self.store, sid_invalid_uart)
        self.assertEqual(s3["hardware"]["microsd"]["state"], "NOT_MEASURED")
        self.assertEqual(s3["hardware"]["ugv_gps"]["state"], "UART_INVALID")

        sid_fix = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B4", "rx_uptime_ms": 2000, "gps_ready": True, "gps_baud": 9600, "fix_valid": True, "fix_type": "3D", "latitude_deg": -7.2766, "longitude_deg": 112.7947, "satellites_used": 9, "gps_rx_bytes": 1800, "gps_nmea_ok": 24, "position_source": "NEO-M8N"},
        ], "hw_fix")
        s4 = summarize(self.store, sid_fix)
        self.assertEqual(s4["hardware"]["ugv_gps"]["state"], "FIX")
        self.assertTrue(s4["hardware"]["ugv_gps"]["detected"])
        self.assertEqual(s4["hardware"]["ugv_gps"]["source"], "NEO-M8N")
        self.assertIn("3D", s4["hardware"]["ugv_gps"]["label"])

        sid_multignss = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B5", "rx_uptime_ms": 2200, "gps_ready": True, "gps_baud": 9600, "fix_valid": False, "fix_type": "NO_FIX", "gps_rx_bytes": 640, "gps_nmea_ok": 10, "position_source": "Multi-GNSS"},
        ], "hw_multignss")
        s5 = summarize(self.store, sid_multignss)
        self.assertEqual(s5["hardware"]["ugv_gps"]["state"], "SEARCHING")
        self.assertEqual(s5["hardware"]["ugv_gps"]["source"], "Multi-GNSS")

        sid_ubx_only = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B6", "rx_uptime_ms": 2400, "gps_ready": True, "gps_baud": 38400, "gps_baud_mode": "AUTO", "gps_protocol": "UBX", "fix_valid": False, "fix_type": "NO_FIX", "gps_rx_bytes": 920, "gps_nmea_ok": 0, "gps_ubx_ok": 10, "position_source": "NEO-M8N"},
        ], "hw_ubx_only")
        s6 = summarize(self.store, sid_ubx_only)
        self.assertEqual(s6["hardware"]["ugv_gps"]["state"], "SEARCHING")
        self.assertTrue(s6["hardware"]["ugv_gps"]["detected"])
        self.assertEqual(s6["hardware"]["ugv_gps"]["baud"], 38400)
        self.assertEqual(s6["hardware"]["ugv_gps"]["ubx_ok"], 10)
        self.assertIn("10 UBX", s6["hardware"]["ugv_gps"]["detail"])

        sid_scanning = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B7", "rx_uptime_ms": 2600, "gps_ready": True, "gps_baud": 57600, "gps_baud_mode": "AUTO", "gps_baud_scanning": True, "gps_protocol": "NONE", "fix_valid": False, "fix_type": "NO_FIX", "gps_rx_bytes": 64, "gps_nmea_ok": 0, "gps_ubx_ok": 0},
        ], "hw_scanning")
        s7 = summarize(self.store, sid_scanning)
        self.assertEqual(s7["hardware"]["ugv_gps"]["state"], "SCANNING")
        self.assertTrue(s7["hardware"]["ugv_gps"]["baud_scanning"])
        self.assertEqual(s7["hardware"]["ugv_gps"]["short_label"], "Scanning")

        sid_switched = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B8", "rx_uptime_ms": 1000, "gps_ready": True, "gps_baud": 9600, "gps_baud_mode": "AUTO", "gps_baud_scanning": True, "fix_valid": False, "fix_type": "NO_FIX", "gps_rx_bytes": 300, "gps_nmea_ok": 0, "gps_ubx_ok": 0},
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B8", "rx_uptime_ms": 3800, "gps_ready": True, "gps_baud": 38400, "gps_baud_mode": "AUTO", "gps_baud_locked": True, "gps_baud_scanning": False, "gps_protocol": "UBX", "fix_valid": True, "fix_type": "3D", "latitude_deg": -7.2766, "longitude_deg": 112.7947, "satellites_used": 11, "gps_rx_bytes": 420, "gps_nmea_ok": 0, "gps_ubx_ok": 6, "position_source": "NEO-M8N"},
        ], "hw_switched")
        s8 = summarize(self.store, sid_switched)
        self.assertEqual(s8["hardware"]["ugv_gps"]["state"], "FIX")
        self.assertEqual(s8["hardware"]["ugv_gps"]["baud"], 38400)
        self.assertEqual(s8["hardware"]["ugv_gps"]["ubx_ok"], 6)
        self.assertEqual(s8["hardware"]["ugv_gps"]["rx_bytes"], 420)

        sid_low_bytes = self._import_jsonl([
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "B9", "rx_uptime_ms": 1200, "gps_ready": True, "gps_baud": 9600, "fix_valid": False, "gps_rx_bytes": 1, "gps_nmea_ok": 0, "gps_ubx_ok": 0},
        ], "hw_low_bytes")
        s9 = summarize(self.store, sid_low_bytes)
        self.assertEqual(s9["hardware"]["ugv_gps"]["state"], "UART_INVALID")
        self.assertIn("cek TX/RX", s9["hardware"]["ugv_gps"]["detail"])

    def test_session_rename_and_safe_delete_with_dismissal_and_managed_files(self):
        managed_dir = self.settings.results / "run_managed_01"
        managed_dir.mkdir(parents=True, exist_ok=True)
        (managed_dir / "telemetry.csv").write_text("record_type,node_id,boot_id,ugv_boot_id,status,seq,packet_bytes,rx_uptime_ms\n", encoding="utf-8")
        (managed_dir / "serial_raw.jsonl").write_text(
            json.dumps({"line": 'TELEMETRY_JSON:{"record_type":"udp_rx","node_id":1,"boot_id":"b1","ugv_boot_id":"U1","status":"ACCEPTED","seq":1,"packet_bytes":64,"rx_uptime_ms":1000}'}) + "\n",
            encoding="utf-8",
        )
        sid_managed = self.imports.index_directory(managed_dir, "Sesi Managed")

        external_dir = self.root / "external_logs"
        external_dir.mkdir(parents=True, exist_ok=True)
        (external_dir / "telemetry_0001.jsonl").write_text(
            json.dumps({"record_type": "udp_rx", "node_id": 2, "boot_id": "b2", "ugv_boot_id": "U2", "status": "ACCEPTED", "seq": 1, "packet_bytes": 64, "rx_uptime_ms": 1000}) + "\n",
            encoding="utf-8",
        )
        sid_external = self.imports.index_directory(external_dir, "Sesi External")

        app = Application(self.settings)
        sid_live = app.store.create_session("Sesi Live", self.settings.results / "run_live_01", mode="live", status="recording")
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{server.server_port}"
            with urllib.request.urlopen(f"{base}/api/sessions") as resp:
                listed = {s["id"]: s for s in json.loads(resp.read().decode())}
                self.assertTrue(listed[sid_managed]["can_delete_files"])
                self.assertFalse(listed[sid_external]["can_delete_files"])

            # Rename valid and reject blank name.
            req_rename = urllib.request.Request(f"{base}/api/sessions/{sid_external}", data=json.dumps({"name": "Uji Lapangan PENS"}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req_rename) as resp:
                self.assertEqual(json.loads(resp.read().decode())["name"], "Uji Lapangan PENS")

            req_blank = urllib.request.Request(f"{base}/api/sessions/{sid_external}", data=json.dumps({"name": "   "}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(req_blank)
            self.assertEqual(ctx.exception.code, 400)
            ctx.exception.close()

            # Deleting active recording must return 409.
            req_live_del = urllib.request.Request(f"{base}/api/sessions/{sid_live}", method="DELETE")
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(req_live_del)
            self.assertEqual(ctx.exception.code, 409)
            ctx.exception.close()

            # Delete external session (even with delete_files=true) keeps external_dir intact & dismisses re-scan.
            req_ext_del = urllib.request.Request(f"{base}/api/sessions/{sid_external}", data=json.dumps({"delete_files": True}).encode(), method="DELETE", headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req_ext_del) as resp:
                res = json.loads(resp.read().decode())
                self.assertTrue(res["deleted"])
                self.assertFalse(res["files_deleted"])
            self.assertTrue(external_dir.exists())

            # Delete managed session index-only first -> preserved on disk and ignored on scan().
            req_idx_del = urllib.request.Request(f"{base}/api/sessions/{sid_managed}", method="DELETE")
            with urllib.request.urlopen(req_idx_del) as resp:
                res = json.loads(resp.read().decode())
                self.assertTrue(res["deleted"])
                self.assertFalse(res["files_deleted"])
            self.assertTrue(managed_dir.exists())
            req_scan = urllib.request.Request(f"{base}/api/repository/scan", data=b"{}", method="POST", headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req_scan) as resp:
                scan_job = json.loads(resp.read().decode())
            import time
            for _ in range(30):
                with urllib.request.urlopen(f"{base}/api/jobs/{scan_job['id']}") as resp:
                    status = json.loads(resp.read().decode())["status"]
                    if status in {"completed", "failed"}:
                        self.assertEqual(status, "completed")
                        break
                time.sleep(0.05)
            self.assertFalse(any(s["id"] == sid_managed for s in app.store.sessions()))
            self.assertFalse(any(s["source_path"] == str(managed_dir) for s in app.store.sessions()))

            # Re-importing explicitly clears dismissal; deleting with delete_files=true removes managed folder.
            sid_reimported = app.imports.index_directory(managed_dir, "Sesi Managed Ulang")
            req_disk_del = urllib.request.Request(f"{base}/api/sessions/{sid_reimported}", data=json.dumps({"delete_files": True}).encode(), method="DELETE", headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req_disk_del) as resp:
                res = json.loads(resp.read().decode())
                self.assertTrue(res["deleted"])
                self.assertTrue(res["files_deleted"])
            self.assertFalse(managed_dir.exists())
        finally:
            app.close()
            server.shutdown()
            server.server_close()

    def test_uav_ack_on_ugv_session_and_manual_pin_distance_fallback(self):
        sid = self._import_jsonl([
            {
                "record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "UGVBOOT1",
                "rx_uptime_ms": 1000, "fix_valid": False, "fix_type": "NO_FIX", "satellites_used": 0,
            },
            {
                "record_type": "sik_tx", "ugv_id": "UGV-01", "ugv_boot_id": "UGVBOOT1",
                "rx_uptime_ms": 2000, "sik_seq": 10, "frame_type": "sik_hb", "frame_bytes": 240,
                "sik_tx_ok": 10, "sik_tx_deferred": 0, "sik_tx_errors": 0, "throughput_bps": 2100.0,
                "sik_rf_state": "CONNECTED", "sik_rssi_valid": True, "sik_rssi_dbm": -32.3, "sik_rem_rssi_dbm": -35.4,
            },
            {
                "record_type": "uav_ack", "ugv_id": "UGV-01", "ugv_boot_id": "UGVBOOT1",
                "uav_id": "UAV-01", "uav_boot_id": "RASPIBOOT1234567", "uav_platform": "RASPI5",
                "mode": "BIDIRECTIONAL_ACK", "ack_seq": 1, "rx_uptime_ms": 3000,
                "uav_link_state": "CONNECTED", "link_state": "CONNECTED", "sik_seq": 10,
                "unique_rx": 10, "expected_rx_window": 10, "pdr_est_pct": 100.0, "plr_est_pct": 0.0,
                "throughput_bps": 2050.0, "crc_errors": 0, "framing_errors": 0, "last_rx_age_ms": 250,
                "fix_valid": True, "fix_type": "DGPS", "satellites_used": 25,
                "latitude_deg": -7.618171, "longitude_deg": 112.846499,
                "altitude_m": 40.5, "relative_alt_m": 12.0, "hdop": 0.6, "speed_m_s": 0.2, "course_deg": 101.0,
            },
        ], "uav_ack_manual_fallback")

        # Without UGV fix or manual pin, UAV GNSS is valid but distance is None (never 0).
        s_no_ref = summarize(self.store, sid)
        self.assertEqual(s_no_ref["sik"]["link"]["source"], "UGV_WITH_UAV_ACK")
        self.assertEqual(s_no_ref["sik"]["link"]["uav_platform"], "RASPI5")
        self.assertEqual(s_no_ref["sik"]["link"]["uav_ack_count"], 1)
        self.assertEqual(s_no_ref["sik"]["overview"]["pdr"]["value"], 100.0)
        self.assertTrue(s_no_ref["spatial"]["uavs"][0]["has_gnss"])
        self.assertIsNone(s_no_ref["spatial"]["uavs"][0]["distance_to_ugv_m"])

        # Add manual UGV pin -> distance_to_ugv_m and distance_3d_m (AGL_REL) compute automatically.
        self.store.update_session(sid, metadata={"map_pins": {
            "ugv_UGV-01": {"lat": -7.619071, "lon": 112.846499, "note": "Base UGV", "source": "USER PROVIDED"}
        }})
        s_pin = summarize(self.store, sid)
        uav = s_pin["spatial"]["uavs"][0]
        expected_2d = round(haversine_m(-7.618171, 112.846499, -7.619071, 112.846499), 2)
        self.assertAlmostEqual(uav["distance_to_ugv_m"], expected_2d, places=2)
        self.assertEqual(uav["distance_source"], "GNSS_TO_MANUAL_UGV_PIN")
        self.assertEqual(uav["distance_3d_basis"], "AGL_REL")
        self.assertGreater(uav["distance_3d_m"], uav["distance_to_ugv_m"])
        self.assertNotIn("goodput", json.dumps(s_pin).lower())

    def test_hop2_gps_utc_owd_and_distance_analysis_hop1_hop2(self):
        # Simulate Hop 1 node telemetry + wifi_status + UGV GNSS movement + Hop 2 UAV ACK with RSSI & OWD.
        records = [
            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "UGV1", "rx_uptime_ms": 1000, "fix_valid": True, "fix_type": "3D", "latitude_deg": -7.618171, "longitude_deg": 112.846499, "altitude_m": 28.0, "satellites_used": 14},
            {"record_type": "wifi_status", "ugv_id": "UGV-01", "ugv_boot_id": "UGV1", "rx_uptime_ms": 1100, "wifi_monitor_ok": True, "zone_id": 1, "nodes": [{"node_id": 1, "rssi_valid": True, "rssi_dbm": -62}]},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "NB1", "ugv_boot_id": "UGV1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 240, "rx_uptime_ms": 1150, "pdr_est_pct": 100.0, "throughput_bps": 1920.0},
            {"record_type": "uav_ack", "ugv_id": "UGV-01", "ugv_boot_id": "UGV1", "uav_id": "UAV-01", "uav_boot_id": "UAV1", "uav_platform": "RASPI5", "mode": "BIDIRECTIONAL_ACK", "ack_seq": 1, "sik_seq": 10, "rx_uptime_ms": 1200, "link_state": "CONNECTED", "unique_rx": 10, "expected_rx_window": 10, "pdr_est_pct": 100.0, "throughput_bps": 1800.0, "distance_2d_m": 5.0, "distance_3d_m": 6.0, "sik_rssi_dbm": -22.0, "sik_rem_rssi_dbm": -25.0, "sik_snr_db": 80.0, "owd_ms": 95.0, "owd_basis": "GPS_UTC_NMEA_MAVLINK"},

            {"record_type": "ugv_gps", "ugv_id": "UGV-01", "ugv_boot_id": "UGV1", "rx_uptime_ms": 5000, "fix_valid": True, "fix_type": "3D", "latitude_deg": -7.618351, "longitude_deg": 112.846499, "altitude_m": 28.0, "satellites_used": 14},
            {"record_type": "wifi_status", "ugv_id": "UGV-01", "ugv_boot_id": "UGV1", "rx_uptime_ms": 5100, "wifi_monitor_ok": True, "zone_id": 1, "nodes": [{"node_id": 1, "rssi_valid": True, "rssi_dbm": -78}]},
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "NB1", "ugv_boot_id": "UGV1", "status": "ACCEPTED", "seq": 2, "packet_bytes": 240, "rx_uptime_ms": 5150, "pdr_est_pct": 85.0, "throughput_bps": 1400.0},
            {"record_type": "uav_ack", "ugv_id": "UGV-01", "ugv_boot_id": "UGV1", "uav_id": "UAV-01", "uav_boot_id": "UAV1", "uav_platform": "RASPI5", "mode": "BIDIRECTIONAL_ACK", "ack_seq": 2, "sik_seq": 15, "rx_uptime_ms": 5200, "link_state": "CONNECTED", "unique_rx": 15, "expected_rx_window": 15, "pdr_est_pct": 98.0, "throughput_bps": 1750.0, "distance_2d_m": 25.0, "distance_3d_m": 26.0, "sik_rssi_dbm": -42.0, "sik_rem_rssi_dbm": -44.0, "sik_snr_db": 62.0, "owd_ms": 110.0, "owd_basis": "GPS_UTC_NMEA_MAVLINK"},

            {"record_type": "uav_ack", "ugv_id": "UGV-01", "ugv_boot_id": "UGV1", "uav_id": "UAV-01", "uav_boot_id": "UAV1", "uav_platform": "RASPI5", "mode": "BIDIRECTIONAL_ACK", "ack_seq": 3, "sik_seq": 20, "rx_uptime_ms": 9200, "link_state": "CONNECTED", "unique_rx": 20, "expected_rx_window": 20, "pdr_est_pct": 95.0, "throughput_bps": 1650.0, "distance_2d_m": 45.0, "distance_3d_m": 46.0, "sik_rssi_dbm": -55.0, "sik_rem_rssi_dbm": -58.0, "sik_snr_db": 48.0, "owd_ms": 125.0, "owd_basis": "GPS_UTC_NMEA_MAVLINK"},
        ]
        sid = self._import_jsonl(records, "dist_owd_analysis")

        # Pin Node 1 manually (USER PROVIDED) at origin (-7.618171, 112.846499) -> 0 m at t=1.1s, ~20 m at t=5.1s.
        self.store.update_session(sid, metadata={"map_pins": {
            "node_1": {"lat": -7.618171, "lon": 112.846499, "note": "Gedung SHM", "source": "USER PROVIDED"}
        }})
        summary = summarize(self.store, sid)

        # Hop 2 OWD aggregated cleanly
        self.assertAlmostEqual(summary["sik"]["overview"]["owd"]["value"], 110.0, places=2)
        self.assertEqual(summary["sik"]["overview"]["owd"]["validity"], "VALID")
        self.assertEqual(len(summary["sik"]["series"]["owd"]), 3)
        # Recent frames include bidirectional ACK entries
        self.assertTrue(any(f["direction"] == "ACK" for f in summary["sik"]["recent_frames"]))

        # Hop 1 OWD remains honest NOT MEASURED (node tanpa GPS)
        self.assertIsNone(summary["qos"][0]["owd"]["value"])

        # Distance analysis Hop 2
        da = summary["distance_analysis"]
        h2 = da["hop2"]
        self.assertTrue(h2["has_data"])
        self.assertEqual(h2["count"], 3)
        self.assertLess(h2["correlations"]["ugv_rssi"], -0.9)
        self.assertLess(h2["correlations"]["snr"], -0.9)
        self.assertEqual(len(h2["bins"]), 3)

        # Distance analysis Hop 1 via Node 1 USER PROVIDED pin vs UGV GNSS trajectory
        h1 = da["hop1"]
        self.assertTrue(h1["has_data"])
        self.assertEqual(h1["pinned_nodes"], [1])
        self.assertEqual(h1["unpinned_nodes"], [2, 3])
        n1 = h1["by_node"]["1"]
        self.assertEqual(n1["position_source"], "USER PROVIDED")
        self.assertEqual(n1["count"], 2)
        self.assertLess(n1["series"]["rssi"][0][0], 1.0)
        self.assertGreater(n1["series"]["rssi"][1][0], 15.0)
        self.assertNotIn("goodput", json.dumps(summary).lower())

    def test_saved_map_pins_bootstrap_presets_auto_load_and_gzip(self):
        # Historical session with manual pins already saved before app_settings exists.
        sid_hist = self._import_jsonl([
            {"record_type": "udp_rx", "node_id": 1, "boot_id": "N1", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 64, "rx_uptime_ms": 1000},
            {"record_type": "udp_rx", "node_id": 2, "boot_id": "N2", "ugv_boot_id": "U1", "status": "ACCEPTED", "seq": 1, "packet_bytes": 64, "rx_uptime_ms": 1100},
        ], "hist_pins_seed")
        self.store.update_session(sid_hist, metadata={"map_pins": {
            "node_1": {"lat": -7.6181, "lon": 112.8461, "note": "Titik Gedung A", "source": "USER PROVIDED"},
            "node_2": {"lat": -7.6184, "lon": 112.8465, "note": "Titik Lereng B", "source": "USER PROVIDED"},
            "ugv_1": {"lat": -7.6182, "lon": 112.8462, "note": "Pos Start", "source": "USER PROVIDED"},
        }})

        # Retroactive bootstrap should find node_1/node_2 automatically (excluding ugv_1 from default node pins).
        app = Application(self.settings)
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{server.server_port}"
            with urllib.request.urlopen(f"{base}/api/map/pins/saved") as resp:
                saved = json.loads(resp.read().decode())
            self.assertTrue(saved["auto_apply_nodes"])
            self.assertEqual(set(saved["default_pins"].keys()), {"node_1", "node_2"})
            self.assertEqual(len(saved["recent_sessions"]), 1)
            self.assertEqual(saved["recent_sessions"][0]["node_pin_count"], 2)
            self.assertEqual(saved["recent_sessions"][0]["total_pin_count"], 3)

            # PATCH /api/sessions/<sid> auto-syncs node_3 into default_pins without wiping node_1/node_2.
            patch_req = urllib.request.Request(
                f"{base}/api/sessions/{sid_hist}",
                data=json.dumps({"map_pins": {"node_3": {"lat": -7.6189, "lon": 112.8469, "note": "Victim Node"}}}).encode(),
                method="PATCH",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(patch_req) as resp:
                self.assertEqual(json.loads(resp.read().decode())["metadata"]["map_pins"]["node_3"]["source"], "USER PROVIDED")

            with urllib.request.urlopen(f"{base}/api/map/pins/saved") as resp:
                saved_after_patch = json.loads(resp.read().decode())
            self.assertEqual(set(saved_after_patch["default_pins"].keys()), {"node_1", "node_2", "node_3"})

            # Save named preset, reject empty preset name, then delete preset.
            put_preset = urllib.request.Request(
                f"{base}/api/map/pins/saved",
                data=json.dumps({
                    "save_preset": {
                        "name": "Lapangan Timur",
                        "pins": {"node_1": {"lat": -7.619, "lon": 112.847, "note": "Zona Timur"}},
                    }
                }).encode(),
                method="PUT",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(put_preset) as resp:
                res_preset = json.loads(resp.read().decode())
            self.assertIn("Lapangan Timur", res_preset["presets"])

            bad_preset = urllib.request.Request(
                f"{base}/api/map/pins/saved",
                data=json.dumps({"save_preset": {"name": "   ", "pins": {"node_1": {"lat": -7.6, "lon": 112.8}}}}).encode(),
                method="PUT",
                headers={"Content-Type": "application/json"},
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_preset)
            self.assertEqual(ctx.exception.code, 400)
            ctx.exception.close()

            del_preset = urllib.request.Request(
                f"{base}/api/map/pins/saved",
                data=json.dumps({"delete_preset": "Lapangan Timur"}).encode(),
                method="PUT",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(del_preset) as resp:
                self.assertNotIn("Lapangan Timur", json.loads(resp.read().decode())["presets"])

            # Store fast lookup methods and gzipped analysis endpoint.
            revs = app.store.session_revisions()
            self.assertTrue(any(r["id"] == sid_hist for r in revs))
            self.assertGreaterEqual(len(app.store.source_path_refcounts()), 1)

            req_gz = urllib.request.Request(
                f"{base}/api/sessions/{sid_hist}/analysis",
                headers={"Accept-Encoding": "gzip"},
            )
            with urllib.request.urlopen(req_gz) as resp:
                self.assertEqual(resp.headers.get("Content-Encoding"), "gzip")
                raw_gz = resp.read()
                decoded = json.loads(gzip.decompress(raw_gz).decode("utf-8"))
            self.assertEqual(decoded["session"]["id"], sid_hist)
            self.assertNotIn("goodput", json.dumps(decoded).lower())

            # CaptureService.start() auto-loads node_1..3 when auto_apply_nodes is True, and skips when False.
            class DummyBle:
                in_waiting = 0
                def read(self, size=1): return b""
                def write(self, data): return len(data)
                def close(self): pass

            cap = CaptureService(app.store, ble_factory=lambda *a, **kw: DummyBle())
            st1 = cap.start(port="AA:BB:CC:DD:EE:01", name="Live Auto Pin On", transport="ble")
            try:
                sess1 = app.store.session(st1["session_id"])
                self.assertEqual(sess1["metadata"].get("map_pins_origin"), "AUTO_LOADED_SAVED_NODES")
                self.assertEqual(set(sess1["metadata"].get("map_pins", {}).keys()), {"node_1", "node_2", "node_3"})
                self.assertEqual(sess1["metadata"]["map_pins"]["node_1"]["source"], "USER PROVIDED")
            finally:
                cap.stop()

            toggle_off = urllib.request.Request(
                f"{base}/api/map/pins/saved",
                data=json.dumps({"auto_apply_nodes": False}).encode(),
                method="PUT",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(toggle_off) as resp:
                self.assertFalse(json.loads(resp.read().decode())["auto_apply_nodes"])

            st2 = cap.start(port="AA:BB:CC:DD:EE:01", name="Live Auto Pin Off", transport="ble")
            try:
                sess2 = app.store.session(st2["session_id"])
                self.assertFalse(sess2["metadata"].get("map_pins"))
            finally:
                cap.stop()
        finally:
            server.shutdown()
            server.server_close()
