// The ground: the detailed 1 km square as 64 pieces (2 m points, taken straight from the height
// grid), plus one coarse sheet that carries the land on to the horizon. Sand, dune grass, savanna
// grass and cliff rock are painted by the shader; the wash of the waves on the beach is our toon
// water's (toon-water.js).
import * as THREE from 'three/webgpu';
import { Fn, If, attribute, cameraViewMatrix, vec3, vec4, abs, dot, sqrt, positionWorld, normalWorld, normalWorldGeometry, normalViewGeometry, normalFlat, normalize, vec2, float, mix, smoothstep, max, exp, pow, length, fwidth, dFdx, dFdy, sin, floor, fract, time, vertexStage, texture } from 'three/tsl';
import { noiseT, fbmT, hashT } from '../noise.js';
import { HW } from './stage.js';
import { localRutRange, localRutSample, RUT_WIN, rutSample } from '../rally/ruts.js';
import { HALF, CELL, GN, CLIFF_DETAIL, Hg, Fg, Rg, SDg, Tg, Wg, Pg, shelterAt, landJ, heightJ, sampleGroundGrid, sunTint, C, STAGE, SAFARI, WATERHOLE, poolShoreM } from './coast.js';
import { K } from './look.js';
import { wNoise, rs, aaStep, foamLace, scallop, swashBase, toonSwash, shoreFoam, PALETTE } from './toon-water.js';

export const SAND_HEX = '#f2e0b7';
const PIECE = 64;   // cells per piece (128 m)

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
const LOOSE = detailMap('dune-surface.png'), PACKED = detailMap('ground102-packed.png');
const windUV = (P) => vec2(P.x.mul(0.58).add(P.y.mul(0.8146)), P.y.mul(0.58).sub(P.x.mul(0.8146)));
// wind ripples: a long gentle rise and a short steep drop, about 0.7 m apart, wavy, forking where a second set blends in
const RIP_DIR = [0.86, -0.51];
const ripProfile = (f) => smoothstep(0.0, 0.62, f).mul(float(1).sub(smoothstep(0.62, 1.0, f)));
// tyre tracks as a height (m): the groove pressed in, the loose ridge beside it
const rutH = (P) => { const r = localRutSample(P); return r.y.mul(0.007).sub(r.x.mul(0.018)); };

// grid lines of the coarse outer sheet: every 64 m across the square, then wider and wider
export const RING = (() => {
  const l = [];
  for (let x = -(HALF - 64); x <= HALF - 64; x += 64) l.push(x);
  l.push(HALF); l.unshift(-HALF);
  for (let s = 64, x = HALF; x < 6000;) { s *= 1.3; x = Math.min(6000, x + s); l.push(x); l.unshift(-x); }
  return l;
})();

function pieceGeometry(i0, j0) {
  const x0 = -HALF + i0 * CELL, z0 = -HALF + j0 * CELL;
  const fine = x0 >= CLIFF_DETAIL.minX && x0 + PIECE * CELL <= CLIFF_DETAIL.maxX
    && z0 >= CLIFF_DETAIL.minZ && z0 + PIECE * CELL <= CLIFF_DETAIL.maxZ;
  const step = fine ? CLIFF_DETAIL.step : CELL;
  const count = PIECE * CELL / step;
  const n = count + 1;
  const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), gd = new Float32Array(n * n * 3), gt = new Float32Array(n * n * 4), gs = new Float32Array(n * n), gp = new Float32Array(n * n), idx = [];
  const hAt = (i, j) => Hg[Math.min(GN - 1, Math.max(0, j)) * GN + Math.min(GN - 1, Math.max(0, i))];
  let any = false;
  for (let b = 0, v = 0; b < n; b++) for (let a = 0; a < n; a++, v++) {
    const x = x0 + a * step, z = z0 + b * step;
    const i = i0 + a * step / CELL, j = j0 + b * step / CELL, k = j * GN + i;
    const h = fine ? heightJ(x, z) : Hg[k];
    const nx = fine ? heightJ(x - CELL, z) - heightJ(x + CELL, z) : hAt(i - 1, j) - hAt(i + 1, j);
    const nz = fine ? heightJ(x, z - CELL) - heightJ(x, z + CELL) : hAt(i, j - 1) - hAt(i, j + 1);
    const scale = Math.hypot(nx, 2 * CELL, nz);
    pos.set([x, h, z], v * 3);
    nor.set([nx / scale, 2 * CELL / scale, nz / scale], v * 3);
    const sh = shelterAt(i, j);
    const sd = fine ? sampleGroundGrid(SDg, x, z) : SDg[k];
    const fresh = fine ? sampleGroundGrid(Fg, x, z) : Fg[k];
    const lo = fine ? landJ(x, z) : null;
    const stone = fine ? lo.rock : Rg[k];
    gd.set([sd + (-200 - sd) * sh, fresh, stone], v * 3);
    // gt.w = signed metres from the road's centre line: it stays exact between the 2 m points, the plain distance does not
    const wadiV = fine ? lo.wadi : Wg[k], panV = fine ? lo.pan : Pg[k], latV = fine ? Math.min(lo.lat, 60) : Tg[k];
    const tr = latV < 30 ? STAGE.trackAt(x, z) : null;
    gt.set([latV, wadiV, panV, tr && tr.i >= 0 ? Math.max(-60, Math.min(60, tr.lat)) : 60], v * 4);
    // gs = signed metres from the Safari bush track's centre line (30 = far)
    const st = SAFARI.trackAt(x, z);
    gs[v] = st.i >= 0 ? Math.max(-30, Math.min(30, st.lat)) : 30;
    // gp = metres outside the waterhole's waterline (60 = far)
    gp[v] = Math.abs(x - WATERHOLE[0]) < 190 && Math.abs(z - WATERHOLE[1]) < 160 ? Math.max(-60, Math.min(60, poolShoreM(x, z))) : 60;
  }
  for (let b = 0; b < count; b++) for (let a = 0; a < count; a++) {
    const p = b * n + a, q = p + 1, r = p + n, s = r + 1;
    // the sea is solid, so ground well under it is never seen
    if (Math.max(pos[p * 3 + 1], pos[q * 3 + 1], pos[r * 3 + 1], pos[s * 3 + 1]) < -0.7) continue;
    idx.push(p, r, q, q, r, s); any = true;
  }
  if (!any) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('gd', new THREE.BufferAttribute(gd, 3));
  g.setAttribute('gs', new THREE.BufferAttribute(gs, 1));
  g.setAttribute('gp', new THREE.BufferAttribute(gp, 1));
  g.setAttribute('gt', new THREE.BufferAttribute(gt, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function ringGeometry() {
  const L = RING, n = L.length, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), gd = new Float32Array(n * n * 3), gt = new Float32Array(n * n * 4), idx = [];
  for (let j = 0, v = 0; j < n; j++) for (let i = 0; i < n; i++, v++) {
    const x = L[i], z = L[j], o = landJ(x, z), h = o.h, fresh = o.fresh, rock = o.rock;
    gt.set([Math.min(o.lat, 60), o.wadi, o.pan, Math.min(o.lat, 60)], v * 4);
    const e = 6, nx = landJ(x - e, z).h - landJ(x + e, z).h, nz = landJ(x, z - e).h - landJ(x, z + e).h, l = Math.hypot(nx, 2 * e, nz);
    // inside the square the sheet dips under the detailed ground
    const m = Math.max(Math.abs(x), Math.abs(z)), drop = m <= HALF - 64 ? 8 : m <= HALF ? 1.5 : 0;
    pos.set([x, h - drop, z], v * 3); nor.set([nx / l, 2 * e / l, nz / l], v * 3);
    gd.set([h < 0 ? 200 : -200, fresh, rock], v * 3);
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
  g.setAttribute('gd', new THREE.BufferAttribute(gd, 3));
  g.setAttribute('gt', new THREE.BufferAttribute(gt, 4));
  g.setAttribute('gs', new THREE.BufferAttribute(new Float32Array(n * n).fill(30), 1));   // no Safari track out here
  g.setAttribute('gp', new THREE.BufferAttribute(new Float32Array(n * n).fill(60), 1));   // and no waterhole
  g.setIndex(idx);
  return g;
}

// Pebbles lying on the road: one round stone per square of a grid, some squares empty. Returns (stone, its shadow, lit side).
const SUN_XZ = [-0.72, 0.70];   // which way the sun is, flat on the ground (main.js SUN)
const pebbles = (P, scale, seed, dens) => {
  const g = P.mul(scale), i = floor(g).add(seed), f = fract(g);
  const c = vec2(hashT(i), hashT(i.add(31.7))).mul(0.4).add(0.3), r = hashT(i.add(7.1)).mul(0.13).add(0.09);
  const q = f.sub(c), qq = vec2(q.x.mul(hashT(i.add(3.3)).mul(0.6).add(0.75)), q.y);
  const aa = fwidth(g.x).add(fwidth(g.y)).mul(0.7).add(0.012);
  const on = smoothstep(dens.add(0.02), dens.sub(0.02), hashT(i.add(11.9))).mul(float(1).sub(smoothstep(0.22, 0.6, aa)));
  const body = float(1).sub(smoothstep(r.sub(aa), r.add(aa), length(qq))).mul(on);
  const shade = float(1).sub(smoothstep(r.sub(aa), r.add(aa), length(qq.add(vec2(SUN_XZ[0], SUN_XZ[1]).mul(r.mul(0.7)))))).mul(on);
  const lit = smoothstep(-0.02, 0.03, qq.x.mul(SUN_XZ[0]).add(qq.y.mul(SUN_XZ[1])));
  return vec3(body, shade, lit);
};

export function createGround(scene) {
  const SAND = C(SAND_HEX), SAND2 = C('#e1c18e'), SHALLOW = C(PALETTE.shallow), FOAM = C('#f8ffff');
  const mat = new THREE.MeshLambertNodeMaterial();
  const mapP = positionWorld.xz;
  const loose = texture(LOOSE, windUV(mapP).mul(0.133));
  const grit = texture(PACKED, mapP.mul(0.48));
  mat.normalNode = Fn(() => {
    const grade = float(1).sub(normalWorldGeometry.y);
    const stone = smoothstep(0.18, 0.42, attribute('gd', 'vec3').z);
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
    const dn = mix(loose.xy.sub(0.5).mul(0.55), grit.xy.sub(0.5).mul(0.9), onRoad).mul(fine);
    const dW = vec3(dn.x, 0, dn.y.negate());
    return normalize(base.add(cameraViewMatrix.mul(vec4(gW.add(dW), 0)).xyz));
  })();
  const terBase = vertexStage(swashBase(positionWorld.xz, time));
  mat.colorNode = Fn(() => {
    const wp = positionWorld, P = wp.xz, y = wp.y, N = normalWorld, t = time;
    const gd = attribute('gd', 'vec3'), sd = gd.x, fresh = gd.y, rockK = gd.z;
    const px = fwidth(P.x).add(fwidth(P.y));
    const near = float(1).sub(smoothstep(0.15, 1.2, px)), mid = float(1).sub(smoothstep(1.2, 9.0, px));
    const n1 = noiseT(P.mul(0.05)), n2 = noiseT(P.mul(0.3).add(4.4)), n3 = noiseT(P.mul(0.012).add(9.0));

    // sand: two soft tones (the wind ripples and grain are added further down, over the road too)
    const sand = mix(SAND, SAND2, smoothstep(0.42, 0.62, noiseT(P.mul(0.022).add(3.0)))).toVar();
    sand.assign(mix(sand, C('#d0ad78'), smoothstep(0.57, 0.83, n1).mul(0.20)));

    // where plants start: sand below, patchy dune grass, then full cover
    const g = y.add(n1.sub(0.5).mul(1.8)).add(n2.sub(0.5).mul(0.4));
    const patch = noiseT(P.mul(0.11).add(7.0)).mul(0.7).add(noiseT(P.mul(0.4)).mul(0.3));
    const grassK = aaStep(0.5, smoothstep(2.0, 5.2, g).mul(1.6).sub(0.3).add(patch.sub(0.5).mul(0.9)));

    // Grass colours: olive coastal roots, dry straw inland and greener ground by the lagoon
    const coastal = mix(C(K('#ad9e74', '#d2ad52')), C(K('#81855b', '#9c9a3c')), smoothstep(0.35, 0.69, n1));
    const gold = mix(C(K('#9f8656', '#c98a1c')), C(K('#c0a16e', '#e3a428')), smoothstep(0.32, 0.68, fbmT(P.div(180), 3))).toVar();
    gold.assign(mix(gold, C(K('#d6bd8e', '#f0b83c')), smoothstep(0.6, 0.8, noiseT(P.div(420).add(3.3))).mul(0.8)));
    gold.assign(mix(gold, C(K('#898657', '#b8921f')), smoothstep(0.66, 0.84, noiseT(P.div(260).add(9.1))).mul(0.55)));
    // clear patches on the plain: red earth, pale straw, olive scrub
    // The earth patch is turned and bent first, so its edges wander instead of running dead straight
    // north-south or east-west (owner 2026-12-09: a ruler-straight bare strip in the grass). grass.js copies this.
    const bend = vec2(noiseT(P.div(19).add(vec2(40.0, 3.0))), noiseT(P.div(19).add(vec2(-7.0, 50.0)))).sub(0.5).mul(30.0);
    const PE = vec2(P.x.mul(0.8).sub(P.y.mul(0.6)), P.x.mul(0.6).add(P.y.mul(0.8))).add(bend);
    const earth = smoothstep(0.575, 0.67, noiseT(PE.div(46).add(11.0)).mul(0.75).add(noiseT(P.div(9).add(2.0)).mul(0.25)));
    const straw = smoothstep(0.585, 0.68, noiseT(P.div(70).add(21.0)).mul(0.8).add(noiseT(P.div(13).add(5.0)).mul(0.2)));
    const scrub = smoothstep(0.605, 0.70, noiseT(P.div(30).add(31.0)).mul(0.75).add(noiseT(P.div(7).add(8.0)).mul(0.25)));
    gold.assign(mix(gold, C(K('#d7c18c', '#f4c450')), straw.mul(0.42)));
    gold.assign(mix(gold, C(K('#8d895e', '#aa9a2a')), scrub.mul(0.42)));
    gold.assign(mix(gold, C(K('#aa815e', '#cf8422')), earth.mul(0.45)));
    const grass = mix(coastal, gold, smoothstep(4.0, 10.0, y.add(n3.sub(0.5).mul(7.0)))).toVar();
    grass.assign(mix(grass, C(K('#687f55', '#6aa524')), smoothstep(0.15, 0.7, fresh.add(n1.sub(0.5).mul(0.3))).mul(0.9)));
    // combed strokes in the grass, fading with distance
    const q = vec2(P.x.mul(0.93).add(P.y.mul(0.37)), P.y.mul(0.93).sub(P.x.mul(0.37)));
    grass.mulAssign(noiseT(vec2(q.x.div(0.7), q.y.div(3.2))).sub(0.5).mul(near).add(noiseT(vec2(q.x.div(5.0), q.y.div(24.0))).sub(0.5).mul(mid)).mul(0.2).add(1.0));
    const dry = smoothstep(0.54, 0.77, patch.add(n3.sub(0.5).mul(0.36))).mul(float(1).sub(fresh.mul(0.8)));
    grass.assign(mix(grass, C(K('#b59e75', '#e2a634')), dry.mul(0.30)));
    const alb = mix(sand, grass, grassK).toVar();

    // ---- rally terrain: dry riverbed, salt pan, the stage road, tyre tracks ----
    const gt = attribute('gt', 'vec4'), tdist = gt.x, wadiK = gt.y, panK = gt.z;
    const roadKv = float(0).toVar();
    // photo detail in the brightness: loose sand everywhere it is sandy, finer grit on the road (added below)
    const looseB = loose.z, gritB = grit.z, gritB2 = texture(PACKED, P.mul(0.13).add(0.37)).z;
    const fineD = float(1).sub(smoothstep(0.3, 3.0, px));
    alb.mulAssign(looseB.sub(0.5).mul(0.30).mul(fineD).mul(float(1).sub(grassK.mul(0.7))).add(1));
    const speck = noiseT(P.mul(7.3)).mul(0.65).add(noiseT(P.mul(2.9).add(5.1)).mul(0.35));
    If(wadiK.greaterThan(0.001), () => {
      const bars = smoothstep(0.56, 0.66, noiseT(vec2(P.x.mul(0.05), P.y.mul(0.11)).add(13.0)));
      const wsand = mix(C('#d6c5a8'), C('#baaa90'), smoothstep(0.3, 0.7, n2)).toVar();
      wsand.assign(mix(wsand, mix(C('#92897a'), C('#aea08a'), speck), bars.mul(0.75)));
      wsand.mulAssign(float(1).sub(smoothstep(0.7, 0.82, speck).mul(near).mul(0.22)));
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
      const lat = abs(gt.w);   // exact metres from the centre line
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
      // pebbles: thick on the crown and at the edges, few in the wheel tracks
      const dens = mix(float(0.22), float(0.8), looseK).mul(float(1).sub(track.mul(0.8)));
      const pA = pebbles(P, 8.0, 0.0, dens), pB = pebbles(P, 4.4, 40.0, dens.mul(looseK.mul(0.4).add(0.08)));
      const stone = max(pA.x, pB.x), stShade = max(pA.y, pB.y).mul(float(1).sub(stone));
      const stLit = mix(pA.z, pB.z, smoothstep(0.0, 0.01, pB.x));
      const stoneCol = mix(mix(C('#947a60'), C('#b1a18b'), smoothstep(0.3, 0.7, speck)), mix(C('#d4bd9a'), C('#e0d0b5'), smoothstep(0.3, 0.7, speck)), stLit);
      road.mulAssign(float(1).sub(stShade.mul(0.21)));
      road.assign(mix(road, mix(stoneCol, packed.mul(mix(0.8, 1.15, stLit)), sandy.mul(0.6)), stone.mul(firm.mul(0.9).add(0.1))));
      // a low bank of thrown gravel outside the edge, and a dark line where the grass begins
      const berm = exp(edge.sub(HW + 0.65).div(0.58).pow(2.0).negate()).mul(float(1).sub(roadK));
      alb.assign(mix(alb, mix(alb.mul(1.08), road.mul(1.12), 0.5), berm.mul(0.6)));
      alb.mulAssign(float(1).sub(smoothstep(0.5, 0.0, abs(edge.sub(HW + 0.4))).mul(float(1).sub(roadK)).mul(grassK).mul(0.22)));
      // bigger stones thrown onto the verge: painted like the pebbles, so no rock on or beside the road uses any triangles
      // (owner 2026-12-10: "ensure the rocks on the road dont use any tris")
      const pV = pebbles(P, 3.3, 80.0, berm.mul(0.38).add(0.04)), vOn = float(1).sub(roadK).mul(smoothstep(HW + 2.1, HW + 1.25, edge));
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
      const mud = mix(C(K('#75644a', '#86683f')), C(K('#8a7758', '#9c7a4b')), noiseT(P.mul(0.9).add(3.0)));
      alb.assign(mix(alb, mud, mudK.mul(0.88)));
      alb.assign(mix(alb, mix(C(K('#c9b78f', '#efd596')), C(K('#b9a67e', '#dcbd7e')), smoothstep(1.5, 4.5, e)), sandK));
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
      const tramp = mix(alb, C(K('#b7a077', '#dfb04e')), 0.5).mul(wB.mul(0.14).add(1.0));
      alb.assign(mix(alb, tramp, strip.mul(0.85).mul(off)));
      const earth = mix(C(K('#8c7155', '#b5803c')), C(K('#a98d69', '#d49d55')), noiseT(P.mul(1.1).add(4.0)));
      alb.assign(mix(alb, earth, rut.mul(worn).mul(0.92).mul(off)));
    });
    // Sand ripples are only evaluated where loose sand is visible and the wavelength still covers a pixel.
    const sandCover = float(1).sub(grassK).mul(float(1).sub(roadKv)).mul(float(1).sub(panK)).mul(smoothstep(-0.2, 1.4, y));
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
      const rr = rutSample(P);
      alb.mulAssign(float(1).sub(rr.x.mul(0.19)).add(rr.y.mul(0.035)));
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
      const grain = noiseT(vec2(P.x.mul(0.10).add(P.y.mul(0.15)).add(y.mul(0.046)), y.mul(0.106).add(P.y.mul(0.024))));
      const breakUp = smoothstep(0.28, 0.61, n2);
      const cleavage = rs(0.33, 0.19, grain).mul(exposed).mul(breakUp);
      const mineral = noiseT(vec2(P.x.mul(0.057).add(y.mul(0.097)), P.y.mul(0.075).sub(y.mul(0.047))));
      const slab = mix(C('#96705a'), C('#ba936f'), smoothstep(0.30, 0.63, mineral));
      const faceLight = N.x.mul(-0.64).add(N.z.mul(0.55)).add(N.y.mul(0.42));
      const tone = smoothstep(0.10, 0.27, faceLight).mul(0.33).add(smoothstep(0.54, 0.70, faceLight).mul(0.26)).add(0.34);
      const warm = mix(C('#79614f'), slab, tone);
      // rock layers: level bands of lighter and darker stone with a dark crease under each
      const bed = y.add(n1.sub(0.5).mul(1.6)).add(n3.sub(0.5).mul(3.0)).div(2.3);
      const bedTone = noiseT(vec2(floor(bed).mul(7.31), 3.7));
      const crease = float(1).sub(smoothstep(0.0, 0.13, fract(bed)));
      const banded = mix(C('#a8703f'), C('#dba264'), smoothstep(0.3, 0.7, bedTone)).mul(tone.mul(0.9).add(0.45)).mul(float(1).sub(crease.mul(0.3)));
      const worn = mix(warm.mul(float(1).sub(cleavage.mul(0.20))), banded, exposed.mul(0.85));
      const cap = mix(worn, C('#d0aa7b'), smoothstep(0.65, 0.96, N.y).mul(breakUp).mul(0.62));
      const wet = rs(2.4, 0.08, y.add(n2.sub(0.5).mul(0.7))).mul(0.86);
      alb.assign(mix(alb, mix(cap, C('#6c5746'), wet), rock));
    });

    const col = alb.toVar();
    // the wash of the waves, only on the low beach
    If(y.lessThan(1.4), () => {
      const slope = length(N.xz).div(max(N.y, 0.05));
      const sw = toonSwash(P, y, sd, slope, t, terBase);
      const wetAlb = alb.mul(mix(1.0, 0.74, smoothstep(0.2, 0.6, max(sw.z, rs(0.2, -0.3, y)))));   // wet sand band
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
    return col.mul(sunTint(P)).mul(1.16);
  })();

  let pieces = 0;
  for (let j0 = 0; j0 < GN - 1; j0 += PIECE) for (let i0 = 0; i0 < GN - 1; i0 += PIECE) {
    const g = pieceGeometry(i0, j0); if (!g) continue;
    const m = new THREE.Mesh(g, mat); m.name = 'ground'; m.receiveShadow = true; scene.add(m); pieces++;
  }
  const ring = new THREE.Mesh(ringGeometry(), mat);
  ring.name = 'ground-far'; ring.frustumCulled = false; ring.receiveShadow = true;
  scene.add(ring);
  return { pieces };
}
