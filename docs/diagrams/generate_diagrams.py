#!/usr/bin/env python3
"""
Generate A4-printable, IEEE-Transactions monochrome-first BAB 3 draw.io diagrams
for the SANCHAR WSN-UGV-UAV system and export embedded PDF and PNG files.

Design targets A4 portrait text width (155 mm = 439 pt) at canvas width 760 px
so 12 px diagram text renders at ~7.0 pt in hardcopy thesis printouts.
All device silhouettes match dashboard/frontend/icons.js verbatim.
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

# IEEE monochrome-first print palette (B&W laser/photocopy safe)
PALETTE = {
    "canvas": "#FFFFFF",
    "ink": "#111827",
    "ink_secondary": "#374151",
    "muted": "#4B5563",
    "tint": "#F5F6F7",
    "tint_alt": "#F9FAFB",
    "rule_heavy": "#111827",
    "rule_light": "#D1D5DB",
    "dash_border": "#4B5563",
    # Restrained dark-ink strokes reserved strictly for the small 20-22px device icons
    "icon_shm": "#186346",
    "icon_stab": "#295880",
    "icon_victim": "#7C4A0C",
    "icon_ugv": "#111827",
    "icon_uav": "#1E3A5F",
    "icon_sanchar": "#111827",
}

FONT_SANS = "Arial"
FONT_MONO = "Consolas"


def build_svg_data_uri(svg_inner: str) -> str:
    """Encode an SVG XML string as base64 data URI without semicolon for draw.io styles."""
    raw = svg_inner.strip().encode("utf-8")
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:image/svg+xml,{b64}"


# Exact SVG silhouettes derived from dashboard/frontend/icons.js (explicit xmlns & hex colors)
ICON_URIS = {
    "node_1": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{PALETTE["icon_shm"]}" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">'
        '<path d="M2 12.5h3.4l2.1-6.5 3.1 12 2.9-8.8 2.2 5.3 1.7-2H22"/>'
        "</svg>"
    ),
    "node_2": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{PALETTE["icon_stab"]}" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">'
        '<path d="M3 19.5h18"/>'
        '<path d="M3.5 19.5L18.5 6.5"/>'
        '<path d="M12.5 19.5a9 9 0 0 0-2.4-6.1"/>'
        f'<circle cx="13.8" cy="10.6" r="1.9" fill="{PALETTE["icon_stab"]}" stroke="none"/>'
        "</svg>"
    ),
    "node_3": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{PALETTE["icon_victim"]}" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">'
        '<circle cx="12" cy="8.8" r="2.5"/>'
        '<path d="M7.6 18.4c0-2.5 2-4.3 4.4-4.3s4.4 1.8 4.4 4.3"/>'
        '<path d="M4.5 6.6C2.2 9.7 2.2 13.9 4.5 17"/>'
        '<path d="M19.5 6.6C21.8 9.7 21.8 13.9 19.5 17"/>'
        "</svg>"
    ),
    "ugv": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{PALETTE["icon_ugv"]}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
        '<rect x="2" y="14.5" width="20" height="5" rx="2.5"/>'
        f'<circle cx="5.8" cy="17" r="1.15" fill="{PALETTE["icon_ugv"]}" stroke="none"/>'
        f'<circle cx="12" cy="17" r="1.15" fill="{PALETTE["icon_ugv"]}" stroke="none"/>'
        f'<circle cx="18.2" cy="17" r="1.15" fill="{PALETTE["icon_ugv"]}" stroke="none"/>'
        '<path d="M4.2 14.5l2-4.2h11.2l2.4 4.2"/>'
        '<path d="M8.5 10.3V7.8h5v2.5"/>'
        '<path d="M16.2 10.3V3.8"/>'
        f'<circle cx="16.2" cy="3.1" r="1.15" fill="{PALETTE["icon_ugv"]}" stroke="none"/>'
        "</svg>"
    ),
    "uav": build_svg_data_uri(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        f'stroke="{PALETTE["icon_uav"]}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
        '<rect x="9.6" y="8.6" width="4.8" height="6.8" rx="1.8"/>'
        '<path d="M9.9 9.4L5.6 5.6M14.1 9.4L18.4 5.6M9.9 14.6L5.6 18.4M14.1 14.6L18.4 18.4"/>'
        '<circle cx="5.6" cy="5.6" r="3.1"/>'
        '<circle cx="18.4" cy="5.6" r="3.1"/>'
        '<circle cx="5.6" cy="18.4" r="3.1"/>'
        '<circle cx="18.4" cy="18.4" r="3.1"/>'
        f'<circle cx="5.6" cy="5.6" r="0.9" fill="{PALETTE["icon_uav"]}" stroke="none"/>'
        f'<circle cx="18.4" cy="5.6" r="0.9" fill="{PALETTE["icon_uav"]}" stroke="none"/>'
        f'<circle cx="5.6" cy="18.4" r="0.9" fill="{PALETTE["icon_uav"]}" stroke="none"/>'
        f'<circle cx="18.4" cy="18.4" r="0.9" fill="{PALETTE["icon_uav"]}" stroke="none"/>'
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
        f'<g fill="{PALETTE["icon_sanchar"]}" stroke="{PALETTE["icon_sanchar"]}" mask="url(#sanchar-m-1)">'
        '<path d="M64 34H37.5L22.5 48.5C19.5 51.4 21.5 56.5 25.8 56.5H61.5C65.8 56.5 67.8 61.6 64.8 64.5L49.5 80H25" '
        'stroke-width="13.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
        '<circle cx="64" cy="34" r="10.6" stroke="none"/>'
        '<circle cx="25" cy="80" r="10.6" stroke="none"/>'
        '</g>'
        f'<path d="M64 18.5A15.5 15.5 0 0 1 79.5 34" stroke="{PALETTE["icon_sanchar"]}" stroke-width="5.6" stroke-linecap="butt"/>'
        f'<path d="M64 9.5A24.5 24.5 0 0 1 88.5 34" stroke="{PALETTE["icon_sanchar"]}" stroke-width="5.6" stroke-linecap="butt"/>'
        "</svg>"
    ),
}


def xml_attr(text: str) -> str:
    return html.escape(text, quote=True)


@dataclass
class DiagramBuilder:
    page_w: int = 760
    page_h: int = 600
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

    def add_icon(
        self,
        x: float,
        y: float,
        size: float,
        icon_key: str,
        parent: str = "1",
    ) -> str:
        uri = ICON_URIS[icon_key]
        style = (
            "shape=image;verticalLabelPosition=bottom;verticalAlign=top;"
            f"imageAspect=1;aspect=fixed;image={uri};"
        )
        return self.add_vertex(x, y, size, size, value="", style=style, parent=parent)

    def add_hline(
        self,
        x: float,
        y: float,
        w: float,
        thickness: float = 1.0,
        color: str = PALETTE["ink"],
        parent: str = "1",
        dashed: bool = False,
    ) -> str:
        cid = self.next_id("ln")
        parts = [
            "endArrow=none",
            "html=1",
            f"strokeColor={color}",
            f"strokeWidth={thickness:g}",
        ]
        if dashed:
            parts.append("dashed=1")
            parts.append("dashPattern=5 4")
        style = ";".join(parts) + ";"
        self.cells.append(
            f'    <mxCell id="{xml_attr(cid)}" value="" style="{xml_attr(style)}" edge="1" parent="{xml_attr(parent)}">'
            f'<mxGeometry width="50" height="50" relative="1" as="geometry">'
            f'<mxPoint x="{x:g}" y="{y:g}" as="sourcePoint"/>'
            f'<mxPoint x="{x + w:g}" y="{y:g}" as="targetPoint"/>'
            f'</mxGeometry></mxCell>'
        )
        return cid

    def add_edge(
        self,
        source: str,
        target: str,
        label: str = "",
        parent: str = "1",
        dashed: bool = False,
        color: str = PALETTE["ink"],
        stroke_width: float = 1.3,
        exit_xy: tuple[float, float] | None = None,
        entry_xy: tuple[float, float] | None = None,
        waypoints: list[tuple[float, float]] | None = None,
        font_size: int = 11.5,
        label_offset: tuple[float, float] | None = None,
    ) -> str:
        cid = self.next_id("e")
        parts = [
            "edgeStyle=orthogonalEdgeStyle",
            "rounded=0",
            "orthogonalLoop=1",
            "jettySize=auto",
            "html=1",
            f"strokeColor={color}",
            f"strokeWidth={stroke_width:g}",
            f"fontFamily={FONT_SANS}",
            f"fontSize={font_size}",
            f"fontColor={PALETTE['ink']}",
            "labelBackgroundColor=#FFFFFF",
            "endArrow=block",
            "endFill=1",
        ]
        if dashed:
            parts.append("dashed=1")
            parts.append("dashPattern=5 4")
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
        geom = f'<mxGeometry relative="1" as="geometry">{geom_inner}</mxGeometry>'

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
            f'    <mxGraphModel dx="1000" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" '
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


def make_ieee_box(
    b: DiagramBuilder,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    lines: list[str],
    icon_key: str | None = None,
    dashed: bool = False,
    border_w: float = 1.3,
    header_tint: str = PALETTE["tint"],
    parent: str = "1",
) -> str:
    """Sharp-corner monochrome engineering box suitable for A4 academic print."""
    dash_str = "dashed=1;dashPattern=5 4;" if dashed else ""
    box_id = b.add_vertex(
        x,
        y,
        w,
        h,
        value="",
        style=f"rounded=0;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth={border_w:g};{dash_str}",
        parent=parent,
    )
    b.add_vertex(
        0,
        0,
        w,
        28,
        value="",
        style=f"rounded=0;fillColor={header_tint};strokeColor={PALETTE['ink']};strokeWidth=1;{dash_str}",
        parent=box_id,
    )
    tx = 8
    if icon_key:
        b.add_icon(7, 4, 20, icon_key, parent=box_id)
        tx = 32
    b.add_vertex(
        tx,
        2,
        w - tx - 6,
        24,
        value=f'<span style="font-family:{FONT_SANS};font-size:12.5px;font-weight:700;color:{PALETTE["ink"]};">{title}</span>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;",
        parent=box_id,
    )
    body_html = "<br>".join(lines)
    b.add_vertex(
        8,
        32,
        w - 16,
        h - 36,
        value=f'<div style="font-family:{FONT_SANS};font-size:12px;line-height:1.35;color:{PALETTE["ink"]};">{body_html}</div>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=top;whiteSpace=wrap;",
        parent=box_id,
    )
    return box_id


# ==============================================================================
# FIGURE 3.1 — SYSTEM TOPOLOGY (760 x 560 px -> 155 mm A4 portrait width)
# ==============================================================================
def build_fig3_1() -> str:
    b = DiagramBuilder(page_w=760, page_h=565)

    # Outer grouping zone: WSN Sensor Cluster
    wsn_zone = b.add_vertex(
        16,
        16,
        214,
        352,
        value="",
        style=f"rounded=0;fillColor=#FFFFFF;strokeColor={PALETTE['dash_border']};strokeWidth=1.1;dashed=1;dashPattern=5 4;",
    )
    b.add_vertex(
        10,
        4,
        196,
        22,
        value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{PALETTE["ink_secondary"]};">WSN SENSOR CLUSTER</span>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
        parent=wsn_zone,
    )

    # 3 compact WSN Node boxes
    n1 = make_ieee_box(
        b,
        26,
        46,
        190,
        96,
        "Node 1 · SHM",
        [
            "<b>MCU:</b> ESP32-WROOM-32",
            f"<b>IP/Port:</b> <span style='font-family:{FONT_MONO};'>.11 :4210</span> · 1 Hz",
            "<b>Hop 1:</b> 656–664 B JSON",
        ],
        icon_key="node_1",
    )
    n2 = make_ieee_box(
        b,
        26,
        154,
        190,
        96,
        "Node 2 · STABILITY",
        [
            "<b>MCU:</b> ESP32-WROOM-32",
            f"<b>IP/Port:</b> <span style='font-family:{FONT_MONO};'>.12 :4211</span> · 1 Hz",
            "<b>Hop 1:</b> 603–610 B JSON",
        ],
        icon_key="node_2",
    )
    n3 = make_ieee_box(
        b,
        26,
        262,
        190,
        96,
        "Node 3 · VICTIM",
        [
            "<b>MCU:</b> ESP32-WROOM-32",
            f"<b>IP/Port:</b> <span style='font-family:{FONT_MONO};'>.13 :4212</span> · 1 Hz",
            "<b>Hop 1:</b> 646–653 B JSON",
        ],
        icon_key="node_3",
    )

    # UGV-01 Relay Box (generous 108 px gap from WSN Zone -> Hop 1 label fits cleanly)
    ugv_box = make_ieee_box(
        b,
        338,
        66,
        180,
        248,
        "UGV-01 Relay",
        [
            "<b>MCU:</b> ESP32-S3",
            f"<b>SoftAP:</b> <span style='font-family:{FONT_MONO};'>192.168.11.1</span>",
            f"<b>UDP Ingress:</b> Port <span style='font-family:{FONT_MONO};'>5005</span>",
            "<b>Storage:</b> RAM Buffer +<br>Async MicroSD (SPI)",
            "<b>Air Radio:</b> Holybro SiK<br>433 MHz (UART 57.6 kbps)",
            "<b>RF Link Poll:</b> ATI7 RSSI/SNR",
        ],
        icon_key="ugv",
        border_w=1.4,
    )

    # UAV-01 Aerial Endpoint (100 px gap from UGV -> Hop 2 label fits cleanly)
    uav_box = make_ieee_box(
        b,
        618,
        66,
        126,
        248,
        "UAV-01",
        [
            "<b>ESP32 DevKit V1</b>",
            "<b>RX-Only Endpoint</b>",
            "(Wi-Fi &amp; BT OFF)",
            "<b>SiK 433 MHz Air</b>",
            "UART 57.6 kbps",
            "<b>CRC-32 &amp; QoS</b>",
            "PDR, PLR, Thr., IAT",
        ],
        icon_key="uav",
        border_w=1.4,
    )

    # Bottom-left Legend Box (clean separate text rows, no filler characters)
    leg = b.add_vertex(
        16,
        408,
        296,
        140,
        value="",
        style=f"rounded=0;fillColor=#FFFFFF;strokeColor={PALETTE['ink_secondary']};strokeWidth=1.1;",
    )
    b.add_vertex(
        10,
        6,
        276,
        22,
        value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{PALETTE["ink"]};">Link Legend</span>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
        parent=leg,
    )
    for row_y, thick, color, is_dash, ltxt in [
        (36, 1.3, PALETTE["ink"], False, "<b>Hop 1:</b> 2.4 GHz Wi-Fi UDP (:5005)"),
        (68, 2.3, PALETTE["ink"], False, "<b>Hop 2:</b> 433 MHz SiK (64 kbps FHSS)"),
        (100, 1.4, PALETTE["ink_secondary"], True, "<b>USB-UART:</b> Single active tap (115.2 kbps)"),
    ]:
        b.add_hline(12, row_y + 12, 34, thickness=thick, color=color, dashed=is_dash, parent=leg)
        b.add_vertex(
            52,
            row_y,
            236,
            24,
            value=f'<span style="font-family:{FONT_SANS};font-size:11.8px;color:{PALETTE["ink"]};">{ltxt}</span>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
            parent=leg,
        )

    # Bottom-right SANCHAR Diagnostic Box
    sanchar_box = make_ieee_box(
        b,
        338,
        408,
        406,
        140,
        "SANCHAR — Local Telemetry &amp; Link Analysis Tool",
        [
            "<b>Role:</b> Ground station software (<i>localhost</i>, not a cloud server) for telemetry capture, archival, and dual-hop QoS evaluation.",
            "<b>Interface:</b> Monitors <b>one USB-UART port at a time</b> (115.2 kbps, connected to UGV-01 <b>or</b> UAV-01) with automatic role detection.",
            "<b>Outputs:</b> CSV/SQLite session logs, PDR/PLR/Throughput, RSSI correlation.",
        ],
        icon_key="sanchar",
        dashed=True,
        border_w=1.3,
    )

    # Hop 1 Links (3-line narrow label fits cleanly inside 108 px gap)
    b.add_edge(n1, ugv_box, label="", exit_xy=(1, 0.5), entry_xy=(0, 0.25), stroke_width=1.3)
    b.add_edge(
        n2,
        ugv_box,
        label="<b>Hop 1</b><br>Wi-Fi UDP<br>603–664 B",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        stroke_width=1.3,
        font_size=11.5,
    )
    b.add_edge(n3, ugv_box, label="", exit_xy=(1, 0.5), entry_xy=(0, 0.75), stroke_width=1.3)

    # Hop 2 Link (bold solid line)
    b.add_edge(
        ugv_box,
        uav_box,
        label="<b>Hop 2:</b> SiK RF<br>593–696 B<br>(15 B hdr+CRC)",
        exit_xy=(1, 0.5),
        entry_xy=(0, 0.5),
        stroke_width=2.3,
        font_size=11.5,
    )

    # Mutually exclusive USB-UART diagnostic taps
    b.add_edge(
        ugv_box,
        sanchar_box,
        label="Option A: USB<br>(UGV Stream)",
        exit_xy=(0.5, 1),
        entry_xy=(0.22, 0),
        dashed=True,
        color=PALETTE["ink_secondary"],
        stroke_width=1.4,
        font_size=11.5,
    )
    b.add_edge(
        uav_box,
        sanchar_box,
        label="Option B: USB<br>(UAV Stream)",
        exit_xy=(0.5, 1),
        entry_xy=(0.85, 0),
        dashed=True,
        color=PALETTE["ink_secondary"],
        stroke_width=1.4,
        font_size=11.5,
    )

    return b.to_xml()


# ==============================================================================
# FIGURE 3.2 — SYSTEM BLOCK DIAGRAM (760 x 830 px -> A4 portrait readable)
# ==============================================================================
def build_fig3_2() -> str:
    b = DiagramBuilder(page_w=760, page_h=830)

    def tier_container(x: float, y: float, w: float, h: float, title: str, icons: list[str], dashed: bool = False) -> str:
        dash_str = "dashed=1;dashPattern=5 4;" if dashed else ""
        t_id = b.add_vertex(
            x,
            y,
            w,
            h,
            value="",
            style=f"rounded=0;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth=1.3;{dash_str}",
        )
        b.add_vertex(
            0,
            0,
            w,
            30,
            value="",
            style=f"rounded=0;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink']};strokeWidth=1;{dash_str}",
            parent=t_id,
        )
        ix = 8
        for ik in icons:
            b.add_icon(ix, 5, 20, ik, parent=t_id)
            ix += 24
        b.add_vertex(
            ix + 4,
            3,
            w - ix - 12,
            24,
            value=f'<span style="font-family:{FONT_SANS};font-size:13px;font-weight:700;color:{PALETTE["ink"]};">{title}</span>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
            parent=t_id,
        )
        return t_id

    def sub_block(parent: str, x: float, y: float, w: float, h: float, title: str, detail: str) -> str:
        val = (
            f'<div style="font-family:{FONT_SANS};text-align:center;">'
            f'<span style="font-size:12.5px;font-weight:700;color:{PALETTE["ink"]};">{title}</span><br>'
            f'<span style="font-size:11.5px;color:{PALETTE["muted"]};">{detail}</span>'
            f"</div>"
        )
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=val,
            style=f"rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor={PALETTE['ink_secondary']};strokeWidth=1.1;",
            parent=parent,
        )

    # --- Tier 1: WSN Sensor Layer ---
    t1 = tier_container(16, 14, 728, 128, "Tier 1 · WSN Sensor Layer (3× ESP32-WROOM-32 Nodes)", ["node_1", "node_2", "node_3"])
    t1_a = sub_block(t1, 14, 42, 212, 72, "Sensor Acquisition &amp; Decision", "SHM, slope &amp; acoustic/vibration<br>with local threshold scoring")
    t1_b = sub_block(t1, 258, 42, 212, 72, "JSON Telemetry Formatter", "Adds sequence ID, RSSI &amp; GNSS;<br>payload size: 603–664 B")
    t1_c = sub_block(t1, 502, 42, 212, 72, "Wi-Fi STA &amp; UDP Client", "192.168.11.11–13 → Port 5005<br>(1 Hz, 631–692 B IPv4/UDP)")
    b.add_edge(t1_a, t1_b, parent=t1, stroke_width=1.2)
    b.add_edge(t1_b, t1_c, parent=t1, stroke_width=1.2)

    # --- Tier 2: UGV-01 Mobile Gateway ---
    t2 = tier_container(16, 198, 728, 226, "Tier 2 · UGV-01 Mobile Gateway (ESP32-S3)", ["ugv"])
    t2_ap = sub_block(t2, 14, 42, 326, 74, "Wi-Fi SoftAP &amp; UDP Receiver", "192.168.11.1:5005 · Hop 1 QoS &amp; RSSI Zone Monitor")
    t2_ram = sub_block(t2, 388, 42, 326, 74, "Latest-State RAM Buffer", "Retains active/stale per-node state (round-robin queue)")
    t2_sd = sub_block(t2, 14, 138, 326, 74, "Async MicroSD Logger &amp; UGV GNSS", "Non-blocking SPI storage + GNSS UTC estimation")
    t2_sik = sub_block(t2, 388, 138, 326, 74, "CRC-32 Framing &amp; Paced 433 MHz SiK TX", "593–696 B frame in 120 B/65 ms chunks + 15 s RF poll")
    b.add_edge(t2_ap, t2_ram, parent=t2, stroke_width=1.2)
    b.add_edge(t2_ram, t2_sd, parent=t2, exit_xy=(0.25, 1), entry_xy=(0.8, 0), stroke_width=1.2)
    b.add_edge(t2_ram, t2_sik, parent=t2, exit_xy=(0.75, 1), entry_xy=(0.75, 0), stroke_width=1.2)

    # --- Tier 3: UAV-01 Endpoint ---
    t3 = tier_container(16, 480, 728, 128, "Tier 3 · UAV-01 Aerial Receiver Endpoint (ESP32 DevKit V1 · RX-Only, Wi-Fi/BT OFF)", ["uav"])
    t3_a = sub_block(t3, 14, 42, 212, 72, "433 MHz Air Radio &amp; UART RX", "Holybro SiK Air (57.6 kbps)<br>4 KB stream receive buffer")
    t3_b = sub_block(t3, 258, 42, 212, 72, "Frame Resync &amp; CRC-32 Check", "Detects @SIK| framing, CRC-32<br>&amp; JSON schema integrity")
    t3_c = sub_block(t3, 502, 42, 212, 72, "Hop 2 QoS &amp; Serial Emitter", "PDR, PLR, Throughput, IAT<br>(OWD N/A) → 115.2 kbps USB")
    b.add_edge(t3_a, t3_b, parent=t3, stroke_width=1.2)
    b.add_edge(t3_b, t3_c, parent=t3, stroke_width=1.2)

    # --- Tier 4: SANCHAR Suite ---
    t4 = tier_container(16, 668, 728, 144, "Tier 4 · SANCHAR: Local Telemetry &amp; Link-Quality Analysis Tool (Host PC)", ["sanchar"], dashed=True)
    t4_a = sub_block(t4, 14, 42, 212, 82, "Single-Port Serial Capture", "Reads UGV-01 OR UAV-01 USB<br>stream (auto-detects role)")
    t4_b = sub_block(t4, 258, 42, 212, 82, "CSV &amp; SQLite Archival Store", "Persists raw streams, node CSVs<br>&amp; SiK logs for auditability")
    t4_c = sub_block(t4, 502, 42, 212, 82, "QoS Analytics &amp; Export UI", "Live link health, RSSI–PDR<br>correlation &amp; IEEE plot export")
    b.add_edge(t4_a, t4_b, parent=t4, stroke_width=1.2)
    b.add_edge(t4_b, t4_c, parent=t4, stroke_width=1.2)

    # Inter-tier links
    b.add_edge(
        t1,
        t2,
        label="<b>Hop 1:</b> IEEE 802.11 b/g/n (2.4 GHz) · UDP/IPv4 · 603–664 B JSON (631–692 B UDP/IP)",
        exit_xy=(0.5, 1),
        entry_xy=(0.5, 0),
        stroke_width=1.4,
        font_size=11.5,
    )
    b.add_edge(
        t2,
        t3,
        label="<b>Hop 2:</b> 433 MHz FHSS/GFSK SiK Radio · 64 kbps · 593–696 B Frame (5–6 chunks @ 120 B)",
        exit_xy=(0.5, 1),
        entry_xy=(0.5, 0),
        stroke_width=2.3,
        font_size=11.5,
    )
    b.add_edge(
        t3,
        t4,
        label="<b>Diagnostic Tap:</b> Single-Port USB-UART (115.2 kbps) — Connected to UGV-01 <b>or</b> UAV-01",
        exit_xy=(0.5, 1),
        entry_xy=(0.5, 0),
        dashed=True,
        color=PALETTE["ink_secondary"],
        stroke_width=1.4,
        font_size=11.5,
    )

    return b.to_xml()


# ==============================================================================
# FIGURE 3.3 — DISTILLED OPERATIONAL FLOWCHART (760 x 960 px -> A4 portrait)
# ==============================================================================
def build_fig3_3() -> str:
    b = DiagramBuilder(page_w=760, page_h=1005)

    def stage_band(y: float, h: float, title: str, icons: list[str], dashed: bool = False) -> str:
        dash_str = "dashed=1;dashPattern=5 4;" if dashed else ""
        s_id = b.add_vertex(
            16,
            y,
            728,
            h,
            value="",
            style=f"rounded=0;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth=1.2;{dash_str}",
        )
        b.add_vertex(
            0,
            0,
            728,
            28,
            value="",
            style=f"rounded=0;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink']};strokeWidth=1;{dash_str}",
            parent=s_id,
        )
        ix = 8
        for ik in icons:
            b.add_icon(ix, 4, 20, ik, parent=s_id)
            ix += 24
        b.add_vertex(
            ix + 4,
            2,
            728 - ix - 12,
            24,
            value=f'<span style="font-family:{FONT_SANS};font-size:13px;font-weight:700;color:{PALETTE["ink"]};">{title}</span>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
            parent=s_id,
        )
        return s_id

    def fc_term(x: float, y: float, w: float, h: float, text: str) -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{PALETTE["ink"]};">{text}</span>',
            style=f"ellipse;whiteSpace=wrap;html=1;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink']};strokeWidth=1.3;",
        )

    def fc_proc(x: float, y: float, w: float, h: float, text: str) -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<div style="font-family:{FONT_SANS};font-size:12px;line-height:1.3;color:{PALETTE["ink"]};">{text}</div>',
            style=f"rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth=1.2;",
        )

    def fc_dec(x: float, y: float, w: float, h: float, text: str) -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{PALETTE["ink"]};">{text}</span>',
            style=f"rhombus;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth=1.3;",
        )

    def fc_db(x: float, y: float, w: float, h: float, text: str) -> str:
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=f'<div style="font-family:{FONT_SANS};font-size:12px;line-height:1.25;color:{PALETTE["ink"]};">{text}</div>',
            style=f"shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=10;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink']};strokeWidth=1.2;",
        )

    # Background stage frames with generous 42-46 px white inter-stage gaps
    stage_band(14, 240, "Stage I · WSN Sensor Acquisition &amp; Wi-Fi UDP Transmission (1 Hz)", ["node_1", "node_2", "node_3"])
    stage_band(296, 294, "Stage II · UGV-01 Buffering, MicroSD Logging &amp; Paced 433 MHz Relay", ["ugv"])
    stage_band(638, 352, "Stage III · UAV-01 Verification (RX-Only) &amp; SANCHAR QoS Evaluation", ["uav", "sanchar"], dashed=True)

    # --- Stage I Nodes ---
    s1_start = fc_term(32, 62, 74, 46, "START")
    s1_init = fc_proc(128, 54, 140, 62, "<b>Init Wi-Fi STA</b><br>Static IP (.11–.13)<br>&amp; UDP Socket")
    s1_chk = fc_dec(318, 48, 120, 74, "Wi-Fi\nConnected?")
    s1_wait = fc_proc(298, 158, 160, 56, "<b>Reconnect Backoff</b><br>Wait 5 s &amp; retry")
    s1_samp = fc_proc(488, 52, 236, 66, "<b>Acquire Sensors &amp; Format JSON</b><br>Edge decision + seq + RSSI<br>(603–664 B payload)")
    s1_tx = fc_proc(488, 154, 236, 60, "<b>Transmit UDP Packet (1 Hz)</b><br>Send to 192.168.11.1:5005")

    b.add_edge(s1_start, s1_init, stroke_width=1.2)
    b.add_edge(s1_init, s1_chk, stroke_width=1.2)
    b.add_edge(s1_chk, s1_wait, label="No", stroke_width=1.2, font_size=11.5)
    b.add_edge(s1_wait, s1_chk, label="Retry", exit_xy=(0, 0.5), entry_xy=(0, 0.78), waypoints=[(288, 186), (288, 102)], stroke_width=1.2, font_size=11.5)
    b.add_edge(s1_chk, s1_samp, label="Yes", stroke_width=1.2, font_size=11.5)
    b.add_edge(s1_samp, s1_tx, stroke_width=1.2)

    # --- Stage II UGV-01 ---
    s2_rx = fc_proc(468, 338, 256, 66, "<b>Receive UDP &amp; Update RAM</b><br>Update Hop 1 QoS, Zone state,<br>and latest per-node buffer")
    s2_sd = fc_db(48, 334, 176, 74, "<b>MicroSD Storage</b><br>Async SPI Write")
    s2_tmr = fc_dec(516, 434, 160, 74, "Relay Interval\n>= 700 ms?")
    s2_frm = fc_proc(240, 440, 212, 62, "<b>Build Relay / Heartbeat</b><br>Wrap IEEE 802.3 CRC-32<br>(593–696 B wire frame)")
    s2_sik = fc_proc(206, 520, 280, 56, "<b>Transmit Paced UART Chunks</b><br>Drain 120 B / 65 ms → 433 MHz SiK")

    b.add_edge(s1_tx, s2_rx, label="Hop 1 (Wi-Fi)", exit_xy=(0.5, 1), entry_xy=(0.54, 0), stroke_width=1.4, font_size=11.5)
    b.add_edge(s2_rx, s2_sd, label="Async Enqueue", exit_xy=(0, 0.5), entry_xy=(1, 0.5), stroke_width=1.2, font_size=11.5)
    b.add_edge(s2_rx, s2_tmr, stroke_width=1.2)
    b.add_edge(s2_tmr, s2_rx, label="No", exit_xy=(1, 0.5), entry_xy=(1, 0.5), waypoints=[(732, 471), (732, 371)], dashed=True, stroke_width=1.2, font_size=11.5)
    b.add_edge(s2_tmr, s2_frm, label="Yes", exit_xy=(0, 0.5), entry_xy=(1, 0.5), stroke_width=1.2, font_size=11.5)
    b.add_edge(s2_frm, s2_sik, stroke_width=1.2)

    # --- Stage III UAV-01 & SANCHAR ---
    s3_rx = fc_proc(196, 682, 300, 62, "<b>Receive SiK Stream (UAV-01 RX-Only)</b><br>Read UART2 (57.6 kbps), detect @SIK| frame")
    s3_chk = fc_dec(256, 774, 180, 74, "Framing &amp;\nCRC-32 Valid?")
    s3_err = fc_proc(506, 782, 206, 58, "<b>Discard Invalid Frame</b><br>Increment framing / CRC error")
    s3_qos = fc_proc(34, 886, 240, 72, "<b>Compute Hop 2 QoS</b><br>PDR, PLR, Throughput, IAT<br>Link state (OWD N/A)")
    s3_usb = fc_proc(304, 886, 198, 72, "<b>USB-UART Serial Stream</b><br>Emit JSON (115.2 kbps)<br>from UGV or UAV")
    s3_san = fc_db(534, 882, 192, 80, "<b>SANCHAR Tool</b><br>Archive CSV/SQLite<br>&amp; Analyze QoS")

    b.add_edge(s2_sik, s3_rx, label="Hop 2 (433 MHz SiK)", exit_xy=(0.5, 1), entry_xy=(0.5, 0), label_offset=(0, -14), stroke_width=2.3, font_size=11.5)
    b.add_edge(s3_rx, s3_chk, stroke_width=1.2)
    b.add_edge(s3_chk, s3_err, label="No", exit_xy=(1, 0.5), entry_xy=(0, 0.5), stroke_width=1.2, font_size=11.5)
    b.add_edge(s3_err, s3_rx, label="Resync", exit_xy=(0.5, 0), entry_xy=(1, 0.5), waypoints=[(609, 713)], stroke_width=1.2, font_size=11.5)
    b.add_edge(s3_chk, s3_qos, label="Yes", exit_xy=(0, 0.5), entry_xy=(0.5, 0), waypoints=[(154, 811)], stroke_width=1.2, font_size=11.5)
    b.add_edge(s3_qos, s3_usb, stroke_width=1.2)
    b.add_edge(s3_usb, s3_san, dashed=True, stroke_width=1.4)

    return b.to_xml()


# ==============================================================================
# FIGURE 3.4 — PROTOCOL ENCAPSULATION & MEASURED BYTE BUDGET (760 x 960 px)
# ==============================================================================
def build_fig3_4() -> str:
    b = DiagramBuilder(page_w=760, page_h=960)

    def add_section_header(x: float, y: float, w: float, title: str, icons: list[str]) -> None:
        ix = x
        for ik in icons:
            b.add_icon(ix, y + 2, 20, ik)
            ix += 24
        b.add_vertex(
            ix + 4,
            y,
            w - (ix - x) - 4,
            24,
            value=f'<span style="font-family:{FONT_SANS};font-size:13.5px;font-weight:700;color:{PALETTE["ink"]};">{title}</span>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
        )

    def add_seg_bar(x: float, y: float, segs: list[tuple[float, str, str, str]]) -> None:
        cx = x
        for sw, top_lbl, bot_lbl, fill in segs:
            b.add_vertex(
                cx,
                y,
                sw,
                48,
                value=(
                    f'<div style="font-family:{FONT_SANS};text-align:center;">'
                    f'<span style="font-family:{FONT_MONO};font-size:11.5px;font-weight:700;color:{PALETTE["ink"]};">{top_lbl}</span><br>'
                    f'<span style="font-size:11.5px;color:{PALETTE["muted"]};">{bot_lbl}</span>'
                    f"</div>"
                ),
                style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={PALETTE['ink']};strokeWidth=1.2;",
            )
            cx += sw

    def add_booktabs_table(
        x: float,
        y: float,
        col_widths: list[float],
        headers: list[str],
        rows: list[list[str]],
        row_heights: list[float] | None = None,
        mono_cols: set[int] | None = None,
    ) -> float:
        """Render a LaTeX-style IEEE booktabs table (horizontal rules only, no dark fill or vertical grid)."""
        total_w = sum(col_widths)
        mono_cols = mono_cols or set()
        hdr_h = 30

        # Heavy top rule
        b.add_hline(x, y, total_w, thickness=1.8, color=PALETTE["rule_heavy"])

        # Column headers on very light tint
        cx = x
        for cw, htxt in zip(col_widths, headers):
            b.add_vertex(
                cx,
                y + 1,
                cw,
                hdr_h,
                value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{PALETTE["ink"]};">{htxt}</span>',
                style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={PALETTE['tint']};strokeColor=none;align=left;spacingLeft=6;spacingRight=4;",
            )
            cx += cw

        # Midrule under header
        cy = y + hdr_h + 1
        b.add_hline(x, cy, total_w, thickness=1.1, color=PALETTE["rule_heavy"])

        # Data rows
        heights = row_heights or [36] * len(rows)
        for r_idx, (row, rh) in enumerate(zip(rows, heights)):
            bg = "#FFFFFF" if r_idx % 2 == 0 else PALETTE["tint_alt"]
            cx = x
            for c_idx, (cw, cell_txt) in enumerate(zip(col_widths, row)):
                ff = FONT_MONO if c_idx in mono_cols else FONT_SANS
                fw = "700" if c_idx == 0 else "400"
                b.add_vertex(
                    cx,
                    cy + 1,
                    cw,
                    rh,
                    value=f'<div style="font-family:{ff};font-size:11.8px;font-weight:{fw};line-height:1.28;color:{PALETTE["ink"]};">{cell_txt}</div>',
                    style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={bg};strokeColor=none;align=left;spacingLeft=6;spacingRight=4;",
                )
                cx += cw
            cy += rh + 1
            if r_idx < len(rows) - 1:
                b.add_hline(x, cy, total_w, thickness=0.6, color=PALETTE["rule_light"])

        # Heavy bottom rule
        b.add_hline(x, cy, total_w, thickness=1.8, color=PALETTE["rule_heavy"])
        return cy

    # ------------------------------------------------------------------
    # SECTION A: Hop 1 Wi-Fi UDP Packet (Node -> UGV)
    # ------------------------------------------------------------------
    add_section_header(16, 14, 728, "A. Hop 1 Packet Structure (WSN Node → UGV-01, Wi-Fi UDP :5005)", ["node_1", "node_2", "node_3"])
    add_seg_bar(
        16,
        46,
        [
            (130, "802.11 MAC", "2.4 GHz Ch. 6", PALETTE["tint"]),
            (116, "IPv4 (20 B)", ".11–.13 → .1", PALETTE["tint"]),
            (96, "UDP (8 B)", ":421x → :5005", PALETTE["tint"]),
            (386, "UTF-8 JSON v1 Telemetry (603–664 B)", "Unfragmented single datagram at 1 Hz", "#FFFFFF"),
        ],
    )
    b.add_vertex(
        16,
        98,
        728,
        24,
        value=(
            f'<div style="font-family:{FONT_SANS};font-size:11.8px;color:{PALETTE["ink_secondary"]};">'
            '<i>Measured IPv4/UDP size:</i> <b>Node 1</b> 684–692 B · <b>Node 2</b> 631–638 B · <b>Node 3</b> 674–681 B (28 B IPv4+UDP overhead).'
            '</div>'
        ),
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
    )
    end_a = add_booktabs_table(
        16,
        126,
        [152, 286, 290],
        ["Field Group", "JSON Fields", "Protocol Function"],
        [
            ["Identity &amp; Boot", "v, node_id, boot_id", "Protocol v1; isolates reset counters"],
            ["Sequence &amp; Time", "seq, tx_ok/fail, tx_uptime_ms", "Hop 1 PDR/PLR basis (no UTC OWD)"],
            ["Wi-Fi Metrics", "wifi_rssi_dbm, disconnect_count", "STA RSSI for RSSI–PDR correlation"],
            ["Payload &amp; Decision", "data.features, data.decision", "Sensor values &amp; edge alert score"],
        ],
        row_heights=[32, 32, 32, 32],
        mono_cols={1},
    )

    # ------------------------------------------------------------------
    # SECTION B: Hop 2 Wire Frame (UGV -> UAV)
    # ------------------------------------------------------------------
    y_b = end_a + 22
    add_section_header(16, y_b, 728, "B. Hop 2 Wire Frame Structure (UGV-01 → UAV-01, 433 MHz SiK Radio)", ["ugv", "uav"])
    add_seg_bar(
        16,
        y_b + 32,
        [
            (92, "@SIK| (5 B)", "Sentinel", PALETTE["tint"]),
            (118, "CRC32 (8 B)", "IEEE 802.3", PALETTE["tint"]),
            (58, "| (1 B)", "Delim", PALETTE["tint"]),
            (384, "UTF-8 JSON Payload (398–681 B)", "sik_node (578–681 B) or sik_hb (398–455 B)", "#FFFFFF"),
            (76, "\\n (1 B)", "EOL", PALETTE["tint"]),
        ],
    )
    b.add_vertex(
        16,
        y_b + 84,
        728,
        24,
        value=(
            f'<div style="font-family:{FONT_SANS};font-size:11.8px;color:{PALETTE["ink_secondary"]};">'
            '<i>Fixed 15 B framing overhead:</i> Total wire frame <b>593–696 B</b> (node relay) or <b>413–470 B</b> (heartbeat).'
            '</div>'
        ),
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
    )
    end_b = add_booktabs_table(
        16,
        y_b + 112,
        [152, 286, 290],
        ["Frame Section", "JSON Fields", "Protocol Function"],
        [
            ["Relay Header", "type, ugv_boot_id, sik_seq", "Hop 2 sequence &amp; heartbeat tracking"],
            ["Cluster Status", "zone_id, masks, sd_ready, ugv_gps", "Summarizes 3-node &amp; SD health to UAV"],
            ["RF Margin", "sik_rssi, sik_rem_rssi, noise", "15 s radio link RSSI &amp; Noise Floor (dBm)"],
            ["Relayed Node", "node_id, node_pdr_pct, features", "Fresh state &amp; Hop 1 QoS (sik_node only)"],
        ],
        row_heights=[32, 32, 32, 32],
        mono_cols={1},
    )
    b.add_vertex(
        16,
        end_b + 6,
        728,
        36,
        value=(
            f'<div style="font-family:{FONT_SANS};font-size:11.8px;line-height:1.3;color:{PALETTE["ink_secondary"]};">'
            '<i>Pacing Note:</i> To stay within the 512 B SiK radio UART receive buffer without RTS/CTS hardware flow control, '
            'UGV-01 transmits each <i>sik_node</i> frame in 5–6 paced chunks (120 B every 65 ms; minimum 700 ms inter-frame).'
            '</div>'
        ),
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=top;whiteSpace=wrap;",
    )

    # ------------------------------------------------------------------
    # SECTION C: Measured Packet & Frame Byte Budget Summary
    # ------------------------------------------------------------------
    y_c = end_b + 54
    add_section_header(16, y_c, 728, "C. Measured Packet and Frame Byte Budget Summary", ["sanchar"])
    add_booktabs_table(
        16,
        y_c + 30,
        [208, 152, 212, 156],
        ["Link &amp; Message Type", "Header / Overhead", "JSON Payload (Measured)", "Total Wire / IP Size"],
        [
            ["Hop 1 · Node 1 (SHM)", "28 B (IPv4+UDP)", "656–664 B (med. 660 B)", "684–692 B (1 Hz)"],
            ["Hop 1 · Node 2 (STABILITY)", "28 B (IPv4+UDP)", "603–610 B (med. 606 B)", "631–638 B (1 Hz)"],
            ["Hop 1 · Node 3 (VICTIM)", "28 B (IPv4+UDP)", "646–653 B (med. 650 B)", "674–681 B (1 Hz)"],
            ["Hop 2 · Node Relay (sik_node)", "15 B (@SIK|+CRC+\\n)", "578–681 B (med. 629 B)", "593–696 B (paced)"],
            ["Hop 2 · Heartbeat (sik_hb)", "15 B (@SIK|+CRC+\\n)", "398–455 B (med. 405 B)", "413–470 B (idle)"],
            ["USB Tap → SANCHAR Suite", "Prefix + \\n", "TELEMETRY / SYSTEM / UAV JSON", "115.2 kbps USB"],
        ],
        row_heights=[32, 32, 32, 32, 32, 32],
        mono_cols={1, 2, 3},
    )

    return b.to_xml()


# ==============================================================================
# FIGURE 3.5 — PACKET COLLISION MITIGATION & CHUNKED TX PACING (760 x 765 px)
# ==============================================================================
def build_fig3_5() -> str:
    b = DiagramBuilder(page_w=760, page_h=765)

    def layer_frame(y: float, h: float, title: str, icons: list[str], dashed: bool = False) -> str:
        dash_str = "dashed=1;dashPattern=5 4;" if dashed else ""
        lid = b.add_vertex(
            16,
            y,
            728,
            h,
            value="",
            style=f"rounded=0;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth=1.3;{dash_str}",
        )
        b.add_vertex(
            0,
            0,
            728,
            28,
            value="",
            style=f"rounded=0;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink']};strokeWidth=1;{dash_str}",
            parent=lid,
        )
        ix = 8
        for ik in icons:
            b.add_icon(ix, 4, 20, ik, parent=lid)
            ix += 24
        b.add_vertex(
            ix + 4,
            2,
            728 - ix - 12,
            24,
            value=f'<span style="font-family:{FONT_SANS};font-size:13px;font-weight:700;color:{PALETTE["ink"]};">{title}</span>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
            parent=lid,
        )
        return lid

    def proc_box(x: float, y: float, w: float, h: float, title: str, lines: list[str], tint: str = "#FFFFFF") -> str:
        body = "<br>".join(lines)
        val = (
            f'<div style="font-family:{FONT_SANS};text-align:left;">'
            f'<span style="font-size:12.5px;font-weight:700;color:{PALETTE["ink"]};">{title}</span><br>'
            f'<span style="font-size:11.8px;line-height:1.35;color:{PALETTE["ink_secondary"]};">{body}</span>'
            f"</div>"
        )
        return b.add_vertex(
            x,
            y,
            w,
            h,
            value=val,
            style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={tint};strokeColor={PALETTE['ink']};strokeWidth=1.1;align=left;spacingLeft=8;spacingRight=6;",
        )

    # --- Layer 1: Hop 1 Contention & Sliding-Window Sequence Tracking ---
    layer_frame(14, 206, "Layer 1 · Hop 1 Contention Avoidance &amp; Sliding-Window Tracking (WSN → UGV-01)", ["node_1", "node_2", "node_3", "ugv"])
    l1_a = proc_box(28, 52, 202, 92, "Concurrent WSN Nodes", ["3 nodes (N1–N3) transmit", "asynchronously at 1 Hz", "via UDP (:4210–4212 → :5005)"])
    l1_b = proc_box(268, 52, 210, 92, "IEEE 802.11 CSMA/CA", ["Physical carrier sense &amp;", "random backoff on Ch. 6", "avoids simultaneous RF TX"])
    l1_c = proc_box(516, 52, 214, 92, "32-Bit Sliding Window", ["Isolated per (node_id, boot_id)", "Tracks 32-seq bitmask &amp;", "rejects stale duplicates"])
    b.add_edge(l1_a, l1_b, stroke_width=1.2)
    b.add_edge(l1_b, l1_c, stroke_width=1.2)

    b.add_vertex(
        28,
        156,
        702,
        50,
        value=(
            f'<div style="font-family:{FONT_SANS};font-size:11.8px;line-height:1.35;color:{PALETTE["ink"]};">'
            '<b>Sequence Classification Rule:</b> Packets classified as <span style="font-family:' + FONT_MONO + ';">FIRST / IN_ORDER / OUT_OF_ORDER_NEW</span> '
            'update the RAM buffer; <span style="font-family:' + FONT_MONO + ';">DUPLICATE</span> and <span style="font-family:' + FONT_MONO + ';">OUTSIDE_WINDOW</span> '
            'increment QoS counters only and never overwrite newer telemetry.'
            '</div>'
        ),
        style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink_secondary']};strokeWidth=1;align=left;spacingLeft=8;spacingRight=8;",
    )

    # --- Layer 2: Decoupled Buffering & Blocking Isolation inside UGV ---
    layer_frame(244, 166, "Layer 2 · Decoupled Buffering &amp; Blocking Isolation Inside UGV-01", ["ugv"])
    l2_b = proc_box(28, 284, 212, 112, "Async MicroSD Queue", ["FreeRTOS SPI writer task", "Decouples slow SD writes", "Prevents head-of-line blocking"])
    l2_a = proc_box(274, 284, 212, 112, "Latest-State RAM Buffer", ["3 dedicated slots (N1–N3)", "Retains freshest state_version", "AVAILABLE &lt;3 s / STALE ≥3 s"])
    l2_c = proc_box(520, 284, 210, 112, "Round-Robin Scheduler", ["Polls 1 node slot per turn", "Min 700 ms inter-frame", "Heartbeat: 2 s idle / 5 s forced"])
    b.add_edge(l2_a, l2_b, dashed=True, stroke_width=1.2)
    b.add_edge(l2_a, l2_c, stroke_width=1.3)

    b.add_edge(l1_c, l2_a, exit_xy=(0.5, 1), entry_xy=(0.5, 0), waypoints=[(623, 228), (380, 228)], stroke_width=1.3)

    # --- Layer 3: Hop 2 Paced Chunked TX & 20-Channel FHSS ---
    layer_frame(444, 306, "Layer 3 · Hop 2 Chunked UART Pacing (512 B Buffer Protection) &amp; 20-Channel FHSS", ["ugv", "uav"])
    b.add_vertex(
        28,
        476,
        660,
        24,
        value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{PALETTE["ink"]};">Non-Blocking Paced TX Timeline (593–696 B Frame Split Below 512 B Radio Buffer):</span>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
    )
    chunk_xs = [28, 148, 268, 388, 508, 628]
    chunk_lbls = [
        ("Chunk 1", "120 B · t=0 ms"),
        ("Chunk 2", "120 B · 65 ms"),
        ("Chunk 3", "120 B · 130 ms"),
        ("Chunk 4", "120 B · 195 ms"),
        ("Chunk 5", "120 B · 260 ms"),
        ("Chunk 6", "≤96 B · 325 ms"),
    ]
    chunk_ids = []
    for cx, (ct, cs) in zip(chunk_xs, chunk_lbls):
        cid = b.add_vertex(
            cx,
            510,
            102,
            48,
            value=(
                f'<div style="font-family:{FONT_SANS};text-align:center;">'
                f'<span style="font-size:12px;font-weight:700;color:{PALETTE["ink"]};">{ct}</span><br>'
                f'<span style="font-family:{FONT_MONO};font-size:11px;color:{PALETTE["muted"]};">{cs}</span>'
                f"</div>"
            ),
            style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink']};strokeWidth=1.1;",
        )
        chunk_ids.append(cid)
    for i in range(len(chunk_ids) - 1):
        b.add_edge(chunk_ids[i], chunk_ids[i + 1], stroke_width=1.2)

    b.add_edge(l2_c, chunk_ids[0], label="Hop 2 Drain (≥700 ms guard)", exit_xy=(0.75, 1), entry_xy=(0.5, 0), waypoints=[(677, 426), (710, 426), (710, 498), (79, 498)], stroke_width=2.0, font_size=11.5)

    b.add_vertex(
        28,
        562,
        702,
        24,
        value=f'<div style="font-family:{FONT_SANS};font-size:11.8px;color:{PALETTE["ink_secondary"]};"><i>Total drain ≈ 325 ms via UART1 (57.6 kbps); next frame deferred until ≥ 700 ms from previous transmission start.</i></div>',
        style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;",
    )

    l3_a = proc_box(
        28,
        594,
        340,
        140,
        "Holybro SiK 433 MHz FHSS Link",
        [
            "Band: 433.050–434.800 MHz (20 channels)",
            "Spacing: 79.55 kHz (&gt; 76.8 kHz GFSK BW)",
            "Air rate: 64 kbps · TX power: 20 dBm",
            "ECC=1 · OpResend=1 · NETID=80 · 15 s ATI7 poll",
        ],
    )
    l3_b = proc_box(
        396,
        594,
        334,
        140,
        "UAV-01 Streaming RX &amp; Validation",
        [
            "UART2 RX (57.6 kbps, 4 KB buffer)",
            "Wi-Fi &amp; Bluetooth disabled (RX-only endpoint)",
            "Verifies @SIK| sentinel &amp; IEEE 802.3 CRC-32",
            "Discards &amp; resyncs on framing/CRC error",
        ],
    )
    b.add_edge(l3_a, l3_b, label="RF", stroke_width=2.2, font_size=11.5)

    return b.to_xml()


# ==============================================================================
# FIGURE 3.6 — RESEARCH METHODOLOGY (3.2.2) (760 x 540 px -> A4 portrait)
# ==============================================================================
def build_fig3_6() -> str:
    b = DiagramBuilder(page_w=760, page_h=540)

    def step_card(x: float, y: float, w: float, h: float, title: str, lines: list[str], tint: str = PALETTE["tint"]) -> str:
        box = b.add_vertex(
            x,
            y,
            w,
            h,
            value="",
            style=f"rounded=0;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth=1.3;",
        )
        b.add_vertex(
            0,
            0,
            w,
            28,
            value=f'<span style="font-family:{FONT_SANS};font-size:12.5px;font-weight:700;color:{PALETTE["ink"]};">{title}</span>',
            style=f"rounded=0;html=1;fillColor={tint};strokeColor={PALETTE['ink']};strokeWidth=1;align=left;spacingLeft=8;",
            parent=box,
        )
        body = "<br>".join(lines)
        b.add_vertex(
            8,
            34,
            w - 16,
            h - 40,
            value=f'<div style="font-family:{FONT_SANS};font-size:11.8px;line-height:1.35;color:{PALETTE["ink"]};">{body}</div>',
            style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=top;whiteSpace=wrap;",
            parent=box,
        )
        return box

    # Row 1: Stages 1 -> 2 -> 3
    s1 = step_card(16, 36, 214, 136, "1. Problem &amp; Scope", ["• Disaster multi-hop link gap", "• WSN → UGV → UAV (RX-only)", "  &amp; local SANCHAR boundary", "• Determine QoS metrics"])
    s2 = step_card(268, 36, 214, 136, "2. System &amp; RF Design", ["• Hop 1: 2.4 GHz Wi-Fi UDP", "• Hop 2: 433 MHz SiK 20-ch", "• CRC-32 framing &amp;", "  120 B/65 ms TX pacing"])
    s3 = step_card(520, 36, 214, 136, "3. Implementation", ["• Incremental WSN, UGV &amp;", "  UAV-01 firmware build", "• Local SANCHAR capture,", "  CSV/SQLite &amp; plot engine"])

    # Row 2 (serpentine right-to-left): Stages 4 -> 5 -> 6
    s4 = step_card(520, 216, 214, 136, "4. Data Acquisition", ["• Bench &amp; outdoor range runs", "• Single USB-UART (115.2 kbps)", "• Record raw spool, node", "  CSVs, SiK &amp; MicroSD logs"])
    s5 = step_card(268, 216, 214, 136, "5. QoS Processing", ["• Per-boot PDR, PLR, Thr.,", "  IAT &amp; RF RSSI/Noise/SNR", "• Wi-Fi RSSI–PDR correlation", "• Firmware vs. logger audit"])
    s6 = step_card(16, 216, 214, 136, "6. System Validation", ["• Functional black-box tests", "• CRC-32 &amp; buffer boundary", "• MicroSD (0 queue drops)", "• Link-state transition audit"])

    b.add_edge(s1, s2, stroke_width=1.4)
    b.add_edge(s2, s3, stroke_width=1.4)
    b.add_edge(s3, s4, exit_xy=(0.5, 1), entry_xy=(0.5, 0), stroke_width=1.4)
    b.add_edge(s4, s5, stroke_width=1.4)
    b.add_edge(s5, s6, stroke_width=1.4)

    # Validation decision & completion / iteration loop
    dec = b.add_vertex(
        48,
        402,
        150,
        74,
        value=f'<span style="font-family:{FONT_SANS};font-size:12px;font-weight:700;color:{PALETTE["ink"]};">Criteria\nMet?</span>',
        style=f"rhombus;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor={PALETTE['ink']};strokeWidth=1.3;",
    )
    end_box = b.add_vertex(
        268,
        408,
        466,
        62,
        value=(
            f'<div style="font-family:{FONT_SANS};text-align:center;">'
            f'<span style="font-size:12.5px;font-weight:700;color:{PALETTE["ink"]};">Experimental Results &amp; Evaluation (BAB 4)</span><br>'
            f'<span style="font-size:11.8px;color:{PALETTE["ink_secondary"]};">Compile validated datasets, statistical correlation &amp; publication plots</span>'
            f"</div>"
        ),
        style=f"rounded=0;whiteSpace=wrap;html=1;fillColor={PALETTE['tint']};strokeColor={PALETTE['ink']};strokeWidth=1.3;",
    )
    b.add_edge(s6, dec, stroke_width=1.4)
    b.add_edge(dec, end_box, label="Yes", exit_xy=(1, 0.5), entry_xy=(0, 0.5), stroke_width=1.4, font_size=11.5)
    b.add_edge(
        dec,
        s2,
        label="No (Refine RF / Pacing)",
        exit_xy=(0.5, 1),
        entry_xy=(0.5, 0),
        waypoints=[(123, 504), (748, 504), (748, 12), (375, 12)],
        dashed=True,
        color=PALETTE["ink_secondary"],
        stroke_width=1.3,
        font_size=11.5,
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
        "10",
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
        ("fig3-5-collision-mitigation-pacing", build_fig3_5),
        ("fig3-6-research-methodology", build_fig3_6),
    ]

    for slug, builder in specs:
        drawio_path = ROOT / f"{slug}.drawio"
        drawio_path.write_text(builder(), encoding="utf-8")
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

        print(
            f"  OK: {drawio_path.name} ({drawio_path.stat().st_size} B), "
            f"PNG ({png_path.stat().st_size} B), PDF ({pdf_path.stat().st_size} B)"
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
