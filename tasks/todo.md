# Todo

## Now

- [ ] MCP: test from a real client (Claude Desktop or `claude mcp add`) from a home-folder working directory with `PENTIMENTO_ALLOWED_DIRS`; 4K and parallel-call runs against the live API; compare shown costs with the billing pages.

## Next

- [ ] One real Google call per op (cutout, depth, normals, upscale, edit) with a small cap; check whether upscale keeps the alpha of a cut-out layer. Gemini key must be supplied inline by the user.
- [ ] Phase G PSD export, Create SVG tool for MCP, phase E leftover (instance segmentation, decoding maps into metres or vectors).
- [ ] Browser test of a real 5-layer split project, two tabs on one project, Firefox and Safari storage; resize-failure fallback and reference removal in Edit.
- [ ] Verify Create SVG end to end (active Download SVG state) in the browser; only mocked PNG so far.
- [ ] Check the V/B shortcuts and drag-and-drop upload in the browser.
- [ ] Check app/icon.png versus app/favicon.ico: which one the browser actually shows.
- [ ] Add one line to AGENTS.md or CLAUDE.md: "UI work: read DESIGN.md first" (needs the user's yes).
- [ ] README note that `tsc --noEmit` fails on a fresh clone until a first `next build` (Next generates `LayoutProps`), and that the type-stripping checks need Node 22.
- [ ] Rotate the Gemini, DeepSeek and Kie keys that were pasted into a chat.

## Done

- [x] MCP live smoke test (2026-12-13, ~$0.58 total): transparent, split, edit via Kie; cutout, depth, normals, upscale, mask edit via Google. All worked; upscale keeps alpha. Depth/normals estimate was 3x too low, fixed.
- [x] MCP server (PR #16): `mcp/` package with 7 tools, spend cap with reservations, path and startup guards, README; two security-review rounds fixed. Mock and stdio tested only.
- [x] PRs #13 and #14: new screenshots (real Kie split of a generated photo), 8K dropped from the roadmap; GitHub About text updated.
- [x] Phase F (PR #15): Upscale 2K or 4K for the selected or all visible layers, cost shown first, originals hidden.
- [x] Phase E (PR #11): Cut out, Depth map, Normals map (Google only, mock-tested).
- [x] Phase D (PR #10): Edit with prompt and reference images; Kie wrap test passed (logo followed the folds).
- [x] Phases A to C (PRs #5, #6, #8): Export, Presets, Saved projects; plus Kie backend, image check, split check, cost display, README diagrams, public repo (MIT).
