// Academic Figure Studio: WYSIWYG publication preview, Matplotlib PDF/PNG/SVG/EPS export, LaTeX snippet, & CSV export.
import {computeCorrelation, computeNiceTicks, getChartModel, getHiddenSeries} from './charts.js';

const PRESETS = {
  pens_a4: {id: 'pens_a4', label: 'Buku PA PENS (A4 · 14,5 × 8,5 cm)', widthIn: 5.71, heightIn: 3.35, fontsize: 9.5, font: 'serif', lang: 'id', showTitle: false, frame: 'boxed'},
  ieee_single: {id: 'ieee_single', label: 'IEEE Single Column (3,50 × 2,40 in)', widthIn: 3.50, heightIn: 2.40, fontsize: 8.0, font: 'serif', lang: 'en', showTitle: false, frame: 'boxed'},
  ieee_double: {id: 'ieee_double', label: 'IEEE Double Column (7,16 × 3,10 in)', widthIn: 7.16, heightIn: 3.10, fontsize: 9.0, font: 'serif', lang: 'en', showTitle: false, frame: 'boxed'},
  elsevier_single: {id: 'elsevier_single', label: 'Elsevier / Springer (90 × 63,5 mm)', widthIn: 3.54, heightIn: 2.50, fontsize: 8.0, font: 'sans', lang: 'en', showTitle: false, frame: 'open'},
  presentation: {id: 'presentation', label: 'Presentasi Sidang (16:9 · 10,0 × 5,2 in)', widthIn: 10.0, heightIn: 5.20, fontsize: 11.0, font: 'sans', lang: 'id', showTitle: true, frame: 'open'},
};

const PALETTES = {
  colorblind: ['#004488', '#BB5566', '#009988', '#DDAA33', '#332288', '#AA3377'],
  grayscale: ['#111111', '#4B5563', '#737373', '#9CA3AF', '#262626', '#525252'],
};
const DASHES = ['', '6 3', '8 3 2 3', '2 3'];

let cachedCapabilities = null;

const escXml = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const finite = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

export function fmtAcademicNum(val, decimals = 2, lang = 'id') {
  if (!finite(val)) return 'N/A';
  let numVal = Number(val);
  if (Math.abs(numVal) < 1e-12) numVal = 0;
  const neg = numVal < 0;
  const abs = Math.abs(numVal);
  let text = decimals <= 0
    ? Math.round(abs).toLocaleString('en-US')
    : abs.toLocaleString('en-US', {maximumFractionDigits: decimals, minimumFractionDigits: 0});
  if (lang === 'id') text = text.replace(/,/g, '_').replace(/\./g, ',').replace(/_/g, '.');
  return neg ? `\u2212${text}` : text;
}

export function formatCorrSummary(corr, lang = 'id') {
  if (!corr || !corr.valid) {
    const n = corr?.n ?? 0;
    return `r = N/A (n = ${n})`;
  }
  const rTxt = `r = ${fmtAcademicNum(corr.r, 3, lang)}`;
  const rhoTxt = finite(corr.rho) ? ` · \u03c1 = ${fmtAcademicNum(corr.rho, 3, lang)}` : '';
  const r2Txt = finite(corr.r_squared) ? ` · R\u00b2 = ${fmtAcademicNum(corr.r_squared, 3, lang)}` : '';
  return `${rTxt}${rhoTxt}${r2Txt} · n = ${corr.n}`;
}

export async function fetchExportCapabilities(apiFn) {
  if (cachedCapabilities) return cachedCapabilities;
  try {
    cachedCapabilities = await apiFn('/api/export/capabilities');
  } catch {
    cachedCapabilities = {
      matplotlib_available: false,
      matplotlib_mode: 'unavailable',
      matplotlib_version: null,
      formats: ['svg', 'png'],
      default_preset: 'pens_a4',
    };
  }
  return cachedCapabilities;
}

function sanitizeSlug(raw, fallback = 'sanchar-figure') {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').toLowerCase();
  return (cleaned.slice(0, 64) || fallback);
}

function activeSeriesList(chartId, model) {
  const hiddenSet = getHiddenSeries(chartId);
  return (model.series || []).filter((_, idx) => !hiddenSet.has(idx));
}

function computeSeriesStats(seriesList) {
  const vals = [];
  for (const s of seriesList) {
    for (const p of (s.points || [])) {
      if (finite(p[0]) && finite(p[1])) vals.push(Number(p[1]));
    }
  }
  if (!vals.length) return null;
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  const median = n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {n, mean, sd: Math.sqrt(variance), median, min: sorted[0], max: sorted[n - 1]};
}

function computeDistanceOrCorrStats(seriesList) {
  const xs = [], ys = [];
  for (const s of seriesList) {
    for (const p of (s.points || [])) {
      if (finite(p[0]) && finite(p[1])) {
        xs.push(Number(p[0]));
        ys.push(Number(p[1]));
      }
    }
  }
  return computeCorrelation(xs, ys);
}

function markerPath(shape, cx, cy, r, fill, stroke) {
  if (shape === 1) return `<rect x="${(cx - r).toFixed(1)}" y="${(cy - r).toFixed(1)}" width="${(r * 2).toFixed(1)}" height="${(r * 2).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`;
  if (shape === 2) return `<polygon points="${cx.toFixed(1)},${(cy - r * 1.15).toFixed(1)} ${(cx - r * 1.05).toFixed(1)},${(cy + r * 0.9).toFixed(1)} ${(cx + r * 1.05).toFixed(1)},${(cy + r * 0.9).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`;
  if (shape === 3) return `<polygon points="${cx.toFixed(1)},${(cy - r * 1.15).toFixed(1)} ${(cx + r * 1.15).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + r * 1.15).toFixed(1)} ${(cx - r * 1.15).toFixed(1)},${cy.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`;
  return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`;
}

export function buildPublicationSvg(model, state) {
  const meta = model.meta || {};
  const kind = meta.kind || (meta.xMode === 'distance' ? 'distance' : meta.xMode === 'rssi' ? 'correlation' : meta.step ? 'step' : 'timeseries');
  const lang = state.lang || 'id';
  const grayscale = state.colorMode === 'grayscale';
  const palette = PALETTES[grayscale ? 'grayscale' : 'colorblind'];
  const fontFam = state.font === 'serif'
    ? "'Times New Roman', Georgia, 'Nimbus Roman', serif"
    : "Arial, Helvetica, sans-serif";
  const isBoxed = state.frame === 'boxed';
  const W = 720;
  const H = Math.round(W * ((PRESETS[state.preset]?.heightIn || 3.35) / (PRESETS[state.preset]?.widthIn || 5.71)));
  const topPad = (state.showTitle && state.title ? 34 : 16) + (state.legendPos === 'top' ? 24 : 0);
  const leftPad = 68;
  const rightPad = 24;
  const bottomPad = 50;
  const pw = W - leftPad - rightPad;
  const ph = Math.max(140, H - topPad - bottomPad);
  const fs = state.preset === 'ieee_single' ? 10.5 : 11.5;

  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="background:#FFFFFF;font-family:${fontFam};color:#111827">`;
  out += `<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`;
  if (state.showTitle && state.title) {
    out += `<text x="${leftPad}" y="22" font-size="${fs + 2}" font-weight="bold" fill="#111827">${escXml(state.title)}</text>`;
  }

  if (kind === 'bar_qos') {
    const bars = meta.barData || [];
    const subGap = 54;
    const subW = (pw - subGap) / 2;
    const drawSubBar = (ox, vals, validFlags, yMaxVal, yLabel, isPct) => {
      const yTickInfo = computeNiceTicks(0, yMaxVal, 5);
      const yMin = 0, yMax = Math.max(yMaxVal, yTickInfo.max);
      const yOf = v => topPad + ((yMax - v) / (yMax - yMin)) * ph;
      let s = `<rect x="${ox}" y="${topPad}" width="${subW}" height="${ph}" fill="#FFFFFF" stroke="#1F2937" stroke-width="${isBoxed ? 1.1 : 0}"/>`;
      for (const tv of yTickInfo.ticks) {
        if (tv < yMin - 1e-9 || tv > yMax + 1e-9) continue;
        const yy = yOf(tv);
        s += `<line x1="${ox}" y1="${yy.toFixed(1)}" x2="${ox + subW}" y2="${yy.toFixed(1)}" stroke="#D1D5DB" stroke-width="0.7"/>`;
        s += `<line x1="${ox}" y1="${yy.toFixed(1)}" x2="${ox + (isBoxed ? 4 : -4)}" y2="${yy.toFixed(1)}" stroke="#1F2937" stroke-width="0.9"/>`;
        s += `<text x="${ox - 7}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end" font-size="${fs - 1}" fill="#111827">${escXml(fmtAcademicNum(tv, isPct ? 0 : 1, lang))}</text>`;
      }
      if (!isBoxed) {
        s += `<line x1="${ox}" y1="${topPad}" x2="${ox}" y2="${topPad + ph}" stroke="#1F2937" stroke-width="1.1"/>`;
        s += `<line x1="${ox}" y1="${topPad + ph}" x2="${ox + subW}" y2="${topPad + ph}" stroke="#1F2937" stroke-width="1.1"/>`;
      }
      if (isPct && state.showThresholds && 95 <= yMax) {
        const y95 = yOf(95);
        s += `<line x1="${ox}" y1="${y95.toFixed(1)}" x2="${ox + subW}" y2="${y95.toFixed(1)}" stroke="${grayscale ? '#374151' : '#B91C1C'}" stroke-width="1.1" stroke-dasharray="5 3"/>`;
      }
      const slot = subW / Math.max(1, bars.length);
      const bw = slot * 0.56;
      bars.forEach((b, i) => {
        const bx = ox + slot * i + (slot - bw) / 2;
        const val = vals[i] || 0;
        const by = yOf(val);
        const bh = topPad + ph - by;
        const col = palette[i % palette.length];
        s += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, bh).toFixed(1)}" fill="${col}" stroke="#1F2937" stroke-width="0.8"/>`;
        const lblVal = validFlags[i] ? `${fmtAcademicNum(val, 2, lang)}${isPct ? '%' : ''}` : 'N/A';
        s += `<text x="${(bx + bw / 2).toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" font-size="${fs - 1.5}" font-weight="bold" fill="#111827">${escXml(lblVal)}</text>`;
        s += `<text x="${(bx + bw / 2).toFixed(1)}" y="${topPad + ph + 16}" text-anchor="middle" font-size="${fs - 0.8}" fill="#111827">${escXml(b.shortLabel || b.label)}</text>`;
      });
      s += `<text transform="rotate(-90 ${ox - 42} ${topPad + ph / 2})" x="${ox - 42}" y="${topPad + ph / 2}" text-anchor="middle" font-size="${fs}" font-weight="bold" fill="#111827">${escXml(yLabel)}</text>`;
      return s;
    };
    const pdrs = bars.map(b => finite(b.pdr) ? Number(b.pdr) : 0);
    const pdrValid = bars.map(b => finite(b.pdr));
    const thrs = bars.map(b => finite(b.throughput_bps) ? Number(b.throughput_bps) / 1000 : 0);
    const thrValid = bars.map(b => finite(b.throughput_bps));
    const maxThr = Math.max(1, ...thrs) * 1.25;
    out += drawSubBar(leftPad, pdrs, pdrValid, 110, 'PDR (%)', true);
    out += drawSubBar(leftPad + subW + subGap, thrs, thrValid, maxThr, 'Throughput (kbps)', false);
    out += `</svg>`;
    return out;
  }

  const seriesList = activeSeriesList(state.chartId, model);
  const allPts = seriesList.flatMap(s => [...(s.points || []), ...(s.trend || [])]).filter(p => finite(p[0]) && finite(p[1]));
  if (!allPts.length) {
    out += `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="13" fill="#4B5563">Belum ada sampel valid untuk dirender</text></svg>`;
    return out;
  }

  let xmin = Math.min(...allPts.map(p => Number(p[0])));
  let xmax = Math.max(...allPts.map(p => Number(p[0])));
  if (kind === 'distance') xmin = Math.min(0, xmin);
  if (kind === 'correlation') {
    xmin = Math.min(-95, xmin - 2);
    xmax = Math.max(-52, xmax + 3);
  }
  if (xmin === xmax) xmax = xmin + 1;

  let ymin = finite(meta.min) ? Number(meta.min) : Math.min(...allPts.map(p => Number(p[1])));
  let ymax = finite(meta.max) ? Number(meta.max) : Math.max(...allPts.map(p => Number(p[1])));
  if (kind === 'correlation') { ymin = 0; ymax = 108; }
  else if (ymin === ymax) { ymin = finite(meta.min) ? ymin : ymin - 1; ymax += 1; }
  else if (!finite(meta.min) && !finite(meta.max)) {
    const pad = (ymax - ymin) * 0.12;
    ymin -= pad; ymax += pad;
  } else if (finite(meta.min) && !finite(meta.max)) {
    ymax += (ymax - ymin) * 0.14;
  }

  const xTickInfo = computeNiceTicks(xmin, xmax, 6);
  const yTickInfo = kind === 'step' && ymin === 0 && ymax === 7
    ? {min: 0, max: 7, ticks: [0, 1, 2, 3, 4, 5, 6, 7]}
    : computeNiceTicks(ymin, ymax, 5);
  const xMin = kind === 'correlation' || kind === 'timeseries' || kind === 'step' ? xmin : xTickInfo.min;
  const xMax = kind === 'correlation' || kind === 'timeseries' || kind === 'step' ? xmax : xTickInfo.max;
  const yMin = finite(meta.min) ? ymin : yTickInfo.min;
  const yMax = finite(meta.max) ? ymax : yTickInfo.max;
  const xOf = v => leftPad + ((v - xMin) / (xMax - xMin)) * pw;
  const yOf = v => topPad + ((yMax - v) / (yMax - yMin)) * ph;

  // Clip region for data curves
  const clipId = `clip-${sanitizeSlug(state.slug)}-${Math.floor(Math.random() * 1e6)}`;
  out += `<defs><clipPath id="${clipId}"><rect x="${leftPad}" y="${topPad}" width="${pw}" height="${ph}"/></clipPath></defs>`;

  // Shaded degradation zone for correlation
  if (kind === 'correlation' && state.showThresholds && xMin < -88) {
    const xCliff = Math.min(leftPad + pw, xOf(-88));
    out += `<rect x="${leftPad}" y="${topPad}" width="${Math.max(0, xCliff - leftPad).toFixed(1)}" height="${ph}" fill="${grayscale ? '#E5E7EB' : '#FDF2E9'}" opacity="0.85"/>`;
    out += `<text x="${((leftPad + xCliff) / 2).toFixed(1)}" y="${topPad + 14}" text-anchor="middle" font-size="${fs - 2.3}" font-weight="bold" fill="${grayscale ? '#374151' : '#9A3412'}">${escXml(lang === 'id' ? 'Degradasi' : 'Degradation')}</text>`;
    out += `<text x="${((leftPad + xCliff) / 2).toFixed(1)}" y="${topPad + 25}" text-anchor="middle" font-size="${fs - 2.3}" font-weight="bold" fill="${grayscale ? '#374151' : '#9A3412'}">(&lt; −88 dBm)</text>`;
  }

  // Grid lines & ticks
  for (const yv of yTickInfo.ticks) {
    if (yv < yMin - 1e-9 || yv > yMax + 1e-9) continue;
    const yy = yOf(yv);
    out += `<line x1="${leftPad}" y1="${yy.toFixed(1)}" x2="${leftPad + pw}" y2="${yy.toFixed(1)}" stroke="#D1D5DB" stroke-width="0.7"/>`;
    out += `<line x1="${leftPad}" y1="${yy.toFixed(1)}" x2="${leftPad + (isBoxed ? 4.5 : -4.5)}" y2="${yy.toFixed(1)}" stroke="#1F2937" stroke-width="0.9"/>`;
    if (isBoxed) out += `<line x1="${leftPad + pw}" y1="${yy.toFixed(1)}" x2="${leftPad + pw - 4.5}" y2="${yy.toFixed(1)}" stroke="#1F2937" stroke-width="0.9"/>`;
    const dec = (model.unit === 'dBm' || model.unit === '%' || kind === 'step') ? 0 : (Math.abs(yv) >= 100 ? 0 : 1);
    out += `<text x="${leftPad - 7}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end" font-size="${fs - 0.8}" fill="#111827">${escXml(fmtAcademicNum(yv, dec, lang))}</text>`;
  }
  for (const xv of xTickInfo.ticks) {
    if (xv < xMin - 1e-9 || xv > xMax + 1e-9) continue;
    const xx = xOf(xv);
    out += `<line x1="${xx.toFixed(1)}" y1="${topPad}" x2="${xx.toFixed(1)}" y2="${topPad + ph}" stroke="#D1D5DB" stroke-width="0.7"/>`;
    out += `<line x1="${xx.toFixed(1)}" y1="${topPad + ph}" x2="${xx.toFixed(1)}" y2="${topPad + ph - (isBoxed ? 4.5 : -4.5)}" stroke="#1F2937" stroke-width="0.9"/>`;
    if (isBoxed) out += `<line x1="${xx.toFixed(1)}" y1="${topPad}" x2="${xx.toFixed(1)}" y2="${topPad + 4.5}" stroke="#1F2937" stroke-width="0.9"/>`;
    out += `<text x="${xx.toFixed(1)}" y="${topPad + ph + 16}" text-anchor="middle" font-size="${fs - 0.8}" fill="#111827">${escXml(fmtAcademicNum(xv, Math.abs(xv) >= 100 ? 0 : 1, lang))}</text>`;
  }

  // Threshold lines
  if (state.showThresholds && Array.isArray(meta.thresholds)) {
    for (const th of meta.thresholds) {
      if (!finite(th.value)) continue;
      const v = Number(th.value);
      const col = grayscale ? '#374151' : (th.color || '#B91C1C');
      if (th.axis === 'x' && v >= xMin && v <= xMax) {
        const xx = xOf(v);
        out += `<line x1="${xx.toFixed(1)}" y1="${topPad}" x2="${xx.toFixed(1)}" y2="${topPad + ph}" stroke="${col}" stroke-width="1.2" stroke-dasharray="5 3"/>`;
        if (th.label) out += `<text x="${(xx + 5).toFixed(1)}" y="${(topPad + ph * 0.64).toFixed(1)}" font-size="${fs - 1.7}" font-weight="bold" fill="${col}">${escXml(th.label)}</text>`;
      } else if (th.axis !== 'x' && v >= yMin && v <= yMax) {
        const yy = yOf(v);
        out += `<line x1="${leftPad}" y1="${yy.toFixed(1)}" x2="${leftPad + pw}" y2="${yy.toFixed(1)}" stroke="${col}" stroke-width="1.2" stroke-dasharray="5 3"/>`;
        if (th.label) out += `<text x="${leftPad + pw - 6}" y="${(yy - 4).toFixed(1)}" text-anchor="end" font-size="${fs - 1.6}" font-weight="bold" fill="${col}">${escXml(th.label)}</text>`;
      }
    }
  }

  // Data series inside clipPath
  out += `<g clip-path="url(#${clipId})">`;
  const legendItems = [];
  seriesList.forEach((s, idx) => {
    const col = palette[idx % palette.length];
    const dash = s.dashed ? '6 3' : (grayscale ? DASHES[idx % DASHES.length] : '');
    const pts = s.points || [];
    if (kind === 'distance' || kind === 'correlation') {
      for (const p of pts) {
        if (!finite(p[0]) || !finite(p[1])) continue;
        const cx = xOf(Number(p[0])), cy = yOf(Number(p[1]));
        if (kind === 'correlation') {
          out += markerPath(idx % 4, cx, cy, 4.2, col, '#FFFFFF');
        } else {
          out += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.6" fill="${col}" fill-opacity="0.38"/>`;
        }
      }
      const trendPts = (s.trend || []).filter(p => finite(p[0]) && finite(p[1])).sort((a, b) => Number(a[0]) - Number(b[0]));
      if (state.showTrend && trendPts.length >= 2) {
        const d = trendPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(Number(p[0])).toFixed(1)},${yOf(Number(p[1])).toFixed(1)}`).join(' ');
        out += `<path d="${d}" fill="none" stroke="${col}" stroke-width="1.9" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
        for (const p of trendPts) out += markerPath(idx % 4, xOf(Number(p[0])), yOf(Number(p[1])), 3.4, '#FFFFFF', col);
      }
      legendItems.push({name: s.name, color: col, dash, marker: idx % 4});
    } else {
      const isStep = kind === 'step' || Boolean(meta.step);
      let d = '', prev = null;
      const validPts = [];
      for (const p of pts) {
        if (!finite(p[0]) || !finite(p[1])) { prev = null; continue; }
        const px = xOf(Number(p[0])), py = yOf(Number(p[1]));
        validPts.push([px, py]);
        if (!prev) d += `M${px.toFixed(1)},${py.toFixed(1)} `;
        else d += isStep ? `H${px.toFixed(1)}V${py.toFixed(1)} ` : `L${px.toFixed(1)},${py.toFixed(1)} `;
        prev = p;
      }
      if (d) out += `<path d="${d}" fill="none" stroke="${col}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
      if (validPts.length === 1) {
        out += markerPath(idx % 4, validPts[0][0], validPts[0][1], 3.3, col, '#FFFFFF');
      } else if (state.markers && validPts.length > 1) {
        const step = Math.max(1, Math.floor(validPts.length / 12));
        for (let k = 0; k < validPts.length; k += step) {
          out += markerPath(idx % 4, validPts[k][0], validPts[k][1], 2.8, idx % 2 === 1 ? '#FFFFFF' : col, col);
        }
      }
      legendItems.push({name: s.name, color: col, dash, marker: state.markers ? (idx % 4) : null});
    }
  });

  // OLS Linear fit line for correlation/distance when no binned trend exists
  const corrStats = (kind === 'distance' || kind === 'correlation') ? computeDistanceOrCorrStats(seriesList) : null;
  if ((kind === 'distance' || kind === 'correlation') && state.showTrend && corrStats?.valid && !seriesList.some(s => (s.trend || []).length >= 2)) {
    const validXs = seriesList.flatMap(s => (s.points || []).filter(p => finite(p[0]) && finite(p[1])).map(p => Number(p[0])));
    if (validXs.length >= 3) {
      const lx1 = Math.min(...validXs), lx2 = Math.max(...validXs);
      const ly1 = Math.max(yMin, Math.min(yMax, corrStats.slope * lx1 + corrStats.intercept));
      const ly2 = Math.max(yMin, Math.min(yMax, corrStats.slope * lx2 + corrStats.intercept));
      out += `<line x1="${xOf(lx1).toFixed(1)}" y1="${yOf(ly1).toFixed(1)}" x2="${xOf(lx2).toFixed(1)}" y2="${yOf(ly2).toFixed(1)}" stroke="${grayscale ? '#374151' : '#475569'}" stroke-width="1.35" stroke-dasharray="3 3"/>`;
    }
  }
  out += `</g>`;

  // Frame spines
  if (isBoxed) {
    out += `<rect x="${leftPad}" y="${topPad}" width="${pw}" height="${ph}" fill="none" stroke="#1F2937" stroke-width="1.15"/>`;
  } else {
    out += `<line x1="${leftPad}" y1="${topPad}" x2="${leftPad}" y2="${topPad + ph}" stroke="#1F2937" stroke-width="1.15"/>`;
    out += `<line x1="${leftPad}" y1="${topPad + ph}" x2="${leftPad + pw}" y2="${topPad + ph}" stroke="#1F2937" stroke-width="1.15"/>`;
  }

  // Axis Titles
  if (state.xlabel) {
    out += `<text x="${leftPad + pw / 2}" y="${H - 10}" text-anchor="middle" font-size="${fs}" font-weight="bold" fill="#111827">${escXml(state.xlabel)}</text>`;
  }
  if (state.ylabel) {
    out += `<text transform="rotate(-90 18 ${topPad + ph / 2})" x="18" y="${topPad + ph / 2}" text-anchor="middle" font-size="${fs}" font-weight="bold" fill="#111827">${escXml(state.ylabel)}</text>`;
  }

  // Stats / Correlation box
  if (state.showStats) {
    let lines = [];
    if (corrStats) {
      lines = corrStats.valid
        ? [
            `Pearson r = ${fmtAcademicNum(corrStats.r, 3, lang)}`,
            `Spearman \u03c1 = ${fmtAcademicNum(corrStats.rho, 3, lang)}`,
            `R\u00b2 = ${fmtAcademicNum(corrStats.r_squared, 3, lang)}  (n = ${corrStats.n})`,
          ]
        : [`r = N/A  (n = ${corrStats.n})`];
    } else {
      const tsStats = computeSeriesStats(seriesList);
      if (tsStats) {
        const uSfx = model.unit && model.unit !== 'nilai sumber' ? ` ${model.unit}` : '';
        lines = [
          `n = ${fmtAcademicNum(tsStats.n, 0, lang)}`,
          `Mean \u00b1 SD = ${fmtAcademicNum(tsStats.mean, 2, lang)} \u00b1 ${fmtAcademicNum(tsStats.sd, 2, lang)}${uSfx}`,
          `Median = ${fmtAcademicNum(tsStats.median, 2, lang)}${uSfx}`,
        ];
      }
    }
    if (lines.length) {
      const boxW = Math.min(220, Math.max(...lines.map(l => l.length)) * 6.3 + 16);
      const boxH = lines.length * 14 + 10;
      const onLeft = kind === 'correlation' ? state.legendPos === 'upper right' : state.legendPos === 'upper right';
      const bx = onLeft ? leftPad + 10 : leftPad + pw - boxW - 10;
      const by = (kind === 'correlation' && state.legendPos === 'upper right') ? topPad + ph - boxH - 10 : topPad + 10;
      out += `<rect x="${bx}" y="${by}" width="${boxW.toFixed(1)}" height="${boxH}" rx="4" fill="#FFFFFF" fill-opacity="0.93" stroke="#94A3B8" stroke-width="0.8"/>`;
      lines.forEach((ln, i) => {
        out += `<text x="${bx + 8}" y="${by + 15 + i * 14}" font-size="${fs - 1.5}" fill="#111827">${escXml(ln)}</text>`;
      });
    }
  }

  // Legend
  if (state.legendPos !== 'none' && legendItems.length) {
    if (state.legendPos === 'top') {
      let cx = leftPad;
      const cy = topPad - 10;
      for (const item of legendItems) {
        out += `<line x1="${cx}" y1="${cy}" x2="${cx + 18}" y2="${cy}" stroke="${item.color}" stroke-width="1.8" ${item.dash ? `stroke-dasharray="${item.dash}"` : ''}/>`;
        if (item.marker !== null) out += markerPath(item.marker, cx + 9, cy, 3, item.color, '#FFFFFF');
        out += `<text x="${cx + 23}" y="${cy + 3.5}" font-size="${fs - 1.3}" fill="#111827">${escXml(item.name)}</text>`;
        cx += 36 + item.name.length * 6.1;
        if (cx > leftPad + pw - 40) break;
      }
    } else {
      const boxW = Math.min(230, Math.max(...legendItems.map(i => i.name.length)) * 6.0 + 38);
      const boxH = legendItems.length * 15 + 10;
      const isRight = state.legendPos === 'upper right' || state.legendPos === 'lower right' || (state.legendPos === 'auto' && kind === 'correlation');
      const isBottom = state.legendPos === 'lower right' || state.legendPos === 'lower left' || (state.legendPos === 'auto' && kind === 'correlation');
      const lx = isRight ? leftPad + pw - boxW - 10 : leftPad + 10;
      const ly = isBottom ? topPad + ph - boxH - 10 : topPad + 10;
      out += `<rect x="${lx}" y="${ly}" width="${boxW.toFixed(1)}" height="${boxH}" rx="4" fill="#FFFFFF" fill-opacity="0.93" stroke="#CBD5E1" stroke-width="0.8"/>`;
      legendItems.forEach((item, idx) => {
        const ry = ly + 15 + idx * 15;
        out += `<line x1="${lx + 8}" y1="${ry - 3}" x2="${lx + 26}" y2="${ry - 3}" stroke="${item.color}" stroke-width="1.8" ${item.dash ? `stroke-dasharray="${item.dash}"` : ''}/>`;
        if (item.marker !== null) out += markerPath(item.marker, lx + 17, ry - 3, 2.8, item.color, '#FFFFFF');
        out += `<text x="${lx + 31}" y="${ry}" font-size="${fs - 1.4}" fill="#111827">${escXml(item.name)}</text>`;
      });
    }
  }

  out += `</svg>`;
  return out;
}

function buildPayloadSpec(model, state) {
  const meta = model.meta || {};
  const kind = meta.kind || (meta.xMode === 'distance' ? 'distance' : meta.xMode === 'rssi' ? 'correlation' : meta.step ? 'step' : 'timeseries');
  const fmt = state.format.replace('_browser', '');
  const dpi = state.format === 'png_300' ? 300 : 600;
  const baseSeries = activeSeriesList(state.chartId, model).map(s => ({
    name: s.name,
    dashed: Boolean(s.dashed),
    points: (s.points || []).map(p => [p[0], p[1]]),
    trend: (s.trend || []).map(p => [p[0], p[1]]),
  }));
  return {
    preset: state.preset,
    format: fmt.startsWith('png') ? 'png' : fmt,
    dpi,
    lang: state.lang,
    font: state.font,
    color_mode: state.colorMode,
    frame: state.frame,
    legend_pos: state.legendPos,
    show_title: state.showTitle,
    show_stats: state.showStats,
    show_thresholds: state.showThresholds,
    show_trend: state.showTrend,
    markers: state.markers,
    kind,
    slug: sanitizeSlug(state.slug || meta.slug || meta.title || kind),
    label: sanitizeSlug(state.label || state.slug || meta.slug || kind),
    title: state.title,
    caption: state.caption,
    xlabel: state.xlabel,
    ylabel: state.ylabel,
    unit: model.unit || '',
    min: meta.min ?? null,
    max: meta.max ?? null,
    step: Boolean(meta.step),
    thresholds: meta.thresholds || [],
    series: baseSeries,
    bar_data: meta.barData || [],
  };
}

export function buildLatexSnippet(state) {
  const label = sanitizeSlug(state.label || state.slug || 'sanchar-fig');
  const slug = sanitizeSlug(state.slug || label);
  const escTex = str => String(str || '').replace(/%/g, '\\%').replace(/_/g, '\\_').replace(/&/g, '\\&');
  const width = state.preset === 'ieee_single' ? '0.48\\textwidth' : '0.95\\linewidth';
  const caption = escTex(state.caption || state.title || 'Hasil pengujian sistem komunikasi SANCHAR.');
  return [
    state.lang === 'id' ? '% Gunakan \\usepackage{graphicx} pada preamble dokumen LaTeX' : '% Requires \\usepackage{graphicx}',
    '\\begin{figure}[htbp]',
    '  \\centering',
    `  \\includegraphics[width=${width}]{figures/${slug}}`,
    `  \\caption{${caption}}`,
    `  \\label{fig:${label}}`,
    '\\end{figure}',
  ].join('\n');
}

export function buildSeriesCsv(model, state) {
  const meta = model.meta || {};
  if (meta.kind === 'bar_qos') {
    const lines = ['node,pdr_pct,throughput_bps'];
    for (const b of (meta.barData || [])) {
      lines.push(`"${String(b.label || '').replace(/"/g, '""')}",${b.pdr ?? ''},${b.throughput_bps ?? ''}`);
    }
    return '\ufeff' + lines.join('\n');
  }
  const seriesList = activeSeriesList(state.chartId, model);
  const lines = [`series,x_value (${state.xlabel || 'x'}),y_value (${model.unit || ''}),series_type`];
  for (const s of seriesList) {
    const sName = String(s.name || '').replace(/"/g, '""');
    for (const p of (s.points || [])) {
      lines.push(`"${sName}",${p[0] ?? ''},${p[1] ?? ''},sample`);
    }
    for (const p of (s.trend || [])) {
      lines.push(`"${sName}",${p[0] ?? ''},${p[1] ?? ''},binned_trend`);
    }
  }
  return '\ufeff' + lines.join('\n');
}

async function svgToPngBlob(svgText, widthIn, dpi) {
  const pxW = Math.round(widthIn * dpi);
  const viewMatch = svgText.match(/viewBox="0 0 (\d+) (\d+)"/);
  const vw = viewMatch ? Number(viewMatch[1]) : 720;
  const vh = viewMatch ? Number(viewMatch[2]) : 420;
  const pxH = Math.round((pxW * vh) / vw);
  const blob = new Blob([svgText], {type: 'image/svg+xml;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Gagal merender kanvas PNG.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = pxW;
    canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pxW, pxH);
    ctx.drawImage(img, 0, 0, pxW, pxH);
    return await new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Gagal mengonversi PNG.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export async function openPublicationModal(chartId, {sessionId, apiFn, modalFn, toastFn}) {
  const model = getChartModel(chartId);
  if (!model) return toastFn('Model grafik tidak ditemukan atau belum ada sampel valid.');
  const caps = await fetchExportCapabilities(apiFn);
  const meta = model.meta || {};
  const kind = meta.kind || (meta.xMode === 'distance' ? 'distance' : meta.xMode === 'rssi' ? 'correlation' : meta.step ? 'step' : 'timeseries');

  const state = {
    chartId,
    preset: 'pens_a4',
    format: caps.matplotlib_available ? 'pdf' : 'svg_browser',
    lang: 'id',
    font: 'serif',
    colorMode: 'colorblind',
    frame: 'boxed',
    legendPos: kind === 'correlation' ? 'lower right' : 'auto',
    showTitle: false,
    showStats: true,
    showThresholds: Boolean(meta.thresholds?.length) || kind === 'bar_qos',
    showTrend: kind === 'distance' || kind === 'correlation',
    markers: false,
    slug: sanitizeSlug(meta.slug || meta.title || kind),
    label: sanitizeSlug(meta.slug || meta.title || kind),
    title: meta.title || 'Grafik Analisis SANCHAR',
    xlabel: meta.xLabel ? (meta.xUnit ? `${meta.xLabel} (${meta.xUnit})` : meta.xLabel) : 'Uptime UGV (s)',
    ylabel: meta.yLabel || (model.unit && model.unit !== 'nilai sumber' ? `${meta.title || 'Nilai'} (${model.unit})` : (meta.title || 'Nilai')),
    caption: meta.caption || meta.subtitle || meta.title || 'Hasil eksperimen sistem komunikasi WSN–UGV–UAV SANCHAR.',
  };

  const formatOptions = caps.matplotlib_available
    ? [
        ['pdf', 'PDF Vektor (Matplotlib · LaTeX / IEEE PDF eXpress)'],
        ['png_600', 'PNG 600 DPI (Matplotlib · Cetak / Word)'],
        ['png_300', 'PNG 300 DPI (Matplotlib · Draf Cepat)'],
        ['svg', 'SVG Vektor (Matplotlib)'],
        ['eps', 'EPS Vektor (Matplotlib)'],
        ['svg_browser', 'SVG Vektor (Browser Langsung)'],
        ['png_600_browser', 'PNG 600 DPI (Browser Langsung)'],
      ]
    : [
        ['svg_browser', 'SVG Vektor Mandiri (Browser)'],
        ['png_600_browser', 'PNG 600 DPI (Browser)'],
        ['png_300_browser', 'PNG 300 DPI (Browser)'],
      ];

  const engineBanner = caps.matplotlib_available
    ? `<span class="badge teal">Matplotlib ${escHtml(caps.matplotlib_version)} · PDF FontType 42</span>`
    : `<span class="badge amber">Mode Browser Fallback (SVG/PNG)</span>`;

  const bodyHtml = `<div class="pub-modal">
    <div class="pub-head-meta">
      <p>Pratinjau figur standar publikasi ilmiah (latar putih bersih, sumbu &amp; tick marks presisi, bebas variabel CSS). Pengaturan default mengikuti standar <strong>Buku PA PENS (A4)</strong>.</p>
      ${engineBanner}
    </div>
    <div id="pub-preview-stage" class="pub-preview-stage" aria-label="Pratinjau grafik publikasi"></div>
    <div class="pub-controls-grid">
      <label>Preset Standar
        <select id="pub-preset">${Object.values(PRESETS).map(p => `<option value="${p.id}" ${state.preset === p.id ? 'selected' : ''}>${escHtml(p.label)}</option>`).join('')}</select>
      </label>
      <label>Format Berkas
        <select id="pub-format">${formatOptions.map(([v, l]) => `<option value="${v}" ${state.format === v ? 'selected' : ''}>${escHtml(l)}</option>`).join('')}</select>
      </label>
      <label>Bahasa &amp; Desimal
        <select id="pub-lang">
          <option value="id" ${state.lang === 'id' ? 'selected' : ''}>Indonesia (Buku PA · koma: 99,46)</option>
          <option value="en" ${state.lang === 'en' ? 'selected' : ''}>Internasional (IEEE · titik: 99.46)</option>
        </select>
      </label>
      <label>Tipografi
        <select id="pub-font">
          <option value="serif" ${state.font === 'serif' ? 'selected' : ''}>Serif (Times New Roman / STIX)</option>
          <option value="sans" ${state.font === 'sans' ? 'selected' : ''}>Sans-Serif (Arial / Helvetica)</option>
        </select>
      </label>
      <label>Palet Warna
        <select id="pub-color">
          <option value="colorblind" ${state.colorMode === 'colorblind' ? 'selected' : ''}>Colorblind-Safe (Okabe-Ito / IEEE)</option>
          <option value="grayscale" ${state.colorMode === 'grayscale' ? 'selected' : ''}>Grayscale (Cetak Hitam-Putih)</option>
        </select>
      </label>
      <label>Bingkai &amp; Tick
        <select id="pub-frame">
          <option value="boxed" ${state.frame === 'boxed' ? 'selected' : ''}>Kotak Penuh + Tick Dalam (IEEE)</option>
          <option value="open" ${state.frame === 'open' ? 'selected' : ''}>Terbuka (Sumbu Kiri &amp; Bawah)</option>
        </select>
      </label>
      <label>Posisi Legenda
        <select id="pub-legend">
          <option value="auto" ${state.legendPos === 'auto' ? 'selected' : ''}>Otomatis</option>
          <option value="top" ${state.legendPos === 'top' ? 'selected' : ''}>Atas Horizontal (IEEE)</option>
          <option value="upper right" ${state.legendPos === 'upper right' ? 'selected' : ''}>Kanan Atas</option>
          <option value="upper left" ${state.legendPos === 'upper left' ? 'selected' : ''}>Kiri Atas</option>
          <option value="lower right" ${state.legendPos === 'lower right' ? 'selected' : ''}>Kanan Bawah</option>
          <option value="lower left" ${state.legendPos === 'lower left' ? 'selected' : ''}>Kiri Bawah</option>
          <option value="none" ${state.legendPos === 'none' ? 'selected' : ''}>Sembunyikan Legenda</option>
        </select>
      </label>
    </div>
    <div class="pub-toggles">
      <label class="checkbox-row"><input id="pub-show-title" type="checkbox" ${state.showTitle ? 'checked' : ''}><span>Judul di dalam gambar (matikan untuk LaTeX \\caption)</span></label>
      <label class="checkbox-row"><input id="pub-show-stats" type="checkbox" ${state.showStats ? 'checked' : ''}><span>Kotak statistik / koefisien korelasi (r, &rho;, R&sup2;, n)</span></label>
      <label class="checkbox-row"><input id="pub-show-thresholds" type="checkbox" ${state.showThresholds ? 'checked' : ''}><span>Garis ambang batas teknis (&minus;80 dBm / 95% PDR)</span></label>
      <label class="checkbox-row"><input id="pub-show-trend" type="checkbox" ${state.showTrend ? 'checked' : ''}><span>Garis tren / regresi linear</span></label>
      <label class="checkbox-row"><input id="pub-markers" type="checkbox" ${state.markers ? 'checked' : ''}><span>Marker berkala pada kurva waktu</span></label>
    </div>
    <details class="pub-advanced">
      <summary>Kustomisasi Label Sumbu, Nama Berkas, &amp; Caption LaTeX</summary>
      <div class="pub-controls-grid" style="margin-top:10px">
        <label>Judul Gambar<input id="pub-title" value="${escHtml(state.title)}"></label>
        <label>Label Sumbu X<input id="pub-xlabel" value="${escHtml(state.xlabel)}"></label>
        <label>Label Sumbu Y<input id="pub-ylabel" value="${escHtml(state.ylabel)}"></label>
        <label>Nama Berkas (slug)<input id="pub-slug" value="${escHtml(state.slug)}"></label>
      </div>
      <label style="margin-top:8px">Caption LaTeX<textarea id="pub-caption" rows="2">${escHtml(state.caption)}</textarea></label>
    </details>
    <div class="pub-latex-wrap">
      <div class="pub-latex-head">
        <span>Potongan Kode LaTeX</span>
        <button type="button" class="btn small" id="pub-copy-latex">Salin Kode LaTeX</button>
      </div>
      <pre id="pub-latex-code" class="pub-latex-code"></pre>
    </div>
  </div>`;

  const actionsHtml = `<button type="button" class="btn" data-action="modal-close">Tutup</button>
    <button type="button" class="btn" id="pub-download-csv">Unduh CSV Data</button>
    <button type="button" class="btn primary" id="pub-download-btn">Unduh Grafik Publikasi</button>`;

  modalFn('Studio Ekspor Grafik Akademik', bodyHtml, actionsHtml);

  const stage = document.getElementById('pub-preview-stage');
  const latexPre = document.getElementById('pub-latex-code');
  const renderPreview = () => {
    stage.innerHTML = buildPublicationSvg(model, state);
    latexPre.textContent = buildLatexSnippet(state);
  };
  renderPreview();

  const bindSelect = (id, key, onChangeExtra = null) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      state[key] = el.value;
      if (onChangeExtra) onChangeExtra(el.value);
      renderPreview();
    });
  };
  const bindCheck = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      state[key] = el.checked;
      renderPreview();
    });
  };
  const bindInput = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      state[key] = el.value;
      if (key === 'slug') state.label = sanitizeSlug(el.value);
      renderPreview();
    });
  };

  bindSelect('pub-preset', 'preset', presetId => {
    const p = PRESETS[presetId];
    if (!p) return;
    state.lang = p.lang;
    state.font = p.font;
    state.showTitle = p.showTitle;
    state.frame = p.frame;
    document.getElementById('pub-lang').value = p.lang;
    document.getElementById('pub-font').value = p.font;
    document.getElementById('pub-frame').value = p.frame;
    document.getElementById('pub-show-title').checked = p.showTitle;
  });
  bindSelect('pub-format', 'format');
  bindSelect('pub-lang', 'lang');
  bindSelect('pub-font', 'font');
  bindSelect('pub-color', 'colorMode');
  bindSelect('pub-frame', 'frame');
  bindSelect('pub-legend', 'legendPos');
  bindCheck('pub-show-title', 'showTitle');
  bindCheck('pub-show-stats', 'showStats');
  bindCheck('pub-show-thresholds', 'showThresholds');
  bindCheck('pub-show-trend', 'showTrend');
  bindCheck('pub-markers', 'markers');
  bindInput('pub-title', 'title');
  bindInput('pub-xlabel', 'xlabel');
  bindInput('pub-ylabel', 'ylabel');
  bindInput('pub-slug', 'slug');
  bindInput('pub-caption', 'caption');

  document.getElementById('pub-copy-latex')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(buildLatexSnippet(state));
      toastFn('Kode LaTeX disalin ke clipboard.');
    } catch {
      toastFn('Salin manual dari kotak kode LaTeX.');
    }
  });

  document.getElementById('pub-download-csv')?.addEventListener('click', () => {
    const csv = buildSeriesCsv(model, state);
    triggerDownload(new Blob([csv], {type: 'text/csv;charset=utf-8'}), `${sanitizeSlug(state.slug)}.csv`);
    toastFn('Data seri CSV diunduh.');
  });

  const dlBtn = document.getElementById('pub-download-btn');
  dlBtn?.addEventListener('click', async () => {
    dlBtn.disabled = true;
    const origText = dlBtn.textContent;
    dlBtn.textContent = 'Merender…';
    try {
      const slug = sanitizeSlug(state.slug);
      if (state.format.endsWith('_browser')) {
        const svgStr = buildPublicationSvg(model, state);
        if (state.format === 'svg_browser') {
          triggerDownload(new Blob([svgStr], {type: 'image/svg+xml;charset=utf-8'}), `${slug}.svg`);
          toastFn(`Grafik ${slug}.svg diunduh.`);
        } else {
          const dpi = state.format.includes('300') ? 300 : 600;
          const widthIn = PRESETS[state.preset]?.widthIn || 5.71;
          const pngBlob = await svgToPngBlob(svgStr, widthIn, dpi);
          triggerDownload(pngBlob, `${slug}.png`);
          toastFn(`Grafik ${slug}.png (${dpi} DPI) diunduh.`);
        }
      } else {
        if (!sessionId) throw new Error('Pilih sesi pengujian terlebih dahulu.');
        const spec = buildPayloadSpec(model, state);
        const resp = await fetch(`/api/sessions/${sessionId}/export/figure`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(spec),
        });
        if (!resp.ok) {
          let errMsg = `HTTP ${resp.status}`;
          try { const j = await resp.json(); errMsg = j.error || errMsg; } catch {}
          throw new Error(errMsg);
        }
        const blob = await resp.blob();
        const ext = spec.format;
        triggerDownload(blob, `${slug}.${ext}`);
        toastFn(`Grafik ${slug}.${ext} (Matplotlib) berhasil diunduh.`);
      }
    } catch (err) {
      toastFn(err.message || 'Gagal mengekspor grafik.');
    } finally {
      dlBtn.disabled = false;
      dlBtn.textContent = origText;
    }
  });
}
