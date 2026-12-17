"""UART -> append-only raw spool -> independent CSV/SQLite batch writer."""
import csv
import json
import os
import threading
import time
from collections import Counter
from datetime import datetime
from pathlib import Path

from . import archive_schema
from .ble_transport import BleLineStream, is_ble_available, scan_ble_devices
from .config import local_timestamp
from .parsers import normalize, parse_serial, semantic_key, file_hash, raw_spool_stats

ACTIVE = {"waiting", "recording", "reconnecting", "stopping", "draining"}
INDEX_FLUSH_SECONDS = 0.25
PROGRESS_SECONDS = 1.0
MAX_STOP_DRAIN_BYTES = 4 * 1024 * 1024

UAV_RECORD_TYPES = {"uav_ready", "sik_rx", "uav_status"}
SIK_RECORD_TYPES = {"sik_tx", "sik_status", "uav_ready", "sik_rx", "uav_status", "uav_ack"}
SIK_FIELDS = [
    "logger_timestamp_local",
    "logger_elapsed_s",
    "logger_record_index",
    "record_type",
    "rx_uptime_ms",
    "uav_id",
    "uav_boot_id",
    "uav_platform",
    "ugv_id",
    "ugv_boot_id",
    "sik_seq",
    "ack_seq",
    "frame_type",
    "status",
    "link_state",
    "crc_ok",
    "crc32_hex",
    "frame_bytes",
    "payload_bytes",
    "pdr_est_pct",
    "plr_est_pct",
    "throughput_bps",
    "iat_ms",
    "iat_jitter_ms",
    "crc_errors",
    "framing_errors",
    "json_errors",
    "schema_errors",
    "node_id",
    "node_name",
    "node_seq",
    "zone_id",
    "connected_mask",
    "usable_mask",
    "sik_rf_state",
    "sik_rssi_valid",
    "sik_rssi_dbm",
    "sik_rem_rssi_dbm",
    "sik_ugv_rssi_dbm",
    "sik_noise_dbm",
    "sik_rem_noise_dbm",
    "sik_snr_db",
    "sik_rem_snr_db",
    "sik_rf_pkts",
    "sik_rf_temp_c",
    "latitude_deg",
    "longitude_deg",
    "altitude_m",
    "relative_alt_m",
    "distance_2d_m",
    "distance_3d_m",
    "owd_ms",
    "owd_mean_ms",
    "owd_basis",
    "ugv_tx_utc_ms",
    "raw_json",
]


def _flatten_sik(record, index, elapsed_s, timestamp):
    row = {field: record.get(field, "") for field in SIK_FIELDS}
    row["logger_timestamp_local"] = timestamp
    row["logger_elapsed_s"] = round(elapsed_s, 3)
    row["logger_record_index"] = index
    row["raw_json"] = json.dumps(record, ensure_ascii=False, separators=(",", ":"))
    return {key: ("" if value is None else value) for key, value in row.items()}


class ArchiveWriter:
    """Only the reader writes raw; only the indexer writes formatted records."""

    def __init__(self, root, folder):
        self.logger = archive_schema
        self.folder = folder
        self.handles, self.writers, self.trackers = {}, {}, {}
        self.counters = {"telemetry": 0, "system": 0, "zone": 0, "delivery": 0, "sik": 0}
        self.event_lock = threading.Lock()
        schema = {"telemetry": self.logger.TELEMETRY_FIELDS, "system": self.logger.SYSTEM_FIELDS,
                  "zone": self.logger.ZONE_FIELDS, "delivery": self.logger.DELIVERY_FIELDS,
                  "sik": SIK_FIELDS,
                  "qos_summary": [*self.logger.QOS_SUMMARY_FIELDS, "ugv_boot_id"]}
        names = {"telemetry": "telemetry.csv", "system": "system_events.csv", "zone": "zone_monitoring.csv",
                 "delivery": "delivery_status.csv", "sik": "sik_telemetry.csv", "qos_summary": "qos_summary.csv"}
        for key, fields in schema.items():
            handle = (folder / names[key]).open("x", newline="", encoding="utf-8")
            self.handles[key] = handle
            self.writers[key] = csv.DictWriter(handle, fields, extrasaction="ignore")
            self.writers[key].writeheader()
            handle.flush()
        for key, name in (("snapshots", "cluster_snapshots.jsonl"), ("serial_raw", "serial_raw.jsonl"),
                          ("capture_events", "capture_events.jsonl")):
            self.handles[key] = (folder / name).open("x", encoding="utf-8")
        self.raw_count = 0
        self.last_raw_sync = time.monotonic()

    def raw(self, line, phase, timestamp, elapsed):
        envelope = {"timestamp_local": timestamp, "phase": phase, "line": line,
                    "logger_elapsed_s": round(elapsed, 6) if elapsed is not None else None}
        self.handles["serial_raw"].write(json.dumps(envelope, ensure_ascii=False, separators=(",", ":")) + "\n")
        self.raw_count += 1

    def flush_raw(self, force=False):
        handle = self.handles["serial_raw"]
        handle.flush()
        if force or time.monotonic() - self.last_raw_sync >= PROGRESS_SECONDS:
            os.fsync(handle.fileno())
            self.last_raw_sync = time.monotonic()

    def event(self, state, message):
        with self.event_lock:
            self.handles["capture_events"].write(json.dumps({"timestamp_local": local_timestamp(),
                "origin": "DASHBOARD", "state": state, "message": message}, ensure_ascii=False) + "\n")
            self.handles["capture_events"].flush()

    def record(self, record, elapsed, timestamp):
        record_type = record.get("record_type")
        if record_type == "udp_rx":
            kind = "telemetry"
        elif record_type in UAV_RECORD_TYPES:
            kind = "sik"
        else:
            kind = "system"
        self.counters[kind] += 1
        if kind == "telemetry":
            run = record.get("ugv_boot_id") or "UNKNOWN"
            if run not in self.trackers:
                self.trackers[run] = self.logger.QosSessionTracker()
            row = self.logger.flatten_telemetry(record, self.counters[kind], elapsed, self.trackers[run])
            row["logger_timestamp_local"] = timestamp
            self.writers[kind].writerow(row)
        elif kind == "sik":
            row = _flatten_sik(record, self.counters[kind], elapsed, timestamp)
            self.writers["sik"].writerow(row)
        else:
            row = self.logger.flatten_system(record, self.counters[kind], elapsed)
            row["logger_timestamp_local"] = timestamp
            self.writers[kind].writerow(row)
            if record_type in SIK_RECORD_TYPES:
                self.counters["sik"] += 1
                self.writers["sik"].writerow(_flatten_sik(record, self.counters["sik"], elapsed, timestamp))
        if record_type == "cluster_snapshot":
            self.handles["snapshots"].write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
        for record_name, table, flatten in (("wifi_status", "zone", self.logger.flatten_zone),
                                           ("delivery_status", "delivery", self.logger.flatten_delivery)):
            if record_type == record_name:
                self.counters[table] += 1
                extra = flatten(record, self.counters[table], elapsed)
                extra["logger_timestamp_local"] = timestamp
                self.writers[table].writerow(extra)
        return row if kind == "telemetry" else {}

    def flush_index(self):
        for name, handle in self.handles.items():
            if name not in {"serial_raw", "capture_events"}:
                handle.flush()

    def close(self):
        try:
            for run, tracker in self.trackers.items():
                for row in tracker.summary_rows():
                    self.writers["qos_summary"].writerow({**row, "ugv_boot_id": run})
        finally:
            for handle in self.handles.values():
                try:
                    handle.flush()
                    os.fsync(handle.fileno())
                    handle.close()
                except OSError:
                    pass


class CaptureService:
    SUPPORTED_GPS_BAUDS = {4800, 9600, 19200, 38400, 57600, 115200, 230400}
    ALLOWED_COMMANDS = {
        "GPS_DIAG", "GPS_SCAN", "GPS_PINSCAN", "GPS_SWAP", "GPS_RAW", "GPS_INIT_UBX",
        "GPS_BAUD", "GPS_BAUD AUTO", "SIK_DIAG", "SIK_PAUSE", "BLE_STATUS",
    }

    def __init__(self, store, serial_factory=None, port_provider=None, ble_factory=None, ble_scanner=None):
        self.store, self.settings = store, store.settings
        self.lock = threading.RLock()
        self.stop_event = threading.Event()
        self.producer_done = threading.Event()
        self.thread, self.current = None, None
        self._active_connection = None
        self.worker_error = None
        self.serial_factory, self.port_provider = serial_factory, port_provider
        self.line_listeners = []  # callables(text) fed with every decoded serial line (used by OTA)
        self.ble_factory, self.ble_scanner = ble_factory, ble_scanner
        last = next((s for s in store.sessions() if s["mode"] == "live"), None)
        if last:
            stats = raw_spool_stats(Path(last["source_path"]) / "serial_raw.jsonl")
            self.current = {**last["metadata"], **stats, "session_id": last["id"], "folder": last["source_path"],
                            "name": last["name"], "status": last["status"], "records": last["record_count"],
                            "first_record_at": last["captured_at"], "last_record_at": last["last_data_at"],
                            "ended_at": last["ended_at"], "index_pending_records": 0,
                            "message": "Sesi terakhir tersimpan." if last["status"] == "completed"
                            else "Sesi terhenti; raw dipertahankan dan indeks dapat dipulihkan."}

    def ble_devices(self, timeout_s=4.0):
        if self.ble_scanner:
            return self.ble_scanner()
        return scan_ble_devices(timeout_s=timeout_s)

    def ports(self):
        try:
            if self.port_provider:
                ports = self.port_provider()
            else:
                from serial.tools import list_ports
                ports = list_ports.comports()
            return [{"device": p.device, "description": p.description, "serial_number": p.serial_number,
                     "vid": p.vid, "pid": p.pid} for p in ports]
        except ImportError:
            return []

    def status(self):
        with self.lock:
            return {**self.current, "active": bool(self.thread and self.thread.is_alive())} if self.current else {"active": False, "status": "idle"}

    def send_command(self, command):
        cmd = " ".join(str(command or "").strip().upper().split())
        valid = cmd in self.ALLOWED_COMMANDS
        if not valid and cmd.startswith("GPS_BAUD "):
            arg = cmd[len("GPS_BAUD "):].strip()
            try:
                valid = int(arg) in self.SUPPORTED_GPS_BAUDS
            except ValueError:
                valid = False
        if not valid:
            raise ValueError(
                "Perintah tidak dikenali. Gunakan GPS_DIAG, GPS_SCAN, GPS_PINSCAN, GPS_SWAP, GPS_RAW, GPS_INIT_UBX, GPS_BAUD AUTO, GPS_BAUD <4800|9600|19200|38400|57600|115200|230400>, SIK_DIAG, SIK_PAUSE, atau BLE_STATUS."
            )
        with self.lock:
            if not (self.thread and self.thread.is_alive()) or self._active_connection is None:
                raise ValueError("Tidak ada koneksi live UGV aktif (USB atau BLE).")
            conn = self._active_connection
            transport = self.current.get("transport") if self.current else None
            port = self.current.get("port") if self.current else None
        try:
            conn.write((cmd + "\n").encode("ascii"))
            flush_fn = getattr(conn, "flush", None)
            if callable(flush_fn):
                flush_fn()
        except (OSError, ValueError) as error:
            raise ValueError(f"Gagal mengirim perintah ke perangkat: {error}") from error
        return {"ok": True, "command": cmd, "transport": transport, "port": port}

    def send_line(self, line):
        """Write one raw ASCII line to the live UGV. Restricted to OTA_ commands."""
        text = str(line)
        if not text.startswith("OTA_") or "\n" in text or not text.isascii():
            raise ValueError("send_line hanya untuk perintah OTA_ ASCII satu baris.")
        with self.lock:
            if not (self.thread and self.thread.is_alive()) or self._active_connection is None:
                raise ValueError("Tidak ada koneksi live UGV aktif (USB).")
            conn = self._active_connection
        try:
            conn.write((text + "\n").encode("ascii"))
        except (OSError, ValueError) as error:
            raise ValueError(f"Gagal mengirim ke UGV: {error}") from error

    def set_status(self, state, message=None, **extra):
        # The UART reader must never wait for a database transaction.
        with self.lock:
            self.current.update(status=state, **extra)
            if message is not None:
                self.current["message"] = message
        self.store.notify_change()

    @staticmethod
    def _manifest(snapshot):
        folder = Path(snapshot["folder"])
        temporary = folder / "capture_manifest.json.tmp"
        temporary.write_text(json.dumps({"schema": "dashboard-capture-2", "origin": "DASHBOARD", **snapshot},
                                        ensure_ascii=False, indent=2), encoding="utf-8")
        temporary.replace(folder / "capture_manifest.json")

    def _progress(self, db):
        with self.lock:
            self.current["progress_updated_at"] = local_timestamp()
            snapshot = dict(self.current)
        metadata = {k: v for k, v in snapshot.items() if k not in {"session_id", "folder"}}
        with self.store._metadata_lock:
            existing = db.execute("SELECT metadata FROM sessions WHERE id=?", (snapshot["session_id"],)).fetchone()
            metadata = {**(json.loads(existing[0]) if existing else {}), **metadata}
            db.execute("""UPDATE sessions SET status=?,metadata=?,captured_at=COALESCE(captured_at,?),
                       last_data_at=COALESCE(?,last_data_at),ended_at=?,revision=revision+1 WHERE id=?""",
                       (snapshot["status"], json.dumps(metadata, ensure_ascii=False), snapshot.get("first_record_at"),
                        snapshot.get("last_record_at"), snapshot.get("ended_at"), snapshot["session_id"]))
            db.commit()
        self.store.notify_change()
        self._manifest(snapshot)

    def start(self, port=None, name=None, duration=None, transport="serial"):
        with self.lock:
            if self.thread and self.thread.is_alive():
                raise ValueError("Perekaman lain masih aktif. Hentikan sesi tersebut terlebih dahulu.")
            transport = str(transport or "serial").strip().lower()
            if transport not in {"serial", "ble"}:
                raise ValueError("Mode koneksi tidak dikenali. Pilih USB serial atau Bluetooth BLE.")
            if duration is not None and not (0 < duration <= 7 * 24 * 3600):
                raise ValueError("Durasi harus positif dan paling lama tujuh hari.")

            available = []
            chosen = None
            if transport == "serial":
                try:
                    import serial
                except ImportError as error:
                    raise ValueError("pyserial belum tersedia. Jalankan python -m pip install pyserial.") from error
                available = self.ports()
                if port and port not in {p["device"] for p in available}:
                    raise ValueError("Port belum tersedia. Sambungkan UGV atau pilih deteksi perangkat baru.")
                chosen = next((p for p in available if p["device"] == port), None)
                wait_message = "Menunggu record UGV atau UAV yang valid."
            else:
                if self.ble_factory is None and not is_ble_available():
                    raise ValueError("bleak belum tersedia. Jalankan python -m pip install bleak.")
                if not port:
                    ble_list = self.ble_devices()
                    chosen = next((d for d in ble_list if d.get("is_sanchar")), None)
                    if not chosen:
                        raise ValueError(
                            "Perangkat BLE SANCHAR-UGV-01 tidak ditemukan. Pastikan UGV menyala lalu klik Scan BLE."
                        )
                    port = chosen["device"]
                wait_message = f"Menghubungkan ke BLE {chosen['name'] if chosen else port}..."

            stamp = datetime.now().astimezone().strftime("%Y%m%d_%H%M%S_%f")
            folder = self.settings.results / stamp
            folder.mkdir(parents=True, exist_ok=False)
            initial_pins = self.store.initial_live_map_pins()
            initial_metadata = {"map_pins": initial_pins, "map_pins_origin": "AUTO_LOADED_SAVED_NODES"} if initial_pins else None
            sid = self.store.create_session(
                name or f"Pengujian UGV/UAV · {stamp}",
                folder,
                mode="live",
                status="waiting",
                metadata=initial_metadata,
            )
            self.current = {"session_id": sid, "folder": str(folder), "name": name or f"Pengujian {stamp}",
                "status": "waiting", "transport": transport, "port": port,
                "ble_name": chosen.get("name") if (transport == "ble" and chosen) else None,
                "baud": 115200 if transport == "serial" else None, "capture_version": 2, "device_role": None,
                "started_at": local_timestamp(), "first_record_at": None, "last_record_at": None,
                "ended_at": None, "records": 0, "records_received": 0, "raw_lines": 0,
                "partial_lines": 0, "duration": duration, "message": wait_message,
                "serial_number": chosen.get("serial_number") if chosen else None, "disconnections": 0,
                "serial_pending_bytes": 0, "spool_pending_bytes": 0, "index_pending_records": 0,
                "relative_clock_divergence_s": None, "clock_run": None, "drained_bytes": 0,
                "stop_pending_serial_bytes": 0, "drain_limit_reached": False}
            self.stop_event.clear()
            self.producer_done.clear()
            self.worker_error = None
            self._manifest(self.current)
            self.thread = threading.Thread(target=self._run, args=({p["device"] for p in available},),
                                           name="ugv-uart", daemon=True)
            self.thread.start()
            self.store.notify_change()
            return self.status()

    def stop(self):
        with self.lock:
            thread = self.thread
            if not thread or not thread.is_alive():
                return self.status()
            self.set_status("stopping", "Menghentikan akuisisi; menyelesaikan data raw dan antrean indeks.")
            self.stop_event.set()
        thread.join(timeout=5)
        return self.status()

    def _index_spool(self, writer, file_id):
        with self.lock:
            sid = self.current["session_id"]
        seen = Counter()
        processed, row_index = 0, 0
        last_committed_processed = 0
        last_committed_status = None
        last_flush = last_progress = time.monotonic()
        try:
            with self.store.connect() as db, (writer.folder / "serial_raw.jsonl").open(encoding="utf-8") as source:
                while True:
                    position = source.tell()
                    line = source.readline()
                    if line and line.endswith("\n"):
                        row_index += 1
                        try:
                            envelope = json.loads(line)
                            record = None if envelope["phase"] == "PARTIAL" else parse_serial(envelope["line"])
                        except (ValueError, KeyError, TypeError) as error:
                            db.execute("INSERT INTO issues(session_id,severity,source_file,row_index,message) VALUES(?,?,?,?,?)",
                                       (sid, "WARNING", "serial_raw.jsonl", row_index, f"Record serial tidak valid: {error}"))
                            record = None
                        if record is not None:
                            elapsed = envelope.get("logger_elapsed_s") or 0.0
                            timestamp = envelope["timestamp_local"]
                            formatted = writer.record(record, elapsed, timestamp)
                            normalized = normalize({**formatted, **record, "logger_timestamp_local": timestamp,
                                "logger_elapsed_s": elapsed, "_adapter": "dashboard-live-v2"})
                            key = semantic_key(normalized)
                            occurrence = seen[key]
                            seen[key] += 1
                            self.store.insert(db, sid, file_id, row_index, row_index, row_index, normalized, key, occurrence)
                            processed += 1
                    else:
                        source.seek(position)
                        if self.producer_done.is_set():
                            # The producer may have flushed its last chunk between
                            # our EOF read and setting this event. Check EOF again.
                            final_line = source.readline()
                            source.seek(position)
                            if not final_line or not final_line.endswith("\n"):
                                break
                            continue
                        self.producer_done.wait(0.02)
                    now = time.monotonic()
                    if now - last_flush >= INDEX_FLUSH_SECONDS:
                        has_new_records = processed > last_committed_processed
                        with self.lock:
                            self.current.update(records=processed,
                                index_pending_records=max(0, self.current["records_received"] - processed),
                                spool_pending_bytes=max(0, (writer.folder / "serial_raw.jsonl").stat().st_size - source.tell()))
                            cur_status = self.current.get("status")
                        status_changed = cur_status != last_committed_status
                        if has_new_records or status_changed:
                            if has_new_records:
                                writer.flush_index()
                            if now - last_progress >= PROGRESS_SECONDS or status_changed:
                                self._progress(db)
                                last_progress = now
                                last_committed_status = cur_status
                            else:
                                db.execute("UPDATE sessions SET revision=revision+1 WHERE id=?", (sid,))
                                db.commit()
                                self.store.notify_change()
                            last_committed_processed = processed
                        last_flush = now
                writer.flush_index()
                with self.lock:
                    self.current.update(records=processed, index_pending_records=0, spool_pending_bytes=0)
                self._progress(db)
        except Exception as error:
            self.worker_error = str(error)
            self.stop_event.set()

    def _run(self, initial_devices):
        connection = writer = worker = None
        buffer = bytearray()
        first_monotonic = None
        clock_origin = None
        final_state, final_message = "completed", "Perekaman selesai. Raw dan indeks telah disimpan."

        def consume(chunk, phase_override=None):
            nonlocal buffer, first_monotonic, clock_origin
            buffer.extend(chunk)
            while b"\n" in buffer:
                line, _, remainder = buffer.partition(b"\n")
                buffer = bytearray(remainder)
                text = line.rstrip(b"\r").decode("utf-8", errors="replace")
                for listener in self.line_listeners:
                    try:
                        listener(text)
                    except Exception:
                        pass  # a listener must never break capture
                now, timestamp = time.monotonic(), local_timestamp()
                try:
                    record = parse_serial(text)
                except (ValueError, TypeError):
                    record = None
                elapsed = now - first_monotonic if first_monotonic is not None else None
                writer.raw(text, phase_override or ("PROBE" if first_monotonic is None else "LOGGING"), timestamp, elapsed)
                with self.lock:
                    self.current["raw_lines"] = writer.raw_count
                if record is None:
                    continue
                if first_monotonic is None:
                    first_monotonic = now
                    with self.lock:
                        self.current["first_record_at"] = timestamp
                role_now = "UAV" if record.get("record_type") in UAV_RECORD_TYPES else "UGV"
                with self.lock:
                    prev_role = self.current.get("device_role")
                    self.current["device_role"] = role_now if not prev_role or prev_role == role_now else "MIXED"
                    self.current["records_received"] += 1
                    self.current["last_record_at"] = timestamp
                    self.current["index_pending_records"] = self.current["records_received"] - self.current["records"]
                    cur_status = self.current["status"]
                    cur_role = self.current.get("device_role")
                    cur_transport = self.current.get("transport")
                if cur_status in {"waiting", "reconnecting"}:
                    role_label = "UAV · SiK RX" if cur_role == "UAV" else "UGV"
                    mode_label = "BLE" if cur_transport == "ble" else "UART"
                    self.set_status("recording", f"Merekam {mode_label} ({role_label}); raw disimpan sebelum pengolahan indeks.")
                rx, run = record.get("rx_uptime_ms"), record.get("ugv_boot_id") or record.get("uav_boot_id")
                if isinstance(rx, (int, float)) and not isinstance(rx, bool):
                    if clock_origin is None or run != clock_origin[0] or rx < clock_origin[3]:
                        clock_origin = [run, now, rx, rx]
                    host_span, receiver_span = now - clock_origin[1], (rx - clock_origin[2]) / 1000
                    clock_origin[3] = rx
                    with self.lock:
                        self.current.update(clock_run=run, host_clock_span_s=round(host_span, 4),
                            receiver_clock_span_s=round(receiver_span, 4),
                            relative_clock_divergence_s=round(host_span - receiver_span, 4))
            if len(buffer) > self.settings.max_line_bytes:
                writer.raw(buffer.decode("utf-8", errors="replace"), "PARTIAL", local_timestamp(), None)
                buffer.clear()
                with self.lock:
                    self.current["partial_lines"] += 1
                    self.current["raw_lines"] = writer.raw_count
            writer.flush_raw()

        try:
            writer = ArchiveWriter(self.settings.root, Path(self.current["folder"]))
            file_id = self.store.add_file(self.current["session_id"], writer.folder / "serial_raw.jsonl")
            worker = threading.Thread(target=self._index_spool, args=(writer, file_id), name="ugv-index", daemon=True)
            worker.start()
            while not self.stop_event.is_set():
                with self.lock:
                    cur_duration = self.current["duration"]
                    cur_transport = self.current.get("transport", "serial")
                    cur_port = self.current["port"]
                    cur_disconnections = self.current.get("disconnections")
                    cur_serial_number = self.current.get("serial_number")
                if first_monotonic is not None and cur_duration and time.monotonic() - first_monotonic >= cur_duration:
                    break
                if connection is None:
                    transport = cur_transport
                    if transport == "ble":
                        target = cur_port
                        try:
                            factory = self.ble_factory or BleLineStream
                            connection = factory(target)
                            with self.lock:
                                self._active_connection = connection
                            self.set_status(
                                "waiting" if first_monotonic is None else "reconnecting",
                                "Tersambung via BLE NUS; menunggu record UGV.",
                                port=target,
                            )
                            writer.event("port_opened", f"BLE NUS {target}")
                        except (OSError, ValueError) as error:
                            if first_monotonic is None and not cur_disconnections:
                                raise ValueError(f"Koneksi BLE {target} tidak dapat dibuka. {error}") from error
                            self.set_status("reconnecting", f"Menghubungkan ulang BLE ke {target}...", port=target)
                            self.stop_event.wait(0.5)
                            continue
                    else:
                        candidates = self.ports()
                        target, serial_number = cur_port, cur_serial_number
                        if serial_number:
                            match = next((p for p in candidates if p.get("serial_number") == serial_number), None)
                            target = match["device"] if match else target
                        if not target:
                            match = next((p for p in candidates if p["device"] not in initial_devices), None)
                            if match:
                                target = match["device"]
                                with self.lock:
                                    self.current["serial_number"] = match.get("serial_number")
                        if target and target in {p["device"] for p in candidates}:
                            try:
                                if self.serial_factory:
                                    connection = self.serial_factory(target)
                                else:
                                    import serial
                                    connection = serial.Serial()
                                    connection.port = target
                                    connection.baudrate = 115200
                                    connection.timeout = 0.05
                                    connection.write_timeout = 1
                                    connection.dtr = False
                                    connection.rts = False
                                    connection.open()
                                self.set_status("waiting" if first_monotonic is None else "reconnecting", "Port terbuka; menunggu record UGV/UAV.", port=target)
                                with self.lock:
                                    self._active_connection = connection
                                writer.event("port_opened", f"Serial {target} @ 115200")
                            except (OSError, ValueError) as error:
                                raise ValueError(f"Port {target} tidak dapat dibuka. Tutup logger/monitor lain. {error}") from error
                    if connection is None:
                        self.stop_event.wait(0.25)
                        continue
                try:
                    pending = max(0, connection.in_waiting)
                    chunk = connection.read(max(1024, min(pending, 16384)))
                    with self.lock:
                        self.current["serial_pending_bytes"] = max(0, connection.in_waiting)
                except (OSError, ValueError) as error:
                    if buffer:
                        writer.raw(buffer.decode("utf-8", errors="replace"), "PARTIAL", local_timestamp(), None)
                        buffer.clear()
                        writer.flush_raw()
                        with self.lock:
                            self.current["partial_lines"] += 1
                            self.current["raw_lines"] = writer.raw_count
                    with self.lock:
                        self._active_connection = None
                        next_disconnections = self.current["disconnections"] + 1
                    connection.close()
                    connection = None
                    self.set_status("reconnecting", "Koneksi terputus; raw tersimpan. Menunggu UGV kembali.",
                                    disconnections=next_disconnections)
                    writer.event("disconnected", str(error))
                    continue
                if chunk:
                    consume(chunk)
            if connection is not None:
                try:
                    pending = max(0, connection.in_waiting)
                    with self.lock:
                        self.current["stop_pending_serial_bytes"] = pending
                        self.current["drain_limit_reached"] = pending > MAX_STOP_DRAIN_BYTES
                    remaining = min(pending, MAX_STOP_DRAIN_BYTES)
                    deadline = time.monotonic() + 2
                    while remaining and time.monotonic() < deadline:
                        chunk = connection.read(min(remaining, 16384))
                        if not chunk:
                            break
                        consume(chunk, "DRAIN")
                        remaining -= len(chunk)
                        with self.lock:
                            self.current["drained_bytes"] += len(chunk)
                    if remaining:
                        with self.lock:
                            self.current["drain_limit_reached"] = True
                    with self.lock:
                        self.current["serial_pending_bytes"] = max(0, connection.in_waiting)
                except (OSError, ValueError):
                    pass
        except Exception as error:
            final_state, final_message = "failed", str(error)
        finally:
            with self.lock:
                self._active_connection = None
            if connection:
                connection.close()
            if writer:
                if buffer:
                    writer.raw(buffer.decode("utf-8", errors="replace"), "PARTIAL", local_timestamp(), None)
                    with self.lock:
                        self.current["partial_lines"] += 1
                writer.flush_raw(force=True)
                with self.lock:
                    self.current["raw_lines"] = writer.raw_count
                self.set_status("draining", "Akuisisi berhenti; menyelesaikan CSV dan indeks dari raw spool.")
            self.producer_done.set()
            if worker:
                worker.join()
            if self.worker_error:
                final_state, final_message = "failed", "Raw tersimpan; pengolahan indeks gagal: " + self.worker_error
            if writer:
                writer.event(final_state, final_message)
                writer.close()
            self.set_status(final_state, final_message, ended_at=local_timestamp())
            if final_state == "failed":
                self.store.add_issue(self.current["session_id"], "ERROR", "capture", None, final_message)
            with self.store.connect() as db:
                self._progress(db)
            if writer:
                for path in writer.folder.iterdir():
                    if path.is_file():
                        self.store.add_file(self.current["session_id"], path, sha256=file_hash(path), size=path.stat().st_size)

    def close(self):
        self.stop()
        if self.thread and self.thread.is_alive():
            self.thread.join()
