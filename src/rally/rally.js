// Rally mode: drive the stage carved into the coast (world/stage.js) in any of the Driftline Rally cars.
// Owns its cars, camera, controls, timing, HUD, garage, and the wheel effects (tyre tracks, dust, spray).
import * as THREE from 'three/webgpu';
import { heightJ, STAGE } from '../world/coast.js';
import { HW } from '../world/stage.js';
import { VMAX, SURF, loadTemplate, makeCar, removeCar, placeOnTrack, stepCar, collideCar, collideCars, solidGrid, updateProgress, aiDrive, syncCar, wrapA } from './car.js';
import { createDust } from './dust.js';
import { createRuts } from './ruts.js';
import { createAudio } from './audio.js';
import { createStageProps } from './stage-props.js';

const H = 1 / 120;   // physics step
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = (t) => { if (t == null) return '--:--.--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
const SPLASH = new THREE.Color('#e8f6fa'), RIVAL_PAINT = ['#d83a2e', '#2f6fd8', '#f2b01e'];
const VIEWS = [
  { name: 'Chase', dist: 1, pitch: 0.3 },
  { name: 'Chase, far', dist: 1.45, pitch: 0.36 },
  { name: 'Bonnet', bonnet: true },
  { name: 'Heli', dist: 2.6, pitch: 0.85 },
];

export function createRally({ scene, camera, renderer, dom, sunDir, solids }) {
  const S = Object.assign({ car: 'impreza', view: 0, rivals: 0, arcade: false, mute: false }, JSON.parse(localStorage.getItem('rallySettings') || '{}'));
  const save = () => localStorage.setItem('rallySettings', JSON.stringify(S));
  const best = JSON.parse(localStorage.getItem('rallyBest') || '{}');   // car id -> best lap (s)
  const dust = createDust(scene, sunDir), ruts = createRuts(), audio = createAudio();
  const props = createStageProps(scene);
  const grid = solidGrid([...solids, ...props.solids]);
  let cars = [], player = null, active = false, state = 'off', count = 0, raceT = 0, lapStart = 0, lastLap = null, acc = 0, loadId = 0;
  let catalog = [];
  const catalogP = fetch(import.meta.env.BASE_URL + 'cars/cars.json').then((r) => r.json()).then((l) => (catalog = l)).catch(() => []);

  // ---------- HUD, touch pads, garage ----------
  const el = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); Object.assign(e, attrs); if (html) e.innerHTML = html; return e; };
  const hud = el('div', { id: 'rallyHud' }, `
    <div class="rh-top"><div class="rh-box"><div class="rh-lbl">Stage</div><div id="rhTime">0:00.00</div><div class="rh-sub" id="rhLap">Lap 1</div></div>
    <div class="rh-box"><div class="rh-lbl">Best</div><div id="rhBest">--:--.--</div><div class="rh-sub" id="rhLast">Last --:--.--</div></div></div>
    <div class="rh-speed"><span id="rhSpd">0</span><small>km/h</small><div class="rh-sub" id="rhSurf">Gravel</div></div>
    <div id="rhMsg"></div><div id="rhCount"></div>
    <div class="rh-btns"><button class="pill" id="rhCar">Car</button><button class="pill" id="rhCam">View</button><button class="pill" id="rhReset">Reset</button></div>`);
  const pads = el('div', { id: 'rallyPads' }, `<div class="rp-l"><button data-k="l">◀</button><button data-k="r">▶</button></div>
    <div class="rp-r"><button data-k="h">HB</button><button data-k="b">Brake</button><button data-k="g">Gas</button></div>`);
  const garage = el('div', { id: 'garage', role: 'dialog' }, `<div class="edHead"><b>Garage</b><span class="edBtns"><button id="gClose">Done</button></span></div>
    <div class="row static"><span>Handling</span><span class="seg" id="gHand"><button data-v="0">Rally</button><button data-v="1">Arcade</button></span></div>
    <div class="row static"><span>CPU rivals</span><span class="seg" id="gRiv"><button data-v="0">0</button><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button></span></div>
    <div id="gList"></div><div class="help" id="gCredit"></div>`);
  document.body.append(hud, pads, garage);
  const $ = (id) => document.getElementById(id);
  const msg = (t, ms = 1600) => { const m = $('rhMsg'); m.textContent = t; m.classList.add('on'); clearTimeout(msg.t); msg.t = setTimeout(() => m.classList.remove('on'), ms); };

  const touch = { l: 0, r: 0, g: 0, b: 0, h: 0 };
  pads.querySelectorAll('button').forEach((b) => {
    const k = b.dataset.k, on = (v) => (e) => { e.preventDefault(); touch[k] = v; b.classList.toggle('on', !!v); };
    b.addEventListener('pointerdown', on(1)); b.addEventListener('pointerup', on(0)); b.addEventListener('pointercancel', on(0)); b.addEventListener('pointerleave', on(0));
  });
  const keys = new Set();
  addEventListener('keydown', (e) => {
    if (!active || (e.target.closest && e.target.closest('input, textarea'))) return;
    keys.add(e.code);
    if (e.code === 'KeyR') resetCar();
    if (e.code === 'KeyC') setView(S.view + 1);
    if (e.code === 'KeyG') openGarage(!garage.classList.contains('open'));
    if (e.code === 'KeyM') { S.mute = !S.mute; audio.setMuted(S.mute); save(); msg(S.mute ? 'Sound off' : 'Sound on'); }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  $('rhCam').onclick = () => setView(S.view + 1);
  $('rhReset').onclick = () => resetCar();
  $('rhCar').onclick = () => openGarage(true);
  $('gClose').onclick = () => openGarage(false);
  const seg = (id, get, set) => { const e = $(id), mark = () => e.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.v === get())); e.onclick = (ev) => { if (ev.target.dataset.v === undefined) return; set(+ev.target.dataset.v); mark(); save(); }; mark(); };
  seg('gHand', () => (S.arcade ? 1 : 0), (v) => { S.arcade = !!v; if (player) player.arcade = S.arcade; });
  seg('gRiv', () => S.rivals, (v) => { S.rivals = v; if (active) start(); });
  async function openGarage(on) {
    garage.classList.toggle('open', on);
    if (!on) return;
    await catalogP;
    const list = $('gList'); list.innerHTML = '';
    for (const cls of [...new Set(catalog.map((c) => c.cls))]) {
      list.append(el('div', { className: 'help' }, `<b>${cls}</b>`));
      const g = el('div', { className: 'chips' });
      for (const c of catalog.filter((x) => x.cls === cls)) {
        const b = el('button', { className: c.id === S.car ? 'on' : '' }, c.name);
        b.onclick = () => { S.car = c.id; save(); openGarage(false); start(); };
        g.append(b);
      }
      list.append(g);
    }
    const cur = catalog.find((c) => c.id === S.car);
    $('gCredit').textContent = cur ? 'Model: ' + cur.credit : '';
  }

  // ---------- camera: drag to look round the car, it swings back behind ----------
  let view = VIEWS[S.view % VIEWS.length], camH = 0, yawOff = 0, pitchOff = 0, drag = null, baseFov = camera.fov;
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), look = new THREE.Vector3(), V = new THREE.Vector3();
  function setView(i) { S.view = ((i % VIEWS.length) + VIEWS.length) % VIEWS.length; view = VIEWS[S.view]; save(); msg(view.name); snap = true; }
  let snap = true;
  dom.addEventListener('pointerdown', (e) => { if (active && e.isPrimary) drag = { x: e.clientX, y: e.clientY }; });
  dom.addEventListener('pointermove', (e) => {
    if (!active || !drag || !e.isPrimary) return;
    yawOff -= (e.clientX - drag.x) * 0.006; pitchOff = clamp(pitchOff + (e.clientY - drag.y) * 0.004, -0.25, 0.9); drag.x = e.clientX; drag.y = e.clientY;
  });
  addEventListener('pointerup', () => { drag = null; });
  function updateCam(dt) {
    const c = player, k = snap ? 1 : 1 - Math.exp(-dt * 6);
    if (!drag) { yawOff *= Math.exp(-dt * 1.1); pitchOff *= Math.exp(-dt * 1.1); }
    camH += wrapA(c.h - camH) * (snap ? 1 : 1 - Math.exp(-dt * (view.bonnet ? 12 : 4.2)));
    const sp = clamp(Math.hypot(c.vx, c.vz) / VMAX, 0, 1);
    if (view.bonnet) {
      const sh = Math.sin(c.h), ch = Math.cos(c.h), up = c.bodyBox.max.y * 0.82, fwd = c.bodyBox.max.z * 0.15;
      camera.position.set(c.x + sh * fwd, c.y + up, c.z + ch * fwd);
      camera.rotation.set(-c.pitch * 0.6 - 0.04 - pitchOff * 0.3, c.h + Math.PI + yawOff, c.roll * 0.5, 'YXZ');
    } else {
      const size = Math.max(c.size.x, c.size.z), dist = Math.max(6.4, size * 1.45) * view.dist + sp * 2.2;
      const pitch = view.pitch + pitchOff, orbit = camH + yawOff;
      camTgt.set(c.x, c.y + c.size.y * 0.55, c.z);
      const back = dist * Math.cos(pitch);
      camPos.x = camTgt.x - Math.sin(orbit) * back; camPos.z = camTgt.z - Math.cos(orbit) * back;
      camPos.y += (camTgt.y + dist * Math.sin(pitch) - camPos.y) * (snap ? 1 : k);
      const g = Math.max(heightJ(camPos.x, camPos.z), 0) + 0.9; if (camPos.y < g) camPos.y = g;
      camera.position.copy(camPos);
      const ahead = dist * 0.32 * Math.max(0, Math.cos(yawOff));
      look.copy(camTgt).add(V.set(Math.sin(camH) * ahead, 0.15, Math.cos(camH) * ahead));
      camera.lookAt(look);
    }
    // speed feel: the lens widens and the view shakes a little near top speed and over rough ground
    const fov = baseFov + sp * Math.sqrt(sp) * 14;
    if (Math.abs(camera.fov - fov) > 0.02) { camera.fov += (fov - camera.fov) * (snap ? 1 : 1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    let bump = 0; for (const w of c.wheels) { bump += Math.abs(w.comp - (w.pc ?? w.comp)); w.pc = w.comp; }
    shake = Math.max(shake * Math.exp(-dt * 7), clamp(bump * 1.6, 0, 0.12), c.contacts && sp > 0.75 ? (sp - 0.75) * 0.25 : 0);
    if (shake > 0.002 && !view.bonnet) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; }
    snap = false;
  }
  let shake = 0;

  // ---------- cars ----------
  async function start() {
    const id = ++loadId;
    await catalogP;
    const entry = catalog.find((c) => c.id === S.car) || catalog[0];
    msg('Loading ' + entry.name + '...', 8000);
    const rivals = catalog.filter((c) => c.cls === 'Rally' && c.id !== entry.id).sort(() => Math.random() - 0.5).slice(0, S.rivals);
    let tpls;
    try { tpls = await Promise.all([entry, ...rivals].map((c) => loadTemplate(import.meta.env.BASE_URL + c.file))); }
    catch (e) { msg('Could not load the car: ' + e.message, 5000); return; }
    if (id !== loadId || !active) return;
    for (const c of cars) removeCar(c, scene);
    cars = []; dust.clear(); ruts.reset();
    player = makeCar(tpls[0], scene, { name: 'You' }); player.id = entry.id; player.arcade = S.arcade;
    cars.push(player);
    rivals.forEach((r, k) => { const c = makeCar(tpls[k + 1], scene, { isAI: true, name: r.name, paint: RIVAL_PAINT[k] }); c.skill = 0.86 + 0.05 * k; c.lane = [-2, 2, 0][k]; c.id = r.id; cars.push(c); });
    const N = STAGE.N;
    cars.forEach((c, k) => placeOnTrack(c, N - 5 - k * 5, k === 0 ? 0 : (k % 2 ? 2.2 : -2.2)));
    cars.forEach((c) => { c.lap = 0; c.half = 0; c.ti = updateProgressSeed(c); });
    audio.setCar(entry.id); audio.start(); audio.setMuted(S.mute);
    state = 'count'; count = 3.5; raceT = 0; lapStart = 0; lastLap = null; snap = true; camH = player.h; yawOff = pitchOff = 0;
    $('rhBest').textContent = fmt(best[entry.id]); $('rhLast').textContent = 'Last --:--.--'; $('rhLap').textContent = 'Lap 1';
    msg(entry.name, 2000);
  }
  const updateProgressSeed = (c) => { updateProgress(c); return c.ti; };
  function resetCar() {
    if (!player) return;
    const i = player.ti, lat = clamp((player.x - STAGE.px[i]) * STAGE.nx[i] + (player.z - STAGE.pz[i]) * STAGE.nz[i], -2, 2);
    placeOnTrack(player, i, lat); snap = true; msg('Back on the road');
  }

  // ---------- wheel effects ----------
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
      // tyre track: a short stamp every 25 cm while the wheel is on the ground
      if (w.contact && s.rut > 0) {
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
        const t = 0.92 + Math.random() * 0.16;
        tint.copy(s.col).multiplyScalar(t);
        dust.puff(w.wx, w.gy + 0.25, w.wz, -c.vx * 0.18 + (Math.random() - 0.5) * 2.4, 0.7 + Math.random() * 1.1, -c.vz * 0.18 + (Math.random() - 0.5) * 2.4,
          tint, 2.6 + Math.random() * 2.2, 1.6, (9 + slide * 0.5) * (loose > 1 ? 1.25 : 1), 0.34 * Math.min(1, loose), -0.12);
      }
    }
  }
  const tint = new THREE.Color();

  // ---------- controls ----------
  function readInput() {
    const i = player.inp, pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null;
    let steer = ((keys.has('ArrowLeft') || keys.has('KeyA') || touch.l) ? 1 : 0) - ((keys.has('ArrowRight') || keys.has('KeyD') || touch.r) ? 1 : 0);
    let gas = (keys.has('ArrowUp') || keys.has('KeyW') || touch.g) ? 1 : 0, brake = (keys.has('ArrowDown') || keys.has('KeyS') || touch.b) ? 1 : 0;
    let hand = (keys.has('Space') || touch.h) ? 1 : 0;
    if (pad) {
      const ax = pad.axes[0] || 0; if (Math.abs(ax) > 0.12) steer = -Math.sign(ax) * ((Math.abs(ax) - 0.12) / 0.88) ** 1.4;
      gas = Math.max(gas, pad.buttons[7]?.value || 0, pad.buttons[0]?.pressed ? 1 : 0); brake = Math.max(brake, pad.buttons[6]?.value || 0, pad.buttons[1]?.pressed ? 1 : 0);
      hand = Math.max(hand, pad.buttons[2]?.pressed ? 1 : 0);
    }
    i.steer = steer; i.throttle = gas; i.brake = brake; i.hand = hand;
  }

  // ---------- each frame ----------
  function update(dt) {
    if (!player) return;
    if (state === 'count') {
      const before = Math.ceil(count); count -= dt; const n = Math.ceil(count);
      if (n !== before && n >= 0 && n <= 3) { audio.beep(n === 0); $('rhCount').textContent = n === 0 ? 'GO' : n; $('rhCount').classList.add('on'); }
      if (count <= 0) { state = 'run'; setTimeout(() => $('rhCount').classList.remove('on'), 700); }
    }
    acc += dt; let steps = 0;
    while (acc >= H && steps++ < 8) {
      acc -= H;
      for (const c of cars) {
        if (state === 'run') { if (c.isAI) aiDrive(c); else readInput(); }
        else { c.inp.steer = c.inp.throttle = c.inp.brake = 0; c.inp.hand = 1; }
        stepCar(c, H);
        collideCar(c, grid, (car, ap) => { if (car === player) { audio.crash(clamp(ap / 25, 0.2, 1)); shake = Math.max(shake, clamp(ap / 40, 0, 0.4)); } });
      }
      collideCars(cars, (car, ap) => { if (ap > 3) audio.thud(clamp(ap / 20, 0.2, 0.8)); });
      if (state === 'run') raceT += H;
    }
    if (acc > H * 3) acc = 0;
    for (const c of cars) {
      if (updateProgress(c) && c === player && state === 'run') {
        const lap = raceT - lapStart; lapStart = raceT; lastLap = lap;
        const isBest = !best[player.id] || lap < best[player.id];
        if (isBest) { best[player.id] = lap; localStorage.setItem('rallyBest', JSON.stringify(best)); }
        $('rhBest').textContent = fmt(best[player.id]); $('rhLast').textContent = 'Last ' + fmt(lap);
        msg((isBest ? 'Best lap! ' : 'Lap ') + fmt(lap), 3000);
      }
      if (c.isAI) { c.stuck = Math.abs(c.vf) < 1.5 && state === 'run' ? c.stuck + dt : 0; if (c.stuck > 3.5 || c.far > 40) placeOnTrack(c, c.ti, 0); }
      syncCar(c, dt); effects(c, dt);
    }
    dust.step(dt);
    ruts.follow(player.x, player.z);
    updateCam(dt);

    // HUD
    const sp = Math.hypot(player.vx, player.vz);
    $('rhSpd').textContent = Math.round(sp * 3.6);
    $('rhTime').textContent = fmt(state === 'run' ? raceT - lapStart : 0);
    $('rhLap').textContent = 'Lap ' + (player.lap + 1) + (S.rivals ? '  ·  P' + (1 + cars.filter((c) => c !== player && c.prog > player.prog).length) : '');
    $('rhSurf').textContent = player.tdist < HW + 0.6 ? 'Stage · ' + player.surf.name : player.far > 25 ? `Off stage · ${Math.round(player.far)} m to the road (R)` : player.surf.name;
    const fw = Math.sin(player.h) * STAGE.tx[player.ti] + Math.cos(player.h) * STAGE.tz[player.ti];
    player.wrong = fw < -0.4 && player.vf > 4 && player.far < 15 ? (player.wrong || 0) + dt : 0;
    if (player.wrong > 1.5) msg('Wrong way', 600);

    audio.setEngine(clamp(Math.abs(player.vf) / VMAX, 0, 1), state === 'count' ? (keys.has('ArrowUp') || keys.has('KeyW') || touch.g ? 0.7 : 0) : player.inp.throttle, player.contacts === 0, true);
    audio.setSkid(player.contacts && player.surf !== SURF.water ? clamp((Math.abs(player.vl) - 2) / 10, 0, 1) : 0);
    audio.setWind(clamp(Math.abs(player.vf) / VMAX, 0, 1));
  }

  return {
    get active() { return active; },
    get car() { return player; },
    enter() {
      active = true; document.body.classList.add('driving');
      audio.start();   // inside the click, so the browser lets the sound play
      start();
    },
    exit() {
      active = false; document.body.classList.remove('driving'); openGarage(false);
      for (const c of cars) removeCar(c, scene);
      const at = player ? { x: player.x, z: player.z, h: player.h } : null;
      cars = []; player = null; dust.clear(); audio.setEngine(0, 0, false, false); audio.setSkid(0); audio.setWind(0); audio.suspend();
      camera.fov = baseFov; camera.updateProjectionMatrix();
      return at;
    },
    update,
    flush() { ruts.flush(renderer); },
    ruts,
    setBaseFov(f) { baseFov = f; },
  };
}
