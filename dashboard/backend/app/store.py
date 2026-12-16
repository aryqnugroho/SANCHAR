import json
import math
import re
import sqlite3
import threading
import uuid
from contextlib import contextmanager

from .config import local_timestamp
from .parsers import number

MAP_PIN_PROFILES_KEY = "map_pin_profiles"
_PIN_KEY_RE = re.compile(r"(node_[1-9]\d*|(ugv|uav)_[A-Za-z0-9][A-Za-z0-9_-]{0,31})")


def sanitize_map_pins(raw):
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError("map_pins harus berupa objek.")
    if len(raw) > 32:
        raise ValueError("Jumlah pin manual melebihi batas (32).")
    cleaned = {}
    for key, item in raw.items():
        if not _PIN_KEY_RE.fullmatch(str(key)):
            raise ValueError(f"Kunci perangkat pin tidak valid: {key}")
        if item is None:
            continue
        if not isinstance(item, dict):
            raise ValueError(f"Data pin {key} harus berupa objek.")
        try:
            lat = float(item.get("lat"))
            lon = float(item.get("lon"))
        except (TypeError, ValueError):
            raise ValueError(f"Koordinat lat/lon {key} harus berupa angka.")
        if not (math.isfinite(lat) and math.isfinite(lon) and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            raise ValueError(f"Koordinat lat/lon {key} di luar rentang bumi.")
        cleaned[str(key)] = {
            "lat": round(lat, 7),
            "lon": round(lon, 7),
            "note": str(item.get("note") or "")[:120],
            "source": "USER PROVIDED",
        }
    return cleaned


def filter_node_pins(pins):
    return {k: dict(v, source="USER PROVIDED") for k, v in sanitize_map_pins(pins).items() if k.startswith("node_")}


class Store:
    def __init__(self, settings):
        self.settings = settings
        settings.data.mkdir(parents=True, exist_ok=True)
        self.path = settings.data / "dashboard.sqlite3"
        self._change_lock = threading.Lock()
        self._change_cond = threading.Condition(self._change_lock)
        self._metadata_lock = threading.Lock()
        self._change_seq = 0
        with self.connect() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                PRAGMA synchronous=NORMAL;
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, source_path TEXT,
                    fingerprint TEXT UNIQUE, mode TEXT NOT NULL, status TEXT NOT NULL,
                    created_at TEXT, captured_at TEXT, last_data_at TEXT, ended_at TEXT,
                    revision INTEGER NOT NULL DEFAULT 0, metadata TEXT NOT NULL DEFAULT '{}'
                );
                CREATE TABLE IF NOT EXISTS files (
                    id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                    path TEXT, name TEXT, sha256 TEXT, bytes INTEGER,
                    UNIQUE(session_id,path)
                );
                CREATE TABLE IF NOT EXISTS records (
                    id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                    key TEXT, occurrence INTEGER, record_type TEXT, node_id INTEGER,
                    node_boot TEXT, ugv_boot TEXT, run_id TEXT, rx_ms REAL,
                    logger_elapsed REAL, received_at TEXT, status TEXT, data TEXT NOT NULL,
                    UNIQUE(session_id,key,occurrence)
                );
                CREATE TABLE IF NOT EXISTS provenance (
                    record_id INTEGER REFERENCES records(id) ON DELETE CASCADE,
                    file_id INTEGER REFERENCES files(id) ON DELETE CASCADE,
                    row_index INTEGER, line_start INTEGER, line_end INTEGER,
                    UNIQUE(record_id,file_id,row_index)
                );
                CREATE TABLE IF NOT EXISTS issues (
                    id INTEGER PRIMARY KEY, session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
                    severity TEXT, source_file TEXT, row_index INTEGER, message TEXT
                );
                CREATE TABLE IF NOT EXISTS dismissed_sources (
                    id INTEGER PRIMARY KEY,
                    source_path TEXT UNIQUE,
                    fingerprint TEXT,
                    dismissed_at TEXT
                );
                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_records_session ON records(session_id);
                CREATE INDEX IF NOT EXISTS idx_records_session_node ON records(session_id,node_id);
                CREATE INDEX IF NOT EXISTS idx_records_time ON records(session_id,ugv_boot,rx_ms);
                CREATE INDEX IF NOT EXISTS idx_records_type ON records(session_id,record_type,node_id);
                CREATE INDEX IF NOT EXISTS idx_provenance_record ON provenance(record_id);
                CREATE INDEX IF NOT EXISTS idx_sessions_source_path ON sessions(source_path);
            """)

    def change_seq(self):
        with self._change_lock:
            return self._change_seq

    def notify_change(self):
        with self._change_cond:
            self._change_seq += 1
            self._change_cond.notify_all()

    def wait_for_change(self, last_seq, timeout=1.0, stop_event=None):
        with self._change_cond:
            if self._change_seq != last_seq or (stop_event is not None and stop_event.is_set()):
                return self._change_seq
            self._change_cond.wait(timeout=timeout)
            return self._change_seq

    @contextmanager
    def connect(self, readonly=False):
        db = sqlite3.connect(self.path, timeout=20, isolation_level=None if readonly else "")
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA busy_timeout=5000")
        db.execute("PRAGMA cache_size=-16384")
        db.execute("PRAGMA temp_store=MEMORY")
        if readonly:
            db.execute("PRAGMA query_only=ON")
        else:
            db.execute("PRAGMA synchronous=NORMAL")
            db.execute("PRAGMA foreign_keys=ON")
        try:
            yield db
            if not readonly:
                db.commit()
        except BaseException:
            if not readonly:
                db.rollback()
            raise
        finally:
            db.close()

    def create_session(self, name, source_path, mode="archive", status="importing", fingerprint=None, metadata=None):
        identifier = uuid.uuid4().hex
        with self.connect() as db:
            db.execute("INSERT INTO sessions(id,name,source_path,fingerprint,mode,status,created_at,metadata) VALUES(?,?,?,?,?,?,?,?)",
                       (identifier, name, str(source_path), fingerprint, mode, status, local_timestamp(), json.dumps(metadata or {})))
        self.notify_change()
        return identifier

    def update_session(self, identifier, **values):
        allowed = {"name", "status", "captured_at", "last_data_at", "ended_at", "metadata", "fingerprint"}
        if not values or not set(values) <= allowed:
            raise ValueError("Field sesi tidak dikenal.")
        if "metadata" in values:
            values["metadata"] = json.dumps(values["metadata"], ensure_ascii=False)
        with self.connect() as db:
            db.execute(f"UPDATE sessions SET {','.join(k+'=?' for k in values)},revision=revision+1 WHERE id=?", (*values.values(), identifier))
        self.notify_change()

    def update_session_metadata(self, identifier, metadata_patch, **values):
        """Atomically merge keys into sessions.metadata without clobbering concurrent capture updates."""
        allowed = {"name", "status", "captured_at", "last_data_at", "ended_at", "fingerprint"}
        if not set(values) <= allowed:
            raise ValueError("Field sesi tidak dikenal.")
        with self._metadata_lock, self.connect() as db:
            row = db.execute("SELECT metadata FROM sessions WHERE id=?", (identifier,)).fetchone()
            if row is None:
                raise KeyError("Sesi tidak ditemukan.")
            merged = {**json.loads(row["metadata"]), **(metadata_patch or {})}
            updates = {**values, "metadata": json.dumps(merged, ensure_ascii=False)}
            db.execute(
                f"UPDATE sessions SET {','.join(k+'=?' for k in updates)},revision=revision+1 WHERE id=?",
                (*updates.values(), identifier),
            )
        self.notify_change()

    def session(self, identifier):
        with self.connect(readonly=True) as db:
            row = db.execute("SELECT * FROM sessions WHERE id=?", (identifier,)).fetchone()
        if row is None:
            raise KeyError("Sesi tidak ditemukan.")
        return self.decode_session(row)

    @staticmethod
    def decode_session(row):
        result = dict(row)
        result["metadata"] = json.loads(result["metadata"])
        return result

    def sessions(self):
        with self.connect(readonly=True) as db:
            rows = db.execute("""SELECT s.*, COALESCE(rc.record_count, 0) AS record_count
                FROM sessions s
                LEFT JOIN (SELECT session_id, COUNT(*) AS record_count FROM records GROUP BY session_id) rc
                    ON rc.session_id=s.id
                WHERE s.status <> 'importing'
                ORDER BY CASE WHEN s.mode='live' AND s.status IN ('waiting','recording','reconnecting','stopping','draining') THEN 0 ELSE 1 END,
                    CASE WHEN s.captured_at IS NULL THEN 1 ELSE 0 END,
                    julianday(s.captured_at) DESC, s.created_at DESC""").fetchall()
        return [self.decode_session(row) for row in rows]

    def session_revisions(self):
        """Lightweight session id+revision poll for SSE without COUNT(*) or JSON decoding."""
        with self.connect(readonly=True) as db:
            rows = db.execute(
                "SELECT id, revision FROM sessions WHERE status <> 'importing' ORDER BY created_at DESC, id"
            ).fetchall()
        return [{"id": row["id"], "revision": int(row["revision"])} for row in rows]

    def source_path_refcounts(self):
        """Return {source_path: count} across all indexed sessions in one query."""
        with self.connect(readonly=True) as db:
            rows = db.execute(
                "SELECT source_path, COUNT(*) AS cnt FROM sessions WHERE source_path IS NOT NULL AND source_path <> '' GROUP BY source_path"
            ).fetchall()
        return {row["source_path"]: int(row["cnt"]) for row in rows}

    def fingerprint_exists(self, fingerprint):
        with self.connect() as db:
            row = db.execute("SELECT id FROM sessions WHERE fingerprint=?", (fingerprint,)).fetchone()
        return row["id"] if row else None

    def add_file(self, session_id, path, name=None, sha256=None, size=None):
        with self.connect() as db:
            db.execute("INSERT OR IGNORE INTO files(session_id,path,name,sha256,bytes) VALUES(?,?,?,?,?)",
                       (session_id, str(path), name or path.name, sha256, size))
            if sha256 is not None or size is not None:
                db.execute("UPDATE files SET sha256=COALESCE(?,sha256),bytes=COALESCE(?,bytes) WHERE session_id=? AND path=?", (sha256, size, session_id, str(path)))
            return db.execute("SELECT id FROM files WHERE session_id=? AND path=?", (session_id, str(path))).fetchone()["id"]

    @staticmethod
    def insert(db, session_id, file_id, row, start, end, record, key, occurrence):
        cur = db.execute("""INSERT OR IGNORE INTO records(session_id,key,occurrence,record_type,node_id,node_boot,ugv_boot,
            run_id,rx_ms,logger_elapsed,received_at,status,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                         (session_id, key, occurrence, record.get("record_type"), record.get("node_id"), record.get("boot_id"),
                          record.get("ugv_boot_id"), record.get("run_id"), number(record.get("rx_uptime_ms")),
                          number(record.get("logger_elapsed_s")), record.get("logger_timestamp_local"), record.get("status"),
                          json.dumps(record, ensure_ascii=False, allow_nan=False)))
        if cur.rowcount == 1 and cur.lastrowid:
            record_id = cur.lastrowid
        else:
            record_id = db.execute("SELECT id FROM records WHERE session_id=? AND key=? AND occurrence=?", (session_id, key, occurrence)).fetchone()["id"]
        db.execute("INSERT OR IGNORE INTO provenance VALUES(?,?,?,?,?)", (record_id, file_id, row, start, end))
        return record_id

    def refresh_times(self, session_id):
        with self.connect() as db:
            times = []
            for order in ("ASC", "DESC"):
                row = db.execute(f"SELECT received_at FROM records WHERE session_id=? AND julianday(received_at) IS NOT NULL ORDER BY julianday(received_at) {order} LIMIT 1", (session_id,)).fetchone()
                times.append(row[0] if row else None)
            db.execute("UPDATE sessions SET captured_at=COALESCE(captured_at,?),last_data_at=COALESCE(?,last_data_at),revision=revision+1 WHERE id=?", (*times, session_id))
        self.notify_change()

    def add_issue(self, session_id, severity, path, row, message):
        with self.connect() as db:
            db.execute("INSERT INTO issues(session_id,severity,source_file,row_index,message) VALUES(?,?,?,?,?)", (session_id, severity, str(path), row, message))

    def issues(self, session_id):
        with self.connect() as db:
            return [dict(row) for row in db.execute("SELECT * FROM issues WHERE session_id=? ORDER BY id LIMIT 500", (session_id,))]

    def files(self, session_id):
        with self.connect() as db:
            return [dict(row) for row in db.execute("SELECT * FROM files WHERE session_id=? ORDER BY name", (session_id,))]

    def query(self, session_id, filters=None):
        filters = filters or {}
        where, args = ["session_id=?"], [session_id]
        for field, key in (("node_id", "node"), ("ugv_boot", "run"), ("node_boot", "boot"), ("record_type", "type"), ("status", "status")):
            if filters.get(key) not in (None, "", "all"):
                where.append(field + "=?")
                args.append(filters[key])
        # API time filters are receiver uptime seconds, never a mix of boot clocks.
        for key, operation in (("from", ">="), ("to", "<=")):
            if number(filters.get(key)) is not None:
                where.append("rx_ms" + operation + "?")
                args.append(number(filters[key]) * 1000)
        if filters.get("q"):
            where.append("data LIKE ? ESCAPE '\\'")
            term = str(filters["q"]).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            args.append("%" + term[:200] + "%")
        return " AND ".join(where), args

    def records(self, session_id, filters=None, offset=0, limit=100):
        where, args = self.query(session_id, filters)
        with self.connect(readonly=True) as db:
            total = db.execute("SELECT COUNT(*) FROM records WHERE " + where, args).fetchone()[0]
            rows = db.execute("SELECT * FROM records WHERE " + where + " ORDER BY id LIMIT ? OFFSET ?", (*args, limit, offset)).fetchall()
            sources_by_record = {}
            record_ids = [row["id"] for row in rows]
            if record_ids:
                placeholders = ",".join("?" for _ in record_ids)
                for src in db.execute(
                    f"""SELECT p.record_id,f.name,f.path,p.row_index,p.line_start,p.line_end
                        FROM provenance p JOIN files f ON f.id=p.file_id WHERE p.record_id IN ({placeholders})""",
                    record_ids,
                ):
                    sources_by_record.setdefault(src["record_id"], []).append({
                        "name": src["name"],
                        "path": src["path"],
                        "row_index": src["row_index"],
                        "line_start": src["line_start"],
                        "line_end": src["line_end"],
                    })
            result = []
            for row in rows:
                item = json.loads(row["data"])
                item["_id"] = row["id"]
                item["_sources"] = sources_by_record.get(row["id"], [])
                result.append(item)
        return {"total": total, "rows": result, "offset": offset, "limit": limit}

    def iter_data(self, session_id, filters=None):
        where, args = self.query(session_id, filters)
        with self.connect(readonly=True) as db:
            for row in db.execute("SELECT data FROM records WHERE " + where + " ORDER BY id", args):
                yield json.loads(row[0])

    def iter_raw_blobs(self, session_id, filters=None):
        where, args = self.query(session_id, filters)
        with self.connect(readonly=True) as db:
            for row in db.execute("SELECT CAST(data AS BLOB) FROM records WHERE " + where + " ORDER BY id", args):
                yield bytes(row[0])

    def fetch_summary_bundle(self, session_id, base_filters=None, cached_entry=None, need_decoded=True, rust_probe=None):
        """Fetch session metadata, runs, files, issues, and records/blobs in one readonly SQLite connection."""
        where, args = self.query(session_id, base_filters)
        cacheable = where == "session_id=?"
        blobs = None
        decoded = None
        ndjson = None
        cnt = 0
        max_id = 0
        rust_cache_key = None
        rust_result = None
        with self.connect(readonly=True) as db:
            row = db.execute("SELECT * FROM sessions WHERE id=?", (session_id,)).fetchone()
            if row is None:
                raise KeyError("Sesi tidak ditemukan.")
            session = self.decode_session(row)
            all_runs = [r[0] for r in db.execute(
                "SELECT DISTINCT ugv_boot FROM records WHERE session_id=? AND ugv_boot IS NOT NULL ORDER BY ugv_boot",
                (session_id,),
            )]
            files = [dict(r) for r in db.execute("SELECT * FROM files WHERE session_id=? ORDER BY name", (session_id,))]
            issues = [dict(r) for r in db.execute("SELECT * FROM issues WHERE session_id=? ORDER BY id LIMIT 500", (session_id,))]
            if cacheable:
                cnt_row = db.execute(
                    "SELECT COUNT(*), COALESCE(MAX(id), 0) FROM records WHERE session_id=?",
                    (session_id,),
                ).fetchone()
                cnt, max_id = int(cnt_row[0]), int(cnt_row[1])
                if not need_decoded:
                    rust_cache_key = f"{self.path}:{session_id}:{cnt}:{max_id}"
                    if rust_probe is not None:
                        rust_result = rust_probe(rust_cache_key, session)
                        if rust_result is not None:
                            same_entry = (
                                cached_entry
                                if (cached_entry is not None and cached_entry["count"] == cnt and cached_entry["max_id"] == max_id)
                                else None
                            )
                            return {
                                "session": session,
                                "all_runs": all_runs,
                                "files": files,
                                "issues": issues,
                                "blobs": None,
                                "ndjson": None,
                                "records": None,
                                "cache_entry": same_entry,
                                "rust_cache_key": rust_cache_key,
                                "rust_result": rust_result,
                            }
                if cached_entry is not None and cached_entry["count"] == cnt and cached_entry["max_id"] == max_id:
                    blobs = cached_entry["blobs"]
                    decoded = cached_entry.get("decoded")
                    ndjson = cached_entry.get("ndjson")
                elif cached_entry is not None and cnt > cached_entry["count"] and max_id > cached_entry["max_id"]:
                    delta = db.execute(
                        "SELECT CAST(data AS BLOB) FROM records WHERE session_id=? AND id>? ORDER BY id",
                        (session_id, cached_entry["max_id"]),
                    ).fetchall()
                    if cached_entry["count"] + len(delta) == cnt:
                        delta_blobs = [bytes(r[0]) for r in delta]
                        blobs = cached_entry["blobs"] + delta_blobs
                        if cached_entry.get("ndjson") is not None:
                            ndjson = (cached_entry["ndjson"] + b"\n" + b"\n".join(delta_blobs)) if cached_entry["ndjson"] else b"\n".join(delta_blobs)
                        if need_decoded and cached_entry.get("decoded") is not None:
                            decoded = cached_entry["decoded"] + [json.loads(b) for b in delta_blobs]
                if blobs is None:
                    blobs = [bytes(r[0]) for r in db.execute(
                        "SELECT CAST(data AS BLOB) FROM records WHERE session_id=? ORDER BY id",
                        (session_id,),
                    )]
            else:
                blobs = [bytes(r[0]) for r in db.execute(
                    "SELECT CAST(data AS BLOB) FROM records WHERE " + where + " ORDER BY id",
                    args,
                )]
                cnt = len(blobs)
        if not need_decoded and ndjson is None:
            ndjson = b"\n".join(blobs)
        if need_decoded and decoded is None:
            decoded = [json.loads(b) for b in blobs]
        new_cache = {
            "count": cnt,
            "max_id": max_id,
            "blobs": blobs,
            "ndjson": ndjson,
            "decoded": decoded,
        } if cacheable else None
        return {
            "session": session,
            "all_runs": all_runs,
            "files": files,
            "issues": issues,
            "blobs": blobs,
            "ndjson": ndjson,
            "records": decoded,
            "cache_entry": new_cache,
            "rust_cache_key": rust_cache_key,
            "rust_result": None,
        }

    def recover(self):
        with self.connect() as db:
            db.execute("UPDATE sessions SET status='interrupted',revision=revision+1 WHERE mode='live' AND status IN ('waiting','recording','reconnecting','stopping','draining')")
            # Only an unpublished cache is removed; uploaded/raw files remain intact.
            db.execute("DELETE FROM sessions WHERE mode='archive' AND status='importing'")
        self.notify_change()

    def delete_index(self, session_id):
        with self.connect() as db:
            db.execute("DELETE FROM sessions WHERE id=?", (session_id,))
        self.notify_change()

    def dismiss_source(self, source_path, fingerprint=None):
        if not source_path:
            return
        with self.connect() as db:
            db.execute(
                "INSERT OR REPLACE INTO dismissed_sources(source_path,fingerprint,dismissed_at) VALUES(?,?,?)",
                (str(source_path), fingerprint, local_timestamp()),
            )

    def is_dismissed(self, source_path=None, fingerprint=None):
        clauses, args = [], []
        if source_path:
            clauses.append("source_path=?")
            args.append(str(source_path))
        if fingerprint:
            clauses.append("fingerprint=?")
            args.append(fingerprint)
        if not clauses:
            return False
        with self.connect() as db:
            row = db.execute(f"SELECT 1 FROM dismissed_sources WHERE {' OR '.join(clauses)} LIMIT 1", args).fetchone()
        return row is not None

    def undismiss_source(self, source_path=None, fingerprint=None):
        clauses, args = [], []
        if source_path:
            clauses.append("source_path=?")
            args.append(str(source_path))
        if fingerprint:
            clauses.append("fingerprint=?")
            args.append(fingerprint)
        if not clauses:
            return
        with self.connect() as db:
            db.execute(f"DELETE FROM dismissed_sources WHERE {' OR '.join(clauses)}", args)

    def source_path_refcount(self, source_path, exclude_session_id=None):
        if not source_path:
            return 0
        with self.connect(readonly=True) as db:
            if exclude_session_id:
                row = db.execute("SELECT COUNT(*) FROM sessions WHERE source_path=? AND id<>?", (str(source_path), exclude_session_id)).fetchone()
            else:
                row = db.execute("SELECT COUNT(*) FROM sessions WHERE source_path=?", (str(source_path),)).fetchone()
        return int(row[0]) if row else 0

    def get_setting(self, key, default=None):
        with self.connect(readonly=True) as db:
            row = db.execute("SELECT value_json FROM app_settings WHERE key=?", (str(key),)).fetchone()
        if row is None:
            return default
        try:
            return json.loads(row["value_json"])
        except (TypeError, ValueError):
            return default

    def set_setting(self, key, value):
        payload = json.dumps(value, ensure_ascii=False)
        with self.connect() as db:
            db.execute(
                "INSERT OR REPLACE INTO app_settings(key,value_json,updated_at) VALUES(?,?,?)",
                (str(key), payload, local_timestamp()),
            )
        return value

    def sessions_with_map_pins(self, limit=12):
        """Return recent sessions whose metadata already carries at least one manual map pin."""
        with self.connect(readonly=True) as db:
            rows = db.execute("""SELECT id, name, captured_at, created_at, metadata
                FROM sessions
                WHERE status <> 'importing' AND metadata LIKE '%"map_pins"%'
                ORDER BY CASE WHEN captured_at IS NULL THEN 1 ELSE 0 END,
                    julianday(captured_at) DESC, created_at DESC""").fetchall()
        found = []
        for row in rows:
            try:
                meta = json.loads(row["metadata"])
            except (TypeError, ValueError):
                continue
            pins = meta.get("map_pins")
            if isinstance(pins, dict) and pins:
                try:
                    clean_pins = sanitize_map_pins(pins)
                except ValueError:
                    continue
                if not clean_pins:
                    continue
                found.append({
                    "id": row["id"],
                    "name": row["name"],
                    "captured_at": row["captured_at"] or row["created_at"],
                    "map_pins": clean_pins,
                })
                if len(found) >= limit:
                    break
        return found

    def get_saved_map_pin_profiles(self):
        raw = self.get_setting(MAP_PIN_PROFILES_KEY)
        stored = raw if isinstance(raw, dict) else {}
        auto_apply = bool(stored.get("auto_apply_nodes", True))
        explicit = bool(stored.get("default_pins_explicit", False))
        try:
            default_pins = sanitize_map_pins(stored.get("default_pins") or {})
        except ValueError:
            default_pins = {}

        if not explicit and not default_pins:
            for item in self.sessions_with_map_pins(limit=8):
                node_only = filter_node_pins(item["map_pins"])
                if node_only:
                    default_pins = node_only
                    break

        presets = {}
        raw_presets = stored.get("presets") or {}
        if isinstance(raw_presets, dict):
            for pname, pval in raw_presets.items():
                clean_name = str(pname or "").strip()[:60]
                if not clean_name or not isinstance(pval, dict):
                    continue
                try:
                    clean_pins = sanitize_map_pins(pval.get("pins") or {})
                except ValueError:
                    continue
                if clean_pins:
                    presets[clean_name] = {
                        "pins": clean_pins,
                        "updated_at": str(pval.get("updated_at") or ""),
                    }
        return {
            "auto_apply_nodes": auto_apply,
            "default_pins": default_pins,
            "default_pins_explicit": explicit,
            "presets": presets,
        }

    def update_saved_map_pin_profiles(self, *, auto_apply_nodes=None, default_pins=None, save_preset=None, delete_preset=None):
        current = self.get_saved_map_pin_profiles()
        updated = {
            "auto_apply_nodes": current["auto_apply_nodes"] if auto_apply_nodes is None else bool(auto_apply_nodes),
            "default_pins": dict(current["default_pins"]),
            "default_pins_explicit": bool(current.get("default_pins_explicit", False)),
            "presets": dict(current["presets"]),
        }
        if default_pins is not None:
            updated["default_pins"] = sanitize_map_pins(default_pins)
            updated["default_pins_explicit"] = True
        if save_preset is not None:
            if not isinstance(save_preset, dict):
                raise ValueError("save_preset harus berupa objek.")
            preset_name = str(save_preset.get("name") or "").strip()[:60]
            if not preset_name:
                raise ValueError("Nama preset pin tidak boleh kosong.")
            preset_pins = sanitize_map_pins(save_preset.get("pins") or {})
            if not preset_pins:
                raise ValueError("Preset harus memiliki minimal satu pin valid.")
            if preset_name not in updated["presets"] and len(updated["presets"]) >= 24:
                raise ValueError("Jumlah preset pin mencapai batas (24). Hapus preset lama terlebih dahulu.")
            updated["presets"][preset_name] = {
                "pins": preset_pins,
                "updated_at": local_timestamp(),
            }
        if delete_preset is not None:
            updated["presets"].pop(str(delete_preset).strip()[:60], None)
        self.set_setting(MAP_PIN_PROFILES_KEY, updated)
        return updated

    def sync_default_node_pins(self, pins):
        node_pins = filter_node_pins(pins)
        if not node_pins:
            return
        current = self.get_saved_map_pin_profiles()
        merged = {**filter_node_pins(current.get("default_pins") or {}), **node_pins}
        self.update_saved_map_pin_profiles(default_pins=merged)

    def initial_live_map_pins(self):
        profiles = self.get_saved_map_pin_profiles()
        if not profiles.get("auto_apply_nodes", True):
            return {}
        return filter_node_pins(profiles.get("default_pins") or {})
