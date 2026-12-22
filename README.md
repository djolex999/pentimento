<p align="center">
  <img src="public/brand/pentimento-logo-512.png" alt="Pentimento logo" width="120" />
</p>

# Pentimento

A browser-based image editor that splits one picture into registered layers, powered by the Nano Banana 3 (`gemini-nano-banana-3`) model. It runs on Google's Gemini API, and transparent backgrounds and layer splits can also run through [Kie.ai](https://kie.ai), which is cheaper.

*Pentimento* is the painter's term for an earlier layer that shows through the paint on top. That is what the app does with a flat image: it pulls the hidden layers back out.

> Pentimento is an independent, unofficial project. It is not affiliated with or endorsed by Google. "Nano Banana" and "Gemini" belong to their owners.

## Screenshots

![The editor after a split: five layers in the panel, the Edit, Cut out and Maps tools, and the split check noting that three areas differ from the original](docs/screenshots/split.png)

![The same layers with the original and the background hidden, showing the florist, the dog and the bicycle cut out on a transparent background](docs/screenshots/layers.png)

The layers come from a real Nano Banana 3 split of an AI-generated photo, replayed in the editor. The image check was a live call.

## What it does

- **Split into layers.** Break an image into 3 to 6 full-canvas PNG layers: an inpainted background plus isolated elements on transparent backgrounds, each kept at its original position and scale.
- **Make transparent.** Generate an image with a real alpha channel (an RGBA PNG), not a fake checkerboard.
- **Create SVG.** Ask for a layered SVG with named layers, plus a PNG preview.
- **Mask edit.** Paint over the area you want to change and describe the change. Pixels outside the mask are left alone.
- **Edit with prompt.** Describe a change to the selected layer, optionally with up to 6 reference images (a logo to wrap onto a surface, a style to match), and get the result as a new layer; the original stays. Built-in presets cover relighting, shadows, changing text and wrapping a graphic. Works on Google and on Kie.ai. It redraws the whole picture, so use Mask edit to limit a change to an area.
- **Cut out.** Type the objects you want (for example "armchair, floor lamp, plant", up to 6) and get one transparent layer per object, named after it and aligned to the canvas. Google only.
- **Maps.** Add a depth map or a surface normals map of the selected layer as a new layer, for use in other tools. Google only. They are colour pictures, not decoded values (no metres or vectors).
- **Upscale.** Enlarge and sharpen the selected layer, or every visible layer, to 2K or 4K. The estimated cost is shown first. The upscaled layers are added with the originals hidden, not deleted. Google only.
- **Layer panel.** Show or hide, reorder, select and delete layers, then work on any one of them.
- **Image check.** One cheap Gemini text call looks at the selected layer and lists what could go wrong in a split (a foreground object hiding part of a subject, glass, fine hair or fur). It suggests a layer plan and layer count, and rewrites your prompt in that style if you typed one. You apply either with one click.
- **Split check.** After every split, the layers are stacked and compared with the original. If they differ a lot, the panel says "worth a look" and how many areas differ. It is a hint, not proof of damage.
- **Cost display.** The status bar shows the tokens and estimated cost of the last run, and a total for the session.
- **Presets.** A Presets menu above the prompt box fills in a ready-made prompt (product cut-out, text separation, subject and background, foreground occluder, remove an object, logo to SVG) and sets split parts and image size. It never runs anything; each preset is tagged with the tool it is meant for. You can save your own prompts as presets; they stay in your browser's local storage (up to 50).
- **Export.** Download all layers as a zip (one numbered PNG per layer, plus a `manifest.json` with size, names and visibility), or the visible layers flattened into one transparent PNG.
- **Saved projects.** Your work saves itself about a second after each change, in your browser (IndexedDB), and the last project reopens when you come back. The Projects menu lets you start a new project, open, rename, duplicate or delete one. It keeps the 20 most recent projects and tells you when it removes an old one. Nothing is uploaded; if the browser runs out of storage, a warning stays in the status bar and asks before you discard unsaved work.

Image size can be set to 1K, 2K or 4K, and the model's thinking level to minimal, medium or high. Split always runs with high thinking.

## Getting started

You need Node.js 20 or later and a Gemini API key from [Google AI Studio](https://aistudio.google.com/). A [Kie.ai](https://kie.ai) key is optional (see [Using Kie.ai](#using-kieai)).

```bash
npm install
cp .env.example .env.local
```

Open `.env.local` and set your key:

```
GEMINI_API_KEY=your-key-here
```

Then start the dev server and open http://localhost:3000:

```bash
npm run dev
```

The key is only read on the server, in `app/api/nb3/route.ts` through `lib/nb3.ts`. It is never sent to the browser.

### Using Kie.ai

Kie.ai serves the same model at lower prices. Add these to `.env.local` and restart the dev server:

```
NB3_PROVIDER=kie
KIE_API_KEY=your-kie-key-here
```

Transparent background, Split and Edit with prompt then go through Kie. Mask edit, SVG, Cut out, Maps and Upscale still use Google, so keep `GEMINI_API_KEY` set. Kie has no mask edit, SVG or thinking setting, and it chooses the number of layers itself. Split on Kie is billed per returned layer.

### Optional settings

| Variable | Effect |
|---|---|
| `ANALYZER_MODEL` | Gemini text model for the image check. Defaults to `gemini-3.5-flash`. |
| `NB3_PROVIDER` | Set to `kie` to send the transparent and split operations to Kie.ai instead of Google. See above. |
| `KIE_API_KEY` | Your Kie.ai key. Needed only when `NB3_PROVIDER=kie`. |

## How it works

The browser never talks to Google or Kie directly. It calls two API routes on your own server, which hold the keys and pick the provider.

```mermaid
flowchart LR
  subgraph Browser["Browser"]
    UI["Konva canvas, layer panel,<br/>presets, export"]
    DB[("Saved projects<br/>IndexedDB")]
    CHK["Split check and<br/>cost estimate"]
  end
  subgraph Server["Next.js API routes - keys stay here"]
    NB3["/api/nb3<br/>lib/nb3.ts or lib/kie.ts"]
    ANA["/api/analyze<br/>lib/analyze.ts"]
  end
  UI <--> DB
  UI -- "op, prompt, image,<br/>mask, references" --> NB3
  UI -- "image, prompt" --> ANA
  NB3 -- "default" --> G["Gemini Interactions API<br/>gemini-nano-banana-3"]
  NB3 -. "NB3_PROVIDER=kie<br/>transparent, split and edit only" .-> K["Kie.ai<br/>nano-banana-3"]
  ANA --> GT["Gemini text model"]
  NB3 -- "images, usage, costUsd" --> UI
  ANA -- "summary, risks, layer plan" --> UI
  UI --> CHK
```

What happens when you click Split:

```mermaid
sequenceDiagram
  actor U as You
  participant B as Browser
  participant S as /api/nb3
  participant P as Provider
  U->>B: Click Split
  B->>S: op layers, prompt, image, size
  alt Gemini, the default
    S->>P: Interactions API with high thinking
    P-->>S: layer images and token usage
  else Kie.ai
    S->>P: upload the image, create a task
    loop every 3 seconds until done
      S->>P: poll the task status
    end
    P-->>S: result URLs and credits used
    S->>P: download the layers
  end
  S-->>B: images plus usage or costUsd
  B->>B: add layers, compare them with the original
  B-->>U: layers, cost, and a "worth a look" hint
```

| Path | Role |
|---|---|
| `app/api/nb3/route.ts` | Validates the request and returns the images or an error |
| `lib/nb3.ts` | Builds the Gemini request for each operation and reads the response |
| `lib/kie.ts` | Optional Kie.ai backend: upload, create task, poll, download |
| `lib/nb3-client.ts` | Browser-side request helper with error handling |
| `app/api/analyze/route.ts`, `lib/analyze.ts` | Image check: structured analysis and prompt rewrite |
| `lib/grid-diff.ts`, `lib/split-check.ts` | Compare split layers with the original on an 8x8 grid |
| `lib/cost.ts` | Estimated cost from token usage |
| `lib/presets.ts`, `components/PresetMenu.tsx` | Built-in and saved prompt presets |
| `components/MapsPanel.tsx`, `components/UpscalePanel.tsx` | Cut out, Maps and Upscale: the Maps and Upscale sections of the inspector (Cut out is a tool rail button) |
| `lib/aspect.ts`, `lib/resize-image.ts`, `components/ReferencePanel.tsx` | Edit with prompt: nearest supported aspect ratio, resizing the result to the layer, reference images |
| `lib/zip.ts`, `lib/flatten.ts`, `components/ExportMenu.tsx` | Export: store-only zip writer, flattening, and the menu |
| `lib/project-model.ts`, `lib/projects-db.ts`, `lib/thumbnail.ts`, `lib/use-projects.ts`, `components/ProjectsMenu.tsx` | Saved projects: record parsing and limits, IndexedDB storage, thumbnails, the autosave hook, and the menu |
| `lib/mask.ts` | Turns brush strokes into a strict black and white PNG at the layer's original size |
| `components/` | Editor shell, tool rail, layer panel and canvas overlays |

The nine operations map to Gemini features like this: `transparent` uses `response_format.background: "transparent"`, `layers` is prompt-driven layer decomposition with high thinking, `mask` sends the base image and a binary PNG mask with `reference_type` annotations, `svg` uses `generation_config.image_config.task: "svg_layering"`, and `edit` sends the layer, then the reference images, then a text instruction that names them ("Image 1 is the picture to edit, Image 2 is a reference image"), with an explicit aspect ratio, `cutout` asks for one transparent PNG per named object in a single call (`background: "transparent"`), and `depth` and `normals` send the documented depth and normals prompts with high thinking and PNG output, and `upscale` sends only the images with `generation_config.image_config.task: "upscale"` and a 2K or 4K `image_size`, no text and no aspect ratio (Google rejects both).

## MCP server

Agents can run the same operations on image files through a local MCP server: see [mcp/README.md](mcp/README.md). It has 16 tools: the paid model operations (split, transparent, edit, mask edit, cut out, depth and normals maps, upscale, SVG) and a cost estimate, plus seven free local image tools (info, resize, crop, trim, composite, contact sheet, split check) that run on your machine with no model call. The paid tools have a spend cap, and every tool only touches folders you allow.

## Things to know

- **Cost and privacy.** Every generation is a paid API call, and the images you upload are sent to Google (or to Kie.ai if you turn that on) through your server. The cost shown in the status bar is an estimate from published token rates and resets when you reload; the provider's billing page is the real figure. A split returns several images, so it costs several times a single image.
- **The API routes have no login.** They refuse requests from other websites, and `npm run dev` and `npm start` listen on this computer only. Use `http://localhost:3000`; `http://127.0.0.1:3000` may not answer. To open the app from another device or host it, run `npx next start -H 0.0.0.0`, and put your own login in front first: anyone who can reach the routes can spend your key.
- **Failed calls.** A request to Google is sent once and never repeated automatically, because a repeat can be billed again. With Kie, short network failures are retried without starting a new job, and if some images cannot be downloaded you still get the others plus the missing links.
- **Occlusion is the hard case.** When something in front hides part of a subject, such as grass over paws, the model has to invent the hidden part. The image check warns about this and suggests giving the front object its own layer, but it cannot prevent the redraw.
- **Long requests.** The server waits for the model inside one request. That is fine locally; on a host with a short function time limit a large split can time out.
- **Generations are slow.** Expect roughly 10 to 60 seconds per call, longer at higher sizes and thinking levels.
- **Layered SVG is only partly vector.** Some elements come back as embedded raster images, and text may reference a web font.
- **Edit results are resized.** The API supports only 14 aspect ratios (for example 3:2 but not 16:10), so a result can come back in a slightly different shape. Pentimento stretches it to the layer's size and says by how much when it is more than 2%. How well a graphic follows folds and creases depends on the photo and is not guaranteed; compare the two layers.
- **Mask edits have input limits.** Google requires the base image to be at least 512x512, within its 2K budget and no wider than 8:1.
- **Layers are regenerated, not cropped.** The model redraws each element, so fine detail can differ slightly from the original.
- **Projects live in one browser.** They are not synced or backed up, clearing site data deletes them, and two tabs open on the same project can overwrite each other's saves. Use Export for anything you cannot lose.
- **Few automated tests.** There are small assert-based checks for the diff, cost and Kie request code (`node --experimental-strip-types scripts/<name>.check.mjs`). The rest was verified by hand against the live APIs and in the browser.

## Development

```bash
npm run lint
npx tsc --noEmit
npm run build
node --experimental-strip-types --no-warnings scripts/api-guard.check.mjs
node --experimental-strip-types --no-warnings scripts/aspect.check.mjs
node --experimental-strip-types --no-warnings scripts/cost.check.mjs
node --experimental-strip-types --no-warnings scripts/grid-diff.check.mjs
node --experimental-strip-types --no-warnings scripts/image-size.check.mjs
node --experimental-strip-types --no-warnings scripts/kie.check.mjs
node --experimental-strip-types --no-warnings scripts/nb3.check.mjs
node --experimental-strip-types --no-warnings scripts/nb3-validate.check.mjs
node --experimental-strip-types --no-warnings scripts/presets.check.mjs
node --experimental-strip-types --no-warnings scripts/project-model.check.mjs
node --experimental-strip-types --no-warnings scripts/zip.check.mjs   # needs the unzip command
npm install --prefix mcp
npm run check --prefix mcp
```

On a fresh clone `npx tsc --noEmit` fails until the first `npm run build`, because Next.js generates some route types (such as LayoutProps) during a build. The type-stripping checks need Node 22 (Node 26 rejects them with "options.mode must be 'strip'"); check with `node --version`. Tested on Node 22.

Built with Next.js (App Router), React, TypeScript, Tailwind CSS and react-konva.

## Credits

The logo was designed by Nano Banana 3, through this app's own transparent-background operation.

## License

[MIT](LICENSE)
