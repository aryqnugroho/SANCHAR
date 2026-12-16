"""Metrics with explicit source windows and nullable measurement results."""
import json
import math
from bisect import bisect_left
from collections import Counter, defaultdict
from statistics import mean, median, pstdev

from . import accel
from .parsers import FEATURES, NODE_NAMES, number
from .latest_state import reconstruct_latest, wall_time
from .qos import compare_window

_DEFAULT_RECONSTRUCT_LATEST = reconstruct_latest

VALID = {"ACCEPTED", "OUT_OF_ORDER", "DUPLICATE", "OUTSIDE_WINDOW"}
ZONES = ["NO_NODE", "NODE1_ONLY", "NODE2_ONLY", "NODE1_NODE2", "NODE3_ONLY", "NODE1_NODE3", "NODE2_NODE3", "ALL_NODES"]
SIK_RADIO_PROFILE = {
    "band": "433.050–434.800 MHz",
    "channels": 20,
    "net_id": 80,
    "serial_baud": 57600,
    "air_speed_kbps": 64,
    "tx_power_dbm": 20,
    "ecc": True,
    "mavlink": 0,
    "oppresend": True,
    "rtscts": False,
    "max_window_ms": 131,
    "uart_pins": "GPIO17 TX / GPIO18 RX",
}


def statistics(values):
    values = [n for v in values if (n := number(v)) is not None]
    return dict(count=len(values), min=min(values), max=max(values), mean=mean(values), median=median(values), std=pstdev(values)) if values else dict(count=0, min=None, max=None, mean=None, median=None, std=None)


def metric(value, unit, reason=None, **extra):
    return {"value": value, "unit": unit, "validity": "VALID" if value is not None else "NOT MEASURED", "reason": reason if value is None else None, **extra}


def haversine_m(lat1, lon1, lat2, lon2):
    a1, o1, a2, o2 = number(lat1), number(lon1), number(lat2), number(lon2)
    if None in (a1, o1, a2, o2):
        return None
    r_earth = 6371000.0
    p1, p2 = math.radians(a1), math.radians(a2)
    dp = math.radians(a2 - a1)
    dl = math.radians(o2 - o1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r_earth * math.asin(min(1.0, math.sqrt(h)))


def _thin_trajectory(points, limit=300):
    if len(points) <= limit:
        return points
    step = math.ceil(len(points) / limit)
    picked = [points[i] for i in range(0, len(points), step)]
    if picked[-1] != points[-1]:
        picked.append(points[-1])
    return picked


def _valid_gnss(gnss):
    return (isinstance(gnss, dict) and gnss.get("fix_valid") is True
            and number(gnss.get("lat")) is not None and number(gnss.get("lon")) is not None)


def _vehicle_label(prefix, raw_id):
    text = str(raw_id or "1").strip()
    if text.upper().startswith(prefix):
        return text.upper()
    return f"{prefix} {text}"


def _group_unique_duration_bytes(group, time_of, seq_key="seq", byte_keys=("packet_bytes",)):
    seen = set()
    unique = []
    for r in group:
        seq = number(r.get(seq_key))
        if r.get("status") in {"ACCEPTED", "OUT_OF_ORDER"} and seq is not None and seq > 0 and seq not in seen:
            seen.add(seq)
            unique.append(r)
    first, last = (min(seen), max(seen)) if seen else (None, None)
    expected = int(last - first + 1) if seen else 0
    ratio = len(seen) / expected * 100 if expected else None
    clocks = [(time_of(r), r) for r in unique if time_of(r) is not None]
    deltas = [1000 * (b[0] - a[0]) for a, b in zip(clocks, clocks[1:]) if b[0] >= a[0]]
    variations = [abs(b - a) for a, b in zip(deltas, deltas[1:])]
    duration = clocks[-1][0] - clocks[0][0] if len(clocks) > 1 and clocks[-1][0] > clocks[0][0] else None
    byte_values = []
    for r in unique:
        val = next((number(r.get(k)) for k in byte_keys if number(r.get(k)) is not None), None)
        byte_values.append(val)
    payload_bytes = sum(byte_values) if unique and all(n is not None and n >= 0 for n in byte_values) else None
    return {
        "seen": seen, "unique": unique, "first": first, "last": last, "expected": expected,
        "ratio": ratio, "deltas": deltas, "variations": variations,
        "duration": duration, "payload_bytes": payload_bytes,
    }


def summarize_sik(records, time_of):
    sik_tx_i, sik_status_i, sik_rx_i, uav_status_i, uav_ready_i, uav_ack_i = [], [], [], [], [], []
    for i, r in enumerate(records):
        rt = r.get("record_type")
        if rt == "sik_tx":
            sik_tx_i.append((i, r))
        elif rt == "sik_status":
            sik_status_i.append((i, r))
        elif rt == "sik_rx":
            sik_rx_i.append((i, r))
        elif rt == "uav_status":
            uav_status_i.append((i, r))
        elif rt == "uav_ready":
            uav_ready_i.append((i, r))
        elif rt == "uav_ack":
            uav_ack_i.append((i, r))

    sik_tx = [r for _, r in sik_tx_i]
    sik_status = [r for _, r in sik_status_i]
    sik_rx = [r for _, r in sik_rx_i]
    uav_status = [r for _, r in uav_status_i]
    uav_ready = [r for _, r in uav_ready_i]
    uav_ack = [r for _, r in uav_ack_i]

    wt_cache = {}

    def _wt(idx, rec):
        if idx not in wt_cache:
            wt_cache[idx] = wall_time(rec)
        return wt_cache[idx]

    def _latest_record(pairs):
        if not pairs:
            return None
        wts = [(i, r, _wt(i, r)) for i, r in pairs]
        if any(wt is not None for _, _, wt in wts):
            return max(wts, key=lambda p: (p[2] is not None, p[2] or 0, p[0]))[1]
        if any(number(r.get("logger_elapsed_s")) is not None for _, r in pairs):
            return max(pairs, key=lambda p: (number(p[1].get("logger_elapsed_s")) is not None, number(p[1].get("logger_elapsed_s")) or 0, p[0]))[1]
        boots = {(r.get("ugv_boot_id"), r.get("uav_boot_id")) for _, r in pairs}
        if len(boots) <= 1:
            return max(pairs, key=lambda p: (time_of(p[1]) is not None, time_of(p[1]) or 0, p[0]))[1]
        last_boot = max(pairs, key=lambda p: p[0])[1]
        last_boot_key = (last_boot.get("ugv_boot_id"), last_boot.get("uav_boot_id"))
        filtered = [p for p in pairs if (p[1].get("ugv_boot_id"), p[1].get("uav_boot_id")) == last_boot_key]
        return max(filtered, key=lambda p: (time_of(p[1]) is not None, time_of(p[1]) or 0, p[0]))[1]

    def _chronological_pairs(pairs):
        if not pairs:
            return []
        wts = [(i, r, _wt(i, r)) for i, r in pairs]
        if all(wt is not None for _, _, wt in wts):
            return [(i, r) for i, r, _ in sorted(wts, key=lambda p: (p[2], p[0]))]
        if all(number(r.get("logger_elapsed_s")) is not None for _, r in pairs):
            return sorted(pairs, key=lambda p: (number(p[1].get("logger_elapsed_s")), p[0]))
        boots = {(r.get("ugv_boot_id"), r.get("uav_boot_id")) for _, r in pairs}
        if len(boots) <= 1:
            return sorted(pairs, key=lambda p: (time_of(p[1]) is None, time_of(p[1]) or 0, p[0]))
        return sorted(pairs, key=lambda p: p[0])

    groups = defaultdict(list)
    previous = {}
    previous_rx = {}
    previous_seq = {}
    occurrence = Counter()
    for r in sik_rx:
        if r.get("status") not in VALID:
            continue
        uav_boot = r.get("uav_boot_id") or "UNKNOWN"
        ugv_boot = r.get("ugv_boot_id") or "UNKNOWN"
        pkey = (uav_boot, ugv_boot)
        rx_ms = number(r.get("rx_uptime_ms"))
        seq = number(r.get("sik_seq"))
        clock_backwards = rx_ms is not None and pkey in previous_rx and rx_ms < previous_rx[pkey]
        restart = r.get("status") == "ACCEPTED" and pkey in previous_seq and seq is not None and seq < previous_seq[pkey]
        if pkey in previous and (previous[pkey] != r.get("session_index") or clock_backwards or restart):
            occurrence[pkey] += 1
        previous[pkey] = r.get("session_index")
        if rx_ms is not None:
            previous_rx[pkey] = rx_ms
        if seq is not None:
            previous_seq[pkey] = seq
        groups[(uav_boot, ugv_boot, occurrence[pkey])].append(r)

    sessions = []
    all_deltas, all_variations = [], []
    total_unique = 0
    total_expected = 0
    total_bytes = 0
    bytes_complete = True
    total_span = 0.0
    for (uav_boot, ugv_boot, part), group in groups.items():
        stats = _group_unique_duration_bytes(group, time_of, seq_key="sik_seq", byte_keys=("frame_bytes", "payload_bytes"))
        status_counts = Counter(r.get("status", "UNKNOWN") for r in group)
        last_report = group[-1]
        ratio = stats["ratio"]
        dur = stats["duration"]
        pbytes = stats["payload_bytes"]
        total_unique += len(stats["seen"])
        total_expected += stats["expected"]
        if pbytes is not None:
            total_bytes += pbytes
        elif stats["unique"]:
            bytes_complete = False
        if dur:
            total_span += dur
        all_deltas.extend(stats["deltas"])
        all_variations.extend(stats["variations"])
        sessions.append({
            "uav_id": last_report.get("uav_id") or "UAV-01",
            "uav_boot_id": None if uav_boot == "UNKNOWN" else uav_boot,
            "ugv_id": last_report.get("ugv_id") or "UGV-01",
            "ugv_boot_id": None if ugv_boot == "UNKNOWN" else ugv_boot,
            "occurrence": part,
            "records": len(group),
            "unique": len(stats["seen"]),
            "expected": stats["expected"],
            "first_seq": stats["first"],
            "last_seq": stats["last"],
            "statuses": dict(status_counts),
            "pdr": metric(ratio, "%", "Belum ada frame SiK unik valid." if ratio is None else None,
                          numerator=len(stats["seen"]), denominator=stats["expected"]),
            "plr": metric(100 - ratio if ratio is not None else None, "%"),
            "throughput": metric(8 * pbytes / dur if pbytes is not None and dur else None, "bit/s",
                                 "Perlu ukuran frame dan durasi positif."),
            "iat": statistics(stats["deltas"]),
            "iat_variation": statistics(stats["variations"]),
            "firmware_pdr": number(last_report.get("pdr_est_pct")),
            "firmware_plr": number(last_report.get("plr_est_pct")),
            "firmware_throughput": number(last_report.get("throughput_bps")),
            "owd": metric(None, "ms", "UTC UGV/UAV belum tervalidasi."),
            "basis": "UAV SIK OBSERVED SEQUENCE WINDOW",
        })

    error_counts = Counter(r.get("status") for r in sik_rx if r.get("status") in {"CRC_ERROR", "FRAMING_ERROR", "FRAME_OVERFLOW", "INVALID_JSON", "INVALID_SCHEMA"})
    latest_uav = _latest_record([*sik_rx_i, *uav_status_i, *uav_ready_i])
    latest_ack = _latest_record(uav_ack_i)
    latest_ugv_tx = _latest_record([*sik_tx_i, *sik_status_i])
    latest_rf = _latest_record([
        (i, r) for i, r in (*sik_status_i, *sik_tx_i)
        if r.get("sik_rf_state") in {"CONNECTED", "DISCONNECTED"}
    ])

    crc_err = error_counts["CRC_ERROR"]
    framing_err = error_counts["FRAMING_ERROR"] + error_counts["FRAME_OVERFLOW"]
    json_err = error_counts["INVALID_JSON"]
    schema_err = error_counts["INVALID_SCHEMA"]
    if not sik_rx and latest_uav:
        crc_err = int(number(latest_uav.get("crc_errors")) or 0)
        framing_err = int(number(latest_uav.get("framing_errors")) or 0)
        json_err = int(number(latest_uav.get("json_errors")) or 0)
        schema_err = int(number(latest_uav.get("schema_errors")) or 0)
    elif not sik_rx and latest_ack:
        crc_err = int(number(latest_ack.get("crc_errors")) or 0)
        framing_err = int(number(latest_ack.get("framing_errors")) or 0)

    if latest_uav:
        link_state = latest_uav.get("link_state") or ("CONNECTED" if latest_uav.get("crc_ok") is True else "WAITING")
        link_source = "BOTH" if latest_ugv_tx else "UAV_RX"
    elif latest_ack:
        ack_state = latest_ack.get("uav_link_state") or latest_ack.get("link_state") or "CONNECTED"
        if latest_rf and latest_rf.get("sik_rf_state") == "DISCONNECTED" and (time_of(latest_rf) or 0) > (time_of(latest_ack) or 0):
            link_state = "DISCONNECTED"
        else:
            link_state = ack_state
        link_source = "UGV_WITH_UAV_ACK"
    elif latest_rf:
        link_state = latest_rf["sik_rf_state"]
        link_source = "UGV_RF_ATI7"
    elif latest_ugv_tx:
        link_state = "TX_ONLY"
        link_source = "UGV_TX"
    else:
        link_state = "NOT MEASURED"
        link_source = "NONE"

    ugv_tx_frames = len(sik_tx) or int(number(latest_ugv_tx.get("sik_tx_ok")) or 0) if latest_ugv_tx else 0
    ugv_tx_deferred = int(number(latest_ugv_tx.get("sik_tx_deferred")) or 0) if latest_ugv_tx else 0
    ugv_tx_errors = int(number(latest_ugv_tx.get("sik_tx_errors")) or 0) if latest_ugv_tx else 0
    ugv_tx_thr = number(latest_ugv_tx.get("throughput_bps")) if latest_ugv_tx else None
    if ugv_tx_thr is None and len(sik_tx) > 1:
        tx_times = [time_of(r) for r in sik_tx if time_of(r) is not None]
        tx_bytes = [number(r.get("frame_bytes")) for r in sik_tx]
        if len(tx_times) > 1 and max(tx_times) > min(tx_times) and all(b is not None for b in tx_bytes):
            ugv_tx_thr = 8 * sum(tx_bytes) / (max(tx_times) - min(tx_times))

    ack_unique = int(number(latest_ack.get("unique_rx")) or 0) if latest_ack else 0
    ack_expected = int(number(latest_ack.get("expected_rx_window")) or 0) if latest_ack else 0
    if not sik_rx and latest_ack and not latest_uav:
        total_unique = ack_unique
        total_expected = ack_expected

    agg_pdr = (total_unique / total_expected * 100) if total_expected else (
        number(latest_uav.get("pdr_est_pct")) if latest_uav and number(latest_uav.get("unique_rx")) else (
            number(latest_ack.get("pdr_est_pct")) if latest_ack and ack_unique else None
        )
    )
    agg_plr = (100 - agg_pdr) if agg_pdr is not None else None
    agg_thr = (8 * total_bytes / total_span) if (total_unique and bytes_complete and total_span > 0) else (
        number(latest_uav.get("throughput_bps")) if latest_uav and number(latest_uav.get("unique_rx")) else (
            number(latest_ack.get("throughput_bps")) if latest_ack and number(latest_ack.get("throughput_bps")) is not None else ugv_tx_thr
        )
    )
    iat_stats = statistics(all_deltas)
    jitter_stats = statistics(all_variations)

    uav_nodes = {n: {
        "node_id": n, "node_name": name, "has_data": False, "link_state": "UNKNOWN", "data_state": "UNAVAILABLE",
        "latest_seq": 0, "boot_id": None, "rssi_dbm": None, "rssi_valid": False,
        "node_pdr_pct": None, "node_thr_bps": None, "decision_class": None, "decision_score": None,
        "features": {}, "state_basis": "UAV_SIK_RELAY", "relayed_via_sik": True,
    } for n, name in NODE_NAMES.items()}
    for st in uav_status:
        for n in st.get("nodes", []):
            nid = n.get("node_id")
            if nid in uav_nodes and n.get("has_data"):
                uav_nodes[nid].update({
                    "has_data": True,
                    "boot_id": n.get("boot_id"),
                    "latest_seq": n.get("latest_seq"),
                    "state_version": n.get("state_version"),
                    "link_state": n.get("link_state") or "UNKNOWN",
                    "data_state": n.get("data_state") or "AVAILABLE",
                    "rssi_dbm": number(n.get("rssi_dbm")),
                    "rssi_valid": number(n.get("rssi_dbm")) is not None,
                    "node_pdr_pct": number(n.get("node_pdr_pct")),
                    "node_thr_bps": number(n.get("node_thr_bps")),
                    "decision_class": n.get("decision_class"),
                    "decision_score": number(n.get("decision_score")),
                    "age_ms": number(n.get("uav_rx_age_ms")),
                })
    for r in sik_rx:
        if r.get("frame_type") != "sik_node" or r.get("status") not in {"ACCEPTED", "OUT_OF_ORDER"}:
            continue
        nid = r.get("node_id")
        if nid in uav_nodes:
            payload_obj = {
                "node_id": nid, "boot_id": r.get("boot_id"), "seq": r.get("node_seq"),
                "data": {"features": r.get("features") or {}, "decision": {"class": r.get("decision_class"), "score": r.get("decision_score")}},
            }
            uav_nodes[nid].update({
                "has_data": True,
                "boot_id": r.get("boot_id"),
                "latest_seq": r.get("node_seq"),
                "state_version": r.get("state_version"),
                "link_state": r.get("node_link_state") or uav_nodes[nid]["link_state"],
                "data_state": r.get("node_data_state") or "AVAILABLE",
                "rssi_dbm": number(r.get("rssi_dbm")),
                "rssi_valid": number(r.get("rssi_dbm")) is not None,
                "node_pdr_pct": number(r.get("node_pdr_pct")),
                "node_thr_bps": number(r.get("node_thr_bps")),
                "decision_class": r.get("decision_class"),
                "decision_score": number(r.get("decision_score")),
                "age_ms": number(r.get("node_age_ms")),
                "features": r.get("features") or {},
                "payload_json": json.dumps(payload_obj, ensure_ascii=False),
                "payload_status": "AVAILABLE (SIK RELAY)",
                "ugv_boot_id": r.get("ugv_boot_id"),
                "observed_uptime_ms": r.get("rx_uptime_ms"),
                "observed_at": r.get("logger_timestamp_local"),
            })

    valid_rx = [r for r in sik_rx if r.get("status") in VALID and time_of(r) is not None]
    if valid_rx:
        thr_series = thin(segment_series([[time_of(r), number(r.get("throughput_bps")), r.get("uav_boot_id") or "U", r.get("ugv_boot_id") or "G"] for r in valid_rx]))
    elif uav_ack and any(number(r.get("throughput_bps")) is not None for r in uav_ack):
        thr_series = thin(segment_series([[time_of(r), number(r.get("throughput_bps")), r.get("uav_boot_id") or "UAV_ACK", r.get("ugv_boot_id") or "G"] for r in uav_ack if time_of(r) is not None and number(r.get("throughput_bps")) is not None]))
    else:
        thr_series = thin(segment_series([[time_of(r), number(r.get("throughput_bps")), "UGV_TX", r.get("ugv_boot_id") or "G"] for r in sik_tx if time_of(r) is not None and number(r.get("throughput_bps")) is not None]))
    iat_series = thin(segment_series([[time_of(r), number(r.get("iat_ms")), r.get("uav_boot_id") or "U", r.get("ugv_boot_id") or "G"] for r in valid_rx]))
    if valid_rx:
        pdr_series = thin(segment_series([[time_of(r), number(r.get("pdr_est_pct")), r.get("uav_boot_id") or "U", r.get("ugv_boot_id") or "G"] for r in valid_rx]))
    else:
        pdr_series = thin(segment_series([[time_of(r), number(r.get("pdr_est_pct")), r.get("uav_boot_id") or "UAV_ACK", r.get("ugv_boot_id") or "G"] for r in uav_ack if time_of(r) is not None and number(r.get("pdr_est_pct")) is not None]))

    # Hop 2 OWD (GPS UTC NMEA/MAVLink): prefer UAV sik_rx, fallback to UGV uav_ack.
    owd_source_pairs = (
        [(i, r) for i, r in sik_rx_i if r.get("status") in VALID and number(r.get("owd_ms")) is not None]
        or [(i, r) for i, r in uav_ack_i if number(r.get("owd_ms")) is not None]
    )
    owd_pts, owd_vals = [], []
    for _, r in _chronological_pairs(owd_source_pairs):
        owd_v = number(r.get("owd_ms"))
        if owd_v is not None and 0.0 <= owd_v <= 10000.0:
            owd_vals.append(owd_v)
            t = time_of(r)
            if t is not None:
                owd_pts.append([t, owd_v, r.get("uav_boot_id") or "UAV", r.get("ugv_boot_id") or "UGV"])
    owd_stats = statistics(owd_vals)
    owd_series = thin(segment_series(owd_pts))
    owd_metric = (
        metric(
            round(owd_stats["mean"], 2),
            "ms",
            "GPS UTC NMEA/MAVLink (non-1PPS; ketidakpastian ±50–150 ms)",
            numerator=owd_stats["count"],
            min=round(owd_stats["min"], 2),
            max=round(owd_stats["max"], 2),
            median=round(owd_stats["median"], 2),
            std=round(owd_stats["std"], 2),
            basis="GPS_UTC_NMEA_MAVLINK",
        )
        if owd_stats["count"] > 0
        else metric(None, "ms", "UTC UGV/UAV belum tervalidasi.")
    )

    # Extract SiK RF RSSI, noise, and SNR series from UAV relay or UGV ATI7 records.
    ugv_rssi_pts, uav_rssi_pts, noise_pts = [], [], []
    ugv_rssi_vals, uav_rssi_vals, snr_vals = [], [], []
    latest_rssi_rec = None
    if sik_rx or uav_status:
        rssi_source_pairs = [
            (i, r) for i, r in (*sik_rx_i, *uav_status_i)
            if number(r.get("sik_rssi_dbm")) is not None
            or number(r.get("sik_ugv_rssi_dbm")) is not None
            or number(r.get("sik_noise_dbm")) is not None
            or number(r.get("sik_ugv_noise_dbm")) is not None
        ]
        for _, r in _chronological_pairs(rssi_source_pairs):
            t = time_of(r)
            uav_v = number(r.get("sik_rssi_dbm"))
            ugv_v = number(r.get("sik_ugv_rssi_dbm"))
            noise_v = number(r.get("sik_noise_dbm")) or number(r.get("sik_ugv_noise_dbm"))
            snr_v = number(r.get("sik_snr_db"))
            ctx_a = r.get("uav_boot_id") or "UAV"
            ctx_b = r.get("ugv_boot_id") or "UGV"
            if t is not None:
                if ugv_v is not None:
                    ugv_rssi_pts.append([t, ugv_v, ctx_a, ctx_b])
                if uav_v is not None:
                    uav_rssi_pts.append([t, uav_v, ctx_a, ctx_b])
                if noise_v is not None:
                    noise_pts.append([t, noise_v, ctx_a, ctx_b])
            if ugv_v is not None:
                ugv_rssi_vals.append(ugv_v)
            if uav_v is not None:
                uav_rssi_vals.append(uav_v)
            if snr_v is not None:
                snr_vals.append(snr_v)
        latest_rssi_rec = _latest_record(rssi_source_pairs)
    else:
        status_rssi_pairs = [
            (i, r) for i, r in sik_status_i
            if r.get("sik_rssi_valid") is True
            or number(r.get("sik_rssi_dbm")) is not None
            or number(r.get("sik_rem_rssi_dbm")) is not None
        ]
        rssi_source_pairs = status_rssi_pairs or [
            (i, r) for i, r in sik_tx_i
            if r.get("sik_rssi_valid") is True
            or number(r.get("sik_rssi_dbm")) is not None
            or number(r.get("sik_rem_rssi_dbm")) is not None
        ]
        for _, r in _chronological_pairs(rssi_source_pairs):
            t = time_of(r)
            ugv_v = number(r.get("sik_rssi_dbm"))
            uav_v = number(r.get("sik_rem_rssi_dbm"))
            noise_v = number(r.get("sik_noise_dbm"))
            snr_v = number(r.get("sik_snr_db"))
            ctx_b = r.get("ugv_boot_id") or "UGV"
            if t is not None:
                if ugv_v is not None:
                    ugv_rssi_pts.append([t, ugv_v, "UGV", ctx_b])
                if uav_v is not None:
                    uav_rssi_pts.append([t, uav_v, "UAV", ctx_b])
                if noise_v is not None:
                    noise_pts.append([t, noise_v, "NOISE", ctx_b])
            if ugv_v is not None:
                ugv_rssi_vals.append(ugv_v)
            if uav_v is not None:
                uav_rssi_vals.append(uav_v)
            if snr_v is not None:
                snr_vals.append(snr_v)
        latest_rssi_rec = _latest_record(rssi_source_pairs)

    if latest_rssi_rec is not None:
        latest_ugv_rssi = number(latest_rssi_rec.get("sik_ugv_rssi_dbm")) if (sik_rx or uav_status) else number(latest_rssi_rec.get("sik_rssi_dbm"))
        latest_uav_rssi = number(latest_rssi_rec.get("sik_rssi_dbm")) if (sik_rx or uav_status) else number(latest_rssi_rec.get("sik_rem_rssi_dbm"))
        latest_noise = number(latest_rssi_rec.get("sik_noise_dbm"))
        latest_snr = number(latest_rssi_rec.get("sik_snr_db"))
    else:
        latest_ugv_rssi = latest_uav_rssi = latest_noise = latest_snr = None

    recent_frames = []
    if sik_rx:
        for r in reversed(sik_rx[-25:]):
            recent_frames.append({
                "uptime_s": time_of(r),
                "direction": "RX",
                "sik_seq": r.get("sik_seq"),
                "frame_type": r.get("frame_type"),
                "node_id": r.get("node_id"),
                "node_name": r.get("node_name"),
                "node_seq": r.get("node_seq"),
                "frame_bytes": r.get("frame_bytes"),
                "crc32_hex": r.get("crc32_hex"),
                "status": r.get("status"),
                "decision_class": r.get("decision_class"),
                "rf_state": r.get("link_state"),
                "sik_rssi_dbm": number(r.get("sik_ugv_rssi_dbm")),
                "sik_rem_rssi_dbm": number(r.get("sik_rssi_dbm")),
                "owd_ms": number(r.get("owd_ms")),
            })
    else:
        merged_pairs = _chronological_pairs([*sik_tx_i, *uav_ack_i])
        for _, r in reversed(merged_pairs[-25:]):
            is_ack = r.get("record_type") == "uav_ack"
            recent_frames.append({
                "uptime_s": time_of(r),
                "direction": "ACK" if is_ack else "TX",
                "sik_seq": r.get("sik_seq"),
                "frame_type": "uav_ack" if is_ack else r.get("frame_type"),
                "node_id": -1 if is_ack else r.get("node_id"),
                "node_name": f"{r.get('uav_id') or 'UAV-01'} (ACK #{int(number(r.get('ack_seq')) or 0)})" if is_ack else r.get("node_name"),
                "node_seq": r.get("ack_seq") if is_ack else r.get("node_seq"),
                "frame_bytes": r.get("frame_bytes"),
                "crc32_hex": r.get("crc32_hex"),
                "status": (r.get("uav_link_state") or r.get("link_state") or "CONNECTED") if is_ack else "TX_SENT",
                "decision_class": r.get("decision_class"),
                "rf_state": r.get("sik_rf_state"),
                "sik_rssi_dbm": number(r.get("sik_rssi_dbm")),
                "sik_rem_rssi_dbm": number(r.get("sik_rem_rssi_dbm")),
                "distance_2d_m": number(r.get("distance_2d_m")) if is_ack else None,
                "owd_ms": number(r.get("owd_ms")) if is_ack else None,
            })

    sent_nodes = sorted({
        int(r["node_id"]) for r in sik_tx
        if r.get("frame_type") == "sik_node" and r.get("node_id") in NODE_NAMES
    })

    return {
        "link": {
            "state": link_state,
            "source": link_source,
            "rf_state": (latest_rf or {}).get("sik_rf_state"),
            "last_rx_age_ms": number((latest_uav or latest_ack or {}).get("last_rx_age_ms")),
            "uav_id": (latest_uav or latest_ack or {}).get("uav_id") or "UAV-01",
            "uav_boot_id": (latest_uav or latest_ack or {}).get("uav_boot_id"),
            "uav_platform": (latest_uav or latest_ack or {}).get("uav_platform"),
            "ugv_id": (latest_uav or latest_ack or latest_ugv_tx or {}).get("ugv_id") or "UGV-01",
            "ugv_boot_id": (latest_uav or latest_ack or latest_ugv_tx or {}).get("ugv_boot_id"),
            "wifi_enabled": (latest_uav or {}).get("wifi_enabled"),
            "mode": (latest_uav or latest_ack or {}).get("mode") or "RX_ONLY",
            "uav_ack_count": len(uav_ack_i),
            "confirmed_sik_seq": number(latest_ack.get("sik_seq")) if latest_ack else None,
            "zone_id": number((latest_uav or {}).get("zone_id")),
            "connected_mask": number((latest_uav or {}).get("connected_mask")),
            "usable_mask": number((latest_uav or {}).get("usable_mask")),
            "sd_ready": (latest_uav or {}).get("sd_ready"),
            "radio_config": SIK_RADIO_PROFILE,
        },
        "overview": {
            "total_rx_frames": len(sik_rx),
            "unique_rx": total_unique,
            "expected": total_expected,
            "node_frames": sum(1 for r in sik_rx if r.get("frame_type") == "sik_node" and r.get("status") in VALID),
            "hb_frames": sum(1 for r in sik_rx if r.get("frame_type") == "sik_hb" and r.get("status") in VALID),
            "pdr": metric(agg_pdr, "%", "Belum ada frame SiK unik valid.", numerator=total_unique, denominator=total_expected),
            "plr": metric(agg_plr, "%"),
            "throughput": metric(agg_thr, "bit/s", "Perlu frame SiK valid dan durasi positif."),
            "iat_mean_ms": iat_stats["mean"],
            "iat_jitter_mean_ms": jitter_stats["mean"],
            "crc_errors": crc_err,
            "framing_errors": framing_err,
            "json_errors": json_err,
            "schema_errors": schema_err,
            "duplicates": sum(s["statuses"].get("DUPLICATE", 0) for s in sessions),
            "out_of_order": sum(s["statuses"].get("OUT_OF_ORDER", 0) for s in sessions),
            "outside_window": sum(s["statuses"].get("OUTSIDE_WINDOW", 0) for s in sessions),
            "missing_est": max(0, total_expected - total_unique),
            "ugv_tx_frames": ugv_tx_frames,
            "ugv_tx_deferred": ugv_tx_deferred,
            "ugv_tx_errors": ugv_tx_errors,
            "ugv_tx_throughput_bps": ugv_tx_thr,
            "owd": owd_metric,
            "owd_stats": owd_stats,
        },
        "rssi": {
            "latest": {
                "valid": bool(latest_ugv_rssi is not None or latest_uav_rssi is not None),
                "ugv_rssi_dbm": latest_ugv_rssi,
                "uav_rssi_dbm": latest_uav_rssi,
                "noise_dbm": latest_noise,
                "snr_db": latest_snr,
                "rf_state": (latest_rf or {}).get("sik_rf_state") or link_state,
                "rf_pkts": number((latest_rf or {}).get("sik_rf_pkts")),
                "rf_temp_c": number((latest_rf or {}).get("sik_rf_temp_c")),
            },
            "ugv_stats": statistics(ugv_rssi_vals),
            "uav_stats": statistics(uav_rssi_vals),
            "snr_stats": statistics(snr_vals),
            "series": {
                "ugv_rssi": thin(segment_series(ugv_rssi_pts)),
                "uav_rssi": thin(segment_series(uav_rssi_pts)),
                "noise": thin(segment_series(noise_pts)),
            },
        },
        "uav_ack": {
            "count": len(uav_ack_i),
            "latest_ack_seq": number(latest_ack.get("ack_seq")) if latest_ack else None,
            "confirmed_sik_seq": number(latest_ack.get("sik_seq")) if latest_ack else None,
            "distance_2d_m": number(latest_ack.get("distance_2d_m")) if latest_ack else None,
            "distance_3d_m": number(latest_ack.get("distance_3d_m")) if latest_ack else None,
        },
        "recent_frames": recent_frames,
        "sent_nodes": sent_nodes,
        "sessions": sessions,
        "series": {"throughput": thr_series, "iat": iat_series, "pdr": pdr_series, "owd": owd_series},
        "uav_nodes": list(uav_nodes.values()),
    }


def summarize_spatial(records, telemetry, states, session, time_of, sik=None, *, precomputed=None):
    if precomputed is not None:
        node_latest = {int(k): v for k, v in (precomputed.get("node_latest") or {}).items()}
        node_seen_gnss = {n: bool((precomputed.get("node_seen_gnss") or {}).get(str(n), False)) for n in NODE_NAMES}
        ugv_map = {u["id"]: u for u in (precomputed.get("ugvs") or ())}
        uav_map = {u["id"]: u for u in (precomputed.get("uavs") or ())}
        state_by_node = {s["node_id"]: s for s in states if s.get("node_id") in NODE_NAMES}
    else:
        state_by_node = {s["node_id"]: s for s in states if s.get("node_id") in NODE_NAMES}
        node_latest = {}
        node_seen_gnss = {n: False for n in NODE_NAMES}
        for r in telemetry:
            n = r.get("node_id")
            if n not in NODE_NAMES:
                continue
            gnss = r.get("gnss")
            if isinstance(gnss, dict):
                node_seen_gnss[n] = True
            if _valid_gnss(gnss):
                node_latest[n] = {**gnss, "t": time_of(r), "run": r.get("ugv_boot_id") or "UNKNOWN"}

        ugv_map = {}
        uav_map = {}
        for r in records:
            t = time_of(r)
            run = r.get("ugv_boot_id") or "UNKNOWN"
            rtype = r.get("record_type")
            ugv_key = str(r.get("ugv_id") or r.get("cluster_id") or "1").strip() or "1"
            if r.get("ugv_id") or r.get("cluster_id") or rtype in {"ugv_status", "ugv_telemetry", "ugv_gps", "wifi_status", "system_status", "sd_status"}:
                entry = ugv_map.setdefault(ugv_key, {"id": ugv_key, "label": _vehicle_label("UGV", ugv_key), "ugv_boot_id": r.get("ugv_boot_id"), "cluster_id": r.get("cluster_id"), "gnss": None, "trajectory": [], "seen_gnss": False})
                if r.get("ugv_boot_id"):
                    entry["ugv_boot_id"] = r.get("ugv_boot_id")
                if r.get("cluster_id"):
                    entry["cluster_id"] = r.get("cluster_id")
            ugv_gnss = r.get("ugv_gnss") if isinstance(r.get("ugv_gnss"), dict) else (
                r.get("gnss") if (rtype in {"ugv_status", "ugv_telemetry", "ugv_gps", "wifi_status", "system_status", "sd_status"} or (r.get("node_id") is None and r.get("uav_id") is None and rtype != "udp_rx")) else None
            )
            if isinstance(ugv_gnss, dict):
                entry = ugv_map.setdefault(ugv_key, {"id": ugv_key, "label": _vehicle_label("UGV", ugv_key), "ugv_boot_id": r.get("ugv_boot_id"), "cluster_id": r.get("cluster_id"), "gnss": None, "trajectory": [], "seen_gnss": False})
                entry["seen_gnss"] = True
                if _valid_gnss(ugv_gnss):
                    pos = {**ugv_gnss, "t": t, "run": run}
                    entry["gnss"] = pos
                    entry["ugv_boot_id"] = r.get("ugv_boot_id") or entry["ugv_boot_id"]
                    entry["trajectory"].append([t, pos["lat"], pos["lon"], pos.get("alt_m"), pos.get("speed_m_s"), pos.get("course_deg"), run])

            if rtype in {"uav_status", "uav_telemetry", "uav_gps", "uav_ack"} or r.get("uav_id") is not None:
                uav_key = str(r.get("uav_id") or "1").strip() or "1"
                uentry = uav_map.setdefault(uav_key, {"id": uav_key, "label": _vehicle_label("UAV", uav_key), "gnss": None, "trajectory": [], "records": 0, "seen_gnss": False})
                uentry["records"] += 1
                if isinstance(r.get("gnss"), dict):
                    uentry["seen_gnss"] = True
                    if _valid_gnss(r["gnss"]):
                        pos = {**r["gnss"], "t": t, "run": run}
                        uentry["gnss"] = pos
                        uentry["trajectory"].append([t, pos["lat"], pos["lon"], pos.get("alt_m"), pos.get("speed_m_s"), pos.get("course_deg"), run])

        if not ugv_map:
            ugv_map["1"] = {"id": "1", "label": "UGV 1", "ugv_boot_id": None, "cluster_id": None, "gnss": None, "trajectory": [], "seen_gnss": False}
        if not uav_map:
            uav_map["1"] = {"id": "1", "label": "UAV 1", "gnss": None, "trajectory": [], "records": 0, "seen_gnss": False}

    primary_ugv_pos = next((u["gnss"] for u in ugv_map.values() if u["gnss"]), None)
    nodes_out = []
    for nid, nname in NODE_NAMES.items():
        st = state_by_node.get(nid, {})
        npos = node_latest.get(nid)
        dist = round(haversine_m(npos["lat"], npos["lon"], primary_ugv_pos["lat"], primary_ugv_pos["lon"]), 2) if npos and primary_ugv_pos else None
        nodes_out.append({
            "node_id": nid,
            "node_name": nname,
            "link_state": st.get("link_state", "UNKNOWN"),
            "data_state": st.get("data_state", "UNKNOWN"),
            "rssi_dbm": st.get("rssi_dbm"),
            "rssi_valid": st.get("rssi_valid"),
            "has_gnss": bool(npos),
            "gnss_present": node_seen_gnss[nid],
            "gnss": npos,
            "distance_to_ugv_m": dist,
        })

    ugvs_out = [{
        "id": u["id"],
        "label": u["label"],
        "ugv_boot_id": u["ugv_boot_id"],
        "cluster_id": u["cluster_id"],
        "has_gnss": bool(u["gnss"]),
        "gnss_present": u["seen_gnss"],
        "gnss": u["gnss"],
        "trajectory": _thin_trajectory(u["trajectory"]),
        "status": "GNSS FIX" if u["gnss"] else ("NO FIX" if u["seen_gnss"] else "NOT MEASURED"),
    } for u in ugv_map.values()]

    raw_pins = (session.get("metadata") or {}).get("map_pins") or {}
    manual_pins = {}
    if isinstance(raw_pins, dict):
        for key, item in raw_pins.items():
            if isinstance(item, dict) and number(item.get("lat")) is not None and number(item.get("lon")) is not None:
                lat, lon = number(item["lat"]), number(item["lon"])
                if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
                    manual_pins[str(key)] = {
                        "lat": lat,
                        "lon": lon,
                        "note": str(item.get("note") or "")[:120],
                        "source": "USER PROVIDED",
                    }

    ugv_ref_pos = primary_ugv_pos
    ugv_ref_source = "GNSS_TO_GNSS" if primary_ugv_pos else None
    if ugv_ref_pos is None:
        for u in ugv_map.values():
            pin = manual_pins.get(f"ugv_{u['id']}")
            if pin:
                ugv_ref_pos = pin
                ugv_ref_source = "GNSS_TO_MANUAL_UGV_PIN"
                break
        if ugv_ref_pos is None and "ugv_1" in manual_pins:
            ugv_ref_pos = manual_pins["ugv_1"]
            ugv_ref_source = "GNSS_TO_MANUAL_UGV_PIN"

    sik_link = (sik or {}).get("link") or {}
    sik_ov = (sik or {}).get("overview") or {}
    sik_rssi = ((sik or {}).get("rssi") or {}).get("latest") or {}
    sik_state = sik_link.get("state")

    uavs_out = []
    for u in uav_map.values():
        upos = u["gnss"]
        dist = round(haversine_m(upos["lat"], upos["lon"], ugv_ref_pos["lat"], ugv_ref_pos["lon"]), 2) if upos and ugv_ref_pos else None
        dist_3d = None
        dist_3d_basis = None
        if dist is not None and upos:
            uav_alt = number(upos.get("alt_m"))
            ugv_alt = number(ugv_ref_pos.get("alt_m")) if ugv_ref_pos else None
            uav_rel = number(upos.get("relative_alt_m"))
            if uav_alt is not None and ugv_alt is not None:
                dist_3d = round(math.hypot(dist, uav_alt - ugv_alt), 2)
                dist_3d_basis = "MSL_DIFF"
            elif uav_rel is not None:
                dist_3d = round(math.hypot(dist, uav_rel), 2)
                dist_3d_basis = "AGL_REL"
        if sik_state and sik_state not in {"NOT MEASURED", "TX_ONLY"}:
            uav_link_state = sik_state
        elif u["records"] > 0:
            uav_link_state = "CONNECTED"
        elif sik_state == "TX_ONLY":
            uav_link_state = "TX_ONLY"
        else:
            uav_link_state = "NOT MEASURED"
        uav_primary_rssi = sik_rssi.get("uav_rssi_dbm") if sik_rssi.get("uav_rssi_dbm") is not None else sik_rssi.get("ugv_rssi_dbm")
        uavs_out.append({
            "id": u["id"],
            "label": u["label"],
            "has_gnss": bool(upos),
            "gnss_present": u["seen_gnss"],
            "gnss": upos,
            "trajectory": _thin_trajectory(u["trajectory"]),
            "distance_to_ugv_m": dist,
            "distance_3d_m": dist_3d,
            "distance_3d_basis": dist_3d_basis,
            "distance_source": ugv_ref_source if dist is not None else None,
            "relative_alt_m": number(upos.get("relative_alt_m")) if upos else None,
            "link_state": uav_link_state,
            "radio_label": "SiK Radio 433 MHz",
            "uav_platform": sik_link.get("uav_platform"),
            "uav_ack_count": sik_link.get("uav_ack_count") or 0,
            "pdr_pct": (sik_ov.get("pdr") or {}).get("value"),
            "plr_pct": (sik_ov.get("plr") or {}).get("value"),
            "throughput_bps": (sik_ov.get("throughput") or {}).get("value"),
            "crc_errors": sik_ov.get("crc_errors"),
            "last_rx_age_ms": sik_link.get("last_rx_age_ms"),
            "sik_rssi_dbm": uav_primary_rssi,
            "sik_ugv_rssi_dbm": sik_rssi.get("ugv_rssi_dbm"),
            "sik_noise_dbm": sik_rssi.get("noise_dbm"),
            "sik_snr_db": sik_rssi.get("snr_db"),
            "ugv_tx_frames": sik_ov.get("ugv_tx_frames"),
            "status": "GNSS FIX" if upos else ("NO FIX" if u["seen_gnss"] else "NOT MEASURED"),
        })

    any_gnss = any(n["has_gnss"] for n in nodes_out) or any(u["has_gnss"] for u in ugvs_out) or any(u["has_gnss"] for u in uavs_out)
    return {
        "has_gnss": any_gnss,
        "gnss_status": "VALID" if any_gnss else "NOT MEASURED",
        "nodes": nodes_out,
        "ugvs": ugvs_out,
        "uavs": uavs_out,
        "manual_pins": manual_pins,
    }


def compute_correlation(xs, ys):
    """Compute Pearson r, R-squared, Spearman rank rho, and OLS slope/intercept for paired finite values."""
    pairs = [
        (nx, ny)
        for raw_x, raw_y in zip(xs, ys)
        if (nx := number(raw_x)) is not None and (ny := number(raw_y)) is not None
    ]
    n = len(pairs)
    if n < 3:
        return {
            "n": n,
            "r": None,
            "r_squared": None,
            "rho": None,
            "slope": None,
            "intercept": None,
            "valid": False,
            "reason": "n < 3",
        }
    mx = sum(p[0] for p in pairs) / n
    my = sum(p[1] for p in pairs) / n
    sx2 = sum((p[0] - mx) ** 2 for p in pairs)
    sy2 = sum((p[1] - my) ** 2 for p in pairs)
    if sx2 <= 0 or sy2 <= 0:
        return {
            "n": n,
            "r": None,
            "r_squared": None,
            "rho": None,
            "slope": None,
            "intercept": None,
            "valid": False,
            "reason": "varian nol",
        }
    sxy = sum((p[0] - mx) * (p[1] - my) for p in pairs)
    r_val = max(-1.0, min(1.0, sxy / math.sqrt(sx2 * sy2)))
    slope = sxy / sx2
    intercept = my - slope * mx

    def _avg_ranks(vals):
        indexed = sorted(enumerate(vals), key=lambda item: item[1])
        ranks = [0.0] * len(vals)
        i = 0
        while i < len(indexed):
            j = i + 1
            while j < len(indexed) and indexed[j][1] == indexed[i][1]:
                j += 1
            avg_rank = (i + 1 + j) / 2.0
            for k in range(i, j):
                ranks[indexed[k][0]] = avg_rank
            i = j
        return ranks

    rx = _avg_ranks([p[0] for p in pairs])
    ry = _avg_ranks([p[1] for p in pairs])
    mrx = sum(rx) / n
    mry = sum(ry) / n
    srx2 = sum((a - mrx) ** 2 for a in rx)
    sry2 = sum((b - mry) ** 2 for b in ry)
    rho_val = None
    if srx2 > 0 and sry2 > 0:
        srxy = sum((a - mrx) * (b - mry) for a, b in zip(rx, ry))
        rho_val = round(max(-1.0, min(1.0, srxy / math.sqrt(srx2 * sry2))), 4)

    return {
        "n": n,
        "r": round(r_val, 4),
        "r_squared": round(r_val * r_val, 4),
        "rho": rho_val,
        "slope": round(slope, 6),
        "intercept": round(intercept, 6),
        "valid": True,
        "reason": None,
    }


def _pearson_r(xs, ys):
    return compute_correlation(xs, ys)["r"]


def _thin_distance_points(points, limit=300):
    ordered = sorted(points, key=lambda p: (p[0], p[2] if len(p) > 2 and p[2] is not None else 0.0))
    if len(ordered) <= limit:
        return ordered
    step = math.ceil(len(ordered) / (limit / 3))
    selected = {0, len(ordered) - 1}
    for start in range(0, len(ordered), step):
        idxs = range(start, min(start + step, len(ordered)))
        selected.add(min(idxs, key=lambda i: ordered[i][1]))
        selected.add(max(idxs, key=lambda i: ordered[i][1]))
    return [ordered[i] for i in sorted(selected)]


def _choose_bin_width_m(max_dist):
    if max_dist <= 80:
        return 10.0
    if max_dist <= 200:
        return 25.0
    if max_dist <= 500:
        return 50.0
    return 100.0


def _distance_bins(rows, metric_keys):
    if not rows:
        return []
    width = _choose_bin_width_m(max(r["d2d"] for r in rows))
    grouped = defaultdict(list)
    for r in rows:
        grouped[int(r["d2d"] // width)].append(r)
    bins = []
    for idx in sorted(grouped):
        brows = grouped[idx]
        min_m = round(idx * width, 1)
        max_m = round((idx + 1) * width, 1)
        entry = {
            "label": f"{int(min_m)}–{int(max_m)} m",
            "min_m": min_m,
            "max_m": max_m,
            "center_m": round((min_m + max_m) / 2.0, 1),
            "count": len(brows),
        }
        for key in metric_keys:
            vals = [r[key] for r in brows if r.get(key) is not None]
            entry[f"{key}_mean"] = round(mean(vals), 2) if vals else None
        bins.append(entry)
    return bins


def summarize_distance_analysis(records, telemetry, zones, spatial, time_of, *, precomputed=None):
    """Build Hop 2 (UGV-UAV GNSS) & Hop 1 (Node manual pin/GNSS vs UGV GNSS) distance-vs-metric datasets."""
    if precomputed is not None:
        ugv_timeline = [tuple(x) for x in (precomputed.get("ugv_timeline") or ())]
        sik_rf_timeline = [tuple(x) for x in (precomputed.get("sik_rf_timeline") or ())]
        ack_recs = precomputed.get("ack_recs") or []
        uav_rx_recs = precomputed.get("uav_rx_recs") or []
    else:
        # Build chronological UGV GNSS + ATI7/SiK RF timelines and Hop 2 candidates in one pass.
        ugv_timeline = []
        sik_rf_timeline = []
        ack_recs = []
        uav_rx_recs = []
        for r in records:
            rtype = r.get("record_type")
            t = time_of(r)
            if t is not None:
                ug = r.get("ugv_gnss") if isinstance(r.get("ugv_gnss"), dict) else (
                    r.get("gnss") if rtype in {"ugv_gps", "ugv_status", "ugv_telemetry"} else None
                )
                if _valid_gnss(ug):
                    ugv_timeline.append((t, ug["lat"], ug["lon"], number(ug.get("alt_m"))))
                if rtype in {"sik_status", "sik_tx"}:
                    ugv_r = number(r.get("sik_rssi_dbm"))
                    uav_r = number(r.get("sik_rem_rssi_dbm"))
                    snr_v = number(r.get("sik_snr_db"))
                    if ugv_r is not None or uav_r is not None or snr_v is not None:
                        sik_rf_timeline.append((t, ugv_r, uav_r, snr_v))
            if rtype == "uav_ack":
                ack_recs.append(r)
            elif (rtype == "sik_rx" and r.get("status") in VALID) or rtype == "uav_status":
                uav_rx_recs.append(r)
        ugv_timeline.sort(key=lambda item: item[0])
        sik_rf_timeline.sort(key=lambda item: item[0])
    ugv_times = [item[0] for item in ugv_timeline]

    manual_pins = (spatial or {}).get("manual_pins") or {}
    manual_ugv_pin = manual_pins.get("ugv_1") or next(
        (v for k, v in manual_pins.items() if k.startswith("ugv_")),
        None,
    )

    def match_ugv_pos(t, max_dt=5.0):
        if ugv_times and t is not None:
            pos = bisect_left(ugv_times, t)
            candidates = []
            if pos < len(ugv_timeline):
                candidates.append(ugv_timeline[pos])
            if pos > 0:
                candidates.append(ugv_timeline[pos - 1])
            best = min(candidates, key=lambda c: abs(c[0] - t))
            if abs(best[0] - t) <= max_dt:
                return best[1], best[2], best[3], "GNSS_TO_GNSS"
        if manual_ugv_pin is not None:
            return manual_ugv_pin["lat"], manual_ugv_pin["lon"], None, "GNSS_TO_MANUAL_UGV_PIN"
        return None

    sik_rf_times = [item[0] for item in sik_rf_timeline]

    def match_sik_rf(t, max_dt=16.0):
        if not sik_rf_times or t is None:
            return None, None, None
        pos = bisect_left(sik_rf_times, t)
        candidates = []
        if pos < len(sik_rf_timeline):
            candidates.append(sik_rf_timeline[pos])
        if pos > 0:
            candidates.append(sik_rf_timeline[pos - 1])
        best = min(candidates, key=lambda c: abs(c[0] - t))
        if abs(best[0] - t) <= max_dt:
            return best[1], best[2], best[3]
        return None, None, None

    # Hop 2 (UGV <-> UAV SiK 433 MHz): prefer uav_ack on UGV logs, else UAV sik_rx/uav_status.
    hop2_source = uav_rx_recs if uav_rx_recs else ack_recs
    hop2_rows = []
    for r in hop2_source:
        t = time_of(r)
        d2d = number(r.get("distance_2d_m"))
        d3d = number(r.get("distance_3d_m"))
        basis = None
        if d2d is not None and d2d >= 0:
            basis = str(r.get("ugv_pos_source") or "GNSS_TO_GNSS")
        else:
            ug = r.get("gnss")
            if _valid_gnss(ug):
                matched = match_ugv_pos(t)
                if matched is not None:
                    d2d = round(haversine_m(ug["lat"], ug["lon"], matched[0], matched[1]), 2)
                    basis = matched[3]
                    uav_alt, ugv_alt, uav_rel = number(ug.get("alt_m")), matched[2], number(ug.get("relative_alt_m"))
                    if uav_alt is not None and ugv_alt is not None:
                        d3d = round(math.hypot(d2d, uav_alt - ugv_alt), 2)
                    elif uav_rel is not None:
                        d3d = round(math.hypot(d2d, uav_rel), 2)
        if d2d is None or d2d < 0:
            continue
        is_uav_rx = r.get("record_type") in {"sik_rx", "uav_status"}
        ugv_r = number(r.get("sik_ugv_rssi_dbm")) if is_uav_rx else number(r.get("sik_rssi_dbm"))
        uav_r = number(r.get("sik_rssi_dbm")) if is_uav_rx else number(r.get("sik_rem_rssi_dbm"))
        snr_v = number(r.get("sik_snr_db"))
        if ugv_r is None and uav_r is None and snr_v is None:
            ugv_r, uav_r, snr_v = match_sik_rf(t)
        owd_v = number(r.get("owd_ms"))
        if owd_v is not None and not (0.0 <= owd_v <= 10000.0):
            owd_v = None
        hop2_rows.append({
            "d2d": d2d,
            "d3d": d3d if (d3d is not None and d3d >= 0) else None,
            "t": t,
            "basis": basis or "GNSS_TO_GNSS",
            "ugv_rssi": ugv_r,
            "uav_rssi": uav_r,
            "snr": snr_v,
            "pdr": number(r.get("pdr_est_pct")),
            "throughput": number(r.get("throughput_bps")),
            "owd": owd_v,
        })

    hop2_metrics = ("ugv_rssi", "uav_rssi", "snr", "pdr", "throughput", "owd")
    hop2_bins = _distance_bins(hop2_rows, hop2_metrics)
    hop2_series = {
        k: _thin_distance_points([[r["d2d"], r[k], r["t"]] for r in hop2_rows if r.get(k) is not None])
        for k in hop2_metrics
    }
    hop2_trend = {
        k: [[b["center_m"], b[f"{k}_mean"]] for b in hop2_bins if b.get(f"{k}_mean") is not None]
        for k in hop2_metrics
    }
    hop2_corr_details = {
        k: compute_correlation(
            [r["d2d"] for r in hop2_rows if r.get(k) is not None],
            [r[k] for r in hop2_rows if r.get(k) is not None],
        )
        for k in hop2_metrics
    }
    hop2_corr = {k: hop2_corr_details[k]["r"] for k in hop2_metrics}
    hop2_out = {
        "has_data": bool(hop2_rows),
        "count": len(hop2_rows),
        "distance_stats": statistics([r["d2d"] for r in hop2_rows]),
        "distance_3d_stats": statistics([r["d3d"] for r in hop2_rows if r.get("d3d") is not None]),
        "distance_sources": sorted({r["basis"] for r in hop2_rows}),
        "bins": hop2_bins,
        "series": hop2_series,
        "trend": hop2_trend,
        "correlations": hop2_corr,
        "correlation_details": hop2_corr_details,
    }

    # Hop 1 (WSN Nodes 1/2/3 <-> UGV): pair Node manual pin (USER PROVIDED) or Node GNSS with UGV GNSS timeline.
    spatial_nodes = {n["node_id"]: n for n in ((spatial or {}).get("nodes") or []) if n.get("node_id") in NODE_NAMES}
    if precomputed is not None:
        raw_wifi = precomputed.get("wifi_samples") or {}
        wifi_samples = defaultdict(list, {int(k): [tuple(p) for p in v] for k, v in raw_wifi.items()})
        raw_udp = precomputed.get("udp_samples") or {}
        udp_samples = defaultdict(list, {int(k): [tuple(p) for p in v] for k, v in raw_udp.items()})
    else:
        wifi_samples = defaultdict(list)  # nid -> [(t, rssi)]
        for z in zones:
            t = time_of(z)
            if t is None or z.get("wifi_monitor_ok") is not True:
                continue
            for node_entry in z.get("nodes", []):
                nid = node_entry.get("node_id")
                if nid in NODE_NAMES and node_entry.get("rssi_valid") is True and number(node_entry.get("rssi_dbm")) is not None:
                    wifi_samples[nid].append((t, number(node_entry.get("rssi_dbm"))))
        udp_samples = defaultdict(list)  # nid -> [(t, pdr, thr, rssi_fallback)]
        for r in telemetry:
            nid = r.get("node_id")
            t = time_of(r)
            if nid not in NODE_NAMES or t is None or r.get("status") not in {"ACCEPTED", "OUT_OF_ORDER"}:
                continue
            udp_samples[nid].append((
                t,
                number(r.get("pdr_est_pct")),
                number(r.get("throughput_bps")),
                number(r.get("rssi_dbm")) if r.get("rssi_valid") is True else None,
            ))

    hop1_by_node = {}
    hop1_all_rows = []
    pinned_nodes = []
    unpinned_nodes = []
    for nid, nname in NODE_NAMES.items():
        snode = spatial_nodes.get(nid) or {}
        pin = manual_pins.get(f"node_{nid}")
        if snode.get("has_gnss") and snode.get("gnss"):
            npos, pos_src = snode["gnss"], "NODE_GNSS"
        elif pin:
            npos, pos_src = pin, "USER PROVIDED"
        else:
            npos, pos_src = None, None
        if npos is None:
            unpinned_nodes.append(nid)
            hop1_by_node[str(nid)] = {
                "node_id": nid, "node_name": nname, "position_source": None,
                "has_data": False, "count": 0, "bins": [], "series": {}, "trend": {},
                "correlations": {}, "distance_stats": statistics([]),
            }
            continue
        pinned_nodes.append(nid)
        n_rows = []
        rssi_pts = wifi_samples[nid] or [(t, rf) for (t, _, _, rf) in udp_samples[nid] if rf is not None]
        # Nearest UDP sample (<= 2 s) supplies running PDR/Throughput alongside RSSI when available.
        udp_list = sorted(udp_samples[nid], key=lambda item: item[0])
        udp_times = [item[0] for item in udp_list]
        for t, rssi_val in rssi_pts:
            matched = match_ugv_pos(t)
            if matched is None:
                continue
            d2d = round(haversine_m(npos["lat"], npos["lon"], matched[0], matched[1]), 2)
            pdr_v, thr_v = None, None
            if udp_times:
                pos = bisect_left(udp_times, t)
                cands = []
                if pos < len(udp_list):
                    cands.append(udp_list[pos])
                if pos > 0:
                    cands.append(udp_list[pos - 1])
                best_u = min(cands, key=lambda c: abs(c[0] - t))
                if abs(best_u[0] - t) <= 2.5:
                    pdr_v, thr_v = best_u[1], best_u[2]
            row = {"d2d": d2d, "t": t, "node_id": nid, "node_name": nname, "rssi": rssi_val, "pdr": pdr_v, "throughput": thr_v}
            n_rows.append(row)
            hop1_all_rows.append(row)
        # Include any UDP records when wifi_status lacked coverage at that timestamp.
        if not wifi_samples[nid] and not n_rows:
            for t, pdr_v, thr_v, rf in udp_list:
                matched = match_ugv_pos(t)
                if matched is None:
                    continue
                d2d = round(haversine_m(npos["lat"], npos["lon"], matched[0], matched[1]), 2)
                row = {"d2d": d2d, "t": t, "node_id": nid, "node_name": nname, "rssi": rf, "pdr": pdr_v, "throughput": thr_v}
                n_rows.append(row)
                hop1_all_rows.append(row)

        n_bins = _distance_bins(n_rows, ("rssi", "pdr", "throughput"))
        n_corr_details = {
            k: compute_correlation(
                [r["d2d"] for r in n_rows if r.get(k) is not None],
                [r[k] for r in n_rows if r.get(k) is not None],
            )
            for k in ("rssi", "pdr", "throughput")
        }
        hop1_by_node[str(nid)] = {
            "node_id": nid,
            "node_name": nname,
            "position_source": pos_src,
            "has_data": bool(n_rows),
            "count": len(n_rows),
            "distance_stats": statistics([r["d2d"] for r in n_rows]),
            "bins": n_bins,
            "series": {
                k: _thin_distance_points([[r["d2d"], r[k], r["t"]] for r in n_rows if r.get(k) is not None], limit=200)
                for k in ("rssi", "pdr", "throughput")
            },
            "trend": {
                k: [[b["center_m"], b[f"{k}_mean"]] for b in n_bins if b.get(f"{k}_mean") is not None]
                for k in ("rssi", "pdr", "throughput")
            },
            "correlations": {k: n_corr_details[k]["r"] for k in ("rssi", "pdr", "throughput")},
            "correlation_details": n_corr_details,
        }

    hop1_bins = _distance_bins(hop1_all_rows, ("rssi", "pdr", "throughput"))
    hop1_corr_details = {
        k: compute_correlation(
            [r["d2d"] for r in hop1_all_rows if r.get(k) is not None],
            [r[k] for r in hop1_all_rows if r.get(k) is not None],
        )
        for k in ("rssi", "pdr", "throughput")
    }
    hop1_out = {
        "has_data": bool(hop1_all_rows),
        "count": len(hop1_all_rows),
        "has_ugv_positions": bool(ugv_timeline or manual_ugv_pin is not None),
        "pinned_nodes": pinned_nodes,
        "unpinned_nodes": unpinned_nodes,
        "by_node": hop1_by_node,
        "bins": hop1_bins,
        "distance_stats": statistics([r["d2d"] for r in hop1_all_rows]),
        "correlations": {k: hop1_corr_details[k]["r"] for k in ("rssi", "pdr", "throughput")},
        "correlation_details": hop1_corr_details,
        "owd_note": "NOT MEASURED (Node WSN belum memakai GPS UTC)",
    }
    return {"hop2": hop2_out, "hop1": hop1_out}


def segment_series(points, gap_seconds=5):
    """Mark real source gaps before thinning; display point spacing is not a gap."""
    segment, previous = 0, None
    result = []
    append = result.append
    for point in points:
        n = len(point)
        c0 = point[2] if n > 2 else None
        c1 = point[3] if n > 3 else None
        p0, p1 = point[0], point[1]
        valid = number(p0) is not None and number(p1) is not None
        if previous is None:
            segment += 1
        else:
            prev_t, prev_v, prev_c0, prev_c1 = previous
            if (valid != (prev_v is not None) or c0 != prev_c0 or c1 != prev_c1
                    or (valid and prev_v is not None and (p0 < prev_t or p0 - prev_t > gap_seconds))):
                segment += 1
        append([p0, p1, c0, c1, segment])
        previous = (p0, p1 if valid else None, c0, c1)
    return result


def thin(points, limit=600):
    n_pts = len(points)
    if n_pts <= limit:
        return points
    # Preserve first/last, extrema and null boundaries. Statistics use full data.
    step = math.ceil(n_pts / (limit / 3))
    selected = {0, n_pts - 1}
    for start in range(0, n_pts, step):
        end = min(start + step, n_pts)
        min_i = max_i = -1
        min_v = max_v = None
        for i in range(start, end):
            pt = points[i]
            v = number(pt[1])
            if v is not None:
                if min_i < 0 or v < min_v:
                    min_i, min_v = i, v
                if max_i < 0 or v > max_v:
                    max_i, max_v = i, v
            if i:
                prev = points[i - 1]
                if (pt[1] is None) != (prev[1] is None):
                    selected.add(i - 1)
                    selected.add(i)
                if len(pt) == 5 and len(prev) == 5:
                    if pt[2] != prev[2] or pt[3] != prev[3] or pt[4] != prev[4]:
                        selected.add(i - 1)
                        selected.add(i)
                elif pt[2:] != prev[2:]:
                    selected.add(i - 1)
                    selected.add(i)
        if min_i >= 0:
            selected.add(min_i)
            selected.add(max_i)
    return [points[i] for i in sorted(selected)]


def _clean_gps_source(raw):
    text = str(raw or "").strip()
    if not text or text.upper() in {"AUTO", "NONE", "UNKNOWN"}:
        return None
    return text


def summarize_hardware(records, storage, spatial, *, gps_pre=None, storage_pre=None):
    if storage_pre is not None:
        latest_sd = storage_pre.get("latest")
        queue_dropped_max = storage_pre.get("queue_dropped_max")
        write_errors_max = storage_pre.get("write_errors_max")
    else:
        latest_sd = storage[-1] if storage else None
        queue_dropped_max = max((number(r.get("sd_queue_dropped")) for r in storage if number(r.get("sd_queue_dropped")) is not None), default=None)
        write_errors_max = max((number(r.get("sd_write_errors")) for r in storage if number(r.get("sd_write_errors")) is not None), default=None)
    if latest_sd is None:
        microsd = {
            "state": "NOT_MEASURED", "detected": None, "label": "NOT MEASURED", "short_label": "N/A",
            "detail": "No sd_status record",
            "sd_ready": None, "storage_mode": None, "queue_dropped_max": None, "write_errors_max": None,
            "pins": "CS10 / SCK12 / MISO13 / MOSI11",
        }
    elif latest_sd.get("sd_ready") is True and (write_errors_max or 0) == 0:
        microsd = {
            "state": "CONNECTED", "detected": True, "label": "Mounted", "short_label": "Mounted",
            "detail": f"{latest_sd.get('storage_mode') or 'FULL_LOG'} · SPI GPIO10–13",
            "sd_ready": True, "storage_mode": latest_sd.get("storage_mode"),
            "queue_dropped_max": queue_dropped_max, "write_errors_max": write_errors_max,
            "pins": "CS10 / SCK12 / MISO13 / MOSI11",
        }
    elif latest_sd.get("sd_ready") is True:
        microsd = {
            "state": "ERROR", "detected": True, "label": "Write Error", "short_label": "Write Err",
            "detail": f"{int(write_errors_max)} write errors · SPI GPIO10–13",
            "sd_ready": True, "storage_mode": latest_sd.get("storage_mode"),
            "queue_dropped_max": queue_dropped_max, "write_errors_max": write_errors_max,
            "pins": "CS10 / SCK12 / MISO13 / MOSI11",
        }
    else:
        microsd = {
            "state": "NOT_DETECTED", "detected": False, "label": "Not Detected", "short_label": "Not Detected",
            "detail": "Mount failed · check SD card / SPI GPIO10–13",
            "sd_ready": False, "storage_mode": latest_sd.get("storage_mode"),
            "queue_dropped_max": queue_dropped_max, "write_errors_max": write_errors_max,
            "pins": "CS10 / SCK12 / MISO13 / MOSI11",
        }

    if gps_pre is not None:
        if gps_pre:
            latest_gps = gps_pre.get("latest_gps")
            rx_bytes = gps_pre.get("rx_bytes")
            nmea_ok = gps_pre.get("nmea_ok")
            ubx_ok = gps_pre.get("ubx_ok")
            checksum_err = gps_pre.get("checksum_err")
        else:
            latest_gps, rx_bytes, nmea_ok, ubx_ok, checksum_err = None, None, None, None, None
    else:
        gps_recs = [r for r in records if r.get("record_type") == "ugv_gps"]
        if gps_recs:
            latest_boot = gps_recs[-1].get("ugv_boot_id")
            boot_recs = [r for r in gps_recs if r.get("ugv_boot_id") == latest_boot] if latest_boot else gps_recs
            latest_gps = boot_recs[-1]
            latest_baud = latest_gps.get("gps_baud")
            active_recs = []
            for r in reversed(boot_recs):
                if latest_baud is not None and r.get("gps_baud") != latest_baud:
                    break
                active_recs.append(r)
            active_recs.reverse()
            rx_vals = [int(number(r.get("gps_rx_bytes"))) for r in active_recs if number(r.get("gps_rx_bytes")) is not None]
            nmea_vals = [int(number(r.get("gps_nmea_ok"))) for r in active_recs if number(r.get("gps_nmea_ok")) is not None]
            ubx_vals = [int(number(r.get("gps_ubx_ok"))) for r in active_recs if number(r.get("gps_ubx_ok")) is not None]
            err_vals = [int(number(r.get("gps_checksum_err"))) for r in active_recs if number(r.get("gps_checksum_err")) is not None]
            rx_bytes = max(rx_vals) if rx_vals else None
            nmea_ok = max(nmea_vals) if nmea_vals else None
            ubx_ok = max(ubx_vals) if ubx_vals else None
            checksum_err = max(err_vals) if err_vals else None
        else:
            latest_gps, rx_bytes, nmea_ok, ubx_ok, checksum_err = None, None, None, None, None

    ugv_spatial = (spatial.get("ugvs") or [{}])[0]
    ugv_gnss = ugv_spatial.get("gnss") or {}
    baud = latest_gps.get("gps_baud") if latest_gps else None
    baud_mode = latest_gps.get("gps_baud_mode") if latest_gps else None
    baud_locked = latest_gps.get("gps_baud_locked") if latest_gps else None
    baud_scanning = bool(latest_gps.get("gps_baud_scanning")) if latest_gps else False
    protocol = latest_gps.get("gps_protocol") if latest_gps else None
    rx_gpio = latest_gps.get("gps_rx_gpio") if latest_gps else None
    tx_gpio = latest_gps.get("gps_tx_gpio") if latest_gps else None
    raw_source = _clean_gps_source((latest_gps.get("position_source") if latest_gps else None) or ugv_gnss.get("position_source"))
    valid_frames = (nmea_ok or 0) + (ubx_ok or 0)
    baud_num = int(number(baud)) if number(baud) is not None else None
    baud_suffix = f" · {baud_num} baud" if baud_num is not None else ""

    def _frames_label(nmea_cnt, ubx_cnt):
        n_ok, u_ok = (nmea_cnt or 0), (ubx_cnt or 0)
        if n_ok > 0 and u_ok > 0:
            return f"{n_ok} NMEA / {u_ok} UBX"
        if u_ok > 0:
            return f"{u_ok} UBX"
        return f"{n_ok} NMEA"

    if latest_gps is None and not ugv_spatial.get("has_gnss"):
        ugv_gps = {
            "state": "NOT_MEASURED", "detected": None, "label": "NOT MEASURED", "short_label": "N/A",
            "detail": "No ugv_gps record",
            "source": None, "baud": baud, "baud_mode": baud_mode, "baud_locked": baud_locked, "baud_scanning": False,
            "protocol": protocol, "rx_gpio": rx_gpio, "tx_gpio": tx_gpio,
            "rx_bytes": None, "nmea_ok": None, "ubx_ok": None, "checksum_err": None,
            "fix_valid": None, "fix_type": None, "satellites_used": None,
        }
    elif (latest_gps and latest_gps.get("fix_valid") is True) or ugv_spatial.get("has_gnss"):
        fix_type = (latest_gps or {}).get("fix_type") or ugv_gnss.get("fix_type") or "GPS_FIX"
        sats = (latest_gps or {}).get("satellites_used") if (latest_gps and latest_gps.get("satellites_used") is not None) else ugv_gnss.get("satellites_used")
        src_prefix = f"{raw_source} · " if raw_source else ""
        uart_text = (
            f"{src_prefix}{rx_bytes} B · {_frames_label(nmea_ok, ubx_ok)}{baud_suffix}"
            if rx_bytes is not None and valid_frames > 0
            else (f"{raw_source} · GNSS active" if raw_source else "GNSS active")
        )
        ugv_gps = {
            "state": "FIX", "detected": True,
            "label": f"{fix_type} Fix{f' ({int(sats)} sat)' if sats is not None else ''}",
            "short_label": f"{fix_type} Fix",
            "detail": uart_text,
            "source": raw_source, "baud": baud, "baud_mode": baud_mode, "baud_locked": baud_locked, "baud_scanning": False,
            "protocol": protocol, "rx_gpio": rx_gpio, "tx_gpio": tx_gpio,
            "rx_bytes": rx_bytes, "nmea_ok": nmea_ok, "ubx_ok": ubx_ok, "checksum_err": checksum_err,
            "fix_valid": True, "fix_type": fix_type, "satellites_used": sats,
        }
    elif rx_bytes is not None and rx_bytes > 0 and valid_frames > 0:
        src_prefix = f"{raw_source} · " if raw_source else ""
        ugv_gps = {
            "state": "SEARCHING", "detected": True,
            "label": "Searching Fix", "short_label": "Searching",
            "detail": f"{src_prefix}{rx_bytes} B · {_frames_label(nmea_ok, ubx_ok)}{baud_suffix}",
            "source": raw_source, "baud": baud, "baud_mode": baud_mode, "baud_locked": baud_locked, "baud_scanning": False,
            "protocol": protocol, "rx_gpio": rx_gpio, "tx_gpio": tx_gpio,
            "rx_bytes": rx_bytes, "nmea_ok": nmea_ok, "ubx_ok": ubx_ok, "checksum_err": checksum_err,
            "fix_valid": False, "fix_type": latest_gps.get("fix_type") or "NO_FIX", "satellites_used": latest_gps.get("satellites_used"),
        }
    elif baud_scanning and valid_frames == 0:
        ugv_gps = {
            "state": "SCANNING", "detected": bool(rx_bytes and rx_bytes > 0),
            "label": "Auto-Baud Scan", "short_label": "Scanning",
            "detail": f"Scanning {baud_num or 9600} baud · {rx_bytes or 0} B RX · 0 valid",
            "source": raw_source, "baud": baud, "baud_mode": baud_mode or "AUTO", "baud_locked": False, "baud_scanning": True,
            "protocol": protocol, "rx_gpio": rx_gpio, "tx_gpio": tx_gpio,
            "rx_bytes": rx_bytes or 0, "nmea_ok": nmea_ok or 0, "ubx_ok": ubx_ok or 0, "checksum_err": checksum_err,
            "fix_valid": False, "fix_type": latest_gps.get("fix_type") or "NO_FIX", "satellites_used": latest_gps.get("satellites_used"),
        }
    elif rx_bytes is not None and rx_bytes > 0:
        invalid_hint = (
            f"{rx_bytes} B RX · 0 valid ({baud_num or 9600} baud · cek TX/RX, 5V, atau GPS_BAUD)"
            if rx_bytes < 16
            else f"{rx_bytes} B RX · 0 NMEA/UBX ({baud_num or 9600} baud · coba GPS_SCAN / GPS_BAUD)"
        )
        ugv_gps = {
            "state": "UART_INVALID", "detected": True,
            "label": "UART Invalid", "short_label": "Baud Err",
            "detail": invalid_hint,
            "source": raw_source, "baud": baud, "baud_mode": baud_mode, "baud_locked": False, "baud_scanning": False,
            "protocol": protocol, "rx_gpio": rx_gpio, "tx_gpio": tx_gpio,
            "rx_bytes": rx_bytes, "nmea_ok": nmea_ok or 0, "ubx_ok": ubx_ok or 0, "checksum_err": checksum_err,
            "fix_valid": False, "fix_type": latest_gps.get("fix_type") or "NO_FIX", "satellites_used": latest_gps.get("satellites_used"),
        }
    else:
        ugv_gps = {
            "state": "NOT_DETECTED", "detected": False,
            "label": "Not Detected", "short_label": "Not Detected",
            "detail": f"0 B · UART2 RX{rx_gpio if rx_gpio is not None else 16}/TX{tx_gpio if tx_gpio is not None else 15}{baud_suffix}",
            "source": None, "baud": baud, "baud_mode": baud_mode, "baud_locked": False, "baud_scanning": False,
            "protocol": protocol, "rx_gpio": rx_gpio, "tx_gpio": tx_gpio,
            "rx_bytes": rx_bytes if rx_bytes is not None else 0, "nmea_ok": nmea_ok or 0, "ubx_ok": ubx_ok or 0, "checksum_err": checksum_err or 0,
            "fix_valid": False, "fix_type": latest_gps.get("fix_type") or "NO_FIX", "satellites_used": latest_gps.get("satellites_used"),
        }
    return {"microsd": microsd, "ugv_gps": ugv_gps}


def _build_wifi_rssi_pdr_summary(points, *, min_expected_used=1, session_count=1):
    """Aggregate Wi-Fi RSSI vs PDR scatter points, 5 dBm binned trend, and correlation stats."""
    by_node = {str(nid): [] for nid in NODE_NAMES}
    for pt in points:
        nid = str(pt.get("node_id") or "")
        if nid in by_node:
            by_node[nid].append(pt)

    xs = [pt["rssi_med_dbm"] for pt in points]
    ys = [pt["pdr_pct"] for pt in points]
    overall_corr = compute_correlation(xs, ys)
    per_node_corr = {
        str(nid): compute_correlation(
            [pt["rssi_med_dbm"] for pt in by_node[str(nid)]],
            [pt["pdr_pct"] for pt in by_node[str(nid)]],
        )
        for nid in NODE_NAMES
    }

    grouped_bins = defaultdict(list)
    for pt in points:
        b_idx = int(math.floor(pt["rssi_med_dbm"] / 5.0))
        grouped_bins[b_idx].append(pt["pdr_pct"])
    bins = []
    trend = []
    for b_idx in sorted(grouped_bins):
        vals = grouped_bins[b_idx]
        min_dbm = b_idx * 5.0
        max_dbm = min_dbm + 5.0
        center = round(min_dbm + 2.5, 1)
        p_mean = round(mean(vals), 2)
        p_sd = round(pstdev(vals), 2) if len(vals) > 1 else 0.0
        bins.append({
            "label": f"{int(min_dbm)} s.d. {int(max_dbm)} dBm",
            "min_dbm": min_dbm,
            "max_dbm": max_dbm,
            "center_dbm": center,
            "count": len(vals),
            "pdr_mean": p_mean,
            "pdr_sd": p_sd,
        })
        trend.append([center, p_mean])

    return {
        "has_data": bool(points),
        "point_count": len(points),
        "session_count": session_count,
        "min_expected_used": min_expected_used,
        "points": points,
        "by_node": by_node,
        "bins": bins,
        "trend": trend,
        "correlation": overall_corr,
        "per_node_correlation": per_node_corr,
        "thresholds": {"usable_dbm": -80.0, "cliff_dbm": -88.0},
    }


def _session_wifi_rssi_pdr(session, qos, rssi):
    points = []
    for q in qos or ():
        nid = q.get("node_id")
        pdr_val = number((q.get("pdr") or {}).get("value"))
        if nid not in NODE_NAMES or pdr_val is None:
            continue
        r_stats = (rssi.get(nid) or {}).get("statistics") or {}
        r_med = number(r_stats.get("median"))
        r_mean = number(r_stats.get("mean"))
        if r_med is None:
            continue
        points.append({
            "session_id": session.get("id"),
            "session_name": session.get("name"),
            "node_id": nid,
            "node_name": NODE_NAMES[nid],
            "ugv_boot_id": q.get("run") or "UNKNOWN",
            "boot_id": q.get("boot_id") or "UNKNOWN",
            "unique_rx": q.get("unique") or 0,
            "expected_tx": q.get("expected") or 0,
            "pdr_pct": round(pdr_val, 2),
            "rssi_med_dbm": round(r_med, 1),
            "rssi_mean_dbm": round(r_mean, 1) if r_mean is not None else round(r_med, 1),
            "iat_med_ms": round(number((q.get("iat") or {}).get("median")), 1) if number((q.get("iat") or {}).get("median")) is not None else None,
        })
    return _build_wifi_rssi_pdr_summary(points, min_expected_used=1, session_count=1)


def summarize_wifi_rssi_pdr_corpus(store, min_expected=15):
    """Aggregate Wi-Fi RSSI vs PDR across all indexed sessions for correlation analysis."""
    sessions = store.sessions()
    raw_points = []
    sessions_with_data = set()

    for sess in sessions:
        sid = sess["id"]
        groups = defaultdict(lambda: {"seqs": set(), "rssis": [], "iats": []})
        wifi_run_rssis = defaultdict(list)  # (ugv_boot_id, node_id) -> [rssi]
        wifi_node_rssis = defaultdict(list)  # node_id -> [rssi]

        for r in store.iter_data(sid):
            rt = r.get("record_type")
            if rt == "udp_rx":
                nid = r.get("node_id")
                if nid not in NODE_NAMES:
                    continue
                ugv_boot = r.get("ugv_boot_id") or "UNKNOWN"
                boot = r.get("boot_id") or "UNKNOWN"
                g = groups[(ugv_boot, nid, boot)]
                seq = number(r.get("seq"))
                if r.get("status") in {"ACCEPTED", "OUT_OF_ORDER"} and seq is not None and seq > 0:
                    g["seqs"].add(int(seq))
                rv = number(r.get("rssi_dbm"))
                if rv is not None and (r.get("rssi_valid") is True or (-120.0 <= rv <= 0.0)):
                    g["rssis"].append(rv)
                iv = number(r.get("logger_iat_ms"))
                if iv is not None and iv >= 0:
                    g["iats"].append(iv)
            elif rt == "wifi_status" and r.get("wifi_monitor_ok") is True:
                ugv_boot = r.get("ugv_boot_id") or "UNKNOWN"
                for node_entry in r.get("nodes", []):
                    nid = node_entry.get("node_id")
                    rv = number(node_entry.get("rssi_dbm"))
                    if nid in NODE_NAMES and node_entry.get("rssi_valid") is True and rv is not None:
                        wifi_run_rssis[(ugv_boot, nid)].append(rv)
                        wifi_node_rssis[nid].append(rv)

        for (ugv_boot, nid, boot), g in sorted(groups.items()):
            seqs = g["seqs"]
            if not seqs:
                continue
            exp_tx = max(seqs) - min(seqs) + 1
            if exp_tx <= 0:
                continue
            unique_rx = len(seqs)
            pdr_pct = round(unique_rx * 100.0 / exp_tx, 2)
            rssis = g["rssis"] or wifi_run_rssis.get((ugv_boot, nid)) or wifi_node_rssis.get(nid) or []
            if not rssis:
                continue
            sessions_with_data.add(sid)
            raw_points.append({
                "session_id": sid,
                "session_name": sess.get("name"),
                "captured_at": sess.get("captured_at"),
                "node_id": nid,
                "node_name": NODE_NAMES[nid],
                "ugv_boot_id": ugv_boot,
                "boot_id": boot,
                "unique_rx": unique_rx,
                "expected_tx": exp_tx,
                "pdr_pct": pdr_pct,
                "rssi_med_dbm": round(median(rssis), 1),
                "rssi_mean_dbm": round(mean(rssis), 1),
                "iat_med_ms": round(median(g["iats"]), 1) if g["iats"] else None,
            })

    filtered = [pt for pt in raw_points if pt["expected_tx"] >= min_expected]
    used_min = min_expected
    if not filtered and raw_points:
        filtered = [pt for pt in raw_points if pt["expected_tx"] >= 5]
        used_min = 5 if filtered else 1
        if not filtered:
            filtered = list(raw_points)
    return _build_wifi_rssi_pdr_summary(
        filtered,
        min_expected_used=used_min,
        session_count=len({pt["session_id"] for pt in filtered}) if filtered else len(sessions_with_data),
    )


def _record_time(record):
    uptime = number(record.get("rx_uptime_ms"))
    if uptime is not None:
        return uptime / 1000
    return number(record.get("logger_elapsed_s"))


def _build_summary_output(
    *, session, all_runs, filters, files, issues, overview_packets, udp_telemetry,
    logical_records, observed_nodes, source_role, unique, total_expected,
    wsn_thr, total_duration, counts, transitions_count, qos, sik, rssi, features,
    zone_series, occupancy, unknown_duration, transitions, current_zone,
    states, states_run, spatial, distance_analysis, hardware, storage, snapshots,
    has_zones, has_uav, storage_pre=None,
):
    if spatial.get("ugvs"):
        ug = spatial["ugvs"][0]
        ug["gps_state"] = hardware["ugv_gps"]["state"]
        ug["gps_detected"] = hardware["ugv_gps"]["detected"]
        ug["gps_label"] = hardware["ugv_gps"]["label"]
        ug["gps_source"] = hardware["ugv_gps"]["source"]
        ug["gps_rx_bytes"] = hardware["ugv_gps"]["rx_bytes"]
        ug["gps_nmea_ok"] = hardware["ugv_gps"]["nmea_ok"]
        ug["gps_ubx_ok"] = hardware["ugv_gps"]["ubx_ok"]
        ug["gps_baud"] = hardware["ugv_gps"]["baud"]
        ug["gps_baud_mode"] = hardware["ugv_gps"]["baud_mode"]
        ug["gps_protocol"] = hardware["ugv_gps"]["protocol"]
        ug["gps_rx_gpio"] = hardware["ugv_gps"]["rx_gpio"]
        ug["gps_tx_gpio"] = hardware["ugv_gps"]["tx_gpio"]
    if storage_pre is not None:
        storage_block = {
            "latest": storage_pre["latest"],
            "queue_dropped_max": storage_pre["queue_dropped_max"],
            "write_errors_max": storage_pre["write_errors_max"],
            "samples": storage_pre["samples"],
            "reconciliation": "MICROSD SOURCE NOT IMPORTED" if not any(f["name"].startswith("telemetry_") and f["name"].endswith(".jsonl") for f in files) else "NOT COMPARABLE — inspect source identities",
        }
        has_storage = True
    else:
        storage_block = {
            "latest": storage[-1] if storage else None,
            "queue_dropped_max": max((number(r.get("sd_queue_dropped")) for r in storage if number(r.get("sd_queue_dropped")) is not None), default=None),
            "write_errors_max": max((number(r.get("sd_write_errors")) for r in storage if number(r.get("sd_write_errors")) is not None), default=None),
            "samples": [[_record_time(r), r.get("sd_queue_dropped"), r.get("sd_write_errors"), r.get("ugv_boot_id")] for r in storage],
            "reconciliation": "MICROSD SOURCE NOT IMPORTED" if not any(f["name"].startswith("telemetry_") and f["name"].endswith(".jsonl") for f in files) else "NOT COMPARABLE — inspect source identities",
        }
        has_storage = bool(storage)
    return {
        "session": session, "runs": all_runs, "filters": filters,
        "overview": {"telemetry": overview_packets, "udp_telemetry": udp_telemetry, "logical_records": logical_records,
                     "observed_nodes": observed_nodes, "source_role": source_role,
                     "unique": unique, "expected": total_expected,
                     "pdr": metric(unique / total_expected * 100 if total_expected else None, "%", "Tidak ada telemetry valid."),
                     "throughput": metric(wsn_thr, "bit/s", "Perlu byte payload unik dan durasi positif."),
                     "duration": metric(total_duration, "s", "Durasi observasi belum tersedia."),
                     "statuses": counts, "zone_transitions": transitions_count},
        "qos": qos, "sik": sik, "rssi": rssi, "features": features,
        "connectivity": {"series": zone_series, "occupancy_seconds": occupancy, "unknown_seconds": unknown_duration, "transitions": transitions[-1000:], "latest": current_zone},
        "nodes": states, "nodes_run": states_run,
        "spatial": spatial,
        "distance_analysis": distance_analysis,
        "wifi_rssi_pdr": _session_wifi_rssi_pdr(session, qos, rssi),
        "hardware": hardware,
        "storage": storage_block,
        "snapshots": snapshots[-100:], "issues": issues, "files": files,
        "capabilities": {"telemetry": bool(udp_telemetry), "zone": bool(has_zones), "rssi": any(r["statistics"]["count"] for r in rssi.values()),
                         "snapshot": bool(snapshots), "storage": has_storage, "gnss": spatial["has_gnss"],
                         "sik": bool(sik["overview"]["total_rx_frames"] or sik["overview"]["ugv_tx_frames"] or sik["link"]["state"] != "NOT MEASURED"),
                         "uav": has_uav},
        "methodology": {"pdr": "unique accepted/out-of-order packets / observed sequence window × 100",
                        "throughput": "8 × unique frame/payload bytes / positive observation duration",
                        "iat": "Arrival interval from receiver monotonic uptime; differs from internal sender timing.",
                        "owd": "Hop 1 WSN→UGV: NOT MEASURED (node tanpa GPS); Hop 2 UGV→UAV: GPS UTC (NMEA/MAVLink, non-1PPS)" if sik["overview"]["owd"]["value"] is not None else "NOT MEASURED: UTC not synchronized",
                        "zone": "Connectivity mask, not physical coordinates",
                        "analysis_version": "dashboard-2", "chart_gap_seconds": 5},
    }


def _rust_tel_filters(session, filters):
    tel_filters = {
        k: str(filters[k])
        for k in ("node", "boot", "status")
        if filters.get(k) not in (None, "", "all")
    }
    pins = (session.get("metadata") or {}).get("map_pins") or {}
    tel_filters["need_hop1_samples"] = any(str(k).startswith("node_") for k in pins)
    return tel_filters


def _summarize_with_rust(bundle, filters, tel_filters=None):
    session = bundle["session"]
    if tel_filters is None:
        tel_filters = _rust_tel_filters(session, filters)
    res = bundle.get("rust_result")
    if res is None:
        cache_key = bundle.get("rust_cache_key")
        if cache_key and accel.has_stateful_cache():
            res = accel.cache_put_and_analyze(cache_key, bundle["ndjson"], tel_filters)
        else:
            res = accel.analyze_ndjson(bundle["ndjson"], tel_filters)
    sik_records = res["sik_records"]
    sik = summarize_sik(sik_records, _record_time)
    states = res["nodes"]
    states_run = res["nodes_run"]
    rssi = {int(k): v for k, v in res["rssi"].items()}
    features = {int(k): v for k, v in res["features"].items()}
    udp_telemetry = res["udp_telemetry"]
    has_zones = bool(res["has_zones"])
    relayed_sik = (not udp_telemetry) and (not has_zones) and sik["link"]["source"] in {"UAV_RX", "BOTH"}
    if relayed_sik:
        if any(n.get("has_data") for n in sik["uav_nodes"]):
            states = sik["uav_nodes"]
            states_run = sik["link"].get("ugv_boot_id")
        raw_rssi = {n: {"raw": [], "ema": [], "values": []} for n in NODE_NAMES}
        raw_features = {n: {f: [] for f in names} for n, names in FEATURES.items()}
        for r in sik_records:
            if r.get("record_type") != "sik_rx" or r.get("frame_type") != "sik_node" or r.get("status") not in VALID:
                continue
            nid, t = r.get("node_id"), _record_time(r)
            if nid not in NODE_NAMES or t is None:
                continue
            run = r.get("ugv_boot_id") or r.get("uav_boot_id") or "UNKNOWN"
            boot = r.get("boot_id") or "UNKNOWN"
            val = number(r.get("rssi_dbm"))
            if val is not None:
                raw_rssi[nid]["raw"].append([t, val, run])
                raw_rssi[nid]["values"].append(val)
            for name, value in (r.get("features") or {}).items():
                if name in raw_features[nid]:
                    raw_features[nid][name].append([t, number(value), run, boot])
        for n in NODE_NAMES:
            rssi[n] = {
                "raw": thin(segment_series(raw_rssi[n]["raw"])),
                "ema": thin(segment_series(raw_rssi[n]["ema"])),
                "statistics": statistics(raw_rssi[n]["values"]),
            }
            features[n] = {name: thin(segment_series(points)) for name, points in raw_features[n].items()}

    conn = res["connectivity"]
    current_zone = conn["latest"]
    if current_zone is None and relayed_sik and sik["link"].get("zone_id") in range(8):
        zid = int(sik["link"]["zone_id"])
        current_zone = {
            "record_type": "wifi_status",
            "wifi_monitor_ok": True,
            "zone_id": zid,
            "zone_label": ZONES[zid],
            "connected_mask": sik["link"].get("connected_mask"),
            "usable_mask": sik["link"].get("usable_mask"),
            "station_count": bin(max(0, int(sik["link"].get("connected_mask") or 0))).count("1"),
            "relayed_via_sik": True,
        }
    storage_summary = res["storage_summary"]
    storage = []
    storage_pre = storage_summary if storage_summary["count"] > 0 else None
    if storage_pre is None and relayed_sik and sik["link"].get("sd_ready") is not None:
        storage = [{"sd_ready": sik["link"]["sd_ready"], "storage_mode": "FULL_LOG (via SiK)"}]

    has_ugv = bool(res["has_ugv"])
    has_uav = sik["link"]["source"] in {"UAV_RX", "BOTH"}
    source_role = "BOTH" if (has_ugv and has_uav) else ("UAV" if has_uav else ("UGV" if has_ugv else "ARCHIVE"))
    overview_packets = udp_telemetry if udp_telemetry else (sik["overview"]["total_rx_frames"] if has_uav else 0)
    overview_nodes = (
        res["observed_nodes"]
        if udp_telemetry
        else sum(1 for n in sik["uav_nodes"] if n.get("has_data"))
    )
    spatial = summarize_spatial((), (), states, session, _record_time, sik=sik, precomputed=res["spatial_pre"])
    distance_analysis = summarize_distance_analysis((), (), (), spatial, _record_time, precomputed=res["distance_pre"])
    hardware = summarize_hardware((), storage, spatial, gps_pre=res["gps_summary"] or {}, storage_pre=storage_pre)
    return _build_summary_output(
        session=session, all_runs=bundle["all_runs"], filters=filters,
        files=bundle["files"], issues=bundle["issues"],
        overview_packets=overview_packets, udp_telemetry=udp_telemetry,
        logical_records=res["logical_records"], observed_nodes=overview_nodes,
        source_role=source_role, unique=res["unique"], total_expected=res["expected"],
        wsn_thr=res["wsn_thr"], total_duration=res["total_duration"],
        counts=res["statuses"], transitions_count=res["zone_transitions"],
        qos=res["qos"], sik=sik, rssi=rssi, features=features,
        zone_series=conn["series"], occupancy=conn["occupancy_seconds"],
        unknown_duration=conn["unknown_seconds"], transitions=conn["transitions"],
        current_zone=current_zone, states=states, states_run=states_run,
        spatial=spatial, distance_analysis=distance_analysis, hardware=hardware,
        storage=storage, snapshots=res["snapshots"], has_zones=has_zones, has_uav=has_uav,
        storage_pre=storage_pre,
    )


def summarize(store, sid, filters=None, *, _cache=None, _cache_lock=None):
    filters = filters or {}
    base_filters = {k: v for k, v in filters.items() if k not in {"node", "boot", "type", "q", "status"}}
    use_rust = accel.active_engine() == "rust" and reconstruct_latest is _DEFAULT_RECONSTRUCT_LATEST
    if _cache is not None and _cache_lock is not None:
        with _cache_lock:
            cached = _cache.get(sid)
    else:
        cached = _cache.get(sid) if _cache is not None else None
    rust_probe = None
    if use_rust and accel.has_stateful_cache():
        def rust_probe(cache_key, session):
            return accel.analyze_cached(cache_key, _rust_tel_filters(session, filters))
    bundle = store.fetch_summary_bundle(
        sid,
        base_filters,
        cached_entry=cached,
        need_decoded=not use_rust,
        rust_probe=rust_probe,
    )
    if _cache is not None and bundle["cache_entry"] is not None:
        if _cache_lock is not None:
            with _cache_lock:
                _cache[sid] = bundle["cache_entry"]
                _cache.move_to_end(sid)
                while len(_cache) > 2:
                    _cache.popitem(last=False)
        else:
            _cache[sid] = bundle["cache_entry"]
            _cache.move_to_end(sid)
            while len(_cache) > 2:
                _cache.popitem(last=False)
    if use_rust:
        return _summarize_with_rust(bundle, filters)

    session = bundle["session"]
    records = bundle["records"]
    all_runs = bundle["all_runs"]
    time_of = _record_time

    node_filter = filters.get("node")
    has_node_filter = node_filter not in (None, "", "all")
    node_filter_str = str(node_filter) if has_node_filter else None
    boot_filter = filters.get("boot")
    status_filter = filters.get("status")

    telemetry = []
    zones = []
    snapshots = []
    storage = []
    has_ugv = False
    run_min = {}
    run_max = {}
    times = []
    for r in records:
        rt = r.get("record_type")
        t = time_of(r)
        times.append(t)
        if t is not None:
            rk = r.get("ugv_boot_id") or r.get("uav_boot_id") or "UNKNOWN"
            if rk not in run_min or t < run_min[rk]:
                run_min[rk] = t
            if rk not in run_max or t > run_max[rk]:
                run_max[rk] = t
        if rt == "udp_rx":
            if ((not has_node_filter or str(r.get("node_id")) == node_filter_str)
                    and (not boot_filter or r.get("boot_id") == boot_filter)
                    and (not status_filter or r.get("status") == status_filter)):
                telemetry.append(r)
        elif rt == "wifi_status":
            zones.append(r)
        elif rt == "cluster_snapshot":
            snapshots.append(r)
        if rt in {"sd_status", "system_status"} and r.get("sd_ready") is not None:
            storage.append(r)
        if not has_ugv and rt in {"sd_status", "system_status", "sik_tx", "sik_status"}:
            has_ugv = True

    groups = defaultdict(list)
    previous = {}
    previous_rx = {}
    previous_seq = {}
    occurrence = Counter()
    for record in telemetry:
        node = record.get("node_id")
        if node not in NODE_NAMES:
            continue
        run = record.get("ugv_boot_id") or "UNKNOWN"
        boot = record.get("boot_id") or "UNKNOWN"
        previous_key = (run, node)
        marker = (boot, record.get("session_index"))
        receiver_time = number(record.get("rx_uptime_ms"))
        sequence = number(record.get("seq"))
        clock_backwards = (receiver_time is not None and previous_key in previous_rx
                           and receiver_time < previous_rx[previous_key])
        unknown_restart = (boot == "UNKNOWN" and record.get("status") == "ACCEPTED" and previous_key in previous_seq
                           and sequence is not None and sequence < previous_seq[previous_key])
        if previous_key in previous and (previous[previous_key] != marker or clock_backwards or unknown_restart):
            occurrence[previous_key] += 1
        previous[previous_key] = marker
        if receiver_time is not None:
            previous_rx[previous_key] = receiver_time
        if sequence is not None:
            previous_seq[previous_key] = sequence
        groups[(run, node, boot, occurrence[previous_key])].append(record)
    qos = []
    rssi = {n: {"raw": [], "ema": [], "values": []} for n in NODE_NAMES}
    features = {n: {f: [] for f in names} for n, names in FEATURES.items()}
    total_payload_bytes = 0
    payload_bytes_complete = True
    run_unique_times = defaultdict(list)
    for (run, node, boot, part), group in groups.items():
        seen = set()
        unique = []
        status_counts = Counter()
        for r in group:
            status_counts[r.get("status", "UNKNOWN")] += 1
            seq = number(r.get("seq"))
            if r.get("status") in {"ACCEPTED", "OUT_OF_ORDER"} and seq is not None and seq > 0 and seq not in seen:
                seen.add(seq); unique.append(r)
            t = time_of(r)
            if t is not None:
                for name, value in r.get("features", {}).items():
                    if name in features[node]:
                        features[node][name].append([t, number(value), run, f"{boot}/{part}"])
        first, last = (min(seen), max(seen)) if seen else (None, None)
        expected = int(last - first + 1) if seen else 0
        ratio = len(seen) / expected * 100 if expected else None
        clocks = [(t, r) for r in unique if (t := time_of(r)) is not None]
        for t_val, _ in clocks:
            run_unique_times[run].append(t_val)
        deltas = [1000 * (b[0] - a[0]) for a, b in zip(clocks, clocks[1:]) if b[0] >= a[0]]
        variations = [abs(b - a) for a, b in zip(deltas, deltas[1:])]
        duration = clocks[-1][0] - clocks[0][0] if len(clocks) > 1 and clocks[-1][0] > clocks[0][0] else None
        byte_values = [number(r.get("packet_bytes")) for r in unique]
        payload_bytes = sum(byte_values) if unique and all(n is not None and n >= 0 for n in byte_values) else None
        if payload_bytes is not None:
            total_payload_bytes += payload_bytes
        elif unique:
            payload_bytes_complete = False
        last_report = next((r for r in reversed(group) if r.get("status") in VALID), group[-1])
        qos.append({
            "run": run, "node_id": node, "node_name": NODE_NAMES[node], "boot_id": None if boot == "UNKNOWN" else boot,
            "occurrence": part, "records": len(group), "unique": len(seen), "expected": expected,
            "first_seq": first, "last_seq": last, "statuses": dict(status_counts),
            "pdr": metric(ratio, "%", "Belum ada paket unik valid." if ratio is None else None, numerator=len(seen), denominator=expected),
            "plr": metric(100 - ratio if ratio is not None else None, "%"),
            "throughput": metric(8 * payload_bytes / duration if payload_bytes is not None and duration else None, "bit/s", "Perlu byte payload unik dan durasi positif."),
            "iat": statistics(deltas), "iat_variation": statistics(variations),
            "firmware_pdr": number(last_report.get("pdr_est_pct")), "firmware_plr": number(last_report.get("plr_est_pct")),
            "firmware_first_seq": last_report.get("first_seq"), "firmware_expected": last_report.get("expected_rx_window"),
            "logger_pdr": number(last_report.get("logger_pdr_pct")), "logger_status": last_report.get("qos_validation_status"),
            "comparison": compare_window(last_report, first, last, len(seen), expected),
            "clock_basis": "UGV EMISSION UPTIME" if all(r.get("rx_uptime_ms") is not None for r in unique) else "LOGGER MONOTONIC",
            "basis": "IMPORTED OBSERVED SEQUENCE WINDOW", "owd": metric(None, "ms", "UTC node/receiver belum tervalidasi."),
            "window_note": "Window impor/filter dapat berbeda dari counter kumulatif firmware.",
        })
    if not zones:
        for r in telemetry:
            n, t = r.get("node_id"), time_of(r)
            if n not in NODE_NAMES or t is None:
                continue
            value = number(r.get("rssi_dbm")) if r.get("rssi_valid") is True else None
            rssi[n]["raw"].append([t, value, r.get("ugv_boot_id") or "UNKNOWN"])
            rssi[n]["values"].append(value)
    zone_series, transitions = [], []
    occupancy = Counter()
    unknown_duration = 0.0
    last_zone = None
    for r in zones:
        t, run = time_of(r), r.get("ugv_boot_id") or "UNKNOWN"
        valid = r.get("wifi_monitor_ok") is True and number(r.get("zone_id")) in range(8)
        zone = r.get("zone_id") if valid else None
        zone_series.append([t, zone, run, r.get("connected_mask"), r.get("usable_mask"), r.get("station_count")])
        if last_zone and last_zone[2] == run and t is not None and last_zone[0] is not None:
            delta = t - last_zone[0]
            # Longer intervals are unobserved, never silently filled as connected.
            if 0 < delta <= 3 and last_zone[1] is not None and valid:
                occupancy[str(last_zone[1])] += delta
            elif delta > 0:
                unknown_duration += delta
            if valid and last_zone[1] is not None and last_zone[1] != zone:
                transitions.append({"time": t, "old": last_zone[1], "new": zone, "run": run, "derived": True})
        last_zone = (t, zone, run)
        for n in r.get("nodes", []):
            nid = n.get("node_id")
            if nid not in NODE_NAMES:
                continue
            raw = number(n.get("rssi_dbm")) if r.get("wifi_monitor_ok") is True and n.get("rssi_valid") is True else None
            ema = number(n.get("rssi_ema_dbm")) if r.get("wifi_monitor_ok") is True and n.get("rssi_ema_valid") is True else None
            rssi[nid]["raw"].append([t, raw, run]); rssi[nid]["ema"].append([t, ema, run]); rssi[nid]["values"].append(raw)
    states, states_run = reconstruct_latest(records)
    sik = summarize_sik(records, time_of)

    # UAV-only sessions receive WSN node states, features, RSSI, and zone relayed inside SiK frames.
    relayed_sik = not telemetry and not zones and sik["link"]["source"] in {"UAV_RX", "BOTH"}
    if relayed_sik:
        if any(n.get("has_data") for n in sik["uav_nodes"]):
            states = sik["uav_nodes"]
            states_run = sik["link"].get("ugv_boot_id")
        for r in records:
            if r.get("record_type") != "sik_rx" or r.get("frame_type") != "sik_node" or r.get("status") not in VALID:
                continue
            nid, t = r.get("node_id"), time_of(r)
            if nid not in NODE_NAMES or t is None:
                continue
            run = r.get("ugv_boot_id") or r.get("uav_boot_id") or "UNKNOWN"
            boot = r.get("boot_id") or "UNKNOWN"
            val = number(r.get("rssi_dbm"))
            if val is not None:
                rssi[nid]["raw"].append([t, val, run])
                rssi[nid]["values"].append(val)
            for name, value in (r.get("features") or {}).items():
                if name in features[nid]:
                    features[nid][name].append([t, number(value), run, boot])

    for n in NODE_NAMES:
        rssi[n]["statistics"] = statistics(rssi[n].pop("values"))
        rssi[n]["raw"] = thin(segment_series(rssi[n]["raw"]))
        rssi[n]["ema"] = thin(segment_series(rssi[n]["ema"]))
        features[n] = {name: thin(segment_series(points)) for name, points in features[n].items()}

    counts = Counter(r.get("status", "UNKNOWN") for r in telemetry)
    total_expected = sum(q["expected"] for q in qos)
    unique = sum(q["unique"] for q in qos)
    wsn_span = sum(max(ts) - min(ts) for ts in run_unique_times.values() if len(ts) > 1 and max(ts) > min(ts))
    wsn_thr = (8 * total_payload_bytes / wsn_span) if (unique and payload_bytes_complete and wsn_span > 0) else None

    durations = [run_max[rk] - run_min[rk] for rk in run_min]
    current_zone = zones[-1] if zones else None
    if current_zone is None and relayed_sik and sik["link"].get("zone_id") in range(8):
        zid = int(sik["link"]["zone_id"])
        current_zone = {
            "record_type": "wifi_status",
            "wifi_monitor_ok": True,
            "zone_id": zid,
            "zone_label": ZONES[zid],
            "connected_mask": sik["link"].get("connected_mask"),
            "usable_mask": sik["link"].get("usable_mask"),
            "station_count": bin(max(0, int(sik["link"].get("connected_mask") or 0))).count("1"),
            "relayed_via_sik": True,
        }
    if not storage and relayed_sik and sik["link"].get("sd_ready") is not None:
        storage = [{"sd_ready": sik["link"]["sd_ready"], "storage_mode": "FULL_LOG (via SiK)"}]

    has_ugv = bool(telemetry or zones or has_ugv)
    has_uav = sik["link"]["source"] in {"UAV_RX", "BOTH"}
    source_role = "BOTH" if (has_ugv and has_uav) else ("UAV" if has_uav else ("UGV" if has_ugv else "ARCHIVE"))

    overview_packets = len(telemetry) if telemetry else (sik["overview"]["total_rx_frames"] if has_uav else 0)
    overview_nodes = (
        len({r.get("node_id") for r in telemetry if r.get("status") in {"ACCEPTED", "OUT_OF_ORDER"} and r.get("node_id") in NODE_NAMES})
        if telemetry
        else sum(1 for n in sik["uav_nodes"] if n.get("has_data"))
    )

    spatial = summarize_spatial(records, telemetry, states, session, time_of, sik=sik)
    distance_analysis = summarize_distance_analysis(records, telemetry, zones, spatial, time_of)
    hardware = summarize_hardware(records, storage, spatial)
    return _build_summary_output(
        session=session, all_runs=all_runs, filters=filters,
        files=bundle["files"], issues=bundle["issues"],
        overview_packets=overview_packets, udp_telemetry=len(telemetry),
        logical_records=len(records), observed_nodes=overview_nodes,
        source_role=source_role, unique=unique, total_expected=total_expected,
        wsn_thr=wsn_thr, total_duration=sum(durations) if durations else None,
        counts=dict(counts), transitions_count=len(transitions),
        qos=qos, sik=sik, rssi=rssi, features=features,
        zone_series=zone_series, occupancy=dict(occupancy),
        unknown_duration=unknown_duration, transitions=transitions,
        current_zone=current_zone, states=states, states_run=states_run,
        spatial=spatial, distance_analysis=distance_analysis, hardware=hardware,
        storage=storage, snapshots=snapshots, has_zones=bool(zones), has_uav=has_uav,
    )
