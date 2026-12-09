<p align="center">
  <img src="public/brand/pentimento-logo-512.png" alt="Pentimento logo" width="120" />
</p>

# Pentimento

A browser-based image editor that splits one picture into registered layers, powered by Google's Nano Banana 3 (`gemini-nano-banana-3`) model.

*Pentimento* is the painter's term for an earlier layer that shows through the paint on top. That is what the app does with a flat image: it pulls the hidden layers back out.

> Pentimento is an independent, unofficial project. It is not affiliated with or endorsed by Google. "Nano Banana" and "Gemini" belong to their owners.

## What it does

- **Split into layers.** Break an image into 3 to 6 full-canvas PNG layers: an inpainted background plus isolated elements on transparent backgrounds, each kept at its original position and scale.
- **Make transparent.** Generate an image with a real alpha channel (an RGBA PNG), not a fake checkerboard.
- **Create SVG.** Ask for a layered SVG with named layers, plus a PNG preview.
- **Mask edit.** Paint over the area you want to change and describe the change. Pixels outside the mask are left alone.
- **Layer panel.** Show or hide, reorder, select and delete layers, then work on any one of them.

Image size can be set to 1K, 2K or 4K, and the model's thinking level to minimal, medium or high.

## Getting started

You need Node.js 20 or later and a Gemini API key from [Google AI Studio](https://aistudio.google.com/).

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

## How it works

```
Browser (Konva canvas, layer panel)
   |  POST /api/nb3  { op, prompt, image?, mask?, ... }
   v
Next.js route  ->  lib/nb3.ts  ->  Gemini Interactions API (v1beta, gemini-nano-banana-3)
   |
   v
{ images: [{ mime, data }] }   base64 images, added back as layers
```

| Path | Role |
|---|---|
| `app/api/nb3/route.ts` | Validates the request and returns the images or an error |
| `lib/nb3.ts` | Builds the Gemini request for each operation and reads the response |
| `lib/nb3-client.ts` | Browser-side request helper with error handling |
| `lib/mask.ts` | Turns brush strokes into a strict black and white PNG at the layer's original size |
| `components/` | Editor shell, tool rail, layer panel and canvas overlays |

The four operations map to Gemini features like this: `transparent` uses `response_format.background: "transparent"`, `layers` is prompt-driven layer decomposition with high thinking, `mask` sends the base image and a binary PNG mask with `reference_type` annotations, and `svg` uses `generation_config.image_config.task: "svg_layering"`.

## Things to know

- **Cost and privacy.** Every generation is a paid Gemini API call, and the images you upload are sent to Google through your server. Check Google's current pricing before heavy use.
- **Generations are slow.** Expect roughly 10 to 60 seconds per call, longer at higher sizes and thinking levels.
- **Layered SVG is only partly vector.** Some elements come back as embedded raster images, and text may reference a web font.
- **Mask edits have input limits.** Google requires the base image to be at least 512x512, within its 2K budget and no wider than 8:1.
- **Layers are regenerated, not cropped.** The model redraws each element, so fine detail can differ slightly from the original.
- **No automated tests yet.** The project was verified by hand against the live API and in the browser.

## Development

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Built with Next.js (App Router), React, TypeScript, Tailwind CSS and react-konva.

## Credits

The logo was designed by Nano Banana 3, through this app's own transparent-background operation.

## License

[MIT](LICENSE)
