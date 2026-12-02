"""Publication-grade Matplotlib figure renderer (runs in-process or via subprocess CLI)."""
from __future__ import annotations

import io
import json
import math
import sys
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import AutoMinorLocator, FuncFormatter, MaxNLocator
import numpy as np

try:
    from scipy import stats as scipy_stats
except ImportError:  # pragma: no cover - scipy optional
    scipy_stats = None

PRESETS: dict[str, dict[str, Any]] = {
    "pens_a4": {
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

PALETTES = {
    "colorblind": ["#004488", "#BB5566", "#009988", "#DDAA33", "#332288", "#AA3377"],
    "grayscale": ["#111111", "#4B5563", "#737373", "#9CA3AF", "#262626", "#525252"],
}
LINESTYLES = ["-", "--", "-.", ":"]
MARKERS = ["o", "s", "^", "D", "v", "P"]


def _fmt_number(val: float, decimals: int = 2, lang: str = "id") -> str:
    if not math.isfinite(val):
        return "N/A"
    if abs(val) < 1e-12:
        val = 0.0
    neg = val < 0
    abs_val = abs(val)
    if decimals <= 0:
        s = f"{int(round(abs_val)):,}"
    else:
        s = f"{abs_val:,.{decimals}f}"
        if "." in s:
            s = s.rstrip("0").rstrip(".")
    if lang == "id":
        s = s.replace(",", "_").replace(".", ",").replace("_", ".")
    return ("\u2212" + s) if neg else s


def _make_tick_formatter(lang: str = "id", is_int: bool = False):
    def _formatter(val: float, _pos: Any) -> str:
        if not math.isfinite(val):
            return ""
        if is_int or abs(val - round(val)) < 1e-6:
            return _fmt_number(round(val), 0, lang)
        if abs(val) >= 100:
            return _fmt_number(val, 1, lang)
        return _fmt_number(val, 2, lang)

    return FuncFormatter(_formatter)


def _compute_corr_np(xs: list[float], ys: list[float]) -> dict[str, Any]:
    pairs = [
        (float(x), float(y))
        for x, y in zip(xs, ys)
        if x is not None and y is not None and math.isfinite(float(x)) and math.isfinite(float(y))
    ]
    n = len(pairs)
    if n < 3:
        return {"n": n, "r": None, "r_squared": None, "rho": None, "slope": None, "intercept": None, "valid": False}
    ax = np.asarray([p[0] for p in pairs], dtype=float)
    ay = np.asarray([p[1] for p in pairs], dtype=float)
    if np.std(ax) <= 0 or np.std(ay) <= 0:
        return {"n": n, "r": None, "r_squared": None, "rho": None, "slope": None, "intercept": None, "valid": False}
    r_val = float(np.clip(np.corrcoef(ax, ay)[0, 1], -1.0, 1.0))
    slope, intercept = np.polyfit(ax, ay, 1)
    rho_val = None
    if scipy_stats is not None:
        try:
            sp = scipy_stats.spearmanr(ax, ay)
            if math.isfinite(float(sp.statistic)):
                rho_val = float(np.clip(sp.statistic, -1.0, 1.0))
        except Exception:
            rho_val = None
    if rho_val is None:
        rx = np.argsort(np.argsort(ax)).astype(float)
        ry = np.argsort(np.argsort(ay)).astype(float)
        if np.std(rx) > 0 and np.std(ry) > 0:
            rho_val = float(np.clip(np.corrcoef(rx, ry)[0, 1], -1.0, 1.0))
    return {
        "n": n,
        "r": round(r_val, 4),
        "r_squared": round(r_val * r_val, 4),
        "rho": round(rho_val, 4) if rho_val is not None else None,
        "slope": float(slope),
        "intercept": float(intercept),
        "valid": True,
    }


def _configure_rcparams(preset: dict[str, Any], options: dict[str, Any]) -> float:
    base_fs = float(options.get("fontsize") or preset["fontsize"])
    font_mode = options.get("font") or preset["font"]
    frame = options.get("frame") or preset["frame"]
    is_boxed = frame == "boxed"
    font_list = (
        ["Times New Roman", "STIXGeneral", "DejaVu Serif"]
        if font_mode == "serif"
        else ["Arial", "Helvetica", "DejaVu Sans"]
    )
    plt.rcParams.update(
        {
            "font.family": "serif" if font_mode == "serif" else "sans-serif",
            "font.serif": ["Times New Roman", "STIXGeneral", "DejaVu Serif"],
            "font.sans-serif": ["Arial", "Helvetica", "DejaVu Sans"],
            "mathtext.fontset": "stix" if font_mode == "serif" else "dejavusans",
            "font.size": base_fs,
            "axes.labelsize": base_fs,
            "axes.titlesize": base_fs + 1.0,
            "axes.titleweight": "bold",
            "xtick.labelsize": max(6.5, base_fs - 1.0),
            "ytick.labelsize": max(6.5, base_fs - 1.0),
            "legend.fontsize": max(6.5, base_fs - 1.2),
            "axes.linewidth": 0.85,
            "axes.edgecolor": "#1F2937",
            "axes.facecolor": "#FFFFFF",
            "figure.facecolor": "#FFFFFF",
            "savefig.facecolor": "#FFFFFF",
            "xtick.color": "#111827",
            "ytick.color": "#111827",
            "text.color": "#111827",
            "xtick.direction": "in" if is_boxed else "out",
            "ytick.direction": "in" if is_boxed else "out",
            "xtick.top": is_boxed,
            "ytick.right": is_boxed,
            "xtick.major.width": 0.75,
            "ytick.major.width": 0.75,
            "xtick.minor.width": 0.5,
            "ytick.minor.width": 0.5,
            "pdf.fonttype": 42,
            "ps.fonttype": 42,
            "svg.fonttype": "none",
            "axes.unicode_minus": True,
        }
    )
    return base_fs


def _apply_axes_polish(ax: plt.Axes, *, frame: str, lang: str, is_step: bool = False, x_is_time: bool = False) -> None:
    is_boxed = frame == "boxed"
    ax.spines["top"].set_visible(is_boxed)
    ax.spines["right"].set_visible(is_boxed)
    for sp in ("top", "right", "bottom", "left"):
        ax.spines[sp].set_color("#1F2937")
        ax.spines[sp].set_linewidth(0.85)
    ax.grid(True, which="major", color="#D1D5DB", linestyle="-", linewidth=0.55, alpha=0.8, zorder=0)
    ax.grid(True, which="minor", color="#E5E7EB", linestyle=":", linewidth=0.4, alpha=0.65, zorder=0)
    ax.set_axisbelow(True)
    ax.xaxis.set_minor_locator(AutoMinorLocator(2))
    if not is_step:
        ax.yaxis.set_minor_locator(AutoMinorLocator(2))
    ax.yaxis.set_major_formatter(_make_tick_formatter(lang, is_int=is_step))
    if not x_is_time:
        ax.xaxis.set_major_formatter(_make_tick_formatter(lang))


def _place_legend(ax: plt.Axes, legend_pos: str, n_items: int, base_fs: float) -> None:
    if n_items <= 0 or legend_pos == "none":
        return
    if legend_pos == "top":
        ncol = min(n_items, 3 if base_fs >= 9 else 2)
        ax.legend(
            loc="lower center",
            bbox_to_anchor=(0.5, 1.02),
            ncol=ncol,
            frameon=True,
            facecolor="#FFFFFF",
            edgecolor="#CBD5E1",
            framealpha=0.96,
            borderpad=0.35,
            handlelength=2.2,
            columnspacing=1.1,
        )
        return
    loc_map = {
        "auto": "best",
        "upper right": "upper right",
        "upper left": "upper left",
        "lower right": "lower right",
        "lower left": "lower left",
    }
    ax.legend(
        loc=loc_map.get(legend_pos, "best"),
        frameon=True,
        facecolor="#FFFFFF",
        edgecolor="#CBD5E1",
        framealpha=0.92,
        borderpad=0.4,
        handlelength=2.2,
    )


def _draw_stats_box(ax: plt.Axes, lines: list[str], *, loc: str = "upper left", base_fs: float = 9.0) -> None:
    if not lines:
        return
    coords = {
        "upper left": (0.025, 0.965, "left", "top"),
        "upper right": (0.975, 0.965, "right", "top"),
        "lower left": (0.025, 0.035, "left", "bottom"),
        "lower right": (0.975, 0.035, "right", "bottom"),
    }
    x, y, ha, va = coords.get(loc, coords["upper left"])
    ax.text(
        x,
        y,
        "\n".join(lines),
        transform=ax.transAxes,
        ha=ha,
        va=va,
        fontsize=max(6.2, base_fs - 1.5),
        color="#111827",
        bbox=dict(boxstyle="round,pad=0.32", facecolor="#FFFFFF", edgecolor="#94A3B8", linewidth=0.7, alpha=0.93),
        zorder=8,
    )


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


def _resolve_color(raw_color: Any, *, fallback: str = "#B91C1C", grayscale: bool = False) -> str:
    if grayscale:
        return "#374151"
    if not raw_color:
        return fallback
    val = str(raw_color).strip()
    low = val.lower()
    if low in _CSS_COLOR_MAP:
        return _CSS_COLOR_MAP[low]
    if low.startswith("var("):
        return fallback
    if len(val) in (4, 5, 7, 9) and val.startswith("#"):
        return val
    if val.isalpha() and len(val) <= 24:
        return val
    return fallback


def _to_float(val: Any) -> float:
    if val is None or val == "":
        return math.nan
    try:
        out = float(val)
        return out if math.isfinite(out) else math.nan
    except (TypeError, ValueError):
        return math.nan


def _draw_thresholds(ax: plt.Axes, thresholds: list[dict[str, Any]], *, grayscale: bool, base_fs: float) -> None:
    if not thresholds:
        return
    xmin, xmax = ax.get_xlim()
    ymin, ymax = ax.get_ylim()
    for idx, th in enumerate(thresholds):
        axis = th.get("axis", "y")
        v = _to_float(th.get("value"))
        if not math.isfinite(v):
            continue
        label = str(th.get("label") or "")
        col = _resolve_color(th.get("color"), fallback="#B91C1C", grayscale=grayscale)
        if axis == "x":
            if not (xmin <= v <= xmax):
                continue
            ax.axvline(v, color=col, linestyle="--", linewidth=1.05, alpha=0.85, zorder=2)
            if label:
                ax.text(
                    v + (xmax - xmin) * 0.014,
                    ymin + (ymax - ymin) * 0.34,
                    label,
                    fontsize=max(5.8, base_fs - 1.8),
                    color=col,
                    fontweight="bold",
                    ha="left",
                    va="center",
                    bbox=dict(boxstyle="round,pad=0.18", facecolor="#FFFFFF", edgecolor="none", alpha=0.86),
                    zorder=6,
                )
        else:
            if not (ymin <= v <= ymax):
                continue
            ax.axhline(v, color=col, linestyle="--", linewidth=1.05, alpha=0.85, zorder=2)
            if label:
                ax.text(
                    xmax - (xmax - xmin) * 0.015,
                    v + (ymax - ymin) * 0.02,
                    label,
                    fontsize=max(6.0, base_fs - 1.7),
                    color=col,
                    fontweight="bold",
                    ha="right",
                    va="bottom",
                    zorder=6,
                )


def _render_timeseries_or_step(ax: plt.Axes, spec: dict[str, Any], opts: dict[str, Any], base_fs: float) -> None:
    kind = spec.get("kind", "timeseries")
    is_step = kind == "step" or bool(spec.get("step"))
    lang = opts["lang"]
    grayscale = opts["color_mode"] == "grayscale"
    palette = PALETTES["grayscale" if grayscale else "colorblind"]
    series = spec.get("series") or []

    all_vals: list[float] = []
    valid_count = 0
    for idx, s in enumerate(series):
        pts = s.get("points") or []
        xs = np.asarray([_to_float(p[0]) for p in pts if isinstance(p, (list, tuple)) and len(p) >= 2], dtype=float)
        ys = np.asarray([_to_float(p[1]) for p in pts if isinstance(p, (list, tuple)) and len(p) >= 2], dtype=float)
        mask = np.isfinite(xs) & np.isfinite(ys)
        if not np.any(mask):
            continue
        valid_vals = ys[mask]
        all_vals.extend(valid_vals.tolist())
        valid_count += int(np.sum(mask))

        color = palette[idx % len(palette)]
        ls = "--" if s.get("dashed") else (LINESTYLES[idx % len(LINESTYLES)] if grayscale else "-")
        lw = 1.45 if not s.get("dashed") else 1.35
        marker = MARKERS[idx % len(MARKERS)] if (opts["markers"] and len(xs) > 1) else None
        markevery = max(1, int(np.sum(mask)) // 12) if marker else None

        if is_step:
            # Break step paths across NaNs so gaps stay honest.
            valid_idx = np.where(mask)[0]
            ax.step(
                xs,
                ys,
                where="post",
                color=color,
                linestyle=ls,
                linewidth=lw,
                label=s.get("name", f"Series {idx + 1}"),
                zorder=4,
            )
            if len(valid_idx) == 1:
                ax.scatter(xs[valid_idx], ys[valid_idx], color=color, s=22, zorder=5)
        else:
            ax.plot(
                xs,
                ys,
                color=color,
                linestyle=ls,
                linewidth=lw,
                marker=marker,
                markersize=3.4 if marker else 0,
                markevery=markevery,
                markerfacecolor="#FFFFFF" if idx % 2 == 1 else color,
                markeredgewidth=0.9,
                label=s.get("name", f"Series {idx + 1}"),
                zorder=4,
            )
            if int(np.sum(mask)) == 1:
                ax.scatter(xs[mask], ys[mask], color=color, s=22, zorder=5)

    ymin = spec.get("min")
    ymax = spec.get("max")
    if ymin is not None or ymax is not None:
        cur_ymin, cur_ymax = ax.get_ylim()
        ax.set_ylim(
            float(ymin) if ymin is not None else cur_ymin,
            float(ymax) if ymax is not None else cur_ymax,
        )
    if is_step and ymin == 0 and ymax == 7:
        ax.set_yticks(list(range(0, 8)))

    _apply_axes_polish(ax, frame=opts["frame"], lang=lang, is_step=is_step, x_is_time=False)
    if opts["show_thresholds"]:
        _draw_thresholds(ax, spec.get("thresholds") or [], grayscale=grayscale, base_fs=base_fs)

    if opts["show_stats"] and all_vals:
        arr = np.asarray(all_vals, dtype=float)
        unit = spec.get("unit") or ""
        u_sfx = f" {unit}" if unit and unit != "nilai sumber" else ""
        lines = [
            f"n = {_fmt_number(len(arr), 0, lang)}",
            f"Mean \u00b1 SD = {_fmt_number(float(np.mean(arr)), 2, lang)} \u00b1 {_fmt_number(float(np.std(arr)), 2, lang)}{u_sfx}",
            f"Median = {_fmt_number(float(np.median(arr)), 2, lang)}{u_sfx}",
        ]
        _draw_stats_box(ax, lines, loc="upper right" if opts["legend_pos"] != "upper right" else "lower right", base_fs=base_fs)


def _render_distance_or_correlation(ax: plt.Axes, spec: dict[str, Any], opts: dict[str, Any], base_fs: float) -> None:
    kind = spec.get("kind", "distance")
    lang = opts["lang"]
    grayscale = opts["color_mode"] == "grayscale"
    palette = PALETTES["grayscale" if grayscale else "colorblind"]
    series = spec.get("series") or []

    all_x: list[float] = []
    all_y: list[float] = []
    min_x_seen = None

    for idx, s in enumerate(series):
        color = palette[idx % len(palette)]
        marker = MARKERS[idx % len(MARKERS)]
        pts = s.get("points") or []
        parsed_pts = [
            (_to_float(p[0]), _to_float(p[1]))
            for p in pts
            if isinstance(p, (list, tuple)) and len(p) >= 2
        ]
        px = [x for x, y in parsed_pts if math.isfinite(x) and math.isfinite(y)]
        py = [y for x, y in parsed_pts if math.isfinite(x) and math.isfinite(y)]
        all_x.extend(px)
        all_y.extend(py)
        if px:
            mx = min(px)
            min_x_seen = mx if min_x_seen is None else min(min_x_seen, mx)

        parsed_trend = [
            (_to_float(p[0]), _to_float(p[1]))
            for p in (s.get("trend") or [])
            if isinstance(p, (list, tuple)) and len(p) >= 2
        ]
        trend_pts = sorted(
            [(x, y) for x, y in parsed_trend if math.isfinite(x) and math.isfinite(y)],
            key=lambda p: p[0],
        )
        has_trend = len(trend_pts) >= 2
        if px:
            ax.scatter(
                px,
                py,
                color=color,
                marker=marker,
                s=34 if kind == "correlation" else 16,
                alpha=0.88 if kind == "correlation" else 0.34,
                edgecolors="#FFFFFF" if kind == "correlation" else "none",
                linewidths=0.65 if kind == "correlation" else 0.0,
                label=s.get("name", f"Series {idx + 1}") if not has_trend else f"{s.get('name', 'Series')} (sampel)" if lang == "id" else f"{s.get('name', 'Series')} (raw)",
                zorder=4,
            )
        if has_trend and opts["show_trend"]:
            tx = [p[0] for p in trend_pts]
            ty = [p[1] for p in trend_pts]
            ax.plot(
                tx,
                ty,
                color=color,
                linestyle="--" if s.get("dashed") else "-",
                linewidth=1.7,
                marker=marker,
                markersize=4.0,
                markerfacecolor="#FFFFFF",
                markeredgecolor=color,
                markeredgewidth=1.0,
                label=s.get("name", f"Series {idx + 1}"),
                zorder=5,
            )

    # Shaded cliff degradation zone for Wi-Fi RSSI vs PDR correlation
    if kind == "correlation":
        xmin_bound = min(-95.0, (min_x_seen - 2.0) if min_x_seen is not None else -95.0)
        xmax_bound = max(-52.0, (max(all_x) + 3.0) if all_x else -52.0)
        ax.set_xlim(xmin_bound, xmax_bound)
        ax.set_ylim(0, 108)
        if opts["show_thresholds"]:
            ax.axvspan(
                xmin_bound,
                -88.0,
                color="#E5E7EB" if grayscale else "#FDF2E9",
                alpha=0.82,
                zorder=1,
            )
            lbl_cliff = "Zona Degradasi\n(< −88 dBm)" if lang == "id" else "Cliff Zone\n(< −88 dBm)"
            ax.text(
                (xmin_bound + -88.0) / 2.0,
                104.5,
                lbl_cliff,
                fontsize=max(5.4, base_fs - 2.3),
                color="#374151" if grayscale else "#9A3412",
                fontweight="bold",
                ha="center",
                va="top",
                zorder=3,
            )

    # Compute correlation with numpy/scipy and optionally plot OLS linear regression line
    corr = _compute_corr_np(all_x, all_y)
    if opts["show_trend"] and corr["valid"] and len(all_x) >= 3 and not any(len(s.get("trend") or []) >= 2 for s in series):
        xs_line = np.linspace(min(all_x), max(all_x), 60)
        ys_line = corr["slope"] * xs_line + corr["intercept"]
        y_lo, y_hi = ax.get_ylim()
        if spec.get("min") is not None:
            ys_line = np.clip(ys_line, float(spec["min"]), y_hi)
        ax.plot(
            xs_line,
            ys_line,
            color="#374151" if grayscale else "#475569",
            linestyle=":",
            linewidth=1.35,
            label=("Regresi linear" if lang == "id" else "Linear fit"),
            zorder=3,
        )

    ymin = spec.get("min")
    ymax = spec.get("max")
    if kind != "correlation" and (ymin is not None or ymax is not None):
        cur_ymin, cur_ymax = ax.get_ylim()
        ax.set_ylim(
            float(ymin) if ymin is not None else cur_ymin,
            float(ymax) if ymax is not None else cur_ymax,
        )

    _apply_axes_polish(ax, frame=opts["frame"], lang=lang, is_step=False, x_is_time=False)
    if opts["show_thresholds"]:
        _draw_thresholds(ax, spec.get("thresholds") or [], grayscale=grayscale, base_fs=base_fs)

    if opts["show_stats"]:
        if corr["valid"]:
            lines = [
                f"Pearson r = {_fmt_number(corr['r'], 3, lang)}",
                f"Spearman \u03c1 = {_fmt_number(corr['rho'], 3, lang)}" if corr["rho"] is not None else "Spearman \u03c1 = N/A",
                f"R\u00b2 = {_fmt_number(corr['r_squared'], 3, lang)}  (n = {corr['n']})",
            ]
        else:
            lines = [f"r = N/A  (n = {corr['n']})"]
        box_loc = ("lower left" if opts["legend_pos"] == "upper right" else "upper right") if kind == "correlation" else ("upper right" if opts["legend_pos"] != "upper right" else "lower left")
        _draw_stats_box(ax, lines, loc=box_loc, base_fs=base_fs)


def _render_bar_qos(fig: plt.Figure, spec: dict[str, Any], opts: dict[str, Any], base_fs: float) -> None:
    lang = opts["lang"]
    grayscale = opts["color_mode"] == "grayscale"
    palette = PALETTES["grayscale" if grayscale else "colorblind"]
    bars = spec.get("bar_data") or []
    labels = [str(b.get("label") or f"N{i+1}") for i, b in enumerate(bars)]
    pdrs = [float(b["pdr"]) if b.get("pdr") is not None else 0.0 for b in bars]
    pdr_valid = [b.get("pdr") is not None for b in bars]
    thrs_kbps = [float(b["throughput_bps"]) / 1000.0 if b.get("throughput_bps") is not None else 0.0 for b in bars]
    thr_valid = [b.get("throughput_bps") is not None for b in bars]

    ax1, ax2 = fig.subplots(1, 2)
    x = np.arange(len(labels))
    bar_colors = [palette[i % len(palette)] for i in range(len(labels))]
    hatches = ["", "//", "..", "xx"]

    b1 = ax1.bar(x, pdrs, width=0.56, color=bar_colors, edgecolor="#1F2937", linewidth=0.7, zorder=4)
    if grayscale:
        for patch, h in zip(b1, hatches):
            patch.set_hatch(h)
    ax1.set_xticks(x)
    ax1.set_xticklabels(labels)
    ax1.set_ylim(0, 112)
    ax1.set_ylabel("PDR (%)", fontweight="bold")
    _apply_axes_polish(ax1, frame=opts["frame"], lang=lang, is_step=False)
    ax1.xaxis.set_minor_locator(MaxNLocator(integer=True))
    if opts["show_thresholds"]:
        ax1.axhline(95.0, color="#374151" if grayscale else "#B91C1C", linestyle="--", linewidth=1.0, zorder=2)
    for rect, val, ok in zip(b1, pdrs, pdr_valid):
        txt = f"{_fmt_number(val, 2, lang)}%" if ok else "N/A"
        ax1.text(rect.get_x() + rect.get_width() / 2.0, rect.get_height() + 2.0, txt, ha="center", va="bottom", fontsize=max(6.2, base_fs - 1.5), fontweight="bold")

    b2 = ax2.bar(x, thrs_kbps, width=0.56, color=bar_colors, edgecolor="#1F2937", linewidth=0.7, zorder=4)
    if grayscale:
        for patch, h in zip(b2, hatches):
            patch.set_hatch(h)
    ax2.set_xticks(x)
    ax2.set_xticklabels(labels)
    ymax_thr = max(thrs_kbps) * 1.25 if any(thrs_kbps) else 5.0
    ax2.set_ylim(0, max(1.0, ymax_thr))
    ax2.set_ylabel("Throughput (kbps)", fontweight="bold")
    _apply_axes_polish(ax2, frame=opts["frame"], lang=lang, is_step=False)
    ax2.xaxis.set_minor_locator(MaxNLocator(integer=True))
    for rect, val, ok in zip(b2, thrs_kbps, thr_valid):
        txt = _fmt_number(val, 2, lang) if ok else "N/A"
        ax2.text(rect.get_x() + rect.get_width() / 2.0, rect.get_height() + ymax_thr * 0.02, txt, ha="center", va="bottom", fontsize=max(6.2, base_fs - 1.5), fontweight="bold")

    if opts["show_title"] and spec.get("title"):
        fig.suptitle(str(spec["title"]), fontsize=base_fs + 1.0, fontweight="bold", y=0.99)
    fig.tight_layout()


def render_figure_bytes(spec: dict[str, Any]) -> bytes:
    """Render a SANCHAR figure specification into PDF, PNG, SVG, or EPS bytes using Matplotlib."""
    preset_id = str(spec.get("preset") or "pens_a4")
    preset = PRESETS.get(preset_id, PRESETS["pens_a4"])
    fmt = str(spec.get("format") or "pdf").lower()
    if fmt not in {"pdf", "png", "svg", "eps"}:
        raise ValueError(f"Unsupported figure format: {fmt}")
    dpi = int(spec.get("dpi") or 600)
    dpi = max(100, min(900, dpi))

    opts = {
        "lang": str(spec.get("lang") or preset["lang"]),
        "font": str(spec.get("font") or preset["font"]),
        "color_mode": str(spec.get("color_mode") or "colorblind"),
        "frame": str(spec.get("frame") or preset["frame"]),
        "legend_pos": str(spec.get("legend_pos") or "auto"),
        "show_title": bool(spec["show_title"]) if "show_title" in spec else preset["show_title"],
        "show_stats": bool(spec.get("show_stats", True)),
        "show_thresholds": bool(spec.get("show_thresholds", True)),
        "show_trend": bool(spec.get("show_trend", True)),
        "markers": bool(spec.get("markers", False)),
    }

    base_fs = _configure_rcparams(preset, opts)
    width_in = float(spec.get("width_in") or preset["width_in"])
    height_in = float(spec.get("height_in") or preset["height_in"])
    fig = plt.figure(figsize=(width_in, height_in), dpi=dpi)

    kind = str(spec.get("kind") or "timeseries")
    if kind == "bar_qos":
        _render_bar_qos(fig, spec, opts, base_fs)
    else:
        ax = fig.add_subplot(111)
        if kind in {"distance", "correlation"}:
            _render_distance_or_correlation(ax, spec, opts, base_fs)
        else:
            _render_timeseries_or_step(ax, spec, opts, base_fs)

        xlabel = str(spec.get("xlabel") or "")
        ylabel = str(spec.get("ylabel") or "")
        if xlabel:
            ax.set_xlabel(xlabel, fontweight="bold", labelpad=4)
        if ylabel:
            ax.set_ylabel(ylabel, fontweight="bold", labelpad=4)
        if opts["show_title"] and spec.get("title"):
            ax.set_title(str(spec["title"]), loc="left", pad=8 if opts["legend_pos"] != "top" else 22)

        handles, leg_labels = ax.get_legend_handles_labels()
        _place_legend(ax, opts["legend_pos"], len(handles), base_fs)
        fig.tight_layout()

    buf = io.BytesIO()
    fig.savefig(buf, format=fmt, dpi=dpi, bbox_inches="tight", pad_inches=0.04)
    plt.close(fig)
    return buf.getvalue()


def main() -> int:
    try:
        import base64

        raw = sys.stdin.buffer.read()
        payload = json.loads(raw.decode("utf-8"))
        if isinstance(payload, dict) and isinstance(payload.get("batch"), list):
            items = [base64.b64encode(render_figure_bytes(spec)).decode("ascii") for spec in payload["batch"]]
            sys.stdout.buffer.write(json.dumps({"items": items}).encode("utf-8"))
            sys.stdout.buffer.flush()
            return 0
        out = render_figure_bytes(payload)
        sys.stdout.buffer.write(out)
        sys.stdout.buffer.flush()
        return 0
    except Exception as exc:  # pragma: no cover - CLI error boundary
        sys.stderr.write(str(exc))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
