#!/usr/bin/env node
/**
 * Build 3 Canva-ready, directly editable Warm Alabaster Light PPTX templates
 * faithfully aligned with the SANCHAR web dashboard (DESIGN.md & styles.css):
 *   1. Template_Sidang_Progres_PA_PENS.pptx (14 main + 2 appendix = 16 slides)
 *   2. Template_Bimbingan_Progres_PA_PENS.pptx (7 slides)
 *   3. Katalog_Layout_Template_PA_PENS.pptx (10 blueprint slides)
 *
 * Design discipline (Calm Field Instrumentation — Zero AI Slop):
 * - Warm Alabaster Light ONLY (#F6F5F0 canvas, #FFFFFF surface, #EEEDE7 subtle)
 * - ZERO Dark Mode, ZERO Signal Lime (#C4F542) on light surfaces
 * - Inter everywhere for UI/headings/labels/KPIs; JetBrains Mono strictly for code/IDs
 * - NO Montserrat uppercase wide-tracked kickers
 * - Flat-by-default hairline cards; ZERO nested boxes inside boxes
 * - Inline status dot + text badges ONLY on real statuses (NO pastel capsule pills)
 * - Authentic two-tier clickable topbar navigating directly to EVERY slide
 * - Colored PENS logo ONLY (NO SANCHAR logo anywhere)
 * - Exact PNG IHDR aspect-ratio contain fit (zero stretched images)
 * - ZERO per-bullet animations (fast slide transitions added by Python script)
 * - ALWAYS "Throughput", NEVER forbidden term; OWD = "NOT MEASURED"
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = process.env.PPTX_OUT_DIR
  ? path.resolve(process.env.PPTX_OUT_DIR)
  : path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(HERE, "..", "..", "..", "..");
const ASSETS_DIR = path.join(REPO_ROOT, "docs", "presentasi", "template-progres-pa", "assets");
const LOGO_PENS = path.join(ASSETS_DIR, "logo-pens.png");
const FIG = (name) => path.join(ASSETS_DIR, "figures", name);

const DEFAULT_PPTXGENJS =
  "C:\\Users\\aryqn\\.gemini\\antigravity\\brain\\3064dc40-34f0-4257-b96f-3206ce2bf5bb\\scratch\\pptx_build\\node_modules\\pptxgenjs";
const pptxgenPath = process.env.PPTXGENJS_PATH || DEFAULT_PPTXGENJS;
const require = createRequire(import.meta.url);
const PptxGenJS = require(pptxgenPath);

/* ---------- Theme Tokens (Exact Warm Alabaster Light from styles.css) ---------- */
const C = {
  canvas: "F6F5F0",
  surface: "FFFFFF",
  subtle: "EEEDE7",
  ink: "141413",
  inkSoft: "3A3935",
  muted: "5C5A55",
  line: "E2E0D7",
  lineStrong: "C8C5BA",
  teal: "186346",
  amber: "8C5610",
  amberSoft: "FBF4E6",
  amberBorder: "E3CC9B",
  danger: "A43238",
  dangerSoft: "FDF1F1",
  dangerBorder: "E6BDBF",
  blue: "295880",
};

const STATUS_FG = {
  teal: C.teal,
  amber: C.amber,
  danger: C.danger,
  blue: C.blue,
  neutral: C.muted,
};

const FONT_SANS = "Inter";
const FONT_MONO = "JetBrains Mono";

const SW = 13.333;
const SH = 7.5;
const MX = 0.56;
const CW = SW - MX * 2; // 12.213 in
const TOPBAR_H = 0.74; // Row 1 (0..0.38) + Row 2 (0.38..0.74)
const BODY_Y = 1.70;
const BODY_H = 5.14; // ends at 6.84, clear of footer line at 7.00

/* ---------- Image & Measurement Helpers ---------- */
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

function measureTextW(text, fontSize = 9.5, bold = false) {
  // Tighter calibration matching Windows Office 16 & Canva sans metrics
  let w = 0;
  const scale = fontSize * (bold ? 0.0074 : 0.0070);
  for (const ch of text) {
    if ("iljtI.,:;!'|".includes(ch)) w += scale * 0.48;
    else if (ch === " ") w += scale * 0.42;
    else if ("mwMW".includes(ch)) w += scale * 1.38;
    else if ("frsk".includes(ch)) w += scale * 0.80;
    else if (ch >= "A" && ch <= "Z") w += scale * 1.12;
    else w += scale;
  }
  return w;
}

/* Transparent shape-level hyperlink overlay (zero text-run underline in PowerPoint & Canva) */
function addLinkHitbox(pres, slide, x, y, w, h, targetSlide, tooltip) {
  slide.addShape(pres.shapes.RECTANGLE, {
    x,
    y,
    w,
    h,
    fill: { color: "FFFFFF", transparency: 100 },
    line: { type: "none" },
    hyperlink: { slide: targetSlide, tooltip },
  });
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

function addVLine(pres, slide, x, y, h, color = C.line, pt = 0.75) {
  slide.addShape(pres.shapes.LINE, {
    x,
    y,
    w: 0,
    h,
    line: { color, pt },
  });
}

function addHLine(pres, slide, x, y, w, color = C.line, pt = 0.75) {
  slide.addShape(pres.shapes.LINE, {
    x,
    y,
    w,
    h: 0,
    line: { color, pt },
  });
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

/* Authentic SANCHAR inline status dot + text (NO pill box, NO border, NO fill) */
function addStatusBadge(slide, x, y, w, label, toneKey = "neutral", opts = {}) {
  const fg = STATUS_FG[toneKey] || STATUS_FG.neutral;
  const fs = opts.fontSize ?? 9.2;
  const h = opts.h ?? 0.24;
  slide.addText(
    [
      { text: "●\u00a0\u00a0", options: { fontFace: FONT_SANS, fontSize: 6.5, color: fg } },
      { text: label, options: { fontFace: FONT_SANS, fontSize: fs, bold: true, color: fg } },
    ],
    {
      x,
      y,
      w,
      h,
      valign: "middle",
      align: opts.align || "right",
      margin: 0,
      wrap: false,
    }
  );
}

/* Authentic SANCHAR KPI top-right quiet status dot */
function addStatusDot(pres, slide, x, y, toneKey = "neutral", size = 0.075) {
  const fg = STATUS_FG[toneKey] || C.lineStrong;
  slide.addShape(pres.shapes.OVAL, {
    x,
    y,
    w: size,
    h: size,
    fill: { color: fg },
    line: { type: "none" },
  });
}

function addInlineRuns(text, baseOpts) {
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
          fontSize: Math.max(8, (baseOpts.fontSize || 11.5) - 0.9),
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
  const fs = opts.fontSize ?? 11.6;
  const gap = opts.gap ?? 0.14;
  const itemH = opts.itemH ?? null;
  let curY = y;
  const per = itemH || (h - gap * Math.max(0, items.length - 1)) / Math.max(1, items.length);

  items.forEach((it) => {
    const lead = typeof it === "object" ? it.lead || "" : "";
    const txt = typeof it === "object" ? it.text || "" : String(it);
    const dotSize = 0.055;
    slide.addShape(pres.shapes.OVAL, {
      x,
      y: curY + 0.092,
      w: dotSize,
      h: dotSize,
      fill: { color: opts.dotColor || C.muted },
      line: { type: "none" },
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
      x: x + 0.16,
      y: curY,
      w: w - 0.16,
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

/* ---------- Authentic Two-Tier Clickable Website Topbar ---------- */
function addChrome(pres, slide, cfg) {
  setBg(slide);
  const {
    currentSlide = 1,
    headerInst = "PENS · D4 Teknik Telekomunikasi",
    primaryTabs = [],
    secondaryTabs = [],
    slideJumps = [],
    source = "",
    displayNum = "",
    isCover = false,
  } = cfg;

  // Row 1 hairline (y = 0.38) & Row 2 hairline (y = 0.74)
  addHLine(pres, slide, 0, 0.38, SW, C.line, 0.75);
  addHLine(pres, slide, 0, TOPBAR_H, SW, C.line, 0.75);

  // Row 1 Left: Colored PENS logo + institutional label (shape-level link -> Slide 1, zero underline)
  const logoSz = readPngSize(LOGO_PENS);
  const lh = 0.24;
  const lw = lh * (logoSz.w / logoSz.h);
  slide.addImage({
    path: LOGO_PENS,
    x: MX,
    y: (0.38 - lh) / 2,
    w: lw,
    h: lh,
  });
  const brandW = measureTextW(headerInst, 9.2, true) + 0.14;
  slide.addText(headerInst, {
    x: MX + lw + 0.11,
    y: 0.05,
    w: Math.max(2.2, brandW),
    h: 0.28,
    fontFace: FONT_SANS,
    fontSize: 9.2,
    bold: true,
    color: C.ink,
    valign: "middle",
    align: "left",
    margin: 0,
    wrap: false,
  });
  addLinkHitbox(pres, slide, MX, 0.02, lw + 0.11 + Math.max(2.2, brandW), 0.34, 1, "Ke Slide 1: Sampul");

  // Row 1 Right: Per-slide clickable jump strip (every slide 1..N reachable in 1 click, zero underline)
  if (slideJumps.length) {
    const gap = 0.025;
    const divW = 0.12;
    const widths = slideJumps.map((j) => (j.sep ? divW : j.label.length > 2 ? 0.34 : 0.27));
    const totalW = widths.reduce((a, b) => a + b, 0) + gap * (slideJumps.length - 1);
    let jx = SW - MX - totalW;

    slideJumps.forEach((j, idx) => {
      const jw = widths[idx];
      if (j.sep) {
        addVLine(pres, slide, jx + jw / 2, 0.11, 0.16, C.lineStrong, 0.75);
      } else {
        const isCurrent = j.slide === currentSlide;
        slide.addText(j.label, {
          x: jx,
          y: 0.05,
          w: jw,
          h: 0.28,
          fontFace: FONT_MONO,
          fontSize: 8.0,
          bold: isCurrent,
          color: isCurrent ? C.ink : C.muted,
          align: "center",
          valign: "middle",
          margin: 0,
          wrap: false,
        });
        addLinkHitbox(pres, slide, jx, 0.02, jw, 0.34, j.slide, j.tip || `Slide ${j.label}`);
        if (isCurrent) {
          slide.addShape(pres.shapes.RECTANGLE, {
            x: jx + 0.04,
            y: 0.356,
            w: jw - 0.08,
            h: 0.024,
            fill: { color: C.ink },
            line: { type: "none" },
          });
        }
      }
      jx += jw + gap;
    });
  }

  // Row 2 Left: Primary clickable navigation tabs (shape-level hitbox, tight active bar)
  let tx = MX;
  const tabGap = 0.22;
  primaryTabs.forEach((tab) => {
    const isActive = tab.activeOn
      ? tab.activeOn.includes(currentSlide)
      : tab.slide === currentSlide;
    const textW = measureTextW(tab.label, 9.2, isActive);
    const boxW = Math.max(0.34, textW + 0.08);
    slide.addText(tab.label, {
      x: tx,
      y: 0.41,
      w: boxW,
      h: 0.30,
      fontFace: FONT_SANS,
      fontSize: 9.2,
      bold: isActive,
      color: isActive ? C.ink : C.muted,
      valign: "middle",
      align: "left",
      margin: 0,
      wrap: false,
    });
    addLinkHitbox(pres, slide, tx - 0.04, 0.39, boxW + 0.08, 0.34, tab.slide, tab.tip || `Ke ${tab.label}`);
    if (isActive) {
      slide.addShape(pres.shapes.RECTANGLE, {
        x: tx,
        y: TOPBAR_H - 0.026,
        w: Math.max(0.24, textW),
        h: 0.026,
        fill: { color: C.ink },
        line: { type: "none" },
      });
    }
    tx += boxW + tabGap;
  });

  // Row 2 Right: Secondary clickable tabs (shape-level hitbox, tight active bar)
  if (secondaryTabs.length) {
    const secGap = 0.20;
    const secTextWidths = secondaryTabs.map((t) => {
      const isAct = t.activeOn ? t.activeOn.includes(currentSlide) : t.slide === currentSlide;
      return measureTextW(t.label, 9.0, isAct);
    });
    const secWidths = secTextWidths.map((w) => Math.max(0.54, w + 0.08));
    const secTotal = secWidths.reduce((a, b) => a + b, 0) + secGap * (secondaryTabs.length - 1);
    let sx = SW - MX - secTotal;
    addVLine(pres, slide, sx - 0.16, 0.46, 0.20, C.line, 0.75);
    secondaryTabs.forEach((tab, idx) => {
      const isActive = tab.activeOn
        ? tab.activeOn.includes(currentSlide)
        : tab.slide === currentSlide;
      const bw = secWidths[idx];
      const tw = secTextWidths[idx];
      slide.addText(tab.label, {
        x: sx,
        y: 0.41,
        w: bw,
        h: 0.30,
        fontFace: FONT_SANS,
        fontSize: 9.0,
        bold: isActive,
        color: isActive ? C.ink : C.muted,
        valign: "middle",
        align: "center",
        margin: 0,
        wrap: false,
      });
      addLinkHitbox(pres, slide, sx - 0.03, 0.39, bw + 0.06, 0.34, tab.slide, tab.tip || `Ke ${tab.label}`);
      if (isActive) {
        slide.addShape(pres.shapes.RECTANGLE, {
          x: sx + (bw - tw) / 2,
          y: TOPBAR_H - 0.026,
          w: tw,
          h: 0.026,
          fill: { color: C.ink },
          line: { type: "none" },
        });
      }
      sx += bw + secGap;
    });
  }

  // Footer hairline (NO bottom olive progress bar)
  if (!isCover) {
    addHLine(pres, slide, 0, 7.0, SW, C.line, 0.75);
    if (source) {
      slide.addText(
        addInlineRuns(source, { fontFace: FONT_SANS, fontSize: 8.8, color: C.muted, monoColor: C.inkSoft }),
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
      fontSize: 8.8,
      color: C.muted,
      align: "right",
      valign: "middle",
      margin: 0,
    });
  }
}

/* Quiet sentence-case context line + Inter bold H1 (NO uppercase Montserrat olive kicker) */
function addTitleGroup(slide, context, title) {
  if (context) {
    slide.addText(context, {
      x: MX,
      y: 0.84,
      w: CW,
      h: 0.19,
      fontFace: FONT_SANS,
      fontSize: 9.4,
      bold: false,
      color: C.muted,
      valign: "middle",
      margin: 0,
      wrap: false,
    });
  }
  slide.addText(
    addInlineRuns(title, {
      fontFace: FONT_SANS,
      fontSize: 18.4,
      bold: true,
      color: C.ink,
      monoColor: C.ink,
    }),
    {
      x: MX,
      y: 1.03,
      w: CW,
      h: 0.60,
      valign: "top",
      align: "left",
      lineSpacingMultiple: 1.12,
      margin: 0,
      wrap: true,
    }
  );
}

/* Inline hairline footer note inside parent white card (ZERO nested boxes!) */
function addCallout(pres, slide, x, y, w, h, label, text, toneKey = "neutral", standalone = false) {
  const isAmber = toneKey === "amber";
  const isDanger = toneKey === "danger";
  const labelFg = isAmber ? C.amber : isDanger ? C.danger : C.ink;

  if (standalone) {
    addCard(pres, slide, x, y, w, h, { fill: C.surface, border: C.line, radius: 0.06 });
    slide.addText(label, {
      x: x + 0.20,
      y: y + 0.14,
      w: w - 0.40,
      h: 0.22,
      fontFace: FONT_SANS,
      fontSize: 10.2,
      bold: true,
      color: labelFg,
      margin: 0,
      wrap: false,
    });
    slide.addText(
      addInlineRuns(text, { fontFace: FONT_SANS, fontSize: 10.2, color: C.inkSoft, boldColor: C.ink }),
      {
        x: x + 0.20,
        y: y + 0.40,
        w: w - 0.40,
        h: h - 0.50,
        valign: "top",
        lineSpacingMultiple: 1.24,
        margin: 0,
        wrap: true,
      }
    );
    return;
  }

  addHLine(pres, slide, x, y, w, C.line, 0.75);
  slide.addText(label, {
    x,
    y: y + 0.10,
    w,
    h: 0.19,
    fontFace: FONT_SANS,
    fontSize: 9.2,
    bold: true,
    color: labelFg,
    margin: 0,
    wrap: false,
  });
  slide.addText(
    addInlineRuns(text, { fontFace: FONT_SANS, fontSize: 9.9, color: C.inkSoft, boldColor: C.ink }),
    {
      x,
      y: y + 0.30,
      w,
      h: h - 0.34,
      valign: "top",
      lineSpacingMultiple: 1.20,
      margin: 0,
      wrap: true,
    }
  );
}

function addFigureBox(pres, slide, imgPath, x, y, w, h, caption) {
  const capH = caption ? 0.27 : 0;
  const boxH = h - capH;
  addCard(pres, slide, x, y, w, boxH, { fill: C.surface, border: C.line, radius: 0.06 });
  const pad = 0.055;
  const fit = fitContain(imgPath, { x: x + pad, y: y + pad, w: w - pad * 2, h: boxH - pad * 2 });
  slide.addImage({ path: imgPath, x: fit.x, y: fit.y, w: fit.w, h: fit.h });
  if (caption) {
    slide.addText(
      addInlineRuns(caption, { fontFace: FONT_SANS, fontSize: 8.9, color: C.muted }),
      {
        x,
        y: y + boxH + 0.04,
        w,
        h: 0.23,
        valign: "top",
        align: "left",
        margin: 0,
        wrap: true,
      }
    );
  }
}

/* ---------- Reusable Slide Builders (SANCHAR Flat Hairline Grammar) ---------- */

function buildCover(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, { ...chrome, isCover: true });

  // Institutional row below clickable two-tier topbar
  const logoSz = readPngSize(LOGO_PENS);
  const lh = 0.62;
  const lw = lh * (logoSz.w / logoSz.h);
  s.addImage({ path: LOGO_PENS, x: MX, y: 1.12, w: lw, h: lh });

  s.addText(d.institution || "Politeknik Elektronika Negeri Surabaya", {
    x: MX + lw + 0.22,
    y: 1.19,
    w: 6.4,
    h: 0.28,
    fontFace: FONT_SANS,
    fontSize: 12.6,
    bold: true,
    color: C.ink,
    margin: 0,
  });
  s.addText(d.department || "Departemen Teknik Elektro · Sarjana Terapan Teknik Telekomunikasi", {
    x: MX + lw + 0.22,
    y: 1.46,
    w: 6.8,
    h: 0.24,
    fontFace: FONT_SANS,
    fontSize: 9.8,
    color: C.muted,
    margin: 0,
  });

  // Plain quiet document type label on the right (NO capsule box, NO dot)
  if (d.badge) {
    s.addText(d.badge, {
      x: SW - MX - 3.2,
      y: 1.24,
      w: 3.2,
      h: 0.30,
      fontFace: FONT_SANS,
      fontSize: 9.8,
      bold: true,
      color: C.muted,
      align: "right",
      valign: "middle",
      margin: 0,
    });
  }

  // Center title block
  s.addText(d.eyebrow, {
    x: MX,
    y: 2.28,
    w: 11.4,
    h: 0.26,
    fontFace: FONT_SANS,
    fontSize: 10.2,
    bold: true,
    color: C.muted,
    margin: 0,
  });
  s.addText(d.title, {
    x: MX,
    y: 2.62,
    w: 11.6,
    h: 1.56,
    fontFace: FONT_SANS,
    fontSize: 25.5,
    bold: true,
    color: C.ink,
    lineSpacingMultiple: 1.18,
    valign: "top",
    margin: 0,
    wrap: true,
  });
  s.addText(d.lead, {
    x: MX,
    y: 4.30,
    w: 9.6,
    h: 0.68,
    fontFace: FONT_SANS,
    fontSize: 12.8,
    color: C.inkSoft,
    lineSpacingMultiple: 1.32,
    valign: "top",
    margin: 0,
    wrap: true,
  });

  // Divider above metadata
  addHLine(pres, s, MX, 5.34, CW, C.lineStrong, 0.75);

  // 3-column metadata (Inter sentence-case labels)
  const metaY = 5.58;
  s.addText(d.authorLabel, { x: MX, y: metaY, w: 3.4, h: 0.20, fontFace: FONT_SANS, fontSize: 9.2, bold: true, color: C.muted, margin: 0 });
  s.addText(d.author, { x: MX, y: metaY + 0.25, w: 3.8, h: 0.28, fontFace: FONT_SANS, fontSize: 12.8, bold: true, color: C.ink, margin: 0 });
  s.addText(d.authorId, { x: MX, y: metaY + 0.54, w: 3.8, h: 0.24, fontFace: FONT_MONO, fontSize: 10.0, color: C.muted, margin: 0 });

  s.addText("Dosen Pembimbing", { x: 4.78, y: metaY, w: 5.0, h: 0.20, fontFace: FONT_SANS, fontSize: 9.2, bold: true, color: C.muted, margin: 0 });
  d.advisors.forEach((adv, i) => {
    const ay = metaY + 0.25 + i * 0.60;
    s.addText(adv.name, { x: 4.78, y: ay, w: 5.0, h: 0.26, fontFace: FONT_SANS, fontSize: 12.2, bold: true, color: C.ink, margin: 0 });
    s.addText(`${adv.id} · ${adv.role}`, { x: 4.78, y: ay + 0.26, w: 5.0, h: 0.22, fontFace: FONT_SANS, fontSize: 9.6, color: C.muted, margin: 0 });
  });

  s.addText(d.dateLabel, { x: 10.22, y: metaY, w: 2.55, h: 0.20, fontFace: FONT_SANS, fontSize: 9.2, bold: true, color: C.muted, margin: 0 });
  s.addText(d.dateValue, { x: 10.22, y: metaY + 0.25, w: 2.55, h: 0.28, fontFace: FONT_SANS, fontSize: 12.8, bold: true, color: C.ink, margin: 0 });
  s.addText(d.location || "Surabaya, Indonesia", { x: 10.22, y: metaY + 0.54, w: 2.55, h: 0.24, fontFace: FONT_SANS, fontSize: 10.0, color: C.muted, margin: 0 });

  // Quiet bottom hint for clickable topbar
  addHLine(pres, s, 0, 7.0, SW, C.line, 0.75);
  s.addText("Gunakan bilah navigasi di atas untuk melompat langsung ke setiap slide saat presentasi (F5 / Canva Present).", {
    x: MX,
    y: 7.06,
    w: 9.6,
    h: 0.30,
    fontFace: FONT_SANS,
    fontSize: 8.8,
    color: C.muted,
    valign: "middle",
    margin: 0,
  });
  s.addText(chrome.displayNum, {
    x: SW - MX - 1.2,
    y: 7.06,
    w: 1.2,
    h: 0.30,
    fontFace: FONT_MONO,
    fontSize: 8.8,
    color: C.muted,
    align: "right",
    valign: "middle",
    margin: 0,
  });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildSection(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);

  s.addText(d.number || "01", {
    x: MX,
    y: 2.10,
    w: 2.4,
    h: 0.72,
    fontFace: FONT_SANS,
    fontSize: 40,
    bold: true,
    color: C.muted,
    margin: 0,
  });
  s.addText(d.title, {
    x: MX,
    y: 2.94,
    w: 5.9,
    h: 1.40,
    fontFace: FONT_SANS,
    fontSize: 27.5,
    bold: true,
    color: C.ink,
    lineSpacingMultiple: 1.15,
    margin: 0,
    wrap: true,
  });
  s.addText(d.lead, {
    x: MX,
    y: 4.44,
    w: 5.7,
    h: 1.15,
    fontFace: FONT_SANS,
    fontSize: 12.8,
    color: C.inkSoft,
    lineSpacingMultiple: 1.35,
    margin: 0,
    wrap: true,
  });

  addCard(pres, s, 6.95, 2.05, 5.82, 3.55);
  s.addText(d.previewLabel || "Di bagian ini", {
    x: 7.26,
    y: 2.28,
    w: 5.2,
    h: 0.28,
    fontFace: FONT_SANS,
    fontSize: 11.5,
    bold: true,
    color: C.ink,
    margin: 0,
  });
  addHLine(pres, s, 6.95, 2.66, 5.82, C.line, 0.75);
  addBullets(pres, s, 7.26, 2.90, 5.20, 2.40, d.points, { fontSize: 12.2, gap: 0.20 });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

/* Unified 4-col hairline KPI band + flat hairline Milestone panel (ZERO nested cards, ZERO pills) */
function buildKpiGrid(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  // Unified Architectural KPI Band (exact .kpi-grid match)
  const kpiH = 1.56;
  addCard(pres, s, MX, BODY_Y, CW, kpiH);
  const kpiW = CW / 4;
  d.kpis.forEach((k, i) => {
    const x = MX + i * kpiW;
    if (i > 0) addVLine(pres, slideSafe(s), x, BODY_Y + 0.02, kpiH - 0.04, C.line, 0.75);
    s.addText(k.label, {
      x: x + 0.24,
      y: BODY_Y + 0.20,
      w: kpiW - 0.64,
      h: 0.24,
      fontFace: FONT_SANS,
      fontSize: 10.0,
      bold: true,
      color: C.muted,
      valign: "middle",
      margin: 0,
    });
    if (k.dotTone) {
      addStatusDot(pres, s, x + kpiW - 0.30, BODY_Y + 0.28, k.dotTone, 0.075);
    }
    const runs = [{ text: k.value, options: { fontFace: FONT_SANS, fontSize: 29, bold: true, color: C.ink } }];
    if (k.unit) {
      const gap = k.unit === "%" || k.unit === "%+" ? "" : " ";
      runs.push({ text: gap + k.unit, options: { fontFace: FONT_SANS, fontSize: 13.5, bold: false, color: C.muted } });
    }
    s.addText(runs, { x: x + 0.24, y: BODY_Y + 0.50, w: kpiW - 0.48, h: 0.54, valign: "middle", margin: 0 });
    s.addText(addInlineRuns(k.sub, { fontFace: FONT_SANS, fontSize: 9.6, color: C.muted }), {
      x: x + 0.24,
      y: BODY_Y + 1.07,
      w: kpiW - 0.48,
      h: 0.38,
      valign: "top",
      lineSpacingMultiple: 1.2,
      margin: 0,
      wrap: true,
    });
  });

  // Flat hairline-divided Milestone Panel (ZERO nested grey boxes, neutral #3A3935 meter bars)
  if (d.milestones && d.milestones.length) {
    const cols = 3;
    const rows = Math.ceil(d.milestones.length / cols);
    const mpY = BODY_Y + kpiH + 0.24;
    const mpH = rows === 1 ? 2.28 : BODY_Y + BODY_H - mpY;
    const hdrH = 0.48;
    addCard(pres, s, MX, mpY, CW, mpH);
    s.addText(d.milestoneTitle || "Status Milestone Proyek Akhir", {
      x: MX + 0.24,
      y: mpY + 0.09,
      w: 7.5,
      h: 0.30,
      fontFace: FONT_SANS,
      fontSize: 12.2,
      bold: true,
      color: C.ink,
      valign: "middle",
      margin: 0,
    });
    if (d.milestoneMeta) {
      s.addText(d.milestoneMeta, {
        x: MX + CW - 3.8,
        y: mpY + 0.10,
        w: 3.56,
        h: 0.28,
        fontFace: FONT_SANS,
        fontSize: 9.2,
        color: C.muted,
        align: "right",
        valign: "middle",
        margin: 0,
      });
    }
    addHLine(pres, s, MX, mpY + hdrH, CW, C.line, 0.75);

    const cellW = CW / cols;
    const cellH = (mpH - hdrH) / rows;

    // Internal hairlines
    for (let c = 1; c < cols; c++) {
      addVLine(pres, s, MX + c * cellW, mpY + hdrH + 0.01, mpH - hdrH - 0.02, C.line, 0.75);
    }
    for (let r = 1; r < rows; r++) {
      addHLine(pres, s, MX + 0.01, mpY + hdrH + r * cellH, CW - 0.02, C.line, 0.75);
    }

    d.milestones.forEach((m, idx) => {
      const r = Math.floor(idx / cols);
      const col = idx % cols;
      const mx = MX + col * cellW;
      const my = mpY + hdrH + r * cellH;
      const statusW = Math.min(1.45, Math.max(0.85, measureTextW(m.status, 8.8, true) + 0.28));

      s.addText(m.name, {
        x: mx + 0.22,
        y: my + 0.18,
        w: cellW - statusW - 0.48,
        h: 0.26,
        fontFace: FONT_SANS,
        fontSize: 10.6,
        bold: true,
        color: C.ink,
        valign: "middle",
        margin: 0,
        wrap: false,
      });
      addStatusBadge(s, mx + cellW - 0.22 - statusW, my + 0.18, statusW, m.status, m.tone || "neutral", {
        fontSize: 8.8,
        h: 0.26,
        align: "right",
      });
      s.addText(addInlineRuns(m.desc, { fontFace: FONT_SANS, fontSize: 9.5, color: C.muted }), {
        x: mx + 0.22,
        y: my + 0.48,
        w: cellW - 0.44,
        h: cellH - 0.78,
        valign: "top",
        lineSpacingMultiple: 1.24,
        margin: 0,
        wrap: true,
      });

      // Quiet neutral .occupancy-bar (NO rainbow bars)
      const trackY = my + cellH - 0.22;
      const trackW = cellW - 0.44;
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        x: mx + 0.22,
        y: trackY,
        w: trackW,
        h: 0.052,
        rectRadius: 0.026,
        fill: { color: C.subtle },
        line: { type: "none" },
      });
      const pct = Math.max(0.03, Math.min(1, (m.pct || 0) / 100));
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        x: mx + 0.22,
        y: trackY,
        w: trackW * pct,
        h: 0.052,
        rectRadius: 0.026,
        fill: { color: C.inkSoft },
        line: { type: "none" },
      });
    });
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function slideSafe(s) {
  return s;
}

function buildTwoCol(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const hasStrip = !!d.strip;
  const colH = hasStrip ? BODY_H - 0.74 : BODY_H;
  const gap = 0.24;
  const colW = (CW - gap) / 2;

  d.columns.forEach((col, i) => {
    const x = MX + i * (colW + gap);
    addCard(pres, s, x, BODY_Y, colW, colH);
    const hdrH = col.eyebrow ? 0.72 : 0.56;

    s.addText(col.title, {
      x: x + 0.24,
      y: BODY_Y + 0.16,
      w: colW - (col.badge ? 1.85 : 0.48),
      h: 0.28,
      fontFace: FONT_SANS,
      fontSize: 13.0,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    if (col.eyebrow) {
      s.addText(col.eyebrow, {
        x: x + 0.24,
        y: BODY_Y + 0.43,
        w: colW - 0.48,
        h: 0.20,
        fontFace: FONT_SANS,
        fontSize: 9.2,
        color: C.muted,
        margin: 0,
      });
    }
    if (col.badge) {
      const bw = Math.min(1.5, Math.max(0.8, measureTextW(col.badge, 9.0, true) + 0.28));
      addStatusBadge(s, x + colW - 0.24 - bw, BODY_Y + 0.17, bw, col.badge, col.tone || "neutral", {
        fontSize: 9.0,
        h: 0.26,
        align: "right",
      });
    }
    addHLine(pres, s, x, BODY_Y + hdrH, colW, C.line, 0.75);

    const bulletTop = BODY_Y + hdrH + 0.22;
    const bulletH = col.callout ? colH - hdrH - 1.24 : colH - hdrH - 0.38;
    addBullets(pres, s, x + 0.24, bulletTop, colW - 0.48, bulletH, col.items, {
      fontSize: 11.7,
      gap: 0.15,
    });
    if (col.callout) {
      addCallout(pres, s, x + 0.22, BODY_Y + colH - 0.96, colW - 0.44, 0.76, col.callout.label, col.callout.text, col.callout.tone || "neutral");
    }
  });

  if (hasStrip) {
    const sy = BODY_Y + colH + 0.18;
    addCard(pres, s, MX, sy, CW, 0.56, { fill: C.subtle, border: C.line, radius: 0.06 });
    s.addText(
      addInlineRuns(d.strip.text, { fontFace: FONT_SANS, fontSize: 10.2, color: C.inkSoft }),
      {
        x: MX + 0.22,
        y: sy + 0.06,
        w: CW - 0.44,
        h: 0.44,
        valign: "middle",
        lineSpacingMultiple: 1.2,
        margin: 0,
        wrap: true,
      }
    );
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

function buildFigureInsight(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  if (d.figureTop) {
    const figH = 3.56;
    addFigureBox(pres, s, d.figure, MX, BODY_Y, CW, figH, d.caption);
    const botY = BODY_Y + figH + 0.16;
    const botH = BODY_Y + BODY_H - botY;
    const callW = 3.25;
    const cardW = CW - callW - 0.20;
    addCard(pres, s, MX, botY, cardW, botH);
    s.addText(d.insightTitle || "Aliran data", {
      x: MX + 0.22,
      y: botY + 0.12,
      w: cardW - 0.44,
      h: 0.22,
      fontFace: FONT_SANS,
      fontSize: 10.2,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    const colW = (cardW - 0.44 - 0.36) / d.insights.length;
    d.insights.forEach((it, idx) => {
      const ix = MX + 0.22 + idx * (colW + 0.18);
      addBullets(pres, s, ix, botY + 0.42, colW, botH - 0.50, [it], { fontSize: 10.3, gap: 0 });
    });
    if (d.callout) {
      addCallout(pres, s, MX + cardW + 0.20, botY, callW, botH, d.callout.label, d.callout.text, d.callout.tone || "neutral", true);
    }
  } else {
    const figW = d.figW ?? 7.45;
    const rightX = MX + figW + 0.24;
    const rightW = CW - figW - 0.24;
    addFigureBox(pres, s, d.figure, MX, BODY_Y, figW, BODY_H, d.caption);

    let ry = BODY_Y;
    if (d.metrics && d.metrics.length) {
      // Unified 2-col hairline strip (exact .sik-rssi-strip / .distance-meta-strip match)
      const stripH = 0.74;
      addCard(pres, s, rightX, ry, rightW, stripH);
      const mw = rightW / 2;
      addVLine(pres, s, rightX + mw, ry + 0.02, stripH - 0.04, C.line, 0.75);
      d.metrics.slice(0, 2).forEach((m, i) => {
        const mx = rightX + i * mw;
        s.addText(m.label, { x: mx + 0.18, y: ry + 0.12, w: mw - 0.36, h: 0.20, fontFace: FONT_SANS, fontSize: 9.0, color: C.muted, margin: 0 });
        s.addText(m.value, { x: mx + 0.18, y: ry + 0.33, w: mw - 0.36, h: 0.30, fontFace: FONT_SANS, fontSize: 13.4, bold: true, color: C.ink, margin: 0 });
      });
      ry += stripH + 0.16;
    }

    const cardH = BODY_Y + BODY_H - ry;
    addCard(pres, s, rightX, ry, rightW, cardH);
    s.addText(d.insightTitle || "Interpretasi utama", {
      x: rightX + 0.22,
      y: ry + 0.13,
      w: rightW - 0.44,
      h: 0.24,
      fontFace: FONT_SANS,
      fontSize: 10.6,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    addHLine(pres, s, rightX, ry + 0.44, rightW, C.line, 0.75);
    const bH = d.callout ? cardH - 1.56 : cardH - 0.68;
    addBullets(pres, s, rightX + 0.22, ry + 0.58, rightW - 0.44, bH, d.insights, {
      fontSize: 10.9,
      gap: 0.14,
    });
    if (d.callout) {
      addCallout(pres, s, rightX + 0.22, ry + cardH - 1.04, rightW - 0.44, 0.86, d.callout.label, d.callout.text, d.callout.tone || "neutral");
    }
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

/* Authentic SANCHAR .data-table: horizontal hairlines ONLY, clean white status cells */
function buildTable(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const noteH = d.note ? 0.60 : 0;
  const tblCardH = BODY_H;
  addCard(pres, s, MX, BODY_Y, CW, tblCardH);

  const NONE = { type: "none" };
  const hRule = { pt: 0.75, color: C.line };

  const colW = d.columns.map((c) => c.w);
  const headerRow = d.columns.map((c) => ({
    text: c.label,
    options: {
      bold: true,
      fontFace: FONT_SANS,
      fontSize: 9.2,
      color: C.muted,
      fill: { color: C.subtle },
      align: c.align || "left",
      valign: "middle",
      border: [hRule, NONE, hRule, NONE],
    },
  }));

  const bodyRows = d.rows.map((row, rIdx) => {
    const isLast = rIdx === d.rows.length - 1;
    const cellBorder = [NONE, NONE, isLast ? NONE : hRule, NONE];
    return row.map((cell, ci) => {
      const col = d.columns[ci];
      if (cell && typeof cell === "object" && cell.pill) {
        const fg = STATUS_FG[cell.tone] || STATUS_FG.neutral;
        return {
          text: [
            { text: "●\u00a0\u00a0", options: { fontFace: FONT_SANS, fontSize: 6.5, color: fg } },
            { text: cell.pill, options: { fontFace: FONT_SANS, fontSize: 9.6, bold: true, color: fg } },
          ],
          options: {
            fill: { color: C.surface },
            align: col.align || "left",
            valign: "middle",
            border: cellBorder,
          },
        };
      }
      return {
        text: addInlineRuns(String(cell), {
          fontFace: FONT_SANS,
          fontSize: 10.2,
          color: col.strong ? C.ink : C.inkSoft,
          bold: !!col.strong,
        }),
        options: {
          fill: { color: C.surface },
          align: col.align || "left",
          valign: "middle",
          border: cellBorder,
        },
      };
    });
  });

  const tblH = tblCardH - noteH - 0.14;
  const rowH = Math.min(0.76, (tblH - 0.44) / Math.max(1, d.rows.length));
  s.addTable([headerRow, ...bodyRows], {
    x: MX + 0.02,
    y: BODY_Y + 0.02,
    w: CW - 0.04,
    colW: colW.map((p) => p * (CW - 0.04)),
    rowH: [0.44, ...d.rows.map(() => rowH)],
    margin: [6, 14, 6, 14],
  });

  if (d.note) {
    const ny = BODY_Y + tblCardH - noteH;
    addHLine(pres, s, MX + 0.02, ny, CW - 0.04, C.line, 0.75);
    s.addShape(pres.shapes.RECTANGLE, {
      x: MX + 0.02,
      y: ny + 0.01,
      w: CW - 0.04,
      h: noteH - 0.03,
      fill: { color: C.subtle },
      line: { type: "none" },
    });
    s.addText(addInlineRuns(d.note, { fontFace: FONT_SANS, fontSize: 9.6, color: C.muted }), {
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

  // Unified 3-column hairline-divided capability strip (matches .kpi-grid grammar)
  const capY = BODY_Y + scrH + 0.16;
  const capH = BODY_Y + BODY_H - capY;
  addCard(pres, s, MX, capY, CW, capH);
  const capW = CW / 3;
  d.capabilities.forEach((c, i) => {
    const cx = MX + i * capW;
    if (i > 0) addVLine(pres, s, cx, capY + 0.02, capH - 0.04, C.line, 0.75);
    s.addText(c.eyebrow, {
      x: cx + 0.22,
      y: capY + 0.14,
      w: capW - 0.44,
      h: 0.18,
      fontFace: FONT_SANS,
      fontSize: 8.8,
      color: C.muted,
      margin: 0,
    });
    s.addText(c.title, {
      x: cx + 0.22,
      y: capY + 0.34,
      w: capW - 0.44,
      h: 0.26,
      fontFace: FONT_SANS,
      fontSize: 11.8,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    s.addText(addInlineRuns(c.text, { fontFace: FONT_SANS, fontSize: 9.8, color: C.inkSoft }), {
      x: cx + 0.22,
      y: capY + 0.64,
      w: capW - 0.44,
      h: capH - 0.72,
      valign: "top",
      lineSpacingMultiple: 1.22,
      margin: 0,
      wrap: true,
    });
  });

  if (d.notes) s.addNotes(d.notes);
  return s;
}

/* Unified flat white card with hairline-divided rows (matches .snapshot-row, ZERO nested boxes) */
function buildRoadmap(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const hasStrip = !!d.strip;
  const listH = hasStrip ? BODY_H - 0.72 : BODY_H;
  addCard(pres, s, MX, BODY_Y, CW, listH);

  const count = d.items.length;
  const rowH = listH / count;

  d.items.forEach((it, idx) => {
    const ry = BODY_Y + idx * rowH;
    if (idx > 0) addHLine(pres, s, MX + 0.01, ry, CW - 0.02, C.line, 0.75);

    s.addText(String(idx + 1).padStart(2, "0"), {
      x: MX + 0.22,
      y: ry,
      w: 0.40,
      h: rowH,
      fontFace: FONT_MONO,
      fontSize: 10.0,
      color: C.muted,
      align: "left",
      valign: "middle",
      margin: 0,
    });

    s.addText(
      [
        ...addInlineRuns(it.title, { fontFace: FONT_SANS, fontSize: 11.4, bold: true, color: C.ink }),
        { text: "\n", options: { fontSize: 4 } },
        ...addInlineRuns(it.evidence, { fontFace: FONT_SANS, fontSize: 9.5, color: C.muted }),
      ],
      {
        x: MX + 0.66,
        y: ry + 0.08,
        w: 4.52,
        h: rowH - 0.16,
        valign: "middle",
        lineSpacingMultiple: 1.22,
        margin: 0,
        wrap: true,
      }
    );

    s.addText(
      [
        { text: (it.actionLabel || "Tindak lanjut:") + " ", options: { fontFace: FONT_SANS, fontSize: 10.0, bold: true, color: C.ink } },
        ...addInlineRuns(it.action, { fontFace: FONT_SANS, fontSize: 10.0, color: C.inkSoft }),
      ],
      {
        x: MX + 5.40,
        y: ry + 0.08,
        w: 5.18,
        h: rowH - 0.16,
        valign: "middle",
        lineSpacingMultiple: 1.22,
        margin: 0,
        wrap: true,
      }
    );

    const statusW = 1.28;
    addStatusBadge(s, MX + CW - 0.22 - statusW, ry + (rowH - 0.26) / 2, statusW, it.status, it.tone || "neutral", {
      fontSize: 9.2,
      h: 0.26,
      align: "right",
    });
  });

  if (hasStrip) {
    const sy = BODY_Y + BODY_H - 0.54;
    addCard(pres, s, MX, sy, CW, 0.54, { fill: C.subtle, border: C.line, radius: 0.06 });
    s.addText(addInlineRuns(d.strip.text, { fontFace: FONT_SANS, fontSize: 10.1, color: C.inkSoft }), {
      x: MX + 0.22,
      y: sy + 0.05,
      w: CW - 0.44,
      h: 0.44,
      valign: "middle",
      margin: 0,
      wrap: true,
    });
  }

  if (d.notes) s.addNotes(d.notes);
  return s;
}

/* Unified 3-column hairline takeaway card + subtle Q&A bar (NO pastel pills) */
function buildConclusion(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const cardH = 3.40;
  addCard(pres, s, MX, BODY_Y, CW, cardH);
  const colW = CW / 3;
  d.takeaways.forEach((t, i) => {
    const x = MX + i * colW;
    if (i > 0) addVLine(pres, s, x, BODY_Y + 0.02, cardH - 0.04, C.line, 0.75);
    s.addText("0" + (i + 1), {
      x: x + 0.28,
      y: BODY_Y + 0.30,
      w: 0.8,
      h: 0.34,
      fontFace: FONT_MONO,
      fontSize: 14.0,
      color: C.muted,
      margin: 0,
    });
    s.addText(t.title, {
      x: x + 0.28,
      y: BODY_Y + 0.76,
      w: colW - 0.56,
      h: 0.50,
      fontFace: FONT_SANS,
      fontSize: 13.8,
      bold: true,
      color: C.ink,
      lineSpacingMultiple: 1.18,
      margin: 0,
      wrap: true,
    });
    s.addText(addInlineRuns(t.text, { fontFace: FONT_SANS, fontSize: 11.0, color: C.inkSoft }), {
      x: x + 0.28,
      y: BODY_Y + 1.38,
      w: colW - 0.56,
      h: 1.25,
      valign: "top",
      lineSpacingMultiple: 1.30,
      margin: 0,
      wrap: true,
    });
    if (t.metric) {
      addHLine(pres, s, x + 0.28, BODY_Y + cardH - 0.62, colW - 0.56, C.line, 0.75);
      s.addText(t.metric, {
        x: x + 0.28,
        y: BODY_Y + cardH - 0.50,
        w: colW - 0.56,
        h: 0.28,
        fontFace: FONT_MONO,
        fontSize: 9.6,
        bold: true,
        color: C.ink,
        valign: "middle",
        margin: 0,
      });
    }
  });

  // Q&A bar (stays on screen during discussion)
  const qy = BODY_Y + cardH + 0.26;
  const qh = BODY_Y + BODY_H - qy;
  addCard(pres, s, MX, qy, CW, qh, { fill: C.subtle, border: C.lineStrong, radius: 0.06 });
  s.addText(d.qa.title, {
    x: MX + 0.28,
    y: qy + 0.28,
    w: 5.8,
    h: 0.34,
    fontFace: FONT_SANS,
    fontSize: 14.5,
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
    fontSize: 10.2,
    color: C.muted,
    lineSpacingMultiple: 1.22,
    margin: 0,
    wrap: true,
  });
  addVLine(pres, s, MX + 6.32, qy + 0.24, qh - 0.48, C.lineStrong, 0.75);
  s.addText(
    addInlineRuns(d.qa.identity, { fontFace: FONT_SANS, fontSize: 10.4, color: C.inkSoft }),
    {
      x: MX + 6.62,
      y: qy + 0.22,
      w: CW - 6.90,
      h: qh - 0.44,
      valign: "middle",
      lineSpacingMultiple: 1.32,
      margin: 0,
      wrap: true,
    }
  );

  if (d.notes) s.addNotes(d.notes);
  return s;
}

/* Unified 2-column hairline reference list (NO 8 separate boxed cards) */
function buildReferences(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const cols = 2;
  const rows = Math.ceil(d.refs.length / cols);
  addCard(pres, s, MX, BODY_Y, CW, BODY_H);
  const colW = CW / cols;
  const rowH = BODY_H / Math.max(1, rows);

  addVLine(pres, s, MX + colW, BODY_Y + 0.02, BODY_H - 0.04, C.line, 0.75);
  for (let r = 1; r < rows; r++) {
    addHLine(pres, s, MX + 0.02, BODY_Y + r * rowH, CW - 0.04, C.line, 0.75);
  }

  d.refs.forEach((r, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = MX + col * colW;
    const y = BODY_Y + row * rowH;
    s.addText(`[${idx + 1}]`, {
      x: x + 0.20,
      y: y + 0.18,
      w: 0.40,
      h: 0.24,
      fontFace: FONT_MONO,
      fontSize: 9.6,
      color: C.muted,
      margin: 0,
    });
    s.addText(
      [
        { text: r.authors + ' ("', options: { fontFace: FONT_SANS, fontSize: 9.8, color: C.inkSoft } },
        { text: r.title, options: { fontFace: FONT_SANS, fontSize: 9.8, bold: true, color: C.ink } },
        { text: '")', options: { fontFace: FONT_SANS, fontSize: 9.8, color: C.inkSoft } },
        { text: "\n" + r.venue, options: { fontFace: FONT_SANS, fontSize: 9.0, color: C.muted } },
      ],
      {
        x: x + 0.62,
        y: y + 0.16,
        w: colW - 0.84,
        h: rowH - 0.28,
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

/* Appendix A1: horizontal-hairline table + flat 2-col hairline .detail-list (ZERO 16 nested boxes) */
function buildAppendixA1(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const leftW = 7.15;
  const rightX = MX + leftW + 0.22;
  const rightW = CW - leftW - 0.22;

  const NONE = { type: "none" };
  const hRule = { pt: 0.6, color: C.line };

  // Left compact 8-session table (.data-table horizontal hairlines only)
  addCard(pres, s, MX, BODY_Y, leftW, BODY_H);
  const colPcts = [0.27, 0.11, 0.15, 0.11, 0.12, 0.24];
  const tblHdr = d.tableHeaders.map((h, ci) => ({
    text: h,
    options: {
      bold: true,
      fontFace: FONT_SANS,
      fontSize: 8.6,
      color: C.muted,
      fill: { color: C.subtle },
      align: ci === 2 || ci === 3 || ci === 4 ? "right" : ci === 1 ? "center" : "left",
      valign: "middle",
      border: [hRule, NONE, hRule, NONE],
    },
  }));
  const tblRows = d.tableRows.map((row, rIdx) => {
    const isLast = rIdx === d.tableRows.length - 1;
    return row.map((val, ci) => ({
      text: addInlineRuns(val, {
        fontFace: ci === 0 ? FONT_MONO : FONT_SANS,
        fontSize: 8.8,
        color: ci === 0 ? C.ink : C.inkSoft,
      }),
      options: {
        fill: { color: C.surface },
        align: ci === 2 || ci === 3 || ci === 4 ? "right" : ci === 1 ? "center" : "left",
        valign: "middle",
        border: [NONE, NONE, isLast ? NONE : hRule, NONE],
      },
    }));
  });
  s.addTable([tblHdr, ...tblRows], {
    x: MX + 0.02,
    y: BODY_Y + 0.02,
    w: leftW - 0.04,
    colW: colPcts.map((p) => p * (leftW - 0.04)),
    rowH: [0.40, ...d.tableRows.map(() => 0.49)],
    margin: [4, 7, 4, 7],
  });
  addHLine(pres, s, MX + 0.02, BODY_Y + BODY_H - 0.60, leftW - 0.04, C.line, 0.75);
  s.addShape(pres.shapes.RECTANGLE, {
    x: MX + 0.02,
    y: BODY_Y + BODY_H - 0.59,
    w: leftW - 0.04,
    h: 0.57,
    fill: { color: C.subtle },
    line: { type: "none" },
  });
  s.addText(addInlineRuns(d.note, { fontFace: FONT_SANS, fontSize: 9.1, color: C.muted }), {
    x: MX + 0.18,
    y: BODY_Y + BODY_H - 0.54,
    w: leftW - 0.36,
    h: 0.46,
    valign: "middle",
    margin: 0,
    wrap: true,
  });

  // Right flat 2-column hairline-divided .detail-list for S0–S15 (ZERO nested grey boxes)
  addCard(pres, s, rightX, BODY_Y, rightW, BODY_H);
  s.addText(d.kvTitle, {
    x: rightX + 0.22,
    y: BODY_Y + 0.14,
    w: rightW - 0.44,
    h: 0.24,
    fontFace: FONT_SANS,
    fontSize: 12.2,
    bold: true,
    color: C.ink,
    margin: 0,
  });
  s.addText(d.kvEyebrow, {
    x: rightX + 0.22,
    y: BODY_Y + 0.39,
    w: rightW - 0.44,
    h: 0.18,
    fontFace: FONT_SANS,
    fontSize: 8.8,
    color: C.muted,
    margin: 0,
  });
  const listTop = BODY_Y + 0.66;
  const rowsCount = Math.ceil(d.kvItems.length / 2);
  const rh = 0.39;
  addHLine(pres, s, rightX, listTop, rightW, C.line, 0.75);
  const colW = (rightW - 0.44) / 2;
  addVLine(pres, s, rightX + rightW / 2, listTop, rowsCount * rh, C.line, 0.75);

  for (let r = 1; r <= rowsCount; r++) {
    addHLine(pres, s, rightX + 0.14, listTop + r * rh, rightW - 0.28, C.line, 0.6);
  }
  d.kvItems.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const kx = rightX + 0.22 + col * (colW + 0.08);
    const ky = listTop + row * rh;
    const innerW = colW - 0.08;
    s.addText(item.k, { x: kx, y: ky, w: innerW * 0.56, h: rh, fontFace: FONT_MONO, fontSize: 8.2, color: C.muted, valign: "middle", margin: 0 });
    s.addText(item.v, { x: kx + innerW * 0.54, y: ky, w: innerW * 0.46, h: rh, fontFace: FONT_MONO, fontSize: 8.4, bold: true, color: C.ink, align: "right", valign: "middle", margin: 0 });
  });
  addCallout(pres, s, rightX + 0.22, BODY_Y + BODY_H - 1.06, rightW - 0.44, 0.88, "Catatan spasi kanal", d.kvNote, "neutral");

  if (d.notes) s.addNotes(d.notes);
  return s;
}

/* Appendix A2: 3 figures + unified 2x2 hairline formula card */
function buildAppendixA2(pres, d, chrome) {
  const s = pres.addSlide();
  addChrome(pres, s, chrome);
  addTitleGroup(s, d.kicker, d.title);

  const gx = 0.22;
  const gy = 0.16;
  const fw = (CW - gx) / 2;
  const fhTop = 2.46;
  const fhBot = BODY_H - fhTop - gy;

  addFigureBox(pres, s, d.figures[0].src, MX, BODY_Y, fw, fhTop, d.figures[0].caption);
  addFigureBox(pres, s, d.figures[1].src, MX + fw + gx, BODY_Y, fw, fhTop, d.figures[1].caption);
  addFigureBox(pres, s, d.figures[2].src, MX, BODY_Y + fhTop + gy, fw, fhBot, d.figures[2].caption);

  const fx0 = MX + fw + gx;
  const fy0 = BODY_Y + fhTop + gy;
  addCard(pres, s, fx0, fy0, fw, fhBot);
  const fcw = fw / 2;
  const fch = fhBot / 2;
  addVLine(pres, s, fx0 + fcw, fy0 + 0.02, fhBot - 0.04, C.line, 0.75);
  addHLine(pres, s, fx0 + 0.02, fy0 + fch, fw - 0.04, C.line, 0.75);

  d.formulas.forEach((fm, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = fx0 + col * fcw;
    const fy = fy0 + row * fch;
    s.addText(fm.name, {
      x: fx + 0.18,
      y: fy + 0.16,
      w: fcw - 0.36,
      h: 0.22,
      fontFace: FONT_SANS,
      fontSize: 9.6,
      bold: true,
      color: C.ink,
      margin: 0,
    });
    s.addText(fm.expr, {
      x: fx + 0.18,
      y: fy + 0.42,
      w: fcw - 0.36,
      h: fch - 0.52,
      fontFace: FONT_MONO,
      fontSize: 9.2,
      color: C.inkSoft,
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
    "Template Sidang Progres PA PENS (Warm Alabaster Light, Canva-ready, Clickable Topbar)"
  );
  const mainTotal = 14;
  const primaryTabs = [
    { label: "Sampul", slide: 1 },
    { label: "Konteks", slide: 2 },
    { label: "Progres", slide: 3 },
    { label: "Arsitektur", slide: 4, activeOn: [4, 5] },
    { label: "Implementasi", slide: 6 },
    { label: "Hasil Uji", slide: 7, activeOn: [7, 8, 9, 10, 11] },
    { label: "Evaluasi", slide: 12 },
    { label: "Penutup", slide: 13 },
    { label: "Pustaka", slide: 14 },
  ];
  const secondaryTabs = [
    { label: "Lampiran A1", slide: 15 },
    { label: "Lampiran A2", slide: 16 },
  ];
  const slideJumps = [
    { label: "01", slide: 1, tip: "01 · Sampul" },
    { label: "02", slide: 2, tip: "02 · Konteks & Batasan" },
    { label: "03", slide: 3, tip: "03 · KPI & Milestone" },
    { label: "04", slide: 4, tip: "04 · Arsitektur Dual-Hop" },
    { label: "05", slide: 5, tip: "05 · Mitigasi & Pacing 512 B" },
    { label: "06", slide: 6, tip: "06 · Implementasi SANCHAR" },
    { label: "07", slide: 7, tip: "07 · Tabel Skenario E1–E4" },
    { label: "08", slide: 8, tip: "08 · Hasil E1 (Hop 1)" },
    { label: "09", slide: 9, tip: "09 · Hasil E2 (Mobilitas)" },
    { label: "10", slide: 10, tip: "10 · Hasil E3 (Hop 2 SiK)" },
    { label: "11", slide: 11, tip: "11 · Korelasi RSSI–PDR" },
    { label: "12", slide: 12, tip: "12 · Roadmap Keterbatasan" },
    { label: "13", slide: 13, tip: "13 · Kesimpulan & Q&A" },
    { label: "14", slide: 14, tip: "14 · Daftar Pustaka" },
    { sep: true },
    { label: "A1", slide: 15, tip: "A1 · Rekap Sesi & Register SiK" },
    { label: "A2", slide: 16, tip: "A2 · Skenario & Rumus QoS" },
  ];
  const ch = (idx, src, disp) => ({
    currentSlide: idx,
    headerInst: "PENS · D4 Teknik Telekomunikasi",
    primaryTabs,
    secondaryTabs,
    slideJumps,
    source: src,
    displayNum: disp || `${String(idx).padStart(2, "0")} / ${mainTotal}`,
  });

  // 01 Cover
  buildCover(
    pres,
    {
      badge: "Sidang Progres Proyek Akhir",
      eyebrow: "Progres Bab 1–4 · Evaluasi Dual-Hop WSN → UGV → UAV",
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
    },
    ch(1, "")
  );

  // 02 Konteks & Batasan
  buildTwoCol(
    pres,
    {
      kicker: "Latar belakang & ruang lingkup",
      title: "Infrastruktur darat yang lumpuh saat bencana menuntut relai dual-hop WSN–UGV–UAV tanpa jaringan tetap.",
      columns: [
        {
          eyebrow: "Permasalahan lapangan (Bab 1)",
          title: "Celah Komunikasi & Kebutuhan Sistem",
          items: [
            { lead: "Akses terputus:", text: "Banjir, longsor, dan gempa sering melumpuhkan jaringan tetap sehingga koordinasi awal melambat." },
            { lead: "Batas daya simpul WSN:", text: "Pengiriman langsung jarak jauh tidak efisien; UGV berperan sebagai relai bergerak di permukaan darat." },
            { lead: "Peluang LOS udara:", text: "UAV pada pita sub-GHz 433 MHz memperluas jangkauan tanpa bergantung pada jaringan seluler." },
            { lead: "Celah uji terpadu:", text: "Validasi langsung dua lompatan Wi-Fi UDP → SiK 433 MHz dengan audit kualitas lintas hop masih terbatas." },
          ],
        },
        {
          eyebrow: "Batasan kajian terarah",
          title: "Ruang Lingkup Proyek Akhir",
          items: [
            { lead: "Satu klaster aktif:", text: "3 simpul WSN (SHM, STABILITY, VICTIM) mengirim JSON v1 setiap 1 detik ke UGV-01." },
            { lead: "UAV receive-only:", text: "ESP32 DevKit V1 memverifikasi frame CRC-32 dengan Wi-Fi dan Bluetooth dimatikan permanen." },
            { lead: "Fokus protokol:", text: "Identitas `node_id`/`boot_id`, RAM buffer terkini, penjadwalan round-robin, dan pacing 120 B / 65 ms." },
            { lead: "Proyeksi lanjutan:", text: "Integrasi 2 klaster, SiK Gateway, dan Cloud Server diposisikan sebagai rancangan pengembangan (E4)." },
          ],
        },
      ],
      strip: {
        text: "Disiplin metrik: evaluasi memakai **PDR**, **PLR**, **Throughput**, **IAT**, RSSI/SNR (`ATI7`), dan galat CRC/framing. Nilai **OWD** selalu dilaporkan sebagai `NOT MEASURED` karena jam antarperangkat belum sinkron UTC.",
      },
      notes: "Tekankan 2 poin utama: alasan pemilihan dual-hop dan batasan tegas agar fokus pengujian tetap objektif.",
    },
    ch(2, "Sumber: Bab 1 Laporan Progres Proyek Akhir PENS.")
  );

  // 03 KPI & Milestone
  buildKpiGrid(
    pres,
    {
      kicker: "Ringkasan eksekutif progres",
      title: "Empat subsistem inti telah beroperasi di lapangan dengan 90,3 menit rekaman terkurasi lintas delapan sesi.",
      kpis: [
        { label: "Arsip Terkurasi", value: "8", unit: "sesi", dotTone: "blue", sub: "5.415,35 s (90,3 menit) · dari 26 total sesi SQLite" },
        { label: "PDR Hop 1 Optimal", value: "98,27", unit: "%", dotTone: "teal", sub: "E1 stabil · 455 pkt valid · −54 s.d. −66 dBm (3 Des)" },
        { label: "PDR Hop 2 LOS Optimal", value: "99,22", unit: "%", dotTone: "teal", sub: "E3 6 m · 253/255 frame · >98,9% hingga med 48,4 m" },
        { label: "Framing Error (≤48 m)", value: "0", unit: "frame", dotTone: "teal", sub: "Penyangga HM-TRP 512 B bebas luapan (120 B / 65 ms)" },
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
    ch(3, "Sumber: Rekapitulasi `dashboard.sqlite3` dan Laporan Progres Bab 4 (28 Nov, 30 Nov, 3 Des 2026).")
  );

  // 04 Arsitektur Dual-Hop (figureTop full width)
  buildFigureInsight(
    pres,
    {
      kicker: "Desain sistem (Bab 3)",
      title: "Pemisahan pita Wi-Fi 2,4 GHz di darat dan radio SiK 433 MHz ke udara menjaga relai tetap tangguh.",
      figure: FIG("fig3-2-system-block-diagram.png"),
      figureTop: true,
      caption: "Gambar 3.2 — Diagram blok ruang lingkup sistem komunikasi dual-hop WSN–UGV–UAV.",
      insightTitle: "Aliran data end-to-end",
      insights: [
        { lead: "Hop 1 (UDP `:5005`):", text: "3 simpul statis `.11`–`.13` mengirim `594`–`657 B` tiap 1 s ke SoftAP kanal 6." },
        { lead: "Validasi & Buffer UGV:", text: "Pelacakan urut per `(node_id, boot_id)` dengan Latest-State RAM Buffer & antrean MicroSD." },
        { lead: "Hop 2 (`@SIK|`):", text: "Format `@SIK|<CRC32>|<JSON>` dikirim ke UAV-01 mode receive-only tanpa Wi-Fi/BT." },
      ],
      callout: {
        label: "Mengapa dual-band?",
        tone: "neutral",
        text: "Pemisahan 2,4 GHz (klaster lokal) dan 433 MHz (tautan udara) meniadakan interferensi langsung antarlompatan.",
      },
      notes: "Jelaskan aliran data dari kiri ke kanan: 3 node sensor → UGV-01 sebagai relai cerdas → UAV-01 RX-only → USB UART laptop untuk perekaman SANCHAR.",
    },
    ch(4, "Sumber: Laporan Progres Bab 3 (Gambar 3.2 & konfigurasi firmware aktif).")
  );

  // 05 Mitigasi Tabrakan & Pacing
  buildFigureInsight(
    pres,
    {
      kicker: "Mitigasi tabrakan & perlindungan penyangga",
      title: "Pemecahan paket 120 byte tiap 65 ms mencegah luapan penyangga serial 512 byte pada radio SiK.",
      figure: FIG("fig3-5-collision-mitigation-pacing.png"),
      figW: 7.30,
      caption: "Gambar 3.5 — Skema mitigasi tabrakan 3 lapis dan chunked TX pacing.",
      insightTitle: "Mekanisme perlindungan 3 lapis",
      metrics: [
        { label: "Ukuran potongan", value: "120 B / 65 ms" },
        { label: "Spasi kanal FHSS", value: "79,5 kHz" },
      ],
      insights: [
        { lead: "Akar masalah HM-TRP:", text: "Dengan `RTSCTS=0` dan `ECC=1`, kirim utuh `>512 B` (frame `615`–`665 B`) meluapkan `rx_buf` sekitar byte 533." },
        { lead: "Chunked TX non-blocking:", text: "`stepSiKTxDrain` memecah frame menjadi potongan `120 B` tiap `65 ms` dengan jeda antar-frame `700 ms`." },
        { lead: "Profil 433 MHz 20 kanal:", text: "`S10=20`, `S15=131` pada `433,050`–`434,800 MHz` memberi spasi 79,5 kHz (> GFSK ~76,8 kHz)." },
      ],
      callout: {
        label: "Integritas frame",
        tone: "neutral",
        text: "Poling non-blocking `ATI7` membaca RSSI/Noise/SNR sambil keluar via `ATO`; CRC-32 menyaring paket rusak di UAV.",
      },
      notes: "Jelaskan masalah buffer 512 B HM-TRP yang teratasi oleh pacing 120 B / 65 ms dan profil kanal S10=20, S15=131.",
    },
    ch(5, "Sumber: Laporan Progres Bab 3 (`S0`–`S15` identik pada UGV & UAV; lihat Lampiran A1).")
  );

  // 06 Implementasi SANCHAR
  buildDemoSplit(
    pres,
    {
      kicker: "Perangkat lunak evaluasi & pemeliharaan",
      title: "Aplikasi web lokal SANCHAR mengotomatisasi perekaman serial, audit QoS lintas hop, dan pembaruan OTA.",
      screens: [
        { src: FIG("fig3-sanchar-topology.png"), caption: "Topologi live SANCHAR: status 3 simpul WSN, UGV-01, tautan SiK 433 MHz, dan UAV-01." },
        { src: FIG("fig3-sanchar-map.png"), caption: "Peta lintasan GNSS UGV/UAV dan korelasi posisi terhadap kualitas sinyal secara lokal." },
      ],
      capabilities: [
        { eyebrow: "Capture & schema", title: "Deteksi Peran Otomatis", text: "Satu port USB-UART 115,2 kbps membedakan `TELEMETRY_JSON:`, `SYSTEM_JSON:`, dan `UAV_JSON:` ke CSV & SQLite." },
        { eyebrow: "Mesin analisis", title: "Audit QoS Rust + Python", text: "Kalkulasi PDR/PLR/Throughput per `boot_id`, cross-check firmware vs logger, dan akselerasi Rust." },
        { eyebrow: "Pemeliharaan", title: "OTA Wi-Fi Berbasis LittleFS", text: "Staging internal flash LittleFS UGV (3,375 MiB), HMAC-SHA256, & verifikasi SHA-256 ke simpul WSN." },
      ],
      notes: "Tekankan bahwa presentasi berfokus pada judul resmi PA PENS. Nama SANCHAR disebut sebagai alat bantu evaluasi lokal pendukung pengukuran Bab 4.",
    },
    ch(6, "Sumber: Dashboard web lokal SANCHAR (100% offline, font & modul ter-host mandiri).")
  );

  // 07 Tabel Skenario Uji
  buildTable(
    pres,
    {
      kicker: "Desain eksperimen (Bab 4.1–4.4)",
      title: "Evaluasi lapangan dibagi ke dalam empat skenario berjenjang (E1–E4) di Kampus PENS dan Pasuruan/Bangil.",
      columns: [
        { label: "Skenario", w: 0.21, strong: true },
        { label: "Variabel Utama", w: 0.28 },
        { label: "Keluaran Metrik", w: 0.30 },
        { label: "Status Arsip", w: 0.21, align: "left" },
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
    ch(7, "Sumber: Tabel 4.1 & Tabel 4.4 Laporan Progres Bab 4. Rekap per sesi tersedia di Lampiran A1.")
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
      insightTitle: "Kontras dua rezim sinyal",
      metrics: [
        { label: "3 Des (N1, N3)", value: "98,27% PDR" },
        { label: "28 Nov (3 Simpul)", value: "65,50% PDR" },
      ],
      insights: [
        { lead: "Sinyal kuat (3 Des, PENS):", text: "455 pkt valid pada −54 s.d. −66 dBm (24,8–38,7 m). Med IAT **1.000,0 ms**; Throughput **8.596,20 bit/s**." },
        { lead: "Sinyal marginal (28 Nov):", text: "562 pkt dari 3 simpul pada −85 s.d. −89 dBm. PDR turun ke **60,40%–75,28%** akibat jeda putus panjang." },
        { lead: "Catatan grafik panel (b):", text: "Byte dibagi durasi penuh sesi (28 Nov mencakup **635,1 s** fase siaga `zone_id=0`)." },
      ],
      callout: { label: "Inti temuan E1", tone: "neutral", text: "Pada jarak dekat–menengah dengan RSSI > −70 dBm, penerimaan Hop 1 presisi dan nyaris tanpa kehilangan paket." },
      notes: "Siapkan jawaban bila penguji membandingkan Throughput panel (b) dengan Tabel 4.7: sesi 28 Nov memiliki 635,1 s waktu siaga di awal.",
    },
    ch(8, "Sumber: Tabel 4.7 & Gambar 4.5 Bab 4 (`20261203_142301`, `20261128_080927`).")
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
        { lead: "Transisi zona dinamis:", text: "Sesi kedua mencatat 5 kali transisi (`0→1→3→7→3→7`) dengan median RSSI −80 s.d. −83 dBm." },
      ],
      callout: { label: "Implikasi desain", tone: "neutral", text: "Pemisahan `connected_mask` dan `usable_mask` mencegah relai menganggap tautan Wi-Fi lemah sebagai siap kirim." },
      notes: "Di lahan terbuka, jarak 40 m belum memutus asosiasi Wi-Fi walau data sudah kedaluwarsa — inilah alasan pemisahan dua mask.",
    },
    ch(9, "Sumber: Tabel 4.8 & Gambar 4.6 Bab 4 (30 Nov 2026, Kampus PENS). Fase diskret A–C: Perlu Data.")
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
      insightTitle: "Stabilitas tautan udara sub-GHz",
      metrics: [
        { label: "PDR ≤48,4 m", value: "98,91–99,22%" },
        { label: "Median SNR", value: "56,8–81,6 dB" },
      ],
      insights: [
        { lead: "3 sesi representatif:", text: "Pada 6,0 m (99,22%), 37,9 m (99,19%), dan 48,4 m (98,91%) tercatat **0 framing error** dan 2–7 galat CRC-32." },
        { lead: "Jarak terjauh (60,4 m med):", text: "Sesi `131125` (maks 70,2 m) mencatat PDR **88,17%** (13 CRC, 5 framing) saat RSSI min turun ke −82,3 dBm." },
        { lead: "Sensitivitas sampel kecil:", text: "Sesi `151755` (`expected=52`, 17 sampel GNSS) sangat dipengaruhi 7 paket hilang sehingga PDR 86,54%." },
      ],
      callout: { label: "Inti temuan E3", tone: "neutral", text: "Seluruh frame rusak disaring oleh IEEE 802.3 CRC-32 sebelum dihitung ke Throughput (`1.839–3.488 bit/s`)." },
      notes: "Bandingkan langsung sesi 080927: saat Hop 1 hanya 65,50%, Hop 2 SiK 433 MHz tetap 99,19% PDR dengan 0 framing error.",
    },
    ch(10, "Sumber: Tabel 4.10 & Gambar 4.7 Bab 4 (28 Nov 2026, Pasuruan/Bangil; mekanisme `uav_ack`).")
  );

  // 11 Korelasi RSSI-PDR
  buildFigureInsight(
    pres,
    {
      kicker: "Analisis korelasi & audit keterbatasan",
      title: "Korelasi moderat (r = 0,419) membuktikan mobilitas dan multipath ikut memicu kehilangan paket Hop 1.",
      figure: FIG("fig4-8-cross-session-rssi-pdr.png"),
      figW: 7.05,
      caption: "Gambar 4.8 — Regresi linear median Wi-Fi RSSI terhadap PDR Hop 1 (`n = 24`, `expected ≥ 10`).",
      insightTitle: "Temuan statistik & transparansi",
      metrics: [
        { label: "Pearson (n=24)", value: "r = 0,4190" },
        { label: "Determinasi / p", value: "R² = 0,176 · p = 0,042" },
      ],
      insights: [
        { lead: "RSSI bukan satu-satunya faktor:", text: "Spearman `ρ = 0,1934` (`n=27`: `r = 0,3366`, `p = 0,0861`). Titik gerak E2 jauh di bawah garis regresi." },
        { lead: "Status MicroSD aktual:", text: "26 sesi SQLite mencatat `sd_ready = false` (`sd_write_errors = 0`, `sd_queue_dropped` 2.481–7.958 baris)." },
        { lead: "Catatan penerima UAV:", text: "Sesi 28 Nov memakai `uav_ack` diagnostik agar GNSS dan ACK tersimpan dalam satu berkas sesi." },
      ],
      callout: { label: "Integritas akademik", tone: "neutral", text: "Semua keterbatasan perangkat & data kosong dicatat eksplisit — tanpa interpolasi atau angka fiktif." },
      notes: "Transparansi ilmiah adalah nilai tambah: jelaskan sebab `sd_ready=false` dan `uav_ack` serta rencananya di slide 12.",
    },
    ch(11, "Sumber: Subbab 4.6.4 & 4.7 Laporan Progres Bab 4.")
  );

  // 12 Roadmap Keterbatasan
  buildRoadmap(
    pres,
    {
      kicker: "Agenda menuju sidang akhir",
      title: "Lima celah validasi teridentifikasi jelas dan menjadi target utama pengambilan data tahap akhir.",
      items: [
        { title: "Tangkapan murni ESP32 `UAV_JSON`", evidence: "5 sesi 28 Nov memakai `uav_ack` diagnostik.", action: "Uji ulang memakai ESP32 DevKit V1 RX-only tanpa Wi-Fi/BT (`UAV_JSON:`)", status: "Prioritas 1", tone: "danger" },
        { title: "Penyimpanan MicroSD aktif", evidence: "Seluruh sesi `sd_ready = false` (drop 2.481–7.958).", action: "Pasang MicroSD FAT32 dan verifikasi `sd_ready = true`, `dropped = 0`, `err = 0`.", status: "Prioritas 1", tone: "danger" },
        { title: "E3 NLOS & E2 fase diskret A–C", evidence: "Belum ada sesi NLOS setara & stempel waktu fase.", action: "Rekam E3 NLOS berjarak sepadan dan tandai manual waktu fase A–C E2.", status: "Prioritas 2", tone: "amber" },
        { title: "Metadata antena & alat ukur jarak", evidence: "Jenis antena, tinggi pasang, referensi jarak kosong.", action: "Lengkapi log antena, elevasi, dan jarak meteran untuk analisis Fresnel zone.", status: "Prioritas 2", tone: "amber" },
        { title: "Integrasi dua klaster & Server (E4)", evidence: "Menunggu perakitan UGV-02 & SiK Gateway.", action: "Uji giliran 6 sumber dan validasi ukuran JSON aktual (3,59–4,21 KB).", status: "Menunggu HW", tone: "blue" },
      ],
      strip: {
        text: "Progres terbaru: tahap **OTA Wi-Fi UGV → Node** telah bermigrasi ke **LittleFS internal flash** (3,375 MiB) sehingga tidak lagi bergantung pada MicroSD.",
      },
      notes: "Setiap celah validasi memiliki target angka terukur untuk pengujian lapangan menjelang sidang akhir.",
    },
    ch(12, "Sumber: Subbab 4.7.3 Laporan Progres Bab 4 & status `OTA_PLAN.md`.")
  );

  // 13 Kesimpulan (bertahan selama Q&A)
  buildConclusion(
    pres,
    {
      kicker: "Kesimpulan sementara & sesi diskusi",
      title: "Arsitektur dual-hop 2,4 GHz + 433 MHz layak mengalirkan data terverifikasi ke tahap akhir.",
      takeaways: [
        { title: "Pacing 120 B / 65 ms Efektif", text: "Chunked TX non-blocking dan profil 20 kanal FHSS menjaga penyangga 512 B HM-TRP bebas luapan dengan 0 framing error hingga median 48,4 m.", metric: "0 framing error ≤48 m" },
        { title: "Keandalan Tautan Terukur", text: "Hop 1 mencapai PDR 97,89%–100% pada sinyal kuat (−54 s/d −66 dBm), sedangkan Hop 2 SiK 433 MHz mempertahankan PDR 98,91%–99,22% (LOS).", metric: "PDR Hop 2 >98,9%" },
        { title: "Transparansi & Kesiapan Uji", text: "Korelasi moderat RSSI–PDR (`r = 0,4190`), OWD `NOT MEASURED`, serta 5 celah validasi (UAV_JSON, MicroSD, NLOS, metadata, E4) telah terpetakan.", metric: "8 sesi · 90,3 menit" },
      ],
      qa: {
        title: "Kesimpulan — Siap Diskusi & Tanya Jawab",
        subtitle: "Slide ini tetap ditampilkan selama sesi Q&A. Klik tab Lampiran A1 atau A2 pada navbar atas untuk rincian teknis.",
        identity: "**Arya Pradhana Nugroho** · NRP `2223600011`\nPembimbing: Dr.\u00a0Ir.\u00a0Prima Kristalina, M.T. & Febby Ronaldo, S.Tr.T., M.Tr.Kom.",
      },
      notes: "Biarkan slide ini tetap tampil selama tanya jawab. Klik Lampiran A1 atau A2 pada navbar atas jika penguji meminta rincian sesi atau register EEPROM SiK.",
    },
    ch(13, "Politeknik Elektronika Negeri Surabaya · Proyek Akhir D4 Teknik Telekomunikasi 2026.")
  );

  // 14 Daftar Pustaka
  buildReferences(
    pres,
    {
      kicker: "Daftar pustaka utama",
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
    ch(14, "Selengkapnya (36 rujukan IEEE) tercantum pada Daftar Pustaka Laporan Progres Proyek Akhir.")
  );

  // A1 Lampiran Data Sesi & Register SiK
  buildAppendixA1(
    pres,
    {
      kicker: "Lampiran teknis — data sesi & radio",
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
      kvEyebrow: "Holybro SiK HM-TRP · UGV & UAV identik",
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
    ch(15, "Lampiran A1 — Ditampilkan bila penguji menanyakan rincian sesi atau parameter EEPROM SiK.", "A1")
  );

  // A2 Lampiran Diagram Skenario & Rumus QoS
  buildAppendixA2(
    pres,
    {
      kicker: "Lampiran teknis — skenario & rumus QoS",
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
    ch(16, "Lampiran A2 — Skenario eksperimen E1–E3 dan formula metrik QoS.", "A2")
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
    "Template Bimbingan Progres PA PENS (Warm Alabaster Light, Canva-ready, Clickable Topbar)"
  );
  const total = 7;
  const primaryTabs = [
    { label: "Sampul", slide: 1 },
    { label: "Ringkasan", slide: 2 },
    { label: "Highlight", slide: 3 },
    { label: "Evaluasi", slide: 4 },
    { label: "Keputusan", slide: 5 },
    { label: "Rencana", slide: 6 },
    { label: "Penutup", slide: 7 },
  ];
  const slideJumps = primaryTabs.map((t) => ({
    label: String(t.slide).padStart(2, "0"),
    slide: t.slide,
    tip: `${String(t.slide).padStart(2, "0")} · ${t.label}`,
  }));
  const ch = (idx, src) => ({
    currentSlide: idx,
    headerInst: "PENS · Bimbingan Progres PA",
    primaryTabs,
    secondaryTabs: [],
    slideJumps,
    source: src,
    displayNum: `${String(idx).padStart(2, "0")} / ${String(total).padStart(2, "0")}`,
  });

  buildCover(
    pres,
    {
      badge: "Bimbingan Progres · Pekanan",
      eyebrow: "Dual-Hop WSN → UGV → UAV · Progres Proyek Akhir",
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
      notes: "Template bimbingan mingguan. Perbarui tanggal dan angka terbaru langsung di PowerPoint atau Canva.",
    },
    ch(1, "")
  );

  buildKpiGrid(
    pres,
    {
      kicker: "Status pekerjaan pekan berjalan",
      title: "OTA LittleFS, laporan progres Bab 4, dan delapan sesi terkurasi telah siap ditinjau pada bimbingan ini.",
      kpis: [
        { label: "Bab 4 Progress Report", value: "9/9", dotTone: "teal", sub: "Lulus metrik bahasa & kompilasi Typst 58 hlm (0 warning)" },
        { label: "Sesi Lapangan Valid", value: "8", unit: "sesi", dotTone: "blue", sub: "Total 5.415,35 s (90,3 menit) dari 26 sesi SQLite" },
        { label: "Staging OTA UGV", value: "3,375", unit: "MiB", dotTone: "teal", sub: "LittleFS internal flash tanpa bergantung MicroSD" },
        { label: "PDR Hop 2 ≤48 m", value: "98,9", unit: "%+", dotTone: "teal", sub: "LOS · 0 framing error (pacing 120 B tiap 65\u00a0ms)" },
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
    ch(2, "Sumber: `AGENT_LOG.md`, `OTA_PLAN.md`, dan Laporan Progres Bab 4.")
  );

  buildFigureInsight(
    pres,
    {
      kicker: "Highlight eksperimen / perubahan teknis",
      title: "Tautan SiK 433 MHz menjaga PDR >98,9% hingga median 48,4 m sebelum galat mulai naik pada 60,4 m.",
      figure: FIG("fig4-7-e3-hop2-distance-qos.png"),
      figW: 7.45,
      caption: "Ganti gambar ini setiap pekan sesuai hasil uji terbaru (saat ini: Gambar 4.7 — E3 Hop 2).",
      insightTitle: "3 poin kunci untuk dibahas",
      metrics: [
        { label: "Sesi 6 m – 48 m", value: "0 Frame Err" },
        { label: "Jarak 2D maks.", value: "70,17 m" },
      ],
      insights: [
        { lead: "Bukti utama:", text: "Pada 6,0 m (99,22%), 37,9 m (99,19%), dan 48,4 m (98,91%), pacing 120 B/65 ms sukses mencegah luapan." },
        { lead: "Batas kerja saat ini:", text: "Di 60,4 m median (maks 70,2 m), PDR turun ke 88,17% dengan 13 CRC error dan 5 framing error." },
        { lead: "Kebutuhan penguatan:", text: "Perlu pembanding kondisi NLOS pada jarak setara dan pencatatan tinggi/jenis antena." },
      ],
      callout: { label: "Fokus diskusi", tone: "neutral", text: "Apakah rentang jarak uji LOS (hingga 70 m) sudah memadai, atau perlu diperluas ke >100 m dengan antena terukur?" },
      notes: "Slide paling sering diperbarui setiap minggu: cukup ganti gambar grafik dan 3 poin ringkas.",
    },
    ch(3, "Sumber: Sesi 28 Nov 2026 (`results/raw_data/multi_node_telemetry/`). OWD: `NOT MEASURED`.")
  );

  buildTwoCol(
    pres,
    {
      kicker: "Evaluasi jujur pekan ini",
      title: "Jalur OTA internal flash dan analisis Bab 4 siap, sementara MicroSD dan `UAV_JSON:` masih perlu uji ulang.",
      columns: [
        {
          eyebrow: "Berjalan sesuai rencana",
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
          eyebrow: "Perlu perhatian",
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
    ch(4, "Sumber: Status build `pio run`, `unittest`, dan `dashboard.sqlite3`.")
  );

  buildRoadmap(
    pres,
    {
      kicker: "Keputusan yang diharapkan",
      title: "Tiga pertanyaan kunci membutuhkan arahan dosen sebelum pengambilan data tahap akhir.",
      items: [
        { title: "Target jarak & skenario NLOS E3", evidence: "Data LOS saat ini menjangkau median 6–60,4 m (maks 70,2 m).", action: "Konfirmasi apakah uji NLOS cukup di 2–3 titik (mis. 20 m, 40 m, 60 m) di sekitar kampus PENS.", actionLabel: "Usulan:", status: "Butuh Arahan", tone: "amber" },
        { title: "Cakupan Skenario E4 pada Sidang Akhir", evidence: "Perangkat UGV-02 & SiK Gateway belum dirakit.", action: "Konfirmasi apakah E4 tetap rancangan konseptual atau perlu prototipe minimal.", actionLabel: "Usulan:", status: "Butuh Arahan", tone: "amber" },
        { title: "Protokol dokumentasi uji lapangan baru", evidence: "Metadata antena, elevasi, dan waktu fase E2 belum ada.", action: "Tetapkan lembar catatan manual (tinggi antena, jarak meteran, waktu fase A–C).", actionLabel: "Usulan:", status: "Siap Jalan", tone: "blue" },
      ],
      strip: {
        text: "Setelah keputusan disepakati, catat langsung arahan dosen di slide Penutup (07) atau di `AGENT_LOG.md` untuk pertemuan pekan depan.",
      },
      notes: "Minta keputusan eksplisit untuk setiap poin agar pekerjaan pekan depan terarah.",
    },
    ch(5, "Sumber: Evaluasi Bab 4 Laporan Progres & `OTA_PLAN.md`.")
  );

  buildTable(
    pres,
    {
      kicker: "Rencana kerja pekan depan",
      title: "Empat langkah terukur disiapkan untuk diselesaikan sebelum pertemuan bimbingan berikutnya.",
      columns: [
        { label: "Tugas / Aksi", w: 0.30, strong: true },
        { label: "Output Konkret", w: 0.26 },
        { label: "Kriteria Selesai", w: 0.28 },
        { label: "Status", w: 0.16, align: "left" },
      ],
      rows: [
        ["Flash USB UGV & uji bangku OTA LittleFS", "Log `OTA_STATUS` & 2 uji kirim node", "`fs=1`, auto-cleanup aktif, node naik versi", { pill: "Pekan Ini", tone: "teal" }],
        ["Pasang MicroSD FAT32 pada UGV-01", "1 sesi uji tulis stabil ≥10 menit", "`sd_ready = true`, `sd_queue_dropped = 0`", { pill: "Pekan Ini", tone: "teal" }],
        ["Rekam ulang E3 memakai `UAV_JSON:` murni", "1 set log LOS + 1 set log NLOS", "CRC-32 terverifikasi, Wi-Fi/BT UAV mati", { pill: "Pekan +1", tone: "blue" }],
        ["Uji E2 berstempel waktu fase A–C", "CSV log + lembar waktu manual", "Waktu masuk/keluar zona terukur presisi", { pill: "Pekan +2", tone: "blue" }],
      ],
      note: "Seluruh berkas rekaman baru diarsipkan ke `results/raw_data/multi_node_telemetry/` tanpa menimpa data lama.",
      notes: "Konfirmasi urutan prioritas bersama pembimbing.",
    },
    ch(6, "Sumber: Penjadwalan kerja lanjutan Progres PA PENS.")
  );

  buildConclusion(
    pres,
    {
      kicker: "Konfirmasi akhir bimbingan",
      title: "Ringkasan tindak lanjut dan catatan arahan dosen pembimbing.",
      takeaways: [
        { title: "Hasil Terkonfirmasi", text: "OTA LittleFS siap uji bangku, laporan progres Bab\u00a01–4 terkompilasi bersih, dan 8 sesi arsip telah terdokumentasi jujur.", metric: "Bab 1–4 siap" },
        { title: "Fokus Uji Terdekat", text: "Validasi bench OTA LittleFS tanpa MicroSD, disusul pemasangan MicroSD FAT32 dan pengambilan log `UAV_JSON:` murni.", metric: "Uji lapangan berikutnya" },
        { title: "Catatan Hasil Bimbingan", text: "[Isi poin arahan/revisi dari dosen pembimbing setelah sesi selesai untuk arsip pertemuan berikutnya.]", metric: "Untuk diisi saat diskusi" },
      ],
      qa: {
        title: "Terima Kasih atas Arahan & Masukannya",
        subtitle: "Siap menerima saran teknis untuk penyempurnaan pengujian tahap akhir.",
        identity: "**Arya Pradhana Nugroho** · NRP `2223600011`\nD4 Teknik Telekomunikasi · PENS 2026",
      },
      notes: "Gunakan kartu ke-3 untuk mencatat hasil diskusi sebelum pertemuan berakhir.",
    },
    ch(7, "Bimbingan Progres Proyek Akhir — Politeknik Elektronika Negeri Surabaya.")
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
    "10 Master Layout Siap Salin di PowerPoint & Canva (Warm Alabaster Light, Clickable Topbar)"
  );
  const total = 10;
  const primaryTabs = [
    { label: "Sampul", slide: 1 },
    { label: "Seksi", slide: 2 },
    { label: "KPI", slide: 3 },
    { label: "2 Kolom", slide: 4 },
    { label: "Grafik", slide: 5 },
    { label: "Diagram", slide: 6 },
    { label: "Tabel", slide: 7 },
    { label: "Demo", slide: 8 },
    { label: "Roadmap", slide: 9 },
    { label: "Simpulan", slide: 10 },
  ];
  const slideJumps = primaryTabs.map((t) => ({
    label: String(t.slide).padStart(2, "0"),
    slide: t.slide,
    tip: `${String(t.slide).padStart(2, "0")} · ${t.label}`,
  }));
  const ch = (idx, src) => ({
    currentSlide: idx,
    headerInst: "Katalog Blueprint Layout",
    primaryTabs,
    secondaryTabs: [],
    slideJumps,
    source: src,
    displayNum: `${String(idx).padStart(2, "0")} / ${String(total).padStart(2, "0")}`,
  });

  buildCover(
    pres,
    {
      badge: "Blueprint 01 · Sampul Resmi",
      eyebrow: "Contoh sampul PENS (edit langsung di PowerPoint atau Canva)",
      title: "Judul Proyek Akhir atau Topik Bimbingan Ditulis Ringkas pada Area Ini",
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
    },
    ch(1, "")
  );

  buildSection(
    pres,
    {
      number: "02",
      title: "Pembatas Bagian / Bab Presentasi",
      lead: "Gunakan saat berpindah topik besar (misalnya dari Desain Sistem menuju Hasil Eksperimen) agar penguji mudah mengikuti alur.",
      previewLabel: "Di bagian ini",
      points: [
        { lead: "Poin 1:", text: "Gambaran singkat isi subbagian pertama yang akan dibahas." },
        { lead: "Poin 2:", text: "Metrik, bukti grafik, atau keputusan utama pada bagian ini." },
        { lead: "Poin 3:", text: "Keterkaitan menuju bagian berikutnya." },
      ],
      notes: "Blueprint 02 — Pembatas bab.",
    },
    ch(2, "Blueprint 02 · Pembatas Bab")
  );

  buildKpiGrid(
    pres,
    {
      kicker: "Blueprint 03 · KPI + Milestone",
      title: "Empat kolom KPI dalam satu strip hairline di atas papan pelacak progres milestone.",
      kpis: [
        { label: "Metrik Utama 1", value: "98,5", unit: "%", dotTone: "teal", sub: "Penjelasan ringkas konteks angka" },
        { label: "Metrik Utama 2", value: "12", unit: "unit", dotTone: "blue", sub: "Gunakan NOT MEASURED bila belum diukur" },
        { label: "Metrik Utama 3", value: "3,4", unit: "kbps", dotTone: "teal", sub: "Selalu gunakan istilah Throughput" },
        { label: "Metrik Utama 4", value: "0", unit: "err", dotTone: "teal", sub: "Jangan isi 0 untuk data yang belum ada" },
      ],
      milestoneTitle: "Papan Status Milestone (Opsional)",
      milestoneMeta: "3–6 sel terbagi garis hairline",
      milestones: [
        { name: "Tahap A (Selesai)", status: "Selesai", tone: "teal", pct: 100, desc: "Deskripsi singkat deliverable yang sudah rampung." },
        { name: "Tahap B (Berjalan)", status: "Berjalan", tone: "amber", pct: 65, desc: "Progres saat ini dan item yang masih dikerjakan." },
        { name: "Tahap C (Terbuka)", status: "Perlu Data", tone: "danger", pct: 20, desc: "Alasan tertunda atau prasyarat berikutnya." },
      ],
      notes: "Blueprint 03 — KPI & Milestone.",
    },
    ch(3, "Blueprint 03 · KPI + Milestone")
  );

  buildTwoCol(
    pres,
    {
      kicker: "Blueprint 04 · Dua Kolom",
      title: "Dua kolom seimbang untuk perbandingan konsep, masalah vs batasan, atau berhasil vs kendala.",
      columns: [
        {
          eyebrow: "Subjudul konteks sisi kiri",
          title: "Sisi Pertama",
          items: [
            { lead: "Poin utama 1:", text: "Tampil langsung tanpa animasi per-poin agar presentasi cepat dan tegas." },
            { lead: "Poin utama 2:", text: "Jaga 1–2 baris per poin agar mudah dipindai penguji dari jarak jauh." },
          ],
          callout: { label: "Catatan kiri", tone: "neutral", text: "Kotak catatan datar opsional di bagian bawah kartu." },
        },
        {
          eyebrow: "Subjudul konteks sisi kanan",
          title: "Sisi Kedua",
          items: [
            { lead: "Poin utama 3:", text: "Cocok untuk daftar batasan, asumsi, atau ringkasan temuan." },
            { lead: "Poin utama 4:", text: "Gunakan font monospace untuk `ID`, `IP`, atau register." },
          ],
          callout: { label: "Peringatan opsional", tone: "amber", text: "Gunakan tint amber hanya untuk peringatan/anomali nyata." },
        },
      ],
      strip: { text: "Pita catatan datar opsional di bagian bawah slide dua kolom (tanpa pill dekoratif)." },
      notes: "Blueprint 04 — Dua kolom.",
    },
    ch(4, "Blueprint 04 · Dua Kolom")
  );

  buildFigureInsight(
    pres,
    {
      kicker: "Blueprint 05 · Grafik Kiri + Insight Kanan",
      title: "Tata letak standar hasil akademik: satu grafik di kiri dan interpretasi 'so what' di kanan.",
      figure: FIG("fig4-5-e1-hop1-pdr-throughput.png"),
      figW: 7.62,
      caption: "Ganti gambar dengan klik kanan → Change Picture (PowerPoint) atau seret gambar baru (Canva).",
      insightTitle: "Interpretasi & temuan",
      metrics: [
        { label: "Ringkasan A", value: "98,27%" },
        { label: "Ringkasan B", value: "65,50%" },
      ],
      insights: [
        { lead: "Pola utama:", text: "Sebutkan angka penting yang langsung mendukung judul slide (Action Title)." },
        { lead: "Anomali / penyebab:", text: "Jelaskan mengapa terjadi perbedaan antar-kondisi secara objektif." },
        { lead: "Relevansi desain:", text: "Kaitkan hasil dengan keputusan teknis atau pengujian berikutnya." },
      ],
      callout: { label: "Inti temuan", tone: "neutral", text: "Satu kalimat tegas yang harus diingat audiens dari grafik ini." },
      notes: "Blueprint 05 — Grafik kiri + interpretasi kanan.",
    },
    ch(5, "Blueprint 05 · Grafik Kiri + Insight Kanan")
  );

  buildFigureInsight(
    pres,
    {
      kicker: "Blueprint 06 · Diagram Lebar Atas",
      title: "Tata letak khusus diagram blok atau arsitektur sangat lebar agar semua label tetap terbaca.",
      figure: FIG("fig3-2-system-block-diagram.png"),
      figureTop: true,
      caption: "Gunakan layout ini untuk gambar dengan rasio lebar > 2,5 : 1.",
      insightTitle: "3 tahap utama",
      insights: [
        { lead: "Tahap 1:", text: "Penjelasan ringkas blok masukan atau sisi pengirim." },
        { lead: "Tahap 2:", text: "Penjelasan ringkas pemrosesan tengah atau relai." },
        { lead: "Tahap 3:", text: "Penjelasan ringkas sisi penerima atau keluaran." },
      ],
      callout: { label: "Ringkasan", tone: "neutral", text: "Kesimpulan desain singkat di sebelah kanan." },
      notes: "Blueprint 06 — Diagram lebar di atas + 3 poin bawah.",
    },
    ch(6, "Blueprint 06 · Diagram Lebar Atas")
  );

  buildTable(
    pres,
    {
      kicker: "Blueprint 07 · Tabel Akademik",
      title: "Tabel rapi bergaris horizontal saja dengan status inline titik + teks di atas latar putih.",
      columns: [
        { label: "Item / Skenario", w: 0.28, strong: true },
        { label: "Parameter", w: 0.28 },
        { label: "Nilai", w: 0.20, align: "right" },
        { label: "Status", w: 0.24, align: "left" },
      ],
      rows: [
        ["Contoh Baris 1", "Format teks & `mono`", "99,22%", { pill: "Tersedia", tone: "teal" }],
        ["Contoh Baris 2", "Angka rata kanan", "1.839,2 bit/s", { pill: "Sebagian", tone: "amber" }],
        ["Contoh Baris 3", "Data belum diambil", "—", { pill: "Perlu Data", tone: "danger" }],
      ],
      note: "Catatan kaki tabel diletakkan di pita bawah ini. Mudah menambah baris langsung di PowerPoint atau Canva.",
      notes: "Blueprint 07 — Tabel akademik.",
    },
    ch(7, "Blueprint 07 · Tabel Akademik")
  );

  buildDemoSplit(
    pres,
    {
      kicker: "Blueprint 08 · Demo Dua Layar",
      title: "Dua tangkapan layar aplikasi/perangkat berdampingan di atas strip tiga kapabilitas.",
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
    ch(8, "Blueprint 08 · Demo Dua Layar")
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
    ch(9, "Blueprint 09 · Kendala & Roadmap")
  );

  buildConclusion(
    pres,
    {
      kicker: "Blueprint 10 · Kesimpulan Q&A",
      title: "Slide kesimpulan tetap berada di layar selama tanya jawab sesuai standar akademik.",
      takeaways: [
        { title: "Kesimpulan 1", text: "Rangkum jawaban terhadap rumusan masalah utama dengan angka terukur.", metric: "Ringkasan KPI 1" },
        { title: "Kesimpulan 2", text: "Rangkum keberhasilan desain atau mekanisme penting yang dibangun.", metric: "Ringkasan KPI 2" },
        { title: "Kesimpulan 3", text: "Nyatakan keterbatasan secara jujur dan target tahap berikutnya.", metric: "Target berikutnya" },
      ],
      qa: {
        title: "Siap Diskusi & Tanya Jawab",
        subtitle: "Salin slide ini ke akhir deck bimbingan atau sidang Anda.",
        identity: "**Nama Mahasiswa** · NRP `XXXXXXXXXX`\nD4 Teknik Telekomunikasi · PENS",
      },
      notes: "Blueprint 10 — Kesimpulan Q&A. Anda juga bisa menyalin Lampiran A1/A2 dan Daftar Pustaka dari Template Sidang.",
    },
    ch(10, "Blueprint 10 · Kesimpulan Q&A")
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
