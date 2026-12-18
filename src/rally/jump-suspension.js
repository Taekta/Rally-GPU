// One shared, player-only jump detail. No added collision, wheel or shadow pass.
// Source and extraction: tools/make-suspension.mjs and docs/suspension.md.
import * as THREE from 'three/webgpu';
import { attribute, normalView } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Offsets from the wheel centres in metres. Rise scales with tyre radius.
const mounts = {
  dirt2imp: { front: 0.04, rear: -0.015 },
  elcamino: { front: -0.28, rear: 0.24, rise: 0.31, inset: 0.59 },
  maz: { rise: 0.47 },
  purple_coupe: { rise: 0.26, extra: 0.12 },
  bus: { rise: 0.26, extra: 0.12 },
};

export function jumpSuspension() {
  let loading, mesh, source, fitted;
  const heights = new Float32Array(4);
  function prepare() {
    if (loading) return;
    loading = new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/jump-suspension.glb').then(({ scene }) => {
      source = scene.getObjectByName('Suspension').geometry;
      const g = new THREE.BufferGeometry(), { position, color } = source.attributes;
      const count = position.count;
      const colors = new Float32Array(count * 12);
      for (let i = 0; i < 4; i++) colors.set(color.array, i * count * 3);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(colors.length), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(source.index.count * 4), 1));
      const paint = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
      // Keep the painted springs legible in the wheel wells at sunset.
      const rgb = attribute('color', 'vec3');
      const fill = normalView.y.mul(0.42).add(normalView.x.mul(0.16)).add(0.43).clamp(0.07, 0.94);
      paint.emissiveNode = rgb.mul(fill);
      mesh = new THREE.Mesh(g, paint);
      mesh.name = 'jump-suspension';
      mesh.visible = false;
    }).catch(error => { console.warn('Jump detail unavailable', error); loading = null; });
  }

  // Solid skirts on two cars conceal the springs. Ease extra visual
  // droop in at take-off and back out as the camera returns to chase.
  function extension(car, mix) {
    const extra = mesh && mix && mounts[car.id]?.extra;
    return extra ? extra * mix * THREE.MathUtils.smoothstep(car.air, 0.05, 0.17) : 0;
  }

  function update(car, show) {
    if (!mesh) return;
    mesh.visible = show;
    if (!show) {
      if (fitted) { mesh.removeFromParent(); fitted = null; }
      return;
    }
    const g = mesh.geometry, pos = g.attributes.position;
    const { position: src, _travel: travel, _strut: strut } = source.attributes;
    const refit = fitted !== car;
    if (refit) {
      car.g.add(mesh);
      fitted = car;
    }
    const fit = mounts[car.id];
    let moved = false;
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i], y = w.pivot.position.y;
      if (!refit && heights[i] === Math.fround(y)) continue;
      moved = true;
      heights[i] = y;
      const sign = Math.sign(w.lx);
      // The donor's wheel radius is 1.394. Keep its inboard mount on
      // the correct side of the centreline, even on very tall trucks.
      const scale = Math.min(w.R / 1.394, Math.abs(w.lx) / 2.55);
      // Seat the hub just inside each car's own rim. The supplied
      // off-road tyre is wider than most of the rally tyres.
      const inset = Math.min(w.tw * 0.46, scale * 0.7);
      const drop = y - w.R;
      // Follow the original strut through the arch. Angle the top inboard
      // and leave the lower seat on the moving upright as the tyre drops.
      const shockWidth = Math.min(1.18 * w.R, 0.65);
      const seat = fit?.inset ? w.tw * fit.inset : Math.min(0.33 * w.tw, 0.31 * w.R);
      const rise = fit?.rise ?? 0.37;
      const forward = (w.front ? fit?.front : fit?.rear) ?? 0;
      // Bring the inner pivots up to the underbody of high-clearance cars.
      const lift = Math.max(0, car.bodyBox.min.y + 0.04 - (w.R - scale * 0.54));
      for (let j = 0; j < src.count; j++) {
        const x = src.getX(j), height = src.getY(j);
        if (strut.getX(j)) {
          const offset = -seat - 0.058 * height * w.R + x * shockWidth;
          pos.setXYZ(i * src.count + j, w.lx + sign * offset,
            w.R * (1.64 + height * rise) + travel.getX(j) * drop,
            w.lz + forward + shockWidth * src.getZ(j));
          continue;
        }
        const arm = Math.max(0, -x - 0.55);
        const radial = x > -0.55 ? x * inset / 0.55 : -inset - scale * arm;
        pos.setXYZ(i * src.count + j, w.lx + sign * radial,
          w.R + scale * height + travel.getX(j) * drop + lift * (1 - travel.getX(j)), w.lz + scale * src.getZ(j));
      }
      if (refit) {
        const index = source.index.array;
        for (let j = 0; j < index.length; j += 3) {
          const base = i * src.count, at = i * index.length + j;
          g.index.array[at] = base + index[j];
          g.index.array[at + 1] = base + index[j + (sign < 0 ? 2 : 1)];
          g.index.array[at + 2] = base + index[j + (sign < 0 ? 1 : 2)];
        }
      }
    }
    if (refit) { g.index.needsUpdate = true; g.computeBoundingSphere(); }
    if (moved) { pos.needsUpdate = true; g.computeVertexNormals(); }
  }
  return { prepare, update, extension };
}

