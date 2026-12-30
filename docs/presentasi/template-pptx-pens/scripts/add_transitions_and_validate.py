#!/usr/bin/env python3
"""Inject fast native slide-to-slide OOXML transitions ONLY (zero <p:timing> /
zero per-bullet click animations) and validate all 3 generated PPTX templates.
"""

from __future__ import annotations

import re
import shutil
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parents[1]

# Expected slide counts + fade indices (1-based) for Cover/Section/Conclusion/Ref/Appendix
DECK_SPECS = {
    "Template_Sidang_Progres_PA_PENS.pptx": {
        "slides": 16,
        "fade_slides": {1, 13, 14, 15, 16},
    },
    "Template_Bimbingan_Progres_PA_PENS.pptx": {
        "slides": 7,
        "fade_slides": {1, 7},
    },
    "Katalog_Layout_Template_PA_PENS.pptx": {
        "slides": 10,
        "fade_slides": {1, 2, 10},
    },
}

P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

TRANSITION_FADE = '<p:transition spd="med" advClick="1"><p:fade/></p:transition>'
TRANSITION_PUSH = '<p:transition spd="fast" advClick="1"><p:push dir="l"/></p:transition>'


def sanitize_and_inject(xml_text: str, use_fade: bool | None) -> str:
    # Strip <a:ea> and <a:cs> font hints so Windows Office 16 never falls back to
    # CJK MicrosoftJhengHei (which duplicates wrapped line-end words & squishes kerning).
    xml_text = re.sub(r"<a:ea\b[^>]*/\s*>", "", xml_text)
    xml_text = re.sub(r"<a:cs\b[^>]*/\s*>", "", xml_text)

    if use_fade is None:
        return xml_text

    # Remove any existing <p:transition ...>...</p:transition> or <p:timing>...</p:timing>
    xml_text = re.sub(r"<p:transition\b[^>]*>.*?</p:transition>", "", xml_text, flags=re.S)
    xml_text = re.sub(r"<p:transition\b[^>]*/\s*>", "", xml_text)
    xml_text = re.sub(r"<p:timing\b[^>]*>.*?</p:timing>", "", xml_text, flags=re.S)

    snippet = TRANSITION_FADE if use_fade else TRANSITION_PUSH

    # ECMA-376 strict order inside <p:sld>: cSld, clrMapOvr?, transition?, timing?, extLst?
    if "</p:clrMapOvr>" in xml_text:
        return xml_text.replace("</p:clrMapOvr>", f"</p:clrMapOvr>{snippet}", 1)
    if re.search(r"<p:clrMapOvr\b[^>]*/\s*>", xml_text):
        return re.sub(r"(<p:clrMapOvr\b[^>]*/\s*>)", rf"\1{snippet}", xml_text, count=1)
    if "<p:extLst" in xml_text:
        return xml_text.replace("<p:extLst", f"{snippet}<p:extLst", 1)
    return xml_text.replace("</p:sld>", f"{snippet}</p:sld>", 1)


def process_pptx(pptx_path: Path, spec: dict) -> None:
    if not pptx_path.exists():
        raise FileNotFoundError(f"Missing PPTX: {pptx_path}")

    with tempfile.NamedTemporaryFile(suffix=".pptx", delete=False) as tmp:
        tmp_path = Path(tmp.name)

    slide_count = 0
    notes_count = 0
    media_names: list[str] = []
    bad_word_hits: list[str] = []

    try:
        with zipfile.ZipFile(pptx_path, "r") as zin, zipfile.ZipFile(
            tmp_path, "w", compression=zipfile.ZIP_DEFLATED
        ) as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)
                m = re.fullmatch(r"ppt/slides/slide(\d+)\.xml", item.filename)
                if m:
                    s_num = int(m.group(1))
                    slide_count += 1
                    txt = data.decode("utf-8")
                    txt = sanitize_and_inject(txt, s_num in spec["fade_slides"])
                    # Validate well-formed XML
                    root = ET.fromstring(txt)
                    # Assert <a:ea>/<a:cs> stripped
                    if re.search(r"<a:(?:ea|cs)\b", txt):
                        raise AssertionError(f"{pptx_path.name} {item.filename}: residual <a:ea>/<a:cs> tag!")
                    # Check forbidden word in text nodes only
                    all_text = " ".join(el.text or "" for el in root.iter(f"{{{A_NS}}}t"))
                    if re.search(r"goodput", all_text, re.I):
                        bad_word_hits.append(item.filename)
                    # Assert <p:transition> exists and <p:timing> does NOT exist
                    if root.find(f"{{{P_NS}}}transition") is None:
                        raise AssertionError(f"{pptx_path.name} {item.filename}: missing <p:transition>")
                    if root.find(f"{{{P_NS}}}timing") is not None:
                        raise AssertionError(f"{pptx_path.name} {item.filename}: unexpected <p:timing> animation!")
                    data = txt.encode("utf-8")
                elif re.fullmatch(r"ppt/notesSlides/notesSlide\d+\.xml", item.filename):
                    notes_count += 1
                    txt = data.decode("utf-8")
                    txt = sanitize_and_inject(txt, None)
                    root = ET.fromstring(txt)
                    all_text = " ".join(el.text or "" for el in root.iter(f"{{{A_NS}}}t"))
                    if re.search(r"goodput", all_text, re.I):
                        bad_word_hits.append(item.filename)
                    data = txt.encode("utf-8")
                elif item.filename.startswith("ppt/media/"):
                    media_names.append(item.filename)
                zout.writestr(item, data)

        shutil.move(str(tmp_path), str(pptx_path))
    finally:
        if tmp_path.exists():
            tmp_path.unlink()

    assert slide_count == spec["slides"], f"{pptx_path.name}: expected {spec['slides']} slides, got {slide_count}"
    assert notes_count == spec["slides"], f"{pptx_path.name}: expected {spec['slides']} notes slides, got {notes_count}"
    assert not bad_word_hits, f"{pptx_path.name}: forbidden word found in {bad_word_hits}"
    assert len(media_names) >= 1, f"{pptx_path.name}: missing embedded media (PENS logo)"

    # Ensure no SANCHAR logo image accidentally bundled
    for mn in media_names:
        if re.search(r"sanchar.*logo|logo.*sanchar|logo&typo|geometric", mn, re.I):
            raise AssertionError(f"{pptx_path.name}: unexpected SANCHAR logo media {mn}")

    print(
        f"[OK] {pptx_path.name}: {slide_count} slides, {notes_count} notes, "
        f"{len(media_names)} media, transitions=OK, timing=0, goodput=0"
    )


def main() -> None:
    for name, spec in DECK_SPECS.items():
        process_pptx(OUT_DIR / name, spec)
    print("All PPTX transitions injected and OOXML checks passed.")


if __name__ == "__main__":
    main()
