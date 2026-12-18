// The sea: our toon water from the Skate Tech Demo (beach.js water, same maths), on the real-size
// coast. Each point of the water mesh knows the sea bed under it and how far the shore is, so no
// depth picture is needed. Pieces inside the playable square (2 m points near the shore, 16 m blocks in calm
// open water: see sea-mesh.js), one coarse sheet
// out to the horizon.
import * as THREE from 'three/webgpu';
import { Fn, If, diffuseColor, attribute, positionWorld, positionLocal, cameraPosition, vec2, vec3, float, mix, smoothstep, step, max, clamp, exp, pow, abs, length, normalize, dot, fwidth, floor, fract, sin, cos, time, uniform, vertexStage, reflect } from 'three/tsl';
import { HALF, CELL, GN, landJ, cloudShadowT, C, WATERHOLE, waterholeY, poolShoreM, sunTint } from './coast.js';
import { lookColor, lookNumber, duskLight } from './look.js';
import { seaPiece } from './sea-mesh.js';
import { RING, SAND_HEX } from './ground.js';
import { PALETTE, shoreFoam, wHash, wNoise, rs, aaStep, netAt, shallowLightNet, foamFine, foamLaceAt, scallop, shoreBase, shoreWave, shoreWaveH, lagoonBankMask, LAGOON_SILT } from './toon-water.js';

const PIECE = 128, K = 2.5;   // K: the little swell was tuned on a small island, so it is stretched to real size

function pieceGeometry(i0, j0) {
  const piece = seaPiece(i0, j0, PIECE);
  if (!piece) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(piece.pos, 3));
  g.setAttribute('ter', new THREE.BufferAttribute(piece.ter, 4));
  g.setAttribute('ek', new THREE.BufferAttribute(piece.ek, 1));
  const x0 = i0 * CELL - HALF, z0 = j0 * CELL - HALF;
  const reachesLagoon = x0 < 115 && x0 + PIECE * CELL > -87 && z0 < 278 && z0 + PIECE * CELL > 109;
  if (reachesLagoon) {
    const open = [], lagoon = [];
    for (let i = 0; i < piece.idx.length; i += 3) {
      const a = piece.idx[i], b = piece.idx[i + 1], c = piece.idx[i + 2];
      const x = (piece.pos[a * 3] + piece.pos[b * 3] + piece.pos[c * 3]) / 3;
      const z = (piece.pos[a * 3 + 2] + piece.pos[b * 3 + 2] + piece.pos[c * 3 + 2]) / 3;
      const part = x > -90 && x < 118 && z > 106 && z < 281 ? lagoon : open;
      part.push(a, b, c);
    }
    if (lagoon.length) {
      if (open.length) g.addGroup(0, open.length, 0);
      g.addGroup(open.length, lagoon.length, 1);
      g.setIndex(open.concat(lagoon));
    } else g.setIndex(open);
  } else if (piece.distant.length < piece.idx.length) {
    g.setIndex(piece.idx.concat(piece.distant));
    g.userData.detail = { near: piece.idx.length, far: piece.distant.length, close: true };
    g.setDrawRange(0, piece.idx.length);
    g.computeBoundingBox();
  } else g.setIndex(piece.idx);
  g.computeBoundingSphere();
  return g;
}
function ringGeometry() {
  const L = RING, n = L.length, pos = new Float32Array(n * n * 3), ter = new Float32Array(n * n * 4), ek = new Float32Array(n * n), idx = [];
  for (let j = 0, v = 0; j < n; j++) for (let i = 0; i < n; i++, v++) {
    pos.set([L[i], 0, L[j]], v * 3);
    ter.set([Math.max(-20, landJ(L[i], L[j]).h), 200, -1, 0], v * 4);
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (Math.max(Math.abs(L[i]), Math.abs(L[i + 1]), Math.abs(L[j]), Math.abs(L[j + 1])) <= HALF) continue;
    const p = j * n + i, q = p + 1, r = p + n, s = r + 1;
    if (Math.min(ter[p * 4], ter[q * 4], ter[r * 4], ter[s * 4]) > 0.6) continue;
    idx.push(p, r, q, q, r, s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('ter', new THREE.BufferAttribute(ter, 4));
  g.setAttribute('ek', new THREE.BufferAttribute(ek, 1));
  g.setIndex(idx);
  return g;
}

export function createSea(scene, sunDir) {
  // Shadows on the water: the sea colour is painted per pixel, so it takes no light from the sun lamp. This only reads
  // the lamp's shadow (trees, rocks, animals) and darkens the finished colour with the same blue-leaning tone as on land.
  const SHADE = vec3(0.64, 0.70, 0.86);
  class SeaLight extends THREE.LightingModel {
    constructor() { super(); this.lit = float(1).toVar('seaLit'); }
    direct({ lightNode }) { if (lightNode.shadowNode !== null) this.lit.mulAssign(lightNode.shadowNode); }
    finish({ context }) { context.outgoingLight.rgb.assign(diffuseColor.rgb.mul(mix(SHADE, vec3(1), this.lit))); }
  }
  const SUN_DIR = uniform(sunDir), SUN_COL = lookColor('#ffe0ad', '#ffe0ad', '#ffbd91');
  const sunAxis = normalize(SUN_DIR.xz);
  const acrossSun = vec2(sunAxis.y.negate(), sunAxis.x);
  const FOAM = lookColor('#edf0e9', '#edf0e9', '#ac9eb8');
  const sunlitCrests = (along, across, ripple, detail, gust, t) => {
    // Short wavelets catch light in moving patches rather than across a whole crest at once.
    const flecks = wNoise(vec2(along.mul(0.94).sub(t.mul(0.32)), across.mul(0.49).add(t.mul(0.08))));
    const localCrest = smoothstep(-0.11, 0.67, ripple.add(flecks.sub(0.5).mul(0.63)));
    const patches = smoothstep(0.19, 0.73, mix(flecks, gust, 0.29));
    return mix(0.34, localCrest.mul(mix(0.28, 1.0, patches)), detail);
  };
  const duskWater = (col, view, normal, rippleLight, coverage) => {
    const ray = reflect(view.negate(), normal);
    const side = dot(ray.xz, acrossSun);
    const skyHeight = ray.y.sub(SUN_DIR.y);
    const towardSun = smoothstep(0.38, 0.84, dot(ray.xz, sunAxis));
    const grazing = pow(float(1).sub(view.y.clamp(0, 1)), 2.0);
    // A broad reflection of the warm sky with a narrower path of bright, broken ripple crests.
    const spread = side.mul(side), elev = skyHeight.mul(skyHeight);
    const glow = exp(spread.mul(16).add(elev.mul(6)).negate()).mul(towardSun).mul(0.89);
    const spark = exp(spread.mul(148).add(elev.mul(24)).negate()).mul(towardSun);
    const glints = spark.mul(mix(0.15, 1, smoothstep(0.27, 0.76, rippleLight)));
    const twilight = mix(col.mul(vec3(0.76, 0.48, 0.88)), C('#673673'), grazing.mul(0.79));
    const warm = mix(twilight, C('#ff7025'), glow);
    const silver = mix(warm, C('#ffe977'), glints).add(C('#fff0cf').mul(glints.mul(0.24)));
    return mix(col, silver, coverage);
  };
  const SAND = lookColor(SAND_HEX, SAND_HEX, '#b6a590'), SHALLOW = C(PALETTE.shallow), TMID = C(PALETTE.mid), TDEEP = C(PALETTE.deep), TCREST = C(PALETTE.crest);
  // small swell, 3 sines: x = height, yz = slope
  const swell = (p, t) => {
    const a = dot(p, vec2(0.8, 0.6)).mul(0.9).add(t.mul(1.4));
    const b = dot(p, vec2(-0.5, 0.86)).mul(1.4).add(t.mul(1.9));
    const c = dot(p, vec2(0.2, -0.98)).mul(2.3).add(t.mul(2.6));
    const h = sin(a).mul(0.05).add(sin(b).mul(0.035)).add(sin(c).mul(0.02));
    const sx = cos(a).mul(0.05 * 0.9 * 0.8).add(cos(b).mul(0.035 * 1.4 * -0.5)).add(cos(c).mul(0.02 * 2.3 * 0.2));
    const sz = cos(a).mul(0.05 * 0.9 * 0.6).add(cos(b).mul(0.035 * 1.4 * 0.86)).add(cos(c).mul(0.02 * 2.3 * -0.98));
    return vec3(h, sx, sz);
  };
  // slow parts of the shore wave, worked out once per mesh point
  const wBase = shoreBase(positionLocal.xz, attribute('ter', 'vec4').y, time);
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.setupLightingModel = () => new SeaLight();
  mat.positionNode = Fn(() => {
    const p = positionLocal, ter = attribute('ter', 'vec4'), ek = attribute('ek', 'float');
    const depthW = max(ter.x.negate(), 0.0);
    const sh = shoreWaveH(depthW, wBase);
    const sw = swell(p.xz.div(K), time).x.mul(K).mul(smoothstep(0.3, 3.0, depthW)).mul(ek);
    return p.add(vec3(0, sh.add(sw), 0));
  })();
  mat.colorNode = Fn(() => {
    const wp = positionWorld, t = time, P = wp.xz;
    const ter = attribute('ter', 'vec4');
    const depth = max(ter.x.negate(), 0.0), sd = ter.y, dir = ter.zw;
    const toCam = cameraPosition.sub(wp), dist = length(toCam), V = normalize(toCam);
    const shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, depth));
    const sw = swell(P.div(K), t);
    const surfaceHeight = sw.x.mul(K).mul(shallow);
    const slope = sw.yz.mul(shallow);
    const seaK = smoothstep(6.0, 18.0, depth);
    // shore waves: height and foam
    const shore = shoreWave(P, depth, t, vertexStage(wBase));
    const shorePulse = smoothstep(-0.04, 0.35, shore.x.div(0.6));
    const N = normalize(vec3(slope.x.negate(), 1.0, slope.y.negate()));
    // ---- colour by depth: pale sea-green at the edge into deep slate-blue
    const wob = wNoise(P.mul(0.05).add(t.mul(0.02))).sub(0.5).mul(1.2).add(wNoise(P.mul(0.2)).sub(0.5).mul(0.3));
    const dz = max(depth.add(wob), 0.0);
    const col = mix(mix(SAND, SHALLOW, 0.55), SHALLOW, smoothstep(0.0, 1.6, dz)).toVar();
    col.assign(mix(col, TMID, smoothstep(1.0, 6.0, dz)));
    col.assign(mix(col, TDEEP, smoothstep(5.0, 20.0, dz)));
    // ---- the light net in the shallows, in drifting patches
    col.assign(mix(col, mix(col, C('#dcebe2'), 0.55), shallowLightNet(P, depth, sd, t)));
    // ---- out at sea: big soft light patches, two-tone painted shapes
    const big = netAt(P.add(vec2(t.mul(0.6), t.mul(0.25))), 34.0, t.mul(0.4));
    const patchK = rs(0.75, 0.25, big.a);
    col.mulAssign(mix(1.0, mix(0.93, 1.1, patchK), seaK));
    const bigN = wNoise(P.mul(0.0045).add(vec2(t.mul(0.004), t.mul(-0.003)))).mul(0.6).add(wNoise(P.mul(0.014).add(5.0)).mul(0.4));
    const bwN = fwidth(bigN).add(0.04);
    const bigT = smoothstep(bwN.negate().add(0.42), bwN.add(0.42), bigN).add(smoothstep(bwN.negate().add(0.62), bwN.add(0.62), bigN));
    col.mulAssign(mix(1.0, mix(0.9, 1.1, bigT.mul(0.5)), seaK));
    // ---- wave colour bands: dark in the dips, turquoise on the tops
    const hb = surfaceHeight.div(0.3 + 9 * 0.06);
    const bw = fwidth(hb).add(0.1);
    const lowB = float(1).sub(smoothstep(bw.negate().sub(0.4), bw.sub(0.4), hb));
    const topB = smoothstep(bw.negate().add(0.45), bw.add(0.45), hb);
    col.assign(mix(col, TDEEP.mul(0.8), clamp(lowB.mul(0.4).mul(seaK), 0.0, 1.0)));
    col.assign(mix(col, mix(col, TCREST, 0.6), clamp(topB.mul(0.55).mul(seaK), 0.0, 1.0)));
    // ---- painted wave light
    const lxz = normalize(SUN_DIR.xz.add(vec2(1e-3)));
    const lit = dot(N.xz, lxz).mul(2.6).add(surfaceHeight.mul(0.18));
    const soft = fwidth(lit).add(0.195);
    const tone = smoothstep(soft.negate().sub(0.25), soft.sub(0.25), lit).mul(0.5).add(smoothstep(soft.negate().add(0.3), soft.add(0.3), lit).mul(0.5));
    col.mulAssign(mix(0.7, 1.16, tone));
    col.assign(mix(col, TCREST, smoothstep(0.35, 1.6, surfaceHeight.mul(shallow)).mul(0.5)));
    // ---- thin water over sand shows the sand through it
    const film = max(depth.add(shore.x), 0.0);
    const through = mix(SHALLOW, SAND.mul(0.86), exp(vec3(0.85, 0.2, 0.12).mul(film).negate()));
    const clearK = float(1).sub(smoothstep(1.0, 5.0, depth)).mul(float(1).sub(smoothstep(1.8, 4.0, film)));
    col.assign(mix(col, through, clearK));
    // ---- foam: lace caps on wave tops and drifting lace patches at sea, lace surf at the shore
    const windK = 0.3;
    const capH = smoothstep(0.55, 1.1, hb);
    const topCap = capH.mul(smoothstep(0.4, 0.7, wNoise(vec2(P.x.mul(0.08), P.y.mul(0.2)).add(t.mul(0.05))))).mul(0.35 + 0.4 * windK);
    const drift = P.mul(0.035).add(vec2(t.mul(0.025), t.mul(-0.017)));
    const pn = wNoise(drift).mul(0.7).add(wNoise(drift.mul(1.93).add(vec2(17.2, 9.4))).mul(0.3));
    const patchA = smoothstep(0.64 - windK * 0.12, 0.86, pn).mul(0.32);
    const amt = max(topCap, patchA).mul(seaK).mul(shoreFoam);
    const rimAmt = amt.mul(1.35).add(step(0.02, amt).mul(0.06));
    const laceN = netAt(P, 1.6, t.mul(0.5));
    const fine = foamFine(P, laceN);
    const foam = foamLaceAt(laceN, fine, amt).toVar();
    const rim = max(foamLaceAt(laceN, fine, rimAmt).sub(foam), 0.0).toVar();
    const shoreA = smoothstep(0.025, 0.55, shore.y).mul(mix(0.18, 0.7, shorePulse));
    const surfNet = netAt(P.add(dir.mul(t).mul(1.4)), 3.4, t.mul(0.5));
    const surfLace = float(1).sub(aaStep(shoreA.mul(0.62).add(0.02), surfNet.r)).mul(smoothstep(0.02, 0.12, shoreA));
    foam.assign(max(foam, surfLace));
    const amtAll = max(amt, shoreA);
    const contactFade = smoothstep(0.0, 0.16, film).mul(smoothstep(0.0, 2.0, sd));
    foam.mulAssign(contactFade); rim.mulAssign(contactFade);
    // far away the lace would only flicker: let it melt into the sea colour
    const farK = float(1).sub(smoothstep(500.0, 1400.0, dist));
    foam.mulAssign(farK); rim.mulAssign(farK);
    col.assign(mix(col, mix(col, FOAM, 0.4), rim));
    col.assign(mix(col, mix(mix(col, FOAM, 0.75), FOAM, smoothstep(0.35, 0.8, amtAll)), foam));
    // ---- glints where the sun catches the waves
    const glint = pow(max(dot(N, normalize(SUN_DIR.add(V))), 0.0), 350.0);
    const okSp = float(1).sub(foam).mul(float(1).sub(rim)).mul(smoothstep(5.0, 12.0, depth));
    const cs = max(dist.div(35.0), 1.0).mul(1.4);
    const g = P.div(cs), c = floor(g);
    const h = wHash(c.add(0.37));
    const d = g.sub(c).sub(0.5).sub(vec2(wHash(c.add(1.9)), wHash(c.add(4.3))).sub(0.5).mul(0.5)).mul(cs);
    const px = max(fwidth(P.x), fwidth(P.y));
    const r = max(cs.mul(0.26).mul(h.mul(0.8).add(0.6)), px.mul(5.0));
    const star = max(max(float(1).sub(smoothstep(0.0, r, abs(d.x).add(abs(d.y).mul(7.0)))),
      float(1).sub(smoothstep(0.0, r, abs(d.y).add(abs(d.x).mul(7.0))))), float(1).sub(smoothstep(0.0, r.mul(0.35), length(d))));
    const tw = sin(fract(t.mul(0.9).add(h.mul(17.0))).mul(3.14159));
    const sp = star.mul(step(h, 0.6)).mul(tw).mul(smoothstep(0.02, 0.25, glint.mul(okSp)));
    col.addAssign(SUN_COL.mul(sp).mul(0.52));
    If(duskLight, () => {
      col.assign(duskWater(col, V, N, tone, smoothstep(0.035, 0.82, depth)));
    });
    return col.mul(mix(1.0, 0.8, cloudShadowT(P)));
  })();

  // In the lagoon, let the existing wet ground show through the last few centimetres of water.
  // Keep this transparent pass local so the open sea can stay opaque.
  const lagoonWater = mat.clone();
  lagoonWater.setupLightingModel = mat.setupLightingModel;
  Object.assign(lagoonWater, { transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  lagoonWater.positionNode = Fn(() => {
    const p = positionLocal;
    return mix(mat.positionNode, p.add(vec3(0, 0.012, 0)), lagoonBankMask(p.xz));
  })();
  lagoonWater.opacityNode = Fn(() => {
    const m = lagoonBankMask(positionWorld.xz);
    const depth = attribute('ter', 'vec4').x.negate();
    return mix(1.0, smoothstep(0.005, 0.19, depth), m);
  })();
  lagoonWater.colorNode = Fn(() => {
    const P = positionWorld.xz, t = time;
    const depth = attribute('ter', 'vec4').x.negate();
    const view = normalize(cameraPosition.sub(positionWorld));
    const shore = depth.mul(12);
    const shelf = depth.mul(7).add(wNoise(P.mul(0.24).add(t.mul(0.045))).sub(0.5).mul(0.38)).max(0);
    const shallows = lookColor('#7cbaad', '#72cbbd', '#b67474');
    const channel = lookColor('#347480', '#268e9c', '#63375d');
    const col = mix(mix(LAGOON_SILT, shallows, 0.55), shallows, smoothstep(0, 1.6, shelf)).toVar();
    col.assign(mix(col, channel, smoothstep(1, 6, shelf)));
    col.assign(mix(col, TDEEP, smoothstep(5, 20, shelf)));
    const net = shallowLightNet(P, shelf, shore, t);
    const deep = smoothstep(0.12, 0.6, depth);
    const skyTint = lookColor('#abc4bd', '#b4dcea', '#d67a7a');
    const reflection = rs(0.64, 0.025, view.y).mul(mix(0.15, 0.36, deep));
    col.assign(mix(col, skyTint, reflection));
    col.assign(mix(col, C('#d3f2dd'), net.mul(0.56)));
    const flow = vec2(t.mul(0.13), t.mul(-0.21));
    const wash = scallop(P.add(flow), 3.5);
    const bank = depth.add(wash.sub(0.5).mul(0.10));
    const foamAmount = (float(1).sub(aaStep(0.038, abs(bank.sub(0.12)))))
      .mul(smoothstep(0.22, 0.81, wash)).mul(shoreFoam).mul(0.44);
    const lace = netAt(P.add(flow), 1.6, t.mul(0.5));
    col.assign(mix(col, FOAM, foamLaceAt(lace, foamFine(P, lace), foamAmount).mul(0.75)));
    If(duskLight, () => {
      const tilt = vec3(wash.sub(0.5).mul(0.05), 1, net.sub(0.3).mul(0.06));
      col.assign(duskWater(col, view, normalize(tilt), wash, mix(0.31, 1, deep)));
    });
    col.mulAssign(mix(1, 0.8, cloudShadowT(P)));
    // Blend with the open-sea shader only at the inlet.
    const inlet = lagoonBankMask(P);
    If(inlet.lessThan(0.999), () => { col.assign(mix(mat.colorNode, col, inlet)); });
    return col;
  })();
  const visibleSea = [], forward = new THREE.Vector3(), offset = new THREE.Vector3();
  for (let j0 = 0; j0 < GN - 1; j0 += PIECE) for (let i0 = 0; i0 < GN - 1; i0 += PIECE) {
    const g = pieceGeometry(i0, j0); if (!g) continue;
    const m = new THREE.Mesh(g, g.groups.length ? [mat, lagoonWater] : mat);
    m.name = 'sea'; m.receiveShadow = true; scene.add(m); visibleSea.push(m);
  }
  const ring = new THREE.Mesh(ringGeometry(), mat);
  ring.name = 'sea-far'; ring.frustumCulled = false;
  scene.add(ring);

  // The waterhole on the plain (coast.js WATERHOLE, poolM): a still sheet of bright painted water (owner's pictures
  // 2026-12-10). The sheet follows the shore's shape and reaches a few metres under the bank; each point knows how far
  // it is from the waterline (wm), so the shallows are paler and the edge has a wet line.
  {
    const SEG = 160, RINGS = [1.6, 0.6, -0.4, -1.5, -3, -7, -12, -20, -32, -48], [cx, cz] = WATERHOLE;
    const pos = [], wmA = [], idx = [];
    for (let s = 0; s <= SEG; s++) {
      const a = (s % SEG) / SEG * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      for (const m of RINGS) {
        let lo = 0, hi = 260;   // the distance along this ray where the shore function equals m
        for (let k = 0; k < 22; k++) { const r = (lo + hi) / 2; if (poolShoreM(cx + c * r, cz + sn * r) < m) lo = r; else hi = r; }
        const r = (lo + hi) / 2;
        pos.push(c * r, 0, sn * r); wmA.push(Math.max(-60, poolShoreM(cx + c * r, cz + sn * r)));
      }
    }
    const n = RINGS.length;
    for (let s = 0; s < SEG; s++) for (let k = 0; k < n - 1; k++) { const p = s * n + k, q = p + n; idx.push(p, p + 1, q, q, p + 1, q + 1); }
    const centre = pos.length / 3; pos.push(0, 0, 0); wmA.push(-60);
    for (let s = 0; s < SEG; s++) idx.push(s * n + n - 1, centre, (s + 1) * n + n - 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('wm', new THREE.Float32BufferAttribute(wmA, 1));
    g.setIndex(idx);
    // see-through at the very edge, so the waterline is a soft clean line and not the saw-teeth where two meshes cut
    // each other; the blending leaves the picture's alpha alone (the animals' flat shadows use it)
    const wm = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    Object.assign(wm, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    wm.forceSinglePass = true;
    // Use the coast's toon palette and warped cell texture at the pool's smaller scale.
    const shore = positionWorld.xz;
    const depth = attribute('wm', 'float').negate();
    const lobe = scallop(shore.add(vec2(time.mul(0.12), 0)), 3.5);
    const lip = depth.add(lobe.sub(0.5).mul(0.62)).add(sin(time.mul(1.6).add(lobe.mul(3))).mul(0.13));
    wm.opacityNode = smoothstep(-0.06, 0.96, lip).mul(0.78).add(smoothstep(0.5, 3, depth).mul(0.22));
    wm.colorNode = Fn(() => {
      const P = positionWorld.xz;
      const drift = vec2(time.mul(0.22), time.mul(-0.28));
      const pools = scallop(P.add(drift), 12);
      const bed = lip.add(pools.sub(0.5).mul(4.6));
      const band = (at, w) => smoothstep(at - w, at + w, bed);
      const col = mix(SHALLOW, TCREST, band(2.8, 0.23)).toVar();
      col.assign(mix(col, TMID, band(6.3, 0.44)));
      col.assign(mix(col, mix(TMID, TDEEP, 0.53), band(12, 0.7)));
      col.assign(mix(col, TDEEP, band(21, 0.9)));
      const net = shallowLightNet(P, depth, depth.mul(2), time).mul(0.34);
      col.assign(mix(col, C('#cdebdc'), net));
      // Two scales of short, drifting strokes, broken apart by the larger swells.
      const swell = scallop(vec2(P.x.mul(0.37), P.y.add(pools.mul(1.6))).add(drift), 3.9);
      const wave = scallop(vec2(P.x.mul(0.22), P.y.add(swell.mul(0.55))).sub(drift), 1.43);
      const view = normalize(cameraPosition.sub(positionWorld));
      const open = smoothstep(0.55, 3, depth);
      const sky = lookColor('#c3c7b8', '#a4d7eb', '#c1a4af');
      const shine = aaStep(0.69, swell.add(pools.sub(0.5).mul(0.35)));
      const glint = aaStep(0.86, wave.add(swell.sub(0.5).mul(0.26)));
      col.assign(mix(col, sky, rs(0.46, 0.04, view.y).mul(0.27).mul(open)));
      col.assign(mix(col, TCREST, shine.mul(open).mul(0.52)));
      col.assign(mix(col, FOAM, glint.mul(open).mul(0.75)));
      // A broken lip of foam over the pale shelf.
      const curl = float(1).sub(aaStep(0.18, abs(lip.sub(0.91))));
      const wash = float(1).sub(aaStep(0.10, abs(lip.sub(1.5).sub(lobe.mul(0.45)))));
      const foam = curl.mul(smoothstep(0.08, 0.31, lobe)).add(wash.mul(aaStep(0.53, lobe)));
      col.assign(mix(col, FOAM, foam.mul(shoreFoam).mul(0.92)));
      If(duskLight, () => {
        const normal = normalize(vec3(wave.sub(0.5).mul(0.09), 1, swell.sub(0.5).mul(0.11)));
        col.assign(duskWater(col, view, normal, glint.add(shine.mul(0.3)).min(1), open));
      });
      return col.mul(sunTint(P));
    })();
    const pool = new THREE.Mesh(g, wm);
    pool.name = 'sea-waterhole';
    pool.position.set(cx, waterholeY(), cz);
    scene.add(pool);
  }
  return {
    pieces: visibleSea.length,
    update(camera) {
      // The same distant silhouette as the ground covers fully fogged sea.
      camera.getWorldDirection(forward);
      for (const mesh of visibleSea) {
        const geo = mesh.geometry, detail = geo.userData.detail;
        if (detail) {
          const close = geo.boundingBox.distanceToPoint(camera.position) < (detail.close ? 178 : 152);
          if (close !== detail.close) {
            detail.close = close;
            geo.setDrawRange(close ? 0 : detail.near, close ? detail.near : detail.far);
          }
        }
        const ball = geo.boundingSphere;
        mesh.visible = offset.subVectors(ball.center, camera.position).dot(forward) < scene.fog.far + ball.radius + 32;
      }
    },
  };
}
