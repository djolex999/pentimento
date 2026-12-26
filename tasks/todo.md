# Todo

## Now

- [ ] Nothing in flight. Next: one live 1K "Make transparent" and one "Analyze image" (no live call since PR #24).

## Next

- [ ] Restart the dev server on port 3000: the one from 2026-12-22 still runs Next.js 16.5.1 on all interfaces (user).
- [ ] Rotate the Gemini, DeepSeek and Kie keys that were pasted into a chat (user).
- [ ] Delete the unused 5.1 MB `public/brand/pentimento-logo.png` (needs the user's yes).
- [ ] `gemini-3.5-flash` (image check default) is routed by Google to `gemini-3.6-flash`; consider naming the new model directly.
- [ ] One real Google call per op (cutout, depth, normals, upscale, edit) with a small cap; check whether upscale keeps the alpha of a cut-out layer. Gemini key must be supplied inline by the user.
- [ ] Update `@google/genai` (3.8.0 to 3.12) after the live check, and re-measure its retries: `scripts/kie.check.mjs` must still see one request per call.
- [ ] MCP from a real client: a paid call with a small cap, Claude Desktop.
- [ ] Phase G PSD export (needs `ag-psd`, ask first), phase E leftover (instance segmentation, decoding maps into metres or vectors).
- [ ] Browser test of a real 5-layer split project, Firefox and Safari storage; resize-failure fallback and reference removal in Edit.
- [ ] Verify Create SVG end to end (active Download SVG state) in the browser; only mocked PNG so far.
- [ ] Check app/icon.png versus app/favicon.ico: which one the browser actually shows.
- [ ] Add one line to AGENTS.md or CLAUDE.md: "UI work: read DESIGN.md first" (needs the user's yes).

## Done

- [x] MCP server tested from Claude Code (2026-12-26): 16 tools listed, 8 calls correct, no keys, no spend; small files now show KB in `image_info`.
- [x] Next.js 16.5.3 (PR #27): five high security advisories fixed upstream.
- [x] Small audit leftovers (PR #28): drop anywhere, commas in cutout names, parameter validation, `.env.example`, image check cost in the session total.
- [x] Audit 2026-12-22, all findings that lost money or work fixed. PR #24: Kie retries and partial results, Google requests sent once, failed calls counted against the MCP cap, split without a prompt, API route guard, localhost binding. PR #25: two-tab copies, undo for layer delete, `npm run check` and CI (first GitHub run passed).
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
