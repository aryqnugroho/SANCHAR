"""Append-only local logging for Raspberry Pi 5 UAV sessions (Dashboard JSONL + CSV)."""
import csv
import json
import os
import time
from datetime import datetime
from pathlib import Path

CSV_FIELDS = [
    "logger_timestamp_local",
    "logger_elapsed_s",
    "gps_utc_timestamp",
    "event_type",
    "rx_uptime_ms",
    "uav_id",
    "uav_boot_id",
    "ugv_id",
    "ugv_boot_id",
    "sik_seq",
    "frame_type",
    "status",
    "link_state",
    "pdr_est_pct",
    "plr_est_pct",
    "throughput_bps",
    "iat_ms",
    "iat_jitter_ms",
    "crc_errors",
    "framing_errors",
    "sik_rssi_uav_dbm",
    "sik_rssi_ugv_dbm",
    "sik_noise_dbm",
    "sik_snr_db",
    "node_id",
    "node_name",
    "node_seq",
    "decision_class",
    "uav_fix_valid",
    "uav_fix_type",
    "uav_sats",
    "uav_lat",
    "uav_lon",
    "uav_alt_m",
    "uav_rel_alt_m",
    "uav_hdop",
    "uav_speed_m_s",
    "uav_course_deg",
    "ugv_pos_source",
    "ugv_lat",
    "ugv_lon",
    "ugv_alt_m",
    "distance_2d_m",
    "distance_3d_m",
    "distance_3d_basis",
    "ugv_tx_utc_ms",
    "uav_rx_utc_ms",
    "owd_ms",
    "owd_raw_ms",
    "owd_basis",
]


def local_timestamp() -> str:
    return datetime.now().astimezone().isoformat(timespec="milliseconds")


class UavSessionLogger:
    """Persist serial_raw.jsonl (Dashboard-importable) and uav_distance_qos.csv."""

    def __init__(self, base_dir: Path, manifest: dict):
        base_dir = Path(base_dir).expanduser()
        base_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().astimezone().strftime("%Y%m%d_%H%M%S")
        folder = base_dir / f"uav_{stamp}"
        suffix = 1
        while folder.exists():
            suffix += 1
            folder = base_dir / f"uav_{stamp}_{suffix}"
        folder.mkdir(parents=True, exist_ok=False)
        self.folder = folder

        (folder / "run_manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        self._raw_handle = (folder / "serial_raw.jsonl").open("w", encoding="utf-8")
        self._csv_handle = (folder / "uav_distance_qos.csv").open("w", newline="", encoding="utf-8")
        self._csv_writer = csv.DictWriter(self._csv_handle, CSV_FIELDS, extrasaction="ignore")
        self._csv_writer.writeheader()
        self._csv_handle.flush()

        self._t0 = time.monotonic()
        self._last_sync = self._t0
        self.raw_count = 0
        self.csv_count = 0

    def write_record(self, record: dict, write_csv: bool = True) -> None:
        now = time.monotonic()
        elapsed = round(now - self._t0, 6)
        ts = local_timestamp()
        line_text = "UAV_JSON:" + json.dumps(record, ensure_ascii=False, separators=(",", ":"))
        envelope = {
            "timestamp_local": ts,
            "phase": "LOGGING",
            "line": line_text,
            "logger_elapsed_s": elapsed,
        }
        self._raw_handle.write(json.dumps(envelope, ensure_ascii=False, separators=(",", ":")) + "\n")
        self._raw_handle.flush()
        self.raw_count += 1

        if write_csv and record.get("record_type") in ("sik_rx", "uav_status"):
            row = {
                "logger_timestamp_local": ts,
                "logger_elapsed_s": round(elapsed, 3),
                "gps_utc_timestamp": record.get("position_timestamp") or "",
                "event_type": record.get("record_type"),
                "rx_uptime_ms": record.get("rx_uptime_ms"),
                "uav_id": record.get("uav_id"),
                "uav_boot_id": record.get("uav_boot_id"),
                "ugv_id": record.get("ugv_id") or "",
                "ugv_boot_id": record.get("ugv_boot_id") or "",
                "sik_seq": record.get("sik_seq") if record.get("sik_seq") is not None else "",
                "frame_type": record.get("frame_type") or "",
                "status": record.get("status") or "",
                "link_state": record.get("link_state") or "",
                "pdr_est_pct": record.get("pdr_est_pct") if record.get("pdr_est_pct") is not None else "",
                "plr_est_pct": record.get("plr_est_pct") if record.get("plr_est_pct") is not None else "",
                "throughput_bps": record.get("throughput_bps") if record.get("throughput_bps") is not None else "",
                "iat_ms": record.get("iat_ms") if record.get("iat_ms") is not None else "",
                "iat_jitter_ms": record.get("iat_jitter_ms") if record.get("iat_jitter_ms") is not None else "",
                "crc_errors": record.get("crc_errors") if record.get("crc_errors") is not None else "",
                "framing_errors": record.get("framing_errors") if record.get("framing_errors") is not None else "",
                "sik_rssi_uav_dbm": record.get("sik_rssi_dbm") if record.get("sik_rssi_dbm") is not None else "",
                "sik_rssi_ugv_dbm": record.get("sik_ugv_rssi_dbm") if record.get("sik_ugv_rssi_dbm") is not None else "",
                "sik_noise_dbm": record.get("sik_noise_dbm") if record.get("sik_noise_dbm") is not None else "",
                "sik_snr_db": record.get("sik_snr_db") if record.get("sik_snr_db") is not None else "",
                "node_id": record.get("node_id") if record.get("node_id") is not None else "",
                "node_name": record.get("node_name") or "",
                "node_seq": record.get("node_seq") if record.get("node_seq") is not None else "",
                "decision_class": record.get("decision_class") or "",
                "uav_fix_valid": record.get("fix_valid"),
                "uav_fix_type": record.get("fix_type") or "",
                "uav_sats": record.get("satellites_used") if record.get("satellites_used") is not None else "",
                "uav_lat": record.get("latitude_deg") if record.get("latitude_deg") is not None else "",
                "uav_lon": record.get("longitude_deg") if record.get("longitude_deg") is not None else "",
                "uav_alt_m": record.get("altitude_m") if record.get("altitude_m") is not None else "",
                "uav_rel_alt_m": record.get("relative_alt_m") if record.get("relative_alt_m") is not None else "",
                "uav_hdop": record.get("hdop") if record.get("hdop") is not None else "",
                "uav_speed_m_s": record.get("speed_m_s") if record.get("speed_m_s") is not None else "",
                "uav_course_deg": record.get("course_deg") if record.get("course_deg") is not None else "",
                "ugv_pos_source": record.get("ugv_pos_source") or "",
                "ugv_lat": record.get("ugv_ref_lat") if record.get("ugv_ref_lat") is not None else "",
                "ugv_lon": record.get("ugv_ref_lon") if record.get("ugv_ref_lon") is not None else "",
                "ugv_alt_m": record.get("ugv_ref_alt_m") if record.get("ugv_ref_alt_m") is not None else "",
                "distance_2d_m": record.get("distance_2d_m") if record.get("distance_2d_m") is not None else "",
                "distance_3d_m": record.get("distance_3d_m") if record.get("distance_3d_m") is not None else "",
                "distance_3d_basis": record.get("distance_3d_basis") or "",
                "ugv_tx_utc_ms": record.get("ugv_tx_utc_ms") if record.get("ugv_tx_utc_ms") is not None else "",
                "uav_rx_utc_ms": record.get("uav_rx_utc_ms") if record.get("uav_rx_utc_ms") is not None else "",
                "owd_ms": record.get("owd_ms") if record.get("owd_ms") is not None else "",
                "owd_raw_ms": record.get("owd_raw_ms") if record.get("owd_raw_ms") is not None else "",
                "owd_basis": record.get("owd_basis") or "",
            }
            self._csv_writer.writerow(row)
            self._csv_handle.flush()
            self.csv_count += 1

        if now - self._last_sync >= 1.0:
            self._sync()
            self._last_sync = now

    def _sync(self):
        for h in (self._raw_handle, self._csv_handle):
            try:
                h.flush()
                os.fsync(h.fileno())
            except OSError:
                pass

    def close(self):
        try:
            self._sync()
        finally:
            for h in (self._raw_handle, self._csv_handle):
                try:
                    h.close()
                except OSError:
                    pass
