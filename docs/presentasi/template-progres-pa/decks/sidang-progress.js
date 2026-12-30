/* Preset 1: Sidang Progres Proyek Akhir PENS (14 Slide Utama + 2 Lampiran Q&A)
 * Data terverifikasi dari docs/laporan/typst/progress-report/ (Bab 1–4).
 * Aturan wajib: selalu "Throughput" (bukan istilah terlarang), OWD = NOT MEASURED.
 */
(function () {
  "use strict";

  window.PENS_DECKS["sidang-progress"] = {
    id: "sidang-progress",
    label: "Sidang Progres PA",
    title: "Sidang Progres Proyek Akhir — Sistem Komunikasi UAV–UGV Kebencanaan",
    headerInst: "PENS · D4 Teknik Telekomunikasi",
    sections: ["Konteks", "Arsitektur", "Implementasi", "Hasil Uji", "Evaluasi & Rencana", "Lampiran"],
    navTabs: [
      { label: "Sampul", index: 0 },
      { label: "Konteks", index: 1 },
      { label: "Progres", index: 2 },
      { label: "Arsitektur", index: 3, activeOn: [3, 4] },
      { label: "Implementasi", index: 5 },
      { label: "Hasil Uji", index: 6, activeOn: [6, 7, 8, 9, 10] },
      { label: "Evaluasi", index: 11 },
      { label: "Penutup", index: 12 },
      { label: "Pustaka", index: 13 },
      { label: "Lampiran A1", index: 14, secondary: true },
      { label: "Lampiran A2", index: 15, secondary: true },
    ],
    slides: [
      /* 01 — Cover */
      {
        layout: "cover",
        badge: "Sidang Progres Proyek Akhir",
        eyebrow: "Progres Bab 1–4 · Evaluasi Dual-Hop WSN → UGV → UAV",
        title: "Sistem Komunikasi Antara Unmanned Aerial Vehicle (UAV) dan Unmanned Ground Vehicle (UGV) untuk Koordinasi Respons Kebencanaan",
        lead: "Evaluasi arsitektur komunikasi dual-hop Wi-Fi 2,4 GHz UDP dan radio telemetri Holybro SiK 433 MHz berbasis rekaman perangkat keras aktual.",
        institution: "Politeknik Elektronika Negeri Surabaya",
        department: "Departemen Teknik Elektro · Sarjana Terapan Teknik Telekomunikasi",
        authorLabel: "Mahasiswa Penyusun",
        author: "Arya Pradhana Nugroho",
        authorId: "NRP. 2223600011",
        advisors: [
          { name: "Dr. Ir. Prima Kristalina, M.T.", id: "NIP. 196505251990032001", role: "Pembimbing 1" },
          { name: "Febby Ronaldo, S.Tr.T., M.Tr.Kom.", id: "NIP. 199802142025061009", role: "Pembimbing 2" },
        ],
        dateLabel: "Tahun",
        dateValue: "2026",
        location: "Surabaya, Indonesia",
        notes:
          "Pembukaan sidang progres (maks. 30 detik).\nSampaikan judul resmi Proyek Akhir, fokus komunikasi dual-hop WSN–UGV–UAV, serta ruang lingkup progres saat ini (Bab 1–4 telah terkompilasi dan diuji pada 8 sesi lapangan terkurasi).",
      },

      /* 02 — Konteks & Rumusan Masalah */
      {
        layout: "two-col",
        section: "Konteks",
        kicker: "Latar Belakang & Ruang Lingkup",
        title: "Infrastruktur darat yang lumpuh saat bencana menuntut relai dual-hop WSN–UGV–UAV tanpa jaringan tetap.",
        fragmentSteps: true,
        columns: [
          {
            eyebrow: "Permasalahan Lapangan",
            title: "Celah Komunikasi & Kebutuhan Sistem",
            items: [
              {
                lead: "Akses terputus:",
                text: "Banjir, longsor, dan gempa sering melumpuhkan jaringan tetap sehingga koordinasi awal melambat.",
              },
              {
                lead: "Batas daya simpul WSN:",
                text: "Pengiriman langsung jarak jauh tidak efisien; UGV berperan sebagai relai bergerak di permukaan darat.",
              },
              {
                lead: "Peluang LOS udara:",
                text: "UAV pada pita sub-GHz 433 MHz memperluas jangkauan tanpa bergantung pada jaringan seluler.",
              },
              {
                lead: "Celah uji terpadu:",
                text: "Validasi langsung dua lompatan Wi-Fi UDP → SiK 433 MHz dengan audit kualitas lintas hop masih terbatas.",
              },
            ],
          },
          {
            eyebrow: "Batasan & Fokus Kajian",
            title: "Ruang Lingkup Proyek Akhir",
            items: [
              {
                lead: "Satu klaster aktif:",
                text: "3 simpul WSN (SHM, STABILITY, VICTIM) mengirim JSON v1 setiap 1 detik ke UGV-01.",
              },
              {
                lead: "UAV receive-only:",
                text: "ESP32 DevKit V1 memverifikasi frame CRC-32 dengan Wi-Fi dan Bluetooth dimatikan permanen.",
              },
              {
                lead: "Fokus protokol:",
                text: "Identitas `node_id`/`boot_id`, RAM buffer terkini, penjadwalan round-robin, dan pacing 120 B / 65 ms.",
              },
              {
                lead: "Proyeksi lanjutan:",
                text: "Integrasi 2 klaster, SiK Gateway, dan Cloud Server diposisikan sebagai rancangan pengembangan (E4).",
              },
            ],
          },
        ],
        strip: {
          text: "Disiplin metrik: evaluasi memakai **PDR**, **PLR**, **Throughput**, **IAT**, RSSI/SNR (`ATI7`), dan galat CRC/framing. Nilai **OWD** selalu dilaporkan sebagai `NOT MEASURED` karena jam antarperangkat belum tersinkronisasi UTC.",
        },
        notes:
          "Tekankan 2 poin utama: (1) mengapa harus dual-hop (WSN hemat daya, UGV dekat lokasi, UAV punya jalur LOS 433 MHz), dan (2) batasan tegas agar penguji tidak menuntut kalibrasi sensor fisik atau sinkronisasi OWD UTC.",
      },

      /* 03 — Status Progres & Milestone */
      {
        layout: "kpi-grid",
        section: "Konteks",
        kicker: "Ringkasan Eksekutif Progres",
        title: "Empat subsistem inti telah beroperasi di lapangan dengan 90,3 menit rekaman terkurasi lintas delapan sesi.",
        kpis: [
          {
            label: "Arsip Terkurasi",
            value: "8",
            countTo: 8,
            unit: "sesi",
            dotTone: "blue",
            sub: "5.415,35 s (90,3 menit) · dari 26 total sesi SQLite",
          },
          {
            label: "PDR Hop 1 Optimal",
            value: "98,27",
            countTo: 98.27,
            decimals: 2,
            unit: "%",
            dotTone: "teal",
            sub: "E1 stabil · 455 pkt valid · −54 s/d −66 dBm (3 Des)",
          },
          {
            label: "PDR Hop 2 LOS Optimal",
            value: "99,22",
            countTo: 99.22,
            decimals: 2,
            unit: "%",
            dotTone: "teal",
            sub: "E3 6 m · 253/255 frame · >98,9% hingga med 48,4 m",
          },
          {
            label: "Framing Error (≤48 m)",
            value: "0",
            countTo: 0,
            unit: "frame",
            dotTone: "teal",
            sub: "Penyangga HM-TRP 512 B bebas luapan (120 B/65 ms)",
          },
        ],
        milestoneTitle: "Peta Kemajuan Komponen Utama",
        milestoneMeta: "Status per Progres Bab 1–4",
        milestones: [
          { name: "3 Simpul WSN (N1–N3)", status: "Selesai", tone: "teal", pct: 100, desc: "SHM, STABILITY, VICTIM · IP `.11`–`.13`, port `4210`–`4212`." },
          { name: "UGV-01 Relai ESP32-S3", status: "Berjalan", tone: "amber", pct: 85, desc: "SoftAP, RAM buffer, SiK TX, OTA LittleFS. MicroSD perlu uji FAT32." },
          { name: "UAV-01 SiK Receiver", status: "Berjalan", tone: "amber", pct: 80, desc: "Dekoder `@SIK|` + CRC-32 siap. Sesi `UAV_JSON:` murni dijadwalkan." },
          { name: "Dashboard Web Lokal SANCHAR", status: "Selesai", tone: "teal", pct: 95, desc: "Capture UART, analisis Rust/Python, peta GNSS, OTA Wi-Fi." },
          { name: "Laporan Progres Bab 1–4", status: "Selesai", tone: "teal", pct: 100, desc: "58 hlm Typst, Tabel 4.1–4.11, Gambar 4.1–4.8, 9/9 metrik bahasa." },
          { name: "Validasi Akhir (NLOS & E4)", status: "Perlu Data", tone: "danger", pct: 20, desc: "Menunggu uji NLOS, fase diskret E2, & UGV-02 dua klaster." },
        ],
        source: "Sumber: Rekapitulasi `dashboard.sqlite3` dan Laporan Progres Bab 4 (28 Nov, 30 Nov, 3 Des 2026).",
        notes:
          "Berikan gambaran jujur di awal: sistem sudah hidup end-to-end dan laporan Bab 1–4 sudah lengkap dengan data nyata, namun 3 area validasi akhir (MicroSD FAT32, UAV_JSON murni, dan NLOS/E4) masih terbuka.",
      },

      /* 04 — Arsitektur Dual-Hop */
      {
        layout: "figure-insight",
        section: "Arsitektur",
        kicker: "Desain Sistem (Bab 3)",
        title: "Pemisahan pita Wi-Fi 2,4 GHz di darat dan radio SiK 433 MHz ke udara menjaga relai tetap tangguh.",
        figure: "assets/figures/fig3-2-system-block-diagram.png",
        figureTop: true,
        caption: "Gambar 3.2 — Diagram blok ruang lingkup sistem komunikasi dual-hop WSN–UGV–UAV.",
        insightTitle: "Aliran Data End-to-End",
        metrics: [
          { label: "Hop 1 (WSN → UGV)", value: "Wi-Fi 2,4 GHz" },
          { label: "Hop 2 (UGV → UAV)", value: "SiK 433 MHz" },
        ],
        insights: [
          {
            lead: "Hop 1 (UDP `:5005`):",
            text: "Tiga simpul statis `.11`–`.13` mengirim payload `594`–`657 B` setiap 1 s ke SoftAP `UGV_CLUSTER_01` kanal 6.",
          },
          {
            lead: "Validasi & Buffer UGV-01:",
            text: "Pelacakan nomor urut per `(node_id, boot_id)` dengan Latest-State RAM Buffer dan antrean MicroSD FreeRTOS.",
          },
          {
            lead: "Hop 2 (Frame `@SIK|`):",
            text: "Format `@SIK|<CRC32_8HEX>|<JSON>\\n` dikirim ke UAV-01 mode receive-only tanpa Wi-Fi/Bluetooth.",
          },
        ],
        callout: {
          label: "Mengapa Dual-Band?",
          tone: "blue",
          text: "Pemisahan 2,4 GHz (pengumpulan lokal) dan 433 MHz (tautan udara) meniadakan interferensi antarlompatan.",
        },
        source: "Sumber: Laporan Progres Bab 3 (Gambar 3.2 & konfigurasi firmware aktif).",
        notes:
          "Jelaskan arah data dari kiri ke kanan: 3 node sensor → UGV-01 sebagai relai cerdas (bukan sekadar repeater) → UAV-01 RX-only → USB UART laptop untuk perekaman SANCHAR.",
      },

      /* 05 — Mitigasi Tabrakan & Pacing 512 B */
      {
        layout: "figure-insight",
        section: "Arsitektur",
        kicker: "Mitigasi Tabrakan & Perlindungan Penyangga",
        title: "Pemecahan paket 120 byte tiap 65 ms mencegah luapan penyangga serial 512 byte pada radio SiK.",
        figure: "assets/figures/fig3-5-collision-mitigation-pacing.png",
        figureRatio: "1.52fr 1fr",
        caption: "Gambar 3.5 — Skema mitigasi tabrakan 3 lapis & chunked TX pacing.",
        insightTitle: "Mekanisme Perlindungan 3 Lapis",
        metrics: [
          { label: "Ukuran Potongan", value: "120 B / 65 ms" },
          { label: "Spasi Kanal FHSS", value: "79,5 kHz" },
        ],
        insights: [
          {
            lead: "Akar masalah HM-TRP:",
            text: "Dengan `RTSCTS=0` dan `ECC=1`, pengiriman utuh `>512 B` (frame `615`–`665 B`) meluapkan `rx_buf` sekitar byte 533.",
          },
          {
            lead: "Chunked TX non-blocking:",
            text: "`stepSiKTxDrain` memecah frame menjadi potongan `120 B` tiap `65 ms` dengan jeda antar-frame `700 ms`.",
          },
          {
            lead: "Profil 433 MHz 20 kanal:",
            text: "`S10=20`, `S15=131` pada `433,050`–`434,800 MHz` menghasilkan spasi 79,5 kHz (> lebar pita GFSK ~76,8 kHz).",
          },
        ],
        callout: {
          label: "Integritas Frame",
          tone: "teal",
          text: "Poling non-blocking `ATI7` membaca RSSI/Noise/SNR sambil keluar via `ATO`; CRC-32 menyaring paket rusak di UAV.",
        },
        source: "Sumber: Laporan Progres Bab 3 (`S0`–`S15` identik pada UGV & UAV; lihat Lampiran A1).",
        notes:
          "Bagian ini sering ditanyakan penguji terkait kendala nyata di lapangan. Jelaskan angka konkret: payload 615–665 B > 512 B rx_buf HM-TRP, sehingga pacing 120 B/65 ms menjadi solusi arsitektural utama.",
      },

      /* 06 — Implementasi Aplikasi Web Lokal SANCHAR */
      {
        layout: "demo-split",
        section: "Implementasi",
        kicker: "Perangkat Lunak Evaluasi & Pemeliharaan",
        title: "Aplikasi web lokal SANCHAR mengotomatisasi perekaman serial, audit QoS lintas hop, dan pembaruan OTA.",
        screens: [
          {
            src: "assets/figures/fig3-sanchar-topology.png",
            caption: "Topologi live SANCHAR: status 3 simpul WSN, UGV-01, tautan SiK 433 MHz, dan UAV-01.",
          },
          {
            src: "assets/figures/fig3-sanchar-map.png",
            caption: "Peta lintasan GNSS UGV/UAV dan korelasi posisi terhadap kualitas sinyal secara lokal.",
          },
        ],
        capabilities: [
          {
            eyebrow: "Capture & Schema",
            title: "Deteksi Peran Otomatis",
            text: "Satu port USB-UART 115,2 kbps membedakan prefiks `TELEMETRY_JSON:`, `SYSTEM_JSON:`, dan `UAV_JSON:` ke CSV & SQLite.",
          },
          {
            eyebrow: "Mesin Analisis",
            title: "Audit QoS Rust + Python",
            text: "Kalkulasi PDR/PLR/Throughput per `boot_id`, cross-check firmware vs logger, serta akselerasi modul native Rust.",
          },
          {
            eyebrow: "Pemeliharaan",
            title: "OTA Wi-Fi Berbasis LittleFS",
            text: "Staging internal flash LittleFS UGV (3,375 MiB), tanda tangan HMAC-SHA256, & verifikasi SHA-256 ke simpul WSN.",
          },
        ],
        source: "Sumber: Dashboard web lokal SANCHAR (100% offline, font & modul ter-host mandiri).",
        notes:
          "Tekankan bahwa sesuai arahan pembimbing, presentasi ini tetap fokus pada judul resmi PA PENS. Nama SANCHAR disebut sebagai alat bantu evaluasi lokal yang dibangun sendiri untuk mendukung akurasi pengukuran Bab 4.",
      },

      /* 07 — Skenario & Karakteristik Arsip Uji */
      {
        layout: "table",
        section: "Hasil Uji",
        kicker: "Desain Eksperimen (Bab 4.1–4.4)",
        title: "Evaluasi lapangan dibagi ke dalam empat skenario berjenjang (E1–E4) di Kampus PENS dan Pasuruan/Bangil.",
        table: {
          columns: [
            { label: "Skenario", width: "19%", strong: true },
            { label: "Variabel Utama", width: "28%" },
            { label: "Keluaran Metrik", width: "28%" },
            { label: "Status Arsip Uji", width: "25%" },
          ],
          rows: [
            [
              "**E1** · Satu Klaster (Hop 1)",
              "Identitas simpul, `boot_id`, `seq`, ukuran muatan UDP, waktu terima.",
              "PDR, PLR, Throughput, median IAT, Wi-Fi RSSI, validasi `tx_ok == seq`.",
              { pill: "Tersedia (2 sesi)", tone: "teal" },
            ],
            [
              "**E2** · Mobilitas UGV & Zona",
              "Posisi GNSS UGV, jarak 2D Hop 1, `connected_mask`, `usable_mask`.",
              "Transisi `zone_id` (0–7), rasio asosiasi vs siap pakai, PDR gerak.",
              { pill: "Sebagian (fase A–C)", tone: "amber" },
            ],
            [
              "**E3** · Jarak UGV–UAV (Hop 2)",
              "Jarak 2D/3D GNSS, kondisi LOS/NLOS, poling `ATI7` & `uav_ack`.",
              "PDR, PLR, Throughput SiK, RSSI UGV/UAV, SNR, CRC & framing error.",
              { pill: "Sebagian (5 sesi LOS)", tone: "amber" },
            ],
            [
              "**E4** · Dua Klaster & Server",
              "Giliran 2 UGV, identitas 6 simpul, ukuran envelope JSON gabungan.",
              "Keterlacakan 6 sumber, ukuran aktual 3,59–4,21 KB, rasio terima server.",
              { pill: "Perlu Data", tone: "danger" },
            ],
            [
              "**Sub-Evaluasi** · Batas & Korelasi",
              "`sd_ready`, `sd_queue_dropped`, galat CRC alami, pasangan RSSI–PDR.",
              "Korelasi Pearson `r`, `R²`, Spearman `ρ`, integritas antrean.",
              { pill: "Sebagian (SD nonaktif)", tone: "amber" },
            ],
          ],
        },
        note: "Total rekaman terkurasi: **8 sesi** (5.415,35 s) pada **28 Nov 2026** (Pasuruan/Bangil, `−7,6181, 112,8464`), **30 Nov 2026** & **3 Des 2026** (Kampus PENS, `−7,2767, 112,7949`). Nilai muatan sensor sintetis dipakai hanya untuk uji jalur komunikasi.",
        source: "Sumber: Tabel 4.1 & Tabel 4.4 Laporan Progres Bab 4. Rekap per sesi tersedia di Lampiran A1.",
        notes:
          "Sampaikan secara transparan status setiap skenario: E1 sudah tersedia penuh, E2 & E3 tersedia sebagian (data lapangan nyata ada, namun fase diskret E2, NLOS E3, dan tangkapan UAV_JSON murni masih perlu dilengkapi), sedangkan E4 menunggu UGV-02.",
      },

      /* 08 — Hasil E1: Hop 1 Wi-Fi UDP */
      {
        layout: "figure-insight",
        section: "Hasil Uji",
        kicker: "Skenario E1 — Hop 1 (WSN → UGV-01)",
        title: "Hop 1 mencapai PDR 97,9%–100% pada sinyal kuat, namun turun ke 60,4%–75,3% saat RSSI marginal.",
        figure: "assets/figures/fig4-5-e1-hop1-pdr-throughput.png",
        figureRatio: "1.48fr 1fr",
        caption: "Gambar 4.5 — Perbandingan PDR dan Throughput efektif bersama per simpul pada dua sesi Skenario E1.",
        insightTitle: "Kontras Dua Rezim Sinyal",
        metrics: [
          { label: "3 Des (N1, N3)", value: "98,27% PDR" },
          { label: "28 Nov (3 Simpul)", value: "65,50% PDR" },
        ],
        insights: [
          {
            lead: "Sinyal kuat (3 Des, Kampus PENS):",
            text: "455 pkt valid pada −54 s/d −66 dBm (24,8–38,7 m). Med IAT tepat **1.000,0 ms**; Throughput gabungan **8.596,20 bit/s**.",
          },
          {
            lead: "Sinyal marginal (28 Nov, Bangil):",
            text: "562 pkt dari 3 simpul pada −85 s/d −89 dBm. PDR turun ke **60,40%–75,28%** akibat jeda putus puluhan detik.",
          },
          {
            lead: "Catatan perhitungan grafik:",
            text: "Panel (b) membagi byte terhadap durasi penuh sesi (28 Nov mencakup **635,1 s** fase siaga `zone_id=0`).",
          },
        ],
        callout: {
          label: "Inti Temuan E1",
          tone: "teal",
          text: "Pada jarak dekat–menengah dengan RSSI di atas −70 dBm, penerimaan Hop 1 sangat presisi dan nyaris tanpa kehilangan paket.",
        },
        source: "Sumber: Tabel 4.7 & Gambar 4.5 Bab 4 (`20261203_142301`, `20261128_080927`).",
        notes:
          "Jika penguji bertanya mengapa Throughput panel (b) pada sesi 28 Nov terlihat lebih rendah dari Tabel 4.7, jelaskan bahwa grafik menghitung rata-rata terhadap durasi penuh sesi termasuk 635,1 s waktu siaga sebelum ketiga simpul masuk.",
      },

      /* 09 — Hasil E2: Mobilitas UGV & Transisi Zona */
      {
        layout: "figure-insight",
        section: "Hasil Uji",
        kicker: "Skenario E2 — Mobilitas UGV-01",
        title: "Asosiasi Wi-Fi bertahan hingga 80,8% waktu gerak meski sinyal jatuh di bawah ambang layak −80 dBm.",
        figure: "assets/figures/fig4-6-e2-ugv-mobility-zones.png",
        figureRatio: "1.48fr 1fr",
        caption: "Gambar 4.6 — Sesi `20261130_160035`: (a) simpul terasosiasi vs siap pakai, (b) lintasan 2D GNSS UGV-01.",
        insightTitle: "Dinamika `connected_mask` vs `usable_mask`",
        metrics: [
          { label: "Sesi 153110 PDR", value: "9,07%" },
          { label: "Sesi 160035 PDR", value: "8,15%" },
        ],
        insights: [
          {
            lead: "Asosiasi bertahan lama:",
            text: "`zone_id=7` (3 simpul terasosiasi) tercatat **683/953** (71,7%) dan **599/741** (80,8%) sampel pada jarak 0,16–43,37 m.",
          },
          {
            lead: "Ambang layak jarang terpenuhi:",
            text: "`usable_mask=7` bernilai **0/953** dan **0/741** karena RSSI turun di bawah −80 dBm atau umur paket > 3 detik.",
          },
          {
            lead: "Transisi zona dinamis:",
            text: "Sesi kedua mencatat 5 kali transisi (`0→1→3→7→3→7`) dengan median RSSI −80 s/d −83 dBm.",
          },
        ],
        callout: {
          label: "Implikasi Desain",
          tone: "amber",
          text: "Pemisahan `connected_mask` dan `usable_mask` penting agar relai tidak salah menganggap tautan Wi-Fi aktif sebagai layak kirim.",
        },
        source: "Sumber: Tabel 4.8 & Gambar 4.6 Bab 4 (30 Nov 2026, Kampus PENS). Fase diskret A–C: `[PERLU DATA]`.",
        notes:
          "Jelaskan kenapa kurva abu-abu/biru (terasosiasi) tinggi sementara kurva siap pakai jauh lebih rendah: di lahan terbuka, jarak 40 m belum memutus asosiasi Wi-Fi, padahal kualitas paket sudah kedaluwarsa.",
      },

      /* 10 — Hasil E3: Hop 2 SiK 433 MHz */
      {
        layout: "figure-insight",
        section: "Hasil Uji",
        kicker: "Skenario E3 — Hop 2 (Radio SiK 433 MHz, LOS)",
        title: "Tautan udara SiK 433 MHz mempertahankan PDR di atas 98,9% dan nol galat framing hingga median 48,4 m.",
        figure: "assets/figures/fig4-7-e3-hop2-distance-qos.png",
        figureRatio: "1.48fr 1fr",
        caption: "Gambar 4.7 — Kinerja radio SiK 433 MHz pada 5 sesi LOS (median jarak 2D 6,0–60,4 m; maks 70,2 m 2D / 78,0 m 3D).",
        insightTitle: "Stabilitas Tautan Udara Sub-GHz",
        metrics: [
          { label: "PDR ≤48,4 m", value: "98,91–99,22%" },
          { label: "Median SNR", value: "56,8–81,6 dB" },
        ],
        insights: [
          {
            lead: "Tiga sesi paling representatif:",
            text: "Pada 6,0 m (99,22%), 37,9 m (99,19%), dan 48,4 m (98,91%) tercatat **0 framing error** dan 2–7 galat CRC-32.",
          },
          {
            lead: "Batas jarak terjauh (60,4 m med):",
            text: "Sesi `131125` (maks 70,2 m) mencatat PDR **88,17%** dengan 13 CRC error & 5 framing error saat RSSI min turun ke −82,3 dBm.",
          },
          {
            lead: "Sensitivitas sampel kecil:",
            text: "Sesi `151755` (46,4 m, `expected=52`) hanya memuat 17 sampel GNSS UAV sehingga 7 paket hilang menurunkan PDR ke 86,54%.",
          },
        ],
        callout: {
          label: "Inti Temuan E3",
          tone: "teal",
          text: "Semua frame rusak akibat derau berhasil disaring oleh IEEE 802.3 CRC-32 sebelum masuk ke perhitungan Throughput (`1.839–3.488 bit/s`).",
        },
        source: "Sumber: Tabel 4.10 & Gambar 4.7 Bab 4 (28 Nov 2026, Pasuruan/Bangil; catatan: mekanisme `uav_ack`).",
        notes:
          "Tekankan keunggulan pemisahan pita 433 MHz dibanding 2,4 GHz: bahkan di sesi yang sama (`20261128_080927`) saat Hop 1 hanya 65,50%, Hop 2 SiK 433 MHz tetap mencapai 99,19% PDR dengan 0 framing error.",
      },

      /* 11 — Korelasi RSSI–PDR & Kejujuran Data */
      {
        layout: "figure-insight",
        section: "Hasil Uji",
        kicker: "Analisis Korelasi & Audit Keterbatasan",
        title: "Korelasi moderat (r = 0,419) membuktikan mobilitas dan multipath ikut memicu kehilangan paket Hop 1.",
        figure: "assets/figures/fig4-8-cross-session-rssi-pdr.png",
        figureRatio: "1.35fr 1fr",
        caption: "Gambar 4.8 — Regresi linear median Wi-Fi RSSI terhadap PDR Hop 1 (`n = 24` jendela `boot_id`, `expected ≥ 10`).",
        insightTitle: "Temuan Statistik & Transparansi Data",
        metrics: [
          { label: "Pearson (n=24)", value: "r = 0,4190" },
          { label: "Determinasi / p", value: "R²=0,176 · p=0,042" },
        ],
        insights: [
          {
            lead: "RSSI bukan satu-satunya faktor:",
            text: "Spearman `ρ = 0,1934` (tanpa filter `n=27`: `r = 0,3366`, `p = 0,0861`). Titik gerak E2 jatuh jauh di bawah garis regresi.",
          },
          {
            lead: "Status MicroSD aktual:",
            text: "Seluruh 26 sesi SQLite mencatat `sd_ready = false` (`sd_write_errors = 0`, `sd_queue_dropped` 2.481–7.958 baris).",
          },
          {
            lead: "Catatan penerima UAV:",
            text: "Sesi 28 Nov memakai `uav_ack` diagnostik agar jarak GNSS dan konfirmasi terima tersimpan dalam satu berkas sesi.",
          },
        ],
        callout: {
          label: "Integritas Akademik",
          tone: "blue",
          text: "Semua keterbatasan perangkat dan data kosong dicatat eksplisit sebagai `[PERLU DATA]` — tanpa interpolasi atau angka fiktif.",
        },
        source: "Sumber: Subbab 4.6.4 & 4.7 Laporan Progres Bab 4.",
        notes:
          "Dosen penguji sangat menghargai keterbukaan ilmiah. Sampaikan dua catatan arsip (`sd_ready=false` dan `uav_ack`) dengan percaya diri beserta alasan teknis dan rencana penyelesaiannya di slide berikutnya.",
      },

      /* 12 — Keterbatasan & Roadmap Validasi Akhir */
      {
        layout: "issues-roadmap",
        section: "Evaluasi & Rencana",
        kicker: "Agenda Menuju Sidang Akhir",
        title: "Lima celah validasi teridentifikasi jelas dan menjadi target utama pengambilan data tahap akhir.",
        items: [
          {
            title: "Tangkapan murni ESP32 `UAV_JSON:`",
            evidence: "5 sesi 28 Nov memakai `uav_ack` diagnostik untuk menyatukan GNSS & ACK.",
            action: "Uji ulang memakai ESP32 DevKit V1 receive-only murni tanpa Wi-Fi/BT lewat tangkapan serial `UAV_JSON:`.",
            status: "Prioritas 1",
            tone: "danger",
          },
          {
            title: "Penyimpanan MicroSD aktif",
            evidence: "Seluruh sesi mencatat `sd_ready = false` (queue dropped 2.481–7.958).",
            action: "Pasang MicroSD FAT32 pada UGV-01 dan verifikasi `sd_ready = true`, `sd_queue_dropped = 0`, `sd_write_errors = 0`.",
            status: "Prioritas 1",
            tone: "danger",
          },
          {
            title: "E3 pembanding NLOS & E2 fase diskret A–C",
            evidence: "Belum ada sesi terhalang (NLOS) setara maupun stempel waktu fase A–C.",
            action: "Rekam E3 NLOS berjarak sepadan dan tambahkan penanda manual waktu masuk/keluar tiap fase E2.",
            status: "Prioritas 2",
            tone: "amber",
          },
          {
            title: "Metadata antena & alat ukur jarak",
            evidence: "Jenis antena, tinggi pasang, dan jarak pembanding belum tercatat.",
            action: "Lengkapi log antena, elevasi, dan meteran/GNSS referensi untuk analisis Fresnel zone & rugi lintasan 433 MHz.",
            status: "Prioritas 2",
            tone: "amber",
          },
          {
            title: "Integrasi dua klaster & Cloud Server (E4)",
            evidence: "Menunggu perakitan UGV-02 dan SiK Gateway 433 MHz.",
            action: "Uji pengiriman bergiliran 6 sumber dan validasi ukuran aktual envelope JSON (proyeksi 3,59–4,21 KB).",
            status: "Menunggu HW",
            tone: "blue",
          },
        ],
        strip: {
          text: "Progres terbaru: tahap **OTA Wi-Fi UGV → Node** telah bermigrasi ke **LittleFS internal flash** (3,375 MiB) sehingga tidak lagi bergantung pada MicroSD.",
        },
        source: "Sumber: Subbab 4.7.3 Laporan Progres Bab 4 & status `OTA_PLAN.md`.",
        notes:
          "Tutup bagian evaluasi dengan roadmap yang konkret dan realistis. Setiap celah punya indikator keberhasilan terukur (mis. `sd_ready=true`, `sd_queue_dropped=0`, `UAV_JSON:` murni).",
      },

      /* 13 — Kesimpulan Utama (Tetap di layar selama Q&A) */
      {
        layout: "conclusion",
        section: "Evaluasi & Rencana",
        kicker: "Kesimpulan Sementara & Sesi Diskusi",
        title: "Arsitektur dual-hop 2,4 GHz + 433 MHz terbukti layak mengalirkan data terverifikasi menuju tahap validasi akhir.",
        takeaways: [
          {
            title: "Pacing 120 B / 65 ms Efektif",
            text: "Skema chunked TX non-blocking dan profil 20 kanal FHSS menjaga penyangga 512 B radio HM-TRP bebas luapan dengan 0 framing error hingga median 48,4 m.",
            metric: "0 Framing Error ≤48 m",
            tone: "teal",
          },
          {
            title: "Keandalan Tautan Terukur",
            text: "Hop 1 mencapai PDR 97,89%–100% pada sinyal kuat (−54 s/d −66 dBm), sementara Hop 2 SiK 433 MHz mempertahankan PDR 98,91%–99,22% di kondisi LOS.",
            metric: "PDR Hop 2 >98,9%",
            tone: "teal",
          },
          {
            title: "Transparansi & Kesiapan Uji Akhir",
            text: "Korelasi moderat RSSI–PDR (`r = 0,4190`), OWD `NOT MEASURED`, serta 5 celah validasi (UAV_JSON, MicroSD, NLOS, metadata, E4) telah terpetakan jelas.",
            metric: "8 Sesi · 90,3 Menit",
            tone: "blue",
          },
        ],
        qa: {
          title: "Kesimpulan — Siap Diskusi & Tanya Jawab",
          subtitle: "Slide ini tetap ditampilkan selama sesi Q&A. Tekan **O** untuk membuka peta slide & Lampiran Teknis.",
          identity: "**Arya Pradhana Nugroho** · NRP `2223600011`\nPembimbing: Dr.\u00a0Ir.\u00a0Prima Kristalina, M.T. & Febby Ronaldo, S.Tr.T., M.Tr.Kom.",
          appendixBtn: "Buka Lampiran (O)",
        },
        source: "Politeknik Elektronika Negeri Surabaya · Proyek Akhir Sarjana Terapan Teknik Telekomunikasi 2026.",
        notes:
          "Biarkan slide ini tetap tampil selama tanya jawab sesuai standar presentasi akademik. Jika penguji menanyakan detail sesi atau register SiK, tekan tombol O lalu lompat ke Lampiran A1 atau A2.",
      },

      /* 14 — Daftar Pustaka Utama */
      {
        layout: "references",
        section: "Evaluasi & Rencana",
        kicker: "Daftar Pustaka Utama",
        title: "Referensi kunci yang mendasari perancangan arsitektur komunikasi dan evaluasi kinerja.",
        refs: [
          {
            authors: "BNPB",
            title: "Lompatan Teknologi Drone: Menembus Batas Mitigasi dan Respons Bencana di Indonesia",
            venue: "bnpb.go.id, 2026 (diakses 19 Juni 2026).",
          },
          {
            authors: "I. Munasinghe, A. Perera, dan R. C. Deo",
            title: "A Comprehensive Review of UAV–UGV Collaboration: Advancements and Challenges",
            venue: "J. Sens. Actuator Netw., vol. 13, no. 6, hal. 81, 2024.",
          },
          {
            authors: "A. Girma dkk.",
            title: "IoT-Enabled Autonomous System Collaboration for Disaster-Area Management",
            venue: "IEEE/CAA J. Autom. Sinica, vol. 7, no. 5, hal. 1249–1262, 2020.",
          },
          {
            authors: "P. Saxena dan G. M. Phade",
            title: "Deep Reinforcement Learning-Based Routing Framework for Bidirectional Communication in UAV–UGV Networks",
            venue: "Cognitive Robotics, vol. 5, hal. 249–259, 2025.",
          },
          {
            authors: "D. Korniienko dkk.",
            title: "Intelligent UAV–UGV–SN Systems for Monitoring and Avoiding Wildfires in Context of Sustainable Development of Smart Regions",
            venue: "Sustainability, vol. 18, no. 8, hal. 3908, 2026.",
          },
          {
            authors: "V. A. Memos dan K. E. Psannis",
            title: "Optimized UAV-Based Data Collection from MWSNs",
            venue: "ICT Express, vol. 9, no. 1, hal. 29–33, 2023.",
          },
          {
            authors: "H. Hydher dkk.",
            title: "UAV Deployment in WSN System for Emergency/Remote Area Applications",
            venue: "Computer Networks, vol. 257, 110977, 2025.",
          },
          {
            authors: "E. D. Wardihani, T. N. Sari, T. A. Setyawan, dan H. W. Astuti",
            title: "Analysis of Propagation Characteristics in Unmanned Aerial Vehicle (UAV) System",
            venue: "IJASEIT, vol. 13, no. 6, hal. 2354–2360, 2023.",
          },
        ],
        source: "Selengkapnya (36 rujukan IEEE) tercantum pada Daftar Pustaka Laporan Progres Proyek Akhir.",
        notes:
          "Daftar 8 rujukan inti dari Bab 1 yang melatarbelakangi kolaborasi UAV–UGV–WSN dan propagasi UAV sub-GHz 433 MHz.",
      },

      /* Lampiran A1 — Rekap 8 Sesi & Profil Register SiK */
      {
        layout: "appendix",
        appendix: true,
        appendixLabel: "Lampiran A1",
        displayNum: "A1",
        section: "Lampiran",
        kicker: "Lampiran Teknis — Data Sesi & Radio",
        title: "Rekap delapan sesi lapangan terkurasi dan profil register Holybro SiK 433 MHz.",
        table: {
          columns: [
            { label: "ID Sesi", width: "26%", strong: true },
            { label: "Sken.", width: "12%", align: "center" },
            { label: "Durasi (s)", width: "16%", align: "right" },
            { label: "Telm.", width: "13%", align: "right" },
            { label: "SiK CSV", width: "14%", align: "right" },
            { label: "Catatan", width: "19%" },
          ],
          rows: [
            ["`20261128_080927`", "E1+E3", "935,63", "562", "818", "3 simpul + 174 ack"],
            ["`20261128_124711`", "E3", "740,32", "230", "642", "LOS 6,0 m med"],
            ["`20261128_130401`", "E3", "322,05", "351", "388", "LOS 48,4 m med"],
            ["`20261128_131125`", "E3", "290,38", "472", "322", "LOS 60,4 m med"],
            ["`20261128_151755`", "E3", "975,85", "160", "690", "LOS 46,4 m med"],
            ["`20261130_153110`", "E2", "1.055,91", "197", "690", "Gerak UGV #1"],
            ["`20261130_160035`", "E2", "803,46", "132", "513", "Gerak UGV #2"],
            ["`20261203_142301`", "E1", "291,75", "455", "257", "2 simpul stabil"],
          ],
        },
        note: "Total 8 sesi = **5.415,35 s** (90,3 menit). Semua berkas asli disimpan utuh di `results/raw_data/multi_node_telemetry/`.",
        kvEyebrow: "Holybro SiK HM-TRP · UGV & UAV Identik",
        kvTitle: "Profil Register S0–S15",
        kvItems: [
          { k: "S0 FORMAT", v: "26" },
          { k: "S1 SERIAL", v: "57 (57,6k)" },
          { k: "S2 AIR_SPEED", v: "64 kbps" },
          { k: "S3 NETID", v: "80" },
          { k: "S4 TXPOWER", v: "20 dBm" },
          { k: "S5 ECC", v: "1 (aktif)" },
          { k: "S6 MAVLINK", v: "0" },
          { k: "S7 OPPRESEND", v: "1" },
          { k: "S8 MIN_FREQ", v: "433050 kHz" },
          { k: "S9 MAX_FREQ", v: "434800 kHz" },
          { k: "S10 CHANNELS", v: "20" },
          { k: "S11 DUTY", v: "100%" },
          { k: "S14 RTSCTS", v: "0" },
          { k: "S15 MAX_WIN", v: "131 ms" },
        ],
        kvNote: "Rumus spasi kanal: `(434800 − 433050) / (20 + 2) = 79,5\u00a0kHz` (> lebar pita GFSK 64 kbps ~76,8\u00a0kHz). Profil lama `50/33` merusak sinkronisasi.",
        source: "Lampiran A1 — Ditampilkan bila penguji menanyakan rincian sesi atau parameter EEPROM SiK.",
        notes:
          "Gunakan slide ini saat tanya jawab untuk membuktikan bahwa parameter radio UGV dan UAV identik dan spasi kanal 79,5 kHz mencegah tumpang tindih kanal.",
      },

      /* Lampiran A2 — Diagram Skenario E1–E3 & Formula Metrik QoS */
      {
        layout: "appendix",
        appendix: true,
        appendixLabel: "Lampiran A2",
        displayNum: "A2",
        variant: "multi-figure",
        section: "Lampiran",
        kicker: "Lampiran Teknis — Skenario & Rumus QoS",
        title: "Visualisasi skenario lapangan E1–E3 dan formula baku evaluasi kinerja jaringan.",
        figures: [
          { src: "assets/figures/fig4-1-scenario-e1-cluster.png", caption: "Gambar 4.1 — Skenario E1 (1 klaster Hop 1)." },
          { src: "assets/figures/fig4-2-scenario-e2-ugv-mobility.png", caption: "Gambar 4.2 — Skenario E2 (mobilitas UGV)." },
          { src: "assets/figures/fig4-3-scenario-e3-ugv-uav-range.png", caption: "Gambar 4.3 — Skenario E3 (LOS vs rencana NLOS)." },
        ],
        formulas: [
          { name: "PDR & PLR (per boot_id)", expr: "PDR = unique_RX / N_exp × 100%\nN_exp = seq_max − seq_min + 1\nPLR = 100% − PDR" },
          { name: "Throughput", expr: "TP = Σ(byte_valid × 8) / durasi_s\nSatuan: bit/s (data valid)" },
          { name: "Konversi dBm ATI7", expr: "dBm = (raw / 1,9) − 127\nSNR = RSSI − Noise Floor" },
          { name: "One-Way Delay (OWD)", expr: "NOT MEASURED\n(jam belum sinkron UTC)" },
        ],
        source: "Lampiran A2 — Klik salah satu diagram untuk memperbesar (zoom). Tekan O untuk kembali ke peta slide.",
        notes:
          "Slide ini memperlihatkan skenario geometris E1–E3 (klik gambar untuk zoom) dan rumus baku yang dipakai identik pada firmware, dashboard SANCHAR, dan laporan Bab 4.",
      },
    ],
  };
})();
