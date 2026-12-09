# Todo

## Now

- [ ] Open a PR: main already contains the redesign, so branch off with a new change (e.g. the DESIGN.md drift fixes) and PR into main.

## Next

- [ ] Fix DESIGN.md "Known drift": share the checkerboard style (Editor.tsx, LayerPanel.tsx), add a MASK_COLOR constant, tokenise the 10/11/13px text sizes.
- [ ] Verify Create SVG end to end (active Download SVG state) in the browser; only mocked PNG so far.
- [ ] Check the V/B shortcuts and drag-and-drop upload in the browser.
- [ ] Check app/icon.png versus app/favicon.ico: which one the browser actually shows.
- [ ] Add one line to AGENTS.md or CLAUDE.md: "UI work: read DESIGN.md first" (needs the user's yes).

## Done

- [x] Created private GitHub repo djolex999/pentimento, added origin, pushed main (9bba81b).
- [x] Redesign UI as a dark app shell (7ae337d): top bar, tool rail, canvas, inspector, status bar, tablet drawer.
- [x] Rebrand to Pentimento (1067eee): logo, periwinkle accent, sepia selected-layer bar, credit line "Logo designed by Nano Banana 3".
- [x] tsc, eslint, next build pass; screenshots of empty, loaded, mask, busy and error states at 1024 and 768 widths.
- [x] DESIGN.md generated from the code (about 9.8 KB, YAML front matter parses).
