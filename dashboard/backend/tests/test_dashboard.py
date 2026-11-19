import io
import json
import shutil
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace

from dashboard.backend.app.analysis import summarize, thin
from dashboard.backend.app.capture import CaptureService
from dashboard.backend.app.config import Settings
from dashboard.backend.app.importers import ImportService
from dashboard.backend.app.parsers import normalize, parse_serial, safe_relative
from dashboard.backend.app.server import report_html
from dashboard.backend.app.store import Store

ROOT = Path(__file__).resolve().parents[3]


class DashboardTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.settings = Settings(self.root, self.root / "dashboard" / "data")
        self.store = Store(self.settings)
        self.imports = ImportService(self.store)

    def tearDown(self):
        self.imports.close()
        self.temporary.cleanup()

    def fixture(self, records, name="experiment"):
        folder = self.root / name
        folder.mkdir()
        (folder / "telemetry_0001.jsonl").write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
        return folder

    @staticmethod
    def packet(seq, status="ACCEPTED", **values):
        return {"record_type": "udp_rx", "node_id": 1, "boot_id": "1234567890123456", "ugv_boot_id": "UGV-A",
                "status": status, "seq": seq, "packet_bytes": 100, "rx_uptime_ms": seq * 1000,
                "logger_timestamp_local": f"2026-11-11T10:00:{seq:02d}+07:00", **values}

    def test_verified_real_sessions_and_mirror_deduplication(self):
        new = self.imports.index_directory(ROOT / "results/raw_data/multi_node_telemetry/20261110_235150_616022")
        result = summarize(self.store, new)
        self.assertEqual(result["overview"]["logical_records"], 744)
        self.assertEqual(len(result["connectivity"]["series"]), 676)
        self.assertIsNone(result["overview"]["pdr"]["value"])
        self.assertEqual(result["connectivity"]["occupancy_seconds"], {"0": 675.0})
        self.assertEqual(result["storage"]["queue_dropped_max"], 0)
        self.assertEqual(result["session"]["captured_at"][:10], "2026-11-10")

    def test_same_zip_and_folder_do_not_duplicate_session(self):
        folder = ROOT / "results/raw_data/multi_node_telemetry/20261110_235150_616022"
        sid = self.imports.index_directory(folder)
        archive = self.root / 'same-source.zip'
        with zipfile.ZipFile(archive, 'w') as handle:
            for path in folder.iterdir():
                handle.write(path, 'wrapper/' + path.name)
        expanded = self.root / "expanded"
        self.imports.extract_zip(archive, expanded)
        self.assertEqual(self.imports.index_directory(expanded), sid)

    def test_gaps_duplicates_outside_window_and_boot_isolation(self):
        records = [self.packet(1), self.packet(2), self.packet(2, "DUPLICATE"), self.packet(5),
                   self.packet(3, "OUTSIDE_WINDOW", rx_uptime_ms=6000), self.packet(4, "OUT_OF_ORDER", rx_uptime_ms=7000),
                   self.packet(1, ugv_boot_id="UGV-B"), self.packet(2, ugv_boot_id="UGV-B", boot_id="NODE-B")]
        sid = self.imports.index_directory(self.fixture(records))
        qos = summarize(self.store, sid)["qos"]
        self.assertEqual(len(qos), 3)
        self.assertEqual(qos[0]["unique"], 4)
        self.assertEqual(qos[0]["expected"], 5)
        self.assertEqual(qos[0]["pdr"]["value"], 80)
        self.assertEqual(qos[0]["statuses"]["DUPLICATE"], 1)
        self.assertIsNone(qos[1]["throughput"]["value"])
        self.assertEqual(qos[0]["boot_id"], "1234567890123456")

    def test_real_udp_multiplicity_is_retained(self):
        record = self.packet(1)
        folder = self.fixture([record, record])
        (folder / "system.jsonl").write_text(json.dumps(record) + "\n" + json.dumps(record) + "\n")
        sid = self.imports.index_directory(folder)
        self.assertEqual(self.store.records(sid)["total"], 2)
        self.assertEqual(len(self.store.records(sid)["rows"][0]["_sources"]), 2)

    def test_malformed_json_does_not_discard_valid_records(self):
        folder = self.fixture([self.packet(1)])
        with (folder / "telemetry_0001.jsonl").open("a") as handle:
            handle.write("{broken\n")
        sid = self.imports.index_directory(folder)
        self.assertEqual(self.store.records(sid)["total"], 1)
        self.assertEqual(len(self.store.issues(sid)), 1)

    def test_nonfinite_json_rejected_and_invalid_identifier_preserved(self):
        folder = self.fixture([self.packet(1),self.packet(2,node_id={'invalid':1})])
        with (folder/'telemetry_0001.jsonl').open('a') as handle:
            handle.write('{"record_type":"udp_rx","value":NaN}\n')
        sid=self.imports.index_directory(folder)
        rows=self.store.records(sid)['rows']
        self.assertEqual(len(rows),2)
        self.assertIsNone(rows[1]['node_id'])
        self.assertEqual(rows[1]['_source_invalid_fields']['node_id'],{'invalid':1})
        self.assertEqual(len(self.store.issues(sid)),1)

    def test_path_traversal_windows_names_and_zip_symlink_rejected(self):
        for name in ("../secret.csv", "C:\\secret.csv", "\\\\server\\share\\a.csv", "/abs.csv", "CON.csv", "test/../secret.jsonl"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                safe_relative(name)
        archive = self.root / "bad.zip"
        with zipfile.ZipFile(archive, "w") as handle:
            handle.writestr("../escape.csv", "unsafe")
        with self.assertRaises(ValueError):
            self.imports.extract_zip(archive, self.root / "extract")
        self.assertFalse((self.root / "escape.csv").exists())

    def test_unknown_wifi_and_gaps_do_not_count_as_no_node_duration(self):
        nodes = [{"node_id": 1, "rssi_valid": False, "rssi_dbm": None}]
        records = [{"record_type": "wifi_status", "ugv_boot_id": "A", "rx_uptime_ms": t,
                    "wifi_monitor_ok": ok, "zone_id": zone, "nodes": nodes} for t, ok, zone in [(1000, True, 1), (2000, True, 1), (3000, False, 1), (9000, True, 0)]]
        sid = self.imports.index_directory(self.fixture(records))
        result = summarize(self.store, sid)
        self.assertEqual(result["connectivity"]["occupancy_seconds"], {"1": 1.0})
        self.assertEqual(result["connectivity"]["unknown_seconds"], 7)
        self.assertIsNone(result["rssi"][1]["raw"][0][1])

    def test_headers_only_and_legacy_missing_boot_are_not_fabricated(self):
        folder = self.root / "empty"; folder.mkdir()
        (folder / "telemetry.csv").write_text("record_type,node_id,seq,boot_id\n", encoding="utf-8")
        sid = self.imports.index_directory(folder)
        result = summarize(self.store, sid)
        self.assertEqual(result["overview"]["telemetry"], 0)
        self.assertIsNone(result["overview"]["pdr"]["value"])
        import csv
        legacy_folder = self.root / "legacy"
        legacy_folder.mkdir()
        with (legacy_folder / "telemetry.csv").open('w', newline='', encoding='utf-8') as handle:
            writer = csv.DictWriter(handle, ['record_type','node_id','seq','status','rx_uptime_ms','packet_bytes','payload_json'])
            writer.writeheader()
            for node in (1, 2, 3):
                writer.writerow({'record_type':'udp_rx','node_id':node,'seq':1,'status':'ACCEPTED','rx_uptime_ms':1000,'packet_bytes':100,'payload_json':'{}'})
        legacy = self.imports.index_directory(legacy_folder)
        self.assertEqual(len(summarize(self.store, legacy)["qos"]), 3)
        self.assertTrue(all(q["boot_id"] is None for q in summarize(self.store, legacy)["qos"]))

    def test_restart_retains_last_session_and_marks_unfinished_capture(self):
        sid = self.store.create_session("Capture", self.root, mode="live", status="recording")
        self.store.update_session(sid, captured_at="2026-11-11T10:00:00+07:00")
        restarted = Store(self.settings)
        restarted.recover()
        self.assertEqual(restarted.sessions()[0]["id"], sid)
        self.assertEqual(restarted.sessions()[0]["status"], "interrupted")

    def test_latest_session_uses_acquisition_time_and_timezone_not_import_time(self):
        earlier=self.store.create_session('Earlier',self.root,status='completed')
        later=self.store.create_session('Later',self.root,status='completed')
        unknown=self.store.create_session('No acquisition timestamp',self.root,status='completed')
        self.store.update_session(earlier,captured_at='2026-11-11T10:00:00+07:00')
        self.store.update_session(later,captured_at='2026-11-11T04:00:00+00:00')
        self.assertEqual([s['id'] for s in self.store.sessions()],[later,earlier,unknown])

    def test_minmax_downsampling_retains_gaps_and_spikes(self):
        points = [[i, 10, "A"] for i in range(10000)]
        points[700][1] = 1000; points[701][1] = None
        reduced = thin(points)
        self.assertIn(points[700], reduced); self.assertIn(points[701], reduced)
        self.assertLess(len(reduced), 1000)

    def test_recovery_replays_raw_records_not_yet_in_database(self):
        folder = self.settings.results / "recovered"
        folder.mkdir(parents=True)
        sid = self.store.create_session("Interrupted", folder, mode="live", status="recording")
        packet = self.packet(1)
        (folder / 'serial_raw.jsonl').write_text(json.dumps({'timestamp_local':'2026-11-11T10:00:01+07:00','phase':'LOGGING','line':'TELEMETRY_JSON:'+json.dumps(packet)})+'\n')
        self.store.recover()
        self.imports.recover_captures()
        self.assertEqual(self.store.records(sid)['total'],1)
        self.assertEqual(self.store.session(sid)['status'],'interrupted')
        self.imports.recover_captures()
        self.assertEqual(self.store.records(sid)['total'],1)

    def test_http_api_filters_exports_and_origin_protection(self):
        import urllib.request
        import urllib.error
        from http.server import ThreadingHTTPServer
        from dashboard.backend.app.server import Application, make_handler
        app = Application(self.settings)
        server = ThreadingHTTPServer(('127.0.0.1',0),make_handler(app))
        server.daemon_threads=True
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        base=f'http://127.0.0.1:{server.server_port}'
        try:
            sid=app.imports.index_directory(self.fixture([self.packet(1),self.packet(2)]))
            result=json.load(urllib.request.urlopen(base+f'/api/sessions/{sid}/records?limit=1'))
            self.assertEqual(result['total'],2);self.assertEqual(len(result['rows']),1)
            with urllib.request.urlopen(base+f'/api/sessions/{sid}/export?format=csv') as response:
                self.assertIn('text/csv',response.headers['Content-Type'])
                self.assertIn('record_type',response.read().decode('utf-8-sig'))
            request=urllib.request.Request(base+'/api/live/start',data=b'{}',headers={'Origin':'https://untrusted.example','Content-Type':'application/json'})
            with self.assertRaises(urllib.error.HTTPError) as error:
                urllib.request.urlopen(request)
            self.assertEqual(error.exception.code,403)
            error.exception.close()
            self.assertFalse(app.capture.status()['active'])
        finally:
            app.close();server.shutdown();server.server_close();thread.join()

    def test_secret_redaction_preserves_original_nested_payload(self):
        from dashboard.backend.app.server import redact
        original={'ugv_boot_id':'ABC','payload_json':json.dumps({'wifi_ssid':'private-network','password':'do-not-export','seq':1})}
        redacted=redact(original)
        self.assertEqual(json.loads(redacted['payload_json'])['password'],'[REDACTED]')
        self.assertEqual(json.loads(redacted['payload_json'])['seq'],1)
        self.assertEqual(json.loads(original['payload_json'])['password'],'do-not-export')

    def test_receiver_clock_rewind_is_a_separate_observation_group(self):
        sid=self.imports.index_directory(self.fixture([self.packet(1,rx_uptime_ms=10000),self.packet(2,rx_uptime_ms=11000),self.packet(1,rx_uptime_ms=1000)]))
        groups=summarize(self.store,sid)['qos']
        self.assertEqual(len(groups),2)
        self.assertEqual([q['expected'] for q in groups],[2,1])

    def test_uart_disconnect_reconnect_and_multiple_ugv_boots(self):
        target = self.root / "analysis/python_scripts/multi_node_telemetry_logger.py"
        target.parent.mkdir(parents=True);shutil.copyfile(ROOT / "analysis/python_scripts/multi_node_telemetry_logger.py",target)
        packets=[self.packet(1),self.packet(1,ugv_boot_id='UGV-B')]
        class FakeSerial:
            in_waiting=4096
            def __init__(self,index):self.index=index;self.sent=False
            def read(self,size):
                if not self.sent:
                    self.sent=True;return ('TELEMETRY_JSON:'+json.dumps(packets[self.index])+'\n').encode()
                if self.index==0:raise OSError('USB unplugged')
                time.sleep(.01);return b''
            def close(self):pass
        opened=[]
        def factory(port):
            opened.append(port);return FakeSerial(len(opened)-1)
        port=SimpleNamespace(device='COM_TEST',description='Synthetic UART',serial_number='TEST',vid=0,pid=0)
        capture=CaptureService(self.store,serial_factory=factory,port_provider=lambda:[port])
        capture.start('COM_TEST','Reconnect test',.15)
        capture.thread.join(4)
        self.assertFalse(capture.status()['active'])
        self.assertEqual(capture.status()['status'],'completed')
        self.assertEqual(capture.status()['disconnections'],1)
        self.assertEqual(len(summarize(self.store,capture.status()['session_id'])['qos']),2)

    def test_uart_capture_persists_raw_and_csv_without_editing_original_logger(self):
        logger = ROOT / "analysis/python_scripts/multi_node_telemetry_logger.py"
        target = self.root / "analysis/python_scripts/multi_node_telemetry_logger.py"
        target.parent.mkdir(parents=True); shutil.copyfile(logger, target)
        packet = self.packet(1, payload_json=json.dumps({"data": {"features": {"strain_ue": 123}, "decision": {"class": "WASPADA", "score": .8}}}))
        packet.update(tx_ok=1, tx_attempt=1, tx_fail=0, unique_rx=1, expected_rx_window=1, pdr_est_pct=100, plr_est_pct=0)
        class FakeSerial:
            in_waiting = 4096
            def __init__(self): self.sent = False
            def read(self, size):
                if not self.sent:
                    self.sent = True
                    return ("boot debug\nTELEMETRY_JSON:" + json.dumps(packet) + "\n").encode()
                time.sleep(.01); return b""
            def close(self): pass
        port = SimpleNamespace(device="COM_TEST",description="Test UART",serial_number="TEST",vid=0,pid=0)
        capture = CaptureService(self.store, serial_factory=lambda _: FakeSerial(), port_provider=lambda:[port])
        started = capture.start("COM_TEST", "Synthetic test", .1)
        capture.thread.join(4)
        self.assertFalse(capture.status()["active"])
        self.assertEqual(capture.status()["status"], "completed")
        folder = Path(started["folder"])
        self.assertTrue((folder / "capture_manifest.json").is_file())
        self.assertEqual(len((folder / "serial_raw.jsonl").read_text().splitlines()), 2)
        self.assertEqual(len((folder / "telemetry.csv").read_text().splitlines()), 2)
        self.assertEqual(self.store.records(started["session_id"])["total"], 1)
        self.assertEqual(self.store.records(started["session_id"])["rows"][0]["qos_validation_status"], "MATCH")
        self.assertEqual(logger.read_bytes(), target.read_bytes())

    def test_sik_uav_rx_qos_crc_errors_and_boot_isolation(self):
        parsed = parse_serial('UAV_JSON:{"record_type":"uav_ready","uav_id":"UAV-01","uav_boot_id":"UAV1","rx_uptime_ms":100,"wifi_enabled":false,"mode":"RX_ONLY"}')
        self.assertEqual(parsed["record_type"], "uav_ready")
        self.assertFalse(parsed["wifi_enabled"])

        records = [
            {"record_type": "uav_ready", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "rx_uptime_ms": 400, "wifi_enabled": False, "mode": "RX_ONLY"},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "ugv_id": "UGV-01", "ugv_boot_id": "UGV-A", "frame_type": "sik_node", "status": "ACCEPTED", "sik_seq": 1, "rx_uptime_ms": 1000, "frame_bytes": 200, "node_id": 1, "node_name": "SHM", "boot_id": "N1B1", "node_seq": 10, "state_version": 10, "node_age_ms": 30, "node_link_state": "CONNECTED", "node_data_state": "AVAILABLE", "rssi_dbm": -58, "node_pdr_pct": 100.0, "zone_id": 1, "connected_mask": 1, "usable_mask": 1, "sd_ready": True, "features": {"strain_ue": 145.5}},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "ugv_id": "UGV-01", "ugv_boot_id": "UGV-A", "frame_type": "sik_node", "status": "ACCEPTED", "sik_seq": 3, "rx_uptime_ms": 2000, "frame_bytes": 200, "node_id": 2, "node_name": "STABILITY", "boot_id": "N2B1", "node_seq": 20, "state_version": 20, "node_age_ms": 40, "node_link_state": "CONNECTED", "node_data_state": "AVAILABLE", "rssi_dbm": -64, "node_pdr_pct": 98.0, "zone_id": 3, "connected_mask": 3, "usable_mask": 3, "sd_ready": True, "features": {"slope_deg": 2.1}},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "ugv_id": "UGV-01", "ugv_boot_id": "UGV-A", "frame_type": "sik_node", "status": "DUPLICATE", "sik_seq": 3, "rx_uptime_ms": 2200, "frame_bytes": 200, "node_id": 2, "node_name": "STABILITY"},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "ugv_id": "UGV-01", "ugv_boot_id": "UGV-A", "status": "CRC_ERROR", "sik_seq": 0, "rx_uptime_ms": 2400, "frame_bytes": 200},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "ugv_id": "UGV-01", "ugv_boot_id": "UGV-A", "status": "FRAMING_ERROR", "sik_seq": 0, "rx_uptime_ms": 2500, "frame_bytes": 120},
            {"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "ugv_id": "UGV-01", "ugv_boot_id": "UGV-B", "frame_type": "sik_hb", "status": "ACCEPTED", "sik_seq": 1, "rx_uptime_ms": 3000, "frame_bytes": 100, "zone_id": 3, "connected_mask": 3, "usable_mask": 3, "sd_ready": True},
            {"record_type": "uav_status", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT1", "ugv_boot_id": "UGV-B", "rx_uptime_ms": 3200, "link_state": "CONNECTED", "last_rx_age_ms": 200, "wifi_enabled": False, "mode": "RX_ONLY", "crc_errors": 1, "framing_errors": 1},
        ]
        sid = self.imports.index_directory(self.fixture(records, "sik_uav_session"))
        summary = summarize(self.store, sid)

        self.assertEqual(summary["overview"]["source_role"], "UAV")
        self.assertTrue(summary["capabilities"]["sik"])
        self.assertTrue(summary["capabilities"]["uav"])
        self.assertEqual(summary["sik"]["link"]["state"], "CONNECTED")
        self.assertFalse(summary["sik"]["link"]["wifi_enabled"])
        self.assertEqual(summary["sik"]["overview"]["unique_rx"], 3)
        self.assertEqual(summary["sik"]["overview"]["expected"], 4)
        self.assertEqual(summary["sik"]["overview"]["pdr"]["value"], 75.0)
        self.assertEqual(summary["sik"]["overview"]["plr"]["value"], 25.0)
        self.assertEqual(summary["sik"]["overview"]["crc_errors"], 1)
        self.assertEqual(summary["sik"]["overview"]["framing_errors"], 1)
        self.assertGreater(summary["sik"]["overview"]["throughput"]["value"], 0)
        self.assertEqual(len(summary["sik"]["sessions"]), 2)
        self.assertTrue(summary["nodes"][0]["has_data"])
        self.assertEqual(summary["features"][1]["strain_ue"][0][1], 145.5)

        self.assertNotIn("goodput", json.dumps(summary).lower())
        html_out = report_html(summary)
        self.assertNotIn("goodput", html_out.lower())
        self.assertIn("SiK Radio", html_out)

    def test_single_port_uav_capture_writes_sik_csv_without_touching_logger(self):
        logger = ROOT / "analysis/python_scripts/multi_node_telemetry_logger.py"
        target = self.root / "analysis/python_scripts/multi_node_telemetry_logger.py"
        target.parent.mkdir(parents=True)
        shutil.copyfile(logger, target)

        uav_lines = "\n".join([
            "UAV_JSON:" + json.dumps({"record_type": "uav_ready", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT9", "rx_uptime_ms": 200, "wifi_enabled": False, "mode": "RX_ONLY"}),
            "UAV_JSON:" + json.dumps({"record_type": "sik_rx", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT9", "ugv_id": "UGV-01", "ugv_boot_id": "UGV-Z", "frame_type": "sik_node", "status": "ACCEPTED", "sik_seq": 1, "rx_uptime_ms": 900, "frame_bytes": 180, "node_id": 1, "node_name": "SHM", "boot_id": "N1Z", "node_seq": 5, "state_version": 5, "node_link_state": "CONNECTED", "node_data_state": "AVAILABLE", "pdr_est_pct": 100.0, "plr_est_pct": 0.0, "throughput_bps": 1440.0}),
            "UAV_JSON:" + json.dumps({"record_type": "uav_status", "uav_id": "UAV-01", "uav_boot_id": "UAVBOOT9", "ugv_boot_id": "UGV-Z", "rx_uptime_ms": 1500, "link_state": "CONNECTED", "last_rx_age_ms": 600, "wifi_enabled": False, "mode": "RX_ONLY"}),
        ]) + "\n"

        class FakeUavSerial:
            in_waiting = 4096
            def __init__(self): self.sent = False
            def read(self, size):
                if not self.sent:
                    self.sent = True
                    return uav_lines.encode()
                time.sleep(.01)
                return b""
            def close(self): pass

        port = SimpleNamespace(device="COM_UAV", description="ESP32 DevKit UAV", serial_number="UAV9", vid=0, pid=0)
        capture = CaptureService(self.store, serial_factory=lambda _: FakeUavSerial(), port_provider=lambda: [port])
        started = capture.start("COM_UAV", "UAV single port", .12)
        capture.thread.join(4)
        status = capture.status()
        self.assertFalse(status["active"])
        self.assertEqual(status["device_role"], "UAV")
        folder = Path(started["folder"])
        self.assertTrue((folder / "sik_telemetry.csv").is_file())
        self.assertGreaterEqual(len((folder / "sik_telemetry.csv").read_text(encoding="utf-8").splitlines()), 3)
        self.assertEqual(logger.read_bytes(), target.read_bytes())

    def test_sik_ugv_ati7_rf_state_rssi_and_stream_summary(self):
        records = [
            {
                "record_type": "sik_status",
                "ugv_id": "UGV-01",
                "ugv_boot_id": "UGV_RF_1",
                "rx_uptime_ms": 5000,
                "sik_ready": True,
                "sik_seq": 10,
                "sik_tx_ok": 10,
                "sik_tx_deferred": 0,
                "sik_tx_errors": 0,
                "throughput_bps": 4200.0,
                "sik_rf_state": "CONNECTED",
                "sik_rf_connected": True,
                "sik_rssi_valid": True,
                "sik_rssi_dbm": -11.2,
                "sik_rem_rssi_dbm": -12.8,
                "sik_noise_dbm": -93.8,
                "sik_rem_noise_dbm": -97.5,
                "sik_snr_db": 82.6,
                "sik_rem_snr_db": 84.7,
                "sik_rf_pkts": 2643,
                "sik_rf_temp_c": 38,
            },
            {
                "record_type": "sik_tx",
                "ugv_id": "UGV-01",
                "ugv_boot_id": "UGV_RF_1",
                "rx_uptime_ms": 5500,
                "sik_seq": 11,
                "frame_type": "sik_node",
                "node_id": 1,
                "node_name": "SHM",
                "node_seq": 22,
                "state_version": 22,
                "frame_bytes": 584,
                "payload_bytes": 569,
                "crc32_hex": "ABCD1234",
                "sik_tx_ok": 11,
                "sik_tx_deferred": 0,
                "sik_tx_errors": 0,
                "throughput_bps": 4400.0,
                "sik_rf_state": "CONNECTED",
                "sik_rssi_valid": True,
                "sik_rssi_dbm": -11.2,
                "sik_rem_rssi_dbm": -12.8,
                "sik_noise_dbm": -93.8,
                "sik_snr_db": 82.6,
                "decision_class": "WASPADA",
            },
            {
                "record_type": "sik_tx",
                "ugv_id": "UGV-01",
                "ugv_boot_id": "UGV_RF_1",
                "rx_uptime_ms": 6000,
                "sik_seq": 12,
                "frame_type": "sik_node",
                "node_id": 3,
                "node_name": "VICTIM",
                "node_seq": 19,
                "state_version": 19,
                "frame_bytes": 572,
                "payload_bytes": 557,
                "crc32_hex": "EF567890",
                "sik_tx_ok": 12,
                "sik_tx_deferred": 0,
                "sik_tx_errors": 0,
                "throughput_bps": 4500.0,
                "sik_rf_state": "CONNECTED",
                "sik_rssi_valid": True,
                "sik_rssi_dbm": -11.2,
                "sik_rem_rssi_dbm": -12.8,
                "sik_noise_dbm": -93.8,
                "sik_snr_db": 82.6,
                "decision_class": "SCREAM",
            },
        ]
        sid = self.imports.index_directory(self.fixture(records, "sik_ugv_ati7_session"))
        summary = summarize(self.store, sid)

        self.assertEqual(summary["sik"]["link"]["state"], "CONNECTED")
        self.assertEqual(summary["sik"]["link"]["source"], "UGV_RF_ATI7")
        self.assertTrue(summary["sik"]["rssi"]["latest"]["valid"])
        self.assertAlmostEqual(summary["sik"]["rssi"]["latest"]["ugv_rssi_dbm"], -11.2, places=1)
        self.assertAlmostEqual(summary["sik"]["rssi"]["latest"]["uav_rssi_dbm"], -12.8, places=1)
        self.assertEqual(len(summary["sik"]["rssi"]["series"]["ugv_rssi"]), 1)
        self.assertEqual(len(summary["sik"]["rssi"]["series"]["uav_rssi"]), 1)
        self.assertEqual(len(summary["sik"]["recent_frames"]), 2)
        self.assertEqual(summary["sik"]["recent_frames"][0]["direction"], "TX")
        self.assertEqual(summary["sik"]["sent_nodes"], [1, 3])
        self.assertAlmostEqual(summary["sik"]["overview"]["throughput"]["value"], 4500.0, places=1)
        self.assertEqual(len(summary["sik"]["series"]["throughput"]), 2)
        self.assertEqual(summary["spatial"]["uavs"][0]["link_state"], "CONNECTED")
        self.assertAlmostEqual(summary["spatial"]["uavs"][0]["sik_rssi_dbm"], -12.8, places=1)
        self.assertAlmostEqual(summary["spatial"]["uavs"][0]["throughput_bps"], 4500.0, places=1)


if __name__ == "__main__":
    unittest.main()
