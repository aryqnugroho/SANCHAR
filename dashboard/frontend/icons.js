// Distinct numbered SVG device emblems for WSN Nodes (SHM, STABILITY, VICTIM), UGVs, and UAVs.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export const DEVICE_CATALOG = {
  node_1: {kind: 'node', id: 1, code: 'N1', name: 'SHM', title: 'Node 1 · Structural Health Monitoring', color: '#397a63', bg: '#eaf5ef', ring: '#76b09a'},
  node_2: {kind: 'node', id: 2, code: 'N2', name: 'STABILITY', title: 'Node 2 · Stabilitas Tanah & Longsor', color: '#466c96', bg: '#ebf2fa', ring: '#7b9ec4'},
  node_3: {kind: 'node', id: 3, code: 'N3', name: 'VICTIM', title: 'Node 3 · Deteksi Korban Akustik/Getaran', color: '#997a38', bg: '#fbf5e6', ring: '#c7aa68'},
  ugv: {kind: 'ugv', name: 'UGV', title: 'Unmanned Ground Vehicle · Kluster Gateway & SoftAP', color: '#1f645b', bg: '#e3f1ec', ring: '#428f84'},
  uav: {kind: 'uav', name: 'UAV', title: 'Unmanned Aerial Vehicle · SiK Radio 433 MHz RX', color: '#3b5882', bg: '#e8effa', ring: '#6384b5'},
};

function glyphSvg(kind, numId) {
  if (kind === 'ugv') {
    // Tracked / 4-wheel field rover with SoftAP + telemetry mast.
    return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="6" y="13" width="20" height="9" rx="3" fill="currentColor" fill-opacity=".14"/>
      <path d="M10 13l2-4h8l2 4"/>
      <path d="M21 9V4 M18.8 5.2a3.5 3.5 0 0 1 4.4 0"/>
      <circle cx="9.5" cy="23.5" r="2.7" fill="#fff"/>
      <circle cx="16" cy="23.5" r="2.7" fill="#fff"/>
      <circle cx="22.5" cy="23.5" r="2.7" fill="#fff"/>
      <path d="M12 17h8"/>
    </svg>`;
  }
  if (kind === 'uav') {
    // Quadcopter 4-rotor aerial relay silhouette.
    return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9 9l14 14 M23 9L9 23"/>
      <circle cx="7.5" cy="7.5" r="3.6" fill="currentColor" fill-opacity=".13"/>
      <circle cx="24.5" cy="7.5" r="3.6" fill="currentColor" fill-opacity=".13"/>
      <circle cx="7.5" cy="24.5" r="3.6" fill="currentColor" fill-opacity=".13"/>
      <circle cx="24.5" cy="24.5" r="3.6" fill="currentColor" fill-opacity=".13"/>
      <rect x="12.5" y="12.5" width="7" height="7" rx="2.2" fill="#fff"/>
      <circle cx="16" cy="16" r="1.4" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (Number(numId) === 1) {
    // Node 1 SHM: Building structure frame + vibration waveform.
    return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M7 25V9l9-4 9 4v16"/>
      <path d="M5 25h22"/>
      <path d="M11 25v-6h10v6 M12 13h2 M18 13h2"/>
      <path d="M8.5 16.5h3l1.8-3.2 2.4 5.4 2.1-3.2h4.2" stroke-width="1.6"/>
    </svg>`;
  }
  if (Number(numId) === 2) {
    // Node 2 STABILITY: Sloped terrain contour + rainfall + moisture indicator.
    return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 25h22L19 15l-5 4-4-2-5 8z" fill="currentColor" fill-opacity=".13"/>
      <path d="M6 21l4-3 4 2 5-5 7 9"/>
      <path d="M9 8v3 M14.5 6.5v3.5 M20 8v3"/>
      <circle cx="24.5" cy="9.5" r="2.2"/>
    </svg>`;
  }
  if (Number(numId) === 3) {
    // Node 3 VICTIM: Acoustic / distress beacon waves.
    return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="16" cy="17" r="3" fill="currentColor" fill-opacity=".2"/>
      <path d="M10.5 22.5a7.8 7.8 0 0 1 0-11"/>
      <path d="M21.5 11.5a7.8 7.8 0 0 1 0 11"/>
      <path d="M7 25a12.5 12.5 0 0 1 0-16"/>
      <path d="M25 9a12.5 12.5 0 0 1 0 16"/>
      <path d="M16 14v-3.5 M16 24v-2"/>
    </svg>`;
  }
  // Generic Node 4+: Sensor module chip.
  return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="14" height="14" rx="3" fill="currentColor" fill-opacity=".14"/>
    <path d="M12 5v4 M20 5v4 M12 23v4 M20 23v4 M5 12h4 M5 20h4 M23 12h4 M23 20h4"/>
    <circle cx="16" cy="16" r="2.5"/>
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
    color: '#4f706b',
    bg: '#eef4f3',
    ring: '#7da09a',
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
  const style = `--dev-color:${meta.color};--dev-bg:${meta.bg};--dev-ring:${meta.ring};--dev-size:${size}px`;
  return `<span class="device-logo kind-${esc(kind)} status-${esc(status)} ${compact ? 'is-compact' : ''} ${manual ? 'is-manual' : ''}" style="${style}" title="${esc(meta.title)}">
    ${hasHeading ? `<span class="device-heading" style="transform:rotate(${Number(headingDeg)}deg)" aria-hidden="true"></span>` : ''}
    <span class="device-glyph">${glyphSvg(kind, id)}</span>
    ${showBadge ? `<span class="device-num">${esc(badge)}</span>` : ''}
  </span>`;
}
