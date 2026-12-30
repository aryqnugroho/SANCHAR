/* Preset 3: Katalog 10 Master Layout Blueprint
 * Referensi visual seluruh tipe layout yang tersedia di mesin presentasi.
 * Buka Presenter Notes (N) pada tiap slide untuk melihat contoh struktur JSON/JS.
 */
(function () {
  "use strict";

  window.PENS_DECKS["katalog-layout"] = {
    id: "katalog-layout",
    label: "Katalog Layout",
    title: "Katalog 10 Master Layout — Template Presentasi PENS",
    headerInst: "Katalog Blueprint Layout",
    sections: ["Dasar", "Data & Visual", "Evaluasi", "Penutup"],
    navTabs: [
      { label: "Sampul", index: 0 },
      { label: "Seksi", index: 1 },
      { label: "KPI", index: 2 },
      { label: "2 Kolom", index: 3 },
      { label: "Grafik", index: 4 },
      { label: "Tabel", index: 5 },
      { label: "Demo", index: 6 },
      { label: "Roadmap", index: 7 },
      { label: "Simpulan", index: 8 },
      { label: "Pustaka", index: 9 },
    ],
    slides: [
      /* 01 — cover */
      {
        layout: "cover",
        badge: 'Blueprint 01 · layout: "cover"',
        eyebrow: "Contoh sampul resmi PENS (tanpa logo SANCHAR)",
        title: "Judul Proyek Akhir atau Topik Bimbingan Ditulis Ringkas pada Area Ini",
        lead: "Subjudul 1–2 kalimat menjelaskan cakupan presentasi, konteks pengujian, atau fokus bahasan pertemuan.",
        institution: "Politeknik Elektronika Negeri Surabaya",
        department: "Departemen Teknik Elektro · Prodi D4 Teknik Telekomunikasi",
        authorLabel: "Penyusun",
        author: "Nama Mahasiswa",
        authorId: "NRP. XXXXXXXXXX",
        advisors: [
          { name: "Nama Pembimbing 1, Gelar", id: "NIP. XXXXXXXXXXXXXXXXXX", role: "Pembimbing 1" },
          { name: "Nama Pembimbing 2, Gelar", id: "NIP. XXXXXXXXXXXXXXXXXX", role: "Pembimbing 2" },
        ],
        dateLabel: "Tanggal / Tahun",
        dateValue: "2026",
        location: "Surabaya, Indonesia",
        notes: 'layout: "cover"\nField utama: badge, eyebrow, title, lead, institution, department, author, authorId, advisors[], dateLabel, dateValue, location.',
      },

      /* 02 — section */
      {
        layout: "section",
        section: "Dasar",
        number: "02",
        title: "Pembatas Bagian / Bab Presentasi",
        lead: "Gunakan layout `section` saat berpindah topik besar (misalnya dari Desain Sistem menuju Hasil Eksperimen) agar audiens mudah mengikuti struktur.",
        previewLabel: "Di Bagian Ini",
        points: [
          { lead: "Poin 1:", text: "Gambaran singkat isi subbagian pertama yang akan dibahas." },
          { lead: "Poin 2:", text: "Metrik, bukti grafik, atau keputusan utama pada bagian ini." },
          { lead: "Poin 3:", text: "Keterkaitan menuju bagian berikutnya." },
        ],
        source: "Blueprint 02 · layout: \"section\"",
        notes: 'layout: "section"\nField utama: section, number, title, lead, previewLabel, points[{lead, text}].',
      },

      /* 03 — kpi-grid */
      {
        layout: "kpi-grid",
        section: "Dasar",
        kicker: "Blueprint 03 · layout: \"kpi-grid\"",
        title: "Empat kartu KPI utama dengan animasi hitung halus dan papan Milestone Tracker.",
        kpis: [
          { label: "Metrik Utama 1", value: "98,5", countTo: 98.5, decimals: 1, unit: "%", dotTone: "teal", sub: "Penjelasan ringkas konteks angka" },
          { label: "Metrik Utama 2", value: "12", countTo: 12, unit: "unit", dotTone: "blue", sub: "Gunakan NOT MEASURED bila belum diukur" },
          { label: "Metrik Utama 3", value: "3,4", countTo: 3.4, decimals: 1, unit: "kbps", dotTone: "teal", sub: "Selalu gunakan istilah Throughput" },
          { label: "Metrik Utama 4", value: "0", countTo: 0, unit: "err", dotTone: "teal", sub: "Jangan mengisi 0 untuk data yang tidak tersedia" },
        ],
        milestoneTitle: "Papan Status Milestone (Opsional)",
        milestoneMeta: "3–6 kartu per baris",
        milestones: [
          { name: "Tahap A (Selesai)", status: "Selesai", tone: "teal", pct: 100, desc: "Deskripsi singkat deliverable yang sudah rampung." },
          { name: "Tahap B (Berjalan)", status: "Berjalan", tone: "amber", pct: 65, desc: "Progres saat ini dan item yang masih dikerjakan." },
          { name: "Tahap C (Terbuka)", status: "Perlu Data", tone: "danger", pct: 20, desc: "Alasan tertunda atau prasyarat berikutnya." },
        ],
        source: "Blueprint 03 · layout: \"kpi-grid\"",
        notes: 'layout: "kpi-grid"\nField: kpis[{label, value, countTo, decimals, unit, badge, tone, sub}], milestones[{name, status, tone, pct, desc}].',
      },

      /* 04 — two-col */
      {
        layout: "two-col",
        section: "Dasar",
        kicker: "Blueprint 04 · layout: \"two-col\"",
        title: "Dua kolom seimbang untuk perbandingan konsep, masalah vs batasan, atau berhasil vs kendala.",
        fragmentSteps: true,
        columns: [
          {
            eyebrow: "Kolom Kiri",
            title: "Subjudul Sisi Pertama",
            items: [
              { lead: "Poin bertahap 1:", text: "Aktifkan `fragmentSteps: true` bila ingin membuka poin satu per satu dengan Space/Panah Kanan." },
              { lead: "Poin bertahap 2:", text: "Saat ekspor PDF (`P`), seluruh fragment otomatis terbuka penuh." },
            ],
            callout: { label: "Sorotan Kiri", tone: "blue", text: "Kotak callout opsional di bagian bawah kartu." },
          },
          {
            eyebrow: "Kolom Kanan",
            title: "Subjudul Sisi Kedua",
            items: [
              { lead: "Poin bertahap 3:", text: "Jaga panjang kalimat tetap ringkas (1–2 baris per poin) agar cepat dipindai penguji." },
              { lead: "Poin bertahap 4:", text: "Gunakan backtick untuk `kode`, `ID`, atau parameter teknis." },
            ],
            callout: { label: "Sorotan Kanan", tone: "teal", text: "Tersedia tone: olive, teal, amber, blue." },
          },
        ],
        strip: { text: "Pita catatan opsional di bagian bawah slide dua kolom." },
        source: "Blueprint 04 · layout: \"two-col\" (coba tekan Space untuk membuka fragment)",
        notes: 'layout: "two-col"\nAktifkan fragmentSteps: true untuk step-by-step reveal.',
      },

      /* 05 — figure-insight */
      {
        layout: "figure-insight",
        section: "Data & Visual",
        kicker: "Blueprint 05 · layout: \"figure-insight\"",
        title: "Tata letak standar hasil akademik: satu grafik di kiri dan interpretasi 'so what' di kanan.",
        figure: "assets/figures/fig4-5-e1-hop1-pdr-throughput.png",
        caption: "Klik area gambar untuk membuka mode zoom layar penuh saat menjelaskan detail sumbu ke penguji.",
        insightTitle: "Interpretasi & Temuan",
        metrics: [
          { label: "Ringkasan A", value: "98,27%" },
          { label: "Ringkasan B", value: "65,50%" },
        ],
        insights: [
          { lead: "Pola utama:", text: "Sebutkan angka penting yang langsung mendukung kalimat judul (Action Title)." },
          { lead: "Anomali / penyebab:", text: "Jelaskan mengapa ada perbedaan antar-kondisi atau antar-sesi secara jujur." },
          { lead: "Relevansi desain:", text: "Kaitkan hasil dengan keputusan teknis atau parameter pengujian berikutnya." },
        ],
        callout: {
          label: "Inti Temuan",
          tone: "teal",
          text: "Satu kalimat tegas yang harus diingat audiens dari grafik ini.",
        },
        source: "Blueprint 05 · layout: \"figure-insight\"",
        notes: 'layout: "figure-insight"\nField: figure, figureRatio (opsional), caption, metrics[], insights[], callout{label, tone, text}.',
      },

      /* 06 — table */
      {
        layout: "table",
        section: "Data & Visual",
        kicker: "Blueprint 06 · layout: \"table\"",
        title: "Tabel akademik rapi dengan perataan tabular-nums dan lencana status semantik.",
        table: {
          columns: [
            { label: "Item / Skenario", width: "26%", strong: true },
            { label: "Parameter", width: "28%" },
            { label: "Nilai", width: "20%", align: "right" },
            { label: "Status", width: "26%", align: "center" },
          ],
          rows: [
            ["Contoh Baris 1", "Format teks & `mono`", "99,22%", { pill: "Tersedia", tone: "teal" }],
            ["Contoh Baris 2", "Angka rata kanan tabular", "1.839,2 bit/s", { pill: "Sebagian", tone: "amber" }],
            ["Contoh Baris 3", "Data belum diambil", "—", { pill: "[PERLU DATA]", tone: "danger" }],
          ],
        },
        note: "Catatan kaki tabel diletakkan di area ini. Gunakan properti `compact: true` untuk tabel dengan lebih dari 6 baris.",
        source: "Blueprint 06 · layout: \"table\"",
        notes: 'layout: "table"\nGunakan object { pill: "Label", tone: "teal|amber|danger|blue|olive" } untuk sel status.',
      },

      /* 07 — demo-split */
      {
        layout: "demo-split",
        section: "Data & Visual",
        kicker: "Blueprint 07 · layout: \"demo-split\"",
        title: "Dua tangkapan layar aplikasi/perangkat berdampingan dengan tiga kartu kapabilitas.",
        screens: [
          { src: "assets/figures/fig3-sanchar-topology.png", caption: "Tangkapan layar kiri (bisa diklik untuk zoom)." },
          { src: "assets/figures/fig3-sanchar-map.png", caption: "Tangkapan layar kanan (bisa diklik untuk zoom)." },
        ],
        capabilities: [
          { eyebrow: "Fitur 01", title: "Kapabilitas Pertama", text: "Ringkasan 1–2 baris mengenai peran subsistem." },
          { eyebrow: "Fitur 02", title: "Kapabilitas Kedua", text: "Hindari teks panjang; biarkan layar berbicara." },
          { eyebrow: "Fitur 03", title: "Kapabilitas Ketiga", text: "Sangat cocok untuk demo dashboard atau foto alat." },
        ],
        source: "Blueprint 07 · layout: \"demo-split\"",
        notes: 'layout: "demo-split"\nField: screens[{src, caption}], capabilities[{eyebrow, title, text}].',
      },

      /* 08 — issues-roadmap */
      {
        layout: "issues-roadmap",
        section: "Evaluasi",
        kicker: "Blueprint 08 · layout: \"issues-roadmap\"",
        title: "Daftar keterbatasan, poin keputusan bimbingan, atau rencana tindak lanjut berprioritas.",
        items: [
          {
            title: "Judul Isu / Keputusan 1",
            evidence: "Bukti atau kondisi saat ini secara ringkas.",
            action: "Rencana aksi spesifik beserta kriteria keberhasilannya.",
            status: "Prioritas 1",
            tone: "danger",
          },
          {
            title: "Judul Isu / Keputusan 2",
            evidence: "Menunggu konfirmasi arah dari pembimbing.",
            action: "Usulan opsi agar diskusi berjalan cepat dan terstruktur.",
            status: "Butuh Arahan",
            tone: "amber",
          },
          {
            title: "Judul Isu / Keputusan 3",
            evidence: "Menunggu perangkat atau jadwal uji luar ruang.",
            action: "Langkah persiapan agar langsung bisa dijalankan saat siap.",
            status: "Terjadwal",
            tone: "blue",
          },
        ],
        source: "Blueprint 08 · layout: \"issues-roadmap\"",
        notes: 'layout: "issues-roadmap"\nIdeal untuk 3–5 item agar ruang bernapas tetap lega.',
      },

      /* 09 — conclusion */
      {
        layout: "conclusion",
        section: "Penutup",
        kicker: "Blueprint 09 · layout: \"conclusion\"",
        title: "Slide kesimpulan tetap berada di layar selama tanya jawab sesuai standar akademik.",
        takeaways: [
          { title: "Kesimpulan 1", text: "Rangkum jawaban terhadap rumusan masalah utama dengan angka terukur.", metric: "KPI 1", tone: "teal" },
          { title: "Kesimpulan 2", text: "Rangkum keberhasilan desain atau mekanisme penting yang dibangun.", metric: "KPI 2", tone: "olive" },
          { title: "Kesimpulan 3", text: "Nyatakan keterbatasan secara jujur dan target tahap berikutnya.", metric: "Status", tone: "blue" },
        ],
        qa: {
          title: "Siap Diskusi & Tanya Jawab",
          subtitle: "Tambahkan identitas & tombol pintas peta slide untuk membuka lampiran saat Q&A.",
          identity: "**Nama Mahasiswa** · NRP `XXXXXXXXXX`\nProdi D4 Teknik Telekomunikasi · PENS",
          appendixBtn: "Buka Peta Slide (O)",
        },
        source: "Blueprint 09 · layout: \"conclusion\"",
        notes: 'layout: "conclusion"\nField: takeaways[{title, text, metric, tone}], qa{title, subtitle, identity, appendixBtn}.',
      },

      /* 10 — references */
      {
        layout: "references",
        section: "Penutup",
        kicker: "Blueprint 10 · layout: \"references\"",
        title: "Daftar pustaka dua kolom berformat rapi (IEEE).",
        refs: [
          { authors: "A. Penulis dan B. Kolega", title: "Judul Artikel Jurnal atau Prosiding", venue: "Nama Jurnal, vol. X, no. Y, hal. 1–10, 2025." },
          { authors: "C. Peneliti dkk.", title: "Judul Referensi Kedua Terkait Topik PA", venue: "Nama Konferensi, hal. 11–18, 2026." },
        ],
        source: "Blueprint 10 · layout: \"references\"",
        notes: 'layout: "references"\nField: refs[{authors, title, venue}]. Juga tersedia layout "appendix" dengan variant default (table + kv-grid) atau "multi-figure".',
      },
    ],
  };
})();
