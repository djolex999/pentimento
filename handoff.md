# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT) and `main` is on Next.js 16.5.3 (PR #27). It has the editor phases A to F and the MCP server in `mcp/` with 16 tools. All findings of the 2026-12-22 audit are fixed (PRs #24, #25, #28). On 2026-12-26 the MCP server was used from Claude Code for the first time: it connected, listed 16 tools, and image_info, resize, trim, composite, split_check, estimate, the missing-key error and the outside-folder refusal were all correct.

Behaviour worth remembering: paid Google requests use `maxRetries: 0`; `Nb3Error.maybeBilled` decides whether a failed MCP call counts against the cap; `updatedAt` is a project's version and a conflicting save continues in a copy; cutout takes exact names in `objects`; `npm run dev` and `npm start` bind to localhost only; the image check price is known only for the models listed in `lib/cost.ts`.

## In flight

- Branch `fix/mcp-size-display`: KB instead of "0.0 MB" in `pentimento_image_info`, plus these notes. Needs a PR and merge if it is not on `main` yet.
- Never verified: live Google or Kie calls after PR #24, a live image check, a paid call from a real MCP client, Claude Desktop, Create SVG live, Windows paths, Firefox and Safari, 4K and parallel live runs, costs against the billing pages.

## Blockers

- The user must rotate the Gemini, DeepSeek and Kie keys that were pasted into chats. Keys are only ever passed inline for one process, never written to disk.
- The user must restart the old dev server on port 3000 (`lsof -nP -iTCP:3000 -sTCP:LISTEN` shows it; it runs 16.5.1 and is open to the network).
- PSD export (phase G) needs the `ag-psd` package, deleting `public/brand/pentimento-logo.png` and the AGENTS.md "read DESIGN.md first" line need the user's yes.

## Next session: start here

0. Ask the user to run one live check: `npm run dev`, open http://localhost:3000, 1K, "Make transparent" (about $0.02 on Kie, $0.04 on Google), then "Analyze image".
1. Then update `@google/genai` on its own branch; the checks must still prove that a failed paid request is sent once.
2. Checks need Node 22: `nvm use 22`, then `npm run check`. Node 26 fails three root checks. To test an MCP client without touching the user's settings: `claude -p ... --mcp-config <file> --strict-mcp-config --tools "" --allowedTools mcp__pentimento` from a temporary folder.
3. Worker flow if delegating: spec in the scratchpad, `env -i HOME="$HOME" PATH="$PATH" TERM=xterm zsh -ic 'cd <repo> && dsworker "$(cat <spec>)" <branch> high'` in the background; gate in `~/projects/.worktrees/<branch>` (`cp -cR` node_modules and mcp/node_modules; `npm run check`); read the diff, test claims with node scripts; one approved outward step at a time. Root type-stripping checks need Node 22 (`~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`).
