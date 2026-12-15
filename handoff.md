# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). `origin/main` has every specced phase plus the MCP server in `mcp/` (7 model tools, `pentimento_estimate`, `pentimento_svg` experimental and never run live; PR #20 merged 2026-12-15). Branch `feat/image-tools` adds seven LOCAL image tools (`pentimento_image_info`, `resize`, `crop`, `trim`, `composite`, `contact_sheet`, `split_check`, all $0, built on sharp 0.35.6 pinned in `mcp/` only) and opt-in `resizeToInput` on `pentimento_edit`: server now has 16 tools. Spec: `docs/specs/image-tools.md`. Built by dsworker in tasks T1 to T6 plus two security rounds after an Opus-planned design and a fresh-agent security review (no HIGH findings; fixed: 2-job concurrency limit, path existence oracle, handle-based read with re-realpath, no hidden-folder outputDir, edit pre-check before paying, 120 MB combined input cap, zod maxes). The PR for the branch is the next step.

## In flight

- PR for `feat/image-tools` (open or about to be); needs the user's merge say-so.
- Not verified: nothing has run through a real MCP client (Claude Desktop or `claude mcp add`); Windows paths; the Next.js upscale route's own sharp use; the review agent's scripts were not re-run after the fixes.
- Local `main` still has 4 pre-squash commits (same tree as origin/main); sync it after the PR merges.
- Worker flow: spec in `/private/tmp/claude-501/s/469399220743/scratchpad/specNN.txt`, run `env -i HOME="$HOME" PATH="$PATH" TERM=xterm zsh -ic 'cd <repo> && dsworker "$(cat <spec>)" <branch> high'` in background from the base branch; gate in `~/projects/.worktrees/<branch>` (`cp -cR` node_modules and mcp/node_modules; `npm run check --prefix mcp`, `npx tsc --noEmit`, `npx eslint .`, `npm run build`), read the diff, test claims with node scripts, `git merge --ff-only`, remove worktree, log a row in `.dsworker-log.md`. macOS `sed -i` needs a suffix; zsh does not word-split variables. Type-stripping root checks need Node 22 (`~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`).

## Blockers

- The Kie key and a Gemini key were pasted into chats on 2026-12-13/14; the user must rotate both. Keys are never written to disk; pass inline for one process.
- Anything needing a new package (PSD export needs `ag-psd`) needs the user's yes first.

## Next session: start here

1. After the image-tools PR merges: `git checkout main && git pull`, delete the merged branch, then reset local main to origin/main only if `git diff main origin/main` is empty.
2. Test the server from a real client: `claude mcp add pentimento -- node <repo>/mcp/dist/mcp/src/server.js` from a project folder, call `pentimento_image_info` and `pentimento_resize` on a real file, then one cheap paid call with `PENTIMENTO_MAX_USD=0.2`.
3. Remaining ideas: 4K and parallel live runs, cost vs billing pages, phase G PSD export, LinkedIn post, AGENTS.md "read DESIGN.md first" line (needs the user's yes).

dsworker lessons: the worker passes its own gates but misses resource accounting (memory caps) and quality defaults (JPEG re-encode quality); test claims with a real script before accepting; put failure-path behaviour in the spec explicitly; one-condition slips are cheaper to fix by hand than another round.
