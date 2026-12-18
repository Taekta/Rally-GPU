// Cars for the rally mode, ported from Driftline Rally (game/main.js, 2026-12): the same four spring-damper wheels,
// two-axle tyre model with weight transfer, Arcade option, jump lift cap and CPU drivers. Damage, crumple and fire are
// not ported. What is new here is the ground: every wheel asks the coast what it stands on (surfaceJ), and grip,
// rolling drag, bumps, dust colour and how deep its marks go come from that.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, heightJ, landJ, driveY, onDeck, SDg, sampleGroundGrid, STAGE as ROAD } from '../world/coast.js';
// the track the cars are on: the rally stage, or the Safari bush track (rally.js picks one when a ride starts)
let STAGE = ROAD;
export function useTrack(t) { STAGE = t || ROAD; }
import { HW } from '../world/stage.js';
import { noiseJ, ss } from '../noise.js';
import { K } from '../world/look.js';

const carEnvStrength = () => K(0.90, 0.90, 0.45);

export function refreshCarLight(car) {
  car.g.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (material.envMap) material.envMapIntensity = carEnvStrength();
    }
  });
}

// ---- tuning (Driftline values; GRIP is the Savanna biome's 7.2 x MU_K 2) ----
export const VMAX = 52, ACC = 19.5;
export const GRAV = 26;
const JUMP_VY = 9.5, BRK = 30, KS = 43, DS = 3.4, IP = 1.7, IR = 0.75, REST = 0.34, TRAVEL = 0.3, LF = REST + GRAV / (4 * KS);
const WB_A = 1.4, WB_B = 1.4, WB_L = WB_A + WB_B, IZ = 1.7, HCG = 0.45, HCG_B = 0.7, WT_MAX = 0.25, WT_MAX_B = 0.3;
const PLAYER_GRIP = 1.25, HCG_P = 0.25, GRIP = 7.2 * 2;
const STEER_FADE = 30, STEER_RATE = 10;
const ARC_TURN = 2, ARC_FADE = 25, ARC_YAW = 16, ARC_GRIP = 9, ARC_IN = 7, ARC_OUT = 24;
const AI_LAT = 0.62, AI_BRK = 0.5, AI_CS = 2.5, AI_YD = 0.3;
export const EDGE = HALF - 14;
const tyre = (a) => Math.sin(1.6 * Math.atan(10.7 * a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrapA = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

// ---- what the ground is made of ----
// grip: share of full tyre grip; drag: rolling resistance (1/s); bump: height of small bumps (m); rut: how deep marks go;
// dust: colour of what the wheels throw up (null = none, water = spray)
export const SURF = {
  wood: { name: 'Timber', grip: 0.97, drag: 0.014, bump: 0, rut: 0, dust: null },
  gravel: { name: 'Gravel', grip: 1.0, drag: 0.02, bump: 0.02, rut: 0.55, dust: '#bd8b62' },
  packed: { name: 'Packed sand', grip: 0.92, drag: 0.05, bump: 0.01, rut: 0.7, dust: '#e2c99c' },
  sand: { name: 'Soft sand', grip: 0.74, drag: 0.55, bump: 0.03, rut: 1.0, dust: '#ead6ad' },
  wet: { name: 'Wet sand', grip: 0.96, drag: 0.06, bump: 0.0, rut: 0.85, dust: null },
  grass: { name: 'Grass', grip: 0.8, drag: 0.24, bump: 0.07, rut: 0.8, dust: '#c9a56b' },
  pan: { name: 'Salt pan', grip: 0.88, drag: 0.0, bump: 0.0, rut: 0.5, dust: '#f3efe4' },
  rock: { name: 'Rock', grip: 1.05, drag: 0.1, bump: 0.1, rut: 0.0, dust: '#b49c84' },
  mud: { name: 'Mud', grip: 0.58, drag: 0.6, bump: 0.03, rut: 1.0, dust: '#6e5a40' },
  water: { name: 'Water', grip: 0.55, drag: 2.0, bump: 0.0, rut: 0.0, dust: 'water' },
};
for (const k in SURF) { SURF[k].key = k; if (SURF[k].dust && SURF[k].dust !== 'water') SURF[k].col = new THREE.Color(SURF[k].dust); }
export function surfaceJ(x, z) {
  if (onDeck(x, z)) return SURF.wood;
  const h = heightJ(x, z);
  if (h < -0.28) return SURF.water;
  const o = landJ(x, z), lat = o.lat, wadi = o.wadi, pan = o.pan, rock = o.rock, fresh = o.fresh;
  const sandy = Math.max(1 - ss(2.4, 4.4, h), wadi);
  const wetLine = x > -HALF && x < HALF && z > -HALF && z < HALF ? sampleGroundGrid(SDg, x, z) : -100;   // metres to the sea (negative on land)
  if (lat < HW + 0.6) return pan > 0.5 ? SURF.pan : wetLine > -9 ? SURF.wet : sandy > 0.5 ? SURF.packed : SURF.gravel;
  if (pan > 0.5) return SURF.pan;
  if (rock > 0.3) return SURF.rock;
  if (fresh > 0.45 && h < 2.5) return SURF.mud;
  if (wetLine > -7) return SURF.wet;
  if (sandy > 0.5) return SURF.sand;
  return SURF.grass;
}
// the ground a wheel rolls on: the land plus small bumps for the surface
export const groundAt = (x, z, s) => driveY(x, z) + (s && s.bump ? (noiseJ(x / 1.4, z / 1.4) - 0.5) * s.bump * 2 + (noiseJ(x / 0.45 + 7, z / 0.45) - 0.5) * s.bump : 0);

// ---- models ----
const loader = new GLTFLoader();
const tplCache = new Map();
let envTex = null;
function carEnv() {   // a small sky / sand picture for reflections on the paint
  if (envTex) return envTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  // Slate sky above an ivory horizon, with ochre reflected from the ground.
  gr.addColorStop(0, '#56738f');
  gr.addColorStop(0.42, '#a4b2b6');
  gr.addColorStop(0.5, '#e7ceb1');
  gr.addColorStop(0.56, '#ad845d');
  gr.addColorStop(1, '#634631');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  envTex = new THREE.CanvasTexture(cv); envTex.mapping = THREE.EquirectangularReflectionMapping; envTex.colorSpace = THREE.SRGBColorSpace;
  return envTex;
}
// A single glTF body or wheel can be split into dozens of primitives with
// identical materials. Join only static, opaque siblings in the same local
// frame, before the template is cloned. Each wheel keeps its own pivot.
function batchCarParts(parent) {
  const groups = new Map(), identity = new THREE.Matrix4();
  for (const mesh of parent.children) {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.children.length || mesh.morphTargetInfluences ||
        Array.isArray(mesh.material) || mesh.material.transparent) continue;
    mesh.updateMatrix();
    if (!mesh.matrix.equals(identity)) continue;
    const g = mesh.geometry;
    const layout = Object.keys(g.attributes).sort().map(key => {
      const a = g.attributes[key];
      return [key, a.itemSize, a.array.constructor.name, a.normalized].join(':');
    });
    const key = [mesh.material.uuid, !!g.index, ...layout].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  }
  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const joined = mergeGeometries(parts.map(m => m.geometry));
    if (!joined) continue;
    parts[0].geometry = joined;
    parent.remove(...parts.slice(1));
  }
}

export async function loadTemplate(file, who = '') {   // who: the driver in Bluey Mode
  const key = file + who;
  if (tplCache.has(key)) return tplCache.get(key);
  if (file.endsWith('/bluey/')) {   // the orange 4x4 with Bluey and Bingo: three files and its own set-up (bluey-car.js)
    const p = import('./bluey-car.js').then((m) => m.loadBlueyCar(file, who));
    tplCache.set(key, p);
    return p;
  }
  if (/\/(purple_coupe|black_pink_suv)\.glb$/.test(file)) {   // the two toy cars with their drivers (toy-cars.js)
    const p = import('./toy-cars.js').then((m) => m.loadToyCar(file, who));
    tplCache.set(key, p);
    return p;
  }
  const p = loader.loadAsync(file).then((gltf) => {
    const root = gltf.scene, body = root.getObjectByName('body');
    const ws = ['FL', 'FR', 'RL', 'RR'].map((k) => root.getObjectByName('wheel_' + k));
    if (!body || ws.some((w) => !w)) throw new Error('car model has no body / wheel_FL.. nodes: ' + file);
    for (const part of [body, ...ws]) batchCarParts(part);
    const wheels = ws.map((w) => { const p = w.position.clone(); w.position.set(0, 0, 0); return { node: w, lx: p.x, lz: p.z, R: p.y }; });
    return { body, wheels };
  });
  tplCache.set(file, p);
  return p;
}

export function makeCar(tpl, scene, { isAI = false, name = 'You', paint = null } = {}) {
  const g = new THREE.Group(), body = tpl.body.clone(true);
  const mcache = new Map();
  const conv = (mt) => {
    if (mcache.has(mt)) return mcache.get(mt);
    const c = mt.clone();
    if ('envMap' in c) { c.envMap = carEnv(); c.envMapIntensity = carEnvStrength(); }
    if (paint && /paint|body|carros|exterior|livery/i.test(mt.name || '') && c.color) c.color.set(paint);
    mcache.set(mt, c); return c;
  };
  body.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material); } });
  g.add(body);
  const wheels = tpl.wheels.map((w) => {
    const pivot = new THREE.Group(); pivot.position.set(w.lx, w.R, w.lz);
    const spin = w.node.clone(true);
    spin.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material); } });
    pivot.add(spin); g.add(pivot);
    return { pivot, spin, lx: w.lx, lz: w.lz, R: w.R, front: w.lz > 0, comp: 0, len: REST, contact: false, wx: 0, wz: 0, gy: 0, surf: SURF.gravel, has: false, sx: 0, sz: 0 };
  });
  scene.add(g); g.updateMatrixWorld(true);
  for (const w of wheels) { const wd = new THREE.Box3().setFromObject(w.spin).getSize(new THREE.Vector3()).x; w.tw = clamp(wd > 0.05 ? wd : w.R * 0.6, 0.16, 1.1); }
  const bodyBox = new THREE.Box3().setFromObject(body), size = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
  const car = {
    g, body, wheels, bodyBox, size, isAI, name,
    x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0, vy: 0, vf: 0, vl: 0, pitch: 0, roll: 0, pv: 0, rv: 0, steer: 0, del: 0, contacts: 4, r: 0, ax: 0, ay: 0,
    air: 0, boost: 0, boostLock: 0, slipR: false, inWater: false, grip: 1, drag: 0, surf: SURF.gravel, inp: { steer: 0, throttle: 0, brake: 0, hand: 0 },
    ti: 0, tdist: 0, lap: 0, prog: 0, half: 0, stuck: 0, hitCd: 0, skill: 1, lane: 0, arcade: false, lastHard: 0, landed: 0,
  };
  tpl.dress?.(car);   // riders and their little movements (bluey-car.js)
  return car;
}
export function removeCar(c, scene) { scene.remove(c.g); }

export function placeOnTrack(c, i, lat = 0) {
  const S = STAGE, N = S.N; i = ((i % N) + N) % N;
  c.x = S.px[i] + S.nx[i] * lat; c.z = S.pz[i] + S.nz[i] * lat; c.h = Math.atan2(S.tx[i], S.tz[i]);
  c.vx = c.vz = c.vy = c.vf = c.vl = 0; c.pitch = c.roll = c.pv = c.rv = 0; c.steer = c.r = c.ax = c.ay = 0;
  c.y = driveY(c.x, c.z) + 0.05; c.ti = i; c.tdist = Math.abs(lat); c.stuck = 0; c.air = 0;
  c.contacts = 4; c.settle = c.landed = c.liftOff = c.boost = c.boostLock = 0; c.flight = null;
  for (const w of c.wheels) { w.has = false; w.comp = 0; w.qx = w.qz = undefined; }
}

// ---- one physics step ----
export function stepCar(c, dt, stones) {
  const inp = c.inp; let sh = Math.sin(c.h), ch = Math.cos(c.h);
  let vf = c.vx * sh + c.vz * ch; const tr = c.contacts / 4;
  const inWater = heightJ(c.x, c.z) < -0.28; c.inWater = inWater;
  const mu = GRIP * c.grip;
  const arc = c.arcade;
  { const tgt = clamp(inp.steer, -1, 1), rate = !arc ? STEER_RATE : Math.abs(tgt) > Math.abs(c.steer) && tgt * c.steer >= 0 ? ARC_IN : ARC_OUT;
    c.steer += (tgt - c.steer) * Math.min(1, dt * rate); }
  let vl = c.vx * ch - c.vz * sh; const vf0 = vf;
  if (tr > 0) {
    const vmax = c.boost > 0 ? 65 : VMAX; let ax = 0;
    if (inp.throttle > 0) ax += inp.throttle * (c.boost > 0 ? ACC + 9 : ACC) * Math.max(0, 1 - vf / vmax) * (0.55 + 0.45 * Math.min(1, c.grip / 0.9));
    const braking = inp.brake > 0 && vf > 1;
    if (inp.brake > 0) ax -= braking ? BRK * inp.brake * (0.6 + 0.4 * c.grip) : 11 * Math.max(0, 1 + vf / 13);
    if (arc) {
      const sp = Math.abs(vf), turn = ARC_TURN * Math.min(1, sp / 5) / (1 + sp / ARC_FADE) * (0.6 + 0.4 * c.grip);
      c.del = c.steer * 0.52 / (1 + sp / STEER_FADE);
      c.r += (c.steer * turn * (vf < 0 ? -1 : 1) - c.r) * Math.min(1, dt * ARC_YAW);
      vf += ax * dt; vl -= vl * Math.min(1, dt * ARC_GRIP * c.grip * (inp.hand ? 0.15 : 1));
      c.ax += (ax - c.ax) * Math.min(1, dt * 8); c.ay += (vf * c.r - c.ay) * Math.min(1, dt * 8); c.slipR = Math.abs(vl) > 2.5;
    } else {
      const pl = !c.isAI, m = mu * tr * (pl ? PLAYER_GRIP : 1), wt = clamp(c.ax * (c.ax < 0 ? HCG_B : pl ? HCG_P : HCG) / (WB_L * 9.8), -WT_MAX_B, WT_MAX);
      const capF = m * (0.5 - wt), capR = m * (0.5 + wt) * (inp.hand ? 0.35 : 1);   // handbrake: the rear lets go
      const del = c.del = c.steer * 0.52 / (1 + Math.abs(vf) / STEER_FADE), cd = Math.cos(del), sd = Math.sin(del);
      const vlF = vl + c.r * WB_A, lonF = vf * cd + vlF * sd, latVF = vlF * cd - vf * sd;
      let fxF = ax * (braking ? 0.68 : 0.4), fxR = ax * (braking ? 0.32 : 0.6) - (inp.hand && vf > 1 ? 6 : 0);
      let fyF = -capF * tyre(Math.atan2(latVF, Math.max(Math.abs(lonF), 5))), fyR = -capR * tyre(Math.atan2(vl - c.r * WB_B, Math.max(Math.abs(vf), 5)));
      if (braking) { const sF = Math.min(1, capF / (Math.hypot(fxF, fyF) || 1)); fxF *= sF; fyF *= sF; }
      else { fyF = clamp(fyF, -capF, capF); const rem = Math.sqrt(Math.max(0, capF * capF - fyF * fyF)); fxF = clamp(fxF, -rem, rem); }
      const sR = Math.min(1, capR / (Math.hypot(fxR, fyR) || 1)); fxR *= sR; fyR *= sR;
      const axb = fxF * cd - fyF * sd + fxR, ayb = fxF * sd + fyF * cd + fyR;
      c.r += (WB_A * (fxF * sd + fyF * cd) - WB_B * fyR) / IZ * dt;
      c.vx += (sh * axb + ch * ayb) * dt; c.vz += (ch * axb - sh * ayb) * dt;
      c.ax += (axb - c.ax) * Math.min(1, dt * 8); c.ay += (ayb - c.ay) * Math.min(1, dt * 8); c.slipR = Math.abs(fyR) > 0.9 * capR;
      vf = c.vx * sh + c.vz * ch; vl = c.vx * ch - c.vz * sh;
    }
    vf -= vf * (0.04 + c.drag * tr) * dt;
    if (!inp.throttle && !inp.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 2 * dt);
    vf -= GRAV * Math.sin(c.pitch) * 0.2 * dt;
    if (inWater) vl -= vl * Math.min(1, 1.5 * dt);
    // Hold the guided car on a slope while its suspension continues to settle.
    if (c.cap === 0 && inp.hand) vf = vl = c.r = 0;
  } else { c.r -= c.r * Math.min(1, 0.5 * dt); c.ax *= 0.9; c.ay *= 0.9; }
  c.vx = sh * vf + ch * vl; c.vz = ch * vf - sh * vl; c.vf = vf; c.vl = vl;
  c.h += c.r * dt; sh = Math.sin(c.h); ch = Math.cos(c.h); const yaw = c.r;
  c.x = clamp(c.x + c.vx * dt, -EDGE, EDGE); c.z = clamp(c.z + c.vz * dt, -EDGE, EDGE);
  { const sp0 = Math.hypot(c.vx, c.vz);   // cliffs are walls: ground that rises 2.7 m within 2.6 m ahead stops the car
    if (sp0 > 0.5) { const ux = c.vx / sp0, uz = c.vz / sp0;
      if (heightJ(c.x + ux * 2.6, c.z + uz * 2.6) - c.y > 2.7 && c.y - heightJ(c.x, c.z) < 1) { c.x -= c.vx * dt; c.z -= c.vz * dt; c.vx *= -0.25; c.vz *= -0.25; c.vf *= -0.25; } } }
  // The open end of the timber launch is a retaining wall, not a step a
  // wheel can teleport up from the wrong side. Allow a car above it to land.
  if (onDeck(c.x, c.z) && driveY(c.x, c.z) - c.y > 0.85 && !onDeck(c.x - c.vx * dt, c.z - c.vz * dt)) {
    c.x -= c.vx * dt; c.z -= c.vz * dt;
    c.vx *= -0.16; c.vz *= -0.16; c.vf *= -0.16;
  }
  // suspension: four independent spring-dampers, each on its own surface
  const aL = (vf - vf0) / dt, aC = vf * yaw, sp = Math.sin(c.pitch), sr = Math.sin(c.roll);
  let F = 0, Tp = 0, Tr = 0, n = 0, minG = 1e9, grip = 0, drag = 0;
  const landing = c.air > 0.18 || c.settle > 0;
  for (const w of c.wheels) {
    const wx = c.x + sh * w.lz + ch * w.lx, wz = c.z + ch * w.lz - sh * w.lx;
    if (Math.abs(wx - w.qx) > 0.6 || Math.abs(wz - w.qz) > 0.6 || !w.qx) { w.surf = surfaceJ(wx, wz); w.qx = wx; w.qz = wz; }   // ask again every 60 cm
    const under = onDeck(wx, wz) && !onDeck(c.x, c.z) && driveY(wx, wz) > c.y + 0.85;
    const g = under ? heightJ(wx, wz) : groundAt(wx, wz, w.surf) + stoneRise(stones, wx, wz);
    if (g < minG) minG = g;
    const len = c.y + w.R + REST + w.lz * sp + w.lx * sr - (g + w.R), comp = LF - len; let f = 0;
    if (comp > 0) {
      // A fast compression opens the second damper circuit. Keep some rebound
      // damping after touchdown so the bump stop cannot launch a second jump.
      const rate = (comp - w.comp) / dt;
      const damper = landing ? DS + (rate > 0 ? 4.6 : 1.5) : DS;
      f = Math.max(0, KS * comp + damper * rate + KS * 9 * Math.max(0, comp - TRAVEL));
      n++; w.contact = true;
    } else w.contact = false;
    w.comp = Math.max(comp, 0); w.len = clamp(len, LF - TRAVEL - 0.06, LF); w.wx = wx; w.wz = wz; w.gy = g;
    F += f; Tp += f * w.lz; Tr += f * w.lx; grip += w.surf.grip; drag += w.surf.drag;
  }
  c.grip = grip / 4; c.drag = drag / 4; c.surf = c.wheels[2].surf;
  const vy0 = c.vy;
  c.vy += (F - GRAV) * dt;
  if (c.vy > JUMP_VY && c.vy > vy0) c.vy = Math.max(vy0, JUMP_VY);
  c.y += c.vy * dt;
  c.pv += ((Tp + aL * 0.8 * tr * (c.leanP ?? 1)) / IP - c.pv * 3.2) * dt; c.rv += ((Tr + aC * 0.26 * tr * (c.leanR ?? 1)) / IR - c.rv * 3.2) * dt;
  // A sharp lip can briefly load only the back axle. Limit that impulse
  // and let the nose settle toward the flight path while all tyres are free.
  if (!n && Math.abs(vf) > 12 && STAGE === ROAD) {
    const attitude = clamp(Math.atan2(c.vy, Math.abs(vf)) * 0.38, -0.14, 0.2);
    c.pv = clamp(c.pv, -0.58, 0.58);
    c.pv += ((attitude - c.pitch) * 15 - c.pv * 3.4) * dt;
  }
  c.pitch = clamp(c.pitch + c.pv * dt, -0.75, 0.75); c.roll = clamp(c.roll + c.rv * dt, -0.75, 0.75);
  if (c.y < minG - 0.25) { c.y = minG - 0.25; if (c.vy < 0) c.vy = 0; }
  if (!n && c.contacts) { c.airX = c.x; c.airZ = c.z; }
  c.settle = Math.max(0, (c.settle || 0) - dt);
  if (n && c.air > 0.18) {
    c.settle = 0.28;
    if (c.air > 0.25 && vy0 < -2.5) {
      c.landed = -vy0;
      // The rear tyre sample can still be over a different surface when the
      // front lands. Use the loaded tyre and the opposite axle's clearance.
      const first = c.wheels.reduce((a, b) => a.comp > b.comp ? a : b);
      let gap = Infinity;
      for (const w of c.wheels) if (w.front !== first.front) {
        gap = Math.min(gap, c.y - c.vy * dt + REST + w.lz * sp + w.lx * sr - w.gy - LF);
      }
      c.flight = { seconds: c.air, distance: Math.hypot(c.x - c.airX, c.z - c.airZ),
        surface: first.surf.key, axleDelay: clamp(gap / -vy0, 0, 0.078) };
    }
  }
  if (n === 0 && c.contacts > 0 && c.vy > 2.5) c.liftOff = c.vy;
  if (n === 0) c.air += dt; else c.air = 0;
  c.contacts = n; if (c.hitCd > 0) c.hitCd -= dt;
}

// Same spatial lookup for hard obstacles and the low stones under each wheel.
const HASH = 6;
const cellKey = (x, z) => (Math.floor(x / HASH) + 2048) * 4096 + Math.floor(z / HASH) + 2048;

// The spring follows a rounded bump. Overlapping stones never stack or
// apply a backwards collision impulse, even on a direct hit at low speed.
function stoneRise(stones, x, z) {
  const near = stones?.get(cellKey(x, z));
  if (!near) return 0;
  let rise = 0;
  for (const o of near) {
    const reach = o.r + 0.32;
    const t = 1 - ((x - o.x) ** 2 + (z - o.z) ** 2) / (reach * reach);
    if (t > 0) rise = Math.max(rise, Math.min(0.13, o.top) * t * t);
  }
  return rise;
}
export function solidGrid(solids) {
  const m = new Map();
  for (const o of solids) {
    const r = Math.ceil(o.r / HASH);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      const k = cellKey(o.x, o.z) + a * 4096 + b;
      if (!m.has(k)) m.set(k, []); m.get(k).push(o);
    }
  }
  return m;
}
export function collideCar(c, grid, onHit) {
  const sh = Math.sin(c.h), ch = Math.cos(c.h);
  for (const off of [1.3, -1.3]) {
    const qx = c.x + sh * off, qz = c.z + ch * off, r = 1.05;
    const list = grid.get(cellKey(qx, qz));
    if (!list) continue;
    for (const o of list) {
      if (c.y > heightJ(o.x, o.z) + o.top + 0.3) continue;   // cleared the obstacle
      const dx = qx - o.x, dz = qz - o.z, dd = Math.hypot(dx, dz), R = r + o.r;
      if (dd >= R || dd < 1e-4) continue;
      const nx = dx / dd, nz = dz / dd, vn = c.vx * nx + c.vz * nz, ap = -vn;
      c.x += nx * (R - dd); c.z += nz * (R - dd);
      if (vn < 0) {
        const bn = ap > 12 ? 1.05 : 1.35;
        c.vx -= bn * vn * nx; c.vz -= bn * vn * nz; c.vx *= 0.72; c.vz *= 0.72;
        c.h += (off > 0 ? 1 : -1) * (nx * ch - nz * sh) * clamp(ap * 0.012, 0, 0.25);
        if (c.hitCd <= 0 && ap > 3) { c.hitCd = 0.3; onHit && onHit(c, ap, o); }
      }
    }
  }
}
export function collideCars(cars, onHit) {
  for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) {
    const A = cars[a], B = cars[b]; if (Math.hypot(A.x - B.x, A.z - B.z) > 6 || Math.abs(A.y - B.y) > 2) continue;
    for (const oa of [1.3, -1.3]) for (const ob of [1.3, -1.3]) {
      const ax = A.x + Math.sin(A.h) * oa, az = A.z + Math.cos(A.h) * oa, bx = B.x + Math.sin(B.h) * ob, bz = B.z + Math.cos(B.h) * ob;
      const dx = ax - bx, dz = az - bz, dd = Math.hypot(dx, dz); if (dd >= 2.05 || dd < 1e-4) continue;
      const nx = dx / dd, nz = dz / dd, pen = (2.05 - dd) / 2; A.x += nx * pen; A.z += nz * pen; B.x -= nx * pen; B.z -= nz * pen;
      const rv = (A.vx - B.vx) * nx + (A.vz - B.vz) * nz;
      if (rv < 0) {
        const j = -rv * 0.75; A.vx += nx * j; A.vz += nz * j; B.vx -= nx * j; B.vz -= nz * j;
        A.h += (oa > 0 ? 1 : -1) * (nx * Math.cos(A.h) - nz * Math.sin(A.h)) * clamp(-rv * 0.01, 0, 0.15);
        B.h -= (ob > 0 ? 1 : -1) * (nx * Math.cos(B.h) - nz * Math.sin(B.h)) * clamp(-rv * 0.01, 0, 0.15);
        onHit && onHit(A, -rv);
      }
    }
  }
}

// ---- where a car is on the stage; laps need both checkpoints (a third and two thirds round) ----
export function updateProgress(c) {
  const S = STAGE, N = S.N;
  let best = 1e9, bi = c.ti;
  for (let k = -10; k <= 16; k++) { const i = (c.ti + k + N) % N, d = (c.x - S.px[i]) ** 2 + (c.z - S.pz[i]) ** 2; if (d < best) { best = d; bi = i; } }
  if (best > 900) {   // lost the road (cut across, or placed somewhere new): search everywhere
    for (let i = 0; i < N; i += 2) { const d = (c.x - S.px[i]) ** 2 + (c.z - S.pz[i]) ** 2; if (d < best) { best = d; bi = i; } }
  }
  const old = c.ti; c.ti = bi; c.far = Math.sqrt(best);
  c.tdist = Math.abs((c.x - S.px[bi]) * S.nx[bi] + (c.z - S.pz[bi]) * S.nz[bi]);
  if (bi > N / 3 && bi < N / 2) c.half |= 1;
  if (bi > (2 * N) / 3 && bi < (5 * N) / 6) c.half |= 2;
  let crossed = false;
  if (old > N - 40 && bi < 40) { if (c.half === 3) { c.lap++; crossed = true; } c.half = 0; }
  else if (old < 40 && bi > N - 40) c.half = 0;
  c.prog = c.lap * N + bi;
  return crossed;
}

export function aiDrive(c) {
  const S = STAGE, N = S.N, v = Math.hypot(c.vx, c.vz), la = Math.round(3 + v * 0.14), j = (c.ti + la) % N;
  const lane = c.lane * (1 - Math.min(1, Math.abs(S.kc[j]) * 30));
  const want = Math.atan2(S.px[j] + S.nx[j] * lane - c.x, S.pz[j] + S.nz[j] * lane - c.z), dA = wrapA(want - c.h);
  const mu = GRIP * Math.min(1, c.grip);
  let vt = VMAX * c.skill, dist = 0; const aLat = mu * AI_LAT * c.skill, brk = mu * AI_BRK;
  const look = Math.max(30, Math.ceil((v * v / (2 * brk) + 25) / S.ds));
  for (let s = 1; s <= look; s++) {
    dist += S.ds; const i = (c.ti + s) % N, k = Math.abs(S.kc[i]);
    for (const jp of S.jumps) if (i === jp.i) { const al = Math.sqrt(jp.speed ** 2 + 2 * brk * dist); if (al < vt) vt = al; }   // allow more speed where the run-out is long
    if (k < 1e-4) continue;
    const vc = Math.sqrt(aLat / k), al = Math.sqrt(vc * vc + 2 * brk * dist); if (al < vt) vt = al;
  }
  if (c.tdist > HW) vt = Math.min(vt, 18);
  if (c.cap != null) vt = Math.min(vt, c.cap);   // Safari: a slow tour speed, 0 = stand still
  const beta = Math.atan2(c.vl, Math.max(Math.abs(c.vf), 5));
  c.inp.steer = clamp(dA * 2.6 + beta * AI_CS - c.r * AI_YD, -1, 1);
  c.inp.throttle = c.vf < vt ? 1 : 0;
  c.inp.brake = c.vf > vt + 2.5 ? 1 - 0.6 * Math.min(1, Math.abs(c.inp.steer)) : 0;
  c.inp.hand = 0;
  if (c.cap != null) {   // a gentle foot instead of flat out / nothing, so the slow tour does not surge
    c.inp.throttle = clamp((vt - c.vf) * 0.45, 0, 0.7);
    c.inp.brake = clamp((c.vf - vt - 0.4) * 0.5, 0, 1);
    // Below 1 m/s the driver's brake selects reverse. Park instead at a Safari stop.
    if (c.cap === 0 && Math.abs(c.vf) <= 1) {
      c.inp.throttle = c.inp.brake = 0;
      c.inp.hand = 1;
      return;
    }
  }
  if (Math.abs(dA) > 1.9 && c.vf < 3) { c.inp.throttle = 0; c.inp.brake = 1; c.inp.steer = -Math.sign(dA); }
}

export function syncCar(c, dt, droop = 0) {
  c.g.position.set(c.x, c.y, c.z);
  c.g.rotation.set(-c.pitch, c.h, c.roll, 'YXZ');
  for (const w of c.wheels) {
    w.pivot.position.y = w.R + REST - w.len - droop;
    if (w.front) w.pivot.rotation.y = c.del;
    w.spin.rotation.x += c.vf / w.R * dt;
  }
  c.tick?.(c, dt);
}
