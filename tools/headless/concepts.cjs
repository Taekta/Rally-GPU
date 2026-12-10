const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:5310/src/style.css');
  const out = await p.evaluate(async () => {
    const m = await import('/src/world/coast.js'); const THREE = await import('/node_modules/three/build/three.webgpu.js');
    // map picture: 1 px = 2 m, 512 x 512
    const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), im = g.createImageData(N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -512 + i * 2, z = -512 + j * 2, o = m.landJ(x, z), h = m.heightJ(x, z), s = m.slopeJ(x, z);
      let c;
      if (h < 0) { const d = Math.min(1, -h / 8); c = o.fresh > .5 ? [96, 190, 172] : [118 - 60 * d, 196 - 70 * d, 214 - 40 * d]; }
      else if (o.pan > .5) c = [242, 238, 226];
      else if (o.wadi > .5) c = [232, 211, 166];
      else if (o.rock > .3) c = [170, 128, 100];
      else if (h < 2.2 + (o.d > 120 ? 0 : 1.2)) c = [238, 220, 178];
      else { const t = Math.min(1, (h - 3) / 20); c = [214 - 40 * t, 186 - 46 * t, 112 - 30 * t]; }
      const sh = 1 - Math.min(.35, s * .9); const k = (j * N + i) * 4; im.data.set([c[0] * sh, c[1] * sh, c[2] * sh, 255], k);
      if (h > 1 && Math.abs(((h % 3) + 3) % 3) < .09) im.data.set([c[0] * .82, c[1] * .82, c[2] * .82, 255], k);
    }
    g.putImageData(im, 0, 0);
    const surf = (x, z) => { const h = m.heightJ(x, z); if (h < -.28) return 'water'; const o = m.landJ(x, z); if (o.pan > .5) return 'pan'; if (o.wadi > .5) return 'wadi'; if (o.rock > .3) return 'rock'; if (h < 3.2) return 'sand'; return 'gravel'; };
    const beachX = (z, d) => { let x = -500; while (x < 500 && m.landJ(x, z).d < d) x += .5; return x; };
    const C = {
      stage: { closed: true, pts: null },
      coast: { closed: false, pts: [[-330, -330], [-262, -300], [-205, -252], [-176, -207], ...[-170, -130, -90, -50, -15, 25, 65, 105, 140].map(z => [beachX(z, 12), z]), [-112, 205], [-150, 252], [-196, 292], [-224, 340], [-236, 392]] },
      wadi: { closed: false, pts: [[505, -318], [468, -205], [425, -112], [345, -50], [250, -28], [150, 14], [62, 40], [8, 42]] },
      pan: { closed: true, pts: [[272, -340], [298, -398], [372, -416], [440, -384], [464, -322], [432, -268], [376, -296], [330, -262], [284, -282]] },
      hill: { closed: false, pts: [[458, 318], [418, 262], [446, 214], [392, 206], [416, 168], [368, 172], [384, 138], [336, 146]] },
    };
    const res = {};
    for (const [k, c] of Object.entries(C)) {
      let P;
      if (k === 'stage') { const S = m.STAGE; P = []; for (let i = 0; i < S.N; i++) P.push([S.px[i], S.pz[i]]); P.push(P[0]); }
      else { const cu = new THREE.CatmullRomCurve3(c.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), c.closed, 'centripetal'); P = cu.getSpacedPoints(Math.round(cu.getLength() / 4)).map(v => [v.x, v.z]); }
      let L = 0, climb = 0, prev = null, hs = [], mix = {}, hmin = 1e9, hmax = -1e9;
      for (const [x, z] of P) { const h = k === 'stage' ? m.heightJ(x, z) : Math.max(m.heightJ(x, z), -.3); if (prev) { const d = Math.hypot(x - prev[0], z - prev[1]); L += d; if (h > prev[2]) climb += h - prev[2]; const s = surf(x, z); mix[s] = (mix[s] || 0) + d; } hs.push([+L.toFixed(1), +h.toFixed(2)]); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); prev = [x, z, h]; }
      // corners sharper than 45 degrees over 20 m
      let tight = 0, last = -99; const step = 20;
      for (let i = 5; i < P.length - 5; i++) { const a = P[i - 5], b = P[i], c2 = P[i + 5]; const a1 = Math.atan2(b[0] - a[0], b[1] - a[1]), a2 = Math.atan2(c2[0] - b[0], c2[1] - b[1]); let d = Math.abs(a2 - a1); d = Math.min(d, 2 * Math.PI - d); if (d > .75 && i - last > 8) { tight++; last = i; } }
      const thin = P.filter((_, i) => i % 2 === 0).map(([x, z]) => [+((x + 512) / 2).toFixed(1), +((z + 512) / 2).toFixed(1)]);
      res[k] = { L: Math.round(L), climb: Math.round(climb), hmin: +hmin.toFixed(1), hmax: +hmax.toFixed(1), mix: Object.fromEntries(Object.entries(mix).map(([s, d]) => [s, Math.round(d)])), tight, path: thin, prof: hs.filter((_, i) => i % 3 === 0) };
    }
    res.jumps = m.STAGE.jumps.map(j => [+((j.x + 512) / 2).toFixed(1), +((j.z + 512) / 2).toFixed(1)]);
    res.map = cv.toDataURL('image/png');
    return res;
  });
  require('fs').writeFileSync('concepts.json', JSON.stringify(out));
  for (const k of ['stage', 'coast', 'wadi', 'pan', 'hill']) console.log(k, out[k].L, 'm climb', out[k].climb, 'h', out[k].hmin, out[k].hmax, 'tight', out[k].tight, JSON.stringify(out[k].mix));
  console.log('map bytes', out.map.length);
  await b.close();
})();
