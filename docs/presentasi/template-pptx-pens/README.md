# Template Presentasi PowerPoint & Canva — Progres & Sidang PA PENS

Tiga berkas presentasi **`.pptx` (16:9, `13.333 × 7.5 in`)** bertema **Warm Alabaster Light** yang selaras dengan tampilan website dashboard lokal (`DESIGN.md` & `dashboard/frontend/styles.css`), memakai **Logo PENS berwarna** (tanpa logo SANCHAR), **tanpa animasi muncul satu per satu** (seluruh poin langsung tampil utuh), serta dilengkapi **transisi perpindahan slide yang cepat dan bersih** (*Fade* untuk sampul/penutup/lampiran, *Push Left* cepat untuk slide konten).

Semua teks, kartu, tabel, badge status, garis, dan gambar bersifat *native* (tidak di-*group* / tidak di-*flatten*) sehingga **sangat mudah diedit baik di Microsoft PowerPoint maupun setelah diunggah ke Canva**.

## Daftar Berkas Template

1. **[Template_Sidang_Progres_PA_PENS.pptx](Template_Sidang_Progres_PA_PENS.pptx)** — **14 slide utama + 2 Lampiran Q&A** berisi data dan grafik terverifikasi dari Laporan Progres Bab 1–4 (`Throughput`, nol `Goodput`, OWD = `NOT MEASURED`).
2. **[Template_Bimbingan_Progres_PA_PENS.pptx](Template_Bimbingan_Progres_PA_PENS.pptx)** — **7 slide ringkas** untuk bimbingan rutin mingguan bersama dosen pembimbing (siap diduplikasi setiap pekan).
3. **[Katalog_Layout_Template_PA_PENS.pptx](Katalog_Layout_Template_PA_PENS.pptx)** — **10 slide blueprint** berisi seluruh variasi layout siap salin (*Sampul*, *Pembatas Bab*, *KPI + Milestone*, *Dua Kolom*, *Grafik Kiri + Insight*, *Diagram Lebar Atas*, *Tabel Akademik*, *Demo 2 Layar*, *Kendala & Roadmap*, *Kesimpulan Q&A*).

## Cara Upload & Edit di Canva

1. Buka [canva.com](https://www.canva.com) → klik **Buat desain** (atau **Upload / Impor file** di beranda).
2. Pilih salah satu berkas `.pptx` di atas.
3. Canva akan langsung mempertahankan ukuran 16:9, palet warna `#F6F5F0` / `#FFFFFF` / `#141413` / `#3C5400`, tabel, gambar beresolusi tinggi, serta mengenali font **`Inter`**, **`Montserrat`**, dan **`JetBrains Mono`** secara otomatis.
4. Untuk mengganti grafik/gambar: klik gambar lalu seret gambar baru ke atasnya (atau *Hapus* → *Unggah*).
5. Untuk mengatur transisi di Canva: klik garis pemisah antar-slide di *timeline* bawah → pilih *Dissolve* / *Slide* cepat (matikan *Animate* per-elemen agar presentasi tetap ringkas).

## Cara Regenerasi (Jika Grafik / Data Bab 4 Berubah)

Dari root repositori `D:\PA-WSN-UGV-UAV`:

```powershell
node docs/presentasi/template-pptx-pens/scripts/build_pptx_templates.mjs
python docs/presentasi/template-pptx-pens/scripts/add_transitions_and_validate.py
```
(Skrip menggunakan aset PNG 240 DPI & `logo-pens.png` dari `docs/presentasi/template-progres-pa/assets/`.)
