# SmithLab v0.1
RF Smith chart + Touchstone (.s1p/.s2p) analyzer, circuit designer and generator.
Workspaces: Inspector / Generator / Lab. UI modes: Mobile / Desktop / Advanced.

## Layout
- `index.html`, `css/styles.css`, `manifest.webmanifest`, `sw.js`
- `js/`: rf-math, touchstone, state, templates, generator, smith-canvas, rect-canvas, schematic, ui-components, fullscreen, ui-helpers, markers, templates-ui, compare-bar, resizers, generator-ui, feedback, app (main wiring)
- `scripts/test-math.mjs` (43 test sections), `scripts/bundle.mjs` (builds single-file `dist/smithlab.html`)
- `HISTORY.md`, `SPECIFICATION.md`

## Commands
- `node scripts/test-math.mjs && node scripts/bundle.mjs`
- Dev (ES modules): `python3 -m http.server` then open index.html
- PWA/offline needs localhost or https.

## Notes
- bundle.mjs MODULES list must stay topologically ordered; it strips import/export, so top-level names must be unique across modules.
- Modules get dependencies via `configureXxx({...})` called at the top of `initApp()` in app.js.

## Ideas
Port extension/de-embedding, stability K-factor, BW/notch readouts on rect plots, localStorage quota guard for large .s2p, generator targeting an .s1p load.

## Continue in a new chat
"Work on the SmithLab project in /home/antigravity/rf-plotter. Read README.md first. Task: ..."
