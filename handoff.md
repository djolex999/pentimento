# Handoff

## Where we left off

Pentimento is public (github.com/djolex999/pentimento, MIT). Phase E (Cut out, Depth map, Normals map) is built on branch `feat/cutout-maps` (PR open, see below). `main` (12fcf61) has everything through PR #10: UI, image check and split check, cost display, Kie.ai backend, Export (A), Presets (B), Saved projects (C), Edit with prompt (D: `edit` op on Google and Kie, `lib/aspect.ts`, resize to layer size, up to 6 reference images, Edit button, 4 presets, README and spec updated).

Real-photo wrap test done 2026-12-09 on Kie (script `/private/tmp/claude-501/s/469399220743/scratchpad/kie-wrap-test.cjs`, uses env KIE_API_KEY; outputs `wrap-base.png`, `wrap-out.png` in the same folder): generated a crumpled white plastic bag (4:5, 1K, 14 s, 4 credits), then wrapped the Pentimento logo onto it as Image 2 (39 s, 4 credits, about $0.04 total). The logo follows the folds and creases, the rest of the bag is unchanged, the size came back unchanged. Flaws: the gold offset outline came out slightly detached and the purple looks lighter (not compared against the logo file). Caveats: AI-generated base, one run, Kie only, run by script not through the UI.

## In flight

- Phase F (Upscale) is built on branch `feat/upscale`: server op `upscale` (lib/nb3.ts, Google only, 1 to 14 images, 2K or 4K, no text/aspect/thinking), `estimateUpscaleCostUsd` in lib/cost.ts, `components/UpscalePanel.tsx` and `handleUpscale` in Editor.tsx. Mock-tested in the browser; NEVER run against Google. Unknown: whether upscaling keeps the alpha channel of cut-out layers (the docs do not say). Wide ratios (1:4 etc.) were already in lib/aspect.ts from phase D.
- Phase E: server ops `cutout`/`depth`/`normals` (lib/nb3.ts, Google only, `scripts/nb3.check.mjs`) and UI (Cut out rail button, `components/MapsPanel.tsx`). Mock-tested in the browser; NEVER run against Google (key not on disk): the cut-out prompt wording follows the docs' multi-object example, depth and normals prompts are the docs' exact text. Maps are colour pictures, not decoded. Instance segmentation not built.
- Checks that use type stripping (`scripts/kie.check.mjs`, `nb3.check.mjs`) fail on the default Node 26; run them with Node 22: `~/.nvm/versions/node/v22.23.4/bin/node --experimental-strip-types --no-warnings scripts/<name>.check.mjs`.
- Nothing running. Open PR: #11 (`feat/cutout-maps`, phase E).
- Port 3000: Pentimento `next-server` (IPv6) plus an unrelated growthq Vite server (127.0.0.1). Use `http://localhost:3000`.

## Blockers

- Gemini key is not on disk; a Google edit test needs the user to supply it inline.
- Keys pasted into chats (Gemini, DeepSeek, Kie) should be rotated.

## Next session: start here

1. After the phase E PR is merged: one real Google call per new op to confirm the request shape (user supplies the key inline), then decide what is next (MCP server and `core` package spec, or polish).
2. Untested: the same edit on Google, a camera photo, the relight/shadows/change-text presets, resize-failure fallback, reference removal, two tabs.
3. Also open: `core` package plus TypeScript MCP server spec; LinkedIn post (final text only in an earlier conversation).

dsworker lessons: put failure-path behaviour in the spec explicitly (every task but the pure-server one needed a fix round); check where a named thing really lives (tool rail is `components/ToolRail.tsx`); run fix rounds from the previous worktree (they land in `.worktrees/.worktrees/<name>`); fix a one-condition slip by hand.
