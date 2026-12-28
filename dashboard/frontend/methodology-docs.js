export const METHODOLOGY_CHAPTERS = [
  {
    id:'doc-concepts', tag:'Konsep dasar',
    title:'Degradasi, buffer, dan arsitektur dua hop',
    keywords:'degradasi cliff effect nlos buffer latest-state ram freertos microsd queue xram hm-trp 512 120 chunked pacing hop 1 hop 2 wsn ugv uav rx-only',
    body:`<p>SANCHAR adalah jaringan relai dua hop (WSN → UGV → UAV) untuk lokasi bencana yang tidak punya jaringan seluler maupun listrik. Tiga istilah di bawah dipakai di seluruh dashboard dan laporan.</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Istilah</th><th>Arti di SANCHAR</th></tr></thead>
      <tbody>
        <tr><td><strong>Degradasi</strong></td><td>Penurunan keandalan komunikasi secara bertahap atau tajam (<em>cliff effect</em>) akibat bertambahnya jarak, penghalang fisik (<strong>NLOS</strong>), interferensi, atau melemahnya sinyal RF. Saat RSSI Wi-Fi turun di bawah <code>&minus;88 dBm</code>, PDR dapat turun drastis ke <code>9,6%–59,8%</code> dan variasi selang kedatangan (<em>jitter</em>) meningkat ke <code>213–1.609 ms</code> meskipun status asosiasi masih tercatat <code>CONNECTED</code>.</td></tr>
        <tr><td><strong>Buffer (3 Lapis)</strong></td><td>Memori penyangga sementara antar-antarmuka berbeda kecepatan. SANCHAR menerapkan <strong>tiga jenis buffer</strong>:<br>
          1. <strong>Latest-State RAM Buffer (UGV):</strong> cache 3 slot di RAM ESP32-S3 yang menyimpan paket JSON valid terakhir dari Node 1, Node 2, dan Node 3 agar informasi tetap tersedia saat node terputus sementara.<br>
          2. <strong>FreeRTOS MicroSD Queue (UGV):</strong> antrean non-blocking berkapasitas record hingga <code>4.096 B</code> sehingga penulisan <code>FULL_LOG</code> ke kartu SD berjalan di <em>task</em> terpisah tanpa memblokir penerimaan UDP maupun pengiriman SiK.<br>
          3. <strong>XRAM Serial Buffer HM-TRP (Radio SiK):</strong> memori internal modul radio sebesar <code>512 B</code>. Karena <code>S14:RTSCTS=0</code> dan <code>S5:ECC=1</code>, pengiriman satu frame <code>615–670 B</code> sekaligus meluap sekitar byte ke-533; UGV mengatasinya dengan <strong>chunked TX non-blocking</strong> (memecah pengiriman per <code>120 B</code> setiap <code>65 ms</code> dengan jeda antar-frame <code>700 ms</code> sehingga okupansi XRAM selalu tertahan <code>&lt; 240 B</code>).</td></tr>
        <tr><td><strong>Hop (Dua-Hop)</strong></td><td>Satu segmen lompatan transmisi nirkabel langsung dari pengirim ke penerima berikutnya:<br>
          &bull; <strong>Hop 1 (<code>WSN → UGV</code>):</strong> Node 1 (<code>SHM</code>), Node 2 (<code>STABILITY</code>), dan Node 3 (<code>VICTIM</code>) mengirim paket UDP <code>1 Hz</code> ke SoftAP <code>UGV_CLUSTER_01</code> (<code>192.168.11.1:5005</code>, Wi-Fi <code>2,4 GHz</code> kanal 6).<br>
          &bull; <strong>Hop 2 (<code>UGV → UAV</code>):</strong> <code>UGV-01</code> meneruskan ringkasan node secara bergiliran (<em>round-robin</em>) dalam frame <code>@SIK|&lt;CRC32_8HEX&gt;|&lt;JSON&gt;\n</code> melalui radio telemetry <strong>Holybro SiK 433 MHz</strong> ke <code>UAV-01</code> yang berjalan <strong>murni RX-only tanpa Wi-Fi/Bluetooth</strong> demi efisiensi daya dan isolasi interferensi.</td></tr>
      </tbody>
    </table></div>
    <div class="docs-pipeline">
      <div class="docs-pipe-step"><strong>1. WSN Nodes (N1–N3)</strong><span>Sampling struktur, stabilitas lereng, dan akustik korban; transmisi JSON UDP 1 Hz.</span></div>
      <div class="docs-pipe-step"><strong>2. UGV-01 (ESP32-S3)</strong><span>SoftAP UDP:5005, SequenceTracker, Zone Monitor 1 Hz, RAM Buffer, MicroSD, &amp; Chunked SiK TX.</span></div>
      <div class="docs-pipe-step"><strong>3. UAV-01 (ESP32 DevKit V1)</strong><span>RX-Only 433 MHz (Wi-Fi/BT mati), validasi IEEE CRC-32, &amp; pelacakan QoS udara.</span></div>
      <div class="docs-pipe-step"><strong>4. SANCHAR Dashboard</strong><span>Akuisisi satu port USB UART aktif (UGV atau UAV) serta analisis arsip CSV/JSONL lokal.</span></div>
    </div>`
  },
  {
    id:'doc-qos', tag:'Metrik QoS dan RF',
    title:'Metrik QoS dan kualitas sinyal RF',
    keywords:'pdr plr throughput iat inter-arrival time jitter rfc 3393 rssi noise floor snr ema alpha multipath owd one-way delay not measured utc ati7',
    body:`<p>Semua metrik QoS dihitung per sesi boot: <code>(node_id, boot_id)</code> pada Hop 1 dan <code>(ugv_boot_id, uav_boot_id)</code> pada Hop 2. Nomor urut dari boot yang berbeda tidak pernah dicampur.</p>
    <code class="formula">PDR = unique_RX / (seq_max − seq_min + 1) × 100%   |   PLR = 100% − PDR</code>
    <code class="formula">Throughput = (8 × total_byte_unik) / durasi_observasi_positif (detik)   [bit/s atau kbps]</code>
    <code class="formula">IAT_k = t_k − t_(k−1) [ms]   |   Jitter (iat_jitter_ms) = |IAT_k − IAT_(k−1)| [ms]</code>
    <code class="formula">EMA_baru = (0,25 × RSSI_terkini) + (0,75 × EMA_lama)   |   SNR = RSSI − Noise_Floor [dB]</code>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Metrik</th><th>Arti dan satuan</th></tr></thead>
      <tbody>
        <tr><td><strong>PDR</strong> (<em>Packet Delivery Ratio</em>)</td><td>Rasio keberhasilan penerimaan nomor urut unik dalam jendela observasi aktif. Nilai <code>100%</code> berarti seluruh <code>seq</code> dari awal hingga akhir jendela diterima tanpa celah.</td></tr>
        <tr><td><strong>PLR</strong> (<em>Packet Loss Ratio</em>)</td><td>Persentase paket hilang pada jendela observasi (<code>100% − PDR</code>). Contoh: penerimaan <code>183</code> dari <code>184</code> frame menghasilkan <code>PDR 99,46%</code> dan <code>PLR 0,54%</code>.</td></tr>
        <tr><td><strong>Throughput</strong></td><td>Laju bit muatan bersih unik yang benar-benar diterima aplikasi dibagi durasi observasi aktual (<code>bit/s</code> atau <code>kbps</code>). Berbeda dari <em>air data rate</em> mentah radio SiK (<code>64 kbps</code>) yang masih memuat overhead header <code>@SIK|</code>, CRC-32, koreksi error Golay FEC (<code>ECC=1</code>), chunking <code>120 B</code>, jeda antar-frame <code>700 ms</code>, serta polling <code>ATI7</code>.</td></tr>
        <tr><td><strong>IAT</strong> (<em>Inter-Arrival Time</em>)</td><td>Selang waktu kedatangan antara dua paket valid berurutan (<code>ms</code>). Interval kirim node WSN adalah <code>1.000 ms</code> (median nominal Hop 1 <code>999–1.000 ms</code>); pada Hop 2 (<em>round-robin</em> + chunking + <code>ATI7</code>), median IAT nominal sekitar <code>1.559 ms</code>.</td></tr>
        <tr><td><strong>Jitter</strong> (<code>iat_jitter_ms</code>)</td><td>Variasi absolut selisih dua nilai IAT berurutan (<code>|IAT_k − IAT_{k−1}|</code> dalam <code>ms</code>). Mengukur keteraturan kedatangan paket di penerima, <strong>bukan</strong> variasi delay satu arah RFC 3393.</td></tr>
        <tr><td><strong>RSSI</strong> (<em>Received Signal Strength Indicator</em>)</td><td>Kekuatan sinyal terima dalam skala logaritmik negatif <code>dBm</code> (<strong>makin mendekati <code>0 dBm</code>, sinyal makin kuat</strong>). Pada Wi-Fi Hop 1: <code>&minus;55 dBm</code> sangat kuat, <code>&minus;80 dBm</code> batas minimum <code>usable_mask</code>, dan <code>&lt; &minus;88 dBm</code> zona degradasi tajam. Pada SiK 433 MHz Hop 2 (dari register <code>ATI7</code>), nilai dBm diturunkan dari <code>dBm = raw / 1,9 − 127</code>.</td></tr>
        <tr><td><strong>Noise Floor</strong></td><td>Tingkat derau latar belakang kanal RF dalam <code>dBm</code>. Nilai yang semakin negatif (misalnya <code>&minus;100</code> s.d. <code>&minus;116 dBm</code>) menandakan spektrum radio yang bersih.</td></tr>
        <tr><td><strong>SNR</strong> (<em>Signal-to-Noise Ratio</em>)</td><td>Margin kekuatan sinyal terhadap derau latar (<code>RSSI − Noise Floor</code> dalam <code>dB</code>). SNR tinggi (misalnya <code>78,9 dB</code> pada uji dekat) menunjukkan margin link sangat kuat, sedangkan <code>SNR &approx; 0 dB</code> menandakan sinyal tenggelam di derau latar.</td></tr>
        <tr><td><strong>EMA</strong> (<em>Exponential Moving Average</em>)</td><td>Filter penghalus RSSI Wi-Fi di UGV dengan koefisien <code>Config::RSSI_EMA_ALPHA = 0,25</code> tiap <code>1 detik</code>. Contoh: saat <code>EMA_lama = &minus;78 dBm</code> lalu terjadi fluktuasi <em>multipath</em> sesaat ke <code>&minus;86 dBm</code>, <code>EMA_baru = (0,25 × &minus;86) + (0,75 × &minus;78) = &minus;80,0 dBm</code>. Lonjakan sesaat teredam, tetapi penurunan nyata tetap terlihat dalam <code>3–4 detik</code> ketika UGV benar-benar menjauh.</td></tr>
        <tr><td><strong>OWD</strong> (<em>One-Way Delay</em>)</td><td>Waktu tempuh satu arah dari pengirim ke penerima. Karena jam internal ESP32 pada Node, UGV, dan UAV hanya memakai <code>millis()</code> lokal sejak boot tanpa sinkronisasi UTC (<code>tx_ts_utc_ms = 0</code>, <code>time_sync_valid = false</code>, belum ada PPS/NTP), OWD selalu ditampilkan <code>NOT MEASURED</code>.</td></tr>
      </tbody>
    </table></div>`
  },
  {
    id:'doc-units', tag:'Satuan byte dan bit',
    title:'Satuan: byte (B) dan bit (b)',
    keywords:'satuan byte bit B b kbps bit/s kiB ukuran paket payload kapasitas memori kecepatan udara',
    body:`<p>Dashboard, laporan, dan dokumen SANCHAR membedakan <code>B</code> (byte) dan <code>b</code> (bit).</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Simbol</th><th>Arti</th><th>Dipakai untuk</th></tr></thead>
      <tbody>
        <tr><td><code>B</code> (huruf besar)</td><td><strong>Byte</strong> (<code>1 B = 8 bit</code>)</td><td>Dipakai untuk <strong>ukuran paket, panjang frame, dan kapasitas memori/buffer</strong>:<br>
          &bull; Payload UDP Hop 1: <code>367–431 B</code> (sebelum blok GNSS) dan <code>594–670 B</code> (setelah blok <code>data.gnss</code> aditif, batas maksimum <code>1.024 B</code>).<br>
          &bull; Frame SiK Hop 2: <code>sik_node</code> <code>571–670 B</code> dan heartbeat <code>sik_hb</code> <code>269–354 B</code> (batas parser <code>SIK_MAX_FRAME_LEN = 832 B</code>).<br>
          &bull; XRAM serial radio HM-TRP: <code>512 B</code> (dikirim bertahap <code>120 B</code> per chunk).<br>
          &bull; Antrean MicroSD FreeRTOS: <code>4.096 B</code> (<code>4 KiB</code>).<br>
          &bull; Estimasi muatan agregasi ke server pusat: <code>2.033–2.055 B</code> (1 klaster / 3 node) dan <code>3.982–4.026 B</code> (2 klaster / 6 node).</td></tr>
        <tr><td><code>b</code> (huruf kecil)</td><td><strong>bit</strong> (<code>1 bit = 1/8 Byte</code>)</td><td>Dipakai untuk <strong>laju transmisi data (<em>Throughput</em> dan <em>air speed</em>)</strong>:<br>
          &bull; Satuan Throughput: <code>bit/s</code> atau <code>kbps</code> (<em>kilobit per detik</em>, <code>1 kbps = 1.000 bit/s</code>).<br>
          &bull; Laju udara radio SiK (<code>S2:AIR_SPEED</code>): <code>64 kbps</code> (<code>64.000 bit/s &approx; 8.000 B/s</code> sebelum overhead).<br>
          &bull; Rentang Throughput tipikal: Hop 1 <code>2,86–3,44 kbps/node</code> (pre-GNSS) &amp; <code>4,26–5,37 kbps/node</code> (post-GNSS); Hop 2 UAV sekitar <code>2,95–3,67 kbps</code>.</td></tr>
      </tbody>
    </table></div>`
  },
  {
    id:'doc-buffer-zone', tag:'Kesegaran data dan zona',
    title:'Kesegaran data (STALE) dan Zone Monitor Wi-Fi',
    keywords:'data_state unavailable available stale retensi payload wifi zone monitor zone_id bitmask debounce zone_confirm_polls connected_mask usable_mask trilaterasi indoor positioning',
    body:`<h3>Koneksi fisik dan kesegaran data (<code>data_state</code>)</h3>
    <p>UGV memisahkan status asosiasi Wi-Fi (<code>link_state</code>) dari status kesegaran cache di <em>Latest-State RAM Buffer</em> (<code>data_state</code>):</p>
    <ul>
      <li><span class="badge gray">UNAVAILABLE</span>: Sejak UGV menyala (<em>boot</em>), belum pernah ada satu pun paket telemetri valid yang diterima dari node tersebut.</li>
      <li><span class="badge teal"><span class="dot"></span>AVAILABLE</span>: Cache RAM memegang paket valid terbaru yang berumur <strong>kurang dari <code>3.000 ms</code> (<code>&lt; 3 detik</code>)</strong>.</li>
      <li><span class="badge amber"><span class="dot"></span>STALE</span>: Cache RAM sudah pernah berisi data valid, namun <strong>tidak menerima <code>seq</code> baru yang valid selama <code>&ge; 3.000 ms</code> (<code>&ge; 3 detik</code>)</strong>. Saat berstatus <code>STALE</code>, payload JSON valid terakhir di RAM <strong>tidak dihapus</strong> dan tetap dapat diteruskan ke snapshot maupun relay SiK; begitu node kembali mengirim <code>seq</code> baru, status otomatis pulih ke <code>AVAILABLE</code>.</li>
    </ul>
    <h3>Lima langkah Zone Monitor Wi-Fi (setiap 1.000 ms)</h3>
    <ol>
      <li><strong>Polling Stasiun SoftAP &amp; Pemetaan IP Statis:</strong> UGV membaca daftar stasiun <code>UGV_CLUSTER_01</code> (<code>esp_wifi_ap_get_sta_list</code> &amp; <code>esp_netif_get_sta_list</code>), mencocokkan IP statis (<code>.11</code>=N1, <code>.12</code>=N2, <code>.13</code>=N3), lalu menetapkan <code>link_state</code> (<code>CONNECTED</code>, <code>DISCONNECTED</code>, atau <code>UNKNOWN</code>) dan membaca <code>rssiDbm</code>.</li>
      <li><strong>Pembaruan RSSI EMA:</strong> jika node terasosiasi, UGV memperbarui <code>rssi_ema_dbm</code> menggunakan bobot <code>&alpha; = 0,25</code>.</li>
      <li><strong>Pembentukan Bitmask Asosiasi (<code>connected_mask</code> / <code>raw_zone_id</code>):</strong> Node 1 menyumbang bit 0 (nilai <code>1</code>), Node 2 bit 1 (nilai <code>2</code>), dan Node 3 bit 2 (nilai <code>4</code>), membentuk tepat 8 kombinasi zona (<code>0–7</code>).</li>
      <li><strong>Konfirmasi Debounce (<code>ZONE_CONFIRM_POLLS = 2</code>):</strong> perubahan <code>raw_zone_id</code> ditampung lebih dulu sebagai kandidat; <code>zone_id</code> resmi baru berubah dan memicu <code>zone_transition</code> + <code>cluster_snapshot</code> apabila pola yang sama bertahan selama <strong>2 siklus polling berturut-turut (<code>&approx; 2 detik</code>)</strong> agar bebas <em>flapping</em> di tepi jangkauan.</li>
      <li><strong>Filter Kelayakan Tautan (<code>usable_mask</code>):</strong> bit node pada <code>usable_mask</code> hanya bernilai <code>1</code> bila memenuhi <strong>tiga syarat sekaligus</strong>: (a) <code>link_state == CONNECTED</code>, (b) <code>data_state == AVAILABLE</code> (<code>&lt; 3 detik</code>), dan (c) <code>rssi_ema_dbm &ge; &minus;80 dBm</code>.</li>
    </ol>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>zone_id</th><th>Biner (N3 N2 N1)</th><th>zone_label</th><th>Node terhubung</th></tr></thead>
      <tbody>
        <tr><td><code>0</code></td><td><code>000</code></td><td><code>NO_NODE</code></td><td>Tidak ada node terhubung ke SoftAP UGV</td></tr>
        <tr><td><code>1</code></td><td><code>001</code></td><td><code>NODE1_ONLY</code></td><td>Hanya Node 1 (<code>SHM</code>)</td></tr>
        <tr><td><code>2</code></td><td><code>010</code></td><td><code>NODE2_ONLY</code></td><td>Hanya Node 2 (<code>STABILITY</code>)</td></tr>
        <tr><td><code>3</code></td><td><code>011</code></td><td><code>NODE1_NODE2</code></td><td>Node 1 (<code>SHM</code>) &amp; Node 2 (<code>STABILITY</code>)</td></tr>
        <tr><td><code>4</code></td><td><code>100</code></td><td><code>NODE3_ONLY</code></td><td>Hanya Node 3 (<code>VICTIM</code>)</td></tr>
        <tr><td><code>5</code></td><td><code>101</code></td><td><code>NODE1_NODE3</code></td><td>Node 1 (<code>SHM</code>) &amp; Node 3 (<code>VICTIM</code>)</td></tr>
        <tr><td><code>6</code></td><td><code>110</code></td><td><code>NODE2_NODE3</code></td><td>Node 2 (<code>STABILITY</code>) &amp; Node 3 (<code>VICTIM</code>)</td></tr>
        <tr><td><code>7</code></td><td><code>111</code></td><td><code>ALL_NODES</code></td><td>Ketiga node (N1, N2, N3) terhubung bersamaan</td></tr>
      </tbody>
    </table></div>
    <div class="docs-callout amber"><strong>Batas tafsir zona</strong><code>zone_id</code> adalah klasifikasi cakupan asosiasi dan kelayakan tautan Wi-Fi, <strong>bukan</strong> estimasi koordinat posisi maupun trilaterasi <em>indoor positioning</em>, karena RSSI tetap dipengaruhi pantulan lingkungan (<em>multipath</em>) dan orientasi antena.</div>`
  },
  {
    id:'doc-sik-states', tag:'Status link SiK',
    title:'Status link SiK, sequence window, dan audit QoS',
    keywords:'link_state sik_rf_state waiting connected degraded disconnected 4500 9000 accepted out_of_order duplicate outside_window crc_error framing_error frame_overflow match review_difference',
    body:`<h3>Status link SiK 433 MHz di UAV-01 dan UGV-01</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Perangkat</th><th>Status</th><th>Kondisi</th></tr></thead>
      <tbody>
        <tr><td rowspan="4"><strong>UAV-01</strong><br><span class="muted small">Berdasarkan <code>last_rx_age_ms</code></span></td><td><span class="badge gray">WAITING</span></td><td>Belum ada satu frame <code>@SIK</code> valid pun yang diterima sejak UAV menyala.</td></tr>
        <tr><td><span class="badge teal"><span class="dot"></span>CONNECTED</span></td><td>Frame valid terakhir berumur <code>&lt; 4.500 ms</code> (<code>&lt; 4,5 detik</code>).</td></tr>
        <tr><td><span class="badge amber"><span class="dot"></span>DEGRADED</span></td><td>Tidak ada frame valid selama <code>4.500–8.999 ms</code> (memberi toleransi jeda non-blocking polling <code>ATI7</code> di UGV sekitar ~2,6 detik tanpa memicu putus palsu).</td></tr>
        <tr><td><span class="badge red"><span class="dot"></span>DISCONNECTED</span></td><td>Tidak ada frame valid selama <code>&ge; 9.000 ms</code> (<code>&ge; 9 detik</code>).</td></tr>
        <tr><td rowspan="2"><strong>UGV-01</strong><br><span class="muted small"><code>sik_rf_state</code> via <code>ATI7</code></span></td><td><span class="badge teal"><span class="dot"></span>CONNECTED</span></td><td>Radio lokal mendeteksi paket masuk dan <code>remote_rssi &gt; 0</code> dari radio pasangan di UAV.</td></tr>
        <tr><td><span class="badge red"><span class="dot"></span>DISCONNECTED</span></td><td>Radio pasangan tidak terdeteksi (hanya derau latar <code>SNR &approx; 0 dB</code> dan <code>remote_rssi = null</code>).</td></tr>
      </tbody>
    </table></div>
    <h3>Klasifikasi sequence window 32-bit dan framing</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Status</th><th>Arti</th><th>Pengaruh ke QoS</th></tr></thead>
      <tbody>
        <tr><td><span class="badge teal">ACCEPTED</span></td><td>Header <code>@SIK|</code>, panjang, IEEE CRC-32, dan JSON valid dengan <code>seq</code> baru terurut.</td><td>Menambah <code>unique_RX</code> &amp; memperbarui cache terbaru.</td></tr>
        <tr><td><span class="badge amber">OUT_OF_ORDER</span></td><td>Paket valid tiba tidak berurutan tetapi masih berada di dalam <em>sliding window</em> bitmask 32-bit.</td><td>Menambah <code>unique_RX</code> jika bit sequence belum pernah tercatat.</td></tr>
        <tr><td><span class="badge gray">DUPLICATE</span></td><td>Nomor urut sudah pernah tercatat sebelumnya pada <code>boot_id</code> yang sama.</td><td>Menambah counter duplikat; <strong>tidak</strong> menambah <code>unique_RX</code>.</td></tr>
        <tr><td><span class="badge amber">OUTSIDE_WINDOW</span></td><td>Nomor urut tertinggal lebih dari 32 langkah di belakang <code>highest_seq</code>.</td><td><strong>Tidak</strong> menambah <code>unique_RX</code>.</td></tr>
        <tr><td><span class="badge red">CRC_ERROR</span></td><td>Checksum IEEE CRC-32 8-hex tidak cocok akibat korupsi bit di kanal udara 433 MHz.</td><td>Dibuang demi integritas data; menaikkan <code>crc_errors</code>.</td></tr>
        <tr><td><span class="badge red">FRAMING_ERROR / FRAME_OVERFLOW</span></td><td>Delimiter <code>@SIK|</code> rusak atau panjang baris melampaui <code>SIK_MAX_FRAME_LEN</code> (<code>832 B</code>).</td><td>Dibuang; menaikkan <code>framing_errors</code>.</td></tr>
        <tr><td><span class="badge teal">MATCH</span> / <span class="badge amber">REVIEW_DIFFERENCE</span></td><td>Status validasi silang perhitungan PDR logger Python terhadap ringkasan kumulatif firmware UGV (<code>qos_validation_status</code>).</td><td><code>MATCH</code> bila selisih <code>&le; 0,5</code> poin persentase; <code>REVIEW_DIFFERENCE</code> bila berbeda jendela tangkap awal/akhir.</td></tr>
      </tbody>
    </table></div>`
  },
  {
    id:'doc-rf-arch', tag:'Profil radio dan perangkat',
    title:'Profil radio SiK 433 MHz (S0–S15) dan spesifikasi perangkat',
    keywords:'sik radio profile s0 s1 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 s12 s13 s14 s15 fhss gfsk 76,8 khz 79,55 khz 33,65 khz shm random forest stability gradient boosting victim transformer gpio16 gpio17 gpio18',
    body:`<h3>Mengapa <code>S10=20</code> dan <code>S15=131</code></h3>
    <p>Pada pita frekuensi kerja Indonesia <code>433.050–434.800 kHz</code> (rentang <code>1.750 kHz</code>), jarak antar-kanal loncatan frekuensi (<em>FHSS channel spacing</em>) ditentukan oleh rumus:</p>
    <code class="formula">Channel_Spacing = (MAX_FREQ − MIN_FREQ) / (NUM_CHANNELS + 2)</code>
    <p>Pengaturan bawaan <code>S10=50</code> menghasilkan lebar kanal hanya <code>1.750 / 52 = 33,65 kHz</code>, lebih sempit dari lebar pita modulasi GFSK <code>64 kbps</code> (<code>~76,8 kHz</code>), sehingga kanal saling bertabrakan dan radio gagal sinkron. Dengan menyetel <strong><code>S10=20</code></strong> (lebar kanal <strong><code>79,55 kHz</code></strong>, lebih lebar dari <code>76,8 kHz</code>) dan <strong><code>S15:MAX_WINDOW=131 ms</code></strong>, kedua radio terkunci stabil dengan SNR tinggi.</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Register</th><th>Nilai</th><th>Register</th><th>Nilai</th></tr></thead>
      <tbody>
        <tr><td><code>S0:FORMAT</code> / <code>S1:SERIAL_SPEED</code></td><td><code>26</code> / <code>57</code> (57600 baud)</td><td><code>S8:MIN_FREQ</code> / <code>S9:MAX_FREQ</code></td><td><code>433050</code> / <code>434800</code> kHz</td></tr>
        <tr><td><code>S2:AIR_SPEED</code> / <code>S3:NETID</code></td><td><code>64</code> kbps / <code>80</code></td><td><code>S10:NUM_CHANNELS</code> / <code>S11:DUTY_CYCLE</code></td><td><code>20</code> ch / <code>100%</code></td></tr>
        <tr><td><code>S4:TXPOWER</code> / <code>S5:ECC</code></td><td><code>20</code> dBm (100 mW) / <code>1</code> (Golay FEC)</td><td><code>S12:LBT_RSSI</code> / <code>S13:MANCHESTER</code></td><td><code>0</code> / <code>0</code></td></tr>
        <tr><td><code>S6:MAVLINK</code> / <code>S7:OPPRESEND</code></td><td><code>0</code> (Raw Framing) / <code>1</code></td><td><code>S14:RTSCTS</code> / <code>S15:MAX_WINDOW</code></td><td><code>0</code> (Tanpa RTS/CTS) / <code>131</code> ms</td></tr>
      </tbody>
    </table></div>
    <h3>Spesifikasi perangkat dan pin</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Unit</th><th>Alamat dan antarmuka</th><th>Sensor utama</th><th>Model atau peran</th></tr></thead>
      <tbody>
        <tr><td><strong>Node 1 · SHM</strong></td><td><code>192.168.11.11</code> · UDP <code>4210</code> · NEO-6M</td><td><code>strain_ue</code>, <code>pressure_kpa</code>, <code>accel_rms_x/y/z_m_s2</code></td><td>Random Forest (kesehatan struktur)</td></tr>
        <tr><td><strong>Node 2 · STABILITY</strong></td><td><code>192.168.11.12</code> · UDP <code>4211</code> · NEO-6M</td><td><code>rainfall_mm_h</code>, <code>slope_deg</code>, <code>soil_moisture_pct</code></td><td>Gradient Boosting (stabilitas tanah/lereng)</td></tr>
        <tr><td><strong>Node 3 · VICTIM</strong></td><td><code>192.168.11.13</code> · UDP <code>4212</code> · NEO-6M</td><td><code>acoustic_rms</code>, <code>acoustic_centroid_hz</code>, <code>vibration_rms</code>, <code>vibration_dominant_hz</code></td><td>Transformer Encoder (deteksi korban)</td></tr>
        <tr><td><strong>UGV-01 · ESP32-S3</strong></td><td>SoftAP <code>192.168.11.1:5005</code> · SiK <code>TX=17, RX=18</code></td><td>MicroSD SPI2 <code>GPIO10–13</code>, NEO-M8N, polling non-blocking <code>ATI7</code></td><td>Gateway klaster, RAM buffer, &amp; pengirim SiK</td></tr>
        <tr><td><strong>UAV-01 · ESP32 DevKit V1</strong></td><td>SiK <code>TX=17</code>, auto-detect <code>RX=16 / 18</code></td><td>Decoder <code>@SIK|CRC32|JSON</code> · output USB <code>UAV_JSON:</code> 115200</td><td>Penerima udara RX-only (Wi-Fi &amp; BT mati)</td></tr>
      </tbody>
    </table></div>`
  },
  {
    id:'doc-sd-gnss', tag:'MicroSD dan GNSS',
    title:'MicroSD, GNSS, baud rate GPS, dan jarak Haversine',
    keywords:'microsd sd_status sd_ready sd_queue_dropped sd_write_errors full_log gnss gps neo-6m neo-m8n fix_valid no_fix 2d 3d user provided measured haversine baud baudrate baud err uart invalid 38400 57600 115200 9600 19200 4800 230400 auto-baud ubx ubx-nav-pvt ubx-nav-dop flight controller pixhawk gps_baud gps_scan gps_diag nvs preferences',
    body:`<h3>Task MicroSD terpisah (<code>sd_status</code>)</h3>
    <p>Pencatatan <code>FULL_LOG</code> pada UGV dijalankan oleh task FreeRTOS terpisah. Apabila kartu MicroSD belum terpasang atau gagal di-mount (<code>sd_ready = false</code>), UGV hanya menaikkan penghitung <code>sd_queue_dropped</code> atau <code>sd_write_errors</code>. Penerimaan UDP dari node dan pengiriman SiK ke UAV tetap berjalan.</p>
    <h3>Status GNSS dan jarak di peta</h3>
    <ul>
      <li><strong>Status Fiksasi (<code>data.gnss</code>):</strong> <code>fix_valid = true/false</code> dengan tipe <code>NO_FIX</code>, <code>2D</code>, atau <code>3D</code>. Selama modul GPS belum mengunci satelit, posisi ditampilkan jujur sebagai <code>NOT MEASURED</code> (bukan koordinat <code>0, 0</code>).</li>
      <li><strong>Pemisahan Provenance Peta:</strong> Koordinat hasil bacaan NMEA atau UBX diberi label <code>MEASURED (GNSS FIX)</code>, sedangkan titik referensi yang ditandai pengguna melalui dashboard diberi label eksplisit <code>USER PROVIDED (PIN MANUAL)</code> tanpa memodifikasi berkas log mentah.</li>
    </ul>
    <code class="formula">d = 2R · arcsin(√(sin²(Δφ/2) + cos(φ₁)·cos(φ₂)·sin²(Δλ/2)))   [R = 6.371.000 m · Haversine WGS84]</code>
    <h3>Baud rate GPS UGV (NEO-6M dan M8N flight controller)</h3>
    <p>Modul GPS <strong>M8N bawaan Flight Controller</strong> (Pixhawk, ArduPilot, PX4, BN-880, Radiolink) sering menggunakan baud rate <code>38400</code>, <code>57600</code>, atau <code>115200</code> (bukan <code>9600</code>) dan banyak yang dikonfigurasi hanya mengirim frame biner <strong>UBX</strong> (<code>UBX-NAV-PVT</code> + <code>UBX-NAV-DOP</code>) dengan NMEA dimatikan. Firmware UGV mendeteksi baud secara otomatis tanpa blocking dan membaca NMEA-0183 maupun UBX secara <em>read-only</em>. Konfigurasi EEPROM modul GPS tidak diubah, jadi modul aman dikembalikan ke flight controller.</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Baud (UART2)</th><th>Keterangan</th></tr></thead>
      <tbody>
        <tr><td><code>AUTO</code> (Default)</td><td>Memindai otomatis <code>9600 &rarr; 38400 &rarr; 57600 &rarr; 115200 &rarr; 19200 &rarr; 4800 &rarr; 230400</code> (<code>2,5 detik</code> per kandidat), mengunci saat menerima <code>&ge; 2</code> NMEA atau <code>&ge; 1</code> UBX valid, lalu menyimpannya ke NVS ESP32-S3.</td></tr>
        <tr><td><code>9600</code></td><td>Bawaan pabrik u-blox NEO-6M / NEO-M8N standar NMEA.</td></tr>
        <tr><td><code>38400</code> / <code>57600</code> / <code>115200</code></td><td>Baud rate paling umum pada GPS M8N Flight Controller (ArduPilot/PX4/INAV/Betaflight).</td></tr>
        <tr><td><code>4800</code> / <code>19200</code> / <code>230400</code></td><td>Opsi tambahan untuk modul NMEA lama maupun receiver rate tinggi.</td></tr>
      </tbody>
    </table></div>
    <p>Ada empat cara mengganti baud rate GPS UGV:</p>
    <ol>
      <li><strong>Otomatis (<code>AUTO</code>).</strong> Cukup hubungkan GPS ke <code>UART2</code> (<code>RX=GPIO16</code>, <code>TX=GPIO15</code>, daya <strong><code>5V</code></strong> dan <code>GND</code>). Ketika byte mulai mengalir, firmware mendeteksi baud dan protokol (<code>NMEA</code> / <code>UBX</code>) secara otomatis.</li>
      <li><strong>Dari dashboard (USB atau BLE).</strong> Saat sesi live UGV aktif, klik tombol <strong>Atur Baud</strong> pada kartu status <code>GPS · UART2 RX16/TX15</code> di halaman <strong>Ringkasan</strong>, pilih <code>AUTO</code> atau angka baud spesifik, lalu klik <strong>Terapkan Baud Rate</strong>.</li>
      <li><strong>Perintah serial USB (<code>115200</code>, akhiran <code>\\n</code>) atau BLE.</strong> Perubahan langsung aktif dan otomatis tersimpan ke NVS agar tetap diingat setelah reboot.</li>
    </ol>
    <pre class="docs-pre"># Cek baud aktif, protokol (NMEA/UBX), jumlah byte RX, dan error checksum
GPS_DIAG

# Paksa baud rate spesifik (tersimpan di NVS lintas reboot)
GPS_BAUD 38400
GPS_BAUD 57600
GPS_BAUD 115200
GPS_BAUD 9600

# Kembalikan ke mode Auto-Baud atau paksa scan ulang semua kandidat baud sekarang
GPS_BAUD AUTO
GPS_SCAN</pre>
    <ol start="4">
      <li><strong>Nilai bawaan di kode atau <code>platformio.ini</code>.</strong> Untuk menetapkan nilai bawaan baru saat <em>flashing</em>, ubah <code>GpsConfig::UART_BAUD</code> dan <code>AUTO_BAUD_DEFAULT</code> di <code>firmware/ugv/esp32s3_ugv/src/main.cpp</code>, atau tambahkan flag build di <code>firmware/ugv/esp32s3_ugv/platformio.ini</code> (<code>-DGPS_UART_BAUD=38400</code> dan opsional <code>-DGPS_AUTO_BAUD_DEFAULT=false</code>), lalu unggah lewat <code>pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM31</code>. Nilai compile-time baru otomatis menyinkronkan NVS pada boot pertama.</li>
    </ol>`
  },
  {
    id:'doc-scenarios', tag:'Skenario pengujian',
    title:'Skenario pengujian E1–E4',
    keywords:'skenario e1 e2 e3 e4 baseline mobilitas los nlos klaster server gap grafik interpolasi',
    body:`<p>Pengujian lapangan SANCHAR dibagi menjadi empat skenario.</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Skenario</th><th>Konfigurasi</th><th>Yang dievaluasi</th></tr></thead>
      <tbody>
        <tr><td><strong>E1 · Baseline Nominal</strong></td><td>Ketiga node dan UGV pada jarak referensi dengan sinyal kuat (<code>RSSI &gt; &minus;85 dBm</code>) dan modul GNSS aktif.</td><td>Memverifikasi PDR nominal (target <code>&ge; 95%</code>), Throughput pasca-GNSS, konsistensi IAT <code>~1.000 ms</code>, dan kecocokan firmware vs logger (<code>MATCH</code>).</td></tr>
        <tr><td><strong>E2 · Mobilitas UGV</strong></td><td>Tiga node dipasang tetap dengan cakupan Wi-Fi saling beririsan; UGV bergerak konstan melintasi Fase A (<code>zone_id=1</code>) → Fase B (<code>zone_id=3</code>) → Fase C (<code>zone_id=6</code>).</td><td>Mengukur waktu akuisisi paket pertama saat node baru masuk jangkauan, waktu transisi <code>STALE</code> (<code>&gt; 3 s</code>) saat meninggalkan Node 1, retensi payload RAM, dan akurasi ambang <code>usable_mask &minus;80 dBm</code>.</td></tr>
        <tr><td><strong>E3 · Variasi Jarak LOS vs NLOS</strong></td><td>UGV tetap dengan profil SiK <code>S0–S15</code> dan orientasi antena identik; UAV diuji pada jarak bertingkat di jalur bebas pandang (<strong>LOS</strong>) vs berpenghalang (<strong>NLOS</strong>).</td><td>Memetakan batas jarak operasi efektif Hop 2 berdasarkan PDR, median SNR, RSSI <code>ATI7</code>, serta laju <code>CRC_ERROR</code>.</td></tr>
        <tr><td><strong>E4 · Agregasi Dua Klaster</strong></td><td>Klaster 1 (<code>UGV 1: Node 1–3</code>) dan Klaster 2 (<code>UGV 2: Node 4–6</code>) mengirim secara bergiliran ke UAV untuk diteruskan ke Server Pusat.</td><td>Memvalidasi agregasi 6 sumber tanpa tabrakan kanal (<em>collision</em>) dan memverifikasi ukuran payload UTF-8 JSON (<code>2.033–2.055 B</code> untuk 1 klaster; <code>3.982–4.026 B</code> untuk 2 klaster).</td></tr>
      </tbody>
    </table></div>
    <div class="docs-callout"><strong>Cara grafik menampilkan data kosong</strong>Nilai sensor yang tidak tersedia ditampilkan sebagai <code>N/A</code> (tidak pernah diganti angka <code>0</code>), dan celah waktu antar-sampel lebih dari batas kontinuitas otomatis memutus garis grafik tanpa interpolasi.</div>`
  },
  {
    id:'doc-at-commands', tag:'Perintah AT dan USB',
    title:'Perintah AT radio SiK dan perintah diagnostik USB',
    keywords:'at command +++ ok ati ati2 ati5 ati7 atsx at&w atz ato guard interval eeprom stepSiKLinkPoll non-blocking sik_diag sik_pause sik_apply_433_opt sik_pinscan gps_diag ch9102 ch343 rts reset',
    body:`<p>Modul radio telemetri <strong>Holybro SiK 433 MHz (HM-TRP)</strong> memiliki dua mode operasi pada jalur UART: <strong>Online Data Mode</strong> (transparan meneruskan frame <code>@SIK|CRC32|JSON</code>) dan <strong>AT Command Mode</strong> (membaca statistik RF, memeriksa register <code>S0–S15</code>, serta menulis parameter EEPROM secara terkontrol).</p>
    <h3>Masuk dan keluar mode AT</h3>
    <p>Untuk mencegah data telemetri biasa disalahartikan sebagai perintah, radio SiK mewajibkan <strong>guard interval diam minimal <code>1 detik</code></strong> tanpa byte masuk sebelum mengirim urutan <code>+++</code> (tanpa newline). Setelah radio membalas <code>OK</code>, seluruh perintah berikut dapat dikirim dengan akhiran <code>\\r\\n</code>:</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Perintah</th><th>Sifat</th><th>Fungsi</th></tr></thead>
      <tbody>
        <tr><td><code>+++</code></td><td>Transisi Mode</td><td>Masuk dari <em>Online Data Mode</em> ke <em>AT Command Mode</em> setelah jeda hening <code>&ge; 1 detik</code>; radio merespons <code>OK</code>.</td></tr>
        <tr><td><code>AT</code></td><td>Read-Only</td><td>Verifikasi jabat tangan (<em>handshake</em>) bahwa modul sudah berada di mode AT (balasan <code>OK</code>).</td></tr>
        <tr><td><code>ATI</code> / <code>ATI2</code></td><td>Read-Only</td><td>Membaca versi firmware SiK radio (<code>ATI</code>) dan tipe board/frekuensi perangkat keras (<code>ATI2</code>).</td></tr>
        <tr><td><code>ATI5</code></td><td>Read-Only</td><td>Menampilkan seluruh tabel register EEPROM aktif <code>S0–S15</code> (baud, air speed, NetID, daya TX, ECC, jumlah kanal, <code>MAX_WINDOW</code>). Wajib dipakai untuk verifikasi pasca-konfigurasi.</td></tr>
        <tr><td><code>ATI7</code></td><td>Read-Only (Kunci RSSI)</td><td>Membaca laporan <strong>RSSI &amp; Noise Floor lokal/remote</strong> (format <code>L/R RSSI: local/remote L/R noise: lnoise/rnoise</code>). Nilai mentah dikonversi ke dBm via <code>dBm = raw / 1,9 &minus; 127</code> dan <code>SNR = RSSI &minus; Noise</code>.</td></tr>
        <tr><td><code>ATS10=20</code>, <code>ATS15=131</code></td><td>Tulis RAM</td><td>Mengubah nilai register sementara di RAM radio (contoh: 20 kanal selebar <code>79,55 kHz</code> dan jendela TDMA <code>131 ms</code>). Belum permanen sebelum <code>AT&amp;W</code>.</td></tr>
        <tr><td><code>AT&amp;W</code></td><td>Tulis EEPROM</td><td>Menyimpan perubahan register <code>S0–S15</code> ke memori permanen EEPROM radio. <strong>Tidak pernah dipanggil saat probe diagnostik <em>read-only</em>.</strong></td></tr>
        <tr><td><code>ATZ</code></td><td>Reboot Radio</td><td>Memulai ulang modul radio agar konfigurasi EEPROM hasil <code>AT&amp;W</code> langsung diterapkan dan keluar kembali ke mode online.</td></tr>
        <tr><td><code>ATO</code></td><td>Keluar AT Mode</td><td>Mengembalikan radio dari <em>AT Command Mode</em> ke <em>Online Data Mode</em>. <strong>Wajib selalu dieksekusi</strong> agar transmisi frame <code>@SIK</code> tidak tertahan di mode perintah.</td></tr>
      </tbody>
    </table></div>
    <h3>Polling <code>ATI7</code> non-blocking di UGV (<code>stepSiKLinkPoll</code>)</h3>
    <p>Agar pemantauan RSSI/Noise/SNR SiK tidak mengganggu penerimaan UDP 1 Hz dari tiga node WSN, firmware UGV menjalankan <em>state machine</em> non-blocking tanpa <code>delay()</code> yang menyisipkan siklus singkat <code>ATI7</code> ke dalam alur normal:</p>
    <div class="docs-pipeline">
      <div class="docs-pipe-step"><strong>1. WAIT_PRE_GUARD</strong><span>Menunggu jalur TX UART1 hening minimal 1 detik setelah chunk terakhir terkirim.</span></div>
      <div class="docs-pipe-step"><strong>2. WAIT_OK</strong><span>Mengirim <code>+++</code> lalu menunggu balasan <code>OK</code> dari HM-TRP secara asinkron.</span></div>
      <div class="docs-pipe-step"><strong>3. WAIT_ATI7</strong><span>Mengirim <code>ATI7\\r\\n</code>, mem-parse <code>L/R RSSI</code> &amp; <code>L/R noise</code>, lalu memperbarui <code>sik_rf_state</code>.</span></div>
      <div class="docs-pipe-step"><strong>4. WAIT_ATO</strong><span>Mengirim <code>ATO\\r\\n</code> agar radio segera kembali ke mode online dan memancarkan <code>sik_status</code>.</span></div>
    </div>
    <h3>Perintah diagnostik USB (115200 baud, akhiran <code>\\n</code>)</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Perintah</th><th>Target</th><th>Fungsi</th></tr></thead>
      <tbody>
        <tr><td><code>SIK_DIAG</code></td><td>UGV &amp; UAV</td><td>Probe <em>read-only</em> otomatis (mencoba baud <code>57600–9600</code>): masuk AT mode, membaca <code>ATI</code>, <code>ATI2</code>, <code>ATI5</code>, <code>ATI7</code>, lalu keluar via <code>ATO</code> tanpa mengubah EEPROM.</td></tr>
        <tr><td><code>SIK_PAUSE</code></td><td>UGV</td><td>Menjeda pengiriman frame SiK dari UGV selama <code>10 detik</code> untuk pengujian diagnostik atau inspeksi kabel tanpa banjir data.</td></tr>
        <tr><td><code>SIK_APPLY_433_OPT</code></td><td>UGV</td><td>Menerapkan profil optimal 433 MHz (<code>ATS10=20</code>, <code>ATS15=131</code>, <code>AT&amp;W</code>, <code>ATZ</code>) lalu memverifikasi ulang lewat <code>ATI5</code>.</td></tr>
        <tr><td><code>SIK_PINSCAN</code></td><td>UAV-01</td><td>Memindai pin GPIO aman secara pasif (mode <code>INPUT</code>) dan mengendus sinyal UART RX untuk memastikan kabel TX radio SiK terhubung ke <code>GPIO16 (RX2)</code> atau <code>GPIO18 (D18)</code>.</td></tr>
        <tr><td><code>GPS_DIAG</code></td><td>UGV</td><td>Menampilkan ringkasan diagnostik receiver GNSS (baud aktif, mode <code>AUTO/MANUAL</code>, protokol <code>NMEA/UBX</code>, byte RX, <code>raw_hex</code>, checksum error, tipe fix, satelit, HDOP).</td></tr>
        <tr><td><code>GPS_BAUD &lt;rate|AUTO&gt;</code></td><td>UGV</td><td>Mengganti baud rate <code>UART2</code> GPS secara langsung (<code>4800</code>, <code>9600</code>, <code>19200</code>, <code>38400</code>, <code>57600</code>, <code>115200</code>, <code>230400</code>, atau <code>AUTO</code>) dan menyimpannya ke NVS.</td></tr>
        <tr><td><code>GPS_SCAN</code></td><td>UGV</td><td>Memicu pemindaian ulang seluruh kandidat baud rate GPS (<code>4800–230400</code>) seketika tanpa reboot UGV.</td></tr>
        <tr><td><code>GPS_PINSCAN</code></td><td>UGV</td><td>Memindai level elektrik (<code>HIGH/LOW/FLOAT</code>) &amp; transisi pulsa pada <code>GPIO16/GPIO15</code> serta pin cadangan; otomatis menukar RX/TX jika sinyal aktif terdeteksi di <code>GPIO15</code>.</td></tr>
        <tr><td><code>GPS_SWAP</code> / <code>GPS_RAW</code> / <code>GPS_INIT_UBX</code></td><td>UGV</td><td>Menukar pin <code>RX/TX UART2</code> (<code>GPIO16&harr;GPIO15</code>), menangkap dump heksadesimal 128 B mentah, atau mengirim aktivasi sementara (<em>RAM-only</em>, EEPROM tidak diubah) <code>UBX-NAV-PVT/DOP</code> + NMEA.</td></tr>
        <tr><td><code>BLE_STATUS</code> / <code>BLE_ON</code> / <code>BLE_OFF</code></td><td>UGV</td><td>Menampilkan status BLE (terhubung, MTU, byte terkirim, drop) atau menyalakan dan mematikan siaran BLE. Bisa dikirim lewat USB maupun BLE.</td></tr>
        <tr><td><code>OTA_ARM</code>, <code>OTA_PUT</code>, <code>OTA_SEND</code>, dan lainnya</td><td>UGV</td><td>Perintah update firmware node. Hanya diterima lewat USB dan biasanya dikirim otomatis oleh tab Update FW. Rinciannya ada di bab Update firmware OTA.</td></tr>
      </tbody>
    </table></div>
    <div class="docs-callout amber"><strong>Chip USB serial: CH9102 dan CH343</strong>Jangan mencolokkan USB langsung ke modul radio SiK ketika pin UART-nya sedang terhubung ke ESP32. Pada board UAV dengan chip <strong>CH9102</strong>, setelah <em>flashing</em> mungkin dibutuhkan pulsa reset RTS singkat (<code>dtr=False, rts=True &rarr; 150 ms &rarr; rts=False</code>) agar ESP32 mulai memancarkan stream <code>UAV_JSON:</code>; sedangkan chip <strong>CH343</strong> pada ESP32-S3 UGV dapat dibuka tanpa memicu reset.</div>`
  },
  {
    id:'doc-dashboard-guide', tag:'Panduan dashboard',
    title:'Fitur dashboard, jenis record, dan istilah antarmuka',
    keywords:'telemetry_json system_json uav_json ugv_rf_ati7 uav_rx tx_only relay via sik boot_id state_version derived coverage unknown ugv_tx_deferred relative_clock_divergence_s serial_pending_bytes index_pending_records provenance hdop offline grid disconnect pintasan keyboard',
    body:`<p>Bab ini menjelaskan kontrol, penanda sumber data, jenis <em>record</em> di Data Explorer, dan istilah yang muncul di 11 halaman dashboard.</p>
    <h3>Prefiks serial, sumber status link, dan kontrol</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Label atau prefiks</th><th>Arti</th></tr></thead>
      <tbody>
        <tr><td><code>TELEMETRY_JSON:</code> / <code>SYSTEM_JSON:</code> / <code>UAV_JSON:</code></td><td>Prefiks baris serial USB <code>115200 baud</code>. Dashboard otomatis mendeteksi peran port aktif sebagai <code>UGV</code>, <code>UAV</code>, atau <code>MIXED</code> dari prefiks ini tanpa konfigurasi manual.</td></tr>
        <tr><td><code>UGV_RF_ATI7</code> / <code>UGV_TX</code> / <code>UAV_RX</code> / <code>TX_ONLY</code></td><td>Asal bukti status link Hop 2: <code>UAV_RX</code> berasal dari frame <code>@SIK</code> yang benar-benar diterima UAV; <code>UGV_RF_ATI7</code> dari polling RSSI <code>ATI7</code> di UGV; <code>TX_ONLY</code>/<code>UGV_TX</code> berarti UGV mengirim frame namun port UAV tidak sedang dipantau.</td></tr>
        <tr><td><code>RELAY VIA SIK</code></td><td>Muncul pada Hop 1 saat dashboard merekam port <strong>UAV-only</strong>: status node/zona Wi-Fi diperoleh dari ringkasan yang direlay UGV lewat radio SiK 433 MHz, bukan tangkapan langsung UDP di UGV.</td></tr>
        <tr><td><code>boot_id</code> / <code>ugv_boot_id</code> / <code>uav_boot_id</code></td><td>Pengenal unik setiap siklus nyala (<em>reboot</em>) perangkat. Nomor urut (<code>seq</code>) tidak pernah dicampur lintas <code>boot_id</code> agar perhitungan PDR/PLR tetap jujur.</td></tr>
        <tr><td><code>state_version</code> &amp; <code>Age estimasi saat RX</code></td><td>Penghitung revisi state di RAM Buffer UGV (<code>Latest-State Buffer</code>) beserta umur paket dalam milidetik saat diterima (atau estimasi umur saat direlay lewat SiK).</td></tr>
        <tr><td><code>DERIVED</code> &amp; <code>Coverage unknown</code></td><td><code>DERIVED</code> pada tabel transisi zona menandakan perubahan diturunkan dari dua sampel valid berurutan; <code>Coverage unknown</code> mencatat total jeda waktu tanpa sampel valid melebihi batas kontinuitas <code>3 detik</code>.</td></tr>
        <tr><td><code>UGV TX / Deferred</code> (<code>ugv_tx_deferred</code>)</td><td>Jumlah frame <code>@SIK</code> yang sudah berhasil dikirim UGV vs frame yang ditunda sementara karena chunked TX atau siklus <code>ATI7</code> masih berlangsung.</td></tr>
        <tr><td><code>Antrean serial</code>, <code>Antrean indeks</code>, &amp; <code>Selisih relatif clock</code></td><td>Metrik kesehatan akuisisi pada kartu <strong>Rekaman terakhir</strong>: byte pending di buffer serial OS, record yang menunggu penulisan ke SQLite, serta selisih laju clock laptop vs <code>millis()</code> ESP32 (<em>drift</em> relatif, <strong>bukan</strong> OWD).</td></tr>
        <tr><td><code>Provenance sumber</code> &amp; <code>Ekspor CSV / JSON / HTML-PDF</code></td><td>Setiap klik baris di <strong>Data Explorer</strong> menampilkan nama berkas asli, nomor record, serta rentang baris sumbernya. Seluruh ekspor mempertahankan berkas mentah tanpa modifikasi.</td></tr>
        <tr><td><code>HDOP</code>, <code>Satelit</code>, &amp; <code>Offline Grid Lokal</code></td><td>Pada <strong>Peta Lokasi Cluster</strong>, <code>HDOP</code> (<em>Horizontal Dilution of Precision</em>) menunjukkan kualitas geometri satelit GNSS (makin kecil makin akurat), dan <code>Offline Grid Lokal</code> menyediakan kanvas grid koordinat tanpa ketergantungan internet.</td></tr>
        <tr><td><code>Ekspor laporan</code></td><td>Tombol di kanan atas halaman, aktif setelah sesi dipilih. Pilihannya: paket grafik akademik <code>.zip</code> (PDF vektor Matplotlib dan potongan LaTeX BAB 4), tabel CSV sesuai filter, ringkasan JSON, laporan HTML yang bisa dicetak ke PDF, dan metadata pengujian.</td></tr>
        <tr><td><code>Update FW</code></td><td>Tab untuk mengirim firmware baru ke Node 1–3 lewat UGV. Lihat bab Update firmware OTA.</td></tr>
      </tbody>
    </table></div>
    <h3>14 jenis record di Data Explorer dan Events</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Kelompok</th><th>Jenis record (<code>record_type</code>)</th><th>Isi</th></tr></thead>
      <tbody>
        <tr><td><strong>Telemetri &amp; Hop 2</strong></td><td><code>udp_rx</code>, <code>sik_rx</code>, <code>sik_tx</code>, <code>sik_status</code>, <code>delivery_status</code></td><td>Paket sensor node di UGV, frame <code>@SIK</code> diterima UAV, transmisi &amp; status RF <code>ATI7</code> dari UGV, serta jejak validasi pengiriman.</td></tr>
        <tr><td><strong>Zona &amp; Buffer</strong></td><td><code>wifi_status</code>, <code>zone_transition</code>, <code>node_state_transition</code>, <code>cluster_snapshot</code></td><td>Polling Zone Monitor 1 Hz, perpindahan zona ter-debounce, transisi <code>AVAILABLE/STALE</code>, dan snapshot gabungan RAM klaster.</td></tr>
        <tr><td><strong>Perangkat &amp; Penyimpanan</strong></td><td><code>sd_status</code>, <code>system_status</code>, <code>ugv_gps</code>, <code>uav_status</code>, <code>uav_ready</code></td><td>Kesehatan kartu MicroSD/queue FreeRTOS, status sistem UGV, fiksasi GNSS NEO-M8N, serta heartbeat &amp; kesiapan boot UAV-01.</td></tr>
      </tbody>
    </table></div>
    <h3>Pengaman dan pintasan keyboard</h3>
    <ul>
      <li><strong>Disconnect dua klik.</strong> Saat perekaman serial aktif, klik pertama mengubah tombol menjadi <code>Konfirmasi putus?</code> selama <code>4 detik</code> agar pengujian lapangan tidak terhenti karena salah klik. Perekaman tetap berjalan di backend lokal meski tab browser ditutup.</li>
      <li><strong>Pintasan keyboard.</strong> <code>1–5</code> membuka halaman Pantau, <code>T</code> mengganti tema gelap dan terang, <code>R</code> memindai ulang port COM saat offline, <code>/</code> fokus ke pencarian (Referensi atau Data Explorer), <code>&larr; / &rarr; / Enter</code> memeriksa titik sampel grafik, <code>Esc</code> menutup dialog atau menu, dan <code>?</code> membuka daftar pintasan.</li>
    </ul>`
  },
  {
    id:'doc-raspi-uav', tag:'UAV Raspberry Pi 5',
    title:'Daemon UAV di Raspberry Pi 5: koneksi dan menjalankan',
    keywords:'raspberry pi 5 raspi5 uav companion ssh lelasakti 100.118.60.107 sanchar_uav_daemon sik_protocol mavlink_gps distance logger_io mavlink-routerd tcp 5760 ttyAMA0 ftdi ttyUSB0 diag ugv-lat nohup systemd git pull scp',
    body:`<p>Pada konfigurasi UAV companion, seluruh decoding paket <code>@SIK</code>, pembacaan GPS Flight Controller, kalkulasi jarak 2D/3D, serta pengiriman konfirmasi <code>uav_ack</code> balik ke UGV dijalankan oleh layanan Python 3 di <strong>Raspberry Pi 5</strong> (<code>100.118.60.107</code>, direktori kerja <code>/home/lelasakti/sanchar_uav/</code>).</p>
    <h3>Modul Python dan antarmuka</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>File</th><th>Lokasi atau antarmuka</th><th>Peran</th></tr></thead>
      <tbody>
        <tr><td><code>sanchar_uav_daemon.py</code></td><td><code>~/sanchar_uav/sanchar_uav_daemon.py</code></td><td>Skrip utama yang membuka radio SiK USB FTDI (<code>57600</code> baud), berlangganan stream GPS MAVLink, mencetak log live terminal, dan mengirim <code>uav_ack</code> (<code>&le; 440 B</code>) balik ke UGV tiap <code>3,0 detik</code> pada celah jeda antar-frame UGV.</td></tr>
        <tr><td><code>sik_protocol.py</code></td><td><code>~/sanchar_uav/sik_protocol.py</code></td><td>Decoder/encoder <code>@SIK|&lt;CRC32_8HEX&gt;|&lt;JSON&gt;\\n</code>, <code>SequenceTracker</code> 32-bit identik C++, kalkulasi QoS Hop 2 (<code>PDR</code>, <code>Throughput</code>, <code>IAT</code>, <code>owd_ms</code> UTC), serta mode probe <code>--diag</code>.</td></tr>
        <tr><td><code>mavlink_gps.py</code></td><td><code>tcp:127.0.0.1:5760</code> (via <code>mavlink-routerd</code>)</td><td>Pembaca MAVLink non-blocking (<code>GPS_RAW_INT</code>, <code>GLOBAL_POSITION_INT</code>, <code>SYSTEM_TIME</code>, <code>VFR_HUD</code>) dengan request rate <code>2 Hz</code>. <strong>Tidak</strong> membuka <code>/dev/ttyAMA0</code> langsung agar tidak bentrok dengan service <code>mavlink-routerd</code>.</td></tr>
        <tr><td><code>distance.py</code> &amp; <code>logger_io.py</code></td><td><code>~/sanchar_uav/logs/uav_&lt;timestamp&gt;/</code></td><td>Menghitung jarak 2D Haversine &amp; 3D slant-range (<code>MSL_DIFF</code> / <code>AGL_REL</code>), lalu menulis <code>serial_raw.jsonl</code>, <code>uav_distance_qos.csv</code>, dan <code>run_manifest.json</code> tanpa menimpa sesi lama.</td></tr>
        <tr><td><code>sanchar-uav.service</code></td><td><code>/etc/systemd/system/sanchar-uav.service</code></td><td>Template unit <code>systemd</code> opsional bila ingin daemon aktif otomatis setelah <code>mavlink-router.service</code> saat Raspi 5 menyala.</td></tr>
      </tbody>
    </table></div>
    <h3>Masuk lewat SSH dan menjalankan daemon</h3>
    <pre class="docs-pre"># 1. Masuk SSH dari terminal/PowerShell laptop
ssh lelasakti@100.118.60.107

# 2. Verifikasi radio SiK FTDI, port FC UART, dan service mavlink-routerd aktif
ls -l /dev/serial/by-id/usb-FTDI* /dev/ttyAMA0
ps aux | grep mavlink-routerd | grep -v grep

# 3. Probe read-only parameter SiK (pastikan S0=26, S6=0, S10=20, S15=131)
python3 ~/sanchar_uav/sanchar_uav_daemon.py --diag

# 4. Jalankan daemon standar (GPS UGV live + GPS FC MAVLink + uav_ack 3 detik)
python3 ~/sanchar_uav/sanchar_uav_daemon.py</pre>
    <h3>Variasi perintah, mode background, dan mengambil log</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Kebutuhan</th><th>Perintah</th></tr></thead>
      <tbody>
        <tr><td>Fallback koordinat UGV (jika GPS UGV masih <code>NO_FIX</code> indoor)</td><td><code>python3 ~/sanchar_uav/sanchar_uav_daemon.py --ugv-lat -7.618234 --ugv-lon 112.846581 --ugv-alt 37.6</code></td></tr>
        <tr><td>Pengujian berdurasi tetap / mode pasif RX-only</td><td>Tambahkan flag <code>--duration 120</code> dan/atau <code>--rx-only</code> (tanpa mengirim <code>uav_ack</code>)</td></tr>
        <tr><td>Tetap berjalan saat terbang meski SSH/Wi-Fi putus</td><td><code>nohup python3 ~/sanchar_uav/sanchar_uav_daemon.py &gt; ~/sanchar_uav/logs/console_latest.log 2&gt;&amp;1 &amp;</code><br>Pantau: <code>tail -f ~/sanchar_uav/logs/console_latest.log</code> &middot; Hentikan aman: <code>pkill -INT -f sanchar_uav_daemon.py</code></td></tr>
        <tr><td>Ambil folder log Raspi 5 ke laptop &amp; impor ke Dashboard</td><td><code>scp -r lelasakti@100.118.60.107:/home/lelasakti/sanchar_uav/logs/uav_* D:\\PA-WSN-UGV-UAV\\results\\raw_data\\</code><br>Lalu impor <code>serial_raw.jsonl</code> lewat tombol <strong>Impor data</strong> di SANCHAR Dashboard.</td></tr>
        <tr><td>Update script dari Git &amp; verifikasi unit test di Raspi 5</td><td><code>cd ~/SANCHAR &amp;&amp; git pull origin main</code> (atau salin file ke <code>~/sanchar_uav/</code>), lalu jalankan <code>python3 -m unittest discover -s ~/sanchar_uav/tests -v</code>.</td></tr>
      </tbody>
    </table></div>`
  },
  {
    id:'doc-ble-wireless', tag:'Koneksi BLE',
    title:'Koneksi BLE antara UGV dan dashboard',
    keywords:'bluetooth ble 5.0 nimble nordic uart service nus sanchar-ugv-01 bleak winrt 6e400001 usb ble toggle esp_coex_prefer_wifi stream buffer 32768 4096 mtu 517 ubec baterai ble_status ble_on ble_off',
    body:`<p>UGV bisa dipantau tanpa kabel USB lewat Bluetooth Low Energy (BLE 5.0, Nordic UART Service) dengan nama siaran <code>SANCHAR-UGV-01</code>. Wi-Fi laptop tetap bebas dipakai untuk internet.</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Parameter</th><th>Nilai di SANCHAR</th></tr></thead>
      <tbody>
        <tr><td><strong>Layanan dan UUID NUS</strong></td><td>Service <code>6E400001-B5A3-F393-E0A9-E50E24DCCA9E</code> &middot; RX Command <code>6E400002-...</code> &middot; TX Notify <code>6E400003-...</code> (MTU diminta hingga <code>517 B</code>, tanpa PIN pairing Windows).</td></tr>
        <tr><td><strong>Koeksistensi Wi-Fi 2,4 GHz</strong></td><td>Firmware mengatur <code>esp_coex_preference_set(ESP_COEX_PREFER_WIFI)</code> sehingga lalu lintas UDP <code>1 Hz</code> dari Node 1–3 ke SoftAP <code>UGV_CLUSTER_01</code> tetap menjadi prioritas utama, sedangkan BLE di laptop berjalan lewat WinRT (<code>bleak</code>) tanpa menyentuh adapter Wi-Fi laptop.</td></tr>
        <tr><td><strong>Buffer dan panjang baris</strong></td><td>Antrean <code>FreeRTOS StreamBuffer</code> non-blocking sebesar <strong><code>32 KiB</code> (<code>32.768 B</code>)</strong> dengan batas panjang baris <strong><code>4.096 B</code></strong> (menampung <code>SYSTEM_JSON:</code> ~250–1.008 B maupun <code>TELEMETRY_JSON:</code> ~1.646–3.497 B secara utuh), dikirim oleh task <code>ble_tx</code> dalam chunk maks <code>240 B</code> setiap <code>8 ms</code>.</td></tr>
        <tr><td><strong>Kontrol di dashboard</strong></td><td>Di bar header kiri atas dashboard tersedia toggle <strong><code>USB | BLE</code></strong>. Kedua mode tidak aktif bersamaan: gunakan <code>BLE</code> saat UGV ditenagai baterai/UBEC <code>5V</code>, dan beralih ke <code>USB</code> bila perlu melakukan upload firmware lewat <code>COM31</code>.</td></tr>
      </tbody>
    </table></div>
    <h3>Cara menyambung lewat BLE</h3>
    <ol>
      <li>Nyalakan <strong>Bluetooth</strong> pada laptop Windows (<em>Quick Settings</em> <code>Win + A</code> atau <em>Settings &rarr; Bluetooth &amp; devices</em>).</li>
      <li>Pastikan UGV menyala (dari baterai/UBEC <code>5V</code> maupun USB); layanan BLE otomatis aktif saat boot dan langsung menyiarkan <code>SANCHAR-UGV-01</code>.</li>
      <li>Pada header SANCHAR Dashboard, klik segmen <strong><code>BLE</code></strong> untuk memindai <code>GET /api/ble/devices</code>, pastikan target <code>SANCHAR-UGV-01</code> terpilih, lalu klik <strong><code>Connect</code></strong>.</li>
      <li><strong>Perintah diagnostik (<code>\\n</code>):</strong> kirim <code>BLE_STATUS</code> (mencetak <code>ready</code>, <code>enabled</code>, <code>connected</code>, <code>mtu</code>, <code>enqueued</code>, <code>dropped</code>, <code>tx_bytes</code> ke serial USB), <code>BLE_OFF</code>, atau <code>BLE_ON</code> baik via USB Serial maupun BLE RX.</li>
    </ol>`
  },
  {
    id:'doc-wiring-troubleshoot', tag:'Wiring dan troubleshooting',
    title:'Wiring perangkat dan troubleshooting lapangan',
    keywords:'wiring pinout gpio telem sik uart1 uart2 spi microsd neo-m8n neo-6m ftdi ttyAMA0 mavlink-routerd ch343 ch9102 com31 ubec 5v troubleshooting powered_off wsn pdr n/a 1280 4096 at_ok no_fix access denied',
    body:`<h3>Wiring antarmodul</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Perangkat</th><th>Subsistem</th><th>Pin dan aturan daya</th></tr></thead>
      <tbody>
        <tr><td><strong>UGV · ESP32-S3</strong></td><td>Radio SiK 433 MHz (<code>UART1</code>, <code>57600</code> baud)</td><td><code>GPIO17 (TX1)</code> &rarr; TELEM Pin 2 (<code>RX</code> radio) &middot; <code>GPIO18 (RX1)</code> &larr; TELEM Pin 3 (<code>TX</code> radio)<br>TELEM Pin 1 &rarr; <strong><code>5V</code></strong> (jangan <code>3V3</code>) &middot; Pin 6 &rarr; <code>GND</code> &middot; Pin 4/5 (<code>CTS/RTS</code>) <strong>tidak dihubungkan</strong>.</td></tr>
        <tr><td><strong>UGV · ESP32-S3</strong></td><td>GNSS NEO-6M / M8N FC (<code>UART2</code>, Auto-Baud <code>4800–230400</code>, NMEA &amp; UBX)</td><td><code>GPIO16 (RX2)</code> &larr; <code>TX</code> GNSS &middot; <code>GPIO15 (TX2)</code> &rarr; <code>RX</code> GNSS &middot; <strong><code>5V</code></strong> (wajib untuk modul M8N Flight Controller) &amp; <code>GND</code>. Pin kompas <code>SCL/SDA</code> dibiarkan tidak terhubung.</td></tr>
        <tr><td><strong>UGV · ESP32-S3</strong></td><td>MicroSD (<code>SPI2</code>) &amp; Daya Lapangan</td><td><code>CS = GPIO10</code>, <code>SCK = GPIO12</code>, <code>MOSI = GPIO11</code>, <code>MISO = GPIO13</code>, <code>3V3</code>, <code>GND</code>.<br>USB Serial (<code>CH343</code>) untuk flashing/kabel; UBEC <code>5V</code> untuk operasi nirkabel BLE.</td></tr>
        <tr><td><strong>UAV · Raspberry Pi 5</strong></td><td>Radio SiK + Flight Controller</td><td><strong>SiK 433 MHz:</strong> adaptor USB FTDI langsung ke port USB Raspi 5 (<code>/dev/serial/by-id/usb-FTDI_*</code> @ <code>57600</code>).<br><strong>Flight Controller:</strong> UART GPIO Raspi <code>/dev/ttyAMA0</code> (Pin 8 <code>TXD</code> / Pin 10 <code>RXD</code> + <code>GND</code>) &rarr; <code>mavlink-routerd</code> &rarr; <code>tcp:127.0.0.1:5760</code>.</td></tr>
        <tr><td><strong>UAV-01 · ESP32 DevKit V1</strong></td><td>SiK Cadangan RX-Only (<code>CH9102</code>)</td><td><code>GPIO17 (TX2)</code> &rarr; TELEM Pin 2 (<code>RX</code>) &middot; <code>GPIO16 (RX2)</code> atau <code>GPIO18 (D18)</code> &larr; TELEM Pin 3 (<code>TX</code>, auto-detect saat boot) &middot; <code>5V</code> &amp; <code>GND</code>. Wi-Fi &amp; BT tetap mati.</td></tr>
      </tbody>
    </table></div>
    <div class="docs-callout amber"><strong>Hindari bentrok UART pada radio SiK</strong>Jangan mencolokkan kabel USB langsung ke modul radio SiK ketika pin UART TELEM-nya masih terpasang ke pin GPIO ESP32, karena jalur TX/RX akan saling bertabrakan dan berisiko merusak antarmuka UART.</div>
    <h3>Troubleshooting (BLE, Raspi 5, SiK, dashboard)</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Gejala</th><th>Penyebab</th><th>Perbaikan</th></tr></thead>
      <tbody>
        <tr><td>Scan BLE gagal: <code>Bluetooth radio is not powered on</code> (<code>POWERED_OFF</code>)</td><td>Adapter Bluetooth Windows di laptop masih dalam keadaan mati.</td><td>Nyalakan Bluetooth di <em>Quick Settings</em> Windows (<code>Win + A</code>), lalu klik <strong>Scan UGV</strong> atau tekan <code>R</code> di dashboard.</td></tr>
        <tr><td>BLE tersambung &amp; Node tampil <code>CONNECTED</code>, tetapi <strong>WSN PDR</strong> tetap <code>N/A</code></td><td>Firmware UGV masih memakai batas baris lama (<code>1.280 B</code>) sehingga <code>TELEMETRY_JSON:</code> (<code>~1,7 KB</code>) ter-drop sebelum dikirim BLE, sedangkan <code>SYSTEM_JSON:</code> tetap masuk.</td><td>Lepas daya UBEC, hubungkan USB UGV ke <code>COM31</code>, lalu flash firmware terbaru (<code>MAX_LINE_BYTES = 4096 B</code>, <code>32 KiB</code> buffer). Setelah itu pasang kembali UBEC <code>5V</code> dan uji BLE.</td></tr>
        <tr><td>Upload firmware gagal: <code>PermissionError: COM31 Access is denied</code></td><td>Sesi live Dashboard atau Serial Monitor lain masih membuka port <code>COM31</code>.</td><td>Klik <strong>Disconnect</strong> (konfirmasi 2 kali) di header Dashboard atau tutup terminal monitor sebelum menjalankan <code>pio run -t upload</code>.</td></tr>
        <tr><td>ESP32-UAV (<code>CH9102</code>) diam tanpa stream pasca-flashing</td><td>Pin boot/reset <code>CH9102</code> menahan chip hingga ada pulsa RTS reset.</td><td>Buka port memakai pulsa <code>dtr=False, rts=True &rarr; 150 ms &rarr; rts=False</code>, atau tekan tombol fisik <code>EN/RST</code> pada ESP32 DevKit V1.</td></tr>
        <tr><td>Raspi 5: <code>SiK USB serial device not found</code></td><td>Adaptor FTDI belum terbaca atau memakai kabel USB pengisi daya tanpa jalur data.</td><td>Cek <code>ls -l /dev/serial/by-id/* /dev/ttyUSB*</code>; pastikan konektor USB terpasang rapat memakai kabel data.</td></tr>
        <tr><td>Raspi 5: <code>--diag</code> gagal (<code>at_ok=False</code>)</td><td>UGV masih aktif mengirim frame <code>@SIK</code> saat <code>+++</code> dikirim, atau baud radio belum <code>57600</code>.</td><td>Kirim perintah <code>SIK_PAUSE</code> lewat serial <code>COM31</code> untuk mengheningkan TX UGV selama <code>10 detik</code>, lalu jalankan <code>--diag</code> ulang.</td></tr>
        <tr><td><code>fix=NO_FIX(0)</code> atau jarak <code>dist=N/A</code> di Raspi 5 / Peta</td><td>Antena GPS masih indoor atau <code>mavlink-routerd</code> belum aktif, atau GPS UGV belum fix.</td><td>Cek <code>ps aux | grep mavlink-routerd</code> dan uji di ruang terbuka. Untuk jarak uji indoor sementara, pakai flag <code>--ugv-lat --ugv-lon</code> di Raspi 5 atau pin manual pada Peta Dashboard.</td></tr>
        <tr><td>GPS UGV tampil <code>UART Invalid</code> / <code>Baud Err</code></td><td><strong>Jika RX &ge; 16 B:</strong> baud rate modul M8N FC (umumnya <code>38400/57600/115200</code>) tidak cocok atau memakai protokol biner UBX.<br><strong>Jika RX mentok <code>0–1 B</code>:</strong> kabel <code>TX/RX</code> tertukar, tidak tersambung silang, atau modul FC M8N kekurangan daya (memakai <code>3V3</code> bukan <code>5V</code>).</td><td>Pastikan pin <code>TX</code> GPS masuk ke <code>GPIO16 (RX2)</code> dan <code>RX</code> GPS ke <code>GPIO15 (TX2)</code> serta daya dari rel <strong><code>5V</code></strong>. Flash firmware UGV terbaru (Auto-Baud + UBX), atau ubah baud langsung lewat tombol <strong>Atur Baud</strong> / perintah <code>GPS_SCAN</code> / <code>GPS_BAUD 38400</code>.</td></tr>
        <tr><td>Update FW berhenti dengan status <code>Gagal</code></td><td>Salah satu dari empat langkah OTA gagal; panel Proses menandai langkahnya dan menampilkan kodenya.</td><td>Cocokkan pesan atau kode di log teknis dengan tabel debugging di bab Update firmware OTA. Firmware lama node tetap aktif.</td></tr>
      </tbody>
    </table></div>`
  },
  {
    id:'doc-ota', tag:'Update firmware OTA',
    title:'Update firmware OTA: cara kerja, prosedur, dan debugging',
    keywords:'ota update firmware node ugv hmac rollback fw_version ota_arm ota_put http 8080 min_spiffs partisi ota_key keygen sha256 sanchar_ota ugv_ota debugging brick',
    body:`<p>OTA (<em>over-the-air</em>) mengganti firmware Node 1, 2, atau 3 dari dashboard tanpa mencabut node dari lokasi. Yang sudah berjalan adalah Fase 1, dengan jalur <code>Dashboard → USB → UGV → Wi-Fi → Node</code>. Fase 2 (lewat SiK, untuk UGV dan UAV) dan Fase 3 (LoRa) belum dikerjakan. Status terbaru ada di <code>OTA_PLAN.md</code>, riwayat perubahan di <code>AGENT_LOG.md</code>.</p>

    <h3>Cara kerja</h3>
    <div class="docs-pipeline">
      <div class="docs-pipe-step"><strong>1. Dashboard</strong><span>Menghitung SHA-256 image, menandatangani manifest <code>target|versi|ukuran|sha256</code> dengan HMAC-SHA256, lalu mengirim image per 768 byte (CRC-32 per potongan, stop-and-wait).</span></div>
      <div class="docs-pipe-step"><strong>2. UGV (kurir)</strong><span>Menyimpan image ke flash internal LittleFS <code>/ota/nodeN.bin</code> (partisi 3,375 MiB, tanpa MicroSD), menghitung ulang SHA-256, lalu mengirim perintah UDP <code>OTA_CMD</code> ke node. UGV tidak memegang kunci.</span></div>
      <div class="docs-pipe-step"><strong>3. Node</strong><span>Memverifikasi tanda tangan, mengunduh image lewat HTTP <code>192.168.11.1:8080</code>, menulis ke slot cadangan, memeriksa SHA-256, lalu reboot.</span></div>
      <div class="docs-pipe-step"><strong>4. Konfirmasi</strong><span>Firmware baru wajib membuktikan sehat (Wi-Fi tersambung dan 5 paket terkirim). Jika tidak, node otomatis kembali ke firmware lama.</span></div>
    </div>
    <p>Flash ESP32 memiliki dua slot aplikasi (<code>app0</code> dan <code>app1</code>) dan area <code>otadata</code> yang mencatat slot aktif. Firmware baru selalu ditulis ke slot yang <strong>tidak</strong> sedang berjalan, sehingga gangguan listrik atau kegagalan unduh di tengah jalan tidak merusak node: pointer boot belum berubah, node tetap menjalankan firmware lama.</p>

    <h3>Persiapan satu kali</h3>
    <ol>
      <li><strong>Buat kunci:</strong> <code>python dashboard/scripts/ota_keygen.py</code>. Perintah ini menulis kunci yang sama ke <code>firmware/common/ota/ota_key.h</code> (masuk ke firmware) dan <code>dashboard/data/ota_key.txt</code> (dipakai dashboard menandatangani). Keduanya ada di <code>.gitignore</code>; <strong>jangan pernah di-commit</strong>. Tanpa <code>ota_key.h</code>, kode OTA otomatis tidak ikut dikompilasi.</li>
      <li><strong>Flash USB sekali</strong> untuk UGV dan ketiga node dengan firmware yang berisi OTA. Node memakai tabel partisi <code>min_spiffs.csv</code> (dua slot 1,9 MB), berbeda dari sebelumnya (<code>default.csv</code>, dua slot 1,3 MB, image sudah 94% penuh). Mengubah tabel partisi hanya bisa lewat USB, jadi langkah ini tidak dapat dilakukan lewat OTA.</li>
      <li>Setelah itu semua pembaruan node dapat dilakukan lewat tab <strong>Update FW</strong>.</li>
    </ol>
    <p>Jika kunci diganti (<code>--rotate</code>), semua perangkat harus di-flash ulang lewat USB karena kunci lama tidak cocok lagi.</p>

    <h3>Prosedur update</h3>
    <ol>
      <li>Ubah kode node, <strong>naikkan <code>Config::FW_VERSION</code></strong> (lihat bagian Menulis kode yang tetap bisa di-OTA), lalu build: <code>pio run -d firmware/nodes/node_shm/esp32_wroom32</code>.</li>
      <li>Ambil file <code>.pio/build/node_shm_esp32dev/firmware.bin</code> (nama folder mengikuti node).</li>
      <li>Hidupkan UGV dan node, pastikan node tersambung ke <code>UGV_CLUSTER_01</code>. MicroSD tidak diperlukan untuk OTA karena staging memakai flash internal LittleFS UGV.</li>
      <li>Sambungkan USB UGV, lalu tekan <strong>Connect</strong> di header dashboard untuk memulai live capture.</li>
      <li>Buka tab <strong>Update FW</strong>, pilih node tujuan, isi versi rilis (harus lebih besar dari <code>FW_VERSION</code> node saat ini), pilih file <code>.bin</code>, lalu tekan <strong>Kirim ke node</strong>. Jika tombol belum aktif, alasannya tertulis di sebelah tombol dan di panel <strong>Sebelum mengirim</strong>.</li>
      <li>Panel <strong>Proses</strong> menampilkan empat langkah: UGV masuk mode OTA, file dikirim ke memori OTA UGV (LittleFS), node mengunduh dan memasang, lalu node reboot. Tunggu sampai semuanya <strong>Selesai</strong> (sekitar 2 sampai 6 menit). Pastikan node muncul kembali dengan <code>boot_id</code> baru pada telemetri, dan serial node menampilkan <code>[OTA] New image confirmed healthy</code>.</li>
    </ol>
    <p>Selama jendela OTA, UGV memprioritaskan transfer sehingga telemetri dan SiK tertunda. Jangan memakai data periode itu untuk analisis QoS (catatan <code>[OTA] ARMED</code> dan <code>[OTA] DISARMED</code> tersimpan di raw capture sebagai penanda).</p>

    <h3>Menulis kode yang tetap bisa di-OTA</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Aturan</th><th>Penjelasan dan lokasi</th></tr></thead>
      <tbody>
        <tr><td><strong>Naikkan <code>FW_VERSION</code></strong></td><td>Di <code>namespace Config</code> setiap <code>main.cpp</code> node: <code>constexpr uint32_t FW_VERSION = 1;</code>. Node hanya menerima versi yang <strong>lebih besar</strong>. Lupa menaikkan angka menghasilkan penolakan <code>not_newer</code>. Versi yang sudah pernah dirilis tidak boleh dipakai ulang; untuk membatalkan rilis buruk, rilis ulang kode lama dengan versi lebih tinggi.</td></tr>
        <tr><td><strong>Jangan hapus panggilan OTA</strong></td><td>Firmware baru harus tetap memuat <code>SanchOta::bootCheck()</code> (awal <code>setup()</code>), <code>pollOtaCommand()</code> dan <code>SanchOta::tick(...)</code> (di <code>loop()</code>). Jika terhapus, node tidak bisa di-OTA lagi dan harus didatangi dengan USB.</td></tr>
        <tr><td><strong>Jaga syarat sehat</strong></td><td><code>SanchOta::tick(WiFi.status()==WL_CONNECTED &amp;&amp; sequence&gt;=5)</code>. Jika kondisi ini tidak pernah tercapai pada firmware baru (misalnya Wi-Fi diubah), node akan rollback otomatis setelah 120 detik atau 4 kali boot.</td></tr>
        <tr><td><strong>Jangan blokir <code>loop()</code></strong></td><td>Hindari <code>delay()</code> panjang agar <code>pollOtaCommand()</code> sempat membaca paket UDP.</td></tr>
        <tr><td><strong>Ukuran image</strong></td><td>Slot node 1.966.080 byte; image saat ini sekitar 1,23 MB (63%). UGV memakai slot 6,25 MB. Jaga di bawah 90%.</td></tr>
        <tr><td><strong>Port dan IP</strong></td><td>Perintah OTA dikirim UGV ke <code>192.168.11.1x</code> port <code>4210/4211/4212</code>; node mengunduh dari port HTTP <code>8080</code> UGV (<code>Config::UGV_OTA_PORT</code>). Ubah keduanya di UGV (<code>ugv_ota.h</code>) dan node sekaligus.</td></tr>
      </tbody>
    </table></div>

    <h3>Peta file</h3>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>File</th><th>Peran</th></tr></thead>
      <tbody>
        <tr><td><code>firmware/common/ota/sanchar_ota.h</code></td><td>Kode bersama di node: HMAC, verifikasi manifest, unduh + SHA-256 + <code>Update.h</code>, rollback perangkat lunak (NVS namespace <code>otafw</code>, kunci <code>pend</code>/<code>boots</code>).</td></tr>
        <tr><td><code>firmware/common/ota/ota_key.h</code></td><td>Kunci HMAC (dibuat <code>ota_keygen.py</code>, tidak di-commit). Contoh format ada di <code>ota_key.example.h</code>.</td></tr>
        <tr><td><code>firmware/nodes/node_*/…/src/main.cpp</code></td><td><code>pollOtaCommand()</code>: terima <code>OTA_CMD</code>, validasi (pengirim UGV, target, versi, tanda tangan), unduh, restart.</td></tr>
        <tr><td><code>firmware/ugv/esp32s3_ugv/include/ugv_ota.h</code></td><td>Perintah USB <code>OTA_*</code>, staging LittleFS (flash internal 3,375 MiB, single-slot + atomic rename), server HTTP port 8080 (aktif hanya saat <em>armed</em>), relay <code>OTA_CMD</code>.</td></tr>
        <tr><td><code>dashboard/backend/app/ota.py</code></td><td>Penandatanganan dan transfer stop-and-wait; endpoint <code>/api/ota/status</code>, <code>/api/ota/release</code>, <code>/api/ota/cancel</code>.</td></tr>
        <tr><td><code>dashboard/frontend/ota-view.js</code></td><td>Tampilan tab Update FW.</td></tr>
        <tr><td><code>OTA_PLAN.md</code>, <code>AGENT_LOG.md</code></td><td>Rencana, status per fase, dan riwayat perubahan untuk semua agent.</td></tr>
      </tbody>
    </table></div>

    <h3>Protokol (untuk debugging lewat serial monitor)</h3>
    <p>Perintah USB ke UGV (satu baris, diakhiri newline; hanya lewat USB, tidak lewat BLE):</p>
    <code class="formula">OTA_ARM [menit] | OTA_PUT_BEGIN nodeN ukuran | OTA_PUT offset crc32hex base64 | OTA_PUT_END | OTA_SEND nodeN versi mac64hex | OTA_STATUS | OTA_DISARM</code>
    <code class="formula">manifest = "nodeN|versi|ukuran|sha256hex"   mac = HMAC-SHA256(kunci, manifest) dalam hex huruf kecil</code>
    <p>UGV membalas dengan baris berawalan <code>[OTA]</code>. Anda dapat menguji manual lewat serial monitor 115200 baud (matikan live capture dahulu, karena hanya satu program yang boleh membuka port).</p>

    <h3>Tabel debugging</h3>
    <p>Saat gagal, panel Proses di tab Update FW menandai langkah yang gagal dengan warna merah dan membuka log teknis. Cari pesan atau kodenya di tabel berikut.</p>
    <div class="docs-table-wrap"><table class="docs-table">
      <thead><tr><th>Gejala atau pesan</th><th>Penyebab dan tindakan</th></tr></thead>
      <tbody>
        <tr><td>Dashboard: <em>UGV tidak merespons</em></td><td>Live capture belum tersambung ke UGV (bukan UAV), atau firmware UGV belum berisi OTA. Flash UGV dengan build terbaru, mulai live capture, ulangi.</td></tr>
        <tr><td><code>[OTA] ERR fs_not_ready</code> / <code>fs_no_space</code> / <code>fs_write</code> / <code>fs_rename</code></td><td>Staging LittleFS gagal di flash internal UGV. Periksa log boot <code>[OTA] LittleFS</code> dan kirim <code>OTA_STATUS</code> (cek <code>fs=1</code> dan <code>fs_free</code>).</td></tr>
        <tr><td><code>[OTA] NACK n</code> berulang</td><td>CRC potongan salah atau offset tidak berurutan (kabel USB buruk). Dashboard otomatis mengulang hingga 4 kali.</td></tr>
        <tr><td>Dashboard: <em>SHA-256 di memori OTA UGV berbeda</em></td><td>Penulisan staging LittleFS tidak cocok dengan file asli. Ulangi proses; node belum dikontak sama sekali pada tahap ini.</td></tr>
        <tr><td>Dashboard: <em>Node tidak melapor dalam 4 menit</em></td><td>Perintah <code>OTA_CMD</code> tidak sampai atau node tidak bisa mengunduh: node mati, belum tersambung ke <code>UGV_CLUSTER_01</code>, atau firmware node belum berisi OTA. Periksa log serial node. Firmware lama tetap aktif.</td></tr>
        <tr><td>Node: <code>[OTA] Rejected: bad_signature</code></td><td>Kunci di firmware node berbeda dengan <code>dashboard/data/ota_key.txt</code> (kunci dirotasi atau node di-flash dengan build lama). Flash ulang node lewat USB dengan build terbaru.</td></tr>
        <tr><td>Node: <code>not_newer</code></td><td><code>FW_VERSION</code> pada image belum dinaikkan, atau versi yang diisi di dashboard tidak lebih besar dari versi node.</td></tr>
        <tr><td>Node: <code>wrong_target</code></td><td>Image node 2 dikirim ke node 1. Pilih target yang benar; setiap build node berbeda (<code>NODE_ID</code>).</td></tr>
        <tr><td>Node: <code>http_-1</code> / <code>incomplete_N</code></td><td>Unduhan gagal atau berhenti: sinyal Wi-Fi lemah atau UGV tidak <em>armed</em>. Dekatkan node, periksa RSSI pada tab Konektivitas, ulangi. Firmware lama tetap aktif.</td></tr>
        <tr><td>Node: <code>sha256_mismatch</code></td><td>File yang diunduh tidak sama dengan manifest. Ulangi; jika terus terjadi, periksa status LittleFS UGV lewat <code>OTA_STATUS</code>.</td></tr>
        <tr><td>Node: <code>no_space</code> / <code>update_end</code></td><td>Image melebihi slot atau bukan image ESP32 valid. Pastikan memakai <code>firmware.bin</code> (bukan <code>bootloader.bin</code> atau <code>partitions.bin</code>) dan tabel partisi sudah <code>min_spiffs.csv</code>.</td></tr>
        <tr><td>Node reboot lalu <code>[OTA][ROLLBACK] too many unconfirmed boots</code> atau <code>image not confirmed in time</code></td><td>Mekanisme pengaman bekerja: firmware baru crash atau tidak pernah sehat, node kembali ke firmware lama. Periksa log boot firmware baru, perbaiki, rilis dengan versi lebih tinggi.</td></tr>
        <tr><td>Node tidak pernah kembali setelah update</td><td>Crash sangat awal (sebelum <code>bootCheck()</code> berjalan) tidak bisa di-rollback otomatis. Satu-satunya jalan adalah flash USB. Karena itu uji firmware baru di meja dulu sebelum dirilis ke lapangan.</td></tr>
      </tbody>
    </table></div>

    <h3>Batasan dan keamanan</h3>
    <ul>
      <li>Tanda tangan memakai kunci bersama (HMAC). Jika satu perangkat dibongkar, kunci seluruh sistem dianggap bocor. Rotasi kunci memerlukan flash USB ulang. Tanda tangan kunci publik (Ed25519) adalah pengembangan lanjutan.</li>
      <li>Server HTTP port 8080 di UGV hanya hidup saat mode OTA <em>armed</em> (otomatis mati setelah 20 menit atau saat <code>OTA_DISARM</code>). Isinya image bertanda tangan, bukan rahasia; node tetap memverifikasi sendiri.</li>
      <li>Fase 1 hanya untuk node. OTA UGV dan UAV serta jalur SiK adalah Fase 2; LoRa (payload kecil, duty cycle) hanya realistis untuk selisih kecil di Fase 3.</li>
      <li>Versi firmware belum ada di payload telemetri (menghindari perubahan skema CSV). Versi dapat dibaca pada boot serial node: <code>[BOOT] OTA fw_version=N</code>.</li>
    </ul>`
  },
];
