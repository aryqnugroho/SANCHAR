import {patchHTML, continuous} from './ui.js';
import {registerChart, installChartInteractions, seriesHidden} from './charts.js';
import {deviceLogo, deviceMeta, sancharLogoSvg} from './icons.js';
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
function applyTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#121312' : '#f6f6f3');
  return next;
}
const NODE = {1:{name:'SHM',color:'#146342',darkColor:'#83d6ab',bg:'#eef6f2'},2:{name:'STABILITY',color:'#245885',darkColor:'#8bb9eb',bg:'#eff4fa'},3:{name:'VICTIM',color:'#85500a',darkColor:'#f4c46c',bg:'#f9f5eb'}};
const ZONES = ['NO_NODE','NODE1_ONLY','NODE2_ONLY','NODE1_NODE2','NODE3_ONLY','NODE1_NODE3','NODE2_NODE3','ALL_NODES'];
const stateLabels = {completed:'Selesai',recording:'Merekam',waiting:'Menunggu perangkat',reconnecting:'Koneksi terputus',interrupted:'Terhenti',failed:'Gagal',stopping:'Menghentikan',draining:'Menyelesaikan indeks'};
const linkTone = state => ({CONNECTED:'teal',AVAILABLE:'teal',BOTH:'teal',UAV_RX:'teal',TX_SENT:'teal',ACCEPTED:'teal',UGV_RF_ATI7:'teal','3D':'teal','2D':'teal',DGPS:'teal',GPS_FIX:'teal',DEGRADED:'amber',STALE:'amber',TX_ONLY:'amber',UGV_TX:'amber',OUT_OF_ORDER:'amber',NO_FIX:'amber',DISCONNECTED:'red',CRC_ERROR:'red',FRAMING_ERROR:'red'})[state] || 'gray';
function fmtBitrate(bps) {
  if (!finite(bps)) return {val:'N/A', unit:''};
  return Number(bps) >= 1000 ? {val:num(Number(bps)/1000, 2), unit:'kbps'} : {val:num(bps, 1), unit:'bit/s'};
}
function fmtBitrateText(bps) {
  const b = fmtBitrate(bps);
  return b.unit ? `${b.val} ${b.unit}` : 'N/A';
}
function codeChip(code, tone='gray') { return `<span class="code-chip ${tone}"><span class="dot"></span>${esc(code)}</span>`; }
const ICONS = {
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  live:'M3 12h4l3-8 4 16 3-8h4',sessions:'M3 7h18v13H3z M7 3v4 M17 3v4 M3 11h18',
  connectivity:'M12 8V3 M5 16v-4h14v4 M12 12v4 M2 17h6v5H2z M9 17h6v5H9z M16 17h6v5h-6z M9 3h6v5H9z',
  qos:'M4 20V10 M10 20V4 M16 20v-8 M22 20H2',telemetry:'M3 3h18v14H3z M8 21h8 M12 17v4 M6 10h3l2-4 3 8 2-4h2',
  latest:'M3 6l9-4 9 4-9 4-9-4z M3 12l9 4 9-4 M3 18l9 4 9-4',events:'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5',
  data:'M3 3h18v18H3z M3 9h18 M3 15h18 M9 3v18',compare:'M4 7h16 M16 3l4 4-4 4 M20 17H4 M8 13l-4 4 4 4',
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
  sliders:'M4 7h16 M4 17h16 M9 4v6 M15 14v6',
  sun:'M12 3v2 M12 19v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M3 12h2 M19 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4 M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon:'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
};
function icon(name, className='') { return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ICONS.info}"/></svg>`; }
function button(label, action, ico, type='') { return `<button class="btn ${type}" data-action="${action}">${ico?icon(ico):''}<span>${label}</span></button>`; }
function badge(label, color='gray', dot=false) { return `<span class="badge ${color}">${dot?'<span class="dot"></span>':''}${esc(label)}</span>`; }
function sessionBadge(session) { return badge(stateLabels[session.status] || session.status, session.status==='recording'?'teal':(['failed','interrupted','reconnecting'].includes(session.status)?'amber':'gray'), session.status==='recording'); }
const views = [
  ['Pantau Jaringan',[['overview','Ringkasan & Peta'],['connectivity','Konektivitas & Zona'],['qos','Kualitas Jaringan'],['telemetry','Telemetry Node'],['latest','Latest-State Buffer']]],
  ['Akuisisi & Sesi',[['live','Live Monitoring'],['sessions','Riwayat Pengujian'],['compare','Bandingkan Sesi']]],
  ['Inspeksi Data',[['events','Events & Storage'],['data','Data Explorer']]],
  ['Referensi',[['methodology','Referensi & Glosarium']]],
];
const MONITOR_TABS = [
  ['overview', 'Ringkasan'],
  ['connectivity', 'Konektivitas & Zona'],
  ['qos', 'Kualitas Jaringan'],
  ['telemetry', 'Telemetry Node'],
  ['latest', 'Latest-State Buffer'],
];
const titles = Object.fromEntries(views.flatMap(([,items])=>items));
const initial = new URLSearchParams(location.hash.split('?')[1] || '');
const S = {
  view:titles[location.hash.slice(1).split('?')[0]]?location.hash.slice(1).split('?')[0]:'overview',
  id:initial.get('session'),filters:Object.fromEntries([...initial].filter(([k])=>k!=='session')),
  sessions:[],summary:null,live:{active:false},ports:[],loading:true,error:null,offset:0,records:[],total:0,
  recordType:'',search:'',docSearch:'',nodeTab:1,compareIds:[],comparisons:[],form:{port:'',name:'',duration:''},job:null,
  theme:applyTheme(localStorage.getItem(THEME_KEY)),mpOptionsOpen:false,
};
S.filterDraft={from:S.filters.from||'',to:S.filters.to||''};
const seriesStroke = (nodeId) => S.theme==='dark' ? (NODE[nodeId]?.darkColor || '#83d6ab') : (NODE[nodeId]?.color || '#146342');
const sikStroke = (role) => {
  if (S.theme==='dark') return ({ugv:'#c4f542',uav:'#8bb9eb',noise:'#f4c46c',iat:'#8bb9eb'})[role] || '#83d6ab';
  return ({ugv:'#146342',uav:'#245885',noise:'#85500a',iat:'#245885'})[role] || '#146342';
};
let refreshTimer, toastTimer, jobTimer, chartDrag=null, refreshPromise=null, refreshPending=false, sessionsPending=false;
const selectionKey=()=>JSON.stringify([S.id,S.filters]);
const recordsKey=()=>JSON.stringify([selectionKey(),S.view,S.offset,S.recordType,S.search]);
function resetFilters() {S.filters={};S.filterDraft={from:'',to:''};}

async function api(path, options={}) {
  const result=await fetch(path,{...options,headers:{...(options.body && typeof options.body==='string'?{'Content-Type':'application/json'}:{}),...options.headers}});
  const content=await result.json();
  if (!result.ok) throw new Error(content.error || `Permintaan gagal (${result.status})`);
  return content;
}
const params = extra => new URLSearchParams({...S.filters,...extra}).toString();
function syncUrl() { history.replaceState(null,'',`#${S.view}?${new URLSearchParams({...S.filters,...(S.id?{session:S.id}:{})})}`); }
function toast(message) { $('#toast').textContent=message; $('#toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').hidden=true,6000); }
function updateNavigation() {
  const mobile=matchMedia('(max-width:767px)').matches,open=mobile&&$('#sidebar').classList.contains('open');
  $('#sidebar').inert=mobile&&!open;
  $('.workspace').inert=open;
  $('#sidebar-scrim').hidden=!open;
  $('[data-action=menu]')?.setAttribute('aria-expanded',String(open));
}
matchMedia('(max-width:767px)').addEventListener('change',()=>{ $('#sidebar').classList.remove('open');updateNavigation(); });
document.addEventListener('keydown',event=>{
  if(event.key!=='Tab'||!$('#sidebar').classList.contains('open'))return;
  const items=[...$('#sidebar').querySelectorAll('button:not(:disabled),a[href]')];
  const first=items[0],last=items.at(-1);
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
});
function renderSidebar() {
  patchHTML($('#sidebar'),`<div class="brand"><div class="brand-mark">${sancharLogoSvg('brand-svg')}</div><div class="brand-text"><span class="brand-name">SANCHAR</span><span class="brand-caption">Wireless Response Network</span></div></div><nav class="sidebar-nav" aria-label="Halaman dashboard">${views.map(([group,items],i)=>`<div class="${i===3?'sidebar-bottom':''}"><div class="nav-section"><div class="nav-label">${group}</div>${items.map(([id,label],idx)=>`<button class="nav-item ${i===0&&idx>0?'nav-subitem':''} ${S.view===id?'active':''}" data-view="${id}" title="${label}" ${S.view===id?'aria-current="page"':''}>${icon(id)}<span>${label}</span>${id==='live'&&S.live.active?'<span class="dot nav-dot live-pulse"></span>':''}</button>`).join('')}</div></div>`).join('')}</nav><div class="local-note"><div><strong>Workspace lokal</strong>Penyimpanan &amp; analisis di perangkat ini</div></div>`);
}
function renderMpPopover() {
  const pop = $('#mp-options-popover');
  if (!pop) return;
  if (!S.mpOptionsOpen || S.live.active) {
    pop.hidden = true;
    return;
  }
  pop.innerHTML = `<div class="mp-pop-head"><strong>Pengaturan cepat sesi UART</strong><button type="button" class="icon-button mp-pop-close" data-action="mp-options-close" aria-label="Tutup pengaturan cepat">${icon('close')}</button></div><div class="mp-pop-body"><label>Nama pengujian<input id="mp-name" placeholder="Contoh: Uji jarak SiK 100m" value="${esc(S.form.name)}" maxlength="120"></label><label>Durasi (detik, opsional)<input id="mp-duration" type="number" min="1" max="604800" placeholder="Sampai dihentikan" value="${esc(S.form.duration)}"></label><p class="mp-pop-hint">Otomatis mengenali UGV (ESP32-S3) atau UAV-01 (SiK RX) pada 115200 baud.</p></div><div class="mp-pop-foot"><button type="button" class="btn small subtle" data-view="live">Diagnostik Live ${icon('arrow')}</button><button type="button" class="btn small primary" data-action="mp-options-close">Selesai</button></div>`;
  pop.hidden = false;
  const trigger = $('[data-action="mp-options"]');
  if (trigger) {
    const r = trigger.getBoundingClientRect();
    const w = Math.min(320, innerWidth - 24);
    const left = Math.max(12, Math.min(r.left, innerWidth - w - 12));
    pop.style.width = `${w}px`;
    pop.style.top = `${Math.round(r.bottom + 8)}px`;
    pop.style.left = `${Math.round(left)}px`;
  }
}
function renderHeader() {
  const active = Boolean(S.live.active);
  const hasDraft = Boolean(S.form.name || S.form.duration);
  const statusPill = active
    ? `<span class="mp-status-pill is-live" title="${esc(S.live.message || 'Tersambung')}"><span class="dot live-pulse"></span><span>${esc(S.live.device_role || 'LIVE')}</span><span class="mp-count numeric">${num(S.live.records)}</span></span>`
    : `<span class="mp-status-pill" title="UART belum dibuka (mode tinjau arsip offline)"><span class="dot"></span><span>OFFLINE</span></span>`;
  const portOptions = `<option value="">${S.ports.length ? 'Auto COM' : 'Deteksi COM'}</option>${S.ports.map(p=>`<option value="${esc(p.device)}" ${S.form.port===p.device?'selected':''}>${esc(p.device)}${p.description?' · '+esc(p.description):''}</option>`).join('')}`;
  patchHTML($('#header'),`<div class="topbar-left"><button class="icon-button hide-desktop" data-action="menu" aria-label="Buka navigasi" aria-controls="sidebar" aria-expanded="${$('#sidebar').classList.contains('open')}">${icon('menu')}</button><span class="topbar-brand hide-desktop">${sancharLogoSvg('topbar-svg')}<span>SANCHAR</span></span><div class="mp-serial-bar" role="group" aria-label="Kontrol koneksi serial Mission Planner">${statusPill}<select id="mp-port" class="mp-port-select" aria-label="Pilih port COM serial" ${active?'disabled':''}>${portOptions}</select><button type="button" class="icon-button mp-btn-icon" data-action="ports-refresh" aria-label="Muat ulang daftar port COM" title="Refresh port COM" ${active?'disabled':''}>${icon('refresh')}</button><span class="mp-baud mono" title="Kecepatan serial tetap 115200 baud">115200</span><button type="button" class="icon-button mp-btn-icon ${S.mpOptionsOpen?'is-active':''} ${hasDraft?'has-draft':''}" data-action="mp-options" aria-label="Opsi cepat nama dan durasi sesi" aria-expanded="${S.mpOptionsOpen}" title="Opsi nama &amp; durasi sesi" ${active?'disabled':''}>${icon('sliders')}</button><button type="button" class="btn small ${active?'danger':'primary'} mp-connect-btn" data-action="mp-toggle">${active?`${icon('stop')}<span>Disconnect</span>`:`${icon('play')}<span>Connect</span>`}</button></div></div><div class="topbar-right"><select id="session-select" aria-label="Sesi pengujian aktif"><option value="">${S.sessions.length?'Pilih pengujian tersimpan':'Belum ada pengujian'}</option>${S.sessions.map(s=>`<option value="${s.id}" ${s.id===S.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select>${button('Impor data','import','plus','small')}<button type="button" class="icon-button theme-toggle" data-action="toggle-theme" aria-label="${S.theme==='dark'?'Ganti ke tampilan terang':'Ganti ke tampilan carbon'}" title="${S.theme==='dark'?'Tampilan Terang':'Tampilan Carbon'}">${icon(S.theme==='dark'?'sun':'moon')}</button></div>`);
  const banner=$('#live-banner');
  banner.hidden=!S.live.active || S.view==='live';
  if (!banner.hidden) banner.innerHTML=`<span class="dot live-pulse"></span><span class="connection-banner-text"><strong>${esc(stateLabels[S.live.status] || 'Live')}</strong>${S.live.device_role?' · '+esc(S.live.device_role):''} · ${num(S.live.records)} record tersimpan${S.live.session_id!==S.id?' · Anda sedang melihat sesi arsip lain.':''}</span>${button('Detail live','open-live','arrow','small subtle')}`;
}
function monitorSubtabs() {
  return `<nav class="monitor-subtabs" aria-label="Sub-halaman pemantauan jaringan">${MONITOR_TABS.map(([id,label])=>`<button type="button" class="monitor-subtab ${S.view===id?'active':''}" data-monitor-tab="${id}" ${S.view===id?'aria-current="page"':''}>${icon(id)}<span>${label}</span></button>`).join('')}</nav>`;
}
function heading(title, subtitle, actions='') {
  return `<div class="main-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${actions?`<div class="page-actions">${actions}</div>`:''}</div>`;
}
function empty(title, description, ico='signal', action='') { return `<div class="empty"><div class="empty-icon">${icon(ico)}</div><h3>${title}</h3><p>${description}</p>${action}</div>`; }
function card(title, subtitle, content, action='', foot='') { return `<section class="card"><div class="card-header"><div><h2>${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div>${action}</div>${content}${foot?`<div class="card-foot">${foot}</div>`:''}</section>`; }
function notice(text, kind='info') { return `<div class="notice ${kind==='warning'?'amber':kind==='error'?'error':''}">${icon(kind==='warning'?'warning':'info')}<div>${text}</div></div>`; }
function kpi(label, value, unit, note, tone='neutral') { return `<section class="card kpi tone-${esc(tone)}"><div class="kpi-top"><span>${label}</span></div><div class="kpi-value">${value}<span class="unit">${unit||''}</span></div><div class="kpi-note">${note}</div></section>`; }
function details(rows) { return `<div class="detail-list">${rows.map(([key,value])=>`<div class="detail-row"><span class="label">${key}</span><span class="value">${value??'N/A'}</span></div>`).join('')}</div>`; }
function exportActions() { return button('Ekspor laporan','export','download'); }
function sourceCaption() { return S.summary?.session.captured_at ? `Data diambil ${date(S.summary.session.captured_at)}. ${S.summary.session.status==='recording'?'Perekaman sedang berlangsung.':'Tampilan terakhir tersimpan dan dapat dibuka kembali.'}` : 'Data belum diterima. Waktu pengambilan akan dicatat saat record pertama diterima.'; }
function filters() {
  if (!S.summary) return '';
  const runs=S.summary.runs;
  return `<div class="mobile-filter-bar hide-desktop">${button('Filter node & waktu','mobile-filters','search','small')}${sessionBadge(S.summary.session)}</div><div class="filters desktop-filters" aria-label="Filter analisis"><span class="filter-label">${icon('search')}</span><select id="node-filter" aria-label="Filter node"><option value="">Semua node</option>${Object.entries(NODE).map(([n,v])=>`<option value="${n}" ${String(S.filters.node)===n?'selected':''}>Node ${n} · ${v.name}</option>`).join('')}</select><select id="run-filter" aria-label="Filter boot UGV"><option value="">Semua boot UGV</option>${runs.map(run=>`<option value="${esc(run)}" ${S.filters.run===run?'selected':''}>${esc(run)}</option>`).join('')}</select><span class="filter-divider"></span><input id="time-from" class="range-input" type="number" min="0" step="0.1" placeholder="Dari (s UGV)" aria-label="Uptime UGV awal dalam detik" value="${esc(S.filterDraft.from)}"><input id="time-to" class="range-input" type="number" min="0" step="0.1" placeholder="Sampai (s)" aria-label="Uptime UGV akhir dalam detik" value="${esc(S.filterDraft.to)}">${button('Terapkan','time-filter',null,'small')}${Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small subtle filter-reset'):''}<span class="small muted filter-reset">${sessionBadge(S.summary.session)}</span></div>`;
}

function lineChart(series,{unit='dBm',min=null,max=null,step=false,height=250}={}) {
  const chartId=registerChart(series,unit);
  const valid=series.flatMap(s=>s.points.filter(p=>finite(p[0])&&finite(p[1])));
  if (!valid.length) return empty('Belum ada sampel valid',`Nilai yang kosong atau tidak valid ditampilkan sebagai gap, bukan ${unit==='dBm'?'0 dBm':'angka nol'}.`,'signal',Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small'):'');
  const all=series.flatMap(s=>s.points.filter(p=>finite(p[0])));
  let xmin=Math.min(...all.map(p=>p[0])),xmax=Math.max(...all.map(p=>p[0])); if(xmin===xmax)xmax=xmin+1;
  let ymin=min??Math.min(...valid.map(p=>p[1])),ymax=max??Math.max(...valid.map(p=>p[1]));
  if(ymin===ymax){ymin-=1;ymax+=1;} else if(min===null&&max===null){const pad=(ymax-ymin)*.12;ymin-=pad;ymax+=pad;}
  const width=800,left=50,right=20,top=16,bottom=34,ph=height-top-bottom,pw=width-left-right;
  const x=t=>left+(t-xmin)/(xmax-xmin)*pw,y=v=>top+(ymax-v)/(ymax-ymin)*ph;
  let svg=`<svg class="chart" tabindex="0" data-chart-id="${chartId}" role="img" aria-label="Grafik ${esc(series.map(s=>s.name).join(', '))} dalam ${unit}, uptime UGV ${num(xmin,1)} sampai ${num(xmax,1)} detik" viewBox="0 0 ${width} ${height}" data-xmin="${xmin}" data-xmax="${xmax}" xmlns="http://www.w3.org/2000/svg"><title>${esc(series.map(s=>s.name).join(', '))} (${esc(unit)})</title>`;
  for(let i=0;i<5;i++){let value=ymin+(ymax-ymin)*i/4,yy=y(value);svg+=`<line class="chart-grid" stroke="var(--chart-grid)" stroke-dasharray="3 4" x1="${left}" y1="${yy}" x2="${width-right}" y2="${yy}"/><text text-anchor="end" x="${left-12}" y="${yy+4}" fill="var(--chart-label)">${num(value,unit==='dBm'?0:1)}</text>`;}
  for(let i=0;i<5;i++){const value=xmin+(xmax-xmin)*i/4;svg+=`<text text-anchor="middle" x="${x(value)}" y="${height-9}" fill="var(--chart-label)">${shortTime(value)}</text>`;}
  svg+=`<text class="chart-unit-label" text-anchor="end" x="${width-right}" y="10" fill="var(--chart-label)">${esc(unit)}</text>`;
  for(const [seriesIndex,s] of series.entries()){let d='',last=null; for(const p of s.points){if(!finite(p[0])||!finite(p[1])){last=null;continue;}const same=continuous(last,p,step);d+=`${same?(step?`H${x(p[0])}V`:'L'):'M'}${step&&same?y(p[1]):`${x(p[0])},${y(p[1])}`} `;last=p;}
    svg+=`<path class="chart-line" data-series-index="${seriesIndex}" visibility="${seriesHidden(chartId,seriesIndex)?'hidden':'visible'}" d="${d}" stroke="${s.color}" fill="none" stroke-width="1.8" ${s.dashed?'stroke-dasharray="5 4"':''}/>`;
    if(s.points.filter(p=>finite(p[1])).length===1){const p=s.points.find(p=>finite(p[1]));svg+=`<circle data-series-index="${seriesIndex}" visibility="${seriesHidden(chartId,seriesIndex)?'hidden':'visible'}" cx="${x(p[0])}" cy="${y(p[1])}" r="3" fill="${s.color}"/>`;}
  }
  svg+=`<rect class="chart-selection" visibility="hidden" y="${top}" height="${ph}"/><rect data-brush="true" x="50" y="${top}" width="730" height="${ph}" fill="transparent"/></svg>`;
  return `<div class="legend" aria-label="Pilih seri grafik">${series.map((s,i)=>`<button class="legend-item" data-chart-legend="${chartId}" data-series="${i}" aria-pressed="${!seriesHidden(chartId,i)}"><span class="legend-line ${s.dashed?'dashed':''}" style="--node-color:${s.color}"></span>${esc(s.name)}</button>`).join('')}</div><div class="chart-wrap">${svg}<div class="chart-caption"><span>Uptime UGV &middot; menit:detik</span><span>Geser untuk rentang &middot; panah kiri/kanan: detail &middot; +/- zoom</span></div><div class="chart-tools"><button class="btn small" data-chart-zoom="in">+ Zoom</button><button class="btn small" data-chart-zoom="out">&minus; Zoom</button>${button('Rentang waktu','mobile-filters','clock','small')}${Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small subtle'):''}</div></div>`;
}
function chartCard(title,subtitle,series,options={}) {return card(title,subtitle,lineChart(series,options),'<button class="icon-button" data-action="chart-export" aria-label="Unduh grafik SVG" title="Unduh grafik SVG">'+icon('download')+'</button>').replace('<section class="card">','<section class="card chart-card">');}
function rssiCard() {
  const series=[];
  for(const [id,node] of Object.entries(NODE)){if(S.filters.node&&String(S.filters.node)!==id)continue;const source=S.summary.rssi[id],stroke=seriesStroke(id);series.push({name:node.name,color:stroke,points:source.raw});if(source.ema.some(p=>finite(p[1])))series.push({name:node.name+' EMA',color:stroke,points:source.ema,dashed:true});}
  return chartCard('Kekuatan sinyal','RSSI sisi UGV · raw dan EMA jika tersedia',series,{unit:'dBm',min:-110,max:-20});
}
function sikRssiCard() {
  const sr=S.summary?.sik?.rssi||{},lat=sr.latest||{},ser=sr.series||{};
  const series=[
    {name:'UGV SiK RSSI',color:sikStroke('ugv'),points:ser.ugv_rssi||[]},
    {name:'UAV SiK RSSI',color:sikStroke('uav'),points:ser.uav_rssi||[]},
    {name:'Noise Floor',color:sikStroke('noise'),points:ser.noise||[],dashed:true},
  ];
  const strip=`<div class="sik-rssi-strip">
    <div><span>Status RF</span><strong>${badge(lat.rf_state||'NOT MEASURED',linkTone(lat.rf_state),lat.rf_state==='CONNECTED')}</strong></div>
    <div><span>UGV RSSI</span><strong class="numeric">${finite(lat.ugv_rssi_dbm)?num(lat.ugv_rssi_dbm,1)+' dBm':'N/A'}</strong></div>
    <div><span>UAV RSSI</span><strong class="numeric">${finite(lat.uav_rssi_dbm)?num(lat.uav_rssi_dbm,1)+' dBm':'N/A'}</strong></div>
    <div><span>Noise / SNR</span><strong class="numeric">${finite(lat.noise_dbm)?num(lat.noise_dbm,1)+' dBm':'N/A'} / ${finite(lat.snr_db)?num(lat.snr_db,1)+' dB':'N/A'}</strong></div>
  </div>`;
  return card('Kualitas sinyal telemetry SiK (433 MHz)','RSSI sisi UGV & UAV, Noise Floor, dan SNR dari polling ATI7 / relay UAV',`<div class="card-inner">${strip}${lineChart(series,{unit:'dBm',min:-125,max:10})}</div>`,'<button class="icon-button" data-action="chart-export" aria-label="Unduh grafik SVG" title="Unduh grafik SVG">'+icon('download')+'</button>').replace('<section class="card">','<section class="card chart-card">');
}
function sikStreamCard(limit=12) {
  const frames=(S.summary?.sik?.recent_frames||[]).slice(0,limit);
  const src=S.summary?.sik?.link?.source||'NONE';
  const body=frames.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel aliran data telemetry SiK"><table class="data-table"><thead><tr><th>Uptime</th><th>Arah</th><th class="right">Seq SiK</th><th>Tipe</th><th>Node</th><th class="right">Ukuran</th><th>CRC-32</th><th>Status</th><th class="right">SiK RSSI</th></tr></thead><tbody>${frames.map(f=>`<tr><td class="numeric">${finite(f.uptime_s)?shortTime(f.uptime_s):'N/A'}</td><td>${badge(f.direction,f.direction==='RX'?'teal':'gray')}</td><td class="right numeric strong">${num(f.sik_seq)}</td><td><code>${esc(f.frame_type||'—')}</code></td><td>${f.node_id>0?`N${num(f.node_id)} · ${esc(f.node_name||'')}`:(f.node_name||'CLUSTER')}</td><td class="right numeric">${finite(f.frame_bytes)?num(f.frame_bytes)+' B':'N/A'}</td><td class="mono">${esc(f.crc32_hex||'—')}</td><td>${badge(f.status||'—',linkTone(f.status))}</td><td class="right numeric">${finite(f.sik_rssi_dbm)||finite(f.sik_rem_rssi_dbm)?`${finite(f.sik_rssi_dbm)?num(f.sik_rssi_dbm,1):'—'}/${finite(f.sik_rem_rssi_dbm)?num(f.sik_rem_rssi_dbm,1):'—'} dBm`:'N/A'}</td></tr>`).join('')}</tbody></table></div>`:empty('Belum ada aliran frame SiK','Sambungkan USB UART ke UGV (sik_tx) atau UAV (sik_rx) untuk memantau frame telemetry secara real-time.','signal');
  return card('Aliran data telemetry UGV → UAV',`Daftar frame @SIK terbaru (${frames.length} frame terakhir · sumber ${esc(src)})`,body);
}
function nodeStatusCard() {
  return card('Status node','Link Wi-Fi dan freshness cache terbaru',`<div class="node-status-list">${S.summary.nodes.map(n=>{const config=NODE[n.node_id],linked=n.link_state==='CONNECTED',tone=linked?(n.data_state==='STALE'?'amber':'teal'):(n.link_state==='DISCONNECTED'?'red':'gray');return `<div class="node-row"><div class="node-row-top"><div class="node-title">${codeChip('N'+n.node_id,tone)}<span>${config.name}</span></div>${badge(n.link_state||'UNKNOWN',linked?'teal':n.link_state==='DISCONNECTED'?'red':'gray')}</div><div class="node-row-bottom"><span>${badge(n.data_state||'UNKNOWN',n.data_state==='AVAILABLE'?'teal':n.data_state==='STALE'?'amber':'gray')}</span><span class="numeric">${n.rssi_valid&&finite(n.rssi_dbm)?num(n.rssi_dbm)+' dBm':'RSSI N/A'}</span></div></div>`;}).join('')}</div>`, '', '<span>Link dan freshness dinilai terpisah</span>');
}
function storageCard() {
  const data=S.summary.storage,last=data.latest;
  return card('Penyimpanan UGV','Status yang dilaporkan melalui serial / relay SiK',`<div class="card-inner"><div class="storage-status"><div><h3>${last?(last.sd_ready?'MicroSD siap':'MicroSD belum siap'):'Status SD belum tersedia'}</h3><p>${esc(last?.storage_mode||'NOT MEASURED')}</p></div>${last?badge(last.sd_ready?'Ready':'Warning',last.sd_ready?'teal':'amber'):''}</div>${details([['Queue dropped · maks.',num(data.queue_dropped_max)],['Write errors · maks.',num(data.write_errors_max)],['Writer task',last?.sd_writer_task_started===true?'Aktif':last?.sd_writer_task_started===false?'Tidak aktif':'N/A'],['Slot antrean terakhir',num(last?.queue_free_slots)]])}</div>`, '', `<span>${data.reconciliation==='MICROSD SOURCE NOT IMPORTED'?'Ekspor kartu MicroSD belum diimpor':esc(data.reconciliation)}</span>`);
}
function qualityCard() {
  const a=S.summary,rows=[];
  rows.push(['File sumber terjaga','Hasil analisis memakai indeks lokal; file sumber dipertahankan.']);
  if(!a.capabilities.telemetry&&!a.capabilities.sik)rows.push(['Telemetry belum tersedia','QoS ditampilkan NOT MEASURED.']);
  if(!a.capabilities.zone&&!a.capabilities.sik)rows.push(['Data zona belum tersedia','Konektivitas tidak disimpulkan dari jumlah paket.']);
  if(!a.capabilities.sik)rows.push(['Link SiK UGV–UAV belum terekam','Sambungkan USB UART ke UGV atau UAV (SiK RX) untuk mencatat hop radio 433 MHz.']);
  if(!a.capabilities.gnss)rows.push(['GNSS/GPS belum terukur','Koordinat perangkat NOT MEASURED; pin manual diberi label USER PROVIDED.']);
  rows.push(['UTC belum tervalidasi','OWD tidak dihitung.']);
  a.issues.slice(0,3).forEach(i=>rows.push([i.severity,i.message]));
  return card('Kualitas & cakupan data','Batas interpretasi pengujian',`<div class="card-inner">${rows.map(([title,description])=>`<div class="quality-item"><div><strong>${esc(title)}</strong><span>${esc(description)}</span></div></div>`).join('')}</div>`,badge(a.issues.some(i=>i.severity==='ERROR')?'Perlu ditinjau':(a.capabilities.telemetry||a.capabilities.sik)?'Tersedia':'Data parsial',a.issues.length?'amber':'gray'));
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
  return `<div class="network-topology">
    <div class="link-stage-grid">
      <div class="link-col-nodes">
        <div class="link-stage-label">WSN Nodes (ESP32)</div>
        <div class="network-nodes">${a.nodes.map((n,index)=>{
          const config=NODE[n.node_id],linked=n.link_state==='CONNECTED',status=linked?'connected':n.link_state==='DISCONNECTED'?'disconnected':'unknown';
          const tone=linked?(n.data_state==='STALE'?'amber':'teal'):(n.link_state==='DISCONNECTED'?'red':'gray');
          const nodeQ=qMap[n.node_id];
          const pdrVal=nodeQ?.pdr?.value ?? n.node_pdr_pct;
          return `<button class="network-node ${status} ${n.data_state==='STALE'?'is-stale':''}" data-node-detail="${index}" aria-label="Detail Node ${n.node_id} ${config.name}: ${esc(n.link_state)}, ${esc(n.data_state)}">
            <div class="network-node-head">${deviceLogo('node', n.node_id, {size: 28, compact: true, showBadge: false, status: linked?(n.data_state==='STALE'?'stale':'available'):(n.link_state==='DISCONNECTED'?'disconnected':'neutral')})}<div class="network-node-title">${codeChip('N'+n.node_id,tone)}<span class="network-node-name">${config.name}</span></div></div>
            <div class="network-node-badges">${badge(n.link_state||'UNKNOWN',linked?'teal':n.link_state==='DISCONNECTED'?'red':'gray')}${badge(n.data_state||'UNKNOWN',n.data_state==='AVAILABLE'?'teal':n.data_state==='STALE'?'amber':'gray')}</div>
            <div class="network-node-metrics numeric"><span>${(n.rssi_valid||finite(n.rssi_dbm))&&finite(n.rssi_dbm)?num(n.rssi_dbm)+' dBm':'RSSI N/A'}</span><span>${finite(pdrVal)?'PDR '+fmtPct(pdrVal,1):'PDR N/A'}</span></div>
          </button>`;
        }).join('')}</div>
      </div>

      <div class="link-bridge tone-${hop1Tone}">
        <div class="link-bridge-line"></div>
        <div class="link-bridge-meta">
          <span class="link-bridge-title">Wi-Fi SoftAP · UDP:5005</span>
          ${badge(hop1State,hop1Tone,hop1State==='CONNECTED')}
          <span class="numeric small">${lastZone&&lastZone.zone_id>=0?`Zone ${num(lastZone.zone_id)} · ${esc(lastZone.zone_label)}`:'Zone N/A'}</span>
          <button type="button" class="link-bridge-jump" data-monitor-tab="connectivity">Zona ${icon('arrow')}</button>
        </div>
      </div>

      <div class="network-hub">
        <div class="link-stage-label">Gateway &amp; Buffer</div>
        <div class="hub-head">${deviceLogo('ugv', primaryUgv.id, {size: 32, compact: true, showBadge: false, status: (a.capabilities.telemetry||sikOv.ugv_tx_frames)?'available':'neutral'})}<div>${codeChip('UGV',a.capabilities.telemetry||sikOv.ugv_tx_frames?'teal':'gray')}<strong>${esc(primaryUgv.label)} · ESP32-S3</strong></div></div>
        <div class="hub-stats">
          <div><span>RAM Buffer</span><strong class="numeric">${bufferedCount}/3 node</strong></div>
          <div><span>MicroSD</span><strong>${sdOk===true?'Ready':sdOk===false?'Warning':'N/A'}</strong></div>
          <div><span>SiK TX</span><strong class="numeric">${sikOv.ugv_tx_frames?num(sikOv.ugv_tx_frames)+' frm':'—'}</strong></div>
        </div>
      </div>

      <div class="link-bridge is-sik tone-${hop2Tone}">
        <div class="link-bridge-line"></div>
        <div class="link-bridge-meta">
          <span class="link-bridge-title">SiK Radio 433 MHz · NetID 80</span>
          ${badge(hop2State,hop2Tone,hop2State==='CONNECTED')}
          <div class="link-sik-metrics numeric">
            <span>PDR ${finite(sikOv.pdr?.value)?fmtPct(sikOv.pdr.value,1):'N/A'}</span>
            <span>PLR ${finite(sikOv.plr?.value)?fmtPct(sikOv.plr.value,1):'N/A'}</span>
            <span>${finite(sikOv.throughput?.value)?fmtBitrateText(sikOv.throughput.value):(finite(sikOv.ugv_tx_throughput_bps)?fmtBitrateText(sikOv.ugv_tx_throughput_bps)+' TX':'Throughput N/A')}</span>
            <span>${(sik.rssi?.latest?.valid)?`RSSI ${finite(sik.rssi.latest.ugv_rssi_dbm)?num(sik.rssi.latest.ugv_rssi_dbm,0):'—'}/${finite(sik.rssi.latest.uav_rssi_dbm)?num(sik.rssi.latest.uav_rssi_dbm,0):'—'} dBm`:`CRC err ${num(sikOv.crc_errors??0)}`}</span>
          </div>
          <button type="button" class="link-bridge-jump" data-monitor-tab="qos">QoS SiK ${icon('arrow')}</button>
        </div>
      </div>

      <div class="network-uav-card tone-${hop2Tone}">
        <div class="link-stage-label">Aerial Receiver (RX-Only)</div>
        <div class="hub-head">${deviceLogo('uav', primaryUav.id, {size: 32, compact: true, showBadge: false, status: hop2State==='CONNECTED'?'available':(hop2State==='DEGRADED'?'stale':(hop2State==='DISCONNECTED'?'disconnected':'neutral'))})}<div>${codeChip('UAV',hop2Tone)}<strong>${esc(sikLink.uav_id||primaryUav.label)} · ESP32 DevKit V1</strong></div></div>
        <div class="uav-card-badges">${badge(hop2State,hop2Tone,hop2State==='CONNECTED')}${badge('RX-Only · Wi-Fi Off','gray')}</div>
        <div class="hub-stats">
          <div><span>${sikOv.total_rx_frames?'Frame valid (UAV)':'Terkirim (UGV TX)'}</span><strong class="numeric">${sikOv.total_rx_frames?`${num(sikOv.unique_rx)}/${num(sikOv.expected)}`:(sikOv.ugv_tx_frames?`${num(sikOv.ugv_tx_frames)} frm`:'N/A')}</strong></div>
          <div><span>${uavNodes.some(n=>n.has_data)?'Node di UAV':'Node diteruskan'}</span><strong class="uav-node-chips">${uavNodes.some(n=>n.has_data)?uavNodes.filter(n=>n.has_data).map(n=>'N'+n.node_id).join(' '):((sik.sent_nodes||[]).map(n=>'N'+n).join(' ')||'—')}</strong></div>
          <div><span>SiK RSSI / SNR</span><strong class="numeric">${sik.rssi?.latest?.valid?`${finite(sik.rssi.latest.uav_rssi_dbm)?num(sik.rssi.latest.uav_rssi_dbm,1):num(sik.rssi.latest.ugv_rssi_dbm,1)} dBm${finite(sik.rssi.latest.snr_db)?` · ${num(sik.rssi.latest.snr_db,1)} dB`:''}`:'N/A'}</strong></div>
        </div>
      </div>
    </div>
  </div>`;
}
function realLinkPanel() {
  const a=S.summary,sik=a.sik||{},sikLink=sik.link||{},sikRssi=sik.rssi?.latest||{};
  const liveTag=a.session.mode==='live'&&S.live.active&&S.live.session_id===a.session.id?badge('LIVE · '+(S.live.device_role||'UART'),'teal',true):badge('SESI TERSIMPAN','gray');
  const rssiFoot=sikRssi.valid?`SiK RSSI: UGV ${finite(sikRssi.ugv_rssi_dbm)?num(sikRssi.ugv_rssi_dbm,1)+' dBm':'N/A'} · UAV ${finite(sikRssi.uav_rssi_dbm)?num(sikRssi.uav_rssi_dbm,1)+' dBm':'N/A'}${finite(sikRssi.snr_db)?' · SNR '+num(sikRssi.snr_db,1)+' dB':''}`:'';
  return card('Kondisi real link komunikasi','Alur data WSN (Wi-Fi UDP) → UGV RAM Buffer → SiK Radio 433 MHz → UAV (RX-Only)',`<div class="card-inner">${realLinkSchematic()}</div>`,liveTag,`<span>Pin SiK UART: GPIO17 (TX) / GPIO18 (RX) · 57600 baud · Air 64 kbps (ECC ON, RTSCTS=0)</span><span>${finite(sikLink.last_rx_age_ms)?`Last SiK RX age: ${num(sikLink.last_rx_age_ms)} ms`:rssiFoot}</span>`);
}
function qosDualPanel() {
  const rows=S.summary.qos,sik=S.summary.sik||{},sikOv=sik.overview||{},sikLink=sik.link||{},sikRssi=sik.rssi?.latest||{};
  const wsnCard=card('QoS Hop 1 · WSN → UGV','Metrik per node pada observation window aktif',rows.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel QoS WSN ke UGV"><table class="data-table"><thead><tr><th>Node</th><th class="right">Unique / Exp</th><th class="right">PDR</th><th class="right">PLR</th><th class="right">Throughput</th><th class="right">IAT</th></tr></thead><tbody>${rows.map(q=>`<tr><td class="strong">${q.node_name}</td><td class="right numeric">${num(q.unique)} / ${num(q.expected)}</td><td class="right numeric">${fmtPct(q.pdr.value,2)}</td><td class="right numeric">${fmtPct(q.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(q.throughput?.value)}</td><td class="right numeric">${fmtUnit(q.iat?.mean,1,'ms')}</td></tr>`).join('')}</tbody></table></div>`:empty('QoS WSN belum tersedia','Belum ada record udp_rx langsung dari UGV pada sesi ini.','qos'),`<button class="btn small subtle" data-view="qos">Analisis QoS ${icon('arrow')}</button>`);
  const sikRows=[
    ['Status link SiK',badge(sikLink.state||'NOT MEASURED',linkTone(sikLink.state),sikLink.state==='CONNECTED')],
    ['Frame unik / expected',sikOv.expected?`${num(sikOv.unique_rx)} / ${num(sikOv.expected)} (${num(sikOv.node_frames)} node · ${num(sikOv.hb_frames)} hb)`:'N/A'],
    ['PDR / PLR SiK',finite(sikOv.pdr?.value)?`${fmtPct(sikOv.pdr.value,2)} / ${fmtPct(sikOv.plr.value,2)}`:'NOT MEASURED'],
    ['Throughput SiK',fmtBitrateText(sikOv.throughput?.value)],
    ['SiK RSSI (UGV / UAV)',sikRssi.valid?`${finite(sikRssi.ugv_rssi_dbm)?num(sikRssi.ugv_rssi_dbm,1)+' dBm':'N/A'} / ${finite(sikRssi.uav_rssi_dbm)?num(sikRssi.uav_rssi_dbm,1)+' dBm':'N/A'}`:'N/A'],
    ['Noise / SNR SiK',finite(sikRssi.noise_dbm)||finite(sikRssi.snr_db)?`${finite(sikRssi.noise_dbm)?num(sikRssi.noise_dbm,1)+' dBm':'N/A'} / ${finite(sikRssi.snr_db)?num(sikRssi.snr_db,1)+' dB':'N/A'}`:'N/A'],
    ['IAT mean / Jitter',finite(sikOv.iat_mean_ms)?`${num(sikOv.iat_mean_ms,1)} ms / ${fmtUnit(sikOv.iat_jitter_mean_ms,1,'ms')}`:'N/A'],
    ['CRC / Framing / JSON Err',`${num(sikOv.crc_errors??0)} / ${num(sikOv.framing_errors??0)} / ${num(sikOv.json_errors??0)}`],
    ['UGV TX / Deferred',sikOv.ugv_tx_frames?`${num(sikOv.ugv_tx_frames)} terkirim · ${num(sikOv.ugv_tx_deferred)} ditunda`:'N/A (tidak merekam port UGV)'],
  ];
  const sikCard=card('QoS Hop 2 · UGV → UAV (SiK Radio)','Link Holybro 433 MHz · NetID 80 · 64 kbps ECC',`<div class="card-inner">${details(sikRows)}</div>`,`<button class="btn small subtle" data-view="qos">Detail SiK ${icon('arrow')}</button>`,'<span>OWD: NOT MEASURED (UTC belum tersinkronisasi)</span>');
  return `<div class="grid two-columns qos-highlight-grid">${wsnCard}${sikCard}</div>`;
}
function overview() {
  const a=S.summary,o=a.overview,sik=a.sik||{},sikOv=sik.overview||{},sikLink=sik.link||{},sikRssi=sik.rssi?.latest||{};
  const activeThr=activeThroughputValue(o,sikOv);
  const thrFmt=fmtBitrate(activeThr);
  const sikPdr=sikOv.pdr?.value;
  const sikKpiNote=finite(sikPdr)
    ? `${esc(sikLink.state)} · PLR ${fmtPct(sikOv.plr?.value,2)} · CRC err ${num(sikOv.crc_errors??0)}`
    : `${esc(sikLink.state||'NOT MEASURED')}${sikOv.ugv_tx_frames?` · TX ${num(sikOv.ugv_tx_frames)} frm`:''}${sikRssi.valid&&finite(sikRssi.ugv_rssi_dbm)?` · RSSI ${num(sikRssi.ugv_rssi_dbm,1)} dBm`:''}`;
  return heading('Ringkasan pengujian',sourceCaption(),exportActions())+monitorSubtabs()+filters()+realLinkPanel()+`<div class="grid kpi-grid">${kpi('Paket teramati',num(o.telemetry),'paket',`${o.source_role==='UAV'?'SiK RX di UAV':'UDP di UGV'} · ${num(o.observed_nodes)}/3 node teramati`,'teal')}${kpi('WSN → UGV PDR',num(o.pdr.value,2),finite(o.pdr.value)?'%':'',finite(o.pdr.value)?`PLR ${fmtPct(100-o.pdr.value,2)} · ${num(o.unique)}/${num(o.expected)}`:'NOT MEASURED · belum ada udp_rx',finite(o.pdr.value)?(o.pdr.value>=95?'teal':o.pdr.value>=80?'amber':'red'):'neutral')}${kpi('Throughput',thrFmt.val,thrFmt.unit,finite(o.throughput?.value)?'Agregat payload unik WSN → UGV':(finite(activeThr)?(sikLink.source==='UGV_RF_ATI7'||sikLink.source==='UGV_TX'?'Laju kirim frame SiK UGV → UAV (TX)':'Frame unik SiK UGV → UAV (RX)'):'NOT MEASURED'),finite(activeThr)?'teal':'neutral')}${kpi('SiK UGV → UAV PDR',num(sikPdr,2),finite(sikPdr)?'%':'',sikKpiNote,linkTone(sikLink.state))}</div>`+qosDualPanel()+`<div class="grid overview-grid">${rssiCard()}${nodeStatusCard()}</div><div class="page-section">${sikRssiCard()}</div><div class="page-section">${sikStreamCard(10)}</div>${renderMapPanel(a)}<div class="grid bottom-grid">${zoneBrief()}${storageCard()}</div><div class="grid two-columns">${qualityCard()}${card('Profil SiK Radio aktif','Konfigurasi S0–S15 pada UGV dan UAV',`<div class="card-inner">${details([['Frekuensi & Kanal','433.050–434.800 MHz · 20 ch'],['NetID / TX Power','NetID 80 · 20 dBm (100 mW)'],['Serial / Air Speed','57600 baud · 64 kbps · ECC ON'],['Framing & Pins','MAVLINK=0 · RTSCTS=0 · TX17 / RX18']])}</div>`)}</div>`;
}
function activeThroughputValue(o,sikOv) {
  return finite(o?.throughput?.value) ? o.throughput.value : (finite(sikOv?.throughput?.value) ? sikOv.throughput.value : sikOv?.ugv_tx_throughput_bps);
}
function zoneBrief() {
  const c=S.summary.connectivity,last=c.latest;
  return card('Konektivitas & zona Wi-Fi','Asosiasi Wi-Fi SoftAP (Zone ID 0–7)',last?`<div class="card-inner"><div class="connectivity-stat"><div class="zone-number">${last.wifi_monitor_ok&&last.zone_id>=0?num(last.zone_id):'—'}</div><div><h3>${esc(last.zone_label||'UNKNOWN')}</h3><p>${num(last.station_count)} station · connected mask ${esc(last.connected_mask)} · usable mask ${esc(last.usable_mask)}${last.relayed_via_sik?' · via SiK':''}</p></div></div></div>`:empty('Tidak ada sampel zona','Sesi ini belum memiliki record Wi-Fi Zone Monitor.','connectivity'),`<button class="btn small subtle" data-view="connectivity">Detail ${icon('arrow')}</button>`);
}
function qosBrief() {
  const rows=S.summary.qos;
  return card('QoS WSN → UGV per node','Window observasi dibandingkan dengan ringkasan firmware',rows.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel QoS node"><table class="data-table"><thead><tr><th>Node</th><th class="right">Unique / expected</th><th class="right">PDR</th><th class="right">PLR</th><th class="right">Throughput</th><th class="right">Firmware PDR</th></tr></thead><tbody>${rows.map(q=>`<tr><td class="strong">${q.node_name}</td><td class="right numeric">${num(q.unique)} / ${num(q.expected)}</td><td class="right numeric">${fmtPct(q.pdr.value,2)}</td><td class="right numeric">${fmtPct(q.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(q.throughput?.value)}</td><td class="right numeric">${fmtPct(q.firmware_pdr,2)}</td></tr>`).join('')}</tbody></table></div>`:empty('QoS WSN belum dapat diukur','Tidak ada telemetry udp_rx valid pada sesi/filter ini.','qos'),`<button class="btn small subtle" data-view="qos">Detail ${icon('arrow')}</button>`, '<span>Perbedaan window impor dan kumulatif firmware dapat menghasilkan PDR berbeda</span>');
}
function liveView() {
  const l=S.live,active=l.active;
  const roleLabel=l.device_role?badge(l.device_role,'teal'):badge('Auto UGV / UAV','gray');
  const controls=active?`<div class="notice"><span class="dot live-pulse"></span><div><strong>${esc(stateLabels[l.status])}</strong>${l.device_role?' · '+esc(l.device_role):''}<br>${esc(l.message)}</div></div>${button('Hentikan & simpan sesi','stop-capture','stop','danger')}`:`<form id="capture-form" class="connection-form"><label>Nama pengujian<input id="capture-name" placeholder="Contoh: Uji jarak SiK 100m" value="${esc(S.form.name)}" maxlength="120"></label><label>Port USB UART (UGV atau UAV)<div class="form-row"><select id="capture-port"><option value="">Deteksi perangkat baru</option>${S.ports.map(p=>`<option value="${esc(p.device)}" ${S.form.port===p.device?'selected':''}>${esc(p.device)} · ${esc(p.description)}</option>`).join('')}</select><button class="icon-button" data-action="ports-refresh" type="button" aria-label="Perbarui daftar port">${icon('refresh')}</button></div></label><p class="form-hint">Baud rate 115200. Hubungkan salah satu (UGV ESP32-S3 atau UAV-01 SiK RX); dashboard otomatis mengenali prefix serialnya.</p><label>Durasi (detik, opsional)<input id="capture-duration" type="number" min="1" max="604800" placeholder="Sampai dihentikan" value="${esc(S.form.duration)}"></label><p class="form-hint">Durasi dimulai dari record valid pertama. Tidak mengubah firmware perangkat.</p><button type="submit" class="btn primary">${icon('play')} Mulai monitoring</button></form>`;
  const info=l.session_id?`<div class="recording-panel"><div class="recording-indicator"><span class="big-dot"></span><div><h3>${esc(l.name||'Pengujian UGV/UAV')}</h3><p class="small">${esc(l.message||'Arsip tersimpan')}</p></div>${badge(active?'LIVE':'ARSIP',active?'teal':'gray',active)}</div><div class="recording-stats"><div class="recording-stat"><div class="value">${num(l.records)}</div><div class="label">record valid</div></div><div class="recording-stat"><div class="value">${num(l.raw_lines)}</div><div class="label">baris serial mentah</div></div><div class="recording-stat"><div class="value">${num(l.disconnections)}</div><div class="label">koneksi terputus</div></div></div>${details([['Peran terdeteksi',esc(l.device_role||'Menunggu stream')],['Data pertama',date(l.first_record_at)],['Data terakhir',date(l.last_record_at)],['Port',esc(l.port||'Menunggu perangkat')+' · 115200 baud'],['Selesai',l.ended_at?date(l.ended_at):'Masih berlangsung'],['Antrean serial',finite(l.serial_pending_bytes)?num(l.serial_pending_bytes)+' byte':'N/A'],['Antrean indeks',num(l.index_pending_records)],['Selisih relatif clock',finite(l.relative_clock_divergence_s)?num(l.relative_clock_divergence_s,3)+' s (bukan OWD)':'N/A']])}<div class="recording-path"><strong>Folder data mentah</strong><code>${esc(l.folder)}</code></div><div style="margin-top:16px">${button('Buka data pengujian ini','open-live-session','arrow','small')}</div></div>`:empty('Siap menerima data UGV atau UAV','Mulai monitoring, lalu sambungkan USB UART ke UGV atau UAV-01. Record serial otomatis disimpan dan dianalisis.','live');
  return heading('Live Monitoring','Pantau USB UART UGV atau UAV-01 secara langsung pada satu port serial. Tutup Serial Monitor lain sebelum memulai.',button('Lihat riwayat','history','sessions'))+`<div class="grid live-layout">${card('Koneksi UART tunggal','Otomatis mengenali UGV (TELEMETRY_JSON / SYSTEM_JSON) dan UAV (UAV_JSON)',`<div class="card-inner">${controls}</div>`,active?badge('Port aktif','teal'):roleLabel)}<div class="stack">${card(active?'Pengujian sedang berlangsung':'Rekaman terakhir','Browser dapat ditutup tanpa menghentikan backend',info)}${card('Alur akuisisi','UGV-only maupun UAV-only didukung',`<div class="card-inner capture-steps"><div class="capture-step"><div><strong>Pilih port UGV atau UAV</strong>UGV merekam UDP WSN + status SiK TX; UAV merekam SiK RX + QoS link udara + data node yang diteruskan.</div></div><div class="capture-step"><div><strong>Raw spool aman</strong>Seluruh baris serial disimpan mentah ke <code>serial_raw.jsonl</code> sebelum diindeks ke CSV &amp; SQLite.</div></div><div class="capture-step"><div><strong>Analisis instan</strong>Buka Ringkasan atau Kualitas Jaringan untuk melihat kondisi real link dan metrik QoS.</div></div></div>`)}</div></div>`;
}
function sessionsView() {
  return heading('Riwayat pengujian','Setiap sesi menyimpan waktu pengambilan, status rekaman, dan sumber data.',button('Pindai folder results','scan','refresh')+button('Monitoring baru','go-live','plus','primary'))+`<div class="session-grid">${S.sessions.map(s=>`<section class="card session-card ${S.id===s.id?'selected':''}"><div class="session-card-top">${badge(s.mode==='live'?'UART CAPTURE':'FILE IMPORT',s.mode==='live'?'teal':'gray')}${sessionBadge(s)}</div><h3>${esc(s.name)}</h3><p class="session-time">${date(s.captured_at)}</p><p class="session-time">Data terakhir: ${s.last_data_at?date(s.last_data_at):'Belum ada record'}</p><div class="session-card-bottom"><span>${num(s.record_count)} record logis</span><button class="btn small" data-session="${s.id}">Buka sesi ${icon('arrow')}</button></div></section>`).join('')||`<section class="card">${empty('Belum ada sesi tersimpan','Mulai monitoring UART atau impor hasil pengujian.','sessions',button('Mulai monitoring','go-live','play','primary'))}</section>`}</div>`;
}
function connectivityView() {
  const c=S.summary.connectivity;
  const chart=chartCard('Timeline zona','Zone ID terkonfirmasi · gap saat observasi tidak valid',[{name:'Zone ID',color:seriesStroke(1),points:c.series.map(p=>[p[0],p[1],p[2]])}],{unit:'zone',min:0,max:7,step:true});
  const total=Object.values(c.occupancy_seconds).reduce((a,b)=>a+b,0);
  return heading('Konektivitas & zona',sourceCaption(),exportActions())+monitorSubtabs()+filters()+realLinkPanel()+`<div class="grid two-columns">${zoneBrief()}${card('Durasi zona teramati','Interval valid antar-sampel; tanpa ekstrapolasi akhir',`<div class="card-inner">${Object.entries(c.occupancy_seconds).map(([zone,seconds])=>`<div class="occupancy-bar"><span class="occupancy-label">${ZONES[zone]}</span><div class="occupancy-track"><div class="occupancy-fill" style="width:${total?seconds/total*100:0}%"></div></div><span class="occupancy-value">${num(seconds,1)} s · ${num(total?seconds/total*100:0,1)}%</span></div>`).join('')||'<p class="small">NOT MEASURED · belum ada interval zona yang valid.</p>'}</div>`,'',`<span>Coverage unknown: ${duration(c.unknown_seconds)} · batas gap analisis 3 detik</span>`)}</div><div class="stack">${chart}${rssiCard()}${chartCard('Connected dan usable mask','Bit 1 / 2 / 4 untuk node 1 / 2 / 3',[{name:'Connected',color:seriesStroke(1),points:c.series.map(p=>[p[0],p[3]>=0?p[3]:null,p[2]])},{name:'Usable',color:seriesStroke(2),points:c.series.map(p=>[p[0],p[4]>=0?p[4]:null,p[2]])}],{unit:'mask',min:0,max:7,step:true})}${card('Transisi zona','Diturunkan dari perubahan sampel valid yang berurutan',c.transitions.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel transisi zona"><table class="data-table"><thead><tr><th>Uptime UGV</th><th>Dari</th><th>Ke</th><th>Basis</th></tr></thead><tbody>${c.transitions.map(t=>`<tr><td>${shortTime(t.time)}</td><td>${ZONES[t.old]}</td><td>${ZONES[t.new]}</td><td>${badge('DERIVED','gray')}</td></tr>`).join('')}</tbody></table></div>`:empty('Tidak ada transisi teramati','Data tetap atau belum cukup untuk menunjukkan perubahan zona.','connectivity'))}</div>`;
}
function qosView() {
  const sik=S.summary.sik||{},sikLink=sik.link||{},sikOv=sik.overview||{},sikSessions=sik.sessions||[],sikRssi=sik.rssi?.latest||{};
  const sikCharts=(sik.series?.throughput?.some(p=>finite(p[1]))||sik.series?.iat?.some(p=>finite(p[1])))
    ? `<div class="grid two-columns page-section">${chartCard('Throughput SiK Radio (UGV → UAV)','Laju terima frame unik @SIK di UAV',[{name:'SiK Throughput',color:sikStroke('ugv'),points:sik.series.throughput||[]}],{unit:'bit/s'})}${chartCard('IAT SiK Radio (UGV → UAV)','Selang kedatangan antar-frame unik di UAV',[{name:'SiK IAT',color:sikStroke('iat'),points:sik.series.iat||[]}],{unit:'ms'})}</div>`
    : '';
  const rssiSummary=sikRssi.valid?`${finite(sikRssi.ugv_rssi_dbm)?num(sikRssi.ugv_rssi_dbm,1):'—'} / ${finite(sikRssi.uav_rssi_dbm)?num(sikRssi.uav_rssi_dbm,1):'—'} dBm`:'N/A';
  const sikSection=card('Hop 2 · Link SiK Radio 433 MHz (UGV → UAV)',`NetID 80 · 57600 baud UART · 64 kbps Air · ECC ON · RTSCTS=0`,
    `<div class="card-inner">
      <div class="grid four-metrics-inline">
        <div><span>Status Link</span><strong>${badge(sikLink.state||'NOT MEASURED',linkTone(sikLink.state),sikLink.state==='CONNECTED')}</strong></div>
        <div><span>PDR / PLR</span><strong class="numeric">${finite(sikOv.pdr?.value)?`${fmtPct(sikOv.pdr.value,2)} / ${fmtPct(sikOv.plr.value,2)}`:'NOT MEASURED'}</strong></div>
        <div><span>Throughput</span><strong class="numeric">${fmtBitrateText(sikOv.throughput?.value)}</strong></div>
        <div><span>SiK RSSI (UGV/UAV)</span><strong class="numeric">${rssiSummary}</strong></div>
      </div>
      ${sikSessions.length?`<div class="table-wrap" style="margin-top:16px" tabindex="0" role="region" aria-label="Tabel sesi SiK Radio"><table class="data-table"><thead><tr><th>UGV / UAV Boot</th><th>Seq SiK</th><th class="right">Unique / Exp</th><th class="right">PDR</th><th class="right">PLR</th><th class="right">Throughput</th><th class="right">IAT mean</th><th class="right">Jitter mean</th></tr></thead><tbody>${sikSessions.map(s=>`<tr><td><code>${esc(s.ugv_boot_id||'UNKNOWN')}</code><br><span class="muted small">UAV: ${esc(s.uav_boot_id||'UNKNOWN')}</span></td><td class="numeric">${num(s.first_seq)}–${num(s.last_seq)}</td><td class="right numeric">${num(s.unique)} / ${num(s.expected)}</td><td class="right numeric">${fmtPct(s.pdr.value,2)}</td><td class="right numeric">${fmtPct(s.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(s.throughput?.value)}</td><td class="right numeric">${fmtUnit(s.iat?.mean,1,'ms')}</td><td class="right numeric">${fmtUnit(s.iat_variation?.mean,1,'ms')}</td></tr>`).join('')}</tbody></table></div>`:`<p class="small muted" style="margin-top:14px">${sikOv.ugv_tx_frames?`Terekam ${num(sikOv.ugv_tx_frames)} frame TX dari UGV (${num(sikOv.ugv_tx_deferred)} ditunda). ${sikLink.state==='CONNECTED'?'RF link SiK terdeteksi CONNECTED via ATI7; hubungkan USB UAV untuk melihat PDR &amp; unique_RX di sisi penerima.':'Belum ada balasan frame di sisi UAV.'}`:'Belum ada frame SiK Radio (sik_rx / sik_tx) pada sesi ini.'}</p>`}
    </div>`,badge(sikLink.source||'NONE','gray'));

  return heading('Kualitas jaringan',sourceCaption(),exportActions())+monitorSubtabs()+filters()+sikSection+sikCharts+`<div class="page-section">${sikRssiCard()}</div><div class="page-section">${sikStreamCard(25)}</div><div class="page-section">${qosBrief()}</div><div class="page-section">${card('Hop 1 · Detail metrik WSN → UGV per run dan boot','Tidak menggabungkan sequence antar-boot',S.summary.qos.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel detail QoS WSN ke UGV"><table class="data-table"><thead><tr><th>Node / boot</th><th>Sequence window</th><th class="right">PDR / PLR</th><th class="right">Throughput</th><th class="right">IAT mean</th><th class="right">IAT variation mean</th><th>Cross-check sumber</th></tr></thead><tbody>${S.summary.qos.map(q=>`<tr><td><strong>${q.node_name}</strong><br><code>${esc(q.boot_id||'UNKNOWN')}</code></td><td>${num(q.first_seq)}–${num(q.last_seq)}<br><span class="muted small">${esc(q.clock_basis)}</span></td><td class="right numeric">${fmtPct(q.pdr.value,2)} / ${fmtPct(q.plr.value,2)}</td><td class="right numeric">${fmtBitrateText(q.throughput?.value)}</td><td class="right numeric">${fmtUnit(q.iat.mean,1,'ms')}</td><td class="right numeric">${fmtUnit(q.iat_variation.mean,1,'ms')}</td><td>${badge(q.comparison?.status||'NOT COMPARABLE',q.comparison?.status==='REVIEW_DIFFERENCE'?'amber':'gray')+`<div class="small muted">Logger: ${esc(q.logger_status||'NOT AVAILABLE')}</div>`}</td></tr>`).join('')}</tbody></table></div>`:empty('Metrik WSN belum tersedia','Perlu telemetry udp_rx valid dengan sequence dan timestamp.','qos'))}</div><div class="grid two-columns page-section">${card('Formula PDR, PLR & Throughput','Berlaku konsisten untuk Hop 1 (WSN→UGV) & Hop 2 (SiK UGV→UAV)',`<div class="card-inner"><code class="formula">PDR = unique_RX / (highest_seq − first_seq + 1) × 100   |   PLR = 100 − PDR</code><code class="formula">Throughput = (8 × total_byte_unik) / durasi_observasi_positif   [bit/s]</code><p class="small">Duplicate, OUTSIDE_WINDOW, dan CRC_ERROR tidak menambah unique_RX.</p></div>`)}${card('Waktu & sinkronisasi','Batas interpretasi metrik',`<div class="card-inner">${details([['OWD','NOT MEASURED'],['UTC perangkat','Belum tersinkronisasi'],['Throughput','Bitrate efektif payload unik (bit/s)'],['IAT variation','Bukan OWD jitter RFC 3393']])}</div>`)}</div>`;
}
function telemetryView() {
  const node=S.filters.node?Number(S.filters.node):S.nodeTab,config=NODE[node]||NODE[1];
  const features=S.summary.features[node]||{};
  const hasAnySamples=Object.values(features).some(pts=>pts.some(p=>finite(p[0])&&finite(p[1])));
  return heading('Telemetry node','Nilai fitur dan decision yang tersedia dari payload UDP UGV atau relay SiK UAV.',exportActions())+monitorSubtabs()+filters()+`<div class="node-tabs">${Object.entries(NODE).map(([id,n])=>`<button class="node-tab ${Number(id)===node?'active':''}" data-node-tab="${id}">${deviceLogo('node', id, {size: 24, compact: true, showBadge: false})}<span>N${id} · ${n.name}</span></button>`).join('')}</div>${hasAnySamples?`<div class="grid two-columns">${Object.entries(features).map(([name,points])=>chartCard(esc(name),`${config.name} · nilai fitur dari payload`,[{name:config.name,color:seriesStroke(node),points}],{unit:name.endsWith('_hz')?'Hz':name.endsWith('_pct')?'%':name.endsWith('_m_s2')?'m/s²':'nilai sumber'})).join('')}</div>`:`<section class="card">${empty(`Belum ada sampel telemetry untuk Node ${node} (${config.name})`,'Sesi atau rentang filter saat ini tidak memuat fitur valid untuk node ini.', 'signal', Object.values(S.filters).some(Boolean)?button('Reset filter','reset-filter','refresh','small'):'')}</section>`}`;
}
function latestView() {
  const nodes=S.summary.nodes,snapshots=S.summary.snapshots;
  return heading('Latest-State Buffer','State dan payload terakhir pada RAM buffer UGV atau mirror relay SiK di UAV.',exportActions())+monitorSubtabs()+filters()+`<div class="grid three-columns nodes-wide">${nodes.map((n,i)=>{const tone=n.link_state==='CONNECTED'?(n.data_state==='STALE'?'amber':'teal'):(n.link_state==='DISCONNECTED'?'red':'gray');return `<section class="card node-detail"><div class="node-detail-top">${deviceLogo('node', n.node_id, {size: 36, compact: true, status: n.link_state==='CONNECTED'?(n.data_state==='STALE'?'stale':'available'):(n.link_state==='DISCONNECTED'?'disconnected':'neutral')})}<div><h3>Node ${n.node_id} · ${NODE[n.node_id].name}</h3>${badge(n.data_state||'UNKNOWN',n.data_state==='AVAILABLE'?'teal':n.data_state==='STALE'?'amber':'gray')}</div></div>${details([['Link',esc(n.link_state||'UNKNOWN')],['Memiliki data',n.has_data===true?'Ya':n.has_data===false?'Belum':'Unknown'],['Latest sequence',n.has_data===false?'—':num(n.latest_seq)],['State version',num(n.state_version)],[n.age_is_estimate?'Age estimasi saat RX':'Age sumber',finite(n.age_ms)?num(n.age_ms)+' ms':'N/A'],['Boot ID',`<code>${esc(n.boot_id||'UNKNOWN')}</code>`],['Basis',esc(n.state_basis||'UNKNOWN')],['Payload',esc(n.payload_status||'NOT AVAILABLE')],['UGV run',`<code>${esc(n.ugv_boot_id||'UNKNOWN')}</code>`]])}<button class="btn small" data-node-detail="${i}">${icon('data')} Lihat payload &amp; state</button></section>`;}).join('')}</div>${card('Cluster snapshots',`${num(snapshots.length)} snapshot terakhir tersedia dalam indeks`,snapshots.length?snapshots.slice().reverse().map((s,idx)=>`<div class="snapshot-row"><div><h3>${esc(s.reason||s.event_type||'Snapshot')}</h3><p>UGV ${esc(s.ugv_boot_id)} · uptime ${shortTime(s.rx_uptime_ms/1000)}</p></div><button class="btn small" data-snapshot="${snapshots.length-1-idx}">Buka snapshot ${icon('arrow')}</button></div>`).join(''):empty('Snapshot belum tersedia','File kosong atau tidak diimpor.','latest'))}`;
}
function eventsView() {
  return heading('Events & Storage',sourceCaption(),exportActions())+filters()+`<div class="grid two-columns">${storageCard()}${qualityCard()}</div>${recordsCard(true)}`;
}
function recordsCard(events=false) {
  const types=events?['sd_status','system_status','ugv_gps','wifi_status','zone_transition','node_state_transition','cluster_snapshot','sik_tx','sik_status','uav_status','uav_ready']:['udp_rx','sik_rx','sik_tx','sik_status','uav_status','uav_ready','ugv_gps','wifi_status','sd_status','system_status','zone_transition','node_state_transition','cluster_snapshot','delivery_status'];
  const activeType=types.includes(S.recordType)?S.recordType:'';
  return card(events?'Event explorer':'Record explorer','Klik baris untuk melihat raw record dan provenance file/baris',`<div class="toolbar"><input id="record-search" type="search" placeholder="Cari node, sequence, event, atau isi JSON…" value="${esc(S.search)}" aria-label="Cari record"><select id="record-type" aria-label="Jenis record"><option value="">Semua jenis record</option>${types.map(t=>`<option value="${t}" ${activeType===t?'selected':''}>${t}</option>`).join('')}</select>${button('Cari','search-records','search','small')}${S.search||activeType?button('Reset','clear-records-filter','refresh','small subtle'):''}</div><div class="table-wrap" tabindex="0" role="region" aria-label="Tabel data, geser untuk kolom lainnya"><table class="data-table"><thead><tr><th>Uptime</th><th>Jenis record</th><th>Sumber / Node</th><th class="table-mobile-hide">Boot</th><th class="right">Seq</th><th>Status / zona</th><th></th></tr></thead><tbody>${S.records.map((r,i)=>`<tr data-record-index="${i}" tabindex="0" aria-label="Buka record ${r._id}"><td class="numeric">${finite(r.rx_uptime_ms)?shortTime(r.rx_uptime_ms/1000):'N/A'}</td><td><code>${esc(r.record_type)}</code></td><td>${esc(r.node_name||(r.record_type==='ugv_gps'?(r.ugv_id||'UGV-01'):null)||(r.uav_id&&r.record_type?.startsWith('uav')?r.uav_id:null)||'—')}</td><td class="table-mobile-hide mono">${esc(r.boot_id||r.ugv_boot_id||r.uav_boot_id||'UNKNOWN')}</td><td class="right numeric">${num(r.sik_seq??r.seq)}</td><td>${badge(r.link_state||r.status||r.fix_type||r.zone_label||r.storage_mode||'SOURCE DATA',linkTone(r.link_state||r.status||r.fix_type))}</td><td>${icon('chevron')}</td></tr>`).join('')||'<tr><td colspan="7"><div class="empty"><h3>Belum ada record sesuai filter</h3><p>Ubah pencarian atau pilih sesi lain.</p></div></td></tr>'}</tbody></table></div><div class="pagination"><span>${S.total?`${num(S.offset+1)}–${num(Math.min(S.offset+50,S.total))} dari ${num(S.total)}`:'0 record'}</span><div class="buttons"><button class="btn small" data-action="page-prev" ${S.offset===0?'disabled':''}>Sebelumnya</button><button class="btn small" data-action="page-next" ${S.offset+50>=S.total?'disabled':''}>Berikutnya</button></div></div>`,button('Ekspor CSV','csv-export','download','small subtle'));
}
function dataView() {return heading('Data Explorer','Periksa record canonical dan telusuri ke file sumber. Raw field yang tidak dikenal tetap tersedia.',exportActions())+filters()+recordsCard();}
function compareView() {
  const options = chosen => `<option value="">Pilih sesi</option>${S.sessions.map(s=>`<option value="${s.id}" ${chosen===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}`;
  const rows=S.comparisons;
  const metrics=[['Waktu data',s=>date(s.session.captured_at)],['Paket teramati',s=>num(s.overview.telemetry)],['Node teramati',s=>num(s.overview.observed_nodes)],['Cakupan observasi',s=>duration(s.overview.duration.value)],['WSN → UGV PDR',s=>fmtPct(s.overview.pdr.value,2)],['Throughput WSN → UGV',s=>fmtBitrateText(s.overview.throughput?.value)],['SiK UGV → UAV status',s=>esc(s.sik?.link?.state||'NOT MEASURED')],['SiK UGV → UAV PDR',s=>fmtPct(s.sik?.overview?.pdr?.value,2)],['SiK Throughput',s=>fmtBitrateText(s.sik?.overview?.throughput?.value)],['Transisi zona',s=>num(s.overview.zone_transitions)],['Queue dropped maks.',s=>num(s.storage.queue_dropped_max)]];
  return heading('Bandingkan pengujian','Bandingkan ringkasan sesi dengan definisi window yang sama; boot dan sequence tetap terpisah.')+`<div class="compare-pickers"><label>Pengujian pertama<select id="compare-a">${options(S.compareIds[0])}</select></label><label>Pengujian kedua<select id="compare-b">${options(S.compareIds[1])}</select></label></div>`+(rows.length===2?card('Perbandingan sesi','Nilai N/A tetap dipertahankan',`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel perbandingan sesi"><table class="data-table"><thead><tr><th>Metrik</th>${rows.map(s=>`<th>${esc(s.session.name)}</th>`).join('')}</tr></thead><tbody>${metrics.map(([name,fn])=>`<tr><td class="strong">${name}</td>${rows.map(s=>`<td>${fn(s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`):`<section class="card">${empty('Pilih dua pengujian','Sesi aktif dan sesi lama dapat dibandingkan tanpa menggabungkan data mentah.','compare')}</section>`);
}
function methodologyView() {
  const q=S.docSearch.trim().toLowerCase();
  const chapters=[
    {
      id:'doc-arch', tag:'Arsitektur & Kluster',
      title:'Arsitektur Sistem & Konfigurasi SiK Radio',
      keywords:'arsitektur topologi node shm stability victim ugv uav sik radio 433 mhz holybro gpio17 gpio18 softap udp ip port',
      body:`<p>Sistem pemantauan kebencanaan <strong>SANCHAR</strong> mengintegrasikan jaringan sensor nirkabel (<em>WSN</em>), kendaraan darat (<strong>UGV ESP32-S3</strong>), dan penerima udara (<strong>UAV-01 ESP32 DevKit V1 + SiK Radio Telemetry Holybro 433 MHz</strong>). Data sensor dikirim melalui Wi-Fi UDP ke UGV SoftAP, disimpan ke Latest-State RAM Buffer &amp; MicroSD, lalu diteruskan melalui <strong>SiK Radio 433 MHz (UART TX=GPIO17, RX=GPIO18, 57600 baud)</strong> menuju UAV yang berjalan dalam mode <strong>receive-only tanpa Wi-Fi</strong>.</p>
      <div class="docs-pipeline">
        <div class="docs-pipe-step"><strong>1. WSN Nodes (N1–N3)</strong><span>Sampling parameter struktur, lereng, dan akustik korban; mengirim JSON via Wi-Fi UDP.</span></div>
        <div class="docs-pipe-step"><strong>2. UGV Gateway (ESP32-S3)</strong><span>SoftAP UDP:5005, SequenceTracker QoS, Zone Monitor, RAM Buffer, MicroSD, dan SiK Paced TX (GPIO17/18).</span></div>
        <div class="docs-pipe-step"><strong>3. UAV-01 (ESP32 DevKit V1)</strong><span>RX-Only tanpa Wi-Fi lewat SiK UART2 (GPIO17/18), verifikasi CRC-32 @SIK, &amp; QoS link udara.</span></div>
        <div class="docs-pipe-step"><strong>4. SANCHAR Dashboard</strong><span>Membaca USB UART tunggal (UGV atau UAV) secara real-time maupun arsip CSV/JSONL secara lokal.</span></div>
      </div>
      <h3>Spesifikasi Perangkat &amp; Pinout</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Perangkat</th><th>Antarmuka / Alamat</th><th>Parameter Payload / Fungsi</th><th>Peran</th></tr></thead>
        <tbody>
          <tr><td><strong>Node 1 · SHM</strong></td><td><code>192.168.11.11</code> · UDP <code>4210</code></td><td><code>strain_ue</code>, <code>pressure_kpa</code>, <code>accel_rms_x/y/z_m_s2</code></td><td>Random Forest (<em>decision.class</em>)</td></tr>
          <tr><td><strong>Node 2 · STABILITY</strong></td><td><code>192.168.11.12</code> · UDP <code>4211</code></td><td><code>rainfall_mm_h</code>, <code>slope_deg</code>, <code>soil_moisture_pct</code></td><td>Gradient Boosting (<em>decision.class</em>)</td></tr>
          <tr><td><strong>Node 3 · VICTIM</strong></td><td><code>192.168.11.13</code> · UDP <code>4212</code></td><td><code>acoustic_rms</code>, <code>acoustic_centroid_hz</code>, <code>vibration_rms</code>, <code>vibration_dominant_hz</code></td><td>Transformer Encoder (<em>event_class</em>)</td></tr>
          <tr><td><strong>UGV-01 · ESP32-S3</strong></td><td>SoftAP <code>192.168.11.1:5005</code> · UART1 <code>GPIO17/18</code></td><td>MicroSD SPI2 <code>GPIO10–13</code>, RAM Buffer, SiK TX <code>57600 baud</code></td><td>Koordinator intra-kluster &amp; pengirim SiK Radio</td></tr>
          <tr><td><strong>UAV-01 · ESP32 DevKit V1</strong></td><td>UART2 <code>TX=GPIO17</code>, <code>RX=GPIO18</code> (Wi-Fi Off)</td><td>Frame <code>@SIK|CRC32|JSON</code> · output <code>UAV_JSON:</code> USB 115200</td><td>Penerima SiK Radio (RX-Only) &amp; monitor QoS UGV–UAV</td></tr>
        </tbody>
      </table></div>
      <h3>Konfigurasi SiK Radio Telemetry Holybro (UGV &amp; UAV)</h3>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Register</th><th>Nilai</th><th>Register</th><th>Nilai</th></tr></thead>
        <tbody>
          <tr><td><code>S0:FORMAT</code> / <code>S1:SERIAL_SPEED</code></td><td><code>26</code> / <code>57</code> (57600 baud)</td><td><code>S8:MIN_FREQ</code> / <code>S9:MAX_FREQ</code></td><td><code>433050</code> / <code>434800</code> kHz</td></tr>
          <tr><td><code>S2:AIR_SPEED</code> / <code>S3:NETID</code></td><td><code>64</code> kbps / <code>80</code></td><td><code>S10:NUM_CHANNELS</code> / <code>S11:DUTY_CYCLE</code></td><td><code>20</code> ch / <code>100%</code></td></tr>
          <tr><td><code>S4:TXPOWER</code> / <code>S5:ECC</code></td><td><code>20</code> dBm / <code>1</code> (Golay FEC ON)</td><td><code>S12:LBT_RSSI</code> / <code>S13:MANCHESTER</code></td><td><code>0</code> / <code>0</code></td></tr>
          <tr><td><code>S6:MAVLINK</code> / <code>S7:OPPRESEND</code></td><td><code>0</code> (Raw) / <code>1</code></td><td><code>S14:RTSCTS</code> / <code>S15:MAX_WINDOW</code></td><td><code>0</code> (No Flow Ctrl) / <code>131</code> ms</td></tr>
        </tbody>
      </table></div>`
    },
    {
      id:'doc-seq', tag:'Identitas & Urutan',
      title:'Sesi, Boot ID & Pelacakan Sequence',
      keywords:'sesi run boot_id ugv_boot_id uav_boot_id seq sik_seq accepted out_of_order duplicate outside_window crc_error framing_error',
      body:`<p>Setiap pengujian memisahkan jendela pengukuran berdasarkan <code>ugv_boot_id</code> (dan <code>uav_boot_id</code> pada Hop 2) serta <code>boot_id</code> masing-masing node agar nomor urut <code>seq</code> / <code>sik_seq</code> setelah restart tidak pernah digabung.</p>
      <div class="docs-table-wrap"><table class="docs-table">
        <thead><tr><th>Status Paket / Frame</th><th>Arti Teknis</th><th>Pengaruh ke QoS</th></tr></thead>
        <tbody>
          <tr><td><span class="badge teal">ACCEPTED</span></td><td>Sequence baru lebih tinggi dari <em>highest seq</em> sebelumnya pada sesi aktif.</td><td>Menambah <code>unique_RX</code> &amp; memperbarui cache terbaru.</td></tr>
          <tr><td><span class="badge blue">OUT_OF_ORDER</span></td><td>Paket datang terlambat tetapi masih di dalam sliding window 32-bit.</td><td>Menambah <code>unique_RX</code> (jika belum terlihat).</td></tr>
          <tr><td><span class="badge gray">DUPLICATE</span></td><td>Sequence sudah pernah tercatat pada boot aktif.</td><td>Tidak menambah <code>unique_RX</code>.</td></tr>
          <tr><td><span class="badge amber">OUTSIDE_WINDOW</span></td><td>Sequence tertinggal di luar jendela bitmask 32-bit.</td><td>Tidak menambah <code>unique_RX</code>.</td></tr>
          <tr><td><span class="badge red">CRC_ERROR / FRAMING_ERROR</span></td><td>Checksum CRC-32 tidak cocok atau sentinel <code>@SIK|</code> rusak di link SiK Radio.</td><td>Menambah counter error link SiK tanpa menaikkan <code>unique_RX</code>.</td></tr>
        </tbody>
      </table></div>`
    },
    {
      id:'doc-qos', tag:'Metrik Jaringan',
      title:'Rumus QoS, Cross-Check & Batas Waktu',
      keywords:'pdr plr throughput iat variation jitter owd utc clock match review_difference different_observation_window',
      body:`<p>Dashboard menghitung metrik QoS secara terpisah untuk <strong>Hop 1 (WSN → UGV)</strong> dan <strong>Hop 2 (UGV → UAV SiK Radio)</strong> pada window observasi yang aktif.</p>
      <code class="formula">PDR = unique_RX / (highest_seq − first_seq + 1) × 100%   |   PLR = 100% − PDR</code>
      <code class="formula">Throughput = (8 × total_byte_unik) / durasi_observasi_positif (detik)   [bit/s]</code>
      <code class="formula">IAT_i = t_i − t_(i−1)   |   Variasi IAT_i = |IAT_i − IAT_(i−1)|   [ms]</code>
      <h3>Status Link Real SiK Radio di UAV-01</h3>
      <ul>
        <li><strong>CONNECTED</strong> — Frame valid terakhir diterima &lt; 3.000 ms yang lalu.</li>
        <li><strong>DEGRADED</strong> — Tidak ada frame valid selama 3.000–5.999 ms.</li>
        <li><strong>DISCONNECTED</strong> — Tidak ada frame valid &ge; 6.000 ms.</li>
        <li><strong>WAITING / TX_ONLY</strong> — UAV menunggu frame pertama, atau sesi hanya merekam port UGV.</li>
      </ul>
      <div class="docs-callout amber"><strong>Mengapa OWD Ditampilkan NOT MEASURED?</strong>Node, UGV, dan UAV menggunakan clock uptime lokal terpisah serta UTC belum tersinkronisasi (GNSS PPS/NTP).</div>`
    },
    {
      id:'doc-zone', tag:'Konektivitas & Buffer',
      title:'RSSI EMA, Wi-Fi Zone Monitor & Latest-State Buffer',
      keywords:'rssi ema alpha zone_id bitmask usable connected mask stale available snapshot buffer',
      body:`<p>Kualitas sinyal AP dipantau dari sisi UGV menggunakan RSSI dan dihaluskan dengan <em>Exponential Moving Average</em>:</p>
      <code class="formula">EMA_baru = 0,25 × RSSI_baru + 0,75 × EMA_sebelumnya   (ambang usable ≥ −80 dBm, polling 1.000 ms)</code>
      <p><strong>Zone ID (0–7)</strong> adalah bitmask asosiasi Wi-Fi (N1=1, N2=2, N3=4). <strong>Latest-State Buffer</strong> di RAM UGV mempertahankan payload terakhir saat node berstatus <code>STALE</code> (&ge; 3.000 ms) dan menjadi sumber data yang dikirim bertahap (jeda &ge; 400 ms) oleh forwarder SiK Radio menuju UAV.</p>`
    },
    {
      id:'doc-gps', tag:'Spasial & Peta',
      title:'Peta Lokasi, Kesiapan GNSS/GPS & Tile Open-Access',
      keywords:'peta map gps gnss latitude_deg longitude_deg haversine osm esri offline grid user provided',
      body:`<p>SANCHAR memisahkan <code>zone_id</code> konektivitas radio dari koordinat geografis WGS84. Status GNSS tetap <code>NOT MEASURED</code> selama modul GPS fisik belum terpasang; titik referensi manual ditandai eksplisit <code>USER PROVIDED</code>.</p>
      <code class="formula">d = 2R · arcsin(√(sin²(Δφ/2) + cos(φ₁)·cos(φ₂)·sin²(Δλ/2)))   [R = 6.371.000 m · Haversine]</code>`
    },
    {
      id:'doc-sd', tag:'Storage & Data',
      title:'MicroSD, Integritas Data & Alur Akuisisi Tunggal',
      keywords:'microsd full_log queue_dropped write_errors n/a grafik gap provenance results',
      body:`<p>Status penyimpanan UGV berasal dari <code>sd_status</code> / <code>system_status</code> (dan status ringkas <code>sd_ready</code> juga diteruskan dalam frame SiK ke UAV). Sensor kosong dipertahankan sebagai <code>N/A</code> dan gap sumber &gt; 5 detik memutus garis grafik tanpa interpolasi palsu.</p>
      <p>Karena UGV dan UAV ditempatkan berjauhan dengan daya powerbank, satu port USB UART pada menu <strong>Live Monitoring</strong> dapat disambungkan ke UGV maupun UAV-01 secara bergantian tanpa mengubah konfigurasi.</p>`
    }
  ];

  const filtered=q?chapters.filter(c=>(c.title+' '+c.tag+' '+c.keywords+' '+c.body).toLowerCase().includes(q)):chapters;
  return heading('Referensi & Glosarium','Dokumentasi teknis arsitektur WSN–UGV–UAV, konfigurasi SiK Radio 433 MHz, rumus QoS, dan integritas data.',exportActions())
    +`<section class="docs-hero">
      <div class="docs-hero-meta">
        <span class="badge teal">Node 1–3 · UGV · UAV-01</span>
        <span class="badge gray">SiK 433 MHz · NetID 80</span>
      </div>
      <div class="docs-search-wrap">
        ${icon('search')}
        <input id="docs-search" type="search" placeholder="Cari istilah, register SiK, rumus (mis. PDR, Throughput, GPIO17)…" value="${esc(S.docSearch)}" aria-label="Cari di dokumentasi referensi">
      </div>
    </section>
    <div class="docs-layout">
      <aside class="docs-toc" aria-label="Daftar isi dokumentasi">
        <div class="docs-toc-label">Daftar Topik (${filtered.length})</div>
        <nav class="docs-toc-list">
          ${filtered.map(c=>`<button type="button" class="docs-toc-btn" data-doc-jump="${c.id}"><span>${esc(c.title)}</span></button>`).join('')}
        </nav>
        <div class="docs-toc-note">Definisi mengikuti firmware ESP32-S3 UGV, ESP32 DevKit V1 UAV-01, dan backend <code>dashboard-2</code>.</div>
      </aside>
      <div class="docs-main">
        ${filtered.length?filtered.map(c=>`<article id="${c.id}" class="card docs-chapter">
          <div class="docs-chapter-head"><span class="docs-chapter-tag">${esc(c.tag)}</span><h2>${esc(c.title)}</h2></div>
          ${c.body}
        </article>`).join(''):`<section class="card">${empty('Topik dokumentasi tidak ditemukan',`Tidak ada topik yang cocok dengan "${esc(S.docSearch)}".`,'search',button('Tampilkan semua topik','clear-docs-search','refresh','small'))}</section>`}
      </div>
    </div>`;
}
function render() {
  const active=document.activeElement,id=active?.id,start=active?.selectionStart,end=active?.selectionEnd;
  renderSidebar();renderHeader();updateNavigation();
  document.title=`SANCHAR | ${titles[S.view]}`;
  let content='';
  if(S.view==='live')content=liveView();
  else if(S.view==='sessions')content=sessionsView();
  else if(S.view==='methodology')content=methodologyView();
  else if(S.view==='compare')content=compareView();
  else if(S.loading&&!S.summary)content=heading(titles[S.view],'Memuat data pengujian…')+'<div class="grid kpi-grid">'+Array(4).fill('<div class="skeleton"></div>').join('')+'</div><div class="skeleton" style="height:320px"></div>';
  else if(S.error)content=heading('Data belum dapat dibuka','Periksa pesan berikut, lalu coba kembali.')+notice(esc(S.error),'error')+button('Coba lagi','reload','refresh');
  else if(!S.summary)content=heading('Workspace pengujian','Monitor UGV secara langsung atau buka hasil pengujian yang telah direkam.')+`<section class="card">${empty('Belum ada pengujian untuk ditampilkan','Mulai monitoring UART, impor file log, atau pindai hasil pengujian di results/.','live',button('Mulai monitoring','go-live','play','primary')+button('Pindai results/','scan','refresh'))}</section>`;
  else content=({overview,connectivity:connectivityView,qos:qosView,telemetry:telemetryView,latest:latestView,events:eventsView,data:dataView}[S.view]||overview)();
  if(!chartDrag)patchHTML($('#main'),content);
  if(!chartDrag&&S.view==='overview'&&S.summary){mountMaps(S.summary,{onSavePin:saveSinglePin});}
  if(id){const restore=document.getElementById(id);if(restore){restore.focus({preventScroll:true});try{restore.setSelectionRange(start,end);}catch{}}}
}
async function saveMapPins(pins, toastMsg='Pin lokasi referensi disimpan (USER PROVIDED).') {
  if(!S.id)return;
  await api(`/api/sessions/${S.id}`,{method:'PATCH',body:JSON.stringify({map_pins:pins})});
  await refresh({sessions:false});
  toast(toastMsg);
}
async function saveSinglePin(key, pin) {
  const existing={...(S.summary?.spatial?.manual_pins||{})};
  existing[key]={...pin,source:'USER PROVIDED'};
  await saveMapPins(existing,`Pin ${key} diperbarui di peta (USER PROVIDED).`);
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
          const [list,live]=await Promise.all([api('/api/sessions'),api('/api/live')]);
          S.sessions=list;S.live=live;
          if(!S.id||!list.some(s=>s.id===S.id))S.id=list[0]?.id||null;
        }
        key=selectionKey();
        if(S.id){
          const response=await api(`/api/sessions/${S.id}/analysis?${params()}`);
          if(key!==selectionKey()){refreshPending=true;continue;}
          S.summary=response;await loadRecords();
          if(key!==selectionKey()){refreshPending=true;continue;}
        }else S.summary=null;
        S.loading=false;S.error=null;syncUrl();render();
      }catch(error){if(key&&key!==selectionKey()){refreshPending=true;continue;}S.loading=false;S.error=error.message;render();}
    }
  })().finally(()=>{refreshPromise=null;});
  return refreshPromise;
}
function scheduleRefresh() {clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),300);}
function navigate(view) {
  S.view=view;S.offset=0;S.records=[];
  const eventTypes=['sd_status','system_status','ugv_gps','wifi_status','zone_transition','node_state_transition','cluster_snapshot','sik_tx','sik_status','uav_status','uav_ready'];
  const dataTypes=[...eventTypes,'udp_rx','sik_rx','delivery_status'];
  if(view==='events'&&S.recordType&&!eventTypes.includes(S.recordType))S.recordType='';
  if(view==='data'&&S.recordType&&!dataTypes.includes(S.recordType))S.recordType='';
  $('#sidebar').classList.remove('open');$('#sidebar-scrim').hidden=true;$('[data-action=menu]')?.setAttribute('aria-expanded','false');updateNavigation();syncUrl();render();
  if(['events','data'].includes(view))loadRecords().then(render).catch(e=>toast(e.message));
  if(view==='live')refreshPorts();
  $('#main').focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});
}
async function refreshPorts({silent=false}={}) {
  try{
    S.ports=await api('/api/serial/ports');
    if(S.view==='live')render();
    else renderHeader();
  }catch(e){if(!silent)toast(e.message);}
}
function modal(title,body,actions='') {$('#modal').innerHTML=`<div class="modal-header"><h2 id="modal-title">${title}</h2><button class="icon-button" data-action="modal-close" aria-label="Tutup dialog">${icon('close')}</button></div><div class="modal-body">${body}</div>${actions?`<div class="modal-actions">${actions}</div>`:''}`;if(!$('#modal').open)$('#modal').showModal();}
function rawModal(title,record) {
  const sources=record._sources||[];
  const clean={...record};delete clean._sources;
  modal(title,`${sources.length?`<div class="record-sources"><strong>Provenance sumber</strong>${sources.map(s=>`${esc(s.name)} · record ${s.row_index} · baris ${s.line_start}–${s.line_end}<br>`).join('')}</div>`:''}<pre id="raw-detail"></pre>`);
  $('#raw-detail').textContent=JSON.stringify(clean,null,2);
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
function exportMenu() {if(!S.id)return toast('Pilih pengujian terlebih dahulu.');modal('Ekspor pengujian','<p>Ekspor menggunakan sesi dan filter aktif. File sumber dipertahankan. Laporan HTML dapat dicetak atau disimpan sebagai PDF melalui browser.</p><div class="import-options"><button class="import-option" data-action="csv-export">'+icon('data')+'<strong>Tabel CSV</strong><span>Seluruh record sesuai filter</span></button><button class="import-option" data-action="json-export">'+icon('file')+'<strong>Ringkasan JSON</strong><span>Metrik, metadata, dan metodologi</span></button><button class="import-option" data-action="html-export">'+icon('methodology')+'<strong>Laporan HTML / PDF</strong><span>Buka laporan lalu Cetak / Simpan PDF</span></button><button class="import-option" data-action="edit-session">'+icon('edit')+'<strong>Metadata pengujian</strong><span>Nama dan catatan pengguna</span></button></div>');}

document.addEventListener('click',async event=>{
  const popover=$('#mp-options-popover');
  if(S.mpOptionsOpen && popover && !event.target.closest('#mp-options-popover,[data-action="mp-options"]')){
    S.mpOptionsOpen=false;renderMpPopover();renderHeader();
  }
  const target=event.target.closest('[data-action],[data-view],[data-monitor-tab],[data-session],[data-record-index],[data-node-tab],[data-node-detail],[data-snapshot],[data-doc-jump],[data-map-focus],[data-map-pick],[data-map-pick-cancel],[data-map-fit],[data-pin-preset]');
  if(!target||target.disabled)return;
  try{
    if(target.dataset.view){S.mpOptionsOpen=false;renderMpPopover();return navigate(target.dataset.view);}
    if(target.dataset.monitorTab){S.mpOptionsOpen=false;renderMpPopover();return navigate(target.dataset.monitorTab);}
    if(target.dataset.session){S.id=target.dataset.session;resetFilters();S.recordType='';S.search='';S.summary=null;S.loading=true;S.offset=0;S.view='overview';render();return refresh();}
    if(target.dataset.recordIndex!==undefined)return rawModal('Record sumber',S.records[Number(target.dataset.recordIndex)]);
    if(target.dataset.nodeTab){S.nodeTab=Number(target.dataset.nodeTab);delete S.filters.node;return refresh({sessions:false});}
    if(target.dataset.nodeDetail!==undefined)return rawModal('State node terakhir',S.summary.nodes[Number(target.dataset.nodeDetail)]);
    if(target.dataset.snapshot!==undefined)return rawModal('Cluster snapshot',S.summary.snapshots[Number(target.dataset.snapshot)]);
    if(target.dataset.docJump){const sec=document.getElementById(target.dataset.docJump);if(sec)sec.scrollIntoView({behavior:'smooth',block:'start'});return;}
    if(target.dataset.mapFocus)return focusMapDevice(target.dataset.mapFocus);
    if(target.dataset.mapPick){$('#modal').open&&$('#modal').close();startPickOnMap(target.dataset.mapPick);toast('Klik lokasi di peta untuk menandai perangkat.');return;}
    if(target.dataset.mapPickCancel)return cancelPickOnMap();
    if(target.dataset.mapFit&&!target.closest('#sanchar-map-stage'))return fitMapToSession();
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
    switch(target.dataset.action){
      case 'menu':$('[data-action=menu]').setAttribute('aria-expanded','true');$('#sidebar').classList.add('open');$('#sidebar-scrim').hidden=false;updateNavigation();$('#sidebar .nav-item')?.focus();break;
      case 'modal-close':$('#modal').close();break;
      case 'go-live':case 'open-live':S.view='live';navigate('live');break;
      case 'history':navigate('sessions');break;
      case 'open-live-session':if(S.live.session_id){S.id=S.live.session_id;resetFilters();S.recordType='';S.search='';navigate('overview');await refresh();}break;
      case 'import':modal('Impor hasil pengujian','<p>Pilih ZIP, beberapa file CSV/JSONL, atau folder hasil logger/MicroSD. Validasi dan pemrosesan dilakukan di komputer ini.</p><div class="import-options"><button class="import-option" data-action="choose-files">'+icon('upload')+'<strong>ZIP atau beberapa file</strong><span>CSV, JSONL, dan manifest JSON</span></button><button class="import-option" data-action="choose-folder">'+icon('folder')+'<strong>Folder pengujian</strong><span>Struktur subfolder dipertahankan</span></button></div>');break;
      case 'choose-files':$('#file-input').click();break;
      case 'choose-folder':$('#folder-input').click();break;
      case 'scan':{const job=await api('/api/repository/scan',{method:'POST',body:'{}'});watchJob(job.id);break;}
      case 'ports-refresh':await refreshPorts();break;
      case 'mp-options':S.mpOptionsOpen=!S.mpOptionsOpen;renderHeader();renderMpPopover();if(S.mpOptionsOpen)$('#mp-name')?.focus();break;
      case 'mp-options-close':S.mpOptionsOpen=false;renderMpPopover();renderHeader();break;
      case 'mp-toggle':{
        target.disabled=true;
        S.mpOptionsOpen=false;renderMpPopover();
        if(S.live.active){
          S.live=await api('/api/live/stop',{method:'POST',body:'{}'});
          toast(S.live.message||'Perekaman dihentikan.');
          await refresh();
        }else{
          S.live=await api('/api/live/start',{method:'POST',body:JSON.stringify({name:S.form.name,port:S.form.port,duration:S.form.duration||null})});
          S.id=S.live.session_id;resetFilters();
          await refresh();
          toast('Koneksi serial dimulai. Menunggu stream UGV atau UAV.');
        }
        break;
      }
      case 'toggle-theme':{
        S.theme=applyTheme(S.theme==='dark'?'light':'dark');
        localStorage.setItem(THEME_KEY,S.theme);
        render();
        break;
      }
      case 'stop-capture':target.disabled=true;S.live=await api('/api/live/stop',{method:'POST',body:'{}'});toast(S.live.message||'Perekaman dihentikan.');await refresh();break;
      case 'reload':await refresh();break;
      case 'mobile-filters':{modal('Filter analisis',`<label>Node<select id="mobile-node">${$('#node-filter').innerHTML}</select></label><label>Boot UGV<select id="mobile-run">${$('#run-filter').innerHTML}</select></label><label>Uptime awal (detik)<input id="mobile-from" type="number" min="0" value="${esc(S.filterDraft.from)}"></label><label>Uptime akhir (detik)<input id="mobile-to" type="number" min="0" value="${esc(S.filterDraft.to)}"></label>`,button('Reset','mobile-filter-reset','refresh')+button('Terapkan','mobile-filter-apply','check','primary'));break;}
      case 'mobile-filter-reset':resetFilters();$('#modal').close();await refresh({sessions:false});break;
      case 'mobile-filter-apply':{const from=$('#mobile-from').value,to=$('#mobile-to').value;if(from&&to&&Number(from)>Number(to))return toast('Waktu awal harus sebelum waktu akhir.');S.filters={node:$('#mobile-node').value,run:$('#mobile-run').value,from,to};S.filterDraft={from,to};S.offset=0;$('#modal').close();await refresh({sessions:false});break;}
      case 'time-filter':{const from=$('#time-from').value,to=$('#time-to').value;if(from&&to&&Number(from)>Number(to))return toast('Waktu awal harus sebelum waktu akhir.');S.filters.from=from;S.filters.to=to;S.filterDraft={from,to};S.offset=0;await refresh({sessions:false});break;}
      case 'reset-filter':resetFilters();S.offset=0;await refresh({sessions:false});break;
      case 'search-records':S.search=$('#record-search').value;S.offset=0;await loadRecords();render();break;
      case 'clear-records-filter':S.search='';S.recordType='';S.offset=0;await loadRecords();render();break;
      case 'clear-docs-search':S.docSearch='';render();break;
      case 'page-prev':S.offset=Math.max(0,S.offset-50);await loadRecords();render();break;
      case 'page-next':S.offset+=50;await loadRecords();render();break;
      case 'export':exportMenu();break;
      case 'csv-export':case 'json-export':case 'html-export':{if(!S.id)return toast('Pilih pengujian terlebih dahulu.');const format=target.dataset.action.split('-')[0];window.open(`/api/sessions/${S.id}/export?${params({format})}`,'_blank','noopener');$('#modal').close();break;}
      case 'chart-export':{const svg=target.closest('.card').querySelector('svg.chart');if(!svg)return toast('Belum ada grafik valid untuk diekspor.');const copy=svg.cloneNode(true);copy.querySelector('[data-brush]')?.remove();copy.querySelector('.chart-selection')?.remove();const blob=new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`sanchar-${S.id?.slice(0,8)}-${Date.now()}.svg`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);break;}
      case 'edit-session':{const s=S.summary?.session;if(!s)return;modal('Metadata pengujian',`<p>Metadata ini diberi label USER PROVIDED dan tidak mengubah file sumber.</p><label>Nama pengujian<input id="session-name" maxlength="120" value="${esc(s.name)}"></label><label>Catatan eksperimen<textarea id="session-notes">${esc(s.metadata.user_notes||'')}</textarea></label>`,button('Simpan metadata','save-session','check','primary'));break;}
      case 'save-session':await api(`/api/sessions/${S.id}`,{method:'PATCH',body:JSON.stringify({name:$('#session-name').value,notes:$('#session-notes').value})});$('#modal').close();await refresh();toast('Metadata pengujian disimpan.');break;
      case 'map-pin-modal':{if(!S.summary)return toast('Pilih pengujian terlebih dahulu.');modal('Pin Referensi Lokasi (USER PROVIDED)',buildPinModalHtml(S.summary,target.dataset.pinKey||null),button('Tutup','modal-close')+button('Simpan pin peta','save-map-pins','check','primary'));break;}
      case 'save-map-pins':{
        const pins={};
        for(const row of document.querySelectorAll('[data-pin-row]')){
          const key=row.dataset.pinRow;
          const latRaw=row.querySelector('[data-pin-lat]')?.value.trim()||'';
          const lonRaw=row.querySelector('[data-pin-lon]')?.value.trim()||'';
          const note=row.querySelector('[data-pin-note]')?.value.trim()||'';
          if(!latRaw&&!lonRaw)continue;
          const lat=Number(latRaw),lon=Number(lonRaw);
          if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<-90||lat>90||lon<-180||lon>180)return toast(`Koordinat ${key} tidak valid.`);
          pins[key]={lat,lon,note};
        }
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
    if(id==='session-select'){if(!value)return;S.id=value;resetFilters();S.recordType='';S.search='';S.offset=0;S.summary=null;S.loading=true;render();await refresh();}
    else if(id==='mp-port'){S.form.port=value;if(S.view==='live')render();}
    else if(id==='capture-port'){S.form.port=value;renderHeader();}
    else if(id==='node-filter'||id==='run-filter'){S.filters[id==='node-filter'?'node':'run']=value;S.offset=0;await refresh({sessions:false});}
    else if(id==='record-type'){S.recordType=value;S.offset=0;await loadRecords();render();}
    else if(id==='map-provider'){setMapProvider(value);}
    else if(id==='compare-a'||id==='compare-b'){S.compareIds[id==='compare-a'?0:1]=value;if(S.compareIds[0]&&S.compareIds[1]){S.comparisons=await Promise.all(S.compareIds.map(sid=>api(`/api/sessions/${sid}/analysis`)));render();}}
  }catch(error){toast(error.message);}
});
document.addEventListener('input',event=>{
  const {id,value}=event.target;
  if(id.startsWith('capture-'))S.form[id.replace('capture-','')]=value;
  if(id==='mp-name')S.form.name=value;
  if(id==='mp-duration')S.form.duration=value;
  if(id==='record-search')S.search=value;
  if(id==='docs-search'){S.docSearch=value;render();}
  if(id==='time-from')S.filterDraft.from=value;
  if(id==='time-to')S.filterDraft.to=value;
});
document.addEventListener('submit',async event=>{
  if(event.target.id!=='capture-form')return;
  event.preventDefault();const submit=event.target.querySelector('[type=submit]');submit.disabled=true;
  try{S.live=await api('/api/live/start',{method:'POST',body:JSON.stringify({name:$('#capture-name').value,port:$('#capture-port').value,duration:$('#capture-duration').value||null})});S.id=S.live.session_id;resetFilters();await refresh();toast('Sesi baru dibuat. Menunggu data UGV atau UAV.');}catch(error){toast(error.message);submit.disabled=false;}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.mpOptionsOpen){S.mpOptionsOpen=false;renderMpPopover();renderHeader();$('[data-action="mp-options"]')?.focus();}if(event.key==='Escape'&&$('#sidebar').classList.contains('open')){$('#sidebar').classList.remove('open');$('#sidebar-scrim').hidden=true;$('[data-action=menu]')?.setAttribute('aria-expanded','false');updateNavigation();$('[data-action=menu]')?.focus();}if(event.key==='Enter'&&event.target.matches('[data-record-index]'))event.target.click();if(event.key==='Enter'&&event.target.id==='record-search'){event.preventDefault();S.offset=0;loadRecords().then(render).catch(e=>toast(e.message));}});
$('#sidebar-scrim').addEventListener('click',()=>{$('#sidebar').classList.remove('open');$('#sidebar-scrim').hidden=true;$('[data-action=menu]')?.setAttribute('aria-expanded','false');updateNavigation();});
$('#modal').addEventListener('click',event=>{if(event.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('#modal').close();}});
$('#file-input').addEventListener('change',event=>{uploadFiles([...event.target.files]);event.target.value='';});
$('#folder-input').addEventListener('change',event=>{uploadFiles([...event.target.files]);event.target.value='';});
document.addEventListener('pointerdown',event=>{const brush=event.target.closest('[data-brush]');if(!brush)return;const svg=brush.ownerSVGElement,r=svg.getBoundingClientRect();chartDrag={svg,start:(event.clientX-r.left)/r.width*800,rect:svg.querySelector('.chart-selection')};brush.setPointerCapture(event.pointerId);});
document.addEventListener('pointermove',event=>{if(!chartDrag)return;const r=chartDrag.svg.getBoundingClientRect(),current=Math.max(50,Math.min(780,(event.clientX-r.left)/r.width*800));chartDrag.rect.setAttribute('visibility','visible');chartDrag.rect.setAttribute('x',Math.min(chartDrag.start,current));chartDrag.rect.setAttribute('width',Math.abs(current-chartDrag.start));});
document.addEventListener('pointerup',event=>{if(!chartDrag)return;const {svg,start,rect}=chartDrag;chartDrag=null;rect.setAttribute('visibility','hidden');const r=svg.getBoundingClientRect(),end=Math.max(50,Math.min(780,(event.clientX-r.left)/r.width*800));if(Math.abs(end-start)<10){render();return;}const min=Number(svg.dataset.xmin),max=Number(svg.dataset.xmax),convert=x=>min+(Math.max(50,Math.min(780,x))-50)/730*(max-min);S.filters.from=convert(Math.min(start,end)).toFixed(2);S.filters.to=convert(Math.max(start,end)).toFixed(2);S.filterDraft={from:S.filters.from,to:S.filters.to};S.offset=0;refresh({sessions:false});});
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
const events=new EventSource('/api/events');
let previousSignature='';
events.addEventListener('update',event=>{
  const update=JSON.parse(event.data),signature=JSON.stringify(update);S.live=update.live;
  if(signature===previousSignature)return;
  previousSignature=signature;
  if(S.live.session_id)S.sessions=S.sessions.map(s=>s.id===S.live.session_id?{...s,status:S.live.status,
    record_count:S.live.records??s.record_count,captured_at:S.live.first_record_at??s.captured_at,
    last_data_at:S.live.last_record_at??s.last_data_at,ended_at:S.live.ended_at??s.ended_at}:s);
  const selected=update.sessions.find(s=>s.id===S.id);
  const newSession=update.sessions.some(s=>!S.sessions.some(known=>known.id===s.id));
  if(newSession||!selected||selected.revision!==S.summary?.session.revision)scheduleRefresh();
  else if(S.view==='live'||S.view==='sessions')render();
  else{renderHeader();renderSidebar();}
});
events.onerror=()=>{const live=$('#live-banner');if(S.live.active){live.hidden=false;live.textContent='Koneksi dashboard ke backend terputus. Browser mencoba tersambung kembali; cek proses backend sebelum melanjutkan.';}};
window.addEventListener('beforeunload',()=>events.close());
