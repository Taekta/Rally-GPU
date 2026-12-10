// top-down map of the coast heights (via the page, so the real modules run)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:5310/src/style.css');
  const url = await p.evaluate(async () => {
    const m = await import('/src/world/coast.js');
    const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), im = g.createImageData(N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -512 + i * 2, z = -512 + j * 2, o = m.landJ(x, z), h = m.heightJ(x, z), s = m.slopeJ(x, z);
      let c = h < 0 ? [60, 140, 200] : o.rock > .2 ? [150, 110, 90] : h < 2 ? [240, 220, 170] : [200 - h * 4, 180 - h * 3, 90];
      if (o.fresh > .5 && h < 0) c = [40, 170, 150];
      if (o.pan > .5) c = [245, 245, 235]; if (o.wadi > .5) c = [230, 200, 140]; if (o.lat < 4.6) c = h < 0 ? [0,90,255] : [200, 60, 40];
      const sh = 1 - Math.min(.5, s * 1.2); const k = (j * N + i) * 4; im.data.set([c[0] * sh, c[1] * sh, c[2] * sh, 255], k);
      if (h > 0 && Math.abs(h % 4) < .15) im.data.set([90, 80, 60, 255], k);
    }
    g.putImageData(im, 0, 0); g.fillStyle = '#000'; g.font = '11px sans-serif';
    for (let v = -400; v <= 400; v += 100) { g.fillText(v, (v + 512) / 2, 10); g.fillText(v, 0, (v + 512) / 2); }
    g.fillStyle='#ff0'; for (const j of m.STAGE.jumps) g.fillRect((j.x+512)/2-3,(j.z+512)/2-3,6,6); g.fillStyle='#0f0'; g.fillRect((m.STAGE.start.x+512)/2-4,(m.STAGE.start.z+512)/2-4,8,8); window.__L=m.STAGE.L; return cv.toDataURL();
  });
  console.log('L', await p.evaluate(()=>window.__L)); require('fs').writeFileSync('map.png', Buffer.from(url.split(',')[1], 'base64')); await b.close();
})();
