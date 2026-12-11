# Safari plan (full plan, 2026-12-10)

Status 2026-12-10 17:25: steps A to E are built by the main chat (the owner dropped the helpers). Not yet committed.
Animals were also made 1.35 times bigger. Screenshots: docs/safari-shots. See HANDOFF.md for what is next.
Change 2026-12-10 (owner: "less traveled roads, more natural"): the Safari no longer uses the rally road. It has its own faint two-rut bush track on the new land (1.7 km); the rally road is a long 4.26 km loop round the outside of the new land, out of sight of the two scenes (owner's choice).

A guided tour on a bigger map. No race and no timer. The car drives itself and you spot animals.
The bigger map is shared with the rally.

Owner's pictures of the look wanted: docs/safari-ref/1.webp (golden plain, big acacia, giraffes,
zebras far off, blue hills) and docs/safari-ref/2.webp (waterhole, elephants, baobab, acacia grove).
They come from the owner's Gemini Terrain savanna (E:\Z Current Projects\Gemini Terrain\valley-clone).

## How it gets built
- Cheaper helper models do the building, one at a time (they share files, and browser tests must not
  run side by side). Each helper sends screenshots back; the main chat checks them against the
  pictures before the next step starts.
- Progress is reported as % remaining, never as time.
- Size of each step, as a share of the whole job: A 30%, B 25%, C 15%, D 15%, E 15%.

## What we take from Gemini Terrain
- Pictures (cloud sheet, far-hill shapes, canopy paint) work here as they are.
- Colours and light numbers are copied exactly.
- Its painted shader code is WebGL and cannot run in this WebGPU game. The look is rebuilt here the
  same way the trees and animals already were.

## Step A: bigger map, 2 x 2 km
- One shared size number in src/world/coast.js (HALF 512 -> 1024, grid 513 -> 1025, still 2 m cells).
  Every hard-typed 512 that means "map edge" reads that number instead (ground, sea, sea-mesh, grass,
  trees, car).
- Today's coast stays exactly where it is, in the middle. There is 512 m more sea to the west and
  512 m more land to the north, south and east. The coastline carries on north and south.
- The road, tyre marks and road grid are not touched in this step (the road stays where it is).
- Far ground gets cheaper with distance so the phone keeps its speed.
- Done when: the game loads on PC and at phone size, flying to x = 900 shows real ground, grass and
  trees, the rally still drives a full lap, and draw calls, triangles and FPS at the start line are
  reported before and after.

## Step B: two places that look like the pictures
- Golden plain (picture 1): wide flat plain in the new east land, tall golden grass, one giant
  flat-top acacia with bushes under it, a band of low green bushes behind, a giraffe herd with a
  calf near the tree, zebras further off.
- Waterhole (picture 2): shallow bright-blue pool with a green ring of short grass, patchy golden
  grass with bare ochre ground, elephants at the water, a baobab and an acacia grove behind.
- Far blue hills all round the horizon (three long low ranges, colours from Gemini Terrain's
  savanna-ridges.js).
- Midday light: bright blue sky, clear air, white heaped clouds (numbers from Gemini Terrain's
  savanna-lighting.js). It is a switch in Settings (Evening / Midday). The rally keeps Evening
  unless the owner switches it. Safari will use Midday.
- Links to jump straight there: ?place=plain and ?place=waterhole.
- Done when: a screenshot from each place, side by side with its picture, matches in colours,
  grass, trees, animals, hills and sky, on PC and at phone size.

## Step C: longer road and more herds
- One long rally loop: today's coast section stays, the east side runs out past the golden plain
  and the waterhole and back.
- Road grid and tyre-mark picture cover the new road.
- More herds, spread over the new land, each kind visible from the road.
- Done when: a computer car drives the full new loop without leaving the road, and the rally menus,
  map and lap count still work.

## Step D: the Safari ride
- A Safari button on the rally home menu. One car, no rivals, no clock, Midday light.
- The car drives itself at about 30 km/h (same driver the computer cars use), slows and stops when
  a herd is close to the road, then drives on. A Stop / Go button lets you hold it.
- Slow camera beside the car. Drag to look around; it eases back after a few seconds.
- Done when: on PC and at phone size, one full loop shows all 7 kinds with no input.

## Step E: spotting
- A Photo button (Space on PC). The animal nearest the middle of the view gets ticked off.
- A list of the 7 kinds that fills in, with one short line about each animal.
- At the end of the loop: how many kinds you found, with Ride again and Back to menu.
- Done when: all 7 can be spotted on PC and on phone, and the summary shows.

## Choices made (owner can change any)
1. Safari is a button in the rally menu.
2. Spotting uses a Photo button.
3. The car drives itself, with a Stop / Go button.
4. Safari uses the rally road.
5. One short line about each animal.
6. The rally gets one long loop on the bigger map.
7. Midday light for Safari, Evening stays for the rally, switch in Settings.

## Rules for every helper
- Work only in E:\Z Current Projects\Rally-GPU. Read from Gemini Terrain only; never change it.
- Edit the real files. No branches, no copies of the app, no git commit, no stash.
- Change only what the step says. No tidying, no other look changes.
- The dev server already runs on port 5310. Do not start another one.
- One browser test at a time. Check at PC size and at 375 x 812.
- No emojis, no frosted glass, no placeholders. If something does not work, say so plainly.
- Report in plain words with % remaining, and list the screenshot files.
