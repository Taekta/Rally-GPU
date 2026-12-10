// Copied word for word from Gemini Terrain valley-clone/js/infinite/savanna-animal-model.js (2026-12-09); only the three import changed to three/webgpu.
import * as THREE from 'three/webgpu';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Adult size in world metres. Source shoulder heights are measured in each GLB's scene units.
// Birds and giraffes use upright head height. Tail, horns and trunk don't drive the scale.
// stride = metres the body travels per walk cycle with the planted feet standing still. Measured from each rig's
// feet (2026-11-21, after the animal tour video showed sliding feet): legs play at speed x cycle / stride.
export const KINDS = {   // also read by animal-sandbox.html
  // 2026-12-03, owner 'add ostrich', 'make it walk': its own clip only stood (now Idle); Walk made by
  // tools/animals/ostrich_walk.cjs (2 model units per 1 s cycle, about 1.0 m at this size). Placed by NEW_ANIMALS.
  // 2026-12-03 (Gemini notes): its Idle curled the whole head and neck inside the body for about 1.5 s; soften keeps part of the
  // neck bend (bones 12_066 to ..._075, the neck the head-turn also uses).
  ostrich:          { height: 2.4, stride: .9, speed: .9, herds: 0, n: [0, 0], soften: { clip: 'Idle', bones: /_0(6[6-9]|7[0-5])$/, keep: .4 } },   // stride 1.0 -> .9 (2026-12-03, measured, slid 6-8 cm)
  // 2026-11-25, owner: 'replace our zebra'. New zebra.glb = planeta-elefante's Zebra (Sketchfab, CC-BY 4.0, 2,508 triangles,
  // was Jungle Jim's cartoon zebra, 20k; old file in tools/animals/old/zebra_jungle_jim.glb). Clips renamed by
  // tools/animals/rename_clips.cjs: Walk, Idle, Run, HeadNod (head dips halfway), LieDown. No eating clip (the old
  // zebra had none either): it stands when the others graze.
  // Its Walk moves the front hooves 0.59 to 0.74 m per cycle and the back ones 1.03 to 1.14 m (made that way), so the
  // middle value .88 splits the slide between them, as for the rhinos.
  zebra:            { extras: ['HeadNod'], height: 1.75, measureClip: 'Idle', stride: .88, speed: .58, herds: 12, n: [5, 9] },
  elephant_b:       { extras: ['rest', 'idle down', 'idle trumpet', ['drop', 'sleep*', 'wakeup']], shoulder: [3.0, 1.25], stride: 2.47, speed: 1.2, herds: 8, n: [3, 5] },
  // 2026-11-22, owner: 'giraffes are moving too fast'. Walk speed 1.2 -> 0.8 (the legs follow it, so no sliding), and calm = how
  // fast the standing and eating clips play (1 = as made; 0.55 = slow, heavy animal). Same for the other giraffe and the calf.
  // 2026-12-03, owner: 'standing giraffes move too fast': calm .55 -> .4 (calf .6 -> .45); the sandbox line-up now uses calm too.
  // 2026-12-03, owner: 'delete giraffe b': giraffe_rigged removed (file in tools/animals/old; its settings were height 5.0,
  // stride 5.1, herds 4, n [2, 3]); Giraffe A takes its 4 herd spots, so herds 5 -> 9.
  // 2026-12-03, owner: 'remove the eating action for giraffes, no eating, no drink, nothing where they bend': noEat (they stand
  // instead) and the drinking extra taken out (was extras: [['StartDrinking', 'loopDrinking*', 'EndDrinking']]).
  giraffe_motions:  { noEat: true, height: 5.2, measureClip: 'loopIdle01', stride: 2.43, speed: 0.8, calm: 0.4, herds: 9, n: [2, 4] },
  // 2026-11-22: calf 3.1 m, 60 % of the adult, as in the owner's reference scene (Savanna Contemplation: giraffe 5.0 m, calf 3.0 m); was 2.55 m, stride 1.18
  // (later the same day: the owner's picture, 'must match', has a much smaller calf, about a third of the adult: back to 2.55 m)
  giraffe_calf:     { asset: 'giraffe_motions', noEat: true, height: 2.55, measureClip: 'loopIdle01', stride: 1.18, speed: 0.75, calm: 0.45, herds: 0, n: [0, 0] },
  // 2026-12-03, owner 'Use Elephant B', 'make baby of it': Elephant A (its walk looked wrong) is out of the game; the calf is B at half size.
  elephant_calf:    { asset: 'elephant_b', shoulder: [1.5, 1.25], stride: 1.24, speed: 1, herds: 0, n: [0, 0] },
  // Both rhino files step shorter with one pair of legs than the other (Rhino A front 1.9 / back 1.57 m, Rhino B front
  // 1.1 / back 1.7 m), so no single leg speed keeps all four still: the middle value splits the slide between them.
  rhino_rebuilt:    { shoulder: [1.7, 1.16], stride: 1.73, speed: 1.0, herds: 4, n: [1, 2] },
  rhino_walk:       { shoulder: [1.75, 40], heading: 90, stride: 1.4, speed: 1.0, herds: 3, n: [1, 2], walkClip: 'CINEMA_4D_Principal' },
  // 2026-12-03 (Gemini notes checked): stride 1.25 -> 1.32 (measured from the planted feet, slide 6-8 cm), and its
  // 'Eating' only moved the mouth with the head held high: eatDip lowers the neck while it eats (stepLook).
  hippo_a:          { shoulder: [1.55, 0.0168], heading: 161, stride: 1.32, speed: 0.8, herds: 2, n: [2, 4], eatDip: 55 },
  hippo_b:          { extras: ['idle_02', 'idle_03', 'yes'], shoulder: [1.52, 0.0114], stride: .88, speed: 0.8, herds: 2, n: [2, 4] },
  // 2026-11-23, owner: 'make baby hippo and baby rhino'. Same files as the adults at about 45 % size (like the elephant and giraffe calves);
  // stride shrinks with the size so the feet do not slide. Not placed in the game yet (herds: 0).
  // 2026-11-25: strides measured from the planted feet (hippo was .56, rhino .81) and speeds lowered (was .8 / 1.0) so the
  // small legs go about 1.4 times their normal pace instead of twice.
  hippo_calf:       { asset: 'hippo_a', shoulder: [0.7, 0.0168], heading: 161, stride: .6, speed: .55, herds: 0, n: [0, 0], eatDip: 55 },
  rhino_calf:       { asset: 'rhino_rebuilt', shoulder: [0.8, 1.16], stride: 1.01, speed: .75, herds: 0, n: [0, 0] },
  // 2026-12-03, owner: 'show the other' flamingo, 'add moves': flamingo_b (7.9k triangles, smooth) had only a one-leg stand;
  // Walk and Idle made by tools/animals/flamingo_b_moves.cjs (1.0 model unit per 1.2 s cycle), one-leg stand kept as OneLeg.
  // Owner 'Yes, replace it': the game's flamingo (flocks, flamingo scene) now IS flamingo_b; the old low-poly flamingo.glb is in
  // tools/animals/old (its settings were: extras flapping, idle_Pause, sleep; stride .53).
  flamingo:         { asset: 'flamingo_b', extras: ['OneLeg'], height: 1.36, measureClip: 'Idle', stride: .47, speed: .34, herds: 0, n: [0, 0] },
  // The owner's Monkey_B3.blend has no walk, so it trots on its Run. That Run moves the pelvis forward inside the
  // file (and jumped back each loop), so the forward drift is taken out and the body moves instead.
  // 2026-11-22, owner: "Yes, add lions". The lion with a walk (Blender: leopard walk copied on, clips "Idle" and "Walk"). Not scattered
  // as herds (herds: 0): savanna-animals.js places two resting prides by hand. shoulder 2.1 model units = 1.2 m (about 0.57 m per unit).
  // stride 1.25 is an ESTIMATE (feet swing about 1.23 to 1.54 units = 0.7 to 0.9 m): measure it in the animal sandbox later.
  // paint: the colours of the old lion_b entry (savanna-animal-paint.js is keyed by model file name). Sounds: 'lion_walk' -> group 'lion'.
  lion_walk:        { shoulder: [1.2, 2.1], paint: 'lion_b', stride: 1.25, speed: .7, herds: 0, n: [0, 0] },
  // 2026-11-22, owner: "where gazelle, leopard". Both files were already in assets but not listed. Sizes, strides and heading are first
  // guesses (herds: 0 = not placed in the game yet): check and tune them in the animal sandbox.
  // Measured 2026-11-22 in the sandbox: the gazelle's one clip (12 s) holds TWO slow walk cycles (body bobs every 5.9 s), so stride = 2 x 1.2 m;
  // leopard stance feet move 160 units/s over the 1.17 s Walk = 187 units, shoulder (scapula to lowest paw) 113 units = 0.75 m -> 1.24 m.
  // 2026-11-23, owner: "rig in blender": the gazelle's own clip barely moved its legs, so tools/animals/gazelle_walk.py (Blender, headless)
  // keys a real four-beat walk (1.0 s, upper legs swing +-22 degrees, knees fold) and a breathing Idle. Stride = 2 x leg 3.05 units x sin 22 / 0.6 duty
  // = 3.8 units = 1.0 m per cycle. The old Animation clip is gone.
  // Later the same day (owner video: 'pretty bad, use blender'): remade with Blender IK, tools/animals/gazelle_walk_ik.py: hooves planted
  // on the ground and lifted in arcs, knees and hocks bend by IK. Body travels 3.6 units = 0.96 m per 1.0 s cycle.
  // 2026-11-25: the loose hoof bones now hang from the legs and the front legs reach as far as the back (rebuilt in Blender);
  // planted hooves measured at 0.90 to 0.96 m per cycle.
  gazelle:          { shoulder: [0.85, 3.2], stride: 0.93, speed: 1.2, herds: 0, n: [0, 0] },
  // 2026-11-25: planted paws stood 4 to 5 cm above the ground (the swinging toes dip lower), so sink 3.5 cm. Stride measured
  // 1.23 to 1.28 m: unchanged. "Idle" was broken (stood on its tail): rewritten by tools/animals/leopard_idle.cjs.
  // 2026-12-03 (Gemini notes checked): Idle2 starts lying and ends standing, so a standing leopard dropped to the floor in
  // one frame: now played backwards first (lies down), then forwards (gets up). Stride 1.24 -> 1.1 (paws slid 9-15 cm).
  leopard:          { extras: [['-Idle2', 'Idle2']], shoulder: [0.75, 113], measureClip: 'Walk', stride: 1.1, speed: .8, herds: 0, n: [0, 0], sink: .035 },
  // 2026-11-22, owner sent 4 more models (Downloads), compressed (5 to 47 MB -> 1 to 6 MB: textures to WebP 1024, unused clips and keyframes dropped).
  // Herds: 0 (not in the game). The CC-BY-NC / CC-BY-NC-SA licences of three of them forbid selling the game: see HANDOFF.md.
  // 2026-11-25: strides measured from the planted feet (was 1.2 / .8 / 1.3). Alligator B was 1.8 m long next to A's 3.6 m:
  // now 2.5 m (height .45 -> .62). Speeds raised so the legs do not play in extreme slow motion (was .5 / .5 / .7).
  // 2026-12-03 (Gemini notes checked): its Idle slowly reared the head 38 cm with the jaws open; soften keeps a quarter of
  // the spine, neck, head and jaw movement (head now 22-32 cm high). Stride 1.68 -> 1.4 (front feet want 1.55, back feet 1.2-1.3; slid 5-19 cm).
  alligator_a:      { height: .5, stride: 1.4, speed: 1.0, herds: 0, n: [0, 0], soften: { clip: 'Idle', bones: /^(Spine|Neck|Head|fJaw)/, keep: .25 } },
  alligator_b:      { height: .62, heading: 90, stride: 1.65, speed: 1.0, herds: 0, n: [0, 0] },
  lion_cotw:        { extras: ['yawn', 'grooming', 'rest_lick_paws'], height: 1.2, measureClip: 'Walk', stride: 1.4, speed: .9, herds: 0, n: [0, 0] },
  baboon:           { shoulder: [0.56, 0.36], stride: .53, speed: .65, herds: 4, n: [6, 12], walkClip: 'Walk' },
};
export const CLIPS = {
  walk: /^(walk|walking|loopWalk|02_Walk|Loco_WalkSlow)$/i,
  idle: /^(idle|idle_01|loopIdle01|01_Idle_Ruminating|Stand_00)$/i,
  eat: /^(eating|idle_eat|loopEating|04_Eat_Browsing)$/i,
};
// Scene, sandbox and spacing use the same measured geometry and transforms.
export function measureAnimal(gltf, kind) {
  const { scene: root, animations } = gltf;
  const k = KINDS[kind];
  const clips = {};
  for (const a of animations) {
    for (const [name, re] of Object.entries(CLIPS)) {
      if (!clips[name] && re.test(a.name.replace(/^.*\|/, ''))) clips[name] = a;
    }
  }
  // extras (owner 2026-12-02: 'add them'): calm moves already in the file, played once now and then while an animal
  // stands (savanna-animals.js); stored under 'x:' + the clip name.
  // An entry is one clip name, or a list played in order (lie down, sleep, get up); * = loops for a while, - = played backwards.
  const named = (n) => animations.find((a) => a.name.replace(/^.*\|/, '') === n.replace(/^-|\*$/g, ''));
  const extras = (k.extras || []).map((e) => [].concat(e)).filter((steps) => steps.every(named));
  for (const steps of extras) for (const s of steps) { const c = named(s); clips['x:' + c.name.replace(/^.*\|/, '')] = c; }
  if (k.noEat) delete clips.eat;   // kinds that never bend down to eat: told to eat, they play their standing clip
  if (k.walkClip) clips.walk = animations.find((a) => a.name.replace(/^.*\|/, '') === k.walkClip) || clips.walk;
  if (k.inPlace && clips.walk) keepInPlace(clips.walk, k.inPlace);
  if (k.soften) soften(named(k.soften.clip), k.soften.bones, k.soften.keep);

  const measureClip = k.measureClip && animations.find((a) => a.name === k.measureClip);
  const measureMixer = measureClip ? new THREE.AnimationMixer(root) : null;
  if (measureMixer) {
    measureMixer.clipAction(measureClip).play();
    measureMixer.update(0);
  }
  // Put the forward axis on +Z before calculating length and the centre.
  const aligned = new THREE.Group();
  aligned.rotation.y = -THREE.MathUtils.degToRad(k.heading ?? 0);
  aligned.add(root);
  aligned.updateMatrixWorld(true);
  if (k.autoHeading) {
    const head = root.getObjectByName('head0_09') ?? findBone(root, /^head(?=\W|_|[0-9]|$)/i);
    if (head) {
      const center = new THREE.Box3().setFromObject(aligned, true).getCenter(new THREE.Vector3());
      const direction = head.getWorldPosition(new THREE.Vector3()).sub(center);
      aligned.rotation.y -= Math.atan2(direction.x, direction.z);
      aligned.updateMatrixWorld(true);
    }
  }
  const box = new THREE.Box3().setFromObject(aligned, true);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const scale = k.shoulder ? k.shoulder[0] / k.shoulder[1] : k.height / size.y;
  measureMixer?.stopAllAction();
  aligned.remove(root);
  root.updateMatrixWorld(true);
  const { contacts: footfalls, rest } = sampleFootfalls(root, clips.walk, k.asset || kind);
  const single = !clips.idle && !clips.eat;
  const model = {
    root, clips, scale, footfalls, stride: k.stride, heading: aligned.rotation.y,
    offset: new THREE.Vector3(-centre.x, -box.min.y, -centre.z).multiplyScalar(scale).setY(-box.min.y * scale - (k.sink || 0)),   // sink: metres
    height: size.y * scale, length: size.z * scale, width: size.x * scale,
    single, extras,
    // Animals with only a walk stand on a copy of it held where all feet are down (it used to freeze mid-stride).
    restClip: single && clips.walk ? clips.walk.clone() : null,
    restTime: clips.walk ? rest * clips.walk.duration : 0,
  };
  keepAboveGround(model, animations);
  return model;
}

// Take the forward drift out of a bone's position track, so a clip that walks inside the file plays on the spot.
function keepInPlace(clip, bone) {
  const track = clip.tracks.find(t => t.name === bone + '.position');
  if (!track) return;
  const v = track.values, t = track.times, n = t.length, span = t[n - 1] - t[0];
  if (n < 2 || span <= 0) return;
  const drift = [0, 1, 2].map(i => v[(n - 1) * 3 + i] - v[i]);
  for (let k = 0; k < n; k++) for (let i = 0; i < 3; i++) v[k * 3 + i] -= drift[i] * (t[k] - t[0]) / span;
}

// Make some bones of a clip move less: every key turns only 'keep' of the way from the clip's first pose. Once per shared clip.
function soften(clip, bones, keep) {
  if (!clip || clip.userData?.softened) return;
  const first = new THREE.Quaternion(), q = new THREE.Quaternion();
  for (const t of clip.tracks) {
    if (!t.name.endsWith('.quaternion') || !bones.test(t.name.replace(/\.quaternion$/, '').replace(/^.*\//, ''))) continue;
    first.fromArray(t.values, 0);
    for (let i = 4; i < t.values.length; i += 4) { q.fromArray(t.values, i); first.clone().slerp(q, keep).toArray(t.values, i); }
  }
  clip.userData = { ...clip.userData, softened: true };
}

// Lying, sleeping and getting-up clips went up to 32 cm under the ground (2026-12-03). The whole model is raised, moment
// by moment, until all but the lowest 1.5 % of its skin (tusk tips, an ear edge) is above the ground. Added to the clip
// as a track on the model's own position, so the game and the sandbox need no change. Once per shared clip.
const LIES = /lying|lie|sleep|^rest$|drop|wakeup|idle down/i;
function keepAboveGround(model, animations) {
  for (const clip of animations) {
    if (clip.userData?.raised || !LIES.test(clip.name.replace(/^.*\|/, ''))) continue;
    const { body, inner } = cloneAnimal(model), mixer = new THREE.AnimationMixer(inner), action = mixer.clipAction(clip).play();
    const skins = []; inner.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
    const N = 48, v = new THREE.Vector3(), times = [], need = [];
    for (let i = 0; i <= N; i++) {
      times.push(clip.duration * i / N);
      action.time = Math.min(times[i], clip.duration - 1e-4); mixer.update(0); body.updateMatrixWorld(true);
      const ys = [];
      for (const s of skins) { s.skeleton.update(); for (let k = 0; k < s.geometry.attributes.position.count; k += 4) ys.push(s.getVertexPosition(k, v).applyMatrix4(s.matrixWorld).y); }
      ys.sort((a, b) => a - b);
      need.push(Math.max(0, -(ys[Math.floor(ys.length * .015)] ?? 0)));
    }
    mixer.stopAllAction();
    if (Math.max(...need) < .04) continue;
    const base = model.root.position, values = need.flatMap((h, i) => [base.x, base.y + Math.max(h, need[i - 1] ?? 0, need[i + 1] ?? 0) / model.scale, base.z]);
    clip.tracks.push(new THREE.VectorKeyframeTrack('.position', times, values));
    clip.userData = { ...clip.userData, raised: true };
  }
}

export function cloneAnimal(model) {
  const inner = SkeletonUtils.clone(model.root);
  const aligned = new THREE.Group();
  aligned.add(inner);
  aligned.rotation.y = model.heading;
  aligned.scale.setScalar(model.scale);
  aligned.position.copy(model.offset);
  const body = new THREE.Group();
  body.add(aligned);
  return { body, inner };
}

function findBone(root, name) {
  let found;
  root.traverse(object => { if (!found && object.isBone && name.test(object.name)) found = object; });
  return found;
}

// Distance two animals' centres need along the line between them (ux, uz): a round body of 0.42 x length each, or,
// when they stand nose to tail, each one's half length along that line (Gemini review 2026-11-21: elephants in a
// line walked into each other). Also read by animal-sandbox.html for its "closest pair" number.
export function roomNeeded(a, b, ux, uz) {
  const along = (o) => {
    const y = o.body.rotation.y, c = Math.min(1, Math.abs(Math.sin(y) * ux + Math.cos(y) * uz));
    return .5 * (c * o.m.length + Math.sqrt(1 - c * c) * o.m.width);
  };
  return Math.max((a.m.length + b.m.length) * .42, (along(a) + along(b)) * 1.05) + .4;
}

export function walkRate(model, kind, speed = KINDS[kind].speed) {
  const clip = model.clips.walk;
  return model.stride && clip ? speed * clip.duration / model.stride : KINDS[kind].walkRate || 1;
}

export const FOOT_BONES = {   // also read by animal-sandbox.html (video debug foot markers)
  baboon: /^macaque_[lr]_(Hand|Foot)_bone$/,
  elephant_b: /Leg[12]_LoResFoot/,
  giraffe_motions: /Leg_BallSHJnt/,
  zebra: /^Bip01_[LR]_(Foot|Hand)_\d+$/,
  flamingo: /^foot[lr]_\d+_\d+$/,
  flamingo_b: /^Leg_Ankle_[LR]_/,
  rhino_rebuilt: /^[LR]_(Ankle|Wrist)/,       // back feet + front feet (Gemini review 2026-11-21: front feet had no markers)
  rhino_walk: /^Bip01_[LR]_(Foot|Hand)_/,
};

function sampleFootfalls(root, clip, asset) {
  const pattern = FOOT_BONES[asset];
  if (!clip || !pattern) return { contacts: [], rest: 0 };
  const feet = [];
  root.traverse(object => { if (pattern.test(object.name)) feet.push(object); });
  if (!feet.length) return { contacts: [], rest: 0 };
  // Sample the actual rig and find where each descending foot settles toward the ground.
  const samples = 60, mixer = new THREE.AnimationMixer(root), action = mixer.clipAction(clip).play();
  const path = feet.map(() => []);
  for (let i = 0; i < samples; i++) {
    action.time = clip.duration * i / samples;
    mixer.update(0);
    root.updateMatrixWorld(true);
    feet.forEach((foot, j) => path[j].push(foot.matrixWorld.elements[13]));
  }
  mixer.stopAllAction();
  const contacts = [], lift = new Array(samples).fill(0);
  for (const heights of path) {
    const min = Math.min(...heights), range = Math.max(...heights) - min;
    if (range < 1e-5) continue;
    const contact = min + .23 * range;
    const crossings = heights.flatMap((h, i) => h <= contact && heights[(i + samples - 1) % samples] > contact ? [i / samples] : []);
    contacts.push(...crossings);
    heights.forEach((h, i) => { lift[i] = Math.max(lift[i], (h - min) / range); });
  }
  // Rest pose: the moment the highest-lifted foot is lowest, so all feet are as close to the ground as they get.
  const rest = lift.indexOf(Math.min(...lift)) / samples;
  return { contacts: contacts.sort((a,b) => a - b).filter((phase,i,all) => !i || phase - all[i-1] > .05), rest };
}

// Only the currently audible walker calls this, after its animation mixer advances.
export function updateFootfalls(animal, walk, playStep) {
  const phase = walk ? walk.time / walk.getClip().duration : 0;
  const now = animal.mixer.time;
  const previous = animal.lastFootPhase;
  const gap = now - (animal.lastFootTime ?? -1);
  animal.lastFootPhase = phase;
  animal.lastFootTime = now;
  if (!walk || gap <= 0 || gap > .24 || previous === undefined) return;
  if (animal.m.footfalls.some(mark => phase >= previous ? mark > previous && mark <= phase : mark > previous || mark <= phase)) playStep();
}

// ---- looking around (owner 2026-12-03: 'able to turn their heads'): the neck and head bones turn a little left or right
// on top of whatever clip is playing. The clip's own pose is put back before every mixer step, so nothing adds up.
const OSTRICH_NECK_BONE = "12_066";
const UP = new THREE.Vector3(0, 1, 0), turnQ = new THREE.Quaternion(), parentQ = new THREE.Quaternion();
const GIRAFFE_NECK = {
  giraffe_motions: /^Giraffe_(Neck_(04|05|Top)SHJnt|Head_TopSHJnt)/,
  hippo_a: /^Hipo_(Neck_(01|02|Top)SHJnt|Head_TopSHJnt)/,   // 2026-12-03: hippo A and its calf never turned (same naming as the giraffe)
};
export function makeLook(body, kind) {
  let head = null;
  body.traverse((o) => { if (!head && o.isBone && /head/i.test(o.name) && !/nub|end|top|jaw|fore/i.test(o.name)) head = o; });
  const bones = [];
  // 2026-12-03: neither giraffe turned (their head bones are called ..._TopSHJnt and 'skull'), so their upper neck is named here
  const neck = GIRAFFE_NECK[KINDS[kind]?.asset || kind];
  if (neck) body.traverse((o) => { if (o.isBone && neck.test(o.name)) bones.push(o); });
  else if (kind === 'ostrich') { for (let b = body.getObjectByName(OSTRICH_NECK_BONE); b?.isBone && bones.length < 4; b = b.children.find((c) => c.isBone)) bones.push(b); }
  else for (let b = head; b?.isBone && bones.length < 4 && (b === head || /neck|head/i.test(b.name)); b = b.parent) bones.unshift(b);
  return { body, bones, base: [], yaw: 0, goal: 0, dip: 0, wait: 2 + 6 * Math.random(), max: /^giraffe/.test(kind) ? .7 : /^elephant|^rhino|^hippo/.test(kind) ? .45 : .85 };
}
// amount: 0 = look straight ahead, 1 = full turn allowed. fixed: an exact angle (the sandbox's test box).
// dip: degrees the neck bends down (2026-12-03: hippo A eats with its head lowered, KINDS eatDip), eased in and out.
export function stepLook(look, mixer, dt, amount, fixed, dip = 0) {
  look.base.forEach((q, i) => look.bones[i].quaternion.copy(q));
  mixer.update(dt);
  if ((look.wait -= dt) <= 0) { look.wait = 3 + 8 * Math.random(); look.goal = Math.random() < .35 ? 0 : (Math.random() * 2 - 1) * look.max; }
  look.yaw = fixed ?? THREE.MathUtils.damp(look.yaw, look.goal * amount, 1.6, dt);
  look.dip = dt > 0 ? THREE.MathUtils.damp(look.dip, THREE.MathUtils.degToRad(dip), 1.2, dt) : THREE.MathUtils.degToRad(dip);
  look.base = look.bones.map((b, i) => (look.base[i] || new THREE.Quaternion()).copy(b.quaternion));
  const turns = [];
  if (Math.abs(look.yaw) >= .001) turns.push(turnQ.setFromAxisAngle(UP, look.yaw / look.bones.length).clone());
  if (Math.abs(look.dip) >= .001) turns.push(new THREE.Quaternion().setFromAxisAngle(SIDE.set(1, 0, 0).applyQuaternion(look.body.getWorldQuaternion(parentQ)), look.dip / look.bones.length));
  for (const q of turns) for (const b of look.bones) {
    b.parent.getWorldQuaternion(parentQ);
    b.quaternion.premultiply(parentQ.clone().invert().multiply(q).multiply(parentQ));
  }
}
const SIDE = new THREE.Vector3();
