// The ground uses 128 m tiles with detail selected by camera distance, plus a coarse outer
// sheet that carries the land on to the horizon. Sand, dune grass, savanna
// grass and cliff rock are painted by the shader; the wash of the waves on the beach is our toon
// water's (toon-water.js).
import * as THREE from 'three/webgpu';
import { mergeAttributes } from 'three/addons/utils/BufferGeometryUtils.js';
import { Fn, If, attribute, cameraViewMatrix, vec3, vec4, abs, dot, sqrt, positionWorld, positionView, normalWorld, normalWorldGeometry, normalViewGeometry, normalFlat, normalize, vec2, float, mix, smoothstep, max, exp, pow, length, fwidth, dFdx, dFdy, sin, floor, fract, time, vertexStage, texture, uniform } from 'three/tsl';
import { noiseT, fbmT, hashT } from '../noise.js';
import { HW } from './stage.js';
import { localRutRange, localRutSample, RUT_WIN, rutSample } from '../rally/ruts.js';
import { HALF, CELL, GN, CLIFF_DETAIL, Hg, Fg, Rg, SDg, Tg, Wg, Pg, shelterAt, landJ, heightJ, sampleGroundGrid, sunTint, C, roadAt, SAFARI, WATERHOLE, poolShoreM } from './coast.js';
import { lookColor, lookNumber, duskLight } from './look.js';
import { wNoise, rs, aaStep, foamLace, scallop, swashBase, toonSwash, shoreFoam, PALETTE, lagoonBankMask, LAGOON_SILT } from './toon-water.js';

export const SAND_HEX = '#f2e0b7';
const PIECE = 64;   // cells per piece (128 m)
const TILE_SIZE = PIECE * CELL;
const NEAR_DETAIL = 80, MID_DETAIL = 235, DETAIL_MARGIN = 12;   // metres from the nearest part of a tile

// salt-pan crust: distance to the nearest crack between polygons (F2 - F1 of a cell pattern)
const crackT = Fn(([p]) => {
  const i = floor(p), f = fract(p);
  const d1 = float(8).toVar(), d2 = float(8).toVar();
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    const g = vec2(x, y), c = i.add(g);
    const r = g.add(vec2(hashT(c), hashT(c.add(17.3))).mul(0.85)).sub(f), d = dot(r, r);
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); }).ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  }
  return sqrt(d2).sub(sqrt(d1));
}).setLayout({ name: 'crackT', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
// Close-up sand detail, the photo maps from Driftline Rally (game/assets): tangent normals in R and G, brightness in B.
// dune-surface = loose wind-blown sand (about 7.5 m across), ground102-packed = packed road grit (about 2 m across).
function detailMap(file) {
  const t = new THREE.TextureLoader().load(import.meta.env.BASE_URL + 'textures/' + file);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace;
  return t;
}
export const LOOSE = detailMap('dune-surface.png'), PACKED = detailMap('ground102-packed.png');
// A seamless layer of dry thatch below the upright blades. Bake once, in world metres.
function strawTile() {
  const canvas = document.createElement('canvas');
  const size = canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  let seed = 2167;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  ctx.fillStyle = '#565656';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1150; i++) {
    const cx = rand() * size, cy = rand() * size;
    const yaw = rand() * Math.PI;
    for (let j = 0; j < 6; j++) {
      const a = yaw + (rand() - 0.5) * 1.25, len = 10 + rand() * 29;
      const x = cx + (rand() - 0.5) * 20, y = cy + (rand() - 0.5) * 20;
      const dx = len * Math.cos(a), dy = len * Math.sin(a);
      const bend = rand() * 0.36 - 0.18;
      const tone = 36 + Math.floor(rand() * 216);
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      for (let u = x < 52 ? size : 0; u >= (x > size - 52 ? -size : 0); u -= size) {
        for (let v = y < 52 ? size : 0; v >= (y > size - 52 ? -size : 0); v -= size) {
          const mx = x + u + dx * 0.5 - dy * bend, my = y + v + dy * 0.5 + dx * bend;
          ctx.beginPath();
          ctx.moveTo(x + u, y + v);
          ctx.quadraticCurveTo(mx - dy * 0.08, my + dx * 0.08, x + u + dx, y + v + dy);
          ctx.quadraticCurveTo(mx + dy * 0.08, my - dx * 0.08, x + u, y + v);
          ctx.fill();
        }
      }
    }
  }
  const tile = new THREE.CanvasTexture(canvas);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  return tile;
}
const STRAW = strawTile();
const windUV = (P) => vec2(P.x.mul(0.58).add(P.y.mul(0.8146)), P.y.mul(0.58).sub(P.x.mul(0.8146)));
// wind ripples: a long gentle rise and a short steep drop, about 0.7 m apart, wavy, forking where a second set blends in
const RIP_DIR = [0.86, -0.51];
const ripProfile = (f) => smoothstep(0.0, 0.62, f).mul(float(1).sub(smoothstep(0.62, 1.0, f)));
// tyre tracks as a height (m): the groove pressed in, the loose ridge beside it
// owner 2026-12-11 "terrain needs to react more to wheels": grooves about 2.5 times deeper in the lighting, darker in colour
const rutH = (P) => { const r = localRutSample(P); return r.y.mul(0.016).sub(r.x.mul(0.045)); };

// grid lines of the coarse outer sheet: every 64 m across the square, then wider and wider
export const RING = (() => {
  const l = [];
  for (let x = -(HALF - 64); x <= HALF - 64; x += 64) l.push(x);
  l.push(HALF); l.unshift(-HALF);
  for (let s = 64, x = HALF; x < 6000;) { s *= 1.3; x = Math.min(6000, x + s); l.push(x); l.unshift(-x); }
  return l;
})();

// Coarser cells inside a tile use the same sampled positions and normals as the original grid.
// Keep every vertex along its outline. A fan stitches each coarse edge cell to that outline,
// so a neighbouring tile can change detail without opening a gap.
function addTileIndices(indices, height, count, stride) {
  const row = count + 1;
  const edgeFan = (center, start, end, step) => {
    for (let i = start; i !== end; i += step) indices.push(center, i, i + step);
  };
  for (let b = 0; b < count; b += stride) for (let a = 0; a < count; a += stride) {
    const p = b * row + a, q = p + stride, r = p + stride * row, s = r + stride;
    const center = p + (row + 1) * (stride / 2);
    const left = a === 0, right = a + stride === count;
    const top = b === 0, bottom = b + stride === count;
    let highest = Math.max(height(p), height(q), height(r), height(s));
    if (stride > 1 && highest < -0.7) {
      highest = Math.max(highest, height(center));
      // A dry point on an outside edge also belongs to the adjacent tile.
      for (let d = 1; d < stride && highest < -0.7; d++) {
        if (left) highest = Math.max(highest, height(p + d * row));
        if (right) highest = Math.max(highest, height(q + d * row));
        if (top) highest = Math.max(highest, height(p + d));
        if (bottom) highest = Math.max(highest, height(r + d));
      }
    }
    if (highest < -0.7) continue;
    if (stride === 1 || !(left || right || top || bottom)) {
      indices.push(p, r, q, q, r, s);
      continue;
    }
    edgeFan(center, p, r, (left ? 1 : stride) * row);
    edgeFan(center, r, s, bottom ? 1 : stride);
    edgeFan(center, s, q, -(right ? 1 : stride) * row);
    edgeFan(center, q, p, -(top ? 1 : stride));
  }
}

// Keep a compact version of each distant tile. Its outline and normals are
// identical to the close version, but it only stores vertices used at stride 4.
function pieceGeometry(i0, j0, distant = false) {
  const x0 = -HALF + i0 * CELL, z0 = -HALF + j0 * CELL;
  const fine = x0 >= CLIFF_DETAIL.minX && x0 + PIECE * CELL <= CLIFF_DETAIL.maxX
    && z0 >= CLIFF_DETAIL.minZ && z0 + PIECE * CELL <= CLIFF_DETAIL.maxZ;
  const step = fine ? CLIFF_DETAIL.step : CELL;
  const count = PIECE * CELL / step;
  const n = count + 1;
  const compact = distant && !fine;
  const idx = [], slots = compact ? new Int16Array(n * n).fill(-1) : null;
  let vertices = n * n;
  if (compact) {
    const first = j0 * GN + i0;
    addTileIndices(idx, p => Hg[first + Math.floor(p / n) * GN + p % n], count, 4);
    if (!idx.length) return null;
    vertices = 0;
    for (let t = 0; t < idx.length; t++) {
      const p = idx[t];
      if (slots[p] < 0) slots[p] = vertices++;
      idx[t] = slots[p];
    }
  }
  const pos = new Float32Array(vertices * 3), nor = new Float32Array(vertices * 3);
  const gd = new Float32Array(vertices * 4), gt = new Float32Array(vertices * 4);
  const gs = new Float32Array(vertices), gp = new Float32Array(vertices);
  const hAt = (i, j) => Hg[Math.min(GN - 1, Math.max(0, j)) * GN + Math.min(GN - 1, Math.max(0, i))];
  let minY = Infinity, maxY = -Infinity;
  for (let b = 0, p = 0; b < n; b++) for (let a = 0; a < n; a++, p++) {
    const v = compact ? slots[p] : p;
    if (v < 0) continue;
    const x = x0 + a * step, z = z0 + b * step;
    const i = i0 + a * step / CELL, j = j0 + b * step / CELL, k = j * GN + i;
    const h = fine ? heightJ(x, z) : Hg[k];
    minY = Math.min(minY, h); maxY = Math.max(maxY, h);
    const nx = fine ? heightJ(x - CELL, z) - heightJ(x + CELL, z) : hAt(i - 1, j) - hAt(i + 1, j);
    const nz = fine ? heightJ(x, z - CELL) - heightJ(x, z + CELL) : hAt(i, j - 1) - hAt(i, j + 1);
    const scale = Math.hypot(nx, 2 * CELL, nz);
    pos.set([x, h, z], v * 3);
    nor.set([nx / scale, 2 * CELL / scale, nz / scale], v * 3);
    const sh = shelterAt(i, j);
    const sd = fine ? sampleGroundGrid(SDg, x, z) : SDg[k];
    const fresh = (fine ? sampleGroundGrid(Fg, x, z) : Fg[k]) / 255;
    const lo = fine ? landJ(x, z) : null;
    const stone = fine ? lo.rock : Rg[k];
    // gd.x is wave exposure. gd.w keeps the real shore distance in sheltered water.
    gd.set([sd + (-200 - sd) * sh, fresh, stone, Math.max(-96, Math.min(96, sd))], v * 4);
    // gt.w = signed metres from the road's centre line: it stays exact between the 2 m points, the plain distance does not
    const wadiV = fine ? lo.wadi : Wg[k] / 255, panV = fine ? lo.pan : Pg[k] / 255, latV = fine ? Math.min(lo.lat, 60) : Tg[k];
    const tr = latV < 30 ? roadAt(x, z) : null;
    gt.set([latV, wadiV, panV, tr && tr.i >= 0 ? Math.max(-60, Math.min(60, tr.lat)) : 60], v * 4);
    // gs = signed metres from the Safari bush track's centre line (30 = far)
    const st = SAFARI.trackAt(x, z);
    gs[v] = st.i >= 0 ? Math.max(-30, Math.min(30, st.lat)) : 30;
    // gp = metres outside the waterhole's waterline (60 = far)
    gp[v] = Math.abs(x - WATERHOLE[0]) < 190 && Math.abs(z - WATERHOLE[1]) < 160 ? Math.max(-60, Math.min(60, poolShoreM(x, z))) : 60;
  }
  const ranges = [];
  const addRange = (stride) => {
    const start = idx.length;
    addTileIndices(idx, p => pos[p * 3 + 1], count, stride);
    ranges.push({ start, count: idx.length - start });
  };
  if (compact) ranges.push({ start: 0, count: idx.length });
  else {
    addRange(1);
    if (!idx.length) return null;
    addRange(2);
    addRange(4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('gd', new THREE.BufferAttribute(gd, 4));
  g.setAttribute('gs', new THREE.BufferAttribute(gs, 1));
  g.setAttribute('gp', new THREE.BufferAttribute(gp, 1));
  g.setAttribute('gt', new THREE.BufferAttribute(gt, 4));
  g.setIndex(idx);
  g.setDrawRange(ranges[0].start, ranges[0].count);
  g.computeBoundingSphere();
  return { geometry: g, ranges, minY, maxY, centerX: x0 + TILE_SIZE / 2, centerZ: z0 + TILE_SIZE / 2,
    i0, j0, compact, level: compact ? 2 : 0 };
}

// The coarse tiles never change shape. Pool their vertices once and draw
// only the visible tiles in a single indexed mesh. A tile entering the
// close set uses its separate, higher-detail mesh instead.
function batchGround(scene, mat, tiles) {
  const parts = tiles.filter(t => t.compact);
  const geometry = new THREE.BufferGeometry();
  for (const key of Object.keys(parts[0].geometry.attributes)) {
    geometry.setAttribute(key, mergeAttributes(parts.map(t => t.geometry.attributes[key])));
  }
  let vertices = 0, capacity = 0;
  for (const t of parts) {
    t.first = vertices;
    t.faces = t.geometry.index.array;
    t.visibleFar = false;
    vertices += t.geometry.attributes.position.count;
    capacity += t.faces.length;
    t.geometry = null;
  }
  const index = new THREE.BufferAttribute(new Uint32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = 'ground-batch';
  mesh.receiveShadow = true;
  mesh.visible = mesh.frustumCulled = false;
  scene.add(mesh);
  const frustum = new THREE.Frustum(), view = new THREE.Matrix4();
  return (camera) => {
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view, camera.coordinateSystem, camera.reversedDepth);
    let changed = false;
    for (const t of parts) {
      const show = t.level === 2 && t.inRange && frustum.intersectsSphere(t.bound);
      if (show !== t.visibleFar) { t.visibleFar = show; changed = true; }
    }
    if (!changed) return;
    let n = 0;
    for (const t of parts) if (t.visibleFar) {
      const faces = t.faces;
      for (let i = 0; i < faces.length; i++) index.array[n++] = t.first + faces[i];
    }
    geometry.setDrawRange(0, n);
    mesh.visible = n > 0;
    if (n) {
      index.clearUpdateRanges();
      index.addUpdateRange(0, n);
      index.needsUpdate = true;
    }
  };
}

function ringGeometry() {
  const L = RING, n = L.length, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), gd = new Float32Array(n * n * 4), gt = new Float32Array(n * n * 4), idx = [];
  for (let j = 0, v = 0; j < n; j++) for (let i = 0; i < n; i++, v++) {
    const x = L[i], z = L[j], o = landJ(x, z), h = o.h, fresh = o.fresh, rock = o.rock;
    gt.set([Math.min(o.lat, 60), o.wadi, o.pan, Math.min(o.lat, 60)], v * 4);
    const e = 6, nx = landJ(x - e, z).h - landJ(x + e, z).h, nz = landJ(x, z - e).h - landJ(x, z + e).h, l = Math.hypot(nx, 2 * e, nz);
    // inside the square the sheet dips under the detailed ground
    const m = Math.max(Math.abs(x), Math.abs(z)), drop = m <= HALF - 64 ? 8 : m <= HALF ? 1.5 : 0;
    pos.set([x, h - drop, z], v * 3); nor.set([nx / l, 2 * e / l, nz / l], v * 3);
    gd.set([h < 0 ? 200 : -200, fresh, rock, h < 0 ? 96 : -96], v * 4);
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (Math.max(Math.abs(L[i]), Math.abs(L[i + 1]), Math.abs(L[j]), Math.abs(L[j + 1])) <= HALF - 64) continue;
    const p = j * n + i, q = p + 1, r = p + n, s = r + 1;
    if (Math.max(pos[p * 3 + 1], pos[q * 3 + 1], pos[r * 3 + 1], pos[s * 3 + 1]) < -1.5) continue;
    idx.push(p, r, q, q, r, s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('gd', new THREE.BufferAttribute(gd, 4));
  g.setAttribute('gt', new THREE.BufferAttribute(gt, 4));
  g.setAttribute('gs', new THREE.BufferAttribute(new Float32Array(n * n).fill(30), 1));   // no Safari track out here
  g.setAttribute('gp', new THREE.BufferAttribute(new Float32Array(n * n).fill(60), 1));   // and no waterhole
  g.setIndex(idx);
  return g;
}

// Beyond opaque fog only the skyline matters. One light height sheet keeps
// that outline against the sky without submitting hundreds of invisible tiles.
function fogBackdrop(scene) {
  const far = uniform(scene.fog.far);
  const steps = 2 * HALF / 32;
  const geometry = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, steps, steps);
  geometry.rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.max(0, heightJ(p.getX(i), p.getZ(i))));
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.maskNode = positionView.z.negate().greaterThan(far);
  const backdrop = new THREE.Mesh(geometry, mat);
  backdrop.name = 'ground-horizon';
  scene.add(backdrop);
  // A horizon always spans the whole map, but most of it is behind the
  // camera. Cull coarse blocks without altering any visible heights.
  const indices = geometry.index.array, bins = [], block = 8;
  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), delta = new THREE.Vector3();
  for (let j = 0; j < steps; j += block) for (let i = 0; i < steps; i += block) {
    const faces = new Uint16Array(block * block * 6);
    const bounds = new THREE.Box3();
    for (let r = 0; r < block; r++) {
      const start = ((j + r) * steps + i) * 6;
      faces.set(indices.subarray(start, start + block * 6), r * block * 6);
    }
    for (const idx of faces) bounds.expandByPoint(delta.fromBufferAttribute(p, idx));
    bins.push({ faces, sphere: bounds.getBoundingSphere(new THREE.Sphere()), visible: null });
  }
  geometry.index.setUsage(THREE.DynamicDrawUsage);
  return (camera, forward) => {
    far.value = scene.fog.far;
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    let changed = false;
    for (const b of bins) {
      const behindFog = delta.subVectors(b.sphere.center, camera.position).dot(forward) + b.sphere.radius >= far.value;
      const visible = behindFog && frustum.intersectsSphere(b.sphere);
      if (visible !== b.visible) { changed = true; b.visible = visible; }
    }
    if (!changed) return;
    let count = 0;
    for (const b of bins) if (b.visible) { indices.set(b.faces, count); count += b.faces.length; }
    backdrop.visible = count > 0;
    geometry.setDrawRange(0, count);
    if (count) {
      geometry.index.clearUpdateRanges(); geometry.index.addUpdateRange(0, count); geometry.index.needsUpdate = true;
    }
  };
}

// Pebbles lying on the road: one round stone per square of a grid, some squares empty. Returns (stone, its shadow, lit side).
const SUN_XZ = [-0.72, lookNumber(0.70, 0.70, -0.88)];   // which way the sun is, flat on the ground (main.js SUN)
const pebbles = (P, scale, seed, dens) => {
  const g = P.mul(scale), i = floor(g).add(seed), f = fract(g);
  const c = vec2(hashT(i), hashT(i.add(31.7))).mul(0.48).add(0.26), r = hashT(i.add(7.1)).mul(0.11).add(0.067);
  const q = f.sub(c), qq = vec2(q.x.mul(hashT(i.add(3.3)).mul(0.6).add(0.75)), q.y);
  const aa = fwidth(g.x).add(fwidth(g.y)).mul(0.7).add(0.012);
  const on = smoothstep(dens.add(0.02), dens.sub(0.02), hashT(i.add(11.9))).mul(float(1).sub(smoothstep(0.17, 0.48, aa)));
  const body = float(1).sub(smoothstep(r.sub(aa), r.add(aa), length(qq))).mul(on);
  const shade = float(1).sub(smoothstep(r.sub(aa), r.add(aa), length(qq.add(vec2(SUN_XZ[0], SUN_XZ[1]).mul(r.mul(0.7)))))).mul(on);
  const lit = smoothstep(-0.02, 0.03, qq.x.mul(SUN_XZ[0]).add(qq.y.mul(SUN_XZ[1])));
  return vec3(body, shade, lit);
};

export function createGround(scene, grassShade, sunDir, bodyShade) {
  const SAND = lookColor(SAND_HEX, SAND_HEX, '#f3d097'), SAND2 = lookColor('#e1c18e', '#e1c18e', '#e6b575');
  const SHALLOW = C(PALETTE.shallow), FOAM = C('#f8ffff');
  const sun = uniform(sunDir);
  const mat = new THREE.MeshLambertNodeMaterial();
  // Read the vehicle footprint in the ground pass. No extra shadow map or mesh.
  const vehicle = uniform(new THREE.Vector4(1e6, 1e6, 0, 1)); // x, z, sin, cos
  const body = uniform(new THREE.Vector3()); // half width, half length, contact
  const tyres = Array.from({ length: 4 }, () => uniform(new THREE.Vector4()));
  const offset = positionWorld.xz.sub(vehicle.xy);
  const rangeSq = dot(offset, offset);
  // The bias for distant scenery leaves a visible gap below the wheels.
  // Bring the sun shadow back to the surface only around the active car.
  const close = float(1).sub(smoothstep(10, 42, rangeSq));
  mat.receivedShadowPositionNode = positionWorld.sub(
    sun.mul(0.43).add(normalWorldGeometry.mul(0.20)).mul(close));
  const mapP = positionWorld.xz;
  const loose = texture(LOOSE, windUV(mapP).mul(0.133));
  const grit = texture(PACKED, mapP.mul(0.48));
  mat.normalNode = Fn(() => {
    const grade = float(1).sub(normalWorldGeometry.y);
    const stone = smoothstep(0.18, 0.42, attribute('gd', 'vec4').z);
    const faceted = smoothstep(0.16, 0.44, grade).mul(stone).mul(0.12);
    const base = normalize(mix(normalViewGeometry, normalFlat, faceted));
    // tyre grooves: slope of the rut height, turned into the view
    const P = mapP, e = 0.09, px = fwidth(P.x).add(fwidth(P.y));
    const gW = vec3(0).toVar();
    If(px.lessThan(1.5).and(localRutRange(P).lessThan(RUT_WIN / 2 - 4)), () => {
      const h0 = rutH(P);
      const near = float(1).sub(smoothstep(0.2, 1.5, px));
      gW.assign(vec3(h0.sub(rutH(P.add(vec2(e, 0)))).div(e), 0, h0.sub(rutH(P.add(vec2(0, e)))).div(e)).mul(near));
    });
    // photo detail: grit on the road, wind-blown sand elsewhere; fades out before it gets smaller than a pixel
    const tdist = attribute('gt', 'vec4').x, onRoad = float(1).sub(smoothstep(HW - 0.5, HW + 1.0, tdist));
    const fine = float(1).sub(smoothstep(0.25, 2.5, fwidth(P.x).add(fwidth(P.y))));
    const trail = float(1).sub(smoothstep(1.5, 3.2, abs(attribute('gs', 'float'))));
    const dn = mix(loose.xy.sub(0.5).mul(0.55), grit.xy.sub(0.5).mul(1.08), max(onRoad, trail)).mul(fine);
    const dW = vec3(dn.x, 0, dn.y.negate());
    return normalize(base.add(cameraViewMatrix.mul(vec4(gW.add(dW), 0)).xyz));
  })();
  const terBase = vertexStage(swashBase(positionWorld.xz, time));
  mat.colorNode = Fn(() => {
    const wp = positionWorld, P = wp.xz, y = wp.y, N = normalWorld, t = time;
    const gd = attribute('gd', 'vec4'), sd = gd.x, fresh = gd.y, rockK = gd.z;
    const px = fwidth(P.x).add(fwidth(P.y));
    const near = float(1).sub(smoothstep(0.15, 1.2, px)), mid = float(1).sub(smoothstep(1.2, 9.0, px));
    const n1 = noiseT(P.mul(0.05)), n2 = noiseT(P.mul(0.3).add(4.4)), n3 = noiseT(P.mul(0.012).add(9.0));

    // Weathered red tableland and windblown ochre in the south. The masks fade
    // outside the old square, keeping the original road surfaces unchanged.
    const highland = smoothstep(1060, 1350, P.y.negate()).mul(smoothstep(-370, 120, P.x))
      .mul(smoothstep(1500, 1170, P.x));
    const dunes = smoothstep(1100, 1380, P.y).mul(smoothstep(485, 920, P.x));
    // sand: two soft tones (the wind ripples and grain are added further down, over the road too)
    const sand = mix(SAND, SAND2, smoothstep(0.42, 0.62, noiseT(P.mul(0.022).add(3.0)))).toVar();
    sand.assign(mix(sand, C('#d0ad78'), smoothstep(0.57, 0.83, n1).mul(0.20)));

    // where plants start: sand below, patchy dune grass, then full cover
    const g = y.add(n1.sub(0.5).mul(1.8)).add(n2.sub(0.5).mul(0.4));
    const patch = noiseT(P.mul(0.11).add(7.0)).mul(0.7).add(noiseT(P.mul(0.4)).mul(0.3));
    const plantMask = smoothstep(2.0, 5.2, g).mul(1.6).sub(0.3).add(patch.sub(0.5).mul(0.9));
    // Sand grades through scattered dry ground and roots before the grass becomes continuous.
    const edgeGrain = n2.sub(0.5).mul(0.13).add(noiseT(P.mul(1.15)).sub(0.5).mul(0.11).mul(near));
    const grassK = smoothstep(0.28, 0.77, plantMask.add(edgeGrain));

    // Grass colours: olive coastal roots, dry straw inland and greener ground by the lagoon
    const coastal = mix(lookColor('#ad9e74', '#d2ad52', '#c19b60'), lookColor('#81855b', '#9c9a3c', '#858653'), smoothstep(0.35, 0.69, n1));
    const gold = mix(lookColor('#9f8656', '#c98a1c', '#bb874e'), lookColor('#c0a16e', '#e3a428', '#d8a25a'), smoothstep(0.32, 0.68, fbmT(P.div(180), 3))).toVar();
    gold.assign(mix(gold, lookColor('#d6bd8e', '#f0b83c', '#dfb978'), smoothstep(0.6, 0.8, noiseT(P.div(420).add(3.3))).mul(0.8)));
    gold.assign(mix(gold, lookColor('#898657', '#b8921f'), smoothstep(0.66, 0.84, noiseT(P.div(260).add(9.1))).mul(0.55)));
    // clear patches on the plain: red earth, pale straw, olive scrub
    // The earth patch is turned and bent first, so its edges wander instead of running dead straight
    // north-south or east-west (owner 2026-12-09: a ruler-straight bare strip in the grass). grass.js copies this.
    const bend = vec2(noiseT(P.div(19).add(vec2(40.0, 3.0))), noiseT(P.div(19).add(vec2(-7.0, 50.0)))).sub(0.5).mul(30.0);
    const PE = vec2(P.x.mul(0.8).sub(P.y.mul(0.6)), P.x.mul(0.6).add(P.y.mul(0.8))).add(bend);
    const earth = smoothstep(0.575, 0.67, noiseT(PE.div(46).add(11.0)).mul(0.75).add(noiseT(P.div(9).add(2.0)).mul(0.25)));
    const straw = smoothstep(0.585, 0.68, noiseT(P.div(70).add(21.0)).mul(0.8).add(noiseT(P.div(13).add(5.0)).mul(0.2)));
    const scrub = smoothstep(0.605, 0.70, noiseT(P.div(30).add(31.0)).mul(0.75).add(noiseT(P.div(7).add(8.0)).mul(0.25)));
    gold.assign(mix(gold, lookColor('#d7c18c', '#f4c450'), straw.mul(0.42)));
    gold.assign(mix(gold, lookColor('#8d895e', '#aa9a2a'), scrub.mul(0.42)));
    gold.assign(mix(gold, lookColor('#aa815e', '#cf8422', '#a86d49'), earth.mul(0.45)));
    const grass = mix(coastal, gold, smoothstep(4.0, 10.0, y.add(n3.sub(0.5).mul(7.0)))).toVar();
    grass.assign(mix(grass, lookColor('#687f55', '#6aa524', '#7e934e'), smoothstep(0.15, 0.7, fresh.add(n1.sub(0.5).mul(0.3))).mul(0.9)));
    // combed strokes in the grass, fading with distance
    const q = vec2(P.x.mul(0.93).add(P.y.mul(0.37)), P.y.mul(0.93).sub(P.x.mul(0.37)));
    grass.mulAssign(noiseT(vec2(q.x.div(0.7), q.y.div(3.2))).sub(0.5).mul(near).add(noiseT(vec2(q.x.div(5.0), q.y.div(24.0))).sub(0.5).mul(mid)).mul(0.2).add(1.0));
    const dry = smoothstep(0.54, 0.77, patch.add(n3.sub(0.5).mul(0.36))).mul(float(1).sub(fresh.mul(0.8)));
    grass.assign(mix(grass, lookColor('#b59e75', '#e2a634'), dry.mul(0.30)));
    const roots = grassK.mul(float(1).sub(grassK)).mul(4).mul(smoothstep(0.32, 0.76, n2)).mul(0.26);
    const alb = mix(mix(sand, mix(sand, lookColor('#806c46', '#a48145'), 0.54), roots), grass, grassK).toVar();

    // ---- rally terrain: dry riverbed, salt pan, the stage road, tyre tracks ----
    const gt = attribute('gt', 'vec4'), tdist = gt.x, wadiK = gt.y, panK = gt.z;
    const roadKv = float(0).toVar();
    // photo detail in the brightness: loose sand everywhere it is sandy, finer grit on the road (added below)
    const looseB = loose.z, gritB = grit.z, gritB2 = texture(PACKED, P.mul(0.13).add(0.37)).z;
    const fineD = float(1).sub(smoothstep(0.3, 3.0, px));
    alb.mulAssign(looseB.sub(0.5).mul(0.30).mul(fineD).mul(float(1).sub(grassK.mul(0.7))).add(1));
    const speck = noiseT(P.mul(7.3)).mul(0.65).add(noiseT(P.mul(2.9).add(5.1)).mul(0.35));
    // The same cover field drives blade height and the exposed soil between clumps.
    const turf = grassShade(wp, looseB);
    // Outside the first 2 km square, bare soil and rock take their pattern from the grit photo at three sizes instead of
    // soft blobs (owner 2026-12-15: "increase texture resolution, looks bad"). Each value is about -2 to 2.
    const wild = smoothstep(1010, 1090, max(abs(P.x), abs(P.y)));
    const grit28 = texture(PACKED, windUV(P).mul(0.036)).z.sub(0.484).mul(17), grit90 = texture(PACKED, P.mul(0.0112).add(0.21)).z.sub(0.484).mul(17);
    const grit8 = gritB2.sub(0.484).mul(17);
    const crumbs = grit28.mul(0.45).add(grit8.mul(0.40)).add(grit90.mul(0.35));
    const bare = float(1).sub(smoothstep(0.08, 0.84, turf.cover)).mul(grassK)
      .mul(smoothstep(2.4, 5.8, y)).mul(float(1).sub(rockK)).mul(mid);
    If(bare.greaterThan(0.002), () => {
      const fines = speck.sub(0.5).mul(near);
      const eroded = mix(n2.mul(0.48).add(patch.mul(0.34)).add(n1.mul(0.18)),
        n1.mul(0.30).add(patch.mul(0.16)).add(0.27).add(crumbs.mul(0.10)), wild).add(fines.mul(0.31));
      const clay = mix(lookColor('#886046', '#a96939', '#9f7858'), lookColor('#be945e', '#dcaa58', '#bf945f'),
        smoothstep(0.30, 0.61, eroded));
      const dust = mix(clay, lookColor('#d9b680', '#edc47e', '#e1af82'), smoothstep(0.56, 0.72, eroded));
      const slopeLight = dot(normalWorldGeometry.xz, sun.xz).mul(1.55).clamp(-0.32, 0.22);
      const gritShade = gritB.sub(0.5).mul(0.49).add(fines.mul(0.25)).mul(fineD);
      const soil = dust.mul(slopeLight.add(gritShade).add(0.96).add(crumbs.mul(0.10).mul(wild))).toVar();
      const chips = pebbles(P, 3.3, 83.7, smoothstep(0.31, 0.77, patch).mul(0.105).add(0.017));
      const rim = mix(C('#79624d'), C('#c6ad86'), chips.z);
      soil.mulAssign(float(1).sub(chips.y.mul(0.29)));
      soil.assign(mix(soil, rim, chips.x.mul(0.76)));
      alb.assign(mix(alb, soil, bare.mul(0.87)));
    });
    const laterite = mix(C('#a04b2c'), C('#db9250'), smoothstep(0.21, 0.76, n1.mul(0.40).add(n3.mul(0.35)).add(0.125).add(crumbs.mul(0.10)))).mul(crumbs.mul(0.08).add(1));
    alb.assign(mix(alb, laterite, highland.mul(float(1).sub(turf.cover.mul(0.78))).mul(0.78)));
    If(wadiK.greaterThan(0.001), () => {
      const bars = smoothstep(0.56, 0.66, noiseT(vec2(P.x.mul(0.05), P.y.mul(0.11)).add(13.0)));
      const wsand = mix(C('#d6c5a8'), C('#baaa90'), smoothstep(0.3, 0.7, n2)).toVar();
      wsand.assign(mix(wsand, mix(C('#92897a'), C('#aea08a'), speck), bars.mul(0.75)));
      wsand.mulAssign(float(1).sub(smoothstep(0.7, 0.82, speck).mul(near).mul(0.22)));
      const windSand = mix(C('#d17b3c'), C('#ffce80'), smoothstep(0.08, 0.86, n1.mul(0.45).add(n3.mul(0.55))));
      wsand.assign(mix(wsand, windSand.mul(looseB.sub(0.5).mul(0.25).mul(fineD).add(1)), dunes));
      alb.assign(mix(alb, wsand, wadiK));
    });
    const panCol = mix(C('#f4f0e6'), C('#e3d9c4'), smoothstep(0.35, 0.7, n2)).toVar();
    If(panK.greaterThan(0.001), () => {
      const fine = smoothstep(0.07, 0.0, crackT(P.mul(0.55))).mul(near.mul(0.7).add(0.3));
      const big = smoothstep(0.05, 0.0, crackT(P.mul(0.11).add(3.0))).mul(mid);
      panCol.assign(mix(panCol, C('#bdae94'), max(fine.mul(0.55), big.mul(0.4))));
      panCol.assign(mix(panCol, C('#d7c7a6'), smoothstep(0.6, 0.85, n1).mul(0.35)));
      alb.assign(mix(alb, panCol, panK));
    });
    // The stage road (owner 2026-12-10 "make it amazing, rally terrain is so so"): two dark packed wheel tracks, a pale
    // loose crown between them, streaks that run along the road, loose gravel piled at the edges, and crisp pebbles.
    If(tdist.lessThan(HW + 4.0), () => {
      // Between parallel branches the signed distance flips. Keep the
      // unsigned distance as a floor to avoid painting a third road there.
      const lat = max(abs(gt.w), tdist.sub(0.8));
      const wobA = noiseT(P.mul(0.21)).sub(0.5), wobB = noiseT(P.mul(0.9).add(3.0)).sub(0.5);
      const edge = lat.add(noiseT(P.mul(0.35)).sub(0.5).mul(0.8)).add(noiseT(P.mul(1.7)).sub(0.5).mul(0.22));
      const roadK = float(1).sub(aaStep(HW, edge));
      roadKv.assign(roadK);
      const sandy = max(float(1).sub(grassK), wadiK);
      // laterite gravel on the plain, packed pale sand on dunes, beach and riverbed, a grey crust on the pan
      const gravel = mix(C('#a68164'), C('#bb9475'), smoothstep(0.3, 0.72, n2)).toVar();
      gravel.assign(mix(gravel, C('#86796b'), smoothstep(0.55, 0.75, noiseT(P.mul(0.07).add(20.0))).mul(0.58)));   // darker damp stretches
      const packed = mix(alb, C('#bca989'), 0.28).mul(0.94);
      const road = mix(gravel, packed, sandy).toVar();
      road.mulAssign(gritB.sub(0.48).mul(0.44).add(gritB2.sub(0.5).mul(0.24)).mul(fineD.mul(0.8).add(0.2)).add(1));
      road.assign(mix(road, panCol.mul(0.93), panK));
      const firm = float(1).sub(panK.mul(0.7));   // the salt pan keeps only faint tracks
      // long streaks that follow the road
      const streak = noiseT(vec2(lat.mul(2.6), P.x.add(P.y).mul(0.05))).mul(0.6).add(noiseT(vec2(lat.mul(7.0).add(4.0), P.x.sub(P.y).mul(0.09))).mul(0.4));
      road.mulAssign(streak.sub(0.5).mul(0.2).mul(mid).add(1));
      // Two dry, compacted wheel tracks with a faint worn centre
      const tLat = lat.sub(0.8).add(wobA.mul(0.2));
      const track = smoothstep(0.45, 0.18, abs(tLat)).mul(streak.mul(0.5).add(0.65)).mul(firm);
      road.assign(mix(road, road.mul(mix(vec3(0.86, 0.82, 0.80), vec3(0.93, 0.90, 0.87), sandy)), track));
      const shine = smoothstep(0.13, 0.05, abs(tLat.add(wobB.mul(0.12)))).mul(near.mul(0.6).add(0.4)).mul(firm);
      road.assign(mix(road, road.mul(1.04), shine.mul(0.44)));
      // the loose crown between the tracks, and loose gravel thrown to the edges
      const crown = smoothstep(0.55, 0.2, lat.add(wobA.mul(0.35))).mul(firm);
      const windrow = smoothstep(HW - 1.05, HW - 0.25, lat.add(wobA.mul(0.8))).mul(firm);
      const looseK = max(crown, windrow);
      road.assign(mix(road, mix(road.mul(1.13), C('#cdb491'), 0.35), looseK.mul(0.75)));
      // Sparse gravel collects at the edges and between the wheel tracks.
      const dens = mix(float(0.07), float(0.34), looseK).mul(mix(0.38, 1, patch))
        .mul(float(1).sub(track.mul(0.8)));
      const gravelBits = pebbles(P, 5.7, 0.0, dens);
      const stone = gravelBits.x, stShade = gravelBits.y.mul(float(1).sub(stone));
      const stLit = gravelBits.z;
      const stoneCol = mix(mix(C('#947a60'), C('#b1a18b'), smoothstep(0.3, 0.7, speck)), mix(C('#d4bd9a'), C('#e0d0b5'), smoothstep(0.3, 0.7, speck)), stLit);
      road.mulAssign(float(1).sub(stShade.mul(0.21)));
      road.assign(mix(road, mix(stoneCol, packed.mul(mix(0.8, 1.15, stLit)), sandy.mul(0.6)), stone.mul(firm.mul(0.74).add(0.11))));
      // a low bank of thrown gravel outside the edge, and a dark line where the grass begins
      const berm = exp(edge.sub(HW + 0.65).div(0.58).pow(2.0).negate()).mul(float(1).sub(roadK));
      alb.assign(mix(alb, mix(alb.mul(1.08), road.mul(1.12), 0.5), berm.mul(0.6)));
      alb.mulAssign(float(1).sub(smoothstep(0.5, 0.0, abs(edge.sub(HW + 0.4))).mul(float(1).sub(roadK)).mul(grassK).mul(0.22)));
      // bigger stones thrown onto the verge: painted like the pebbles, so no rock on or beside the road uses any triangles
      // (owner 2026-12-10: "ensure the rocks on the road dont use any tris")
      const pV = pebbles(P, 3.3, 80.0, berm.mul(0.19).add(0.015)), vOn = float(1).sub(roadK).mul(smoothstep(HW + 2.1, HW + 1.25, edge));
      alb.mulAssign(float(1).sub(pV.y.mul(float(1).sub(pV.x)).mul(vOn).mul(0.36)));
      alb.assign(mix(alb, mix(C('#88775e'), mix(C('#c7ae8c'), C('#dcc9ad'), smoothstep(0.3, 0.7, speck)), pV.z), pV.x.mul(vOn)));
      alb.assign(mix(alb, road, roadK));
    });
    // ---- the waterhole's shore (owner's pictures 2026-12-10): pale sand at the waterline, darker damp earth behind
    // it, then the green bank ----
    const pm = attribute('gp', 'float');
    If(pm.lessThan(18.0), () => {
      const e = pm.add(noiseT(P.mul(0.27).add(12.0)).sub(0.5).mul(2.4));
      const mudK = float(1).sub(smoothstep(6.5, 13.0, e));
      const sandK = float(1).sub(smoothstep(2.2, 5.0, e));
      const mud = mix(lookColor('#75644a', '#86683f'), lookColor('#8a7758', '#9c7a4b'), noiseT(P.mul(0.9).add(3.0)));
      alb.assign(mix(alb, mud, mudK.mul(0.88)));
      const bank = mix(lookColor('#a58e70', '#d2b477', '#b18d76'), lookColor('#b9a67e', '#dcbd7e'), smoothstep(0.5, 4.5, e));
      const wet = float(1).sub(smoothstep(-0.45, 1.9, e.add(n2.sub(0.5).mul(0.6))));
      alb.assign(mix(alb, bank.mul(speck.sub(0.5).mul(0.28).add(1)).mul(float(1).sub(wet.mul(0.44))), sandK));
    });
    // ---- the Safari bush track (owner 2026-12-10: "less traveled roads, more natural"): no built road, only two worn
    // wheel ruts through the grass with a strip of trampled grass between and beside them ----
    const sLat = attribute('gs', 'float');
    If(abs(sLat).lessThan(4.0), () => {
      const wA = noiseT(P.mul(0.13).add(31.0)).sub(0.5), wB = noiseT(P.mul(0.8).add(9.0)).sub(0.5);
      const sa = abs(sLat.add(wA.mul(0.55)));                        // the pair of ruts wanders a little
      const rut = float(1).sub(smoothstep(0.17, 0.5, abs(sa.sub(0.8)).add(wB.mul(0.16))));
      const strip = float(1).sub(smoothstep(1.3, 2.7, sa.add(wB.mul(0.7))));
      const worn = noiseT(P.mul(0.045).add(70.0)).mul(0.55).add(0.55).min(1.0);   // fainter in places
      const off = float(1).sub(roadKv);
      const tramp = mix(alb, lookColor('#b7a077', '#dfb04e'), 0.5).mul(wB.mul(0.14).add(1.0));
      alb.assign(mix(alb, tramp, strip.mul(0.85).mul(off)));
      const earth = mix(lookColor('#8c7155', '#b5803c'), lookColor('#a98d69', '#d49d55'), noiseT(P.mul(1.1).add(4.0)));
      alb.assign(mix(alb, earth, rut.mul(worn).mul(0.92).mul(off)));
    });
    // Sand ripples are only evaluated where loose sand is visible and the wavelength still covers a pixel.
    const sandCover = max(float(1).sub(grassK), dunes.mul(wadiK)).mul(float(1).sub(roadKv)).mul(float(1).sub(panK)).mul(smoothstep(-0.2, 1.4, y));
    const rQ = vec2(P.x.mul(RIP_DIR[0]).add(P.y.mul(RIP_DIR[1])), P.y.mul(RIP_DIR[0]).sub(P.x.mul(RIP_DIR[1])));
    const ripplePx = fwidth(rQ.x).mul(2.55).add(fwidth(rQ.y).mul(0.3));
    const gradX = dFdx(P).toVar(), gradY = dFdy(P).toVar();
    If(sandCover.greaterThan(0.005).and(ripplePx.lessThan(0.43)), () => {
      const nA = texture(LOOSE, P.mul(0.011)).grad(gradX.mul(0.011), gradY.mul(0.011)).z;
      const nB = texture(LOOSE, P.mul(0.027).add(0.5)).grad(gradX.mul(0.027), gradY.mul(0.027)).z;
      const rPh = rQ.x.mul(2.55).add(nA.mul(7.2)).add(nB.mul(5.0)).add(sin(rQ.y.mul(0.23).add(nA.mul(3.8))).mul(1.3));
      const rMix = smoothstep(0.35, 0.65, nB);
      const rH = mix(ripProfile(fract(rPh)), ripProfile(fract(rPh.mul(1.16).add(nB.mul(5.3)))), rMix);
      const patchR = smoothstep(0.3, 0.62, nA.mul(0.6).add(nB.mul(0.4)));
      const rAmt = float(1).sub(smoothstep(0.14, 0.43, ripplePx)).mul(sandCover).mul(patchR.mul(0.78).add(0.22));
      alb.mulAssign(rH.sub(0.55).mul(0.24).mul(rAmt).add(1));
    });
    {
      // fine grain close by: single grains, a little coarser on the road
      const g18 = P.mul(18.0), speck = hashT(floor(g18)).sub(0.5).mul(float(1).sub(smoothstep(0.35, 0.8, fwidth(g18.x).add(fwidth(g18.y)))));
      alb.mulAssign(speck.mul(mix(0.09, 0.15, roadKv)).mul(float(1).sub(grassK.mul(0.6))).add(1));
    }
    {
      // Keep the packed soil visible over the broad colour bands of the Safari
      // path. Reuse both filtered scales, fading the fine grains at grazing angles.
      const rr = rutSample(P);
      const trail = float(1).sub(smoothstep(1.7, 3.2, abs(sLat))).mul(float(1).sub(roadKv));
      const detail = max(trail, bare.mul(0.66)).mul(float(1).sub(smoothstep(0.045, 0.24, px)));
      const grains = gritB.sub(0.482).mul(2.05).add(gritB2.sub(0.482).mul(0.78)).clamp(-0.37, 0.33);
      alb.mulAssign(grains.mul(detail).add(1));
      const groove = rr.x.mul(0.35).mul(grains.mul(-0.42).add(1));
      alb.mulAssign(float(1).sub(groove).add(rr.y.mul(0.13)));
    }

    // Flat faces reveal individual slabs. Only the top of each shelf carries
    // gold ground cover, and the narrow wet strip stays dark at the water.
    const steep = float(1).sub(normalWorldGeometry.y);
    const exposed = smoothstep(0.17, 0.53, steep);
    const cliffShore = rs(-127, -130, P.x).mul(rs(-255, -258, P.y)).mul(smoothstep(0.13, 0.24, rockK));
    const cliffFace = smoothstep(0.27, 0.64, rockK);
    const rock = mix(max(exposed, smoothstep(0.56, 0.93, rockK)), cliffFace, cliffShore).mul(smoothstep(HW + 1.0, HW + 4.0, gt.x));
    const soilOnShelf = cliffShore.mul(float(1).sub(cliffFace)).mul(smoothstep(4.5, 8, y));
    const goldShelf = mix(C('#ae9363'), C('#d1b482'), smoothstep(0.28, 0.70, n2.mul(0.6).add(n1.mul(0.40))));
    alb.assign(mix(alb, goldShelf, soilOnShelf));
    If(rock.greaterThan(0.005), () => {
      const own = crumbs.mul(0.17).add(0.45);
      const grain = mix(noiseT(vec2(P.x.mul(0.10).add(P.y.mul(0.15)).add(y.mul(0.046)), y.mul(0.106).add(P.y.mul(0.024)))), own, wild);
      const breakUp = smoothstep(0.28, 0.61, mix(n2, own, wild));
      const cleavage = rs(0.33, 0.19, grain).mul(exposed).mul(breakUp);
      const mineral = mix(noiseT(vec2(P.x.mul(0.057).add(y.mul(0.097)), P.y.mul(0.075).sub(y.mul(0.047)))), grit90.mul(0.10).add(grit28.mul(0.08)).add(0.47), wild);
      const slab = mix(C('#96705a'), C('#ba936f'), smoothstep(0.30, 0.63, mineral));
      const faceLight = N.x.mul(-0.64).add(N.z.mul(lookNumber(0.55, 0.55, -0.55))).add(N.y.mul(0.42));
      const tone = smoothstep(0.10, 0.27, faceLight).mul(0.33).add(smoothstep(0.54, 0.70, faceLight).mul(0.26)).add(0.34);
      const warm = mix(C('#79614f'), slab, tone);
      // one stone with soft stains, the same colours as rocks.js (owner 2026-12-15: the level stripes "look like cake")
      const banded = mix(C('#b98252'), C('#e0b17c'), smoothstep(0.3, 0.7, mineral.mul(0.6).add(n1.mul(0.4)))).mul(tone.mul(0.9).add(0.45));
      const worn = mix(warm.mul(float(1).sub(cleavage.mul(0.20))), banded, exposed.mul(0.85));
      const cap = mix(worn, C('#d0aa7b'), smoothstep(0.65, 0.96, N.y).mul(breakUp).mul(0.62));
      const wet = rs(2.4, 0.08, y.add(n2.sub(0.5).mul(0.7))).mul(0.86);
      const cracks = smoothstep(0.28, 0.69, grain.mul(0.47).add(mineral.mul(0.53))), fracture = mix(cracks, cracks.mul(0.36).add(0.42), wild);
      const oxide = cap.mul(mix(vec3(0.89, 0.41, 0.32), vec3(1.43, 0.84, 0.57), fracture));
      alb.assign(mix(alb, mix(mix(cap, oxide, highland), C('#6c5746'), wet), rock));
    });

    const lagoon = lagoonBankMask(P);
    const shoreMetres = gd.w.negate();
    const bank = lagoon.mul(rs(24, 15, shoreMetres)).mul(float(1).sub(roadKv));
    If(bank.greaterThan(0.001), () => {
      // Damp deposits follow the waterline, then give way to broken sand and grass.
      const ragged = shoreMetres.add(n1.sub(0.5).mul(7.0)).add(n2.sub(0.5).mul(4.2));
      const wetEdge = y.add(n2.sub(0.5).mul(0.68)).add(patch.sub(0.5).mul(0.29));
      const dry = smoothstep(0.02, 1.1, wetEdge);
      const silt = LAGOON_SILT.mul(mix(0.72, 1.12, n2));
      const sandTone = mix(sand, lookColor('#b1a17b', '#c4ac72', '#9f8878'), 0.66);
      const deposits = smoothstep(0.10, 6.5, ragged).mul(dry);
      const sandBank = mix(silt, sandTone, deposits).mul(mix(0.84, 1.12, looseB));
      const fringes = smoothstep(0.30, 0.68, n2).mul(smoothstep(0.25, 1.2, wetEdge))
        .mul(rs(3.6, 1.6, wetEdge)).mul(0.52);
      const inland = mix(sandBank, lookColor('#807d50', '#8c8e53', '#6b755e'), fringes);
      const grasses = smoothstep(2.8, 17.0, ragged.add(patch.sub(0.5).mul(11))).mul(dry);
      alb.assign(mix(alb, mix(inland, mix(grass, alb, 0.28), grasses), bank));
    });
    const rootShadow = turf.contactShade.mul(float(1).sub(roadKv))
      .add(turf.castShade.mul(float(1).sub(roadKv.mul(0.2))))
      .mul(smoothstep(1.6, 2.2, y)).mul(float(1).sub(rockK));
    // Keep the thin contact line at the verge. Inside, show straw in the gaps
    // with a darker value than the live blades and the same local grass hue.
    const thatch = smoothstep(0.49, 0.77, turf.cover).mul(float(1).sub(roadKv))
      .mul(float(1).sub(rockK)).mul(smoothstep(1.65, 2.5, y)).mul(near);
    const flecks = texture(STRAW, P.mul(0.24)).r;
    const bed = turf.straw.mul(flecks.mul(0.78).add(0.76));
    alb.assign(mix(alb, bed, thatch));
    // Distant grass is paint only (owner 2026-12-15: distant blades "look like spikes"): the blades' own colour, with soft
    // wind-combed streaks and tufts that fade before they get smaller than a pixel.
    const meadow = smoothstep(0.46, 0.80, turf.cover).mul(float(1).sub(roadKv)).mul(float(1).sub(rockK)).mul(turf.beyond);
    If(meadow.greaterThan(0.002), () => {
      const comb = noiseT(vec2(q.x.div(1.1), q.y.div(4.6))).sub(0.5).mul(float(1).sub(smoothstep(0.25, 1.3, px))).mul(0.34)
        .add(noiseT(vec2(q.x.div(6.5), q.y.div(21.0)).add(5.0)).sub(0.5).mul(mid).mul(0.26)).add(n1.sub(0.5).mul(0.20));
      alb.assign(mix(alb, turf.field.mul(comb.add(1)), meadow.mul(0.86)));
    });
    alb.mulAssign(float(1).sub(rootShadow.mul(float(1).sub(thatch.mul(0.73)))));
    const col = alb.toVar();
    // the wash of the waves, only on the low beach
    If(y.lessThan(1.4), () => {
      const slope = length(N.xz).div(max(N.y, 0.05));
      const sw = toonSwash(P, y, sd, slope, t, terBase);
      const wetAlb = alb.mul(mix(1.0, 0.74, smoothstep(0.2, 0.6, max(sw.z, rs(0.2, -0.3, y))).mul(float(1).sub(lagoon.mul(0.80)))));   // wet sand band
      const b = sw.x.add(scallop(P, 0.9).sub(0.5).mul(0.5).mul(sw.y));
      const fb = fwidth(b);
      const sheet = smoothstep(fb.add(0.6).negate(), fb.add(1.2), b);
      const frontW = mix(0.12, 0.55, sw.y);
      const front = exp(pow(b.sub(0.15).div(frontW.add(0.35).add(fb)), 2.0).negate()).mul(sheet).mul(sw.y)
        .mul(mix(0.2, 1.0, smoothstep(0.25, 0.65, wNoise(P.mul(0.18).add(vec2(t.mul(0.1), 0))))));
      const shadow = float(1).sub(sheet).mul(smoothstep(-0.9, 0.0, b)).mul(sw.y);
      col.assign(wetAlb.mul(float(1).sub(shadow.mul(0.22))));
      col.assign(mix(col, SHALLOW, sheet.mul(smoothstep(-0.5, 2.0, b)).mul(mix(0.12, 0.25, sw.y))));
      const lace = foamLace(P, sheet.mul(mix(0.15, 0.6, exp(max(b, 0.0).div(-3.0)))).mul(mix(0.5, 1.0, sw.y)).mul(shoreFoam), t);
      col.assign(mix(col, mix(col, FOAM, 0.7), lace.mul(sheet).mul(smoothstep(-0.4, 1.6, b))));
      col.assign(mix(col, FOAM, front.mul(shoreFoam)));
    });
    If(duskLight, () => {
      const facesSun = smoothstep(-0.13, 0.29, dot(normalWorldGeometry, sun));
      const dryGround = smoothstep(-0.30, 1.20, y);
      const fill = mix(vec3(1.25, 1.34, 1.53), vec3(1.69, 1.53, 1.25), facesSun);
      col.mulAssign(mix(vec3(1), fill, dryGround));
    });
    If(rangeSq.lessThan(16), () => {
      const local = vec2(dot(offset, vec2(vehicle.w, vehicle.z.negate())), dot(offset, vehicle.zw));
      const edge = max(abs(local).sub(body.xy).add(0.43), vec2(0));
      const shade = float(1).sub(smoothstep(0.04, 0.82, length(edge))).mul(0.66).mul(body.z);
      const contact = float(0).toVar();
      for (const tyre of tyres) {
        const v = local.sub(tyre.xy).mul(tyre.zw);
        contact.assign(max(contact, float(1).sub(smoothstep(0.025, 1, dot(v, v)))));
      }
      col.mulAssign(float(1).sub(shade).mul(float(1).sub(contact.mul(0.81))));
    });
    const animalShade = max(bodyShade, turf.footprint.mul(0.64)).mul(smoothstep(0.0, 0.46, y));
    return col.mul(mix(vec3(1), vec3(0.55, 0.61, 0.71), animalShade)).mul(sunTint(P)).mul(1.16);
  })();

  const tiles = [], drawHorizon = fogBackdrop(scene), forward = new THREE.Vector3();
  const makeTileMesh = geometry => {
    const m = new THREE.Mesh(geometry, mat);
    m.name = 'ground'; m.receiveShadow = true; scene.add(m);
    return m;
  };
  for (let j0 = 0; j0 < GN - 1; j0 += PIECE) for (let i0 = 0; i0 < GN - 1; i0 += PIECE) {
    const tile = pieceGeometry(i0, j0, true); if (!tile) continue;
    tile.bound = tile.geometry.boundingSphere;
    if (!tile.compact) tile.mesh = makeTileMesh(tile.geometry);
    tiles.push(tile);
  }
  const drawDistant = batchGround(scene, mat, tiles);
  const ring = new THREE.Mesh(ringGeometry(), mat);
  ring.name = 'ground-far'; ring.frustumCulled = false; ring.receiveShadow = true;
  scene.add(ring);
  return {
    pieces: tiles.length,
    update(camera, car) {
      const { x, y, z } = camera.position;
      camera.getWorldDirection(forward);
      drawHorizon(camera, forward);
      if (car) {
        vehicle.value.set(car.x, car.z, Math.sin(car.h), Math.cos(car.h));
        let base = 0;
        for (let i = 0; i < tyres.length; i++) {
          const w = car.wheels[i];
          base += w.gy;
          // Use current local wheel centres, even between physics steps.
          if (w.contact) tyres[i].value.set(w.lx, w.lz, 1 / (0.16 + w.tw * 0.67), 1 / (w.R * 1.35));
          else tyres[i].value.set(10, 10, 1, 1);
        }
        const lift = Math.max(0, car.y - base / tyres.length);
        body.value.set(car.size.x * 0.5, car.size.z * 0.5, 1 - THREE.MathUtils.smoothstep(lift, 0.06, 1.35));
      } else vehicle.value.set(1e6, 1e6, 0, 1);
      for (const tile of tiles) {
        const bound = tile.bound;
        const depth = forward.x * (bound.center.x - x) + forward.y * (bound.center.y - y) + forward.z * (bound.center.z - z);
        tile.inRange = depth < scene.fog.far + bound.radius + 16;
        const dx = Math.max(0, Math.abs(x - tile.centerX) - TILE_SIZE / 2);
        const dz = Math.max(0, Math.abs(z - tile.centerZ) - TILE_SIZE / 2);
        const dy = Math.max(0, tile.minY - y, y - tile.maxY);
        const distanceSq = dx * dx + dy * dy + dz * dz;
        const near = NEAR_DETAIL + (tile.level === 0 ? DETAIL_MARGIN : 0);
        const mid = MID_DETAIL + (tile.level <= 1 ? DETAIL_MARGIN : 0);
        const level = distanceSq < near * near ? 0 : distanceSq < mid * mid ? 1 : 2;
        if (tile.compact && level === 2) {
          if (tile.mesh) tile.mesh.visible = false;
          // Retain recently visited detail through short reversals and camera turns.
          if (tile.close && distanceSq > (MID_DETAIL + TILE_SIZE) ** 2) {
            scene.remove(tile.mesh);
            tile.mesh = null;
            tile.close.geometry.dispose();
            tile.close = null;
          }
          tile.level = level;
          continue;
        }
        if (tile.mesh) tile.mesh.visible = tile.inRange;
        if (tile.level === level) continue;
        const source = tile.compact ? (tile.close ??= pieceGeometry(tile.i0, tile.j0)) : tile;
        const { start, count } = source.ranges[level];
        source.geometry.setDrawRange(start, count);
        if (!tile.mesh) tile.mesh = makeTileMesh(source.geometry);
        tile.mesh.visible = tile.inRange;
        tile.level = level;
      }
      drawDistant(camera);
    },
  };
}
