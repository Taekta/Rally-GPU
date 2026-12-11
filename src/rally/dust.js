// Dust, sand and water spray: one instanced draw of camera-facing soft puffs, moved on the CPU (Driftline's puff()).
// Each puff grows, rises or falls, drags against the air and fades; its colour comes from the ground it was thrown from.
import * as THREE from 'three/webgpu';
import { Fn, attribute, min, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, positionGeometry, vec2, vec3, vec4, float, uv, smoothstep, length, mix, max } from 'three/tsl';
import { noiseT } from '../noise.js';

export function createDust(scene, sunDir, cap = 2400) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const pA = new Float32Array(cap * 4), cA = new Float32Array(cap * 4);   // x y z size | r g b alpha
  const aP = new THREE.InstancedBufferAttribute(pA, 4), aC = new THREE.InstancedBufferAttribute(cA, 4);
  aP.setUsage(THREE.DynamicDrawUsage); aC.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('pdata', aP); geo.setAttribute('pcol', aC);
  geo.instanceCount = 0;

  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const pdata = attribute('pdata', 'vec4'), pcol = attribute('pcol', 'vec4');
  mat.vertexNode = Fn(() => {
    const c = cameraViewMatrix.mul(vec4(pdata.xyz, 1));
    // pulled towards the camera by half its size, so the flat card does not cut a straight line into the ground
    return cameraProjectionMatrix.mul(vec4(c.xy.add(positionGeometry.xy.mul(pdata.w)), c.z.add(pdata.w.mul(0.3).min(1.8)).min(-0.25), c.w));
  })();
  const sun = vec3(sunDir.x, sunDir.y, sunDir.z);
  mat.colorNode = Fn(() => {
    const q = uv().sub(0.5).mul(2), r = length(q);
    const n = noiseT(q.mul(2.3).add(pdata.xz.mul(0.37))).mul(0.55).add(noiseT(q.mul(5.1).add(pdata.w)).mul(0.45));
    // puffs right in front of the lens fade, so the chase camera is not blinded by its own car's dust
    const near = smoothstep(pdata.w.mul(0.25).add(2.0), pdata.w.mul(0.6).add(11.0), length(pdata.xyz.sub(cameraPosition)));
    const a = smoothstep(1.0, 0.25, r.add(n.sub(0.5).mul(0.55))).mul(smoothstep(1.0, 0.82, r)).mul(pcol.w).mul(near);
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
      const p = P[next]; next = (next + 1) % cap;
      Object.assign(p, { x, y, z, vx, vy, vz, r: col.r, g: col.g, b: col.b, life, t: 0, s0, s1, a0, grav });
    },
    step(dt) {
      let n = 0;
      for (const p of P) {
        if (p.life <= 0) continue;
        p.t += dt; if (p.t >= p.life) { p.life = 0; continue; }
        const k = p.t / p.life, drag = Math.exp(-dt * 1.6);
        p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const o = n * 4;
        pA[o] = p.x; pA[o + 1] = p.y; pA[o + 2] = p.z; pA[o + 3] = p.s0 + (p.s1 - p.s0) * Math.sqrt(k);
        cA[o] = p.r; cA[o + 1] = p.g; cA[o + 2] = p.b; cA[o + 3] = p.a0 * Math.min(1, p.t * 8) * (1 - k) * (1 - k);
        n++;
      }
      geo.instanceCount = n;
      if (n) { aP.needsUpdate = true; aC.needsUpdate = true; aP.clearUpdateRanges(); aC.clearUpdateRanges(); aP.addUpdateRange(0, n * 4); aC.addUpdateRange(0, n * 4); }
      mesh.visible = n > 0;
    },
    clear() { for (const p of P) p.life = 0; geo.instanceCount = 0; mesh.visible = false; },
  };
}
