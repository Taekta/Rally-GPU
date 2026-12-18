// Things along the rally stage: white marker posts with orange tops every 25 m (swapping sides), a start / finish gate,
// and chevron boards before each jump. Posts are driven through; the gate's legs are solid.
import * as THREE from 'three/webgpu';
import { raceGate, waypoints } from './gate.js';
import { addPads } from './nitro.js';
import { addJumps } from './course.js';
import { heightJ, SAFARI, STAGE, roadAt } from '../world/coast.js';
import { HW } from '../world/stage.js';

export function createStageProps(scene) {
  const S = STAGE, solids = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);

  // marker posts
  const every = Math.round(25 / S.ds), n = Math.floor(S.N / every);
  const postGeo = new THREE.BoxGeometry(0.12, 0.88, 0.12).translate(0, 0.44, 0), capGeo = new THREE.BoxGeometry(0.14, 0.20, 0.14).translate(0, 0.94, 0);
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertNodeMaterial({ color: '#f2f0ea' }), n);
  const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshLambertNodeMaterial({ color: '#f06a1c' }), n);
  let k = 0;
  for (let j = 0; j < n; j++) {
    const i = j * every, side = j % 2 ? 1 : -1, lat = side * (HW + 1.15);
    const x = S.px[i] + S.nx[i] * lat, z = S.pz[i] + S.nz[i] * lat, y = heightJ(x, z);
    if (y < 0.1 || roadAt(x, z).dist < HW + 0.4 || SAFARI.trackAt(x, z).dist < 1.25) continue;   // keep the Safari ruts clear at the crossing
    Q.setFromAxisAngle(Y, Math.atan2(S.tx[i], S.tz[i]) + (j * 0.37) % 0.2);
    M.compose(V.set(x, y - 0.05, z), Q, Sc); posts.setMatrixAt(k, M); caps.setMatrixAt(k, M); k++;
  }
  posts.count = caps.count = k; posts.castShadow = caps.castShadow = true;
  posts.name = caps.name = 'stage-posts';
  scene.add(posts, caps);

  const signs = [];
  const signals = raceGate(scene, signs, solids);
  waypoints(scene, signs);
  addJumps(scene, signs);
  addPads(scene, signs);
  const flags = signs.flatMap(sign => sign.userData.flags || []);
  // The track can be in the camera frustum from the opposite end of
  // the map, even though the entire gate and every sign are lost in fog.
  const forward = new THREE.Vector3();
  return { solids, signals,
    stepFlags(cars, dt) { for (const flag of flags) flag.step(cars, dt); },
    resetFlags() { for (const flag of flags) flag.reset(); },
    update(camera, padsOn) {
      for (const flag of flags) flag.bend();
      camera.getWorldDirection(forward);
      for (const sign of signs) {
        const d = V.subVectors(sign.position, camera.position);
        sign.visible = (padsOn || sign.name !== 'nitro-pad') && d.lengthSq() < (scene.fog.far + 60) ** 2 && d.dot(forward) > -65;
      }
    }
  };
}
