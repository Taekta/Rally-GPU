import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRIVERS, RIDE, aim, makeRider } from './bluey-car.js';

// The purple coupe (Bingo drives) and the pink SUV (Bluey drives), owner 2026-12-15: "add them in game". Car files are
// about 1 unit long, x = left, y = up, z = forward. Drivers are the same two files the orange 4x4 uses. The seat and
// hand numbers come from the owner's Toy Garage test page.
// scale: metres per unit, chosen so each driver is the same size as in the orange 4x4 (Bingo 0.118 x 4, Bluey 0.102 x 4)
// leanP / leanR: less dive and roll, because the wheels are closer together than on the orange 4x4
const CARS = {
  purple_coupe: { scale: 2.31, leanP: 0.4, leanR: 0.4, driver: 'bingo-passenger.glb', radius: 0.068, tube: 0.012, back: 0.01175, backTurn: 0,
    ride: { seatX: 0, seatY: 0.30, seatZ: -0.095, driverForward: 0, scale: 0.204 } },
  black_pink_suv: { scale: 2.57, leanP: 0.77, leanR: 0.95, driver: 'bluey-driver.glb', radius: 0.098, tube: 0.015, back: 0.01365, backTurn: 0.00045,
    ride: { seatX: 0.137, seatY: 0.292, seatZ: -0.115, driverForward: 0, scale: 0.159 } },
};
const nameOf = (file) => file.split('/').pop().replace('.glb', '');

const V = THREE.Vector3, Q = THREE.Quaternion, UP = new V(0, 1, 0), AXIS = new V(0, 0, 1);
const frame = new Q(), pivotQ = new Q(), tq = new Q(), center = new V(), shoulder = new V(), pa = new V(), pb = new V(), wrist = new V(), dir = new V(), pole = new V(), bend = new V(), to = new V();
function holdWheel(r, wheel, spec) {   // every frame: both hands stay on the rim, elbows bent down and out
  const pivot = wheel.parent;
  pivot.updateWorldMatrix(true, false);
  const turn = 0.5 * Math.tanh(wheel.rotation.z * 1.6);
  pivot.getWorldQuaternion(pivotQ); pivot.getWorldPosition(center);
  frame.copy(pivotQ).multiply(tq.setFromAxisAngle(AXIS, turn));
  for (const a of r.arms) {
    const { upper, fore, hand, sx: s } = a;
    if (!a.base) a.base = [fore.position.clone(), hand.position.clone()];
    fore.position.copy(a.base[0]); hand.position.copy(a.base[1]);
    upper.quaternion.copy(r.rest.get(upper)); fore.quaternion.copy(r.rest.get(fore));
    upper.updateWorldMatrix(true, true);
    upper.getWorldPosition(shoulder); fore.getWorldPosition(pa); hand.getWorldPosition(pb);
    const lenA = shoulder.distanceTo(pa), lenB = pa.distanceTo(pb);
    wrist.set(spec.radius * s, -0.022, -spec.tube - (spec.back - spec.backTurn * s * turn)).multiplyScalar(spec.scale).applyQuaternion(frame).add(center);
    dir.copy(wrist).sub(shoulder); const dist = dir.length(); dir.normalize();
    const adjust = Math.max(1, dist / (lenA + lenB) * 1.012), A = lenA * adjust, B = lenB * adjust, x = (dist * dist + A * A - B * B) / (2 * dist);
    pole.set(s * 0.68, -1, -0.28).applyQuaternion(pivotQ);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    bend.copy(shoulder).addScaledVector(dir, x).addScaledVector(pole, Math.sqrt(Math.max(0, A * A - x * x)));
    fore.position.multiplyScalar(adjust); hand.position.multiplyScalar(adjust);
    aim(upper, fore, to.copy(bend).sub(shoulder)); aim(fore, hand, to.copy(wrist).sub(bend));
    hand.quaternion.copy(fore.getWorldQuaternion(tq).invert()).multiply(frame).multiply(tq.setFromAxisAngle(UP, -s * Math.PI / 2));
    for (const digit of hand.children) {
      if (!digit.isBone || digit.name.startsWith('Thumb')) continue;
      digit.quaternion.copy(r.rest.get(digit)).multiply(tq.setFromAxisAngle(AXIS, -s * 0.3));
    }
  }
}

// Same shape of template as loadBlueyCar: { body, wheels, dress(car) }.
// who = 'bluey' or 'bingo' puts that one at the wheel instead of the car's usual driver.
export async function loadToyCar(file, who = '') {
  const spec = CARS[nameOf(file)], ride = { ...RIDE, ...spec.ride, ...(who ? { scale: DRIVERS[who].tall / spec.scale } : {}) }, loader = new GLTFLoader();
  const [carFile, driverFile] = await Promise.all([file, file.replace(/[^/]+$/, 'bluey/' + (who ? DRIVERS[who].file : spec.driver))].map((f) => loader.loadAsync(f)));
  const root = carFile.scene; root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isMesh && o.material.name === 'windshield_glass') o.material.opacity = 0.105; });
  const part = (n) => { const o = root.getObjectByName(n); if (!o) throw new Error('car file has no ' + n); return o; };
  const P = new V(), R0 = new Q(), S = new V();
  const lift = (o, parent) => { o.matrixWorld.decompose(P, R0, S); parent.add(o); o.position.copy(P); o.quaternion.copy(R0); o.scale.copy(S); return P.clone(); };
  const body = new THREE.Group(), inner = new THREE.Group();
  body.name = 'body'; inner.name = 'toy-inner'; inner.scale.setScalar(spec.scale); body.add(inner);
  let ground = 0;
  const wheels = ['FL', 'FR', 'RL', 'RR'].map((k) => {
    const w = part('Wheel_' + k + '_Spin'), node = new THREE.Group(); node.scale.setScalar(spec.scale);
    const R = new THREE.Box3().setFromObject(w).getSize(new V()).y / 2 * spec.scale, p = lift(w, node);
    w.position.set(0, 0, 0); ground = p.y * spec.scale - R;
    for (const n of ['ControlArm_', 'Spring_']) lift(part(n + k), inner);
    return { node, lx: p.x * spec.scale, lz: p.z * spec.scale, R };
  });
  inner.position.y = -ground;
  lift(part('Body_Main'), inner); lift(part('Steering_Column_Pivot'), inner);
  const rider = makeRider(driverFile, true, ride);
  return {
    body, wheels,
    dress(car) {
      car.leanP = spec.leanP; car.leanR = spec.leanR;
      const wheel = car.body.getObjectByName('Steering_Wheel');
      car.body.getObjectByName('toy-inner').add(rider.holder);
      car.tick = (c, dt) => {
        wheel.rotation.z = -(c.del || 0) * ride.wheelTurn;
        holdWheel(rider, wheel, spec);
        if (rider.mixer) { rider.mixer.update(dt); if ((rider.nextBlink -= dt) <= 0) { rider.blink.reset().play(); rider.nextBlink = 2.5 + Math.random() * 3; } }
      };
    },
  };
}
