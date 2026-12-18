// Loaded only by Safari. The normal animal mixer owns the gaits. A sighting briefly
// takes over a few bodies, keeping the same meshes, materials, terrain and shadows.
import { Vector3, LoopOnce, MathUtils } from 'three/webgpu';
import { heightJ } from './coast.js';
import { motionClip } from './animal-motion.js';
import { makeWings, makeContacts } from './wildlife-detail.js';
import spread from '../../wildlife/motion/Spread.json';
import feather from '../../wildlife/motion/feathers.json';
import climb from '../../wildlife/motion/Climb.json';

const ease = t => MathUtils.smoothstep(t, 0, 1);
const climbClip = motionClip(climb);
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
const wings = new WeakMap();
const SPREAD_EVERY = spread.duration + .9;   // seconds from one wing spread to the next
const BIRD_STOP = 2.18 + SPREAD_EVERY + spread.duration + .5;   // two full spreads

function take(a) {
  const saved = { position: a.body.position.clone(), yaw: a.yaw };
  a.directed = true;
  a.state = 'stand';
  a.target = null;
  a.lastDist = undefined;
  a.stuckT = 0;
  a.mixer.stopAllAction();
  a.cur = a.idle.reset().setEffectiveWeight(1).play();
  a.mixer.update(0);
  return () => {
    if (!a.directed) return;
    a.directed = false;
    a.mixer.stopAllAction();
    for (const action of [a.walk, a.run]) action?.reset().setEffectiveWeight(1);
    a.body.position.copy(saved.position);
    a.yaw = saved.yaw;
    a.body.rotation.set(0, a.yaw, 0, 'YXZ');
    a.cur = a.idle.reset().setEffectiveWeight(1).play();
    a.timer = 3;
    a.mixer.update(0);
  };
}

// Sample the small wing/neck layer on top of the idle pose. The mixer can skip
// unchanged keys so always put its previous values back before advancing it.
function stretch(a) {
  const tracks = Object.entries(spread.tracks).map(([key, data]) => {
    const q = a.body.getObjectByName(key.split('.')[0]).quaternion;
    return { q, data, base: q.clone(), first: q.clone(), next: q.clone() };
  });
  const restore = () => { for (const k of tracks) k.q.copy(k.base); };
  function sample(t) {
    const at = t * spread.frames, i = Math.min(Math.floor(at), spread.frames - 1);
    const weight = ease(t / .10) * ease((1 - t) / .10);
    for (const k of tracks) {
      k.base.copy(k.q);
      k.first.fromArray(k.data, i * 4).slerp(k.next.fromArray(k.data, (i + 1) * 4), at - i);
      k.q.slerp(k.first, weight);
    }
  }
  if (!wings.has(a)) {
    for (const k of tracks) k.q.fromArray(k.data);
    wings.set(a, makeWings(a, feather));
    restore();
  }
  const pose = wings.get(a);
  const yaw = a.yaw;
  let angle;
  return {
    duration: 8,
    update(t, dt, saf) {
      const p = a.body.position;
      angle ??= wrap(Math.atan2(saf.eye.x - p.x, saf.eye.z - p.z) - .46 - yaw);
      a.yaw = yaw + angle * ease(t / 2.45);
      a.body.rotation.y = a.yaw;
      restore();
      a.mixer.update(dt);
      // Owner 2026-12-17: 'they don't open the wings often enough'. Spread, rest a moment, spread again.
      const k = t - 2.18;
      const phase = k < 0 ? 0 : MathUtils.clamp((k % SPREAD_EVERY) / spread.duration, 0, 1);
      sample(phase);
      pose(phase);
    },
    reset() { restore(); pose(0); }
  };
}

// Integral of a smooth speed ramp. The paws and body cover the same ground,
// even in the first and last strides as the animal gains speed and settles.
function travel(t, duration, ramp) {
  const x = MathUtils.clamp(t, 0, duration);
  const u = Math.min(x, duration - x, ramp) / ramp;
  const edge = ramp * (u ** 3 - .5 * u ** 4);
  return x < ramp ? edge : x > duration - ramp ? duration - ramp - edge : x - ramp / 2;
}
function groundAction(a, cat) {
  const move = cat ? a.run : a.walk;
  const span = cat ? 5.4 : 4.8, ramp = cat ? .56 : .38;
  const stride = cat ? a.m.runStride : a.m.stride;
  const period = move.getClip().duration;
  const speed = stride / period;
  const start = cat ? -63 - (span - ramp) * speed / 2 : 262.55;
  move.reset().play().setEffectiveWeight(0);
  move.paused = true;
  return (t, dt) => {
    const local = t - (cat ? 1.8 : 1.15);
    const elapsed = travel(local, span, ramp);
    const amount = ease(local / ramp) * ease((span - local) / ramp);
    move.time = elapsed % period;
    move.setEffectiveWeight(amount);
    a.idle.setEffectiveWeight(1 - amount);
    a.mixer.update(dt);
    const x = start + elapsed * speed, z = cat ? -908.5 : -324.35;
    const p = a.body.position;
    p.set(x, heightJ(x, z) - (cat ? .014 : .001) * amount, z);
    a.yaw = Math.PI / 2;
    const slope = cat ? Math.atan2(heightJ(x + 1.36, z) - heightJ(x - .70, z), 2.06) : 0;
    const bank = cat ? Math.atan2(heightJ(x + .36, z - .24) - heightJ(x + .36, z + .24), .48) : 0;
    a.body.rotation.set(-slope, a.yaw, bank, 'YXZ');
  };
}

// The four paw paths were baked against this exact baobab's bark. Pelvis keys
// contain all the lift. Only the camera needs the separate ascent envelope.
function treeAction(a) {
  a.mixer.stopAllAction();
  const action = a.mixer.clipAction(climbClip);
  action.reset().setLoop(LoopOnce, 1).play();
  action.clampWhenFinished = true;
  action.paused = true;
  a.yaw = Math.PI;
  a.body.position.set(265, heightJ(265, -330) + 1.84, -326.982);
  a.body.rotation.set(-Math.PI / 2, a.yaw, 0, 'YXZ');
  return t => {
    const phase = MathUtils.clamp((t - 6.48) / climb.duration, 0, 1);
    action.time = phase * climb.duration;
    a.mixer.update(0);
    const frame = phase * climb.frames, i = Math.min(Math.floor(frame), climb.frames - 1);
    const step = 8 * MathUtils.lerp(climb.ascent[i], climb.ascent[i + 1], frame - i);
    return (Math.floor(step) + ease((step % 1 - .375) / .625)) * .231;
  };
}

const lagoonDistance = aspect => Math.max(3.08, 3.74 / aspect) / (2 * Math.tan(Math.PI / 12));
// Pick a bird AND an angle. Compare the flock in the image plane, allowing space
// for a background bird to finish a step during the glide. Done once per stop.
function lagoonView(herd, preferred, eye, aspect) {
  const at = preferred.body.position;
  const from = Math.atan2(eye.x - at.x, eye.z - at.z);
  const distance = lagoonDistance(aspect);
  let bird = preferred, yaw = from, best = Infinity;
  for (const a of herd) {
    const p = a.body.position;
    for (let i = -12; i <= 12; i++) {
      const turn = i * .09, angle = from + turn;
      const sin = Math.sin(angle), cos = Math.cos(angle);
      let score = turn * turn + (a === preferred ? 0 : .6) + 5 * Math.abs(p.y + .12);
      for (const other of herd) {
        if (other === a) continue;
        const dx = other.body.position.x - p.x, dz = other.body.position.z - p.z;
        const depth = distance - dx * sin - dz * cos;
        if (depth < .1) continue;
        const margin = other.state === 'walk' ? 2.1 : .72;
        const gap = (Math.abs(dx * cos - dz * sin) - margin) * distance / depth;
        score += 8 * Math.max(0, 1.96 - gap) ** 2;
      }
      if (score >= best) continue;
      const x = p.x + distance * sin, z = p.z + distance * cos;
      score += 10 * Math.max(0, heightJ(x, z) - .8);
      // Keep dark primaries clear of the near bank, especially at sunset.
      for (const back of [3, 7, 12]) {
        score += 3 * Math.max(0, heightJ(p.x - sin * back, p.z - cos * back) + .04);
      }
      if (score < best) { best = score; yaw = angle; bird = a; }
    }
  }
  return { bird, yaw };
}

export function safariActions(scene, camera, getOpt) {
  let shade;
  return (key, herd) => {
    const cat = key === 'leopard', troop = key === 'baboon', bird = key === 'flamingo';
    if (!cat && !troop && !bird || !getOpt('animals')) return null;
    const subject = herd[0];
    if (!subject || cat && !subject.m.runStride || troop && !subject.walk) return null;
    const climber = troop && getOpt('trees') ? herd[1] : null;
    const release = [];
    const aim = new Vector3(), eye = new Vector3(), pivot = new Vector3();
    let time = 0, spreadAction, move, rise, direction, started = false;
    if (!bird) {
      // Stage before the herd is first visible. Keep it in place through the
      // departing glide, then return the members to the normal roaming herd.
      release.push(take(subject));
      move = groundAction(subject, cat);
      move(0, 0);
      if (climber) {
        release.push(take(climber));
        rise = treeAction(climber);
        rise(0);
      }
      shade ??= makeContacts({ scene, heightJ });
    }
    return {
      aim,
      tree: !!climber,
      begin(saf) {
        started = true;
        if (bird) {
          const view = lagoonView(herd, saf.watch, saf.eye, camera.aspect);
          saf.watch = view.bird;
          direction = view.yaw;
          release.push(take(saf.watch));
          spreadAction = stretch(saf.watch);
          saf.stop = BIRD_STOP;
          saf.eye = eye;
        } else {
          saf.watch = subject;
          saf.eye = eye;
          saf.stop = climber ? 6.48 + climb.duration + 1.2 : cat ? 8.6 : 8;
        }
        // setCalm snapshots the view immediately, before the first ride tick.
        this.update(0, saf);
      },
      update(dt, saf) {
        if (!started || !saf.watch) { shade?.(); return; }
        time += dt;
        if (bird) {
          const p = saf.watch.body.position;
          const d = lagoonDistance(camera.aspect);
          aim.set(p.x, p.y + .92, p.z);
          eye.set(p.x + d * Math.sin(direction), aim.y + .46 + .053 * d, p.z + d * Math.cos(direction));
          eye.y = Math.max(eye.y, heightJ(eye.x, eye.z) + .38);
          spreadAction.update(time, dt, saf);
          return;
        }
        move(time, dt);
        const p = subject.body.position;
        const lift = rise ? rise(time) : 0;
        const blend = climber ? ease((time - 5.04) / 1.46) : 0;
        const climbing = blend >= .5;
        saf.watch = climbing ? climber : subject;
        aim.set(p.x + .08, p.y + (cat ? .80 : .45), p.z);
        if (climber) {
          const tree = climber.body.position;
          aim.lerp(pivot.set(tree.x, tree.y + lift - .025, tree.z + .29), blend);
        }
        const yaw = cat ? .18 - .23 * ease(time / 8.6) : .46 + .47 * blend;
        const height = cat ? 3.56 : 2.28 + .39 * blend;
        const width = cat ? 5.1 : 2.66 - .56 * blend;
        const distance = Math.max(height, width / camera.aspect) / (2 * Math.tan(Math.PI / 12));
        const up = cat ? .66 : .77 - .49 * blend;
        eye.set(aim.x + distance * Math.sin(yaw), aim.y + up, aim.z + distance * Math.cos(yaw));
        eye.y = Math.max(eye.y, heightJ(eye.x, eye.z) + .36);
        const near = saf.watch;
        if (getOpt('animals') && getOpt('shadows') && (!climbing || getOpt('trees'))) {
          near.body.updateMatrixWorld(true);
          shade(cat ? 'Gallop' : climbing ? 'Climb' : 'Stroll', near);
        } else shade();
      },
      end() {
        spreadAction?.reset();
        for (const restore of release) restore();
        shade?.();
      }
    };
  };
}
