# Pentimento MCP server

Status: spec, nothing built yet. Written 2026-12-09.

## Goal

Let an AI agent (Claude Code, Claude Desktop, any MCP client) use Pentimento's Nano Banana 3 operations on image files, without the browser: split an image into layers, make a transparent PNG, edit with reference images, cut out named objects, build depth or normals maps, upscale. Same code as the web app, same keys, same providers.

Not the goal: a hosted service, accounts, a UI, or running the Konva editor headless.

## Decisions

- **TypeScript, stdio transport, one local process.** The model code is already TypeScript (`lib/nb3.ts`, `lib/kie.ts`). Rewriting it in another language means two copies that drift. Stdio keeps keys on the user's machine; no HTTP server, no auth to build.
- **No `core` workspace package yet.** Moving files into a workspace would touch every import in the app for no gain. Instead the server-side files in `lib/` become import-safe from outside Next (relative imports, no `@/` alias), and a new `mcp/` folder holds a separate npm package that compiles them. If a second consumer appears, then extract.
- **Tools take file paths and write files.** Base64 images in tool results are slow and fill the agent's context. A tool returns the written file paths, sizes and the cost, not the pixels.
- **The agent can spend money, so the server enforces a cap.** `PENTIMENTO_MAX_USD` (default 1.00) is a per-process budget. Every paid call is estimated before it runs and refused when it would pass the cap.

## Layout

```
lib/                  existing; server-side files made alias-free (step 1)
  nb3-validate.ts     NEW: parseNb3Request(body: unknown): Nb3Request, moved out of app/api/nb3/route.ts
  image-size.ts       NEW: width and height of a PNG or JPEG from its header bytes (no canvas)
mcp/
  package.json        name pentimento-mcp, type module, bin, scripts build and check
  tsconfig.json       rootDir "..", compiles ../lib server files plus src/
  src/server.ts       creates the server, registers tools, stdio transport
  src/tools.ts        one handler per tool (pure: takes a runner function, so tests can stub the model)
  src/budget.ts       spend cap
  src/paths.ts        input and output path guard
  scripts/*.check.mjs assert-based checks, same style as the repo's scripts/
```

## Tools

All tools: inputs validated with a schema; errors returned as tool errors (`isError`) with the same plain messages as the web app; secrets never appear in output or logs. Each result text says what was written, the size of each file, and `cost ≈ $X (session ≈ $Y of $cap)`.

| Tool | Inputs | Does |
| --- | --- | --- |
| `pentimento_split` | `path`, `parts` (3 to 6, default 4), `prompt?`, `size` (1K, 2K, 4K) | `layers` op. Writes one PNG per layer. |
| `pentimento_transparent` | `prompt`, `size`, `aspectRatio?` | `transparent` op (text to PNG with alpha). |
| `pentimento_edit` | `path`, `prompt`, `references?` (up to 6 paths), `size`, `resizeToInput?` (default false) | `edit` op. Aspect ratio chosen from the input's real dimensions with `nearestAspectRatio`; the result is written at the returned size unless `resizeToInput` is true, which resizes the first result to the input's pixel size (stretching if the ratios differ, the reply says by how much); if the resize fails the original is written with a note. |
| `pentimento_mask_edit` | `path`, `maskPath` (PNG, white = change), `prompt` | `mask` op. Google only. |
| `pentimento_cutout` | `path`, `objects` (1 to 6 names) | `cutout` op. One PNG per object. Google only. |
| `pentimento_map` | `path`, `kind` (depth or normals) | `depth` or `normals` op. Google only. |
| `pentimento_upscale` | `paths` (1 to 14), `size` (2K or 4K) | `upscale` op. One PNG per input, same order. Google only. |
| `pentimento_svg` | `prompt`, `size`, `aspectRatio?` | `svg` op. Writes the SVG and any raster preview; refuses invalid SVG or active content. Google only. |
| `pentimento_estimate` | `tool`, `size?`, `parts?`, `references?`, `objects?`, `images?`, `kind?` | Estimates the cost of a call; reads no files, calls no provider and leaves the spend unchanged. |

Local image tools (free; inputs, ranges and limits in `docs/specs/image-tools.md`):

| Tool | Does |
| --- | --- |
| `pentimento_image_info` | Reads the format, size and alpha flag of 1 to 24 files. Writes nothing. |
| `pentimento_resize` | Resizes to the requested width and/or height with sharp and writes a new file. |
| `pentimento_crop` | Crops to a rectangle and writes a new file in the same format. |
| `pentimento_trim` | Trims the transparent border by scanning alpha and writes a PNG. |
| `pentimento_composite` | Stacks 1 to 16 layers with optional offsets, opacity and visibility and writes a PNG. |
| `pentimento_contact_sheet` | Fits 1 to 24 images into a grid and writes one PNG. |
| `pentimento_split_check` | Compares a source with 1 to 16 split layers on an 8x8 grid. Writes nothing. |

Not included: saved projects and export (browser storage); the image and split checks are covered by `pentimento_image_info` and `pentimento_split_check`.

Annotations: the paid tools write files, spend money, are not read-only or idempotent, and reach an external service. `pentimento_estimate` is read-only and calls no provider. Local image tools are not paid: the writing ones (`pentimento_resize`, `pentimento_crop`, `pentimento_trim`, `pentimento_composite`, `pentimento_contact_sheet`) have `readOnlyHint false`, `destructiveHint false`, `idempotentHint false` and `openWorldHint false`; `pentimento_image_info` and `pentimento_split_check` have `readOnlyHint true`, `idempotentHint true` and `openWorldHint false`.

## Spend cap (`src/budget.ts`)

- `PENTIMENTO_MAX_USD` env, default `1.00`; `0` or an invalid value is refused at startup with a clear message on stderr (a silent zero would look like a broken server).
- Before each paid call: estimate = for upscale `estimateUpscaleCostUsd`; for others a fixed upper bound per op and size kept in one table in `budget.ts` (documented as rough, from the 2026-12-09 Kie runs and Google token notes); if `spent + estimate > cap`, return a tool error saying what was refused and how to raise the cap. After the call: add the actual cost (`costUsd` from Kie, or `estimateCostUsd(usage)` for Google); if neither exists, add the estimate.
- The budget lives in memory for the process; restarting resets it. Say so in the README.

## Paths (`src/paths.ts`)

- Input files: `.png`, `.jpg`, `.jpeg` only, at most 20 MB each, must exist. Resolved with `realpath`; must be inside an allowed root. Allowed roots: the working directory plus `PENTIMENTO_ALLOWED_DIRS` (path-delimited list). Anything else is refused with the offending path in the message.
- Startup guard (server.ts): MCP clients often start a server with the working directory set to `/` or the user's home folder, which would make "the working directory" an allowed root that covers everything. If the working directory is the filesystem root or the home directory and `PENTIMENTO_ALLOWED_DIRS` is not set, refuse to start with a message telling the user to set `PENTIMENTO_ALLOWED_DIRS`. (Found in the step 2a review.)
- Output: `outputDir` argument or `PENTIMENTO_OUT_DIR` or `./pentimento-out`; created if missing; must be inside an allowed root; files are named `<input-stem>-<op>-<n>.png` and NEVER overwrite (append a counter).

## Slow calls

Google 4K and Kie polling can take minutes. While waiting, send MCP progress notifications about every 5 seconds (elapsed seconds; no fake percentages) when the client supplied a progress token. Do this with a timer around the awaited call in the tool handler, not by changing `lib/`. If the request is cancelled, stop waiting and return; the provider call itself cannot be cancelled, so the cost still counts. Document this.

## Build steps

1. **Core prep (no new dependencies).** Make `lib/nb3.ts`, `lib/kie.ts`, `lib/cost.ts`, `lib/aspect.ts`, `lib/analyze.ts` and `lib/image-input.ts` use relative imports (this also removes the module-alias hack in `scripts/kie.check.mjs` if it becomes unnecessary; keep it if not). Move request validation out of `app/api/nb3/route.ts` into `lib/nb3-validate.ts` (`parseNb3Request`) and make the route call it; behaviour and error messages must not change. Add `lib/image-size.ts` with checks. Gates: `tsc`, `eslint`, `next build`, all existing checks, and the browser app still works.
2. **MCP package.** Needs two new dependencies in `mcp/package.json` only: `@modelcontextprotocol/sdk` (the protocol server and stdio transport) and `zod` (tool input schemas). Pin the current stable major at install time and follow that major's own docs: the v1 and v2 beta handler signatures differ (progress and request context). Build `budget`, `paths`, the tools (handlers take a `runner` function so tests stub the model), and `server.ts`.
3. **Checks (assert-based).** `image-size` (PNG, JPEG, a truncated file), `budget` (under cap, over cap, actual cost added, invalid env), `paths` (outside root, symlink escape, wrong extension, too large, no overwrite), tool argument to `Nb3Request` mapping for every tool, and one in-memory client to server round trip with a stubbed runner (list tools, call split, check the files written and the cost text).
4. **Docs.** `mcp/README.md`: install, build, the MCP client config snippet (command `node`, args, env with the keys), env table, the tools, the spend cap, the limits. One line in the main README pointing to it.

## Risks and open questions

- The tools have never run against the live Google API (cutout, depth, normals, upscale are mock-tested only). The first real run of each should be a manual smoke test with a small cap.
- `resizeToInput` on `pentimento_edit` resizes the result with sharp, not canvas; the stretch is computed the same way as the web app.
- Whether upscaling keeps the alpha channel of a PNG is unknown (Google's docs do not say); check on the first live run.
- Path guard is the main safety feature of a tool that reads files for an agent; treat any bypass as a bug of high severity.
- Publishing to npm is out of scope; run it from a clone until the tools are verified live.
