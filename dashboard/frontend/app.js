import {patchHTML, continuous} from './ui.js';
import {registerChart, installChartInteractions, seriesHidden, computeNiceTicks, computeCorrelation} from './charts.js';
import {openPublicationModal, prefetchExportCapabilities, formatCorrSummary} from './publication.js';
import {deviceLogo, sancharLogoSvg} from './icons.js';
import {renderMapPanel, mountMaps, setMapProvider, focusMapDevice, fitMapToSession, startPickOnMap, cancelPickOnMap, buildPinModalHtml} from './map.js';
const $ = (query, root = document) => root.querySelector(query);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const num = (value, precision = 0) => finite(value) ? new Intl.NumberFormat('id-ID', {maximumFractionDigits:precision}).format(value) : 'N/A';
const fmtUnit = (value, precision = 0, unit = '') => finite(value) ? `${num(value, precision)}${unit ? ' ' + unit : ''}` : 'N/A';
const fmtPct = (value, precision = 2) => finite(value) ? `${num(value, precision)}%` : 'N/A';
const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Intl.DateTimeFormat('id-ID', {dateStyle:'medium', timeStyle:'medium', timeZone:'Asia/Jakarta'}).format(new Date(value)) + ' WIB' : 'Belum ada waktu pengambilan';
const shortTime = seconds => finite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2,'0')}` : '—';
const duration = seconds => finite(seconds) ? (seconds >= 60 ? `${Math.floor(seconds / 60)} mnt ${Math.round(seconds % 60)} dtk` : `${num(seconds,1)} dtk`) : 'N/A';
const THEME_KEY = 'sanchar-theme';
const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollBehavior = () => prefersReducedMotion() ? 'auto' : 'smooth';
function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#0d0e0d' : '#f6f5f0');
  return next;
}
const NODE = {1:{name:'SHM',color:'#186346',darkColor:'#8fd1a9',bg:'#eef6f2'},2:{name:'STABILITY',color:'#295880',darkColor:'#9bb8e8',bg:'#eff4fa'},3:{name:'VICTIM',color:'#8c5610',darkColor:'#e2c98f',bg:'#f9f5eb'}};
const ZONES = ['NO_NODE','NODE1_ONLY','NODE2_ONLY','NODE1_NODE2','NODE3_ONLY','NODE1_NODE3','NODE2_NODE3','ALL_NODES'];
const stateLabels = {completed:'Selesai',recording:'Merekam',waiting:'Menunggu perangkat',reconnecting:'Koneksi terputus',interrupted:'Terhenti',failed:'Gagal',stopping:'Menghentikan',draining:'Menyelesaikan indeks'};
const linkTone = state => ({CONNECTED:'teal',AVAILABLE:'teal',BOTH:'teal',UAV_RX:'teal',TX_SENT:'teal',ACCEPTED:'teal',UGV_RF_ATI7:'teal','3D':'teal','2D':'teal',DGPS:'teal',GPS_FIX:'teal',MATCH:'teal',DEGRADED:'amber',STALE:'amber',TX_ONLY:'amber',UGV_TX:'amber',OUT_OF_ORDER:'amber',NO_FIX:'amber',REVIEW_DIFFERENCE:'amber',DISCONNECTED:'red',CRC_ERROR:'red',FRAMING_ERROR:'red',FRAME_OVERFLOW:'red'})[state] || 'gray';
const hwTone = state => ({CONNECTED:'teal',FIX:'teal',SEARCHING:'amber',SCANNING:'amber',UART_INVALID:'amber',ERROR:'amber',NOT_DETECTED:'red'})[state] || 'gray';
function fmtBitrate(bps) {
  if (!finite(bps)) return {val:'N/A', unit:''};
  return Number(bps) >= 1000 ? {val:num(Number(bps)/1000, 2), unit:'kbps'} : {val:num(bps, 1), unit:'bit/s'};
}
function fmtBitrateText(bps) {
  const b = fmtBitrate(bps);
  return b.unit ? `${b.val} ${b.unit}` : 'N/A';
}
const ICONS = {
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  live:'M3 12h4l3-8 4 16 3-8h4',sessions:'M3 7h18v13H3z M7 3v4 M17 3v4 M3 11h18',
  connectivity:'M12 8V3 M5 16v-4h14v4 M12 12v4 M2 17h6v5H2z M9 17h6v5H9z M16 17h6v5h-6z M9 3h6v5H9z',
  qos:'M4 20V10 M10 20V4 M16 20v-8 M22 20H2',telemetry:'M3 3h18v14H3z M8 21h8 M12 17v4 M6 10h3l2-4 3 8 2-4h2',
  latest:'M3 6l9-4 9 4-9 4-9-4z M3 12l9 4 9-4 M3 18l9 4 9-4',events:'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5',
  data:'M3 3h18v18H3z M3 9h18 M15 3v18 M3 15h18 M9 3v18',compare:'M4 7h16 M16 3l4 4-4 4 M20 17H4 M8 13l-4 4 4 4',
  methodology:'M4 3h6c2 0 2 2 2 2s0-2 2-2h6v17h-6c-2 0-2 2-2 2s0-2-2-2H4z M12 5v17',
  plus:'M12 5v14 M5 12h14',upload:'M12 16V3 M7 8l5-5 5 5 M3 15v6h18v-6',download:'M12 3v13 M7 11l5 5 5-5 M3 16v5h18v-5',
  arrow:'M5 12h14 M14 7l5 5-5 5',chevron:'M9 5l7 7-7 7',close:'M6 6l12 12 M18 6L6 18',menu:'M4 6h16 M4 12h16 M4 18h16',
  refresh:'M20 7v5h-5 M4 17v-5h5 M19 9a7 7 0 0 0-12-4L4 8 M5 15a7 7 0 0 0 12 4l3-3',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  packet:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10',node:'M8 8h8v8H8z M9 2v6 M15 2v6 M9 16v6 M15 16v6 M2 9h6 M2 15h6 M16 9h6 M16 15h6',
  shield:'M12 2l9 4v6c0 6-9 10-9 10S3 18 3 12V6z M8 12l3 3 5-6',info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 11v6 M12 7v1',
  check:'M5 12l4 4L19 6',warning:'M12 3L2 21h20L12 3z M12 9v5 M12 17v1',signal:'M4 20v-3 M9 20v-7 M14 20V9 M19 20V4',
  storage:'M5 3h11l4 4v14H4V3z M8 3v7h8V3 M8 21v-7h8v7',play:'M7 3l14 9-14 9V3z',stop:'M5 5h14v14H5z',
  folder:'M3 5h7l2 3h9v12H3V5z',file:'M5 2h9l5 5v15H5z M14 2v6h5 M9 12h6 M9 16h6',search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
  edit:'M15 4l5 5 M4 20l4-1L21 6l-5-5L3 14l1 6z',link:'M9 15l6-6 M7 17l-2 2a4 4 0 0 1-5-5l5-5a4 4 0 0 1 5 0 M17 7l2-2a4 4 0 0 1 5 5l-5 5a4 4 0 0 1-5 0',
  trash:'M3 6h18 M8 6V4h8v2 M6 6l1 14h10l1-14 M10 11v6 M14 11v6',
  sliders:'M4 7h16 M4 17h16 M9 4v6 M15 14v6',
  map:'M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z M12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  bluetooth:'M7 7l10 10-5 4V3l5 4L7 17',
  sun:'M12 3v2 M12 19v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M3 12h2 M19 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4 M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon:'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
};
function icon(name, className='') { return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ICONS.info}"/></svg>`; }
function button(label, action, ico, type='') { return `<button class="btn ${type}" data-action="${action}">${ico?icon(ico):''}<span>${label}</span></button>`; }
function badge(label, color='gray', dot=false) { return `<span class="badge ${color}">${dot?'<span class="dot"></span>':''}${esc(label)}</span>`; }
function sessionLabel(session) {
  return [session.name, date(session.captured_at || session.created_at), session.metadata?.device_role || 'UART N/A'].map(esc).join(' · ');
}
function compactSessionLabel(session) {
  const cleanName = String(session.name || 'Pengujian').replace(/^Pengujian\s+UGV\/UAV\s*[·\-:]\s*/i, '');
  const role = session.metadata?.device_role;
  const prefix = role && !cleanName.toUpperCase().startsWith(role.toUpperCase()) ? `${role} · ` : '';
  const recs = finite(session.record_count) ? ` (${num(session.record_count)} rec)` : '';
  return esc(`${prefix}${cleanName}${recs}`);
}
function sessionBadge(session) { return badge(stateLabels[session.status] || session.status, session.status==='recording'?'teal':(['failed','interrupted','reconnecting'].includes(session.status)?'amber':'gray'), session.status==='recording'); }
const views = [
  ['Pantau',[['overview','Ringkasan'],['connectivity','Konektivitas & Zona'],['qos','Kualitas Jaringan'],['telemetry','Telemetry Node'],['latest','Latest-State Buffer']]],
  ['Sesi',[['sessions','Riwayat Pengujian'],['compare','Bandingkan Sesi']]],
  ['Inspeksi',[['events','Events & Storage'],['data','Data Explorer']]],
  ['Referensi',[['methodology','Referensi & Glosarium']]],
];
const PRIMARY_NAV = [
  ['overview', 'Ringkasan'],
  ['connectivity', 'Konektivitas & Zona'],
  ['qos', 'Kualitas Jaringan'],
  ['telemetry', 'Telemetry Node'],
  ['latest', 'Latest-State Buffer'],
];
const SECONDARY_NAV = [
  ['sessions', 'Riwayat'],
  ['compare', 'Bandingkan'],
  ['events', 'Events & SD'],
  ['data', 'Data Explorer'],
  ['methodology', 'Referensi'],
];
const titles = Object.fromEntries(views.flatMap(([,items])=>items));
const initial = new URLSearchParams(location.hash.split('?')[1] || '');
const S = {
  view:titles[location.hash.slice(1).split('?')[0]]?location.hash.slice(1).split('?')[0]:'overview',
  id:initial.get('session'),filters:Object.fromEntries([...initial].filter(([k])=>k!=='session')),
  sessions:[],summary:null,wifiRssiPdrCorpus:null,rssiPdrScope:'corpus',live:{active:false},ports:[],bleDevices:[],bleScanning:false,transport:'serial',loading:true,error:null,offset:0,records:[],total:0,
  recordType:'',search:'',docSearch:'',nodeTab:1,compareIds:[],comparisons:[],comparisonError:'',form:{port:'',blePort:'',name:'',duration:''},job:null,
  theme:applyTheme(localStorage.getItem(THEME_KEY)),mpOptionsOpen:false,disconnectArmed:false,portsRefreshing:false,connectError:'',activeDocId:'doc-concepts',savedPins:null,
};
S.filterDraft={from:S.filters.from||'',to:S.filters.to||''};
const seriesStroke = (nodeId) => S.theme==='dark' ? (NODE[nodeId]?.darkColor || '#8fd1a9') : (NODE[nodeId]?.color || '#186346');
const sikStroke = (role) => {
  if (S.theme==='dark') return ({ugv:'#c4f542',uav:'#9bb8e8',noise:'#e2c98f',iat:'#9bb8e8'})[role] || '#8fd1a9';
  return ({ugv:'#186346',uav:'#295880',noise:'#8c5610',iat:'#295880'})[role] || '#186346';
};
let refreshTimer, toastTimer, jobTimer, disconnectArmTimer, chartDrag=null, refreshPromise=null, refreshPending=false, sessionsPending=false, lastAnalysisAt=0;
const selectionKey=()=>JSON.stringify([S.id,S.filters]);
const recordsKey=()=>JSON.stringify([selectionKey(),S.view,S.offset,S.recordType,S.search]);
function resetFilters() {S.filters={};S.filterDraft={from:'',to:''};}

async function api(path, options={}) {
  const result=await fetch(path,{...options,headers:{...(options.body && typeof options.body==='string'?{'Content-Type':'application/json'}:{}),...options.headers}});
  const raw=await result.text();
  let content=null;
  if (raw) {
    try { content=JSON.parse(raw); }
    catch {
      if (result.status===404 && path==='/api/live/command') {
        throw new Error('Endpoint /api/live/command belum aktif — restart python dashboard/run_dashboard.py.');
      }
      throw new Error(`Respons server bukan JSON valid (HTTP ${result.status}). Pastikan run_dashboard.py versi terbaru aktif.`);
    }
  }
  if (!result.ok) {
    if (result.status===404 && path==='/api/live/command') {
      throw new Error('Endpoint /api/live/command belum aktif — restart python dashboard/run_dashboard.py.');
    }
    throw new Error(content?.error || `Permintaan gagal (${result.status})`);
  }
  return content ?? {};
}
const params = extra => new URLSearchParams({...S.filters,...extra}).toString();
function syncUrl() { history.replaceState(null,'',`#${S.view}?${new URLSearchParams({...S.filters,...(S.id?{session:S.id}:{})})}`); }
function toast(message) { $('#toast').textContent=message; $('#toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').hidden=true,6000); }
const isMobileNav = () => matchMedia('(max-width:767px)').matches;
function updateNavigation() {
  const mobile=isMobileNav(),open=mobile&&$('#sidebar').classList.contains('open');
  $('#sidebar').hidden=!mobile;
  $('#sidebar').inert=mobile&&!open;
  $('.workspace').inert=open;
  $('#sidebar-scrim').hidden=!open;
  $('[data-action=menu]')?.setAttribute('aria-expanded',String(open));
}
matchMedia('(max-width:767px)').addEventListener('change',()=>{
  $('#sidebar').classList.remove('open');
  renderSidebar();
  renderHeader();
  updateNavigation();
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Tab'||!$('#sidebar').classList.contains('open'))return;
  const items=[...$('#sidebar').querySelectorAll('button:not(:disabled),a[href]')];
  const first=items[0],last=items.at(-1);
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
});
function renderSidebar() {
  const sb=$('#sidebar');
  if(!isMobileNav()){
    sb.classList.remove('open');
    sb.hidden=true;
    sb.inert=false;
    patchHTML(sb,'');
    return;
  }
  sb.hidden=false;
  patchHTML(sb,`<div class="drawer-head"><div class="brand"><div class="brand-mark">${sancharLogoSvg('brand-svg')}</div><div class="brand-text"><span class="brand-name">SANCHAR</span><span class="brand-caption">Wireless Response Network</span></div></div><button type="button" class="icon-button" data-action="drawer-close" aria-label="Tutup navigasi">${icon('close')}</button></div><nav class="sidebar-nav" aria-label="Halaman dashboard">${views.map(([group,items],i)=>`<div class="${i===3?'sidebar-bottom':''}"><div class="nav-section"><div class="nav-label">${group}</div>${items.map(([id,label])=>`<button class="nav-item ${S.view===id?'active':''}" data-view="${id}" title="${label}" ${S.view===id?'aria-current="page"':''}><span>${label}</span>${id==='overview'&&S.live.active?'<span class="dot nav-dot live-pulse"></span>':''}</button>`).join('')}</div></div>`).join('')}</nav><div class="local-note"><div><strong>Workspace lokal</strong>Penyimpanan &amp; analisis di perangkat ini</div></div>`);
}
function renderMpPopover() {
  const pop = $('#mp-options-popover');
  if (!pop) return;
  const isBle = (S.live.active ? (S.live.transport || 'serial') : S.transport) === 'ble';
  const popHint = isBle
    ? 'Terhubung nirkabel langsung ke UGV (<code>SANCHAR-UGV-01</code>) via BLE Nordic UART Service tanpa mengganggu Wi-Fi laptop maupun SoftAP.'
    : 'Otomatis mengenali UGV (ESP32-S3) atau UAV-01 (SiK RX) pada <code>115200</code> baud.';
  patchHTML(pop, `<div class="mp-pop-head"><strong>Pengaturan sesi ${isBle?'BLE':'serial'}</strong><button type="button" class="icon-button mp-pop-close" data-action="mp-options-close" aria-label="Tutup pengaturan cepat">${icon('close')}</button></div><div class="mp-pop-body"><label>Nama pengujian<input id="capture-name" form="capture-form" placeholder="Contoh: Uji jarak SiK 100m" value="${esc(S.form.name)}" maxlength="120"></label><label>Durasi (detik, opsional)<input id="capture-duration" form="capture-form" type="number" min="1" max="604800" placeholder="Sampai dihentikan" value="${esc(S.form.duration)}"></label><p class="mp-pop-hint">${popHint}</p></div><div class="mp-pop-foot"><button type="button" class="btn small subtle" data-action="mp-options-reset">Reset</button><button type="button" class="btn small primary" data-action="mp-options-close">Selesai</button></div>`);
  pop.hidden = !S.mpOptionsOpen || Boolean(S.live.active);
  if (!pop.hidden) {
    const trigger = $('[data-action="mp-options"]');
    if (trigger) {
      const r = trigger.getBoundingClientRect();
      const w = Math.min(310, innerWidth - 24);
      const left = Math.max(12, Math.min(r.left, innerWidth - w - 12));
      pop.style.width = `${w}px`;
      pop.style.top = `${Math.round(r.bottom + 8)}px`;
      pop.style.left = `${Math.round(left)}px`;
    }
  }
}
function syncNavIndicator() {
  const bar = $('.topnav-bar');
  const indicator = bar?.querySelector('.topnav-indicator');
  const activeItem = bar?.querySelector('.topnav-item.active');
  if (!bar || !indicator || !activeItem) return;
  const barRect = bar.getBoundingClientRect();
  const itemRect = activeItem.getBoundingClientRect();
  const left = itemRect.left - barRect.left + bar.scrollLeft;
  indicator.style.transform = `translate3d(${left.toFixed(1)}px, 0, 0) scaleX(${Math.max(1, itemRect.width).toFixed(1)})`;
  indicator.classList.add('is-ready');
  bar.classList.add('has-indicator');
}
window.addEventListener('resize', () => requestAnimationFrame(syncNavIndicator));
function renderHeader() {
  const active = Boolean(S.live.active);
  const mobile = isMobileNav();
  const hasDraft = Boolean(S.form.name || S.form.duration);
  const displayTransport = active ? (S.live.transport || 'serial') : S.transport;
  const displayBle = displayTransport === 'ble';
  const statusEl = active
    ? `<span class="mp-status is-live" title="${esc(S.live.message || 'Tersambung')}"><span class="dot live-pulse"></span><span>${esc(S.live.device_role || 'LIVE')}</span><span class="mp-count numeric">${num(S.live.records)}</span></span>`
    : `<span class="mp-status" title="${displayBle?'BLE offline — arsip pengujian tetap dapat ditinjau':'UART offline — arsip pengujian tetap dapat ditinjau'}"><span class="dot"></span><span>Offline</span></span>`;
  const activePort = displayBle ? (active ? (S.live.port || '') : S.form.blePort) : (active ? (S.live.port || '') : S.form.port);
  const activeExtraOption = displayBle
    ? (active && activePort && !S.bleDevices.some(d => d.device === activePort)
      ? `<option value="${esc(activePort)}" selected>${esc(S.live.ble_name || activePort)} · Aktif</option>`
      : '')
    : (active && activePort && !S.ports.some(p => p.device === activePort)
      ? `<option value="${esc(activePort)}" selected>${esc(activePort)} · Aktif</option>`
      : '');
  const portOptions = displayBle
    ? `${activeExtraOption}<option value="">${S.bleScanning ? 'Memindai BLE...' : (S.bleDevices.length ? 'Auto SANCHAR BLE' : 'Auto SANCHAR BLE (klik Scan)')}</option>${S.bleDevices.map(d=>`<option value="${esc(d.device)}" ${activePort===d.device?'selected':''}>${esc(d.name)}${d.rssi!=null?' · '+d.rssi+' dBm':''}</option>`).join('')}`
    : `${activeExtraOption}<option value="">${S.ports.length ? 'Auto COM' : '0 port COM (tekan R)'}</option>${S.ports.map(p=>`<option value="${esc(p.device)}" ${activePort===p.device?'selected':''}>${esc(p.device)}${p.description?' · '+esc(p.description):''}</option>`).join('')}`;
  const transportToggle = `<div class="mp-transport-toggle" role="group" aria-label="Mode koneksi perangkat"><button type="button" class="mp-transport-btn ${!displayBle?'is-active':''}" data-action="set-transport" data-transport="serial" aria-pressed="${!displayBle}" ${active?'disabled':''}>USB</button><button type="button" class="mp-transport-btn ${displayBle?'is-active':''}" data-action="set-transport" data-transport="ble" aria-pressed="${displayBle}" ${active?'disabled':''}>BLE</button></div>`;
  const refreshingNow = displayBle ? S.bleScanning : S.portsRefreshing;
  const topnavHtml = mobile ? '' : `<div class="topnav-wrap"><nav class="topnav-bar" aria-label="Navigasi utama"><div class="topnav-group topnav-primary">${PRIMARY_NAV.map(([id,label])=>`<button type="button" class="topnav-item ${S.view===id?'active':''}" data-view="${id}" ${S.view===id?'aria-current="page"':''}><span>${label}</span>${id==='overview'&&active?'<span class="dot nav-dot live-pulse"></span>':''}</button>`).join('')}</div><div class="topnav-group topnav-secondary" aria-label="Sesi, inspeksi, dan referensi">${SECONDARY_NAV.map(([id,label])=>`<button type="button" class="topnav-item ${S.view===id?'active':''}" data-view="${id}" title="${esc(titles[id])}" ${S.view===id?'aria-current="page"':''}><span>${label}</span></button>`).join('')}</div><span class="topnav-indicator" aria-hidden="true"></span></nav></div>`;
  const disconnectBtn = `<button type="button" class="btn small danger mp-connect-btn ${S.disconnectArmed?'is-armed':''}" data-action="stop-capture" aria-label="${S.disconnectArmed?'Konfirmasi hentikan perekaman':'Putuskan koneksi perangkat'}">${icon('stop')}<span>${S.disconnectArmed?'Konfirmasi putus?':'Disconnect'}</span></button>`;
  const connectBtn = `<button type="submit" class="btn small primary mp-connect-btn" aria-label="${displayBle?'Hubungkan ke UGV lewat Bluetooth BLE':'Hubungkan serial UART'}">${icon(displayBle?'bluetooth':'play')}<span>Connect</span></button>`;
  patchHTML($('#header'),`<div class="topbar-main"><div class="topbar-left"><button class="icon-button hide-desktop" data-action="menu" aria-label="Buka navigasi" aria-controls="sidebar" aria-expanded="${$('#sidebar').classList.contains('open')}">${icon('menu')}</button><button type="button" class="topbar-brand-btn" data-action="go-home" title="SANCHAR · Ringkasan pengujian">${sancharLogoSvg('topbar-svg')}<span class="topbar-brand-word">SANCHAR</span></button><span class="mp-sep" aria-hidden="true"></span><form id="capture-form" class="mp-serial-bar" role="group" aria-label="Kontrol koneksi perangkat UGV dan UAV">${statusEl}<span class="mp-sep" aria-hidden="true"></span>${transportToggle}<select id="capture-port" class="mp-port-select" aria-label="${displayBle?'Pilih perangkat Bluetooth BLE UGV':'Pilih port COM serial'}" ${active?'disabled':''}>${portOptions}</select><button type="button" class="icon-button mp-btn-icon ${refreshingNow?'is-spinning':''}" data-action="ports-refresh" aria-label="${displayBle?'Pindai perangkat BLE UGV':'Muat ulang daftar port COM'}" title="${displayBle?'Scan BLE (R)':'Refresh port COM (R)'}" ${active?'disabled':''}>${icon('refresh')}</button><span class="mp-sep mp-baud-sep" aria-hidden="true"></span><span class="mp-baud mono" title="${displayBle?'Bluetooth Low Energy 5.0 Nordic UART Service':'Kecepatan serial tetap 115200 baud'}">${displayBle?'BLE NUS':'115200'}</span><button type="button" class="icon-button mp-btn-icon ${S.mpOptionsOpen?'is-active':''} ${hasDraft?'has-draft':''}" data-action="mp-options" aria-label="Opsi cepat nama dan durasi sesi" aria-expanded="${S.mpOptionsOpen}" title="Opsi nama &amp; durasi sesi" ${active?'disabled':''}>${icon('sliders')}</button>${active?disconnectBtn:connectBtn}</form></div><div class="topbar-right"><select id="session-select" aria-label="Sesi pengujian aktif"><option value="">${S.sessions.length?'Pilih pengujian tersimpan':'Belum ada pengujian'}</option>${S.sessions.map(s=>`<option value="${s.id}" ${s.id===S.id?'selected':''}>${compactSessionLabel(s)}</option>`).join('')}</select><button type="button" class="btn small" data-action="import" aria-label="Impor data pengujian">${icon('plus')}<span>Impor data</span></button><button type="button" class="icon-button theme-toggle" data-action="toggle-theme" aria-label="${S.theme==='dark'?'Ganti ke tampilan terang':'Ganti ke tampilan carbon'}" title="${S.theme==='dark'?'Tampilan Terang (T)':'Tampilan Carbon (T)'}">${icon(S.theme==='dark'?'sun':'moon')}</button></div></div>${topnavHtml}`);
  if (!mobile) requestAnimationFrame(syncNavIndicator);
  const banner=$('#live-banner');
  banner.classList.remove('is-error');
  banner.hidden=!S.live.active || S.live.session_id===S.id;
  if (!banner.hidden) banner.innerHTML=`<span class="dot live-pulse"></span><span class="connection-banner-text"><strong>${esc(stateLabels[S.live.status] || 'Live')}</strong>${S.live.device_role?' · '+esc(S.live.device_role):''} · ${num(S.live.records)} record tersimpan · Anda sedang melihat sesi arsip lain.</span>${button('Buka sesi live','open-live-session','arrow','small subtle')}`;
  const connBanner=$('#connect-banner');
  if (connBanner) {
    connBanner.hidden = !S.connectError || active;
    if (!connBanner.hidden) {
      const errTitle = S.transport === 'ble' ? `Koneksi BLE gagal: ${esc(S.connectError)}` : `Koneksi serial gagal: ${esc(S.connectError)}`;
      const errHint = S.transport === 'ble'
        ? 'Pastikan UGV menyala, Bluetooth Windows aktif, tidak ada aplikasi lain yang mengikat SANCHAR-UGV-01, lalu klik Scan UGV.'
        : 'Periksa kabel USB data (UGV CH343 / UAV CH9102), pastikan tidak ada Serial Monitor PlatformIO lain yang memakai port COM, lalu klik Refresh Port.';
      connBanner.innerHTML = `<div class="connect-banner-body">${icon('warning')}<div><strong>${errTitle}</strong><span>${errHint}</span></div></div><div class="connect-banner-actions">${button(S.transport==='ble'?'Scan UGV':'Refresh Port','ports-refresh','refresh','small')}${button('Tutup','dismiss-connect-error','close','small subtle')}</div>`;
    }
  }
}
function mobileMonitorTabs() {
  return `<nav class="mobile-monitor-tabs" aria-label="Sub-halaman pemantauan cepat">${PRIMARY_NAV.map(([id,label])=>`<button type="button" class="mobile-monitor-tab ${S.view===id?'active':''}" data-monitor-tab="${id}" ${S.view===id?'aria-current="page"':''}><span>${label}</span></button>`).join('')}</nav>`;
}
function heading(title, subtitle, actions='') {
  return `<div class="main-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${actions?`<div class="page-actions">${actions}</div>`:''}</div>`;
}
function empty(title, description, ico='signal', action='') { return `<div class="empty"><div class="empty-icon">${icon(ico)}</div><h3>${title}</h3><p>${description}</p>${action}</div>`; }
function card(title, subtitle, content, action='', foot='') { return `<section class="card"><div class="card-header"><div><h2>${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div>${action}</div>${content}${foot?`<div class="card-foot">${foot}</div>`:''}</section>`; }
function notice(text, kind='info') { return `<div class="notice ${kind==='warning'?'amber':kind==='error'?'error':''}">${icon(kind==='warning'?'warning':'info')}<div>${text}</div></div>`; }
function kpi(label, value, unit, note, statusTone='') {
  const unmeasured = value === 'N/A' || value === 'NOT MEASURED';
  const statusDot = statusTone ? `<span class="kpi-status-dot ${statusTone}" aria-hidden="true"></span>` : '';
  return `<section class="card kpi ${unmeasured?'is-unmeasured':''}"><div class="kpi-top"><span>${label}</span>${statusDot}</div><div class="kpi-value">${value}<span class="unit">${unit||''}</span></div><div class="kpi-note"><span>${note}</span></div></section>`;
}
function details(rows) { return `<div class="detail-list">${rows.map(([key,value])=>`<div class="detail-row"><span class="label">${key}</span><span class="value">${value??'N/A'}</span></div>`).join('')}</div>`; }
function exportActions() { return button('Ekspor laporan','export','download'); }
function sourceCaption() { return S.summary?.session.captured_at ? `Data diambil ${date(S.summary.session.captured_at)}. ${S.summary.session.status==='recording'?'Perekaman sedang berlangsung.':'Tampilan terakhir tersimpan dan dapat dibuka kembali.'}` : 'Data belum diterima. Waktu pengambilan akan dicatat saat record pertama diterima.'; }
function filters() {
  if (!S.summary) return '';
  const runs=S.summary.runs;
  const nodeSelectHtml = S.view === 'telemetry' ? '' : `<select id="node-filter" aria-label="Filter node"><option value="">Semua node</option>${Object.entries(NODE).map(([n,v])=>`<option value="${n}" ${String(S.filters.node)===n?'selected':''}>Node ${n} · ${v.name}</option>`).join('')}</select>`;
  return `<div class="mobile-filter-bar hide-desktop">${button(S.view==='telemetry'?'Filter boot & waktu':'Filter node & waktu','mobile-filters','search','small')}${sessionBadge(S.summary.session)}</div><div class="filters desktop-filters" aria-label="Filter analisis"><span class="filter-label">${icon('search')}<span>Filter</span></span>${nodeSelectHtml}<select id="run-filter" aria-label="Filter boot UGV"><option value="">Semua boot UGV</option>${runs.map(run=>`<option value="${esc(run)}" ${S.filters.run===run?'selected':''}>${esc(run)}</option>`).join('')}</select><span class="filter-divider"></span><input id="time-from" class="range-input" type="number" min="0" step="0.1" placeholder="Dari (s UGV)" aria-label="Uptime UGV awal dalam detik" value="${esc(S.filterDraft.from)}"><input id="time-to" class="range-input" type="number" min="0" step="0.1" placeholder="Sampai (s)" aria-label="Uptime UGV akhir dalam detik" value="${esc(S.filterDraft.to)}">${button('Terapkan','time-filter',null,'small')}${Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small subtle filter-reset'):''}<span class="small muted filter-reset">${sessionBadge(S.summary.session)}</span></div>`;
}

function lineChart(series,{unit='dBm',min=null,max=null,step=false,height=246,title='',subtitle='',xLabel='Uptime UGV',xUnit='s',yLabel='',thresholds=[],slug=''}={}) {
  const chartId=registerChart(series,unit,{kind:step?'step':'timeseries',step,min,max,title,subtitle,xLabel,xUnit,yLabel,thresholds,slug});
  const valid=series.flatMap(s=>s.points.filter(p=>finite(p[0])&&finite(p[1])));
  if (!valid.length) return empty('Belum ada sampel valid',`Nilai yang kosong atau tidak valid ditampilkan sebagai gap, bukan ${unit==='dBm'?'0 dBm':'angka nol'}.`,'signal',Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small'):'');
  const all=series.flatMap(s=>s.points.filter(p=>finite(p[0])));
  let xmin=Math.min(...all.map(p=>p[0])),xmax=Math.max(...all.map(p=>p[0])); if(xmin===xmax)xmax=xmin+1;
  let yminRaw=min??Math.min(...valid.map(p=>p[1])),ymaxRaw=max??Math.max(...valid.map(p=>p[1]));
  if(yminRaw===ymaxRaw){yminRaw=min!==null?min:yminRaw-1;ymaxRaw+=1;}
  else if(min===null&&max===null){const pad=(ymaxRaw-yminRaw)*.12;yminRaw-=pad;ymaxRaw+=pad;}
  else if(min!==null&&max===null){ymaxRaw+=(ymaxRaw-yminRaw)*.12;}
  const yTickInfo=(step&&min===0&&max===7)?{min:0,max:7,ticks:[0,1,2,3,4,5,6,7]}:computeNiceTicks(yminRaw,ymaxRaw,5);
  const ymin=min!==null?min:yTickInfo.min,ymax=max!==null?max:yTickInfo.max;
  const width=800,left=60,right=20,top=16,bottom=42,ph=height-top-bottom,pw=width-left-right;
  const x=t=>left+(t-xmin)/(xmax-xmin)*pw,y=v=>top+(ymax-v)/(ymax-ymin)*ph;
  let svg=`<svg class="chart" tabindex="0" data-chart-id="${chartId}" role="img" aria-label="Grafik ${esc(series.map(s=>s.name).join(', '))} dalam ${unit}, uptime UGV ${num(xmin,1)} sampai ${num(xmax,1)} detik" viewBox="0 0 ${width} ${height}" data-xmin="${xmin}" data-xmax="${xmax}" data-ymin="${ymin}" data-ymax="${ymax}" data-left="${left}" data-pw="${pw}" data-top="${top}" data-ph="${ph}" xmlns="http://www.w3.org/2000/svg"><title>${esc(series.map(s=>s.name).join(', '))} (${esc(unit)})</title>`;
  for(const value of yTickInfo.ticks){if(value<ymin-1e-9||value>ymax+1e-9)continue;const yy=y(value);svg+=`<line class="chart-grid" stroke="var(--chart-grid)" stroke-dasharray="3 4" x1="${left}" y1="${yy}" x2="${width-right}" y2="${yy}"/><line x1="${left-4}" y1="${yy}" x2="${left}" y2="${yy}" stroke="var(--chart-label)" stroke-width="1"/><text text-anchor="end" x="${left-8}" y="${yy+4}" fill="var(--chart-label)">${num(value,(unit==='dBm'||step)?0:1)}</text>`;}
  for(let i=0;i<5;i++){const value=xmin+(xmax-xmin)*i/4,xx=x(value);svg+=`<line x1="${xx}" y1="${top+ph}" x2="${xx}" y2="${top+ph+4}" stroke="var(--chart-label)" stroke-width="1"/><text text-anchor="middle" x="${xx}" y="${height-20}" fill="var(--chart-label)">${shortTime(value)}</text>`;}
  svg+=`<line x1="${left}" y1="${top}" x2="${left}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/><line x1="${left}" y1="${top+ph}" x2="${width-right}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/>`;
  svg+=`<text class="chart-unit-label" text-anchor="middle" x="${left+pw/2}" y="${height-4}" fill="var(--chart-label)">${esc(xLabel)} (${esc(xUnit==='s'?'mm:ss':xUnit)})</text>`;
  svg+=`<text class="chart-unit-label" text-anchor="start" x="${left}" y="11" fill="var(--chart-label)">${esc(yLabel?`${yLabel} (${unit})`:unit)}</text>`;
  for(const th of thresholds){if(!finite(th.value)||th.value<ymin||th.value>ymax)continue;const yy=y(th.value);svg+=`<line x1="${left}" y1="${yy}" x2="${width-right}" y2="${yy}" stroke="${th.color||'var(--amber)'}" stroke-width="1.1" stroke-dasharray="4 3" opacity="0.8"/>`;}
  for(const [seriesIndex,s] of series.entries()){let d='',last=null; for(const p of s.points){if(!finite(p[0])||!finite(p[1])){last=null;continue;}const same=continuous(last,p,step);d+=`${same?(step?`H${x(p[0])}V`:'L'):'M'}${step&&same?y(p[1]):`${x(p[0])},${y(p[1])}`} `;last=p;}
    svg+=`<path class="chart-line" data-series-index="${seriesIndex}" visibility="${seriesHidden(chartId,seriesIndex)?'hidden':'visible'}" d="${d}" stroke="${s.color}" fill="none" stroke-width="1.8" ${s.dashed?'stroke-dasharray="5 4"':''}/>`;
    if(s.points.filter(p=>finite(p[1])).length===1){const p=s.points.find(p=>finite(p[1]));svg+=`<circle data-series-index="${seriesIndex}" visibility="${seriesHidden(chartId,seriesIndex)?'hidden':'visible'}" cx="${x(p[0])}" cy="${y(p[1])}" r="3" fill="${s.color}"/>`;}
  }
  svg+=`<rect class="chart-selection" visibility="hidden" y="${top}" height="${ph}"/><rect data-brush="true" x="${left}" y="${top}" width="${pw}" height="${ph}" fill="transparent"/></svg>`;
  return `<div class="legend" aria-label="Pilih seri grafik">${series.map((s,i)=>`<button class="legend-item" data-chart-legend="${chartId}" data-series="${i}" aria-pressed="${!seriesHidden(chartId,i)}"><span class="legend-line ${s.dashed?'dashed':''}" style="--node-color:${s.color}"></span>${esc(s.name)}</button>`).join('')}</div><div class="chart-wrap">${svg}<div><div class="chart-caption"><span>${esc(xLabel)} &middot; menit:detik</span><span>Geser untuk rentang &middot; panah kiri/kanan: detail &middot; +/- zoom</span></div><div class="chart-tools"><button class="btn small" data-chart-zoom="in">+ Zoom</button><button class="btn small" data-chart-zoom="out">&minus; Zoom</button>${button('Rentang waktu','mobile-filters','clock','small')}${Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small subtle'):''}</div></div></div>`;
}
function chartExportBtn() {return `<button type="button" class="btn small chart-export-btn" data-action="chart-export" aria-label="Studio Ekspor Grafik Akademik" title="Studio Ekspor Grafik Akademik (PDF / PNG 600 DPI / SVG / LaTeX)">${icon('download')}<span>Ekspor</span></button>`;}
function chartCard(title,subtitle,series,options={}) {return card(title,subtitle,lineChart(series,{title,subtitle,...options}),chartExportBtn()).replace('<section class="card">','<section class="card chart-card">');}
function distanceChart(series,{unit='dBm',min=null,max=null,height=240,title='',subtitle='',yLabel='',corrText='',correlation=null,slug=''}={}) {
  const chartId=registerChart(series,unit,{kind:'distance',xMode:'distance',xUnit:'m',xLabel:'Jarak 2D',yLabel,title,subtitle,min,max,corrText,correlation,slug});
  const validPts=series.flatMap(s=>(s.points||[]).filter(p=>finite(p[0])&&finite(p[1])));
  const validTrend=series.flatMap(s=>(s.trend||[]).filter(p=>finite(p[0])&&finite(p[1])));
  const allValid=[...validPts,...validTrend];
  if (!allValid.length) return empty('Belum ada data jarak terukur','Perlu minimal satu titik posisi GPS atau Pin Manual (USER PROVIDED) untuk memetakan metrik terhadap jarak.','signal');
  let xminRaw=Math.min(0,Math.min(...allValid.map(p=>p[0]))),xmaxRaw=Math.max(...allValid.map(p=>p[0]));
  if(xminRaw===xmaxRaw)xmaxRaw=xminRaw+10;
  let yminRaw=min??Math.min(...allValid.map(p=>p[1])),ymaxRaw=max??Math.max(...allValid.map(p=>p[1]));
  if(yminRaw===ymaxRaw){yminRaw=min!==null?min:yminRaw-1;ymaxRaw+=1;}
  else if(min===null&&max===null){const pad=(ymaxRaw-yminRaw)*.14;yminRaw-=pad;ymaxRaw+=pad;}
  else if(min!==null&&max===null){ymaxRaw+=(ymaxRaw-yminRaw)*.14;}
  const xTickInfo=computeNiceTicks(xminRaw,xmaxRaw,5);
  const yTickInfo=computeNiceTicks(yminRaw,ymaxRaw,5);
  const xmin=Math.min(0,xTickInfo.min),xmax=xTickInfo.max;
  const ymin=min!==null?min:yTickInfo.min,ymax=max!==null?max:yTickInfo.max;
  const width=800,left=60,right=20,top=16,bottom=42,ph=height-top-bottom,pw=width-left-right;
  const x=d=>left+(d-xmin)/(xmax-xmin)*pw,y=v=>top+(ymax-v)/(ymax-ymin)*ph;
  let svg=`<svg class="chart" tabindex="0" data-chart-id="${chartId}" role="img" aria-label="Grafik perbandingan jarak ${esc(series.map(s=>s.name).join(', '))} dalam ${unit}, rentang ${num(xmin,1)} sampai ${num(xmax,1)} meter" viewBox="0 0 ${width} ${height}" data-xmin="${xmin}" data-xmax="${xmax}" data-ymin="${ymin}" data-ymax="${ymax}" data-left="${left}" data-pw="${pw}" data-top="${top}" data-ph="${ph}" xmlns="http://www.w3.org/2000/svg"><title>${esc(series.map(s=>s.name).join(', '))} vs Jarak 2D (${esc(unit)})</title>`;
  for(const value of yTickInfo.ticks){if(value<ymin-1e-9||value>ymax+1e-9)continue;const yy=y(value);svg+=`<line class="chart-grid" stroke="var(--chart-grid)" stroke-dasharray="3 4" x1="${left}" y1="${yy}" x2="${width-right}" y2="${yy}"/><line x1="${left-4}" y1="${yy}" x2="${left}" y2="${yy}" stroke="var(--chart-label)" stroke-width="1"/><text text-anchor="end" x="${left-8}" y="${yy+4}" fill="var(--chart-label)">${num(value,unit==='dBm'||unit==='%'?0:1)}</text>`;}
  for(const value of xTickInfo.ticks){if(value<xmin-1e-9||value>xmax+1e-9)continue;const xx=x(value);svg+=`<line x1="${xx}" y1="${top+ph}" x2="${xx}" y2="${top+ph+4}" stroke="var(--chart-label)" stroke-width="1"/><text text-anchor="middle" x="${xx}" y="${height-20}" fill="var(--chart-label)">${num(value,value>=100?0:1)} m</text>`;}
  svg+=`<line x1="${left}" y1="${top}" x2="${left}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/><line x1="${left}" y1="${top+ph}" x2="${width-right}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/>`;
  svg+=`<text class="chart-unit-label" text-anchor="middle" x="${left+pw/2}" y="${height-4}" fill="var(--chart-label)">Jarak Horizontal 2D (m)</text>`;
  svg+=`<text class="chart-unit-label" text-anchor="start" x="${left}" y="11" fill="var(--chart-label)">${esc(yLabel?`${yLabel} (${unit})`:unit)}</text>`;
  for(const [seriesIndex,s] of series.entries()){
    const vis=seriesHidden(chartId,seriesIndex)?'hidden':'visible';
    for(const p of (s.points||[])){
      if(!finite(p[0])||!finite(p[1]))continue;
      svg+=`<circle class="chart-scatter-dot" data-series-index="${seriesIndex}" visibility="${vis}" cx="${x(p[0]).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="2.6" fill="${s.color}" fill-opacity="0.42"/>`;
    }
    const trendPts=(s.trend||[]).filter(p=>finite(p[0])&&finite(p[1])).sort((a,b)=>a[0]-b[0]);
    if(trendPts.length>=2){
      const d=trendPts.map((p,idx)=>`${idx===0?'M':'L'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
      svg+=`<path class="chart-line" data-series-index="${seriesIndex}" visibility="${vis}" d="${d}" stroke="${s.color}" fill="none" stroke-width="2.1" ${s.dashed?'stroke-dasharray="5 4"':''}/>`;
    }
    for(const p of trendPts){
      svg+=`<circle class="chart-trend-dot" data-series-index="${seriesIndex}" visibility="${vis}" cx="${x(p[0]).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="3.4" fill="${s.color}" stroke="var(--surface)" stroke-width="1.2"/>`;
    }
  }
  svg+=`</svg>`;
  return `<div class="legend" aria-label="Pilih seri grafik jarak">${series.map((s,i)=>`<button class="legend-item" data-chart-legend="${chartId}" data-series="${i}" aria-pressed="${!seriesHidden(chartId,i)}"><span class="legend-line ${s.dashed?'dashed':''}" style="--node-color:${s.color}"></span>${esc(s.name)}</button>`).join('')}</div><div class="chart-wrap">${svg}<div><div class="chart-caption"><span>Jarak 2D (meter) &middot; titik: sampel mentah &middot; garis: rata-rata per interval</span><span>Hover atau panah kiri/kanan: inspeksi titik</span></div></div></div>`;
}
function distanceChartCard(title,subtitle,series,options={},corrText='') {
  const act=`<div class="chart-card-actions">${corrText?`<span class="distance-corr-badge numeric" title="Koefisien korelasi Pearson (r), Spearman (ρ), determinasi (R²), dan jumlah sampel (n)">${esc(corrText)}</span>`:''}${chartExportBtn()}</div>`;
  return card(title,subtitle,distanceChart(series,{title,subtitle,corrText,...options}),act).replace('<section class="card">','<section class="card chart-card">');
}
function correlationChart(series,{unit='%',height=286,title='',subtitle='',thresholds=[],corrObj=null,slug='wifi-rssi-pdr-correlation'}={}) {
  const allPts=series.flatMap(s=>(s.points||[]).filter(p=>finite(p[0])&&finite(p[1])));
  const computedCorr=corrObj||(allPts.length?computeCorrelation(allPts.map(p=>p[0]),allPts.map(p=>p[1])):null);
  const chartId=registerChart(series,unit,{kind:'correlation',xMode:'rssi',xUnit:'dBm',xLabel:'Median Wi-Fi RSSI Sisi AP UGV',yLabel:'PDR Observasi UGV',title,subtitle,min:0,max:108,thresholds,correlation:computedCorr,slug});
  if (!allPts.length) return empty('Belum ada titik korelasi RSSI–PDR','Diperlukan minimal satu jendela node-boot dengan pengukuran Wi-Fi RSSI dan sequence PDR valid.','signal');
  const xmin=Math.min(-96,Math.min(...allPts.map(p=>p[0]))-2);
  const xmax=Math.max(-52,Math.max(...allPts.map(p=>p[0]))+3);
  const ymin=0,ymax=108;
  const xTickInfo=computeNiceTicks(xmin,xmax,6);
  const yTicks=[0,20,40,60,80,100];
  const width=960,left=68,right=24,top=20,bottom=44,ph=height-top-bottom,pw=width-left-right;
  const x=v=>left+(v-xmin)/(xmax-xmin)*pw,y=v=>top+(ymax-v)/(ymax-ymin)*ph;
  let svg=`<svg class="chart" tabindex="0" data-chart-id="${chartId}" role="img" aria-label="Grafik korelasi Wi-Fi RSSI terhadap PDR (${allPts.length} titik)" viewBox="0 0 ${width} ${height}" data-xmin="${xmin}" data-xmax="${xmax}" data-ymin="${ymin}" data-ymax="${ymax}" data-vw="${width}" data-left="${left}" data-pw="${pw}" data-top="${top}" data-ph="${ph}" xmlns="http://www.w3.org/2000/svg"><title>${esc(title||'Korelasi Wi-Fi RSSI vs PDR')}</title>`;
  if (xmin < -88) {
    const xCliff=Math.min(left+pw,x(-88));
    const cxCliff=((left+xCliff)/2).toFixed(1);
    svg+=`<rect x="${left}" y="${top}" width="${Math.max(0,xCliff-left).toFixed(1)}" height="${ph}" fill="var(--amber-soft)" opacity="0.62"/>`;
    svg+=`<text x="${cxCliff}" y="${top+15}" text-anchor="middle" fill="var(--amber)">Zona Degradasi</text>`;
    svg+=`<text x="${cxCliff}" y="${top+28}" text-anchor="middle" fill="var(--amber)">(&lt; −88 dBm)</text>`;
  }
  for(const value of yTicks){const yy=y(value);svg+=`<line class="chart-grid" stroke="var(--chart-grid)" stroke-dasharray="3 4" x1="${left}" y1="${yy}" x2="${width-right}" y2="${yy}"/><line x1="${left-4}" y1="${yy}" x2="${left}" y2="${yy}" stroke="var(--chart-label)" stroke-width="1"/><text text-anchor="end" x="${left-9}" y="${yy+4}" fill="var(--chart-label)">${num(value,0)}</text>`;}
  for(const value of xTickInfo.ticks){if(value<xmin-1e-9||value>xmax+1e-9)continue;const xx=x(value);svg+=`<line x1="${xx}" y1="${top+ph}" x2="${xx}" y2="${top+ph+4}" stroke="var(--chart-label)" stroke-width="1"/><text text-anchor="middle" x="${xx}" y="${height-21}" fill="var(--chart-label)">${num(value,0)} dBm</text>`;}
  svg+=`<line x1="${left}" y1="${top}" x2="${left}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/><line x1="${left}" y1="${top+ph}" x2="${width-right}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/>`;
  svg+=`<text class="chart-unit-label" text-anchor="middle" x="${left+pw/2}" y="${height-4}" fill="var(--chart-label)">Median Wi-Fi RSSI Sisi AP UGV (dBm)</text>`;
  svg+=`<text class="chart-unit-label" text-anchor="start" x="${left}" y="12" fill="var(--chart-label)">PDR (%)</text>`;
  if (-80>=xmin&&-80<=xmax){
    const x80=x(-80),ly80=top+ph*0.56;
    svg+=`<line x1="${x80.toFixed(1)}" y1="${top}" x2="${x80.toFixed(1)}" y2="${top+ph}" stroke="var(--teal)" stroke-width="1.35" stroke-dasharray="5 3"/>`;
    svg+=`<rect x="${(x80+6).toFixed(1)}" y="${(ly80-11).toFixed(1)}" width="128" height="16" rx="3" fill="var(--surface)" opacity="0.92"/>`;
    svg+=`<text x="${(x80+11).toFixed(1)}" y="${ly80.toFixed(1)}" fill="var(--teal)">usable ≥ −80 dBm</text>`;
  }
  if (computedCorr?.valid) {
    const lx1=Math.min(...allPts.map(p=>p[0])),lx2=Math.max(...allPts.map(p=>p[0]));
    const ly1=Math.max(ymin,Math.min(ymax,computedCorr.slope*lx1+computedCorr.intercept));
    const ly2=Math.max(ymin,Math.min(ymax,computedCorr.slope*lx2+computedCorr.intercept));
    svg+=`<line x1="${x(lx1).toFixed(1)}" y1="${y(ly1).toFixed(1)}" x2="${x(lx2).toFixed(1)}" y2="${y(ly2).toFixed(1)}" stroke="var(--muted)" stroke-width="1.4" stroke-dasharray="3 3"/>`;
  }
  for(const [seriesIndex,s] of series.entries()){
    const vis=seriesHidden(chartId,seriesIndex)?'hidden':'visible';
    for(const p of (s.points||[])){
      if(!finite(p[0])||!finite(p[1]))continue;
      svg+=`<circle class="chart-scatter-dot" data-series-index="${seriesIndex}" visibility="${vis}" cx="${x(p[0]).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="4.6" fill="${s.color}" stroke="var(--surface)" stroke-width="1.3"/>`;
    }
  }
  svg+=`</svg>`;
  return `<div class="legend" aria-label="Pilih seri grafik korelasi">${series.map((s,i)=>`<button class="legend-item" data-chart-legend="${chartId}" data-series="${i}" aria-pressed="${!seriesHidden(chartId,i)}"><span class="legend-dot" style="--node-color:${s.color}"></span>${esc(s.name)}</button>`).join('')}</div><div class="chart-wrap">${svg}<div><div class="chart-caption"><span>Tiap titik mewakili 1 jendela node-boot · garis putus: regresi linear OLS</span><span>Hover atau panah kiri/kanan: inspeksi titik</span></div></div></div>`;
}
function hop1QosBarChart(qosRows,{height=226,title='Perbandingan PDR & Throughput Hop 1 per Node',subtitle='Ringkasan teragregasi per node sensor WSN → UGV'}={}) {
  const aggBars=[1,2,3].flatMap(nid=>{
    const matches=(qosRows||[]).filter(q=>q.node_id===nid);
    if(!matches.length)return [];
    const uSum=matches.reduce((a,q)=>a+(q.unique||0),0),eSum=matches.reduce((a,q)=>a+(q.expected||0),0);
    const pdr=eSum>0?uSum*100/eSum:null;
    const thrVals=matches.map(q=>q.throughput?.value).filter(finite).map(Number);
    const thrBps=thrVals.length?thrVals.reduce((a,b)=>a+b,0)/thrVals.length:null;
    return [{node_id:nid,label:`N${nid} ${NODE[nid].name}`,shortLabel:`N${nid} · ${NODE[nid].name}`,pdr,throughput_bps:thrBps,color:seriesStroke(nid)}];
  });
  const chartId=registerChart([{name:'PDR (%)',color:seriesStroke(1),points:[]},{name:'Throughput (kbps)',color:seriesStroke(2),points:[]}],'%',{kind:'bar_qos',barData:aggBars,title,subtitle,slug:'hop1-qos-per-node'});
  if(!aggBars.length)return empty('Belum ada metrik Hop 1 per node','Perlu telemetry udp_rx valid dari Node 1–3.','qos');
  const width=800,top=20,bottom=38,ph=height-top-bottom;
  const drawPanel=(ox,pw,vals,validFn,yMaxRaw,unitLbl,isPct)=>{
    const yT=isPct?{min:0,max:100,ticks:[0,25,50,75,100]}:computeNiceTicks(0,yMaxRaw,5),yMax=isPct?100:Math.max(yMaxRaw,yT.max),yOf=v=>top+(yMax-Math.max(0,Math.min(yMax,v)))/yMax*ph;
    let out=`<text x="${ox}" y="12" class="chart-unit-label" fill="var(--chart-label)">${esc(unitLbl)}</text>`;
    for(const tv of yT.ticks){if(tv<0||tv>yMax+1e-9)continue;const yy=yOf(tv);out+=`<line class="chart-grid" stroke="var(--chart-grid)" stroke-dasharray="3 4" x1="${ox}" y1="${yy}" x2="${ox+pw}" y2="${yy}"/><text text-anchor="end" x="${ox-7}" y="${yy+4}" fill="var(--chart-label)">${num(tv,isPct?0:1)}</text>`;}
    out+=`<line x1="${ox}" y1="${top}" x2="${ox}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/><line x1="${ox}" y1="${top+ph}" x2="${ox+pw}" y2="${top+ph}" stroke="var(--line-strong)" stroke-width="1"/>`;
    if(isPct&&95<=yMax){const y95=yOf(95);out+=`<line x1="${ox}" y1="${y95}" x2="${ox+pw}" y2="${y95}" stroke="var(--amber)" stroke-width="1.1" stroke-dasharray="4 3"/>`;}
    const slot=pw/aggBars.length,bw=Math.min(68,slot*0.56);
    aggBars.forEach((b,i)=>{const v=vals[i]||0,ok=validFn(b),bx=ox+slot*i+(slot-bw)/2,by=yOf(v),bh=Math.max(0,top+ph-by);out+=`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${b.color}"/><text text-anchor="middle" x="${(bx+bw/2).toFixed(1)}" y="${(by-5).toFixed(1)}" fill="var(--ink)">${ok?(isPct?fmtPct(v,2):num(v,2)): 'N/A'}</text><text text-anchor="middle" x="${(bx+bw/2).toFixed(1)}" y="${top+ph+17}" fill="var(--chart-label)">${esc(b.shortLabel)}</text>`;});
    return out;
  };
  const maxThrKbps=Math.max(1,...aggBars.map(b=>finite(b.throughput_bps)?b.throughput_bps/1000:0))*1.22;
  const svg=`<svg class="chart" tabindex="0" data-chart-id="${chartId}" role="img" aria-label="Grafik perbandingan PDR dan Throughput Hop 1 per node" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><title>${esc(title)}</title>${drawPanel(54,320,aggBars.map(b=>b.pdr??0),b=>finite(b.pdr),110,'PDR Hop 1 (%)',true)}${drawPanel(448,320,aggBars.map(b=>finite(b.throughput_bps)?b.throughput_bps/1000:0),b=>finite(b.throughput_bps),maxThrKbps,'Throughput Hop 1 (kbps)',false)}</svg>`;
  return card(title,subtitle,`<div class="chart-wrap">${svg}<div class="chart-caption"><span>PDR (%) &amp; Throughput efektif (kbps) per node WSN</span><span>Garis putus: target 95% PDR</span></div></div>`,chartExportBtn()).replace('<section class="card">','<section class="card chart-card">');
}
function rssiCard() {
  const series=[];
  for(const [id,node] of Object.entries(NODE)){if(S.filters.node&&String(S.filters.node)!==id)continue;const source=S.summary.rssi[id],stroke=seriesStroke(id);series.push({name:node.name,color:stroke,points:source.raw});if(source.ema.some(p=>finite(p[1])))series.push({name:node.name+' EMA',color:stroke,points:source.ema,dashed:true});}
  return chartCard('Wi-Fi RSSI (Hop 1)','SoftAP UGV · raw & EMA α = 0,25',series,{unit:'dBm',min:-110,max:-20,yLabel:'Wi-Fi RSSI',thresholds:[{axis:'y',value:-80,label:'usable (−80 dBm)',color:'#004488'},{axis:'y',value:-88,label:'degradasi (−88 dBm)',color:'#B45309'}],slug:'hop1-wifi-rssi'});
}
function sikRssiCard() {
  const sr=S.summary?.sik?.rssi||{},lat=sr.latest||{},ser=sr.series||{};
  const series=[
    {name:'UGV SiK RSSI',color:sikStroke('ugv'),points:ser.ugv_rssi||[]},
    {name:'UAV SiK RSSI',color:sikStroke('uav'),points:ser.uav_rssi||[]},
    {name:'Noise Floor',color:sikStroke('noise'),points:ser.noise||[],dashed:true},
  ];
  const strip=`<div class="sik-rssi-strip">
    <div><span>RF State</span><strong>${badge(lat.rf_state||'NOT MEASURED',linkTone(lat.rf_state),lat.rf_state==='CONNECTED')}</strong></div>
    <div><span>UGV RSSI</span><strong class="numeric">${finite(lat.ugv_rssi_dbm)?num(lat.ugv_rssi_dbm,1)+' dBm':'N/A'}</strong></div>
    <div><span>UAV RSSI</span><strong class="numeric">${finite(lat.uav_rssi_dbm)?num(lat.uav_rssi_dbm,1)+' dBm':'N/A'}</strong></div>
    <div><span>Noise / SNR</span><strong class="numeric">${finite(lat.noise_dbm)?num(lat.noise_dbm,1)+'&nbsp;dBm':'N/A'} / ${finite(lat.snr_db)?num(lat.snr_db,1)+'&nbsp;dB':'N/A'}</strong></div>
  </div>`;
  return card('SiK 433 MHz RSSI (Hop 2)','UGV & UAV RSSI, Noise Floor & SNR (ATI7 / relay)',`<div class="card-inner">${strip}${lineChart(series,{unit:'dBm',min:-125,max:10,title:'SiK 433 MHz RSSI (Hop 2)',subtitle:'UGV & UAV RSSI, Noise Floor & SNR',yLabel:'Level Sinyal SiK',slug:'hop2-sik-rssi'})}</div>`,chartExportBtn()).replace('<section class="card">','<section class="card chart-card">');
}
function sikStreamCard(limit=12) {
  const frames=(S.summary?.sik?.recent_frames||[]).slice(0,limit);
  const src=S.summary?.sik?.link?.source||'NONE';
  const body=frames.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel aliran data telemetry SiK"><table class="data-table"><thead><tr><th>Uptime</th><th>Arah</th><th class="right">Seq SiK</th><th>Tipe</th><th>Node</th><th class="right">Ukuran</th><th>CRC-32</th><th>Status</th><th class="right">SiK RSSI</th></tr></thead><tbody>${frames.map(f=>`<tr><td class="numeric">${finite(f.uptime_s)?shortTime(f.uptime_s):'N/A'}</td><td>${badge(f.direction,f.direction==='RX'?'teal':(f.direction==='ACK'?'blue':'gray'))}</td><td class="right numeric strong">${num(f.sik_seq)}</td><td><code>${esc(f.frame_type||'—')}</code></td><td>${f.node_id>0?`N${num(f.node_id)} · ${esc(f.node_name||'')}`:(f.node_name||'CLUSTER')}</td><td class="right numeric">${finite(f.frame_bytes)?num(f.frame_bytes)+' B':'N/A'}</td><td class="mono">${esc(f.crc32_hex||'—')}</td><td>${badge(f.status||'—',linkTone(f.status))}</td><td class="right numeric">${finite(f.sik_rssi_dbm)||finite(f.sik_rem_rssi_dbm)?`${finite(f.sik_rssi_dbm)?num(f.sik_rssi_dbm,1):'—'}/${finite(f.sik_rem_rssi_dbm)?num(f.sik_rem_rssi_dbm,1):'—'} dBm`:'N/A'}</td></tr>`).join('')}</tbody></table></div>`:empty('Belum ada aliran frame SiK','Sambungkan USB UART ke UGV (sik_tx) atau UAV (sik_rx) untuk memantau frame telemetry secara real-time.','signal');
  return card('Aliran data telemetry UGV → UAV',`Daftar frame @SIK terbaru (${frames.length} frame terakhir · sumber ${esc(src)})`,body);
}
function storageCard() {
  const data=S.summary.storage,last=data.latest,sdHw=S.summary.hardware?.microsd;
  const headingText = sdHw ? `MicroSD · ${sdHw.label}` : (last ? (last.sd_ready ? 'MicroSD · Mounted' : 'MicroSD · Not Detected') : 'SD Status N/A');
  const badgeText = sdHw?.label || (last ? (last.sd_ready ? 'Mounted' : 'Not Detected') : 'N/A');
  const badgeTone = sdHw ? hwTone(sdHw.state) : (last?.sd_ready ? 'teal' : 'red');
  return card('Penyimpanan UGV','Status yang dilaporkan melalui serial / relay SiK',`<div class="card-inner"><div class="storage-status"><div><h3>${esc(headingText)}</h3><p>${esc(last?.storage_mode||'NOT MEASURED')}</p></div>${(last||sdHw)?badge(badgeText,badgeTone,true):''}</div>${details([['Pin SPI UGV',esc(sdHw?.pins||'CS10 · SCK12 · MISO13 · MOSI11')],['Queue dropped · maks.',num(data.queue_dropped_max)],['Write errors · maks.',num(data.write_errors_max)],['Writer task',last?.sd_writer_task_started===true?'Aktif':last?.sd_writer_task_started===false?'Tidak aktif':'N/A'],['Slot antrean terakhir',num(last?.queue_free_slots)]])}</div>`, '', `<span>${data.reconciliation==='MICROSD SOURCE NOT IMPORTED'?'Ekspor kartu MicroSD belum diimpor':esc(data.reconciliation)}</span>`);
}
function qualityCard() {
  const a=S.summary,rows=[];
  rows.push(['File sumber terjaga','Hasil analisis memakai indeks lokal; file sumber dipertahankan.']);
  if(!a.capabilities.telemetry&&!a.capabilities.sik)rows.push(['Telemetry belum tersedia','QoS ditampilkan NOT MEASURED.']);
  if(!a.capabilities.zone&&!a.capabilities.sik)rows.push(['Data zona belum tersedia','Konektivitas tidak disimpulkan dari jumlah paket.']);
  if(!a.capabilities.sik)rows.push(['Link SiK UGV–UAV belum terekam','Sambungkan USB UART ke UGV atau UAV (SiK RX) untuk mencatat hop radio 433 MHz.']);
  if(!a.capabilities.gnss)rows.push(['GNSS/GPS belum terukur','Koordinat perangkat NOT MEASURED; pin manual diberi label USER PROVIDED.']);
  if(finite(a.sik?.overview?.owd?.value)){
    rows.push(['OWD Hop 2 terukur (GPS UTC)',`Rata-rata ${num(a.sik.overview.owd.value,1)} ms (${num(a.sik.overview.owd.numerator)} sampel NMEA/MAVLink, non-1PPS); OWD Hop 1 tetap NOT MEASURED (node tanpa GPS).`]);
  }else{
    rows.push(['UTC belum tervalidasi','OWD tidak dihitung.']);
  }
  const jsonIssues = (a.issues||[]).filter(i => /jsonl|json|expecting value|unterminated/i.test(String(i.message||'')));
  const otherIssues = (a.issues||[]).filter(i => !jsonIssues.includes(i));
  if (jsonIssues.length) {
    const rawDetail = `<details class="quality-details"><summary>Lihat rincian parser (${num(jsonIssues.length)})</summary><code>${esc(jsonIssues.map(i=>i.message).slice(0,3).join(' | '))}</code></details>`;
    rows.push(['Baris serial terpotong dilewati', `${num(jsonIssues.length)} baris serial tidak utuh dilewati saat indeks; seluruh record valid tetap terjaga.`, rawDetail]);
  }
  otherIssues.slice(0,3).forEach(i=>rows.push([i.severity,i.message,'']));
  return card('Kualitas & cakupan data','Batas interpretasi pengujian',`<div class="card-inner">${rows.map(([title,description,extra=''])=>`<div class="quality-item"><div><strong>${esc(title)}</strong><span>${esc(description)}</span>${extra}</div></div>`).join('')}</div>`,badge(a.issues.some(i=>i.severity==='ERROR')?'Perlu ditinjau':(a.capabilities.telemetry||a.capabilities.sik)?'Tersedia':'Data parsial',a.issues.length?'amber':'gray'));
}
function bridgeSvg(state, tone) {
  const broken = state === 'DISCONNECTED';
  const active = ['CONNECTED', 'PARSIAL', 'DEGRADED', 'RELAY VIA SIK'].includes(state);
  if (broken) {
    return `<div class="link-bridge-visual" aria-hidden="true"><svg class="link-bridge-svg" viewBox="0 0 120 14" preserveAspectRatio="none"><line class="bridge-track is-broken" x1="2" y1="7" x2="52" y2="7"/><line class="bridge-track is-broken" x1="68" y1="7" x2="112" y2="7"/><line class="bridge-break" x1="56" y1="3" x2="64" y2="11"/><line class="bridge-break" x1="64" y1="3" x2="56" y2="11"/></svg></div>`;
  }
  return `<div class="link-bridge-visual" aria-hidden="true"><svg class="link-bridge-svg" viewBox="0 0 120 14" preserveAspectRatio="none"><line class="bridge-track" x1="2" y1="7" x2="114" y2="7"/>${active ? '<line class="bridge-flow" x1="2" y1="7" x2="112" y2="7"/>' : ''}<polyline class="bridge-arrow" points="108,3.5 114,7 108,10.5"/></svg></div>`;
}
function latestNodeQosMap() {
  const map={};
  for(const q of S.summary?.qos||[]){map[q.node_id]=q;}
  return map;
}
function realLinkSchematic() {
  const a=S.summary,c=a.connectivity||{},lastZone=c.latest,sik=a.sik||{},sikLink=sik.link||{},sikOv=sik.overview||{};
  const sp=a.spatial||{};
  const primaryUgv=(sp.ugvs&&sp.ugvs[0])||{id:'1',label:'UGV-01'};
  const primaryUav=(sp.uavs&&sp.uavs[0])||{id:'1',label:'UAV-01'};
  const qMap=latestNodeQosMap();
  const bufferedCount=(a.nodes||[]).filter(n=>n.has_data===true).length;
  const connectedCount=(a.nodes||[]).filter(n=>n.link_state==='CONNECTED').length;
  const hop1State=a.capabilities.telemetry?(connectedCount===3?'CONNECTED':connectedCount>0?'PARSIAL':'DISCONNECTED'):(sikLink.source==='UAV_RX'?'RELAY VIA SIK':'NOT MEASURED');
  const hop1Tone=hop1State==='CONNECTED'?'teal':(['PARSIAL','RELAY VIA SIK'].includes(hop1State)?'amber':hop1State==='DISCONNECTED'?'red':'gray');
  const hop2State=sikLink.state||'NOT MEASURED';
  const hop2Tone=linkTone(hop2State);
  const uavNodes=sik.uav_nodes||[];
  const sdOk=a.storage?.latest?.sd_ready;
  const hw=a.hardware||{};
  const sdHw=hw.microsd||{state:sdOk===true?'CONNECTED':(sdOk===false?'NOT_DETECTED':'NOT_MEASURED'),short_label:sdOk===true?'Mounted':(sdOk===false?'Not Detected':'N/A'),detail:''};
  const gpsHw=hw.ugv_gps||{state:'NOT_MEASURED',short_label:'N/A',source:null,detail:''};
  const isLiveSession = a.session.mode === 'live' && S.live.active && S.live.session_id === a.session.id;
  return `<div class="network-topology">
    <div class="link-stage-grid">
      <div class="link-col-nodes">
        <div class="link-stage-label">WSN Nodes · ESP32</div>
        <div class="network-nodes">${a.nodes.map((n,index)=>{
          const config=NODE[n.node_id],linked=n.link_state==='CONNECTED',status=linked?'connected':n.link_state==='DISCONNECTED'?'disconnected':'unknown';
          const tone=linked?(n.data_state==='STALE'?'amber':'teal'):(n.link_state==='DISCONNECTED'?'red':'gray');
          const nodeQ=qMap[n.node_id];
          const pdrVal=nodeQ?.pdr?.value ?? n.node_pdr_pct;
          const nodeStateText=linked?(n.data_state==='STALE'?'STALE':'CONNECTED'):(n.link_state||'UNKNOWN');
          return `<button class="network-node ${status} ${n.data_state==='STALE'?'is-stale':''}" data-node-detail="${index}" aria-label="Detail Node ${n.node_id} ${config.name}: ${esc(n.link_state)}, ${esc(n.data_state)}">
            <div class="network-node-head">${deviceLogo('node', n.node_id, {size: 20, compact: true, showBadge: false, status: linked?(n.data_state==='STALE'?'stale':'available'):(n.link_state==='DISCONNECTED'?'disconnected':'neutral')})}<span class="network-node-name"><span class="node-swatch n${n.node_id}" aria-hidden="true"></span><span class="node-code">N${n.node_id}</span><span>${config.name}</span></span>${badge(nodeStateText,tone,nodeStateText!=='UNKNOWN')}</div>
            <div class="network-node-metrics numeric"><span>${(n.rssi_valid||finite(n.rssi_dbm))&&finite(n.rssi_dbm)?num(n.rssi_dbm)+' dBm':'RSSI N/A'}</span><span>${finite(pdrVal)?'PDR '+fmtPct(pdrVal,1):'PDR N/A'}</span></div>
          </button>`;
        }).join('')}</div>
      </div>

      <div class="link-bridge tone-${hop1Tone} ${isLiveSession?'is-live':''}">
        ${bridgeSvg(hop1State, hop1Tone)}
        <div class="link-bridge-meta">
          <span class="link-bridge-title">Wi-Fi SoftAP · UDP:5005</span>
          ${badge(hop1State,hop1Tone,hop1State!=='NOT MEASURED')}
          <span class="numeric small">${lastZone&&lastZone.zone_id>=0?`Zone ${num(lastZone.zone_id)} · ${esc(lastZone.zone_label)}`:'Zone N/A'}</span>
          <button type="button" class="link-bridge-jump" data-monitor-tab="connectivity">Zona ${icon('arrow')}</button>
        </div>
      </div>

      <div class="network-hub">
        <div class="link-stage-label">Gateway &amp; Buffer</div>
        <div class="hub-head">${deviceLogo('ugv', primaryUgv.id, {size: 28, compact: true, showBadge: false, status: (a.capabilities.telemetry||sikOv.ugv_tx_frames)?'available':'neutral'})}<div><strong>${esc(primaryUgv.label)} · ESP32-S3</strong><span class="hub-sub">SoftAP · 192.168.11.1</span></div></div>
        <div class="hub-stats">
          <div><span>Buffer</span><strong class="numeric">${bufferedCount}/3</strong></div>
          <div title="${esc(sdHw.detail||'')}"><span>MicroSD</span><strong class="hw-inline-val"><span class="hw-dot ${hwTone(sdHw.state)}" aria-hidden="true"></span><span>${esc(sdHw.short_label)}</span></strong></div>
          <div title="${esc(gpsHw.detail||'')}"><span>${gpsHw.source?`GPS · ${esc(gpsHw.source)}`:'GPS'}</span><strong class="hw-inline-val"><span class="hw-dot ${hwTone(gpsHw.state)}" aria-hidden="true"></span><span>${esc(gpsHw.short_label)}</span></strong></div>
          <div><span>SiK TX</span><strong class="numeric">${sikOv.ugv_tx_frames?num(sikOv.ugv_tx_frames)+' frm':'—'}</strong></div>
        </div>
      </div>

      <div class="link-bridge is-sik tone-${hop2Tone} ${isLiveSession?'is-live':''}">
        ${bridgeSvg(hop2State, hop2Tone)}
        <div class="link-bridge-meta">
          <span class="link-bridge-title">SiK Radio 433 MHz · NetID 80</span>
          ${badge(hop2State,hop2Tone,hop2State!=='NOT MEASURED')}
          <div class="link-sik-metrics numeric">
            <span>PDR ${finite(sikOv.pdr?.value)?fmtPct(sikOv.pdr.value,1):'N/A'}</span>
            <span>PLR ${finite(sikOv.plr?.value)?fmtPct(sikOv.plr.value,1):'N/A'}</span>
            <span>${(sikOv.total_rx_frames>0||(sikLink.uav_ack_count||0)>0)&&finite(sikOv.throughput?.value)?fmtBitrateText(sikOv.throughput.value):(finite(sikOv.ugv_tx_throughput_bps)?fmtBitrateText(sikOv.ugv_tx_throughput_bps)+' TX':(finite(sikOv.throughput?.value)?fmtBitrateText(sikOv.throughput.value):'Throughput N/A'))}</span>
            <span>${(sik.rssi?.latest?.valid)?`RSSI ${finite(sik.rssi.latest.ugv_rssi_dbm)?num(sik.rssi.latest.ugv_rssi_dbm,0):'—'}/${finite(sik.rssi.latest.uav_rssi_dbm)?num(sik.rssi.latest.uav_rssi_dbm,0):'—'} dBm`:`CRC err ${num(sikOv.crc_errors??0)}`}</span>
          </div>
          <button type="button" class="link-bridge-jump" data-monitor-tab="qos">QoS SiK ${icon('arrow')}</button>
        </div>
      </div>

      <div class="network-uav-card">
        <div class="link-stage-label">Aerial Receiver</div>
        <div class="hub-head">${deviceLogo('uav', primaryUav.id, {size: 28, compact: true, showBadge: false, status: hop2State==='CONNECTED'?'available':(hop2State==='DEGRADED'?'stale':(hop2State==='DISCONNECTED'?'disconnected':'neutral'))})}<div><strong>${esc(sikLink.uav_id||primaryUav.label)} · ${(sikLink.uav_platform==='RASPI5'||(sikLink.uav_ack_count||0)>0)?'Raspberry Pi 5':'ESP32 DevKit V1'}</strong><span class="hub-sub">${(sikLink.uav_platform==='RASPI5'||(sikLink.uav_ack_count||0)>0)?'SiK 433 MHz + FC GPS':'RX-Only · Wi-Fi Off'}</span></div></div>
        <div class="hub-stats">
          <div><span>${(sikOv.total_rx_frames||sikOv.expected)?'Terkonfirmasi UAV':'Terkirim (UGV TX)'}</span><strong class="numeric">${(sikOv.total_rx_frames||sikOv.expected)?`${num(sikOv.unique_rx)}/${num(sikOv.expected)}`:(sikOv.ugv_tx_frames?`${num(sikOv.ugv_tx_frames)} frm`:'N/A')}</strong></div>
          <div><span>${uavNodes.some(n=>n.has_data)?'Node di UAV':'Node diteruskan'}</span><strong class="uav-node-chips">${uavNodes.some(n=>n.has_data)?uavNodes.filter(n=>n.has_data).map(n=>'N'+n.node_id).join(' '):((sik.sent_nodes||[]).map(n=>'N'+n).join(' ')||'—')}</strong></div>
          <div><span>${finite(primaryUav.distance_to_ugv_m)?'Jarak 2D / 3D':'SiK RSSI / SNR'}</span><strong class="numeric">${finite(primaryUav.distance_to_ugv_m)?`${num(primaryUav.distance_to_ugv_m,1)} m${finite(primaryUav.distance_3d_m)?` · ${num(primaryUav.distance_3d_m,1)} m`:''}`:(sik.rssi?.latest?.valid?`${finite(sik.rssi.latest.uav_rssi_dbm)?num(sik.rssi.latest.uav_rssi_dbm,1):num(sik.rssi.latest.ugv_rssi_dbm,1)} dBm${finite(sik.rssi.latest.snr_db)?` · ${num(sik.rssi.latest.snr_db,1)} dB`:''}`:'N/A')}</strong></div>
        </div>
      </div>
    </div>
  </div>`;
}
function realLinkPanel(kpiBandHtml = '') {
  const a=S.summary,sik=a.sik||{},sikLink=sik.link||{},sikRssi=sik.rssi?.latest||{},hw=a.hardware||{};
  const sdHw=hw.microsd||{state:'NOT_MEASURED',label:'NOT MEASURED',detail:'No sd_status record'};
  const gpsHw=hw.ugv_gps||{state:'NOT_MEASURED',label:'NOT MEASURED',detail:'No ugv_gps record',source:null,rx_gpio:16,tx_gpio:15};
  const isLive = a.session.mode === 'live' && S.live.active && S.live.session_id === a.session.id;
  const liveTag = isLive ?badge('LIVE · '+(S.live.device_role||'UART'),'teal',true):badge('Sesi tersimpan','gray');
  const rssiFoot=sikRssi.valid?`SiK RSSI: UGV ${finite(sikRssi.ugv_rssi_dbm)?num(sikRssi.ugv_rssi_dbm,1)+' dBm':'N/A'} · UAV ${finite(sikRssi.uav_rssi_dbm)?num(sikRssi.uav_rssi_dbm,1)+' dBm':'N/A'}${finite(sikRssi.snr_db)?' · SNR '+num(sikRssi.snr_db,1)+' dB':''}`:'';
  const gpsTitle = gpsHw.source ? `GPS · ${esc(gpsHw.source)}` : 'GPS Module';
  const gpsBaudBtn = (isLive && S.live.device_role !== 'UAV')
    ? `<button type="button" class="btn small subtle" data-action="gps-baud-modal" title="Ubah baud rate GPS UART2 UGV (USB/BLE)">Atur Baud</button>`
    : '';
  const hwBar = kpiBandHtml ? `<div class="hw-status-bar" aria-label="Deteksi perangkat keras fisik ESP32-S3 UGV">
    <div class="hw-status-item">
      <div class="hw-status-head"><span class="hw-status-label">MicroSD · SPI GPIO10–13</span>${badge(sdHw.label,hwTone(sdHw.state),true)}</div>
      <div class="hw-status-detail">${esc(sdHw.detail)}</div>
    </div>
    <div class="hw-status-item">
      <div class="hw-status-head"><span class="hw-status-label">${gpsTitle} · UART2 RX${gpsHw.rx_gpio??16}/TX${gpsHw.tx_gpio??15}</span>${badge(gpsHw.label,hwTone(gpsHw.state),true)}${gpsBaudBtn}</div>
      <div class="hw-status-detail">${esc(gpsHw.detail)}</div>
    </div>
  </div>` : '';
  return `<section class="card ${kpiBandHtml ? 'hero-overview-frame' : 'page-section'}"><div class="card-header"><div><h2>${isLive ? 'Live Link Topology' : 'Link Topology'}</h2><p>WSN (Wi-Fi UDP) → UGV Buffer → SiK 433 MHz → UAV (RX-Only)</p></div>${liveTag}</div><div class="card-inner">${realLinkSchematic()}</div>${kpiBandHtml}${hwBar}<div class="card-foot"><span>SiK 433 MHz · NetID 80 · 64 kbps ECC · UART GPIO17/18</span><span>${finite(sikLink.last_rx_age_ms)?`Last SiK RX: ${num(sikLink.last_rx_age_ms)} ms`:rssiFoot}</span></div></section>`;
}
function qosDualPanel() {
  const rows=S.summary.qos,sik=S.summary.sik||{},sikOv=sik.overview||{},sikLink=sik.link||{},sikRssi=sik.rssi?.latest||{};
  const nodeCounts = rows.reduce((acc, q) => { acc[q.node_id] = (acc[q.node_id] || 0) + 1; return acc; }, {});
  const wsnCard=card('QoS Hop 1 · WSN → UGV','Per-node active window',rows.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel QoS WSN ke UGV"><table class="data-table"><thead><tr><th>Node</th><th class="right">Unique / Exp</th><th class="right">PDR</th><th class="right">PLR</th><th class="right">Throughput</th><th class="right">IAT</th></tr></thead><tbody>${rows.map(q=>`<tr><td class="strong"><span class="node-swatch n${q.node_id}" aria-hidden="true"></span> ${esc(q.node_name)}${nodeCounts[q.node_id]>1?`<span class="boot-sub">${esc(String(q.boot_id||'UNKNOWN').slice(0,10))}</span>`:''}</td><td class="right numeric">${num(q.unique)} / ${num(q.expected)}</td><td class="right numeric">${fmtPct(q.pdr.value,2)}</td><td class="right numeric">${fmtPct(q.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(q.throughput?.value)}</td><td class="right numeric">${fmtUnit(q.iat?.mean,1,'ms')}</td></tr>`).join('')}</tbody></table></div>`:empty('QoS WSN belum tersedia','Belum ada record udp_rx langsung dari UGV pada sesi ini.','qos'),`<button class="btn small subtle" data-view="qos">Analisis QoS ${icon('arrow')}</button>`);
  const hasUavConfirmedThr=(sikOv.total_rx_frames>0||(sikLink.uav_ack_count||0)>0)&&finite(sikOv.throughput?.value);
  const thrText=hasUavConfirmedThr?`${fmtBitrateText(sikOv.throughput.value)}${sikOv.total_rx_frames>0?'':' (UAV ACK)'}`:(finite(sikOv.ugv_tx_throughput_bps)?`${fmtBitrateText(sikOv.ugv_tx_throughput_bps)} (UGV TX)`:fmtBitrateText(sikOv.throughput?.value));
  const sikRows=[
    ['Link State',badge(sikLink.state||'NOT MEASURED',linkTone(sikLink.state),sikLink.state==='CONNECTED')],
    ['Frames (Unique/Exp)',sikOv.expected?`${num(sikOv.unique_rx)} / ${num(sikOv.expected)} (${num(sikOv.node_frames)} node · ${num(sikOv.hb_frames)} hb)`:'N/A'],
    ['PDR / PLR',finite(sikOv.pdr?.value)?`${fmtPct(sikOv.pdr.value,2)} / ${fmtPct(sikOv.plr.value,2)}`:'NOT MEASURED'],
    ['Throughput',thrText],
    ['RSSI (UGV / UAV)',sikRssi.valid?`${finite(sikRssi.ugv_rssi_dbm)?num(sikRssi.ugv_rssi_dbm,1)+' dBm':'N/A'} / ${finite(sikRssi.uav_rssi_dbm)?num(sikRssi.uav_rssi_dbm,1)+' dBm':'N/A'}`:'N/A'],
    ['CRC / Frame Err',`${num(sikOv.crc_errors??0)} / ${num(sikOv.framing_errors??0)}`],
  ];
  if (sikOv.ugv_tx_frames) {
    sikRows.push(['UGV TX',`${num(sikOv.ugv_tx_frames)} sent · ${num(sikOv.ugv_tx_deferred)} deferred`]);
  }
  if ((sikLink.uav_ack_count||0) > 0) {
    const primaryUav=(S.summary?.spatial?.uavs&&S.summary.spatial.uavs[0])||{};
    const distTxt=finite(primaryUav.distance_to_ugv_m)?` · ${num(primaryUav.distance_to_ugv_m,1)} m (2D)`:'';
    sikRows.push(['UAV ACK',`${num(sikLink.uav_ack_count)} ACK · Seq #${num(sikLink.confirmed_sik_seq)}${distTxt}`]);
  }
  const owdFoot=finite(sikOv.owd?.value)?`OWD Hop 2: ${num(sikOv.owd.value,1)} ms (GPS UTC · Hop 1 N/A)`:'OWD: NOT MEASURED (UTC unsynced)';
  const sikCard=card('QoS Hop 2 · UGV → UAV','SiK 433 MHz · NetID 80 · 64 kbps ECC',`<div class="card-inner">${details(sikRows)}</div>`,`<button class="btn small subtle" data-view="qos">Detail SiK ${icon('arrow')}</button>`, `<span>${owdFoot}</span>`);
  return `<div class="grid two-columns qos-highlight-grid">${wsnCard}${sikCard}</div>`;
}
function recordingSummarySection() {
  const l=S.live,active=Boolean(l.active);
  const differentSession = Boolean(l.session_id && l.session_id !== S.id);
  const openAction=differentSession?button('Buka data pengujian ini','open-live-session','arrow','small'):'';
  if(!l.session_id){
    return `<section id="recording-brief" class="card page-section"><div class="card-header"><div><h2>Rekaman terakhir</h2><p>Status akuisisi serial UART terakhir dari port UGV atau UAV-01</p></div>${badge('Standby','gray')}</div><div class="card-inner"><p class="small">Belum ada rekaman UART pada sesi runtime ini. Pilih port COM di kiri atas header lalu tekan <strong>Connect</strong> untuk mulai merekam.</p></div></section>`;
  }
  const metrics=`<div class="recording-stats"><div class="recording-stat"><div class="value">${num(l.records)}</div><div class="label">record valid</div></div><div class="recording-stat"><div class="value">${num(l.raw_lines)}</div><div class="label">baris serial mentah</div></div><div class="recording-stat"><div class="value">${num(l.disconnections)}</div><div class="label">koneksi terputus</div></div></div>`;
  const rowsLeft=[['Peran terdeteksi',esc(l.device_role||'Menunggu stream')],[l.transport==='ble'?'Bluetooth BLE':'Port',l.transport==='ble'?`<span class="mono">BLE NUS · ${esc(l.ble_name||l.port||'SANCHAR-UGV-01')}</span>`:`<span class="mono">${esc(l.port||'Menunggu perangkat')} · 115200 baud</span>`],['Data pertama',date(l.first_record_at)],['Data terakhir',date(l.last_record_at)]];
  const rowsRight=[['Status perekaman',esc(stateLabels[l.status] || l.status || 'N/A')],['Waktu selesai',l.ended_at?date(l.ended_at):(active?'Masih berlangsung':'N/A')],['Antrean serial',finite(l.serial_pending_bytes)?num(l.serial_pending_bytes)+' byte':'N/A'],['Antrean indeks',num(l.index_pending_records)],['Selisih relatif clock',finite(l.relative_clock_divergence_s)?num(l.relative_clock_divergence_s,3)+' s (bukan OWD)':'N/A']];
  const pathNote=l.folder?`<div class="recording-path"><strong>Folder data mentah</strong><code>${esc(l.folder)}</code></div>`:'';
  const scopeBadge=differentSession?badge('Sesi berbeda dari tampilan aktif','amber'):'';
  return `<section id="recording-brief" class="card page-section"><div class="card-header"><div><h2>${active?'Perekaman berlangsung':'Rekaman terakhir'} · ${esc(l.name||'Pengujian UGV/UAV')}</h2><p>${esc(l.message||'Arsip serial tersimpan secara lokal (browser dapat ditutup tanpa menghentikan perekaman backend)')}</p></div><div class="recording-head-actions">${scopeBadge}${badge(active?'LIVE':'Arsip',active?'teal':'gray',active)}${openAction}</div></div><div class="card-inner">${metrics}<div class="recording-meta-grid">${details(rowsLeft)}${details(rowsRight)}</div>${pathNote}</div></section>`;
}
function overview() {
  const a=S.summary,o=a.overview,sik=a.sik||{},sikOv=sik.overview||{},sikLink=sik.link||{},sikRssi=sik.rssi?.latest||{};
  const activeThr=activeThroughputValue(o,sikOv);
  const thrFmt=fmtBitrate(activeThr);
  const sikPdr=sikOv.pdr?.value;
  const frameMix = [sikOv.hb_frames, sikOv.node_frames].every(finite) && sikOv.total_rx_frames > 0
    ? `${num(sikOv.hb_frames)} heartbeat · ${num(sikOv.node_frames)} frame data node`
    : '';
  const sikKpiNote=finite(sikPdr)
    ? [frameMix, esc(sikLink.state), 'PLR '+fmtPct(sikOv.plr?.value,2)].filter(Boolean).join(' · ')
    : `${esc(sikLink.state||'NOT MEASURED')}${sikOv.ugv_tx_frames?` · TX ${num(sikOv.ugv_tx_frames)} frm`:''}${sikRssi.valid&&finite(sikRssi.ugv_rssi_dbm)?` · RSSI ${num(sikRssi.ugv_rssi_dbm,1)} dBm`:''}`;
  const pdrTone = finite(o.pdr.value) ? (o.pdr.value >= 95 ? 'teal' : o.pdr.value >= 80 ? 'amber' : 'red') : 'gray';
  const sikTone = finite(sikPdr) ? (sikPdr >= 95 ? 'teal' : sikPdr >= 80 ? 'amber' : 'red') : linkTone(sikLink.state);
  const thrTone = finite(activeThr) ? 'teal' : 'gray';
  const pktTone = o.telemetry > 0 ? 'teal' : 'gray';
  const kpiBand=`<div class="grid kpi-grid">${kpi('Paket teramati',num(o.telemetry),'pkt',`${o.source_role==='UAV'?'SiK RX':'UDP RX'} · ${num(o.observed_nodes)}/3 nodes`,pktTone)}${kpi('WSN PDR',num(o.pdr.value,2),finite(o.pdr.value)?'%':'',finite(o.pdr.value)?`PLR ${fmtPct(100-o.pdr.value,2)} · ${num(o.unique)}/${num(o.expected)}`:'NOT MEASURED · no udp_rx',pdrTone)}${kpi('Throughput',thrFmt.val,thrFmt.unit,finite(o.throughput?.value)?'WSN → UGV unique payload':(finite(activeThr)?(sikLink.source==='UGV_RF_ATI7'||sikLink.source==='UGV_TX'?'SiK TX rate (UGV → UAV)':'SiK RX unique rate'):'NOT MEASURED'),thrTone)}${kpi('SiK PDR',num(sikPdr,2),finite(sikPdr)?'%':'',sikKpiNote,sikTone)}</div>`;
  return heading('Ringkasan pengujian',sourceCaption(),exportActions())
    +mobileMonitorTabs()
    +filters()
    +realLinkPanel(kpiBand)
    +qosDualPanel()
    +`<div class="grid two-columns">${rssiCard()}${sikRssiCard()}</div>`
    +renderMapPanel(a)
    +recordingSummarySection();
}
function activeThroughputValue(o,sikOv) {
  return finite(o?.throughput?.value) ? o.throughput.value : (finite(sikOv?.throughput?.value) ? sikOv.throughput.value : sikOv?.ugv_tx_throughput_bps);
}
function zoneBrief(showDetail=true) {
  const c=S.summary.connectivity,last=c.latest;
  return card('Konektivitas & zona Wi-Fi','Asosiasi Wi-Fi SoftAP (Zone ID 0–7)',last?`<div class="card-inner"><div class="connectivity-stat"><div class="zone-number">${last.wifi_monitor_ok&&last.zone_id>=0?num(last.zone_id):'—'}</div><div><h3>${esc(last.zone_label||'UNKNOWN')}</h3><p>${num(last.station_count)} station · connected mask ${esc(last.connected_mask)} · usable mask ${esc(last.usable_mask)}${last.relayed_via_sik?' · via SiK':''}</p></div></div></div>`:empty('Tidak ada sampel zona','Sesi ini belum memiliki record Wi-Fi Zone Monitor.','connectivity'),showDetail?`<button class="btn small subtle" data-view="connectivity">Detail ${icon('arrow')}</button>`:'');
}
function qosBrief(showDetail=true) {
  const rows=S.summary.qos;
  const nodeCounts = rows.reduce((acc, q) => { acc[q.node_id] = (acc[q.node_id] || 0) + 1; return acc; }, {});
  return card('QoS WSN → UGV per node','Window observasi dibandingkan dengan ringkasan firmware',rows.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel QoS node"><table class="data-table"><thead><tr><th>Node</th><th class="right">Unique / expected</th><th class="right">PDR</th><th class="right">PLR</th><th class="right">Throughput</th><th class="right">Firmware PDR</th></tr></thead><tbody>${rows.map(q=>`<tr><td class="strong"><span class="node-swatch n${q.node_id}" aria-hidden="true"></span> ${esc(q.node_name)}${nodeCounts[q.node_id]>1?`<span class="boot-sub">${esc(String(q.boot_id||'UNKNOWN').slice(0,10))}</span>`:''}</td><td class="right numeric">${num(q.unique)} / ${num(q.expected)}</td><td class="right numeric">${fmtPct(q.pdr.value,2)}</td><td class="right numeric">${fmtPct(q.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(q.throughput?.value)}</td><td class="right numeric">${fmtPct(q.firmware_pdr,2)}</td></tr>`).join('')}</tbody></table></div>`:empty('QoS WSN belum dapat diukur','Tidak ada telemetry udp_rx valid pada sesi/filter ini.','qos'),showDetail?`<button class="btn small subtle" data-view="qos">Detail ${icon('arrow')}</button>`:'', '<span>Perbedaan window impor dan kumulatif firmware dapat menghasilkan PDR berbeda</span>');
}
function sessionsView() {
  return heading('Riwayat pengujian','Setiap sesi menyimpan waktu pengambilan, status rekaman, dan sumber data. Anda dapat mengubah nama atau menghapus log yang tidak diperlukan.',button('Pindai folder results','scan','refresh')+button('Koneksi serial','go-live','play','primary'))+`<div class="session-grid">${S.sessions.map(s=>{
    const isLiveActive=(S.live.active&&S.live.session_id===s.id)||['waiting','recording','reconnecting','stopping','draining'].includes(s.status);
    const noteHtml=s.metadata?.user_notes?`<p class="session-note">${esc(s.metadata.user_notes)}</p>`:'';
    return `<section class="card session-card ${S.id===s.id?'selected':''}"><div class="session-card-top">${badge(s.mode==='live'?'UART CAPTURE':'FILE IMPORT',s.mode==='live'?'teal':'gray')}${sessionBadge(s)}</div><h3>${esc(s.name)}</h3><p class="session-time">${date(s.captured_at)}</p><p class="session-time">Data terakhir: ${s.last_data_at?date(s.last_data_at):'Belum ada record'}</p>${noteHtml}<div class="session-card-bottom"><span>${num(s.record_count)} record logis</span><div class="session-card-actions"><button type="button" class="icon-button" data-session-edit="${s.id}" aria-label="Edit nama ${esc(s.name)}" title="Edit nama &amp; catatan">${icon('edit')}</button><button type="button" class="icon-button session-delete-btn" data-session-delete="${s.id}" aria-label="Hapus sesi ${esc(s.name)}" title="${isLiveActive?'Hentikan perekaman live sebelum menghapus':'Hapus log pengujian'}" ${isLiveActive?'disabled':''}>${icon('trash')}</button><button type="button" class="btn small" data-session="${s.id}" aria-label="Buka sesi ${esc(s.name)}">Buka sesi ${icon('arrow')}</button></div></div></section>`;
  }).join('')||`<section class="card">${empty('Belum ada sesi tersimpan','Sambungkan port COM di kiri atas header atau impor hasil pengujian.','sessions',button('Mulai monitoring','go-live','play','primary'))}</section>`}</div>`;
}
function connectivityView() {
  const c=S.summary.connectivity;
  const chart=chartCard('Timeline zona','Zone ID terkonfirmasi · gap saat observasi tidak valid',[{name:'Zone ID',color:seriesStroke(1),points:c.series.map(p=>[p[0],p[1],p[2]])}],{unit:'zone',min:0,max:7,step:true,yLabel:'Zone ID',slug:'wifi-zone-timeline'});
  const total=Object.values(c.occupancy_seconds).reduce((a,b)=>a+b,0);
  return heading('Konektivitas & zona',sourceCaption(),exportActions())+mobileMonitorTabs()+filters()+realLinkPanel()+`<div class="grid two-columns">${zoneBrief(false)}${card('Durasi zona teramati','Interval valid antar-sampel; tanpa ekstrapolasi akhir',`<div class="card-inner">${Object.entries(c.occupancy_seconds).map(([zone,seconds])=>`<div class="occupancy-bar"><span class="occupancy-label">${ZONES[zone]}</span><div class="occupancy-track"><div class="occupancy-fill" style="width:${total?seconds/total*100:0}%"></div></div><span class="occupancy-value">${num(seconds,1)} s · ${num(total?seconds/total*100:0,1)}%</span></div>`).join('')||'<p class="small">NOT MEASURED · belum ada interval zona yang valid.</p>'}</div>`,'',`<span>Coverage unknown: ${duration(c.unknown_seconds)} · batas gap analisis 3 detik</span>`)}</div><div class="stack">${chart}${rssiCard()}${chartCard('Connected dan usable mask','Bit 1 / 2 / 4 untuk node 1 / 2 / 3',[{name:'Connected',color:seriesStroke(1),points:c.series.map(p=>[p[0],p[3]>=0?p[3]:null,p[2]])},{name:'Usable',color:seriesStroke(2),points:c.series.map(p=>[p[0],p[4]>=0?p[4]:null,p[2]])}],{unit:'mask',min:0,max:7,step:true,yLabel:'Bitmask',slug:'wifi-connected-usable-mask'})}${card('Transisi zona','Diturunkan dari perubahan sampel valid yang berurutan',c.transitions.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel transisi zona"><table class="data-table"><thead><tr><th>Uptime UGV</th><th>Dari</th><th>Ke</th><th>Basis</th></tr></thead><tbody>${c.transitions.map(t=>`<tr><td>${shortTime(t.time)}</td><td>${ZONES[t.old]}</td><td>${ZONES[t.new]}</td><td>${badge('DERIVED','gray')}</td></tr>`).join('')}</tbody></table></div>`:empty('Tidak ada transisi teramati','Data tetap atau belum cukup untuk menunjukkan perubahan zona.','connectivity'))}</div>`;
}
function fmtCorr(val, detail=null) {
  if (detail && (detail.valid || detail.n !== undefined)) return formatCorrSummary(detail, 'id');
  return finite(val) ? `r = ${num(val, 3)}` : 'r = N/A';
}
function wifiRssiPdrSection() {
  const useCorpus=S.rssiPdrScope!=='session'&&S.wifiRssiPdrCorpus?.has_data;
  const src=useCorpus?S.wifiRssiPdrCorpus:(S.summary?.wifi_rssi_pdr||S.wifiRssiPdrCorpus||{});
  const byNode=src.by_node||{};
  const corr=src.correlation||{};
  const series=[1,2,3].flatMap(nid=>{
    const pts=byNode[String(nid)]||[];
    if(!pts.length)return [];
    return [{
      name:`N${nid} ${NODE[nid].name}`,
      color:seriesStroke(nid),
      points:pts.map(p=>[p.rssi_med_dbm,p.pdr_pct,`${p.session_name||'Sesi'} · ${p.unique_rx}/${p.expected_tx} pkt`]),
    }];
  });
  const corrSummary=formatCorrSummary(corr,'id');
  const scopeControls=`<div class="chart-card-actions">
    <div class="seg-toggle" role="group" aria-label="Cakupan data korelasi Wi-Fi RSSI dan PDR">
      <button type="button" class="seg-btn ${useCorpus?'active':''}" data-action="rssi-pdr-scope" data-scope="corpus">Semua Sesi (${num(S.wifiRssiPdrCorpus?.point_count||0)})</button>
      <button type="button" class="seg-btn ${!useCorpus?'active':''}" data-action="rssi-pdr-scope" data-scope="session">Sesi Aktif (${num(S.summary?.wifi_rssi_pdr?.point_count||0)})</button>
    </div>
    ${chartExportBtn()}
  </div>`;
  const perNodeCorr=src.per_node_correlation||{};
  const strip=`<div class="distance-meta-strip">
    <div><span>Korelasi Gabungan (r / &rho; / R&sup2;)</span><strong class="numeric">${esc(corrSummary)}</strong></div>
    <div><span>N1 SHM</span><strong class="numeric">${esc(formatCorrSummary(perNodeCorr['1'],'id'))}</strong></div>
    <div><span>N2 STABILITY</span><strong class="numeric">${esc(formatCorrSummary(perNodeCorr['2'],'id'))}</strong></div>
    <div><span>N3 VICTIM</span><strong class="numeric">${esc(formatCorrSummary(perNodeCorr['3'],'id'))}</strong></div>
  </div>`;
  const chartHtml=correlationChart(series,{
    title:`Korelasi Kekuatan Sinyal Wi-Fi dan PDR (${num(src.point_count||0)} Sesi Node-Boot)`,
    subtitle:useCorpus?`Agregasi ${num(src.session_count||0)} sesi (${num(src.point_count||0)} jendela node-boot · min. ${num(src.min_expected_used||15)} paket)`:'Jendela node-boot pada sesi aktif',
    thresholds:[{axis:'x',value:-80,label:'Ambang usable (−80 dBm)',color:'#004488'}],
    corrObj:corr,
    slug:'wifi-rssi-pdr-correlation',
  });
  const binRows=(src.bins||[]).map(b=>`<tr>
    <td class="strong numeric">${esc(b.label)}</td>
    <td class="right numeric">${num(b.count)}</td>
    <td class="right numeric">${fmtPct(b.pdr_mean,2)}</td>
    <td class="right numeric">&plusmn; ${num(b.pdr_sd,2)}%</td>
  </tr>`).join('');
  return card(
    'Hop 1 · Korelasi Kekuatan Sinyal Wi-Fi (RSSI) dan PDR',
    useCorpus?`Lintas ${num(src.session_count||0)} sesi · ${num(src.point_count||0)} jendela node-boot (ambang usable −80 dBm & zona degradasi < −88 dBm)`:'Sesi aktif · hubungan median Wi-Fi RSSI terhadap PDR observasi UGV',
    `<div class="card-inner">${strip}${chartHtml}${binRows?`<div class="table-wrap" style="margin-top:14px" tabindex="0" role="region" aria-label="Ringkasan interval Wi-Fi RSSI vs PDR"><table class="data-table"><thead><tr><th>Interval RSSI</th><th class="right">Jendela Node-Boot</th><th class="right">Rata-rata PDR</th><th class="right">Simpangan Baku (SD)</th></tr></thead><tbody>${binRows}</tbody></table></div>`:''}</div>`,
    scopeControls
  ).replace('<section class="card">','<section class="card chart-card">');
}
function distanceAnalysisSection() {
  const da = S.summary?.distance_analysis || {};
  const h2 = da.hop2 || {};
  const h1 = da.hop1 || {};
  const blocks = [];

  if (h2.has_data) {
    const ds = h2.distance_stats || {};
    const corr = h2.correlations || {};
    const cDet = h2.correlation_details || {};
    const s2 = h2.series || {};
    const t2 = h2.trend || {};
    const rangeTxt = finite(ds.min) && finite(ds.max) ? `${num(ds.min, 1)} – ${num(ds.max, 1)} m` : 'N/A';
    const d3Stats = h2.distance_3d_stats || {};
    const max3dTxt = finite(d3Stats.max) ? `${num(d3Stats.max, 1)} m` : 'N/A';
    const srcTxt = (h2.distance_sources || []).map(s => s === 'GNSS_TO_MANUAL_UGV_PIN' ? 'Pin Manual UGV (USER PROVIDED)' : 'GNSS ↔ GNSS').join(' · ') || 'GNSS';
    const strip = `<div class="distance-meta-strip">
      <div><span>Rentang Jarak 2D</span><strong class="numeric">${rangeTxt}</strong></div>
      <div><span>Jarak 3D Maks. / Sampel</span><strong class="numeric">${max3dTxt} · ${num(h2.count)}</strong></div>
      <div><span>Korelasi Jarak–RSSI (UGV/UAV)</span><strong class="numeric">${fmtCorr(corr.ugv_rssi, cDet.ugv_rssi)}</strong></div>
      <div><span>Korelasi Jarak–SNR</span><strong class="numeric">${fmtCorr(corr.snr, cDet.snr)}</strong></div>
    </div>`;

    const rssiCard = distanceChartCard(
      'Jarak 2D vs SiK RSSI (Hop 2)',
      'Pelemahan sinyal UGV & UAV 433 MHz seiring bertambahnya jarak',
      [
        {name:'UGV SiK RSSI', color:sikStroke('ugv'), points:s2.ugv_rssi||[], trend:t2.ugv_rssi||[]},
        {name:'UAV SiK RSSI', color:sikStroke('uav'), points:s2.uav_rssi||[], trend:t2.uav_rssi||[], dashed:true},
      ],
      {unit:'dBm', min:-125, max:0, yLabel:'SiK RSSI', correlation:cDet.ugv_rssi, slug:'hop2-distance-rssi'},
      fmtCorr(corr.ugv_rssi, cDet.ugv_rssi)
    );
    const snrCard = distanceChartCard(
      'Jarak 2D vs SiK SNR (Hop 2)',
      'Margin Signal-to-Noise Ratio terhadap jarak Horizontal (m)',
      [{name:'SiK SNR', color:'var(--teal)', points:s2.snr||[], trend:t2.snr||[]}],
      {unit:'dB', min:0, yLabel:'SiK SNR', correlation:cDet.snr, slug:'hop2-distance-snr'},
      fmtCorr(corr.snr, cDet.snr)
    );
    const pdrCard = distanceChartCard(
      'Jarak 2D vs SiK PDR (Hop 2)',
      'Rasio penerimaan frame unik @SIK terhadap jarak 2D',
      [{name:'SiK PDR', color:seriesStroke(1), points:s2.pdr||[], trend:t2.pdr||[]}],
      {unit:'%', min:0, max:105, yLabel:'SiK PDR', correlation:cDet.pdr, slug:'hop2-distance-pdr'},
      fmtCorr(corr.pdr, cDet.pdr)
    );
    const hasH2Owd = (s2.owd || []).some(p => finite(p[1]));
    const rightPerfCard = hasH2Owd
      ? distanceChartCard(
          'Jarak 2D vs OWD Hop 2 (GPS UTC)',
          'One-Way Delay UGV→UAV (NMEA/MAVLink, non-1PPS ±50–150 ms)',
          [{name:'OWD GPS UTC', color:'var(--amber)', points:s2.owd||[], trend:t2.owd||[]}],
          {unit:'ms', min:0, yLabel:'OWD Hop 2', correlation:cDet.owd, slug:'hop2-distance-owd'},
          fmtCorr(corr.owd, cDet.owd)
        )
      : distanceChartCard(
          'Jarak 2D vs SiK Throughput (Hop 2)',
          'Bitrate efektif @SIK terkonfirmasi terhadap jarak 2D (OWD GPS UTC belum ada di log ini)',
          [{name:'SiK Throughput', color:sikStroke('ugv'), points:s2.throughput||[], trend:t2.throughput||[]}],
          {unit:'bit/s', min:0, yLabel:'SiK Throughput', correlation:cDet.throughput, slug:'hop2-distance-throughput'},
          fmtCorr(corr.throughput, cDet.throughput)
        );
    const extraThrCard = hasH2Owd
      ? `<div class="page-section">${distanceChartCard(
          'Jarak 2D vs SiK Throughput (Hop 2)',
          'Bitrate efektif frame @SIK terkonfirmasi UAV terhadap jarak 2D',
          [{name:'SiK Throughput', color:sikStroke('ugv'), points:s2.throughput||[], trend:t2.throughput||[]}],
          {unit:'bit/s', min:0, yLabel:'SiK Throughput', correlation:cDet.throughput, slug:'hop2-distance-throughput'},
          fmtCorr(corr.throughput, cDet.throughput)
        )}</div>`
      : '';

    const binRows = (h2.bins || []).map(b => `<tr>
      <td class="strong numeric">${esc(b.label)}</td>
      <td class="right numeric">${num(b.count)}</td>
      <td class="right numeric">${finite(b.ugv_rssi_mean)?num(b.ugv_rssi_mean,1)+' dBm':'N/A'}</td>
      <td class="right numeric">${finite(b.uav_rssi_mean)?num(b.uav_rssi_mean,1)+' dBm':'N/A'}</td>
      <td class="right numeric">${finite(b.snr_mean)?num(b.snr_mean,1)+' dB':'N/A'}</td>
      <td class="right numeric">${finite(b.pdr_mean)?fmtPct(b.pdr_mean,2):'N/A'}</td>
      <td class="right numeric">${finite(b.throughput_mean)?fmtBitrateText(b.throughput_mean):'N/A'}</td>
      <td class="right numeric">${finite(b.owd_mean)?num(b.owd_mean,1)+' ms':'NOT MEASURED'}</td>
    </tr>`).join('');

    const h2Wrap = card(
      'Hop 2 · Analisis Jarak vs Kualitas SiK 433 MHz (UGV ↔ UAV)',
      `Sumber jarak: ${srcTxt} · korelasi linear (Pearson r) & rata-rata per interval jarak`,
      `<div class="card-inner">${strip}
        <div class="grid two-columns">${rssiCard}${snrCard}</div>
        <div class="grid two-columns" style="margin-top:16px">${pdrCard}${rightPerfCard}</div>
        ${extraThrCard}
        ${binRows?`<div class="table-wrap" style="margin-top:16px" tabindex="0" role="region" aria-label="Ringkasan interval jarak Hop 2"><table class="data-table"><thead><tr><th>Interval Jarak</th><th class="right">Sampel</th><th class="right">UGV RSSI</th><th class="right">UAV RSSI</th><th class="right">SNR</th><th class="right">PDR</th><th class="right">Throughput</th><th class="right">OWD (GPS UTC)</th></tr></thead><tbody>${binRows}</tbody></table></div>`:''}
      </div>`,
      badge(`${num(h2.count)} sampel GNSS`, 'teal')
    );
    blocks.push(h2Wrap);
  }

  const byNode = h1.by_node || {};
  const activeNodes = [1, 2, 3].filter(nid => byNode[String(nid)]?.has_data);
  if (activeNodes.length) {
    const rssiSeries = activeNodes.map(nid => {
      const nData = byNode[String(nid)];
      return {name:`N${nid} ${NODE[nid].name}`, color:seriesStroke(nid), points:nData.series?.rssi||[], trend:nData.trend?.rssi||[]};
    });
    const pdrSeries = activeNodes.map(nid => {
      const nData = byNode[String(nid)];
      return {name:`N${nid} ${NODE[nid].name} PDR`, color:seriesStroke(nid), points:nData.series?.pdr||[], trend:nData.trend?.pdr||[]};
    });
    const h1Corr = h1.correlations || {};
    const h1CDet = h1.correlation_details || {};
    const h1BinRows = (h1.bins || []).map(b => `<tr>
      <td class="strong numeric">${esc(b.label)}</td>
      <td class="right numeric">${num(b.count)}</td>
      <td class="right numeric">${finite(b.rssi_mean)?num(b.rssi_mean,1)+' dBm':'N/A'}</td>
      <td class="right numeric">${finite(b.pdr_mean)?fmtPct(b.pdr_mean,2):'N/A'}</td>
      <td class="right numeric">${finite(b.throughput_mean)?fmtBitrateText(b.throughput_mean):'N/A'}</td>
      <td class="right">NOT MEASURED</td>
    </tr>`).join('');
    const pinBtn = `<button type="button" class="btn small" data-action="map-pin-modal">${icon('map')} Atur Pin Manual Node</button>`;
    blocks.push(card(
      'Hop 1 · Analisis Jarak vs Kualitas Wi-Fi (WSN Node ↔ UGV)',
      'Menggunakan Pin Manual Node (USER PROVIDED) terhadap trajektori GNSS UGV · OWD Hop 1 tetap NOT MEASURED',
      `<div class="card-inner">
        <div class="grid two-columns">
          ${distanceChartCard('Jarak 2D vs Wi-Fi RSSI (Hop 1)','SoftAP 2,4 GHz per node',rssiSeries,{unit:'dBm',min:-110,max:-20,yLabel:'Wi-Fi RSSI',correlation:h1CDet.rssi,slug:'hop1-distance-wifi-rssi'},fmtCorr(h1Corr.rssi,h1CDet.rssi))}
          ${distanceChartCard('Jarak 2D vs Hop 1 PDR (%)','Keandalan paket UDP node terhadap jarak ke UGV',pdrSeries,{unit:'%',min:0,max:105,yLabel:'Hop 1 PDR',correlation:h1CDet.pdr,slug:'hop1-distance-pdr'},fmtCorr(h1Corr.pdr,h1CDet.pdr))}
        </div>
        ${h1BinRows?`<div class="table-wrap" style="margin-top:16px" tabindex="0" role="region" aria-label="Ringkasan interval jarak Hop 1"><table class="data-table"><thead><tr><th>Interval Jarak</th><th class="right">Sampel</th><th class="right">Wi-Fi RSSI</th><th class="right">PDR</th><th class="right">Throughput</th><th class="right">OWD Hop 1</th></tr></thead><tbody>${h1BinRows}</tbody></table></div>`:''}
      </div>`,
      pinBtn,
      `<span>Pin aktif: ${activeNodes.map(n=>'N'+n).join(', ')} (USER PROVIDED) &middot; OWD Hop 1: NOT MEASURED (node tanpa GPS)</span>`
    ));
  } else {
    const unpinnedTxt = (h1.unpinned_nodes || [1, 2, 3]).map(n => `N${n} ${NODE[n]?.name || ''}`).join(', ');
    const pinDesc = h1.has_ugv_positions
      ? `Node WSN (${unpinnedTxt}) belum memiliki GPS sehingga posisi fisiknya belum diketahui. Tandai lokasi Node 1/2/3 lewat <strong>Pin Manual (USER PROVIDED)</strong> agar dashboard otomatis menghitung grafik Jarak 2D vs Wi-Fi RSSI &amp; PDR terhadap trajektori GNSS UGV.`
      : `Belum ada data GPS UGV atau Pin Manual node (${unpinnedTxt}) pada sesi ini. Rekam sesi dengan GPS UGV aktif lalu pasang Pin Manual Node di Peta untuk menganalisis grafik Jarak vs Wi-Fi RSSI Hop 1.`;
    blocks.push(card(
      'Hop 1 · Analisis Jarak Node WSN ↔ UGV (Siap Pin Manual)',
      'Node belum memakai modul GPS — gunakan Pin Manual lokasi titik pengujian',
      `<div class="card-inner">${empty('Menunggu Pin Manual lokasi Node 1/2/3', pinDesc, 'map', `<button type="button" class="btn small primary" data-action="load-default-node-pins">${icon('map')} Muat Pin Node Tersimpan</button> <button type="button" class="btn small" data-action="map-pin-modal">${icon('edit')} Atur Manual</button>`)}</div>`
    ));
  }

  return `<div class="page-section">${blocks.join('</div><div class="page-section">')}</div>`;
}
function qosView() {
  const sik=S.summary.sik||{},sikLink=sik.link||{},sikOv=sik.overview||{},sikSessions=sik.sessions||[],sikRssi=sik.rssi?.latest||{};
  const sikOwdVal=sikOv.owd?.value;
  const hasSikCharts=(sik.series?.throughput?.some(p=>finite(p[1]))||sik.series?.iat?.some(p=>finite(p[1]))||sik.series?.owd?.some(p=>finite(p[1])));
  const sikCharts=hasSikCharts
    ? `<div class="grid two-columns page-section">${chartCard('Throughput SiK Radio (UGV → UAV)','Laju terima frame unik @SIK di UAV',[{name:'SiK Throughput',color:sikStroke('ugv'),points:sik.series.throughput||[]}],{unit:'bit/s',min:0,yLabel:'Throughput',slug:'hop2-sik-throughput'})}${sik.series?.owd?.some(p=>finite(p[1]))?chartCard('OWD Hop 2 · GPS UTC (UGV → UAV)','One-Way Delay NMEA/MAVLink (estimasi non-1PPS)',[{name:'OWD Hop 2',color:'var(--amber)',points:sik.series.owd||[]}],{unit:'ms',min:0,yLabel:'OWD Hop 2',slug:'hop2-sik-owd'}):chartCard('IAT SiK Radio (UGV → UAV)','Selang kedatangan antar-frame unik di UAV',[{name:'SiK IAT',color:sikStroke('iat'),points:sik.series.iat||[]}],{unit:'ms',min:0,yLabel:'IAT SiK',slug:'hop2-sik-iat'})}</div>`
    : '';
  const rssiSummary=sikRssi.valid?`${finite(sikRssi.ugv_rssi_dbm)?num(sikRssi.ugv_rssi_dbm,1):'—'} / ${finite(sikRssi.uav_rssi_dbm)?num(sikRssi.uav_rssi_dbm,1):'—'} dBm`:'N/A';
  const owdInlineTxt=finite(sikOwdVal)?`${num(sikOwdVal,1)} ms (GPS UTC)`:'NOT MEASURED';
  const sikSection=card('Hop 2 · Link SiK Radio 433 MHz (UGV → UAV)',`NetID 80 · 57600 baud UART · 64 kbps Air · ECC ON · RTSCTS=0`,
    `<div class="card-inner">
      <div class="grid four-metrics-inline">
        <div><span>Status Link</span><strong>${badge(sikLink.state||'NOT MEASURED',linkTone(sikLink.state),sikLink.state==='CONNECTED')}</strong></div>
        <div><span>PDR / PLR</span><strong class="numeric">${finite(sikOv.pdr?.value)?`${fmtPct(sikOv.pdr.value,2)} / ${fmtPct(sikOv.plr.value,2)}`:'NOT MEASURED'}</strong></div>
        <div><span>Throughput / OWD</span><strong class="numeric">${fmtBitrateText(sikOv.throughput?.value)} · ${owdInlineTxt}</strong></div>
        <div><span>SiK RSSI (UGV/UAV)</span><strong class="numeric">${rssiSummary}</strong></div>
      </div>
      ${sikSessions.length?`<div class="table-wrap" style="margin-top:16px" tabindex="0" role="region" aria-label="Tabel sesi SiK Radio"><table class="data-table"><thead><tr><th>UGV / UAV Boot</th><th>Seq SiK</th><th class="right">Unique / Exp</th><th class="right">PDR</th><th class="right">PLR</th><th class="right">Throughput</th><th class="right">IAT mean</th><th class="right">Jitter mean</th></tr></thead><tbody>${sikSessions.map(s=>`<tr><td><code>${esc(s.ugv_boot_id||'UNKNOWN')}</code><br><span class="muted small">UAV: ${esc(s.uav_boot_id||'UNKNOWN')}</span></td><td class="numeric">${num(s.first_seq)}–${num(s.last_seq)}</td><td class="right numeric">${num(s.unique)} / ${num(s.expected)}</td><td class="right numeric">${fmtPct(s.pdr.value,2)}</td><td class="right numeric">${fmtPct(s.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(s.throughput?.value)}</td><td class="right numeric">${fmtUnit(s.iat?.mean,1,'ms')}</td><td class="right numeric">${fmtUnit(s.iat_variation?.mean,1,'ms')}</td></tr>`).join('')}</tbody></table></div>`:`<p class="small muted" style="margin-top:14px">${(sikLink.uav_ack_count||0)>0?`Terkonfirmasi ${num(sikLink.uav_ack_count)} ACK dari ${esc(sikLink.uav_id||'UAV-01')} (${esc(sikLink.uav_platform||'RASPI5')}) · Seq SiK #${num(sikLink.confirmed_sik_seq)} · ${num(sikOv.unique_rx)}/${num(sikOv.expected)} frame diterima UAV.`:(sikOv.ugv_tx_frames?`Terekam ${num(sikOv.ugv_tx_frames)} frame TX dari UGV (${num(sikOv.ugv_tx_deferred)} ditunda). ${sikLink.state==='CONNECTED'?'RF link SiK terdeteksi CONNECTED via ATI7; hubungkan USB UAV untuk melihat PDR &amp; unique_RX di sisi penerima.':'Belum ada balasan frame di sisi UAV.'}`:'Belum ada frame SiK Radio (sik_rx / sik_tx) pada sesi ini.')}</p>`}
    </div>`,badge(sikLink.source||'NONE','gray'));

  const syncRows=[
    ['OWD Hop 1 (WSN → UGV)','NOT MEASURED (Node WSN tanpa GPS)'],
    ['OWD Hop 2 (UGV → UAV)',finite(sikOwdVal)?`${num(sikOwdVal,1)} ms · GPS UTC (${num(sikOv.owd?.numerator)} sampel, non-1PPS)`:'NOT MEASURED (menunggu UTC GPS UGV & UAV)'],
    ['Throughput','Bitrate efektif payload unik (bit/s)'],
    ['IAT variation','Bukan OWD jitter RFC 3393'],
  ];

  return heading('Kualitas jaringan',sourceCaption(),exportActions())+mobileMonitorTabs()+filters()+sikSection+sikCharts+`<div class="page-section">${sikRssiCard()}</div>`+`<div class="page-section">${wifiRssiPdrSection()}</div>`+`<div class="page-section">${hop1QosBarChart(S.summary.qos)}</div>`+distanceAnalysisSection()+`<div class="page-section">${sikStreamCard(25)}</div><div class="page-section">${qosBrief(false)}</div><div class="page-section">${card('Hop 1 · Detail metrik WSN → UGV per run dan boot','Tidak menggabungkan sequence antar-boot',S.summary.qos.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel detail QoS WSN ke UGV"><table class="data-table"><thead><tr><th>Node / boot</th><th>Sequence window</th><th class="right">PDR / PLR</th><th class="right">Throughput</th><th class="right">IAT mean</th><th class="right">IAT variation mean</th><th>Cross-check sumber</th></tr></thead><tbody>${S.summary.qos.map(q=>`<tr><td><strong>${q.node_name}</strong><br><code>${esc(q.boot_id||'UNKNOWN')}</code></td><td>${num(q.first_seq)}–${num(q.last_seq)}<br><span class="muted small">${esc(q.clock_basis)}</span></td><td class="right numeric">${fmtPct(q.pdr.value,2)} / ${fmtPct(q.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(q.throughput?.value)}</td><td class="right numeric">${fmtUnit(q.iat.mean,1,'ms')}</td><td class="right numeric">${fmtUnit(q.iat_variation.mean,1,'ms')}</td><td>${badge(q.comparison?.status||'NOT COMPARABLE',q.comparison?.status==='REVIEW_DIFFERENCE'?'amber':'gray')+`<div class="small muted">Logger: ${esc(q.logger_status||'NOT AVAILABLE')}</div>`}</td></tr>`).join('')}</tbody></table></div>`:empty('Metrik WSN belum tersedia','Perlu telemetry udp_rx valid dengan sequence dan timestamp.','qos'))}</div><div class="grid two-columns page-section">${card('Formula PDR, PLR & Throughput','Berlaku konsisten untuk Hop 1 (WSN→UGV) & Hop 2 (SiK UGV→UAV)',`<div class="card-inner"><code class="formula">PDR = unique_RX / (highest_seq − first_seq + 1) × 100   |   PLR = 100 − PDR</code><code class="formula">Throughput = (8 × total_byte_unik) / durasi_observasi_positif   [bit/s]</code><p class="small">Duplicate, OUTSIDE_WINDOW, dan CRC_ERROR tidak menambah unique_RX.</p></div>`)}${card('Waktu & sinkronisasi','Batas interpretasi metrik',`<div class="card-inner">${details(syncRows)}</div>`)}</div>`;
}
function telemetryView() {
  const node=S.filters.node?Number(S.filters.node):S.nodeTab,config=NODE[node]||NODE[1];
  const features=S.summary.features[node]||{};
  const hasAnySamples=Object.values(features).some(pts=>pts.some(p=>finite(p[0])&&finite(p[1])));
  return heading('Telemetry node','Nilai fitur dan decision yang tersedia dari payload UDP UGV atau relay SiK UAV.',exportActions())+mobileMonitorTabs()+filters()+`<div class="node-tabs">${Object.entries(NODE).map(([id,n])=>`<button class="node-tab ${Number(id)===node?'active':''}" data-node-tab="${id}"><span class="node-swatch n${id}" aria-hidden="true"></span>${deviceLogo('node', id, {size: 18, compact: true, showBadge: false})}<span>N${id} · ${n.name}</span></button>`).join('')}</div>${hasAnySamples?`<div class="grid two-columns">${Object.entries(features).map(([name,points])=>chartCard(esc(name),`${config.name} · nilai fitur dari payload`,[{name:config.name,color:seriesStroke(node),points}],{unit:name.endsWith('_hz')?'Hz':name.endsWith('_pct')?'%':name.endsWith('_m_s2')?'m/s²':'nilai sumber',yLabel:name,slug:`node${node}-${name}`})).join('')}</div>`:`<section class="card">${empty(`Belum ada sampel telemetry untuk Node ${node} (${config.name})`,'Sesi atau rentang filter saat ini tidak memuat fitur valid untuk node ini.', 'signal', Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small'):'')}</section>`}`;
}
function latestView() {
  const nodes=S.summary.nodes,snapshots=S.summary.snapshots;
  return heading('Latest-State Buffer','State dan payload terakhir pada RAM buffer UGV atau mirror relay SiK di UAV.',exportActions())+mobileMonitorTabs()+filters()+`<div class="grid three-columns nodes-wide">${nodes.map((n,i)=>`<section class="card node-detail"><div class="node-detail-top">${deviceLogo('node', n.node_id, {size: 26, compact: true, status: n.link_state==='CONNECTED'?(n.data_state==='STALE'?'stale':'available'):(n.link_state==='DISCONNECTED'?'disconnected':'neutral')})}<div><h3>Node ${n.node_id} · ${NODE[n.node_id].name}</h3>${badge(n.data_state||'UNKNOWN',n.data_state==='AVAILABLE'?'teal':n.data_state==='STALE'?'amber':'gray',n.data_state==='AVAILABLE'||n.data_state==='STALE')}</div></div>${details([['Link',esc(n.link_state||'UNKNOWN')],['Memiliki data',n.has_data===true?'Ya':n.has_data===false?'Belum':'Unknown'],['Latest sequence',n.has_data===false?'—':num(n.latest_seq)],['State version',num(n.state_version)],[n.age_is_estimate?'Age estimasi saat RX':'Age sumber',finite(n.age_ms)?num(n.age_ms)+' ms':'N/A'],['Boot ID',`<code>${esc(n.boot_id||'UNKNOWN')}</code>`],['Basis',esc(n.state_basis||'UNKNOWN')],['Payload',esc(n.payload_status||'NOT AVAILABLE')],['UGV run',`<code>${esc(n.ugv_boot_id||'UNKNOWN')}</code>`]])}<button class="btn small" data-node-detail="${i}" aria-label="Lihat payload dan state Node ${n.node_id} ${NODE[n.node_id].name}">${icon('data')} Lihat payload &amp; state</button></section>`).join('')}</div>${card('Cluster snapshots',`${num(snapshots.length)} snapshot terakhir tersedia dalam indeks`,snapshots.length?snapshots.slice().reverse().map((s,idx)=>`<div class="snapshot-row"><div><h3>${esc(s.reason||s.event_type||'Snapshot')}</h3><p>UGV ${esc(s.ugv_boot_id)} · uptime ${shortTime(s.rx_uptime_ms/1000)}</p></div><button class="btn small" data-snapshot="${snapshots.length-1-idx}" aria-label="Buka snapshot ${esc(s.reason||s.event_type||'Snapshot')} uptime ${shortTime(s.rx_uptime_ms/1000)}">Buka snapshot ${icon('arrow')}</button></div>`).join(''):empty('Snapshot belum tersedia','File kosong atau tidak diimpor.','latest'))}`;
}
function eventsView() {
  return heading('Events & Storage',sourceCaption(),exportActions())+filters()+`<div class="grid two-columns">${storageCard()}${qualityCard()}</div>${recordsCard(true)}`;
}
function recordsCard(events=false) {
  const types=events?['sd_status','system_status','ugv_gps','wifi_status','zone_transition','node_state_transition','cluster_snapshot','sik_tx','sik_status','uav_ack','uav_status','uav_ready']:['udp_rx','sik_rx','sik_tx','sik_status','uav_ack','uav_status','uav_ready','ugv_gps','wifi_status','sd_status','system_status','zone_transition','node_state_transition','cluster_snapshot','delivery_status'];
  const activeType=types.includes(S.recordType)?S.recordType:'';
  return card(events?'Event explorer':'Record explorer','Klik baris untuk melihat raw record dan provenance file/baris',`<div class="toolbar"><input id="record-search" type="search" placeholder="Cari node, sequence, event, atau isi JSON…" value="${esc(S.search)}" aria-label="Cari record"><select id="record-type" aria-label="Jenis record"><option value="">Semua jenis record</option>${types.map(t=>`<option value="${t}" ${activeType===t?'selected':''}>${t}</option>`).join('')}</select>${button('Cari','search-records','search','small')}${S.search||activeType?button('Reset','clear-records-filter','refresh','small subtle'):''}</div><div class="table-wrap" tabindex="0" role="region" aria-label="Tabel data, geser untuk kolom lainnya"><table class="data-table"><thead><tr><th>Uptime</th><th>Jenis record</th><th>Sumber / Node</th><th class="table-mobile-hide">Boot</th><th class="right">Seq</th><th>Status / zona</th><th></th></tr></thead><tbody>${S.records.map((r,i)=>`<tr data-record-index="${i}" tabindex="0" aria-label="Buka record ${r._id}"><td class="numeric">${finite(r.rx_uptime_ms)?shortTime(r.rx_uptime_ms/1000):'N/A'}</td><td><code>${esc(r.record_type)}</code></td><td>${esc(r.node_name||(r.record_type==='ugv_gps'?(r.ugv_id||'UGV-01'):null)||(r.uav_id&&r.record_type?.startsWith('uav')?r.uav_id:null)||'—')}</td><td class="table-mobile-hide mono">${esc(r.boot_id||r.ugv_boot_id||r.uav_boot_id||'UNKNOWN')}</td><td class="right numeric">${num(r.sik_seq??r.seq)}</td><td>${badge(r.link_state||r.status||r.fix_type||r.zone_label||r.storage_mode||'SOURCE DATA',linkTone(r.link_state||r.status||r.fix_type))}</td><td>${icon('chevron')}</td></tr>`).join('')||'<tr><td colspan="7"><div class="empty"><h3>Belum ada record sesuai filter</h3><p>Ubah pencarian atau pilih sesi lain.</p></div></td></tr>'}</tbody></table></div><div class="pagination"><span>${S.total?`${num(S.offset+1)}–${num(Math.min(S.offset+50,S.total))} dari ${num(S.total)}`:'0 record'}</span><div class="buttons"><button id="records-page-prev" class="btn small" data-action="page-prev" ${S.offset===0?'disabled':''}>Sebelumnya</button><button id="records-page-next" class="btn small" data-action="page-next" ${S.offset+50>=S.total?'disabled':''}>Berikutnya</button></div></div>`,button('Ekspor CSV','csv-export','download','small subtle'));
}
function dataView() {return heading('Data Explorer','Periksa record canonical dan telusuri ke file sumber. Raw field yang tidak dikenal tetap tersedia.',exportActions())+filters()+recordsCard();}
function compareView() {
  const options = (chosen, other) => `<option value="">Pilih sesi</option>${S.sessions.map(s=>`<option value="${s.id}" ${chosen===s.id?'selected':''} ${other===s.id?'disabled':''}>${sessionLabel(s)}</option>`).join('')}`;
  const rows=S.comparisons;
  const waiting = S.compareIds[0] && S.compareIds[1];
  const placeholder = !waiting
    ? empty('Pilih dua pengujian','Pilih dua sesi berbeda untuk membandingkan metriknya.','compare')
    : S.comparisonError
      ? notice('Perbandingan gagal dimuat. Pilih kembali sesi untuk mencoba lagi. '+esc(S.comparisonError),'error')
      : '<p class="card-inner" role="status">Memuat perbandingan…</p>';
  const metrics=[['Waktu data',s=>date(s.session.captured_at)],['Paket teramati',s=>num(s.overview.telemetry)],['Node teramati',s=>num(s.overview.observed_nodes)],['Cakupan observasi',s=>duration(s.overview.duration.value)],['WSN → UGV PDR',s=>fmtPct(s.overview.pdr.value,2)],['Throughput WSN → UGV',s=>fmtBitrateText(s.overview.throughput?.value)],['SiK UGV → UAV status',s=>esc(s.sik?.link?.state||'NOT MEASURED')],['SiK UGV → UAV PDR',s=>fmtPct(s.sik?.overview?.pdr?.value,2)],['SiK Throughput',s=>fmtBitrateText(s.sik?.overview?.throughput?.value)],['Transisi zona',s=>num(s.overview.zone_transitions)],['Queue dropped maks.',s=>num(s.storage.queue_dropped_max)]];
  return heading('Bandingkan pengujian','Bandingkan ringkasan sesi dengan definisi window yang sama; boot dan sequence tetap terpisah.')+`<div class="compare-pickers"><label>Pengujian pertama<select id="compare-a">${options(S.compareIds[0],S.compareIds[1])}</select></label><label>Pengujian kedua<select id="compare-b">${options(S.compareIds[1],S.compareIds[0])}</select></label></div>`+(rows.length===2?card('Perbandingan sesi','Nilai N/A tetap dipertahankan',`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel perbandingan sesi"><table class="data-table"><thead><tr><th>Metrik</th>${rows.map(s=>`<th>${sessionLabel(s.session)}</th>`).join('')}</tr></thead><tbody>${metrics.map(([name,fn])=>`<tr><td class="strong">${name}</td>${rows.map(s=>`<td>${fn(s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`):`<section class="card">${placeholder}</section>`);
}
function methodologyView() {
  const q=S.docSearch.trim().toLowerCase();
  const chapters=[
    {
      id:'doc-concepts', tag:'Konsep Dasar',
      title:'Degradasi, Tiga Jenis Buffer, & Arsitektur Dua-Hop',
      keywords:'degradasi cliff effect nlos buffer latest-state ram freertos microsd queue xram hm-trp 512 120 chunked pacing hop 1 hop 2 wsn ugv uav rx-only',
      body:`<p>Sistem pemantauan kebencanaan <strong>SANCHAR</strong> dirancang sebagai jaringan relai dua-hop (<strong>WSN → UGV → UAV</strong>) agar tetap andal di lokasi bencana tanpa jaringan seluler maupun listrik. Tabel berikut menjelaskan tiga konsep fondasi sistem:</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Istilah</th><th>Arti Teknis &amp; Konteks Operasional di SANCHAR</th></tr></thead>
        <tbody>
          <tr><td><strong>Degradasi</strong></td><td>Penurunan keandalan komunikasi secara bertahap atau tajam (<em>cliff effect</em>) akibat bertambahnya jarak, penghalang fisik (<strong>NLOS</strong>), interferensi, atau melemahnya sinyal RF. Saat RSSI Wi-Fi turun di bawah <code>&minus;88 dBm</code>, PDR dapat turun drastis ke <code>9,6%–59,8%</code> dan variasi selang kedatangan (<em>jitter</em>) meningkat ke <code>213–1.609 ms</code> meskipun status asosiasi masih tercatat <code>CONNECTED</code>.</td></tr>
          <tr><td><strong>Buffer (3 Lapis)</strong></td><td>Memori penyangga sementara antar-antarmuka berbeda kecepatan. SANCHAR menerapkan <strong>tiga jenis buffer</strong>:<br>
            1. <strong>Latest-State RAM Buffer (UGV):</strong> cache 3 slot di RAM ESP32-S3 yang menyimpan paket JSON valid terakhir dari Node 1, Node 2, dan Node 3 agar informasi tetap tersedia saat node terputus sementara.<br>
            2. <strong>FreeRTOS MicroSD Queue (UGV):</strong> antrean non-blocking berkapasitas record hingga <code>4.096 B</code> sehingga penulisan <code>FULL_LOG</code> ke kartu SD berjalan di <em>task</em> terpisah tanpa memblokir penerimaan UDP maupun pengiriman SiK.<br>
            3. <strong>XRAM Serial Buffer HM-TRP (Radio SiK):</strong> memori internal modul radio sebesar <code>512 B</code>. Karena <code>S14:RTSCTS=0</code> dan <code>S5:ECC=1</code>, pengiriman satu frame <code>615–670 B</code> sekaligus meluap sekitar byte ke-533; UGV mengatasinya dengan <strong>chunked TX non-blocking</strong> (memecah pengiriman per <code>120 B</code> setiap <code>65 ms</code> dengan jeda antar-frame <code>700 ms</code> sehingga okupansi XRAM selalu tertahan <code>&lt; 240 B</code>).</td></tr>
          <tr><td><strong>Hop (Dua-Hop)</strong></td><td>Satu segmen lompatan transmisi nirkabel langsung dari pengirim ke penerima berikutnya:<br>
            &bull; <strong>Hop 1 (<code>WSN → UGV</code>):</strong> Node 1 (<code>SHM</code>), Node 2 (<code>STABILITY</code>), dan Node 3 (<code>VICTIM</code>) mengirim paket UDP <code>1 Hz</code> ke SoftAP <code>UGV_CLUSTER_01</code> (<code>192.168.11.1:5005</code>, Wi-Fi <code>2,4 GHz</code> kanal 6).<br>
            &bull; <strong>Hop 2 (<code>UGV → UAV</code>):</strong> <code>UGV-01</code> meneruskan ringkasan node secara bergiliran (<em>round-robin</em>) dalam frame <code>@SIK|&lt;CRC32_8HEX&gt;|&lt;JSON&gt;\n</code> melalui radio telemetry <strong>Holybro SiK 433 MHz</strong> ke <code>UAV-01</code> yang berjalan <strong>murni RX-only tanpa Wi-Fi/Bluetooth</strong> demi efisiensi daya dan isolasi interferensi.</td></tr>
        </tbody>
      </table></div>
      <div class="docs-pipeline">
        <div class="docs-pipe-step"><strong>1. WSN Nodes (N1–N3)</strong><span>Sampling struktur, stabilitas lereng, dan akustik korban; transmisi JSON UDP 1 Hz.</span></div>
        <div class="docs-pipe-step"><strong>2. UGV-01 (ESP32-S3)</strong><span>SoftAP UDP:5005, SequenceTracker, Zone Monitor 1 Hz, RAM Buffer, MicroSD, &amp; Chunked SiK TX.</span></div>
        <div class="docs-pipe-step"><strong>3. UAV-01 (ESP32 DevKit V1)</strong><span>RX-Only 433 MHz (Wi-Fi/BT mati), validasi IEEE CRC-32, &amp; pelacakan QoS udara.</span></div>
        <div class="docs-pipe-step"><strong>4. SANCHAR Dashboard</strong><span>Akuisisi satu port USB UART aktif (UGV atau UAV) serta analisis arsip CSV/JSONL lokal.</span></div>
      </div>`
    },
    {
      id:'doc-qos', tag:'Metrik Jaringan & RF',
      title:'Glosarium Lengkap Metrik QoS & Kualitas Sinyal RF',
      keywords:'pdr plr throughput iat inter-arrival time jitter rfc 3393 rssi noise floor snr ema alpha multipath owd one-way delay not measured utc ati7',
      body:`<p>Seluruh metrik QoS dihitung secara independen per jendela sesi boot (<code>(node_id, boot_id)</code> pada Hop 1 dan <code>(ugv_boot_id, uav_boot_id)</code> pada Hop 2) tanpa mencampur nomor urut lintas <em>reboot</em>:</p>
      <code class="formula">PDR = unique_RX / (seq_max − seq_min + 1) × 100%   |   PLR = 100% − PDR</code>
      <code class="formula">Throughput = (8 × total_byte_unik) / durasi_observasi_positif (detik)   [bit/s atau kbps]</code>
      <code class="formula">IAT_k = t_k − t_(k−1) [ms]   |   Jitter (iat_jitter_ms) = |IAT_k − IAT_(k−1)| [ms]</code>
      <code class="formula">EMA_baru = (0,25 × RSSI_terkini) + (0,75 × EMA_lama)   |   SNR = RSSI − Noise_Floor [dB]</code>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Metrik</th><th>Satuan &amp; Penjelasan Detail</th></tr></thead>
        <tbody>
          <tr><td><strong>PDR</strong> (<em>Packet Delivery Ratio</em>)</td><td>Rasio keberhasilan penerimaan nomor urut unik dalam jendela observasi aktif. Nilai <code>100%</code> berarti seluruh <code>seq</code> dari awal hingga akhir jendela diterima tanpa celah.</td></tr>
          <tr><td><strong>PLR</strong> (<em>Packet Loss Ratio</em>)</td><td>Persentase paket hilang pada jendela observasi (<code>100% − PDR</code>). Contoh: penerimaan <code>183</code> dari <code>184</code> frame menghasilkan <code>PDR 99,46%</code> dan <code>PLR 0,54%</code>.</td></tr>
          <tr><td><strong>Throughput</strong></td><td>Laju bit muatan bersih unik yang benar-benar diterima aplikasi dibagi durasi observasi aktual (<code>bit/s</code> atau <code>kbps</code>). Berbeda dari <em>air data rate</em> mentah radio SiK (<code>64 kbps</code>) yang masih memuat overhead header <code>@SIK|</code>, CRC-32, koreksi error Golay FEC (<code>ECC=1</code>), chunking <code>120 B</code>, jeda antar-frame <code>700 ms</code>, serta polling <code>ATI7</code>.</td></tr>
          <tr><td><strong>IAT</strong> (<em>Inter-Arrival Time</em>)</td><td>Selang waktu kedatangan antara dua paket valid berurutan (<code>ms</code>). Interval kirim node WSN adalah <code>1.000 ms</code> (median nominal Hop 1 <code>999–1.000 ms</code>); pada Hop 2 (<em>round-robin</em> + chunking + <code>ATI7</code>), median IAT nominal sekitar <code>1.559 ms</code>.</td></tr>
          <tr><td><strong>Jitter</strong> (<code>iat_jitter_ms</code>)</td><td>Variasi absolut selisih dua nilai IAT berurutan (<code>|IAT_k − IAT_{k−1}|</code> dalam <code>ms</code>). Mengukur keteraturan kedatangan paket di penerima, <strong>bukan</strong> variasi delay satu arah RFC 3393.</td></tr>
          <tr><td><strong>RSSI</strong> (<em>Received Signal Strength Indicator</em>)</td><td>Kekuatan sinyal terima dalam skala logaritmik negatif <code>dBm</code> (<strong>makin mendekati <code>0 dBm</code>, sinyal makin kuat</strong>). Pada Wi-Fi Hop 1: <code>&minus;55 dBm</code> sangat kuat, <code>&minus;80 dBm</code> batas minimum <code>usable_mask</code>, dan <code>&lt; &minus;88 dBm</code> zona degradasi tajam. Pada SiK 433 MHz Hop 2 (dari register <code>ATI7</code>), nilai dBm diturunkan dari <code>dBm = raw / 1,9 − 127</code>.</td></tr>
          <tr><td><strong>Noise Floor</strong></td><td>Tingkat derau latar belakang kanal RF dalam <code>dBm</code>. Nilai yang semakin negatif (misalnya <code>&minus;100</code> s.d. <code>&minus;116 dBm</code>) menandakan spektrum radio yang bersih.</td></tr>
          <tr><td><strong>SNR</strong> (<em>Signal-to-Noise Ratio</em>)</td><td>Margin kekuatan sinyal terhadap derau latar (<code>RSSI − Noise Floor</code> dalam <code>dB</code>). SNR tinggi (misalnya <code>78,9 dB</code> pada uji dekat) menunjukkan margin link sangat kuat, sedangkan <code>SNR &approx; 0 dB</code> menandakan sinyal tenggelam di derau latar.</td></tr>
          <tr><td><strong>EMA</strong> (<em>Exponential Moving Average</em>)</td><td>Filter penghalus RSSI Wi-Fi di UGV dengan koefisien <code>Config::RSSI_EMA_ALPHA = 0,25</code> tiap <code>1 detik</code>. Contoh: saat <code>EMA_lama = &minus;78 dBm</code> lalu terjadi fluktuasi <em>multipath</em> sesaat ke <code>&minus;86 dBm</code>, <code>EMA_baru = (0,25 × &minus;86) + (0,75 × &minus;78) = &minus;80,0 dBm</code> — meredam kedipan palsu namun tetap responsif dalam <code>3–4 detik</code> ketika UGV benar-benar menjauh.</td></tr>
          <tr><td><strong>OWD</strong> (<em>One-Way Delay</em>)</td><td>Waktu tempuh satu arah dari pengirim ke penerima. Karena jam internal ESP32 pada Node, UGV, dan UAV hanya memakai <code>millis()</code> lokal sejak boot tanpa sinkronisasi UTC (<code>tx_ts_utc_ms = 0</code>, <code>time_sync_valid = false</code>, belum ada PPS/NTP), <strong>OWD selalu ditetapkan <code>NOT MEASURED</code></strong> demi menjaga integritas ilmiah.</td></tr>
        </tbody>
      </table></div>`
    },
    {
      id:'doc-units', tag:'Standar Notasi',
      title:'Konvensi Baku Satuan: Byte (B) vs bit (b)',
      keywords:'satuan byte bit B b kbps bit/s kiB ukuran paket payload kapasitas memori kecepatan udara',
      body:`<p>Seluruh tampilan dashboard, tabel laporan, dan dokumen teknis SANCHAR membedakan huruf besar <code>B</code> dan huruf kecil <code>b</code> secara ketat:</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Simbol</th><th>Arti &amp; Konversi</th><th>Penggunaan Baku di Sistem SANCHAR</th></tr></thead>
        <tbody>
          <tr><td><code>B</code> (huruf besar)</td><td><strong>Byte</strong> (<code>1 B = 8 bit</code>)</td><td>Dipakai untuk <strong>ukuran paket, panjang frame, dan kapasitas memori/buffer</strong>:<br>
            &bull; Payload UDP Hop 1: <code>367–431 B</code> (sebelum blok GNSS) dan <code>594–670 B</code> (setelah blok <code>data.gnss</code> aditif, batas maksimum <code>1.024 B</code>).<br>
            &bull; Frame SiK Hop 2: <code>sik_node</code> <code>571–670 B</code> dan heartbeat <code>sik_hb</code> <code>269–354 B</code> (batas parser <code>SIK_MAX_FRAME_LEN = 832 B</code>).<br>
            &bull; XRAM serial radio HM-TRP: <code>512 B</code> (dikirim bertahap <code>120 B</code> per chunk).<br>
            &bull; Antrean MicroSD FreeRTOS: <code>4.096 B</code> (<code>4 KiB</code>).<br>
            &bull; Estimasi muatan agregasi ke server pusat: <code>2.033–2.055 B</code> (1 klaster / 3 node) dan <code>3.982–4.026 B</code> (2 klaster / 6 node).</td></tr>
          <tr><td><code>b</code> (huruf kecil)</td><td><strong>bit</strong> (<code>1 bit = 1/8 Byte</code>)</td><td>Dipakai untuk <strong>laju transmisi data (<em>Throughput</em> dan <em>air speed</em>)</strong>:<br>
            &bull; Satuan Throughput: <code>bit/s</code> atau <code>kbps</code> (<em>kilobit per detik</em>, <code>1 kbps = 1.000 bit/s</code>).<br>
            &bull; Laju udara radio SiK (<code>S2:AIR_SPEED</code>): <code>64 kbps</code> (<code>64.000 bit/s &approx; 8.000 B/s</code> sebelum overhead).<br>
            &bull; Rentang Throughput tipikal: Hop 1 <code>2,86–3,44 kbps/node</code> (pre-GNSS) &amp; <code>4,26–5,37 kbps/node</code> (post-GNSS); Hop 2 UAV sekitar <code>2,95–3,67 kbps</code>.</td></tr>
        </tbody>
      </table></div>`
    },
    {
      id:'doc-buffer-zone', tag:'Konektivitas & Buffer',
      title:'Status Kesegaran RAM (STALE) & 5 Langkah Wi-Fi Zone Monitor',
      keywords:'data_state unavailable available stale retensi payload wifi zone monitor zone_id bitmask debounce zone_confirm_polls connected_mask usable_mask trilaterasi indoor positioning',
      body:`<h3>A. Pemisahan Koneksi Fisik &amp; Kesegaran Data RAM Buffer (<code>data_state</code>)</h3>
      <p>UGV memisahkan status asosiasi Wi-Fi (<code>link_state</code>) dari status kesegaran cache di <em>Latest-State RAM Buffer</em> (<code>data_state</code>):</p>
      <ul>
        <li><span class="badge gray">UNAVAILABLE</span> — Sejak UGV menyala (<em>boot</em>), belum pernah ada satu pun paket telemetri valid yang diterima dari node tersebut.</li>
        <li><span class="badge teal"><span class="dot"></span>AVAILABLE</span> — Cache RAM memegang paket valid terbaru yang berumur <strong>kurang dari <code>3.000 ms</code> (<code>&lt; 3 detik</code>)</strong>.</li>
        <li><span class="badge amber"><span class="dot"></span>STALE</span> — Cache RAM sudah pernah berisi data valid, namun <strong>tidak menerima <code>seq</code> baru yang valid selama <code>&ge; 3.000 ms</code> (<code>&ge; 3 detik</code>)</strong>. <strong>Penting:</strong> saat berstatus <code>STALE</code>, payload JSON valid terakhir di RAM <strong>tidak dihapus</strong> dan tetap dapat diteruskan ke snapshot maupun relay SiK; begitu node kembali mengirim <code>seq</code> baru, status otomatis pulih ke <code>AVAILABLE</code>.</li>
      </ul>
      <h3>B. Alur 5 Langkah Wi-Fi Zone Monitor Setiap 1.000 ms (1 Hz)</h3>
      <ol>
        <li><strong>Polling Stasiun SoftAP &amp; Pemetaan IP Statis:</strong> UGV membaca daftar stasiun <code>UGV_CLUSTER_01</code> (<code>esp_wifi_ap_get_sta_list</code> &amp; <code>esp_netif_get_sta_list</code>), mencocokkan IP statis (<code>.11</code>=N1, <code>.12</code>=N2, <code>.13</code>=N3), lalu menetapkan <code>link_state</code> (<code>CONNECTED</code>, <code>DISCONNECTED</code>, atau <code>UNKNOWN</code>) dan membaca <code>rssiDbm</code>.</li>
        <li><strong>Pembaruan RSSI EMA:</strong> jika node terasosiasi, UGV memperbarui <code>rssi_ema_dbm</code> menggunakan bobot <code>&alpha; = 0,25</code>.</li>
        <li><strong>Pembentukan Bitmask Asosiasi (<code>connected_mask</code> / <code>raw_zone_id</code>):</strong> Node 1 menyumbang bit 0 (nilai <code>1</code>), Node 2 bit 1 (nilai <code>2</code>), dan Node 3 bit 2 (nilai <code>4</code>), membentuk tepat 8 kombinasi zona (<code>0–7</code>).</li>
        <li><strong>Konfirmasi Debounce (<code>ZONE_CONFIRM_POLLS = 2</code>):</strong> perubahan <code>raw_zone_id</code> ditampung lebih dulu sebagai kandidat; <code>zone_id</code> resmi baru berubah dan memicu <code>zone_transition</code> + <code>cluster_snapshot</code> apabila pola yang sama bertahan selama <strong>2 siklus polling berturut-turut (<code>&approx; 2 detik</code>)</strong> agar bebas <em>flapping</em> di tepi jangkauan.</li>
        <li><strong>Filter Kelayakan Tautan (<code>usable_mask</code>):</strong> bit node pada <code>usable_mask</code> hanya bernilai <code>1</code> bila memenuhi <strong>tiga syarat sekaligus</strong>: (a) <code>link_state == CONNECTED</code>, (b) <code>data_state == AVAILABLE</code> (<code>&lt; 3 detik</code>), dan (c) <code>rssi_ema_dbm &ge; &minus;80 dBm</code>.</li>
      </ol>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>zone_id</th><th>Biner (N3 N2 N1)</th><th>zone_label</th><th>Komposisi Node Terasosiasi</th></tr></thead>
        <tbody>
          <tr><td><code>0</code></td><td><code>000</code></td><td><code>NO_NODE</code></td><td>Tidak ada node terhubung ke SoftAP UGV</td></tr>
          <tr><td><code>1</code></td><td><code>001</code></td><td><code>NODE1_ONLY</code></td><td>Hanya Node 1 (<code>SHM</code>)</td></tr>
          <tr><td><code>2</code></td><td><code>010</code></td><td><code>NODE2_ONLY</code></td><td>Hanya Node 2 (<code>STABILITY</code>)</td></tr>
          <tr><td><code>3</code></td><td><code>011</code></td><td><code>NODE1_NODE2</code></td><td>Node 1 (<code>SHM</code>) &amp; Node 2 (<code>STABILITY</code>)</td></tr>
          <tr><td><code>4</code></td><td><code>100</code></td><td><code>NODE3_ONLY</code></td><td>Hanya Node 3 (<code>VICTIM</code>)</td></tr>
          <tr><td><code>5</code></td><td><code>101</code></td><td><code>NODE1_NODE3</code></td><td>Node 1 (<code>SHM</code>) &amp; Node 3 (<code>VICTIM</code>)</td></tr>
          <tr><td><code>6</code></td><td><code>110</code></td><td><code>NODE2_NODE3</code></td><td>Node 2 (<code>STABILITY</code>) &amp; Node 3 (<code>VICTIM</code>)</td></tr>
          <tr><td><code>7</code></td><td><code>111</code></td><td><code>ALL_NODES</code></td><td>Ketiga node (N1, N2, N3) terhubung bersamaan</td></tr>
        </tbody>
      </table></div>
      <div class="docs-callout amber"><strong>Batasan Interpretasi Zona Wi-Fi</strong><code>zone_id</code> adalah klasifikasi cakupan asosiasi dan kelayakan tautan Wi-Fi, <strong>bukan</strong> estimasi koordinat posisi maupun trilaterasi <em>indoor positioning</em>, karena RSSI tetap dipengaruhi pantulan lingkungan (<em>multipath</em>) dan orientasi antena.</div>`
    },
    {
      id:'doc-sik-states', tag:'Status Hop 2 & Validasi',
      title:'Status Tautan SiK Radio, Sequence Window, Framing, & Audit QoS',
      keywords:'link_state sik_rf_state waiting connected degraded disconnected 4500 9000 accepted out_of_order duplicate outside_window crc_error framing_error frame_overflow match review_difference',
      body:`<h3>A. Status Link SiK Radio 433 MHz (Sisi UAV-01 vs UGV-01)</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Sisi Perangkat</th><th>Status</th><th>Kondisi &amp; Ambang Waktu Firmware</th></tr></thead>
        <tbody>
          <tr><td rowspan="4"><strong>UAV-01</strong><br><span class="muted small">Berdasarkan <code>last_rx_age_ms</code></span></td><td><span class="badge gray">WAITING</span></td><td>Belum ada satu frame <code>@SIK</code> valid pun yang diterima sejak UAV menyala.</td></tr>
          <tr><td><span class="badge teal"><span class="dot"></span>CONNECTED</span></td><td>Frame valid terakhir berumur <code>&lt; 4.500 ms</code> (<code>&lt; 4,5 detik</code>).</td></tr>
          <tr><td><span class="badge amber"><span class="dot"></span>DEGRADED</span></td><td>Tidak ada frame valid selama <code>4.500–8.999 ms</code> (memberi toleransi jeda non-blocking polling <code>ATI7</code> di UGV sekitar ~2,6 detik tanpa memicu putus palsu).</td></tr>
          <tr><td><span class="badge red"><span class="dot"></span>DISCONNECTED</span></td><td>Tidak ada frame valid selama <code>&ge; 9.000 ms</code> (<code>&ge; 9 detik</code>).</td></tr>
          <tr><td rowspan="2"><strong>UGV-01</strong><br><span class="muted small"><code>sik_rf_state</code> via <code>ATI7</code></span></td><td><span class="badge teal"><span class="dot"></span>CONNECTED</span></td><td>Radio lokal mendeteksi paket masuk dan <code>remote_rssi &gt; 0</code> dari radio pasangan di UAV.</td></tr>
          <tr><td><span class="badge red"><span class="dot"></span>DISCONNECTED</span></td><td>Radio pasangan tidak terdeteksi (hanya derau latar <code>SNR &approx; 0 dB</code> dan <code>remote_rssi = null</code>).</td></tr>
        </tbody>
      </table></div>
      <h3>B. Klasifikasi Sequence Window 32-Bit &amp; Framing Decoder</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Status</th><th>Arti Teknis</th><th>Pengaruh ke Metrik QoS</th></tr></thead>
        <tbody>
          <tr><td><span class="badge teal">ACCEPTED</span></td><td>Header <code>@SIK|</code>, panjang, IEEE CRC-32, dan JSON valid dengan <code>seq</code> baru terurut.</td><td>Menambah <code>unique_RX</code> &amp; memperbarui cache terbaru.</td></tr>
          <tr><td><span class="badge amber">OUT_OF_ORDER</span></td><td>Paket valid tiba tidak berurutan tetapi masih berada di dalam <em>sliding window</em> bitmask 32-bit.</td><td>Menambah <code>unique_RX</code> jika bit sequence belum pernah tercatat.</td></tr>
          <tr><td><span class="badge gray">DUPLICATE</span></td><td>Nomor urut sudah pernah tercatat sebelumnya pada <code>boot_id</code> yang sama.</td><td>Menambah counter duplikat; <strong>tidak</strong> menambah <code>unique_RX</code>.</td></tr>
          <tr><td><span class="badge amber">OUTSIDE_WINDOW</span></td><td>Nomor urut tertinggal lebih dari 32 langkah di belakang <code>highest_seq</code>.</td><td><strong>Tidak</strong> menambah <code>unique_RX</code>.</td></tr>
          <tr><td><span class="badge red">CRC_ERROR</span></td><td>Checksum IEEE CRC-32 8-hex tidak cocok akibat korupsi bit di kanal udara 433 MHz.</td><td>Dibuang demi integritas data; menaikkan <code>crc_errors</code>.</td></tr>
          <tr><td><span class="badge red">FRAMING_ERROR / FRAME_OVERFLOW</span></td><td>Delimiter <code>@SIK|</code> rusak atau panjang baris melampaui <code>SIK_MAX_FRAME_LEN</code> (<code>832 B</code>).</td><td>Dibuang; menaikkan <code>framing_errors</code>.</td></tr>
          <tr><td><span class="badge teal">MATCH</span> / <span class="badge amber">REVIEW_DIFFERENCE</span></td><td>Status validasi silang perhitungan PDR logger Python terhadap ringkasan kumulatif firmware UGV (<code>qos_validation_status</code>).</td><td><code>MATCH</code> bila selisih <code>&le; 0,5</code> poin persentase; <code>REVIEW_DIFFERENCE</code> bila berbeda jendela tangkap awal/akhir.</td></tr>
        </tbody>
      </table></div>`
    },
    {
      id:'doc-rf-arch', tag:'Profil RF & Perangkat',
      title:'Optimasi Kanal RF SiK 433 MHz (S0–S15) & Spesifikasi Node',
      keywords:'sik radio profile s0 s1 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 s12 s13 s14 s15 fhss gfsk 76,8 khz 79,55 khz 33,65 khz shm random forest stability gradient boosting victim transformer gpio16 gpio17 gpio18',
      body:`<h3>Mengapa Konfigurasi <code>S10=20</code> &amp; <code>S15=131</code> Wajib Digunakan?</h3>
      <p>Pada pita frekuensi kerja Indonesia <code>433.050–434.800 kHz</code> (rentang <code>1.750 kHz</code>), jarak antar-kanal loncatan frekuensi (<em>FHSS channel spacing</em>) ditentukan oleh rumus:</p>
      <code class="formula">Channel_Spacing = (MAX_FREQ − MIN_FREQ) / (NUM_CHANNELS + 2)</code>
      <p>Pengaturan bawaan <code>S10=50</code> menghasilkan lebar kanal hanya <code>1.750 / 52 = 33,65 kHz</code> — lebih sempit dari lebar pita modulasi GFSK <code>64 kbps</code> (<code>~76,8 kHz</code>), sehingga kanal saling bertabrakan dan radio gagal sinkron. Dengan menyetel <strong><code>S10=20</code></strong> (lebar kanal <strong><code>79,55 kHz</code></strong>, lebih lebar dari <code>76,8 kHz</code>) dan <strong><code>S15:MAX_WINDOW=131 ms</code></strong>, kedua radio terkunci stabil dengan SNR tinggi.</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Register</th><th>Nilai Aktif</th><th>Register</th><th>Nilai Aktif</th></tr></thead>
        <tbody>
          <tr><td><code>S0:FORMAT</code> / <code>S1:SERIAL_SPEED</code></td><td><code>26</code> / <code>57</code> (57600 baud)</td><td><code>S8:MIN_FREQ</code> / <code>S9:MAX_FREQ</code></td><td><code>433050</code> / <code>434800</code> kHz</td></tr>
          <tr><td><code>S2:AIR_SPEED</code> / <code>S3:NETID</code></td><td><code>64</code> kbps / <code>80</code></td><td><code>S10:NUM_CHANNELS</code> / <code>S11:DUTY_CYCLE</code></td><td><code>20</code> ch / <code>100%</code></td></tr>
          <tr><td><code>S4:TXPOWER</code> / <code>S5:ECC</code></td><td><code>20</code> dBm (100 mW) / <code>1</code> (Golay FEC)</td><td><code>S12:LBT_RSSI</code> / <code>S13:MANCHESTER</code></td><td><code>0</code> / <code>0</code></td></tr>
          <tr><td><code>S6:MAVLINK</code> / <code>S7:OPPRESEND</code></td><td><code>0</code> (Raw Framing) / <code>1</code></td><td><code>S14:RTSCTS</code> / <code>S15:MAX_WINDOW</code></td><td><code>0</code> (Tanpa RTS/CTS) / <code>131</code> ms</td></tr>
        </tbody>
      </table></div>
      <h3>Spesifikasi Perangkat Klaster &amp; Pemetaan Pin</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Unit</th><th>Alamat / Antarmuka</th><th>Fitur Sensor Utama</th><th>Model / Peran Sistem</th></tr></thead>
        <tbody>
          <tr><td><strong>Node 1 · SHM</strong></td><td><code>192.168.11.11</code> · UDP <code>4210</code> · NEO-6M</td><td><code>strain_ue</code>, <code>pressure_kpa</code>, <code>accel_rms_x/y/z_m_s2</code></td><td>Random Forest (kesehatan struktur)</td></tr>
          <tr><td><strong>Node 2 · STABILITY</strong></td><td><code>192.168.11.12</code> · UDP <code>4211</code> · NEO-6M</td><td><code>rainfall_mm_h</code>, <code>slope_deg</code>, <code>soil_moisture_pct</code></td><td>Gradient Boosting (stabilitas tanah/lereng)</td></tr>
          <tr><td><strong>Node 3 · VICTIM</strong></td><td><code>192.168.11.13</code> · UDP <code>4212</code> · NEO-6M</td><td><code>acoustic_rms</code>, <code>acoustic_centroid_hz</code>, <code>vibration_rms</code>, <code>vibration_dominant_hz</code></td><td>Transformer Encoder (deteksi korban)</td></tr>
          <tr><td><strong>UGV-01 · ESP32-S3</strong></td><td>SoftAP <code>192.168.11.1:5005</code> · SiK <code>TX=17, RX=18</code></td><td>MicroSD SPI2 <code>GPIO10–13</code>, NEO-M8N, polling non-blocking <code>ATI7</code></td><td>Gateway klaster, RAM buffer, &amp; pengirim SiK</td></tr>
          <tr><td><strong>UAV-01 · ESP32 DevKit V1</strong></td><td>SiK <code>TX=17</code>, auto-detect <code>RX=16 / 18</code></td><td>Decoder <code>@SIK|CRC32|JSON</code> · output USB <code>UAV_JSON:</code> 115200</td><td>Penerima udara RX-only (Wi-Fi &amp; BT mati)</td></tr>
        </tbody>
      </table></div>`
    },
    {
      id:'doc-sd-gnss', tag:'Penyimpanan & Spasial',
      title:'Ketahanan MicroSD, Fiksasi GNSS/GPS, Baud Rate M8N, & Haversine',
      keywords:'microsd sd_status sd_ready sd_queue_dropped sd_write_errors full_log gnss gps neo-6m neo-m8n fix_valid no_fix 2d 3d user provided measured haversine baud baudrate baud err uart invalid 38400 57600 115200 9600 19200 4800 230400 auto-baud ubx ubx-nav-pvt ubx-nav-dop flight controller pixhawk gps_baud gps_scan gps_diag nvs preferences',
      body:`<h3>Isolasi Task MicroSD (<code>sd_status</code>)</h3>
      <p>Pencatatan <code>FULL_LOG</code> pada UGV dijalankan oleh task FreeRTOS terpisah. Apabila kartu MicroSD belum terpasang atau gagal di-mount (<code>sd_ready = false</code>), UGV menaikkan penghitung <code>sd_queue_dropped</code> atau <code>sd_write_errors</code> secara transparan <strong>tanpa menghentikan penerimaan paket UDP dari node maupun pengiriman radio SiK ke UAV</strong>.</p>
      <h3>Status GNSS &amp; Perhitungan Jarak Peta</h3>
      <ul>
        <li><strong>Status Fiksasi (<code>data.gnss</code>):</strong> <code>fix_valid = true/false</code> dengan tipe <code>NO_FIX</code>, <code>2D</code>, atau <code>3D</code>. Selama modul GPS belum mengunci satelit, posisi ditampilkan jujur sebagai <code>NOT MEASURED</code> (bukan koordinat <code>0, 0</code>).</li>
        <li><strong>Pemisahan Provenance Peta:</strong> Koordinat hasil bacaan NMEA atau UBX diberi label <code>MEASURED (GNSS FIX)</code>, sedangkan titik referensi yang ditandai pengguna melalui dashboard diberi label eksplisit <code>USER PROVIDED (PIN MANUAL)</code> tanpa memodifikasi berkas log mentah.</li>
      </ul>
      <code class="formula">d = 2R · arcsin(√(sin²(Δφ/2) + cos(φ₁)·cos(φ₂)·sin²(Δλ/2)))   [R = 6.371.000 m · Haversine WGS84]</code>
      <h3>Pengaturan &amp; Cara Mengganti Baud Rate GPS UGV (NEO-6M / NEO-M8N Flight Controller)</h3>
      <p>Modul GPS <strong>M8N bawaan Flight Controller</strong> (Pixhawk, ArduPilot, PX4, BN-880, Radiolink) sering menggunakan baud rate <code>38400</code>, <code>57600</code>, atau <code>115200</code> (bukan <code>9600</code>) dan banyak yang dikonfigurasi hanya mengirim frame biner <strong>UBX</strong> (<code>UBX-NAV-PVT</code> + <code>UBX-NAV-DOP</code>) dengan NMEA dimatikan. Firmware ESP32-S3 UGV kini mendukung <strong>Auto-Baud Non-Blocking</strong> serta dekoder <strong>NMEA-0183 + UBX</strong> secara <em>read-only</em> tanpa mengubah konfigurasi EEPROM modul GPS sehingga modul tetap aman dikembalikan ke Flight Controller.</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Baud Rate (UART2)</th><th>Keterangan &amp; Modul Umum</th></tr></thead>
        <tbody>
          <tr><td><code>AUTO</code> (Default)</td><td>Memindai otomatis <code>9600 &rarr; 38400 &rarr; 57600 &rarr; 115200 &rarr; 19200 &rarr; 4800 &rarr; 230400</code> (<code>2,5 detik</code> per kandidat), mengunci saat menerima <code>&ge; 2</code> NMEA atau <code>&ge; 1</code> UBX valid, lalu menyimpannya ke NVS ESP32-S3.</td></tr>
          <tr><td><code>9600</code></td><td>Bawaan pabrik u-blox NEO-6M / NEO-M8N standar NMEA.</td></tr>
          <tr><td><code>38400</code> / <code>57600</code> / <code>115200</code></td><td>Baud rate paling umum pada GPS M8N Flight Controller (ArduPilot/PX4/INAV/Betaflight).</td></tr>
          <tr><td><code>4800</code> / <code>19200</code> / <code>230400</code></td><td>Opsi tambahan untuk modul NMEA lama maupun receiver rate tinggi.</td></tr>
        </tbody>
      </table></div>
      <p><strong>4 Cara Mengganti Baud Rate GPS UGV di Masa Depan:</strong></p>
      <ol>
        <li><strong>Otomatis (<code>AUTO</code>, Tanpa Konfigurasi):</strong> Cukup hubungkan GPS ke <code>UART2</code> (<code>RX=GPIO16</code>, <code>TX=GPIO15</code>, daya <strong><code>5V</code></strong> dan <code>GND</code>). Ketika byte mulai mengalir, firmware mendeteksi baud dan protokol (<code>NMEA</code> / <code>UBX</code>) secara otomatis.</li>
        <li><strong>Langsung dari Dashboard Live (USB maupun BLE):</strong> Saat sesi live UGV aktif, klik tombol <strong>Atur Baud</strong> pada kartu status <code>GPS · UART2 RX16/TX15</code> di halaman <strong>Ringkasan</strong>, pilih <code>AUTO</code> atau angka baud spesifik, lalu klik <strong>Terapkan Baud Rate</strong>.</li>
        <li><strong>Melalui Perintah Serial USB (<code>115200</code>, akhiran <code>\\n</code>) atau BLE NUS RX:</strong> Perubahan langsung aktif dan otomatis tersimpan ke NVS agar tetap diingat setelah reboot.</li>
      </ol>
      <pre class="docs-pre"># Cek baud aktif, protokol (NMEA/UBX), jumlah byte RX, dan error checksum
GPS_DIAG

# Paksa baud rate spesifik (tersimpan di NVS lintas reboot)
GPS_BAUD 38400
GPS_BAUD 57600
GPS_BAUD 115200
GPS_BAUD 9600

# Kembalikan ke mode Auto-Baud atau paksa scan ulang semua kandidat baud sekarang
GPS_BAUD AUTO
GPS_SCAN</pre>
      <ol start="4">
        <li><strong>Melalui Kode Firmware / <code>platformio.ini</code> (Compile-Time Default):</strong> Untuk menetapkan nilai bawaan baru saat <em>flashing</em>, ubah <code>GpsConfig::UART_BAUD</code> dan <code>AUTO_BAUD_DEFAULT</code> di <code>firmware/ugv/esp32s3_ugv/src/main.cpp</code>, atau tambahkan flag build di <code>firmware/ugv/esp32s3_ugv/platformio.ini</code> (<code>-DGPS_UART_BAUD=38400</code> dan opsional <code>-DGPS_AUTO_BAUD_DEFAULT=false</code>), lalu unggah lewat <code>pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM31</code>. Nilai compile-time baru otomatis menyinkronkan NVS pada boot pertama.</li>
      </ol>`
    },
    {
      id:'doc-scenarios', tag:'Metodologi Pengujian',
      title:'Panduan Skenario Eksperimen (E1–E4) & Pembacaan Grafik',
      keywords:'skenario e1 e2 e3 e4 baseline mobilitas los nlos klaster server gap grafik interpolasi',
      body:`<p>Rancangan pengujian lapangan SANCHAR terbagi menjadi empat skenario terstruktur dengan variabel kendali terukur:</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Skenario</th><th>Konfigurasi &amp; Variabel Kendali</th><th>Target Evaluasi Utama</th></tr></thead>
        <tbody>
          <tr><td><strong>E1 · Baseline Nominal</strong></td><td>Ketiga node dan UGV pada jarak referensi dengan sinyal kuat (<code>RSSI &gt; &minus;85 dBm</code>) dan modul GNSS aktif.</td><td>Memverifikasi PDR nominal (target <code>&ge; 95%</code>), Throughput pasca-GNSS, konsistensi IAT <code>~1.000 ms</code>, dan kecocokan firmware vs logger (<code>MATCH</code>).</td></tr>
          <tr><td><strong>E2 · Mobilitas UGV</strong></td><td>Tiga node dipasang tetap dengan cakupan Wi-Fi saling beririsan; UGV bergerak konstan melintasi Fase A (<code>zone_id=1</code>) → Fase B (<code>zone_id=3</code>) → Fase C (<code>zone_id=6</code>).</td><td>Mengukur waktu akuisisi paket pertama saat node baru masuk jangkauan, waktu transisi <code>STALE</code> (<code>&gt; 3 s</code>) saat meninggalkan Node 1, retensi payload RAM, dan akurasi ambang <code>usable_mask &minus;80 dBm</code>.</td></tr>
          <tr><td><strong>E3 · Variasi Jarak LOS vs NLOS</strong></td><td>UGV tetap dengan profil SiK <code>S0–S15</code> dan orientasi antena identik; UAV diuji pada jarak bertingkat di jalur bebas pandang (<strong>LOS</strong>) vs berpenghalang (<strong>NLOS</strong>).</td><td>Memetakan batas jarak operasi efektif Hop 2 berdasarkan PDR, median SNR, RSSI <code>ATI7</code>, serta laju <code>CRC_ERROR</code>.</td></tr>
          <tr><td><strong>E4 · Agregasi Dua Klaster</strong></td><td>Klaster 1 (<code>UGV 1: Node 1–3</code>) dan Klaster 2 (<code>UGV 2: Node 4–6</code>) mengirim secara bergiliran ke UAV untuk diteruskan ke Server Pusat.</td><td>Memvalidasi agregasi 6 sumber tanpa tabrakan kanal (<em>collision</em>) dan memverifikasi ukuran payload UTF-8 JSON (<code>2.033–2.055 B</code> untuk 1 klaster; <code>3.982–4.026 B</code> untuk 2 klaster).</td></tr>
        </tbody>
      </table></div>
      <div class="docs-callout"><strong>Prinsip Kejujuran Visual Grafik Dashboard</strong>Nilai sensor yang tidak tersedia dipertahankan sebagai <code>N/A</code> (tidak pernah diganti angka <code>0</code>), dan celah waktu antar-sampel lebih dari batas kontinuitas otomatis memutus garis grafik sebagai <em>gap</em> nyata tanpa interpolasi semu.</div>`
    },
    {
      id:'doc-at-commands', tag:'AT Command & Diagnostik',
      title:'Fungsi AT Command Radio Telemetri SiK & Perintah Diagnostik USB',
      keywords:'at command +++ ok ati ati2 ati5 ati7 atsx at&w atz ato guard interval eeprom stepSiKLinkPoll non-blocking sik_diag sik_pause sik_apply_433_opt sik_pinscan gps_diag ch9102 ch343 rts reset',
      body:`<p>Modul radio telemetri <strong>Holybro SiK 433 MHz (HM-TRP)</strong> memiliki dua mode operasi pada jalur UART: <strong>Online Data Mode</strong> (transparan meneruskan frame <code>@SIK|CRC32|JSON</code>) dan <strong>AT Command Mode</strong> (membaca statistik RF, memeriksa register <code>S0–S15</code>, serta menulis parameter EEPROM secara terkontrol).</p>
      <h3>A. Mekanisme Masuk/Keluar Mode AT &amp; Daftar Perintah Inti SiK</h3>
      <p>Untuk mencegah data telemetri biasa disalahartikan sebagai perintah, radio SiK mewajibkan <strong>guard interval diam minimal <code>1 detik</code></strong> tanpa byte masuk sebelum mengirim urutan <code>+++</code> (tanpa newline). Setelah radio membalas <code>OK</code>, seluruh perintah berikut dapat dikirim dengan akhiran <code>\\r\\n</code>:</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Perintah AT</th><th>Sifat</th><th>Fungsi Teknis pada Radio Telemetri SiK</th></tr></thead>
        <tbody>
          <tr><td><code>+++</code></td><td>Transisi Mode</td><td>Masuk dari <em>Online Data Mode</em> ke <em>AT Command Mode</em> setelah jeda hening <code>&ge; 1 detik</code>; radio merespons <code>OK</code>.</td></tr>
          <tr><td><code>AT</code></td><td>Read-Only</td><td>Verifikasi jabat tangan (<em>handshake</em>) bahwa modul sudah berada di mode AT (balasan <code>OK</code>).</td></tr>
          <tr><td><code>ATI</code> / <code>ATI2</code></td><td>Read-Only</td><td>Membaca versi firmware SiK radio (<code>ATI</code>) dan tipe board/frekuensi perangkat keras (<code>ATI2</code>).</td></tr>
          <tr><td><code>ATI5</code></td><td>Read-Only</td><td>Menampilkan seluruh tabel register EEPROM aktif <code>S0–S15</code> (baud, air speed, NetID, daya TX, ECC, jumlah kanal, <code>MAX_WINDOW</code>). Wajib dipakai untuk verifikasi pasca-konfigurasi.</td></tr>
          <tr><td><code>ATI7</code></td><td>Read-Only (Kunci RSSI)</td><td>Membaca laporan <strong>RSSI &amp; Noise Floor lokal/remote</strong> (format <code>L/R RSSI: local/remote L/R noise: lnoise/rnoise</code>). Nilai mentah dikonversi ke dBm via <code>dBm = raw / 1,9 &minus; 127</code> dan <code>SNR = RSSI &minus; Noise</code>.</td></tr>
          <tr><td><code>ATS10=20</code>, <code>ATS15=131</code></td><td>Tulis RAM</td><td>Mengubah nilai register sementara di RAM radio (contoh: 20 kanal selebar <code>79,55 kHz</code> dan jendela TDMA <code>131 ms</code>). Belum permanen sebelum <code>AT&amp;W</code>.</td></tr>
          <tr><td><code>AT&amp;W</code></td><td>Tulis EEPROM</td><td>Menyimpan perubahan register <code>S0–S15</code> ke memori permanen EEPROM radio. <strong>Tidak pernah dipanggil saat probe diagnostik <em>read-only</em>.</strong></td></tr>
          <tr><td><code>ATZ</code></td><td>Reboot Radio</td><td>Memulai ulang modul radio agar konfigurasi EEPROM hasil <code>AT&amp;W</code> langsung diterapkan dan keluar kembali ke mode online.</td></tr>
          <tr><td><code>ATO</code></td><td>Keluar AT Mode</td><td>Mengembalikan radio dari <em>AT Command Mode</em> ke <em>Online Data Mode</em>. <strong>Wajib selalu dieksekusi</strong> agar transmisi frame <code>@SIK</code> tidak tertahan di mode perintah.</td></tr>
        </tbody>
      </table></div>
      <h3>B. Polling <code>ATI7</code> Non-Blocking di Firmware UGV (<code>stepSiKLinkPoll</code>)</h3>
      <p>Agar pemantauan RSSI/Noise/SNR SiK tidak mengganggu penerimaan UDP 1 Hz dari tiga node WSN, firmware UGV menjalankan <em>state machine</em> non-blocking tanpa <code>delay()</code> yang menyisipkan siklus singkat <code>ATI7</code> ke dalam alur normal:</p>
      <div class="docs-pipeline">
        <div class="docs-pipe-step"><strong>1. WAIT_PRE_GUARD</strong><span>Menunggu jalur TX UART1 hening minimal 1 detik setelah chunk terakhir terkirim.</span></div>
        <div class="docs-pipe-step"><strong>2. WAIT_OK</strong><span>Mengirim <code>+++</code> lalu menunggu balasan <code>OK</code> dari HM-TRP secara asinkron.</span></div>
        <div class="docs-pipe-step"><strong>3. WAIT_ATI7</strong><span>Mengirim <code>ATI7\\r\\n</code>, mem-parse <code>L/R RSSI</code> &amp; <code>L/R noise</code>, lalu memperbarui <code>sik_rf_state</code>.</span></div>
        <div class="docs-pipe-step"><strong>4. WAIT_ATO</strong><span>Mengirim <code>ATO\\r\\n</code> agar radio segera kembali ke mode online dan memancarkan <code>sik_status</code>.</span></div>
      </div>
      <h3>C. Perintah Diagnostik USB Serial (115200 baud, Akhiran <code>\\n</code>)</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Perintah USB</th><th>Target</th><th>Fungsi Operasional</th></tr></thead>
        <tbody>
          <tr><td><code>SIK_DIAG</code></td><td>UGV &amp; UAV</td><td>Probe <em>read-only</em> otomatis (mencoba baud <code>57600–9600</code>): masuk AT mode, membaca <code>ATI</code>, <code>ATI2</code>, <code>ATI5</code>, <code>ATI7</code>, lalu keluar via <code>ATO</code> tanpa mengubah EEPROM.</td></tr>
          <tr><td><code>SIK_PAUSE</code></td><td>UGV</td><td>Menjeda pengiriman frame SiK dari UGV selama <code>10 detik</code> untuk pengujian diagnostik atau inspeksi kabel tanpa banjir data.</td></tr>
          <tr><td><code>SIK_APPLY_433_OPT</code></td><td>UGV</td><td>Menerapkan profil optimal 433 MHz (<code>ATS10=20</code>, <code>ATS15=131</code>, <code>AT&amp;W</code>, <code>ATZ</code>) lalu memverifikasi ulang lewat <code>ATI5</code>.</td></tr>
          <tr><td><code>SIK_PINSCAN</code></td><td>UAV-01</td><td>Memindai pin GPIO aman secara pasif (mode <code>INPUT</code>) dan mengendus sinyal UART RX untuk memastikan kabel TX radio SiK terhubung ke <code>GPIO16 (RX2)</code> atau <code>GPIO18 (D18)</code>.</td></tr>
          <tr><td><code>GPS_DIAG</code></td><td>UGV</td><td>Menampilkan ringkasan diagnostik receiver GNSS (baud aktif, mode <code>AUTO/MANUAL</code>, protokol <code>NMEA/UBX</code>, byte RX, <code>raw_hex</code>, checksum error, tipe fix, satelit, HDOP).</td></tr>
          <tr><td><code>GPS_BAUD &lt;rate|AUTO&gt;</code></td><td>UGV</td><td>Mengganti baud rate <code>UART2</code> GPS secara langsung (<code>4800</code>, <code>9600</code>, <code>19200</code>, <code>38400</code>, <code>57600</code>, <code>115200</code>, <code>230400</code>, atau <code>AUTO</code>) dan menyimpannya ke NVS.</td></tr>
          <tr><td><code>GPS_SCAN</code></td><td>UGV</td><td>Memicu pemindaian ulang seluruh kandidat baud rate GPS (<code>4800–230400</code>) seketika tanpa reboot UGV.</td></tr>
          <tr><td><code>GPS_PINSCAN</code></td><td>UGV</td><td>Memindai level elektrik (<code>HIGH/LOW/FLOAT</code>) &amp; transisi pulsa pada <code>GPIO16/GPIO15</code> serta pin cadangan; otomatis menukar RX/TX jika sinyal aktif terdeteksi di <code>GPIO15</code>.</td></tr>
          <tr><td><code>GPS_SWAP</code> / <code>GPS_RAW</code> / <code>GPS_INIT_UBX</code></td><td>UGV</td><td>Menukar pin <code>RX/TX UART2</code> (<code>GPIO16&harr;GPIO15</code>), menangkap dump heksadesimal 128 B mentah, atau mengirim aktivasi sementara (<em>RAM-only</em>, EEPROM tidak diubah) <code>UBX-NAV-PVT/DOP</code> + NMEA.</td></tr>
        </tbody>
      </table></div>
      <div class="docs-callout amber"><strong>Catatan Perangkat Keras USB Serial (CH9102 vs CH343)</strong>Jangan mencolokkan USB langsung ke modul radio SiK ketika pin UART-nya sedang terhubung ke ESP32. Pada board UAV dengan chip <strong>CH9102</strong>, setelah <em>flashing</em> mungkin dibutuhkan pulsa reset RTS singkat (<code>dtr=False, rts=True &rarr; 150 ms &rarr; rts=False</code>) agar ESP32 mulai memancarkan stream <code>UAV_JSON:</code>; sedangkan chip <strong>CH343</strong> pada ESP32-S3 UGV dapat dibuka tanpa memicu reset.</div>`
    },
    {
      id:'doc-dashboard-guide', tag:'Panduan Website & UI',
      title:'Panduan Lengkap Fitur Dashboard, Jenis Record Canonical, & Istilah UI',
      keywords:'telemetry_json system_json uav_json ugv_rf_ati7 uav_rx tx_only relay via sik boot_id state_version derived coverage unknown ugv_tx_deferred relative_clock_divergence_s serial_pending_bytes index_pending_records provenance hdop offline grid disconnect pintasan keyboard',
      body:`<p>Bab ini merangkum seluruh fungsi kontrol, penanda sumber data, jenis <em>record</em> di <strong>Data Explorer</strong>, serta istilah antarmuka yang tampil di seluruh 10 halaman dashboard web SANCHAR.</p>
      <h3>A. Prefiks Serial USB &amp; Sumber Status Tautan</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Label / Prefiks di Website</th><th>Arti &amp; Cara Dashboard Membacanya</th></tr></thead>
        <tbody>
          <tr><td><code>TELEMETRY_JSON:</code> / <code>SYSTEM_JSON:</code> / <code>UAV_JSON:</code></td><td>Prefiks baris serial USB <code>115200 baud</code>. Dashboard otomatis mendeteksi peran port aktif sebagai <code>UGV</code>, <code>UAV</code>, atau <code>MIXED</code> dari prefiks ini tanpa konfigurasi manual.</td></tr>
          <tr><td><code>UGV_RF_ATI7</code> / <code>UGV_TX</code> / <code>UAV_RX</code> / <code>TX_ONLY</code></td><td>Asal bukti status link Hop 2: <code>UAV_RX</code> berasal dari frame <code>@SIK</code> yang benar-benar diterima UAV; <code>UGV_RF_ATI7</code> dari polling RSSI <code>ATI7</code> di UGV; <code>TX_ONLY</code>/<code>UGV_TX</code> berarti UGV mengirim frame namun port UAV tidak sedang dipantau.</td></tr>
          <tr><td><code>RELAY VIA SIK</code></td><td>Muncul pada Hop 1 saat dashboard merekam port <strong>UAV-only</strong>: status node/zona Wi-Fi diperoleh dari ringkasan yang direlay UGV lewat radio SiK 433 MHz, bukan tangkapan langsung UDP di UGV.</td></tr>
          <tr><td><code>boot_id</code> / <code>ugv_boot_id</code> / <code>uav_boot_id</code></td><td>Pengenal unik setiap siklus nyala (<em>reboot</em>) perangkat. Nomor urut (<code>seq</code>) tidak pernah dicampur lintas <code>boot_id</code> agar perhitungan PDR/PLR tetap jujur.</td></tr>
          <tr><td><code>state_version</code> &amp; <code>Age estimasi saat RX</code></td><td>Penghitung revisi state di RAM Buffer UGV (<code>Latest-State Buffer</code>) beserta umur paket dalam milidetik saat diterima (atau estimasi umur saat direlay lewat SiK).</td></tr>
          <tr><td><code>DERIVED</code> &amp; <code>Coverage unknown</code></td><td><code>DERIVED</code> pada tabel transisi zona menandakan perubahan diturunkan dari dua sampel valid berurutan; <code>Coverage unknown</code> mencatat total jeda waktu tanpa sampel valid melebihi batas kontinuitas <code>3 detik</code>.</td></tr>
          <tr><td><code>UGV TX / Deferred</code> (<code>ugv_tx_deferred</code>)</td><td>Jumlah frame <code>@SIK</code> yang sudah berhasil dikirim UGV vs frame yang ditunda sementara karena chunked TX atau siklus <code>ATI7</code> masih berlangsung.</td></tr>
          <tr><td><code>Antrean serial</code>, <code>Antrean indeks</code>, &amp; <code>Selisih relatif clock</code></td><td>Metrik kesehatan akuisisi pada kartu <strong>Rekaman terakhir</strong>: byte pending di buffer serial OS, record yang menunggu penulisan ke SQLite, serta selisih laju clock laptop vs <code>millis()</code> ESP32 (<em>drift</em> relatif, <strong>bukan</strong> OWD).</td></tr>
          <tr><td><code>Provenance sumber</code> &amp; <code>Ekspor CSV / JSON / HTML-PDF</code></td><td>Setiap klik baris di <strong>Data Explorer</strong> menampilkan nama berkas asli, nomor record, serta rentang baris sumbernya. Seluruh ekspor mempertahankan berkas mentah tanpa modifikasi.</td></tr>
          <tr><td><code>HDOP</code>, <code>Satelit</code>, &amp; <code>Offline Grid Lokal</code></td><td>Pada <strong>Peta Lokasi Cluster</strong>, <code>HDOP</code> (<em>Horizontal Dilution of Precision</em>) menunjukkan kualitas geometri satelit GNSS (makin kecil makin akurat), dan <code>Offline Grid Lokal</code> menyediakan kanvas grid koordinat tanpa ketergantungan internet.</td></tr>
        </tbody>
      </table></div>
      <h3>B. Daftar 14 Jenis Record Canonical di Data Explorer &amp; Events</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Kelompok</th><th>Jenis Record (<code>record_type</code>)</th><th>Kegunaan Inspeksi</th></tr></thead>
        <tbody>
          <tr><td><strong>Telemetri &amp; Hop 2</strong></td><td><code>udp_rx</code>, <code>sik_rx</code>, <code>sik_tx</code>, <code>sik_status</code>, <code>delivery_status</code></td><td>Paket sensor node di UGV, frame <code>@SIK</code> diterima UAV, transmisi &amp; status RF <code>ATI7</code> dari UGV, serta jejak validasi pengiriman.</td></tr>
          <tr><td><strong>Zona &amp; Buffer</strong></td><td><code>wifi_status</code>, <code>zone_transition</code>, <code>node_state_transition</code>, <code>cluster_snapshot</code></td><td>Polling Zone Monitor 1 Hz, perpindahan zona ter-debounce, transisi <code>AVAILABLE/STALE</code>, dan snapshot gabungan RAM klaster.</td></tr>
          <tr><td><strong>Perangkat &amp; Penyimpanan</strong></td><td><code>sd_status</code>, <code>system_status</code>, <code>ugv_gps</code>, <code>uav_status</code>, <code>uav_ready</code></td><td>Kesehatan kartu MicroSD/queue FreeRTOS, status sistem UGV, fiksasi GNSS NEO-M8N, serta heartbeat &amp; kesiapan boot UAV-01.</td></tr>
        </tbody>
      </table></div>
      <h3>C. Pengaman Operasional &amp; Pintasan Keyboard Dashboard</h3>
      <ul>
        <li><strong>Pengaman 2-Klik <code>Disconnect</code>:</strong> Saat perekaman serial aktif, klik pertama mengubah tombol menjadi <code>Konfirmasi putus?</code> selama <code>4 detik</code> agar pengujian lapangan tidak terhenti karena salah klik. Perekaman tetap berjalan di backend lokal meski tab browser ditutup.</li>
        <li><strong>Pintasan Keyboard Cepat:</strong> Tekan <code>1–5</code> untuk berpindah tab Pantau, <code>T</code> untuk mengganti tema <em>Dark Carbon</em> &harr; <em>Warm Alabaster Light</em>, <code>R</code> untuk memindai ulang port COM (saat offline), <code>/</code> untuk fokus pencarian, <code>&larr; / &rarr; / Enter</code> untuk memeriksa titik sampel grafik tanpa interpolasi, dan <code>?</code> untuk membuka ringkasan pintasan.</li>
      </ul>`
    },
    {
      id:'doc-raspi-uav', tag:'UAV · Raspberry Pi 5',
      title:'Script Python UAV Raspberry Pi 5: Koneksi, SSH, & Eksekusi',
      keywords:'raspberry pi 5 raspi5 uav companion ssh lelasakti 100.118.60.107 sanchar_uav_daemon sik_protocol mavlink_gps distance logger_io mavlink-routerd tcp 5760 ttyAMA0 ftdi ttyUSB0 diag ugv-lat nohup systemd git pull scp',
      body:`<p>Pada konfigurasi UAV companion, seluruh decoding paket <code>@SIK</code>, pembacaan GPS Flight Controller, kalkulasi jarak 2D/3D, serta pengiriman konfirmasi <code>uav_ack</code> balik ke UGV dijalankan oleh layanan Python 3 di <strong>Raspberry Pi 5</strong> (<code>100.118.60.107</code>, direktori kerja <code>/home/lelasakti/sanchar_uav/</code>).</p>
      <h3>A. Arsitektur Antarmuka &amp; Daftar Modul Python</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Komponen / File</th><th>Antarmuka / Lokasi</th><th>Peran &amp; Perilaku Operasional</th></tr></thead>
        <tbody>
          <tr><td><code>sanchar_uav_daemon.py</code></td><td><code>~/sanchar_uav/sanchar_uav_daemon.py</code></td><td>Skrip utama yang membuka radio SiK USB FTDI (<code>57600</code> baud), berlangganan stream GPS MAVLink, mencetak log live terminal, dan mengirim <code>uav_ack</code> (<code>&le; 440 B</code>) balik ke UGV tiap <code>3,0 detik</code> pada celah jeda antar-frame UGV.</td></tr>
          <tr><td><code>sik_protocol.py</code></td><td><code>~/sanchar_uav/sik_protocol.py</code></td><td>Decoder/encoder <code>@SIK|&lt;CRC32_8HEX&gt;|&lt;JSON&gt;\\n</code>, <code>SequenceTracker</code> 32-bit identik C++, kalkulasi QoS Hop 2 (<code>PDR</code>, <code>Throughput</code>, <code>IAT</code>, <code>owd_ms</code> UTC), serta mode probe <code>--diag</code>.</td></tr>
          <tr><td><code>mavlink_gps.py</code></td><td><code>tcp:127.0.0.1:5760</code> (via <code>mavlink-routerd</code>)</td><td>Pembaca MAVLink non-blocking (<code>GPS_RAW_INT</code>, <code>GLOBAL_POSITION_INT</code>, <code>SYSTEM_TIME</code>, <code>VFR_HUD</code>) dengan request rate <code>2 Hz</code>. <strong>Tidak</strong> membuka <code>/dev/ttyAMA0</code> langsung agar tidak bentrok dengan service <code>mavlink-routerd</code>.</td></tr>
          <tr><td><code>distance.py</code> &amp; <code>logger_io.py</code></td><td><code>~/sanchar_uav/logs/uav_&lt;timestamp&gt;/</code></td><td>Menghitung jarak 2D Haversine &amp; 3D slant-range (<code>MSL_DIFF</code> / <code>AGL_REL</code>), lalu menulis <code>serial_raw.jsonl</code>, <code>uav_distance_qos.csv</code>, dan <code>run_manifest.json</code> tanpa menimpa sesi lama.</td></tr>
          <tr><td><code>sanchar-uav.service</code></td><td><code>/etc/systemd/system/sanchar-uav.service</code></td><td>Template unit <code>systemd</code> opsional bila ingin daemon aktif otomatis setelah <code>mavlink-router.service</code> saat Raspi 5 menyala.</td></tr>
        </tbody>
      </table></div>
      <h3>B. Langkah Connect via SSH &amp; Menjalankan Program di Raspi 5</h3>
      <pre class="docs-pre"># 1. Masuk SSH dari terminal/PowerShell laptop
ssh lelasakti@100.118.60.107

# 2. Verifikasi radio SiK FTDI, port FC UART, dan service mavlink-routerd aktif
ls -l /dev/serial/by-id/usb-FTDI* /dev/ttyAMA0
ps aux | grep mavlink-routerd | grep -v grep

# 3. Probe read-only parameter SiK (pastikan S0=26, S6=0, S10=20, S15=131)
python3 ~/sanchar_uav/sanchar_uav_daemon.py --diag

# 4. Jalankan daemon standar (GPS UGV live + GPS FC MAVLink + uav_ack 3 detik)
python3 ~/sanchar_uav/sanchar_uav_daemon.py</pre>
      <h3>C. Variasi Perintah Pengambilan Data, Mode Background, &amp; Penarikan Log</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Kebutuhan Lapangan</th><th>Perintah di Raspberry Pi 5 / Laptop</th></tr></thead>
        <tbody>
          <tr><td>Fallback koordinat UGV (jika GPS UGV masih <code>NO_FIX</code> indoor)</td><td><code>python3 ~/sanchar_uav/sanchar_uav_daemon.py --ugv-lat -7.618234 --ugv-lon 112.846581 --ugv-alt 37.6</code></td></tr>
          <tr><td>Pengujian berdurasi tetap / mode pasif RX-only</td><td>Tambahkan flag <code>--duration 120</code> dan/atau <code>--rx-only</code> (tanpa mengirim <code>uav_ack</code>)</td></tr>
          <tr><td>Tetap berjalan saat terbang meski SSH/Wi-Fi putus</td><td><code>nohup python3 ~/sanchar_uav/sanchar_uav_daemon.py &gt; ~/sanchar_uav/logs/console_latest.log 2&gt;&amp;1 &amp;</code><br>Pantau: <code>tail -f ~/sanchar_uav/logs/console_latest.log</code> &middot; Hentikan aman: <code>pkill -INT -f sanchar_uav_daemon.py</code></td></tr>
          <tr><td>Ambil folder log Raspi 5 ke laptop &amp; impor ke Dashboard</td><td><code>scp -r lelasakti@100.118.60.107:/home/lelasakti/sanchar_uav/logs/uav_* D:\\PA-WSN-UGV-UAV\\results\\raw_data\\</code><br>Lalu impor <code>serial_raw.jsonl</code> lewat tombol <strong>Impor data</strong> di SANCHAR Dashboard.</td></tr>
          <tr><td>Update script dari Git &amp; verifikasi unit test di Raspi 5</td><td><code>cd ~/SANCHAR &amp;&amp; git pull origin main</code> (atau salin file ke <code>~/sanchar_uav/</code>), lalu jalankan <code>python3 -m unittest discover -s ~/sanchar_uav/tests -v</code>.</td></tr>
        </tbody>
      </table></div>`
    },
    {
      id:'doc-ble-wireless', tag:'Koneksi Nirkabel BLE',
      title:'Koneksi Bluetooth BLE 5.0 NUS (UGV ↔ Dashboard Tanpa Kabel USB)',
      keywords:'bluetooth ble 5.0 nimble nordic uart service nus sanchar-ugv-01 bleak winrt 6e400001 usb ble toggle esp_coex_prefer_wifi stream buffer 32768 4096 mtu 517 ubec baterai ble_status ble_on ble_off',
      body:`<p>Agar pemantauan UGV lewat <strong>SANCHAR Dashboard</strong> tidak lagi membutuhkan kabel data USB-C maupun memutus koneksi Wi-Fi internet laptop, ESP32-S3 UGV menyediakan jalur telemetri nirkabel berbasis <strong>Bluetooth Low Energy (BLE 5.0 GATT Nordic UART Service)</strong> dengan nama siaran tetap <strong><code>SANCHAR-UGV-01</code></strong>.</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Parameter BLE</th><th>Konfigurasi Teknis Sistem SANCHAR</th></tr></thead>
        <tbody>
          <tr><td><strong>Layanan &amp; UUID NUS</strong></td><td>Service <code>6E400001-B5A3-F393-E0A9-E50E24DCCA9E</code> &middot; RX Command <code>6E400002-...</code> &middot; TX Notify <code>6E400003-...</code> (MTU diminta hingga <code>517 B</code>, tanpa PIN pairing Windows).</td></tr>
          <tr><td><strong>Koeksistensi Wi-Fi 2,4 GHz</strong></td><td>Firmware mengatur <code>esp_coex_preference_set(ESP_COEX_PREFER_WIFI)</code> sehingga lalu lintas UDP <code>1 Hz</code> dari Node 1–3 ke SoftAP <code>UGV_CLUSTER_01</code> tetap menjadi prioritas utama, sedangkan BLE di laptop berjalan lewat WinRT (<code>bleak</code>) tanpa menyentuh adapter Wi-Fi laptop.</td></tr>
          <tr><td><strong>Buffer &amp; Kapasitas Baris</strong></td><td>Antrean <code>FreeRTOS StreamBuffer</code> non-blocking sebesar <strong><code>32 KiB</code> (<code>32.768 B</code>)</strong> dengan batas panjang baris <strong><code>4.096 B</code></strong> (menampung <code>SYSTEM_JSON:</code> ~250–1.008 B maupun <code>TELEMETRY_JSON:</code> ~1.646–3.497 B secara utuh), dikirim oleh task <code>ble_tx</code> dalam chunk maks <code>240 B</code> setiap <code>8 ms</code>.</td></tr>
          <tr><td><strong>Kontrol UI &amp; Eksklusivitas</strong></td><td>Di bar header kiri atas dashboard tersedia toggle <strong><code>USB | BLE</code></strong>. Kedua mode tidak aktif bersamaan: gunakan <code>BLE</code> saat UGV ditenagai baterai/UBEC <code>5V</code>, dan beralih ke <code>USB</code> bila perlu melakukan upload firmware lewat <code>COM31</code>.</td></tr>
        </tbody>
      </table></div>
      <h3>Langkah Koneksi Nirkabel BLE &amp; Perintah Diagnostik</h3>
      <ol>
        <li>Nyalakan <strong>Bluetooth</strong> pada laptop Windows (<em>Quick Settings</em> <code>Win + A</code> atau <em>Settings &rarr; Bluetooth &amp; devices</em>).</li>
        <li>Pastikan UGV menyala (dari baterai/UBEC <code>5V</code> maupun USB); layanan BLE otomatis aktif saat boot dan langsung menyiarkan <code>SANCHAR-UGV-01</code>.</li>
        <li>Pada header SANCHAR Dashboard, klik segmen <strong><code>BLE</code></strong> untuk memindai <code>GET /api/ble/devices</code>, pastikan target <code>SANCHAR-UGV-01</code> terpilih, lalu klik <strong><code>Connect</code></strong>.</li>
        <li><strong>Perintah Diagnostik BLE (<code>\\n</code>):</strong> kirim <code>BLE_STATUS</code> (mencetak <code>ready</code>, <code>enabled</code>, <code>connected</code>, <code>mtu</code>, <code>enqueued</code>, <code>dropped</code>, <code>tx_bytes</code> ke serial USB), <code>BLE_OFF</code>, atau <code>BLE_ON</code> baik via USB Serial maupun BLE RX.</li>
      </ol>`
    },
    {
      id:'doc-wiring-troubleshoot', tag:'Wiring & Troubleshooting',
      title:'Pemetaan Wiring Hardware & Matriks Troubleshooting Lapangan',
      keywords:'wiring pinout gpio telem sik uart1 uart2 spi microsd neo-m8n neo-6m ftdi ttyAMA0 mavlink-routerd ch343 ch9102 com31 ubec 5v troubleshooting powered_off wsn pdr n/a 1280 4096 at_ok no_fix access denied',
      body:`<h3>A. Referensi Wiring Antar-Modul Perangkat Keras</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Perangkat</th><th>Subsistem / Bus</th><th>Pemetaan Pin &amp; Aturan Kelistrikan</th></tr></thead>
        <tbody>
          <tr><td><strong>UGV · ESP32-S3</strong></td><td>Radio SiK 433 MHz (<code>UART1</code>, <code>57600</code> baud)</td><td><code>GPIO17 (TX1)</code> &rarr; TELEM Pin 2 (<code>RX</code> radio) &middot; <code>GPIO18 (RX1)</code> &larr; TELEM Pin 3 (<code>TX</code> radio)<br>TELEM Pin 1 &rarr; <strong><code>5V</code></strong> (jangan <code>3V3</code>) &middot; Pin 6 &rarr; <code>GND</code> &middot; Pin 4/5 (<code>CTS/RTS</code>) <strong>tidak dihubungkan</strong>.</td></tr>
          <tr><td><strong>UGV · ESP32-S3</strong></td><td>GNSS NEO-6M / M8N FC (<code>UART2</code>, Auto-Baud <code>4800–230400</code>, NMEA &amp; UBX)</td><td><code>GPIO16 (RX2)</code> &larr; <code>TX</code> GNSS &middot; <code>GPIO15 (TX2)</code> &rarr; <code>RX</code> GNSS &middot; <strong><code>5V</code></strong> (wajib untuk modul M8N Flight Controller) &amp; <code>GND</code>. Pin kompas <code>SCL/SDA</code> dibiarkan tidak terhubung.</td></tr>
          <tr><td><strong>UGV · ESP32-S3</strong></td><td>MicroSD (<code>SPI2</code>) &amp; Daya Lapangan</td><td><code>CS = GPIO10</code>, <code>SCK = GPIO12</code>, <code>MOSI = GPIO11</code>, <code>MISO = GPIO13</code>, <code>3V3</code>, <code>GND</code>.<br>USB Serial (<code>CH343</code>) untuk flashing/kabel; UBEC <code>5V</code> untuk operasi nirkabel BLE.</td></tr>
          <tr><td><strong>UAV · Raspberry Pi 5</strong></td><td>Radio SiK + Flight Controller</td><td><strong>SiK 433 MHz:</strong> adaptor USB FTDI langsung ke port USB Raspi 5 (<code>/dev/serial/by-id/usb-FTDI_*</code> @ <code>57600</code>).<br><strong>Flight Controller:</strong> UART GPIO Raspi <code>/dev/ttyAMA0</code> (Pin 8 <code>TXD</code> / Pin 10 <code>RXD</code> + <code>GND</code>) &rarr; <code>mavlink-routerd</code> &rarr; <code>tcp:127.0.0.1:5760</code>.</td></tr>
          <tr><td><strong>UAV-01 · ESP32 DevKit V1</strong></td><td>SiK Cadangan RX-Only (<code>CH9102</code>)</td><td><code>GPIO17 (TX2)</code> &rarr; TELEM Pin 2 (<code>RX</code>) &middot; <code>GPIO16 (RX2)</code> atau <code>GPIO18 (D18)</code> &larr; TELEM Pin 3 (<code>TX</code>, auto-detect saat boot) &middot; <code>5V</code> &amp; <code>GND</code>. Wi-Fi &amp; BT tetap mati.</td></tr>
        </tbody>
      </table></div>
      <div class="docs-callout amber"><strong>Larangan Keras Wiring SiK</strong>Jangan pernah mencolokkan kabel USB langsung ke modul radio SiK ketika pin UART TELEM-nya masih terpasang ke pin GPIO ESP32, karena jalur TX/RX akan saling bertabrakan dan berisiko merusak antarmuka UART.</div>
      <h3>B. Matriks Troubleshooting Cepat (BLE, Raspi 5, SiK, &amp; Dashboard)</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Gejala yang Muncul</th><th>Akar Penyebab</th><th>Langkah Perbaikan Cepat</th></tr></thead>
        <tbody>
          <tr><td>Scan BLE gagal: <code>Bluetooth radio is not powered on</code> (<code>POWERED_OFF</code>)</td><td>Adapter Bluetooth Windows di laptop masih dalam keadaan mati.</td><td>Nyalakan Bluetooth di <em>Quick Settings</em> Windows (<code>Win + A</code>), lalu klik <strong>Scan UGV</strong> atau tekan <code>R</code> di dashboard.</td></tr>
          <tr><td>BLE tersambung &amp; Node tampil <code>CONNECTED</code>, tetapi <strong>WSN PDR</strong> tetap <code>N/A</code></td><td>Firmware UGV masih memakai batas baris lama (<code>1.280 B</code>) sehingga <code>TELEMETRY_JSON:</code> (<code>~1,7 KB</code>) ter-drop sebelum dikirim BLE, sedangkan <code>SYSTEM_JSON:</code> tetap masuk.</td><td>Lepas daya UBEC, hubungkan USB UGV ke <code>COM31</code>, lalu flash firmware terbaru (<code>MAX_LINE_BYTES = 4096 B</code>, <code>32 KiB</code> buffer). Setelah itu pasang kembali UBEC <code>5V</code> dan uji BLE.</td></tr>
          <tr><td>Upload firmware gagal: <code>PermissionError: COM31 Access is denied</code></td><td>Sesi live Dashboard atau Serial Monitor lain masih membuka port <code>COM31</code>.</td><td>Klik <strong>Disconnect</strong> (konfirmasi 2 kali) di header Dashboard atau tutup terminal monitor sebelum menjalankan <code>pio run -t upload</code>.</td></tr>
          <tr><td>ESP32-UAV (<code>CH9102</code>) diam tanpa stream pasca-flashing</td><td>Pin boot/reset <code>CH9102</code> menahan chip hingga ada pulsa RTS reset.</td><td>Buka port memakai pulsa <code>dtr=False, rts=True &rarr; 150 ms &rarr; rts=False</code>, atau tekan tombol fisik <code>EN/RST</code> pada ESP32 DevKit V1.</td></tr>
          <tr><td>Raspi 5: <code>SiK USB serial device not found</code></td><td>Adaptor FTDI belum terbaca atau memakai kabel USB pengisi daya tanpa jalur data.</td><td>Cek <code>ls -l /dev/serial/by-id/* /dev/ttyUSB*</code>; pastikan konektor USB terpasang rapat memakai kabel data.</td></tr>
          <tr><td>Raspi 5: <code>--diag</code> gagal (<code>at_ok=False</code>)</td><td>UGV masih aktif mengirim frame <code>@SIK</code> saat <code>+++</code> dikirim, atau baud radio belum <code>57600</code>.</td><td>Kirim perintah <code>SIK_PAUSE</code> lewat serial <code>COM31</code> untuk mengheningkan TX UGV selama <code>10 detik</code>, lalu jalankan <code>--diag</code> ulang.</td></tr>
          <tr><td><code>fix=NO_FIX(0)</code> atau jarak <code>dist=N/A</code> di Raspi 5 / Peta</td><td>Antena GPS masih indoor atau <code>mavlink-routerd</code> belum aktif, atau GPS UGV belum fix.</td><td>Cek <code>ps aux | grep mavlink-routerd</code> dan uji di ruang terbuka. Untuk jarak uji indoor sementara, pakai flag <code>--ugv-lat --ugv-lon</code> di Raspi 5 atau pin manual pada Peta Dashboard.</td></tr>
          <tr><td>GPS UGV tampil <code>UART Invalid</code> / <code>Baud Err</code></td><td><strong>Jika RX &ge; 16 B:</strong> baud rate modul M8N FC (umumnya <code>38400/57600/115200</code>) tidak cocok atau memakai protokol biner UBX.<br><strong>Jika RX mentok <code>0–1 B</code>:</strong> kabel <code>TX/RX</code> tertukar, tidak tersambung silang, atau modul FC M8N kekurangan daya (memakai <code>3V3</code> bukan <code>5V</code>).</td><td>Pastikan pin <code>TX</code> GPS masuk ke <code>GPIO16 (RX2)</code> dan <code>RX</code> GPS ke <code>GPIO15 (TX2)</code> serta daya dari rel <strong><code>5V</code></strong>. Flash firmware UGV terbaru (Auto-Baud + UBX), atau ubah baud langsung lewat tombol <strong>Atur Baud</strong> / perintah <code>GPS_SCAN</code> / <code>GPS_BAUD 38400</code>.</td></tr>
        </tbody>
      </table></div>`
    },
  ];

  const filtered=q?chapters.filter(c=>(c.title+' '+c.tag+' '+c.keywords+' '+c.body).toLowerCase().includes(q)):chapters;
  if (filtered.length && !filtered.some(c => c.id === S.activeDocId)) {
    S.activeDocId = filtered[0].id;
  }
  const activeIdx = Math.max(0, filtered.findIndex(c => c.id === S.activeDocId));
  const initPct = filtered.length ? Math.round(((activeIdx + 1) / filtered.length) * 100) : 0;
  return heading('Referensi & Glosarium','Glosarium lengkap istilah teknis, rumus QoS, AT command SiK 433 MHz, daemon Raspberry Pi 5, BLE nirkabel, wiring & troubleshooting SANCHAR.',exportActions())
    +`<section class="docs-hero">
      <div class="docs-hero-meta">
        <span class="badge teal"><span class="dot"></span>Node 1–3 · UGV BLE · Raspi 5 UAV</span>
        <span class="badge gray">SiK 433 MHz · NetID 80 · S10=20 / S15=131</span>
        <span class="badge gray">${q ? `Menampilkan ${filtered.length} dari ${chapters.length} Bab` : `${chapters.length} Bab Referensi Teknis`}</span>
      </div>
      <div class="docs-search-wrap">
        ${icon('search')}
        <input id="docs-search" type="search" placeholder="Cari istilah, SSH Raspi, MAVLink, BLE NUS, wiring GPIO, atau troubleshooting (mis. ATI7, ttyAMA0, POWERED_OFF)…" value="${esc(S.docSearch)}" aria-label="Cari di dokumentasi referensi">
      </div>
    </section>
    <div class="docs-layout">
      <aside class="docs-toc" aria-label="Daftar isi dokumentasi">
        <div class="docs-toc-head">
          <div class="docs-toc-label">Daftar Topik (${filtered.length})</div>
          <span class="docs-toc-progress-pct" id="docs-progress-pct">${initPct}%</span>
        </div>
        <div class="docs-progress-track" aria-hidden="true"><div class="docs-progress-fill" id="docs-progress-fill" style="width:${initPct}%"></div></div>
        <nav class="docs-toc-list">
          ${filtered.map((c, idx)=>{
            const isAct = c.id === S.activeDocId;
            const numStr = String(idx + 1).padStart(2, '0');
            return `<button type="button" class="docs-toc-btn ${isAct?'is-active':''}" data-doc-jump="${c.id}" ${isAct?'aria-current="true"':''}><span class="docs-toc-num">${numStr}</span><span class="docs-toc-title">${esc(c.title)}</span><span class="docs-toc-dot" aria-hidden="true"></span></button>`;
          }).join('')}
        </nav>
        <div class="docs-toc-note">Selaras dengan firmware ESP32-S3 UGV, ESP32 DevKit V1 UAV-01, dan seluruh metrik dashboard SANCHAR.</div>
      </aside>
      <div class="docs-main">
        ${filtered.length?filtered.map((c, idx)=>{
          const isAct = c.id === S.activeDocId;
          const numStr = String(idx + 1).padStart(2, '0');
          return `<article id="${c.id}" class="card docs-chapter ${isAct?'is-active':''}">
          <div class="docs-chapter-head"><span class="docs-chapter-num">Bab ${numStr}</span><span class="docs-chapter-tag">${esc(c.tag)}</span><h2>${esc(c.title)}</h2></div>
          ${c.body}
        </article>`;
        }).join(''):`<section class="card">${empty('Topik dokumentasi tidak ditemukan',`Tidak ada topik yang cocok dengan "${esc(S.docSearch)}".`,'search',button('Tampilkan semua topik','clear-docs-search','refresh','small'))}</section>`}
      </div>
    </div>`;
}
let docsSpyRaf = 0;
function applyActiveDocHighlight(activeId, chapters) {
  if (!activeId) return;
  S.activeDocId = activeId;
  const tocButtons = [...document.querySelectorAll('.docs-toc-btn[data-doc-jump]')];
  let activeIndex = 0;
  tocButtons.forEach((btn, i) => {
    const match = btn.dataset.docJump === activeId;
    btn.classList.toggle('is-active', match);
    if (match) {
      btn.setAttribute('aria-current', 'true');
      activeIndex = i;
      const list = btn.closest('.docs-toc-list');
      if (list) {
        const br = btn.getBoundingClientRect(), lr = list.getBoundingClientRect();
        if (br.top < lr.top || br.bottom > lr.bottom) {
          btn.scrollIntoView({block: 'nearest', behavior: 'auto'});
        }
      }
    } else {
      btn.removeAttribute('aria-current');
    }
  });
  chapters.forEach(art => art.classList.toggle('is-active', art.id === activeId));
  const pct = chapters.length ? Math.round(((activeIndex + 1) / chapters.length) * 100) : 0;
  const fill = $('#docs-progress-fill'), pctEl = $('#docs-progress-pct');
  if (fill) fill.style.width = `${pct}%`;
  if (pctEl) pctEl.textContent = `${pct}%`;
}
function syncDocsScrollSpy() {
  if (S.view !== 'methodology') return;
  const chapters = [...document.querySelectorAll('.docs-chapter[id]')];
  if (!chapters.length) return;
  const headerBottom = ($('#header')?.getBoundingClientRect().bottom || 100) + 32;
  const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 28;
  let activeId = chapters[0].id;
  if (nearBottom) {
    activeId = chapters[chapters.length - 1].id;
  } else {
    for (const art of chapters) {
      if (art.getBoundingClientRect().top <= headerBottom) activeId = art.id;
      else break;
    }
  }
  applyActiveDocHighlight(activeId, chapters);
}
window.addEventListener('scroll', () => {
  if (S.view !== 'methodology' || docsSpyRaf) return;
  docsSpyRaf = requestAnimationFrame(() => { docsSpyRaf = 0; syncDocsScrollSpy(); });
}, {passive: true});
window.addEventListener('resize', () => {
  if (S.view === 'methodology') requestAnimationFrame(syncDocsScrollSpy);
});
function render() {
  const active=document.activeElement,id=active?.id,start=active?.selectionStart,end=active?.selectionEnd;
  renderSidebar();renderHeader();renderMpPopover();updateNavigation();
  document.title=`SANCHAR | ${titles[S.view]}`;
  let content='';
  if(S.view==='sessions')content=sessionsView();
  else if(S.view==='methodology')content=methodologyView();
  else if(S.view==='compare')content=compareView();
  else if(S.loading&&!S.summary)content=heading(titles[S.view],'Memuat data pengujian…')+'<div class="grid kpi-grid">'+Array(4).fill('<div class="skeleton"></div>').join('')+'</div><div class="skeleton" style="height:320px"></div>';
  else if(S.error)content=heading('Data belum dapat dibuka','Periksa pesan berikut, lalu coba kembali.')+notice(esc(S.error),'error')+button('Coba lagi','reload','refresh');
  else if(!S.summary)content=heading('Workspace pengujian','Sambungkan UART di kiri atas header atau buka hasil pengujian yang telah direkam.')+`<section class="card">${empty('Belum ada pengujian untuk ditampilkan','Sambungkan port COM di header, impor file log, atau pindai hasil pengujian di results/.','overview',button('Pilih port COM','go-live','play','primary')+button('Pindai results/','scan','refresh'))}</section>`+recordingSummarySection();
  else content=({overview,connectivity:connectivityView,qos:qosView,telemetry:telemetryView,latest:latestView,events:eventsView,data:dataView}[S.view]||overview)();
  if(!chartDrag)patchHTML($('#main'),content);
  if(!chartDrag&&S.view==='overview'&&S.summary){mountMaps(S.summary,{onSavePin:saveSinglePin,onDeletePin:deleteSinglePin});}
  if(!chartDrag&&S.view==='methodology'){requestAnimationFrame(syncDocsScrollSpy);}
  if(id){const restore=document.getElementById(id);if(restore&&!restore.disabled){restore.focus({preventScroll:true});try{restore.setSelectionRange(start,end);}catch{}}}
}
function buildGpsBaudModalHtml(gpsHw) {
  const curBaud = gpsHw?.baud ? String(gpsHw.baud) : '9600';
  const curMode = gpsHw?.baud_mode || 'AUTO';
  const curSelected = curMode === 'AUTO' ? 'AUTO' : curBaud;
  const opts = [
    ['AUTO', 'AUTO (Auto-Detect 4800–230400 baud)'],
    ['4800', '4800 baud (Manual)'],
    ['9600', '9600 baud (Manual · Default NEO-6M/M8N)'],
    ['19200', '19200 baud (Manual)'],
    ['38400', '38400 baud (Manual · Umum FC M8N)'],
    ['57600', '57600 baud (Manual · Umum FC M8N)'],
    ['115200', '115200 baud (Manual · FC High-Rate)'],
    ['230400', '230400 baud (Manual)'],
  ];
  return `<p>Ubah baud rate <code>UART2</code> GPS UGV (<code>RX=GPIO${esc(gpsHw?.rx_gpio??16)}</code>, <code>TX=GPIO${esc(gpsHw?.tx_gpio??15)}</code>) tanpa memutus perekaman live. Pilihan tersimpan di NVS ESP32-S3.</p>
    <div class="recording-meta-grid">
      <div><span>Status GPS</span><strong>${esc(gpsHw?.label||'N/A')}</strong></div>
      <div><span>Baud &amp; Mode Aktif</span><strong class="mono">${esc(curBaud)} (${esc(curMode)})</strong></div>
      <div><span>Protokol / RX</span><strong class="mono">${esc(gpsHw?.protocol||'NONE')} · ${num(gpsHw?.rx_bytes??0)} B</strong></div>
      <div><span>Detail</span><span>${esc(gpsHw?.detail||'—')}</span></div>
    </div>
    <label>Mode / Baud Rate Target
      <select id="gps-baud-select">${opts.map(([v,lbl])=>`<option value="${v}" ${curSelected===v?'selected':''}>${lbl}</option>`).join('')}</select>
    </label>
    <div class="pin-presets">
      <button type="button" class="btn small" data-action="gps-scan-now">${icon('refresh')}<span>Scan Auto-Baud</span></button>
      <button type="button" class="btn small" data-action="gps-pinscan-now">${icon('signal')}<span>Pindai Pin (GPS_PINSCAN)</span></button>
      <button type="button" class="btn small" data-action="gps-swap-now">${icon('link')}<span>Tukar TX/RX (GPS_SWAP)</span></button>
      <button type="button" class="btn small" data-action="gps-diag-now">${icon('info')}<span>Kirim GPS_DIAG</span></button>
    </div>`;
}
async function loadSavedPins() {
  S.savedPins=await api('/api/map/pins/saved');
  return S.savedPins;
}
function resolveSavedPinSource(sourceVal) {
  const sp=S.savedPins||{};
  if(!sourceVal||sourceVal==='default'){
    const def=sp.default_pins||{};
    if(Object.keys(def).length)return {pins:def,label:'Pin Node Default Tersimpan'};
    const fallback=sp.recent_sessions?.[0];
    return {pins:fallback?.map_pins||{},label:fallback?`Sesi ${fallback.name}`:'Belum ada pin tersimpan'};
  }
  if(sourceVal.startsWith('preset:')){
    const name=sourceVal.slice(7);
    return {pins:sp.presets?.[name]?.pins||{},label:`Preset "${name}"`};
  }
  if(sourceVal.startsWith('session:')){
    const sid=sourceVal.slice(8);
    const match=(sp.recent_sessions||[]).find(s=>s.id===sid);
    return {pins:match?.map_pins||{},label:match?`Sesi "${match.name}"`:'Sesi tersimpan'};
  }
  return {pins:{},label:'Pin tersimpan'};
}
function collectPinModalInputs() {
  const pins={};
  for(const row of document.querySelectorAll('[data-pin-row]')){
    const key=row.dataset.pinRow;
    const latRaw=row.querySelector('[data-pin-lat]')?.value.trim()||'';
    const lonRaw=row.querySelector('[data-pin-lon]')?.value.trim()||'';
    const note=row.querySelector('[data-pin-note]')?.value.trim()||'';
    if(!latRaw&&!lonRaw)continue;
    const lat=Number(latRaw),lon=Number(lonRaw);
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<-90||lat>90||lon<-180||lon>180){
      throw new Error(`Koordinat ${key} tidak valid.`);
    }
    pins[key]={lat,lon,note};
  }
  return pins;
}
function populatePinModalInputs(pins, onlyNodes=false) {
  let filled=0;
  document.querySelectorAll('[data-pin-row]').forEach(row=>{
    const key=row.dataset.pinRow;
    if(onlyNodes&&!key.startsWith('node_'))return;
    const item=pins?.[key];
    const latEl=row.querySelector('[data-pin-lat]'),lonEl=row.querySelector('[data-pin-lon]'),noteEl=row.querySelector('[data-pin-note]');
    if(item){
      if(latEl)latEl.value=item.lat??'';
      if(lonEl)lonEl.value=item.lon??'';
      if(noteEl)noteEl.value=item.note||'';
      filled+=1;
    }
  });
  return filled;
}
async function openPinModal(focusKey=null, selectedSource=null) {
  await loadSavedPins().catch(()=>{});
  modal('Pin Referensi Lokasi (USER PROVIDED)',buildPinModalHtml(S.summary,focusKey,S.savedPins),button('Tutup','modal-close')+button('Simpan pin peta','save-map-pins','check','primary'));
  const sel=$('#pin-reuse-source'),delBtn=$('#btn-delete-pin-preset');
  if(sel&&selectedSource&&[...sel.options].some(o=>o.value===selectedSource))sel.value=selectedSource;
  if(delBtn&&sel)delBtn.disabled=!sel.value.startsWith('preset:');
}
async function saveMapPins(pins, toastMsg='Pin lokasi referensi disimpan (USER PROVIDED).') {
  if(!S.id)return;
  await api(`/api/sessions/${S.id}`,{method:'PATCH',body:JSON.stringify({map_pins:pins})});
  await refresh({sessions:false});
  loadSavedPins().catch(()=>{});
  toast(toastMsg);
}
async function saveSinglePin(key, pin) {
  const existing={...(S.summary?.spatial?.manual_pins||{})};
  existing[key]={...pin,source:'USER PROVIDED'};
  await saveMapPins(existing,`Pin ${key} diperbarui di peta (USER PROVIDED).`);
}
async function deleteSinglePin(key) {
  if(!S.id||!key)return;
  const existing={...(S.summary?.spatial?.manual_pins||{})};
  if(!(key in existing))return;
  delete existing[key];
  await saveMapPins(existing,`Pin manual ${key} dihapus.`);
}
async function loadRecords() {
  if(!S.id||!['data','events'].includes(S.view))return;
  const key=recordsKey();
  const query={...S.filters,offset:S.offset,limit:50};if(S.recordType)query.type=S.recordType;if(S.search)query.q=S.search;
  const response=await api(`/api/sessions/${S.id}/records?${new URLSearchParams(query)}`);
  if(key!==recordsKey())return;
  S.records=response.rows;S.total=response.total;
}
function refresh({sessions=true}={}) {
  refreshPending=true;sessionsPending ||= sessions;
  if(refreshPromise)return refreshPromise;
  refreshPromise=(async()=>{
    while(refreshPending){
      refreshPending=false;
      const fetchSessions=sessionsPending;sessionsPending=false;
      let key;
      try{
        if(fetchSessions){
          const [list,live,corpusCorr]=await Promise.all([api('/api/sessions'),api('/api/live'),api('/api/analytics/wifi-rssi-pdr').catch(()=>null)]);
          S.sessions=list;S.live=live;
          if(corpusCorr)S.wifiRssiPdrCorpus=corpusCorr;
          if(!S.id||!list.some(s=>s.id===S.id))S.id=list[0]?.id||null;
        }
        key=selectionKey();
        if(S.id){
          const response=await api(`/api/sessions/${S.id}/analysis?${params()}`);
          if(key!==selectionKey()){refreshPending=true;continue;}
          lastAnalysisAt=Date.now();
          S.summary=response;await loadRecords();
          if(key!==selectionKey()){refreshPending=true;continue;}
        }else S.summary=null;
        S.loading=false;S.error=null;syncUrl();render();
      }catch(error){if(key&&key!==selectionKey()){refreshPending=true;continue;}S.loading=false;S.error=error.message;render();}
    }
  })().finally(()=>{refreshPromise=null;});
  return refreshPromise;
}
function scheduleRefresh({sessions=true,minIntervalMs=0}={}) {
  sessionsPending ||= sessions;
  clearTimeout(refreshTimer);
  const waitMs=minIntervalMs?Math.max(100,minIntervalMs-(Date.now()-lastAnalysisAt)):100;
  refreshTimer=setTimeout(()=>refresh({sessions:sessionsPending}),waitMs);
}
function navigate(view) {
  const changed = S.view !== (titles[view] ? view : 'overview');
  S.view=titles[view]?view:'overview';S.offset=0;S.records=[];
  const eventTypes=['sd_status','system_status','ugv_gps','wifi_status','zone_transition','node_state_transition','cluster_snapshot','sik_tx','sik_status','uav_ack','uav_status','uav_ready'];
  const dataTypes=[...eventTypes,'udp_rx','sik_rx','delivery_status'];
  if(S.view==='events'&&S.recordType&&!eventTypes.includes(S.recordType))S.recordType='';
  if(S.view==='data'&&S.recordType&&!dataTypes.includes(S.recordType))S.recordType='';
  $('#sidebar').classList.remove('open');$('#sidebar-scrim').hidden=true;$('[data-action=menu]')?.setAttribute('aria-expanded','false');updateNavigation();syncUrl();render();
  if(changed && !prefersReducedMotion()){
    const mainEl = $('#main');
    mainEl.classList.remove('view-enter');
    void mainEl.offsetWidth;
    mainEl.classList.add('view-enter');
  }
  if(['events','data'].includes(S.view))loadRecords().then(render).catch(e=>toast(e.message));
  $('#main').focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});
}
async function refreshPorts({silent=false}={}) {
  S.portsRefreshing = true;
  if (!silent) renderHeader();
  try{
    S.ports=await api('/api/serial/ports');
    if (!silent) toast(S.ports.length ? `${S.ports.length} port COM terdeteksi.` : 'Tidak ada port COM terdeteksi.');
  }catch(e){if(!silent)toast(e.message);}
  finally{
    setTimeout(() => { S.portsRefreshing = false; renderHeader(); }, silent ? 0 : 280);
  }
}
async function scanBleDevices({silent=false}={}) {
  if (S.bleScanning) return;
  S.bleScanning = true;
  renderHeader();
  try{
    S.bleDevices = await api('/api/ble/devices');
    const sanchar = S.bleDevices.find(d => d.is_sanchar);
    if (sanchar && (!S.form.blePort || !S.bleDevices.some(d => d.device === S.form.blePort))) {
      S.form.blePort = sanchar.device;
    }
    if (!silent) {
      toast(S.bleDevices.length ? `${S.bleDevices.length} perangkat BLE ditemukan.` : 'Belum ada perangkat SANCHAR BLE terdeteksi.');
    }
  }catch(e){
    if (!silent) toast(e.message);
  }finally{
    S.bleScanning = false;
    renderHeader();
  }
}
function modal(title,body,actions='') {$('#modal').innerHTML=`<div class="modal-header"><h2 id="modal-title">${title}</h2><button class="icon-button" data-action="modal-close" aria-label="Tutup dialog">${icon('close')}</button></div><div class="modal-body">${body}</div>${actions?`<div class="modal-actions">${actions}</div>`:''}`;if(!$('#modal').open)$('#modal').showModal();}
function rawModal(title,record,actions='') {
  if(!record)return;
  const sources=record._sources||[];
  const clean={...record};delete clean._sources;
  modal(title,`${sources.length?`<div class="record-sources"><strong>Provenance sumber</strong>${sources.map(s=>`${esc(s.name)} · record ${s.row_index} · baris ${s.line_start}–${s.line_end}<br>`).join('')}</div>`:''}<pre id="raw-detail"></pre>`,actions);
  $('#raw-detail').textContent=JSON.stringify(clean,null,2);
}
function shortcutsModal() {
  const rows = [
    ['1 – 5', 'Buka halaman Pantau (Ringkasan, Konektivitas, QoS, Telemetry, Latest-State)'],
    ['T', 'Ganti tampilan Dark Carbon ↔ Warm Alabaster Light'],
    ['R', 'Muat ulang daftar port COM serial (saat offline)'],
    ['/', 'Fokus pencarian di Referensi & Glosarium atau Data Explorer'],
    ['← / → / Enter', 'Geser dan periksa sampel titik grafik saat grafik terfokus'],
    ['Esc', 'Tutup dialog, popover opsi serial, atau navigasi mobile'],
  ];
  modal('Pintasan keyboard SANCHAR',`<p>Gunakan pintasan berikut untuk inspeksi cepat tanpa berpindah tangan dari keyboard.</p><div class="shortcut-list">${rows.map(([keys,desc])=>`<div class="shortcut-row"><span>${esc(desc)}</span><span class="shortcut-keys"><kbd class="kbd-pill">${esc(keys)}</kbd></span></div>`).join('')}</div>`,button('Tutup','modal-close',null,'small primary'));
}
async function watchJob(identifier) {
  clearTimeout(jobTimer);
  try{
    const job=await api('/api/jobs/'+identifier);S.job=job;
    const banner=$('#job-banner');banner.hidden=false;
    banner.innerHTML=`<span class="spinner"></span><span>${esc({uploading:'Mengunggah',queued:'Menunggu pemrosesan',extracting:'Memeriksa ZIP',indexing:'Memvalidasi dan mengindeks',completed:'Impor selesai',failed:'Impor gagal'}[job.status]||job.status)} · ${num(job.records||0)} representasi record diproses</span>`;
    if(job.status==='completed'){banner.hidden=true;if(job.session_id)S.id=job.session_id;await refresh();toast('Data pengujian telah tersedia dalam riwayat.');}
    else if(job.status==='failed'){banner.hidden=true;toast(job.error);}
    else jobTimer=setTimeout(()=>watchJob(identifier),600);
  }catch(e){toast(e.message);}
}
async function uploadFiles(files) {
  if(!files.length)return;
  $('#modal').close();
  try{
    const job=await api('/api/imports',{method:'POST',body:JSON.stringify({name:files[0].webkitRelativePath?.split('/')[0]||files[0].name.replace(/\.(zip|csv|jsonl|json)$/i,'')})});
    const banner=$('#job-banner');banner.hidden=false;
    let i=0;
    for(const file of files){if(!/\.(zip|csv|jsonl|json)$/i.test(file.name))continue;banner.innerHTML=`<span class="spinner"></span><span>Mengunggah ${++i}/${files.length} · ${esc(file.name)}</span>`;await api(`/api/imports/${job.id}?name=${encodeURIComponent(file.webkitRelativePath||file.name)}`,{method:'PUT',body:file,headers:{'Content-Type':'application/octet-stream'}});}
    await api(`/api/imports/${job.id}/complete`,{method:'POST',body:'{}'});await watchJob(job.id);
  }catch(e){$('#job-banner').hidden=true;toast(e.message);}
}
function exportMenu() {if(!S.id)return toast('Pilih pengujian terlebih dahulu.');modal('Ekspor pengujian','<p>Ekspor menggunakan sesi dan filter aktif. File sumber dipertahankan. Laporan HTML dapat dicetak atau disimpan sebagai PDF melalui browser.</p><div class="import-options"><button class="import-option" data-action="figures-zip-export">'+icon('qos')+'<strong>Paket Grafik Akademik (.zip)</strong><span>PDF vektor / Matplotlib + potongan kode LaTeX BAB 4</span></button><button class="import-option" data-action="csv-export">'+icon('data')+'<strong>Tabel CSV</strong><span>Seluruh record sesuai filter</span></button><button class="import-option" data-action="json-export">'+icon('file')+'<strong>Ringkasan JSON</strong><span>Metrik, metadata, dan metodologi</span></button><button class="import-option" data-action="html-export">'+icon('methodology')+'<strong>Laporan HTML / PDF</strong><span>Buka laporan lalu Cetak / Simpan PDF</span></button><button class="import-option" data-action="edit-session">'+icon('edit')+'<strong>Metadata pengujian</strong><span>Nama dan catatan pengguna</span></button></div>');}

function openEditSessionModal(s) {
  if(!s)return toast('Sesi tidak ditemukan.');
  modal('Edit nama & catatan pengujian',`<p>Perubahan nama dan catatan ini diberi label USER PROVIDED pada metadata dashboard tanpa mengubah isi file log mentah.</p><label>Nama pengujian<input id="session-name" maxlength="120" value="${esc(s.name)}"></label><label>Catatan eksperimen<textarea id="session-notes">${esc(s.metadata?.user_notes||'')}</textarea></label>`,button('Batal','modal-close')+`<button type="button" class="btn primary" data-action="save-session" data-session-id="${esc(s.id)}">${icon('check')}<span>Simpan perubahan</span></button>`);
  $('#session-name')?.focus();
}
function openDeleteSessionModal(s) {
  if(!s)return toast('Sesi tidak ditemukan.');
  const diskOpt = s.can_delete_files
    ? `<label class="checkbox-row"><input id="delete-session-files" type="checkbox"><span>Hapus permanen folder file log di disk juga</span></label><p class="small muted">Jika dicentang, folder <code>${esc(s.source_path||'')}</code> akan dihapus permanen. Jika dibiarkan tidak dicentang, file asli tetap aman di disk dan tidak akan muncul lagi saat pemindaian otomatis.</p>`
    : `<p class="small muted">Hanya entri dari riwayat dashboard yang dihapus. File sumber di <code>${esc(s.source_path||'disk')}</code> tetap dipertahankan dan tidak akan diimpor ulang oleh pemindaian otomatis.</p>`;
  modal('Hapus log pengujian',`<p>Anda akan menghapus sesi <strong>${esc(s.name)}</strong> (${num(s.record_count)} record logis) dari daftar Riwayat Pengujian.</p>${diskOpt}`,button('Batal','modal-close')+`<button type="button" class="btn danger" data-action="confirm-delete-session" data-session-id="${esc(s.id)}">${icon('trash')}<span>Hapus pengujian</span></button>`);
}

document.addEventListener('click',async event=>{
  const popover=$('#mp-options-popover');
  if(S.mpOptionsOpen && popover && !event.target.closest('#mp-options-popover,[data-action="mp-options"]')){
    S.mpOptionsOpen=false;renderMpPopover();renderHeader();
  }
  const target=event.target.closest('[data-action],[data-view],[data-monitor-tab],[data-session],[data-session-edit],[data-session-delete],[data-record-index],[data-node-tab],[data-node-detail],[data-jump-node],[data-snapshot],[data-doc-jump],[data-map-focus],[data-map-pick],[data-map-pick-cancel],[data-map-fit],[data-map-pin-delete],[data-pin-clear-row],[data-pin-preset],[data-pin-reuse]');
  if(!target||target.disabled)return;
  try{
    if(target.dataset.view){S.mpOptionsOpen=false;renderMpPopover();return navigate(target.dataset.view);}
    if(target.dataset.monitorTab){S.mpOptionsOpen=false;renderMpPopover();return navigate(target.dataset.monitorTab);}
    if(target.dataset.session){S.id=target.dataset.session;resetFilters();S.recordType='';S.search='';S.summary=null;S.loading=true;S.offset=0;S.view='overview';render();return refresh({sessions:!S.sessions.some(s=>s.id===S.id)});}
    if(target.dataset.sessionEdit)return openEditSessionModal(S.sessions.find(s=>s.id===target.dataset.sessionEdit));
    if(target.dataset.sessionDelete)return openDeleteSessionModal(S.sessions.find(s=>s.id===target.dataset.sessionDelete));
    if(target.dataset.recordIndex!==undefined)return rawModal('Record sumber',S.records[Number(target.dataset.recordIndex)]);
    if(target.dataset.nodeTab){S.nodeTab=Number(target.dataset.nodeTab);delete S.filters.node;return refresh({sessions:false});}
    if(target.dataset.jumpNode){$('#modal').open&&$('#modal').close();S.nodeTab=Number(target.dataset.jumpNode);delete S.filters.node;navigate('telemetry');return refresh({sessions:false});}
    if(target.dataset.nodeDetail!==undefined){
      const nd=S.summary.nodes[Number(target.dataset.nodeDetail)];
      const cfg=NODE[nd?.node_id];
      const jumpBtn=cfg?`<button type="button" class="btn small primary" data-jump-node="${nd.node_id}">Lihat Telemetry N${nd.node_id} · ${cfg.name} ${icon('arrow')}</button>`:'';
      return rawModal(`State terakhir · ${cfg?`N${nd.node_id} ${cfg.name}`:'Node'}`,nd,button('Tutup','modal-close',null,'small')+jumpBtn);
    }
    if(target.dataset.snapshot!==undefined)return rawModal('Cluster snapshot',S.summary.snapshots[Number(target.dataset.snapshot)]);
    if(target.dataset.docJump){
      const sec=document.getElementById(target.dataset.docJump);
      if(sec){
        applyActiveDocHighlight(target.dataset.docJump, [...document.querySelectorAll('.docs-chapter[id]')]);
        sec.scrollIntoView({behavior:scrollBehavior(),block:'start'});
      }
      return;
    }
    if(target.dataset.mapFocus)return focusMapDevice(target.dataset.mapFocus);
    if(target.dataset.mapPick){$('#modal').open&&$('#modal').close();startPickOnMap(target.dataset.mapPick);toast('Klik lokasi di peta untuk menandai perangkat.');return;}
    if(target.dataset.mapPickCancel)return cancelPickOnMap();
    if(target.dataset.mapFit&&!target.closest('#sanchar-map-stage'))return fitMapToSession();
    if(target.dataset.mapPinDelete)return deleteSinglePin(target.dataset.mapPinDelete);
    if(target.dataset.pinClearRow){
      const key=target.dataset.pinClearRow;
      const row=document.querySelector(`[data-pin-row="${CSS.escape(key)}"]`);
      if(row){
        const latEl=row.querySelector('[data-pin-lat]'),lonEl=row.querySelector('[data-pin-lon]'),noteEl=row.querySelector('[data-pin-note]');
        if(latEl)latEl.value='';if(lonEl)lonEl.value='';if(noteEl)noteEl.value='';
        toast(`Isian pin ${key} dikosongkan. Klik Simpan pin peta untuk menerapkan.`);
      }
      return;
    }
    if(target.dataset.pinPreset){
      const demo={ugv_1:[-6.914744,107.609810,'Pos Basecamp UGV 1'],node_1:[-6.914410,107.610280,'Struktur Gedung (SHM)'],node_2:[-6.915120,107.610360,'Area Lereng (Stability)'],node_3:[-6.915050,107.609210,'Sektor Reruntuhan (Victim)'],uav_1:[-6.914180,107.609550,'Hover Patrol UAV 1']};
      document.querySelectorAll('[data-pin-row]').forEach(row=>{
        const key=row.dataset.pinRow;
        const preset=demo[key]||(key.startsWith('ugv_')?demo.ugv_1:(key.startsWith('uav_')?demo.uav_1:null));
        const latEl=row.querySelector('[data-pin-lat]'),lonEl=row.querySelector('[data-pin-lon]'),noteEl=row.querySelector('[data-pin-note]');
        if(target.dataset.pinPreset==='clear'){if(latEl)latEl.value='';if(lonEl)lonEl.value='';if(noteEl)noteEl.value='';}
        else if(preset){if(latEl)latEl.value=preset[0];if(lonEl)lonEl.value=preset[1];if(noteEl)noteEl.value=preset[2];}
      });
      return;
    }
    if(target.dataset.pinReuse){
      const onlyNodes=target.dataset.pinReuse==='nodes';
      const sourceVal=$('#pin-reuse-source')?.value||'default';
      const {pins,label}=resolveSavedPinSource(sourceVal);
      const count=populatePinModalInputs(pins,onlyNodes);
      if(!count)return toast(`Tidak ada pin ${onlyNodes?'Node ':''}pada ${label}.`);
      return toast(`${count} pin ${onlyNodes?'Node ':''}dimuat dari ${label}. Klik Simpan pin peta untuk menerapkan.`);
    }
    switch(target.dataset.action){
      case 'menu':$('[data-action=menu]').setAttribute('aria-expanded','true');$('#sidebar').classList.add('open');$('#sidebar-scrim').hidden=false;updateNavigation();$('#sidebar .nav-item')?.focus();break;
      case 'drawer-close':$('#sidebar').classList.remove('open');$('#sidebar-scrim').hidden=true;$('[data-action=menu]')?.setAttribute('aria-expanded','false');updateNavigation();$('[data-action=menu]')?.focus();break;
      case 'go-home':navigate('overview');break;
      case 'modal-close':$('#modal').close();break;
      case 'go-live':case 'open-live':navigate('overview');$('#capture-port')?.focus();if(S.live.active)$('#recording-brief')?.scrollIntoView({behavior:scrollBehavior(),block:'center'});break;
      case 'shortcuts':shortcutsModal();break;
      case 'history':navigate('sessions');break;
      case 'open-live-session':if(S.live.session_id){S.id=S.live.session_id;resetFilters();S.recordType='';S.search='';navigate('overview');await refresh();}break;
      case 'import':modal('Impor hasil pengujian','<p>Pilih ZIP, beberapa file CSV/JSONL, atau folder hasil logger/MicroSD. Validasi dan pemrosesan dilakukan di komputer ini.</p><div class="import-options"><button class="import-option" data-action="choose-files">'+icon('upload')+'<strong>ZIP atau beberapa file</strong><span>CSV, JSONL, dan manifest JSON</span></button><button class="import-option" data-action="choose-folder">'+icon('folder')+'<strong>Folder pengujian</strong><span>Struktur subfolder dipertahankan</span></button></div>');break;
      case 'choose-files':$('#file-input').click();break;
      case 'choose-folder':$('#folder-input').click();break;
      case 'scan':{const job=await api('/api/repository/scan',{method:'POST',body:'{}'});watchJob(job.id);break;}
      case 'set-transport':{
        const nextTransport = target.dataset.transport === 'ble' ? 'ble' : 'serial';
        if (S.transport !== nextTransport) {
          S.transport = nextTransport;
          S.connectError = '';
          renderHeader();
          if (S.mpOptionsOpen) renderMpPopover();
          if (nextTransport === 'ble' && !S.bleDevices.length) {
            await scanBleDevices({silent:true});
          }
        }
        break;
      }
      case 'ports-refresh':S.connectError='';if(S.transport==='ble'){await scanBleDevices();}else{await refreshPorts();}break;
      case 'dismiss-connect-error':S.connectError='';renderHeader();break;
      case 'mp-options':S.mpOptionsOpen=!S.mpOptionsOpen;renderHeader();renderMpPopover();if(S.mpOptionsOpen)$('#capture-name')?.focus();break;
      case 'mp-options-close':S.mpOptionsOpen=false;renderMpPopover();renderHeader();break;
      case 'mp-options-reset':S.form.name='';S.form.duration='';renderMpPopover();renderHeader();$('#capture-name')?.focus();break;
      case 'toggle-theme':{
        S.theme=applyTheme(S.theme==='dark'?'light':'dark');
        localStorage.setItem(THEME_KEY,S.theme);
        render();
        toast(S.theme==='dark'?'Tampilan Dark Carbon aktif.':'Tampilan Warm Alabaster Light aktif.');
        break;
      }
      case 'stop-capture':{
        if (S.live.active && !S.disconnectArmed) {
          S.disconnectArmed = true;
          clearTimeout(disconnectArmTimer);
          disconnectArmTimer = setTimeout(() => { S.disconnectArmed = false; renderHeader(); }, 4000);
          renderHeader();
          toast('Klik sekali lagi dalam 4 detik untuk menghentikan perekaman.');
          break;
        }
        clearTimeout(disconnectArmTimer);
        S.disconnectArmed = false;
        target.disabled=true;
        S.live=await api('/api/live/stop',{method:'POST',body:'{}'});
        toast(S.live.message||'Perekaman dihentikan.');
        await refresh();
        break;
      }
      case 'reload':await refresh();break;
      case 'mobile-filters':{
        const nodeOpts = `<option value="">Semua node</option>${Object.entries(NODE).map(([n,v])=>`<option value="${n}" ${String(S.filters.node)===n?'selected':''}>Node ${n} · ${v.name}</option>`).join('')}`;
        const runOpts = `<option value="">Semua boot UGV</option>${(S.summary?.runs||[]).map(run=>`<option value="${esc(run)}" ${S.filters.run===run?'selected':''}>${esc(run)}</option>`).join('')}`;
        modal('Filter analisis',`<label>Node<select id="mobile-node">${nodeOpts}</select></label><label>Boot UGV<select id="mobile-run">${runOpts}</select></label><label>Uptime awal (detik)<input id="mobile-from" type="number" min="0" value="${esc(S.filterDraft.from)}"></label><label>Uptime akhir (detik)<input id="mobile-to" type="number" min="0" value="${esc(S.filterDraft.to)}"></label>`,button('Reset','mobile-filter-reset','refresh')+button('Terapkan','mobile-filter-apply','check','primary'));
        break;
      }
      case 'mobile-filter-reset':resetFilters();$('#modal').close();await refresh({sessions:false});break;
      case 'mobile-filter-apply':{
        const from=$('#mobile-from').value,to=$('#mobile-to').value,nodeVal=$('#mobile-node').value;
        if(from&&to&&Number(from)>Number(to))return toast('Waktu awal harus sebelum waktu akhir.');
        if(S.view==='telemetry'&&nodeVal){S.nodeTab=Number(nodeVal);}
        S.filters={node:S.view==='telemetry'?'':nodeVal,run:$('#mobile-run').value,from,to};
        S.filterDraft={from,to};S.offset=0;$('#modal').close();await refresh({sessions:false});break;
      }
      case 'time-filter':{const from=$('#time-from').value,to=$('#time-to').value;if(from&&to&&Number(from)>Number(to))return toast('Waktu awal harus sebelum waktu akhir.');S.filters.from=from;S.filters.to=to;S.filterDraft={from,to};S.offset=0;await refresh({sessions:false});break;}
      case 'reset-filter':resetFilters();S.offset=0;await refresh({sessions:false});break;
      case 'search-records':S.search=$('#record-search').value;S.offset=0;await loadRecords();render();break;
      case 'clear-records-filter':S.search='';S.recordType='';S.offset=0;await loadRecords();render();break;
      case 'clear-docs-search':S.docSearch='';render();break;
      case 'page-prev':S.offset=Math.max(0,S.offset-50);await loadRecords();render();if($('#records-page-prev')?.disabled)$('#records-page-next')?.focus({preventScroll:true});break;
      case 'page-next':S.offset+=50;await loadRecords();render();if($('#records-page-next')?.disabled)$('#records-page-prev')?.focus({preventScroll:true});break;
      case 'export':exportMenu();break;
      case 'csv-export':case 'json-export':case 'html-export':{if(!S.id)return toast('Pilih pengujian terlebih dahulu.');const format=target.dataset.action.split('-')[0];window.open(`/api/sessions/${S.id}/export?${params({format})}`,'_blank','noopener');$('#modal').close();break;}
      case 'figures-zip-export':{
        if(!S.id)return toast('Pilih pengujian terlebih dahulu.');
        const origHtml=target.innerHTML;
        target.disabled=true;
        target.innerHTML=`${icon('qos')}<strong>Menyiapkan Paket ZIP…</strong><span>Merender figur Matplotlib PDF &amp; LaTeX</span>`;
        try{
          const resp=await fetch(`/api/sessions/${S.id}/export?${params({format:'figures_zip',preset:'pens_a4',img_format:'pdf',dpi:'600',lang:'id'})}`);
          if(!resp.ok){let msg=`HTTP ${resp.status}`;try{const j=await resp.json();msg=j.error||msg;}catch{}throw new Error(msg);}
          const blob=await resp.blob();
          const url=URL.createObjectURL(blob),a=document.createElement('a');
          a.href=url;a.download=`sanchar-figures-${S.id.slice(0,8)}.zip`;document.body.append(a);a.click();a.remove();
          setTimeout(()=>URL.revokeObjectURL(url),1500);
          $('#modal').close();
          toast('Paket grafik akademik (.zip) berhasil diunduh.');
        }catch(err){toast('Gagal membuat paket grafik: '+err.message);}
        finally{target.disabled=false;target.innerHTML=origHtml;}
        break;
      }
      case 'rssi-pdr-scope':{S.rssiPdrScope=target.dataset.scope==='session'?'session':'corpus';render();break;}
      case 'chart-export':{const svg=target.closest('.card')?.querySelector('svg.chart');if(!svg)return toast('Belum ada grafik valid untuk diekspor.');openPublicationModal(svg.dataset.chartId,{sessionId:S.id,apiFn:api,modalFn:modal,toastFn:toast});break;}
      case 'edit-session':openEditSessionModal(S.summary?.session);break;
      case 'save-session':{
        const sid=target.dataset.sessionId||S.id;
        const newName=($('#session-name')?.value||'').trim();
        if(!newName)return toast('Nama pengujian tidak boleh kosong.');
        await api(`/api/sessions/${sid}`,{method:'PATCH',body:JSON.stringify({name:newName,notes:$('#session-notes')?.value||''})});
        $('#modal').close();await refresh();toast('Nama dan catatan pengujian disimpan.');break;
      }
      case 'confirm-delete-session':{
        const sid=target.dataset.sessionId;
        if(!sid)return;
        target.disabled=true;
        const deleteFiles=Boolean($('#delete-session-files')?.checked);
        const res=await api(`/api/sessions/${sid}`,{method:'DELETE',body:JSON.stringify({delete_files:deleteFiles})});
        $('#modal').close();
        if(S.compareIds.includes(sid)){S.compareIds=S.compareIds.map(id=>id===sid?'':id);S.comparisons=[];}
        if(S.id===sid){S.id=null;S.summary=null;resetFilters();S.offset=0;S.records=[];}
        await refresh();
        toast(res.files_deleted?'Sesi dan folder file log telah dihapus.':(res.note||'Sesi dihapus dari riwayat pengujian.'));
        break;
      }
      case 'map-pin-modal':{if(!S.summary)return toast('Pilih pengujian terlebih dahulu.');await openPinModal(target.dataset.pinKey||null);break;}
      case 'load-default-node-pins':{
        if(!S.summary)return toast('Pilih pengujian terlebih dahulu.');
        await loadSavedPins();
        const {pins,label}=resolveSavedPinSource('default');
        const nodePins=Object.fromEntries(Object.entries(pins).filter(([k])=>k.startsWith('node_')));
        const keys=Object.keys(nodePins);
        if(!keys.length){
          await openPinModal();
          return toast('Belum ada pin Node tersimpan. Isi koordinat lalu klik Simpan pin peta.');
        }
        const merged={...(S.summary?.spatial?.manual_pins||{}),...nodePins};
        await saveMapPins(merged,`${keys.length} pin Node dimuat ke sesi aktif (${label}).`);
        break;
      }
      case 'save-pin-preset':{
        const presetName=$('#pin-preset-name')?.value.trim()||'';
        if(!presetName)return toast('Masukkan nama preset lokasi terlebih dahulu.');
        const currentPins=collectPinModalInputs();
        if(!Object.keys(currentPins).length)return toast('Isi minimal satu koordinat pin sebelum menyimpan preset.');
        S.savedPins=await api('/api/map/pins/saved',{method:'PUT',body:JSON.stringify({save_preset:{name:presetName,pins:currentPins}})});
        await openPinModal(null,`preset:${presetName}`);
        toast(`Preset "${presetName}" disimpan.`);
        break;
      }
      case 'delete-pin-preset':{
        const sourceVal=$('#pin-reuse-source')?.value||'';
        if(!sourceVal.startsWith('preset:'))return;
        const presetName=sourceVal.slice(7);
        S.savedPins=await api('/api/map/pins/saved',{method:'PUT',body:JSON.stringify({delete_preset:presetName})});
        await openPinModal(null,'default');
        toast(`Preset "${presetName}" dihapus.`);
        break;
      }
      case 'gps-baud-modal':{
        if(!S.live?.active)return toast('Koneksi live UGV belum aktif.');
        const gpsHw=S.summary?.hardware?.ugv_gps||{};
        modal('Pengaturan Baud Rate GPS UGV (UART2)',buildGpsBaudModalHtml(gpsHw),button('Batal','modal-close')+button('Terapkan Baud Rate','apply-gps-baud','check','primary'));
        break;
      }
      case 'apply-gps-baud':{
        const val=($('#gps-baud-select')?.value||'AUTO').trim();
        const cmd=val==='AUTO'?'GPS_BAUD AUTO':`GPS_BAUD ${val}`;
        target.disabled=true;
        await api('/api/live/command',{method:'POST',body:JSON.stringify({command:cmd})});
        $('#modal').close();
        toast(`Perintah ${cmd} dikirim ke UGV.`);
        await refresh({sessions:false});
        break;
      }
      case 'gps-scan-now':{
        target.disabled=true;
        await api('/api/live/command',{method:'POST',body:JSON.stringify({command:'GPS_SCAN'})});
        toast('Perintah GPS_SCAN dikirim ke UGV.');
        target.disabled=false;
        await refresh({sessions:false});
        break;
      }
      case 'gps-diag-now':{
        target.disabled=true;
        await api('/api/live/command',{method:'POST',body:JSON.stringify({command:'GPS_DIAG'})});
        toast('Perintah GPS_DIAG dikirim ke UGV.');
        target.disabled=false;
        break;
      }
      case 'gps-pinscan-now':{
        target.disabled=true;
        await api('/api/live/command',{method:'POST',body:JSON.stringify({command:'GPS_PINSCAN'})});
        toast('Perintah GPS_PINSCAN dikirim ke UGV (memeriksa GPIO16/GPIO15 & auto-swap).');
        target.disabled=false;
        await refresh({sessions:false});
        break;
      }
      case 'gps-swap-now':{
        target.disabled=true;
        await api('/api/live/command',{method:'POST',body:JSON.stringify({command:'GPS_SWAP'})});
        toast('Perintah GPS_SWAP dikirim ke UGV (RX/TX UART2 ditukar).');
        target.disabled=false;
        await refresh({sessions:false});
        break;
      }
      case 'save-map-pins':{
        const pins=collectPinModalInputs();
        $('#modal').close();
        await saveMapPins(pins,Object.keys(pins).length?'Pin lokasi referensi disimpan (USER PROVIDED).':'Seluruh pin manual telah dihapus.');
        break;
      }
    }
  }catch(error){toast(error.message);target.disabled=false;}
});
document.addEventListener('change',async event=>{
  const {id,value}=event.target;
  try{
    if(id==='session-select'){if(!value)return;S.id=value;resetFilters();S.recordType='';S.search='';S.offset=0;S.summary=null;S.loading=true;render();await refresh({sessions:!S.sessions.some(s=>s.id===S.id)});}
    else if(id==='capture-port'){if(S.transport==='ble')S.form.blePort=value;else S.form.port=value;renderHeader();}
    else if(id==='node-filter'||id==='run-filter'){S.filters[id==='node-filter'?'node':'run']=value;S.offset=0;await refresh({sessions:false});}
    else if(id==='record-type'){S.recordType=value;S.offset=0;await loadRecords();render();}
    else if(id==='map-provider'){setMapProvider(value);}
    else if(id==='pin-reuse-source'){const btn=$('#btn-delete-pin-preset');if(btn)btn.disabled=!value.startsWith('preset:');}
    else if(id==='pin-auto-apply-nodes'){
      const checked=Boolean(event.target.checked);
      S.savedPins=await api('/api/map/pins/saved',{method:'PUT',body:JSON.stringify({auto_apply_nodes:checked})});
      toast(checked?'Pin Node tersimpan akan otomatis dimuat saat sesi live baru dimulai.':'Auto-load pin Node pada sesi live baru dinonaktifkan.');
    }
    else if(id==='compare-a'||id==='compare-b'){
      const index = id==='compare-a' ? 0 : 1;
      const ids = [...S.compareIds];
      ids[index] = value && value !== ids[1-index] ? value : '';
      S.compareIds = ids;
      S.comparisons = [];
      S.comparisonError = '';
      render();
      if (ids[0] && ids[1]) {
        try {
          const rows = await Promise.all(ids.map(sid => api(`/api/sessions/${sid}/analysis`)));
          if (S.compareIds !== ids) return;
          S.comparisons = rows;
        } catch (error) {
          if (S.compareIds !== ids) return;
          S.comparisonError = error.message;
        }
        render();
      }
    }
  }catch(error){toast(error.message);}
});
document.addEventListener('input',event=>{
  const {id,value}=event.target;
  if(id.startsWith('capture-'))S.form[id.replace('capture-','')]=value;
  if(id==='record-search')S.search=value;
  if(id==='docs-search'){S.docSearch=value;render();}
  if(id==='time-from')S.filterDraft.from=value;
  if(id==='time-to')S.filterDraft.to=value;
});
document.addEventListener('submit',async event=>{
  if(event.target.id!=='capture-form')return;
  event.preventDefault();const submit=event.target.querySelector('[type=submit]');if(submit)submit.disabled=true;
  S.mpOptionsOpen=false;S.connectError='';renderMpPopover();renderHeader();
  const selectedPort=S.transport==='ble'?S.form.blePort:S.form.port;
  try{S.live=await api('/api/live/start',{method:'POST',body:JSON.stringify({name:S.form.name,port:selectedPort,duration:S.form.duration||null,transport:S.transport})});S.id=S.live.session_id;resetFilters();await refresh();toast(S.transport==='ble'?'Koneksi BLE dimulai. Menunggu stream UGV.':'Koneksi serial dimulai. Menunggu stream UGV atau UAV.');}catch(error){S.connectError=error.message||'Koneksi tidak dapat dibuka.';renderHeader();toast(S.connectError);if(submit)submit.disabled=false;}
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&S.mpOptionsOpen){S.mpOptionsOpen=false;renderMpPopover();renderHeader();$('[data-action="mp-options"]')?.focus();}
  if(event.key==='Escape'&&$('#sidebar').classList.contains('open')){$('#sidebar').classList.remove('open');$('#sidebar-scrim').hidden=true;$('[data-action=menu]')?.setAttribute('aria-expanded','false');updateNavigation();$('[data-action=menu]')?.focus();}
  if(event.key==='Enter'&&event.target.matches('[data-record-index]'))event.target.click();
  if(event.key==='Enter'&&event.target.id==='record-search'){event.preventDefault();S.offset=0;loadRecords().then(render).catch(e=>toast(e.message));}
  const typing = event.target?.matches?.('input, textarea, select, [contenteditable]') || event.ctrlKey || event.metaKey || event.altKey || $('#modal')?.open;
  if (typing) return;
  if (event.key >= '1' && event.key <= '5') {
    const dest = PRIMARY_NAV[Number(event.key) - 1]?.[0];
    if (dest) { event.preventDefault(); navigate(dest); }
  } else if (event.key === 't' || event.key === 'T') {
    event.preventDefault();
    S.theme = applyTheme(S.theme === 'dark' ? 'light' : 'dark');
    localStorage.setItem(THEME_KEY, S.theme);
    render();
    toast(S.theme === 'dark' ? 'Tampilan Dark Carbon aktif.' : 'Tampilan Warm Alabaster Light aktif.');
  } else if ((event.key === 'r' || event.key === 'R') && !S.live.active) {
    event.preventDefault();
    if (S.transport === 'ble') scanBleDevices();
    else refreshPorts();
  } else if (event.key === '/') {
    event.preventDefault();
    const searchInput = $('#record-search') || $('#docs-search');
    if (searchInput) searchInput.focus();
    else { navigate('methodology'); requestAnimationFrame(() => $('#docs-search')?.focus()); }
  } else if (event.key === '?') {
    event.preventDefault();
    shortcutsModal();
  }
});
$('#sidebar-scrim').addEventListener('click',()=>{$('#sidebar').classList.remove('open');$('#sidebar-scrim').hidden=true;$('[data-action=menu]')?.setAttribute('aria-expanded','false');updateNavigation();});
$('#modal').addEventListener('click',event=>{if(event.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('#modal').close();}});
$('#file-input').addEventListener('change',event=>{uploadFiles([...event.target.files]);event.target.value='';});
$('#folder-input').addEventListener('change',event=>{uploadFiles([...event.target.files]);event.target.value='';});
document.addEventListener('pointerdown',event=>{const brush=event.target.closest('[data-brush]');if(!brush)return;const svg=brush.ownerSVGElement,vw=Number(svg.dataset.vw||800),r=svg.getBoundingClientRect();chartDrag={svg,start:(event.clientX-r.left)/r.width*vw,rect:svg.querySelector('.chart-selection')};brush.setPointerCapture(event.pointerId);});
document.addEventListener('pointermove',event=>{if(!chartDrag)return;const svg=chartDrag.svg,vw=Number(svg.dataset.vw||800),left=Number(svg.dataset.left||50),pw=Number(svg.dataset.pw||730),rightEdge=left+pw;const r=svg.getBoundingClientRect(),current=Math.max(left,Math.min(rightEdge,(event.clientX-r.left)/r.width*vw));chartDrag.rect.setAttribute('visibility','visible');chartDrag.rect.setAttribute('x',Math.min(chartDrag.start,current));chartDrag.rect.setAttribute('width',Math.abs(current-chartDrag.start));});
document.addEventListener('pointerup',event=>{if(!chartDrag)return;const {svg,start,rect}=chartDrag;chartDrag=null;rect.setAttribute('visibility','hidden');const vw=Number(svg.dataset.vw||800),left=Number(svg.dataset.left||50),pw=Number(svg.dataset.pw||730),rightEdge=left+pw;const r=svg.getBoundingClientRect(),end=Math.max(left,Math.min(rightEdge,(event.clientX-r.left)/r.width*vw));if(Math.abs(end-start)<10){render();return;}const min=Number(svg.dataset.xmin),max=Number(svg.dataset.xmax),convert=x=>min+(Math.max(left,Math.min(rightEdge,x))-left)/pw*(max-min);S.filters.from=convert(Math.min(start,end)).toFixed(2);S.filters.to=convert(Math.max(start,end)).toFixed(2);S.filterDraft={from:S.filters.from,to:S.filters.to};S.offset=0;refresh({sessions:false});});
document.addEventListener('pointercancel',()=>{if(chartDrag){chartDrag=null;render();}});
installChartInteractions({
  render,
  details:(data)=>rawModal('Detail sampel grafik',data),
  range:(from,to,direction)=>{
    if(direction==='out'&&!S.filters.from&&!S.filters.to)return;
    const totalDur=S.summary?.overview?.duration?.value;
    if(direction==='out'&&from<=0&&(!finite(totalDur)||to>=totalDur*0.95)){
      S.filters.from='';S.filters.to='';
    }else{
      S.filters.from=from.toFixed(2);S.filters.to=to.toFixed(2);
    }
    S.filterDraft={from:S.filters.from||'',to:S.filters.to||''};
    S.offset=0;
    refresh({sessions:false});
  },
});
render();
await refresh();
refreshPorts({silent:true});
prefetchExportCapabilities(api);
const events=new EventSource('/api/events');
let previousSignature='';
events.addEventListener('update',event=>{
  let update;
  try { update=JSON.parse(event.data); } catch { return; }
  const wasLiveActive=Boolean(S.live?.active);
  const signature=JSON.stringify(update);S.live=update.live;
  if(signature===previousSignature)return;
  previousSignature=signature;
  if(S.live.session_id)S.sessions=S.sessions.map(s=>s.id===S.live.session_id?{...s,status:S.live.status,
    record_count:S.live.records??s.record_count,captured_at:S.live.first_record_at??s.captured_at,
    last_data_at:S.live.last_record_at??s.last_data_at,ended_at:S.live.ended_at??s.ended_at}:s);
  const selected=update.sessions.find(s=>s.id===S.id);
  const newSession=update.sessions.some(s=>!S.sessions.some(known=>known.id===s.id));
  if(newSession||!selected||(wasLiveActive&&!S.live?.active))scheduleRefresh({sessions:true});
  else if(selected.revision!==S.summary?.session.revision)scheduleRefresh({sessions:false,minIntervalMs:S.live?.active?350:0});
  else if(S.view==='overview'||S.view==='sessions')render();
  else{renderHeader();renderSidebar();}
});
events.onerror=()=>{
  const live=$('#live-banner');
  if(S.live.active){
    live.hidden=false;
    live.classList.add('is-error');
    live.innerHTML=`<span class="dot"></span><span class="connection-banner-text"><strong>Koneksi dashboard ke backend terputus.</strong> Browser mencoba tersambung kembali; pastikan <code>run_dashboard.py</code> masih aktif.</span>${button('Muat ulang','reload','refresh','small')}`;
  }
};
window.addEventListener('beforeunload',()=>events.close());
