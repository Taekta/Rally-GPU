// Animals from Gemini Terrain (owner 2026-12-09: "bring in the animals from Gemini terrain Savanah").
// Models, sizes, strides, speeds and clips come from Gemini Terrain (animal-model.js is copied word for word).
// New here: a simple herd life (stand, graze, walk to a nearby spot), placement on this coast, and toon shading
// like the trees (flat colour in sun, one hard blue-leaning shadow tone). Gemini Terrain's painted WebGL shader,
// wildlife scenes, animal shadow picture and grass bending are not brought over.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, dot, float, fwidth, length, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, step, texture, uniform, uv, vec2, vec3, vec4, normalMap } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FOOT_BONES, KINDS, measureAnimal, cloneAnimal, walkRate } from './animal-model.js';
import { CORE } from './highlands.js';
import { loadGait } from './animal-motion.js';
import { HALF, heightJ, landJ, slopeJ, sunTint, PLAIN_TREE, WATERHOLE, waterholeY, poolShoreM } from './coast.js';

const DIR = './models/animals/';
const RUN_CLIP = { zebra: 'Run', elephant_b: 'TRS|run', giraffe_motions: 'loopRun', rhino_rebuilt: 'running' };
const FLAMINGO_EYE = { tint: '#211f29' };

// Paint the existing mesh in its bind pose so markings follow each bone as the bird moves.
function paintFlamingo(mesh) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const wings = mesh.skeleton.bones.map(bone => /^Wing_|^Tail_/.test(bone.name));
  const rose = new THREE.Color('#efa4a6'), ivory = new THREE.Color('#ffdbca');
  const coral = new THREE.Color('#d96582'), legs = new THREE.Color('#ba6f83');
  const bill = new THREE.Color('#f8c3a5'), tip = new THREE.Color('#302935');
  const colour = new THREE.Color(), rgb = new Float32Array(position.count * 3);
  const { smoothstep } = THREE.MathUtils;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)), y = position.getY(i), z = position.getZ(i);
    let wing = 0;
    for (let k = 0; k < 4; k++) {
      if (wings[skinIndex.getComponent(i, k)]) wing += skinWeight.getComponent(i, k);
    }
    const back = smoothstep(y, 29.0, 36.2);
    const neck = smoothstep(y, 33.5, 43.0);
    const feathers = smoothstep(wing, 0.22, 0.9) * (0.75 + 0.25 * smoothstep(x, 3.8, 5.8));
    const anklet = smoothstep(y, 0.9, 3.3);
    const beak = smoothstep(z, 10.25, 11.3) * smoothstep(y, 42.0, 45.1);
    const darkBill = smoothstep(z, 12.25, 13.35);
    colour.copy(rose).lerp(ivory, Math.max(back * 0.84, neck * 0.70)).lerp(coral, feathers * 0.86);
    colour.lerp(legs, (1 - smoothstep(y, 21.4, 27.5)) * (0.85 + 0.15 * anklet));
    colour.lerp(bill, beak).lerp(tip, beak * darkBill).toArray(rgb, i * 3);
  }
  mesh.geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
}
// Coat colours from Gemini Terrain's savanna-animal-paint.js (one = one colour times the texture's light and dark,
// two = dark / light picked from the texture by brightness at 'split'; none = the texture's own colours).
const COAT = {
  elephant_b: { one: '#a28c7c' }, rhino_rebuilt: { one: '#a28c7c' },
  giraffe_motions: { two: ['#cc5f18', '#f2c57c'], split: 0.58 },
  zebra: { two: ['#1c1815', '#f2e6d2'], split: 0.40, far: true },   // far: see toonMaterial
  // Palette paints according to the texture's brightness. The flamingo uses vertex colours.
  gazelle: { palette: ['#2b1e16', '#a8683a', '#cf9060', '#f2e2cc'] },
  ostrich: { palette: ['#141313', '#2e2b2a', '#5a504a', '#a8988f'], feathers: true },
  flamingo_b: { painted: true },
  alligator_b: { one: '#638a44' }, alligator_a: { one: '#638a44' },   // olive green times the skin's own light and dark, as in Gemini Terrain
  // owner 2026-12-10 'all' animals of Gemini Terrain: colours from its savanna-animal-paint.js
  hippo_a: { one: '#6f5c5a' }, hippo_b: { one: '#6f5c5a' },
  lion_walk: { palette: ['#6a3f1a', '#a86a30', '#d08a3c', '#e8b66e'], blur: 3 }, lion_cotw: { palette: ['#6a3f1a', '#a86a30', '#d08a3c', '#e8b66e'], blur: 3 },
  leopard: { palette: ['#24170c', '#c27c30', '#e6a64e', '#f7ecd2'] },
  baboon: { palette: ['#3f3a36', '#6a5648', '#a07858', '#e0a8a0'] },
};
// What lives here: kind, herds, animals per herd [min, max], where (plain or lagoon), calves (kind, chance per adult)
const PLAN = [
  { kind: 'zebra', herds: 3, n: [5, 8] },
  { kind: 'gazelle', herds: 3, n: [4, 7] },
  { kind: 'elephant_b', herds: 2, n: [3, 4], calf: ['elephant_calf', 0.4] },
  { kind: 'giraffe_motions', herds: 3, n: [2, 3], calf: ['giraffe_calf', 0.3] },
  { kind: 'rhino_rebuilt', herds: 2, n: [1, 2] },
  { kind: 'ostrich', herds: 2, n: [2, 3] },
  { kind: 'flamingo', herds: 1, n: [10, 14], where: 'lagoon', safari: true },
];
// Background herds for Walk and Explore. Safari uses the marked herds below and the lagoon flock.
const FAR = [
  { kind: 'zebra', herds: 2, n: [4, 6] },
  { kind: 'gazelle', herds: 2, n: [3, 5] },
  { kind: 'elephant_b', herds: 1, n: [3, 4], calf: ['elephant_calf', 0.4] },
  { kind: 'giraffe_motions', herds: 2, n: [2, 3], calf: ['giraffe_calf', 0.3] },
  { kind: 'rhino_rebuilt', herds: 1, n: [1, 2] },
  { kind: 'ostrich', herds: 1, n: [2, 3] },
];
// Fixed herds and their home grounds. The pool's flamingos and the elephants near the scenic waterhole
// remain available in Walk and Explore. Safari meets its flamingos at the coastal lagoon.
const FIXED = [
  { kind: 'ostrich', at: [43, 720], r: 14, n: [2, 3], safari: true },
  { kind: 'zebra', at: [103, -440], r: 20, n: [5, 6], safari: true },
  { kind: 'leopard', at: [-64, -907], r: 5, n: [1, 1], safari: true },
  { kind: 'lion_cotw', at: [514, -826], r: 7, n: [1, 1], safari: true },
  { kind: 'lion_walk', at: [532, -829], r: 12, n: [3, 3], safari: true },
  { kind: 'gazelle', at: [897, -579], r: 20, n: [4, 5], safari: true },
  { kind: 'giraffe_motions', at: [PLAIN_TREE[0] - 8, PLAIN_TREE[1] + 16], r: 12, n: [2, 2], calf: ['giraffe_calf', 0.6], safari: true },
  { kind: 'alligator_b', at: [WATERHOLE[0] - 22, WATERHOLE[1] - 41], r: 9, n: [2, 3], where: 'bank', safari: true },
  { kind: 'alligator_a', at: [WATERHOLE[0] - 46, WATERHOLE[1] - 36], r: 8, n: [1, 2], where: 'bank', safari: true },
  { kind: 'rhino_rebuilt', at: [584, -325], r: 12, n: [2, 2], calf: ['rhino_calf', 1], calfN: 1, safari: true },
  { kind: 'baboon', at: [319, -332], r: 11, n: [4, 5], safari: true },
  { kind: 'elephant_b', at: [143, 409], r: 17, n: [3, 3], calf: ['elephant_calf', 0.5], safari: true },
  { kind: 'hippo_a', at: [WATERHOLE[0] + 10, WATERHOLE[1] + 42], r: 9, n: [2, 3], where: 'bank', calf: ['hippo_calf', 0.5], safari: true },
  { kind: 'hippo_b', at: [WATERHOLE[0] + 10, WATERHOLE[1] + 34], r: 9, n: [2, 2], where: 'pool', safari: true },
  { kind: 'elephant_b', at: [WATERHOLE[0] + 94, WATERHOLE[1] - 126], r: 13, n: [3, 3], calf: ['elephant_calf', 0.5] },
  { kind: 'flamingo', at: [WATERHOLE[0] + 80, WATERHOLE[1] + 20], r: 10, n: [8, 10], where: 'pool' },
];
// Background wildlife only. Placed after the original herds so the existing
// sightings keep the same animals, positions and sequence of random choices.
const OUTER_HERDS = [
  { kind: 'baboon', at: [228, -1550], n: [4, 5] },
  { kind: 'gazelle', at: [683, -1493], n: [3, 5] },
  { kind: 'zebra', at: [-985, -1310], n: [4, 6] },
  { kind: 'giraffe_motions', at: [1555, -1410], n: [2, 3] },
  { kind: 'elephant_b', at: [1562, -830], n: [3, 3] },
  { kind: 'zebra', at: [1465, 40], n: [4, 5] },
  { kind: 'giraffe_motions', at: [1648, 330], n: [2, 3] },
  { kind: 'rhino_rebuilt', at: [1244, 910], n: [1, 2] },
  { kind: 'ostrich', at: [810, 1180], n: [2, 3] },
  { kind: 'gazelle', at: [1660, 1840], n: [3, 4] },
  { kind: 'elephant_b', at: [450, 1340], n: [2, 3] },
  { kind: 'flamingo', at: [290, 1386], n: [6, 8], where: 'inlet' },
  { kind: 'zebra', at: [-690, 1765], n: [4, 5] },
  { kind: 'ostrich', at: [-1310, 1630], n: [2, 3] },
];
// Owner 2026-12-10: "the scale of animal is off". The models were life size (elephant 3.2 m, giraffe 5.2 m), which
// reads small next to this game's tall grass (up to about 1.6 m) and big umbrella trees. One number makes every
// animal bigger; body size, stride and collision size all follow it, so feet still do not slide.
const ANIMAL_SIZE = 1.35;
const SEE_R = 380, MOVE_R = 220;   // hidden past SEE_R; past MOVE_R they stand still (no clip updates)

// Owner 2026-12-10 (lion picture): "why the lighting and shadows so bad". The shade side was the colour times a strong
// blue (red kept only a third), so half of every animal was near-black navy with a hard cut (worst on the dark hippos).
// Now the shade side keeps about 60 % of the light and is only a little cooler, and the cut is a soft band.
const SHADE_TINT = vec3(0.58, 0.60, 0.74);
const toonShade = (c) => {
  const shaded = c.mul(SHADE_TINT);
  return max(vec3(0), mix(vec3(dot(shaded, vec3(0.2126, 0.7152, 0.0722))), shaded, 1.1));
};

function toonMaterial(src, coat, sun, haze) {
  const m = new THREE.MeshBasicNodeMaterial();
  const map = src.map || null;
  const cutout = map && (src.transparent || src.alphaTest > 0);
  const lightVector = uniform(sun), hazeColour = haze ? uniform(haze) : null;
  if (src.normalMap) {
    const scale = src.normalScale ?? { x: 1, y: 1 };
    m.normalNode = normalMap(texture(src.normalMap, uv()), vec2(scale.x * 0.46, scale.y * 0.46));
  }
  const srcCol = new THREE.Color().copy(src.color || new THREE.Color(1, 1, 1));
  m.colorNode = Fn(() => {
    // blur: the picture is read coarser (Gemini Terrain: the sharp lion 'looks dirty', lions keep blur 3)
    const luminance = vec3(0.2126, 0.7152, 0.0722);
    const original = map ? texture(map, uv()) : null;
    const tex = original ? (coat?.blur ? original.bias(float(coat.blur)) : original).rgb : vec3(1, 1, 1);
    const lum = dot(tex, luminance).sqrt();
    const dist = length(cameraPosition.sub(positionWorld));
    const detail = float(1).sub(smoothstep(22, 79, dist));
    let base;
    if (coat?.two) {
      const [d, l] = coat.two.map((h) => vec3(...new THREE.Color(h).toArray()));
      let pick = step(coat.split, lum);
      if (coat.far && map) {
        // Owner 2026-12-10: far zebras "look washed out". From far the stripes are smaller than a dot of the screen;
        // the picture then holds their average (a light grey), which the hard dark / light pick turned all white.
        // Once several dots of the picture land on one dot of the screen, the share of light stripes is used instead,
        // so a far zebra is a soft grey with darker and lighter parts, not a white shape with specks.
        const dots = length(fwidth(uv())).mul(map.image?.width || 1024);   // picture dots per screen dot
        pick = mix(pick, smoothstep(0.0, 0.42, lum.mul(lum)), smoothstep(1.2, 3.5, dots));
      }
      base = mix(d, l, pick);
    } else if (coat?.palette) {
      const c = coat.palette.map((h) => vec3(...new THREE.Color(h).toArray()));
      const band = (t) => smoothstep(t - 0.035, t + 0.035, lum);   // soft steps: no speckle where the picture is noisy
      base = mix(mix(mix(c[0], c[1], band(0.25)), c[2], band(0.5)), c[3], band(0.75));
    } else if (coat?.painted) {
      base = attribute('color', 'vec3');
    } else if (coat?.tint) {
      base = vec3(...new THREE.Color(coat.tint).toArray());
    } else if (coat?.one) {
      const shade = mix(lum.mul(0.5).add(0.7), lum.mul(1.06).add(0.39), detail);
      base = vec3(...new THREE.Color(coat.one).toArray()).mul(shade);
    } else {
      base = tex.mul(vec3(srcCol.r, srcCol.g, srcCol.b));
    }
    // Keep the painted palette as the main colour while letting the model's skin and markings show through.
    if (original && coat) {
      const skin = (coat.blur ? original.bias(float(1.6)) : original).rgb;
      const skinTone = dot(skin, luminance).sqrt();
      const relief = skinTone.sub(lum).mul(0.54).add(1).clamp(0.78, 1.25);
      const textureMix = detail.mul(coat.one ? 0.38 : coat.two ? 0.19 : 0.24);
      base = mix(base, skin.mul(coat.one ? 1.19 : 1.10), textureMix).mul(mix(1, relief, detail));
    }
    const lit = dot(normalWorld, lightVector);
    const edge = max(fwidth(lit).mul(0.5), 0.09);   // a soft band between sun side and shade side, not a hard line
    const sunSide = smoothstep(float(0.12).sub(edge), float(0.12).add(edge), lit);
    const col = mix(toonShade(base), base, sunSide).mul(sunTint(positionWorld.xz));
    // Far animals pale into the air more than the plain haze does (owner 2026-12-10: "too sharp for far away"), and
    // so do not pop when they are hidden past SEE_R.
    const colour = haze ? mix(col, hazeColour, smoothstep(130, SEE_R, dist).mul(0.6)) : col;
    // A custom colour replaces the material map. Keep the source alpha for
    // feather edges in both the visible pass and the sun shadow.
    return cutout ? vec4(colour, original.a) : colour;
  })();
  if (cutout && coat?.feathers && src.transparent) {
    // Blend the fine white plume over the opaque body in a single pass.
    m.transparent = true;
    m.depthWrite = false;
    m.forceSinglePass = true;
    m.alphaTest = 0.04;
  } else if (cutout) m.alphaTest = src.alphaTest || 0.5;
  m.side = src.side;
  return m;
}

// a seeded 0..1 random
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

const plainOk = (x, z) => {
  if (Math.abs(x) > CORE - 42 || Math.abs(z) > CORE - 42) return false;
  const h = heightJ(x, z), l = landJ(x, z);
  // the green bank of the waterhole is fine to stand on, its water is not
  const bank = Math.hypot(x - WATERHOLE[0], z - WATERHOLE[1]) < 230;
  return h > 3 && l.rock < 0.1 && slopeJ(x, z) < 0.25 && (l.fresh < 0.5 || bank) && l.pool < 0.55 && l.slat > 5;   // and never on the Safari track
};
const farOk = (x, z) => (Math.abs(x) > 500 || Math.abs(z) > 500) && plainOk(x, z);
// wading in the shallow edge of the waterhole (its water stands at waterholeY(), not at sea level)
const poolOk = (x, z) => {
  if (Math.hypot(x - WATERHOLE[0], z - WATERHOLE[1]) > 140) return false;
  const dip = waterholeY() - heightJ(x, z);
  return dip > 0.03 && dip < 0.45;
};
// lying on the waterhole's bank: dry ground within a few metres of its waterline
const bankOk = (x, z) => { const s = poolShoreM(x, z); return s > 1.5 && s < 8 && slopeJ(x, z) < 0.3 && landJ(x, z).slat > 5; };
const lagoonOk = (x, z) => {
  // Keep the flamingos on the lagoon shelves, upstream of the driveable ford.
  if (x < -48 || z > 230) return false;
  const h = heightJ(x, z);
  return h > -0.45 && h < -0.02 && landJ(x, z).fresh > 0.5;   // wading, sea level is 0
};

const inletOk = (x, z) => {
  const h = heightJ(x, z);
  return h > -0.42 && h < -0.04;
};
export function createAnimals(scene, sunDir, { phone = false, receiveSun = m => m, solids = [] } = {}) {
  // Limit collision checks to the few rocks and trunks within each herd's range.
  const habitat = ([cx, cz]) => {
    const near = solids.filter(s => Math.hypot(s.x - cx, s.z - cz) < 85);
    return (x, z) => {
      const o = landJ(x, z);
      return heightJ(x, z) > 2.4 && o.rock < 0.15 && o.pan < 0.2 && o.wadi < 0.45 && slopeJ(x, z) < 0.26
        && near.every(s => Math.hypot(s.x - x, s.z - z) > s.r + 3);
    };
  };
  const loader = new GLTFLoader();
  const R = rng(97);
  const animals = [];
  const models = {};
  let ready = false, drawn = 0, viewCamera = null;

  async function model(kind) {
    if (models[kind]) return models[kind];
    const asset = KINDS[kind].asset || kind;
    const [gltf, gait] = await Promise.all([loader.loadAsync(DIR + asset + '.glb'), loadGait(kind)]);
    if (kind === 'baboon' && gait) {
      const i = gltf.animations.findIndex(c => c.name.replace(/^.*\|/, '') === 'Walk');
      if (i >= 0) { gait.name = 'Walk'; gltf.animations[i] = gait; }
    }
    const mats = new Map();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (asset === 'flamingo_b' && o.isSkinnedMesh) paintFlamingo(o);
      const coat = asset === 'flamingo_b' && !o.isSkinnedMesh ? FLAMINGO_EYE : COAT[asset];
      const swap = (mt) => { if (!mats.has(mt)) mats.set(mt, receiveSun(toonMaterial(mt, coat, sunDir, scene.fog?.color))); return mats.get(mt); };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      o.castShadow = true; o.frustumCulled = false;
    });
    const measured = measureAnimal(gltf, kind);
    measured.scale *= ANIMAL_SIZE; measured.offset.multiplyScalar(ANIMAL_SIZE); measured.stride *= ANIMAL_SIZE;
    measured.height *= ANIMAL_SIZE; measured.length *= ANIMAL_SIZE; measured.width *= ANIMAL_SIZE;
    measured.clips.run = THREE.AnimationClip.findByName(gltf.animations, RUN_CLIP[asset]);
    if (kind === 'leopard' && gait) {
      measured.clips.run = gait;
      measured.runStride = 300 * measured.scale;
    }
    return (models[kind] = measured);
  }

  function spot(ok, cx, cz, r, tries = 60) {
    for (let i = 0; i < tries; i++) {
      const x = cx + (R() - 0.5) * 2 * r, z = cz + (R() - 0.5) * 2 * r;
      if (ok(x, z)) return [x, z];
    }
    return null;
  }

  // Owner 2026-12-10: "the animals are too close to each other". At the start each animal gets a free spot at least
  // half its length plus half the neighbour's plus 'gap' metres from every other animal; a calf stands nearer its mother.
  const roomy = (m, x, z, gap = 2.5, self = null) => !animals.some((o) => o !== self && Math.hypot(x - o.body.position.x, z - o.body.position.z) < (m.length + o.m.length) * 0.5 + gap);
  const place = (m, ok, cx, cz, r, tries, gap) => spot((x, z) => ok(x, z) && roomy(m, x, z, gap), cx, cz, r, tries) || spot((x, z) => ok(x, z) && roomy(m, x, z, gap), cx, cz, r * 1.8, tries);

  function add(kind, m, x, z, home, ok) {
    const { body, inner } = cloneAnimal(m);
    const mixer = new THREE.AnimationMixer(inner);
    const act = (c) => (c ? mixer.clipAction(c) : null);
    const a = {
      kind, m, body, mixer, home, ok, patch: ok === lagoonOk || ok === poolOk || ok === inletOk,
      walk: act(m.clips.walk), run: act(m.clips.run), idle: act(m.clips.idle || m.restClip), eat: act(m.clips.eat),
      state: 'stand', timer: 2 + R() * 10, target: null, yaw: R() * Math.PI * 2, cur: null,
      speed: KINDS[kind].speed, rate: walkRate(m, kind), calm: KINDS[kind].calm || 1,
    };
    a.id = animals.length;
    a.feet = [];
    const footNames = FOOT_BONES[KINDS[kind].asset || kind];
    if (footNames) inner.traverse(part => { if (part.isBone && footNames.test(part.name)) a.feet.push(part); });
    a.rad = Math.max(0.45, Math.min(2.6, Math.max(m.height * 0.45, m.length * 0.4)));
    a.acc = 0; a.calmT = 0;
    if (m.restClip && a.idle) a.idle.time = m.restTime;
    // Tiny loose parts (eyes, claws: each its own draw) are only drawn close up: flamingo 3 draws -> 1, ostrich 11 -> 2.
    a.small = [];
    body.traverse((o) => {
      if (!o.isMesh) return;
      if ((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 < 700) a.small.push(o);
      else o.layers.enable(2); // animated body silhouettes for the grass, skipping claws and eyes
      // Count each animal once, after one of its body meshes actually submits a draw in the game view.
      let before = 0;
      o.onBeforeRender = (renderer) => { before = renderer.info.render.drawCalls; };
      o.onAfterRender = (renderer, scene, camera) => {
        if (camera !== viewCamera || a.drawnFrame === frameNo || renderer.info.render.drawCalls <= before) return;
        a.drawnFrame = frameNo;
        drawn++;
      };
    });
    if (a.patch) flatShadows(a);   // silhouettes for birds on shallow water
    body.position.set(x, heightJ(x, z), z);
    body.rotation.y = a.yaw;
    play(a, R() < 0.5 && a.eat ? a.eat : a.idle);
    if (a.cur) a.cur.time = R() * a.cur.getClip().duration;
    mixer.update(0);
    body.visible = false;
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

  const loaded = (async () => {
    for (const p of PLAN) {
      const kinds = [p.kind, ...(p.calf ? [p.calf[0]] : [])];
      try { for (const k of kinds) await model(k); } catch (e) { console.warn('animal model failed', p.kind, e); continue; }
      const ok = p.where === 'lagoon' ? lagoonOk : plainOk;
      for (let h = 0; h < (phone ? Math.ceil(p.herds / 2) : p.herds); h++) {
        const c = p.where === 'lagoon' ? spot(ok, 8, 190, 70, 2000) : spot(ok, 0, 0, 450, 400);
        if (!c) continue;
        const n = p.n[0] + Math.floor(R() * (p.n[1] - p.n[0] + 1));
        const home = { x: c[0], z: c[1], r: p.where === 'lagoon' ? 14 : 28, safari: p.safari };
        for (let i = 0; i < n; i++) {
          const s = place(models[p.kind], ok, c[0], c[1], home.r * 0.6, 200);
          if (!s) continue;
          add(p.kind, models[p.kind], s[0], s[1], home, ok);
          if (p.calf && R() < p.calf[1]) { const k = place(models[p.calf[0]], ok, s[0], s[1], models[p.kind].length * 0.5 + 3, 80, 0.6); if (k) add(p.calf[0], models[p.calf[0]], k[0], k[1], home, ok); }
        }
      }
    }
    // the bigger map: herds on the new land, then the fixed herds of the two picture places
    for (const p of [...FAR, ...FIXED, ...OUTER_HERDS]) {
      try { await model(p.kind); if (p.calf) await model(p.calf[0]); } catch (e) { console.warn('animal model failed', p.kind, e); continue; }   // kinds that are only in FIXED (the alligators)
      for (let h = 0; h < (p.at ? 1 : phone ? Math.ceil(p.herds / 2) : p.herds); h++) {
        const c = p.at || spot((x, z) => Math.abs(x) < CORE - 50 && Math.abs(z) < CORE - 50 && farOk(x, z), 150, 0, 1100, 600);
        if (!c) continue;
        const n = p.n[0] + Math.floor(R() * (p.n[1] - p.n[0] + 1));
        const outer = OUTER_HERDS.includes(p);
        const home = { x: c[0], z: c[1], r: p.r || 28, safari: p.safari, outer };
        const ok = p.where === 'pool' ? poolOk : p.where === 'bank' ? bankOk : p.where === 'inlet' ? inletOk : outer ? habitat(c) : plainOk;
        for (let i = 0; i < n; i++) {
          const s = p.where ? place(models[p.kind], ok, c[0], c[1], 22, 700) : place(models[p.kind], ok, c[0], c[1], home.r * 0.6, 200);
          if (!s) continue;
          add(p.kind, models[p.kind], s[0], s[1], home, ok);
          if (p.calf && (p.calfN ? i < p.calfN : R() < p.calf[1])) { const cok = p.where === 'bank' ? ok : plainOk, k = place(models[p.calf[0]], cok, s[0], s[1], models[p.kind].length * 0.5 + 3, 80, 0.6); if (k) add(p.calf[0], models[p.calf[0]], k[0], k[1], home, cok); }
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
  const SHADOW_NEAR = 75, SHADOW_FAR = 100;   // metres from the camera: full strength up to NEAR, gone at FAR
  let awayX, awayZ, reach;
  function refreshLight() {
    const sunFlat = Math.hypot(sunDir.x, sunDir.z);
    awayX = -sunDir.x / sunFlat; awayZ = -sunDir.z / sunFlat;
    reach = sunFlat / Math.max(0.2, sunDir.y);
  }
  refreshLight();
  const toSun = uniform(sunDir);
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
  // Owner 2026-12-10 (lion picture): "why the lighting and shadows so bad". The shadow used to take a fixed amount of colour
  // away: faint on pale ground, orange on ochre, pitch black on dark earth. Now it darkens what is under it in proportion,
  // like real shade: the flattened body only writes 'how dark' into the picture's alpha (the same value however many
  // triangles land on a pixel), and the screen-wide pass below multiplies the colour by it and puts the alpha back to 1.
  const SHADE = 0.5;   // ground in an animal's shadow keeps this much of its brightness
  flatMat.colorNode = vec3(0);
  flatMat.opacityNode = mix(float(SHADE), float(1), smoothstep(SHADOW_NEAR, SHADOW_FAR, length(cameraPosition.sub(positionWorld))));
  Object.assign(flatMat, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor });
  const alphaBack = (() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
    mat.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
    mat.colorNode = vec3(0);
    Object.assign(mat, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.DstAlphaFactor,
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
  const WH_LEVEL = waterholeY();
  // the sand, or the water over it (sea level, or the waterhole's own level)
  // The waterhole's level counts only inside its waterline. It used to count for 140 m around its middle, and land
  // there that lies lower than the pool got its shadows laid in the air at the water's height: the rhinos by the
  // waterhole showed no shadow at all (owner 2026-12-10, phone picture).
  const level = (x, z) => Math.max(heightJ(x, z), poolShoreM(x, z) < 1 ? WH_LEVEL : 0);
  const pX = new THREE.Vector3(), pZ = new THREE.Vector3();
  // The ground plane for one bird's shadow: it goes through the feet and through the spot where the body's shadow
  // really lands (found by following the sun ray down to the sand or water), so both ends sit on the ground.
  function layShadow(a, d) {
    if (!a.flat) return false;
    const show = d < SHADOW_FAR;
    for (const sh of a.flat) sh.visible = show;
    if (!show) return false;
    const p = a.body.position, bodyY = p.y + a.m.height * 0.6;
    const g0 = level(p.x, p.z);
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
    && Math.abs(x) <= HALF - 30 && Math.abs(z) <= HALF - 30 && slopeJ(x, z) <= 0.5;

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
    // Drive the corrected gaits by actual displacement, including slowing for a turn.
    const stride = running ? a.m.runStride : a.kind === 'baboon' ? a.m.stride : 0;
    if (stride && dt && a.cur) {
      const moved = Math.hypot(nx - b.position.x, nz - b.position.z);
      a.cur.timeScale = moved * a.cur.getClip().duration / (dt * stride);
    }
    b.position.set(nx, heightJ(nx, nz), nz);
    b.rotation.y = a.yaw;
  }

  // ---- detail by distance (owner 2026-12-10 "add LOD") ----
  // Near: full detail, moves every frame. Middle: small parts hidden, moves every 2nd frame. Far: every 4th frame.
  // Past MOVE_R the body is frozen, past SEE_R it is hidden. Shadows stop at SHADOW_R. Phones use shorter distances.
  const LOD_NEAR = phone ? 28 : 45, LOD_MID = phone ? 70 : 110;
  let frameNo = 0;
  let calm = null, calmEye = null;

  const tmp = new THREE.Vector3(), viewM = new THREE.Matrix4(), frustum = new THREE.Frustum(), planes = frustum.planes;
  const VIEW_PAD = 9, SHADOW_R = 110, KEEP_R = 45, DETAIL_R = 25;   // metres: slack round the screen edge (covers the shadow too), and how far shadows reach
  return {
    get count() { return animals.length; },
    get drawn() { return drawn; },
    list: animals, refreshLight,
    loaded,
    get ready() { return ready; },
    // the herd being looked at does not set off on a new walk, so no animal turns its back on the view mid close-up
    // and its standing animals turn side-on to the view (eye), so none is seen from behind
    setCalm(home, eye = null) { calm = home || null; calmEye = calm && eye ? { x: eye.x, z: eye.z } : null; },
    update(camera, on, dt, cars = null, safariHerds = null) {
      frameNo++; drawn = 0; viewCamera = camera;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(viewM.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix), camera.coordinateSystem);
      let flat = false;
      for (const a of animals) {
        const b = a.body;
        const d = tmp.copy(b.position).sub(camera.position).length();
        if (!on || d >= SEE_R || (safariHerds && !safariHerds.has(a.home))) {
          b.visible = false; a.acc = 0;
          continue;
        }
        // Draw only animals in view (their models never cull themselves), and only near ones cast shadows.
        tmp.copy(b.position); tmp.y += 2;
        const inView = planes[0].distanceToPoint(tmp) > -VIEW_PAD && planes[1].distanceToPoint(tmp) > -VIEW_PAD
          && planes[2].distanceToPoint(tmp) > -VIEW_PAD && planes[3].distanceToPoint(tmp) > -VIEW_PAD;
        const close = d < DETAIL_R;
        if (a.close !== close) { a.close = close; for (const o of a.small) o.visible = close; }
        const shade = false;   // The separate animal depth map gives softer shadows.
        if (a.shade !== shade) { a.shade = shade; b.traverse((o) => { if (o.isMesh) o.castShadow = shade; }); }
        // A Safari action owns its subject's pose and movement until the shot ends.
        // Keep the normal distance, frustum and shadow tests even during a close-up.
        if (a.directed) {
          b.visible = inView || d < KEEP_R;
          if (b.visible && layShadow(a, d)) flat = true;
          a.acc = 0;
          continue;
        }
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
        if (a.state === 'stand' && a.timer <= 0 && (a.kind === 'baboon' || a.home !== calm)) {
          const t = spot((x, z) => {
            if (!a.ok(x, z) || !roomy(a.m, x, z, 1.5, a)) return false;
            if (a.kind !== 'baboon' || a.home !== calm || !calmEye) return true;
            // A baboon in close-up can still stroll. Keep those short walks across the camera's view.
            const dx = x - b.position.x, dz = z - b.position.z;
            const view = Math.atan2(calmEye.x - b.position.x, calmEye.z - b.position.z);
            return Math.hypot(dx, dz) >= 2 && Math.cos(Math.atan2(dx, dz) - view) > -0.15;
          }, a.home.x, a.home.z, a.home.r);
          if (t && a.walk) { a.target = t; a.state = 'walk'; a.timer = 30; play(a, a.walk); }   // gives up after 30 s if another animal is in the way
          else a.timer = 4 + R() * 8;
        }
        if (calmEye && a.home === calm && a.state === 'stand') {
          // three-quarter view: about 60 degrees between the way it faces and the way to the eye, on whichever side is nearer.
          // The goal is fixed once, and the animal turns all the way to it (it used to stop at the first angle that passed).
          if (a.sideFor !== calmEye) {
            a.sideFor = calmEye;
            const rel = wrap(Math.atan2(calmEye.x - b.position.x, calmEye.z - b.position.z) - a.yaw), off = Math.abs(rel);
            a.sideTo = off < 0.75 || off > 1.5 ? wrap(a.yaw + rel - (rel >= 0 ? 1.05 : -1.05)) : null;
          }
          if (a.sideTo !== null) {
            const step = wrap(a.sideTo - a.yaw);
            a.yaw = wrap(a.yaw + Math.max(-dt * 0.6, Math.min(dt * 0.6, step))); b.rotation.y = a.yaw;
            if (Math.abs(step) < 0.01) a.sideTo = null;
          }
        }
        if (a.state === 'walk') {
          const dx = a.target[0] - b.position.x, dz = a.target[1] - b.position.z, dist = Math.hypot(dx, dz);
          // blocked by another animal: it stops and stands, it does not walk on the spot
          a.stuckT = dist > (a.lastDist ?? 1e9) - a.speed * dt * 0.3 ? (a.stuckT || 0) + dt : 0; a.lastDist = dist;
          if (dist < 0.6 || a.timer <= 0 || a.stuckT > 1.2) {
            a.stuckT = 0; a.lastDist = undefined;
            a.state = 'stand'; a.timer = 5 + R() * 14;
            play(a, a.eat && R() < 0.55 ? a.eat : a.idle);
          } else {
            stepTo(a, Math.atan2(dx, dz), a.speed, 1.6, dt, false);
          }
        }
        // herd life above keeps running off screen; only the drawing stops. Close ones stay drawn, because the
        // shadow map is only redrawn now and then and must already hold them when you turn round.
        b.visible = inView || d < KEEP_R;
        if (b.visible && layShadow(a, d)) flat = true;
        a.acc += dt;
        const every = d < LOD_NEAR || a.state === 'flee' && d < LOD_MID ? 1 : d < LOD_MID ? 2 : 4;
        if (b.visible && d < MOVE_R) { if ((frameNo + a.id) % every === 0) { a.mixer.update(a.acc); a.acc = 0; } }
        else a.acc = 0;
      }
      alphaBack.visible = flat;
    },
  };
}
