import * as THREE from 'three/webgpu';
import { STAGE as road, SAFARI, heightJ } from '../world/coast.js';
import { trackSite, board } from './course.js';

// Canvas textures are painted only when a race changes phase.
function marquee() {
  const canvas = document.createElement('canvas'); canvas.width = 1536; canvas.height = 216;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(10.75, 1.52), new THREE.MeshBasicNodeMaterial({ map: tex }));
  panel.position.set(0, 5.68, -0.28); panel.rotation.y = Math.PI;
  const back = panel.clone(); back.rotation.y = 0; back.position.z = 0.28;
  function paint(finish) {
    const rust = g.createLinearGradient(0, 0, 0, 216);
    rust.addColorStop(0, '#9e2608'); rust.addColorStop(0.25, '#e14a0a'); rust.addColorStop(0.75, '#cf3905'); rust.addColorStop(1, '#a5300b');
    g.fillStyle = rust; g.fillRect(0, 0, 1536, 216);
    g.save(); g.transform(1, 0, -0.22, 1, 22, 0);
    for (const start of [-1, 26]) for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) {
      g.fillStyle = (i + r) % 2 ? '#241c1b' : '#ffedc6';
      g.fillRect(start * 54 + i * 54, r * 54, 54, 54);
    }
    g.restore();
    // Small setting sun and umbrella thorn.
    g.save(); g.translate(finish ? 372 : 299, 114);
    g.fillStyle = '#ffb41a'; g.beginPath(); g.arc(0, 0, 94, 0, 7); g.fill();
    g.fillStyle = g.strokeStyle = '#261d1c'; g.lineCap = 'round';
    for (let i = -3; i <= 3; i++) {
      const x = i * 21, y = -25 + i * i * 1.4;
      g.lineWidth = 6; g.beginPath(); g.moveTo(0, 37); g.lineTo(x, y); g.stroke();
      g.beginPath(); g.ellipse(x, y, 27, 11 + ((i + 5) * 13) % 7, 0, 0, 7); g.fill();
    }
    g.fillRect(-6, 26, 12, 65); g.beginPath(); g.ellipse(0, 84, 99, 10, 0, 0, 7); g.fill();
    g.restore();
    g.fillStyle = '#fff0d2'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'italic 900 182px Arial, sans-serif';
    const title = finish ? 'FINISH' : 'SAVANNA RALLY';
    g.save(); g.translate(finish ? 890 : 870, 120); g.scale((finish ? 755 : 928) / g.measureText(title).width, 1);
    g.lineWidth = 3; g.strokeStyle = g.fillStyle;
    g.strokeText(title, 0, 0); g.fillText(title, 0, 0); g.restore();
    for (const top of [6, 209]) {
      g.fillStyle = '#642313'; g.fillRect(0, top, 1536, 2);
      for (let i = 12; i < 1536; i += 108) {
        g.fillStyle = '#322c27'; g.beginPath(); g.arc(i, top, 5, 0, 7); g.fill();
      }
    }
    tex.needsUpdate = true;
  }
  return { panel, back, paint };
}

export function raceGate(scene, signs, solids) {
  const b = trackSite(scene, signs, 'stage-gate', road, 0), face = marquee();
  b.group.add(face.panel, face.back);
  const steel = '#242833', edge = '#4d535a', cone = '#e5550f', sand = '#b1a28c';
  const span = 5.03;
  for (const side of [-1, 1]) {
    const u = span * side, base = b.floor(u, 0);
    const [x, z] = b.point(u, 0);
    solids.push({ x, z, top: 6.6, r: 0.52 });
    b.box(sand, [u, base + 0.22, 0], [1.03, 0.61, 1.04]);
    for (const a of [-1, 1]) for (const t of [-1, 1]) b.box(steel, [u + a * 0.34, 3.5, t * 0.22], [0.12, 6.25, 0.12]);
    for (let i = 0; i < 5; i++) {
      const h = i * 0.87 + 0.47;
      for (const dir of [-1, 1]) b.beam(steel, [u + dir * 0.34, h, -0.16], [u - dir * 0.34, h + 0.87, -0.16], 0.091);
      b.box(edge, [u, h, 0], [0.83, 0.073, 0.59]);
    }
    for (let i = 0; i < 3; i++) {
      const a = u + side * (i - 0.45) * 0.94, d = -1.02 - i % 2 * 0.41, h = b.floor(a, d);
      for (let k = 0; k < (i === 0 ? 3 : 4); k++) {
        b.drum(k === 1 ? '#ded4be' : '#262528', [a, h + k * 0.255 + 0.13, d], 0.9, 0.24);
      }
      b.drum('#141315', [a, h + (i === 0 ? 0.766 : 1.021), d], 0.54, 0.01);
    }
    for (const d of [-5, 6, 14]) {
      const a = (d === -5 ? 7.5 : 6.7) * side;
      b.flag(a, d, b.floor(a, d), 4.6);
    }
    // Low open safety mesh leaves the grass and camera sightline clear.
    for (let i = -3; i < 4; i++) {
      const z = i * 3, end = z + 3, a = side * 6.28;
      const h = b.floor(a, z), h2 = b.floor(a, end);
      b.box(steel, [a, h + 0.54, z], [0.052, 1.26, 0.052]);
      for (let r = 0; r < 6; r++) {
        const t = 0.15 + r * 0.18;
        b.beam(cone, [a, h + t, z], [a, h2 + t, end], 0.026);
      }
      for (let j = 1; j < 14; j++) b.box(cone, [a, h + (h2 - h) * j / 14 + 0.6, z + 3 * j / 14], [0.021, 0.95, 0.025]);
    }
    b.box(steel, [1.55 * side, 4.68, 0], [0.095, 0.64, 0.12]);
  }
  for (const h of [4.85, 6.49]) b.box(steel, [0, h, 0], [11, 0.15, 0.48]);
  b.box(steel, [0, 4.18, -0.02], [4.02, 0.77, 0.36]);
  const lamps = [];
  const circle = new THREE.CircleGeometry(0.274, 24);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.77;
    b.drum('#0b0b10', [x, 4.18, -0.23], 0.67, 0.14, new THREE.Vector3(0, 0, 1));
    const lamp = new THREE.Mesh(circle, new THREE.MeshBasicNodeMaterial());
    lamp.rotation.y = Math.PI; lamp.position.set(x, 4.18, -0.305);
    b.group.add(lamp); lamps.push(lamp);
  }
  for (let r = -1; r <= 1; r++) for (let c = -8; c < 8; c++) {
    const p = (i, j) => [i * 0.47, b.floor(i * 0.47, j * 0.47) + 0.045, j * 0.47];
    b.quad((r + c) % 2 ? '#302823' : '#f3e8d3', p(c, r), p(c + 1, r), p(c + 1, r + 1), p(c, r + 1));
  }
  b.finish();
  const paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.095, 0.155), new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), 100);
  paper.frustumCulled = false; paper.visible = false; b.group.add(paper);
  const piece = new THREE.Object3D();
  const palette = ['#ff5e07', '#ffb731', '#28212a', '#fff3d3'].map(c => new THREE.Color(c));
  for (let i = 0; i < paper.count; i++) paper.setColorAt(i, palette[i % palette.length]);
  let lastFinish, clock = 0;
  function signals(remaining, finish, crossed, dt) {
    if (finish !== lastFinish) { face.paint(finish); lastFinish = finish; }
    for (let i = 0; i < 5; i++) lamps[i].material.color.setHex(remaining <= 0 ? 0x67ff32 : (3.5 - remaining) * 2 > i ? 0xff2718 : 0x50221f);
    if (!crossed) { clock = 0; paper.visible = false; return; }
    clock += dt;
    paper.visible = clock < 1.65;
    if (!paper.visible) return;
    for (let i = 0; i < paper.count; i++) {
      const t = Math.max(0, clock - (i % 8) * 0.036), a = i * 2.4;
      piece.position.set(5.3 * Math.sin(a) + t * Math.sin(i * 7), 4.1 + t * (5 + 2.3 * Math.sin(a * 2)) - 6.8 * t * t, i % 13 + t * (5 + i % 16));
      piece.rotation.set(7 * t + i, i + t * 12, a + t * 5);
      piece.updateMatrix(); paper.setMatrixAt(i, piece.matrix);
    }
    paper.instanceMatrix.needsUpdate = true;
  }
  signals(3.5, false, false, 0);
  return signals;
}

export function waypoints(scene, signs) {
  // Keep the numbered flags separate from lap validation and the Safari ruts.
  const sections = [190, 740, 1380, 1840, 2580, 3080, 3450, 3810];
  for (const [k, s] of sections.entries()) {
    let peak = Math.round(s / road.ds);
    for (let i = peak - 26, end = peak + 26; i <= end; i++) if (Math.abs(road.kc[i]) > Math.abs(road.kc[peak])) peak = i;
    const i = peak - 19;
    const b = trackSite(scene, signs, 'waypoint-' + (k + 1), road, i);
    for (const side of [-1, 1]) {
      const a = side * 4.48;
      if (SAFARI.trackAt(...b.point(a, 0)).dist > 3) b.flag(a, 0, b.floor(a, 0), 3.95, String(k + 1).padStart(2, '0'));
    }
    b.finish();
    const turn = Math.sign(road.kc[peak]);
    if (!turn || Math.abs(road.kc[peak]) < 0.0025) continue;
    for (const offset of [-8, -3, 2]) {
      const t = trackSite(scene, signs, 'turn-' + (k + 1), road, peak + offset);
      const a = -turn * 4.7;
      if (heightJ(...t.point(a, 0)) > 0 && SAFARI.trackAt(...t.point(a, 0)).dist > 3) board(t, a, 0, turn);
      t.finish();
    }
  }
}
