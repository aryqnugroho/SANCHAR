# AGENT_LOG

Append-only handoff log. Every agent (Claude, Codex, Antigravity) must read the latest entries before starting and add an entry after each task: date, agent, what changed, files, commands run and results, next step. Newest entry last.

## 2026-12-17 | Claude | Tooling context and OTA planning
- Added `CLAUDE.md` (English project context, `rtk`-first rule) and installed graphify, ponytail, and impeccable skills into `~/.claude/skills/` (outside the repo, hooks not enabled).
- Evaluated OTA feasibility from code and wrote the plan in `OTA_PLAN.md` (feasible; no partition change needed; UAV TX only inside OTA window; phased: Wi-Fi, SiK, LoRa).
- No firmware or dashboard code changed yet. No builds/tests run (docs only).
- Next: Phase 1 (Wi-Fi OTA UGV -> nodes).
