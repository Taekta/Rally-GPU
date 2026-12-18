import * as THREE from 'three/webgpu';
import { Fn, If, float, texture, uniform } from 'three/tsl';
import { ss } from '../noise.js';
import { heightJ } from './coast.js';

const SIZE = 128, CELL = 0.28, SPAN = SIZE * CELL;
const UPDATE_STEP = 1 / 18;

// A small moving patch of pressure under the nearby animals. Each blade only reads its own root.
export function createAnimalPressure() {
  const pixels = new Uint8Array(SIZE * SIZE);
  const map = new THREE.DataTexture(pixels, SIZE, SIZE, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const origin = uniform(new THREE.Vector2());
  const active = uniform(0);
  let next = 0, stampCount = 0;
  const foot = new THREE.Vector3();

  function stamp(x, z, halfW, halfL, sin, cos, strength) {
    const r = Math.max(halfW, halfL);
    const px = (x - origin.value.x) / CELL - 0.5, pz = (z - origin.value.y) / CELL - 0.5;
    const range = r / CELL;
    const x0 = Math.max(0, Math.floor(px - range)), x1 = Math.min(SIZE - 1, Math.ceil(px + range));
    const z0 = Math.max(0, Math.floor(pz - range)), z1 = Math.min(SIZE - 1, Math.ceil(pz + range));
    if (x0 > x1 || z0 > z1) return;
    stampCount++;
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const dx = (ix - px) * CELL, dz = (iz - pz) * CELL;
      const side = (dx * cos - dz * sin) / halfW, along = (dx * sin + dz * cos) / halfL;
      const pressure = 1 - ss(0.26, 1, side * side + along * along);
      const i = iz * SIZE + ix;
      pixels[i] = Math.max(pixels[i], Math.round(pressure * strength * 255));
    }
  }

  const at = Fn(([world]) => {
    const uv = world.sub(origin).div(SPAN);
    const pressure = float(0).toVar();
    If(active.greaterThan(0).and(uv.x.greaterThanEqual(0)).and(uv.y.greaterThanEqual(0))
      .and(uv.x.lessThan(1)).and(uv.y.lessThan(1)), () => {
      pressure.assign(texture(map, uv).level(0).r);
    });
    return pressure;
  });

  return {
    at,
    update(camera, animals, seconds, on) {
      if (!on) { active.value = 0; next = 0; return; }
      const { x, z } = camera.position;
      const left = Math.floor(x - SPAN * 0.5), top = Math.floor(z - SPAN * 0.5);
      if (seconds < next && Math.abs(left - origin.value.x) < 3 && Math.abs(top - origin.value.y) < 3) return;
      next = seconds + UPDATE_STEP;
      origin.value.set(left, top);
      pixels.fill(0);
      stampCount = 0;
      for (const a of animals) {
        if (!a.body.visible) continue;
        const p = a.body.position;
        const reach = SPAN * 0.5 + 5;
        if (Math.abs(p.x - x) > reach || Math.abs(p.z - z) > reach) continue;
        const sin = Math.sin(a.yaw), cos = Math.cos(a.yaw);
        const halfW = Math.max(0.26, a.m.width * 0.44), halfL = Math.max(0.33, a.m.length * 0.43);
        const weight = Math.min(1, 0.39 + a.m.length * 0.24);
        stamp(p.x, p.z, halfW, halfL, sin, cos, weight);
        if (!a.feet.length) continue;
        a.body.updateMatrixWorld(true);
        const pad = Math.max(0.24, Math.min(0.65, a.m.width * 0.22));
        for (const bone of a.feet) {
          foot.setFromMatrixPosition(bone.matrixWorld);
          const height = foot.y - heightJ(foot.x, foot.z);
          const contact = 1 - ss(0.08, pad + 0.12, height);
          if (contact > 0.02) stamp(foot.x, foot.z, pad, pad * 1.3, sin, cos, contact);
        }
      }
      active.value = Number(stampCount > 0);
      if (stampCount) map.needsUpdate = true;
    },
  };
}
