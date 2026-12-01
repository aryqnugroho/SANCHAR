# Audit performa dashboard SANCHAR

Pengukuran lokal, 2 Desember 2026. Acuan kode aplikasi `e25870d28ce38cb8f53d3298c1970c344174b2cb`. Angka di bawah mengukur laptop Intel Core i5-8265U dengan RAM terpasang yang dilaporkan Windows 11,85 GiB, Windows 11 Pro build 26200, CPython 3.14.10, Node 24.16.0, Chrome 158.0.8127.38. Hasil menggambarkan mesin ini dengan aplikasi desktop tetap berjalan. Tahap sintetis sempat berbagi CPU dan disk dengan penyiapan snapshot dan regresi. Pengukuran backend utama dan browser dijalankan bergiliran.

## Inventaris dan aliran data

Inventaris rekursif awal menghitung berkas tersembunyi, lokal dan diabaikan Git. Dokumen pribadi dan biner diklasifikasikan lewat lokasi, tipe, dan ukuran. Isi akademik dokumen tidak dinilai.

| Lokasi | Berkas | Peran dalam sistem |
|---|---:|---|
| Akar | 5 | Pedoman proyek, produk, desain, pengabaian Git |
| `.git`, `.agents`, `.impeccable` | 581 / 7 / 69 | Riwayat, aturan alat lokal, hasil tinjauan visual |
| `analysis`, `asset` | 1 / 4 | Logger Python yang dipakai kembali saat capture, identitas visual |
| `dashboard` | 3.516 | Backend dan tes Python, UI JavaScript, skrip QA, SQLite, cache tile, profil browser QA dan tangkapan layar |
| `docs` | 26 | Pedoman, eksperimen, gambar pin, dokumen akademik, skrip grafik dan presentasi |
| `firmware` | 1.450 | Tiga proyek sensor, UGV, UAV ESP32, daemon Raspberry Pi, pustaka serta artefak kompilasi PlatformIO |
| `graphify-out`, `results` | 230 / 524 | Indeks arsitektur, arsip telemetri, CSV/JSONL, metadata dan workbook |

Perubahan lokal pada awal audit mencakup pertukaran pin RX utama dan alternatif pada firmware UAV ESP32 serta presentasi hasil pengujian. Aset identitas visual, PDF LoRa, gambar pin ESP32, dan direktori eksperimen juga tersedia di luar commit acuan. Dokumen LoRa menunjukkan adanya bahan penelitian. Jalur capture dashboard yang dapat ditelusuri adalah USB serial dan BLE.

Tiga node mengirim paket melalui Wi-Fi UDP ke UGV. UGV mencatat data dan meneruskan telemetri melalui SiK. Firmware UAV ESP32 mendekode frame, sementara varian Raspberry Pi menjalankan daemon SiK dan memakai pymavlink untuk GNSS/waktu dari flight controller. Di laptop, launcher memulai HTTP Python lokal. CaptureService membaca UART atau BLE, mendeteksi pesan, dan menyimpan baris mentah. Pekerja indeks membaca ulang spool, menjalankan formatter logger, normalisasi, deduplikasi dan pencatatan asal baris ke SQLite. Jalur impor arsip bertemu pada penyimpanan yang sama. Saat revisi sesi berubah, SSE memberi tahu browser untuk mengambil analisis. Browser merender SVG, peta canvas dan perbandingan dua sesi. Grafik presentasi dihasilkan terpisah dengan NumPy/Matplotlib.

Basis data asal berukuran 179.261.440 byte, berisi 53 sesi dan 68.541 rekaman. Tabel utama adalah `sessions`, `files`, `records`, `provenance`, `issues`, `dismissed_sources`, dan `app_settings`. Skema memakai WAL, kolom terindeks untuk jenis/waktu rekaman dan JSON untuk muatan. Backend mengandalkan pustaka standar termasuk sqlite3, pySerial 3.5 untuk UART, serta bleak opsional untuk BLE.

## Bukti kesetaraan fitur

Seluruh 47 tes backend dan 6 tes daemon Raspberry Pi lulus pada salinan. Pemeriksaan sintaks enam modul frontend dengan Node juga lulus. Nama tes berikut merujuk pada suite di `dashboard/backend/tests` dan `firmware/uav/raspi5_uav/tests`.

| Fitur | Bukti pada audit | Batas verifikasi |
|---|---|---|
| Serial, BLE, UGV dan UAV | Tes fragmentasi, putus/sambung, pengosongan buffer, CRC, rekaman parsial, dan CSV SiK. Replay arsip mengalir melalui pembaca serial tiruan | Driver, perangkat, RF, dan baud fisik memerlukan pengujian lapangan |
| MAVLink dan GNSS | Tes parser, NO_FIX, waktu UTC, jarak dan impor arsip Pi | Penerimaan dari flight controller dan layanan Linux ditelusuri lewat kode |
| Impor, SQLite dan pemulihan | Arsip riil dan ZIP, deduplikasi cermin, urutan boot, provenance, pemulihan spool, penghapusan sesi pada salinan sementara | Durabilitas saat listrik benar-benar terputus memerlukan uji tersendiri |
| API, SSE dan ekspor | Tes HTTP dan pengukuran permintaan nyata ke localhost, respons HTML/CSV/JSON, SSE nyata selama replay | Satu browser lokal |
| Statistik, grafik, peta, perbandingan | Tes gap dan spike, PDR, latest-state, jarak, pin dan gzip. Chromium membuka ringkasan, peta, grafik QoS serta tabel dua sesi | Peta memakai mode offline. Latensi penyedia tile eksternal di luar pengukuran |

## Pengukuran arsip dan API

Dua sesi riil berisi 39 dan 7.985 rekaman. Angka berpasangan di bawah adalah median / p95 dalam milidetik dari 30 percobaan setelah pemanasan. Cache dingin berarti cache ringkasan aplikasi dikosongkan setiap kali. Halaman sistem operasi dan disk dapat tetap hangat. HTTP meminta gzip dan membaca seluruh respons. Pencarian memakai kata `udp_rx`, filter memakai node 1 dengan halaman 50 baris.

| Alur | Sesi kecil | Sesi terbesar |
|---|---:|---:|
| HTTP analisis, cache dingin | 33 / 40 | 1.606 / 2.319 |
| HTTP analisis, cache hangat | 17 / 20 | 17 / 20 |
| HTTP halaman terfilter | 16 / 20 | 32 / 39 |
| HTTP pencarian JSON | 17 / 21 | 135 / 163 |

Respons analisis terkompresi berukuran 4.890 dan 89.254 byte. Pada sesi terbesar, analisis dingin memakai median 1.570 ms CPU proses. Penyiapan ringkasan Python termasuk akses penyimpanan memerlukan 1.584 / 2.281 ms. Pengukuran terpisah memberi waktu baca dan urut SQLite 110 / 144 ms, dekode JSON 239 / 337 ms, penyamaran atribut dan serialisasi 49 / 55 ms, serta gzip 5 / 7 ms untuk JSON 760.762 byte. Tahap-tahap ini saling mencakup dan diukur pada putaran berbeda.

Eksperimen pada salinan menambahkan indeks `(session_id,id)` serta `(session_id,node_id,id)`. Rencana kueri berubah menjadi pencarian berindeks tanpa pengurutan sementara. Median baca turun dari 110 ke 43 ms, median permintaan filter dari 32 ke 27 ms. Biaya tambahan indeks pada penulisan dan ukuran file belum diukur.

| Ekspor | Sesi kecil, median [min–maks] ms | Sesi terbesar, median [min–maks] ms | Byte gzip, sesi terbesar |
|---|---:|---:|---:|
| JSON | 18 [9–27] | 104 [95–119] | 89.260 |
| HTML | 17 [15–18] | 52 [42–117] | 2.190 |
| CSV | 16 [12–37] | 2.068 [1.984–2.379] | 1.220.636 |

Lima percobaan per format setelah pemanasan. Ekspor CSV besar memakai sekitar 2,03 detik CPU, dengan puncak working set kumulatif proses 181 MiB pada tahap itu, dibanding 107 MiB setelah pengujian HTTP dingin. Implementasi menyusun CSV lengkap di memori. Angka puncak mencakup interpreter dan alokasi terdahulu.

| Data sintetis UDP tiga node | Impor, median [min–maks] s | Laju dari median | Analisis, median [min–maks] s | Halaman node, median |
|---|---:|---:|---:|---:|
| 8.000 | 1,250 [1,217–1,749] | 6.400 rekaman/s | 0,410 [0,399–0,425] | 7 ms |
| 100.000 | 36,148 [23,049–46,108] | 2.766 rekaman/s | 5,523 [5,162–5,673] | 42 ms |

Lima proses per ukuran, masing-masing dengan basis data sementara baru. Benchmark memeriksa jumlah rekaman, jumlah paket unik, PDR 100%, serta total halaman terfilter. Bentuk rekaman sintetis lebih sederhana daripada campuran GNSS, Wi-Fi dan SiK pada arsip.

## Browser, SSE dan replay

Median / p95 membuka ringkasan sampai canvas peta dan pembaruan pertama teramati adalah **420 / 490 ms** untuk 39 rekaman dan **421 / 581 ms** untuk 7.985 rekaman. Cache analisis backend sudah hangat. Navigasi ke grafik QoS mengambil **38 / 46 ms**, kembali ke ringkasan berpeta **50 / 81 ms**, dan membuka serta mengisi perbandingan dua sesi **222 / 275 ms**. Setiap angka memakai 30 sampel. Tabel perbandingan mengambil kedua ringkasan lewat HTTP. Puncak working set proses Python pada rangkaian browser dan replay awal adalah 120 MiB. Memori renderer Chrome di luar angka itu.

Replay memutar baris mentah, termasuk baris diagnostik, menurut selisih timestamp asli. Fase awal dimulai dari paket UDP pertama. Pada uji ujung sesi, simulator terlebih dahulu mengirim awalan arsip secara dipercepat sampai indeks berisi 7.797 rekaman. Berikutnya 40 detik terakhir berjalan pada laju asli. Waktu host untuk awalan tersebut mencerminkan waktu replay. Data lapangan dan pengukuran fisik tidak direproduksi oleh simulator.

| Skenario, dua putaran | Rekaman valid per putaran | Median sampai ringkasan grafik (ms) | p95 (ms) | Maksimum antrean indeks | CPU proses (s) |
|---|---:|---:|---:|---:|---:|
| Awal sesi, 1× | 168 | 860 / 934 | 1.316 / 1.449 | 5 / 4 | 2,25 / 2,06 |
| Awal sesi, 5× | 1.044 | 1.044 / 1.012 | 1.615 / 1.696 | 16 / 15 | 6,08 / 6,70 |
| Ujung sesi, 1× | 188 tambahan | 3.434 / 3.476 | **4.726 / 4.961** | 5 / 5 | 41,17 / 39,89 |

Semua rekaman valid masuk indeks dan tercakup pada ringkasan grafik terakhir. Antrean akhir nol pada keenam putaran. Laju efektif masukan valid masing-masing sekitar 4,2, 26,1 dan 4,7 rekaman/detik selama jendela 40 detik. Browser menggabungkan banyak rekaman dalam satu pembaruan. Untuk setiap rekaman, pengukur memasangkan waktu pembacaan simulator dengan ringkasan pertama yang mencakup nomor urut hitungannya, setelah dua callback `requestAnimationFrame` pada halaman QoS yang memuat grafik. Ini proksi kesempatan browser melukis, bukan pengukuran cahaya pada layar atau satu titik SVG untuk setiap baris. Kedua jam memakai waktu sistem laptop yang sama. Penanda SSE di sisi penulis dan penerima menunjukkan p95 sekitar 1–3 ms **sesudah** notifikasi dikirim. Interval pemeriksaan revisi satu detik, commit per kelompok dan penjadwalan refresh ikut membentuk latensi total.

## Diagnosis dan urutan pekerjaan

1. **Sesi panjang.** Rekonstruksi latest-state mengambil median 856 ms saat diukur tersendiri. Profil satu thread menempatkannya pada 1,018 dari 2,404 s analisis. Pada dua akhir replay, lima pengukuran tambahan per putaran menghasilkan 862 dari 1.794 ms dan 855 dari 1.607 ms per respons dingin (48% dan 53%). Persentase ini merujuk pada waktu pembuatan respons backend. P95 dari masukan sampai browser dilaporkan terpisah. Satu pemindaian kandidat paket untuk setiap observasi node menjelaskan mengapa komputasi bertambah mahal saat riwayat memanjang.
2. **Sesi awal.** Meski p95 tampilan melampaui anggaran satu detik, keseluruhan respons dingin pada akhir dua replay 1× pendek hanya sekitar 35–36 ms. Prioritaskan pengukuran jeda antara commit indeks, pemeriksaan revisi SSE, dan penjadwalan ulang di frontend sebelum mengubah transport. Uji ketiga jeda secara terpisah sambil memantau beban.
3. **Keputusan.** Ambang satu detik terlewati berulang kali pada laju asli dan satu komputasi batch melampaui 30% jalur pembuatan respons yang lambat. Siapkan Rust untuk evaluasi hibrida terarah pada latest-state. Uji terlebih dahulu pencarian berindeks di Python, ukur kembali pada input identik, lalu gunakan hasilnya sebagai pembanding untuk usulan Rust. Kecepatan Rust dan kesetaraan ekstensi SANCHAR masih memerlukan pengujian implementasi. [Kontrak migrasi](brief-migrasi-rust.md)
4. **Prioritas berikutnya.** Uji biaya tulis dari indeks SQL percobaan dan pengiriman CSV secara bertahap. Untuk arsip 100.000 rekaman, impor dan analisis adalah eksperimen kapasitas. Manfaat perubahan pada perangkat fisik atau browser lain belum diukur.

## Reproduksi lokal

Dari akar repositori pada Windows dengan Chrome dan Python 3.14, gunakan lingkungan virtual sementara. Perintah berikut menjalankan salinan aplikasi dan menulis hasil hanya ke direktori sementara.

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$auditEnv = Join-Path $env:TEMP ('sanchar-perf-' + [guid]::NewGuid())
py -3.14 -m venv $auditEnv
$auditPy = Join-Path $auditEnv 'Scripts/python.exe'
& $auditPy -m pip install pyserial==3.5 psutil==7.2.2 playwright==1.65.2
$snapshot = & $auditPy dashboard/scripts/audit_snapshot.py
if ($LASTEXITCODE) { throw 'Snapshot gagal' }
foreach ($phase in 'backend','profile','browser','late') {
    & $auditPy dashboard/scripts/audit_performance.py $snapshot $phase
    if ($LASTEXITCODE) { throw "Pengukuran gagal pada $phase" }
}
foreach ($n in 8000,100000) {
    1..5 | ForEach-Object { & $auditPy dashboard/scripts/benchmark.py --records $n }
}
Push-Location $snapshot
try {
    & $auditPy -m unittest discover -s dashboard/backend/tests -v
    & $auditPy -m unittest discover -s firmware/uav/raspi5_uav/tests -v
    npm --prefix dashboard/frontend run check
} finally { Pop-Location }
```

Pengujian dilakukan pada salinan SQLite konsisten dengan path sesi dan berkas dipetakan ke direktori sementara sebelum pemulihan. Snapshot pertama menggunakan SQLite backup dengan sumber dibuka `mode=ro`. Di sebelah basis data asli kemudian terlihat file WAL kosong dan SHM 32 KiB yang dibuat oleh SQLite. Ukuran dan waktu modifikasi berkas utama tetap sama. Pembuat snapshot yang disertakan mengunci sumber diam untuk baca di Windows dan memakai `immutable=1` setelah memastikan jurnal kosong. Bila sumber sedang ditulis atau membutuhkan pemulihan jurnal, gunakan cadangan konsisten yang sudah ditutup. Pengukuran membutuhkan arsip lokal untuk sesi terbesar dan fixture tes yang direferensikan repo. File mentah, profil browser dan basis data hasil eksperimen tersimpan lokal.
