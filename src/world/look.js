// The light: Midday (owner 2026-12-10, pictures in docs/safari-ref: bright blue sky, clear air, golden grass and
// ground, blue far hills) or Evening (the warm hazy late-afternoon light from before, unchanged).
// Picked once when the page loads: Settings > "Midday light" saves the choice and reloads the page.
// ?look=day or ?look=evening in the address wins for that visit.
const asked = new URLSearchParams(location.search).get('look');
let saved = {};
try { saved = JSON.parse(localStorage.getItem('savannaSettings') || '{}'); } catch (e) { saved = {}; }
export const DAY = asked === 'day' ? true : asked === 'evening' ? false : saved.day !== false;
// K(evening value, midday value)
export const K = (evening, day) => (DAY ? day : evening);
