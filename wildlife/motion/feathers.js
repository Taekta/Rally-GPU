// Load the game's geometry in the iframe's own Three.js context.
import { makeWings, makeContacts } from '../../src/world/wildlife-detail.js';
window.makeWings = makeWings;
window.makeContacts = (game, cast) => {
  const shade = makeContacts(game);
  return name => shade(name, cast[name]);
};
window.dispatchEvent(new Event('fans-ready'));
