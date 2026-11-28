"""Holybro SiK 433 MHz framing, CRC-32 verification, QoS tracking, and AT diagnostics."""
import json
import math
import os
import secrets
import time
import zlib
from dataclasses import dataclass, field
from enum import Enum

SIK_BAUD = 57600
SIK_NET_ID = 80
SIK_AIR_SPEED_KBPS = 64
SIK_TX_POWER_DBM = 20
SIK_ECC = True
SIK_MAVLINK = 0
SIK_OPPRESEND = True
SIK_MIN_FREQ_KHZ = 433050
SIK_MAX_FREQ_KHZ = 434800
SIK_NUM_CHANNELS = 20
SIK_DUTY_CYCLE_PCT = 100
SIK_RTSCTS = False
SIK_MAX_WINDOW_MS = 131
SIK_MAX_FRAME_LEN = 832
MAX_ACK_FRAME_BYTES = 440

SEQUENCE_WINDOW = 32
LINK_DEGRADED_MS = 4500
LINK_LOST_MS = 9000
NODE_NAMES = {1: "SHM", 2: "STABILITY", 3: "VICTIM"}
AT_STRAY_TOKENS = {"+++", "ATO", "ATI7", "OK"}
MIN_VALID_UTC_MS = 1_577_836_800_000
OWD_MAX_VALID_MS = 10_000.0
OWD_BASIS_GPS_UTC = "GPS_UTC_NMEA_MAVLINK"


class SeqResult(str, Enum):
    FIRST = "FIRST"
    IN_ORDER = "IN_ORDER"
    OUT_OF_ORDER_NEW = "OUT_OF_ORDER_NEW"
    DUPLICATE = "DUPLICATE"
    OUTSIDE_WINDOW = "OUTSIDE_WINDOW"


def compute_crc32(data: bytes) -> int:
    """Compute IEEE 802.3 CRC-32 matching ESP32 computeCrc32()."""
    return zlib.crc32(data) & 0xFFFFFFFF


def encode_sik_frame(payload_dict: dict) -> bytes:
    """Encode payload dictionary as @SIK|<CRC32_8HEX>|<JSON>\\n."""
    body = json.dumps(
        payload_dict,
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
    ).encode("ascii")
    crc = compute_crc32(body)
    return f"@SIK|{crc:08X}|".encode("ascii") + body + b"\n"


def is_valid_hex_boot_id(value) -> bool:
    if not isinstance(value, str) or len(value) != 16:
        return False
    return all(ch in "0123456789ABCDEFabcdef" for ch in value)


def _finite_float(val):
    if val is None or isinstance(val, bool):
        return None
    try:
        out = float(val)
    except (TypeError, ValueError):
        return None
    return out if math.isfinite(out) else None


class SequenceTracker:
    """32-bit sliding-window sequence tracker matching uav-01 C++ firmware."""

    def __init__(self, window_size: int = SEQUENCE_WINDOW):
        self.window_size = window_size
        self.reset()

    def reset(self):
        self.initialized = False
        self.first_seq = 0
        self.highest_seq = 0
        self.bitmap = 0
        self.unique_rx = 0
        self.duplicates = 0
        self.out_of_order = 0
        self.outside_window = 0

    def observe(self, seq: int) -> SeqResult:
        if not self.initialized:
            self.initialized = True
            self.first_seq = seq
            self.highest_seq = seq
            self.bitmap = 1
            self.unique_rx += 1
            return SeqResult.FIRST

        if seq > self.highest_seq:
            delta = seq - self.highest_seq
            if delta >= self.window_size:
                self.bitmap = 1
            else:
                self.bitmap = ((self.bitmap << delta) | 1) & 0xFFFFFFFF
            self.highest_seq = seq
            self.unique_rx += 1
            return SeqResult.IN_ORDER

        age = self.highest_seq - seq
        if age >= self.window_size:
            self.outside_window += 1
            return SeqResult.OUTSIDE_WINDOW

        mask = 1 << age
        if (self.bitmap & mask) != 0:
            self.duplicates += 1
            return SeqResult.DUPLICATE

        self.bitmap |= mask
        if seq < self.first_seq:
            self.first_seq = seq
        self.unique_rx += 1
        self.out_of_order += 1
        return SeqResult.OUT_OF_ORDER_NEW

    def expected_packets(self) -> int:
        if not self.initialized:
            return 0
        return (self.highest_seq - self.first_seq) + 1

    def missing(self) -> int:
        exp = self.expected_packets()
        return (exp - self.unique_rx) if exp >= self.unique_rx else 0


@dataclass
class NodeMirror:
    node_id: int
    node_name: str
    has_data: bool = False
    boot_id: str | None = None
    latest_seq: int = 0
    state_version: int = 0
    last_uav_rx_ms: int = 0
    link_state: str = "UNKNOWN"
    data_state: str = "UNAVAILABLE"
    rssi_dbm: int | None = None
    node_pdr_pct: float = 0.0
    node_thr_bps: float = 0.0
    decision_class: str = ""
    decision_score: float = 0.0


@dataclass
class SiKSession:
    ugv_id: str = "UGV-01"
    ugv_boot_id: str | None = None
    session_index: int = 0
    sequence: SequenceTracker = field(default_factory=SequenceTracker)
    total_valid_frames: int = 0
    unique_frame_bytes: int = 0
    unique_payload_bytes: int = 0
    first_valid_rx_ms: int | None = None
    last_unique_rx_ms: int | None = None
    previous_iat_ms: float | None = None
    owd_count: int = 0
    owd_sum_ms: float = 0.0
    owd_min_ms: float | None = None
    owd_max_ms: float | None = None
    owd_last_ms: float | None = None

    def start_new(self, ugv_boot_id: str, ugv_id: str):
        self.ugv_boot_id = ugv_boot_id
        if ugv_id:
            self.ugv_id = ugv_id
        self.session_index += 1
        self.sequence.reset()
        self.total_valid_frames = 0
        self.unique_frame_bytes = 0
        self.unique_payload_bytes = 0
        self.first_valid_rx_ms = None
        self.last_unique_rx_ms = None
        self.previous_iat_ms = None
        self.owd_count = 0
        self.owd_sum_ms = 0.0
        self.owd_min_ms = None
        self.owd_max_ms = None
        self.owd_last_ms = None


class SiKReceiverState:
    """Streaming decoder and Hop 2 QoS state machine for Raspberry Pi 5."""

    def __init__(self, uav_id: str = "UAV-01", uav_boot_id: str | None = None):
        self.uav_id = uav_id
        self.uav_boot_id = uav_boot_id or secrets.token_hex(8).upper()
        self.session = SiKSession()
        self.nodes = {nid: NodeMirror(nid, name) for nid, name in NODE_NAMES.items()}

        self.has_ever_received_valid = False
        self.last_valid_rx_ms: int | None = None
        self.raw_rx_bytes = 0
        self.total_rx_lines = 0
        self.crc_errors = 0
        self.framing_errors = 0
        self.json_errors = 0
        self.schema_errors = 0

        self.last_zone_id = -1
        self.last_connected_mask = -1
        self.last_usable_mask = -1
        self.last_buf_mask = -1
        self.last_sd_ready: bool | None = None

        self.sik_uav_rssi_dbm: float | None = None
        self.sik_ugv_rssi_dbm: float | None = None
        self.sik_uav_noise_dbm: float | None = None
        self.sik_ugv_noise_dbm: float | None = None
        self.sik_snr_db: float | None = None

        self.ugv_live_gps: dict | None = None
        self._rx_buf = bytearray()
        self._rx_overflow = False
        self._last_byte_ms: int | None = None

    @property
    def rx_buffer_empty(self) -> bool:
        return len(self._rx_buf) == 0

    def is_rx_quiet(self, now_ms: int, quiet_ms: int = 150) -> bool:
        if self._rx_buf:
            return False
        if self._last_byte_ms is None:
            return True
        return (now_ms - self._last_byte_ms) >= quiet_ms

    def get_link_state(self, now_ms: int) -> str:
        if not self.has_ever_received_valid or self.last_valid_rx_ms is None:
            return "WAITING"
        age = now_ms - self.last_valid_rx_ms
        if age < LINK_DEGRADED_MS:
            return "CONNECTED"
        if age < LINK_LOST_MS:
            return "DEGRADED"
        return "DISCONNECTED"

    def received_nodes_mask(self) -> int:
        mask = 0
        for idx, nid in enumerate(sorted(self.nodes)):
            if self.nodes[nid].has_data:
                mask |= 1 << idx
        return mask

    def _calculate_qos(self, now_ms: int, is_unique: bool) -> dict:
        exp = self.session.sequence.expected_packets()
        uniq = self.session.sequence.unique_rx
        pdr = None
        plr = None
        if exp > 0:
            pdr = min(100.0, (uniq / exp) * 100.0)
            plr = 100.0 - pdr

        thr = None
        if self.session.first_valid_rx_ms is not None:
            elapsed_ms = now_ms - self.session.first_valid_rx_ms
            if elapsed_ms > 0 and self.session.unique_frame_bytes > 0:
                thr = (self.session.unique_frame_bytes * 8.0 * 1000.0) / elapsed_ms

        iat_ms = None
        iat_jitter_ms = None
        if is_unique:
            if self.session.last_unique_rx_ms is not None:
                iat_ms = float(now_ms - self.session.last_unique_rx_ms)
                if self.session.previous_iat_ms is not None:
                    iat_jitter_ms = abs(iat_ms - self.session.previous_iat_ms)
                self.session.previous_iat_ms = iat_ms
            self.session.last_unique_rx_ms = now_ms

        return {
            "pdr_est_pct": round(pdr, 4) if pdr is not None else None,
            "plr_est_pct": round(plr, 4) if plr is not None else None,
            "throughput_bps": round(thr, 2) if thr is not None else None,
            "iat_ms": round(iat_ms, 2) if iat_ms is not None else None,
            "iat_jitter_ms": round(iat_jitter_ms, 2) if iat_jitter_ms is not None else None,
        }

    def _rssi_fields(self) -> dict:
        valid = (self.sik_uav_rssi_dbm is not None) or (self.sik_ugv_rssi_dbm is not None)
        return {
            "sik_rssi_valid": valid,
            "sik_rssi_dbm": round(self.sik_uav_rssi_dbm, 1) if self.sik_uav_rssi_dbm is not None else None,
            "sik_ugv_rssi_dbm": round(self.sik_ugv_rssi_dbm, 1) if self.sik_ugv_rssi_dbm is not None else None,
            "sik_noise_dbm": round(self.sik_uav_noise_dbm, 1) if self.sik_uav_noise_dbm is not None else None,
            "sik_ugv_noise_dbm": round(self.sik_ugv_noise_dbm, 1) if self.sik_ugv_noise_dbm is not None else None,
            "sik_snr_db": round(self.sik_snr_db, 1) if self.sik_snr_db is not None else None,
        }

    def build_uav_ready(self, now_ms: int) -> dict:
        return {
            "record_type": "uav_ready",
            "uav_id": self.uav_id,
            "uav_boot_id": self.uav_boot_id,
            "uav_platform": "RASPI5",
            "rx_uptime_ms": now_ms,
            "mode": "BIDIRECTIONAL_ACK",
            "wifi_enabled": False,
            "sik_baud": SIK_BAUD,
            "sik_netid": SIK_NET_ID,
            "sik_air_speed_kbps": SIK_AIR_SPEED_KBPS,
            "sik_tx_power_dbm": SIK_TX_POWER_DBM,
            "sik_ecc": SIK_ECC,
            "sik_mavlink": SIK_MAVLINK,
            "sik_oppresend": SIK_OPPRESEND,
            "sik_rtscts": SIK_RTSCTS,
            "sik_min_freq_khz": SIK_MIN_FREQ_KHZ,
            "sik_max_freq_khz": SIK_MAX_FREQ_KHZ,
            "sik_num_channels": SIK_NUM_CHANNELS,
            "sik_max_window_ms": SIK_MAX_WINDOW_MS,
            "link_state": "WAITING",
        }

    def _build_error_record(
        self,
        status: str,
        crc_hex: str,
        frame_bytes: int,
        payload_bytes: int,
        now_ms: int,
    ) -> dict:
        qos = self._calculate_qos(now_ms, is_unique=False)
        return {
            "record_type": "sik_rx",
            "uav_id": self.uav_id,
            "uav_boot_id": self.uav_boot_id,
            "uav_platform": "RASPI5",
            "rx_uptime_ms": now_ms,
            "ugv_id": self.session.ugv_id if self.session.ugv_boot_id else None,
            "ugv_boot_id": self.session.ugv_boot_id,
            "sik_seq": 0,
            "frame_type": "UNKNOWN",
            "status": status,
            "crc_ok": False,
            "crc32_hex": crc_hex,
            "frame_bytes": frame_bytes,
            "payload_bytes": payload_bytes,
            "link_state": self.get_link_state(now_ms),
            "session_index": self.session.session_index,
            "session_changed": False,
            "first_seq": self.session.sequence.first_seq,
            "highest_seq": self.session.sequence.highest_seq,
            "expected_rx_window": self.session.sequence.expected_packets(),
            "unique_rx": self.session.sequence.unique_rx,
            "duplicate_rx": self.session.sequence.duplicates,
            "out_of_order_rx": self.session.sequence.out_of_order,
            "outside_window_rx": self.session.sequence.outside_window,
            "missing_est": self.session.sequence.missing(),
            "crc_errors": self.crc_errors,
            "framing_errors": self.framing_errors,
            "json_errors": self.json_errors,
            "schema_errors": self.schema_errors,
            "pdr_est_pct": qos["pdr_est_pct"],
            "plr_est_pct": qos["plr_est_pct"],
            "throughput_bps": qos["throughput_bps"],
            "iat_ms": None,
            "iat_jitter_ms": None,
            "owd_ms": None,
        }

    def build_uav_status(self, now_ms: int) -> dict:
        qos = self._calculate_qos(now_ms, is_unique=False)
        nodes_out = []
        for nid in sorted(self.nodes):
            m = self.nodes[nid]
            if m.has_data:
                nodes_out.append({
                    "node_id": m.node_id,
                    "node_name": m.node_name,
                    "has_data": True,
                    "boot_id": m.boot_id,
                    "latest_seq": m.latest_seq,
                    "state_version": m.state_version,
                    "link_state": m.link_state,
                    "data_state": m.data_state,
                    "uav_rx_age_ms": now_ms - m.last_uav_rx_ms,
                    "rssi_dbm": m.rssi_dbm,
                    "node_pdr_pct": m.node_pdr_pct,
                    "node_thr_bps": m.node_thr_bps,
                    "decision_class": m.decision_class,
                    "decision_score": m.decision_score,
                })
            else:
                nodes_out.append({
                    "node_id": m.node_id,
                    "node_name": m.node_name,
                    "has_data": False,
                    "boot_id": None,
                    "latest_seq": 0,
                    "state_version": 0,
                    "link_state": "UNKNOWN",
                    "data_state": "UNAVAILABLE",
                    "uav_rx_age_ms": None,
                    "rssi_dbm": None,
                })

        last_age = (now_ms - self.last_valid_rx_ms) if (self.has_ever_received_valid and self.last_valid_rx_ms is not None) else None
        out = {
            "record_type": "uav_status",
            "uav_id": self.uav_id,
            "uav_boot_id": self.uav_boot_id,
            "uav_platform": "RASPI5",
            "rx_uptime_ms": now_ms,
            "mode": "BIDIRECTIONAL_ACK",
            "wifi_enabled": False,
            "link_state": self.get_link_state(now_ms),
            "last_rx_age_ms": last_age,
            "ugv_id": self.session.ugv_id if self.session.ugv_boot_id else None,
            "ugv_boot_id": self.session.ugv_boot_id,
            "session_index": self.session.session_index,
            "sik_baud": SIK_BAUD,
            "sik_netid": SIK_NET_ID,
            "sik_air_speed_kbps": SIK_AIR_SPEED_KBPS,
            "sik_tx_power_dbm": SIK_TX_POWER_DBM,
            "sik_ecc": SIK_ECC,
            "sik_mavlink": SIK_MAVLINK,
            "sik_oppresend": SIK_OPPRESEND,
            "sik_rtscts": SIK_RTSCTS,
            "first_seq": self.session.sequence.first_seq,
            "highest_seq": self.session.sequence.highest_seq,
            "expected_rx_window": self.session.sequence.expected_packets(),
            "unique_rx": self.session.sequence.unique_rx,
            "duplicate_rx": self.session.sequence.duplicates,
            "out_of_order_rx": self.session.sequence.out_of_order,
            "outside_window_rx": self.session.sequence.outside_window,
            "missing_est": self.session.sequence.missing(),
            "pdr_est_pct": qos["pdr_est_pct"],
            "plr_est_pct": qos["plr_est_pct"],
            "throughput_bps": qos["throughput_bps"],
            "crc_errors": self.crc_errors,
            "framing_errors": self.framing_errors,
            "json_errors": self.json_errors,
            "schema_errors": self.schema_errors,
            "raw_rx_bytes": self.raw_rx_bytes,
            "zone_id": self.last_zone_id,
            "connected_mask": self.last_connected_mask,
            "usable_mask": self.last_usable_mask,
            "buf_mask": self.last_buf_mask,
            "sd_ready": self.last_sd_ready,
            "received_nodes_mask": self.received_nodes_mask(),
            "owd_ms": self.session.owd_last_ms,
            "owd_mean_ms": round(self.session.owd_sum_ms / self.session.owd_count, 2) if self.session.owd_count else None,
            "owd_count": self.session.owd_count,
            "owd_basis": OWD_BASIS_GPS_UTC if self.session.owd_count else None,
            "nodes": nodes_out,
        }
        out.update(self._rssi_fields())
        return out

    def build_uav_ack_payload(self, now_ms: int, gps_snap: dict | None, ack_seq: int) -> dict:
        """Build compact <=440 B uav_ack payload for half-duplex SiK return link."""
        qos = self._calculate_qos(now_ms, is_unique=False)
        last_age = (now_ms - self.last_valid_rx_ms) if (self.has_ever_received_valid and self.last_valid_rx_ms is not None) else None
        payload = {
            "v": 1,
            "type": "uav_ack",
            "uav_id": self.uav_id,
            "uav_boot": self.uav_boot_id,
            "ack_seq": int(ack_seq),
            "uav_ms": int(now_ms),
            "link": self.get_link_state(now_ms),
            "last_seq": self.session.sequence.highest_seq,
            "rx_ok": self.session.sequence.unique_rx,
            "rx_exp": self.session.sequence.expected_packets(),
            "pdr": round(qos["pdr_est_pct"], 2) if qos["pdr_est_pct"] is not None else None,
            "thr": round(qos["throughput_bps"], 1) if qos["throughput_bps"] is not None else None,
            "crc_e": self.crc_errors,
            "frm_e": self.framing_errors,
            "age_ms": last_age,
            "nmask": self.received_nodes_mask(),
        }
        if self.session.owd_last_ms is not None and self.session.owd_count > 0:
            payload["owd"] = round(self.session.owd_last_ms, 1)
            payload["owd_m"] = round(self.session.owd_sum_ms / self.session.owd_count, 1)
        if gps_snap and gps_snap.get("fix_valid"):
            payload["fix"] = 1
            payload["ft"] = str(gps_snap.get("fix_type") or "3D")[:10]
            if gps_snap.get("satellites_used") is not None:
                payload["sat"] = int(gps_snap["satellites_used"])
            payload["lat"] = round(float(gps_snap["latitude_deg"]), 6)
            payload["lon"] = round(float(gps_snap["longitude_deg"]), 6)
            if gps_snap.get("altitude_m") is not None:
                payload["alt"] = round(float(gps_snap["altitude_m"]), 1)
            if gps_snap.get("relative_alt_m") is not None:
                payload["ralt"] = round(float(gps_snap["relative_alt_m"]), 1)
            if gps_snap.get("hdop") is not None:
                payload["hdop"] = round(float(gps_snap["hdop"]), 2)
            if gps_snap.get("speed_m_s") is not None:
                payload["spd"] = round(float(gps_snap["speed_m_s"]), 2)
            if gps_snap.get("course_deg") is not None:
                payload["hdg"] = round(float(gps_snap["course_deg"]), 1)
        else:
            payload["fix"] = 0
            payload["ft"] = str((gps_snap or {}).get("fix_type") or "NO_FIX")[:10]
            if gps_snap and gps_snap.get("satellites_used") is not None:
                payload["sat"] = int(gps_snap["satellites_used"])

        frame = encode_sik_frame(payload)
        if len(frame) > MAX_ACK_FRAME_BYTES:
            for opt_key in ("hdg", "spd", "hdop", "ralt", "owd_m"):
                payload.pop(opt_key, None)
                if len(encode_sik_frame(payload)) <= MAX_ACK_FRAME_BYTES:
                    break
        return payload

    def process_line(self, raw_bytes: bytes, now_ms: int, rx_utc_ms: int | None = None) -> dict | None:
        """Decode and validate one @SIK line; return canonical record or None for stray AT text."""
        clean_bytes = raw_bytes.lstrip(b"\x00 \t")
        if not clean_bytes:
            return None

        text_probe = clean_bytes.decode("utf-8", errors="replace").strip()
        if not text_probe or text_probe in AT_STRAY_TOKENS or text_probe.startswith("L/R RSSI:"):
            return None

        self.total_rx_lines += 1
        idx = clean_bytes.find(b"@SIK|")
        if idx < 0:
            self.framing_errors += 1
            return self._build_error_record("FRAMING_ERROR", "", len(clean_bytes), 0, now_ms)

        frame_bytes = clean_bytes[idx:]
        line_len = len(frame_bytes)
        after_prefix = frame_bytes[5:]
        if len(after_prefix) < 10 or after_prefix[8:9] != b"|":
            self.framing_errors += 1
            return self._build_error_record("FRAMING_ERROR", "", line_len, 0, now_ms)

        crc_raw = after_prefix[:8].decode("ascii", errors="replace")
        try:
            expected_crc = int(crc_raw, 16)
        except ValueError:
            self.framing_errors += 1
            return self._build_error_record("FRAMING_ERROR", crc_raw, line_len, 0, now_ms)

        json_bytes = after_prefix[9:]
        if not json_bytes:
            self.framing_errors += 1
            return self._build_error_record("FRAMING_ERROR", crc_raw, line_len, 0, now_ms)

        actual_crc = compute_crc32(json_bytes)
        if actual_crc != expected_crc:
            self.crc_errors += 1
            return self._build_error_record("CRC_ERROR", crc_raw, line_len, len(json_bytes), now_ms)

        try:
            doc = json.loads(json_bytes.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.json_errors += 1
            return self._build_error_record("INVALID_JSON", crc_raw, line_len, len(json_bytes), now_ms)

        if not isinstance(doc, dict):
            self.json_errors += 1
            return self._build_error_record("INVALID_JSON", crc_raw, line_len, len(json_bytes), now_ms)

        version = doc.get("v")
        frame_type = doc.get("type")
        ugv_id = doc.get("ugv_id") or "UGV-01"
        ugv_boot = doc.get("ugv_boot_id")
        sik_seq = doc.get("sik_seq")

        if (
            version != 1
            or frame_type not in ("sik_node", "sik_hb")
            or not is_valid_hex_boot_id(ugv_boot)
            or not isinstance(sik_seq, int)
            or isinstance(sik_seq, bool)
            or sik_seq <= 0
        ):
            self.schema_errors += 1
            return self._build_error_record("INVALID_SCHEMA", crc_raw, line_len, len(json_bytes), now_ms)

        session_changed = False
        if self.session.ugv_boot_id != ugv_boot:
            self.session.start_new(ugv_boot, str(ugv_id))
            session_changed = True

        self.has_ever_received_valid = True
        self.last_valid_rx_ms = now_ms
        self.session.total_valid_frames += 1

        seq_result = self.session.sequence.observe(sik_seq)
        is_unique = seq_result in (SeqResult.FIRST, SeqResult.IN_ORDER, SeqResult.OUT_OF_ORDER_NEW)
        if is_unique:
            if self.session.first_valid_rx_ms is None:
                self.session.first_valid_rx_ms = now_ms
            self.session.unique_frame_bytes += line_len
            self.session.unique_payload_bytes += len(json_bytes)

        qos = self._calculate_qos(now_ms, is_unique=is_unique)
        seq_status = {
            SeqResult.DUPLICATE: "DUPLICATE",
            SeqResult.OUTSIDE_WINDOW: "OUTSIDE_WINDOW",
            SeqResult.OUT_OF_ORDER_NEW: "OUT_OF_ORDER",
        }.get(seq_result, "ACCEPTED")

        for attr, key in (
            ("last_zone_id", "zone_id"),
            ("last_connected_mask", "connected_mask"),
            ("last_usable_mask", "usable_mask"),
            ("last_buf_mask", "buf_mask"),
        ):
            if isinstance(doc.get(key), int) and not isinstance(doc.get(key), bool):
                setattr(self, attr, doc[key])
        if isinstance(doc.get("sd_ready"), bool):
            self.last_sd_ready = doc["sd_ready"]

        if (val := _finite_float(doc.get("sik_rem_rssi"))) is not None:
            self.sik_uav_rssi_dbm = val
        if (val := _finite_float(doc.get("sik_rssi"))) is not None:
            self.sik_ugv_rssi_dbm = val
        if (val := _finite_float(doc.get("sik_rem_noise"))) is not None:
            self.sik_uav_noise_dbm = val
        if (val := _finite_float(doc.get("sik_noise"))) is not None:
            self.sik_ugv_noise_dbm = val
        if self.sik_uav_rssi_dbm is not None and self.sik_uav_noise_dbm is not None:
            self.sik_snr_db = self.sik_uav_rssi_dbm - self.sik_uav_noise_dbm
        elif self.sik_ugv_rssi_dbm is not None and self.sik_ugv_noise_dbm is not None:
            self.sik_snr_db = self.sik_ugv_rssi_dbm - self.sik_ugv_noise_dbm

        if frame_type == "sik_hb" and "ugv_fix" in doc:
            ugv_fix = bool(doc.get("ugv_fix"))
            ugv_lat = _finite_float(doc.get("ugv_lat"))
            ugv_lon = _finite_float(doc.get("ugv_lon"))
            ugv_alt = _finite_float(doc.get("ugv_alt"))
            ugv_sats = doc.get("ugv_sats") if isinstance(doc.get("ugv_sats"), int) else None
            valid_coords = (
                ugv_fix
                and ugv_lat is not None
                and ugv_lon is not None
                and -90.0 <= ugv_lat <= 90.0
                and -180.0 <= ugv_lon <= 180.0
                and (ugv_lat != 0.0 or ugv_lon != 0.0)
            )
            self.ugv_live_gps = {
                "fix_valid": valid_coords,
                "latitude_deg": ugv_lat if valid_coords else None,
                "longitude_deg": ugv_lon if valid_coords else None,
                "altitude_m": ugv_alt if valid_coords else None,
                "satellites_used": ugv_sats,
                "rx_uptime_ms": now_ms,
            }

        out = {
            "record_type": "sik_rx",
            "uav_id": self.uav_id,
            "uav_boot_id": self.uav_boot_id,
            "uav_platform": "RASPI5",
            "rx_uptime_ms": now_ms,
            "ugv_id": self.session.ugv_id,
            "ugv_boot_id": ugv_boot,
            "sik_seq": sik_seq,
            "frame_type": frame_type,
            "status": seq_status,
            "crc_ok": True,
            "crc32_hex": crc_raw,
            "frame_bytes": line_len,
            "payload_bytes": len(json_bytes),
            "link_state": self.get_link_state(now_ms),
            "session_index": self.session.session_index,
            "session_changed": session_changed,
            "first_seq": self.session.sequence.first_seq,
            "highest_seq": self.session.sequence.highest_seq,
            "expected_rx_window": self.session.sequence.expected_packets(),
            "unique_rx": self.session.sequence.unique_rx,
            "duplicate_rx": self.session.sequence.duplicates,
            "out_of_order_rx": self.session.sequence.out_of_order,
            "outside_window_rx": self.session.sequence.outside_window,
            "missing_est": self.session.sequence.missing(),
            "crc_errors": self.crc_errors,
            "framing_errors": self.framing_errors,
            "json_errors": self.json_errors,
            "schema_errors": self.schema_errors,
            "pdr_est_pct": qos["pdr_est_pct"],
            "plr_est_pct": qos["plr_est_pct"],
            "throughput_bps": qos["throughput_bps"],
            "iat_ms": qos["iat_ms"],
            "iat_jitter_ms": qos["iat_jitter_ms"],
            "owd_ms": None,
            "owd_raw_ms": None,
            "owd_basis": None,
            "ugv_tx_ms": doc.get("ugv_tx_ms") if isinstance(doc.get("ugv_tx_ms"), int) else None,
            "ugv_tx_utc_ms": None,
            "uav_rx_utc_ms": rx_utc_ms if (rx_utc_ms is not None and rx_utc_ms >= MIN_VALID_UTC_MS) else None,
            "zone_id": self.last_zone_id,
            "connected_mask": self.last_connected_mask,
            "usable_mask": self.last_usable_mask,
            "sd_ready": self.last_sd_ready,
        }
        tx_utc = doc.get("tx_utc")
        tx_utc_valid = isinstance(tx_utc, int) and not isinstance(tx_utc, bool) and tx_utc >= MIN_VALID_UTC_MS
        rx_utc_valid = rx_utc_ms is not None and isinstance(rx_utc_ms, int) and rx_utc_ms >= MIN_VALID_UTC_MS
        if tx_utc_valid:
            out["ugv_tx_utc_ms"] = tx_utc
        if tx_utc_valid and rx_utc_valid:
            owd_raw = round(float(rx_utc_ms - tx_utc), 2)
            out["owd_raw_ms"] = owd_raw
            if 0.0 <= owd_raw <= OWD_MAX_VALID_MS:
                out["owd_ms"] = owd_raw
                out["owd_basis"] = OWD_BASIS_GPS_UTC
                if is_unique:
                    self.session.owd_count += 1
                    self.session.owd_sum_ms += owd_raw
                    self.session.owd_last_ms = owd_raw
                    if self.session.owd_min_ms is None or owd_raw < self.session.owd_min_ms:
                        self.session.owd_min_ms = owd_raw
                    if self.session.owd_max_ms is None or owd_raw > self.session.owd_max_ms:
                        self.session.owd_max_ms = owd_raw
            else:
                out["owd_basis"] = "UTC_OUT_OF_RANGE"

        out.update(self._rssi_fields())
        if self.ugv_live_gps is not None:
            out["ugv_fix_valid"] = self.ugv_live_gps["fix_valid"]
            if self.ugv_live_gps["fix_valid"]:
                out["ugv_latitude_deg"] = self.ugv_live_gps["latitude_deg"]
                out["ugv_longitude_deg"] = self.ugv_live_gps["longitude_deg"]
                out["ugv_altitude_m"] = self.ugv_live_gps["altitude_m"]

        if frame_type == "sik_node":
            node_id = doc.get("node_id") if isinstance(doc.get("node_id"), int) else -1
            node_name = doc.get("node_name") or NODE_NAMES.get(node_id, "UNKNOWN")
            node_boot = str(doc.get("boot_id") or "")
            node_seq = int(doc.get("seq") or 0)
            state_version = int(doc.get("state_version") or 0)
            node_age_ms = int(doc.get("age_ms") or 0)
            node_link = str(doc.get("link_state") or "UNKNOWN")
            node_data = str(doc.get("data_state") or "UNKNOWN")
            node_rssi = doc.get("rssi_dbm") if isinstance(doc.get("rssi_dbm"), int) else None
            node_pdr = float(doc.get("node_pdr_pct") or 0.0)
            node_thr = float(doc.get("node_thr_bps") or 0.0)
            dec_class = str(doc.get("decision_class") or "")
            dec_score = float(doc.get("decision_score") or 0.0)
            features = doc.get("features") if isinstance(doc.get("features"), dict) else {}

            out.update({
                "node_id": node_id,
                "node_name": node_name,
                "boot_id": node_boot,
                "node_seq": node_seq,
                "state_version": state_version,
                "node_age_ms": node_age_ms,
                "node_link_state": node_link,
                "node_data_state": node_data,
                "rssi_dbm": node_rssi,
                "node_pdr_pct": node_pdr,
                "node_thr_bps": node_thr,
                "decision_class": dec_class,
                "decision_score": dec_score,
                "features": features,
            })
            if node_id in self.nodes and is_unique:
                m = self.nodes[node_id]
                m.has_data = True
                m.boot_id = node_boot
                m.latest_seq = node_seq
                m.state_version = state_version
                m.last_uav_rx_ms = now_ms
                m.link_state = node_link
                m.data_state = node_data
                m.rssi_dbm = node_rssi
                m.node_pdr_pct = node_pdr
                m.node_thr_bps = node_thr
                m.decision_class = dec_class
                m.decision_score = dec_score

        return out

    def feed_bytes(self, chunk: bytes, now_ms: int, rx_utc_ms: int | None = None) -> list[dict]:
        """Consume raw bytes from SiK UART and return list of decoded records."""
        records = []
        if not chunk:
            return records
        self.raw_rx_bytes += len(chunk)
        self._last_byte_ms = now_ms

        for byte_val in chunk:
            ch = bytes([byte_val])
            if ch == b"\r":
                continue
            if ch == b"\n":
                if self._rx_overflow:
                    self.framing_errors += 1
                    records.append(self._build_error_record("FRAME_OVERFLOW", "", SIK_MAX_FRAME_LEN, 0, now_ms))
                    self._rx_buf.clear()
                    self._rx_overflow = False
                    continue
                if self._rx_buf:
                    rec = self.process_line(bytes(self._rx_buf), now_ms, rx_utc_ms=rx_utc_ms)
                    if rec is not None:
                        records.append(rec)
                    self._rx_buf.clear()
                continue

            if ch == b"@" and len(self._rx_buf) > 0:
                if not self._rx_overflow and len(self._rx_buf) >= 16 and b"@SIK|" in self._rx_buf:
                    rec = self.process_line(bytes(self._rx_buf), now_ms, rx_utc_ms=rx_utc_ms)
                    if rec is not None:
                        records.append(rec)
                self._rx_buf.clear()
                self._rx_buf.extend(ch)
                self._rx_overflow = False
                continue

            if self._rx_overflow:
                continue

            if len(self._rx_buf) < SIK_MAX_FRAME_LEN:
                self._rx_buf.extend(ch)
            else:
                self._rx_overflow = True

        return records


def run_sik_at_diag(port: str, baud: int = SIK_BAUD) -> dict:
    """Read-only AT probe (ATI, ATI2, ATI5, ATI7) without mutating EEPROM."""
    import serial

    def _read_wait(ser, wait_s: float) -> str:
        deadline = time.monotonic() + wait_s
        buf = bytearray()
        while time.monotonic() < deadline:
            waiting = ser.in_waiting
            if waiting:
                buf.extend(ser.read(waiting))
            else:
                time.sleep(0.02)
        return buf.decode("utf-8", errors="replace")

    result = {"port": port, "baud": baud, "at_ok": False, "commands": {}}
    with serial.Serial(port=port, baudrate=baud, timeout=0.05, write_timeout=1.0) as ser:
        ser.reset_input_buffer()
        # SiK AT mode requires >=1 s guard silence before "+++"
        time.sleep(1.25)
        ser.reset_input_buffer()
        ser.write(b"+++")
        ser.flush()
        resp = _read_wait(ser, 1.35)
        if "OK" not in resp:
            ser.write(b"\r\nAT\r\n")
            ser.flush()
            resp += _read_wait(ser, 0.45)
        if "OK" not in resp:
            result["raw_reply"] = resp.strip()
            return result

        result["at_ok"] = True
        for cmd, wait_s in (("ATI", 0.45), ("ATI2", 0.45), ("ATI5", 0.8), ("ATI7", 0.45)):
            ser.reset_input_buffer()
            ser.write(f"{cmd}\r\n".encode("ascii"))
            ser.flush()
            result["commands"][cmd] = _read_wait(ser, wait_s).strip()

        ser.write(b"ATO\r\n")
        ser.flush()
        _read_wait(ser, 0.25)
    return result
