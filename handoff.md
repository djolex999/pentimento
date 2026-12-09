# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). `main` has everything through PR #7: UI, image check and split check, cost display, Kie.ai backend, Export (A), Presets (B), README screenshots and the Mermaid "How it works" diagrams.

Phase C (saved projects) is finished and merged into the local branch `feat/projects` (head 87095b7), NOT pushed and no PR yet: storage layer (`lib/project-model.ts`, `lib/projects-db.ts`, `lib/thumbnail.ts`), hook `lib/use-projects.ts`, `components/ProjectsMenu.tsx`, wiring in `components/Editor.tsx`. Each worker task needed one fix round after my review. Tested in the browser on 2026-12-09 (Playwright, http://localhost:3000, Pentimento's next dev server): autosave, reload restore, rename, duplicate, delete (image removed, last-project key cleared), prune from 22 to 20 projects with the visible notice, a simulated quota error (warning, discard confirm on New project, recovery clears the warning), and a two-layer project where deleting a layer removes its image. Not tested: a real 5-layer split (costs API credits), two tabs, Safari/Firefox.

Known gap: `duplicateProject` does not call `pruneProjects`, so duplicating past 20 leaves more than 20 projects until the next autosave. Small fix in `lib/use-projects.ts` (prune after duplicate, show the notice).

Phase D to F (surface edits, cutouts and depth maps, upscale and 8K) are specced in `docs/specs/designer-workflow.md` (new "Nano Banana 3 coverage" table from Google's docs). Nothing built yet. Before phase D: one real call to confirm the multi-reference-image request shape (Interactions API), and check whether Kie supports it (assume Google only).

## In flight

- Uncommitted on `feat/projects`: README (projects feature, file table row, "Projects live in one browser" note), `docs/specs/designer-workflow.md` (phase D to F and coverage table), this file and `tasks/todo.md`.
- Untracked: `.playwright-mcp/` (browser-tool output incl. screenshots); delete when convenient (needs the user's OK).
- Merged local branches that can be deleted: `feat/analyzer`, `feat/kie`, `feat/export-layers`, `feat/presets`, `docs/screenshots`, `docs/designer-spec`, `docs/how-it-works`.
- Two servers listen on port 3000: Pentimento's `next-server` (IPv6) and an unrelated growthq Vite server (127.0.0.1). Use `http://localhost:3000` in the browser; `[::1]` did not hydrate and `127.0.0.1` is the wrong app.

## Blockers

- (none). Keys the user pasted into chats (Gemini, DeepSeek, Kie) should be rotated.

## Next session: start here

1. Ask the user to commit and open the PR for `feat/projects` (they use their create-pr command). Add the duplicate-prune fix first if wanted (worker round or one small edit).
2. Then phase D: one real Interactions API call with two input images, then write the worker spec (new `edit` op in `lib/nb3.ts` and `app/api/nb3/route.ts`, "Edit with prompt" UI, reference image, presets, drift check via `lib/split-check.ts`).
3. Open items the user raised: a spec for extracting a `core` package plus a TypeScript MCP server (recommended over a Rust rewrite), and a LinkedIn post (final text is in the conversation, not in the repo; opening with the dog-in-grass paws, research framing, "playing around", Photoshop used less and less, no money mentioned).

dsworker lessons: every task so far needed one fix round and the review found a real bug each time. Put API details (headers) and failure-path behaviour (what happens to unsaved work, silent deletions) in the spec explicitly. Run fix rounds from the previous worktree; they land in `.worktrees/.worktrees/<name>`.
