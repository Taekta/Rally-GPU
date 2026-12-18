// Land beyond the original 2,048 m square. All fields use world metres.
// Positive inland distance, sea level, rock, sand, salt and green cover have
// the same meanings here as on the coast, including for tyres and grass.
import { noiseJ, ss } from '../noise.js';

export const CORE = 1024;
const sq = x => x * x;
const oval = (x, z, rx, rz) => Math.sqrt(sq(x / rx) + sq(z / rz));
const join = (a, b, width) => Math.max(a, b) + 0.25 * width * sq(Math.max(0, 1 - Math.abs(a - b) / width));

// Two broad shoulders with narrow points enclosing the old bay. Use the
// distance from each shore, so even a westward spit has dunes on BOTH sides.
function coast(x, z, warp) {
  const n = -z, south = z > 0;
  let d = x + 265;
  if (x < 480 && Math.abs(z) > 280) {
    const shoulder = south
      ? oval(x + 465, z - 1640 + 0.09 * (x + 460), 795, 385)
      : oval(x + 495, n - 1590 - 0.18 * (x + 490), 935, 412);
    const point = south
      ? oval(x + 1240, z - 1710 - 0.14 * (x + 1240), 552, 205)
      : oval(x + 1310, n - 1470 + 0.23 * (x + 1310), 537, 243);
    const cape = join((1 - shoulder) * 388, (1 - point) * 228, 88);
    d += (join(d, cape, 138) - d) * ss(280, 980, Math.abs(z));
  }
  return d + warp;
}

// The eastern dry valley opens to the south. Side walls are gentle enough
// to cross between the harder spurs. The pale gravel bars break up its floor.
const valleyX = z => 1475 + 147 * Math.sin(z / 235) + 53 * Math.sin(z / 88 + 1.2);
const estuaryZ = x => 1455 + 67 * Math.sin(x / 133) - 37 * Math.sin(x / 69);

// Remnants of the broken eastern rim, with different heights and widths.
export const SPIRES = [
  [570, -1340, 27, 21, 32], [591, -1325, 17, 12, 18], [614, -1302, 14, 21, 34],
  [625, -1309, 9, 12, 24], [618, -1286, 12, 11, 14], [654, -1263, 9, 14, 9],
  [641, -1260, 9, 7, 5], [665, -1324, 11, 8, 21], [925, -1554, 22, 13, 21],
  [931, -1538, 13, 12, 14], [955, -1525, 11, 9, 9],
];

export function outerLand(x, z, out) {
  const broad = noiseJ(x / 233 + 2, z / 233 - 5) - 0.5;
  const bend = noiseJ(x / 83 + 4, z / 92 + 3) - 0.5;
  const fleck = noiseJ(x / 27 - 7, z / 26 + 2) - 0.5;
  const warp = 82 * broad + 32 * bend + 9 * fleck;
  const d = coast(x, z, warp);
  out.d = d;
  out.lat = out.slat = 1000;
  out.fresh = out.rock = out.wadi = out.pan = out.pool = out.thin = 0;
  // Cut the mouth through both sides of the beach so the inlet joins the
  // ocean without a thin sand dam at the original waterline.
  let mouth = 0;
  if (x > -1140 && x < -900 && z > 1270 && z < 1560) {
    const across = Math.abs(z - estuaryZ(x) + 18 * bend + 5 * fleck);
    mouth = ss(-1140, -1060, x) * ss(-900, -975, x) * ss(36, 14, across);
  }
  if (d < 0) {
    out.h = Math.min(-1.65 * mouth, -Math.min(32, -d * 0.031 + 1.1 * (1 - Math.exp(d / 23))));
    return out;
  }
  const inland = ss(34, 206, d);
  const rolling = 10.5 + broad * 13 + bend * 4 + fleck * 1.05;
  const ripple = (noiseJ(x / 8.5, z / 9.5) - 0.5) * 0.27;
  let h = Math.min(d, 40) * 0.059 + rolling * inland + ripple * ss(18, 53, d);
  const dune = ss(20, 57, d) * ss(172, 95, d);
  h += dune * (1.6 + 1.35 * Math.sin(d / 13 + bend * 4) + 0.52 * fleck);

  // Wind-carved bluffs above the north cape. An easy climb along the spine,
  // cut by two lower saddles, with broken rock only on the seaward shoulders.
  if (x < 40 && z < -1060) {
    const spine = Math.abs(z + 1490 - 0.16 * (x + 1270) + 65 * Math.sin(x / 187) + warp * 0.65);
    // Part of the climb stands up as rock, in separate stretches: the line swings in and out in big bays and small corners,
    // the height changes along it, and between stretches it falls back to a plain slope (owner: "a bit too straight").
    const crown = 29 + 16 * Math.sin(x / 111 + 2) + 12 * broad;
    const bay = noiseJ(x / 118 + 3, z / 104 + 6) - 0.5, corner = noiseJ(x / 43 + 5, z / 39 - 8) - 0.5, chip = noiseJ(x / 16 - 2, z / 17 + 4) - 0.5;
    const wall = 94 + 100 * bay + 46 * corner + 13 * chip;
    const there = ss(0.36, 0.50, noiseJ(x / 104 - 4, z / 117 + 2)), back = 10 + 34 * noiseJ(x / 37 + 11, z / 35 + 1), low = 0.3 + 0.45 * noiseJ(x / 29 - 9, z / 33);
    const wide = 4 + 3 * (corner + 0.5) + 34 * (1 - there);
    // No wall in the low saddles: those stay the ways across.
    const bluff = low * ss(wall + wide, wall - wide, spine) + (1 - low) * ss(wall - back + wide, wall - back - wide, spine);
    const part = 0.62 * ss(19, 29, crown);
    const ridge = ((1 - part) * ss(210, 28, spine) + part * bluff) * ss(0, 90, d) * ss(30, -540, x);
    h += ridge * crown;
    out.rock = ss(0.17, 0.53, ridge) * ss(1, 0.65, ridge) * ss(19, 36, crown + fleck * 18) * 0.2;
    out.rock = Math.max(out.rock, ss(0.1, 0.6, 4 * bluff * (1 - bluff)) * ss(0.45, 0.9, there) * ss(0.2, 0.5, part) * ss(7, 14, ridge * crown));
    // The ocean-facing slopes catch more rain than the bare ridge.
    out.fresh = ss(15, -515, x) * ss(-1060, -1230, z) * ss(45, 141, d)
      * (0.28 + 0.66 * ss(-0.2, 0.31, bend + 0.56 * broad)) * (1 - 0.68 * ridge);
  }
  // Tableland. Wind gaps separate a long high table, two smaller buttes and a
  // short outcrop. A broad grassy ramp on the west gives access to the top.
  let gully = 0;
  if (z < -980 && x > -420 && x < 1500) {
    const u = x + 47 * bend + 14 * fleck, v = z + 76 * broad + 28 * bend + 9 * fleck;
    const rim = Math.min(
      (oval(u - 265, v + 1580 - 0.19 * (u - 265), 375, 211) - 1) * 208,
      (oval(u - 856, v + 1370 + 0.32 * (u - 856), 144, 108) - 1) * 106,
      (oval(u - 1012, v + 1720, 201, 138) - 1) * 134,
      (oval(u - 625, v + 1844, 72, 64) - 1) * 70
    );
    const ramp = ss(210, 0, u) * ss(196, 68, Math.abs(v + 1630));
    // Two rock walls with a shelf between them, each wandering on its own line; only the ramp keeps the long even slope.
    const cut = noiseJ(x / 34 + 2, z / 31 - 7), nick = noiseJ(x / 15 - 6, z / 16 + 9);
    const bay = noiseJ(x / 127 - 5, z / 113 + 8) - 0.5, cove = ss(0.58, 0.80, noiseJ(x / 47 + 13, z / 43 - 3));
    const foot = 26 + 78 * bay - cut * 24 - nick * 8 - cove * 24, part = 0.22 + 0.55 * cut;
    const crest = foot - 12 - noiseJ(x / 52 + 9, z / 47 - 10) * 40;
    // in places the lower wall has fallen down to a plain slope, elsewhere the two walls stand as one
    const fallen = ss(0.52, 0.72, noiseJ(x / 71 + 21, z / 66 + 5)), lowRun = 5 + 4 * nick + 24 * fallen, highRun = 6 + 5 * cut;
    // A grassy gully on the south side of each smaller butte keeps a way up.
    gully = Math.max(v > -1370 ? ss(46, 22, Math.abs(u - 856)) : 0, v > -1720 ? ss(52, 26, Math.abs(u - 1012)) : 0);
    const easy = Math.max(ss(0, 0.5, ramp), gully), long = Math.max(ramp, 0.6 * gully);
    const walls = part * ss(foot + lowRun, foot - lowRun, rim) + (1 - part) * ss(crest + highRun, crest - highRun, rim);
    const top = walls + (ss(28 + 52 * long, -30 - 102 * long, rim) - walls) * easy;
    const skirt = ss(112, -24, rim);
    const rise = 24 + 21 * ss(580, 390, u) + 11 * ss(-1490, -1810, v);
    h += skirt * (11 + bend * 4) + top * (rise + 7 * broad + 1.2 * fleck);
    out.rock = Math.max(out.rock, ss(0, 0.58, 4 * top * (1 - top)) * (1 - ramp) * (1 - gully) * (0.91 + 0.17 * fleck));
    out.thin = 0.63 * skirt;
    if (x > 520 && x < 1000 && z > -1600 && z < -1230) {
      let stone = 0;
      for (const [cx, cz, rx, rz, rise] of SPIRES) {
        if (Math.abs(x - cx) > 1.5 * rx || Math.abs(z - cz) > 1.5 * rz) continue;
        // Tilted planes and worn corners give each crag a broken crown and
        // a shallow apron of scree below the steeper sandstone face.
        const a = (x - cx + 4 * fleck) / rx, b = (z - cz + 3 * bend) / rz;
        const split = noiseJ(x / 5 + 8, z / 7 - 39) - 0.5;
        const face = Math.max(Math.abs(a + b * 0.18), Math.abs(b - a * 0.26),
          Math.abs(a * 0.58 + b * 0.73), Math.abs(a * 0.71 - b * 0.61)) + 0.16 * split;
        const apron = ss(1.23, 0.48, face), wall = ss(0.85, 0.47, face);
        const peak = rise * (0.26 * apron + 0.74 * wall) * (1 + 0.16 * split + 0.14 * a - 0.09 * b);
        if (peak > 0) stone = join(stone, peak, Math.min(3, peak));
      }
      h += stone;
      out.rock = Math.max(out.rock, ss(0.15, 2.6, stone));
    }
  }
  if (x > 1000 && z < 1280) {
    const cross = Math.abs(x - valleyX(z) + 32 * bend + 10 * fleck);
    const active = ss(1000, 1210, x) * ss(1260, 665, z);
    const bank = ss(44, 194, cross);
    const shoulders = ss(476, 224, cross) * active;
    const floor = ss(140, 40, cross) * active;
    h += bank * shoulders * (24 + broad * 28 + bend * 8 + 7 * Math.cos(z / 87 + x / 205));
    h += (6.5 + 1.1 * bend + 0.4 * fleck + 0.9 * Math.sin(z / 170) + ripple - h) * floor;
    // Bars end in grass instead of reading as a pair of tyre marks.
    const width = 32 + 15 * Math.sin(z / 74) + 24 * bend;
    const bar = ss(width + 17, width - 11, cross + 16 * bend + 9 * fleck)
      * ss(-0.23, 0.13, broad + 0.48 * bend + 0.21 * fleck) * active;
    h -= bar * (1.24 + 0.5 * bend);
    out.wadi = bar;
    out.thin = Math.max(out.thin, floor * (0.36 + 0.42 * bar));
    out.fresh = Math.max(out.fresh, ss(195, 74, cross + warp * 0.54) * active * (1 - bar) * (0.85 + 0.3 * bend));
    // Steep-sided granite knolls in clusters on the eastern bank.
    const knobs = noiseJ(x / 115 + 24, z / 129 - 5) + 0.16 * fleck;
    const tier = 0.4 + 0.5 * (broad + 0.5);
    const rock = (tier * ss(0.60, 0.645, knobs) + (1 - tier) * ss(0.70, 0.745, knobs)) * shoulders * bank * (1 - gully);
    h += rock * (21 + 13 * bend);
    out.rock = Math.max(out.rock, ss(0.23, 0.68, rock));
  }
  // The southern inlet floods from the sea at its western end, with a
  // shallow marshy head and a dry way round it on both sides.
  if (z > 1080 && x < 758) {
    const arm = Math.abs(z - estuaryZ(x) + 23 * bend + 7 * fleck);
    const water = Math.min(arm - (34 + 19 * Math.sin(x / 85) + 14 * broad),
      (oval(x - 290, z - 1500 + 25 * bend, 187, 118) - 1) * 120 + fleck * 12);
    const cut = ss(-1150, -980, x) * ss(610, 398, x) * ss(0, 24, d);
    const bank = ss(148, 3, water) * cut;
    h += (Math.max(-2.6, Math.min(3, water * 0.061)) + ripple * 0.37 - h) * bank;
    h += (Math.min(h, -1.65) - h) * mouth;
    out.fresh = ss(150, 35, water + warp * 0.93) * ss(-1.7, 2, h) * cut;
    out.thin = bank * 0.57;
    // A low green divide between the inlet and the open beach.
    const rise = ss(1, 0, oval(x + 1030, z - 1770 + 20 * bend, 495, 173));
    h += rise * (12 + 7 * broad) * ss(20, 130, d);
  }
  // Sickle-shaped salt flat with a grassy tongue and an arc of amber dunes.
  if (z > 1010 && x > 474) {
    const basin = ss(534, 928, x + warp) * ss(1070, 1430, z - warp);
    const phase = (x * 0.78 + z * 0.34 + 55 * broad + 21 * bend + 2 * fleck) / 16;
    const sand = basin * ss(-0.47, 0.22, broad - bend * 0.51 + 0.16) * ss(2150, 1850, z);
    const crest = sq(0.5 + 0.5 * Math.cos(phase));
    h += basin * (8 * broad + 3.5) + sand * (4 + 8 * crest + 4 * bend);
    out.wadi = Math.max(out.wadi, ss(0.25, 0.93, sand + 0.18 * fleck));
    out.thin = Math.max(out.thin, sand);
    const edge = oval(x - 1320, z - 1530 + 0.27 * (x - 1320), 388, 204) + 0.17 * bend + 0.06 * fleck;
    const tongue = oval(x - 1545, z - 1674, 200, 190) + 0.14 * bend;
    const q = Math.max(edge, 2 - tongue);
    h += (8.2 + 0.17 * bend + 0.05 * fleck - h) * ss(1.39, 0.96, q);
    out.pan = ss(1, 0.86, q);
    out.wadi *= 1 - out.pan;
  }
  out.h = h;
}
