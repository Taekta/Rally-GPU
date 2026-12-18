import * as THREE from 'three/webgpu';
import { Fn, If, abs, atan, attribute, dot, sin, float, fwidth, max, mix, normalWorldGeometry, positionGeometry, positionWorld, smoothstep, step, uniform, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { barkGrain, loadBark } from './bark.js';
import { plantLight } from './look.js';
import { C, sunTint } from './coast.js';

// Toon proof trees (work/acacia-toon-proof): crown + trunk meshes in three detail levels.
const TOON = './models/toon/';
const LEVELS = ['light', 'lod1', 'lod2'];
// Toon colours from the tree chooser (sRGB #99b454 leaves, #987858 acacia bark, #928375 baobab bark),
// stored linear. Leaves are told from bark by green above red.
const hexLinear = (hex) => new THREE.Color(hex).toArray();
const COLOURS = {
  Acacia: { leaf: hexLinear('#99b454'), bark: hexLinear('#987858') },
  Baobab: { leaf: hexLinear('#99b454'), bark: hexLinear('#928375') },
};

// Same shadow tone as the palm (skate-plants.js palmShade): colour pushed toward blue, a little more saturated.
const toonShade = (c) => {
  const shaded = c.mul(vec3(...new THREE.Color('#9ba8d8').toArray()));
  return max(vec3(0), mix(vec3(dot(shaded, vec3(0.2126, 0.7152, 0.0722))), shaded, 1.15));
};

// Baobab trunks (owner 2026-12-15: "baobabs meh, trunks"): rounded upright folds with narrow creases between them, running
// out into the roots. The same sum shapes the model (sculptTrunk) and paints the creases (the material below).
const FOLDS = 7.5;   // half the number of folds: 15 round the trunk
const foldAngle = (a, y, sin) => a * FOLDS + sin(y * 0.42 + a * 2) * 0.55 + sin(y * 0.23 - a * 3 + 1.3) * 0.5;
function sculptTrunk(geometry) {
  const p = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), bark = geometry.getAttribute('baobabBark');
  const crown = normal.array.slice();
  for (let i = 0; i < p.count; i++) {
    if (bark.getX(i) < 0.5) continue;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), radius = Math.hypot(x, z);
    if (radius < 0.05) continue;
    const round = Math.abs(Math.sin(foldAngle(Math.atan2(z, x), y, Math.sin)));
    const body = 1 - THREE.MathUtils.smoothstep(y, 5.2, 8.6), foot = Math.exp(-Math.max(0, y) / 1.15);
    const out = body * ((round - 0.62) * 0.5 + foot * (0.15 + round ** 2 * 1.05));
    const k = 1 + out / Math.max(radius, 1.5);
    p.setXYZ(i, x * k, y, z * k);
  }
  geometry.computeVertexNormals();
  for (let i = 0; i < p.count; i++) if (bark.getX(i) < 0.5) normal.setXYZ(i, crown[i * 3], crown[i * 3 + 1], crown[i * 3 + 2]);
}

function treeColour(sun, willow, bluegum) {
  // Toon shading like the palm: flat colour in sun, one hard-edged shadow tone, and on the
  // leaves a third, lighter band where they face the sun most.
  const lightVector = uniform(sun);
  return Fn(() => {
    const base = attribute('color', 'vec3').toVar();
    const leaves = step(0.008, base.g.sub(base.r));
    const lit = dot(normalWorldGeometry, lightVector);
    const edge = max(fwidth(lit).mul(0.5), 0.004);
    const sunSide = smoothstep(float(0.18).sub(edge), float(0.18).add(edge), lit).toVar();
    const isBaobabBark = attribute('baobabBark', 'float');
    const p = positionGeometry;
    If(leaves.lessThan(0.5), () => {
      If(isBaobabBark.greaterThan(0.5), () => {
        // Keep the sculpted form, with a little occlusion where the folds meet.
        const angle = atan(p.z, p.x), y = p.y;
        const turn = angle.mul(FOLDS).add(sin(y.mul(0.42).add(angle.mul(2))).mul(0.55)).add(sin(y.mul(0.23).sub(angle.mul(3)).add(1.3)).mul(0.5));
        const body = float(1).sub(smoothstep(5.2, 8.6, y));
        const round = abs(sin(turn));
        const seam = float(1).sub(smoothstep(0.0, 0.55, round)).mul(body);
        const roots = mix(0.63, 1.0, smoothstep(-0.2, 2.3, y));
        const hide = mix(base, C('#bf9773'), 0.70);
        const skin = barkGrain(bluegum, vec3(2.95, 5.6, 2.95), 0.47);
        const grain = barkGrain(willow, vec3(1.85, 3.4, 1.85), 0.41);
        const lobe = mix(1.0, mix(0.81, 1.08, round), body);
        base.assign(hide.mul(skin).mul(grain).mul(roots).mul(lobe).mul(seam.mul(-0.18).add(1)));
      }).Else(() => {
        const roots = mix(0.64, 1.0, smoothstep(0.0, 0.95, p.y));
        base.mulAssign(barkGrain(willow, 2.35, 0.87).mul(roots));
      });
      // Round the lit side too, so that the wood keeps its shape in full sun.
      base.mulAssign(mix(0.77, 1.09, smoothstep(-0.72, 0.93, lit)));
      sunSide.assign(smoothstep(-0.18, 0.55, lit));
    });
    const topLit = smoothstep(float(0.66).sub(edge), float(0.66).add(edge), lit).mul(leaves);
    const highlight = base.mul(vec3(1.22, 1.14, 0.92)).add(vec3(0.03, 0.03, 0.0));
    const shade = mix(toonShade(base), base.mul(vec3(0.78, 0.66, 0.54)), float(1).sub(leaves).mul(0.65));
    const toon = mix(mix(shade, base, sunSide), highlight, topLit);
    return plantLight(toon, lit).mul(sunTint(positionWorld.xz));
  })();
}

export async function loadGeminiTrees(sun) {
  const loader = new GLTFLoader();
  const material = new THREE.MeshBasicNodeMaterial();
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
      const bark = new Float32Array(n);
      if (species === 'Baobab' && key === 'bark') bark.fill(1);
      g.setAttribute('baobabBark', new THREE.BufferAttribute(bark, 1));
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
      if (species === 'Baobab') sculptTrunk(geometry);
      return [{ name, geometry, material }];
    };
    return { near: parts(near, 'toon-light'), mid: parts(mid, 'toon-lod1'), far: parts(far, 'toon-lod2') };
  }
  const [willow, bluegum, acacia, acaciaB, acaciaC, baoA, baoB, baoC, baoD] = await Promise.all([
    loadBark('willow', '#887a6c'), loadBark('bluegum', '#5c4f42'),
    loadVariant('acacia-lit', 'Acacia', 6.2), loadVariant('acacia-wind', 'Acacia', 6.2),
    loadVariant('acacia-fork', 'Acacia', 6.2),
    loadVariant('baobab-a', 'Baobab', 18.5), loadVariant('baobab-b', 'Baobab', 18.5),
    loadVariant('baobab-c', 'Baobab', 18.5), loadVariant('baobab-d', 'Baobab', 17.5),
  ]);
  material.colorNode = treeColour(sun, willow, bluegum);
  return { acacia, acaciaB, acaciaC, baoA, baoB, baoC, baoD };
}
