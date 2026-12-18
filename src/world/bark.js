import * as THREE from 'three/webgpu';
import { dot, max, mix, normalWorldGeometry, positionWorld, texture, vec3 } from 'three/tsl';

// CC0 diffuse scans, see docs/tree-bark.md. Their linear averages keep each
// tree's existing palette colour when the grain disappears into the mipmaps.
export async function loadBark(name, average) {
  const url = import.meta.env.BASE_URL + 'textures/bark-' + name + '.webp';
  try {
    const map = await new THREE.TextureLoader().loadAsync(url);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return { map, average: vec3(...new THREE.Color(average).toArray()) };
  } catch (err) {
    console.warn('Using plain bark for ' + name, err);
    return null;
  }
}

// These trees have no bark UVs. Project from three sides so the grain wraps
// forks and roots. World metres keep the grain the same size on every tree
// and in register when two levels of detail overlap.
export function barkGrain(scan, metres, strength) {
  if (!scan) return vec3(1);
  const p = positionWorld.div(metres);
  const n2 = normalWorldGeometry.mul(normalWorldGeometry);
  const n4 = n2.mul(n2);
  const weight = n4.div(max(dot(n4, vec3(1)), 0.001));
  const photo = texture(scan.map, p.zy).rgb.mul(weight.x)
    .add(texture(scan.map, p.xz).rgb.mul(weight.y))
    .add(texture(scan.map, p.xy).rgb.mul(weight.z));
  return mix(vec3(1), photo.div(scan.average), strength);
}
