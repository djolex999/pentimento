# Todo

## Now

- [ ] Nothing in flight. Next: test the MCP server from a real client (see handoff).

## Audit 2026-12-22 (ticked = fixed on `fix/keep-paid-results`)

- [x] Kie: one failed status poll or one failed download throws away the whole paid result; no retry, no task id in the error (`lib/kie.ts` pollTask, downloadImage, runKie).
- [x] MCP cap: a failed call settles $0 even if the provider billed it (timeout, no images); 20 failing calls ran under a $0.20 cap (`mcp/src/tools.ts` execute).
- [x] MCP: `pentimento_split` without `prompt` always fails ("op and prompt are required") though the schema and README call it optional.
- [x] API routes accept cross-site `text/plain` POSTs and `next start` listens on all interfaces, so another site or LAN device can reach the paid calls.
- [ ] Two tabs on one project: the older tab deletes the newer tab's layer image and the newer tab can never save again.
- [x] MCP: one unreadable image drops the whole paid batch; error does not mention the cost.
- [ ] No undo: layer delete is immediate and autosaved after 1 s.
- [ ] No CI and no single root check command.
- [ ] Small: drop only works on an empty canvas; B/V shortcuts need focus inside the editor; cutout object names with commas split in two; `layerCount`, `imageSize`, `thinking` not validated in `parseNb3Request`; `.env.example` omits edit for Kie; analyzer cost not in the session total; unused 5.1 MB `public/brand/pentimento-logo.png`.

## Next

- [ ] One real Google call per op (cutout, depth, normals, upscale, edit) with a small cap; check whether upscale keeps the alpha of a cut-out layer. Gemini key must be supplied inline by the user.
- [ ] Phase G PSD export (needs `ag-psd`, ask first), phase E leftover (instance segmentation, decoding maps into metres or vectors).
- [ ] Browser test of a real 5-layer split project, two tabs on one project, Firefox and Safari storage; resize-failure fallback and reference removal in Edit.
- [ ] Verify Create SVG end to end (active Download SVG state) in the browser; only mocked PNG so far.
- [ ] Check the V/B shortcuts and drag-and-drop upload in the browser.
- [ ] Check app/icon.png versus app/favicon.ico: which one the browser actually shows.
- [ ] Add one line to AGENTS.md or CLAUDE.md: "UI work: read DESIGN.md first" (needs the user's yes).
- [ ] Rotate the Gemini, DeepSeek and Kie keys that were pasted into a chat.

## Done

- [x] MCP local image tools (PR #21, 2026-12-15): 7 free tools on sharp 0.35.6 plus `resizeToInput` for edit; 16 tools total. Built by dsworker (T1 to T6), two review hand-fixes (JPEG crop quality, stretch overlay pixel cap), fresh-agent security review with two hardening rounds. README updated (PRs #20 and #22); merged branches deleted.
- [x] MCP estimate and SVG tools plus the README dev note (PR #20).
- [x] MCP follow-ups (PRs #17, #18, #19): handoff update, depth/normals estimate fix, clear missing-key errors and Kie-only docs; merged branches deleted (only `main` remains).
- [x] MCP live smoke test (2026-12-13, ~$0.58 total): transparent, split, edit via Kie; cutout, depth, normals, upscale, mask edit via Google. All worked; upscale keeps alpha. Depth/normals estimate was 3x too low, fixed.
- [x] MCP server (PR #16): `mcp/` package with 7 tools, spend cap with reservations, path and startup guards, README; two security-review rounds fixed. Mock and stdio tested only.
- [x] PRs #13 and #14: new screenshots (real Kie split of a generated photo), 8K dropped from the roadmap; GitHub About text updated.
- [x] Phase F (PR #15): Upscale 2K or 4K for the selected or all visible layers, cost shown first, originals hidden.
- [x] Phase E (PR #11): Cut out, Depth map, Normals map (Google only, mock-tested).
- [x] Phase D (PR #10): Edit with prompt and reference images; Kie wrap test passed (logo followed the folds).
- [x] Phases A to C (PRs #5, #6, #8): Export, Presets, Saved projects; plus Kie backend, image check, split check, cost display, README diagrams, public repo (MIT).
