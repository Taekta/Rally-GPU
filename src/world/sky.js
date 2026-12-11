// Sky gradient with the original BFCM Skate painted clouds.
import * as THREE from 'three/webgpu';
import { Fn, positionWorld, cameraPosition, texture, pow, normalize, smoothstep, mix, dot, vec3, vec4, attribute, sin } from 'three/tsl';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import basisJs from 'three/addons/libs/basis/basis_transcoder.js?url';
import basisWasm from 'three/addons/libs/basis/basis_transcoder.wasm?url';
import { C } from './coast.js';
import { K, DAY } from './look.js';
import { SKATE_ASSETS } from './skate-plants.js';

export const HAZE = K('#b1c0bd', '#8fd0f8');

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

// Midday: the owner's painted cloud sheet from Gemini Terrain (owner 2026-12-10: "take the 3d clouds, make them painted
// non 3d like in this app"). public/textures/savanna-clouds.png, 2000 x 667; each cloud's rectangle [x, y, w, h]:
const PAINTED = [[39, 19, 865, 217], [960, 20, 1019, 223], [282, 219, 786, 171], [1118, 270, 818, 123], [18, 381, 454, 143],
  [512, 435, 362, 90], [915, 421, 503, 107], [1458, 404, 521, 120], [61, 557, 285, 70], [395, 566, 202, 55],
  [639, 557, 286, 72], [971, 562, 285, 66], [1301, 566, 213, 59], [1559, 561, 200, 61], [1804, 566, 146, 54]];
function makePaintedCloudGeometry() {
  const radius = 6000, W = 2000, H = 667;
  const cards = CLOUD_CARDS.map(([azimuth, elevation, size, cell, flip], n) => {
    // big cards take the four big clouds of the sheet, middle ones the next four, small ones the rest
    const pick = size >= 280 ? (n + cell) % 4 : size >= 205 ? 4 + (n + cell) % 4 : 8 + (n + cell) % 7;
    const [x, y, w, h] = PAINTED[pick];
    const width = size * radius / 820 * (size >= 280 ? 1.35 : 1.1), height = width * h / w;
    const card = new THREE.PlaneGeometry(width, height);
    const uv = card.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const u = flip ? 1 - uv.getX(i) : uv.getX(i);
      uv.setXY(i, (x + u * w) / W, 1 - (y + (1 - uv.getY(i)) * h) / H);
    }
    const az = THREE.MathUtils.degToRad(azimuth), el = THREE.MathUtils.degToRad(elevation + 2);
    const horizontal = Math.cos(el) * radius;
    card.rotateY(az + Math.PI);
    card.translate(Math.sin(az) * horizontal, Math.sin(el) * radius, Math.cos(az) * horizontal);
    return card;
  });
  return mergeGeometries(cards);
}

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

export async function createSky(scene, renderer, sunDir) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (url.endsWith('/basis_transcoder.js')) return basisJs;
    if (url.endsWith('/basis_transcoder.wasm')) return basisWasm;
    return url;
  });
  const loader = new KTX2Loader(manager).setTranscoderPath('basis/').detectSupport(renderer);
  const atlas = DAY ? await new THREE.TextureLoader().loadAsync('textures/savanna-clouds.png')
    : await loader.loadAsync(SKATE_ASSETS + 'clouds.ktx2').finally(() => loader.dispose());
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;

  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  skyMat.colorNode = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition));
    const facingSun = dot(dir, vec3(...sunDir.toArray())).max(0);
    const skyBlue = mix(C(K('#8facbf', '#2bb6ff')), C(K('#39658c', '#009ff2')), pow(smoothstep(0.02, 0.76, dir.y), 0.75));
    const air = mix(C(HAZE), skyBlue, smoothstep(-0.015, K(0.25, 0.07), dir.y));
    const glow = pow(facingSun, 9).mul(smoothstep(-0.035, 0.06, dir.y));
    return mix(air, C(K('#f3c696', '#d8f0ff')), glow.mul(K(0.54, 0.2))).add(C('#fff1d2').mul(pow(facingSun, 1400)).mul(0.6));
  })();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(12000, 32, 16), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  scene.add(sky);

  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false });
  const cloud = texture(atlas);
  // Tint the painted highlights while preserving the atlas's alpha and cool shaded shapes.
  mat.colorNode = vec4(cloud.rgb.mul(C(K('#f3ebdd', '#ffffff'))), cloud.a);
  const clouds = new THREE.Mesh(DAY ? makePaintedCloudGeometry() : makeCloudGeometry(), mat);
  clouds.name = 'Skate clouds';
  clouds.frustumCulled = false;
  clouds.renderOrder = -1;
  scene.add(clouds);

  // Midday only: long low blue hills round the horizon (owner's pictures, docs/safari-ref). Three ranges, each a
  // strip with a wavy top, flat colour that pales into the horizon haze at its foot. Colours follow Gemini
  // Terrain's savanna-ridges.js idea (near range darkest, back range palest). None over the open sea to the west.
  const hills = [];
  if (DAY) {
    // Owner 2026-12-10: "mountains, can't even tell what it is" (they were three pale flat bands), then a picture of
    // Gemini Terrain's hills: broad soft blue ranges, clearly darker than the sky, with a painted wash of lighter and
    // darker streaks running down the slopes and pale haze at the foot. Colours after its savanna-ridges.js.
    // Owner again that evening ("mountains too"): they were pale, sky-coloured lumps with slanting light streaks.
    // Now like the reference: long low ridges with flattish tops, a solid slate blue clearly darker than the sky,
    // each range nearer = darker, a little paler at the foot, and one or two faint level brush strokes.
    const SEG = 480;
    const ranges = [
      { r: 9200, top: 900, col: '#6f9ccf', light: '#82add9', ph: [0.3, 2.1, 4.4, 1.2] },
      { r: 8000, top: 600, col: '#5a8ac2', light: '#6e9bcd', ph: [1.7, 0.4, 3.1, 5.6] },
      { r: 6900, top: 340, col: '#4877b0', light: '#5c89be', ph: [4.0, 3.3, 0.9, 2.7] },
    ];
    const hump = (a, f, p, e) => Math.pow(0.5 + 0.5 * Math.cos(a * f + p), e);   // round hills; f whole, so the ring closes
    for (const { r, top, col, light, ph } of ranges) {
      const pos = new Float32Array((SEG + 1) * 6), ang = new Float32Array((SEG + 1) * 2), idx = [];
      for (let i = 0; i <= SEG; i++) {
        const a = i / SEG * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        // a long massif or two with lower shoulders between; the tops are pressed flat like table mountains
        let n = 0.2 + 0.5 * hump(a, 2, ph[0], 2) + 0.24 * hump(a, 3, ph[1], 2) + 0.1 * hump(a, 7, ph[2], 1);
        if (n > 0.6) n = 0.6 + (n - 0.6) * 0.3;
        n += 0.018 * Math.cos(a * 13 + ph[3]) + 0.008 * Math.cos(a * 31 + ph[0]);
        const land = Math.min(1, Math.max(0, (x + 0.55) / 0.5));   // 0 over the sea (west), 1 from north round east to south
        const h = top * n * land * land * (3 - 2 * land);
        pos.set([x * r, -260, z * r, x * r, h, z * r], i * 6);
        ang[i * 2] = ang[i * 2 + 1] = a;
        if (i < SEG) { const p = i * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('ang', new THREE.BufferAttribute(ang, 1));
      geo.setIndex(idx);
      const hm = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, depthWrite: false, depthTest: false, fog: false });
      hm.colorNode = Fn(() => {
        const up = positionWorld.y.div(top), a = attribute('ang', 'float');
        // level brush strokes: long, faint, gently waving bands of slightly lighter blue
        const wave = sin(a.mul(5.0).add(ph[1])).mul(0.035).add(sin(a.mul(13.0).add(ph[2])).mul(0.012));
        const s1 = smoothstep(0.0, 0.035, up.sub(0.34).add(wave).abs()).oneMinus(), s2 = smoothstep(0.0, 0.02, up.sub(0.17).sub(wave.mul(0.7)).abs()).oneMinus();
        const band = s1.mul(sin(a.mul(3.0).add(ph[3])).mul(0.5).add(0.5)).add(s2.mul(sin(a.mul(4.0).add(ph[0])).mul(0.5).add(0.5)).mul(0.7));
        const rock = mix(C(col), C(light), band.mul(0.55).add(smoothstep(0.0, 0.3, up).oneMinus().mul(0.35)).min(1.0));
        return mix(C(HAZE), rock, smoothstep(-0.02, 0.1, up).mul(0.62).add(0.38));
      })();
      const mesh = new THREE.Mesh(geo, hm);
      mesh.name = 'far hills'; mesh.frustumCulled = false; mesh.renderOrder = -1.5;
      scene.add(mesh); hills.push(mesh);
    }
  }
  return {
    update(camera, seconds) {
      sky.position.copy(camera.position);
      for (const m of hills) m.position.set(camera.position.x, 0, camera.position.z);
      clouds.position.set(camera.position.x, camera.position.y * 0.5, camera.position.z);
      clouds.rotation.y = seconds * 0.0025;
    },
  };
}
