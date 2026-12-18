// A flexible roadside marker. The mast and fabric use one strip mesh and
// one cached print. Only flags in contact or still rebounding upload vertices.
import * as THREE from 'three/webgpu';

const rows = 12, stride = 7;
export function flexibleFlag(group, a, b, base, size, material) {
  const side = Math.sign(a), across = side * Math.cos(0.25), along = Math.sin(0.25);
  const vertices = [], uv = [], indices = [];
  // Four corners around the mast, three columns across the printed sail.
  // A swatch outside the sail in the texture supplies the mast colour.
  for (let i = 0; i <= rows; i++) {
    const t = Math.max(0, (i - 2) / (rows - 2));
    const y = i < 2 ? i * 0.0775 : 0.155 + 0.85 * t;
    for (let j = 0; j < stride; j++) {
      if (j < 4) {
        vertices.push((j < 2 ? -1 : 1) * 0.009, y, (j === 0 || j === 3 ? -1 : 1) * 0.009);
        uv.push(136 / 144, 0.5);
      } else {
        const u = (j - 4) / 2, d = (u - 7 / 128) * 0.29;
        vertices.push(across * d, y, along * d);
        uv.push(u * 128 / 144, t);
      }
      if (!i || j === 6 || (j >= 4 && i <= 2) || (j < 4 && i > 10)) continue;
      const v = i * stride + j, w = j === 3 ? v - 3 : v + 1;
      indices.push(v - stride, v, w, v - stride, w, w - stride);
    }
  }
  const geo = new THREE.BufferGeometry(), pos = new THREE.Float32BufferAttribute(vertices, 3);
  geo.setIndex(indices); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('position', pos.setUsage(THREE.DynamicDrawUsage));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.15);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'flex-flag';
  mesh.position.set(a, base, b); mesh.scale.setScalar(size);
  group.add(mesh);
  const anchor = mesh.position.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), group.rotation.y).add(group.position);
  const sn = Math.sin(group.rotation.y), cs = Math.cos(group.rotation.y);
  let dx = 0, dz = 1, angle = 0, velocity = 0, held = false, dirty = false;

  // Integrate a varying tangent angle up the stem so it keeps its length.
  // The foot stays planted and the tip trails slightly as the pole recovers.
  function bend() {
    if (!dirty) return;
    dirty = false;
    let x = 0, y = 0, prev = 0;
    for (let row = 1; row <= rows; row++) {
      const h = vertices[(row * stride + 4) * 3 + 1];
      const tilt = angle * (0.67 + 0.37 * Math.min(1, h * 3)) - velocity * h * h * 0.009;
      const sin = Math.sin(tilt), cos = Math.cos(tilt);
      x += (h - prev) * sin; y += (h - prev) * cos;
      prev = h;
      for (let j = 0; j < stride; j++) {
        const k = row * stride + j, u = vertices[k * 3], v = vertices[k * 3 + 2];
        const offset = u * dx + v * dz, move = x + (cos - 1) * offset;
        pos.setXYZ(k, u + move * dx, Math.max(0, y - sin * offset), v + move * dz);
      }
    }
    pos.needsUpdate = true;
  }
  function step(cars, dt) {
    let contact = false, speed = 0;
    for (const c of cars) {
      const ax = anchor.x - c.x, az = anchor.z - c.z;
      if (ax * ax + az * az > 36 || c.y > anchor.y + size || c.y + c.size.y < anchor.y) continue;
      const s = Math.sin(c.h), f = Math.cos(c.h);
      const lateral = ax * f - az * s, forward = ax * s + az * f;
      if (Math.abs(lateral) > c.size.x * 0.5 + 0.06 ||
          forward > c.bodyBox.max.z + 0.06 || forward < c.bodyBox.min.z - 0.06) continue;
      speed = Math.hypot(c.vx, c.vz);
      if (!held) {
        const slip = lateral / c.size.x;
        const vx = (speed > 0.3 ? c.vx / speed : s) + f * slip;
        const vz = (speed > 0.3 ? c.vz / speed : f) - s * slip;
        const n = Math.hypot(vx, vz);
        dx = (cs * vx - sn * vz) / n; dz = (sn * vx + cs * vz) / n;
        velocity = 0;
      }
      contact = true; break;
    }
    // A glancing hit can end after just one step. Limit the remaining
    // swing so that the mast cannot whip through the road on release.
    if (held && !contact) velocity = Math.min(velocity, (1.54 - angle) * 13);
    held = contact;
    if (held) {
      const target = 1.49;
      const delta = (target - angle) * (1 - Math.exp(-(12 + speed * 1.4) * dt));
      angle += delta; velocity = delta / dt;
    } else if (angle || velocity) {
      velocity += (-185 * angle - 9.5 * velocity) * dt;
      angle += velocity * dt;
      if (Math.abs(angle) + Math.abs(velocity) * 0.08 < 0.002) angle = velocity = 0;
    } else return;
    dirty = true;
  }
  function reset() { held = false; if (angle || velocity || dirty) { angle = velocity = 0; dirty = true; bend(); } }
  (group.userData.flags ??= []).push({ step, bend, reset });
}

