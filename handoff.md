# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). `main` (4cd7f6a, PR #25) has the editor phases A to F and the MCP server in `mcp/` with 16 tools (7 paid model tools, `pentimento_estimate`, `pentimento_svg` never run live, 7 free local image tools). On 2026-12-22 a full audit found ways to lose paid results or saved work; PRs #24 and #25 fixed all of those, and only small leftovers remain in `tasks/todo.md`. Behaviour worth remembering: paid Google requests use `maxRetries: 0`; `Nb3Error.maybeBilled` decides whether a failed MCP call counts against the cap; `updatedAt` is a project's version and a conflicting save continues in a copy; `npm run dev` and `npm start` bind to localhost only. `npm run check` runs everything and GitHub Actions runs the same on PRs.

## In flight

- No code in flight, only `main` exists. `handoff.md` and `tasks/todo.md` from this sync are uncommitted.
- Never verified: live Google or Kie calls after PR #24 (the user postponed it), the new warning bar in the editor for a partial Kie result, a real MCP client, Create SVG live, Windows paths, Firefox and Safari, 4K and parallel live runs, costs against the billing pages.

## Blockers

- The user must rotate the Gemini, DeepSeek and Kie keys that were pasted into chats. Keys are only ever passed inline for one process, never written to disk.
- PSD export (phase G) needs the `ag-psd` package: ask first. The AGENTS.md "read DESIGN.md first" line also needs the user's yes.

## Next session: start here

0. Ask the user to run one live check: `npm run dev`, open http://localhost:3000, 1K, "Make transparent" (about $0.02 on Kie, $0.04 on Google).
1. Test the MCP server from a real client: `npm run build --prefix mcp`, then `claude mcp add pentimento -- node /Users/djmarkovic999/projects/pentimento/mcp/dist/mcp/src/server.js` from a project folder, call `pentimento_image_info` and `pentimento_resize` on a real file, then one cheap paid call with `PENTIMENTO_MAX_USD=0.2` (key inline from the user).
2. Then the small audit leftovers in `tasks/todo.md` as one PR.
3. Worker flow if delegating: spec in the scratchpad, `env -i HOME="$HOME" PATH="$PATH" TERM=xterm zsh -ic 'cd <repo> && dsworker "$(cat <spec>)" <branch> high'` in the background; gate in `~/projects/.worktrees/<branch>` (`cp -cR` node_modules and mcp/node_modules; `npm run check`); read the diff, test claims with node scripts; one approved outward step at a time. Root type-stripping checks need Node 22 (`~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`).
