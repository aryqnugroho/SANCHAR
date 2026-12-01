"""Adapters for verified logger CSVs, serial envelopes, and firmware JSONL."""
import csv
import hashlib
import json
import math
import re
from collections import Counter
from pathlib import Path, PurePosixPath, PureWindowsPath

NODE_NAMES = {1: "SHM", 2: "STABILITY", 3: "VICTIM"}
FEATURES = {
    1: ["strain_ue", "pressure_kpa", "accel_rms_x_m_s2", "accel_rms_y_m_s2", "accel_rms_z_m_s2"],
    2: ["rainfall_mm_h", "slope_deg", "soil_moisture_pct"],
    3: ["acoustic_rms", "acoustic_centroid_hz", "vibration_rms", "vibration_dominant_hz"],
}
JSON_FIELDS = {"payload_json", "raw_json", "features_json", "decision_json"}
NUMERIC = re.compile(r"^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$")


def strict_json(value):
    def reject_constant(constant):
        raise ValueError(f"Angka JSON tidak finite: {constant}")
    return json.loads(value, parse_constant=reject_constant)


_isfinite = math.isfinite


def number(value):
    t = type(value)
    if t is float:
        return value if _isfinite(value) else None
    if t is int:
        return float(value)
    if value is None or t is bool or value == "":
        return None
    try:
        result = float(value)
        return result if _isfinite(result) else None
    except (TypeError, ValueError):
        return None


def convert(value):
    if value == "" or value is None:
        return None
    if isinstance(value, str):
        if value in ("True", "true"):
            return True
        if value in ("False", "false"):
            return False
        if NUMERIC.fullmatch(value):
            return number(value) if any(x in value for x in ".eE") else int(value)
    return value


def object_json(value):
    if isinstance(value, dict):
        return value
    if not value:
        return {}
    try:
        result = strict_json(value)
        return result if isinstance(result, dict) else {}
    except (ValueError, TypeError):
        return {}


def safe_relative(name):
    name = name.replace("\\", "/")
    path = PurePosixPath(name)
    if (not name or path.is_absolute() or PureWindowsPath(name).drive
            or any(part in ("..", "") for part in path.parts)
            or any(":" in part or part.endswith((".", " ")) for part in path.parts)):
        raise ValueError("Nama/path file impor tidak aman.")
    for part in path.parts:
        if part.split(".")[0].upper() in {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}:
            raise ValueError("Nama perangkat Windows tidak dapat dipakai sebagai file.")
    return Path(*path.parts)


def parse_serial(line):
    for prefix in ("TELEMETRY_JSON:", "SYSTEM_JSON:", "UAV_JSON:"):
        if line.strip().startswith(prefix):
            record = strict_json(line.strip()[len(prefix):])
            if not isinstance(record, dict):
                raise ValueError("Record serial harus berupa objek JSON.")
            return record
    return None


def _pick(dicts, keys):
    for mapping in dicts:
        if not isinstance(mapping, dict):
            continue
        for key in keys:
            if mapping.get(key) not in (None, ""):
                return mapping.get(key)
    return None


def _parse_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("true", "1", "yes"):
            return True
        if low in ("false", "0", "no"):
            return False
    return None


def extract_gnss(*dicts):
    """Extract normalized optional GNSS fields without fabricating missing coordinates."""
    lat_raw = _pick(dicts, ("latitude_deg", "lat"))
    lon_raw = _pick(dicts, ("longitude_deg", "lon", "lng"))
    alt_raw = _pick(dicts, ("altitude_m", "alt_m", "alt"))
    rel_alt_raw = _pick(dicts, ("relative_alt_m", "rel_alt_m", "ralt"))
    fix_raw = _pick(dicts, ("fix_valid", "gps_valid"))
    fix_type = _pick(dicts, ("fix_type",))
    sats_raw = _pick(dicts, ("satellites_used", "sats", "satellites"))
    hdop_raw = _pick(dicts, ("hdop",))
    speed_raw = _pick(dicts, ("speed_m_s", "speed"))
    course_raw = _pick(dicts, ("course_deg", "heading_deg", "heading"))
    pos_source = _pick(dicts, ("position_source",))
    pos_ts = _pick(dicts, ("position_timestamp",))
    if all(v is None for v in (lat_raw, lon_raw, alt_raw, rel_alt_raw, fix_raw, fix_type, sats_raw, hdop_raw, speed_raw, course_raw)):
        return None
    lat = number(lat_raw)
    lon = number(lon_raw)
    if lat is not None and not (-90.0 <= lat <= 90.0):
        lat = None
    if lon is not None and not (-180.0 <= lon <= 180.0):
        lon = None
    explicit_valid = _parse_bool(fix_raw)
    if explicit_valid is not None:
        fix_valid = bool(explicit_valid and lat is not None and lon is not None)
    elif lat is not None and lon is not None:
        fix_valid = (lat != 0.0 or lon != 0.0) and str(fix_type or "").strip().upper() not in {"0", "NO_FIX", "NONE"}
    else:
        fix_valid = False
    sats = number(sats_raw)
    return {
        "lat": lat if fix_valid else None,
        "lon": lon if fix_valid else None,
        "alt_m": number(alt_raw),
        "relative_alt_m": number(rel_alt_raw),
        "fix_valid": fix_valid,
        "fix_type": fix_type,
        "satellites_used": int(sats) if sats is not None and sats >= 0 else None,
        "hdop": number(hdop_raw),
        "speed_m_s": number(speed_raw),
        "course_deg": number(course_raw),
        "position_source": str(pos_source) if pos_source is not None else None,
        "position_timestamp": pos_ts,
    }


def normalize(record):
    """Keep identifiers as strings: a hexadecimal boot ID may contain only digits."""
    identity = {
        "boot_id", "ugv_boot_id", "uav_boot_id", "run_id", "src_ip", "node_name",
        "schema_version", "ugv_id", "cluster_id", "uav_id", "uav_platform", "position_source",
        "crc32_hex", "frame_type",
    }
    row = {k: ((v if v != "" else None) if k in identity else v if k in JSON_FIELDS else convert(v)) for k, v in record.items()}
    embedded = object_json(row.get("raw_json"))
    if embedded:
        # Firmware JSON is authoritative; logger-only metadata remains available.
        conflicts = [k for k, v in embedded.items() if k in row and row[k] is not None and row[k] != v]
        row.update(embedded)
        if conflicts:
            row["_adapter_conflicts"] = conflicts
    invalid = {}
    for key in ("boot_id", "ugv_boot_id", "uav_boot_id", "run_id", "status", "record_type", "node_name"):
        value = row.get(key)
        if value is not None and not isinstance(value, str):
            invalid[key] = value
            row[key] = None
    node_id = row.get("node_id")
    if node_id is not None and (isinstance(node_id, bool) or number(node_id) is None or number(node_id) != int(number(node_id))):
        invalid["node_id"] = node_id
        row["node_id"] = None
    if invalid:
        row["_source_invalid_fields"] = invalid
    if isinstance(row.get("nodes"), list):
        row["nodes"] = [n for n in row["nodes"] if isinstance(n, dict)]
        for node in row["nodes"]:
            if not isinstance(node.get("node_id"), (int, float)):
                node["_source_node_id"] = node.get("node_id")
                node["node_id"] = None
    payload = object_json(row.get("payload_json"))
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    top_features = row.get("features") if isinstance(row.get("features"), dict) else {}
    features = top_features or (data.get("features") if isinstance(data.get("features"), dict) else object_json(row.get("features_json")))
    decision = data.get("decision") if isinstance(data.get("decision"), dict) else object_json(row.get("decision_json"))
    row["features"] = features or {k: row[k] for names in FEATURES.values() for k in names if row.get(k) is not None}
    row["decision"] = decision or {"class": row.get("decision_class"), "score": row.get("decision_score")}
    for key in ("node_id", "boot_id", "seq", "tx_ok", "tx_attempt", "tx_fail", "tx_ts_utc_ms", "ugv_id", "cluster_id", "uav_id"):
        if row.get(key) in (None, "") and payload.get(key) is not None:
            row[key] = payload[key]
    row["record_type"] = row.get("record_type") or "unknown"
    if row["record_type"] == "wifi_status" and not isinstance(row.get("nodes"), list):
        row["nodes"] = [dict(node_id=n, node_name=NODE_NAMES[n], **{
            key[len(f"node{n}_"):]: value for key, value in row.items() if key.startswith(f"node{n}_")
        }) for n in NODE_NAMES]
    row["node_name"] = row.get("node_name") or NODE_NAMES.get(row.get("node_id"))
    gnss = extract_gnss(
        data.get("gnss"), data.get("gps"),
        payload.get("gnss"), payload.get("gps"),
        row.get("gnss"), row.get("gps"),
        object_json(row.get("gnss_json")), object_json(row.get("gps_json")),
        row,
    )
    if gnss is not None:
        row["gnss"] = gnss
    ugv_prefixed = {k[4:]: v for k, v in row.items() if k.startswith("ugv_") and k[4:] in {"latitude_deg", "lat", "longitude_deg", "lon", "lng", "altitude_m", "alt", "fix_valid", "fix_type", "satellites_used", "sats", "hdop", "speed_m_s", "course_deg"}}
    ugv_gnss = extract_gnss(data.get("ugv_gnss"), data.get("ugv_gps"), payload.get("ugv_gnss"), payload.get("ugv_gps"), row.get("ugv_gnss"), row.get("ugv_gps"), ugv_prefixed)
    if ugv_gnss is not None:
        row["ugv_gnss"] = ugv_gnss
    return row


def semantic_key(record):
    """Source mirrors share an identity; multiplicity within each file is retained."""
    keys = ("record_type", "ugv_boot_id", "uav_boot_id", "run_id", "rx_uptime_ms", "node_id", "boot_id", "seq", "sik_seq", "frame_type", "status", "event_id")
    identity = {k: record.get(k) for k in keys}
    if record.get("rx_uptime_ms") is None:
        identity["raw"] = {k: v for k, v in record.items() if not k.startswith("logger_")}
    if record.get("payload_json"):
        identity["payload"] = object_json(record["payload_json"]) or record["payload_json"]
    return hashlib.sha256(json.dumps(identity, sort_keys=True, ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def iter_records(path, on_issue, max_line_bytes=1024 * 1024):
    """Yield (logical row, physical start/end, canonical dict); never run imported code."""
    suffix = path.suffix.lower()
    if suffix == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            fields = reader.fieldnames or []
            if "record_type" not in fields and "raw_json" not in fields:
                return
            previous = reader.line_num
            for index, original in enumerate(reader, 2):
                start, end = previous + 1, reader.line_num
                previous = end
                if None in original or any(v is None for v in original.values()):
                    on_issue("ERROR", str(path), index, "Jumlah kolom CSV tidak sesuai header.")
                    continue
                for key in JSON_FIELDS:
                    if original.get(key):
                        try:
                            strict_json(original[key])
                        except ValueError:
                            on_issue("WARNING", str(path), index, f"{key} tidak berisi JSON valid; raw dipertahankan.")
                record = normalize(original)
                record["_adapter"] = f"logger-csv-{len(fields)}"
                yield index, start, end, record
    elif suffix == ".json":
        # A manifest is one JSON document, not JSONL; it may be pretty-printed.
        try:
            strict_json(path.read_text(encoding="utf-8-sig"))
        except (ValueError, OSError) as error:
            on_issue("WARNING", str(path), 1, f"Manifest JSON tidak valid: {error}")
        return
    elif suffix == ".jsonl":
        with path.open(encoding="utf-8-sig") as handle:
            for index, line in enumerate(handle, 1):
                if not line.strip():
                    continue
                if len(line.encode()) > max_line_bytes:
                    on_issue("ERROR", str(path), index, "Record melebihi batas ukuran parser.")
                    continue
                try:
                    record = strict_json(line)
                    if not isinstance(record, dict):
                        raise ValueError("Record bukan objek.")
                    if record.get("origin") == "DASHBOARD" or record.get("phase") == "PARTIAL":
                        continue
                    if "line" in record and "phase" in record:
                        envelope = record
                        record = parse_serial(envelope["line"])
                        if record is None:
                            continue
                        record["logger_timestamp_local"] = envelope.get("timestamp_local")
                        if envelope.get("logger_elapsed_s") is not None:
                            record["logger_elapsed_s"] = envelope["logger_elapsed_s"]
                        record["_serial_phase"] = envelope.get("phase")
                        record["_adapter"] = "serial-envelope-v1"
                    else:
                        record["_adapter"] = "firmware-jsonl"
                    if record.get("record_type") == "run_manifest":
                        continue
                    yield index, index, index, normalize(record)
                except (ValueError, TypeError, KeyError) as error:
                    on_issue("WARNING", str(path), index, f"JSONL tidak valid: {error}")


def file_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def occurrences(records):
    counts = Counter()
    for item in records:
        key = semantic_key(item[-1])
        occurrence = counts[key]
        counts[key] += 1
        yield (*item, key, occurrence)


def raw_spool_stats(path):
    """Recover transport counters from raw, without rewriting any source file."""
    result = {"raw_lines": 0, "records_received": 0, "partial_lines": 0}
    if not path.is_file():
        return result
    with path.open(encoding="utf-8-sig") as source:
        for line in source:
            result["raw_lines"] += 1
            try:
                envelope = strict_json(line)
                if envelope.get("phase") == "PARTIAL":
                    result["partial_lines"] += 1
                elif parse_serial(envelope.get("line", "")) is not None:
                    result["records_received"] += 1
            except (ValueError, TypeError, AttributeError):
                continue
    return result
