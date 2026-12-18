// Savanna World: one shared landscape for walking, flying, Rally and Safari.
import * as THREE from 'three/webgpu';
import { Fn, If, float, uv, pass, renderOutput, texture, uniform, cameraPosition, positionWorld, normalWorldGeometry, vec2, vec3, vec4, output, smoothstep, mix } from 'three/tsl';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { heightJ, cloudsOn, PLAIN_TREE, WATERHOLE } from './world/coast.js';
import { createGround, PACKED } from './world/ground.js';
import { createRocks } from './world/rocks.js';
import { createSea } from './world/sea.js';
import { createTrees } from './world/trees.js';
import { createGrass } from './world/grass.js';
import { createAnimals } from './world/animals.js';
import { createSky, HAZE } from './world/sky.js';
import { createPlayer } from './player.js';
import { createUI } from './ui.js';
import { K, LOOK, setLook } from './world/look.js';
import { createRally } from './rally/rally.js';
import { refreshCarLight } from './rally/car.js';
import { STAGE, SAFARI } from './world/coast.js';

const S = Object.assign({ shadows: true, clouds: true, trees: true, grass: true, animals: true, aa: true, msaa: !matchMedia('(pointer: coarse)').matches, res: 2 },   // msaa: on for PCs, off for phones (it costs about a quarter of the speed)
  JSON.parse(localStorage.getItem('savannaSettings') || '{}'));
if (![2, 3, 4].includes(S.res)) S.res = 2;   // 0.75x and 1x were removed (owner 2026-12-09)
S.look = LOOK;
const save = () => localStorage.setItem('savannaSettings', JSON.stringify(S));

// ---------- renderer (WebGPU only, no WebGL fallback) ----------
const adapter = navigator.gpu ? await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) : null;
if (!adapter) {
  document.body.innerHTML = '<div style="padding:24px;font:16px/1.5 system-ui;color:#222;background:#f4f4f4;min-height:100vh">WebGPU is required for Savanna World. On a phone, open the game over a secure https link.</div>';
  throw new Error('WebGPU is required (no WebGL fallback)');
}
const maxStorageBytes = Math.min(268435456, adapter.limits.maxStorageBufferBindingSize || 134217728);
const maxBufferBytes = Math.min(268435456, adapter.limits.maxBufferSize || 134217728);
const renderer = new THREE.WebGPURenderer({
  antialias: false,
  powerPreference: 'high-performance',
  reversedDepthBuffer: true,
  requiredLimits: { maxStorageBufferBindingSize: maxStorageBytes, maxBufferSize: maxBufferBytes },
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
await renderer.init();
if (!renderer.backend.isWebGPUBackend) {
  document.body.innerHTML = '<div style="padding:24px;font:16px/1.5 system-ui;color:#222;background:#f4f4f4;min-height:100vh">WebGPU backend is required for Savanna World.</div>';
  throw new Error('WebGPU backend required');
}
const backendName = 'WebGPU';

const scene = new THREE.Scene();
scene.background = HAZE.value.clone();
scene.fog = new THREE.Fog(HAZE.value);
let coastFogNear, coastFogFar;
const camera = new THREE.PerspectiveCamera(60, 1, 0.2, 14000);

// warm, fairly low sun
const SUN = new THREE.Vector3();
const fill = new THREE.HemisphereLight();
const sun = new THREE.DirectionalLight();
function applyLight() {
  SUN.set(-0.62, K(0.40, 0.98, 0.088), K(0.6, 0.6, -0.76)).normalize();
  fill.color.set(K('#b4cde8', '#d4e9ff', '#adb1f8'));
  fill.groundColor.set(K('#806c57', '#c49a4c', '#a46477'));
  fill.intensity = K(0.76, 0.9, 0.92);
  sun.color.set(K('#ffd5a4', '#fff3d8', '#ff9f58'));
  sun.intensity = K(2.52, 2.6, 3.05);
  scene.background.copy(HAZE.value);
  scene.fog.color.copy(HAZE.value);
  scene.fog.near = coastFogNear = K(56, 65, 44);
  scene.fog.far = coastFogFar = K(520, 605, 580);
}
applyLight();
scene.add(fill);
sun.castShadow = S.shadows;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, near: 10, far: 1600 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.25; sun.shadow.radius = 1.5;
// Filter the road shadow in light space. Four bilinear comparisons give a
// stable 3x3 tent instead of a screen-space noise pattern behind the car.
sun.shadow.filterNode = ({ depthTexture, shadowCoord, shadow }) => {
  const size = vec2(shadow.mapSize.x, shadow.mapSize.y);
  const px = shadowCoord.xy.mul(size).sub(0.5);
  const f = px.fract(), center = px.floor().add(0.5);
  const right = f.mul(2).add(1), left = vec2(4).sub(right);
  const lo = center.sub(f.oneMinus().div(left)).div(size);
  const hi = center.add(1).add(f.div(right)).div(size);
  const tap = (x, y) => texture(depthTexture, vec2(x, y)).compare(shadowCoord.z);
  const t = right.mul(0.25);
  return mix(mix(tap(lo.x, lo.y), tap(hi.x, lo.y), t.x),
    mix(tap(lo.x, hi.y), tap(hi.x, hi.y), t.x), t.y);
};
sun.shadow.autoUpdate = false;
sun.shadow.camera.layers.enable(1);   // local blade casters are visible only to the sun
scene.add(sun, sun.target);

// The painted materials bypass Lambert lighting. Read the existing sun depth once
// per pixel, after their own colour and cutout work. No second shadow render.
const emptyDepth = new THREE.DepthTexture(1, 1);
emptyDepth.compareFunction = THREE.GreaterEqualCompare;
// A cold start with smooth edges otherwise allocates the sun placeholder
// as a multisampled texture and leaves the grass and tree shaders without a sampler.
if (S.msaa) renderer.initTexture(emptyDepth);
const sunDepth = texture(emptyDepth), hasDepth = uniform(0);
const lightSpace = uniform(sun.shadow.matrix).mul(vec4(positionWorld, 1));
const shadowUV = vec2(lightSpace.x, lightSpace.y.oneMinus());
const insideBox = smoothstep(0, 0.04, shadowUV.min(shadowUV.oneMinus()).x)
  .mul(smoothstep(0, 0.04, shadowUV.min(shadowUV.oneMinus()).y));
// Ortho shadow camera, reversed Z. A small bias keeps the lit edge clean.
const visibility = sunDepth.sample(shadowUV).compare(lightSpace.z.sub(sun.shadow.bias));
const occluded = visibility.oneMinus().mul(insideBox).mul(hasDepth);
// The same moving silhouettes shade grass and terrain. Land shadows follow the surface.
const herdDepth = new THREE.DepthTexture(1024, 1024);
herdDepth.compareFunction = THREE.GreaterEqualCompare;
herdDepth.minFilter = herdDepth.magFilter = THREE.LinearFilter;
const herdTarget = new THREE.RenderTarget(1024, 1024, { depthTexture: herdDepth });
const herdLight = new THREE.OrthographicCamera(-102, 102, 102, -102, 1, 320);
herdLight.layers.set(2);
const silhouette = new THREE.MeshBasicMaterial({ colorWrite: false, blending: THREE.NoBlending, side: THREE.DoubleSide, fog: false });
const herdMatrix = uniform(new THREE.Matrix4()), herdOn = uniform(0);
const bodyShade = Fn(() => {
  const shade = float(0).toVar();
  If(herdOn.greaterThan(0), () => {
    const projected = herdMatrix.mul(vec4(positionWorld, 1));
    const uv = projected.xy.mul(vec2(0.5, -0.5)).add(0.5);
    const fade = smoothstep(75, 100, positionWorld.distance(cameraPosition)).oneMinus();
    shade.assign(texture(herdDepth, uv).compare(projected.z.add(0.00006)).oneMinus().mul(fade));
  });
  return shade;
})();
const herdAim = new THREE.Vector3(), herdEye = new THREE.Vector3();
let lastHerdShade = -Infinity;

function updateHerdShade(now) {
  if (!S.shadows || !shown.animals ||
      !animals.list.some(a => a.body.visible && a.body.position.distanceToSquared(camera.position) < 10000)) {
    herdOn.value = 0;
    return;
  }
  if (herdOn.value && now - lastHerdShade < 42 && herdEye.distanceToSquared(camera.position) < 0.49) return;
  herdEye.copy(camera.position);
  herdAim.copy(herdEye);
  const texel = 204 / herdDepth.image.width;
  for (const axis of [lightRight, lightUp]) {
    const coordinate = herdAim.dot(axis);
    herdAim.addScaledVector(axis, Math.round(coordinate / texel) * texel - coordinate);
  }
  herdLight.position.copy(herdAim).addScaledVector(SUN, 160);
  herdLight.lookAt(herdAim);
  const savedTarget = renderer.getRenderTarget(), savedMaterial = scene.overrideMaterial;
  try {
    scene.overrideMaterial = silhouette;
    renderer.setRenderTarget(herdTarget);
    renderer.render(scene, herdLight);
    herdMatrix.value.multiplyMatrices(herdLight.projectionMatrix, herdLight.matrixWorldInverse);
    herdOn.value = 1;
    lastHerdShade = now;
  } finally {
    renderer.setRenderTarget(savedTarget);
    scene.overrideMaterial = savedMaterial;
  }
}

const faceLight = smoothstep(-0.10, 0.28, normalWorldGeometry.dot(uniform(SUN)));
function receiveSun(material, blades = false, foliage = false) {
  if (!material.outputNode) {
    // The underside already has a painted shade band. Fade the extra shadow
    // on faces turned away from the sun to avoid doubling it into dark stripes.
    const shadow = foliage ? occluded.mul(mix(0.12, 1, faceLight)) : blades ? occluded.max(bodyShade) : occluded;
    const tint = mix(vec3(1), blades ? vec3(0.57, 0.63, 0.74) : vec3(0.50, 0.59, 0.73), shadow);
    material.outputNode = vec4(output.rgb.mul(tint), output.a);
  }
  return material;
}

// ---------- world ----------
const boot = document.getElementById('boot');
const bootStep = document.getElementById('bootStep');
bootStep.textContent = 'Loading the landscape…';
const sea = createSea(scene, SUN);
const grass = createGrass(scene, renderer, SUN, { maxStorageBytes });
const ground = createGround(scene, grass.groundShade, SUN, bodyShade);
const rocksAt = performance.now(), rocks = await createRocks(scene, SUN, PACKED);
rocks.ms = performance.now() - rocksAt;
const [trees, sky] = await Promise.all([createTrees(scene, SUN), createSky(scene, renderer, SUN)]);
const animals = createAnimals(scene, SUN, { receiveSun, solids: trees.solids, phone: matchMedia('(pointer: coarse)').matches });   // loads in the background
cloudsOn.value = S.clouds ? 1 : 0;

// ---------- debug: hide one kind of thing (Settings > Debug), only for drawing, so each part's own update is untouched ----------
const shown = { grass: true, rocks: true, water: true, animals: true, trees: true, bushes: true };
const kindOf = (o, bodies) => bodies.has(o) || o.name === 'flat-shadow-alpha' ? 'animals'
  : o.name.startsWith('grass') ? 'grass' : o.name.startsWith('sea') ? 'water'
  : /^rock\d/.test(o.name) ? 'rocks' : /^bush\d/.test(o.name) ? 'bushes'
  : o.isInstancedMesh && o.name.includes('-') ? 'trees' : null;
const vegetation = new Set(['grass', 'bushes', 'trees']);
const unclassifiedBodies = new Set();
for (const o of scene.children) {
  const kind = kindOf(o, unclassifiedBodies);
  if (o.isMesh && o.layers.isEnabled(0) && (!o.material.transparent || o.name.endsWith('-blend')) && vegetation.has(kind)) {
    receiveSun(o.material, kind === 'grass', kind === 'trees' || kind === 'bushes');
  }
}
const hiddenNow = [];
function hideForDrawing() {
  if (Object.values(shown).every(Boolean)) return;
  const bodies = new Set(animals.list.map((a) => a.body));
  for (const o of scene.children) {
    const k = kindOf(o, bodies);
    if (k && !shown[k] && o.visible) { o.visible = false; hiddenNow.push(o); }
  }
}
function showAfterDrawing() { for (const o of hiddenNow) o.visible = true; hiddenNow.length = 0; }

// ---------- player and screen controls ----------
const ui = createUI(S, {
  onToggle(key) {
    cloudsOn.value = S.clouds ? 1 : 0; sun.castShadow = S.shadows; sun.shadow.needsUpdate = true;
    save();
  },
  onLight: changeLight,
  onRes() { resize(); save(); },
  onShow(kind, show) { shown[kind] = show; sun.shadow.needsUpdate = true; },
  onBench: () => startBench(),
});
const player = createPlayer(camera, renderer.domElement, ui);
function changeLight(look) {
  if (!setLook(look)) return;
  S.look = LOOK;
  save();
  const url = new URL(location.href);
  url.searchParams.set('look', LOOK);
  history.replaceState(history.state, '', url);
  applyLight();
  shadowAt.set(1e9, 0);
  sun.shadow.needsUpdate = true;
  sky.updateLook();
  trees.refreshLight();
  animals.refreshLight();
  for (const car of rally.cars) refreshCarLight(car);
  ui.syncLight();
  rally.syncMenu();
}

// ---------- driving modes ----------
const rally = createRally({ scene, camera, renderer, dom: renderer.domElement, coastPlayer: player, sunDir: SUN, solids: trees.solids, getAnimals: () => animals.list, calmHerd: (home, eye) => animals.setCalm(home, eye),
  onExit: exitDriving, getRes: () => S.res, setRes: (v) => { S.res = v; resize(); save(); ui.syncRes(); },
  getOpt: (k) => S[k], setOpt: (k, v) => { if (k === 'look') { changeLight(v); return; } S[k] = v; if (k === 'msaa') buildPipeline(); sun.castShadow = S.shadows; sun.shadow.needsUpdate = true; save(); document.querySelector(`.row[data-key="${k}"]`)?.setAttribute('aria-checked', v); } });
function openDriving(mode, jumpId) {
  ui.closeSettings();
  player.enabled = false;
  const ready = rally.enter(mode, jumpId);
  sun.shadow.needsUpdate = true;
  if (mode !== 'safari') return ready;
  // A direct sighting can start beside a herd which loads late in the list.
  return jumpId ? Promise.all([ready, animals.loaded]).then(() => rally.start(jumpId)) : rally.start();
}
function exitDriving() {
  const at = rally.exit(); player.enabled = true;
  if (at) player.place(at.x + Math.cos(at.h) * 2.5, at.z - Math.sin(at.h) * 2.5, undefined, at.h + Math.PI, -0.05, 'walk');
  sun.shadow.needsUpdate = true;
}
document.getElementById('driveBtn').addEventListener('click', () => openDriving('rally'));
document.getElementById('safariBtn').addEventListener('click', () => openDriving('safari'));
addEventListener('keydown', (e) => {
  if (!e.repeat && e.code === 'KeyV' && !(e.target.closest && e.target.closest('input, textarea'))) {
    if (rally.active) exitDriving();
    else openDriving('rally');
  }
});
// Open a scenic view with the place query parameter.
const PLACES = {
  kopje: [280, 383, 13, 268, 352, -0.32],
  baobab: [644, -151, 3.7, 650, -160, 0.14],
  acacia: [813.4, -33, 3.1, 820, -40, 0.09],
  palm: [-68, 147, 2.4, -65, 144, 0.07],
  // Optional last value is the downward angle from these elevated viewpoints.
  cape: [-1250, -1320, 74, -1560, -1490, -0.29],
  mesas: [702, -1194, 22, 648, -1350, -0.08],
  valley: [1515, 103, 12, 1467, 26, -0.18],
  estuary: [456, 1280, 65, 256, 1505, -0.32],
  dunes: [1010, 1778, 14, 1300, 1585, -0.16],
  spit: [-1185, 1710, 69, -1540, 1650, -0.27],
  sunset: [46, 250, 6.0, 1, 195], // across the lagoon toward the setting sun
  plain: [PLAIN_TREE[0] - 40, PLAIN_TREE[1] + 24, 3.0, PLAIN_TREE[0] + 4, PLAIN_TREE[1] + 2],        // [eye x, eye z, eye height over the ground, look-at x, z]
  waterhole: [WATERHOLE[0] - 14, WATERHOLE[1] - 84, 4.6, WATERHOLE[0] + 6, WATERHOLE[1] + 10],
};
function goPlace(name) {
  const p = PLACES[name]; if (!p) return;
  // the eye is never lower than the same height over the spot looked at, so a rise in between cannot hide it
  const y = Math.max(heightJ(p[0], p[1]), heightJ(p[3], p[4])) + p[2];
  player.place(p[0], p[1], y, Math.atan2(-(p[3] - p[0]), -(p[4] - p[1])), p[5] ?? (name === 'waterhole' ? -0.1 : -0.05), 'fly');
}
window.__goPlace = goPlace;
const query = new URLSearchParams(location.search);
const lightView = history.state?.lightView;
if (lightView) {
  history.replaceState(null, '');
  player.place(...lightView);
} else {
  goPlace(query.get('place'));
  if (query.has('fly')) player.enterFly();
}
if (query.has('jump')) {
  try { await openDriving('jump', query.get('jump')); }
  catch (error) { window.bootError(); throw error; }
}
else if (query.has('rally')) await openDriving('rally');
else if (query.has('bluey')) await openDriving('bluey');
else if (query.has('drive')) { openDriving(); if (query.get('drive') === 'go') await rally.start(); }
else if (query.has('safari')) await openDriving('safari', query.get('safari'));
bootStep.textContent = 'Preparing the view…';
ui.bindGrassLooks(grass);

function resize() {
  const w = innerWidth, h = innerHeight;
  const full = Math.min(devicePixelRatio, 2, Math.sqrt(3.2e6 / (w * h)));   // "Full" capped at ~3.2 M pixels
  const fhd = Math.min(devicePixelRatio, Math.max(1, 1080 / Math.min(w, h)));   // "FHD": short side about 1080 pixels
  const pr = S.res === 3 ? fhd : S.res === 4 ? devicePixelRatio : Math.max(1, full);   // "Native": every screen pixel
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  camera.aspect = w / h; camera.fov = h > w ? 72 : 60; camera.updateProjectionMatrix();
  if (typeof rally !== 'undefined') rally.setBaseFov(camera.fov);
}
addEventListener('resize', resize); resize();

// ---------- post (SMAA edge smoothing) ----------
const pipeline = new THREE.RenderPipeline(renderer);
pipeline.outputColorTransform = false;
// Thin grass blades are narrower than a pixel, and SMAA alone cannot smooth that (owner 2026-12-10 "grass is pixelated"),
// so the picture is also drawn with 4 samples per pixel. S.msaa turns it off (Visuals > Smooth edges).
// Sample the existing smoothing result only at the edges during fast driving.
// No extra scene render, intermediate target, or blur over the car and road.
const streak = uniform(0);
function buildPipeline() {
  const smooth = smaa(renderOutput(pass(scene, camera, { samples: S.msaa ? 4 : 0 })));
  const image = smooth.getTextureNode();
  pipeline.outputNode = Fn(() => {
    const p = uv(), ray = p.sub(vec2(0.5, 0.41));
    const color = smooth.toVar();
    If(streak.greaterThan(0.001), () => {
      const mask = smoothstep(0.16, 0.49, ray.x.abs()).mul(smoothstep(0.19, 0.62, p.y));
      If(mask.greaterThan(0.012), () => {
        const shift = ray.mul(mask).mul(streak);
        const tap = f => image.sample(p.sub(shift.mul(f))).level(0);
        color.assign(color.mul(0.28).add(tap(0.25).mul(0.24)).add(tap(0.5).mul(0.2))
          .add(tap(0.75).mul(0.16)).add(tap(1).mul(0.12)));
      });
    });
    return color;
  })();
  pipeline.needsUpdate = true;
}
buildPipeline();

// ---------- speed test: 12 s over the map on a fixed circle, then 12 s walking ----------
let bench = null;
function startBench() {
  bench = { t: 0, times: [] };
  player.place(0, 0, heightJ(0, 0) + 60, 0, -0.3, 'fly');
}
function benchStep(dt, ms) {
  bench.t += dt; bench.times.push(ms);
  const a = bench.t * 0.25;
  if (bench.t < 12) player.place(Math.cos(a) * 300, Math.sin(a) * 300, heightJ(Math.cos(a) * 300, Math.sin(a) * 300) + 60, -a, -0.3);
  else player.place(120 + Math.cos(a) * 60, Math.sin(a) * 60, undefined, -a, -0.05, bench.t < 12.1 ? 'walk' : undefined);
  if (bench.t > 24) {
    const ts = bench.times.slice(10).sort((x, y) => x - y), avg = ts.reduce((x, y) => x + y, 0) / ts.length;
    ui.benchDone(`${new Date().toLocaleTimeString()}  ${backendName}  ${renderer.domElement.width}x${renderer.domElement.height}: avg ${(1000 / avg).toFixed(0)} fps, slowest 1% ${ts[Math.floor(ts.length * 0.99)].toFixed(1)} ms, worst ${ts[ts.length - 1].toFixed(1)} ms`);
    bench = null;
  }
}

// ---------- loop ----------
const shadowAt = new THREE.Vector2(1e9, 0); let shadowBox = 140;
let lastSunShadow = -Infinity;
const lightRight = new THREE.Vector3(), lightUp = new THREE.Vector3();
let last = performance.now(), frames = 0, acc = 0, lastStats = 0;
window.__savanna = { camera, player, heightJ, scene, animals, rally, STAGE, SAFARI, grass, trees, rocks };
window.__renderer = renderer;
renderer.setAnimationLoop(() => {
  const now = performance.now(), ms = now - last; last = now;
  const dt = Math.min(ms / 1000, 1 / 20);
  // updateCam needs a loaded vehicle. Never render from (0, 0, 0) below the terrain.
  if (rally.active && !rally.car) player.update(0);
  if (bench) benchStep(dt, ms); else if (rally.active) rally.update(dt); else player.update(dt);

  // the haze moves back as the camera rises, so zooming out still shows the land
  { const up = Math.max(0, player.aboveGround); scene.fog.near = coastFogNear + up * 1.2; scene.fog.far = coastFogFar + up * 3.5; }
  ground.update(camera, rally.active && S.shadows ? rally.car : null);
  rally.updateStageProps(camera);
  rocks.update(camera, scene.fog.far);
  sea.update(camera);
  trees.update(camera, S.trees, S.shadows);
  animals.update(camera, S.animals, dt * rally.timeScale, rally.active ? rally.cars : null, rally.safariHerds);
  grass.update(camera, S.grass && shown.grass, now / 1000, {
    mode: rally.active && !rally.freeCamera ? 'walk' : player.mode, aboveGround: player.aboveGround,
    car: rally.active ? rally.car : null, shadows: S.shadows, animals: shown.animals ? animals.list : [],
    watch: rally.active && !rally.freeCamera ? rally.watchLine : null,
  });
  sky.update(camera, now / 1000);

  // Keep a fixed scale through bumps in the road. Moving the light by whole
  // shadow pixels keeps the same part of each crown lit as the camera advances.
  const wanted = Math.min(520, 140 + Math.max(0, player.aboveGround) * 2.2);
  const resizeShadow = Math.abs(wanted - shadowBox) > shadowBox * 0.12;
  if (resizeShadow) shadowBox = wanted;
  const box = shadowBox, hop = Math.max(4, Math.round(box / 35));
  const sx = Math.round(camera.position.x / hop) * hop, sz = Math.round(camera.position.z / hop) * hop;
  if (resizeShadow || sx !== shadowAt.x || sz !== shadowAt.y) {
    shadowAt.set(sx, sz);
    const reach = 300 + box * 2.6;
    Object.assign(sun.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: 10, far: reach * 2 });
    sun.shadow.camera.updateProjectionMatrix();
    const aim = sun.target.position.set(sx, heightJ(sx, sz), sz);
    const texel = 2 * box / sun.shadow.mapSize.x;
    lightRight.set(SUN.z, 0, -SUN.x).normalize();
    lightUp.crossVectors(SUN, lightRight);
    for (const axis of [lightRight, lightUp]) {
      const projected = aim.dot(axis);
      aim.addScaledVector(axis, Math.round(projected / texel) * texel - projected);
    }
    sun.position.copy(aim).addScaledVector(SUN, reach);
    sun.target.updateMatrixWorld(); sun.shadow.needsUpdate = true;
  }
  // Moving cars need fresh shadows, and so does swaying grass beside a standing car: redrawn nine times a second its
  // shadows jumped (owner 2026-12-15). Without grass the same map can cover several frames at a standstill.
  if (rally.active && !rally.parkedAtSighting) {
    const moving = rally.cars.some(c => Math.abs(c.vx) + Math.abs(c.vz) > 0.3 || Math.abs(c.vy) > 0.3);
    if (moving || (S.grass && shown.grass) || now - lastSunShadow > 112) sun.shadow.needsUpdate = true;
  }
  if (sun.shadow.needsUpdate) lastSunShadow = now;

  const depth = sun.castShadow && sun.shadow.map?.depthTexture;
  sunDepth.value = depth || emptyDepth;
  hasDepth.value = depth ? 1 : 0;
  if (rally.active) rally.flush();   // new tyre marks into their picture before the ground reads it
  hideForDrawing();
  updateHerdShade(now);
  streak.value = rally.blur;
  if (S.aa) pipeline.render(); else renderer.render(scene, camera);
  showAfterDrawing();
  if (boot.isConnected) {
    boot.remove();
    window.removeEventListener('error', window.bootError);
    window.removeEventListener('unhandledrejection', window.bootError);
  }
  frames++; acc += ms;
  if (now - lastStats > 500) {
    const info = renderer.info.render;
    rally.setFps(1000 / (acc / frames));
    ui.stats(`<b>${(1000 / (acc / frames)).toFixed(0)} fps</b> &nbsp;${(acc / frames).toFixed(1)} ms<br>` +
      `${backendName} &nbsp;${renderer.domElement.width}x${renderer.domElement.height}<br>` +
      `Draw calls ${info.drawCalls} &nbsp;Triangles ${(info.triangles / 1000).toFixed(0)}k<br>` +
      `Animals drawn ${animals.drawn} (${animals.count} loaded)<br>` +
      `Map totals · Trees ${trees.trees}, bushes ${trees.bushes}, rocks ${trees.rocks}<br>` +
      `Rally stage ${(STAGE.L / 1000).toFixed(2)} km, ${STAGE.jumps.length} jumps`);
    frames = 0; acc = 0; lastStats = now;
  }
});
