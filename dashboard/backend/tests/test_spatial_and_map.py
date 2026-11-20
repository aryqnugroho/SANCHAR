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
