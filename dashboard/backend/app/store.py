import json
import sqlite3
import uuid
from contextlib import contextmanager

from .config import local_timestamp
from .parsers import number


class Store:
    def __init__(self, settings):
        self.settings = settings
        settings.data.mkdir(parents=True, exist_ok=True)
        self.path = settings.data / "dashboard.sqlite3"
        with self.connect() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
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
                CREATE INDEX IF NOT EXISTS idx_records_time ON records(session_id,ugv_boot,rx_ms);
                CREATE INDEX IF NOT EXISTS idx_records_type ON records(session_id,record_type,node_id);
                CREATE INDEX IF NOT EXISTS idx_provenance_record ON provenance(record_id);
            """)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=20)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def create_session(self, name, source_path, mode="archive", status="importing", fingerprint=None, metadata=None):
        identifier = uuid.uuid4().hex
        with self.connect() as db:
            db.execute("INSERT INTO sessions(id,name,source_path,fingerprint,mode,status,created_at,metadata) VALUES(?,?,?,?,?,?,?,?)",
                       (identifier, name, str(source_path), fingerprint, mode, status, local_timestamp(), json.dumps(metadata or {})))
        return identifier

    def update_session(self, identifier, **values):
        allowed = {"name", "status", "captured_at", "last_data_at", "ended_at", "metadata", "fingerprint"}
        if not values or not set(values) <= allowed:
            raise ValueError("Field sesi tidak dikenal.")
        if "metadata" in values:
            values["metadata"] = json.dumps(values["metadata"], ensure_ascii=False)
        with self.connect() as db:
            db.execute(f"UPDATE sessions SET {','.join(k+'=?' for k in values)},revision=revision+1 WHERE id=?", (*values.values(), identifier))

    def session(self, identifier):
        with self.connect() as db:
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
        with self.connect() as db:
            rows = db.execute("""SELECT s.*, (SELECT COUNT(*) FROM records r WHERE r.session_id=s.id) AS record_count
                FROM sessions s WHERE status <> 'importing'
                ORDER BY CASE WHEN mode='live' AND status IN ('waiting','recording','reconnecting','stopping','draining') THEN 0 ELSE 1 END,
                    CASE WHEN captured_at IS NULL THEN 1 ELSE 0 END,
                    julianday(captured_at) DESC, created_at DESC""").fetchall()
        return [self.decode_session(row) for row in rows]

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
        db.execute("""INSERT OR IGNORE INTO records(session_id,key,occurrence,record_type,node_id,node_boot,ugv_boot,
            run_id,rx_ms,logger_elapsed,received_at,status,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                   (session_id, key, occurrence, record.get("record_type"), record.get("node_id"), record.get("boot_id"),
                    record.get("ugv_boot_id"), record.get("run_id"), number(record.get("rx_uptime_ms")),
                    number(record.get("logger_elapsed_s")), record.get("logger_timestamp_local"), record.get("status"),
                    json.dumps(record, ensure_ascii=False, allow_nan=False)))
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
        with self.connect() as db:
            total = db.execute("SELECT COUNT(*) FROM records WHERE " + where, args).fetchone()[0]
            rows = db.execute("SELECT * FROM records WHERE " + where + " ORDER BY id LIMIT ? OFFSET ?", (*args, limit, offset)).fetchall()
            result = []
            for row in rows:
                item = json.loads(row["data"])
                item["_id"] = row["id"]
                item["_sources"] = [dict(s) for s in db.execute("""SELECT f.name,f.path,p.row_index,p.line_start,p.line_end
                    FROM provenance p JOIN files f ON f.id=p.file_id WHERE p.record_id=?""", (row["id"],))]
                result.append(item)
        return {"total": total, "rows": result, "offset": offset, "limit": limit}

    def iter_data(self, session_id, filters=None):
        where, args = self.query(session_id, filters)
        with self.connect() as db:
            for row in db.execute("SELECT data FROM records WHERE " + where + " ORDER BY id", args):
                yield json.loads(row[0])

    def recover(self):
        with self.connect() as db:
            db.execute("UPDATE sessions SET status='interrupted',revision=revision+1 WHERE mode='live' AND status IN ('waiting','recording','reconnecting','stopping','draining')")
            # Only an unpublished cache is removed; uploaded/raw files remain intact.
            db.execute("DELETE FROM sessions WHERE mode='archive' AND status='importing'")

    def delete_index(self, session_id):
        with self.connect() as db:
            db.execute("DELETE FROM sessions WHERE id=?", (session_id,))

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
        with self.connect() as db:
            if exclude_session_id:
                row = db.execute("SELECT COUNT(*) FROM sessions WHERE source_path=? AND id<>?", (str(source_path), exclude_session_id)).fetchone()
            else:
                row = db.execute("SELECT COUNT(*) FROM sessions WHERE source_path=?", (str(source_path),)).fetchone()
        return int(row[0]) if row else 0
