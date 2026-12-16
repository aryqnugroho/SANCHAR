// Interactive Web Mercator Cluster Map (Node 1/2/3 · UGV · UAV) with local tile proxy + Offline Grid fallback.
import {deviceLogo, deviceMeta} from './icons.js';
import {patchHTML} from './ui.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const finite = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const fmt = (v, digits = 2) => finite(v) ? new Intl.NumberFormat('id-ID', {maximumFractionDigits: digits}).format(Number(v)) : 'N/A';

export const MAP_PROVIDERS = [
  {id: 'osm', label: 'OpenStreetMap Standard', attr: '© OpenStreetMap contributors (ODbL)', maxNativeZoom: 19},
  {id: 'esri_sat', label: 'Esri Satelit Imagery', attr: 'Tiles © Esri, Maxar, Earthstar Geographics', maxNativeZoom: 19},
  {id: 'offline_grid', label: 'Offline Grid Lokal', attr: 'Mode Offline · Grid Referensi Lokal SANCHAR', maxNativeZoom: 22},
];

const TILE_SIZE = 256;
const MIN_ZOOM = 3;
const MAX_ZOOM = 22;
const MAX_LAT = 85.05112878;
const DEFAULT_CENTER = {lat: -6.914744, lon: 107.60981, zoom: 13};
const TILE_CACHE = new Map();

const clampLat = lat => Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
const lonToWorldX = (lon, z) => ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, z);
const latToWorldY = (lat, z) => {
  const rad = clampLat(lat) * Math.PI / 180;
  return (0.5 - Math.log((1 + Math.sin(rad)) / (1 - Math.sin(rad))) / (4 * Math.PI)) * TILE_SIZE * Math.pow(2, z);
};
const worldXToLon = (px, z) => (px / (TILE_SIZE * Math.pow(2, z))) * 360 - 180;
const worldYToLat = (py, z) => {
  const n = Math.PI - (2 * Math.PI * py) / (TILE_SIZE * Math.pow(2, z));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

export function haversineMeters(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every(finite)) return null;
  const r = 6371000;
  const toRad = d => Number(d) * Math.PI / 180;
  const p1 = toRad(lat1), p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1), dl = toRad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}

function formatDistance(meters) {
  if (!finite(meters)) return 'N/A';
  return meters >= 1000 ? `${fmt(meters / 1000, 2)} km` : `${fmt(meters, 1)} m`;
}

function formatMetricSummary(nodeState) {
  if (!nodeState?.latest_payload?.data?.features) return [];
  const f = nodeState.latest_payload.data.features;
  const pairs = [];
  for (const [k, v] of Object.entries(f)) {
    if (pairs.length >= 4) break;
    if (finite(v)) pairs.push([k, fmt(v, 2)]);
  }
  return pairs;
}

const M = {
  sessionId: null,
  provider: 'osm',
  lat: DEFAULT_CENTER.lat,
  lon: DEFAULT_CENTER.lon,
  zoom: DEFAULT_CENTER.zoom,
  userMoved: false,
  selectedKey: null,
  renderedInspectorKey: null,
  pickTarget: null,
  offlineTilesSeen: false,
  tileEpoch: 0,
  summary: null,
  callbacks: {},
  redraw: null,
};

function resolveDevices(summary) {
  const spatial = summary?.spatial || {nodes: [], ugvs: [], uavs: [], manual_pins: {}};
  const stateByNode = Object.fromEntries((summary?.nodes || []).map(s => [s.node_id, s]));
  const pins = spatial.manual_pins || {};
  const list = [];

  for (const ugv of spatial.ugvs || []) {
    const key = `ugv_${ugv.id}`;
    const pin = pins[key];
    const measured = ugv.has_gnss && ugv.gnss;
    const pos = measured ? {...ugv.gnss, sourceKind: 'MEASURED', sourceLabel: 'GNSS FIX'}
      : (pin ? {lat: pin.lat, lon: pin.lon, note: pin.note, sourceKind: 'USER PROVIDED', sourceLabel: 'PIN MANUAL'} : null);
    list.push({
      key, kind: 'ugv', id: ugv.id, label: ugv.label, subtitle: 'Gateway Kluster · SoftAP',
      pos, hasManualPin: Boolean(pin), trajectory: ugv.trajectory || [], status: ugv.has_gnss ? 'available' : 'neutral',
      gnssPresent: ugv.gnss_present, linkState: 'AP HOST', raw: ugv,
    });
  }

  for (const uav of spatial.uavs || []) {
    const key = `uav_${uav.id}`;
    const pin = pins[key];
    const measured = uav.has_gnss && uav.gnss;
    const pos = measured ? {...uav.gnss, sourceKind: 'MEASURED', sourceLabel: 'GNSS FIX'}
      : (pin ? {lat: pin.lat, lon: pin.lon, note: pin.note, sourceKind: 'USER PROVIDED', sourceLabel: 'PIN MANUAL'} : null);
    list.push({
      key, kind: 'uav', id: uav.id, label: uav.label, subtitle: 'Aerial Relay · SiK Radio 433 MHz RX',
      pos, hasManualPin: Boolean(pin), trajectory: uav.trajectory || [],
      status: uav.link_state === 'CONNECTED' ? 'available' : uav.link_state === 'DEGRADED' ? 'stale' : uav.link_state === 'DISCONNECTED' ? 'disconnected' : (uav.has_gnss ? 'available' : 'neutral'),
      gnssPresent: uav.gnss_present, linkState: uav.link_state || 'NOT MEASURED', distanceToUgvM: uav.distance_to_ugv_m, raw: uav,
    });
  }

  for (const node of spatial.nodes || []) {
    const key = `node_${node.node_id}`;
    const pin = pins[key];
    const measured = node.has_gnss && node.gnss;
    const pos = measured ? {...node.gnss, sourceKind: 'MEASURED', sourceLabel: 'GNSS FIX'}
      : (pin ? {lat: pin.lat, lon: pin.lon, note: pin.note, sourceKind: 'USER PROVIDED', sourceLabel: 'PIN MANUAL'} : null);
    const meta = deviceMeta('node', node.node_id);
    const status = node.link_state === 'CONNECTED' ? (node.data_state === 'STALE' ? 'stale' : 'available')
      : (node.link_state === 'DISCONNECTED' ? 'disconnected' : 'neutral');
    list.push({
      key, kind: 'node', id: node.node_id, label: `${meta.code} · ${node.node_name}`, subtitle: meta.title,
      pos, hasManualPin: Boolean(pin), trajectory: [], status, gnssPresent: node.gnss_present,
      linkState: node.link_state, dataState: node.data_state, rssiDbm: node.rssi_valid ? node.rssi_dbm : null,
      distanceToUgvM: node.distance_to_ugv_m, nodeState: stateByNode[node.node_id], raw: node,
    });
  }
  return list;
}

function fitToDevices(devices, width = 800, height = 400) {
  const placed = devices.filter(d => d.pos && finite(d.pos.lat) && finite(d.pos.lon));
  if (!placed.length) {
    M.lat = DEFAULT_CENTER.lat;
    M.lon = DEFAULT_CENTER.lon;
    M.zoom = DEFAULT_CENTER.zoom;
    return;
  }
  if (placed.length === 1) {
    M.lat = placed[0].pos.lat;
    M.lon = placed[0].pos.lon;
    M.zoom = 19;
    return;
  }
  const lats = placed.map(d => Number(d.pos.lat));
  const lons = placed.map(d => Number(d.pos.lon));
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLon = Math.min(...lons), maxLon = Math.max(...lons);
  M.lat = (minLat + maxLat) / 2;
  M.lon = (minLon + maxLon) / 2;
  for (let z = 21; z >= 4; z--) {
    const dx = Math.abs(lonToWorldX(maxLon, z) - lonToWorldX(minLon, z));
    const dy = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
    if (dx <= Math.max(180, width - 130) && dy <= Math.max(120, height - 110)) {
      M.zoom = z;
      return;
    }
  }
  M.zoom = 4;
}

function scaleInfo(lat, z) {
  const mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000];
  let best = steps[0];
  for (const m of steps) {
    if (m / mpp <= 115) best = m;
  }
  return {
    px: Math.max(28, Math.round(best / mpp)),
    label: best >= 1000 ? `${best / 1000} km` : `${best} m`,
  };
}

function fetchTile(provider, z, x, y, onReady) {
  const maxIdx = Math.pow(2, z);
  const wx = ((x % maxIdx) + maxIdx) % maxIdx;
  if (y < 0 || y >= maxIdx) return {state: 'oob'};
  const key = `${provider}/${z}/${wx}/${y}`;
  const cached = TILE_CACHE.get(key);
  if (cached) return cached;

  const entry = {state: 'loading', img: null};
  if (TILE_CACHE.size > 360) {
    const oldest = TILE_CACHE.keys().next().value;
    const old = TILE_CACHE.get(oldest);
    if (old?.url) URL.revokeObjectURL(old.url);
    TILE_CACHE.delete(oldest);
  }
  TILE_CACHE.set(key, entry);

  fetch(`/api/map/tile/${provider}/${z}/${wx}/${y}.png`)
    .then(async res => {
      if (res.status === 200) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          entry.state = 'ready';
          entry.img = img;
          entry.url = url;
          M.tileEpoch += 1;
          onReady();
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          entry.state = 'offline';
          M.tileEpoch += 1;
          onReady();
        };
        img.src = url;
      } else {
        entry.state = 'offline';
        M.offlineTilesSeen = true;
        M.tileEpoch += 1;
        onReady();
      }
    })
    .catch(() => {
      entry.state = 'offline';
      M.offlineTilesSeen = true;
      M.tileEpoch += 1;
      onReady();
    });
  return entry;
}

function drawGridTile(ctx, px, py, size, provider) {
  const isDark = document.documentElement.dataset.theme === 'dark';
  const sat = provider === 'esri_sat';
  ctx.fillStyle = sat ? '#1c2329' : (isDark ? '#16181a' : '#f1f1ed');
  ctx.fillRect(px, py, size, size);
  ctx.strokeStyle = sat ? 'rgba(255,255,255,0.08)' : (isDark ? 'rgba(237,235,229,0.06)' : 'rgba(21,21,21,0.07)');
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= 4; i++) {
    const p = Math.round((size / 4) * i) + 0.5;
    ctx.moveTo(px + p, py);
    ctx.lineTo(px + p, py + size);
    ctx.moveTo(px, py + p);
    ctx.lineTo(px + size, py + p);
  }
  ctx.stroke();
  ctx.strokeStyle = sat ? 'rgba(255,255,255,0.16)' : (isDark ? 'rgba(237,235,229,0.13)' : 'rgba(21,21,21,0.14)');
  ctx.strokeRect(px + 0.5, py + 0.5, size - 1, size - 1);
}

function project(lat, lon, width, height) {
  const cx = lonToWorldX(M.lon, M.zoom);
  const cy = latToWorldY(M.lat, M.zoom);
  const px = lonToWorldX(lon, M.zoom);
  const py = latToWorldY(lat, M.zoom);
  return {
    x: width / 2 + (px - cx),
    y: height / 2 + (py - cy),
  };
}

function unproject(x, y, width, height) {
  const cx = lonToWorldX(M.lon, M.zoom);
  const cy = latToWorldY(M.lat, M.zoom);
  return {
    lat: Math.max(-85, Math.min(85, worldYToLat(cy + (y - height / 2), M.zoom))),
    lon: Math.max(-180, Math.min(180, worldXToLon(cx + (x - width / 2), M.zoom))),
  };
}

export function renderMapPanel(summary) {
  const devices = resolveDevices(summary);
  const placed = devices.filter(d => d.pos);
  const measuredCount = placed.filter(d => d.pos.sourceKind === 'MEASURED').length;
  const manualCount = placed.filter(d => d.pos.sourceKind === 'USER PROVIDED').length;
  const gnssBadge = measuredCount > 0
    ? `<span class="badge teal"><span class="dot"></span>${measuredCount} Fix GPS</span>`
    : manualCount > 0
      ? `<span class="badge amber">${manualCount} Pin Manual</span>`
      : `<span class="badge gray">Belum Fix GPS</span>`;
  const provMeta = MAP_PROVIDERS.find(p => p.id === M.provider) || MAP_PROVIDERS[0];

  return `<section class="card map-card" aria-label="Peta lokasi cluster">
    <div class="card-header">
      <div>
        <h2>Peta Lokasi Cluster (Node · UGV · UAV)</h2>
        <p>Posisi GPS terukur diprioritaskan; pin manual diberi label <code>USER PROVIDED</code>.</p>
      </div>
      <div class="map-header-actions">
        ${gnssBadge}
        <select id="map-provider" class="map-provider-select" aria-label="Pilih sumber peta">
          ${MAP_PROVIDERS.map(p => `<option value="${p.id}" ${M.provider === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
        </select>
        <button type="button" class="btn small" data-action="load-default-node-pins">Muat Pin Node</button>
        <button type="button" class="btn small" data-action="map-pin-modal">Atur Pin</button>
      </div>
    </div>
    <div class="map-layout">
      <div class="map-stage-wrap">
        <div id="sanchar-map-stage" class="map-stage" data-preserve-dom="true"></div>
      </div>
      <aside class="map-sidebar" id="sanchar-map-dock" aria-label="Daftar posisi perangkat"></aside>
    </div>
    <div class="card-foot">
      <span>Tiles: ${esc(provMeta.attr)}</span>
      <span>N1 SHM · N2 STABILITY · N3 VICTIM · UGV · UAV</span>
    </div>
  </section>`;
}

function deviceShortSubtitle(device) {
  if (device.kind === 'ugv') return 'UGV Gateway · SoftAP';
  if (device.kind === 'uav') {
    return (device.raw?.uav_platform === 'RASPI5' || device.raw?.uav_ack_count > 0)
      ? 'UAV Raspi 5 · SiK + FC GPS'
      : 'UAV Relay · SiK RX';
  }
  return ({1: 'Structural Health', 2: 'Slope Stability', 3: 'Acoustic / Victim'})[Number(device.id)] || 'WSN Sensor';
}

function buildInspector(device, primaryUgv) {
  if (!device) return '';
  const pos = device.pos;
  const dist = pos && primaryUgv?.pos && device.key !== primaryUgv.key
    ? haversineMeters(pos.lat, pos.lon, primaryUgv.pos.lat, primaryUgv.pos.lon)
    : device.distanceToUgvM;
  let dist3d = device.raw?.distance_3d_m;
  if (finite(dist)) {
    const uavAlt = Number(pos?.alt_m);
    const ugvAlt = Number(primaryUgv?.pos?.alt_m);
    const relAlt = Number(pos?.relative_alt_m ?? device.raw?.relative_alt_m);
    if (finite(pos?.alt_m) && finite(primaryUgv?.pos?.alt_m)) {
      dist3d = Math.hypot(dist, uavAlt - ugvAlt);
    } else if (finite(relAlt)) {
      dist3d = Math.hypot(dist, relAlt);
    }
  }
  const feats = formatMetricSummary(device.nodeState);
  const linkToneClass = device.linkState === 'CONNECTED' || device.linkState === 'AP HOST' ? 'teal' : device.linkState === 'DISCONNECTED' ? 'red' : 'gray';
  const sourceText = pos?.sourceKind === 'MEASURED' ? 'Fix GPS' : pos?.sourceKind === 'USER PROVIDED' ? 'Pin Manual' : 'Belum Fix';
  const sourceClass = pos?.sourceKind === 'MEASURED' ? 'is-gps' : pos?.sourceKind === 'USER PROVIDED' ? 'is-pin' : '';
  const rssiVal = finite(device.rssiDbm) ? `${fmt(device.rssiDbm, 0)} dBm` : (device.kind === 'uav' && finite(device.raw?.sik_rssi_dbm) ? `${fmt(device.raw.sik_rssi_dbm, 0)} dBm` : '');
  const ugvGpsText = device.raw?.gps_source && device.raw?.gps_detected
    ? `${device.raw.gps_source} · ${device.raw.gps_label || device.raw.gps_state}`
    : (device.raw?.gps_label || device.raw?.gps_state);
  return `<div class="map-inspector" id="map-inspector-${esc(device.key)}" role="dialog" aria-label="Detail ${esc(device.label)}">
    <div class="map-inspector-head">
      <div class="map-inspector-title">
        ${deviceLogo(device.kind, device.id, {size: 28, compact: true, status: device.status, manual: pos?.sourceKind === 'USER PROVIDED'})}
        <div>
          <strong>${esc(device.label)}</strong>
          <span>${esc(deviceShortSubtitle(device))}</span>
        </div>
      </div>
      <button class="icon-button map-inspector-close" data-map-inspect-close="true" aria-label="Tutup detail perangkat">&times;</button>
    </div>
    <div class="map-inspector-status">
      <div class="map-inspector-status-left">
        ${device.linkState ? `<span class="badge ${linkToneClass}"><span class="dot"></span>${esc(device.linkState)}</span>` : ''}
        <span class="map-inspector-src ${sourceClass}">${esc(sourceText)}</span>
      </div>
      ${rssiVal ? `<span class="map-inspector-rssi mono">${esc(rssiVal)}</span>` : ''}
    </div>
    <div class="map-inspector-rows">
      <div><span>Coords</span><code class="mono">${pos ? `${Number(pos.lat).toFixed(6)}, ${Number(pos.lon).toFixed(6)}` : 'NOT MEASURED'}</code></div>
      ${device.kind === 'ugv' && device.raw?.gps_state && device.raw.gps_state !== 'NOT_MEASURED' ? `<div><span>GPS</span><span>${esc(ugvGpsText)}</span></div>` : ''}
      ${device.kind === 'ugv' && finite(device.raw?.gps_rx_bytes) ? `<div><span>UART (${esc(device.raw.gps_baud || 9600)})</span><span class="mono">${fmt(device.raw.gps_rx_bytes, 0)} B · ${fmt(device.raw.gps_nmea_ok ?? 0, 0)} NMEA</span></div>` : ''}
      ${device.kind === 'uav' && (finite(device.raw?.sik_rssi_dbm) || finite(device.raw?.sik_ugv_rssi_dbm)) ? `<div><span>SiK RSSI</span><span class="mono">${finite(device.raw.sik_rssi_dbm) ? fmt(device.raw.sik_rssi_dbm, 1) : 'N/A'} / ${finite(device.raw.sik_ugv_rssi_dbm) ? fmt(device.raw.sik_ugv_rssi_dbm, 1) : 'N/A'} dBm</span></div>` : ''}
      ${device.kind === 'uav' && (finite(device.raw?.sik_noise_dbm) || finite(device.raw?.sik_snr_db)) ? `<div><span>Noise / SNR</span><span class="mono">${finite(device.raw.sik_noise_dbm) ? fmt(device.raw.sik_noise_dbm, 1) : 'N/A'} dBm / ${finite(device.raw.sik_snr_db) ? fmt(device.raw.sik_snr_db, 1) : 'N/A'} dB</span></div>` : ''}
      ${device.kind === 'uav' && finite(device.raw?.pdr_pct) ? `<div><span>SiK PDR / PLR</span><span class="mono">${fmt(device.raw.pdr_pct, 2)}% / ${fmt(device.raw.plr_pct, 2)}%</span></div>` : ''}
      ${device.kind === 'uav' && finite(device.raw?.throughput_bps) ? `<div><span>Throughput</span><span class="mono">${fmt(device.raw.throughput_bps, 1)} bit/s</span></div>` : ''}
      ${device.kind === 'uav' && finite(device.raw?.crc_errors) ? `<div><span>CRC Err</span><span class="mono">${fmt(device.raw.crc_errors, 0)}</span></div>` : ''}
      ${finite(pos?.alt_m) ? `<div><span>Altitude (MSL)</span><span class="mono">${fmt(pos.alt_m, 1)} m</span></div>` : ''}
      ${finite(pos?.relative_alt_m ?? device.raw?.relative_alt_m) ? `<div><span>Relative Alt (AGL)</span><span class="mono">${fmt(pos?.relative_alt_m ?? device.raw?.relative_alt_m, 1)} m</span></div>` : ''}
      ${finite(pos?.satellites_used) ? `<div><span>Sats / HDOP</span><span class="mono">${fmt(pos.satellites_used, 0)} sat · ${fmt(pos.hdop, 2)}</span></div>` : ''}
      ${finite(pos?.speed_m_s) ? `<div><span>Speed / Course</span><span class="mono">${fmt(pos.speed_m_s, 2)} m/s · ${fmt(pos.course_deg, 0)}°</span></div>` : ''}
      ${finite(dist) ? `<div><span>To ${esc(primaryUgv?.label || 'UGV')} (2D)</span><strong class="mono">${formatDistance(dist)}</strong></div>` : ''}
      ${finite(dist3d) ? `<div><span>Slant Range (3D)</span><strong class="mono">${formatDistance(dist3d)}</strong></div>` : ''}
      ${feats.map(([k, v]) => `<div><span>${esc(k)}</span><code class="mono">${esc(v)}</code></div>`).join('')}
      ${pos?.note && pos.note !== 'Dipilih dari peta' ? `<div><span>Note</span><span>${esc(pos.note)}</span></div>` : ''}
    </div>
    <div class="map-inspector-actions ${device.hasManualPin ? 'has-delete' : ''}">
      <button class="btn small" data-map-pick="${esc(device.key)}">${device.hasManualPin ? 'Move Pin' : 'Set Pin'}</button>
      <button class="btn small" data-action="map-pin-modal" data-pin-key="${esc(device.key)}">Edit</button>
      ${device.hasManualPin ? `<button class="icon-button map-inspector-del" data-map-pin-delete="${esc(device.key)}" title="Hapus pin ${esc(device.label)}" aria-label="Hapus pin ${esc(device.label)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18 M8 6V4h8v2 M6 6l1 14h10l1-14 M10 11v6 M14 11v6"/></svg></button>` : ''}
    </div>
  </div>`;
}

function renderDock(dock, devices, primaryUgv) {
  if (!dock) return;
  const pickBanner = M.pickTarget
    ? `<div class="map-pick-banner">
        <div><strong>Mode Tandai Peta aktif:</strong> Klik area pada peta untuk menempatkan <code>${esc(M.pickTarget)}</code> (berlabel USER PROVIDED).</div>
        <button class="btn small" data-map-pick-cancel="true">Batal</button>
      </div>`
    : '';
  patchHTML(dock, `${pickBanner}
    <div class="map-dock-head">
      <strong>Perangkat Cluster (${devices.filter(d => d.pos).length}/${devices.length} terpetakan)</strong>
      <button class="btn small subtle" data-map-fit="true">Pusatkan</button>
    </div>
    <div class="map-device-list">
      ${devices.map(d => {
        const dist = d.pos && primaryUgv?.pos && d.key !== primaryUgv.key
          ? haversineMeters(d.pos.lat, d.pos.lon, primaryUgv.pos.lat, primaryUgv.pos.lon)
          : d.distanceToUgvM;
        const active = M.selectedKey === d.key;
        return `<div class="map-device-row ${active ? 'is-selected' : ''}" id="map-dock-${esc(d.key)}">
          <button class="map-device-btn" data-map-focus="${esc(d.key)}">
            ${deviceLogo(d.kind, d.id, {size: 36, compact: true, status: d.status, manual: d.pos?.sourceKind === 'USER PROVIDED'})}
            <div class="map-device-info">
              <div class="map-device-title">${d.kind === 'node' ? `<span class="node-swatch n${d.id}" aria-hidden="true"></span>` : ''}<span>${esc(d.label)}</span></div>
              <div class="map-device-meta">
                ${d.pos
                  ? `<span class="mono">${Number(d.pos.lat).toFixed(5)}, ${Number(d.pos.lon).toFixed(5)}</span>${finite(dist) ? ` · ${formatDistance(dist)}` : ''}`
                  : `<span>${d.kind === 'ugv' && d.raw?.gps_label && d.raw.gps_state !== 'NOT_MEASURED' ? esc(d.raw.gps_source && d.raw.gps_detected ? `${d.raw.gps_source} · ${d.raw.gps_label}` : d.raw.gps_label) : (d.gnssPresent ? 'Searching GPS Fix' : 'GNSS NOT MEASURED')}</span>`}
              </div>
            </div>
            <span class="badge ${d.pos?.sourceKind === 'MEASURED' ? 'teal' : d.pos?.sourceKind === 'USER PROVIDED' ? 'amber' : 'gray'}">
              ${d.pos ? (d.pos.sourceKind === 'MEASURED' ? 'GPS' : 'PIN') : 'N/A'}
            </span>
          </button>
          <div class="map-row-actions">
            <button class="icon-button map-quick-pin" title="Tandai ${esc(d.label)} di peta" aria-label="Tandai ${esc(d.label)} di peta" data-map-pick="${esc(d.key)}">+</button>
            ${d.hasManualPin ? `<button class="icon-button map-quick-delete" title="Hapus pin ${esc(d.label)}" aria-label="Hapus pin ${esc(d.label)}" data-map-pin-delete="${esc(d.key)}">&times;</button>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>
    <div class="map-legend">
      <span><i class="leg-swatch solid"></i> Lintasan UGV</span>
      <span><i class="leg-swatch dashed-blue"></i> Lintasan UAV</span>
      <span><i class="leg-swatch link"></i> Tautan Node–UGV</span>
      <span><i class="leg-swatch pin"></i> Pin USER PROVIDED</span>
    </div>`);
}

function initStage(stage) {
  stage.innerHTML = `
    <canvas class="map-canvas" aria-hidden="true"></canvas>
    <svg class="map-vectors" aria-hidden="true"></svg>
    <div class="map-markers"></div>
    <div class="map-controls">
      <button class="icon-button" data-map-zoom="in" aria-label="Perbesar peta" title="Perbesar peta">+</button>
      <button class="icon-button" data-map-zoom="out" aria-label="Perkecil peta" title="Perkecil peta">&minus;</button>
      <button class="icon-button" data-map-fit="true" aria-label="Pusatkan ke perangkat" title="Pusatkan peta">&#8982;</button>
    </div>
    <div class="map-hud-bottom">
      <div class="map-scale"><span class="map-scale-bar"></span><span class="map-scale-label"></span></div>
      <div class="map-coords"></div>
    </div>
    <div class="map-empty-hint" hidden></div>
    <div class="map-inspector-slot"></div>
  `;

  let drag = null;
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button, select, input, .map-inspector, .map-controls')) return;
    if (M.pickTarget) return;
    drag = {x: e.clientX, y: e.clientY, startLat: M.lat, startLon: M.lon, moved: false};
    stage.setPointerCapture?.(e.pointerId);
    stage.classList.add('is-dragging');
  });

  stage.addEventListener('pointermove', e => {
    const rect = stage.getBoundingClientRect();
    const coordsEl = stage.querySelector('.map-coords');
    if (coordsEl && rect.width > 0) {
      const pt = unproject(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      coordsEl.textContent = `${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)} · z${M.zoom}`;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    const wx = lonToWorldX(drag.startLon, M.zoom) - dx;
    const wy = latToWorldY(drag.startLat, M.zoom) - dy;
    M.lon = Math.max(-180, Math.min(180, worldXToLon(wx, M.zoom)));
    M.lat = Math.max(-85, Math.min(85, worldYToLat(wy, M.zoom)));
    M.userMoved = true;
    M.redraw?.();
  });

  const endDrag = () => {
    if (!drag) return;
    drag = null;
    stage.classList.remove('is-dragging');
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  stage.addEventListener('click', e => {
    if (M.pickTarget && !e.target.closest('.map-controls, .map-inspector')) {
      const rect = stage.getBoundingClientRect();
      const pt = unproject(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      const targetKey = M.pickTarget;
      M.pickTarget = null;
      stage.classList.remove('is-picking');
      M.callbacks.onSavePin?.(targetKey, {lat: Number(pt.lat.toFixed(6)), lon: Number(pt.lon.toFixed(6)), note: 'Dipilih dari peta'});
      return;
    }
    const markerBtn = e.target.closest('[data-map-select]');
    if (markerBtn) {
      M.selectedKey = markerBtn.dataset.mapSelect === M.selectedKey ? null : markerBtn.dataset.mapSelect;
      M.redraw?.();
      return;
    }
    if (e.target.closest('[data-map-inspect-close]')) {
      M.selectedKey = null;
      M.redraw?.();
      return;
    }
    const zBtn = e.target.closest('[data-map-zoom]');
    if (zBtn) {
      M.zoom = zBtn.dataset.mapZoom === 'in' ? Math.min(MAX_ZOOM, M.zoom + 1) : Math.max(MIN_ZOOM, M.zoom - 1);
      M.userMoved = true;
      M.redraw?.();
      return;
    }
    if (e.target.closest('[data-map-fit]')) {
      const devices = resolveDevices(M.summary);
      fitToDevices(devices, stage.clientWidth, stage.clientHeight);
      M.userMoved = false;
      M.redraw?.();
    }
  });

  stage.addEventListener('wheel', e => {
    if (e.target.closest('.map-inspector')) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, M.zoom + delta));
    if (nextZoom === M.zoom) return;
    M.zoom = nextZoom;
    M.userMoved = true;
    M.redraw?.();
  }, {passive: false});

  stage.__sancharMapReady = true;
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => M.redraw?.());
    ro.observe(stage);
  }
}

export function mountMaps(summary, callbacks = {}) {
  M.summary = summary;
  M.callbacks = callbacks;
  const stage = document.getElementById('sanchar-map-stage');
  const dock = document.getElementById('sanchar-map-dock');
  if (!stage) return;

  const devices = resolveDevices(summary);
  const sid = summary?.session?.id || null;
  if (sid !== M.sessionId) {
    M.sessionId = sid;
    M.userMoved = false;
    M.selectedKey = null;
    M.renderedInspectorKey = null;
    M.pickTarget = null;
    M.offlineTilesSeen = false;
    fitToDevices(devices, stage.clientWidth || 720, stage.clientHeight || 400);
  } else if (!M.userMoved && !devices.some(d => d.pos)) {
    fitToDevices(devices, stage.clientWidth || 720, stage.clientHeight || 400);
  }

  if (!stage.__sancharMapReady) initStage(stage);

  M.redraw = () => {
    if (!document.body.contains(stage)) return;
    const isDark = document.documentElement.dataset.theme === 'dark';
    stage.dataset.provider = M.provider;
    stage.classList.toggle('is-picking', Boolean(M.pickTarget));
    const width = stage.clientWidth || 720;
    const height = stage.clientHeight || 390;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const canvas = stage.querySelector('.map-canvas');
    if (canvas) {
      const canvasKey = `${width}x${height}@${dpr}:${isDark ? 'd' : 'l'}:${M.provider}:${M.zoom}:${M.lat.toFixed(7)}:${M.lon.toFixed(7)}:${M.tileEpoch}`;
      if (canvas.__sancharKey !== canvasKey) {
        if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
        }
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.fillStyle = M.provider === 'esri_sat' ? '#1c2329' : (isDark ? '#16181a' : '#f1f1ed');
        ctx.fillRect(0, 0, width, height);

        const cx = lonToWorldX(M.lon, M.zoom);
        const cy = latToWorldY(M.lat, M.zoom);
        const topLeftX = cx - width / 2;
        const topLeftY = cy - height / 2;
        const startTx = Math.floor(topLeftX / TILE_SIZE);
        const endTx = Math.floor((topLeftX + width) / TILE_SIZE);
        const startTy = Math.floor(topLeftY / TILE_SIZE);
        const endTy = Math.floor((topLeftY + height) / TILE_SIZE);

        const provMeta = MAP_PROVIDERS.find(p => p.id === M.provider) || MAP_PROVIDERS[0];
        const fetchZ = Math.min(M.zoom, provMeta.maxNativeZoom || 19);
        const overScale = Math.pow(2, M.zoom - fetchZ);

        for (let ty = startTy; ty <= endTy; ty++) {
          for (let tx = startTx; tx <= endTx; tx++) {
            const px = Math.floor(tx * TILE_SIZE - topLeftX);
            const py = Math.floor(ty * TILE_SIZE - topLeftY);
            if (M.provider === 'offline_grid') {
              drawGridTile(ctx, px, py, TILE_SIZE, M.provider);
              continue;
            }
            if (overScale === 1) {
              const tile = fetchTile(M.provider, M.zoom, tx, ty, () => M.redraw?.());
              if (tile.state === 'ready' && tile.img) {
                ctx.drawImage(tile.img, px, py, TILE_SIZE, TILE_SIZE);
              } else {
                drawGridTile(ctx, px, py, TILE_SIZE, M.provider);
              }
            } else {
              const ntx = Math.floor(tx / overScale);
              const nty = Math.floor(ty / overScale);
              const tile = fetchTile(M.provider, fetchZ, ntx, nty, () => M.redraw?.());
              if (tile.state === 'ready' && tile.img) {
                const subTx = tx - ntx * overScale;
                const subTy = ty - nty * overScale;
                const srcW = tile.img.width / overScale;
                const srcH = tile.img.height / overScale;
                ctx.imageSmoothingEnabled = true;
                ctx.drawImage(tile.img, subTx * srcW, subTy * srcH, srcW, srcH, px, py, TILE_SIZE, TILE_SIZE);
              } else {
                drawGridTile(ctx, px, py, TILE_SIZE, M.provider);
              }
            }
          }
        }
        ctx.restore();
        canvas.__sancharKey = canvasKey;
      }
    }

    const activeDevices = resolveDevices(M.summary);
    const primaryUgv = activeDevices.find(d => d.kind === 'ugv' && d.pos) || activeDevices.find(d => d.kind === 'ugv');
    const primaryUav = activeDevices.find(d => d.kind === 'uav' && d.pos);

    // Draw SVG vector overlays (trajectories + Haversine links).
    const svg = stage.querySelector('.map-vectors');
    if (svg) {
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      let paths = '';
      const trajUgv = isDark ? '#c4f542' : '#151515';
      const trajUav = isDark ? '#8bb9eb' : '#245885';
      const okColor = isDark ? '#83d6ab' : '#146342';
      const warnColor = isDark ? '#f4c46c' : '#85500a';
      const errColor = isDark ? '#ff9499' : '#a52a32';
      const mutedColor = isDark ? '#747e89' : '#6b7480';
      const pillBg = isDark ? 'rgba(21,21,21,0.94)' : 'rgba(255,255,255,0.95)';
      const pillStroke = isDark ? '#3a3f46' : '#d5d8dc';
      const pillInk = isDark ? '#edebe5' : '#151515';

      for (const dev of activeDevices) {
        if (!dev.trajectory || dev.trajectory.length < 2) continue;
        const pts = dev.trajectory.map(pt => project(pt[1], pt[2], width, height));
        const dAttr = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        const stroke = dev.kind === 'ugv' ? trajUgv : trajUav;
        paths += `<path d="${dAttr}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" ${dev.kind === 'uav' ? 'stroke-dasharray="6 5"' : ''} opacity="0.9"/>`;
      }
      if (primaryUgv?.pos) {
        const placedBoxes = activeDevices
          .filter(d => d.pos)
          .map(d => {
            const pt = project(d.pos.lat, d.pos.lon, width, height);
            return [pt.x - 56, pt.y - 34, pt.x + 56, pt.y + 38];
          });
        const overlaps = (box) => placedBoxes.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]));
        const up = project(primaryUgv.pos.lat, primaryUgv.pos.lon, width, height);
        for (const dev of activeDevices) {
          if (!dev.pos || dev.key === primaryUgv.key) continue;
          const dp = project(dev.pos.lat, dev.pos.lon, width, height);
          const uavLinkColors = {CONNECTED: okColor, DEGRADED: warnColor, DISCONNECTED: errColor, TX_ONLY: trajUav};
          const color = dev.kind === 'uav'
            ? (uavLinkColors[dev.linkState] || mutedColor)
            : dev.linkState === 'CONNECTED' ? (dev.status === 'stale' ? warnColor : okColor) : mutedColor;
          const dashed = dev.linkState !== 'CONNECTED' ? 'stroke-dasharray="5 4"' : '';
          paths += `<line x1="${up.x.toFixed(1)}" y1="${up.y.toFixed(1)}" x2="${dp.x.toFixed(1)}" y2="${dp.y.toFixed(1)}" stroke="${color}" stroke-width="2" ${dashed} opacity="0.88"/>`;
          const dist = haversineMeters(primaryUgv.pos.lat, primaryUgv.pos.lon, dev.pos.lat, dev.pos.lon);
          const edgeLen = Math.hypot(dp.x - up.x, dp.y - up.y);
          if (finite(dist) && edgeLen >= 96) {
            const mx = (up.x + dp.x) / 2, my = (up.y + dp.y) / 2;
            const nx = -(dp.y - up.y) / edgeLen, ny = (dp.x - up.x) / edgeLen;
            const rssiBit = finite(dev.raw?.sik_rssi_dbm) ? ` · ${fmt(dev.raw.sik_rssi_dbm, 0)} dBm` : '';
            const sikLabel = dev.kind === 'uav'
              ? ` · SiK ${dev.linkState}${finite(dev.raw?.pdr_pct) ? ` (${fmt(dev.raw.pdr_pct, 1)}%)` : ''}${rssiBit}`
              : (finite(dev.rssiDbm) ? ` · ${fmt(dev.rssiDbm, 0)} dBm` : '');
            const txt = formatDistance(dist) + sikLabel;
            const pillW = Math.max(54, Math.round(txt.length * 6.2 + 16));
            const candidates = [[mx, my], [mx + nx * 18, my + ny * 18], [mx - nx * 18, my - ny * 18]];
            const chosen = candidates.find(([cx, cy]) => {
              const box = [cx - pillW / 2, cy - 11, cx + pillW / 2, cy + 11];
              return box[0] >= 4 && box[2] <= width - 4 && box[1] >= 4 && box[3] <= height - 4 && !overlaps(box);
            });
            if (chosen) {
              const [cx, cy] = chosen;
              placedBoxes.push([cx - pillW / 2, cy - 11, cx + pillW / 2, cy + 11]);
              paths += `<g transform="translate(${cx.toFixed(1)},${cy.toFixed(1)})"><rect x="${(-pillW / 2).toFixed(1)}" y="-10" width="${pillW}" height="19" rx="6" fill="${pillBg}" stroke="${pillStroke}"/><text text-anchor="middle" y="3" font-size="10" font-weight="600" fill="${pillInk}">${esc(txt)}</text></g>`;
            }
          }
        }
      }
      if (primaryUav?.pos && !primaryUgv?.pos) {
        const ap = project(primaryUav.pos.lat, primaryUav.pos.lon, width, height);
        paths += `<circle cx="${ap.x.toFixed(1)}" cy="${ap.y.toFixed(1)}" r="26" fill="rgba(36,88,133,0.1)" stroke="${trajUav}" stroke-dasharray="4 4"/>`;
      }
      svg.innerHTML = paths;
    }

    // Draw interactive device markers in-place to avoid destroying click/hover state during live updates.
    const markersLayer = stage.querySelector('.map-markers');
    if (markersLayer) {
      patchHTML(markersLayer, activeDevices.filter(d => d.pos).map(d => {
        const pt = project(d.pos.lat, d.pos.lon, width, height);
        const manual = d.pos.sourceKind === 'USER PROVIDED';
        const selected = M.selectedKey === d.key;
        const shortName = d.kind === 'node' ? `${deviceMeta('node', d.id).code} ${deviceMeta('node', d.id).name}` : d.label;
        return `<button id="map-marker-${esc(d.key)}" class="map-marker ${selected ? 'is-selected' : ''} ${manual ? 'is-manual' : ''}" data-map-select="${esc(d.key)}" style="left:${pt.x.toFixed(1)}px;top:${pt.y.toFixed(1)}px" aria-label="${esc(d.label)}: ${esc(d.pos.sourceLabel)}">
          ${deviceLogo(d.kind, d.id, {size: 40, compact: true, headingDeg: d.pos.course_deg, status: d.status, manual})}
          <span class="map-marker-tag">${esc(shortName)}${manual ? ' · PIN' : ''}</span>
        </button>`;
      }).join(''));
    }

    // Update scale bar, coordinates, and empty GNSS hint.
    const scale = scaleInfo(M.lat, M.zoom);
    const bar = stage.querySelector('.map-scale-bar');
    const barLabel = stage.querySelector('.map-scale-label');
    if (bar && barLabel) {
      bar.style.width = `${scale.px}px`;
      barLabel.textContent = scale.label;
    }
    const coordsEl = stage.querySelector('.map-coords');
    if (coordsEl && !coordsEl.textContent) {
      coordsEl.textContent = `${M.lat.toFixed(5)}, ${M.lon.toFixed(5)} · z${M.zoom}`;
    }

    const hintEl = stage.querySelector('.map-empty-hint');
    if (hintEl) {
      const anyPlaced = activeDevices.some(d => d.pos);
      if (!anyPlaced && !M.pickTarget) {
        hintEl.hidden = false;
        hintEl.innerHTML = `<strong>Belum ada fix GPS/GNSS pada sesi ini (NOT MEASURED)</strong><span>Hubungkan modul GPS ke Node/UGV/UAV di rilis mendatang, atau klik tombol <b>+</b> di daftar perangkat untuk menandai posisi referensi manual (<code>USER PROVIDED</code>).</span>`;
      } else {
        hintEl.hidden = true;
      }
    }

    const slot = stage.querySelector('.map-inspector-slot');
    if (slot) {
      const sel = activeDevices.find(d => d.key === M.selectedKey);
      if (!sel) {
        if (M.renderedInspectorKey !== null || slot.childNodes.length) {
          slot.innerHTML = '';
          M.renderedInspectorKey = null;
        }
      } else {
        const html = buildInspector(sel, primaryUgv);
        if (M.renderedInspectorKey !== sel.key || !slot.querySelector('.map-inspector')) {
          slot.innerHTML = html;
          M.renderedInspectorKey = sel.key;
        } else {
          patchHTML(slot, html);
        }
      }
    }

    renderDock(dock, activeDevices, primaryUgv);
  };

  M.redraw();
}

export function setMapProvider(providerId) {
  if (MAP_PROVIDERS.some(p => p.id === providerId)) {
    M.provider = providerId;
    M.offlineTilesSeen = false;
    M.redraw?.();
  }
}

export function focusMapDevice(key) {
  const devices = resolveDevices(M.summary);
  const dev = devices.find(d => d.key === key);
  if (!dev) return;
  M.selectedKey = key;
  if (dev.pos) {
    M.lat = Number(dev.pos.lat);
    M.lon = Number(dev.pos.lon);
    M.zoom = Math.max(M.zoom, 19);
    M.userMoved = true;
  }
  M.redraw?.();
}

export function fitMapToSession() {
  const stage = document.getElementById('sanchar-map-stage');
  if (!stage || !M.summary) return;
  fitToDevices(resolveDevices(M.summary), stage.clientWidth || 720, stage.clientHeight || 390);
  M.userMoved = false;
  M.redraw?.();
}

export function startPickOnMap(key) {
  M.pickTarget = key;
  M.redraw?.();
}

export function cancelPickOnMap() {
  M.pickTarget = null;
  M.redraw?.();
}

export function buildPinModalHtml(summary, focusKey = null, savedPins = null) {
  const devices = resolveDevices(summary);
  const pins = summary?.spatial?.manual_pins || {};
  const defaultPins = savedPins?.default_pins || {};
  const presets = savedPins?.presets || {};
  const recentSessions = savedPins?.recent_sessions || [];
  const autoApply = savedPins?.auto_apply_nodes !== false;
  const defaultNodeCount = Object.keys(defaultPins).filter(k => k.startsWith('node_')).length;
  const presetEntries = Object.entries(presets);
  const sourceOptions = [
    `<option value="default">${defaultNodeCount ? `Pin Node Default Tersimpan (${defaultNodeCount} node)` : 'Pin Node Default Tersimpan (kosong)'}</option>`,
    presetEntries.length
      ? `<optgroup label="Preset Lokasi Tersimpan">${presetEntries.map(([pname, pval]) => `<option value="preset:${esc(pname)}">${esc(pname)} (${Object.keys(pval?.pins || {}).length} pin)</option>`).join('')}</optgroup>`
      : '',
    recentSessions.length
      ? `<optgroup label="Salin dari Sesi Sebelumnya">${recentSessions.map(s => `<option value="session:${esc(s.id)}">${esc(s.name)} (${fmt(s.node_pin_count, 0)} node / ${fmt(s.total_pin_count, 0)} pin)</option>`).join('')}</optgroup>`
      : '',
  ].join('');
  return `<p>Atur koordinat referensi lapangan (WGS84 desimal) sebelum modul GPS fisik terpasang. Pin <strong>Node 1–3</strong> otomatis disinkronkan ke memori aplikasi agar langsung tersedia saat sesi pengujian baru dimulai, dan tetap diberi label eksplisit <strong>USER PROVIDED</strong>.</p>
    <div class="pin-reuse-bar">
      <label class="pin-auto-toggle">
        <input type="checkbox" id="pin-auto-apply-nodes" ${autoApply ? 'checked' : ''}>
        <span>Otomatis muat pin Node (1–3) tersimpan saat sesi live baru dimulai</span>
      </label>
      <div class="pin-reuse-controls">
        <select id="pin-reuse-source" aria-label="Pilih sumber pin tersimpan">${sourceOptions}</select>
        <button type="button" class="btn small primary" data-pin-reuse="nodes">Muat Node Saja</button>
        <button type="button" class="btn small" data-pin-reuse="all">Muat Semua Pin</button>
        <input type="text" id="pin-preset-name" maxlength="60" placeholder="Nama preset baru..." aria-label="Nama preset lokasi baru">
        <button type="button" class="btn small" data-action="save-pin-preset">Simpan Preset</button>
        <button type="button" class="btn small danger" id="btn-delete-pin-preset" data-action="delete-pin-preset" disabled>Hapus Preset</button>
      </div>
    </div>
    <div class="pin-presets">
      <button type="button" class="btn small" data-pin-preset="campus">Contoh Cluster (Bandung)</button>
      <button type="button" class="btn small danger" data-pin-preset="clear">Hapus Semua Pin</button>
    </div>
    <div class="pin-form-grid">
      ${devices.map(d => {
        const cur = pins[d.key] || {};
        return `<div class="pin-form-row ${focusKey === d.key ? 'is-focused' : ''}" data-pin-row="${esc(d.key)}">
          <div class="pin-form-head">
            <div class="pin-form-title">
              ${deviceLogo(d.kind, d.id, {size: 30, compact: true, status: d.status})}
              <div><strong>${esc(d.label)}</strong><span>${d.pos?.sourceKind === 'MEASURED' ? 'GPS aktif (override opsional)' : 'Belum ada fix GPS'}</span></div>
            </div>
            <button type="button" class="btn small subtle pin-row-clear" data-pin-clear-row="${esc(d.key)}" aria-label="Hapus pin ${esc(d.label)}">Hapus pin</button>
          </div>
          <div class="pin-form-inputs">
            <label for="pin-lat-${esc(d.key)}">Latitude<input id="pin-lat-${esc(d.key)}" name="pin-lat-${esc(d.key)}" type="number" step="0.000001" min="-90" max="90" data-pin-lat="${esc(d.key)}" placeholder="-6.914744" value="${cur.lat ?? ''}"></label>
            <label for="pin-lon-${esc(d.key)}">Longitude<input id="pin-lon-${esc(d.key)}" name="pin-lon-${esc(d.key)}" type="number" step="0.000001" min="-180" max="180" data-pin-lon="${esc(d.key)}" placeholder="107.609810" value="${cur.lon ?? ''}"></label>
            <label for="pin-note-${esc(d.key)}">Catatan<input id="pin-note-${esc(d.key)}" name="pin-note-${esc(d.key)}" type="text" maxlength="120" data-pin-note="${esc(d.key)}" placeholder="Contoh: Pos dekat gerbang" value="${esc(cur.note || '')}"></label>
          </div>
        </div>`;
      }).join('')}
    </div>`;
}
