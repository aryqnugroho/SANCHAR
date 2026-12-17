"""Loopback-only HTTP API and static client, using the Python standard library."""
import csv
import gzip
import html
import io
import json
import math
import mimetypes
import re
import shutil
import threading
import time
import urllib.error
import urllib.request
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .accel import active_engine, clear_cache as clear_accel_cache, export_csv_ndjson
from .analysis import summarize, summarize_wifi_rssi_pdr_corpus
from .capture import CaptureService
from .config import Settings
from .importers import ImportService
from .ota import OtaService
from .plot_export import get_export_capabilities, render_figure, render_session_figures_zip
from .store import Store, filter_node_pins, sanitize_map_pins

MAP_TILE_PROVIDERS = {
    "osm": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "esri_sat": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
}
TILE_CACHE_LOCK = threading.Lock()


def _tile_mime(raw):
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if raw.startswith(b"RIFF") and b"WEBP" in raw[:16]:
        return "image/webp"
    return None


def _fetch_map_tile(settings, provider, z, x, y):
    if provider not in MAP_TILE_PROVIDERS or not (0 <= z <= 19):
        raise ValueError("Provider atau zoom level tile tidak valid.")
    limit = 1 << z
    if not (0 <= x < limit and 0 <= y < limit):
        raise ValueError("Koordinat tile di luar rentang zoom.")
    cache_path = settings.data / "tile_cache" / provider / str(z) / str(x) / f"{y}.tile"
    if cache_path.is_file():
        raw = cache_path.read_bytes()
        mime = _tile_mime(raw)
        if mime:
            return raw, mime, "HIT"
    url = MAP_TILE_PROVIDERS[provider].format(z=z, x=x, y=y)
    req = urllib.request.Request(url, headers={"User-Agent": "SANCHAR-WSN-UGV-UAV-Dashboard/1.0 (local-research)"})
    try:
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            raw = resp.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            return None, None, "TOO_LARGE"
        mime = _tile_mime(raw)
        if not mime:
            return None, None, "INVALID"
        with TILE_CACHE_LOCK:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = cache_path.with_suffix(".tmp")
            tmp.write_bytes(raw)
            tmp.replace(cache_path)
        return raw, mime, "MISS"
    except (urllib.error.URLError, TimeoutError, OSError):
        return None, None, "OFFLINE"


_sanitize_map_pins = sanitize_map_pins


class ConflictError(RuntimeError):
    """Raised when a session cannot be deleted while live capture is active."""


def is_deletable_session_dir(settings, source_path, roots=None):
    """Allow permanent disk deletion only for strict subdirectories of managed capture/import roots."""
    if not source_path:
        return False
    raw_path = Path(source_path)
    if raw_path.is_symlink():
        return False
    try:
        target = raw_path.resolve()
    except OSError:
        return False
    if not target.is_dir():
        return False
    if roots is None:
        roots = (settings.results.resolve(), (settings.data / "imports").resolve())
    return any(target != root and target.is_relative_to(root) for root in roots)


class _SummaryCache(OrderedDict):
    def __init__(self, raw_cache, raw_lock):
        super().__init__()
        self._raw_cache = raw_cache
        self._raw_lock = raw_lock

    def clear(self):
        super().clear()
        with self._raw_lock:
            self._raw_cache.clear()
        clear_accel_cache()


class Application:
    def __init__(self, settings=None):
        self.settings = settings or Settings.local()
        self.store = Store(self.settings)
        self.store.recover()
        self.imports = ImportService(self.store)
        self.imports.recover_captures()
        self.capture = CaptureService(self.store)
        self.ota = OtaService(self.capture, self.settings.data / "ota_key.txt")
        self.stopped = threading.Event()
        self._raw_session_cache = OrderedDict()
        self._raw_cache_lock = threading.Lock()
        self.cache = _SummaryCache(self._raw_session_cache, self._raw_cache_lock)
        self.cache_lock = threading.Lock()
        self._sessions_cache = None
        self._sessions_lock = threading.Lock()
        self._corpus_rssi_pdr_cache = None
        self._corpus_lock = threading.Lock()

    def _summary_entry(self, sid, filters):
        revision = self.store.session(sid)["revision"]
        key = (sid, revision, json.dumps(filters, sort_keys=True))
        with self.cache_lock:
            if key in self.cache:
                self.cache.move_to_end(key)
                return self.cache[key]
        result = summarize(self.store, sid, filters, _cache=self._raw_session_cache, _cache_lock=self._raw_cache_lock)
        encoded = json.dumps(redact(result), ensure_ascii=False, allow_nan=False).encode()
        entry = {"summary": result, "json": encoded, "gzip": None}
        with self.cache_lock:
            self.cache[key] = entry
            while len(self.cache) > 12:
                self.cache.popitem(last=False)
        return entry

    def summary(self, sid, filters):
        return self._summary_entry(sid, filters)["summary"]

    def summary_payload(self, sid, filters, accept_gzip=False):
        entry = self._summary_entry(sid, filters)
        if accept_gzip and len(entry["json"]) >= 1024:
            if entry["gzip"] is None:
                compressed = gzip.compress(entry["json"], compresslevel=5)
                with self.cache_lock:
                    if entry["gzip"] is None:
                        entry["gzip"] = compressed
            return entry["gzip"], True
        return entry["json"], False

    def sessions_payload(self, accept_gzip=False):
        seq = self.store.change_seq()
        bucket = int(time.monotonic() // 5)
        with self._sessions_lock:
            cached = self._sessions_cache
            if cached is not None and cached["seq"] == seq and cached["bucket"] == bucket:
                if accept_gzip and len(cached["json"]) >= 1024:
                    if cached["gzip"] is None:
                        cached["gzip"] = gzip.compress(cached["json"], compresslevel=5)
                    return cached["gzip"], True
                return cached["json"], False
        sessions = self.store.sessions()
        refcounts = self.store.source_path_refcounts()
        roots = (self.settings.results.resolve(), (self.settings.data / "imports").resolve())
        for item in sessions:
            sp = item.get("source_path")
            item["can_delete_files"] = is_deletable_session_dir(self.settings, sp, roots=roots) and refcounts.get(sp, 0) <= 1
        encoded = json.dumps(redact(sessions), ensure_ascii=False, allow_nan=False).encode()
        entry = {"seq": seq, "bucket": bucket, "json": encoded, "gzip": None}
        if accept_gzip and len(encoded) >= 1024:
            entry["gzip"] = gzip.compress(encoded, compresslevel=5)
        with self._sessions_lock:
            self._sessions_cache = entry
        if accept_gzip and entry["gzip"] is not None:
            return entry["gzip"], True
        return encoded, False

    def wifi_rssi_pdr_corpus(self):
        seq = self.store.change_seq()
        with self._corpus_lock:
            cached = self._corpus_rssi_pdr_cache
            if cached is not None and cached[0] == seq:
                return cached[1]
        data = redact(summarize_wifi_rssi_pdr_corpus(self.store))
        with self._corpus_lock:
            self._corpus_rssi_pdr_cache = (seq, data)
        return data

    def get_saved_map_pins(self):
        profiles = self.store.get_saved_map_pin_profiles()
        recent = []
        for item in self.store.sessions_with_map_pins(limit=12):
            pins = item["map_pins"]
            recent.append({
                "id": item["id"],
                "name": item["name"],
                "captured_at": item["captured_at"],
                "node_pin_count": sum(1 for k in pins if k.startswith("node_")),
                "total_pin_count": len(pins),
                "map_pins": pins,
            })
        return {
            "auto_apply_nodes": profiles["auto_apply_nodes"],
            "default_pins": profiles["default_pins"],
            "presets": profiles["presets"],
            "recent_sessions": recent,
        }

    def update_saved_map_pins(self, data):
        self.store.update_saved_map_pin_profiles(
            auto_apply_nodes=data["auto_apply_nodes"] if "auto_apply_nodes" in data else None,
            default_pins=data["default_pins"] if "default_pins" in data else None,
            save_preset=data["save_preset"] if "save_preset" in data else None,
            delete_preset=data["delete_preset"] if "delete_preset" in data else None,
        )
        return self.get_saved_map_pins()

    def delete_session(self, sid, delete_files=False):
        session = self.store.session(sid)
        live = self.capture.status()
        if (live.get("active") and live.get("session_id") == sid) or session.get("status") in {"waiting", "recording", "reconnecting", "stopping", "draining"}:
            raise ConflictError("Hentikan perekaman live terlebih dahulu sebelum menghapus sesi ini.")
        source_path = session.get("source_path")
        can_del = is_deletable_session_dir(self.settings, source_path) and self.store.source_path_refcount(source_path, exclude_session_id=sid) == 0
        self.store.delete_index(sid)
        with self.cache_lock:
            for key in [k for k in self.cache if k[0] == sid]:
                del self.cache[key]
        with self._raw_cache_lock:
            self._raw_session_cache.pop(sid, None)
        clear_accel_cache()
        with self._sessions_lock:
            self._sessions_cache = None
        files_deleted = False
        note = None
        if delete_files:
            if can_del:
                shutil.rmtree(Path(source_path).resolve())
                files_deleted = True
            else:
                self.store.dismiss_source(source_path, session.get("fingerprint"))
                note = "Folder sumber berada di luar direktori sesi terkelola atau masih dipakai sesi lain; hanya riwayat yang dihapus."
        else:
            self.store.dismiss_source(source_path, session.get("fingerprint"))
        return {"deleted": True, "id": sid, "files_deleted": files_deleted, "note": note}

    def close(self):
        self.stopped.set()
        self.store.notify_change()
        self.capture.close()
        self.imports.close()


def csv_safe(value):
    text = "" if value is None else str(value)
    return "'" + text if text.lstrip().startswith(("=", "+", "-", "@", "\t", "\r")) else text


_SECRET_KEYS = frozenset({"password", "secret", "token", "ssid"})
_SECRET_SUFFIXES = ("_password", "_secret", "_token", "_ssid")
_SECRET_HINT_RE = re.compile(r"password|secret|token|ssid|\\u", re.IGNORECASE)


def redact(value):
    """Mask display/export secrets without changing immutable raw input files."""
    if value is None or type(value) in (int, float, bool):
        return value
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            low = str(key).lower()
            if low in _SECRET_KEYS or low.endswith(_SECRET_SUFFIXES):
                out[key] = "[REDACTED]"
            else:
                out[key] = redact(item)
        return out
    if isinstance(value, list):
        return [redact(item) for item in value]
    if isinstance(value, str):
        stripped = value.lstrip()
        if stripped.startswith(("{", "[")) and _SECRET_HINT_RE.search(value):
            try:
                return json.dumps(redact(json.loads(value)), ensure_ascii=False)
            except ValueError:
                pass
    return value


def report_html(summary):
    summary = redact(summary)
    session = summary["session"]
    escape = lambda value: html.escape(str(value if value is not None else "N/A"))
    rows = "".join(
        f"<tr><td>{escape(q['node_name'])}</td><td>{escape(q['run'])}</td><td>{escape(q['boot_id'])}</td>"
        f"<td>{q['unique']}/{q['expected']}</td>"
        f"<td>{escape(round(q['pdr']['value'], 2) if q['pdr']['value'] is not None else None)}%</td>"
        f"<td>{escape(round(q['plr']['value'], 2) if q['plr']['value'] is not None else None)}%</td>"
        f"<td>{escape(round(q['throughput']['value'], 1) if q['throughput']['value'] is not None else None)} bit/s</td>"
        f"<td>{escape(q['firmware_pdr'])}%</td></tr>"
        for q in summary["qos"]
    )
    sik = summary.get("sik") or {}
    sik_link = sik.get("link") or {}
    sik_ov = sik.get("overview") or {}
    sik_pdr = (sik_ov.get("pdr") or {}).get("value")
    sik_plr = (sik_ov.get("plr") or {}).get("value")
    sik_thr = (sik_ov.get("throughput") or {}).get("value")
    sik_rssi = (sik.get("rssi") or {}).get("latest") or {}
    sik_ugv_rssi = round(sik_rssi["ugv_rssi_dbm"], 1) if sik_rssi.get("ugv_rssi_dbm") is not None else None
    sik_uav_rssi = round(sik_rssi["uav_rssi_dbm"], 1) if sik_rssi.get("uav_rssi_dbm") is not None else None
    sik_noise = round(sik_rssi["noise_dbm"], 1) if sik_rssi.get("noise_dbm") is not None else None
    sik_snr = round(sik_rssi["snr_db"], 1) if sik_rssi.get("snr_db") is not None else None
    sik_owd = (sik_ov.get("owd") or {}).get("value")
    sik_owd_text = f"{round(sik_owd, 1)} ms (GPS UTC)" if sik_owd is not None else "NOT MEASURED"
    sik_html = (
        f"<p>Status link: <strong>{escape(sik_link.get('state', 'NOT MEASURED'))}</strong> ({escape(sik_link.get('source', 'NONE'))}). "
        f"Unique/expected: {sik_ov.get('unique_rx', 0)}/{sik_ov.get('expected', 0)}, "
        f"UGV TX frames: {sik_ov.get('ugv_tx_frames', 0)}, "
        f"PDR: {escape(round(sik_pdr, 2) if sik_pdr is not None else None)}%, "
        f"PLR: {escape(round(sik_plr, 2) if sik_plr is not None else None)}%, "
        f"Throughput: {escape(round(sik_thr, 1) if sik_thr is not None else None)} bit/s, "
        f"OWD: {escape(sik_owd_text)}, "
        f"IAT mean: {escape(round(sik_ov['iat_mean_ms'], 1) if sik_ov.get('iat_mean_ms') is not None else None)} ms, "
        f"SiK RSSI (UGV/UAV): {escape(sik_ugv_rssi)} / {escape(sik_uav_rssi)} dBm, "
        f"Noise / SNR: {escape(sik_noise)} dBm / {escape(sik_snr)} dB, "
        f"CRC errors: {escape(sik_ov.get('crc_errors', 0))}, "
        f"Framing errors: {escape(sik_ov.get('framing_errors', 0))}.</p>"
    )
    da = summary.get("distance_analysis") or {}
    h2 = da.get("hop2") or {}
    h1 = da.get("hop1") or {}
    dist_sections = []
    if h2.get("has_data"):
        h2_rows = "".join(
            f"<tr><td>{escape(b['label'])}</td><td>{b['count']}</td>"
            f"<td>{escape(b.get('ugv_rssi_mean'))} dBm</td><td>{escape(b.get('uav_rssi_mean'))} dBm</td>"
            f"<td>{escape(b.get('snr_mean'))} dB</td><td>{escape(b.get('pdr_mean'))}%</td>"
            f"<td>{escape(b.get('throughput_mean'))} bit/s</td><td>{escape(b.get('owd_mean'))} ms</td></tr>"
            for b in (h2.get("bins") or [])
        )
        dist_sections.append(
            f"<h3>Hop 2 · UGV ↔ UAV (SiK 433 MHz, r_ugv_rssi={escape((h2.get('correlations') or {}).get('ugv_rssi'))})</h3>"
            f"<table><thead><tr><th>Interval Jarak</th><th>Sampel</th><th>UGV RSSI</th><th>UAV RSSI</th><th>SNR</th><th>PDR</th><th>Throughput</th><th>OWD</th></tr></thead>"
            f"<tbody>{h2_rows}</tbody></table>"
        )
    if h1.get("has_data"):
        h1_rows = "".join(
            f"<tr><td>{escape(b['label'])}</td><td>{b['count']}</td>"
            f"<td>{escape(b.get('rssi_mean'))} dBm</td><td>{escape(b.get('pdr_mean'))}%</td>"
            f"<td>{escape(b.get('throughput_mean'))} bit/s</td></tr>"
            for b in (h1.get("bins") or [])
        )
        dist_sections.append(
            f"<h3>Hop 1 · WSN Node ↔ UGV (Wi-Fi 2.4 GHz, pin manual USER PROVIDED / GNSS)</h3>"
            f"<table><thead><tr><th>Interval Jarak</th><th>Sampel</th><th>Wi-Fi RSSI</th><th>PDR</th><th>Throughput</th></tr></thead>"
            f"<tbody>{h1_rows}</tbody></table>"
        )
    dist_html = f"<h2>Analisis Jarak vs Kualitas Komunikasi</h2>{''.join(dist_sections)}" if dist_sections else ""
    issues = "".join(f"<li>{escape(i['severity'])}: {escape(i['message'])}</li>" for i in summary["issues"])
    return f"""<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>SANCHAR | Laporan {escape(session['name'])}</title><link rel="stylesheet" href="/report.css">
    <body><main><button data-print>Cetak / Simpan PDF</button><p>SANCHAR · LAPORAN PENGUJIAN</p><h1>{escape(session['name'])}</h1>
    <p>Data diambil: {escape(session['captured_at'])} — {escape(session['last_data_at'])}</p><p>Status: {escape(session['status'])}. Sumber: {escape(session['source_path'])}</p>
    <h2>Ringkasan</h2><p>{summary['overview']['telemetry']} paket teramati; {summary['overview']['observed_nodes']} node teramati; {summary['overview']['unique']} paket unik WSN dalam window impor.</p>
    <h2>QoS WSN → UGV per node / boot / run</h2><table><thead><tr><th>Node</th><th>UGV boot</th><th>Node boot</th><th>Unique/expected</th><th>PDR window</th><th>PLR</th><th>Throughput</th><th>PDR firmware</th></tr></thead><tbody>{rows or '<tr><td colspan="8">NOT MEASURED — tidak ada telemetry valid.</td></tr>'}</tbody></table>
    <h2>Link SiK Radio 433 MHz (UGV → UAV) &amp; QoS</h2>{sik_html}{dist_html}
    <h2>Konektivitas dan storage</h2><p>{len(summary['connectivity']['series'])} sampel zona; {summary['overview']['zone_transitions']} transisi teramati. Queue dropped maksimum: {escape(summary['storage']['queue_dropped_max'])}; write errors maksimum: {escape(summary['storage']['write_errors_max'])}.</p>
    <p>{escape(summary['storage']['reconciliation'])}</p><h2>Kualitas data</h2><ul>{issues or '<li>Tidak ditemukan kegagalan parsing yang tercatat. Kelengkapan eksperimen belum dapat disimpulkan hanya dari hasil ini.</li>'}</ul>
    <h2>Metodologi dan batasan</h2><p>PDR = unique accepted/out-of-order / (sequence tertinggi − terendah + 1) × 100. Window impor dapat berbeda dari counter UGV. Duplicate dan OUTSIDE_WINDOW tidak menambah unique. Throughput adalah byte payload/frame unik × 8 / durasi positif. IAT memakai timestamp monotonic penerima. OWD: {escape((summary.get('methodology') or {}).get('owd', 'NOT MEASURED'))}. Zona adalah konektivitas, bukan koordinat fisik.</p>
    <p>Filter: {escape(json.dumps(summary['filters'], ensure_ascii=False))}. Versi analisis: dashboard-2. Metadata eksperimen: {escape(json.dumps(session['metadata'], ensure_ascii=False))}</p>
    </main><script src="/report.js"></script></body></html>"""


def make_handler(application):
    app = application
    public = Path(__file__).resolve().parents[2] / "frontend"

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def handle(self):
            try:
                super().handle()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

        def log_message(self, fmt, *args):
            if args and str(args[0]).startswith(("GET /api/events", "GET /api/live", "GET /api/sessions", "GET /api/map/tile/")):
                return
            super().log_message(fmt, *args)

        def _accepts_gzip(self):
            return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

        def respond(self, body, status=200, content_type="application/json; charset=utf-8", headers=None, precompressed=False):
            extra_headers = dict(headers or {})
            if isinstance(body, (dict, list)):
                body = json.dumps(redact(body), ensure_ascii=False, allow_nan=False).encode()
            elif isinstance(body, str):
                body = body.encode()
            is_compressible = content_type.startswith(("application/json", "application/javascript", "text/javascript", "image/svg+xml", "text/"))
            if precompressed:
                extra_headers.setdefault("Content-Encoding", "gzip")
                extra_headers.setdefault("Vary", "Accept-Encoding")
            elif is_compressible and len(body) >= 1024 and self._accepts_gzip():
                body = gzip.compress(body, compresslevel=5)
                extra_headers["Content-Encoding"] = "gzip"
                extra_headers["Vary"] = "Accept-Encoding"
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'")
            for key, value in extra_headers.items():
                self.send_header(key, value)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def send_error(self, code, message=None, explain=None):
            if str(getattr(self, "path", "")).startswith("/api/"):
                detail = str(message or explain or f"HTTP {code}").strip()
                return self.respond({"error": detail, "status": code}, status=code)
            return super().send_error(code, message, explain)

        def body_json(self, max_bytes=65536):
            size = int(self.headers.get("Content-Length", 0))
            if size > max_bytes or size < 0:
                raise ValueError("Request JSON terlalu besar.")
            result = json.loads(self.rfile.read(size) or b"{}")
            if not isinstance(result, dict):
                raise ValueError("Request harus berupa objek JSON.")
            return result

        def dispatch(self):
            try:
                host = urlsplit("http://" + self.headers.get("Host", "")).hostname
                if host not in {"127.0.0.1", "localhost", "::1"}:
                    return self.respond({"error": "Server hanya menerima akses localhost."}, 403)
                origin = self.headers.get("Origin")
                if origin and origin != "http://" + self.headers.get("Host", ""):
                    return self.respond({"error": "Origin tidak diizinkan."}, 403)
                url = urlsplit(self.path)
                path = url.path
                query = {k: v[-1] for k, v in parse_qs(url.query).items()}
                if path == "/api/health":
                    return self.respond({"ok": True, "version": "dashboard-2", "local_only": True, "engine": active_engine()})
                if path == "/api/export/capabilities" and self.command == "GET":
                    return self.respond(get_export_capabilities())
                if path == "/api/analytics/wifi-rssi-pdr" and self.command == "GET":
                    return self.respond(app.wifi_rssi_pdr_corpus())
                if self.command == "GET" and path == "/api/events":
                    return self.events()
                if path == "/api/sessions" and self.command == "GET":
                    payload, is_gz = app.sessions_payload(accept_gzip=self._accepts_gzip())
                    return self.respond(payload, precompressed=is_gz)
                if path == "/api/map/pins/saved" and self.command == "GET":
                    return self.respond(app.get_saved_map_pins())
                if path == "/api/map/pins/saved" and self.command == "PUT":
                    return self.respond(app.update_saved_map_pins(self.body_json()))
                if path == "/api/serial/ports" and self.command == "GET":
                    return self.respond(app.capture.ports())
                if path == "/api/ble/devices" and self.command == "GET":
                    timeout = float(query["timeout"]) if query.get("timeout") else 4.0
                    return self.respond(app.capture.ble_devices(timeout_s=min(max(timeout, 1.0), 12.0)))
                if path == "/api/live" and self.command == "GET":
                    return self.respond(app.capture.status())
                if path == "/api/live/start" and self.command == "POST":
                    data = self.body_json()
                    name = str(data.get("name") or "")[:120]
                    duration = float(data["duration"]) if data.get("duration") else None
                    transport = str(data.get("transport") or "serial")
                    return self.respond(app.capture.start(data.get("port") or None, name, duration, transport=transport), 201)
                if path == "/api/live/stop" and self.command == "POST":
                    self.body_json()
                    return self.respond(app.capture.stop())
                if path == "/api/live/command" and self.command == "POST":
                    data = self.body_json()
                    return self.respond(app.capture.send_command(data.get("command")))
                if path == "/api/ota/status" and self.command == "GET":
                    return self.respond(app.ota.status())
                if path == "/api/ota/release" and self.command == "POST":
                    size = int(self.headers.get("Content-Length", 0))
                    if not 0 < size <= 2_000_000:
                        raise ValueError("Ukuran image firmware harus 1..2.000.000 byte.")
                    image = self.rfile.read(size)
                    return self.respond(app.ota.start(str(query.get("target") or ""), int(query.get("version") or 0), image), 202)
                if path == "/api/ota/cancel" and self.command == "POST":
                    self.body_json()
                    return self.respond(app.ota.abort())
                if path == "/api/repository/scan" and self.command == "POST":
                    self.body_json()
                    return self.respond(app.imports.scan(), 202)
                if path == "/api/imports" and self.command == "POST":
                    data = self.body_json()
                    return self.respond(app.imports.create_upload(str(data.get("name") or "Impor pengujian")[:120]), 201)
                match = re.fullmatch(r"/api/imports/([a-f0-9]{32})(/complete)?", path)
                if match and self.command == "PUT" and not match[2]:
                    app.imports.save_upload(match[1], query.get("name", ""), self.rfile, int(self.headers.get("Content-Length", "0")))
                    return self.respond(app.imports.job(match[1]))
                if match and self.command == "POST" and match[2]:
                    self.body_json()
                    return self.respond(app.imports.finish_upload(match[1]), 202)
                match = re.fullmatch(r"/api/jobs/([a-f0-9]{32})", path)
                if match and self.command == "GET":
                    return self.respond(app.imports.job(match[1]))
                match = re.fullmatch(r"/api/sessions/([a-f0-9]{32})(?:/(analysis|records|export/figure|export))?", path)
                if match:
                    sid, operation = match.groups()
                    session = app.store.session(sid)
                    if self.command == "POST" and operation == "export/figure":
                        spec = self.body_json(max_bytes=8_000_000)
                        payload, mime, filename = render_figure(spec)
                        return self.respond(
                            payload,
                            content_type=mime,
                            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
                        )
                    if self.command == "PATCH" and operation is None:
                        data = self.body_json()
                        patch_values = {}
                        if "name" in data:
                            raw_name = str(data.get("name") or "").strip()
                            if not raw_name:
                                raise ValueError("Nama pengujian tidak boleh kosong.")
                            patch_values["name"] = raw_name[:120]
                        metadata_patch = {}
                        if "notes" in data:
                            metadata_patch["user_notes"] = str(data.get("notes") or "")[:5000]
                            metadata_patch["notes_origin"] = "USER PROVIDED"
                        if "map_pins" in data:
                            sanitized_pins = sanitize_map_pins(data.get("map_pins"))
                            metadata_patch["map_pins"] = sanitized_pins
                            if filter_node_pins(sanitized_pins):
                                app.store.sync_default_node_pins(sanitized_pins)
                        app.store.update_session_metadata(sid, metadata_patch, **patch_values)
                        return self.respond(app.store.session(sid))
                    if self.command == "DELETE" and operation is None:
                        delete_files = query.get("delete_files", "").lower() in {"1", "true", "yes"}
                        if int(self.headers.get("Content-Length", 0)) > 0:
                            body = self.body_json()
                            if "delete_files" in body:
                                delete_files = bool(body.get("delete_files"))
                        return self.respond(app.delete_session(sid, delete_files=delete_files))
                    if self.command == "GET":
                        if operation == "records":
                            offset = max(0, int(query.get("offset", 0)))
                            limit = max(1, min(250, int(query.get("limit", 50))))
                            return self.respond(app.store.records(sid, query, offset, limit))
                        if operation == "export":
                            return self.export(sid, query)
                        if operation == "analysis":
                            payload, is_gz = app.summary_payload(sid, query, accept_gzip=self._accepts_gzip())
                            return self.respond(payload, precompressed=is_gz)
                        return self.respond(session)
                match = re.fullmatch(r"/api/map/tile/([a-z_]+)/(\d{1,2})/(\d+)/(\d+)\.png", path)
                if match and self.command in {"GET", "HEAD"}:
                    provider, z, x, y = match[1], int(match[2]), int(match[3]), int(match[4])
                    raw, mime, cache_state = _fetch_map_tile(app.settings, provider, z, x, y)
                    if raw is None:
                        return self.respond(b"", status=204, content_type="image/png", headers={"X-Tile-Cache": cache_state})
                    return self.respond(raw, content_type=mime, headers={"Cache-Control": "public, max-age=86400", "X-Tile-Cache": cache_state})
                if path.startswith("/api/"):
                    return self.respond({"error": "Endpoint tidak ditemukan."}, 404)
                if self.command not in {"GET", "HEAD"}:
                    return self.respond({"error": "Metode tidak didukung."}, 405)
                relative = path.lstrip("/") or "index.html"
                target = (public / relative).resolve()
                if not target.is_relative_to(public.resolve()) or not target.is_file():
                    return self.respond({"error": "File tidak ditemukan."}, 404)
                kind = mimetypes.guess_type(target)[0] or "application/octet-stream"
                if target.suffix == ".js":
                    kind = "text/javascript"
                return self.respond(target.read_bytes(), content_type=kind + ("; charset=utf-8" if kind.startswith("text/") else ""))
            except ConflictError as error:
                self.respond({"error": str(error)}, 409)
            except (KeyError, FileNotFoundError) as error:
                self.respond({"error": str(error)}, 404)
            except (ValueError, FileExistsError, zipfile_error()) as error:
                self.close_connection = True
                self.respond({"error": str(error)}, 400)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass
            except Exception as error:
                self.close_connection = True
                self.respond({"error": "Operasi gagal: " + str(error)}, 500)

        def events(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()
            previous = None
            last_seq = -1
            cached_sessions = None
            idle_ticks = 0
            try:
                while not app.stopped.is_set():
                    cur_seq = app.store.change_seq()
                    if cached_sessions is None or cur_seq != last_seq or idle_ticks >= 5:
                        cached_sessions = app.store.session_revisions()
                        last_seq = cur_seq
                        idle_ticks = 0
                    else:
                        idle_ticks += 1
                    live = app.capture.status()
                    current = json.dumps({"live": live, "sessions": cached_sessions}, sort_keys=True)
                    if current != previous:
                        self.wfile.write(("event: update\ndata: " + current + "\n\n").encode())
                        previous = current
                    else:
                        self.wfile.write(b": heartbeat\n\n")
                    self.wfile.flush()
                    app.store.wait_for_change(cur_seq, timeout=1.0, stop_event=app.stopped)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass
            self.close_connection = True

        def export(self, sid, filters):
            kind = filters.get("format", "json")
            if kind == "figures_zip":
                payload = render_session_figures_zip(
                    app.summary(sid, filters),
                    filters,
                    corpus_rssi_pdr=app.wifi_rssi_pdr_corpus(),
                )
                return self.respond(
                    payload,
                    content_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="sanchar-figures-{sid[:8]}.zip"'},
                )
            if kind == "html":
                return self.respond(report_html(app.summary(sid, filters)), content_type="text/html; charset=utf-8")
            if kind == "json":
                payload, is_gz = app.summary_payload(sid, filters, accept_gzip=self._accepts_gzip())
                return self.respond(payload, headers={"Content-Disposition": f'attachment; filename="ugv-{sid[:8]}.json"'}, precompressed=is_gz)
            if kind != "csv":
                raise ValueError("Format ekspor harus CSV, JSON, HTML, atau Paket Grafik ZIP.")
            if active_engine() == "rust":
                ndjson = b"\n".join(app.store.iter_raw_blobs(sid, filters))
                accept_gz = self._accepts_gzip()
                payload = export_csv_ndjson(ndjson, compress_gzip=accept_gz)
                return self.respond(payload, content_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="ugv-{sid[:8]}.csv"'}, precompressed=accept_gz)
            output = io.StringIO(newline="")
            fields = ["record_type", "ugv_boot_id", "node_id", "boot_id", "rx_uptime_ms", "logger_timestamp_local", "status", "seq", "pdr_est_pct", "raw_json"]
            writer = csv.DictWriter(output, fields)
            writer.writeheader()
            for record in app.store.iter_data(sid, filters):
                record = redact(record)
                writer.writerow({key: csv_safe(json.dumps(record, ensure_ascii=False) if key == "raw_json" else record.get(key)) for key in fields})
            return self.respond("\ufeff" + output.getvalue(), content_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="ugv-{sid[:8]}.csv"'})

        do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = dispatch

    return Handler


def zipfile_error():
    from zipfile import BadZipFile
    return BadZipFile


def serve(port=8765, settings=None, scan=True):
    app = Application(settings)
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(app))
    server.daemon_threads = True
    if scan:
        app.imports.scan()
    print(f"SANCHAR: http://127.0.0.1:{server.server_port}", flush=True)
    print("UART hanya dibuka setelah Anda menekan Mulai monitoring. Ctrl+C untuk berhenti.", flush=True)
    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        app.close()
        server.server_close()
