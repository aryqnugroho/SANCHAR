// Monochrome frameless engineering silhouettes for SANCHAR (WSN Nodes, UGV Rover, Quadcopter UAV) and brand lockup.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let logoMaskSeq = 0;

export const DEVICE_CATALOG = {
  node_1: {kind: 'node', id: 1, code: 'N1', name: 'SHM', title: 'Node 1 · Structural Health Monitoring', seriesColor: '#186346'},
  node_2: {kind: 'node', id: 2, code: 'N2', name: 'STABILITY', title: 'Node 2 · Stabilitas Tanah & Lereng', seriesColor: '#295880'},
  node_3: {kind: 'node', id: 3, code: 'N3', name: 'VICTIM', title: 'Node 3 · Deteksi Korban Akustik/Getaran', seriesColor: '#8c5610'},
  ugv: {kind: 'ugv', name: 'UGV', title: 'Unmanned Ground Vehicle · Kluster Gateway & SoftAP', seriesColor: '#141413'},
  uav: {kind: 'uav', name: 'UAV', title: 'Unmanned Aerial Vehicle · SiK Radio 433 MHz RX', seriesColor: '#295880'},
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
    // Frameless side-elevation tracked field robotics rover: caterpillar track belt, 3 bogie wheels, sloped hull, sensor turret & RF mast.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2" y="14.5" width="20" height="5" rx="2.5"/>
      <circle cx="5.8" cy="17" r="1.1" fill="currentColor" stroke="none"/>
      <circle cx="12" cy="17" r="1.1" fill="currentColor" stroke="none"/>
      <circle cx="18.2" cy="17" r="1.1" fill="currentColor" stroke="none"/>
      <path d="M4.2 14.5l2-4.2h11.2l2.4 4.2"/>
      <path d="M8.5 10.3V7.8h5v2.5"/>
      <path d="M16.2 10.3V3.8"/>
      <circle cx="16.2" cy="3.1" r="1.1" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (kind === 'uav') {
    // Frameless top-down X-frame quadcopter drone: sleek central avionics pod, nose chevron, 4 diagonal arms & 4 rotor discs (no outer box/diamond).
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="9.6" y="8.4" width="4.8" height="7.2" rx="1.8"/>
      <path d="M10.7 6L12 4.5 13.3 6"/>
      <path d="M9.9 9.2L5.6 5.6M14.1 9.2L18.4 5.6M9.9 14.8L5.6 18.4M14.1 14.8L18.4 18.4"/>
      <circle cx="5.6" cy="5.6" r="3.1"/>
      <circle cx="18.4" cy="5.6" r="3.1"/>
      <circle cx="5.6" cy="18.4" r="3.1"/>
      <circle cx="18.4" cy="18.4" r="3.1"/>
      <circle cx="5.6" cy="5.6" r="0.85" fill="currentColor" stroke="none"/>
      <circle cx="18.4" cy="5.6" r="0.85" fill="currentColor" stroke="none"/>
      <circle cx="5.6" cy="18.4" r="0.85" fill="currentColor" stroke="none"/>
      <circle cx="18.4" cy="18.4" r="0.85" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (Number(numId) === 1) {
    // Node 1 SHM: Frameless structural seismic accelerogram waveform.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2 12.5h3.4l2.1-6.5 3.1 12 2.9-8.8 2.2 5.3 1.7-2H22"/>
    </svg>`;
  }
  if (Number(numId) === 2) {
    // Node 2 STABILITY: Frameless geotechnical slope inclinometer & angle arc.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 19.5h18"/>
      <path d="M3.5 19.5L18.5 6.5"/>
      <path d="M12.5 19.5a9 9 0 0 0-2.4-6.1"/>
      <circle cx="13.8" cy="10.6" r="1.9" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (Number(numId) === 3) {
    // Node 3 VICTIM: Frameless omnidirectional acoustic/vibration transponder arcs.
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/>
      <path d="M8.3 15.7a5.2 5.2 0 0 1 0-7.4"/>
      <path d="M15.7 8.3a5.2 5.2 0 0 1 0 7.4"/>
      <path d="M5.2 18.8a9.6 9.6 0 0 1 0-13.6"/>
      <path d="M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>
    </svg>`;
  }
  // Generic WSN Sensor Node 4+: Frameless signal beacon stem & arcs.
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="10" r="2.2" fill="currentColor" stroke="none"/>
    <path d="M12 12.5V20"/>
    <path d="M8.5 20h7"/>
    <path d="M7.8 6.2a6 6 0 0 1 8.4 0"/>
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
    seriesColor: '#5c5b56',
  };
}

export function deviceLogo(kind, id, {
  size = 24,
  showBadge = false,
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
