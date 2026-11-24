#!/usr/bin/env python3
"""
Generate publication-grade academic charts, technical diagrams, and verified
metrics JSON for the SANCHAR presentation from actual hardware captures in
results/raw_data/multi_node_telemetry/.

Follows academic-pptx-skill design standards:
- Single sans-serif typeface (Arial)
- Pure white background (#FFFFFF)
- Restricted academic palette: Primary Navy (#1F4E79), Accent Blue (#2E75B6),
  Emphasis Burnt Orange (#C55A11), Neutral Charcoal (#2D2D2D), Muted Slate (#595959)
- Mandatory terminology: ALWAYS "Throughput", NEVER "Goodput"; OWD = NOT MEASURED
"""

from __future__ import annotations

import csv
import json
import statistics
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as patches
import numpy as np

# ---------------------------------------------------------------------------
# Paths & Global Visual Style
# ---------------------------------------------------------------------------
REPO_ROOT = Path(r"d:\PA-WSN-UGV-UAV")
TELEMETRY_ROOT = REPO_ROOT / "results" / "raw_data" / "multi_node_telemetry"
BUILD_DIR = Path(
    r"C:\Users\aryqn\.gemini\antigravity\brain\3064dc40-34f0-4257-b96f-3206ce2bf5bb\scratch\pptx_build"
)
FIG_DIR = BUILD_DIR / "figures"
METRICS_PATH = BUILD_DIR / "metrics_summary.json"

FIG_DIR.mkdir(parents=True, exist_ok=True)

NAVY = "#1F4E79"
BLUE = "#2E75B6"
ORANGE = "#C55A11"
BODY = "#2D2D2D"
MUTED = "#595959"
LIGHT_BLUE = "#EBF3FA"
LIGHT_NAVY = "#D9E6F2"
LIGHT_ORANGE = "#FDF2E9"
LIGHT_YELLOW = "#FFF2CC"
GRID = "#E2E8F0"
BORDER = "#CBD5E1"
WHITE = "#FFFFFF"

plt.rcParams.update(
    {
        "font.family": "sans-serif",
        "font.sans-serif": ["Arial", "DejaVu Sans"],
        "axes.edgecolor": "#94A3B8",
        "axes.linewidth": 0.9,
        "axes.facecolor": WHITE,
        "figure.facecolor": WHITE,
        "savefig.facecolor": WHITE,
        "text.color": BODY,
        "axes.labelcolor": BODY,
        "xtick.color": BODY,
        "ytick.color": BODY,
        "axes.titleweight": "bold",
    }
)


def fmt_id(val: float | int, decimals: int = 1) -> str:
    """Format number with Indonesian decimal comma and thousand dot."""
    if isinstance(val, int) or decimals == 0:
        return f"{int(round(val)):,}".replace(",", ".")
    s = f"{val:,.{decimals}f}"
    return s.replace(",", "_").replace(".", ",").replace("_", ".")


def load_csv(path: Path) -> list[dict[str, str]]:
    if not path.exists() or path.stat().st_size == 0:
        return []
    with path.open("r", encoding="utf-8", errors="replace") as f:
        return list(csv.DictReader(f))


def load_jsonl_count(path: Path) -> int:
    if not path.exists() or path.stat().st_size == 0:
        return 0
    with path.open("r", encoding="utf-8", errors="replace") as f:
        return sum(1 for ln in f if ln.strip())


def style_axes(ax: plt.Axes, grid_axis: str = "y") -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#94A3B8")
    ax.spines["bottom"].set_color("#94A3B8")
    if grid_axis:
        ax.grid(axis=grid_axis, color=GRID, linestyle="-", linewidth=0.7, zorder=0)
    ax.set_axisbelow(True)


# ---------------------------------------------------------------------------
# 1. Exact Corpus Aggregation & Metrics Extraction
# ---------------------------------------------------------------------------
def extract_metrics() -> dict[str, Any]:
    dirs = sorted([d for d in TELEMETRY_ROOT.iterdir() if d.is_dir()])

    stage_defs = [
        ("20261110", "Tahap 1\nBaseline & Buffer\n(10–11 Nov)"),
        ("20261111", "Tahap 1\nBaseline & Buffer\n(10–11 Nov)"),
        ("20261120_0", "Tahap 2\nSiK 433 & UAV\n(20 Nov Dini Hari)"),
        ("20261120_1", "Tahap 3\nGNSS & Long-Run\n(20 Nov Sore)"),
        ("20261123", "Tahap 4\nValidasi UAV\n(23 Nov)"),
    ]
    stage_order = [
        "Tahap 1\nBaseline & Buffer\n(10–11 Nov)",
        "Tahap 2\nSiK 433 & UAV\n(20 Nov Dini Hari)",
        "Tahap 3\nGNSS & Long-Run\n(20 Nov Sore)",
        "Tahap 4\nValidasi UAV\n(23 Nov)",
    ]
    stages = {
        k: {"folders": 0, "tel": 0, "sik": 0, "zone": 0, "snap": 0}
        for k in stage_order
    }

    grand = {"folders": len(dirs), "tel": 0, "sik": 0, "zone": 0, "snap": 0}
    rssi_pdr_points: list[dict[str, Any]] = []
    session_records: dict[str, dict[str, Any]] = {}

    for d in dirs:
        tel = load_csv(d / "telemetry.csv")
        sys_ev = load_csv(d / "system_events.csv")
        zone = load_csv(d / "zone_monitoring.csv")
        sik = load_csv(d / "sik_telemetry.csv")
        qos_csv = load_csv(d / "qos_summary.csv")
        snap_cnt = load_jsonl_count(d / "cluster_snapshots.jsonl")
        mf = (
            json.loads((d / "capture_manifest.json").read_text(encoding="utf-8"))
            if (d / "capture_manifest.json").exists()
            else {}
        )

        max_el = 0.0
        for rows in (tel, sik, zone, sys_ev):
            for r in rows[-5:]:
                el = r.get("logger_elapsed_s")
                if el not in ("", None):
                    try:
                        max_el = max(max_el, float(el))
                    except ValueError:
                        pass

        grand["tel"] += len(tel)
        grand["sik"] += len(sik)
        grand["zone"] += len(zone)
        grand["snap"] += snap_cnt

        st_label = stage_order[-1]
        for prefix, label in stage_defs:
            if d.name.startswith(prefix):
                st_label = label
                break
        stages[st_label]["folders"] += 1
        stages[st_label]["tel"] += len(tel)
        stages[st_label]["sik"] += len(sik)
        stages[st_label]["zone"] += len(zone)
        stages[st_label]["snap"] += snap_cnt

        by_nb: dict[tuple[str, str], list[dict[str, str]]] = defaultdict(list)
        for r in tel:
            nid = str(r.get("node_id") or "")
            bid = str(r.get("boot_id") or "")
            if nid and bid:
                by_nb[(nid, bid)].append(r)

        qos_lookup = {}
        for q in qos_csv:
            qos_lookup[(str(q.get("node_id") or ""), str(q.get("boot_id") or ""))] = q

        node_boot_stats = []
        for (nid, bid), rows in sorted(by_nb.items()):
            rssis = [
                float(r["rssi_dbm"])
                for r in rows
                if r.get("rssi_dbm") not in ("", None)
            ]
            iats = [
                float(r["logger_iat_ms"])
                for r in rows
                if r.get("logger_iat_ms") not in ("", None)
            ]
            jitters = [
                float(r["logger_iat_jitter_ms"])
                for r in rows
                if r.get("logger_iat_jitter_ms") not in ("", None)
            ]
            sizes = [
                len((r.get("payload_json") or "").encode("utf-8"))
                for r in rows
                if r.get("payload_json")
            ]
            seqs = sorted(
                {int(float(r["seq"])) for r in rows if r.get("seq") not in ("", None)}
            )
            q = qos_lookup.get((nid, bid))
            if q and q.get("pdr_pct") not in ("", None):
                pdr = float(q["pdr_pct"])
                plr = float(q["plr_pct"])
                thr = float(q["goodput_bps"]) if q.get("goodput_bps") not in ("", None) else 0.0
                unique_rx = int(float(q["unique_rx"]))
                exp_tx = int(float(q["expected_tx_ok"]))
            elif seqs:
                exp_tx = seqs[-1] - seqs[0] + 1
                unique_rx = len(seqs)
                pdr = (unique_rx * 100.0 / exp_tx) if exp_tx > 0 else 0.0
                plr = 100.0 - pdr
                t_vals = [
                    float(r["logger_elapsed_s"])
                    for r in rows
                    if r.get("logger_elapsed_s") not in ("", None)
                ]
                dt = (max(t_vals) - min(t_vals)) if len(t_vals) >= 2 else 0.0
                thr = (sum(sizes) * 8.0 / dt) if dt > 0 else 0.0
            else:
                continue

            rssi_med = statistics.median(rssis) if rssis else None
            nb_obj = {
                "session": d.name,
                "node_id": int(nid),
                "node_name": {"1": "SHM", "2": "STABILITY", "3": "VICTIM"}.get(nid, f"N{nid}"),
                "boot_id": bid,
                "unique_rx": unique_rx,
                "expected_tx": exp_tx,
                "pdr_pct": round(pdr, 2),
                "plr_pct": round(plr, 2),
                "throughput_bps": round(thr, 1),
                "rssi_med_dbm": round(rssi_med, 1) if rssi_med is not None else None,
                "iat_med_ms": round(statistics.median(iats), 1) if iats else None,
                "jitter_med_ms": round(statistics.median(jitters), 1) if jitters else None,
                "payload_min_b": min(sizes) if sizes else None,
                "payload_max_b": max(sizes) if sizes else None,
            }
            node_boot_stats.append(nb_obj)
            if rssi_med is not None and exp_tx >= 15:
                rssi_pdr_points.append(nb_obj)

        sd_rows = [r for r in sys_ev if r.get("record_type") == "sd_status"]
        sd_ready_cnt = sum(
            1 for r in sd_rows if str(r.get("sd_ready", "")).lower() in ("true", "1")
        )
        sd_drops = [
            int(float(r["sd_queue_dropped"]))
            for r in sd_rows
            if r.get("sd_queue_dropped") not in ("", None)
        ]
        sd_werrs = [
            int(float(r["sd_write_errors"]))
            for r in sd_rows
            if r.get("sd_write_errors") not in ("", None)
        ]
        stale_cnt = sum(
            1
            for r in sys_ev
            if r.get("record_type") == "node_state_transition"
            and (r.get("new_data_state") or r.get("data_state")) == "STALE"
        )

        sik_rx = [r for r in sik if r.get("record_type") == "sik_rx"]
        sik_tx = [r for r in sik if r.get("record_type") == "sik_tx"]
        sik_st = [r for r in sik if r.get("record_type") in ("sik_status", "uav_status")]
        sik_valid_rx = [
            r
            for r in sik_rx
            if r.get("frame_type") != "UNKNOWN"
            and str(r.get("crc_ok", "")).lower() in ("true", "1", "")
        ]
        sik_info: dict[str, Any] = {
            "total": len(sik),
            "rx_count": len(sik_rx),
            "valid_rx_count": len(sik_valid_rx),
            "tx_count": len(sik_tx),
            "status_count": len(sik_st),
        }
        if sik_valid_rx:
            seqs = sorted(
                {
                    int(float(r["sik_seq"]))
                    for r in sik_valid_rx
                    if r.get("sik_seq") not in ("", None)
                }
            )
            exp = (seqs[-1] - seqs[0] + 1) if seqs else 0
            pdr_calc = (len(seqs) * 100.0 / exp) if exp > 0 else 0.0
            last_rx = sik_valid_rx[-1]
            sik_info.update(
                {
                    "seq_first": seqs[0] if seqs else None,
                    "seq_last": seqs[-1] if seqs else None,
                    "unique_seq": len(seqs),
                    "expected_window": exp,
                    "pdr_pct": round(pdr_calc, 2),
                    "last_fw_pdr_pct": round(float(last_rx["pdr_est_pct"]), 2)
                    if last_rx.get("pdr_est_pct") not in ("", None)
                    else None,
                    "last_throughput_bps": round(float(last_rx["throughput_bps"]), 1)
                    if last_rx.get("throughput_bps") not in ("", None)
                    else None,
                    "crc_errors": max(
                        int(float(r["crc_errors"]))
                        for r in sik
                        if r.get("crc_errors") not in ("", None)
                    ),
                    "framing_errors": max(
                        int(float(r["framing_errors"]))
                        for r in sik
                        if r.get("framing_errors") not in ("", None)
                    ),
                    "nodes_relayed": dict(
                        Counter(
                            str(r["node_id"])
                            for r in sik_valid_rx
                            if r.get("node_id") not in ("", None)
                        )
                    ),
                }
            )
        l_rssi = [
            float(r["sik_rssi_dbm"])
            for r in sik
            if r.get("sik_rssi_dbm") not in ("", None)
        ]
        r_rssi = [
            float(r["sik_rem_rssi_dbm"])
            for r in sik
            if r.get("sik_rem_rssi_dbm") not in ("", None)
        ]
        l_noise = [
            float(r["sik_noise_dbm"])
            for r in sik
            if r.get("sik_noise_dbm") not in ("", None)
        ]
        snrs = [
            float(r["sik_snr_db"])
            for r in sik
            if r.get("sik_snr_db") not in ("", None)
        ]
        if l_rssi:
            sik_info["local_rssi_med_dbm"] = round(statistics.median(l_rssi), 1)
        if r_rssi:
            sik_info["rem_rssi_med_dbm"] = round(statistics.median(r_rssi), 1)
        if l_noise:
            sik_info["noise_med_dbm"] = round(statistics.median(l_noise), 1)
        if snrs:
            sik_info["snr_med_db"] = round(statistics.median(snrs), 1)

        session_records[d.name] = {
            "session": d.name,
            "role": mf.get("role") or mf.get("device_role") or ("UAV" if sik_rx else "UGV"),
            "duration_s": round(max_el, 1),
            "tel_count": len(tel),
            "zone_count": len(zone),
            "snap_count": snap_cnt,
            "sd_samples": len(sd_rows),
            "sd_ready_samples": sd_ready_cnt,
            "sd_max_drop": max(sd_drops) if sd_drops else 0,
            "sd_max_werr": max(sd_werrs) if sd_werrs else 0,
            "stale_transitions": stale_cnt,
            "node_boots": node_boot_stats,
            "sik": sik_info,
        }

    summary = {
        "grand_totals": grand,
        "stages": [{"label": k, **stages[k]} for k in stage_order],
        "rssi_pdr_points": rssi_pdr_points,
        "sessions": session_records,
    }
    METRICS_PATH.write_text(
        json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return summary


# ---------------------------------------------------------------------------
# Box & Arrow Helpers
# ---------------------------------------------------------------------------
def draw_box(
    ax: plt.Axes,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str = "",
    body: str = "",
    fc: str = LIGHT_BLUE,
    ec: str = NAVY,
    lw: float = 1.4,
    title_color: str = NAVY,
    title_fs: float = 9.0,
    body_fs: float = 7.4,
    title_bold: bool = True,
    pad: float = 0.015,
    header_band: bool = False,
    zorder: int = 2,
) -> None:
    box = patches.FancyBboxPatch(
        (x, y),
        w,
        h,
        boxstyle=f"round,pad={pad},rounding_size=0.02",
        facecolor=fc,
        edgecolor=ec,
        linewidth=lw,
        zorder=zorder,
    )
    ax.add_patch(box)
    if header_band and title:
        hb_h = min(0.24 * h, 0.28)
        band = patches.FancyBboxPatch(
            (x, y + h - hb_h),
            w,
            hb_h,
            boxstyle=f"round,pad={pad},rounding_size=0.015",
            facecolor=ec,
            edgecolor=ec,
            linewidth=0.8,
            zorder=zorder + 1,
        )
        ax.add_patch(band)
        ax.text(
            x + w / 2,
            y + h - hb_h / 2,
            title,
            ha="center",
            va="center",
            fontsize=title_fs,
            fontweight="bold",
            color=WHITE,
            zorder=zorder + 2,
        )
        if body:
            ax.text(
                x + w / 2,
                y + (h - hb_h) / 2,
                body,
                ha="center",
                va="center",
                fontsize=body_fs,
                color=BODY,
                linespacing=1.25,
                zorder=zorder + 2,
            )
    else:
        if title and body:
            ax.text(
                x + w / 2,
                y + h * 0.67,
                title,
                ha="center",
                va="center",
                fontsize=title_fs,
                fontweight="bold" if title_bold else "normal",
                color=title_color,
                zorder=zorder + 2,
            )
            ax.text(
                x + w / 2,
                y + h * 0.29,
                body,
                ha="center",
                va="center",
                fontsize=body_fs,
                color=BODY,
                linespacing=1.25,
                zorder=zorder + 2,
            )
        elif title:
            ax.text(
                x + w / 2,
                y + h / 2,
                title,
                ha="center",
                va="center",
                fontsize=title_fs,
                fontweight="bold" if title_bold else "normal",
                color=title_color,
                linespacing=1.25,
                zorder=zorder + 2,
            )


def draw_arrow(
    ax: plt.Axes,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    color: str = NAVY,
    lw: float = 1.8,
    ls: str = "-",
    style: str = "-|>",
    zorder: int = 5,
) -> None:
    arr = patches.FancyArrowPatch(
        (x1, y1),
        (x2, y2),
        arrowstyle=style,
        mutation_scale=12,
        linewidth=lw,
        linestyle=ls,
        color=color,
        zorder=zorder,
    )
    ax.add_patch(arr)


# ---------------------------------------------------------------------------
# FIG 01: Full-width System Architecture Diagram (9.0 x 3.45)
# ---------------------------------------------------------------------------
def plot_fig01_architecture() -> None:
    fig = plt.figure(figsize=(9.0, 3.45), dpi=300)
    ax = fig.add_axes([0.01, 0.02, 0.98, 0.96])
    ax.set_xlim(0, 10.2)
    ax.set_ylim(0, 4.0)
    ax.axis("off")

    # Stage 1: WSN Cluster
    ax.text(1.05, 3.78, "1. KLUSTER SENSOR WSN", ha="center", va="center", fontsize=9.2, fontweight="bold", color=NAVY)
    nodes = [
        (0.18, 2.55, "Node 1: SHM", "192.168.11.11 :4210\n5 Fitur · NEO-6M"),
        (0.18, 1.55, "Node 2: STABILITY", "192.168.11.12 :4211\n3 Fitur · NEO-6M"),
        (0.18, 0.55, "Node 3: VICTIM", "192.168.11.13 :4212\n4 Fitur · NEO-6M"),
    ]
    for x, y, t, b in nodes:
        draw_box(ax, x, y, 1.78, 0.78, title=t, body=b, fc=LIGHT_BLUE, ec=BLUE, lw=1.3, title_fs=8.6, body_fs=7.2, pad=0.012)

    for y_src in (2.94, 1.94, 0.94):
        draw_arrow(ax, 1.99, y_src, 3.44, 2.08, color=BLUE, lw=1.5)

    draw_box(
        ax,
        2.08,
        3.08,
        1.28,
        0.58,
        title="HOP 1 · Wi-Fi 2,4 GHz",
        body="SoftAP Ch.6 · UDP:5005\nJSON 594–670 B @ 1 Hz",
        fc=WHITE,
        ec=BORDER,
        lw=1.0,
        title_color=BLUE,
        title_fs=7.2,
        body_fs=6.5,
        pad=0.01,
    )

    # Stage 2: UGV-01
    ax.text(4.58, 3.78, "2. RELAI DARAT (UGV-01)", ha="center", va="center", fontsize=9.2, fontweight="bold", color=NAVY)
    draw_box(ax, 3.48, 0.76, 2.20, 2.78, title="UGV-01 · ESP32-S3", fc=WHITE, ec=NAVY, lw=1.7, header_band=True, title_fs=9.3, pad=0.012)
    ugv_modules = [
        (3.59, 2.40, 1.98, 0.43, "SoftAP 192.168.11.1 + UDP", "SequenceTracker & QoS 32-bit"),
        (3.59, 1.88, 1.98, 0.43, "Latest-State RAM & Zone", "Stale ≥3 s · EMA ≥ −80 dBm"),
        (3.59, 1.36, 1.98, 0.43, "MicroSD FULL_LOG SPI", "CS10 · SCK12 · MISO13 · MOSI11"),
        (3.59, 0.88, 1.98, 0.36, "GPS NEO-M8N (RX16/TX15)", ""),
    ]
    for mx, my, mw, mh, mt, mb in ugv_modules:
        draw_box(ax, mx, my, mw, mh, title=mt, body=mb, fc=LIGHT_NAVY if "RAM" in mt else LIGHT_BLUE, ec=BLUE, lw=0.9, title_fs=7.5, body_fs=6.6, pad=0.008)

    # Arrow Hop 2 UGV -> UAV
    draw_arrow(ax, 5.71, 2.15, 7.42, 2.15, color=ORANGE, lw=2.3)
    draw_box(
        ax,
        5.82,
        2.38,
        1.48,
        1.14,
        title="HOP 2 · SiK 433 MHz",
        body="57600 baud · 64 kbps\n20 dBm · ECC=1 · S10=20\nFrame @SIK|CRC32|JSON\nTX Chunk 120 B / 65 ms",
        fc=LIGHT_ORANGE,
        ec=ORANGE,
        lw=1.3,
        title_color=ORANGE,
        title_fs=7.6,
        body_fs=6.6,
        pad=0.01,
    )

    # Stage 3: UAV-01
    ax.text(8.75, 3.78, "3. PENERIMA UDARA (UAV-01)", ha="center", va="center", fontsize=9.2, fontweight="bold", color=NAVY)
    draw_box(ax, 7.48, 1.45, 2.52, 2.09, title="UAV-01 · ESP32 DevKit V1", fc=WHITE, ec=NAVY, lw=1.7, header_band=True, title_fs=9.2, pad=0.012)
    draw_box(ax, 7.60, 2.48, 2.28, 0.45, title="Mode RX-Only (Wi-Fi & BT OFF)", body="UART2 57600 · Auto-RX GPIO16/18", fc=LIGHT_ORANGE, ec=ORANGE, lw=1.0, title_color=ORANGE, title_fs=7.6, body_fs=6.7, pad=0.008)
    draw_box(ax, 7.60, 1.60, 2.28, 0.74, title="Decoder CRC-32 & QoS Hop 2", body="PDR · PLR · Throughput · IAT/Jitter\nDeteksi CRC/Framing · Emit UAV_JSON:", fc=LIGHT_BLUE, ec=BLUE, lw=0.9, title_fs=7.6, body_fs=6.7, pad=0.008)

    # Stage 4: SANCHAR Dashboard (Bottom right — cleanly sized to prevent overflow)
    draw_box(
        ax,
        5.68,
        0.18,
        4.32,
        0.82,
        title="4. SANCHAR Web Dashboard & Logger (115200 baud USB)",
        body="Auto-deteksi 1 port aktif (UGV COM31 / UAV COM35) · SQLite · QoS/SiK/Map",
        fc=LIGHT_NAVY,
        ec=NAVY,
        lw=1.4,
        title_fs=8.1,
        body_fs=6.9,
        pad=0.01,
    )
    draw_arrow(ax, 4.58, 0.72, 5.64, 0.56, color=MUTED, lw=1.4, ls="--")
    draw_arrow(ax, 8.74, 1.41, 8.74, 1.04, color=MUTED, lw=1.4, ls="--")
    ax.text(4.45, 0.36, "Satu USB aktif pada satu waktu\n(CH343 UGV / CH9102 UAV)", ha="center", va="center", fontsize=6.9, color=MUTED, style="italic")

    fig.savefig(FIG_DIR / "fig01_architecture.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 02: Data Packet Contracts & Payload Sizes (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig02_packet_anatomy() -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)
    ax = fig.add_axes([0.02, 0.03, 0.96, 0.94])
    ax.set_xlim(0, 10)
    ax.set_ylim(0, 6.5)
    ax.axis("off")

    ax.text(0.15, 6.18, "A. Hop 1 — Paket UDP JSON (NODE-FW-0.3-GNSS, Maks 1024 B)", fontsize=9.2, fontweight="bold", color=NAVY)
    segs1 = [
        (0.15, 2.95, "Header & Identitas", "v, node_id, boot_id, seq,\ntx_ok, wifi_rssi, utc=0", LIGHT_NAVY, NAVY),
        (3.16, 2.25, "data.features", "SHM (5) / Stability (3)\n/ Victim (4) fitur sensor", LIGHT_BLUE, BLUE),
        (5.47, 1.75, "data.decision", "event_class /\nclass & score", LIGHT_BLUE, BLUE),
        (7.28, 2.57, "data.gnss (Aditif)", "fix_valid, lat, lon, alt,\nsats, hdop (+225–249 B)", LIGHT_ORANGE, ORANGE),
    ]
    for sx, sw, st, sb, sfc, sec in segs1:
        draw_box(ax, sx, 4.90, sw, 1.0, title=st, body=sb, fc=sfc, ec=sec, lw=1.2, title_fs=7.6, body_fs=6.4, pad=0.012)

    # Size comparison bars cleanly aligned
    ax.text(0.15, 4.24, "Ukuran UDP:", fontsize=7.8, fontweight="bold", color=BODY, va="center")
    ax.text(2.55, 4.44, "Pre-GNSS", ha="right", va="center", fontsize=7.2, color=MUTED)
    ax.text(2.55, 4.05, "Post-GNSS", ha="right", va="center", fontsize=7.2, color=BODY, fontweight="bold")
    scale = 0.0082
    ax.barh([4.44], [431 * scale], height=0.26, left=2.68, color=BLUE, alpha=0.88)
    ax.barh([4.05], [670 * scale], height=0.26, left=2.68, color=ORANGE, alpha=0.88)
    ax.text(2.68 + 431 * scale + 0.14, 4.44, "367–431 B", va="center", fontsize=7.3, color=NAVY, fontweight="bold")
    ax.text(2.68 + 670 * scale + 0.14, 4.05, "594–670 B", va="center", fontsize=7.3, color=ORANGE, fontweight="bold")

    # Section 2
    ax.text(0.15, 3.48, "B. Log Serial & MicroSD UGV (JSON Lines)", fontsize=9.2, fontweight="bold", color=NAVY)
    draw_box(ax, 0.15, 2.55, 4.68, 0.74, title="TELEMETRY_JSON: (udp_rx)", body="Status seq · PDR/PLR/Throughput fw\n+ payload_json utuh node", fc=LIGHT_BLUE, ec=BLUE, lw=1.1, title_fs=7.8, body_fs=6.6, pad=0.012)
    draw_box(ax, 4.98, 2.55, 4.87, 0.74, title="SYSTEM_JSON: (Event & Monitor)", body="wifi_status · sd_status · cluster_snapshot\nsik_tx · sik_status · ugv_gps", fc=LIGHT_NAVY, ec=NAVY, lw=1.1, title_fs=7.8, body_fs=6.6, pad=0.012)

    # Section 3
    ax.text(0.15, 2.06, "C. Hop 2 — Frame SiK Radio 433 MHz & Output UAV-01", fontsize=9.2, fontweight="bold", color=NAVY)
    segs2 = [
        (0.15, 1.32, "@SIK|", "Preamble\n5 B", LIGHT_NAVY, NAVY),
        (1.53, 1.62, "CRC32_8HEX|", "IEEE 802.3\n8 hex + '|'", LIGHT_ORANGE, ORANGE),
        (3.21, 5.75, "JSON Payload (sik_node 571–670 B | sik_hb 269–354 B)", "ugv_boot_id, sik_seq, sik_rssi/noise/snr, zone_id, node state, features", LIGHT_BLUE, BLUE),
        (9.02, 0.83, "\\n", "EOL", LIGHT_NAVY, NAVY),
    ]
    for sx, sw, st, sb, sfc, sec in segs2:
        draw_box(ax, sx, 0.96, sw, 0.90, title=st, body=sb, fc=sfc, ec=sec, lw=1.2, title_fs=7.4, body_fs=6.4, pad=0.012)

    draw_box(
        ax,
        0.15,
        0.14,
        9.70,
        0.64,
        title="Output USB UAV-01 (UAV_JSON:)",
        body="uav_ready  |  sik_rx (CRC-32, PDR/PLR/Throughput Hop 2, IAT)  |  uav_status",
        fc=WHITE,
        ec=BLUE,
        lw=1.0,
        title_color=NAVY,
        title_fs=7.5,
        body_fs=6.8,
        pad=0.01,
    )

    fig.savefig(FIG_DIR / "fig02_packet_anatomy.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 03: UGV Buffer, Zone Monitor & HM-TRP 512 B XRAM Pacing (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig03_buffer_pacing() -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)

    ax_top = fig.add_axes([0.02, 0.56, 0.96, 0.42])
    ax_top.set_xlim(0, 10)
    ax_top.set_ylim(0, 3.0)
    ax_top.axis("off")

    ax_top.text(0.12, 2.74, "A. Alur Latest-State RAM Buffer, Zone Monitor & MicroSD UGV", fontsize=9.1, fontweight="bold", color=NAVY)
    draw_box(ax_top, 0.12, 0.72, 1.82, 1.56, title="UDP :5005 RX", body="Cek IP/Port\nSeqTracker 32-bit\ntx_ok == seq", fc=LIGHT_BLUE, ec=BLUE, title_fs=8.0, body_fs=6.7, pad=0.012)
    draw_box(ax_top, 2.34, 0.72, 2.74, 1.56, title="3-Slot Latest-State RAM", body="AVAILABLE < 3 s | STALE ≥ 3 s\nPayload terakhir TETAP UTUH\nUpdate hanya oleh seq tertinggi", fc=LIGHT_NAVY, ec=NAVY, title_fs=8.0, body_fs=6.7, pad=0.012)
    draw_box(ax_top, 5.48, 1.56, 4.38, 0.78, title="Wi-Fi Zone Monitor (Poll 1 s, Debounce 2×)", body="zone_id 0–7 · usable: EMA ≥ −80 dBm", fc=LIGHT_BLUE, ec=BLUE, title_fs=7.6, body_fs=6.6, pad=0.01)
    draw_box(ax_top, 5.48, 0.54, 4.38, 0.82, title="FreeRTOS MicroSD Writer (Antrean 4096 B)", body="FULL_LOG (5 MiB) · Terisolasi dari loop", fc=WHITE, ec=NAVY, title_fs=7.6, body_fs=6.6, pad=0.01)
    draw_arrow(ax_top, 1.96, 1.50, 2.31, 1.50, color=NAVY, lw=1.5)
    draw_arrow(ax_top, 5.10, 1.80, 5.45, 1.94, color=BLUE, lw=1.4)
    draw_arrow(ax_top, 5.10, 1.20, 5.45, 0.96, color=NAVY, lw=1.4)

    ax = fig.add_axes([0.13, 0.13, 0.83, 0.36])
    style_axes(ax, grid_axis="y")

    ax.plot([0, 95, 115], [0, 512, 575], color=ORANGE, linewidth=2.3, linestyle="--", label="Tanpa Pacing (1× 665 B → meluap ~B ke-533)")
    t_chunk = [0, 21, 65, 86, 130, 151, 195, 216, 260, 281, 325, 340, 390]
    buf_chunk = [0, 105, 45, 145, 75, 175, 105, 195, 120, 205, 130, 185, 95]
    ax.plot(t_chunk, buf_chunk, color=NAVY, linewidth=2.3, label="Chunked TX 120 B / 65 ms (okupansi < 240 B)")

    ax.axhline(512, color=ORANGE, linestyle=":", linewidth=1.4)
    ax.axhspan(512, 690, color=LIGHT_ORANGE, alpha=0.65)
    ax.text(390, 540, "Batas XRAM HM-TRP = 512 B (ECC=1, RTSCTS=0)", ha="right", fontsize=7.3, fontweight="bold", color=ORANGE)
    ax.annotate(
        "Aman (< 240 B)\n0 byte hilang",
        xy=(281, 205),
        xytext=(248, 325),
        fontsize=7.5,
        fontweight="bold",
        color=NAVY,
        arrowprops=dict(arrowstyle="->", color=NAVY, lw=1.2),
        bbox=dict(boxstyle="round,pad=0.25", fc=LIGHT_BLUE, ec=BLUE, lw=0.8),
    )

    ax.set_xlim(0, 398)
    ax.set_ylim(0, 690)
    ax.set_xlabel("Waktu Transmisi UART per Frame (ms)", fontsize=8.3, fontweight="bold")
    ax.set_ylabel("Okupansi XRAM (B)", fontsize=8.3, fontweight="bold")
    ax.set_title("B. Mekanisme Chunked SiK TX Mencegah Overflow XRAM 512 B Radio", fontsize=9.0, color=NAVY, loc="left", pad=4)
    ax.tick_params(labelsize=7.8)
    ax.legend(loc="upper left", bbox_to_anchor=(0.01, 0.72), fontsize=6.9, frameon=True, facecolor=WHITE, edgecolor=BORDER)

    fig.savefig(FIG_DIR / "fig03_buffer_pacing.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 04: Corpus of 19 Captures Across 4 Stages (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig04_test_corpus(summary: dict[str, Any]) -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)
    ax = fig.add_axes([0.13, 0.22, 0.83, 0.67])
    style_axes(ax, grid_axis="y")

    stages = summary["stages"]
    labels = [s["label"] for s in stages]
    tel_vals = [s["tel"] for s in stages]
    sik_vals = [s["sik"] for s in stages]
    x = np.arange(len(labels))
    w = 0.36

    b1 = ax.bar(x - w / 2, tel_vals, width=w, color=NAVY, label="Paket UDP WSN → UGV (baris)")
    b2 = ax.bar(x + w / 2, sik_vals, width=w, color=BLUE, label="Record SiK UGV/UAV (baris)")

    for bar in b1:
        h = bar.get_height()
        if h > 0:
            ax.text(bar.get_x() + bar.get_width() / 2, h + 65, fmt_id(int(h), 0), ha="center", va="bottom", fontsize=8.0, fontweight="bold", color=NAVY)
    for bar in b2:
        h = bar.get_height()
        ax.text(bar.get_x() + bar.get_width() / 2, h + 65, fmt_id(int(h), 0), ha="center", va="bottom", fontsize=8.0, fontweight="bold", color=BLUE)

    tot = summary["grand_totals"]
    ax.text(
        0.98,
        0.95,
        f"Total 19 Folder Sesi (10–23 Nov 2026)\n"
        f"• {fmt_id(tot['tel'], 0)} paket UDP · {fmt_id(tot['zone'], 0)} sampel zona\n"
        f"• {fmt_id(tot['sik'], 0)} record SiK · {fmt_id(tot['snap'], 0)} snapshot",
        transform=ax.transAxes,
        ha="right",
        va="top",
        fontsize=7.6,
        color=NAVY,
        bbox=dict(boxstyle="round,pad=0.35", fc=LIGHT_YELLOW, ec=ORANGE, lw=1.0),
    )

    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=7.8)
    ax.set_ylim(0, max(tel_vals) * 1.42)
    ax.set_ylabel("Jumlah Record Terkumpul", fontsize=8.8, fontweight="bold")
    ax.set_title("Cakupan Pengujian Kronologis (10–23 November 2026)", fontsize=9.6, color=NAVY, loc="left", pad=8)
    ax.tick_params(axis="y", labelsize=8.2)
    ax.legend(loc="upper left", fontsize=7.5, frameon=True, facecolor=WHITE, edgecolor=BORDER)

    fig.savefig(FIG_DIR / "fig04_test_corpus.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 05: Hop 1 Nominal QoS Performance Across Benchmark Runs (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig05_hop1_nominal(summary: dict[str, Any]) -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)
    ax = fig.add_axes([0.12, 0.19, 0.84, 0.67])
    style_axes(ax, grid_axis="y")

    bench = [
        ("20261111_040506_088060", "Baseline 10 Mnt\n(11 Nov 04:05)"),
        ("20261120_022523_783009", "Baseline E1 Bab IV\n(20 Nov 02:25)"),
        ("20261120_044034_626460", "Uji Jarak Dekat\n(20 Nov 04:40)"),
        ("20261123_145537_530968", "Uji Post-GNSS\n(23 Nov 14:55)"),
    ]
    colors = {1: NAVY, 2: BLUE, 3: ORANGE}
    names = {1: "Node 1 (SHM)", 2: "Node 2 (STABILITY)", 3: "Node 3 (VICTIM)"}

    x = np.arange(len(bench))
    w = 0.26

    for i, nid in enumerate([1, 2, 3]):
        vals = []
        for sid, _ in bench:
            nbs = summary["sessions"][sid]["node_boots"]
            match = [n for n in nbs if n["node_id"] == nid]
            vals.append(match[0]["pdr_pct"] if match else 0.0)
        offset = (i - 1) * w
        bars = ax.bar(x + offset, vals, width=w * 0.88, color=colors[nid], label=names[nid])
        for b, v in zip(bars, vals):
            lbl = "100" if abs(v - 100.0) < 0.05 else fmt_id(v, 1)
            ax.text(b.get_x() + b.get_width() / 2, v + 0.8, lbl, ha="center", va="bottom", fontsize=7.1, fontweight="bold", color=colors[nid])

    ax.axhline(95.0, color=MUTED, linestyle="--", linewidth=1.1)
    ax.text(
        2.0,
        92.0,
        "Target keandalan nominal ≥ 95%",
        ha="center",
        fontsize=7.3,
        color=BODY,
        style="italic",
        bbox=dict(boxstyle="round,pad=0.18", fc=WHITE, ec=BORDER, lw=0.6),
    )

    ax.annotate(
        "Throughput post-GNSS naik\nke 4,26–5,37 kbps/node\n(muatan 640–657 B; N3 RSSI −87 dBm)",
        xy=(3 + w, 80.5),
        xytext=(0.15, 65.5),
        fontsize=7.4,
        fontweight="bold",
        color=NAVY,
        arrowprops=dict(arrowstyle="->", color=ORANGE, lw=1.3),
        bbox=dict(boxstyle="round,pad=0.3", fc=LIGHT_YELLOW, ec=ORANGE, lw=0.9),
    )

    ax.set_xticks(x)
    ax.set_xticklabels([b[1] for b in bench], fontsize=8.0)
    ax.set_ylim(60, 108)
    ax.set_ylabel("PDR Hop 1 (%)", fontsize=8.8, fontweight="bold")
    ax.set_title("PDR (%) per Node pada Sesi Pengujian Nominal (0 Paket Duplikat)", fontsize=9.3, color=NAVY, loc="left", pad=8)
    ax.tick_params(axis="y", labelsize=8.2)
    ax.legend(loc="upper left", bbox_to_anchor=(0.0, 1.01), ncol=3, fontsize=7.3, frameon=False)

    fig.savefig(FIG_DIR / "fig05_hop1_nominal.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 06: Wi-Fi AP RSSI vs PDR Scatter Across All Sessions (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig06_rssi_vs_pdr(summary: dict[str, Any]) -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)
    ax = fig.add_axes([0.13, 0.15, 0.83, 0.74])
    style_axes(ax, grid_axis="both")

    pts = summary["rssi_pdr_points"]
    markers = {1: "o", 2: "s", 3: "^"}
    colors = {1: NAVY, 2: BLUE, 3: ORANGE}
    labels = {1: "Node 1 (SHM)", 2: "Node 2 (STABILITY)", 3: "Node 3 (VICTIM)"}

    ax.axvspan(-95, -88, color=LIGHT_ORANGE, alpha=0.85, zorder=0)
    ax.axvline(-80, color=NAVY, linestyle="--", linewidth=1.3, zorder=1)
    ax.text(-79.3, 14, "Ambang usable_mask\n(EMA RSSI ≥ −80 dBm)", fontsize=7.6, fontweight="bold", color=NAVY)

    for nid in [1, 2, 3]:
        sub = [p for p in pts if p["node_id"] == nid]
        xs = [p["rssi_med_dbm"] for p in sub]
        ys = [p["pdr_pct"] for p in sub]
        ax.scatter(xs, ys, marker=markers[nid], color=colors[nid], s=55, edgecolors=WHITE, linewidths=0.8, label=labels[nid], zorder=4)

    ax.annotate(
        "Zona Degradasi Tajam (< −88 dBm)\nPDR anjlok hingga 9,6%–59,8%\n(jitter naik 213–1.609 ms)",
        xy=(-91, 29.9),
        xytext=(-86.5, 42),
        fontsize=7.6,
        fontweight="bold",
        color=ORANGE,
        arrowprops=dict(arrowstyle="->", color=ORANGE, lw=1.3),
        bbox=dict(boxstyle="round,pad=0.3", fc=LIGHT_YELLOW, ec=ORANGE, lw=0.9),
        zorder=5,
    )

    ax.set_xlim(-95, -52)
    ax.set_ylim(0, 108)
    ax.set_xlabel("Median Wi-Fi RSSI Sisi AP UGV (dBm)", fontsize=8.8, fontweight="bold")
    ax.set_ylabel("PDR Observasi UGV (%)", fontsize=8.8, fontweight="bold")
    ax.set_title(f"Korelasi Kekuatan Sinyal Wi-Fi dan PDR ({len(pts)} Sesi Node-Boot)", fontsize=9.6, color=NAVY, loc="left", pad=8)
    ax.tick_params(labelsize=8.2)
    ax.legend(loc="lower right", fontsize=7.6, frameon=True, facecolor=WHITE, edgecolor=BORDER)

    fig.savefig(FIG_DIR / "fig06_rssi_vs_pdr.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 07: Latest-State Buffer Retention & MicroSD Reliability (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig07_buffer_sd_reliability(summary: dict[str, Any]) -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)

    ax1 = fig.add_axes([0.24, 0.59, 0.72, 0.31])
    style_axes(ax1, grid_axis="x")

    sd_sessions = [
        ("Stage 1–2 Normal\n(5 sesi, 11–20 Nov)", 169, 169, 0),
        ("20 Nov 16:01\n(2 boot UGV)", 67, 157, 3935),
        ("20 Nov 16:46\n(SD Tidak Siap)", 0, 16, 725),
        ("23 Nov 16:24\n(SD Tidak Siap)", 0, 121, 2721),
    ]
    y = np.arange(len(sd_sessions))[::-1]
    ready_pct = [r * 100.0 / tot for _, r, tot, _ in sd_sessions]
    cols = [NAVY, BLUE, ORANGE, ORANGE]

    bars = ax1.barh(y, ready_pct, height=0.58, color=cols)
    for bar, (lbl, r, tot, drops), pct in zip(bars, sd_sessions, ready_pct):
        txt = f"{r}/{tot} siap · Drop antrean: {fmt_id(drops, 0)}"
        if pct >= 85:
            ax1.text(3.5, bar.get_y() + bar.get_height() / 2, txt, va="center", ha="left", fontsize=7.4, fontweight="bold", color=WHITE)
        else:
            ax1.text(pct + 2.5, bar.get_y() + bar.get_height() / 2, txt, va="center", ha="left", fontsize=7.3, fontweight="bold", color=BODY)

    ax1.set_yticks(y)
    ax1.set_yticklabels([s[0] for s in sd_sessions], fontsize=7.3)
    ax1.set_xlim(0, 118)
    ax1.set_xlabel("Kesiapan sd_ready (%)", fontsize=7.8, fontweight="bold")
    ax1.set_title("A. Ketahanan Antrean MicroSD FreeRTOS (0 Drop saat SD Siap)", fontsize=9.0, color=NAVY, loc="left", pad=5)
    ax1.tick_params(axis="x", labelsize=7.4)

    ax2 = fig.add_axes([0.13, 0.11, 0.83, 0.31])
    style_axes(ax2, grid_axis="y")

    buf_labels = ["11 Nov 04:01\n(Uji Awal)", "11 Nov 04:18\n(27 STALE)", "20 Nov 03:58\n(Putus-Sambung)", "20 Nov 16:01\n(151 STALE)"]
    snaps = [4, 54, 6, 302]
    stales = [0, 27, 3, 151]
    xb = np.arange(len(buf_labels))
    w = 0.34
    b_sn = ax2.bar(xb - w / 2, snaps, width=w, color=NAVY, label="Cluster Snapshot Emitted")
    b_st = ax2.bar(xb + w / 2, stales, width=w, color=BLUE, label="Transisi STALE (Payload Utuh)")
    for b in b_sn:
        ax2.text(b.get_x() + b.get_width() / 2, b.get_height() + 5, fmt_id(int(b.get_height()), 0), ha="center", va="bottom", fontsize=7.5, fontweight="bold", color=NAVY)
    for b in b_st:
        ax2.text(b.get_x() + b.get_width() / 2, b.get_height() + 5, fmt_id(int(b.get_height()), 0), ha="center", va="bottom", fontsize=7.5, fontweight="bold", color=BLUE)

    ax2.annotate(
        "27/27 retensi payload\nNode 2 = 377 B tetap utuh",
        xy=(1 + w / 2, 28),
        xytext=(0.75, 195),
        fontsize=7.3,
        fontweight="bold",
        color=NAVY,
        arrowprops=dict(arrowstyle="->", color=ORANGE, lw=1.2),
        bbox=dict(boxstyle="round,pad=0.25", fc=LIGHT_YELLOW, ec=ORANGE, lw=0.9),
    )

    ax2.set_xticks(xb)
    ax2.set_xticklabels(buf_labels, fontsize=7.4)
    ax2.set_ylim(0, 415)
    ax2.set_ylabel("Jumlah Event", fontsize=7.8, fontweight="bold")
    ax2.set_title("B. Retensi Payload Latest-State RAM Buffer saat Node STALE", fontsize=9.0, color=NAVY, loc="left", pad=5)
    ax2.tick_params(axis="y", labelsize=7.4)
    ax2.legend(loc="upper left", ncol=2, fontsize=6.9, frameon=True, facecolor=WHITE, edgecolor=BORDER)

    fig.savefig(FIG_DIR / "fig07_buffer_sd_reliability.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 08: SiK 433 MHz RF Optimization & SNR Comparison (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig08_sik_rf_opt() -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)

    # Top panel: FIXED label pairing! y=1 is S10=20/S15=131 (79.55 kHz), y=0 is S10=50/S15=33 (33.65 kHz)
    ax1 = fig.add_axes([0.27, 0.65, 0.69, 0.25])
    style_axes(ax1, grid_axis="x")
    cfg_names = ["S10=50, S15=33\n(Profil Awal)", "S10=20, S15=131\n(Profil Final)"]
    spacings = [33.65, 79.55]
    ax1.barh([0, 1], spacings, height=0.55, color=[ORANGE, NAVY])
    ax1.axvline(76.8, color=BODY, linestyle="--", linewidth=1.3)
    ax1.text(77.8, 0.08, "BW GFSK\n~76,8 kHz", fontsize=7.2, fontweight="bold", color=BODY)
    ax1.text(39.8, 1, "79,55 kHz (LOLOS)", va="center", ha="center", fontsize=7.8, fontweight="bold", color=WHITE)
    ax1.text(35.2, 0, "33,65 kHz (Overlap)", va="center", ha="left", fontsize=7.5, fontweight="bold", color=ORANGE)
    ax1.set_yticks([0, 1])
    ax1.set_yticklabels(cfg_names, fontsize=7.7, fontweight="bold")
    ax1.set_xlim(0, 102)
    ax1.set_xlabel("Lebar Kanal FHSS pada 433,05–434,80 MHz (kHz)", fontsize=7.7, fontweight="bold")
    ax1.set_title("A. Penyelesaian Konflik Kanal FHSS SiK 433 MHz", fontsize=9.0, color=NAVY, loc="left", pad=5)
    ax1.tick_params(axis="x", labelsize=7.4)

    # Bottom panel: Measured RF SNR across sessions
    ax2 = fig.add_axes([0.13, 0.13, 0.83, 0.37])
    style_axes(ax2, grid_axis="y")
    labels = ["Bench E2E\n(PDR 100%)", "20 Nov 04:39\nUAV RX", "20 Nov 04:40\nUGV TX", "23 Nov 14:56\nUAV 5,4 mnt", "20 Nov 16:01\nTerhubung", "20 Nov 16:01\nSiK Putus"]
    snrs = [87.9, 85.8, 82.6, 78.9, 35.8, -0.5]
    bar_cols = [NAVY, NAVY, BLUE, BLUE, BLUE, ORANGE]
    x = np.arange(len(labels))
    bars = ax2.bar(x, snrs, width=0.55, color=bar_cols)
    ax2.axhline(0, color="#94A3B8", linewidth=0.9)
    for b, val in zip(bars, snrs):
        y_txt = val + 2.5 if val >= 0 else val - 9.0
        ax2.text(b.get_x() + b.get_width() / 2, y_txt, f"{fmt_id(val, 1)} dB", ha="center", va="bottom", fontsize=7.5, fontweight="bold", color=ORANGE if val < 0 else NAVY)
    ax2.set_xticks(x)
    ax2.set_xticklabels(labels, fontsize=7.1)
    ax2.set_ylim(-15, 102)
    ax2.set_ylabel("Median SNR SiK (dB)", fontsize=8.1, fontweight="bold")
    ax2.set_title("B. Kualitas Sinyal SNR SiK Radio Antar Pengujian Langsung", fontsize=9.0, color=NAVY, loc="left", pad=5)
    ax2.tick_params(axis="y", labelsize=7.5)

    fig.savefig(FIG_DIR / "fig08_sik_rf_opt.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 09: 5.42-Min Live UAV End-to-End Session Time-Series (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig09_uav_5min_live() -> None:
    rows = load_csv(TELEMETRY_ROOT / "20261123_145629_237425" / "sik_telemetry.csv")
    rx_valid = [
        r for r in rows
        if r.get("record_type") == "sik_rx" and r.get("frame_type") != "UNKNOWN" and r.get("throughput_bps") not in ("", None)
    ]
    st_rows = [
        r for r in rows
        if r.get("record_type") == "uav_status" and r.get("sik_snr_db") not in ("", None)
    ]

    t_rx = [float(r["logger_elapsed_s"]) for r in rx_valid]
    thr_kbps = [float(r["throughput_bps"]) / 1000.0 for r in rx_valid]

    # Locate exact seq 79 gap time
    gap_t = 15.0
    gap_y = 2.95
    for idx in range(len(rx_valid) - 1):
        s0 = int(float(rx_valid[idx]["sik_seq"]))
        s1 = int(float(rx_valid[idx + 1]["sik_seq"]))
        if s1 - s0 > 1:
            gap_t = 0.5 * (t_rx[idx] + t_rx[idx + 1])
            gap_y = 0.5 * (thr_kbps[idx] + thr_kbps[idx + 1])
            break

    t_st = [float(r["logger_elapsed_s"]) for r in st_rows]
    snr_st = [float(r["sik_snr_db"]) for r in st_rows]
    rssi_st = [float(r["sik_rssi_dbm"]) for r in st_rows]

    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)

    # Narrowed width (0.72) so right twin axis on ax2 has clean margin!
    ax1 = fig.add_axes([0.13, 0.54, 0.72, 0.36])
    style_axes(ax1, grid_axis="y")
    ax1.plot(t_rx, thr_kbps, color=NAVY, linewidth=2.0)
    ax1.set_xlim(0, 330)
    ax1.set_ylim(2.4, 3.6)
    ax1.set_ylabel("Throughput (kbps)", fontsize=8.2, fontweight="bold")
    ax1.set_title("Validasi Langsung UAV-01 (23 Nov 14:56 · 325,4 dtk · CONNECTED)", fontsize=8.8, color=NAVY, loc="left", pad=6)
    ax1.tick_params(labelbottom=False, labelsize=7.7)

    ax1.text(
        0.98,
        0.91,
        "183/184 frame (PDR 99,46%)\n"
        "Node 1/2/3 = 61 / 61 / 61 frame\n"
        "Throughput akhir: 2,95 kbps | 1 CRC err",
        transform=ax1.transAxes,
        ha="right",
        va="top",
        fontsize=7.2,
        fontweight="bold",
        color=NAVY,
        bbox=dict(boxstyle="round,pad=0.26", fc=LIGHT_YELLOW, ec=ORANGE, lw=0.9),
    )
    ax1.annotate(
        "1 frame hilang (seq 79)",
        xy=(gap_t, gap_y),
        xytext=(gap_t + 26, 2.53),
        fontsize=7.2,
        color=ORANGE,
        fontweight="bold",
        arrowprops=dict(arrowstyle="->", color=ORANGE, lw=1.1),
    )

    ax2 = fig.add_axes([0.13, 0.13, 0.72, 0.35])
    style_axes(ax2, grid_axis="y")
    l1, = ax2.plot(t_st, snr_st, color=BLUE, linewidth=1.8, label="SNR SiK (dB, kiri)")
    ax2.set_xlim(0, 330)
    ax2.set_ylim(68, 86)
    ax2.set_xlabel("Waktu Observasi Sesi UAV-01 (detik)", fontsize=8.3, fontweight="bold")
    ax2.set_ylabel("SNR (dB)", fontsize=8.2, fontweight="bold", color=BLUE)
    ax2.tick_params(axis="y", labelcolor=BLUE, labelsize=7.7)
    ax2.tick_params(axis="x", labelsize=7.7)

    ax2_r = ax2.twinx()
    ax2_r.spines["top"].set_visible(False)
    ax2_r.spines["right"].set_color(ORANGE)
    l2, = ax2_r.plot(t_st, rssi_st, color=ORANGE, linewidth=1.4, linestyle="--", label="RSSI SiK (dBm, kanan)")
    ax2_r.set_ylim(-35, -15)
    ax2_r.set_ylabel("RSSI (dBm)", fontsize=8.1, fontweight="bold", color=ORANGE)
    ax2_r.tick_params(axis="y", labelcolor=ORANGE, labelsize=7.7)

    lines = [l1, l2]
    ax2.legend(lines, [l.get_label() for l in lines], loc="lower right", fontsize=7.0, frameon=True, facecolor=WHITE, edgecolor=BORDER)

    fig.savefig(FIG_DIR / "fig09_uav_5min_live.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 10: GNSS Fix Integration & Long-Run Field Anomalies (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig10_gnss_anomalies() -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)

    ax1 = fig.add_axes([0.23, 0.62, 0.73, 0.29])
    style_axes(ax1, grid_axis="x")
    devs = ["UGV (NEO-M8N)", "Node 2 (NEO-6M)", "Node 1 (NEO-6M)", "Node 3 (NEO-6M)"]
    fix_pcts = [0.0, 0.0, 0.0, 462 * 100.0 / 543]
    cols = [BORDER, BORDER, BORDER, NAVY]
    ax1.barh(np.arange(4), fix_pcts, height=0.66, color=cols)
    ax1.text(
        82.0,
        3,
        "85,1% (462/543) · 5 sat\n(−7,2768°, 112,7949°)",
        va="center",
        ha="right",
        fontsize=6.8,
        fontweight="bold",
        color=WHITE,
        linespacing=1.15,
    )
    for idx in (0, 1, 2):
        ax1.text(2.5, idx, "0% fix (kendala modul/antena, bukan firmware)", va="center", ha="left", fontsize=7.0, color=MUTED)
    ax1.set_yticks(np.arange(4))
    ax1.set_yticklabels(devs, fontsize=7.4, fontweight="bold")
    ax1.set_xlim(0, 102)
    ax1.set_xlabel("Valid 2D Fix GNSS (%)", fontsize=7.5, fontweight="bold")
    ax1.set_title("A. Integrasi GNSS pada Uji Live 26,6 Menit (20 Nov 16:01)", fontsize=8.8, color=NAVY, loc="left", pad=4)
    ax1.tick_params(axis="x", labelsize=7.2)

    rows = load_csv(TELEMETRY_ROOT / "20261120_160127_016269" / "sik_telemetry.csv")
    st_rows = [r for r in rows if r.get("record_type") == "sik_status" and r.get("sik_rssi_dbm") not in ("", None)]
    ts = [float(r["logger_elapsed_s"]) for r in st_rows]
    rssis = [float(r["sik_rssi_dbm"]) for r in st_rows]

    ax2 = fig.add_axes([0.13, 0.12, 0.83, 0.31])
    style_axes(ax2, grid_axis="y")
    ax2.axvspan(888, 1080, color=LIGHT_BLUE, alpha=0.9, zorder=0)
    ax2.plot(ts, rssis, color=NAVY, linewidth=1.7)
    ax2.axvline(932.5, color=BLUE, linestyle=":", linewidth=1.2)

    ax2.annotate(
        "UAV aktif (t = 888–1080 s)\nCONNECTED (−48,1 dBm, SNR 65,8 dB)\nPutus mendadak @ t = 1080,5 s",
        xy=(980, -52),
        xytext=(90, -73),
        fontsize=7.0,
        fontweight="bold",
        color=ORANGE,
        arrowprops=dict(arrowstyle="->", color=ORANGE, lw=1.2),
        bbox=dict(boxstyle="round,pad=0.25", fc=LIGHT_YELLOW, ec=ORANGE, lw=0.9),
    )

    ax2.set_xlim(0, 1600)
    ax2.set_ylim(-122, -40)
    ax2.set_xlabel("Waktu Sesi 20261120_160127 (detik)", fontsize=7.8, fontweight="bold")
    ax2.set_ylabel("RSSI SiK (dBm)", fontsize=7.8, fontweight="bold")
    ax2.set_title("B. Profil Putus-Sambung Link SiK & Efek Multi-Boot UGV", fontsize=8.8, color=NAVY, loc="left", pad=4)
    ax2.tick_params(labelsize=7.3)

    fig.savefig(FIG_DIR / "fig10_gnss_anomalies.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 11: Rebuilt Scenario E2 Diagram (UGV Mobility Across Phases A/B/C)
# ---------------------------------------------------------------------------
def plot_fig11_scenario_e2() -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)
    ax = fig.add_axes([0.02, 0.03, 0.96, 0.94])
    ax.set_xlim(0, 10)
    ax.set_ylim(0, 6.4)
    ax.axis("off")

    ax.text(0.15, 6.10, "Skenario E2 — Skema Mobilitas UGV Lintas 3 Fase Cakupan", fontsize=9.4, fontweight="bold", color=NAVY)

    centers = [
        (2.05, 3.82, "Node 1\nSHM (IP .11)", NAVY, LIGHT_BLUE),
        (4.95, 3.82, "Node 2\nSTABILITY (.12)", BLUE, LIGHT_BLUE),
        (7.85, 3.82, "Node 3\nVICTIM (.13)", ORANGE, LIGHT_ORANGE),
    ]
    for cx, cy, lbl, ec, fc in centers:
        circ = patches.Circle((cx, cy), 1.72, facecolor=fc, edgecolor=ec, linestyle="--", linewidth=1.4, alpha=0.35, zorder=1)
        ax.add_patch(circ)
        parts = lbl.split("\n")
        draw_box(ax, cx - 0.72, cy + 0.56, 1.44, 0.74, title=parts[0], body=parts[1], fc=WHITE, ec=ec, lw=1.4, title_color=ec, title_fs=8.2, body_fs=6.9, pad=0.012)

    draw_arrow(ax, 1.0, 2.86, 8.65, 2.86, color=NAVY, lw=2.4)
    ax.text(8.78, 2.86, "Arah Gerak\nUGV", va="center", ha="left", fontsize=7.4, fontweight="bold", color=NAVY)

    # Evenly spaced Phase dots & Phase description boxes (zero overlap!)
    ugv_phases = [
        (1.65, 1.72, "Fase A", "N1 Dalam · N2,N3 Luar\nTarget: zone_id = 1"),
        (3.85, 4.95, "Fase B", "N1,N2 Dalam · N3 Luar\nTarget: zone_id = 3"),
        (6.40, 8.18, "Fase C", "N2,N3 Dalam · N1 Luar\nTarget: zone_id = 6"),
    ]
    for dot_x, box_cx, ft, fb in ugv_phases:
        ax.scatter([dot_x], [2.86], s=140, color=NAVY, edgecolors=WHITE, linewidth=1.5, zorder=6)
        ax.text(dot_x, 2.86, ft[-1], ha="center", va="center", fontsize=7.5, fontweight="bold", color=WHITE, zorder=7)
        draw_box(
            ax,
            box_cx - 1.38,
            1.02,
            2.76,
            1.16,
            title=ft,
            body=fb,
            fc=LIGHT_NAVY if ft != "Fase C" else LIGHT_YELLOW,
            ec=NAVY if ft != "Fase C" else ORANGE,
            lw=1.2,
            title_color=NAVY if ft != "Fase C" else ORANGE,
            title_fs=8.4,
            body_fs=7.1,
            pad=0.012,
        )
        draw_arrow(ax, dot_x, 2.70, box_cx, 2.22, color=MUTED, lw=1.0, ls=":")

    ax.text(
        5.0,
        0.42,
        "Metrik Observasi Tabel 4.8: waktu paket valid pertama N2 (Fase B) & N3 (Fase C),\nwaktu N1 menjadi STALE (> 3 s), serta konsistensi usable_mask EMA ≥ −80 dBm.",
        ha="center",
        va="center",
        fontsize=7.2,
        color=MUTED,
        style="italic",
        linespacing=1.25,
    )

    fig.savefig(FIG_DIR / "fig11_scenario_e2.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# FIG 12: Rebuilt Scenario E3 & E4 Diagrams (5.65 x 3.65)
# ---------------------------------------------------------------------------
def plot_fig12_scenario_e3_e4() -> None:
    fig = plt.figure(figsize=(5.65, 3.65), dpi=300)
    ax = fig.add_axes([0.02, 0.03, 0.96, 0.94])
    ax.set_xlim(0, 10)
    ax.set_ylim(0, 6.4)
    ax.axis("off")

    # Top Section: Scenario E3 (clean arrows between boxes, zero text crossing!)
    ax.text(0.15, 6.08, "A. Skenario E3 — Variasi Jarak UGV–UAV (LOS vs NLOS)", fontsize=9.2, fontweight="bold", color=NAVY)
    draw_box(
        ax,
        0.18,
        3.96,
        1.85,
        1.72,
        title="UGV Tetap",
        body="SiK 433 MHz\n64 kbps · 20 dBm\nECC=1 · S10=20\nS15=131 (tetap)",
        fc=LIGHT_NAVY,
        ec=NAVY,
        lw=1.4,
        title_fs=8.2,
        body_fs=6.8,
        pad=0.012,
    )

    # LOS Row: UGV -> Referensi -> Titik 1 -> Titik 2
    draw_arrow(ax, 2.06, 5.26, 2.72, 5.26, color=BLUE, lw=1.7)
    draw_box(ax, 2.78, 5.00, 1.55, 0.54, title="Referensi", fc=LIGHT_BLUE, ec=BLUE, lw=1.1, title_fs=7.4, pad=0.01)
    draw_arrow(ax, 4.38, 5.26, 5.00, 5.26, color=BLUE, lw=1.7)
    draw_box(ax, 5.06, 5.00, 1.85, 0.54, title="Titik 1 (LOS)", fc=LIGHT_BLUE, ec=BLUE, lw=1.1, title_fs=7.4, pad=0.01)
    draw_arrow(ax, 6.96, 5.26, 7.58, 5.26, color=BLUE, lw=1.7)
    draw_box(ax, 7.64, 5.00, 2.15, 0.54, title="Titik 2 (LOS Jauh)", fc=LIGHT_BLUE, ec=BLUE, lw=1.1, title_fs=7.4, pad=0.01)

    # NLOS Row: UGV -> Penghalang -> Titik Uji NLOS
    draw_arrow(ax, 2.06, 4.28, 2.86, 4.28, color=ORANGE, lw=1.7, ls="--")
    draw_box(ax, 2.92, 3.96, 1.90, 0.64, title="Penghalang (NLOS)", body="Redaman non-LOS", fc=LIGHT_ORANGE, ec=ORANGE, lw=1.1, title_color=ORANGE, title_fs=7.2, body_fs=6.5, pad=0.01)
    draw_arrow(ax, 4.88, 4.28, 5.66, 4.28, color=ORANGE, lw=1.7, ls="--")
    draw_box(ax, 5.72, 3.96, 4.07, 0.64, title="Titik Uji NLOS (Jarak Setara)", body="Bandingkan PDR · PLR · SNR · CRC · Batas Jarak", fc=LIGHT_YELLOW, ec=ORANGE, lw=1.1, title_color=ORANGE, title_fs=7.3, body_fs=6.6, pad=0.01)

    # Bottom Section: Scenario E4
    ax.text(0.15, 3.25, "B. Skenario E4 — Dua Klaster (6 Node) & Penerusan ke Server", fontsize=9.2, fontweight="bold", color=NAVY)
    draw_box(ax, 0.18, 1.78, 2.35, 1.12, title="Klaster 1 · UGV 1", body="Node 1–3 · Giliran 1\nRingkasan per node (SiK)", fc=LIGHT_BLUE, ec=BLUE, lw=1.2, title_fs=8.1, body_fs=6.9, pad=0.012)
    draw_box(ax, 0.18, 0.44, 2.35, 1.12, title="Klaster 2 · UGV 2", body="Node 4–6 · Giliran 2\nJadwal bergilir terpisah", fc=LIGHT_BLUE, ec=BLUE, lw=1.2, title_fs=8.1, body_fs=6.9, pad=0.012)
    draw_arrow(ax, 2.58, 2.34, 4.02, 1.85, color=NAVY, lw=1.7)
    draw_arrow(ax, 2.58, 1.00, 4.02, 1.45, color=NAVY, lw=1.7)

    draw_box(ax, 4.08, 0.92, 2.30, 1.48, title="UAV-01 Agregasi", body="SiK 433 MHz RX\nGabung sumber 6 node\n& lacak identitas klaster", fc=LIGHT_NAVY, ec=NAVY, lw=1.4, title_fs=8.2, body_fs=6.8, pad=0.012)
    draw_arrow(ax, 6.43, 1.66, 7.05, 1.66, color=ORANGE, lw=2.0)
    draw_box(ax, 7.11, 0.62, 2.68, 2.12, title="Server Pusat", body="Validasi 6 sumber\nTarget Ukuran UTF-8 Bab III:\n• 1 klaster: 2.033–2.055 B\n• 2 klaster: 3.982–4.026 B", fc=LIGHT_YELLOW, ec=ORANGE, lw=1.3, title_color=NAVY, title_fs=8.3, body_fs=6.9, pad=0.012)

    fig.savefig(FIG_DIR / "fig12_scenario_e3_e4.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Main Runner
# ---------------------------------------------------------------------------
def main() -> None:
    summary = extract_metrics()
    plot_fig01_architecture()
    plot_fig02_packet_anatomy()
    plot_fig03_buffer_pacing()
    plot_fig04_test_corpus(summary)
    plot_fig05_hop1_nominal(summary)
    plot_fig06_rssi_vs_pdr(summary)
    plot_fig07_buffer_sd_reliability(summary)
    plot_fig08_sik_rf_opt()
    plot_fig09_uav_5min_live()
    plot_fig10_gnss_anomalies()
    plot_fig11_scenario_e2()
    plot_fig12_scenario_e3_e4()
    print("Regenerated 12 clean figures successfully.")


if __name__ == "__main__":
    main()
