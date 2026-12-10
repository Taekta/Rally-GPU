// Animals from Gemini Terrain (owner 2026-12-09: "bring in the animals from Gemini terrain Savanah").
// Models, sizes, strides, speeds and clips come from Gemini Terrain (animal-model.js is copied word for word).
// New here: a simple herd life (stand, graze, walk to a nearby spot), placement on this coast, and toon shading
// like the trees (flat colour in sun, one hard blue-leaning shadow tone). Gemini Terrain's painted WebGL shader,
// wildlife scenes, animal shadow picture and grass bending are not brought over.
import * as THREE from 'three/webgpu';
import { Fn, cameraPosition, dot, float, fwidth, length, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, step, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KINDS, measureAnimal, cloneAnimal, walkRate } from './animal-model.js';
import { heightJ, landJ, slopeJ, sunTint } from './coast.js';

const DIR = './models/animals/';
const RUN_CLIP = { zebra: 'Run', elephant_b: 'TRS|run', giraffe_motions: 'loopRun', rhino_rebuilt: 'running' };
// Coat colours from Gemini Terrain's savanna-animal-paint.js (one = one colour times the texture's light and dark,
// two = dark / light picked from the texture by brightness at 'split'; none = the texture's own colours).
const COAT = {
  elephant_b: { one: '#a28c7c' }, rhino_rebuilt: { one: '#a28c7c' },
  giraffe_motions: { two: ['#cc5f18', '#f2c57c'], split: 0.58 },
  zebra: { two: ['#1c1815', '#f2e6d2'], split: 0.40 },
  // palette = four colours picked by the texture's brightness; tint = one flat colour (the flamingo has no texture)
  gazelle: { palette: ['#2b1e16', '#a8683a', '#cf9060', '#f2e2cc'] },
  ostrich: { palette: ['#141313', '#2e2b2a', '#5a504a', '#a8988f'] },
  flamingo_b: { tint: '#fa6f9c' },
};
// What lives here: kind, herds, animals per herd [min, max], where (plain or lagoon), calves (kind, chance per adult)
const PLAN = [
  { kind: 'zebra', herds: 3, n: [5, 8] },
  { kind: 'gazelle', herds: 3, n: [4, 7] },
  { kind: 'elephant_b', herds: 2, n: [3, 4], calf: ['elephant_calf', 0.4] },
  { kind: 'giraffe_motions', herds: 3, n: [2, 3], calf: ['giraffe_calf', 0.3] },
  { kind: 'rhino_rebuilt', herds: 2, n: [1, 2] },
  { kind: 'ostrich', herds: 2, n: [2, 3] },
  { kind: 'flamingo', herds: 1, n: [10, 14], where: 'lagoon' },
];
const SEE_R = 380, MOVE_R = 220;   // hidden past SEE_R; past MOVE_R they stand still (no clip updates)

const toonShade = (c) => {
  const shaded = c.mul(vec3(...new THREE.Color('#9ba8d8').toArray()));
  return max(vec3(0), mix(vec3(dot(shaded, vec3(0.2126, 0.7152, 0.0722))), shaded, 1.15));
};

function toonMaterial(src, coat, sun) {
  const m = new THREE.MeshBasicNodeMaterial();
  const map = src.map || null;
  const srcCol = new THREE.Color().copy(src.color || new THREE.Color(1, 1, 1));
  m.colorNode = Fn(() => {
    const tex = map ? texture(map, uv()).rgb : vec3(1, 1, 1);
    const lum = dot(tex, vec3(0.2126, 0.7152, 0.0722)).sqrt();   // about sRGB brightness
    let base;
    if (coat?.two) {
      const [d, l] = coat.two.map((h) => vec3(...new THREE.Color(h).toArray()));
      base = mix(d, l, step(coat.split, lum));
    } else if (coat?.palette) {
      const c = coat.palette.map((h) => vec3(...new THREE.Color(h).toArray()));
      base = mix(mix(mix(c[0], c[1], step(0.25, lum)), c[2], step(0.5, lum)), c[3], step(0.75, lum));
    } else if (coat?.tint) {
      base = vec3(...new THREE.Color(coat.tint).toArray());
    } else if (coat?.one) {
      base = vec3(...new THREE.Color(coat.one).toArray()).mul(lum.mul(0.5).add(0.7));
    } else {
      base = tex.mul(vec3(srcCol.r, srcCol.g, srcCol.b));
    }
    const lit = dot(normalWorld, vec3(...sun.toArray()));
    const edge = max(fwidth(lit).mul(0.5), 0.004);
    const sunSide = smoothstep(float(0.12).sub(edge), float(0.12).add(edge), lit);
    return mix(toonShade(base), base, sunSide).mul(sunTint(positionWorld.xz));
  })();
  if (src.transparent || src.alphaTest > 0) { m.alphaTest = Math.max(0.5, src.alphaTest || 0); m.map = map; }
  m.side = src.side;
  return m;
}

// a seeded 0..1 random
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

const plainOk = (x, z) => {
  if (Math.abs(x) > 470 || Math.abs(z) > 470) return false;
  const h = heightJ(x, z), l = landJ(x, z);
  return h > 3 && l.rock < 0.1 && slopeJ(x, z) < 0.25 && l.fresh < 0.5;
};
const lagoonOk = (x, z) => {
  const h = heightJ(x, z);
  return h > -0.45 && h < -0.02 && landJ(x, z).fresh > 0.5;   // wading, sea level is 0
};

export function createAnimals(scene, sunDir, { phone = false } = {}) {
  const loader = new GLTFLoader();
  const R = rng(97);
  const animals = [];
  const models = {};
  let ready = false;

  async function model(kind) {
    if (models[kind]) return models[kind];
    const asset = KINDS[kind].asset || kind;
    const gltf = await loader.loadAsync(DIR + asset + '.glb');
    const mats = new Map();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const swap = (mt) => { if (!mats.has(mt)) mats.set(mt, toonMaterial(mt, COAT[asset], sunDir)); return mats.get(mt); };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      o.castShadow = true; o.frustumCulled = false;
    });
    const measured = measureAnimal(gltf, kind);
    measured.clips.run = THREE.AnimationClip.findByName(gltf.animations, RUN_CLIP[asset]);
    return (models[kind] = measured);
  }

  function spot(ok, cx, cz, r, tries = 60) {
    for (let i = 0; i < tries; i++) {
      const x = cx + (R() - 0.5) * 2 * r, z = cz + (R() - 0.5) * 2 * r;
      if (ok(x, z)) return [x, z];
    }
    return null;
  }

  function add(kind, m, x, z, home, ok) {
    const { body, inner } = cloneAnimal(m);
    const mixer = new THREE.AnimationMixer(inner);
    const act = (c) => (c ? mixer.clipAction(c) : null);
    const a = {
      kind, m, body, mixer, home, ok, patch: ok === lagoonOk,
      walk: act(m.clips.walk), run: act(m.clips.run), idle: act(m.clips.idle || m.restClip), eat: act(m.clips.eat),
      state: 'stand', timer: 2 + R() * 10, target: null, yaw: R() * Math.PI * 2, cur: null,
      speed: KINDS[kind].speed, rate: walkRate(m, kind), calm: KINDS[kind].calm || 1,
    };
    a.id = animals.length; a.rad = Math.max(0.45, Math.min(2.2, m.height * 0.45)); a.acc = 0; a.calmT = 0;
    if (m.restClip && a.idle) a.idle.time = m.restTime;
    // Tiny loose parts (eyes, claws: each its own draw) are only drawn close up: flamingo 3 draws -> 1, ostrich 11 -> 2.
    a.small = [];
    body.traverse((o) => { if (o.isMesh && (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 < 700) a.small.push(o); });
    if (a.patch) flatShadows(a);
    body.position.set(x, heightJ(x, z), z);
    body.rotation.y = a.yaw;
    play(a, R() < 0.5 && a.eat ? a.eat : a.idle);
    if (a.cur) a.cur.time = R() * a.cur.getClip().duration;
    mixer.update(0);
    scene.add(body);
    animals.push(a);
  }

  function play(a, action) {
    if (!action || a.cur === action) return;
    action.reset().play();
    action.timeScale = action === a.walk ? a.rate : (a.m.restClip && action === a.idle ? 0 : a.calm);
    if (a.cur) a.cur.crossFadeTo(action, 0.3, false);
    a.cur = action;
  }

  (async () => {
    for (const p of PLAN) {
      const kinds = [p.kind, ...(p.calf ? [p.calf[0]] : [])];
      try { for (const k of kinds) await model(k); } catch (e) { console.warn('animal model failed', p.kind, e); continue; }
      const ok = p.where === 'lagoon' ? lagoonOk : plainOk;
      for (let h = 0; h < (phone ? Math.ceil(p.herds / 2) : p.herds); h++) {
        const c = p.where === 'lagoon' ? spot(ok, 8, 190, 70, 2000) : spot(ok, 0, 0, 450, 400);
        if (!c) continue;
        const n = p.n[0] + Math.floor(R() * (p.n[1] - p.n[0] + 1));
        const home = { x: c[0], z: c[1], r: p.where === 'lagoon' ? 14 : 28 };
        for (let i = 0; i < n; i++) {
          const s = spot(ok, c[0], c[1], home.r * 0.6, 200);
          if (!s) continue;
          add(p.kind, models[p.kind], s[0], s[1], home, ok);
          if (p.calf && R() < p.calf[1]) add(p.calf[0], models[p.calf[0]], s[0] + 2, s[1] + 2, home, ok);
        }
      }
    }
    ready = true;
  })();

  // Flat shadows for the lagoon birds. They stand in the water, and the water is painted, so it cannot show the real
  // shadows; on sand their legs are too thin for the shadow picture (one dot of it is about 14 cm). So each bird's own
  // moving shape is drawn a second time, laid flat on the water or sand along the sun's direction: its true outline.
  // A pixel is darkened once only, however many flattened triangles land on it: the first one also marks the pixel
  // (alpha 0), the others then do nothing, and one last screen-wide pass puts the alpha back to 1.
  const SHADOW_NEAR = 40, SHADOW_FAR = 55;   // metres from the camera: full strength up to NEAR, gone at FAR
  const sunFlat = Math.hypot(sunDir.x, sunDir.z), awayX = -sunDir.x / sunFlat, awayZ = -sunDir.z / sunFlat;
  const reach = sunFlat / Math.max(0.2, sunDir.y);   // metres of shadow on the ground per metre of height
  const toSun = vec3(sunDir.x, sunDir.y, sunDir.z);
  const planeN = uniform(new THREE.Vector3(0, 1, 0)).onObjectUpdate(({ object }) => object.userData.n);   // the ground under this bird
  const planeQ = uniform(new THREE.Vector3()).onObjectUpdate(({ object }) => object.userData.q);
  const flatMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
  flatMat.positionNode = Fn(() => {
    const wp = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
    const h = dot(planeN, wp.sub(planeQ));   // height over the ground; parts under water drop straight up to the surface
    const flat = wp.sub(toSun.mul(max(h, 0).div(max(dot(planeN, toSun), 0.2)))).sub(planeN.mul(min(h, 0)));
    // pulled a hand's width towards the eye: same place on screen, but small bumps in the ground cannot cut it off
    const lifted = flat.add(cameraPosition.sub(flat).normalize().mul(0.1));
    return modelWorldMatrixInverse.mul(vec4(lifted, 1)).xyz;
  })();
  flatMat.colorNode = vec3(0.18, 0.14, 0.04).mul(float(1).sub(smoothstep(SHADOW_NEAR, SHADOW_FAR, length(cameraPosition.sub(positionWorld)))));
  Object.assign(flatMat, { blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.DstAlphaFactor, blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor });
  const alphaBack = (() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
    mat.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
    mat.colorNode = vec3(0);
    Object.assign(mat, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'flat-shadow-alpha'; mesh.frustumCulled = false; mesh.renderOrder = 11; mesh.visible = false;
    scene.add(mesh);
    return mesh;
  })();
  function flatShadows(a) {
    const skinned = [];
    a.body.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
    a.n = new THREE.Vector3(0, 1, 0); a.q = new THREE.Vector3();
    a.flat = skinned.map((o) => {
      const sh = new THREE.SkinnedMesh(o.geometry, flatMat);
      sh.bindMode = o.bindMode; sh.bind(o.skeleton, o.bindMatrix);
      sh.position.copy(o.position); sh.quaternion.copy(o.quaternion); sh.scale.copy(o.scale);
      sh.name = 'flat-shadow'; sh.frustumCulled = false; sh.renderOrder = 10; sh.visible = false;
      sh.userData.n = a.n; sh.userData.q = a.q;
      o.parent.add(sh);
      return sh;
    });
  }
  const level = (x, z) => Math.max(heightJ(x, z), 0);   // the sand, or the water over it
  const pX = new THREE.Vector3(), pZ = new THREE.Vector3();
  // The ground plane for one bird's shadow: it goes through the feet and through the spot where the body's shadow
  // really lands (found by following the sun ray down to the sand or water), so both ends sit on the ground.
  function layShadow(a, d) {
    const show = d < SHADOW_FAR;
    for (const sh of a.flat) sh.visible = show;
    if (!show) return false;
    const p = a.body.position, g0 = level(p.x, p.z), bodyY = p.y + a.m.height * 0.6;
    let run = Math.max(0, bodyY - g0) * reach;   // metres along the ground to the body's shadow
    for (let i = 0; i < 6; i++) run += (Math.max(0, bodyY - level(p.x + awayX * run, p.z + awayZ * run)) * reach - run) * 0.6;
    run = Math.max(0.3, Math.min(8, run));
    const bx = p.x + awayX * run, bz = p.z + awayZ * run, mx = (p.x + bx) / 2, mz = (p.z + bz) / 2;
    pX.set(bx - p.x, level(bx, bz) - g0, bz - p.z);
    pZ.set(-awayZ, (level(mx - awayZ * 0.3, mz + awayX * 0.3) - level(mx + awayZ * 0.3, mz - awayX * 0.3)) / 0.6, awayX);
    a.n.crossVectors(pZ, pX).normalize();
    a.q.set(p.x, g0, p.z);
    return true;
  }

  // ---- keeping clear (owner 2026-12-10 "add collision avoidance for animals") ----
  // Animals run out of a car's way, and a moving animal never walks through another one.
  const RUN = 3.4, RUN_LEGS = 2.4;   // running = this many times the walking speed; the legs play at most this much faster
  const runSpeed = (a) => Math.max(3.5, Math.min(6.5, a.speed * RUN)) * (a.patch ? 0.5 : 1);   // m/s; wading birds are slower
  const wrap = (r) => { r = (r + Math.PI) % (Math.PI * 2); return (r < 0 ? r + Math.PI * 2 : r) - Math.PI; };
  const safeFleeSpot = (a, x, z, h) => h >= (a.patch ? -0.45 : 0.4)
    && Math.abs(x) <= 500 && Math.abs(z) <= 500 && slopeJ(x, z) <= 0.5;

  // Resolve contact against the car body, sweeping from the previous frame so a fast car cannot skip over an animal.
  function pushFromCar(a, c, dt) {
    const speed = Math.hypot(c.vx, c.vz);
    if (speed < 0.75 || !c.size) return null;
    const p = a.body.position, dx = p.x - c.x, dz = p.z - c.z;
    if (Math.abs(p.y - c.y) > 2 || Math.hypot(dx, dz) > c.size.z + a.rad + speed * dt) return null;
    const sn = Math.sin(c.h), cs = Math.cos(c.h);
    const halfW = c.size.x * 0.5, halfL = c.size.z * 0.5;
    const lateral = dx * cs - dz * sn, along = dx * sn + dz * cs;
    const lateralStep = (c.vx * cs - c.vz * sn) * dt, alongStep = (c.vx * sn + c.vz * cs) * dt;
    const edgeX = Math.max(-halfW, Math.min(halfW, lateral)), edgeZ = Math.max(-halfL, Math.min(halfL, along));
    const rewind = Math.max(0, Math.min(1, ((edgeX - lateral) * lateralStep + (edgeZ - along) * alongStep)
      / Math.max(1e-8, lateralStep ** 2 + alongStep ** 2)));
    const x = lateral + lateralStep * rewind, z = along + alongStep * rewind;
    const gapX = Math.max(0, Math.abs(x) - halfW), gapZ = Math.max(0, Math.abs(z) - halfL);
    if (gapX * gapX + gapZ * gapZ >= a.rad * a.rad) return null;
    const side = Math.sign(x) || (a.id % 2 ? 1 : -1);
    for (const dir of [side, -side]) {
      const push = (halfW + a.rad + 0.12) * dir - lateral;
      const nx = p.x + cs * push, nz = p.z - sn * push, h = heightJ(nx, nz);
      if (safeFleeSpot(a, nx, nz, h) && !animals.some(o => o !== a && Math.hypot(nx - o.body.position.x, nz - o.body.position.z) < a.rad + o.rad)) {
        p.set(nx, h, nz);
        return Math.atan2(cs * dir, -sn * dir);
      }
    }
    return null;
  }

  // The direction to run in to get clear of the nearest dangerous car, or null.
  function danger(a, cars, dt) {
    let best = null, bestD = 1e9;
    const p = a.body.position;
    for (const c of cars) {
      const pushed = pushFromCar(a, c, dt);
      if (pushed !== null) return pushed;
      const px = p.x - c.x, pz = p.z - c.z, dist = Math.hypot(px, pz);
      if (dist > 75 || dist >= bestD) continue;
      const sp = Math.hypot(c.vx, c.vz);
      let hit = dist < 9 + a.rad, sx = px, sz = pz;
      if (sp > 2) {   // standing in the car's path: step sideways out of it, not straight ahead of it
        const ux = c.vx / sp, uz = c.vz / sp, along = px * ux + pz * uz, side = px * uz - pz * ux;
        if (along > -2 && along < 10 + sp * 1.8 && Math.abs(side) < 4.5 + a.rad) {
          hit = true; const sg = side >= 0 ? 1 : -1, n = Math.max(dist, 0.01);
          sx = px / n * 0.35 + uz * sg; sz = pz / n * 0.35 - ux * sg;
        }
      }
      if (hit) { bestD = dist; best = Math.atan2(sx, sz); }
    }
    return best;
  }
  // one step towards a heading; stops short of other animals, and when running never goes into the sea or up a cliff
  function stepTo(a, want, speed, turnRate, dt, running) {
    const b = a.body, turn = wrap(want - a.yaw);
    a.yaw = wrap(a.yaw + Math.max(-1, Math.min(1, turn)) * Math.min(1, dt * turnRate));
    const go = speed * dt * Math.max(0.15, Math.cos(turn));
    let nx = b.position.x + Math.sin(a.yaw) * go, nz = b.position.z + Math.cos(a.yaw) * go;
    for (const o of animals) {
      if (o === a) continue;
      const ox = nx - o.body.position.x, oz = nz - o.body.position.z, r = a.rad + o.rad, d2 = ox * ox + oz * oz;
      if (d2 >= r * r || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = Math.min(r - d, go * 1.5 + 0.02);
      nx += ox / d * push; nz += oz / d * push;
    }
    if (running) {
      const h = heightJ(nx, nz);
      if (!safeFleeSpot(a, nx, nz, h)) { a.yaw = wrap(a.yaw + dt * 3); b.rotation.y = a.yaw; return; }
    }
    b.position.set(nx, heightJ(nx, nz), nz);
    b.rotation.y = a.yaw;
  }

  // ---- detail by distance (owner 2026-12-10 "add LOD") ----
  // Near: full detail, moves every frame. Middle: small parts hidden, moves every 2nd frame. Far: every 4th frame.
  // Past MOVE_R the body is frozen, past SEE_R it is hidden. Shadows stop at SHADOW_R. Phones use shorter distances.
  const LOD_NEAR = phone ? 28 : 45, LOD_MID = phone ? 70 : 110;
  let frameNo = 0;

  const tmp = new THREE.Vector3(), viewM = new THREE.Matrix4(), frustum = new THREE.Frustum(), planes = frustum.planes;
  const VIEW_PAD = 9, SHADOW_R = 110, KEEP_R = 45, DETAIL_R = 25;   // metres: slack round the screen edge (covers the shadow too), and how far shadows reach
  return {
    get count() { return animals.length; },
    list: animals,
    get ready() { return ready; },
    update(camera, on, dt, cars = null) {
      frameNo++;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(viewM.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix), camera.coordinateSystem);
      let flat = false;
      for (const a of animals) {
        const b = a.body;
        const d = tmp.copy(b.position).sub(camera.position).length();
        b.visible = on && d < SEE_R;
        if (!b.visible) continue;
        // Draw only animals in view (their models never cull themselves), and only near ones cast shadows.
        tmp.copy(b.position); tmp.y += 2;
        const inView = planes[0].distanceToPoint(tmp) > -VIEW_PAD && planes[1].distanceToPoint(tmp) > -VIEW_PAD
          && planes[2].distanceToPoint(tmp) > -VIEW_PAD && planes[3].distanceToPoint(tmp) > -VIEW_PAD;
        const close = d < DETAIL_R;
        if (a.close !== close) { a.close = close; for (const o of a.small) o.visible = close; }
        const shade = d < SHADOW_R && !a.patch;   // birds with a flat shadow stay out of the shadow picture
        if (a.shade !== shade) { a.shade = shade; b.traverse((o) => { if (o.isMesh) o.castShadow = shade; }); }
        // herd life: stand (idle or graze) for a while, then walk to a nearby spot of the herd's ground
        a.timer -= dt;
        const away = cars ? danger(a, cars, dt) : null;
        const fleeAction = a.run || a.walk;
        if (away !== null) {
          a.calmT = 1.5;
          a.state = 'flee';
          play(a, fleeAction);
          if (fleeAction) fleeAction.timeScale = a.run ? 1 : a.rate * RUN_LEGS;
          stepTo(a, away, runSpeed(a), 5, dt, true);
        } else if (a.state === 'flee') {
          if ((a.calmT -= dt) <= 0) { a.state = 'stand'; a.timer = 3 + R() * 6; play(a, a.idle); }
          else {
            const pace = Math.min(1, a.calmT);
            if (fleeAction) fleeAction.timeScale = (a.run ? 1 : a.rate * RUN_LEGS) * pace;
            stepTo(a, a.yaw, runSpeed(a) * pace, 5, dt, true);
          }
        }
        if (a.state === 'stand' && a.timer <= 0) {
          const t = spot(a.ok, a.home.x, a.home.z, a.home.r);
          if (t && a.walk) { a.target = t; a.state = 'walk'; a.timer = 30; play(a, a.walk); }   // gives up after 30 s if another animal is in the way
          else a.timer = 4 + R() * 8;
        }
        if (a.state === 'walk') {
          const dx = a.target[0] - b.position.x, dz = a.target[1] - b.position.z, dist = Math.hypot(dx, dz);
          if (dist < 0.6 || a.timer <= 0) {
            a.state = 'stand'; a.timer = 5 + R() * 14;
            play(a, a.eat && R() < 0.55 ? a.eat : a.idle);
          } else {
            stepTo(a, Math.atan2(dx, dz), a.speed, 1.6, dt, false);
          }
        }
        // herd life above keeps running off screen; only the drawing stops. Close ones stay drawn, because the
        // shadow map is only redrawn now and then and must already hold them when you turn round.
        if (a.patch && layShadow(a, d)) flat = true;
        b.visible = inView || d < KEEP_R;
        a.acc += dt;
        const every = d < LOD_NEAR || a.state === 'flee' && d < LOD_MID ? 1 : d < LOD_MID ? 2 : 4;
        if (b.visible && d < MOVE_R) { if ((frameNo + a.id) % every === 0) { a.mixer.update(a.acc); a.acc = 0; } }
        else a.acc = 0;
      }
      alphaBack.visible = flat;
    },
  };
}
