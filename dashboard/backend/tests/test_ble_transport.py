import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from dashboard.backend.app.analysis import summarize
from dashboard.backend.app.capture import CaptureService
from dashboard.backend.app.config import Settings
from dashboard.backend.app.server import Application, make_handler
from dashboard.backend.app.store import Store


class FakeBleChunkStream:
    """Simulates a fragmented BLE NUS notify stream matching pyserial interface."""

    def __init__(self, chunks, disconnect_after=False):
        self._chunks = list(chunks)
        self._buf = bytearray()
        self._disconnect_after = disconnect_after
        self._idle_polls = 0
        self.closed = False
        self.writes = []

    @property
    def in_waiting(self):
        if self.closed:
            return 0
        if not self._buf and self._chunks:
            self._buf.extend(self._chunks.pop(0))
            return len(self._buf)
        if not self._buf and not self._chunks and self._disconnect_after:
            self._idle_polls += 1
            if self._idle_polls >= 2:
                raise OSError("Simulated BLE link drop")
        return len(self._buf)

    def read(self, size=1):
        if not self._buf and self._chunks:
            self._buf.extend(self._chunks.pop(0))
        if not self._buf:
            if self._disconnect_after:
                raise OSError("Simulated BLE link drop")
            return b""
        n = max(1, int(size))
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def write(self, data):
        self.writes.append(bytes(data))
        return len(data)

    def close(self):
        self.closed = True


class BleTransportTest(unittest.TestCase):
    def setUp(self):
        import shutil
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        repo_logger = Path(__file__).resolve().parents[3] / "analysis" / "python_scripts" / "multi_node_telemetry_logger.py"
        logger_copy = self.root / "analysis" / "python_scripts" / "multi_node_telemetry_logger.py"
        logger_copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(repo_logger, logger_copy)
        self.settings = Settings(self.root, self.root / "dashboard" / "data")
        self.settings.results.mkdir(parents=True, exist_ok=True)
        self.store = Store(self.settings)

    def tearDown(self):
        self.tmp.cleanup()

    def test_ble_devices_endpoint_and_start_validation(self):
        devices = [
            {
                "device": "AA:BB:CC:DD:EE:01",
                "address": "AA:BB:CC:DD:EE:01",
                "name": "SANCHAR-UGV-01",
                "rssi": -54,
                "service_uuids": ["6e400001-b5a3-f393-e0a9-e50e24dcca9e"],
                "is_sanchar": True,
                "description": "SANCHAR-UGV-01 · -54 dBm",
            }
        ]
        app = Application(self.settings)
        app.capture.ble_scanner = lambda: devices
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ble/devices", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                payload = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(len(payload), 1)
                self.assertEqual(payload[0]["name"], "SANCHAR-UGV-01")
                self.assertTrue(payload[0]["is_sanchar"])

            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/live/start",
                data=json.dumps({"transport": "lora", "port": ""}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(req, timeout=5)
            self.assertEqual(ctx.exception.code, 400)
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_ble_auto_selects_sanchar_and_reassembles_fragmented_lines(self):
        sys_line = (
            b'SYSTEM_JSON:{"record_type":"system_status","status":"UGV_READY",'
            b'"ble_ready":true,"ugv_id":"UGV-01","ugv_boot_id":"b_ble_1","rx_uptime_ms":1000}\n'
        )
        tel_line = (
            b'TELEMETRY_JSON:{"node_id":1,"node_name":"SHM","seq":10,"boot_id":"n1",'
            b'"ugv_boot_id":"b_ble_1","rx_uptime_ms":1500,"node_uptime_ms":1400,'
            b'"rssi":-52,"valid_packet":true,"payload":{"temp":27.5}}\n'
        )
        # Split lines across arbitrary BLE MTU notification boundaries.
        chunks = [
            sys_line[:55],
            sys_line[55:] + tel_line[:40],
            tel_line[40:115],
            tel_line[115:],
        ]
        stream = FakeBleChunkStream(chunks)
        opened_addresses = []

        def fake_ble_factory(addr):
            opened_addresses.append(addr)
            return stream

        service = CaptureService(
            self.store,
            ble_factory=fake_ble_factory,
            ble_scanner=lambda: [
                {
                    "device": "F4:12:FA:00:11:22",
                    "address": "F4:12:FA:00:11:22",
                    "name": "SANCHAR-UGV-01",
                    "rssi": -49,
                    "service_uuids": ["6e400001-b5a3-f393-e0a9-e50e24dcca9e"],
                    "is_sanchar": True,
                    "description": "SANCHAR-UGV-01 · -49 dBm",
                }
            ],
        )
        started = service.start(port=None, name="Uji BLE Auto", transport="ble")
        self.assertEqual(started["transport"], "ble")
        self.assertEqual(started["port"], "F4:12:FA:00:11:22")
        self.assertIsNone(started["baud"])

        deadline = time.time() + 5.0
        while time.time() < deadline:
            if service.status()["records"] >= 2:
                break
            time.sleep(0.05)

        stopped = service.stop()
        self.assertEqual(opened_addresses, ["F4:12:FA:00:11:22"])
        self.assertEqual(stopped["records"], 2)
        self.assertEqual(stopped["device_role"], "UGV")
        self.assertTrue(stream.closed)

        session_dir = Path(stopped["folder"])
        raw_lines = (session_dir / "serial_raw.jsonl").read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(raw_lines), 2)
        parsed = [json.loads(line) for line in raw_lines]
        self.assertTrue(parsed[0]["line"].startswith("SYSTEM_JSON:"))
        self.assertTrue(parsed[1]["line"].startswith("TELEMETRY_JSON:"))

    def test_ble_disconnect_triggers_reconnecting_state(self):
        sys_line = (
            b'SYSTEM_JSON:{"record_type":"system_status","status":"UGV_READY",'
            b'"ugv_id":"UGV-01","ugv_boot_id":"b_ble_2","rx_uptime_ms":2000}\n'
        )
        calls = 0

        def fake_ble_factory(_addr):
            nonlocal calls
            calls += 1
            if calls == 1:
                return FakeBleChunkStream([sys_line], disconnect_after=True)
            return FakeBleChunkStream([])

        service = CaptureService(self.store, ble_factory=fake_ble_factory)
        service.start(port="F4:12:FA:00:11:22", name="Uji BLE Reconnect", transport="ble")

        deadline = time.time() + 5.0
        saw_reconnecting = False
        while time.time() < deadline:
            st = service.status()
            if st["disconnections"] >= 1:
                saw_reconnecting = True
                break
            time.sleep(0.05)

        stopped = service.stop()
        self.assertTrue(saw_reconnecting)
        self.assertGreaterEqual(stopped["disconnections"], 1)
        self.assertGreaterEqual(calls, 2)

    def test_ble_large_telemetry_json_computes_wsn_pdr(self):
        lines = []
        for seq in range(1, 4):
            payload = {
                "record_type": "udp_rx",
                "rx_uptime_ms": 1000 + seq * 1000,
                "src_ip": "192.168.11.11",
                "src_port": 4210,
                "packet_bytes": 648,
                "status": "ACCEPTED",
                "node_id": 1,
                "node_name": "SHM",
                "expected_src_port": 4210,
                "session_index": seq,
                "first_seq": 1,
                "expected_rx_window": seq,
                "seq": seq,
                "boot_id": "n1_boot",
                "ugv_boot_id": "ugv_ble_large",
                "node_uptime_ms": 900 + seq * 1000,
                "rssi": -82,
                "valid_packet": True,
                "payload_json": json.dumps({"padding": "A" * 1350, "rms": 0.12}),
            }
            encoded = ("TELEMETRY_JSON:" + json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")
            self.assertGreater(len(encoded), 1700)
            lines.append(encoded)

        blob = b"".join(lines)
        chunks = [blob[i:i + 240] for i in range(0, len(blob), 240)]
        stream = FakeBleChunkStream(chunks)
        service = CaptureService(self.store, ble_factory=lambda _addr: stream)
        service.start(port="80:B5:4E:D0:B9:BD", name="Uji Telemetry BLE >1700B", transport="ble")

        saw_ble_recording_msg = False
        deadline = time.time() + 5.0
        while time.time() < deadline:
            st = service.status()
            if "Merekam BLE" in (st.get("message") or ""):
                saw_ble_recording_msg = True
            if st["records"] >= 3:
                break
            time.sleep(0.05)

        stopped = service.stop()
        self.assertEqual(stopped["records"], 3)
        self.assertEqual(stopped["device_role"], "UGV")
        self.assertTrue(saw_ble_recording_msg)

        summary = summarize(self.store, stopped["session_id"])
        self.assertEqual(summary["overview"]["telemetry"], 3)
        self.assertEqual(summary["overview"]["pdr"]["value"], 100.0)

    def test_live_command_endpoint_sends_gps_baud_commands_and_validates(self):
        sys_line = (
            b'SYSTEM_JSON:{"record_type":"system_status","status":"UGV_READY",'
            b'"ble_ready":true,"ugv_id":"UGV-01","ugv_boot_id":"b_cmd_1","rx_uptime_ms":1000}\n'
        )
        stream = FakeBleChunkStream([sys_line])
        app = Application(self.settings)
        app.capture = CaptureService(app.store, ble_factory=lambda _addr: stream)
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            def post_cmd(cmd):
                req = urllib.request.Request(
                    f"http://127.0.0.1:{port}/api/live/command",
                    data=json.dumps({"command": cmd}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=5) as resp:
                    return resp.status, json.loads(resp.read().decode("utf-8"))

            with self.assertRaises(urllib.error.HTTPError) as no_live_ctx:
                post_cmd("GPS_BAUD 38400")
            self.assertEqual(no_live_ctx.exception.code, 400)

            app.capture.start(port="80:B5:4E:D0:B9:BD", name="Uji Command BLE", transport="ble")
            deadline = time.time() + 5.0
            while time.time() < deadline:
                if app.capture.status().get("records", 0) >= 1 and app.capture._active_connection is not None:
                    break
                time.sleep(0.05)

            for valid_cmd in ("GPS_BAUD 38400", "GPS_BAUD AUTO", "GPS_SCAN", "GPS_PINSCAN", "GPS_SWAP", "GPS_RAW", "GPS_INIT_UBX"):
                status, body = post_cmd(valid_cmd)
                self.assertEqual(status, 200)
                self.assertTrue(body["ok"])
                self.assertEqual(body["command"], valid_cmd)

            self.assertEqual(
                stream.writes,
                [
                    b"GPS_BAUD 38400\n",
                    b"GPS_BAUD AUTO\n",
                    b"GPS_SCAN\n",
                    b"GPS_PINSCAN\n",
                    b"GPS_SWAP\n",
                    b"GPS_RAW\n",
                    b"GPS_INIT_UBX\n",
                ],
            )

            for bad_cmd in ("GPS_BAUD 12345", "RM_RF", "SIK_APPLY_433_OPT"):
                with self.assertRaises(urllib.error.HTTPError) as bad_ctx:
                    post_cmd(bad_cmd)
                self.assertEqual(bad_ctx.exception.code, 400)
                err_payload = json.loads(bad_ctx.exception.read().decode("utf-8"))
                self.assertIn("error", err_payload)

            with self.assertRaises(urllib.error.HTTPError) as not_found_ctx:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/nonexistent_route", timeout=5):
                    pass
            self.assertEqual(not_found_ctx.exception.code, 404)
            self.assertEqual(not_found_ctx.exception.headers.get("Content-Type"), "application/json; charset=utf-8")
            self.assertIn("error", json.loads(not_found_ctx.exception.read().decode("utf-8")))

            app.capture.stop()
        finally:
            app.close()
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    unittest.main()
