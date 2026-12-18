# Kids UI (DeepSeek-owned)

Toddler-facing screens for Bluey and Safari. Pure DOM/CSS/JS, no framework, no
engine imports. This folder only imports its own CSS. The real game adapter was
not present when this UI was written, so everything here has only been checked
against the clearly labelled simulated fixture in `tools/kids-ui/`.

## Entry

```js
import { mountKidsUI } from './src/kids/ui/kids-ui.js';

const cleanup = mountKidsUI(rootElement, { catalog, game });
// later: cleanup();
```

`mountKidsUI` returns a cleanup function. Calling it releases held controls
through the input bridge, unsubscribes from `game.subscribe`, removes its
listeners and removes the `.kids-ui` element. Mounting again on the same root
cleans up the previous mount first.

## Catalogue (plain data, no URLs to models or loaders)

This is the proposed shape. Codex can rename fields, but please keep it plain
data and confirm the final shape before integration.

```js
{
  modes: [ // or { bluey: {...}, safari: {...} }
    { id: 'bluey',  label: 'Bluey',  subtitle: 'Drive with Bluey or Bingo', thumbnail: '/cars/thumbs/kid-bluey.webp' },
    { id: 'safari', label: 'Safari', subtitle: 'Ride and see the animals',  thumbnail: '/wildlife/elephant.jpg' }
  ],
  bluey: {
    drivers: [
      { id: 'bluey', label: 'Bluey', thumbnail: '/cars/thumbs/kid-bluey.webp' },
      { id: 'bingo', label: 'Bingo', thumbnail: '/cars/thumbs/kid-bingo.webp' }
    ],
    cars: [ // at most 3 are shown
      {
        id: 'bluey', label: 'Orange 4x4',
        thumbnail: '/cars/thumbs/bluey.webp',
        thumbnails: { bluey: '/cars/thumbs/kid-bluey-bluey.webp', bingo: '/cars/thumbs/kid-bingo-bluey.webp' }
      }
      // black_pink_suv = Pink SUV, purple_coupe = Purple Coupe
    ]
  },
  safari: {
    vehicles: [
      // Only entries actually configured/approved by Codex. 3 now, up to 5 supported.
      { id: '...', label: '...', thumbnail: '...' }
    ]
  },
  settings: [ // approved adult settings only; currently toggle type only
    { id: 'sound', label: 'Sound', type: 'toggle', value: true }
  ],
  adultHoldMs: 1000 // optional, default 1000, clamped 400..3000
}
```

The UI never enables a vehicle that is not in `catalog.safari.vehicles` and
caps the list at five. `mountKidsUI` does not fetch model URLs, terrain, animals
or car files: opening the home screen only shows the supplied thumbnails.

## Game adapter (proposed, awaiting Codex confirmation)

```js
game.start({ mode: 'bluey', driverId, carId }); // Bluey
game.start({ mode: 'safari', carId });          // Safari: no driverId
game.pause();
game.resume();
game.retry();
game.exit();
game.setSettings({ sound: true });              // only descriptors from catalog.settings
game.subscribe(onState);                        // returns an unsubscribe function
game.input.set({ left, right, go });            // separate input bridge (proposed name)
```

The UI calls methods only when they exist. `Play again` / `Try again`/`Retry`
is shown only if `game.retry` exists and `state.retryable !== false` (and
`state.canRetry !== false`). `Home` is shown only if `game.exit` exists and
`state.canHome !== false`. `game.start` may return a promise; a thrown error or
rejected promise shows the recoverable error screen. State events are expected
to drive every transition; a missing state event falls back to a usable screen
after 1.6 s.

### State passed to `subscribe`

`status` is one of `idle | loading | playing | paused | finished | error`.
`mode` is `bluey | safari` (may be omitted while idle).

Optional fields the UI already reads (all escaped / text-only):

- `message`: loading text or error message.
- `progress`: measured loading progress `0..1`. If it is not a finite number in
  range, the loading screen shows only a simple message and a spinner.
- `detail`: small technical detail on the error screen (for adults).
- `retryable`, `canRetry`, `canHome`: action availability flags.
- `rival`: `{ driverId, carId }` or `{ label, carLabel }` for the Bluey HUD.
  The UI resolves IDs through the catalogue.
- `vehicleLabel` or `carLabel`: optional override for the Safari HUD badge.
- `stop` (also accepts `sighting` / `encounter`):
  `{ number, total, animal, fact, seen, photo, photoUrl? }`.
  `number` is 1-based. `seen` and `photo` show as pills; `photoUrl` shows a
  thumbnail if supplied. Nothing is invented when the runtime supplies nothing.
- `summary`: short plain-text line on the finished screen.
- `driverLabel`: fallback only if the UI lost its local Bluey selection.

The UI does not replace driving, automatic steering, rival behaviour, route
length, physics timing, cameras, audio, sighting sequence or animal motion.

### Input bridge (proposed)

- `game.input.set({ left, right, go })` is called on every press/release change.
- Controls are `left`, `right` and `go`. They are the broad toddler controls;
  Codex decides what they mean, including automatic steering and thresholds.
- The UI releases all three (sends `false`) on pause, resume, retry, exit, focus
  loss (`window.blur`), tab hidden, pointer cancellation, moving a finger
  outside a held control and unmount. On focus loss while playing it also calls
  `game.pause()` once if available and lets the engine's state event drive the
  paused screen.
- If Codex prefers another bridge name or shape, only `sendInput` and the
  pointer handlers in `kids-ui.js` need changing.

## Adult controls

- `Grown-ups` is on the home screen only and opens by press-and-hold
  (`adultHoldMs`, default 1000 ms), not by a tap. It shows only toggles from
  `catalog.settings` and calls `game.setSettings({...})` with the approved values.
- Sound is included only when `catalog.settings` contains a `sound` toggle.
- No graphics switches, tablet detection, camera controls, garage, lap/time
  statistics or maps are added to the child-facing screens.

## File map

- `kids-ui.js`: `mountKidsUI`, local UI state, screen builders, input/pointer
  handling, cleanup.
- `kids-ui.css`: scoped `.kids-ui` styles, responsive rules for tablet
  landscape/portrait, phones and small PC viewports.
- `tools/kids-ui/index.html`, `fixture.js`: standalone fixture with a clearly
  labelled simulated adapter. Not connected to the game.
- `tools/kids-ui/check.cjs`: isolated Playwright PC checks for the fixture.
