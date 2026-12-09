---
name: Pentimento Design System
description: A dark, restrained creative-tool shell (graphite panels around a near-black canvas) with one periwinkle accent for interaction and sepia for registration marks. The signature move is the transparent-layer checkerboard held in a quiet frame, so the image is the brightest thing on screen.
source: derived from code on 2026-12-09 (app/globals.css, app/layout.tsx, components/*), not from a designer's spec
colors:
  app: "#0d0e10"
  canvas: "#08090a"
  panel: "#141518"
  raised: "#1c1d22"
  hover: "#25272d"
  line: "#2a2c33"
  line-strong: "#3b3e48"
  ink: "#eceef2"
  dim: "#a0a4af"
  faint: "#7b808c"
  accent: "#8795ff"
  accent-ink: "#0c1033"
  sepia: "#c8a977"
  danger: "#ff7a89"
  mask-paint: "rgba(244, 63, 94, 0.6)"
  checker-light: "#f4f5f7"
  checker-dark: "#d8dadf"
typography:
  family: { fontFamily: "Hanken Grotesk (next/font, var --font-ui)", fallback: "system-ui, sans-serif" }
  base: { fontSize: 13px, fontWeight: 400, lineHeight: normal, numerals: tabular }
  title: { fontSize: 16px (text-base), fontWeight: 600 }
  header-name: { fontSize: 13px, fontWeight: 600, letterSpacing: tight }
  section-title: { fontSize: 12px (text-xs), fontWeight: 600 }
  body: { fontSize: 13px, fontWeight: 400, lineHeight: relaxed (empty state) or snug }
  control: { fontSize: 12px-13px, fontWeight: 500-600 }
  meta: { fontSize: 11px, fontWeight: 400-500 }
  rail-label: { fontSize: 10px, fontWeight: 500 }
rounded:
  md: 6px
  lg: 8px
  xl: 12px
  2xl: 16px
  full: 9999px
spacing:
  scale: "Tailwind 4px steps; panels use p-3, rows py-1.5, rail gap-1, stage padding 40px"
layout:
  header-height: 44px
  status-bar-height: 28px
  tool-rail-width: 72px
  inspector-width: 320px
  inspector-breakpoint: "lg (1024px): below it the inspector is an overlay drawer"
components:
  button-primary: { background: "{colors.accent}", text: "{colors.accent-ink}", radius: "{rounded.lg}", font: "13px / 600", padding: "py-2 px-4" }
  button-secondary: { background: "{colors.raised}", border: "{colors.line-strong}", text: "{colors.ink}", radius: "{rounded.lg}", font: "13px / 600", padding: "py-1.5 px-3", hover: "{colors.hover}" }
  rail-button: { size: "64px wide", radius: "{rounded.lg}", idle: "{colors.dim}", active: "{colors.accent} fill with {colors.accent-ink}" }
  segmented: { track: "{colors.app} with {colors.line} border", selected: "{colors.hover} with inset {colors.line-strong}", radius: "{rounded.lg}" }
  textarea: { background: "{colors.app}", border: "{colors.line-strong}", focus-border: "{colors.accent}" }
  layer-row: { selected: "{colors.raised} with 2px inset {colors.sepia} bar", thumb: "40px, {rounded.md}, checkerboard" }
  toast-error: { background: "{colors.panel}", border: "{colors.danger} at 40%", radius: "{rounded.xl}" }
---

## Overview

Pentimento looks like a darkroom: graphite chrome, a near-black work surface, and almost no colour except where you can act. Density is high but calm; everything sits on a 4px grid and borders do the work shadows would do elsewhere.

Key characteristics:
- One accent, `{colors.accent}` (periwinkle), only for interaction: active tool, primary button, focus ring, progress, status dot.
- `{colors.sepia}` is a registration mark, used for exactly one thing: the selected layer's left bar (a nod to the pentimento ghost outline in the logo).
- The image is the brightest object. Panels step down in value (`panel` > `raised` > `hover`) rather than adding colour.
- The logo (`public/brand/pentimento-logo-*.png`, "Logo designed by Nano Banana 3") appears at 26px in the header and 72px on the empty state; the credit sits in the status bar.
- Layout is an app shell, not a page: header, tool rail, canvas, inspector, status bar, all fixed to the viewport (`h-dvh`, no page scroll).

## Colors

- Surfaces: `{colors.canvas}` behind the image, `{colors.app}` for page and input wells, `{colors.panel}` for header, rail, inspector and status bar, `{colors.raised}` for controls and the selected row, `{colors.hover}` for hover and selected segments.
- Borders: `{colors.line}` between regions, `{colors.line-strong}` around controls.
- Text: `{colors.ink}` primary, `{colors.dim}` secondary and idle icons, `{colors.faint}` for hints, metadata and the credit line.
- Accent: `{colors.accent}` with `{colors.accent-ink}` text on filled accent surfaces.
- Semantic: `{colors.danger}` for errors, mask mode label and the delete hover. There is no success colour; success is silence (the new layer appears).
- Mask paint is rose `{colors.mask-paint}` on the canvas so it stays visible on yellow and periwinkle images.
- The transparency checkerboard is light (`checker-light`/`checker-dark`, 16px on canvas, 8px in thumbnails) so white-on-transparent layers stay visible.
- There is no light theme.

## Typography

One family, Hanken Grotesk, with tabular numerals on everything (sizes, zoom and elapsed seconds line up).

| Role | Size / weight |
| --- | --- |
| Empty-state title | 16px / 600 |
| Header name, buttons, layer names | 13px / 600 or 500 |
| Section titles (Layers, Prompt, Brush size) | 12px / 600 |
| Hints, layer dimensions, status bar | 11px / 400-500 |
| Rail labels | 10px / 500 |

Labels are sentence case; there is no uppercase tracking anywhere. Line length is capped by the 320px inspector and `max-w-xs` empty-state copy.

## Layout

- Fixed shell: 44px header, 72px tool rail, flexible canvas, 320px inspector, 28px status bar.
- Canvas: the Konva stage fits the measured container minus 40px padding, never upscales past 100%, and the container has `overflow-hidden`, so there is no scrollbar and no layout shift.
- Inspector: Layers fill the remaining height and scroll; generation settings sit below, capped at 60% height and scrollable on short screens.
- Below 1024px the inspector becomes a right-hand drawer toggled from the header; it closes when an AI action starts so the busy canvas is visible.
- The tool rail has two toolbars (canvas tools, AI actions) split by a 1px separator.

## Elevation & Shape

- Flat by default: regions are separated by 1px `{colors.line}` borders.
- Shadows only on things that float: the image frame (hairline + large soft shadow), the busy card, the error toast and the tablet drawer.
- Radius scale: `{rounded.md}` thumbnails and segments, `{rounded.lg}` buttons, inputs and rail buttons, `{rounded.xl}` cards and toasts, `{rounded.2xl}` the empty-state dropzone, `full` dots and progress bars.

## Components

- Buttons: primary is solid accent (one per context, e.g. empty-state Upload); everything else is the secondary raised style. Disabled is 35-50% opacity with `not-allowed` and no hover change.
- Rail buttons: icon over label; active tool is a solid accent fill; the running action swaps its icon for a spinner and sets `aria-busy`. "Mask edit" is accent-coloured text until active.
- Segmented controls: native radio inputs (keyboard and screen-reader friendly) for image size, thinking and split parts.
- Layer row: thumbnail on checkerboard, name, size, then eye / up / down / delete icon buttons. Hidden layers drop to 40-50% opacity.
- Empty state: dashed dropzone with the logo, one sentence on what happens next, a primary Upload button; it accepts dropped files.
- Busy: a centred card over a dimmed canvas with an indeterminate accent bar and elapsed seconds, plus a hint of "40 to 60 seconds" for generations; skeleton rows in the layer list while splitting; status bar dot pulses.
- Errors: a dismissible toast above the status bar (`role="alert"`), stating what failed in plain language.
- Icons: inline stroked SVGs from `components/icons.tsx` (1.6px stroke, 20px default, `aria-hidden`).

## Do's and Don'ts

Do:
- Use theme tokens (`bg-panel`, `text-dim`, `border-line`) instead of raw hex.
- Keep one accent colour and spend it on interaction only.
- Give every icon-only button an `aria-label` and a `title`.
- Keep the 2px accent `:focus-visible` outline (set globally in `app/globals.css`).
- Respect `prefers-reduced-motion` (global override exists).
- Write button text as verbs in sentence case ("Upload image", "Clear mask").
- Add new motion only in response to an action (opening the drawer, a busy state).

Don't:
- Add a second accent or colour-code layers.
- Use sepia for anything except the selected-layer bar.
- Introduce page-level scrolling or a scrollbar around the canvas.
- Use uppercase tracked labels or numbered markers.
- Put shadows on in-flow panels.

Accessibility facts: accent-ink on accent and ink on panel both clear 4.5:1; `faint` on `panel` is about 4.7:1 (do not make it dimmer); every control is reachable by keyboard; V and B switch Select and Brush (ignored while typing).

## Known drift

1. The checkerboard is defined twice with raw hex: `components/Editor.tsx:61-63` (16px) and `components/LayerPanel.tsx:34-36` (8px). Proposed fix: add `--color-checker-*` tokens and one shared style helper.
2. The mask colour `rgba(244, 63, 94, 0.6)` is hard-coded in `components/Editor.tsx:872` and `components/Editor.tsx:882` (Konva takes no CSS variables). Proposed fix: one `MASK_COLOR` constant.
3. The image-frame shadow uses raw `rgba(0,0,0,0.5)` (`components/Editor.tsx:824`). Low priority.
4. Off-scale text sizes: `text-[13px]` x8, `text-[11px]` x5, `text-[10px]` x1 in components. They are deliberate (13px base) but not tokenised; proposed fix: `--text-*` entries in `@theme`.
5. `--color-danger` (`#ff7a89`) and the mask rose (`#f43f5e`) are two different reds. Intended (UI text vs canvas paint) but undocumented in code.
6. The logo palette (periwinkle `#8795ff`, sepia `#c8a977`) is duplicated by hand in `app/globals.css`; there is no single source.

Sections omitted for lack of evidence: tables, modals, a light theme, a success colour. The Pentimento UI has none.
