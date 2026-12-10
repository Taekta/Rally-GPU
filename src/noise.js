// Noise that gives the same numbers on the CPU (JS) and on the graphics card (TSL),
// so the CPU can place trees and keep the walker on the ground the GPU draws.
import { Fn, vec2, vec3, float, fract, floor, dot, mix } from 'three/tsl';

const fr = (x) => x - Math.floor(x);

export function hashJ(x, y) {
  let a = fr(x * 0.1031), b = fr(y * 0.1031), c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fr((a + b) * c);
}
export function noiseJ(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hashJ(ix, iy), b = hashJ(ix + 1, iy), c = hashJ(ix, iy + 1), d = hashJ(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}
export function fbmJ(x, y, oct) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += noiseJ(x, y) * a; n += a; a *= 0.5;
    const nx = x * 1.624 - y * 1.218 + 17.1; y = x * 1.218 + y * 1.624 + 9.2; x = nx;
  }
  return s / n;
}
export const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const hashT = Fn(([p]) => {
  const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
  p3.addAssign(dot(p3, p3.yzx.add(33.33)));
  return fract(p3.x.add(p3.y).mul(p3.z));
}).setLayout({ name: 'hashT', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

export const noiseT = Fn(([p]) => {
  const i = floor(p), f0 = fract(p);
  const f = f0.mul(f0).mul(f0.mul(-2.0).add(3.0));
  return mix(mix(hashT(i), hashT(i.add(vec2(1, 0))), f.x), mix(hashT(i.add(vec2(0, 1))), hashT(i.add(vec2(1, 1))), f.x), f.y);
}).setLayout({ name: 'noiseT', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

export const fbmT = (p, oct) => {
  let s = float(0), q = p, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s = s.add(noiseT(q).mul(a)); n += a; a *= 0.5;
    q = vec2(q.x.mul(1.624).sub(q.y.mul(1.218)).add(17.1), q.x.mul(1.218).add(q.y.mul(1.624)).add(9.2));
  }
  return s.div(n);
};
