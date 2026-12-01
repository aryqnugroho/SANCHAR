# SANCHAR — Dashboard Monitoring WSN · UGV · UAV

**SANCHAR** adalah website dashboard lokal berbasis Python HTTP server, SQLite, HTML/CSS/JavaScript ES Modules, dan SVG interaktif untuk monitoring telemetri **Wireless Sensor Network (WSN)**, **UGV (ESP32-S3)**, serta kesiapan integrasi **UAV**. Seluruh data tetap berada di komputer lokal; firmware ESP32 (`firmware/`) dan skrip logger asli (`analysis/python_scripts/multi_node_telemetry_logger.py`) tidak diubah.

---

## 1. Tentang Website

Dashboard menyediakan 11 tampilan utama yang terintegrasi dengan data sesi live maupun arsip historis:

- **Ringkasan (`overview`)**: KPI paket, grafik RSSI, status node (`Node 1 · SHM`, `Node 2 · STABILITY`, `Node 3 · VICTIM`), konektivitas & zona, penyimpanan UGV, serta **Peta Lokasi Cluster (`Node · UGV · UAV`)** yang mendukung tile peta open-access (`CARTO Positron`, `OpenStreetMap`, `OpenTopoMap`, `Esri World Imagery`), mode `Offline Grid Lokal`, logo perangkat bernomor (`N1`, `N2`, `N3`, `U1`, `A1`), dan pin referensi manual (`USER PROVIDED`) maupun telemetri GPS/GNSS terukur.
- **Live Monitoring**: Pembacaan serial UART UGV (baud rate `115200`) secara real-time melalui SSE, deteksi perangkat baru, serta pemantauan antrean serial/indeks.
- **Riwayat Pengujian & Impor Data**: Daftar seluruh sesi tersimpan beserta fitur impor ZIP, CSV/JSONL, atau folder MicroSD.
- **Analisis & Inspeksi**: `Konektivitas & Zona`, `Kualitas Jaringan (QoS)`, `Telemetry Node`, `Latest-State Buffer`, `Events & Storage`, `Data Explorer` (inspeksi JSON & provenance baris asal), serta `Bandingkan Sesi`.
- **Referensi & Glosarium**: Dokumentasi teknis bergaya Mission Planner / ArduPilot berisi arsitektur sistem, rumus QoS, tabel `Zone ID 0–7`, skema field GPS/GNSS, dan glosarium.

---

## 2. Cara Menjalankan Website

Pastikan **Python 3.11+** sudah terpasang. Untuk membaca arsip/riwayat pengujian tidak diperlukan paket tambahan. Untuk **Live Monitoring UART**, pastikan `pyserial` terpasang:

```powershell
python -m pip install -r dashboard/backend/requirements.txt
```

Dari root repository (`D:\PA-WSN-UGV-UAV`), jalankan:

```powershell
python dashboard/run_dashboard.py
```

Kemudian buka browser ke **`http://127.0.0.1:8765`**.

Jika terminal sudah berada di folder `dashboard/`, jalankan `python run_dashboard.py`.

Opsi tambahan:
- Ganti port HTTP: `python dashboard/run_dashboard.py --port 8766`
- Nonaktifkan pemindaian otomatis folder `results/` saat startup: `python dashboard/run_dashboard.py --no-scan`
- Alternatif launcher Windows: `powershell -File dashboard/scripts/run_dashboard.ps1`

> **Catatan**: Tutup Serial Monitor atau `multi_node_telemetry_logger.py` yang sedang memakai port COM UGV sebelum memulai **Live Monitoring** di dashboard.

### Status optimasi dan Rust

Dashboard kini menjalankan jalur hibrida **Python + Rust `cdylib`** (`dashboard/rust_accel`, dikompilasi ke `dashboard/backend/app/_native/sanchar_accel.dll` dan dimuat lewat `ctypes` ABI v1). Ketika biner natif tersedia, ringkasan analisis sesi (`summarize`), agregasi telemetry/QoS/SiK, ekspor CSV, dan redaksi berjalan di Rust dengan fallback otomatis ke implementasi pure-Python yang identik secara semantik.

- **Tanpa dependensi tambahan untuk pengguna akhir**: Jika biner `_native` belum ada atau tidak cocok, dashboard otomatis menggunakan jalur Python murni tanpa error.
- **Kontrol mesin eksekusi (`SANCHAR_ENGINE`)**: Gunakan `SANCHAR_ENGINE=auto` (bawaan: pakai Rust bila tersedia), `SANCHAR_ENGINE=rust` (wajib Rust), atau `SANCHAR_ENGINE=python` (paksa pure-Python untuk pembandingan).
- **Kompilasi ulang akselerator Rust (khusus pengembang)**:

```powershell
cargo build --release --manifest-path dashboard/rust_accel/Cargo.toml
Copy-Item dashboard/rust_accel/target/release/sanchar_accel.dll dashboard/backend/app/_native/sanchar_accel.dll -Force
```

Detail arsitektur, kontrak kompatibilitas, perbaikan bug, dan hasil pengukuran sebelum/sesudah dicatat di [brief migrasi](../docs/brief-migrasi-rust.md).

---

## 3. Skema Database (`dashboard/data/dashboard.sqlite3`)

Backend menggunakan **SQLite** dengan `PRAGMA journal_mode=WAL` dan `PRAGMA foreign_keys=ON`. File database dibuat otomatis di `dashboard/data/dashboard.sqlite3` saat server dijalankan.

### Tabel Utama

1. **`sessions`** — Metadata setiap sesi live maupun arsip:
   - `id` (`TEXT PRIMARY KEY`), `name` (`TEXT NOT NULL`), `source_path` (`TEXT`), `fingerprint` (`TEXT UNIQUE`)
   - `mode` (`TEXT NOT NULL`, mis. `live` / `archive`), `status` (`TEXT NOT NULL`, mis. `recording`, `completed`, `interrupted`)
   - `created_at`, `captured_at`, `last_data_at`, `ended_at` (`TEXT`)
   - `revision` (`INTEGER NOT NULL DEFAULT 0`), `metadata` (`TEXT NOT NULL DEFAULT '{}'` — menyimpan ringkasan, `map_pins` manual, dan metadata sesi dalam JSON)

2. **`files`** — Daftar file sumber yang terindeks pada suatu sesi:
   - `id` (`INTEGER PRIMARY KEY`), `session_id` (`TEXT NOT NULL`, FK -> `sessions.id ON DELETE CASCADE`)
   - `path` (`TEXT`), `name` (`TEXT`), `sha256` (`TEXT`), `bytes` (`INTEGER`), `UNIQUE(session_id, path)`

3. **`records`** — Seluruh record telemetri, event, zona, delivery, dan QoS yang sudah dinormalisasi:
   - `id` (`INTEGER PRIMARY KEY`), `session_id` (`TEXT NOT NULL`, FK -> `sessions.id ON DELETE CASCADE`)
   - `key` (`TEXT`), `occurrence` (`INTEGER`), `record_type` (`TEXT`), `node_id` (`INTEGER`)
   - `node_boot` (`TEXT`), `ugv_boot` (`TEXT`), `run_id` (`TEXT`), `rx_ms` (`REAL`), `logger_elapsed` (`REAL`)
   - `received_at` (`TEXT`), `status` (`TEXT`), `data` (`TEXT NOT NULL` — payload JSON utuh), `UNIQUE(session_id, key, occurrence)`

4. **`provenance`** — Keterlacakan setiap record ke file dan baris asalnya:
   - `record_id` (FK -> `records.id ON DELETE CASCADE`), `file_id` (FK -> `files.id ON DELETE CASCADE`)
   - `row_index` (`INTEGER`), `line_start` (`INTEGER`), `line_end` (`INTEGER`), `UNIQUE(record_id, file_id, row_index)`

5. **`issues`** — Catatan anomali atau baris yang gagal diparse:
   - `id` (`INTEGER PRIMARY KEY`), `session_id` (FK -> `sessions.id ON DELETE CASCADE`)
   - `severity` (`TEXT`), `source_file` (`TEXT`), `row_index` (`INTEGER`), `message` (`TEXT`)

### Indeks
- `idx_records_session` pada `records(session_id)`
- `idx_records_session_node` pada `records(session_id, node_id)`
- `idx_records_time` pada `records(session_id, ugv_boot, rx_ms)`
- `idx_records_type` pada `records(session_id, record_type, node_id)`
- `idx_provenance_record` pada `provenance(record_id)`

---

## 4. Letak Pengambilan & Penyimpanan Data Log

| Jenis Data | Lokasi Folder / File | Keterangan |
|---|---|---|
| **Sumber log historis & hasil capture UART baru** | `results/raw_data/multi_node_telemetry/<timestamp_unik>/` | Dipindai otomatis saat server start. Setiap sesi berisi `telemetry.csv`, `system_events.csv`, `zone_monitoring.csv`, `delivery_status.csv`, `qos_summary.csv`, `cluster_snapshots.jsonl`, `serial_raw.jsonl`, `capture_manifest.json`, dan `capture_events.jsonl`. |
| **Database indeks & metadata** | `dashboard/data/dashboard.sqlite3` | Menyimpan indeks seluruh record, provenance, status sesi, serta pin peta manual (`map_pins`). Jangan hapus saat backend berjalan. |
| **Arsip yang diimpor dari browser** | `dashboard/data/imports/` | Salinan file ZIP, CSV, atau JSONL yang diunggah lewat menu **Impor data** (file asli pengguna tidak ditimpa). |
| **Cache tile peta open-access** | `dashboard/data/tile_cache/` | Menyimpan cache lokal tile peta dari proxy `/api/map/tile/<provider>/<z>/<x>/<y>.png`. |
| **Output QA browser** | `dashboard/data/qa/` | Screenshot hasil pemeriksaan layout skrip QA. |

---

## 5. Pengujian

Dari root repository:

```powershell
npm --prefix dashboard/frontend run check
python -m unittest discover -s dashboard/backend/tests -v
```

Untuk pengujian QA browser (memerlukan Chrome, Node 22+, dan server berjalan di port `8765`):

```powershell
node dashboard/scripts/browser_qa.mjs
node dashboard/scripts/sanchar_qa.mjs
node dashboard/scripts/runtime_regression_qa.mjs
```
