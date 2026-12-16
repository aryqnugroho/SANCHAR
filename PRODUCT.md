# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Field engineers, researchers, and disaster-response operators monitoring a local WSN → UGV → UAV cluster during bench tests, outdoor field trials, and post-test analysis on a laptop (indoor lab lighting and outdoor field glare).

## Product Purpose

SANCHAR (**Wireless Response Network**) monitors single-port telemetry from the UGV (`ESP32-S3`, via USB UART or wireless BLE 5.0 NUS `SANCHAR-UGV-01`) or UAV (`ESP32 DevKit V1` RX-only or Raspberry Pi 5 `raspi5_uav` companion via Holybro SiK Radio 433 MHz), indexes raw streams into local CSV/JSONL/SQLite archives, and computes honest Hop 1 (Wi-Fi UDP) and Hop 2 (SiK Radio 433 MHz) QoS, connectivity zones, sensor telemetry, latest-state buffers, spatial maps, printable reports, and Academic Figure Studio SVG/Matplotlib/LaTeX exports — accelerated locally via a hybrid Python + Rust `cdylib` (`sanchar_accel`) engine with pure-Python fallback, all offline-first.

## Positioning

Unlike cloud IoT dashboards or generic admin panels, SANCHAR operates 100% locally over loopback HTTP (`127.0.0.1:8765`) with strict metric honesty: unmeasured values render as `NOT MEASURED` or `N/A` (never fabricated zeros), OWD remains `NOT MEASURED` without synchronized UTC, source gaps break chart lines rather than interpolating, and manual map pins are explicitly labeled `USER PROVIDED`.

## Operating Context

- Local Python standard-library HTTP server (`dashboard/run_dashboard.py`) serving vanilla ES modules (`dashboard/frontend/`) under strict CSP (`default-src 'self'`).
- Operators frequently connect/disconnect a single COM port (`115200` baud, auto-detecting UGV vs. UAV) right from the top header (Mission Planner workflow), while keeping offline saved-session selection (`#session-select`) and archive import active at all times.
- Operators monitor end-to-end network health (`WSN Nodes 1–3` → `UGV` → `SiK 433 MHz` → `UAV`) inside one unified flow without constant page switching.

## Capabilities and Constraints

- Must preserve all existing SQLite database behavior, REST API endpoints, and CSV/JSONL archive schemas.
- Always use the term **Throughput** everywhere; never use `Goodput`.
- Metrics strictly preserve per-boot isolation (`boot_id`, `ugv_boot_id`, `uav_boot_id`) and report `NOT MEASURED` / `N/A` when unmeasured.
- Dual-theme support: Dark Carbon flagship default (`#0d0e0d` / `#151614` + Signal Lime `#c4f542` accent) with persistent `T` toggle to Warm Alabaster Light (`#f6f5f0` / `#ffffff`).
- Zero external runtime CDNs; all fonts and SVG assets are self-hosted locally.
- Preserve all QA invariants (`Ringkasan pengujian` heading, first KPI `num(o.telemetry)`, 11 `[data-view=...]` navigation buttons, `.network-node[data-node-detail]`, and zero unintended UART opens on page load).

## Brand Commitments

- Primary identity specification: `asset/SANCHAR_VISUAL_IDENTITY.md`.
- Approved logo masters: `asset/logo.png`, `asset/logo&typogragh.png`, and `asset/logo-geometric-breakdown.png` (monochrome geometric **S** with two circular hollow nodes and two wireless arcs, paired with uppercase **SANCHAR** wordmark and **Wireless Response Network** descriptor).
- Typography: `Montserrat` (wordmark lockup only), `Inter` (all headings, UI, body, and tabular-nums metrics), `JetBrains Mono` (literal code, IDs, hex, COM ports, baud, coordinates, and formulas).
- Iconography: cohesive 24px grid monochrome outline family (2 px stroke, rounded caps): circle + dot/arc for WSN nodes, rounded rectangle rover chassis for UGV, diamond + overhead rotor for UAV.

## Evidence on Hand

- Real captured WSN + SiK Radio 433 MHz test sessions in `results/` and local `dashboard/data/dashboard.sqlite3`.
- Official logo artwork and visual identity specification in `asset/`.
- Automated Python backend unit suite (64 tests across Rust & Python engines), Rust crate unit tests (6 tests), and Chromium headless QA scripts (`sanchar_qa.mjs`, `browser_qa.mjs`, `runtime_regression_qa.mjs`).

## Product Principles

1. **Metric & Source Honesty**: Never fabricate zeros or interpolate across missing samples; distinguish measured GNSS from `USER PROVIDED` pins.
2. **Unified Operational Flow**: Serial connect/disconnect (Mission Planner top-left bar), offline session switching (top-right), and multi-hop network monitoring live in one coherent workspace.
3. **Restrained Editorial-Tech Craft**: Calm neutral surfaces, hairline rules, Swiss-aligned tabular telemetry, and monochrome technical iconography free of decorative clutter or AI-slop.

## Accessibility & Inclusion

- WCAG 2.2 AA contrast: at least `4.5:1` for normal text, `3:1` for large text and essential UI/graphical marks on both Light Mist and Dark Carbon themes.
- Status never conveyed by color alone: pair every swatch with explicit text badges and distinct geometric silhouettes.
- Respect `prefers-reduced-motion` and full keyboard navigation/focus visibility.
