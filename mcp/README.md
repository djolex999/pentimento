# Pentimento MCP server

Lets an AI agent (Claude Code, Claude Desktop, any MCP client) run Pentimento's Nano Banana 3 operations on image files, without the browser. It reuses the same model code, keys and providers as the web app. Local only: one stdio process, nothing is hosted.

Status: new. The tools are tested with a stubbed model and over real stdio. All paid tools except `pentimento_svg` were also run once against the live APIs on 2026-12-13. The server was also used from Claude Code as a client on 2026-12-26 (three of the image tools that write files, both checks, the estimate and the refusals). Start with a small spend cap.

## Install

Needs Node 20.9 or newer. From a clone of the repo:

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

For Claude Code (the free image tools work without any key): `claude mcp add pentimento --env GEMINI_API_KEY=... --env PENTIMENTO_ALLOWED_DIRS=/Users/you/Pictures -- node /absolute/path/to/pentimento/mcp/dist/mcp/src/server.js`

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

Paid tools take file paths, call a model provider, write new PNG, JPEG or SVG files, and return the written paths, their sizes and the cost. No image data is returned to the agent. The local image tools run on this machine for $0 and never touch the spend cap.

| Tool | Inputs | What it does |
| --- | --- | --- |
| `pentimento_split` | `path`, `parts` (3 to 6, default 4), `prompt?`, `size` | Splits one image into registered full-canvas layers. One file per layer. Without a `prompt` it separates the main elements. |
| `pentimento_transparent` | `prompt`, `size`, `aspectRatio?` | Generates a PNG with a transparent background from text. |
| `pentimento_edit` | `path`, `prompt`, `references?` (up to 6), `size`, `resizeToInput?` (default false) | Edits an image with a prompt and optional reference images. The aspect ratio is picked from the input's real size. The result is written at the returned size unless `resizeToInput` is true, which resizes the first result to the input's pixel size (stretching if the ratios differ, the reply says by how much); if the resize fails the original is written with a note. |
| `pentimento_mask_edit` | `path`, `maskPath`, `prompt`, `size` | Edits only the white area of a PNG mask. Google only. |
| `pentimento_cutout` | `path`, `objects` (1 to 6 names), `size` | One transparent PNG per named object. Google only. |
| `pentimento_map` | `path`, `kind` (`depth` or `normals`), `size` | Depth or normals map as a PNG. Google only. |
| `pentimento_upscale` | `paths` (1 to 14), `size` (`2K` or `4K`) | Upscales each image; one output per input, same order. Google only. |
| `pentimento_svg` | `prompt`, `size`, `aspectRatio?` | Creates an SVG from text (experimental, never run live). Writes the SVG and any raster preview; an SVG that is not valid or contains active content (a script, an event handler or a javascript: link) is refused. Google only. |
| `pentimento_estimate` | `tool`, `size?`, `parts?`, `references?`, `objects?`, `images?`, `kind?` | Estimates what a call would cost before spending; reads no files, calls no provider and leaves the session spend unchanged. |

`size` is `1K`, `2K` or `4K` (default `2K`; upscale takes `2K` or `4K`). Writing tools also take an optional `outputDir`.

Local image tools (free):

| Tool | Inputs | What it does |
| --- | --- | --- |
| `pentimento_image_info` | `paths` (1 to 24) | Reads the format, pixel size and alpha flag of each PNG or JPEG. Writes nothing. |
| `pentimento_resize` | `path`, `width?` (1 to 12000), `height?` (1 to 12000; at least one is required), `fit` (`inside`, `fill`, `cover` or `contain`, default `inside`), `format?` (`png` or `jpeg`), `quality` (1 to 100, default 90), `background` (`#RRGGBB`, default `#ffffff`) | Resizes to the requested width and/or height and writes a new file. `format` defaults to the input's, and `background` is used only when flattening transparency to JPEG. |
| `pentimento_crop` | `path`, `left` (0 or more), `top` (0 or more), `width` (1 to 12000), `height` (1 to 12000) | Crops to the rectangle and writes a new file in the same format. A box outside the image is an error. |
| `pentimento_trim` | `path`, `alphaThreshold` (0 to 254, default 0), `padding` (0 to 512, default 0) | Finds the bounding box of the non-transparent pixels by scanning alpha and writes a PNG. Fails if there is no alpha channel or the image is fully transparent. |
| `pentimento_composite` | `layers` (1 to 16; each `path`, `left` default 0, `top` default 0, `opacity` 0 to 1 default 1, `visible` default true), `width?` (1 to 12000), `height?` (1 to 12000), `fit` (`stretch` or `none`, default `stretch`) | Stacks layers bottom first onto one canvas and writes a PNG. The canvas defaults to the first layer's size; `stretch` stretches every layer and needs zero offsets, `none` places layers at their own size and offset clipped to the canvas. |
| `pentimento_contact_sheet` | `paths` (1 to 24), `columns` (1 to 8, default ceil(sqrt n)), `cell` (64 to 1024, default 256), `gap` (0 to 64, default 8), `background` (`white`, `black` or `transparent`, default `white`) | Fits the images into square cells in a grid and writes one PNG. No text labels. |
| `pentimento_split_check` | `sourcePath`, `layerPaths` (1 to 16) | Compares a source image with split layers on a 256 px canvas over an 8x8 grid and reports the difference and any shape mismatch. Writes nothing. |

Not included: saved projects and export (browser storage); the image and split checks are covered by `pentimento_image_info` and `pentimento_split_check`.

## Local image limits and licence

Local image tools read PNG and JPEG only, at most 40 MP per image, 12000 px per side and 64 MP total across the layers of one composite. EXIF orientation is not applied, metadata is not kept, and animated images are not supported.

The image library is sharp, whose prebuilt libvips binaries are LGPL-3.0-or-later; they are used unmodified and dynamically linked. The repo itself stays MIT.

## Using only Kie

Set `NB3_PROVIDER=kie` and `KIE_API_KEY` and leave `GEMINI_API_KEY` unset to run without a Google key. That covers three tools: `pentimento_transparent`, `pentimento_split` and `pentimento_edit`. The other five (`pentimento_cutout`, `pentimento_map`, `pentimento_upscale`, `pentimento_mask_edit`, `pentimento_svg`) run on Google only; without `GEMINI_API_KEY` they fail with a message saying so, before any provider call, and the spend cap is untouched.

Kie and Google are the same model but not identical output. Kie edit returned a JPEG and its split layers came back at a slightly different size than the input. In one 2026-12-13 run Kie cost about $0.02 per 1K image against about $0.04 or more on Google (Kie reports its own cost; Google's is computed from tokens). Neither figure has been checked against a billing page.

## Spend cap

Before each call the server estimates the cost and refuses the call if it would take the session past `PENTIMENTO_MAX_USD`. The estimate is held while the call runs, so parallel calls cannot overshoot the cap together. After the call it adds the real cost (Kie reports credits; for Google it is computed from the token usage, and falls back to the estimate if none is returned). A failed call also counts at its estimate, unless the provider clearly refused it before generating anything. The estimate is a rough upper bound, not a price list. The budget lives in memory: restarting the server resets it. The provider's billing page is the real figure.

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
