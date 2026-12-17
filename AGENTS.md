# Repository Guidelines

**SANCHAR** is a WSN → UGV → UAV disaster monitoring system with a local web dashboard. This document is the primary context reference for coding agents.

- **Agent working language**: **English** (for fast reading, reasoning, and code navigation).
- **User interaction language**: **Bahasa Indonesia** (all user-facing responses, explanations, and questions must be written in Bahasa Indonesia unless the user explicitly asks otherwise).
- **Handoff log**: read the latest entries of `AGENT_LOG.md` before starting and append an entry after every task (date, agent, changes, files, commands/results, next step). OTA firmware update work is planned and tracked in `OTA_PLAN.md`; update its checklist with every OTA change.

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

## Project Structure & Module Organization

- `firmware/ugv/esp32s3_ugv/`: UGV (SoftAP, UDP receiver, Zone Monitor, RAM buffer, MicroSD logger, SiK forwarder, periodic non-blocking `ATI7` polling).
- `firmware/uav/uav-01/esp32_wroom32/`: UAV-01 SiK receiver (CRC-32 frame decoder, Hop 2 QoS tracker, `UAV_JSON:` emitter). PlatformIO env `uav01_esp32dev`, board `esp32dev`.
- `firmware/nodes/node_{shm,stability,victim}/esp32_wroom32/`: three sensor node firmwares.
- Each firmware project contains `src/main.cpp`, `platformio.ini`, `include/`, `lib/`, and `test/` (placeholder).
- `dashboard/`: active local web application (replaces the removed standalone CLI logger).
  - `backend/app/`: `server.py` (HTTP server + REST API + printable HTML report), `capture.py` (UART/BLE → raw spool → CSV/SQLite, role `UGV`/`UAV`/`MIXED`, `sik_telemetry.csv`), `archive_schema.py` (CSV schemas, flattener helpers, and logger-side QoS cross-check), `parsers.py` (`TELEMETRY_JSON:`, `SYSTEM_JSON:`, `UAV_JSON:` prefixes), `analysis.py` (`summarize`, `summarize_sik`, `summarize_spatial`, `SIK_RADIO_PROFILE`), `accel.py` (Rust `cdylib` `ctypes` bridge + stateful LRU cache control), `plot_export.py` (Matplotlib worker & escaped LaTeX snippets), `importers.py`, `store.py` (`lastrowid`-optimized `insert`), `qos.py`, `latest_state.py`, `config.py`.
  - `rust_accel/`: native Rust `cdylib` (`sanchar_accel.dll`) accelerating session analysis (stateless + 2-slot stateful LRU cache `sanchar_analyze_cached`), payload redaction, gzip, and CSV export.
  - `backend/tests/`: Python unit tests.
  - `frontend/`: vanilla ES modules (`app.js`, `map.js`, `charts.js`, `publication.js`, `report.js`, `icons.js`, `ui.js`, lazy-loaded `methodology-docs.js`) + `styles.css`, `refinement.css`.
  - `scripts/`: browser QA scripts (`sanchar_qa.mjs`, `browser_qa.mjs`, `runtime_regression_qa.mjs`) and launchers.
  - `data/dashboard.sqlite3`: local runtime index (do not commit).
- `docs/`: `Pedoman_Pengembangan_Sistem_WSN_UGV_UAV_Server_v1.2.md` (architecture & roadmap), `README_Update_Stage1.md` (metric semantics), `README_Update_Stage2_SiK_UAV.md` (SiK/UAV integration), `Laporan_Analisis_dan_Progress_SiK_UGV_UAV_Stage2.md` (Stage 2 diagnostics & hardware test results).
- `results/`: captured CSV/JSONL sessions, archives, and analysis workbooks. `graphify-out/`: knowledge graph.

## Using the Knowledge Graph (graphify)

For codebase or architecture questions, query the knowledge graph before opening raw files:

```powershell
graphify query "<question>"
graphify path "<A>" "<B>"
graphify explain "<concept>"
```

Read `graphify-out/GRAPH_REPORT.md` only for broad architecture reviews. After modifying code files, run `graphify update .` (AST-only, zero API cost).

## Token Optimization (`rtk`), Git, GitHub MCP & Multi-Agent Safety

- **Always use `rtk` (`C:\Users\aryqn\.local\bin\rtk.exe`, v1.2.1)** to minimize LLM token consumption on CLI commands (`rtk git status`, `rtk git diff`, `rtk git log`, `rtk git push`, `rtk ls`, `rtk grep`, `rtk err`, `rtk test`, `rtk pytest`).
  - `PreToolUse` hooks (`rtk hook antigravity` in `.agents/hooks.json` & `~/.gemini/config/plugins/rtk/hooks.json`, and `rtk hook codex` in `~/.codex/hooks.json`) automatically rewrite supported shell commands to `rtk`.
  - Treat condensed `rtk` output as the authoritative result; only use `rtk bypass <cmd>` if raw, unfiltered output is strictly required.
- **Git & GitHub MCP (`github-mcp-server`)**:
  - Git (`C:\Program Files\Git\cmd\git.exe`, shim at `C:\Users\aryqn\.local\bin\git.cmd`) is installed and `D:\PA-WSN-UGV-UAV` tracks `origin` → `https://github.com/aryqnugroho/SANCHAR.git` (branch `main`).
  - `github-mcp-server` (`v2.2.0`) is installed in `C:\Users\aryqn\.gemini\tools\github-mcp-server\2.2.0\` (`C:\Users\aryqn\.local\bin\github-mcp-server.exe`) and registered under `mcpServers.github` in both `~/.gemini/config/mcp_config.json` and `~/.codex/config.toml` (authenticated via Git Credential Manager through `start-with-git-credential.py`).
- **Multi-Agent Concurrency Safety (Codex & Antigravity)**:
  - Codex and Antigravity may execute tasks in `D:\PA-WSN-UGV-UAV` concurrently (e.g., Codex working on thesis documents in `docs/Buku-PA/`).
  - Before modifying files or running Git commands, inspect `rtk git status` and active processes so you never collide with another agent's in-progress work.
  - **Never** run destructive Git commands (`git reset --hard`, `git checkout -- .`, `git clean -fd`) or blind `git add -A` / `git add .`. Always stage only the exact files you modified (`git add <file1> <file2>`).

## Context Scope & Ponytail × Impeccable Workflow

- **Skip `docs/` by Default (Token Hygiene)**:
  - The `docs/` directory primarily contains personal thesis manuscripts, reports, diagrams, and slide decks (`docs/laporan/`, `docs/diagrams/`, `docs/presentasi/`, `.pdf`, `.docx`, `.pptx`, `.tex`).
  - **Do not** scan, search, or read `docs/` during routine `dashboard/` or `firmware/` tasks. Only open a specific file inside `docs/` when the user explicitly requests it or a task directly names that file (e.g., `docs/audit-performa.md` or `docs/brief-migrasi-rust.md` for performance audit work).
  - Always scope `batch_search`, `grep`, and audit commands to the relevant code directory (`dashboard/`, `firmware/`) and skip `docs/` and `dashboard/data/`.
- **Ponytail (Lean Engineering Discipline)**:
  - Installed as an Antigravity plugin (`ponytail`, skills: `/ponytail`, `/ponytail-review`, `/ponytail-audit`, `/ponytail-debt`, `/ponytail-gain`, `/ponytail-help`, `/ponytail-task-to-pr`).
  - Default to the smallest complete change: reuse existing helpers/patterns, prefer stdlib or native browser APIs over new dependencies/wrappers, avoid speculative abstractions, finish every caller/test affected, and add one focused test for non-trivial logic. Mark deliberate tradeoffs with `shortcut: <limit>, <when to upgrade>`. Never cut validation, data-loss protection, security, accessibility, or hardware/metric accuracy.
- **Impeccable × Ponytail Collaboration (`dashboard/frontend/`)**:
  - Pair **Ponytail** (minimal, fast, low-token JS/CSS/Python with zero dead code or over-engineering) with **Impeccable** (visual craft, `Operate` mode restraint, `DESIGN.md`/`PRODUCT.md` alignment, and anti-AI-slop inspection) on every dashboard UI task.
  - Before finishing any frontend change, run `C:\Users\aryqn\.gemini\config\skills\impeccable\scripts\impeccable.cmd detect --json dashboard/frontend` (must return `[]`) and `npm --prefix dashboard/frontend run check`.

## Dashboard performance audit

Use [the measured baseline and reproduction steps](docs/audit-performa.md) and
[the Python–Rust decision and compatibility contract](docs/brief-migrasi-rust.md)
for performance work. Run capture, recovery, browser, and index experiments on
the disposable snapshot. Its session and file paths must be remapped before
constructing Application. Use simulated serial/BLE providers, an ephemeral
loopback port, and offline map tiles. Compare cold and cached analysis separately.
Distinguish the time to the first painted summary from SSE transport time.
Publish aggregate measurements and the scripts, keeping raw sessions, source
paths, device identifiers, map pins, browser profiles and credentials local.

## Build, Test, and Development Commands

Run from the repository root (PlatformIO CLI + Python):

```powershell
pio run -d firmware/ugv/esp32s3_ugv
pio run -d firmware/uav/uav-01/esp32_wroom32
pio run -d firmware/nodes/node_shm/esp32_wroom32      # or node_stability / node_victim
pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM31
pio run -d firmware/uav/uav-01/esp32_wroom32 -t upload --upload-port COM35
python dashboard/run_dashboard.py                      # http://127.0.0.1:8765
python -m unittest discover -s dashboard/backend/tests -v
npm --prefix dashboard/frontend run check
C:\Users\aryqn\.gemini\config\skills\impeccable\scripts\impeccable.cmd detect --json dashboard/frontend   # must return []
```

Last used serial ports: UGV `COM31` (CH343), UAV ESP32 `COM35` (CH9102), UAV SiK direct USB `COM26` (FTDI). Adjust to the actual ports connected. Stop any active serial monitor or live dashboard capture before flashing (check `GET /api/live` → `active: false`). Restart `run_dashboard.py` after backend changes.

## Serial Interfaces & Diagnostics

- USB 115200 baud. UGV emits `TELEMETRY_JSON:` and `SYSTEM_JSON:` (`udp_rx`, `wifi_status`, `sd_status`, `sik_tx`, `sik_status`). UAV emits `UAV_JSON:` (`uav_ready`, `sik_rx`, `uav_status`).
- USB commands (newline-terminated `\n`): `SIK_DIAG` (read-only AT probe: `ATI`, `ATI2`, `ATI5`, `ATI7`) on UGV and UAV; `SIK_PAUSE` (pauses UGV SiK TX for 10 s); `SIK_APPLY_433_OPT` (UGV; writes `S10=20`, `S15=131`); `SIK_PINSCAN` (UAV; scans GPIOs to locate the SiK TX wire).
- **CH9102 (`COM35`) reset quirk**: after flashing, open the port with an RTS reset pulse (`dtr=False, rts=True` → wait 150 ms → `rts=False`), otherwise the ESP32 DevKit V1 may stay silent. CH343 (`COM31`) can be safely opened with `dtr=False, rts=False` without resetting the UGV.
- UGV runs a periodic non-blocking `ATI7` state machine (`stepSiKLinkPoll`) to report `sik_rf_state` (`CONNECTED`/`DISCONNECTED`) and local/remote RSSI, Noise Floor, and SNR (`dBm = raw/1.9 - 127`), embedding them in `sik_status`, `sik_tx`, and over-the-air `@SIK` payloads. Never add blocking `delay()` inside `stepSiKLinkPoll` and always exit AT command mode via `ATO`.

## SiK Radio Profile (Holybro 433 MHz, UGV & UAV must match)

`S0=26, S1=57 (57600 baud), S2=64 kbps, S3 NETID=80, S4 TXPOWER=20, S5 ECC=1, S6 MAVLINK=0, S7 OPPRESEND=1, S8=433050, S9=434800, S10 NUM_CHANNELS=20, S11=100, S12=0, S13=0, S14 RTSCTS=0, S15 MAX_WINDOW=131`.

- `S10=50` + `S15=33` breaks synchronization on `433.050–434.800 MHz` (channel spacing 33.65 kHz < 64 kbps GFSK bandwidth ~76.8 kHz); never revert to `50/33`. Channel spacing formula: `(MAX - MIN) / (NUM_CHANNELS + 2)`.
- Wiring:
  - UGV (`ESP32-S3`): `GPIO17 (TX1)` → TELEM pin 2 (radio RX); `GPIO18 (RX1)` ← TELEM pin 3 (radio TX).
  - UAV (`ESP32 DevKit V1`): `GPIO17 (TX2)` → TELEM pin 2 (radio RX); `GPIO16 (RX2)` or `GPIO18 (D18)` ← TELEM pin 3 (radio TX) — UAV firmware auto-detects `GPIO16 (RX2)` vs `GPIO18 (D18)` at boot and toggles if waiting.
  - Power: TELEM pin 6 GND; pin 1 to 5V (never 3V3); pins 4/5 (CTS/RTS) unconnected. Do not plug USB into a SiK module while its UART pins are driven by an ESP32.
- **HM-TRP 512-byte XRAM Serial Buffer Pacing**: Because `S14:RTSCTS=0` and `S5:ECC=1`, a single un-paced UART write `> 512 bytes` (`sik_node` is `615–665 bytes`) overflows the HM-TRP's 512-byte `rx_buf` around byte 533 (`len=520`). UGV firmware therefore uses non-blocking chunked TX (`stepSiKTxDrain`, `120 bytes` every `65 ms`, `700 ms` inter-frame interval) so `sik_node` frames never overflow the radio buffer.
- Radio EEPROM parameters must only be modified through explicit commands and verified with `ATI5`; never mutate EEPROM during read-only probes.
- Current hardware status: Full end-to-end WSN (`Node 1 SHM`, `Node 2 STABILITY`, `Node 3 VICTIM`) → UGV (`COM31`, RAM Buffer + MicroSD) → SiK 433 MHz → UAV-01 (`COM35`, `RX=GPIO16 / RX2`) pipeline is verified working at **100% PDR (`0` CRC errors, `3.67 kbps` Throughput, `CONNECTED`)**. See `docs/Laporan_Analisis_dan_Progress_SiK_UGV_UAV_Stage2.md`.

## Coding Style & Naming Conventions

Four-space indentation. C++: `camelCase` functions/variables, `PascalCase` types, `UPPER_SNAKE_CASE` constants inside `Config` / `SiKConfig` namespaces. Python: `snake_case`, uppercase constants. Frontend JS: vanilla ES modules, no frameworks. Preserve JSON field names and CSV schemas across firmware, logger, and dashboard; make schema changes additive only. Modify firmware incrementally — do not rewrite from scratch. No external formatter/linter is configured. Note that `dashboard/frontend/app.js` uses CRLF line endings; check line endings if `edit_file` target matching fails.

## Metric & UI Rules

- Use the term **Throughput** everywhere; **never use `Goodput`** (removed across firmware, backend, frontend, and documentation).
- Metrics: PDR = unique_RX / (highest_seq − first_seq + 1) × 100; PLR = 100 − PDR; OWD = `NOT MEASURED` (clocks are not UTC-synchronized). Sequences are tracked per boot (`ugv_boot_id`, `uav_boot_id`, node `boot_id`). See `docs/README_Update_Stage1.md`.
- Invalid or unmeasured values must render as `NOT MEASURED` or `N/A`, never `0`.
- Dashboard UI: clean aesthetic, no emojis, no colored glows or `border-left` side-tabs; `impeccable detect` must return `[]`. QA invariants: Overview `<h1>` must be `'Ringkasan pengujian'`, first KPI must be `num(o.telemetry)`, `.network-node[data-node-detail]` buttons preserved, 11 `[data-view=...]` navigation buttons.

## Testing Guidelines

Build every affected firmware project. Run `cargo test --manifest-path dashboard/rust_accel/Cargo.toml` (6 tests), dashboard `unittest` (64 tests across Rust and Python engines), `npm --prefix dashboard/frontend run check`, and `impeccable detect` (`[]`). For hardware validation: capture a fresh session and verify node identity, sequence/boot transitions, corrupted packet handling, firmware vs. logger QoS agreement, and for SiK links also check `crc_errors`, `framing_errors`, `link_state`, `raw_rx_bytes`, and RSSI/Noise/SNR fields. Record hardware used, duration, commands, and actual observed numbers. Report only measurements actually observed.

## Git Workflow & Automatic Repository Sync

- **Mandatory Automatic Push**: Whenever you complete a task that modifies firmware, dashboard code, scripts, or project documentation (and all relevant builds/tests pass), **automatically stage the modified files, commit, and push to `origin main` (`https://github.com/aryqnugroho/SANCHAR.git`) without waiting for the user to ask**.
- Use concise imperative commit subjects with a scope prefix, e.g., `firmware: Add non-blocking SiK ATI7 RSSI polling` or `dashboard: Display Hop 2 SiK RSSI and frame stream`.
- **Credential Hygiene**: Local Wi-Fi passwords (`WIFI_PASSWORD`, `AP_PASSWORD`) in `firmware/**/src/main.cpp` are automatically sanitized to `"change-me-local"` on `git add` / `git diff` by the local Git clean filter `wifi-redact` (`.git/hooks/redact_wifi.py` + `.git/info/attributes`), keeping real credentials on disk for hardware flashing while ensuring `"change-me-local"` is committed to GitHub. Verify with `rtk git diff --cached` before committing that no secrets or personal `.docx`/`Bab*_PA.pdf` files are staged.

## Data & Configuration

Preserve original files in `results/`; write derived analysis outputs separately. Preserve CSV schemas in `dashboard/backend/app/archive_schema.py` alongside `capture.py`. Coordinate Wi-Fi credentials, node IDs, static IPs, and UDP ports across sensor nodes and the UGV. Keep the SiK radio profile identical across UGV firmware, UAV firmware, `SIK_RADIO_PROFILE` (`analysis.py`), frontend UI (`app.js` / `methodology-docs.js`), and documentation. Keep local credentials out of version control.
