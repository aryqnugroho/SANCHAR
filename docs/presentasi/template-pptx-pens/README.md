# Template Presentasi PowerPoint & Canva — Progres & Sidang PA PENS

Tiga berkas presentasi **`.pptx` (16:9, `13.333 × 7.5 in`)** bertema **Warm Alabaster Light** yang selaras dengan tampilan website dashboard lokal SANCHAR (`DESIGN.md` & `dashboard/frontend/styles.css`), memakai **Logo PENS berwarna** (tanpa logo SANCHAR), **tanpa animasi muncul satu per satu** (seluruh poin langsung tampil utuh), serta dilengkapi **transisi perpindahan slide yang cepat dan bersih** (*Fade* untuk sampul/penutup/lampiran, *Push Left* cepat untuk slide konten).

## Prinsip Visual & Navigasi (Selaras Website SANCHAR)

- **Tipografi murni seperti website:** **`Inter`** untuk seluruh judul, label, isi, tabel, KPI, dan navigasi (termasuk `theme1.xml`); **`JetBrains Mono`** hanya untuk kode, ID sesi, `NRP`, dan indeks angka *tabular*. Tidak memakai `Montserrat` *uppercase* berjarak lebar.
- **Flat-by-default & bebas *pill badge* pastel:** Indikator status memakai format asli website SANCHAR yaitu **titik berwarna kecil + teks langsung di atas latar putih `#FFFFFF`** (tanpa kotak kapsul pastel, tanpa border/fill sel tabel). Strip KPI berupa satu bingkai 4 kolom terbagi garis *hairline* `1px #E2E0D7`. Catatan di dalam kartu memakai garis pemisah *hairline* tanpa *nested box*.
- **Navbar dua tingkat yang bisa diklik ke setiap slide:**
  - **Baris atas:** Logo PENS + judul deck di kiri (klik untuk kembali ke Slide 1) dan **tombol lompat per slide (`01..N` / `A1` `A2`)** di kanan.
  - **Baris kedua:** Tab navigasi bagian (*Sampul*, *Konteks*, *Progres*, *Arsitektur*, *Implementasi*, *Hasil Uji*, *Evaluasi*, *Penutup*, *Pustaka*, serta *Lampiran A1 / A2* pada deck Sidang).
  - Seluruh tombol memakai *transparent shape-level hyperlink* (`ppaction://hlinksldjump`) sehingga **bebas garis bawah & warna biru tautan** baik di Microsoft PowerPoint (`F5` Slide Show) maupun saat dipresentasikan di Canva (*Present*).

Semua teks, kartu, tabel, garis, dan gambar bersifat *native* (tidak di-*group* / tidak di-*flatten*) sehingga **mudah diedit di Microsoft PowerPoint maupun Canva**.

## Daftar Berkas Template

1. **[Template_Sidang_Progres_PA_PENS.pptx](Template_Sidang_Progres_PA_PENS.pptx)** — **14 slide utama + 2 Lampiran Q&A** berisi data dan grafik terverifikasi dari Laporan Progres Bab 1–4 (`Throughput`, nol `Goodput`, OWD = `NOT MEASURED`).
2. **[Template_Bimbingan_Progres_PA_PENS.pptx](Template_Bimbingan_Progres_PA_PENS.pptx)** — **7 slide ringkas** untuk bimbingan rutin mingguan bersama dosen pembimbing (siap diduplikasi setiap pekan).
3. **[Katalog_Layout_Template_PA_PENS.pptx](Katalog_Layout_Template_PA_PENS.pptx)** — **10 slide blueprint** berisi seluruh variasi layout siap salin (*Sampul*, *Pembatas Bab*, *KPI + Milestone*, *Dua Kolom*, *Grafik Kiri + Insight*, *Diagram Lebar Atas*, *Tabel Akademik*, *Demo 2 Layar*, *Kendala & Roadmap*, *Kesimpulan Q&A*).

## Cara Upload & Edit di Canva

1. Buka [canva.com](https://www.canva.com) → klik **Buat desain** (atau **Upload / Impor file** di beranda).
2. Pilih salah satu berkas `.pptx` di atas.
3. Canva mempertahankan ukuran 16:9, palet warna `#F6F5F0` / `#FFFFFF` / `#141413`, garis *hairline*, tautan antar-slide di navbar atas, gambar beresolusi tinggi, serta mengenali font **`Inter`** dan **`JetBrains Mono`** secara otomatis.
   *(Tip Windows: jika mempresentasikan langsung di PowerPoint desktop, instal font `Inter` dan `JetBrains Mono` secara lokal agar kerning & bobot huruf identik 1:1 dengan website; bila tidak terinstal, teks tetap aman tanpa duplikasi kata karena tag `<a:ea>`/`<a:cs>` sudah dibersihkan.)*
4. Untuk mengganti grafik/gambar: klik gambar lalu seret gambar baru ke atasnya (atau *Hapus* → *Unggah*).
5. Untuk mengatur transisi di Canva: klik garis pemisah antar-slide di *timeline* bawah → pilih *Dissolve* / *Slide* cepat (matikan *Animate* per-elemen).

## Cara Regenerasi (Jika Grafik / Data Bab 4 Berubah)

Dari root repositori `D:\PA-WSN-UGV-UAV`:

```powershell
node docs/presentasi/template-pptx-pens/scripts/build_pptx_templates.mjs
python docs/presentasi/template-pptx-pens/scripts/add_transitions_and_validate.py
```

*(Skrip menggunakan aset PNG 240 DPI & `logo-pens.png` dari `docs/presentasi/template-progres-pa/assets/`.)*
