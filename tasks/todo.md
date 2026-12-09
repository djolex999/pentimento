# Todo

## Now

- [ ] Commit and open a PR for `feat/edit-op` (phase D: Edit with prompt, server and UI, spec). Add the README feature line and file-table rows first.

## Next

- [ ] One real test on a real photo (logo on a crumpled surface) through the app, on Kie (about $0.02) and on Google (about $0.04 at 1K): does the wrap follow the folds, is the rest unchanged. The Gemini key must be supplied inline by the user.
- [ ] Phase E (object segmentation, depth and normals maps) and phase F (upscale, 8K, wide aspect ratios), see the coverage table in `docs/specs/designer-workflow.md`.
- [ ] Kie's docs list 8K; `lib/kie.ts` caps 8K to 4K. Revisit when 8K is added to the editor.
- [ ] Spec for extracting a `core` package and a TypeScript MCP server (tools take file paths, progress for slow jobs, `PENTIMENTO_MAX_USD` spend cap).
- [ ] Browser test of a real 5-layer split project (costs credits), two tabs on one project, Firefox and Safari storage; resize-failure fallback and reference removal in the Edit flow.
- [ ] Verify Create SVG end to end (active Download SVG state) in the browser; only mocked PNG so far.
- [ ] Check the V/B shortcuts and drag-and-drop upload in the browser.
- [ ] Check app/icon.png versus app/favicon.ico: which one the browser actually shows.
- [ ] Add one line to AGENTS.md or CLAUDE.md: "UI work: read DESIGN.md first" (needs the user's yes).
- [ ] README note that `tsc --noEmit` fails on a fresh clone until a first `next build` (Next generates `LayoutProps`).
- [ ] Rotate the Gemini, DeepSeek and Kie keys that were pasted into a chat.

## Done

- [x] Phase D built and browser-tested on `feat/edit-op` (not pushed): `edit` op for Google and Kie, `lib/aspect.ts`, resize to layer size, reference images, Edit button, 4 presets, drift and stretch notes.
- [x] Cleanup: merged local and remote branches deleted, `.playwright-mcp/` ignored (PR #9).
- [x] Phase C: saved projects (PR #8), reviewed twice and browser-tested.
- [x] PR #7: Mermaid diagrams for "How it works".
- [x] Phases A and B of `docs/specs/designer-workflow.md`: Export menu (PR #5) and Presets (PR #6).
- [x] Kie.ai backend for transparent and split (PR #3); image check, split check, usage and cost display (PR #2); README screenshots (PR #4).
- [x] Repo made public (MIT) after a history scan for keys and personal data; GitHub About text and topics set.
