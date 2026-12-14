# Pentimento MCP server

Lets an AI agent (Claude Code, Claude Desktop, any MCP client) run Pentimento's Nano Banana 3 operations on image files, without the browser. It reuses the same model code, keys and providers as the web app. Local only: one stdio process, nothing is hosted.

Status: new. The tools are tested with a stubbed model and over real stdio, but none has been run against the live APIs yet. Start with a small spend cap.

## Install

Needs Node 20 or newer. From a clone of the repo:

```bash
npm install            # root: provides tsc and @types/node
npm install --prefix mcp
npm run build --prefix mcp
```

The server is `mcp/dist/mcp/src/server.js`.

## Add it to a client

Example for Claude Desktop or any client that takes an `mcpServers` block (use absolute paths):

```json
{
  "mcpServers": {
    "pentimento": {
      "command": "node",
      "args": ["/absolute/path/to/pentimento/mcp/dist/mcp/src/server.js"],
      "env": {
        "GEMINI_API_KEY": "your key",
        "PENTIMENTO_MAX_USD": "1",
        "PENTIMENTO_ALLOWED_DIRS": "/Users/you/Pictures"
      }
    }
  }
}
```

For Claude Code: `claude mcp add pentimento --env GEMINI_API_KEY=... --env PENTIMENTO_ALLOWED_DIRS=/Users/you/Pictures -- node /absolute/path/to/pentimento/mcp/dist/mcp/src/server.js`

## Settings (environment variables)

| Variable | Default | What it does |
| --- | --- | --- |
| `GEMINI_API_KEY` | none | Google key. Needed for every tool unless Kie handles the op (see "Using only Kie"). |
| `NB3_PROVIDER` | Google | Set to `kie` to send `transparent`, `layers` and `edit` through Kie.ai. Other tools stay on Google. |
| `KIE_API_KEY` | none | Kie.ai key, used when `NB3_PROVIDER=kie`. |
| `PENTIMENTO_MAX_USD` | `1.00` | Spend cap for this server process. Must be a number above 0, otherwise the server refuses to start. |
| `PENTIMENTO_ALLOWED_DIRS` | none | Extra folders the server may read from and write to (separated by `:` on macOS and Linux, `;` on Windows). The working directory is always allowed. |
| `PENTIMENTO_OUT_DIR` | `./pentimento-out` | Where results are written when a tool call has no `outputDir`. |

Keys are read from the environment only. Never put them in a file in this repo.

## Tools

Every tool takes file paths, writes new PNG, JPEG or SVG files, and returns the written paths, their sizes and the cost. No image data is returned to the agent. Every call is a paid provider call.

| Tool | Inputs | What it does |
| --- | --- | --- |
| `pentimento_split` | `path`, `parts` (3 to 6, default 4), `prompt?`, `size` | Splits one image into registered full-canvas layers. One file per layer. |
| `pentimento_transparent` | `prompt`, `size`, `aspectRatio?` | Generates a PNG with a transparent background from text. |
| `pentimento_edit` | `path`, `prompt`, `references?` (up to 6), `size` | Edits an image with a prompt and optional reference images. The aspect ratio is picked from the input's real size. The result is not resized; the reply says if the ratio was snapped. |
| `pentimento_mask_edit` | `path`, `maskPath`, `prompt`, `size` | Edits only the white area of a PNG mask. Google only. |
| `pentimento_cutout` | `path`, `objects` (1 to 6 names), `size` | One transparent PNG per named object. Google only. |
| `pentimento_map` | `path`, `kind` (`depth` or `normals`), `size` | Depth or normals map as a PNG. Google only. |
| `pentimento_upscale` | `paths` (1 to 14), `size` (`2K` or `4K`) | Upscales each image; one output per input, same order. Google only. |
| `pentimento_svg` | `prompt`, `size`, `aspectRatio?` | Creates an SVG from text (experimental, never run live). Writes the SVG and any raster preview; an SVG that is not valid or contains active content (a script, an event handler or a javascript: link) is refused. Google only. |
| `pentimento_estimate` | `tool`, `size?`, `parts?`, `references?`, `objects?`, `images?`, `kind?` | Estimates what a call would cost before spending; reads no files, calls no provider and leaves the session spend unchanged. |

`size` is `1K`, `2K` or `4K` (default `2K`; upscale takes `2K` or `4K`). All tools also take an optional `outputDir`.

Not included: the image and split checks, saved projects and export. They depend on the browser; the files are already on disk here.

## Using only Kie

Set `NB3_PROVIDER=kie` and `KIE_API_KEY` and leave `GEMINI_API_KEY` unset to run without a Google key. That covers three tools: `pentimento_transparent`, `pentimento_split` and `pentimento_edit`. The other five (`pentimento_cutout`, `pentimento_map`, `pentimento_upscale`, `pentimento_mask_edit`, `pentimento_svg`) run on Google only; without `GEMINI_API_KEY` they fail with a message saying so, before any provider call, and the spend cap is untouched.

Kie and Google are the same model but not identical output. Kie edit returned a JPEG and its split layers came back at a slightly different size than the input. In one 2026-12-13 run Kie cost about $0.02 per 1K image against about $0.04 or more on Google (Kie reports its own cost; Google's is computed from tokens). Neither figure has been checked against a billing page.

## Spend cap

Before each call the server estimates the cost and refuses the call if it would take the session past `PENTIMENTO_MAX_USD`. The estimate is held while the call runs, so parallel calls cannot overshoot the cap together. After the call it adds the real cost (Kie reports credits; for Google it is computed from the token usage, and falls back to the estimate if none is returned). The estimate is a rough upper bound, not a price list. The budget lives in memory: restarting the server resets it. The provider's billing page is the real figure.

## Where files can go

- Inputs must be `.png`, `.jpg` or `.jpeg`, at most 20 MB, and inside the working directory or `PENTIMENTO_ALLOWED_DIRS`. Symlinks are resolved first, so a link that points outside is refused.
- Outputs go to `outputDir` or `PENTIMENTO_OUT_DIR`, which must also be inside an allowed folder. Files are named `<input>-<op>-<n>` and an existing file is never overwritten.
- If the server starts with the working directory set to `/` or your home folder (common for desktop clients) and `PENTIMENTO_ALLOWED_DIRS` is not set, it refuses to start, because "the working directory" would then allow everything. Set `PENTIMENTO_ALLOWED_DIRS` to the folders you want the agent to use.
- The server also refuses to start when a `PENTIMENTO_ALLOWED_DIRS` entry (or the working directory, when none is set) is the filesystem root, your home folder, or a folder that contains it. Paths are compared after resolving symlinks.
- The working directory is also an allowed folder, unless it is the filesystem root, your home folder or a folder containing it and `PENTIMENTO_ALLOWED_DIRS` is set: then only the listed folders count. Start the server from a folder you are happy to expose.

## Slow calls and cancelling

4K and Kie jobs can take minutes. If the client sends a progress token, the server sends a progress message about every 5 seconds (seconds elapsed, no percentages). If the client cancels, the server stops waiting, but the provider call cannot be cancelled and may still be billed, so the estimate is counted against the cap.

## Checks

```bash
npm run check --prefix mcp
```

Builds the package and runs the budget, path, tool, startup and in-memory client round-trip checks. They use a stubbed model, so they cost nothing.
