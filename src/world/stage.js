// The rally stage: one closed loop laid over the coast piece and, on the 2 km map, round the outside of the new land
// in the east (owner 2026-12-10: keep the long rally road, out of sight of the two Safari scenes).
// The Safari has its own track (SAFARI_ROUTE below): a faint two-rut bush track across the savanna, not
// carved into the ground, only painted and kept clear (owner 2026-12-10: "less traveled roads, more natural").
// Start / finish on the northern plain, west through the coastal dunes, a long run on the hard sand at the waterline,
// inland past the lagoon, a water splash through the creek, the southern plain and the boulder kopje, north up the
// shoulder of the lookout hill, down into the dry riverbed (wadi) and up its sandy floor, flat out across the salt pan,
// then home over a last jump.
// The ground is carved to the road here (coast.js calls buildStage with the land before the road), so the ground mesh,
// grass, trees, the walker and the car all read the same heights.
import * as THREE from 'three/webgpu';
import { ss } from '../noise.js';

export const HW = 3.3;            // half width of the packed road (m)
export const SHOULDER = 5.5;        // the road is blended into the land over this many metres past HW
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
  // the new land (2 km map): a wide sweep round the outside of the Safari area (south, east, north), well away from
  // the waterhole and the golden plain's giant acacia, then back to the old road above the wadi
  [420, 495], [540, 560], [680, 582], [820, 570], [925, 500], [965, 380], [972, 230], [972, 90], [970, -60],
  [958, -200], [890, -275], [780, -295], [670, -255], [590, -165], [540, -60], [480, 35],
  [412, 62], [372, -4],
  [345, -50],                     // drop into the wadi
  [395, -86], [428, -122], [456, -180],
  [440, -248],                    // out of the wadi, on to the salt pan
  [388, -302], [326, -352], [250, -392], [160, -372],
];
// Start in the south, follow the western plains past the lagoon, and cross the open north.
// Come down to the giant acacia and the north bank, then return through the salt pan and kopje
// to the south bank. The track crosses the rally road at intervals, with its own ruts between crossings.
export const SAFARI_ROUTE = [
  [550, 746], [393, 790], [215, 813], [40, 762], [-54, 650], [-66, 492], [-18, 390], [63, 342],
  [102, 249], [125, 120], [154, -40], [157, -206], [92, -359], [32, -490], [-47, -622], [-91, -786],
  [-15, -904], [143, -936], [316, -911], [498, -869], [668, -784], [805, -799], [923, -736],
  [942, -573], [891, -427], [802, -302], [766, -191], [775, -63], [769, 57], [865, 110], [908, 218],
  [886, 294], [828, 306], [783, 253], [730, 255], [621, 242], [556, 141], [559, 9], [528, -130],
  [547, -269], [548, -426], [505, -582], [396, -637], [290, -565], [262, -399], [282, -242],
  [265, -82], [242, 78], [232, 220], [188, 333], [227, 461], [385, 514], [520, 475],
  [635, 422], [747, 410], [851, 472], [891, 608], [813, 737], [684, 795],
];
// Stop markers are points on the bush track. Wildlife on a nearby bend belongs to its own marker.
export const SAFARI_SIGHTINGS = [
  ['ostrich', 40, 762], ['flamingo', 112, 171], ['zebra', 66, -425], ['leopard', -15, -904],
  ['lion', 498, -869], ['gazelle', 942, -573], ['giraffe', 773, -49], ['alligator', 704, 251],
  ['rhino', 550, -315], ['baboon', 271, -335], ['elephant', 203, 385], ['hippo', 731, 410],
];
// In driving order. Rise, approach, level deck, run-out (metres), and CPU approach speed (m/s).
const JUMPS = [
  ['Crossing crest', 7, 342, 1.95, 21, 0, 27, 34],
  ['Kopje rise', 100, 361, 2.65, 25, 0, 32, 37],
  ['East tabletop', 972, 160, 3.85, 29, 10, 34, 44],
  ['Pan drop', 188, -381, 2.55, 24, 0, 30, 36],
  ['Home stretch', 117, -354, 1.7, 19, 0, 18, 32],
];

// A separate, open trail. Its ends fade into the plain instead of closing over a cliff.
export const MESA_ROUTE = [
  [748, -1530], [684, -1518], [624, -1493], [605, -1465], [605, -1430], [605, -1400],
  [605, -1350], [603, -1328], [589, -1302], [560, -1268], [559, -1209], [610, -1140], [620, -1070],
];
export const MESA_JUMPS = [['Red gates', 605, -1398, 3.5, 25, 0, 38, 38]];
export const TIMBER = { name: 'Timber launch', id: 'wood', x: 984, z: -6, h: 3.65, run: 24, half: 3.8 };

export function buildStage(baseLand, creekDist, half = 512, route = ROUTE, jumpList = JUMPS, trail = null) {
  const ox = trail?.x ?? 0, oz = trail?.z ?? 0;
  // ---- centreline ----
  const pts = route.map((p) => {
    if (Array.isArray(p)) return new THREE.Vector3(p[0], 0, p[1]);
    let x = -500; while (x < 500 && baseLand(x, p.z).d < p.d) x += 0.5;
    return new THREE.Vector3(x, 0, p.z);
  });
  const curve = new THREE.CatmullRomCurve3(pts, !trail, 'centripetal');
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
    for (const l of [-HW * 0.65, 0, HW * 0.65]) { h += baseLand(px[i] + nx[i] * l, pz[i] + nz[i] * l).h; n++; }
    h /= n;
    const dc = creekDist(px[i], pz[i]);
    const ford = ss(16, 5, dc);
    h = h + (-0.34 - h) * ford;          // 34 cm of water over the ford
    // Keep the trail on a continuous grade through the two rock outcrops.
    if (trail) {
      const z = pz[i];
      const grade = 25.8 - (z + 1440) * 0.073;
      h += (grade - h) * ss(-1505, -1452, z) * ss(-1275, -1312, z);
    }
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
  // A convex face loads the springs, then the road falls away gradually.
  const jumps = jumpList.map(([name, x, z, ht, run, top, down, speed], index) => {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < N; i++) { const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    return { name, id: trail ? 'mesa' : String(index + 1), run, top, down, speed, i: bi, s: bi * ds, h: ht, x: px[bi], z: pz[bi] };
  });
  const kick = (s) => {
    let add = 0;
    for (const j of jumps) {
      let u = s - j.s; u -= Math.round(u / L) * L;
      if (u > -j.run && u <= 0) add += j.h * ((u + j.run) / j.run) ** 1.85;
      else if (u > 0 && u < j.top + j.down) add += j.h * (1 - ss(j.top, j.top + j.down, u));
    }
    return add;
  };
  for (let i = 0; i < N; i++) hc[i] = sm[i];

  // ---- grid: nearest centreline sample for every 2 m cell near the road ----
  const G = half + 1, gi = new Int32Array(G * G).fill(-1), gd = new Float32Array(G * G).fill(1e9);
  for (let i = 0; i < N; i++) {
    const ci = Math.round((px[i] - ox + half) / 2), cj = Math.round((pz[i] - oz + half) / 2), R = Math.ceil(GRID_R / 2) + 1;
    for (let j = Math.max(0, cj - R); j <= Math.min(G - 1, cj + R); j++) for (let k = Math.max(0, ci - R); k <= Math.min(G - 1, ci + R); k++) {
      const x = ox - half + k * 2, z = oz - half + j * 2, d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
      if (d < gd[j * G + k] && d < GRID_R * GRID_R) { gd[j * G + k] = d; gi[j * G + k] = i; }
    }
  }

  // exact position relative to the road: signed lateral offset (+ = left), distance along, centre height
  const at = { lat: 1e3, dist: 1e3, s: 0, i: -1, hc: 0, kick: 0 };
  function trackAt(x, z) {
    at.lat = at.dist = 1e3; at.kick = 0; at.i = -1;
    const ci = Math.round((x - ox + half) / 2), cj = Math.round((z - oz + half) / 2);
    if (ci < 0 || cj < 0 || ci >= G || cj >= G) return at;
    const k0 = gi[cj * G + ci]; if (k0 < 0) return at;
    let best = 1e9;
    for (let o = -3; o <= 2; o++) {
      if (trail && (k0 + o < 0 || k0 + o >= N - 1)) continue;
      const a = (k0 + o + N) % N, b = (a + 1) % N, vx = px[b] - px[a], vz = pz[b] - pz[a], vv = vx * vx + vz * vz;
      const t = Math.max(0, Math.min(1, ((x - px[a]) * vx + (z - pz[a]) * vz) / vv));
      const qx = px[a] + vx * t, qz = pz[a] + vz * t, d = Math.hypot(x - qx, z - qz);
      if (d < best) {
        best = d; at.i = a; at.s = (a + t) * ds; at.hc = hc[a] + (hc[b] - hc[a]) * t;
        at.lat = (-(x - qx) * vz + (z - qz) * vx) / Math.sqrt(vv) * -1;   // + = left of travel
      }
    }
    if (trail) best += 36 * (1 - ss(12, 55, Math.min(at.s, L - at.s)));
    if (trail && best > Math.abs(at.lat)) at.lat = (at.lat < 0 ? -1 : 1) * best;
    at.dist = best; at.kick = kick(at.s);
    return at;
  }

  // the land with the road cut in
  function carve(h, x, z, t = trackAt(x, z)) {
    if (t.i < 0 || t.dist > HW + SHOULDER + 2) return h;
    const a = t.dist, road = t.hc - 0.055 * Math.min(1, (a / HW) ** 2);
    const w = 1 - ss(HW + 0.45, HW + SHOULDER, a);
    let out = h + (road - h) * w;
    out += t.kick * (1 - ss(HW + 0.65, HW + 7.3, a));
    // low berm of thrown-out gravel / sand just off the packed road (not in the water)
    if (t.hc > 0.2) out += 0.13 * Math.exp(-(((a - HW - 0.85) / 0.64) ** 2));
    return out;
  }

  return { N, L, ds, px, pz, tx, tz, nx, nz, kc, hc, jumps, trackAt, carve, start: { x: px[0], z: pz[0], h: Math.atan2(tx[0], tz[0]) } };
}
