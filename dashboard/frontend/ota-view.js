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

const dot = (ok, label, hint) =>
  `<li class="ota-check"><span class="dot ${ok ? 'ok' : 'bad'}" aria-hidden="true"></span><span><strong>${label}</strong> ${ok ? '' : `<em>${hint}</em>`}</span></li>`;

export function otaViewHtml(h, liveActive) {
  const s = OTA.status;
  const phase = s?.phase || 'idle';
  const [phaseLabel, phaseColor] = PHASES[phase] || PHASES.idle;
  const busy = Boolean(s?.busy);
  const pct = s?.size ? Math.round((s.sent / s.size) * 100) : 0;
  const keyReady = Boolean(s?.key_ready);
  const ready = liveActive && keyReady && !busy && OTA.file && Number(OTA.version) >= 1;
  const checks = `<ul class="ota-checks">
    ${dot(liveActive, 'Live capture UGV aktif', 'Sambungkan USB UGV dari header, lalu mulai perekaman.')}
    ${dot(keyReady, 'Kunci OTA tersedia', 'Jalankan <code>python dashboard/scripts/ota_keygen.py</code>, lalu flash ulang perangkat lewat USB.')}
  </ul>`;
  const form = `<div class="ota-form">
    <label class="ota-field"><span>Target</span>
      <select id="ota-target" ${busy ? 'disabled' : ''}>${['node1', 'node2', 'node3'].map(t => `<option value="${t}" ${OTA.target === t ? 'selected' : ''}>${t.replace('node', 'Node ')}</option>`).join('')}</select></label>
    <label class="ota-field"><span>Versi rilis</span>
      <input id="ota-version" type="number" min="1" step="1" inputmode="numeric" value="${esc(OTA.version)}" placeholder="mis. 2" ${busy ? 'disabled' : ''}></label>
    <label class="ota-field ota-file"><span>File firmware (.bin)</span>
      <input id="ota-file" type="file" accept=".bin" ${busy ? 'disabled' : ''}></label>
  </div>
  <p class="ota-hint">${OTA.file ? `Dipilih: <strong>${esc(OTA.file.name)}</strong> (${OTA.file.size.toLocaleString('id-ID')} byte). ` : ''}Versi harus <strong>lebih besar</strong> dari <code>Config::FW_VERSION</code> pada firmware node yang sedang berjalan.</p>
  <div class="ota-actions">${h.button('Kirim &amp; pasang firmware', 'ota-start', 'check', 'primary').replace('<button ', `<button ${ready ? '' : 'disabled'} `)}${busy ? h.button('Batalkan', 'ota-cancel', 'close') : ''}</div>`;
  const progress = `<div class="ota-status">
      <div class="ota-status-row">${h.badge(phaseLabel, phaseColor, busy)}<span class="ota-message">${esc(s?.message || 'Belum ada pembaruan.')}</span></div>
      <div class="ota-bar" role="progressbar" aria-label="Progres pengiriman image" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div style="width:${pct}%"></div></div>
      <div class="ota-bar-meta"><span>${s?.target ? esc(s.target) : 'N/A'} · versi ${s?.version ?? 'N/A'}</span><span>${s?.size ? `${s.sent.toLocaleString('id-ID')} / ${s.size.toLocaleString('id-ID')} byte (${pct}%)` : 'N/A'}</span></div>
    </div>
    ${s?.log?.length ? `<pre class="ota-log" tabindex="0" aria-label="Log OTA">${s.log.map(esc).join('\n')}</pre>` : ''}`;
  return h.heading('Update Firmware (OTA)', 'Kirim firmware node dari dashboard lewat UGV tanpa mencabut perangkat. Panduan lengkap ada di Referensi, bab Update Firmware OTA.')
    + `<div class="ota-grid">${h.card('Kirim firmware', 'Image ditandatangani HMAC-SHA256 di dashboard dan diverifikasi ulang oleh node', checks + form)}${h.card('Progres', 'Diperbarui otomatis setiap 1,5 detik', progress)}</div>`
    + h.notice('Selama proses (±2 hingga 6 menit) UGV berhenti melayani telemetri dan SiK secara normal. Data pada jendela ini jangan dipakai untuk analisis QoS. Jika node gagal sehat setelah reboot, node kembali otomatis ke firmware lama.', 'warning');
}
