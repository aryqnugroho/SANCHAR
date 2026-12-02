"""Canonical CSV archive schemas, flattener helpers, and logger-side QoS tracker."""
import json

from .config import local_timestamp

FEATURE_FIELDS = [
    "strain_ue",
    "pressure_kpa",
    "accel_rms_x_m_s2",
    "accel_rms_y_m_s2",
    "accel_rms_z_m_s2",
    "rainfall_mm_h",
    "slope_deg",
    "soil_moisture_pct",
    "acoustic_rms",
    "acoustic_centroid_hz",
    "vibration_rms",
    "vibration_dominant_hz",
]

TELEMETRY_FIELDS = [
    "logger_timestamp_local",
    "logger_elapsed_s",
    "logger_record_index",
    "record_type",
    "rx_uptime_ms",
    "src_ip",
    "src_port",
    "packet_bytes",
    "status",
    "node_id",
    "node_name",
    "expected_src_port",
    "payload_node_id",
    "boot_id",
    "ugv_boot_id",
    "run_id",
    "session_index",
    "session_changed",
    "seq",
    "first_seq",
    "highest_seq",
    "expected_rx_window",
    "qos_basis",
    "qos_window_first_tx_ok",
    "qos_window_last_tx_ok",
    "qos_expected_tx_ok",
    "qos_unique_rx",
    "tx_attempt",
    "tx_ok",
    "tx_fail",
    "tx_ts_utc_ms",
    "rssi_dbm",
    "rssi_valid",
    "station_count",
    "rx_datagrams",
    "invalid_rx",
    "rx_datagrams_total",
    "invalid_rx_total",
    "unique_rx",
    "duplicate_rx",
    "out_of_order_rx",
    "outside_window_rx",
    "missing_est",
    "pdr_est_pct",
    "plr_est_pct",
    "goodput_bps",
    "throughput_bps",
    "iat_ms",
    "iat_jitter_ms",
    "owd_ms",
    "logger_qos_unique_rx",
    "logger_qos_expected_tx_ok",
    "logger_pdr_pct",
    "logger_plr_pct",
    "logger_goodput_bps",
    "logger_iat_ms",
    "logger_iat_jitter_ms",
    "tx_counter_consistent",
    "qos_firmware_delta_pct",
    "qos_plr_delta_pct",
    "qos_unique_rx_delta",
    "qos_expected_window_delta",
    "qos_validation_status",
    *FEATURE_FIELDS,
    "decision_class",
    "decision_score",
    "features_json",
    "decision_json",
    "payload_json",
]

SYSTEM_FIELDS = [
    "logger_timestamp_local",
    "logger_elapsed_s",
    "logger_record_index",
    "record_type",
    "rx_uptime_ms",
    "ugv_boot_id",
    "status",
    "sd_ready",
    "storage_mode",
    "sd_queue_dropped",
    "sd_write_errors",
    "sd_writer_task_started",
    "queue_free_slots",
    "event_id",
    "event_type",
    "priority",
    "node_id",
    "node_name",
    "reason",
    "old_value",
    "new_value",
    "link_state",
    "data_state",
    "has_data",
    "latest_seq",
    "state_version",
    "zone_id",
    "zone_label",
    "raw_zone_id",
    "connected_mask",
    "usable_mask",
    "wifi_monitor_ok",
    "station_count",
    "old_zone_id",
    "new_zone_id",
    "old_data_state",
    "new_data_state",
    "age_ms",
    "ack_status",
    "payload_crc32",
    "ack_valid",
    "raw_json",
]

ZONE_FIELDS = [
    "logger_timestamp_local",
    "logger_elapsed_s",
    "logger_record_index",
    "rx_uptime_ms",
    "wifi_monitor_ok",
    "station_count",
    "connected_mask",
    "usable_mask",
    "raw_zone_id",
    "zone_id",
    "zone_label",
    "node1_link_state",
    "node1_data_state",
    "node1_has_data",
    "node1_latest_seq",
    "node1_state_version",
    "node1_age_ms",
    "node1_rssi_valid",
    "node1_rssi_dbm",
    "node1_rssi_ema_valid",
    "node1_rssi_ema_dbm",
    "node2_link_state",
    "node2_data_state",
    "node2_has_data",
    "node2_latest_seq",
    "node2_state_version",
    "node2_age_ms",
    "node2_rssi_valid",
    "node2_rssi_dbm",
    "node2_rssi_ema_valid",
    "node2_rssi_ema_dbm",
    "node3_link_state",
    "node3_data_state",
    "node3_has_data",
    "node3_latest_seq",
    "node3_state_version",
    "node3_age_ms",
    "node3_rssi_valid",
    "node3_rssi_dbm",
    "node3_rssi_ema_valid",
    "node3_rssi_ema_dbm",
    "raw_json",
]

DELIVERY_FIELDS = [
    "logger_timestamp_local",
    "logger_elapsed_s",
    "logger_record_index",
    "record_type",
    "rx_uptime_ms",
    "event_id",
    "ack_status",
    "payload_crc32",
    "ack_valid",
    "raw_json",
]

QOS_SUMMARY_FIELDS = [
    "node_id",
    "node_name",
    "boot_id",
    "first_seq",
    "highest_seq",
    "unique_rx",
    "expected_tx_ok",
    "pdr_pct",
    "plr_pct",
    "payload_bytes",
    "goodput_bps",
    "duplicate_records",
    "out_of_order_records",
    "outside_window_records",
    "last_firmware_pdr_pct",
    "last_firmware_plr_pct",
]


def parse_payload(record):
    payload_text = record.get("payload_json") or ""
    if not payload_text:
        return {}
    try:
        payload = json.loads(payload_text)
    except (json.JSONDecodeError, TypeError):
        return {}
    return payload if isinstance(payload, dict) else {}


class QosSessionTracker:
    """Independent logger-side QoS calculation from received sequence numbers.

    The measurement window starts at the first valid sequence observed for a
    node/boot_id pair. This avoids counting transmissions that occurred before
    the UGV first observed that node. Sequence numbers are expected to equal
    the node's cumulative tx_ok counter, as enforced by the current firmware.
    """

    VALID_STATUSES = {
        "ACCEPTED",
        "OUT_OF_ORDER",
        "DUPLICATE",
        "OUTSIDE_WINDOW",
    }

    def __init__(self):
        self.sessions = {}

    @staticmethod
    def _to_int(value):
        try:
            if value in ("", None):
                return None
            return int(value)
        except (TypeError, ValueError):
            return None

    @staticmethod
    def _to_float(value):
        try:
            if value in ("", None):
                return None
            return float(value)
        except (TypeError, ValueError):
            return None

    def process(self, record, elapsed_s):
        result = {
            "logger_qos_unique_rx": "",
            "logger_qos_expected_tx_ok": "",
            "logger_pdr_pct": "",
            "logger_plr_pct": "",
            "logger_goodput_bps": "",
            "logger_iat_ms": "",
            "logger_iat_jitter_ms": "",
            "tx_counter_consistent": "",
            "qos_firmware_delta_pct": "",
            "qos_plr_delta_pct": "",
            "qos_unique_rx_delta": "",
            "qos_expected_window_delta": "",
            "qos_validation_status": "NOT_EVALUATED",
        }

        node_id = self._to_int(record.get("node_id"))
        seq = self._to_int(record.get("seq"))
        tx_attempt = self._to_int(record.get("tx_attempt"))
        tx_ok = self._to_int(record.get("tx_ok"))
        tx_fail = self._to_int(record.get("tx_fail"))
        boot_id = str(record.get("boot_id") or "")
        status = str(record.get("status") or "")
        packet_bytes = self._to_int(record.get("packet_bytes")) or 0

        if node_id not in (1, 2, 3) or not boot_id or seq is None or seq <= 0:
            return result

        if status not in self.VALID_STATUSES:
            result["qos_validation_status"] = "INVALID_OR_UNSUPPORTED_PACKET"
            return result

        tx_consistent = (
            tx_attempt is not None
            and tx_ok is not None
            and tx_fail is not None
            and tx_ok == seq
            and tx_attempt >= tx_ok
            and (tx_attempt - tx_ok) == tx_fail
        )
        result["tx_counter_consistent"] = tx_consistent

        key = (node_id, boot_id)
        if key not in self.sessions:
            self.sessions[key] = {
                "node_id": node_id,
                "node_name": record.get("node_name", ""),
                "boot_id": boot_id,
                "seen_sequences": set(),
                "first_seq": None,
                "highest_seq": None,
                "payload_bytes": 0,
                "first_elapsed_s": None,
                "last_unique_elapsed_s": None,
                "last_record_elapsed_s": None,
                "previous_iat_ms": None,
                "last_iat_ms": None,
                "last_iat_jitter_ms": None,
                "duplicate_records": 0,
                "out_of_order_records": 0,
                "outside_window_records": 0,
                "last_firmware_pdr_pct": None,
                "last_firmware_plr_pct": None,
            }

        session = self.sessions[key]
        elapsed = float(elapsed_s)
        session["last_record_elapsed_s"] = elapsed
        is_new_sequence = (
            status != "OUTSIDE_WINDOW"
            and seq not in session["seen_sequences"]
        )

        if is_new_sequence:
            session["seen_sequences"].add(seq)
            session["payload_bytes"] += max(0, packet_bytes)

            if session["first_elapsed_s"] is None:
                session["first_elapsed_s"] = elapsed

            previous_unique_elapsed = session["last_unique_elapsed_s"]
            if previous_unique_elapsed is not None:
                iat_ms = max(0.0, (elapsed - previous_unique_elapsed) * 1000.0)
                result["logger_iat_ms"] = round(iat_ms, 3)

                previous_iat = session["previous_iat_ms"]
                if previous_iat is not None:
                    jitter_ms = abs(iat_ms - previous_iat)
                    result["logger_iat_jitter_ms"] = round(jitter_ms, 3)
                    session["last_iat_jitter_ms"] = jitter_ms

                session["previous_iat_ms"] = iat_ms
                session["last_iat_ms"] = iat_ms

            session["last_unique_elapsed_s"] = elapsed

        if status == "DUPLICATE":
            session["duplicate_records"] += 1
        elif status == "OUT_OF_ORDER":
            session["out_of_order_records"] += 1
        elif status == "OUTSIDE_WINDOW":
            session["outside_window_records"] += 1

        # Match the firmware tracker: OUTSIDE_WINDOW does not alter its
        # first/highest sequence bounds because uniqueness cannot be proven.
        if status != "OUTSIDE_WINDOW":
            if session["first_seq"] is None or seq < session["first_seq"]:
                session["first_seq"] = seq
            if session["highest_seq"] is None or seq > session["highest_seq"]:
                session["highest_seq"] = seq

        unique_count = len(session["seen_sequences"])
        expected_count = (
            session["highest_seq"] - session["first_seq"] + 1
            if session["first_seq"] is not None
            else 0
        )
        pdr_pct = (
            (unique_count / expected_count) * 100.0
            if expected_count > 0
            else 0.0
        )
        plr_pct = max(0.0, 100.0 - pdr_pct)

        first_elapsed = session["first_elapsed_s"]
        elapsed_window = elapsed - first_elapsed if first_elapsed is not None else 0.0
        goodput_bps = (
            (session["payload_bytes"] * 8.0) / elapsed_window
            if elapsed_window > 0
            else 0.0
        )

        result["logger_qos_unique_rx"] = unique_count
        result["logger_qos_expected_tx_ok"] = expected_count
        result["logger_pdr_pct"] = round(pdr_pct, 4)
        result["logger_plr_pct"] = round(plr_pct, 4)
        result["logger_goodput_bps"] = round(goodput_bps, 3)

        firmware_pdr = self._to_float(record.get("pdr_est_pct"))
        firmware_plr = self._to_float(record.get("plr_est_pct"))
        firmware_unique = self._to_int(record.get("unique_rx"))
        firmware_expected = self._to_int(record.get("expected_rx_window"))
        pdr_delta = None
        plr_delta = None
        unique_delta = None
        expected_delta = None

        if firmware_pdr is not None:
            session["last_firmware_pdr_pct"] = firmware_pdr
            pdr_delta = abs(pdr_pct - firmware_pdr)
            result["qos_firmware_delta_pct"] = round(pdr_delta, 4)

        if firmware_plr is not None:
            session["last_firmware_plr_pct"] = firmware_plr
            plr_delta = abs(plr_pct - firmware_plr)
            result["qos_plr_delta_pct"] = round(plr_delta, 4)

        if firmware_unique is not None:
            unique_delta = abs(unique_count - firmware_unique)
            result["qos_unique_rx_delta"] = unique_delta

        if firmware_expected is not None:
            expected_delta = abs(expected_count - firmware_expected)
            result["qos_expected_window_delta"] = expected_delta

        if not tx_consistent:
            result["qos_validation_status"] = "TX_COUNTER_INCONSISTENT"
        elif (
            firmware_pdr is None
            or firmware_plr is None
            or firmware_unique is None
            or firmware_expected is None
        ):
            result["qos_validation_status"] = "FIRMWARE_QOS_MISSING"
        elif (
            pdr_delta <= 0.5
            and plr_delta <= 0.5
            and unique_delta == 0
            and expected_delta == 0
        ):
            result["qos_validation_status"] = "MATCH"
        else:
            result["qos_validation_status"] = "REVIEW_DIFFERENCE"

        return result

    def summary_rows(self):
        rows = []
        for session in self.sessions.values():
            first_seq = session["first_seq"]
            highest_seq = session["highest_seq"]
            unique_count = len(session["seen_sequences"])
            expected_count = (
                highest_seq - first_seq + 1
                if first_seq is not None and highest_seq is not None
                else 0
            )
            pdr_pct = (
                (unique_count / expected_count) * 100.0
                if expected_count > 0
                else 0.0
            )
            plr_pct = max(0.0, 100.0 - pdr_pct)
            first_elapsed = session["first_elapsed_s"]
            last_elapsed = session["last_record_elapsed_s"]
            duration = (
                last_elapsed - first_elapsed
                if first_elapsed is not None and last_elapsed is not None
                else 0.0
            )
            goodput_bps = (
                (session["payload_bytes"] * 8.0) / duration
                if duration > 0
                else 0.0
            )
            rows.append({
                "node_id": session["node_id"],
                "node_name": session["node_name"],
                "boot_id": session["boot_id"],
                "first_seq": first_seq,
                "highest_seq": highest_seq,
                "unique_rx": unique_count,
                "expected_tx_ok": expected_count,
                "pdr_pct": round(pdr_pct, 4),
                "plr_pct": round(plr_pct, 4),
                "payload_bytes": session["payload_bytes"],
                "goodput_bps": round(goodput_bps, 3),
                "duplicate_records": session["duplicate_records"],
                "out_of_order_records": session["out_of_order_records"],
                "outside_window_records": session["outside_window_records"],
                "last_firmware_pdr_pct": session["last_firmware_pdr_pct"],
                "last_firmware_plr_pct": session["last_firmware_plr_pct"],
            })
        return rows


def flatten_telemetry(record, index, elapsed_s, qos_tracker):
    payload = parse_payload(record)
    data = payload.get("data", {})
    if not isinstance(data, dict):
        data = {}
    features = data.get("features", {})
    if not isinstance(features, dict):
        features = {}
    decision = data.get("decision", {})
    if not isinstance(decision, dict):
        decision = {}

    row = {field: record.get(field, "") for field in TELEMETRY_FIELDS}
    row["logger_timestamp_local"] = local_timestamp()
    row["logger_elapsed_s"] = round(elapsed_s, 3)
    row["logger_record_index"] = index

    for field in FEATURE_FIELDS:
        row[field] = features.get(field, "")

    row["decision_class"] = (
        decision.get("class")
        or decision.get("event_class")
        or record.get("decision_class", "")
    )
    row["decision_score"] = decision.get(
        "score", record.get("decision_score", "")
    )
    row["features_json"] = json.dumps(
        features, ensure_ascii=False, separators=(",", ":")
    )
    row["decision_json"] = json.dumps(
        decision, ensure_ascii=False, separators=(",", ":")
    )
    row["payload_json"] = record.get("payload_json", "")
    row.update(qos_tracker.process(record, elapsed_s))

    return {key: ("" if value is None else value) for key, value in row.items()}


def flatten_system(record, index, elapsed_s):
    row = {field: record.get(field, "") for field in SYSTEM_FIELDS}
    row["logger_timestamp_local"] = local_timestamp()
    row["logger_elapsed_s"] = round(elapsed_s, 3)
    row["logger_record_index"] = index
    row["raw_json"] = json.dumps(
        record, ensure_ascii=False, separators=(",", ":")
    )
    return {key: ("" if value is None else value) for key, value in row.items()}


def flatten_zone(record, index, elapsed_s):
    row = {field: "" for field in ZONE_FIELDS}
    row["logger_timestamp_local"] = local_timestamp()
    row["logger_elapsed_s"] = round(elapsed_s, 3)
    row["logger_record_index"] = index

    for field in (
        "rx_uptime_ms",
        "wifi_monitor_ok",
        "station_count",
        "connected_mask",
        "usable_mask",
        "raw_zone_id",
        "zone_id",
        "zone_label",
    ):
        row[field] = record.get(field, "")

    nodes = record.get("nodes", [])
    if isinstance(nodes, list):
        for node in nodes:
            if not isinstance(node, dict):
                continue
            node_id = node.get("node_id")
            if node_id not in (1, 2, 3):
                continue
            prefix = f"node{node_id}_"
            for suffix in (
                "link_state",
                "data_state",
                "has_data",
                "latest_seq",
                "state_version",
                "age_ms",
                "rssi_valid",
                "rssi_dbm",
                "rssi_ema_valid",
                "rssi_ema_dbm",
            ):
                row[prefix + suffix] = node.get(suffix, "")

    row["raw_json"] = json.dumps(
        record, ensure_ascii=False, separators=(",", ":")
    )
    return row


def flatten_delivery(record, index, elapsed_s):
    row = {field: record.get(field, "") for field in DELIVERY_FIELDS}
    row["logger_timestamp_local"] = local_timestamp()
    row["logger_elapsed_s"] = round(elapsed_s, 3)
    row["logger_record_index"] = index
    row["raw_json"] = json.dumps(
        record, ensure_ascii=False, separators=(",", ":")
    )
    return {key: ("" if value is None else value) for key, value in row.items()}
