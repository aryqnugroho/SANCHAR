---
name: SANCHAR
description: Editorial-tech local operations dashboard for WSN-UGV-UAV disaster monitoring (Wireless Response Network).
colors:
  light-canvas: "#faf9f6"
  light-surface: "#ffffff"
  light-surface-subtle: "#f2f1ec"
  light-ink: "#141413"
  light-muted: "#5c5b56"
  light-line: "#e6e4dd"
  light-line-strong: "#ceccc4"
  light-olive: "#3c5400"
  dark-canvas: "#0f0f0e"
  dark-surface: "#171716"
  dark-surface-subtle: "#1d1d1b"
  dark-ink: "#edebe5"
  dark-muted: "#a3a199"
  dark-line: "#262521"
  signal-lime: "#c4f542"
  status-connected-light: "#186346"
  status-connected-dark: "#8fd1a9"
  status-degraded-light: "#8c5610"
  status-degraded-dark: "#e2c98f"
  status-offline-light: "#a43238"
  status-offline-dark: "#e8a898"
  status-info-light: "#295880"
  status-info-dark: "#9bb8e8"
typography:
  brand:
    fontFamily: "Montserrat, Inter, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "0.06em"
  display:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "0em"
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "11.5px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  pill: "999px"
spacing:
  control: "8px"
  group: "16px"
  section: "24px"
components:
  button-primary:
    backgroundColor: "{colors.light-ink}"
    textColor: "{colors.light-canvas}"
    rounded: "{rounded.sm}"
    padding: "7px 12px"
  button-primary-dark:
    backgroundColor: "{colors.signal-lime}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.sm}"
    padding: "7px 12px"
  card-surface:
    backgroundColor: "{colors.light-surface}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.md}"
    padding: "18px 22px"
  monitor-subtab-active:
    backgroundColor: "transparent"
    textColor: "{colors.light-ink}"
    rounded: "0px"
    padding: "8px 2px 10px"
---

# Design System: SANCHAR

## Overview

**Creative North Star: "Calm Field Instrumentation"**

SANCHAR combines Swiss-grid precision with the quiet editorial restraint of Anthropic, OpenAI, and `thisisask.com` (`#safeguards`). Surfaces remain flat, hairline-divided, and free of nested box-soup so field engineers can read live COM serial state, multi-hop wireless topology, `Rekaman terakhir`, and tabular telemetry at a glance.

All brand lockups and monochrome iconography follow `asset/SANCHAR_VISUAL_IDENTITY.md`. **Dark Carbon (`#0d0e0d` / `#151614` + Signal Lime `#c4f542`)** is the flagship default workspace applied at first paint (`<html data-theme="dark">`), paired with a persistent **Warm Alabaster Light (`#f6f5f0` / `#ffffff`)** toggle (`T`) for bright outdoor daylight monitoring.

**Key Characteristics:**
- Unified `Inter` UI typography with `tabular-nums` across headings, body, bolder `30px` KPIs, tables, and detail values; `JetBrains Mono` strictly confined to literal code, IDs, hex, COM ports, baud, coordinates, and formulas; `Montserrat` strictly for the `SANCHAR` wordmark.
- Flat hairline-divided architecture: unified 4-column KPI band (neutral-ink numerals + quiet top-right status micro-dots), GPU FLIP sliding topnav active indicator, semantic directional SVG RF bridges (`WSN -> UGV -> UAV` with live/hover packet pulse), and interactive SVG chart crosshairs with active sample rings.
- Dual-theme parity: Dark Carbon flagship default (`#0d0e0d` / `#151614`) with Signal Lime (`#c4f542`) reserved strictly for primary action and active selection, plus Warm Alabaster Light (`#f6f5f0`) one keystroke (`T`) away.
- Integrated topbar workflow & power-user delight: Mission Planner `#capture-form` controls in top-left with 2-step armed `Disconnect` safeguard, compact `#session-select` + `+ Impor data` always active in top-right, `Rekaman terakhir` inside `Ringkasan`, and keyboard shortcuts (`1–5`, `T`, `R`, `/`, `?`).

## Colors

The palette anchors on warm stone/carbon neutrals with quiet WCAG AA semantic status inks paired with explicit text labels.

### Primary
- **Carbon Ink / Signal Lime** (`#141413` on light, `#c4f542` with `#141413` ink on dark): Reserved for primary Connect/Save actions and dark-mode active selection highlights.
- **Deep Olive** (`#3c5400`): Accessible light-surface counterpart for active focus rings and draft indicators.

### Neutral
- **Warm Alabaster Canvas** (`#faf9f6`) & **Pure Surface** (`#ffffff`): Calm daylight canvas and primary card ground.
- **Light Subtle Well** (`#f2f1ec`) & **Hairline Border** (`#e6e4dd`): Secondary rail, table headers, and 1 px structural dividers.
- **Dark Carbon Canvas** (`#0f0f0e`), **Card Surface** (`#171716`), & **Subtle Well** (`#1d1d1b`): Matte low-glare dark surfaces paired with **Warm Ink** (`#edebe5`) and **Muted Ash** (`#a3a199`).

### Semantic Status
- **Connected**: `#186346` (light) / `#8fd1a9` (dark).
- **Degraded / Stale / User Provided**: `#8c5610` (light) / `#e2c98f` (dark).
- **Offline / Error**: `#a43238` (light) / `#e8a898` (dark).
- **Informational**: `#295880` (light) / `#9bb8e8` (dark).

**The Restraint Accent Rule.** Signal Lime never appears as low-contrast text on white or across passive status badges; every state indicator pairs a small dot with clear text.

## Typography

**Brand Lockup Font:** Montserrat (ExtraBold 800 wordmark, Regular 400 descriptor), self-hosted at `/fonts/montserrat-var.woff2`.
**Primary UI & Heading Font:** Inter (400–600, `tabular-nums` on `.numeric`), self-hosted at `/fonts/inter-var.woff2`.
**Code & Literal Identifier Font:** JetBrains Mono (400–600), self-hosted at `/fonts/jetbrains-mono-var.woff2`, strictly for `code`, `.mono`, `.formula`, COM ports, baud, hex, and coordinates.

**Character:** One cohesive sans-serif voice (`Inter`) eliminates typographic friction across headings, navigation, KPIs, and tables, while `JetBrains Mono` signals literal machine identifiers.

### Hierarchy
- **Page Headline** (Inter 600, 26px, line-height 1.25): Primary view heading (`Ringkasan pengujian`).
- **Card / Section Title** (Inter 600, 15px, line-height 1.25): Panel headers.
- **Body & Table Cells** (Inter 400–500, 13px / 12px, line-height 1.55, max 72–75ch for prose).
- **KPI Numerals** (Inter 600 `tabular-nums`, 27px, line-height 1.15).
- **Micro Labels & Status** (Inter 500–550, 11px–12px).

**The Honest Zero Rule.** Unavailable or unmeasured telemetry renders as `NOT MEASURED` or N/A, never fabricated as `0`.

## Layout

Full-width single-column workspace (`max-width: 1480px`, zero permanent left sidebar on desktop/tablet `>= 768px`) beneath a sticky two-tier header:
- **Row 1 (`.topbar-main`)**: Official `SANCHAR` lockup + Mission Planner `#capture-form` serial controls on the left; `#session-select` + `+ Impor data` + theme toggle on the right.
- **Row 2 (`.topnav-bar`)**: 5 primary monitoring views (`Ringkasan`, `Konektivitas & Zona`, `Kualitas Jaringan`, `Telemetry Node`, `Latest-State Buffer`) on the left, paired with 5 secondary workspace tools (`Riwayat`, `Bandingkan`, `Events & SD`, `Data Explorer`, `Referensi`) right-aligned on the same row. Below `768px`, navigation moves into an accessible slide-over drawer (`#sidebar`) plus quick mobile monitor tabs, with zero horizontal overflow down to `320px`.

## Elevation & Depth

**The Flat-By-Default Rule.** Restrained 1 px hairline borders (`--line`) define structural separation with zero ambient glow or nested card shadows. Soft elevation (`0 14px 36px rgba(20,20,19,0.12)` light / `0 18px 44px rgba(10,10,9,0.52)` dark) is reserved strictly for floating layers (`#mp-options-popover`, `<dialog>` modals, mobile `#sidebar` drawer, map inspector, and chart tooltips).

## Shapes

Restrained corner radii: `6px` for controls, inputs, and buttons; `8px` for cards and bands; `12px` for dialogs. Device glyphs render completely frameless in UI surfaces (circular disc backdrop used strictly on floating `.map-marker` pins over map tiles).

## Components

### Buttons
- **Shape:** `6px` radius.
- **Primary:** Solid Carbon (`#141413` / `#faf9f6`) on light; Signal Lime (`#c4f542` / `#141413`) on dark.
- **Secondary / Subtle:** Hairline bordered surface fill transitioning in `140ms cubic-bezier(0.2, 0, 0, 1)`.

### Integrated Mission Planner Header & Two-Tier Top Navigation
- Flat inline `<form id="capture-form">` in `.topbar-left` with status dot (`Offline` / `LIVE`), `#capture-port`, refresh icon, `115200` indicator, `#mp-options-popover` toggle (`#capture-name`, `#capture-duration`), and `Connect` / `Disconnect`.
- Unified `.topnav-bar` below `.topbar-main` providing 1-click access to all 10 `[data-view=...]` destinations without sidebar duplication; `Referensi` lazy-loads `methodology-docs.js`, while `ui.js` shares `esc`/`finite` across `app.js`, `map.js`, `icons.js`, and `publication.js`.
- Cluster map (`map.js`) applies bounding-box collision avoidance on node/link overlay pills and `>=40px` mobile (`<=767px`) touch targets on map/header icon controls.

### Unified Hero Topology & Neutral KPI Band
- `.hero-overview-frame` combines the 5-stage collision-free topology (`WSN -> SoftAP -> UGV -> SiK 433 MHz -> UAV`) with the 4-column hairline KPI band; all `.kpi-value` numbers render in neutral `var(--ink)` (`var(--muted)` when unmeasured).

### Frameless Monochrome Engineering Silhouettes
- Single 24 px grid `1.75px` stroke SVG system in `dashboard/frontend/icons.js` with zero outer box borders: seismic waveform (`Node 1 SHM`), slope inclinometer (`Node 2 STABILITY`), human survivor bust with symmetric acoustic waves (`Node 3 VICTIM`), side-profile tracked field rover (`UGV`), and pure top-down X-frame quadcopter without heading chevron (`UAV`).

## Do's and Don'ts

### Do:
- **Do** keep `#session-select` and `+ Impor data` active at all times when UART is offline.
- **Do** keep `Rekaman terakhir` inside `Ringkasan` (`#recording-brief`).
- **Do** use `Inter` (`tabular-nums`) for all UI/KPI/heading text and reserve `JetBrains Mono` strictly for literal code/identifiers.

### Don't:
- **Don't** nest cards inside cards, wrap every tag in pill boxes, or add colored glows / `border-left` side-tabs.
- **Don't** use external font/icon CDNs; keep all `.woff2` and SVG assets self-hosted under `'self'` CSP.
- **Don't** open UART ports on page load or use the term `Goodput`.
