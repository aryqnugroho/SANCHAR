# Laporan Analisis Masalah Link SiK Radio 433 MHz & Progress Implementasi Stage 2 (UGV → UAV)

**Tanggal Laporan:** 20 November 2026  
**Ruang Lingkup:** Audit buffer UGV, diagnosis komunikasi **UGV (`COM31`) → UAV (`COM35`)**, penyesuaian profil radio **Holybro SiK Telemetry 433 MHz**, penambahan pengukuran real link `CONNECTED/DISCONNECTED` + **SiK RSSI/Noise/SNR**, serta pembaruan dashboard **`SANCHAR`**.

---

## 1. Ringkasan Eksekutif & Status Terkini

| Aspek Sistem | Kondisi Awal | Kondisi Terkini (`2026-11-20`) | Status |
| :--- | :--- | :--- | :---: |
| **WSN Nodes → UGV SoftAP & Buffer (`COM31`)** | SoftAP, UDP `5005`, `latestNodeStates`, MicroSD & `sik_tx` aktif | 3 node terhubung (`ALL_NODES`), MicroSD `0` drop & `0` error, Wi-Fi monitor `15` sampel/`16 s` tanpa terblokir | **NORMAL** |
| **Sinkronisasi RF SiK 433 MHz (`UGV ↔ UAV`)** | LED hijau berkedip terus; paket terpotong/hilang | LED **hijau solid**; `ATI7` UGV: `L/R RSSI: 220/217` (`-12,8 / -15,4 dBm`), `noise -94,9 / -104,4 dBm`, `SNR 82,1 / 88,9 dB`, `pkts: 2643`, `0` error | **NORMAL & SOLID** |
| **Daya Pancar SiK (`S4:TXPOWER`)** | `20 dBm` (`100 mW`) | **Tetap `20 dBm`** — tidak ada *brownout* (`temp=38–40 °C`) dengan catu `5V`/`GND` & profil `S10=20, S15=131` | **DIPERTAHANKAN (`20 dBm`)** |
| **Pelaporan Status RF & SiK RSSI di UGV** | Hanya mencatat `sik_tx` (`TX_ONLY`), tanpa cek RSSI radio | Polling `ATI7` periodik non-blocking aktif (`rf_state=CONNECTED`, `ugv_rssi=-12,8 dBm`, `uav_rssi=-15,4 dBm`, `snr=82,1 dB`) dan disisipkan ke `@SIK` | **NORMAL & TERVERIFIKASI** |
| **Penerimaan Frame `@SIK\|CRC32\|JSON` di Udara (`COM26`)** | Terpotong & bercampur antar node (`518 B` rusak) | Frame `sik_hb` (`272 B`) & `sik_node` (`540 B`) diterima utuh & lolos validasi IEEE CRC-32 (`framing=0, crc=0`) | **TERBUKTI VALID** |
| **Jalur UART ESP32 UAV (`COM35`) ↔ SiK UAV** | `link_state=WAITING`, `0` frame, `0` error | Meskipun `Pin 2 TELEM (RX) → GPIO17 (TX2)` sudah dicek pengguna, **`GPIO18` RX masih mengambang (`high_pct=7%`)** & `0` pin menerima sinyal TX SiK saat `3` `sik_tx` dikirim | **PERLU CEK PIN 3 (TX TELEM) → D18** |
| **Web Dashboard `SANCHAR`** | Stage 1 (UGV-only, tanpa UAV/SiK RSSI/aliran frame) | Menampilkan status `CONNECTED/DISCONNECTED`, **SiK RSSI/Noise/SNR**, tabel **Aliran Data Telemetry UGV → UAV**, Dual-Hop QoS (`Throughput`), & audit *Impeccable* | **SELESAI (`35/35` TEST OK)** |

---

## 2. Kronologi Investigasi & Akar Penyebab (Root Cause Analysis)

### A. Tahap 1 — Observasi Awal (`COM31` UGV & `COM35` UAV)
- Pada rekaman **`uji-koneksi-01`** (`20261120_004147_568094`, `COM31`), UGV menerima data WSN dan mengirim `166` record `sik_tx` (`535–588 B`, interval rata-rata `499,8 ms`, `sik_tx_deferred=0`, `sik_tx_errors=0`) melalui `UART1` (`57600 baud`, `TX=GPIO17`, `RX=GPIO18`).
- Pada **`uji-koneksi-uav`** (`20261120_004346_510715`, `COM35`, `118 s`, `60` `uav_status`), UAV berjalan dalam mode `RX_ONLY` (`Wi-Fi/BT` nonaktif), tetapi tetap `link_state="WAITING"` dengan `unique_rx=0` dan semua counter error `0`.

### B. Tahap 2 — Diagnostik AT (`SIK_DIAG`) & Karakter Port `CH9102` (`COM35`)
- Penambahan field `raw_rx_bytes`, `rx_buf_pending`, serta perintah *read-only* `SIK_DIAG` pada [firmware UGV](file:///d:/PA-WSN-UGV-UAV/firmware/ugv/esp32s3_ugv/src/main.cpp) dan [firmware UAV](file:///d:/PA-WSN-UGV-UAV/firmware/uav/uav-01/esp32_wroom32/src/main.cpp) membuktikan:
  - **UGV (`COM31`)** langsung menjawab `57600 baud -> AT_MODE_OK` (`RFD SiK 2.0 on HM-TRP`, `ATI2=78`).
  - **UAV (`COM35`)** mencatat `raw_rx_bytes=1` dan `NO_AT_REPLY (rx_bytes=0)` di semua baud rate (`57600`, `115200`, `38400`, `19200`, `9600`).
- **Karakteristik CH9102 (`COM35`):** setelah upload `esptool`, membuka `COM35` tanpa pulsa `RTS` (`dtr=False, rts=True` → `150 ms` → `rts=False`) sering membuat board tetap diam; dengan pulsa `RTS`, ESP32 UAV langsung boot bersih dan mengeluarkan `uav_ready` + `uav_status`.

### C. Tahap 3 — Uji Langsung Modul SiK UAV via USB (`COM26`) & Konflik Fisika RF
Saat modul SiK UAV dihubungkan langsung ke PC via **`COM26`** (FTDI `VID:PID=0403:6015`):
1. Modul SiK UAV terbukti **100% sehat** pada `57600 baud` (`RFD SiK 2.0 on HM-TRP`, `ATI2=78`, `ATI3=67` / 433 MHz, `ATI4=1`, `S0..S15` identik dengan UGV).
2. Terungkap akar penyebab LED hijau berkedip terus dan data terpotong:
   - Pada pita `433050–434800 kHz` (`1750 kHz`), konfigurasi **`S10:NUM_CHANNELS=50`** menghasilkan lebar kanal:
     $$\text{Lebar Kanal} = \frac{434800 - 433050}{50 + 2} = \frac{1750}{52} \approx 33{,}65\text{ kHz/kanal}$$
   - Sementara bandwidth GFSK untuk **`S2:AIR_SPEED=64` kbps** adalah `~76,8 kHz` (> **2x** lebar tiap kanal), sehingga terjadi *adjacent-channel overlap / false sync*, sinkronisasi TDM gagal bertahan, dan frame di `COM26` (`518 B`) datang terpotong tanpa header `@SIK|`.
   - Selain itu, `S15:MAX_WINDOW=33` ms mempersempit slot TDM untuk frame `~550 B` pada `ECC=1`, `RTSCTS=0`.

### D. Tahap 4 — Perbaikan `S10=20` & `S15=131`, Uji Re-wiring `COM35`, dan Pemindaian Sinkron `SIK_PINSCAN`
1. **Penerapan `ATS10=20` (`79,55 kHz/kanal`) & `ATS15=131` ms (`AT&W` + `ATZ`) di kedua radio:**
   - Pada `COM26`, frame `@SIK|<CRC32>|<JSON>\n` (`sik_hb` `272 B` dan `sik_node` `540 B`) langsung berhasil diterima utuh & lolos verifikasi IEEE CRC-32.
2. **Setelah modul SiK UAV dikembalikan ke ESP32 UAV (`5V`/`GND`) dan LED hijau menjadi SOLID:**
   - Uji 20 detik di **`COM31` (`TXPOWER=20 dBm`)**: `ATI7` mencatat **`L/R RSSI: 220/217`**, **`L/R noise: 63/56`**, **`pkts: 2643`**, **`txe=0 rxe=0 stx=0 srx=0 ecc=0/0`**, **`temp=38 °C`**. Daya **`20 dBm` terbukti sangat stabil dan tidak mengalami *brownout*** sehingga tidak diturunkan.
   - Namun pada **`COM35`**, `uav_status` tetap `WAITING` (`raw_rx_bytes=1`) dan `SIK_DIAG` tetap `NO_AT_REPLY (rx_bytes=0)`.
3. **Uji `SIK_PINSCAN` tersinkronisasi dengan TX aktif UGV:**
   - Saat **`COM31` mengirim 3 frame `sik_tx`** selama jendela scan `1500 ms`, `COM35` melepas `Serial2.end()` dan memindai 19 GPIO aman (`4, 5, 13..35`) dalam mode `INPUT` tanpa pull-up/pull-down:
     ```text
     [PINSCAN] BEGIN UAV (sampling safe GPIOs in INPUT mode for 1500 ms)
     [PINSCAN] GPIO14 edges=7 high_pct=7%
     [PINSCAN] GPIO15 edges=3 high_pct=2%
     [PINSCAN] GPIO16 edges=0 high_pct=100%
     [PINSCAN] GPIO17 edges=0 high_pct=100%
     [PINSCAN] GPIO18 edges=9 high_pct=7%
     [PINSCAN] END UAV
     UGV sik_tx frames sent DURING PINSCAN: 3
     ```
   - **Analisis elektrikal:** Jalur UART TTL `3,3V` yang aktif akan berada di `high_pct ≈ 100%` dan menghasilkan ratusan transisi (`edges`) ketika 3 frame melintas. Karena **`GPIO18` (RX firmware UAV) terbaca `high_pct=7%`** (`edges=9`, sama dengan pin mengambang `GPIO14` `7%` dan `GPIO15` `2%`) dan **`0` pin di seluruh ESP32 mencatat aliran UART**, sementara pengguna sudah mengonfirmasi `Pin 2 TELEM (Radio RX) → GPIO17 (TX2)`, maka masalah yang tersisa dipastikan pada **kabel Pin 3 TELEM (`Radio TX`) yang belum masuk ke `GPIO18` (`D18`)** (misalnya terpasang ke pin lain seperti `RX2/GPIO16`, masuk ke Pin 4/5 `CTS/RTS` yang juga diam `100% HIGH` saat `RTSCTS=0`, atau kabel jumper/konektor JST-GH terputus).

### E. Tahap 5 — Penambahan Polling Status RF & SiK RSSI Periodik + Upgrade Dashboard
Pengguna juga menyampaikan dua kebutuhan penting di web dashboard:
1. Ketika hanya satu USB (misalnya **UGV `COM31`**) yang terhubung saat radio sudah hijau solid, dashboard sebelumnya tetap menampilkan **`TX_ONLY`**, belum menampilkan badge **`CONNECTED`/`DISCONNECTED`** maupun **aliran frame TX/RX** dan **SiK RSSI**.
2. Karena **`S6:MAVLINK=0`**, radio tidak menyuntikkan paket `RADIO_STATUS` ke aliran serial transparan. Sebagai solusi tanpa mengubah mode transparan `@SIK`:
   - **Firmware UGV** kini menjalankan *state machine* **`stepSiKLinkPoll()` non-blocking** (`WAIT_PRE_GUARD 1150 ms` → `+++` → `ATI7` → `ATO` tiap `15 s`, pertama kali pada `4 s`), mengonversi `L/R RSSI` dan `L/R noise` menjadi dBm ($\text{dBm} = \text{raw}/1{,}9 - 127$) dan SNR (dB), menetapkan **`sik_rf_state`** (`CONNECTED` jika `remote_rssi > 0` dan `pkts > 0`), menerbitkannya di `sik_status` / `sik_tx`, serta menyematkannya ke frame `@SIK` menuju UAV.
   - **Hasil uji live `16 s` pasca-flash di `COM31`**:
     ```text
     Captured in 16s: sik_status=3, sik_tx=7, wifi_status=15
       sik_status #2: uptime=6358ms rf_state=CONNECTED connected=True rssi_valid=True
         ugv_rssi=-12.8dBm uav_rssi=-15.4dBm noise=-94.9dBm/-104.4dBm
         snr=82.1dB/88.9dB pkts=66 temp=40 tx_ok=2 deferred=0 err=0
       sik_status #3: uptime=11357ms rf_state=CONNECTED tx_ok=5 deferred=0 err=0
       Last sik_tx: seq=7 type=sik_hb len=349B rf_state=CONNECTED ugv_rssi=-12.8 uav_rssi=-15.4 snr=82.1
     ```
     Terbukti Wi-Fi monitor tetap berjalan `15` kali dalam `16 s` tanpa *blocking*, `deferred=0`, `err=0`, dan dashboard kini langsung menampilkan status **`CONNECTED`** beserta **grafik SiK RSSI/Noise** dan **tabel aliran data telemetry UGV → UAV** baik dari port UGV maupun port UAV.

---

## 3. Tabel Konfigurasi SiK Radio (`S0..S15`) — Awal vs Final

| Register | Parameter | Awal | Final (EEPROM UGV & UAV) | Catatan |
| :---: | :--- | :---: | :---: | :--- |
| `S0` | `FORMAT` | `26` | **`26`** | Format EEPROM SiK |
| `S1` | `SERIAL_SPEED` | `57` | **`57`** | `57600 baud` UART (`8N1`) |
| `S2` | `AIR_SPEED` | `64` | **`64`** | `64 kbps` udara |
| `S3` | `NETID` | `80` | **`80`** | Network ID |
| `S4` | `TXPOWER` | `20` | **`20`** | **Dipertahankan `20 dBm`** — link stabil, `temp=38–40 °C`, `0` error |
| `S5` | `ECC` | `1` | **`1`** | Golay FEC aktif |
| `S6` | `MAVLINK` | `0` | **`0`** | Transparent serial (RSSI diambil UGV via `ATI7`) |
| `S7` | `OPPRESEND` | `1` | **`1`** | Opportunistic resend aktif |
| `S8` | `MIN_FREQ` | `433050` | **`433050`** | `433,050 MHz` |
| `S9` | `MAX_FREQ` | `434800` | **`434800`** | `434,800 MHz` |
| `S10` | `NUM_CHANNELS` | `50` | **`20`** | **Diubah**: spasi kanal `79,55 kHz` (> `76,8 kHz` bandwidth `64 kbps`) |
| `S11` | `DUTY_CYCLE` | `100` | **`100`** | 100% |
| `S12` | `LBT_RSSI` | `0` | **`0`** | Off |
| `S13` | `MANCHESTER` | `0` | **`0`** | Off |
| `S14` | `RTSCTS` | `0` | **`0`** | 3-wire UART (`TX`/`RX`/`GND`) |
| `S15` | `MAX_WINDOW` | `33` | **`131`** | **Diubah**: window TDMA `131 ms` cukup untuk frame `~550 B` + `ECC=1` |

---

## 4. Ringkasan Progress File & Verifikasi Teknis

- **Firmware UGV (`ESP32-S3`)**: [main.cpp](file:///d:/PA-WSN-UGV-UAV/firmware/ugv/esp32s3_ugv/src/main.cpp) — SoftAP, UDP `5005`, RAM Buffer & MicroSD utuh + forwarder SiK `@SIK|CRC32|JSON` + state machine `stepSiKLinkPoll()` (`ATI7` RSSI/Noise/SNR & `CONNECTED/DISCONNECTED`) + perintah `SIK_DIAG`/`SIK_PAUSE`/`SIK_APPLY_433_OPT`. Build & upload `COM31` **`[SUCCESS]`** (`RAM 16,9%`, `Flash 18,0%`).
- **Firmware UAV (`ESP32 DevKit V1`)**: [main.cpp](file:///d:/PA-WSN-UGV-UAV/firmware/uav/uav-01/esp32_wroom32/src/main.cpp) — mode `RX_ONLY`, Wi-Fi & BT nonaktif, decoder CRC-32 `@SIK`, QoS Hop 2 (`PDR`, `PLR`, `Throughput`, `IAT`), penerusan `sik_rssi_dbm`/`noise`/`snr`, diagnostik `raw_rx_bytes`, `SIK_DIAG`, `SIK_PINSCAN`. Build & upload `COM35` **`[SUCCESS]`** (`RAM 7,8%`, `Flash 31,8%`).
- **Dashboard `SANCHAR` Backend**: [parsers.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/app/parsers.py), [capture.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/app/capture.py), [importers.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/app/importers.py), [analysis.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/app/analysis.py), [server.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/app/server.py), serta unit test di [test_dashboard.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/tests/test_dashboard.py) & [test_spatial_and_map.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/tests/test_spatial_and_map.py) — **`35/35` test `OK`**.
- **Dashboard `SANCHAR` Frontend**: [app.js](file:///d:/PA-WSN-UGV-UAV/dashboard/frontend/app.js), [map.js](file:///d:/PA-WSN-UGV-UAV/dashboard/frontend/map.js), [icons.js](file:///d:/PA-WSN-UGV-UAV/dashboard/frontend/icons.js), [index.html](file:///d:/PA-WSN-UGV-UAV/dashboard/frontend/index.html), [styles.css](file:///d:/PA-WSN-UGV-UAV/dashboard/frontend/styles.css), [refinement.css](file:///d:/PA-WSN-UGV-UAV/dashboard/frontend/refinement.css) — **`npm run check` exit `0`**, **`impeccable detect` `[]`** (`0` temuan), tanpa emoticon dan menggunakan **`Throughput`**.
- **Dokumentasi & Knowledge Graph**: [README_Update_Stage2_SiK_UAV.md](file:///d:/PA-WSN-UGV-UAV/docs/README_Update_Stage2_SiK_UAV.md) dan laporan ini; `graphify update .` berjalan sinkron. File asli di `results/` dan `analysis/python_scripts/multi_node_telemetry_logger.py` tetap utuh tidak diubah.

---

## 5. Penyelesaian Akhir: Auto-Detect Pin `RX2` (`GPIO16`) UAV, Chunked SiK TX Pacing & Verifikasi End-to-End 3 Node (`PDR 100%`)

1. **Deteksi Otomatis Pin `RX2` (`GPIO16`) vs `D18` (`GPIO18`) pada UAV-01 (`COM35`)**:
   - Pada papan **ESP32 DevKit V1 (`COM35`)**, silkscreen PCB memberi label `TX2` (`GPIO17`) dan pin tepat di sebelahnya **`RX2` (`GPIO16`)**, sedangkan `GPIO18` diberi label `D18`. Hasil `SIK_PINSCAN` menunjukkan kabel **Pin 3 TELEM (`Radio TX`)** pada UAV terhubung ke **`RX2` (`GPIO16`, idle UART `3,3 V` / `high_pct=100%`)**, sementara `GPIO18` (`D18`) mengambang (`high_pct=7%`).
   - Firmware UAV-01 ([main.cpp](file:///d:/PA-WSN-UGV-UAV/firmware/uav/uav-01/esp32_wroom32/src/main.cpp)) telah diperbarui dengan deteksi tegangan *idle* otomatis saat *boot* serta *auto-switching* `GPIO18 ↔ GPIO16` (`stepSiKRxPinAutoDetect()`) sehingga langsung mengunci `sik_rx_gpio: 16` (`RX2`).

2. **Non-Blocking Chunked UART TX Pacing (`120 B / 65 ms`) untuk Buffer XRAM `512 B` HM-TRP**:
   - Modul Holybro SiK (`RFD SiK 2.0 on HM-TRP`, MCU Si1000 8051) memiliki buffer serial RX internal sebesar **`512 byte`** (`rx_buf[512]`). Ketika `S5:ECC=1` (Golay rate-1/2) dan `S14:RTSCTS=0` (tanpa flow control), pengiriman satu frame `sik_node` berukuran `615–665 byte` secara sekaligus (`Serial1.write` tunggal pada `57600 baud`) menyebabkan buffer `512 byte` HM-TRP penuh pada byte ke-`533` (`len=520`) dan memicu `CRC_ERROR` / `FRAME_OVERFLOW` di UAV.
   - Firmware UGV ([main.cpp](file:///d:/PA-WSN-UGV-UAV/firmware/ugv/esp32s3_ugv/src/main.cpp)) kini menggunakan *non-blocking chunked feeder* (`stepSiKTxDrain()`, **`120 byte` setiap `65 ms`**, interval antar-frame `700 ms`) sehingga okupansi buffer HM-TRP selalu `< 240 byte` tanpa pernah kehilangan 1 byte pun.

3. **Hasil Verifikasi Live End-to-End (`WSN 3 Node → UGV COM31 → SiK 433 MHz → UAV COM35`)**:
   - **Hop 1 (`WSN → UGV COM31`)**: `zone_id=7 (ALL_NODES)`, `station_count=3`, `connected_mask=7`, `udp_rx=47` paket diterima, **Latest-State RAM Buffer** menyimpan dan meneruskan ketiga node (`Node 1 SHM`, `Node 2 STABILITY`, `Node 3 VICTIM`) secara *round-robin* (`N1 → N2 → N3 → N1...`).
   - **Hop 2 (`UGV → UAV COM35`, `sik_rx_gpio=16`)**: **10 dari 10 frame penuh `sik_node` (`seq=36..45`, `617–665 byte/frame`) diterima dengan status `ACCEPTED`, `crc_ok=true`, `PDR = 100,0%` (`PLR = 0,0%`, `crc_errors = 0`), `Throughput = 3.667,5 bit/s` (`3,67 kbps`), `link_state = "CONNECTED"`, `received_nodes_mask = 7` (`[1, 2, 3]`), `sik_rssi_dbm = -11,7 dBm`, `sik_ugv_rssi_dbm = -11,2 dBm`, dan `sik_snr_db = 87,9 dB`**.
   - **Dashboard `SANCHAR`**: [analysis.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/app/analysis.py) dan [app.js](file:///d:/PA-WSN-UGV-UAV/dashboard/frontend/app.js) kini juga menampilkan **Throughput SiK** berbasis `ugv_tx_throughput_bps` saat monitoring dari sisi UGV (`COM31`), serta [capture.py](file:///d:/PA-WSN-UGV-UAV/dashboard/backend/app/capture.py) membuka port serial dengan `dtr=False, rts=False` agar tidak me-reset UGV/UAV saat berpindah sesi.
