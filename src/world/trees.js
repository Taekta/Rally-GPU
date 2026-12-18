// Place the coast's plants and rocks; each kind is one instanced draw per detail level.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, length, mix, positionGeometry, positionLocal, positionWorld, smoothstep, uv, vec2, vec3, vec4 } from 'three/tsl';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadStudyTrees } from './study-trees.js';
import { hashJ, noiseJ, ss } from '../noise.js';
import { HALF, landJ, heightJ, slopeJ, sunTint, C, HILL, START, KOPJE, PLAIN_TREE, WATERHOLE, STAGE } from './coast.js';
import { HW } from './stage.js';
import { CORE } from './highlands.js';
import { loadSkatePlants } from './skate-plants.js';
import { rs } from './toon-water.js';

const NEAR = 118, FAR_SMALL = 650;
const BAOBABS = [[55, 115, 1.1, 'a'], [HILL[0] - 26, HILL[1] + 14, 1.2, 'a'], [150, -90, 1.0, 'a'], [70, 345, 0.9, 'd'],
  [265, -330, 1.05, 'a'], [-20, -235, 0.85, 'd'], [420, 390, 1.0, 'a'], [215, 265, 0.8, 'd'], [-260, -335, 0.75, 'd'],
  [WATERHOLE[0] - 62, WATERHOLE[1] + 78, 1.25, 'a'], [PLAIN_TREE[0] - 170, PLAIN_TREE[1] - 120, 1.0, 'a'],
  // Small families along the tableland saddle and the dry side of the valley.
  [682, -1543, 1.54, 'a'], [657, -1572, 0.87, 'd'], [694, -1585, 1.14, 'a'],
  [314, -1205, 1.34, 'd'], [133, -1618, 1.2, 'a'], [-985, -1280, 1.13, 'd'],
  [1236, 813, 1.4, 'a'], [1210, 838, 0.85, 'd'], [1665, 330, 1.35, 'a'],
  [686, 1430, 1.1, 'd'], [-968, 1775, 1.38, 'a']];

// Owner's reference picture (2026-12-09): a few big lone umbrella trees, low bushes in small clumps, open grass.
// Bushes sit in small tight clumps: 1 inside a clump, 0 on open grass.
// How deep a bush is set into the ground (m). The bush models are rounded underneath, so standing on the surface they
// touched it at one point and looked as if they floated above their shadow (owner 2026-12-10 "lets fix or delete").
// Now the wide part meets the ground, and deeper still on a slope so the downhill side stays in the ground too.
const bushSink = (x, z, sc) => 0.12 + sc * (0.24 + Math.min(0.4, slopeJ(x, z)) * 0.7);
const bushClump = (x, z) => ss(0.74, 0.78, noiseJ(x / 20 + 3.7, z / 20 - 5.2));

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
  const stretch = Math.cos(seed) * 0.075;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const radius = 0.84 + 0.13 * noiseJ(x * 1.35 + seed, y * 1.1 + z * 1.6 + seed);
    const shoulder = y * (1.23 - 0.23 * Math.abs(y));
    const height = shoulder * (y > 0 ? 0.69 : 0.90);
    p.setXYZ(i, x * radius * (1 + stretch), height * radius, z * radius * (1 - stretch));
  }
  // Weld the existing faces for rounded lighting and keep the same triangle count.
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const rock = mergeVertices(g);
  rock.computeVertexNormals();
  g.dispose();
  return rock;
}

// The sun shadow gives the leaf silhouette. A soft ground shadow fills the contact at the roots.
function createBushContact(scene, sun, capacity) {
  const geometry = new THREE.BufferGeometry(), uvData = new Float32Array(capacity * 18);
  const position = new THREE.BufferAttribute(new Float32Array(capacity * 27), 3).setUsage(THREE.DynamicDrawUsage);
  const indices = new Uint16Array(capacity * 24);
  for (let i = 0; i < capacity; i++) {
    for (let j = 0; j < 9; j++) uvData.set([j % 3 * 0.5, Math.floor(j / 3) * 0.5], (i * 9 + j) * 2);
    for (let j = 0; j < 4; j++) {
      const a = i * 9 + j + (j >= 2 ? 1 : 0);
      indices.set([a, a + 3, a + 1, a + 1, a + 3, a + 4], (i * 4 + j) * 6);
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvData, 2));
  geometry.setAttribute('position', position);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.colorNode = vec3(0.083, 0.091, 0.066);
  const shape = uv().sub(vec2(0.5, 0.37)).mul(vec2(2.05, 2.70));
  const radius = length(shape);
  material.opacityNode = float(1).sub(smoothstep(0.14, 0.98, radius)).mul(0.49);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'bush0-contact'; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 3;
  scene.add(mesh);

  let count = 0, awayX, awayZ, stretch;
  return {
    clear() {
      count = 0;
      const reach = Math.hypot(sun.x, sun.z);
      awayX = -sun.x / reach; awayZ = -sun.z / reach;
      stretch = 0.95 + Math.min(0.9, reach / sun.y * 0.45);
    },
    add({ x, z, s }) {
      if (count >= capacity) return;
      for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) {
        const along = (v - 0.73) * s * stretch, across = (u - 1) * 0.96 * s;
        const px = x + along * awayX - across * awayZ, pz = z + along * awayZ + across * awayX;
        position.setXYZ(count * 9 + v * 3 + u, px, heightJ(px, pz) + 0.04, pz);
      }
      count++;
    },
    finish() {
      mesh.visible = count > 0;
      geometry.setDrawRange(0, count * 24);
      if (count) {
        position.clearUpdateRanges();
        position.addUpdateRange(0, count * 27);
        position.needsUpdate = true;
      }
    },
  };
}

export async function createTrees(scene, sunDir) {
  const [plants, trees] = await Promise.all([loadSkatePlants(sunDir), loadStudyTrees(sunDir)]);
  const kinds = { ...trees };
  const modifier = new SimplifyModifier();
  // At distance a bush loses its leaf cutouts. Also simplify the remaining
  // solid core: in the valley hundreds of these used to keep every face.
  await Promise.all(plants.shrubs.map(async (near, i) => {
    const core = near[0];
    const geometry = await modifier.modify(core.geometry, Math.floor(core.geometry.attributes.position.count * 0.68));
    kinds['bush' + i] = { near, far: [{ ...core, geometry }] };
  }));
  const rockMat = new THREE.MeshLambertNodeMaterial();
  rockMat.colorNode = Fn(() => mix(C('#b49271'), C('#78624e'), rs(0.45, -0.20, positionGeometry.y)).mul(sunTint(positionWorld.xz)))();
  for (let i = 0; i < 3; i++) {
    kinds['rock' + i] = { near: [{ name: 'rock', geometry: rockGeometry(3 + i * 7.3), material: rockMat }], rock: true };
  }

  // ---------- where everything stands ----------
  const byKind = new Map(), count = { trees: 0, bushes: 0, rocks: 0 };
  // Trunks block cars. Loose stones only lift the tyres. Dimensions are in metres.
  const solids = [];
  const TRUNK = { baobab: 2.1, baoD: 1.6, palm: 0.3, acacia: 0.37, marula: 0.37 };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S3 = new THREE.Vector3();
  const add = (kind, x, y, z, sx, sy, tint, tilt = 0) => {
    // Keep every original placement, collision radius and rotation. Size
    // variants now share a draw instead of loading separate tree meshes.
    const farOnly = kind === 'acaciaFar';
    if (farOnly) kind = 'acacia';
    const palm = kind.startsWith('palm');
    const form = palm ? (kind === 'palm' ? Math.floor(hashJ(x - 37, z + 21) * 3) : Number(kind.at(-1))) : 0;
    if (palm) kind = 'palm';
    const model = kind === 'baoD' ? 'baobab' : kind;
    if (!byKind.has(model)) byKind.set(model, []);
    Q.setFromEuler(E.set((hashJ(x * 3.1, z) - 0.5) * tilt, hashJ(x, z * 1.7) * 6.283, (hashJ(z * 2.3, x) - 0.5) * tilt));
    if (!farOnly) {
      const rock = kind.startsWith('rock');
      const r = rock ? sx * 0.82 : (TRUNK[kind] ?? 0) * sx;
      if (rock || r > 0.25) solids.push({ x, z, r, top: rock ? Math.max(0, sy * 0.63 + y - heightJ(x, z)) : 8, rock });
    }
    if (palm) {
      const factor = [1, 11.1 / 11.8, 7 / 11.8][form];
      sx *= factor; sy *= factor;
    } else if (kind === 'baoD') {
      sx *= 1.6 / 2.1; sy *= 17.5 / 18.5;
    }
    byKind.get(model).push({ m: M.compose(V.set(x, y, z), Q, S3.set(sx, sy, sx)).clone(), tint, x, y, z, s: Math.max(sx, sy), farOnly });
  };
  const featuredPlants = [
    ['palm0', -65, 144, 0.94], ['palm2', -51, 140, 0.76], ['palm1', -43, 120, 0.87],
    ['bush0', -62.5, 152, 0.95], ['bush1', -59.9, 151.2, 0.71], ['bush2', -64, 149.6, 0.78],
    ['acacia', -427, -346, 0.84], ['acacia', -381, -340, 1.01], ['acacia', -302, -323, 0.73],
    ['bush1', -377, -341, 0.95], ['bush0', -372, -343, 0.81], ['bush2', -339, -316, 0.93],
    ['bush1', -342, -318, 1.07], ['bush0', -306, -324, 0.86],
    // the golden plain (owner's picture 1): one giant flat-top acacia with bushes under it, a band of low bushes behind
    ['acacia', PLAIN_TREE[0], PLAIN_TREE[1], 3.15],
    ['bush0', PLAIN_TREE[0] - 7, PLAIN_TREE[1] + 9, 1.5], ['bush1', PLAIN_TREE[0] + 3, PLAIN_TREE[1] + 11, 1.7], ['bush2', PLAIN_TREE[0] + 11, PLAIN_TREE[1] + 6, 1.4],
    ['bush1', PLAIN_TREE[0] - 13, PLAIN_TREE[1] + 4, 1.2], ['bush0', PLAIN_TREE[0] + 16, PLAIN_TREE[1] - 2, 1.3],
    ...Array.from({ length: 16 }, (_, i) => ['bush' + (i % 3), PLAIN_TREE[0] + 95 + hashJ(i, 3) * 30, PLAIN_TREE[1] - 150 + i * 19 + hashJ(i, 7) * 10, 1.0 + hashJ(i, 11) * 0.7]),
    // the waterhole (owner's picture 2): an acacia grove behind the water
    ['acacia', WATERHOLE[0] - 48, WATERHOLE[1] + 74, 2.1], ['acacia', WATERHOLE[0] - 22, WATERHOLE[1] + 88, 1.7], ['acacia', WATERHOLE[0] + 8, WATERHOLE[1] + 78, 2.3],
    ['acacia', WATERHOLE[0] + 34, WATERHOLE[1] + 92, 1.8], ['acacia', WATERHOLE[0] + 62, WATERHOLE[1] + 80, 2.0], ['acacia', WATERHOLE[0] + 118, WATERHOLE[1] + 60, 1.9],
  ];
  const clear = (x, z, info = landJ(x, z)) => {
    const outside = Math.max(Math.abs(x), Math.abs(z)) > CORE;
    if (outside && (info.lat < HW + 6 || info.pan > 0.05 || info.wadi > 0.42 || info.rock > 0.52)) return true;
    if (BAOBABS.some(([bx, bz]) => Math.abs(x - bx) < 7 && Math.hypot(x - bx, z - bz) < 7)) return true;
    return !outside && (Math.hypot(x - START.x, z - START.z) < 12 || info.lat < HW + 6 || info.slat < 4.5 || info.pool > 0.2
      || featuredPlants.some(([, px, pz]) => Math.hypot(x - px, z - pz) < 5));
  };
  for (const [kind, x, z, size] of featuredPlants) {
    add(kind, x, heightJ(x, z) - (kind.startsWith('bush') ? bushSink(x, z, size) : 0.15), z, size, size, null, 0.08);
    if (kind.startsWith('bush')) count.bushes++;
    else count.trees++;
  }

  for (const [x, z, size, kind] of BAOBABS) {
    const h = heightJ(x, z); if (h < 2.2) continue;
    add(kind === 'a' ? 'baobab' : 'baoD', x, h - 0.25, z, size, size, [1, 1, 1]); count.trees++;
  }
  const STEP = 9, palmSpots = featuredPlants.filter(([kind]) => kind.startsWith('palm')).map(([, x, z]) => [x, z]);
  // The grid keeps its old phase (-505 + 9 k) so every old bush stays where it was; it now reaches the new map edge.
  const BUSH_EDGE = 505 + STEP * Math.ceil((HALF - 512) / STEP);
  for (let z = -BUSH_EDGE; z < BUSH_EDGE; z += STEP) for (let x = -BUSH_EDGE; x < BUSH_EDGE; x += STEP) {
    const jx = x + (hashJ(x * 0.37, z * 0.71) - 0.5) * STEP, jz = z + (hashJ(z * 0.53, x * 0.29 + 3) - 0.5) * STEP;
    const o = landJ(jx, jz), d = o.d, fresh = o.fresh, rocky = o.rock, h = heightJ(jx, jz);
    if (h < 1.15 || clear(jx, jz, o)) continue;
    const marsh = jz > CORE && fresh > 0.44 && h < 6;
    // palms along the back of the beach and on the islet
    if (h > 1.3 && rocky < 0.05 && ((d > 20 && d < 85) || d < -40 || marsh) && slopeJ(jx, jz) < 0.4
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
    if (Math.max(Math.abs(jx), Math.abs(jz)) > CORE) {
      pB *= (0.76 + 0.92 * fresh) * (1 - 0.7 * ss(22, 50, h));
    }
    const v = hashJ(jx * 0.11, jz * 0.13);
    if (r < pB) {
      // each spot is a tight clump: one main bush with 1 to 4 smaller ones touching it
      const bushAt = (bx, bz, sc, n) => { add('bush' + Math.floor(hashJ(bz * 0.9 + n, bx * 1.3) * 3), bx, heightJ(bx, bz) - bushSink(bx, bz, sc), bz, sc, sc * (0.85 + hashJ(bz, bx) * 0.3), null); count.bushes++; };
      const main = 1.3 + v * v * 1.5, extra = 1 + Math.floor(hashJ(jx * 2.1, jz * 3.3) * 4);
      bushAt(jx, jz, main, 0);
      for (let n = 1; n <= extra; n++) {
        const a = hashJ(jx + n * 7.1, jz - n * 3.7) * 6.283, far = main * (1.0 + hashJ(jz + n, jx - n) * 0.9);
        const bx = jx + Math.cos(a) * far, bz = jz + Math.sin(a) * far;
        if (Math.max(Math.abs(bx), Math.abs(bz)) > CORE && clear(bx, bz)) continue;
        if (heightJ(bx, bz) > 1.3 && slopeJ(bx, bz) < 0.42) bushAt(bx, bz, main * (0.45 + hashJ(bx, bz) * 0.4), n);
      }
    }
  }
  // Acacias: a few big lone trees far apart, now and then with one smaller tree beside them.
  const SITE = 64;
  const acaciaAt = (x, z, sc, kind = 'acacia') => {
    const o = landJ(x, z), h = heightJ(x, z);
    if (h < 2.2 || o.d < 70 || slopeJ(x, z) > 0.3 || clear(x, z, o)) return false;
    add(kind, x, h - 0.25, z, sc, sc * (0.92 + hashJ(z, x) * 0.16), null); count.trees++;
    return true;
  };
  // Owner (2026-12-09 evening): trees stood in a row, all one size. Now they come as stands:
  // wide empty stretches, then either one giant on its own or a loose family (one big tree, 1 to 4 clearly smaller).
  const SITE_EDGE = 480 + SITE * Math.round((HALF - 512) / SITE);   // same phase as before (-480 + 64 k), out to the new edge
  for (let z = -SITE_EDGE; z <= SITE_EDGE; z += SITE) for (let x = -SITE_EDGE; x <= SITE_EDGE; x += SITE) {
    const jx = x + (hashJ(x * 0.41, z * 0.67) - 0.5) * SITE * 0.95, jz = z + (hashJ(z * 0.59, x * 0.23 + 3) - 0.5) * SITE * 0.95;
    const outer = Math.max(Math.abs(jx), Math.abs(jz)) > CORE;
    const grove = outer ? landJ(jx, jz).fresh : 0;
    if (noiseJ(jx / 170 + 9.3, jz / 170 - 4.1) < 0.45 - grove * 0.35) continue;      // big open country with no trees at all
    // The new land (outside the old 1 km square) is open country: far fewer stands, and mostly one tree on its own
    // (owner 2026-12-10: "this is toooo dense"). The old square keeps its trees where they were.
    const newLand = Math.max(Math.abs(jx), Math.abs(jz)) > 512;
    const density = outer ? 0.19 + 0.63 * grove - 0.12 * ss(30, 48, heightJ(jx, jz)) : newLand ? 0.2 : 0.5;
    if (hashJ(jx * 1.31, jz * 0.77) > density) continue;
    const pick = hashJ(jx * 0.9, jz * 1.7), v = hashJ(jx * 0.11, jz * 0.13);
    if (newLand && pick < 0.6 && grove < 0.36) { acaciaAt(jx, jz, 1.85 + v * 0.85); continue; }   // lone tree
    if (pick < 0.3) { acaciaAt(jx, jz, 2.25 + v * 0.60); continue; }      // lone giant
    if (!acaciaAt(jx, jz, 1.65 + v * 0.55)) continue;
    const kids = 1 + Math.floor(hashJ(jz * 0.47, jx * 0.83) * (newLand ? 2 : 4)), lean = hashJ(jz * 0.3, jx * 0.7) * 6.283;
    for (let n = 1; n <= kids; n++) {
      // spread along one loose direction so a family reads as a drift, not a ring
      const a = lean + (hashJ(jx + n * 5.3, jz - n * 2.9) - 0.5) * 2.4 + (n % 2 ? 0 : Math.PI);
      const far = 8 + hashJ(jz + n * 1.7, jx - n * 4.1) * 30, s = hashJ(jx * 1.9 + n, jz * 0.6 - n);
      const bx = jx + Math.cos(a) * far, bz = jz + Math.sin(a) * far;
      if (outer && Math.max(Math.abs(bx), Math.abs(bz)) <= CORE) continue;
      // Marulas take a share of the smaller companions. Landmark, waterhole
      // and skyline acacias stay flat-topped and keep their original sites.
      acaciaAt(bx, bz, 0.55 + s * s * 1.1, hashJ(bx + 19, bz - 31) < .48 ? 'marula' : 'acacia');
    }
  }
  // far acacias beyond the square, so the land does not go bare at its edge
  const horizon = HALF + 126;
  for (let z = -horizon; z < horizon; z += 24) for (let x = -horizon; x < horizon; x += 24) {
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
  // Owner 2026-12-15: "reduce number of rocks on ground, substantially, as they make you crash hard". share = how many of a
  // scatter stay (1 = all). A dropped rock still uses its random numbers, so the ones that stay are exactly where they were.
  let share = 1, group = null;
  const rock = (x, z, size, sink = 0.3) => {
    const site = landJ(x, z);
    // Only the original road and Safari track can skip random draws. Filter
    // both new branches after consuming the three rolls below.
    const oldRoad = Math.max(Math.abs(x), Math.abs(z)) <= CORE ? STAGE.trackAt(x, z).dist : Infinity;
    if (oldRoad < HW + 2.2 + size || site.slat < 2.6 + size) return;
    const g = 0.82 + rnd() * 0.3;
    const kind = 'rock' + Math.floor(rnd() * 3), aspect = 0.7 + rnd() * 0.5;
    if (share < 1 && (group ?? hashJ(x * 0.731, z * 1.137)) > share) return;
    // Keep the shoulders clear. Do this after the three rolls above so
    // thinning one area never adds new stones elsewhere on the route.
    if (site.lat < HW + 7 || site.slat < 7) return;
    const radius = Math.min(size * 0.52, 0.78 + 0.22 * hashJ(x, z));
    const tall = radius * aspect * 0.80;
    add(kind, x, heightJ(x, z) - radius * sink, z, radius, tall, [g * 1.12, g * 0.95, g * 0.8], 0.32); count.rocks++;
  };
  // Fallen stones at the foot of the high cliffs.
  for (const [x, z, size] of [[-430, -323, 3.1], [-412, -321, 2.45], [-437, -341, 2.8], [-381, -307, 2.2], [-455, -376, 1.9]]) {
    rock(x, z, size, 0.24);
  }
  share = 0.46;
  for (let i = 0; i < 2600; i++) {
    const x = -508 + rnd() * 420, z = -480 + rnd() * 270, o = landJ(x, z), rk = o.rock, h = heightJ(x, z);
    if (rk > 0.12 && h > -1.3 && h < 3.2 && rnd() < 0.55) rock(x, z, 0.5 + rnd() * rnd() * 2.6);
  }
  share = 0.12;
  for (let i = 0; i < 16; i++) { const a = rnd() * 6.283, r = rnd() * 17; rock(HILL[0] + Math.cos(a) * r, HILL[1] + Math.sin(a) * r, 1.0 + rnd() * 2.4, 0.35); }
  for (let i = 0; i < 500; i++) {
    const x = -330 + rnd() * 160, z = 395 + rnd() * 95, h = heightJ(x, z);
    if (h > -0.9 && h < 1.7 && rnd() < 0.3 + 0.5 * ss(0.45, 0.7, noiseJ(x / 18, z / 18))) rock(x, z, 0.4 + rnd() * rnd() * 2.2);
  }
  share = 0.04;
  for (let i = 0; i < 90; i++) {
    const x = -480 + rnd() * 960, z = -480 + rnd() * 960, o = landJ(x, z), d = o.d;
    if (d > 130 && heightJ(x, z) > 3) rock(x, z, 0.3 + rnd() * 0.8, 0.4);
  }

  // Leave open driving lines across the granite dome.
  share = 0.32;
  for (let i = 0; i < 140; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 48, x = KOPJE[0] + Math.cos(a) * r, z = KOPJE[1] + Math.sin(a) * r;
    rock(x, z, (1.2 + rnd() * rnd() * 3.6) * (1.2 - r / 80), 0.32);
  }

  // Boulder groups on the grass and along the shore: one big stone with a few smaller ones against it.
  const boulders = (x, z, big) => {
    group = hashJ(x * 0.731, z * 1.137);   // a group stays or goes as a whole
    rock(x, z, big, 0.3);
    for (let n = 1 + Math.floor(rnd() * 4); n > 0; n--) {
      const a = rnd() * 6.283, far = big * (0.7 + rnd() * 0.9);
      rock(x + Math.cos(a) * far, z + Math.sin(a) * far, big * (0.3 + rnd() * 0.4), 0.3);
    }
    group = null;
  };
  share = 0.045;
  for (let i = 0; i < 900; i++) {
    const x = -490 + rnd() * 980, z = -490 + rnd() * 980, o = landJ(x, z), d = o.d, h = heightJ(x, z), pick = rnd(), big = 1.7 + rnd() * rnd() * 3.0;
    if (clear(x, z) || slopeJ(x, z) > 0.5) continue;
    const shore = h > -0.4 && h < 1.6 && d < 40, land = d > 60 && h > 2.5;
    if ((shore && pick < 0.1) || (land && pick < 0.18)) boulders(x, z, shore ? big * 0.8 : big);
  }
  // The new land (outside the old +-490 square): the same kinds of rocks at the same density. A fresh random
  // sequence is used so every rock placed above stays exactly where it was.
  rs0 = 9001;
  const NEW_EDGE = CORE - 30, NEW_AREA = (2 * NEW_EDGE) ** 2 - 980 ** 2;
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

  // A separate scatter preserves the previous boulders. Loose scree collects
  // below the outcrops, leaving the river floor and salt flat open for driving.
  rs0 = 61703;
  const edge = HALF - 15; share = 0.028;
  for (let i = 0; i < Math.round(4 * edge * edge / 1050); i++) {
    const x = (2 * rnd() - 1) * edge, z = (2 * rnd() - 1) * edge;
    if (Math.max(Math.abs(x), Math.abs(z)) < CORE + 10) continue;
    const o = landJ(x, z), h = heightJ(x, z), slope = slopeJ(x, z);
    if (h < -0.4 || o.pan > 0.02 || o.wadi > 0.23 || slope > 0.63 || o.fresh > 0.6) continue;
    const scree = Math.max(o.rock, ss(0.14, 0.44, slope)), shore = h < 2;
    if (rnd() > (shore ? 0.11 : 0.064 + 0.52 * scree)) continue;
    const size = (shore ? 1.1 : 1.4) + 2.9 * rnd() ** 2 + 2.5 * scree;
    boulders(x, z, size);
  }

  share = 0.52;
  // Fallen stones break up the feet of the exposed sandstone spurs.
  for (const [x, z, size] of [[647, -1251, 2.8], [670, -1260, 2.2], [643, -1273, 3.1],
    [634, -1296, 4.5], [603, -1271, 3.5], [678, -1324, 2.9], [948, -1545, 3.3]]) {
    boulders(x, z, size);
  }

  // One instanced draw per kind and detail level for the whole map (owner 2026-12-09: fewer draw calls,
  // for older phones). Whenever the camera moves, each plant and rock is sorted by its own distance into a
  // detail level, and those outside the view are left out.
  const groups = [];
  const BLEND_CAP = 24, BLEND_MS = 450;
  let blendMaterial = null;
  const blendMaterialFor = (source) => {
    if (blendMaterial) return blendMaterial;
    blendMaterial = source.clone();
    blendMaterial.transparent = true;
    blendMaterial.opacityNode = attribute('blendIn', 'float');
    // Pulled 1.5 m along the line to the eye: the same place on the screen, always in front of the old model.
    const away = positionLocal.sub(cameraPosition), nearer = float(1).sub(float(1.5).div(away.length().max(6)));
    blendMaterial.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(cameraPosition.add(away.mul(nearer)), 1));
    return blendMaterial;
  };
  const contact = createBushContact(scene, sunDir, count.bushes);
  const phone = matchMedia('(pointer: coarse)').matches;
  for (const [kind, list] of byKind) {
    const k = kinds[kind], n = list.length;
    const detailedCrown = !!trees[kind];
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
    // Second set for trees changing detail: the new model fades in over the old one (owner 2026-12-15: "trees have
    // visual glitch, like flashes": the painted light bands moved in one frame when the model was swapped).
    const blends = !detailedCrown ? null : [k.near, k.mid, k.far, k.horizon].map((parts) => {
      const matrices = new THREE.InstancedBufferAttribute(new Float32Array(BLEND_CAP * 16), 16).setUsage(THREE.DynamicDrawUsage);
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(BLEND_CAP), 1).setUsage(THREE.DynamicDrawUsage);
      const geometry = parts[0].geometry.clone().setAttribute('blendIn', fade);
      const mesh = new THREE.InstancedMesh(geometry, blendMaterialFor(parts[0].material), BLEND_CAP);
      mesh.name = kind + '-blend'; mesh.instanceMatrix = matrices; mesh.frustumCulled = false;
      mesh.count = 1; mesh.visible = true;   // one empty copy at the start, so the first real fade does not wait for its shader
      scene.add(mesh);
      return { matrices, fade, mesh, used: 0 };
    });
    const available = levels.flatMap((lv, i) => lv ? [i] : []);
    const ranges = kind === 'baobab' ? [115, 205, 330] : kind === 'palm' ? [46, 88, 160] : [84, 150, 250];
    if (phone) for (let i = 0; i < ranges.length; i++) ranges[i] *= 0.8;
    groups.push({ list, levels, blends, available, tree: !!k.horizon, rock: !!k.rock,
      bush: kind.startsWith('bush'), fullDetail: kind.startsWith('bush') ? 62 : NEAR, reach, mid, ranges, detailedCrown });
  }
  // The shadow map (main.js) is only redrawn when the camera has moved a few metres, so it must already hold
  // what stands just outside the view: inside this box round the camera everything stays in the lists, in its
  // lightest copy while it is off screen.
  const SHADOW_BOX = 150;
  const viewM = new THREE.Matrix4(), lastView = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const bounds = new THREE.Sphere(), forward = new THREE.Vector3();
  const cuts = phone ? [0.21, 0.095, 0.039] : [0.18, 0.077, 0.03];
  const crownCuts = phone ? [0.13, 0.08, 0.039] : [0.105, 0.065, 0.03];
  let lastOn = null, lastShadows = null, blending = false, warmed = false;
  return {
    ...count, solids,
    refreshLight() { lastShadows = null; },
    update(camera, on, shadows) {
      camera.updateMatrixWorld();
      viewM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (on === lastOn && shadows === lastShadows && !blending && viewM.equals(lastView)) return;
      const now = performance.now();
      blending = false;
      lastOn = on; lastShadows = shadows; lastView.copy(viewM);
      contact.clear();
      frustum.setFromProjectionMatrix(viewM, camera.coordinateSystem);
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      camera.getWorldDirection(forward);
      const tanHalfFov = Math.tan(camera.fov * Math.PI / 360);
      for (const g of groups) {
        for (const lv of g.levels) if (lv) lv.used = 0;
        if (g.blends) for (const bl of g.blends) bl.used = 0;
        if (on || g.rock) for (const it of g.list) {
          const dx = it.x - cx, dy = it.y - cy, dz = it.z - cz, r = g.reach * it.s;
          // Bushes thin out one by one with distance (owner 2026-12-15: too many triangles). Each sinks away over its last 40 m.
          let grown = 1;
          if (g.bush) {
            it.far ??= 190 + 230 * hashJ(it.x * 1.7 + 4, it.z * 2.3 - 9);
            grown = Math.min(1, (it.far - Math.hypot(dx, dz)) / 40);
            if (grown <= 0.02) continue;
          }
          if (!g.tree && dx * dx + dz * dz > FAR_SMALL * FAR_SMALL) continue;
          if (g.tree && dx * forward.x + dy * forward.y + dz * forward.z > scene.fog.far + r * 2) {
            it.shown = null;
            continue;
          }
          bounds.center.set(it.x, it.y + g.mid * it.s, it.z);
          bounds.radius = r;
          const seen = frustum.intersectsSphere(bounds);
          let level;
          if (!seen) it.shown = null;
          if (seen) {
            const d2 = dx * dx + dy * dy + dz * dz;
            if (shadows && g.bush && d2 < 70 * 70) contact.add(it);
            if (it.farOnly) level = 3;
            else if (g.tree) {
              // Screen size accounts for a young palm and a large baobab at the same distance.
              const distance = Math.sqrt(d2);
              const size = r / (Math.max(1, distance) * tanHalfFov);
              // Keep one solid crown through the close approach. A buffer stops
              // repeated switches when the camera rocks around a cutoff.
              const thresholds = g.detailedCrown ? crownCuts : cuts;
              level = g.available[0];
              for (let i = 1; i < g.available.length; i++) {
                const margin = it.lod == null ? 1 : it.lod <= level ? 0.88 : 1.12;
                if (size >= thresholds[level] * margin && distance <= g.ranges[level] / margin) break;
                level = g.available[i];
              }
              it.lod = level;
              if (g.blends) {
                if (it.shown == null) { it.shown = level; it.next = null; }   // just came into view: no fade needed
                else if (it.next == null && level !== it.shown) { it.next = level; it.nextAt = now; }
                if (it.next != null) {
                  const t = (now - it.nextAt) / BLEND_MS, bl = g.blends[it.next];
                  if (t >= 1 || bl.used >= BLEND_CAP) { it.shown = it.next; it.next = null; }
                  else {
                    bl.matrices.array.set(it.m.elements, bl.used * 16);
                    bl.fade.array[bl.used++] = t * t * (3 - 2 * t);
                    blending = true;
                  }
                }
                level = it.shown;
              }
            } else if (d2 > FAR_SMALL * FAR_SMALL) continue;   // bushes and rocks are specks this far away: skipped, so the 2 km map costs no extra triangles
            else level = d2 < g.fullDetail * g.fullDetail ? 0 : g.available.at(-1);
          } else if (Math.abs(dx) < SHADOW_BOX && Math.abs(dz) < SHADOW_BOX) {
            level = it.farOnly ? 3 : g.levels[2] ? 2 : g.available.at(-1);
          }
          else continue;
          const lv = g.levels[level];
          lv.matrices.array.set(it.m.elements, lv.used * 16);
          if (grown < 1) for (let i = 0; i < 12; i++) lv.matrices.array[lv.used * 16 + i] *= grown;
          if (lv.colours) lv.colours.array.set(it.tint, lv.used * 3);
          lv.used++;
        }
        for (const lv of g.levels) if (lv) {
          for (const mesh of lv.meshes) { mesh.count = lv.used; mesh.visible = lv.used > 0; }
          if (lv.used) { lv.matrices.needsUpdate = true; if (lv.colours) lv.colours.needsUpdate = true; }
        }
        if (g.blends && warmed) for (const bl of g.blends) {
          bl.mesh.count = bl.used; bl.mesh.visible = bl.used > 0;
          if (bl.used) { bl.matrices.needsUpdate = true; bl.fade.needsUpdate = true; }
        }
      }
      contact.finish();
      warmed = true;
    },
  };
}
