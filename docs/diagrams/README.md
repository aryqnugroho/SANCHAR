# BAB 3 System Architecture & Protocol Diagrams (IEEE Format)

Direktori ini berisi seluruh gambar teknis pendukung **Bab 3 (Desain Sistem)** untuk Buku Proyek Akhir (*Program Studi Sarjana Terapan Teknik Telekomunikasi, PENS*), disusun dengan bahasa Inggris teknis berstandar IEEE/publikasi ilmiah menggunakan **draw.io Desktop CLI** dan ikon vektor identik dari antarmuka web (`dashboard/frontend/icons.js`).

> **Catatan Ruang Lingkup Arsitektur (Stage 2):**  
> Alur komunikasi nirkabel berhenti pada **UAV-01** sebagai **titik akhir penerima udara (*RX-Only Aerial Receiver Endpoint*)** dengan antarmuka Wi-Fi dan Bluetooth dinonaktifkan. Perangkat lunak **SANCHAR** diposisikan sebagai **alat bantu monitoring lokal, perekaman data, dan evaluasi *Quality of Service* (QoS)** (*Local Telemetry & Link-Quality Analysis Suite*) yang terhubung melalui satu port diagnostik USB-UART (`115200 bps`) ke UGV **atau** UAV-01—bukan sebagai *cloud server* eksternal di hilir UAV.

---

## 1. Katalog Gambar & Pemetaan Sub-Bab Penulisan

| Gambar | File Sumber (`.drawio`) | Ekspor Vektor (`.pdf`) | Ekspor Raster 3× (`.png`) | Pemetaan Bab 3 (`KaidahPenulisanBab3_PA`) |
| :--- | :--- | :--- | :--- | :--- |
| **Fig. 3.1** | [`fig3-1-system-topology.drawio`](./fig3-1-system-topology.drawio) | [`fig3-1-system-topology.drawio.pdf`](./pdf/fig3-1-system-topology.drawio.pdf) | [`fig3-1-system-topology.drawio.png`](./png/fig3-1-system-topology.drawio.png) | **3.1 Deskripsi Solusi** & **3.2.1 Gambaran Sistem** (Topologi fisik dual-hop WSN–UGV–UAV dan tap diagnostik SANCHAR) |
| **Fig. 3.2** | [`fig3-2-system-block-diagram.drawio`](./fig3-2-system-block-diagram.drawio) | [`fig3-2-system-block-diagram.drawio.pdf`](./pdf/fig3-2-system-block-diagram.drawio.pdf) | [`fig3-2-system-block-diagram.drawio.png`](./png/fig3-2-system-block-diagram.drawio.png) | **3.2.1 Gambaran Sistem** & **3.2.3 Alat dan Bahan** (Dekomposisi fungsional 4 tier perangkat keras & firmware) |
| **Fig. 3.3** | [`fig3-3-system-flowchart.drawio`](./fig3-3-system-flowchart.drawio) | [`fig3-3-system-flowchart.drawio.pdf`](./pdf/fig3-3-system-flowchart.drawio.pdf) | [`fig3-3-system-flowchart.drawio.png`](./png/fig3-3-system-flowchart.drawio.png) | **3.2.1 Desain Proses** & **3.2.5 Teknik Pemrosesan Data** (*Flowchart* akuisisi, *buffering*, *chunked SiK TX*, validasi CRC-32, dan pencatatan SANCHAR) |
| **Fig. 3.4** | [`fig3-4-packet-frame-structure.drawio`](./fig3-4-packet-frame-structure.drawio) | [`fig3-4-packet-frame-structure.drawio.pdf`](./pdf/fig3-4-packet-frame-structure.drawio.pdf) | [`fig3-4-packet-frame-structure.drawio.png`](./png/fig3-4-packet-frame-structure.drawio.png) | **3.2.4 Metode Pengumpulan Data** & **3.2.5 Desain Paket/Frame** (Enkapsulasi UDP `:5005`, frame `@SIK|<CRC32>|<JSON>`, *pacing* 512 B XRAM, dan skema serial USB) |

Semua file ekspor PDF dan PNG dibuat dengan opsi `--embed-diagram` (`-e`), sehingga tetap dapat dibuka dan disunting ulang secara langsung di aplikasi draw.io Desktop maupun `app.diagrams.net`. Untuk membangun ulang seluruh gambar secara deterministik, jalankan:

```powershell
py -3.14 docs/diagrams/generate_diagrams.py
```

---

## 2. Definisi Akademis & Peran Aplikasi Web SANCHAR

Agar penguji dan pembaca Buku PA memahami posisi sistem secara tepat tanpa menganggap **SANCHAR** sekadar label merek tanpa fungsi, berikut penjelasan konteks akademisnya:

- **Identitas Teknis:** **SANCHAR** adalah **perangkat lunak stasiun darat berbasis web (*Local Web-Based Telemetry & Link-Quality Analysis Suite*)** yang berfungsi sebagai **instrumen akuisisi, pengarsipan, visualisasi, dan evaluasi kinerja komunikasi (*dual-hop QoS*)** secara luring (*offline-capable*, berjalan pada `localhost`).
- **Fungsi Utama dalam Sistem WSN–UGV–UAV:**
  1. **Antarmuka Pengambilan Data Tunggal (*Single-Port USB-UART Capture*):** Membaca aliran serial `115200 bps` dari salah satu perangkat yang sedang diuji—**UGV-01** (`TELEMETRY_JSON:` / `SYSTEM_JSON:`) atau **UAV-01** (`UAV_JSON:`)—dengan deteksi peran otomatis.
  2. **Rekam Jejak & Pengarsipan Eksperimen (*Raw Spool, CSV & SQLite Store*):** Menyimpan log mentah, tabel telemetri per-node, serta `sik_telemetry.csv` guna menjamin *auditability* dan *reproducibility* data pengujian.
  3. **Komputasi & Validasi QoS Lintas-Hop (*Dual-Hop QoS & Cross-Check Engine*):** Menghitung secara terpisah per `boot_id` / `ugv_boot_id` nilai **Packet Delivery Ratio (PDR)**, **Packet Loss Ratio (PLR)**, **Throughput** (bukan *goodput*), **Inter-Arrival Time (IAT)** / *Jitter*, galat CRC-32/*framing*, kondisi tautan (`CONNECTED`/`DEGRADED`/`DISCONNECTED`), korelasi **Wi-Fi RSSI–PDR** (`Pearson r`, `Spearman ρ`, `R²`), serta menyatakan **One-Way Delay (OWD) = NOT MEASURED** ketika sinkronisasi waktu UTC antar perangkat tidak tersedia.
  4. **Generator Grafik Publikasi (*Academic Figure Studio*):** Mengekspor kurva dan metrik eksperimen menjadi gambar standar jurnal ilmiah (PDF vektor FontType 42, PNG 600 DPI, SVG, EPS, serta potongan kode LaTeX).

---

## 3. Padanan Istilah Standar Akademik (Bahasa Indonesia ↔ Inggris/IEEE)

- *Wireless Sensor Network (WSN)* — Jaringan Sensor Nirkabel (`Node 1 SHM`, `Node 2 STABILITY`, `Node 3 VICTIM`)
- *Mobile Ground Relay / Gateway* — Relai / Gerbang Bergerak Darat (**UGV-01**, `ESP32-S3`)
- *RX-Only Aerial Receiver Endpoint* — Titik Akhir Penerima Udara Hanya-Terima (**UAV-01**, `ESP32 DevKit V1`, Wi-Fi/BT nonaktif)
- *IEEE 802.11 b/g/n SoftAP & UDP/IPv4* — Tautan *Hop 1* (`192.168.11.1:5005`, `1 Hz`)
- *Sub-GHz 433 MHz FHSS/GFSK Telemetry Link* — Tautan *Hop 2* Radio SiK (`433.050–434.800 MHz`, 20 kanal, `64 kbps`, `20 dBm`, `NETID=80`, `ECC=1`)
- *Non-Blocking Chunked UART Transmission* — Mekanisme pengiriman bertahap (`120 B / 65 ms`, jeda antar-frame minimum `700 ms`) untuk mencegah luapan penyangga XRAM `512 B` pada transceiver HM-TRP
- *IEEE 802.3 CRC-32 Frame Integrity Check* — Validasi integritas payload melalui frame `@SIK|<CRC32_8HEX>|<JSON>\n`
- *Throughput (bit/s)* — Seluruh metrik laju data efektif menggunakan istilah **Throughput** (istilah *Goodput* tidak digunakan)

---

## 4. Contoh Pemanggilan di LaTeX (`docs/laporan/latex/`)

```latex
\begin{figure*}[t]
  \centering
  \includegraphics[width=\textwidth]{../../diagrams/pdf/fig3-1-system-topology.drawio.pdf}
  \caption{Topologi sistem komunikasi dual-hop WSN--UGV--UAV dan antarmuka diagnostik lokal SANCHAR.}
  \label{fig:system-topology}
\end{figure*}
```
