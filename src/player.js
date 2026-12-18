// Two ways to move.
// Walk: W A S D or the stick to walk, drag to look, Shift to run, Space to jump.
// Fly: a free look-around camera. It never moves by itself.
//   PC: drag to look, W A S D move where you look, E / Space up, Q / C down, Shift much faster, wheel zooms in / out.
//   Phone: drag to look, the stick moves, pinch zooms in / out.
//   It moves faster the higher it is, so crossing the whole world is quick and close-up work stays fine.
// Scrolling or pinching out while walking takes off. The Walk button lands where you are. F switches too.
import * as THREE from 'three/webgpu';
import { HALF, heightJ, standJ, START } from './world/coast.js';

const EYE = 1.75, WALK = 4.2, RUN = 9, GRAVITY = 22, EDGE = HALF - 17;
const FLY_MIN = 14, FLY_PER_M = 1.1, FLY_MAX = 260, FLY_FAST = 4, FLY_CLEAR = 1.2, MAX_ALT = 900, FLY_EDGE = HALF - 24;

export function createPlayer(camera, dom, ui) {
  // walker
  const pos = new THREE.Vector3(START.x, 0, START.z);   // feet; start on the beach
  pos.y = standJ(pos.x, pos.z);
  let yaw = START.yaw, pitch = -0.03, vy = 0, onGround = true;

  // free camera
  const fly = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, dolly: 0 };
  let mode = 'walk', enabled = true, rallyFlight = false;
  const keys = new Set(), stick = { x: 0, y: 0 };
  const tmp = new THREE.Vector3(), lookAngles = new THREE.Euler();
  const floor = (x, z) => Math.max(heightJ(x, z), 0) + FLY_CLEAR;
  const above = () => Math.max(0, fly.pos.y - floor(fly.pos.x, fly.pos.z));
  const zoomBy = (notches) => { fly.dolly += notches * Math.max(3, above() * 0.22); };

  function startFlight(x, y, z, heading, tilt) {
    fly.pos.set(x, Math.max(y, floor(x, z)), z); fly.yaw = heading; fly.pitch = tilt; fly.dolly = 0;
  }
  const takeOff = () => { startFlight(pos.x, pos.y + EYE + 10, pos.z, yaw, -0.3); setMode('fly'); };
  function setMode(m) {
    if (m === 'walk' && mode === 'fly') {
      const x = THREE.MathUtils.clamp(fly.pos.x, -EDGE, EDGE), z = THREE.MathUtils.clamp(fly.pos.z, -EDGE, EDGE);
      pos.set(x, standJ(x, z), z); yaw = fly.yaw; pitch = -0.05; vy = 0;
    }
    mode = m; ui.onMode(m);
  }

  addEventListener('keydown', (e) => {
    if (!enabled) return;
    if (e.target.closest && e.target.closest('input, textarea')) return;
    if (e.code === 'KeyF') {
      if (!rallyFlight && !e.repeat) mode === 'walk' ? takeOff() : setMode('walk');
      return;
    }
    keys.add(e.code);
    if (e.code === 'Space' && mode === 'walk' && onGround) { vy = 6.5; onGround = false; }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', clearInput);
  const enterFly = () => { if (enabled && !rallyFlight && mode === 'walk') takeOff(); };
  ui.flyBtn.addEventListener('click', enterFly);
  ui.walkBtn.addEventListener('click', () => { if (enabled && !rallyFlight && mode === 'fly') setMode('walk'); });

  // wheel: zoom in / out in the air; while walking, scrolling out takes off
  dom.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!enabled) return;
    if (mode === 'walk') { if (e.deltaY > 0) takeOff(); return; }
    zoomBy(-Math.sign(e.deltaY));
  }, { passive: false });
  dom.addEventListener('contextmenu', (e) => e.preventDefault());

  // pointers: one finger or the mouse drags the view; two fingers pinch to zoom
  const pts = new Map(); let pinch = null;
  const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  dom.addEventListener('pointerdown', (e) => {
    if (!enabled) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { dom.setPointerCapture(e.pointerId); } catch {}
    if (pts.size === 2) pinch = spread();
  });
  dom.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p || !enabled) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size >= 2 && pinch) {
      const d = spread();
      if (mode === 'walk') { if (d < pinch * 0.85) { takeOff(); pinch = d; } }
      else { zoomBy((d - pinch) / 40); pinch = d; }
      return;
    }
    if (pts.size !== 1) return;
    const k = e.pointerType === 'touch' ? 0.0055 : 0.0032;
    if (mode === 'walk') { yaw -= dx * k; pitch = Math.max(-1.45, Math.min(1.3, pitch - dy * k)); }
    else { fly.yaw -= dx * k; fly.pitch = Math.max(-1.55, Math.min(1.55, fly.pitch - dy * k)); }
  });
  const up = (e) => { pts.delete(e.pointerId); pinch = pts.size === 2 ? spread() : null; };
  dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up); dom.addEventListener('lostpointercapture', up);

  // phone stick
  const base = ui.stick, knob = ui.knob;
  let stickId = null;
  const moveStick = (e) => {
    const r = base.getBoundingClientRect(), R = r.width / 2;
    let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
    const l = Math.hypot(dx, dy); if (l > R) { dx *= R / l; dy *= R / l; }
    stick.x = dx / R; stick.y = dy / R;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  base.addEventListener('pointerdown', (e) => {
    if (!enabled || stickId !== null) return;
    stickId = e.pointerId; base.setPointerCapture(e.pointerId); moveStick(e); e.stopPropagation();
  });
  base.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
  const endStick = (e) => { if (e.pointerId !== stickId) return; stickId = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  base.addEventListener('pointerup', endStick); base.addEventListener('pointercancel', endStick);
  base.addEventListener('lostpointercapture', endStick);
  function clearInput() {
    keys.clear();
    for (const id of pts.keys()) if (dom.hasPointerCapture(id)) dom.releasePointerCapture(id);
    pts.clear(); pinch = null;
    if (stickId !== null && base.hasPointerCapture(stickId)) base.releasePointerCapture(stickId);
    stickId = null; stick.x = stick.y = 0; knob.style.transform = '';
  }

  // ---------- free camera ----------
  function flyStep(dt) {
    let ix = stick.x, iz = stick.y, iy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    if (keys.has('KeyE') || keys.has('Space')) iy += 1;
    if (keys.has('KeyQ') || keys.has('KeyC')) iy -= 1;
    const len = Math.hypot(ix, iz); if (len > 1) { ix /= len; iz /= len; }
    const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const sp = Math.min(FLY_MAX, FLY_MIN + above() * FLY_PER_M) * (fast ? FLY_FAST : 1);

    camera.rotation.set(fly.pitch, fly.yaw, 0, 'YXZ');
    const look = tmp.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const step = fly.dolly * (1 - Math.exp(-10 * dt)); fly.dolly -= step;   // zoom eases in
    fly.pos.addScaledVector(look, -iz * sp * dt + step);
    fly.pos.x += Math.cos(fly.yaw) * ix * sp * dt; fly.pos.z -= Math.sin(fly.yaw) * ix * sp * dt;
    fly.pos.y += iy * sp * dt;

    fly.pos.x = THREE.MathUtils.clamp(fly.pos.x, -FLY_EDGE, FLY_EDGE);
    fly.pos.z = THREE.MathUtils.clamp(fly.pos.z, -FLY_EDGE, FLY_EDGE);
    const low = floor(fly.pos.x, fly.pos.z);
    if (fly.pos.y < low) { fly.pos.y = low; fly.dolly = 0; }
    fly.pos.y = Math.min(fly.pos.y, MAX_ALT);
    camera.position.copy(fly.pos);
  }

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  function update(dt) {
    if (mode === 'fly') { flyStep(Math.min(dt, 0.1)); return; }
    let ix = stick.x, iz = stick.y;
    if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    const len = Math.hypot(ix, iz); if (len > 1) { ix /= len; iz /= len; }
    const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');

    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(-fwd.z, 0, fwd.x);
    const sp = fast || Math.hypot(stick.x, stick.y) > 0.95 ? RUN : WALK;
    move.copy(fwd).multiplyScalar(-iz * sp * dt).addScaledVector(right, ix * sp * dt);
    pos.add(move);
    pos.x = Math.max(-EDGE, Math.min(EDGE, pos.x)); pos.z = Math.max(-EDGE, Math.min(EDGE, pos.z));
    const g = standJ(pos.x, pos.z);
    vy -= GRAVITY * dt; pos.y += vy * dt;
    if (pos.y <= g) { pos.y = g; vy = 0; onGround = true; }
    camera.position.set(pos.x, pos.y + EYE, pos.z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }
  return {
    update, enterFly,
    get mode() { return mode; },
    get pose() {
      return mode === 'fly'
        ? [fly.pos.x, fly.pos.z, fly.pos.y, fly.yaw, fly.pitch, mode]
        : [pos.x, pos.z, pos.y, yaw, pitch, mode];
    },
    get enabled() { return enabled; },
    set enabled(v) { enabled = v; if (!v) clearInput(); },
    startRallyFlight() {
      clearInput();
      lookAngles.setFromQuaternion(camera.quaternion, 'YXZ');
      const p = camera.position;
      startFlight(p.x, p.y, p.z, lookAngles.y, lookAngles.x);
      setMode('fly');
      rallyFlight = enabled = true;
    },
    stopRallyFlight() {
      rallyFlight = enabled = false;
      clearInput();
    },
    get aboveGround() { return camera.position.y - heightJ(camera.position.x, camera.position.z); },
    // for tests and the speed test: put the free camera at x, y, z looking newYaw / newPitch, or the walker at a spot
    place(x, z, y, newYaw, newPitch, newMode) {
      const m = newMode === 'map' ? 'fly' : newMode;
      if ((m ?? mode) === 'fly') {
        startFlight(x, y ?? heightJ(x, z) + 60, z, newYaw ?? fly.yaw, newPitch ?? -0.3);
        if (mode !== 'fly') { mode = 'fly'; ui.onMode('fly'); }
      } else {
        if (mode !== 'walk') { mode = 'walk'; ui.onMode('walk'); }
        pos.set(x, y ?? standJ(x, z), z); yaw = newYaw ?? yaw; pitch = newPitch ?? pitch;
      }
    },
    turn(d) { yaw += d; fly.yaw += d; },
  };
}
