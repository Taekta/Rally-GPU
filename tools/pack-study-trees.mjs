// Bake from the owner's Safari Trees study. The game ships the results and
// needs neither the editor, a browser automation library nor a second server.
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, Group } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const folder = resolve(process.argv[2]);
const target = join(root, 'public/models/study-trees');
const metadata = JSON.parse(await readFile(join(folder, 'trees/limits.json'), 'utf8'));
const atlasSlots = { acacia: [0, 0], african: [1, 0], marula: [0, 1] };
const names = ['near', 'mid', 'far', 'horizon'];
const trees = new Group();
const material = new MeshBasicMaterial();
await MeshoptSimplifier.ready;

// Fetch the actual masks from the same study code used by compare.html.
// Rows here run from the bottom, matching Three's default texture flip.
async function makeAtlas() {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(process.argv[3] || 'http://localhost:5387/', { waitUntil: 'domcontentloaded' });
    const image = await page.evaluate(async ({ atlasSlots, metadata }) => {
      const { fetchStudy } = await import('/study-models.js');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 2048;
      const context = canvas.getContext('2d');
      context.fillStyle = 'white';
      context.fillRect(1024, 0, 1024, 1024); // opaque sample for bark and sculpted fronds
      for (const [id, [x, y]] of Object.entries(atlasSlots)) {
        const tree = await fetchStudy({ id, ...metadata[id][5000] });
        context.drawImage(tree.meshes[2].material.map.image, x * 1024, (1 - y) * 1024);
        tree.dispose();
      }
      return canvas.toDataURL('image/png').split(',')[1];
    }, { atlasSlots, metadata });
    return Buffer.from(image, 'base64');
  } finally { await browser.close(); }
}

function readPart(bytes, source) {
  const get = ([offset, length, type]) => new globalThis[type](bytes.buffer, bytes.byteOffset + offset, length);
  return Object.fromEntries(['position', 'normal', 'color', 'uv', 'index'].map(name => [name, get(source[name])]));
}

// Keep the study's original vertex colours and bend directions. Only wood
// goes through meshopt. A cluster or frond must stay whole to keep its edges.
function pack(id, wood, leaves, lod, height) {
  const palm = id === 'palm', slot = atlasSlots[id];
  const pos = [], normals = [], colors = [], texcoords = [], surface = [], indices = [];
  let top = 0;
  for (const part of [wood, leaves]) for (let i = 1; i < part.position.length; i += 3) top = Math.max(top, part.position[i]);
  const scale = height / top;
  const add = (part, i, kind, origin, expand = 1) => {
    for (let k = 0; k < 3; k++) {
      const v = part.position[i * 3 + k];
      const q = expand === 1 ? v : v + (v - part.position[origin * 3 + k]) * (expand - 1);
      pos.push(q * scale);
      normals.push(part.normal[i * 3 + k]);
      colors.push(Math.max(0, Math.min(255, Math.round(part.color[i * 3 + k] * 255))));
    }
    if (kind === 3) texcoords.push((part.uv[i * 2] + slot[0]) / 2, (part.uv[i * 2 + 1] + slot[1]) / 2);
    else texcoords.push(.75, .75);
    surface.push(kind);
    return surface.length - 1;
  };
  const bark = palm ? 2 : id === 'african' ? 1 : 0;
  const budget = [0, palm ? 490 : 1120, palm ? 205 : 405, palm ? 65 : 115][lod];
  const woodFaces = lod === 0 ? wood.index : MeshoptSimplifier.simplify(
    new Uint32Array(wood.index), wood.position, 3, 3 * budget, 1, ['Prune', 'Permissive']
  )[0];
  const remap = new Map();
  for (const i of woodFaces) {
    if (!remap.has(i)) remap.set(i, add(wood, i, bark));
    indices.push(remap.get(i));
  }
  const woodCount = indices.length / 3;
  const quad = (a, b, c, d) => indices.push(a, b, d, b, c, d);
  if (lod === 0) {
    const offset = surface.length;
    for (let i = 0; i < leaves.position.length / 3; i++) add(leaves, i, palm ? 4 + (i % 4) / 3 : 3);
    for (const i of leaves.index) indices.push(offset + i);
  } else if (palm) {
    // The C fronds have two folded strips each. Preserve both sides of
    // every frond, sampling fewer rows along the original curved spine.
    const strips = 42;
    const rows = leaves.position.length / (3 * 4 * strips) - 1;
    assert.equal(rows, 14);
    const spans = [0, 7, 4, 2][lod];
    const cols = lod === 1 ? [0, 2, 3] : [0, 3];
    for (let s = 0; s < strips; s++) {
      for (let j = 0; j <= spans; j++) {
        const row = s * (rows + 1) + Math.round(j * rows / spans);
        for (const k of cols) {
          const v = add(leaves, row * 4 + k, 4 + k / 3);
          if (j && k) quad(v - cols.length - 1, v - cols.length, v, v - 1);
        }
      }
    }
  } else {
    // B consists of 3 by 3 bent sprays. Keep the same UV quadrant and a
    // connected base. At distance, thin entire sprays evenly across the crown.
    const count = leaves.position.length / 27;
    assert.equal(count * 8, leaves.index.length / 3);
    const kept = Math.round(count * [1, 1, .54, .19][lod]);
    for (let j = 0; j < kept; j++) {
      const begin = Math.floor((j + .5) * count / kept) * 9;
      const corners = lod === 1 ? [0, 1, 2, 6, 7, 8] : [0, 2, 6, 8];
      const start = surface.length;
      for (const k of corners) add(leaves, begin + k, 3, begin + 1, [1, 1.025, 1.19, 1.48][lod]);
      const width = corners.length / 2;
      for (let k = start; k < start + width - 1; k++) quad(k, k + 1, k + width + 1, k + width);
    }
  }
  assert.ok(pos.every(Number.isFinite) && normals.every(Number.isFinite) && surface.length < 65536);
  assert.ok(indices.length % 3 === 0 && indices.every(i => i >= 0 && i < surface.length));
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Uint8Array(colors), 3, true));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(texcoords), 2));
  geometry.setAttribute('_surface', new BufferAttribute(new Float32Array(surface), 1));
  const mesh = new Mesh(geometry, material);
  mesh.name = (id === 'african' ? 'baobab' : id) + '-' + names[lod];
  trees.add(mesh);
  return { triangles: indices.length / 3, wood: woodCount };
}

for (const [id, height] of Object.entries({ acacia: 6.2, african: 18.5, marula: 6.2, palm: 11.8 })) {
  const record = metadata[id][5000];
  const buffer = gunzipSync(await readFile(join(folder, 'trees', record.tag + '.gz')));
  const wood = readPart(buffer, record.data[0]);
  const style = id === 'palm' ? 3 : 2;
  const crown = readPart(buffer, record.data[style]);
  const levels = names.map((name, i) => pack(id, wood, crown, i, height));
  assert.equal(levels[0].triangles, record.tris[style - 1]);
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i].triangles < levels[i - 1].triangles);
  console.log(id, levels.map(l => l.triangles + ' (' + l.wood + ' wood)').join(' / '));
}

// GLTFExporter accepts a FileReader on the binary-only path in Node.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};
const binary = await new GLTFExporter().parseAsync(trees, { binary: true });
const png = await makeAtlas();
await mkdir(target, { recursive: true });
await writeFile(join(target, 'trees.glb'), new Uint8Array(binary));
await writeFile(join(target, 'sprays.png'), png);
await copyFile(join(folder, 'credits/TreeGen.txt'), join(target, 'TreeGen.txt'));
console.log('GLB', binary.byteLength, 'bytes, atlas', png.length);
