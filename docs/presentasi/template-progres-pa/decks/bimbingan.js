/* Preset 2: Bimbingan Rutin Dosen Pembimbing (7 Slide Ringkas)
 * Duplikasi file ini untuk pertemuan berikutnya, lalu perbarui bagian [XX] dan data terbaru.
 */
(function () {
  "use strict";

  window.PENS_DECKS["bimbingan"] = {
    id: "bimbingan",
    label: "Bimbingan Rutin",
    title: "Bimbingan Progres Proyek Akhir — Pertemuan Rutin",
    headerInst: "PENS · Bimbingan Progres PA",
    sections: ["Ringkasan", "Hasil Terbaru", "Kendala & Arahan", "Rencana"],
    navTabs: [
      { label: "Sampul", index: 0 },
      { label: "Ringkasan", index: 1 },
      { label: "Highlight", index: 2 },
      { label: "Evaluasi", index: 3 },
      { label: "Keputusan", index: 4 },
      { label: "Rencana", index: 5 },
      { label: "Penutup", index: 6 },
    ],
    slides: [
      /* 01 — Cover */
      {
        layout: "cover",
        badge: "Bimbingan Progres · Pekanan",
        eyebrow: "Dual-Hop WSN → UGV → UAV · Progres Proyek Akhir",
        title: "Sistem Komunikasi Antara Unmanned Aerial Vehicle (UAV) dan Unmanned Ground Vehicle (UGV) untuk Koordinasi Respons Kebencanaan",
        lead: "Laporan singkat pencapaian pekan berjalan, temuan pengujian terbaru, dan poin keputusan yang membutuhkan arahan dosen pembimbing.",
        institution: "Politeknik Elektronika Negeri Surabaya",
        department: "Departemen Teknik Elektro · Sarjana Terapan Teknik Telekomunikasi",
        authorLabel: "Mahasiswa",
        author: "Arya Pradhana Nugroho",
        authorId: "NRP. 2223600011",
        advisors: [
          { name: "Dr. Ir. Prima Kristalina, M.T.", id: "NIP. 196505251990032001", role: "Pembimbing 1" },
          { name: "Febby Ronaldo, S.Tr.T., M.Tr.Kom.", id: "NIP. 199802142025061009", role: "Pembimbing 2" },
        ],
        dateLabel: "Tanggal Bimbingan",
        dateValue: "29 Des 2026",
        location: "Ruang Bimbingan / Daring",
        notes:
          "Template bimbingan mingguan. Ubah badge Pertemuan #XX dan tanggal di `decks/bimbingan.js` sebelum setiap sesi bimbingan.",
      },

      /* 02 — Ringkasan Progres Pekan Ini */
      {
        layout: "kpi-grid",
        section: "Ringkasan",
        kicker: "Status Pekerjaan Pekan Berjalan",
        title: "OTA LittleFS, laporan progres Bab 4, dan delapan sesi terkurasi telah siap ditinjau pada bimbingan ini.",
        kpis: [
          {
            label: "Bab 4 Progress Report",
            value: "9/9",
            dotTone: "teal",
            sub: "Metrik bahasa akademik & kompilasi Typst 58 hlm (0 warning)",
          },
          {
            label: "Sesi Lapangan Valid",
            value: "8",
            countTo: 8,
            unit: "sesi",
            dotTone: "blue",
            sub: "Total 5.415,35 s (90,3 menit) dari 26 sesi di SQLite",
          },
          {
            label: "Staging OTA UGV",
            value: "3,375",
            countTo: 3.375,
            decimals: 3,
            unit: "MiB",
            dotTone: "teal",
            sub: "LittleFS internal flash tanpa bergantung MicroSD",
          },
          {
            label: "PDR Hop 2 ≤48 m",
            value: "98,9",
            countTo: 98.9,
            decimals: 1,
            unit: "%+",
            dotTone: "teal",
            sub: "LOS · 0 framing error (pacing 120 B tiap 65 ms)",
          },
        ],
        milestoneTitle: "Daftar Periksa Target Pekan Ini",
        milestoneMeta: "Ganti status sesuai capaian mingguan",
        milestones: [
          { name: "Migrasi OTA UGV → LittleFS", status: "Build OK", tone: "teal", pct: 90, desc: "Siap flash USB & uji bangku ke satu node WSN." },
          { name: "Penyusunan Bab 4 Typst", status: "Selesai", tone: "teal", pct: 100, desc: "Tabel 4.1–4.11, Gambar 4.1–4.8, audit visual lulus." },
          { name: "Uji Ulang UAV_JSON Murni", status: "Terjadwal", tone: "amber", pct: 25, desc: "Menunggu sesi ESP32 DevKit V1 RX-only di lapangan." },
        ],
        source: "Sumber: `AGENT_LOG.md`, `OTA_PLAN.md`, dan Laporan Progres Bab 4.",
        notes:
          "Fokus 2 menit pada apa yang benar-benar berubah sejak bimbingan sebelumnya. Perbarui 4 KPI dan 3 kartu daftar periksa setiap pekan.",
      },

      /* 03 — Sorotan Hasil Terbaru */
      {
        layout: "figure-insight",
        section: "Hasil Terbaru",
        kicker: "Highlight Eksperimen / Perubahan Teknis",
        title: "Tautan SiK 433 MHz menjaga PDR >98,9% hingga median 48,4 m sebelum galat mulai naik pada 60,4 m.",
        figure: "assets/figures/fig4-7-e3-hop2-distance-qos.png",
        figureRatio: "1.48fr 1fr",
        caption: "Ganti gambar ini setiap pekan sesuai eksperimen terbaru (saat ini: Gambar 4.7 — E3 Hop 2).",
        insightTitle: "3 Poin Kunci untuk Dibahas",
        metrics: [
          { label: "Sesi 6 m – 48 m", value: "0 Frame Err" },
          { label: "Jarak 2D Maks.", value: "70,17 m" },
        ],
        insights: [
          {
            lead: "Bukti utama:",
            text: "Pada 6,0 m (99,22%), 37,9 m (99,19%), dan 48,4 m (98,91%), pacing 120 B/65 ms sukses mencegah luapan buffer.",
          },
          {
            lead: "Batas kerja saat ini:",
            text: "Di 60,4 m median (maks 70,2 m), PDR turun ke 88,17% dengan 13 CRC error dan 5 framing error.",
          },
          {
            lead: "Kebutuhan penguatan:",
            text: "Perlu pembanding kondisi NLOS pada jarak setara dan pencatatan tinggi/jenis antena.",
          },
        ],
        callout: {
          label: "Fokus Diskusi",
          tone: "blue",
          text: "Apakah rentang jarak uji LOS (hingga 70 m) sudah memadai, atau perlu diperluas ke >100 m dengan antena terukur?",
        },
        source: "Sumber: Sesi 28 Nov 2026 (`results/raw_data/multi_node_telemetry/`). OWD: `NOT MEASURED`.",
        notes:
          "Slide ini paling sering diganti tiap minggu: cukup ganti `figure`, `caption`, dan 3 poin interpretasi.",
      },

      /* 04 — Validasi Berhasil vs Temuan */
      {
        layout: "two-col",
        section: "Hasil Terbaru",
        kicker: "Evaluasi Jujur Pekan Ini",
        title: "Jalur OTA internal flash dan analisis Bab 4 siap, sementara MicroSD dan `UAV_JSON:` masih perlu uji ulang.",
        columns: [
          {
            eyebrow: "Berjalan Sesuai Rencana",
            title: "Sudah Terverifikasi",
            badge: "OK",
            tone: "teal",
            items: [
              { lead: "Kompilasi OTA LittleFS:", text: "UGV-01 berhasil dibangun (Flash 25,8%, RAM 19,5%) tanpa ketergantungan MicroSD." },
              { lead: "Test suite dashboard:", text: "66/70 pengujian Python lulus (6/6 `test_ota.py`), `npm run check` bersih, `impeccable detect` = `[]`." },
              { lead: "Grafik & tabel Bab 4:", text: "Seluruh 4 diagram Draw.io, 4 grafik Matplotlib, dan 13 halaman Bab 4 lulus audit visual." },
            ],
          },
          {
            eyebrow: "Perlu Perhatian",
            title: "Anomali / Data Belum Lengkap",
            badge: "Tindak Lanjut",
            tone: "amber",
            items: [
              { lead: "Status MicroSD:", text: "Seluruh arsip mencatat `sd_ready = false` (`sd_queue_dropped` 2.481–7.958 baris)." },
              { lead: "Penerima UAV:", text: "Sesi 28 Nov memakai `uav_ack` diagnostik; tangkapan murni `UAV_JSON:` masih kosong." },
              { lead: "Unit test lama:", text: "4 tes Python error karena 3 folder arsip lokal lawas sudah tidak ada di disk." },
            ],
          },
        ],
        notes:
          "Gunakan format 2 kolom ini agar dosen langsung melihat progres positif dan risiko yang sedang dikelola tanpa tenggelam dalam detail kode.",
      },

      /* 05 — Poin Arahan Dosen */
      {
        layout: "issues-roadmap",
        section: "Kendala & Arahan",
        kicker: "Keputusan yang Diharapkan",
        title: "Tiga pertanyaan kunci membutuhkan arahan dosen sebelum pengambilan data tahap akhir.",
        items: [
          {
            title: "Target jarak & skenario NLOS E3",
            evidence: "Data LOS saat ini menjangkau median 6–60,4 m (maks 70,2 m).",
            action: "Konfirmasi apakah uji NLOS cukup di 2–3 titik (mis. 20 m, 40 m, 60 m) di sekitar gedung kampus PENS.",
            actionLabel: "Usulan:",
            status: "Butuh Arahan",
            tone: "amber",
          },
          {
            title: "Cakupan Skenario E4 pada Sidang Akhir",
            evidence: "Perangkat UGV-02 & SiK Gateway belum dirakit.",
            action: "Konfirmasi apakah E4 tetap dibatasi sebagai rancangan konseptual atau perlu simulasi/prototipe minimal.",
            actionLabel: "Usulan:",
            status: "Butuh Arahan",
            tone: "amber",
          },
          {
            title: "Protokol dokumentasi uji lapangan baru",
            evidence: "Metadata antena, elevasi, dan stempel fase E2 belum ada pada log lama.",
            action: "Tetapkan lembar pencatatan manual (tinggi antena, jarak meteran, waktu fase A–C) saat sesi lapangan berikutnya.",
            actionLabel: "Usulan:",
            status: "Siap Jalan",
            tone: "blue",
          },
        ],
        strip: {
          text: "Setelah keputusan disepakati, catat langsung arahan dosen di slide ke-7 atau di `AGENT_LOG.md` untuk pertemuan pekan depan.",
        },
        source: "Sumber: Evaluasi Bab 4 Laporan Progres & `OTA_PLAN.md`.",
        notes:
          "Minta keputusan eksplisit dari dosen pada masing-masing 3 poin, lalu catat jawabannya di slide terakhir (atau di buku bimbingan).",
      },

      /* 06 — Rencana Kerja Pertemuan Berikutnya */
      {
        layout: "table",
        section: "Rencana",
        kicker: "Rencana Kerja Pekan Depan",
        title: "Empat langkah terukur disiapkan untuk diselesaikan sebelum pertemuan bimbingan berikutnya.",
        table: {
          columns: [
            { label: "Tugas / Aksi", width: "30%", strong: true },
            { label: "Output Konkret", width: "26%" },
            { label: "Kriteria Selesai", width: "28%" },
            { label: "Status", width: "16%", align: "center" },
          ],
          rows: [
            [
              "Flash USB UGV & uji bangku OTA LittleFS",
              "Log serial `OTA_STATUS` & 2 kali uji kirim node",
              "`fs=1`, auto-cleanup aktif, node naik versi",
              { pill: "Pekan Ini", tone: "olive" },
            ],
            [
              "Pasang MicroSD FAT32 pada UGV-01",
              "1 sesi uji tulis stabil ≥10 menit",
              "`sd_ready = true`, `sd_queue_dropped = 0`",
              { pill: "Pekan Ini", tone: "olive" },
            ],
            [
              "Rekam ulang E3 memakai `UAV_JSON:` murni",
              "1 set log LOS + 1 set log NLOS",
              "CRC-32 terverifikasi, Wi-Fi/BT UAV mati",
              { pill: "Pekan +1", tone: "blue" },
            ],
            [
              "Uji E2 berstempel waktu fase A–C",
              "CSV log + lembar waktu manual",
              "Waktu masuk/keluar zona terukur presisi",
              { pill: "Pekan +2", tone: "blue" },
            ],
          ],
        },
        note: "Seluruh berkas rekaman baru akan diarsipkan ke `results/raw_data/multi_node_telemetry/` tanpa menimpa data lama.",
        source: "Sumber: Penjadwalan kerja lanjutan Progres PA PENS.",
        notes:
          "Konfirmasikan prioritas urutan tugas dengan pembimbing agar fokus waktu tetap efisien menjelang batas akhir.",
      },

      /* 07 — Penutup & Catatan Diskusi */
      {
        layout: "conclusion",
        section: "Rencana",
        kicker: "Konfirmasi Akhir Bimbingan",
        title: "Ringkasan tindak lanjut dan catatan arahan dosen pembimbing.",
        takeaways: [
          {
            title: "Hasil Terkonfirmasi",
            text: "OTA LittleFS siap uji bangku, laporan progres Bab 1–4 terkompilasi bersih, dan 8 sesi arsip telah terdokumentasi jujur.",
            metric: "Bab 1–4 Siap",
            tone: "teal",
          },
          {
            title: "Fokus Uji Terdekat",
            text: "Validasi bench OTA LittleFS tanpa MicroSD, disusul pemasangan MicroSD FAT32 dan pengambilan log `UAV_JSON:` murni.",
            metric: "Target Utama",
            tone: "olive",
          },
          {
            title: "Catatan Hasil Bimbingan",
            text: "[Isi poin arahan/revisi dari dosen pembimbing setelah sesi selesai untuk arsip pertemuan berikutnya.]",
            metric: "Untuk Diisi",
            tone: "blue",
          },
        ],
        qa: {
          title: "Terima Kasih atas Arahan & Masukannya",
          subtitle: "Siap menerima saran teknis untuk penyempurnaan pengujian tahap akhir.",
          identity: "**Arya Pradhana Nugroho** · NRP `2223600011`\nD4 Teknik Telekomunikasi · PENS 2026",
          appendixBtn: "Peta Slide (O)",
        },
        source: "Bimbingan Progres Proyek Akhir — Politeknik Elektronika Negeri Surabaya.",
        notes:
          "Gunakan kartu ke-3 untuk merangkum catatan bimbingan sebelum pertemuan ditutup.",
      },
    ],
  };
})();
