import csv
import hashlib
import json
import shutil
import stat
import threading
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .config import local_timestamp
from .parsers import file_hash, iter_records, occurrences, safe_relative, raw_spool_stats


class ImportService:
    def __init__(self, store):
        self.store = store
        self.settings = store.settings
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ugv-import")
        self.jobs = {}
        self.lock = threading.Lock()

    def job(self, identifier):
        with self.lock:
            if identifier not in self.jobs:
                raise KeyError("Pekerjaan impor tidak ditemukan.")
            return dict(self.jobs[identifier])

    def set_job(self, identifier, **values):
        with self.lock:
            self.jobs[identifier].update(values)

    def _prune_jobs(self):
        """Bound in-memory job history by dropping oldest finished entries."""
        if len(self.jobs) <= 64:
            return
        for key in list(self.jobs):
            if len(self.jobs) <= 64:
                break
            if self.jobs[key].get("status") in {"completed", "failed"}:
                del self.jobs[key]

    def create_upload(self, name):
        identifier = uuid.uuid4().hex
        folder = self.settings.data / "imports" / identifier
        folder.mkdir(parents=True)
        with self.lock:
            self._prune_jobs()
            self.jobs[identifier] = {"id": identifier, "name": name[:120], "status": "uploading", "files": 0, "records": 0, "bytes": 0, "folder": str(folder)}
        return self.job(identifier)

    def save_upload(self, identifier, name, stream, size):
        job = self.job(identifier)
        if job["status"] != "uploading":
            raise ValueError("Impor ini sudah diproses.")
        if size < 0 or size > self.settings.max_upload_bytes or job["bytes"] + size > self.settings.max_extract_bytes:
            raise ValueError("Ukuran upload melewati batas impor.")
        if job["files"] >= self.settings.max_files:
            raise ValueError("Jumlah file melewati batas impor.")
        relative = safe_relative(name)
        if relative.suffix.lower() not in {".csv", ".jsonl", ".json", ".zip"}:
            raise ValueError("Gunakan CSV, JSONL, JSON manifest, atau ZIP.")
        target = Path(job["folder"]) / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            with target.open("xb") as handle:
                remaining = size
                while remaining:
                    chunk = stream.read(min(1024 * 1024, remaining))
                    if not chunk:
                        raise ValueError("Upload terputus sebelum file lengkap.")
                    handle.write(chunk)
                    remaining -= len(chunk)
        except Exception:
            target.unlink(missing_ok=True)
            raise
        self.set_job(identifier, files=job["files"] + 1, bytes=job["bytes"] + size)

    def extract_zip(self, archive, destination):
        destination.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(archive) as zipped:
            entries = zipped.infolist()
            if len(entries) > self.settings.max_files:
                raise ValueError("ZIP memiliki terlalu banyak file.")
            total = sum(entry.file_size for entry in entries)
            if total > self.settings.max_extract_bytes:
                raise ValueError("Ukuran hasil ekstraksi ZIP terlalu besar.")
            targets = set()
            extracted_bytes = 0
            for entry in entries:
                relative = safe_relative(entry.filename.rstrip("/"))
                key = str(relative).casefold()
                if key in targets:
                    raise ValueError("ZIP memiliki path duplikat/bertabrakan.")
                targets.add(key)
                if stat.S_ISLNK(entry.external_attr >> 16) or entry.flag_bits & 1:
                    raise ValueError("ZIP symlink/terenkripsi tidak didukung.")
                if entry.file_size > 1024 * 1024 and entry.file_size / max(entry.compress_size, 1) > 1000:
                    raise ValueError("Rasio kompresi ZIP tidak aman.")
                target = destination / relative
                if entry.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                if target.suffix.lower() not in {".csv", ".jsonl", ".json"}:
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                try:
                    with zipped.open(entry) as source, target.open("xb") as output:
                        while True:
                            chunk = source.read(1024 * 1024)
                            if not chunk:
                                break
                            extracted_bytes += len(chunk)
                            if extracted_bytes > self.settings.max_extract_bytes:
                                raise ValueError("Ukuran hasil ekstraksi ZIP terlalu besar.")
                            output.write(chunk)
                except Exception:
                    target.unlink(missing_ok=True)
                    raise

    def finish_upload(self, identifier):
        job = self.job(identifier)
        if job["status"] != "uploading":
            raise ValueError("Pekerjaan sudah berjalan.")
        self.set_job(identifier, status="queued")
        self.executor.submit(self._upload_job, identifier)
        return self.job(identifier)

    def _upload_job(self, identifier):
        try:
            job = self.job(identifier)
            folder = Path(job["folder"])
            self.set_job(identifier, status="extracting")
            for index, archive in enumerate(sorted(folder.rglob("*.zip"))):
                self.extract_zip(archive, folder / f"unpacked-{index}")
            self.set_job(identifier, status="indexing")
            session_id = self.index_directory(folder, job["name"], progress=lambda count: self.set_job(identifier, records=count))
            self.set_job(identifier, status="completed", session_id=session_id)
        except Exception as error:
            shutil.rmtree(Path(job["folder"]), ignore_errors=True)
            self.set_job(identifier, status="failed", error=str(error))

    def index_directory(self, folder, name=None, paths=None, progress=None, allow_dismissed=True):
        paths = paths or sorted((p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in {".csv", ".jsonl", ".json"}), key=lambda p: (p.name == "serial_raw.jsonl", str(p)))
        if not paths:
            raise ValueError("Tidak ditemukan file log yang didukung.")
        fingerprints = [(str(p.relative_to(folder)), file_hash(p)) for p in paths]
        # Common archive wrapping directory is irrelevant to an import's identity.
        names = [Path(name).parts for name, _ in fingerprints]
        trim = 0
        while all(len(parts) > trim + 1 for parts in names) and len({parts[trim] for parts in names}) == 1:
            trim += 1
        fingerprint = hashlib.sha256(json.dumps(sorted(("/".join(Path(n).parts[trim:]), h) for n, h in fingerprints)).encode()).hexdigest()
        existing = self.store.fingerprint_exists(fingerprint)
        if existing:
            return existing
        if not allow_dismissed and self.store.is_dismissed(source_path=str(folder), fingerprint=fingerprint):
            return None
        if allow_dismissed:
            self.store.undismiss_source(source_path=str(folder), fingerprint=fingerprint)
        sid = self.store.create_session(name or folder.name, folder, fingerprint=fingerprint, metadata={"origin": "SOURCE DATA", "adapter_versions": [], "raw_preserved": True})
        count = 0
        adapters = set()
        try:
            for path, (_, digest) in zip(paths, fingerprints):
                fid = self.store.add_file(sid, path, str(path.relative_to(folder)), digest, path.stat().st_size)
                issues = []
                callback = lambda *issue: issues.append(issue)
                iterator = occurrences(iter_records(path, callback, self.settings.max_line_bytes))
                with self.store.connect() as db:
                    for row, start, end, record, key, occurrence in iterator:
                        adapters.add(record.get("_adapter"))
                        self.store.insert(db, sid, fid, row, start, end, record, key, occurrence)
                        count += 1
                        if count % 1000 == 0:
                            db.commit()
                            if progress:
                                progress(count)
                    for severity, source, row, message in issues:
                        db.execute("INSERT INTO issues(session_id,severity,source_file,row_index,message) VALUES(?,?,?,?,?)", (sid, severity, source, row, message))
                if path.name == "manifest.json":
                    try:
                        manifest = json.loads(path.read_text(encoding="utf-8-sig"))
                        if manifest.get("record_type") == "run_manifest":
                            with self.store.connect() as db:
                                session = db.execute("SELECT metadata FROM sessions WHERE id=?", (sid,)).fetchone()
                                metadata = json.loads(session[0]); metadata["run_manifest"] = manifest
                                db.execute("UPDATE sessions SET metadata=? WHERE id=?", (json.dumps(metadata), sid))
                    except (ValueError, OSError):
                        pass
            self.store.refresh_times(sid)
            session = self.store.session(sid)
            metadata = session["metadata"]
            metadata["adapter_versions"] = sorted(a for a in adapters if a)
            self.store.update_session(sid, status="completed", metadata=metadata)
            if count == 0:
                self.store.add_issue(sid, "WARNING", folder, None, "File ditemukan, tetapi belum ada record yang dapat dianalisis.")
            return sid
        except Exception:
            self.store.delete_index(sid)
            raise

    def scan(self):
        identifier = uuid.uuid4().hex
        with self.lock:
            self._prune_jobs()
            self.jobs[identifier] = {"id": identifier, "status": "queued", "files": 0, "records": 0}
        self.executor.submit(self._scan, identifier)
        return self.job(identifier)

    def _scan(self, identifier):
        ids = []
        try:
            self.set_job(identifier, status="indexing")
            results = self.settings.root / "results" / "raw_data"
            known_live = {s["source_path"] for s in self.store.sessions() if s["mode"] == "live"}
            groups = [(p.parent, None) for p in sorted(results.rglob("telemetry.csv")) if str(p.parent) not in known_live]
            seen_dirs = {parent for parent, _ in groups}
            groups += [(p.parent, None) for p in sorted(results.rglob("sik_telemetry.csv"))
                       if str(p.parent) not in known_live and p.parent not in seen_dirs]
            seen_dirs.update(parent for parent, _ in groups)
            groups += [(p.parent, [p]) for p in sorted(results.rglob("shm_telemetry_*.csv"))]
            groups += [(p.parent, None) for p in sorted(results.rglob("manifest.json")) if p.parent not in seen_dirs]
            for folder, files in groups:
                if self.store.is_dismissed(source_path=str(folder)):
                    continue
                sid = self.index_directory(folder, files[0].stem if files else folder.name, paths=files, allow_dismissed=False)
                if sid is None:
                    continue
                ids.append(sid)
                self.set_job(identifier, files=len(ids))
            self.set_job(identifier, status="completed", session_ids=ids)
        except Exception as error:
            self.set_job(identifier, status="failed", error=str(error))

    def recover_captures(self):
        """Replay durable raw lines not committed to SQLite before a process crash."""
        for session in self.store.sessions():
            if session["mode"] != "live":
                continue
            folder = Path(session["source_path"]).resolve()
            raw = folder / "serial_raw.jsonl"
            if not folder.is_relative_to(self.settings.results.resolve()) or not raw.is_file():
                continue
            stats = raw_spool_stats(raw)
            metadata = {**session["metadata"], **stats, "counter_source": "RAW_SPOOL"}
            if session["status"] not in {"interrupted", "failed"}:
                if any(session["metadata"].get(k) != v for k, v in stats.items()):
                    self.store.update_session(session["id"], metadata=metadata)
                continue
            file_id = self.store.add_file(session["id"], raw, sha256=file_hash(raw), size=raw.stat().st_size)
            issues = []
            with self.store.connect() as db:
                for row, start, end, record, key, occurrence in occurrences(iter_records(raw, lambda *i: issues.append(i))):
                    self.store.insert(db, session["id"], file_id, row, start, end, record, key, occurrence)
                for severity, path, row, message in issues:
                    db.execute("INSERT INTO issues(session_id,severity,source_file,row_index,message) VALUES(?,?,?,?,?)", (session["id"], severity, path, row, message))
            self.store.refresh_times(session["id"])
            self.store.update_session(session["id"], metadata=metadata)

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)
