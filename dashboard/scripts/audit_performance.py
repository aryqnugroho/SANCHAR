"""Run on a disposable audit_snapshot.py copy. Print aggregate timings as JSONL."""
import argparse
import cProfile
import gzip
import json
import math
from pathlib import Path
import pstats
import statistics
import sys
import threading
import time
from http.server import ThreadingHTTPServer
from urllib.request import Request, urlopen

import psutil


def record(label, **fields):
    print(json.dumps({"metric": label, **fields}), flush=True)


def measure(label, fn, count=30):
    fn()
    elapsed, cpu = [], []
    for _ in range(count):
        start, ticks = time.perf_counter(), time.process_time()
        result = fn()
        elapsed.append((time.perf_counter() - start) * 1000)
        cpu.append((time.process_time() - ticks) * 1000)
    ordered = sorted(elapsed)
    record(label, n=count, median=round(statistics.median(elapsed), 2),
           p95=round(ordered[math.ceil(count * .95)-1], 2) if count >= 20 else None,
           low=round(min(elapsed), 2), high=round(max(elapsed), 2),
           cpu_ms=round(statistics.median(cpu), 2),
           peak_mib=round(psutil.Process().memory_info().peak_wset / 2**20, 1),
           bytes=len(result) if isinstance(result, bytes) else None)


def backend(app, small, large, base):
    from dashboard.backend.app.analysis import summarize
    from dashboard.backend.app.server import redact

    def get(route):
        request = Request(base + route, headers={"Accept-Encoding": "gzip"})
        with urlopen(request, timeout=180) as response:
            return response.read()

    store = app.store
    for tag, sid in (("small", small), ("large", large)):
        prefix = "/api/sessions/" + sid
        def cold():
            app.cache.clear()
            return get(prefix + "/analysis")

        measure(tag + ".http.cold", cold)
        measure(tag + ".http.warm", lambda: get(prefix + "/analysis"))
        measure(tag + ".filter", lambda: get(prefix + "/records?node=1&limit=50"))
        measure(tag + ".search", lambda: get(prefix + "/records?q=udp_rx&limit=50"))
        for fmt in ("json", "html", "csv"):
            measure(tag + ".export." + fmt, lambda: get(prefix + "/export?format=" + fmt), 5)
    with store.connect(readonly=True) as db:
        query = "SELECT data FROM records WHERE session_id=? ORDER BY id"
        def read():
            return [r[0] for r in db.execute(query, (large,))]
        rows = read()
        measure("large.read_sort", read)
        measure("large.json_decode", lambda: [json.loads(r) for r in rows])
    measure("large.summary", lambda: summarize(store, large))
    result = summarize(store, large)
    def encode():
        return json.dumps(redact(result), ensure_ascii=False, allow_nan=False).encode()
    measure("large.redact_encode", encode)
    payload = encode()
    measure("large.gzip", lambda: gzip.compress(payload, compresslevel=5))
    # The standalone profile phase excludes the running HTTP server.
    with store.connect() as db:
        db.execute("CREATE INDEX IF NOT EXISTS audit_session_order ON records(session_id,id)")
        db.execute("CREATE INDEX IF NOT EXISTS audit_node_order ON records(session_id,node_id,id)")
    try:
        with store.connect(readonly=True) as db:
            record("index.plan", detail=[r[3] for r in db.execute("EXPLAIN QUERY PLAN " + query, (large,))])
            measure("large.index.read_sort", read)
        measure("large.index.filter", lambda: get("/api/sessions/" + large + "/records?node=1&limit=50"))
    finally:
        with store.connect() as db:
            db.execute("DROP INDEX audit_node_order")
            db.execute("DROP INDEX audit_session_order")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("phase", choices=("backend", "browser", "profile", "late"))
    args = parser.parse_args()
    root = args.snapshot.resolve()
    if not (root / ".audit-copy").is_file() or root == Path(__file__).resolve().parents[2]:
        parser.error("Supply an isolated snapshot directory")
    sys.path.insert(0, str(root))
    from dashboard.backend.app.config import Settings
    from dashboard.backend.app import server
    from dashboard.backend.app.capture import CaptureService
    from dashboard.backend.app.store import Store
    settings = Settings(root, root / "dashboard/data")
    with Store(settings).connect(readonly=True) as db:
        for path, in db.execute("SELECT source_path FROM sessions"):
            if not Path(path).resolve().is_relative_to(root):
                raise ValueError("Unmapped session")
        sizes = list(db.execute("""SELECT r.session_id,count(*) n FROM records r JOIN sessions s
            ON s.id=r.session_id WHERE substr(s.source_path,-length(s.id))=s.id
            GROUP BY r.session_id ORDER BY n"""))
    small, large = sizes[0][0], sizes[-1][0]
    if args.phase == "profile":
        # Keep the statistical profiler isolated from the HTTP accept loop.
        from dashboard.backend.app import analysis
        store = Store(settings)
        rows = list(store.iter_data(large))
        measure("large.latest_state", lambda: analysis.reconstruct_latest(rows))
        profile = cProfile.Profile()
        profile.runcall(analysis.summarize, store, large)
        stats = pstats.Stats(profile)
        top = sorted(stats.stats.items(), key=lambda pair: pair[1][3], reverse=True)[:18]
        record("profile.isolated", total_s=stats.total_tt,
               top=[(Path(k[0]).name, k[2], round(v[2], 4), round(v[3], 4)) for k, v in top])
        return
    app = server.Application(settings)
    def unavailable(*args):
        raise OSError("Audit simulator only")
    app.capture = CaptureService(app.store, serial_factory=unavailable, port_provider=lambda: [],
                                 ble_factory=unavailable, ble_scanner=lambda: [])
    server._fetch_map_tile = lambda *args: (None, None, "offline")
    handler = server.make_handler(app)
    if args.phase in ("browser", "late"):
        class TimedHandler(handler):
            def events(self):
                stream = self.wfile
                class TimedStream:
                    flush = stream.flush

                    def write(self, packet):
                        if packet.startswith(b"event: update"):
                            packet = f"id: {time.time_ns() // 1_000_000}\n".encode() + packet
                        return stream.write(packet)
                self.wfile = TimedStream()
                try:
                    super().events()
                finally:
                    self.wfile = stream
        handler = TimedHandler
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{httpd.server_port}"
    try:
        if args.phase == "backend":
            backend(app, small, large, base)
        else:
            from audit_browser import browser
            browser(app, small, large, base, late=args.phase == "late")
    finally:
        app.close()
        httpd.shutdown()
        httpd.server_close()
        thread.join()


if __name__ == "__main__":
    main()
