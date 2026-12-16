import json
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
import io
from http.server import ThreadingHTTPServer
from pathlib import Path

from dashboard.backend.app.analysis import compute_correlation, summarize, summarize_wifi_rssi_pdr_corpus
from dashboard.backend.app.config import Settings
from dashboard.backend.app.importers import ImportService
from dashboard.backend.app.plot_export import get_export_capabilities, render_figure
from dashboard.backend.app.server import Application, make_handler
from dashboard.backend.app.store import Store

ROOT = Path(__file__).resolve().parents[3]


class PublicationExportTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.settings = Settings(self.root, self.root / "dashboard" / "data")
        self.store = Store(self.settings)
        self.imports = ImportService(self.store)

    def tearDown(self):
        self.imports.close()
        self.temporary.cleanup()

    def _seed_multi_node_sessions(self):
        # Create 4 node-boot windows across 2 sessions spanning strong (-62 dBm) to cliff (-91 dBm)
        sessions = []
        for idx, (rssi_n1, lost_n1, rssi_n2, lost_n2) in enumerate(
            [(-62.0, 0, -70.0, 0), (-78.0, 1, -85.0, 3), (-91.0, 10, -89.0, 6)]
        ):
            folder = self.root / f"sess_{idx}"
            folder.mkdir()
            rows = []
            for nid, rssi_val, lost in ((1, rssi_n1, lost_n1), (2, rssi_n2, lost_n2)):
                for seq in range(1, 21):
                    if 2 <= seq <= lost + 1:
                        continue
                    rows.append({
                        "record_type": "udp_rx",
                        "node_id": nid,
                        "boot_id": f"BOOT-{idx}-{nid}",
                        "ugv_boot_id": f"UGV-{idx}",
                        "status": "ACCEPTED",
                        "seq": seq,
                        "packet_bytes": 400,
                        "rssi_dbm": rssi_val,
                        "rssi_valid": True,
                        "rx_uptime_ms": (nid * 30 + seq) * 1000,
                        "logger_timestamp_local": f"2026-11-20T10:0{idx}:{seq:02d}+07:00",
                    })
            (folder / "telemetry_0001.jsonl").write_text(
                "\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8"
            )
            sessions.append(self.imports.index_directory(folder))
        return sessions

    def test_compute_correlation_accuracy_and_guards(self):
        pos = compute_correlation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])
        self.assertTrue(pos["valid"])
        self.assertEqual(pos["r"], 1.0)
        self.assertEqual(pos["r_squared"], 1.0)
        self.assertEqual(pos["rho"], 1.0)
        self.assertAlmostEqual(pos["slope"], 2.0, places=4)

        neg = compute_correlation([-60, -70, -80, -90], [100, 95, 80, 40])
        self.assertTrue(neg["valid"])
        self.assertGreater(neg["r"], 0.85)  # higher RSSI (less negative) -> higher PDR
        self.assertEqual(neg["rho"], 1.0)

        short = compute_correlation([1, 2], [3, 4])
        self.assertFalse(short["valid"])
        self.assertIsNone(short["r"])

        flat = compute_correlation([1, 2, 3], [5, 5, 5])
        self.assertFalse(flat["valid"])
        self.assertEqual(flat["reason"], "varian nol")

    def test_corpus_wifi_rssi_pdr_correlation(self):
        sids = self._seed_multi_node_sessions()
        corpus = summarize_wifi_rssi_pdr_corpus(self.store, min_expected=15)
        self.assertTrue(corpus["has_data"])
        self.assertEqual(corpus["point_count"], 6)
        self.assertEqual(corpus["session_count"], 3)
        self.assertTrue(corpus["correlation"]["valid"])
        self.assertGreater(corpus["correlation"]["r"], 0.7)
        self.assertIsNotNone(corpus["correlation"]["rho"])
        self.assertIsNotNone(corpus["correlation"]["r_squared"])
        self.assertTrue(len(corpus["bins"]) >= 2)

        # Active session summary also carries wifi_rssi_pdr
        s0 = summarize(self.store, sids[0])
        self.assertIn("wifi_rssi_pdr", s0)
        self.assertTrue(s0["wifi_rssi_pdr"]["has_data"])

    def test_matplotlib_capabilities_and_formats(self):
        caps = get_export_capabilities()
        self.assertTrue(caps["matplotlib_available"])
        self.assertEqual(caps["pdf_fonttype"], 42)
        self.assertEqual(caps["default_preset"], "pens_a4")

        corr_spec = {
            "preset": "pens_a4",
            "format": "pdf",
            "dpi": 600,
            "lang": "id",
            "kind": "correlation",
            "slug": "test-corr-wifi",
            "title": "Korelasi Wi-Fi RSSI dan PDR",
            "xlabel": "Median Wi-Fi RSSI (dBm)",
            "ylabel": "PDR (%)",
            "unit": "%",
            "thresholds": [{"axis": "x", "value": -80, "label": "usable (-80 dBm)"}],
            "series": [
                {"name": "N1 SHM", "points": [[-62, 100], [-78, 95], [-91, 45]]},
                {"name": "N2 STABILITY", "points": [[-70, 100], [-85, 85], [-89, 55]]},
            ],
        }
        pdf_bytes, pdf_mime, pdf_name = render_figure(corr_spec)
        self.assertEqual(pdf_mime, "application/pdf")
        self.assertTrue(pdf_name.endswith(".pdf"))
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))

        # Test 600 DPI PNG and verify pixel dimensions via PIL on py -3.14
        png_spec = dict(corr_spec, format="png", dpi=600, preset="ieee_single", color_mode="grayscale")
        png_bytes, png_mime, _ = render_figure(png_spec)
        self.assertEqual(png_mime, "image/png")
        self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"))
        proc = subprocess.run(
            ["py", "-3.14", "-c", "import sys, io; from PIL import Image; im=Image.open(io.BytesIO(sys.stdin.buffer.read())); print(im.size[0], im.size[1])"],
            input=png_bytes,
            capture_output=True,
            check=True,
        )
        px_w, px_h = map(int, proc.stdout.decode().strip().split())
        self.assertGreater(px_w, 1600)  # 3.50 in * 600 DPI ~ 2100 px (tight bbox)
        self.assertGreater(px_h, 1100)

        # Test SVG has no CSS variables
        svg_bytes, _, _ = render_figure(dict(corr_spec, format="svg"))
        svg_text = svg_bytes.decode("utf-8")
        self.assertIn("<svg", svg_text)
        self.assertNotIn("var(--", svg_text)

        # Test EPS, timeseries with gap (None), step, and bar_qos
        eps_bytes, eps_mime, _ = render_figure(dict(corr_spec, format="eps"))
        self.assertEqual(eps_mime, "application/postscript")
        self.assertTrue(eps_bytes.startswith(b"%!PS-Adobe-"))

        ts_bytes, _, _ = render_figure({
            "preset": "pens_a4",
            "format": "png",
            "dpi": 300,
            "kind": "timeseries",
            "xlabel": "Uptime UGV (s)",
            "ylabel": "Wi-Fi RSSI (dBm)",
            "unit": "dBm",
            "series": [{"name": "Node 1", "points": [[1, -68], [2, None], [3, -72], [4, -75]]}],
        })
        self.assertTrue(ts_bytes.startswith(b"\x89PNG"))

        bar_bytes, _, _ = render_figure({
            "preset": "pens_a4",
            "format": "pdf",
            "kind": "bar_qos",
            "bar_data": [
                {"label": "N1 SHM", "pdr": 100.0, "throughput_bps": 4500.0},
                {"label": "N2 STABILITY", "pdr": 95.36, "throughput_bps": 3980.0},
            ],
        })
        self.assertTrue(bar_bytes.startswith(b"%PDF-"))

    def test_http_endpoints_export_figure_zip_and_origin_guard(self):
        sids = self._seed_multi_node_sessions()
        app = Application(self.settings)
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            with urllib.request.urlopen(f"{base}/api/export/capabilities") as r:
                caps = json.loads(r.read().decode())
                self.assertTrue(caps["matplotlib_available"])

            with urllib.request.urlopen(f"{base}/api/analytics/wifi-rssi-pdr") as r:
                corpus = json.loads(r.read().decode())
                self.assertEqual(corpus["point_count"], 6)
                self.assertTrue(corpus["correlation"]["valid"])

            req = urllib.request.Request(
                f"{base}/api/sessions/{sids[0]}/export/figure",
                data=json.dumps({
                    "preset": "pens_a4",
                    "format": "pdf",
                    "kind": "correlation",
                    "xlabel": "RSSI (dBm)",
                    "ylabel": "PDR (%)",
                    "unit": "%",
                    "thresholds": [
                        {"axis": "x", "value": -80, "color": "var(--teal)", "label": "usable"},
                        {"axis": "y", "value": 50, "color": "var(--amber)", "label": "mid"},
                    ],
                    "series": [{"name": "N1", "points": [[-62, 100], [-78, 95], [-91, 45]]}],
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req) as r:
                self.assertEqual(r.headers.get("Content-Type"), "application/pdf")
                self.assertTrue(r.read().startswith(b"%PDF-"))

            # Cross-origin POST must be blocked with 403
            evil = urllib.request.Request(
                f"{base}/api/sessions/{sids[0]}/export/figure",
                data=b"{}",
                headers={"Content-Type": "application/json", "Origin": "https://evil.example"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(evil)
            self.assertEqual(ctx.exception.code, 403)

            # Batch figures ZIP export
            with urllib.request.urlopen(f"{base}/api/sessions/{sids[0]}/export?format=figures_zip&preset=pens_a4&img_format=pdf") as r:
                self.assertEqual(r.headers.get("Content-Type"), "application/zip")
                zdata = r.read()
            with zipfile.ZipFile(io.BytesIO(zdata)) as zf:
                names = zf.namelist()
                self.assertIn("figures_latex_snippets.tex", names)
                self.assertIn("manifest_figures.json", names)
                pdfs = [n for n in names if n.startswith("figures/") and n.endswith(".pdf")]
                self.assertGreaterEqual(len(pdfs), 3)
                tex = zf.read("figures_latex_snippets.tex").decode("utf-8")
                self.assertNotIn("goodput", tex.lower())
                self.assertIn("\\begin{figure}", tex)
        finally:
            app.close()
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_build_latex_snippet_escapes_special_characters(self):
        from dashboard.backend.app.plot_export import build_latex_snippet

        tex = build_latex_snippet(
            {"caption": r"PDR 100% @ node_1 & #2 ($5) ~ ^ {ok} \end", "slug": "rssi_pdr", "lang": "id"},
            "rssi_pdr.pdf",
        )
        self.assertIn(
            r"\caption{PDR 100\% @ node\_1 \& \#2 (\$5) \textasciitilde{} \textasciicircum{} \{ok\} \textbackslash{}end}",
            tex,
        )


if __name__ == "__main__":
    unittest.main()
