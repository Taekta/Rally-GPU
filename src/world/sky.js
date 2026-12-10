// Sky gradient with the original BFCM Skate painted clouds.
import * as THREE from 'three/webgpu';
import { Fn, positionWorld, cameraPosition, texture, pow, normalize, smoothstep, mix } from 'three/tsl';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import basisJs from 'three/addons/libs/basis/basis_transcoder.js?url';
import basisWasm from 'three/addons/libs/basis/basis_transcoder.wasm?url';
import { C } from './coast.js';
import { SKATE_ASSETS } from './skate-plants.js';

export const HAZE = '#9fcbea';

// Source card azimuth, elevation, size, atlas cell, and horizontal flip.
const CLOUD_CARDS = [
  [-178, 14, 300, 0, false], [-158, 5, 210, 3, false], [-136, 19, 200, 1, false],
  [-112, 9, 320, 4, true], [-90, 23, 200, 5, false], [-70, 6, 260, 2, true],
  [-48, 15, 330, 0, true], [-14, 23, 170, 1, true], [-8, 4, 240, 3, false],
  [11, 10, 280, 3, true], [30, 18, 300, 4, false], [42.5, 6.2, 200, 2, false],
  [54.5, 13.5, 200, 5, true], [78, 13, 340, 2, false], [103.5, 12.8, 220, 0, false],
  [110, 4, 250, 5, false], [130, 10, 290, 4, true], [150, 17, 210, 1, false],
  [165, 6, 210, 3, true],
];

function makeCloudGeometry() {
  const radius = 6000;
  const cards = CLOUD_CARDS.map(([azimuth, elevation, size, cell, flip]) => {
    const width = size * radius / 820;
    const card = new THREE.PlaneGeometry(width, width);
    const uv = card.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const u = flip ? 1 - uv.getX(i) : uv.getX(i);
      uv.setXY(i, (cell % 3 + u) / 3, (cell < 3 ? 0.5 : 0) + uv.getY(i) / 2);
    }
    const az = THREE.MathUtils.degToRad(azimuth), el = THREE.MathUtils.degToRad(elevation);
    const horizontal = Math.cos(el) * radius;
    card.rotateY(az + Math.PI);
    card.translate(Math.sin(az) * horizontal, Math.sin(el) * radius, Math.cos(az) * horizontal);
    return card;
  });
  return mergeGeometries(cards);
}

export async function createSky(scene, renderer) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (url.endsWith('/basis_transcoder.js')) return basisJs;
    if (url.endsWith('/basis_transcoder.wasm')) return basisWasm;
    return url;
  });
  const loader = new KTX2Loader(manager).setTranscoderPath('basis/').detectSupport(renderer);
  const atlas = await loader.loadAsync(SKATE_ASSETS + 'clouds.ktx2').finally(() => loader.dispose());
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;

  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  skyMat.colorNode = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition));
    const col = mix(C('#b4e2f7'), C('#2aa2ee'), pow(smoothstep(0.0, 0.62, dir.y), 0.7));
    return mix(C(HAZE), col, smoothstep(-0.02, 0.07, dir.y));
  })();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(12000, 32, 16), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  scene.add(sky);

  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false });
  mat.colorNode = texture(atlas);
  const clouds = new THREE.Mesh(makeCloudGeometry(), mat);
  clouds.name = 'Skate clouds';
  clouds.frustumCulled = false;
  clouds.renderOrder = -1;
  scene.add(clouds);
  return {
    update(camera, seconds) {
      sky.position.copy(camera.position);
      clouds.position.set(camera.position.x, camera.position.y * 0.5, camera.position.z);
      clouds.rotation.y = seconds * 0.0025;
    },
  };
}
