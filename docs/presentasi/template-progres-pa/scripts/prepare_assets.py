#!/usr/bin/env python3
"""Prepare 100% local, offline presentation assets for PENS progress/defense template.

Copies SANCHAR self-hosted .woff2 fonts (without copying any SANCHAR logo),
cleans the PENS colored logo background to transparent RGBA PNG, and converts
selected Bab 3/4 vector PDF figures to crisp 240 DPI PNGs.
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[4]
OUT_DIR = Path(__file__).resolve().parents[1]
ASSETS_DIR = OUT_DIR / "assets"
FONTS_OUT = ASSETS_DIR / "fonts"
FIGS_OUT = ASSETS_DIR / "figures"

FONTS_SRC = REPO_ROOT / "dashboard" / "frontend" / "fonts"
PENS_LOGO_SRC = REPO_ROOT / "docs" / "laporan" / "typst" / "final-report" / "assets" / "pens_logo.jpg"
FIGS_SRC = REPO_ROOT / "docs" / "laporan" / "typst" / "progress-report" / "figures"

FONT_FILES = [
    "inter-var.woff2",
    "jetbrains-mono-var.woff2",
    "montserrat-var.woff2",
]

PNG_COPY_FIGURES = [
    "fig3-1-topologi-full.png",
    "fig3-sanchar-topology.png",
    "fig3-sanchar-map.png",
]

PDF_TO_PNG_FIGURES = {
    "fig3-2-system-block-diagram.drawio.pdf": "fig3-2-system-block-diagram.png",
    "fig3-5-collision-mitigation-pacing.drawio.pdf": "fig3-5-collision-mitigation-pacing.png",
    "fig4-1-scenario-e1-cluster.drawio.pdf": "fig4-1-scenario-e1-cluster.png",
    "fig4-2-scenario-e2-ugv-mobility.drawio.pdf": "fig4-2-scenario-e2-ugv-mobility.png",
    "fig4-3-scenario-e3-ugv-uav-range.drawio.pdf": "fig4-3-scenario-e3-ugv-uav-range.png",
    "fig4-5-e1-hop1-pdr-throughput.pdf": "fig4-5-e1-hop1-pdr-throughput.png",
    "fig4-6-e2-ugv-mobility-zones.pdf": "fig4-6-e2-ugv-mobility-zones.png",
    "fig4-7-e3-hop2-distance-qos.pdf": "fig4-7-e3-hop2-distance-qos.png",
    "fig4-8-cross-session-rssi-pdr.pdf": "fig4-8-cross-session-rssi-pdr.png",
}

PDFTOPPM_FALLBACK = Path(r"C:\Users\aryqn\AppData\Local\Programs\MiKTeX\miktex\bin\x64\pdftoppm.exe")


def find_pdftoppm() -> str:
    found = shutil.which("pdftoppm")
    if found:
        return found
    if PDFTOPPM_FALLBACK.exists():
        return str(PDFTOPPM_FALLBACK)
    raise FileNotFoundError("pdftoppm not found on PATH or MiKTeX fallback location")


def copy_fonts() -> None:
    FONTS_OUT.mkdir(parents=True, exist_ok=True)
    for name in FONT_FILES:
        src = FONTS_SRC / name
        if not src.exists():
            raise FileNotFoundError(f"Missing font: {src}")
        shutil.copy2(src, FONTS_OUT / name)
        print(f"[font] {name} ({src.stat().st_size:,} B)")


def make_pens_logo_png() -> None:
    if not PENS_LOGO_SRC.exists():
        raise FileNotFoundError(f"Missing PENS logo: {PENS_LOGO_SRC}")
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(PENS_LOGO_SRC).convert("RGBA")
    w, h = img.size
    pixels = img.load()

    # Smooth color-distance alpha matting for low-saturation near-white pixels
    # with un-premultiplied RGB recovery to eliminate white halos on edges.
    for y in range(h):
        for x in range(w):
            r, g, b, _ = pixels[x, y]
            mx = max(r, g, b)
            mn = min(r, g, b)
            sat = mx - mn
            if sat < 28 and mn > 210:
                if mn >= 248:
                    pixels[x, y] = (0, 0, 0, 0)
                else:
                    t = (248.0 - mn) / (248.0 - 210.0)
                    # Blend opacity smoothly with saturation protection
                    sat_factor = min(1.0, sat / 28.0)
                    alpha_f = max(t, sat_factor * 0.65)
                    alpha_f = max(0.0, min(1.0, alpha_f))
                    if alpha_f <= 0.02:
                        pixels[x, y] = (0, 0, 0, 0)
                    else:
                        # Recover foreground color against white background
                        fr = (r - 255.0 * (1.0 - alpha_f)) / alpha_f
                        fg = (g - 255.0 * (1.0 - alpha_f)) / alpha_f
                        fb = (b - 255.0 * (1.0 - alpha_f)) / alpha_f
                        pixels[x, y] = (
                            max(0, min(255, int(round(fr)))),
                            max(0, min(255, int(round(fg)))),
                            max(0, min(255, int(round(fb)))),
                            max(0, min(255, int(round(alpha_f * 255.0)))),
                        )

    bbox = img.getbbox()
    if bbox:
        img = img.crop(bbox)

    # Add 6px transparent padding
    pad = 6
    padded = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
    padded.paste(img, (pad, pad))

    # Upscale 2x for crisp HiDPI rendering
    upscaled = padded.resize((padded.width * 2, padded.height * 2), Image.Resampling.LANCZOS)
    out_path = ASSETS_DIR / "logo-pens.png"
    upscaled.save(out_path, "PNG", optimize=True)
    print(f"[logo] logo-pens.png ({upscaled.width}x{upscaled.height}, {out_path.stat().st_size:,} B)")


def crop_white_margins(png_path: Path, border: int = 14) -> tuple[int, int]:
    img = Image.open(png_path).convert("RGB")
    # Build mask of non-white pixels (threshold slightly below 255 for AA tolerance)
    gray = img.convert("L")
    mask = gray.point(lambda p: 255 if p < 248 else 0)
    bbox = mask.getbbox()
    if bbox:
        x0 = max(0, bbox[0] - border)
        y0 = max(0, bbox[1] - border)
        x1 = min(img.width, bbox[2] + border)
        y1 = min(img.height, bbox[3] + border)
        img = img.crop((x0, y0, x1, y1))
    # Cap ultra-large images softly if needed while keeping high sharpness (>1900px)
    if img.width > 2400:
        scale = 2400.0 / img.width
        img = img.resize((2400, int(round(img.height * scale))), Image.Resampling.LANCZOS)
    img.save(png_path, "PNG", optimize=True)
    return img.size


def prepare_figures(pdftoppm: str) -> None:
    FIGS_OUT.mkdir(parents=True, exist_ok=True)
    for name in PNG_COPY_FIGURES:
        src = FIGS_SRC / name
        if not src.exists():
            raise FileNotFoundError(f"Missing PNG figure: {src}")
        dst = FIGS_OUT / name
        shutil.copy2(src, dst)
        with Image.open(dst) as im:
            print(f"[fig-copy] {name} ({im.width}x{im.height}, {dst.stat().st_size:,} B)")

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for src_name, dst_name in PDF_TO_PNG_FIGURES.items():
            src = FIGS_SRC / src_name
            if not src.exists():
                raise FileNotFoundError(f"Missing PDF figure: {src}")
            stem = tmp_dir / Path(dst_name).stem
            subprocess.run(
                [pdftoppm, "-png", "-r", "240", "-singlefile", str(src), str(stem)],
                check=True,
                capture_output=True,
                text=True,
            )
            rendered = stem.with_suffix(".png")
            dst = FIGS_OUT / dst_name
            shutil.move(str(rendered), str(dst))
            w, h = crop_white_margins(dst, border=14)
            print(f"[fig-pdf] {dst_name} ({w}x{h}, {dst.stat().st_size:,} B)")


def main() -> None:
    pdftoppm = find_pdftoppm()
    copy_fonts()
    make_pens_logo_png()
    prepare_figures(pdftoppm)
    print("All assets prepared successfully.")


if __name__ == "__main__":
    main()
