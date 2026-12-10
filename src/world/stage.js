// The rally stage: one closed loop of about 3 km laid over the coast piece.
// Start / finish on the northern plain, west through the coastal dunes, a long run on the hard sand at the waterline,
// inland past the lagoon, a water splash through the creek, the southern plain and the boulder kopje, north up the
// shoulder of the lookout hill, down into the dry riverbed (wadi) and up its sandy floor, flat out across the salt pan,
// then home over a last jump.
// The ground is carved to the road here (coast.js calls buildStage with the land before the road), so the ground mesh,
// grass, trees, the walker and the car all read the same heights.
import * as THREE from 'three/webgpu';
import { ss } from '../noise.js';

export const HW = 4.6;            // half width of the packed road (m)
export const SHOULDER = 9;        // the road is blended into the land over this many metres past HW
const DS = 2;                     // centreline sample spacing (m)
const GRID_R = 30;                // the nearest-segment grid reaches this far from the centreline

// Waypoints. A point {z, d} sits on the beach: x is where the sand is d metres inland of the waterline.
const ROUTE = [
  [60, -330],                     // start / finish, heading west
  [-30, -318], [-100, -262], [-150, -222],
  { z: -185, d: 13 }, { z: -140, d: 12 }, { z: -95, d: 12 }, { z: -55, d: 13 }, { z: -18, d: 15 },
  { z: 22, d: 16 }, { z: 62, d: 14 }, { z: 100, d: 13 }, { z: 135, d: 15 },
  [-88, 195],                     // off the beach, west of the lagoon
  [-76, 236], [-70, 276],         // down to the creek: water splash
  [-48, 326], [40, 348], [140, 372], [235, 410], [330, 418],
  [420, 352], [446, 250], [440, 150], [412, 62], [372, -4],
  [345, -50],                     // drop into the wadi
  [395, -86], [428, -122], [456, -180],
  [440, -248],                    // out of the wadi, on to the salt pan
  [388, -302], [326, -352], [250, -392], [160, -372],
];
// kickers: [x, z, height]; each snaps to the nearest centreline point
const JUMPS = [[90, 359, 1.9], [438, 205, 1.6], [205, -386, 2.1], [112, -352, 1.5], [-60, 304, 1.3]];

export function buildStage(baseLand, creekDist) {
  // ---- centreline ----
  const pts = ROUTE.map((p) => {
    if (Array.isArray(p)) return new THREE.Vector3(p[0], 0, p[1]);
    let x = -500; while (x < 500 && baseLand(x, p.z).d < p.d) x += 0.5;
    return new THREE.Vector3(x, 0, p.z);
  });
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
  const L = curve.getLength(), N = Math.round(L / DS), ds = L / N;
  const sp = curve.getSpacedPoints(N); sp.pop();
  const px = new Float32Array(N), pz = new Float32Array(N), tx = new Float32Array(N), tz = new Float32Array(N);
  const nx = new Float32Array(N), nz = new Float32Array(N), kc = new Float32Array(N), hc = new Float32Array(N), base = new Float32Array(N);
  for (let i = 0; i < N; i++) { px[i] = sp[i].x; pz[i] = sp[i].z; }
  for (let i = 0; i < N; i++) {
    const a = (i + N - 1) % N, b = (i + 1) % N, dx = px[b] - px[a], dz = pz[b] - pz[a], l = Math.hypot(dx, dz);
    tx[i] = dx / l; tz[i] = dz / l; nx[i] = tz[i]; nz[i] = -tx[i];   // n = left of the direction of travel
  }
  for (let i = 0; i < N; i++) {   // signed curvature (1/m), smoothed a little
    const a = (i + N - 2) % N, b = (i + 2) % N;
    const ha = Math.atan2(tx[a], tz[a]), hb = Math.atan2(tx[b], tz[b]);
    let d = hb - ha; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    kc[i] = d / (4 * ds);
  }

  // ---- road height along the centreline: the land, smoothed, with a shallow ford through the creek ----
  for (let i = 0; i < N; i++) {
    let h = 0, n = 0;
    for (const l of [-3, 0, 3]) { h += baseLand(px[i] + nx[i] * l, pz[i] + nz[i] * l).h; n++; }
    h /= n;
    const dc = creekDist(px[i], pz[i]);
    const ford = ss(16, 5, dc);
    h = h + (-0.34 - h) * ford;          // 34 cm of water over the ford
    base[i] = ford > 0.5 ? h : Math.max(h, 0.5);   // never dip into the sea on the beach
  }
  const box = (src, r) => {
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) { let s = 0; for (let k = -r; k <= r; k++) s += src[(i + k + N) % N]; out[i] = s / (2 * r + 1); }
    return out;
  };
  let sm = box(box(box(base, 6), 4), 3);                    // about +-26 m
  for (let i = 0; i < N; i++) {                             // the ford stays flat and wet
    const dc = creekDist(px[i], pz[i]);
    sm[i] = sm[i] + (-0.34 - sm[i]) * ss(15, 8, dc);
  }
  sm = box(sm, 2);
  // kickers: a 20 m run-up, a sharp lip, a short steep back so the car flies off it
  const jumps = JUMPS.map(([x, z, ht]) => {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < N; i++) { const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    return { i: bi, s: bi * ds, h: ht, x: px[bi], z: pz[bi] };
  });
  const kick = (s) => {
    let add = 0;
    for (const j of jumps) {
      let u = s - j.s; u -= Math.round(u / L) * L;
      if (u > -22 && u <= 0) add += j.h * Math.pow((u + 22) / 22, 1.7);
      else if (u > 0 && u < 3.2) add += j.h * (1 - u / 3.2) ** 2;
    }
    return add;
  };
  for (let i = 0; i < N; i++) hc[i] = sm[i];

  // ---- grid: nearest centreline sample for every 2 m cell near the road ----
  const G = 513, gi = new Int32Array(G * G).fill(-1), gd = new Float32Array(G * G).fill(1e9);
  for (let i = 0; i < N; i++) {
    const ci = Math.round((px[i] + 512) / 2), cj = Math.round((pz[i] + 512) / 2), R = Math.ceil(GRID_R / 2) + 1;
    for (let j = Math.max(0, cj - R); j <= Math.min(G - 1, cj + R); j++) for (let k = Math.max(0, ci - R); k <= Math.min(G - 1, ci + R); k++) {
      const x = -512 + k * 2, z = -512 + j * 2, d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
      if (d < gd[j * G + k] && d < GRID_R * GRID_R) { gd[j * G + k] = d; gi[j * G + k] = i; }
    }
  }

  // exact position relative to the road: signed lateral offset (+ = left), distance along, centre height
  const at = { lat: 1e3, dist: 1e3, s: 0, i: -1, hc: 0, kick: 0 };
  function trackAt(x, z) {
    at.lat = at.dist = 1e3; at.i = -1;
    const ci = Math.round((x + 512) / 2), cj = Math.round((z + 512) / 2);
    if (ci < 0 || cj < 0 || ci >= G || cj >= G) return at;
    const k0 = gi[cj * G + ci]; if (k0 < 0) return at;
    let best = 1e9;
    for (let o = -3; o <= 2; o++) {
      const a = (k0 + o + N) % N, b = (a + 1) % N, vx = px[b] - px[a], vz = pz[b] - pz[a], vv = vx * vx + vz * vz;
      const t = Math.max(0, Math.min(1, ((x - px[a]) * vx + (z - pz[a]) * vz) / vv));
      const qx = px[a] + vx * t, qz = pz[a] + vz * t, d = Math.hypot(x - qx, z - qz);
      if (d < best) {
        best = d; at.i = a; at.s = (a + t) * ds; at.hc = hc[a] + (hc[b] - hc[a]) * t;
        at.lat = (-(x - qx) * vz + (z - qz) * vx) / Math.sqrt(vv) * -1;   // + = left of travel
      }
    }
    at.dist = best; at.kick = kick(at.s);
    return at;
  }

  // the land with the road cut in
  function carve(h, x, z) {
    const t = trackAt(x, z);
    if (t.i < 0 || t.dist > HW + SHOULDER + 2) return h;
    const a = t.dist, road = t.hc - 0.07 * Math.min(1, (a / HW) ** 2);
    const w = 1 - ss(HW + 0.8, HW + SHOULDER, a);
    let out = h + (road - h) * w;
    out += t.kick * (1 - ss(HW + 0.5, HW + 3.5, a));
    // low berm of thrown-out gravel / sand just off the packed road (not in the water)
    if (t.hc > 0.2) out += 0.28 * Math.exp(-(((a - HW - 1.5) / 0.9) ** 2));
    return out;
  }

  return { N, L, ds, px, pz, tx, tz, nx, nz, kc, hc, jumps, trackAt, carve, start: { x: px[0], z: pz[0], h: Math.atan2(tx[0], tz[0]) } };
}
