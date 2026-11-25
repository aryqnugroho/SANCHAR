---
version: 1
slug: "dashboard-frontend"
primary_target: "dashboard/frontend"
related_targets: []
---

# Surface Brief: SANCHAR Dashboard

- **Scope & Visitor Mode:** Operate (`dashboard/frontend/`)
- **Audience & Job:** Field engineers & researchers connecting single USB UART (UGV or UAV-01), switching offline test sessions, and inspecting Hop 1 (Wi-Fi UDP) & Hop 2 (SiK 433 MHz) telemetry.
- **Constraints:** Preserve SQLite DB, REST API, `multi_node_telemetry_logger.py`, CSP `default-src 'self'`, 11 `[data-view=...]` navigation buttons, `Throughput` terminology (never `Goodput`), and all QA invariants.

## Direction contract

- **THESIS:** Replace the 11-tab pastel admin template with a calm, Swiss-monochrome editorial-tech operations hub featuring a Mission Planner top-left serial bar and always-active offline session review, refusing decorative glow, cartoon icons, and split-attention navigation.
- **OWN-WORLD:** Dual-theme Warm Alabaster/Mist (`#FAF9F6`/`#FFFFFF`/`#141413`/Deep Olive `#3C5400`) and Dark Carbon (`#0F0F0E`/`#171716`/`#EDEBE5`/Signal Lime `#C4F542`) with 1px hairline rules, self-hosted `Inter` UI typography (+ `Montserrat` wordmark and `JetBrains Mono` literal code), and 2px monochrome outline device glyphs.
- **STORY:** Operator sees live link health and `Rekaman terakhir` inside `Ringkasan`, immediately connects/disconnects COM port (`115200`) from the top-left header or reviews saved sessions from the top-right, and pivots between Topology, Connectivity, QoS, Telemetry, and Buffer via underline sub-tabs.
- **FIRST VIEWPORT:** Topbar splits integrated Mission Planner serial controls (left) and `#session-select` + `+ Impor data` (right); below sits `<h1>Ringkasan pengujian</h1>`, underline `.monitor-subtabs`, filters, flat hairline `.network-topology` (`WSN -> UGV -> SiK -> UAV`) with Swiss vector glyphs, and unified 4-column hairline KPI band led by `Paket teramati`.
- **FORM:** Unified Network Hub with top-left Mission Planner Bar + contextual inline sub-tabs (candidate 5, `seed:54398922658fe580`).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
