// Monochrome Swiss technical vector emblems for SANCHAR (WSN Nodes, UGV, UAV) and brand lockups.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let logoMaskSeq = 0;

export const DEVICE_CATALOG = {
  node_1: {kind: 'node', id: 1, code: 'N1', name: 'SHM', title: 'Node 1 · Structural Health Monitoring', seriesColor: '#1F6A52'},
  node_2: {kind: 'node', id: 2, code: 'N2', name: 'STABILITY', title: 'Node 2 · Stabilitas Tanah & Longsor', seriesColor: '#245885'},
  node_3: {kind: 'node', id: 3, code: 'N3', name: 'VICTIM', title: 'Node 3 · Deteksi Korban Akustik/Getaran', seriesColor: '#85500A'},
  ugv: {kind: 'ugv', name: 'UGV', title: 'Unmanned Ground Vehicle · Kluster Gateway & SoftAP', seriesColor: '#151515'},
  uav: {kind: 'uav', name: 'UAV', title: 'Unmanned Aerial Vehicle · SiK Radio 433 MHz RX', seriesColor: '#245885'},
};

export function sancharLogoSvg(className = 'brand-svg') {
  const maskId = `sanchar-m-${++logoMaskSeq}`;
  return `<svg class="${esc(className)}" viewBox="0 0 100 100" fill="none" aria-hidden="true">
    <defs>
      <mask id="${maskId}">
        <rect width="100" height="100" fill="#fff"/>
        <circle cx="64" cy="34" r="6.4" fill="#000"/>
        <circle cx="25" cy="80" r="6.4" fill="#000"/>
      </mask>
    </defs>
    <g fill="currentColor" stroke="currentColor" mask="url(#${maskId})">
      <path d="M64 34H37.5L22.5 48.5C19.5 51.4 21.5 56.5 25.8 56.5H61.5C65.8 56.5 67.8 61.6 64.8 64.5L49.5 80H25" stroke-width="13.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      <circle cx="64" cy="34" r="10.6" stroke="none"/>
      <circle cx="25" cy="80" r="10.6" stroke="none"/>
    </g>
    <path d="M64 18.5A15.5 15.5 0 0 1 79.5 34" stroke="currentColor" stroke-width="5.6" stroke-linecap="butt"/>
    <path d="M64 9.5A24.5 24.5 0 0 1 88.5 34" stroke="currentColor" stroke-width="5.6" stroke-linecap="butt"/>
  </svg>`;
}

function glyphSvg(kind, numId) {
  if (kind === 'ugv') {
    // Orthographic rounded-rect rover chassis with track wheels + telemetry mast & wireless arc.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="4" y="9.5" width="14" height="6.5" rx="1.6"/>
      <path d="M6.5 9.5l1.5-2.5h6l1.5 2.5"/>
      <path d="M16 7V3.5"/>
      <path d="M18.2 4.2a3.5 3.5 0 0 1 2.2 2.2"/>
      <circle cx="7" cy="18.5" r="1.8"/>
      <circle cx="11" cy="18.5" r="1.8"/>
      <circle cx="15" cy="18.5" r="1.8"/>
      <path d="M5.5 18.5h11" stroke-width="1.2"/>
    </svg>`;
  }
  if (kind === 'uav') {
    // Diamond aerial marker framing simplified overhead 4-rotor glyph (SANCHAR_VISUAL_IDENTITY Sec. 5 & 6).
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 2.4L21.6 12 12 21.6 2.4 12Z" stroke-width="1.5"/>
      <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6"/>
      <circle cx="8.6" cy="8.6" r="1.7"/>
      <circle cx="15.4" cy="8.6" r="1.7"/>
      <circle cx="8.6" cy="15.4" r="1.7"/>
      <circle cx="15.4" cy="15.4" r="1.7"/>
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (Number(numId) === 1) {
    // Node 1 SHM: WSN node dot + wireless arc + structural oscillation trace.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="10.5" cy="9" r="2.2" fill="currentColor" stroke="none"/>
      <path d="M14.2 5.2a4.6 4.6 0 0 1 3.6 3.6"/>
      <path d="M15.8 3a7.2 7.2 0 0 1 5.2 5.2"/>
      <path d="M3.5 16.5h3.2l1.6-3.2 2.2 5.2 2-3.6 1.5 1.6h6.5"/>
    </svg>`;
  }
  if (Number(numId) === 2) {
    // Node 2 STABILITY: WSN node dot + wireless arc + geotechnical slope datum.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="9.5" cy="8.5" r="2.1" fill="currentColor" stroke="none"/>
      <path d="M13.2 4.8a4.5 4.5 0 0 1 3.5 3.5"/>
      <path d="M4 18.5h16"/>
      <path d="M4.5 16l4.8-3.2 3.7 2.2 6.5-5"/>
    </svg>`;
  }
  if (Number(numId) === 3) {
    // Node 3 VICTIM: Central node dot + concentric acoustic/vibration detection arcs.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>
      <path d="M8.2 15.8a5.4 5.4 0 0 1 0-7.6"/>
      <path d="M15.8 8.2a5.4 5.4 0 0 1 0 7.6"/>
      <path d="M5.4 18.6a9.3 9.3 0 0 1 0-13.2"/>
      <path d="M18.6 5.4a9.3 9.3 0 0 1 0 13.2"/>
    </svg>`;
  }
  // Generic Node 4+: Circle with central dot + short wireless arc.
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="11" cy="13" r="5"/>
    <circle cx="11" cy="13" r="1.8" fill="currentColor" stroke="none"/>
    <path d="M15.5 5.5a5 5 0 0 1 3.5 3.5"/>
  </svg>`;
}

export function deviceMeta(kind, id) {
  const cleanId = String(id ?? '1').trim() || '1';
  if (kind === 'ugv') {
    const numOnly = cleanId.replace(/^UGV[\s_-]*/i, '') || '1';
    return {...DEVICE_CATALOG.ugv, id: cleanId, code: `UGV ${numOnly}`, shortCode: `U${numOnly}`};
  }
  if (kind === 'uav') {
    const numOnly = cleanId.replace(/^UAV[\s_-]*/i, '') || '1';
    return {...DEVICE_CATALOG.uav, id: cleanId, code: `UAV ${numOnly}`, shortCode: `A${numOnly}`};
  }
  const n = Number(cleanId) || 1;
  const preset = DEVICE_CATALOG[`node_${n}`];
  return preset || {
    kind: 'node',
    id: n,
    code: `N${n}`,
    shortCode: `N${n}`,
    name: `NODE ${n}`,
    title: `Node ${n} · WSN Sensor`,
    seriesColor: '#4B5563',
  };
}

export function deviceLogo(kind, id, {
  size = 40,
  showBadge = true,
  compact = false,
  headingDeg = null,
  status = 'neutral',
  manual = false,
  badgeText = null,
} = {}) {
  const meta = deviceMeta(kind, id);
  const badge = badgeText || (compact ? (meta.shortCode || meta.code) : meta.code);
  const hasHeading = headingDeg !== null && headingDeg !== undefined && headingDeg !== '' && Number.isFinite(Number(headingDeg));
  const style = `--dev-size:${size}px`;
  return `<span class="device-logo kind-${esc(kind)} status-${esc(status)} ${compact ? 'is-compact' : ''} ${manual ? 'is-manual' : ''}" style="${style}" title="${esc(meta.title)}">
    ${hasHeading ? `<span class="device-heading" style="transform:rotate(${Number(headingDeg)}deg)" aria-hidden="true"></span>` : ''}
    <span class="device-glyph">${glyphSvg(kind, id)}</span>
    ${showBadge ? `<span class="device-num">${esc(badge)}</span>` : ''}
  </span>`;
}
