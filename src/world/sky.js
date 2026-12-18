// Sky gradient with the original BFCM Skate painted clouds.
import * as THREE from 'three/webgpu';
import { Fn, If, positionWorld, cameraPosition, texture, vec2, pow, normalize, smoothstep, mix, dot, vec3, vec4, attribute, sin, cos, positionLocal, float, atan, sqrt, fog, rangeFogFactor, reference, renderGroup, uniform, cross } from 'three/tsl';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import basisJs from 'three/addons/libs/basis/basis_transcoder.js?url';
import basisWasm from 'three/addons/libs/basis/basis_transcoder.wasm?url';
import { C } from './coast.js';
import { hashJ, ss } from '../noise.js';
import { LOOK, lookColor, lookNumber, duskLight } from './look.js';
import { SKATE_ASSETS } from './skate-plants.js';

export const HAZE = lookColor('#b1c0bd', '#a3bec9', '#98658c');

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

// At dusk, group the painted clouds into banks at the sides of the low
// sun (azimuth -141 degrees). Larger, higher clouds move past the distant
// wisps. Each entry picks its own rectangle on the existing painted sheet.
const DUSK_CARDS = [
  [-174, 16, 572, 1, false], [-167, 8, 362, 3, true], [-155, 4, 185, 6, true],
  [-163, 24, 249, 7, false], [-136, 2, 171, 8, false], [-118, 5, 343, 0, true],
  [-114, 20, 590, 2, false], [-99, 12, 280, 5, false], [-88, 5, 245, 3, false],
  [-64, 19, 425, 0, false], [-55, 10, 208, 11, true], [-29, 6, 300, 6, true],
  [-7, 14, 510, 1, false], [13, 9, 240, 7, false], [29, 20, 375, 5, false],
  [49, 5, 265, 3, true], [62, 10, 350, 4, true], [81, 18, 415, 2, true],
  [94, 9, 260, 0, false], [116, 5, 180, 12, false], [127, 17, 485, 1, true],
  [140, 11, 304, 6, true], [156, 6, 192, 10, false], [168, 9, 345, 3, true],
];

// A small, periodic noise tile for wisps above the painted clouds. Build it
// once, so the sky needs just one filtered sample per pixel at dusk.
function cirrusTexture() {
  const n = 256, field = new Float32Array(n * n);
  for (let size = 4, gain = 0.44; size <= 128; size *= 2, gain *= 0.58) {
    const mask = size - 1, grid = Float32Array.from({ length: size * size }, (_, i) => hashJ(i & mask, Math.floor(i / size) + size));
    for (let y = 0; y < n; y++) {
      const v = y * size / n, y0 = Math.floor(v), fy = ss(0, 1, v - y0);
      const a = y0 * size, b = ((y0 + 1) & mask) * size;
      for (let x = 0; x < n; x++) {
        const u = x * size / n, x0 = Math.floor(u), x1 = (x0 + 1) & mask, fx = ss(0, 1, u - x0);
        const lo = grid[a + x0] * (1 - fx) + grid[a + x1] * fx;
        const hi = grid[b + x0] * (1 - fx) + grid[b + x1] * fx;
        field[y * n + x] += gain * (lo * (1 - fy) + hi * fy);
      }
    }
  }
  const tile = new THREE.DataTexture(Uint8Array.from(field, x => Math.min(255, x * 255)), n, n, THREE.RedFormat);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.generateMipmaps = true;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.needsUpdate = true;
  return tile;
}

// Midday: the owner's painted cloud sheet from Gemini Terrain (owner 2026-12-10: "take the 3d clouds, make them painted
// non 3d like in this app"). public/textures/savanna-clouds.png, 2000 x 667; each cloud's rectangle [x, y, w, h]:
const PAINTED = [[39, 19, 865, 217], [960, 20, 1019, 223], [282, 228, 786, 162], [1118, 270, 818, 123], [18, 381, 454, 143],
  [512, 435, 362, 90], [915, 421, 503, 107], [1458, 404, 521, 120], [61, 557, 285, 70], [395, 566, 202, 55],
  [639, 557, 286, 72], [971, 562, 285, 66], [1301, 566, 213, 59], [1559, 561, 200, 61], [1804, 566, 146, 54]];
// All the art sits on the sky dome. Project a common cloud base to get the
// horizontal distance of each cloud, then drift the whole picture as one unit.
function mergeClouds(cards) {
  for (const card of cards) {
    card.computeBoundingSphere();
    const p = card.boundingSphere.center;
    const distance = 550 * Math.hypot(p.x, p.z) / p.y;
    card.setAttribute('cloudDistance', new THREE.Float32BufferAttribute(
      new Float32Array(card.attributes.position.count).fill(distance), 1));
  }
  // Transparent clouds can now pass one another. Draw the distant ones first.
  cards.sort((a, b) => b.attributes.cloudDistance.getX(0) - a.attributes.cloudDistance.getX(0));
  return mergeGeometries(cards);
}

function makePaintedCloudGeometry(dusk = false) {
  const radius = 6000, W = 2000, H = 667;
  const layout = dusk ? DUSK_CARDS : CLOUD_CARDS;
  const cards = layout.map(([azimuth, elevation, size, cell, flip], n) => {
    // big cards take the four big clouds of the sheet, middle ones the next four, small ones the rest
    let pick = size >= 280 ? (n + cell) % 4 : size >= 205 ? 4 + (n + cell) % 4 : 8 + (n + cell) % 7;
    if (dusk) pick = cell;
    else if (pick === 8) pick = 4;   // 8 is only a thin streak
    const [x, y, w, h] = PAINTED[pick];
    const width = size * radius / 820 * (size >= 280 ? 1.35 : 1.1), flat = width * h / w;
    // Owner 2026-12-15: "make clouds less stretched". The painted clouds are 4 to 6 times as wide as tall: the thin ends
    // are drawn in, the middle keeps its round puffs, and the flattest ones gain the most height.
    const height = flat * (dusk ? 1.04 : THREE.MathUtils.clamp(w / h / 3.2, 1.15, 1.5));
    const card = new THREE.PlaneGeometry(width, height, dusk ? 12 : 16, 1), at = card.attributes.position;
    for (let i = 0; i < at.count; i++) { const t = at.getX(i) / (width / 2); at.setX(i, width * 0.44 * t * (1 - 0.22 * t * t)); }
    const uv = card.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const u = flip ? 1 - uv.getX(i) : uv.getX(i);
      uv.setXY(i, (x + u * w) / W, 1 - (y + (1 - uv.getY(i)) * h) / H);
    }
    const az = THREE.MathUtils.degToRad(azimuth), el = THREE.MathUtils.degToRad(elevation + 2);
    const horizontal = Math.cos(el) * radius;
    card.translate(0, (height - flat) / 2, 0);   // the base stays where it was
    card.rotateX(el);   // face the viewer, so high clouds are not squashed
    card.rotateY(az + Math.PI);
    card.translate(Math.sin(az) * horizontal, Math.sin(el) * radius, Math.cos(az) * horizontal);
    return card;
  });
  return mergeClouds(cards);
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
  return mergeClouds(cards);
}

export async function createSky(scene, renderer, sunDir) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (url.endsWith('/basis_transcoder.js')) return basisJs;
    if (url.endsWith('/basis_transcoder.wasm')) return basisWasm;
    return url;
  });
  const sun = uniform(sunDir), windTravel = uniform(0);
  const sunXZ = normalize(sun.xz);
  const afterglow = (dir) => pow(dot(dir.xz, sunXZ).max(0), 2);
  const warmHaze = (dir) => mix(HAZE, C('#ff8652'), afterglow(dir).mul(0.86));
  const side = normalize(vec3(sun.z.negate(), 0, sun.x));
  const up = cross(side, sun);
  const cirrus = cirrusTexture();
  const sunRadius = 0.058; // Angular radius in radians, shared by sky and clouds.
  // Soft shafts near the sun, painted into the sky.
  const sunRays = Fn(([dir]) => {
    const facing = dot(dir, sun);
    const strength = float(0).toVar();
    If(facing.greaterThan(0.82), () => {
      const height = dot(dir, up);
      const radial = atan(height, dot(dir, side).add(0.0001));
      const fan = sin(radial.mul(17).add(sin(radial.mul(5).add(0.6)).mul(1.22)))
        .add(sin(radial.mul(29).add(1.4)).mul(0.44));
      const bands = smoothstep(-0.58, 1.32, fan);
      const radius = float(1).sub(facing);
      const spread = smoothstep(0.82, 0.98, facing).mul(smoothstep(0.001, 0.016, radius));
      const tilt = height.abs().div(sqrt(radius.mul(2).max(0.0001)));
      const fade = mix(0.30, 1.0, smoothstep(0.10, 0.88, tilt));
      strength.assign(bands.mul(spread).mul(fade));
    });
    return strength;
  });
  const near = reference('near', 'float', scene.fog).setGroup(renderGroup);
  const far = reference('far', 'float', scene.fog).setGroup(renderGroup);
  scene.fogNode = Fn(() => {
    const factor = rangeFogFactor(near, far).toVar();
    const light = HAZE.toVar();
    If(duskLight.and(factor.greaterThan(0)), () => {
      const dir = normalize(positionWorld.sub(cameraPosition));
      light.assign(warmHaze(dir));
    });
    return fog(light, factor);
  })();
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  skyMat.colorNode = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition));
    const colour = vec3(0).toVar();
    If(duskLight, () => {
      const y = dir.y, west = afterglow(dir);
      const facing = dot(dir, sun).max(0).toVar();
      // The belt of pink continues around the eastern horizon. The orange
      // band climbs higher in the west and falls away into indigo overhead.
      const h = y.div(west.mul(0.38).add(1));
      const gold = mix(C('#fb8285'), C('#ff932d'), west);
      const coral = mix(C('#bb5388'), C('#ed4549'), west);
      const plum = mix(C('#553e86'), C('#783769'), west);
      const blue = mix(C('#283273'), C('#101940'), smoothstep(0.28, 0.88, y));
      const air = mix(warmHaze(dir), gold, smoothstep(-0.018, 0.066, y)).toVar();
      air.assign(mix(air, coral, smoothstep(0.045, 0.158, h)));
      air.assign(mix(air, plum, smoothstep(0.115, 0.265, h)));
      air.assign(mix(air, blue, smoothstep(0.215, 0.46, h)));

      // Project the high cloud layer onto a horizontal plane. The streaks
      // foreshorten at the horizon, with no seam when turning the camera.
      const deck = vec2(dot(dir, side), dot(dir.xz, sunXZ)).div(y.max(0).add(0.11));
      const wisps = texture(cirrus, deck.mul(vec2(0.17, 0.43)).add(vec2(windTravel.mul(0.00014), 0.23))).r;
      const veil = smoothstep(0.445, 0.70, wisps).mul(smoothstep(0.04, 0.22, y))
        .mul(float(1).sub(smoothstep(0.36, 0.78, y)));
      air.assign(mix(air, mix(C('#d1558b'), C('#ff8845'), west), veil.mul(0.42)));

      const bank = pow(facing, 9).mul(0.45).mul(float(1).sub(smoothstep(0.18, 0.54, y)));
      air.assign(mix(air, C('#ff7415'), bank));
      const rays = sunRays(dir).mul(smoothstep(0.03, 0.18, y));
      air.addAssign(C('#ffa348').mul(rays.mul(0.19)));
      const halo = pow(facing, 53).mul(0.72).add(pow(facing, 256).mul(0.58));
      const glow = air.add(vec3(0.65, 0.46, 0.055).mul(halo));
      const disc = smoothstep(Math.cos(sunRadius), Math.cos(sunRadius - 0.003), facing);
      const core = mix(C('#ffe479'), C('#fffde3'), smoothstep(-sunRadius, 0.025, y.sub(sun.y)));
      colour.assign(mix(glow, core, disc));
    }).Else(() => {
      const facingSun = dot(dir, sun).max(0);
      const skyBlue = mix(lookColor('#8facbf', '#2bb6ff'), lookColor('#39658c', '#009ff2'), pow(smoothstep(0.02, 0.76, dir.y), 0.75));
      const air = mix(HAZE, skyBlue, smoothstep(-0.025, lookNumber(0.25, 0.12), dir.y));
      const glow = pow(facingSun, 9).mul(smoothstep(-0.035, 0.06, dir.y));
      colour.assign(mix(air, lookColor('#f3c696', '#d8f0ff'), glow.mul(lookNumber(0.54, 0.2)))
        .add(C('#fff1d2').mul(pow(facingSun, 1400)).mul(0.6)));
    });
    return colour;
  })();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(12000, 32, 16), skyMat);
  sky.frustumCulled = false;
  // Draw after opaque terrain so hidden sky pixels can fail the depth test early.
  sky.renderOrder = 1;
  scene.add(sky);

  const cloudMeshes = new Map(), cloudLoads = new Map();
  const dayClouds = makePaintedCloudGeometry(), duskClouds = makePaintedCloudGeometry(true);
  function showClouds() {
    const painted = LOOK !== 'evening';
    const use = cloudMeshes.get(painted) ?? cloudMeshes.get(!painted);
    if (cloudMeshes.has(true)) cloudMeshes.get(true).geometry = LOOK === 'dusk' ? duskClouds : dayClouds;
    for (const mesh of cloudMeshes.values()) mesh.visible = mesh === use;
  }
  function loadClouds(painted) {
    if (cloudLoads.has(painted)) return cloudLoads.get(painted);
    const load = (async () => {
      let atlas;
      if (painted) atlas = await new THREE.TextureLoader().loadAsync('textures/savanna-clouds.png');
      else {
        const loader = new KTX2Loader(manager).setTranscoderPath('basis/').detectSupport(renderer);
        atlas = await loader.loadAsync(SKATE_ASSETS + 'clouds.ktx2').finally(() => loader.dispose());
      }
      atlas.colorSpace = THREE.SRGBColorSpace;
      atlas.anisotropy = 8;
      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false });
      const turn = windTravel.div(attribute('cloudDistance', 'float'));
      const c = cos(turn), s = sin(turn);
      mat.positionNode = vec3(positionLocal.x.mul(c).add(positionLocal.z.mul(s)),
        positionLocal.y, positionLocal.z.mul(c).sub(positionLocal.x.mul(s)));
      const cloud = texture(atlas);
      mat.colorNode = Fn(() => {
        const colour = vec4(cloud.rgb.mul(lookColor('#f3ebdd', '#ffffff')), cloud.a).toVar();
        if (painted) If(duskLight, () => {
          const dir = normalize(positionWorld.sub(cameraPosition));
          const west = afterglow(dir), facing = dot(dir, sun).max(0);
          const value = dot(cloud.rgb, vec3(0.2126, 0.7152, 0.0722));
          const lit = smoothstep(0.16, 0.95, value);
          const high = smoothstep(0.10, 0.41, dir.y);
          const sunlit = pow(facing, 15);
          // Strong light on the thin paint and scalloped edges, with cooler
          // shadows in the thick parts of the high clouds.
          const shadow = mix(C('#842c54'), C('#2c1f4e'), high);
          const body = mix(shadow, C('#d35139'), sunlit.mul(0.78));
          const tips = mix(mix(C('#ff806c'), C('#c74a75'), high), C('#ff9b32'), west.mul(0.67));
          const paint = mix(body, tips, lit.mul(mix(0.93, 0.54, high)));
          const rim = smoothstep(0.77, 0.98, value).mul(0.63).add(float(1).sub(cloud.a).mul(0.77));
          const fire = mix(C('#ff8c6b'), C('#ffda64'), sunlit);
          // Fade the paint into the glare before it reaches the solar limb.
          // Both layers use the same view ray, including at the edge of a wide view.
          const opacity = smoothstep(Math.cos(sunRadius * 3.1), Math.cos(sunRadius * 1.12), facing)
            .oneMinus().mul(0.96);
          colour.assign(vec4(mix(paint, fire, rim.mul(mix(0.26, 1, west))), cloud.a.mul(opacity)));
        });
        return colour;
      })();
      const mesh = new THREE.Mesh(painted ? dayClouds : makeCloudGeometry(), mat);
      mesh.name = 'Painted clouds'; mesh.frustumCulled = false; mesh.renderOrder = -1;
      cloudMeshes.set(painted, mesh);
      scene.add(mesh);
      showClouds();
    })().catch(error => { cloudLoads.delete(painted); throw error; });
    cloudLoads.set(painted, load);
    return load;
  }
  const initialPainted = LOOK !== 'evening';
  await loadClouds(initialPainted);
  void loadClouds(!initialPainted).catch(() => {});

  // Long low hills around the Midday and Dusk horizon (owner's pictures, docs/safari-ref). Three ranges, each a
  // strip with a wavy top, flat colour that pales into the horizon haze at its foot. Colours follow Gemini
  // Terrain's savanna-ridges.js idea (near range darkest, back range palest). None over the open sea to the west.
  const hills = [];
  {
    // Owner 2026-12-10: "mountains, can't even tell what it is" (they were three pale flat bands), then a picture of
    // Gemini Terrain's hills: broad soft blue ranges, clearly darker than the sky, with a painted wash of lighter and
    // darker streaks running down the slopes and pale haze at the foot. Colours after its savanna-ridges.js.
    // Owner again that evening ("mountains too"): they were pale, sky-coloured lumps with slanting light streaks.
    // Now like the reference: long low ridges with flattish tops, a solid slate blue clearly darker than the sky,
    // each range nearer = darker, a little paler at the foot, and one or two faint level brush strokes.
    const SEG = 480;
    const ranges = [
      { r: 9200, top: 900, col: lookColor('#6f9ccf', '#6f9ccf', '#634273'), light: lookColor('#82add9', '#82add9', '#925282'), ph: [0.3, 2.1, 4.4, 1.2] },
      { r: 8000, top: 600, col: lookColor('#5a8ac2', '#5a8ac2', '#452d5f'), light: lookColor('#6e9bcd', '#6e9bcd', '#683a63'), ph: [1.7, 0.4, 3.1, 5.6] },
      { r: 6900, top: 340, col: lookColor('#4877b0', '#4877b0', '#32224e'), light: lookColor('#5c89be', '#5c89be', '#482855'), ph: [4.0, 3.3, 0.9, 2.7] },
    ];
    const hump = (a, f, p, e) => Math.pow(0.5 + 0.5 * Math.cos(a * f + p), e);   // round hills; f whole, so the ring closes
    for (const { r, top, col, light, ph } of ranges) {
      const pos = new Float32Array((SEG + 1) * 6), ang = new Float32Array((SEG + 1) * 2), idx = [];
      for (let i = 0; i <= SEG; i++) {
        const a = i / SEG * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        // a long massif or two with lower shoulders between; the tops are pressed flat like table mountains
        let n = 0.2 + 0.5 * hump(a, 2, ph[0], 2) + 0.24 * hump(a, 3, ph[1], 2) + 0.1 * hump(a, 7, ph[2], 1);
        n += 0.12 * hump(a, 11, ph[3], 4) - 0.07 * hump(a, 8, ph[1], 2);
        n += 0.018 * Math.cos(a * 13 + ph[3]) + 0.008 * Math.cos(a * 31 + ph[0]);
        const land = Math.min(1, Math.max(0, (x + 0.55) / 0.5));   // 0 over the sea (west), 1 from north round east to south
        // Sink the last shoulders into the haze. A flat cap at y=0 left a
        // ruler-straight strip above the water when looking out to sea.
        const floorY = -3200;
        const coast = Math.max(0, 1 - land * 4);
        const h = top * n * land * land * (3 - 2 * land) + floorY * coast ** 6;
        pos.set([x * r, floorY, z * r, x * r, h, z * r], i * 6);
        ang[i * 2] = ang[i * 2 + 1] = a;
        if (i < SEG && (land > 0 || Math.cos(a + 2 * Math.PI / SEG) > -0.55)) {
          const p = i * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('ang', new THREE.BufferAttribute(ang, 1));
      geo.setIndex(idx);
      const hm = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, depthWrite: false, fog: false });
      hm.colorNode = Fn(() => {
        const up = positionWorld.y.div(top), a = attribute('ang', 'float');
        const facets = sin(a.mul(18.0).add(up.mul(3.0)).add(ph[1])).mul(0.17)
          .add(sin(a.mul(47.0).sub(up.mul(7.0)).add(ph[2])).mul(0.09)).add(0.35);
        const rock = mix(col, light, facets);
        const haze = duskLight.select(warmHaze(normalize(positionWorld.sub(cameraPosition))), HAZE);
        return mix(haze, rock, smoothstep(-0.10, 0.61, up).mul(lookNumber(0.86, 0.82, 0.79)));
      })();
      const mesh = new THREE.Mesh(geo, hm);
      mesh.name = 'far hills'; mesh.frustumCulled = false; mesh.renderOrder = 2;
      scene.add(mesh); hills.push(mesh);
    }
  }
  const updateLook = () => {
    for (const m of hills) m.visible = LOOK !== 'evening';
    showClouds();
    void loadClouds(LOOK !== 'evening').catch(() => {});
  };
  updateLook();
  return {
    updateLook,
    update(camera, seconds) {
      sky.position.copy(camera.position);
      windTravel.value = seconds * 5.5;
      for (const m of hills) if (m.visible) m.position.set(camera.position.x, 0, camera.position.z);
      for (const clouds of cloudMeshes.values()) if (clouds.visible) {
        clouds.position.set(camera.position.x, camera.position.y * 0.5, camera.position.z);
      }
    },
  };
}
