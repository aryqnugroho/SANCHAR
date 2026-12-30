#!/usr/bin/env node
/**
 * Build 3 Canva-ready, directly editable Warm Alabaster Light PPTX templates
 * for PENS progress supervision (bimbingan) and progress defense (sidang PA):
 *   1. Template_Sidang_Progres_PA_PENS.pptx (14 main + 2 appendix = 16 slides)
 *   2. Template_Bimbingan_Progres_PA_PENS.pptx (7 slides)
 *   3. Katalog_Layout_Template_PA_PENS.pptx (10 blueprint slides)
 *
 * Design discipline:
 * - Warm Alabaster Light ONLY (matches DESIGN.md & dashboard/frontend/styles.css)
 * - ZERO Dark Mode, ZERO Signal Lime (#C4F542) on light surfaces
 * - Colored PENS logo ONLY (NO SANCHAR logo anywhere)
 * - Native ungrouped shapes (easy drag-and-drop editing in PowerPoint & Canva)
 * - Fonts native in Canva: Inter, Montserrat, JetBrains Mono
 * - Exact PNG IHDR aspect-ratio contain fit (zero stretched images)
 * - ZERO per-bullet animations (fast slide transitions added by Python script)
 * - ALWAYS "Throughput", NEVER forbidden term; OWD = "NOT MEASURED"
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(OUT_DIR, "..", "..", "..");
const ASSETS_DIR = path.join(REPO_ROOT, "docs", "presentasi", "template-progres-pa", "assets");
const LOGO_PENS = path.join(ASSETS_DIR, "logo-pens.png");
const FIG = (name) => path.join(ASSETS_DIR, "figures", name);

const DEFAULT_PPTXGENJS =
  "C:\\Users\\aryqn\\.gemini\\antigravity\\brain\\3064dc40-34f0-4257-b96f-3206ce2bf5bb\\scratch\\pptx_build\\node_modules\\pptxgenjs";
const pptxgenPath = process.env.PPTXGENJS_PATH || DEFAULT_PPTXGENJS;
const require = createRequire(import.meta.url);
const PptxGenJS = require(pptxgenPath);

/* ---------- Theme Tokens (Exact Warm Alabaster Light) ---------- */
const C = {
  canvas: "F6F5F0",
  surface: "FFFFFF",
  subtle: "EEEDE7",
  ink: "141413",
  inkSoft: "3A3935",
  muted: "5C5A55",
  line: "E2E0D7",
  lineStrong: "C8C5BA",
  olive: "3C5400",
  oliveSoft: "ECF3DC",
  oliveBorder: "C6D69D",
  teal: "186346",
  tealSoft: "EAF4EF",
  tealBorder: "BCD7C8",
  amber: "8C5610",
  amberSoft: "FBF4E6",
  amberBorder: "E3CC9B",
  danger: "A43238",
  dangerSoft: "FDF1F1",
  dangerBorder: "E6BDBF",
  blue: "295880",
  blueSoft: "EDF3F9",
  blueBorder: "C2D6EA",
};

const TONE = {
  olive: { fg: C.olive, bg: C.oliveSoft, bd: C.oliveBorder },
  teal: { fg: C.teal, bg: C.tealSoft, bd: C.tealBorder },
  amber: { fg: C.amber, bg: C.amberSoft, bd: C.amberBorder },
  danger: { fg: C.danger, bg: C.dangerSoft, bd: C.dangerBorder },
  blue: { fg: C.blue, bg: C.blueSoft, bd: C.blueBorder },
  neutral: { fg: C.inkSoft, bg: C.subtle, bd: C.line },
};

const FONT_SANS = "Inter";
const FONT_BRAND = "Montserrat";
const FONT_MONO = "JetBrains Mono";

const SW = 13.333;
const SH = 7.5;
const MX = 0.56;
const CW = SW - MX * 2; // 12.213 in
const BODY_Y = 1.66;
const BODY_H = 5.18; // ends at 6.84, clear of footer line at 7.00

/* ---------- Helpers ---------- */
const pngCache = new Map();
function readPngSize(filePath) {
  if (pngCache.has(filePath)) return pngCache.get(filePath);
  if (!fs.existsSync(filePath)) throw new Error(`Missing image asset: ${filePath}`);
  const fd = fs.openSync(filePath, "r");
  const hdr = Buffer.alloc(24);
  fs.readSync(fd, hdr, 0, 24, 0);
  fs.closeSync(fd);
  const size = { w: hdr.readUInt32BE(16), h: hdr.readUInt32BE(20) };
  pngCache.set(filePath, size);
  return size;
}

function fitContain(filePath, box) {
  const { w: iw, h: ih } = readPngSize(filePath);
  const boxRatio = box.w / box.h;
  const imgRatio = iw / ih;
  let w, h;
  if (imgRatio > boxRatio) {
    w = box.w;
    h = box.w / imgRatio;
  } else {
    h = box.h;
    w = box.h * imgRatio;
  }
  return {
    x: box.x + (box.w - w) / 2,
    y: box.y + (box.h - h) / 2,
    w,
    h,
  };
}

function newPres(title, subject) {
  const pres = new PptxGenJS();
  pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 in
  pres.author = "Arya Pradhana Nugroho";
  pres.company = "Politeknik Elektronika Negeri Surabaya (PENS)";
  pres.title = title;
  pres.subject = subject;
  return pres;
}

function setBg(slide) {
  slide.background = { color: C.canvas };
}

function addCard(pres, slide, x, y, w, h, opts = {}) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x,
    y,
    w,
    h,
    rectRadius: opts.radius ?? 0.06,
    fill: { color: opts.fill || C.surface },
    line: { color: opts.border || C.line, pt: opts.pt ?? 0.75 },
  });
}

function measurePillW(label, fontSize = 9.0) {
  // Accurate proportional width for uppercase/mixed sans label + dot + padding
  const upperCount = (label.match(/[A-Z0-9·]/g) || []).length;
  const charW = fontSize * 0.0086;
  const upperBoost = upperCount * fontSize * 0.0018;
  return Math.max(0.76, label.length * charW + upperBoost + 0.36);
}

function addPill(pres, slide, x, y, w, label, toneKey = "neutral", h = 0.27) {
  const t = TONE[toneKey] || TONE.neutral;
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x,
    y,
    w,
    h,
    rectRadius: 0.14,
    fill: { color: t.bg },
    line: { color: t.bd, pt: 0.75 },
  });
  slide.addText(
    [
      { text: "●\u00a0\u00a0", options: { fontFace: FONT_SANS, fontSize: 6.5, color: t.fg } },
      { text: label, options: { fontFace: FONT_SANS, fontSize: 9.0, bold: true, color: t.fg } },
    ],
    {
      x: x + 0.08,
      y: y + 0.01,
      w: w - 0.16,
      h: h - 0.02,
      valign: "middle",
      align: "center",
      margin: 0,
    }
  );
}

function addInlineRuns(text, baseOpts) {
  // Parse **bold** and `mono` inline markup into PptxGenJS text runs
  const runs = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      runs.push({ text: text.slice(last, match.index), options: { ...baseOpts } });
    }
    const tok = match[0];
    if (tok.startsWith("**")) {
      runs.push({
        text: tok.slice(2, -2),
        options: { ...baseOpts, bold: true, color: baseOpts.boldColor || C.ink },
      });
    } else {
      runs.push({
        text: tok.slice(1, -1),
        options: {
          ...baseOpts,
          fontFace: FONT_MONO,
          fontSize: Math.max(8, (baseOpts.fontSize || 12) - 1.0),
          color: baseOpts.monoColor || C.ink,
        },
      });
    }
    last = regex.lastIndex;
  }
  if (last < text.length) {
    runs.push({ text: text.slice(last), options: { ...baseOpts } });
  }
  return runs.length ? runs : [{ text, options: { ...baseOpts } }];
}

function addBullets(pres, slide, x, y, w, h, items, opts = {}) {
  const fs = opts.fontSize ?? 12.2;
  const gap = opts.gap ?? 0.12;
  const itemH = opts.itemH ?? null;
  let curY = y;
  const availH = h;
  const per = itemH || (availH - gap * Math.max(0, items.length - 1)) / Math.max(1, items.length);

  items.forEach((it) => {
    const lead = typeof it === "object" ? it.lead || "" : "";
    const txt = typeof it === "object" ? it.text || "" : String(it);
    const dotSize = 0.068;
    slide.addShape(pres.shapes.OVAL, {
      x,
      y: curY + 0.095,
      w: dotSize,
      h: dotSize,
      fill: { color: opts.dotColor || C.olive },
      line: { color: opts.dotColor || C.olive, pt: 0 },
    });
    const runs = [];
    if (lead) {
      runs.push(
        ...addInlineRuns(lead + " ", {
          fontFace: FONT_SANS,
          fontSize: fs,
          bold: true,
          color: C.ink,
          boldColor: C.ink,
          monoColor: C.ink,
        })
      );
    }
    runs.push(
      ...addInlineRuns(txt, {
        fontFace: FONT_SANS,
        fontSize: fs,
        color: C.inkSoft,
        boldColor: C.ink,
      })
    );
    slide.addText(runs, {
      x: x + 0.18,
      y: curY,
      w: w - 0.18,
      h: per,
      valign: "top",
      align: "left",
      lineSpacingMultiple: opts.lineSpacing ?? 1.24,
      margin: 0,
      wrap: true,
    });
    curY += per + gap;
  });
}

function addChrome(pres, slide, cfg) {
  setBg(slide);
  const { sections = [], activeSection = "", headerInst = "PENS · D4 Teknik Telekomunikasi", source = "", displayNum = "", progressPct = 0 } = cfg;

  // Top hairline divider
  slide.addShape(pres.shapes.LINE, {
    x: 0,
    y: 0.52,
    w: SW,
    h: 0,
    line: { color: C.line, pt: 0.75 },
  });

  // Left section breadcrumbs
  let bx = MX;
  sections.forEach((sec) => {
    const isActive = sec === activeSection;
    const estW = Math.max(0.7, sec.length * 0.077 + 0.16);
    slide.addText(sec, {
      x: bx,
      y: 0.08,
      w: estW,
      h: 0.36,
      fontFace: FONT_SANS,
      fontSize: 9.8,
      bold: isActive,
      color: isActive ? C.ink : C.muted,
      valign: "middle",
      align: "left",
      margin: 0,
    });
    if (isActive) {
      slide.addShape(pres.shapes.RECTANGLE, {
        x: bx,
        y: 0.495,
        w: estW - 0.12,
        h: 0.028,
        fill: { color: C.ink },
        line: { type: "none" },
      });
    }
    bx += estW + 0.18;
  });

  // Right PENS institutional label + colored PENS logo (NO SANCHAR logo)
  const logoSz = readPngSize(LOGO_PENS);
  const lh = 0.30;
  const lw = lh * (logoSz.w / logoSz.h);
  slide.addImage({
    path: LOGO_PENS,
    x: SW - MX - lw,
    y: (0.52 - lh) / 2,
    w: lw,
    h: lh,
  });
  slide.addText(headerInst.toUpperCase(), {
    x: SW - MX - lw - 3.6,
    y: 0.09,
    w: 3.45,
    h: 0.34,
    fontFace: FONT_BRAND,
    fontSize: 8.5,
    bold: true,
    charSpacing: 0.8,
    color: C.muted,
    align: "right",
    valign: "middle",
    margin: 0,
  });

  // Footer hairline
  slide.addShape(pres.shapes.LINE, {
    x: 0,
    y: 7.0,
    w: SW,
    h: 0,
    line: { color: C.line, pt: 0.75 },
  });
  if (source) {
    slide.addText(
      addInlineRuns(source, { fontFace: FONT_SANS, fontSize: 9.0, color: C.muted, monoColor: C.inkSoft }),
      {
        x: MX,
        y: 7.06,
        w: 10.6,
        h: 0.30,
        valign: "middle",
        align: "left",
        margin: 0,
        wrap: false,
      }
    );
  }
  slide.addText(displayNum, {
    x: SW - MX - 1.2,
    y: 7.06,
    w: 1.2,
    h: 0.30,
    fontFace: FONT_MONO,
    fontSize: 9.2,
    bold: true,
    color: C.inkSoft,
    align: "right",
    valign: "middle",
    margin: 0,
  });

  // Subtle bottom progress bar
  if (progressPct > 0) {
    slide.addShape(pres.shapes.RECTANGLE, {
      x: 0,
      y: 7.46,
      w: SW * Math.min(1, progressPct / 100),
      h: 0.04,
      fill: { color: C.olive },
      line: { type: "none" },
    });
  }
}

function addTitleGroup(slide, kicker, title) {
  if (kicker) {
    slide.addText(kicker.toUpperCase(), {
      x: MX,
      y: 0.63,
      w: CW,
      h: 0.22,
      fontFace: FONT_BRAND,
      fontSize: 8.8,
      bold: true,
      charSpacing: 0.9,
      color: C.olive,
      valign: "middle",
      margin: 0,
    });
  }
  slide.addText(
    addInlineRuns(title, {
      fontFace: FONT_SANS,
      fontSize: 19.5,
      bold: true,
      color: C.ink,
      monoColor: C.ink,
    }),
    {
      x: MX,
      y: 0.85,
      w: CW,
      h: 0.72,
      valign: "top",
      align: "left",
      lineSpacingMultiple: 1.12,
      margin: 0,
      wrap: true,
    }
  );
}

function addCallout(pres, slide, x, y, w, h, label, text, toneKey = "olive") {
  const t = TONE[toneKey] || TONE.olive;
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x,
    y,
    w,
    h,
    rectRadius: 0.06,
    fill: { color: t.bg },
    line: { color: t.bd, pt: 0.75 },
  });
  slide.addText(label.toUpperCase(), {
    x: x + 0.18,
    y: y + 0.09,
    w: w - 0.36,
    h: 0.19,
    fontFace: FONT_BRAND,
    fontSize: 8.2,
    bold: true,
    charSpacing: 0.8,
    color: t.fg,
    margin: 0,
  });
  slide.addText(
    addInlineRuns(text, { fontFace: FONT_SANS, fontSize: 10.6, color: C.ink, boldColor: C.ink }),
    {
      x: x + 0.18,
      y: y + 0.29,
      w: w - 0.36,
      h: h - 0.36,
      valign: "top",
      lineSpacingMultiple: 1.18,
      margin: 0,
      wrap: true,
    }
  );
}

function addFigureBox(pres, slide, imgPath, x, y, w, h, caption) {
  const capH = caption ? 0.28 : 0;
  const boxH = h - capH;
  addCard(pres, slide, x, y, w, boxH, { fill: C.surface, border: C.line, radius: 0.06 });
  const pad = 0.055;
  const fit = fitContain(imgPath, { x: x + pad, y: y + pad, w: w - pad * 2, h: boxH - pad * 2 });
  slide.addImage({ path: imgPath, x: fit.x, y: fit.y, w: fit.w, h: fit.h });
  if (caption) {
    slide.addText(
      addInlineRuns(caption, { fontFace: FONT_SANS, fontSize: 9.2, color: C.muted }),
      {
        x,
        y: y + boxH + 0.04,
        w,
        h: 0.24,
        valign: "top",
        align: "left",
        margin: 0,
        wrap: true,
      }
    );
  }
}

/* ---------- Reusable Slide Builders ---------- */

function buildCover(pres, d) {
  const s = pres.addSlide();
  setBg(s);
  // Subtle top accent hairline
  s.addShape(pres.shapes.RECTANGLE, { x: 0, y: 0, w: SW, h: 0.07, fill: { color: C.olive }, line: { color: C.olive, pt: 0 } });

  // Top-left PENS logo + institutional header
  const logoSz = readPngSize(LOGO_PENS);
  const lh = 0.72;
  const lw = lh * (logoSz.w / logoSz.h);
  s.addImage({ path: LOGO_PENS, x: 0.78, y: 0.56, w: lw, h: lh });

  s.addText(d.institution || "POLITEKNIK ELEKTRONIKA NEGERI SURABAYA", {
    x: 0.78 + lw + 0.24,
    y: 0.65,
    w: 7.0,
    h: 0.28,
    fontFace: FONT_BRAND,
    fontSize: 12.0,
    bold: true,
    charSpacing: 0.8,
    color: C.ink,
    margin: 0,
  });
  s.addText(d.department || "DEPARTEMEN TEKNIK ELEKTRO · SARJANA TERAPAN TEKNIK TELEKOMUNIKASI", {
    x: 0.78 + lw + 0.24,
    y: 0.94,
    w: 7.4,
    h: 0.24,
    fontFace: FONT_BRAND,
    fontSize: 9.2,
    bold: true,
    charSpacing: 0.6,
    color: C.muted,
    margin: 0,
  });

  // Top-right agenda pill badge
  const badgeText = d.badge.toUpperCase();
  const badgeW = measurePillW(badgeText, 9.0) + 0.18;
  addPill(pres, s, SW - 0.78 - badgeW, 0.76, badgeW, badgeText, "olive", 0.34);

  // Center title block
  s.addText(d.eyebrow, {
    x: 0.78,
    y: 2.15,
    w: 11.4,
    h: 0.28,
    fontFace: FONT_MONO,
    fontSize: 10.5,
    color: C.olive,
    margin: 0,
  });
  s.addText(d.title, {
    x: 0.78,
    y: 2.52,
    w: 11.4,
    h: 1.72,
    fontFace: FONT_SANS,
    fontSize: 27.5,
    bold: true,
    color: C.ink,
    lineSpacingMultiple: 1.18,
    valign: "top",
    margin: 0,
    wrap: true,
  });
  s.addText(d.lead, {
    x: 0.78,
    y: 4.30,
    w: 9.8,
    h: 0.72,
    fontFace: FONT_SANS,
    fontSize: 13.8,
    color: C.inkSoft,
    lineSpacingMultiple: 1.32,
    valign: "top",
    margin: 0,
    wrap: true,
  });

  // Divider rule above metadata
  s.addShape(pres.shapes.LINE, {
    x: 0.78,
    y: 5.38,
    w: SW - 1.56,
    h: 0,
    line: { color: C.lineStrong, pt: 1.0 },
  });

  // Metadata 3 columns
  const metaY = 5.62;
  s.addText(d.authorLabel.toUpperCase(), { x: 0.78, y: metaY, w: 3.4, h: 0.20, fontFace: FONT_BRAND, fontSize: 8.2, bold: true, charSpacing: 0.8, color: C.muted, margin: 0 });
  s.addText(d.author, { x: 0.78, y: metaY + 0.25, w: 3.8, h: 0.30, fontFace: FONT_SANS, fontSize: 13.5, bold: true, color: C.ink, margin: 0 });
  s.addText(d.authorId, { x: 0.78, y: metaY + 0.56, w: 3.8, h: 0.26, fontFace: FONT_MONO, fontSize: 10.5, color: C.muted, margin: 0 });

  s.addText("DOSEN PEMBIMBING", { x: 4.90, y: metaY, w: 5.0, h: 0.20, fontFace: FONT_BRAND, fontSize: 8.2, bold: true, charSpacing: 0.8, color: C.muted, margin: 0 });
  d.advisors.forEach((adv, i) => {
    const ay = metaY + 0.25 + i * 0.62;
    s.addText(adv.name, { x: 4.90, y: ay, w: 5.0, h: 0.28, fontFace: FONT_SANS, fontSize: 12.8, bold: true, color: C.ink, margin: 0 });
    s.addText(`${adv.id} · ${adv.role}`, { x: 4.90, y: ay + 0.27, w: 5.0, h: 0.24, fontFace: FONT_SANS, fontSize: 10.0, color: C.muted, margin: 0 });
  });

  s.addText(d.dateLabel.toUpperCase(), { x: 10.25, y: metaY, w: 2.3, h: 0.20, fontFace: FONT_BRAND, fontSize: 8.2, bold: true, charSpacing: 0.8, color: C.muted, margin: 0 });
  s.addText(d.dateValue, { x: 10.25, y: metaY + 0.25, w: 2.3, h: 0.30, fontFace: FONT_SANS, fontSize: 13.5, bold: true, color: C.ink, margin: 0 });
  s.addText(d.location || "Surabaya, Indonesia", { x: 10.25, y: metaY + 0.56, w: 2.3, h: 0.26, fontFace: FONT_SANS, fontSize: 10.5, color: C.muted, margin: 0 });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildSection(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);

  s.addText(d.number || "01", {
    x: 0.72,
    y: 2.0,
    w: 2.4,
    h: 0.85,
    fontFace: FONT_MONO,
    fontSize: 48,
    bold: true,
    color: C.olive,
    margin: 0,
  });
  s.addText(d.title, {
    x: 0.72,
    y: 2.95,
    w: 5.8,
    h: 1.45,
    fontFace: FONT_SANS,
    fontSize: 30,
    bold: true,
    color: C.ink,
    lineSpacingMultiple: 1.15,
    margin: 0,
    wrap: true,
  });
  s.addText(d.lead, {
    x: 0.72,
    y: 4.50,
    w: 5.6,
    h: 1.2,
    fontFace: FONT_SANS,
    fontSize: 13.5,
    color: C.inkSoft,
    lineSpacingMultiple: 1.35,
    margin: 0,
    wrap: true,
  });

  addCard(pres, s, 6.95, 1.95, 5.82, 3.65);
  s.addText((d.previewLabel || "FOKUS PEMBAHASAN").toUpperCase(), {
    x: 7.28,
    y: 2.26,
    w: 5.1,
    h: 0.22,
    fontFace: FONT_BRAND,
    fontSize: 8.8,
    bold: true,
    charSpacing: 0.9,
    color: C.muted,
    margin: 0,
  });
  addBullets(pres, s, 7.28, 2.66, 5.16, 2.65, d.points, { fontSize: 13.0, gap: 0.22 });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildKpiGrid(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  // 4 KPI Cards
  const kpiGap = 0.20;
  const kpiW = (CW - kpiGap * 3) / 4;
  const kpiY = BODY_Y;
  const kpiH = 1.66;
  d.kpis.forEach((k, i) => {
    const x = MX + i * (kpiW + kpiGap);
    addCard(pres, s, x, kpiY, kpiW, kpiH);
    s.addText(k.label, {
      x: x + 0.20,
      y: kpiY + 0.16,
      w: kpiW - 1.35,
      h: 0.26,
      fontFace: FONT_SANS,
      fontSize: 10.5,
      bold: true,
      color: C.muted,
      valign: "middle",
      margin: 0,
    });
    if (k.badge) {
      const bw = measurePillW(k.badge, 9.0);
      addPill(pres, s, x + kpiW - 0.18 - bw, kpiY + 0.16, bw, k.badge, k.tone || "neutral", 0.25);
    }
    const runs = [{ text: k.value, options: { fontFace: FONT_SANS, fontSize: 31, bold: true, color: C.ink } }];
    if (k.unit) {
      runs.push({ text: " " + k.unit, options: { fontFace: FONT_SANS, fontSize: 14, bold: false, color: C.muted } });
    }
    s.addText(runs, { x: x + 0.20, y: kpiY + 0.50, w: kpiW - 0.40, h: 0.58, valign: "middle", margin: 0 });
    s.addText(addInlineRuns(k.sub, { fontFace: FONT_SANS, fontSize: 10.2, color: C.inkSoft }), {
      x: x + 0.20,
      y: kpiY + 1.12,
      w: kpiW - 0.40,
      h: 0.44,
      valign: "top",
      lineSpacingMultiple: 1.2,
      margin: 0,
      wrap: true,
    });
  });

  // Milestone panel
  if (d.milestones && d.milestones.length) {
    const mpY = kpiY + kpiH + 0.24;
    const mpH = BODY_Y + BODY_H - mpY;
    addCard(pres, s, MX, mpY, CW, mpH);
    s.addText(d.milestoneTitle || "Status Milestone Proyek Akhir", {
      x: MX + 0.24,
      y: mpY + 0.18,
      w: 7.5,
      h: 0.30,
      fontFace: FONT_SANS,
      fontSize: 13.8,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    if (d.milestoneMeta) {
      s.addText(d.milestoneMeta.toUpperCase(), {
        x: MX + CW - 3.6,
        y: mpY + 0.20,
        w: 3.36,
        h: 0.24,
        fontFace: FONT_BRAND,
        fontSize: 8.2,
        bold: true,
        charSpacing: 0.8,
        color: C.muted,
        align: "right",
        margin: 0,
      });
    }

    const cols = 3;
    const rows = Math.ceil(d.milestones.length / cols);
    const mg = 0.16;
    const mw = (CW - 0.48 - mg * (cols - 1)) / cols;
    const mh = rows === 1 ? mpH - 0.86 : (mpH - 0.82 - mg * (rows - 1)) / rows;
    d.milestones.forEach((m, idx) => {
      const r = Math.floor(idx / cols);
      const col = idx % cols;
      const mx = MX + 0.24 + col * (mw + mg);
      const my = mpY + 0.58 + r * (mh + mg);
      addCard(pres, s, mx, my, mw, mh, { fill: C.subtle, border: C.line, radius: 0.05 });
      const pw = measurePillW(m.status, 9.0);
      s.addText(m.name, {
        x: mx + 0.16,
        y: my + 0.13,
        w: mw - pw - 0.36,
        h: 0.28,
        fontFace: FONT_SANS,
        fontSize: 11.2,
        bold: true,
        color: C.ink,
        valign: "middle",
        margin: 0,
      });
      addPill(pres, s, mx + mw - 0.14 - pw, my + 0.14, pw, m.status, m.tone || "neutral", 0.25);
      s.addText(addInlineRuns(m.desc, { fontFace: FONT_SANS, fontSize: 10.0, color: C.muted }), {
        x: mx + 0.16,
        y: my + 0.46,
        w: mw - 0.32,
        h: mh - 0.72,
        valign: "top",
        lineSpacingMultiple: 1.2,
        margin: 0,
        wrap: true,
      });
      // Progress meter bar
      const trackY = my + mh - 0.18;
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        x: mx + 0.16,
        y: trackY,
        w: mw - 0.32,
        h: 0.06,
        rectRadius: 0.03,
        fill: { color: C.line },
        line: { color: C.line, pt: 0 },
      });
      const fillCol = (TONE[m.tone] || TONE.teal).fg;
      const pct = Math.max(0.04, Math.min(1, (m.pct || 0) / 100));
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        x: mx + 0.16,
        y: trackY,
        w: (mw - 0.32) * pct,
        h: 0.06,
        rectRadius: 0.03,
        fill: { color: fillCol },
        line: { color: fillCol, pt: 0 },
      });
    });
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildTwoCol(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const hasStrip = !!d.strip;
  const colH = hasStrip ? BODY_H - 0.78 : BODY_H;
  const gap = 0.24;
  const colW = (CW - gap) / 2;

  d.columns.forEach((col, i) => {
    const x = MX + i * (colW + gap);
    addCard(pres, s, x, BODY_Y, colW, colH);
    if (col.eyebrow) {
      s.addText(col.eyebrow.toUpperCase(), {
        x: x + 0.24,
        y: BODY_Y + 0.20,
        w: colW - 1.5,
        h: 0.20,
        fontFace: FONT_BRAND,
        fontSize: 8.2,
        bold: true,
        charSpacing: 0.8,
        color: C.muted,
        margin: 0,
      });
    }
    s.addText(col.title, {
      x: x + 0.24,
      y: BODY_Y + (col.eyebrow ? 0.42 : 0.22),
      w: colW - 1.6,
      h: 0.34,
      fontFace: FONT_SANS,
      fontSize: 14.5,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    if (col.badge) {
      const bw = measurePillW(col.badge, 9.0);
      addPill(pres, s, x + colW - 0.24 - bw, BODY_Y + 0.30, bw, col.badge, col.tone || "neutral", 0.26);
    }
    const bulletTop = BODY_Y + (col.eyebrow ? 0.90 : 0.72);
    const bulletH = col.callout ? colH - (bulletTop - BODY_Y) - 1.18 : colH - (bulletTop - BODY_Y) - 0.24;
    addBullets(pres, s, x + 0.24, bulletTop, colW - 0.48, bulletH, col.items, {
      fontSize: 12.2,
      gap: 0.16,
    });
    if (col.callout) {
      addCallout(pres, s, x + 0.24, BODY_Y + colH - 1.02, colW - 0.48, 0.82, col.callout.label, col.callout.text, col.callout.tone || "olive");
    }
  });

  if (hasStrip) {
    const sy = BODY_Y + colH + 0.18;
    addCard(pres, s, MX, sy, CW, 0.60, { fill: C.subtle, border: C.line, radius: 0.06 });
    const bw = d.strip.badge ? measurePillW(d.strip.badge, 9.0) : 0;
    s.addText(
      addInlineRuns(d.strip.text, { fontFace: FONT_SANS, fontSize: 10.8, color: C.inkSoft }),
      {
        x: MX + 0.22,
        y: sy + 0.06,
        w: CW - (bw ? bw + 0.56 : 0.44),
        h: 0.48,
        valign: "middle",
        lineSpacingMultiple: 1.2,
        margin: 0,
        wrap: true,
      }
    );
    if (d.strip.badge) {
      addPill(pres, s, MX + CW - 0.22 - bw, sy + 0.17, bw, d.strip.badge, d.strip.tone || "olive", 0.26);
    }
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildFigureInsight(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  if (d.figureTop) {
    // Full-width top diagram + 3-column insights + right callout below
    const figH = 3.60;
    addFigureBox(pres, s, d.figure, MX, BODY_Y, CW, figH, d.caption);
    const botY = BODY_Y + figH + 0.16;
    const botH = BODY_Y + BODY_H - botY;
    const callW = 3.30;
    const cardW = CW - callW - 0.20;
    addCard(pres, s, MX, botY, cardW, botH);
    s.addText((d.insightTitle || "ALIRAN DATA").toUpperCase(), {
      x: MX + 0.22,
      y: botY + 0.14,
      w: cardW - 0.44,
      h: 0.20,
      fontFace: FONT_BRAND,
      fontSize: 8.2,
      bold: true,
      charSpacing: 0.8,
      color: C.muted,
      margin: 0,
    });
    const colW = (cardW - 0.44 - 0.36) / d.insights.length;
    d.insights.forEach((it, idx) => {
      const ix = MX + 0.22 + idx * (colW + 0.18);
      addBullets(pres, s, ix, botY + 0.42, colW, botH - 0.52, [it], { fontSize: 10.8, gap: 0 });
    });
    if (d.callout) {
      addCallout(pres, s, MX + cardW + 0.20, botY, callW, botH, d.callout.label, d.callout.text, d.callout.tone || "blue");
    }
  } else {
    // Standard academic split: left figure + right insights
    const figW = d.figW ?? 7.45;
    const rightX = MX + figW + 0.24;
    const rightW = CW - figW - 0.24;
    addFigureBox(pres, s, d.figure, MX, BODY_Y, figW, BODY_H, d.caption);

    let ry = BODY_Y;
    if (d.metrics && d.metrics.length) {
      const mg = 0.14;
      const mw = (rightW - mg) / 2;
      d.metrics.slice(0, 2).forEach((m, i) => {
        const mx = rightX + i * (mw + mg);
        addCard(pres, s, mx, ry, mw, 0.78, { fill: C.subtle, border: C.line, radius: 0.05 });
        s.addText(m.label, { x: mx + 0.15, y: ry + 0.10, w: mw - 0.30, h: 0.20, fontFace: FONT_SANS, fontSize: 9.2, color: C.muted, margin: 0 });
        s.addText(m.value, { x: mx + 0.15, y: ry + 0.32, w: mw - 0.30, h: 0.34, fontFace: FONT_SANS, fontSize: 14.0, bold: true, color: C.ink, margin: 0 });
      });
      ry += 0.94;
    }

    const cardH = BODY_Y + BODY_H - ry;
    addCard(pres, s, rightX, ry, rightW, cardH);
    s.addText((d.insightTitle || "INTERPRETASI UTAMA").toUpperCase(), {
      x: rightX + 0.22,
      y: ry + 0.16,
      w: rightW - 0.44,
      h: 0.20,
      fontFace: FONT_BRAND,
      fontSize: 8.2,
      bold: true,
      charSpacing: 0.8,
      color: C.muted,
      margin: 0,
    });
    const bH = d.callout ? cardH - 1.56 : cardH - 0.62;
    addBullets(pres, s, rightX + 0.22, ry + 0.44, rightW - 0.44, bH, d.insights, {
      fontSize: 11.4,
      gap: 0.14,
    });
    if (d.callout) {
      addCallout(pres, s, rightX + 0.20, ry + cardH - 1.12, rightW - 0.40, 0.94, d.callout.label, d.callout.text, d.callout.tone || "teal");
    }
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildTable(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const noteH = d.note ? 0.62 : 0;
  const tblCardH = BODY_H;
  addCard(pres, s, MX, BODY_Y, CW, tblCardH);

  const colW = d.columns.map((c) => c.w);
  const headerRow = d.columns.map((c) => ({
    text: c.label,
    options: {
      bold: true,
      fontFace: FONT_SANS,
      fontSize: 10.6,
      color: C.ink,
      fill: { color: C.subtle },
      align: c.align || "left",
      valign: "middle",
    },
  }));

  const bodyRows = d.rows.map((row) =>
    row.map((cell, ci) => {
      const col = d.columns[ci];
      if (cell && typeof cell === "object" && cell.pill) {
        const t = TONE[cell.tone] || TONE.neutral;
        return {
          text: "●\u00a0\u00a0" + cell.pill,
          options: {
            fontFace: FONT_SANS,
            fontSize: 9.8,
            bold: true,
            color: t.fg,
            fill: { color: t.bg },
            align: "center",
            valign: "middle",
          },
        };
      }
      return {
        text: addInlineRuns(String(cell), {
          fontFace: FONT_SANS,
          fontSize: 10.6,
          color: col.strong ? C.ink : C.inkSoft,
          bold: !!col.strong,
        }),
        options: {
          fill: { color: C.surface },
          align: col.align || "left",
          valign: "middle",
        },
      };
    })
  );

  const tblH = tblCardH - noteH - 0.16;
  const rowH = Math.min(0.76, (tblH - 0.44) / Math.max(1, d.rows.length));
  s.addTable([headerRow, ...bodyRows], {
    x: MX + 0.08,
    y: BODY_Y + 0.08,
    w: CW - 0.16,
    colW: colW.map((p) => p * (CW - 0.16)),
    rowH: [0.46, ...d.rows.map(() => rowH)],
    border: { type: "solid", color: C.line, pt: 0.75 },
    margin: [5, 10, 5, 10],
  });

  if (d.note) {
    const ny = BODY_Y + tblCardH - noteH;
    s.addShape(pres.shapes.RECTANGLE, {
      x: MX + 0.02,
      y: ny,
      w: CW - 0.04,
      h: noteH - 0.02,
      fill: { color: C.subtle },
      line: { color: C.line, pt: 0.5 },
    });
    s.addText(addInlineRuns(d.note, { fontFace: FONT_SANS, fontSize: 10.0, color: C.muted }), {
      x: MX + 0.22,
      y: ny + 0.06,
      w: CW - 0.44,
      h: noteH - 0.12,
      valign: "middle",
      lineSpacingMultiple: 1.2,
      margin: 0,
      wrap: true,
    });
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildDemoSplit(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const scrGap = 0.22;
  const scrW = (CW - scrGap) / 2;
  const scrH = 3.55;
  d.screens.forEach((sc, i) => {
    addFigureBox(pres, s, sc.src, MX + i * (scrW + scrGap), BODY_Y, scrW, scrH, sc.caption);
  });

  const capY = BODY_Y + scrH + 0.18;
  const capH = BODY_Y + BODY_H - capY;
  const capGap = 0.20;
  const capW = (CW - capGap * 2) / 3;
  d.capabilities.forEach((c, i) => {
    const cx = MX + i * (capW + capGap);
    addCard(pres, s, cx, capY, capW, capH);
    s.addText(c.eyebrow.toUpperCase(), {
      x: cx + 0.18,
      y: capY + 0.14,
      w: capW - 0.36,
      h: 0.18,
      fontFace: FONT_BRAND,
      fontSize: 8.0,
      bold: true,
      charSpacing: 0.8,
      color: C.muted,
      margin: 0,
    });
    s.addText(c.title, {
      x: cx + 0.18,
      y: capY + 0.34,
      w: capW - 0.36,
      h: 0.28,
      fontFace: FONT_SANS,
      fontSize: 12.2,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    s.addText(addInlineRuns(c.text, { fontFace: FONT_SANS, fontSize: 10.2, color: C.inkSoft }), {
      x: cx + 0.18,
      y: capY + 0.65,
      w: capW - 0.36,
      h: capH - 0.74,
      valign: "top",
      lineSpacingMultiple: 1.2,
      margin: 0,
      wrap: true,
    });
  });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildRoadmap(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const hasStrip = !!d.strip;
  const listH = hasStrip ? BODY_H - 0.74 : BODY_H;
  const gap = 0.15;
  const count = d.items.length;
  const maxRowH = 1.15;
  const rowH = Math.min(maxRowH, (listH - gap * (count - 1)) / count);
  const totalH = rowH * count + gap * (count - 1);
  let ry = BODY_Y + (listH - totalH) / 2;

  d.items.forEach((it, idx) => {
    addCard(pres, s, MX, ry, CW, rowH);
    // Number badge
    const nb = 0.38;
    addCard(pres, s, MX + 0.20, ry + (rowH - nb) / 2, nb, nb, { fill: C.subtle, border: C.line, radius: 0.05 });
    s.addText(String(idx + 1).padStart(2, "0"), {
      x: MX + 0.20,
      y: ry + (rowH - nb) / 2,
      w: nb,
      h: nb,
      fontFace: FONT_MONO,
      fontSize: 10.5,
      bold: true,
      color: C.ink,
      align: "center",
      valign: "middle",
      margin: 0,
    });

    // Issue + evidence
    s.addText(
      [
        ...addInlineRuns(it.title, { fontFace: FONT_SANS, fontSize: 11.8, bold: true, color: C.ink }),
        { text: "\n", options: { fontSize: 4 } },
        ...addInlineRuns(it.evidence, { fontFace: FONT_SANS, fontSize: 9.8, color: C.muted }),
      ],
      {
        x: MX + 0.78,
        y: ry + 0.10,
        w: 4.65,
        h: rowH - 0.20,
        valign: "middle",
        lineSpacingMultiple: 1.2,
        margin: 0,
        wrap: true,
      }
    );

    // Action
    s.addText(
      [
        { text: (it.actionLabel || "Tindak lanjut:") + " ", options: { fontFace: FONT_SANS, fontSize: 10.4, bold: true, color: C.ink } },
        ...addInlineRuns(it.action, { fontFace: FONT_SANS, fontSize: 10.4, color: C.inkSoft }),
      ],
      {
        x: MX + 5.65,
        y: ry + 0.10,
        w: 4.80,
        h: rowH - 0.20,
        valign: "middle",
        lineSpacingMultiple: 1.22,
        margin: 0,
        wrap: true,
      }
    );

    // Status pill
    const pw = 1.32;
    addPill(pres, s, MX + CW - 0.20 - pw, ry + (rowH - 0.27) / 2, pw, it.status, it.tone || "neutral", 0.27);
    ry += rowH + gap;
  });

  if (hasStrip) {
    const sy = BODY_Y + BODY_H - 0.56;
    addCard(pres, s, MX, sy, CW, 0.56, { fill: C.subtle, border: C.line, radius: 0.06 });
    const bw = d.strip.badge ? measurePillW(d.strip.badge, 9.0) : 0;
    s.addText(addInlineRuns(d.strip.text, { fontFace: FONT_SANS, fontSize: 10.6, color: C.inkSoft }), {
      x: MX + 0.22,
      y: sy + 0.06,
      w: CW - bw - 0.56,
      h: 0.44,
      valign: "middle",
      margin: 0,
      wrap: true,
    });
    if (d.strip.badge) {
      addPill(pres, s, MX + CW - 0.20 - bw, sy + 0.145, bw, d.strip.badge, d.strip.tone || "teal", 0.27);
    }
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildConclusion(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const gap = 0.24;
  const cardW = (CW - gap * 2) / 3;
  const cardH = 3.45;
  d.takeaways.forEach((t, i) => {
    const x = MX + i * (cardW + gap);
    addCard(pres, s, x, BODY_Y, cardW, cardH);
    s.addText("0" + (i + 1), {
      x: x + 0.26,
      y: BODY_Y + 0.28,
      w: 1.0,
      h: 0.46,
      fontFace: FONT_MONO,
      fontSize: 22,
      bold: true,
      color: C.olive,
      margin: 0,
    });
    s.addText(t.title, {
      x: x + 0.26,
      y: BODY_Y + 0.86,
      w: cardW - 0.52,
      h: 0.54,
      fontFace: FONT_SANS,
      fontSize: 14.2,
      bold: true,
      color: C.ink,
      lineSpacingMultiple: 1.18,
      margin: 0,
      wrap: true,
    });
    s.addText(addInlineRuns(t.text, { fontFace: FONT_SANS, fontSize: 11.4, color: C.inkSoft }), {
      x: x + 0.26,
      y: BODY_Y + 1.48,
      w: cardW - 0.52,
      h: 1.25,
      valign: "top",
      lineSpacingMultiple: 1.30,
      margin: 0,
      wrap: true,
    });
    if (t.metric) {
      const pw = measurePillW(t.metric, 9.0);
      addPill(pres, s, x + 0.26, BODY_Y + cardH - 0.54, pw, t.metric, t.tone || "teal", 0.28);
    }
  });

  // Q&A bar (stays on screen during discussion)
  const qy = BODY_Y + cardH + 0.28;
  const qh = BODY_Y + BODY_H - qy;
  addCard(pres, s, MX, qy, CW, qh, { fill: C.subtle, border: C.lineStrong, radius: 0.06 });
  s.addText(d.qa.title, {
    x: MX + 0.28,
    y: qy + 0.28,
    w: 5.8,
    h: 0.34,
    fontFace: FONT_SANS,
    fontSize: 15.0,
    bold: true,
    color: C.ink,
    margin: 0,
  });
  s.addText(d.qa.subtitle, {
    x: MX + 0.28,
    y: qy + 0.66,
    w: 5.8,
    h: 0.46,
    fontFace: FONT_SANS,
    fontSize: 10.6,
    color: C.muted,
    lineSpacingMultiple: 1.22,
    margin: 0,
    wrap: true,
  });
  s.addShape(pres.shapes.LINE, {
    x: MX + 6.32,
    y: qy + 0.26,
    w: 0,
    h: qh - 0.52,
    line: { color: C.lineStrong, pt: 0.75 },
  });
  s.addText(
    addInlineRuns(d.qa.identity, { fontFace: FONT_SANS, fontSize: 10.8, color: C.inkSoft }),
    {
      x: MX + 6.62,
      y: qy + 0.24,
      w: CW - 6.90,
      h: qh - 0.48,
      valign: "middle",
      lineSpacingMultiple: 1.32,
      margin: 0,
      wrap: true,
    }
  );

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildReferences(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const cols = 2;
  const rows = Math.ceil(d.refs.length / cols);
  const gx = 0.26;
  const gy = 0.16;
  const rw = (CW - gx) / 2;
  const rh = Math.min(1.06, (BODY_H - gy * Math.max(0, rows - 1)) / Math.max(1, rows));

  d.refs.forEach((r, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = MX + col * (rw + gx);
    const y = BODY_Y + row * (rh + gy);
    addCard(pres, s, x, y, rw, rh, { fill: C.surface, border: C.line, radius: 0.05 });
    s.addText(`[${idx + 1}]`, {
      x: x + 0.16,
      y: y + 0.14,
      w: 0.42,
      h: 0.26,
      fontFace: FONT_MONO,
      fontSize: 10.2,
      bold: true,
      color: C.olive,
      margin: 0,
    });
    s.addText(
      [
        { text: r.authors + ' ("', options: { fontFace: FONT_SANS, fontSize: 10.0, color: C.inkSoft } },
        { text: r.title, options: { fontFace: FONT_SANS, fontSize: 10.0, bold: true, color: C.ink } },
        { text: '")', options: { fontFace: FONT_SANS, fontSize: 10.0, color: C.inkSoft } },
        { text: "\n" + r.venue, options: { fontFace: FONT_SANS, fontSize: 9.2, color: C.muted } },
      ],
      {
        x: x + 0.56,
        y: y + 0.12,
        w: rw - 0.72,
        h: rh - 0.22,
        valign: "top",
        lineSpacingMultiple: 1.24,
        margin: 0,
        wrap: true,
      }
    );
  });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildAppendixA1(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const leftW = 7.15;
  const rightX = MX + leftW + 0.22;
  const rightW = CW - leftW - 0.22;

  // Left compact 8-session table
  addCard(pres, s, MX, BODY_Y, leftW, BODY_H);
  const colPcts = [0.27, 0.11, 0.15, 0.11, 0.12, 0.24];
  const tblHdr = d.tableHeaders.map((h, ci) => ({
    text: h,
    options: {
      bold: true,
      fontFace: FONT_SANS,
      fontSize: 9.2,
      color: C.ink,
      fill: { color: C.subtle },
      align: ci === 2 || ci === 3 || ci === 4 ? "right" : ci === 1 ? "center" : "left",
      valign: "middle",
    },
  }));
  const tblRows = d.tableRows.map((row) =>
    row.map((val, ci) => ({
      text: addInlineRuns(val, { fontFace: ci === 0 ? FONT_MONO : FONT_SANS, fontSize: 9.0, color: ci === 0 ? C.ink : C.inkSoft }),
      options: {
        fill: { color: C.surface },
        align: ci === 2 || ci === 3 || ci === 4 ? "right" : ci === 1 ? "center" : "left",
        valign: "middle",
      },
    }))
  );
  s.addTable([tblHdr, ...tblRows], {
    x: MX + 0.08,
    y: BODY_Y + 0.10,
    w: leftW - 0.16,
    colW: colPcts.map((p) => p * (leftW - 0.16)),
    rowH: [0.40, ...d.tableRows.map(() => 0.48)],
    border: { type: "solid", color: C.line, pt: 0.5 },
    margin: [3, 6, 3, 6],
  });
  s.addShape(pres.shapes.RECTANGLE, {
    x: MX + 0.02,
    y: BODY_Y + BODY_H - 0.62,
    w: leftW - 0.04,
    h: 0.60,
    fill: { color: C.subtle },
    line: { color: C.line, pt: 0.5 },
  });
  s.addText(addInlineRuns(d.note, { fontFace: FONT_SANS, fontSize: 9.4, color: C.muted }), {
    x: MX + 0.18,
    y: BODY_Y + BODY_H - 0.56,
    w: leftW - 0.36,
    h: 0.48,
    valign: "middle",
    margin: 0,
    wrap: true,
  });

  // Right SiK register KV grid
  addCard(pres, s, rightX, BODY_Y, rightW, BODY_H);
  s.addText(d.kvEyebrow.toUpperCase(), {
    x: rightX + 0.22,
    y: BODY_Y + 0.16,
    w: rightW - 0.44,
    h: 0.18,
    fontFace: FONT_BRAND,
    fontSize: 7.8,
    bold: true,
    charSpacing: 0.7,
    color: C.muted,
    margin: 0,
  });
  s.addText(d.kvTitle, {
    x: rightX + 0.22,
    y: BODY_Y + 0.36,
    w: rightW - 0.44,
    h: 0.30,
    fontFace: FONT_SANS,
    fontSize: 13.5,
    bold: true,
    color: C.ink,
    margin: 0,
  });
  const kvCols = 2;
  const kg = 0.10;
  const kw = (rightW - 0.44 - kg) / kvCols;
  const kh = 0.325;
  d.kvItems.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const kx = rightX + 0.22 + col * (kw + kg);
    const ky = BODY_Y + 0.72 + row * (kh + 0.06);
    addCard(pres, s, kx, ky, kw, kh, { fill: C.subtle, border: C.line, radius: 0.04 });
    s.addText(item.k, { x: kx + 0.10, y: ky, w: kw * 0.56, h: kh, fontFace: FONT_MONO, fontSize: 8.6, color: C.muted, valign: "middle", margin: 0 });
    s.addText(item.v, { x: kx + kw * 0.54, y: ky, w: kw * 0.46 - 0.10, h: kh, fontFace: FONT_MONO, fontSize: 8.8, bold: true, color: C.ink, align: "right", valign: "middle", margin: 0 });
  });
  addCallout(pres, s, rightX + 0.22, BODY_Y + BODY_H - 1.12, rightW - 0.44, 0.92, "Catatan", d.kvNote, "olive");

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildAppendixA2(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const gx = 0.22;
  const gy = 0.16;
  const fw = (CW - gx) / 2;
  const fhTop = 2.48;
  const fhBot = BODY_H - fhTop - gy;

  addFigureBox(pres, s, d.figures[0].src, MX, BODY_Y, fw, fhTop, d.figures[0].caption);
  addFigureBox(pres, s, d.figures[1].src, MX + fw + gx, BODY_Y, fw, fhTop, d.figures[1].caption);
  addFigureBox(pres, s, d.figures[2].src, MX, BODY_Y + fhTop + gy, fw, fhBot, d.figures[2].caption);

  // 2x2 QoS Formula cards on bottom right
  const fx0 = MX + fw + gx;
  const fy0 = BODY_Y + fhTop + gy;
  const fg = 0.14;
  const fcw = (fw - fg) / 2;
  const fch = (fhBot - fg - 0.04) / 2;
  d.formulas.forEach((fm, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = fx0 + col * (fcw + fg);
    const fy = fy0 + row * (fch + fg);
    addCard(pres, s, fx, fy, fcw, fch);
    s.addText(fm.name.toUpperCase(), {
      x: fx + 0.16,
      y: fy + 0.15,
      w: fcw - 0.32,
      h: 0.22,
      fontFace: FONT_BRAND,
      fontSize: 8.2,
      bold: true,
      charSpacing: 0.7,
      color: C.olive,
      margin: 0,
    });
    s.addText(fm.expr, {
      x: fx + 0.16,
      y: fy + 0.40,
      w: fcw - 0.32,
      h: fch - 0.50,
      fontFace: FONT_MONO,
      fontSize: 9.4,
      color: C.ink,
      lineSpacingMultiple: 1.32,
      valign: "top",
      margin: 0,
      wrap: true,
    });
  });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

/* =========================================================================
 * DECK 1: Template_Sidang_Progres_PA_PENS.pptx (14 Main + 2 Appendix)
 * ========================================================================= */
async function buildSidangDeck() {
  const pres = newPres(
    "Sidang Progres Proyek Akhir — Sistem Komunikasi UAV–UGV Kebencanaan",
    "Template Sidang Progres PA PENS (Warm Alabaster Light, Canva-ready)"
  );
  const sections = ["Konteks", "Arsitektur", "Implementasi", "Hasil Uji", "Evaluasi & Rencana", "Lampiran"];
  const mainTotal = 14;
  const ch = (sec, idx, src, disp) => ({
    sections,
    activeSection: sec,
    headerInst: "PENS · D4 Teknik Telekomunikasi",
    source: src,
    displayNum: disp || `${String(idx).padStart(2, "0")} / ${mainTotal}`,
    progressPct: (Math.min(idx, mainTotal) / mainTotal) * 100,
  });

  // 01 Cover
  buildCover(pres, {
    badge: "Sidang Progres Proyek Akhir",
    eyebrow: "PROGRES BAB 1–4 · EVALUASI DUAL-HOP WSN → UGV → UAV",
    title: "Sistem Komunikasi Antara Unmanned Aerial Vehicle (UAV) dan Unmanned Ground Vehicle (UGV) untuk Koordinasi Respons Kebencanaan",
    lead: "Evaluasi arsitektur komunikasi dual-hop Wi-Fi 2,4 GHz UDP dan radio telemetri Holybro SiK 433 MHz berbasis rekaman perangkat keras aktual.",
    authorLabel: "Mahasiswa Penyusun",
    author: "Arya Pradhana Nugroho",
    authorId: "NRP. 2223600011",
    advisors: [
      { name: "Dr.\u00a0Ir.\u00a0Prima Kristalina, M.T.", id: "NIP. 196505251990032001", role: "Pembimbing 1" },
      { name: "Febby Ronaldo, S.Tr.T., M.Tr.Kom.", id: "NIP. 199802142025061009", role: "Pembimbing 2" },
    ],
    dateLabel: "Tahun",
    dateValue: "2026",
    location: "Surabaya, Indonesia",
    notes: "Pembukaan sidang progres (maks. 30 detik). Sampaikan judul resmi PA, fokus komunikasi dual-hop WSN–UGV–UAV, dan progres Bab 1–4 pada 8 sesi lapangan terkurasi.",
  });

  // 02 Konteks & Batasan
  buildTwoCol(
    pres,
    {
      kicker: "Latar Belakang & Ruang Lingkup",
      title: "Infrastruktur darat yang lumpuh saat bencana menuntut relai dual-hop WSN–UGV–UAV tanpa jaringan tetap.",
      columns: [
        {
          eyebrow: "Permasalahan Lapangan",
          title: "Celah Komunikasi & Kebutuhan Sistem",
          badge: "Bab 1",
          tone: "blue",
          items: [
            { lead: "Akses terputus:", text: "Banjir, longsor, dan gempa sering melumpuhkan jaringan tetap sehingga koordinasi awal melambat." },
            { lead: "Batas daya simpul WSN:", text: "Pengiriman langsung jarak jauh tidak efisien; UGV berperan sebagai relai bergerak di permukaan darat." },
            { lead: "Peluang LOS udara:", text: "UAV pada pita sub-GHz 433 MHz memperluas jangkauan tanpa bergantung pada jaringan seluler." },
            { lead: "Celah uji terpadu:", text: "Validasi langsung dua lompatan Wi-Fi UDP → SiK 433 MHz dengan audit kualitas lintas hop masih terbatas." },
          ],
        },
        {
          eyebrow: "Batasan & Fokus Kajian",
          title: "Ruang Lingkup Proyek Akhir",
          badge: "Terarah",
          tone: "teal",
          items: [
            { lead: "Satu klaster aktif:", text: "3 simpul WSN (SHM, STABILITY, VICTIM) mengirim JSON v1 setiap 1 detik ke UGV-01." },
            { lead: "UAV receive-only:", text: "ESP32 DevKit V1 memverifikasi frame CRC-32 dengan Wi-Fi dan Bluetooth dimatikan permanen." },
            { lead: "Fokus protokol:", text: "Identitas `node_id`/`boot_id`, RAM buffer terkini, penjadwalan round-robin, dan pacing 120 B / 65 ms." },
            { lead: "Proyeksi lanjutan:", text: "Integrasi 2 klaster, SiK Gateway, dan Cloud Server diposisikan sebagai rancangan pengembangan (E4)." },
          ],
        },
      ],
      strip: {
        text: "Metrik dievaluasi dengan **PDR**, **PLR**, **Throughput**, **IAT**, RSSI/SNR (`ATI7`), dan galat CRC/framing. Nilai **OWD** selalu dilaporkan sebagai `NOT MEASURED` karena jam belum sinkron UTC.",
        badge: "Disiplin Data",
        tone: "olive",
      },
      notes: "Tekankan 2 poin utama: alasan pemilihan dual-hop dan batasan tegas agar fokus pengujian tetap objektif.",
    },
    ch("Konteks", 2, "Sumber: Bab 1 Laporan Progres Proyek Akhir PENS.")
  );

  // 03 KPI & Milestone
  buildKpiGrid(
    pres,
    {
      kicker: "Ringkasan Eksekutif Progres",
      title: "Empat subsistem inti telah beroperasi di lapangan dengan 90,3 menit rekaman terkurasi lintas delapan sesi.",
      kpis: [
        { label: "Arsip Terkurasi", value: "8", unit: "sesi", badge: "26 total", tone: "blue", sub: "5.415,35 s (90,3 menit) di PENS & Pasuruan/Bangil" },
        { label: "PDR Hop 1 Optimal", value: "98,27", unit: "%", badge: "E1 Stabil", tone: "teal", sub: "455 pkt valid · RSSI −54 s/d −66 dBm (3\u00a0Des\u00a02026)" },
        { label: "PDR Hop 2 LOS Optimal", value: "99,22", unit: "%", badge: "E3 6 m", tone: "teal", sub: "253/255 frame · tetap >98,9% hingga median 48,4 m" },
        { label: "Framing Error (≤48 m)", value: "0", unit: "frame", badge: "Pacing OK", tone: "olive", sub: "Penyangga HM-TRP 512 B bebas luapan (120 B / 65 ms)" },
      ],
      milestoneTitle: "Peta Kemajuan Komponen Utama",
      milestoneMeta: "Status per Progres Bab 1–4",
      milestones: [
        { name: "3 Simpul WSN (N1–N3)", status: "Selesai", tone: "teal", pct: 100, desc: "SHM, STABILITY, VICTIM · IP `.11`–`.13`, port `4210`–`4212`." },
        { name: "UGV-01 Relai ESP32-S3", status: "Berjalan", tone: "amber", pct: 85, desc: "SoftAP, RAM buffer, SiK TX, OTA LittleFS. MicroSD perlu uji FAT32." },
        { name: "UAV-01 SiK Receiver", status: "Berjalan", tone: "amber", pct: 80, desc: "Dekoder `@SIK|` + CRC-32 siap. Sesi `UAV_JSON:` murni dijadwalkan." },
        { name: "Dashboard Lokal SANCHAR", status: "Selesai", tone: "teal", pct: 95, desc: "Capture UART, analisis Rust/Python, peta GNSS, OTA Wi-Fi." },
        { name: "Laporan Progres Bab 1–4", status: "Selesai", tone: "teal", pct: 100, desc: "58 hlm Typst, Tabel 4.1–4.11, Gambar 4.1–4.8, 9/9 metrik bahasa." },
        { name: "Validasi Akhir (NLOS & E4)", status: "Perlu Data", tone: "danger", pct: 20, desc: "Menunggu uji NLOS, fase diskret E2, & UGV-02 dua klaster." },
      ],
      notes: "Berikan gambaran jujur di awal: sistem sudah berjalan end-to-end dan Bab 1–4 sudah lengkap, sedangkan MicroSD FAT32, UAV_JSON murni, serta NLOS/E4 masih terbuka.",
    },
    ch("Konteks", 3, "Sumber: Rekapitulasi `dashboard.sqlite3` dan Laporan Progres Bab 4 (28 Nov, 30 Nov, 3 Des 2026).")
  );

  // 04 Arsitektur Dual-Hop (figureTop full width)
  buildFigureInsight(
    pres,
    {
      kicker: "Desain Sistem (Bab 3)",
      title: "Pemisahan pita Wi-Fi 2,4 GHz di darat dan radio SiK 433 MHz ke udara menjaga relai tetap tangguh.",
      figure: FIG("fig3-2-system-block-diagram.png"),
      figureTop: true,
      caption: "Gambar 3.2 — Diagram blok ruang lingkup sistem komunikasi dual-hop WSN–UGV–UAV.",
      insightTitle: "Aliran Data End-to-End",
      insights: [
        { lead: "Hop 1 (UDP `:5005`):", text: "3 simpul statis `.11`–`.13` mengirim `594`–`657 B` tiap 1 s ke SoftAP kanal 6." },
        { lead: "Validasi & Buffer UGV:", text: "Pelacakan urut per `(node_id, boot_id)` dengan Latest-State RAM Buffer & antrean MicroSD." },
        { lead: "Hop 2 (`@SIK|`):", text: "Format `@SIK|<CRC32>|<JSON>` dikirim ke UAV-01 mode receive-only tanpa Wi-Fi/BT." },
      ],
      callout: {
        label: "Mengapa Dual-Band?",
        tone: "blue",
        text: "Pemisahan 2,4 GHz (klaster lokal) dan 433 MHz (tautan udara) meniadakan interferensi langsung antarlompatan.",
      },
      notes: "Jelaskan aliran data dari kiri ke kanan: 3 node sensor → UGV-01 sebagai relai cerdas → UAV-01 RX-only → USB UART laptop untuk perekaman SANCHAR.",
    },
    ch("Arsitektur", 4, "Sumber: Laporan Progres Bab 3 (Gambar 3.2 & konfigurasi firmware aktif).")
  );

  // 05 Mitigasi Tabrakan & Pacing
  buildFigureInsight(
    pres,
    {
      kicker: "Mitigasi Tabrakan & Perlindungan Penyangga",
      title: "Pemecahan paket 120 byte tiap 65 ms mencegah luapan penyangga serial 512 byte pada radio SiK.",
      figure: FIG("fig3-5-collision-mitigation-pacing.png"),
      figW: 7.30,
      caption: "Gambar 3.5 — Skema mitigasi tabrakan 3 lapis dan chunked TX pacing.",
      insightTitle: "Mekanisme Perlindungan 3 Lapis",
      metrics: [
        { label: "Ukuran Potongan", value: "120 B / 65 ms" },
        { label: "Spasi Kanal FHSS", value: "79,5 kHz" },
      ],
      insights: [
        { lead: "Akar masalah HM-TRP:", text: "Dengan `RTSCTS=0` dan `ECC=1`, kirim utuh `>512 B` (frame `615`–`665 B`) meluapkan `rx_buf` sekitar byte 533." },
        { lead: "Chunked TX non-blocking:", text: "`stepSiKTxDrain` memecah frame menjadi potongan `120 B` tiap `65 ms` dengan jeda antar-frame `700 ms`." },
        { lead: "Profil 433 MHz 20 kanal:", text: "`S10=20`, `S15=131` pada `433,050`–`434,800 MHz` memberi spasi 79,5 kHz (> GFSK ~76,8 kHz)." },
      ],
      callout: {
        label: "Integritas Frame",
        tone: "teal",
        text: "Poling non-blocking `ATI7` membaca RSSI/Noise/SNR sambil keluar via `ATO`; CRC-32 menyaring paket rusak di UAV.",
      },
      notes: "Jelaskan masalah buffer 512 B HM-TRP yang teratasi oleh pacing 120 B / 65 ms dan profil kanal S10=20, S15=131.",
    },
    ch("Arsitektur", 5, "Sumber: Laporan Progres Bab 3 (`S0`–`S15` identik pada UGV & UAV; lihat Lampiran A1).")
  );

  // 06 Implementasi SANCHAR
  buildDemoSplit(
    pres,
    {
      kicker: "Perangkat Lunak Evaluasi & Pemeliharaan",
      title: "Aplikasi web lokal SANCHAR mengotomatisasi perekaman serial, audit QoS lintas hop, dan pembaruan OTA.",
      screens: [
        { src: FIG("fig3-sanchar-topology.png"), caption: "Topologi live SANCHAR: status 3 simpul WSN, UGV-01, tautan SiK 433 MHz, dan UAV-01." },
        { src: FIG("fig3-sanchar-map.png"), caption: "Peta lintasan GNSS UGV/UAV dan korelasi posisi terhadap kualitas sinyal secara lokal." },
      ],
      capabilities: [
        { eyebrow: "Capture & Schema", title: "Deteksi Peran Otomatis", text: "Satu port USB-UART 115,2 kbps membedakan `TELEMETRY_JSON:`, `SYSTEM_JSON:`, dan `UAV_JSON:` ke CSV & SQLite." },
        { eyebrow: "Mesin Analisis", title: "Audit QoS Rust + Python", text: "Kalkulasi PDR/PLR/Throughput per `boot_id`, cross-check firmware vs logger, dan akselerasi Rust." },
        { eyebrow: "Pemeliharaan", title: "OTA Wi-Fi Berbasis LittleFS", text: "Staging internal flash LittleFS UGV (3,375 MiB), HMAC-SHA256, & verifikasi SHA-256 ke simpul WSN." },
      ],
      notes: "Tekankan bahwa presentasi berfokus pada judul resmi PA PENS. Nama SANCHAR disebut sebagai alat bantu evaluasi lokal pendukung pengukuran Bab 4.",
    },
    ch("Implementasi", 6, "Sumber: Dashboard web lokal SANCHAR (100% offline, font & modul ter-host mandiri).")
  );

  // 07 Tabel Skenario Uji
  buildTable(
    pres,
    {
      kicker: "Desain Eksperimen (Bab 4.1–4.4)",
      title: "Evaluasi lapangan dibagi ke dalam empat skenario berjenjang (E1–E4) di Kampus PENS dan Pasuruan/Bangil.",
      columns: [
        { label: "Skenario", w: 0.21, strong: true },
        { label: "Variabel Utama", w: 0.28 },
        { label: "Keluaran Metrik", w: 0.30 },
        { label: "Status Arsip", w: 0.21, align: "center" },
      ],
      rows: [
        ["**E1** · Satu Klaster (Hop 1)", "Identitas simpul, `boot_id`, `seq`, muatan UDP, waktu terima.", "PDR, PLR, Throughput, med IAT, Wi-Fi RSSI, `tx_ok == seq`.", { pill: "Tersedia (2 sesi)", tone: "teal" }],
        ["**E2** · Mobilitas UGV & Zona", "Posisi GNSS UGV, jarak 2D Hop 1, `connected_mask`, `usable_mask`.", "Transisi `zone_id` (0–7), asosiasi vs siap pakai, PDR gerak.", { pill: "Sebagian (fase A–C)", tone: "amber" }],
        ["**E3** · Jarak UGV–UAV (Hop 2)", "Jarak 2D/3D GNSS, kondisi LOS/NLOS, poling `ATI7` & `uav_ack`.", "PDR, PLR, Throughput SiK, RSSI UGV/UAV, SNR, CRC/framing.", { pill: "Sebagian (5 LOS)", tone: "amber" }],
        ["**E4** · Dua Klaster & Server", "Giliran 2 UGV, identitas 6 simpul, ukuran envelope JSON.", "Keterlacakan 6 sumber, ukuran 3,59–4,21 KB, rasio server.", { pill: "Perlu Data", tone: "danger" }],
        ["**Sub-Evaluasi** · Batas & Korelasi", "`sd_ready`, `sd_queue_dropped`, galat CRC, RSSI–PDR.", "Korelasi Pearson `r`, `R²`, Spearman `ρ`, integritas antrean.", { pill: "Sebagian (SD mati)", tone: "amber" }],
      ],
      note: "Total rekaman terkurasi: **8 sesi** (5.415,35 s) pada **28 Nov 2026** (Pasuruan/Bangil, `−7,6181, 112,8464`), **30 Nov** & **3 Des 2026** (Kampus PENS, `−7,2767, 112,7949`). Nilai sensor sintetis khusus menguji jalur komunikasi.",
      notes: "Sampaikan status arsip secara transparan: E1 lengkap, E2 & E3 sebagian, E4 menunggu perangkat Klaster 2.",
    },
    ch("Hasil Uji", 7, "Sumber: Tabel 4.1 & Tabel 4.4 Laporan Progres Bab 4. Rekap per sesi tersedia di Lampiran A1.")
  );

  // 08 Hasil E1
  buildFigureInsight(
    pres,
    {
      kicker: "Skenario E1 — Hop 1 (WSN → UGV-01)",
      title: "Hop 1 mencapai PDR 97,9%–100% pada sinyal kuat, namun turun ke 60,4%–75,3% saat RSSI marginal.",
      figure: FIG("fig4-5-e1-hop1-pdr-throughput.png"),
      figW: 7.62,
      caption: "Gambar 4.5 — Perbandingan PDR dan Throughput efektif bersama per simpul pada dua sesi E1.",
      insightTitle: "Kontras Dua Rezim Sinyal",
      metrics: [
        { label: "3 Des (N1, N3)", value: "98,27% PDR" },
        { label: "28 Nov (3 Simpul)", value: "65,50% PDR" },
      ],
      insights: [
        { lead: "Sinyal kuat (3 Des, PENS):", text: "455 pkt valid pada −54 s/d −66 dBm (24,8–38,7 m). Med IAT **1.000,0 ms**; Throughput **8.596,20 bit/s**." },
        { lead: "Sinyal marginal (28 Nov):", text: "562 pkt dari 3 simpul pada −85 s/d −89 dBm. PDR turun ke **60,40%–75,28%** akibat jeda putus panjang." },
        { lead: "Catatan grafik panel (b):", text: "Byte dibagi durasi penuh sesi (28 Nov mencakup **635,1 s** fase siaga `zone_id=0`)." },
      ],
      callout: { label: "Inti Temuan E1", tone: "teal", text: "Pada jarak dekat–menengah dengan RSSI > −70 dBm, penerimaan Hop 1 presisi dan nyaris tanpa kehilangan paket." },
      notes: "Siapkan jawaban bila penguji membandingkan Throughput panel (b) dengan Tabel 4.7: sesi 28 Nov memiliki 635,1 s waktu siaga di awal.",
    },
    ch("Hasil Uji", 8, "Sumber: Tabel 4.7 & Gambar 4.5 Bab 4 (`20261203_142301`, `20261128_080927`).")
  );

  // 09 Hasil E2
  buildFigureInsight(
    pres,
    {
      kicker: "Skenario E2 — Mobilitas UGV-01",
      title: "Asosiasi Wi-Fi bertahan hingga 80,8% waktu gerak meski sinyal jatuh di bawah ambang layak −80 dBm.",
      figure: FIG("fig4-6-e2-ugv-mobility-zones.png"),
      figW: 7.62,
      caption: "Gambar 4.6 — Sesi `20261130_160035`: (a) terasosiasi vs siap pakai, (b) lintasan 2D GNSS UGV-01.",
      insightTitle: "Dinamika connected_mask vs usable_mask",
      metrics: [
        { label: "Sesi 153110 PDR", value: "9,07%" },
        { label: "Sesi 160035 PDR", value: "8,15%" },
      ],
      insights: [
        { lead: "Asosiasi bertahan lama:", text: "`zone_id=7` (3 simpul) tercatat **683/953** (71,7%) dan **599/741** (80,8%) sampel pada jarak 0,16–43,37 m." },
        { lead: "Ambang layak tidak terpenuhi:", text: "`usable_mask=7` bernilai **0/953** dan **0/741** karena RSSI < −80 dBm atau umur paket > 3 detik." },
        { lead: "Transisi zona dinamis:", text: "Sesi kedua mencatat 5 kali transisi (`0→1→3→7→3→7`) dengan median RSSI −80 s/d −83 dBm." },
      ],
      callout: { label: "Implikasi Desain", tone: "amber", text: "Pemisahan `connected_mask` dan `usable_mask` mencegah relai menganggap tautan Wi-Fi lemah sebagai siap kirim." },
      notes: "Di lahan terbuka, jarak 40 m belum memutus asosiasi Wi-Fi walau data sudah kedaluwarsa — inilah alasan pemisahan dua mask.",
    },
    ch("Hasil Uji", 9, "Sumber: Tabel 4.8 & Gambar 4.6 Bab 4 (30 Nov 2026, Kampus PENS). Fase diskret A–C: Perlu Data.")
  );

  // 10 Hasil E3
  buildFigureInsight(
    pres,
    {
      kicker: "Skenario E3 — Hop 2 (Radio SiK 433 MHz, LOS)",
      title: "Tautan SiK 433 MHz mempertahankan PDR >98,9% dan nol galat framing hingga median 48,4 m.",
      figure: FIG("fig4-7-e3-hop2-distance-qos.png"),
      figW: 7.62,
      caption: "Gambar 4.7 — Kinerja SiK 433 MHz pada 5 sesi LOS (med 2D 6,0–60,4 m; maks 70,2 m 2D / 78,0 m 3D).",
      insightTitle: "Stabilitas Tautan Udara Sub-GHz",
      metrics: [
        { label: "PDR ≤48,4 m", value: "98,91–99,22%" },
        { label: "Median SNR", value: "56,8–81,6 dB" },
      ],
      insights: [
        { lead: "3 sesi representatif:", text: "Pada 6,0 m (99,22%), 37,9 m (99,19%), dan 48,4 m (98,91%) tercatat **0 framing error** dan 2–7 galat CRC-32." },
        { lead: "Jarak terjauh (60,4 m med):", text: "Sesi `131125` (maks 70,2 m) mencatat PDR **88,17%** (13 CRC, 5 framing) saat RSSI min turun ke −82,3 dBm." },
        { lead: "Sensitivitas sampel kecil:", text: "Sesi `151755` (`expected=52`, 17 sampel GNSS) sangat dipengaruhi 7 paket hilang sehingga PDR 86,54%." },
      ],
      callout: { label: "Inti Temuan E3", tone: "teal", text: "Seluruh frame rusak disaring oleh IEEE 802.3 CRC-32 sebelum dihitung ke Throughput (`1.839–3.488 bit/s`)." },
      notes: "Bandingkan langsung sesi 080927: saat Hop 1 hanya 65,50%, Hop 2 SiK 433 MHz tetap 99,19% PDR dengan 0 framing error.",
    },
    ch("Hasil Uji", 10, "Sumber: Tabel 4.10 & Gambar 4.7 Bab 4 (28 Nov 2026, Pasuruan/Bangil; mekanisme `uav_ack`).")
  );

  // 11 Korelasi RSSI-PDR
  buildFigureInsight(
    pres,
    {
      kicker: "Analisis Korelasi & Audit Keterbatasan",
      title: "Korelasi moderat (r = 0,419) membuktikan mobilitas dan multipath ikut memicu kehilangan paket Hop 1.",
      figure: FIG("fig4-8-cross-session-rssi-pdr.png"),
      figW: 7.05,
      caption: "Gambar 4.8 — Regresi linear median Wi-Fi RSSI terhadap PDR Hop 1 (`n = 24`, `expected ≥ 10`).",
      insightTitle: "Temuan Statistik & Transparansi",
      metrics: [
        { label: "Pearson (n=24)", value: "r = 0,4190" },
        { label: "Determinasi / p", value: "R²=0,176 · p=0,042" },
      ],
      insights: [
        { lead: "RSSI bukan satu-satunya faktor:", text: "Spearman `ρ = 0,1934` (`n=27`: `r = 0,3366`, `p = 0,0861`). Titik gerak E2 jauh di bawah garis regresi." },
        { lead: "Status MicroSD aktual:", text: "26 sesi SQLite mencatat `sd_ready = false` (`sd_write_errors = 0`, `sd_queue_dropped` 2.481–7.958 baris)." },
        { lead: "Catatan penerima UAV:", text: "Sesi 28 Nov memakai `uav_ack` diagnostik agar GNSS dan ACK tersimpan dalam satu berkas sesi." },
      ],
      callout: { label: "Integritas Akademik", tone: "blue", text: "Semua keterbatasan perangkat & data kosong dicatat eksplisit — tanpa interpolasi atau angka fiktif." },
      notes: "Transparansi ilmiah adalah nilai tambah: jelaskan sebab `sd_ready=false` dan `uav_ack` serta rencananya di slide 12.",
    },
    ch("Hasil Uji", 11, "Sumber: Subbab 4.6.4 & 4.7 Laporan Progres Bab 4.")
  );

  // 12 Roadmap Keterbatasan
  buildRoadmap(
    pres,
    {
      kicker: "Agenda Menuju Sidang Akhir",
      title: "Lima celah validasi teridentifikasi jelas dan menjadi target utama pengambilan data tahap akhir.",
      items: [
        { title: "Tangkapan murni ESP32 `UAV_JSON`", evidence: "5 sesi 28 Nov memakai `uav_ack` diagnostik.", action: "Uji ulang memakai ESP32 DevKit V1 RX-only tanpa Wi-Fi/BT via prefiks `UAV_JSON`.", status: "Prioritas 1", tone: "danger" },
        { title: "Penyimpanan MicroSD aktif", evidence: "Seluruh sesi `sd_ready = false` (drop 2.481–7.958).", action: "Pasang MicroSD FAT32 dan verifikasi `sd_ready = true`, `dropped = 0`, `err = 0`.", status: "Prioritas 1", tone: "danger" },
        { title: "E3 NLOS & E2 fase diskret A–C", evidence: "Belum ada sesi NLOS setara & stempel waktu fase.", action: "Rekam E3 NLOS berjarak sepadan dan tandai manual waktu fase A–C E2.", status: "Prioritas 2", tone: "amber" },
        { title: "Metadata antena & alat ukur jarak", evidence: "Jenis antena, tinggi pasang, referensi jarak kosong.", action: "Lengkapi log antena, elevasi, dan jarak meteran untuk analisis Fresnel zone.", status: "Prioritas 2", tone: "amber" },
        { title: "Integrasi dua klaster & Server (E4)", evidence: "Menunggu perakitan UGV-02 & SiK Gateway.", action: "Uji giliran 6 sumber dan validasi ukuran JSON aktual (3,59–4,21 KB).", status: "Menunggu HW", tone: "blue" },
      ],
      strip: {
        text: "Tahap **OTA Wi-Fi UGV → Node** telah bermigrasi ke **LittleFS internal flash** (3,375 MiB) sehingga tidak lagi bergantung MicroSD.",
        badge: "Progres Terbaru",
        tone: "teal",
      },
      notes: "Setiap celah validasi memiliki target angka terukur untuk pengujian lapangan menjelang sidang akhir.",
    },
    ch("Evaluasi & Rencana", 12, "Sumber: Subbab 4.7.3 Laporan Progres Bab 4 & status `OTA_PLAN.md`.")
  );

  // 13 Kesimpulan (bertahan selama Q&A)
  buildConclusion(
    pres,
    {
      kicker: "Kesimpulan Sementara & Sesi Diskusi",
      title: "Arsitektur dual-hop 2,4 GHz + 433 MHz layak mengalirkan data terverifikasi ke tahap akhir.",
      takeaways: [
        { title: "Pacing 120 B / 65 ms Efektif", text: "Chunked TX non-blocking dan profil 20 kanal FHSS menjaga penyangga 512 B HM-TRP bebas luapan dengan 0 framing error hingga median 48,4 m.", metric: "0 Framing Error ≤48 m", tone: "teal" },
        { title: "Keandalan Tautan Terukur", text: "Hop 1 mencapai PDR 97,89%–100% pada sinyal kuat (−54 s/d −66 dBm), sedangkan Hop 2 SiK 433 MHz mempertahankan PDR 98,91%–99,22% (LOS).", metric: "PDR Hop 2 >98,9%", tone: "teal" },
        { title: "Transparansi & Kesiapan Uji", text: "Korelasi moderat RSSI–PDR (`r = 0,4190`), OWD `NOT MEASURED`, serta 5 celah validasi (UAV_JSON, MicroSD, NLOS, metadata, E4) telah terpetakan.", metric: "8 Sesi · 90,3 Menit", tone: "blue" },
      ],
      qa: {
        title: "Kesimpulan — Siap Diskusi & Tanya Jawab",
        subtitle: "Slide ini tetap ditampilkan selama sesi Q&A. Rincian sesi dan register radio tersedia di Lampiran A1–A2.",
        identity: "**Arya Pradhana Nugroho** · NRP `2223600011`\nPembimbing: Dr.\u00a0Ir.\u00a0Prima Kristalina, M.T. & Febby Ronaldo, S.Tr.T., M.Tr.Kom.",
      },
      notes: "Biarkan slide ini tetap tampil selama tanya jawab. Lompat ke Lampiran A1 atau A2 jika penguji meminta rincian sesi atau register EEPROM SiK.",
    },
    ch("Evaluasi & Rencana", 13, "Politeknik Elektronika Negeri Surabaya · Proyek Akhir D4 Teknik Telekomunikasi 2026.")
  );

  // 14 Daftar Pustaka
  buildReferences(
    pres,
    {
      kicker: "Daftar Pustaka Utama",
      title: "Referensi kunci yang mendasari perancangan arsitektur komunikasi dan evaluasi kinerja.",
      refs: [
        { authors: "BNPB", title: "Lompatan Teknologi Drone: Menembus Batas Mitigasi dan Respons Bencana di Indonesia", venue: "bnpb.go.id, 2026 (diakses 19 Juni 2026)." },
        { authors: "I. Munasinghe, A. Perera, dan R. C. Deo", title: "A Comprehensive Review of UAV–UGV Collaboration: Advancements and Challenges", venue: "J. Sens. Actuator Netw., vol. 13, no. 6, hal. 81, 2024." },
        { authors: "A. Girma dkk.", title: "IoT-Enabled Autonomous System Collaboration for Disaster-Area Management", venue: "IEEE/CAA J. Autom. Sinica, vol. 7, no. 5, hal. 1249–1262, 2020." },
        { authors: "P. Saxena dan G. M. Phade", title: "Deep Reinforcement Learning-Based Routing Framework for Bidirectional Communication in UAV–UGV Networks", venue: "Cognitive Robotics, vol. 5, hal. 249–259, 2025." },
        { authors: "D. Korniienko dkk.", title: "Intelligent UAV–UGV–SN Systems for Monitoring and Avoiding Wildfires in Context of Sustainable Development", venue: "Sustainability, vol. 18, no. 8, hal. 3908, 2026." },
        { authors: "V. A. Memos dan K. E. Psannis", title: "Optimized UAV-Based Data Collection from MWSNs", venue: "ICT Express, vol. 9, no. 1, hal. 29–33, 2023." },
        { authors: "H. Hydher dkk.", title: "UAV Deployment in WSN System for Emergency/Remote Area Applications", venue: "Computer Networks, vol. 257, 110977, 2025." },
        { authors: "E. D. Wardihani dkk.", title: "Analysis of Propagation Characteristics in Unmanned Aerial Vehicle (UAV) System", venue: "IJASEIT, vol. 13, no. 6, hal. 2354–2360, 2023." },
      ],
      notes: "8 rujukan inti dari Bab 1. Selengkapnya 36 referensi IEEE tersedia di Laporan Progres PA.",
    },
    ch("Evaluasi & Rencana", 14, "Selengkapnya (36 rujukan IEEE) tercantum pada Daftar Pustaka Laporan Progres Proyek Akhir.")
  );

  // A1 Lampiran Data Sesi & Register SiK
  buildAppendixA1(
    pres,
    {
      kicker: "Lampiran Teknis — Data Sesi & Radio",
      title: "Rekap delapan sesi lapangan terkurasi dan profil register Holybro SiK 433 MHz.",
      tableHeaders: ["ID Sesi", "Sken.", "Durasi (s)", "Telm.", "SiK", "Catatan"],
      tableRows: [
        ["20261128_080927", "E1+E3", "935,63", "562", "818", "3 simpul + 174 ack"],
        ["20261128_124711", "E3", "740,32", "230", "642", "LOS 6,0 m med"],
        ["20261128_130401", "E3", "322,05", "351", "388", "LOS 48,4 m med"],
        ["20261128_131125", "E3", "290,38", "472", "322", "LOS 60,4 m med"],
        ["20261128_151755", "E3", "975,85", "160", "690", "LOS 46,4 m med"],
        ["20261130_153110", "E2", "1.055,91", "197", "690", "Gerak UGV #1"],
        ["20261130_160035", "E2", "803,46", "132", "513", "Gerak UGV #2"],
        ["20261203_142301", "E1", "291,75", "455", "257", "2 simpul stabil"],
      ],
      note: "Total 8 sesi = **5.415,35 s** (90,3 menit). Berkas asli utuh di `results/raw_data/multi_node_telemetry/`.",
      kvEyebrow: "Holybro SiK HM-TRP · UGV & UAV Identik",
      kvTitle: "Profil Register S0–S15",
      kvItems: [
        { k: "S0 FORMAT", v: "26" }, { k: "S1 SERIAL", v: "57 (57,6k)" },
        { k: "S2 AIR_SPEED", v: "64 kbps" }, { k: "S3 NETID", v: "80" },
        { k: "S4 TXPOWER", v: "20 dBm" }, { k: "S5 ECC", v: "1 (aktif)" },
        { k: "S6 MAVLINK", v: "0" }, { k: "S7 OPPRESEND", v: "1" },
        { k: "S8 MIN_FREQ", v: "433050 kHz" }, { k: "S9 MAX_FREQ", v: "434800 kHz" },
        { k: "S10 CHANNELS", v: "20" }, { k: "S11 DUTY", v: "100%" },
        { k: "S12 LBT_RSSI", v: "0" }, { k: "S13 MANCHESTER", v: "0" },
        { k: "S14 RTSCTS", v: "0" }, { k: "S15 MAX_WIN", v: "131 ms" },
      ],
      kvNote: "Spasi kanal: `(434800 − 433050) / (20 + 2) = 79,5 kHz` (> GFSK 64 kbps ~76,8 kHz). Profil lama `50/33` merusak sinkronisasi.",
      notes: "Lampiran pendukung tanya jawab untuk parameter EEPROM radio SiK dan rekap 8 sesi.",
    },
    ch("Lampiran", 15, "Lampiran A1 — Ditampilkan bila penguji menanyakan rincian sesi atau parameter EEPROM SiK.", "A1")
  );

  // A2 Lampiran Diagram Skenario & Rumus QoS
  buildAppendixA2(
    pres,
    {
      kicker: "Lampiran Teknis — Skenario & Rumus QoS",
      title: "Visualisasi skenario lapangan E1–E3 dan formula baku evaluasi kinerja jaringan.",
      figures: [
        { src: FIG("fig4-1-scenario-e1-cluster.png"), caption: "Gambar 4.1 — Skenario E1 (1 klaster Hop 1)." },
        { src: FIG("fig4-2-scenario-e2-ugv-mobility.png"), caption: "Gambar 4.2 — Skenario E2 (mobilitas UGV)." },
        { src: FIG("fig4-3-scenario-e3-ugv-uav-range.png"), caption: "Gambar 4.3 — Skenario E3 (LOS vs rencana NLOS)." },
      ],
      formulas: [
        { name: "PDR & PLR (per boot_id)", expr: "PDR = unique_RX / N_exp × 100%\nN_exp = seq_max − seq_min + 1\nPLR = 100% − PDR" },
        { name: "Throughput", expr: "TP = Σ(byte_valid × 8) / durasi_s\nSatuan: bit/s (data valid)" },
        { name: "Konversi dBm ATI7", expr: "dBm = (raw / 1,9) − 127\nSNR = RSSI − Noise Floor" },
        { name: "One-Way Delay (OWD)", expr: "NOT MEASURED\n(jam belum sinkron UTC)" },
      ],
      notes: "Lampiran skenario geometris E1–E3 dan rumus baku yang dipakai identik pada firmware, dashboard, dan laporan Bab 4.",
    },
    ch("Lampiran", 16, "Lampiran A2 — Skenario eksperimen E1–E3 dan formula metrik QoS.", "A2")
  );

  const outPath = path.join(OUT_DIR, "Template_Sidang_Progres_PA_PENS.pptx");
  await pres.writeFile({ fileName: outPath });
  console.log("[pptx]", path.basename(outPath));
}

/* =========================================================================
 * DECK 2: Template_Bimbingan_Progres_PA_PENS.pptx (7 Slides)
 * ========================================================================= */
async function buildBimbinganDeck() {
  const pres = newPres(
    "Bimbingan Progres Proyek Akhir — Pertemuan Rutin",
    "Template Bimbingan Progres PA PENS (Warm Alabaster Light, Canva-ready)"
  );
  const sections = ["Ringkasan", "Hasil Terbaru", "Kendala & Arahan", "Rencana"];
  const total = 7;
  const ch = (sec, idx, src) => ({
    sections,
    activeSection: sec,
    headerInst: "PENS · Bimbingan Progres PA",
    source: src,
    displayNum: `${String(idx).padStart(2, "0")} / ${String(total).padStart(2, "0")}`,
    progressPct: (idx / total) * 100,
  });

  buildCover(pres, {
    badge: "Bimbingan Progres · Pekanan",
    eyebrow: "DUAL-HOP WSN → UGV → UAV · PROGRES PROYEK AKHIR",
    title: "Sistem Komunikasi Antara Unmanned Aerial Vehicle (UAV) dan Unmanned Ground Vehicle (UGV) untuk Koordinasi Respons Kebencanaan",
    lead: "Laporan singkat pencapaian pekan berjalan, temuan pengujian terbaru, dan poin keputusan yang membutuhkan arahan dosen pembimbing.",
    authorLabel: "Mahasiswa",
    author: "Arya Pradhana Nugroho",
    authorId: "NRP. 2223600011",
    advisors: [
      { name: "Dr.\u00a0Ir.\u00a0Prima Kristalina, M.T.", id: "NIP. 196505251990032001", role: "Pembimbing 1" },
      { name: "Febby Ronaldo, S.Tr.T., M.Tr.Kom.", id: "NIP. 199802142025061009", role: "Pembimbing 2" },
    ],
    dateLabel: "Tanggal Bimbingan",
    dateValue: "30 Des 2026",
    location: "Ruang Bimbingan / Daring",
    notes: "Template bimbingan mingguan. Perbarui tanggal, badge pertemuan, dan angka terbaru langsung di PowerPoint atau Canva.",
  });

  buildKpiGrid(
    pres,
    {
      kicker: "Status Pekerjaan Pekan Berjalan",
      title: "OTA LittleFS, laporan progres Bab 4, dan delapan sesi terkurasi telah siap ditinjau pada bimbingan ini.",
      kpis: [
        { label: "Bab 4 Progress Report", value: "9/9", badge: "Lulus", tone: "teal", sub: "Metrik bahasa akademik & kompilasi Typst 58 hlm (0 warning)" },
        { label: "Sesi Lapangan Valid", value: "8", unit: "sesi", badge: "90,3 mnt", tone: "blue", sub: "Total 5.415,35 s terkurasi dari 26 sesi di SQLite" },
        { label: "Staging OTA UGV", value: "3,38", unit: "MiB", badge: "LittleFS", tone: "olive", sub: "Internal flash dikompilasi tanpa bergantung MicroSD" },
        { label: "PDR Hop 2 ≤48 m", value: "98,9", unit: "%+", badge: "LOS", tone: "teal", sub: "0 framing error berkat pacing 120 B tiap 65\u00a0ms" },
      ],
      milestoneTitle: "Daftar Periksa Target Pekan Ini",
      milestoneMeta: "Perbarui status sesuai capaian mingguan",
      milestones: [
        { name: "Migrasi OTA UGV → LittleFS", status: "Build OK", tone: "teal", pct: 90, desc: "Siap flash USB & uji bangku ke satu node WSN." },
        { name: "Penyusunan Bab 4 Typst", status: "Selesai", tone: "teal", pct: 100, desc: "Tabel 4.1–4.11, Gambar 4.1–4.8, audit visual lulus." },
        { name: "Uji Ulang UAV_JSON Murni", status: "Terjadwal", tone: "amber", pct: 25, desc: "Menunggu sesi ESP32 DevKit V1 RX-only di lapangan." },
      ],
      notes: "Fokus 2 menit pada perubahan nyata sejak bimbingan sebelumnya.",
    },
    ch("Ringkasan", 2, "Sumber: `AGENT_LOG.md`, `OTA_PLAN.md`, dan Laporan Progres Bab 4.")
  );

  buildFigureInsight(
    pres,
    {
      kicker: "Highlight Eksperimen / Perubahan Teknis",
      title: "Tautan SiK 433 MHz menjaga PDR >98,9% hingga median 48,4 m sebelum galat mulai naik pada 60,4 m.",
      figure: FIG("fig4-7-e3-hop2-distance-qos.png"),
      figW: 7.45,
      caption: "Ganti gambar ini setiap pekan sesuai hasil uji terbaru (saat ini: Gambar 4.7 — E3 Hop 2).",
      insightTitle: "3 Poin Kunci untuk Dibahas",
      metrics: [
        { label: "Sesi 6 m – 48 m", value: "0 Frame Err" },
        { label: "Jarak 2D Maks.", value: "70,17 m" },
      ],
      insights: [
        { lead: "Bukti utama:", text: "Pada 6,0 m (99,22%), 37,9 m (99,19%), dan 48,4 m (98,91%), pacing 120 B/65 ms sukses mencegah luapan." },
        { lead: "Batas kerja saat ini:", text: "Di 60,4 m median (maks 70,2 m), PDR turun ke 88,17% dengan 13 CRC error dan 5 framing error." },
        { lead: "Kebutuhan penguatan:", text: "Perlu pembanding kondisi NLOS pada jarak setara dan pencatatan tinggi/jenis antena." },
      ],
      callout: { label: "Fokus Diskusi", tone: "blue", text: "Apakah rentang jarak uji LOS (hingga 70 m) sudah memadai, atau perlu diperluas ke >100 m dengan antena terukur?" },
      notes: "Slide paling sering diperbarui setiap minggu: cukup ganti gambar grafik dan 3 poin ringkas.",
    },
    ch("Hasil Terbaru", 3, "Sumber: Sesi 28 Nov 2026 (`results/raw_data/multi_node_telemetry/`). OWD: `NOT MEASURED`.")
  );

  buildTwoCol(
    pres,
    {
      kicker: "Evaluasi Jujur Pekan Ini",
      title: "Jalur OTA internal flash dan analisis Bab 4 siap, sementara MicroSD dan `UAV_JSON:` masih perlu uji ulang.",
      columns: [
        {
          eyebrow: "Berjalan Sesuai Rencana",
          title: "Sudah Terverifikasi",
          badge: "OK",
          tone: "teal",
          items: [
            { lead: "Kompilasi OTA LittleFS:", text: "UGV-01 berhasil dibangun (Flash 25,8%, RAM 19,5%) tanpa ketergantungan MicroSD." },
            { lead: "Test suite dashboard:", text: "66/70 pengujian Python lulus (6/6 `test_ota.py`), `npm run check` bersih, `impeccable detect` = `[]`." },
            { lead: "Grafik & tabel Bab 4:", text: "4 diagram Draw.io, 4 grafik Matplotlib, dan 13 halaman Bab 4 lulus audit visual." },
          ],
        },
        {
          eyebrow: "Perlu Perhatian",
          title: "Anomali / Data Belum Lengkap",
          badge: "Tindak Lanjut",
          tone: "amber",
          items: [
            { lead: "Status MicroSD:", text: "Seluruh arsip mencatat `sd_ready = false` (`sd_queue_dropped` 2.481–7.958 baris)." },
            { lead: "Penerima UAV:", text: "Sesi 28 Nov memakai `uav_ack` diagnostik; tangkapan murni `UAV_JSON:` masih kosong." },
            { lead: "Unit test lama:", text: "4 tes Python error karena 3 folder arsip lokal lawas sudah tidak ada di disk." },
          ],
        },
      ],
      notes: "Format 2 kolom memudahkan dosen melihat progres terukur sekaligus risiko yang sedang ditangani.",
    },
    ch("Hasil Terbaru", 4, "Sumber: Status build `pio run`, `unittest`, dan `dashboard.sqlite3`.")
  );

  buildRoadmap(
    pres,
    {
      kicker: "Keputusan yang Diharapkan",
      title: "Tiga pertanyaan kunci membutuhkan arahan dosen sebelum pengambilan data tahap akhir.",
      items: [
        { title: "Target jarak & skenario NLOS E3", evidence: "Data LOS saat ini menjangkau median 6–60,4 m (maks 70,2 m).", action: "Konfirmasi apakah uji NLOS cukup di 2–3 titik (mis. 20 m, 40 m, 60 m) di sekitar kampus PENS.", actionLabel: "Usulan:", status: "Butuh Arahan", tone: "amber" },
        { title: "Cakupan Skenario E4 pada Sidang Akhir", evidence: "Perangkat UGV-02 & SiK Gateway belum dirakit.", action: "Konfirmasi apakah E4 tetap rancangan konseptual atau perlu prototipe minimal.", actionLabel: "Usulan:", status: "Butuh Arahan", tone: "amber" },
        { title: "Protokol dokumentasi uji lapangan baru", evidence: "Metadata antena, elevasi, dan waktu fase E2 belum ada.", action: "Tetapkan lembar catatan manual (tinggi antena, jarak meteran, waktu fase A–C).", actionLabel: "Usulan:", status: "Siap Jalan", tone: "blue" },
      ],
      strip: {
        text: "Setelah keputusan disepakati, catat langsung arahan dosen di slide ke-7 atau di `AGENT_LOG.md` untuk pertemuan pekan depan.",
        badge: "Diskusi",
        tone: "olive",
      },
      notes: "Minta keputusan eksplisit untuk setiap poin agar pekerjaan pekan depan terarah.",
    },
    ch("Kendala & Arahan", 5, "Sumber: Evaluasi Bab 4 Laporan Progres & `OTA_PLAN.md`.")
  );

  buildTable(
    pres,
    {
      kicker: "Rencana Kerja Pekan Depan",
      title: "Empat langkah terukur disiapkan untuk diselesaikan sebelum pertemuan bimbingan berikutnya.",
      columns: [
        { label: "Tugas / Aksi", w: 0.30, strong: true },
        { label: "Output Konkret", w: 0.26 },
        { label: "Kriteria Selesai", w: 0.28 },
        { label: "Status", w: 0.16, align: "center" },
      ],
      rows: [
        ["Flash USB UGV & uji bangku OTA LittleFS", "Log `OTA_STATUS` & 2 uji kirim node", "`fs=1`, auto-cleanup aktif, node naik versi", { pill: "Pekan Ini", tone: "olive" }],
        ["Pasang MicroSD FAT32 pada UGV-01", "1 sesi uji tulis stabil ≥10 menit", "`sd_ready = true`, `sd_queue_dropped = 0`", { pill: "Pekan Ini", tone: "olive" }],
        ["Rekam ulang E3 memakai `UAV_JSON:` murni", "1 set log LOS + 1 set log NLOS", "CRC-32 terverifikasi, Wi-Fi/BT UAV mati", { pill: "Pekan +1", tone: "blue" }],
        ["Uji E2 berstempel waktu fase A–C", "CSV log + lembar waktu manual", "Waktu masuk/keluar zona terukur presisi", { pill: "Pekan +2", tone: "blue" }],
      ],
      note: "Seluruh berkas rekaman baru diarsipkan ke `results/raw_data/multi_node_telemetry/` tanpa menimpa data lama.",
      notes: "Konfirmasi urutan prioritas bersama pembimbing.",
    },
    ch("Rencana", 6, "Sumber: Penjadwalan kerja lanjutan Progres PA PENS.")
  );

  buildConclusion(
    pres,
    {
      kicker: "Konfirmasi Akhir Bimbingan",
      title: "Ringkasan tindak lanjut dan catatan arahan dosen pembimbing.",
      takeaways: [
        { title: "Hasil Terkonfirmasi", text: "OTA LittleFS siap uji bangku, laporan progres Bab\u00a01–4 terkompilasi bersih, dan 8 sesi arsip telah terdokumentasi jujur.", metric: "Bab 1–4 Siap", tone: "teal" },
        { title: "Fokus Uji Terdekat", text: "Validasi bench OTA LittleFS tanpa MicroSD, disusul pemasangan MicroSD FAT32 dan pengambilan log `UAV_JSON:` murni.", metric: "Target Utama", tone: "olive" },
        { title: "Catatan Hasil Bimbingan", text: "[Isi poin arahan/revisi dari dosen pembimbing setelah sesi selesai untuk arsip pertemuan berikutnya.]", metric: "Untuk Diisi", tone: "blue" },
      ],
      qa: {
        title: "Terima Kasih atas Arahan & Masukannya",
        subtitle: "Siap menerima saran teknis untuk penyempurnaan pengujian tahap akhir.",
        identity: "**Arya Pradhana Nugroho** · NRP `2223600011`\nD4 Teknik Telekomunikasi · PENS 2026",
      },
      notes: "Gunakan kartu ke-3 untuk mencatat hasil diskusi sebelum pertemuan berakhir.",
    },
    ch("Rencana", 7, "Bimbingan Progres Proyek Akhir — Politeknik Elektronika Negeri Surabaya.")
  );

  const outPath = path.join(OUT_DIR, "Template_Bimbingan_Progres_PA_PENS.pptx");
  await pres.writeFile({ fileName: outPath });
  console.log("[pptx]", path.basename(outPath));
}

/* =========================================================================
 * DECK 3: Katalog_Layout_Template_PA_PENS.pptx (10 Blueprint Slides)
 * ========================================================================= */
async function buildKatalogDeck() {
  const pres = newPres(
    "Katalog Layout Template Presentasi PA PENS",
    "10 Master Layout Siap Salin di PowerPoint & Canva (Warm Alabaster Light)"
  );
  const sections = ["Dasar", "Data & Visual", "Evaluasi", "Penutup"];
  const total = 10;
  const ch = (sec, idx, src) => ({
    sections,
    activeSection: sec,
    headerInst: "Katalog Blueprint Layout",
    source: src,
    displayNum: `${String(idx).padStart(2, "0")} / ${String(total).padStart(2, "0")}`,
    progressPct: (idx / total) * 100,
  });

  buildCover(pres, {
    badge: "Blueprint 01 · Sampul Resmi",
    eyebrow: "CONTOH SAMPUL PENS (EDIT LANGSUNG DI POWERPOINT / CANVA)",
    title: "Judul Resmi Proyek Akhir atau Topik Pertemuan Bimbingan Ditulis Ringkas di Sini",
    lead: "Subjudul 1–2 kalimat menjelaskan cakupan presentasi, konteks pengujian, atau fokus bahasan pertemuan.",
    authorLabel: "Penyusun",
    author: "Nama Mahasiswa",
    authorId: "NRP. XXXXXXXXXX",
    advisors: [
      { name: "Nama Pembimbing 1, Gelar", id: "NIP. XXXXXXXXXXXXXXXXXX", role: "Pembimbing 1" },
      { name: "Nama Pembimbing 2, Gelar", id: "NIP. XXXXXXXXXXXXXXXXXX", role: "Pembimbing 2" },
    ],
    dateLabel: "Tanggal / Tahun",
    dateValue: "2026",
    location: "Surabaya, Indonesia",
    notes: "Blueprint 01 — Sampul. Semua elemen bersifat native dan tidak di-group agar mudah diedit di Canva.",
  });

  buildSection(
    pres,
    {
      number: "02",
      title: "Pembatas Bagian / Bab Presentasi",
      lead: "Gunakan saat berpindah topik besar (misalnya dari Desain Sistem menuju Hasil Eksperimen) agar penguji mudah mengikuti alur.",
      previewLabel: "Di Bagian Ini",
      points: [
        { lead: "Poin 1:", text: "Gambaran singkat isi subbagian pertama yang akan dibahas." },
        { lead: "Poin 2:", text: "Metrik, bukti grafik, atau keputusan utama pada bagian ini." },
        { lead: "Poin 3:", text: "Keterkaitan menuju bagian berikutnya." },
      ],
      notes: "Blueprint 02 — Pembatas bab.",
    },
    ch("Dasar", 2, "Blueprint 02 · Pembatas Bab")
  );

  buildKpiGrid(
    pres,
    {
      kicker: "Blueprint 03 · KPI + Milestone",
      title: "Empat kartu KPI utama di atas papan pelacak progres milestone.",
      kpis: [
        { label: "Metrik Utama 1", value: "98,5", unit: "%", badge: "Tinggi", tone: "teal", sub: "Penjelasan ringkas konteks angka" },
        { label: "Metrik Utama 2", value: "12", unit: "unit", badge: "Aktif", tone: "blue", sub: "Gunakan NOT MEASURED bila belum diukur" },
        { label: "Metrik Utama 3", value: "3,4", unit: "kbps", badge: "Throughput", tone: "olive", sub: "Selalu gunakan istilah Throughput" },
        { label: "Metrik Utama 4", value: "0", unit: "err", badge: "Bersih", tone: "teal", sub: "Jangan isi 0 untuk data yang belum ada" },
      ],
      milestoneTitle: "Papan Status Milestone (Opsional)",
      milestoneMeta: "3–6 kartu per baris",
      milestones: [
        { name: "Tahap A (Selesai)", status: "Selesai", tone: "teal", pct: 100, desc: "Deskripsi singkat deliverable yang sudah rampung." },
        { name: "Tahap B (Berjalan)", status: "Berjalan", tone: "amber", pct: 65, desc: "Progres saat ini dan item yang masih dikerjakan." },
        { name: "Tahap C (Terbuka)", status: "Perlu Data", tone: "danger", pct: 20, desc: "Alasan tertunda atau prasyarat berikutnya." },
      ],
      notes: "Blueprint 03 — KPI & Milestone.",
    },
    ch("Dasar", 3, "Blueprint 03 · KPI + Milestone")
  );

  buildTwoCol(
    pres,
    {
      kicker: "Blueprint 04 · Dua Kolom",
      title: "Dua kolom seimbang untuk perbandingan konsep, masalah vs batasan, atau berhasil vs kendala.",
      columns: [
        {
          eyebrow: "Kolom Kiri",
          title: "Subjudul Sisi Pertama",
          badge: "Konteks",
          tone: "blue",
          items: [
            { lead: "Poin utama 1:", text: "Tampil langsung tanpa animasi per-poin agar presentasi cepat dan tegas." },
            { lead: "Poin utama 2:", text: "Jaga 1–2 baris per poin agar mudah dipindai penguji dari jarak jauh." },
          ],
          callout: { label: "Sorotan Kiri", tone: "blue", text: "Kotak callout opsional di bagian bawah kartu." },
        },
        {
          eyebrow: "Kolom Kanan",
          title: "Subjudul Sisi Kedua",
          badge: "Validasi",
          tone: "teal",
          items: [
            { lead: "Poin utama 3:", text: "Cocok untuk daftar batasan, asumsi, atau ringkasan temuan." },
            { lead: "Poin utama 4:", text: "Gunakan font monospace untuk `ID`, `IP`, atau register." },
          ],
          callout: { label: "Sorotan Kanan", tone: "teal", text: "Tersedia warna aksen: olive, teal, amber, blue." },
        },
      ],
      strip: { text: "Pita catatan opsional di bagian bawah slide dua kolom.", badge: "Info", tone: "olive" },
      notes: "Blueprint 04 — Dua kolom.",
    },
    ch("Dasar", 4, "Blueprint 04 · Dua Kolom")
  );

  buildFigureInsight(
    pres,
    {
      kicker: "Blueprint 05 · Grafik Kiri + Insight Kanan",
      title: "Tata letak standar hasil akademik: satu grafik di kiri dan interpretasi 'so what' di kanan.",
      figure: FIG("fig4-5-e1-hop1-pdr-throughput.png"),
      figW: 7.62,
      caption: "Ganti gambar dengan klik kanan → Change Picture (PowerPoint) atau seret gambar baru (Canva).",
      insightTitle: "Interpretasi & Temuan",
      metrics: [
        { label: "Ringkasan A", value: "98,27%" },
        { label: "Ringkasan B", value: "65,50%" },
      ],
      insights: [
        { lead: "Pola utama:", text: "Sebutkan angka penting yang langsung mendukung judul slide (Action Title)." },
        { lead: "Anomali / penyebab:", text: "Jelaskan mengapa terjadi perbedaan antar-kondisi secara objektif." },
        { lead: "Relevansi desain:", text: "Kaitkan hasil dengan keputusan teknis atau pengujian berikutnya." },
      ],
      callout: { label: "Inti Temuan", tone: "teal", text: "Satu kalimat tegas yang harus diingat audiens dari grafik ini." },
      notes: "Blueprint 05 — Grafik kiri + interpretasi kanan.",
    },
    ch("Data & Visual", 5, "Blueprint 05 · Grafik Kiri + Insight Kanan")
  );

  buildFigureInsight(
    pres,
    {
      kicker: "Blueprint 06 · Diagram Lebar Atas",
      title: "Tata letak khusus diagram blok atau arsitektur sangat lebar agar semua label tetap terbaca.",
      figure: FIG("fig3-2-system-block-diagram.png"),
      figureTop: true,
      caption: "Gunakan layout ini untuk gambar dengan rasio lebar > 2,5 : 1.",
      insightTitle: "3 Tahap Utama",
      insights: [
        { lead: "Tahap 1:", text: "Penjelasan ringkas blok masukan atau sisi pengirim." },
        { lead: "Tahap 2:", text: "Penjelasan ringkas pemrosesan tengah atau relai." },
        { lead: "Tahap 3:", text: "Penjelasan ringkas sisi penerima atau keluaran." },
      ],
      callout: { label: "Ringkasan", tone: "blue", text: "Kesimpulan desain singkat di sebelah kanan." },
      notes: "Blueprint 06 — Diagram lebar di atas + 3 poin bawah.",
    },
    ch("Data & Visual", 6, "Blueprint 06 · Diagram Lebar Atas")
  );

  buildTable(
    pres,
    {
      kicker: "Blueprint 07 · Tabel Akademik",
      title: "Tabel rapi dengan header halus dan penanda status berwarna lembut.",
      columns: [
        { label: "Item / Skenario", w: 0.28, strong: true },
        { label: "Parameter", w: 0.28 },
        { label: "Nilai", w: 0.20, align: "right" },
        { label: "Status", w: 0.24, align: "center" },
      ],
      rows: [
        ["Contoh Baris 1", "Format teks & `mono`", "99,22%", { pill: "Tersedia", tone: "teal" }],
        ["Contoh Baris 2", "Angka rata kanan", "1.839,2 bit/s", { pill: "Sebagian", tone: "amber" }],
        ["Contoh Baris 3", "Data belum diambil", "—", { pill: "Perlu Data", tone: "danger" }],
      ],
      note: "Catatan kaki tabel diletakkan di pita bawah ini. Mudah menambah baris langsung di PowerPoint atau Canva.",
      notes: "Blueprint 07 — Tabel akademik.",
    },
    ch("Data & Visual", 7, "Blueprint 07 · Tabel Akademik")
  );

  buildDemoSplit(
    pres,
    {
      kicker: "Blueprint 08 · Demo Dua Layar",
      title: "Dua tangkapan layar aplikasi/perangkat berdampingan dengan tiga kartu kapabilitas.",
      screens: [
        { src: FIG("fig3-sanchar-topology.png"), caption: "Tangkapan layar kiri." },
        { src: FIG("fig3-sanchar-map.png"), caption: "Tangkapan layar kanan." },
      ],
      capabilities: [
        { eyebrow: "Fitur 01", title: "Kapabilitas Pertama", text: "Ringkasan 1–2 baris mengenai peran subsistem." },
        { eyebrow: "Fitur 02", title: "Kapabilitas Kedua", text: "Hindari teks panjang; biarkan visual berbicara." },
        { eyebrow: "Fitur 03", title: "Kapabilitas Ketiga", text: "Cocok untuk demo antarmuka atau foto perangkat." },
      ],
      notes: "Blueprint 08 — Demo dua tangkapan layar.",
    },
    ch("Data & Visual", 8, "Blueprint 08 · Demo Dua Layar")
  );

  buildRoadmap(
    pres,
    {
      kicker: "Blueprint 09 · Kendala & Roadmap",
      title: "Daftar keterbatasan, poin keputusan bimbingan, atau rencana tindak lanjut berprioritas.",
      items: [
        { title: "Judul Isu / Keputusan 1", evidence: "Bukti atau kondisi saat ini secara ringkas.", action: "Rencana aksi spesifik beserta kriteria keberhasilannya.", status: "Prioritas 1", tone: "danger" },
        { title: "Judul Isu / Keputusan 2", evidence: "Menunggu konfirmasi arah dari pembimbing.", action: "Usulan opsi agar diskusi berjalan cepat dan terstruktur.", status: "Butuh Arahan", tone: "amber" },
        { title: "Judul Isu / Keputusan 3", evidence: "Menunggu perangkat atau jadwal uji luar ruang.", action: "Langkah persiapan agar langsung bisa dijalankan saat siap.", status: "Terjadwal", tone: "blue" },
      ],
      notes: "Blueprint 09 — Kendala & rencana tindak lanjut (ideal 3–5 baris).",
    },
    ch("Evaluasi", 9, "Blueprint 09 · Kendala & Roadmap")
  );

  buildConclusion(
    pres,
    {
      kicker: "Blueprint 10 · Kesimpulan Q&A",
      title: "Slide kesimpulan tetap berada di layar selama tanya jawab sesuai standar akademik.",
      takeaways: [
        { title: "Kesimpulan 1", text: "Rangkum jawaban terhadap rumusan masalah utama dengan angka terukur.", metric: "KPI 1", tone: "teal" },
        { title: "Kesimpulan 2", text: "Rangkum keberhasilan desain atau mekanisme penting yang dibangun.", metric: "KPI 2", tone: "olive" },
        { title: "Kesimpulan 3", text: "Nyatakan keterbatasan secara jujur dan target tahap berikutnya.", metric: "Status", tone: "blue" },
      ],
      qa: {
        title: "Siap Diskusi & Tanya Jawab",
        subtitle: "Salin slide ini ke akhir deck bimbingan atau sidang Anda.",
        identity: "**Nama Mahasiswa** · NRP `XXXXXXXXXX`\nD4 Teknik Telekomunikasi · PENS",
      },
      notes: "Blueprint 10 — Kesimpulan Q&A. Anda juga bisa menyalin Lampiran A1/A2 dan Daftar Pustaka dari Template Sidang.",
    },
    ch("Penutup", 10, "Blueprint 10 · Kesimpulan Q&A")
  );

  const outPath = path.join(OUT_DIR, "Katalog_Layout_Template_PA_PENS.pptx");
  await pres.writeFile({ fileName: outPath });
  console.log("[pptx]", path.basename(outPath));
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await buildSidangDeck();
  await buildBimbinganDeck();
  await buildKatalogDeck();
  console.log("All 3 PPTX templates generated.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
