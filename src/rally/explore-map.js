// An off-road map baked once from the real elevation, coastline and vegetation.
// North is -Z. Guided Safari keeps its illustrated sheet and race maps stay zoomed in.
import { MESA, JUMP_SPOTS, HALF, GN, CELL, Hg, SDg, Fg, Rg, Wg, Pg, WATERHOLE, poolShoreM } from '../world/coast.js';
import { ss } from '../noise.js';

const SIZE = 1024;
const point = m => (m + HALF) * SIZE / (2 * HALF);
const labels = [
  ['North Cape', -1200, -1470], ['Red Mesas', 464, -1590],
  ['Acacia Vale', 1470, -470], ['Palm Inlet', 142, 1450],
  ['South Spit', -1130, 1710], ['Salt Dunes', 1350, 1530],
];
let chart;
function terrainChart() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d');
  const pixels = g.createImageData(SIZE, SIZE);
  const step = 2 * HALF / SIZE;
  for (let j = 0, p = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++, p += 4) {
    const x = (i + 0.5) * step - HALF, z = (j + 0.5) * step - HALF;
    const k = Math.round((z + HALF) / CELL) * GN + Math.round((x + HALF) / CELL);
    const h = Hg[k], green = Fg[k] / 255, salt = Pg[k] / 255, sand = Wg[k] / 255;
    const pool = Math.abs(x - WATERHOLE[0]) < 125 && Math.abs(z - WATERHOLE[1]) < 85 && poolShoreM(x, z) < 0;
    let r, b, v;
    if (h < 0 || pool) {
      const shelf = pool ? 0.34 : ss(262, 0, SDg[k]);
      r = 91 + 58 * shelf; v = 161 + 45 * shelf; b = 165 + 27 * shelf;
    } else {
      const rock = Math.max(Rg[k], ss(18, 72, h));
      const slope = (Hg[k + 1] - Hg[k - 1] + Hg[k + GN] - Hg[k - GN]) / (2 * CELL);
      const shade = Math.max(-42, Math.min(30, slope * 66));
      const beach = ss(4.5, 0, h);
      r = 227 - 78 * green - 26 * rock + 18 * salt + 9 * sand + 24 * beach + shade;
      v = 194 - 12 * green - 66 * rock + 43 * salt - 25 * sand + 37 * beach + shade;
      b = 117 - 29 * green - 32 * rock + 92 * salt - 27 * sand + 55 * beach + shade;
    }
    pixels.data[p] = r; pixels.data[p + 1] = v; pixels.data[p + 2] = b; pixels.data[p + 3] = 255;
  }
  g.putImageData(pixels, 0, 0);
  return canvas;
}

// The race map and exploration chart share the same launch coordinates.
// Offset closely spaced labels with a short leader, keeping the actual lip pinned.
export function jumpMarks(g, project, small, world) {
  g.save();
  const offsets = { 1: [-29, 32], 2: [27, 34], 3: [30, 30], 4: [25, -39], 5: [-27, -39], wood: [38, -24], mesa: [45, 11] };
  const scale = world ? small ? 0.43 : 1 : small ? 0.23 : 1;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const j of JUMP_SPOTS) {
    if (j.id === 'mesa' && !world) continue;
    const [x, y] = project(j.x, j.z), [dx, dy] = offsets[j.id];
    const pad = j.id === 'wood' || j.id === 'mesa';
    const r = (small ? 20 : 22) * scale;
    const a = x + dx * scale, b = y + dy * scale;
    g.beginPath(); g.moveTo(x, y); g.lineTo(a, b);
    g.lineWidth = 6 * scale; g.strokeStyle = '#41261b'; g.stroke();
    g.beginPath(); g.arc(a, b, r, 0, 2 * Math.PI);
    g.fillStyle = pad ? '#ffb229' : '#bc3318'; g.fill();
    g.lineWidth = 4 * scale; g.strokeStyle = small ? '#341e17' : '#fff3da'; g.stroke();
    if (!small) {
      g.font = 'italic 800 33px "Barlow Condensed", sans-serif';
      g.fillStyle = pad ? '#392322' : '#fff8e0';
      g.fillText(j.id === 'wood' ? 'T' : j.id === 'mesa' ? 'M' : j.id, a - 1, b);
    } else {
      g.strokeStyle = pad ? '#372218' : '#fff3cf';
      g.beginPath(); g.moveTo(a - 0.52 * r, b + r * 0.23); g.lineTo(a, b - r * 0.35); g.lineTo(a + r * 0.52, b + r * 0.23);
      g.lineWidth = r * 0.31; g.stroke();
    }
  }
  g.restore();
}

export function drawExploreMap(g, car, route, small, tour, sightings, spotted) {
  chart ??= terrainChart();
  const size = g.canvas.width;
  // In the corner show local detail. On tap show the whole coast.
  const span = small ? 320 : SIZE;
  const start = m => Math.max(0, Math.min(SIZE - span, point(m) - span / 2));
  const left = start(car.x), top = start(car.z), scale = size / span;
  g.drawImage(chart, left, top, span, span, 0, 0, size, size);
  g.save();
  g.scale(scale, scale);
  g.translate(-left, -top);
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < route.N; i += 2) g.lineTo(point(route.px[i]), point(route.pz[i]));
  g.closePath();
  g.strokeStyle = '#59442f'; g.lineWidth = small ? 8 : 10; g.stroke();
  g.strokeStyle = '#ffffe9'; g.lineWidth = small ? 4 : 5; g.stroke();
  if (!tour) {
    g.beginPath();
    for (let i = 22; i < MESA.N - 22; i += 2) g.lineTo(point(MESA.px[i]), point(MESA.pz[i]));
    g.strokeStyle = '#7d3a23'; g.lineWidth = small ? 8 : 9; g.stroke();
    g.strokeStyle = '#ffdb8a'; g.lineWidth = 4; g.stroke();
    jumpMarks(g, (x, z) => [point(x), point(z)], small, true);
  }
  if (!small) {
    if (tour) for (const [key, x, z] of sightings) {
      g.beginPath(); g.arc(point(x), point(z), 9, 0, 2 * Math.PI);
      g.fillStyle = spotted.has(key) ? '#267257' : '#fff7dd'; g.fill();
      g.lineWidth = 4; g.strokeStyle = '#465235'; g.stroke();
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 37px "Barlow Condensed", sans-serif';
    g.lineWidth = 7; g.strokeStyle = '#fff1cb'; g.fillStyle = '#493727';
    for (const [name, x, z] of labels) {
      g.strokeText(name, point(x), point(z));
      g.fillText(name, point(x), point(z));
    }
    g.save(); g.translate(47, 264);
    g.fillStyle = '#fff7df'; g.fillText('N', 72, 69);
    g.beginPath(); g.moveTo(72, 95); g.lineTo(92, 156); g.lineTo(72, 142); g.lineTo(52, 156); g.closePath(); g.fill();
    g.fillStyle = '#34595a'; g.beginPath(); g.moveTo(72, 95); g.lineTo(92, 156); g.lineTo(72, 142); g.fill();
    g.restore();
  }
  const radius = small ? 19 : tour ? 36 : 23;
  const inset = m => Math.max(radius + 6, Math.min(SIZE - radius - 6, point(m)));
  g.translate(inset(car.x), inset(car.z));
  g.rotate(Math.PI - car.h);
  g.beginPath(); g.moveTo(0, -radius); g.lineTo(0.75 * radius, 0.85 * radius);
  g.lineTo(0, 0.5 * radius); g.lineTo(-0.75 * radius, 0.85 * radius); g.closePath();
  g.lineWidth = 10; g.strokeStyle = '#583921'; g.stroke();
  g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#ef5217'; g.fill();
  g.restore();
}
