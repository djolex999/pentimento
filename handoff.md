# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). `main` (769298c, PRs #1 to #15 merged) has every specced phase: Export, Presets, Saved projects, Edit with prompt (reference images), Cut out, Maps (depth, normals), Upscale (2K, 4K), refreshed screenshots and About text. 8K is intentionally not wanted.

Now building the MCP server (spec: `docs/specs/mcp-server.md`) on the LOCAL branch `feat/mcp` (not pushed, no PR). Done and merged on it, all reviewed by me: spec; step 1 (server-side `lib/` made alias-free, request validation moved to `lib/nb3-validate.ts` with the route now a thin wrapper and identical messages, `lib/image-size.ts` with PNG and JPEG header reading, checks); step 2a (`mcp/` package: `package.json` with `@modelcontextprotocol/sdk` 1.32.2 and `zod` 4.6.7 exact, the user approved exactly these two; `tsconfig.json` NodeNext compiling `../lib` into `mcp/dist`; `src/budget.ts` spend cap with `PENTIMENTO_MAX_USD`; `src/paths.ts` path guard; `mcp/scripts/budget.check.mjs` and `paths.check.mjs`; `npm run check` in `mcp/` passes). Last commit on `feat/mcp`: 7459b2f (spec gains a startup guard).

## In flight

- Nothing running. Worker flow: `dsworker` from the main checkout creates a worktree `~/projects/.worktrees/<branch>`; I gate it (`tsc`, `eslint`, all `scripts/*.check.mjs` on Node 22, `mcp` `npm run check`, `npm run build`), read the diff, send at most 2 fix rounds, `git merge --ff-only`, `git worktree remove --force`, `git branch -d`, log a line in `.dsworker-log.md` (git-ignored).
- Checks that use type stripping fail on the default Node 26; use `~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`.
- Port 3000: Pentimento dev server (IPv6) plus an unrelated Vite app on 127.0.0.1; use `http://localhost:3000`. Port 3100 belongs to an unrelated project.

## Blockers

- Gemini key is not on disk: cutout, depth, normals and upscale (and edit on Google) have only been tested with mocked replies. Real call needs the key passed inline by the user. Kie works (user pasted a key earlier; do not write it to disk).
- Keys pasted into chats (Gemini, DeepSeek, Kie) should be rotated.

## Next session: start here

1. Step 2b of `docs/specs/mcp-server.md`: write the worker spec for `mcp/src/tools.ts` (handlers take a `runner` function so tests stub the model; the 7 tools in the spec table), `mcp/src/server.ts` (McpServer, stdio, tool annotations, progress notifications every ~5 s via a timer, startup guard: refuse to start when cwd is `/` or the home folder and `PENTIMENTO_ALLOWED_DIRS` is unset, keys from env only, nothing on stdout except the protocol), checks (argument to `Nb3Request` mapping per tool, in-memory client to server round trip with a stubbed runner), then step 4 docs (`mcp/README.md` with the client config snippet, env table, spend cap, limits; one line in the main README; note that `mcp/` needs the root `npm install` for `tsc` and `@types/node`). Use SDK v1.32.2 docs (the v2 beta has different handler signatures). Edit uses `nearestAspectRatio` from the real image size (`lib/image-size.ts`) and does not resize the result.
2. Review it, browser is not needed; test the built server with the SDK client or by hand, then docs, then commit, push `feat/mcp`, open the PR (user approves each push, PR and merge).
3. Then one real smoke test per op with a small cap (needs the Gemini key inline).
4. Later: Create SVG tool, phase G PSD export, phase E leftover (instance segmentation, decoding maps), LinkedIn post (text only in an earlier conversation).

dsworker lessons: put failure-path behaviour in the spec explicitly; check where a named thing really lives; a one-condition slip is cheaper to fix by hand than another round; scope `lib/nb3-client.ts` when a new op has no prompt.
