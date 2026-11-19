# Pedoman Pengembangan Sistem Komunikasi WSN--UGV--UAV--Server

## Firmware, Protokol Telemetry, Python Logger, dan Rencana GNSS

**Versi:** 1.2\
**Tanggal revisi:** 4 November 2026\
**Status:** Engineering reference / living document\
**Ruang lingkup:** Node SHM, Node Stability, Node Victim, UGV ESP32-S3,
UAV Raspberry Pi, Python Telemetry Logger, dan integrasi GNSS pada tahap
mendatang.

------------------------------------------------------------------------

# 1. Tujuan dan aturan penggunaan dokumen

Dokumen ini menjadi konteks teknis utama untuk melanjutkan proyek pada
percakapan baru. Dokumen ini menetapkan arsitektur yang telah dipilih,
baseline yang telah diuji, aturan perubahan kode, rencana pengembangan,
dan ide pengembangan GNSS.

**Dokumen ini bukan pengganti source code aktual.** Sebelum menulis atau
mengubah kode, periksa file terbaru yang dilampirkan. Jangan menebak
implementasi berdasarkan ringkasan ini jika source code tersedia.

Informasi dalam dokumen dibedakan menjadi:

-   **Terverifikasi:** telah dibuktikan melalui build, Serial Monitor,
    CSV, atau pengujian perangkat yang dilaporkan.
-   **Keputusan desain:** rancangan yang telah disepakati, tetapi belum
    tentu diimplementasikan.
-   **Rencana:** pekerjaan yang belum dilakukan.
-   **Future enhancement:** ide pengembangan jangka lanjut yang menunggu
    kebutuhan, perangkat keras, atau pengujian.
-   **Perlu verifikasi:** informasi yang belum cukup didukung oleh
    source code atau hasil pengujian.

## 1.1 Prinsip wajib pengembangan

1.  **Preserve working implementation.** Jangan menghapus atau menulis
    ulang fungsi yang sudah berhasil tanpa alasan teknis dan persetujuan
    yang jelas.
2.  **Incremental development.** Ubah sistem secara bertahap. Satu tahap
    memiliki tujuan, perubahan, dan kriteria lulus yang jelas.
3.  **Evidence-based engineering.** Jangan menyebut fitur berhasil hanya
    karena kode telah ditulis atau berhasil di-build. Build sukses tidak
    membuktikan runtime berhasil.
4.  **No invented implementation.** Jangan mengarang nama fungsi,
    variabel, field JSON, pin, library, versi dependency, alamat, atau
    parameter.
5.  **Cross-component compatibility.** Perubahan payload atau serial
    output harus mempertimbangkan sender, UGV receiver, UAV gateway,
    Python Logger, dan server sesuai ruang lingkup perubahan.
6.  **Traceable changes.** Setiap perubahan harus menjelaskan apa yang
    dipertahankan, ditambahkan, diubah, dampak lintas komponen, dan cara
    pengujiannya.
7.  **Preserve baseline artifacts.** Jangan menimpa atau menghapus
    firmware, CSV, atau laporan hasil baseline.
8.  **No premature feature expansion.** Jangan memasukkan GNSS ke
    firmware aktif sebelum modul tersedia dan Tahap protokol dasar
    selesai, kecuali ada keputusan baru yang eksplisit.

------------------------------------------------------------------------

# 2. Arsitektur sistem

## 2.1 Arsitektur logis

``` text
Node SHM --------\
Node Stability ---+---- Wi-Fi SoftAP / UDP ----> UGV ESP32-S3
Node Victim ------/                                |
                                                   |
                                      Link komunikasi UGV–UAV
                                                   |
                                                   v
                                           UAV Raspberry Pi
                                                   |
                                           Link ke server
                                                   |
                                                   v
                                                 Server
```

Peran perangkat:

  -----------------------------------------------------------------------
  Komponen                Platform                Tanggung jawab
  ----------------------- ----------------------- -----------------------
  Node SHM                ESP32 Dev Module        Mengirim telemetry SHM

  Node Stability          ESP32 Dev Module        Mengirim telemetry
                                                  stability

  Node Victim             ESP32 Dev Module        Mengirim telemetry
                                                  victim

  UGV                     ESP32-S3                SoftAP, UDP receiver,
                                                  identifikasi node, QoS,
                                                  buffering/forwarding

  UAV                     Raspberry Pi            Gateway UGV--server,
                                                  metadata waktu UTC,
                                                  forwarding

  Python Logger           Komputer melalui serial Logging dan analisis
                          UGV                     telemetry pengujian

  Server                  Sistem penerima data    Ingest, penyimpanan,
                                                  dan timestamp
                                                  penerimaan server
  -----------------------------------------------------------------------

ESP32 pada setiap node menjadi communication controller. Pemrosesan
sensor/edge computing dapat berada pada perangkat lain sesuai rancangan
sistem, tetapi pengiriman telemetry melalui ESP32 tetap menjadi tanggung
jawab node.

## 2.2 Parameter jaringan baseline

  Parameter                      Nilai baseline
  ------------------------------ ------------------
  Mode Wi-Fi UGV                 SoftAP
  SSID baseline                  `UGV_CLUSTER_01`
  IP UGV                         `192.168.11.1`
  Subnet                         `255.255.255.0`
  UDP receiver UGV               `5005`
  Interval pengiriman baseline   `1000 ms`
  Baud rate Serial               `115200`

## 2.3 Identitas node dan alamat

  Node          `node_id` Static IP           UDP source port
  ----------- ----------- ----------------- -----------------
  SHM                   1 `192.168.11.11`                4210
  Stability             2 `192.168.11.12`                4211
  Victim                3 `192.168.11.13`                4212

Destination seluruh node: `192.168.11.1:5005`.

Parameter tersebut adalah konfigurasi yang telah digunakan dalam
pengujian. Jangan mengubahnya tanpa kebutuhan yang jelas dan pengujian
regresi.

------------------------------------------------------------------------

# 3. Status baseline yang telah dicapai

## 3.1 Komunikasi UGV--SHM

Pengujian awal UGV dengan Node SHM dilaporkan berhasil. Fungsi yang
telah diuji:

-   UGV menjalankan SoftAP.
-   UGV membuka UDP receiver pada port 5005.
-   Node SHM terhubung sebagai Wi-Fi Station.
-   Node memperoleh IP `192.168.11.11`.
-   Node mengirim JSON dummy secara periodik.
-   UGV menerima dan mem-parsing JSON.
-   Features dan decision ditampilkan pada Serial Monitor.
-   Sequence bertambah.
-   RSSI station dibaca dari sisi UGV.
-   PDR, PLR, goodput, dan IAT ditampilkan.
-   Python Logger menyimpan CSV dan raw JSON.

Pengujian jarak sebelumnya melaporkan koneksi terputus pada kisaran 100
meter dalam kondisi NLOS tertutup tembok. Angka tersebut hanya observasi
pada konfigurasi dan lingkungan pengujian itu, bukan spesifikasi
jangkauan universal.

## 3.2 Integrasi multi-node

Ketiga node telah berhasil diuji secara individual dan simultan:

-   SHM: Node ID 1, IP `.11`, source port 4210.
-   Stability: Node ID 2, IP `.12`, source port 4211.
-   Victim: Node ID 3, IP `.13`, source port 4212.
-   Ketiganya terhubung ke SoftAP UGV.
-   UGV menerima payload ketiga node melalui UDP port 5005.
-   Station connect/disconnect event ditampilkan.
-   Python Logger menyimpan telemetry multi-node ke CSV.

## 3.3 Baseline indoor 300 detik

Artefak historis yang disebutkan dalam diskusi:

-   CSV: `multi_node_telemetry_20261104_205450.csv`
-   Laporan: `Laporan_Pengujian_Multi_Node_300_Detik.md`

Catatan interpretasi: - Logger mulai merekam setelah UGV dan node
berjalan beberapa waktu, sehingga CSV tidak mencakup seluruh awal
sesi. - Analisis sebelumnya menemukan record `ACCEPTED` dan
`DUPLICATE`. - Tidak ditemukan invalid packet pada record yang
dianalisis. - Terdapat sequence gap. - Ada indikasi konflik sequence SHM
dengan riwayat tracker UGV sebelum logger mulai merekam. - Nilai PDR
dari sequence dalam jendela CSV tidak otomatis sama dengan PDR kumulatif
UGV. - Sesi indoor 300 detik merupakan baseline awal, bukan bukti
reliabilitas untuk semua jarak, kondisi NLOS, atau durasi operasi.

Pertahankan CSV dan laporan baseline. Jangan menimpa hasil tersebut
setelah firmware diperbarui.

------------------------------------------------------------------------

# 4. Kontrak payload dan metadata saat ini

## 4.1 Struktur payload dasar

Payload menggunakan JSON. Struktur konseptual yang telah digunakan:

``` json
{
  "v": 1,
  "node_id": 1,
  "seq": 1,
  "tx_ts_utc_ms": 0,
  "data": {
    "features": {},
    "decision": {}
  }
}
```

  -----------------------------------------------------------------------
  Field                               Makna
  ----------------------------------- -----------------------------------
  `v`                                 Versi schema/protokol

  `node_id`                           Identitas node

  `seq`                               Sequence paket

  `tx_ts_utc_ms`                      Timestamp UTC pengiriman; pada
                                      baseline masih placeholder `0`

  `data.features`                     Fitur hasil pengolahan node

  `data.decision`                     Hasil keputusan/inferensi node
  -----------------------------------------------------------------------

Jangan mengubah nama atau tipe field yang sudah dipakai tanpa
memperbarui UGV dan Python Logger secara terencana.

## 4.2 Field fitur yang dikenal logger

  -----------------------------------------------------------------------
  Node                                Field yang dikenal
  ----------------------------------- -----------------------------------
  SHM                                 `strain_ue`, `pressure_kpa`,
                                      `accel_rms_x_m_s2`,
                                      `accel_rms_y_m_s2`,
                                      `accel_rms_z_m_s2`

  Stability                           `rainfall_mm_h`, `slope_deg`,
                                      `soil_moisture_pct`

  Victim                              `acoustic_rms`,
                                      `acoustic_centroid_hz`,
                                      `vibration_rms`,
                                      `vibration_dominant_hz`
  -----------------------------------------------------------------------

Daftar ini harus diverifikasi kembali dengan payload aktual dari source
code. Jangan menganggap semua field telah aktif atau satuannya final
tanpa pemeriksaan.

Decision: - SHM/Stability pernah menggunakan key `class` pada rancangan
payload. - Victim menggunakan key `event_class`. - Periksa kode aktual
sebelum mengubah key tersebut.

## 4.3 UDP dan arti keberhasilan TX

-   Protokol telemetry internal: UDP.
-   Tujuan node: `192.168.11.1:5005`.
-   Setiap node menggunakan source port berbeda.
-   `udp.endPacket() == 1` menunjukkan datagram berhasil diserahkan ke
    mekanisme jaringan lokal, bukan bukti bahwa UGV telah menerima
    paket.
-   Sequence gap menunjukkan paket yang tidak terlihat pada receiver
    dalam konteks tracker tertentu. Interpretasi harus mempertimbangkan
    restart, awal sesi, dan cakupan logging.

------------------------------------------------------------------------

# 5. Arsitektur waktu yang telah diputuskan

## 5.1 Keputusan utama

UTC **tidak diwajibkan** pada node WSN dan UGV untuk komunikasi internal
cluster.

Gunakan monotonic clock untuk pengukuran interval dan durasi pada domain
perangkat masing-masing.

UTC digunakan pada UAV Raspberry Pi ketika data diterima dan diteruskan
menuju server, jika sumber UTC UAV telah diverifikasi. Server membuat
timestamp penerimaannya sendiri.

  Perangkat                   Referensi waktu   UTC wajib?
  --------------------------- ----------------- ---------------------------------
  Node SHM/Stability/Victim   Monotonic clock   Tidak
  UGV ESP32-S3                Monotonic clock   Tidak untuk komunikasi internal
  UAV Raspberry Pi            UTC + monotonic   Untuk timestamp UTC yang valid
  Server                      UTC server        Untuk timestamp ingest

## 5.2 Monotonic clock node

Monotonic time dapat digunakan untuk: - Interval pengiriman lokal. -
Diagnostik waktu operasi. - Durasi sejak boot.

Field opsional yang dapat dipertimbangkan: - `tx_uptime_ms`: waktu
monotonic node ketika datagram dibuat/dikirim.

Nilai ini hanya berlaku dalam domain clock node tersebut. Jangan
mengurangkannya dengan waktu monotonic UGV atau UAV.

## 5.3 Monotonic clock UGV

UGV menggunakan monotonic clock untuk: - `ugv_rx_uptime_ms`: waktu UGV
menerima datagram. - `ugv_forward_uptime_ms`: waktu UGV menyerahkan data
ke mekanisme/link forwarding menuju UAV. - IAT, waktu pemrosesan,
antrean, dan durasi lokal.

Contoh waktu pemrosesan lokal:

`ugv_forward_uptime_ms - ugv_rx_uptime_ms`

Kedua timestamp harus berasal dari clock monotonic UGV yang sama.

UGV tidak perlu UTC hanya untuk menerima dan meneruskan telemetry ke
UAV.

## 5.4 UTC UAV dan server

Field yang dapat dirancang pada tahap integrasi UAV:

-   `uav_rx_utc_ms`: UTC ketika UAV menerima data dari UGV.
-   `uav_forward_utc_ms`: UTC ketika UAV meneruskan data ke server.
-   `time_source`: sumber waktu, misalnya `GNSS`, `RTC`, atau `NTP`.
-   `time_valid`: apakah UTC telah diverifikasi.
-   `time_uncertainty_ms`: estimasi ketidakpastian jika tersedia dan
    dapat dipertanggungjawabkan.
-   `server_ingest_utc_ms`: timestamp yang dibuat server ketika data
    diterima/disimpan.

Makna timestamp harus dibedakan: - `uav_rx_utc_ms`: waktu penerimaan di
UAV. - `uav_forward_utc_ms`: waktu pengiriman dari UAV ke server. -
`server_ingest_utc_ms`: waktu penerimaan/penyimpanan di server.

Jika UAV tidak memiliki internet, UTC dapat diperoleh dari GNSS atau RTC
yang disetel dan diverifikasi. Raspberry Pi tidak otomatis memiliki
waktu UTC akurat hanya karena sistem operasi berjalan. Jika UTC tidak
valid, jangan membuat timestamp UTC palsu; gunakan monotonic clock untuk
interval lokal dan tandai UTC invalid.

## 5.5 Kebijakan OWD

OWD hanya boleh dihitung antara dua perangkat jika clock keduanya
tersinkronisasi dan ketidakpastian sinkronisasi diketahui.

OWD node-ke-UGV bukan metrik wajib dalam rancangan saat ini. QoS
internal tetap berfokus pada PDR, PLR, goodput, RSSI, IAT, dan waktu
pemrosesan lokal UGV.

`tx_ts_utc_ms = 0` pada baseline adalah placeholder dan tidak boleh
digunakan untuk OWD. Field tersebut tidak diwajibkan pada node untuk
rancangan waktu terbaru.

------------------------------------------------------------------------

# 6. Definisi dan kehati-hatian metrik QoS

## 6.1 RSSI

RSSI menunjukkan kekuatan sinyal yang diterima UGV dari station. Nilai
lebih negatif berarti sinyal lebih lemah. Interpretasi harus
mempertimbangkan jarak, orientasi antena, penghalang, kanal,
interferensi, dan lingkungan.

Jangan memakai satu ambang RSSI universal tanpa kriteria aplikasi atau
referensi pengujian.

## 6.2 PDR

Definisi yang dituju setelah TX accounting tersedia:

\[ PDR=`\frac{N_{RX,unique}}{N_{TX,submit}}`{=tex}`\times100`{=tex}% \]

PDR harus menggunakan sesi dan jendela pengukuran yang sama. Jelaskan
apakah denominator berasal dari TX counter sender, TX log, atau estimasi
sequence.

## 6.3 PLR

\[
PLR=`\frac{N_{TX,submit}-N_{RX,unique}}{N_{TX,submit}}`{=tex}`\times100`{=tex}%
\]

PLR merupakan komplemen PDR hanya jika definisi numerator, denominator,
sesi, dan jendela pengukuran konsisten.

## 6.4 Goodput

Goodput payload aplikasi dapat dihitung dari jumlah byte payload unik
yang diterima per durasi:

\[ Goodput=`\frac{8\times bytes\ payload\ unik}{durasi}`{=tex} \]

Nyatakan layer pengukuran. Goodput payload JSON bukan throughput PHY
Wi-Fi dan tidak mencakup seluruh overhead jaringan.

## 6.5 IAT

\[ IAT_i=t\_{RX,i}-t\_{RX,i-1} \]

Hitung di receiver menggunakan monotonic clock UGV.

## 6.6 IAT variation

Jika implementasi menggunakan:

\[ J_i=\|IAT_i-IAT\_{i-1}\| \]

sebut metrik tersebut IAT variation atau definisi jitter yang digunakan.
Jangan menyamakannya dengan OWD.

------------------------------------------------------------------------

# 7. Rencana pengembangan aktif

Pengembangan dilakukan berurutan. Jangan melompat ke tahap berikutnya
sebelum tahap sebelumnya memiliki hasil pengujian.

## Tahap 0 --- Audit source code dan pembekuan baseline

**Tujuan:** memastikan kode aktual yang akan diubah benar-benar sama
dengan implementasi yang menghasilkan pengujian sebelumnya.

Pekerjaan: 1. Periksa `main.cpp` UGV. 2. Periksa `main.cpp` SHM,
Stability, dan Victim. 3. Periksa seluruh `platformio.ini` terkait. 4.
Periksa Python Logger. 5. Cocokkan struktur JSON aktual dengan parser
UGV dan kolom CSV. 6. Catat environment PlatformIO, library, baud rate,
IP, port, interval, dan output serial. 7. Simpan salinan source dan
hasil baseline.

Kriteria lulus: - Struktur dan fungsi aktual dipahami. - Tidak ada
perubahan firmware pada tahap audit. - Daftar bagian yang wajib
dipertahankan tersedia.

## Tahap 1 --- Boot identity dan session-aware sequence tracking

**Tujuan:** mencegah sequence dari sesi boot baru dianggap duplicate
dari sesi sebelumnya.

Rencana: - Tambahkan `boot_id` pada setiap node. - `boot_id` dibuat saat
boot dan tetap sama selama boot tersebut. - Reboot menghasilkan
`boot_id` baru. - Sequence dikelola dalam satu sesi boot. - UGV
mengelola tracker per `node_id` dan `boot_id`. - Perubahan `boot_id`
menandai sesi sebelumnya selesai dan menginisialisasi tracker sesi
baru. - Paket terlambat dari sesi lama tidak boleh merusak tracker sesi
baru. - Statistik dipisahkan per node dan per sesi.

Rekomendasi awal: identifier 64-bit dari sumber random perangkat,
direpresentasikan dalam hexadecimal. Implementasi aktual harus
diverifikasi sesuai framework/board.

Kriteria lulus: - Ketiga node memiliki `boot_id`. - Restart satu node
menghasilkan sesi baru. - Restart satu node tidak mengubah tracker dua
node lainnya. - Sequence awal sesi baru diterima sebagai paket baru. -
Paket terlambat dari sesi lama ditangani secara eksplisit.

## Tahap 2 --- TX/RX accounting

**Tujuan:** memperoleh PDR dan PLR yang lebih dapat
dipertanggungjawabkan.

Counter yang disarankan: - `tx_attempt_count`: jumlah upaya pengiriman
aplikasi. - `tx_submit_count`: jumlah datagram yang berhasil diserahkan
ke stack UDP. - `tx_local_fail_count`: kegagalan lokal yang diketahui
pada sender. - `tx_count`: nama field counter kumulatif yang dikirim
dalam payload, jika dipilih sebagai kontrak final.

Pekerjaan: 1. Tetapkan hubungan sequence dengan datagram yang berhasil
di-submit. 2. Tambahkan counter kumulatif per sesi pada payload. 3. UGV
menyimpan TX counter terakhir per `(node_id, boot_id)`. 4. UGV mencatat
`rx_unique`, duplicate, sequence gap, dan estimasi loss. 5. Tambahkan TX
summary akhir yang dapat diverifikasi. 6. Pisahkan kegagalan lokal
sender dari kehilangan yang teramati di receiver.

Catatan: - `endPacket()` sukses bukan bukti penerimaan di UGV. - Paket
terakhir yang hilang dapat membuat UGV tidak mengetahui TX counter
final. Karena itu, diperlukan TX summary akhir atau sumber final counter
lain yang dapat diverifikasi. - ACK setiap paket belum menjadi kebutuhan
tahap awal.

Kriteria lulus: - TX dan RX dapat direkonsiliasi per sesi. - Counter
tidak tercampur antar-reboot. - PDR/PLR menggunakan denominator dan
jendela yang sama. - Status estimasi dibedakan dari hasil final yang
terverifikasi.

## Tahap 3 --- Monotonic timestamp pada node dan UGV

**Tujuan:** mengukur interval dan waktu pemrosesan tanpa mewajibkan UTC.

Pekerjaan: - Pertimbangkan `tx_uptime_ms` pada node untuk diagnostik. -
Tambahkan `ugv_rx_uptime_ms` pada catatan penerimaan UGV. - Tambahkan
`ugv_forward_uptime_ms` ketika mekanisme forwarding UGV ke UAV telah
tersedia. - Hitung IAT dan durasi dengan monotonic clock. - Tangani
rollover timer dengan benar. - Jangan mengurangkan timestamp monotonic
dari perangkat berbeda.

Kriteria lulus: - Timestamp lokal tercatat konsisten. - IAT dan durasi
tidak bergantung pada UTC. - Waktu pemrosesan UGV dapat dihitung dari
clock UGV yang sama.

## Tahap 4 --- Pembaruan Python Multi-Node Logger

**Tujuan:** logger sesuai dengan protokol baru dan dapat menjadi alat
evaluasi yang konsisten.

Pekerjaan: 1. Pertahankan pembacaan serial yang telah berjalan. 2.
Pertahankan filter prefix `TELEMETRY_JSON:` jika itulah kontrak serial
aktual. 3. Pertahankan parsing JSON dan penyimpanan raw JSON. 4.
Tambahkan kolom `boot_id`, `tx_count`/counter final yang disepakati,
status paket, dan timestamp monotonic yang tersedia. 5. Pisahkan
analisis per `node_id` dan `boot_id`. 6. Bedakan accepted, duplicate,
invalid, out-of-order, dan status lain sesuai output aktual UGV. 7.
Simpan TX summary dan ringkasan per sesi. 8. Pertahankan folder output
yang telah disepakati. 9. Gunakan nama file baru berbasis timestamp;
jangan menimpa CSV lama. 10. Bedakan nilai kosong, nol valid, dan
timestamp invalid. 11. Buat ringkasan statistik dan grafik setelah
definisi metrik disepakati. 12. Catat durasi, konfigurasi, dan kondisi
eksperimen.

Kriteria lulus: - Ketiga node tercatat dalam satu logger. - Metadata
sesi dan TX tersedia. - Raw JSON tetap tersimpan. - CSV baru tidak
menimpa baseline. - Statistik dapat dipisahkan per node dan per sesi. -
Hasil dapat direproduksi dan dianalisis.

## Tahap 5 --- Integrasi forwarding UGV--UAV dan UTC pada UAV/server

**Tujuan:** menambahkan konteks waktu kalender untuk aliran data menuju
server.

Pekerjaan: - Audit dan tetapkan link komunikasi UGV--UAV. - Tetapkan
format envelope/metadata forwarding tanpa menghilangkan payload node. -
UAV Raspberry Pi mencatat `uav_rx_utc_ms` dan `uav_forward_utc_ms` jika
sumber UTC valid. - Catat `time_source`, `time_valid`, dan
ketidakpastian jika tersedia. - Server mencatat
`server_ingest_utc_ms`. - Pertahankan monotonic clock pada UAV untuk
interval lokal. - Pastikan buffering/retry tidak mengubah waktu
penerimaan awal.

Kriteria lulus: - Waktu penerimaan UAV dibedakan dari waktu pengiriman
UAV. - Waktu ingest server dibuat oleh server. - UTC invalid ditandai,
bukan direkayasa. - Data dapat ditelusuri dari node hingga server.

------------------------------------------------------------------------

# 8. Future enhancement --- Integrasi GNSS/GPS pada node dan UGV

**Status: ide disetujui untuk baseline pengembangan, belum
diimplementasikan, dan menunggu pengadaan modul GNSS.**

Pengguna tertarik menambahkan modul GNSS pada: - Node SHM. - Node
Stability. - Node Victim. - UGV.

Tujuan: 1. Mengetahui koordinat geografis masing-masing node. 2.
Mengetahui posisi UGV. 3. Merekam lintasan/pergerakan UGV. 4. Menghitung
jarak UGV terhadap setiap node. 5. Menghubungkan jarak dengan RSSI, PDR,
PLR, goodput, dan kondisi koneksi. 6. Membuat dokumentasi skenario
pengujian jarak lebih konkret dan dapat direproduksi.

## 8.1 Arsitektur GNSS yang direncanakan

``` text
GNSS Node SHM --------\
GNSS Node Stability ---+-- coordinates + fix metadata
GNSS Node Victim -----/

GNSS UGV ---------------- coordinates + movement metadata

                |
                v
        UGV / UAV data path
                |
                v
       UAV Raspberry Pi / Logger
                |
                v
       Distance and trajectory analysis
                |
                v
               Server
```

## 8.2 Data GNSS yang perlu dipertimbangkan

Field konseptual, belum menjadi kontrak payload final:

-   `latitude_deg`
-   `longitude_deg`
-   `altitude_m`
-   `fix_valid`
-   `fix_type`
-   `satellites_used`
-   `hdop`
-   `speed_m_s`
-   `course_deg`
-   `position_timestamp` atau timestamp fix jika tersedia
-   `position_source`

Jangan mengirim atau menganggap semua field tersedia sebelum modul GNSS
dan library dipilih. Nama field dan satuannya harus ditetapkan
berdasarkan modul serta firmware aktual.

## 8.3 Strategi implementasi GNSS

-   Node yang dipasang tetap dapat mengambil koordinat lokasi
    penempatannya. Jika posisi node tidak berubah, tidak selalu perlu
    mengirim koordinat pada setiap paket telemetry; frekuensi pembaruan
    dapat dirancang terpisah.
-   UGV yang bergerak perlu mencatat posisi secara periodik untuk
    membentuk lintasan.
-   Setiap posisi harus disertai status fix dan informasi kualitas yang
    tersedia.
-   Jangan memperlakukan koordinat tanpa fix valid sebagai posisi yang
    sah.
-   Koordinat GNSS dan telemetry harus memiliki cara pengaitan waktu
    yang jelas.
-   GNSS dapat menyediakan UTC, tetapi UTC dari GNSS tidak otomatis
    diwajibkan untuk komunikasi internal WSN--UGV.
-   Jangan mengubah GNSS menjadi prasyarat bagi boot ID, sequence, TX
    accounting, atau QoS.

## 8.4 Perhitungan jarak

Jarak UGV ke setiap node dapat dihitung dari koordinat GNSS menggunakan
Haversine atau metode geodesik yang sesuai.

Untuk area eksperimen lokal, sistem koordinat lokal ENU dapat
dipertimbangkan setelah kualitas dan akurasi posisi diketahui.

Rekomendasi penempatan fungsi: - Firmware node/UGV: membaca GNSS dan
mengirim metadata posisi yang valid. - UGV: meneruskan metadata posisi
tanpa harus melakukan analisis spasial kompleks. - UAV Raspberry Pi atau
Python analysis: menghitung jarak, lintasan, dan korelasi jarak dengan
QoS. - Server: menyimpan hasil dan metadata pengujian.

Dengan demikian, firmware ESP32 tetap ringan dan perubahan GNSS tidak
mengganggu fungsi komunikasi dasar.

## 8.5 Keterbatasan GNSS yang wajib diuji

-   GNSS standar tidak otomatis memberikan akurasi sentimeter.
-   Kualitas posisi dipengaruhi kondisi langit, antena, multipath, dan
    lingkungan.
-   Di dalam ruangan, fix dapat tidak tersedia atau tidak stabil.
-   Jarak hasil GNSS harus dilaporkan bersama indikator kualitas/akurasi
    yang tersedia.
-   Jika eksperimen membutuhkan akurasi jarak yang lebih tinggi daripada
    kemampuan GNSS standar, pertimbangkan metode positioning lain
    setelah kebutuhan akurasi ditentukan.

## 8.6 Kapan GNSS mulai dikerjakan?

GNSS baru masuk implementasi aktif setelah: 1. Modul GNSS dipilih dan
tersedia. 2. Interface listrik/serial dan kebutuhan daya diverifikasi.
3. Baseline komunikasi tanpa GNSS telah stabil. 4. Kontrak data GNSS
ditetapkan. 5. Logger siap menyimpan metadata posisi dan kualitas fix.

Sampai prasyarat tersebut terpenuhi, GNSS tetap menjadi backlog/future
enhancement dan tidak boleh dimasukkan ke firmware baseline secara
spekulatif.

------------------------------------------------------------------------

# 9. Aturan perubahan firmware

## 9.1 Firmware node

Saat mengubah `main.cpp` node: - Pertahankan SSID, password, static IP,
gateway, subnet, source port, destination IP/port, dan interval baseline
kecuali ada keputusan perubahan. - Pertahankan struktur `data.features`
dan `data.decision`. - Pertahankan nama dan tipe fitur aktual. -
Pertahankan mekanisme reconnect dan UDP yang sudah diuji. - Tambahkan
metadata protokol tanpa menghilangkan payload sensor. - Pastikan
`node_id` dan port benar. - Jangan menambahkan kode GNSS sebelum modul
tersedia dan tahap GNSS disetujui.

## 9.2 Firmware UGV

Saat mengubah firmware UGV: - Pertahankan SoftAP dan IP baseline. -
Pertahankan UDP receiver port 5005. - Pertahankan station
connect/disconnect event. - Pertahankan pemetaan station dan RSSI yang
telah diuji. - Pertahankan parsing dan validasi JSON yang masih
berlaku. - Pertahankan prefix/output serial yang dibutuhkan Python
Logger, termasuk `TELEMETRY_JSON:`, jika itu kontrak aktual. - Pastikan
tracker dan counter dipisahkan per node serta sesi. - Jangan menghapus
field serial yang dibutuhkan logger tanpa migrasi yang direncanakan. -
Jangan mewajibkan UTC pada UGV untuk komunikasi internal.

## 9.3 Python Logger

Saat mengubah Python: - Pertahankan serial reading dan mekanisme
reconnect yang telah berjalan. - Pertahankan parsing JSON dan raw
payload. - Pertahankan folder output. - Gunakan nama file baru berbasis
timestamp. - Ekstraksi fitur harus sesuai payload aktual. - Kolom yang
tidak tersedia boleh kosong, bukan diisi angka rekaan. - Bedakan nol
valid, nilai kosong, dan timestamp invalid. - Tambahkan session-aware
logging setelah `boot_id` diterapkan. - Tambahkan TX accounting setelah
kontraknya disepakati. - Siapkan dukungan kolom GNSS sebagai future
enhancement, bukan kolom yang diisi data buatan.

## 9.4 Perubahan schema

Jika schema payload berubah: 1. Dokumentasikan versi schema. 2. Perbarui
sender. 3. Perbarui UGV receiver. 4. Perbarui UAV gateway jika format
forwarding terdampak. 5. Perbarui Python Logger. 6. Perbarui server jika
kontrak ingest terdampak. 7. Uji ketiga jenis node. 8. Pertahankan raw
JSON. 9. Jangan mencampur hasil schema berbeda tanpa versi atau
dokumentasi.

------------------------------------------------------------------------

# 10. Prosedur pengujian dan checklist regresi

## 10.1 Build

-   [ ] Firmware UGV berhasil build.
-   [ ] Firmware SHM berhasil build.
-   [ ] Firmware Stability berhasil build.
-   [ ] Firmware Victim berhasil build.
-   [ ] Environment PlatformIO yang benar digunakan.

## 10.2 Konektivitas dan identitas

-   [ ] UGV SoftAP aktif pada IP baseline.
-   [ ] UDP receiver port 5005 aktif.
-   [ ] SHM terhubung dengan IP dan source port benar.
-   [ ] Stability terhubung dengan IP dan source port benar.
-   [ ] Victim terhubung dengan IP dan source port benar.
-   [ ] `node_id` sesuai.
-   [ ] RSSI dipetakan ke station yang benar.

## 10.3 Payload

-   [ ] JSON SHM dapat diparse.
-   [ ] JSON Stability dapat diparse.
-   [ ] JSON Victim dapat diparse.
-   [ ] Features dan decision tidak hilang.
-   [ ] Raw JSON tersedia di logger.

## 10.4 Session dan TX accounting

-   [ ] `boot_id` tersedia dan stabil selama satu boot.
-   [ ] Reboot menghasilkan `boot_id` baru.
-   [ ] Restart satu node tidak mengubah tracker node lain.
-   [ ] Paket terlambat dari sesi lama ditangani.
-   [ ] TX counter bertambah sesuai definisi.
-   [ ] TX local failure dibedakan dari kehilangan di jaringan.
-   [ ] TX summary akhir dapat diverifikasi.
-   [ ] PDR/PLR memakai denominator dan sesi yang sama.

## 10.5 Monotonic time

-   [ ] UGV mencatat waktu penerimaan monotonic.
-   [ ] IAT dihitung pada clock UGV.
-   [ ] Waktu pemrosesan lokal menggunakan clock yang sama.
-   [ ] Rollover timer ditangani.
-   [ ] Timestamp dari clock berbeda tidak dikurangkan langsung.

## 10.6 Python Logger

-   [ ] Python membuka COM port yang benar.
-   [ ] Pembukaan serial tidak mereset UGV secara tidak sengaja.
-   [ ] Logger mencatat ketiga node.
-   [ ] Session ID dan TX metadata tersimpan.
-   [ ] Raw JSON tetap tersedia.
-   [ ] CSV baru tidak menimpa baseline.
-   [ ] Statistik dapat dipisahkan per node dan sesi.
-   [ ] Durasi pengujian sesuai.

## 10.7 UAV dan server

-   [ ] Link UGV--UAV telah diverifikasi.
-   [ ] UAV menerima data dan mencatat waktu penerimaan.
-   [ ] Sumber UTC UAV valid atau ditandai invalid.
-   [ ] Waktu penerimaan dan penerusan dibedakan.
-   [ ] Server membuat timestamp ingest sendiri.

## 10.8 GNSS --- hanya saat perangkat tersedia

-   [ ] Modul GNSS tiap perangkat terdeteksi.
-   [ ] Supply voltage dan interface sesuai spesifikasi modul.
-   [ ] Fix valid diperoleh pada kondisi pengujian.
-   [ ] Kualitas posisi dicatat.
-   [ ] Koordinat node dan UGV dapat dibedakan.
-   [ ] Posisi UGV membentuk lintasan yang masuk akal.
-   [ ] Jarak UGV--node dihitung dari koordinat valid.
-   [ ] Pengujian indoor/outdoor membedakan status fix.
-   [ ] Hasil jarak dibandingkan dengan metode referensi yang sesuai.

------------------------------------------------------------------------

# 11. Artefak baseline yang harus dipertahankan

Artefak historis: - Source firmware UGV yang menghasilkan pengujian
berhasil. - Source firmware Node SHM. - Source firmware Node
Stability. - Source firmware Node Victim. - PlatformIO configuration
masing-masing. - Python Multi-Node Logger. - CSV
`multi_node_telemetry_20261104_205450.csv`. - Laporan
`Laporan_Pengujian_Multi_Node_300_Detik.md`.

Aturan: - Jangan menghapus atau menimpa artefak baseline. - Simpan
pengujian baru dengan nama dan timestamp baru. - Catat versi firmware,
schema, konfigurasi eksperimen, jarak, posisi, dan kondisi lingkungan. -
Bila hasil berubah, identifikasi apakah penyebabnya firmware,
konfigurasi, lingkungan, posisi, atau metode pengukuran.

------------------------------------------------------------------------

# 12. Hal yang masih harus dikonfirmasi

Sebelum implementasi terkait: 1. Source code aktual terbaru dari empat
firmware. 2. Kontrak final `boot_id` dan kebijakan paket terlambat dari
sesi lama. 3. Definisi final TX attempt, TX submit, TX counter, dan TX
summary. 4. Format serial telemetry UGV yang benar-benar digunakan
Python Logger. 5. Link dan protokol forwarding UGV--UAV. 6. Sumber UTC
yang akan dipakai UAV. 7. Format envelope metadata UAV/server. 8. Modul
GNSS yang akan dipilih, interface, tegangan, antena, update rate, dan
kualitas posisi. 9. Kebutuhan akurasi jarak untuk eksperimen. 10. Apakah
koordinat node statis cukup dicatat saat setup atau perlu diperbarui
berkala.

Jangan mengasumsikan poin-poin tersebut sudah diputuskan.

------------------------------------------------------------------------

# 13. Instruksi pembuka untuk percakapan baru

Gunakan prompt berikut ketika melanjutkan pekerjaan:

> Saya ingin melanjutkan proyek sistem komunikasi multi-node
> WSN--UGV--UAV--Server. Baca dokumen Pedoman Pengembangan Sistem
> Komunikasi WSN--UGV--UAV--Server versi 1.2 secara menyeluruh dan
> jadikan sebagai konteks teknis utama.
>
> Pertahankan implementasi yang sudah berhasil diuji. Jangan menulis
> ulang firmware dari nol, jangan menghapus fungsi yang sudah berjalan,
> dan jangan mengarang detail source code yang belum diperiksa.
>
> Sebelum mengubah kode, periksa file aktual yang saya lampirkan,
> petakan hubungan antar-komponen, lalu jelaskan bagian yang akan
> dipertahankan, ditambahkan, dan diubah.
>
> Pekerjaan aktif dilakukan berurutan: 1. Audit empat firmware dan
> Python Logger serta bekukan baseline. 2. Implementasi `boot_id` dan
> session-aware sequence tracking. 3. Implementasi TX/RX accounting dan
> TX summary. 4. Implementasi monotonic timestamp pada domain node--UGV.
> 5. Update Python Multi-Node Logger agar mendukung sesi, TX counter,
> metadata, raw JSON, dan CSV baru tanpa menimpa hasil lama. 6. Rancang
> forwarding UGV--UAV dan UTC pada UAV/server.
>
> GNSS pada ketiga node dan UGV adalah future enhancement yang telah
> masuk backlog, tetapi belum boleh dimasukkan ke firmware aktif karena
> modul belum tersedia. Rencana GNSS harus dipertahankan dalam konteks
> dan baru diimplementasikan setelah perangkat keras dipilih dan
> tersedia.
>
> UTC tidak diwajibkan pada node dan UGV untuk komunikasi internal.
> Gunakan monotonic clock pada domain tersebut. UAV dapat menambahkan
> UTC jika sumber waktunya valid, dan server membuat timestamp ingest
> sendiri.
>
> Berikan kode langsung di chat ketika diminta, sertai penjelasan
> parameter, dampak lintas komponen, cara build/upload, dan kriteria
> pengujian. Jangan mengklaim build, upload, atau pengujian berhasil
> jika belum ada buktinya. Jangan melanjutkan tahap berikutnya sebelum
> hasil tahap saat ini diverifikasi.

------------------------------------------------------------------------

# 14. File yang sebaiknya dilampirkan pada percakapan baru

Untuk memulai **Tahap 0 dan Tahap 1**, lampirkan:

  -----------------------------------------------------------------------
  File                    Prioritas               Tujuan
  ----------------------- ----------------------- -----------------------
  Dokumen pedoman versi   Wajib                   Konteks arsitektur dan
  1.2 ini                                         aturan

  `main.cpp` UGV          Wajib                   Audit receiver dan
                                                  sequence tracker

  `main.cpp` Node SHM     Wajib                   Audit sender

  `main.cpp` Node         Wajib                   Audit sender
  Stability                                       

  `main.cpp` Node Victim  Wajib                   Audit sender

  `platformio.ini` UGV    Disarankan              Board, framework,
                                                  library, environment

  `platformio.ini` node   Disarankan              Konfigurasi environment
                                                  node

  Python Logger terbaru   Wajib untuk audit       Menjaga kompatibilitas
                          logger; belum harus     
                          diubah pada Tahap 1     

  CSV baseline 300 detik  Disarankan              Pembanding historis

  Laporan baseline        Disarankan              Referensi analisis awal
  -----------------------------------------------------------------------

Untuk pekerjaan GNSS di masa depan, tambahkan datasheet dan dokumentasi
modul GNSS yang benar-benar dipilih. Jangan memilih pin atau library
sebelum model perangkat keras diketahui.

------------------------------------------------------------------------

# 15. Prinsip akhir

**Kembangkan sistem yang telah bekerja, jangan menggantinya tanpa
kebutuhan.**

Setiap perubahan harus: - memiliki tujuan teknis yang jelas; - menjaga
fungsi yang telah teruji; - kompatibel dengan komponen terkait; - dapat
diuji dan diulang; - memiliki hasil terdokumentasi; - tidak melampaui
bukti yang tersedia.

GNSS merupakan pengembangan tambahan untuk memperkuat analisis spasial
dan pengujian jarak. Fitur tersebut tidak boleh mengganggu penyelesaian
fondasi komunikasi, session identity, TX/RX accounting, dan logging
multi-node terlebih dahulu.

Dokumen ini harus diperbarui ketika keputusan arsitektur berubah atau
tahap pengembangan telah selesai diverifikasi. Jangan mengubah status
rencana menjadi terverifikasi hanya karena kode telah dibuat.
