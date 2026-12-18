// Original BFCM Skate foliage, extracted for the owner's private test.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  Fn, abs, attribute, cameraPosition, cross, dFdx, dFdy, dot, float, fract,
  max, mix, normalWorldGeometry, normalize, positionLocal, positionWorld, sin,
  smoothstep, step, texture, time, uv, vec3, uniform,
} from 'three/tsl';
import { plantLight } from './look.js';
import { cloudShadowT } from './coast.js';

export const SKATE_ASSETS = import.meta.env.BASE_URL + 'models/skate/';

const cloudLight = () => mix(vec3(1), vec3(0.62, 0.62, 0.78), cloudShadowT(positionWorld.xz));

function hedgeMaterial(atlas, sun, puffs) {
  const m = new THREE.MeshBasicNodeMaterial();
  const tuft = attribute('_hedge', 'vec4');
  const palette = attribute('color', 'vec3');
  const lightVector = uniform(sun);
  const sculpted = normalize(normalWorldGeometry);
  const art = texture(atlas, uv());
  const faceLight = max(dot(sculpted, lightVector), 0);

  if (puffs) {
    m.side = THREE.DoubleSide;
    const face = normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
    const view = normalize(cameraPosition.sub(positionWorld));
    const facing = abs(dot(face, view));   // Only the edge cutout depends on the viewing angle.
    // The view-facing fade is for the player only. Cast the actual puff outline.
    m.maskShadowNode = art.r.greaterThan(0.5);
    m.shadowSide = THREE.DoubleSide;
    m.maskNode = art.r.mul(step(float(1).sub(smoothstep(0.4, 0.92, facing)), art.g)).greaterThan(0.5);
    m.positionNode = Fn(() => {
      const p = positionLocal;
      const sway = sin(time.mul(1.6).add(p.x.mul(1.1)).add(p.z.mul(0.6))).mul(0.65)
        .add(sin(time.mul(3.3).add(tuft.y.mul(6.2831))).mul(0.35));
      return p.add(vec3(sway, 0, sway.mul(0.75)).mul(tuft.w.mul(0.06)));
    })();
  }

  m.colorNode = Fn(() => {
    let lit = faceLight.add(tuft.z.mul(0.34).mul(step(0.001, faceLight)));
    const luminance = dot(palette, vec3(0.2126, 0.7152, 0.0722));
    const foliage = mix(vec3(luminance), palette, 0.57).mul(vec3(0.89, 0.92, 0.69));
    let leafShade = float(1);
    if (puffs) {
      const atlasRim = float(1).sub(smoothstep(0.6, 0.9, art.g))
        .mul(float(1).sub(smoothstep(0.35, 0.75, fract(uv().y.mul(2)))));
      const atlasDepth = smoothstep(0.18, 0.82, art.g);
      lit = lit.add(atlasDepth.sub(0.5).mul(0.21)).sub(atlasRim.mul(0.22));
      leafShade = mix(0.77, 1.05, atlasDepth);
    }

    lit = lit.mul(smoothstep(0.06, 0.62, tuft.x).mul(0.52).add(0.48));
    const shadow = foliage.mul(vec3(0.37, 0.49, 0.41));
    const middle = foliage.mul(vec3(0.80, 0.88, 0.76));
    const sunlight = foliage.mul(vec3(1.05, 1.00, 0.88)).add(vec3(0.031, 0.026, 0.007));
    const lower = mix(shadow, middle, smoothstep(0.04, 0.49, lit));
    const layered = mix(lower, sunlight, smoothstep(0.47, 0.84, lit));
    const roots = mix(0.62, 1.0, smoothstep(0.08, 0.93, positionLocal.y));
    const variation = tuft.y.sub(0.5).mul(0.17).add(1);
    return plantLight(layered, lit).mul(leafShade).mul(roots).mul(variation).mul(cloudLight());
  })();
  return m;
}

export async function loadSkatePlants(sun) {
  const [model, atlas] = await Promise.all([
    new GLTFLoader().loadAsync(SKATE_ASSETS + 'foliage.glb'),
    new THREE.TextureLoader().loadAsync(SKATE_ASSETS + 'hedge-puffs.png'),
  ]);
  atlas.minFilter = THREE.LinearFilter;
  atlas.generateMipmaps = false;
  atlas.colorSpace = THREE.NoColorSpace;
  const coreMaterial = hedgeMaterial(atlas, sun, false);
  const puffMaterial = hedgeMaterial(atlas, sun, true);
  const geometry = (name) => {
    const mesh = model.scene.getObjectByName(name);
    if (!mesh?.isMesh) throw new Error('Missing Skate foliage mesh: ' + name);
    return mesh.geometry;
  };
  const hedge = (i) => [
    { name: 'core', geometry: geometry('hedge-' + i + '-core'), material: coreMaterial },
    { name: 'puffs', geometry: geometry('hedge-' + i + '-puffs'), material: puffMaterial },
  ];
  const shrubs = [1.7, 1.85, 1.75].map((height, i) => {
    const parts = hedge(i);
    const bounds = new THREE.Box3();
    parts.forEach(({ geometry }) => {
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox);
    });
    const scale = height / bounds.getSize(new THREE.Vector3()).y;
    // A wider base and a lower crown make the shrubs sit into the terrain.
    parts.forEach(({ geometry }) => geometry.scale(scale * 1.11, scale * 0.82, scale * 1.06));
    return parts;
  });
  return { shrubs };
}
