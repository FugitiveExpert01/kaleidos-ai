# latentiq.co.uk

The Latentiq website: plain HTML, CSS and ES modules on GitHub Pages. There is no build step. Merging to `main` publishes.

## Run it

`python3 -m http.server` in this folder, then open http://localhost:8000. Opening the files directly won't load the 3D, because browsers block modules on `file://`.

## How it works

- `js/engine.js` draws up to 331,776 points with Three.js. A compute shader stores a position, velocity, colour and noise level for each one. It uses WebGPU, or WebGL 2 where WebGPU is missing.
- `js/site.js` decides which picture is showing and where. Any `[data-plate="name"]` element marks a picture's place in the layout, and `PLATES` in that file says what the points do there. `SHOTS` holds the ad's cut lengths, captions and page colours.
- If WebGPU fails, the page tries WebGL, then falls back to the `<img>` inside each plate. Visitors who ask for reduced motion get the stills straight away.
- Slow machines drop to fewer points automatically.

Add `?webgl` to force WebGL, or `?points=768`, `576`, `432` or `320` to pin the grid width.

## Change the pictures

`assets/frames.webp` and `assets/depth.webp` are 3 by 3 atlases built by `tools/build_atlas.py`. The tile order is `SLOT` in `js/engine.js`; each tile's nearest and furthest distance is `RANGE`. Keep `assets/stills/` in step, since those are the fallbacks.

## Vendored

- `js/vendor/three-0.187.0.js`: only the parts of Three.js the engine uses, bundled with esbuild (MIT).
- `assets/fonts/mona-sans.woff2`: Mona Sans (SIL Open Font License).
