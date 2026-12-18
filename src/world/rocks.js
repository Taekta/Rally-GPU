// Broken rock over the headland's cliffs and the sea stacks (owner 2026-12-15, smooth striped cliffs: "looks like cake").
// The ground sheet (ground.js) stays underneath and is still what cars drive on. This is a separate solid surface laid
// over its steep parts: upright blocks with cracks between them, each standing out by its own amount, uneven tops.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Fn, attribute, cameraViewMatrix, dot, float, fwidth, max, mix, normalFlat, normalWorldGeometry, normalize, normalViewGeometry, positionWorld, smoothstep, texture, uniform, vec2, vec3, vec4, abs } from 'three/tsl';
import { hashJ, noiseJ, noiseT, ss } from '../noise.js';
import { HALF, CLIFF_DETAIL, STACKS, stoneEdge, heightJ, landJ, sampleGroundGrid, Rg, Tg, SAFARI, sunTint, C } from './coast.js';
import { duskLight } from './look.js';
import { HW } from './stage.js';
import { SPIRES } from './highlands.js';

const STEP = 0.8, RISE = 0.52, CHUNK = 80, SIDE = 4, PAD = 8;   // metres between points, across and up; cells per piece
const X0 = CLIFF_DETAIL.minX, Z0 = CLIFF_DETAIL.minZ;
const COLS = Math.round((CLIFF_DETAIL.maxX - X0) / STEP), ROWS = Math.round((CLIFF_DETAIL.maxZ - Z0) / STEP);
const W = COLS + 2 * PAD + 1, D = ROWS + 2 * PAD + 1;

// Leaning side pillars, so the stacks stop being a bottle on a plate: [x, z, radius, top, lean x, lean z]
const PILLARS = [
  [-483, -391, 5.2, 17, 0.05, -0.04], [-466, -404, 4.6, 14, -0.08, 0.03], [-486, -406, 3.8, 10, 0.1, 0.06], [-471, -389, 3.2, 8, -0.06, -0.1],
  [-494, -353, 3.9, 10.5, 0.08, 0.02], [-483, -345, 3.4, 8, -0.06, -0.05], [-496, -343, 2.6, 5.5, 0.1, -0.08],
  [-451, -434, 4.4, 14, 0.06, -0.05], [-438, -444, 4.0, 11, -0.07, 0.04], [-440, -433, 3.1, 7.5, -0.04, -0.1],
  [-492, -443, 3.2, 8.5, 0.07, 0.05], [-485, -436, 2.8, 6, -0.07, -0.04],
];

// The block a spot belongs to: [own number 0..1, second number, metres to the nearest crack]
function blockAt(x, z, size, seed, res) {
  const gx = Math.floor(x / size), gz = Math.floor(z / size);
  let d1 = 1e9, d2 = 1e9, bx = 0, bz = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = gx + i, cz = gz + j, px = (cx + 0.12 + 0.76 * hashJ(cx + seed, cz * 1.7)) * size, pz = (cz + 0.12 + 0.76 * hashJ(cz - seed, cx * 2.3)) * size;
    const d = Math.hypot(x - px, z - pz);
    if (d < d1) { d2 = d1; d1 = d; bx = cx; bz = cz; } else if (d < d2) d2 = d;
  }
  res[0] = hashJ(bx * 3.7 + seed, bz * 5.1); res[1] = hashJ(bz * 2.9, bx * 4.3 - seed); res[2] = (d2 - d1) * 0.5;
}

// The headland is worked out as one sheet. The rest of the map (owner 2026-12-15: "do the same for rest of map") uses the
// same rock with everything S times bigger, worked out piece by piece on one shared set of points, so pieces always meet.
const HOME = { home: true, CHUNK, R: 4, S: 1, STEP, RISE, X0, Z0, W, D, COLS, ROWS, PAD };
const FAR_S = 1.5, FAR_SIZE = CHUNK * STEP * FAR_S;   // 96 m pieces
// every = 1 close by, 2 = the light version drawn from a distance (points twice as far apart)
const farPlace = (a, b, every) => { const n = CHUNK / every; return { home: false, S: FAR_S, STEP: STEP * FAR_S * every, RISE: RISE * FAR_S * 1.25 * every, X0: -HALF + a * FAR_SIZE, Z0: -HALF + b * FAR_SIZE,
  CHUNK: n, COLS: n, ROWS: n, R: 4 / every, PAD: 14, W: n + 29, D: n + 29 }; };
const inHeadland = (x, z) => x > CLIFF_DETAIL.minX && x < CLIFF_DETAIL.maxX && z > CLIFF_DETAIL.minZ && z < CLIFF_DETAIL.maxZ;
// 1 on the free-standing crags by the Red Mesas: they get the bold, uneven look of the sea stacks
const cragAt = (x, z) => { let v = 0; for (const [cx, cz, rx, rz] of SPIRES) v = Math.max(v, ss(1.6, 1.1, Math.hypot((x - cx) / rx, (z - cz) / rz))); return v; };

function buildGrids({ home, S, STEP, X0, Z0, W, D, PAD, R }) {
  const n = W * D, BOLD = new Float32Array(n), CRAG = new Float32Array(n), H = new Float32Array(n), M = new Float32Array(n), SEA = new Float32Array(n), ux = new Float32Array(n), uz = new Float32Array(n);
  const lo = new Float32Array(n), hi = new Float32Array(n), big = new Float32Array(n * 3), small = new Float32Array(n * 3), steep = new Float32Array(n);
  const X = (i) => X0 + (i - PAD) * STEP, Z = (j) => Z0 + (j - PAD) * STEP;
  for (let j = 0, k = 0; j < D; j++) for (let i = 0; i < W; i++, k++) H[k] = heightJ(X(i), Z(j));
  for (let j = 0, k = 0; j < D; j++) for (let i = 0; i < W; i++, k++) {
    const x = X(i), z = Z(j);
    const gx = (heightJ(x + 1.6, z) - heightJ(x - 1.6, z)) / 3.2, gz = (heightJ(x, z + 1.6) - heightJ(x, z - 1.6)) / 3.2, s = Math.hypot(gx, gz);
    ux[k] = gx / Math.max(s, 0.25); uz[k] = gz / Math.max(s, 0.25);
    if (!home) {
      if (s < 0.8 || inHeadland(x, z) || Math.max(Math.abs(x), Math.abs(z)) > HALF - 4) continue;
      steep[k] = ss(0.10, 0.2, sampleGroundGrid(Rg, x, z)) * ss(0.85, 1.3, s) * ss(HW + 3, HW + 7, sampleGroundGrid(Tg, x, z));
      const t = steep[k] ? SAFARI.trackAt(x, z) : null; if (t && t.i >= 0) steep[k] *= ss(4, 8, t.dist);
      continue;
    }
    let sea = 0;
    if (x < -424) for (const { center, edge } of STACKS) if (Math.abs(x - center[0]) < 34 && Math.abs(z - center[1]) < 34) sea = Math.max(sea, ss(-1.2, 1.4, stoneEdge(x, z, edge)));
    SEA[k] = BOLD[k] = sea;
    const inland = Math.min(x - X0, -128 - x, z - Z0, -256 - z);   // fades out before the fine ground ends
    const stone = Math.max(sea, ss(0.10, 0.2, sampleGroundGrid(Rg, x, z)) * ss(4, 12, inland));
    steep[k] = Math.max(sea, stone * ss(0.95, 1.45, s));
    if (steep[k] > 0 && !sea) {
      steep[k] *= ss(HW + 3, HW + 7, sampleGroundGrid(Tg, x, z));
      const t = SAFARI.trackAt(x, z); if (t.i >= 0) steep[k] *= ss(4, 8, t.dist);
    }
  }
  // The rock reaches a little past the steep part on both sides, then dips under the soil.
  for (let j = 0, k = 0; j < D; j++) for (let i = 0; i < W; i++, k++) {
    let m = 0, a = H[k], b = H[k];
    for (let q = -R; q <= R; q++) for (let p = -R; p <= R; p++) {
      const ii = i + p, jj = j + q; if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
      const kk = jj * W + ii, d = Math.hypot(p, q) / (R + 0.5);
      if (d >= 1) continue;
      m = Math.max(m, steep[kk] * (1 - d * d)); a = Math.min(a, H[kk]); b = Math.max(b, H[kk]);
    }
    M[k] = m; lo[k] = a; hi[k] = b;
    if (m > 0.01) {
      const x = X(i), z = Z(j), wx = x / S + (noiseJ(x / S / 6, z / S / 6 + 4) - 0.5) * 2.6, wz = z / S + (noiseJ(x / S / 6 + 9, z / S / 6) - 0.5) * 2.6, r = [0, 0, 0];
      blockAt(wx, wz, 5.4, 11, r); big.set(r, k * 3);
      blockAt(wx, wz, 2.3, 47, r); small.set(r, k * 3);
      if (!home) BOLD[k] = 0.35 + 0.65 * (CRAG[k] = cragAt(x, z));
    }
  }
  return { H, M, SEA, BOLD, CRAG, ux, uz, lo, hi, big, small, X, Z };
}

export function buildRockPieces(place = HOME) {
  const { home, S, STEP, RISE, X0, Z0, W, D, COLS, ROWS, PAD, CHUNK } = place;
  const g = buildGrids(place), { H, M, SEA, BOLD, CRAG, ux, uz, lo, hi, big, small, X, Z } = g;
  const bil = (x, z) => {
    const fx = Math.max(0, Math.min(W - 1.001, (x - X0) / STEP + PAD)), fz = Math.max(0, Math.min(D - 1.001, (z - Z0) / STEP + PAD));
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * W + i;
    return (H[a] * (1 - u) + H[a + 1] * u) * (1 - v) + (H[a + W] * (1 - u) + H[a + W + 1] * u) * v;
  };
  // Positive inside the rock, about metres. k = the column, y = height.
  function solid(k, x, z, y0) {
    const y = y0 / S, low = lo[k] / S, high = hi[k] / S, bold = BOLD[k];   // in the rock's own measure, S metres each
    const m = M[k], k3 = k * 3, own = big[k3], own2 = big[k3 + 1], gap = big[k3 + 2], sOwn = small[k3], sGap = small[k3 + 2], sea = SEA[k];
    // each block breaks across at its own heights, so no line runs on into the next block
    const tall = 2.6 + own2 * 3.4, lift = (y + own * 9 + (x * 0.11 - z * 0.07) / S) / tall, course = Math.floor(lift), into = (lift - course) * tall;
    const face = high - low > 0.5 ? Math.max(0, Math.min(1, (y - low) / (high - low))) : 0;
    let jut = 0.15 + own * 1.15 + hashJ(course * 3.3 + own * 91, own2 * 57) * 0.75 + (sOwn - 0.5) * 0.75 + face * (1.1 + bold * 1.3) + bold * (own - 0.3) * 1.2;
    jut *= 0.28 + 0.72 * ss(0.05, 0.75, gap);
    jut -= 0.22 * (1 - ss(0.05, 0.4, sGap)) + 0.3 * (1 - ss(0.0, 0.45, into));
    // Beside the shelves the foot of a wall hardly stands out, so a car driving along it stays in the open.
    if (sea < 1) jut *= 1 - (1 - sea) * 0.78 * (1 - ss(1.8, 4.6, y - low));
    let rim = 0.12 + own2 * 0.3 + bold * (own * 2.1 + sOwn * 0.7) * ss(2, 6, H[k]);
    // Along the top of a long wall some blocks stand a little proud and the rest end under the soil, so there is no even lip.
    if (!home) rim = rim * CRAG[k] + ((own - 0.55) * 1.5 + (sOwn - 0.5) * 0.5) * (1 - CRAG[k]);
    let f = (bil(x + ux[k] * jut * S, z + uz[k] * jut * S)) / S + rim * m - (1 - ss(0.05, 0.4, m)) * 0.9 - y;
    if (sea > 0) for (const [px, pz, r, top, lx, lz] of PILLARS) {
      const dx = x - px - lx * y, dz = z - pz - lz * y; if (Math.abs(dx) > r + 3 || Math.abs(dz) > r + 3) continue;
      const t = Math.max(0, y / top), rad = r * (1.12 - 0.42 * t) + (own - 0.5) * 1.3 + (jut - 0.8) * 0.5;
      f = Math.max(f, Math.min((rad - Math.hypot(dx, dz)) * 1.6, top + (own - 0.5) * 2.4 + (sOwn - 0.5) * 1.2 - y));
    }
    return f;
  }
  const colAt = (x, z) => Math.max(0, Math.min(D - 1, Math.round((z - Z0) / STEP) + PAD)) * W + Math.max(0, Math.min(W - 1, Math.round((x - X0) / STEP) + PAD));
  const hold = (v) => v > 1.4 ? 1.4 : v < -1.4 ? -1.4 : v;

  let LOW = -2, high = 44;
  if (!home) {   // only as tall as this piece needs, on the height steps all pieces share
    if (!M.some((v) => v > 0.01)) return [];
    let a = Infinity; high = -Infinity; for (const h of H) { if (h < a) a = h; if (h > high) high = h; }
    LOW = Math.floor((a - 4) / RISE) * RISE; high += 8;
  }
  const n = CHUNK + 2 * SIDE + 1, NY = Math.ceil((high - LOW) / RISE) + 2, raw = new Float32Array(n * n * NY), F = new Float32Array(n * n * NY), ids = new Int32Array(n * n * NY), pieces = [];
  for (let cj = 0; cj < ROWS; cj += CHUNK) for (let ci = 0; ci < COLS; ci += CHUNK) {
    // field values at this piece's grid points and SIDE more all round
    let any = false, top = 0;
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const i = ci + a - SIDE + PAD, j = cj + b - SIDE + PAD, k = j * W + i, x = X(i), z = Z(j), base = (b * n + a) * NY;
      if (M[k] <= 0.01) { for (let c = 0; c < NY; c++) raw[base + c] = hold((H[k] - (LOW + c * RISE)) / S - 0.9); continue; }
      let to = hi[k] + (BOLD[k] > 0 ? 3.6 : 1.5) * S; const from = lo[k] - 2 * S;
      if (SEA[k] > 0) for (const [px, pz, rad, tall] of PILLARS) if (Math.abs(x - px) < rad + 5 && Math.abs(z - pz) < rad + 5) to = Math.max(to, tall + 2);
      for (let c = 0; c < NY; c++) {
        const y = LOW + c * RISE;
        const f = c === 0 || y < from ? 1.4 : y > to ? -1.4 : hold(solid(k, x, z, y));
        raw[base + c] = f; if (f > 0 && c > top) top = c;
      }
      any = true;
    }
    if (!any) continue;
    // A point that stands almost alone at its level is a needle: take it away. Everything else keeps its sharp edges.
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const p = (b * n + a) * NY, l = a ? p - NY : p, q = a < n - 1 ? p + NY : p, u = b ? p - n * NY : p, d = b < n - 1 ? p + n * NY : p;
      for (let c = 0; c < NY; c++) {
        const v = raw[p + c], round = (raw[l + c] + raw[q + c] + raw[u + c] + raw[d + c]) * 0.25;
        F[p + c] = v > 0 && round < -0.15 ? round : v * 0.86 + round * 0.14;
      }
    }
    const field = (a, b, c) => F[(Math.max(0, Math.min(n - 1, b)) * n + Math.max(0, Math.min(n - 1, a))) * NY + Math.max(0, Math.min(NY - 1, c))];
    ids.fill(-1);
    const pos = [], nor = [], tint = [], idx = [], dA = n * NY, dB = NY;   // steps in the field: b, a, c
    const o = (a, b, c) => (b * n + a) * NY + c;
    for (let b = SIDE - 1; b < SIDE + CHUNK; b++) for (let a = SIDE - 1; a < SIDE + CHUNK; a++) for (let c = 0; c < Math.min(NY - 1, top + 2); c++) {
      const p = o(a, b, c); let inside = 0;
      for (let q = 0; q < 8; q++) if (F[p + (q & 1) + (q & 2 ? dB : 0) + (q & 4 ? dA : 0)] > 0) inside++;
      if (inside === 0 || inside === 8) continue;
      const i = ci + a - SIDE + PAD, j = cj + b - SIDE + PAD;
      if (M[j * W + i] <= 0.01 && M[(j + 1) * W + i + 1] <= 0.01 && M[j * W + i + 1] <= 0.01 && M[(j + 1) * W + i] <= 0.01) continue;
      let sx = 0, sy = 0, sz = 0, m = 0;
      const edge = (q, axis) => {
        const e = axis === 0 ? 1 : axis === 1 ? 2 : 4, f0 = F[p + (q & 1) + (q & 2 ? dB : 0) + (q & 4 ? dA : 0)], r = q | e, f1 = F[p + (r & 1) + (r & 2 ? dB : 0) + (r & 4 ? dA : 0)];
        if ((f0 > 0) === (f1 > 0)) return;
        const t = f0 / (f0 - f1);
        sy += (q & 1 ? 1 : 0) + (axis === 0 ? t : 0); sx += (q & 2 ? 1 : 0) + (axis === 1 ? t : 0); sz += (q & 4 ? 1 : 0) + (axis === 2 ? t : 0); m++;
      };
      for (const q of [0, 2, 4, 6]) edge(q, 0);
      for (const q of [0, 1, 4, 5]) edge(q, 1);
      for (const q of [0, 1, 2, 3]) edge(q, 2);
      const x = X(i) + sx / m * STEP, y = LOW + (c + sy / m) * RISE, z = Z(j) + sz / m * STEP;
      ids[p] = pos.length / 3;
      // slope of the field, read back from the grid round this cell
      let nx = 0, ny = 0, nz = 0;
      for (let q = 0; q < 4; q++) {
        const u = q & 1, v = q >> 1;
        nx += field(a, b + u, c + v) - field(a + 1, b + u, c + v); ny += field(a + u, b + v, c) - field(a + u, b + v, c + 1); nz += field(a + u, b, c + v) - field(a + u, b + 1, c + v);
      }
      nx /= STEP; nz /= STEP; ny /= RISE;
      const l = Math.hypot(nx, ny, nz) || 1, ax = nx / l, ay = ny / l, az = nz / l;
      // how closed in the spot is: cracks and the undersides of blocks go dark
      let shut = 0;
      for (const [out, up] of [[1, 0.2], [1.7, 0.9], [0.8, 1.8], [2.8, 2]]) shut += ss(-1.1, 0.7, field(a + Math.round((sx / m) + ax * out * S / STEP), b + Math.round((sz / m) + az * out * S / STEP), c + Math.round((sy / m) + (ay * out + up) * S / RISE)));
      const k = colAt(x, z);
      pos.push(x, y, z); nor.push(ax, ay, az); tint.push(1 - shut / 4, big[k * 3] * 0.6 + small[k * 3] * 0.4, home ? BOLD[k] : 1 - ss(0.12, 0.75, M[k]));   // last: 1 at the rock's outer edge, where it meets the soil
    }
    // one face for every grid edge the surface crosses; only this piece's own edges, so neighbours never overlap
    const under = home ? null : new Uint8Array(pos.length / 3);   // points well below the soil: faces made only of them are never seen
    if (under) for (let v = 0; v < under.length; v++) under[v] = pos[v * 3 + 1] < bil(pos[v * 3], pos[v * 3 + 2]) - 0.8 ? 1 : 0;
    const quad = (p, q, r, s, flip) => { if (p < 0 || q < 0 || r < 0 || s < 0 || (under && under[p] && under[q] && under[r] && under[s])) return; if (flip) idx.push(p, r, q, q, r, s); else idx.push(p, q, r, q, s, r); };
    for (let b = SIDE; b < SIDE + CHUNK; b++) for (let a = SIDE; a < SIDE + CHUNK; a++) for (let c = 1; c < Math.min(NY - 1, top + 2); c++) {
      const p = o(a, b, c), v = F[p] > 0;
      if (v !== (F[p + 1] > 0)) quad(ids[p - dA - dB], ids[p - dA], ids[p - dB], ids[p], v);
      if (v !== (F[p + dB] > 0)) quad(ids[p - dA - 1], ids[p - dA], ids[p - 1], ids[p], !v);
      if (v !== (F[p + dA] > 0)) quad(ids[p - dB - 1], ids[p - dB], ids[p - 1], ids[p], v);
    }
    if (!idx.length) continue;
    if (under) {   // drop the points no face uses any more
      const to = new Int32Array(under.length).fill(-1); let used = 0;
      for (const v of idx) if (to[v] < 0) to[v] = 0;
      for (let v = 0; v < to.length; v++) if (to[v] === 0) { for (const list of [pos, nor, tint]) for (let e = 0; e < 3; e++) list[used * 3 + e] = list[v * 3 + e]; to[v] = used++; }
      pos.length = nor.length = tint.length = used * 3; for (let q = 0; q < idx.length; q++) idx[q] = to[idx[q]];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geometry.setAttribute('stone', new THREE.Float32BufferAttribute(tint, 3));
    geometry.setIndex(idx);
    geometry.computeBoundingSphere();
    pieces.push(geometry);
  }
  return pieces;
}

// ---------- saved shape ----------
// Working the rock out takes about a second, so the finished shape is kept in public/models/rocks.bin. The file carries a
// number made from the land's heights: if the headland, the stacks or this file's version change, it no longer fits and
// the rock is worked out fresh (slower start). Save a new one with ?rocks=fresh and __savanna.rocks.file().
const VERSION = 5, FINE = 128, FAR_FINE = 32;   // FINE = points per metre in the file; shared by all pieces, so they meet without gaps
function landNumber() {
  let h = VERSION * 7919;
  for (let z = Z0; z <= CLIFF_DETAIL.maxZ; z += 4) for (let x = X0; x <= CLIFF_DETAIL.maxX; x += 4) h = (Math.imul(h, 31) + Math.round(heightJ(x, z) * 50)) >>> 0;
  return h;
}
// Outer pieces also carry where their corner is, because the file's numbers only reach 500 m.
function packRocks(pieces, number) {
  const parts = [new Uint32Array([number, pieces.length])];
  for (const g of pieces) {
    const at = g.userData.at, fine = at ? FAR_FINE : FINE, ox = at ? at[0] : X0, oz = at ? at[1] : Z0;
    if (at) parts.push(new Int32Array(at));
    const p = g.getAttribute('position').array, q = g.getAttribute('normal').array, t = g.getAttribute('stone').array, n = p.length / 3, index = g.index.array;
    const a = new Uint16Array(n * 3 + (n & 1)), b = new Int8Array(n * 4), c = new Uint8Array(n * 4);
    for (let v = 0; v < n; v++) {
      a[v * 3] = Math.round((p[v * 3] - ox + 8) * fine); a[v * 3 + 1] = Math.round((p[v * 3 + 1] + 8) * fine); a[v * 3 + 2] = Math.round((p[v * 3 + 2] - oz + 8) * fine);
      for (let e = 0; e < 3; e++) { b[v * 4 + e] = at ? Math.round(q[v * 3 + e] * 31) * 4 : Math.round(q[v * 3 + e] * 127); c[v * 4 + e] = Math.round(Math.max(0, Math.min(1, t[v * 3 + e])) * 255); }
    }
    const wide = n > 65535, ix = wide ? new Uint32Array(index) : new Uint16Array(index.length + (index.length & 1)); if (!wide) ix.set(index);
    parts.push(new Uint32Array([n, index.length]), a, b, c, ix);
  }
  return new Blob(parts);
}
// The outer file is stored as steps from one number to the next and then zipped, which makes it several times smaller.
async function squeeze(blob, number) {
  const buffer = await blob.arrayBuffer(); steps(buffer, true);
  return new Blob([new Uint32Array([number]), await new Response(new Blob([buffer]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()]);
}
async function unsqueeze(buffer, number) {
  if (new Uint32Array(buffer, 0, 1)[0] !== number) return null;
  const whole = await new Response(new Blob([new Uint8Array(buffer, 4)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  steps(whole, false); return whole;
}
function steps(buffer, pack) {
  let at = 8;
  const run = (a, gap) => { if (pack) for (let i = a.length - 1; i >= gap; i--) a[i] -= a[i - gap]; else for (let i = gap; i < a.length; i++) a[i] += a[i - gap]; };
  for (let k = new Uint32Array(buffer, 0, 2)[1]; k > 0; k--) {
    const [n, count] = new Uint32Array(buffer, at + 12, 2); at += 20;
    run(new Uint16Array(buffer, at, n * 3), 3); at += (n * 3 + (n & 1)) * 2;
    run(new Int8Array(buffer, at, n * 4), 4); at += n * 4; run(new Uint8Array(buffer, at, n * 4), 4); at += n * 4;
    const wide = n > 65535; run(wide ? new Uint32Array(buffer, at, count) : new Uint16Array(buffer, at, count), 3); at += wide ? count * 4 : (count + (count & 1)) * 2;
  }
}
function unpackRocks(buffer, number, outer) {
  const head = new Uint32Array(buffer, 0, 2); if (head[0] !== number) return null;
  const pieces = []; let at = 8;
  for (let k = 0; k < head[1]; k++) {
    const fine = outer ? FAR_FINE : FINE, spot = outer ? [...new Int32Array(buffer, at, 3)] : [X0, Z0]; if (outer) at += 12;
    const [n, count] = new Uint32Array(buffer, at, 2); at += 8;
    const a = new Uint16Array(buffer, at, n * 3); at += (n * 3 + (n & 1)) * 2;
    const b = new Int8Array(buffer, at, n * 4); at += n * 4;
    const c = new Uint8Array(buffer, at, n * 4); at += n * 4;
    const wide = n > 65535, ix = wide ? new Uint32Array(buffer, at, count) : new Uint16Array(buffer, at, count); at += wide ? count * 4 : (count + (count & 1)) * 2;
    const pos = new Float32Array(n * 3);
    for (let v = 0; v < n * 3; v += 3) { pos[v] = a[v] / fine + spot[0] - 8; pos[v + 1] = a[v + 1] / fine - 8; pos[v + 2] = a[v + 2] / fine + spot[1] - 8; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(b, 4, true));
    g.setAttribute('stone', new THREE.BufferAttribute(c, 4, true));
    g.setIndex(new THREE.BufferAttribute(ix, 1)); g.computeBoundingSphere();
    if (outer) g.userData.at = spot;
    pieces.push(g);
  }
  return pieces;
}

// ---------- the rest of the map ----------
// Saved in public/models/rocks-outer.bin. It fits as long as the land outside the headland, SPIRES and FAR_VERSION stay the
// same. After a change: open ?rocks=fresh and save the result of await __savanna.rocks.outer.file() over it.
const FAR_VERSION = 3;
function farNumber() {
  let h = FAR_VERSION * 7919;
  for (let z = -HALF; z <= HALF; z += 8) for (let x = -HALF; x <= HALF; x += 8) if (!inHeadland(x, z)) h = (Math.imul(h, 31) + Math.round(heightJ(x, z) * 50)) >>> 0;
  return h;
}
export async function farPieces() {
  const number = farNumber();
  if (!new URLSearchParams(location.search).has('rocks')) try {
    const reply = await fetch(import.meta.env.BASE_URL + 'models/rocks-outer.bin');
    const whole = reply.ok ? await unsqueeze(await reply.arrayBuffer(), number) : null, saved = whole && unpackRocks(whole, number, true);
    if (saved) return { pieces: saved, saved: true };
  } catch { /* no usable file: work it out below */ }
  const pieces = [], count = Math.floor(2 * HALF / FAR_SIZE);
  for (let b = 0; b < count; b++) {
    for (let a = 0; a < count; a++) {
      const place = farPlace(a, b, 1); let any = false;
      for (let z = place.Z0 - 8; z <= place.Z0 + FAR_SIZE + 8 && !any; z += 2) for (let x = place.X0 - 8; x <= place.X0 + FAR_SIZE + 8; x += 2) if (Math.max(Math.abs(x), Math.abs(z)) < HALF - 2 && sampleGroundGrid(Rg, x, z) > 0.1) { any = true; break; }
      if (any) for (const every of [1, 2]) for (const g of buildRockPieces(farPlace(a, b, every))) { g.userData.at = [place.X0, place.Z0, every]; pieces.push(g); }
    }
    await new Promise((go) => setTimeout(go));   // keep the game answering while it works
  }
  return { pieces, saved: false, file: () => squeeze(packRocks(pieces, number), number) };
}
async function rockPieces() {
  const number = landNumber();
  if (!new URLSearchParams(location.search).has('rocks')) try {
    const reply = await fetch(import.meta.env.BASE_URL + 'models/rocks.bin');
    const saved = reply.ok ? unpackRocks(await reply.arrayBuffer(), number) : null;
    if (saved) return { pieces: saved, saved: true };
  } catch { /* no usable file: work it out below */ }
  const pieces = buildRockPieces();
  return { pieces, saved: false, file: () => packRocks(pieces, number) };
}

// Highest rock over each square metre, so the camera can stay out of it. -99 = no rock there.
const TW = CLIFF_DETAIL.maxX - X0, TD = CLIFF_DETAIL.maxZ - Z0, tops = new Float32Array(TW * TD).fill(-99);
const topCell = (x, z) => { const i = Math.floor(x - X0), j = Math.floor(z - Z0); return i < 0 || j < 0 || i >= TW || j >= TD ? -1 : j * TW + i; };
const farTops = new Map(), farKey = (x, z) => Math.floor((x + HALF) / FAR_SIZE) * 64 + Math.floor((z + HALF) / FAR_SIZE);
const farCell = (x, z) => Math.floor((z + HALF) % FAR_SIZE / 2) * (FAR_SIZE / 2) + Math.floor((x + HALF) % FAR_SIZE / 2);   // 2 m squares
export const rockTopAt = (x, z) => { const c = topCell(x, z); if (c >= 0) return tops[c]; const t = farTops.get(farKey(x, z)); return t ? t[farCell(x, z)] : -99; };

export async function createRocks(scene, sunDir, grit) {
  const mat = new THREE.MeshLambertNodeMaterial();
  const sun = uniform(sunDir);
  const N = normalWorldGeometry, P = positionWorld;
  // the photo grain from all three sides, so it never smears down a wall
  const w0 = abs(N).pow(4), w = w0.div(w0.x.add(w0.y).add(w0.z));
  const grain = (s) => texture(grit, P.zy.mul(s)).mul(w.x).add(texture(grit, P.xz.mul(s)).mul(w.y)).add(texture(grit, P.xy.mul(s)).mul(w.z));
  const fine = grain(0.21), wide = grain(0.047), outside = smoothstep(1010, 1090, max(abs(P.x), abs(P.z)));
  mat.normalNode = Fn(() => {
    const px = fwidth(P.x).add(fwidth(P.y)).add(fwidth(P.z)), near = float(1).sub(smoothstep(0.08, 0.6, px));
    const n = normalize(mix(normalViewGeometry, normalFlat, mix(0.55, 0.12, outside)));   // the outer rock has bigger faces: hide them
    const bump = vec3(fine.x.sub(0.5), 0, fine.y.sub(0.5)).mul(near.mul(0.55)).add(vec3(wide.x.sub(0.5), 0, wide.y.sub(0.5)).mul(0.35));
    return normalize(n.add(cameraViewMatrix.mul(vec4(bump, 0)).xyz));
  })();
  mat.colorNode = Fn(() => {
    const stone = attribute('stone', 'vec4'), open = stone.x, own = stone.y, y = P.y;
    const n1 = noiseT(P.xz.mul(0.05).add(y.mul(0.03))), n2 = noiseT(vec2(P.x.add(P.z).mul(0.16), y.mul(0.11)).add(3.0));
    // one warm stone, a little different from block to block, with rust stains: no level stripes
    const col = mix(C('#b98252'), C('#e0b17c'), smoothstep(0.15, 0.85, own.mul(0.55).add(n2.mul(0.45)))).toVar();
    col.assign(mix(col, C('#b26d41'), smoothstep(0.54, 0.78, n1).mul(0.45)));
    col.assign(mix(col, C('#d3bd97'), smoothstep(0.58, 0.8, noiseT(P.xz.mul(0.09).add(y.mul(0.07)).add(17.0))).mul(0.35)));
    col.mulAssign(wide.z.sub(0.5).mul(0.7).add(fine.z.sub(0.5).mul(0.45)).add(1));
    // pale dust on the tops, deep cracks, dark wet foot
    const flat = smoothstep(0.66, 0.90, N.y.add(wide.z.sub(0.5).mul(0.5)));
    col.assign(mix(col, mix(C('#dcbd84'), C('#cdaa63'), n2), flat.mul(smoothstep(2.5, 5, y)).mul(mix(0.8, 0.35, outside))));
    col.mulAssign(mix(vec3(0.36, 0.31, 0.34), vec3(1.10), smoothstep(0.08, 0.85, open)));
    // the Red Mesas and their crags are cut from redder stone (same edges as the red ground in ground.js)
    const red = smoothstep(1060, 1350, P.z.negate()).mul(smoothstep(-370, 120, P.x)).mul(smoothstep(1500, 1170, P.x));
    col.mulAssign(mix(vec3(1), vec3(1.0, 0.72, 0.58), red));
    // the outer edge takes the colour of the soil it comes out of
    const soil = mix(C('#b58d5c'), mix(C('#9c5230'), C('#c47a48'), n2), red).mul(wide.z.sub(0.5).mul(2.2).add(fine.z.sub(0.5).mul(1.4)).add(1));
    col.assign(mix(col, soil, stone.z.mul(outside).mul(0.85)));
    const wet = smoothstep(2.3, 0.3, y.add(n2.sub(0.5).mul(1.1)));
    col.assign(mix(col, col.mul(vec3(0.50, 0.49, 0.50)), wet));
    const facesSun = smoothstep(-0.13, 0.29, dot(N, sun));
    col.mulAssign(mix(vec3(1), mix(vec3(1.25, 1.34, 1.53), vec3(1.69, 1.53, 1.25), facesSun), duskLight.select(1, 0)));
    return col.mul(sunTint(P.xz)).mul(1.16);
  })();
  const headland = [], forward = new THREE.Vector3(), offset = new THREE.Vector3();
  let triangles = 0;
  tops.fill(-99);
  const { pieces, saved, file } = await rockPieces();
  for (const geometry of pieces) {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = 'rock0-cliff'; mesh.castShadow = mesh.receiveShadow = true;
    headland.push(mesh);
    scene.add(mesh); triangles += geometry.index.count / 3;
    const p = geometry.getAttribute('position').array;
    for (let v = 0; v < p.length; v += 3) { const c = topCell(p[v], p[v + 2]); if (c >= 0 && p[v + 1] > tops[c]) tops[c] = p[v + 1]; }
  }
  // The far rock arrives a moment after the start; nothing near the routes' start needs it.
  const spots = new Map(), outer = { ready: false, triangles: 0 };
  // All light versions share one mesh, so the distant rock is one draw call (owner 2026-12-15: "too many draw call"). Its
  // list of triangles is written again only when a piece comes into or goes out of view.
  let distant = null;
  const viewM = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const joinLight = (list) => {
    if (!list.length) return;
    const joined = mergeGeometries(list), all = joined.index.array, index = new THREE.BufferAttribute(new Uint32Array(all.length), 1);
    index.setUsage(THREE.DynamicDrawUsage); joined.setIndex(index); joined.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(joined, mat);
    mesh.name = 'rock0-cliff'; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false;
    scene.add(mesh);
    let start = 0;
    for (const g of list) {
      const { at } = g.userData, spot = spots.get(at[0] + ',' + at[1]);
      spot.light = { start, count: g.index.count, ball: g.boundingSphere }; start += g.index.count;
    }
    distant = { mesh, all, index, shown: '' };
  };
  outer.done = farPieces().then(({ pieces, saved, file }) => {
    const lights = [];
    for (const geometry of pieces) {
      const [x, z, every] = geometry.userData.at, key = x + ',' + z; if (!spots.has(key)) spots.set(key, {});
      outer.triangles += geometry.index.count / 3;
      if (every !== 1) { lights.push(geometry); continue; }
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.name = 'rock0-cliff'; mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false; scene.add(mesh);
      spots.get(key).close = mesh;
      const p = geometry.getAttribute('position').array;
      for (let v = 0; v < p.length; v += 3) {
        const key = farKey(p[v], p[v + 2]); let t = farTops.get(key); if (!t) farTops.set(key, t = new Float32Array((FAR_SIZE / 2) ** 2).fill(-99));
        const c = farCell(p[v], p[v + 2]); if (p[v + 1] > t[c]) t[c] = p[v + 1];
      }
    }
    joinLight(lights);
    Object.assign(outer, { ready: true, pieces: pieces.length, saved, file });
  });
  return { triangles, saved, file, outer,
    // pieces wholly inside the haze are not drawn, distant ones use their light version
    update(camera, far) {
      // Even the inland valley can face the original sea cliffs, behind
      // kilometres of opaque fog. The fog uses view depth, not radial distance.
      camera.getWorldDirection(forward);
      for (const mesh of headland) {
        const ball = mesh.geometry.boundingSphere;
        mesh.visible = offset.subVectors(ball.center, camera.position).dot(forward) < far + ball.radius + 16;
      }
      if (!distant) return;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(viewM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
      const draw = []; let shown = '';
      for (const spot of spots.values()) {
        const { close, light } = spot, b = close ? close.geometry.boundingSphere : light.ball, d = b.center.distanceTo(camera.position) - b.radius;
        spot.near = !light || (!!close && d < (spot.near ? 118 : 105));
        if (close) close.visible = spot.near && d < far;
        // nearer than 150 m a piece behind the view can still throw its shadow into it
        if (light && !spot.near && d < far && (d < 150 || frustum.intersectsSphere(b))) { draw.push(light); shown += light.start + ','; }
      }
      if (shown === distant.shown) return;
      let n = 0;
      for (const { start, count } of draw) { distant.index.array.set(distant.all.subarray(start, start + count), n); n += count; }
      distant.shown = shown; distant.mesh.visible = n > 0;
      distant.mesh.geometry.setDrawRange(0, n);
      distant.index.clearUpdateRanges(); distant.index.addUpdateRange(0, n); distant.index.needsUpdate = n > 0;
    } };
}
