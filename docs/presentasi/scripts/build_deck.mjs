#!/usr/bin/env node
/**
 * Build SANCHAR academic presentation following Gabberflast/academic-pptx-skill
 * guidelines:
 * - Structured Argument (SCR) narrative flow
 * - Complete-sentence Action Titles passing the Ghost Deck test (max 2 lines)
 * - Pure white content slides (#FFFFFF), single typeface (Arial), max 3 colors
 * - Zero accent underlines beneath slide titles (whitespace separation)
 * - 1 exhibit per results slide (left) + telegraphic interpretation (right)
 * - Conclusions as final main slide (stays on screen for Q&A), References, Appendices
 * - Mandatory terminology: ALWAYS "Throughput", NEVER "Goodput"; OWD = NOT MEASURED
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const BUILD_DIR =
  "C:\\Users\\aryqn\\.gemini\\antigravity\\brain\\3064dc40-34f0-4257-b96f-3206ce2bf5bb\\scratch\\pptx_build";
const FIG_DIR = path.join(BUILD_DIR, "figures");
const METRICS_PATH = path.join(BUILD_DIR, "metrics_summary.json");
const OUT_PPTX =
  "d:\\PA-WSN-UGV-UAV\\docs\\presentasi\\Presentasi_Hasil_Pengujian_SANCHAR.pptx";

const require = createRequire(import.meta.url);
const PptxGenJS = require(path.join(BUILD_DIR, "node_modules", "pptxgenjs"));

const summary = JSON.parse(fs.readFileSync(METRICS_PATH, "utf-8"));
const gt = summary.grand_totals;

function fmtInt(n) {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

const COLORS = {
  bg: "FFFFFF",
  primary: "1F4E79",
  accent: "2E75B6",
  emphasis: "C55A11",
  body: "2D2D2D",
  muted: "595959",
  tint: "F0F4F8",
  callout: "EBF3FA",
  warnFill: "FFF2CC",
  border: "CBD5E1",
  white: "FFFFFF",
};

const FONT = "Arial";
const MARGIN = 0.5;
const SECTIONS = [
  "Konteks",
  "Arsitektur & Paket",
  "Evaluasi Hop 1",
  "Evaluasi Hop 2 & GNSS",
  "Rencana Bab IV",
];

function addBreadcrumb(pres, slide, activeSection) {
  const barY = 0.0;
  const barH = 0.27;
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0,
    y: barY,
    w: 10.0,
    h: barH,
    fill: { color: COLORS.tint },
    line: { color: COLORS.tint },
  });
  const secW = 10.0 / SECTIONS.length;
  SECTIONS.forEach((sec, idx) => {
    const active = sec === activeSection;
    slide.addText(sec, {
      x: idx * secW,
      y: barY,
      w: secW,
      h: barH - 0.03,
      fontSize: 9.5,
      fontFace: FONT,
      color: active ? COLORS.accent : COLORS.muted,
      bold: active,
      align: "center",
      valign: "middle",
    });
    if (active) {
      slide.addShape(pres.shapes.RECTANGLE, {
        x: idx * secW + secW * 0.12,
        y: barY + barH - 0.035,
        w: secW * 0.76,
        h: 0.035,
        fill: { color: COLORS.accent },
        line: { color: COLORS.accent },
      });
    }
  });
}

function addActionTitle(slide, titleText, fontSize = 20.5, y = 0.34, h = 0.76) {
  slide.addText(titleText, {
    x: MARGIN,
    y,
    w: 9.0,
    h,
    fontSize,
    fontFace: FONT,
    color: COLORS.primary,
    bold: true,
    align: "left",
    valign: "top",
    wrap: true,
    lineSpacingMultiple: 1.12,
  });
}

function addFooter(slide, citation, slideNum) {
  if (citation) {
    slide.addText(citation, {
      x: MARGIN,
      y: 5.22,
      w: 8.4,
      h: 0.28,
      fontSize: 10.5,
      fontFace: FONT,
      color: COLORS.muted,
      align: "left",
      valign: "middle",
    });
  }
  if (slideNum !== undefined && slideNum !== null) {
    slide.addText(String(slideNum), {
      x: 9.0,
      y: 5.22,
      w: 0.5,
      h: 0.28,
      fontSize: 11,
      fontFace: FONT,
      color: COLORS.muted,
      align: "right",
      valign: "middle",
    });
  }
}

function addBulletList(slide, items, opts) {
  const fs = opts.fontSize || 15.0;
  const runs = [];
  items.forEach((it, idx) => {
    const isLast = idx === items.length - 1;
    runs.push({
      text: it.lead,
      options: {
        bold: true,
        fontSize: fs,
        fontFace: FONT,
        color: it.leadColor || COLORS.primary,
        bullet: true,
      },
    });
    runs.push({
      text: it.text,
      options: {
        bold: false,
        fontSize: fs,
        fontFace: FONT,
        color: COLORS.body,
        breakLine: !isLast,
      },
    });
  });
  slide.addText(runs, {
    x: opts.x,
    y: opts.y,
    w: opts.w,
    h: opts.h,
    fontSize: fs,
    fontFace: FONT,
    align: "left",
    valign: "top",
    paraSpaceAfter: opts.paraSpaceAfter ?? 7,
    lineSpacingMultiple: opts.lineSpacingMultiple ?? 1.1,
  });
}

function addResultSlide(pres, cfg) {
  const slide = pres.addSlide();
  slide.background = { color: COLORS.bg };
  addBreadcrumb(pres, slide, cfg.section);
  addActionTitle(slide, cfg.actionTitle, cfg.titleSize || 20.0);

  // Left exhibit scaled cleanly to 5.38 x 3.48 (preserves exact 5.65:3.65 figure ratio)
  slide.addImage({
    path: path.join(FIG_DIR, cfg.image),
    x: 0.38,
    y: 1.22,
    w: 5.38,
    h: 3.48,
  });

  // Wider right column (3.70") for crisp non-overflowing interpretation bullets
  slide.addText(cfg.rightHeader, {
    x: 5.92,
    y: 1.18,
    w: 3.7,
    h: 0.34,
    fontSize: 17,
    fontFace: FONT,
    color: COLORS.accent,
    bold: true,
    align: "left",
    valign: "top",
  });

  const defaultFs = cfg.bullets.length >= 4 ? 14.0 : 15.0;
  addBulletList(slide, cfg.bullets, {
    x: 5.92,
    y: 1.54,
    w: 3.7,
    h: 3.48,
    fontSize: cfg.bodySize || defaultFs,
    paraSpaceAfter: cfg.paraSpaceAfter ?? (cfg.bullets.length >= 4 ? 6 : 10),
    lineSpacingMultiple: 1.09,
  });

  addFooter(slide, cfg.citation, cfg.slideNum);
  return slide;
}

const pres = new PptxGenJS();
pres.layout = "LAYOUT_16x9";
pres.title = "Evaluasi Sistem Komunikasi Dua-Hop WSN-UGV-UAV (SANCHAR)";
pres.author = "Arya Pradhana Nugroho (NRP 2223600011)";
pres.subject = "Proyek Akhir Teknik Telekomunikasi PENS - SANCHAR";

// =========================================================================
// SLIDE 1: TITLE SLIDE
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.primary };

  s.addText("PROYEK AKHIR  ·  SISTEM KOMUNIKASI KEBENCANAAN SANCHAR", {
    x: 0.7,
    y: 0.68,
    w: 8.6,
    h: 0.34,
    fontSize: 13,
    fontFace: FONT,
    color: "A0BBDD",
    bold: true,
    align: "left",
  });

  s.addText(
    "Relai Dua-Hop WSN–UGV–UAV Mencapai PDR ≥ 99% pada Kondisi Nominal dan Memvalidasi Tautan SiK 433 MHz End-to-End",
    {
      x: 0.7,
      y: 1.18,
      w: 8.6,
      h: 1.75,
      fontSize: 26,
      fontFace: FONT,
      color: COLORS.white,
      bold: true,
      align: "left",
      valign: "top",
      lineSpacingMultiple: 1.16,
    }
  );

  s.addShape(pres.shapes.RECTANGLE, {
    x: 0.7,
    y: 3.16,
    w: 2.3,
    h: 0.045,
    fill: { color: COLORS.accent },
    line: { color: COLORS.accent },
  });

  s.addText(
    "Evaluasi Pengujian Perangkat Keras Langsung (10–23 November 2026) & Rencana Eksperimen Bab IV",
    {
      x: 0.7,
      y: 3.38,
      w: 8.6,
      h: 0.42,
      fontSize: 15,
      fontFace: FONT,
      color: "CADCFC",
      align: "left",
    }
  );

  s.addText(
    "Arya Pradhana Nugroho (NRP 2223600011)\nPembimbing: Dr. Ir. Prima Kristalina, M.T.  ·  Febby Ronaldo, S.Tr.T., M.Tr.Kom.\nProgram Studi Sarjana Terapan Teknik Telekomunikasi · Politeknik Elektronika Negeri Surabaya (PENS) · 2026",
    {
      x: 0.7,
      y: 4.12,
      w: 8.6,
      h: 1.08,
      fontSize: 13.5,
      fontFace: FONT,
      color: "E2ECF7",
      align: "left",
      lineSpacingMultiple: 1.32,
    }
  );
}

// =========================================================================
// SLIDE 2: MOTIVATION / CONTEXT (SCR)
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.bg };
  addBreadcrumb(pres, s, "Konteks");
  addActionTitle(
    s,
    "Pemantauan bencana tanpa infrastruktur butuh relai dua-hop yang tahan putus koneksi dan hemat pita RF.",
    20.5
  );

  s.addText("Situasi Operasional", {
    x: MARGIN,
    y: 1.24,
    w: 4.25,
    h: 0.38,
    fontSize: 19,
    fontFace: FONT,
    color: COLORS.accent,
    bold: true,
  });
  addBulletList(
    s,
    [
      {
        lead: "Tiga domain pemantauan: ",
        text: "struktur (SHM), stabilitas tanah (STABILITY), dan korban (VICTIM).",
      },
      {
        lead: "Akses bertahap: ",
        text: "UGV mengumpulkan paket WSN lokal, lalu UAV meneruskan ringkasan ke server.",
      },
    ],
    { x: MARGIN, y: 1.72, w: 4.25, h: 2.95, fontSize: 18, paraSpaceAfter: 16 }
  );

  s.addShape(pres.shapes.RECTANGLE, {
    x: 4.98,
    y: 1.28,
    w: 0.015,
    h: 3.35,
    fill: { color: COLORS.border },
    line: { color: COLORS.border },
  });

  s.addText("Tantangan Teknis (Complication)", {
    x: 5.22,
    y: 1.24,
    w: 4.28,
    h: 0.38,
    fontSize: 19,
    fontFace: FONT,
    color: COLORS.emphasis,
    bold: true,
  });
  addBulletList(
    s,
    [
      {
        lead: "Diskontinuitas WSN–UGV: ",
        leadColor: COLORS.emphasis,
        text: "mobilitas UGV memutus asosiasi Wi-Fi node secara sporadis.",
      },
      {
        lead: "Lebar pita sempit 433 MHz: ",
        leadColor: COLORS.emphasis,
        text: "radio SiK 64 kbps berisiko meluapkan buffer tanpa kendali pacing.",
      },
    ],
    { x: 5.22, y: 1.72, w: 4.28, h: 2.95, fontSize: 18, paraSpaceAfter: 16 }
  );

  addFooter(
    s,
    "Sumber: Pedoman Pengembangan Sistem WSN–UGV–UAV–Server v1.2 (2026); Draf Bab IV PA PENS (2026).",
    2
  );
}

// =========================================================================
// SLIDE 3: RESEARCH QUESTION
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.bg };
  addBreadcrumb(pres, s, "Konteks");
  addActionTitle(
    s,
    "Bagaimana kinerja QoS, ketahanan buffer, dan reliabilitas relai dua-hop SANCHAR pada pengujian langsung?",
    20.5
  );

  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x: 0.75,
    y: 1.24,
    w: 8.5,
    h: 1.42,
    fill: { color: COLORS.callout },
    line: { color: COLORS.accent, width: 1.5 },
    rectRadius: 0.08,
  });
  s.addText(
    "Sejauh mana sistem relai dua-hop WSN → UGV (Wi-Fi UDP) → UAV (SiK 433 MHz) mempertahankan Packet Delivery Ratio (PDR), retensi state saat node terputus, integritas frame CRC-32, serta kesiapan skenario lapangan Bab IV?",
    {
      x: 0.95,
      y: 1.32,
      w: 8.1,
      h: 1.26,
      fontSize: 17.5,
      fontFace: FONT,
      color: COLORS.primary,
      bold: false,
      align: "center",
      valign: "middle",
      lineSpacingMultiple: 1.22,
    }
  );

  const pillars = [
    {
      x: 0.5,
      title: "1. QoS Hop 1 & Degradasi",
      body: "Evaluasi PDR, PLR, Throughput, IAT/Jitter, dan ambang RSSI −80 dBm.",
    },
    {
      x: 3.6,
      title: "2. Buffer & Hop 2 SiK RF",
      body: "Retensi STALE, antrean MicroSD, SNR 433 MHz, dan integritas CRC-32.",
    },
    {
      x: 6.7,
      title: "3. GNSS & Rencana Bab IV",
      body: "Fiksasi posisi NEO-6M/M8N dan rencana eksperimen E2, E3, serta E4.",
    },
  ];
  pillars.forEach((p) => {
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x: p.x,
      y: 2.94,
      w: 2.8,
      h: 1.92,
      fill: { color: COLORS.bg },
      line: { color: COLORS.border, width: 1.2 },
      rectRadius: 0.06,
    });
    s.addText(p.title, {
      x: p.x + 0.14,
      y: 3.08,
      w: 2.52,
      h: 0.48,
      fontSize: 16,
      fontFace: FONT,
      color: COLORS.accent,
      bold: true,
      align: "left",
      valign: "top",
    });
    s.addText(p.body, {
      x: p.x + 0.14,
      y: 3.62,
      w: 2.52,
      h: 1.12,
      fontSize: 15,
      fontFace: FONT,
      color: COLORS.body,
      align: "left",
      valign: "top",
      lineSpacingMultiple: 1.2,
    });
  });

  addFooter(
    s,
    "Sumber: Draf Bab IV Eksperimen dan Analisis Berilustrasi, Tabel 4.1 (2026).",
    3
  );
}

// =========================================================================
// SLIDE 4: FULL-WIDTH ARCHITECTURE DIAGRAM
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.bg };
  addBreadcrumb(pres, s, "Arsitektur & Paket");
  addActionTitle(
    s,
    "Arsitektur SANCHAR memisahkan klaster Wi-Fi 2,4 GHz di UGV dari tautan udara SiK 433 MHz ke UAV RX-only.",
    20.0
  );

  s.addImage({
    path: path.join(FIG_DIR, "fig01_architecture.png"),
    x: 0.5,
    y: 1.15,
    w: 9.0,
    h: 3.45,
  });

  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x: 0.5,
    y: 4.68,
    w: 9.0,
    h: 0.44,
    fill: { color: COLORS.tint },
    line: { color: COLORS.border, width: 1.0 },
    rectRadius: 0.05,
  });
  s.addText(
    [
      {
        text: "Isolasi Peran Perangkat: ",
        options: { bold: true, fontSize: 12.5, fontFace: FONT, color: COLORS.primary },
      },
      {
        text: "UAV-01 bebas interferensi Wi-Fi/BT (RX-only); laptop memantau 1 port USB UART aktif (UGV atau UAV).",
        options: { fontSize: 12.5, fontFace: FONT, color: COLORS.body },
      },
    ],
    {
      x: 0.65,
      y: 4.70,
      w: 8.7,
      h: 0.40,
      valign: "middle",
    }
  );

  addFooter(
    s,
    "Sumber: Firmware node_shm, node_stability, node_victim, esp32s3_ugv, uav-01, dan dashboard SANCHAR (2026).",
    4
  );
}

// =========================================================================
// SLIDE 5: DATA PACKET CONTRACTS
// =========================================================================
addResultSlide(pres, {
  section: "Arsitektur & Paket",
  actionTitle:
    "Skema JSON aditif dan framing @SIK|CRC32 menjamin keterlacakan node serta integritas bit lintas dua hop.",
  image: "fig02_packet_anatomy.png",
  rightHeader: "Kontrak Paket Data",
  bullets: [
    {
      lead: "Hop 1 Aditif: ",
      text: "payload naik 367–431 B ke 594–670 B pasca-GNSS (batas 1.024 B).",
    },
    {
      lead: "Isolasi Boot: ",
      text: "boot_id & seq memisahkan sesi QoS setiap perangkat.",
    },
    {
      lead: "Framing Hop 2: ",
      text: "sik_node (571–670 B) & sik_hb (269–354 B) ber-CRC-32.",
    },
    {
      lead: "Status Waktu: ",
      text: "tanpa sinkronisasi UTC, OWD eksplisit NOT MEASURED.",
    },
  ],
  bodySize: 14.5,
  paraSpaceAfter: 9,
  citation:
    "Sumber: Kontrak protokol NODE-FW-0.3-GNSS, esp32s3_ugv, uav-01, dan parsers.py (2026).",
  slideNum: 5,
});

// =========================================================================
// SLIDE 6: BUFFER, ZONE MONITOR & SIK TX PACING
// =========================================================================
addResultSlide(pres, {
  section: "Arsitektur & Paket",
  actionTitle:
    "Latest-State Buffer, MicroSD FreeRTOS, dan chunked TX 120 B mencegah hilangnya state serta overflow XRAM radio.",
  image: "fig03_buffer_pacing.png",
  rightHeader: "Mekanisme Ketahanan",
  bullets: [
    {
      lead: "Cache 3-Slot RAM: ",
      text: "payload valid terakhir tetap utuh saat node STALE (≥ 3 s).",
    },
    {
      lead: "Zone Monitor 1 Hz: ",
      text: "memisahkan asosiasi Wi-Fi dan ambang EMA ≥ −80 dBm.",
    },
    {
      lead: "MicroSD FreeRTOS: ",
      text: "antrean 4.096 B menulis FULL_LOG tanpa memblokir loop.",
    },
    {
      lead: "Chunked SiK TX: ",
      text: "potongan 120 B tiap 65 ms mencegah luapan XRAM 512 B.",
    },
  ],
  bodySize: 14.5,
  paraSpaceAfter: 9,
  citation:
    "Sumber: README Update Stage 1 & Stage 2 SiK UAV; Laporan Analisis SiK Stage 2 (2026).",
  slideNum: 6,
});

// =========================================================================
// SLIDE 7: EXPERIMENTAL CORPUS & QOS METHODOLOGY
// =========================================================================
addResultSlide(pres, {
  section: "Evaluasi Hop 1",
  actionTitle: `Evaluasi mencakup ${gt.folders} sesi langsung (10–23 Nov 2026) dengan ${fmtInt(gt.tel)} paket UDP dan ${fmtInt(gt.sik)} record SiK.`,
  image: "fig04_test_corpus.png",
  rightHeader: "Metodologi Evaluasi",
  bullets: [
    {
      lead: "Formula PDR/PLR: ",
      text: "PDR = unique_RX / (seq_max − seq_min + 1) × 100% per boot.",
    },
    {
      lead: "Metrik Throughput: ",
      text: "bit payload unik per durasi observasi (bit/s) di kedua hop.",
    },
    {
      lead: "Cross-Check Logger: ",
      text: "Python memverifikasi ulang perhitungan tracker UGV.",
    },
    {
      lead: "Empat Tahap Uji: ",
      text: "dari baseline buffer (10–11 Nov) ke UAV 5,42 mnt (23 Nov).",
    },
  ],
  bodySize: 14.5,
  paraSpaceAfter: 9,
  citation:
    "Sumber: Korpus results/raw_data/multi_node_telemetry/ (19 folder); README Stage 1 (2026).",
  slideNum: 7,
});

// =========================================================================
// SLIDE 8: HOP 1 NOMINAL QOS RESULTS
// =========================================================================
addResultSlide(pres, {
  section: "Evaluasi Hop 1",
  actionTitle:
    "Pada RSSI Wi-Fi di atas −85 dBm, ketiga node mencapai PDR 95,4%–100% dengan median IAT presisi 1.000 ms.",
  image: "fig05_hop1_nominal.png",
  rightHeader: "Temuan Hop 1 Nominal",
  bullets: [
    {
      lead: "Uji 10 Menit (11 Nov): ",
      text: "1.355 paket (3 node) mencatat PDR 99,8%–100%, 0 duplikat.",
    },
    {
      lead: "Baseline E1 (20 Nov): ",
      text: "580 paket pada −81 s.d. −82 dBm mencapai PDR 95,4%–100%.",
    },
    {
      lead: "Efek Muatan GNSS: ",
      text: "payload 640–657 B menaikkan Throughput ke 4,26–5,37 kbps.",
    },
  ],
  bodySize: 15.0,
  paraSpaceAfter: 13,
  citation:
    "Sumber: Sesi 20261111_040506, 20261120_022523, 20261120_044034, & 20261123_145537.",
  slideNum: 8,
});

// =========================================================================
// SLIDE 9: RSSI THRESHOLD & MARGINAL DEGRADATION
// =========================================================================
addResultSlide(pres, {
  section: "Evaluasi Hop 1",
  actionTitle:
    "Penurunan RSSI Wi-Fi di bawah −88 dBm memicu drop PDR tajam ke 9,6%–59,8% meski asosiasi SoftAP tetap aktif.",
  image: "fig06_rssi_vs_pdr.png",
  rightHeader: "Ambang Kritis Sinyal",
  bullets: [
    {
      lead: "Degradasi Tajam: ",
      text: "di −88 s.d. −93 dBm (041826, 160127, 164652), PDR anjlok ke 9,6%–59,8%.",
    },
    {
      lead: "Validasi usable_mask: ",
      text: "node tetap terasosiasi, menegaskan batas layak EMA ≥ −80 dBm.",
    },
    {
      lead: "Lonjakan Jitter IAT: ",
      text: "median jitter naik dari 36–75 ms menjadi 213–1.609 ms.",
    },
  ],
  bodySize: 15.0,
  paraSpaceAfter: 13,
  citation:
    "Sumber: Agregasi 40 pengamatan (node_id, boot_id) di results/ (11–23 Nov 2026).",
  slideNum: 9,
});

// =========================================================================
// SLIDE 10: BUFFER RETENTION & MICROSD RELIABILITY
// =========================================================================
addResultSlide(pres, {
  section: "Evaluasi Hop 1",
  actionTitle:
    "Latest-State Buffer mempertahankan 100% payload saat STALE dan MicroSD mencatat 0 drop pada seluruh sesi normal.",
  image: "fig07_buffer_sd_reliability.png",
  rightHeader: "Kinerja Buffer & Log",
  bullets: [
    {
      lead: "Integritas MicroSD: ",
      text: "169/169 sampel sd_status (5 sesi normal) mencatat 0 drop & 0 error.",
    },
    {
      lead: "Retensi STALE 100%: ",
      text: "sesi 041826 menjaga 27/27 payload Node 2 tetap utuh (377 B).",
    },
    {
      lead: "Tahan Gagal SD: ",
      text: "saat SD gagal mount (160127/164652), sistem tetap melaporkan metrik.",
    },
  ],
  bodySize: 15.0,
  paraSpaceAfter: 13,
  citation:
    "Sumber: Sesi 20261111_040146–041826, 20261120_022523, 044034, 160127, & 20261123_162450.",
  slideNum: 10,
});

// =========================================================================
// SLIDE 11: SIK 433 MHZ RF OPTIMIZATION & SNR QUALITY
// =========================================================================
addResultSlide(pres, {
  section: "Evaluasi Hop 2 & GNSS",
  actionTitle:
    "Optimasi kanal RF (S10=20, S15=131) dan pacing TX 120 B mengangkat link SiK 433 MHz ke SNR 78–88 dB.",
  image: "fig08_sik_rf_opt.png",
  rightHeader: "Diagnosis & Optimasi RF",
  bullets: [
    {
      lead: "Konflik Kanal FHSS: ",
      text: "S10=50 memberi spasi 33,65 kHz (< 76,8 kHz BW); ubah ke S10=20 (79,55 kHz).",
    },
    {
      lead: "Pacing XRAM HM-TRP: ",
      text: "S15=131 ms & chunk 120 B/65 ms cegah luapan buffer 512 B.",
    },
    {
      lead: "Margin Tautan Tinggi: ",
      text: "SNR stabil 78,9–87,9 dB dengan noise −93 s.d. −106 dBm (20 dBm).",
    },
  ],
  bodySize: 15.0,
  paraSpaceAfter: 13,
  citation:
    "Sumber: Laporan Analisis SiK Stage 2 (2026); profil Holybro SiK 433 MHz (S0–S15).",
  slideNum: 11,
});

// =========================================================================
// SLIDE 12: 5.42-MIN LIVE UAV END-TO-END VALIDATION
// =========================================================================
addResultSlide(pres, {
  section: "Evaluasi Hop 2 & GNSS",
  actionTitle:
    "Pengujian UAV-01 selama 5,42 menit membuktikan PDR SiK 99,46% dengan distribusi round-robin seimbang untuk tiga node.",
  image: "fig09_uav_5min_live.png",
  rightHeader: "Validasi Hop 2 Langsung",
  bullets: [
    {
      lead: "Reliabilitas Frame: ",
      text: "183/184 frame (615–670 B) valid; hanya 1 loss (seq 79) & 1 CRC error.",
    },
    {
      lead: "Round-Robin Seimbang: ",
      text: "UAV merelai tepat 61 frame masing-masing untuk Node 1, 2, dan 3.",
    },
    {
      lead: "Stabilitas RF: ",
      text: "Throughput 2,93–2,95 kbps (IAT 1.559 ms), RSSI −21,2 dBm, SNR 78,9 dB.",
    },
    {
      lead: "Konsistensi Awal: ",
      text: "sejalan dengan sesi 043933 (100%, 3,11 kbps) & bench (3,67 kbps).",
    },
  ],
  bodySize: 14.5,
  paraSpaceAfter: 8,
  citation:
    "Sumber: Sesi UAV 20261123_145629_237425 (325,4 dtk) & 20261120_043933_480657.",
  slideNum: 12,
});

// =========================================================================
// SLIDE 13: GNSS INTEGRATION & LONG-RUN FIELD ANOMALIES
// =========================================================================
addResultSlide(pres, {
  section: "Evaluasi Hop 2 & GNSS",
  actionTitle:
    "Integrasi GNSS memverifikasi 2D fix 85,1% pada Node 3 serta mengungkap kerentanan daya UAV dan SD di uji 26,6 menit.",
  image: "fig10_gnss_anomalies.png",
  rightHeader: "GNSS & Temuan Lapangan",
  bullets: [
    {
      lead: "Fiksasi Posisi Node 3: ",
      text: "NEO-6M mencatat 462/543 (85,1%) valid 2D fix (5 satelit); 3 unit lain kendala hardware.",
    },
    {
      lead: "Anomali Uji 26,6 Menit: ",
      text: "SiK sempat aktif (t=888–1080 s, SNR 65,8 dB) lalu putus; UGV mengalami 2 boot.",
    },
    {
      lead: "4 Perbaikan Terapan: ",
      text: "benahi urutan multi-boot SiK, filter pin peta UGV/UAV, dan ring-buffer Wi-Fi UGV.",
    },
  ],
  bodySize: 15.0,
  paraSpaceAfter: 12,
  citation:
    "Sumber: Sesi 20261120_160127_016269 (2.011 UDP, 1.355 SiK) & 20261120_164652_379842.",
  slideNum: 13,
});

// =========================================================================
// SLIDE 14: NEXT STEPS - SCENARIOS E1 & E2 (UGV MOBILITY)
// =========================================================================
addResultSlide(pres, {
  section: "Rencana Bab IV",
  actionTitle:
    "Tahap lanjutan menuntaskan validasi E1 dan menguji mobilitas UGV lintas tiga fase cakupan pada Skenario E2.",
  image: "fig11_scenario_e2.png",
  rightHeader: "Target Uji E1 & E2",
  bullets: [
    {
      lead: "Penyempurnaan E1: ",
      text: "uji ulang satu klaster dengan 4 modul GNSS aktif dan firmware hasil perbaikan.",
    },
    {
      lead: "Skenario E2 (Mobilitas): ",
      text: "UGV bergerak konstan melewati Fase A (N1), Fase B (N1+N2), dan Fase C (N2+N3).",
    },
    {
      lead: "Target Tabel 4.8 Bab IV: ",
      text: "ukur latensi paket valid pertama N2/N3, waktu STALE N1 (> 3 s), & usable_mask.",
    },
  ],
  bodySize: 15.0,
  paraSpaceAfter: 12,
  citation:
    "Sumber: Draf Bab IV Eksperimen dan Analisis Berilustrasi, Gambar 4.2, Tabel 4.1, 4.2, & 4.8 (2026).",
  slideNum: 14,
});

// =========================================================================
// SLIDE 15: NEXT STEPS - SCENARIOS E3 & E4
// =========================================================================
addResultSlide(pres, {
  section: "Rencana Bab IV",
  actionTitle:
    "Skenario E3 dan E4 akan memetakan batas jarak LOS/NLOS SiK 433 MHz serta agregasi dua klaster (6 node) ke server.",
  image: "fig12_scenario_e3_e4.png",
  rightHeader: "Target Uji E3 & E4",
  bullets: [
    {
      lead: "Skenario E3 (Jarak SiK): ",
      text: "uji titik Referensi, Titik 1, dan Titik 2 jalur LOS vs NLOS pada jarak setara.",
    },
    {
      lead: "Batas Operasi Radio: ",
      text: "petakan degradasi PDR, Throughput, RSSI, SNR, dan CRC error hingga putus.",
    },
    {
      lead: "Skenario E4 (6 Node → Server): ",
      text: "UGV 1 & 2 bergiliran ke UAV; validasi ukuran UTF-8 2.033–4.026 B.",
    },
  ],
  bodySize: 15.0,
  paraSpaceAfter: 12,
  citation:
    "Sumber: Draf Bab IV Eksperimen dan Analisis Berilustrasi, Gambar 4.3–4.4, Tabel 4.9–4.10 (2026).",
  slideNum: 15,
});

// =========================================================================
// SLIDE 16: CONCLUSIONS
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.primary };

  s.addText("Kesimpulan", {
    x: MARGIN,
    y: 0.28,
    w: 9.0,
    h: 0.42,
    fontSize: 20,
    fontFace: FONT,
    color: "A0BBDD",
    bold: true,
    align: "left",
  });

  s.addShape(pres.shapes.RECTANGLE, {
    x: MARGIN,
    y: 0.74,
    w: 9.0,
    h: 0.04,
    fill: { color: COLORS.accent },
    line: { color: COLORS.accent },
  });

  const takeaways = [
    {
      lead: "1. Arsitektur dua-hop tervalidasi end-to-end: ",
      text: "integrasi 3 node WSN (Wi-Fi UDP), UGV (RAM Buffer/MicroSD), dan UAV-01 RX-only (SiK 433 MHz) beroperasi stabil.",
    },
    {
      lead: "2. QoS tinggi & ambang degradasi terukur: ",
      text: "Hop 1 mencapai PDR 95,4%–100% (> −85 dBm); Hop 2 SiK mencapai PDR 99,46%–100% dan SNR 78,9–87,9 dB.",
    },
    {
      lead: "3. Ketahanan buffer & GNSS terverifikasi: ",
      text: "cache mempertahankan 27/27 payload STALE utuh, MicroSD 0 drop saat siap, dan GNSS Node 3 mencapai 85,1% fix.",
    },
    {
      lead: "4. Peta jalan Bab IV siap dieksekusi: ",
      text: "tahap lanjutan menguji mobilitas UGV (E2), batas jarak LOS/NLOS UGV–UAV (E3), dan dua klaster ke server (E4).",
    },
  ];

  const runs = [];
  takeaways.forEach((it, idx) => {
    const isLast = idx === takeaways.length - 1;
    runs.push({
      text: it.lead,
      options: { bold: true, fontSize: 16, fontFace: FONT, color: COLORS.white },
    });
    runs.push({
      text: it.text,
      options: {
        bold: false,
        fontSize: 16,
        fontFace: FONT,
        color: "E2ECF7",
        breakLine: !isLast,
      },
    });
  });

  s.addText(runs, {
    x: MARGIN,
    y: 0.94,
    w: 9.0,
    h: 3.7,
    fontSize: 16,
    fontFace: FONT,
    align: "left",
    valign: "top",
    paraSpaceAfter: 12,
    lineSpacingMultiple: 1.15,
  });

  s.addText(
    "Arya Pradhana Nugroho (2223600011)  |  Teknik Telekomunikasi PENS  |  github.com/aryqnugroho/SANCHAR",
    {
      x: MARGIN,
      y: 4.98,
      w: 8.3,
      h: 0.36,
      fontSize: 13,
      fontFace: FONT,
      color: "A0BBDD",
      align: "left",
      valign: "middle",
    }
  );
  s.addText("16", {
    x: 9.0,
    y: 4.98,
    w: 0.5,
    h: 0.36,
    fontSize: 11,
    fontFace: FONT,
    color: "A0BBDD",
    align: "right",
    valign: "middle",
  });
}

// =========================================================================
// SLIDE 17: REFERENCES
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.bg };

  s.addText("Daftar Pustaka", {
    x: MARGIN,
    y: 0.25,
    w: 9.0,
    h: 0.45,
    fontSize: 23,
    fontFace: FONT,
    color: COLORS.primary,
    bold: true,
  });

  const refs = [
    "[1] Nugroho, A. P., Kristalina, P., & Ronaldo, F. (2026). Draf Bab IV: Eksperimen dan Analisis Berilustrasi — Sistem Komunikasi antara UAV dan UGV untuk Koordinasi Respons Kebencanaan (NRP 2223600011). Politeknik Elektronika Negeri Surabaya (PENS).",
    "[2] Nugroho, A. P. (2026). Laporan Progres PA: Analisis Ukuran Paket Lintas Klaster dan Estimasi Muatan Server (Bab III). Teknik Telekomunikasi, PENS.",
    "[3] Tim Pengembang SANCHAR (2026). Pedoman Pengembangan Sistem WSN–UGV–UAV–Server v1.2, README_Update_Stage1.md, dan README_Update_Stage2_SiK_UAV.md. Repositori Proyek SANCHAR.",
    "[4] Tim Pengembang SANCHAR (2026). Laporan_Analisis_dan_Progress_SiK_UGV_UAV_Stage2.md: Optimasi Kanal FHSS 433 MHz, Pacing XRAM HM-TRP 512 B, dan Verifikasi End-to-End. PENS.",
    "[5] Korpus Data Pengujian SANCHAR (10–23 November 2026). 19 Sesi Telemetri Multi-Node & SiK Radio (results/raw_data/multi_node_telemetry/): 8.143 paket UDP, 5.597 sampel zona, dan 4.572 record SiK.",
    "[6] Holybro / ArduPilot (2020). SiK Telemetry Radio v3 / HM-TRP (Si1000) Documentation — AT Registers S0–S15, GFSK Modulation & ECC Parameters.",
    "[7] u-blox AG (2011–2021). NEO-6 & NEO-M8 GNSS Receiver Data Sheets and NMEA 0183 Protocol Specification.",
  ];

  const refRuns = [];
  refs.forEach((r, idx) => {
    refRuns.push({
      text: r,
      options: {
        fontSize: 12,
        fontFace: FONT,
        color: COLORS.body,
        breakLine: idx < refs.length - 1,
      },
    });
  });

  s.addText(refRuns, {
    x: MARGIN,
    y: 0.84,
    w: 9.0,
    h: 4.18,
    fontSize: 12,
    fontFace: FONT,
    align: "left",
    valign: "top",
    paraSpaceAfter: 8,
    lineSpacingMultiple: 1.15,
  });

  addFooter(
    s,
    "Catatan: Seluruh metrik evaluasi diukur langsung tanpa modifikasi data mentah; OWD berstatus NOT MEASURED.",
    17
  );
}

// =========================================================================
// SLIDE 18: LAMPIRAN A — PROFIL RADIO SiK & PINOUT HARDWARE
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.bg };

  s.addText("Lampiran A — Konfigurasi Perangkat Keras & Radio SiK", {
    x: MARGIN,
    y: 0.14,
    w: 9.0,
    h: 0.28,
    fontSize: 12.5,
    fontFace: FONT,
    color: COLORS.muted,
    italic: true,
  });

  addActionTitle(
    s,
    "Parameter EEPROM SiK (S0–S15) dan pemetaan pin GPIO menjamin keseragaman tautan antara UGV, UAV-01, dan ketiga node.",
    19.0,
    0.44,
    0.66
  );

  const sikHeader = [
    { text: "Reg", options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } } },
    { text: "Parameter", options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } } },
    { text: "Nilai", options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } } },
    { text: "Fungsi Teknis", options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } } },
  ];
  const sikRowsRaw = [
    ["S0 / S1", "FORMAT / SERIAL_SPEED", "26 / 57", "Format EEPROM SiK; UART 57600 baud (8N1)"],
    ["S2 / S3", "AIR_SPEED / NETID", "64 / 80", "Laju udara 64 kbps; ID jaringan pasangan radio"],
    ["S4", "TXPOWER", "20", "Daya pancar 20 dBm (100 mW), stabil di 5V BEC"],
    ["S5 / S7", "ECC / OPPRESEND", "1 / 1", "Golay FEC aktif; opportunistic resend aktif"],
    ["S6 / S14", "MAVLINK / RTSCTS", "0 / 0", "Serial transparan (bukan MAVLink); 3-wire UART"],
    ["S8 / S9", "MIN_FREQ / MAX_FREQ", "433050 / 434800", "Pita kerja 433,050–434,800 MHz (1.750 kHz)"],
    ["S10", "NUM_CHANNELS (Ubah)", "20 (dulu 50)", "Spasi kanal 79,55 kHz (> 76,8 kHz GFSK BW)"],
    ["S15", "MAX_WINDOW (Ubah)", "131 (dulu 33)", "Jendela TDMA 131 ms untuk frame 571–670 B"],
    ["S11–S13", "DUTY / LBT / MANCH", "100 / 0 / 0", "Duty cycle 100%, tanpa LBT maupun Manchester"],
  ];
  const sikTable = [
    sikHeader,
    ...sikRowsRaw.map((r, i) =>
      r.map((cell, ci) => ({
        text: cell,
        options: {
          fill: { color: i % 2 === 0 ? COLORS.bg : COLORS.tint },
          bold: ci === 0 || (i >= 6 && i <= 7 && ci === 2),
          color: i >= 6 && i <= 7 && ci === 2 ? COLORS.emphasis : COLORS.body,
        },
      }))
    ),
  ];

  s.addTable(sikTable, {
    x: 0.45,
    y: 1.18,
    w: 4.85,
    colW: [0.68, 1.48, 0.92, 1.77],
    fontSize: 9.5,
    fontFace: FONT,
    border: { type: "solid", color: COLORS.border, pt: 0.5 },
    valign: "middle",
    margin: [3, 4, 3, 4],
  });

  const pinHeader = [
    { text: "Perangkat", options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } } },
    { text: "Antarmuka", options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } } },
    { text: "Mapping Pin GPIO", options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } } },
  ];
  const pinRowsRaw = [
    ["UGV-01\n(ESP32-S3)", "SiK UART1\n(57600 baud)", "TX1 GPIO17 → SiK RX\nRX1 GPIO18 ← SiK TX"],
    ["UGV-01\n(ESP32-S3)", "MicroSD SPI\n(FULL_LOG)", "CS GPIO10 · MOSI GPIO11\nSCK GPIO12 · MISO GPIO13"],
    ["UGV-01\n(ESP32-S3)", "GNSS NEO-M8N\n(9600 baud)", "RX2 GPIO16 ← GPS TX\nTX2 GPIO15 → GPS RX"],
    ["UAV-01\n(DevKit V1)", "SiK UART2\n(57600 baud)", "TX2 GPIO17 → SiK RX\nRX2 GPIO16 (auto 16/18)"],
    ["UAV-01\n(DevKit V1)", "Radio RF\n& USB Port", "Wi-Fi & BT OFF (btStop)\nUSB CH9102 (115200 baud)"],
    ["Node 1–3\n(WROOM-32)", "GNSS NEO-6M\n(9600 baud)", "RX2 GPIO16 ← GPS TX\nTX2 GPIO17 → GPS RX"],
    ["Node 1–3\n(WROOM-32)", "Wi-Fi STA\nUDP:5005", "192.168.11.{11,12,13}\nPort {4210,4211,4212} → .1"],
  ];
  const pinTable = [
    pinHeader,
    ...pinRowsRaw.map((r, i) =>
      r.map((cell, ci) => ({
        text: cell,
        options: {
          fill: { color: i % 2 === 0 ? COLORS.bg : COLORS.tint },
          bold: ci === 0,
          color: ci === 0 ? COLORS.primary : COLORS.body,
        },
      }))
    ),
  ];

  s.addTable(pinTable, {
    x: 5.45,
    y: 1.18,
    w: 4.1,
    colW: [1.05, 1.1, 1.95],
    fontSize: 9.5,
    fontFace: FONT,
    border: { type: "solid", color: COLORS.border, pt: 0.5 },
    valign: "middle",
    margin: [3, 4, 3, 4],
  });

  addFooter(
    s,
    "Catatan: Modul SiK dicatu 5V (bukan 3V3), pin CTS/RTS bebas; COM35 CH9102 butuh pulsa RTS pasca-flash.",
    18
  );
}

// =========================================================================
// SLIDE 19: LAMPIRAN B — REKAPITULASI SESI PENGUJIAN DI results/
// =========================================================================
{
  const s = pres.addSlide();
  s.background = { color: COLORS.bg };

  s.addText("Lampiran B — Rekapitulasi Sesi Pengujian di results/", {
    x: MARGIN,
    y: 0.14,
    w: 9.0,
    h: 0.28,
    fontSize: 12.5,
    fontFace: FONT,
    color: COLORS.muted,
    italic: true,
  });

  addActionTitle(
    s,
    "Rekapitulasi 11 sesi utama di results/ merangkum evolusi performa dari baseline hingga validasi UAV 5,42 menit.",
    19.0,
    0.44,
    0.66
  );

  const S = summary.sessions;
  function getNodeSummary(sid) {
    const rec = S[sid];
    if (!rec || !rec.node_boots.length) return { pdr: "—", thr: "—" };
    const pdrs = rec.node_boots.map((b) => b.pdr_pct);
    const thrs = rec.node_boots.map((b) => b.throughput_bps / 1000.0);
    const loP = Math.min(...pdrs).toFixed(1).replace(".", ",");
    const hiP = Math.max(...pdrs).toFixed(1).replace(".", ",");
    const loT = Math.min(...thrs).toFixed(2).replace(".", ",");
    const hiT = Math.max(...thrs).toFixed(2).replace(".", ",");
    return {
      pdr: loP === hiP ? `${hiP}%` : `${loP}–${hiP}%`,
      thr: loT === hiT ? `${hiT} kbps` : `${loT}–${hiT} kbps`,
    };
  }

  const keyList = [
    ["20261111_040506_088060", "UGV", "Baseline Hop 1 stabil 10 mnt (0 duplikat)"],
    ["20261111_041826_445878", "UGV", "N2 −93 dBm (27 STALE retensi 377 B utuh)"],
    ["20261120_015723_662896", "UGV", "Hop 1 + SiK TX aktif (413 sik_node)"],
    ["20261120_022523_783009", "UGV", "Baseline E1 Bab IV (SiK RSSI −11,7/−14,4 dBm)"],
    ["20261120_035837_861727", "UGV", "Putus-sambung N1 (−90 dBm) + SiK SNR 78,4 dB"],
    ["20261120_043933_480657", "UAV", "UAV RX awal (27 valid, PDR 100%, 3,11 kbps)"],
    ["20261120_044034_626460", "UGV", "Jarak dekat 5,7 mnt (usable 59,2%, SNR 82,6 dB)"],
    ["20261120_160127_016269", "UGV", "Long-run 26,6 mnt + N3 GNSS 85,1% + 2 boot"],
    ["20261120_164652_379842", "UGV", "Marginal RSSI (−88..-91 dBm) + N3 GNSS 13/13"],
    ["20261123_145537_530968", "UGV", "Post-GNSS 41 dtk (Throughput 4,26–5,37 kbps)"],
    ["20261123_145629_237425", "UAV", "UAV 5,42 mnt: 183/184 frame (61/61/61), SNR 78,9 dB"],
  ];

  const hdr = [
    "Sesi Pengujian",
    "Peran",
    "Durasi",
    "Data (UDP / SiK)",
    "PDR Observasi",
    "Throughput",
    "Temuan Utama",
  ].map((h) => ({
    text: h,
    options: { bold: true, color: COLORS.white, fill: { color: COLORS.primary } },
  }));

  const rows = keyList.map(([sid, role, note], i) => {
    const rec = S[sid];
    let pdrCol = "—";
    let thrCol = "—";
    if (role === "UAV") {
      pdrCol = `${rec.sik.pdr_pct.toFixed(2).replace(".", ",")}%`;
      thrCol = `${(rec.sik.last_throughput_bps / 1000).toFixed(2).replace(".", ",")} kbps`;
    } else {
      const ns = getNodeSummary(sid);
      pdrCol = ns.pdr;
      thrCol = ns.thr;
    }
    const dataCol = `${fmtInt(rec.tel_count)} / ${fmtInt(rec.sik.total)}`;
    const durCol = `${fmtInt(rec.duration_s)} s`;
    const isHighlight = sid === "20261123_145629_237425" || sid === "20261120_022523_783009";
    return [sid, role, durCol, dataCol, pdrCol, thrCol, note].map((cell, ci) => ({
      text: cell,
      options: {
        fill: { color: isHighlight ? COLORS.warnFill : i % 2 === 0 ? COLORS.bg : COLORS.tint },
        bold: ci === 0 && isHighlight,
        color: ci === 0 ? COLORS.primary : COLORS.body,
      },
    }));
  });

  s.addTable([hdr, ...rows], {
    x: 0.45,
    y: 1.18,
    w: 9.1,
    colW: [1.75, 0.55, 0.65, 1.12, 1.05, 1.12, 2.86],
    fontSize: 8.8,
    fontFace: FONT,
    border: { type: "solid", color: COLORS.border, pt: 0.5 },
    valign: "middle",
    margin: [2, 4, 2, 4],
  });

  addFooter(
    s,
    "Catatan: Sesi diagnostik awal (004346, 015608, 040005) & sesi uji port lainnya tersimpan lengkap di results/.",
    19
  );
}

fs.mkdirSync(path.dirname(OUT_PPTX), { recursive: true });
await pres.writeFile({ fileName: OUT_PPTX });
console.log(`Presentation saved successfully to ${OUT_PPTX}`);
