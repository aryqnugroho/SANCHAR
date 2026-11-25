---
version: 1
slug: "dashboard-frontend"
primary_target: "dashboard/frontend"
related_targets: []
---

# Surface Brief: SANCHAR Dashboard

- **Scope & Visitor Mode:** Operate (`dashboard/frontend/`)
- **Audience & Job:** Field engineers & researchers connecting single USB UART (UGV or UAV-01), switching offline test sessions, and inspecting Hop 1 (Wi-Fi UDP) & Hop 2 (SiK 433 MHz) telemetry.
- **Constraints:** Preserve SQLite DB, REST API, `multi_node_telemetry_logger.py`, CSP `default-src 'self'`, 10 `[data-view=...]` navigation buttons, `Throughput` terminology (never `Goodput`), and all QA invariants.

## Direction contract

- **THESIS:** Replace narrow sidebar-and-subtab duplication with a calm, full-width editorial-tech operations workspace featuring a two-tier top header (Mission Planner serial bar + 1-click primary/secondary navigation), neutral-ink KPIs, and frameless engineering device silhouettes.
- **OWN-WORLD:** Dark-first dual-theme — Dark Carbon flagship default (`#0D0E0D`/`#151614`/`#EDEBE5`/Signal Lime `#C4F542`) paired with Warm Alabaster Light (`#F6F5F0`/`#FFFFFF`/`#141413`/Deep Olive `#3C5400`), 1px hairline rules, self-hosted `Inter` UI typography (+ `Montserrat` wordmark and `JetBrains Mono` literal code), frameless `1.75px` stroke silhouettes, semantic directional RF bridges, GPU FLIP sliding topnav indicator, and hairline chart crosshairs.
- **STORY:** Operator sees full-width end-to-end link health, neutral KPIs, side-by-side Hop 1/Hop 2 RF charts, and `Rekaman terakhir` inside `Ringkasan`, connects COM (`115200`) from the top-left header or reviews saved sessions from the top-right, and accesses `Riwayat`, `Bandingkan`, `Events & SD`, `Data Explorer`, and the 8-chapter `Referensi & Glosarium` in 1 click from the right side of the top navigation bar.
- **FIRST VIEWPORT:** Sticky two-tier topbar (Row 1: `SANCHAR` + `#capture-form` on left, `#session-select` + `+ Impor data` + theme toggle on right; Row 2: 5 primary monitoring tabs on left + 5 secondary workspace tabs on right); below sits `<h1>Ringkasan pengujian</h1>`, compact filter strip, and unified `.hero-overview-frame` combining collision-free `.network-topology` (`WSN -> UGV -> SiK -> UAV`) with the 4-column neutral-ink KPI band.
- **FORM:** Unified Network Hub with top-left Mission Planner Bar + contextual inline sub-tabs (candidate 5, `seed:54398922658fe580`).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
