# Proyek LaTeX Buku Proyek Akhir (BAB 3 — Desain Sistem)

Direktori ini berisi proyek LaTeX modular siap kompilasi di **Overleaf** (menggunakan *compiler* standar `pdfLaTeX`) maupun distribusi TeX lokal (**TeX Live / MiKTeX**) untuk penyusunan Buku Proyek Akhir PENS.

## Struktur Berkas

```text
docs/laporan/latex/
├── main.tex                       # Dokumen induk (A4, Times New Roman 12 pt)
├── preamble.tex                   # Pengaturan margin, newtxtext/math, booktabs, indentfirst
├── cover_progres.tex              # Sampul Laporan Progres PA PENS
├── chapters/
│   └── bab3_desain_sistem.tex     # Naskah lengkap BAB 3 (3.1 dan 3.2.1–3.2.6)
├── figures/                       # Salinan PDF vektor dari docs/diagrams/pdf/
│   ├── fig3-1-system-topology.drawio.pdf
│   ├── fig3-2-system-block-diagram.drawio.pdf
│   ├── fig3-3-system-flowchart.drawio.pdf
│   ├── fig3-4-packet-frame-structure.drawio.pdf
│   ├── fig3-5-collision-mitigation-pacing.drawio.pdf
│   └── fig3-6-research-methodology.drawio.pdf
└── README.md
```

## Cara Kompilasi di Overleaf

1. Kompres seluruh isi folder `docs/laporan/latex/` menjadi satu berkas `.zip` (pastikan `main.tex` berada di *root* arsip atau folder tingkat pertama).
2. Di Overleaf, pilih **New Project → Upload Project**, lalu unggah arsip `.zip` tersebut.
3. Pada menu **Menu → Settings**:
   - **Compiler:** `pdfLaTeX`
   - **Main document:** `main.tex`
4. Klik **Recompile** dua kali agar Daftar Isi, Daftar Gambar, Daftar Tabel, dan referensi silang (`\ref`) terselesaikan sempurna.

## Cara Kompilasi Lokal (TeX Live / MiKTeX)

```powershell
cd docs\laporan\latex
pdflatex main.tex
pdflatex main.tex
```

## Catatan Konvensi Penulisan

- **Kertas & Huruf:** A4 (`210 × 297 mm`), Times New Roman `12 pt` (`newtxtext` + `newtxmath`), margin `kiri 3,0 cm`, `atas/bawah/kanan 2,5 cm` (lebar teks `155 mm` selaras dengan gambar 760 px).
- **Kerapian Baris & Paragraf:** Indentasi baris pertama `1,25 cm` seragam (`indentfirst`), jarak antar-paragraf `0 pt`, spasi baris `1,5` (`\onehalfspacing`), dan perataan rata kiri-kanan (`microtype`).
- **Kaidah Bahasa:** EYD V formal, tanpa tanda pisah panjang (*em dash*), seluruh istilah asing tak terserap dicetak miring (`\textit{...}`), tanpa istilah `Goodput` (diganti `\textit{throughput}`), dan status OWD dinyatakan `NOT MEASURED` tanpa sinkronisasi UTC.
