# OTA Firmware Update Plan (Nodes, UGV, UAV-01)

Status document shared by all agents (Claude, Codex, Antigravity). Read `AGENT_LOG.md` for the chronological change history. Update the checklist below with every OTA-related change.

## Goal
Update firmware of Node 1/2/3, UGV, and UAV-01 without physical USB access, over the existing links (Wi-Fi hop, SiK 433 MHz hop; LoRa later).

## Decisions (owner-approved 2026-12-17)
- Operator laptop sits near the UAV (USB/BLE). Path: dashboard -> UAV -> SiK -> UGV -> Wi-Fi -> nodes.
- UAV is RX-only in normal operation. UAV TX (GPIO17, already wired to TELEM pin 2) may be enabled **only during an explicit OTA window**. Wi-Fi/BT on the UAV stay disabled.
- Phased rollout: Phase 1 Wi-Fi (UGV -> nodes), Phase 2 SiK, Phase 3 LoRa.

## Feasibility findings
- No OTA code existed before this work (no `Update.h`, `esp_ota`, `ArduinoOTA`).
- Partitions: UGV `default_16MB.csv` (2 x ~6.25 MB) already OTA-capable. **Correction (found while building):** the OTA-enabled node image is ~1.23 MB, which is 94% of the `default.csv` slot (1.31 MB), so nodes were switched to `min_spiffs.csv` (2 x 1.9 MB, image 63%). Changing the table needs one USB flash, which the first OTA-enabled build needs anyway. UAV (0.44 MB) can keep `default.csv` until Phase 2.
- Image sizes at planning time: node ~1.01 MB (77% of slot, tight), UAV ~0.44 MB, UGV ~1.63 MB. Keep node image < 90% of slot.
- SiK TX pacing 120 B / 65 ms (~1.8 KB/s): node image ~9.5 min, UGV ~15 min before retransmissions. Link is half-duplex, telemetry is interrupted during transfer.
- arduino-esp32 prebuilt bootloader has no app rollback: use software rollback (NVS pending flag + boot counter + `esp_ota_set_boot_partition()` to previous slot).
- LoRa (50-200 B payload, duty cycle) is impractical for 1 MB images: only small deltas, Phase 3.

## Design
- Transport-agnostic frames: `OTA_BEGIN{target,version,size,sha256}`, `OTA_CHUNK{offset,len,crc32,data}`, `OTA_ACK/NACK{next_offset}`, `OTA_END`, `OTA_ABORT`.
- Security: HMAC-SHA256 of the image header + full-image SHA-256; reject wrong target, downgrade, oversize. Key never committed (NVS / untracked header).
- Safety: OTA only after explicit arm command (`OTA_ARM` over USB), never in normal telemetry. Non-blocking state machine (no `delay()`). OTA window is marked in telemetry/QoS logs so PDR is not polluted.
- UGV stages images on internal flash via LittleFS (default `spiffs` partition in `default_16MB.csv`, 3.375 MiB, single-slot auto-cleanup + `/ota/staging.tmp` atomic rename), verifies SHA-256, then nodes pull over HTTP from `192.168.11.1` and write with `Update.h`. MicroSD is no longer required for OTA (`FULL_LOG` telemetry stays on MicroSD).

## Phases and checklist
- [x] Plan approved, handoff docs created (`OTA_PLAN.md`, `AGENT_LOG.md`)
- [x] Phase 1 code complete 2026-12-17, **hardware validation pending** (builds and unit tests pass only):
  - [x] Shared node module `firmware/common/ota/sanchar_ota.h` (HMAC, SHA-256, HTTP pull, software rollback)
  - [x] Node 1/2/3: `pollOtaCommand()`, `Config::FW_VERSION`, `min_spiffs.csv`
  - [x] UGV: `include/ugv_ota.h` (USB `OTA_*` commands, LittleFS staging with single-slot cleanup and atomic rename, HTTP :8080, UDP relay); migrated from MicroSD/SD mutex on 2026-12-28
  - [x] Dashboard: `backend/app/ota.py`, `/api/ota/*`, tab "Update FW" (`frontend/ota-view.js`), Referensi chapter `doc-ota`, `scripts/ota_keygen.py`; UI rework 2026-12-17: step-by-step progress with `failed_phase`, pre-send checklist
  - [ ] Bench test: normal update of one node
  - [ ] Bench test: corrupted image rejected, old firmware kept
  - [ ] Bench test: forced bad boot rolls back
  - [ ] Bench test: power cut mid-download keeps old firmware
  - [ ] Measure real transfer time (USB staging + Wi-Fi pull) and record it here
- [ ] Phase 2: SiK OTA (UAV gated TX with ACK/NACK, UGV self-update, UAV self-update via USB)
- [ ] Phase 3: LoRa (only after hardware/spec is settled)

## Verification (per phase)
- `rtk pio run` for every touched firmware project; node size < 90% of slot.
- Protocol/HMAC unit tests; `python -m unittest discover -s dashboard/backend/tests -v`; `cargo test`; `npm run check`; `impeccable detect` returns `[]`.
- Hardware: corrupted image rejected with old firmware kept; forced bad boot rolls back; power cut mid-transfer keeps old firmware. Record observed numbers only.

## Open questions
- Resolved 2026-12-17: HMAC key in untracked `ota_key.h` / `dashboard/data/ota_key.txt`, provisioned at first USB flash (`ota_keygen.py`). No physical jumper in Phase 1 (arm window + signature instead).
- Known limits: UGV loop and SiK are delayed while a node downloads (HTTP blocking); SD bus mutex starvation is eliminated after moving OTA staging to LittleFS; firmware version is not in telemetry; a crash before `bootCheck()` cannot be rolled back.
