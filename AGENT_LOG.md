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

## 2026-12-17 | Claude | Update FW and Referensi UX/copy rework (impeccable + ponytail)
- Update FW (`ota-view.js`, `refinement.css`): two-column layout (form card + "Sebelum mengirim" panel with auto checks, manual checklist, QoS note); form is a 2-column grid with help text, dashed file drop row, action row with reason text; "Proses" card appears only after a run and shows the 4 OTA steps (done/active/failed + bytes bar), message, and a collapsible log (opens on failure). Button renamed "Kirim ke node".
- Backend `ota.py`: new `failed_phase` status field (which step failed), plainer Indonesian messages; `test_ota.py` asserts `failed_phase`. API stays additive.
- Referensi (`app.js` `methodologyView`, `refinement.css`, `methodology-docs.js`): removed hero badge strip, % progress bar, chapter numbers and eyebrow tags; search moved to top of TOC; TOC shows short `tag` labels, h2 shows sentence-case `title`; 14px reading type, 13px tables with sentence-case headers; mobile TOC is a horizontal chip row. Copy pass on all 14 chapters (no measured numbers changed). Content updates: 11 pages, full shortcut list (Esc), Ekspor laporan options, Update FW row, BLE_*/OTA_* USB commands, OTA procedure matches new UI, new debugging rows.
- Checks: `npm run check` OK, `impeccable detect` `[]`, 69 backend tests OK, `sanchar_qa.mjs` + `browser_qa.mjs` no runtime errors, screenshots 1440/390 dark+light via temporary servers 8796/8797/8799 (stopped). `graphify update .` run.
- Note: `impeccable shot` captures before async fetches finish; for stateful views wait ~3 s (CDP) before capturing.
