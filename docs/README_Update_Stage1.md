# UGV Stage 1 Update

**Tanggal:** 9 November 2026  
**Ruang lingkup:** Python Logger, QoS cross-check, Latest-State Buffer, dan Wi-Fi Zone Monitor.

## 1. Batasan perubahan

Tahap ini hanya memperbarui tiga file pada sisi UGV dan komputer logging:

- `firmware/ugv/esp32s3_ugv/src/main.cpp`
- `firmware/ugv/esp32s3_ugv/platformio.ini`
- `analysis/python_scripts/multi_node_telemetry_logger.py`

`platformio.ini` dipertahankan sama persis dengan file yang diberikan. Firmware Node 1 (SHM), Node 2 (STABILITY), dan Node 3 (VICTIM) **tidak diubah**. Tidak ada perubahan protokol UDP/payload node yang diminta pada tahap ini.

## 2. Perubahan Python Logger

Logger mempertahankan kemampuan yang sudah ada:

- Auto-detection COM port.
- Pemilihan port manual melalui `--port`.
- Opsi `--scan-existing`.
- Opsi durasi `--duration`, dihitung sejak JSON UGV pertama yang valid.
- Record JSON pertama yang ditemukan saat probing tetap disimpan sebagai record pertama.
- Pemisahan output ke direktori sesi.

File output:

| File | Isi |
|---|---|
| `telemetry.csv` | Telemetry UDP, fitur, decision, QoS firmware, dan QoS hasil perhitungan ulang Python |
| `system_events.csv` | `UGV_READY`, status MicroSD, perubahan state node, transisi zona, dan record sistem lainnya |
| `zone_monitoring.csv` | Sampel Wi-Fi zone setiap polling, mask koneksi, mask usable, RSSI, EMA RSSI, link state, dan data state |
| `delivery_status.csv` | Dipertahankan untuk tahapan delivery/ACK berikutnya |
| `qos_summary.csv` | Ringkasan QoS per pasangan `node_id` dan `boot_id` |
| `cluster_snapshots.jsonl` | Snapshot lengkap latest-state dari UGV |
| `serial_raw.jsonl` | Seluruh baris serial yang diterima selama probing port dan sesi logging, termasuk baris debug |

`serial_raw.jsonl` menyimpan satu objek JSON per baris dengan `timestamp_local`, `phase` (`PROBE` atau `LOGGING`), dan isi baris serial. File ini berguna untuk audit ketika sebuah baris tidak cocok dengan prefix `TELEMETRY_JSON:` atau `SYSTEM_JSON:`.

### 2.1 Perhitungan ulang QoS di Python

Python menghitung ulang QoS per sesi node berdasarkan pasangan `node_id` dan `boot_id`. Perhitungan menggunakan semantik sequence tracker UGV saat ini.

UGV memvalidasi kontrak payload saat ini, yaitu `tx_ok == seq`. Jendela pengukuran dimulai pada sequence valid pertama yang diamati UGV untuk sesi node tersebut:

\[
N_{expected}=seq_{highest}-seq_{first}+1
\]

\[
PDR=\frac{N_{unique\ received}}{N_{expected}}\times100\%
\]

\[
PLR=100\%-PDR
\]

Konsekuensinya, paket yang dikirim sebelum sequence valid pertama yang diterima UGV tidak masuk ke jendela pengukuran. Ini adalah **PDR pada jendela observasi UGV**, bukan rasio kumulatif seluruh paket sejak node pertama kali boot.

`OUTSIDE_WINDOW` tidak dihitung sebagai paket unik karena bitmap UGV tidak dapat membuktikan apakah paket lama tersebut merupakan paket baru yang terlambat atau duplikat.

Goodput dihitung dari total byte payload UDP unik dibagi waktu sejak paket unik pertama diterima. IAT dihitung sebagai selang kedatangan antar-paket unik. `iat_jitter_ms` adalah nilai absolut selisih dua IAT berurutan, sehingga merupakan variasi inter-arrival, bukan one-way packet-delay variation RFC 3393. OWD tetap kosong sampai sinkronisasi UTC diimplementasikan dan divalidasi.

Kolom penting di `telemetry.csv`:

- `logger_pdr_pct`, `logger_plr_pct`
- `logger_goodput_bps`
- `logger_iat_ms`, `logger_iat_jitter_ms`
- `qos_firmware_delta_pct`, `qos_plr_delta_pct`
- `qos_unique_rx_delta`, `qos_expected_window_delta`
- `tx_counter_consistent`
- `qos_validation_status`

Status validasi:

| Status | Arti |
|---|---|
| `MATCH` | QoS Python dan firmware cocok dalam toleransi 0,5 percentage point serta counter/window cocok |
| `REVIEW_DIFFERENCE` | Terdapat selisih perhitungan QoS |
| `TX_COUNTER_INCONSISTENT` | `tx_ok`, `seq`, `tx_attempt`, dan `tx_fail` tidak sesuai kontrak payload UGV saat ini |
| `FIRMWARE_QOS_MISSING` | Field QoS/counter yang diperlukan tidak tersedia |
| `INVALID_OR_UNSUPPORTED_PACKET` | Record bukan status paket sequence yang dapat dievaluasi |
| `NOT_EVALUATED` | Identitas sesi atau sequence tidak memadai |

Perhitungan ulang Python merupakan cross-check terhadap algoritma UGV, tetapi klasifikasi `OUTSIDE_WINDOW` tetap mengikuti status yang dilaporkan UGV. Ini bukan pengukuran independen dari sisi node.

## 3. Latest-State Buffer pada UGV

UGV menyimpan satu cache RAM untuk setiap node:

- Node 1: SHM
- Node 2: STABILITY
- Node 3: VICTIM

Cache hanya diperbarui oleh paket valid dengan sequence tertinggi yang baru. Paket duplikat dan paket out-of-order yang lebih lama tetap dicatat untuk QoS, tetapi tidak mengganti payload terbaru.

Informasi yang dipertahankan:

- `boot_id`
- `latest_seq`
- `state_version`
- waktu penerimaan terakhir (`lastRxUptimeMs`)
- payload JSON lengkap terakhir
- decision label dan score terakhir

### 3.1 Data state dan link state

Keduanya sengaja dipisahkan.

| Field | Nilai | Makna |
|---|---|---|
| `link_state` | `CONNECTED` | Node terdaftar pada station list SoftAP dan terpetakan ke IP yang dikonfigurasi |
| `link_state` | `DISCONNECTED` | Node tidak ditemukan pada station list |
| `link_state` | `UNKNOWN` | Polling station list gagal |
| `data_state` | `UNAVAILABLE` | UGV belum pernah menerima telemetry valid dari node tersebut sejak UGV boot |
| `data_state` | `AVAILABLE` | Cache diperbarui kurang dari 3000 ms yang lalu |
| `data_state` | `STALE` | Tidak ada sequence baru yang valid selama sekurang-kurangnya 3000 ms |

Ketika node terputus atau menjadi `STALE`, payload terakhir **tidak dihapus**. Ketika node kembali dan mengirim sequence baru, cache diperbarui.

Latest-State Buffer berada di RAM. Cache tidak dipulihkan setelah UGV reboot. Riwayat telemetry dan system event tetap tersimpan di MicroSD.

### 3.2 Cluster snapshot

UGV mengeluarkan `SYSTEM_JSON` dengan `record_type: cluster_snapshot` ketika:

- zona berubah dan transisi telah terkonfirmasi;
- sebuah node pertama kali memiliki data `AVAILABLE`;
- sebuah node berubah menjadi `STALE`;
- sebuah node kembali memiliki data `AVAILABLE` setelah stale.

Snapshot berisi state ketiga node dan `payload_json` terakhir masing-masing. Snapshot dikirim ke serial dan masuk antrean MicroSD. Python menyimpannya sebagai `cluster_snapshots.jsonl`.

Snapshot merupakan bukti bahwa cache dapat dipertahankan dan dikemas. Pengiriman ke UAV dan ACK UAV belum termasuk tahap ini.

## 4. Wi-Fi Zone Monitor

UGV melakukan polling station list SoftAP setiap **1000 ms**. Pemetaan node menggunakan IP statis yang sudah dikonfigurasi pada UGV.

Parameter awal:

| Parameter | Nilai |
|---|---:|
| Polling interval | 1000 ms |
| Data stale timeout | 3000 ms |
| Zone debounce | 2 polling berturut-turut |
| RSSI EMA alpha | 0,25 |
| Ambang awal `usable_mask` | EMA RSSI ≥ -80 dBm |

### 4.1 Mask dan zone ID

Bitmask menggunakan:

- bit 0 / nilai 1: Node 1
- bit 1 / nilai 2: Node 2
- bit 2 / nilai 4: Node 3

`connected_mask` menunjukkan node yang terasosiasi pada SoftAP. `raw_zone_id` adalah mask hasil polling saat itu. `zone_id` adalah `connected_mask` yang sudah melewati debounce dua polling berturut-turut.

| `zone_id` | `zone_label` | Makna |
|---:|---|---|
| 0 | `NO_NODE` | Tidak ada node terasosiasi |
| 1 | `NODE1_ONLY` | Node 1 |
| 2 | `NODE2_ONLY` | Node 2 |
| 3 | `NODE1_NODE2` | Node 1 dan 2 |
| 4 | `NODE3_ONLY` | Node 3 |
| 5 | `NODE1_NODE3` | Node 1 dan 3 |
| 6 | `NODE2_NODE3` | Node 2 dan 3 |
| 7 | `ALL_NODES` | Ketiga node |

`usable_mask` merupakan indikator tambahan: node harus terasosiasi, memiliki RSSI EMA minimal -80 dBm, dan data state `AVAILABLE`. `usable_mask` bukan dasar `zone_id`; zone ID tetap menggambarkan asosiasi Wi-Fi.

RSSI adalah indikator kasar kekuatan sinyal pada sisi Access Point. Zone monitoring ini **bukan** estimasi koordinat, trilaterasi, atau indoor positioning. Multipath, dinding, orientasi antena, dan interferensi dapat memengaruhi RSSI. Ambang -80 dBm dan timeout 3000 ms harus divalidasi pada gedung pengujian.

Setiap `wifi_status` dikirim ke serial dan MicroSD sekali per polling. System log dirotasi pada sekitar 5 MiB per file: file pertama `system.jsonl`, kemudian `system_0002.jsonl`, dan seterusnya. File telemetry tetap menggunakan rotasi 5 MiB yang sudah ada.

## 5. MicroSD dan kompatibilitas

Pin SPI tetap sesuai rangkaian:

| Sinyal | GPIO ESP32-S3 |
|---|---:|
| CS | 10 |
| SCK | 12 |
| MISO | 13 |
| MOSI | 11 |
| VCC | 5V |
| GND | GND |

Mode penyimpanan tetap `FULL_LOG`. Telemetry, system event, Wi-Fi status, dan cluster snapshot masuk antrean writer MicroSD. Ukuran maksimum record antrean dinaikkan menjadi 4096 byte untuk menampung snapshot cluster. Buffer antrean di fungsi producer menggunakan static storage untuk menghindari alokasi lokal 4 KiB pada stack loop task.

Tidak ada library tambahan pada `platformio.ini`. File tersebut dipertahankan sama dengan konfigurasi yang diberikan.

## 6. Build dan upload

Jalankan dari direktori proyek UGV:

```powershell
pio run -e ugv_esp32s3_n16r8
```

Jika build berhasil tanpa error:

```powershell
pio run -e ugv_esp32s3_n16r8 -t upload
```

Tutup PlatformIO Serial Monitor sebelum menjalankan Python Logger karena satu COM port hanya dapat digunakan satu proses pada satu waktu.

**Catatan validasi:** pemeriksaan statis dan syntax Python dapat dilakukan pada paket ini, tetapi build dengan toolchain ESP32-S3 harus dijalankan pada lingkungan PlatformIO proyek Anda. Jangan upload apabila PlatformIO melaporkan compile error.

## 7. Menjalankan Python Logger

Menunggu COM port baru:

```powershell
python .\multi_node_telemetry_logger.py
```

Menunggu COM port baru dan logging selama 600 detik:

```powershell
python .\multi_node_telemetry_logger.py --duration 600
```

Memilih COM port secara manual:

```powershell
python .\multi_node_telemetry_logger.py --port COM31 --duration 600
```

Jika UGV sudah terhubung sebelum logger dijalankan:

```powershell
python .\multi_node_telemetry_logger.py --scan-existing --duration 600
```

Jika `pyserial` belum tersedia:

```powershell
python -m pip install pyserial
```

## 8. Urutan validasi perangkat keras

1. Build firmware UGV. Jangan upload jika ada compile error.
2. Upload hanya firmware UGV. Jangan update firmware ketiga node.
3. Jalankan Python Logger sebelum menghubungkan/reset UGV jika menggunakan auto-detection port baru.
4. Pastikan record pertama `SYSTEM_JSON` dengan `status: UGV_READY` masuk ke `system_events.csv`.
5. Pastikan `sd_ready=true`, `sd_queue_dropped=0`, dan `sd_write_errors=0`.
6. Hubungkan Node 1 saja. Setelah dua polling stabil, harapkan `connected_mask=1` dan `zone_id=1`. Setelah telemetry valid diterima, Node 1 menjadi `AVAILABLE`.
7. Hubungkan Node 1 dan Node 2. Harapkan `raw_zone_id=3`, lalu `zone_id=3` setelah debounce.
8. Pindah ke area Node 2 dan Node 3 sehingga Node 1 terputus. Harapkan `raw_zone_id=6`, lalu `zone_id=6`.
9. Tunggu sekurang-kurangnya 3 detik sejak sequence tertinggi terakhir Node 1. Pastikan Node 1 berubah menjadi `STALE`, `has_data=true`, dan snapshot masih memuat payload terakhir Node 1.
10. Kembali ke area Node 1. Setelah asosiasi stabil, pastikan `zone_id=1`; setelah sequence baru diterima, Node 1 kembali `AVAILABLE`.
11. Periksa `telemetry.csv`. Record valid normal seharusnya umumnya menunjukkan `qos_validation_status=MATCH`.
12. Periksa `qos_summary.csv`, `zone_monitoring.csv`, `system_events.csv`, `cluster_snapshots.jsonl`, dan `serial_raw.jsonl`.
13. Periksa file MicroSD. Pastikan terdapat telemetry JSONL, system log, `wifi_status`, `zone_transition`, `node_state_transition`, dan `cluster_snapshot`.

## 9. Batasan tahap ini

- Firmware ketiga node tidak diubah.
- Belum ada transmisi UGV ke UAV atau mekanisme ACK UAV.
- Belum ada big-event filtering/deduplication untuk pengiriman UAV.
- Belum ada sinkronisasi UTC dan perhitungan OWD.
- Latest-State Buffer hanya berada di RAM dan tidak dipulihkan setelah UGV reboot.
- `zone_id` adalah klasifikasi asosiasi Wi-Fi, bukan koordinat UGV.
- Threshold -80 dBm dan stale timeout 3000 ms adalah nilai awal yang harus diuji terhadap interval telemetry dan kondisi ruangan aktual.
- Kesesuaian counter `tx_attempt`, `tx_ok`, `tx_fail`, dan `seq` masih mengikuti kontrak yang sudah ditegakkan firmware UGV. Audit final perilaku counter memerlukan source firmware node, yang sengaja belum diubah pada tahap ini.
