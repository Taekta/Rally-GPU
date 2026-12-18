// Run with node tools/headless/jumps.cjs while the normal server is up.
// Uses a fresh context, no saved settings or screen grabs. CHROME_PATH is optional.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function check() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, headless: true, args: ['--enable-gpu', '--mute-audio']
  });
  try {
    const p = await browser.newPage({ viewport: { width: 812, height: 412 }, hasTouch: true, reducedMotion: 'no-preference' });
    const errors = [], models = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('request', req => { if (/\/cars\/.*\.glb$/.test(req.url())) models.push(req.url()); });
    await p.addInitScript(() => {
      localStorage.setItem('rallySettings', JSON.stringify({ mode: 'cpu', handling: 1, car: 'dirt2imp', fps: 0 }));
    });
    await p.goto('http://localhost:5310/?jump=wood', { waitUntil: 'commit' });
    await p.waitForFunction(() => window.__savanna?.rally.state === 'race' && !document.getElementById('boot'), null, { timeout: 120000 });
    assert.equal(models.length, 1, 'Jump links should skip loading rivals');
    assert.equal(await p.locator('#rBtns button:visible').count(), 1, 'Keep the driving HUD compact');
    await p.click('#rPauseB');
    assert.match(await p.locator('#rBack').innerText(), /retry jump/i);
    for (let i = 0; i < 4; i++) await p.click('#rPCam');
    assert.match(await p.locator('#rPCam').innerText(), /follow/i);
    await p.click('#rBack');
    const runs = await p.evaluate(async () => {
      const { rally: r } = window.__savanna;
      const { JUMP_SPOTS, roadAt } = await import('/src/world/coast.js');
      const runs = [];
      // Drive the same update path as real frames, independent of GPU speed.
      await window.__renderer.setAnimationLoop(null);
      const tick = () => r.update(1 / 60);
      const gas = on => document.getElementById('rGas').dispatchEvent(new PointerEvent(on ? 'pointerdown' : 'pointerup', { pointerId: 8 }));
      for (const id of ['wood', 'mesa', '1', '2', '3', '4', '5']) {
        const j = JUMP_SPOTS.find(jump => jump.id === id);
        if (runs.length) document.getElementById('rNextJump').click();
        if (!document.getElementById('rNextJump').textContent.includes(j.name)) throw Error('Wrong jump ' + id);
        for (let i = 0; i < 24; i++) tick();
        let rate = 1, boosted = false, suspension = false;
        const c = r.car;
        gas(true);
        for (let i = 0; i < 540 && !c.flight; i++) {
          tick();
          rate = Math.min(rate, r.timeScale);
          boosted ||= c.boost > 0;
          if (r.timeScale < 0.5 && !suspension) {
            const detail = c.g.getObjectByName('jump-suspension');
            suspension = !!detail?.visible && Number.isFinite(detail.geometry.boundingSphere?.radius);
          }
        }
        gas(false);
        if (!c.flight) throw Error('No landing at ' + id);
        const offset = roadAt(c.x, c.z).dist;
        for (let i = 0; i < 23; i++) tick();
        runs.push({ id, metres: +c.flight.distance.toFixed(2), offset: +offset.toFixed(2),
          tyres: c.contacts, rate, restored: r.timeScale === 1, boosted, suspension });
        if (c.g.getObjectByName('jump-suspension')?.visible) throw Error('Suspension stayed on after landing ' + id);
        document.getElementById('rPauseB').click();
        document.getElementById('rBack').click();
        tick();
        if (c.boost || c.flight || r.timeScale !== 1) throw Error('Retry retained jump state at ' + id);
      }
      // With slow motion disabled, repeat the same boosted launch at
      // full speed and check that no close-up geometry is drawn.
      document.getElementById('rPauseB').click();
      document.getElementById('rPVis').click();
      document.querySelector('#rVis [data-k=action] [data-v="0"]').click();
      document.getElementById('rVDone').click();
      document.getElementById('rResume').click();
      await r.startJump('3');
      for (let i = 0; i < 24; i++) tick();
      gas(true);
      for (let i = 0; i < 540 && !r.car.flight; i++) {
        tick();
        if (r.timeScale !== 1 || r.car.g.getObjectByName('jump-suspension')?.visible) throw Error('Unexpected action shot');
      }
      gas(false);
      if (!(r.car.flight?.distance > 35)) throw Error('Normal-speed jump failed');
      return runs;
    });
    console.table(runs);
    for (const run of runs) {
      assert.ok(run.metres > 5 && run.offset < 3.3 && run.tyres === 4 && run.restored, run.id);
      if (['wood', 'mesa', '3'].includes(run.id)) assert.ok(run.rate < 0.5, 'Missing action shot ' + run.id);
      if (run.rate < 0.5) assert.ok(run.suspension, 'Missing close-up suspension ' + run.id);
      assert.equal(run.boosted, run.id === '3', 'Unexpected boost state at ' + run.id);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });

