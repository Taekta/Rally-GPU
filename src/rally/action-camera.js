// One shot per launch. The clock drives every car and the lap timer together.
// Keep the normal driving camera running underneath so a cut, pause or reset
// can always return to its exact pose with no residual orbit or zoom.
import * as THREE from 'three/webgpu';
import { JUMP_SPOTS, driveY } from '../world/coast.js';
import { rockTopAt } from '../world/rocks.js';
import { GRAV } from './car.js';

const smooth = THREE.MathUtils.smoothstep;
function remaining(c) {
  // Predict wheel contact with the actual run-out. A ramp with a drop has a
  // much longer descent than a level tabletop at the same launch speed.
  for (let t = 0.06; t <= 1.6; t += 0.025) {
    const ground = driveY(c.x + c.vx * t, c.z + c.vz * t);
    if (c.y + c.vy * t - GRAV * 0.5 * t * t <= ground + 0.16) return t;
  }
  return 1.6;
}

export function actionCamera(camera) {
  const normal = new THREE.Vector3(), target = new THREE.Vector3();
  let total = 0, start = 0, side = 1, mix = 0, rate = 1, angle = 0;
  let live = false, lens = 0, sampled = false;
  function restore() {
    if (!live) return;
    camera.position.copy(normal);
    camera.fov = lens; camera.updateProjectionMatrix();
    live = false;
  }
  function reset() {
    restore(); sampled = false; total = mix = 0; rate = 1;
  }
  function update(c, enabled) {
    if (!enabled || !c.air) { reset(); return; }
    if (!sampled && c.air >= 0.042) {
      sampled = true;
      if (c.vf < 18) return;
      const spot = JUMP_SPOTS.find(j => (c.airX - j.x) ** 2 + (c.airZ - j.z) ** 2 < 11 ** 2);
      if (!spot) return;
      const left = remaining(c);
      if (left < 0.25) return;
      start = c.air; total = start + left;
      side = spot.id === 'wood' || spot.id === '3' ? -1 : 1;
    }
    if (!total) return;
    const phase = Math.min(1, (c.air - start) / (total - start));
    // Cut to a low tracking shot just past the lip. Arc round the rear
    // quarter and ease into the driving view before the wheels touch.
    mix = 1 - smooth(phase, 0.42, 0.94);
    angle = side * (2.14 - phase * 1.32);
    rate = 1 - 0.69 * (1 - smooth(phase, 0.68, 0.98));
  }
  function frame(c, look) {
    if (mix < 0.001) return;
    normal.copy(camera.position); lens = camera.fov; live = true;
    const sin = Math.sin(c.h), cos = Math.cos(c.h);
    const length = Math.max(c.size.z, c.size.x);
    // Protect the roofline from the speed readout on high-sided vehicles.
    const tall = smooth(c.size.y / length, 0.37, 0.56);
    const center = c.y + c.size.y * 0.4 + tall * (c.size.y * 0.12 + 0.13);
    const distance = Math.max(length * 1.54, c.size.y * 3.18, length * 1.38 / camera.aspect);
    const behind = Math.hypot(normal.x - c.x, normal.z - c.z);
    const radius = behind + (distance - behind) * mix;
    // Land on the actual follow orbit, including steering lag or a recentering pan.
    const home = Math.atan2(c.x - normal.x, c.z - normal.z);
    const turn = c.h - angle - home;
    const heading = home + mix * Math.atan2(Math.sin(turn), Math.cos(turn));
    const x = c.x - Math.sin(heading) * radius, z = c.z - Math.cos(heading) * radius;
    // Drop below hub height near the apex so the hanging wheels and
    // suspension read against the sky, then rise for the run-out.
    const y = Math.max(c.y - 0.52, driveY(x, z) + 0.83, rockTopAt(x, z) + 0.8);
    camera.position.set(x, normal.y + (y - normal.y) * mix, z);
    const lead = 0.1 + 0.32 * smooth(camera.aspect, 0.8, 1.65);
    target.set(c.x + sin * lead, center - 0.18, c.z + cos * lead).lerp(look, 1 - mix);
    // Keep the whole car in portrait while filling more of a wide phone.
    const closeFov = THREE.MathUtils.clamp(57 / camera.aspect, 34, 58);
    camera.fov = lens + (closeFov - lens) * mix;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  }
  return { update, frame, reset, restore, get rate() { return rate; }, get mix() { return mix; }, get active() { return mix > 0.001; } };
}
