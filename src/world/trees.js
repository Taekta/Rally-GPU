// Place the coast's plants and rocks; each kind is one instanced draw per detail level.
import * as THREE from 'three/webgpu';
import { Fn, mix, positionWorld } from 'three/tsl';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { loadGeminiTrees } from './gemini-trees.js';
import { hashJ, noiseJ, ss } from '../noise.js';
import { HALF, landJ, heightJ, slopeJ, sunTint, C, HILL, START, KOPJE, PLAIN_TREE, WATERHOLE } from './coast.js';
import { HW } from './stage.js';
import { loadSkatePlants } from './skate-plants.js';
import { rs } from './toon-water.js';

const NEAR = 118, FAR_SMALL = 650;
const BAOBABS = [[55, 115, 1.1, 'a'], [HILL[0] - 26, HILL[1] + 14, 1.2, 'a'], [150, -90, 1.0, 'a'], [70, 345, 0.9, 'd'],
  [265, -330, 1.05, 'a'], [-20, -235, 0.85, 'd'], [420, 390, 1.0, 'a'], [215, 265, 0.8, 'd'], [-260, -335, 0.75, 'd'],
  [WATERHOLE[0] - 62, WATERHOLE[1] + 78, 1.25, 'a'], [PLAIN_TREE[0] - 170, PLAIN_TREE[1] - 120, 1.0, 'a']];   // by the waterhole (owner's picture 2) and on the golden plain

// Owner's reference picture (2026-12-09): a few big lone umbrella trees, low bushes in small clumps, open grass.
// Bushes sit in small tight clumps: 1 inside a clump, 0 on open grass.
// How deep a bush is set into the ground (m). The bush models are rounded underneath, so standing on the surface they
// touched it at one point and looked as if they floated above their shadow (owner 2026-12-10 "lets fix or delete").
// Now the wide part meets the ground, and deeper still on a slope so the downhill side stays in the ground too.
const bushSink = (x, z, sc) => 0.12 + sc * (0.24 + Math.min(0.4, slopeJ(x, z)) * 0.7);
const bushClump = (x, z) => ss(0.74, 0.78, noiseJ(x / 20 + 3.7, z / 20 - 5.2));

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = 0.72 + 0.55 * noiseJ(x * 1.6 + seed, y * 1.6 + z * 2.1 + seed);
    p.setXYZ(i, x * r, y * r * 0.72, z * r);
  }
  g.computeVertexNormals();
  return g;
}

export async function createTrees(scene, sunDir) {
  const [plants, trees] = await Promise.all([loadSkatePlants(sunDir), loadGeminiTrees(sunDir)]);
  const kinds = { ...trees };
  plants.palms.forEach((palm, i) => { kinds['palm' + i] = palm; });
  const modifier = new SimplifyModifier();
  await Promise.all(Object.values(kinds).map(async (kind) => {
    kind.horizon = await Promise.all(kind.far.map(async (part) => ({
      ...part, name: 'horizon',
      geometry: await modifier.modify(part.geometry, Math.floor(part.geometry.getAttribute('position').count * 0.64)),
      castShadow: false,
    })));
  }));
  plants.shrubs.forEach((near, i) => { kinds['bush' + i] = { near, far: near.slice(0, 1) }; });
  const rockMat = new THREE.MeshLambertNodeMaterial({ flatShading: true });
  rockMat.colorNode = Fn(() => mix(C('#b98a5e'), C('#6c5746'), rs(0.9, 0.15, positionWorld.y)).mul(sunTint(positionWorld.xz)))();
  for (let i = 0; i < 3; i++) {
    kinds['rock' + i] = { near: [{ name: 'rock', geometry: rockGeometry(3 + i * 7.3), material: rockMat }], rock: true };
  }

  // ---------- where everything stands ----------
  const byKind = new Map(), count = { trees: 0, bushes: 0, rocks: 0 };
  // round things a car hits: trunks and rocks (bushes are driven through); radius in metres, top height above the ground
  const solids = [];
  const TRUNK = { baoA: 1.5, baoB: 1.5, baoC: 1.5, baoD: 1.1, acacia: 0.45, acaciaB: 0.45, acaciaC: 0.45 };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S3 = new THREE.Vector3();
  const add = (kind, x, y, z, sx, sy, tint, tilt = 0) => {
    if (kind === 'palm') kind = 'palm' + Math.floor(hashJ(x - 37, z + 21) * plants.palms.length);
    if (kind === 'acacia') kind = ['acacia', 'acaciaB', 'acaciaC'][Math.floor(hashJ(x + 19, z - 31) * 3)];
    const farOnly = kind === 'acaciaFar';   // beyond the square: always the lightest copy
    if (farOnly) kind = 'acacia';
    if (!byKind.has(kind)) byKind.set(kind, []);
    Q.setFromEuler(E.set((hashJ(x * 3.1, z) - 0.5) * tilt, hashJ(x, z * 1.7) * 6.283, (hashJ(z * 2.3, x) - 0.5) * tilt));
    if (!farOnly) {
      const r = kind.startsWith('rock') ? sx * 0.82 : kind.startsWith('palm') ? 0.3 * sx : TRUNK[kind] ? TRUNK[kind] * sx : 0;
      if (r > 0.25) solids.push({ x, z, r, top: kind.startsWith('rock') ? sy * 0.9 + (y - heightJ(x, z)) : 8, rock: kind.startsWith('rock') });
    }
    byKind.get(kind).push({ m: M.compose(V.set(x, y, z), Q, S3.set(sx, sy, sx)).clone(), tint, x, y, z, s: Math.max(sx, sy), farOnly });
  };
  const featuredPlants = [
    ['palm0', -65, 144, 0.94], ['palm2', -51, 140, 0.76], ['palm1', -43, 120, 0.87],
    ['bush0', -62.5, 152, 0.95], ['bush1', -59.9, 151.2, 0.71], ['bush2', -64, 149.6, 0.78],
    ['acacia', -427, -346, 0.84], ['acacia', -381, -340, 1.01], ['acacia', -302, -323, 0.73],
    ['bush1', -377, -341, 0.95], ['bush0', -372, -343, 0.81], ['bush2', -339, -316, 0.93],
    ['bush1', -342, -318, 1.07], ['bush0', -306, -324, 0.86],
    // the golden plain (owner's picture 1): one giant flat-top acacia with bushes under it, a band of low bushes behind
    ['acacia', PLAIN_TREE[0], PLAIN_TREE[1], 2.9],
    ['bush0', PLAIN_TREE[0] - 7, PLAIN_TREE[1] + 9, 1.5], ['bush1', PLAIN_TREE[0] + 3, PLAIN_TREE[1] + 11, 1.7], ['bush2', PLAIN_TREE[0] + 11, PLAIN_TREE[1] + 6, 1.4],
    ['bush1', PLAIN_TREE[0] - 13, PLAIN_TREE[1] + 4, 1.2], ['bush0', PLAIN_TREE[0] + 16, PLAIN_TREE[1] - 2, 1.3],
    ...Array.from({ length: 16 }, (_, i) => ['bush' + (i % 3), PLAIN_TREE[0] + 95 + hashJ(i, 3) * 30, PLAIN_TREE[1] - 150 + i * 19 + hashJ(i, 7) * 10, 1.0 + hashJ(i, 11) * 0.7]),
    // the waterhole (owner's picture 2): an acacia grove behind the water
    ['acacia', WATERHOLE[0] - 48, WATERHOLE[1] + 74, 2.1], ['acacia', WATERHOLE[0] - 22, WATERHOLE[1] + 88, 1.7], ['acacia', WATERHOLE[0] + 8, WATERHOLE[1] + 78, 2.3],
    ['acacia', WATERHOLE[0] + 34, WATERHOLE[1] + 92, 1.8], ['acacia', WATERHOLE[0] + 62, WATERHOLE[1] + 80, 2.0], ['acacia', WATERHOLE[0] + 118, WATERHOLE[1] + 60, 1.9],
  ];
  const clear = (x, z) => Math.hypot(x - START.x, z - START.z) < 12 || landJ(x, z).lat < HW + 6 || landJ(x, z).slat < 4.5 || landJ(x, z).pool > 0.2
    || BAOBABS.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < 7)
    || featuredPlants.some(([, px, pz]) => Math.hypot(x - px, z - pz) < 5);
  for (const [kind, x, z, size] of featuredPlants) {
    add(kind, x, heightJ(x, z) - (kind.startsWith('bush') ? bushSink(x, z, size) : 0.15), z, size, size, null, 0.08);
    if (kind.startsWith('bush')) count.bushes++;
    else count.trees++;
  }

  let wideTurn = 0;
  for (const [x, z, size, kind] of BAOBABS) {
    const h = heightJ(x, z); if (h < 2.2) continue;
    // Broad spots take the three wide baobabs (A, B, C) in turn; upright spots keep D.
    const wide = ['baoA', 'baoB', 'baoC'][kind === 'a' ? wideTurn++ % 3 : 0];
    add(kind === 'a' ? wide : 'baoD', x, h - 0.25, z, size, size, [1, 1, 1]); count.trees++;
  }
  const STEP = 9, palmSpots = featuredPlants.filter(([kind]) => kind.startsWith('palm')).map(([, x, z]) => [x, z]);
  // The grid keeps its old phase (-505 + 9 k) so every old bush stays where it was; it now reaches the new map edge.
  const BUSH_EDGE = 505 + STEP * Math.ceil((HALF - 512) / STEP);
  for (let z = -BUSH_EDGE; z < BUSH_EDGE; z += STEP) for (let x = -BUSH_EDGE; x < BUSH_EDGE; x += STEP) {
    const jx = x + (hashJ(x * 0.37, z * 0.71) - 0.5) * STEP, jz = z + (hashJ(z * 0.53, x * 0.29 + 3) - 0.5) * STEP;
    const o = landJ(jx, jz), d = o.d, fresh = o.fresh, rocky = o.rock, h = heightJ(jx, jz);
    if (h < 1.15 || clear(jx, jz)) continue;
    // palms along the back of the beach and on the islet
    if (h > 1.3 && rocky < 0.05 && ((d > 20 && d < 85) || d < -40) && slopeJ(jx, jz) < 0.4
      && hashJ(jx * 0.71, jz * 1.93) < 0.02 + 0.13 * ss(0.5, 0.72, noiseJ(jx / 55 + 4, jz / 55))) {
      // no two palms closer than 7 m, so leaning trunks never cross
      if (palmSpots.some(([px, pz]) => Math.hypot(jx - px, jz - pz) < 7)) continue;
      palmSpots.push([jx, jz]);
      const sc = 0.8 + hashJ(jx * 0.11, jz * 0.13) * 0.5;
      add('palm', jx, h - 0.18, jz, sc * 0.87, sc * 0.87, [1, 1, 1], 0.12); count.trees++;
      continue;
    }
    const islet = d < -40 && rocky < 0.05;
    if (h < 2.0 && !islet) continue;
    if (slopeJ(jx, jz) > 0.42) continue;
    const r = hashJ(jx * 1.31, jz * 0.77), clump = ss(0.5, 0.75, noiseJ(jx / 120, jz / 120));
    const dune = ss(30, 60, d) * (1 - ss(110, 170, d)), plain = ss(120, 200, d);
    const grove = ss(0.34, 0.68, noiseJ(jx / 27 - 8, jz / 36 + 15));
    const knot = bushClump(jx, jz);
    let pB = (dune * 0.5 + plain) * (0.002 + knot * 0.22) * (0.4 + grove * 0.6) + fresh * 0.1 * (0.15 + knot);
    if (rocky > 0.05) pB = 0.01 + knot * 0.2;
    if (islet) pB = 0.12;
    const v = hashJ(jx * 0.11, jz * 0.13);
    if (r < pB) {
      // each spot is a tight clump: one main bush with 1 to 4 smaller ones touching it
      const bushAt = (bx, bz, sc, n) => { add('bush' + Math.floor(hashJ(bz * 0.9 + n, bx * 1.3) * 3), bx, heightJ(bx, bz) - bushSink(bx, bz, sc), bz, sc, sc * (0.85 + hashJ(bz, bx) * 0.3), null); count.bushes++; };
      const main = 1.3 + v * v * 1.5, extra = 1 + Math.floor(hashJ(jx * 2.1, jz * 3.3) * 4);
      bushAt(jx, jz, main, 0);
      for (let n = 1; n <= extra; n++) {
        const a = hashJ(jx + n * 7.1, jz - n * 3.7) * 6.283, far = main * (1.0 + hashJ(jz + n, jx - n) * 0.9);
        const bx = jx + Math.cos(a) * far, bz = jz + Math.sin(a) * far;
        if (heightJ(bx, bz) > 1.3 && slopeJ(bx, bz) < 0.42) bushAt(bx, bz, main * (0.45 + hashJ(bx, bz) * 0.4), n);
      }
    }
  }
  // Acacias: a few big lone trees far apart, now and then with one smaller tree beside them.
  const SITE = 64;
  const acaciaAt = (x, z, sc) => {
    const o = landJ(x, z), h = heightJ(x, z);
    if (h < 2.2 || o.d < 70 || slopeJ(x, z) > 0.3 || clear(x, z)) return false;
    add('acacia', x, h - 0.25, z, sc, sc * (0.92 + hashJ(z, x) * 0.16), null); count.trees++;
    return true;
  };
  // Owner (2026-12-09 evening): trees stood in a row, all one size. Now they come as stands:
  // wide empty stretches, then either one giant on its own or a loose family (one big tree, 1 to 4 clearly smaller).
  const SITE_EDGE = 480 + SITE * Math.round((HALF - 512) / SITE);   // same phase as before (-480 + 64 k), out to the new edge
  for (let z = -SITE_EDGE; z <= SITE_EDGE; z += SITE) for (let x = -SITE_EDGE; x <= SITE_EDGE; x += SITE) {
    const jx = x + (hashJ(x * 0.41, z * 0.67) - 0.5) * SITE * 0.95, jz = z + (hashJ(z * 0.59, x * 0.23 + 3) - 0.5) * SITE * 0.95;
    if (noiseJ(jx / 170 + 9.3, jz / 170 - 4.1) < 0.45) continue;      // big open country with no trees at all
    // The new land (outside the old 1 km square) is open country: far fewer stands, and mostly one tree on its own
    // (owner 2026-12-10: "this is toooo dense"). The old square keeps its trees where they were.
    const newLand = Math.max(Math.abs(jx), Math.abs(jz)) > 512;
    if (hashJ(jx * 1.31, jz * 0.77) > (newLand ? 0.2 : 0.5)) continue;
    const pick = hashJ(jx * 0.9, jz * 1.7), v = hashJ(jx * 0.11, jz * 0.13);
    if (newLand && pick < 0.6) { acaciaAt(jx, jz, 2.2 + v * 1.2); continue; }   // lone tree
    if (pick < 0.3) { acaciaAt(jx, jz, 2.8 + v * 0.7); continue; }      // lone giant
    if (!acaciaAt(jx, jz, 1.9 + v * 0.8)) continue;
    const kids = 1 + Math.floor(hashJ(jz * 0.47, jx * 0.83) * (newLand ? 2 : 4)), lean = hashJ(jz * 0.3, jx * 0.7) * 6.283;
    for (let n = 1; n <= kids; n++) {
      // spread along one loose direction so a family reads as a drift, not a ring
      const a = lean + (hashJ(jx + n * 5.3, jz - n * 2.9) - 0.5) * 2.4 + (n % 2 ? 0 : Math.PI);
      const far = 8 + hashJ(jz + n * 1.7, jx - n * 4.1) * 30, s = hashJ(jx * 1.9 + n, jz * 0.6 - n);
      acaciaAt(jx + Math.cos(a) * far, jz + Math.sin(a) * far, 0.55 + s * s * 1.1);
    }
  }
  // far acacias beyond the square, so the land does not go bare at its edge
  for (let z = -1150; z < 1150; z += 24) for (let x = -1150; x < 1150; x += 24) {
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF) continue;
    const jx = x + (hashJ(x * 0.37, z * 0.71) - 0.5) * 24, jz = z + (hashJ(z * 0.53, x * 0.29 + 3) - 0.5) * 24;
    if (Math.max(Math.abs(jx), Math.abs(jz)) < HALF - 6) continue;
    const o = landJ(jx, jz), h = o.h, d = o.d;
    if (h < 3 || hashJ(jx * 1.31, jz * 0.77) > ss(110, 190, d) * 0.02) continue;
    const fv = hashJ(jx * 0.11, jz * 0.13), sc = 0.8 + fv * fv * 2.4;
    add('acaciaFar', jx, h - 0.25, jz, sc, sc, null);
  }
  // rocks: at the foot of the headland and the stacks, on the lookout hill, at the south end of the beach
  let rs0 = 77; const rnd = () => (rs0 = (rs0 * 16807) % 2147483647) / 2147483647;
  const rock = (x, z, size, sink = 0.3) => {
    if (landJ(x, z).lat < HW + 2.2 + size || landJ(x, z).slat < 2.6 + size) return;
    const h = heightJ(x, z), g = 0.82 + rnd() * 0.3;
    add('rock' + Math.floor(rnd() * 3), x, h - size * sink, z, size, size * (0.7 + rnd() * 0.5), [g * 1.12, g * 0.95, g * 0.8], 0.7); count.rocks++;
  };
  // Larger fallen blocks mark the foot of the high cliffs.
  for (const [x, z, size] of [[-430, -323, 3.1], [-412, -321, 2.45], [-437, -341, 2.8], [-381, -307, 2.2], [-455, -376, 1.9]]) {
    rock(x, z, size, 0.24);
  }
  for (let i = 0; i < 2600; i++) {
    const x = -508 + rnd() * 420, z = -480 + rnd() * 270, o = landJ(x, z), rk = o.rock, h = heightJ(x, z);
    if (rk > 0.12 && h > -1.3 && h < 3.2 && rnd() < 0.55) rock(x, z, 0.5 + rnd() * rnd() * 2.6);
  }
  for (let i = 0; i < 16; i++) { const a = rnd() * 6.283, r = rnd() * 17; rock(HILL[0] + Math.cos(a) * r, HILL[1] + Math.sin(a) * r, 1.0 + rnd() * 2.4, 0.35); }
  for (let i = 0; i < 500; i++) {
    const x = -330 + rnd() * 160, z = 395 + rnd() * 95, h = heightJ(x, z);
    if (h > -0.9 && h < 1.7 && rnd() < 0.3 + 0.5 * ss(0.45, 0.7, noiseJ(x / 18, z / 18))) rock(x, z, 0.4 + rnd() * rnd() * 2.2);
  }
  for (let i = 0; i < 90; i++) {
    const x = -480 + rnd() * 960, z = -480 + rnd() * 960, o = landJ(x, z), d = o.d;
    if (d > 130 && heightJ(x, z) > 3) rock(x, z, 0.3 + rnd() * 0.8, 0.4);
  }

  // the kopje: rounded granite boulders piled on the dome, a few right at the road's edge
  for (let i = 0; i < 140; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 48, x = KOPJE[0] + Math.cos(a) * r, z = KOPJE[1] + Math.sin(a) * r;
    rock(x, z, (1.2 + rnd() * rnd() * 3.6) * (1.2 - r / 80), 0.32);
  }

  // Boulder groups on the grass and along the shore: one big stone with a few smaller ones against it.
  const boulders = (x, z, big) => {
    rock(x, z, big, 0.3);
    for (let n = 1 + Math.floor(rnd() * 4); n > 0; n--) {
      const a = rnd() * 6.283, far = big * (0.7 + rnd() * 0.9);
      rock(x + Math.cos(a) * far, z + Math.sin(a) * far, big * (0.3 + rnd() * 0.4), 0.3);
    }
  };
  for (let i = 0; i < 900; i++) {
    const x = -490 + rnd() * 980, z = -490 + rnd() * 980, o = landJ(x, z), d = o.d, h = heightJ(x, z), pick = rnd(), big = 1.7 + rnd() * rnd() * 3.0;
    if (clear(x, z) || slopeJ(x, z) > 0.5) continue;
    const shore = h > -0.4 && h < 1.6 && d < 40, land = d > 60 && h > 2.5;
    if ((shore && pick < 0.1) || (land && pick < 0.18)) boulders(x, z, shore ? big * 0.8 : big);
  }
  // The new land (outside the old +-490 square): the same kinds of rocks at the same density. A fresh random
  // sequence is used so every rock placed above stays exactly where it was.
  rs0 = 9001;
  const NEW_EDGE = HALF - 30, NEW_AREA = (2 * NEW_EDGE) ** 2 - 980 ** 2;
  for (let i = 0, n = Math.round(900 * NEW_AREA / 960 ** 2); i < n; i++) {
    const x = -NEW_EDGE + rnd() * 2 * NEW_EDGE, z = -NEW_EDGE + rnd() * 2 * NEW_EDGE;
    if (Math.abs(x) < 490 && Math.abs(z) < 490) continue;
    const o = landJ(x, z), d = o.d, h = heightJ(x, z), pick = rnd(), big = 1.7 + rnd() * rnd() * 3.0;
    if (clear(x, z) || slopeJ(x, z) > 0.5) continue;
    const shore = h > -0.4 && h < 1.6 && d < 40, land = d > 60 && h > 2.5;
    if ((shore && pick < 0.1) || (land && pick < 0.18)) boulders(x, z, shore ? big * 0.8 : big);
  }
  for (let i = 0, n = Math.round(90 * NEW_AREA / 960 ** 2); i < n; i++) {
    const x = -NEW_EDGE + rnd() * 2 * NEW_EDGE, z = -NEW_EDGE + rnd() * 2 * NEW_EDGE;
    if (Math.abs(x) < 490 && Math.abs(z) < 490) continue;
    if (landJ(x, z).d > 130 && heightJ(x, z) > 3) rock(x, z, 0.3 + rnd() * 0.8, 0.4);
  }

  // One instanced draw per kind and detail level for the whole map (owner 2026-12-09: fewer draw calls,
  // for older phones). Whenever the camera moves, each plant and rock is sorted by its own distance into a
  // detail level, and those outside the view are left out.
  const groups = [];
  const phone = matchMedia('(pointer: coarse)').matches;
  for (const [kind, list] of byKind) {
    const k = kinds[kind], n = list.length;
    k.near[0].geometry.computeBoundingSphere();
    const ball = k.near[0].geometry.boundingSphere, mid = ball.center.y, reach = ball.radius + Math.hypot(ball.center.x, ball.center.z);   // a ball round the model
    const levels = [k.near, k.mid ?? [], k.far ?? [], k.horizon ?? []].map((parts) => {
      if (!parts.length) return null;
      const matrices = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(THREE.DynamicDrawUsage);
      const colours = k.rock ? new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) : null;
      const meshes = parts.map(({ name, geometry, material, castShadow }) => {
        const mesh = new THREE.InstancedMesh(geometry, material, n);
        mesh.name = kind + '-' + name;
        mesh.instanceMatrix = matrices;
        if (colours) mesh.instanceColor = colours;
        mesh.castShadow = castShadow !== false;
        mesh.receiveShadow = !!k.rock;
        mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
        scene.add(mesh);
        return mesh;
      });
      return { matrices, colours, meshes, used: 0 };
    });
    const available = levels.flatMap((lv, i) => lv ? [i] : []);
    const ranges = kind.startsWith('palm') ? [46, 0, 160] : kind.startsWith('acacia') ? [73, 158, 275] : [105, 220, 360];
    if (phone) for (let i = 0; i < ranges.length; i++) ranges[i] *= 0.8;
    groups.push({ list, levels, available, tree: !!k.horizon, rock: !!k.rock, reach, mid, ranges });
  }
  // The shadow map (main.js) is only redrawn when the camera has moved a few metres, so it must already hold
  // what stands just outside the view: inside this box round the camera everything stays in the lists, in its
  // lightest copy while it is off screen.
  const SHADOW_BOX = 150;
  const viewM = new THREE.Matrix4(), lastView = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const bounds = new THREE.Sphere();
  const cuts = phone ? [0.21, 0.095, 0.039] : [0.18, 0.077, 0.03];
  let lastOn = null;
  return {
    ...count, solids,
    update(camera, on) {
      camera.updateMatrixWorld();
      viewM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (on === lastOn && viewM.equals(lastView)) return;   // camera has not moved: the lists still hold
      lastOn = on; lastView.copy(viewM);
      frustum.setFromProjectionMatrix(viewM, camera.coordinateSystem);
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      const tanHalfFov = Math.tan(camera.fov * Math.PI / 360);
      for (const g of groups) {
        for (const lv of g.levels) if (lv) lv.used = 0;
        if (on || g.rock) for (const it of g.list) {
          const dx = it.x - cx, dy = it.y - cy, dz = it.z - cz, r = g.reach * it.s;
          bounds.center.set(it.x, it.y + g.mid * it.s, it.z);
          bounds.radius = r;
          const seen = frustum.intersectsSphere(bounds);
          let level;
          if (seen) {
            const d2 = dx * dx + dy * dy + dz * dz;
            if (it.farOnly) level = 3;
            else if (g.tree) {
              // Screen size accounts for a young palm and a large baobab at the same distance.
              const distance = Math.sqrt(d2);
              const size = r / (Math.max(1, distance) * tanHalfFov);
              level = g.available[0];
              for (let i = 1; i < g.available.length; i++) {
                const margin = it.lod == null ? 1 : it.lod <= level ? 0.88 : 1.12;
                if (size >= cuts[level] * margin && distance <= g.ranges[level] / margin) break;
                level = g.available[i];
              }
              it.lod = level;
            } else if (d2 > FAR_SMALL * FAR_SMALL) continue;   // bushes and rocks are specks this far away: skipped, so the 2 km map costs no extra triangles
            else level = d2 < NEAR * NEAR ? 0 : g.available.at(-1);
          } else if (Math.abs(dx) < SHADOW_BOX && Math.abs(dz) < SHADOW_BOX) {
            level = it.farOnly ? 3 : g.levels[2] ? 2 : g.available.at(-1);
          }
          else continue;
          const lv = g.levels[level];
          lv.matrices.array.set(it.m.elements, lv.used * 16);
          if (lv.colours) lv.colours.array.set(it.tint, lv.used * 3);
          lv.used++;
        }
        for (const lv of g.levels) if (lv) {
          for (const mesh of lv.meshes) { mesh.count = lv.used; mesh.visible = lv.used > 0; }
          if (lv.used) { lv.matrices.needsUpdate = true; if (lv.colours) lv.colours.needsUpdate = true; }
        }
      }
    },
  };
}
