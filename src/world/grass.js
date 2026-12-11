// Cloned directly from E:\Z REA\Gemini (threenames.dev/demos/grasslands) with owner permission for personal project use.
// WebGPU compute + indirect draw grass adapted only to sample Savanna World's terrain texture, cloud shadows, and fog/sun.
import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, atomicAdd, atomicLoad, atomicStore, cameraPosition, float, floor, fract,
  instancedArray, instanceIndex, ivec2, mat3, mix, mod, positionWorld, smoothstep,
  step, storage, texture, time, uint, uniform, varying, vec2, vec3, vec4, vertexIndex,
  positionLocal, uv, frontFacing, positionGeometry,
} from 'three/tsl';
import { noiseJ, ss } from '../noise.js';
import { HW } from './stage.js';
import { HALF, SDg, cloudShadowT, heightJ, landJ, sampleGroundGrid, slopeJ } from './coast.js';
import { K } from './look.js';

const TERRAIN_SPAN = 2 * (HALF + 128); // covers the whole map plus 128 m round it (was [-640, +640] for the 1 km map)
const TERRAIN_HALF = TERRAIN_SPAN / 2;
const TERRAIN_RES = Math.round(TERRAIN_SPAN / 2.25);   // about 2.25 m per point (1024 for the 2 km map)
const TOON_BASE = new THREE.Vector3(...K([0.74, 0.80, 0.84], [1.0, 0.98, 0.94])); // overall brightness of the toon blades, pulled off orange toward straw
const TOON_TINT = uniform(TOON_BASE.clone()); // the grass editor's Brightness scales this

// how much tall grass stands at one spot, 0..1 (the Safari close-up picks a view across open ground with it)
export const grassCoverAt = (wx, wz) => grassCoverJ(wx, wz)[1];
// grass cover at one spot (h, cover 0..1, fresh 0..1); used by the blade texture and the far billboard cards
function grassCoverJ(wx, wz) {
  const info = landJ(wx, wz);
  const h = heightJ(wx, wz);
  const n1 = noiseJ(wx * 0.05, wz * 0.05);
  const n2 = noiseJ(wx * 0.3 + 4.4, wz * 0.3 + 4.4);
  const g = h + (n1 - 0.5) * 1.8 + (n2 - 0.5) * 0.4;
  const patch = noiseJ(wx * 0.11 + 7.0, wz * 0.11 + 7.0) * 0.7 + noiseJ(wx * 0.4, wz * 0.4) * 0.3;
  const mask = ss(2.0, 5.2, g) * 1.6 - 0.3 + (patch - 0.5) * 0.9;
  let cover = ss(0.52, 0.66, mask);
  if (h < 1.65 || info.rock > 0.14 || slopeJ(wx, wz) > 0.44) cover = 0;
  if (wx >= -HALF && wx <= HALF && wz >= -HALF && wz <= HALF) {
    if (sampleGroundGrid(SDg, wx, wz) > -1.0) cover = 0;
  }
  const ex = wx * 0.8 - wz * 0.6 + (noiseJ(wx / 19 + 40.0, wz / 19 + 3.0) - 0.5) * 30.0;
  const ez = wx * 0.6 + wz * 0.8 + (noiseJ(wx / 19 - 7.0, wz / 19 + 50.0) - 0.5) * 30.0;
  const earth = ss(0.575, 0.67, noiseJ(ex / 46 + 11.0, ez / 46 + 11.0) * 0.75 + noiseJ(wx / 9 + 2.0, wz / 9 + 2.0) * 0.25);
  cover *= 1 - earth * 0.7;
  // the rally road, the salt pan and the riverbed floor stay bare
  cover *= ss(HW + 0.45, HW + 1.9, info.lat) * (1 - info.pan) * (1 - info.wadi * 0.85) * (1 - info.pool) * (1 - info.thin * ss(0.40, 0.52, noiseJ(wx / 15 + 3.1, wz / 15 - 8.2)));   // thin = patches of grass with bare ground between
  // the Safari bush track: a narrow strip without tall grass (its edge is ragged)
  if (info.slat < 6) cover *= ss(1.5, 2.9, info.slat + (noiseJ(wx / 5 + 13.0, wz / 5 - 4.0) - 0.5) * 1.4);
  return [h, cover, info.fresh];
}

function buildTerrainTexture() {
  const data = new Uint16Array(TERRAIN_RES * TERRAIN_RES * 4);
  const stepM = TERRAIN_SPAN / TERRAIN_RES;
  const toHalf = THREE.DataUtils.toHalfFloat;

  for (let iz = 0; iz < TERRAIN_RES; iz++) {
    const wz = -TERRAIN_HALF + (iz + 0.5) * stepM;
    for (let ix = 0; ix < TERRAIN_RES; ix++) {
      const wx = -TERRAIN_HALF + (ix + 0.5) * stepM;
      const [h, cover, fresh] = grassCoverJ(wx, wz);

      const idx = (iz * TERRAIN_RES + ix) * 4;
      data[idx] = toHalf(h);
      data[idx + 1] = toHalf(cover);
      data[idx + 2] = toHalf(fresh);
      data[idx + 3] = toHalf(ss(4.0, 10.0, h));
    }
  }

  const tex = new THREE.DataTexture(data, TERRAIN_RES, TERRAIN_RES, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// Cloned math and noise helpers from world-D8CWJsbR.js
const WN = Fn(([e, t]) => e.pow(t));
const GN = Fn(([e, t]) => float(1).sub(float(1).sub(e).pow(t)));
const KN = Fn(([e, t, n, r, i]) => mix(r, i, e.sub(t).div(n.sub(t))));
const qN = Fn(([e, t, n]) => t.sub(n).div(t.sub(e)).clamp(0, 1));

const JN = Fn(([e]) => {
  const t = e.cos(), n = e.sin();
  return mat3(1, 0, 0, 0, t, n.negate(), 0, n, t);
});
const YN = Fn(([e]) => {
  const t = e.cos(), n = e.sin();
  return mat3(t, 0, n, 0, 1, 0, n.negate(), 0, t);
});
const XN = Fn(([e, t]) => {
  const n = e.normalize(), r = t.sin(), i = t.cos(), a = float(1).sub(i), o = n.x, s = n.y, c = n.z;
  return mat3(
    a.mul(o).mul(o).add(i), a.mul(o).mul(s).sub(c.mul(r)), a.mul(c).mul(o).add(s.mul(r)),
    a.mul(o).mul(s).add(c.mul(r)), a.mul(s).mul(s).add(i), a.mul(s).mul(c).sub(o.mul(r)),
    a.mul(c).mul(o).sub(s.mul(r)), a.mul(s).mul(c).add(o.mul(r)), a.mul(c).mul(c).add(i),
  );
});

const ZN = Fn(([e]) => e.dot(vec2(127.1, 311.7)).sin().mul(43758.5453).fract());
const QN = Fn(([e]) => {
  const t = vec3(e.x, e.y, e.x).mul(0.1031).fract().toVar();
  t.addAssign(t.dot(vec3(t.y, t.z, t.x).add(33.33)));
  return t.x.add(t.y).mul(t.z).fract();
});
const $N = Fn(([e]) => vec2(e.dot(vec2(127.1, 311.7)), e.dot(vec2(269.5, 183.3))).sin().mul(43758.5453).fract());
const eP = Fn(([e]) => vec4(
  e.dot(vec2(127.1, 311.7)), e.dot(vec2(269.5, 183.3)),
  e.dot(vec2(113.5, 271.9)), e.dot(vec2(246.1, 124.6)),
).sin().mul(43758.5453).fract());
const tP = Fn(([e]) => {
  const t = e.floor(), n = smoothstep(0, 1, e.fract());
  const r = ZN(t.add(vec2(0, 0))), i = ZN(t.add(vec2(1, 0)));
  const a = ZN(t.add(vec2(0, 1))), o = ZN(t.add(vec2(1, 1)));
  return mix(mix(r, i, n.x), mix(a, o, n.x), n.y).mul(2).sub(1);
});
const nP = Fn(([e]) => {
  const t = vec2(0.3183099, 0.3678794), n = e.mul(t).add(t.yx), r = n.x.mul(n.y).mul(n.x.add(n.y)).fract();
  return t.mul(16).mul(r).fract().mul(2).sub(1);
});
const rP = Fn(([e]) => {
  const t = e.floor(), n = e.fract(), r = n.mul(n).mul(n).mul(n.mul(n.mul(6).sub(15)).add(10));
  const i = nP(t.add(vec2(0, 0))).dot(n.sub(vec2(0, 0)));
  const a = nP(t.add(vec2(1, 0))).dot(n.sub(vec2(1, 0)));
  const o = nP(t.add(vec2(0, 1))).dot(n.sub(vec2(0, 1)));
  const s = nP(t.add(vec2(1, 1))).dot(n.sub(vec2(1, 1)));
  return mix(mix(i, a, r.x), mix(o, s, r.x), r.y);
});
const iP = Fn(([e]) => {
  const t = rP(e).mul(0.5), n = e.mul(2.02).add(vec2(11.3, 7.7));
  const r = rP(n).mul(0.25), i = rP(n.mul(2.02).add(vec2(11.3, 7.7))).mul(0.125);
  return t.add(r).add(i).div(0.875);
});

// Exact PBR Neutral tonemapper + saturation/contrast from world-D8CWJsbR.js (BN / UN)
const BN = (e) => {
  const t = 0.76, n = 0.24;
  const r = e.x.min(e.y).min(e.z);
  const i = r.lessThan(0.08).select(r.sub(r.mul(r).mul(6.25)), float(0.04));
  const a = e.sub(i);
  const o = a.x.max(a.y).max(a.z).max(1e-6);
  const s = float(1).sub(float(n * n).div(o.add(n - t)));
  const c = a.mul(s.div(o));
  const l = float(1).sub(float(1).div(o.sub(s).mul(0.15).add(1)));
  return o.lessThan(t).select(a, mix(c, vec3(s), l)).clamp(0, 1);
};

export function createGrass(scene, renderer, sunDir, { maxStorageBytes = 268435456 } = {}) {
  const terrainTex = buildTerrainTexture();
  const sampleTerrain = (xz) => texture(terrainTex, xz.add(TERRAIN_HALF).div(TERRAIN_SPAN));
  const YF = (xz) => sampleTerrain(xz).x;

  // Overlap the placement grids so changes in density never draw a ring around the camera.
  const phone = matchMedia('(pointer: coarse)').matches;
  const closeEdge = phone ? 18 : 22, middleEdge = phone ? 52 : 66;
  const N0 = 400 / 2976;
  const RINGS = [
    { scale: 1, inner: 0, outer: closeEdge + 6, fadeIn: 0, fadeOut: 6, detailed: true, raySteps: 6 },
    { scale: 2.7, inner: closeEdge, outer: middleEdge + 9, fadeIn: 6, fadeOut: 9, detailed: false, raySteps: 3 },
    { scale: 6.5, inner: middleEdge, outer: 184, fadeIn: 9, fadeOut: 0, detailed: false, raySteps: 2 },
  ];
  for (const R of RINGS) {
    R.sp = N0 * R.scale;
    R.T = Math.ceil(2 * R.outer / R.sp);
    R.gx = uniform(0); R.gz = uniform(0);
  }
  const NEAR_CAP = 180000, FAR_CAP = 220000, r = NEAR_CAP + FAR_CAP;
  void maxStorageBytes;

  const o = uniform(1.5); // grassDensity
  const s = uniform(new THREE.Vector2());
  const c = uniform(0);
  const l = uniform(new THREE.Matrix4());

  // Exact Z parameters from world-D8CWJsbR.js (grassHeight, grassWidth, clumps, splits, wind, glint)
  const oN = uniform(0);
  const sN = uniform(1.22); // windStrength
  const cN = uniform(phone ? 155 : 200);  // grassDistance
  const lN = uniform(0.3);  // glint
  const fN = uniform(0.9);  // grassHeight
  const pN = uniform(0.12); // grassWidth
  const mN = uniform(0.85); // grassWidthVar
  const hN = uniform(0.56); // grassHeightVar
  const _N = uniform(0.7);  // grassSplits
  const vN = uniform(1.2);  // clumpSize
  const yN = uniform(1.75); // clumpHeight
  const bN = uniform(0.5);  // clumpFacing
  const xN = uniform(0.24); // clumpPull
  const SN = uniform(0.35); // scatter
  const CN = uniform(1);    // oldify
  const wN = uniform(6);    // oldSize

  // Player wake uniforms (inactive when flying)
  const TN = uniform(new THREE.Vector3());
  const EN = uniform(0);
  const ON = uniform(0);
  const kN = uniform(1);
  const AN = uniform(1);
  // Car footprint (owner 2026-12-10 "fix grass clipping"): blades under the car lie flat and lean out of its body.
  // carP = x, ground y, z; carD = sin, cos of the heading; carS = half width, half length (m)
  const carP = uniform(new THREE.Vector3(1e6, 1e6, 1e6));
  const carD = uniform(new THREE.Vector2(0, 1));
  const carS = uniform(new THREE.Vector2(0.95, 2.2));
  const lodShow = uniform(0);   // grass editor: Show detail levels (paints each level its own colour)
  const pxK = uniform(0.001);   // metres one screen pixel covers at 1 m from the camera (set every frame)
  const carFlat = uniform(1);   // grass editor: Flatten under car
  const carView = uniform(1);   // grass editor: Clear view of car
  const carPush = uniform(0.45);   // grass editor: Push-away width (m beside the body where blades lean out)
  const carWake = uniform(0.35);   // grass editor: Car wake (how much moving grass bends behind the car)

  // Savanna World sun, sky, fog, and biome-matched blade palettes
  const gM = uniform(sunDir.clone());
  const JM = uniform(1.28);
  const YM = uniform(0.98);
  const XM = uniform(1.0);

  // Savanna golden-olive grass + lush green lagoon grass (exact grasslands green near lagoon)
  const savBase = uniform(new THREE.Color(K('#45452e', '#b27418')));
  const savTip = uniform(new THREE.Color(K('#cbb381', '#f6bd3c')));
  const savLo = uniform(new THREE.Color(K('#646139', '#d4922a')));
  const lagBase = uniform(new THREE.Color(K('#254225', '#3f7d1e')));
  const lagTip = uniform(new THREE.Color(K('#92a670', '#a3d43e')));
  const lagLo = uniform(new THREE.Color(K('#2f580e', '#4f9a1c')));
  const shadeTone = uniform(new THREE.Vector3(0.54, 0.61, 0.83)); // blue-leaning shadow step (grass editor: Shadow depth)

  const UN = Fn(([col]) => {
    const t0 = BN(col);
    const lum = t0.dot(vec3(0.2126, 0.7152, 0.0722));
    return mix(vec3(lum, lum, lum), t0, YM).sub(0.5).mul(XM).add(0.5).clamp(0, 1);
  });

  // Terrain shadow only (worked out at placement); the moving cloud shadow is added per blade in the vertex stage
  const terrainShade = (taps) => Fn(([pos]) => {
    const shade = float(1).toVar();
    const rayY = pos.y.add(0.15);
    for (let stepIdx = 1; stepIdx <= taps; stepIdx++) {
      const dist = float(stepIdx / taps).mul(30);
      const sy = rayY.add(gM.y.mul(dist));
      const th = YF(vec2(pos.x.add(gM.x.mul(dist)), pos.z.add(gM.z.mul(dist))));
      shade.mulAssign(float(1).sub(smoothstep(sy.sub(1.5), sy.add(1.5), th)));
    }
    return shade;
  });

  const u = instancedArray(r, 'vec4');   // x, y, z, width
  const d = instancedArray(r, 'vec4');   // yaw, brightness, height, lean
  const p = instancedArray(r, 'vec4');   // dry (old), terrain shadow, fresh, -
  // The close grid has curved blades. Both outer grids share the single-segment draw.
  const fullShade = terrainShade(6), coarseShade = terrainShade(2);
  const m = instancedArray(3, 'uint').toAtomic();
  const h = new THREE.IndirectStorageBufferAttribute(new Uint32Array([30, 0, 0, 0, 0]), 1);
  const g = storage(h, 'uint', 5);
  const hFar = new THREE.IndirectStorageBufferAttribute(new Uint32Array([3, 0, 0, 0, 0]), 1);
  const gFar = storage(hFar, 'uint', 5);
  // A small list of blades for the sun only. The rest of the field never enters the shadow pass.
  const SHADOW_RADIUS = 12, SHADOW_CAP = 4096;
  const shadowOn = uniform(0);
  const shadowSlots = instancedArray(SHADOW_CAP, 'uint');
  const shadowIndirect = new THREE.IndirectStorageBufferAttribute(new Uint32Array([6, 0, 0, 0, 0]), 1);
  const shadowDraw = storage(shadowIndirect, 'uint', 5);

  const makePlace = (R) => Fn(() => {
    const T = R.T, sp = R.sp;
    const e = float(instanceIndex);
    const hRow = e.div(T).floor();
    const gX = e.sub(hRow.mul(T)).sub(T * 0.5).add(R.gx).mul(sp);
    const zZ = hRow.sub(T * 0.5).add(R.gz).mul(sp);
    const jit = $N(vec2(gX, zZ)).sub(0.5).mul(sp);
    const y = gX.add(jit.x);
    const b = zZ.add(jit.y);
    const w = vec2(y, b).distance(s);
    const fadeIn = R.fadeIn ? smoothstep(R.inner, R.inner + R.fadeIn, w) : float(1);
    const fadeOut = R.fadeOut ? float(1).sub(smoothstep(R.outer - R.fadeOut, R.outer, w)) : float(1);
    const S = vec2(gX, zZ).div(sp);
    const seed = QN(S.add(vec2(3.1, 9.2)));
    const reach = float(1).sub(smoothstep(cN.mul(0.50), cN.mul(0.88), w));
    const fill = o.mul(0.5).mul(fadeIn).mul(fadeOut).mul(reach);
    const wRing = Math.sqrt(R.scale);

    If(w.lessThan(R.outer).and(w.greaterThanEqual(R.inner)).and(seed.lessThan(fill)), () => {
      const x = YF(vec2(y, b));
      const se = l.mul(vec4(y, x.add(0.7), b, 1));
      const ce = se.w;
      const le = ce.mul(0.3).add(3);
      const ue = step(se.x.abs(), ce.add(le)).mul(step(se.y.abs(), ce.add(le))).mul(step(0.001, ce));
      If(ue.greaterThan(0.5), () => {
      const vis = float(1).toVar();
      const camY = x.add(1.2);
      for (let stepIdx = 0; stepIdx < R.raySteps; stepIdx++) {
        const frac = (stepIdx + 1) / (R.raySteps + 1);
        const pXZ = mix(s, vec2(y, b), frac);
        const pY = mix(c, camY, frac);
        vis.mulAssign(float(1).sub(step(pY.add(0.4), YF(pXZ))));
      }
      If(vis.greaterThan(0.5), () => {
        const cell = vec2(y, b).div(vN).floor();
        const bestD = float(1e9).toVar();
        const clX = float(0).toVar();
        const clZ = float(0).toVar();
        const clSeed = float(0).toVar();
        for (let r0 = -1; r0 <= 1; r0++) for (let o0 = -1; o0 <= 1; o0++) {
          const nb = cell.add(vec2(o0, r0));
          const pt = nb.add($N(nb.add(0.5))).mul(vN);
          const dist = vec2(y, b).distance(pt);
          If(dist.lessThan(bestD), () => {
            bestD.assign(dist);
            clX.assign(pt.x);
            clZ.assign(pt.y);
            clSeed.assign(ZN(nb.add(13.7)));
          });
        }
        const scGate = step(SN, ZN(vec2(gX.mul(2.3).add(7.1), zZ.mul(2.3).add(2.9))));
        const pull = xN.mul(scGate);
        const cx = mix(y, clX, pull);
        const cz = mix(b, clZ, pull);
        const ter = sampleTerrain(vec2(cx, cz));
        const ch = ter.x;
        const cover = ter.y;
        const fresh = ter.z;

        // Only spawn inside Savanna World's grassy dunes, savanna plain, and lagoon (skip sand/water/cliffs)
        const covGate = smoothstep(0.45, 0.75, cover);
        const biomeGate = step(QN(S.add(vec2(5.7, 1.3))), covGate).mul(step(0.02, covGate)).mul(step(1.85, ch));
        If(biomeGate.greaterThan(0.5), () => {
          const clYaw = clSeed.mul(2 * Math.PI);
          const clH = mix(1, yN, clSeed).mul(mix(0.6, 1, scGate));
          const rnd4 = eP(vec2(cx, cz));
          const rYaw = rnd4.x.mul(2 * Math.PI);
          const dYaw = mod(clYaw.sub(rYaw).add(Math.PI), 2 * Math.PI).sub(Math.PI);
          const fYaw = rYaw.add(dYaw.mul(bN).mul(scGate));
          const bH = KN(rnd4.z, 0, 1, float(1.125).sub(hN), float(1.125).add(hN)).mul(clH).mul(mix(0.65, 1.0, cover));
          const wSeed = ZN(vec2(cx, cz).mul(3.3).add(6.1));
          const bW = float(1).add(wSeed.sub(0.5).mul(mN)).mul(wRing);
          const old = smoothstep(0.45, 0.75, iP(vec2(cx, cz).div(wN)).mul(0.5).add(0.5));
          const sp1 = ZN(vec2(cx, cz).mul(1.93).add(2.31));
          const sp2 = ZN(vec2(cx, cz).mul(4.77).add(8.81));
          const spDist = smoothstep(45, 25, w);
          const spCount = step(sp1, _N.mul(spDist));
          const splits = R.detailed ? float(1).add(spCount).add(spCount.mul(step(0.5, sp2))) : float(1);
          const lean = KN(rnd4.w, 0, 1, 0.1, 0.4);
          const colBri = KN(rnd4.y, -1, 1, 0.5, 1);

          const yawOffs = [0, 0.5, -0.5];
          const hMuls = [1, 0.86, 0.8];
          const wMuls = [1, 0.85, 0.82];
          const leanOffs = [0, 0.14, 0.18];
          const shadow = (R.detailed ? fullShade : coarseShade)(vec3(cx, ch, cz));
          const carDistance = vec2(cx, cz).distance(carP.xz);
          const shadowChance = float(1).sub(smoothstep(SHADOW_RADIUS - 4, SHADOW_RADIUS, carDistance)).mul(0.22);

          for (let k = 0; k < (R.detailed ? 3 : 1); k++) {
            If(float(k).lessThan(splits), () => {
              const index = atomicAdd(m.element(R.detailed ? 0 : 1), uint(1)).toVar();
              const slot = R.detailed ? index : index.add(uint(NEAR_CAP));
              If(index.lessThan(uint(R.detailed ? NEAR_CAP : FAR_CAP)), () => {
                u.element(slot).assign(vec4(cx, ch, cz, bW.mul(wMuls[k])));
                d.element(slot).assign(vec4(fYaw.add(yawOffs[k]), colBri, bH.mul(hMuls[k]), lean.add(leanOffs[k])));
                p.element(slot).assign(vec4(old, shadow, fresh, 0));
                // Pick a stable subset of clumps so the GPU cap does not decide which shadows survive each frame.
                if (k === 0) {
                  If(shadowOn.greaterThan(0).and(shadowChance.greaterThan(sp1)), () => {
                    const shadowSlot = atomicAdd(m.element(2), uint(1));
                    If(shadowSlot.lessThan(uint(SHADOW_CAP)), () => { shadowSlots.element(shadowSlot).assign(slot); });
                  });
                }
              });
            });
          }
        });
      });
      });
    });
  })().compute(R.T * R.T);
  const computePlaces = RINGS.map(makePlace);
  let placementThreads = 0;

  const computeReset = Fn(() => {
    atomicStore(m.element(0), uint(0));
    atomicStore(m.element(1), uint(0));
    atomicStore(m.element(2), uint(0));
  })().compute(1);

  const computeFinalize = Fn(() => {
    g.element(1).assign(atomicLoad(m.element(0)).min(uint(NEAR_CAP)));
    gFar.element(1).assign(atomicLoad(m.element(1)).min(uint(FAR_CAP)));
    shadowDraw.element(1).assign(atomicLoad(m.element(2)).min(uint(SHADOW_CAP)));
  })().compute(1);

  // One-face blade strip (drawn double-sided; the back side lights with the mirrored normals, as the old second face did).
  // position.x = across the blade (0 / 1), position.y = up the blade (0..1), so one material fits any segment count.
  function buildBladeGeometry(segments) {
    const indices = [], pos = new Float32Array((segments + 1) * 2 * 3);
    for (let k = 0; k <= segments; k++) {
      pos.set([0, k / segments, 0], k * 6);
      pos.set([1, k / segments, 0], k * 6 + 3);
    }
    for (let seg = 0; seg < segments; ++seg) { const k = seg * 2; indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(indices);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1e6);
    return geo;
  }

  // Blade shader from world-D8CWJsbR.js. The simple blades skip the detailed wind and wake.
  const viewCenter = vec3(s.x, c, s.y);
  function buildBladeMaterial(level) {
    const shadowOnly = level === 'shadow', simple = level === 'simple';
    const baseU = uniform(0).onObjectUpdate(({ object }) => object.userData.grassBase || 0);
    const iIdx = shadowOnly ? shadowSlots.element(instanceIndex) : instanceIndex.add(baseU.toUint());
    const viewPos = shadowOnly ? viewCenter : cameraPosition;
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const lodStart = float(30);

    const a = u.element(iIdx);
    const oPos = a.xyz;
    const sDist = viewPos.distance(oPos);
    const c = smoothstep(lodStart.mul(0.5), lodStart, sDist);
    const lFade = smoothstep(cN.mul(0.58), cN.mul(0.88), sDist);
    const mData = d.element(iIdx);
    const pData = p.element(iIdx);
    const P2 = oPos.xz;
    // wind and colour noise per blade (moved here from the placement pass so placement can skip still frames)
    const w1 = simple ? float(0.45) : tP(P2.mul(0.05).add(oN.mul(0.05)));
    const w2 = simple ? P2.x.mul(0.16).add(P2.y.mul(0.11)).add(oN.mul(1.2)).sin().mul(0.16).mul(sN)
      : WN(KN(tP(P2.mul(0.25).add(oN)), -1, 1, 0.25, 1), 2).mul(1.25).mul(sN);
    const w3 = simple ? float(0) : tP(vec2(oN.mul(0.35), oN.mul(0.35)).add(P2.mul(137.423))).mul(0.1);
    const rnd2 = $N(P2);
    const oldV = pData.x;
    const shVar = varying(pData.y.mul(mix(float(1), float(0.62), cloudShadowT(P2))));
    const freshVar = pData.z;

    const vYaw = mData.x;
    const yBri = mData.y;
    // where this blade sits in the car's own frame (lx across, lz along)
    const cdx = oPos.x.sub(carP.x), cdz = oPos.z.sub(carP.z);
    const cLz = cdx.mul(carD.x).add(cdz.mul(carD.y)).abs();
    const cLx = cdx.mul(carD.y).sub(cdz.mul(carD.x)).abs();
    const cNear = step(carP.y.sub(oPos.y).abs(), 3).mul(carFlat);
    // tight to the body (owner 2026-12-10: the first try left a bald ring round the car): only blades right under the
    // body go short, and only the ones within a hand of the sides lean out a little, so tall grass stands against the car
    const under = smoothstep(carS.x.add(0.1), carS.x.sub(0.15), cLx).mul(smoothstep(carS.y.add(0.1), carS.y.sub(0.15), cLz)).mul(cNear);
    const beside = smoothstep(carS.x.add(carPush), carS.x.sub(0.1), cLx).mul(smoothstep(carS.y.add(carPush), carS.y.sub(0.1), cLz)).mul(cNear);
    const bLen0 = mData.z.mul(mix(1, 0, lFade)).mul(mix(1, 0.12, under.clamp(0, 1)));
    // Clear view of the car (owner 2026-12-10): in the strip between the camera and the car, a blade's tip is kept just
    // under the line from the eye to the car's body, so tall grass never covers the car. Off when no car is driving.
    const sSeg = vec2(carP.x, carP.z).sub(viewPos.xz);
    const sT = oPos.xz.sub(viewPos.xz).dot(sSeg).div(sSeg.dot(sSeg).max(0.01)).clamp(0, 1);
    const sLat = oPos.xz.distance(viewPos.xz.add(sSeg.mul(sT)));
    const sLineY = mix(viewPos.y, carP.y.add(0.75), sT);
    const sRoom = sLineY.sub(oPos.y).sub(0.15).max(0.08);
    const sOn = smoothstep(carS.x.add(0.9), carS.x.add(0.2), sLat).mul(step(0.03, sT)).mul(step(carP.y, 1e5)).mul(carView);
    const bLen = bLen0.mul(mix(1, sRoom.div(fN.mul(bLen0).max(0.01)).min(1), sOn));
    const xLean = mData.w;
    const SFlutter = w3;

    const te = positionGeometry.x;
    const ne = positionGeometry.y;
    const re = fN.mul(bLen);
    const ie = GN(float(1).sub(ne), 2);
    const ae = float(1).sub(ne);
    // never thinner than about one screen pixel: thinner blades flicker and look pixelated (owner 2026-12-10)
    const oe = pN.mul(a.w).mul(mix(ie, ae, c)).max(sDist.mul(pxK));
    const se = te.sub(0.5).mul(oe);
    const ce = ne.mul(re);
    const le = w1;
    const ue = w2;
    const de = vec3(le.cos(), 0, le.sin());
    const fe = ue.mul(ne);

    // Player foot bend & wake
    const pe = mix(0, 0.2, smoothstep(2.5, 1, oPos.xz.distance(TN.xz)).mul(qN(0.5, 0, fe)));
    const me = TN.xz.sub(vec2(ON, kN).mul(EN.mul(2.2)));
    const he = oPos.xz.distance(me);
    const ge = EN.mul(4.5).add(2.5);
    const _e = smoothstep(9, 3, TN.y.sub(oPos.y));
    const ve = oN.mul(26).sub(he.mul(3)).sin().mul(0.16).add(1);
    const ye = smoothstep(ge, ge.mul(0.2), he).mul(EN).mul(_e).mul(ve).mul(AN.mul(0.85));
    const be = vec3(TN.x, 0, TN.z).sub(vec3(oPos.x, 0, oPos.z)).normalize();
    const xe = vec3(be.z, 0, be.x.negate());

    const Se = xLean.add(SFlutter);
    const Ce = mix(WN(ne, 2), 1, c);
    const we = Se.negate().mul(Ce);
    const Te = JN(Se.negate().mul(Ce)).mul(vec3(0, ne.add(0.01), 0));
    const Ee = JN(Se.negate().mul(Ce).mul(0.9)).mul(vec3(0, ne.add(0.01).mul(0.9), 0));
    const De = Te.sub(Ee).normalize();
    const bc = vec3(carP.x, 0, carP.z).sub(vec3(oPos.x, 0, oPos.z)).normalize();
    const xc = vec3(bc.z, 0, bc.x.negate());
    const Oe = simple ? XN(de, fe).mul(YN(vYaw))
      : XN(xc, beside.clamp(0, 1).mul(0.75)).mul(XN(xe, pe.add(ye))).mul(XN(de, fe)).mul(YN(vYaw));
    const ke = vec3(0, De.z.negate(), De.y);
    // front-side normals (the old face 1); the back side uses them mirrored and swapped (the old face 2)
    const Ae = Oe.mul(YN(float(Math.PI * 0.3)).mul(ke));
    const je = Oe.mul(YN(float(Math.PI * -0.3)).mul(ke));
    const Me = Oe.mul(JN(we).mul(vec3(se, ce, 0)));

    const Ne = mix(savBase, lagBase, freshVar);
    const Pe = Ne.mul(1.18);
    const Ie = mix(savTip, lagTip, freshVar);
    const Fe = Ie.mul(0.78);
    // Toon look (owner 2026-12-09: "make grass match toon"): each blade gets three flat colours
    // (dark foot, body, light tip) and two brightness steps per blade instead of smooth gradients.
    const briT = mix(0.8, 1.0, smoothstep(0.72, 0.78, yBri));
    const colAt = (nv) => mix(
      mix(mix(mix(Ne, Pe, rnd2.x), mix(Fe, Ie, rnd2.y), Math.pow(nv, 4)).mul(briT), mix(Ne, Fe, nv), c),
      mix(vec3(0.30, 0.28, 0.14), vec3(0.70, 0.62, 0.40), nv), oldV.mul(CN));

    const Re = vec3(0, 1, 0);
    const ze = float(1).sub(c).mul(0.25);

    mat.positionNode = shadowOnly ? oPos.xz.distance(carP.xz).lessThan(SHADOW_RADIUS).select(Me.add(oPos), oPos) : Me.add(oPos);
    if (shadowOnly) return mat;

    const Av = varying(Ae), Jv = varying(je), Zv = varying(ze);
    const Glo = varying(colAt(0.35)), Gmid = varying(colAt(0.82)), Gtip = varying(colAt(1));
    const Ke = varying(vec4(ne, oPos.y, c, te));
    const dV = varying(vec2(oPos.x, oPos.z).distance(s));   // metres from the spot the blades were placed round (the camera)
    const safeNorm = (v) => v.div(v.length().max(1e-5));

    mat.colorNode = Fn(() => {
      const e0 = Ke.x.clamp(0, 1);
      const n0 = Ke.w.clamp(0, 1);
      const band = mix(mix(Glo, Gmid, smoothstep(0.24, 0.28, e0)), Gtip, smoothstep(0.74, 0.78, e0));
      // one hard step for blades turned away from the sun, one hard blue-leaning step in shadow (same tone as the trees)
      const Af = frontFacing.select(Av, Jv.negate()), Jf = frontFacing.select(Jv, Av.negate());
      const He = safeNorm(mix(Re, Af, Zv)), Ue = safeNorm(mix(Re, Jf, Zv));
      const sNorm = safeNorm(mix(He, Ue, n0));
      const side = smoothstep(0.40, 0.46, sNorm.dot(gM).add(0.5).div(1.5));
      const sunny = smoothstep(0.5, 0.6, shVar);
      const flat = band.mul(mix(vec3(0.72, 0.79, 0.92), vec3(1.09, 1.02, 0.92), side));
      const shaded = flat.mul(shadeTone);
      const gOut = mix(shaded, flat, sunny).mul(TOON_TINT).toVar();
      // far away the blades melt into one flat body colour
      const camD = cameraPosition.distance(positionWorld);
      const vDist = smoothstep(cN, cN.mul(0.7), camD).mul(0.8).add(0.2);
      gOut.assign(mix(mix(Gmid.mul(shadeTone), Gmid, sunny).mul(TOON_TINT), gOut, vDist));
      gOut.assign(UN(gOut.mul(JM)));
      // Red = curved blades, orange = simple blades, blue = sparse blades, purple = distant cards.
      const lodCol = simple ? mix(vec3(1, 0.6, 0.1), vec3(0.2, 0.4, 1), step(middleEdge, dV)) : vec3(1, 0.15, 0.1);
      return vec4(mix(gOut, lodCol, lodShow.mul(0.8)), 1);
    })();

    return mat;
  }

  const mesh = new THREE.Mesh(buildBladeGeometry(5), buildBladeMaterial('near'));
  mesh.frustumCulled = false;
  mesh.geometry.indirect = h;
  mesh.name = 'grass';
  mesh.userData.grassBase = 0;
  scene.add(mesh);
  const simpleBlade = new THREE.BufferGeometry();
  simpleBlade.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0.5, 1, 0], 3));
  simpleBlade.setIndex([0, 1, 2]);
  const meshFar = new THREE.Mesh(simpleBlade, buildBladeMaterial('simple'));
  meshFar.frustumCulled = false;
  meshFar.geometry.indirect = hFar;
  meshFar.name = 'grass-far';
  meshFar.userData.grassBase = NEAR_CAP;
  scene.add(meshFar);
  const shadowMesh = new THREE.Mesh(buildBladeGeometry(1), buildBladeMaterial('shadow'));
  shadowMesh.geometry.indirect = shadowIndirect;
  shadowMesh.name = 'grass-local-shadow';
  shadowMesh.layers.set(1);   // enabled on the sun's shadow camera only
  shadowMesh.castShadow = true;
  shadowMesh.frustumCulled = false;
  shadowMesh.visible = false;
  scene.add(shadowMesh);
  const lastShadowCar = new THREE.Vector2();

  // ---- far billboard cards (owner 2026-12-09 "billboard or cheap card grass") ----
  // One upright quad per spot, turned to face the camera, cut out with a painted clump-of-blades mask.
  // They grow in where the blades shrink away (from about 55% of Reach) and cover the whole coast piece.
  const cardH = uniform(1);   // grass editor: Far card height
  const cards = (() => {
    const STEP = 3.4, TILE = 128, tiles = new Map();
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const OLD_HALF = 512;   // the old 1 km square keeps its own random sequence, so every old card stays where it was
    const scatter = (rnd, lo, hi, skipOld) => {
      for (let z = lo; z < hi; z += STEP) for (let x = lo; x < hi; x += STEP) {
        if (skipOld && x >= -OLD_HALF - STEP && x < OLD_HALF && z >= -OLD_HALF - STEP && z < OLD_HALF) continue;
        const wx = x + rnd() * STEP, wz = z + rnd() * STEP;
        const [h, cover, fresh] = grassCoverJ(wx, wz);
        if (cover < 0.35 || rnd() > cover) { rnd(); continue; }
        const key = Math.floor(wx / TILE) + ':' + Math.floor(wz / TILE);
        if (!tiles.has(key)) tiles.set(key, { positions: [], shapes: [] });
        const tile = tiles.get(key);
        tile.positions.push(wx, h - 0.08, wz, fresh);
        tile.shapes.push(rnd(), 0.7 + rnd() * 0.6);
      }
    };
    scatter(rnd, -OLD_HALF, OLD_HALF, false);

    // clump mask: white blades on clear, blade brightness in green
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const cx2 = cv.getContext('2d');
    for (let b = 0; b < 26; b++) {
      const bx = 12 + rnd() * 232, bh = 50 + rnd() * 74, bw = 5 + rnd() * 6, lean = (rnd() - 0.5) * 50, g = 150 + Math.floor(rnd() * 105);
      cx2.fillStyle = `rgb(255,${g},255)`;
      cx2.beginPath(); cx2.moveTo(bx - bw / 2, 128);
      cx2.quadraticCurveTo(bx - bw / 4 + lean * 0.3, 128 - bh * 0.6, bx + lean, 128 - bh);
      cx2.quadraticCurveTo(bx + bw / 4 + lean * 0.3, 128 - bh * 0.6, bx + bw / 2, 128);
      cx2.closePath(); cx2.fill();
    }
    const mask = new THREE.CanvasTexture(cv);
    mask.colorSpace = THREE.NoColorSpace; mask.generateMipmaps = true; mask.minFilter = THREE.LinearMipmapLinearFilter;
    // the new land, with a sequence of its own
    if (HALF > OLD_HALF) {
      let seed2 = 54321;
      scatter(() => ((seed2 = (seed2 * 16807) % 2147483647) / 2147483647), -HALF, HALF, true);
    }

    const iA = attribute('cardPosition', 'vec4'), iB = attribute('cardShape', 'vec2');
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.alphaTest = 0.42;
    const base = iA.xyz;
    const toCam = cameraPosition.sub(base);
    const fwd = vec2(toCam.x, toCam.z).normalize();
    const right = vec3(fwd.y, 0, fwd.x.negate());
    const grow = smoothstep(cN.mul(0.35), cN.mul(0.75), toCam.length());
    const H = fN.div(0.9).mul(1.0).mul(cardH).mul(iB.y).mul(grow);
    const W = pN.div(0.12).mul(2.8).mul(iB.y).mul(grow.mul(0.5).add(0.5));
    const sway = oN.mul(1.3).add(base.x.mul(0.07)).add(base.z.mul(0.05)).sin().mul(0.12).mul(sN).mul(positionLocal.y);
    mat.positionNode = base.add(right.mul(positionLocal.x.mul(W).add(sway))).add(vec3(0, positionLocal.y.mul(H), 0));

    const fresh = varying(iA.w), bri = varying(iB.x);
    const cloudV = varying(cloudShadowT(base.xz));   // per card, not per pixel
    mat.colorNode = Fn(() => {
      const m0 = texture(mask, uv());
      const y = uv().y;
      const Ne = mix(savBase, lagBase, fresh), Fe = mix(savTip, lagTip, fresh).mul(0.78);
      const lo = mix(Ne, Fe, 0.35), mid = mix(Ne, Fe, 0.82);
      const band = mix(mix(lo, mid, smoothstep(0.24, 0.3, y)), Fe, smoothstep(0.8, 0.86, y).mul(0.5));
      const flat = band.mul(mix(0.86, 1.0, m0.g)).mul(mix(0.9, 1.05, bri));
      const sunny = float(1).sub(cloudV.mul(0.95));
      const outC = mix(flat.mul(shadeTone), flat, sunny).mul(TOON_TINT).toVar();
      outC.assign(UN(outC.mul(JM)));
      return vec4(mix(outC, vec3(0.75, 0.25, 0.95), lodShow.mul(0.8)), m0.r);
    })();
    const meshes = [], p = new THREE.Vector3();
    for (const { positions, shapes } of tiles.values()) {
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.translate(0, 0.5, 0);
      geo.setAttribute('cardPosition', new THREE.InstancedBufferAttribute(new Float32Array(positions), 4));
      geo.setAttribute('cardShape', new THREE.InstancedBufferAttribute(new Float32Array(shapes), 2));
      const bounds = new THREE.Box3();
      for (let i = 0; i < positions.length; i += 4) bounds.expandByPoint(p.fromArray(positions, i));
      geo.boundingSphere = bounds.expandByScalar(16).getBoundingSphere(new THREE.Sphere());
      const tileMesh = new THREE.Mesh(geo, mat);
      tileMesh.name = 'grass-cards';
      tileMesh.count = shapes.length / 2;
      scene.add(tileMesh);
      meshes.push(tileMesh);
    }
    const frame = new THREE.Frustum(), vp = new THREE.Matrix4();
    return {
      count: meshes.reduce((sum, tile) => sum + tile.count, 0),
      drawn: 0,
      update(camera, on) {
        this.drawn = 0;
        const start = cN.value * 0.35;
        if (on) frame.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
        for (const tile of meshes) {
          const bounds = tile.geometry.boundingSphere;
          tile.visible = on && bounds.center.distanceTo(camera.position) + bounds.radius > start && frame.intersectsSphere(bounds);
          if (tile.visible) this.drawn += tile.count;
        }
      },
    };
  })();

  const prevPos = new THREE.Vector3();
  let hasPrev = false;
  let windT = 0, lastSec = null;
  let dirty = true, wasShown = false;
  const lastAnchor = new THREE.Vector3(), lastRotation = new THREE.Quaternion();
  const turnLimit = Math.cos(0.8 * Math.PI / 180);
  let lastFov = 0, lastAspect = 0;

  // ---- grass editor: every control the Settings > Grass editor panel shows ----
  const col = (u) => ({ get: () => '#' + u.value.getHexString(), set: (v) => u.value.set(v) });
  const P = { scale: 1, height: 1, width: 1, windSpeed: 1, bright: 1, shadow: 1 };
  const sizes = () => { fN.value = 0.9 * P.scale * P.height; pN.value = 0.12 * P.scale * P.width; };
  const num = (key, label, min, max, step, u) => ({ key, label, min, max, step, type: 'range',
    get: () => (u ? u.value : P[key]), set: (v) => { if (u) u.value = v; else P[key] = v; } });
  const controls = [
    { ...num('scale', 'Scale', 0.3, 3, 0.05), set: (v) => { P.scale = v; sizes(); } },
    { ...num('height', 'Height', 0.3, 3, 0.05), set: (v) => { P.height = v; sizes(); } },
    { ...num('width', 'Blade width', 0.3, 3, 0.05), set: (v) => { P.width = v; sizes(); } },
    num('density', 'Density', 0.1, 2, 0.05, o),
    num('heightVar', 'Height variety', 0, 1, 0.02, hN),
    num('distance', 'Reach (m)', 40, 200, 5, cN),
    num('clumpSize', 'Clump size', 0.3, 5, 0.1, vN),
    num('clumpHeight', 'Clump height', 1, 3, 0.05, yN),
    num('clumpPull', 'Clump tightness', 0, 1, 0.02, xN),
    num('splits', 'Split blades', 0, 1, 0.05, _N),
    num('wind', 'Wind strength', 0, 4, 0.05, sN),
    num('windSpeed', 'Wind speed', 0, 4, 0.05),
    num('dry', 'Dry patches', 0, 1, 0.05, CN),
    num('cardH', 'Far card height', 0, 3, 0.05, cardH),
    { ...num('lodShow', 'Show detail levels', 0, 1, 1, lodShow), temp: true },
    num('carFlat', 'Flatten under car', 0, 1, 0.05, carFlat),
    num('carPush', 'Push-away width', 0.1, 2, 0.05, carPush),
    num('carView', 'Clear view of car', 0, 1, 1, carView),
    num('carWake', 'Car wake', 0, 1, 0.05, carWake),
    { ...num('bright', 'Brightness', 0.5, 1.6, 0.02), set: (v) => { P.bright = v; TOON_TINT.value.copy(TOON_BASE).multiplyScalar(v); } },
    { ...num('shadow', 'Shadow depth', 0, 2, 0.05), set: (v) => { P.shadow = v; shadeTone.value.set(1 - 0.46 * v, 1 - 0.39 * v, 1 - 0.17 * v).max(new THREE.Vector3(0.05, 0.05, 0.05)); } },
    { key: 'savFoot', label: 'Savanna foot', type: 'color', ...col(savBase) },
    { key: 'savTip', label: 'Savanna tip', type: 'color', ...col(savTip) },
    { key: 'lagFoot', label: 'Lagoon foot', type: 'color', ...col(lagBase) },
    { key: 'lagTip', label: 'Lagoon tip', type: 'color', ...col(lagTip) },
  ];
  const GROUP = {'scale': 'Size', 'height': 'Size', 'width': 'Size', 'heightVar': 'Size', 'cardH': 'Size', 'density': 'Spread', 'distance': 'Spread', 'clumpSize': 'Spread', 'clumpHeight': 'Spread', 'clumpPull': 'Spread', 'splits': 'Spread', 'wind': 'Motion', 'windSpeed': 'Motion', 'lodShow': 'Spread', 'carFlat': 'Motion', 'carPush': 'Motion', 'carView': 'Motion','carWake': 'Motion','dry': 'Colour', 'bright': 'Colour', 'shadow': 'Colour', 'savFoot': 'Colour', 'savTip': 'Colour', 'lagFoot': 'Colour', 'lagTip': 'Colour'};   // editor tab of each control
  for (const k of controls) { k.group = GROUP[k.key]; const set0 = k.set; k.set = (v) => { set0(v); dirty = true; }; }
  const defaults = Object.fromEntries(controls.map((k) => [k.key, k.get()]));

  return {
    controls, defaults, cardCount: cards.count,
    // how many blades each detail level is drawing right now (read back from the graphics card)
    async stats() {
      const n = new Uint32Array(await renderer.getArrayBufferAsync(m.value));
      return { fullBlades: Math.min(n[0], NEAR_CAP), simpleBlades: Math.min(n[1], FAR_CAP), fullAsked: n[0], simpleAsked: n[1], fullMax: NEAR_CAP, simpleMax: FAR_CAP,
        shadowBlades: Math.min(n[2], SHADOW_CAP), cards: cards.drawn, totalCards: cards.count, placementThreads,
        triangles: Math.min(n[0], NEAR_CAP) * 10 + Math.min(n[1], FAR_CAP) + cards.drawn * 2 };
    },
    update(camera, on, seconds, { mode = 'walk', aboveGround = 0, car = null, shadows = false } = {}) {
      if (car) {
        carP.value.set(car.x, car.y, car.z); carD.value.set(Math.sin(car.h), Math.cos(car.h));
        if (car.size) carS.value.set(car.size.x * 0.5, car.size.z * 0.5);
      } else carP.value.set(1e6, 1e6, 1e6);
      camera.updateMatrixWorld();
      cards.update(camera, on && cardH.value > 0);
      mesh.visible = meshFar.visible = on && aboveGround < 230;
      shadowMesh.visible = mesh.visible && shadows && !!car;
      const wantShadow = Number(shadowMesh.visible);
      if (shadowOn.value !== wantShadow) { shadowOn.value = wantShadow; dirty = true; }
      if (!mesh.visible) { wasShown = false; return; }
      if (shadowMesh.visible && Math.hypot(car.x - lastShadowCar.x, car.z - lastShadowCar.y) > 1.2) dirty = true;
      if (!wasShown) { dirty = true; wasShown = true; }

      if (lastSec !== null) windT += Math.min(0.1, Math.max(0, seconds - lastSec)) * P.windSpeed;
      lastSec = seconds;
      oN.value = windT;
      if (mode === 'walk') {
        const fx = car ? car.x : camera.position.x, fz = car ? car.z : camera.position.z, fy = car ? car.y : camera.position.y - 1.75;
        TN.value.set(fx, fy, fz);
        if (hasPrev) {
          const dx = fx - prevPos.x, dz = fz - prevPos.z;
          const dist = Math.hypot(dx, dz);
          EN.value = Math.min(1, dist * 12) * (car ? carWake.value : 1);
          if (dist > 1e-4) { ON.value = dx / dist; kN.value = dz / dist; }
        }
        prevPos.set(fx, fy, fz);
        hasPrev = true;
      } else {
        EN.value = 0;
        TN.value.set(1e6, 1e6, 1e6);
        hasPrev = false;
      }

      pxK.value = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, renderer.domElement.height) * 1.2;
      // The culling margins allow small camera changes without running placement for every frame.
      const moved = camera.position.distanceToSquared(lastAnchor) > 0.8 ** 2;
      const turned = Math.abs(camera.quaternion.dot(lastRotation)) < turnLimit;
      const lensChanged = Math.abs(camera.fov - lastFov) > 0.8 || camera.aspect !== lastAspect;
      if (!dirty && !moved && !turned && !lensChanged) return;
      dirty = false;
      if (shadowMesh.visible) lastShadowCar.set(car.x, car.z);
      lastAnchor.copy(camera.position);
      lastRotation.copy(camera.quaternion);
      lastFov = camera.fov; lastAspect = camera.aspect;
      l.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      for (const R of RINGS) { R.gx.value = Math.round(camera.position.x / R.sp); R.gz.value = Math.round(camera.position.z / R.sp); }
      s.value.set(camera.position.x, camera.position.z);
      c.value = camera.position.y;

      renderer.compute(computeReset);
      placementThreads = 0;
      for (let i = 0; i < RINGS.length; i++) {
        if (RINGS[i].inner >= cN.value * 0.88) break;
        placementThreads += RINGS[i].T ** 2;
        renderer.compute(computePlaces[i]);
      }
      renderer.compute(computeFinalize);
    },
  };
}
