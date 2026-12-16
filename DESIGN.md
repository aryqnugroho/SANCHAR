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

<!-- impeccable:design-map -->
Name: SANCHAR
Colors: primary: signal-lime #c4f542; neutral: light-canvas #faf9f6; semantic: status-connected-light #186346; neutral: dark-canvas #0f0f0e
Fonts: Montserrat (brand); Inter (display, title, body, label); JetBrains Mono (mono)
Spacing: control 8px, group 16px, section 24px
Radius: sm 6px, md 8px, lg 12px, pill 999px
North Star: "Calm Field Instrumentation"
Rules:
- The Restraint Accent Rule. Signal Lime never appears as low-contrast text on white or across passive status badges; every state indicator pairs a small dot with clear text.
- The Honest Zero Rule. Unavailable or unmeasured telemetry renders as `NOT MEASURED` or N/A, never fabricated as `0`.
- The Flat-By-Default Rule. Restrained 1 px hairline borders (`--line`) define structural separation with zero ambient glow or nested card shadows.
Don't:
- Don't nest cards inside cards, wrap every tag in pill boxes, or add colored glows / `border-left` side-tabs.
- Don't use external font/icon CDNs; keep all `.woff2` and SVG assets self-hosted under `'self'` CSP.
- Don't open UART ports on page load or use the term `Goodput`.
Do:
- Do keep `#session-select` and `+ Impor data` active at all times when UART is offline, keep `Rekaman terakhir` inside `Ringkasan` (`#recording-brief`), maintain >=40px mobile touch targets & collision-free map overlay pills (`map.js`), and lazy-load reference chapters (`methodology-docs.js`).
- Do use `Inter` (`tabular-nums`) for all UI/KPI/heading text and reserve `JetBrains Mono` strictly for literal code/identifiers.
Map: asset/SANCHAR_VISUAL_IDENTITY.md
Map: dashboard/frontend/icons.js
Full: .impeccable/design-full.md (read a section when you need its detail)
