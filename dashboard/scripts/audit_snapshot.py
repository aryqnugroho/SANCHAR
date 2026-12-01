"""Prepare a disposable copy before Application can recover any sessions."""
import _winapi
from contextlib import contextmanager
import msvcrt
import os
from contextlib import closing
from pathlib import Path
import shutil
import sqlite3
import tempfile

ROOT = Path(__file__).resolve().parents[2]
ARCHIVES = Path("results/raw_data/multi_node_telemetry")


@contextmanager
def stable_source(path):
    """Hold Windows read sharing only so a writer cannot race an immutable backup."""
    handle = _winapi.CreateFile(str(path), 0x80000000, 1, 0, 3, 0, 0)
    with os.fdopen(msvcrt.open_osfhandle(handle, os.O_RDONLY), "rb"):
        for suffix in ("-wal", "-journal"):
            journal = Path(str(path) + suffix)
            if journal.exists() and journal.stat().st_size:
                raise RuntimeError("Use a checkpointed, idle source or an offline backup")
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
            yield db


def prepare():
    target = Path(tempfile.mkdtemp(prefix="sanchar-snapshot-")).resolve()
    for name in ("dashboard/backend", "dashboard/frontend", "dashboard/scripts", "analysis/python_scripts", "firmware/uav/raspi5_uav"):
        shutil.copytree(ROOT / name, target / name, ignore=shutil.ignore_patterns("__pycache__"))
    data = target / "dashboard/data"
    data.mkdir()
    source = ROOT / "dashboard/data/dashboard.sqlite3"
    with stable_source(source) as original, closing(sqlite3.connect(data / source.name)) as db:
        original.backup(db)
        sizes = list(db.execute("SELECT session_id,count(*) n FROM records GROUP BY session_id ORDER BY n"))
        selected = {sizes[0][0], sizes[-1][0]}
        fixtures = {"20261110_235150_616022", "20261111_040146_183515", "20261111_041826_445878"}
        for sid, source_path in db.execute("SELECT id,source_path FROM sessions").fetchall():
            old = Path(source_path or "").resolve()
            if not sid or Path(sid).name != sid or sid in (".", ".."):
                raise ValueError("Invalid session identifier in source")
            new = target / ARCHIVES / sid
            if sid in selected and old.is_dir() and old.is_relative_to((ROOT / ARCHIVES).resolve()):
                shutil.copytree(old, new)
            db.execute("UPDATE sessions SET source_path=? WHERE id=?", (str(new), sid))
            for fid, name in db.execute("SELECT id,name FROM files WHERE session_id=?", (sid,)).fetchall():
                db.execute("UPDATE files SET path=? WHERE id=?", (str(new / Path(name).name), fid))
        db.execute("DELETE FROM dismissed_sources")
        db.commit()
        for name in fixtures:
            source_dir = ROOT / ARCHIVES / name
            if source_dir.is_dir():
                shutil.copytree(source_dir, target / ARCHIVES / name)
    (target / ".audit-copy").touch()
    return target


if __name__ == "__main__":
    print(prepare())
