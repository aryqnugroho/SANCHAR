# Update Pengembangan Stage 2 — Link SiK Radio 433 MHz & Penerima UAV-01 (RX-Only)

Dokumen ini merangkum pembaruan Stage 2 sistem **WSN → UGV → UAV (`SANCHAR`)** untuk meneruskan data telemetry dari **UGV (`ESP32-S3`)** ke **UAV (`UAV-01` · `ESP32 DevKit V1`)** melalui **Holybro SiK Telemetry Radio 433 MHz**, beserta pembaruan dashboard analisis QoS lokal.

---

## 1. Audit Sistem Buffer UGV & Hasil di `results/`

Sebelum menambahkan forwarding SiK Radio pada UGV, verifikasi dilakukan terhadap arsitektur `Latest-State RAM Buffer` dan antrean penulisan MicroSD FreeRTOS menggunakan rekaman riil di `results/raw_data/multi_node_telemetry/`:

- **Ketahanan Penyimpanan MicroSD (5 sesi teraudit, 169 sampel `sd_status`)**:
  - Seluruh sampel menunjukkan `sd_ready = true`, `sd_queue_dropped = 0`, dan `sd_write_errors = 0`.
- **Retensi State & Deteksi `STALE`**:
  - Sesi `20261111_040146_183515` merekam `4` `cluster_snapshot`.
  - Sesi `20261111_041826_445878` merekam `54` `cluster_snapshot`, dengan `27/27` retensi payload `STALE` utuh (ukuran payload Node 2 tetap `377 B`).
- **Ukuran Data & Kebutuhan Pacing Radio**:
  - Snapshot lengkap kluster berukuran `2.806–2.834 B`, sedangkan ringkasan per-node di buffer berukuran `376–431 B`.
  - Agar link SiK 64 kbps (`ECC=1`, `RTSCTS=0`) tidak mengalami *buffer overrun* atau *head-of-line blocking*, UGV tidak mengirim snapshot 2,8 KB sekaligus, melainkan mem-forward frame ringkas per-node secara bergiliran (*round-robin*) dengan pacing interval minimum `400 ms`.

---

## 2. Konfigurasi Holybro SiK Radio Telemetry 433 MHz (`S0–S15`)

Kedua modul radio (**Air** di UAV-01 dan **Ground** di UGV) wajib memakai profil parameter identik berikut:

| Register | Parameter | Nilai | Keterangan |
| :--- | :--- | :---: | :--- |
| `S0` | `FORMAT` | `26` | Format EEPROM SiK firmware |
| `S1` | `SERIAL_SPEED` | `57` | UART serial radio **57600 baud** (`8N1`) |
| `S2` | `AIR_SPEED` | `64` | Laju udara **64 kbps** |
| `S3` | `NETID` | `80` | Network ID pasangan radio |
| `S4` | `TXPOWER` | `20` | Daya pancar **20 dBm** (100 mW) |
| `S5` | `ECC` | `1` | Error Correcting Code aktif |
| `S6` | `MAVLINK` | `0` | Raw transparent serial (non-MAVLink framing) |
| `S7` | `OPPRESEND` | `1` | Opportunistic resend aktif |
| `S8` | `MIN_FREQ` | `433050` | Batas bawah frekuensi **433.050 MHz** |
| `S9` | `MAX_FREQ` | `434800` | Batas atas frekuensi **434.800 MHz** |
| `S10` | `NUM_CHANNELS` | `20` | **20 kanal** FHSS, spasi 79,55 kHz/kanal untuk 64 kbps |
| `S11` | `DUTY_CYCLE` | `100` | Duty cycle 100% |
| `S12` | `LBT_RSSI` | `0` | Listen-Before-Talk RSSI off |
| `S13` | `MANCHESTER` | `0` | Manchester encoding off |
| `S14` | `RTSCTS` | `0` | Hardware flow control off (3-wire UART RX/TX/GND) |
| `S15` | `MAX_WINDOW` | `131` | Window TDMA maksimum `131 ms` |

---

## 3. Pengkabelan UART Hardware (`GPIO17` TX / `GPIO18` RX)

Baik **UGV (`ESP32-S3`)** maupun **UAV-01 (`ESP32 DevKit V1`)** memakai pin GPIO yang sama (`TX=17`, `RX=18`) dengan pengkabelan silang (*cross-wired UART*) ke port TELEM/UART modul SiK Radio:

| Sisi ESP32 (UGV & UAV) | Pin ESP32 | Arah | Pin Modul SiK Radio | Catatan |
| :--- | :---: | :---: | :--- | :--- |
| `Serial1` (UGV) / `Serial2` (UAV) TX | **GPIO 17** | `→` | **RX** | Output data dari ESP32 ke SiK |
| `Serial1` (UGV) / `Serial2` (UAV) RX | **GPIO 18** | `←` | **TX** | Input data dari SiK ke ESP32 |
| Ground | **GND** | `—` | **GND** | Wajib satu referensi ground |
| Power | **5V / VIN** | `—` | **5V / VCC** | Catu daya stabil dari powerbank/BEC |

> **Konfigurasi Lapangan (Powerbank & Satu Port USB UART):**
> Saat UGV dan UAV dijauhkan dan keduanya dicatu dari powerbank, koneksi **Wi-Fi SoftAP hanya aktif di UGV** untuk melayani node sensor (`Node 1/2/3`). Pada **UAV-01**, seluruh antarmuka **Wi-Fi dan Bluetooth dinonaktifkan** (`btStop()`, tanpa `#include <WiFi.h>`). Laptop monitoring cukup terhubung ke **satu port USB UART** (salah satu dari **UGV** atau **UAV-01**):
> - Hubungkan USB ke **UGV** untuk memantau UDP WSN mentah, Zone Wi-Fi, MicroSD, dan counter `sik_tx`.
> - Hubungkan USB ke **UAV-01** untuk memantau kondisi real link udara SiK Radio, validasi CRC-32, QoS Hop 2, dan data node terbaru yang diteruskan melalui SiK Radio.

---

## 4. Pembaruan Firmware UGV & Firmware Baru UAV

### A. Pembaruan Incremental UGV (`firmware/ugv/esp32s3_ugv/src/main.cpp`)
Dipertahankan seluruh sistem Wi-Fi SoftAP UDP (`5005`), `SequenceTracker`, Zone Monitor, `latestNodeStates[3]`, dan FreeRTOS MicroSD Logger tanpa menulis ulang dari awal. Penambahan pada `namespace SiKConfig`:
- Inisialisasi `Serial1` pada `57600 baud` (`RX=18`, `TX=17`, TX buffer `2048 B`, RX buffer `1024 B`).
- Pengiriman non-blocking via `availableForWrite()` agar task Wi-Fi dan MicroSD tidak terblokir.
- Pembungkusan frame berchecksum CRC-32 IEEE 802.3:
  ```text
  @SIK|<CRC32_8HEX>|<JSON>\n
  ```
- Dua tipe frame:
  1. `frame_type: "sik_node"` — membawa `sik_seq`, `ugv_id`, `ugv_boot_id`, `ugv_tx_ms`, `zone_id`, masks, `sd_ready`, identitas & state node terbaru (`node_id`, `node_name`, `boot_id`, `seq`, `state_version`, `age_ms`, `link_state`, `data_state`, `rssi_dbm`, `node_pdr_pct`, `node_thr_bps`, `decision_class`, `decision_score`, `features`).
  2. `frame_type: "sik_hb"` — heartbeat setiap `2000 ms` jika tidak ada paket node yang dikirim, menjaga watchdog `link_state` UAV tetap akurat.
- Penggantian istilah **`goodput` → `throughput`** (`throughputBps`, `"throughput_bps"`).

### B. Firmware UAV Receive-Only (`firmware/uav/uav-01/esp32_wroom32/src/main.cpp`)
Project PlatformIO di `firmware/uav/uav-01/esp32_wroom32/` (`board = esp32dev`, `monitor_speed = 115200`, `ArduinoJson@^7.4.3`):
- **RX-Only, Wi-Fi Off, BT Off (`btStop()`)**, `Serial2` (`57600 baud`, `RX=18`, `TX=17`, `SIK_RX_BUFFER_BYTES=4096`).
- Parser streaming non-blocking mendeteksi error riil secara eksplisit (`FRAMING_ERROR`, `FRAME_OVERFLOW`, `CRC_ERROR`, `INVALID_JSON`, `INVALID_SCHEMA`).
- Pelacakan `SequenceTracker` 32-bit terpisah per `ugv_boot_id` menghitung:
  - `pdr_est_pct` & `plr_est_pct`
  - **`throughput_bps`** (menggantikan goodput)
  - `iat_ms` & `iat_jitter_ms`
  - `owd_ms: null` (eksplisit tidak dihitung sebelum sinkronisasi waktu UTC)
- Status link real-time berdasarkan umur penerimaan terakhir (`last_rx_age_ms`):
  - `WAITING` (belum ada frame masuk sejak boot)
  - `CONNECTED` (`< 3000 ms`)
  - `DEGRADED` (`3000–5999 ms`)
  - `DISCONNECTED` (`>= 6000 ms`)
- Output serial USB berprefix `UAV_JSON:` (`uav_ready`, `sik_rx`, `uav_status` tiap `2000 ms`).

---

## 5. Pembaruan Web Dashboard (`SANCHAR`)

- **Backend (`dashboard/backend/app/`)**:
  - `parsers.py`: Mendukung prefix `UAV_JSON:`, normalisasi `sik_seq`, `crc32_hex`, `frame_type`, serta `features` top-level.
  - `capture.py`: Auto-deteksi perangkat pada port USB UART tunggal (`UGV`, `UAV`, atau `MIXED`), menulis `sik_telemetry.csv`, tanpa menyentuh `multi_node_telemetry_logger.py`.
  - `analysis.py` & `server.py`: Mengganti `Goodput` menjadi **`Throughput`** secara konsisten, menambahkan `summarize_sik()` (status link riil, QoS Hop 2, error CRC/framing, isolasi per `ugv_boot_id`, time-series throughput & IAT, serta fallback pembacaan data node/RSSI/zona/SD dari relay SiK saat dashboard hanya merekam port UAV).
- **Frontend (`dashboard/frontend/`)**:
  - Audit dan pengerjaan menggunakan skill **Impeccable** (`audit`, `distill`, `polish`, `craft-floor`, `mode-operate`): menghapus emoticon, tipografi seragam (`Segoe UI Variable`/system UI), menghapus efek glow berwarna dan kartu pastel KPI, serta menonjolkan **Panel Kondisi Real Link Komunikasi** (`WSN Nodes → Wi-Fi SoftAP UGV → SiK Radio 433 MHz → UAV-01`) dan **QoS Dual-Hop (Hop 1 WSN→UGV & Hop 2 SiK UGV→UAV)**.

---

## 6. Perintah Build, Capture & Checklist Pengujian Hardware

### Build Firmware (dari root repo)
```powershell
pio run -d firmware/ugv/esp32s3_ugv
pio run -d firmware/uav/uav-01/esp32_wroom32
```

### Flash ke Board (ganti `COMx` sesuai port USB masing-masing perangkat)
```powershell
pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM5
pio run -d firmware/uav/uav-01/esp32_wroom32 -t upload --upload-port COM6
```

### Jalankan Dashboard Monitoring Lokal
```powershell
python dashboard/run_dashboard.py
```
Buka `http://127.0.0.1:8765`, pilih menu **Live Monitoring**, pilih satu port UART aktif (**UGV** atau **UAV-01**), lalu klik **Mulai monitoring**.

### Checklist Verifikasi Lapangan
1. Pastikan kedua modul Holybro SiK 433 MHz sudah diset `S0–S15` yang sama (khususnya `NETID=80`, `SERIAL_SPEED=57`, `AIR_SPEED=64`, `ECC=1`, `MAVLINK=0`, `RTSCTS=0`) dan LED link kedua SiK menyala solid hijau sebelum pengujian jarak jauh.
2. Sambungkan kabel silang `GPIO17 (TX) → SiK RX` dan `GPIO18 (RX) → SiK TX` plus `GND` bersama pada UGV dan UAV.
3. Uji meja singkat dengan USB di **UAV-01** (UGV + Nodes menyala lewat powerbank): pastikan `Live Monitoring` mendeteksi peran **`UAV`** (`UAV_JSON:`), status link SiK berubah menjadi **`CONNECTED`**, `crc_errors` bernilai `0` pada jarak dekat, serta data Node 1–3 muncul via relay SiK.
4. Uji variasi jarak UGV–UAV sambil memantau perubahan **`PDR`**, **`PLR`**, **`Throughput (bit/s)`**, **`IAT / Jitter`**, serta transisi status link **`CONNECTED → DEGRADED → DISCONNECTED`**.
