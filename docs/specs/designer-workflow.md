# Spec: designer workflow (export, presets, saved projects)

Status: proposal. Nothing here is built yet.

## Goal

Make Pentimento useful for people who cut things out of images for a living (marketing and product designers) by closing three gaps: they cannot take the result into another tool, they retype the same prompts, and a page reload loses all work.

## Current state (facts)

- A layer is `LayerItem` in `components/LayerPanel.tsx`: `{ id, name, mime, data (base64), width, height, visible }`. Layers live only in React state in `components/Editor.tsx`.
- Split returns full-canvas PNGs at one size, already registered to each other, so no offsets are needed.
- The only export is a single SVG download. There is no persistence of any kind.
- Runtime dependencies: `@google/genai`, `konva`, `react-konva`, `next`, `react`. No zip, storage or PSD library.

## Out of scope (v1)

Layered PSD or Figma export, batch processing, scene mockups (placing a layer into a reference scene), undo history, accounts, cloud sync, sharing links. Each is a later spec.

## Phase A: Export (smallest, ship first)

1. **Export layers (zip).** Top-bar button "Export layers". Produces `<project>.zip` containing one PNG per layer, named `NN-<layer name>.png` in stacking order (bottom is `01`), plus `manifest.json`: `{ name, exportedAt, width, height, layers: [{ file, name, visible, x: 0, y: 0, width, height }] }`. JPEG layers (for example a Kie background) are written as `.jpg` with their real mime; do not re-encode.
2. **Export flattened PNG.** Same menu: composite of the visible layers, in order, on the canvas size, with transparency kept.
3. Only visible layers go into the flattened export; all layers go into the zip, with `visible` recorded.
4. Disabled with no layers. Errors (canvas too large for the browser, blob failure) show in the existing error toast with a plain message.

Implementation notes:
- Write a small store-only ZIP writer in `lib/zip.ts` (local headers, central directory, CRC-32). PNG and JPEG are already compressed, so no deflate is needed. This avoids a new dependency. If it grows past about 100 lines, ask before adding `fflate` instead.
- Flatten with an offscreen canvas in `lib/flatten.ts`; do not touch the Konva stage.
- shortcut: whole zip built in memory, fine up to a few hundred MB, switch to streaming only if users hit it.

Acceptance: a 5-layer 2K split exports a zip that opens in macOS Archive Utility and Windows Explorer; the PNGs open with correct transparency; `manifest.json` parses and lists 5 layers; the flattened PNG matches the on-screen canvas.

## Phase B: Presets

1. **Built-in presets** in `lib/presets.ts` as a typed array `{ id, label, op, prompt, layerCount?, imageSize? }`. Applying a preset fills the prompt and sets split parts and image size where given; it does not run anything or select a tool (the tool-rail buttons run the operation), and each preset shows a tag for the tool it is meant for.
2. Starting set (editable wording):
   - Product on clean background (transparent): "Cut out the product exactly as it appears and place it on a transparent background. Keep its edges, shadows and reflections natural. Do not change its shape, color or text."
   - Separate text from photo (layers): "Layer 1 is the photo with all text removed and the background rebuilt. Layer 2 is all the text, exactly as written, in its original place."
   - Subject and background (layers): "Layer 1 is the clean background with the main subject removed. Layer 2 is the main subject only, exactly as it appears. Do not redraw or complete anything hidden behind other objects."
   - Foreground occluder (layers): "Put anything in front of the subject (grass, fences, railings, hair) in its own top layer. Keep the subject exactly as visible and do not invent the hidden parts."
   - Remove an object (mask): "Remove the painted object and rebuild what is behind it so it matches the surroundings."
   - Logo to SVG (svg): "Recreate this logo as clean layered vector shapes with named layers."
3. **User presets.** "Save as preset" next to the prompt box stores `{ label, op, prompt, layerCount, imageSize }` in `localStorage` under `pentimento.presets.v1` (small data, so no IndexedDB). Delete from a simple list (rename is not in v1). Built-ins cannot be edited or deleted.
4. UI: a "Presets" menu above the prompt, using the existing `Segmented` and button styles; keyboard reachable.

Acceptance: applying each built-in sets the controls shown above; a saved user preset survives a reload; corrupt `localStorage` JSON is ignored, not thrown (validate on read).

Interaction with the image check: "Use suggested plan" still overwrites the prompt; presets and the check are two ways to fill the same box. No coupling.

## Phase C: Saved projects

1. **What is saved:** layers (order, name, visibility, size, image), prompt, image size, thinking, split parts. Not saved: errors, busy state, analysis results, cost totals.
2. **Where:** IndexedDB (database `pentimento`, stores `projects` and `images`). Images are stored as `Blob`s, not base64 (about a third smaller), and converted back to base64 on load. Use the raw IndexedDB API wrapped in `lib/projects-db.ts`; no new package. localStorage is too small (about 5 MB) for even one 2K split.
3. **Behavior:** autosave 1 second after any layer or setting change. "Projects" menu in the top bar lists projects (name, thumbnail from the flattened PNG at 128 px, last edited); open, rename, duplicate, delete (with a confirm). "New project" starts empty. The last open project reopens on load.
4. **Limits:** keep the 20 most recent projects, drop the oldest on overflow with a visible notice. If a write fails (quota or private browsing), show a persistent warning "Changes are not being saved" instead of failing silently.
5. **Privacy:** everything stays in the browser. Say so in the Projects menu footer. Add one line to the README.

Acceptance: build a 5-layer project, reload the tab, and everything returns identically (order, visibility, prompt, settings); delete removes the images from storage; with storage blocked, the warning appears and the editor still works.

## Files

New: `lib/zip.ts`, `lib/flatten.ts`, `lib/presets.ts`, `lib/projects-db.ts`, `components/ExportMenu.tsx`, `components/PresetMenu.tsx`, `components/ProjectsMenu.tsx`, and one small self-check per pure module (`scripts/zip.check.mjs`, `scripts/presets.check.mjs`).
Changed: `components/Editor.tsx` (wire the three menus, autosave effect), `README.md`.

## Delivery

One PR per phase in the order A, B, C. All three are mechanical enough for the dsworker flow; review the zip writer and the IndexedDB code line by line, since they hold the data-loss risk. Each phase must pass `tsc`, `eslint`, its self-check and `npm run build`.

## Risks and open questions

- **Zip correctness** is the main bug risk (CRC-32 and offsets). The self-check should build a zip and verify it with an independent parser or `unzip -t` in the check script.
- **Memory:** a 4K split is about 6 layers of 5 MB or more each; autosave must not hold duplicate copies in state.
- **Open:** should the zip keep original layer names or sanitize them (slashes, duplicates)? Default: sanitize and add the index prefix.
- **Open:** is PSD worth a dependency (`ag-psd`) as phase D? Ask designers first; Figma users may prefer SVG or PNG plus manifest.
