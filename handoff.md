# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). `main` (92495bd, PRs #1 to #16 merged) has every specced phase (Export, Presets, Saved projects, Edit with prompt, Cut out, Maps, Upscale) plus the MCP server: `mcp/` package (`pentimento-mcp`, SDK 1.32.2, zod 4.6.7) with 7 tools (split, transparent, edit, mask_edit, cutout, map, upscale), `PENTIMENTO_MAX_USD` spend cap with reserve/settle for parallel calls, path guard (allowed folders, symlink-safe, never overwrites, broad working directory dropped when folders are configured), startup guard, progress notifications. Docs: `mcp/README.md`, spec `docs/specs/mcp-server.md`. 8K is intentionally not wanted.

The old branch `feat/mcp` still exists locally and on origin (merged; deleting it needs your OK).

## In flight

- Nothing running. Worker flow: `dsworker` from the main checkout creates a worktree `~/projects/.worktrees/<branch>`; I gate it (`tsc`, `eslint`, all `scripts/*.check.mjs` on Node 22, `mcp` `npm run check`, `npm run build`), read the diff, send at most 2 fix rounds, `git merge --ff-only`, `git worktree remove --force`, `git branch -d`, log a line in `.dsworker-log.md` (git-ignored).
- Checks that use type stripping fail on the default Node 26; use `~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`.
- Port 3000: Pentimento dev server (IPv6) plus an unrelated Vite app on 127.0.0.1; use `http://localhost:3000`. Port 3100 belongs to an unrelated project.

## Blockers

- Gemini key is not on disk: cutout, depth, normals and upscale (and edit on Google) have only been tested with mocked replies. Real call needs the key passed inline by the user. Kie works (user pasted a key earlier; do not write it to disk).
- Keys pasted into chats (Gemini, DeepSeek, Kie) should be rotated.

## Next session: start here

1. Live smoke test of the MCP tools, one per op, with `PENTIMENTO_MAX_USD` small (needs the Gemini key inline from the user; Kie works for transparent, layers, edit). Check progress notifications on a slow call and whether upscale keeps the alpha channel.
2. Test the server from a real client (Claude Desktop or `claude mcp add`) from a home-folder working directory with `PENTIMENTO_ALLOWED_DIRS` set.
3. Later: Create SVG tool for MCP, phase G PSD export, phase E leftover (instance segmentation, decoding maps), LinkedIn post (text only in an earlier conversation).

dsworker lessons: put failure-path behaviour in the spec explicitly (the MCP output-folder-after-paid-call bug); check where a named thing really lives; a one-condition slip is cheaper to fix by hand than another round; the automated security review found real issues in paths and budget after the worker's own review, so run a security pass on anything that touches files or money.
