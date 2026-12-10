// Original BFCM Skate foliage, extracted for the owner's private test.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  Fn, abs, attribute, cameraPosition, cross, dFdx, dFdy, dot, float, fract, fwidth,
  max, min, mix, normalWorldGeometry, normalize, positionLocal, positionWorld, sin,
  smoothstep, step, texture, time, uv, vec3,
} from 'three/tsl';
import { C, cloudShadowT } from './coast.js';

export const SKATE_ASSETS = import.meta.env.BASE_URL + 'models/skate/';

const cloudLight = () => mix(vec3(1), vec3(0.62, 0.62, 0.78), cloudShadowT(positionWorld.xz));

function hedgeMaterial(atlas, sun, puffs) {
  const m = new THREE.MeshBasicNodeMaterial();
  const tuft = attribute('_hedge', 'vec4');
  const palette = attribute('color', 'vec3');
  const lightVector = sun.clone();
  lightVector.y += 0.6;
  lightVector.normalize();
  const sculpted = normalize(normalWorldGeometry);
  const art = texture(atlas, uv());
  let faceLight = max(dot(sculpted, vec3(...lightVector.toArray())), 0);

  if (puffs) {
    m.side = THREE.DoubleSide;
    const face = normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
    const view = normalize(cameraPosition.sub(positionWorld));
    const towardCamera = mix(face.negate(), face, step(float(0), dot(face, view)));
    const facing = abs(dot(face, view));
    const alignedSculpt = mix(sculpted.negate(), sculpted, step(float(0), dot(sculpted, towardCamera)));
    const rounded = normalize(mix(towardCamera, alignedSculpt, 0.72));
    faceLight = max(dot(rounded, vec3(...lightVector.toArray())), 0);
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
    if (puffs) {
      const atlasRim = float(1).sub(smoothstep(0.6, 0.9, art.g))
        .mul(float(1).sub(smoothstep(0.35, 0.75, fract(uv().y.mul(2)))));
      const atlasDepth = smoothstep(0.18, 0.82, art.g);
      lit = lit.add(atlasDepth.sub(0.5).mul(0.14)).sub(atlasRim.mul(0.2));
    }

    lit = lit.mul(smoothstep(0.06, 0.62, tuft.x).mul(0.52).add(0.48));
    const shadow = palette.mul(vec3(0.28, 0.48, 0.37));
    const middle = palette.mul(vec3(0.82, 0.94, 0.72)).add(vec3(0.008, 0.018, 0.003));
    const sunlight = palette.mul(vec3(1.27, 1.04, 0.76)).add(vec3(0.095, 0.062, 0.009));
    const lower = mix(shadow, middle, smoothstep(0.06, 0.43, lit));
    const layered = mix(lower, sunlight, smoothstep(0.42, 0.82, lit));
    const variation = tuft.y.sub(0.5).mul(0.14).add(1);
    return layered.mul(variation).mul(cloudLight());
  })();
  return m;
}

function palmShade(base) {
  const shaded = base.mul(C('#9ba8d8'));
  const grey = dot(shaded, vec3(0.2126, 0.7152, 0.0722));
  return max(vec3(0), mix(vec3(grey), shaded, 1.15));
}

function palmMaterial(sun) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const bark = uv().x, tip = uv().y;
  const base = attribute('color', 'vec3');
  m.positionNode = Fn(() => {
    const p = positionLocal;
    const phase = time.mul(1.6).add(p.x.mul(0.27)).add(p.z.mul(0.2));
    const strength = float(1).sub(bark).mul(tip.mul(tip)).mul(0.10);
    return p.add(vec3(sin(phase), sin(phase.add(1.1)).mul(0.4), sin(phase.add(2))).mul(strength));
  })();
  m.colorNode = Fn(() => {
    const lit = dot(normalWorldGeometry, vec3(...sun.toArray()));
    const width = max(fwidth(lit).mul(0.5), 0.004);
    const tone = smoothstep(float(0.18).sub(width), float(0.18).add(width), lit);
    const band = fract(tip); // on the trunk uv.y counts the rings (see work/palm-models/make-palms.py)
    const ring = float(1).sub(smoothstep(0.055, 0.118, min(band, float(1).sub(band))));
    return mix(palmShade(base), base, tone).mul(float(1).sub(ring.mul(bark).mul(0.42))).mul(cloudLight());
  })();
  return m;
}

export async function loadSkatePlants(sun) {
  const [model, palmModels, atlas] = await Promise.all([
    new GLTFLoader().loadAsync(SKATE_ASSETS + 'foliage.glb'),
    new GLTFLoader().loadAsync(SKATE_ASSETS + 'beach-palms.glb'),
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
    { name: 'puffs', geometry: geometry('hedge-' + i + '-puffs'), material: puffMaterial, castShadow: false },
  ];
  const shrubs = [1.7, 1.85, 1.75].map((height, i) => {
    const parts = hedge(i);
    const bounds = new THREE.Box3();
    parts.forEach(({ geometry }) => {
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox);
    });
    const scale = height / bounds.getSize(new THREE.Vector3()).y;
    parts.forEach(({ geometry }) => geometry.scale(scale, scale, scale));
    return parts;
  });
  const frondMaterial = palmMaterial(sun);
  return {
    shrubs,
    // each palm: the full model, and a cheap copy of the same shape for far away
    palms: ['upright', 'swept', 'young'].map(form => {
      const part = (name) => [{ name, geometry: palmModels.scene.getObjectByName('palm-' + name).geometry, material: frondMaterial }];
      return { near: part(form), far: part(form + '-far') };
    }),
  };
}
