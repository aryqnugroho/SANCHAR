"""Publication-grade Matplotlib export orchestration and batch ZIP packaging (Python stdlib)."""
from __future__ import annotations

import io
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import zipfile
from pathlib import Path
from typing import Any

from .parsers import number

REPO_ROOT = Path(__file__).resolve().parents[3]

PRESETS: dict[str, dict[str, Any]] = {
    "pens_a4": {
        "id": "pens_a4",
        "label": "Buku PA PENS (A4 · 14,5 × 8,5 cm)",
        "width_in": 5.71,
        "height_in": 3.35,
        "fontsize": 9.5,
        "font": "serif",
        "lang": "id",
        "show_title": False,
        "frame": "boxed",
    },
    "ieee_single": {
        "id": "ieee_single",
        "label": "IEEE Single Column (3,50 × 2,40 in)",
        "width_in": 3.50,
        "height_in": 2.40,
        "fontsize": 8.0,
        "font": "serif",
        "lang": "en",
        "show_title": False,
        "frame": "boxed",
    },
    "ieee_double": {
        "id": "ieee_double",
        "label": "IEEE Double Column (7,16 × 3,10 in)",
        "width_in": 7.16,
        "height_in": 3.10,
        "fontsize": 9.0,
        "font": "serif",
        "lang": "en",
        "show_title": False,
        "frame": "boxed",
    },
    "elsevier_single": {
        "id": "elsevier_single",
        "label": "Elsevier / Springer (90 × 63,5 mm)",
        "width_in": 3.54,
        "height_in": 2.50,
        "fontsize": 8.0,
        "font": "sans",
        "lang": "en",
        "show_title": False,
        "frame": "open",
    },
    "presentation": {
        "id": "presentation",
        "label": "Presentasi Sidang (16:9 · 10,0 × 5,2 in)",
        "width_in": 10.0,
        "height_in": 5.20,
        "fontsize": 11.0,
        "font": "sans",
        "lang": "id",
        "show_title": True,
        "frame": "open",
    },
}

FORMAT_MIME = {
    "pdf": "application/pdf",
    "png": "image/png",
    "svg": "image/svg+xml; charset=utf-8",
    "eps": "application/postscript",
}

_CAP_LOCK = threading.Lock()
_CACHED_WORKER: dict[str, Any] | None = None


def _probe_python(cmd_prefix: list[str]) -> dict[str, Any] | None:
    probe_code = (
        "import json, matplotlib, numpy; "
        "print(json.dumps({'matplotlib': matplotlib.__version__, 'numpy': numpy.__version__}))"
    )
    try:
        proc = subprocess.run(
            [*cmd_prefix, "-c", probe_code],
            capture_output=True,
            text=True,
            timeout=8,
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        versions = json.loads(proc.stdout.strip().splitlines()[-1])
        return {"cmd": cmd_prefix, "versions": versions}
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
        return None


def _detect_matplotlib_worker() -> dict[str, Any]:
    global _CACHED_WORKER
    with _CAP_LOCK:
        if _CACHED_WORKER is not None:
            return _CACHED_WORKER

        # 1. Check in-process first
        try:
            import matplotlib  # type: ignore
            import numpy  # type: ignore

            _CACHED_WORKER = {
                "available": True,
                "mode": "in_process",
                "cmd": [sys.executable],
                "matplotlib_version": getattr(matplotlib, "__version__", "unknown"),
                "numpy_version": getattr(numpy, "__version__", "unknown"),
            }
            return _CACHED_WORKER
        except ImportError:
            pass

        # 2. Check explicit override or Windows py launcher / alternate python executables
        candidates: list[list[str]] = []
        env_py = os.environ.get("SANCHAR_MATPLOTLIB_PYTHON")
        if env_py:
            candidates.append([env_py])
        if shutil.which("py"):
            for ver in ("-3.14", "-3.13", "-3.12", "-3.11"):
                candidates.append(["py", ver])
        for exe in ("python3", "python"):
            resolved = shutil.which(exe)
            if resolved and Path(resolved).resolve() != Path(sys.executable).resolve():
                candidates.append([resolved])

        for cmd in candidates:
            info = _probe_python(cmd)
            if info:
                _CACHED_WORKER = {
                    "available": True,
                    "mode": "subprocess",
                    "cmd": info["cmd"],
                    "matplotlib_version": info["versions"]["matplotlib"],
                    "numpy_version": info["versions"]["numpy"],
                }
                return _CACHED_WORKER

        _CACHED_WORKER = {
            "available": False,
            "mode": "unavailable",
            "cmd": None,
            "matplotlib_version": None,
            "numpy_version": None,
        }
        return _CACHED_WORKER


def get_export_capabilities() -> dict[str, Any]:
    worker = _detect_matplotlib_worker()
    return {
        "matplotlib_available": worker["available"],
        "matplotlib_mode": worker["mode"],
        "matplotlib_version": worker["matplotlib_version"],
        "numpy_version": worker["numpy_version"],
        "formats": ["pdf", "png", "svg", "eps"] if worker["available"] else ["svg", "png"],
        "presets": list(PRESETS.values()),
        "default_preset": "pens_a4",
        "pdf_fonttype": 42,
    }


def sanitize_slug(value: str, fallback: str = "sanchar-figure") -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", str(value or "").strip()).strip("-_").lower()
    return (cleaned[:64] or fallback)


def _assert_no_forbidden_term(text: str) -> None:
    if "goodput" in text.lower():
        raise ValueError("Gunakan istilah baku 'Throughput', bukan 'Goodput'.")


_CSS_COLOR_MAP = {
    "var(--teal)": "#004488",
    "var(--amber)": "#B45309",
    "var(--danger)": "#B91C1C",
    "var(--red)": "#B91C1C",
    "var(--blue)": "#2E75B6",
    "var(--muted)": "#4B5563",
    "var(--ink)": "#111827",
    "var(--accent)": "#004488",
}


def _sanitize_color(raw_color: Any, fallback: str = "#B91C1C") -> str:
    if not raw_color:
        return fallback
    val = str(raw_color).strip()
    low = val.lower()
    if low in _CSS_COLOR_MAP:
        return _CSS_COLOR_MAP[low]
    if low.startswith("var("):
        return fallback
    return val


def validate_figure_spec(raw: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("Spesifikasi grafik harus berupa objek JSON.")
    fmt = str(raw.get("format") or "pdf").lower()
    if fmt not in FORMAT_MIME:
        raise ValueError("Format gambar harus pdf, png, svg, atau eps.")
    preset_id = str(raw.get("preset") or "pens_a4")
    preset = PRESETS.get(preset_id, PRESETS["pens_a4"])
    dpi = int(raw.get("dpi") or 600)
    if not (100 <= dpi <= 900):
        raise ValueError("DPI harus berada di rentang 100–900.")

    kind = str(raw.get("kind") or "timeseries")
    if kind not in {"timeseries", "step", "distance", "correlation", "bar_qos"}:
        raise ValueError("Jenis grafik tidak didukung.")

    title = str(raw.get("title") or "")
    xlabel = str(raw.get("xlabel") or "")
    ylabel = str(raw.get("ylabel") or "")
    caption = str(raw.get("caption") or "")
    for txt in (title, xlabel, ylabel, caption):
        _assert_no_forbidden_term(txt)

    series = raw.get("series") or []
    bar_data = raw.get("bar_data") or []
    if kind != "bar_qos" and not series:
        raise ValueError("Grafik tidak memiliki seri data untuk dirender.")
    if kind == "bar_qos" and not bar_data:
        raise ValueError("Grafik bar QoS tidak memiliki data node.")

    cleaned = dict(raw)
    cleaned["format"] = fmt
    cleaned["preset"] = preset["id"]
    cleaned["dpi"] = dpi
    cleaned["kind"] = kind
    cleaned["slug"] = sanitize_slug(raw.get("slug") or title or kind)
    if isinstance(raw.get("thresholds"), list):
        cleaned["thresholds"] = [
            {**th, "color": _sanitize_color(th.get("color"))}
            for th in raw["thresholds"]
            if isinstance(th, dict)
        ]
    return cleaned


def render_figure(raw_spec: dict[str, Any]) -> tuple[bytes, str, str]:
    """Render a validated figure specification via Matplotlib; returns (bytes, mime, filename)."""
    spec = validate_figure_spec(raw_spec)
    worker = _detect_matplotlib_worker()
    if not worker["available"]:
        raise RuntimeError(
            "Matplotlib tidak tersedia pada environment Python dashboard. Gunakan ekspor browser SVG/PNG atau pasang Matplotlib."
        )

    if worker["mode"] == "in_process":
        from .matplotlib_worker import render_figure_bytes

        payload = render_figure_bytes(spec)
    else:
        proc = subprocess.run(
            [*worker["cmd"], "-m", "dashboard.backend.app.matplotlib_worker"],
            input=json.dumps(spec, ensure_ascii=False, allow_nan=False).encode("utf-8"),
            capture_output=True,
            cwd=str(REPO_ROOT),
            timeout=30,
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout:
            err = proc.stderr.decode("utf-8", errors="replace").strip() or f"exit code {proc.returncode}"
            raise RuntimeError(f"Render Matplotlib gagal: {err}")
        payload = proc.stdout

    fmt = spec["format"]
    filename = f"{spec['slug']}.{fmt}"
    return payload, FORMAT_MIME[fmt], filename


_LATEX_ESCAPES = {
    "\\": r"\textbackslash{}",
    "{": r"\{",
    "}": r"\}",
    "%": r"\%",
    "_": r"\_",
    "&": r"\&",
    "#": r"\#",
    "$": r"\$",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}
_LATEX_ESCAPE_RE = re.compile(r"([\\{}%_&#$~^])")


def _escape_latex(text: Any) -> str:
    return _LATEX_ESCAPE_RE.sub(lambda m: _LATEX_ESCAPES[m.group(1)], str(text or ""))


def build_latex_snippet(spec: dict[str, Any], filename: str) -> str:
    lang = str(spec.get("lang") or "id")
    label = sanitize_slug(spec.get("label") or spec.get("slug") or "sanchar-fig").replace("_", "-")
    raw_caption = str(spec.get("caption") or spec.get("title") or "Hasil pengujian jaringan SANCHAR.").strip()
    caption = _escape_latex(raw_caption)
    width_expr = r"0.48\textwidth" if str(spec.get("preset")) == "ieee_single" else r"0.95\linewidth"
    stem = Path(filename).with_suffix("").as_posix()
    heading_comment = "% Gunakan \\usepackage{graphicx} pada preamble dokumen LaTeX" if lang == "id" else "% Requires \\usepackage{graphicx}"
    return (
        f"{heading_comment}\n"
        "\\begin{figure}[htbp]\n"
        "  \\centering\n"
        f"  \\includegraphics[width={width_expr}]{{figures/{stem}}}\n"
        f"  \\caption{{{caption}}}\n"
        f"  \\label{{fig:{label}}}\n"
        "\\end{figure}"
    )


def _has_finite_points(points: Any) -> bool:
    for p in points or ():
        if isinstance(p, (list, tuple)) and len(p) >= 2 and number(p[0]) is not None and number(p[1]) is not None:
            return True
    return False


def build_session_figure_specs(
    summary: dict[str, Any],
    options: dict[str, Any] | None = None,
    *,
    corpus_rssi_pdr: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Build publication figure specifications for all valid charts in a session summary."""
    opts = options or {}
    preset_id = str(opts.get("preset") or "pens_a4")
    preset = PRESETS.get(preset_id, PRESETS["pens_a4"])
    lang = str(opts.get("lang") or preset["lang"])
    fmt = str(opts.get("img_format") or opts.get("format_img") or "pdf").lower()
    if fmt == "figures_zip":
        fmt = "pdf"
    dpi = int(opts.get("dpi") or 600)
    color_mode = str(opts.get("color_mode") or "colorblind")
    font = str(opts.get("font") or preset["font"])

    common = {
        "preset": preset["id"],
        "format": fmt,
        "dpi": dpi,
        "lang": lang,
        "font": font,
        "color_mode": color_mode,
        "frame": str(opts.get("frame") or preset["frame"]),
        "show_title": bool(opts["show_title"]) if "show_title" in opts else preset["show_title"],
        "show_stats": True,
        "show_thresholds": True,
        "show_trend": True,
    }
    specs: list[dict[str, Any]] = []
    node_meta = {1: "Node 1 (SHM)", 2: "Node 2 (STABILITY)", 3: "Node 3 (VICTIM)"}

    # 1. Wi-Fi RSSI (Hop 1)
    rssi_block = summary.get("rssi") or {}
    wifi_series = []
    for nid in (1, 2, 3):
        src = rssi_block.get(nid) or rssi_block.get(str(nid)) or {}
        if _has_finite_points(src.get("raw")):
            wifi_series.append({"name": node_meta[nid], "points": src["raw"], "dashed": False})
        if _has_finite_points(src.get("ema")):
            wifi_series.append({"name": f"{node_meta[nid]} EMA", "points": src["ema"], "dashed": True})
    if wifi_series:
        specs.append({
            **common,
            "slug": "fig-hop1-wifi-rssi",
            "label": "hop1-wifi-rssi",
            "kind": "timeseries",
            "title": "Wi-Fi RSSI (Hop 1)" if lang == "id" else "Hop 1 Wi-Fi RSSI",
            "caption": (
                "Kekuatan sinyal Wi-Fi 2,4 GHz (raw dan EMA alpha = 0,25) dari Node WSN ke UGV."
                if lang == "id"
                else "Hop 1 2.4 GHz Wi-Fi RSSI (raw and EMA alpha = 0.25) from WSN nodes to UGV."
            ),
            "xlabel": "Uptime UGV (s)" if lang == "id" else "UGV Uptime (s)",
            "ylabel": "Wi-Fi RSSI (dBm)",
            "unit": "dBm",
            "min": -110,
            "max": -20,
            "thresholds": [
                {"axis": "y", "value": -80, "label": "usable >= -80 dBm" if lang == "en" else "Batas usable (-80 dBm)", "color": "#004488"},
                {"axis": "y", "value": -88, "label": "degradasi (-88 dBm)" if lang == "id" else "cliff (-88 dBm)", "color": "#B45309"},
            ],
            "series": wifi_series,
        })

    # 2. Hop 1 QoS per Node (Bar Chart)
    qos_rows = summary.get("qos") or []
    if qos_rows:
        agg_bars = []
        for nid in (1, 2, 3):
            matches = [q for q in qos_rows if q.get("node_id") == nid]
            if not matches:
                continue
            u_sum = sum(q.get("unique") or 0 for q in matches)
            e_sum = sum(q.get("expected") or 0 for q in matches)
            pdr_v = (u_sum * 100.0 / e_sum) if e_sum > 0 else None
            thr_vals = [number((q.get("throughput") or {}).get("value")) for q in matches]
            thr_vals = [v for v in thr_vals if v is not None]
            thr_v = sum(thr_vals) / len(thr_vals) if thr_vals else None
            agg_bars.append({"label": f"N{nid}\n{node_meta[nid].split('(')[1][:-1]}", "pdr": pdr_v, "throughput_bps": thr_v})
        if agg_bars:
            specs.append({
                **common,
                "slug": "fig-hop1-qos-per-node",
                "label": "hop1-qos-per-node",
                "kind": "bar_qos",
                "title": "Perbandingan PDR dan Throughput Hop 1 per Node" if lang == "id" else "Hop 1 PDR and Throughput per Node",
                "caption": (
                    "Perbandingan Packet Delivery Ratio (PDR) dan Throughput Hop 1 (WSN ke UGV) pada masing-masing node sensor."
                    if lang == "id"
                    else "Comparison of Hop 1 (WSN to UGV) Packet Delivery Ratio (PDR) and Throughput per sensor node."
                ),
                "bar_data": agg_bars,
            })

    # 3. Wi-Fi RSSI vs PDR Correlation (prefer corpus if valid, fallback to active session)
    corr_src = corpus_rssi_pdr if (corpus_rssi_pdr and corpus_rssi_pdr.get("has_data")) else (summary.get("wifi_rssi_pdr") or {})
    if corr_src.get("has_data"):
        corr_series = []
        by_node = corr_src.get("by_node") or {}
        for nid in (1, 2, 3):
            pts = by_node.get(str(nid)) or []
            if pts:
                corr_series.append({
                    "name": node_meta[nid],
                    "points": [[p["rssi_med_dbm"], p["pdr_pct"]] for p in pts],
                })
        if corr_series:
            specs.append({
                **common,
                "slug": "fig-wifi-rssi-pdr-correlation",
                "label": "wifi-rssi-pdr-correlation",
                "kind": "correlation",
                "legend_pos": "lower right",
                "title": "Korelasi Kekuatan Sinyal Wi-Fi dan PDR" if lang == "id" else "Correlation Between Wi-Fi RSSI and PDR",
                "caption": (
                    f"Korelasi kekuatan sinyal Wi-Fi (median RSSI AP UGV) terhadap PDR observasi Hop 1 pada {corr_src.get('point_count', 0)} jendela node-boot."
                    if lang == "id"
                    else f"Correlation between Wi-Fi signal strength (UGV AP median RSSI) and Hop 1 PDR across {corr_src.get('point_count', 0)} node-boot windows."
                ),
                "xlabel": "Median Wi-Fi RSSI Sisi AP UGV (dBm)" if lang == "id" else "UGV AP Median Wi-Fi RSSI (dBm)",
                "ylabel": "PDR Observasi UGV (%)" if lang == "id" else "Observed Hop 1 PDR (%)",
                "unit": "%",
                "min": 0,
                "max": 108,
                "thresholds": [
                    {"axis": "x", "value": -80, "label": "Ambang usable (-80 dBm)" if lang == "id" else "Usable (-80 dBm)", "color": "#004488"},
                ],
                "series": corr_series,
            })

    # 4. Zone Timeline
    conn = summary.get("connectivity") or {}
    z_pts = [[p[0], p[1]] for p in (conn.get("series") or []) if len(p) >= 2]
    if _has_finite_points(z_pts):
        specs.append({
            **common,
            "slug": "fig-wifi-zone-timeline",
            "label": "wifi-zone-timeline",
            "kind": "step",
            "title": "Timeline Zona Konektivitas Wi-Fi (Zone ID 0–7)" if lang == "id" else "Wi-Fi Connectivity Zone Timeline (Zone ID 0–7)",
            "caption": (
                "Perubahan Zone ID terkonfirmasi (0–7) selama jendela pengamatan UGV; jeda observasi ditampilkan sebagai celah (gap)."
                if lang == "id"
                else "Confirmed Wi-Fi Zone ID (0–7) timeline during UGV observation; unobserved intervals are preserved as gaps."
            ),
            "xlabel": "Uptime UGV (s)" if lang == "id" else "UGV Uptime (s)",
            "ylabel": "Zone ID (0–7)",
            "unit": "zone",
            "min": 0,
            "max": 7,
            "series": [{"name": "Zone ID", "points": z_pts}],
        })

    # 5. SiK 433 MHz RSSI & Noise Floor (Hop 2)
    sik = summary.get("sik") or {}
    sik_rssi = (sik.get("rssi") or {}).get("series") or {}
    sik_rssi_series = []
    for key, lbl, dashed in (
        ("ugv_rssi", "UGV SiK RSSI", False),
        ("uav_rssi", "UAV SiK RSSI", False),
        ("noise", "Noise Floor", True),
    ):
        if _has_finite_points(sik_rssi.get(key)):
            sik_rssi_series.append({"name": lbl, "points": sik_rssi[key], "dashed": dashed})
    if sik_rssi_series:
        specs.append({
            **common,
            "slug": "fig-hop2-sik-rssi",
            "label": "hop2-sik-rssi",
            "kind": "timeseries",
            "title": "RSSI dan Noise Floor Radio SiK 433 MHz (Hop 2)" if lang == "id" else "Hop 2 433 MHz SiK Radio RSSI and Noise Floor",
            "caption": (
                "Profil kekuatan sinyal terima (RSSI sisi UGV dan UAV) serta noise floor radio SiK 433 MHz (register ATI7)."
                if lang == "id"
                else "Received signal strength (UGV and UAV RSSI) and noise floor of the 433 MHz SiK telemetry link (ATI7)."
            ),
            "xlabel": "Uptime (s)",
            "ylabel": "Level Sinyal SiK (dBm)" if lang == "id" else "SiK Signal Level (dBm)",
            "unit": "dBm",
            "min": -125,
            "max": 10,
            "series": sik_rssi_series,
        })

    # 6. SiK Throughput
    sik_ser = sik.get("series") or {}
    if _has_finite_points(sik_ser.get("throughput")):
        specs.append({
            **common,
            "slug": "fig-hop2-sik-throughput",
            "label": "hop2-sik-throughput",
            "kind": "timeseries",
            "title": "Throughput Link SiK 433 MHz (UGV → UAV)" if lang == "id" else "Hop 2 SiK 433 MHz Link Throughput (UGV → UAV)",
            "caption": (
                "Laju bit efektif frame unik @SIK yang diterima oleh UAV pada link radio 433 MHz."
                if lang == "id"
                else "Effective unique @SIK frame Throughput received at the UAV over the 433 MHz radio link."
            ),
            "xlabel": "Uptime (s)",
            "ylabel": "Throughput (bit/s)",
            "unit": "bit/s",
            "min": 0,
            "series": [{"name": "SiK Throughput", "points": sik_ser["throughput"]}],
        })

    # 7. Distance vs Metrics (Hop 2 & Hop 1)
    da = summary.get("distance_analysis") or {}
    h2 = da.get("hop2") or {}
    if h2.get("has_data"):
        s2, t2 = h2.get("series") or {}, h2.get("trend") or {}
        if _has_finite_points(s2.get("ugv_rssi")) or _has_finite_points(s2.get("uav_rssi")):
            d_series = []
            if _has_finite_points(s2.get("ugv_rssi")):
                d_series.append({"name": "UGV SiK RSSI", "points": s2["ugv_rssi"], "trend": t2.get("ugv_rssi") or []})
            if _has_finite_points(s2.get("uav_rssi")):
                d_series.append({"name": "UAV SiK RSSI", "points": s2["uav_rssi"], "trend": t2.get("uav_rssi") or [], "dashed": True})
            specs.append({
                **common,
                "slug": "fig-hop2-distance-rssi",
                "label": "hop2-distance-rssi",
                "kind": "distance",
                "title": "Korelasi Jarak 2D terhadap SiK RSSI (Hop 2)" if lang == "id" else "2D Distance vs Hop 2 SiK RSSI",
                "caption": (
                    "Hubungan jarak horizontal 2D UGV–UAV terhadap kekuatan sinyal SiK 433 MHz beserta tren rata-rata per interval dan koefisien korelasi."
                    if lang == "id"
                    else "2D horizontal UGV–UAV distance versus 433 MHz SiK RSSI with binned trend and correlation metrics."
                ),
                "xlabel": "Jarak Horizontal 2D (m)" if lang == "id" else "2D Horizontal Distance (m)",
                "ylabel": "SiK RSSI (dBm)",
                "unit": "dBm",
                "min": -125,
                "max": 0,
                "series": d_series,
            })
        if _has_finite_points(s2.get("pdr")):
            specs.append({
                **common,
                "slug": "fig-hop2-distance-pdr",
                "label": "hop2-distance-pdr",
                "kind": "distance",
                "title": "Korelasi Jarak 2D terhadap SiK PDR (Hop 2)" if lang == "id" else "2D Distance vs Hop 2 SiK PDR",
                "caption": (
                    "Rasio penerimaan frame unik @SIK terhadap jarak horizontal 2D UGV–UAV."
                    if lang == "id"
                    else "Hop 2 @SIK Packet Delivery Ratio versus 2D UGV–UAV distance."
                ),
                "xlabel": "Jarak Horizontal 2D (m)" if lang == "id" else "2D Horizontal Distance (m)",
                "ylabel": "SiK PDR (%)",
                "unit": "%",
                "min": 0,
                "max": 105,
                "series": [{"name": "SiK PDR", "points": s2["pdr"], "trend": t2.get("pdr") or []}],
            })

    return specs


def render_figures_batch(raw_specs: list[dict[str, Any]]) -> list[tuple[bytes, str, str]]:
    """Render multiple figure specs in one Matplotlib invocation when running via subprocess."""
    validated = [validate_figure_spec(s) for s in raw_specs]
    if not validated:
        return []
    worker = _detect_matplotlib_worker()
    if not worker["available"]:
        raise RuntimeError(
            "Matplotlib tidak tersedia pada environment Python dashboard. Gunakan ekspor browser SVG/PNG atau pasang Matplotlib."
        )
    if worker["mode"] == "in_process" or len(validated) == 1:
        return [render_figure(s) for s in validated]

    import base64

    proc = subprocess.run(
        [*worker["cmd"], "-m", "dashboard.backend.app.matplotlib_worker"],
        input=json.dumps({"batch": validated}, ensure_ascii=False, allow_nan=False).encode("utf-8"),
        capture_output=True,
        cwd=str(REPO_ROOT),
        timeout=60,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout:
        err = proc.stderr.decode("utf-8", errors="replace").strip() or f"exit code {proc.returncode}"
        raise RuntimeError(f"Batch render Matplotlib gagal: {err}")
    decoded = json.loads(proc.stdout.decode("utf-8"))
    items = decoded.get("items") or []
    if len(items) != len(validated):
        raise RuntimeError("Jumlah output batch Matplotlib tidak sesuai.")
    results = []
    for spec, b64 in zip(validated, items):
        fmt = spec["format"]
        results.append((base64.b64decode(b64), FORMAT_MIME[fmt], f"{spec['slug']}.{fmt}"))
    return results


def render_session_figures_zip(
    summary: dict[str, Any],
    options: dict[str, Any] | None = None,
    *,
    corpus_rssi_pdr: dict[str, Any] | None = None,
) -> bytes:
    """Render all valid session figures into a ZIP bundle with LaTeX snippets and provenance manifest."""
    specs = build_session_figure_specs(summary, options, corpus_rssi_pdr=corpus_rssi_pdr)
    if not specs:
        raise ValueError("Sesi aktif belum memiliki data grafik yang valid untuk diekspor.")

    rendered = render_figures_batch(specs)
    snippets: list[str] = [
        "% SANCHAR — Paket Potongan Kode LaTeX Gambar Otomatis",
        f"% Sesi: {summary.get('session', {}).get('name', 'N/A')} ({summary.get('session', {}).get('id', '')})",
        "",
    ]
    manifest_figures: list[dict[str, Any]] = []
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for idx, (spec, (payload, mime, fname)) in enumerate(zip(specs, rendered), start=1):
            numbered = f"{idx:02d}_{fname}"
            zf.writestr(f"figures/{numbered}", payload)
            snippets.append(f"% --- Gambar {idx}: {spec.get('title', numbered)} ---")
            snippets.append(build_latex_snippet(spec, numbered))
            snippets.append("")
            manifest_figures.append({
                "index": idx,
                "file": f"figures/{numbered}",
                "mime": mime,
                "kind": spec["kind"],
                "title": spec.get("title"),
                "preset": spec["preset"],
                "dpi": spec["dpi"],
                "lang": spec["lang"],
            })

        zf.writestr("figures_latex_snippets.tex", "\n".join(snippets).encode("utf-8"))
        manifest = {
            "session_id": summary.get("session", {}).get("id"),
            "session_name": summary.get("session", {}).get("name"),
            "captured_at": summary.get("session", {}).get("captured_at"),
            "filters": summary.get("filters") or {},
            "capabilities": get_export_capabilities(),
            "figures": manifest_figures,
        }
        zf.writestr("manifest_figures.json", json.dumps(manifest, indent=2, ensure_ascii=False).encode("utf-8"))

    return buf.getvalue()
