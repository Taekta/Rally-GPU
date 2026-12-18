// The shared 4,096 m square. The original coast and driving routes sit at its centre.
// A sandy bay, a rocky headland with sea stacks in the north, dunes behind the beach, a creek and
// a sheltered lagoon in the south, a sand islet in the bay, and a savanna plain with a lookout
// hill inland. Heights are worked out once on a 2 m grid; the ground and sea meshes, the walker and
// the trees all read that grid, so they always agree.
import * as THREE from 'three/webgpu';
import { vec2, vec3, smoothstep, mix, time, uniform } from 'three/tsl';
import { noiseJ, fbmJ, ss, fbmT } from '../noise.js';
import { buildStage, SAFARI_ROUTE, MESA_ROUTE, MESA_JUMPS, TIMBER } from './stage.js';
import { lookVector } from './look.js';

import { CORE, outerLand } from './highlands.js';

export const HALF = CORE * 2, CELL = 2, GN = 2 * HALF / CELL + 1;
export const CLIFF_DETAIL = { minX: -512, minZ: -512, maxX: -128, maxZ: -256, step: 1 };

const smax = (a, b, k) => { const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (a - b) / k)); return b + (a - b) * h + k * h * (1 - h); };
function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
  segDist.t = t;
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}

// The points follow the headland's edge clockwise from the exposed western tip.
const HEADLAND = [
  [-454, -378], [-440, -398], [-409, -416], [-378, -414], [-350, -400],
  [-297, -382], [-246, -356], [-192, -349], [-144, -324], [-149, -293],
  [-183, -275], [-228, -281], [-270, -286], [-311, -304], [-340, -299],
  [-360, -320], [-382, -309], [-398, -329], [-424, -321], [-438, -345],
];

// Independent bases and offset crests create the leaning stacks and the clefts between them.
export const STACKS = [
  { center: [-475, -397], top: 25, strike: 0.42, edge: [
    [-494, -400], [-484, -418], [-467, -415], [-456, -401], [-467, -385], [-485, -385],
  ] },
  { center: [-490, -349], top: 15, strike: -0.92, edge: [
    [-505, -348], [-500, -360], [-489, -366], [-471, -352], [-474, -341], [-491, -336],
  ] },
  { center: [-445, -439], top: 21, strike: 1.24, edge: [
    [-458, -449], [-445, -455], [-430, -444], [-430, -435], [-445, -425], [-457, -429],
  ] },
  { center: [-489, -440], top: 10, strike: -0.31, edge: [
    [-500, -437], [-497, -448], [-487, -451], [-480, -443], [-478, -433], [-490, -431],
  ] },
];

export function stoneEdge(x, z, shape) {
  let inside = false;
  let nearest = Infinity;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, az] = shape[j], [bx, bz] = shape[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const rx = x - ax - dx * t, rz = z - az - dz * t;
    nearest = Math.min(nearest, rx * rx + rz * rz);
    if ((az > z) !== (bz > z) && x < ax + (z - az) * dx / dz) inside = !inside;
  }
  return Math.sqrt(nearest) * (inside ? 1 : -1);
}

const CREEK = [[-230, 304], [-118, 292], [-62, 264], [-24, 230], [4, 198]];
// The lagoon widens gradually from its southwest inlet into an uneven basin with two shallow coves.
const LAGOON_BANK = [
  [-68, 268], [-61, 250], [-57, 230], [-44, 221], [-47, 205], [-41, 186],
  [-23, 163], [-4, 150], [15, 153], [31, 146], [49, 151], [66, 163],
  [74, 178], [70, 190], [54, 198], [37, 196], [23, 208], [21, 223],
  [27, 236], [17, 248], [0, 253], [-15, 244], [-31, 243], [-47, 253], [-58, 269],
];
const LAGOON = LAGOON_BANK.flatMap(([x, z], i) => {
  const [nextX, nextZ] = LAGOON_BANK[(i + 1) % LAGOON_BANK.length];
  const dx = nextX - x, dz = nextZ - z;
  return [[x + dx * 0.18, z + dz * 0.18], [x + dx * 0.82, z + dz * 0.82]];
});
const ISLET = [-178, 112];
export const HILL = [330, 140];
// Rally terrain (2026-12-10): a dry sandy riverbed winding down to the bay, a white salt pan in the north-east,
// and a granite boulder kopje in the south-east.
export const WADI = [[530, -340], [468, -205], [425, -112], [345, -50], [250, -28], [150, 14], [62, 40], [-12, 42]];
export const PAN = [362, -338, 96, 70];
export const PAN_H = 10.6;
export const KOPJE = [268, 352];
// The two places from the owner's pictures (docs/safari-ref), on the new land in the east (2026-12-10):
// the golden plain with its giant acacia, and the waterhole [x, z, half length, half width].
export const PLAIN_TREE = [820, -40];
export const WATERHOLE = [705, 335, 76, 40];
// Metres outside the waterhole's waterline, along the line from its middle (negative = in the water). The shore is an
// ellipse with two slow lobes, so it is a lake with bays, not a round pond (owner 2026-12-10: "nicer waterholes").
export function poolM(x, z) {
  const dx = x - WATERHOLE[0], dz = z - WATERHOLE[1], a = Math.atan2(dz, dx), dist = Math.hypot(dx, dz);
  const R = 1 + 0.2 * Math.sin(2 * a + 0.6) + 0.13 * Math.sin(3 * a + 2.0);
  const q = Math.hypot(dx / WATERHOLE[2], dz / WATERHOLE[3]) / R;
  return q < 1e-4 ? -1e3 : dist * (1 - 1 / q);
}
// the same with the shore's small raggedness: this is the line the land, the sand rim and the animals use
export const poolShoreM = (x, z) => poolM(x, z) + (noiseJ(x / 21 + 4, z / 21 - 6) - 0.5) * 5;
let WH_Y = null;   // height of the water in the waterhole; worked out below from the land around it
export const waterholeY = () => WH_Y;
export function creekDist(x, z) {
  let dc = 1e9;
  for (let i = 0; i < CREEK.length - 1; i++) dc = Math.min(dc, segDist(x, z, CREEK[i][0], CREEK[i][1], CREEK[i + 1][0], CREEK[i + 1][1]));
  return dc;
}
function wadiDist(x, z) {
  let dw = 1e9, along = 0, run = 0;
  for (let i = 0; i < WADI.length - 1; i++) {
    const [ax, az] = WADI[i], [bx, bz] = WADI[i + 1], d = segDist(x, z, ax, az, bx, bz), l = Math.hypot(bx - ax, bz - az);
    if (d < dw) { dw = d; along = run + segDist.t * l; }
    run += l;
  }
  wadiDist.along = along / run;
  return dw;
}

// metres inland of the rough waterline (+ = land)
function coastD(x, z) {
  const w = (fbmJ(x / 260 + 3.1, z / 260 + 7.7, 3) - 0.5) * 150 + (fbmJ(x / 70 + 11, z / 70 + 5, 3) - 0.5) * 30;
  return x - (-265 + 285 * Math.exp(-(((z - 40) / 205) ** 2))) + w;
}

function rockRamp(d, start, run) {
  const t = Math.max(0, Math.min(1, (d - start) / run));
  const lip = 0.20;
  const bevel = 2 * lip * (1 - lip);
  if (t < lip) return t * t / bevel;
  if (t > 1 - lip) return 1 - (1 - t) ** 2 / bevel;
  return (t - lip / 2) / (1 - lip);
}

const out = { h: 0, d: 0, fresh: 0, rock: 0, wadi: 0, pan: 0, pool: 0, thin: 0, lat: 1e3, slat: 1e3 };
// everything about a spot: height, distance inland, how near the lagoon (fresh), how rocky
function coastLand(x, z) {
  const d = coastD(x, z);
  let h;
  if (d < 0) {
    const s = -d;
    h = -(1.4 * (1 - Math.exp(-s / 28)) + s * 0.012 + 6 * ss(120, 420, s) + Math.max(0, s - 420) * 0.02)
      + 0.8 * Math.exp(-(((s - 75) / 16) ** 2)) * ss(0.35, 0.7, noiseJ(x / 90 + 2, z / 90));   // sand bar
  } else {
    const dune = ss(26, 60, d) * (1 - ss(95, 150, d));
    const ridge = 1 - Math.abs(2 * noiseJ(x / 46 + 9, z / 70 + 4) - 1);
    h = 0.058 * Math.min(d, 30) + ss(30, 120, d) * 3.0 + dune * (ridge * ridge * 2.6 + (noiseJ(x / 17, z / 17) - 0.5) * 0.8);
    h += ss(100, 260, d) * ((fbmJ(x / 230 + 1.7, z / 230 + 8.3, 4) - 0.5) * 9 + Math.min(d - 100, 700) * 0.012);
    h += ss(60, 140, d) * ((noiseJ(x / 9, z / 9) - 0.5) * 0.35 + (noiseJ(x / 3.1 + 5, z / 3.1) - 0.5) * 0.1);
    const hr = Math.hypot(x - HILL[0], z - HILL[1]) + (noiseJ(x / 40, z / 40) - 0.5) * 30;
    h += 13 * Math.exp(-((hr / 105) ** 2));                                                   // lookout hill
  }
  let rock = 0, wadi = 0, pan = 0, pool = 0, poolFresh = 0, thin = 0;
  if (d > 0 && x > -60 && x < 1040 && z > -460 && z < 642) {
    // waterhole: the land eases down to a level bank just above the water, the pool floor is under it; a ring of
    // short green grass round it (fresh), and no tall grass, bushes or trees in the water (pool)
    if (WH_Y !== null && Math.abs(x - WATERHOLE[0]) < 330 && Math.abs(z - WATERHOLE[1]) < 300) {
      const m = poolShoreM(x, z);
      h = h + (WH_Y + 0.3 + Math.max(0, m - 12) * 0.012 - h) * ss(70, 16, m);
      // a short beach down to the waterline, a shallow shelf for wading, then the deep middle
      // (the land must cross the water's level at a clear slope: where it only touched it, the waterline came out jagged)
      h -= 0.55 * ss(3, -2.5, m) + 0.13 * ss(-2.5, -8, m) + 0.8 * ss(-8, -22, m);
      pool = ss(30, 15, m);
      // the green bank reaches out unevenly, in tongues and bays, not as a ring of one width
      poolFresh = ss(56, 16, m + (noiseJ(x / 45 + 9, z / 45 + 2) - 0.5) * 44 + (noiseJ(x / 11 - 3, z / 11 + 7) - 0.5) * 9);
      thin = ss(115, 45, m);   // round the waterhole the tall grass thins to scattered patches (picture 2), so the animals stand clear
    }
    // salt pan: a level white floor sunk a little into the plain, with a soft rim
    const q = Math.hypot((x - PAN[0]) / PAN[2], (z - PAN[1]) / PAN[3]) + (noiseJ(x / 38 + 6, z / 38 - 2) - 0.5) * 0.28;
    pan = ss(1.0, 0.86, q);
    h = h + (PAN_H + (noiseJ(x / 60, z / 60) - 0.5) * 0.12 - h) * ss(1.12, 0.9, q);
    // kopje: a low granite dome; the boulders on it are placed by trees.js
    const kr = Math.hypot(x - KOPJE[0], z - KOPJE[1]) + (noiseJ(x / 14 + 3, z / 14) - 0.5) * 16;
    const dome = Math.exp(-((kr / 44) ** 2));
    h += 6.5 * dome + dome * (noiseJ(x / 6 + 1, z / 6 + 2) - 0.5) * 1.6;
    rock = Math.max(rock, ss(0.35, 0.75, dome) * 0.7);
    // wadi: a dry sandy riverbed 20-26 m wide, 2.4 m below the plain, with gravel bars; shallower towards both ends
    let dw = x < 571 && z < 83 ? wadiDist(x, z) : 1e9;
    if (dw < 40) {
      const t = wadiDist.along, width = 10 + 3 * noiseJ(x / 50, z / 50) + 3 * t;
      dw += (noiseJ(x / 17 + 8, z / 17 - 3) - 0.5) * 6;
      const depth = 2.4 * ss(0.0, 0.08, t) * ss(1.0, 0.86, t);
      const floor = Math.max(0.45, h - depth) + (noiseJ(x / 9 + 5, z / 23) - 0.5) * 0.25;
      const k = ss(width + 7, width, dw);
      h = h + (Math.min(h, floor) - h) * k;
      wadi = ss(width + 2.5, width - 1.5, dw);
    }
  }
  // Each shelf widens and changes elevation independently along the escarpment.
  if (x < -114 && x > -488 && z < -250 && z > -450) {
    const warp = (noiseJ(x / 11 + 8, z / 14 + 4) - 0.5) * 4.6;
    const edge = stoneEdge(x, z, HEADLAND) + warp;
    if (edge > -23) {
      const tip = ss(-166, -403, x);
      const broken = noiseJ(x / 26 + 2, z / 31 - 7);
      const ledge = noiseJ(x / 47 + 9, z / 41 - 10);
      const height = 8 + tip * 25 + (broken - 0.5) * 4.4;
      const apron = ss(-4, 3.3, edge) * (1.1 + tip * 1.25);
      const firstStart = 2.0 + broken * 2.3;
      const firstRun = 3.6 + ledge * 2.6;
      const secondStart = firstStart + firstRun + 3.1 + ledge * 10.1;
      const secondRun = 4.5 + broken * 3.0;
      const finalStart = secondStart + secondRun + 3.8 + broken * 11;
      const first = rockRamp(edge, firstStart, firstRun);
      const second = rockRamp(edge, secondStart, secondRun);
      const final = rockRamp(edge, finalStart, 5.4 + ledge * 3.6);
      const firstShare = 0.22 + 0.24 * broken;
      const secondShare = 0.22 + 0.18 * ledge;
      const tiers = firstShare * first + secondShare * second + (1 - firstShare - secondShare) * final;
      const uneven = (noiseJ(x / 17 + 12, z / 20) - 0.5) * ss(3.2, 12, edge) * 2.1;
      const stone = edge >= -4 ? apron + height * tiers + uneven : (edge + 4) * 0.36;
      if (stone > h - 0.7) {
        const face = Math.max(4 * first * (1 - first), 4 * second * (1 - second), 4 * final * (1 - final));
        const wet = (1 - ss(1.4, 4.3, stone)) * ss(-3, 0.8, edge);
        rock = ss(-3.9, 0.1, edge) * (0.28 + 0.62 * Math.max(face, wet)) * (0.57 + tip * 0.43);
      }
      h = smax(h, stone, 0.55);
    }
  }

  for (const { center: [sx, sz], top, strike, edge: outline } of STACKS) {
    const dx = x - sx, dz = z - sz;
    if (Math.abs(dx) > 31 || Math.abs(dz) > 32) continue;
    const edge = stoneEdge(x, z, outline) + (noiseJ(x / 7 + 1, z / 7 + 8) - 0.5) * 1.75;
    const along = dx * Math.cos(strike) + dz * Math.sin(strike);
    const across = -dx * Math.sin(strike) + dz * Math.cos(strike);
    const crest = top - Math.abs(across - 2.1) * 0.42 - Math.abs(along - 1.4) * 0.22 + along * 0.09;
    const first = rockRamp(edge, -0.25, 1.6 + top * 0.078);
    const shoulder = 1.1 + ss(2, 9, across) * 2.9 + ss(-5, 8, along) * 1.3;
    const second = rockRamp(edge, 2.8 + top * 0.07 + shoulder, 2.3 + top * 0.09);
    const shelf = ss(-2.6, 1.3, edge) * 1.35;
    const stone = edge > -2.6 ? shelf + crest * (first * 0.42 + second * 0.58) : (edge + 2.6) * 0.63;
    if (stone > h) {
      h = stone;
      const face = Math.max(4 * first * (1 - first), 4 * second * (1 - second));
      rock = Math.max(rock, ss(-2.4, 0.4, edge) * Math.max(0.30 + face * 0.7, 1 - ss(1.4, 4.3, stone)));
    }
  }
  // sand islet in the bay
  {
    const q = Math.hypot((x - ISLET[0]) / 34, (z - ISLET[1]) / 58) + (noiseJ(x / 30, z / 30 + 2) - 0.5) * 0.5;
    if (q < 2.2) h = smax(h, 1.5 - q * q * 3.6, 0.8);
  }
  // creek and lagoon: sheltered water behind the dunes, at sea level
  let fresh = 0;
  {
    let dc = x > -391 && x < 165 && z > 37 && z < 465 ? creekDist(x, z) : 1e9;
    if (dc < 160) {
      dc += (noiseJ(x / 21 + 8, z / 21) - 0.5) * 9;
      h = h + (Math.min(h, -0.85) - h) * ss(17, 4, dc);
      fresh = ss(60, 12, dc);
      if (x > -132 && x < 140 && z > 83 && z < 335) {
        const ripple = (noiseJ(x / 24 + 3, z / 24 + 9) - 0.5) * 7
          + (noiseJ(x / 7 - 4, z / 7 + 6) - 0.5) * 2.2;
        const bank = stoneEdge(x, z, LAGOON) + ripple;
        // Let the creek mouth merge into the basin. Its course at the rally ford is unchanged.
        const inside = smax(bank, 8 - dc, 9);
        const bed = -0.11 - 1.25 * ss(0, 22, inside);
        h += (Math.min(h, bed) - h) * ss(-16, 0, bank + (inside - bank) * ss(-20, -3, bank));
        fresh = Math.max(fresh, ss(-62, -8, bank));
      }
      fresh *= ss(-5, 25, d);
    }
  }
  out.h = h; out.d = d; out.fresh = Math.max(fresh, poolFresh); out.rock = rock; out.wadi = wadi; out.pan = pan; out.pool = pool; out.thin = thin; out.lat = 1e3; out.slat = 1e3;
  return out;
}
// Preserve every original sample, including the terrain just outside the two loops.
// The 128 m collar blends elevation and coast distance in the same coordinates.
const outer = {};
function baseLandJ(x, z) {
  const edge = Math.max(Math.abs(x), Math.abs(z)) - CORE;
  if (edge <= 0) return coastLand(x, z);
  outerLand(x, z, outer);
  if (edge >= 128) return outer;
  const t = ss(0, 128, edge), old = coastLand(x, z);
  outer.h = old.h + (outer.h - old.h) * t;
  outer.d = old.d + (outer.d - old.d) * t;
  outer.fresh *= t; outer.rock *= t; outer.pan *= t; outer.wadi *= t; outer.thin *= t;
  return outer;
}
WH_Y = baseLandJ(WATERHOLE[0], WATERHOLE[1]).h - 0.5;
// the rally stage, laid over the land above; landJ is the land with the road cut in
// The mesa trail has its own small lookup grid outside the main square.
export const STAGE = buildStage(baseLandJ, creekDist, CORE);
// the Safari bush track: not cut into the land, only painted (ground.js) and kept clear of grass, trees and rocks
export const SAFARI = buildStage(baseLandJ, creekDist, CORE, SAFARI_ROUTE, []);
export const MESA = buildStage(baseLandJ, () => 1000, 288, MESA_ROUTE, MESA_JUMPS, { x: 650, z: -1300 });
export const JUMP_SPOTS = [...STAGE.jumps, TIMBER, ...MESA.jumps];
const mesaArea = (x, z) => z < -1040 && z > -1565 && x > 510 && x < 782;
// The split and rejoin are only cosmetic for lap counting. Keep STAGE.trackAt on the main line.
export function roadAt(x, z) {
  if (mesaArea(x, z)) return MESA.trackAt(x, z);
  const t = STAGE.trackAt(x, z);
  if (x > 960 && z < 110 && z > -141 && t.i >= 0) {
    const branch = ss(110, 56, z) * ss(-141, -70, z);
    const lat = t.lat * (1 - branch) + (TIMBER.x - x) * branch;
    if (Math.abs(lat) < t.dist) { t.dist = Math.abs(lat); t.lat = lat; }
  }
  return t;
}
export function landJ(x, z) {
  const o = baseLandJ(x, z);
  if (o === outer) {
    if (!mesaArea(x, z)) return o;
  } else o.slat = SAFARI.trackAt(x, z).dist;
  const t = roadAt(x, z);
  if (t.i >= 0) {
    o.lat = t.dist;
    o.h = (o === outer ? MESA : STAGE).carve(o.h, x, z, t);
    const off = ss(STAGE_CLEAR, STAGE_CLEAR - 4, t.dist);
    o.rock *= 1 - off;
  }
  return o;
}
const STAGE_CLEAR = 9;

// ---------- the 2 m grid ----------
const N2 = GN * GN;
export const Hg = new Float32Array(N2), Dg = new Float32Array(N2), Rg = new Float32Array(N2), Tg = new Float32Array(N2);
// Store coverage as bytes. Keep heights, road distances and cliff samples at full precision.
export const Fg = new Uint8ClampedArray(N2), Wg = new Uint8ClampedArray(N2), Pg = new Uint8ClampedArray(N2);
const thinGrid = new Uint8ClampedArray(N2);
for (let j = 0, k = 0; j < GN; j++) for (let i = 0; i < GN; i++, k++) {
  const o = landJ(-HALF + i * CELL, -HALF + j * CELL);
  Hg[k] = o.h; Dg[k] = o.d; Rg[k] = o.rock; Tg[k] = Math.min(o.lat, 60);
  Fg[k] = o.fresh * 255; Wg[k] = o.wadi * 255; Pg[k] = o.pan * 255; thinGrid[k] = o.thin * 255;
}
// distance to the waterline: + in the water (metres to land), - on land (metres to water)
export const SDg = (() => {
  const a = new Float32Array(N2).fill(1e6);
  for (let j = 0, k = 0; j < GN; j++) for (let i = 0; i < GN; i++, k++) {
    const h = Hg[k];
    const see = (kn) => { const hn = Hg[kn]; if ((h < 0) !== (hn < 0)) a[k] = Math.min(a[k], Math.abs(h) / (Math.abs(h) + Math.abs(hn)) * CELL); };
    if (i > 0) see(k - 1); if (i < GN - 1) see(k + 1); if (j > 0) see(k - GN); if (j < GN - 1) see(k + GN);
  }
  const A = CELL, B = CELL * Math.SQRT2;
  for (let j = 0, k = 0; j < GN; j++) for (let i = 0; i < GN; i++, k++) {
    if (i > 0) a[k] = Math.min(a[k], a[k - 1] + A);
    if (j > 0) { a[k] = Math.min(a[k], a[k - GN] + A); if (i > 0) a[k] = Math.min(a[k], a[k - GN - 1] + B); if (i < GN - 1) a[k] = Math.min(a[k], a[k - GN + 1] + B); }
  }
  for (let j = GN - 1, k = N2 - 1; j >= 0; j--) for (let i = GN - 1; i >= 0; i--, k--) {
    if (i < GN - 1) a[k] = Math.min(a[k], a[k + 1] + A);
    if (j < GN - 1) { a[k] = Math.min(a[k], a[k + GN] + A); if (i < GN - 1) a[k] = Math.min(a[k], a[k + GN + 1] + B); if (i > 0) a[k] = Math.min(a[k], a[k + GN - 1] + B); }
  }
  for (let k = 0; k < N2; k++) if (Hg[k] >= 0) a[k] = -a[k];
  return a;
})();
// no shore waves in sheltered water (creek, lagoon) or at the edge of the detailed square
export function shelterAt(i, j) {
  const x = -HALF + i * CELL, z = -HALF + j * CELL;
  const distance = Number.isInteger(i) && Number.isInteger(j) ? Dg[j * GN + i] : sampleGroundGrid(Dg, x, z);
  return Math.max(ss(14, 28, distance), ss(HALF - 80, HALF - 16, Math.max(Math.abs(x), Math.abs(z))));
}

export const sampleGroundGrid = (arr, x, z) => {
  const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL, i = Math.min(GN - 2, Math.floor(fx)), j = Math.min(GN - 2, Math.floor(fz)), u = fx - i, v = fz - j, k = j * GN + i;
  return (arr[k] * (1 - u) + arr[k + 1] * u) * (1 - v) + (arr[k + GN] * (1 - u) + arr[k + GN + 1] * u) * v;
};
// Reuse the baked surface for millions of grass samples in the outer area.
const cover = { lat: 1000, slat: 1000, pool: 0 };
export function groundCover(x, z) {
  if (Math.max(Math.abs(x), Math.abs(z)) <= CORE || !inside(x, z)) return landJ(x, z);
  cover.lat = mesaArea(x, z) ? sampleGroundGrid(Tg, x, z) : 1000;
  cover.fresh = sampleGroundGrid(Fg, x, z) / 255;
  cover.rock = sampleGroundGrid(Rg, x, z);
  cover.wadi = sampleGroundGrid(Wg, x, z) / 255;
  cover.pan = sampleGroundGrid(Pg, x, z) / 255;
  cover.thin = sampleGroundGrid(thinGrid, x, z) / 255;
  return cover;
}
const inside = (x, z) => x >= -HALF && x <= HALF && z >= -HALF && z <= HALF;
const { minX: cliffX, minZ: cliffZ, maxX, maxZ, step: cliffStep } = CLIFF_DETAIL;
const cliffCols = (maxX - cliffX) / cliffStep + 1;
const cliffRows = (maxZ - cliffZ) / cliffStep + 1;
const cliffHeights = new Float32Array(cliffCols * cliffRows);
for (let j = 0; j < cliffRows; j++) for (let i = 0; i < cliffCols; i++) {
  const x = cliffX + i * cliffStep, z = cliffZ + j * cliffStep;
  const edge = Math.min(x - cliffX, maxX - x, z - cliffZ, maxZ - z);
  const blend = ss(0, 5, edge);
  const coarse = sampleGroundGrid(Hg, x, z);
  cliffHeights[j * cliffCols + i] = coarse + (landJ(x, z).h - coarse) * blend;
}
export function heightJ(x, z) {
  if (x >= cliffX && x <= maxX && z >= cliffZ && z <= maxZ) {
    const fx = (x - cliffX) / cliffStep, fz = (z - cliffZ) / cliffStep;
    const i = Math.min(cliffCols - 2, Math.floor(fx)), j = Math.min(cliffRows - 2, Math.floor(fz));
    const u = fx - i, v = fz - j, a = j * cliffCols + i;
    return (cliffHeights[a] * (1 - u) + cliffHeights[a + 1] * u) * (1 - v)
      + (cliffHeights[a + cliffCols] * (1 - u) + cliffHeights[a + cliffCols + 1] * u) * v;
  }
  return inside(x, z) ? sampleGroundGrid(Hg, x, z) : landJ(x, z).h;
}
// An elevated deck, independent of the 2 m terrain grid. The planks and tyres
// use precisely the same profile. A rear approach meets a solid retaining face.
const footZ = TIMBER.z + TIMBER.run;
const footY = heightJ(TIMBER.x, footZ) + 0.055;
export function onDeck(x, z) {
  return z >= TIMBER.z && z <= footZ && Math.abs(x - TIMBER.x) <= TIMBER.half;
}
export function deckY(z) {
  return footY + TIMBER.h * (Math.max(0, footZ - z) / TIMBER.run) ** 1.75;
}
export function driveY(x, z) { return onDeck(x, z) ? deckY(z) : heightJ(x, z); }
// Walk on the road or deck, or wade with the head above the water.
export function standJ(x, z) { return Math.max(driveY(x, z), -1.1); }
export function slopeJ(x, z) { return Math.hypot(heightJ(x + 2, z) - heightJ(x - 2, z), heightJ(x, z + 2) - heightJ(x, z - 2)) / 4; }

// Start on a low dune that frames the palms, bay and headland.
export const START = { x: -58, z: 170, yaw: 0.43 };

// ---------- colours and moving cloud shadows ----------
export const C = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };
export const WIND = new THREE.Vector2(4.5, 1.8);
export const cloudsOn = uniform(1);
// Broad breaks in the cloud cover move across the stage using the same three noise octaves.
export const cloudShadowT = (p) => smoothstep(0.43, 0.65, fbmT(p.sub(vec2(WIND.x, WIND.y).mul(time)).div(460), 3)).mul(cloudsOn);
export const sunTint = (p) => mix(lookVector([1.10, 1.02, 0.88], [1.05, 1.02, 0.95], [1.02, 0.82, 0.76]), lookVector([0.66, 0.72, 0.84], [0.74, 0.79, 0.90], [0.73, 0.67, 0.81]), cloudShadowT(p));
