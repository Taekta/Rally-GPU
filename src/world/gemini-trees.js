import * as THREE from 'three/webgpu';
import { Fn, attribute, dot, float, fwidth, max, mix, normalWorldGeometry, positionWorld, smoothstep, step, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { sunTint } from './coast.js';

// Toon proof trees (work/acacia-toon-proof): crown + trunk meshes in three detail levels.
const TOON = './models/toon/';
const LEVELS = ['light', 'lod1', 'lod2'];
// Toon colours from the tree chooser (sRGB #99b454 leaves, #ac6c43 acacia bark, #928375 baobab bark),
// stored linear. Leaves are told from bark by green above red.
const hexLinear = (hex) => new THREE.Color(hex).toArray();
const COLOURS = {
  Acacia: { leaf: hexLinear('#99b454'), bark: hexLinear('#ac6c43') },
  Baobab: { leaf: hexLinear('#99b454'), bark: hexLinear('#928375') },
};

// Same shadow tone as the palm (skate-plants.js palmShade): colour pushed toward blue, a little more saturated.
const toonShade = (c) => {
  const shaded = c.mul(vec3(...new THREE.Color('#9ba8d8').toArray()));
  return max(vec3(0), mix(vec3(dot(shaded, vec3(0.2126, 0.7152, 0.0722))), shaded, 1.15));
};

export async function loadGeminiTrees(sun) {
  const loader = new GLTFLoader();
  // Toon shading like the palm: flat colour in sun, one hard-edged shadow tone, and on the
  // leaves a third, lighter band where they face the sun most.
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = Fn(() => {
    const base = attribute('color', 'vec3');
    const leaves = step(0.008, base.g.sub(base.r));
    const lit = dot(normalWorldGeometry, vec3(...sun.toArray()));
    const edge = max(fwidth(lit).mul(0.5), 0.004);
    const sunSide = smoothstep(float(0.18).sub(edge), float(0.18).add(edge), lit);
    const topLit = smoothstep(float(0.66).sub(edge), float(0.66).add(edge), lit).mul(leaves);
    const highlight = base.mul(vec3(1.22, 1.14, 0.92)).add(vec3(0.03, 0.03, 0.0));
    const toon = mix(mix(toonShade(base), base, sunSide), highlight, topLit);
    return toon.mul(sunTint(positionWorld.xz));
  })();

  // One geometry per level: crown and trunk merged, each painted with its base colour.
  function merged(model, species) {
    model.scene.updateMatrixWorld(true);
    const parts = [];
    for (const [suffix, key] of [['_Crown', 'leaf'], ['_Trunk', 'bark']]) {
      const mesh = model.scene.getObjectByName(species + suffix);
      if (!mesh?.isMesh) throw new Error(`Tree model is missing ${species}${suffix}`);
      const src = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      let g = new THREE.BufferGeometry();
      g.setIndex(src.index);
      g.setAttribute('position', src.getAttribute('position'));
      if (key === 'bark') {
        // Bark gets rounded shading: with flat faces the hard shadow tone broke up into dark shards on the trunk.
        g = mergeVertices(g, 1e-4);
        g.computeVertexNormals();
      } else g.setAttribute('normal', src.getAttribute('normal'));
      const n = g.getAttribute('position').count, rgb = COLOURS[species][key], c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(rgb, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      parts.push(g);
    }
    return mergeGeometries(parts);
  }
  async function loadVariant(file, species, height) {
    const models = await Promise.all(LEVELS.map(level => loader.loadAsync(`${TOON}${file}-${level}.glb`)));
    const [near, mid, far] = models.map(m => merged(m, species));
    near.computeBoundingBox();
    const floor = near.boundingBox.min.y;
    const scale = height / (near.boundingBox.max.y - floor);
    const parts = (geometry, name) => {
      geometry.translate(0, -floor, 0).scale(scale, scale, scale);
      return [{ name, geometry, material }];
    };
    return { near: parts(near, 'toon-light'), mid: parts(mid, 'toon-lod1'), far: parts(far, 'toon-lod2') };
  }
  const [acacia, acaciaB, acaciaC, baoA, baoB, baoC, baoD] = await Promise.all([
    loadVariant('acacia-lit', 'Acacia', 7.6), loadVariant('acacia-wind', 'Acacia', 7.6),
    loadVariant('acacia-fork', 'Acacia', 7.6),
    loadVariant('baobab-a', 'Baobab', 13), loadVariant('baobab-b', 'Baobab', 13),
    loadVariant('baobab-c', 'Baobab', 13), loadVariant('baobab-d', 'Baobab', 12),
  ]);
  return { acacia, acaciaB, acaciaC, baoA, baoB, baoC, baoD };
}
