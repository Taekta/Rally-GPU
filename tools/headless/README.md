# Headless test scripts

Used while building rally mode in a cloud session with no graphics card (software WebGPU, very slow).
On a PC with a real GPU you can simply open the game instead; these are kept for automated checks.

Start the dev server first: `npx vite --port 5310 --strictPort`.

- `multi.cjs shots.json` - opens the game and takes screenshots. `shots.json` is a list of `[name, js, waitMs]`:
  the js runs in the page (e.g. `__savanna.rally.start()`), then a screenshot `name.png` is saved after `waitMs`.
  Environment: `Q` query string (e.g. `?drive`), `W` / `H` viewport, `MOB=1` phone touch, `LS` JSON of localStorage values.
- `node tools/headless/jumps.cjs` drives all seven jump approaches with touch input, checks the landings, slow motion, boost and retry, and prints the results. Uses Playwright and the running server on port 5310. Set `CHROME_PATH` to use an installed browser in headless mode.
- `q.cjs` - runs a bit of code in the page and prints the result.
- `map.cjs` - draws a top-down map of the terrain and the stage.
- `concepts.cjs` + `gen.cjs` - measure the track concept routes and build `docs/track-concepts.html`.

Chromium flags for WebGPU without a GPU: `--enable-unsafe-webgpu --use-angle=vulkan --use-vulkan=swiftshader --enable-features=Vulkan,WebGPUService --ignore-gpu-blocklist`.
