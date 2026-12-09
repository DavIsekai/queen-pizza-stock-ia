---
name: "Queen Pizza — Stock & Auditoría IA"
description: "Dark-mode operational design system for Queen Pizza inventory control and AI auditing, pairing charcoal-black surfaces (#0D0E12, #17181E) with vibrant gold (#FACC15) accents and Inter typography."
---

## Overview

Queen Pizza Stock & Auditoría IA is an operational intelligence and inventory control platform built for artisanal pizzeria management. The interface conveys precision, reliability, and culinary craft through a disciplined dark-mode aesthetic: deep charcoal-black grounds, elevated obsidian cards, high-contrast Inter typography, and restrained vibrant gold accents reserved for primary actions and brand identity.

## Colors

The palette is anchored by **Charcoal Black** (`#0D0E12`) as the primary canvas, **Obsidian Card** (`#17181E`) for elevated containers, and **Vibrant Gold** (`#FACC15`) for primary calls to action, focus rings, and brand highlights. Secondary neutrals are derived from the charcoal tonal spread to maintain crisp legibility without glare.

- **Primary & Accent:** Vibrant Gold (`#FACC15`) paired with Charcoal Black (`#0D0E12`) text for maximum contrast on primary buttons and active indicators.
- **Surfaces:** Deep charcoal (`#0D0E12`) base stepping outward to Obsidian Card (`#17181E`) and elevated input wells (`#1F2129`).
- **Borders & Dividers:** Subtle low-contrast hairline borders (`#2F3035`) and interactive outlines (`#46464B`) define structure without visual clutter.

```yaml
colors:
  charcoal-black: "#0D0E12"
  obsidian-card: "#17181E"
  vibrant-gold: "#FACC15"
  primary: "#FACC15"
  on-primary: "#0D0E12"
  primary-hover: "#EEC200"
  primary-container: "#3C2F00"
  on-primary-container: "#FFE083"
  surface: "#0D0E12"
  surface-container-low: "#121318"
  surface-container: "#17181E"
  surface-container-high: "#1F2129"
  on-surface: "#F2F0F6"
  on-surface-variant: "#ABAAB0"
  outline: "#46464B"
  outline-variant: "#2F3035"
  error: "#EF4444"
  on-error: "#2B0404"
  success: "#22C55E"
  on-success: "#052E16"
```

## Typography

All interface copy uses **Inter** for clean geometric clarity, generous x-height, and crisp tabular numerals across inventory metrics and audit logs. Strictly **no emojis** anywhere in the UI; all iconography uses minimalist inline `<svg>` vector line icons (`stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`). Do not load icon fonts.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 48px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Inter"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.25px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.25px
```

## Layout & Spacing

Desktop-first split and dashboard layouts built on a clean 12-column fluid grid with an 8px base spacing unit (4px half-step for micro-adjustments). Generous breathing room inside cards (`32px`–`40px` padding) and clear vertical rhythm (`16px`–`24px` gaps) keep operational forms and data tables scannable.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 32px
```

## Elevation & Depth

Depth is achieved through **tonal layering** and **low-contrast hairline borders** rather than heavy drop shadows. The base canvas (`#0D0E12`) steps up to Obsidian Card (`#17181E`) with a subtle `1px` border (`#2F3035`), while interactive inputs sit inside a recessed or slightly lifted well (`#1F2129`) that highlights with a `#FACC15` focus ring on activation.

## Shapes

Precision-rounded geometry balances approachable warmth with technical rigor: `8px` for inputs and buttons, `16px` for primary cards, and `4px` for compact checkboxes and badges.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp and immediate—150ms ease-out for hover, focus ring, and button states. Nothing loops or animates purely for decoration.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

Copy is written in clear, professional Spanish tailored to restaurant operations and inventory auditing. Tone is direct, confident, and free of jargon or exclamation marks. Labels use concise nouns for fields and action-oriented verbs for buttons ("Ingresar", "Recordar sesión").

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Checkbox** → `@components/checkbox.html` — `checkbox-standard`, `checkbox-group`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
