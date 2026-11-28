# Panduan Koneksi dan Pengambilan Data UAV Raspberry Pi 5 (SANCHAR)

Dokumen ini merupakan panduan operasional lengkap untuk menghubungkan **UGV ESP32-S3** dengan **UAV berbasis Raspberry Pi 5** melalui radio telemetry **Holybro SiK 433 MHz**, membaca data **GPS Flight Controller (MAVLink)**, menghitung **jarak 2D/3D UAV–UGV**, serta memantau hasilnya di **SANCHAR Dashboard**.

---

## 1. Arsitektur Koneksi

```text
WSN Nodes (N1/N2/N3) ──Wi-Fi UDP:5005──► UGV ESP32-S3 (COM31, SoftAP + GNSS)
                                              │
                                  SiK Radio 433 MHz (57600 baud, @SIK CRC-32)
                                  • UGV → UAV : sik_node & sik_hb (+ GPS UGV tiap 5 dtk)
                                  • UAV → UGV : uav_ack (+ QoS RX & GPS FC tiap 3 dtk)
                                              ▼
Flight Controller ──UART /dev/ttyAMA0──► mavlink-routerd (tcp:127.0.0.1:5760)
                                              │
                                              ▼
                                 Raspberry Pi 5 (/home/lelasakti/sanchar_uav/)
                                 • sanchar_uav_daemon.py (SiK + MAVLink GPS + Jarak)
                                 • Log lokal: serial_raw.jsonl & uav_distance_qos.csv
```

### Pemetaan Antarmuka Hardware
- **Laptop (Ground Station)**:
  - UGV ESP32-S3 terhubung ke port USB (`COM31`, `115200` baud).
  - SANCHAR Dashboard berjalan di `http://127.0.0.1:8765`.
- **Raspberry Pi 5 (UAV Companion)**:
  - **Radio SiK 433 MHz (USB)**: `/dev/serial/by-id/usb-FTDI_FT231X_USB_UART_DU0D4TGE-if00-port0` (alias `/dev/ttyUSB0`, `57600` baud).
  - **Flight Controller (UART GPIO Pin 8/10)**: `/dev/ttyAMA0` (`57600` baud), dikelola oleh service `mavlink-routerd` yang membuka server lokal `tcp:127.0.0.1:5760` (dan UDP `14550` untuk GCS).
  - **Penting**: Program Python tidak membuka `/dev/ttyAMA0` secara langsung agar tidak bentrok dengan `mavlink-routerd`, melainkan membaca lewat `tcp:127.0.0.1:5760`.

---

## 2. Daftar File yang Terlibat & Fungsinya

### A. Di Repository PC (`D:\PA-WSN-UGV-UAV\`)
| File | Fungsi | Kapan Dijalankan |
| :--- | :--- | :--- |
| `dashboard/run_dashboard.py` | Menjalankan server backend & antarmuka web SANCHAR (`http://127.0.0.1:8765`) | **Wajib dijalankan** di laptop sebelum mulai merekam `COM31` |
| `firmware/ugv/esp32s3_ugv/src/main.cpp` | Firmware UGV (SoftAP, GNSS, SiK TX, penerima `uav_ack` balik dari UAV) | Sudah ter-flash; build/upload ulang hanya jika ada perubahan firmware |
| `firmware/uav/raspi5_uav/sanchar_uav_daemon.py` | Skrip utama UAV (sumber di repo PC, di-deploy ke Raspi 5) | Dijalankan **di Raspberry Pi 5** |

### B. Di Raspberry Pi 5 (`/home/lelasakti/sanchar_uav/`)
| File | Fungsi | Kapan Dijalankan |
| :--- | :--- | :--- |
| **`sanchar_uav_daemon.py`** | **File utama yang dijalankan**: membaca SiK USB, membaca GPS FC via MAVLink, menghitung jarak 2D/3D, menulis log, dan mengirim `uav_ack` ke UGV | **Wajib dijalankan** saat pengambilan data |
| `sik_protocol.py` | Modul decoder/encoder `@SIK` CRC-32, `SequenceTracker`, penghitung QoS Hop 2, dan probe `--diag` | Dipanggil otomatis oleh `sanchar_uav_daemon.py` |
| `mavlink_gps.py` | Modul pembaca GPS Flight Controller (`GPS_RAW_INT`, `GLOBAL_POSITION_INT`, `SYSTEM_TIME`, `VFR_HUD`) via `tcp:127.0.0.1:5760` | Dipanggil otomatis oleh `sanchar_uav_daemon.py` |
| `distance.py` | Modul perhitungan jarak 2D Haversine & 3D slant-range (`MSL_DIFF` / `AGL_REL`) | Dipanggil otomatis oleh `sanchar_uav_daemon.py` |
| `logger_io.py` | Penulis file sesi `serial_raw.jsonl`, `uav_distance_qos.csv`, dan `run_manifest.json` | Dipanggil otomatis oleh `sanchar_uav_daemon.py` |
| `sanchar-uav.service` | Template systemd service bila ingin daemon otomatis jalan saat boot tanpa SSH | Opsional (untuk uji terbang otonom) |
| `tests/test_raspi5_uav.py` | Unit test protokol SiK, parser GPS MAVLink, dan kalkulator jarak | Opsional untuk verifikasi setelah modifikasi |

---

## 3. Langkah Persiapan & Pengecekan Awal

### Langkah 1 — Jalankan SANCHAR Dashboard di Laptop
Buka terminal di root repo `D:\PA-WSN-UGV-UAV` dan jalankan:

```powershell
python dashboard/run_dashboard.py
```

Kemudian buka browser ke `http://127.0.0.1:8765`, pilih port **`COM31`** pada bar serial di kiri atas, lalu klik **Connect**.

> **Catatan:** Hentikan koneksi (`Disconnect`) di Dashboard terlebih dahulu jika ingin melakukan upload firmware ESP32-S3 via PlatformIO.

### Langkah 2 — Masuk SSH ke Raspberry Pi 5 & Cek Perangkat
Dari terminal laptop:

```powershell
ssh lelasakti@100.118.60.107
```

Setelah masuk ke Raspberry Pi 5, pastikan perangkat serial dan `mavlink-routerd` aktif:

```bash
ls -l /dev/serial/by-id/usb-FTDI* /dev/ttyAMA0
ps aux | grep mavlink-routerd | grep -v grep
```

### Langkah 3 — Verifikasi Profil Radio SiK (Read-Only)
Sebelum pengujian lapangan, pastikan parameter `ATI5` radio SiK UAV identik dengan UGV (`S0=26, S1=57, S2=64, S3=80, S5=1, S6=0, S10=20, S14=0, S15=131`):

```bash
python3 ~/sanchar_uav/sanchar_uav_daemon.py --diag
```

Pastikan output menunjukkan `[SIK_DIAG] at_ok=True`, `S6:MAVLINK=0`, `S10:NUM_CHANNELS=20`, dan `S15:MAX_WINDOW=131`. Perintah ini bersifat *read-only* dan tidak mengubah EEPROM radio.

---

## 4. Menjalankan Pengambilan Data UAV ↔ UGV

### Mode Standar (GPS UGV Live + GPS FC UAV Live + `uav_ack` ke UGV)
Jalankan perintah utama berikut di Raspberry Pi 5:

```bash
python3 ~/sanchar_uav/sanchar_uav_daemon.py
```

Perilaku saat berjalan:
1. Membuka radio SiK FTDI secara otomatis (`57600` baud).
2. Terhubung ke Flight Controller melalui `tcp:127.0.0.1:5760` dan meminta stream GPS `2 Hz`.
3. Menerima paket `@SIK` (`sik_node` dan `sik_hb`) dari UGV serta mencetak status `[RX] seq=... pdr=...% thr=...bps fix=... dist=...`.
4. Mengirim paket konfirmasi `uav_ack` (`<= 440 B`) balik ke UGV tiap **3,0 detik** pada celah jeda antar-frame UGV (`[TX_ACK] ack=#...`).
5. Di Dashboard SANCHAR (`COM31`), panel **Link Topology**, **QoS Hop 2**, dan **Peta Cluster** otomatis menampilkan konfirmasi UAV (`RASPI5`), posisi GPS UAV, serta jarak 2D/3D terhadap UGV secara real-time.

Hentikan perekaman dengan menekan **`Ctrl+C`** (log langsung di-`flush` dan di-`fsync`).

### Opsi Tambahan yang Sering Dipakai

- **Bila GPS UGV belum fix (misalnya pengujian indoor) tetapi ingin langsung menghitung jarak:**
  Masukkan koordinat acuan UGV secara manual sebagai *fallback* (otomatis terpakai hanya selama GPS live UGV masih `NO_FIX`):
  ```bash
  python3 ~/sanchar_uav/sanchar_uav_daemon.py --ugv-lat -7.618234 --ugv-lon 112.846581 --ugv-alt 37.6
  ```
- **Pengujian berdurasi tetap (contoh: 120 detik lalu berhenti otomatis):**
  ```bash
  python3 ~/sanchar_uav/sanchar_uav_daemon.py --duration 120
  ```
- **Mode pasif RX-only (tidak mengirim `uav_ack` balik ke UGV):**
  ```bash
  python3 ~/sanchar_uav/sanchar_uav_daemon.py --rx-only
  ```
- **Daftar lengkap opsi CLI:**
  ```bash
  python3 ~/sanchar_uav/sanchar_uav_daemon.py --help
  ```

---

## 5. Menjalankan di Background (Saat Terbang Tanpa Wi-Fi/SSH)

Saat UAV terbang menjauh dan koneksi SSH/Wi-Fi mungkin terputus, jalankan daemon di background agar proses tidak mati ketika SSH putus:

### Cara Cepat (`nohup`)
```bash
nohup python3 ~/sanchar_uav/sanchar_uav_daemon.py > ~/sanchar_uav/logs/console_latest.log 2>&1 &
```
Untuk memantau atau menghentikannya nanti:
```bash
tail -f ~/sanchar_uav/logs/console_latest.log
pkill -INT -f sanchar_uav_daemon.py
```

### Cara Permanen (`systemd`, Opsional)
Template service tersedia di `~/sanchar_uav/sanchar-uav.service`. Jika ingin aktif otomatis setiap Raspberry Pi 5 menyala:
```bash
sudo cp ~/sanchar_uav/sanchar-uav.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now sanchar-uav.service
```

---

## 6. Lokasi Output Log & Cara Mengambil ke Laptop

Setiap kali `sanchar_uav_daemon.py` dijalankan, dibuat folder sesi baru yang tidak menimpa data sebelumnya:

```text
/home/lelasakti/sanchar_uav/logs/uav_<YYYYMMDD_HHMMSS>/
├── run_manifest.json      # Metadata sesi, port, endpoint MAVLink, boot ID
├── serial_raw.jsonl       # Format UAV_JSON: (bisa langsung di-Impor ke SANCHAR Dashboard)
└── uav_distance_qos.csv   # Tabel CSV lengkap (waktu UTC, QoS SiK, RSSI/SNR, GPS UAV & UGV, jarak 2D/3D)
```

### Menyalin Log ke Laptop (`D:\PA-WSN-UGV-UAV\results\`)
Jalankan dari PowerShell laptop:

```powershell
scp -r lelasakti@100.118.60.107:/home/lelasakti/sanchar_uav/logs/uav_* D:\PA-WSN-UGV-UAV\results\raw_data\
```

File `serial_raw.jsonl` hasil salinan dapat langsung dibuka di SANCHAR Dashboard melalui tombol **Impor data** untuk menggabungkan atau meninjau detail *node-level* Hop 2 di sisi penerima.

---

## 7. Deploy Ulang Jika Ada Pembaruan Kode

Jika file di `D:\PA-WSN-UGV-UAV\firmware\uav\raspi5_uav\` diubah di laptop, salin pembaruannya ke Raspberry Pi 5 lalu jalankan unit test:

```powershell
scp firmware/uav/raspi5_uav/*.py lelasakti@100.118.60.107:/home/lelasakti/sanchar_uav/
ssh lelasakti@100.118.60.107 "python3 -m unittest discover -s /home/lelasakti/sanchar_uav/tests -v"
```

---

## 8. Troubleshooting Singkat

| Gejala | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| `[ERROR] SiK USB serial device not found` | Radio SiK USB belum tercolok atau kabel hanya kabel daya | Cek `ls /dev/ttyUSB* /dev/serial/by-id/*`; ganti kabel USB data atau colok ulang radio SiK |
| `--diag` gagal (`at_ok=False`) | UGV masih aktif mengirim frame saat `+++` dikirim, atau baud SiK bukan `57600` | Jeda TX UGV sementara (`SIK_PAUSE` di serial `COM31`) lalu ulangi `--diag` |
| `fix=NO_FIX(0)` padahal FC menyala | Antena GPS indoor atau `mavlink-routerd` tidak aktif | Cek `systemctl status mavlink-router` / `ps aux \| grep mavlink`; tunggu lock satelit di area terbuka |
| `dist=N/A` padahal UAV sudah `DGPS`/`3D` | GPS UGV belum mendapat fix (`NO_FIX`) dan tidak ada pin/koordinat manual | Bawa UGV ke area terbuka sampai 3D Fix, atau pasang pin manual UGV di Peta Dashboard / pakai `--ugv-lat --ugv-lon` |
| Upload firmware UGV gagal (`COM31` access denied) | Live capture Dashboard atau Serial Monitor lain masih memegang `COM31` | Klik **Disconnect** di header SANCHAR Dashboard sebelum menjalankan `pio run ... -t upload` |
