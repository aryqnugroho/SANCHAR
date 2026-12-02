#!/usr/bin/env python3
"""
Generate IEEE-standard BAB 3 draw.io diagrams for the SANCHAR WSN-UGV-UAV system
and export publication-ready PDF and high-DPI PNG files via draw.io Desktop.

All device icons match dashboard/frontend/icons.js verbatim.
"""

from __future__ import annotations

import base64
import html
import pathlib
import subprocess
import sys
from dataclasses import dataclass, field


ROOT = pathlib.Path(__file__).resolve().parent
PDF_DIR = ROOT / "pdf"
PNG_DIR = ROOT / "png"
DRAWIO_EXE = pathlib.Path(r"C:\Program Files\draw.io\draw.io.exe")

# Color palette aligned with IEEE print clarity + dashboard/frontend/icons.js
COLORS = {
    "canvas": "#FFFFFF",
    "ink": "#111827",
    "muted": "#475569",
    "border": "#334155",
    "border_light": "#CBD5E1",
    "surface": "#FFFFFF",
    "surface_alt": "#F8FAFC",
    "header_bg": "#F1F5F9",
    "dark_header": "#1E293B",
    "shm": "#186346",
    "shm_bg": "#ECFDF5",
    "stability": "#295880",
    "stability_bg": "#EFF6FF",
    "victim": "#8C5610",
    "victim_bg": "#FFFBEB",
    "ugv": "#141413",
    "ugv_bg": "#F8FAFC",
    "uav": "#295880",
    "uav_bg": "#F0F9FF",
    "sanchar": "#141413",
    "sanchar_bg": "#F8FAFC",
    "alert_bg": "#FEF2F2",
    "alert_border": "#991B1B",
    "ok_bg": "#ECFDF5",
    "ok_border": "#166534",
}

FONT_SANS = "Arial"
FONT_MONO = "Consolas"


def build_svg_data_uri(svg_inner: str) -> str:
    """Encode an SVG XML string as base64 data URI without semicolon for draw.io styles."""
    raw = svg_inner.strip().encode("utf-8")
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:image/svg+xml,{b64}"


# Exact SVG silhouettes derived from dashboard/frontend/icons.js (with explicit xmlns & hex colors)
ICON_URIS = {
    "node_1": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{COLORS["shm"]}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
        '<path d="M2 12.5h3.4l2.1-6.5 3.1 12 2.9-8.8 2.2 5.3 1.7-2H22"/>'
        "</svg>"
    ),
    "node_2": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{COLORS["stability"]}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
        '<path d="M3 19.5h18"/>'
        '<path d="M3.5 19.5L18.5 6.5"/>'
        '<path d="M12.5 19.5a9 9 0 0 0-2.4-6.1"/>'
        f'<circle cx="13.8" cy="10.6" r="1.9" fill="{COLORS["stability"]}" stroke="none"/>'
        "</svg>"
    ),
    "node_3": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{COLORS["victim"]}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
        '<circle cx="12" cy="8.8" r="2.5"/>'
        '<path d="M7.6 18.4c0-2.5 2-4.3 4.4-4.3s4.4 1.8 4.4 4.3"/>'
        '<path d="M4.5 6.6C2.2 9.7 2.2 13.9 4.5 17"/>'
        '<path d="M19.5 6.6C21.8 9.7 21.8 13.9 19.5 17"/>'
        "</svg>"
    ),
    "ugv": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{COLORS["ugv"]}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'
        '<rect x="2" y="14.5" width="20" height="5" rx="2.5"/>'
        f'<circle cx="5.8" cy="17" r="1.15" fill="{COLORS["ugv"]}" stroke="none"/>'
        f'<circle cx="12" cy="17" r="1.15" fill="{COLORS["ugv"]}" stroke="none"/>'
        f'<circle cx="18.2" cy="17" r="1.15" fill="{COLORS["ugv"]}" stroke="none"/>'
        '<path d="M4.2 14.5l2-4.2h11.2l2.4 4.2"/>'
        '<path d="M8.5 10.3V7.8h5v2.5"/>'
        '<path d="M16.2 10.3V3.8"/>'
        f'<circle cx="16.2" cy="3.1" r="1.15" fill="{COLORS["ugv"]}" stroke="none"/>'
        "</svg>"
    ),
    "uav": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{COLORS["uav"]}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'
        '<rect x="9.6" y="8.6" width="4.8" height="6.8" rx="1.8"/>'
        '<path d="M9.9 9.4L5.6 5.6M14.1 9.4L18.4 5.6M9.9 14.6L5.6 18.4M14.1 14.6L18.4 18.4"/>'
        '<circle cx="5.6" cy="5.6" r="3.1"/>'
        '<circle cx="18.4" cy="5.6" r="3.1"/>'
        '<circle cx="5.6" cy="18.4" r="3.1"/>'
        '<circle cx="18.4" cy="18.4" r="3.1"/>'
        f'<circle cx="5.6" cy="5.6" r="0.9" fill="{COLORS["uav"]}" stroke="none"/>'
        f'<circle cx="18.4" cy="5.6" r="0.9" fill="{COLORS["uav"]}" stroke="none"/>'
        f'<circle cx="5.6" cy="18.4" r="0.9" fill="{COLORS["uav"]}" stroke="none"/>'
        f'<circle cx="18.4" cy="18.4" r="0.9" fill="{COLORS["uav"]}" stroke="none"/>'
        "</svg>"
    ),
    "sanchar": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none">'
        '<defs>'
        '<mask id="sanchar-m-1">'
        '<rect width="100" height="100" fill="#ffffff"/>'
        '<circle cx="64" cy="34" r="6.4" fill="#000000"/>'
        '<circle cx="25" cy="80" r="6.4" fill="#000000"/>'
        '</mask>'
        '</defs>'
        f'<g fill="{COLORS["sanchar"]}" stroke="{COLORS["sanchar"]}" mask="url(#sanchar-m-1)">'
        '<path d="M64 34H37.5L22.5 48.5C19.5 51.4 21.5 56.5 25.8 56.5H61.5C65.8 56.5 67.8 61.6 64.8 64.5L49.5 80H25" '
        'stroke-width="13.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
        '<circle cx="64" cy="34" r="10.6" stroke="none"/>'
        '<circle cx="25" cy="80" r="10.6" stroke="none"/>'
        '</g>'
        f'<path d="M64 18.5A15.5 15.5 0 0 1 79.5 34" stroke="{COLORS["sanchar"]}" stroke-width="5.6" stroke-linecap="butt"/>'
        f'<path d="M64 9.5A24.5 24.5 0 0 1 88.5 34" stroke="{COLORS["sanchar"]}" stroke-width="5.6" stroke-linecap="butt"/>'
        "</svg>"
    ),
}


def xml_attr(text: str) -> str:
    return html.escape(text, quote=True)


@dataclass
class DiagramBuilder:
    page_w: int
    page_h: int
    cells: list[str] = field(default_factory=list)
    _seq: int = 10

    def next_id(self, prefix: str = "c") -> str:
        self._seq += 1
        return f"{prefix}_{self._seq}"

    def add_vertex(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        value: str = "",
        style: str = "",
        parent: str = "1",
        cid: str | None = None,
    ) -> str:
        cid = cid or self.next_id("v")
        self.cells.append(
            f'    <mxCell id="{xml_attr(cid)}" value="{xml_attr(value)}" '
            f'style="{xml_attr(style)}" vertex="1" parent="{xml_attr(parent)}">'
            f'<mxGeometry x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" as="geometry"/>'
            f"</mxCell>"
        )
        return cid

    def add_title(self, x: float, y: float, w: float, title: str, subtitle: str) -> str:
        val = (
            f'<div style="font-family:{FONT_SANS};text-align:left;">'
            f'<span style="font-size:15px;font-weight:700;color:{COLORS["ink"]};">{title}</span><br>'
            f'<span style="font-size:11px;color:{COLORS["muted"]};">{subtitle}</span>'
            f"</div>"
        )
        return self.add_vertex(
            x,
            y,
            w,
            46,
            value=val,
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=top;whiteSpace=wrap;spacingLeft=0;",
        )

    def add_icon(
        self,
        x: float,
        y: float,
        size: float,
        icon_key: str,
        parent: str = "1",
        cid: str | None = None,
    ) -> str:
        uri = ICON_URIS[icon_key]
        style = (
            "shape=image;verticalLabelPosition=bottom;verticalAlign=top;"
            f"imageAspect=1;aspect=fixed;image={uri};"
        )
        return self.add_vertex(x, y, size, size, value="", style=style, parent=parent, cid=cid)

    def add_edge(
        self,
        source: str,
        target: str,
        label: str = "",
        parent: str = "1",
        dashed: bool = False,
        color: str = "#334155",
        stroke_width: float = 1.5,
        exit_xy: tuple[float, float] | None = None,
        entry_xy: tuple[float, float] | None = None,
        waypoints: list[tuple[float, float]] | None = None,
        bidirectional: bool = False,
        font_size: int = 10,
        label_offset: tuple[float, float] | None = None,
    ) -> str:
        cid = self.next_id("e")
        parts = [
            "edgeStyle=orthogonalEdgeStyle",
            "rounded=1",
            "orthogonalLoop=1",
            "jettySize=auto",
            "html=1",
            f"strokeColor={color}",
            f"strokeWidth={stroke_width:g}",
            f"fontFamily={FONT_SANS}",
            f"fontSize={font_size}",
            f"fontColor={COLORS['ink']}",
            "labelBackgroundColor=#FFFFFF",
            "endArrow=block",
            "endFill=1",
        ]
        if bidirectional:
            parts.append("startArrow=block")
            parts.append("startFill=1")
        if dashed:
            parts.append("dashed=1")
            parts.append("dashPattern=6 4")
        if exit_xy is not None:
            parts.append(f"exitX={exit_xy[0]:g}")
            parts.append(f"exitY={exit_xy[1]:g}")
            parts.append("exitDx=0")
            parts.append("exitDy=0")
        if entry_xy is not None:
            parts.append(f"entryX={entry_xy[0]:g}")
            parts.append(f"entryY={entry_xy[1]:g}")
            parts.append("entryDx=0")
            parts.append("entryDy=0")

        style = ";".join(parts) + ";"
        geom_inner = ""
        if label_offset is not None:
            geom_inner += f'<mxPoint x="{label_offset[0]:g}" y="{label_offset[1]:g}" as="offset"/>'
        if waypoints:
            pts = "".join(f'<mxPoint x="{px:g}" y="{py:g}"/>' for px, py in waypoints)
            geom_inner += f'<Array as="points">{pts}</Array>'
        if geom_inner:
            geom = f'<mxGeometry relative="1" as="geometry">{geom_inner}</mxGeometry>'
        else:
            geom = '<mxGeometry relative="1" as="geometry"/>'

        self.cells.append(
            f'    <mxCell id="{xml_attr(cid)}" value="{xml_attr(label)}" '
            f'style="{xml_attr(style)}" edge="1" parent="{xml_attr(parent)}" '
            f'source="{xml_attr(source)}" target="{xml_attr(target)}">{geom}</mxCell>'
        )
        return cid

    def to_xml(self) -> str:
        body = "\n".join(self.cells)
        return (
            '<mxfile host="Electron" agent="SANCHAR-Diagram-Generator" version="24.7.17">\n'
            f'  <diagram id="sanchar_diag" name="Page-1">\n'
            f'    <mxGraphModel dx="1422" dy="794" grid="1" gridSize="10" guides="1" tooltips="1" '
            f'connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{self.page_w}" '
            f'pageHeight="{self.page_h}" math="0" shadow="0" background="#FFFFFF" adaptiveColors="none">\n'
            f'      <root>\n'
            f'        <mxCell id="0"/>\n'
            f'        <mxCell id="1" parent="0"/>\n'
            f"{body}\n"
            f'      </root>\n'
            f'    </mxGraphModel>\n'
            f'  </diagram>\n'
            f'</mxfile>\n'
        )


def make_card(
    b: DiagramBuilder,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    lines: list[str],
    icon_key: str | None = None,
    border_color: str = COLORS["border"],
    fill_color: str = COLORS["surface"],
    header_fill: str = COLORS["header_bg"],
    dashed: bool = False,
    parent: str = "1",
) -> str:
    """Create a structured engineering box with optional icon inside top-left."""
    dash_str = "dashed=1;dashPattern=6 4;" if dashed else ""
    box_id = b.add_vertex(
        x,
        y,
        w,
        h,
        value="",
        style=(
            f"rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor={fill_color};"
            f"strokeColor={border_color};strokeWidth=1.4;{dash_str}"
        ),
        parent=parent,
    )
    # Header band
    b.add_vertex(
        0,
        0,
        w,
        34,
        value="",
        style=(
            f"rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor={header_fill};"
            f"strokeColor={border_color};strokeWidth=1.1;{dash_str}"
        ),
        parent=box_id,
    )
    title_x = 10
    if icon_key:
        b.add_icon(8, 5, 24, icon_key, parent=box_id)
        title_x = 38

    b.add_vertex(
        title_x,
        3,
        w - title_x - 8,
        28,
        value=f'<span style="font-family:{FONT_SANS};font-size:11.5px;font-weight:700;color:{COLORS["ink"]};">{title}</span>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;",
        parent=box_id,
    )

    body_html = "<br>".join(lines)
    b.add_vertex(
        10,
        40,
        w - 20,
        h - 46,
        value=f'<div style="font-family:{FONT_SANS};font-size:10.5px;line-height:1.42;color:{COLORS["ink"]};">{body_html}</div>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=top;whiteSpace=wrap;",
        parent=box_id,
    )
    return box_id


# ==============================================================================
# FIGURE 3.1 — SYSTEM TOPOLOGY
# ==============================================================================
def build_fig3_1() -> str:
    b = DiagramBuilder(page_w=1580, page_h=840)
    b.add_title(
        40,
        24,
        1500,
        "Fig. 3.1. Dual-Hop WSN–UGV–UAV System Topology and Local SANCHAR Diagnostic Setup",
        "Architecture scope terminates at UAV-01 (RX-only aerial endpoint; Wi-Fi &amp; Bluetooth disabled). "
        "SANCHAR operates as a local single-port USB-UART monitoring and dual-hop QoS evaluation suite.",
    )

    # Outer grouping zone for WSN Cluster
    wsn_zone = b.add_vertex(
        40,
        88,
        335,
        525,
        value="",
        style=(
            f"rounded=1;arcSize=4;fillColor={COLORS['surface_alt']};strokeColor={COLORS['border_light']};"
            f"strokeWidth=1.2;dashed=1;dashPattern=5 4;"
        ),
    )
    b.add_vertex(
        14,
        8,
        305,
        24,
        value=f'<span style="font-family:{FONT_SANS};font-size:11px;font-weight:700;color:{COLORS["muted"]};">DISASTER AREA — WSN SENSOR CLUSTER</span>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
        parent=wsn_zone,
    )

    # 3 Sensor Nodes
    n1 = make_card(
        b,
        62,
        128,
        292,
        142,
        "Node 1 — SHM (Structural Health)",
        [
            "<b>MCU:</b> ESP32-WROOM-32 (Wi-Fi STA)",
            f"<b>Address:</b> <span style='font-family:{FONT_MONO};'>192.168.11.11</span> · UDP Port <span style='font-family:{FONT_MONO};'>4210</span>",
            "<b>Payload:</b> Strain, pressure, 3-axis accel RMS",
            "<b>Decision:</b> Edge threshold (<span style='font-family:{FONT_MONO};'>WASPADA</span> / score) · 1 Hz",
        ],
        icon_key="node_1",
        border_color=COLORS["shm"],
        header_fill=COLORS["shm_bg"],
    )
    n2 = make_card(
        b,
        62,
        288,
        292,
        142,
        "Node 2 — STABILITY (Slope Stability)",
        [
            "<b>MCU:</b> ESP32-WROOM-32 (Wi-Fi STA)",
            f"<b>Address:</b> <span style='font-family:{FONT_MONO};'>192.168.11.12</span> · UDP Port <span style='font-family:{FONT_MONO};'>4211</span>",
            "<b>Payload:</b> Rainfall, slope angle, soil moisture",
            "<b>Decision:</b> Edge threshold (<span style='font-family:{FONT_MONO};'>WASPADA</span> / score) · 1 Hz",
        ],
        icon_key="node_2",
        border_color=COLORS["stability"],
        header_fill=COLORS["stability_bg"],
    )
    n3 = make_card(
        b,
        62,
        448,
        292,
        142,
        "Node 3 — VICTIM (Victim Detection)",
        [
            "<b>MCU:</b> ESP32-WROOM-32 (Wi-Fi STA)",
            f"<b>Address:</b> <span style='font-family:{FONT_MONO};'>192.168.11.13</span> · UDP Port <span style='font-family:{FONT_MONO};'>4212</span>",
            "<b>Payload:</b> Acoustic RMS/centroid, vibration RMS/Hz",
            "<b>Decision:</b> Event classifier (<span style='font-family:{FONT_MONO};'>SCREAM</span> / score) · 1 Hz",
        ],
        icon_key="node_3",
        border_color=COLORS["victim"],
        header_fill=COLORS["victim_bg"],
    )

    # UGV Card (center, generous 225 px gap from WSN Zone)
    ugv_box = make_card(
        b,
        600,
        155,
        345,
        365,
        "UGV-01 — Mobile Ground Relay &amp; SoftAP",
        [
            "<b>MCU:</b> ESP32-S3 DevKit",
            f"<b>SoftAP:</b> <span style='font-family:{FONT_MONO};'>UGV_CLUSTER_01</span> (Ch. 6, <span style='font-family:{FONT_MONO};'>192.168.11.1</span>)",
            f"<b>UDP Ingress:</b> Port <span style='font-family:{FONT_MONO};'>5005</span> (Hop 1 QoS &amp; Zone Monitor)",
            "<b>Buffering:</b> Latest-State RAM (<span style='font-family:{FONT_MONO};'>FRESH/STALE</span>) + FreeRTOS MicroSD (SPI, 0 queue drops)",
            "<b>GNSS:</b> Auto-baud UART (<span style='font-family:{FONT_MONO};'>4800–230400 bps</span>) + UTC est.",
            "<b>SiK Radio 433 MHz (Ground):</b> Holybro Telemetry Radio",
            f"<b>UART1 Cross-Wired:</b> <span style='font-family:{FONT_MONO};'>GPIO17 (TX1)→RX</span>, <span style='font-family:{FONT_MONO};'>GPIO18 (RX1)←TX</span> · <span style='font-family:{FONT_MONO};'>57600 bps</span>",
            "<b>RF Link Poll:</b> Non-blocking <span style='font-family:{FONT_MONO};'>ATI7</span> every 15 s (RSSI, Noise, SNR)",
        ],
        icon_key="ugv",
        border_color=COLORS["ugv"],
        header_fill=COLORS["ugv_bg"],
    )

    # UAV Card (right, generous 235 px gap from UGV)
    uav_box = make_card(
        b,
        1180,
        155,
        360,
        365,
        "UAV-01 — Aerial Receiver Endpoint",
        [
            "<b>MCU:</b> ESP32 DevKit V1 (<b>RX-Only Endpoint</b>)",
            f"<b>Radio Isolation:</b> Wi-Fi <b>DISABLED</b> · Bluetooth <b>DISABLED</b> (<span style='font-family:{FONT_MONO};'>btStop()</span>)",
            "<b>SiK Radio 433 MHz (Air):</b> Holybro Telemetry Radio",
            f"<b>UART2 Auto-RX:</b> <span style='font-family:{FONT_MONO};'>GPIO16 (RX2) / GPIO18←TX</span>, <span style='font-family:{FONT_MONO};'>GPIO17 (TX2)→RX</span> · <span style='font-family:{FONT_MONO};'>57600 bps</span>",
            "<b>Decoder:</b> Streaming <span style='font-family:{FONT_MONO};'>@SIK|</span> parser + IEEE 802.3 CRC-32 + schema check",
            "<b>Hop 2 QoS Engine:</b> Per-<span style='font-family:{FONT_MONO};'>ugv_boot_id</span> SequenceTracker (PDR, PLR, Throughput, IAT/Jitter; OWD = NOT MEASURED)",
            "<b>Watchdog:</b> <span style='font-family:{FONT_MONO};'>WAITING / CONNECTED / DEGRADED / DISCONNECTED</span>",
            f"<b>USB Output:</b> <span style='font-family:{FONT_MONO};'>UAV_JSON:</span> stream at <span style='font-family:{FONT_MONO};'>115200 bps</span>",
        ],
        icon_key="uav",
        border_color=COLORS["uav"],
        header_fill=COLORS["uav_bg"],
    )

    # Diagnostic / SANCHAR box at bottom right-center (120 px vertical clearance)
    sanchar_box = make_card(
        b,
        600,
        640,
        940,
        165,
        "SANCHAR — Local Telemetry &amp; Link-Quality Analysis Suite (Ground Evaluation Tool)",
        [
            "<b>Academic Role:</b> Not an external cloud server — SANCHAR is a local web-based telemetry capture, archival, and dual-hop communication QoS evaluation instrument operating during field and laboratory experiments.",
            f"<b>Capture Interface:</b> Monitors <b>one active USB-UART port at a time</b> (<span style='font-family:{FONT_MONO};'>115200 bps</span> — attached to either <b>UGV-01</b> or <b>UAV-01</b>); serial prefix auto-detection selects role (<span style='font-family:{FONT_MONO};'>UGV</span> / <span style='font-family:{FONT_MONO};'>UAV</span>).",
            f"<b>Modules:</b> Raw spooler, CSV/SQLite store (<span style='font-family:{FONT_MONO};'>sik_telemetry.csv</span>), Dual-Hop QoS cross-check (Hop 1 WSN→UGV &amp; Hop 2 SiK UGV→UAV), Wi-Fi RSSI–PDR correlation, spatial map, and Matplotlib publication figure export.",
        ],
        icon_key="sanchar",
        border_color=COLORS["border"],
        fill_color=COLORS["surface_alt"],
        header_fill=COLORS["header_bg"],
        dashed=True,
    )

    # Legend box at bottom left
    legend_box = b.add_vertex(
        40,
        640,
        515,
        165,
        value="",
        style=f"rounded=1;arcSize=6;fillColor={COLORS['surface']};strokeColor={COLORS['border_light']};strokeWidth=1.2;",
    )
    b.add_vertex(
        14,
        10,
        487,
        145,
        value=(
            f'<div style="font-family:{FONT_SANS};font-size:10.5px;line-height:1.48;color:{COLORS["ink"]};">'
            '<b>Legend &amp; Link Specifications</b><br>'
            '<b>Solid Line (Hop 1):</b> IEEE 802.11 b/g/n 2.4 GHz Wi-Fi UDP/IPv4 (376–431 B)<br>'
            '<b>Solid Line (Hop 2):</b> 433.050–434.800 MHz FHSS/GFSK SiK Radio (64 kbps, 20 ch, 20 dBm, NETID=80, ECC=1, RTSCTS=0)<br>'
            '<b>Dashed Line (Diagnostic Tap):</b> Mutually exclusive USB-UART 115200 bps (UGV <i>or</i> UAV-01 to SANCHAR Suite)'
            '</div>'
        ),
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=top;whiteSpace=wrap;",
        parent=legend_box,
    )

    # Hop 1 edges (Nodes -> UGV)
    b.add_edge(n1, ugv_box, label="", exit_xy=(1, 0.5), entry_xy=(0, 0.28), color=COLORS["shm"], stroke_width=1.6)
    b.add_edge(
        n2,
        ugv_box,
        label="<b>Hop 1: 2.4 GHz Wi-Fi</b><br>UDP :5005 (1 Hz)<br>JSON v1 (376–431 B)",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        color=COLORS["stability"],
        stroke_width=1.6,
        font_size=9.5,
    )
    b.add_edge(n3, ugv_box, label="", exit_xy=(1, 0.5), entry_xy=(0, 0.72), color=COLORS["victim"], stroke_width=1.6)

    # Hop 2 edge (UGV -> UAV)
    b.add_edge(
        ugv_box,
        uav_box,
        label="<b>Hop 2: SiK Radio 433 MHz FHSS</b><br>64 kbps · 20 ch · 20 dBm · NETID=80<br>@SIK|&lt;CRC32&gt;|&lt;JSON&gt; (615–665 B)<br>Chunked TX: 120 B / 65 ms (700 ms min)",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        color=COLORS["uav"],
        stroke_width=2.0,
        font_size=9.5,
    )

    # Diagnostic USB edges (UGV / UAV -> SANCHAR)
    b.add_edge(
        ugv_box,
        sanchar_box,
        label="<b>Option A: USB-UART</b><br>TELEMETRY_JSON: / SYSTEM_JSON:",
        exit_xy=(0.5, 1),
        entry_xy=(0.18, 0),
        dashed=True,
        color=COLORS["muted"],
        stroke_width=1.4,
        font_size=9.5,
    )
    b.add_edge(
        uav_box,
        sanchar_box,
        label="<b>Option B: USB-UART</b><br>UAV_JSON: (115200 bps)",
        exit_xy=(0.5, 1),
        entry_xy=(0.81, 0),
        dashed=True,
        color=COLORS["muted"],
        stroke_width=1.4,
        font_size=9.5,
    )

    return b.to_xml()


# ==============================================================================
# FIGURE 3.2 — SYSTEM BLOCK DIAGRAM
# ==============================================================================
def build_fig3_2() -> str:
    b = DiagramBuilder(page_w=1800, page_h=920)
    b.add_title(
        40,
        24,
        1720,
        "Fig. 3.2. End-to-End Functional Hardware–Software Block Diagram",
        "Four-tier functional decomposition from WSN sensing nodes through UGV buffering/forwarding to the UAV-01 RX-only endpoint, "
        "monitored locally by the SANCHAR Telemetry &amp; Link-Quality Analysis Suite.",
    )

    def make_tier(x: float, y: float, w: float, h: float, title: str, subtitle: str, icons: list[str], border: str, header_bg: str, dashed: bool = False) -> str:
        dash_str = "dashed=1;dashPattern=6 4;" if dashed else ""
        t_id = b.add_vertex(
            x,
            y,
            w,
            h,
            value="",
            style=f"rounded=1;arcSize=4;fillColor={COLORS['surface_alt']};strokeColor={border};strokeWidth=1.5;{dash_str}",
        )
        b.add_vertex(
            0,
            0,
            w,
            52,
            value="",
            style=f"rounded=1;arcSize=4;fillColor={header_bg};strokeColor={border};strokeWidth=1.2;{dash_str}",
            parent=t_id,
        )
        ix = 10
        for ik in icons:
            b.add_icon(ix, 12, 26, ik, parent=t_id)
            ix += 30
        b.add_vertex(
            ix + 4,
            6,
            w - ix - 14,
            40,
            value=(
                f'<div style="font-family:{FONT_SANS};text-align:left;">'
                f'<span style="font-size:12px;font-weight:700;color:{COLORS["ink"]};">{title}</span><br>'
                f'<span style="font-size:10px;color:{COLORS["muted"]};">{subtitle}</span>'
                f"</div>"
            ),
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;",
            parent=t_id,
        )
        return t_id

    def block(parent: str, x: float, y: float, w: float, h: float, title: str, detail: str, fill: str = "#FFFFFF", border: str = COLORS["border"]) -> str:
        val = (
            f'<div style="font-family:{FONT_SANS};text-align:center;">'
            f'<span style="font-size:10.5px;font-weight:700;color:{COLORS["ink"]};">{title}</span><br>'
            f'<span style="font-size:9.5px;color:{COLORS["muted"]};">{detail}</span>'
            f"</div>"
        )
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=val,
            style=f"rounded=1;arcSize=8;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={border};strokeWidth=1.2;",
            parent=parent,
        )

    # Tier 1: WSN (x=40, w=320)
    t1 = make_tier(40, 88, 320, 745, "Tier 1: WSN Sensor Nodes", "ESP32-WROOM-32 (Nodes 1–3)", ["node_1", "node_2", "node_3"], COLORS["shm"], COLORS["shm_bg"])
    t1_acq = block(t1, 30, 82, 260, 108, "Sensor Acquisition &amp; Edge Decision", "SHM (strain/pressure/accel), STABILITY (rain/slope/soil), VICTIM (acoustic/vibration) + threshold score")
    t1_gnss = block(t1, 30, 224, 260, 90, "Optional Node GNSS UART", "9600 bps NMEA/UBX fix when outdoor module attached (else fix_valid=false)")
    t1_ser = block(t1, 30, 354, 260, 110, "JSON v1 Payload Serializer", "Adds node_id, boot_id, seq, tx_uptime_ms, wifi_rssi_dbm, time_sync_valid=false (376–431 B)")
    t1_udp = block(t1, 30, 504, 260, 112, "Wi-Fi STA &amp; UDP Client", "Connects to SSID UGV_CLUSTER_01 (.11/.12/.13) · Transmits at 1 Hz to 192.168.11.1:5005")
    b.add_edge(t1_acq, t1_ser, parent=t1, exit_xy=(1, 0.5), entry_xy=(1, 0.4), waypoints=[(304, 136), (304, 398)])
    b.add_edge(t1_gnss, t1_ser, parent=t1, dashed=True, exit_xy=(0.5, 1), entry_xy=(0.5, 0))
    b.add_edge(t1_ser, t1_udp, parent=t1, exit_xy=(0.5, 1), entry_xy=(0.5, 0))

    # Tier 2: UGV (x=475, w=415 -> 115 px gap from Tier 1)
    t2 = make_tier(475, 88, 415, 745, "Tier 2: UGV-01 Mobile Gateway", "ESP32-S3 + MicroSD + SiK 433 MHz Ground", ["ugv"], COLORS["ugv"], COLORS["ugv_bg"])
    t2_ap = block(t2, 42, 78, 345, 82, "Wi-Fi SoftAP &amp; UDP Receiver", "192.168.11.1:5005 · Validates JSON &amp; updates Hop 1 SequenceTracker per node/boot_id")
    t2_zone = block(t2, 42, 190, 162, 88, "Wi-Fi Zone Monitor", "Evaluates RSSI masks &amp; link health thresholds")
    t2_ram = block(t2, 225, 190, 162, 88, "Latest-State RAM Buffer", "latestNodeStates[3] · FRESH / STALE retention")
    t2_sd = block(t2, 42, 310, 162, 102, "FreeRTOS MicroSD Logger", "SPI async queue · 0 queue drops &amp; write errors", fill="#F8FAFC")
    t2_gnss = block(t2, 42, 442, 162, 85, "UGV GNSS Auto-Baud", "Locks 4800–230400 bps · estimates tx_utc_ms")
    t2_fwd = block(t2, 225, 310, 162, 102, "SiK Forwarder &amp; CRC-32", "Round-robin 700 ms · builds sik_node / sik_hb")
    t2_poll = block(t2, 225, 442, 162, 85, "Non-Blocking ATI7 Poller", "Polls RF RSSI/Noise/SNR every 15 s + ATO exit")
    t2_uart = block(t2, 42, 560, 345, 90, "Chunked UART1 TX &amp; SiK Ground Radio", "120 B every 65 ms (avoids 512 B XRAM overflow) · GPIO17 TX / GPIO18 RX · 57600 bps")
    t2_usb = block(t2, 42, 672, 345, 56, "UGV USB-UART Diagnostic Emitter", "115200 bps · Emits TELEMETRY_JSON: &amp; SYSTEM_JSON:")

    b.add_edge(t2_ap, t2_zone, parent=t2, exit_xy=(0.25, 1), entry_xy=(0.5, 0))
    b.add_edge(t2_ap, t2_ram, parent=t2, exit_xy=(0.75, 1), entry_xy=(0.5, 0))
    b.add_edge(t2_ram, t2_sd, parent=t2, exit_xy=(0.25, 1), entry_xy=(0.75, 0))
    b.add_edge(t2_ram, t2_fwd, parent=t2, exit_xy=(0.5, 1), entry_xy=(0.5, 0))
    b.add_edge(t2_gnss, t2_fwd, parent=t2, dashed=True, exit_xy=(1, 0.3), entry_xy=(0, 0.7))
    b.add_edge(t2_poll, t2_fwd, parent=t2, exit_xy=(0.5, 0), entry_xy=(0.5, 1))
    b.add_edge(t2_fwd, t2_uart, parent=t2, exit_xy=(1, 0.5), entry_xy=(1, 0.5), waypoints=[(399, 361), (399, 605)])
    b.add_edge(t2_sd, t2_usb, parent=t2, dashed=True, exit_xy=(0, 0.5), entry_xy=(0, 0.5), waypoints=[(20, 361), (20, 700)])

    # Tier 3: UAV-01 (x=1005, w=340 -> 115 px gap from Tier 2)
    t3 = make_tier(1005, 88, 340, 745, "Tier 3: UAV-01 Endpoint", "ESP32 DevKit V1 (RX-Only · Wi-Fi/BT OFF)", ["uav"], COLORS["uav"], COLORS["uav_bg"])
    t3_rf = block(t3, 25, 78, 290, 92, "SiK 433 MHz Air Radio &amp; UART2 RX", "Auto-detects RX on GPIO16 (RX2) or GPIO18 · 57600 bps · 4096 B RX stream buffer")
    t3_parse = block(t3, 25, 204, 290, 92, "Streaming Parser &amp; @SIK| Resync", "Detects @SIK| sentinel, line overflow, and framing_errors on lost newlines")
    t3_crc = block(t3, 25, 330, 290, 92, "IEEE 802.3 CRC-32 &amp; Schema Validator", "Verifies 8-hex CRC-32 and JSON payload fields; increments crc / json / schema errors")
    t3_qos = block(t3, 25, 456, 290, 118, "Hop 2 QoS &amp; Link State Watchdog", "Isolated per ugv_boot_id · Computes PDR, PLR, Throughput (bps), IAT/Jitter · OWD = NOT MEASURED")
    t3_usb = block(t3, 25, 610, 290, 118, "UAV USB-UART Telemetry Emitter", "115200 bps · Emits UAV_JSON: (uav_ready, sik_rx, uav_status every 2 s) + relayed node states")
    b.add_edge(t3_rf, t3_parse, parent=t3)
    b.add_edge(t3_parse, t3_crc, parent=t3)
    b.add_edge(t3_crc, t3_qos, parent=t3)
    b.add_edge(t3_qos, t3_usb, parent=t3)

    # Tier 4: SANCHAR (x=1460, w=315 -> 115 px gap from Tier 3)
    t4 = make_tier(1460, 88, 315, 745, "Tier 4: SANCHAR Suite", "Local Telemetry &amp; QoS Evaluation Tool", ["sanchar"], COLORS["border"], COLORS["header_bg"], dashed=True)
    t4_tap = block(t4, 25, 78, 265, 92, "Single-Port USB-UART Tap", "Selects UGV (COM31) OR UAV (COM35) at 115200 bps · Auto-detects device role")
    t4_store = block(t4, 25, 204, 265, 108, "Raw Spooler, CSV &amp; SQLite Store", "Writes raw spool, node CSVs, sik_telemetry.csv, and session index in SQLite")
    t4_ana = block(t4, 25, 346, 265, 118, "Dual-Hop QoS &amp; Statistical Engine", "summarize(), summarize_sik(), cross-check QoS, Wi-Fi RSSI–PDR correlation (r, ρ, R²)")
    t4_ui = block(t4, 25, 498, 265, 108, "Web Monitoring &amp; Inspection UI", "Real-time topology, Hop 1 &amp; Hop 2 charts, link health timelines (SSE live stream)")
    t4_exp = block(t4, 25, 638, 265, 90, "Academic Figure Studio Export", "Matplotlib PDF (FontType 42), 600 DPI PNG, SVG, EPS, CSV &amp; LaTeX snippets")
    b.add_edge(t4_tap, t4_store, parent=t4)
    b.add_edge(t4_store, t4_ana, parent=t4)
    b.add_edge(t4_ana, t4_ui, parent=t4)
    b.add_edge(t4_ui, t4_exp, parent=t4)

    # Inter-tier links (clean orthogonal routes in wide 115 px gutters)
    b.add_edge(
        t1_udp,
        t2_ap,
        label="<b>Hop 1</b><br>802.11 UDP<br>:5005",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        waypoints=[(418, 648), (418, 207)],
        color=COLORS["shm"],
        stroke_width=1.8,
        font_size=9.5,
    )
    b.add_edge(
        t2_uart,
        t3_rf,
        label="<b>Hop 2</b><br>433 MHz<br>SiK RF",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        waypoints=[(948, 693), (948, 212)],
        color=COLORS["uav"],
        stroke_width=2.0,
        font_size=9.5,
    )
    b.add_edge(
        t3_usb,
        t4_tap,
        label="<b>USB-UART</b><br>(Option B)",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.7),
        waypoints=[(1390, 757), (1390, 230)],
        dashed=True,
        color=COLORS["muted"],
        stroke_width=1.5,
        font_size=9.5,
    )
    b.add_edge(
        t2_usb,
        t4_tap,
        label="<b>USB-UART (Option A: UGV Diagnostic Tap, 115200 bps)</b>",
        exit_xy=(0.5, 1),
        entry_xy=(0, 0.32),
        waypoints=[(690, 875), (1418, 875), (1418, 195)],
        dashed=True,
        color=COLORS["muted"],
        stroke_width=1.4,
        font_size=9.5,
    )

    return b.to_xml()


# ==============================================================================
# FIGURE 3.3 — END-TO-END FLOWCHART
# ==============================================================================
def build_fig3_3() -> str:
    b = DiagramBuilder(page_w=1660, page_h=1090)
    b.add_title(
        40,
        24,
        1580,
        "Fig. 3.3. End-to-End Multi-Hop Telemetry Acquisition, SiK Relay, and SANCHAR Processing Flowchart",
        "Deterministic execution across WSN sensor transmission, non-blocking UGV buffering/chunked forwarding, "
        "UAV-01 CRC-32 verification, and local SANCHAR QoS evaluation.",
    )

    def make_lane(x: float, y: float, w: float, h: float, title: str, icons: list[str], border: str, header_bg: str) -> str:
        lane = b.add_vertex(
            x,
            y,
            w,
            h,
            value="",
            style=f"rounded=1;arcSize=3;fillColor={COLORS['surface_alt']};strokeColor={border};strokeWidth=1.4;",
        )
        b.add_vertex(
            0,
            0,
            w,
            42,
            value="",
            style=f"rounded=1;arcSize=3;fillColor={header_bg};strokeColor={border};strokeWidth=1.2;",
            parent=lane,
        )
        ix = 10
        for ik in icons:
            b.add_icon(ix, 9, 24, ik, parent=lane)
            ix += 28
        b.add_vertex(
            ix + 4,
            5,
            w - ix - 12,
            32,
            value=f'<span style="font-family:{FONT_SANS};font-size:11.5px;font-weight:700;color:{COLORS["ink"]};">{title}</span>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
            parent=lane,
        )
        return lane

    def fc_term(parent: str, x: float, y: float, w: float, h: float, text: str, fill: str = "#F1F5F9") -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<span style="font-family:{FONT_SANS};font-size:10.5px;font-weight:700;color:{COLORS["ink"]};">{text}</span>',
            style=f"ellipse;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={COLORS['border']};strokeWidth=1.3;",
            parent=parent,
        )

    def fc_proc(parent: str, x: float, y: float, w: float, h: float, text: str, fill: str = "#FFFFFF") -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<div style="font-family:{FONT_SANS};font-size:10px;line-height:1.3;color:{COLORS["ink"]};">{text}</div>',
            style=f"rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={COLORS['border']};strokeWidth=1.2;",
            parent=parent,
        )

    def fc_dec(parent: str, x: float, y: float, w: float, h: float, text: str) -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<span style="font-family:{FONT_SANS};font-size:9.8px;font-weight:700;color:{COLORS["ink"]};">{text}</span>',
            style=f"rhombus;whiteSpace=wrap;html=1;fillColor=#FFFBEB;strokeColor={COLORS['border']};strokeWidth=1.2;",
            parent=parent,
        )

    def fc_db(parent: str, x: float, y: float, w: float, h: float, text: str) -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<div style="font-family:{FONT_SANS};font-size:10px;line-height:1.25;color:{COLORS["ink"]};">{text}</div>',
            style=f"shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=10;fillColor=#F8FAFC;strokeColor={COLORS['border']};strokeWidth=1.2;",
            parent=parent,
        )

    # 3 Lanes with wide 95 px cross-lane gutters
    l1 = make_lane(40, 88, 385, 960, "Lane 1: WSN Sensor Node (ESP32-WROOM-32)", ["node_1", "node_2", "node_3"], COLORS["shm"], COLORS["shm_bg"])
    l2 = make_lane(520, 88, 530, 960, "Lane 2: UGV Mobile Gateway (ESP32-S3)", ["ugv"], COLORS["ugv"], COLORS["ugv_bg"])
    l3 = make_lane(1145, 88, 475, 960, "Lane 3: UAV-01 (RX-Only) &amp; SANCHAR Suite", ["uav", "sanchar"], COLORS["uav"], COLORS["uav_bg"])

    # --- Lane 1 Nodes ---
    l1_start = fc_term(l1, 118, 62, 165, 44, "START / BOOT NODE")
    l1_init = fc_proc(l1, 75, 134, 250, 66, "<b>Init Peripherals &amp; Wi-Fi STA</b><br>Generate boot_id, bind UDP :4210–4212,<br>connect SSID UGV_CLUSTER_01")
    l1_conn = fc_dec(l1, 110, 232, 180, 74, "Wi-Fi Connected?")
    l1_reconn = fc_proc(l1, 75, 340, 250, 52, "<b>Reconnect Backoff</b><br>Increment disconnect_count, retry 5 s", fill=COLORS["alert_bg"])
    l1_samp = fc_proc(l1, 75, 428, 250, 68, "<b>Sample Sensors &amp; Edge Decision</b><br>Read features (SHM/STAB/VICTIM),<br>assign decision class &amp; score")
    l1_json = fc_proc(l1, 75, 530, 250, 66, "<b>Serialize JSON v1 Packet</b><br>seq++, tx_uptime_ms, wifi_rssi_dbm,<br>time_sync_valid=false (376–431 B)")
    l1_tx = fc_proc(l1, 75, 632, 250, 64, "<b>Transmit UDP Datagrams</b><br>Send to 192.168.11.1:5005<br>Update tx_ok / tx_fail counters", fill=COLORS["ok_bg"])
    l1_wait = fc_term(l1, 90, 732, 220, 50, "WAIT 1000 ms (1 Hz Loop)")

    b.add_edge(l1_start, l1_init, parent=l1)
    b.add_edge(l1_init, l1_conn, parent=l1)
    b.add_edge(l1_conn, l1_reconn, label="No", parent=l1)
    b.add_edge(l1_reconn, l1_conn, label="Retry", parent=l1, exit_xy=(0, 0.5), entry_xy=(0, 0.4), waypoints=[(44, 366), (44, 262)])
    b.add_edge(l1_conn, l1_samp, label="Yes", parent=l1, exit_xy=(1, 0.5), entry_xy=(1, 0.5), waypoints=[(354, 269), (354, 462)])
    b.add_edge(l1_samp, l1_json, parent=l1)
    b.add_edge(l1_json, l1_tx, parent=l1)
    b.add_edge(l1_tx, l1_wait, parent=l1)
    b.add_edge(l1_wait, l1_conn, label="Next<br>Cycle", parent=l1, exit_xy=(0, 0.5), entry_xy=(0, 0.7), waypoints=[(20, 757), (20, 284)])

    # --- Lane 2 UGV ---
    l2_start = fc_term(l2, 170, 62, 190, 44, "START UGV-01 LOOP")
    l2_init = fc_proc(l2, 105, 132, 320, 66, "<b>Init SoftAP, MicroSD Queue &amp; UART1</b><br>AP 192.168.11.1:5005, FreeRTOS SD task,<br>SiK UART1 57600 bps (TX17/RX18)")
    l2_rx_chk = fc_dec(l2, 165, 224, 200, 72, "UDP Packet<br>Arrived (:5005)?")
    l2_rx_proc = fc_proc(l2, 22, 326, 232, 86, "<b>Parse &amp; Update State</b><br>Update Hop 1 SequenceTracker,<br>Zone Monitor &amp; latestNodeStates[i]<br>Emit TELEMETRY_JSON: (115200 bps)", fill=COLORS["ok_bg"])
    l2_sd = fc_db(l2, 50, 442, 175, 58, "<b>MicroSD Queue</b><br>Async SPI Write")
    l2_ati_chk = fc_dec(l2, 292, 328, 195, 76, "15 s ATI7 Poll<br>Timer Due?")
    l2_ati = fc_proc(l2, 278, 434, 224, 68, "<b>Non-Blocking ATI7 Poll</b><br>Query RF RSSI/Noise/SNR via<br>state machine &amp; exit with ATO")
    l2_tx_chk = fc_dec(l2, 160, 538, 210, 74, "SiK TX Idle &amp;<br>&gt;=700 ms Elapsed?")
    l2_sel = fc_proc(l2, 100, 644, 330, 68, "<b>Select Frame (Round-Robin / Keep-Alive)</b><br>If pending node update: build sik_node (615–665 B)<br>Else if &gt;=2 s idle / &gt;=5 s forced: build sik_hb (~260 B)")
    l2_crc = fc_proc(l2, 100, 742, 330, 64, "<b>Wrap IEEE 802.3 CRC-32 Frame</b><br>Compute 8-hex CRC over JSON payload;<br>format @SIK|&lt;CRC32_8HEX&gt;|&lt;JSON&gt;\\n")
    l2_chunk = fc_proc(l2, 100, 838, 330, 78, "<b>Chunked Non-Blocking UART1 TX</b><br>Drain 120 B every 65 ms via availableForWrite()<br>to prevent 512 B HM-TRP XRAM overflow", fill=COLORS["uav_bg"])

    b.add_edge(l2_start, l2_init, parent=l2)
    b.add_edge(l2_init, l2_rx_chk, parent=l2)
    b.add_edge(l2_rx_chk, l2_rx_proc, label="Yes", parent=l2, exit_xy=(0, 0.5), entry_xy=(0.5, 0))
    b.add_edge(l2_rx_proc, l2_sd, parent=l2)
    b.add_edge(l2_rx_chk, l2_ati_chk, label="No / Done", parent=l2, exit_xy=(1, 0.5), entry_xy=(0.5, 0))
    b.add_edge(l2_sd, l2_tx_chk, parent=l2, exit_xy=(0.5, 1), entry_xy=(0, 0.5))
    b.add_edge(l2_ati_chk, l2_ati, label="Yes", parent=l2)
    b.add_edge(l2_ati, l2_tx_chk, parent=l2, exit_xy=(0.5, 1), entry_xy=(1, 0.5))
    b.add_edge(l2_ati_chk, l2_tx_chk, label="No", parent=l2, exit_xy=(0, 0.5), entry_xy=(0.5, 0))
    b.add_edge(l2_tx_chk, l2_sel, label="Yes", parent=l2)
    b.add_edge(l2_tx_chk, l2_rx_chk, label="Wait", parent=l2, dashed=True, exit_xy=(1, 0.3), entry_xy=(1, 0.25), waypoints=[(512, 560), (512, 242)])
    b.add_edge(l2_sel, l2_crc, parent=l2)
    b.add_edge(l2_crc, l2_chunk, parent=l2)

    # --- Lane 3 UAV + SANCHAR ---
    l3_init = fc_term(l3, 108, 62, 260, 50, "UAV-01 INIT (RX-Only, Wi-Fi/BT OFF)")
    l3_uart = fc_proc(l3, 68, 140, 340, 62, "<b>Read SiK UART2 Byte Stream</b><br>57600 bps (RX GPIO16/18), 4096 B buffer;<br>scan for @SIK| ... \\n frame sentinel")
    l3_frm = fc_dec(l3, 133, 232, 210, 72, "Framing /<br>Overflow Error?")
    l3_frm_err = fc_proc(l3, 30, 338, 175, 56, "<b>Framing Error</b><br>framing_errors++ &amp; resync", fill=COLORS["alert_bg"])
    l3_crc_chk = fc_dec(l3, 250, 330, 190, 74, "CRC-32 &amp;<br>Schema Valid?")
    l3_crc_err = fc_proc(l3, 252, 434, 186, 56, "<b>Invalid Frame</b><br>crc/json_errors++ &amp; discard", fill=COLORS["alert_bg"])
    l3_qos = fc_proc(l3, 58, 524, 360, 90, "<b>Update Hop 2 QoS &amp; Link Watchdog</b><br>Track SequenceTracker per ugv_boot_id; compute PDR, PLR,<br>Throughput, IAT/Jitter; set OWD = NOT MEASURED;<br>status: CONNECTED (&lt;3s) / DEGRADED (3–6s) / DISCONN (&ge;6s)", fill=COLORS["ok_bg"])
    l3_emit = fc_proc(l3, 58, 648, 360, 66, "<b>Emit UAV_JSON: over USB-UART (115200 bps)</b><br>Stream sik_rx, decoded node summary &amp; uav_status (2 s)")
    l3_sanchar = fc_proc(l3, 58, 752, 360, 96, "<b>SANCHAR Local Telemetry &amp; Analysis Suite</b><br>Capture single USB port (UGV <i>or</i> UAV), store raw spool +<br>CSV/SQLite, compute Hop 1 &amp; Hop 2 QoS, RSSI–PDR correlation,<br>and export IEEE-grade figures (PDF/PNG/SVG)", fill=COLORS["surface"])
    l3_db = fc_db(l3, 148, 878, 180, 58, "<b>CSV &amp; SQLite Archive</b><br>sik_telemetry.csv")

    b.add_edge(l3_init, l3_uart, parent=l3)
    b.add_edge(l3_uart, l3_frm, parent=l3)
    b.add_edge(l3_frm, l3_frm_err, label="Yes", parent=l3, exit_xy=(0, 0.5), entry_xy=(0.5, 0))
    b.add_edge(l3_frm_err, l3_uart, parent=l3, exit_xy=(0, 0.5), entry_xy=(0, 0.5), waypoints=[(16, 366), (16, 171)])
    b.add_edge(l3_frm, l3_crc_chk, label="No", parent=l3, exit_xy=(1, 0.5), entry_xy=(0.5, 0))
    b.add_edge(l3_crc_chk, l3_crc_err, label="No", parent=l3)
    b.add_edge(l3_crc_err, l3_uart, parent=l3, exit_xy=(1, 0.5), entry_xy=(1, 0.5), waypoints=[(454, 462), (454, 171)])
    b.add_edge(l3_crc_chk, l3_qos, label="Yes", parent=l3, exit_xy=(0, 0.5), entry_xy=(0.5, 0), waypoints=[(228, 367), (228, 495), (238, 495)])
    b.add_edge(l3_qos, l3_emit, parent=l3)
    b.add_edge(l3_emit, l3_sanchar, label="USB-UART Tap", parent=l3, dashed=True)
    b.add_edge(l3_sanchar, l3_db, parent=l3)

    # Cross-lane links (Air interfaces in wide 95 px gutters)
    b.add_edge(
        l1_tx,
        l2_rx_chk,
        label="<b>2.4 GHz Wi-Fi</b><br>UDP :5005",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        waypoints=[(472, 752), (472, 348)],
        color=COLORS["shm"],
        stroke_width=1.8,
        font_size=9.5,
    )
    b.add_edge(
        l2_chunk,
        l3_uart,
        label="<b>433 MHz SiK RF</b><br>@SIK| Frame",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        waypoints=[(1098, 965), (1098, 259)],
        color=COLORS["uav"],
        stroke_width=2.0,
        font_size=9.5,
    )

    return b.to_xml()


# ==============================================================================
# FIGURE 3.4 — PACKET & FRAME SPECIFICATION
# ==============================================================================
def build_fig3_4() -> str:
    b = DiagramBuilder(page_w=1480, page_h=1050)
    b.add_title(
        40,
        24,
        1400,
        "Fig. 3.4. Protocol Encapsulation, Over-the-Air Frame Layout, and Telemetry Field Specification",
        "Exact packet formats verified across WSN, UGV-01, UAV-01 firmwares and SANCHAR archival schemas (Hop 1 Wi-Fi UDP, "
        "Hop 2 Holybro SiK 433 MHz, and local 115200 bps USB-UART output).",
    )

    def add_panel_frame(x: float, y: float, w: float, h: float, title: str, badge: str, border: str, header_bg: str, icons: list[str]) -> str:
        p = b.add_vertex(
            x,
            y,
            w,
            h,
            value="",
            style=f"rounded=1;arcSize=3;fillColor={COLORS['surface']};strokeColor={border};strokeWidth=1.4;",
        )
        b.add_vertex(
            0,
            0,
            w,
            36,
            value="",
            style=f"rounded=1;arcSize=3;fillColor={header_bg};strokeColor={border};strokeWidth=1.2;",
            parent=p,
        )
        ix = 10
        for ik in icons:
            b.add_icon(ix, 6, 22, ik, parent=p)
            ix += 26
        b.add_vertex(
            ix + 4,
            4,
            w - ix - 220,
            28,
            value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{COLORS["ink"]};">{title}</span>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
            parent=p,
        )
        b.add_vertex(
            w - 225,
            6,
            215,
            24,
            value=f'<span style="font-family:{FONT_MONO};font-size:10px;font-weight:700;color:{COLORS["ink"]};">{badge}</span>',
            style=f"rounded=1;arcSize=20;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor={border};strokeWidth=1;",
            parent=p,
        )
        return p

    def add_seg_bar(parent: str, x: float, y: float, segs: list[tuple[float, str, str, str]]) -> None:
        cx = x
        for sw, label, sub, fill in segs:
            b.add_vertex(
                cx,
                y,
                sw,
                46,
                value=(
                    f'<div style="font-family:{FONT_SANS};text-align:center;">'
                    f'<span style="font-family:{FONT_MONO};font-size:10.5px;font-weight:700;color:{COLORS["ink"]};">{label}</span><br>'
                    f'<span style="font-size:9.5px;color:{COLORS["muted"]};">{sub}</span>'
                    f"</div>"
                ),
                style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={COLORS['border']};strokeWidth=1.2;",
                parent=parent,
            )
            cx += sw

    def add_spec_table(parent: str, x: float, y: float, col_widths: list[float], headers: list[str], rows: list[list[str]], row_h: float = 34) -> None:
        total_w = sum(col_widths)
        # Header row
        cx = x
        for cw, htxt in zip(col_widths, headers):
            b.add_vertex(
                cx,
                y,
                cw,
                28,
                value=f'<span style="font-family:{FONT_SANS};font-size:10px;font-weight:700;color:#FFFFFF;">{htxt}</span>',
                style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={COLORS['dark_header']};strokeColor={COLORS['border']};strokeWidth=1;align=left;spacingLeft=8;",
                parent=parent,
            )
            cx += cw
        # Data rows
        cy = y + 28
        for idx, r in enumerate(rows):
            bg = "#FFFFFF" if idx % 2 == 0 else "#F8FAFC"
            cx = x
            for c_idx, (cw, val) in enumerate(zip(col_widths, r)):
                ff = FONT_MONO if c_idx == 1 else FONT_SANS
                fw = "700" if c_idx == 0 else "400"
                b.add_vertex(
                    cx,
                    cy,
                    cw,
                    row_h,
                    value=f'<div style="font-family:{ff};font-size:9.8px;font-weight:{fw};line-height:1.28;color:{COLORS["ink"]};">{val}</div>',
                    style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={bg};strokeColor={COLORS['border_light']};strokeWidth=1;align=left;spacingLeft=8;spacingRight=6;",
                    parent=parent,
                )
                cx += cw
            cy += row_h
        # Outer frame around table
        b.add_vertex(
            x,
            y,
            total_w,
            28 + len(rows) * row_h,
            value="",
            style=f"rounded=0;fillColor=none;strokeColor={COLORS['border']};strokeWidth=1.2;",
            parent=parent,
        )

    # --- PANEL A: Hop 1 Wi-Fi UDP Packet ---
    pa = add_panel_frame(
        40,
        84,
        1400,
        295,
        "A. Hop 1 Telemetry Packet (WSN Sensor Nodes → UGV-01 SoftAP)",
        "Wi-Fi UDP :5005 · 376–431 B",
        COLORS["shm"],
        COLORS["shm_bg"],
        ["node_1", "node_2", "node_3"],
    )
    add_seg_bar(
        pa,
        20,
        48,
        [
            (220, "IEEE 802.11 b/g/n MAC", "2.4 GHz · Ch. 6 (UGV_CLUSTER_01)", "#F1F5F9"),
            (270, "IPv4 Header (20 B)", "Src: 192.168.11.11–13 → Dst: .1", "#F8FAFC"),
            (230, "UDP Header (8 B)", "Src: 4210–4212 → Dst: 5005", "#EFF6FF"),
            (640, "UTF-8 JSON v1 Telemetry Payload (376–431 B, 1 Hz)", "Unfragmented single datagram; validated by ArduinoJson v7", "#ECFDF5"),
        ],
    )
    add_spec_table(
        pa,
        20,
        106,
        [200, 450, 170, 540],
        ["Field Group", "JSON Keys (Exact Firmware Schema)", "Data Type", "Protocol Semantics &amp; Role"],
        [
            ["Identity &amp; Boot", "v, node_id, boot_id", "uint8, string", "Protocol v=1; node_id in {1,2,3}; unique boot_id prevents wrap ambiguity across resets"],
            ["Sequence &amp; Timing", "seq, tx_attempt, tx_ok, tx_fail, tx_uptime_ms, time_sync_valid", "uint32, bool", "Per-boot monotonic seq (1-based) for Hop 1 PDR/PLR; time_sync_valid=false (OWD N/A)"],
            ["Wi-Fi Link Metrics", "wifi_rssi_dbm, wifi_disconnect_count, wifi_outage_s_total", "int8, uint32, float", "Node-side STA RSSI (dBm) for RSSI–PDR correlation and disconnect/outage tracking"],
            ["Payload &amp; Decision", "data.features.{...}, data.decision.{class|event_class, score}", "object, float", "SHM (strain/pressure/accel), STABILITY (rain/slope/soil), VICTIM (acoustic/vibration) + score"],
        ],
        row_h=36,
    )

    # --- PANEL B: Hop 2 SiK Radio Frame ---
    pb = add_panel_frame(
        40,
        396,
        1400,
        375,
        "B. Hop 2 Holybro SiK Radio 433 MHz Frame (UGV-01 → UAV-01 Endpoint)",
        "433 MHz FHSS · 615–665 B",
        COLORS["uav"],
        COLORS["uav_bg"],
        ["ugv", "uav"],
    )
    add_seg_bar(
        pb,
        20,
        48,
        [
            (150, "@SIK| (5 B)", "Frame Sentinel", "#EFF6FF"),
            (190, "&lt;CRC32_8HEX&gt; (8 B)", "IEEE 802.3 Checksum", "#FFFBEB"),
            (90, "| (1 B)", "Delim", "#F1F5F9"),
            (790, "&lt;JSON Payload&gt; (sik_node: 600–650 B · sik_hb: ~245 B)", "UTF-8 JSON serialized per node in round-robin", "#F0F9FF"),
            (140, "\\n (1 B)", "EOL Delim", "#F1F5F9"),
        ],
    )
    add_spec_table(
        pb,
        20,
        106,
        [200, 450, 170, 540],
        ["Section", "JSON Keys (sik_node vs. sik_hb)", "Data Type", "Protocol Semantics &amp; Role"],
        [
            ["UGV Relay Header", "v, type, ugv_id, ugv_boot_id, sik_seq, ugv_tx_ms, tx_utc", "string, uint32, uint64", "type in {sik_node, sik_hb}; monotonic sik_seq per ugv_boot_id for Hop 2 PDR &amp; IAT/Jitter"],
            ["Cluster &amp; Storage", "zone_id, connected_mask, usable_mask, sd_ready, ugv_fix/lat/lon", "int, bitmask, bool", "Bitmasks summarize 3 WSN nodes inside single frame; exposes UGV GNSS &amp; SD health to UAV"],
            ["SiK RF Link (ATI7)", "sik_rssi, sik_rem_rssi, sik_noise, sik_rem_noise", "float (dBm)", "Non-blocking 15 s ATI7 poll converted via raw/1.9 - 127; tracks 433 MHz RF margin"],
            ["Relayed Node (sik_node)", "node_id, boot_id, seq, state_version, age_ms, link_state, data_state, rssi_dbm, node_pdr_pct, node_thr_bps, features", "mixed / object", "Carries freshest buffered state &amp; Hop 1 QoS per node; omitted in compact sik_hb keep-alive"],
        ],
        row_h=38,
    )
    # Pacing callout inside Panel B
    b.add_vertex(
        20,
        304,
        1360,
        56,
        value=(
            f'<div style="font-family:{FONT_SANS};font-size:10px;line-height:1.38;color:{COLORS["ink"]};">'
            '<b>Hardware Buffer Constraint &amp; Pacing Design (HM-TRP 433 MHz):</b> '
            'Because <span style="font-family:' + FONT_MONO + ';">S14:RTSCTS=0</span> (3-wire UART) and <span style="font-family:' + FONT_MONO + ';">S5:ECC=1</span>, '
            'an unpaced write &gt;512 B overflows the radio module XRAM <span style="font-family:' + FONT_MONO + ';">rx_buf</span> (~byte 533). '
            'UGV-01 therefore drains <span style="font-family:' + FONT_MONO + ';">sik_node</span> frames via non-blocking chunked TX '
            '(<b>120 B every 65 ms</b>, min inter-frame <b>700 ms</b>) using profile <span style="font-family:' + FONT_MONO + ';">S1=57, S2=64, S3=80, S4=20, S10=20, S15=131</span>.'
            '</div>'
        ),
        style=f"rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor={COLORS['surface_alt']};strokeColor={COLORS['uav']};strokeWidth=1.1;align=left;spacingLeft=10;spacingRight=10;",
        parent=pb,
    )

    # --- PANEL C: USB-UART Diagnostic Streams to SANCHAR ---
    pc = add_panel_frame(
        40,
        788,
        1400,
        228,
        "C. Local USB-UART Serial Streams to SANCHAR Suite (115200 bps · Single Active Port)",
        "UGV or UAV → SANCHAR",
        COLORS["border"],
        COLORS["header_bg"],
        ["sanchar"],
    )
    add_spec_table(
        pc,
        20,
        48,
        [240, 420, 700],
        ["Serial Line Prefix", "Source Hardware &amp; Record Types", "SANCHAR Role Detection, Derived Metrics &amp; Archival Schema"],
        [
            ["TELEMETRY_JSON:", "UGV-01 ESP32-S3 (USB COM Port)", "Raw Hop 1 WSN packet events; auto-detects UGV role and writes per-node telemetry CSVs."],
            ["SYSTEM_JSON:", "UGV-01 ESP32-S3 (USB COM Port)", "Subsystem diagnostics: udp_rx, wifi_status (zone/RSSI), sd_status, sik_tx, sik_status."],
            ["UAV_JSON:", "UAV-01 ESP32 DevKit V1 (USB COM Port)", "Auto-detects UAV role; logs sik_telemetry.csv (uav_ready, sik_rx, uav_status) · OWD = NOT MEASURED."],
        ],
        row_h=38,
    )

    return b.to_xml()


def run_repair_pass(file_path: pathlib.Path) -> None:
    """Apply the drawio/SKILL.md Node.js XML repair pass."""
    js = r"""
const fs = require("fs");
const file = process.argv[1];
let xml = fs.readFileSync(file, "utf8");
const diagram = xml.match(/<mxfile[\s\S]*?<\/mxfile>|<mxGraphModel[\s\S]*?<\/mxGraphModel>/);
if (diagram && xml.trim() !== diagram[0]) xml = diagram[0];
xml = xml.replace(/="([^"]*)"/g, function(m, v) {
  return "=\"" + v.replace(/</g, "&lt;").replace(/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)/g, "&amp;") + "\"";
});
xml = xml.replace(/<mxCell id="([^"]+)" parent="\1"\s*\/>/g, "<mxCell id=\"$1\" parent=\"0\"/>");
fs.writeFileSync(file, xml, "utf8");
"""
    subprocess.run(["node", "-e", js, str(file_path)], check=True)


def export_diagram(drawio_path: pathlib.Path, fmt: str, out_path: pathlib.Path, extra_args: list[str]) -> None:
    cmd = [
        str(DRAWIO_EXE),
        "-x",
        "-f",
        fmt,
        "-e",
        "-b",
        "12",
        "--disable-gpu",
        *extra_args,
        "-o",
        str(out_path),
        str(drawio_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"draw.io export failed ({cmd}): {res.stderr}\n{res.stdout}")


def main() -> int:
    if not DRAWIO_EXE.exists():
        print(f"ERROR: draw.io Desktop CLI not found at {DRAWIO_EXE}", file=sys.stderr)
        return 1

    PDF_DIR.mkdir(parents=True, exist_ok=True)
    PNG_DIR.mkdir(parents=True, exist_ok=True)

    specs = [
        ("fig3-1-system-topology", build_fig3_1),
        ("fig3-2-system-block-diagram", build_fig3_2),
        ("fig3-3-system-flowchart", build_fig3_3),
        ("fig3-4-packet-frame-structure", build_fig3_4),
    ]

    for slug, builder in specs:
        drawio_path = ROOT / f"{slug}.drawio"
        xml_str = builder()
        drawio_path.write_text(xml_str, encoding="utf-8")
        run_repair_pass(drawio_path)

        png_path = PNG_DIR / f"{slug}.drawio.png"
        pdf_path = PDF_DIR / f"{slug}.drawio.pdf"

        print(f"Exporting {slug} -> PNG (3x) & PDF (--crop)...")
        export_diagram(drawio_path, "png", png_path, ["-s", "3"])
        try:
            export_diagram(drawio_path, "pdf", pdf_path, ["--crop"])
        except RuntimeError:
            print(f"  --crop rejected for {slug}, retrying PDF without --crop...")
            export_diagram(drawio_path, "pdf", pdf_path, [])

        print(f"  OK: {drawio_path.name} ({drawio_path.stat().st_size} B), "
              f"PNG ({png_path.stat().st_size} B), PDF ({pdf_path.stat().st_size} B)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
