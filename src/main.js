// Savanna World: for now one 1 km x 1 km piece of savanna coast, to walk and look over.
import * as THREE from 'three/webgpu';
import { pass, renderOutput } from 'three/tsl';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { heightJ, cloudsOn, PLAIN_TREE, WATERHOLE } from './world/coast.js';
import { createGround } from './world/ground.js';
import { createSea } from './world/sea.js';
import { createTrees } from './world/trees.js';
import { createGrass } from './world/grass.js';
import { createAnimals } from './world/animals.js';
import { createSky, HAZE } from './world/sky.js';
import { createPlayer } from './player.js';
import { createUI } from './ui.js';
import { K, DAY } from './world/look.js';
import { createRally } from './rally/rally.js';
import { STAGE, SAFARI } from './world/coast.js';

const S = Object.assign({ day: true, shadows: true, clouds: true, trees: true, grass: true, animals: true, aa: true, msaa: !matchMedia('(pointer: coarse)').matches, res: 2 },   // msaa: on for PCs, off for phones (it costs about a quarter of the speed)
  JSON.parse(localStorage.getItem('savannaSettings') || '{}'));
if (![2, 3, 4].includes(S.res)) S.res = 2;   // 0.75x and 1x were removed (owner 2026-12-09)
S.day = DAY;   // the light in use on this page (world/look.js); changing it saves and reloads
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
scene.background = new THREE.Color(HAZE);
// Midday keeps the haze too (owner 2026-12-10: "you removed the atmospheric vibe"): far trees pale into the blue air
const COAST_FOG_NEAR = K(65, 85), COAST_FOG_FAR = K(660, 1050);
scene.fog = new THREE.Fog(HAZE, COAST_FOG_NEAR, COAST_FOG_FAR);
const camera = new THREE.PerspectiveCamera(60, 1, 0.2, 14000);

// warm, fairly low sun
const SUN = new THREE.Vector3(-0.62, K(0.40, 0.98), 0.6).normalize();   // Midday: a high sun, short shadows
scene.add(new THREE.HemisphereLight(K('#b4cde8', '#d4e9ff'), K('#806c57', '#c49a4c'), K(0.76, 0.9)));
const sun = new THREE.DirectionalLight(K('#ffd5a4', '#fff3d8'), K(2.52, 2.6));
sun.castShadow = S.shadows;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, near: 10, far: 1600 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.25; sun.shadow.radius = 1.5;
sun.shadow.autoUpdate = false;
sun.shadow.camera.layers.enable(1);   // local blade casters are visible only to the sun
scene.add(sun, sun.target);

// ---------- world ----------
const ground = createGround(scene);
const sea = createSea(scene, SUN);
const grass = createGrass(scene, renderer, SUN, { maxStorageBytes });
const [trees, sky] = await Promise.all([createTrees(scene, SUN), createSky(scene, renderer, SUN)]);
const animals = createAnimals(scene, SUN, { phone: matchMedia('(pointer: coarse)').matches });   // loads in the background
cloudsOn.value = S.clouds ? 1 : 0;

// ---------- debug: hide one kind of thing (Settings > Debug), only for drawing, so each part's own update is untouched ----------
const shown = { grass: true, rocks: true, water: true, animals: true, trees: true, bushes: true };
const kindOf = (o, bodies) => bodies.has(o) || o.name === 'flat-shadow-alpha' ? 'animals'
  : o.name.startsWith('grass') ? 'grass' : o.name.startsWith('sea') ? 'water'
  : /^rock\d/.test(o.name) ? 'rocks' : /^bush\d/.test(o.name) ? 'bushes'
  : o.isInstancedMesh && o.name.includes('-') ? 'trees' : null;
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
    if (key === 'day') { save(); reloadForLight(); return; }
    cloudsOn.value = S.clouds ? 1 : 0; sun.castShadow = S.shadows; sun.shadow.needsUpdate = true;
    save();
  },
  onRes() { resize(); save(); },
  onShow(kind, show) { shown[kind] = show; sun.shadow.needsUpdate = true; },
  onBench: () => startBench(),
});
const player = createPlayer(camera, renderer.domElement, ui);
// The light is built into the colours when the page loads, so changing it reloads the page (staying in the car if driving).
function reloadForLight() { location.search = rally.active ? '?drive' : ''; }

// ---------- rally mode: the Drive button (or V) puts a car on the stage; again to walk where the car stopped ----------
const rally = createRally({ scene, camera, renderer, dom: renderer.domElement, coastPlayer: player, sunDir: SUN, solids: trees.solids, getAnimals: () => animals.list, soloHerd: (home) => animals.setSolo(home), calmHerd: (home, eye) => animals.setCalm(home, eye),
  onExit: () => toggleDrive(), getRes: () => S.res, setRes: (v) => { S.res = v; resize(); save(); ui.syncRes(); },
  getOpt: (k) => S[k], setOpt: (k, v) => { S[k] = v; if (k === 'day') { save(); reloadForLight(); return; } if (k === 'msaa') buildPipeline(); sun.castShadow = S.shadows; sun.shadow.needsUpdate = true; save(); document.querySelector(`.row[data-key="${k}"]`)?.setAttribute('aria-checked', v); },
  openGrassEditor: (onClose) => ui.openGrassEditor(onClose) });
const driveBtn = document.getElementById('driveBtn');
function toggleDrive() {
  if (rally.active) {
    const at = rally.exit(); player.enabled = true;
    if (at) player.place(at.x + Math.cos(at.h) * 2.5, at.z - Math.sin(at.h) * 2.5, undefined, at.h + Math.PI, -0.05, 'walk');
    driveBtn.textContent = 'Drive';
  } else { player.enabled = false; rally.enter(); driveBtn.textContent = 'Walk'; }
  sun.shadow.needsUpdate = true;
}
driveBtn.addEventListener('click', toggleDrive);
addEventListener('keydown', (e) => { if (e.code === 'KeyV' && !(e.target.closest && e.target.closest('input, textarea'))) toggleDrive(); });
// ?place=plain or ?place=waterhole opens at one of the two picture places (docs/safari-ref), looking at it
const PLACES = {
  plain: [PLAIN_TREE[0] - 40, PLAIN_TREE[1] + 24, 3.0, PLAIN_TREE[0] + 4, PLAIN_TREE[1] + 2],        // [eye x, eye z, eye height over the ground, look-at x, z]
  waterhole: [WATERHOLE[0] - 14, WATERHOLE[1] - 84, 4.6, WATERHOLE[0] + 6, WATERHOLE[1] + 10],
};
function goPlace(name) {
  const p = PLACES[name]; if (!p) return;
  // the eye is never lower than the same height over the spot looked at, so a rise in between cannot hide it
  const y = Math.max(heightJ(p[0], p[1]), heightJ(p[3], p[4])) + p[2];
  player.place(p[0], p[1], y, Math.atan2(-(p[3] - p[0]), -(p[4] - p[1])), name === 'waterhole' ? -0.1 : -0.05, 'fly');
}
window.__goPlace = goPlace;
goPlace(new URLSearchParams(location.search).get('place'));
if (/[?&]drive/.test(location.search)) { toggleDrive(); if (/[?&]drive=go/.test(location.search)) rally.start(); }
else if (/[?&]safari/.test(location.search)) { toggleDrive(); rally.startSafari(); }   // straight into the Safari ride
ui.grassEditor(grass.controls, grass.defaults);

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
const buildPipeline = () => { pipeline.outputNode = smaa(renderOutput(pass(scene, camera, { samples: S.msaa ? 4 : 0 }))); pipeline.needsUpdate = true; };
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
let last = performance.now(), frames = 0, acc = 0, lastStats = 0;
window.__savanna = { camera, player, heightJ, scene, animals, rally, STAGE, SAFARI, grass, trees };
window.__renderer = renderer;
renderer.setAnimationLoop(() => {
  const now = performance.now(), ms = now - last; last = now;
  const dt = Math.min(ms / 1000, 1 / 20);
  if (bench) benchStep(dt, ms); else if (rally.active) rally.update(dt); else player.update(dt);

  // the haze moves back as the camera rises, so zooming out still shows the land
  { const up = Math.max(0, player.aboveGround); scene.fog.near = COAST_FOG_NEAR + up * 1.2; scene.fog.far = COAST_FOG_FAR + up * 3.5; }
  trees.update(camera, S.trees);
  grass.update(camera, S.grass, now / 1000, { mode: rally.active && !rally.freeCamera ? 'walk' : player.mode, aboveGround: player.aboveGround, car: rally.active ? rally.car : null, shadows: S.shadows });
  animals.update(camera, S.animals, dt, rally.active ? rally.cars : null);
  sky.update(camera, now / 1000);

  // the shadow box follows the camera and grows as it rises, so trees keep their shadows from the air;
  // redrawn when the camera has moved a little (trees do not move)
  const box = Math.min(520, 140 + Math.max(0, player.aboveGround) * 2.2), hop = Math.max(4, Math.round(box / 35));
  const sx = Math.round(camera.position.x / hop) * hop, sz = Math.round(camera.position.z / hop) * hop;
  // while driving the car moves every frame, so its shadow is redrawn every frame
  if (rally.active || sx !== shadowAt.x || sz !== shadowAt.y || Math.abs(box - shadowBox) > shadowBox * 0.12) {
    shadowAt.set(sx, sz); shadowBox = box;
    // The low sun stretches the box about twice as long on the ground, so its depth must grow with it: with a fixed
    // 800 m the far side of a big box (seen from the air) lay past the end and showed as a dark strip.
    const reach = 300 + box * 2.6;
    Object.assign(sun.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: 10, far: reach * 2 }); sun.shadow.camera.updateProjectionMatrix();
    const gy = heightJ(sx, sz);
    sun.target.position.set(sx, gy, sz); sun.position.set(sx + SUN.x * reach, gy + SUN.y * reach, sz + SUN.z * reach);
    sun.target.updateMatrixWorld(); sun.shadow.needsUpdate = true;
  }

  if (rally.active) rally.flush();   // new tyre marks into their picture before the ground reads it
  hideForDrawing();
  if (S.aa) pipeline.render(); else renderer.render(scene, camera);
  showAfterDrawing();
  frames++; acc += ms;
  if (now - lastStats > 500) {
    const info = renderer.info.render;
    rally.setFps(1000 / (acc / frames));
    ui.stats(`<b>${(1000 / (acc / frames)).toFixed(0)} fps</b> &nbsp;${(acc / frames).toFixed(1)} ms<br>` +
      `${backendName} &nbsp;${renderer.domElement.width}x${renderer.domElement.height}<br>` +
      `Draw calls ${info.drawCalls} &nbsp;Triangles ${(info.triangles / 1000).toFixed(0)}k<br>` +
      `Trees ${trees.trees}, bushes ${trees.bushes}, rocks ${trees.rocks}, animals ${animals.count}, grass ${S.grass ? 'WebGPU' : 'off'}<br>` +
      `Rally stage ${(STAGE.L / 1000).toFixed(2)} km, ${STAGE.jumps.length} jumps`);
    frames = 0; acc = 0; lastStats = now;
  }
});
