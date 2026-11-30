# Firmware SANCHAR (WSN -> UGV -> UAV)

Direktori ini berisi seluruh firmware mikrokontroler dan layanan companion untuk sistem pemantauan bencana **SANCHAR**.

## Daftar Proyek Firmware

| Unit | Direktori | Platform / Board | Peran Utama |
| :--- | :--- | :--- | :--- |
| **UGV-01** | `firmware/ugv/esp32s3_ugv/` | ESP32-S3 (`ugv_esp32s3_n16r8`) | SoftAP `UGV_CLUSTER_01` (`192.168.11.1:5005`), Zone Monitor, RAM Buffer, MicroSD `FULL_LOG`, SiK 433 MHz TX (`UART1`), BLE 5.0 NUS (`SANCHAR-UGV-01`), dan penerima GNSS/GPS (`UART2`). |
| **UAV-01** | `firmware/uav/uav-01/esp32_wroom32/` | ESP32 DevKit V1 (`uav01_esp32dev`) | Penerima SiK 433 MHz **RX-only** (Wi-Fi dan Bluetooth mati total), dekoder `@SIK|<CRC32_8HEX>|<JSON>`, pelacak QoS Hop 2. |
| **UAV Companion** | `firmware/uav/raspi5_uav/` | Raspberry Pi 5 (Python 3) | Penerima SiK USB FTDI + pembaca GPS Flight Controller via MAVLink (`mavlink-routerd` TCP `5760`), penghitung jarak 2D/3D & `uav_ack`. |
| **Node 1 (SHM)** | `firmware/nodes/node_shm/esp32_wroom32/` | ESP32 WROOM32 (`192.168.11.11`) | Sensor struktural + GPS NMEA, pengirim UDP ke UGV port `5005` (source port `4210`). |
| **Node 2 (STABILITY)** | `firmware/nodes/node_stability/esp32_wroom32/` | ESP32 WROOM32 (`192.168.11.12`) | Sensor stabilitas lereng + GPS NMEA, pengirim UDP ke UGV port `5005` (source port `4211`). |
| **Node 3 (VICTIM)** | `firmware/nodes/node_victim/esp32_wroom32/` | ESP32 WROOM32 (`192.168.11.13`) | Sensor akustik/getaran korban + GPS NMEA, pengirim UDP ke UGV port `5005` (source port `4212`). |

## Perintah Build & Upload PlatformIO

Jalankan dari root repositori (`D:\PA-WSN-UGV-UAV`). Sebelum menjalankan upload ke port serial (misal `COM31` atau `COM35`), pastikan sesi live di SANCHAR Dashboard sudah di-**Disconnect** dan Serial Monitor lain ditutup.

```powershell
# Compile saja
pio run -d firmware/ugv/esp32s3_ugv
pio run -d firmware/uav/uav-01/esp32_wroom32
pio run -d firmware/nodes/node_shm/esp32_wroom32

# Build & upload ke perangkat
pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM31
pio run -d firmware/uav/uav-01/esp32_wroom32 -t upload --upload-port COM35
```

---

## Panduan Konfigurasi & Penggantian Baud Rate GPS UGV (NEO-6M / NEO-M8N Flight Controller)

### 1. Akar Masalah `Baud Err` / `UART Invalid` pada Modul M8N Flight Controller

Modul GPS **M8N bawaan Flight Controller** (Pixhawk, ArduPilot, PX4, BN-880, Radiolink) sering mengalami error baud rate jika firmware penerima hanya mengunci `9600` baud NMEA karena dua hal:
1. **Baud Rate Default Lebih Tinggi:** Modul M8N Flight Controller umumnya disetel pada **`38400`**, **`57600`**, atau **`115200` baud** (berbeda dari NEO-6M standar yang `9600` baud).
2. **Protokol Biner UBX-Only:** Banyak modul FC M8N mematikan output teks NMEA (`$GP...`/`$GN...`) dan hanya mengirim paket biner **u-blox UBX** (`UBX-NAV-PVT` + `UBX-NAV-DOP`).

Firmware ESP32-S3 UGV sekarang dilengkapi:
- **Auto-Baud Non-Blocking (`AUTO`)**: Memindai otomatis kandidat baud `9600 -> 38400 -> 57600 -> 115200 -> 19200 -> 4800 -> 230400` (`2,5 detik` per kandidat) dan mengunci segera setelah menerima `>= 2` kalimat NMEA valid atau `>= 1` frame UBX valid (termasuk balasan `UBX-MON-VER`).
- **Dekoder Ganda NMEA-0183 + UBX Checksum-Verified**: Mendukung NMEA standar (`$GP`, `$GN`, `$GL`, `$GA`, `$GB`) sekaligus frame biner `UBX-NAV-PVT` (`0x01 0x07`), `UBX-NAV-DOP` (`0x01 0x04`), dan `UBX-MON-VER` (`0x0A 0x04`) secara **read-only** (tidak pernah menulis atau mengubah EEPROM modul GPS sehingga aman dipasang kembali ke Flight Controller).

### 2. Pemetaan Pin ESP32-S3 UGV (UART2) vs Konektor 6-Pin FC M8N

| Pin Konektor FC M8N | Koneksi ke ESP32-S3 UGV | Catatan Penting |
| :--- | :--- | :--- |
| `VCC` (`5V`) | **`5V` (VBUS / 5V pin)** | **Wajib `5V`**, bukan `3V3`. Modul M8N FC memiliki regulator onboard; suplai `3V3` membuat tegangan LDO drop sehingga GPS hanya mengirim glitch 1 byte atau mati. |
| `TX` (GPS Out) | **`GPIO16` (`RX2`)** | Jalur silang: TX GPS masuk ke RX2 ESP32-S3. |
| `RX` (GPS In) | **`GPIO15` (`TX2`)** | Jalur silang: TX2 ESP32-S3 masuk ke RX GPS (untuk poll `UBX-MON-VER` read-only). |
| `GND` | **`GND`** | Wajib terhubung ke ground bersama ESP32-S3. |
| `SCL` / `SDA` (Kompas I2C) | *Tidak dihubungkan* | Pin magnetometer I2C tidak dipakai oleh ESP32-S3 UGV. |

### 3. Daftar Baud Rate yang Didukung

| Nilai Baud | Tipe & Penggunaan Umum |
| :--- | :--- |
| `AUTO` | **Default sistem.** Memindai `9600`, `38400`, `57600`, `115200`, `19200`, `4800`, `230400` dan menyimpan hasil kunci terakhir ke NVS (`Preferences`). |
| `4800` | Modul NMEA lama. |
| `9600` | Default pabrik u-blox NEO-6M / NEO-M8N standar NMEA. |
| `19200` | Konfigurasi menengah khusus. |
| `38400` | Baud rate umum modul M8N Flight Controller (ArduPilot / PX4 / Radiolink). |
| `57600` | Baud rate umum modul M8N Flight Controller (Pixhawk / BN-880). |
| `115200` | Baud rate tinggi untuk update rate GPS >= 5–10 Hz. |
| `230400` | Baud rate sangat tinggi (receiver generasi baru). |

### 4. Empat Cara Mengganti Baud Rate GPS di Masa Depan

#### Cara A — Otomatis (`AUTO`, Tanpa Tindakan Manual)
Pastikan mode berada pada `AUTO` (bawaan firmware). Saat byte mulai masuk di `UART2`, UGV otomatis memindai urutan kandidat baud rate (`2,5 detik`/kandidat), mengunci baud yang menghasilkan NMEA atau UBX valid, serta menyimpannya di memori NVS ESP32-S3 (`namespace: sanchar_gps`). Jika modul GPS diganti di lapangan dan sinyal terputus >= `15 detik`, UGV otomatis membuka kunci dan memindai ulang.

#### Cara B — Langsung dari SANCHAR Dashboard (Live USB maupun BLE)
1. Buka halaman **Ringkasan** pada SANCHAR Dashboard saat koneksi live UGV (`USB` atau `BLE`) sedang aktif.
2. Pada bar status perangkat keras bagian bawah kartu **Live Link Topology**, klik tombol **Atur Baud** di sebelah status `GPS · UART2 RX16/TX15`.
3. Pilih **`AUTO`** atau baud spesifik (`38400`, `57600`, `115200`, dll.), lalu klik **Terapkan Baud Rate** (atau **Scan Auto-Baud Sekarang**).
4. Perubahan berlaku seketika tanpa menghentikan perekaman sesi dan langsung tersimpan ke NVS.

#### Cara C — Perintah Serial USB (`115200` baud, `\n`) atau BLE NUS RX
Kirim perintah berikut (diakhiri baris baru `\n`) melalui Serial Monitor `COM31` (`115200 baud`) atau karakteristik BLE NUS RX:

```text
GPS_DIAG          # Tampilkan status baud aktif, mode (AUTO/MANUAL), protokol (NMEA/UBX), byte RX, raw_hex, & error
GPS_BAUD 38400    # Paksa mode MANUAL pada 38400 baud dan simpan ke NVS
GPS_BAUD 57600    # Paksa mode MANUAL pada 57600 baud dan simpan ke NVS
GPS_BAUD 115200   # Paksa mode MANUAL pada 115200 baud dan simpan ke NVS
GPS_BAUD 9600     # Kembalikan ke 9600 baud MANUAL
GPS_BAUD AUTO     # Aktifkan kembali mode Auto-Baud otomatis (tersimpan di NVS)
GPS_SCAN          # Paksa scan ulang semua kandidat baud rate sekarang juga
GPS_PINSCAN       # Pindai level elektrik (HIGH/LOW/FLOAT) & pulsa GPIO16/15 + pin cadangan; auto-swap jika TX/RX terbalik
GPS_SWAP          # Tukar manual pin RX/TX UART2 (GPIO16 <-> GPIO15) dan simpan ke NVS
GPS_RAW           # Tangkap hingga 128 B mentah (hex & ASCII) langsung dari UART2 selama 1,5 detik
GPS_INIT_UBX      # Kirim aktivasi RAM-only (EEPROM modul tidak diubah) untuk UBX-NAV-PVT/DOP & NMEA GGA/RMC/GSA
```

Contoh cepat mengirim perintah lewat PowerShell/Python ke `COM31` (pastikan Dashboard tidak sedang membuka `COM31`):

```powershell
python -c "import serial,time; s=serial.Serial('COM31',115200,timeout=1); s.write(b'GPS_BAUD 38400\n'); time.sleep(0.5); print(s.read(s.in_waiting or 512).decode(errors='replace')); s.close()"
```

#### Cara D — Mengubah Nilai Default Compile-Time (Code / `platformio.ini`)
Jika ingin menetapkan baud bawaan baru langsung saat kompilasi firmware:
- **Opsi 1 (via `firmware/ugv/esp32s3_ugv/platformio.ini`):** tambahkan flag di bawah `build_flags`:
  ```ini
  build_flags =
      -DBOARD_HAS_PSRAM
      -mfix-esp32-psram-cache-issue
      -DGPS_UART_BAUD=38400
      -DGPS_AUTO_BAUD_DEFAULT=false
  ```
- **Opsi 2 (via `firmware/ugv/esp32s3_ugv/src/main.cpp`):** ubah nilai makro `GPS_UART_BAUD` (mis. `38400UL`) dan `GPS_AUTO_BAUD_DEFAULT` (`true` atau `false`).

Setelah itu jalankan `pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM31`. Pada boot pertama pasca-flash, jika nilai compile-time berbeda dari sebelumnya, firmware otomatis menyinkronkan NVS dengan konfigurasi baru tersebut.

### 5. Checklist Diagnostik & Troubleshooting Cepat

| Kondisi di `GPS_DIAG` / Dashboard | Penyebab | Solusi |
| :--- | :--- | :--- |
| `rx_bytes` naik terus (`> 16 B`), `nmea_ok=0`, `ubx_ok=0`, status `Baud Err` | Baud rate berbeda atau modul memakai protokol yang belum terbaca di baud tersebut | Jalankan `GPS_SCAN` atau coba `GPS_BAUD 38400` / `57600` / `115200`. Pastikan firmware UGV sudah ter-flash versi terbaru (dukungan UBX + Auto-Baud). |
| `rx_bytes` mentok di `0 B` atau `1 B` (tidak bertambah) | Modul tidak menyala sempurna (`3V3` bukan `5V`), `GND` putus, atau pin `TX`/`RX` tidak menyilang | Cek kabel **VCC = `5V`**, **`GND`**, dan pastikan **`TX` modul GPS -> `GPIO16 (RX2)`** serta **`RX` modul GPS -> `GPIO15 (TX2)`**. |
| `nmea_ok > 0` atau `ubx_ok > 0`, `fix_valid=false` (`Searching Fix`) | Komunikasi UART & baud rate **sudah benar**, hanya antena belum mengunci satelit | Bawa UGV / antena GPS ke area terbuka (outdoor) selama 30–120 detik untuk *cold start fix*. |
