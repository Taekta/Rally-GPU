// Course furniture is built once, in road coordinates (+X left, +Z forward).
// Each site shares one lit draw and one unlit draw, plus its printed flags.
import { flexibleFlag } from './flexible-flag.js';
import * as THREE from 'three/webgpu';
import { STAGE, MESA, heightJ, deckY, SAFARI } from '../world/coast.js';
import { TIMBER as W, HW } from '../world/stage.js';

const iron = '#33343c', steel = '#5c6064', cream = '#fff3cc', amber = '#ffad12';
const unit = new THREE.BoxGeometry(1, 1, 1);
const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const lit = new THREE.MeshLambertNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
const ink = new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
const flags = new Map();

export function site(scene, signs, name, x, z, yaw) {
  const group = new THREE.Group();
  group.position.set(x, heightJ(x, z), z); group.rotation.y = yaw; group.name = name;
  signs.push(group); scene.add(group);
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const point = (a, b) => [x + a * cs + b * sn, z - a * sn + b * cs];
  const floor = (a, b) => heightJ(...point(a, b)) - group.position.y;
  const bins = new Map();
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), m = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  function vertex(mat, X, Y, Z) {
    if (!bins.has(mat)) bins.set(mat, { positions: [], colors: [] });
    const bin = bins.get(mat);
    bin.positions.push(X, Y, Z); bin.colors.push(col.r, col.g, col.b);
  }
  function solid(geo, color, at, scale, dir, mat = lit) {
    col.set(color);
    if (dir) q.setFromUnitVectors(up, dir.normalize()); else q.identity();
    m.compose(new THREE.Vector3(...at), q, new THREE.Vector3(...scale));
    for (const idx of geo.index.array) {
      v.fromBufferAttribute(geo.attributes.position, idx).applyMatrix4(m);
      vertex(mat, v.x, v.y, v.z);
    }
  }
  function box(color, at, size, mat) { solid(unit, color, at, size, null, mat); }
  function beam(color, a, b, w, depth = w, mat) {
    const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
    solid(unit, color, a.map((n, i) => (n + b[i]) / 2), [w, dir.length(), depth], dir, mat);
  }
  function drum(color, at, d, h, axis, mat) { solid(cylinder, color, at, [d, h, d], axis, mat); }
  function quad(color, a, b, c, d, mat = ink) {
    col.set(color);
    for (const t of [a, b, c, a, c, d]) vertex(mat, ...t);
  }
  function flag(a, b, base, size, number = '') {
    flexibleFlag(group, a, b, base, size, pennant(number, a > 0));
  }
  function finish() {
    for (const [mat, data] of bins) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3));
      if (mat === lit) geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = mesh.castShadow = mat === lit;
      group.add(mesh);
    }
    bins.clear();
  }
  return { group, point, floor, box, beam, drum, quad, flag, finish };
}

function pennant(number, mirror) {
  const key = mirror && number ? '-' + number : number;
  if (flags.has(key)) return flags.get(key);
  const cv = document.createElement('canvas'); cv.width = 144; cv.height = 384;
  const p = cv.getContext('2d');
  p.save();
  p.beginPath(); p.moveTo(7, 381); p.lineTo(7, 117); p.quadraticCurveTo(7, 24, 121, 3);
  p.quadraticCurveTo(95, 167, 117, 355); p.quadraticCurveTo(66, 352, 7, 381);
  p.closePath(); p.clip();
  const grad = p.createLinearGradient(0, 0, 116, 0);
  grad.addColorStop(0, '#ea4808'); grad.addColorStop(0.42, '#ff9215'); grad.addColorStop(0.83, '#ff6706'); grad.addColorStop(1, '#ff9811');
  p.fillStyle = grad; p.fillRect(0, 0, 128, 384);
  p.lineWidth = 10; p.strokeStyle = '#2b2021'; p.stroke();
  p.fillStyle = '#211d21';
  if (number) {
    p.save();
    if (mirror) { p.translate(106, 0); p.scale(-1, 1); }
    p.font = 'italic 900 96px Arial'; p.textAlign = 'center'; p.fillText(number, 53, 171, 87);
    p.restore();
  }
  p.transform(1, -0.71, 0, 1, 0, 0);
  p.fillRect(0, number ? 294 : 175, 128, 52);
  if (!number) p.fillRect(0, 244, 128, 12);
  else {
    p.fillStyle = cream; p.fillRect(0, 266, 128, 28);
    for (let c = 0; c < 6; c++) for (let r = 0; r < 3; r++) {
      p.fillStyle = (c + r) % 2 ? cream : '#211d21'; p.fillRect(c * 22, 346 + r * 22, 22, 22);
    }
  }
  p.restore();
  p.fillStyle = iron; p.fillRect(128, 0, 16, 384); // mast swatch
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicNodeMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.48 });
  flags.set(key, mat);
  return mat;
}

export function trackSite(scene, signs, name, T, i) {
  i = (i + T.N) % T.N;
  return site(scene, signs, name, T.px[i], T.pz[i], Math.atan2(T.tx[i], T.tz[i]));
}

// White double chevrons point up for a jump. Amber single chevrons point into turns.
export function board(b, x, z, turn = 0) {
  const h = b.floor(x, z), y = h + 1.24;
  b.box(iron, [x, h + 0.43, z], [0.083, 1.12, 0.08]);
  b.box('#231f22', [x, y, z], [turn ? 1.48 : 1.06, 1.08, 0.085], ink);
  const mark = (a, v) => turn ? [x + v * turn, y + a, z - 0.05] : [x + a, y + v, z - 0.05];
  for (const peak of turn ? [0.38] : [0.45, 0.035]) for (const s of [-1, 1]) {
    const rise = turn ? 0.47 : 0.29, w = turn ? 0.35 : 0.20, end = s * (turn ? 0.46 : 0.37);
    b.quad(turn ? amber : cream, mark(0, peak), mark(end, peak - rise), mark(end, peak - rise - w), mark(0, peak - w));
  }
}

function earthJump(scene, signs, T, j) {
  const lip = trackSite(scene, signs, 'jump-' + j.id, T, j.i);
  const warn = trackSite(scene, signs, 'approach-' + j.id, T, j.i - Math.round((j.run + 14) / T.ds));
  for (const s of [-1, 1]) {
    const a = s * (HW + 0.85);
    if (SAFARI.trackAt(...warn.point(a, 0)).dist > 2.7) board(warn, a, 0);
    if (j.top || T === MESA) {
      lip.flag(a, -0.8, lip.floor(a, -0.8), 2.85);
      const end = j.top || j.down;
      lip.flag(a, end, lip.floor(a, end), 2.5);
      // Chalk along both edges of the dirt tabletop and the descent.
      const p = (d, offset) => {
        const u = s * (HW - 0.32 + offset);
        return [u, lip.floor(u, d) + 0.049, d];
      };
      for (let d = -j.run; d < j.top + j.down; d++) {
        lip.quad('#ffeac1', p(d, 0), p(d, 0.14), p(d + 1, 0.14), p(d + 1, 0));
      }
    } else {
      board(lip, a, 0);
      const x = a + s * 0.82, y = lip.floor(x, 0);
      lip.box(cream, [x, y + 0.72, 0], [0.15, 1.62, 0.15]);
      lip.box('#ff7208', [x, y + 1.56, 0], [0.168, 0.4, 0.168], ink);
    }
  }
  lip.finish(); warn.finish();
}

function timberRamp(scene, signs) {
  const b = site(scene, signs, 'timber-launch', W.x, W.z, Math.PI);
  const y = d => deckY(W.z - d) - b.group.position.y;
  const w = W.half;
  // Transverse sleepers, steel stringers, alternating edge paint and bolt heads.
  const planks = ['#ad7343', '#bb8250', '#96643e', '#c08a57', '#a77043', '#94603b', '#c78f5f'];
  for (let i = 0; i < 60; i++) {
    const a = (i - 60) * 0.4, d = a + 0.2, end = a + 0.4;
    const v = (x, z, up) => [x, y(z) + up, z];
    b.box(iron, [0, y(d) - 0.21, d], [2 * w - 0.08, 0.16, 0.405]);
    b.beam(planks[(i * 5 + Math.floor(i / 6)) % 7], v(0, a + 0.008, -0.079), v(0, end - 0.008, -0.079), 2 * w, 0.154);
    for (const side of [-1, 1]) {
      const x = side * (w - 0.13);
      b.beam(Math.floor(i / 2) % 2 ? amber : iron, v(x, a, 0.048), v(x, end, 0.048), 0.26, 0.116, ink);
      b.box(iron, v(side * (w - 0.46), d, 0.005), [0.061, 0.016, 0.061]);
      const g = side * (0.15 + 1.32 * Math.sin(i * 2.18));
      b.box('#764523', v(g, d + 0.091, 0.031), [1.55 + Math.sin(i), 0.007, 0.013]);
    }
  }
  for (const s of [-1, 1]) {
    const x = s * (w - 0.26);
    for (let d = -20; d <= 0; d += 4) {
      const h = b.floor(x, d), base = h + 0.08, top = y(d) - 0.18;
      if (top > base) {
        b.box('#908679', [x, h, d], [0.69, 0.39, 0.7]);
        b.beam(iron, [x, base, d], [x, top, d], 0.24);
        b.box(steel, [x, top - 0.16, d], [0.29, 0.36, 0.43]);
      }
      if (d === 0) break;
      const next = b.floor(x, d + 4) + 0.09;
      b.beam(iron, [x, top, d], [x, y(d + 4) - 0.18, d + 4], 0.26);
      b.beam(iron, [x, base, d], [x, next, d + 4], 0.17);
      b.beam(iron, [x, base, d], [x, y(d + 4) - 0.2, d + 4], 0.16);
      if (d >= -12) b.beam(steel, [x, top, d], [x, next, d + 4], 0.12);
    }
    b.flag(s * (w - 0.08), 0, y(0), 2.6);
    board(b, s * (w + 0.52), -W.run - 1);
    for (const tip of [-2.4, -7.1, -11.8]) {
      // Short facets follow the curved deck without cutting through planks.
      for (let k = 0; k < 8; k++) {
        const p = (i, offset) => {
          const t = i / 8, d = tip - 2.8 * t - offset;
          return [s * 2.45 * t, y(d) + 0.024, d];
        };
        b.quad(cream, p(k, 0), p(k + 1, 0), p(k + 1, 1.5), p(k, 1.5));
      }
    }
  }
  for (let d = 0.15; d < y(0) - 0.16; d += 0.31) b.box('#764926', [0, d, -0.15], [w * 2 - 0.5, 0.3, 0.1]);
  b.finish();
}

export function addJumps(scene, signs) {
  for (const T of [STAGE, MESA]) for (const j of T.jumps) earthJump(scene, signs, T, j);
  timberRamp(scene, signs);
}
