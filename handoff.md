# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT) and `main` (14b435d plus the README PR #22, tip 438325b) has everything: the editor phases A to F and the MCP server in `mcp/` with 16 tools. That is 7 paid model tools, `pentimento_estimate` and `pentimento_svg` (experimental, never run live), and seven free local image tools on sharp 0.35.6 (`pentimento_image_info`, `resize`, `crop`, `trim`, `composite`, `contact_sheet`, `split_check`) plus opt-in `resizeToInput` on `pentimento_edit`. The local tools were built by dsworker from `docs/specs/image-tools.md` (T1 to T6), reviewed by me with two hand fixes, security-reviewed by a fresh agent (no HIGH; two hardening rounds merged). All PRs through #22 are merged, branches deleted, only `main` exists.

On 2026-12-22 a full read-only analysis of the app (Opus 5.6) confirmed the problems listed under "Audit 2026-12-22" in `tasks/todo.md`. The user chose points 1, 2, 4, 5 and 6; see In flight.

## In flight

Branch `fix/keep-paid-results` (local, committed, not pushed; user approved audit points 1, 2, 4, 5, 6 on 2026-12-22 with "Da, popravi"; the user writes Serbian). Source is written, tsc and eslint pass. Done in code:
- `lib/kie.ts`: status polling tolerates up to 4 failures in a row, downloads tried 3 times, partial results kept with `warning` (failed links), task id in errors, `createTask` never retried.
- `lib/nb3.ts`: `Nb3Error.maybeBilled`, `Nb3Result.warning`, `maxRetries: 0` on interactions.create. EXTRA FINDING, must be reported to the user: the Google SDK resent a paid request up to 5 times after a timeout or 5xx/429 (measured with a fake server).
- `mcp/src/tools.ts`: failed calls count the estimate unless `Nb3Error` with `maybeBilled` false; one bad image is skipped, not the batch; write failures report cost and files already written; default split prompt. `mcp/src/runner.ts` missing-key errors are now Nb3Error (count $0).
- `lib/api-guard.ts` used by both routes: 403 on foreign Sec-Fetch-Site, 415 unless application/json.
- `lib/nb3-client.ts` + `components/Editor.tsx`: show `warning` in the error bar.

All checks, tsc, eslint and build pass; routes tested over HTTP with empty keys. `npm run dev` and `npm start` now bind to localhost (127.0.0.1 and LAN do not answer). Committed locally. LEFT: ask the user, then push and open the PR.

- Never verified: a real MCP client, Windows paths, live provider calls after these changes.

## Blockers

- The Kie key and a Gemini key were pasted into chats on 2026-12-13/14; the user must rotate both. Keys are only ever passed inline for one process, never written to disk.
- PSD export (phase G) needs the `ag-psd` package: ask the user first. The AGENTS.md "read DESIGN.md first" line also needs the user's yes.

## Next session: start here

0. Push `fix/keep-paid-results` and open its PR once the user says so. After that, propose a second PR: two-tab saves, undo for layer delete, CI.
1. Test the server from a real client: `npm run build --prefix mcp`, then `claude mcp add pentimento -- node /Users/djmarkovic999/projects/pentimento/mcp/dist/mcp/src/server.js` from a project folder, call `pentimento_image_info` and `pentimento_resize` on a real file, then one cheap paid call with `PENTIMENTO_MAX_USD=0.2` (key inline from the user).
2. Pick next work from `tasks/todo.md` (PSD export, browser tests, favicon check).
3. Worker flow if delegating: spec in the scratchpad, `env -i HOME="$HOME" PATH="$PATH" TERM=xterm zsh -ic 'cd <repo> && dsworker "$(cat <spec>)" <branch> high'` in the background; gate in `~/projects/.worktrees/<branch>` (`cp -cR` node_modules and mcp/node_modules; `npm run check --prefix mcp`, `npx tsc --noEmit`, `npx eslint .`, `npm run build`); read the diff, test claims with node scripts; one approved outward step at a time. Root type-stripping checks need Node 22 (`~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`).
