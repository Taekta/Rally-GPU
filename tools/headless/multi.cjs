// usage: node multi.cjs shots.json   ([[name, js, waitMs], ...])
const { chromium } = require('playwright');
(async () => {
  const shots = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu','--use-angle=vulkan','--use-vulkan=swiftshader','--enable-features=Vulkan,WebGPUService','--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +(process.env.W || 1280), height: +(process.env.H || 720) }, isMobile: !!process.env.MOB, hasTouch: !!process.env.MOB });
  if (process.env.LS) await p.addInitScript(s => { for (const [k, v] of Object.entries(JSON.parse(s))) localStorage.setItem(k, v); }, process.env.LS);
  const errs = [];
  p.on('console', m => { if (['error', 'warning'].includes(m.type())) errs.push(m.type() + ': ' + m.text().slice(0, 400)); else if (m.text().startsWith('LOG')) console.log(m.text()); });
  p.on('pageerror', e => errs.push('pageerror: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  await p.goto('http://localhost:5310/' + (process.env.Q || ''));
  await p.waitForFunction(() => window.__savanna, null, { timeout: 240000 });
  for (const [name, js, wait] of shots) {
    if (js) { try { const r = await p.evaluate(js); if (r !== undefined) console.log(name, 'eval:', JSON.stringify(r)); } catch (e) { console.log(name, 'EVAL ERR', e.message); } }
    await p.waitForTimeout(wait || 8000);
    await p.screenshot({ path: name + '.png', timeout: 120000 });
    console.log('shot', name);
  }
  console.log([...new Set(errs)].slice(0, 25).join('\n'));
  await b.close();
})();
