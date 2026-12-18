// Rally mode: drive the stage carved into the coast (world/stage.js) in any of the Driftline Rally cars.
// Owns its cars, camera, controls, timing, menus, HUD and the wheel effects (tyre tracks, dust, spray).
// Menus, HUD, touch buttons and cameras follow Driftline Rally's own (game/index.html and main.js there), so both games play the same.
import * as THREE from 'three/webgpu';
import './rally.css';
import { heightJ, driveY, JUMP_SPOTS, MESA, STAGE as ROAD, SAFARI } from '../world/coast.js';
import { SAFARI_SIGHTINGS } from '../world/stage.js';
let STAGE = ROAD;   // the track in use: the rally stage, or the Safari bush track (pickTrack below)
import { HW, TIMBER } from '../world/stage.js';
import { grassCoverAt } from '../world/grass.js';
import { rockTopAt } from '../world/rocks.js';
import { VMAX, SURF, EDGE, loadTemplate, makeCar, removeCar, placeOnTrack, stepCar, collideCar, collideCars, solidGrid, updateProgress, aiDrive, syncCar, wrapA, useTrack } from './car.js';
import { createDust } from './dust.js';
import { createRuts } from './ruts.js';
import { createAudio } from './audio.js';
import { crossPad, nitroJet } from './nitro.js';
import { jumpSuspension } from './jump-suspension.js';
import { actionCamera } from './action-camera.js';
import { createStageProps } from './stage-props.js';
import { jumpMarks, drawExploreMap } from './explore-map.js';
import { LIGHTS } from '../world/look.js';

const lightButtons = Object.entries(LIGHTS).map(([look, label]) => '<button data-v="' + look + '">' + label + '</button>').join('');

const H = 1 / 120;   // physics step
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = (t) => { if (t == null) return '--:--.--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
// Bluey Mode (owner 2026-12-15: "1v1, and bingo or bluey would be computer", "easy controls, that a kid can use").
// The car follows the road by itself; left and right move it across the road, GO makes it faster. It cannot get lost.
// First the driver, then the car; the other one takes a car that is left, the usual one if it is free.
const KIDS = { bluey: { name: 'Bluey', car: 'black_pink_suv' }, bingo: { name: 'Bingo', car: 'purple_coupe' } };
const KID_CARS = { bluey: 'Orange', black_pink_suv: 'Pink', purple_coupe: 'Purple' };
const KID = { roll: 16, go: 23, side: 2.3, slide: 4.5 };   // speeds in m/s, how far to each side (m), how fast it moves there
const SPLASH = new THREE.Color('#e8f6fa'), RIVAL_PAINT = ['#d83a2e', '#2f6fd8', '#f2b01e'], DOT = ['#ffffff', '#d83a2e', '#2f6fd8', '#f2b01e'];
const BASE = import.meta.env.BASE_URL;
const MOBILE = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;

// Camera views, as in Driftline: Rally (drag to look, swings back), the two overhead ones use the drag bar on the right for their angle.
const VIEWS = [{ name: 'Follow', cam: 'rally' }, { name: 'High overhead', cam: 'rot', dist: 1.7 }, { name: 'Chase', cam: 'chase', ct: 25 }, { name: 'Low chase', cam: 'chase', ct: 12 },
  { name: 'Cinematic', cam: 'cine' }, { name: 'Side', cam: 'side' }, { name: 'Overhead', cam: 'rot', dist: 1 },
  { name: 'Driver', cam: 'mount', eye: 0.9, nose: 0.77, pitch: -0.025, fov: 0 },
  { name: 'Hood', cam: 'mount', eye: 0.65, nose: 0.88, pitch: -0.075, fov: -5 },
  { name: 'Bumper', cam: 'mount', eye: 0.33, nose: 1.05, pitch: -0.018, fov: 4 }];
const handlingPicker = '<div class="grp"><div class="lbl">Driving controls</div>' +
  '<div class="seg" data-k="handling" role="group" aria-label="Driving controls"><button data-v="0">Arcade</button><button data-v="1">Rally</button></div></div>';
const carCard = id => '<button class="carPicker" id="' + id + '" aria-label="Choose car">' +
  '<img alt=""><span><b>Current car</b><i></i></span><em>Garage ›</em></button>';
// Owner 2026-12-11: "remove that slider", "just have a couple camera that I can toggle through". The camera button (and C)
// steps through these views; the camera sheet with all ten and the tilt slider are gone. The other VIEWS stay defined.
const CYCLE = [0, 2, 7, 6];   // Follow (the guided tour in Safari), Chase, Driver, Overhead
const TILT_MIN = 25, TILT_MAX = 80, SPEED_CLOSE = 0.4, SPEED_FOV = 16, SPEED_SHAKE = 0.7, SPEED_TILT = 14;
const RALLY_YAW = 0, RALLY_PITCH = Math.PI / 6, PITCH_MIN = Math.PI / 9, PITCH_MAX = 1.28, RALLY_RECENTER_RATE = 1.1;
const RALLY_DISTANCE = { minimum: 10.2, vehicle: 1.85, speed: 2.4 }, RALLY_CLOSE_DISTANCE = { minimum: 7.8, vehicle: 1.48, speed: 1.8 };
// Safari's Chase view stands further back with a wider lens, to take in the land (owner 2026-12-15: "allow wider view").
const CHASE = { back: 9.5, up: 4.2, tilt: 0, ahead: 5, aim: 1.4, fov: 0 }, SAFARI_CHASE = { back: 14.5, up: 5.5, tilt: -5, ahead: 9, aim: 2, fov: 9 };
const SIDE_A = 1.15, SIDE_D = 10, SIDE_UP = 2.6, CINE = { fill: 0.6, distAmp: 0.12, el: 22, elAmp: 6, side: 1.2, swing: 0.22 };
const MENU_SPIN = 0.105, MENU_FOV = 34, MENU_FOV_PORTRAIT = 46;
const SKILL = [[0.74, 0.8], [0.86, 0.9], [0.95, 1.0]];

const icon = path => '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
const safariIcons = {
  pause: icon('<path d="M8 5v14m8-14v14" stroke-width="3.5"/>'),
  play: icon('<path d="M7 4l12 8-12 8z" fill="currentColor"/>'),
  wheel: icon('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M3 10c6-2 12-2 18 0m-17 2q7 0 7 9m9-9q-7 0-7 9"/>'),
  camera: icon('<path d="M3 7h4l2-3h6l2 3h4a1 1 0 011 1v11a1 1 0 01-1 1H3a1 1 0 01-1-1V8a1 1 0 011-1z"/><circle cx="12" cy="13" r="4"/>'),
  center: icon('<circle cx="12" cy="12" r="7.5"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>'),
};
const toggle = (key, title, on = 'On', off = 'Off') => `<div class="grp" data-option="${key}"><div class="lbl">${title}</div>
    <div class="seg" data-k="${key}" role="group" aria-label="${title}"><button data-v="1">${on}</button><button data-v="0">${off}</button></div></div>`;
const visualOptions = `
  <div class="grp"><div class="lbl">Time of day</div>
    <div class="seg" data-k="look">${lightButtons}</div></div>
  <div class="row2 motionOptions">${toggle('action', 'Jump camera', 'Slow motion', 'Normal')}${toggle('blur', 'Speed blur')}</div>
  <div class="grp"><div class="lbl">Sharpness</div>
    <div class="seg" data-k="res"><button data-v="2">Normal</button><button data-v="3">High</button><button data-v="4">Ultra</button></div></div>
  <div class="row2">${toggle('shadows', 'Shadows')}${toggle('msaa', 'Smooth edges')}</div>`;
const HTML = `
<div id="rHud" hidden>
  <div class="tl"><button id="rNextJump" aria-label="Next jump" title="Next jump (J)" hidden></button><div id="rPos">1<small>/4</small></div><div id="rLap">LAP 1/3</div></div>
  <div class="tc"><div class="speedLine"><div id="rSpd">0</div><small>KM/H</small></div><div class="tach"><i></i></div><div id="rSurf"></div></div>
  <div class="tr"><div id="rTime">0:00.00</div><div id="rBest">BEST --</div><canvas id="rMap" width="208" height="208"></canvas><div id="rFps">-- FPS</div></div>
  <div id="rWrong" hidden>WRONG WAY</div>
</div>
<div id="rBtns" hidden><button id="rPauseB" aria-label="Pause" title="Pause (P)">${safariIcons.pause}</button><button id="rCamQ" aria-label="Camera" title="Camera (C cycles)"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10.5l6-3.5v10l-6-3.5z"/></svg></button><button id="rCog" aria-label="Visual settings" title="Visual settings"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button></div>
<div id="rSafari" hidden>
  <div id="rViews" role="group" aria-label="Camera view" hidden>
    <button id="rPhoto" title="Take photo (Space)" aria-keyshortcuts="Space">${safariIcons.camera}Take photo</button>
    <button id="rRecenter" hidden>${safariIcons.center}Recenter</button>
    ${CYCLE.map(i => '<button data-view="' + i + '">' + (i === 0 ? 'Follow' : VIEWS[i].name) + '</button>').join('')}
  </div>
</div>
<div id="rFlash"></div>
<div id="rFreeHud" hidden>
  <button id="rFreeDone">Back to car</button>
  <p class="mouse-hint">Drag to look · WASD to move · Q / E to change height</p>
  <p class="touch-hint">Drag to look · Stick to move · Pinch to zoom</p>
</div>
<div id="rTouch" hidden>
  <div><button data-k="l" aria-label="Steer left">${icon('<path d="M16 4l-8 8 8 8"/>')}</button><button data-k="r" aria-label="Steer right">${icon('<path d="M8 4l8 8-8 8"/>')}</button></div>
  <div><button data-k="b" aria-label="Brake">BRAKE</button><button data-k="g" id="rGas" aria-label="Accelerate">GAS</button></div>
</div>
<div id="rCount" hidden></div>
<div id="rMenu" hidden>
  <div class="scr" data-scr="home">
    <div class="rBrand"><h1>Savanna <span>Rally</span></h1><i aria-hidden="true"></i></div>
    ${carCard('rHomeCar')}
    <div class="grp">
      <div class="lbl">Drive</div>
      <div class="seg big" data-k="mode" role="group" aria-label="Drive mode">
        <button data-v="cpu">${icon('<path d="M4 21V4c6-4 10 4 16 0v10c-6 4-10-4-16 0"/><path d="M5 4h4v4H5zm4 5h5v4H9zm5-3h5v4h-5z" fill="currentColor" stroke="none"/>')}Race</button>
        <button data-v="solo">${icon('<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m6 2 2-2m-8 8 3-4"/>')}Solo</button>
        <button data-v="free">${icon('<circle cx="12" cy="12" r="9"/><path d="m16 8-2.7 5.4L8 16l2.7-5.4z"/>')}Explore</button>
        <button data-to="jumps">${icon('<path d="M2 17h10v-6L2 17zm8-11 4-1m4 1 3 2m-3 9h4"/>')}Jumps</button>
        <button data-v="safari">${icon('<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M2 15 6 5h4v11m4 0V5h4l4 10M10 10h4"/>')}Safari</button>
        <button data-v="kid">${icon('<path d="M7 20c-5-1-2-6 1-8q4-5 8 0c3 2 6 7 1 8l-5-1z"/><ellipse cx="4" cy="9" rx="1.4" ry="2"/><ellipse cx="9" cy="5" rx="1.4" ry="2"/><ellipse cx="15" cy="5" rx="1.4" ry="2"/><ellipse cx="20" cy="9" rx="1.4" ry="2"/>')}Bluey Mode</button>
      </div>
    </div>
    ${handlingPicker}
    <div class="nav homeNav">
      <button class="navb" data-to="set">${icon('<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>')}Settings</button>
      <button class="navb" id="rWalk">${icon('<path d="M10 4H4v16h6m-2-8h13m-6 6 6-6-6-6"/>')}Walk</button>
    </div>
  </div>
  <div class="scr" data-scr="jumps" hidden>
    <div class="ghead"><h2>Jump practice</h2><button class="navb" data-to="home">Back</button></div>
    <div class="lbl">${MOBILE ? 'Hold gas' : 'Hold W or ↑'} to launch <b>Ramp height</b></div>
    <div class="jumpChoices">${[TIMBER, ...MESA.jumps, ...ROAD.jumps].map(j =>
      `<button data-jump="${j.id}"><b>${j.id === 'wood' ? 'T' : j.id === 'mesa' ? 'M' : j.id}</b>${j.name}${j.id === '3' ? '<em>Nitro</em>' : ''}<small>${j.h.toFixed(1)} m</small></button>`).join('')}</div>
  </div>
  <div class="scr" data-scr="kid" hidden>
    <div class="lbl">Who do you want to be?</div>
    <div class="kidPick">${Object.entries(KIDS).map(([k, v]) => `<button data-kid="${k}"><img src="${BASE}cars/thumbs/kid-${k}.webp" alt="">${v.name}</button>`).join('')}</div>
    <div class="nav"><button class="navb" data-to="home">Back</button></div>
  </div>
  <div class="scr" data-scr="kidcar" hidden>
    <div class="lbl">Pick your car</div>
    <div class="kidPick three">${Object.entries(KID_CARS).map(([id, name]) => `<button data-kidcar="${id}"><img alt="">${name}</button>`).join('')}</div>
    <div class="nav"><button class="navb" data-to="kid">Back</button></div>
  </div>
  <div class="scr" data-scr="where" hidden>
    <div class="ghead"><h2 id="rSetupTitle">Race setup</h2><button class="navb" data-to="home">Back</button></div>
    ${carCard('rCarCard')}
    <div class="track"><canvas id="rCourse" width="152" height="152" aria-label="Savanna Loop"></canvas>
      <span><b id="rTrackName">Savanna Loop</b><small id="rTrackInfo">${(ROAD.L / 1000).toFixed(2)} km · ${ROAD.jumps.length} jumps</small><small id="rBestLbl"></small></span>
    </div>
    <div class="grp"><div class="lbl">Course</div>
      <div class="seg" data-k="course"><button data-v="0">Savanna Loop</button><button data-v="1">Safari Track</button></div></div>
    <div class="grp" id="rLapsGrp"><div class="lbl">Laps</div>
      <div class="seg" data-k="laps"><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button><button data-v="5">5</button></div></div>
    <div class="row2" id="rCpuRow">
      <div class="grp"><div class="lbl">Rivals</div>
        <div class="seg" data-k="rivals"><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button></div></div>
      <div class="grp"><div class="lbl">Skill</div>
        <div class="seg" data-k="skill"><button data-v="0">Easy</button><button data-v="1">Med</button><button data-v="2">Hard</button></div></div>
    </div>
    <button id="rGo">Start race</button>
  </div>
  <div class="scr" data-scr="set" hidden>
    <div class="ghead"><h2>Settings</h2><button class="navb main" data-to="home">Done</button></div>
    <div class="row2">${toggle('sound', 'Sound')}${toggle('fps', 'Show FPS')}</div>
    ${visualOptions}
    <details class="keys"><summary>Controls &amp; credits</summary>
      <p>WASD or arrows to drive. Space to brake. R resets, C changes camera, F flies, P pauses, M opens the map and J cycles jumps.</p>
      <span id="rCredit"></span><p>Rigged Suspension by kainar1k · CC BY 4.0 · simplified and animated for jumps.</p>
    </details>
  </div>
</div>
<div id="rGarage" hidden>
  <div class="ghead"><h2>Garage</h2><button class="navb" id="rGBack">Back</button></div>
  <div class="seg gtabs" id="rGTabs"></div>
  <div id="rGGrid"></div>
  <div class="garageFoot"><span id="rGName"></span><button id="rGDone">Use car</button></div>
</div>
<div id="rResult" class="dlg" hidden><div>
  <h2 id="rRTitle">Finished</h2><ol id="rRList"></ol><p class="note" id="rRNote"></p>
  <div class="seg"><button id="rAgain" data-main>Race again</button><button id="rRMenu">Menu</button></div>
</div></div>
<div id="rPause" class="dlg" hidden><div>
  <h2>Paused</h2><div id="rSession"></div>
  <div class="tourHead"><button id="rTourBack" aria-label="Back to Safari menu">${icon('<path d="M15 5l-7 7 7 7"/>')}</button><strong>Safari</strong>
    <button id="rTourClose" aria-label="Resume Safari">${icon('<path d="M6 6l12 12M18 6L6 18"/>')}</button>
  </div>
  <button id="rHold" aria-pressed="false"></button>
  <button id="rSelf" aria-pressed="false">${safariIcons.wheel}<span>Drive</span></button>
  <button id="rAnimals">Animals seen <span></span></button>
  <button id="rRideOptions">Vehicle</button>
  <div id="rSeen"><div class="lbl" id="rSeenLbl">Animals seen</div><ul id="rSpotList" aria-label="Animals seen"></ul></div>
  <div class="seg"><button id="rResume" data-main>Resume</button><button id="rRestart">Restart</button><button id="rPMenu">Menu</button></div>
  <div class="seg"><button id="rPCar">Choose car</button><button id="rPVis">Visuals</button><button id="rPCam" title="Change camera (C)">Camera</button></div>
  ${handlingPicker}
  <div class="seg"><button id="rPFreeCam">Free camera</button><button id="rBack">Back on road</button><button id="rSnd">Sound</button></div>
</div></div>
<div id="rVis" class="dlg" hidden><div>
  <h2>Visuals</h2>
  ${visualOptions}
  <div class="row2">${toggle('fps', 'Show FPS')}<div class="seg"><button id="rVDone" data-main>Done</button></div></div>
</div></div>
<div id="rBig" hidden><canvas width="1024" height="1024"></canvas><p>Tap to close</p></div>
<div id="rToast"></div>`;

export function createRally({ scene, camera, renderer, dom, coastPlayer, sunDir, solids, onExit = () => {}, getRes = () => 2, setRes = () => {}, getOpt = () => true, setOpt = () => {}, getAnimals = () => [], calmHerd = () => {} }) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1;
  const S = Object.assign({ action: motion, blur: motion, car: 'impreza', view: 0, safariView: 0, camTilt: 59, mode: 'cpu', rivals: 3, skill: 1, laps: 3, handling: 0, mute: false, rallyClose: false, kid: 'bluey', kidCar: 'bluey', fps: 0, safariFps: 0 },
    JSON.parse(localStorage.getItem('rallySettings') || '{}'));
  if ('arcade' in S) { S.handling = S.arcade ? 0 : 1; delete S.arcade; }
  for (const key of ['view', 'safariView']) if (!CYCLE.includes(S[key])) S[key] = 0;   // a saved view that is no longer on the button
  if (!KIDS[S.kid]) S.kid = 'bluey';
  if (!KID_CARS[S.kidCar]) S.kidCar = 'bluey';
  const kidOther = () => {
    const who = S.kid === 'bluey' ? 'bingo' : 'bluey';
    return { who, name: KIDS[who].name, car: [KIDS[who].car, 'purple_coupe', 'black_pink_suv'].find((id) => id !== S.kidCar) };
  };
  const kidOn = () => S.mode === 'kid', laps = () => kidOn() ? 1 : S.laps;
  let practice = null, previousMode = null;
  const save = () => localStorage.setItem('rallySettings', JSON.stringify({ ...S, mode: previousMode ?? S.mode }));
  const best = JSON.parse(localStorage.getItem('rallyBest') || '{}');   // car id -> best lap (s)
  const dust = createDust(scene, sunDir), ruts = createRuts(), audio = createAudio();
  const suspension = jumpSuspension();
  const props = createStageProps(scene), shot = actionCamera(camera), jet = nitroJet();
  const allSolids = [...solids, ...props.solids];
  const grid = solidGrid(allSolids.filter(o => !o.rock));
  const stones = solidGrid(solids.filter(o => o.rock));
  let cars = [], player = null, active = false, state = 'off', count = 0, raceT = 0, lapStart = 0, acc = 0, loadId = 0, resultT = 0;
  let freeCamera = false, freeCameraOpener = null, rallyFovOffset = 0;
  const rallyCameraPosition = new THREE.Vector3(), rallyCameraRotation = new THREE.Quaternion();
  let catalog = [];
  const catalogP = fetch(BASE + 'cars/cars.json').then((r) => r.json()).then((l) => (catalog = l)).catch(() => []);
  const tplCache = new Map();
  const tplOf = (c, who = '') => { const id = c.id + '/' + who; if (!tplCache.has(id)) tplCache.set(id, loadTemplate(BASE + c.file, who).catch((e) => { tplCache.delete(id); throw e; })); return tplCache.get(id); };

  const root = document.createElement('div'); root.id = 'rally'; root.innerHTML = HTML; document.body.append(root);
  const $ = (id) => document.getElementById(id);
  const toast = (t, ms = 1800, flight = false) => { const e = $('rToast'); e.classList.toggle('flight', flight); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), ms); };
  const show = (id, on) => { $(id).hidden = !on; };

  // ---------- touch buttons (pointer capture, so a thumb sliding off does not drop the button) ----------
  const touch = { l: 0, r: 0, g: 0, b: 0 };
  $('rTouch').querySelectorAll('button').forEach((el) => {
    const k = el.dataset.k;
    const on = (e) => { e.preventDefault(); audio.resume(); touch[k] = 1; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ } };
    const off = () => { touch[k] = 0; el.classList.remove('on'); };
    el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off); el.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  const keys = new Set();
  addEventListener('keydown', (e) => {
    if (active && !e.repeat && state !== 'pause') audio.resume();
    if (!active || (e.target.closest && e.target.closest('input, textarea'))) return;
    if (e.code === 'Escape') {
      if (!$('rGarage').hidden) { closeGarage(); return; }
      if (bigOpen) { toggleBig(false); return; }
      if (!$('rVis').hidden) { $('rVDone').click(); return; }
      if (state === 'menu') {
        const page = $('rMenu').dataset.page;
        if (page === 'home') onExit(); else menuScreen(page === 'kidcar' ? 'kid' : 'home');
        return;
      }
    }
    if ((state === 'menu' || state === 'pause' || !$('rResult').hidden) && e.code === 'Space') return;
    if (e.code === 'Space' && safariOn() && e.target.closest?.('#rPause button, #rViews button, #rVis button')) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (freeCamera) {
      if (!e.repeat && (e.code === 'KeyF' || e.code === 'Escape')) endFreeCamera();
      return;
    }
    if (e.code === 'Escape' && safariOn()) {
      if (!$('rViews').hidden) { closeViews(true); return; }
      if (bigOpen) { toggleBig(false); return; }
      if (!$('rVis').hidden) { $('rVDone').click(); return; }
      if (!$('rPause').hidden && $('rPause').dataset.page !== 'home') { tourPage('home'); return; }
    }
    if (e.code === 'KeyF' && !e.repeat) {
      startFreeCamera($(state === 'pause' ? 'rPFreeCam' : safariOn() ? 'rCog' : 'rPauseB'));
      return;
    }
    keys.add(e.code);
    if (kidOn() && state !== 'menu' && !['Escape', 'KeyP'].includes(e.code)) return;   // a small hand on the keyboard changes nothing else
    const racing = state === 'race' || state === 'count' || state === 'done';
    if (e.code === 'Space' && safariOn() && !e.repeat) photo();
    if (e.code === 'KeyJ' && !e.repeat) nextJump();
    if (e.code === 'KeyR' && racing) respawn();
    if (e.code === 'KeyC' && !e.repeat && state !== 'menu') cycleCam();
    if (e.code === 'KeyM' && state !== 'menu') toggleBig();
    if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
    if (e.code === 'Enter' && state === 'menu' && !$('rMenu').hidden && $('rMenu').dataset.page === 'where' && !e.target.closest?.('button')) startRace();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // Race and solo share a single setup page. Untimed drives can start right away.
  let keyboardMenu = false;
  root.addEventListener('pointerdown', () => { keyboardMenu = false; }, true);
  root.addEventListener('keydown', () => { keyboardMenu = true; }, true);
  function showCourse() {
    const canvas = $('rCourse'), g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    pickTrack();
    const safari = STAGE === SAFARI, name = safari ? 'Safari Track' : 'Savanna Loop';
    $('rTrackName').textContent = name; canvas.setAttribute('aria-label', name);
    $('rTrackInfo').textContent = (STAGE.L / 1000).toFixed(2) + ' km · ' + (safari ? 'no jumps' : STAGE.jumps.length + ' jumps');
    drawTrack(g, canvas.width, 14, 4);
  }
  function menuScreen(n) {
    const menu = $('rMenu');
    menu.dataset.page = n;
    for (const s of menu.querySelectorAll('.scr')) s.hidden = s.dataset.scr !== n;
    menu.scrollTop = 0;
    if (n === 'where') showCourse();
    if (n === 'home' && kidOn()) { S.mode = 'cpu'; save(); syncMenu(); setupCars(); }
    if (document.activeElement?.matches(':focus-visible') || keyboardMenu) menu.querySelector('.scr:not([hidden]) button')?.focus({ preventScroll: true });
  }
  for (const b of root.querySelectorAll('#rMenu [data-to]')) b.onclick = () => menuScreen(b.dataset.to);
  const sheetSize = new ResizeObserver(() => {
    const panel = $('rGarage').hidden ? $('rMenu') : $('rGarage');
    panelW = panel.offsetWidth; panelH = panel.offsetHeight;
  });
  let panelW = 0, panelH = 0;
  sheetSize.observe($('rMenu')); sheetSize.observe($('rGarage'));
  const fpsKey = () => document.body.classList.contains('rsafari') ? 'safariFps' : 'fps';
  const syncFps = () => document.body.classList.toggle('rshowfps', !!S[fpsKey()]);
  const bk = (id) => (STAGE === SAFARI ? id + '@safari' : id);   // best laps are kept per course
  const getK = (k) => (k === 'fps' ? S[fpsKey()] : k === 'sound' ? (S.mute ? 0 : 1) : k === 'res' ? getRes() : k === 'look' ? getOpt(k) : k === 'shadows' || k === 'msaa' ? (getOpt(k) ? 1 : 0) : S[k]);
  function syncMenu() {
    for (const el of root.querySelectorAll('[data-option="blur"]')) el.hidden = !getOpt('aa');
    $('rSetupTitle').textContent = S.mode === 'solo' ? 'Solo run' : 'Race setup';
    root.querySelectorAll('.seg[data-k]:not([data-k=mode])').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(String(getK(seg.dataset.k)) === b.dataset.v))));
    $('rCpuRow').hidden = S.mode !== 'cpu'; $('rLapsGrp').hidden = S.mode === 'free' || S.mode === 'safari';
    $('rGo').textContent = S.mode === 'cpu' ? 'Start race' : S.mode === 'free' ? 'Start exploring' : S.mode === 'safari' ? 'Start safari' : 'Start solo run';
    $('rBestLbl').textContent = best[bk(S.car)] ? 'Best lap ' + fmt(best[bk(S.car)]) : '';
  }
  root.querySelectorAll('.seg[data-k]').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !b.hasAttribute('data-v')) return;
    const k = seg.dataset.k, v = b.dataset.v;
    if (k === 'sound') { S.mute = v === '0'; audio.setMuted(S.mute); }
    else if (k === 'res') setRes(+v);
    else if (k === 'look') setOpt(k, v);
    else if (k === 'shadows' || k === 'msaa') setOpt(k, v === '1');
    else if (k === 'fps') S[fpsKey()] = +v;
    else S[k] = k === 'mode' ? v : +v;
    if (k === 'action' && !S.action) { shot.reset(); suspension.update(player, false); }
    if (k === 'action' && S.action && state === 'pause' && !safariOn() && !kidOn()) suspension.prepare();
    if (k === 'handling') for (const c of cars) if (!c.isAI) c.arcade = S.handling === 0;
    save(); syncMenu(); syncFps();
    if (k === 'mode' || k === 'rivals' || k === 'course') setupCars();
    if (k === 'course') { showCourse(); syncMenu(); }
    if (k === 'mode') {
      if (v === 'free' || v === 'safari') startRace();
      else menuScreen(v === 'kid' ? 'kid' : 'where');
    }
  }));
  $('rGo').onclick = () => startRace();
  for (const b of root.querySelectorAll('[data-kid]')) b.onclick = () => {
    S.kid = b.dataset.kid; save(); setupCars();
    for (const c of root.querySelectorAll('[data-kidcar]')) c.querySelector('img').src = `${BASE}cars/thumbs/kid-${S.kid}-${c.dataset.kidcar}.webp`;
    menuScreen('kidcar');
  };
  for (const b of root.querySelectorAll('[data-kidcar]')) b.onclick = () => { S.kidCar = b.dataset.kidcar; save(); setupCars(); toast('Getting ready...', 20000); startRace(); };
  $('rWalk').onclick = () => onExit();
  $('rCarCard').onclick = openGarage;
  $('rHomeCar').onclick = openGarage;
  syncFps();
  let pendingCar = null, garageOpener = null, gTab = 'All';
  const carInfo = id => catalog.find(c => c.id === id) || catalog.find(c => c.id === 'impreza') || catalog[0];
  const raceCarChange = () => state === 'pause' && (S.mode === 'cpu' || S.mode === 'solo');
  function showCarCard() {
    const car = carInfo(S.car);
    if (!car) return;
    for (const card of root.querySelectorAll('.carPicker')) {
      card.querySelector('img').src = BASE + 'cars/thumbs/' + car.id + '.webp';
      card.querySelector('b').textContent = car.name;
      card.querySelector('i').textContent = car.cls;
    }
    const credit = (car.credit || '').split(' / ').map(value => value.replace(/\s*\(http[^)]*\)/g, '').trim());
    $('rCredit').textContent = credit[0] ? 'Car: ' + credit[0] + (credit[1] ? ' by ' + credit[1] : '') + (credit[2] ? ', ' + credit[2] : '') + '.' : '';
  }
  function selectGarageCar(id) {
    pendingCar = id;
    $('rGName').textContent = carInfo(id)?.name || '';
    for (const card of $('rGGrid').querySelectorAll('.gcar')) card.setAttribute('aria-pressed', String(card.dataset.car === id));
    $('rGDone').textContent = id === S.car ? 'Done' : raceCarChange() ? 'Use car & restart' : 'Use car';
    $('rGDone').disabled = !id;
  }
  function fillGarage() {
    const filters = { All: () => true, Trucks: c => c.kind === 'Truck', Cars: c => c.kind !== 'Truck' };
    $('rGTabs').replaceChildren();
    for (const key of Object.keys(filters)) {
      const button = document.createElement('button');
      button.innerHTML = key + '<small>' + catalog.filter(filters[key]).length + '</small>';
      button.setAttribute('aria-pressed', String(key === gTab));
      button.onclick = () => { gTab = key; fillGarage(); $('rGGrid').scrollTop = 0; $('rGTabs').querySelector('[aria-pressed=true]').focus({ preventScroll: true }); };
      $('rGTabs').append(button);
    }
    $('rGGrid').replaceChildren();
    for (const car of catalog.filter(filters[gTab])) {
      const button = document.createElement('button');
      button.className = 'gcar'; button.dataset.car = car.id;
      button.innerHTML = '<img loading="lazy" alt="" src="' + BASE + 'cars/thumbs/' + car.id + '.webp"><b></b><i></i>';
      button.querySelector('b').textContent = car.name;
      button.querySelector('i').textContent = car.cls;
      button.onclick = () => selectGarageCar(car.id);
      $('rGGrid').append(button);
    }
    selectGarageCar(pendingCar);
  }
  async function openGarage(event) {
    garageOpener = event.currentTarget;
    pendingCar = S.car; gTab = 'All';
    show('rGarage', true); show('rMenu', false); show('rPause', false);
    $('rGDone').disabled = true;
    await catalogP;
    if ($('rGarage').hidden) return;
    fillGarage();
    $('rGGrid').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
    $('rGBack').focus({ preventScroll: true });
  }
  function closeGarage() {
    show('rGarage', false); show('rMenu', state === 'menu'); show('rPause', state === 'pause');
    garageOpener?.focus({ preventScroll: true });
    pendingCar = null; garageOpener = null;
  }
  $('rPCar').onclick = openGarage;
  $('rGBack').onclick = closeGarage;
  $('rGDone').onclick = async () => {
    const next = pendingCar, restart = raceCarChange();
    closeGarage();
    if (!next || next === S.car) return;
    const previous = S.car;
    S.car = next; save(); showCarCard(); syncMenu();
    await setupCars();
    if (!active || S.car !== next) return;
    if (player?.id !== next) {
      S.car = previous; save(); showCarCard(); syncMenu();
      return;
    }
    if (restart && state === 'pause') { show('rPause', false); audio.resume(); startRace(); }
  };

  // ---------- pause, results ----------
  let resumeTo = 'race';
  function tourPage(page) {
    const panel = $('rPause');
    panel.dataset.page = page;
    panel.querySelector('strong').textContent = { home: 'Safari', animals: 'Animals seen', car: 'Vehicle' }[page];
    panel.firstElementChild.scrollTop = 0;
    $('rSnd').textContent = S.mute ? 'Sound off' : 'Sound on';
    $(page === 'home' ? 'rTourClose' : 'rTourBack').focus({ preventScroll: true });
  }
  $('rAnimals').onclick = () => tourPage('animals');
  $('rRideOptions').onclick = () => tourPage('car');
  $('rTourBack').onclick = () => tourPage('home');
  $('rTourClose').onclick = () => togglePause();
  $('rPause').addEventListener('click', e => { if (safariOn() && e.target === $('rPause') && ownMoved < 5) togglePause(); });
  function togglePause() {
    closeViews();
    if (bigOpen && safariOn()) toggleBig(false);
    if (state === 'pause') { state = resumeTo; if (own.on && !own.animal) ownStop(); show('rPause', false); show('rVis', false); show('rGarage', false); pendingCar = null; garageOpener = null; audio.resume(); }
    else if (state === 'race' || state === 'count' || state === 'done') { resumeTo = state; state = 'pause'; show('rPause', true); audio.suspend();
      if (safariOn()) tourPage('home');
      else {
        $('rSnd').textContent = S.mute ? 'Sound off' : 'Sound on';
        syncCameraMenu();
        $('rSession').textContent = practice ? practice.name : kidOn() ? 'Bluey Mode' : S.mode === 'free' ? 'Explore' : 'Savanna Loop · Lap ' + Math.min(player.lap + 1, S.laps) + ' / ' + S.laps;
        $('rResume').focus({ preventScroll: true });
      }
    }
  }
  $('rPauseB').onclick = () => togglePause();
  $('rPCam').onclick = () => { shot.reset(); suspension.update(player, false); cycleCam(); };
  // Visuals: the cog on the race screen (pauses, Done resumes) or the Visuals button in the Pause dialog (Done goes back to it)
  let visBack = false;
  function openVis() {
    if (state === 'pause') { visBack = true; show('rPause', false); }
    else if (state === 'race' || state === 'count' || state === 'done') { visBack = false; resumeTo = state; state = 'pause'; audio.suspend(); }
    else return;
    syncMenu(); show('rVis', true); $('rVis').querySelector('button').focus({ preventScroll: true });
  }
  $('rCog').onclick = () => (S.mode === 'safari' ? togglePause() : openVis());
  $('rPVis').onclick = openVis;
  $('rVDone').onclick = () => { if (visBack) { show('rVis', false); show('rPause', true); } else togglePause(); };
  $('rResume').onclick = () => togglePause();
  $('rRestart').onclick = () => { show('rPause', false); audio.resume(); startRace(); };
  $('rPMenu').onclick = () => { audio.resume(); showMenu(); };
  // The Safari picker uses the same four cameras as the C shortcut.
  function closeViews(restore = false) {
    show('rViews', false);
    if (S.mode === 'safari') $('rCamQ').setAttribute('aria-expanded', 'false');
    else $('rCamQ').removeAttribute('aria-expanded');
    if (restore) $('rCamQ').focus({ preventScroll: true });
  }
  $('rCamQ').onclick = () => {
    if (!safariOn()) return cycleCam();
    if (!$('rViews').hidden) return closeViews();
    syncCameraMenu();
    show('rViews', true);
    $('rCamQ').setAttribute('aria-expanded', 'true');
    $('rViews').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  };
  $('rViews').onclick = e => {
    const option = e.target.closest('[data-view]');
    if (option) { chooseView(+option.dataset.view); closeViews(true); }
  };
  document.addEventListener('pointerdown', e => {
    if (!$('rViews').hidden && !e.target.closest('#rViews, #rCamQ')) closeViews();
  });
  $('rBack').onclick = () => { togglePause(); respawn(); };
  $('rSnd').onclick = () => { S.mute = !S.mute; audio.setMuted(S.mute); save(); syncMenu(); $('rSnd').textContent = S.mute ? 'Sound off' : 'Sound on'; };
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
    const tour = safariOn();
    const strokes = tour ? [[lw, '#fff']] : [[lw + 4, 'rgba(0,0,0,.55)'], [lw, '#f3efe6']];
    for (const [w, col] of strokes) {
      g.beginPath(); for (let i = 0; i <= STAGE.N; i += 2) { const [x, y] = P(STAGE.px[i % STAGE.N], STAGE.pz[i % STAGE.N]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath();
      g.strokeStyle = col; g.lineWidth = w; g.stroke();
    }
    if (tour) return P;
    jumpMarks(g, P, size < 512, false);
    const [sx, sy] = P(STAGE.px[0], STAGE.pz[0]); g.fillStyle = '#ff5a1f'; g.fillRect(sx - lw, sy - lw, lw * 2, lw * 2);
    return P;
  }
  function drawCars(g, P, r) {
    cars.slice().reverse().forEach((c) => { const k = cars.indexOf(c), [x, y] = P(c.x, c.z); g.beginPath(); g.arc(x, y, c === player ? r * 1.3 : r, 0, 7); g.fillStyle = DOT[k] || '#fff'; g.fill(); g.lineWidth = r * 0.45; g.strokeStyle = '#000'; g.stroke(); });
  }
  // Safari's map button: a folded map, same size and line weight as the camera and gear beside it (19 px in a 44 px button).
  const foldedMap = new Path2D('M9 4.2 3.6 6.4a1 1 0 0 0-.6.9v11.4a.8.8 0 0 0 1.1.7L9 17.4l6 2.6 5.4-2.2a1 1 0 0 0 .6-.9V5.5a.8.8 0 0 0-1.1-.7L15 6.8zM9 4.2v13.2M15 6.8V20');
  function drawMapIcon(g, size) {
    const unit = size / 44 * 19 / 24, at = (size - 24 * unit) / 2;
    g.save(); g.translate(at, at); g.scale(unit, unit);
    g.lineWidth = 1.7; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.stroke(foldedMap);
    g.restore();
  }
  const offTour = () => safariOn() && saf.self && !saf.encounter && player.far > 110;
  const wideMap = () => S.mode === 'free' || (safariOn() ? offTour() : player.far > 90);
  function drawMap() {
    const g = $('rMap').getContext('2d');
    g.clearRect(0, 0, 208, 208);
    if (safariOn()) drawMapIcon(g, 208);
    else if (wideMap()) drawExploreMap(g, player, STAGE, true, false);
    else drawCars(g, drawTrack(g, 208, 14, 5), 7);
  }
  let bigOpen = false;
  // Keep the projection in sync with the illustrated sheet in safari-map.svg.
  const sheetPoint = (x, z) => [120 + (x - 420) / 8.5, 120 + (z + 60) / 8.5];
  let safariSheet;
  function drawSafariMap(g) {
    if (!safariSheet) {
      safariSheet = document.createElement('canvas');
      safariSheet.width = safariSheet.height = 720;
      const ink = safariSheet.getContext('2d');
      ink.scale(3, 3);
      ink.lineJoin = 'round';
      ink.beginPath();
      for (let i = 0; i < SAFARI.N; i += 2) ink.lineTo(...sheetPoint(SAFARI.px[i], SAFARI.pz[i]));
      ink.closePath();
      ink.lineWidth = 5; ink.strokeStyle = '#fff9e5'; ink.stroke();
      ink.lineWidth = 2.35; ink.strokeStyle = '#445c41'; ink.stroke();
    }
    g.save();
    const scale = g.canvas.width / 240;
    g.scale(scale, scale);
    g.clearRect(0, 0, 240, 240);
    g.drawImage(safariSheet, 0, 0, 240, 240);
    for (const [key, x, z] of SAFARI_SIGHTINGS) {
      const seen = saf.spotted.has(key);
      g.beginPath(); g.arc(...sheetPoint(x, z), seen ? 3.8 : 3, 0, Math.PI * 2);
      g.fillStyle = seen ? '#278470' : '#fff8df'; g.fill();
      g.strokeStyle = seen ? '#fff8df' : '#445c41'; g.lineWidth = 1.45; g.stroke();
    }
    const [x, y] = sheetPoint(player.x, player.z);
    g.translate(clamp(x, 10, 230), clamp(y, 10, 230));
    g.rotate(Math.PI - player.h);
    g.beginPath();
    g.moveTo(0, -9); g.lineTo(6.4, 6.5); g.lineTo(0, 4); g.lineTo(-6.4, 6.5); g.closePath();
    g.lineJoin = 'round'; g.lineWidth = 3.6; g.strokeStyle = '#51301160'; g.stroke();
    g.lineWidth = 2.3; g.strokeStyle = '#fffdf4'; g.stroke();
    g.fillStyle = '#db541c'; g.fill();
    g.restore();
  }
  function drawBig() {
    const cv = $('rBig').querySelector('canvas'), g = cv.getContext('2d');
    if (wideMap() || !safariOn()) {   // Rally and Bluey also open the whole-terrain map
      drawExploreMap(g, player, STAGE, false, safariOn(), SAFARI_SIGHTINGS, saf.spotted);
      return;
    }
    if (safariOn()) {
      drawSafariMap(g);
      return;
    }
    g.fillStyle = '#c9a96a'; g.fillRect(0, 0, 1024, 1024);
    const P = drawTrack(g, 1024, 60, 12);
    drawCars(g, P, 16);
  }
  function toggleBig(on = !bigOpen) {
    bigOpen = on && state !== 'menu';
    show('rBig', bigOpen);
    if (bigOpen) $('rToast').classList.remove('on');
    $('rMap').setAttribute('aria-expanded', String(bigOpen));
    if (bigOpen) { closeViews(); drawBig(); }
  }
  document.addEventListener('pointerdown', e => {
    if (bigOpen && safariOn() && !e.target.closest('#rBig, #rMap')) toggleBig(false);
  });
  $('rMap').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleBig(); } });
  $('rMap').addEventListener('click', () => toggleBig());
  // Owner 2026-12-17 (demo): in Safari, tap an animal on the open map to skip the drive and arrive just before it.
  $('rBig').addEventListener('click', e => {
    const cv = $('rBig').querySelector('canvas');
    if (safariOn() && state === 'race' && !wideMap() && e.target === cv) {
      const r = cv.getBoundingClientRect();
      const mx = (e.clientX - r.left) * 240 / r.width, my = (e.clientY - r.top) * 240 / r.height;
      let pick = null, near = 22;
      for (const [key, x, z] of SAFARI_SIGHTINGS) {
        const [px, py] = sheetPoint(x, z), d = Math.hypot(px - mx, py - my);
        if (d < near) { near = d; pick = key; }
      }
      if (pick) { toggleBig(false); jumpToSighting(pick); return; }
    }
    toggleBig(false);
  });

  // ---------- cameras (Driftline's) ----------
  let landingAge = 1, landingWeight = 0;
  let camH = 0, camS = 0, cineT = 0, shake = 0, snap = true, baseFov = camera.fov;
  let yawTarget = RALLY_YAW, pitchTarget = RALLY_PITCH, yaw = yawTarget, pitch = pitchTarget, orbitDrag = null;
  let menuA = 0, menuVel = motion ? MENU_SPIN : 0, menuLift = 0, menuDrag = null;
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), rallyLook = new THREE.Vector3(), V = new THREE.Vector3();
  const viewIndex = () => kidOn() ? 2 : S.mode === 'safari' ? S.safariView : S.view;
  const view = () => VIEWS[viewIndex()];
  let safariLookHeld = false;
  let rockLift = 0;
  const own = { on: false, k: 0, yaw: 0, pitch: 0, dist: 10, animal: null, t: 0 };   // your own look, see ownStart
  function syncCameraMenu() {
    const index = viewIndex();
    $('rPCam').textContent = 'Camera · ' + VIEWS[index].name;
    for (const b of $('rViews').querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(+b.dataset.view === index));
    $('rRecenter').hidden = S.mode !== 'safari' || (!safariLookHeld && !own.on && index === 0);
  }
  function chooseView(i) {
    const n = VIEWS.length;
    S[S.mode === 'safari' ? 'safariView' : 'view'] = ((i % n) + n) % n;
    recenterOrbit();
    if (safariOn() && saf.watch && i !== 0) { safariLookHeld = true; syncCameraMenu(); }
    save();
    if (state === 'pause' && player && !freeCamera) updateCam(0);
  }
  function cycleCam() {
    const at = CYCLE.indexOf(viewIndex());
    chooseView(CYCLE[(at + 1) % CYCLE.length]);
    toast(S.mode === 'safari' && viewIndex() === 0 ? 'Guided tour' : view().name);
  }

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

  $('rPFreeCam').onclick = (e) => startFreeCamera(e.currentTarget);
  $('rFreeDone').onclick = () => endFreeCamera();
  syncCameraMenu();
  function recenterOrbit() {
    if (orbitDrag && dom.hasPointerCapture(orbitDrag.id)) dom.releasePointerCapture(orbitDrag.id);
    orbitDrag = null; safariLookHeld = false; ownStop(true);
    const guided = safariOn() && !saf.self;
    yawTarget = guided ? SAFARI_YAW : RALLY_YAW;
    pitchTarget = guided ? SAFARI_PITCH : RALLY_PITCH;
    snap = true; syncCameraMenu();
  }
  $('rRecenter').onclick = () => { chooseView(0); closeViews(true); };
  dom.addEventListener('pointerdown', (e) => {
    if (!active || freeCamera || e.button !== 0) return;
    if (ownDown(e)) return;
    if (kidOn() && state !== 'menu') {   // any touch on the left or right half of the picture steers too
      const k = e.clientX < dom.clientWidth / 2 ? 'l' : 'r'; kidTouch.set(e.pointerId, k); dom.setPointerCapture(e.pointerId); return;
    }
    if (state === 'menu' && !menuDrag) { menuDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }; menuVel = 0; dom.setPointerCapture(e.pointerId); }
    else if (state !== 'menu' && view().cam === 'rally' && !orbitDrag) { yawTarget = yaw; pitchTarget = pitch; orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, changed: false }; dom.setPointerCapture(e.pointerId); }
  });
  dom.addEventListener('pointermove', (e) => {
    if (ownMove(e)) return;
    const scale = Math.PI / Math.max(1, Math.min(dom.clientWidth, dom.clientHeight));
    if (menuDrag?.id === e.pointerId) {
      const now = performance.now(), dt = Math.max(0.008, (now - menuDrag.t) / 1000), da = -(e.clientX - menuDrag.x) * scale;
      menuA += da; menuVel = menuVel * 0.5 + (da / dt) * 0.5; menuLift = clamp(menuLift + (e.clientY - menuDrag.y) * scale * 2.2, -2.2, 4);
      menuDrag.x = e.clientX; menuDrag.y = e.clientY; menuDrag.t = now;
    } else if (orbitDrag?.id === e.pointerId) {
      const dx = e.clientX - orbitDrag.x, dy = e.clientY - orbitDrag.y; if (!dx && !dy) return;
      // drag right = look right (owner 2026-12-10: "moving right with finger moves the opposite"; it used to pull the world along with the finger)
      const safari = safariOn();
      yawTarget = wrapA(yawTarget - dx * scale);
      // Mouse up looks toward the sky. Keep the existing touch drag direction.
      const pitchDelta = (e.pointerType === 'mouse' ? dy : -dy) * scale * 0.55;
      pitchTarget = clamp(pitchTarget + pitchDelta, safari ? -0.30 : PITCH_MIN, safari ? 1.47 : PITCH_MAX);
      if (safari && !safariLookHeld) { safariLookHeld = true; syncCameraMenu(); }
      orbitDrag.x = e.clientX; orbitDrag.y = e.clientY;
    }
  });
  // Your own look (owner 2026-12-15: "when paused, allow cam control"): drag circles the car, or the animal at a Safari
  // stop, from any camera; wheel or pinch moves closer. It runs on its own clock because the game stands still in a pause.
  const ownAim = new THREE.Vector3(), ownPivot = new THREE.Vector3(), autoPos = new THREE.Vector3(), ownPts = new Map();
  let ownMoved = 0, ownPinch = 0, ownAuto = false;
  const ownSheets = [$('rPause'), $('rVis')];
  const atStop = () => !!(safariOn() && saf.watch && safZoom > 0.6);
  const canOwn = () => active && player && !freeCamera && (state === 'pause' || atStop() || (safariOn() && view().cam !== 'rally'));
  function ownCentre() {
    if (own.animal && saf.motion?.aim) return ownPivot.copy(saf.motion.aim);
    if (own.animal) { const p = own.animal.body.position; return ownPivot.set(p.x, p.y + own.animal.m.height * 0.5, p.z); }
    return player.bodyBox.getCenter(ownPivot).applyAxisAngle(UPY, player.h).add(V.set(player.x, player.y, player.z));
  }
  const ownLimits = () => own.animal ? [Math.max(4, own.animal.m.length * 1.4), 34] : [Math.max(3.5, player.size.z * 1.3), 34];
  function ownStart() {
    if (own.on) return;
    own.animal = atStop() ? saf.watch : null;
    const c = ownCentre(), from = camera.position.distanceTo(c), [lo, hi] = ownLimits();
    camera.getWorldDirection(ownAim).multiplyScalar(from).add(camera.position).sub(c);   // keep the present aim, then settle on the middle
    V.copy(camera.position).sub(c);
    own.dist = clamp(from, lo, hi);
    own.yaw = wrapA(Math.atan2(-V.x, -V.z) - (own.animal ? 0 : camH));
    own.pitch = clamp(Math.asin(clamp(V.y / Math.max(0.01, from), -1, 1)), -0.1, 1.47);
    own.on = true; own.k = 0; own.t = performance.now();
    for (const sheet of ownSheets) sheet.classList.add('looking');
    syncCameraMenu();
  }
  function ownStop(now = false) {
    own.on = false; if (now) own.k = 0;
    for (const sheet of ownSheets) sheet.classList.remove('looking');
    syncCameraMenu();
  }
  function ownDown(e) {
    if (e.button !== 0 || !canOwn() || (e.currentTarget !== dom && e.target !== e.currentTarget)) return false;
    if (!ownPts.size) ownMoved = 0;
    ownPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    const [a, b] = [...ownPts.values()]; ownPinch = b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    return true;
  }
  function ownMove(e) {
    const p = ownPts.get(e.pointerId); if (!p) return false;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (!canOwn()) return true;
    ownMoved += Math.abs(dx) + Math.abs(dy);
    if (ownMoved < 5) return true;
    ownStart();
    if (atStop()) saf.stop = Math.max(saf.stop, 4);   // the ride waits while you look round
    if (ownPts.size > 1) {
      const [a, b] = [...ownPts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (ownPinch > 0 && d > 0) own.dist = clamp(own.dist * ownPinch / d, ...ownLimits());
      ownPinch = d; return true;
    }
    const scale = Math.PI / Math.max(1, Math.min(dom.clientWidth, dom.clientHeight));
    own.yaw = wrapA(own.yaw - dx * scale);
    if (own.animal && saf.motion?.tree) {
      // Orbit the exposed side of the trunk, without crossing through the bark.
      own.yaw = wrapA(Math.PI + clamp(wrapA(own.yaw - Math.PI), -1.61, 1.61));
    }
    own.pitch = clamp(own.pitch + (e.pointerType === 'mouse' ? dy : -dy) * scale * 0.55, -0.1, 1.47);
    ownAim.multiplyScalar(Math.exp(-(Math.abs(dx) + Math.abs(dy)) * 0.012));
    return true;
  }
  const ownUp = (e) => { ownPts.delete(e.pointerId); ownPinch = 0; };
  function ownWheel(e) {
    if (!canOwn() || !(state === 'pause' || own.on || atStop()) || (e.currentTarget !== dom && e.target !== e.currentTarget)) return;
    e.preventDefault(); ownStart();
    own.dist = clamp(own.dist * Math.exp(clamp(e.deltaY, -120, 120) * 0.0012), ...ownLimits());
    if (atStop()) saf.stop = Math.max(saf.stop, 4);
  }
  for (const sheet of ownSheets) {
    sheet.addEventListener('pointerdown', ownDown); sheet.addEventListener('pointermove', ownMove);
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) sheet.addEventListener(end, ownUp);
    sheet.addEventListener('wheel', ownWheel, { passive: false });
  }
  dom.addEventListener('wheel', ownWheel, { passive: false });
  // Put the camera on your own look, easing in and out of the normal view. Called at the end of updateCam.
  function applyOwn(look) {
    const now = performance.now(), dt = Math.min(0.05, (now - own.t) / 1000); own.t = now;
    if (own.on && own.animal && saf.watch !== own.animal) ownStop();   // the stop is over: back to the ride
    own.k = own.on ? Math.min(1, own.k + dt / 0.25) : Math.max(0, own.k - dt / 0.6);
    if (own.k <= 0) return look;
    const k = own.k * own.k * (3 - 2 * own.k), c = ownCentre(), turn = own.yaw + (own.animal ? 0 : camH), flat = own.dist * Math.cos(own.pitch);
    autoPos.copy(camera.position); ownAuto = true;
    camera.position.lerp(V.set(c.x - Math.sin(turn) * flat, c.y + own.dist * Math.sin(own.pitch), c.z - Math.cos(turn) * flat), k);
    return rallyLook.copy(look).lerp(V.copy(c).add(ownAim), k);
  }
  const kidTouch = new Map();
  const endDrag = (e) => {
    kidTouch.delete(e.pointerId);
    ownUp(e);
    if (menuDrag?.id === e.pointerId) { if (performance.now() - menuDrag.t > 90) menuVel = 0; menuVel = clamp(menuVel, -4, 4); menuDrag = null; }
    if (orbitDrag?.id === e.pointerId) {
      orbitDrag = null;
      if (!safariOn()) { yawTarget = RALLY_YAW; pitchTarget = RALLY_PITCH; }
    }
  };
  dom.addEventListener('pointerup', endDrag); dom.addEventListener('pointercancel', endDrag); dom.addEventListener('lostpointercapture', endDrag);

  function camTilt(z, s01) { const t = (clamp(S.camTilt || 59, 20, 80) - s01 * SPEED_TILT) * Math.PI / 180, D = 43 * z * (view().dist || 1); return [D * Math.cos(t), D * Math.sin(t)]; }
  // The camera follows a smoothed height and ignores the body's pitch and roll (owner 2026-12-10 "the camera still shakes
  // with bumps"): bumps move the car on the screen, not the whole picture.
  let camY = null; const UPY = new THREE.Vector3(0, 1, 0);
  function updateCam(dt) {
    shot.restore();
    const c = player, k = snap ? 1 : 1 - Math.exp(-dt * 5.5), v = view();
    if (ownAuto) { camera.position.copy(autoPos); ownAuto = false; }   // carry on from the normal view, not from your own look
    // Chase smooths from the previous driving position, even during a sighting.
    if (safZoom > 0.002 && !snap && v.cam === 'chase') camera.position.copy(driveEye);
    const cy = camY = snap || camY === null || state === 'menu' ? c.y : clamp(camY + (c.y - camY) * (1 - Math.exp(-dt * 3.5)), c.y - 1.2, c.y + 1.2);
    let look = camTgt;
    if (state === 'menu') {
      if (!menuDrag) { menuVel += ((motion ? MENU_SPIN : 0) - menuVel) * (1 - Math.exp(-dt * 0.9)); menuA += menuVel * dt; }
      // Offset the projection into the uncovered part of the screen. The car
      // stays centred in its available space even as the sheet changes height.
      const portrait = camera.aspect <= 1;
      const w = innerWidth, h = innerHeight;
      const left = portrait || panelW >= w ? 0 : panelW, bottom = portrait ? panelH : 0;
      const ox = -left / 2, oy = bottom / 2;
      const last = camera.view;
      if (!last?.enabled || last.offsetX !== ox || last.offsetY !== oy || last.fullWidth !== w || last.fullHeight !== h) {
        camera.setViewOffset(w, h, ox, oy, w, h);
      }
      const mf = portrait ? MENU_FOV_PORTRAIT : MENU_FOV;
      const half = Math.tan(mf * Math.PI / 360);
      const radius = Math.max(c.size.z * h / (1.34 * (w - left) * half),
        (c.size.y + 0.9) * h / (1.18 * Math.max(h - bottom, 100) * half), c.size.z * 1.43);
      camTgt.set(c.x, c.y + c.size.y * 0.47, c.z);
      camPos.set(c.x + Math.sin(menuA) * radius, camTgt.y + radius * 0.20 + menuLift, c.z + Math.cos(menuA) * radius);
      camera.position.copy(camPos);
    } else if (v.cam === 'rally') {
      const touring = safariOn() && !saf.self && state !== 'menu' && !orbitDrag && !safariLookHeld;
      if (touring) { yawTarget = SAFARI_YAW; pitchTarget = SAFARI_PITCH; }
      const turn = snap ? 1 : 1 - Math.exp(-dt * (orbitDrag ? 16 : touring ? 1.6 : RALLY_RECENTER_RATE));
      yaw = wrapA(yaw + wrapA(yawTarget - yaw) * turn); pitch += (pitchTarget - pitch) * turn;
      camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 4.2));
      const speed = clamp(Math.hypot(c.vx, c.vz) / VMAX, 0, 1), rig = S.rallyClose ? RALLY_CLOSE_DISTANCE : RALLY_DISTANCE;
      const size = Math.max(c.size.x, c.size.z), distance = Math.max(rig.minimum, size * rig.vehicle * (camera.aspect < 1 ? 1.18 : 1)) + speed * rig.speed;
      // A lower, closer driving angle keeps scenery moving past the car.
      // Leave the Safari camera and the high orbit unchanged.
      const chase = safariOn() || kidOn() ? 0 : clamp((0.95 - pitch) / 0.42, 0, 1);
      const angle = pitch - chase * (0.225 - speed * 0.045);
      const radius = distance - chase * (0.95 + speed * 1.25);
      const back = radius * Math.cos(angle), orbit = camH + yaw;
      c.bodyBox.getCenter(camTgt).applyAxisAngle(UPY, c.h).add(V.set(c.x, cy, c.z));
      camPos.x = camTgt.x - Math.sin(orbit) * back; camPos.z = camTgt.z - Math.cos(orbit) * back;
      camPos.y += (camTgt.y + radius * Math.sin(angle) - camPos.y) * k;
      camera.position.copy(camPos);
      const rear = Math.max(0, Math.cos(yaw)), ahead = distance * (0.3 + chase * 0.16) * rear;
      look = rallyLook.copy(camTgt).add(V.set(Math.sin(camH) * ahead, (0.2 + 0.38 * chase) * rear, Math.cos(camH) * ahead));
    } else if (v.cam === 'mount') {
      camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 13));
      const hx = Math.sin(camH), hz = Math.cos(camH);
      const front = THREE.MathUtils.lerp(c.bodyBox.min.z, c.bodyBox.max.z, v.nose);
      const eye = THREE.MathUtils.lerp(c.bodyBox.min.y, c.bodyBox.max.y, v.eye);
      const x = c.x + hx * front, z = c.z + hz * front;
      const line = Math.max(14, Math.abs(c.vf) * 0.95);
      const y = Math.max(cy + eye, Math.max(0, heightJ(x, z)) + 0.28);
      camera.position.set(x, y, z);
      camTgt.set(x + hx * line, y + v.pitch * line, z + hz * line);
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
      camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * 4)); const rig = safariOn() ? SAFARI_CHASE : CHASE, sp = Math.abs(c.vf), cd = Math.hypot(rig.back + sp * 0.07, rig.up + sp * 0.02), ct = ((v.ct || 25) + rig.tilt) * Math.PI / 180;
      V.set(c.x - Math.sin(camH) * cd * Math.cos(ct), cy + cd * Math.sin(ct), c.z - Math.cos(camH) * cd * Math.cos(ct)); camera.position.lerp(V, snap ? 1 : 1 - Math.exp(-dt * 9));
      camTgt.lerp(V.set(c.x + Math.sin(c.h) * rig.ahead, cy + rig.aim, c.z + Math.cos(c.h) * rig.ahead), snap ? 1 : 1 - Math.exp(-dt * 10));
    }
    // The sighting is a temporary move from any camera, including Driver and Overhead.
    if (safariOn()) {
      const watching = saf.watch && saf.eye && !safariLookHeld && !orbitDrag;
      if (watching) {
        const a0 = saf.watch, p = a0.body.position, fresh = safZoom < 0.05 || snap;
        // Follow the same animal throughout the stop, including if it walks.
        V.set(p.x, p.y + a0.m.height * 0.5, p.z);
        // A moving shot already tracks the exact stride or climb. Smoothing
        // the two endpoints separately would leave the camera behind the cat.
        if (saf.motion?.aim) { watchAt.copy(saf.motion.aim); watchEye.copy(saf.eye); }
        else if (fresh) { watchAt.copy(V); watchEye.copy(saf.eye); } else { watchAt.lerp(V, 1 - Math.exp(-dt * 3)); watchEye.lerp(saf.eye, 1 - Math.exp(-dt * 1.4)); }
        // the lens: that animal about fills the picture (its length across a phone held upright, its height on a wide screen)
        const need = watchSize(a0) / Math.max(4, Math.hypot(watchEye.x - p.x, watchEye.z - p.z));
        const wantFov = saf.motion?.aim ? 30 : clamp(2 * Math.atan(need) * 180 / Math.PI, 28, 48);
        watchFov = fresh ? wantFov : watchFov + (wantFov - watchFov) * (1 - Math.exp(-dt * 2));
      }
      safZoom += ((watching ? 1 : 0) - safZoom) * (snap ? 1 : 1 - Math.exp(-dt * 1.5));
      if (safZoom > 0.002) {
        const z = safZoom * safZoom * (3 - 2 * safZoom), from = camera.position.distanceTo(watchEye);
        // Keep the selected driving view separate from the blended camera.
        driveEye.copy(camera.position);
        camera.position.lerp(watchEye, z);
        // The car approaches the back of the baobab. Pass its eastern side.
        if (saf.motion?.tree) camera.position.x += Math.sin(z * Math.PI) * 6;
        look = rallyLook.copy(look).lerp(watchAt, z);
        camera.position.y += Math.sin(z * Math.PI) * Math.min(2.5, from * 0.04);   // the glide there and back lifts a little over the grass
      }
    }
    if (state === 'menu') { if (own.on || own.k) ownStop(true); }
    else if (own.on || own.k > 0) look = applyOwn(look);
    const g = Math.max(driveY(camera.position.x, camera.position.z), 0) + (v.cam === 'mount' && state !== 'menu' ? 0.28 + 1.12 * safZoom : 1.4);
    if (camera.position.y < g) camera.position.y = g;
    // Out of the broken rock too, eased because a rock wall is far steeper than the ground under it.
    const inRock = rockTopAt(camera.position.x, camera.position.z) + 0.9 - camera.position.y;
    rockLift += ((inRock > 0 ? inRock : 0) - rockLift) * (snap ? 1 : 1 - Math.exp(-dt * (inRock > rockLift ? 9 : 2.5)));
    if (state !== 'menu' && rockLift > 0.01) { if (!ownAuto) { autoPos.copy(camera.position); ownAuto = true; } camera.position.y += rockLift; }
    // One short compression and rebound, isolated from the chase smoothing.
    if (snap || state === 'menu') landingAge = 1;
    const driving = !safariOn() && !kidOn() && (v.cam === 'rally' || v.cam === 'chase');
    if (landingAge < 0.55 && driving && motion && !own.on) {
      landingAge += dt;
      const dip = Math.sin(landingAge * 22) * Math.exp(-landingAge * 8);
      camera.position.y = Math.max(g, camera.position.y - 0.45 * landingWeight * dip);
    }
    // The lens widens a little with speed. Camera shake is reserved for hard impacts.
    const sf = state === 'menu' || v.cam === 'cine' ? 0 : v.cam === 'rot' ? camS : clamp(Math.abs(c.vf) / VMAX, 0, 1);
    const fov = state === 'menu' ? (camera.aspect < 1 ? MENU_FOV_PORTRAIT : MENU_FOV)
      : baseFov + (v.fov || 0) + (v.cam === 'chase' && safariOn() ? SAFARI_CHASE.fov : 0) + sf * Math.sqrt(sf) * (v.cam === 'mount' ? 6 : SPEED_FOV);
    const boostLens = driving && motion && state === 'race' && c.boost > 0 && c.inp.throttle ? 4 : 0;
    if (safZoom > 0.002 && safariOn()) {   // Safari close-up: the lens follows the zoom itself
      const z = safZoom * safZoom * (3 - 2 * safZoom); camera.fov = fov + (watchFov - fov) * z; camera.updateProjectionMatrix();
    } else if (Math.abs(camera.fov - fov - boostLens) > 0.02) { camera.fov += (fov + boostLens - camera.fov) * (snap ? 1 : 1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    if (shake > 0.001) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake *= Math.exp(-dt * 7); }
    camera.lookAt(look);
    if (!snap && state !== 'pause') shot.frame(c, look);
    snap = false;
  }

  // ---------- cars ----------
  let setupP = Promise.resolve();
  function setupCars() { setupP = loadCars(); return setupP; }
  async function loadCars() {
    const id = ++loadId;
    await catalogP;
    if (id !== loadId || !active) return;
    const kid = kidOn(), entry = carInfo(kid ? S.kidCar : S.car); if (!entry) { toast('Could not read the car list', 4000); return; }
    if (!kid) S.car = entry.id;
    showCarCard(); syncMenu(); audio.setCar(entry.id, kid || S.mode === 'safari');
    const n = kid ? 1 : S.mode === 'cpu' ? S.rivals : 0;
    const pool = catalog.filter((c) => c.cls === 'Rally' && c.id !== entry.id);
    const rivals = kid ? [carInfo(kidOther().car)] : pool.slice().sort((a, b) => ((a.id.charCodeAt(1) * 7 + a.id.length) % 11) - ((b.id.charCodeAt(1) * 7 + b.id.length) % 11)).slice(0, n);
    if (state === 'loading') document.getElementById('bootStep').textContent = 'Loading ' + entry.name + '…';
    else if (!kid && !tplCache.has(entry.id + '/')) toast('Loading ' + entry.name + '...', 6000);
    let tpls;
    try { tpls = await Promise.all([entry, ...rivals].map((c, k) => tplOf(c, kid ? (k ? kidOther().who : S.kid) : ''))); } catch (e) { toast('Could not load the car: ' + e.message, 5000); return; }
    if (id !== loadId || !active) return;
    if (state !== 'menu' && state !== 'loading') toast(entry.name, 1200);
    else $('rToast').classList.remove('on');
    // a new car picked from the Pause sheet in Safari or Explore takes the old car's place on the track and its driver
    const keep = state === 'pause' && player && (S.mode === 'safari' || S.mode === 'free')
      ? { ti: player.ti, isAI: player.isAI, skill: player.skill, lane: player.lane, cap: player.cap, arcade: player.arcade, lap: player.lap, half: player.half } : null;
    for (const c of cars) removeCar(c, scene);
    cars = []; dust.clear(); ruts.reset();
    player = makeCar(tpls[0], scene, { name: 'You' }); player.id = entry.id; player.arcade = S.handling === 0;
    cars.push(player);
    rivals.forEach((r, k) => { const c = makeCar(tpls[k + 1], scene, { isAI: true, name: kid ? kidOther().name : r.name, paint: kid ? null : RIVAL_PAINT[k] }); c.lane = [-1.55, 1.55, 0][k]; c.id = r.id; cars.push(c); });
    grid0();
    if (state === 'menu') {
      if ($('rMenu').dataset.page === 'where') showCourse();
      // Show the selected car alone, clear of the gate and its fencing.
      placeOnTrack(player, 25, 0);
      player.inp.hand = 1;
      for (let i = 0; i < 72; i++) stepCar(player, H, stones);
      player.inp.hand = 0;
      syncCar(player, 0);
      for (const c of cars) if (c !== player) c.g.visible = false;
      if (!menuDrag) menuA = player.h + 0.84;
    }
    if (practice && keep) lineUp();
    else if (keep) { const { ti, ...driver } = keep; placeOnTrack(player, ti, 0); Object.assign(player, driver); updateProgress(player); syncCar(player, 0); camH = player.h; }
    snap = true;
  }
  function pickTrack() {   // Safari rides its own bush track, everything else the rally stage
    const t = S.mode === 'safari' || (S.course === 1 && (S.mode === 'cpu' || S.mode === 'solo')) ? SAFARI : ROAD;
    if (t !== STAGE) { STAGE = t; useTrack(t); mapBox = null; }
  }
  function grid0() {
    props.resetFlags();   // start grid: two by two behind the line
    pickTrack();
    const N = STAGE.N;
    cars.forEach((c, k) => { c.g.visible = true; placeOnTrack(c, N - 4 - Math.floor(k / 2) * 5, cars.length === 1 ? 0 : (k % 2 ? -1.5 : 1.5)); c.lap = 0; c.half = 0; updateProgress(c); c.finishT = null; c.lapT = []; c.stuck = 0; syncCar(c, 0); });
  }
  // Jump practice is Explore with a repeatable approach, never a timed lap.
  function startJump(id) {
    practice = JUMP_SPOTS.find(j => j.id === id) || TIMBER;
    previousMode ??= S.mode;
    if (S.mode !== 'free' || !player) { S.mode = 'free'; setupCars(); }
    return startRace();
  }
  function leavePractice() {
    if (previousMode) S.mode = previousMode;
    suspension.update(player, false);
    practice = previousMode = null; shot.reset(); root.classList.remove('actionShot');
  }
  function lineUp() {
    props.resetFlags();
    shot.reset();
    const j = practice;
    const T = j.id === 'mesa' ? MESA : ROAD;
    // The two curved run-ins use a shorter chord aimed down the landing.
    const lead = j.id === '1' || j.id === '4' ? 34 : j === TIMBER ? 54 : j.top ? 78 : 48;
    const i = j.i - Math.round(lead / T.ds);
    const x = j === TIMBER ? j.x : T.px[i], z = j === TIMBER ? j.z + lead : T.pz[i];
    placeOnTrack(player, j === TIMBER ? ROAD.trackAt(x, z).i : T === ROAD ? i : 0);
    player.x = x; player.z = z; player.y = driveY(x, z) + 0.04;
    player.h = Math.atan2(j.x - x, j.z - z);
    player.grip = 1; player.drag = player.del = player.wrong = 0;
    player.cap = 0; // hold on hills until a pedal is pressed
    camH = player.h; snap = true; shake = rockLift = 0;
    yaw = yawTarget = 0; pitch = pitchTarget = RALLY_PITCH;
    updateProgress(player); syncCar(player, 0);
    dust.clear(); ruts.reset();
    $('rNextJump').textContent = j.name;
    $('rNextJump').setAttribute('aria-label', j.name + ', next jump');
    $('rToast').classList.remove('on');
  }
  function nextJump() {
    if (!practice || state !== 'race') return;
    practice = JUMP_SPOTS[(JUMP_SPOTS.indexOf(practice) + 1) % JUMP_SPOTS.length];
    toggleBig(false); lineUp();
  }
  for (const b of root.querySelectorAll('[data-jump]')) b.onclick = () => startJump(b.dataset.jump);
  $('rNextJump').onclick = nextJump;

  function respawn() {
    if (!player || state === 'menu') return;
    shot.reset();
    if (practice) { lineUp(); return; }
    placeOnTrack(player, player.ti, 0); camH = player.h; snap = true; toast('Back on the road');
  }

  function showMenu() {
    leavePractice();
    if (kidOn()) { S.mode = 'cpu'; save(); }
    $('rToast').classList.remove('on');
    endFreeCamera(false);
    state = 'menu'; props.signals(3.5, false, false, 0); toggleBig(false); resetSafari();
    for (const id of ['rHud', 'rBtns', 'rTouch', 'rResult', 'rPause', 'rVis', 'rCount', 'rGarage']) show(id, false);
    show('rMenu', true); menuScreen('home'); document.body.classList.remove('rfree', 'rsafari', 'rself', 'rkid'); show('rSafari', false);
    closeViews(); syncFps(); syncMenu();
    audio.setEngine(0, 0, false, false); audio.setSkid(0); audio.setWind(0);
    setupCars();
  }
  let prepareSighting;
  async function startRace(startAt) {
    const pending = setupP;
    await pending;
    if (S.mode === 'safari' && !prepareSighting) {
      try {
        const { safariActions } = await import('../world/safari-actions.js');
        prepareSighting = safariActions(scene, camera, getOpt);
      } catch (error) { console.warn('Using ordinary Safari sightings', error); }
    }
    if (pending !== setupP || !active) return;
    if (!player) {
      if (state === 'loading') throw new Error('Could not load the selected car');
      return;
    }
    endFreeCamera(false);
    if (camera.view?.enabled) camera.clearViewOffset();
    player.isAI = false; player.cap = null;
    toggleBig(false);
    for (const id of ['rMenu', 'rResult', 'rPause', 'rVis', 'rGarage']) show(id, false);
    for (const id of ['rHud', 'rBtns']) show(id, true);
    const safari = S.mode === 'safari';
    if (S.action && !safari && !kidOn()) suspension.prepare();
    suspension.update(player, false);
    closeViews();
    $('rCamQ').title = safari ? 'Camera and photos (C to cycle)' : 'Camera (C cycles)';
    $('rCamQ').setAttribute('aria-label', safari ? 'Camera and photos' : 'Camera');
    $('rMap').setAttribute('aria-label', 'Open route map');
    $('rMap').setAttribute('role', 'button');
    $('rMap').tabIndex = 0;
    shot.reset();
    $('rRestart').hidden = !!practice;
    $('rVis').querySelector('.motionOptions').hidden = safari || kidOn();
    show('rNextJump', !!practice);
    const reset = practice ? 'Retry jump' : 'Back on road';
    $('rBack').textContent = reset; $('rBack').title = MOBILE ? reset : reset + ' (R)';
    $('rResume').textContent = safari ? 'Done' : 'Resume';
    $('rBig').querySelector('p').textContent = safari ? 'Tap an animal to go there' : '1–5 Dirt jumps  ·  T Timber' + (S.mode === 'free' ? '  ·  M Mesas' : '') + '  ·  Tap to close';
    show('rTouch', kidOn() || (MOBILE && !safari)); syncCameraMenu();
    document.body.classList.toggle('rkid', kidOn()); if (kidOn()) $('rToast').classList.remove('on'); $('rGas').textContent = kidOn() ? 'GO' : 'GAS'; kidTouch.clear();
    $('rCog').setAttribute('aria-label', safari ? 'Safari settings' : 'Visual settings');
    $('rCog').title = safari ? 'Safari settings' : 'Visual settings';
    document.body.classList.toggle('rfree', S.mode === 'free'); document.body.classList.toggle('rsafari', safari); show('rSafari', safari); syncFps();
    for (const c of cars) c.arcade = c.isAI || kidOn() ? false : S.handling === 0;
    if (S.mode === 'cpu') {
      const [easy, hard] = SKILL[S.skill] || SKILL[1];
      for (let i = 1; i < cars.length; i++) cars[i].skill = hard - (hard - easy) * (i - 1) / Math.max(1, cars.length - 2);
    }
    if (kidOn()) for (const c of cars) { c.skill = 0.7; c.cap = KID.roll; c.lane = c === player ? -1.5 : 1.5; c.lost = 0; }
    grid0(); dust.clear(); ruts.reset();
    raceT = 0; lapStart = 0; resultT = 0; snap = true; camH = player.h; yaw = yawTarget = RALLY_YAW; pitch = pitchTarget = RALLY_PITCH;
    $('rBest').textContent = 'BEST ' + fmt(best[bk(player.id)]);
    audio.start(); audio.setMuted(S.mute); audio.resume();
    $('rToast').classList.remove('on');
    if (safari) {
      // the car drives itself: the computer driver, held to a slow tour speed by safariStep()
      player.isAI = true; player.skill = 0.5; player.lane = 0; player.cap = SAFARI_SPEED;
      resetSafari();
      // Direct links approach a real stop. The normal encounter logic handles
      // braking, the camera, the checklist and the rest of the ride.
      const first = sightings.find(sighting => sighting.key === startAt);
      if (first) {
        placeOnTrack(player, Math.round((first.s - 15) / SAFARI.ds));
        updateProgress(player); syncCar(player, 0); camH = player.h;
        saf.quiet = QUIET_DRIVE;
      }
      document.body.classList.remove('rself'); syncRide();
      yaw = yawTarget = SAFARI_YAW; pitch = pitchTarget = SAFARI_PITCH;
      drawSpots();
      state = 'race'; show('rCount', false); $('rToast').classList.remove('on');
    } else if (practice) {
      state = 'race'; show('rCount', false); lineUp();
    } else if (S.mode === 'free') { state = 'race'; show('rCount', false); toast(MOBILE ? 'Explore freely. Pause to get back on the road.' : 'Explore freely. Press R to get back on the road.', 2600); }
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
    $('rRNote').textContent = `Total ${fmt(tot)}. Fastest lap ${fmt(bl)}${bl <= (best[bk(player.id)] ?? 1e9) ? ' (your best)' : ''}.`;
    if (kidOn()) {
      $('rRTitle').textContent = place === 1 ? 'You win!' : 'Good race!';
      for (const li of $('rRList').children) li.lastChild.textContent = '';
      $('rRList').querySelector('.me').children[2].textContent = KIDS[S.kid].name;
      $('rRNote').textContent = '';
    }
    show('rResult', true); $('rAgain').focus({ preventScroll: true });
  }

  // ---------- wheel effects ----------
  const tint = new THREE.Color();
  function effects(c, dt) {
    const sp = Math.hypot(c.vx, c.vz), slide = Math.abs(c.vl), me = c === player;
    if (c.landed) {   // landing: a ring of dust (or spray) from every wheel
      const hard = c.landed; c.landed = 0;
      if (me && c.flight && !safariOn() && !kidOn() && state === 'race' && c.flight.distance > 5) {
        toast(c.flight.distance.toFixed(1) + ' m  ·  ' + c.flight.seconds.toFixed(2) + ' s airborne', 2200, true);
      }
      if (me) {
        if (kidOn() || safariOn()) audio.thud(clamp(hard / 14, 0.2, 1));
        else {
          audio.land(hard, c.flight.surface, c.pitch, c.size.y > 1.85, c.flight.axleDelay);
          landingWeight = clamp((hard - 3) / 12, 0, 1);
          landingAge = 0;
        }
        if (kidOn() || safariOn()) shake = Math.max(shake, clamp(hard / 44, 0, 0.4));
      }
      const big = clamp((hard - 1.5) / 8, 0, 1.6);
      for (const w of c.wheels) {
        const s = w.surf; if (!s.dust) continue;
        const rallyLanding = !safariOn() && !kidOn();
        for (let k = 0; k < 4 + big * (rallyLanding ? 4 : 6); k++) {
          const a = Math.random() * 6.283, v = (2 + Math.random() * 4) * (0.5 + big), wet = s.dust === 'water';
          // Throw dust out from the tyres instead of obscuring the rear window.
          const out = rallyLanding ? Math.sign(w.lx) * (2.5 + big * 1.5) : 0;
          dust.puff(w.wx, w.gy + 0.2, w.wz, Math.cos(a) * v + c.vx * 0.35 + out * Math.cos(c.h), (0.6 + Math.random() * 2.2) * (0.6 + big * 0.6), Math.sin(a) * v + c.vz * 0.35 - out * Math.sin(c.h),
            wet ? SPLASH : s.col, 1.5 + Math.random() * 1.2, (rallyLanding ? 0.72 : 1.8) + Math.random() * 1.4, 7 + big * 4, wet ? 0.6 : (rallyLanding ? 0.34 : 0.5) + big * 0.14, wet ? 6 : -0.15);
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
          ruts.stamp(w.sx, w.sz, w.wx, w.wz, w.tw, I, s.key === 'sand' || s.key === 'packed' || s.key === 'mud' ? 1 : s.key === 'grass' ? 0.45 : 0.55);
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
    if (practice && player.cap === 0) {
      if (gas || brake) player.cap = null;
      else hand = 1;
    }
    i.steer = steer; i.throttle = gas; i.brake = brake; i.hand = hand;
  }

  // Bluey Mode: the road-following driver steers, the child only leans it left or right and presses GO.
  function kidDrive(c) {
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null, ax = pad?.axes[0] || 0, held = [...kidTouch.values()];
    const left = keys.has('ArrowLeft') || keys.has('KeyA') || touch.l || held.includes('l') || ax < -0.3;
    const right = keys.has('ArrowRight') || keys.has('KeyD') || touch.r || held.includes('r') || ax > 0.3;
    const go = keys.has('ArrowUp') || keys.has('KeyW') || keys.has('Space') || touch.g || pad?.buttons.some((b) => b.pressed);
    const way = (left ? 1 : 0) - (right ? 1 : 0);
    c.lane = clamp(c.lane + way * KID.slide * H, -KID.side, KID.side);
    c.cap += clamp((go ? KID.go : KID.roll) - c.cap, -8 * H, 8 * H);
    aiDrive(c);
    c.inp.steer = clamp(c.inp.steer + ((left ? 1 : 0) - (right ? 1 : 0)) * 0.16, -1, 1);   // the nose answers at once, also in bends
  }
  // The other one stays close by: waits when ahead, hurries when behind.
  function kidRival(c) {
    c.cap = clamp((KID.roll + KID.go) / 2 + (((player.ti - c.ti) % STAGE.N + STAGE.N * 1.5) % STAGE.N - STAGE.N / 2) * STAGE.ds * 0.2, 12, KID.go + 1);
    aiDrive(c);
  }
  // ---------- each frame ----------
  let hudT = 0;
  // Each sighting has a stretch of the bush track and an uninterrupted drive before it.
  const SAFARI_SPEED = 9, SAFARI_CRAWL = 4.2, SAFARI_STOP_FOR = 8;
  const QUIET_DRIVE = 55, SIGHTING_LEAD = 54, SIGHTING_TAIL = 42;
  const SAFARI_YAW = 0.5, SAFARI_PITCH = 0.3, PHOTO_RANGE = 170;
  const sightings = SAFARI_SIGHTINGS.map(([key, x, z]) => ({ key, s: SAFARI.trackAt(x, z).s }));
  const SPOT = [['zebra', 'Zebra', 'Every zebra has its own stripe pattern.'], ['gazelle', 'Gazelle', 'Gazelles leap high to show they are too fit to chase.'],
    ['elephant', 'Elephant', 'An elephant\'s trunk has about 40,000 muscles.'], ['giraffe', 'Giraffe', 'A giraffe\'s neck has seven bones, the same as yours.'],
    ['rhino', 'Rhino', 'A rhino\'s horn is made of the same stuff as fingernails.'], ['ostrich', 'Ostrich', 'Ostriches are the fastest birds on land.'],
    ['flamingo', 'Flamingo', 'Flamingos turn pink from the food they eat.'], ['alligator', 'Alligator', 'An alligator can grow about 3,000 teeth in its life.'],
    ['hippo', 'Hippo', 'Hippos can hold their breath for about five minutes.'], ['lion', 'Lion', 'A lion\'s roar can be heard from 8 km away.'],
    ['leopard', 'Leopard', 'Leopards carry their food up into trees.'], ['baboon', 'Baboon', 'Baboons live in big families called troops.']];
  const spotKey = (kind) => SPOT.find(([k]) => kind.startsWith(k))?.[0];   // elephant_b and elephant_calf are both "elephant"
  const saf = { herds: new Set(), spotted: new Set() };
  let safZoom = 0, watchFov = 30;
  const watchEye = new THREE.Vector3(), watchAt = new THREE.Vector3(), driveEye = new THREE.Vector3();
  function clearSighting() {
    saf.motion?.end();
    saf.motion = null;
  }
  function resetSafari() {
    clearSighting();
    Object.assign(saf, {
      hold: false, stop: 0, self: false, quiet: 0, encounter: null, watch: null, eye: null,
      met: new Set(), spotted: new Set(),
    });
    saf.herds.clear(); calmHerd(null);
    safZoom = 0; safariLookHeld = false; syncCameraMenu();
  }
  function safariOn() { return S.mode === 'safari' && (state === 'race' || state === 'done' || state === 'pause'); }
  function drawSpots() {
    $('rAnimals').querySelector('span').textContent = saf.spotted.size + ' / ' + SPOT.length;
    $('rSpotList').innerHTML = SPOT.map(([k, name]) => `<li class="${saf.spotted.has(k) ? 'got' : ''}"><i></i>${name}</li>`).join('');
    $('rSeenLbl').textContent = `${saf.spotted.size} of ${SPOT.length} spotted`;
  }
  function safariStep(dt) {
    if (state !== 'race' || !player) return;
    if (!saf.self && (keys.has('KeyW') || keys.has('ArrowUp'))) setSelf(true);
    const speed = Math.hypot(player.vx, player.vz);
    const s = player.ti * SAFARI.ds;

    // Self-drive keeps moving during the close-up, so its timer runs at any speed.
    if (saf.stop > 0 && (saf.self || speed < 1) && !saf.hold) saf.stop -= dt;
    if (saf.watch && saf.stop <= 0) { saf.watch = null; calmHerd(null); }
    if (saf.self && !saf.watch && saf.motion && safZoom < .035) clearSighting();
    if (saf.encounter && !saf.watch) {
      const delta = s - saf.encounter.s;
      if (delta < -SIGHTING_LEAD || delta > SIGHTING_TAIL || player.far > 90) {
        clearSighting();
        saf.encounter = null;
        saf.herds.clear();
        saf.quiet = 0;
      }
    }
    if (!saf.encounter && !saf.hold && speed >= 1) {
      saf.quiet += dt;
      if (saf.quiet >= QUIET_DRIVE && player.far <= 90) {
        const next = sightings.find(({ key, s: at }) => !saf.met.has(key) && s >= at - SIGHTING_LEAD && s <= at + SIGHTING_TAIL);
        if (next) {
          for (const a of getAnimals()) if (a.home.safari && spotKey(a.kind) === next.key) saf.herds.add(a.home);
          if (saf.herds.size) {
            saf.encounter = next;
            if (!saf.self && prepareSighting) {
              const herd = getAnimals().filter(a => saf.herds.has(a.home));
              saf.motion = prepareSighting(next.key, herd);
            }
          }
        }
      }
    }

    const pending = saf.encounter && !saf.met.has(saf.encounter.key);
    if (pending && s >= saf.encounter.s && !saf.hold) meetSighting();
    saf.motion?.update(dt, saf);
    player.cap = saf.self ? null : saf.hold || saf.stop > 0 ? 0 :
      pending && s >= saf.encounter.s - 18 ? SAFARI_CRAWL : SAFARI_SPEED;
  }

  // Map shortcut: put the car on the bush track just before this stop, as the direct links do.
  function jumpToSighting(key) {
    const at = sightings.find(o => o.key === key);
    if (!at || !player) return;
    if (saf.self) setSelf(false);
    clearSighting();
    saf.encounter = null; saf.herds.clear(); saf.hold = false; saf.stop = 0; saf.watch = null; calmHerd(null);
    saf.met.delete(key);
    placeOnTrack(player, Math.round((at.s - 15) / SAFARI.ds));
    player.cap = SAFARI_SPEED;
    updateProgress(player); syncCar(player, 0); camH = player.h; snap = true;
    saf.quiet = QUIET_DRIVE;
    dust.clear(); ruts.reset();
    toast(SPOT.find(([k]) => k === key)[1], 1500);
  }
  function meetSighting() {
    const { key } = saf.encounter;
    saf.met.add(key);
    const [, name, fact] = SPOT.find(([k]) => k === key);
    if (!saf.spotted.has(key)) { saf.spotted.add(key); drawSpots(); toast(`${name}. ${fact}`, 7000); }
    let best = null, score = Infinity;
    for (const a of getAnimals()) {
      if (!saf.herds.has(a.home) || a.kind.endsWith('_calf')) continue;
      const p = a.body.position;
      const cost = Math.hypot(p.x - player.x, p.z - player.z) + grassCoverAt(p.x, p.z) * 48;
      if (cost < score) { best = a; score = cost; }
    }
    if (!best) return;
    // A drag or camera selection from the last stretch cannot block the next animal.
    safariLookHeld = false;
    syncCameraMenu();
    saf.watch = best;
    saf.eye = pickWatchSpot(best);
    saf.stop = SAFARI_STOP_FOR;
    saf.motion?.begin(saf);
    calmHerd(saf.watch.home, saf.eye);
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
    const baboon = a.kind === 'baboon';
    const D = clamp(watchSize(a) / Math.tan(17 * Math.PI / 180), Math.max(baboon ? 8 : 10, a.m.length * 2.6), 30);   // for a big animal right beside the track the eye stays back by the car
    // eye height over the ground: above the tips of the tall grass for a big animal, lower for a small one, so the
    // view of a gazelle or a flamingo is level with a strip of sky, not looking down on its back
    const WATCH_UP = clamp(1.25 + a.m.height * 0.45, 1.7, 2.6);
    const ty = p.y + a.m.height * 0.5, toCar = Math.atan2(player.x - p.x, player.z - p.z);
    const near = allSolids.filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < D + 10);
    const others = getAnimals().filter((b) => b !== a && saf.herds.has(b.home) && Math.hypot(b.body.position.x - p.x, b.body.position.z - p.z) < D + 6);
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
      if (baboon) cost += Math.max(0, 0.3 - Math.cos(th - a.yaw)) * 6;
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
    // A moving subject stays in place while the camera pulls back to the car.
    if (on && !saf.watch) clearSighting();
    saf.self = on; player.isAI = !on; player.cap = on ? null : SAFARI_SPEED; player.arcade = on && S.handling === 0;
    if (!on) { player.skill = 0.5; player.lane = 0; player.stuck = 0; }
    saf.hold = false; saf.stop = 0; saf.watch = null; calmHerd(null); syncRide();
    document.body.classList.toggle('rself', on); show('rTouch', MOBILE && on);
    if (!safariLookHeld) { yawTarget = on ? RALLY_YAW : SAFARI_YAW; pitchTarget = on ? RALLY_PITCH : SAFARI_PITCH; }
    toast(on ? 'You’re driving' : 'Guided ride', 1500);
  }
  const P3 = new THREE.Vector3(), P4 = new THREE.Vector3();
  function photo() {
    if (!safariOn() || state !== 'race' || freeCamera) return;
    const fl = $('rFlash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
    audio.beep?.(false);
    // the animal nearest the middle of the picture, in front of the camera and within range
    let best = null, bestD = 0.5;
    for (const a of getAnimals()) {
      if (!a.body.visible || (!offTour() && !saf.herds.has(a.home))) continue;
      P3.copy(a.body.position); P3.y += a.m.height * 0.5;
      if (P3.distanceTo(camera.position) > PHOTO_RANGE) continue;
      // in front of the camera? (worked out here, not from "is it drawn": animals out of view are not drawn)
      if (P4.copy(P3).applyMatrix4(camera.matrixWorldInverse).z > -1) continue;
      P3.project(camera);
      const d = Math.hypot(P3.x, P3.y);
      if (d < bestD) { bestD = d; best = a; }
    }
    const key = best && spotKey(best.kind);
    if (!key) { toast('Centre an animal in the frame', 2200); return; }
    const [, name, fact] = SPOT.find(([k]) => k === key);
    if (saf.spotted.has(key)) { toast('Photo: ' + name.toLowerCase() + '.', 2000); return; }
    saf.spotted.add(key); drawSpots();
    toast(`${name}. ${fact}`, 5200);
  }
  function safariEnd() {
    clearSighting();
    saf.self = false; saf.watch = null; saf.herds.clear(); calmHerd(null); player.isAI = true; player.cap = 0; state = 'done'; resultT = 0;
    document.body.classList.remove('rself'); show('rTouch', false);
    const n = saf.spotted.size;
    $('rRTitle').textContent = 'Safari finished';
    $('rRList').innerHTML = SPOT.map(([k, name]) => `<li class="${saf.spotted.has(k) ? 'me' : ''}"><span></span><i style="background:${saf.spotted.has(k) ? '#ffd21f' : 'transparent'};border:1px solid #fff"></i><span>${name}</span><span>${saf.spotted.has(k) ? 'Spotted' : 'Missed'}</span></li>`).join('');
    $('rRNote').textContent = n === SPOT.length ? `You spotted all ${SPOT.length} kinds of animal.` : `You spotted ${n} of ${SPOT.length} kinds of animal.`;
    $('rAgain').textContent = 'Ride again';
    show('rSafari', false); show('rResult', true);
  }
  function syncRide() {
    $('rSelf').querySelector('span').textContent = saf.self ? 'Guided ride' : 'Drive';
    $('rSelf').setAttribute('aria-pressed', String(saf.self));
    $('rSelf').title = saf.self ? 'Return to guided ride' : 'Drive yourself';
    const hold = $('rHold');
    hold.innerHTML = saf.hold ? safariIcons.play + 'Continue' : safariIcons.pause + 'Stop ride';
    hold.title = saf.hold ? 'Continue ride' : 'Stop ride';
    hold.setAttribute('aria-label', hold.title);
    hold.setAttribute('aria-pressed', String(saf.hold));
  }
  $('rHold').onclick = () => { saf.hold = !saf.hold; syncRide(); togglePause(); };
  $('rPhoto').onclick = () => { closeViews(true); photo(); };
  $('rSelf').onclick = () => { togglePause(); setSelf(!saf.self); };

  const gauge = root.querySelector('.tach i');
  let lastSpeed = -1;
  function update(dt) {
    if (!player) return;
    if (freeCamera) { coastPlayer.update(dt); return; }
    if (state === 'pause') { if (!shot.active) updateCam(0); return; }
    if (state === 'menu') {
      player.tick?.(player, dt);
      updateCam(dt);
      return;
    }
    const action = S.action && state === 'race' && !safariOn() && !kidOn() && !orbitDrag &&
      (view().cam === 'rally' || view().cam === 'chase');
    if (!action) shot.reset();
    dt *= shot.rate;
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
        if (running) { if (kidOn() && state === 'race') (c === player ? kidDrive : kidRival)(c); else if (c.isAI) aiDrive(c); else readInput(); }
        else { c.inp.steer = c.inp.throttle = c.inp.brake = 0; c.inp.hand = 1; }
        if (c === player && state === 'race' && !safariOn() && !kidOn() && crossPad(c, H)) audio.boost();
        stepCar(c, H, stones);
        if (c === player && action) shot.update(c, true);
        collideCar(c, grid, (car, ap) => { if (car === player) { audio.crash(clamp(ap / 25, 0.2, 1)); shake = Math.max(shake, clamp(ap / 40, 0, 0.4)); } });
      }
      collideCars(cars, (car, ap) => { if (ap > 3) audio.thud(clamp(ap / 20, 0.2, 0.8)); });
      if (running) { props.stepFlags(cars, H); raceT += H; }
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
          if (kidOn()) { player.finishT = raceT; finish(); toast('Finished!', 2500); continue; }
          const isBest = !best[bk(player.id)] || lap < best[bk(player.id)];
          if (isBest) { best[bk(player.id)] = lap; localStorage.setItem('rallyBest', JSON.stringify(best)); }
          $('rBest').textContent = 'BEST ' + fmt(best[bk(player.id)]);
          if (player.lap >= S.laps) { player.finishT = raceT; finish(); toast('Finished  ' + fmt(raceT), 2500); }
          else toast((isBest ? 'Best lap!  ' : 'Lap  ') + fmt(lap), 2500);
        } else if (c.lap >= laps()) c.finishT = raceT;
      }
      if (kidOn() && c === player && state === 'race') {   // stopped, off the road or turned round: back on it by itself
        const fw = Math.sin(c.h) * STAGE.tx[c.ti] + Math.cos(c.h) * STAGE.tz[c.ti];
        c.lost = Math.abs(c.vf) < 1.5 || fw < 0 || c.far > 9 ? (c.lost || 0) + dt : 0;
        if (c.lost > 2) { c.lost = 0; placeOnTrack(c, c.ti, 0); camH = c.h; snap = true; }
      }
      if (c.isAI && (c !== player || safariOn())) { c.stuck = safariOn() && (saf.hold || saf.stop > 0 || state !== 'race') ? 0 : Math.abs(c.vf) < 1.5 && running ? c.stuck + dt : 0; if (c.stuck > 3.5 || c.far > 40) placeOnTrack(c, c.ti, 0); }
      syncCar(c, dt, c === player ? suspension.extension(c, shot.mix) : 0); effects(c, dt);
    }
    jet(player);
    suspension.update(player, shot.active && player.air > 0);
    root.classList.toggle('actionShot', shot.active);
    const lastApproach = timed && player.half === 3 && player.lap === laps() - 1 && player.ti > STAGE.N * 0.84;
    props.signals(state === 'count' ? count : state === 'menu' ? 3.5 : 0, lastApproach || state === 'done', state === 'done', dt);
    if (state === 'done' && resultT > 0 && (resultT -= dt) <= 0) showResult();
    dust.step(dt);
    ruts.follow(player.x, player.z);
    updateCam(dt);

    if (safariOn()) {
      if ((hudT -= dt) <= 0) { hudT = 0.1; drawMap(); if (bigOpen) drawBig(); }
    } else if (state !== 'menu') {
      const sp = Math.hypot(player.vx, player.vz);
      const kph = Math.round(sp * 3.6);
      if (lastSpeed !== kph) {
        lastSpeed = kph;
        $('rSpd').textContent = kph;
        gauge.style.transform = 'scaleX(' + Math.min(1, kph / 210) + ')';
      }
      root.classList.toggle('boosting', player.boost > 0 && !!player.inp.throttle);
      if (timed) $('rTime').textContent = fmt(state === 'race' || state === 'done' ? (player.finishT ?? raceT) : 0);
      if (timed) {
        const lap = 'Lap ' + Math.min(player.lap + 1, S.laps) + ' / ' + S.laps;
        if ($('rLap').textContent !== lap) $('rLap').textContent = lap;
        let pos = 1;
        for (const c of cars) if (c !== player && (c.finishT != null ? (player.finishT == null || c.finishT < player.finishT) : player.finishT == null && c.prog > player.prog)) pos++;
        const key = cars.length > 1 ? pos + '/' + cars.length : '';
        if ($('rPos').textContent !== key) $('rPos').innerHTML = key ? `${pos}<small>/${cars.length}</small>` : '';
      } else if ($('rPos').textContent) $('rPos').textContent = '';
      const surface = state === 'count' ? '' : shot.active ? 'SLOW MOTION' : player.boost > 0 && player.inp.throttle ? 'NITRO' : practice && player.cap === 0 ? (MOBILE ? 'Hold gas' : 'Hold W or ↑') : !practice && player.far > 25 ? `Off the road · ${Math.round(player.far)} m${MOBILE ? '' : ' (R)'}` : player.surf.name;
      if ($('rSurf').textContent !== surface) $('rSurf').textContent = surface;
      const fw = Math.sin(player.h) * STAGE.tx[player.ti] + Math.cos(player.h) * STAGE.tz[player.ti];
      player.wrong = timed && state === 'race' && fw < -0.4 && player.vf > 4 && player.far < 15 ? (player.wrong || 0) + dt : 0;
      show('rWrong', player.wrong > 1.2);
      if ((hudT -= dt) <= 0) { hudT = 0.1; drawMap(); if (bigOpen) drawBig(); }
    }
    audio.setEngine(clamp(Math.abs(player.vf) / VMAX, 0, 1), state === 'count' ? (keys.has('ArrowUp') || keys.has('KeyW') || touch.g ? 0.7 : 0) : state === 'menu' ? 0 : player.inp.throttle, player.contacts === 0, state !== 'menu', shot.rate);
    audio.setSkid(state !== 'menu' && player.contacts && player.surf !== SURF.water ? clamp((Math.abs(player.vl) - 2) / 10, 0, 1) : 0);
    audio.setWind(state === 'menu' ? 0 : clamp(Math.abs(player.vf) / VMAX, 0, 1));
  }

  return {
    updateStageProps(camera) { props.update(camera, active && !safariOn() && !kidOn()); },
    get blur() {
      if (!S.blur || !player || state !== 'race' || freeCamera || safariOn() || kidOn() || orbitDrag) return 0;
      if (view().cam !== 'rally' && view().cam !== 'chase') return 0;
      const returnToSpeed = (1 - shot.mix) * THREE.MathUtils.smoothstep(shot.rate, 0.4, 1);
      return returnToSpeed * THREE.MathUtils.smoothstep(player.vf, 17, 46) * (player.boost > 0 && player.inp.throttle ? 0.055 : 0.035);
    },
    get active() { return active; },
    get timeScale() { return shot.rate; },
    get freeCamera() { return freeCamera; },
    get car() { return player; },
    get cars() { return cars; },
    get state() { return state; },
    enter(mode, jumpId) {
      if (mode === 'rally' && S.mode !== 'solo') { S.mode = 'cpu'; save(); }
      else if (mode === 'safari') { S.mode = 'safari'; save(); }
      active = true; document.body.classList.add('driving');
      audio.start(); audio.setMuted(S.mute);   // inside the click, so the browser lets the sound play
      // A direct jump starts just one load, even with rivals saved as the default.
      if (mode === 'jump') {
        state = 'loading';
        return startJump(jumpId);
      }
      showMenu();
      if (mode === 'bluey') { S.mode = 'kid'; save(); syncMenu(); setupCars(); menuScreen('kid'); }   // same as the Bluey Mode button
      return setupP;
    },
    exit() {
      leavePractice();
      endFreeCamera(false);
      props.resetFlags(); props.signals(3.5, false, false, 0);
      active = false; state = 'off'; document.body.classList.remove('driving', 'rfree', 'rsafari', 'rself', 'rkid'); show('rSafari', false); toggleBig(false);
      for (const id of ['rHud', 'rBtns', 'rTouch', 'rResult', 'rPause', 'rVis', 'rCount', 'rGarage', 'rMenu']) show(id, false);
      loadId++;
      for (const c of cars) removeCar(c, scene);
      const at = player ? { x: player.x, z: player.z, h: player.h } : null;
      cars = []; player = null; resetSafari(); dust.clear(); audio.setEngine(0, 0, false, false); audio.setSkid(0); audio.setWind(0); audio.suspend();
      if (camera.view?.enabled) camera.clearViewOffset();
      camera.fov = baseFov; camera.updateProjectionMatrix();
      return at;
    },
    start: startRace, startJump,
    photo, get safari() { return saf; },
    // the line of sight the grass keeps clear at a Safari stop: to the lower part of the animal's body
    get watchLine() {
      const a = safariOn() && safZoom > 0.02 ? saf.watch : null; if (!a) return null;
      const p = a.body.position;
      const at = saf.motion?.aim;
      return { x: at?.x ?? p.x, y: p.y + a.m.height * 0.12, z: at?.z ?? p.z, half: a.m.length * 0.65, on: safZoom * safZoom * (3 - 2 * safZoom) };
    },
    get parkedAtSighting() {
      return safariOn() && !saf.self && safZoom > 0.9 && player.cap === 0 &&
        camera.position.distanceToSquared(player.g.position) > 12 * 12;
    },
    get safariHerds() { return safariOn() && !offTour() ? saf.herds : null; },
    update,
    flush() { ruts.flush(renderer); },
    ruts,
    setBaseFov(f) { baseFov = f; },
    setFps(f) { $('rFps').textContent = Math.round(f) + ' FPS'; },
    syncMenu,
  };
}
