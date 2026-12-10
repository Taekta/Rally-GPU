// Tyre tracks: a 2048 x 2048 picture of the ground under a 192 m square that follows the car (about 9 cm a pixel).
// The picture wraps round (world x / 192, z / 192, fractional part), so the square moves without copying: strips that come
// into view on the far side are wiped as it moves. Each wheel stamps a short quad per step: red = the groove the tyre
// presses in, green = the loose stuff pushed up beside it. Max blending, so marks never darken past one pass.
// The ground shader (ground.js) reads it for darker packed lines and real-looking grooves (lighting from the slope).
import * as THREE from 'three/webgpu';
import { texture, uv, vec2, vec4, float, smoothstep, abs, uniform, max } from 'three/tsl';

export const RUT_WIN = 192;
const RES = 2048, SNAP = 8, MAX = 768;

export const rutRT = new THREE.RenderTarget(RES, RES, { depthBuffer: false, generateMipmaps: false });
rutRT.texture.wrapS = rutRT.texture.wrapT = THREE.RepeatWrapping;
rutRT.texture.minFilter = rutRT.texture.magFilter = THREE.LinearFilter;
export const rutCenter = uniform(new THREE.Vector2(1e5, 1e5));   // centre of the live square (far away until driving starts)

// (groove, berm) at a world spot; 0 outside the live square
export const rutSample = (P) => {
  // the stamp camera writes z upwards, which lands in the texture's rows top-down: sample with z negated
  const r = texture(rutRT.texture, vec2(P.x, P.y.negate()).div(RUT_WIN)).xy;
  const d = max(abs(P.x.sub(rutCenter.x)), abs(P.y.sub(rutCenter.y)));
  return r.mul(smoothstep(RUT_WIN / 2 - 4, RUT_WIN / 2 - 20, d));
};

export function createRuts() {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(0, RUT_WIN, RUT_WIN, 0, -1, 1);
  const quad = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);   // 0..1, so a matrix can place it from its corner

  const stampMat = new THREE.MeshBasicNodeMaterial({ transparent: false, depthTest: false, depthWrite: false });
  stampMat.blending = THREE.CustomBlending;
  stampMat.blendEquation = stampMat.blendEquationAlpha = THREE.MaxEquation;
  stampMat.blendSrc = stampMat.blendDst = stampMat.blendSrcAlpha = stampMat.blendDstAlpha = THREE.OneFactor;
  stampMat.colorNode = (() => {
    const a = abs(uv().y.mul(2).sub(1));   // 0 at the middle of the tyre, 1 at the outer edge of the quad
    const groove = smoothstep(0.62, 0.28, a);
    const berm = smoothstep(0.42, 0.66, a).mul(smoothstep(1.0, 0.76, a));
    return vec4(groove, berm, float(0), float(1));
  })();
  const stamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), stampMat, MAX);
  stamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  stamps.frustumCulled = false; stamps.renderOrder = 2; stamps.count = 0;

  const clearMat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
  clearMat.blending = THREE.NoBlending; clearMat.colorNode = vec4(0, 0, 0, 1);
  const clears = Array.from({ length: 48 }, () => { const m = new THREE.Mesh(quad, clearMat); m.frustumCulled = false; m.renderOrder = 1; m.visible = false; scene.add(m); return m; });
  scene.add(stamps);

  const list = [];   // pending stamps: ax, az, bx, bz, width, intensity, berm
  let clearN = 0, wipeAll = true;
  const center = rutCenter.value, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), V = new THREE.Vector3(), Sc = new THREE.Vector3(), Col = new THREE.Color();
  const wrap = (v) => ((v % RUT_WIN) + RUT_WIN) % RUT_WIN;

  function clearRect(x0, z0, x1, z1) {   // world rectangle, split where it crosses the wrap edges
    const w = x1 - x0, h = z1 - z0; if (w <= 0 || h <= 0) return;
    if (w >= RUT_WIN || h >= RUT_WIN) { wipeAll = true; return; }
    const wx = wrap(x0), wz = wrap(z0);
    const xs = wx + w > RUT_WIN ? [[wx, RUT_WIN - wx], [0, wx + w - RUT_WIN]] : [[wx, w]];
    const zs = wz + h > RUT_WIN ? [[wz, RUT_WIN - wz], [0, wz + h - RUT_WIN]] : [[wz, h]];
    for (const [ax, aw] of xs) for (const [az, ah] of zs) {
      if (clearN >= clears.length) { wipeAll = true; return; }
      const m = clears[clearN++]; m.visible = true; m.position.set(ax, az, 0); m.scale.set(aw, ah, 1);
    }
  }

  return {
    // keep the live square round the car; wipe the strips that come into it
    follow(x, z) {
      const nx = Math.round(x / SNAP) * SNAP, nz = Math.round(z / SNAP) * SNAP;
      if (nx === center.x && nz === center.y) return;
      const H = RUT_WIN / 2;
      if (Math.abs(nx - center.x) >= RUT_WIN - 2 || Math.abs(nz - center.y) >= RUT_WIN - 2) wipeAll = true;
      else {
        if (nx > center.x) clearRect(center.x + H, nz - H, nx + H, nz + H); else if (nx < center.x) clearRect(nx - H, nz - H, center.x - H, nz + H);
        if (nz > center.y) clearRect(nx - H, center.y + H, nx + H, nz + H); else if (nz < center.y) clearRect(nx - H, nz - H, nx + H, center.y - H);
      }
      center.set(nx, nz);
    },
    stamp(ax, az, bx, bz, width, I, berm = 0.8) { if (list.length < MAX * 7) list.push(ax, az, bx, bz, width, I, berm); },
    reset() { wipeAll = true; list.length = 0; },
    flush(renderer) {
      if (!wipeAll && clearN === 0 && list.length === 0) return;
      let n = 0;
      for (let k = 0; k < list.length && n < MAX - 4; k += 7) {
        const ax = list[k], az = list[k + 1], bx = list[k + 2], bz = list[k + 3], w = list[k + 4];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) + w * 0.6;
        const cx = wrap((ax + bx) / 2), cz = wrap((az + bz) / 2), reach = len / 2 + w + 0.5;
        Q.setFromAxisAngle(Z, Math.atan2(dz, dx)); Sc.set(len, w * 2.2, 1);
        Col.setRGB(list[k + 5], list[k + 5] * list[k + 6], 0);
        const offX = [0], offZ = [0];
        if (cx < reach) offX.push(RUT_WIN); else if (cx > RUT_WIN - reach) offX.push(-RUT_WIN);
        if (cz < reach) offZ.push(RUT_WIN); else if (cz > RUT_WIN - reach) offZ.push(-RUT_WIN);
        for (const ox of offX) for (const oz of offZ) {
          M.compose(V.set(cx + ox, cz + oz, 0), Q, Sc); stamps.setMatrixAt(n, M); stamps.setColorAt(n, Col); n++;
        }
      }
      list.length = 0;
      stamps.count = n; stamps.instanceMatrix.needsUpdate = true; stamps.instanceColor.needsUpdate = true;
      const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear, prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
      renderer.setRenderTarget(rutRT);
      if (wipeAll) { renderer.setClearColor(0x000000, 1); renderer.clear(); wipeAll = false; }
      renderer.autoClear = false;
      renderer.render(scene, cam);
      renderer.autoClear = prevAuto; renderer.setClearColor(prevColor, prevAlpha);
      renderer.setRenderTarget(prevRT);
      for (let i = 0; i < clearN; i++) clears[i].visible = false;
      clearN = 0;
    },
  };
}
