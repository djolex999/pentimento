# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). `main` (7d443e1) has everything through PR #9: UI, image check and split check, cost display, Kie.ai backend, Export (A), Presets (B), Saved projects (C), README screenshots, Mermaid diagrams, `.gitignore` for `.playwright-mcp/`.

Phase D (Edit with prompt) is built and browser-tested on the local branch `feat/edit-op` (head 343ad6b, 4 commits on top of main, NOT pushed, no PR yet):
- Server: new `edit` op in `lib/nb3.ts` (Google body: base image, up to 6 references, text via `editPrompt`), `lib/kie.ts` (uploads base then references in order, only PNG/JPEG, `image_input`, explicit `aspect_ratio`), `lib/nb3-client.ts`, `app/api/nb3/route.ts` (validates image, references max 6, aspect ratio); `lib/aspect.ts` (`nearestAspectRatio`, 14 supported ratios) with `scripts/aspect.check.mjs`; `scripts/kie.check.mjs` extended.
- UI: Edit button in `components/ToolRail.tsx` (disabled in mask mode), `handleEdit` in `components/Editor.tsx` (sends nearest ratio, resizes the result to the layer size with `lib/resize-image.ts`, adds an "Edit N" layer, advisory `checkSplit`, note about stretch and changed areas; falls back to the unresized image if the resize fails; blocks prompts that mention "Image N" without enough references), `components/ReferencePanel.tsx` (PNG/JPEG, 10 MB, max 6, not saved in projects), 4 built-in "Edit" presets in `lib/presets.ts`.
- Uncommitted on `feat/edit-op`: `docs/specs/designer-workflow.md` (phase D rewritten with findings, coverage table for D to F), this file and `tasks/todo.md`.

Browser test (Playwright, mocked `/api/nb3` returning 1248x832 for a 1440x900 layer): request op "edit" with aspectRatio "3:2" and 0 or 1 references; new layer at exactly 1440x900; note "stretched by 6.7%" and "6 areas differ"; cost shown; the "Image 2 without a reference" guard sent no request; both edit layers autosaved into the project. Real Kie call (2026-12-09, 1K, 4 credits, about $0.02, 44 s): two images in, one image out, size came back different (the reason for the aspect handling), the logo looked like a patch, fold-following not proven. NOT tested: the same call on Google (shape from the docs and the mask op), a real crumpled-surface photo, the resize-failure fallback, removing references, two tabs.

Verified in the main checkout on feat/edit-op: `tsc`, `eslint`, all 7 self-checks, and `next build` in the worker worktrees before merging.

## In flight

- Nothing running. dsworker log: `.dsworker-log.md` (git-ignored).
- Two servers listen on port 3000: Pentimento's `next-server` (IPv6) and an unrelated growthq Vite server (127.0.0.1). Use `http://localhost:3000` in the browser.

## Blockers

- (none). Keys the user pasted into chats (Gemini, DeepSeek, Kie) should be rotated; the Kie key was also used inline for one real call.

## Next session: start here

1. Ask the user to commit and open the PR for `feat/edit-op` (they use their create-pr command; mention the unverified items above in the PR body). README still needs an "Edit with prompt" feature line and a file-table row (`lib/aspect.ts`, `lib/resize-image.ts`, `components/ReferencePanel.tsx`).
2. One real test on a real photo through the app (costs about $0.02 on Kie, about $0.04 on Google at 1K): a logo on a crumpled surface, to see whether the wrap follows the folds. The Gemini key is not on disk; the user must supply it inline.
3. Then phase E (object segmentation, depth and normals maps) and F (upscale, 8K, wide ratios) from the coverage table in the spec. Also open: a spec for a `core` package plus a TypeScript MCP server, and the LinkedIn post (final text is in the earlier conversation, not in the repo).

dsworker lessons: every task needed a fix round except the pure-server one; the review keeps finding failure-path bugs (lost paid results, silent deletion, wrong notes). Put failure-path behaviour in the spec explicitly. When the spec names a file, check where the thing really lives (the tool rail is `components/ToolRail.tsx`, not `Editor.tsx`). Run fix rounds from the previous worktree; they land in `.worktrees/.worktrees/<name>`. A one-condition slip is cheaper to fix by hand than another round.
