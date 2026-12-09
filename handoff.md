# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). `main` has everything through PR #8: UI, image check and split check, cost display, Kie.ai backend, Export (A), Presets (B), Saved projects (C), README screenshots and the Mermaid "How it works" diagrams. All merged PR branches are deleted locally and on GitHub.

Phase C (saved projects, PR #8): IndexedDB storage (`lib/project-model.ts`, `lib/projects-db.ts`, `lib/thumbnail.ts`), autosave hook `lib/use-projects.ts`, `components/ProjectsMenu.tsx`, wiring in `components/Editor.tsx`. Each worker task needed one fix round after review. Browser-tested on 2026-12-09 (autosave, reload restore, rename, duplicate, delete with image removal, prune to 20 with notice incl. after duplicate, simulated quota error with warning and discard confirm, layer delete removing its image). Not tested: a real 5-layer split (costs credits), two tabs, Firefox/Safari.

Phase D to F (surface edits, cutouts and depth maps, upscale and 8K) are specced in `docs/specs/designer-workflow.md` (includes a "Nano Banana 3 coverage" table from Google's docs). Nothing built yet. Before phase D: one real call to confirm the multi-reference-image request shape (Interactions API, up to 14 reference images per the docs), and check whether Kie supports it (assume Google only).

## In flight

- This cleanup branch `chore/cleanup-handoff` (`.gitignore` entry for `.playwright-mcp/`, handoff and todo refresh), PR pending.
- Two servers listen on port 3000: Pentimento's `next-server` (IPv6) and an unrelated growthq Vite server (127.0.0.1). Use `http://localhost:3000` in the browser; `[::1]` did not hydrate and `127.0.0.1` is the wrong app.

## Blockers

- (none). Keys the user pasted into chats (Gemini, DeepSeek, Kie) should be rotated.

## Next session: start here

1. Phase D: one real Interactions API call with two input images, then write the worker spec (new `edit` op in `lib/nb3.ts` and `app/api/nb3/route.ts`, "Edit with prompt" UI, reference image, presets, drift check via `lib/split-check.ts`). Test on one 1K image first; each call costs credits.
2. Open items the user raised: a spec for extracting a `core` package plus a TypeScript MCP server (recommended over a Rust rewrite), and a LinkedIn post (final text is in the earlier conversation, not in the repo; opens with the dog-in-grass paws, research framing, "playing around", Photoshop used less and less, no money mentioned).

dsworker lessons: every task so far needed one fix round and the review found a real bug each time. Put API details (headers) and failure-path behaviour (what happens to unsaved work, silent deletions) in the spec explicitly. Run fix rounds from the previous worktree; they land in `.worktrees/.worktrees/<name>`. For tiny fixes (a few lines) editing directly was cheaper than a round.
