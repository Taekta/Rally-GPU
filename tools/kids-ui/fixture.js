// Standalone UI fixture for the toddler Bluey/Safari screens.
// This is a SIMULATED adapter: it imports no renderer, models, terrain, animals
// or the old Rally module. It exists only to exercise the UI on a PC.

import { mountKidsUI } from '../../src/kids/ui/kids-ui.js';
import safariPhoto from '../../wildlife/elephant.jpg';

const MAX = 5;
const SIM_STOPS = [
  ['Baboon', 'Baboons live in big families called troops.'],
  ['Alligator', 'An alligator can grow about 3,000 teeth in its life.'],
  ['Elephant', "An elephant's trunk has about 40,000 muscles."],
  ['Zebra', 'Every zebra has its own stripe pattern.'],
  ['Giraffe', "A giraffe's neck has seven bones, the same as yours."],
  ['Lion', "A lion's roar can be heard from 8 km away."],
  ['Rhino', "A rhino's horn is made of the same stuff as fingernails."],
  ['Leopard', 'Leopards carry their food up into trees.'],
  ['Flamingo', 'Flamingos turn pink from the food they eat.'],
  ['Ostrich', 'Ostriches are the fastest birds on land.'],
  ['Hippo', 'Hippos can hold their breath for about five minutes.'],
  ['Gazelle', 'Gazelles leap high to show they are too fit to chase.'],
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function makeCatalog({ vehicleCount = 3, adultHoldMs = 1000 } = {}) {
  const base = import.meta.env.BASE_URL || '/';
  const thumb = (name) => `${base}cars/thumbs/${name}.webp`;
  const vehiclePool = [
    { id: 'sample_1', label: 'Sample 1', thumbnail: thumb('bluey') },
    { id: 'sample_2', label: 'Sample 2', thumbnail: thumb('black_pink_suv') },
    { id: 'sample_3', label: 'Sample 3', thumbnail: thumb('purple_coupe') },
    { id: 'sample_4', label: 'Sample 4', thumbnail: thumb('impreza') },
    { id: 'sample_5', label: 'Sample 5', thumbnail: thumb('defender90') },
  ];
  return {
    modes: [
      { id: 'bluey', label: 'Bluey', subtitle: 'Drive with Bluey or Bingo', thumbnail: thumb('kid-bluey') },
      { id: 'safari', label: 'Safari', subtitle: 'Ride and see the animals', thumbnail: safariPhoto },
    ],
    bluey: {
      drivers: [
        { id: 'bluey', label: 'Bluey', thumbnail: thumb('kid-bluey') },
        { id: 'bingo', label: 'Bingo', thumbnail: thumb('kid-bingo') },
      ],
      cars: [
        { id: 'bluey', label: 'Orange 4x4', thumbnail: thumb('bluey'), thumbnails: { bluey: thumb('kid-bluey-bluey'), bingo: thumb('kid-bingo-bluey') } },
        { id: 'black_pink_suv', label: 'Pink SUV', thumbnail: thumb('black_pink_suv'), thumbnails: { bluey: thumb('kid-bluey-black_pink_suv'), bingo: thumb('kid-bingo-black_pink_suv') } },
        { id: 'purple_coupe', label: 'Purple Coupe', thumbnail: thumb('purple_coupe'), thumbnails: { bluey: thumb('kid-bluey-purple_coupe'), bingo: thumb('kid-bingo-purple_coupe') } },
      ],
    },
    safari: { vehicles: vehiclePool.slice(0, clamp(vehicleCount, 3, MAX)) },
    settings: [{ id: 'sound', label: 'Sound', type: 'toggle', value: true }],
    adultHoldMs,
  };
}

function createSimulatedGame({ catalog, options, onState }) {
  const scenario = options.scenario;
  const measuredProgress = options.loading === 'progress';
  const loadMs = options.load === 'slow' ? 4200 : 420;
  const raceMs = options.raceMs || 9000;
  const stopMs = options.stopMs || 3600;

  let state = { status: 'idle', mode: null };
  let lastRequest = null;
  let failNextStart = scenario === 'error' || scenario === 'hard-error';
  let session = null;
  let runId = 0;
  let phaseEndsAt = 0;
  let phaseAction = null;
  let pausedRemaining = 0;
  let pausedAction = null;
  const timers = new Set();
  const calls = [];
  const inputHistory = [];
  let inputValue = { left: false, right: false, go: false };
  const subscribers = new Set();

  function emit(patch) {
    let next = { ...state, ...patch };
    if (next.status === 'idle') {
      next = { status: 'idle', mode: null };
    } else if (next.status === 'loading') {
      delete next.stop; delete next.rival; delete next.summary; delete next.detail; delete next.retryable; delete next.canRetry;
    } else if (next.status === 'playing') {
      delete next.message; delete next.detail; delete next.retryable; delete next.canRetry; delete next.progress;
    } else if (next.status === 'paused') {
      delete next.progress;
    }
    state = next;
    for (const fn of [...subscribers]) {
      try { fn({ ...state }); } catch (err) { console.error(err); }
    }
    if (onState) onState({ ...state });
  }

  function clearTimers() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    phaseEndsAt = 0;
    phaseAction = null;
  }

  function addTimer(ms, fn) {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  }

  // One playable phase (Bluey race clock or current Safari stop). Pausing keeps
  // the remaining time and the action; resuming schedules the same action again.
  function schedulePhase(ms, fn) {
    clearTimers();
    pausedRemaining = ms;
    pausedAction = fn;
    phaseEndsAt = performance.now() + ms;
    phaseAction = fn;
    addTimer(ms, () => {
      if (phaseAction !== fn) return;
      phaseEndsAt = 0;
      phaseAction = null;
      fn();
    });
  }

  function rivalFor(req) {
    const you = catalog.bluey.drivers.find((d) => d.id === req.driverId);
    const other = catalog.bluey.drivers.find((d) => d.id !== req.driverId) || catalog.bluey.drivers[0];
    if (!other) return null;
    const preferred = other.id === 'bluey' ? 'black_pink_suv' : 'purple_coupe';
    const car = [preferred, 'purple_coupe', 'black_pink_suv'].find((id) => id !== req.carId && catalog.bluey.cars.some((c) => c.id === id)) || catalog.bluey.cars.find((c) => c.id !== req.carId)?.id || req.carId;
    return { driverId: other.id, carId: car, forDriver: you?.id || req.driverId };
  }

  function finishSession(summary) {
    if (!session) return;
    clearTimers();
    pausedAction = null;
    pausedRemaining = 0;
    session.finished = true;
    emit({ status: 'finished', mode: session.mode, stop: undefined, rival: undefined, summary, progress: undefined });
  }

  function showSafariStop(run) {
    if (!session || run !== runId) return;
    const i = session.stopIndex;
    const [animal, fact] = SIM_STOPS[i];
    emit({
      status: 'playing',
      mode: 'safari',
      stop: { number: i + 1, total: SIM_STOPS.length, animal, fact, seen: true, photo: i % 3 === 2 },
      summary: undefined,
      rival: undefined,
    });
    schedulePhase(stopMs, () => advanceSafariStop(run));
  }

  function advanceSafariStop(run) {
    if (!session || run !== runId) return;
    if (session.stopIndex >= SIM_STOPS.length - 1) {
      finishSession('You saw 12 animals.');
      return;
    }
    session.stopIndex++;
    showSafariStop(run);
  }

  function afterLoad(run) {
    if (!session || run !== runId) return;
    if (failNextStart) {
      failNextStart = false;
      const retryable = scenario !== 'hard-error';
      clearTimers();
      emit({
        status: 'error',
        mode: session.mode,
        message: session.mode === 'safari' ? 'The safari car could not start.' : 'The cars could not start.',
        detail: 'Simulated start failure (UI fixture only).',
        retryable,
        canRetry: retryable,
      });
      return;
    }
    if (session.mode === 'bluey') {
      emit({
        status: 'playing',
        mode: 'bluey',
        driverId: session.request.driverId,
        carId: session.request.carId,
        rival: session.rival,
        summary: undefined,
        stop: undefined,
      });
      schedulePhase(raceMs, () => finishSession('Great driving!'));
    } else {
      session.stopIndex = 0;
      showSafariStop(run);
    }
  }

  function beginLoading(request) {
    clearTimers();
    runId++;
    const run = runId;
    lastRequest = { ...request };
    session = {
      mode: request.mode,
      request: { ...request },
      rival: request.mode === 'bluey' ? rivalFor(request) : null,
      stopIndex: 0,
      finished: false,
    };
    pausedAction = null;
    pausedRemaining = 0;
    emit({ status: 'loading', mode: request.mode, progress: undefined, message: undefined });
    if (measuredProgress) {
      for (const part of [0.16, 0.34, 0.52, 0.7, 0.88]) {
        addTimer(Math.round(loadMs * part), () => {
          if (run !== runId || state.status !== 'loading') return;
          emit({ status: 'loading', mode: request.mode, progress: part });
        });
      }
    }
    addTimer(loadMs, () => afterLoad(run));
  }

  function start(request) {
    calls.push({ kind: 'start', payload: request && typeof request === 'object' ? { ...request } : request });
    if (!request || typeof request !== 'object') return Promise.resolve(false);
    if (state.status !== 'idle') return Promise.resolve(false);
    lastRequest = { ...request };

    if (scenario === 'throw') throw new Error('Simulated start throw (UI fixture only).');
    if (scenario === 'reject') {
      return new Promise((_, reject) => {
        addTimer(90, () => reject(new Error('Simulated start rejection (UI fixture only).')));
      });
    }
    beginLoading(request);
    return Promise.resolve(true);
  }

  function pause() {
    calls.push({ kind: 'pause' });
    if (state.status !== 'playing') return Promise.resolve(false);
    const now = performance.now();
    pausedRemaining = Math.max(30, Math.round((phaseEndsAt || now) - now));
    pausedAction = phaseAction;
    clearTimers();
    emit({ status: 'paused' });
    return Promise.resolve(true);
  }

  function resume() {
    calls.push({ kind: 'resume' });
    if (state.status !== 'paused') return Promise.resolve(false);
    emit({ status: 'playing' });
    if (pausedAction) {
      const action = pausedAction;
      const ms = pausedRemaining;
      pausedAction = null;
      pausedRemaining = 0;
      schedulePhase(ms, action);
    }
    return Promise.resolve(true);
  }

  function retry() {
    calls.push({ kind: 'retry' });
    if (!lastRequest) return Promise.resolve(false);
    failNextStart = false;
    beginLoading({ ...lastRequest });
    return Promise.resolve(true);
  }

  function exit() {
    calls.push({ kind: 'exit' });
    clearTimers();
    runId++;
    session = null;
    pausedAction = null;
    pausedRemaining = 0;
    emit({ status: 'idle' });
    return Promise.resolve(true);
  }

  function setSettings(next) {
    calls.push({ kind: 'setSettings', payload: next && typeof next === 'object' ? { ...next } : next });
    return Promise.resolve(true);
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') throw new TypeError('subscribe(fn) needs a function');
    subscribers.add(fn);
    try { fn({ ...state }); } catch (err) { console.error(err); }
    return () => { subscribers.delete(fn); };
  }

  const input = {
    set(value) {
      const next = { left: !!value?.left, right: !!value?.right, go: !!value?.go };
      inputValue = next;
      inputHistory.push({ ...next });
    },
  };

  // Manual stepping for PC checks only; these do not change normal timers.
  function nextStop() {
    if (!session || session.mode !== 'safari' || state.status !== 'playing') return false;
    clearTimers();
    pausedAction = null;
    pausedRemaining = 0;
    if (session.stopIndex >= SIM_STOPS.length - 1) {
      finishSession('You saw 12 animals.');
      return true;
    }
    session.stopIndex++;
    showSafariStop(runId);
    return true;
  }

  function finish(summary) {
    if (!session || state.status !== 'playing' && state.status !== 'paused') return false;
    const text = typeof summary === 'string' && summary.trim() ? summary.trim() : (session.mode === 'safari' ? 'You saw 12 animals.' : 'Great driving!');
    finishSession(text);
    return true;
  }

  function forceError(message = 'Something went wrong (simulated).', retryable = true, detail = 'Simulated error state (UI fixture only).') {
    if (!session) return false;
    clearTimers();
    emit({ status: 'error', mode: session.mode, message, detail, retryable, canRetry: retryable });
    return true;
  }

  const game = {
    start, pause, resume, retry, exit, setSettings, subscribe, input,
    getState: () => ({ ...state }),
  };
  if (options.noRetry) delete game.retry;
  if (options.noExit) delete game.exit;

  return {
    game,
    getState: () => ({ ...state }),
    getCalls: () => calls.map((c) => ({ kind: c.kind, payload: c.payload && typeof c.payload === 'object' ? { ...c.payload } : c.payload })),
    getInput: () => ({ ...inputValue }),
    getInputHistory: () => inputHistory.map((x) => ({ ...x })),
    subscriberCount: () => subscribers.size,
    nextStop,
    finish,
    forceError,
  };
}

// ---------------------------------------------------------------------------
// Boot the fixture page.

const query = new URLSearchParams(location.search);
const vehicleCount = clamp(parseInt(query.get('vehicles') || '3', 10) || 3, 3, MAX);
const adultHoldMs = clamp(parseInt(query.get('hold') || '1000', 10) || 1000, 400, 3000);
const scenario = query.get('scenario') || 'normal';
const loading = query.get('loading') || 'simple';
const options = {
  vehicleCount,
  scenario,
  loading,
  noRetry: query.get('noretry') === '1',
  noExit: query.get('noexit') === '1',
  hold: adultHoldMs,
  load: loading === 'slow' ? 'slow' : 'normal',
};

const catalog = makeCatalog({ vehicleCount, adultHoldMs });
const stage = document.getElementById('fixtureStage');
const backdrop = document.getElementById('fixtureBackdrop');

function syncBackdrop(state) {
  const mode = state.mode || 'idle';
  stage.dataset.mode = mode;
  if (backdrop) backdrop.dataset.mode = mode;
  const label = backdrop?.querySelector('[data-fixture-label]');
  if (label) {
    label.textContent = state.status === 'idle'
      ? 'Simulated stage (no game loaded)'
      : `Simulated ${state.mode === 'safari' ? 'Safari' : 'Bluey'} view — engine not connected`;
  }
}

const sim = createSimulatedGame({
  catalog,
  options: { scenario, loading, noRetry: options.noRetry, noExit: options.noExit, raceMs: 9000, stopMs: 3600 },
  onState: syncBackdrop,
});

let cleanup = null;
function unmount() {
  if (cleanup) {
    cleanup();
    cleanup = null;
  }
}
function mountRaw() {
  cleanup = mountKidsUI(stage, { catalog, game: sim.game });
  return typeof cleanup === 'function';
}
function remount() {
  unmount();
  return mountRaw();
}

syncBackdrop(sim.getState());
mountRaw();

window.__kidsFixture = {
  simulated: true,
  label: 'SIMULATED UI FIXTURE — not connected to the game',
  catalog,
  options,
  game: sim.game,
  getState: sim.getState,
  getCalls: sim.getCalls,
  getInput: sim.getInput,
  getInputHistory: sim.getInputHistory,
  subscriberCount: sim.subscriberCount,
  nextStop: sim.nextStop,
  finish: sim.finish,
  forceError: sim.forceError,
  mountRaw,
  unmount,
  remount,
  isMounted: () => !!cleanup,
};
