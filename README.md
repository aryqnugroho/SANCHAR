# SANCHAR

**SANCHAR** adalah sistem pemantauan kebencanaan **WSN -> UGV -> UAV** dengan dashboard web lokal berbasis **Python + akselerator Rust (`cdylib`)**, **SQLite WAL**, **HTML/CSS/ES Modules**, dan visualisasi peta/grafik interaktif. Seluruh akuisisi data (USB UART & BLE), penyimpanan arsip CSV/JSONL, serta analisis metrik kualitas jaringan berjalan **100% lokal** tanpa ketergantungan cloud.

---

## Arsitektur Telemetri

```text
Node 1 (SHM) ──────┐
Node 2 (STABILITY) ├── Wi-Fi UDP:5005 ──▶ UGV (ESP32-S3 SoftAP, RAM Buffer, MicroSD, GNSS, BLE)
Node 3 (VICTIM) ───┘                              │
                                                  ├── USB UART / BLE ──▶ Dashboard SANCHAR (laptop)
                                                  │
                                      SiK Radio 433 MHz (CRC-32)
                                                  │
                       ┌──────────────────────────┴──────────────────────────┐
                       ▼                                                     ▼
           UAV-01 (ESP32 DevKit V1)                            UAV Companion (Raspberry Pi 5)
           RX-only, USB UART (115200)                          raspi5_uav + MAVLink GPS/UTC OWD
                       └──────────────────────────┬──────────────────────────┘
                                                  ▼
                                   Dashboard SANCHAR (127.0.0.1:8765)
```

- **Hop 1 (WSN -> UGV)**: Tiga node sensor ESP32 WROOM32 (`1 SHM`, `2 STABILITY`, `3 VICTIM`) mengirim telemetri melalui Wi-Fi UDP ke SoftAP `UGV_CLUSTER_01` (`ESP32-S3`). UGV menjaga *latest-state RAM buffer*, mencatat ke MicroSD, memantau zona cakupan (`Zone ID 0–7`), membaca GNSS UGV, serta meneruskan paket via SiK.
- **Hop 2 (UGV -> UAV)**: Link radio Holybro SiK 433 MHz mengirim frame ber-CRC32 ke **UAV-01 (`ESP32 DevKit V1`, RX-only)** atau **Raspberry Pi 5 (`raspi5_uav`)** yang turut membaca telemetri MAVLink (posisi GPS/altitud & sinkronisasi UTC untuk pengukuran OWD).
- **Dashboard Lokal (Server + UI)**: Menggantikan skrip logger CLI lama sepenuhnya—membaca USB serial (`115200` baud) maupun BLE secara *real-time* via SSE, menuliskan arsip CSV/JSONL ke `results/`, mengindeks ke `dashboard/data/dashboard.sqlite3`, dan menyajikan analisis Hop 1 & Hop 2 pada `http://127.0.0.1:8765`.

---

## Fitur Utama Dashboard

- **Ringkasan Pengujian & Topologi (`overview`)**: Status tautan end-to-end (`WSN -> UGV -> SiK -> UAV`), KPI paket unik, kondisi perangkat keras fisik (MicroSD, GNSS, SiK `ATI7` RSSI/Noise/SNR), serta grafik RSSI Hop 1 & Hop 2 berdampingan.
- **Live Monitoring (USB UART & BLE)**: Deteksi port serial maupun perangkat BLE secara langsung, *streaming* metrik dan status indeks via Server-Sent Events (SSE), serta pengiriman perintah diagnostik perangkat (`SIK_DIAG`, `GPS_DIAG`, dll.).
- **Peta Lokasi Cluster (`Node · UGV · UAV`)**: Visualisasi peta interaktif dengan dukungan tile open-access (`CARTO Positron`, `OpenStreetMap`, `OpenTopoMap`, `Esri World Imagery`), mode `Offline Grid Lokal`, penanda pin manual (`USER PROVIDED`), serta lintasan/posisi GPS/GNSS terukur.
- **Analisis QoS & Jarak (`qos`, `telemetry`, `connectivity`, `latest`)**: Perhitungan jujur PDR, PLR, **Throughput**, IAT, IAT jitter, OWD (`NOT MEASURED` bila UTC belum tersinkronisasi), isolasi per `boot_id`/`ugv_boot_id`/`uav_boot_id`, korelasi jarak 2D/3D terhadap RSSI/PDR, dan inspeksi *Latest-State Buffer*.
- **Inspeksi, Perbandingan & Ekspor (`sessions`, `events`, `data`, `compare`, `docs`)**: Riwayat pengujian & impor ZIP/CSV/JSONL/folder MicroSD, Data Explorer (pencarian JSON + *provenance* baris asal), perbandingan dua sesi sekaligus, laporan HTML siap cetak, serta ekspor CSV/JSON.

---

## Akselerasi Hibrida Python + Rust (`cdylib`)

Perhitungan analisis berat, rekonstruksi state terbaru, redaksi payload sensitif, dan ekspor CSV menggunakan library natif Rust ([dashboard/rust_accel](dashboard/rust_accel/)) yang dimuat otomatis via `ctypes` ABI v1 ([accel.py](dashboard/backend/app/accel.py)) dengan **fallback otomatis ke pure-Python** yang identik secara semantik (`159/159` kombinasi sesi & filter cocok, ekspor CSV byte-identik).

- Pilih mesin eksekusi lewat variabel lingkungan `SANCHAR_ENGINE`: `auto` (bawaan: pakai Rust bila tersedia), `rust` (wajib Rust), atau `python` (paksa pure-Python).
- Status mesin aktif dapat diperiksa melalui `GET /api/health` (`"engine": "rust"` / `"python"`).

| Pengukuran (Salinan Snapshot & Sintetis) | Baseline Awal | Python Teroptimasi | Rust `cdylib` |
| --- | ---: | ---: | ---: |
| `large.http.cold` (sesi 7.985 rek.) median / p95 | 858,97 / 1.076,47 ms | 630,72 / 899,81 ms | 490,88 / 526,06 ms |
| `large.summary` median / p95 | 812–907 ms | 541,41 / 680,83 ms | 406,60 / 428,36 ms |
| `large.export.csv` (7.985 rek.) median / CPU | 2.452,8 ms | 1.767,06 / 1.734,38 ms | 429,89 / 421,88 ms |
| `benchmark.py` 8.000 rekaman (`analysis_seconds`) | — | 0,483 s | 0,208 s |
| `benchmark.py` 100.000 rekaman (`analysis_seconds`) | — | 5,559 s | 1,243 s |

Detail pengukuran, keputusan desain, dan hasil Chrome QA lengkap tersedia di [brief migrasi Rust](docs/brief-migrasi-rust.md).

---

## Struktur Repositori

| Folder / File | Isi |
| --- | --- |
| [firmware/nodes](firmware/nodes/) | Firmware PlatformIO untuk `node_shm`, `node_stability`, dan `node_victim` (ESP32 WROOM32) |
| [firmware/ugv](firmware/ugv/) | Firmware `esp32s3_ugv`: SoftAP, penerima UDP, Zone Monitor, RAM buffer, MicroSD, GNSS, BLE, dan pengirim SiK |
| [firmware/uav/uav-01](firmware/uav/uav-01/) | Firmware penerima SiK `uav-01` (ESP32 DevKit V1, RX-only) |
| [firmware/uav/raspi5_uav](firmware/uav/raspi5_uav/) | Daemon penerima SiK & MAVLink GPS/UTC OWD untuk Raspberry Pi 5 + unit test |
| [dashboard/backend](dashboard/backend/) | Server HTTP Python, API REST/SSE, SQLite store, live capture UART/BLE, skema arsip CSV, dan bridge `ctypes` |
| [dashboard/rust_accel](dashboard/rust_accel/) | Crate Rust `cdylib` (`sanchar_accel`) untuk agregasi analisis, *latest-state*, redaksi, dan ekspor CSV |
| [dashboard/frontend](dashboard/frontend/) | Antarmuka web ES modules (`app.js`, `map.js`, `charts.js`, `icons.js`, `ui.js`, `report.js`) + CSS lokal |
| [dashboard/scripts](dashboard/scripts/) | Launcher, skrip benchmark, audit snapshot, serta skrip QA browser Chrome |
| [docs](docs/) | Pedoman arsitektur, profil radio SiK 433 MHz, audit performa, brief migrasi Rust, dan panduan hardware |

---

## Memulai Cepat

### 1. Menjalankan Dashboard Web

Pastikan **Python 3.11+** sudah terpasang (tidak perlu toolchain Rust kecuali ingin mengompilasi ulang DLL):

```powershell
python -m pip install -r dashboard/backend/requirements.txt
python dashboard/run_dashboard.py
```

Buka browser ke **`http://127.0.0.1:8765`**. Gunakan tab **Live Monitoring** untuk memilih port COM (USB UART) atau perangkat BLE, dan menu atas untuk berpindah sesi atau mengimpor arsip. Tutup Serial Monitor lain sebelum menghubungkan port COM yang sama. Panduan lengkap tersedia di [dashboard/README.md](dashboard/README.md).

### 2. Kompilasi Akselerator Rust (Opsional bagi Pengembang)

Bila mengubah kode di `dashboard/rust_accel/`, kompilasi ulang dalam mode rilis lalu salin ke `dashboard/backend/app/_native/`:

```powershell
cargo build --release --manifest-path dashboard/rust_accel/Cargo.toml
Copy-Item dashboard/rust_accel/target/release/sanchar_accel.dll dashboard/backend/app/_native/sanchar_accel.dll -Force
```

### 3. Build & Flash Firmware ESP32 (PlatformIO)

Sebelum build/upload, isi kredensial Wi-Fi lokal yang sama pada `AP_PASSWORD` (UGV) dan `WIFI_PASSWORD` (setiap node). Filter Git lokal (`wifi-redact`) menjaga kredensial aktual tetap di disk dan hanya menyinkronkan nilai placeholder ke repositori.

```powershell
pio run -d firmware/nodes/node_shm/esp32_wroom32
pio run -d firmware/nodes/node_stability/esp32_wroom32
pio run -d firmware/nodes/node_victim/esp32_wroom32
pio run -d firmware/ugv/esp32s3_ugv
pio run -d firmware/uav/uav-01/esp32_wroom32
```

---

## Pengujian & Verifikasi

```powershell
cargo test --manifest-path dashboard/rust_accel/Cargo.toml
python -m unittest discover -s dashboard/backend/tests -v
python -m unittest discover -s firmware/uav/raspi5_uav/tests -v
npm --prefix dashboard/frontend run check
```

- Uji kedua mesin backend secara terpisah menggunakan `$env:SANCHAR_ENGINE = "rust"` dan `$env:SANCHAR_ENGINE = "python"`.
- Tiga kasus impor/analisis pada `dashboard/backend/tests/` memakai arsip contoh di `results/raw_data/multi_node_telemetry/` (disimpan lokal).

---

## Dokumentasi Teknis

- [Pedoman Arsitektur WSN–UGV–UAV–Server](docs/Pedoman_Pengembangan_Sistem_WSN_UGV_UAV_Server_v1.2.md)
- [Stage 1 · QoS, Latest-State Buffer, dan Zona Wi-Fi](docs/README_Update_Stage1.md)
- [Stage 2 · Integrasi SiK 433 MHz dan Penerima UAV-01](docs/README_Update_Stage2_SiK_UAV.md)
- [Laporan Analisis & Progress SiK UGV–UAV](docs/Laporan_Analisis_dan_Progress_SiK_UGV_UAV_Stage2.md)
- [Panduan Koneksi UAV Raspberry Pi 5](docs/Panduan_Koneksi_UAV_Raspberry_Pi5.md)
- [Audit Performa Dashboard](docs/audit-performa.md)
- [Brief & Hasil Migrasi Akselerator Rust](docs/brief-migrasi-rust.md)
- [Panduan Lengkap Dashboard](dashboard/README.md)
