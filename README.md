# Rally-GPU

Savanna World (a Three.js WebGPU coast you can walk and fly over) with the Driftline Rally cars driving a rally stage carved into it.

Run: `npm install`, then `npm run dev` (port 5310). WebGPU is required (Chrome / Edge, or a phone over https).

## Rally mode
Press **Drive** (or V). Add `?drive` to the link to start in the car.

- Keys: W / up gas, S / down brake and reverse, A D / left right steer, Space handbrake, R back on the road, C camera view, G garage, M sound. Gamepad: left stick, RT / LT, X handbrake. Phones get on-screen pads.
- Garage (Car button): all 23 cars in `public/cars`, Rally or Arcade handling, 0 to 3 CPU rivals.
- Laps are timed from the start / finish gate; both checkpoints (a third and two thirds round) must be passed. Best lap per car is kept in the browser.

## The stage and the new terrain
`src/world/stage.js` lays a 2.5 km closed loop over the map and cuts it into the height grid in `src/world/coast.js`, so ground, grass, trees, the walker and the car all agree:
start on the northern savanna plain, west through the coastal dunes, a long run on the hard sand at the waterline, past the lagoon, a water splash through the creek, the southern plain past a granite boulder kopje, up the shoulder of the lookout hill, down into a dry sandy riverbed (wadi) and up its floor, flat out across a cracked salt pan, and home over a last jump. Five kickers in all, with chevron boards before them, marker posts every 25 m.

New terrain in `coast.js`: the wadi (winding down to the bay), the salt pan, the kopje.

## Surfaces
Each wheel asks `surfaceJ` (src/rally/car.js) what it stands on: gravel road, packed sand, soft sand, wet sand, grass, salt pan, rock, mud by the lagoon, water. Each has its own grip, rolling drag, small bumps, dust colour and track depth.

## Effects
- Tyre tracks (`src/rally/ruts.js`): a 2048 x 2048 render target over a 192 m square that follows the car and wraps round. Wheels stamp grooves and the loose ridge beside them; the ground shader darkens them and lights them from their slope.
- Dust and spray (`src/rally/dust.js`): instanced soft puffs coloured by the surface; landing rings after jumps; white spray in water.
- Sound (`src/rally/audio.js`, `public/audio/sfx`): the Driftline Rally engine, skid and wind recordings.

## Code map
- `src/rally/car.js`: car models, surfaces, physics (ported from Driftline Rally's game/main.js: four spring-damper wheels, two-axle tyre model with weight transfer, Arcade option), hits on trunks and rocks, CPU drivers.
- `src/rally/rally.js`: the mode: camera views, controls, countdown, timing, HUD, garage, wheel effects.
- `src/rally/stage-props.js`: marker posts, start / finish gate, jump boards.
- Not ported from Driftline: damage, crumple, fire, roll-overs.
