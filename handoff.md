# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT) and `main` (14b435d plus the README PR #22, tip 438325b) has everything: the editor phases A to F and the MCP server in `mcp/` with 16 tools. That is 7 paid model tools, `pentimento_estimate` and `pentimento_svg` (experimental, never run live), and seven free local image tools on sharp 0.35.6 (`pentimento_image_info`, `resize`, `crop`, `trim`, `composite`, `contact_sheet`, `split_check`) plus opt-in `resizeToInput` on `pentimento_edit`. The local tools were built by dsworker from `docs/specs/image-tools.md` (T1 to T6), reviewed by me with two hand fixes, security-reviewed by a fresh agent (no HIGH; two hardening rounds merged). All PRs through #22 are merged, branches deleted, only `main` exists.

On 2026-12-22 an audit found ways to lose paid results or data (list in `tasks/todo.md`). PR #24 (merged) fixed the provider and MCP ones. Branch `feat/safe-projects-undo-ci` fixes the rest that lose data: a project changed in two tabs is kept as two projects (`updatedAt` is the version, checked in the save transaction in `lib/projects-db.ts`; `lib/use-projects.ts` saves a copy on `ProjectConflictError`), layer delete has Undo and Cmd/Ctrl+Z, and `npm run check` runs everything locally and in `.github/workflows/check.yml`.

## In flight

- `feat/safe-projects-undo-ci`: committed locally, needs the user's yes to push and open the PR. The workflow has never run on GitHub; check its first run.
- The merged branch `fix/keep-paid-results` still exists locally and on GitHub (the user interrupted the cleanup).
- Never verified: live provider calls after PR #24 (the user postponed it: one 1K "Make transparent"), a real MCP client, Windows paths, Firefox and Safari.

## Blockers

- The Kie key and a Gemini key were pasted into chats on 2026-12-13/14; the user must rotate both. Keys are only ever passed inline for one process, never written to disk.
- PSD export (phase G) needs the `ag-psd` package: ask the user first. The AGENTS.md "read DESIGN.md first" line also needs the user's yes.

## Next session: start here

0. Push and merge `feat/safe-projects-undo-ci` once the user says so, then the "Small" audit items.
1. Test the server from a real client: `npm run build --prefix mcp`, then `claude mcp add pentimento -- node /Users/djmarkovic999/projects/pentimento/mcp/dist/mcp/src/server.js` from a project folder, call `pentimento_image_info` and `pentimento_resize` on a real file, then one cheap paid call with `PENTIMENTO_MAX_USD=0.2` (key inline from the user).
2. Pick next work from `tasks/todo.md` (PSD export, browser tests, favicon check).
3. Worker flow if delegating: spec in the scratchpad, `env -i HOME="$HOME" PATH="$PATH" TERM=xterm zsh -ic 'cd <repo> && dsworker "$(cat <spec>)" <branch> high'` in the background; gate in `~/projects/.worktrees/<branch>` (`cp -cR` node_modules and mcp/node_modules; `npm run check --prefix mcp`, `npx tsc --noEmit`, `npx eslint .`, `npm run build`); read the diff, test claims with node scripts; one approved outward step at a time. Root type-stripping checks need Node 22 (`~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`).
