# Spec: designer workflow (export, presets, saved projects, surface edits)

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

## Phase D: Surface edits (after C)

Goal: edit one layer the way Nano Banana 3's showcase demos do: change text in an image, relight it, add realistic shadows or reflections, and wrap a graphic onto a surface so it follows the folds and creases (a logo on a crumpled bag). This is a model edit, not a Konva overlay: a flat overlay would sit on top like a sticker and could not bend with the surface.

1. **Tool:** "Edit with prompt" on the selected layer. Inputs: a prompt and up to 6 optional reference images (for example the logo to wrap). It edits the whole picture; to limit an edit to a region the user keeps using Mask edit (Google only). The server op is a new `edit` op in `lib/nb3.ts`, `lib/kie.ts` and `app/api/nb3/route.ts`, one image out, same usage and cost reporting as the other ops. The server names the images in the prompt ("Image 1 is the picture to edit, Image 2 is a reference") because both providers refer to inputs by order.
2. **Result as a new layer** placed above the original and selected, named after the preset. The original stays, so the user can compare and delete. Phase C autosave stores it like any layer.
3. **Presets** (built-in, same menu as phase B, tagged with the tool): "Change the text to…" (asks for the new text), "Relight from the left / right / above", "Add realistic shadows", "Add reflections", "Wrap this graphic onto the surface" (requires the reference image). Presets only fill the prompt and the fields, as in phase B.
4. **Drift check:** the model redraws the whole image, so areas away from the edit can change (the same problem as the dog's paws; in the test below, small text in the picture came back garbled). Reuse the grid comparison (`lib/grid-diff.ts`, `lib/split-check.ts`) between the result and the original and show which regions changed, with a message that an edit is expected to change some of them.
5. **Size and aspect ratio:** the result can come back at a different size than the layer (the test below: 1440x900 in, 1248x832 out, because 16:10 is not a supported ratio). Both providers support only 1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9, 1:4, 4:1, 1:8, 8:1. The client picks the nearest supported ratio for the layer (`lib/aspect.ts`), sends it explicitly instead of "auto", then scales the result to the layer's exact size so it lines up with the other layers. When the nearest ratio differs from the layer's by more than 2%, say the picture was stretched by that amount.
6. **Provider:** both. Google by default; with `NB3_PROVIDER=kie` the edit op goes to Kie's `nano-banana-3` with the layer and references in `image_input` (Kie accepts up to 14, PNG or JPEG only). Mask edit and SVG stay Google-only.

Test result, 2026-12-09, Kie, 1K: base image plus a logo as a second image plus one instruction came back as exactly one image in 44 seconds for 4 credits (about $0.02). The logo landed on the jacket and looked like a patch; whether it follows folds was not proven (the base was a UI screenshot, not a real photo). Not yet tested: the same call on Google (shape taken from the docs and from the existing mask op), and a real crumpled-surface photo.

Acceptance: wrap a logo onto the bag test image and the print visibly follows the folds; change one word of text and the result keeps the other words legible; a relight keeps the subject's shape; every edit adds a layer and leaves the original untouched; the status bar shows the usage and cost of the run.

Verify before building:

- Multiple input images on Google: answered by the docs (ai.google.dev/gemini-api/docs/interactions/image-generation, "Use up to 14 reference images"): Nano Banana 3 takes up to 14 reference images, of which up to 10 objects and up to 4 characters keep high fidelity. Still make one real call to confirm the request shape in the Interactions API before writing the worker spec.
- Kie's `nano-banana-3` accepts an image plus reference images: answered by its docs (`image_input`, up to 14) and by the 2026-12-09 test above. Kie's docs also list 8K as a resolution, while `lib/kie.ts` caps 8K to 4K; that cap stays, since 8K is not wanted.
- How well does the model keep edited text legible and the unpainted areas unchanged? Try three real images and keep the numbers.
- Fallback for simple wraps (later, not v1): warp the graphic in the browser using the layer's light and dark pattern as a displacement map. Free and instant, but it fakes the folds and looks less real than the model's result.

## Nano Banana 3 coverage (from Google's docs, checked 2026-12-09)

Source: ai.google.dev/gemini-api/docs/interactions/image-generation. Goal: every documented capability reachable from the editor, in the order users will want them.

| Capability (Nano Banana 3) | In Pentimento today | Plan |
| --- | --- | --- |
| Native alpha transparency | Yes (Transparent) | Done. Also edits an existing transparent PNG and keeps its alpha: use it for edits on cutouts in phase D. |
| Layer decomposition (3 to 6 layers) | Yes (Split) | Done. |
| Layered SVG | Yes (Create SVG) | Done, Google only. |
| Hard mask-based editing | Yes (Mask edit) | Done, Google only. |
| Thinking levels, 1K/2K/4K | Yes | Done. 8K is not wanted (decided 2026-12-09). 4K at high thinking can take several minutes, so the client timeout must be 300 s or more. |
| Up to 14 reference images (10 objects, 4 characters) | No | Phase D: reference images on Edit with prompt. |
| Text rendering, localized editing, multi-turn editing | Partly (prompt edits) | Phase D presets (change text, relight, shadows, wrap). Multi-turn: not planned, layers cover it. |
| Object segmentation (cutout of named objects, fine edges) | Yes (Cut out, phase E, not yet tried on the live API) | Phase E, done: "Cut out" tool, type what to extract, one transparent layer per object. Canvas-aligned so it drops into the layer stack. |
| Dense perception: instance segmentation, metric depth, 3D surface normals | Depth and normals yes (Maps, phase E, not yet tried on the live API); instance segmentation no | Phase E, depth and normals done; instance segmentation left out (needs decoding colour regions into masks). Original plan: "Maps" tool that adds a depth map or a normals map as a layer and an export. Instance segmentation can feed auto-masks. Output must be lossless PNG. |
| Direct upsampling to 2K/4K (1 to 14 images; 8K is not wanted) | Yes (Upscale, phase F, not yet tried on the live API) | Phase F, done: "Upscale" on a layer or on all layers (one image per input, same order), with the cost shown first. |
| New aspect ratios 1:4, 4:1, 1:8, 8:1 | Partly: in `lib/aspect.ts`, so Edit can send them | Banner and strip formats for a generate op, if one is ever added. |
| Google Search and Image Search grounding | No | Later: only useful with a text-to-image op, which Pentimento does not have yet. |
| Video-to-image | No | Later, optional: poster or thumbnail from a video. Out of the editor's scope today. |

Constraints that apply to all of it: transparent output needs PNG (JPEG returns 400); do not send `max_output_tokens`, `temperature` or `top_p` (use `thinking_level`); the model does not always return the exact number of images asked for; best languages for text are EN, DE, FR, ES, JA, KO and others in the docs' list (check the list before promising Serbian text); all images carry a SynthID watermark. Kie.ai supports only the transparent and split ops, so every new op here is Google-only until Kie documents it.

## Files

New: `lib/zip.ts`, `lib/flatten.ts`, `lib/presets.ts`, `lib/projects-db.ts`, `components/ExportMenu.tsx`, `components/PresetMenu.tsx`, `components/ProjectsMenu.tsx`, and one small self-check per pure module (`scripts/zip.check.mjs`, `scripts/presets.check.mjs`).
Changed: `components/Editor.tsx` (wire the three menus, autosave effect), `README.md`.

## Delivery

One PR per phase in the order A to F. A to C are mechanical enough for the dsworker flow; review the zip writer and the IndexedDB code line by line, since they hold the data-loss risk. Each phase must pass `tsc`, `eslint`, its self-check and `npm run build`.

## Risks and open questions

- **Zip correctness** is the main bug risk (CRC-32 and offsets). The self-check should build a zip and verify it with an independent parser or `unzip -t` in the check script.
- **Memory:** a 4K split is about 6 layers of 5 MB or more each; autosave must not hold duplicate copies in state.
- **Open:** should the zip keep original layer names or sanitize them (slashes, duplicates)? Default: sanitize and add the index prefix.
- **Open:** is PSD worth a dependency (`ag-psd`) as a later phase G? Ask designers first; Figma users may prefer SVG or PNG plus manifest.
