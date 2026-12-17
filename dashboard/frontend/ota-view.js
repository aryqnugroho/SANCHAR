// OTA firmware update tab. State and network calls live here so app.js only wires
// the view, the two actions (ota-start / ota-cancel) and the 1.5 s poll.
import {esc} from './ui.js';

export const OTA = {status: null, target: 'node1', version: '', file: null, busy: false, error: null};

const PHASES = {
  idle: ['Siaga', 'gray'], starting: ['Menyiapkan', 'amber'], arming: ['Mengaktifkan UGV', 'amber'],
  staging: ['Mengirim ke UGV', 'amber'], node_update: ['Node memasang firmware', 'amber'],
  done: ['Selesai', 'teal'], failed: ['Gagal', 'red'],
};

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

// Label states the fact in both outcomes (never "tersedia" next to a red dot).
const check = (ok, okLabel, badLabel, hint) =>
  `<li class="ota-check ${ok ? 'is-ok' : 'is-bad'}"><span class="dot" aria-hidden="true"></span><span class="ota-check-text"><strong>${ok ? okLabel : badLabel}</strong>${ok ? '' : `<span class="ota-check-hint">${hint}</span>`}</span></li>`;

// First unmet requirement, so a disabled button always explains itself.
function blocker(liveActive, keyReady, busy) {
  if (busy) return 'Pembaruan sedang berjalan.';
  if (!OTA.status) return 'Memeriksa kesiapan.';
  if (!liveActive) return 'Mulai live capture ke UGV lewat USB terlebih dahulu.';
  if (!keyReady) return 'Kunci OTA belum dibuat (lihat prasyarat di atas).';
  if (!OTA.file) return 'Pilih file firmware .bin.';
  if (!(Number(OTA.version) >= 1)) return 'Isi versi rilis (bilangan bulat, minimal 1).';
  return '';
}

export function otaViewHtml(h, liveActive) {
  const s = OTA.status;
  const phase = s?.phase || 'idle';
  const [phaseLabel, phaseColor] = PHASES[phase] || PHASES.idle;
  const busy = Boolean(s?.busy);
  const pct = s?.size ? Math.round((s.sent / s.size) * 100) : 0;
  const keyReady = Boolean(s?.key_ready);
  const checks = s
    ? `${check(liveActive, 'Live capture UGV aktif', 'Live capture UGV belum aktif', 'Sambungkan USB UGV dari header, lalu mulai perekaman.')}
        ${check(keyReady, 'Kunci OTA tersedia', 'Kunci OTA belum dibuat', 'Jalankan <code>python dashboard/scripts/ota_keygen.py</code>, lalu flash ulang perangkat lewat USB.')}`
    : '<li class="ota-check"><span class="dot" aria-hidden="true"></span><span>Memeriksa kesiapan…</span></li>';
  const reason = blocker(liveActive, keyReady, busy);
  const fileName = OTA.file ? `${esc(OTA.file.name)} <span class="ota-file-size">${OTA.file.size.toLocaleString('id-ID')} byte</span>` : '<span class="ota-file-empty">Belum ada file</span>';
  const send = h.button('Kirim &amp; pasang', 'ota-start', 'check', 'primary').replace('<button ', `<button ${reason ? 'disabled' : ''} `);
  const sendCard = h.card('Kirim firmware', 'Image ditandatangani HMAC-SHA256 di dashboard dan diverifikasi ulang oleh node.',
    `<div class="card-inner">
      <ul class="ota-checks" aria-label="Prasyarat">${checks}</ul>
      <div class="ota-form">
        <label class="ota-field"><span>Target</span>
          <select id="ota-target" ${busy ? 'disabled' : ''}>${['node1', 'node2', 'node3'].map(t => `<option value="${t}" ${OTA.target === t ? 'selected' : ''}>${t.replace('node', 'Node ')}</option>`).join('')}</select></label>
        <label class="ota-field"><span>Versi rilis</span>
          <input id="ota-version" type="number" min="1" step="1" inputmode="numeric" value="${esc(OTA.version)}" placeholder="mis. 2" ${busy ? 'disabled' : ''}></label>
        <div class="ota-field ota-file">
          <span id="ota-file-label">File firmware</span>
          <div class="ota-file-row">
            <input id="ota-file" class="ota-file-input" type="file" accept=".bin" aria-labelledby="ota-file-label" ${busy ? 'disabled' : ''}>
            <label for="ota-file" class="btn ota-file-btn">${h.icon('upload')}<span>Pilih .bin</span></label>
            <span class="ota-file-name">${fileName}</span>
          </div>
        </div>
        <div class="ota-actions">${send}${busy ? h.button('Batalkan', 'ota-cancel', 'close') : ''}</div>
      </div>
      <p class="ota-hint" role="status">${reason ? `<strong>Belum bisa dikirim:</strong> ${reason}` : 'Versi harus <strong>lebih besar</strong> dari <code>Config::FW_VERSION</code> pada firmware node yang sedang berjalan.'}</p>
    </div>`);
  const progressCard = h.card('Progres', 'Diperbarui otomatis setiap 1,5 detik.',
    `<div class="card-inner">
      <div class="ota-status-row">${h.badge(phaseLabel, phaseColor, true)}<span class="ota-message">${esc(s?.message || 'Belum ada pembaruan.')}</span></div>
      <div class="ota-bar" role="progressbar" aria-label="Progres pengiriman image" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div style="width:${pct}%"></div></div>
      <div class="ota-bar-meta"><span>${s?.target ? esc(s.target) : 'N/A'} · versi ${s?.version ?? 'N/A'}</span><span>${s?.size ? `${s.sent.toLocaleString('id-ID')} / ${s.size.toLocaleString('id-ID')} byte (${pct}%)` : 'N/A'}</span></div>
      ${s?.log?.length ? `<pre class="ota-log" tabindex="0" aria-label="Log OTA">${s.log.map(esc).join('\n')}</pre>` : ''}
    </div>`);
  return h.heading('Update Firmware (OTA)', 'Kirim firmware node dari dashboard lewat UGV tanpa mencabut perangkat. Panduan lengkap ada di Referensi, bab Update Firmware OTA.')
    + h.notice('Selama proses (±2 hingga 6 menit) UGV berhenti melayani telemetri dan SiK secara normal. Jangan pakai data periode ini untuk analisis QoS. Jika node tidak sehat setelah reboot, node kembali otomatis ke firmware lama.', 'warning')
    + `<div class="ota-stack">${sendCard}${progressCard}</div>`;
}
