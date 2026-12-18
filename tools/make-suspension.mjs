// node tools/make-suspension.mjs <path to rigged_suspension.glb>
// Rigged Suspension by kainar1k, CC BY 4.0. See docs/suspension.md.
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { MeshoptSimplifier as opt } from 'three/addons/libs/meshopt_simplifier.module.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const input = fs.readFileSync(process.argv[2]);
const { scene, asset } = await new GLTFLoader().parseAsync(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength), '');
scene.updateMatrixWorld();
await opt.ready;
// Use the source's two wishbones, hub, spring, upper and lower damper.
// The donor's rim and tyre would duplicate the rotating wheel on the car.
const selected = [
  ['Object_6', 260, 'arm'], ['Object_31', 260, 'arm'], ['Object_12', 300, 'hub'],
  ['Object_9', 160, 'top'], ['Object_29', 160, 'bottom'], ['Object_27', 790, 'coil']
];
const positions = [], colors = [], travel = [], strut = [], triangles = [];
const clamp = x => Math.max(0, Math.min(1, x));
for (const [name, budget, part] of selected) {
  const mesh = scene.getObjectByName(name);
  const raw = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  for (const key of Object.keys(raw.attributes)) if (key !== 'position') raw.deleteAttribute(key);
  const geo = mergeVertices(raw, 0.0001);
  const p = geo.attributes.position;
  const [indices] = opt.simplify(geo.index.array, p.array, 3, budget * 3, 0.03);
  const color = new THREE.Color(part === 'coil' ? 0xff8612 : part === 'arm' ? 0x989fa9 : part === 'hub' ? 0x525965 : 0xb3b9c3);
  const remap = new Map();
  for (const idx of indices) {
    if (!remap.has(idx)) {
      const x = p.getX(idx), y = p.getY(idx), z = p.getZ(idx);
      remap.set(idx, positions.length / 3);
      // Local origin at wheel centre. The inboard arm ends stay attached
      // to the chassis while the hub follows suspension travel.
      // Centre the supplied coil and both damper halves on their shared
      // axis. The shock seats above the tyre on the host's upright.
      const shock = part === 'coil' || part === 'bottom' || part === 'top';
      strut.push(+shock);
      if (shock) {
        const radial = x - (0.79 - 0.24 * y);
        positions.push(radial, y, z);
      } else positions.push(x - 2.245, y - 0.476, z);
      // Darken the far half of the helix inside the wheel well.
      const shade = part === 'coil' ? 0.26 + 0.74 * clamp((x - 0.79 + 0.24 * y + 0.12) / 0.24) : 1;
      colors.push(color.r * shade, color.g * shade, color.b * shade);
      const weight = part === 'arm' ? clamp((x + 0.21) / 1.29) : part === 'hub' ? 1 :
        part === 'top' ? 0 : part === 'bottom' ? clamp((1.15 - y) / 0.65) * 0.94 : clamp((1.77 - y) / 1.39) * 0.94;
      travel.push(weight);
    }
    triangles.push(remap.get(idx));
  }
}
const geo = new THREE.BufferGeometry();
geo.setIndex(triangles);
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
geo.setAttribute('travel', new THREE.Float32BufferAttribute(travel, 1));
geo.setAttribute('strut', new THREE.Float32BufferAttribute(strut, 1));
const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true }));
mesh.name = 'Suspension';
mesh.userData.credit = { ...asset.extras, changes: 'Extracted, simplified, recoloured and weighted for suspension travel.' };
// GLTFExporter uses the browser FileReader interface to assemble a GLB.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend(); }
};
const result = await new GLTFExporter().parseAsync(mesh, { binary: true });
fs.writeFileSync('public/models/jump-suspension.glb', Buffer.from(result));
console.log(positions.length / 3, 'vertices,', triangles.length / 3, 'triangles,', result.byteLength, 'bytes');
