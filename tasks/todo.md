# Todo

## Now

- [ ] Commit and open a PR for `feat/projects` (phase C: saved projects, README, designer-workflow spec with phases D to F). Merge, then delete the merged local branches.

## Next

- [ ] `duplicateProject` does not prune: duplicating past 20 projects leaves more than 20 until the next autosave. Call `pruneProjects` after a duplicate and show the notice.
- [ ] Phase D (surface edits): one real call with two input images to confirm the Interactions API shape, check Kie support, then the worker spec for the `edit` op, "Edit with prompt" UI, reference image, presets and the drift check.
- [ ] Phase E (object segmentation, depth and normals maps) and phase F (upscale, 8K, wide aspect ratios), see the coverage table in `docs/specs/designer-workflow.md`.
- [ ] Spec for extracting a `core` package and a TypeScript MCP server (tools take file paths, progress for slow jobs, `PENTIMENTO_MAX_USD` spend cap).
- [ ] Browser test of a real 5-layer split project (costs credits), two tabs on one project, Firefox and Safari storage.
- [ ] Verify Create SVG end to end (active Download SVG state) in the browser; only mocked PNG so far.
- [ ] Check the V/B shortcuts and drag-and-drop upload in the browser.
- [ ] Check app/icon.png versus app/favicon.ico: which one the browser actually shows.
- [ ] Add one line to AGENTS.md or CLAUDE.md: "UI work: read DESIGN.md first" (needs the user's yes).
- [ ] README note that `tsc --noEmit` fails on a fresh clone until a first `next build` (Next generates `LayoutProps`).
- [ ] Delete the untracked `.playwright-mcp/` folder (needs the user's yes).
- [ ] Rotate the Gemini, DeepSeek and Kie keys that were pasted into a chat.

## Done

- [x] Phase C: saved projects (IndexedDB storage layer, autosave hook, Projects menu, Editor wiring), reviewed twice and browser-tested; on `feat/projects`, not pushed.
- [x] PR #7: Mermaid diagrams for "How it works" (merged).
- [x] Phases A and B of `docs/specs/designer-workflow.md`: Export menu (PR #5) and Presets (PR #6).
- [x] Kie.ai backend for transparent and split (PR #3); image check, split check, usage and cost display (PR #2); README screenshots (PR #4).
- [x] Repo made public (MIT) after a history scan for keys and personal data; GitHub About text and topics set.
- [x] Fixed DESIGN.md drift in PR #1; redesign as a dark app shell; rebrand to Pentimento.
