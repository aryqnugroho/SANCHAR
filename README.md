# SANCHAR

SANCHAR adalah prototipe komunikasi dan pemantauan telemetri untuk jaringan sensor nirkabel (WSN), kendaraan darat tak berawak (UGV), dan wahana udara tak berawak (UAV). Repositori ini memuat firmware ESP32, logger serial Python, dan dashboard lokal untuk memantau kualitas komunikasi serta meninjau sesi pengujian.

## Alur telemetri

```text
Node SHM, STABILITY, VICTIM
    → Wi-Fi UDP → UGV ESP32-S3 → radio SiK 433 MHz → UAV-01
                        │                               │
                        └────── USB serial ke PC ───────┘
```

- **Node sensor** mengirim telemetri dengan identitas node, identitas boot, dan nomor urut paket.
- **UGV** menerima paket UDP, menghitung kualitas tautan per node, menyimpan telemetri ke MicroSD, dan mengirim status terbaru serta heartbeat melalui SiK.
- **UAV-01** menerima frame SiK, memeriksa CRC-32, dan mengeluarkan status tautan serta telemetri melalui USB serial. Firmware tahap ini beroperasi sebagai penerima.
- **Dashboard SANCHAR** membaca serial UGV atau UAV, mengimpor arsip, dan menyajikan status node, zona cakupan, serta metrik QoS untuk kedua hop. Dashboard menggunakan server HTTP Python dan SQLite lokal.

## Struktur repositori

| Folder | Isi |
| --- | --- |
| [firmware/nodes](firmware/nodes/) | Proyek PlatformIO untuk node SHM, STABILITY, dan VICTIM |
| [firmware/ugv](firmware/ugv/) | Penerima UDP, pencatatan MicroSD, dan pengirim SiK |
| [firmware/uav](firmware/uav/) | Firmware UAV-01 untuk menerima telemetri SiK |
| [dashboard](dashboard/) | Antarmuka web, backend Python, dan pengujian |
| [analysis/python_scripts](analysis/python_scripts/) | Logger serial UGV dan pemeriksaan silang QoS |
| [docs](docs/) | Pedoman pengembangan, konfigurasi perangkat, dan prosedur pengujian |

## Menjalankan dashboard

Dari root repositori, gunakan Python 3.11 atau lebih baru.

```powershell
python -m pip install -r dashboard/backend/requirements.txt
python dashboard/run_dashboard.py
```

Buka `http://127.0.0.1:8765`. Pilih **Live Monitoring** untuk membaca UGV atau UAV, atau impor arsip untuk meninjau pengujian sebelumnya. Satu port COM hanya dapat dipakai oleh satu aplikasi pada satu waktu. Tutup serial monitor atau logger sebelum membuka port yang sama dari dashboard.

Dari dalam folder `dashboard/`, perintahnya adalah `python run_dashboard.py`. Rilis saat ini menggunakan optimasi Python dan dapat dijalankan tanpa toolchain Rust. Rancangan ekstensi Rust opsional memakai launcher Python yang sama. [Panduan menjalankan dashboard](dashboard/README.md#2-cara-menjalankan-website)

## Build firmware dan ambil data

Pasang PlatformIO Core, lalu jalankan perintah berikut dari root repositori.

```powershell
pio run -d firmware/nodes/node_shm/esp32_wroom32
pio run -d firmware/nodes/node_stability/esp32_wroom32
pio run -d firmware/nodes/node_victim/esp32_wroom32
pio run -d firmware/ugv/esp32s3_ugv
pio run -d firmware/uav/uav-01/esp32_wroom32
```

Sebelum flash, isi sandi Wi-Fi lokal yang sama pada `AP_PASSWORD` di firmware UGV dan `WIFI_PASSWORD` di tiap firmware node. Jaga nilai aktual tetap di perangkat pengembangan. Perintah berikut mengambil telemetri serial dari UGV selama sepuluh menit.

```powershell
python -m pip install pyserial
python analysis/python_scripts/multi_node_telemetry_logger.py --port COM5 --duration 600
```

Ganti `COM5` dengan port UGV. Logger menyimpan sesi CSV dan JSONL di `results/raw_data/multi_node_telemetry/`. Data rekaman, basis data dashboard, dan keluaran build berada di lingkungan lokal.

## Pengujian dashboard

Jalankan `npm --prefix dashboard/frontend run check` untuk memeriksa sintaks frontend dan `python -m unittest discover -s dashboard/backend/tests` untuk menguji backend. Tiga metode uji impor dan analisis memerlukan arsip sesi asli di `results/raw_data/multi_node_telemetry/`. Arsip tersebut disimpan secara lokal dan perlu tersedia untuk menjalankan seluruh suite.

## Dokumentasi teknis

- [Pedoman arsitektur WSN–UGV–UAV–Server](docs/Pedoman_Pengembangan_Sistem_WSN_UGV_UAV_Server_v1.2.md)
- [Stage 1 · Logger, QoS, latest-state buffer, dan zona Wi-Fi](docs/README_Update_Stage1.md)
- [Stage 2 · Link SiK dan penerima UAV-01](docs/README_Update_Stage2_SiK_UAV.md)
- [Panduan dashboard dan pengujian](dashboard/README.md)
