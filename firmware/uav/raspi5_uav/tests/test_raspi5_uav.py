"""Unit tests for SANCHAR Raspberry Pi 5 UAV Companion."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

RASPI_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = RASPI_DIR.parents[2]
if str(RASPI_DIR) not in sys.path:
    sys.path.insert(0, str(RASPI_DIR))
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from distance import compute_ugv_uav_distance, haversine_2d_m  # noqa: E402
from logger_io import UavSessionLogger  # noqa: E402
from mavlink_gps import build_gps_snapshot, estimate_utc_ms, initial_gps_state, parse_mavlink_dict  # noqa: E402
from sik_protocol import (  # noqa: E402
    MAX_ACK_FRAME_BYTES,
    SequenceTracker,
    SeqResult,
    SiKReceiverState,
    compute_crc32,
    encode_sik_frame,
)

try:
    from dashboard.backend.app.analysis import summarize
    from dashboard.backend.app.config import Settings
    from dashboard.backend.app.importers import ImportService
    from dashboard.backend.app.store import Store

    HAS_DASHBOARD = True
except ImportError:
    HAS_DASHBOARD = False


class Raspi5UavTest(unittest.TestCase):
    def test_crc32_and_frame_recovery_with_leading_nulls_and_stray_at(self):
        self.assertEqual(compute_crc32(b"123456789"), 0xCBF43926)

        rx = SiKReceiverState()
        hb = {
            "v": 1,
            "type": "sik_hb",
            "ugv_id": "UGV-01",
            "ugv_boot_id": "ED569B5AF468635E",
            "sik_seq": 1,
            "ugv_tx_ms": 1000,
            "zone_id": 1,
            "connected_mask": 1,
            "usable_mask": 1,
            "buf_mask": 1,
            "sd_ready": False,
            "ugv_fix": True,
            "ugv_lat": -7.618200,
            "ugv_lon": 112.846450,
            "ugv_alt": 28.0,
            "ugv_sats": 10,
        }
        node = {
            "v": 1,
            "type": "sik_node",
            "ugv_id": "UGV-01",
            "ugv_boot_id": "ED569B5AF468635E",
            "sik_seq": 3,
            "ugv_tx_ms": 2000,
            "node_id": 1,
            "node_name": "SHM",
            "boot_id": "AABBCCDDEEFF0011",
            "seq": 5,
            "state_version": 5,
            "age_ms": 20,
            "link_state": "CONNECTED",
            "data_state": "AVAILABLE",
            "rssi_dbm": -55,
            "node_pdr_pct": 100.0,
            "node_thr_bps": 1200.0,
            "decision_class": "AMAN",
            "decision_score": 0.1,
            "features": {"strain_ue": 42.5},
        }
        stream = (
            b"+++\nOK\nL/R RSSI: 180/175  L/R noise: 35/36 pkts: 10\n"
            + b"\x00\x00"
            + encode_sik_frame(hb)
            + b"@SIK|DEADBEEF|{\"v\":1}\n"
            + encode_sik_frame(node)
        )
        recs = rx.feed_bytes(stream, now_ms=2000)
        self.assertEqual(len(recs), 3)
        self.assertEqual(recs[0]["status"], "ACCEPTED")
        self.assertEqual(recs[0]["frame_type"], "sik_hb")
        self.assertTrue(recs[0]["ugv_fix_valid"])
        self.assertEqual(recs[1]["status"], "CRC_ERROR")
        self.assertEqual(recs[2]["status"], "ACCEPTED")
        self.assertEqual(recs[2]["node_id"], 1)
        self.assertEqual(rx.crc_errors, 1)
        self.assertEqual(rx.session.sequence.unique_rx, 2)
        self.assertEqual(rx.session.sequence.expected_packets(), 3)
        self.assertAlmostEqual(recs[2]["pdr_est_pct"], 66.6667, places=3)

    def test_sequence_tracker_window_and_ack_size_budget(self):
        trk = SequenceTracker()
        self.assertEqual(trk.observe(10), SeqResult.FIRST)
        self.assertEqual(trk.observe(12), SeqResult.IN_ORDER)
        self.assertEqual(trk.observe(11), SeqResult.OUT_OF_ORDER_NEW)
        self.assertEqual(trk.observe(11), SeqResult.DUPLICATE)
        self.assertEqual(trk.observe(60), SeqResult.IN_ORDER)
        self.assertEqual(trk.observe(10), SeqResult.OUTSIDE_WINDOW)
        self.assertEqual(trk.unique_rx, 4)

        rx = SiKReceiverState()
        rx.feed_bytes(
            encode_sik_frame({
                "v": 1, "type": "sik_hb", "ugv_id": "UGV-01",
                "ugv_boot_id": "0123456789ABCDEF", "sik_seq": 100, "ugv_tx_ms": 5000,
            }),
            now_ms=5000,
        )
        gps = {
            "fix_valid": True, "fix_type": "DGPS", "satellites_used": 25,
            "latitude_deg": -7.618171, "longitude_deg": 112.846499,
            "altitude_m": 28.5, "relative_alt_m": 12.3, "hdop": 0.6,
            "speed_m_s": 4.2, "course_deg": 101.2,
        }
        ack_frame = encode_sik_frame(rx.build_uav_ack_payload(5500, gps, ack_seq=999))
        self.assertLessEqual(len(ack_frame), MAX_ACK_FRAME_BYTES)

    def test_mavlink_gps_parser_and_no_fix_guard(self):
        st = initial_gps_state()
        parse_mavlink_dict("GPS_RAW_INT", {"fix_type": 1, "lat": 0, "lon": 0, "satellites_visible": 4}, st, now_mono=10.0)
        snap_nofix = build_gps_snapshot(st, now_mono=10.5)
        self.assertFalse(snap_nofix["fix_valid"])
        self.assertIsNone(snap_nofix["latitude_deg"])
        self.assertIsNone(snap_nofix["longitude_deg"])

        parse_mavlink_dict(
            "GPS_RAW_INT",
            {"fix_type": 4, "lat": -76181720, "lon": 1128464995, "alt": 29120, "eph": 60, "vel": 150, "cog": 9000, "satellites_visible": 25},
            st,
            now_mono=11.0,
        )
        parse_mavlink_dict(
            "GLOBAL_POSITION_INT",
            {"lat": -76181711, "lon": 1128464993, "alt": 28450, "relative_alt": 10000, "hdg": 10123},
            st,
            now_mono=11.1,
        )
        parse_mavlink_dict("SYSTEM_TIME", {"time_unix_usec": 1795823172261204}, st, now_mono=11.2)
        snap = build_gps_snapshot(st, now_mono=11.5)
        self.assertTrue(snap["fix_valid"])
        self.assertEqual(snap["fix_type"], "DGPS")
        self.assertAlmostEqual(snap["latitude_deg"], -7.618171, places=6)
        self.assertAlmostEqual(snap["relative_alt_m"], 10.0, places=2)
        self.assertTrue(snap["position_timestamp"].endswith("Z"))

        stale = build_gps_snapshot(st, now_mono=20.0)
        self.assertFalse(stale["fix_valid"])
        self.assertIsNone(stale["latitude_deg"])

    def test_distance_2d_3d_and_manual_fallback(self):
        uav = {"fix_valid": True, "latitude_deg": -7.618171, "longitude_deg": 112.846499, "altitude_m": 40.0, "relative_alt_m": 12.0}
        ugv_live = {"fix_valid": True, "latitude_deg": -7.618171, "longitude_deg": 112.846499, "altitude_m": 28.0}
        d_live = compute_ugv_uav_distance(uav, ugv_live, {"lat": -7.0, "lon": 112.0, "alt_m": 0.0})
        self.assertEqual(d_live["ugv_pos_source"], "MEASURED_UGV_GPS")
        self.assertEqual(d_live["distance_2d_m"], 0.0)
        self.assertEqual(d_live["distance_3d_m"], 12.0)
        self.assertEqual(d_live["distance_3d_basis"], "MSL_DIFF")

        ugv_nofix = {"fix_valid": False}
        manual = {"lat": -7.619071, "lon": 112.846499, "alt_m": None}
        d_man = compute_ugv_uav_distance(uav, ugv_nofix, manual)
        self.assertEqual(d_man["ugv_pos_source"], "USER_PROVIDED_UGV_MANUAL")
        expected_2d = haversine_2d_m(uav["latitude_deg"], uav["longitude_deg"], manual["lat"], manual["lon"])
        self.assertAlmostEqual(d_man["distance_2d_m"], round(expected_2d, 2))
        self.assertEqual(d_man["distance_3d_basis"], "AGL_REL")
        self.assertGreater(d_man["distance_3d_m"], d_man["distance_2d_m"])

    @unittest.skipUnless(HAS_DASHBOARD, "Dashboard backend not on sys.path")
    def test_raspi_serial_raw_imports_cleanly_into_dashboard(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rx = SiKReceiverState()
            logger = UavSessionLogger(root / "logs", {"uav_id": "UAV-01"})
            logger.write_record(rx.build_uav_ready(100), write_csv=False)
            rec = rx.feed_bytes(
                encode_sik_frame({
                    "v": 1, "type": "sik_node", "ugv_id": "UGV-01", "ugv_boot_id": "ED569B5AF468635E",
                    "sik_seq": 1, "ugv_tx_ms": 1000, "node_id": 1, "node_name": "SHM",
                    "boot_id": "AABBCCDDEEFF0011", "seq": 1, "state_version": 1, "age_ms": 15,
                    "link_state": "CONNECTED", "data_state": "AVAILABLE", "features": {"strain_ue": 99.1},
                }),
                now_ms=1000,
            )[0]
            rec.update({
                "fix_valid": True, "fix_type": "DGPS", "latitude_deg": -7.618171, "longitude_deg": 112.846499,
                "altitude_m": 28.5, "relative_alt_m": 10.0, "satellites_used": 25,
            })
            logger.write_record(rec, write_csv=True)
            st = rx.build_uav_status(2000)
            st.update({"fix_valid": True, "fix_type": "DGPS", "latitude_deg": -7.618171, "longitude_deg": 112.846499})
            logger.write_record(st, write_csv=True)
            logger.close()

            store = Store(Settings(root, root / "data"))
            imports = ImportService(store)
            try:
                sid = imports.index_directory(logger.folder)
                summary = summarize(store, sid)
                self.assertEqual(summary["overview"]["source_role"], "UAV")
                self.assertEqual(summary["sik"]["link"]["uav_platform"], "RASPI5")
                self.assertTrue(summary["spatial"]["uavs"][0]["has_gnss"])
                self.assertNotIn("goodput", json.dumps(summary).lower())
            finally:
                imports.close()

    def test_gps_utc_owd_computation_and_guards(self):
        st = initial_gps_state()
        parse_mavlink_dict("SYSTEM_TIME", {"time_unix_usec": 1795823172000000}, st, now_mono=10.0)
        self.assertEqual(estimate_utc_ms(st, now_mono=10.5), 1795823172500)
        self.assertIsNone(estimate_utc_ms(st, now_mono=25.0))

        rx = SiKReceiverState()
        # Valid OWD = 120 ms
        recs_ok = rx.feed_bytes(
            encode_sik_frame({
                "v": 1, "type": "sik_hb", "ugv_id": "UGV-01",
                "ugv_boot_id": "ED569B5AF468635E", "sik_seq": 1,
                "ugv_tx_ms": 1000, "tx_utc": 1795823172380,
            }),
            now_ms=1000,
            rx_utc_ms=1795823172500,
        )
        self.assertEqual(recs_ok[0]["owd_ms"], 120.0)
        self.assertEqual(recs_ok[0]["owd_basis"], "GPS_UTC_NMEA_MAVLINK")

        # Negative OWD (-50 ms) must be rejected cleanly
        recs_neg = rx.feed_bytes(
            encode_sik_frame({
                "v": 1, "type": "sik_hb", "ugv_id": "UGV-01",
                "ugv_boot_id": "ED569B5AF468635E", "sik_seq": 2,
                "ugv_tx_ms": 2000, "tx_utc": 1795823173050,
            }),
            now_ms=2000,
            rx_utc_ms=1795823173000,
        )
        self.assertIsNone(recs_neg[0]["owd_ms"])
        self.assertEqual(recs_neg[0]["owd_raw_ms"], -50.0)
        self.assertEqual(recs_neg[0]["owd_basis"], "UTC_OUT_OF_RANGE")

        # Huge OWD (> 10000 ms) must be rejected cleanly
        recs_big = rx.feed_bytes(
            encode_sik_frame({
                "v": 1, "type": "sik_hb", "ugv_id": "UGV-01",
                "ugv_boot_id": "ED569B5AF468635E", "sik_seq": 3,
                "ugv_tx_ms": 3000, "tx_utc": 1795823160000,
            }),
            now_ms=3000,
            rx_utc_ms=1795823175000,
        )
        self.assertIsNone(recs_big[0]["owd_ms"])
        self.assertEqual(recs_big[0]["owd_basis"], "UTC_OUT_OF_RANGE")

        gps = {
            "fix_valid": True, "fix_type": "DGPS", "satellites_used": 25,
            "latitude_deg": -7.618171, "longitude_deg": 112.846499,
            "altitude_m": 28.5, "relative_alt_m": 12.3, "hdop": 0.6,
            "speed_m_s": 4.2, "course_deg": 101.2,
        }
        ack_payload = rx.build_uav_ack_payload(3500, gps, ack_seq=1)
        self.assertEqual(ack_payload["owd"], 120.0)
        self.assertEqual(ack_payload["owd_m"], 120.0)
        self.assertLessEqual(len(encode_sik_frame(ack_payload)), MAX_ACK_FRAME_BYTES)


if __name__ == "__main__":
    unittest.main()
