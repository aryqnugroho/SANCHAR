// OTA firmware update tab. State and network calls live here so app.js only wires
// the view, the two actions (ota-start / ota-cancel) and the 1.5 s poll.
import {esc} from './ui.js';

export const OTA = {status: null, target: 'node1', version: '', file: null, busy: false, error: null};

const PHASES = {
  idle: ['Siaga', 'gray'], starting: ['Berjalan', 'amber'], arming: ['Berjalan', 'amber'],
  staging: ['Berjalan', 'amber'], node_update: ['Berjalan', 'amber'],
  done: ['Selesai', 'teal'], failed: ['Gagal', 'red'],
};
// Backend phases in order; "starting" is reported as the first step.
const STEPS = [
  ['arming', 'UGV masuk mode OTA'],
  ['staging', 'File dikirim ke MicroSD UGV'],
  ['node_update', 'Node mengunduh dan memasang'],
  ['done', 'Node reboot ke firmware baru'],
];
const STEP_TEXT = {done: 'Selesai', active: 'Berjalan', failed: 'Gagal', pending: ''};

async function call(path, options) {
  const response = await fetch(path, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Permintaan gagal (${response.status})`);
  return body;
}

export async function loadOtaStatus() {
  const next = await call('/api/ota/status');
  const changed = JSON.stringify(next) !== JSON.stringify(OTA.status);
  OTA.status = next;
  return changed;
}

export async function startOta() {
  if (!OTA.file) throw new Error('Pilih file firmware .bin terlebih dahulu.');
  const version = Number(OTA.version);
  if (!Number.isInteger(version) || version < 1) throw new Error('Versi harus bilangan bulat positif.');
  OTA.status = await call(`/api/ota/release?target=${encodeURIComponent(OTA.target)}&version=${version}`,
    {method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: OTA.file});
}

export async function cancelOta() {
  OTA.status = await call('/api/ota/cancel', {method: 'POST', body: '{}', headers: {'Content-Type': 'application/json'}});
}

const nodeName = target => target ? target.replace('node', 'Node ') : 'N/A';
const bytes = n => `${n.toLocaleString('id-ID')} byte`;

// Label states the fact in both outcomes (never "tersedia" next to a red dot).
const check = (ok, okLabel, badLabel, hint) =>
  `<li class="ota-check ${ok ? 'is-ok' : 'is-bad'}"><span class="dot" aria-hidden="true"></span><span class="ota-check-text"><strong>${ok ? okLabel : badLabel}</strong>${ok ? '' : `<span class="ota-check-hint">${hint}</span>`}</span></li>`;

// First unmet requirement, so a disabled button always explains itself.
function blocker(liveActive, keyReady, busy) {
  if (busy) return 'Pembaruan sedang berjalan.';
  if (!OTA.status) return 'Memeriksa kesiapan.';
  if (!liveActive) return 'Live capture UGV belum aktif.';
  if (!keyReady) return 'Kunci OTA belum dibuat.';
  if (!OTA.file) return 'Pilih file firmware .bin.';
  if (!(Number(OTA.version) >= 1)) return 'Isi versi rilis (bilangan bulat, minimal 1).';
  return '';
}

function stepState(index, phase, failedPhase) {
  const at = name => Math.max(0, STEPS.findIndex(([key]) => key === name));
  if (phase === 'done') return 'done';
  const current = phase === 'failed' ? at(failedPhase) : at(phase);
  if (index < current) return 'done';
  if (index > current) return 'pending';
  return phase === 'failed' ? 'failed' : 'active';
}

function processCard(h, s) {
  const pct = s.size ? Math.round((s.sent / s.size) * 100) : 0;
  const steps = STEPS.map(([key, label], index) => {
    const state = stepState(index, s.phase, s.failed_phase);
    const bar = key === 'staging' && state !== 'pending'
      ? `<div class="ota-bar" role="progressbar" aria-label="File terkirim ke UGV" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div style="width:${pct}%"></div></div>
         <span class="ota-step-meta">${bytes(s.sent)} dari ${bytes(s.size)} (${pct}%)</span>`
      : '';
    return `<li class="ota-step is-${state}"><span class="ota-step-mark" aria-hidden="true"></span>
      <div class="ota-step-body"><span class="ota-step-label">${label}</span>${bar}</div>
      <span class="ota-step-state">${STEP_TEXT[state]}</span></li>`;
  }).join('');
  const [phaseLabel, phaseColor] = PHASES[s.phase] || PHASES.idle;
  const cancel = s.busy ? h.button('Batalkan', 'ota-cancel', 'close', 'small') : h.badge(phaseLabel, phaseColor, true);
  const log = s.log?.length
    ? `<details class="ota-log-wrap" ${s.phase === 'failed' ? 'open' : ''}><summary>Log teknis (${s.log.length} baris)</summary><pre class="ota-log" tabindex="0">${s.log.map(esc).join('\n')}</pre></details>`
    : '';
  return h.card('Proses', `${nodeName(s.target)} · versi ${s.version ?? 'N/A'} · ${s.size ? bytes(s.size) : 'N/A'}`,
    `<div class="card-inner">
      <ol class="ota-steps">${steps}</ol>
      <p class="ota-message ${s.phase === 'failed' ? 'is-failed' : ''}" role="status">${esc(s.message || '')}</p>
      ${log}
    </div>`, cancel);
}

export function otaViewHtml(h, liveActive) {
  const s = OTA.status;
  const busy = Boolean(s?.busy);
  const keyReady = Boolean(s?.key_ready);
  const lock = busy ? 'disabled' : '';
  const reason = blocker(liveActive, keyReady, busy);
  const fileName = OTA.file
    ? `<span class="ota-file-name">${esc(OTA.file.name)}</span><span class="ota-file-size">${bytes(OTA.file.size)}</span>`
    : '<span class="ota-file-empty">Belum ada file dipilih</span>';
  const send = h.button('Kirim ke node', 'ota-start', 'upload', 'primary').replace('<button ', `<button ${reason ? 'disabled' : ''} `);
  const form = h.card('Rilis baru', '', `<div class="card-inner ota-form">
      <label class="ota-field"><span>Node tujuan</span>
        <select id="ota-target" ${lock}>${['node1', 'node2', 'node3'].map(t => `<option value="${t}" ${OTA.target === t ? 'selected' : ''}>${nodeName(t)}</option>`).join('')}</select></label>
      <label class="ota-field"><span>Versi rilis</span>
        <input id="ota-version" type="number" min="1" step="1" inputmode="numeric" value="${esc(OTA.version)}" placeholder="mis. 2" aria-describedby="ota-version-help" ${lock}></label>
      <p id="ota-version-help" class="ota-help">Harus lebih besar dari <code>Config::FW_VERSION</code> firmware yang sedang berjalan di node.</p>
      <div class="ota-field ota-file-field">
        <span id="ota-file-label">File firmware</span>
        <div class="ota-file-row">
          <input id="ota-file" class="ota-file-input" type="file" accept=".bin" aria-labelledby="ota-file-label" ${lock}>
          <label for="ota-file" class="btn ota-file-btn">${h.icon('file')}<span>${OTA.file ? 'Ganti file' : 'Pilih .bin'}</span></label>
          <span class="ota-file-info">${fileName}</span>
        </div>
      </div>
      <div class="ota-submit">${send}<span class="ota-reason" role="status">${reason ? `Belum bisa dikirim: ${reason}` : 'Siap dikirim.'}</span></div>
    </div>`);
  const checks = s
    ? check(liveActive, 'Live capture UGV aktif', 'Live capture UGV belum aktif', 'Sambungkan USB UGV, lalu tekan Connect di header.')
      + check(keyReady, 'Kunci OTA tersedia', 'Kunci OTA belum dibuat', 'Jalankan <code>python dashboard/scripts/ota_keygen.py</code>, lalu flash ulang UGV dan node lewat USB.')
    : '<li class="ota-check"><span class="dot" aria-hidden="true"></span><span>Memeriksa kesiapan…</span></li>';
  const aside = h.card('Sebelum mengirim', '', `<div class="card-inner ota-aside">
      <ul class="ota-checks" aria-label="Dicek otomatis">${checks}</ul>
      <h3 class="ota-aside-title">Periksa sendiri</h3>
      <ul class="ota-manual">
        <li>MicroSD terpasang di UGV.</li>
        <li>Node menyala dan tersambung ke <code>UGV_CLUSTER_01</code>.</li>
        <li><code>FW_VERSION</code> di kode node sudah dinaikkan sebelum build.</li>
        <li>File dari <code>.pio/build/&lt;env&gt;/firmware.bin</code>, bukan <code>bootloader.bin</code>.</li>
      </ul>
      <p class="ota-note">Proses makan waktu 2 sampai 6 menit. Selama itu telemetri dan SiK dari UGV tertunda, jadi jangan pakai periode ini untuk analisis QoS.</p>
      <p class="ota-note">Langkah lengkap dan tabel debugging ada di tab Referensi, bab Update firmware OTA.</p>
    </div>`);
  const showProcess = s && (s.phase !== 'idle' || s.log?.length);
  return h.heading('Update firmware (OTA)', 'Pasang firmware baru ke Node 1, 2, atau 3 lewat UGV tanpa mencabut node dari lokasi.')
    + `<div class="ota-layout"><div class="ota-main">${form}${showProcess ? processCard(h, s) : ''}</div>${aside}</div>`;
}
