---
name: SANCHAR
description: Editorial-tech local operations dashboard for WSN-UGV-UAV disaster monitoring (Wireless Response Network).
colors:
  light-canvas: "#f6f6f3"
  light-surface: "#ffffff"
  light-surface-subtle: "#f0f0ec"
  light-ink: "#151515"
  light-muted: "#4b5563"
  light-line: "#e2e3de"
  light-line-strong: "#c6c8c1"
  light-olive: "#3c5400"
  dark-canvas: "#121312"
  dark-surface: "#1a1b1c"
  dark-surface-subtle: "#20252a"
  dark-ink: "#edebe5"
  dark-muted: "#b6bfc9"
  dark-line: "#2b2d30"
  signal-lime: "#c4f542"
  status-connected-light: "#146342"
  status-connected-dark: "#83d6ab"
  status-degraded-light: "#85500a"
  status-degraded-dark: "#f4c46c"
  status-offline-light: "#a52a32"
  status-offline-dark: "#ff9499"
  status-info-light: "#245885"
  status-info-dark: "#8bb9eb"
typography:
  brand:
    fontFamily: "Montserrat, Inter, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "0.06em"
  display:
    fontFamily: "Space Grotesk, Inter, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Space Grotesk, Inter, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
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
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.03em"
rounded:
  sm: "8px"
  md: "11px"
  lg: "14px"
  pill: "999px"
spacing:
  control: "8px"
  group: "16px"
  section: "24px"
components:
  button-primary:
    backgroundColor: "{colors.light-ink}"
    textColor: "{colors.light-surface}"
    rounded: "{rounded.sm}"
    padding: "8px 13px"
  button-primary-dark:
    backgroundColor: "{colors.signal-lime}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.sm}"
    padding: "8px 13px"
  card-surface:
    backgroundColor: "{colors.light-surface}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.md}"
    padding: "20px 22px"
  monitor-subtab-active:
    backgroundColor: "{colors.light-surface}"
    textColor: "{colors.light-ink}"
    rounded: "7px"
    padding: "7px 12px"
---

# Design System: SANCHAR

## Overview

**Creative North Star: "Calm Field Instrumentation"**

SANCHAR combines Swiss-grid precision with the quiet editorial restraint of Anthropic, OpenAI, and `thisisask.com` (`#safeguards`). Surfaces remain calm and neutral so field engineers can read live COM serial state, multi-hop wireless topology, and tabular telemetry at a glance without visual noise.

All brand typography, logo lockups, and iconography follow `asset/SANCHAR_VISUAL_IDENTITY.md`. Light Mist is the default field-readable workspace, paired with a persistent Dark Carbon toggle for low-light monitoring.

**Key Characteristics:**
- Monochrome-first Swiss hierarchy with 1 px hairline borders and tonal surface separation.
- Dual-theme parity: Warm Mist (`#f6f6f3`) for daylight clarity and Dark Carbon (`#121312`) with Signal Lime (`#c4f542`) reserved strictly for primary action and active selection in dark mode.
- Unified operations chrome: Mission Planner serial bar anchored top-left, offline saved-session selector always active top-right, and contextual monitor sub-tabs in place.
- Single monochrome 2 px outline device glyph family (WSN circle, UGV rounded rectangle, UAV diamond).

## Colors

The palette anchors on neutral stone/carbon surfaces with desaturated WCAG AA semantic status swatches paired with explicit text labels.

### Primary
- **Carbon Ink / Signal Lime** (`#151515` on light, `#c4f542` with `#151515` ink on dark): Reserved for primary Connect/Save actions and dark-mode active selection highlights.
- **Deep Olive** (`#3c5400`): Accessible light-surface counterpart for active focus rings and draft indicators.

### Neutral
- **Light Mist Canvas** (`#f6f6f3`) & **Pure Surface** (`#ffffff`): Calm daylight canvas and primary card ground.
- **Light Subtle Well** (`#f0f0ec`) & **Hairline Border** (`#e2e3de`): Secondary rail, table headers, and 1 px structural dividers.
- **Dark Carbon Canvas** (`#121312`), **Card Surface** (`#1a1b1c`), & **Graphite Well** (`#20252a`): Matte low-glare dark surfaces paired with **Warm Ink** (`#edebe5`) and **Silver Muted** (`#b6bfc9`).

### Semantic Status
- **Connected**: `#146342` (light) / `#83d6ab` (dark).
- **Degraded / Stale / User Provided**: `#85500a` (light) / `#f4c46c` (dark).
- **Offline / Error**: `#a52a32` (light) / `#ff9499` (dark).
- **Informational**: `#245885` (light) / `#8bb9eb` (dark).

**The Restraint Accent Rule.** Signal Lime never appears as low-contrast text on white or across passive status badges; every state color is paired with a text label and geometric icon.

## Typography

**Brand Lockup Font:** Montserrat (ExtraBold 800 wordmark, Regular 400 descriptor), self-hosted at `/fonts/montserrat-var.woff2`.
**Display / Heading Font:** Space Grotesk (Semibold 600 / Bold 700), self-hosted at `/fonts/space-grotesk-var.woff2`.
**Body & UI Font:** Inter (Regular 400 / Medium 500), self-hosted at `/fonts/inter-var.woff2`.
**Telemetry & Mono Font:** JetBrains Mono (Medium 500 / Semibold 600), self-hosted at `/fonts/jetbrains-mono-var.woff2`.

**Character:** Calm editorial prose paired with fixed-scale tabular monospace numerals (`font-variant-numeric: tabular-nums`) so live RSSI, PDR, baud rates, COM ports, and CRC-32 values align vertically without jitter.

### Hierarchy
- **Page Headline** (700, 28px, line-height 1.25): Primary view heading (`Ringkasan pengujian`).
- **Card / Section Title** (600, 16px, line-height 1.25): Panel headers.
- **Body & Table Cells** (400–500, 13px / 12px, line-height 1.55, max 72–75ch for prose).
- **KPI Numerals** (JetBrains Mono 600, 28px, line-height 1.15).
- **Micro Labels & Badges** (550–600, 10.5px–11px).

**The Honest Zero Rule.** Unavailable or unmeasured telemetry renders as `NOT MEASURED` or `N/A` in tabular monospace, never fabricated as `0`.

## Layout

Two-column sticky shell (`242px` sidebar rail + fluid workspace) below a sticky `62px` Mission Planner topbar. Main content uses `8px` control gaps, `16px` card grid gaps, and `24px` section spacing up to `1720px` max width. Below `1024px`, the sidebar collapses to a `70px` icon rail; below `768px`, the topbar stacks into two rows (mobile nav + offline `#session-select` on row 1, full-width Mission Planner COM bar on row 2) with zero horizontal overflow down to `320px`.

## Elevation & Depth

**The Flat-By-Default Rule.** Restrained 1 px hairline borders (`--line`) define all cards, tables, and rails with zero ambient glow. Soft shadows (`0 14px 34px rgba(21,21,21,0.12)` light / `0 18px 42px rgba(0,0,0,0.45)` dark) are reserved strictly for floating layers (`#mp-options-popover`, `<dialog>` modals, map inspector, and chart tooltips).

## Shapes

Consistent modest corner radii: `8px` for controls, inputs, and buttons; `11px` for cards and containers; `14px` for dialogs; circles reserved for WSN node emblems and status indicator dots; rounded rectangles for UGV rover emblems; diamond frames for UAV aerial relays.

## Components

### Buttons
- **Shape:** `8px` radius (`7px` inside compact Mission Planner bar).
- **Primary:** Solid Carbon (`#151515` / `#ffffff`) on light; Signal Lime (`#c4f542` / `#151515`) on dark.
- **Secondary / Subtle:** Hairline bordered surface fill (`--surface`) transitioning to `--surface-subtle` in `150ms cubic-bezier(0.2, 0, 0, 1)`.

### Mission Planner Serial Bar
- Grouped pill bar in `.topbar-left` containing status pill (`OFFLINE` / `LIVE · ROLE`), `#mp-port` COM dropdown, port refresh button, `115200` baud indicator, `#mp-options-popover` trigger, and `Connect` / `Disconnect` button.

### Monitor Sub-Tabs
- Inline segmented strip (`.monitor-subtabs`) across `overview`, `connectivity`, `qos`, `telemetry`, and `latest` using `data-monitor-tab` while preserving all 11 `[data-view=...]` sidebar items.

### Swiss Monochrome Device Emblems
- Single 24 px grid 1.8 px outline SVG system in `dashboard/frontend/icons.js`: WSN Node 1/2/3 inside circular badges, UGV inside rounded-rect badges, UAV inside diamond-framed overhead rotor glyphs.

## Do's and Don'ts

### Do:
- **Do** keep `#session-select` and `+ Impor data` active at all times when UART is offline.
- **Do** use `Throughput` consistently across all firmware, UI, charts, and documentation.
- **Do** preserve `sanchar-mark.svg` hollow node transparency via `<mask>` so the mark adapts cleanly to Light and Dark Carbon.

### Don't:
- **Don't** add colored glows, `border-left` side-tabs on rounded boxes, pastel icon tiles, or decorative gradients behind telemetry readings.
- **Don't** use external font/icon CDNs; keep all `.woff2` and SVG assets self-hosted under `'self'` CSP.
- **Don't** open UART ports on page load or use the term `Goodput`.
