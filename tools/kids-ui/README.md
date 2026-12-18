# Kids UI fixture and PC checks (SIMULATED — not the game)

This folder is owned by DeepSeek. It is a standalone fixture for the toddler
Bluey/Safari UI in `src/kids/ui/`. The adapter here is simulated: nothing in
this folder loads the renderer, models, terrain, animals or the old Rally
module, and passing these checks does not mean the real game is integrated.

## Open the fixture on the existing dev server (port 5310)

- On this computer: `http://localhost:5310/tools/kids-ui/`
- On your phone (Tailscale): `https://99a.taile3622d.ts.net:5310/tools/kids-ui/`

The fixture page has a permanent top strip: "UI FIXTURE · simulated engine, not
connected to the game". Safari vehicle names ("Sample 1"–"Sample 5") and their
pictures are placeholders for layout checks only; they are not a vehicle choice.

Useful fixture URLs (change the query string on the same page):

| Query | What it demonstrates |
| --- | --- |
| (none) | 3 configured Safari vehicles, simple loading message, normal simulated tour |
| `?vehicles=5` | 5 configured Safari vehicles (the component supports up to 5) |
| `?loading=progress` | Measured loading progress bar with percent |
| `?loading=slow` | Longer loading screen for looking at it |
| `?scenario=error` | First Start fails with a recoverable error; Try again works |
| `?scenario=hard-error` | Error without Try again (Home only) |
| `?scenario=reject` | `game.start()` returns a rejected promise; Try again works |
| `?noretry=1&noexit=1` | Adapter without retry/exit; Play again/Home are hidden |
| `?hold=1500` | Longer Grown-ups press-and-hold (default 1000 ms, allowed 400..3000) |

In the fixture the simulated Bluey race finishes after about 9 seconds and the
simulated Safari tour moves through its 12 stops every 3.6 seconds, then shows
the finished screen. Pause, Resume/Go, Play again, Home and Grown-ups settings
all work against the simulated adapter.

## Run the PC checks

Keep the existing project server running on port 5310, then from
`E:\Z Current Projects\Rally-GPU`:

```powershell
node tools/kids-ui/check.cjs
```

Optional environment variables:

- `SHOTS_DIR=C:\some\folder` saves screenshots for visual review.
- `KIDS_UI_URL=...` points at another copy of the fixture page.
- `CHROME_PATH=...` uses a specific Chrome executable for headless Playwright.

The script uses an isolated headless Chrome (the same Playwright runtime as the
existing checks under `tools/headless` and `tools/wildlife`). It never starts a
second server, never reads or controls a browser on the owner's desktop and
never touches a physical device, ADB or an APK.

Latest fixture run (17 December 2026): **22 passed, 0 failed** against the
simulated adapter. Covered:

- Launcher: two picture choices, no canvas/3D, no model requests; static import
  check that `kids-ui.js` imports only its own CSS.
- Bluey: driver-first flow, Back, Start disabled until a car is picked, all six
  driver/car payloads and runtime rival labels, driver-specific thumbnails,
  rapid repeated Start taps (4 taps → 1 start call).
- Safari: exactly the 3 configured vehicles, 5-vehicle support and component
  cap at 5 (a 6-entry catalog shows 5), no `driverId` in the Safari payload, no
  steering/GO controls, big Pause and Go/Resume actions, all 12 stops with
  animal/fact/count/Seen/Photo state, HUD patched without rebuilding, Play again
  and Home.
- Pause/Resume/Play again/Home adapter calls, dialog focus on the primary
  action, rapid repeated taps on Play again and Home (no double-fire and no
  fall-through to a mode card on 375x812).
- Loading: no progress bar when unmeasured; measured 16 → 34 → 52 → 70 → 88%
  when supplied.
- Errors: recoverable (Try again + Home → retry plays), unrecoverable (Home
  only), rejected start promise (Try again → plays), missing retry/exit methods
  (Play again/Home hidden, grown-up note shown instead).
- Grown-ups: short tap ignored, press-and-hold opens, only approved settings
  (Sound) shown, toggle calls `setSettings({ sound: false })`, Escape closes.
- Touch via CDP in Bluey: single held touch, two-finger hold (Left + GO),
  sliding outside releases, `touchCancel`, window blur releases and pauses,
  engine-side pause releases, tab hidden releases and pauses. Last bridge value
  is always all-false and no `.kui-held` visual is left behind.
- Mounting: mounting twice on the same root leaves 1 `.kids-ui`, 1 subscriber,
  1 GO, 2 steering pads; cleanup sends all-false input; unmount leaves 0 UI and
  0 subscribers; mounting again restores one copy.
- Viewport sweep (UI stage sizes): tablet landscape 1280×800 (viewport
  1280×828 including the 28 px fixture strip), tablet portrait 800×1280
  (viewport 800×1308), phone landscape 812×375 (viewport 812×403), phone
  portrait 375×812 (viewport 375×840) and small PC 568×320 (viewport 568×348).
  On every main screen and the 5-choice Safari picker: no clipped or overlapping
  buttons, all buttons inside the stage and hit-testable at their centre, min
  touch size 42 px or more (34 px only for the small Grown-ups pill on the
  compact <450 px-high layout), no dialog scrolling, no vertical/horizontal
  overflow and wheel input does not scroll the page.

## What these checks do NOT prove

- No real engine adapter was available when this was written. All checks are
  fixture-only against the simulated adapter.
- Nobody has launched the real game with this UI, requested models/terrain
  through the real adapter, or measured renderer/geometry/loading/route/
  physics/animation/audio faults.
- No 30 FPS or S6 Lite (SM-P610) performance claim is made; that stays
  unverified until a separately authorised physical-device test.
- No APK, Gradle or Capacitor sync was run for this UI work. `npm run build`
  passed with the existing entry HTML only (the fixture is not a production
  entry and `src/kids/ui/**` is not imported by `src/main.js` yet).

## Files

- `index.html`, `fixture.css`, `fixture.js`: fixture page, label, simulated
  game adapter and `window.__kidsFixture` helpers for the checks.
- `check.cjs`: Playwright checks described above.
- UI source lives in `src/kids/ui/` (`kids-ui.js`, `kids-ui.css`, `README.md`).
