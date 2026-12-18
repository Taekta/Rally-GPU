// ProcThreeTree study meshes, prepacked by tools/pack-study-trees.mjs.
// Bark, leaf clusters and solid palm fronds share an instanced draw and one
// material so the world's detail cross-fades also keep the leaf cutouts.
import * as THREE from 'three/webgpu';
import { Fn, If, attribute, dot, float, fwidth, max, mix, normalWorldGeometry, positionLocal,
  positionWorld, sin, smoothstep, texture, time, uniform, uv, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { barkGrain, loadBark } from './bark.js';
import { plantLight } from './look.js';
import { sunTint } from './coast.js';

function studyMaterial(sun, atlas, willow, bluegum, palm) {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const light = uniform(sun);
  const surface = attribute('_surface', 'float');
  const ink = texture(atlas, uv());
  // The opaque quadrant covers wood and C fronds. Test the mask separately
  // from opacity, which the existing tree transition animates per instance.
  material.maskNode = ink.a.greaterThan(0.29);
  material.maskShadowNode = material.maskNode;
  material.shadowSide = THREE.DoubleSide;
  material.positionNode = Fn(() => {
    const p = positionLocal;
    // Only palm tips sway. Their centre rib stays on the original stem.
    const tip = max(surface.sub(4), 0);
    const phase = time.mul(1.6).add(p.x.mul(.27)).add(p.z.mul(.2));
    return p.add(vec3(sin(phase), sin(phase.add(1.1)).mul(.4), sin(phase.add(2))).mul(tip.mul(tip).mul(.10)));
  })();
  material.colorNode = Fn(() => {
    const base = attribute('color', 'vec3').toVar();
    const n = normalWorldGeometry;
    const raw = dot(n, light);
    // A spray is lit from its upper face even when seen from the road below.
    const lit = surface.greaterThan(2.5).select(n.y.lessThan(0).select(raw.negate(), raw), raw);
    const edge = max(fwidth(lit).mul(.5), .038);
    const layer = (level) => smoothstep(float(level).sub(edge), float(level).add(edge), lit);
    const sunSide = layer(.055), highlight = layer(.66);
    const colour = base.toVar();
    If(surface.lessThan(2.5), () => {
      If(surface.lessThan(.5), () => {
        base.mulAssign(barkGrain(willow, 2.35, .48));
      }).ElseIf(surface.lessThan(1.5), () => {
        base.mulAssign(barkGrain(bluegum, vec3(2.95, 5.6, 2.95), .52));
      }).Else(() => {
        base.mulAssign(barkGrain(palm, vec3(1.6, 3.2, 1.6), .58));
      });
      colour.assign(base.mul(mix(vec3(.42, .33, .34), vec3(1.15, 1.11, 1.06), smoothstep(-.28, .58, lit))));
    }).Else(() => {
      // B uses the same painted leaf masks as the sandbox. The folded
      // silhouettes and colour bands of C are already in the palm mesh.
      const art = surface.lessThan(3.5).select(ink.rgb.mul(.63).add(.54), vec3(1));
      const tone = mix(vec3(.44, .62, .62), vec3(1.12, 1.09, .93), sunSide);
      const glint = vec3(.052, .052, .007).mul(highlight);
      colour.assign(base.mul(art).mul(tone.add(highlight.mul(.18))).add(glint));
    });
    return plantLight(colour, lit).mul(sunTint(positionWorld.xz));
  })();
  return material;
}

export async function loadStudyTrees(sun) {
  const url = import.meta.env.BASE_URL + 'models/study-trees/';
  const [{ scene }, atlas, willow, bluegum, palm] = await Promise.all([
    new GLTFLoader().loadAsync(url + 'trees.glb'),
    new THREE.TextureLoader().loadAsync(url + 'sprays.png'),
    loadBark('willow', '#887a6c'), loadBark('bluegum', '#5c4f42'), loadBark('palm', '#9f9385'),
  ]);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  const material = studyMaterial(sun, atlas, willow, bluegum, palm);
  const trees = {};
  for (const kind of ['acacia', 'baobab', 'marula', 'palm']) {
    const levels = {};
    for (const name of ['near', 'mid', 'far', 'horizon']) {
      const mesh = scene.getObjectByName(kind + '-' + name);
      if (!mesh?.geometry?.hasAttribute('_surface')) throw new Error('Missing study tree ' + kind + '/' + name);
      levels[name] = [{ name, geometry: mesh.geometry, material, castShadow: name !== 'horizon' }];
    }
    trees[kind] = levels;
  }
  return trees;
}
