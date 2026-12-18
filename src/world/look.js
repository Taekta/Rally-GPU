import { Color, Vector3 } from 'three/webgpu';
import { mix, smoothstep, uniform, vec3 } from 'three/tsl';

export const LIGHTS = Object.freeze({ day: 'Midday', evening: 'Evening', dusk: 'Dusk' });
const asked = new URLSearchParams(location.search).get('look');
let saved;
try { saved = JSON.parse(localStorage.getItem('savannaSettings') || '{}'); } catch { saved = {}; }
export let LOOK = Object.hasOwn(LIGHTS, asked) ? asked
  : Object.hasOwn(LIGHTS, saved?.look) ? saved.look : saved?.day === false ? 'evening' : 'day';
export const K = (evening, day, dusk = evening) => LOOK === 'day' ? day : LOOK === 'dusk' ? dusk : evening;

// Share uniforms across materials and update them in place when the time of day changes.
const palette = new Map();
function lookValue(type, convert, evening, day, dusk = evening) {
  const key = JSON.stringify([type, evening, day, dusk]);
  if (palette.has(key)) return palette.get(key).node;
  const values = { evening: convert(evening), day: convert(day), dusk: convert(dusk) };
  const node = uniform(values[LOOK]);
  palette.set(key, { values, node });
  return node;
}
export const lookNumber = (...values) => lookValue('number', Number, ...values);
export const lookColor = (...values) => lookValue('colour', value => new Color(value), ...values);
export const lookVector = (...values) => lookValue('vector', value => new Vector3(...value), ...values);
export const duskLight = lookNumber(0, 0, 1).greaterThan(0.5);

// Keep the canopy readable against the afterglow. Only the sunlit sides
// catch the low amber light, with violet fill in the shade.
export function plantLight(colour, lit) {
  const side = smoothstep(0.02, 0.8, lit);
  const dusk = colour.mul(mix(vec3(0.30, 0.19, 0.52), vec3(1.3, 0.62, 0.30), side))
    .add(mix(vec3(0.012, 0.004, 0.028), vec3(0.055, 0.010, 0.001), side));
  return duskLight.select(dusk, colour);
}

export function setLook(look) {
  if (!Object.hasOwn(LIGHTS, look) || look === LOOK) return false;
  LOOK = look;
  for (const { node, values } of palette.values()) node.value = values[LOOK];
  return true;
}
