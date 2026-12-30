#!/usr/bin/env python3
"""Post-process and validate all 3 generated PPTX templates:
1. Strip <a:ea> / <a:cs> font hints so Windows Office 16 never falls back to CJK
   MicrosoftJhengHei (prevents duplicated line-end words & squished kerning).
2. Clean navbar hyperlink underline styling (u="sng" -> u="none") so clickable
   top navbar links never turn underlined Office-blue.
3. Patch ppt/theme/theme1.xml fontScheme (Calibri -> Inter) and hyperlink
   colors (hlink -> #141413, folHlink -> #5C5A55).
4. Inject fast native slide-to-slide OOXML transitions ONLY (zero <p:timing> /
   zero per-bullet click animations).
5. Assert every slide 1..N has clickable ppaction://hlinksldjump links covering
   ALL target slides 1..N, zero u="sng", theme=Inter, and zero "goodput".
"""

from __future__ import annotations

import re
import shutil
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import os
OUT_DIR = Path(os.environ["PPTX_OUT_DIR"]).resolve() if os.environ.get("PPTX_OUT_DIR") else Path(__file__).resolve().parents[1]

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
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"

TRANSITION_FADE = '<p:transition spd="med" advClick="1"><p:fade/></p:transition>'
TRANSITION_PUSH = '<p:transition spd="fast" advClick="1"><p:push dir="l"/></p:transition>'


def patch_theme_xml(xml_text: str) -> str:
    # Replace Calibri / Calibri Light Latin font declarations with Inter
    xml_text = re.sub(
        r'(<a:latin\s+typeface=")Calibri(?: Light)?(")',
        r"\1Inter\2",
        xml_text,
    )
    # Override Office default blue/purple hyperlink colors with SANCHAR ink/muted
    xml_text = re.sub(
        r"(<a:hlink>).*?(</a:hlink>)",
        r'\1<a:srgbClr val="141413"/>\2',
        xml_text,
        flags=re.S,
    )
    xml_text = re.sub(
        r"(<a:folHlink>).*?(</a:folHlink>)",
        r'\1<a:srgbClr val="5C5A55"/>\2',
        xml_text,
        flags=re.S,
    )
    return xml_text


def sanitize_and_inject(xml_text: str, use_fade: bool | None) -> str:
    # Strip <a:ea> and <a:cs> font hints so Windows Office 16 never falls back to CJK
    xml_text = re.sub(r"<a:ea\b[^>]*/\s*>", "", xml_text)
    xml_text = re.sub(r"<a:cs\b[^>]*/\s*>", "", xml_text)

    # Remove single underline from hyperlink text runs so navbar stays clean
    xml_text = re.sub(r'\bu="sng"', 'u="none"', xml_text)

    if use_fade is None:
        return xml_text

    # Remove any existing <p:transition ...> or <p:timing ...>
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
    slide_rels_targets: dict[int, dict[str, str]] = {}
    slide_hlink_rids: dict[int, set[str]] = {}
    theme_checked = False

    try:
        with zipfile.ZipFile(pptx_path, "r") as zin, zipfile.ZipFile(
            tmp_path, "w", compression=zipfile.ZIP_DEFLATED
        ) as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)
                m = re.fullmatch(r"ppt/slides/slide(\d+)\.xml", item.filename)
                m_rel = re.fullmatch(r"ppt/slides/_rels/slide(\d+)\.xml\.rels", item.filename)

                if item.filename == "ppt/theme/theme1.xml":
                    txt = patch_theme_xml(data.decode("utf-8"))
                    ET.fromstring(txt)
                    if 'typeface="Inter"' not in txt:
                        raise AssertionError(f"{pptx_path.name}: theme1.xml missing typeface='Inter'")
                    if "Calibri" in txt:
                        raise AssertionError(f"{pptx_path.name}: theme1.xml still references Calibri")
                    if 'val="141413"' not in txt or 'val="5C5A55"' not in txt:
                        raise AssertionError(f"{pptx_path.name}: theme1.xml missing SANCHAR hlink colors")
                    theme_checked = True
                    data = txt.encode("utf-8")
                elif m:
                    s_num = int(m.group(1))
                    slide_count += 1
                    txt = sanitize_and_inject(data.decode("utf-8"), s_num in spec["fade_slides"])
                    root = ET.fromstring(txt)
                    if re.search(r"<a:(?:ea|cs)\b", txt):
                        raise AssertionError(f"{pptx_path.name} {item.filename}: residual <a:ea>/<a:cs> tag!")
                    if re.search(r"<a:rPr\b[^>]*>(?:(?!</a:rPr>).)*?<a:hlinkClick", txt, flags=re.S):
                        raise AssertionError(f"{pptx_path.name} {item.filename}: found run-level <a:hlinkClick> (causes underline)!")
                    all_text = " ".join(el.text or "" for el in root.iter(f"{{{A_NS}}}t"))
                    if re.search(r"goodput", all_text, re.I):
                        bad_word_hits.append(item.filename)
                    if root.find(f"{{{P_NS}}}transition") is None:
                        raise AssertionError(f"{pptx_path.name} {item.filename}: missing <p:transition>")
                    if root.find(f"{{{P_NS}}}timing") is not None:
                        raise AssertionError(f"{pptx_path.name} {item.filename}: unexpected <p:timing> animation!")

                    rids: set[str] = set()
                    for hl in root.iter(f"{{{A_NS}}}hlinkClick"):
                        if hl.attrib.get("action") == "ppaction://hlinksldjump":
                            rid = hl.attrib.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
                            if rid:
                                rids.add(rid)
                    slide_hlink_rids[s_num] = rids
                    data = txt.encode("utf-8")
                elif m_rel:
                    s_num = int(m_rel.group(1))
                    rel_root = ET.fromstring(data.decode("utf-8"))
                    mapping: dict[str, str] = {}
                    for rel in rel_root.iter(f"{{{REL_NS}}}Relationship"):
                        if rel.attrib.get("Type", "").endswith("/slide"):
                            mapping[rel.attrib["Id"]] = rel.attrib["Target"]
                    slide_rels_targets[s_num] = mapping
                elif re.fullmatch(r"ppt/notesSlides/notesSlide\d+\.xml", item.filename):
                    notes_count += 1
                    txt = sanitize_and_inject(data.decode("utf-8"), None)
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

    assert theme_checked, f"{pptx_path.name}: ppt/theme/theme1.xml not found"
    assert slide_count == spec["slides"], f"{pptx_path.name}: expected {spec['slides']} slides, got {slide_count}"
    assert notes_count == spec["slides"], f"{pptx_path.name}: expected {spec['slides']} notes slides, got {notes_count}"
    assert not bad_word_hits, f"{pptx_path.name}: forbidden word found in {bad_word_hits}"
    assert len(media_names) >= 1, f"{pptx_path.name}: missing embedded media (PENS logo)"

    # Assert EVERY slide 1..N has clickable hyperlinks reaching ALL slides 1..N
    expected_targets = {f"slide{i}.xml" for i in range(1, spec["slides"] + 1)}
    for s_num in range(1, spec["slides"] + 1):
        rel_map = slide_rels_targets.get(s_num, {})
        resolved = {rel_map[rid] for rid in slide_hlink_rids.get(s_num, set()) if rid in rel_map}
        missing = expected_targets - resolved
        if missing:
            raise AssertionError(
                f"{pptx_path.name} slide{s_num}.xml: navbar missing slide jump hyperlinks to {sorted(missing)}"
            )

    for mn in media_names:
        if re.search(r"sanchar.*logo|logo.*sanchar|logo&typo|geometric", mn, re.I):
            raise AssertionError(f"{pptx_path.name}: unexpected SANCHAR logo media {mn}")

    print(
        f"[OK] {pptx_path.name}: {slide_count} slides, {notes_count} notes, "
        f"{len(media_names)} media, transitions=OK, timing=0, hyperlinks=ALL_SLIDES, "
        f"underline=0, theme=Inter, goodput=0"
    )


def main() -> None:
    for name, spec in DECK_SPECS.items():
        process_pptx(OUT_DIR / name, spec)
    print("All PPTX transitions, theme patches, and OOXML checks passed.")


if __name__ == "__main__":
    main()
