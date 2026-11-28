# SANCHAR UAV Companion — Raspberry Pi 5

Layanan Python 3 untuk Raspberry Pi 5 pada unit UAV yang menghubungkan:
1. **SiK Radio 433 MHz (USB FTDI `/dev/serial/by-id/usb-FTDI_*` @ 57600 baud)**: menerima frame `@SIK|<CRC32_8HEX>|<JSON>\n` dari UGV ESP32-S3, menghitung QoS Hop 2 (`PDR`, `PLR`, `Throughput`, `IAT`, `IAT jitter`, `crc_errors`, `framing_errors`), dan mengirim `uav_ack` ringkas (`<= 440 B`) balik ke UGV tiap 2,5 detik.
2. **Flight Controller GPS via MAVLink (`tcp:127.0.0.1:5760` melalui `mavlink-routerd`)**: membaca `GPS_RAW_INT`, `GLOBAL_POSITION_INT`, `SYSTEM_TIME`, dan `VFR_HUD` tanpa berebut port `/dev/ttyAMA0`.
3. **Jarak 2D/3D UAV–UGV & Logging Lokal**: mencatat `serial_raw.jsonl` (kompatibel impor SANCHAR Dashboard), `uav_distance_qos.csv`, dan `run_manifest.json` di `~/sanchar_uav/logs/uav_<timestamp>/`.

## Perintah Cepat

```bash
# 1. Diagnostik SiK Radio (read-only ATI/ATI2/ATI5/ATI7)
python3 ~/sanchar_uav/sanchar_uav_daemon.py --diag

# 2. Jalankan daemon utama (auto-detect FTDI SiK + MAVLink TCP 5760)
python3 ~/sanchar_uav/sanchar_uav_daemon.py

# 3. Dengan koordinat manual UGV sebagai fallback saat UGV belum fix GPS (mis. indoor)
python3 ~/sanchar_uav/sanchar_uav_daemon.py --ugv-lat -7.618200 --ugv-lon 112.846450 --ugv-alt 28.0

# 4. Jalankan unit test di Raspberry Pi 5
python3 -m unittest discover -s ~/sanchar_uav/tests -v
```
