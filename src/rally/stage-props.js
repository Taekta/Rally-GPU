// Things along the rally stage: white marker posts with orange tops every 25 m (swapping sides), a start / finish gate,
// and chevron boards before each jump. Posts are driven through; the gate's legs are solid.
import * as THREE from 'three/webgpu';
import { heightJ, STAGE } from '../world/coast.js';
import { HW } from '../world/stage.js';

export function createStageProps(scene) {
  const S = STAGE, solids = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);

  // marker posts
  const every = Math.round(25 / S.ds), n = Math.floor(S.N / every);
  const postGeo = new THREE.BoxGeometry(0.12, 0.88, 0.12).translate(0, 0.44, 0), capGeo = new THREE.BoxGeometry(0.14, 0.20, 0.14).translate(0, 0.94, 0);
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertNodeMaterial({ color: '#f2f0ea' }), n);
  const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshLambertNodeMaterial({ color: '#f06a1c' }), n);
  let k = 0;
  for (let j = 0; j < n; j++) {
    const i = j * every, side = j % 2 ? 1 : -1, lat = side * (HW + 1.15);
    const x = S.px[i] + S.nx[i] * lat, z = S.pz[i] + S.nz[i] * lat, y = heightJ(x, z);
    if (y < 0.1) continue;   // not in the creek
    Q.setFromAxisAngle(Y, Math.atan2(S.tx[i], S.tz[i]) + (j * 0.37) % 0.2);
    M.compose(V.set(x, y - 0.05, z), Q, Sc); posts.setMatrixAt(k, M); caps.setMatrixAt(k, M); k++;
  }
  posts.count = caps.count = k; posts.castShadow = caps.castShadow = true;
  posts.name = caps.name = 'stage-posts';
  scene.add(posts, caps);

  // start / finish gate
  const gate = new THREE.Group(); gate.name = 'stage-gate';
  const i0 = 0, h0 = Math.atan2(S.tx[i0], S.tz[i0]), span = HW + 1.55, top = 4.5;
  const legMat = new THREE.MeshLambertNodeMaterial({ color: '#2e3035' });
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#f06a1c'; g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#ffffff'; g.font = 'bold 56px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SAVANNA RALLY  ·  START / FINISH', 512, 68);
  for (let c = 0; c < 32; c++) { g.fillStyle = c % 2 ? '#111' : '#fff'; g.fillRect(c * 32, 0, 32, 10); g.fillRect((c + 1) % 32 * 32, 118, 32, 10); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const banner = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.5, 0.94, 0.16), [legMat, legMat, legMat, legMat, new THREE.MeshLambertNodeMaterial({ map: tex }), new THREE.MeshLambertNodeMaterial({ map: tex })]);
  banner.position.y = top; banner.castShadow = true; gate.add(banner);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.45, top + 0.6, 0.45), legMat);
    leg.position.set(s * span, (top + 0.6) / 2 - 0.4, 0); leg.castShadow = true; gate.add(leg);
    const lx = S.px[i0] + Math.cos(h0) * s * span, lz = S.pz[i0] - Math.sin(h0) * s * span;
    solids.push({ x: lx, z: lz, r: 0.32, top: top + 0.6 });
  }
  gate.position.set(S.px[i0], S.hc[i0], S.pz[i0]); gate.rotation.y = h0;
  scene.add(gate);

  // chevron boards 60 m before each jump, both sides
  const cvj = document.createElement('canvas'); cvj.width = 256; cvj.height = 128;
  const gj = cvj.getContext('2d'); gj.fillStyle = '#ffd21a'; gj.fillRect(0, 0, 256, 128); gj.fillStyle = '#1b1b1b';
  for (let c = 0; c < 3; c++) { gj.beginPath(); const x = 40 + c * 70; gj.moveTo(x, 18); gj.lineTo(x + 34, 64); gj.lineTo(x, 110); gj.lineTo(x + 22, 110); gj.lineTo(x + 56, 64); gj.lineTo(x + 22, 18); gj.fill(); }
  const tj = new THREE.CanvasTexture(cvj); tj.colorSpace = THREE.SRGBColorSpace;
  const boardMat = new THREE.MeshLambertNodeMaterial({ map: tj }), boardGeo = new THREE.BoxGeometry(1.4, 0.7, 0.06).translate(0, 1.25, 0);
  const stickGeo = new THREE.BoxGeometry(0.08, 1.0, 0.08).translate(0, 0.5, 0);
  for (const jp of S.jumps) {
    const i = (jp.i - Math.round(60 / S.ds) + S.N) % S.N;
    for (const s of [-1, 1]) {
      const lat = s * (HW + 1.35), x = S.px[i] + S.nx[i] * lat, z = S.pz[i] + S.nz[i] * lat, y = heightJ(x, z);
      const b = new THREE.Group(); b.add(new THREE.Mesh(boardGeo, boardMat), new THREE.Mesh(stickGeo, legMat));
      b.position.set(x, y, z); b.rotation.y = Math.atan2(S.tx[i], S.tz[i]) + Math.PI; b.name = 'stage-board';
      b.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      scene.add(b);
    }
  }
  return { solids };
}
