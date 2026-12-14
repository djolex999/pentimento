# Local image tools for the MCP server

Status: plan, nothing built. Written 2026-12-15 (planned by an Opus planning agent, facts spot-checked by the lead). Builds on `docs/specs/mcp-server.md`.

## Goal

Seven local tools (no model call, free, deterministic) and an opt-in `resizeToInput` on `pentimento_edit`, so an agent can inspect, resize, crop, trim, composite and check images without leaving the server. Server goes from 9 to 16 tools.

## Library: sharp 0.35.6 (exact pin, mcp/ only)

- Apache-2.0. Prebuilt libvips binaries (`@img/sharp-libvips-*`) are LGPL-3.0-or-later: fine for an MIT repo using them unmodified; say so in `mcp/README.md`.
- Needs Node 20.9+ (raise the README's "Node 20+"). Prebuilt for macOS arm64/x64 and Linux x64/arm64 (glibc 2.28+, musl 1.2.5+); installed as optional dependencies, so optional dependencies must stay on. About 1 MB plus about 18 MB libvips per platform.
- 0.35.6 contains the fixes for the libvips, librsvg, libheif and libwebp advisories. Already in the repo root `node_modules` through Next (0.35.6), so pinning the same version keeps one set of types.
- Rejected: pngjs + jpeg-js (decode/encode only; resize, composite, trim and JPEG encode would be hand-written; slow at 4K; jpeg-js had an infinite-loop CVE in 2022).
- Install (needs the user's approval): `npm install --prefix mcp --save-exact sharp@0.35.6`.

## Tools (all take optional `outputDir` when they write)

Write replies: `Wrote N file(s):` then `<path> (WxH, N KB)`, tool-specific lines, then `cost $0 (local, no model call)`. Local tools never touch the budget or the runner.

- `pentimento_image_info` `{paths: 1..24}` read-only. One line per file: `<path>: png 1024x768, alpha yes, 1.2 MB`.
- `pentimento_resize` `{path, width? 1..12000, height? 1..12000, fit: inside|fill|cover|contain (default inside), format?: png|jpeg, quality 1..100 (90), background #RRGGBB (#ffffff, used only when flattening alpha to JPEG)}`. Line: `From 2048x1536 png, fit inside.`
- `pentimento_crop` `{path, left>=0, top>=0, width>=1, height>=1}`. Keeps format. Out-of-bounds box is an error (`Crop box 0,0 2000x100 is outside the 1024x768 image`).
- `pentimento_trim` `{path, alphaThreshold 0..254 (0), padding 0..512 (0)}` writes PNG. Finds the bounding box by scanning raw alpha itself (not sharp `trim()`, which also trims by colour). Line: `Trimmed 2048x2048 -> 812x640, offset left 300 top 410`. Errors: no alpha channel; fully transparent.
- `pentimento_composite` `{layers: 1..16 of {path, left (0), top (0), opacity 0..1 (1), visible (true)}, width?, height?, fit: stretch|none (stretch)}` bottom layer first; canvas defaults to the first layer's size. `stretch` matches `lib/flatten.ts` (every layer stretched to the canvas; a non-zero offset is an error). `none` places layers at own size and offset, clipped to the canvas. Opacity via a `create` overlay with `blend: 'dest-in'` (sharp composite has no opacity option); layers are cut to the visible area first. Writes PNG. Line: `3 of 4 layers composited (layer 2 hidden).`
- `pentimento_contact_sheet` `{paths 1..24, columns? 1..8 (ceil(sqrt n)), cell 64..1024 (256), gap 0..64 (8), background: white|black|transparent (white)}` PNG, images fitted inside cells, no text labels (text needs the SVG renderer, which stays blocked). Lines `cell 1: <path>`.
- `pentimento_split_check` `{sourcePath, layerPaths 1..16}` read-only, writes nothing. Mirrors `lib/split-check.ts`: longest side 256, 8x8 grid, layers stretched with fill onto transparent black, then `compareGrids` and `summarizeDiff` from `lib/grid-diff.ts`, 2% aspect check on the first layer. Reply: `Split check: close (mean difference 2.3 of 255).`, up to 6 `Differs most at x 25% y 50% ...` lines, and `Shape mismatch: source 1000x750, layers 1024x1024.`
- `pentimento_edit` gets `resizeToInput: boolean (default false)`. When true the first result is resized (fit fill) to the input size and written as PNG; stretch is computed as in `components/Editor.tsx` (returned ratio against input ratio). Line `Resized to 1000x750 (stretched by 3.1%).` (percentage only above 2%). If the resize fails, write the unresized result plus a note: the call is already paid, the result must never be lost.

Annotations: writing tools `readOnlyHint false, destructiveHint false, idempotentHint false, openWorldHint false`; `image_info` and `split_check` read-only and idempotent. `pentimento_estimate` is unchanged; local tools are not added to its list.

## Modules

- `mcp/src/image-ops.ts`: pure bytes-to-bytes functions (`info`, `resize`, `crop`, `trimAlpha`, `composite`, `contactSheet`, `splitCheckPixels`), no paths, no file I/O, sharp loaded lazily with `await import("sharp")` (package compiles to CommonJS) so a missing binary breaks only the local tools. Exports `IMAGE_LIMITS`, overridable for checks.
- `mcp/src/local-tools.ts`: `createLocalTools({guard, defaultOutDir}): ToolDefinition[]`; imports `defineTool`, `textResult`, `errorResult`, `stemOf` and types from `tools.ts` (add `export` only).
- `server.ts` registers `[...createTools(deps), ...createLocalTools(deps)]`. `mcp/tsconfig.json` includes `../lib/grid-diff.ts` (no imports, compiles as is).

## Security

- Inputs: always `guard.assertInputFile` (extension, realpath, allowed folders, 20 MB), then `imageSize()` must confirm real PNG or JPEG magic bytes. sharp only ever receives that Buffer, never a path.
- At load: `sharp.block({operation: ['VipsForeignLoad']})`, then `sharp.unblock({operation: ['VipsForeignLoadPngBuffer', 'VipsForeignLoadJpegBuffer']})` (keeps SVG, GIF, TIFF, HEIF, WebP out); `sharp.cache(false)`.
- Decode: `limitInputPixels: 40_000_000`, `failOn: 'warning'`, `animated: false`.
- Output: each canvas at most 40 MP and 12000 px per side, checked before allocation (composite, sheet, resize). Consider 64 MP total across all layers of one composite (16 layers at 40 MP is about 2.5 GB raw).
- Never `keepMetadata`/`withMetadata`: EXIF, GPS, XMP, ICC stripped, sRGB output. EXIF orientation is NOT applied, consistent with `imageSize()` and the paid tools.
- Outputs only via `guard.resolveOutputDir` and `guard.writeOutputFile` (`wx`, never overwrite); op names `resize`, `crop`, `trim`, `composite`, `sheet`, `edit`.

## Tasks (each gate: `npm run check --prefix mcp`, `npx tsc --noEmit`, `npx eslint .`, `npm run build`)

- T0 (user): approve the install.
- T1 core ops: `mcp/src/image-ops.ts`, new `mcp/scripts/image-ops.check.mjs`, `mcp/package.json` (add check). Loader, block list, limits, `info`, `resize`, `crop`, `trimAlpha`. Checks: real fixtures made with sharp `create`; every fit option; JPEG output has no alpha; crop out of bounds throws; trim exact box and offsets, fully transparent throws; EXIF block gone from output; hand-made PNG header claiming 100000x100000 rejected by the pixel limit; SVG text and GIF bytes rejected. Risk: block/unblock operation names wrong and every decode fails.
- T2 composite and contact sheet in `image-ops.ts` plus checks: pixel values at known offsets; opacity 0.5 gives about half alpha; layer past the edge clipped; hidden layer skipped; over-limit canvas throws; sheet size equals cols*cell + gaps. Risk: `dest-in` overlay behaves differently than expected, and works with `VipsForeignLoad` blocked.
- T3 split check: `mcp/tsconfig.json`, `image-ops.ts`, checks: identical gives `close`; changed quadrant gives a region there; aspect mismatch flagged; result equals a direct `compareGrids` call on the same buffers. Risk: transparent pixels come back with non-zero RGB.
- T4 local tools: `mcp/src/local-tools.ts`, `mcp/src/tools.ts` (exports only), `mcp/src/server.ts`, `mcp/scripts/roundtrip.check.mjs` (asserts 9 tools at lines 82 and 255 and annotations by "is it the estimate tool": change to 16 tools and a per-name annotation map), new `mcp/scripts/local-tools.check.mjs`, `mcp/package.json`. Checks: output text per tool; input outside allowed folders refused; `outputDir` outside refused; existing output not overwritten (`-2`); `budget.spent()` stays 0; runner calls stay 0.
- T5 `resizeToInput`: `mcp/src/tools.ts` (`execute` gets `resizeTo`), `mcp/scripts/tools.check.mjs`. Checks: stub returns a real 1024x1024 PNG for a 1000x750 input, file written at 1000x750 with the stretch line; default false leaves output byte-identical; an undecodable stub result still writes the original plus the note. Risk: existing fixtures are header-only fake PNGs sharp cannot decode, so new cases need real images.
- T6 docs: `mcp/README.md` (replace "Every call is a paid provider call" and "Not included: the image and split checks"; LGPL note; Node 20.9), `docs/specs/mcp-server.md`, `handoff.md`; then a security review (handoff lesson).

## Risks and unverified

- npm bug #4828: a lockfile written on macOS can break `npm ci` on Linux. Root `tsc` and `next build` type-check `mcp/src` (root include `**/*.ts`), so sharp types must resolve from both roots (pinning 0.35.6 does that).
- Split-check numbers will be close to the web app's, not identical (lanczos3 against browser smoothing).
- Not verified: `create` overlay with loaders blocked (T2 proves it); real Linux install size.
- The spec in `docs/specs/mcp-server.md` says `"type": "module"` but the package compiles to CommonJS. The web project model has no offsets or opacity, so composite `none` mode and opacity are new behaviour.

## Decisions needed from the user

1. Install sharp 0.35.6 in `mcp/` (LGPL libvips binaries).
2. Limits: 40 MP per image, 12000 px per side.
3. EXIF orientation: not applied (recommended) or applied.
4. Composite: offsets and opacity (`none` mode) or only the stretch mode of the web app.
5. `pentimento_image_info`: add (recommended). `resizeToInput` default: false (recommended) or true.
