/* PC checks for the standalone toddler Bluey/Safari UI fixture.
 *
 * These checks use the existing dev server on port 5310 and an isolated
 * headless browser. They test the SIMULATED fixture adapter only: passing them
 * does not mean the real game engine is integrated and says nothing about
 * frame rate on a tablet or phone.
 *
 * Run:  node tools/kids-ui/check.cjs
 * Optional: KIDS_UI_URL=http://localhost:5310/tools/kids-ui/
 *           SHOTS_DIR=C:/some/folder (saves screenshots)
 */

const fs = require('fs');
const path = require('path');

let chromium;
const playwrightCandidates = [
  'playwright',
  'C:/Users/macie/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright',
];
for (const candidate of playwrightCandidates) {
  try { ({ chromium } = require(candidate)); break; } catch (_) { /* try next */ }
}
if (!chromium) {
  console.error('Playwright was not found. Run from the project folder where the existing headless checks run.');
  process.exit(2);
}

const BASE = process.env.KIDS_UI_URL || 'http://localhost:5310/tools/kids-ui/';
const CHROME = process.env.CHROME_PATH || (fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined);
const ROOT = path.resolve(__dirname, '../..');
const SHOTS_DIR = process.env.SHOTS_DIR || '';
if (SHOTS_DIR) fs.mkdirSync(SHOTS_DIR, { recursive: true });

const results = [];
let currentGroup = '';
function group(name) { currentGroup = name; console.log('\n[' + name + ']'); }
function record(name, ok, info, error) {
  results.push({ group: currentGroup, name, ok, info: info || '', error: error || '' });
  if (ok) console.log('PASS  ' + name + (info ? ' — ' + info : ''));
  else console.log('FAIL  ' + name + ' — ' + error);
}
async function check(name, fn) {
  try {
    const info = await fn();
    record(name, true, typeof info === 'string' ? info : (info ? JSON.stringify(info) : ''));
  } catch (err) {
    record(name, false, '', err && err.message ? err.message : String(err));
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || 'value') + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(browser, { width = 1280, height = 828, query = '', touch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(BASE + query, { waitUntil: 'networkidle' });
  await page.waitForSelector('.kids-ui');
  page._test = { context, errors, requests, lastClick: 0 };
  return page;
}
async function closePage(page) {
  const errors = page._test ? page._test.errors : [];
  if (page._test) await page._test.context.close();
  if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
}
function assertNoErrors(page) {
  const errors = page._test ? page._test.errors : [];
  if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
}

async function tap(page, selector) {
  const el = page.locator(selector).first();
  await el.waitFor({ state: 'visible' });
  const wait = Math.max(0, 380 - (Date.now() - page._test.lastClick));
  if (wait) await page.waitForTimeout(wait);
  const box = await el.boundingBox();
  assert(box, 'no bounding box for ' + selector);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  page._test.lastClick = Date.now();
}
async function mouseDownOn(page, selector) {
  const el = page.locator(selector).first();
  await el.waitFor({ state: 'visible' });
  const box = await el.boundingBox();
  assert(box, 'no bounding box for ' + selector);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  return box;
}
async function waitView(page, view, timeout = 6000) {
  await page.waitForSelector('.kids-ui[data-kids-view="' + view + '"]', { timeout });
}
const getState = (page) => page.evaluate(() => window.__kidsFixture.getState());
const getCalls = (page) => page.evaluate(() => window.__kidsFixture.getCalls());
const getInput = (page) => page.evaluate(() => window.__kidsFixture.getInput());
const getInputHistory = (page) => page.evaluate(() => window.__kidsFixture.getInputHistory());
const textOf = async (page, selector) => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim();
const shot = async (page, name) => {
  if (!SHOTS_DIR) return;
  await page.screenshot({ path: path.join(SHOTS_DIR, name + '.png') });
};

async function gotoBlueyCar(page, driverId, carId) {
  await waitView(page, 'home');
  await tap(page, '[data-action="mode"][data-mode="bluey"]');
  await page.waitForSelector('[data-kui-screen="bluey-driver"]');
  await tap(page, '[data-action="pick-driver"][data-id="' + driverId + '"]');
  await page.waitForSelector('[data-kui-screen="bluey-car"]');
  if (carId) {
    await tap(page, '[data-action="pick-car"][data-id="' + carId + '"]');
    await page.waitForSelector('[data-action="pick-car"][data-id="' + carId + '"][aria-pressed="true"]');
  }
}
async function startBluey(page, driverId, carId) {
  await gotoBlueyCar(page, driverId, carId);
  await tap(page, '[data-action="start-bluey"]');
  await waitView(page, 'play');
}
async function gotoPaused(page) {
  await tap(page, '[data-action="pause"]');
  await waitView(page, 'paused');
}

// ---------------------------------------------------------------------------
// CDP touch helpers for real multi-touch pointer events.

async function makeTouch(page) {
  const client = await page.context().newCDPSession(page);
  const send = (type, points) => client.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points === null ? [] : points.map((p, i) => ({ x: p.x, y: p.y, id: p.id != null ? p.id : i, radiusX: 4, radiusY: 4, force: 1 })),
  });
  return {
    start: (...points) => send('touchStart', points),
    move: (...points) => send('touchMove', points),
    end: () => send('touchEnd', null),
    cancel: () => send('touchCancel', null),
    detach: () => client.detach().catch(() => {}),
  };
}
async function centerOf(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  assert(box, 'no bounding box for ' + selector);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

// ---------------------------------------------------------------------------
// Layout audit for one screen: bounds, overlap, clipping, scrolling, hit-test.

async function auditLayout(page, label) {
  const result = await page.evaluate(() => {
    const visible = (el) => {
      if (!el || el.hidden) return false;
      const r = el.getBoundingClientRect();
      const c = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && c.display !== 'none' && c.visibility !== 'hidden';
    };
    const stageEl = document.getElementById('fixtureStage');
    const uiEl = document.querySelector('.kids-ui');
    const stage = stageEl.getBoundingClientRect();
    const ui = uiEl.getBoundingClientRect();
    const issues = [];
    const eps = 0.75;
    if (Math.abs(stage.left - ui.left) > eps || Math.abs(stage.top - ui.top) > eps || Math.abs(stage.width - ui.width) > eps || Math.abs(stage.height - ui.height) > eps) {
      issues.push('UI does not fill fixture stage');
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1 || document.documentElement.scrollHeight > window.innerHeight + 1) {
      issues.push('page scroll size overflows viewport');
    }
    if (window.scrollX !== 0 || window.scrollY !== 0) issues.push('page is scrolled');

    for (const sc of [...document.querySelectorAll('.kids-ui .kui-screen, .kids-ui .kui-overlay')].filter(visible)) {
      if (sc.scrollWidth > sc.clientWidth + 1) issues.push('horizontal overflow in ' + sc.className + ' (' + sc.scrollWidth + '>' + sc.clientWidth + ')');
      if (sc.scrollHeight > sc.clientHeight + 1) issues.push('vertical overflow in ' + sc.className + ' (' + sc.scrollHeight + '>' + sc.clientHeight + ')');
    }
    for (const d of [...document.querySelectorAll('.kids-ui .kui-dialog')].filter(visible)) {
      if (d.scrollWidth > d.clientWidth + 1) issues.push('dialog horizontal overflow (' + d.scrollWidth + '>' + d.clientWidth + ')');
      if (d.scrollHeight > d.clientHeight + 1) issues.push('dialog needs scrolling (' + d.scrollHeight + '>' + d.clientHeight + ')');
    }

    const rectOf = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const insideStage = (r) => r.left >= stage.left - eps && r.top >= stage.top - eps && r.right <= stage.right + eps && r.bottom <= stage.bottom + eps;
    const overlapArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

    const compact = stage.height < 450;
    const minAllowed = compact ? 30 : 42;
    const buttons = [...uiEl.querySelectorAll('button')].filter(visible).map((b) => ({
      el: b,
      r: rectOf(b),
      name: ((b.getAttribute('aria-label') || b.textContent || '')).trim().replace(/\s+/g, ' ').slice(0, 42),
    }));
    let minW = Infinity, minH = Infinity;
    for (const item of buttons) {
      const { r, name, el } = item;
      minW = Math.min(minW, r.width); minH = Math.min(minH, r.height);
      if (!insideStage(r)) issues.push('button outside stage: ' + name + ' (' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ')');
      if (r.width < minAllowed || r.height < minAllowed) issues.push('button too small: ' + name + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) issues.push('button content overflows: ' + name);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !el.contains(hit)) issues.push('button not hit-testable: ' + name + ' (hit ' + (hit ? (hit.className || hit.tagName) : 'nothing') + ')');
    }
    for (let i = 0; i < buttons.length; i++) {
      for (let j = i + 1; j < buttons.length; j++) {
        if (overlapArea(buttons[i].r, buttons[j].r) > 4) issues.push('buttons overlap: ' + buttons[i].name + ' / ' + buttons[j].name);
      }
    }

    const hud = [...uiEl.querySelectorAll('.kui-vs, [data-kui-stop-card], .kui-hud-pause, .kui-pause-btn, .kui-safari-badge')].filter(visible).map((el) => ({
      el, r: rectOf(el), name: el.className.replace(/\bkui-\b/g, '').trim(),
    }));
    for (const item of hud) {
      if (!insideStage(item.r)) issues.push('HUD element outside stage: ' + item.name);
    }
    for (let i = 0; i < hud.length; i++) {
      for (let j = i + 1; j < hud.length; j++) {
        if (overlapArea(hud[i].r, hud[j].r) > 4) issues.push('HUD elements overlap: ' + hud[i].name + ' / ' + hud[j].name);
      }
    }

    return {
      issues,
      view: uiEl.dataset.kidsView,
      stage: { w: Math.round(stage.width), h: Math.round(stage.height) },
      buttons: buttons.length,
      minButton: Number.isFinite(minW) ? Math.round(Math.min(minW, minH)) : 0,
      childrenOverflow: uiEl.scrollWidth > uiEl.clientWidth + 1 || uiEl.scrollHeight > uiEl.clientHeight + 1,
    };
  });
  if (result.childrenOverflow) result.issues.push('UI root overflows');
  if (result.issues.length) throw new Error(label + ' (' + result.view + ' ' + result.stage.w + 'x' + result.stage.h + '): ' + result.issues.join('; '));
  return result;
}

async function wheelDoesNotScroll(page) {
  const box = await page.locator('.kids-ui').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 360);
  await page.waitForTimeout(60);
  const s = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY, dx: document.documentElement.scrollTop, dy: document.body.scrollTop }));
  assert(s.x === 0 && s.y === 0 && s.dx === 0 && s.dy === 0, 'page scrolled after wheel: ' + JSON.stringify(s));
}

// ---------------------------------------------------------------------------
// Main check run.

(async () => {
  // Check the server first without starting a competing one.
  try {
    const res = await fetch(BASE, { method: 'GET' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
  } catch (err) {
    console.error('Cannot reach the existing fixture server at ' + BASE + ' (' + err.message + ').');
    console.error('Start the project server on port 5310 first (handoff: npm run dev) and run this script again.');
    process.exit(2);
  }

  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });

  // -------------------------------------------------------------------------
  group('Launcher and module isolation');

  await check('home shows two large picture choices, no 3D world, no model requests', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    try {
      await waitView(page, 'home');
      const info = await page.evaluate(() => ({
        modes: [...document.querySelectorAll('.kui-mode-card')].map((b) => ({ id: b.dataset.mode, label: b.querySelector('strong')?.textContent, pressed: b.getAttribute('aria-pressed'), img: b.querySelector('img')?.getAttribute('src') })),
        imagesLoaded: [...document.querySelectorAll('.kui-mode-card img')].every((im) => im.complete && im.naturalWidth > 0),
        canvases: document.querySelectorAll('canvas').length,
        simulated: window.__kidsFixture?.simulated === true,
        banner: document.querySelector('.fixture-banner')?.textContent || '',
        buttons: document.querySelectorAll('.kids-ui button').length,
        startCalls: window.__kidsFixture.getCalls().filter((c) => c.kind === 'start').length,
      }));
      eq(info.modes.length, 2, 'mode count');
      eq(info.modes[0].id, 'bluey', 'first mode');
      eq(info.modes[1].id, 'safari', 'second mode');
      assert(info.modes[0].label === 'Bluey' && info.modes[1].label === 'Safari', 'mode labels');
      assert(info.imagesLoaded, 'home pictures did not load');
      eq(info.canvases, 0, 'canvas count');
      assert(info.simulated && /simulated/i.test(info.banner), 'fixture is not clearly labelled simulated');
      eq(info.startCalls, 0, 'start calls from opening UI');
      eq(info.buttons, 3, 'home buttons (2 modes + Grown-ups)');
      const bad = page._test.requests.filter((u) => /\.(glb|gltf|bin)(\?|$)/i.test(u) || /\/cars\.json(\?|$)/i.test(u) || /\/src\/(main|rally|world)\//.test(u) || /\/models\//.test(u));
      assert(bad.length === 0, 'launcher requested engine assets: ' + bad.slice(0, 3).join(', '));
      // A wheel over the launcher must not scroll the page.
      await wheelDoesNotScroll(page);
      return '2 picture choices, 3 buttons, 0 canvases, 0 engine/model requests, wheel did not scroll';
    } finally { await closePage(page); }
  });

  await check('static: UI module imports only its own CSS (no renderer, car loader, terrain, animals or Rally)', async () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/kids/ui/kids-ui.js'), 'utf8');
    const imports = [...src.matchAll(/^\s*import\s+[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    assert(imports.length === 1 && imports[0] === './kids-ui.css', 'unexpected imports: ' + JSON.stringify(imports));
    assert(!/\bthree\b|three\/webgpu|src\/rally|src\/world|src\/main/.test(src.replace(/\/\/.*$/gm, '')), 'engine-like reference in UI module');
    const fixture = fs.readFileSync(path.join(ROOT, 'tools/kids-ui/fixture.js'), 'utf8');
    assert(!/\.(glb|gltf|bin)\b/.test(fixture), 'fixture catalog contains a model path');
    const html = fs.readFileSync(path.join(ROOT, 'tools/kids-ui/index.html'), 'utf8');
    const scripts = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/g)].map((m) => m[1]);
    assert(scripts.length === 1 && scripts[0] === './fixture.js', 'fixture HTML loads unexpected scripts: ' + JSON.stringify(scripts));
    return 'kids-ui.js import = ' + imports.join(', ') + '; fixture imports no models';
  });

  // -------------------------------------------------------------------------
  group('Bluey flow');

  await check('all six Bluey driver/car combinations send the right start payload and show runtime rival info', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    const combos = [];
    try {
      const catalog = await page.evaluate(() => window.__kidsFixture.catalog);
      const label = (kind, id) => {
        const list = kind === 'driver' ? catalog.bluey.drivers : catalog.bluey.cars;
        return list.find((x) => x.id === id).label;
      };
      const drivers = ['bluey', 'bingo'];
      const cars = ['bluey', 'black_pink_suv', 'purple_coupe'];
      let startTotal = 0, exitTotal = 0;
      for (const driverId of drivers) {
        for (const carId of cars) {
          await waitView(page, 'home');
          await gotoBlueyCar(page, driverId, carId);
          // Car thumbnail is the driver-specific one supplied by the catalog.
          const src = await page.locator('[data-action="pick-car"][data-id="' + carId + '"] img').getAttribute('src');
          assert(src.includes('kid-' + driverId + '-' + carId + '.webp'), 'driver-specific car thumbnail missing: ' + src);
          await tap(page, '[data-action="start-bluey"]');
          await waitView(page, 'loading');
          await waitView(page, 'play');
          const calls = await getCalls(page);
          const starts = calls.filter((c) => c.kind === 'start');
          const last = starts[starts.length - 1].payload;
          eq(JSON.stringify(last), JSON.stringify({ mode: 'bluey', driverId, carId }), 'start payload');
          startTotal++;
          eq(starts.length, startTotal, 'start call count');
          const state = await getState(page);
          eq(state.status, 'playing', 'engine status');
          eq(state.mode, 'bluey', 'engine mode');
          assert(state.rival && state.rival.driverId !== driverId, 'runtime rival missing or same driver');
          const hud = (await page.locator('.kui-vs').textContent()).replace(/\s+/g, ' ').trim();
          assert(hud.includes(label('driver', driverId)) && hud.includes(label('car', carId)), 'HUD missing chosen driver/car: ' + hud);
          assert(hud.includes(label('driver', state.rival.driverId)) && hud.includes(label('car', state.rival.carId)), 'HUD missing runtime rival: ' + hud);
          combos.push(driverId + '/' + carId + ' vs ' + state.rival.driverId + '/' + state.rival.carId);
          // Leave through Pause -> Home so every loop iteration starts clean.
          await gotoPaused(page);
          await tap(page, '[data-action="home"]');
          await waitView(page, 'home');
          exitTotal++;
          eq((await getCalls(page)).filter((c) => c.kind === 'exit').length, exitTotal, 'exit call count');
        }
      }
      return combos.join('; ');
    } finally { await closePage(page); }
  });

  await check('driver-first flow, Back navigation, and Start disabled until a car is picked', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    try {
      await tap(page, '[data-action="mode"][data-mode="bluey"]');
      await page.waitForSelector('[data-kui-screen="bluey-driver"]');
      const driverScreen = await page.evaluate(() => ({
        title: document.querySelector('#kui-step-title')?.textContent,
        drivers: [...document.querySelectorAll('[data-action="pick-driver"]')].map((b) => b.dataset.id),
        carsVisible: document.querySelectorAll('[data-action="pick-car"]').length,
      }));
      eq(driverScreen.title, "Who's driving?", 'driver title');
      eq(JSON.stringify(driverScreen.drivers), JSON.stringify(['bluey', 'bingo']), 'drivers listed first');
      eq(driverScreen.carsVisible, 0, 'cars before driver pick');
      await tap(page, '.kui-back');
      await waitView(page, 'home');
      await tap(page, '[data-action="mode"][data-mode="bluey"]');
      await page.waitForSelector('[data-kui-screen="bluey-driver"]');
      await tap(page, '[data-action="pick-driver"][data-id="bingo"]');
      await page.waitForSelector('[data-kui-screen="bluey-car"]');
      const before = await page.evaluate(() => ({
        kicker: document.querySelector('[data-kui-screen="bluey-car"] .kui-kicker')?.textContent,
        cars: [...document.querySelectorAll('[data-action="pick-car"]')].map((b) => ({ id: b.dataset.id, label: b.querySelector('.kui-pick-name')?.textContent, pressed: b.getAttribute('aria-pressed') })),
        startDisabled: document.querySelector('[data-action="start-bluey"]')?.disabled,
        selected: document.querySelectorAll('[data-action="pick-car"][aria-pressed="true"]').length,
      }));
      eq(before.kicker, 'Bingo', 'chosen driver shown on car screen');
      eq(JSON.stringify(before.cars.map((c) => c.id)), JSON.stringify(['bluey', 'black_pink_suv', 'purple_coupe']), 'three cars');
      eq(JSON.stringify(before.cars.map((c) => c.label)), JSON.stringify(['Orange 4x4', 'Pink SUV', 'Purple Coupe']), 'car labels');
      assert(before.startDisabled === true, 'Start should be disabled before picking a car');
      eq(before.selected, 0, 'selected car count before pick');
      await tap(page, '.kui-back');
      await page.waitForSelector('[data-kui-screen="bluey-driver"]');
      await tap(page, '[data-action="pick-driver"][data-id="bluey"]');
      await page.waitForSelector('[data-kui-screen="bluey-car"]');
      await tap(page, '[data-action="pick-car"][data-id="purple_coupe"]');
      const after = await page.evaluate(() => ({
        selected: [...document.querySelectorAll('[data-action="pick-car"][aria-pressed="true"]')].map((b) => b.dataset.id),
        startDisabled: document.querySelector('[data-action="start-bluey"]')?.disabled,
        startCalls: window.__kidsFixture.getCalls().filter((c) => c.kind === 'start').length,
      }));
      eq(JSON.stringify(after.selected), JSON.stringify(['purple_coupe']), 'selected car');
      eq(after.startDisabled, false, 'Start enabled after pick');
      eq(after.startCalls, 0, 'no start before Start pressed');
      return 'driver first: Bluey/Bingo -> 3 cars; Start disabled until selected; Back works both ways';
    } finally { await closePage(page); }
  });

  await check('rapid repeated Start taps call game.start once', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    try {
      await gotoBlueyCar(page, 'bluey', 'bluey');
      const c = await centerOf(page, '[data-action="start-bluey"]');
      await page.mouse.click(c.x, c.y);
      await page.mouse.click(c.x, c.y);
      await page.mouse.click(c.x, c.y);
      await page.mouse.click(c.x, c.y);
      await waitView(page, 'loading');
      await waitView(page, 'play');
      const starts = (await getCalls(page)).filter((x) => x.kind === 'start');
      eq(starts.length, 1, 'start calls after 4 rapid taps');
      return '4 rapid taps -> 1 start call, loading guarded';
    } finally { await closePage(page); }
  });

  // -------------------------------------------------------------------------
  group('Safari flow');

  await check('Safari shows exactly the 3 configured vehicles and starts the picked one (no driverId)', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    try {
      await tap(page, '[data-action="mode"][data-mode="safari"]');
      await page.waitForSelector('[data-kui-screen="safari-vehicle"]');
      const info = await page.evaluate(() => ({
        ids: [...document.querySelectorAll('[data-action="pick-safari"]')].map((b) => b.dataset.id),
        labels: [...document.querySelectorAll('[data-action="pick-safari"] .kui-pick-name')].map((x) => x.textContent),
        startDisabled: document.querySelector('[data-action="start-safari"]')?.disabled,
      }));
      eq(JSON.stringify(info.ids), JSON.stringify(['sample_1', 'sample_2', 'sample_3']), 'configured safari vehicles');
      eq(info.startDisabled, true, 'Start disabled before vehicle pick');
      await tap(page, '[data-action="pick-safari"][data-id="sample_2"]');
      await tap(page, '[data-action="start-safari"]');
      await waitView(page, 'loading');
      await waitView(page, 'play');
      const calls = await getCalls(page);
      const payload = calls.filter((c) => c.kind === 'start').pop().payload;
      eq(JSON.stringify(payload), JSON.stringify({ mode: 'safari', carId: 'sample_2' }), 'safari start payload');
      assert(!('driverId' in payload), 'safari payload must not carry driverId');
      const play = await page.evaluate(() => ({
        pads: document.querySelectorAll('.kui-pad').length,
        go: document.querySelectorAll('.kui-go').length,
        pause: !!document.querySelector('.kui-hud-pause'),
        badge: document.querySelector('[data-kui-safari-car]')?.textContent,
        stopCount: document.querySelector('.kui-stop-count')?.textContent,
        animal: document.querySelector('.kui-stop-animal')?.textContent,
      }));
      eq(play.pads, 0, 'safari steering pads');
      eq(play.go, 0, 'safari GO button');
      assert(play.pause, 'safari large pause control missing');
      eq(play.badge, 'Sample 2', 'safari badge');
      eq(play.stopCount, 'Stop 1 of 12', 'first stop count');
      eq(play.animal, 'Baboon', 'first animal');
      await gotoPaused(page);
      const pauseButtons = await page.evaluate(() => [...document.querySelectorAll('.kui-paused .kui-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
      eq(JSON.stringify(pauseButtons), JSON.stringify(['Go', 'Play again', 'Home']), 'safari pause actions');
      await tap(page, '[data-action="resume"]');
      await waitView(page, 'play');
      eq((await getCalls(page)).filter((c) => c.kind === 'resume').length, 1, 'resume call');
      return '3 configured choices; start=' + JSON.stringify(payload) + '; big Pause -> Go works; no steering controls';
    } finally { await closePage(page); }
  });

  await check('five configured Safari vehicles are supported and the 6th is ignored by the component', async () => {
    const page = await openPage(browser, { width: 1280, height: 828, query: '?vehicles=5' });
    try {
      await tap(page, '[data-action="mode"][data-mode="safari"]');
      await page.waitForSelector('[data-kui-screen="safari-vehicle"]');
      const ids = await page.evaluate(() => [...document.querySelectorAll('[data-action="pick-safari"]')].map((b) => b.dataset.id));
      eq(JSON.stringify(ids), JSON.stringify(['sample_1', 'sample_2', 'sample_3', 'sample_4', 'sample_5']), 'five configured vehicles');
      await tap(page, '[data-action="pick-safari"][data-id="sample_5"]');
      await tap(page, '[data-action="start-safari"]');
      await waitView(page, 'play');
      const payload = (await getCalls(page)).filter((c) => c.kind === 'start').pop().payload;
      eq(payload.carId, 'sample_5', 'fifth vehicle selected');
      eq(await page.locator('[data-kui-safari-car]').textContent(), 'Sample 5', 'badge for fifth vehicle');
      // Component cap: mount a throwaway copy with 6 configured vehicles in a blank root.
      const capped = await page.evaluate(async () => {
        const { mountKidsUI } = await import('/src/kids/ui/kids-ui.js');
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;inset:0;z-index:9999;';
        document.body.appendChild(host);
        const vehicles = Array.from({ length: 6 }, (_, i) => ({ id: 'v' + (i + 1), label: 'V' + (i + 1), thumbnail: '' }));
        let unsub = null;
        const game = {
          subscribe(fn) { fn({ status: 'idle', mode: null }); return () => { unsub = null; }; },
          start() { return Promise.resolve(true); },
        };
        const cleanup = mountKidsUI(host, {
          catalog: {
            modes: [{ id: 'bluey', label: 'Bluey' }, { id: 'safari', label: 'Safari' }],
            bluey: { drivers: [], cars: [] },
            safari: { vehicles },
            settings: [],
          },
          game,
        });
        host.querySelector('[data-action="mode"][data-mode="safari"]').click();
        const shown = [...host.querySelectorAll('[data-action="pick-safari"]')].map((b) => b.dataset.id);
        cleanup();
        host.remove();
        return shown;
      });
      eq(capped.length, 5, 'component Safari card cap');
      eq(JSON.stringify(capped), JSON.stringify(['v1', 'v2', 'v3', 'v4', 'v5']), 'component cap keeps first five');
      return '3 by default; 5 supported and startable; component caps a 6-entry catalog at 5';
    } finally { await closePage(page); }
  });

  await check('all 12 Safari stops show runtime animal, fact, stop count, Seen and Photo state; Play again/Home work', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    try {
      await tap(page, '[data-action="mode"][data-mode="safari"]');
      await page.waitForSelector('[data-kui-screen="safari-vehicle"]');
      await tap(page, '[data-action="pick-safari"][data-id="sample_1"]');
      await tap(page, '[data-action="start-safari"]');
      await waitView(page, 'play');
      await page.evaluate(() => { window.__safariHud = document.querySelector('.kui-play-safari'); });
      const seen = [];
      for (let n = 1; n <= 12; n++) {
        if (n > 1) {
          await page.evaluate(() => window.__kidsFixture.nextStop());
          await page.waitForFunction((num) => document.querySelector('[data-kui-stop-card]')?.dataset.stopNumber === String(num), n);
        }
        const st = await getState(page);
        const ui = await page.evaluate(() => ({
          count: document.querySelector('.kui-stop-count')?.textContent,
          animal: document.querySelector('.kui-stop-animal')?.textContent,
          fact: document.querySelector('.kui-stop-fact')?.textContent,
          seen: !!document.querySelector('[data-pill="seen"]'),
          photo: !!document.querySelector('[data-pill="photo"]'),
          number: document.querySelector('[data-kui-stop-card]')?.dataset.stopNumber,
          total: document.querySelector('[data-kui-stop-card]')?.dataset.stopTotal,
        }));
        eq(st.status, 'playing', 'status at stop ' + n);
        eq(st.mode, 'safari', 'mode at stop ' + n);
        eq(ui.number, String(n), 'data-stop-number');
        eq(ui.total, '12', 'data-stop-total');
        eq(ui.count, 'Stop ' + n + ' of 12', 'stop count text');
        eq(ui.animal, st.stop.animal, 'animal text at stop ' + n);
        eq(ui.fact, st.stop.fact, 'fact text at stop ' + n);
        eq(ui.seen, st.stop.seen, 'Seen pill at stop ' + n);
        eq(ui.photo, !!st.stop.photo, 'Photo pill at stop ' + n);
        seen.push(ui.animal + (ui.photo ? '*' : ''));
      }
      const sameHud = await page.evaluate(() => window.__safariHud === document.querySelector('.kui-play-safari'));
      assert(sameHud, 'Safari HUD was rebuilt between stops');
      // Advancing past stop 12 finishes the simulated tour.
      await page.evaluate(() => window.__kidsFixture.nextStop());
      await waitView(page, 'finished');
      const fin = await page.evaluate(() => ({
        title: document.querySelector('#kui-finished-title')?.textContent,
        summary: document.querySelector('.kui-result-text')?.textContent,
        buttons: [...document.querySelectorAll('.kui-finished .kui-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      }));
      eq(fin.title, 'Well done!', 'finished title');
      eq(fin.summary, 'You saw 12 animals.', 'finished summary from runtime');
      eq(JSON.stringify(fin.buttons), JSON.stringify(['Play again', 'Home']), 'finished buttons');
      await tap(page, '[data-action="retry"]');
      await waitView(page, 'play');
      eq((await getState(page)).stop.number, 1, 'Play again restarts at stop 1');
      eq((await getCalls(page)).filter((c) => c.kind === 'retry').length, 1, 'retry call count');
      await page.evaluate(() => window.__kidsFixture.finish());
      await waitView(page, 'finished');
      await tap(page, '[data-action="home"]');
      await waitView(page, 'home');
      eq((await getState(page)).status, 'idle', 'idle after Home');
      eq((await getCalls(page)).filter((c) => c.kind === 'exit').length, 1, 'exit call count');
      return '12 stops: ' + seen.join(', ') + ' (* = Photo pill); HUD node kept; played again and went Home';
    } finally { await closePage(page); }
  });

  // -------------------------------------------------------------------------
  group('Pause, finish, repeat taps and recovery');

  await check('Bluey Pause, Resume, Play again and Home use the adapter; no held controls in paused', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    try {
      await startBluey(page, 'bingo', 'black_pink_suv');
      await gotoPaused(page);
      const paused = await page.evaluate(() => ({
        title: document.querySelector('#kui-paused-title')?.textContent,
        buttons: [...document.querySelectorAll('.kui-paused .kui-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
        focused: document.activeElement?.getAttribute('data-action'),
        controls: document.querySelectorAll('.kui-pad, .kui-go').length,
      }));
      eq(paused.title, 'Paused', 'paused title');
      eq(JSON.stringify(paused.buttons), JSON.stringify(['Resume', 'Play again', 'Home']), 'paused buttons');
      eq(paused.focused, 'resume', 'primary dialog action focused');
      eq(paused.controls, 0, 'held controls hidden under pause overlay');
      await tap(page, '[data-action="retry"]'); // Play again from paused
      await waitView(page, 'loading');
      await waitView(page, 'play');
      eq((await getState(page)).status, 'playing', 'playing after Play again');
      eq((await getCalls(page)).filter((c) => c.kind === 'retry').length, 1, 'retry from paused');
      await gotoPaused(page);
      await tap(page, '[data-action="resume"]');
      await waitView(page, 'play');
      eq((await getCalls(page)).filter((c) => c.kind === 'resume').length, 1, 'resume count');
      await page.evaluate(() => window.__kidsFixture.finish('Great driving!'));
      await waitView(page, 'finished');
      const fin = await page.evaluate(() => ({
        title: document.querySelector('#kui-finished-title')?.textContent,
        summary: document.querySelector('.kui-result-text')?.textContent,
        buttons: [...document.querySelectorAll('.kui-finished .kui-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
        focused: document.activeElement?.getAttribute('data-action'),
      }));
      eq(fin.title, 'Well done!', 'finished title');
      eq(fin.summary, 'Great driving!', 'runtime summary');
      eq(JSON.stringify(fin.buttons), JSON.stringify(['Play again', 'Home']), 'finished buttons');
      eq(fin.focused, 'retry', 'Play again focused on finish');
      await tap(page, '[data-action="retry"]');
      await waitView(page, 'play');
      eq((await getCalls(page)).filter((c) => c.kind === 'retry').length, 2, 'retry from finished');
      await gotoPaused(page);
      await tap(page, '[data-action="home"]');
      await waitView(page, 'home');
      eq((await getCalls(page)).filter((c) => c.kind === 'exit').length, 1, 'Home uses exit');
      eq((await getState(page)).status, 'idle', 'engine idle after Home');
      return 'Pause/Resume/Play again/Home each called their adapter method once; dialog focus on primary';
    } finally { await closePage(page); }
  });

  await check('quick repeated taps on Play again and on Home do not double-fire or fall through to the new screen', async () => {
    const page = await openPage(browser, { width: 375, height: 840 });
    try {
      await startBluey(page, 'bluey', 'bluey');
      await page.evaluate(() => window.__kidsFixture.finish('Great driving!'));
      await waitView(page, 'finished');
      const retry = await centerOf(page, '[data-action="retry"]');
      await page.mouse.click(retry.x, retry.y);
      await page.mouse.click(retry.x, retry.y);
      await page.mouse.click(retry.x, retry.y);
      await waitView(page, 'loading');
      await waitView(page, 'play');
      eq((await getCalls(page)).filter((c) => c.kind === 'retry').length, 1, 'retry calls after 3 rapid taps');
      await page.waitForTimeout(380);
      await gotoPaused(page);
      const home = await centerOf(page, '.kui-paused [data-action="home"]');
      await page.mouse.click(home.x, home.y);
      await page.mouse.click(home.x, home.y);
      await page.mouse.click(home.x, home.y);
      await waitView(page, 'home');
      await page.waitForTimeout(420);
      const after = await page.evaluate(() => ({
        view: document.querySelector('.kids-ui').dataset.kidsView,
        status: window.__kidsFixture.getState().status,
        exits: window.__kidsFixture.getCalls().filter((c) => c.kind === 'exit').length,
        starts: window.__kidsFixture.getCalls().filter((c) => c.kind === 'start').length,
      }));
      eq(after.view, 'home', 'view after rapid Home taps');
      eq(after.status, 'idle', 'status after rapid Home taps');
      eq(after.exits, 1, 'exit calls after rapid Home taps');
      eq(after.starts, 1, 'starts unchanged after Home taps (no fall-through into a mode card)');
      return '3 rapid Play again taps -> 1 retry; 3 rapid Home taps at 375x812 -> 1 exit, stayed home';
    } finally { await closePage(page); }
  });

  await check('measured loading progress is shown when supplied; otherwise only a simple loading message', async () => {
    const plain = await openPage(browser, { width: 1280, height: 828 });
    try {
      await gotoBlueyCar(plain, 'bluey', 'bluey');
      await tap(plain, '[data-action="start-bluey"]');
      await waitView(plain, 'loading');
      const simple = await plain.evaluate(() => {
        const bar = document.querySelector('[data-kui-progress]');
        const num = document.querySelector('[data-kui-progress-num]');
        return {
          barHidden: !bar || bar.hidden,
          numHidden: !num || num.hidden || num.textContent === '',
          message: document.querySelector('[data-kui-loading-message]')?.textContent,
          spinner: !!document.querySelector('.kui-spinner'),
        };
      });
      assert(simple.barHidden && simple.numHidden, 'progress must be hidden when unmeasured');
      assert(/Getting the cars ready/.test(simple.message || ''), 'simple loading message missing');
      assert(simple.spinner, 'loading indicator missing');
      await waitView(plain, 'play');
    } finally { await closePage(plain); }

    const measured = await openPage(browser, { width: 1280, height: 828, query: '?loading=progress' });
    try {
      await gotoBlueyCar(measured, 'bluey', 'bluey');
      await tap(measured, '[data-action="start-bluey"]');
      await waitView(measured, 'loading');
      const values = [];
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const v = await measured.evaluate(() => {
          const bar = document.querySelector('[data-kui-progress]');
          const num = document.querySelector('[data-kui-progress-num]');
          const playing = document.querySelector('.kids-ui')?.dataset.kidsView === 'play';
          return { playing, hidden: !bar || bar.hidden, now: bar ? Number(bar.getAttribute('aria-valuenow')) : null, text: num ? num.textContent : '', width: bar?.querySelector('i')?.style.width };
        });
        if (v.playing) break;
        if (!v.hidden && v.text) values.push(v);
        await measured.waitForTimeout(40);
      }
      await waitView(measured, 'play');
      const nums = [...new Set(values.map((v) => v.now))];
      assert(nums.length >= 2, 'expected increasing measured progress values, saw ' + JSON.stringify(values));
      for (let i = 1; i < nums.length; i++) assert(nums[i] > nums[i - 1], 'progress not increasing: ' + nums.join(','));
      const badText = values.find((v) => v.text !== v.now + '%' || v.width !== v.now + '%');
      assert(!badText, 'progress bar width / percent mismatch: ' + JSON.stringify(badText));
      return 'unmeasured: hidden bar, simple message; measured: ' + nums.join('% -> ') + '%';
    } finally { await closePage(measured); }
  });

  await check('error screen: recoverable error offers Try again + Home and retry reaches playing', async () => {
    const page = await openPage(browser, { width: 1280, height: 828, query: '?scenario=error' });
    try {
      await gotoBlueyCar(page, 'bluey', 'bluey');
      await tap(page, '[data-action="start-bluey"]');
      await waitView(page, 'error');
      const err = await page.evaluate(() => ({
        role: document.querySelector('.kui-error')?.getAttribute('role'),
        title: document.querySelector('#kui-error-title')?.textContent,
        message: document.querySelector('#kui-error-text')?.textContent,
        detail: document.querySelector('.kui-error .kui-note')?.textContent,
        buttons: [...document.querySelectorAll('.kui-error .kui-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
        focused: document.activeElement?.getAttribute('data-action'),
      }));
      eq(err.title, 'Oops!', 'error title');
      eq(err.message, 'The cars could not start.', 'runtime error message');
      assert(/Simulated start failure/.test(err.detail || ''), 'error detail missing');
      eq(JSON.stringify(err.buttons), JSON.stringify(['Try again', 'Home']), 'recoverable error actions');
      eq(err.focused, 'retry', 'Try again focused');
      await tap(page, '[data-action="retry"]');
      await waitView(page, 'play');
      eq((await getCalls(page)).filter((c) => c.kind === 'retry').length, 1, 'retry call after error');
      eq((await getState(page)).status, 'playing', 'playing after retry');
      return 'scenario=error -> Oops + Try again/Home -> retry -> playing';
    } finally { await closePage(page); }
  });

  await check('error screen: unrecoverable error hides Try again; Home still exits; rejected start also recovers', async () => {
    const hard = await openPage(browser, { width: 1280, height: 828, query: '?scenario=hard-error' });
    try {
      await tap(hard, '[data-action="mode"][data-mode="safari"]');
      await hard.waitForSelector('[data-kui-screen="safari-vehicle"]');
      await tap(hard, '[data-action="pick-safari"][data-id="sample_1"]');
      await tap(hard, '[data-action="start-safari"]');
      await waitView(hard, 'error');
      const b = await hard.evaluate(() => [...document.querySelectorAll('.kui-error .kui-btn')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
      eq(JSON.stringify(b), JSON.stringify(['Home']), 'unrecoverable error buttons');
      await tap(hard, '[data-action="home"]');
      await waitView(hard, 'home');
      eq((await getState(hard)).status, 'idle', 'idle after Home from unrecoverable error');
    } finally { await closePage(hard); }

    const reject = await openPage(browser, { width: 1280, height: 828, query: '?scenario=reject' });
    try {
      await tap(reject, '[data-action="mode"][data-mode="safari"]');
      await reject.waitForSelector('[data-kui-screen="safari-vehicle"]');
      await tap(reject, '[data-action="pick-safari"][data-id="sample_2"]');
      await tap(reject, '[data-action="start-safari"]');
      await waitView(reject, 'loading');
      await waitView(reject, 'error');
      const txt = await textOf(reject, '.kui-error .kui-note');
      assert(/Simulated start rejection/.test(txt), 'rejected start detail missing: ' + txt);
      await tap(reject, '[data-action="retry"]');
      await waitView(reject, 'play');
      eq((await getState(reject)).mode, 'safari', 'mode after retry of rejected start');
      return 'hard-error: Home only; rejected start: error -> Try again -> playing';
    } finally { await closePage(reject); }
  });

  await check('actions follow adapter availability: missing retry/exit hides Play again/Home', async () => {
    const page = await openPage(browser, { width: 1280, height: 828, query: '?noretry=1&noexit=1' });
    try {
      await startBluey(page, 'bluey', 'bluey');
      await gotoPaused(page);
      const paused = await page.evaluate(() => [...document.querySelectorAll('.kui-paused .kui-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
      eq(JSON.stringify(paused), JSON.stringify(['Resume']), 'paused buttons without retry/exit');
      await tap(page, '[data-action="resume"]');
      await waitView(page, 'play');
      await page.evaluate(() => window.__kidsFixture.finish());
      await waitView(page, 'finished');
      const fin = await page.evaluate(() => ({
        buttons: document.querySelectorAll('.kui-finished .kui-btn').length,
        note: document.querySelector('.kui-finished .kui-note')?.textContent || '',
      }));
      eq(fin.buttons, 0, 'finished buttons without retry/exit');
      assert(/grown-up/.test(fin.note), 'no note for child when no action is available');
      return 'paused: Resume only; finished: no buttons + grown-up note';
    } finally { await closePage(page); }
  });

  // -------------------------------------------------------------------------
  group('Grown-ups settings');

  await check('Grown-ups ignores a short tap, opens on press-and-hold, toggles Sound via setSettings, closes with Escape', async () => {
    const page = await openPage(browser, { width: 1280, height: 828 });
    try {
      const box = await centerOf(page, '[data-action="adult-hold"]');
      // Short tap: hold 70 ms, release, wait past the hold threshold.
      await page.mouse.move(box.x, box.y);
      await page.mouse.down();
      await page.waitForTimeout(70);
      await page.mouse.up();
      await page.waitForTimeout(500);
      eq(await page.getAttribute('.kids-ui', 'data-kids-view'), 'home', 'view after short tap');
      // Real hold.
      await page.mouse.move(box.x, box.y);
      await page.mouse.down();
      await page.waitForTimeout(1130);
      await page.mouse.up();
      await waitView(page, 'adult');
      const adult = await page.evaluate(() => ({
        title: document.querySelector('#kui-adult-title')?.textContent,
        switches: [...document.querySelectorAll('.kui-setting-row')].map((b) => ({ id: b.dataset.id, label: b.textContent.replace(/\s+/g, ' ').trim(), checked: b.getAttribute('aria-checked') })),
        otherButtons: [...document.querySelectorAll('.kui-adult button')].filter((b) => !b.classList.contains('kui-setting-row')).map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
        focused: document.activeElement?.getAttribute('data-action'),
      }));
      eq(adult.title, 'Settings', 'adult title');
      eq(JSON.stringify(adult.switches), JSON.stringify([{ id: 'sound', label: 'Sound', checked: 'true' }]), 'approved settings only');
      eq(JSON.stringify(adult.otherButtons), JSON.stringify(['Done']), 'other adult buttons');
      eq(adult.focused, 'close-adult', 'Done focused when panel opens');
      await page.waitForTimeout(380);
      await tap(page, '[data-action="toggle-setting"][data-id="sound"]');
      const toggled = await page.evaluate(() => ({
        checked: document.querySelector('[data-action="toggle-setting"][data-id="sound"]')?.getAttribute('aria-checked'),
        calls: window.__kidsFixture.getCalls().filter((c) => c.kind === 'setSettings'),
        starts: window.__kidsFixture.getCalls().filter((c) => c.kind === 'start').length,
      }));
      eq(toggled.checked, 'false', 'sound switch after tap');
      eq(JSON.stringify(toggled.calls.pop().payload), JSON.stringify({ sound: false }), 'setSettings payload');
      eq(toggled.starts, 0, 'adult panel did not start a game');
      await page.keyboard.press('Escape');
      await waitView(page, 'home');
      return 'short tap ignored; 1.13 s hold opens; only Sound switch; setSettings({sound:false}); Escape closes';
    } finally { await closePage(page); }
  });

  // -------------------------------------------------------------------------
  group('Play controls and input reset (Bluey, real touch through CDP)');

  await check('held touch, two fingers, sliding outside, pointer cancellation and focus loss leave no stuck input', async () => {
    const page = await openPage(browser, { width: 1280, height: 828, touch: true });
    const touch = await makeTouch(page);
    try {
      await startBluey(page, 'bluey', 'purple_coupe');
      const left = await centerOf(page, '[data-hold="left"]');
      const right = await centerOf(page, '[data-hold="right"]');
      const go = await centerOf(page, '[data-hold="go"]');

      // 1. Held single touch.
      await touch.start({ x: left.x, y: left.y, id: 1 });
      await page.waitForTimeout(70);
      let v = await getInput(page);
      eq(JSON.stringify(v), JSON.stringify({ left: true, right: false, go: false }), 'single held touch');
      const heldVisual = await page.evaluate(() => ({
        cls: document.querySelector('[data-hold="left"]').classList.contains('kui-held'),
        pressed: document.querySelector('[data-hold="left"]').getAttribute('aria-pressed'),
      }));
      assert(heldVisual.cls && heldVisual.pressed === 'true', 'held visual state missing');
      await page.waitForTimeout(90);
      eq((await getInput(page)).left, true, 'still held after 160 ms');
      await touch.end();
      await page.waitForTimeout(70);
      eq(JSON.stringify(await getInput(page)), JSON.stringify({ left: false, right: false, go: false }), 'released after touch end');
      eq(await page.getAttribute('[data-hold="left"]', 'aria-pressed'), 'false', 'aria-pressed after release');

      // 2. Two fingers at once (left + GO), then release.
      await touch.start({ x: left.x, y: left.y, id: 1 }, { x: go.x, y: go.y, id: 2 });
      await page.waitForTimeout(90);
      v = await getInput(page);
      eq(JSON.stringify(v), JSON.stringify({ left: true, right: false, go: true }), 'two-finger touch');
      await touch.end();
      await page.waitForTimeout(70);
      eq(JSON.stringify(await getInput(page)), JSON.stringify({ left: false, right: false, go: false }), 'released after two-finger end');

      // 3. Sliding a finger outside the held control releases it.
      await touch.start({ x: right.x, y: right.y, id: 3 });
      await page.waitForTimeout(70);
      eq((await getInput(page)).right, true, 'right held before slide');
      const stageBox = await page.locator('#fixtureStage').boundingBox();
      const outside = { x: stageBox.x + stageBox.width / 2, y: stageBox.y + stageBox.height * 0.45 };
      await touch.move({ x: outside.x, y: outside.y, id: 3 });
      await page.waitForTimeout(90);
      eq((await getInput(page)).right, false, 'right still held after sliding outside');
      assert(!(await page.evaluate(() => document.querySelector('[data-hold="right"]').classList.contains('kui-held'))), 'held class stuck after slide outside');
      await touch.end();
      await page.waitForTimeout(50);

      // 4. Pointer cancellation releases.
      await touch.start({ x: left.x, y: left.y, id: 4 });
      await page.waitForTimeout(70);
      eq((await getInput(page)).left, true, 'left held before cancel');
      await touch.cancel();
      await page.waitForTimeout(90);
      eq(JSON.stringify(await getInput(page)), JSON.stringify({ left: false, right: false, go: false }), 'released after pointer cancel');

      // 5. Focus loss releases all inputs and cooperates with engine pause.
      await touch.start({ x: left.x, y: left.y, id: 5 }, { x: go.x, y: go.y, id: 6 });
      await page.waitForTimeout(90);
      eq(JSON.stringify(await getInput(page)), JSON.stringify({ left: true, right: false, go: true }), 'held before blur');
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await waitView(page, 'paused');
      await page.waitForTimeout(80);
      eq(JSON.stringify(await getInput(page)), JSON.stringify({ left: false, right: false, go: false }), 'released after window blur');
      const st = await getState(page);
      eq(st.status, 'paused', 'engine paused after focus loss');
      assert((await page.evaluate(() => document.querySelectorAll('.kui-held').length)) === 0, 'held visual left behind after blur');
      await touch.end().catch(() => {});

      // Resume, then an engine-side pause while holding also releases.
      await page.waitForTimeout(380);
      await tap(page, '[data-action="resume"]');
      await waitView(page, 'play');
      const left2 = await centerOf(page, '[data-hold="left"]');
      await touch.start({ x: left2.x, y: left2.y, id: 7 });
      await page.waitForTimeout(70);
      eq((await getInput(page)).left, true, 'held before engine pause');
      await page.evaluate(() => window.__kidsFixture.game.pause());
      await waitView(page, 'paused');
      await page.waitForTimeout(70);
      eq(JSON.stringify(await getInput(page)), JSON.stringify({ left: false, right: false, go: false }), 'released when engine state becomes paused');
      await touch.end().catch(() => {});

      // 6. Tab/app hidden (backgrounding) also releases held controls and asks the engine to pause.
      await page.waitForTimeout(380);
      await tap(page, '[data-action="resume"]');
      await waitView(page, 'play');
      const go2 = await centerOf(page, '[data-hold="go"]');
      await touch.start({ x: go2.x, y: go2.y, id: 8 });
      await page.waitForTimeout(70);
      eq((await getInput(page)).go, true, 'GO held before visibility hidden');
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await waitView(page, 'paused');
      await page.waitForTimeout(70);
      eq(JSON.stringify(await getInput(page)), JSON.stringify({ left: false, right: false, go: false }), 'released when tab becomes hidden');
      eq((await getState(page)).status, 'paused', 'engine paused when tab becomes hidden');
      await touch.end().catch(() => {});
      await page.evaluate(() => { delete document.visibilityState; });

      const history = await getInputHistory(page);
      const anyTrueAfterLastFalse = history.length && (history[history.length - 1].left || history[history.length - 1].right || history[history.length - 1].go);
      assert(!anyTrueAfterLastFalse, 'last input history entry still true');
      return 'single hold, two-finger hold, slide-out, touchCancel, blur->pause, engine pause, tab hidden: last input false, no .kui-held left';
    } finally { await touch.detach(); await closePage(page); }
  });

  // -------------------------------------------------------------------------
  group('Mounting, cleanup and repeated mounts');

  await check('repeated mount/unmount keeps one set of controls, one subscription, and releases input on cleanup', async () => {
    const page = await openPage(browser, { width: 1280, height: 828, touch: true });
    const touch = await makeTouch(page);
    try {
      eq(await page.evaluate(() => window.__kidsFixture.subscriberCount()), 1, 'initial subscribers');
      await startBluey(page, 'bluey', 'bluey');
      const go = await centerOf(page, '[data-hold="go"]');
      await touch.start({ x: go.x, y: go.y, id: 1 });
      await page.waitForTimeout(70);
      eq((await getInput(page)).go, true, 'GO held before remount');
      await page.evaluate(() => {
        const f = window.__kidsFixture;
        f.mountRaw(); // same root mounted again without explicit unmount: component must clean previous
      });
      await page.waitForTimeout(100);
      const after = await page.evaluate(() => ({
        uiCount: document.querySelectorAll('.kids-ui').length,
        subscribers: window.__kidsFixture.subscriberCount(),
        goButtons: document.querySelectorAll('.kui-go').length,
        padButtons: document.querySelectorAll('.kui-pad').length,
        ariaGo: document.querySelector('.kui-go')?.getAttribute('aria-pressed'),
        held: document.querySelectorAll('.kui-held').length,
        input: window.__kidsFixture.getInput(),
        inputLast: window.__kidsFixture.getInputHistory().slice(-1)[0],
        view: document.querySelector('.kids-ui').dataset.kidsView,
      }));
      eq(after.uiCount, 1, 'UI root count after remount');
      eq(after.subscribers, 1, 'subscribers after remount');
      eq(after.goButtons, 1, 'GO buttons after remount');
      eq(after.padButtons, 2, 'pad buttons after remount');
      eq(after.ariaGo, 'false', 'fresh GO aria-pressed');
      eq(after.held, 0, 'held visuals after remount');
      eq(JSON.stringify(after.input), JSON.stringify({ left: false, right: false, go: false }), 'input after remount cleanup');
      eq(JSON.stringify(after.inputLast), JSON.stringify({ left: false, right: false, go: false }), 'input bridge told released on cleanup');
      eq(after.view, 'play', 'remount reflects current engine state');
      await touch.end().catch(() => {});
      await touch.detach();

      // Explicit unmount removes the UI and unsubscribes; mounting again restores one copy.
      const gone = await page.evaluate(() => {
        const f = window.__kidsFixture;
        f.unmount();
        return { uiCount: document.querySelectorAll('.kids-ui').length, subscribers: window.__kidsFixture.subscriberCount(), mounted: f.isMounted() };
      });
      eq(gone.uiCount, 0, 'UI count after unmount');
      eq(gone.subscribers, 0, 'subscribers after unmount');
      eq(gone.mounted, false, 'isMounted after unmount');
      await page.evaluate(() => window.__kidsFixture.mountRaw());
      await page.waitForSelector('.kids-ui');
      const again = await page.evaluate(() => ({ uiCount: document.querySelectorAll('.kids-ui').length, subscribers: window.__kidsFixture.subscriberCount(), view: document.querySelector('.kids-ui').dataset.kidsView }));
      eq(again.uiCount, 1, 'UI count after mounting again');
      eq(again.subscribers, 1, 'subscribers after mounting again');
      eq(again.view, 'play', 'view after mounting again');
      await page.evaluate(() => window.__kidsFixture.unmount());
      return 'UI root 1, subscribers 1, GO 1, pads 2 after double mount; cleanup sent all-false input; unmount -> 0/0';
    } finally { await touch.detach().catch(() => {}); await closePage(page); }
  });

  // -------------------------------------------------------------------------
  group('Viewport sweep: tablet landscape/portrait, phones and small PC sizes');

  const VIEWPORTS = [
    { name: 'tablet-landscape', width: 1280, height: 828 }, // UI stage 1280x800
    { name: 'tablet-portrait', width: 800, height: 1308 }, // UI stage 800x1280
    { name: 'phone-landscape', width: 812, height: 403 },  // UI stage 812x375
    { name: 'phone-portrait', width: 375, height: 840 },   // UI stage 375x812
    { name: 'small-pc', width: 568, height: 348 },         // UI stage 568x320
  ];

  for (const vp of VIEWPORTS) {
    await check(vp.name + ' ' + vp.width + 'x' + (vp.height - 28) + ' stage: no clipped/overlapping buttons, no scrolling on all main screens', async () => {
      const evidence = [];
      const audit = async (page, label) => {
        const a = await auditLayout(page, label);
        evidence.push(label + ':' + a.buttons + 'btn/' + a.minButton + 'px');
        return a;
      };
      const page = await openPage(browser, { width: vp.width, height: vp.height });
      try {
        await waitView(page, 'home');
        await audit(page, 'home');
        await shot(page, vp.name + '-home');
        await wheelDoesNotScroll(page);

        await page.evaluate(() => {
          // real hold for the adult panel at this size
        });
        const adult = await centerOf(page, '[data-action="adult-hold"]');
        await page.mouse.move(adult.x, adult.y);
        await page.mouse.down();
        await page.waitForTimeout(1130);
        await page.mouse.up();
        await waitView(page, 'adult');
        await audit(page, 'adult');
        if (vp.name === 'tablet-landscape' || vp.name === 'phone-portrait') await shot(page, vp.name + '-adult');
        await page.keyboard.press('Escape');
        await waitView(page, 'home');
        await page.waitForTimeout(120);

        await tap(page, '[data-action="mode"][data-mode="bluey"]');
        await page.waitForSelector('[data-kui-screen="bluey-driver"]');
        await audit(page, 'driver');
        await tap(page, '[data-action="pick-driver"][data-id="bluey"]');
        await page.waitForSelector('[data-kui-screen="bluey-car"]');
        await audit(page, 'car-none');
        await tap(page, '[data-action="pick-car"][data-id="black_pink_suv"]');
        await page.waitForSelector('[data-action="pick-car"][aria-pressed="true"]');
        await audit(page, 'car-selected');
        if (vp.name === 'phone-portrait' || vp.name === 'phone-landscape' || vp.name === 'small-pc') await shot(page, vp.name + '-bluey-car');
        await tap(page, '[data-action="start-bluey"]');
        await waitView(page, 'loading');
        await audit(page, 'loading');
        await waitView(page, 'play');
        await audit(page, 'bluey-playing');
        if (vp.name === 'tablet-landscape' || vp.name === 'phone-landscape' || vp.name === 'phone-portrait' || vp.name === 'small-pc') await shot(page, vp.name + '-bluey-play');
        await wheelDoesNotScroll(page);
        await gotoPaused(page);
        await audit(page, 'bluey-paused');
        await page.evaluate(() => window.__kidsFixture.game.resume());
        await waitView(page, 'play');
        await page.waitForTimeout(400);
        await page.evaluate(() => window.__kidsFixture.finish('Great driving!'));
        await waitView(page, 'finished');
        await audit(page, 'bluey-finished');
        await tap(page, '[data-action="home"]');
        await waitView(page, 'home');

        await tap(page, '[data-action="mode"][data-mode="safari"]');
        await page.waitForSelector('[data-kui-screen="safari-vehicle"]');
        await audit(page, 'safari-3-choices');
        await tap(page, '[data-action="pick-safari"][data-id="sample_3"]');
        await tap(page, '[data-action="start-safari"]');
        await waitView(page, 'play');
        await page.waitForSelector('[data-kui-stop-card]');
        await audit(page, 'safari-playing');
        if (vp.name === 'tablet-portrait' || vp.name === 'tablet-landscape' || vp.name === 'phone-portrait' || vp.name === 'small-pc') await shot(page, vp.name + '-safari-play');
        await wheelDoesNotScroll(page);
        await gotoPaused(page);
        await audit(page, 'safari-paused');
        await page.evaluate(() => window.__kidsFixture.game.resume());
        await waitView(page, 'play');
        await page.waitForTimeout(400);
        await page.evaluate(() => window.__kidsFixture.forceError('The safari car could not drive on.', true));
        await waitView(page, 'error');
        await audit(page, 'error');
        if (vp.name === 'phone-portrait' || vp.name === 'small-pc') await shot(page, vp.name + '-error');
        await tap(page, '[data-action="home"]');
        await waitView(page, 'home');
        assertNoErrors(page);
      } finally {
        if (page._test && page._test.context) await page._test.context.close().catch(() => {});
      }

      // Five-choice Safari layout at the same size.
      const five = await openPage(browser, { width: vp.width, height: vp.height, query: '?vehicles=5' });
      try {
        await tap(five, '[data-action="mode"][data-mode="safari"]');
        await five.waitForSelector('[data-kui-screen="safari-vehicle"]');
        await audit(five, 'safari-5-choices');
        if (vp.name === 'tablet-portrait' || vp.name === 'phone-portrait' || vp.name === 'small-pc') await shot(five, vp.name + '-safari-5');
        await tap(five, '[data-action="pick-safari"][data-id="sample_4"]');
        await audit(five, 'safari-5-selected');
        assertNoErrors(five);
      } finally {
        await five._test.context.close().catch(() => {});
      }
      return evidence.join(', ');
    });
  }

  // -------------------------------------------------------------------------
  await browser.close();

  const failed = results.filter((r) => !r.ok);
  console.log('\n' + '='.repeat(72));
  console.log('UI FIXTURE CHECKS: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
  console.log('Scope: standalone UI fixture with a SIMULATED adapter only.');
  console.log('Not checked here: real engine integration, model loading, 30 FPS, any physical device or APK.');
  if (failed.length) {
    console.log('\nFailed:');
    for (const f of failed) console.log(' - [' + f.group + '] ' + f.name + ': ' + f.error);
    process.exitCode = 1;
  }
})().catch((err) => {
  console.error('Check script crashed:', err);
  process.exitCode = 2;
});
