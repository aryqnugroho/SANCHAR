# CLAUDE.md

**SANCHAR** is a WSN → UGV → UAV disaster monitoring system with a local web dashboard. This file is auto-loaded every session; it is the primary context for Claude. `AGENTS.md` is the shared version for other agents (Codex, Antigravity) — keep both consistent.

- **Working language**: English (reasoning, code, comments, commits).
- **User interaction language**: **Bahasa Indonesia** (all replies, explanations, questions) unless the user asks otherwise.

## Mandatory Session Rules

1. **Always prefix shell commands with `rtk`** (`C:\Users\aryqn\.local\bin\rtk.exe`, v1.2.1) to save tokens: `rtk git status`, `rtk git diff`, `rtk git log`, `rtk git push`, `rtk ls`, `rtk grep`, `rtk err`, `rtk test`, `rtk pytest`. Treat condensed output as authoritative; use `rtk bypass <cmd>` only when raw output is strictly required. (Claude Code has no rtk auto-rewrite hook, so type `rtk` explicitly.)
2. **Query the knowledge graph first** for codebase/architecture questions: `graphify query "<question>"`, `graphify path "<A>" "<B>"`, `graphify explain "<concept>"`. Read `graphify-out/GRAPH_REPORT.md` only for broad architecture reviews. After modifying code files run `graphify update .` (AST-only, no API cost).
3. **Ponytail discipline** (skills `/ponytail`, `/ponytail-review`, `/ponytail-audit`, `/ponytail-debt`, `/ponytail-gain`, `/ponytail-help`, `/ponytail-task-to-pr`): smallest complete change; reuse existing helpers; prefer stdlib/native browser APIs over new dependencies; no speculative abstractions; finish every caller/test affected; add one focused test for non-trivial logic. Mark deliberate tradeoffs with `shortcut: <limit>, <when to upgrade>`. Never cut validation, data-loss protection, security, accessibility, or hardware/metric accuracy.
4. **Impeccable for all `dashboard/frontend/` UI work** (skill `/impeccable`; align with `DESIGN.md` and `PRODUCT.md`; Operate-mode restraint; no AI-slop). Before finishing any frontend change run:
   - `C:\Users\aryqn\.claude\skills\impeccable\scripts\impeccable.cmd detect --json dashboard/frontend` → must return `[]`
   - `npm --prefix dashboard/frontend run check`
5. **Skip `docs/` by default** (thesis manuscripts, reports, diagrams, slides: `.pdf`, `.docx`, `.pptx`, `.tex`). Do not scan/search/read it during `dashboard/` or `firmware/` work unless the user names a file. Scope grep/search to `dashboard/` and `firmware/`; skip `docs/` and `dashboard/data/`.
6. **Multi-agent safety**: Codex and Antigravity may work in this repo concurrently. Check `rtk git status` and active processes before editing or running Git. **Never** run `git reset --hard`, `git checkout -- .`, `git clean -fd`, or blind `git add -A` / `git add .`; stage only the exact files you modified.

7. **Handoff log**: read the latest entries of `AGENT_LOG.md` at session start and append an entry after every task (date, agent, changes, files, commands/results, next step). OTA work is tracked in `OTA_PLAN.md`; update its checklist with every OTA change.

## System Overview

```text
Node 1/2/3 (ESP32 WROOM32) --Wi-Fi UDP:5005--> UGV (ESP32-S3, SoftAP)
   UGV: Latest-State RAM Buffer + MicroSD + Zone Monitor
   UGV --SiK Radio 433 MHz (UART GPIO17 TX / GPIO18 RX)--> UAV-01 (ESP32 DevKit V1, RX-only, no Wi-Fi/BT)
   USB UART (either UGV or UAV) --> SANCHAR Dashboard (laptop)
```

- **Hop 1**: WSN → UGV (Wi-Fi UDP). **Hop 2**: UGV → UAV (SiK Radio, frame `@SIK|<CRC32_8HEX>|<JSON>\n`).
- Nodes: 1 `SHM`, 2 `STABILITY`, 3 `VICTIM` (IP `192.168.11.11/12/13`, UDP source ports `4210/4211/4212`). UGV SoftAP `192.168.11.1`, SSID `UGV_CLUSTER_01`, channel 6.
- UAV is strictly RX-only. **Never enable Wi-Fi or Bluetooth on the UAV** unless the user explicitly changes requirements.
- Only one USB UART is monitored at a time (UGV **or** UAV); the dashboard auto-detects the role from serial prefixes.

## Project Structure

- `firmware/ugv/esp32s3_ugv/`: UGV (SoftAP, UDP receiver, Zone Monitor, RAM buffer, MicroSD logger, SiK forwarder, periodic non-blocking `ATI7` polling).
- `firmware/uav/uav-01/esp32_wroom32/`: UAV-01 SiK receiver (CRC-32 frame decoder, Hop 2 QoS tracker, `UAV_JSON:` emitter). PlatformIO env `uav01_esp32dev`, board `esp32dev`.
- `firmware/nodes/node_{shm,stability,victim}/esp32_wroom32/`: three sensor node firmwares. Each firmware project has `src/main.cpp`, `platformio.ini`, `include/`, `lib/`, `test/` (placeholder).
- `dashboard/`: active local web app.
  - `backend/app/`: `server.py` (HTTP + REST + printable HTML report), `capture.py` (UART/BLE → raw spool → CSV/SQLite, role `UGV`/`UAV`/`MIXED`, `sik_telemetry.csv`), `archive_schema.py` (CSV schemas, flatteners, logger-side QoS cross-check), `parsers.py` (`TELEMETRY_JSON:`, `SYSTEM_JSON:`, `UAV_JSON:`), `analysis.py` (`summarize`, `summarize_sik`, `summarize_spatial`, `SIK_RADIO_PROFILE`), `accel.py` (Rust `cdylib` ctypes bridge + stateful LRU cache), `plot_export.py`, `importers.py`, `store.py`, `qos.py`, `latest_state.py`, `config.py`.
  - `rust_accel/`: Rust `cdylib` (`sanchar_accel.dll`) accelerating session analysis (stateless + 2-slot stateful LRU `sanchar_analyze_cached`), payload redaction, gzip, CSV export.
  - `backend/tests/`: Python unit tests.
  - `frontend/`: vanilla ES modules (`app.js`, `map.js`, `charts.js`, `publication.js`, `report.js`, `icons.js`, `ui.js`, lazy `methodology-docs.js`) + `styles.css`, `refinement.css`. `app.js` uses **CRLF** line endings — check if Edit matching fails.
  - `scripts/`: browser QA (`sanchar_qa.mjs`, `browser_qa.mjs`, `runtime_regression_qa.mjs`) and launchers.
  - `data/dashboard.sqlite3`: local runtime index (never commit).
- `docs/`: architecture/roadmap and Stage 1/2 reports (see rule 5; open only on request). Performance work: `docs/audit-performa.md`, `docs/brief-migrasi-rust.md`.
- `results/`: captured sessions/archives/workbooks (preserve originals; write derived outputs separately). `graphify-out/`: knowledge graph.

## Build, Test, Run

Run from repo root (all via `rtk`):

```powershell
pio run -d firmware/ugv/esp32s3_ugv
pio run -d firmware/uav/uav-01/esp32_wroom32
pio run -d firmware/nodes/node_shm/esp32_wroom32      # or node_stability / node_victim
pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM31
pio run -d firmware/uav/uav-01/esp32_wroom32 -t upload --upload-port COM35
python dashboard/run_dashboard.py                      # http://127.0.0.1:8765
python -m unittest discover -s dashboard/backend/tests -v
cargo test --manifest-path dashboard/rust_accel/Cargo.toml
npm --prefix dashboard/frontend run check
```

Last used ports: UGV `COM31` (CH343), UAV ESP32 `COM35` (CH9102), UAV SiK direct USB `COM26` (FTDI). Stop any serial monitor/live capture before flashing (`GET /api/live` → `active: false`). Restart `run_dashboard.py` after backend changes.

**Testing**: build every affected firmware project; `cargo test` (6 tests); dashboard `unittest` (64 tests, Rust + Python engines); `npm run check`; `impeccable detect` (`[]`). For hardware validation capture a fresh session and verify node identity, sequence/boot transitions, corrupted packet handling, firmware vs. logger QoS agreement; for SiK also `crc_errors`, `framing_errors`, `link_state`, `raw_rx_bytes`, RSSI/Noise/SNR. Record hardware, duration, commands, and actual observed numbers only.

## Serial Interfaces & Diagnostics

- USB 115200 baud. UGV emits `TELEMETRY_JSON:` and `SYSTEM_JSON:` (`udp_rx`, `wifi_status`, `sd_status`, `sik_tx`, `sik_status`). UAV emits `UAV_JSON:` (`uav_ready`, `sik_rx`, `uav_status`).
- USB commands (`\n`-terminated): `SIK_DIAG` (read-only `ATI`, `ATI2`, `ATI5`, `ATI7`; UGV and UAV), `SIK_PAUSE` (UGV, pauses SiK TX 10 s), `SIK_APPLY_433_OPT` (UGV; writes `S10=20`, `S15=131`), `SIK_PINSCAN` (UAV; scans GPIOs for the SiK TX wire).
- **CH9102 (`COM35`) reset quirk**: after flashing, open with an RTS pulse (`dtr=False, rts=True` → wait 150 ms → `rts=False`) or the ESP32 DevKit V1 may stay silent. CH343 (`COM31`) opens safely with `dtr=False, rts=False`.
- UGV runs a periodic non-blocking `ATI7` state machine (`stepSiKLinkPoll`) reporting `sik_rf_state` (`CONNECTED`/`DISCONNECTED`) and local/remote RSSI, Noise Floor, SNR (`dBm = raw/1.9 - 127`) in `sik_status`, `sik_tx`, and `@SIK` payloads. **Never add blocking `delay()` in `stepSiKLinkPoll`; always exit AT mode via `ATO`.**

## SiK Radio Profile (Holybro 433 MHz; UGV and UAV must match)

`S0=26, S1=57 (57600 baud), S2=64 kbps, S3 NETID=80, S4 TXPOWER=20, S5 ECC=1, S6 MAVLINK=0, S7 OPPRESEND=1, S8=433050, S9=434800, S10 NUM_CHANNELS=20, S11=100, S12=0, S13=0, S14 RTSCTS=0, S15 MAX_WINDOW=131`.

- `S10=50` + `S15=33` breaks sync on 433.050–434.800 MHz (channel spacing 33.65 kHz < 64 kbps GFSK bandwidth ~76.8 kHz). **Never revert to 50/33.** Spacing = `(MAX - MIN) / (NUM_CHANNELS + 2)`.
- Wiring:
  - UGV (ESP32-S3): `GPIO17 (TX1)` → TELEM pin 2 (radio RX); `GPIO18 (RX1)` ← TELEM pin 3 (radio TX).
  - UAV (ESP32 DevKit V1): `GPIO17 (TX2)` → TELEM pin 2; `GPIO16 (RX2)` or `GPIO18 (D18)` ← TELEM pin 3. Firmware auto-detects RX pin at boot.
  - Power: TELEM pin 6 GND; pin 1 to 5V (never 3V3); pins 4/5 (CTS/RTS) unconnected. Never plug USB into a SiK module while an ESP32 drives its UART pins.
- **HM-TRP 512-byte buffer pacing**: with `S14=0` and `S5=1`, one un-paced write > 512 bytes overflows the radio `rx_buf` (`sik_node` frames are 615–665 bytes). UGV uses non-blocking chunked TX (`stepSiKTxDrain`, 120 bytes every 65 ms, 700 ms inter-frame).
- Change radio EEPROM only via explicit commands and verify with `ATI5`; never mutate EEPROM during read-only probes.
- Hardware status: end-to-end 3 nodes → UGV (`COM31`) → SiK 433 MHz → UAV-01 (`COM35`, `RX=GPIO16`) verified at **100% PDR, 0 CRC errors, 3.67 kbps Throughput, CONNECTED**.

## Coding Style

Four-space indentation. C++: `camelCase` functions/variables, `PascalCase` types, `UPPER_SNAKE_CASE` constants in `Config` / `SiKConfig` namespaces. Python: `snake_case`, uppercase constants. Frontend: vanilla ES modules, no frameworks. Preserve JSON field names and CSV schemas across firmware, logger, and dashboard; schema changes are additive only. Modify firmware incrementally; never rewrite from scratch. No external formatter/linter is configured.

## Metric & UI Rules

- Say **Throughput**; **never "Goodput"**.
- PDR = unique_RX / (highest_seq − first_seq + 1) × 100; PLR = 100 − PDR; OWD = `NOT MEASURED` (clocks not UTC-synced). Sequences tracked per boot (`ugv_boot_id`, `uav_boot_id`, node `boot_id`).
- Invalid/unmeasured values render as `NOT MEASURED` or `N/A`, never `0`.
- Dashboard UI: clean, no emojis, no colored glows, no `border-left` side-tabs. QA invariants: Overview `<h1>` is `'Ringkasan pengujian'`, first KPI is `num(o.telemetry)`, `.network-node[data-node-detail]` buttons preserved, 11 `[data-view=...]` nav buttons.

## Data & Configuration

Keep the SiK profile identical across UGV firmware, UAV firmware, `SIK_RADIO_PROFILE` (`analysis.py`), frontend (`app.js` / `methodology-docs.js`), and docs. Coordinate Wi-Fi credentials, node IDs, static IPs, and UDP ports across nodes and UGV. Preserve CSV schemas in `archive_schema.py` alongside `capture.py`. Keep credentials out of version control.

## Git Workflow

- Per the project owner's standing rule (also in `AGENTS.md`): after completing a task that changes firmware, dashboard, scripts, or project docs, and once relevant builds/tests pass, stage only the modified files, commit, and push to `origin main` (`https://github.com/aryqnugroho/SANCHAR.git`) without waiting to be asked.
- Commit subjects: concise, imperative, scope-prefixed (`firmware: Add non-blocking SiK ATI7 RSSI polling`, `dashboard: Display Hop 2 SiK RSSI`).
- **Credential hygiene**: Wi-Fi passwords in `firmware/**/src/main.cpp` are sanitized to `"change-me-local"` by the local `wifi-redact` Git clean filter. Before committing, check `rtk git diff --cached` shows no secrets and no personal `.docx` / `Bab*_PA.pdf` files.
