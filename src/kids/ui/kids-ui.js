// Toddler-facing UI for Bluey and Safari.
// Owned by DeepSeek. This module is pure DOM/CSS: it never imports the renderer,
// car loader, terrain, animals or the combined Rally module. Everything it knows
// about the game arrives through mountKidsUI(root, { catalog, game }).
//
// The proposed catalog, state and input-bridge shapes are written down in
// ./README.md so Codex can approve or adjust them before real integration.

import './kids-ui.css';

const STATUSES = new Set(['idle', 'loading', 'playing', 'paused', 'finished', 'error']);
const MAX_SAFARI_VEHICLES = 5;
const MAX_CARS = 3;
const mounts = new WeakMap();

const svg = (body) => `<svg class="kui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const st = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  back: svg(`<path d="M15 5l-7 7 7 7" ${st}/>`),
  pause: svg(`<path d="M8 5v14M16 5v14" ${st} stroke-width="3.2"/>`),
  play: svg(`<path d="M7 4.5l12 7.5-12 7.5z" fill="currentColor"/>`),
  retry: svg(`<path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" ${st}/>`),
  home: svg(`<path d="M3 11.5L12 4l9 7.5M5.5 10v9.5h13V10M10 19.5v-5h4v5" ${st}/>`),
  check: svg(`<path d="M5 12.5l4.5 4.5L19 7" ${st} stroke-width="3"/>`),
  left: svg(`<path d="M15 5l-7 7 7 7" ${st} stroke-width="3"/>`),
  right: svg(`<path d="M9 5l7 7-7 7" ${st} stroke-width="3"/>`),
  flag: svg(`<path d="M6 21V4m0 1h11l-2.2 3.5L17 12H6" ${st}/>`),
  lock: svg(`<rect x="5" y="10.5" width="14" height="10" rx="2.5" ${st}/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" ${st}/>`),
  alert: svg(`<path d="M12 4 21 20H3z" ${st}/><path d="M12 10v4.2" ${st} stroke-width="2.6"/><circle cx="12" cy="17" r="1.25" fill="currentColor"/>`),
  camera: svg(`<path d="M3 7.5h4l1.8-2.5h6.4L17 7.5h4v11H3z" ${st}/><circle cx="12" cy="13" r="3.2" ${st}/>`),
  sound: svg(`<path d="M4 9.5h4l5-4v13l-5-4H4z" ${st}/><path d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" ${st}/>`),
};

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const urlOf = (value) => {
  const s = String(value ?? '').trim();
  if (!s || /^(javascript|vbscript|data:text\/html)/i.test(s)) return '';
  return s;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const asText = (v) => (typeof v === 'string' ? v.trim() : '');
const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null));

function pic(url, cls = '') {
  const src = urlOf(url);
  if (!src) return `<span class="kui-noimg ${cls}" aria-hidden="true"></span>`;
  return `<img class="${cls}" src="${esc(src)}" alt="" draggable="false" decoding="async">`;
}

// ---------------------------------------------------------------------------
// Catalogue: plain data only. No model URLs, loaders or component references.

function normalizeCatalog(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const modesSrc = src.modes;
  const readMode = (id, fallback) => {
    let m = null;
    if (Array.isArray(modesSrc)) m = modesSrc.find((x) => x && x.id === id);
    else if (modesSrc && typeof modesSrc === 'object') m = modesSrc[id];
    if (!m || typeof m !== 'object') m = {};
    return {
      id,
      label: asText(m.label) || asText(m.name) || fallback,
      subtitle: asText(m.subtitle),
      thumbnail: urlOf(m.thumbnail || m.image || m.picture),
    };
  };

  const blueySrc = src.bluey && typeof src.bluey === 'object' ? src.bluey : {};
  const drivers = (Array.isArray(blueySrc.drivers) ? blueySrc.drivers : [])
    .filter((d) => d && typeof d === 'object' && d.id != null)
    .map((d) => ({
      id: String(d.id),
      label: asText(d.label) || asText(d.name) || String(d.id),
      thumbnail: urlOf(d.thumbnail || d.image),
    }));

  const cars = (Array.isArray(blueySrc.cars) ? blueySrc.cars : [])
    .filter((c) => c && typeof c === 'object' && c.id != null)
    .slice(0, MAX_CARS)
    .map((c) => {
      const byDriver = c.thumbnails && typeof c.thumbnails === 'object' ? c.thumbnails : (c.byDriver && typeof c.byDriver === 'object' ? c.byDriver : {});
      const thumbs = {};
      for (const [k, v] of Object.entries(byDriver)) {
        const u = urlOf(v);
        if (u) thumbs[k] = u;
      }
      return {
        id: String(c.id),
        label: asText(c.label) || asText(c.name) || String(c.id),
        thumbnail: urlOf(c.thumbnail || c.image),
        thumbnails: thumbs,
      };
    });

  const safariSrc = src.safari && typeof src.safari === 'object' ? src.safari : {};
  const safariVehicles = (Array.isArray(safariSrc.vehicles) ? safariSrc.vehicles : [])
    .filter((v) => v && typeof v === 'object' && v.id != null)
    .slice(0, MAX_SAFARI_VEHICLES)
    .map((v) => ({
      id: String(v.id),
      label: asText(v.label) || asText(v.name) || String(v.id),
      thumbnail: urlOf(v.thumbnail || v.image),
    }));

  const settings = (Array.isArray(src.settings) ? src.settings : [])
    .filter((s) => s && typeof s === 'object' && s.id != null && (s.type == null || s.type === 'toggle'))
    .map((s) => ({
      id: String(s.id),
      label: asText(s.label) || asText(s.name) || String(s.id),
      type: 'toggle',
      value: s.value !== undefined ? Boolean(s.value) : true,
    }));

  return {
    modes: [readMode('bluey', 'Bluey'), readMode('safari', 'Safari')],
    bluey: { drivers, cars },
    safari: { vehicles: safariVehicles },
    settings,
    adultHoldMs: clamp(Number.isFinite(Number(src.adultHoldMs)) ? Number(src.adultHoldMs) : 1000, 400, 3000),
  };
}

// ---------------------------------------------------------------------------

export function mountKidsUI(root, options = {}) {
  if (!root || root.nodeType !== 1) throw new TypeError('mountKidsUI(root, { catalog, game }): root must be an Element');

  // One UI per root: mounting again cleans up the previous mount first.
  const previous = mounts.get(root);
  if (typeof previous === 'function') previous();

  const catalog = normalizeCatalog(options.catalog);
  const game = options.game && typeof options.game === 'object' ? options.game : {};

  const container = document.createElement('div');
  container.className = 'kids-ui';
  container.setAttribute('data-kids-ui', '');
  container.style.setProperty('--kui-hold-ms', `${catalog.adultHoldMs}ms`);
  root.appendChild(container);

  let destroyed = false;
  let ready = false;
  let renderedKey = null;
  let previousView = null;
  let unsubscribe = null;
  let actionLockTimer = 0;
  let adultHold = null;
  let ignoreAllClicksUntil = 0;
  let lastPointerClick = { t: -1e9, x: -1e9, y: -1e9 };

  let local = {
    screen: 'home', // home | bluey-driver | bluey-car | safari-vehicle
    driverId: null,
    carId: null,
    safariVehicleId: null,
    adultOpen: false,
    lastMode: null,
    settings: Object.fromEntries(catalog.settings.map((s) => [s.id, s.value])),
    override: null, // { status: 'loading' | 'error', mode, error? }
    starting: false,
    actionLock: false,
  };

  let state = { status: 'idle', mode: null };

  // -------------------------------------------------------------------------
  // Small lookups over the catalogue.

  const modeInfo = (id) => catalog.modes.find((m) => m.id === id) || { id, label: id === 'safari' ? 'Safari' : 'Bluey', subtitle: '', thumbnail: '' };
  const driverInfo = (id) => catalog.bluey.drivers.find((d) => d.id === id) || null;
  const carInfo = (id) => catalog.bluey.cars.find((c) => c.id === id) || null;
  const safariInfo = (id) => catalog.safari.vehicles.find((v) => v.id === id) || null;
  const carImage = (car, driverId) => (car ? (car.thumbnails[driverId] || car.thumbnail) : '');
  const has = (name) => typeof game[name] === 'function';

  function contextLabel(mode) {
    const m = modeInfo(mode);
    if (mode === 'bluey') {
      const d = driverInfo(local.driverId);
      const c = carInfo(local.carId);
      if (d && c) return `${m.label} · ${d.label} in ${c.label}`;
      return m.label;
    }
    if (mode === 'safari') {
      const v = safariInfo(local.safariVehicleId);
      return v ? `${m.label} · ${v.label}` : m.label;
    }
    return m.label;
  }

  function summaryText() {
    return asText(state.summary);
  }

  function remainingState() {
    // Any result/error state may say which actions are allowed. Default: both.
    return {
      retry: state.retryable !== false && state.canRetry !== false,
      home: state.canHome !== false,
    };
  }

  // -------------------------------------------------------------------------
  // Input bridge. UI owns only its pressed state; Codex owns what the controls
  // mean, automatic steering and input reset behaviour.

  const pointerControls = new Map(); // pointerId -> { control: 'left'|'right'|'go', el }
  let lastSent = { left: false, right: false, go: false };

  function sendInput(value) {
    lastSent = { left: !!value.left, right: !!value.right, go: !!value.go };
    try {
      if (game.input && typeof game.input.set === 'function') game.input.set({ ...lastSent });
      else if (typeof game.setInput === 'function') game.setInput({ ...lastSent });
    } catch (_) {
      // The UI keeps working if the engine bridge is not attached yet.
    }
  }

  function heldValue() {
    const v = { left: false, right: false, go: false };
    for (const rec of pointerControls.values()) v[rec.control] = true;
    return v;
  }

  function pushInput() {
    const next = heldValue();
    if (next.left === lastSent.left && next.right === lastSent.right && next.go === lastSent.go) return;
    sendInput(next);
  }

  function updateHeldVisual(control) {
    let held = false;
    for (const rec of pointerControls.values()) {
      if (rec.control === control) { held = true; break; }
    }
    const buttons = container.querySelectorAll(`[data-hold="${control}"]`);
    for (const el of buttons) {
      el.classList.toggle('kui-held', held);
      el.setAttribute('aria-pressed', held ? 'true' : 'false');
    }
  }

  function releasePointer(pointerId) {
    const rec = pointerControls.get(pointerId);
    if (!rec) return;
    pointerControls.delete(pointerId);
    try {
      if (rec.el.hasPointerCapture && rec.el.hasPointerCapture(pointerId)) rec.el.releasePointerCapture(pointerId);
    } catch (_) { /* pointer capture is best-effort */ }
    updateHeldVisual(rec.control);
    pushInput();
  }

  function releaseAllInputs(force = true) {
    let had = false;
    const controls = new Set();
    for (const rec of pointerControls.values()) { had = true; controls.add(rec.control); }
    pointerControls.clear();
    for (const control of ['left', 'right', 'go']) {
      const buttons = container.querySelectorAll(`[data-hold="${control}"]`);
      for (const el of buttons) {
        el.classList.remove('kui-held');
        el.setAttribute('aria-pressed', 'false');
      }
    }
    if (force || had || lastSent.left || lastSent.right || lastSent.go) sendInput({ left: false, right: false, go: false });
  }

  // -------------------------------------------------------------------------
  // Grown-ups gate: press and hold, so a toddler's tap does not open settings.

  function cancelAdultHold() {
    if (!adultHold) return;
    clearTimeout(adultHold.timer);
    if (adultHold.btn) adultHold.btn.classList.remove('kui-holding');
    adultHold = null;
  }

  function beginAdultHold(btn, pointerId) {
    cancelAdultHold();
    if (!btn) return;
    btn.classList.add('kui-holding');
    const timer = setTimeout(() => {
      if (!adultHold || adultHold.timer !== timer) return;
      adultHold = null;
      if (destroyed) return;
      ignoreAllClicksUntil = performance.now() + 350;
      local.adultOpen = true;
      render();
    }, catalog.adultHoldMs);
    adultHold = { btn, pointerId, timer };
  }

  // -------------------------------------------------------------------------
  // Engine state and local view state.

  function applyEngineState(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const status = STATUSES.has(s.status) ? s.status : (s.status == null ? 'idle' : 'error');
    state = { ...s, status };

    if (s.mode === 'bluey' || s.mode === 'safari') {
      state.mode = s.mode;
      local.lastMode = s.mode;
    } else if (status === 'idle') {
      state.mode = null;
    } else if (state.mode !== 'bluey' && state.mode !== 'safari') {
      state.mode = local.lastMode || null;
    }
    if ((state.mode === 'bluey' || state.mode === 'safari') && status !== 'idle') local.lastMode = state.mode;

    local.override = null;
    if (status !== 'playing') releaseAllInputs(true);
    if (status !== 'loading') local.starting = false;
    if (status !== 'loading') {
      local.actionLock = false;
      clearTimeout(actionLockTimer);
      actionLockTimer = 0;
    }
    cancelAdultHold();
    if (status === 'idle') {
      local.screen = 'home';
      local.adultOpen = false;
      local.driverId = null;
      local.carId = null;
      local.safariVehicleId = null;
      local.starting = false;
      local.actionLock = false;
    }
  }

  function currentStatus() {
    return local.override ? local.override.status : state.status;
  }

  function computeSnap() {
    const status = currentStatus();
    let view;
    if (status === 'loading') view = 'loading';
    else if (status === 'playing') view = 'play';
    else if (status === 'paused') view = 'paused';
    else if (status === 'finished') view = 'finished';
    else if (status === 'error') view = 'error';
    else view = local.adultOpen ? 'adult' : local.screen;

    let mode = null;
    if (status !== 'idle') mode = state.mode || local.override?.mode || local.lastMode || (local.screen === 'safari-vehicle' ? 'safari' : 'bluey');
    else if (local.screen === 'safari-vehicle') mode = 'safari';
    else if (local.screen === 'bluey-driver' || local.screen === 'bluey-car') mode = 'bluey';
    if (['loading', 'play', 'paused', 'finished', 'error'].includes(view) && !mode) mode = 'bluey';
    if (mode !== 'bluey' && mode !== 'safari') mode = null;

    let err = null;
    if (view === 'error') {
      const localErr = local.override && local.override.error;
      const message = asText(localErr?.message) || asText(state.message) || 'Something went wrong.';
      const detail = asText(localErr?.detail) || asText(state.detail);
      err = { message, detail, retryable: localErr ? localErr.retryable !== false : state.retryable !== false };
    }

    const allowed = remainingState();
    const retryAllowed = has('retry') && allowed.retry && (view !== 'error' || err.retryable);
    const homeAllowed = has('exit') && allowed.home;

    let key;
    switch (view) {
      case 'home': key = 'home'; break;
      case 'adult': key = 'adult:' + catalog.settings.map((s) => `${s.id}=${local.settings[s.id] ? 1 : 0}`).join(','); break;
      case 'bluey-driver': key = 'bluey-driver:' + (local.driverId || ''); break;
      case 'bluey-car': key = 'bluey-car:' + (local.driverId || '') + ':' + (local.carId || ''); break;
      case 'safari-vehicle': key = 'safari-vehicle:' + (local.safariVehicleId || '') + ':' + catalog.safari.vehicles.length; break;
      case 'loading': key = `loading:${mode}:${local.override ? 'local' : 'engine'}`; break;
      case 'play': key = `play:${mode}`; break;
      case 'paused': key = `paused:${mode}:${retryAllowed ? 1 : 0}:${homeAllowed ? 1 : 0}`; break;
      case 'finished': key = `finished:${mode}:${summaryText()}:${retryAllowed ? 1 : 0}:${homeAllowed ? 1 : 0}:${contextLabel(mode)}`; break;
      case 'error': key = `error:${mode}:${err.message}:${err.detail}:${retryAllowed ? 1 : 0}:${homeAllowed ? 1 : 0}:${contextLabel(mode)}`; break;
      default: key = view;
    }

    return { status, view, mode, err, retryAllowed, homeAllowed, key };
  }

  // -------------------------------------------------------------------------
  // Dynamic pieces inside the playing and loading screens (updated in place,
  // so held steering/GO buttons are not replaced while fingers are down).

  function blueyInfoHtml() {
    const youDriver = driverInfo(local.driverId);
    const youCar = carInfo(local.carId);
    const youBits = [];
    if (youDriver) youBits.push(youDriver.label);
    if (youCar) youBits.push(youCar.label);
    const r = state.rival;
    let rivalDriver = '';
    let rivalCar = '';
    if (r && typeof r === 'object') {
      rivalDriver = asText(r.label) || asText(r.name) || driverInfo(r.driverId)?.label || asText(r.driver) || '';
      rivalCar = asText(r.carLabel) || asText(r.carName) || carInfo(r.carId)?.label || (typeof r.car === 'string' ? r.car : '') || '';
    } else if (typeof r === 'string') {
      rivalDriver = r;
    }
    const youLabel = youBits.length ? youBits.join(' · ') : asText(state.driverLabel) || 'Ready';
    const rivalLine = rivalDriver || rivalCar ? `<div class="kui-vs-line kui-vs-rival"><span class="kui-vs-label">Rival</span><b>${esc([rivalDriver, rivalCar].filter(Boolean).join(' · '))}</b></div>` : '';
    return `<div class="kui-vs-line kui-vs-you"><span class="kui-vs-label">You</span><b>${esc(youLabel)}</b></div>${rivalLine}`;
  }

  function stopInfo() {
    const s = [state.stop, state.sighting, state.encounter].find((x) => x && typeof x === 'object');
    const loose = !s && (state.animal || state.stopNumber != null || state.sightingNumber != null) ? state : null;
    const raw = s || loose;
    if (!raw) return null;
    const animal = asText(raw.animal) || asText(raw.name) || asText(raw.label) || asText(raw.title);
    const fact = asText(raw.fact) || asText(raw.description) || asText(raw.text);
    const total = numOrNull(raw.total) ?? numOrNull(raw.count) ?? numOrNull(raw.stopsTotal);
    let number = numOrNull(raw.number) ?? numOrNull(raw.stopNumber) ?? numOrNull(raw.sightingNumber);
    if (number == null && numOrNull(raw.index) != null) {
      // Canonical field is `number` (1-based). Treat `index` as 0-based unless it equals total.
      const idx = numOrNull(raw.index);
      number = total != null && idx === total ? idx : idx + 1;
    }
    const seen = raw.seen === true || raw.sighted === true || raw.spotted === true;
    const photoUrl = urlOf(raw.photoUrl) || (typeof raw.photo === 'string' ? urlOf(raw.photo) : '');
    const photo = raw.photo === true || raw.photoTaken === true || raw.photographed === true || !!photoUrl;
    if (!animal && !fact && number == null && !seen && !photo) return null;
    return { animal, fact, total, number, seen, photo, photoUrl };
  }

  function stopCardHtml() {
    const info = stopInfo();
    if (!info) return '';
    const count = info.number != null && info.total != null
      ? `Stop ${info.number} of ${info.total}`
      : info.number != null ? `Stop ${info.number}` : info.total != null ? `${info.total} stops` : '';
    const pills = [];
    if (info.seen) pills.push(`<span class="kui-pill kui-pill-seen" data-pill="seen">${ICONS.check}<span>Seen</span></span>`);
    if (info.photo) pills.push(`<span class="kui-pill kui-pill-photo" data-pill="photo">${ICONS.camera}<span>Photo</span></span>`);
    return `<div class="kui-stop" data-kui-stop-card data-stop-number="${info.number ?? ''}" data-stop-total="${info.total ?? ''}">
      ${count ? `<span class="kui-stop-count">${esc(count)}</span>` : ''}
      ${info.animal ? `<strong class="kui-stop-animal">${esc(info.animal)}</strong>` : ''}
      ${info.fact ? `<p class="kui-stop-fact">${esc(info.fact)}</p>` : ''}
      ${pills.length ? `<div class="kui-pills">${pills.join('')}</div>` : ''}
      ${info.photoUrl ? `<img class="kui-stop-photo" src="${esc(info.photoUrl)}" alt="" draggable="false">` : ''}
    </div>`;
  }

  function safariVehicleLabel() {
    return asText(state.vehicleLabel) || asText(state.carLabel) || safariInfo(local.safariVehicleId)?.label || 'Safari';
  }

  // -------------------------------------------------------------------------
  // HTML builders.

  function homeView() {
    const cards = catalog.modes.map((m) => `
      <button type="button" class="kui-mode-card kui-mode-${esc(m.id)}" data-action="mode" data-mode="${esc(m.id)}" aria-label="Play ${esc(m.label)}">
        <span class="kui-mode-pic">${pic(m.thumbnail)}</span>
        <span class="kui-mode-text">
          <strong>${esc(m.label)}</strong>
          ${m.subtitle ? `<small>${esc(m.subtitle)}</small>` : ''}
        </span>
      </button>`).join('');

    return `<section class="kui-screen kui-home" aria-labelledby="kui-home-title">
      <header class="kui-home-head">
        <p class="kui-brand">Savanna Rally</p>
        <h1 id="kui-home-title">Let's play!</h1>
      </header>
      <div class="kui-modes" role="group" aria-label="Choose a game">${cards}</div>
      <footer class="kui-home-foot">
        <button type="button" class="kui-adult-btn" data-action="adult-hold" aria-haspopup="dialog" aria-label="Grown-ups settings. Press and hold.">
          <span class="kui-adult-ico">${ICONS.lock}
            <svg class="kui-hold-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"></circle></svg>
          </span>
          <span class="kui-adult-label">Grown-ups<small>hold</small></span>
        </button>
      </footer>
    </section>`;
  }

  function adultView() {
    const rows = catalog.settings.map((s) => {
      const on = !!local.settings[s.id];
      return `<button type="button" class="kui-setting-row" data-action="toggle-setting" data-id="${esc(s.id)}" role="switch" aria-checked="${on ? 'true' : 'false'}">
        <span class="kui-setting-name">${s.id === 'sound' ? ICONS.sound : ''}<span>${esc(s.label)}</span></span>
        <span class="kui-switch" aria-hidden="true"></span>
      </button>`;
    }).join('');
    return `<section class="kui-screen kui-adult" role="dialog" aria-modal="true" aria-labelledby="kui-adult-title">
      <div class="kui-dialog">
        <div class="kui-dialog-head">
          <span class="kui-kicker">Grown-ups</span>
          <h1 id="kui-adult-title">Settings</h1>
        </div>
        ${rows || `<p class="kui-note">No settings are available here.</p>`}
        <button type="button" class="kui-btn kui-primary kui-wide" data-action="close-adult" data-autofocus>Done</button>
        <p class="kui-hint">Kept apart from the play buttons so little hands do not change them by accident.</p>
      </div>
    </section>`;
  }

  function backButton(action, label = 'Back') {
    return `<button type="button" class="kui-btn kui-back" data-action="${action}" aria-label="${esc(label)}">${ICONS.back}<span>${esc(label)}</span></button>`;
  }

  function dots(step) {
    // Two-step progress for Bluey only.
    return `<span class="kui-step-dots" aria-hidden="true"><i class="kui-dot${step === 1 ? ' on' : ''}"></i><i class="kui-dot${step === 2 ? ' on' : ''}"></i></span>`;
  }

  function blueyDriverView() {
    const cards = catalog.bluey.drivers.map((d) => {
      const selected = local.driverId === d.id;
      return `<button type="button" class="kui-pick-card" data-action="pick-driver" data-id="${esc(d.id)}" aria-pressed="${selected ? 'true' : 'false'}">
        <span class="kui-pick-pic">${pic(d.thumbnail)}</span>
        <span class="kui-pick-name">${esc(d.label)}</span>
        <span class="kui-pick-tick" aria-hidden="true">${ICONS.check}</span>
      </button>`;
    }).join('');
    return `<section class="kui-screen kui-picker" data-kui-screen="bluey-driver" aria-labelledby="kui-step-title">
      <header class="kui-bar">
        ${backButton('back-home')}
        <div class="kui-step"><span class="kui-kicker">Bluey</span><h1 id="kui-step-title">Who's driving?</h1></div>
        ${dots(1)}
      </header>
      <div class="kui-choices" data-count="${Math.max(1, catalog.bluey.drivers.length)}" role="group" aria-label="Choose a driver">
        ${cards || `<p class="kui-empty">No drivers are ready yet.</p>`}
      </div>
    </section>`;
  }

  function blueyCarView() {
    const driver = driverInfo(local.driverId);
    const canStart = !!(driver && carInfo(local.carId));
    const cards = catalog.bluey.cars.map((c) => {
      const selected = local.carId === c.id;
      return `<button type="button" class="kui-pick-card" data-action="pick-car" data-id="${esc(c.id)}" aria-pressed="${selected ? 'true' : 'false'}">
        <span class="kui-pick-pic">${pic(carImage(c, local.driverId))}</span>
        <span class="kui-pick-name">${esc(c.label)}</span>
        <span class="kui-pick-tick" aria-hidden="true">${ICONS.check}</span>
      </button>`;
    }).join('');
    return `<section class="kui-screen kui-picker" data-kui-screen="bluey-car" aria-labelledby="kui-step-title">
      <header class="kui-bar">
        ${backButton('back-driver')}
        <div class="kui-step"><span class="kui-kicker">${esc(driver ? driver.label : 'Bluey')}</span><h1 id="kui-step-title">Pick a car</h1></div>
        ${dots(2)}
      </header>
      <div class="kui-choices" data-count="${Math.max(1, catalog.bluey.cars.length)}" role="group" aria-label="Choose a car">
        ${cards || `<p class="kui-empty">No cars are ready yet.</p>`}
      </div>
      <footer class="kui-foot">
        <button type="button" class="kui-btn kui-primary kui-start" data-action="start-bluey" ${canStart ? '' : 'disabled'}>${ICONS.play}<span>Start</span></button>
      </footer>
    </section>`;
  }

  function safariVehicleView() {
    const vehicles = catalog.safari.vehicles;
    const canStart = !!safariInfo(local.safariVehicleId);
    const cards = vehicles.map((v) => {
      const selected = local.safariVehicleId === v.id;
      return `<button type="button" class="kui-pick-card" data-action="pick-safari" data-id="${esc(v.id)}" aria-pressed="${selected ? 'true' : 'false'}">
        <span class="kui-pick-pic">${pic(v.thumbnail)}</span>
        <span class="kui-pick-name">${esc(v.label)}</span>
        <span class="kui-pick-tick" aria-hidden="true">${ICONS.check}</span>
      </button>`;
    }).join('');
    return `<section class="kui-screen kui-picker" data-kui-screen="safari-vehicle" aria-labelledby="kui-step-title">
      <header class="kui-bar">
        ${backButton('back-home')}
        <div class="kui-step"><span class="kui-kicker">Safari</span><h1 id="kui-step-title">Pick a car</h1></div>
        <span class="kui-step-dots" aria-hidden="true"></span>
      </header>
      <div class="kui-choices" data-count="${Math.max(1, vehicles.length)}" role="group" aria-label="Choose a safari car">
        ${cards || `<p class="kui-empty">No safari cars are ready yet.</p>`}
      </div>
      <footer class="kui-foot">
        <button type="button" class="kui-btn kui-primary kui-start" data-action="start-safari" ${canStart ? '' : 'disabled'}>${ICONS.play}<span>Start</span></button>
      </footer>
    </section>`;
  }

  function loadingView(snap) {
    const m = modeInfo(snap.mode);
    return `<section class="kui-screen kui-loading" role="status" aria-live="polite" aria-labelledby="kui-loading-title">
      <div class="kui-loading-card">
        <div class="kui-loading-pic">${pic(m.thumbnail)}</div>
        <span class="kui-kicker">${esc(m.label)}</span>
        <h1 id="kui-loading-title">Getting ready</h1>
        <div class="kui-loading-row">
          <span class="kui-spinner" aria-hidden="true"></span>
          <p class="kui-loading-msg" data-kui-loading-message>${esc(defaultLoadingMessage(snap.mode))}</p>
        </div>
        <div class="kui-progress" data-kui-progress role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden><i></i></div>
        <p class="kui-progress-num" data-kui-progress-num hidden></p>
      </div>
    </section>`;
  }

  function defaultLoadingMessage(mode) {
    return mode === 'safari' ? 'Getting the safari car ready…' : 'Getting the cars ready…';
  }

  function playView(snap) {
    if (snap.mode === 'safari') {
      return `<section class="kui-screen kui-play kui-play-safari" aria-label="Safari tour">
        <div class="kui-hud-top">
          <div class="kui-safari-badge">
            <span class="kui-kicker">Safari</span>
            <b data-kui-safari-car>${esc(safariVehicleLabel())}</b>
          </div>
        </div>
        <div class="kui-stop-wrap" data-kui-stop-wrap hidden><div data-kui-stop aria-live="polite"></div></div>
        <button type="button" class="kui-hud-pause" data-action="pause" aria-label="Pause safari">${ICONS.pause}<span>Pause</span></button>
      </section>`;
    }
    return `<section class="kui-screen kui-play kui-play-bluey" aria-label="Bluey driving">
      <div class="kui-hud-top">
        <div class="kui-vs" data-kui-rival aria-live="polite">${blueyInfoHtml()}</div>
        <button type="button" class="kui-pause-btn" data-action="pause" aria-label="Pause">${ICONS.pause}<span>Pause</span></button>
      </div>
      <div class="kui-controls">
        <div class="kui-steer" role="group" aria-label="Steer">
          <button type="button" class="kui-pad" data-hold="left" aria-label="Steer left" aria-pressed="false">${ICONS.left}<span>Left</span></button>
          <button type="button" class="kui-pad" data-hold="right" aria-label="Steer right" aria-pressed="false">${ICONS.right}<span>Right</span></button>
        </div>
        <button type="button" class="kui-go" data-hold="go" aria-label="Go faster" aria-pressed="false">GO</button>
      </div>
    </section>`;
  }

  function pausedView(snap) {
    const mainLabel = snap.mode === 'safari' ? 'Go' : 'Resume';
    return `<section class="kui-overlay kui-paused" role="dialog" aria-modal="true" aria-labelledby="kui-paused-title">
      <div class="kui-dialog">
        <span class="kui-kicker">${esc(contextLabel(snap.mode))}</span>
        <h1 id="kui-paused-title">Paused</h1>
        <button type="button" class="kui-btn kui-primary" data-action="resume" data-autofocus>${ICONS.play}<span>${mainLabel}</span></button>
        ${snap.retryAllowed ? `<button type="button" class="kui-btn kui-secondary" data-action="retry">${ICONS.retry}<span>Play again</span></button>` : ''}
        ${snap.homeAllowed ? `<button type="button" class="kui-btn kui-ghost" data-action="home">${ICONS.home}<span>Home</span></button>` : ''}
      </div>
    </section>`;
  }

  function finishedView(snap) {
    const buttons = [];
    if (snap.retryAllowed) buttons.push(`<button type="button" class="kui-btn kui-primary" data-action="retry" data-autofocus>${ICONS.retry}<span>Play again</span></button>`);
    if (snap.homeAllowed) buttons.push(`<button type="button" class="kui-btn ${snap.retryAllowed ? 'kui-secondary' : 'kui-primary'}" data-action="home" ${snap.retryAllowed ? '' : 'data-autofocus'}>${ICONS.home}<span>Home</span></button>`);
    const summary = summaryText();
    return `<section class="kui-screen kui-result kui-finished" role="dialog" aria-modal="true" aria-labelledby="kui-finished-title">
      <div class="kui-dialog kui-dialog--center">
        <span class="kui-result-badge" aria-hidden="true">${ICONS.flag}</span>
        <span class="kui-kicker">${esc(contextLabel(snap.mode))}</span>
        <h1 id="kui-finished-title">Well done!</h1>
        <p class="kui-result-text">${esc(summary || 'Great job!')}</p>
        ${buttons.length ? buttons.join('') : `<p class="kui-note">Please ask a grown-up to close this screen.</p>`}
      </div>
    </section>`;
  }

  function errorView(snap) {
    const err = snap.err || { message: 'Something went wrong.', detail: '', retryable: true };
    const buttons = [];
    if (snap.retryAllowed) buttons.push(`<button type="button" class="kui-btn kui-primary" data-action="retry" data-autofocus>${ICONS.retry}<span>Try again</span></button>`);
    if (snap.homeAllowed) buttons.push(`<button type="button" class="kui-btn ${snap.retryAllowed ? 'kui-secondary' : 'kui-primary'}" data-action="home" ${snap.retryAllowed ? '' : 'data-autofocus'}>${ICONS.home}<span>Home</span></button>`);
    return `<section class="kui-screen kui-result kui-error" role="alertdialog" aria-modal="true" aria-labelledby="kui-error-title" aria-describedby="kui-error-text">
      <div class="kui-dialog kui-dialog--center">
        <span class="kui-result-badge kui-badge-bad" aria-hidden="true">${ICONS.alert}</span>
        <span class="kui-kicker">${esc(contextLabel(snap.mode))}</span>
        <h1 id="kui-error-title">Oops!</h1>
        <p class="kui-result-text" id="kui-error-text">${esc(err.message)}</p>
        ${err.detail ? `<p class="kui-note">${esc(err.detail)}</p>` : ''}
        ${buttons.length ? buttons.join('') : `<p class="kui-note">Please ask a grown-up to close this screen.</p>`}
      </div>
    </section>`;
  }

  function buildHtml(snap) {
    switch (snap.view) {
      case 'home': return homeView();
      case 'adult': return adultView();
      case 'bluey-driver': return blueyDriverView();
      case 'bluey-car': return blueyCarView();
      case 'safari-vehicle': return safariVehicleView();
      case 'loading': return loadingView(snap);
      case 'play': return playView(snap);
      case 'paused': return pausedView(snap);
      case 'finished': return finishedView(snap);
      case 'error': return errorView(snap);
      default: return homeView();
    }
  }

  // -------------------------------------------------------------------------
  // In-place updates for views whose content changes while they stay on screen.

  function updateView(snap) {
    if (snap.view === 'loading') {
      const msg = container.querySelector('[data-kui-loading-message]');
      const engineMessage = !local.override && state.status === 'loading' ? asText(state.message) : '';
      if (msg) msg.textContent = engineMessage || defaultLoadingMessage(snap.mode);
      const p = !local.override && state.status === 'loading' && typeof state.progress === 'number' && Number.isFinite(state.progress) && state.progress >= 0 && state.progress <= 1 ? state.progress : null;
      const bar = container.querySelector('[data-kui-progress]');
      const num = container.querySelector('[data-kui-progress-num]');
      if (bar) {
        bar.hidden = p === null;
        bar.setAttribute('aria-valuenow', p === null ? '0' : String(Math.round(p * 100)));
        const fill = bar.querySelector('i');
        if (fill) fill.style.width = p === null ? '0%' : `${(p * 100).toFixed(1)}%`;
      }
      if (num) {
        num.hidden = p === null;
        num.textContent = p === null ? '' : `${Math.round(p * 100)}%`;
      }
      return;
    }

    if (snap.view === 'play') {
      if (snap.mode === 'bluey') {
        const box = container.querySelector('[data-kui-rival]');
        if (box) box.innerHTML = blueyInfoHtml();
      } else {
        const wrap = container.querySelector('[data-kui-stop-wrap]');
        const box = container.querySelector('[data-kui-stop]');
        const html = stopCardHtml();
        if (box && wrap) {
          if (html) {
            box.innerHTML = html;
            wrap.hidden = false;
          } else {
            box.innerHTML = '';
            wrap.hidden = true;
          }
        }
        const car = container.querySelector('[data-kui-safari-car]');
        if (car) car.textContent = safariVehicleLabel();
      }
    }
  }

  // -------------------------------------------------------------------------
  // Render. The DOM is rebuilt only when the screen structure changes, then
  // dynamic text is patched in place.

  function render() {
    if (destroyed) return;
    const snap = computeSnap();
    const built = snap.key !== renderedKey;
    if (built) {
      releaseAllInputs(true);
      cancelAdultHold();
      renderedKey = snap.key;
      container.dataset.kidsView = snap.view;
      container.dataset.kidsStatus = snap.status;
      if (snap.mode) container.dataset.kidsMode = snap.mode; else delete container.dataset.kidsMode;
      container.innerHTML = buildHtml(snap);
    }
    updateView(snap);

    const enteringModal = built && snap.view !== previousView && ['paused', 'finished', 'error', 'adult'].includes(snap.view);
    previousView = snap.view;
    if (enteringModal) {
      const target = container.querySelector('[data-autofocus]');
      if (target && typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch (_) { try { target.focus(); } catch (__) {} }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Adapter calls with repeated-tap guards and promise/error handling.

  function lockAction() {
    local.actionLock = true;
    clearTimeout(actionLockTimer);
    actionLockTimer = setTimeout(() => {
      actionLockTimer = 0;
      if (destroyed) return;
      if (local.actionLock) {
        local.actionLock = false;
        render();
      }
    }, 1600);
  }

  function unlockAction() {
    local.actionLock = false;
    clearTimeout(actionLockTimer);
    actionLockTimer = 0;
  }

  function errorMessageOf(err) {
    if (err && typeof err.message === 'string' && err.message.trim()) return err.message.trim();
    if (typeof err === 'string' && err.trim()) return err.trim();
    return '';
  }

  function showLocalError(err) {
    if (destroyed) return;
    local.starting = false;
    unlockAction();
    const mode = state.mode || local.override?.mode || local.lastMode || 'bluey';
    local.override = {
      status: 'error',
      mode,
      error: {
        message: 'Something went wrong.',
        detail: errorMessageOf(err),
        retryable: true,
      },
    };
    render();
  }

  function beginStart(mode, payload) {
    if (destroyed || local.starting || local.actionLock) return;
    if (local.override) return;
    if (state.status !== 'idle') return;
    if (!has('start')) {
      showLocalError('The game is not ready yet (game.start is missing).');
      return;
    }
    local.starting = true;
    local.actionLock = true;
    local.lastMode = mode;
    local.override = { status: 'loading', mode };
    releaseAllInputs(true);
    render();

    let result;
    try {
      result = game.start({ ...payload });
    } catch (err) {
      if (local.override && local.override.status === 'loading') showLocalError(err);
      return;
    }
    const watchStart = () => {
      if (destroyed) return;
      if (local.override && local.override.status === 'loading' && state.status === 'idle') {
        clearTimeout(actionLockTimer);
        actionLockTimer = setTimeout(() => {
          actionLockTimer = 0;
          if (destroyed) return;
          if (local.override && local.override.status === 'loading' && state.status === 'idle') {
            local.starting = false;
            local.actionLock = false;
            local.override = null;
            render();
          }
        }, 1600);
      }
    };
    if (result && typeof result.then === 'function') {
      result.then(watchStart, (err) => {
        if (destroyed) return;
        if (local.override && local.override.status === 'loading') showLocalError(err);
      });
    } else {
      watchStart();
    }
  }

  function callAdapter(name) {
    if (destroyed || local.actionLock) return;
    if (!has(name)) return;
    lockAction();
    const before = currentStatus();
    let result;
    try {
      result = game[name]();
    } catch (err) {
      showLocalError(err);
      return;
    }
    if (result && typeof result.then === 'function') {
      result.then(() => {
        if (destroyed) return;
        if (currentStatus() === before && local.actionLock) {
          unlockAction();
          render();
        }
      }, (err) => {
        if (destroyed) return;
        showLocalError(err);
      });
    }
    // A synchronous adapter reply still waits for its state event; the 1.6 s
    // lock watchdog keeps the UI from getting stuck if no event ever arrives.
  }

  function toggleSetting(id, btn) {
    const def = catalog.settings.find((s) => s.id === id);
    if (!def) return;
    const previous = !!local.settings[id];
    const next = !previous;
    local.settings[id] = next;
    if (btn) btn.setAttribute('aria-checked', next ? 'true' : 'false');
    renderedKey = computeSnap().key;

    const revert = () => {
      if (destroyed) return;
      local.settings[id] = previous;
      const current = [...container.querySelectorAll('[data-action="toggle-setting"]')].find((b) => b.dataset.id === id);
      if (current) current.setAttribute('aria-checked', previous ? 'true' : 'false');
      renderedKey = computeSnap().key;
    };

    if (!has('setSettings')) return;
    let result;
    try {
      result = game.setSettings({ ...local.settings });
    } catch (_) {
      revert();
      return;
    }
    if (result && typeof result.then === 'function') result.then(undefined, revert);
  }

  function handleAction(action, btn) {
    if (destroyed) return;
    switch (action) {
      case 'mode': {
        const id = btn.dataset.mode;
        if (id !== 'bluey' && id !== 'safari') break;
        if (currentStatus() !== 'idle') break;
        if (id === 'bluey') {
          local.screen = 'bluey-driver';
          local.driverId = null;
          local.carId = null;
        } else {
          local.screen = 'safari-vehicle';
          local.safariVehicleId = null;
        }
        render();
        break;
      }
      case 'back-home': {
        if (currentStatus() !== 'idle') break;
        local.screen = 'home';
        local.adultOpen = false;
        render();
        break;
      }
      case 'back-driver': {
        if (currentStatus() !== 'idle') break;
        local.screen = 'bluey-driver';
        render();
        break;
      }
      case 'pick-driver': {
        const d = driverInfo(btn.dataset.id);
        if (!d) break;
        if (local.driverId !== d.id) local.carId = null;
        local.driverId = d.id;
        local.screen = 'bluey-car';
        render();
        break;
      }
      case 'pick-car': {
        const c = carInfo(btn.dataset.id);
        if (!c) break;
        local.carId = c.id;
        render();
        break;
      }
      case 'pick-safari': {
        const v = safariInfo(btn.dataset.id);
        if (!v) break;
        local.safariVehicleId = v.id;
        render();
        break;
      }
      case 'start-bluey': {
        const d = driverInfo(local.driverId);
        const c = carInfo(local.carId);
        if (!d || !c) break;
        beginStart('bluey', { mode: 'bluey', driverId: d.id, carId: c.id });
        break;
      }
      case 'start-safari': {
        const v = safariInfo(local.safariVehicleId);
        if (!v) break;
        beginStart('safari', { mode: 'safari', carId: v.id });
        break;
      }
      case 'pause':
      case 'resume':
      case 'retry':
      case 'home':
        releaseAllInputs(true);
        callAdapter(action === 'home' ? 'exit' : action);
        break;
      case 'close-adult': {
        ignoreAllClicksUntil = 0;
        local.adultOpen = false;
        render();
        break;
      }
      case 'toggle-setting': {
        toggleSetting(btn.dataset.id, btn);
        break;
      }
      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Event delegation: one set of listeners for the lifetime of the mount.

  function closestButton(target) {
    return target && typeof target.closest === 'function' ? target.closest('button') : null;
  }

  function onClick(e) {
    if (destroyed) return;
    if (performance.now() < ignoreAllClicksUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const btn = closestButton(e.target);
    if (!btn || !container.contains(btn) || btn.disabled) return;
    const action = btn.dataset.action;
    if (!action || action === 'adult-hold' || btn.dataset.hold) return;

    // Ignore a second pointer click on the same spot right after a screen change
    // (for example a repeated tap on Home landing on the new screen underneath).
    if (e.detail > 0) {
      const now = performance.now();
      const dx = e.clientX - lastPointerClick.x;
      const dy = e.clientY - lastPointerClick.y;
      if (now - lastPointerClick.t < 350 && dx * dx + dy * dy < 120 * 120) return;
      lastPointerClick = { t: now, x: e.clientX, y: e.clientY };
    }
    handleAction(action, btn, e);
  }

  function onPointerDown(e) {
    if (destroyed) return;
    const target = closestButton(e.target);
    if (!target || !container.contains(target)) return;

    if (target.dataset.hold) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (pointerControls.has(e.pointerId)) return;
      e.preventDefault();
      const control = target.dataset.hold;
      if (control !== 'left' && control !== 'right' && control !== 'go') return;
      pointerControls.set(e.pointerId, { control, el: target });
      try { target.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ }
      updateHeldVisual(control);
      pushInput();
      return;
    }

    if (target.dataset.action === 'adult-hold') {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { target.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ }
      beginAdultHold(target, e.pointerId);
    }
  }

  function onPointerMove(e) {
    if (destroyed) return;
    const rec = pointerControls.get(e.pointerId);
    if (rec) {
      const r = rec.el.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) releasePointer(e.pointerId);
      return;
    }
    if (adultHold && adultHold.pointerId === e.pointerId && adultHold.btn) {
      const r = adultHold.btn.getBoundingClientRect();
      const inside = e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 12 && e.clientY <= r.bottom + 12;
      if (!inside) cancelAdultHold();
    }
  }

  function onPointerEnd(e) {
    if (destroyed) return;
    releasePointer(e.pointerId);
    if (adultHold && adultHold.pointerId === e.pointerId) cancelAdultHold();
  }

  function onContextMenu(e) {
    const target = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-hold], [data-action="adult-hold"]') : null;
    if (target) e.preventDefault();
  }

  function onKeyDown(e) {
    if (destroyed) return;
    if (e.key === 'Escape') {
      const snap = computeSnap();
      if (snap.view === 'adult') {
        e.preventDefault();
        ignoreAllClicksUntil = 0;
        local.adultOpen = false;
        render();
      } else if (snap.view === 'paused') {
        e.preventDefault();
        releaseAllInputs(true);
        callAdapter('resume');
      }
      return;
    }
    const btn = closestButton(e.target);
    if (btn && btn.dataset.action === 'adult-hold' && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      if (!e.repeat && !adultHold) beginAdultHold(btn, null);
    }
  }

  function onKeyUp(e) {
    if (destroyed) return;
    if ((e.key === ' ' || e.key === 'Enter') && adultHold && adultHold.pointerId == null) {
      e.preventDefault();
      cancelAdultHold();
    }
  }

  function onInterruption() {
    if (destroyed) return;
    releaseAllInputs(true);
    cancelAdultHold();
    const status = currentStatus();
    if (status === 'playing' && !local.override && has('pause')) {
      try {
        const result = game.pause();
        if (result && typeof result.then === 'function') result.then(undefined, () => {});
      } catch (_) { /* input has already been released; the engine owns recovery */ }
    }
  }

  const onBlur = () => onInterruption();
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') onInterruption();
  };

  container.addEventListener('click', onClick);
  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerEnd);
  window.addEventListener('pointercancel', onPointerEnd);
  window.addEventListener('lostpointercapture', onPointerEnd, true);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // -------------------------------------------------------------------------
  // Subscribe and draw the first screen.

  function onEngineState(next) {
    if (destroyed) return;
    applyEngineState(next);
    if (ready) render();
  }

  if (typeof game.subscribe === 'function') {
    try {
      const maybeUnsubscribe = game.subscribe(onEngineState);
      if (typeof maybeUnsubscribe === 'function') unsubscribe = maybeUnsubscribe;
      else if (maybeUnsubscribe && typeof maybeUnsubscribe.unsubscribe === 'function') unsubscribe = () => maybeUnsubscribe.unsubscribe();
    } catch (err) {
      state = { status: 'error', mode: null, message: 'Something went wrong.', detail: errorMessageOf(err), retryable: true };
    }
  }
  if (typeof game.getState === 'function') {
    try {
      const initial = game.getState();
      if (initial && typeof initial === 'object' && STATUSES.has(initial.status)) {
        state = { ...initial };
        if (initial.mode === 'bluey' || initial.mode === 'safari') local.lastMode = initial.mode;
      }
    } catch (_) { /* optional helper */ }
  }

  ready = true;
  render();

  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    cancelAdultHold();
    clearTimeout(actionLockTimer);
    actionLockTimer = 0;
    // Send an explicit released state before detaching, then unsubscribe.
    releaseAllInputs(true);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerEnd);
    window.removeEventListener('pointercancel', onPointerEnd);
    window.removeEventListener('lostpointercapture', onPointerEnd, true);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    if (typeof unsubscribe === 'function') {
      try { unsubscribe(); } catch (_) { /* adapter owns subscription cleanup */ }
    }
    unsubscribe = null;
    container.remove();
    if (mounts.get(root) === cleanup) mounts.delete(root);
  }

  mounts.set(root, cleanup);
  return cleanup;
}
