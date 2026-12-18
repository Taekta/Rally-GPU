import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// The orange cartoon 4x4 with Bluey driving and Bingo beside her (owner 2026-12-10: "add the bluey car"). The three
// files and every number below come from the owner's own project E:\Z Current Projects\Orange Car (its index.html is
// the test page this follows): the car file is 1 unit long, x = left (driver's side), y = up, z = forward.
const SCALE = 4;   // a 4 m car
export const RIDE = {
  scale: 0.102, passengerScale: 0.118,   // the dogs' size next to the car
  seatY: 0.18, seatZ: -0.045, seatX: 0.109,   // where the hips go
  driverForward: 0.02, passengerLift: 0, passengerForward: 0.035,
  armStretch: 1.1,            // the driver's arms are a little longer so the hands reach the wheel
  knee: [0.25, -0.1, 1], shin: [0, -1, 0.45],
  grip: 0.042,                // how far each hand is from the middle of the steering wheel
  elbowDrop: 0.55,
  wheelTurn: 2.2,             // how far the steering wheel turns compared to the road wheels
  smile: 1,
};
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Quaternion(), tmpT = new THREE.Quaternion();
// Either dog can drive any of the three cars (Bluey Mode). tall = metres per model unit, the same in every car.
export const DRIVERS = { bluey: { file: 'bluey-driver.glb', tall: 0.408 }, bingo: { file: 'bingo-passenger.glb', tall: 0.472 } };
export function aim(bone, child, dir) {       // turn a bone so it points along dir
  bone.updateWorldMatrix(true, true);
  const from = child.getWorldPosition(tmpA).sub(bone.getWorldPosition(tmpB)).normalize();
  tmpT.setFromUnitVectors(from, dir.normalize());
  bone.parent.getWorldQuaternion(tmpP).invert();
  bone.quaternion.copy(tmpP.multiply(tmpT).multiply(bone.getWorldQuaternion(tmpQ)));
}
export function makeRider(gltf, drives, ride = RIDE) {
  const model = gltf.scene, r = { holder: new THREE.Group(), model, drives, mixer: null, blink: null, nextBlink: 1.5 + Math.random() * 2, rest: new Map(), arms: [] };
  model.traverse((o) => {
    if (o.isBone) r.rest.set(o, o.quaternion.clone());
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false;
    for (const shape of ['Mouth Smile', 'Mouth Smile HideCheekPart', 'Brow Happy']) {   // happy face
      const i = o.morphTargetDictionary && o.morphTargetDictionary[shape];
      if (i !== undefined) o.morphTargetInfluences[i] = RIDE.smile;
    }
  });
  r.holder.add(model);
  const bone = (n) => model.getObjectByName(n);
  if (drives) for (const [side, sx] of [['L', 1], ['R', -1]]) r.arms.push({ sx, upper: bone('UpperArm' + side), fore: bone('forearm' + side), hand: bone('Hand' + side) });
  const clip = gltf.animations.find((a) => a.name === 'blink');
  if (clip) { r.mixer = new THREE.AnimationMixer(model); r.blink = r.mixer.clipAction(clip); r.blink.setLoop(THREE.LoopOnce); }
  // sit down: posed on their own (holder not in the car yet), then moved to the seat
  r.holder.updateWorldMatrix(true, true);
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    aim(bone('thigh' + side), bone('shin' + side), new THREE.Vector3(RIDE.knee[0] * sx, RIDE.knee[1], RIDE.knee[2]));
    aim(bone('shin' + side), bone('Foot' + side), new THREE.Vector3(...RIDE.shin));
    if (!drives) {                     // the passenger rests her hands on her knees
      aim(bone('UpperArm' + side), bone('forearm' + side), new THREE.Vector3(0.25 * sx, -1, 0.45));
      aim(bone('forearm' + side), bone('Hand' + side), new THREE.Vector3(-0.1 * sx, -0.35, 1));
    }
  }
  bone('Tail').scale.setScalar(0.001);   // sitting on it: tucked away so it does not poke through the seat
  const hips = bone('Hips').getWorldPosition(new THREE.Vector3()), size = drives ? ride.scale : ride.passengerScale;
  r.holder.position.set(ride.seatX * (drives ? 1 : -1), ride.seatY + (drives ? 0 : ride.passengerLift), ride.seatZ + (drives ? ride.driverForward : ride.passengerForward)).sub(hips.multiplyScalar(size));
  r.holder.scale.setScalar(size);
  return r;
}
const gripPoint = new THREE.Vector3(), reach = new THREE.Vector3(), elbow = new THREE.Vector3();
function holdWheel(r, steeringWheel) {   // every frame: the driver's hands follow the rim of the steering wheel
  steeringWheel.updateWorldMatrix(true, false);
  for (const a of r.arms) {
    a.upper.scale.set(1, RIDE.armStretch, 1); a.fore.scale.set(1, 1, 1);
    a.upper.quaternion.copy(r.rest.get(a.upper)); a.fore.quaternion.copy(r.rest.get(a.fore));
    gripPoint.set(RIDE.grip * a.sx, 0, 0).applyMatrix4(steeringWheel.matrixWorld);
    a.upper.updateWorldMatrix(true, false);
    reach.copy(gripPoint).sub(a.upper.getWorldPosition(elbow)).normalize();
    reach.y -= RIDE.elbowDrop;
    aim(a.upper, a.fore, reach);
    a.fore.updateWorldMatrix(true, false);
    aim(a.fore, a.hand, reach.copy(gripPoint).sub(a.fore.getWorldPosition(elbow)));
  }
}

// A car template in the shape car.js makeCar() expects ({ body, wheels }), plus dress(car): it seats the two dogs in
// that car and gives it a tick(car, dt) for the steering wheel, the hands and the blinking. There is one Bluey and
// one Bingo, so only one such car exists at a time (only the player drives it).
// who = 'bluey' or 'bingo': that one drives alone (Bluey Mode, where the other is in the other car).
export async function loadBlueyCar(dir, who = '') {
  const loader = new GLTFLoader();
  const [carFile, blueyFile, bingoFile] = await Promise.all(['orange-car-drivable.glb', ...(who ? [DRIVERS[who].file] : ['bluey-driver.glb', 'bingo-passenger.glb'])].map((f) => loader.loadAsync(dir + f)));
  const root = carFile.scene; root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isMesh) { o.material.roughness = 0.55; if (o.material.map) o.material.map.anisotropy = 8; } });
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  const lift = (o, parent) => { o.matrixWorld.decompose(P, Q, S); parent.add(o); o.position.copy(P); o.quaternion.copy(Q); o.scale.copy(S); return P.clone(); };
  const ws = ['FL', 'FR', 'RL', 'RR'].map((k) => root.getObjectByName('Wheel_' + k));
  const bodyPart = root.getObjectByName('Body'), steer = root.getObjectByName('SteeringWheel');
  if (!bodyPart || !steer || ws.some((w) => !w)) throw new Error('orange car file has no Body / SteeringWheel / Wheel_FL.. parts');
  // wheels: each in its own group at the car's scale, turning round its own middle
  let ground = 0;
  const wheels = ws.map((w) => {
    const node = new THREE.Group(); node.scale.setScalar(SCALE);
    const R = new THREE.Box3().setFromObject(w).getSize(new THREE.Vector3()).y / 2 * SCALE;
    const p = lift(w, node); w.position.set(0, 0, 0);
    ground = p.y * SCALE - R;   // where the tyres touch, in metres (the same for all four)
    return { node, lx: p.x * SCALE, lz: p.z * SCALE, R };
  });
  const body = new THREE.Group(), inner = new THREE.Group();
  body.name = 'body'; inner.name = 'bluey-inner'; inner.scale.setScalar(SCALE); inner.position.y = -ground;
  body.add(inner); lift(bodyPart, inner); lift(steer, inner);
  const riders = who ? [makeRider(blueyFile, true, { ...RIDE, scale: DRIVERS[who].tall / SCALE, ...(who === 'bingo' ? { driverForward: 0.03 } : {}) })] : [makeRider(blueyFile, true), makeRider(bingoFile, false)];
  const yAxis = new THREE.Vector3(0, 1, 0), turn = new THREE.Quaternion();
  return {
    body, wheels,
    dress(car) {
      const seat = car.body.getObjectByName('bluey-inner'), wheel = car.body.getObjectByName('SteeringWheel'), base = wheel.quaternion.clone();
      for (const r of riders) seat.add(r.holder);
      car.tick = (c, dt) => {
        wheel.quaternion.copy(base).multiply(turn.setFromAxisAngle(yAxis, -(c.del || 0) * RIDE.wheelTurn));
        for (const r of riders) {
          if (r.drives) holdWheel(r, wheel);
          if (r.mixer) { r.mixer.update(dt); if ((r.nextBlink -= dt) <= 0) { r.blink.reset().play(); r.nextBlink = 2.5 + Math.random() * 3; } }
        }
      };
    },
  };
}
