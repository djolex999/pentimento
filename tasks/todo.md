# Todo

## Now

- [ ] Merge the phase F PR (`feat/upscale`), then one real Google call per new op (cutout, depth, normals, upscale) to confirm the shape; check whether upscale keeps the alpha of a cut-out layer.

## Next

- [ ] Same Edit on Google (needs Gemini key inline from the user), on a camera photo, and the relight, shadows and change-text presets on a real photo.
- [ ] Phase E leftover: instance segmentation and decoding maps into metres or vectors.
- [ ] Spec for extracting a `core` package and a TypeScript MCP server (tools take file paths, progress for slow jobs, `PENTIMENTO_MAX_USD` spend cap).
- [ ] Browser test of a real 5-layer split project (costs credits), two tabs on one project, Firefox and Safari storage; resize-failure fallback and reference removal in the Edit flow.
- [ ] Verify Create SVG end to end (active Download SVG state) in the browser; only mocked PNG so far.
- [ ] Check the V/B shortcuts and drag-and-drop upload in the browser.
- [ ] Check app/icon.png versus app/favicon.ico: which one the browser actually shows.
- [ ] Add one line to AGENTS.md or CLAUDE.md: "UI work: read DESIGN.md first" (needs the user's yes).
- [ ] README note that `tsc --noEmit` fails on a fresh clone until a first `next build` (Next generates `LayoutProps`).
- [ ] Rotate the Gemini, DeepSeek and Kie keys that were pasted into a chat.

## Done

- [x] Phase F built and mock-tested on `feat/upscale`: Upscale 2K or 4K for the selected or all visible layers, cost shown first, originals hidden. Wide ratios were already in `lib/aspect.ts`.
- [x] Phase E built and mock-tested on `feat/cutout-maps`: Cut out (one transparent layer per named object), Depth map, Normals map; Google only; stretch notes; selection stays on the source layer for maps.
- [x] Phase D merged (PR #10) and wrap test run on Kie 2026-12-09 (generated crumpled bag, logo as Image 2, about $0.04): wrap follows the folds, rest unchanged; outline slightly detached.
- [x] Phase D contents: `edit` op for Google and Kie, `lib/aspect.ts`, resize to layer size, reference images, Edit button, 4 presets, drift and stretch notes.
- [x] Cleanup: merged local and remote branches deleted, `.playwright-mcp/` ignored (PR #9).
- [x] Phase C: saved projects (PR #8), reviewed twice and browser-tested.
- [x] PR #7: Mermaid diagrams for "How it works".
- [x] Phases A and B of `docs/specs/designer-workflow.md`: Export menu (PR #5) and Presets (PR #6).
- [x] Kie.ai backend for transparent and split (PR #3); image check, split check, usage and cost display (PR #2); README screenshots (PR #4).
- [x] Repo made public (MIT) after a history scan for keys and personal data; GitHub About text and topics set.
