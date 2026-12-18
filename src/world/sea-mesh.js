// The shape of the sea mesh, as plain number lists (no three.js here, so tools/sea-stats.mjs can count it).
// Near the shore the water keeps its 2 m points (shore waves and foam need them). Out in open water,
// where no shore wave reaches and the sea bed is smooth, a whole 16 m block is one flat fan of triangles:
// the colours there are worked out per pixel, so they look the same with far fewer triangles.
import { HALF, CELL, GN, Hg, SDg, shelterAt } from './coast.js';

export const BLOCK = 8;                    // cells per block side (16 m)
const NB = (GN - 1) / BLOCK;
const SHORE_FREE = 62;                     // past this "distance to shore" value the shore waves and surf are zero
const MIN_DEPTH = 1.5, DEPTH_ERR = 0.12;   // a calm block is at least this deep, and flat to within this (plus 2% of depth)

// A shelf from the nearest headland also extends into the older deep sea.
const depthAt = (k) => Math.max(-20, Hg[k], -1.5 - 0.042 * Math.max(0, SDg[k]));
// what the water shader reads as "distance to shore" (open, sheltered water counts as far)
// Compute only for shore cells instead of retaining another full world grid.
const shoreAt = (k, i, j) => SDg[k] + (200 - SDg[k]) * shelterAt(i, j);

// which 16 m blocks are calm open water
export const CALM = (() => {
  const calm = new Uint8Array(NB * NB), c = BLOCK / 2;
  const corner = [[-c, -c], [c, -c], [c, c], [-c, c]];
  for (let bj = 0; bj < NB; bj++) for (let bi = 0; bi < NB; bi++) {
    const i0 = bi * BLOCK, j0 = bj * BLOCK, at = (a, b) => (j0 + b) * GN + i0 + a;
    const hc = depthAt(at(c, c)), hk = corner.map(([x, y]) => depthAt(at(x + c, y + c)));
    let ok = true;
    for (let b = 0; b <= BLOCK && ok; b++) for (let a = 0; a <= BLOCK; a++) {
      const k = at(a, b), h = depthAt(k);
      if (h > -MIN_DEPTH || (SDg[k] < SHORE_FREE && shoreAt(k, i0 + a, j0 + b) < SHORE_FREE)) { ok = false; break; }
      // the depth the fan would show here (straight between its centre and two corners) against the real one
      const u = a - c, v = b - c;
      const n = v <= -Math.abs(u) ? 0 : u >= Math.abs(v) ? 1 : v >= Math.abs(u) ? 2 : 3;
      const [x1, y1] = corner[n], [x2, y2] = corner[(n + 1) % 4], det = x1 * y2 - x2 * y1;
      const s = (u * y2 - x2 * v) / det, t = (x1 * v - u * y1) / det;
      const shown = hc + s * (hk[n] - hc) + t * (hk[(n + 1) % 4] - hc);
      if (Math.abs(shown - h) > DEPTH_ERR - h * 0.02) { ok = false; break; }
    }
    calm[bj * NB + bi] = ok ? 1 : 0;
  }
  return calm;
})();
const isCalm = (bi, bj) => bi >= 0 && bj >= 0 && bi < NB && bj < NB && CALM[bj * NB + bi] === 1;
// a point on or inside a calm block stays level (no swell lift), so calm and detailed water meet without gaps
const level = (i, j) => {
  for (let bj = Math.floor((j - 1) / BLOCK); bj <= Math.floor(j / BLOCK); bj++)
    for (let bi = Math.floor((i - 1) / BLOCK); bi <= Math.floor(i / BLOCK); bi++) if (isCalm(bi, bj)) return true;
  return false;
};

// One square piece of sea, 'size' cells wide, starting at grid point (i0, j0). null when it is all dry land.
export function seaPiece(i0, j0, size) {
  const n = size + 1, idx = [], distant = [];
  const depth = (a, b) => depthAt((j0 + b) * GN + i0 + a);
  const tri = (p, q, r) => {   // always facing up
    const px = p % n, pz = (p / n) | 0, ax = (q % n) - px, az = ((q / n) | 0) - pz, bx = (r % n) - px, bz = ((r / n) | 0) - pz;
    if (az * bx - ax * bz >= 0) idx.push(p, q, r); else idx.push(p, r, q);
  };
  // On distant water share the edge of two fully wet fans. Keep every
  // point against the shore, a tile boundary or a near-detail neighbour.
  const wet = new Uint8Array((size / BLOCK) ** 2);
  const blocks = size / BLOCK;
  for (let j = 0; j < blocks; j++) for (let i = 0; i < blocks; i++) {
    if (isCalm(i0 / BLOCK + i, j0 / BLOCK + j)) continue;
    let full = true;
    for (let b = 0; b <= BLOCK && full; b++) for (let a = 0; a <= BLOCK; a++) {
      if (depth(i * BLOCK + a, j * BLOCK + b) > 0.6) { full = false; break; }
    }
    wet[j * blocks + i] = full ? 1 : 0;
  }
  for (let b0 = 0; b0 < size; b0 += BLOCK) for (let a0 = 0; a0 < size; a0 += BLOCK) {
    const first = idx.length;
    const bi = (i0 + a0) / BLOCK, bj = (j0 + b0) / BLOCK;
    if (isCalm(bi, bj)) {
      const mid = (b0 + BLOCK / 2) * n + a0 + BLOCK / 2;
      // four sides; a side shared with detailed water keeps all its points so the two fit exactly
      const sides = [
        [bi, bj - 1, (s) => b0 * n + a0 + s], [bi + 1, bj, (s) => (b0 + s) * n + a0 + BLOCK],
        [bi, bj + 1, (s) => (b0 + BLOCK) * n + a0 + s], [bi - 1, bj, (s) => (b0 + s) * n + a0],
      ];
      for (const [ni, nj, at] of sides) {
        const whole = isCalm(ni, nj) || ni < 0 || nj < 0 || ni >= NB || nj >= NB;
        if (whole) tri(mid, at(0), at(BLOCK));
        else for (let s = 0; s < BLOCK; s++) tri(mid, at(s), at(s + 1));
      }
      for (let k = first; k < idx.length; k++) distant.push(idx[k]);
      continue;
    }
    for (let b = b0; b < b0 + BLOCK; b++) for (let a = a0; a < a0 + BLOCK; a++) {
      if (Math.min(depth(a, b), depth(a + 1, b), depth(a, b + 1), depth(a + 1, b + 1)) > 0.6) continue;   // under dry land: never seen
      const p = b * n + a;
      idx.push(p, p + n, p + 1, p + 1, p + n, p + n + 1);
    }
    // Only simplify whole wet blocks in the far index. The full outline
    // stitches to either neighbour. Mixed shore cells keep every triangle.
    if (idx.length - first === 6 * BLOCK * BLOCK) {
      const tl = b0 * n + a0, br = tl + BLOCK * (n + 1), mid = (tl + br) / 2;
      const x = a0 / BLOCK, z = b0 / BLOCK, at = z * blocks + x;
      const fan = (start, step, join) => {
        const inc = join && wet[at] ? BLOCK : 1;
        for (let k = 0; k < BLOCK; k += inc) distant.push(mid, start + k * step, start + (k + inc) * step);
      };
      fan(tl, n, x && wet[at - 1]);
      fan(br - BLOCK, 1, z + 1 < blocks && wet[at + blocks]);
      fan(br, -n, x + 1 < blocks && wet[at + 1]);
      fan(tl + BLOCK, -1, z && wet[at - blocks]);
    } else for (let k = first; k < idx.length; k++) distant.push(idx[k]);
  }
  if (!idx.length) return null;
  // keep only the points that are used
  const slot = new Int32Array(n * n).fill(-1);
  let count = 0;
  for (let t = 0; t < idx.length; t++) { if (slot[idx[t]] < 0) slot[idx[t]] = count++; idx[t] = slot[idx[t]]; }
  const pos = new Float32Array(count * 3), ter = new Float32Array(count * 4), ek = new Float32Array(count);
  const sAt = (i, j) => SDg[Math.min(GN - 1, Math.max(0, j)) * GN + Math.min(GN - 1, Math.max(0, i))];
  for (let b = 0, p = 0; b < n; b++) for (let a = 0; a < n; a++, p++) {
    const v = slot[p]; if (v < 0) continue;
    const i = i0 + a, j = j0 + b, k = j * GN + i, x = -HALF + i * CELL, z = -HALF + j * CELL;
    pos.set([x, 0, z], v * 3);
    const dx = sAt(i + 1, j) - sAt(i - 1, j), dz = sAt(i, j + 1) - sAt(i, j - 1), l = Math.hypot(dx, dz) || 1;
    ter.set([depthAt(k), shoreAt(k, i, j), dx / l, dz / l], v * 4);
    const m = Math.max(Math.abs(x), Math.abs(z));
    ek[v] = level(i, j) ? 0 : 1 - Math.min(1, Math.max(0, (m - (HALF - 40)) / 36));
  }
  for (let k = 0; k < distant.length; k++) distant[k] = slot[distant[k]];
  return { pos, ter, ek, idx, distant };
}
