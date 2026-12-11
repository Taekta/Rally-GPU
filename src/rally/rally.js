// Rally mode: drive the stage carved into the coast (world/stage.js) in any of the Driftline Rally cars.
// Owns its cars, camera, controls, timing, menus, HUD and the wheel effects (tyre tracks, dust, spray).
// Menus, HUD, touch buttons and cameras follow Driftline Rally's own (game/index.html and main.js there), so both games play the same.
import * as THREE from 'three/webgpu';
import './rally.css';
import { heightJ, STAGE as ROAD, SAFARI } from '../world/coast.js';
let STAGE = ROAD;   // the track in use: the rally stage, or the Safari bush track (pickTrack below)
import { HW } from '../world/stage.js';
import { grassCoverAt } from '../world/grass.js';
import { VMAX, SURF, EDGE, loadTemplate, makeCar, removeCar, placeOnTrack, stepCar, collideCar, collideCars, solidGrid, updateProgress, aiDrive, syncCar, wrapA, useTrack } from './car.js';
import { createDust } from './dust.js';
import { createRuts } from './ruts.js';
import { createAudio } from './audio.js';
import { createStageProps } from './stage-props.js';

const H = 1 / 120;   // physics step
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = (t) => { if (t == null) return '--:--.--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
const SPLASH = new THREE.Color('#e8f6fa'), RIVAL_PAINT = ['#d83a2e', '#2f6fd8', '#f2b01e'], DOT = ['#ffffff', '#d83a2e', '#2f6fd8', '#f2b01e'];
const BASE = import.meta.env.BASE_URL;
const MOBILE = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;

// Camera views, as in Driftline: Rally (drag to look, swings back), the two overhead ones use the drag bar on the right for their angle.
const VIEWS = [{ name: 'Rally', cam: 'rally' }, { name: 'Overhead, higher', cam: 'rot', dist: 1.7 }, { name: 'Chase', cam: 'chase', ct: 25 }, { name: 'Chase, low', cam: 'chase', ct: 12 },
  { name: 'Cinematic', cam: 'cine' }, { name: 'Side', cam: 'side' }, { name: 'Overhead', cam: 'rot', dist: 1 }];
const TILT_MIN = 25, TILT_MAX = 80, SPEED_CLOSE = 0.4, SPEED_FOV = 16, SPEED_SHAKE = 0.7, SPEED_TILT = 14;
const RALLY_YAW = 0, RALLY_PITCH = Math.PI / 6, PITCH_MIN = Math.PI / 9, PITCH_MAX = 1.28, RALLY_RECENTER_RATE = 1.1;
const RALLY_DISTANCE = { minimum: 10.2, vehicle: 1.85, speed: 2.4 }, RALLY_CLOSE_DISTANCE = { minimum: 7.8, vehicle: 1.48, speed: 1.8 };
const SIDE_A = 1.15, SIDE_D = 10, SIDE_UP = 2.6, CINE = { fill: 0.6, distAmp: 0.12, el: 22, elAmp: 6, side: 1.2, swing: 0.22 };
const MENU_SPIN = 0.22, MENU_FOV = 34, MENU_FOV_PORTRAIT = 46;
const SKILL = [[0.74, 0.8], [0.86, 0.9], [0.95, 1.0]];

const HTML = `
<div id="rHud" hidden>
  <div class="tl"><div id="rPos">1<small>/4</small></div><div id="rLap">LAP 1/3</div></div>
  <div class="tc"><div id="rSpd">0</div><small>KM/H</small><div id="rSurf"></div></div>
  <div class="tr"><div id="rTime">0:00.00</div><div id="rBest">BEST --</div><canvas id="rMap" width="208" height="208"></canvas><div id="rFps">-- FPS</div></div>
  <div id="rWrong" hidden>WRONG WAY</div>
</div>
<div id="rBtns" hidden><button id="rPauseB" aria-label="Pause">II</button><button id="rFix" aria-label="Back on road" title="Back on road">&#8635;</button><button id="rCog" aria-label="Visual settings" title="Visual settings"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button><button id="rFreeCam" aria-label="Free camera" title="Free camera (F)">Free<br>cam</button></div>
<div id="rSafari" hidden>
  <div class="sbtns"><button id="rHold" aria-pressed="false">Stop</button><button id="rSelf" aria-pressed="false">Drive</button><button id="rPhoto">Photo</button></div>
</div>
<div id="rFlash"></div>
<div id="rFreeHud" hidden>
  <button id="rFreeDone">Back to car</button>
  <p class="mouse-hint">Drag to look · WASD to move · Q / E to change height</p>
  <p class="touch-hint">Drag to look · Stick to move · Pinch to zoom</p>
</div>
<div id="rTilt" hidden aria-label="Camera angle: drag up or down"><i></i></div>
<div id="rTouch" hidden>
  <div><button data-k="l" aria-label="Steer left">&#9664;</button><button data-k="r" aria-label="Steer right">&#9654;</button></div>
  <div><button data-k="b" aria-label="Brake">BRAKE</button><button data-k="g" id="rGas" aria-label="Accelerate">GAS</button></div>
</div>
<div id="rCount" hidden></div>
<div id="rMenu" hidden>
  <h1>Savanna <span>Rally</span></h1>
  <p class="sub">Loose-surface racing on the savanna coast. Gravel, sand, a river ford and five jumps.</p>
  <div class="scr" data-scr="home">
    <div class="grp"><div class="lbl">Race</div>
      <div class="seg big" data-k="mode"><button data-v="cpu">vs CPU</button><button data-v="solo">Solo</button><button data-v="free">Explore</button><button data-v="safari">Safari</button></div></div>
    <button class="navb" data-to="set">Settings</button>
    <button class="navb" id="rWalk">Walk the savanna</button>
  </div>
  <div class="scr" data-scr="where" hidden>
    <div class="grp"><div class="lbl">Track <b id="rBestLbl"></b></div>
      <div class="track"><i></i><span><b>Savanna Loop</b><small>${(ROAD.L / 1000).toFixed(2)} km · ${ROAD.jumps.length} jumps · gravel, sand, ford, salt pan</small></span></div></div>
    <div class="grp" id="rLapsGrp"><div class="lbl">Laps</div>
      <div class="seg" data-k="laps"><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button><button data-v="5">5</button></div></div>
    <div class="row2" id="rCpuRow">
      <div class="grp"><div class="lbl">Rivals</div>
        <div class="seg" data-k="rivals"><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button></div></div>
      <div class="grp"><div class="lbl">Skill</div>
        <div class="seg" data-k="skill"><button data-v="0">Easy</button><button data-v="1">Med</button><button data-v="2">Hard</button></div></div>
    </div>
    <div class="nav"><button class="navb" data-to="home">Back</button><button class="navb main" data-to="car">Next</button></div>
  </div>
  <div class="scr" data-scr="car" hidden>
    <div class="grp"><div class="lbl">Car</div>
      <button id="rCarCard" aria-label="Open the garage"><img id="rCarImg" alt=""><span><b id="rCarName"></b><i id="rCarCls"></i></span><em>Garage</em></button></div>
    <button id="rGo">Start race</button>
    <div class="nav"><button class="navb" data-to="where">Back</button></div>
  </div>
  <div class="scr" data-scr="set" hidden>
    <div class="grp"><div class="lbl">Handling</div>
      <div class="seg" data-k="handling"><button data-v="0">Arcade</button><button data-v="1">Rally</button></div></div>
    <div class="grp"><div class="lbl">Sound</div>
      <div class="seg" data-k="sound"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
    <div class="grp"><div class="lbl">Sharpness</div>
      <div class="seg" data-k="res"><button data-v="2">Normal</button><button data-v="3">High</button><button data-v="4">Ultra</button></div></div>
    <div class="row2">
      <div class="grp"><div class="lbl">Grass</div>
        <div class="seg" data-k="grass"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
      <div class="grp"><div class="lbl">Shadows</div>
        <div class="seg" data-k="shadows"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
      <div class="grp"><div class="lbl">Light</div>
        <div class="seg" data-k="day"><button data-v="1">Midday</button><button data-v="0">Evening</button></div></div>
    </div>
    <div class="grp"><div class="lbl">Show FPS</div>
      <div class="seg" data-k="fps"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
    <button class="navb" id="rGrassEd">Grass editor</button>
    <div class="nav"><button class="navb main" data-to="home">Done</button></div>
  </div>
  <div class="keys">Arrows or WASD to drive. Space brakes. R resets. C changes camera. F flies. P pauses. M map.<br><span id="rCredit"></span></div>
</div>
<div id="rGarage" hidden>
  <div class="ghead"><h2>Garage</h2><button id="rGDone">Done</button></div>
  <div class="seg gtabs" id="rGTabs"></div>
  <div id="rGGrid"></div>
</div>
<div id="rResult" class="dlg" hidden><div>
  <h2 id="rRTitle">Finished</h2><ol id="rRList"></ol><p class="note" id="rRNote"></p>
  <div class="seg"><button id="rAgain" data-main>Race again</button><button id="rRMenu">Menu</button></div>
</div></div>
<div id="rPause" class="dlg" hidden><div>
  <h2>Paused</h2>
  <div id="rSeen"><div class="lbl" id="rSeenLbl">Animals seen</div><ul id="rSpotList" aria-label="Animals seen"></ul></div>
  <div class="seg"><button id="rResume" data-main>Resume</button><button id="rRestart">Restart</button><button id="rPMenu">Menu</button></div>
  <div class="seg"><button id="rCamB">Change view</button><button id="rPFreeCam">Free camera</button><button id="rPVis">Visuals</button></div>
  <div class="seg"><button id="rPCar">Change car</button><button id="rBack">Back on road</button><button id="rSnd">Sound</button></div>
  <div id="rRallyCam" class="seg"><button id="rCamClose" aria-pressed="false">Close camera</button><button id="rCamReset">Reset camera angle</button></div>
</div></div>
<div id="rVis" class="dlg" hidden><div>
  <h2>Visuals</h2>
  <div class="grp"><div class="lbl">Sharpness</div>
    <div class="seg" data-k="res"><button data-v="2">Normal</button><button data-v="3">High</button><button data-v="4">Ultra</button></div></div>
  <div class="row2">
    <div class="grp"><div class="lbl">Grass</div>
      <div class="seg" data-k="grass"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
    <div class="grp"><div class="lbl">Shadows</div>
      <div class="seg" data-k="shadows"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
    <div class="grp"><div class="lbl">Light</div>
      <div class="seg" data-k="day"><button data-v="1">Midday</button><button data-v="0">Evening</button></div></div>
  </div>
  <div class="row2">
    <div class="grp"><div class="lbl">Smooth edges</div>
      <div class="seg" data-k="msaa"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
    <div class="grp"><div class="lbl">Show FPS</div>
      <div class="seg" data-k="fps"><button data-v="1">On</button><button data-v="0">Off</button></div></div>
  </div>
  <div class="seg"><button id="rVGrass">Grass editor</button><button id="rVDone" data-main>Done</button></div>
</div></div>
<div id="rBig" hidden><canvas width="1024" height="1024"></canvas><p>Red: jumps  -  Tap to close</p></div>
<div id="rToast"></div>`;

export function createRally({ scene, camera, renderer, dom, coastPlayer, sunDir, solids, onExit = () => {}, getRes = () => 2, setRes = () => {}, getOpt = () => true, setOpt = () => {}, openGrassEditor = null, getAnimals = () => [], soloHerd = () => {}, calmHerd = () => {} }) {
  const S = Object.assign({ car: 'impreza', view: 0, camTilt: 59, mode: 'cpu', rivals: 3, skill: 1, laps: 3, handling: 1, mute: false, rallyClose: false, fps: 1 },
    JSON.parse(localStorage.getItem('rallySettings') || '{}'));
  if ('arcade' in S) { S.handling = S.arcade ? 0 : 1; delete S.arcade; }
  if (typeof S.view !== 'number' || S.view >= VIEWS.length) S.view = 0;
  const save = () => localStorage.setItem('rallySettings', JSON.stringify(S));
  const best = JSON.parse(localStorage.getItem('rallyBest') || '{}');   // car id -> best lap (s)
  const dust = createDust(scene, sunDir), ruts = createRuts(), audio = createAudio();
  const props = createStageProps(scene);
  const allSolids = [...solids, ...props.solids], grid = solidGrid(allSolids);
  let cars = [], player = null, active = false, state = 'off', count = 0, raceT = 0, lapStart = 0, acc = 0, loadId = 0, resultT = 0;
  let freeCamera = false, freeCameraOpener = null, rallyFovOffset = 0;
  const rallyCameraPosition = new THREE.Vector3(), rallyCameraRotation = new THREE.Quaternion();
  let catalog = [];
  const catalogP = fetch(BASE + 'cars/cars.json').then((r) => r.json()).then((l) => (catalog = l)).catch(() => []);
  const tplCache = new Map();
  const tplOf = (c) => { if (!tplCache.has(c.id)) tplCache.set(c.id, loadTemplate(BASE + c.file).catch((e) => { tplCache.delete(c.id); throw e; })); return tplCache.get(c.id); };

  const root = document.createElement('div'); root.id = 'rally'; root.innerHTML = HTML; document.body.append(root);
  const $ = (id) => document.getElementById(id);
  const toast = (t, ms = 1800) => { const e = $('rToast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), ms); };
  const show = (id, on) => { $(id).hidden = !on; };

  // ---------- touch buttons (pointer capture, so a thumb sliding off does not drop the button) ----------
  const touch = { l: 0, r: 0, g: 0, b: 0 };
  $('rTouch').querySelectorAll('button').forEach((el) => {
    const k = el.dataset.k;
    const on = (e) => { e.preventDefault(); touch[k] = 1; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ } };
    const off = () => { touch[k] = 0; el.classList.remove('on'); };
    el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off); el.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  const keys = new Set();
  addEventListener('keydown', (e) => {
    if (!active || (e.target.closest && e.target.closest('input, textarea'))) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (freeCamera) {
      if (!e.repeat && (e.code === 'KeyF' || e.code === 'Escape')) endFreeCamera();
      return;
    }
    if (e.code === 'KeyF' && !e.repeat) {
      startFreeCamera($(state === 'pause' ? 'rPFreeCam' : 'rFreeCam'));
      return;
    }
    keys.add(e.code);
    const racing = state === 'race' || state === 'count' || state === 'done';
    if (e.code === 'Space' && safariOn() && !e.repeat) photo();
    if (e.code === 'KeyR' && racing) respawn();
    if (e.code === 'KeyC' && state !== 'menu') cycleCam();
    if (e.code === 'KeyM' && state !== 'menu') toggleBig();
    if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
    if (e.code === 'Enter' && state === 'menu' && !$('rMenu').hidden) startRace();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // ---------- menu: home (race mode) -> where (laps, rivals) -> car + Start; Settings from home ----------
  function menuScreen(n) { root.querySelectorAll('#rMenu .scr').forEach((s) => { s.hidden = s.dataset.scr !== n; }); }
  root.querySelectorAll('#rMenu .navb[data-to]').forEach((b) => b.addEventListener('click', () => menuScreen(b.dataset.to)));
  const getK = (k) => (k === 'sound' ? (S.mute ? 0 : 1) : k === 'res' ? getRes() : k === 'grass' || k === 'shadows' || k === 'msaa' || k === 'day' ? (getOpt(k) ? 1 : 0) : S[k]);
  function syncMenu() {
    root.querySelectorAll('.seg[data-k]').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(String(getK(seg.dataset.k)) === b.dataset.v))));
    $('rCpuRow').hidden = S.mode !== 'cpu'; $('rLapsGrp').hidden = S.mode === 'free' || S.mode === 'safari';
    $('rGo').textContent = S.mode === 'cpu' ? 'Start race' : S.mode === 'free' ? 'Start exploring' : S.mode === 'safari' ? 'Start safari' : 'Start solo run';
    $('rBestLbl').textContent = best[S.car] ? 'Best lap ' + fmt(best[S.car]) : '';
  }
  root.querySelectorAll('.seg[data-k]').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const k = seg.dataset.k, v = b.dataset.v;
    if (k === 'sound') { S.mute = v === '0'; audio.setMuted(S.mute); }
    else if (k === 'res') setRes(+v);
    else if (k === 'grass' || k === 'shadows' || k === 'msaa' || k === 'day') setOpt(k, v === '1');
    else S[k] = k === 'mode' ? v : +v;
    if (k === 'handling') for (const c of cars) if (!c.isAI) c.arcade = S.handling === 0;
    save(); syncMenu(); document.body.classList.toggle('rshowfps', !!S.fps);
    if (k === 'mode') menuScreen('where');
    if (k === 'mode' || k === 'rivals') setupCars();
  }));
  $('rGo').onclick = () => startRace();
  $('rWalk').onclick = () => onExit();
  $('rCarCard').onclick = () => openGarage(true);
  $('rGrassEd').onclick = () => { if (!openGrassEditor) return; show('rMenu', false); openGrassEditor(() => { if (state === 'menu') show('rMenu', true); }); };
  document.body.classList.toggle('rshowfps', !!S.fps);
  // The garage also opens from the Pause sheet (owner 2026-12-10: "there's no car picker" on the Safari screen).
  // Safari and Explore carry on from the same spot with the new car (loadCars keeps the place); a race starts again.
  let gPause = null;
  $('rPCar').onclick = () => { if (state !== 'pause') return; gPause = S.car; show('rPause', false); openGarage(true); };
  $('rGDone').onclick = async () => {
    const was = gPause; gPause = null; openGarage(false);
    if (state !== 'pause' || was === null) return;
    if (S.car !== was && S.mode !== 'safari' && S.mode !== 'free') { audio.resume(); startRace(); return; }
    await setupP; if (state === 'pause') togglePause();
  };

  // ---------- garage: tabs All / Trucks / Cars, a picture of each car ----------
  let gTab = 'All';
  const carInfo = (id) => catalog.find((c) => c.id === id) || catalog.find((c) => c.id === 'impreza') || catalog[0];
  function showCarCard() {
    const e = carInfo(S.car); if (!e) return;
    $('rCarImg').src = BASE + 'cars/thumbs/' + e.id + '.webp'; $('rCarName').textContent = e.name; $('rCarCls').textContent = e.cls;
    const cr = (e.credit || '').split(' / ').map((x) => x.replace(/\s*\(http[^)]*\)/g, '').trim());
    $('rCredit').textContent = cr[0] ? 'Car: ' + cr[0] + (cr[1] ? ' by ' + cr[1] : '') + (cr[2] ? ', ' + cr[2] : '') + '.' : '';
  }
  function fillGarage() {
    const TABS = { All: () => true, Trucks: (c) => c.kind === 'Truck', Cars: (c) => c.kind !== 'Truck' };
    $('rGTabs').innerHTML = '';
    for (const k of Object.keys(TABS)) {
      const b = document.createElement('button'); b.innerHTML = k + '<small>' + catalog.filter(TABS[k]).length + '</small>';
      b.setAttribute('aria-pressed', String(k === gTab)); b.onclick = () => { gTab = k; fillGarage(); }; $('rGTabs').append(b);
    }
    $('rGGrid').innerHTML = '';
    for (const c of catalog.filter(TABS[gTab])) {
      const b = document.createElement('button'); b.className = 'gcar'; b.setAttribute('aria-pressed', String(c.id === S.car));
      b.innerHTML = `<img loading="lazy" alt="" src="${BASE}cars/thumbs/${c.id}.webp"><b></b><i></i>`;
      b.querySelector('b').textContent = c.name; b.querySelector('i').textContent = c.cls;
      b.onclick = () => { S.car = c.id; save(); showCarCard(); syncMenu(); fillGarage(); setupCars(); };
      $('rGGrid').append(b);
    }
  }
  async function openGarage(on) {
    show('rGarage', on); show('rMenu', !on && state === 'menu');
    if (on) { await catalogP; fillGarage(); const sel = root.querySelector('.gcar[aria-pressed="true"]'); if (sel) sel.scrollIntoView({ block: 'nearest' }); }
  }

  // ---------- pause, results ----------
  let resumeTo = 'race';
  function togglePause() {
    if (state === 'pause') { state = resumeTo; show('rPause', false); show('rVis', false); show('rGarage', false); gPause = null; audio.resume(); }
    else if (state === 'race' || state === 'count' || state === 'done') { resumeTo = state; state = 'pause'; show('rPause', true); audio.suspend(); }
  }
  $('rPauseB').onclick = () => togglePause();
  // Visuals: the cog on the race screen (pauses, Done resumes) or the Visuals button in the Pause dialog (Done goes back to it)
  let visBack = false;
  function openVis() {
    if (state === 'pause') { visBack = true; show('rPause', false); }
    else if (state === 'race' || state === 'count' || state === 'done') { visBack = false; resumeTo = state; state = 'pause'; audio.suspend(); }
    else return;
    syncMenu(); show('rVis', true);
  }
  $('rCog').onclick = () => (S.mode === 'safari' ? togglePause() : openVis());   // Safari: the cog is the only button, it opens the pause sheet (animal list, views, visuals)
  $('rPVis').onclick = openVis;
  $('rVDone').onclick = () => { if (visBack) { show('rVis', false); show('rPause', true); } else togglePause(); };
  $('rVGrass').onclick = () => { if (!openGrassEditor) return; show('rVis', false); openGrassEditor(() => { if (state === 'pause') show('rVis', true); }); };
  $('rResume').onclick = () => togglePause();
  $('rRestart').onclick = () => { show('rPause', false); audio.resume(); startRace(); };
  $('rPMenu').onclick = () => { audio.resume(); showMenu(); };
  $('rCamB').onclick = () => cycleCam();
  $('rBack').onclick = () => { togglePause(); respawn(); };
  $('rSnd').onclick = () => { S.mute = !S.mute; audio.setMuted(S.mute); save(); syncMenu(); toast(S.mute ? 'Sound off' : 'Sound on'); };
  $('rFix').onclick = () => respawn();
  $('rAgain').onclick = () => startRace();
  $('rRMenu').onclick = () => showMenu();

  // ---------- maps: small one in the corner, a big one on tap ----------
  let mapBox = null;
  function mapXf(size, pad) {
    if (!mapBox) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < STAGE.N; i++) { a = Math.min(a, STAGE.px[i]); b = Math.max(b, STAGE.px[i]); c = Math.min(c, STAGE.pz[i]); d = Math.max(d, STAGE.pz[i]); } mapBox = { a, b, c, d }; }
    const { a, b, c, d } = mapBox, s = (size - 2 * pad) / Math.max(b - a, d - c), ox = (size - (b - a) * s) / 2, oz = (size - (d - c) * s) / 2;
    return (x, z) => [ox + (x - a) * s, oz + (z - c) * s];
  }
  function drawTrack(g, size, pad, lw) {
    const P = mapXf(size, pad);
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const [w, col] of [[lw + 4, 'rgba(0,0,0,.55)'], [lw, '#f3efe6']]) {
      g.beginPath(); for (let i = 0; i <= STAGE.N; i += 2) { const [x, y] = P(STAGE.px[i % STAGE.N], STAGE.pz[i % STAGE.N]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath();
      g.strokeStyle = col; g.lineWidth = w; g.stroke();
    }
    const [sx, sy] = P(STAGE.px[0], STAGE.pz[0]); g.fillStyle = '#ff5a1f'; g.fillRect(sx - lw, sy - lw, lw * 2, lw * 2);
    return P;
  }
  function drawCars(g, P, r) {
    cars.slice().reverse().forEach((c) => { const k = cars.indexOf(c), [x, y] = P(c.x, c.z); g.beginPath(); g.arc(x, y, c === player ? r * 1.3 : r, 0, 7); g.fillStyle = DOT[k] || '#fff'; g.fill(); g.lineWidth = r * 0.45; g.strokeStyle = '#000'; g.stroke(); });
  }
  function drawMap() { const g = $('rMap').getContext('2d'); g.clearRect(0, 0, 208, 208); drawCars(g, drawTrack(g, 208, 14, 5), 7); }
  let bigOpen = false;
  function drawBig() {
    const cv = $('rBig').querySelector('canvas'), g = cv.getContext('2d');
    g.fillStyle = '#c9a96a'; g.fillRect(0, 0, 1024, 1024);
    const P = drawTrack(g, 1024, 60, 12);
    for (const j of STAGE.jumps) { const [x, y] = P(j.x, j.z); g.beginPath(); g.arc(x, y, 14, 0, 7); g.fillStyle = '#e0362c'; g.fill(); }
    drawCars(g, P, 16);
  }
  function toggleBig(on = !bigOpen) { bigOpen = on && (state !== 'menu'); show('rBig', bigOpen); if (bigOpen) drawBig(); }
  $('rMap').addEventListener('click', () => toggleBig()); $('rBig').addEventListener('click', () => toggleBig(false));

  // ---------- cameras (Driftline's) ----------
  let camH = 0, camS = 0, cineT = 0, shake = 0, snap = true, baseFov = camera.fov;
  let yawTarget = RALLY_YAW, pitchTarget = RALLY_PITCH, yaw = yawTarget, pitch = pitchTarget, orbitDrag = null;
  let menuA = 0, menuVel = MENU_SPIN, menuLift = 0, menuDrag = null;
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), rallyLook = new THREE.Vector3(), V = new THREE.Vector3();
  const view = () => (safariOn() ? VIEWS[0] : VIEWS[S.view]);   // the Safari always uses the look-around camera
  function setView(i) {
    const n = VIEWS.length; S.view = ((i % n) + n) % n; save();
    $('rTilt').style.display = view().cam === 'rot' ? '' : 'none'; $('rRallyCam').hidden = view().cam !== 'rally';
  }
  function cycleCam() { setView(S.view + 1); snap = true; toast(view().cam === 'rally' ? 'Rally · drag the view to adjust the angle' : view().name); }

  function startFreeCamera(opener) {
    if (!player || freeCamera || bigOpen || state === 'menu' || (state === 'pause' && $('rPause').hidden)) return;
    freeCamera = true;
    freeCameraOpener = opener;
    rallyCameraPosition.copy(camera.position);
    rallyCameraRotation.copy(camera.quaternion);
    rallyFovOffset = camera.fov - baseFov;
    keys.clear();
    for (const button of $('rTouch').querySelectorAll('button')) {
      touch[button.dataset.k] = 0;
      button.classList.remove('on');
    }
    if (orbitDrag) {
      if (dom.hasPointerCapture(orbitDrag.id)) dom.releasePointerCapture(orbitDrag.id);
      orbitDrag = null; yawTarget = RALLY_YAW; pitchTarget = RALLY_PITCH;
    }
    coastPlayer.startRallyFlight();
    audio.suspend();
    document.body.classList.add('rfreecam');
    show('rFreeHud', true);
    $('rFreeDone').textContent = state === 'pause' ? 'Back to pause' : 'Back to car';
    $('rFreeDone').focus({ preventScroll: true });
  }

  function endFreeCamera(restore = true) {
    if (!freeCamera) return;
    freeCamera = false;
    coastPlayer.stopRallyFlight();
    document.body.classList.remove('rfreecam');
    show('rFreeHud', false);
    if (restore) {
      camera.position.copy(rallyCameraPosition);
      camera.quaternion.copy(rallyCameraRotation);
      camera.fov = baseFov + rallyFovOffset;
      camera.updateProjectionMatrix();
      if (state !== 'pause') audio.resume();
      freeCameraOpener.focus({ preventScroll: true });
    }
    freeCameraOpener = null;
  }

  $('rFreeCam').onclick = (e) => startFreeCamera(e.currentTarget);
  $('rPFreeCam').onclick = (e) => startFreeCamera(e.currentTarget);
  $('rFreeDone').onclick = () => endFreeCamera();
  { const bar = $('rTilt'), knob = bar.firstElementChild;
    const showK = () => { const f = (TILT_MAX - clamp(S.camTilt || 59, TILT_MIN, TILT_MAX)) / (TILT_MAX - TILT_MIN); knob.style.top = (11 + f * (bar.clientHeight - 22)) + 'px'; };
    const set = (e) => { const r = bar.getBoundingClientRect(), f = clamp((e.clientY - r.top - 11) / (r.height - 22), 0, 1); S.camTilt = TILT_MAX - f * (TILT_MAX - TILT_MIN); showK(); };
    let drag = false;
    bar.addEventListener('pointerdown', (e) => { drag = true; bar.setPointerCapture(e.pointerId); set(e); });
    bar.addEventListener('pointermove', (e) => { if (drag) set(e); });
    const end = () => { if (drag) { drag = false; save(); } };
    bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
    new MutationObserver(showK).observe(bar, { attributes: true, attributeFilter: ['hidden', 'style'] }); showK(); }
  setView(S.view);
  $('rCamReset').onclick = () => { orbitDrag = null; yawTarget = RALLY_YAW; pitchTarget = RALLY_PITCH; snap = true; };
  $('rCamClose').setAttribute('aria-pressed', String(!!S.rallyClose));
  $('rCamClose').onclick = () => { S.rallyClose = !S.rallyClose; $('rCamClose').setAttribute('aria-pressed', String(S.rallyClose)); save(); snap = true; };
  dom.addEventListener('pointerdown', (e) => {
    if (!active || freeCamera || e.button !== 0) return;
    if (state === 'menu' && !menuDrag) { menuDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }; menuVel = 0; dom.setPointerCapture(e.pointerId); }
    else if (state !== 'menu' && view().cam === 'rally' && !orbitDrag) { yawTarget = yaw; pitchTarget = pitch; orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, changed: false }; dom.setPointerCapture(e.pointerId); }
  });
  dom.addEventListener('pointermove', (e) => {
    const scale = Math.PI / Math.max(1, Math.min(dom.clientWidth, dom.clientHeight));
    if (menuDrag?.id === e.pointerId) {
      const now = performance.now(), dt = Math.max(0.008, (now - menuDrag.t) / 1000), da = -(e.clientX - menuDrag.x) * scale;
      menuA += da; menuVel = menuVel * 0.5 + (da / dt) * 0.5; menuLift = clamp(menuLift + (e.clientY - menuDrag.y) * scale * 2.2, -2.2, 4);
      menuDrag.x = e.clientX; menuDrag.y = e.clientY; menuDrag.t = now;
    } else if (orbitDrag?.id === e.pointerId) {
      const dx = e.clientX - orbitDrag.x, dy = e.clientY - orbitDrag.y; if (!dx && !dy) return;
      // drag right = look right (owner 2026-12-10: "moving right with finger moves the opposite"; it used to pull the world along with the finger)
      yawTarget = wrapA(yawTarget - dx * scale); pitchTarget = clamp(pitchTarget - dy * scale * 0.55, PITCH_MIN, PITCH_MAX);
      orbitDrag.x = e.clientX; orbitDrag.y = e.clientY; orbitDrag.changed = true;
    }
  });
  const endDrag = (e) => {
    if (menuDrag?.id === e.pointerId) { if (performance.now() - menuDrag.t > 90) menuVel = 0; menuVel = clamp(menuVel, -4, 4); menuDrag = null; }
    if (orbitDrag?.id === e.pointerId) { orbitDrag = null; if (safariOn() && !saf.self) lookHold = 5; else { yawTarget = RALLY_YAW; pitchTarget = RALLY_PITCH; } }
  };
  dom.addEventListener('pointerup', endDrag); dom.addEventListener('pointercancel', endDrag); dom.addEventListener('lostpointercapture', endDrag);

  function camTilt(z, s01) { const t = (clamp(S.camTilt || 59, 20, 80) - s01 * SPEED_TILT) * Math.PI / 180, D = 43 * z * (view().dist || 1); return [D * Math.cos(t), D * Math.sin(t)]; }
  // The camera follows a smoothed height and ignores the body's pitch and roll (owner 2026-12-10 "the camera still shakes
  // with bumps"): bumps move the car on the screen, not the whole picture.
  let camY = null; const UPY = new THREE.Vector3(0, 1, 0);
  function updateCam(dt) {
    const c = player, k = snap ? 1 : 1 - Math.exp(-dt * 5.5), v = view();
    const cy = camY = snap || camY === null || state === 'menu' ? c.y : clamp(camY + (c.y - camY) * (1 - Math.exp(-dt * 3.5)), c.y - 1.2, c.y + 1.2);
    let look = camTgt;
    if (state === 'menu') {
      if (!menuDrag) { menuVel += (MENU_SPIN - menuVel) * (1 - Math.exp(-dt * 0.9)); menuA += menuVel * dt; }
      const portrait = camera.aspect < 1, r = portrait ? 11 : 9.5;
      camPos.set(c.x + Math.sin(menuA) * r, c.y + 3.4 + menuLift, c.z + Math.cos(menuA) * r); camTgt.set(c.x, c.y + (portrait ? -2.4 : 0.9), c.z);
      if (!portrait) { const rx = -Math.cos(menuA), rz = Math.sin(menuA); camTgt.x += rx * 2.6; camTgt.z += rz * 2.6; camPos.x += rx * 2.6; camPos.z += rz * 2.6; }
      const mf = portrait ? MENU_FOV_PORTRAIT : MENU_FOV, kk = Math.tan(baseFov * Math.PI / 360) / Math.tan(mf * Math.PI / 360);
      camPos.sub(camTgt).multiplyScalar(kk).add(camTgt);
      camera.position.copy(camPos);
    } else if (v.cam === 'rally') {
      if (lookHold > 0 && !orbitDrag) lookHold -= dt;   // Safari: the view eases back a few seconds after you let go
      // Safari tour (owner 2026-12-10: "should auto pan cam to animals"): while the car drives itself and you are not
      // dragging, the camera swings round to look past the car at the nearest animal, then back to the track
      const touring = safariOn() && !saf.self && state === 'race' && !orbitDrag && lookHold <= 0;
      if (touring) {
        if (saf.focus) { const p = saf.focus.body.position; yawTarget = wrapA(Math.atan2(p.x - c.x, p.z - c.z) - camH); pitchTarget = 0.24; }
        else { yawTarget = SAFARI_YAW; pitchTarget = SAFARI_PITCH; }
      }
      const turn = snap ? 1 : 1 - Math.exp(-dt * (orbitDrag ? 16 : touring ? 1.6 : RALLY_RECENTER_RATE));
      yaw = wrapA(yaw + wrapA(yawTarget - yaw) * turn); pitch += (pitchTarget - pitch) * turn;
      camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 4.2));
      const speed = clamp(Math.hypot(c.vx, c.vz) / VMAX, 0, 1), rig = S.rallyClose ? RALLY_CLOSE_DISTANCE : RALLY_DISTANCE;
      const size = Math.max(c.size.x, c.size.z), distance = Math.max(rig.minimum, size * rig.vehicle * (camera.aspect < 1 ? 1.18 : 1)) + speed * rig.speed;
      const back = distance * Math.cos(pitch), orbit = camH + yaw;
      c.bodyBox.getCenter(camTgt).applyAxisAngle(UPY, c.h).add(V.set(c.x, cy, c.z));
      camPos.x = camTgt.x - Math.sin(orbit) * back; camPos.z = camTgt.z - Math.cos(orbit) * back;
      camPos.y += (camTgt.y + distance * Math.sin(pitch) - camPos.y) * k;
      camera.position.copy(camPos);
      const rear = Math.max(0, Math.cos(yaw)), ahead = distance * 0.3 * rear;
      look = rallyLook.copy(camTgt).add(V.set(Math.sin(camH) * ahead, 0.2 * rear, Math.cos(camH) * ahead));
      // Safari tour: the view also lifts off the car towards the animal, so the animal sits near the middle of the picture
      if (touring && saf.focus) safPt.copy(saf.focus.body.position).setY(saf.focus.body.position.y + saf.focus.m.height * 0.5);
      safLook += ((touring && saf.focus ? 0.5 : 0) - safLook) * (snap ? 1 : 1 - Math.exp(-dt * 1.6));
      if (safLook > 0.002) look.lerp(safPt, safLook);
      // Stopped at a herd (owner 2026-12-10: "it should zoom in, not see the car anymore, but the actual animals"):
      // the view leaves the car and goes right up to the animal, to the spot pickWatchSpot() chose (saf.eye). It used
      // to stay by the car and only narrow the lens; the owner's phone pictures showed what that does from 70 m: no
      // shadow, rough far grass, the animal from behind, grass and a tree in the way, far animals looking close.
      const watching = touring && saf.watch && saf.watch.length > 0 && saf.eye;
      if (watching) {
        const a0 = saf.watch[0], p = a0.body.position, fresh = safZoom < 0.05 || snap;
        // when the view moves on to the next herd of the same stop, it glides there; it does not jump
        V.set(p.x, p.y + a0.m.height * 0.5, p.z);
        if (fresh) { watchAt.copy(V); watchEye.copy(saf.eye); } else { watchAt.lerp(V, 1 - Math.exp(-dt * 3)); watchEye.lerp(saf.eye, 1 - Math.exp(-dt * 1.4)); }
        // the lens: that animal about fills the picture (its length across a phone held upright, its height on a wide screen)
        const need = watchSize(a0) / Math.max(4, Math.hypot(watchEye.x - p.x, watchEye.z - p.z));
        const wantFov = clamp(2 * Math.atan(need) * 180 / Math.PI, 28, 48);
        watchFov = fresh ? wantFov : watchFov + (wantFov - watchFov) * (1 - Math.exp(-dt * 2));
      }
      safZoom += ((watching ? 1 : 0) - safZoom) * (snap ? 1 : 1 - Math.exp(-dt * 1.5));
      if (safZoom > 0.002) {
        const z = safZoom * safZoom * (3 - 2 * safZoom), from = camera.position.distanceTo(watchEye);
        camera.position.lerp(watchEye, z); look.lerp(watchAt, z);
        camera.position.y += Math.sin(z * Math.PI) * Math.min(2.5, from * 0.04);   // the glide there and back lifts a little over the grass
      }
      // while the view is with the herd, the other herds are not drawn (owner: "only one kind in close-up")
      const solo = safZoom > 0.5 && state !== 'menu' ? saf.solo : null;
      if (solo !== soloNow) soloHerd(soloNow = solo);
      if (!saf.watch && safZoom < 0.5 && saf.solo) { saf.solo = null; calmHerd(null); }
    } else if (v.cam === 'rot') {   // overhead, turning with the car; lower and closer with speed
      camS += (clamp(Math.hypot(c.vx, c.vz) / VMAX, 0, 1) - camS) * (snap ? 1 : 1 - Math.exp(-dt * 2));
      const z = 1 - camS * SPEED_CLOSE, kd = snap ? 1 : 1 - Math.exp(-dt * 4);
      camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 2.6));
      const hx = Math.sin(camH), hz = Math.cos(camH), ahead = 13 * (1 + camS * 0.22) * (v.dist || 1);
      camTgt.lerp(V.set(c.x + hx * ahead, cy, c.z + hz * ahead), kd);
      const [bk, up] = camTilt(z, camS); camera.position.set(camTgt.x - hx * bk, camTgt.y + up, camTgt.z - hz * bk);
    } else if (v.cam === 'cine') {
      cineT += dt; camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 3));
      const sz = c.size, R = 0.5 * Math.hypot(sz.x, sz.y, sz.z), half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect));
      const a = camH + Math.sin(cineT * CINE.swing) * CINE.side, dist = R / Math.tan(half) / CINE.fill * (1 + Math.sin(cineT * 0.17) * CINE.distAmp), el = (CINE.el + Math.sin(cineT * 0.29) * CINE.elAmp) * Math.PI / 180;
      V.set(c.x - Math.sin(a) * dist * Math.cos(el), cy + sz.y * 0.5 + dist * Math.sin(el), c.z - Math.cos(a) * dist * Math.cos(el)); camera.position.lerp(V, snap ? 1 : 1 - Math.exp(-dt * 16));
      camTgt.lerp(V.set(c.x, cy + sz.y * 0.45, c.z), snap ? 1 : 1 - Math.exp(-dt * 10));
    } else if (v.cam === 'side') {
      camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 3)); const a = camH + SIDE_A, d = SIDE_D + Math.abs(c.vf) * 0.06;
      V.set(c.x - Math.sin(a) * d, cy + SIDE_UP, c.z - Math.cos(a) * d); camera.position.lerp(V, snap ? 1 : 1 - Math.exp(-dt * 8));
      camTgt.lerp(V.set(c.x + Math.sin(c.h) * 3, cy + 1, c.z + Math.cos(c.h) * 3), snap ? 1 : 1 - Math.exp(-dt * 10));
    } else {   // chase
      camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 4)); const sp = Math.abs(c.vf), cd = Math.hypot(9.5 + sp * 0.07, 4.2 + sp * 0.02), ct = (v.ct || 25) * Math.PI / 180;
      V.set(c.x - Math.sin(camH) * cd * Math.cos(ct), cy + cd * Math.sin(ct), c.z - Math.cos(camH) * cd * Math.cos(ct)); camera.position.lerp(V, snap ? 1 : 1 - Math.exp(-dt * 9));
      camTgt.lerp(V.set(c.x + Math.sin(c.h) * 5, cy + 1.4, c.z + Math.cos(c.h) * 5), snap ? 1 : 1 - Math.exp(-dt * 10));
    }
    const g = Math.max(heightJ(camera.position.x, camera.position.z), 0) + 1.4; if (camera.position.y < g) camera.position.y = g;
    // The lens widens a little with speed. Camera shake is reserved for hard impacts.
    const sf = state === 'menu' || v.cam === 'cine' ? 0 : v.cam === 'rot' ? camS : clamp(Math.abs(c.vf) / VMAX, 0, 1);
    const fov = state === 'menu' ? (camera.aspect < 1 ? MENU_FOV_PORTRAIT : MENU_FOV) : baseFov + sf * Math.sqrt(sf) * SPEED_FOV;
    if (safZoom > 0.002 && v.cam === 'rally' && state !== 'menu') {   // Safari close-up: the lens follows the zoom itself
      const z = safZoom * safZoom * (3 - 2 * safZoom); camera.fov = fov + (watchFov - fov) * z; camera.updateProjectionMatrix();
    } else if (Math.abs(camera.fov - fov) > 0.02) { camera.fov += (fov - camera.fov) * (snap ? 1 : 1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    if (shake > 0.001) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake *= Math.exp(-dt * 7); }
    camera.lookAt(look);
    snap = false;
  }

  // ---------- cars ----------
  let setupP = Promise.resolve();
  function setupCars() { setupP = loadCars(); return setupP; }
  async function loadCars() {
    const id = ++loadId;
    await catalogP;
    const entry = carInfo(S.car); if (!entry) { toast('Could not read the car list', 4000); return; }
    S.car = entry.id; showCarCard(); syncMenu(); audio.setCar(entry.id);
    const n = S.mode === 'cpu' ? S.rivals : 0;
    const pool = catalog.filter((c) => c.cls === 'Rally' && c.id !== entry.id);
    const rivals = pool.slice().sort((a, b) => ((a.id.charCodeAt(1) * 7 + a.id.length) % 11) - ((b.id.charCodeAt(1) * 7 + b.id.length) % 11)).slice(0, n);
    if (!tplCache.has(entry.id)) toast('Loading ' + entry.name + '...', 6000);
    let tpls;
    try { tpls = await Promise.all([entry, ...rivals].map(tplOf)); } catch (e) { toast('Could not load the car: ' + e.message, 5000); return; }
    if (id !== loadId || !active) return;
    toast(entry.name, 1200);
    // a new car picked from the Pause sheet in Safari or Explore takes the old car's place on the track and its driver
    const keep = state === 'pause' && player && (S.mode === 'safari' || S.mode === 'free')
      ? { ti: player.ti, isAI: player.isAI, skill: player.skill, lane: player.lane, cap: player.cap, arcade: player.arcade, lap: player.lap, half: player.half } : null;
    for (const c of cars) removeCar(c, scene);
    cars = []; dust.clear(); ruts.reset();
    player = makeCar(tpls[0], scene, { name: 'You' }); player.id = entry.id; player.arcade = S.handling === 0;
    cars.push(player);
    const sk = SKILL[S.skill] || SKILL[1];
    rivals.forEach((r, k) => { const c = makeCar(tpls[k + 1], scene, { isAI: true, name: r.name, paint: RIVAL_PAINT[k] }); c.skill = sk[0] + (sk[1] - sk[0]) * (1 - k / Math.max(1, n - 1)); c.lane = [-1.55, 1.55, 0][k]; c.id = r.id; cars.push(c); });
    grid0();
    if (keep) { const { ti, ...driver } = keep; placeOnTrack(player, ti, 0); Object.assign(player, driver); updateProgress(player); syncCar(player, 0); camH = player.h; }
    snap = true;
  }
  function pickTrack() {   // Safari rides its own bush track, everything else the rally stage
    const t = S.mode === 'safari' ? SAFARI : ROAD;
    if (t !== STAGE) { STAGE = t; useTrack(t); mapBox = null; }
  }
  function grid0() {   // start grid: two by two behind the line
    pickTrack();
    const N = STAGE.N;
    cars.forEach((c, k) => { placeOnTrack(c, N - 4 - Math.floor(k / 2) * 5, cars.length === 1 ? 0 : (k % 2 ? -1.5 : 1.5)); c.lap = 0; c.half = 0; updateProgress(c); c.finishT = null; c.lapT = []; c.stuck = 0; syncCar(c, 0); });
  }
  function respawn() {
    if (!player || state === 'menu') return;
    placeOnTrack(player, player.ti, 0); camH = player.h; snap = true; toast('Back on the road');
  }

  function showMenu() {
    endFreeCamera(false);
    state = 'menu'; toggleBig(false); soloHerd(soloNow = null); calmHerd(null);
    for (const id of ['rHud', 'rBtns', 'rTilt', 'rTouch', 'rResult', 'rPause', 'rVis', 'rCount', 'rGarage']) show(id, false);
    show('rMenu', true); menuScreen('home'); syncMenu(); document.body.classList.remove('rfree', 'rsafari', 'rself'); show('rSafari', false);
    audio.setEngine(0, 0, false, false); audio.setSkid(0); audio.setWind(0);
    setupCars();
  }
  async function startRace() {
    await setupP; if (!player || !active) return;
    endFreeCamera(false);
    player.isAI = false; player.cap = null;
    toggleBig(false);
    for (const id of ['rMenu', 'rResult', 'rPause', 'rVis', 'rGarage']) show(id, false);
    for (const id of ['rHud', 'rBtns', 'rTilt']) show(id, true);
    const safari = S.mode === 'safari';
    show('rTouch', MOBILE && !safari); setView(S.view);
    document.body.classList.toggle('rfree', S.mode === 'free'); document.body.classList.toggle('rsafari', safari); show('rSafari', safari);
    for (const c of cars) c.arcade = c.isAI ? false : S.handling === 0;
    grid0(); dust.clear(); ruts.reset();
    raceT = 0; lapStart = 0; resultT = 0; snap = true; camH = player.h; yaw = yawTarget = RALLY_YAW; pitch = pitchTarget = RALLY_PITCH;
    $('rBest').textContent = 'BEST ' + fmt(best[player.id]);
    audio.start(); audio.setMuted(S.mute); audio.resume();
    if (safari) {
      // the car drives itself: the computer driver, held to a slow tour speed by safariStep()
      player.isAI = true; player.skill = 0.5; player.lane = 0; player.cap = SAFARI_SPEED;
      saf.hold = false; saf.stop = 0; saf.scan = 0; saf.near = 1e9; saf.seen = new Set(); saf.spotted = new Set(); saf.done = false; saf.app = new Map(); saf.watch = null; saf.eye = null; saf.solo = null; safZoom = 0; lookHold = 0;
      saf.self = false; saf.focus = null; document.body.classList.remove('rself'); $('rSelf').textContent = 'Drive'; $('rSelf').setAttribute('aria-pressed', 'false');
      yaw = yawTarget = SAFARI_YAW; pitch = pitchTarget = SAFARI_PITCH;
      $('rHold').textContent = 'Stop'; $('rHold').setAttribute('aria-pressed', 'false'); drawSpots();
      $('rPhoto').textContent = MOBILE ? 'Photo' : 'Photo (Space)';
      state = 'race'; show('rCount', false); toast('Safari: the car drives itself and stops at the animals. Press Drive to take the wheel.', 5200);
    } else if (S.mode === 'free') { state = 'race'; show('rCount', false); toast('Explore: drive anywhere. R puts you back on the road.', 2600); }
    else { state = 'count'; count = 3.5; }
  }

  function finish() {
    state = 'done'; resultT = 1.6; player.isAI = true; player.skill = 0.8; player.lane = 0;
  }
  function showResult() {
    $('rAgain').textContent = 'Race again';
    const solo = cars.length === 1, order = cars.slice().sort((a, b) => (a.finishT ?? 1e9) - (b.finishT ?? 1e9) || b.prog - a.prog);
    const place = order.indexOf(player) + 1, tot = player.finishT;
    $('rRTitle').textContent = solo ? 'Finished' : place === 1 ? 'You win!' : place + (place === 2 ? 'nd' : place === 3 ? 'rd' : 'th') + ' place';
    $('rRList').innerHTML = '';
    order.forEach((c, k) => {
      const li = document.createElement('li'); if (c === player) li.className = 'me';
      li.innerHTML = `<span>${k + 1}</span><i style="background:${DOT[cars.indexOf(c)]}"></i><span></span><span>${c.finishT != null ? fmt(c.finishT) : 'Racing'}</span>`;
      li.children[2].textContent = c === player ? 'You' : c.name; $('rRList').append(li);
    });
    const bl = Math.min(...player.lapT);
    $('rRNote').textContent = `Total ${fmt(tot)}. Fastest lap ${fmt(bl)}${bl <= (best[player.id] ?? 1e9) ? ' (your best)' : ''}.`;
    show('rResult', true);
  }

  // ---------- wheel effects ----------
  const tint = new THREE.Color();
  function effects(c, dt) {
    const sp = Math.hypot(c.vx, c.vz), slide = Math.abs(c.vl), me = c === player;
    if (c.landed) {   // landing: a ring of dust (or spray) from every wheel
      const hard = c.landed; c.landed = 0;
      if (me) { audio.thud(clamp(hard / 14, 0.2, 1)); shake = Math.max(shake, clamp(hard / 30, 0, 0.5)); }
      const big = clamp((hard - 1.5) / 8, 0, 1.6);
      for (const w of c.wheels) {
        const s = w.surf; if (!s.dust) continue;
        for (let k = 0; k < 4 + big * 6; k++) {
          const a = Math.random() * 6.283, v = (2 + Math.random() * 4) * (0.5 + big), wet = s.dust === 'water';
          dust.puff(w.wx, w.gy + 0.2, w.wz, Math.cos(a) * v + c.vx * 0.35, (0.6 + Math.random() * 2.2) * (0.6 + big * 0.6), Math.sin(a) * v + c.vz * 0.35,
            wet ? SPLASH : s.col, 1.5 + Math.random() * 1.2, 1.8 + Math.random() * 1.4, 7 + big * 4, wet ? 0.6 : 0.5 + big * 0.14, wet ? 6 : -0.15);
        }
      }
    }
    for (const w of c.wheels) {
      const s = w.surf;
      if (w.contact && s.rut > 0) {   // tyre track: a short stamp every 25 cm while the wheel is on the ground
        const d = Math.hypot(w.wx - w.sx, w.wz - w.sz);
        if (w.has && d > 0.25 && d < 3) {
          const spin = !w.front && c.inp.throttle && sp < 14 ? 0.25 : 0;
          const I = clamp(s.rut * (0.7 + slide * 0.06 + w.comp * 1.4 + spin), 0, 1);
          ruts.stamp(w.sx, w.sz, w.wx, w.wz, w.tw, I, s.key === 'sand' || s.key === 'packed' || s.key === 'mud' ? 1 : s.key === 'grass' ? 0.2 : 0.55);
          w.sx = w.wx; w.sz = w.wz;
        } else if (!w.has || d >= 3) { w.has = true; w.sx = w.wx; w.sz = w.wz; }
      } else w.has = false;
      if (!w.contact || sp < 2.5 || !s.dust) continue;
      if (s.dust === 'water') {   // spray thrown up and out to the sides
        const rate = (sp * 2.2 + slide * 3) * (me ? 1.6 : 0.6);
        if (Math.random() < rate * dt) {
          const side = (Math.random() - 0.5) * (0.6 + sp * 0.06), cs = Math.cos(c.h), sn = Math.sin(c.h);
          dust.puff(w.wx, 0.12, w.wz, -c.vx * 0.22 + cs * side * 2.2, 1.6 + Math.random() * 2.2 + sp * 0.07, -c.vz * 0.22 - sn * side * 2.2, SPLASH, 0.55 + Math.random() * 0.5, 0.35, 1.4 + sp * 0.04, 0.65, 9);
        }
        continue;
      }
      if (w.front) continue;
      // dust trail from the rear wheels: more when fast, sliding or spinning; thicker plumes on soft or powdery ground
      const loose = s.key === 'sand' || s.key === 'pan' ? 1.5 : s.key === 'grass' ? 0.45 : s.key === 'wet' ? 0.3 : 1;
      const rate = (sp / VMAX * 22 + slide * 5 + (c.inp.throttle && sp < 12 ? 7 : 0)) * loose * (me ? 1.1 : 0.7);
      if (Math.random() < rate * dt) {
        tint.copy(s.col).multiplyScalar(0.92 + Math.random() * 0.16);
        dust.puff(w.wx, w.gy + 0.25, w.wz, -c.vx * 0.18 + (Math.random() - 0.5) * 2.4, 0.7 + Math.random() * 1.1, -c.vz * 0.18 + (Math.random() - 0.5) * 2.4,
          tint, 2.6 + Math.random() * 2.2, 1.6, (9 + slide * 0.5) * (loose > 1 ? 1.25 : 1), 0.34 * Math.min(1, loose), -0.12);
      }
    }
  }

  // ---------- controls (as Driftline: arrows or WASD, Space brakes; a gamepad works too) ----------
  function readInput() {
    const i = player.inp, pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null;
    let steer = ((keys.has('ArrowLeft') || keys.has('KeyA') || touch.l) ? 1 : 0) - ((keys.has('ArrowRight') || keys.has('KeyD') || touch.r) ? 1 : 0);
    let gas = (keys.has('ArrowUp') || keys.has('KeyW') || touch.g) ? 1 : 0, brake = (keys.has('ArrowDown') || keys.has('KeyS') || (keys.has('Space') && !safariOn()) || touch.b) ? 1 : 0, hand = 0;
    if (pad) {
      const ax = pad.axes[0] || 0; if (Math.abs(ax) > 0.12) steer = -Math.sign(ax) * ((Math.abs(ax) - 0.12) / 0.88) ** 1.4;
      gas = Math.max(gas, pad.buttons[7]?.value || 0, pad.buttons[0]?.pressed ? 1 : 0); brake = Math.max(brake, pad.buttons[6]?.value || 0, pad.buttons[1]?.pressed ? 1 : 0);
      hand = pad.buttons[2]?.pressed ? 1 : 0;
    }
    i.steer = steer; i.throttle = gas; i.brake = brake; i.hand = hand;
  }

  // ---------- each frame ----------
  let hudT = 0;
  // ---------- Safari (owner 2026-12-10): a tour, no race. The car drives itself round the loop at a slow speed, crawls
  // past animals, stops for a few seconds the first time it reaches each herd, and the player takes photos. ----------
  const SAFARI_SPEED = 10, SAFARI_CRAWL = 4.2, SAFARI_NEAR = 55, SAFARI_STOP_AT = 75, SAFARI_STOP_FOR = 8, SAFARI_CHAIN = 100;   // m/s, m, s; CHAIN: herds this near a stop are shown from that same stop
  const SAFARI_YAW = 0.5, SAFARI_PITCH = 0.3, PHOTO_RANGE = 170, SAFARI_LOOK = 95;   // SAFARI_LOOK: the camera turns to animals nearer than this (m)
  const SPOT = [['zebra', 'Zebra', 'Every zebra has its own stripe pattern.'], ['gazelle', 'Gazelle', 'Gazelles leap high to show they are too fit to chase.'],
    ['elephant', 'Elephant', 'An elephant\'s trunk has about 40,000 muscles.'], ['giraffe', 'Giraffe', 'A giraffe\'s neck has seven bones, the same as yours.'],
    ['rhino', 'Rhino', 'A rhino\'s horn is made of the same stuff as fingernails.'], ['ostrich', 'Ostrich', 'Ostriches are the fastest birds on land.'],
    ['flamingo', 'Flamingo', 'Flamingos turn pink from the food they eat.'], ['alligator', 'Alligator', 'An alligator can grow about 3,000 teeth in its life.'],
    ['hippo', 'Hippo', 'Hippos can hold their breath for about five minutes.'], ['lion', 'Lion', 'A lion\'s roar can be heard from 8 km away.'],
    ['leopard', 'Leopard', 'Leopards carry their food up into trees.'], ['baboon', 'Baboon', 'Baboons live in big families called troops.']];
  const spotKey = (kind) => SPOT.find(([k]) => kind.startsWith(k))?.[0];   // elephant_b and elephant_calf are both "elephant"
  const saf = { hold: false, stop: 0, scan: 0, near: 1e9, seen: new Set(), spotted: new Set(), done: false, self: false, focus: null, app: new Map(), watch: null };
  let lookHold = 0, safLook = 0, safZoom = 0, watchFov = 30, soloNow = null;
  const safPt = new THREE.Vector3(), watchEye = new THREE.Vector3(), watchAt = new THREE.Vector3();
  function safariOn() { return S.mode === 'safari' && (state === 'race' || state === 'done' || state === 'pause'); }
  function drawSpots() {
    $('rSpotList').innerHTML = SPOT.map(([k, name]) => `<li class="${saf.spotted.has(k) ? 'got' : ''}"><i></i>${name}</li>`).join('');
    $('rSeenLbl').textContent = `Animals seen: ${saf.spotted.size} of ${SPOT.length}`;
  }
  function safariStep(dt) {
    if (state !== 'race' || !player) return;
    // pressing the gas key takes the wheel
    if (!saf.self && (keys.has('KeyW') || keys.has('ArrowUp'))) setSelf(true);
    if ((saf.scan -= dt) <= 0) {   // five times a second: the nearest animal, any herd not met yet, and what the camera should look at
      saf.scan = 0.2; saf.near = 1e9;
      let best = null, bestS = SAFARI_LOOK;
      const herds = new Map();   // each herd not met yet: how near its nearest animal is now
      for (const a of getAnimals()) {
        const p = a.body.position, d = Math.hypot(p.x - player.x, p.z - player.z);
        if (d < saf.near) saf.near = d;
        if (d < (a.home.stopAt || SAFARI_STOP_AT) && !saf.seen.has(a.home) && d < (herds.get(a.home)?.d ?? 1e9)) herds.set(a.home, { d, a });
        // the camera's pick while driving: near, a kind not seen yet first, and it stays on the one it has
        const key = spotKey(a.kind);
        const score = d + (key && saf.spotted.has(key) ? 45 : 0) - (a === saf.focus ? 14 : 0);
        if (key && d < SAFARI_LOOK && score < bestS) { bestS = score; best = a; }
      }
      saf.focus = best;
      // Owner 2026-12-10: "when it gets close, it should actually stop". The car stops where it is nearest to the herd
      // (the distance has started to grow again), or as soon as it is right beside it, not on first sight from far off.
      for (const [home, { d, a }] of herds) {
        // one herd at a time: while the view is with a herd, a second herd close by waits for its own stop
        // (it used to take the view over and cut the first close-up short)
        if (saf.watch && !saf.self) continue;
        const last = saf.app.get(home);
        if (d < 22 || (last !== undefined && d > last + 0.25)) meetHerd(home, a); else saf.app.set(home, d);
      }
    }
    if (saf.self) { player.cap = null; return; }
    // the stop's seconds only count once the car stands still
    if (saf.stop > 0 && Math.hypot(player.vx, player.vz) < 1) saf.stop -= dt;
    if (saf.stop <= 0 && !saf.hold && saf.watch) {
      // The stop's time is up. If another herd of the SAME kind not met yet stands near (alligator A and B, hippo A and B,
      // the pride and the big male lion), the view moves on to it from the same stop; then the car drives on.
      // Other kinds are never shown from this stop (owner 2026-12-10: "I literally saw 3 animals in 1 spot" -> one kind per stop).
      saf.watch = null;
      let next = null, nd = SAFARI_CHAIN;
      for (const a of getAnimals()) {
        if (saf.seen.has(a.home) || spotKey(a.kind) !== saf.key) continue;   // the same kind only (owner: "one kind per stop")
        const d = Math.hypot(a.body.position.x - player.x, a.body.position.z - player.z);
        if (d < nd) { nd = d; next = a; }
      }
      if (next) meetHerd(next.home, next);
    }
    player.cap = saf.hold || saf.stop > 0 ? 0 : saf.near < SAFARI_NEAR ? SAFARI_CRAWL : SAFARI_SPEED;
  }
  // The car has reached a herd: it is ticked off, its name and a fact come up, and (unless you are driving) the car
  // stops and the camera goes in close on the animals for SAFARI_STOP_FOR seconds.
  function meetHerd(home, a) {
    saf.seen.add(home);
    const key = spotKey(a.kind);
    if (!key) return;
    const [, name, fact] = SPOT.find(([k]) => k === key);
    saf.key = key;
    if (!saf.spotted.has(key)) { saf.spotted.add(key); drawSpots(); toast(`${name}. ${fact}`, 7000); }
    if (saf.self) return;
    saf.stop = SAFARI_STOP_FOR; lookHold = 0;
    const far = (b) => Math.hypot(b.body.position.x - player.x, b.body.position.z - player.z);
    saf.watch = getAnimals().filter((b) => b.home === home).sort((p, q) => far(p) - far(q));   // nearest first
    const grown = saf.watch.findIndex((b) => !b.kind.endsWith('_calf'));   // the view goes to a grown animal, not to a calf
    if (grown > 0) saf.watch.unshift(saf.watch.splice(grown, 1)[0]);
    // drawn during this stop: this herd and the others of the same place that the view will visit next; all other herds are hidden
    if (!saf.solo) {
      saf.solo = new Set([home]);
      for (const b of getAnimals()) if (!saf.seen.has(b.home) && spotKey(b.kind) === key && far(b) < SAFARI_CHAIN) saf.solo.add(b.home);
    } else saf.solo.add(home);
    saf.eye = pickWatchSpot(saf.watch[0]); calmHerd(home, saf.eye);
  }
  // How big the animal is for the lens: its length across a phone held upright, its height on a wide screen (m)
  const watchSize = (a) => Math.max(a.m.length * 0.75 / camera.aspect, a.m.height * 0.95);
  // Where the close-up view stands. Owner 2026-12-10, second round: "glide closer, same side". The view moves forward
  // from the car towards the animal and stops short of it; it never goes round to the far side (that flipped the
  // picture and felt wrong). Nine spots on the car's side are scored: straight on the line to the car is best, a
  // little to either side is allowed to get past a tree, a rock, a rise, another animal or a stand of tall grass.
  // The animal itself turns side-on to the view (animals.js setCalm), so it is not seen from behind.
  function pickWatchSpot(a) {
    const p = a.body.position, carD = Math.hypot(player.x - p.x, player.z - p.z) || 1;
    const D = clamp(watchSize(a) / Math.tan(17 * Math.PI / 180), Math.max(10, a.m.length * 2.6), 30);   // for a big animal right beside the track the eye stays back by the car
    // eye height over the ground: above the tips of the tall grass for a big animal, lower for a small one, so the
    // view of a gazelle or a flamingo is level with a strip of sky, not looking down on its back
    const WATCH_UP = clamp(1.25 + a.m.height * 0.45, 1.7, 2.6);
    const ty = p.y + a.m.height * 0.5, toCar = Math.atan2(player.x - p.x, player.z - p.z);
    const near = allSolids.filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < D + 10);
    const others = getAnimals().filter((b) => b !== a && Math.hypot(b.body.position.x - p.x, b.body.position.z - p.z) < D + 6);
    let best = null, bestCost = 1e9;
    for (const turn of [0, -0.21, 0.21, -0.42, 0.42, -0.63, 0.63, -0.84, 0.84]) {
      const th = toCar + turn, sx = Math.sin(th), sz = Math.cos(th);
      const ex = p.x + sx * D, ez = p.z + sz * D;
      if (Math.abs(ex) > EDGE || Math.abs(ez) > EDGE) continue;
      // tall grass on the eye's half of the way stands big in front of the lens and hides the animal (owner: "clear
      // view"), so open ground is preferred, and where there is none the eye goes up to look over it
      let grass = 0;
      for (let i = 0; i < 6; i++) { const t = i / 9; grass += grassCoverAt(ex + (p.x - ex) * t, ez + (p.z - ez) * t) / 6; }
      const ey = Math.max(heightJ(ex, ez), p.y - 0.5) + WATCH_UP + grass * 1.1;
      let cost = turn * turn * 2.2 + grass * 1.2;
      for (let i = 1; i < 8; i++) {   // a rise in the ground between the eye and the animal
        const t = i / 8;
        if (heightJ(ex + (p.x - ex) * t, ez + (p.z - ez) * t) + 0.4 > ey + (ty - ey) * t) { cost += 8; break; }
      }
      // how far a thing stands from the line of sight, when it is between the eye and the animal (or just behind the eye)
      const off = (x, z, behind) => { const ax = x - ex, az = z - ez, along = -(ax * sx + az * sz); return along < -behind || along > D - 1 ? 1e9 : Math.abs(ax * sz - az * sx); };
      for (const o of near) if (off(o.x, o.z, 4) < (o.rock ? o.r + 0.6 : Math.max(o.r + 0.6, 3.5))) { cost += 6; break; }
      for (const b of others) if (off(b.body.position.x, b.body.position.z, 0) < b.rad + 0.8) { cost += 3; break; }
      if (off(player.x, player.z, 2) < 3.2) cost += 4;   // the car itself in the way
      if (cost < bestCost) { bestCost = cost; best = new THREE.Vector3(ex, ey, ez); }
    }
    return best;
  }
  // Drive yourself, or hand the wheel back (owner 2026-12-10: "we should be able to drive if i wanted")
  function setSelf(on) {
    if (!safariOn() || state !== 'race' || !player || saf.self === on) return;
    saf.self = on; player.isAI = !on; player.cap = on ? null : SAFARI_SPEED; player.arcade = on && S.handling === 0;
    if (!on) { player.skill = 0.5; player.lane = 0; player.stuck = 0; }
    saf.hold = false; saf.stop = 0; saf.watch = null; $('rHold').textContent = 'Stop'; $('rHold').setAttribute('aria-pressed', 'false');
    $('rSelf').textContent = on ? 'Auto' : 'Drive'; $('rSelf').setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('rself', on); show('rTouch', MOBILE && on);
    lookHold = 0; yawTarget = on ? RALLY_YAW : SAFARI_YAW; pitchTarget = on ? RALLY_PITCH : SAFARI_PITCH;
    toast(on ? 'You are driving. Press Auto to hand the wheel back.' : 'The car drives itself again.', 2800);
  }
  const P3 = new THREE.Vector3(), P4 = new THREE.Vector3();
  function photo() {
    if (!safariOn() || state !== 'race' || freeCamera) return;
    const fl = $('rFlash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
    audio.beep?.(false);
    // the animal nearest the middle of the picture, in front of the camera and within range
    let best = null, bestD = 0.5;
    for (const a of getAnimals()) {
      P3.copy(a.body.position); P3.y += a.m.height * 0.5;
      if (P3.distanceTo(camera.position) > PHOTO_RANGE) continue;
      // in front of the camera? (worked out here, not from "is it drawn": animals out of view are not drawn)
      if (P4.copy(P3).applyMatrix4(camera.matrixWorldInverse).z > -1) continue;
      P3.project(camera);
      const d = Math.hypot(P3.x, P3.y);
      if (d < bestD) { bestD = d; best = a; }
    }
    const key = best && spotKey(best.kind);
    if (!key) { toast('No animal in the middle of the picture. Drag to aim, then try again.', 2600); return; }
    const [, name, fact] = SPOT.find(([k]) => k === key);
    if (saf.spotted.has(key)) { toast('Photo: ' + name.toLowerCase() + '.', 2000); return; }
    saf.spotted.add(key); drawSpots();
    toast(`${name}. ${fact}`, 5200);
  }
  function safariEnd() {
    saf.done = true; saf.self = false; saf.focus = null; player.isAI = true; player.cap = 0; state = 'done'; resultT = 0;
    document.body.classList.remove('rself'); show('rTouch', false);
    const n = saf.spotted.size;
    $('rRTitle').textContent = 'Safari finished';
    $('rRList').innerHTML = SPOT.map(([k, name]) => `<li class="${saf.spotted.has(k) ? 'me' : ''}"><span></span><i style="background:${saf.spotted.has(k) ? '#ffd21f' : 'transparent'};border:1px solid #fff"></i><span>${name}</span><span>${saf.spotted.has(k) ? 'Spotted' : 'Missed'}</span></li>`).join('');
    $('rRNote').textContent = n === SPOT.length ? `You spotted all ${SPOT.length} kinds of animal.` : `You spotted ${n} of ${SPOT.length} kinds of animal.`;
    $('rAgain').textContent = 'Ride again';
    show('rSafari', false); show('rResult', true);
  }
  $('rHold').onclick = () => { saf.hold = !saf.hold; $('rHold').textContent = saf.hold ? 'Go' : 'Stop'; $('rHold').setAttribute('aria-pressed', String(saf.hold)); };
  $('rPhoto').onclick = () => photo();
  $('rSelf').onclick = () => setSelf(!saf.self);

  function update(dt) {
    if (!player) return;
    if (freeCamera) { coastPlayer.update(dt); return; }
    if (state === 'pause') { updateCam(0); return; }
    if (state === 'count') {
      const before = Math.ceil(count); count -= dt; const n = Math.ceil(count);
      if (n !== before && n >= 0 && n <= 3) { audio.beep(n === 0); $('rCount').textContent = n === 0 ? 'GO!' : n; show('rCount', true); }
      if (count <= 0) { state = 'race'; setTimeout(() => { if (state !== 'count') show('rCount', false); }, 700); }
    }
    const running = state === 'race' || state === 'done';
    acc += dt; let steps = 0;
    while (acc >= H && steps++ < 8) {
      acc -= H;
      for (const c of cars) {
        if (running) { if (c.isAI) aiDrive(c); else readInput(); }
        else { c.inp.steer = c.inp.throttle = c.inp.brake = 0; c.inp.hand = 1; }
        stepCar(c, H);
        collideCar(c, grid, (car, ap) => { if (car === player) { audio.crash(clamp(ap / 25, 0.2, 1)); shake = Math.max(shake, clamp(ap / 40, 0, 0.4)); } });
      }
      collideCars(cars, (car, ap) => { if (ap > 3) audio.thud(clamp(ap / 20, 0.2, 0.8)); });
      if (running) raceT += H;
    }
    if (acc > H * 3) acc = 0;
    const timed = S.mode !== 'free' && S.mode !== 'safari';
    if (safariOn()) safariStep(dt);
    for (const c of cars) {
      const lapDone = updateProgress(c);
      if (lapDone && c === player && safariOn() && state === 'race') safariEnd();
      if (lapDone && running && timed && c.finishT == null) {
        if (c === player) {
          const lap = raceT - lapStart; lapStart = raceT; player.lapT.push(lap);
          const isBest = !best[player.id] || lap < best[player.id];
          if (isBest) { best[player.id] = lap; localStorage.setItem('rallyBest', JSON.stringify(best)); }
          $('rBest').textContent = 'BEST ' + fmt(best[player.id]);
          if (player.lap >= S.laps) { player.finishT = raceT; finish(); toast('Finished  ' + fmt(raceT), 2500); }
          else toast((isBest ? 'Best lap!  ' : 'Lap  ') + fmt(lap), 2500);
        } else if (c.lap >= S.laps) c.finishT = raceT;
      }
      if (c.isAI && (c !== player || safariOn())) { c.stuck = safariOn() && (saf.hold || saf.stop > 0 || state !== 'race') ? 0 : Math.abs(c.vf) < 1.5 && running ? c.stuck + dt : 0; if (c.stuck > 3.5 || c.far > 40) placeOnTrack(c, c.ti, 0); }
      syncCar(c, dt); effects(c, dt);
    }
    if (state === 'done' && resultT > 0 && (resultT -= dt) <= 0) showResult();
    dust.step(dt);
    ruts.follow(player.x, player.z);
    updateCam(dt);

    if (state !== 'menu') {
      const sp = Math.hypot(player.vx, player.vz);
      $('rSpd').textContent = Math.round(sp * 3.6);
      $('rTime').textContent = fmt(state === 'race' || state === 'done' ? (player.finishT ?? raceT) : 0);
      $('rLap').textContent = 'LAP ' + Math.min(player.lap + 1, S.laps) + '/' + S.laps;
      const pos = 1 + cars.filter((c) => c !== player && (c.finishT != null ? (player.finishT == null || c.finishT < player.finishT) : player.finishT == null && c.prog > player.prog)).length;
      $('rPos').innerHTML = cars.length > 1 && timed ? `${pos}<small>/${cars.length}</small>` : '';
      $('rSurf').textContent = player.far > 25 ? `Off the road · ${Math.round(player.far)} m (R)` : player.surf.name;
      const fw = Math.sin(player.h) * STAGE.tx[player.ti] + Math.cos(player.h) * STAGE.tz[player.ti];
      player.wrong = state === 'race' && fw < -0.4 && player.vf > 4 && player.far < 15 ? (player.wrong || 0) + dt : 0;
      show('rWrong', player.wrong > 1.2);
      if ((hudT -= dt) <= 0) { hudT = 0.1; drawMap(); if (bigOpen) drawBig(); }
    }
    audio.setEngine(clamp(Math.abs(player.vf) / VMAX, 0, 1), state === 'count' ? (keys.has('ArrowUp') || keys.has('KeyW') || touch.g ? 0.7 : 0) : state === 'menu' ? 0 : player.inp.throttle, player.contacts === 0, state !== 'menu');
    audio.setSkid(state !== 'menu' && player.contacts && player.surf !== SURF.water ? clamp((Math.abs(player.vl) - 2) / 10, 0, 1) : 0);
    audio.setWind(state === 'menu' ? 0 : clamp(Math.abs(player.vf) / VMAX, 0, 1));
  }

  return {
    get active() { return active; },
    get freeCamera() { return freeCamera; },
    get car() { return player; },
    get cars() { return cars; },
    get state() { return state; },
    enter() {
      active = true; document.body.classList.add('driving');
      audio.start(); audio.setMuted(S.mute);   // inside the click, so the browser lets the sound play
      showMenu();
    },
    exit() {
      endFreeCamera(false);
      active = false; state = 'off'; document.body.classList.remove('driving', 'rfree', 'rsafari', 'rself'); show('rSafari', false); toggleBig(false);
      for (const id of ['rHud', 'rBtns', 'rTilt', 'rTouch', 'rResult', 'rPause', 'rVis', 'rCount', 'rGarage', 'rMenu']) show(id, false);
      loadId++;
      for (const c of cars) removeCar(c, scene);
      const at = player ? { x: player.x, z: player.z, h: player.h } : null;
      cars = []; player = null; dust.clear(); audio.setEngine(0, 0, false, false); audio.setSkid(0); audio.setWind(0); audio.suspend();
      camera.fov = baseFov; camera.updateProjectionMatrix();
      return at;
    },
    start: startRace,
    startSafari() { S.mode = 'safari'; save(); syncMenu(); setupCars(); return startRace(); },   // ?safari in the address
    photo, get safari() { return saf; },
    update,
    flush() { ruts.flush(renderer); },
    ruts,
    setBaseFov(f) { baseFov = f; },
    setFps(f) { $('rFps').textContent = Math.round(f) + ' FPS'; },
    syncMenu,
  };
}
