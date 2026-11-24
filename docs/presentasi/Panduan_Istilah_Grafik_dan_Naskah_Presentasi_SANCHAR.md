# Panduan Istilah Teknis, Cara Membaca Grafik, Naskah Presentasi, dan Bank Jawaban Tanya Jawab — SANCHAR

Dokumen ini merupakan panduan pendamping lengkap untuk mempresentasikan [Presentasi_Hasil_Pengujian_SANCHAR.pptx](file:///d:/PA-WSN-UGV-UAV/docs/presentasi/Presentasi_Hasil_Pengujian_SANCHAR.pptx) secara sistematis dan meyakinkan di hadapan dosen penguji atau forum seminar akademik.

---

## Bagian 1 — Glosarium Lengkap Istilah Teknis

### 1.1 Konsep Dasar: Degradasi, Buffer, dan Hop

| Istilah | Arti Sederhana & Konteks di Sistem SANCHAR |
| :--- | :--- |
| **Degradasi** | Penurunan kualitas atau keandalan kinerja komunikasi secara bertahap atau tajam akibat bertambahnya jarak, penghalang fisik (**NLOS**), interferensi, atau melemahnya sinyal radio/Wi-Fi. Contoh nyata pada presentasi: saat RSSI Wi-Fi turun di bawah **−88 dBm**, **PDR** turun tajam ke **9,6%–59,8%** dan *jitter* meningkat menjadi **213–1.609 ms** (*Slide 9*). |
| **Buffer** | Memori penyangga sementara untuk menampung data sebelum diproses, ditulis ke penyimpanan, atau dikirim lewat antarmuka dengan kecepatan berbeda. Di sistem **SANCHAR** terdapat **3 jenis buffer**: <br>1. **Latest-State RAM Buffer (UGV):** memori 3 slot di RAM ESP32-S3 yang menyimpan paket JSON valid terakhir dari Node 1, Node 2, dan Node 3 agar data tetap tersedia walaupun node terputus sementara.<br>2. **FreeRTOS MicroSD Queue (UGV):** antrean berkapasitas record hingga **4.096 B** agar proses tulis kartu SD (`FULL_LOG`) berjalan di *task* terpisah tanpa memblokir penerimaan Wi-Fi maupun pengiriman SiK.<br>3. **XRAM Serial Buffer HM-TRP (Radio SiK):** memori internal modul radio sebesar **512 B**; karena `RTSCTS=0` dan `ECC=1`, pengiriman frame `615–670 B` sekaligus akan meluap (*overflow*) di sekitar byte ke-533, sehingga UGV memecah pengiriman per **120 B tiap 65 ms** (*Slide 6*). |
| **Hop** | Satu segmen lompatan transmisi nirkabel langsung dari pengirim ke penerima berikutnya. SANCHAR memakai arsitektur **dua-hop**:<br>• **Hop 1 (`WSN → UGV`):** Node 1 (`SHM`), Node 2 (`STABILITY`), dan Node 3 (`VICTIM`) mengirim UDP ke `UGV-01` melalui Wi-Fi SoftAP `2,4 GHz` (port UDP `5005`).<br>• **Hop 2 (`UGV → UAV`):** `UGV-01` meneruskan ringkasan status node terbaru dalam frame `@SIK\|<CRC32>\|<JSON>\n` ke `UAV-01` (*RX-only*) melalui radio telemetry **Holybro SiK 433 MHz**. |

---

### 1.2 Metrik QoS & Kualitas Sinyal RF

| Istilah | Rumus / Satuan & Makna Operasional di SANCHAR |
| :--- | :--- |
| **PDR** (*Packet Delivery Ratio*) | **Rasio keberhasilan pengiriman paket** dalam jendela observasi per sesi boot (`boot_id` / `ugv_boot_id`):<br>`PDR = (unique_RX / (seq_max − seq_min + 1)) × 100%`.<br>Nilai `100%` berarti seluruh nomor urut (`seq`) dalam jendela observasi berhasil diterima tanpa ada yang hilang. |
| **PLR** (*Packet Loss Ratio*) | **Persentase paket hilang** dalam jendela observasi:<br>`PLR = 100% − PDR`.<br>Jika PDR bernilai `99,46%` pada uji UAV 5,42 menit (183 dari 184 frame), maka PLR-nya adalah `0,54%` (tepat 1 frame hilang pada `seq 79`). |
| **Throughput** | **Laju penyampaian muatan bersih efektif** yang diterima valid, dihitung sebagai total **bit** payload unik dibagi total **detik** durasi observasi aktual (`bit/s` atau `kbps`). Istilah ini wajib digunakan secara konsisten di seluruh sistem (baik Hop 1 maupun Hop 2). Contoh: pada Hop 1 pasca-GNSS Throughput per node adalah **4,26–5,37 kbps**, sedangkan pada uji UAV Hop 2 stabil di **2,93–2,95 kbps**. |
| **IAT** (*Inter-Arrival Time*) | **Selang waktu kedatangan antara dua paket valid berurutan** (satuan `ms`). Di Node WSN interval kirim disetel `1.000 ms`, sehingga pada kondisi nominal median IAT Hop 1 sangat presisi (**999–1.000 ms**). Pada Hop 2 (`round-robin` antar-node dengan jeda minimum `700 ms` dan *chunking* UART + *polling* `ATI7`), median IAT tercatat **1.559 ms**. |
| **Jitter** (`iat_jitter_ms`) | **Variasi selisih dua nilai IAT berurutan**, yaitu `\|IAT_k − IAT_{k−1}\|` (satuan `ms`). Metrik ini mengukur kestabilan keteraturan waktu kedatangan paket (*inter-arrival variation*, bukan variasi delay satu arah RFC 3393). Pada kondisi Wi-Fi stabil median jitter hanya **36–75 ms**, tetapi membengkak ke **213–1.609 ms** saat sinyal marginal (`< −88 dBm`). |
| **RSSI** (*Received Signal Strength Indicator*) | **Indikator kekuatan sinyal terima** dalam satuan **`dBm`** (skala logaritmik negatif: **makin mendekati `0 dBm`, sinyal makin kuat**).<br>• Wi-Fi Hop 1: `−55 dBm` (sangat kuat/jarak dekat), `−80 dBm` (ambang batas `usable_mask` UGV), `−88` s.d. `−93 dBm` (sangat lemah/zona degradasi).<br>• SiK 433 MHz Hop 2 (dari `ATI7`): dihitung lewat rumus `dBm = raw / 1,9 − 127`. Nilai uji dekat berkisar `−11,2` s.d. `−21,2 dBm` (sangat kuat), sementara saat putus turun hingga `−115 dBm`. |
| **Noise Floor** | **Tingkat derau latar belakang (noise)** pada kanal radio dalam **`dBm`**. Semakin negatif (misal `−100,7` s.d. `−116,5 dBm`), lingkungan RF semakin bersih. |
| **SNR** (*Signal-to-Noise Ratio*) | **Selisih antara kekuatan sinyal terima (`RSSI`) dan derau latar (`Noise Floor`)** dalam **`dB`**: `SNR = RSSI − Noise`. Contoh pada uji UAV 5,42 menit: RSSI `−21,2 dBm`, Noise `−100,7 dBm` → SNR `≈ 78,9 dB` (margin tautan sangat tinggi). Saat putus di `20261120_160127`, SNR turun ke `−0,5 dB`. |
| **EMA** (*Exponential Moving Average*) | **Filter perata bergerak eksponensial** untuk menghaluskan fluktuasi sesaat RSSI Wi-Fi agar ambang kelayakan tidak mudah berkedip akibat pantulan sinyal (*multipath*). Di firmware UGV (`Config::RSSI_EMA_ALPHA = 0,25`), pembacaan awal langsung memakai `EMA = RSSI_pertama`, lalu setiap polling `1 detik` diperbarui dengan rumus:<br>`EMA_baru = (0,25 × RSSI_terkini) + (0,75 × EMA_lama)`.<br>**Contoh praktis:** Jika `EMA_lama = −78 dBm` lalu ada satu lonjakan sesaat turun ke `−86 dBm`, `EMA_baru` baru bergeser menjadi `(0,25 × −86) + (0,75 × −78) = −80,0 dBm` — tidak langsung jatuh palsu oleh *noise* sesaat, tetapi tetap responsif dalam `3–4 detik` saat UGV benar-benar menjauh. |
| **OWD** (*One-Way Delay*) | Selisih waktu tempuh satu arah dari saat paket dikirim pengirim hingga tiba di penerima. Karena ketiga node, UGV, dan UAV belum memiliki sinkronisasi jam UTC (`tx_ts_utc_ms = 0`, `time_sync_valid = false`), **OWD tidak pernah dihitung dan berstatus `NOT MEASURED`**. |

---

### 1.3 Arti Status pada Sistem SANCHAR (`STALE` dan Lainnya)

#### A. Status Kesegaran Data di *Latest-State RAM Buffer* UGV (`data_state`)
UGV memisahkan secara tegas **status koneksi fisik Wi-Fi** dan **status kesegaran data di RAM**:
1. **`UNAVAILABLE`**: Sejak UGV menyala (*boot*), UGV belum pernah menerima satu pun paket telemetri valid dari node tersebut.
2. **`AVAILABLE`**: Cache RAM node sudah menerima paket valid terbaru berumur **kurang dari 3.000 ms (`< 3 detik`)**.
3. **`STALE`**: Cache RAM sudah pernah berisi data valid, **tetapi tidak menerima `seq` baru yang valid selama `≥ 3 detik`**.
   - **Poin Kritis untuk Ditonjolkan:** Saat status berubah menjadi `STALE`, **payload JSON terakhir di RAM TIDAK dihapus**. Begitu node terhubung kembali dan mengirim `seq` lebih baru, status otomatis kembali `AVAILABLE` dan cache diperbarui. Pada sesi `20261111_041826_445878`, seluruh **27 transisi `STALE`** terbukti mempertahankan payload Node 2 (`377 B`) tetap utuh.

#### B. Cara Kerja Wi-Fi Zone Monitor (`link_state`, Bitmask, Debounce, & `zone_id`)
Wi-Fi Zone Monitor berjalan di UGV untuk membaca komposisi node yang terhubung ke SoftAP `UGV_CLUSTER_01` secara periodik dan memutuskan apakah tautan masing-masing node masih layak pakai. **Alur kerjanya terdiri atas 5 langkah setiap `1.000 ms` (`1 Hz`):**

1. **Polling Daftar Stasiun SoftAP & Pemetaan IP Statis:** setiap `1 detik`, UGV memanggil `esp_wifi_ap_get_sta_list()` dan `esp_netif_get_sta_list()`, mencocokkan IP statis node (`192.168.11.11` = Node 1, `.12` = Node 2, `.13` = Node 3), lalu mengambil `rssiDbm` sisi Access Point (`link_state` = `CONNECTED`, `DISCONNECTED`, atau `UNKNOWN`).
2. **Hitung `RSSI EMA` per Node:** bila node sedang terasosiasi, UGV memperbarui `rssi_ema_dbm` memakai bobot `α = 0,25` (`25%` data baru + `75%` histori EMA sebelumnya).
3. **Bentuk Bitmask Asosiasi (`connected_mask` / `raw_zone_id`):** setiap node menyumbang 1 bit biner (**Node 1 = bit 0 / nilai `1`**, **Node 2 = bit 1 / nilai `2`**, **Node 3 = bit 2 / nilai `4`**), sehingga kombinasinya membentuk tepat **8 zona (`0–7`)**:

| `zone_id` | Biner `(N3 N2 N1)` | `zone_label` | Node Terasosiasi |
| :---: | :---: | :--- | :--- |
| **`0`** | `000` | `NO_NODE` | Tidak ada node terhubung |
| **`1`** | `001` | `NODE1_ONLY` | Node 1 (`SHM`) saja *(target Fase A skenario E2)* |
| **`2`** | `010` | `NODE2_ONLY` | Node 2 (`STABILITY`) saja |
| **`3`** | `011` | `NODE1_NODE2` | Node 1 & Node 2 *(target Fase B skenario E2)* |
| **`4`** | `100` | `NODE3_ONLY` | Node 3 (`VICTIM`) saja |
| **`5`** | `101` | `NODE1_NODE3` | Node 1 & Node 3 |
| **`6`** | `110` | `NODE2_NODE3` | Node 2 & Node 3 *(target Fase C skenario E2)* |
| **`7`** | `111` | `ALL_NODES` | Ketiga node terhubung bersamaan |

4. **Konfirmasi *Debounce* (`ZONE_CONFIRM_POLLS = 2`):** hasil sesaat (`raw_zone_id`) **tidak langsung mengganti `zone_id`**. Jika `observedMask` berbeda dari `currentZoneId`, ia ditampung sebagai `candidateZoneId` (`poll = 1`). Hanya apabila pola yang sama bertahan selama **`2` polling berturut-turut (`≈ 2 detik`)**, barulah `zone_id` resmi berubah dan UGV langsung memancarkan event **`zone_transition`** serta **`cluster_snapshot`** (tetap menyertakan payload terakhir node yang baru terputus). Mekanisme ini mencegah transisi palsu (*flapping*) ketika sinyal berada di tepi jangkauan.
5. **Filter Kelayakan Sinyal (`usable_mask`):** berbeda dengan `connected_mask` (yang hanya melihat asosiasi Wi-Fi), bit node pada `usable_mask` baru bernilai `1` bila memenuhi **3 syarat sekaligus**: (a) terasosiasi (`CONNECTED`), (b) data buffer segar (`AVAILABLE`, umur `< 3 detik`), **dan** (c) **`rssi_ema_dbm ≥ −80 dBm`**. Inilah alasan pada *Slide 9* node bisa tercatat `CONNECTED` namun tidak masuk `usable_mask` saat PDR anjlok di `< −88 dBm`.

> **Batasan Penting untuk Presentasi:** Wi-Fi Zone Monitor adalah **klasifikasi asosiasi cakupan dan kelayakan tautan Wi-Fi**, **bukan** estimasi koordinat posisi maupun trilaterasi *indoor positioning*, karena RSSI tetap dipengaruhi pantulan dinding (*multipath*), orientasi antena, dan penghalang.

#### C. Status Tautan SiK Radio Hop 2 (`link_state` UAV & `sik_rf_state` UGV)
- Pada **UAV-01** (berdasarkan umur frame valid terakhir `last_rx_age_ms`):
  - **`WAITING`**: Belum ada satu frame valid pun yang masuk sejak UAV boot.
  - **`CONNECTED`**: Frame valid terakhir berumur `< 4.500 ms` (`< 4,5 detik`).
  - **`DEGRADED`**: Tidak ada frame valid selama `4.500–8.999 ms` (toleransi singkat jeda polling `ATI7` UGV atau gangguan sesaat).
  - **`DISCONNECTED`**: Tidak ada frame valid selama `≥ 9.000 ms` (`≥ 9 detik`).
- Pada **UGV-01** (`sik_rf_state` via polling periodik `ATI7`):
  - **`CONNECTED`**: Radio lokal mendeteksi `remote_rssi > 0` dan `pkts > 0` dari radio pasangan di UAV.
  - **`DISCONNECTED`**: Radio pasangan tidak terdeteksi (hanya derau latar `SNR ≈ 0 dB` dan `remote_rssi = null`).

#### D. Status Penyimpanan, Framing, GNSS, dan Validasi
- **MicroSD (`sd_status`):** `sd_ready = true/false` (kartu berhasil di-mount dan siap tulis), `sd_queue_dropped` (jumlah record yang gagal masuk antrean saat kartu tidak siap/penuh), `sd_write_errors` (error penulisan I/O ke kartu).
- **Framing UAV (`sik_rx`):** `ACCEPTED` (header `@SIK|`, panjang, CRC-32, dan skema JSON valid), `CRC_ERROR` (checksum 32-bit tidak cocok akibat korupsi bit di udara), `FRAMING_ERROR` / `FRAME_OVERFLOW` (delimiter rusak atau frame melampaui batas buffer).
- **GNSS (`data.gnss`):** `fix_valid = true/false`, `fix_type = "NO_FIX" | "2D" | "3D"` (pada Node 3 di `20261120_160127`, tercapai **85,1% `2D` fix** dengan **5 satelit**).
- **Validasi Logger vs Firmware (`qos_validation_status`):** `MATCH` berarti perhitungan PDR/counter Python cocok dengan firmware UGV dalam batas toleransi `0,5` poin persentase; `REVIEW_DIFFERENCE` muncul misalnya saat terjadi selisih pembulatan atau penangkapan jendela sesi awal.

---

### 1.4 Satuan `B` di Presentasi: **Byte (`B`) vs bit (`b`)**

Dalam seluruh slide dan diagram **SANCHAR**, perbedaan huruf kapital dan huruf kecil bersifat baku:

| Simbol | Arti | Nilai | Dipakai di Presentasi untuk Apa? |
| :---: | :--- | :---: | :--- |
| **`B`** *(huruf besar)* | **Byte** | `1 B = 8 bit` | **Ukuran paket, frame, dan kapasitas memori/buffer:**<br>• Payload UDP Hop 1: `367–431 B` (pre-GNSS) & `594–670 B` (post-GNSS)<br>• Frame SiK Hop 2: `sik_node` `571–670 B`, `sik_hb` `269–354 B`<br>• Kapasitas XRAM radio HM-TRP: `512 B` (dipecah `120 B`/chunk)<br>• Antrean MicroSD FreeRTOS: `4.096 B` (`4 KiB`)<br>• Estimasi muatan server Bab III: `2.033–2.055 B` (1 klaster) & `3.982–4.026 B` (2 klaster) |
| **`b`** *(huruf kecil)* | **bit** | `1/8 Byte` | **Laju transfer data (*Throughput* dan kecepatan udara):**<br>• Satuan Throughput: `bit/s` atau `kbps` (*kilobit per detik*, `1 kbps = 1.000 bit/s`)<br>• Laju udara radio SiK (`S2`): `64 kbps` (`64.000 bit/s` ≈ `8.000 B/s` sebelum overhead FEC/TDMA)<br>• Throughput Hop 1: `2,86–3,44 kbps` (pre-GNSS) & `4,26–5,37 kbps` (post-GNSS)<br>• Throughput Hop 2 UAV (5,42 mnt): `2,95 kbps` (`≈ 369 B/detik` data unik) |

> **Tips praktis saat presentasi:** Apabila menyebut angka berakhiran **`B` besar** (contoh: *"ukuran paket sekitar 670 B"*), selalu baca dengan **"byte"** (*"enam ratus tujuh puluh byte"*). Apabila menyebut **`kbps`** atau **`bit/s`**, baca dengan **"kilobit per detik"** (*"dua koma sembilan lima kilobit per detik"*).

---

## Bagian 2 — Cara Membaca Seluruh 12 Grafik & Diagram (Slide 4–15)

Gunakan panduan visual ini saat menunjuk layar (*laser pointer* atau kursor) agar audiens langsung menangkap pesan ilmiah setiap gambar dalam 5–10 detik.

### Slide 4 — Diagram Arsitektur Dua-Hop SANCHAR (`fig01_architecture.png`)
- **Cara baca (dari kiri ke kanan, lalu ke bawah):**
  1. Mulai dari **kotak kiri (Bagian 1):** tunjuk tiga kotak node sensor (`Node 1 SHM`, `Node 2 STABILITY`, `Node 3 VICTIM`), masing-masing ber-IP statis `192.168.11.11–13` dan dilengkapi GPS `NEO-6M`.
  2. Ikuti **panah biru ke tengah (Hop 1):** komunikasi Wi-Fi `2,4 GHz` (`UDP:5005`) menuju **kotak tengah (Bagian 2: `UGV-01 ESP32-S3`)** yang memiliki 4 modul internal: SoftAP+UDP, Latest-State RAM & Zone Monitor, MicroSD `FULL_LOG`, dan GPS `NEO-M8N`.
  3. Ikuti **panah oranye tebal ke kanan (Hop 2):** modul radio SiK `433 MHz` (`57600 baud`, `64 kbps`, frame `@SIK|CRC32`) dengan pengiriman bertahap `120 B/65 ms` menuju **kotak kanan (Bagian 3: `UAV-01 ESP32 DevKit V1`)** yang berjalan **RX-only tanpa Wi-Fi/BT**.
  4. Tunjuk **garis putus-putus ke bawah (Bagian 4):** hanya **satu** kabel USB laptop yang aktif memantau pada satu waktu (`UGV COM31` **atau** `UAV COM35`) ke **SANCHAR Web Dashboard**.

### Slide 5 — Anatomi Kontrak Paket Data (`fig02_packet_anatomy.png`)
- **Cara baca (dari atas ke bawah, Panel A → B → C):**
  - **Panel A (Hop 1 UDP):** perhatikan empat blok berwarna yang menunjukkan struktur JSON aditif hingga batas `1.024 B`; **diagram batang horizontal di bawahnya** memperlihatkan langsung lonjakan ukuran dari `367–431 B` (biru, pre-GNSS) menjadi `594–670 B` (oranye, setelah penambahan blok `data.gnss` sebesar `+225–249 B`).
  - **Panel B (Log Internal UGV):** dua kotak biru membedakan aliran data telemetri node (`TELEMETRY_JSON`) dan log status/kesehatan sistem (`SYSTEM_JSON`).
  - **Panel C (Hop 2 Frame SiK):** ikuti urutan pembungkusan frame `@SIK|` → `CRC32_8HEX|` (oranye, pendeteksi error) → `JSON Payload` (`571–670 B` untuk `sik_node` atau `269–354 B` untuk heartbeat) → `\n`, yang diurai UAV menjadi output `UAV_JSON:`.

### Slide 6 — Mekanisme Buffer & Chunked TX Pacing (`fig03_buffer_pacing.png`)
- **Cara baca (Panel A alur + Panel B kurva XRAM):**
  - **Panel A (atas):** UDP RX masuk ke `SequenceTracker`, lalu menyuplai cache **3-Slot Latest-State RAM**, yang memberi umpan ke **Zone Monitor (1 Hz)** dan **FreeRTOS MicroSD Writer (`4.096 B`)**.
  - **Panel B (bawah):** sumbu **X** adalah waktu transmisi UART per frame (`ms`), sumbu **Y** adalah okupansi buffer **XRAM radio (`B`)**. Garis horizontal titik-titik oranye di `512 B` adalah batas kapasitas XRAM modul HM-TRP. **Bandingkan dua kurva:**
    - Kurva **putus-putus oranye** (*Tanpa Pacing*): menanjak lurus menembus garis `512 B` dan meluap sekitar byte ke-533.
    - Kurva **garis zig-zag biru navy** (*Chunked TX 120 B / 65 ms*): naik turun stabil **selalu di bawah `240 B`** (aman jauh di bawah batas `512 B`, `0` byte hilang).

### Slide 7 — Cakupan Korpus Pengujian 19 Sesi (`fig04_test_corpus.png`)
- **Cara baca:**
  - Sumbu **X** mengelompokkan 19 folder pengujian secara kronologis menjadi 4 tahap (dari `10–11 Nov` hingga `23 Nov`); sumbu **Y** menunjukkan jumlah baris/record yang berhasil dikumpulkan.
  - Batang **biru gelap (`#1F4E79`)** = paket UDP (`WSN → UGV`), batang **biru muda (`#2E75B6`)** = record SiK (`UGV/UAV`).
  - **Arahkan perhatian ke kotak kuning kanan atas:** tertera total keseluruhan korpus (`19 folder sesi`, `8.143 paket UDP`, `5.597 sampel zona`, `4.572 record SiK`, dan `412 snapshot`). Perhatikan transisi dari Tahap 1 (hanya Hop 1, `0` record SiK) ke Tahap 2–4 di mana link udara SiK dan UAV mulai mendominasi.

### Slide 8 — Kinerja PDR Hop 1 pada Kondisi Nominal (`fig05_hop1_nominal.png`)
- **Cara baca:**
  - Sumbu **X** menampilkan 4 sesi uji nominal (`Baseline 10 Mnt`, `Baseline E1 Bab IV`, `Uji Jarak Dekat`, dan `Uji Post-GNSS`); tiap kelompok memiliki 3 batang warna berbeda untuk Node 1, 2, dan 3. Sumbu **Y** adalah **PDR (%)** (diperbesar antara `60%–108%` agar perbedaan kecil tetap terlihat).
  - Garis **putus-putus horizontal di `95%`** adalah target keandalan nominal. Tampak pada 3 kelompok pertama seluruh node konsisten di **95,4%–100%**.
  - **Tunjuk kotak kuning dengan panah ke Node 3 di kelompok ke-4:** pada sesi post-GNSS (`23 Nov 14:55`), ukuran paket bertambah (`640–657 B`) sehingga **Throughput naik menjadi `4,26–5,37 kbps/node`**, sementara Node 3 turun ke `80,5%` semata karena RSSI-nya berada di `−87 dBm` (mendekati zona marginal).

### Slide 9 — Korelasi Kekuatan Sinyal Wi-Fi (RSSI) vs PDR (`fig06_rssi_vs_pdr.png`)
- **Cara baca:**
  - Sumbu **X** = Median Wi-Fi RSSI di sisi AP UGV (`−95` di kiri = paling lemah, menuju `−52 dBm` di kanan = paling kuat). Sumbu **Y** = **PDR observasi (`0%–108%`)**. Tiap titik mewakili satu sesi aktif `(node_id, boot_id)` dari total **40 pengamatan** (`bulat` = Node 1, `kotak` = Node 2, `segitiga` = Node 3).
  - **Tunjuk garis vertikal putus-putus di `−80 dBm`:** di sebelah kanan garis ini (`−80` s.d. `−55 dBm`), titik-titik menumpuk datar di **96%–100% PDR**. Inilah justifikasi empiris aturan `usable_mask ≥ −80 dBm`.
  - **Tunjuk area berarsir oranye di kiri (`< −88 dBm`) dan kotak anotasi kuning:** begitu RSSI turun di bawah `−88 dBm`, titik menyebar jatuh drastis ke **9,6%–59,8% PDR** (*cliff effect*), meskipun Wi-Fi masih tercatat `CONNECTED`.

### Slide 10 — Ketahanan Antrean MicroSD & Retensi Cache STALE (`fig07_buffer_sd_reliability.png`)
- **Cara baca (2 panel):**
  - **Panel A (atas, grafik batang horizontal):** membandingkan kesiapan `sd_ready (%)` dan jumlah `drop antrean`. Batang biru penuh (`100%`) pada `Stage 1–2 Normal` membuktikan **169/169 sampel siap dengan 0 drop**. Tiga batang di bawahnya (`20 Nov 16:01`, `16:46`, `23 Nov 16:24`) memperlihatkan saat kartu SD gagal ter-mount, antrean mencatat drop (`725` s.d. `3.935`) secara transparan **tanpa membuat firmware UGV macet**.
  - **Panel B (bawah, batang vertikal):** membandingkan jumlah `Cluster Snapshot` (biru tua) vs `Transisi STALE` (biru muda). **Tunjuk kotak kuning pada sesi `11 Nov 04:18`:** seluruh **27 transisi `STALE`** mempertahankan payload `377 B` Node 2 tetap utuh.

### Slide 11 — Optimasi Kanal RF SiK 433 MHz & Kualitas SNR (`fig08_sik_rf_opt.png`)
- **Cara baca (2 panel):**
  - **Panel A (atas):** membandingkan lebar jarak antar-kanal FHSS pada pita `433,05–434,80 MHz` terhadap garis vertikal **bandwidth GFSK `~76,8 kHz`** (`S2=64 kbps`). Batang oranye (`S10=50, S15=33` → `33,65 kHz`) **jauh lebih sempit dari bandwidth sinyal** sehingga terjadi tumpang tindih kanal dan gagal sinkron. Batang biru (`S10=20, S15=131` → `79,55 kHz`) **lolos melewati garis `76,8 kHz`** sehingga sinkronisasi solid.
  - **Panel B (bawah):** grafik batang vertikal **Median SNR (`dB`)** lintas pengujian. Empat batang pertama menunjukkan SNR tinggi **78,9–87,9 dB**, sedangkan dua batang kanan menunjukkan perbandingan pada uji 26,6 menit saat UAV tersambung (`35,8 dB` median jendela terhubung, puncak `65,8 dB`) vs saat terputus (`−0,5 dB`, warna oranye).

### Slide 12 — Validasi Langsung UAV-01 Selama 5,42 Menit (`fig09_uav_5min_live.png`)
- **Cara baca (sumbu X waktu `0–325 s` dibagi 2 grafik bertumpuk):**
  - **Grafik atas (`Throughput`):** garis biru navy menunjukkan laju transfer yang diterima UAV stabil datar di **2,93–2,95 kbps**. **Tunjuk panah oranye di awal grafik:** hanya ada tepat **1 frame hilang (`seq 79`)** di sekitar detik awal, lalu **kotak kuning kanan atas** menegaskan **183/184 frame diterima (`PDR 99,46%`)** dan pembagian *round-robin* presisi **61/61/61 frame** untuk Node 1, Node 2, dan Node 3.
  - **Grafik bawah (`SNR & RSSI` — sumbu Y ganda):** garis biru solid (dibaca ke **sumbu kiri**) adalah SNR SiK yang terjaga di kisaran **73–83 dB** (median `78,9 dB`); garis oranye putus-putus (dibaca ke **sumbu kanan**) adalah RSSI di sekitar **−21,2 dBm**. Link berstatus **100% `CONNECTED`** sepanjang sesi.

### Slide 13 — Hasil Integrasi GNSS & Profil Uji Panjang 26,6 Menit (`fig10_gnss_anomalies.png`)
- **Cara baca (2 panel):**
  - **Panel A (atas, persentase 2D Fix GNSS):** hanya **Node 3 (`NEO-6M`)** yang memiliki batang biru sepanjang **85,1% (`462/543`, 5 satelit, posisi sekitar PENS Surabaya `−7,2768°, 112,7949°`)**; ketiga unit lainnya masih `0%` karena kendala perangkat/antena, bukan firmware.
  - **Panel B (bawah, timeline `0–1.594 s`):** memperlihatkan sinyal RSSI SiK dari sisi UGV. Area berarsir biru di **`t = 888–1.080 s`** menunjukkan jendela saat UAV nyala dan tersambung (**puncak RSSI `−48,1 dBm`, SNR `65,8 dB`**, garis putus vertikal di `t = 932,5 s` menandai UGV sempat *reboot*), diikuti penurunan mendadak ke `−115 dBm` pada **`t = 1.080,5 s`** saat tautan/daya UAV terputus.

### Slide 14 — Skema Rencana Skenario E2: Mobilitas UGV (`fig11_scenario_e2.png`)
- **Cara baca:**
  - Tiga lingkaran putus-putus melambangkan jangkauan Wi-Fi masing-masing node (`Node 1`, `Node 2`, `Node 3`) yang sengaja dibuat **saling tumpang tindih**.
  - Ikuti **panah gerak UGV** dari kiri ke kanan melewati titik **A → B → C**:
    - **Titik A (Fase A):** UGV hanya di dalam cakupan Node 1 → target **`zone_id = 1`**.
    - **Titik B (Fase B):** UGV di irisan Node 1 & Node 2 → target **`zone_id = 3`**.
    - **Titik C (Fase C):** UGV meninggalkan Node 1 dan masuk irisan Node 2 & Node 3 → target **`zone_id = 6`**, sekaligus memverifikasi waktu **Node 1 berubah menjadi `STALE` (`> 3 s`)**.

### Slide 15 — Skema Rencana Skenario E3 & E4 (`fig12_scenario_e3_e4.png`)
- **Cara baca (2 skema berurutan):**
  - **Skema A (atas, E3 — Variasi Jarak UGV–UAV):** UGV diletakkan **tetap** dengan profil SiK konstan. Jalur atas (**biru, LOS / tanpa penghalang**) menguji jarak meningkat (`Referensi → Titik 1 → Titik 2`), sedangkan jalur bawah (**oranye putus-putus, NLOS / ada penghalang**) menguji jarak setara untuk mencari batas jarak operasi efektif.
  - **Skema B (bawah, E4 — Dua Klaster 6 Node ke Server):** `Klaster 1 (UGV 1: Node 1–3)` pada Giliran 1 dan `Klaster 2 (UGV 2: Node 4–6)` pada Giliran 2 mengirim ringkasan via SiK 433 MHz menuju **UAV-01**, yang menggabungkan identitas 6 sumber dan meneruskannya ke **Server Pusat** guna memverifikasi ukuran paket UTF-8 Bab III (**`2.033–2.055 B`** untuk 1 klaster; **`3.982–4.026 B`** untuk 2 klaster).

---

## Bagian 3 — Naskah Presentasi Siap Ucap (Target Durasi: ± 13 Menit)

> **Catatan Pembawaan:** Jangan membaca teks di kanan slide kata demi kata karena audiens sudah bisa membacanya dalam 3 detik. Gunakan naskah ini sebagai alur narasi lisan yang menjelaskan *mengapa* grafik itu penting dan *apa* maknanya.

### Slide 1 — Pembukaan & Judul *(± 35 detik)*
> *"Assalamu'alaikum warahmatullahi wabarakatuh / Selamat pagi Bapak dan Ibu dosen penguji. Saya Arya Pradhana Nugroho, NRP 2223600011. Hari ini saya akan mempresentasikan hasil evaluasi pengujian perangkat keras langsung serta rencana eksperimen lanjutan Bab IV untuk sistem komunikasi kebencanaan **SANCHAR** — yaitu sistem relai dua-hop **WSN, UGV, dan UAV**.*
> *Hasil utama yang telah kami verifikasi menunjukkan bahwa pada kondisi sinyal nominal, segmen WSN–UGV mencapai PDR di atas 95 hingga 100 persen, dan segmen udara SiK 433 MHz UGV ke UAV telah berhasil divalidasi secara end-to-end dengan PDR hingga 99,46 sampai 100 persen."*

### Slide 2 — Konteks & Latar Belakang Masalah *(± 45 detik)*
> *"Secara operasional, di area bencana yang kehilangan infrastruktur seluler maupun listrik, kami menempatkan tiga jenis node sensor — yaitu pemantau struktur bangunan (`SHM`), stabilitas tanah (`STABILITY`), dan pendeteksian korban (`VICTIM`).*
> *Alih-alih mengirim langsung ke udara dengan daya besar, UGV mengumpulkan data lokal dari ketiga node lewat Wi-Fi, menyimpannya secara persisten, lalu meneruskan ringkasannya ke UAV.*
> *Namun ada dua tantangan teknis utama yang terlihat di sisi kanan: pertama, pergerakan UGV menyebabkan koneksi Wi-Fi ke node bisa putus-sambung (*intermittent*); kedua, radio SiK 433 MHz hanya memiliki laju udara 64 kilobit per detik tanpa hardware flow control, sehingga sangat rentan mengalami luapan buffer jika pengiriman tidak dikendalikan."*

### Slide 3 — Pertanyaan Evaluasi *(± 35 detik)*
> *"Oleh karena itu, evaluasi ini berfokus menjawab satu pertanyaan utama: **sejauh mana sistem relai dua-hop WSN → UGV → UAV mampu mempertahankan PDR, menjaga retensi data saat node terputus, menjamin integritas bit lewat CRC-32, serta siap mengeksekusi skenario lapangan Bab IV?** Pertanyaan ini kami pecah ke dalam tiga aspek evaluasi: kinerja QoS Hop 1, ketahanan buffer dan link RF Hop 2, serta fiksasi posisi GNSS dan rencana uji lanjutan."*

### Slide 4 — Arsitektur Komunikasi Dua-Hop SANCHAR *(± 60 detik)*
> *"Mari kita lihat arsitektur lengkap sistem pada diagram berikut. Di sisi kiri terdapat klaster sensor WSN yang terdiri atas Node 1, 2, dan 3 berbasis ESP32-WROOM-32 yang masing-masing dilengkapi modul GPS NEO-6M. Ketiganya mengirim paket UDP satu kali per detik melalui Wi-Fi 2,4 GHz menuju Access Point pada UGV-01 berbasis ESP32-S3.*
> *Di dalam UGV berjalan empat subsistem secara paralel: penerima UDP dan tracker QoS, **Latest-State RAM Buffer** beserta **Zone Monitor**, penulis log penuh ke **MicroSD via FreeRTOS**, serta GPS **NEO-M8N**.*
> *Selanjutnya pada Hop 2, UGV meneruskan ringkasan node secara bergiliran lewat radio **SiK 433 MHz** menuju **UAV-01**. Penting dicatat bahwa UAV dirancang murni **RX-only** dengan Wi-Fi dan Bluetooth dimatikan total agar hemat daya dan bebas interferensi, sementara laptop memantau satu port USB aktif pada satu waktu melalui Dashboard SANCHAR."*

### Slide 5 — Struktur & Kontrak Paket Data *(± 50 detik)*
> *"Agar data dari ketiga node tetap terlacak lintas dua hop dan tahan terhadap kegagalan transmisi, kami merancang kontrak paket aditif seperti pada diagram di kiri.*
> *Pada Hop 1 (Panel A), penambahan objek `data.gnss` bersifat aditif sehingga ukuran payload UDP naik dari `367–431 byte` menjadi `594–670 byte`, tetap aman di bawah batas `1.024 byte`. Setiap paket menyertakan `boot_id` dan nomor urut `seq` agar perhitungan QoS tidak tercampur ketika perangkat mengalami reset. Karena sinkronisasi jam UTC belum diterapkan, `tx_ts_utc_ms` bernilai nol dan metrik One-Way Delay (OWD) eksplisit kami tandai **`NOT MEASURED`**.*
> *Pada Hop 2 (Panel C), setiap payload ringkas dibungkus header `@SIK|`, checksum **IEEE CRC-32 8 karakter heksadesimal**, dan diakhiri newline — berukuran `571–670 byte` untuk `sik_node` dan `269–354 byte` untuk heartbeat `sik_hb`."*

### Slide 6 — Mekanisme Buffer, Zone Monitor, & Pacing Radio *(± 60 detik)*
> *"Salah satu temuan rekayasa paling krusial ada pada grafik B di kiri bawah. Ketika kami mengirim satu frame `665 byte` secara sekaligus ke radio SiK pada mode `ECC=1` dan tanpa `RTS/CTS`, buffer XRAM internal modul HM-TRP yang hanya berukuran **512 byte** langsung mengalami luapan sekitar byte ke-533, menyebabkan frame di UAV rusak.*
> *Solusinya, kami menerapkan **chunked TX non-blocking**: UGV memecah frame menjadi potongan **120 byte setiap 65 milidetik** dengan jeda antar-frame `700 ms`. Terlihat pada kurva biru navy, okupansi memori radio selalu tertahan **di bawah 240 byte**, sehingga tidak ada satu byte pun yang hilang.*
> *Sementara itu di sisi RAM UGV (Panel A), *Latest-State Cache* 3 slot memastikan saat sebuah node masuk status **`STALE`** karena tidak melapor selama 3 detik atau lebih, payload valid terakhir tetap dipertahankan utuh."*

### Slide 7 — Cakupan Data Pengujian & Metodologi QoS *(± 45 detik)*
> *"Masuk ke bagian evaluasi. Seluruh analisis pada presentasi ini ditarik langsung dari **19 folder sesi perekaman hardware** pada rentang **10 hingga 23 November 2026**, mencakup total **8.143 paket UDP** dan **4.572 record SiK** serta **5.597 sampel pemantauan zona**.*
> *Metodologi perhitungan mengikuti semantik jendela observasi per boot: PDR dihitung dari jumlah `seq` unik dibagi panjang jendela observasi, dan **Throughput** dihitung dari total bit payload unik dibagi durasi sesi dalam detik. Seluruh angka dari firmware juga divalidasi silang menggunakan logger Python."*

### Slide 8 — Hasil QoS Hop 1 pada Kondisi Nominal *(± 50 detik)*
> *"Pada empat sesi pengujian nominal dengan RSSI di atas `−85 dBm`, grafik kiri menunjukkan bahwa seluruh node mampu menjaga **PDR antara 95,4% hingga 100%** dengan **0 paket duplikat** dan median *Inter-Arrival Time* tepat di **999–1.000 ms**.*
> *Secara spesifik, uji stabilitas 10 menit mencatat PDR `99,8%–100%`, sedangkan Baseline E1 Bab IV mencatat `95,4%–100%`. Setelah integrasi GNSS di pengujian 23 November, ukuran paket yang lebih besar menaikkan **Throughput** per node dari kisaran `2,86–3,44 kbps` menjadi **`4,26–5,37 kbps`**."*

### Slide 9 — Efek Ambang Sinyal Wi-Fi & Degradasi Marginal *(± 50 detik)*
> *"Selanjutnya, kami memetakan seluruh **40 pengamatan sesi node-boot** untuk melihat hubungan kekuatan sinyal Wi-Fi terhadap PDR. Garis putus vertikal di **`−80 dBm`** merupakan ambang kelayakan `usable_mask`.*
> *Selama RSSI berada di kanan `−80 dBm` hingga `−85 dBm`, PDR relatif stabil di `95%–100%`. Namun perhatikan area berarsir oranye di kiri: begitu RSSI turun di bawah **`−88 dBm`**, terjadi penurunan tajam (*cliff effect*) hingga **9,6%–59,8% PDR**, diikuti lonjakan median *jitter* dari `36–75 ms` ke `213–1.609 ms` — padahal Wi-Fi node secara logis masih tercatat `CONNECTED`. Temuan ini membuktikan pentingnya membedakan status asosiasi dan status `usable_mask`."*

### Slide 10 — Ketahanan Latest-State Buffer & MicroSD *(± 45 detik)*
> *"Dari sisi keandalan memori dan pencatatan di UGV, Panel A menunjukkan bahwa pada lima sesi normal Stage 1–2, **169 dari 169 sampel `sd_status`** berada dalam kondisi siap dengan **0 antrean terbuang (*drop*) dan 0 error tulis**.*
> *Sebaliknya, saat kartu SD mengalami kendala mounting pada sesi sore tanggal 20 dan 23 November, antrean mencatat drop secara transparan tanpa mengganggu pengiriman Wi-Fi maupun SiK.*
> *Pada Panel B, pengujian putus-sambung tanggal 11 November mencatat tepat **27 dari 27 transisi `STALE`** berhasil mempertahankan payload terakhir Node 2 sebesar `377 byte` secara utuh."*

### Slide 11 — Optimasi RF Hop 2 SiK 433 MHz *(± 55 detik)*
> *"Sekarang kita beralih ke evaluasi **Hop 2 (`UGV → UAV`)** melalui radio SiK 433 MHz. Awalnya, kedua modul gagal sinkron (LED berkedip dan frame terpotong). Seperti tampak pada Panel A, pada pita `433,05–434,80 MHz`, pengaturan awal `S10 = 50` kanal hanya menyisakan lebar kanal **33,65 kHz** — kurang dari setengah bandwidth modulasi GFSK `64 kbps` yang membutuhkan sekitar **76,8 kHz**.*
> *Setelah `S10` diubah menjadi **20 kanal (`79,55 kHz/kanal`)** dan `S15:MAX_WINDOW` dinaikkan ke **131 ms**, ditambah chunking TX `120 B`, link radio langsung terkunci solid. Panel B menunjukkan **median SNR meningkat konsisten pada rentang 78,9 hingga 87,9 dB** dengan noise floor stabil di bawah `−93 dBm`."*

### Slide 12 — Validasi Langsung UAV-01 Selama 5,42 Menit *(± 55 detik)*
> *"Bukti terkuat keberhasilan Hop 2 tampak pada hasil perekaman langsung dari port **UAV-01** tanggal 23 November selama **5,42 menit (`325,4 detik`)**.*
> *Dari `184` frame `sik_node` berukuran `615–670 byte` yang dikirim bergantian oleh UGV, UAV berhasil menerima **`183` frame secara valid**, menghasilkan **PDR 99,46%** dengan hanya `1` paket hilang (`seq 79`) dan `1` error CRC.*
> *Menariknya, mekanisme *round-robin* UGV membagi bandwidth secara presisi sempurna: **Node 1, Node 2, dan Node 3 masing-masing mendapat tepat 61 frame**.*
> *Pada grafik bawah, **Throughput** terjaga datar di **2,93–2,95 kbps** (`IAT 1.559 ms`), **RSSI** rata-rata di **`−21,2 dBm`**, dan **SNR di `78,9 dB`** dengan status `CONNECTED` penuh — melengkapi uji sebelumnya (`100%` PDR di sesi `043933` dan `3,67 kbps` saat uji meja)."*

### Slide 13 — Integrasi GNSS & Pembelajaran Uji Panjang 26,6 Menit *(± 50 detik)*
> *"Untuk integrasi lokasi GNSS, Panel A menunjukkan bahwa pada uji berdurasi `26,6 menit` tanggal 20 November, **Node 3 (`NEO-6M`)** berhasil meraih **85,1% valid 2D fix (`462 dari 543 paket`)** dengan `5 satelit` terkunci di area kampus PENS Surabaya. Tiga modul lainnya belum mendapatkan *fix* murni akibat kendala fisik antena/modul perangkat yang sedang disiapkan.*
> *Pada sesi panjang yang sama (Panel B), kami menemukan dua hal berharga: link SiK sempat tersambung sangat baik (`t = 888–1.080 s`, puncak `−48,1 dBm`, SNR `65,8 dB`) lalu putus mendadak akibat gangguan catu daya UAV, dan UGV mengalami 2 kali reboot. Pengamatan inilah yang langsung menghasilkan **4 perbaikan pada firmware dan dashboard SANCHAR** — termasuk isolasi metrik SiK per `ugv_boot_id` dan pengamanan log serial Wi-Fi."*

### Slide 14 — Rencana Langkah Selanjutnya: Skenario E1 & E2 (Bab IV) *(± 45 detik)*
> *"Berangkat dari hasil evaluasi tadi, tahap pengerjaan berikutnya mengikuti rancangan eksperimen pada **Draf Bab IV**. Pertama, kami akan menuntaskan penyempurnaan **E1** dengan keempat modul GNSS aktif penuh.*
> *Kedua, kami akan mengeksekusi **Skenario E2 (Mobilitas UGV)** seperti diagram di sebelah kiri: ketiga node dipasang tetap membentuk cakupan tumpang tindih, sementara UGV bergerak konstan melewati **Fase A** (Node 1 saja, `zone_id=1`), masuk ke **Fase B** (irisan Node 1 dan 2, `zone_id=3`), lalu ke **Fase C** (irisan Node 2 dan 3, `zone_id=6`). Target Tabel 4.8 adalah mengukur waktu masuk paket valid pertama Node 2 dan Node 3, waktu Node 1 bertransisi `STALE`, serta akurasi ambang `usable_mask −80 dBm`."*

### Slide 15 — Rencana Langkah Selanjutnya: Skenario E3 & E4 (Bab IV) *(± 45 detik)*
> *"Selanjutnya pada **Skenario E3 (Skema A)**, kami akan mengukur jarak efektif link SiK `433 MHz` antara UGV diam dan UAV pada tiga titik jalur **Line-of-Sight (LOS)** dibandingkan dengan titik **Non-Line-of-Sight (NLOS)** berjarak setara, dengan profil radio dan interval kirim tetap konstan untuk melihat batas kerja PDR, SNR, dan error CRC-32.*
> *Terakhir pada **Skenario E4 (Skema B)**, dua klaster (`UGV 1: Node 1–3` dan `UGV 2: Node 4–6`) akan melapor secara bergilir ke UAV untuk diteruskan ke Server Pusat — sekaligus memverifikasi ukuran aktual muatan UTF-8 JSON terhadap estimasi Bab III sebesar **`2.033–2.055 byte`** (1 klaster) dan **`3.982–4.026 byte`** (2 klaster)."*

### Slide 16 — Kesimpulan *(± 40 detik — Biarkan Tampil Selama Tanya Jawab)*
> *"Sebagai kesimpulan, ada empat poin capaian utama yang dapat kami rangkum:*
> *Pertama, arsitektur relai dua-hop WSN–UGV–UAV telah tervalidasi end-to-end dengan pemisahan peran RX-only pada UAV.*
> *Kedua, pada kondisi sinyal nominal, Hop 1 mencatat PDR `95,4%–100%` dan Hop 2 SiK mencapai PDR `99,46%–100%` dengan SNR `78,9–87,9 dB` pasca-optimasi kanal dan pacing TX.*
> *Ketiga, Latest-State RAM Buffer terbukti menjaga `100%` payload saat `STALE`, MicroSD mencatat `0` drop saat siap, dan GNSS Node 3 mencapai `85,1%` 2D fix.*
> *Keempat, rancangan pengujian lapangan Bab IV (**E2, E3, dan E4**) siap dieksekusi untuk menguji mobilitas, batas jarak LOS/NLOS, serta agregasi dua klaster ke server.*
> *Demikian presentasi dari saya. Apabila ada pertanyaan, klarifikasi, atau masukan dari Bapak dan Ibu penguji, silakan disampaikan."*

*(Catatan: Untuk sesi tanya jawab teknis mendalam, gunakan **Slide 18 / Lampiran A** untuk profil register SiK `S0–S15` & pemetaan GPIO, dan **Slide 19 / Lampiran B** untuk angka lengkap 11 sesi pengujian.)*

---

## Bagian 4 — Bank Kata Kunci & Contoh Jawaban Tanya Jawab (Q&A)

| # | Perkiraan Pertanyaan Penguji | Kata Kunci Utama | Contoh Jawaban Lugas (2–3 Kalimat) | Slide Rujukan |
| :---: | :--- | :--- | :--- | :---: |
| **1** | **Mengapa UAV dibuat *RX-only* tanpa Wi-Fi dan tidak langsung menerima dari Node sensor?** | Isolasi interferensi, hemat daya udara, jangkauan 433 MHz, agregasi UGV. | Jika 3 node mengirim langsung ke UAV lewat Wi-Fi `2,4 GHz`, jangkauan terbatas dan UAV harus menyalakan radio Wi-Fi yang boros daya serta rawan konflik frekuensi. Dengan menaruh **UGV sebagai koordinator Wi-Fi + penyimpan MicroSD** dan **UAV sebagai penerima pasif 433 MHz (`RX-only`)**, UAV hemat baterai, bebas interferensi Wi-Fi/BT, dan menjangkau jarak lebih jauh. | Slide 4 & 18 |
| **2** | **Mengapa konfigurasi radio SiK harus diubah ke `S10=20` dan `S15=131`, serta TX dipecah per `120 B`?** | Spasi kanal FHSS vs bandwidth GFSK `76,8 kHz`, *XRAM overflow* `512 B` HM-TRP, tanpa `RTS/CTS`. | Pada pita `433,05–434,80 MHz` (`1.750 kHz`), `S10=50` memberi lebar kanal hanya `33,65 kHz` — lebih sempit dari bandwidth GFSK `64 kbps` (`~76,8 kHz`) sehingga kanal bertabrakan; mengubahnya ke **`S10=20` (`79,55 kHz`)** mengatasi konflik itu. Sementara itu, modul HM-TRP hanya punya buffer serial **512 B** tanpa `RTS/CTS`, sehingga frame `~665 B` harus dipecah per **`120 B / 65 ms`** agar tidak *overflow*. | Slide 6, 11 & 18 |
| **3** | **Bagaimana cara sistem menangani kondisi ketika node sensor mati atau keluar jangkauan saat UGV bergerak?** | *Latest-State RAM Buffer*, status `STALE ≥ 3 s`, retensi payload utuh, transisi `AVAILABLE`. | UGV menyimpan cache 3 slot di RAM. Jika tidak ada `seq` baru selama **`≥ 3 detik`**, status node berubah menjadi **`STALE`**, namun **payload JSON valid terakhir tidak dihapus** (terbukti `27/27` retensi `377 B` utuh pada uji 11 Nov). Saat node kembali masuk jangkauan dan mengirim `seq` lebih tinggi, status otomatis pulih ke `AVAILABLE`. | Slide 6 & 10 |
| **4** | **Mengapa pada RSSI `−89 dBm` Wi-Fi masih tertulis `CONNECTED`, tetapi PDR anjlok hingga di bawah 50%?** | Asosiasi manajemen vs paket data UDP, `connected_mask` vs `usable_mask` (`−80 dBm`), *retry* MAC/jitter. | Beacon asosiasi Wi-Fi dikirim pada laju dasar paling tahan banting sehingga status SoftAP masih `CONNECTED`, namun paket data UDP mengalami banyak kegagalan lapisan fisik/MAC di bawah **`−88 dBm`**. Karena itu kami menambahkan filter **`usable_mask` dengan syarat EMA RSSI `≥ −80 dBm`** dan status `AVAILABLE` untuk menandai apakah data node masih andal dipakai. | Slide 9 |
| **5** | **Mengapa nilai *One-Way Delay* (OWD) ditulis `NOT MEASURED`, bukan dihitung dari selisih waktu terima dikurangi waktu kirim?** | Belum ada sinkronisasi jam UTC (`NTP/PPS`), *clock drift* `millis()`, integritas metrik ilmiah. | Jam internal ESP32 pada node, UGV, dan UAV hanya memakai `millis()` lokal sejak boot, belum tersinkronisasi UTC (`tx_ts_utc_ms = 0`, `time_sync_valid = false`). Menghitung selisih dua jam yang berbeda referensi akan menghasilkan delay palsu (bahkan negatif); sesuai prinsip integritas pengukuran, **OWD dibiarkan `NOT MEASURED`** dan waktu kedatangan dievaluasi melalui **IAT dan Jitter**. | Slide 5 & 7 |
| **6** | **Pada sesi UAV `5,42` menit (`20261123_145629`), mengapa ada 1 paket hilang (`seq 79`) dan 1 CRC error?** | Gangguan kanal udara sesaat, efektivitas proteksi IEEE CRC-32, PDR `99,46%`. | Pada kanal RF nyata `433 MHz`, satu gangguan sesaat memicu kerusakan bit yang langsung terdeteksi oleh **checksum IEEE CRC-32** sebagai `1` CRC error dan dibuang agar data korup tidak masuk ke log/dashboard. Dari `184` frame, **`183` diterima utuh sempurna (PDR `99,46%`)** dengan distribusi presisi **61 frame untuk tiap node**. | Slide 12 |
| **7** | **Bagaimana cara menghitung Throughput dan apa bedanya dengan kecepatan `64 kbps` pada radio SiK?** | Payload unik bersih per durasi observasi (`bit/s`) vs *raw air rate* (overhead `@SIK`, CRC, ECC, *guard time*). | `64 kbps` adalah *air data rate* mentah di udara. **Throughput** yang kami laporkan (**`2,95 kbps`** pada uji UAV dan **`4,26–5,37 kbps`** per node pada Hop 1) adalah laju bit **muatan JSON valid yang benar-benar diterima aplikasi** per detik, sudah memperhitungkan *interval kirim*, *chunking `120 B`*, jeda antar-frame `700 ms`, `Golay FEC (ECC=1)`, serta *polling* `ATI7`. | Slide 5, 7 & 12 |
| **8** | **Apakah sistem UGV akan *hang* atau berhenti meneruskan ke UAV apabila kartu MicroSD rusak atau gagal di-mount?** | *Task isolation* FreeRTOS, non-blocking queue, `sd_ready=false`, bukti empiris sesi `160127` & `164652`. | Tidak. Pencatatan MicroSD berjalan pada *task* FreeRTOS tersendiri melalui antrean non-blocking. Pada uji `20261120_160127` dan `164652` ketika kartu SD gagal siap (`sd_ready=false`), UGV memang mencatat `sd_queue_dropped` secara transparan, namun **penerimaan UDP WSN dan penerusan SiK ke UAV tetap berjalan normal tanpa terhenti**. | Slide 6 & 10 |
| **9** | **Mengapa pada pengujian GPS, baru Node 3 (`85,1%` fix) yang mengunci posisi sementara Node 1, Node 2, dan UGV masih 0%?** | Kendala perangkat keras/antena GNSS eksternal (`NEO-6M` / `NEO-M8N`), bukan *bug* firmware parser. | Parser NMEA (`gnss_nmea.h`) yang terpasang pada ketiga node identik dan telah tervalidasi bekerja baik melalui keberhasilan **Node 3 mengunci `462/543` fix (`5 satelit`, PENS Surabaya)**. Tiga modul lainnya belum mendapat *fix* pada pengujian tersebut karena faktor kondisi modul/antena penerima saat uji meja dalam ruangan. | Slide 13 |
| **10** | **Apakah perubahan GPS menambah ukuran paket hingga membebani link SiK 433 MHz?** | Ukuran aditif `+225–249 B`, total frame SiK `615–670 B` (masih di bawah `SIK_MAX_FRAME_LEN = 832 B`), tetap lancar di chunk `120 B`. | Penambahan `data.gnss` memang menaikkan paket UDP menjadi `594–670 B`, sedangkan frame SiK `sik_node` hanya meneruskan ringkasan esensial sehingga total panjangnya `615–670 B` (jauh di bawah batas parser `832 B`). Dengan `chunked TX 120 B / 65 ms`, uji UAV 5,42 menit pasca-update tetap mencapai **PDR `99,46%`**. | Slide 5 & 12 |
| **11** | **Apa saja variabel yang dikendalikan pada rencana eksperimen lapangan Bab IV (`E2`, `E3`, `E4`) agar perbandingannya adil (*fair*)?** | Kecepatan konstan UGV (`E2`), parameter SiK/antena/interval identik (`E3`), jadwal giliran terpisah antar klaster (`E4`). | Pada **E2**, UGV digerakkan melewati tiga zona tumpang tindih untuk mengamati waktu transisi `zone_id` dan `STALE`. Pada **E3**, perbandingan **LOS vs NLOS** dilakukan pada jarak setara dengan mempertahankan profil radio (`S0–S15`), orientasi antena, jenis payload, dan jendela observasi identik. Pada **E4**, **UGV 1 dan UGV 2** mengirim secara bergiliran guna menguji agregasi 6 sumber tanpa tabrakan kanal (*collision*). | Slide 14 & 15 |
| **12** | **Bagaimana cara memverifikasi bahwa perhitungan QoS di dashboard/Python tidak berbeda dari firmware UGV?** | Sinkronisasi kontrak `SequenceTracker` 32-bit per `boot_id`, cross-check `qos_validation_status = MATCH`, rekap Lampiran B. | Baik firmware maupun skrip logger Python mengimplementasikan logika jendela `SequenceTracker` 32-bit identik per `(node_id, boot_id)` dengan status audit `MATCH` apabila selisihnya di bawah `0,5%`. Rekapitulasi lengkap seluruh angka per sesi dapat langsung diperiksa pada tabel **Lampiran B (Slide 19)**. | Slide 7 & 19 |
| **13** | **Mengapa Wi-Fi Zone Monitor memakai EMA (`α = 0,25`) dan *debounce* `2` polling, serta apakah `zone_id` berarti posisi UGV?** | Peredam *multipath* `α=0,25`, anti-*flapping* `2 s`, klasifikasi asosiasi vs bukan trilaterasi posisi. | `EMA α = 0,25` menghaluskan lonjakan RSSI sesaat akibat *multipath* sebelum dievaluasi terhadap batas `usable_mask −80 dBm`, sementara *debounce* `2×` memastikan perubahan `zone_id` (`0–7`) baru tercatat jika bertahan selama dua siklus polling (`≈ 2 detik`). Penting ditegaskan bahwa **`zone_id` adalah klasifikasi cakupan asosiasi Wi-Fi (`bitmask`), bukan sistem *indoor positioning* atau trilaterasi koordinat**. | Slide 6, 9 & 14 |
