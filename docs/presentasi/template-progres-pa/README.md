# Template Presentasi Progres & Sidang PA — PENS

Template presentasi **HTML Slideshow Interaktif 100% lokal & *offline*** untuk keperluan **bimbingan rutin** bersama dosen pembimbing dan **sidang progres Proyek Akhir** di hadapan penguji PENS.

Tampilan, palet warna (*Warm Alabaster Light* default + toggle *Dark Carbon & Signal Lime*), tipografi (`Inter`, `Montserrat`, `JetBrains Mono` self-hosted `.woff2`), garis pemisah tipis (`1px`), dan kurva animasi diselaraskan langsung dengan desain website dashboard lokal (`DESIGN.md` & `dashboard/frontend/styles.css`), menggunakan **Logo PENS berwarna** tanpa logo SANCHAR.

## Cara Membuka (Tanpa Server / Tanpa Internet)

1. Buka folder `docs/presentasi/template-progres-pa/`.
2. Klik ganda **`index.html`** — langsung terbuka di Chrome/Edge/Firefox via protokol `file://` tanpa perlu `npm`, Python, atau server lokal.
3. Seluruh folder `template-progres-pa/` bisa disalin langsung ke flashdisk untuk dipakai di laptop ruang sidang.

Anda juga dapat membuka preset dan tema tertentu lewat parameter URL:
- `index.html?deck=sidang-progress` (default)
- `index.html?deck=bimbingan`
- `index.html?deck=katalog-layout`
- `index.html?deck=sidang-progress&theme=dark#8`

## Pintasan Keyboard

| Tombol | Fungsi |
| :--- | :--- |
| `→` / `Space` / `PageDown` | Slide berikutnya (atau membuka *fragment* bertahap berikutnya) |
| `←` / `PageUp` | Slide sebelumnya (atau menutup *fragment*) |
| `Home` / `End` | Lompat ke slide pertama / terakhir |
| `T` | Ganti tema **Warm Alabaster Light** ↔ **Dark Carbon + Signal Lime** |
| `M` | Ganti preset animasi transisi (**Glide** / **Fade** / **Depth**) |
| `O` atau `G` | Buka **Peta Slide (Overview Grid)** untuk lompat cepat saat Q&A |
| `N` | Buka panel **Catatan Pembicara & Timer** |
| `P` | **Cetak / Ekspor PDF 16:9** (set *Layout: Landscape*, *Paper: 13.33×7.5 in / default @page*, aktifkan *Background graphics*) |
| `F` | Mode layar penuh (*Fullscreen*) |
| `Klik gambar` | Perbesar grafik/diagram (*zoom lightbox*); tekan `Esc` untuk menutup |

## Tiga Preset Deck Tersedia

- **`decks/sidang-progress.js`** — **14 slide utama + 2 Lampiran Q&A** berisi data terverifikasi dari Laporan Progres Bab 1–4.
- **`decks/bimbingan.js`** — **7 slide ringkas** untuk bimbingan rutin mingguan.
- **`decks/katalog-layout.js`** — **10 slide blueprint** yang menampilkan seluruh tipe master layout siap salin (`cover`, `section`, `kpi-grid`, `two-col`, `figure-insight`, `table`, `demo-split`, `issues-roadmap`, `conclusion`, `references`, plus `appendix`).

## Cara Mengedit atau Membuat Deck Bimbingan Baru

1. Buka `decks/bimbingan.js` di editor teks apa pun (atau salin isinya).
2. Ubah teks, angka, gambar, atau catatan pembicara (`notes`). Gunakan backtick `` `teks` `` untuk format kode monospace dan `**teks**` untuk huruf tebal.
3. Simpan lalu muat ulang (`F5`) `index.html`.
4. Untuk memperbarui aset gambar/grafik dari `docs/laporan/typst/progress-report/figures/`, jalankan ulang:
   ```powershell
   python docs/presentasi/template-progres-pa/scripts/prepare_assets.py
   ```
   (memerlukan Python + Pillow dan `pdftoppm` dari MiKTeX/Poppler).

## Verifikasi Otomatis

```powershell
node docs/presentasi/template-progres-pa/scripts/verify_deck.mjs
```
Skrip ini membuka `index.html` langsung lewat protokol `file:///` di Chrome Headless untuk memverifikasi: 0 error konsol, 3 font `.woff2` aktif, seluruh gambar valid, tidak ada overflow di `1920×1080` maupun `1280×720`, ketiadaan kata terlarang, serta menghasilkan tangkapan layar Light/Dark dan PDF uji.
