// Super Water Toon's look, ported to the WebGPU node shaders (TSL).
// Source: E:\Z Current Projects\Super Water\Super Water Toon (toon/js/toon-net.js, toon/js/toon-water.js,
// toon/js/toon-ground.js, pro/js/water-glsl.js). Same maths, same numbers, except:
//  - SCALE: our island is small, so every shore distance/depth/height is multiplied by SCALE before
//    it goes into the Super Water formulas (they were tuned for a bigger island).
//  - shore wave reach (env) is 60 -> 25 scaled metres instead of 95 -> 45, to fit our shore map.
//  - a sin-free hash (safe on phones) instead of fract(sin()).
//  - no FFT ocean, no boats/wake/rain/sky reflection (not in this small scene).
import * as THREE from 'three/webgpu';
import { lookColor } from './look.js';
import {
  Fn, vec2, vec3, vec4, float, fract, floor, dot, mix, smoothstep, exp, pow, max, min, clamp, sqrt,
  select, sin, cos, fwidth, texture, uniform
} from 'three/tsl';

export const SCALE = 1;   // real-size coast: the formulas are used as they are
export const shoreAmp = uniform(0.6);      // uShoreAmp
export const shorePeriod = uniform(6.5);   // uShorePeriod (seconds between shore waves)
export const shoreFoam = uniform(1.0);     // uShoreFoam (0 turns the foam off)

// Muted coastal colors in the original Sunny Isle palette roles.
export const PALETTE = {
  shallow: '#87cbbb', mid: '#489b9d', deep: '#315f78', far: '#789bac', crest: '#6eb7b2',
  sand: '#f6e2a8', grass: '#6cb44c',
};

// ---------- net picture (toon-net.js createNetTexture) ----------
function cellLayer(n, seed) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pts = [];
  for (let j = 0; j < n * n; j++) pts.push([0.15 + 0.7 * rnd(), 0.15 + 0.7 * rnd()]);
  return (x, y) => {
    const ci = Math.floor(x * n), cj = Math.floor(y * n);
    let d1 = 9, d2 = 9, d3 = 9;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const ii = ((ci + di) % n + n) % n, jj = ((cj + dj) % n + n) % n, q = pts[jj * n + ii];
      const dx = x * n - (ci + di + q[0]), dy = y * n - (cj + dj + q[1]);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { d3 = d2; d2 = d1; d1 = d; } else if (d < d2) { d3 = d2; d2 = d; } else if (d < d3) d3 = d;
    }
    return [d2 - d1, d3 - d1, d1];
  };
}
export function createNetTexture(size = 512) {
  const big = cellLayer(8, 11), small = cellLayer(20, 29);
  const data = new Uint8Array(size * size * 4);
  const c = (v) => Math.round(Math.min(Math.max(v, 0), 1) * 255);
  const T = Math.PI * 2;
  const bendX = (u, v) => 0.022 * Math.sin(T * (3 * u + 2 * v) + 1.3) + 0.012 * Math.sin(T * (7 * u - 5 * v) + 4.1) + 0.006 * Math.sin(T * (13 * u + 11 * v));
  const bendY = (u, v) => 0.022 * Math.sin(T * (-2 * u + 3 * v) + 2.2) + 0.012 * Math.sin(T * (5 * u + 7 * v) + 0.7) + 0.006 * Math.sin(T * (11 * u - 13 * v) + 3.0);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u0 = (x + 0.5) / size, v0 = (y + 0.5) / size;
    const u = u0 + bendX(u0, v0), v = v0 + bendY(u0, v0);
    const b = big(u, v), s = small(u0 + bendX(v0, u0) * 0.6, v0 + bendY(v0, u0) * 0.6), k = (y * size + x) * 4;
    data[k] = c(b[0] * 2); data[k + 1] = c(b[1] * 2); data[k + 2] = c(s[0] * 2); data[k + 3] = c(b[2] * 1.4);
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
const netTex = createNetTexture();

// ---------- noise (water-glsl.js NOISE_GLSL) ----------
export const wHash = Fn(([p]) => {
  const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
  p3.addAssign(dot(p3, p3.yzx.add(33.33)));
  return fract(p3.x.add(p3.y).mul(p3.z));
}).setLayout({ name: 'wHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
export const wNoise = Fn(([p]) => {
  const i = floor(p), f0 = fract(p);
  const f = f0.mul(f0).mul(f0.mul(-2.0).add(3.0));
  return mix(mix(wHash(i), wHash(i.add(vec2(1, 0))), f.x), mix(wHash(i.add(vec2(0, 1))), wHash(i.add(vec2(1, 1))), f.x), f.y);
}).setLayout({ name: 'wNoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
// smoothstep with the edges the other way round (GLSL smoothstep(a, b, x) with a > b)
export const rs = (a, b, x) => float(1).sub(smoothstep(b, a, x));

// ---------- net (toon-net.js TOON_NET_GLSL) ----------
// These bounds cover the coastal lagoon and its banks. The ocean and the inland waterhole
// use their own materials at the waterline.
export const lagoonBankMask = (p) => smoothstep(-87, -56, p.x).mul(rs(115, 90, p.x))
  .mul(smoothstep(109, 136, p.y)).mul(rs(278, 243, p.y));
export const LAGOON_SILT = lookColor('#a09576', '#b5a47c');
export const aaStep = (edge, x) => { const w = max(fwidth(x), 1e-4); return smoothstep(float(edge).sub(w), float(edge).add(w), x); };
export const netAt = (p, cell, t) => {
  const q0 = p.div(cell);
  const q = q0
    .add(vec2(wNoise(q0.mul(0.4).add(vec2(t.mul(0.11), 0))), wNoise(q0.mul(0.4).add(vec2(5.2, t.mul(-0.09))))).sub(0.5).mul(0.7))
    .add(vec2(wNoise(q0.mul(1.3).add(vec2(1.7, t.mul(0.2)))), wNoise(q0.mul(1.3).add(vec2(t.mul(-0.17), 8.1)))).sub(0.5).mul(0.3));
  return texture(netTex, q.div(8.0));
};
export const lightNet = (p, cell, t, width) => {
  const n = netAt(p, cell, t);
  const w = float(width).mul(wNoise(p.div(cell).mul(0.7).add(2.0)).mul(0.9).add(0.55));
  const line = float(1).sub(aaStep(w, n.r));
  const blob = float(1).sub(aaStep(w.mul(2.2), n.g));
  const fade = float(1).sub(smoothstep(0.06, 0.2, fwidth(n.r)));
  return max(line, blob).mul(fade);
};
// Shallow-water light patches from Super Water Toon, toon/js/toon-water.js.
export const shallowLightNet = (p, depth, shoreDistance, t) => {
  const patches = wNoise(p.mul(0.025).add(vec2(t.mul(0.01), 0))).mul(0.7)
    .add(wNoise(p.mul(0.09)).mul(0.3));
  const strength = rs(16, 4, depth).mul(smoothstep(-0.5, 1.0, shoreDistance))
    .mul(smoothstep(0.2, 0.65, patches)).mul(0.85);
  return lightNet(p, 2.6, t, 0.075).mul(strength);
};
export const foamFine = (p, n) => texture(netTex, p.div(0.55 * 20.0).add(n.ba.mul(0.05))).b;
export const foamLaceAt = (n, fine, amount) => {
  const a = clamp(amount, 0, 1);
  const big = float(1).sub(aaStep(a.mul(0.62).add(0.02), n.r));
  const small = float(1).sub(aaStep(a.mul(0.5), fine)).mul(smoothstep(0.45, 0.75, a));
  return max(big, small).mul(smoothstep(0.02, 0.12, amount));
};
export const foamLace = (p, amount, t) => { const n = netAt(p, 1.6, t.mul(0.5)); return foamLaceAt(n, foamFine(p, n), amount); };
export const scallop = (p, cell) => float(1).sub(texture(netTex, p.div(cell * 8.0)).a);

// ---------- shore waves (water-glsl.js SHORE_GLSL, Toon branch) ----------
export const shorePhase = (p, sd, t) => {
  const wob = wNoise(p.mul(0.012)).sub(0.5).mul(1.4).add(wNoise(p.mul(0.045).add(7.0)).sub(0.5).mul(0.35));
  return t.div(shorePeriod).add(sqrt(max(sd, 0).add(1)).mul(0.31)).add(wob);
};
const shoreEnv = (sd) => rs(60.0, 25.0, sd).mul(smoothstep(-1.0, -0.5, sd));
const setsAt = (p, t) => wNoise(p.mul(0.011).add(vec2(t.mul(0.021), t.mul(-0.013)))).mul(0.55).add(0.45);
const secsAt = (p, ph) => smoothstep(0.28, 0.62, wNoise(p.mul(0.03).add(vec2(ph.mul(0.29), ph.mul(-0.19)))));
// The slow-changing parts of a shore wave (x = phase, y = reach, z = wave sets, w = big/small wave),
// worked out once per corner of the mesh and handed to every pixel (vertexStage) instead of per pixel.
export const shoreBase = (p, sd, t) => {
  const ph = shorePhase(p, sd, t);
  return vec4(ph, shoreEnv(sd), setsAt(p, t), secsAt(p, ph));
};
const shoreA = (d, base) => {
  const shoal = clamp(pow(float(4).div(max(d, 0.8)), 0.35), 1.0, 1.8).mul(mix(0.45, 1.0, smoothstep(0.2, 1.4, d)));
  return shoreAmp.mul(base.y).mul(base.z).mul(shoal).mul(mix(0.12, 1.0, base.w));
};
const shoreShape = (f) => max(exp(f.mul(-4.5)), pow(smoothstep(0.78, 1.0, f), 2.0));
// height only (for moving the water surface up and down)
export const shoreWaveH = (d, base) => shoreA(d, base).mul(shoreShape(fract(base.x)).sub(0.18));
// x = height, y = foam 0..1
export const shoreWave = (p, d, t, base) => {
  const ph = base.x, f = fract(ph), env = base.y, sets = base.z, secs = base.w;
  const h = shoreA(d, base).mul(shoreShape(f).sub(0.18));
  const B = max(shoreAmp, 0.3);
  const pieces = smoothstep(0.25, 0.7, wNoise(p.mul(0.07).add(vec2(floor(ph.add(0.5)).mul(3.7), 0))));
  const thick = wNoise(p.mul(0.045).add(vec2(floor(ph).mul(2.3), 1.7))).mul(0.7).add(wNoise(p.mul(0.16).sub(t.mul(0.03))).mul(0.3));
  const surf = rs(B.mul(4.0).add(0.1), B.mul(0.9), d).mul(env);
  const c = select(f.greaterThan(0.5), f.sub(1.0), f)
    .sub(wNoise(p.mul(0.5).add(floor(ph.add(0.5)).mul(1.3))).sub(0.5).mul(0.07))
    .sub(wNoise(p.mul(1.7)).sub(0.5).mul(0.03));
  const lip = select(c.lessThan(0.0), smoothstep(-0.24, -0.01, c), exp(c.mul(-14.0)))
    .mul(rs(B.mul(5.6), B.mul(1.8), d)).mul(env).mul(sets).mul(mix(0.35, 1.0, pieces)).mul(1.3);
  const trail = exp(f.negate().mul(mix(5.0, 2.2, thick))).mul(surf).mul(mix(0.3, 1.0, pieces)).mul(mix(0.55, 1.15, thick));
  const old = exp(f.mul(-1.2)).mul(rs(B.mul(7.3), B.mul(1.35), d)).mul(env).mul(0.42)
    .mul(smoothstep(0.25, 0.65, wNoise(p.mul(0.08).add(vec2(floor(ph).mul(1.9), 4.0)))));
  const froth = surf.mul(0.22).mul(smoothstep(0.35, 0.8, wNoise(p.mul(0.25).add(t.mul(0.04)))));
  const edge = rs(0.7, 0.0, d).mul(0.4).mul(wNoise(p.mul(0.3).sub(t.mul(0.1))));
  const foam = clamp(max(lip, max(trail.mul(0.85).add(froth), old)).mul(mix(0.15, 1.0, secs)).add(edge), 0.0, 0.85).mul(shoreFoam);
  return vec2(h, foam);
};
const swashRun = (u) => select(u.lessThan(0.3), sin(u.div(0.3).mul(1.5708)), max(cos(u.sub(0.3).div(0.55).mul(1.5708)), 0.0));
// slow parts of the wash, worked out per mesh corner: x = phase, y = wave sets, z = big/small wave,
// w = how high the wet sand reaches (0..1 noise)
export const swashBase = (p, t) => {
  const ph = shorePhase(p, float(0), t);
  return vec4(ph, setsAt(p, t), secsAt(p, ph), wNoise(p.mul(0.03)).mul(0.6).add(0.7).add(wNoise(p.mul(0.12)).mul(0.15)));
};
// the wash on the sand (toon-ground.js toonSwash): x = metres behind the front (+ = under water),
// y = moving (0 = still), z = wet sand
export const toonSwash = (p, y, sd, slopeIn, t, base) => {
  const slope = max(slopeIn, 0.01);
  const ph = base.x, uu = fract(ph), r = swashRun(uu);
  const sets = base.y, secs = base.z;
  const top = shoreAmp.mul(0.7).add(0.15);
  const tongue = min(wNoise(p.mul(0.06).add(vec2(floor(ph).mul(5.31), 2.0))), wNoise(p.mul(0.1).add(vec2(-3.7, floor(ph).mul(2.9)))));
  const frontH = top.mul(sets).mul(r).mul(mix(0.45, 1.3, smoothstep(0.1, 0.7, tongue))).mul(mix(0.3, 1.0, secs));
  const behind = frontH.sub(y).div(slope).add(wNoise(p.mul(0.3).add(t.mul(0.2))).sub(0.5).mul(0.6));
  const moving = smoothstep(0.0, 0.05, uu).mul(float(1).sub(smoothstep(0.65, 0.9, uu)));
  const wetTop = top.mul(0.95).mul(base.w);
  const wet = rs(wetTop, top.mul(0.3), y);
  const k = rs(40.0, 25.0, sd).mul(smoothstep(-150.0, -140.0, sd));
  return vec3(behind.mul(k).sub(float(99).mul(k.oneMinus())), moving.mul(mix(0.4, 1.0, secs)), wet);
};
