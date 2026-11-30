# Firmware UGV-01 (`esp32s3_ugv`)

Firmware gateway **UGV-01** berbasis **ESP32-S3 (16 MB Flash / 8 MB OPI PSRAM)** pada sistem SANCHAR.

## Fitur & Pemetaan Pin Perangkat Keras

| Subsistem | Antarmuka / Pin ESP32-S3 | Parameter Default |
| :--- | :--- | :--- |
| **Wi-Fi SoftAP (Hop 1)** | 2,4 GHz Kanal `6` | SSID `UGV_CLUSTER_01`, IP `192.168.11.1`, UDP Port `5005` |
| **Radio SiK 433 MHz (Hop 2)** | `UART1` (`TX=GPIO17`, `RX=GPIO18`, `5V`, `GND`) | `57600` baud, NetID `80`, `64 kbps`, `ECC=1`, `S10=20`, `S15=131`, chunked TX `120 B / 65 ms` |
| **GNSS / GPS Receiver** | `UART2` (`RX=GPIO16`, `TX=GPIO15`, **`5V`**, `GND`) | **Auto-Baud (`4800–230400`)**, NMEA-0183 + **UBX (`UBX-NAV-PVT` / `UBX-NAV-DOP`)**, tersimpan di NVS |
| **MicroSD Logger** | `SPI2` (`CS=GPIO10`, `SCK=GPIO12`, `MOSI=GPIO11`, `MISO=GPIO13`) | `FULL_LOG` via task FreeRTOS terpisah |
| **BLE 5.0 Telemetry** | GATT Nordic UART Service (`NUS`) | Nama perangkat `SANCHAR-UGV-01` (`32 KiB` StreamBuffer, maks `4.096 B`/baris) |

## Ringkasan Pengaturan Baud Rate GPS (`UART2`)

Firmware ini mendukung modul GPS standar NMEA (NEO-6M / NEO-M8N) maupun modul GPS **M8N bawaan Flight Controller** (yang sering memakai `38400`/`57600`/`115200` baud dan/atau protokol biner `UBX-NAV-PVT`) secara **read-only** tanpa memodifikasi EEPROM modul GPS.

### Perintah Cepat via USB Serial (`115200` baud, `\n`), BLE NUS, atau Dashboard Live

- `GPS_DIAG` — Cek baud rate aktif, mode (`AUTO`/`MANUAL`), protokol terdeteksi (`NMEA`/`UBX`/`NMEA+UBX`), jumlah byte RX, `raw_hex`, dan error checksum.
- `GPS_BAUD AUTO` — Aktifkan pemindaian baud otomatis (`9600, 38400, 57600, 115200, 19200, 4800, 230400`) dan simpan ke NVS.
- `GPS_BAUD <rate>` — Setel baud manual ke salah satu nilai `4800`, `9600`, `19200`, `38400`, `57600`, `115200`, `230400` dan simpan ke NVS.
- `GPS_SCAN` — Paksa pemindaian ulang seluruh kandidat baud rate saat itu juga.
- `GPS_PINSCAN` — Pindai kondisi elektrik (`HIGH`/`LOW`/`FLOAT`) dan pulsa pada `GPIO16`/`GPIO15` serta pin cadangan; otomatis menukar RX/TX jika sinyal aktif ada di `GPIO15`.
- `GPS_SWAP` / `GPS_RAW` / `GPS_INIT_UBX` — Tukar pin RX/TX (`GPIO16<->GPIO15`), dump hex mentah UART2, atau kirim aktivasi RAM-only `UBX-NAV-PVT/DOP` + NMEA tanpa menulis EEPROM GPS.

### Mengubah Default Baud Rate saat Compile (Opsional)

Tambahkan flag berikut pada `build_flags` di [platformio.ini](platformio.ini) sebelum build & upload:

```ini
-DGPS_UART_BAUD=38400
-DGPS_AUTO_BAUD_DEFAULT=false
```

## Build & Flashing

```powershell
# Compile
pio run -d firmware/ugv/esp32s3_ugv

# Upload ke COM31 (tutup koneksi dashboard/serial monitor terlebih dahulu)
pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM31
```

Lihat panduan lengkap wiring, skrip perintah serial, dan troubleshooting di [../../README.md](../../README.md).
