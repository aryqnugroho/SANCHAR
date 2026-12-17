# AGENT_LOG

Append-only handoff log. Every agent (Claude, Codex, Antigravity) must read the latest entries before starting and add an entry after each task: date, agent, what changed, files, commands run and results, next step. Newest entry last.

## 2026-12-17 | Claude | Tooling context and OTA planning
- Added `CLAUDE.md` (English project context, `rtk`-first rule) and installed graphify, ponytail, and impeccable skills into `~/.claude/skills/` (outside the repo, hooks not enabled).
- Evaluated OTA feasibility from code and wrote the plan in `OTA_PLAN.md` (feasible; no partition change needed; UAV TX only inside OTA window; phased: Wi-Fi, SiK, LoRa).
- No firmware or dashboard code changed yet. No builds/tests run (docs only).
- Next: Phase 1 (Wi-Fi OTA UGV -> nodes).

## 2026-12-17 | Claude | OTA Phase 1 implementation (Wi-Fi, UGV to nodes)
- **Firmware:** new `firmware/common/ota/sanchar_ota.h` (HMAC-SHA256 manifest check, HTTP pull with SHA-256, software rollback via NVS `otafw` pend/boots). Nodes 1/2/3 `main.cpp`: `pollOtaCommand()`, `Config::FW_VERSION = 1`, `SanchOta::bootCheck()/tick()`; `platformio.ini` adds `-I$PROJECT_DIR/../../../common/ota` and `board_build.partitions = min_spiffs.csv` (needed: image grew to 94% of the old slot; needs one USB flash). UGV: `include/ugv_ota.h` + hooks in `main.cpp` (USB `OTA_*` commands via enlarged 1400-byte line buffer, `sdBusMutex` around the SD writer task, `UgvOta::tick()` in `loop()`). OTA is compiled out if `firmware/common/ota/ota_key.h` is absent.
- **Dashboard:** `backend/app/ota.py` (sign + stop-and-wait transfer), `capture.py` (`line_listeners`, `send_line` restricted to `OTA_`), `server.py` (`/api/ota/status|release|cancel`), `scripts/ota_keygen.py`, frontend tab `ota` (`ota-view.js`, CSS in `refinement.css`), Referensi chapter `doc-ota` in `methodology-docs.js`.
- **Key:** generated locally with `ota_keygen.py`; `ota_key.h` and `dashboard/data/ota_key.txt` are not in git. Any new machine/agent must run keygen (or copy the key) and reflash devices over USB.
- **Checks run:** `pio run` OK for UGV and node_shm/stability/victim (node image ~1.23 MB of 1.97 MB slot; UGV 1.72 MB); `python -m unittest discover -s dashboard/backend/tests` 69 tests OK (5 new in `test_ota.py` with a fake UGV); `npm run check` OK; `impeccable detect` returned `[]`; in-process smoke test of `/api/ota/status` and `/release`.
- **NOT verified:** anything on real hardware (SD staging, HTTP stream to a node, rollback). Browser QA scripts (`sanchar_qa.mjs`) not rerun; a 12th nav entry (`ota`) was added, so update any nav-count assertion there if it fails.
- **Next:** bench-test on hardware per checklist in `OTA_PLAN.md`; then Phase 2 (SiK).
- **Note for all agents:** on Windows, Python `read_text/write_text` silently converts LF files to CRLF. Use `read_bytes/write_bytes` when scripting edits (this caused a whole-file diff that was fixed in the next commit).

## 2026-12-17 | Claude | OTA tab UI critique and layout fix (/impeccable critique)
- Critique (inline, degraded single-context, no sub-agents): OTA tab content bypassed card padding (no `.card-inner`), native file input, 120px version field, misaligned dots, side-by-side cards leaving a void, "Kunci OTA tersedia" shown beside a red dot while status was unloaded, disabled button gave no reason.
- Fix in `dashboard/frontend/ota-view.js`, `refinement.css`, `app.js`: stacked cards with `.card-inner`, single aligned form row (Target, Versi, custom file picker, Kirim), warning notice moved above the form, state-true prerequisite labels, "Belum bisa dikirim: <alasan>" line, status fetched on entry. `impeccable detect` returns `[]`, `npm run check` OK; verified by screenshots at 1440 and 390 px (temporary server on port 8799, stopped).
- Reminder: new views must wrap card content in `.card-inner`.
