// Two pads on the eastern straight. Use the same coordinates for the paint
// and the trigger so the timber bypass can be driven without taking a boost.
import * as THREE from 'three/webgpu';
import { STAGE as S } from '../world/coast.js';
import { trackSite } from './course.js';

const half = 2.18, duration = 1.55;
const pads = [S.jumps[2].i - Math.round(46 / S.ds), S.trackAt(971, 12).i];

export function addPads(scene, signs) {
  for (const i of pads) {
    const b = trackSite(scene, signs, 'nitro-pad', S, i);
    for (const z of [-3, 0, 3]) for (const side of [-1, 1]) {
      const p = (x, d) => [x, b.floor(x, d) + 0.06, d];
      const x = half * side;
      b.quad('#14f4dc', p(0, z + 1.29), p(x, z - 0.14), p(x, z - 1.25), p(0, z + 0.18));
      b.quad('#c2fff4', p(0, z + 1.41), p(x, z - 0.02), p(x, z - 0.14), p(0, z + 1.29));
    }
    b.finish();
  }
}

export function crossPad(c, dt) {
  c.boostLock = Math.max(0, c.boostLock - dt);
  c.boost = Math.max(0, c.boost - dt);
  if (c.inp.brake || c.inp.hand) c.boost = 0;
  if (c.boostLock || !c.contacts || !c.inp.throttle || c.inp.brake || c.inp.hand || c.vf < 5) return false;
  for (const i of pads) {
    const dx = c.x - S.px[i], dz = c.z - S.pz[i];
    if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
    if (Math.abs(dx * S.tz[i] - dz * S.tx[i]) > half || Math.abs(dx * S.tx[i] + dz * S.tz[i]) > 3.9) continue;
    if (c.vx * S.tx[i] + c.vz * S.tz[i] < 5) continue;
    c.boost = duration; c.boostLock = 3;
    return true;
  }
  return false;
}

// A shared mesh of three crossed flame ribbons, in the car's local space.
// Paint the hot centre and cooler blue fringe once.
export function nitroJet() {
  const cv = document.createElement('canvas'); cv.width = 192; cv.height = 64;
  const p = cv.getContext('2d');
  for (let x = 0; x < 192; x++) {
    const t = x / 192, r = (14 + 16 * Math.sin(t * 3.14)) * (1 - t) ** 0.63;
    const col = p.createLinearGradient(0, 32 - r, 0, 32 + r);
    for (const [at, color] of [[0, '#002aff00'], [0.25, '#0066ff99'], [0.42, '#00edffef'], [0.5, '#deffff'], [0.58, '#00edffef'], [0.75, '#0066ff99'], [1, '#002aff00']]) col.addColorStop(at, color);
    p.globalAlpha = 1 - t * t; p.fillStyle = col;
    p.fillRect(x, 0, 1, 64);
  }
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
  const position = [], uv = [];
  for (let k = 0; k < 3; k++) {
    const a = Math.PI * k / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      position.push((v - 0.5) * Math.cos(a), (v - 0.5) * Math.sin(a), -u);
      uv.push(u, v);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.MeshBasicNodeMaterial({ map, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  mat.forceSinglePass = true;
  const jet = new THREE.Mesh(geo, mat);
  jet.name = 'nitro-jet';
  return c => {
    jet.visible = c.boost > 0 && c.inp.throttle > 0;
    if (!jet.visible) return;
    if (jet.parent !== c.g) {
      c.g.add(jet);
      jet.position.set(c.size.x * 0.24, Math.max(0.34, c.bodyBox.min.y + 0.15), c.bodyBox.min.z + 0.14);
    }
    const pulse = 1 + 0.13 * Math.sin(c.boost * 49) + 0.06 * Math.sin(c.boost * 79);
    const t = Math.min(1, c.boost * 5, (duration - c.boost) * 18 + 0.25);
    jet.scale.set(0.6 * pulse, 0.6 * pulse, 2.65 * t * pulse);
    mat.opacity = t * 0.92;
  };
}
