// WebAudio for the rally game. Uses the ElevenLabs recordings in audio/sfx/ and keeps the old
// synthesised sound as a fallback until a recording has loaded (or if it fails to load).
const SFX = import.meta.env.BASE_URL + 'audio/sfx/';   // public/audio/sfx (copied from Driftline Rally)
// Engine families: three loops (idle, mid, high) plus an optional shift one-shot and lift-off pops.
const FAM = {
  v8:     { idle: '01_trophy_truck_idle_loop', mid: '02_trophy_truck_mid_revs_loop', high: '03_trophy_truck_high_revs_loop', shift: ['04_v8_rev_blip_backfire', 4], shiftVol: .5 },
  rally:  { idle: '05_rally_car_idle_loop', mid: '06_rally_car_mid_revs_loop', high: '07_rally_car_high_revs_loop', shift: ['08_rally_upshift', 4], shiftVol: .8, pop: ['09_rally_liftoff_antilag_bangs', 4] },
  diesel: { idle: '10_dakar_truck_idle_loop', mid: '11_dakar_truck_mid_revs_loop', high: '12_dakar_truck_high_revs_loop', shift: ['13_air_brake_turbo_blowoff', 4], shiftVol: .5 },
  small:  { idle: '14_vaz_hatchback_idle_loop', mid: '15_hatchback_mid_revs_loop', high: '16_hatchback_high_revs_loop', shift: ['08_rally_upshift', 4], shiftVol: .35 },
  bus:    { idle: '17_school_bus_idle_loop', mid: '18_school_bus_driving_loop', high: '18_school_bus_driving_loop' },
  // added 2026-11-14 (owner's ElevenLabs takes 32-41). land = replaces the hard-landing sound, drift = one-shot during long slides
  monster: { idle: '32_monster_idle', mid: '33_monster_mid', high: '34_monster_high', shift: ['04_v8_rev_blip_backfire', 4], shiftVol: .5,   /* 35 rev take deleted by owner 2026-11-14 */ land: ['36_monster_landing', 1] },
  hoon:    { idle: '37_hoon_idle', mid: '38_hoon_mid', high: '39_hoon_high', shift: ['08_rally_upshift', 4], shiftVol: .6, pop: ['40_hoon_pops', 1], drift: ['41_hoon_drift', 1] },
};
// Car id -> engine family. Anything not listed (the Classics pack, Stratos, Ariel, VAZ) uses the small-engine family.
const FAM_OF = { truck: 'v8', charger: 'v8', tacoma: 'v8', baja: 'v8', tatra: 'diesel', maz: 'diesel', bus: 'bus', gmck: 'v8', elcamino: 'monster', hummerh1: 'monster', belair: 'monster', hoonicorn: 'hoon', hoonicorn_toon: 'hoon',
  evo: 'rally', lancer: 'rally', impreza: 'rally', skyline: 'rally', astra: 'rally', pk00: 'rally', pk01: 'rally', pk03: 'rally', pk05: 'rally', pk06: 'rally', pk12: 'rally', pk16: 'rally' };
const SHOTS = { landing: ['23_hard_jump_landing', 4], crash: ['24_car_wall_crash', 4], bump: ['25_car_bump_thud', 4], wheelspin: ['22_sand_wheelspin', 4],
  fence: ['26_wooden_fence_smash', 3], shack: ['27_beach_shack_smash', 3], barrel: ['28_oil_barrel_hit', 4], crates: ['29_wooden_crates_smash', 4],
  passby: ['31_rally_car_passby', 4],
  explode: ['42_car_explosion', 3], crunch: ['43_metal_crumple', 3], roll: ['44_car_roll_crunch', 3], dent: ['45_medium_dent', 3] };   // 42/43: owner's ElevenLabs takes (optional: missing files fall back to the built-in synth in explode()/crunch())
// Structure name (props.js STRUCTURES, or 'cactus') -> smash recording. Anything else picks one of the four at random.
const SMASH_OF = { fence: 'fence', stake: 'fence', snowpole: 'fence', marker: 'fence', pole: 'fence', board: 'fence', billboard: 'fence', cone: 'bump', cone_large: 'bump', barrier_plastic: 'bump', barrier_concrete: 'bump', sign_wooden: 'fence', sign_electric: 'fence', sign_post: 'fence', ruin_a: 'shack', ruin_b: 'shack', ruin_c: 'shack', gate: 'fence', cactus: 'fence',
  shack: 'shack', cabin: 'shack', hut: 'shack', shed: 'shack', outhouse: 'shack', stall: 'crates', barrels: 'barrel', crates: 'crates', tyrewall: 'bump', haybale: 'bump',
  tyres: 'bump', pallets: 'crates', cbarrier: 'bump', pipes: 'bump', sandbags: 'bump', spool: 'crates', container: 'shack', watchtower: 'shack', watertower: 'shack', garage: 'shack', gasstation: 'shack', adobe: 'shack',
  windmill: 'fence', tire_stack: 'bump', pallet_stack: 'crates', crate_stack: 'crates', barrel_stack: 'barrel', concrete_barrier: 'bump', hay_bales: 'bump', satellite_dish: 'fence', timber_shack: 'shack', corrugated_shed: 'shack', small_garage: 'shack', mechanic_workshop: 'shack', adobe_house: 'shack', desert_diner: 'shack', coastal_kiosk: 'shack', fuel_station: 'shack', roadside_market: 'crates', tarp_market: 'crates', awning_table: 'crates', open_hay_shed: 'shack', barn_storage: 'shack', two_story_outpost: 'shack', guard_tower: 'fence', grandstand: 'shack', water_tower: 'fence', storage_silo: 'shack', fuel_tank: 'barrel', shipping_container: 'shack', billboard: 'fence', silos: 'shack', grandstand: 'shack', kiosk: 'shack', tent: 'crates', carport: 'shack', fueltank: 'barrel', floodlight: 'fence', umbrella: 'crates', barn: 'shack', cafe: 'shack', adobe2: 'shack', hangar: 'shack', beachhouse: 'shack' };
// Countdown: take 4 has two low beeps and a longer higher one; cut them out so they land on 3, 2, 1 and GO (one second apart in the game).
const COUNT = '30_race_start_countdown_take4', BEEP_LO = [0, 0.45], BEEP_HI = [1.95, 0.8];
const HIGH_SPARE = '16_hatchback_high_revs_loop';        // used for any family whose own high takes are gone
const HIGH_MUL = { v8: 0.7, diesel: 0.6, rally: 0.9, monster: 0.62, hoon: 0.8 };   // pitch change so it suits a bigger engine
const LOOPS = { skid: '19_sand_gravel_skid_loop', roll: '20_tyres_rolling_sand_loop', wind: '21_desert_wind_loop' };

export function createAudio() {
  let ctx = null, master, motor, engineBus, noiseBuf, muted = false;
  let eng = null, skid = null, wind = null;
  // Engine simulation state
  let gear = 0, rpm = 0.2, lastT = 0;
  // Recordings
  const bufs = new Map();            // file name -> AudioBuffer (null if it failed to load)
  const loading = new Map();         // file name -> promise
  let carId = 'truck', quiet4x4 = false, layer = null, layerTok = 0, prevTh = 0, wsT = 0;
  let sk = null, ro = null, wi = null; // looped recordings: { g, src, ready }
  const smashT = {};                 // smash recording -> earliest time it may play again

  const T = 0.05; // default smoothing time constant
  const safe = (fn) => (...a) => { try { if (ctx) return fn(...a); } catch (e) { /* never throw */ } };
  const set = (param, v, tc = T) => param.setTargetAtTime(v, ctx.currentTime, tc);
  const clamp01 = (x) => Math.max(0, Math.min(1, +x || 0));

  // Distortion curve for light waveshaping
  function curve(k) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * k); }
    return c;
  }
  // Looping noise source through a filter chain into a gain
  function loopNoise(type, freq, q, dest) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(dest); src.start();
    return { f, g };
  }
  // One-shot noise burst with envelope
  function burst(type, freq, q, vol, dur, when = 0, dest = master) {
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.5, dur + 0.05);
  }
  // Pitch-dropping oscillator thump
  function thump(f0, f1, vol, dur, type = 'sine', after = 0) {
    const t = ctx.currentTime + after;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }

  function load(name) {
    if (loading.has(name)) return loading.get(name);
    const pr = fetch(SFX + name + '.mp3').then((r) => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); })
      .then((ab) => new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(() => {}); }))
      .then((b) => { bufs.set(name, b); return b; }).catch(() => { bufs.set(name, null); return null; });
    loading.set(name, pr); return pr;
  }
  const loadShot = (def) => { for (let i = 1; i <= def[1]; i++) load(def[0] + '_take' + i); };
  function pick(def) {
    const a = []; for (let i = 1; i <= def[1]; i++) { const b = bufs.get(def[0] + '_take' + i); if (b) a.push(b); }
    return a.length ? a[Math.floor(Math.random() * a.length)] : null;
  }
  function play(def, vol, rate = 1) {
    const b = pick(def); if (!b) return false;
    const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const g = ctx.createGain(); g.gain.value = vol; s.connect(g); g.connect(master); s.start(); return true;
  }
  // First take that exists (a take may have been deleted in the sound review page).
  const loadFirst = async (name) => { for (let i = 1; i <= 4; i++) { const b = await load(name + '_take' + i); if (b) return b; } return null; };
  function loopLayer(name, dest) {
    const o = { g: ctx.createGain(), src: null, ready: false }; o.g.gain.value = 0; o.g.connect(dest);
    loadFirst(name).then((b) => { if (!b || !ctx) return; const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(o.g); s.start(0, Math.random() * b.duration * 0.5); o.src = s; o.ready = true; });
    return o;
  }
  // Overlap the end and start so the single Safari engine loop has no repeated cut.
  function smoothJoin(buffer) {
    const overlap = Math.min(Math.round(buffer.sampleRate * 0.14), Math.floor(buffer.length / 8));
    if (overlap < 2) return buffer;
    const loop = ctx.createBuffer(buffer.numberOfChannels, buffer.length - overlap, buffer.sampleRate);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const source = buffer.getChannelData(ch), out = loop.getChannelData(ch);
      out.set(source.subarray(overlap));
      const tail = out.length - overlap;
      for (let i = 0; i < overlap; i++) {
        const blend = 0.5 - 0.5 * Math.cos(Math.PI * i / (overlap - 1));
        out[tail + i] = out[tail + i] * (1 - blend) + source[i] * blend;
      }
    }
    return loop;
  }
  function buildQuiet4x4(token) {
    loadFirst(FAM.v8.idle).then((buffer) => {
      if (!buffer || !ctx || token !== layerTok) return;
      const source = ctx.createBufferSource();
      source.buffer = smoothJoin(buffer);
      source.loop = true;
      source.playbackRate.value = 0.86;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 480; filter.Q.value = 0.5;
      const bus = ctx.createGain();
      bus.gain.value = 0;
      source.connect(filter); filter.connect(bus); bus.connect(motor);
      source.start();
      layer = { bus, srcs: [source], fam: FAM.v8 };
      set(engineBus.gain, 0, 0.1);
    });
  }
  function buildEngine() {
    const tok = ++layerTok, f = FAM[FAM_OF[carId] || 'small'];
    if (layer) {
      const old = layer; layer = null;
      set(old.bus.gain, 0, 0.05);
      setTimeout(() => {
        for (const source of old.srcs) source.stop();
        old.bus.disconnect();
      }, 400);
    }
    if (quiet4x4) { buildQuiet4x4(tok); return; }
    if (f.shift) loadShot(f.shift);
    if (f.pop) loadShot(f.pop);
    if (f.land) loadShot(f.land);
    if (f.drift) loadShot(f.drift);
    Promise.all([loadFirst(f.idle), loadFirst(f.mid), loadFirst(f.high)]).then(async (bs) => {
      // All of this family's high-rev takes deleted: reuse the high-rev loop that is left (hatchback), pitched lower for big engines.
      let hiMul = 1;
      if (!bs[2]) { bs[2] = await loadFirst(HIGH_SPARE); hiMul = HIGH_MUL[FAM_OF[carId] || 'small'] || 1; }
      if (!bs[1] && bs[0]) bs[1] = bs[0];   // mid takes all deleted (Hoonicorn 38): the idle loop rises in pitch instead
      if (tok !== layerTok || !ctx || !bs[0] || !bs[1]) return;
      const noHigh = !bs[2]; // nothing left at all: the mid loop just keeps rising in pitch instead
      if (noHigh) bs[2] = bs[1];
      const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(motor);
      const mk = (b) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; s.connect(g); g.connect(bus); s.start(0, Math.random() * b.duration * 0.5); return { s, g }; };
      const L = bs.map(mk);
      layer = { bus, srcs: L.map((x) => x.s), gains: L.map((x) => x.g), rates: L.map((x) => x.s.playbackRate), fam: f, noHigh, hiMul };
      engineBus.gain.setTargetAtTime(0, ctx.currentTime, 0.1); // recordings replace the synthesised engine
    });
  }

  let lastImpact = -1, lastTake = -1;
  // Match the fronts of the existing recordings. Take 3 has a quieter
  // lead-in, and take 4 is much hotter than the others.
  const trims = [0, 0, 0.053, 0], gains = [0.77, 1, 0.64, 0.48];
  function land(force, surface, angle, heavy, axleDelay) {
    const t = ctx.currentTime;
    if (muted || t - lastImpact < 0.22) return;
    lastImpact = t;
    const i = clamp01((force - 3) / 14);
    const soft = ['grass', 'sand', 'mud', 'packed'].includes(surface);
    const wet = surface === 'water' || surface === 'wet';
    const pitch = (heavy ? 0.82 : 1) * (0.96 + Math.random() * 0.08);
    const split = 0.021 + (axleDelay ?? Math.min(0.067, Math.abs(angle) * 0.45));
    // A moment of space in the engine/road mix, independent of master mute.
    motor.gain.cancelScheduledValues(t);
    motor.gain.setTargetAtTime(10 ** ((-4 - 4 * i) / 20), t, 0.005);
    motor.gain.setTargetAtTime(1, t + 0.093, 0.095);
    // Let the initial hit clear the engine, with a little extra weight on
    // the two axle impacts so they still read on small speakers.
    const thud = 0.34 + 0.96 * Math.sqrt(i);
    let take = Math.floor(Math.random() * 3);
    if (take >= lastTake && lastTake >= 0) take++;
    lastTake = take;
    const special = layer?.fam?.land && i > 0.7 && pick(layer.fam.land);
    const recording = special || bufs.get(SHOTS.landing[0] + '_take' + (take + 1));
    if (recording) {
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = recording;
      src.playbackRate.value = pitch * (1.08 - i * 0.15);
      gain.gain.value = thud * (special ? 0.46 : gains[take]) * (wet ? 0.42 : soft ? 0.76 : 1);
      gain.gain.setValueAtTime(gain.gain.value, t + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38 + i * 0.23);
      src.connect(gain); gain.connect(master);
      src.start(t, special ? 0.024 : trims[take]); src.stop(t + 0.67);
    }
    // Tyre slap, body weight and the second axle loading its bump stops.
    thump(149 * pitch, 42 * pitch, 0.51 * thud, 0.22 + 0.15 * i);
    const slap = soft ? 460 : wet ? 860 : 690;
    burst('bandpass', slap * pitch, 0.68, 0.52 * thud, 0.09);
    // A short cabin knock cuts through a loud engine on small speakers.
    thump(355 * pitch, 176 * pitch, (soft ? 0.12 : 0.16) * thud, 0.10, 'triangle', 0.009);
    burst('lowpass', 345 * pitch, 0.7, thud, 0.19, split);
    thump(232 * pitch, 77 * pitch, 0.26 * thud, 0.17, 'triangle', split);
    if (i > 0.36) burst('bandpass', 790 * pitch, 2, 0.25 * i, 0.12, split + 0.081);
    // The high tail carries on phone speakers. Gravel ticks are deliberately
    // irregular, soft ground rustles, and a water landing throws up spray.
    if (wet) {
      burst('bandpass', 1250, 0.45, 0.76 * thud, 0.49, 0.015);
      burst('highpass', 1700, 0.55, 0.17 * thud, 0.46, 0.08);
    } else {
      burst('bandpass', soft ? 720 : 1710, 0.58, 0.26 * thud, 0.36, 0.025);
      if (!soft) for (let k = 0; k < 3 + Math.floor(i * 5); k++) {
        const delay = 0.04 + k * 0.036 + Math.random() * 0.032;
        burst('bandpass', 1340 + Math.random() * 3460, 2, 0.21 * thud * (1 - delay * 2), 0.034 + Math.random() * 0.045, delay);
      }
    }
  }

  const api = {
    land: safe(land),
    boost: safe(() => {
      if (muted) return;
      thump(73, 188, 0.16, 0.33);
      burst('bandpass', 485, 0.72, 0.45, 0.55);
      burst('bandpass', 1920, 0.79, 0.23, 0.46, 0.083);
    }),
    setCar(id, safari = false) {
      id = id || 'truck';
      const quiet = safari && (id === 'bluey' || id === 'purple_coupe' || id === 'black_pink_suv');
      if (id === carId && quiet === quiet4x4) return;
      carId = id; quiet4x4 = quiet;
      if (ctx) buildEngine();
    },
    start() {
      try {
        if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
        motor = ctx.createGain(); motor.connect(master);

        // Shared 2s white noise buffer
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

        // Engine: 3 detuned saws/square + sub -> shaper -> lowpass -> bus
        engineBus = ctx.createGain(); engineBus.gain.value = 0.25; engineBus.connect(motor);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 2;
        const shaper = ctx.createWaveShaper(); shaper.curve = curve(2.2);
        const vol = ctx.createGain(); vol.gain.value = 0.5;
        shaper.connect(lp); lp.connect(vol); vol.connect(engineBus);
        const mk = (type, detune, level) => {
          const o = ctx.createOscillator(); o.type = type; o.detune.value = detune;
          const g = ctx.createGain(); g.gain.value = level;
          o.connect(g); g.connect(shaper); o.start(); return o;
        };
        eng = { lp, vol, oscs: [mk('sawtooth', -9, 0.35), mk('sawtooth', 7, 0.35), mk('square', 0, 0.2)], sub: mk('sine', 0, 0.5) };
        eng.oscs.forEach((o) => (o.frequency.value = 40));
        eng.sub.frequency.value = 20;
        lastT = ctx.currentTime;

        // Skid: bandpassed gravel noise
        skid = loopNoise('bandpass', 900, 1.2, master);
        // Wind: highpassed noise
        wind = loopNoise('highpass', 1500, 0.5, master);

        // Recordings load in the background; the synth above plays until they are ready.
        sk = loopLayer(LOOPS.skid, master); ro = loopLayer(LOOPS.roll, motor); wi = loopLayer(LOOPS.wind, master);
        Object.values(SHOTS).forEach(loadShot);
        load(COUNT);
        buildEngine();
      } catch (e) { ctx = null; }
      if (ctx && ctx.state === 'suspended') try { ctx.resume(); } catch (e) { /* ignore */ }
    },

    setEngine: safe((speed01, throttle01, airborne, running = true, scale = 1) => {
      if (!eng) return;
      if (quiet4x4) {
        // Follow road speed rather than the auto driver's small throttle corrections.
        const speed = running ? clamp01(speed01 * 2.6) : 0;
        const level = running ? 0.11 + speed * 0.24 : 0;
        if (layer) {
          set(layer.bus.gain, level, 0.27);
          set(layer.srcs[0].playbackRate, 0.86 + speed * 0.24, 0.30);
        }
        set(engineBus.gain, layer ? 0 : level * 0.15, 0.20);
        const hz = 34 + speed * 18;
        for (const osc of eng.oscs) set(osc.frequency, hz, 0.24);
        set(eng.sub.frequency, hz * 0.5, 0.24);
        set(eng.lp.frequency, 135 + speed * 72, 0.24);
        set(eng.vol.gain, 0.41, 0.20);
        if (ro?.ready) {
          set(ro.g.gain, airborne ? 0 : speed * 0.17, 0.16);
          set(ro.src.playbackRate, 0.83 + speed * 0.20, 0.20);
        }
        prevTh = gear = 0; rpm = 0.2; lastT = ctx.currentTime;
        return;
      }
      if (layer) set(layer.bus.gain, running ? .9 : 0);
      if (!running) {
        set(engineBus.gain, 0);
        prevTh = gear = 0;
        rpm = .2;
        if (ro?.ready) set(ro.g.gain, airborne ? 0 : clamp01(speed01 * 1.6) * .5, .1);
        return;
      }
      set(engineBus.gain, layer ? 0 : .25);
      const sp = clamp01(speed01), th = clamp01(throttle01);
      const now = ctx.currentTime, dt = Math.min(0.1, Math.max(0.001, now - lastT)); lastT = now;
      // 5 gears: speed bands; rpm rises within gear, drops on upshift
      const g = Math.min(4, Math.floor(sp * 5));
      const inGear = sp * 5 - g; // 0..1 within current gear
      let target = 0.3 + inGear * 0.62; // base rpm for this gear
      if (sp < 0.01) target = 0.2 + th * 0.35; // idle / revving at standstill
      if (airborne && th > 0.1) target = Math.min(1.1, target + 0.35); // flare while airborne
      else if (airborne) target = Math.max(0.25, target - 0.1);
      if (g > gear) { rpm = Math.max(0.25, rpm - 0.3); if (layer && layer.fam.shift && th > 0.3 && !airborne) play(layer.fam.shift, layer.fam.shiftVol); } // upshift drop
      gear = g;
      rpm += (target - rpm) * Math.min(1, dt * (target > rpm ? 8 : 4));
      if (layer) {
        // Equal-power crossfade idle -> mid -> high by rpm; playback rate follows rpm inside each loop.
        let wI = 0, wM = 0, wH = 0;
        if (rpm < 0.62) { const t = clamp01((rpm - 0.25) / 0.37) * Math.PI / 2; wI = Math.cos(t); wM = Math.sin(t); }
        else if (layer.noHigh) wM = 1;
        else { const t = clamp01((rpm - 0.62) / 0.28) * Math.PI / 2; wM = Math.cos(t); wH = Math.sin(t); }
        const slow = 0.52 + scale * 0.48;
        const lv = 0.75 + th * 0.25, rate = (c) => Math.max(0.7, Math.min(1.4, 1 + (rpm - c) * 0.8));
        set(layer.gains[0].gain, wI * lv, 0.05); set(layer.gains[1].gain, wM * lv, 0.05); set(layer.gains[2].gain, wH * lv, 0.05);
        set(layer.rates[0], slow * rate(0.25), 0.06); set(layer.rates[1], slow * Math.max(0.7, Math.min(layer.noHigh ? 1.6 : 1.4, 1 + (rpm - 0.62) * (layer.noHigh ? 1.1 : 0.8))), 0.06); set(layer.rates[2], slow * rate(0.9) * layer.hiMul, 0.06);
        if (layer.fam.pop && prevTh > 0.6 && th < 0.2 && rpm > 0.6 && !airborne) play(layer.fam.pop, 0.7);
      }
      prevTh = th;
      if (ro && ro.ready) { set(ro.g.gain, airborne ? 0 : clamp01(sp * 1.6) * 0.5, 0.1); set(ro.src.playbackRate, 0.8 + sp * 0.5, 0.1); }
      if (!airborne && th > 0.7 && sp < 0.2 && now > wsT) { wsT = now + 3.5; play(SHOTS.wheelspin, 0.6); }
      const hz = (28 + rpm * 120) * (0.52 + scale * 0.48); // fundamental (firing rate feel)
      eng.oscs.forEach((o) => set(o.frequency, hz));
      set(eng.sub.frequency, hz * 0.5);
      // idle rumble wobble from slight vol modulation
      const wob = sp < 0.02 ? 0.04 * Math.sin(now * 38) : 0;
      set(eng.lp.frequency, 250 + rpm * 900 + th * 1500, 0.06);
      set(eng.vol.gain, 0.45 + th * 0.35 + rpm * 0.15 + wob);
    }),

    setSkid: safe((amount01) => {
      if (!skid) return;
      const a = clamp01(amount01) * (quiet4x4 ? 0.38 : 1);
      // Hoonicorn: a long slide also plays the limiter-bouncing drift recording (at most once every 4.5 s)
      if (layer && layer.fam.drift && a > 0.6 && ctx.currentTime > (smashT.drift || 0)) { smashT.drift = ctx.currentTime + 4.5; play(layer.fam.drift, 0.35 + a * 0.3); }
      if (sk && sk.ready) { set(sk.g.gain, a * 0.9, 0.05); set(skid.g.gain, 0, 0.05); return; }
      set(skid.g.gain, a * 0.45, 0.04);
      set(skid.f.frequency, 500 + a * 1300, 0.06);
    }),

    setWind: safe((speed01) => {
      if (!wind) return;
      const s = clamp01(speed01);
      if (wi && wi.ready) { set(wi.g.gain, s * s * 0.6, 0.1); set(wind.g.gain, 0, 0.1); return; }
      set(wind.g.gain, s * s * 0.25, 0.1);
      set(wind.f.frequency, 1200 + s * 1800, 0.1);
    }),

    beep: safe((high) => {
      const cb = bufs.get(COUNT);
      if (cb) {
        const [off, dur] = high ? BEEP_HI : BEEP_LO, t0 = ctx.currentTime;
        const s = ctx.createBufferSource(); s.buffer = cb; const g = ctx.createGain();
        g.gain.setValueAtTime(0.9, t0); g.gain.setValueAtTime(0.9, t0 + dur - 0.05); g.gain.linearRampToValueAtTime(0, t0 + dur);
        s.connect(g); g.connect(master); s.start(t0, off, dur); return;
      }
      const t = ctx.currentTime, dur = high ? 0.7 : 0.2;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = high ? 880 : 440;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.01);
      g.gain.setValueAtTime(0.25, t + dur - 0.06); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
    }),

    crash: safe((i) => {
      i = clamp01(i);
      // Light knocks (cars rubbing, a nudge) get the soft bump at most every half second; real hits get the wall crash.
      if (i < 0.3 && bufs.get(SHOTS.bump[0] + '_take1') !== undefined) { if (ctx.currentTime < (smashT.knock || 0)) return; smashT.knock = ctx.currentTime + 0.5; if (play(SHOTS.bump, 0.15 + i * 1.2)) return; }
      else if (play(SHOTS.crash, 0.4 + i * 0.6)) return;
      burst('bandpass', 1800 + Math.random() * 800, 1.5, 0.3 + i * 0.7, 0.25 + i * 0.4);
      burst('highpass', 4000, 3, 0.15 + i * 0.3, 0.12 + i * 0.15, 0.02); // metallic sizzle
      thump(140, 40, 0.5 + i * 0.5, 0.25 + i * 0.15);
    }),

    // Layered metal crunch (owner 2026-11-16: hits needed better sounds): body slam + bending sheet-metal pings + crackle + glass on big hits.
    crunch: safe((i, kind) => {
      i = clamp01(i);
      if (play(kind === 'roll' && pick(SHOTS.roll) ? SHOTS.roll : i < 0.5 && pick(SHOTS.dent) ? SHOTS.dent : SHOTS.crunch, 0.5 + i * 0.5)) { thump(120 - i * 40, 36, 0.25 + i * 0.3, 0.25); return; }   // recording + a little body
      thump(130 - i * 40, 38, 0.45 + i * 0.5, 0.2 + i * 0.25);
      burst('lowpass', 700 + i * 500, 0.8, 0.5 + i * 0.5, 0.12 + i * 0.12);
      burst('bandpass', 2200, 1.2, 0.25 + i * 0.4, 0.05 + i * 0.05);
      const pings = 3 + Math.floor(i * 6);
      for (let k = 0; k < pings; k++) {   // dented panels ringing: inharmonic, quick decay, spread over the first quarter second
        const t = ctx.currentTime + Math.random() * 0.25, f = 280 + Math.random() * 2800, o = ctx.createOscillator(), gn = ctx.createGain();
        o.type = Math.random() < 0.5 ? 'triangle' : 'square'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * (0.82 + Math.random() * 0.2), t + 0.25);
        const v = (0.05 + Math.random() * 0.08) * (0.5 + i), d = 0.08 + Math.random() * 0.22;
        gn.gain.setValueAtTime(v, t); gn.gain.exponentialRampToValueAtTime(0.001, t + d); o.connect(gn); gn.connect(master); o.start(t); o.stop(t + d + 0.05);
      }
      const cr = 8 + Math.floor(i * 14);
      for (let k = 0; k < cr; k++) burst('bandpass', 900 + Math.random() * 3600, 3 + Math.random() * 4, (0.1 + Math.random() * 0.2) * (0.4 + i), 0.015 + Math.random() * 0.03, 0.04 + Math.random() * (0.3 + i * 0.4));   // buckling crackle
      if (i > 0.55) for (let k = 0; k < 6; k++) burst('highpass', 5500 + Math.random() * 3000, 4, 0.08 + Math.random() * 0.1, 0.03 + Math.random() * 0.05, 0.05 + Math.random() * 0.5);   // glass bits
    }),

    // Car explosion: sharp crack, deep boom with a sub drop, rolling fireball roar, a second smaller blast and falling debris crackle.
    explode: safe((i) => {
      i = clamp01(i);
      if (play(SHOTS.explode, 0.6 + i * 0.4)) { thump(70, 22, 0.5 * i + 0.1, 1.4, 'triangle'); return; }   // recording + extra sub bass
      burst('highpass', 1500, 0.7, 0.9 * i + 0.1, 0.09);   // the crack
      burst('bandpass', 900, 0.6, 0.8 * i + 0.1, 0.35);
      thump(110, 24, 0.95 * i + 0.15, 1.3);   // deep boom
      thump(62, 20, 0.8 * i + 0.1, 1.8, 'triangle');
      { const t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;   // fireball roar: noise through a closing low-pass
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(140, t + 2.2);
        const gn = ctx.createGain(); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.7 * i + 0.1, t + 0.04); gn.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
        s.connect(f); f.connect(gn); gn.connect(master); s.start(t, Math.random() * 1.5); s.stop(t + 2.5); }
      setTimeout(() => { try { if (ctx) { thump(85, 26, 0.55 * i + 0.1, 0.9); burst('lowpass', 500, 0.8, 0.5 * i + 0.1, 0.6); } } catch (e) { /* ignore */ } }, 330);   // fuel goes up
      for (let k = 0; k < 22; k++) burst('bandpass', 700 + Math.random() * 3800, 3 + Math.random() * 4, (0.07 + Math.random() * 0.16) * (0.3 + i) * (1 - k / 30), 0.02 + Math.random() * 0.04, 0.2 + Math.random() * 2.3);   // debris and sparks falling
      for (let k = 0; k < 6; k++) { const t = ctx.currentTime + 0.1 + Math.random() * 0.5, f = 200 + Math.random() * 1600, o = ctx.createOscillator(), gn = ctx.createGain();   // ringing metal
        o.type = 'triangle'; o.frequency.value = f; gn.gain.setValueAtTime(0.05 * (0.4 + i), t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.35 + Math.random() * 0.4); o.connect(gn); gn.connect(master); o.start(t); o.stop(t + 0.9); }
    }),

    thud: safe((i) => {
      i = clamp01(i);
      if (play(i > 0.35 ? (layer && layer.fam.land) || SHOTS.landing : SHOTS.bump, 0.4 + i * 0.6)) return;
      thump(110, 35, 0.3 + i * 0.7, 0.18 + i * 0.12);
      burst('lowpass', 400, 0.7, 0.2 + i * 0.4, 0.1 + i * 0.1);
    }),

    smash: safe((i, kind) => {
      i = clamp01(i);
      const kinds = ['fence', 'shack', 'barrel', 'crates'], key = SMASH_OF[kind] || kinds[Math.floor(Math.random() * kinds.length)];
      if (ctx.currentTime < (smashT[key] || 0)) return;  // one structure breaks into many pieces at once: play it once
      if (play(SHOTS[key], 0.4 + i * 0.6)) { smashT[key] = ctx.currentTime + 0.25; return; }
      const n = 4 + Math.floor(i * 4);
      for (let k = 0; k < n; k++) {
        burst('bandpass', 700 + Math.random() * 2500, 2 + Math.random() * 3,
          (0.2 + i * 0.4) * (0.5 + Math.random() * 0.5), 0.02 + Math.random() * 0.04, Math.random() * 0.2);
      }
      thump(200, 70, 0.2 + i * 0.3, 0.1, 'triangle');
    }),

    passby: safe((v) => { play(SHOTS.passby, 0.3 + clamp01(v) * 0.5); }),

    setMuted: (m) => {
      try {
        muted = !!m;
        if (ctx) set(master.gain, muted ? 0 : 0.5, 0.03);
      } catch (e) { /* ignore */ }
    },
    suspend() { try { if (ctx) ctx.suspend(); } catch (e) { /* ignore */ } },
    resume() { try { if (ctx) ctx.resume(); } catch (e) { /* ignore */ } },
  };
  return api;
}
