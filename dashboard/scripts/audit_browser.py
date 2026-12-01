"""Chromium timings and archive replay for audit_performance.py."""
import json
import math
import statistics
import time
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import psutil
from playwright.sync_api import sync_playwright

from audit_performance import record


def distribution(values):
    if not values:
        return {"n": 0}
    return {"n": len(values), "median": round(statistics.median(values), 2),
            "p95": round(sorted(values)[math.ceil(.95 * len(values)) - 1], 2)}


def wait_render(page, expression):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if page.evaluate(expression):
            return
        page.wait_for_timeout(10)
    raise TimeoutError(f"Dashboard did not render: {expression}")


def archive_window(path, late=False):
    from dashboard.backend.app.parsers import parse_serial
    rows = []
    start = None
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            entry = json.loads(line)
            raw = entry["line"]
            stamp = datetime.fromisoformat(entry["timestamp_local"]).timestamp()
            try:
                parsed = parse_serial(raw)
            except ValueError:
                parsed = None
            if start is None:
                if not late and (not parsed or parsed.get("record_type") != "udp_rx"):
                    continue
                start = stamp
            if not late and stamp - start > 200:
                break
            rows.append((max(0, stamp - start), (raw + "\n").encode(), parsed is not None))
    if not rows or rows[-1][0] < 195:
        raise ValueError("Replay needs 200 seconds starting at udp_rx")
    return rows


class Replay:
    def __init__(self, rows, speed):
        self.rows = rows
        self.speed = speed
        self.start = None
        self.index = 0
        self.arrivals = []

    @property
    def in_waiting(self):
        return 0

    def read(self, size):
        if self.start is None or self.index == len(self.rows):
            time.sleep(.01)
            return b""
        elapsed = (time.monotonic() - self.start) * self.speed
        chunk = bytearray()
        while self.index < len(self.rows):
            due, data, valid = self.rows[self.index]
            if due > elapsed or len(chunk) >= size:
                break
            chunk.extend(data)
            if valid:
                self.arrivals.append(time.time() * 1000)
            self.index += 1
        if not chunk:
            time.sleep(.005)
        return bytes(chunk)

    def close(self):
        pass


def run_replay(app, page, base, window, speed, trial, prefix=()):
    span = 40 * speed
    stream = Replay([row for row in window if row[0] <= span], speed)
    port = SimpleNamespace(device="AUDIT", description="Replay", serial_number="SIM", vid=0, pid=0)
    app.capture.port_provider = lambda: [port]
    historical = Replay(prefix, 1)
    app.capture.serial_factory = lambda _: historical if prefix else stream
    live = app.capture.start("AUDIT", "Replay")
    sid = live["session_id"]
    try:
        offset = 0
        if prefix:
            historical.start = time.monotonic()
            deadline = historical.start + 180
            offset = sum(valid for _, _, valid in prefix)
            while historical.index < len(prefix) or app.capture.status()["records"] != offset:
                if time.monotonic() > deadline:
                    raise TimeoutError("Historical replay did not drain")
                time.sleep(.1)
            # Capture keeps its connection. Switch the drained fixture to the timed tail.
            historical.start = None
            historical.rows = stream.rows
            historical.index = 0
            historical.arrivals = []
            stream = historical
        page.goto("about:blank")
        page.goto(base + "/#qos?session=" + sid, wait_until="domcontentloaded")
        wait_render(page, "window.auditFrames?.length > 0")
        page.evaluate("window.auditFrames=[];window.auditEvents=[]")
        pending = []
        tick = time.process_time()
        stream.start = time.monotonic()
        while time.monotonic() - stream.start < 47:
            status = app.capture.status()
            pending.append(status["index_pending_records"])
            if stream.index == len(stream.rows) and status["records"] == offset + len(stream.arrivals):
                break
            page.wait_for_timeout(100)
        page.wait_for_timeout(6000 if prefix else 2200)
        frames, events = page.evaluate("[window.auditFrames,window.auditEvents]")
        valid = [(count-offset, ts) for frame_sid, count, ts, charts in frames
                 if frame_sid == sid and charts and offset < count <= offset + len(stream.arrivals)]
        # Count every record once, at the first painted summary that contains it.
        delays, last = [], 0
        for count, stamp in valid:
            if count > last:
                delays.extend(stamp - ingress for ingress in stream.arrivals[last:count])
                last = count
        status = app.capture.status()
        expected = sum(valid_row for _, _, valid_row in stream.rows)
        record("live", speed=speed, trial=trial, history=offset, expected=expected, received=len(stream.arrivals),
               indexed=status["records"], painted=last, frame_count=len(valid),
               latency=distribution(delays), backlog=distribution(pending), max_backlog=max(pending),
               end_backlog=status["index_pending_records"], sse_ms=distribution(events),
               cpu_s=round(time.process_time() - tick, 2),
               duration_s=round(time.monotonic()-stream.start, 2))
        if status["records"] != offset + expected or last != expected:
            raise RuntimeError("Replay did not reach final indexed and painted count")
    finally:
        app.capture.stop()
    # Separate measurements after stopping replay avoid perturbing latency samples.
    page.goto("about:blank")
    from dashboard.backend.app import analysis
    from unittest.mock import patch
    original = analysis.reconstruct_latest
    latest_times = []
    def timed_latest(records):
        start = time.perf_counter()
        result = original(records)
        latest_times.append(1000 * (time.perf_counter()-start))
        return result
    cold_samples = []
    with patch.object(analysis, "reconstruct_latest", timed_latest):
        for _ in range(5):
            app.cache.clear()
            start = time.perf_counter()
            app.summary_payload(sid, {}, True)
            cold_samples.append(1000 * (time.perf_counter()-start))
    record("attribution", history=offset, speed=speed, trial=trial,
           latest_ms=round(statistics.median(latest_times), 2),
           analysis_response_ms=round(statistics.median(cold_samples), 2))



def browser(app, small, large, base, late=False):
    original = Path(app.store.session(large)["source_path"]) / "serial_raw.jsonl"
    window = archive_window(original, late=late)
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome", headless=True)
        page = chrome.new_page(viewport={"width": 1440, "height": 960})
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        def instrument(route):
            source = (app.settings.root / "dashboard/frontend/app.js").read_text(encoding="utf-8")
            anchor = "S.loading=false;S.error=null;syncUrl();render();"
            if source.count(anchor) != 1:
                raise ValueError("Audit render marker changed")
            source = source.replace(anchor, anchor + """
              { const id=S.id, n=S.summary?.overview.logical_records;
                requestAnimationFrame(()=>requestAnimationFrame(()=>window.auditFrames.push(
                  [id,n,Date.now(),document.querySelectorAll('svg.chart').length]))); }
            """)
            source = source.replace("let update;", "if(event.lastEventId)window.auditEvents.push(Date.now()-Number(event.lastEventId));let update;")
            route.fulfill(content_type="text/javascript", body="window.auditFrames=[];window.auditEvents=[];\n" + source)
        page.route("**/app.js*", instrument)
        try:
            if late:
                cutoff = window[-1][0] - 40
                prefix = [(0, raw, valid) for t, raw, valid in window if t < cutoff]
                tail = [(t-cutoff, raw, valid) for t, raw, valid in window if t >= cutoff]
                for trial in (1, 2):
                    run_replay(app, page, base, tail, 1, trial, prefix)
                record("browser.errors", errors=errors)
                return
            for sid, tag in ((small, "small"), (large, "large")):
                readings = []
                for _ in range(31):
                    page.goto("about:blank")
                    start = time.perf_counter()
                    page.goto(base + "/#overview?session=" + sid, wait_until="domcontentloaded")
                    wait_render(page, "Boolean(window.auditFrames?.length && document.querySelector('.map-canvas'))")
                    readings.append(1000 * (time.perf_counter()-start))
                record("browser.open_map." + tag, **distribution(readings[1:]))
            views = {key: [] for key in ("qos","overview","compare")}
            for _ in range(31):
                for view, selector in (("qos", "svg.chart"), ("overview", ".map-canvas"), ("compare", ".compare-pickers")):
                    duration = page.evaluate("""async ([view,selector])=>{
                      const t=performance.now();
                      document.querySelector('[data-view="'+view+'"]').click();
                      await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
                      if(!document.querySelector(selector))throw Error(selector);
                      return performance.now()-t;
                    }""", [view, selector])
                    if view == "compare":
                        start = time.perf_counter()
                        page.select_option("#compare-a", small)
                        page.select_option("#compare-b", large)
                        page.get_by_text("Perbandingan sesi", exact=True).first.wait_for()
                        page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
                        duration += 1000 * (time.perf_counter()-start)
                        page.select_option("#compare-b", "")
                    views[view].append(duration)
            for name, values in views.items():
                record("browser." + name, **distribution(values[1:]))
            for speed in (1, 5):
                for trial in (1, 2):
                    run_replay(app, page, base, window, speed, trial)
            record("browser.errors", errors=errors, backend_peak_mib=round(psutil.Process().memory_info().peak_wset / 2**20,1))
        finally:
            chrome.close()
