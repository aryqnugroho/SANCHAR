# Brief migrasi hibrida SANCHAR

## Keputusan teknis

Tahap pertama brief sudah diterapkan pada `latest_state.reconstruct_latest`. Penyimpanan paket kini diindeks menurut node dan sequence, lalu boot. Boot yang diketahui memakai pencarian langsung. Saat boot belum diketahui, sebuah paket hanya dipakai jika pasangan node dan sequence memiliki tepat satu boot. Indeks diperbarui sesuai urutan replay, sehingga paket yang baru datang kemudian tidak dapat memenuhi pengamatan sebelumnya.

Kandidat untuk uji hibrida adalah **rekonstruksi keadaan terakhir tiga node dalam satu sesi** di `latest_state.reconstruct_latest`. Pada arsip riil 7.985 rekaman, pengukuran fungsi selama 30 putaran menghasilkan median 856 ms. Profil terpisah menempatkannya pada 1,018 dari 2,404 detik analisis (42%). Sesi awal yang hanya berisi 168 rekaman membutuhkan sekitar 35 ms untuk keseluruhan respons analisis dingin. Gunakan hasil sesi panjang untuk mengevaluasi akselerasi dan hasil sesi pendek untuk menilai interval pembaruan UI. [Pengukuran dan batas metode](audit-performa.md)

**Keputusan setelah optimasi.** Median fungsi turun menjadi 204 ms pada profil terpisah dengan 30 sampel. Pada dua replay 1× ujung sesi, p95 waktu dari masukan sampai ringkasan grafik turun dari 4,73 dan 4,96 detik pada audit awal menjadi 4,10 dan 3,99 detik. Setiap putaran menerima, mengindeks, dan menampilkan ringkasan untuk semua 188 rekaman tambahan dengan antrean akhir nol. Laju asli masih melewati anggaran satu detik. Namun, rekonstruksi kini hanya memakai 197 dari 925 ms dan 255 dari 1.307 ms pada pengukuran respons dingin sesudah kedua replay (21% dan 20%). Profil terpisah menempatkannya pada 0,455 dari 1,822 detik analisis (25%).

Ambang 30% pada fungsi kandidat tidak terpenuhi setelah optimasi. Implementasi yang diterbitkan memakai indeks Python. Untuk evaluasi berikutnya, ukur interval commit ke notifikasi SSE, jadwal refresh browser, serta pembacaan/dekode SQLite dan biaya analisis penuh per revisi. Bagian di bawah mendokumentasikan kontrak apabila pengukuran baru kembali mendukung evaluasi Rust.

Perbandingan langsung terhadap commit audit menghasilkan rekonstruksi identik pada 53 sesi dan 159 ringkasan identik untuk tiga kombinasi filter. Pada sesi terbesar, 30 pengukuran bergantian dari kedua implementasi menghasilkan median 1.702 ms sebelum perubahan dan 355 ms sesudahnya. Pengujian bergantian berbagi sumber daya dengan replay terisolasi, sehingga angka tersebut dipakai untuk membandingkan kedua implementasi pada kondisi pengukuran yang sama. Sebanyak 48 tes backend, 6 tes Raspberry Pi, dan pemeriksaan sintaks frontend lulus.

Replay tambahan di browser mencapai p95 1,44 dan 1,48 detik untuk dua putaran 1× awal sesi, serta 1,65 dan 1,64 detik untuk dua putaran 5×. Ringkasan terakhir mencakup seluruh rekaman valid (168 pada 1× dan 1.044 pada 5×). Antrean akhir nol dan browser tidak melaporkan kesalahan JavaScript. Puncak working set backend selama rangkaian browser adalah 120 MiB. Semua pengukuran memakai salinan data lokal, perangkat simulasi, dan peta offline.

Pada 30 permintaan HTTP untuk sesi terbesar, median/p95 analisis dingin adalah 987/1.079 ms, dari 1.606/2.319 ms pada audit awal. Analisis hangat mengambil 17/18 ms. Respons gzip analisis tetap berukuran 89.254 byte. Lima ekspor per format menghasilkan median 80 ms untuk JSON, 50 ms untuk HTML, dan 2.101 ms untuk CSV. CSV tetap menjadi operasi ekspor terlama.

## Audit ulang pada snapshot yang sama

Pada 2 Desember 2026, implementasi sebelum optimasi (`1253f45`) dan sesudahnya (`cbe058c`) diuji bergantian dalam satu server lokal dengan sesi yang sama (7.985 rekaman). Setelah pemanasan, masing-masing implementasi menerima 30 permintaan dengan cache ringkasan dikosongkan dan 30 permintaan ulang dengan cache terisi.

| Analisis HTTP | Sebelum, median / p95 | Sesudah, median / p95 |
|---|---:|---:|
| Cache dingin | 2.273 / 8.775 ms | 1.349 / 4.020 ms |
| Cache hangat | 15 / 35 ms | 19 / 38 ms |

Median analisis dingin turun **41%**, dan median CPU proses turun dari 2.141 ke 1.281 ms. Isi respons setelah dekompresi identik byte demi byte. P95 pengujian ini lebih tinggi daripada audit sebelumnya. Pengukuran bergantian pada snapshot yang sama mendukung perbandingan relatif, sementara waktu absolut tetap dipengaruhi kondisi laptop. Cache hangat tidak menunjukkan percepatan.

Pada uji pemulihan, proses capture simulasi dihentikan paksa setelah tujuh baris mencapai spool dan sebelum satu pun masuk indeks. Launcher diuji sekali dari akar repositori dan sekali dari folder `dashboard`, keduanya dengan `--no-scan` dan port uji lokal. Sesi berstatus `interrupted`, tujuh rekaman terindeks, hash spool sama, dan jumlah rekaman tetap tujuh. HTTP health, daftar rekaman, dan ringkasan sesi berhasil diakses pada kedua startup.

Sebanyak 48 tes backend, enam tes Raspberry Pi, pemeriksaan sintaks frontend, dan tiga rangkaian QA Chromium lulus. Cakupan mencakup simulasi serial/BLE, impor, riwayat, grafik, peta, perbandingan sesi, ekspor, dan pembaruan SSE. Pengujian regresi browser awalnya menunggu popover yang tidak terbuka karena tombol diklik ketika status rekaman masih diproses. Skrip QA kini menunggu tombol aktif sebelum mengkliknya. Rangkaian tersebut lulus setelah koreksi, tanpa kesalahan JavaScript. Pengujian memakai perangkat simulasi dan peta offline.

## Toolchain untuk pengembangan

Rust stable dan Cargo 1.100.1 dipasang untuk akun pengguna Windows melalui installer rustup resmi yang SHA-256-nya dicocokkan dengan checksum distribusi. Host yang digunakan adalah `x86_64-pc-windows-gnu` karena instalasi MSVC dan Windows SDK tidak terdeteksi pada lokasi standar. Toolchain ini berhasil menjalankan executable release dan membangun wheel `cp314-cp314-win_amd64` untuk CPython 3.14.10. Modul contoh PyO3 0.29.3 dari Maturin 1.16.0 berhasil diimpor dan menghasilkan `"5"` untuk masukan 2 dan 3. Wheel dan lingkungannya dibuat di direktori sementara.

Pada host ini build PyO3 default gagal di tahap pembuatan import library melalui dlltool. Untuk pengujian yang berhasil, shell build memakai `$env:PYO3_USE_RAW_DYLIB='0'` sehingga linker dapat menggunakan import library dari instalasi CPython. Variabel ini berlaku pada proses build. Agen berikutnya dapat membuka PowerShell baru, memeriksa `rustup show active-toolchain`, `rustc -V` dan `cargo -V`, lalu memakai opsi tersebut ketika membangun wheel pada konfigurasi yang sama. Distribusi untuk versi Python lain memerlukan validasi wheel tersendiri. [Rustup untuk Windows](https://rust-lang.github.io/rustup/installation/windows.html) · [Pilihan linking PyO3](https://pyo3.rs/main/building-and-distribution.html)

## Batas modul dan kontrak data

- Titik integrasi internal berada sesudah pemilihan rekaman sesuai sesi dan rentang, sebelum ringkasan menggabungkan keadaan node dengan data spasial dan hardware. Python menangani serial/BLE, logger, SQLite, cache, redaksi, HTTP/SSE, dan ekspor. Browser menerima struktur ringkasan yang sama. Daemon Raspberry Pi menggunakan pymavlink secara independen.
- Antarmuka Python yang perlu dipertahankan adalah `reconstruct_latest(records) -> (states, run)`. Kirim satu batch per analisis lewat PyO3. Untuk percobaan awal, bentuk batch dari kolom yang dibaca fungsi beserta objek node/snapshot dan field tambahan yang diteruskan ke hasil. Simpan ordinal masukan untuk memecahkan urutan waktu yang sama. Masukkan biaya pemilihan kolom, konversi, dan pembuatan objek hasil ke waktu pengujian.
- Python menentukan representasi waktu lokal berzona dan perilaku fallback dari implementasi acuan. Samakan pemilihan run, urutan tiga node, status telemetri, identitas payload, boot dan sequence. Pertahankan field tambahan, nilai null, angka nol, tanda data turunan, serta kondisi ambigu saat beberapa boot mempunyai sequence yang sama. Fungsi batch bersifat murni dan tidak memegang koneksi SQLite atau mengirim perintah ke perangkat.
- Kemas ekstensi privat menggunakan Maturin dalam mode release dan uji wheel pada interpreter serta arsitektur laptop target. Impor ekstensi bersifat opsional. Instalasi Python biasa harus tetap dapat membuka arsip dan menggunakan semua fitur. Bila wheel tidak tersedia, jalankan implementasi Python. Jadikan pemilihan implementasi eksplisit pada lingkungan uji agar agen dapat mengulang perbandingan.

## Bukti yang diperlukan sebelum aktivasi

1. Dengan sesi, filter, dan urutan input identik, bandingkan hasil Python saat ini, Python teroptimasi, dan Rust. Periksa struktur lengkap, identitas serta urutan, termasuk metadata yang tidak dikenali. Jalankan seluruh 53 tes yang menjadi baseline audit. Tambahkan kasus pembeda khusus untuk tie waktu, putar ulang jam penerima, boot hilang/ambigu, duplikat, snapshot tanpa payload, dan identitas node yang tidak cocok.
2. Bandingkan respons HTTP/SSE, CSV/JSON/HTML, rekonstruksi setelah crash, PDR/PLR/Throughput, GNSS tanpa fix, segmen grafik dan provenance. Untuk replay, verifikasi jumlah masukan valid, jumlah yang terindeks, serta jumlah yang tercakup pada ringkasan terakhir. Jalankan Python dan Rust secara bergantian pada salinan yang sama. Pengujian RF dan driver fisik memerlukan sesi lapangan tersendiri.
3. Ukur 30 interaksi hangat/dingin, lima impor/ekspor besar serta dua replay 1× dan 5×. Laporkan p95 sampai pembaruan grafik, CPU proses, working set, ukuran payload, serta waktu konversi. Lanjutkan ke aktivasi hanya jika hasil fitur setara dan keuntungan dibanding Python teroptimasi melampaui variasi antarpengulangan pada laptop target. Jika Python mencapai anggaran satu detik, dokumentasikan hasil tersebut sebelum menambah beban pemeliharaan wheel.
4. Aktifkan awalnya hanya pada lingkungan uji melalui satu pilihan konfigurasi. Pemulihan menggunakan implementasi Python pada permintaan berikutnya melalui konfigurasi dan restart lokal. Format rekaman, skema SQLite, dan bentuk API merupakan kontrak kompatibilitas selama evaluasi. Perubahan pada radio atau firmware merupakan pekerjaan terpisah.

Panduan teknis tersedia pada [PyO3](https://pyo3.rs/main/performance.html), [distribusi wheel](https://pyo3.rs/main/building-and-distribution.html) dan [Maturin](https://www.maturin.rs/).

## Pengukuran indeks sesi SQLite, 2 Desember 2026

Indeks pada `records(session_id)` memungkinkan SQLite membaca baris suatu sesi menurut ID langsung dari indeks (ID merupakan alias rowid). Pada salinan arsip berisi 7.985 rekaman, EXPLAIN QUERY PLAN mengonfirmasi langkah pengurutan sementara hilang. Dua salinan diuji bergantian dengan satu pemanasan dan 30 pengulangan per kondisi. Urutan dan isi hasil baca identik. Ringkasan JSON menghasilkan satu hash yang sama untuk kedua kondisi.

| Tahap | Sebelum, median / p95 (ms) | Sesudah, median / p95 (ms) |
|---|---:|---:|
| Baca JSON terurut dari SQLite | 110,96 / 128,94 | 43,50 / 49,86 |
| Hitung ringkasan dari awal, redaksi, serialisasi dan gzip | 923,99 / 1.129,15 | 858,97 / 1.076,47 |
| Salin dan commit 200 rekaman lewat INSERT SELECT | 22,61 / 27,93 | 13,59 / 17,47 |

Ukuran snapshot setelah pembuatan indeks bertambah 2.809.856 byte. Uji tulis mencakup pemilihan 200 baris terurut dari sesi yang sama, sehingga waktunya mencakup manfaat pada sisi baca. Biaya tulis capture fisik belum diukur. Cache halaman OS dapat tetap hangat. Profil terpisah menunjukkan reconstruct_latest memakai 25,3% waktu fungsi summarize. Penyebut ini hanya mencakup analisis backend. Pengukuran kali ini belum mengulang replay sampai render browser. Ambang 30% untuk migrasi Rust dan target pembaruan live satu detik masih memerlukan bukti pada jalur lengkap.

## Implementasi akselerator Rust `cdylib`, perbaikan bug, dan hasil uji, 2 Desember 2026

### Ringkasan arsitektur yang diterapkan

Alih-alih mengikat ke ABI CPython melalui wheel PyO3/Maturin (yang sensitif terhadap perubahan versi interpreter seperti Python 3.15), akselerator diimplementasikan sebagai library dinamis C-ABI v1 (`dashboard/rust_accel`, `crate-type = ["cdylib"]`) yang dimuat secara opsional oleh `dashboard/backend/app/accel.py` melalui `ctypes`:

- **Aktivasi dan fallback aman**: Biner hasil build diletakkan di `dashboard/backend/app/_native/sanchar_accel.dll` (tidak di-commit ke Git). Lingkungan dapat memilih mesin secara eksplisit lewat `SANCHAR_ENGINE=auto|rust|python`, dan `/api/health` melaporkan field `"engine"`. Bila biner tidak ada, jalur pure-Python tetap berjalan identik.
- **Deserialisasi zero-copy berbasis `serde` + tanpa overhead `IndexMap`**: Percobaan awal berbasis `serde_json::Value` + `preserve_order` justru lebih lambat dari Python teroptimasi (`972,86 ms` vs `562,62 ms`). Refaktor ke struct pinjaman (`FastRecord<'a>`, `LatestHint<'a>`, `CsvRowBorrowed<'a>`) dengan pemindaian NDJSON tunggal di Rust dan array terurut untuk `ugvs`/`uavs` memangkas alokasi serta waktu komputasi secara signifikan.
- **Optimalisasi Python & frontend yang menyertai**:
  - `store.py`: penambahan `idx_records_session_node`, pragma `cache_size=-16384` dan `temp_store=MEMORY`, pelacakan `change_seq`/`notify_change`, penghapusan 53 subquery `COUNT(*)` berkorelasi lewat `LEFT JOIN`, serta pembacaan blob NDJSON mentah langsung (`iter_raw_blobs`, `fetch_summary_bundle`) + cache inkremental `(count, max_id)`.
  - `latest_state.py`, `parsers.py`, `analysis.py`: caching hasil parse `wall_time`, penundaan `payload_values()`/`strict_json()` ke pemenang node final (`<=3`), single-pass bucketing pada QoS/SiK/distance/duration.
  - `capture.py`, `server.py`, `app.js`: flush indeks `0,25 s`, SSE berbasis event (`wait_for_change`), kompresi gzip level-5 CPython untuk ringkasan/sesi, redaksi dengan precheck regex rahasia, cache `/api/sessions` berbasis `(change_seq, 5s bucket)`, serta penghentian fetch `/api/sessions` berulang di frontend saat berpindah antar-sesi yang sudah dikenal.

### Bug yang ditemukan dan diperbaiki

1. **`dashboard/backend/app/server.py` (crash parameter query BLE)**: Endpoint `/api/ble/devices` membaca `float(query["timeout"][0])`, padahal `query` sudah diratakan menjadi string tunggal sehingga pengindeksan `[0]` salah (berisiko `ValueError`/`TypeError` bila parameter dua digit atau parsing salah satu digit). Diperbaiki menjadi `float(query["timeout"])`.
2. **`dashboard/backend/app/ble_transport.py` (busy-spin CPU 100%)**: Loop pembacaan `BleLineStream.read()` melakukan polling rapat saat buffer kosong tanpa mekanisme tunggu event, memboroskan CPU pada sesi BLE. Diganti dengan `threading.Condition` yang memberi sinyal pada `on_notify`, `on_disconnect`, dan `close()`.
3. **Konsistensi urutan output `ugvs`/`uavs` & string JSON**: Penghapusan `preserve_order` di `rust_accel` sempat mengurutkan kunci map secara leksikografis. Diselesaikan dengan mengekspor daftar terurut (`ugvs`, `uavs`) dari Rust dan menyusun map akhir di `analysis.py`.

### Kompilasi dan cara verifikasi

```powershell
cargo build --release --manifest-path dashboard/rust_accel/Cargo.toml
Copy-Item dashboard/rust_accel/target/release/sanchar_accel.dll dashboard/backend/app/_native/sanchar_accel.dll -Force
cargo test --manifest-path dashboard/rust_accel/Cargo.toml
$env:SANCHAR_ENGINE = "rust"; python -m unittest discover -s dashboard/backend/tests -v
$env:SANCHAR_ENGINE = "python"; python -m unittest discover -s dashboard/backend/tests -v
```

### Pengukuran sebelum dan sesudah (salinan terisolasi & benchmark sintetis)

Seluruh pengukuran dilakukan pada salinan snapshot terisolasi (`audit_snapshot.py`) dan beban sintetis (`benchmark.py`). Paritas keluaran diverifikasi identik pada **159/159** kombinasi (`53` sesi nyata × `3` filter), ekspor JSON `0` perbedaan, serta ekspor CSV sesi terbesar `7.985` rekaman identik byte-per-byte (`18.425.838` byte).

| Pengukuran (sesi arsip besar `7.985` rekaman) | Baseline pasca-indeks | Python teroptimasi | Rust `cdylib` (`rust_accel`) |
|---|---:|---:|---:|
| `large.http.cold` median / p95 (`ms`) | `858,97 / 1.076,47` | `630,72 / 899,81` | `490,88 / 526,06` |
| `large.http.cold` CPU / peak working set | — | `609,38 ms` / `128,2 MiB` | `484,38 ms` / `114,5 MiB` |
| `large.http.warm` median (`ms`) | — | `16,66` | `16,60` |
| `large.summary` median / p95 (`ms`) | `812–907` (awal) | `541,41 / 680,83` | `406,60 / 428,36` |
| `large.export.csv` median / CPU (`ms`) | `2.452,8` (baseline) | `1.767,06 / 1.734,38` | `429,89 / 421,88` |
| `benchmark.py` `8.000` rekaman `analysis_seconds` | — | `0,483 s` | `0,208 s` |
| `benchmark.py` `100.000` rekaman `analysis_seconds` | — | `5,559 s` | `1,243 s` |

Pengukuran tambahan pada snapshot dan browser live (`127.0.0.1:8765`, engine `rust`):

- **Simulasi live 1× + SSE**: `25` rekaman terindeks dengan `14` event SSE terkirim selama `2,88 s` (`capture_cpu_ms = 328,12 ms`).
- **Chrome CDP (`cdp_perf_probe`)**: muat awal `606 ms` (`/api/sessions` `68,1 ms`), pindah ke sesi terbesar `822 ms` (vs baseline awal `931 ms`), bandingkan dua sesi terbesar `879 ms` (vs baseline awal `1.340 ms`), pencarian Data Explorer `149 ms` (vs baseline awal `420 ms`), pindah ke seluruh `10` tampilan maksimal `197 ms`, `0` error konsol/halaman/jaringan.
- **Regresi penuh & kualitas UI**: `53/53` unittest backend (`rust` & `python`), `6/6` unittest `raspi5_uav`, `5/5` `cargo test`, `npm --prefix dashboard/frontend run check` bersih, `impeccable detect` mengembalikan `[]`, serta tiga skrip Chrome QA (`browser_qa.mjs`, `sanchar_qa.mjs`, `runtime_regression_qa.mjs`) lulus dengan `runtimeErrors: []`.
