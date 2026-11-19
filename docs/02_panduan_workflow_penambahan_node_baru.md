# Panduan Workflow Penambahan Firmware Node Baru

Dokumen ini berisi urutan kerja PlatformIO melalui terminal untuk membuat proyek firmware node ESP32-WROOM-32 baru, melakukan build, upload/write ke board, dan menjalankan Python Serial Logger. Source code `.cpp`, `.ini`, dan `.py` untuk masing-masing node disediakan terpisah di chat ketika implementasi node tersebut dimulai.

## 1. Prasyarat arsitektur

Sebelum Node 2 dan Node 3 dijalankan bersamaan, firmware UGV harus lebih dahulu mendukung multi-node. Firmware UGV baseline saat ini masih memvalidasi `node_id=1`, IP `192.168.11.11`, dan pembacaan RSSI dengan asumsi hanya ada satu station. Jangan menganggap firmware baseline tersebut sudah siap menerima tiga node.

Hal yang perlu diselesaikan pada UGV:
- Registry `node_id`, IP, dan MAC address untuk setiap node.
- Sequence tracker, counter QoS, dan status per node.
- RSSI berdasarkan MAC address station yang benar.
- Validasi JSON sesuai schema setiap node.
- Event log station connect/disconnect.
- Serial telemetry dan Python logger yang mempertahankan payload JSON generik.

## 2. Rencana identitas jaringan

Gunakan identitas unik untuk setiap node. Nilai berikut merupakan rancangan alamat yang disarankan untuk pengujian, dan harus disamakan pada firmware UGV maupun sender.

| Node | Direktori proyek | node_id | Static IP | UDP source port |
|---|---|---:|---|---:|
| SHM | `firmware/nodes/node_shm/esp32_wroom32/` | 1 | `192.168.11.11` | 4210 |
| Stabilitas Tanah | `firmware/nodes/node_stability/esp32_wroom32/` | 2 | `192.168.11.12` | 4211 |
| Deteksi Korban | `firmware/nodes/node_victim/esp32_wroom32/` | 3 | `192.168.11.13` | 4212 |

Parameter bersama:
- SSID SoftAP UGV: `UGV_CLUSTER_01`
- IP UGV: `192.168.11.1`
- Gateway: `192.168.11.1`
- Subnet: `255.255.255.0`
- UDP destination port: `5005`
- Serial baud rate: `115200`
- Board profile generik: `esp32dev`
- Framework: Arduino

Jangan mengubah format payload JSON yang telah ditetapkan dalam dokumen spesifikasi proyek. Setiap node menggunakan `node_id` yang unik dan field `data.features`/`data.decision` sesuai schema node tersebut.

## 3. Membuat direktori proyek node

Buka PowerShell dan pindah ke root proyek:

```powershell
cd D:\PA-WSN-UGV-UAV
```

Contoh membuat proyek Node 2:

```powershell
mkdir firmware\nodes\node_stability
cd firmware\nodes\node_stability
mkdir esp32_wroom32
cd esp32_wroom32
```

Untuk Node 3, lakukan pada direktori terpisah:

```powershell
cd D:\PA-WSN-UGV-UAV\firmware\nodes
mkdir node_victim
cd node_victim
mkdir esp32_wroom32
cd esp32_wroom32
```

Setiap node harus memiliki direktori proyek PlatformIO sendiri agar konfigurasi environment dan folder `.pio` tidak bercampur.

## 4. Inisialisasi PlatformIO

Dari dalam direktori `esp32_wroom32` node yang sedang dibuat, jalankan:

```powershell
pio project init --board esp32dev --project-option="framework=arduino"
```

Periksa struktur yang dibuat. Pastikan terdapat:
- `platformio.ini`
- `src/main.cpp`
- `include/`
- `lib/`
- `test/`

Source code node akan ditempatkan pada `src/main.cpp`. File konfigurasi akan ditempatkan pada `platformio.ini`.

## 5. Menyiapkan konfigurasi dan source code

Pada tahap implementasi node, siapkan:
1. Environment name yang unik untuk node tersebut.
2. Board profile `esp32dev`.
3. Framework Arduino.
4. Monitor baud rate `115200`.
5. Dependency ArduinoJson jika payload dikirim dalam JSON.
6. Identitas `node_id`, static IP, source UDP port, dan destination UGV.
7. Field payload JSON sesuai spesifikasi teknis node.
8. Interval pengiriman yang ditentukan dalam skenario pengujian.

File `.ini` dan `.cpp` akan diberikan terpisah saat implementasi node dimulai. Jangan menyalin source code Node SHM tanpa mengubah identitas node, IP, source port, dan schema payload.

## 6. Build / compile

Dari direktori proyek node:

```powershell
pio run
```

Jika proyek memiliki beberapa environment, sebutkan environment secara eksplisit:

```powershell
pio run -e NAMA_ENVIRONMENT
```

Pastikan hasil build menunjukkan `SUCCESS` sebelum melakukan upload.

Jika gagal:
- Baca error compiler pertama yang muncul.
- Pastikan nama environment sesuai dengan `platformio.ini`.
- Pastikan dependency berhasil diunduh.
- Pastikan tipe field dan penggunaan library sesuai versi yang digunakan.

## 7. Memeriksa port serial dan upload firmware

Periksa perangkat serial:

```powershell
pio device list
```

Catat COM port yang sesuai dengan board node. Pastikan port tersebut bukan COM port UGV.

Upload/write firmware:

```powershell
pio run -e NAMA_ENVIRONMENT -t upload --upload-port COMx
```

Ganti `COMx` dengan port aktual. Tunggu hingga PlatformIO menampilkan hasil upload berhasil.

Jika upload gagal:
- Periksa kabel USB data.
- Periksa COM port.
- Tutup program Serial Monitor yang sedang menggunakan port tersebut.
- Jika board memerlukan mode bootloader manual, ikuti prosedur BOOT/EN sesuai jenis board.

## 8. Serial Monitor node

Untuk melihat log node:

```powershell
pio device monitor -p COMx -b 115200
```

Pastikan:
- Node berhasil terhubung ke SSID UGV.
- IP station sesuai rencana.
- UDP sender berhasil diinisialisasi.
- Sequence bertambah.
- Ukuran payload tidak melebihi batas receiver.
- Tidak ada pesan reconnect berulang.

Keluar dari Serial Monitor menggunakan `Ctrl+C`.

## 9. Menyiapkan Python Serial Logger

Gunakan Python environment pada root proyek:

```powershell
cd D:\PA-WSN-UGV-UAV
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install pyserial
```

Periksa COM port:

```powershell
python analysis\python_scripts\serial_telemetry_to_csv.py --list-ports
```

Untuk pencatatan sistem, Python Logger terhubung ke port serial UGV, bukan ke port serial node sender. UGV mengirimkan telemetry RX/QoS melalui USB-to-UART, sedangkan Node Serial Monitor digunakan hanya saat debugging sender.

Python logger multi-node harus:
- Membaca prefix telemetry yang dikeluarkan UGV.
- Mengurai satu JSON record per datagram.
- Menyimpan `node_id`, sequence, timestamp penerimaan, RSSI, packet size, status, dan metrik QoS.
- Menyimpan payload JSON asli tanpa membuang field node-specific.
- Menambahkan kolom fitur spesifik bila diperlukan.
- Menyimpan CSV ke `results/raw_data/<nama_sesi>/`.

Script logger multi-node akan disiapkan terpisah pada tahap implementasi UGV multi-node. Jangan menganggap script baseline SHM yang hanya memiliki kolom fitur SHM sudah cukup untuk semua schema node.

## 10. Menjalankan Python Logger

Tutup PlatformIO Serial Monitor pada COM port UGV terlebih dahulu. Satu COM port tidak dapat digunakan oleh dua aplikasi serial secara bersamaan.

Jalankan logger pada COM port UGV:

```powershell
python analysis\python_scripts\serial_telemetry_to_csv.py --port COMx --baud 115200
```

Ganti `COMx` dengan port UGV. Logger akan menampilkan keluaran serial dan menulis record telemetry ke CSV sesuai konfigurasi script.

Hentikan logging dengan `Ctrl+C`. Periksa file CSV dan pastikan jumlah record, sequence, node ID, serta raw JSON sesuai data yang dikirim.

## 11. Urutan validasi setiap node

Lakukan pengujian satu per satu sebelum pengujian simultan:
1. UGV aktif dan UDP receiver siap.
2. Hanya node yang sedang diuji terhubung ke SoftAP.
3. Verifikasi IP, node ID, dan UDP source port.
4. Verifikasi JSON diterima dan lolos validasi.
5. Verifikasi sequence dan QoS per node.
6. Jalankan Python Logger dan periksa CSV.
7. Ulangi pengiriman pada durasi tetap.
8. Simpan hasil sebelum berpindah ke node berikutnya.

Setelah setiap node berhasil diuji sendiri, lakukan pengujian dua node dan tiga node bersamaan untuk melihat pengaruh trafik simultan.

## 12. Struktur direktori akhir yang dituju

```text
PA-WSN-UGV-UAV/
├── docs/
├── firmware/
│   ├── ugv/
│   │   └── esp32s3_ugv/
│   └── nodes/
│       ├── node_shm/
│       │   └── esp32_wroom32/
│       ├── node_stability/
│       │   └── esp32_wroom32/
│       └── node_victim/
│           └── esp32_wroom32/
├── analysis/
│   └── python_scripts/
└── results/
    └── raw_data/
        ├── shm_telemetry/
        ├── stability_telemetry/
        ├── victim_telemetry/
        └── multi_node_telemetry/
```

## 13. Prinsip pengelolaan pengujian

- Gunakan satu environment PlatformIO per proyek node.
- Jangan menggunakan IP, `node_id`, atau source UDP port yang sama untuk dua node.
- Jangan mengubah schema JSON tanpa memperbarui validasi UGV dan dokumentasi.
- Catat versi firmware dan konfigurasi setiap sesi.
- Jalankan Python Logger pada UGV agar data yang disimpan merepresentasikan penerimaan sink.
- Simpan raw JSON bersama kolom analisis.
- Pastikan waktu pengujian, kondisi LOS/NLOS, jarak, dan jumlah node dicatat sebagai metadata sesi.
