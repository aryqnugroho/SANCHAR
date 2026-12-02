# BAB 3 System Architecture & Protocol Diagrams (A4 IEEE Print Standard)

Direktori ini berisi 4 gambar teknis berbahasa Inggris untuk mendukung **Bab 3 (Desain Sistem)** pada Buku Proyek Akhir (*Program Studi Sarjana Terapan Teknik Telekomunikasi, PENS*), dirancang dengan standar **IEEE monochrome-first** agar tajam dicetak di kertas **A4 portrait (hardcopy sidang)**.

> **Batas Ruang Lingkup Arsitektur:**  
> Jalur komunikasi nirkabel berhenti pada **UAV-01** sebagai **titik akhir penerima udara (*RX-Only Aerial Receiver Endpoint*)** dengan Wi-Fi dan Bluetooth nonaktif. Perangkat lunak **SANCHAR** adalah alat bantu stasiun darat lokal (*Local Telemetry & Link-Quality Analysis Tool*) melalui satu port USB-UART (`115.2 kbps`) ke UGV-01 **atau** UAV-01—bukan *cloud server* di hilir UAV.

---

## 1. Katalog Gambar & Verifikasi Skala Cetak A4 (`155 mm` Lebar Teks)

Seluruh diagram dibangun pada kanvas dasar **760 px** dengan tipografi `Arial` (`12–13.5 px`) + `Consolas` (`11.8 px`) dan ikon vektor identik dari `dashboard/frontend/icons.js`. Saat dipasang penuh selebar teks A4 (`155 mm ≈ 439.4 pt`, margin 2.54–3 cm), teks **12 px tercetak pada ukuran fisik `7.0 pt`** (memenuhi standar keterbacaan tabel/gambar IEEE `6.5–8.0 pt`) dan muat dalam **1 halaman A4 utuh** tanpa pecah saat difotokopi hitam-putih:

| Gambar | Sumber `.drawio` | Ekspor PDF Vektor (`--crop`) | Ekspor PNG (3×) | Dimensi Cetak A4 (@ 155 mm) | Pemetaan Sub-Bab |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Fig. 3.1 — Topologi Sistem** | [`fig3-1-system-topology.drawio`](./fig3-1-system-topology.drawio) | [`fig3-1-system-topology.drawio.pdf`](./pdf/fig3-1-system-topology.drawio.pdf) | [`fig3-1-system-topology.drawio.png`](./png/fig3-1-system-topology.drawio.png) | `155 × 113.1 mm` | **3.1** & **3.2.1** |
| **Fig. 3.2 — Diagram Blok Fungsional** | [`fig3-2-system-block-diagram.drawio`](./fig3-2-system-block-diagram.drawio) | [`fig3-2-system-block-diagram.drawio.pdf`](./pdf/fig3-2-system-block-diagram.drawio.pdf) | [`fig3-2-system-block-diagram.drawio.png`](./png/fig3-2-system-block-diagram.drawio.png) | `155 × 169.7 mm` | **3.2.1** & **3.2.3** |
| **Fig. 3.3 — Flowchart Operasional** | [`fig3-3-system-flowchart.drawio`](./fig3-3-system-flowchart.drawio) | [`fig3-3-system-flowchart.drawio.pdf`](./pdf/fig3-3-system-flowchart.drawio.pdf) | [`fig3-3-system-flowchart.drawio.png`](./png/fig3-3-system-flowchart.drawio.png) | `155 × 207.4 mm` | **3.2.1** & **3.2.5** |
| **Fig. 3.4 — Struktur Paket & Byte Budget** | [`fig3-4-packet-frame-structure.drawio`](./fig3-4-packet-frame-structure.drawio) | [`fig3-4-packet-frame-structure.drawio.pdf`](./pdf/fig3-4-packet-frame-structure.drawio.pdf) | [`fig3-4-packet-frame-structure.drawio.png`](./png/fig3-4-packet-frame-structure.drawio.png) | `155 × 188.0 mm` | **3.2.4** & **3.2.5** |
| **Fig. 3.5 — Mitigasi Tabrakan & Pacing UGV** | [`fig3-5-collision-mitigation-pacing.drawio`](./fig3-5-collision-mitigation-pacing.drawio) | [`fig3-5-collision-mitigation-pacing.drawio.pdf`](./pdf/fig3-5-collision-mitigation-pacing.drawio.pdf) | [`fig3-5-collision-mitigation-pacing.drawio.png`](./png/fig3-5-collision-mitigation-pacing.drawio.png) | `155 × 156.5 mm` | **3.2.1** (pengganti TDMA) |
| **Fig. 3.6 — Metodologi Penelitian** | [`fig3-6-research-methodology.drawio`](./fig3-6-research-methodology.drawio) | [`fig3-6-research-methodology.drawio.pdf`](./pdf/fig3-6-research-methodology.drawio.pdf) | [`fig3-6-research-methodology.drawio.png`](./png/fig3-6-research-methodology.drawio.png) | `155 × 99.2 mm` | **3.2.2 Metodologi** |

---

## 2. Ukuran Paket Data Terukur (Ground-Truth dari `results/20261130_*`)

| Link & Jenis Pesan | Overhead Protokol | Payload JSON Terukur | Ukuran Total Paket / Frame |
| :--- | :--- | :--- | :--- |
| **Hop 1 · Node 1 (`SHM`)** | `28 B` (`IPv4 20 B + UDP 8 B`) | `656–664 B` (median `660 B`) | **`684–692 B`** (`1 Hz`) |
| **Hop 1 · Node 2 (`STABILITY`)** | `28 B` (`IPv4 20 B + UDP 8 B`) | `603–610 B` (median `606 B`) | **`631–638 B`** (`1 Hz`) |
| **Hop 1 · Node 3 (`VICTIM`)** | `28 B` (`IPv4 20 B + UDP 8 B`) | `646–653 B` (median `650 B`) | **`674–681 B`** (`1 Hz`) |
| **Hop 2 · Node Relay (`sik_node`)** | `15 B` (`@SIK|` `5 B` + `CRC32` `8 B` + `|` + `\n`) | `578–681 B` (median `629 B`) | **`593–696 B`** (*5–6 chunk @ 120 B/65 ms*) |
| **Hop 2 · Heartbeat (`sik_hb`)** | `15 B` (`@SIK|` `5 B` + `CRC32` `8 B` + `|` + `\n`) | `398–455 B` (median `405 B`) | **`413–470 B`** (*keep-alive*) |
| **USB Tap → SANCHAR** | *Prefix* serial + `\n` | `TELEMETRY_JSON:` / `SYSTEM_JSON:` / `UAV_JSON:` | `115.2 kbps` (port tunggal) |

---

## 3. Peran Aplikasi Web SANCHAR (Untuk Konteks Pembaca/Penguji)

- **SANCHAR (*Local Telemetry & Link-Quality Analysis Tool*)** adalah aplikasi web lokal (`localhost`) berbasis browser yang berfungsi sebagai **instrumen evaluasi, perekaman, dan verifikasi kinerja tautan komunikasi *dual-hop*** saat eksperimen laboratorium maupun lapangan.
- **Bukan server cloud:** SANCHAR membaca satu port USB-UART aktif (`115.2 kbps`) dari **UGV-01** atau **UAV-01** secara bergantian, menyimpan arsip CSV & SQLite untuk *auditability*, menghitung **PDR**, **PLR**, **Throughput** (tanpa istilah *goodput*), **IAT**, korelasi **Wi-Fi RSSI–PDR**, serta menandai **OWD = NOT MEASURED / N/A** ketika jam antar-perangkat tidak tersinkronisasi UTC.

Untuk meregenerasi ulang seluruh diagram:
```powershell
py -3.14 docs/diagrams/generate_diagrams.py
```
