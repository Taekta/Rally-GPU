// Dust, sand and water spray: one instanced draw of camera-facing soft puffs, moved on the CPU (Driftline's puff()).
// Each puff grows, rises or falls, drags against the air and fades; its colour comes from the ground it was thrown from.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, positionGeometry, vec2, vec3, vec4, uv, smoothstep, mix, max, uniform, varying, texture } from 'three/tsl';
import { noiseJ, ss } from '../noise.js';

const TILE_SIZE = 64;
const TILE_COUNT = 4;

function dustTexture() {
  const width = TILE_SIZE * TILE_COUNT;
  const alpha = new Uint8Array(width * TILE_SIZE);
  for (let tile = 0; tile < TILE_COUNT; tile++) {
    const seed = tile * 7.31;
    for (let y = 0; y < TILE_SIZE; y++) for (let x = 0; x < TILE_SIZE; x++) {
      const u = (x + 0.5) * 2 / TILE_SIZE - 1, v = (y + 0.5) * 2 / TILE_SIZE - 1;
      const r = Math.hypot(u, v);
      const cloud = noiseJ(u * 2.3 + seed, v * 2.3 + seed) * 0.55
        + noiseJ(u * 5.1 + seed + 1.7, v * 5.1 - seed) * 0.45;
      const opacity = ss(1, 0.25, r + (cloud - 0.5) * 0.55) * ss(1, 0.82, r);
      alpha[y * width + tile * TILE_SIZE + x] = Math.round(opacity * 255);
    }
  }
  const mask = new THREE.DataTexture(alpha, width, TILE_SIZE, THREE.RedFormat);
  mask.magFilter = THREE.LinearFilter;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.generateMipmaps = true;
  mask.needsUpdate = true;
  return mask;
}

export function createDust(scene, sunDir, cap = 2400) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const pA = new Float32Array(cap * 4), cA = new Float32Array(cap * 4);   // x y z size | r g b tile + alpha
  const aP = new THREE.InstancedBufferAttribute(pA, 4), aC = new THREE.InstancedBufferAttribute(cA, 4);
  const floorY = new Float32Array(cap);
  const aFloor = new THREE.InstancedBufferAttribute(floorY, 1).setUsage(THREE.DynamicDrawUsage);
  aP.setUsage(THREE.DynamicDrawUsage); aC.setUsage(THREE.DynamicDrawUsage);
  const uploadAttributes = [aP, aC, aFloor];
  geo.setAttribute('pdata', aP); geo.setAttribute('pcol', aC);
  geo.setAttribute('pground', aFloor);
  geo.instanceCount = 0;

  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const pdata = attribute('pdata', 'vec4'), pcol = attribute('pcol', 'vec4');
  const c = cameraViewMatrix.mul(vec4(pdata.xyz, 1));
  const depth = c.z.negate().sub(pdata.w.mul(0.3).min(1.8));
  const near = smoothstep(pdata.w.mul(0.25).add(2), pdata.w.mul(0.6).add(11), pdata.xyz.distance(cameraPosition));
  const lensFade = smoothstep(0.45, 1.35, depth.div(pdata.w.max(0.01)));
  const opacity = pcol.w.fract().mul(near).mul(lensFade);
  const card = vec4(c.xy.add(positionGeometry.xy.mul(pdata.w)), depth.negate(), 1);
  mat.vertexNode = Fn(() => {
    // Clip hidden puffs before they can blend across the whole chase view.
    return opacity.greaterThan(0.004).select(cameraProjectionMatrix.mul(card), vec4(2, 2, 0, 1));
  })();
  const sun = uniform(sunDir), mask = dustTexture();
  const puffAlpha = varying(opacity), tile = varying(pcol.w.floor());
  const aboveGround = varying(cameraWorldMatrix.mul(card).y.sub(attribute('pground', 'float')));
  mat.colorNode = Fn(() => {
    const q = uv().sub(0.5).mul(2);
    const tileUV = vec2(uv().x.mul(TILE_SIZE - 1).add(0.5).div(TILE_SIZE).add(tile).div(TILE_COUNT), uv().y);
    // Fade before the depth test clips the bottom edge of the billboard.
    const softBase = smoothstep(0.04, pdata.w.mul(0.095).add(0.48), aboveGround);
    const a = texture(mask, tileUV).r.mul(puffAlpha).mul(softBase);
    // Warm sunlight on the exposed side, cool skylight in the shadow.
    const lit = max(q.x.mul(sun.x.negate()).add(q.y.mul(sun.y)).mul(0.38).add(0.65), 0.35);
    const col = mix(pcol.xyz.mul(vec3(0.69, 0.77, 0.91)), pcol.xyz.mul(vec3(1.19, 1.04, 0.83)), lit);
    return vec4(col, a);
  })();
  mat.fog = false;   // the quad is placed in view space, so the usual fog distance would be wrong
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.name = 'dust';
  scene.add(mesh);

  // particle state
  const P = Array.from({ length: cap }, () => ({ life: 0 }));
  let next = 0, scale = 1;
  return {
    mesh,
    set amount(v) { scale = v; },
    // x y z, velocity, colour, life (s), start and end size (m), start opacity, gravity (+ falls)
    puff(x, y, z, vx, vy, vz, col, life, s0, s1, a0, grav = 0) {
      if (scale <= 0 || Math.random() > scale) return;
      const p = P[next], tile = next % TILE_COUNT;
      next = (next + 1) % cap;
      Object.assign(p, { x, y, z, vx, vy, vz, r: col.r, g: col.g, b: col.b, life, t: 0, s0, s1, a0, grav, tile, floor: y - 0.22 });
    },
    step(dt) {
      let n = 0;
      const drag = Math.exp(-dt * 1.6);
      for (const p of P) {
        if (p.life <= 0) continue;
        p.t += dt; if (p.t >= p.life) { p.life = 0; continue; }
        const k = p.t / p.life;
        p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const o = n * 4;
        pA[o] = p.x; pA[o + 1] = p.y; pA[o + 2] = p.z; pA[o + 3] = p.s0 + (p.s1 - p.s0) * Math.sqrt(k);
        cA[o] = p.r; cA[o + 1] = p.g; cA[o + 2] = p.b;
        cA[o + 3] = p.tile + Math.min(0.999, p.a0 * Math.min(1, p.t * 8) * (1 - k) * (1 - k));
        floorY[n] = p.floor;
        n++;
      }
      geo.instanceCount = n;
      if (n) {
        for (const attr of uploadAttributes) {
          attr.needsUpdate = true;
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, n * attr.itemSize);
        }
      }
      mesh.visible = n > 0;
    },
    clear() { for (const p of P) p.life = 0; geo.instanceCount = 0; mesh.visible = false; },
  };
}
