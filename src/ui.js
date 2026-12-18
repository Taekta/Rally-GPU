// Screen controls: stats, Settings panel (bottom sheet on phones), Walk and Fly buttons, phone stick. (Interim: to be moved onto the Z Draw menu kit, see QUEUE.md.)
import { LIGHTS, LOOK } from './world/look.js';
const $ = (id) => document.getElementById(id);

export function createUI(S, on) {
  const touch = matchMedia('(pointer: coarse)').matches;
  document.body.classList.toggle('touch', touch);

  const btn = $('settingsBtn'), panel = $('settings');
  const setOpen = (o) => { panel.classList.toggle('open', o); btn.setAttribute('aria-expanded', o); document.body.classList.toggle('sheet-open', o); };
  btn.addEventListener('click', () => {
    const open = !panel.classList.contains('open');
    setOpen(open);
    if (open) panel.scrollTop = 0;
  });

  for (const row of panel.querySelectorAll('.row[data-key]')) {
    const key = row.dataset.key;
    row.setAttribute('aria-checked', S[key]);
    row.addEventListener('click', () => { S[key] = !S[key]; row.setAttribute('aria-checked', S[key]); on.onToggle(key); });
  }
  const seg = (id, key, cb, parse) => {
    const el = $(id), mark = () => el.querySelectorAll('button').forEach((b) => {
      const selected = parse(b.dataset.v) === S[key];
      b.classList.toggle('on', selected);
      b.setAttribute('aria-pressed', String(selected));
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || parse(b.dataset.v) === S[key]) return;
      S[key] = parse(b.dataset.v); mark(); cb(S[key]);
    });
    mark(); return mark;
  };
  const markRes = seg('resSeg', 'res', on.onRes, Number);
  for (const [look, label] of Object.entries(LIGHTS)) {
    const button = document.createElement('button');
    button.dataset.v = look;
    button.textContent = label;
    $('lightSeg').append(button);
  }
  const markLight = seg('lightSeg', 'look', on.onLight, (v) => v);
  let loadGrassLook = () => {};
  // debug: hide or show one kind of thing (not saved)
  $('debugShow').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    on.onShow(b.dataset.k, b.classList.toggle('on'));
  });

  const benchBtn = $('benchBtn'), benchOut = $('benchOut');
  const showHist = () => { const h = JSON.parse(localStorage.getItem('savannaBench') || '[]'); benchOut.textContent = h.length ? 'Last results:\n' + h.join('\n') : ''; };
  showHist();
  benchBtn.addEventListener('click', () => {
    if (benchBtn.disabled) return;
    benchBtn.disabled = true; benchBtn.textContent = 'Testing for 24 seconds...'; setOpen(false); on.onBench();
  });

  $('closeSettings').onclick = () => { setOpen(false); btn.focus(); };
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && panel.classList.contains('open')) $('closeSettings').click();
  });
  for (const row of panel.querySelectorAll('[role="switch"]')) {
    row.tabIndex = 0;
    row.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); }
    };
  }
  const walkBtn = $('walkBtn'), flyBtn = $('flyBtn');
  return {
    syncRes: () => markRes(),
    syncLight() { markLight(); loadGrassLook(); },
    closeSettings() { setOpen(false); },
    stick: $('stick'), knob: $('knob'), walkBtn, flyBtn,
    onMode(m) {
      walkBtn.setAttribute('aria-pressed', String(m === 'walk'));
      flyBtn.setAttribute('aria-pressed', String(m === 'fly'));
    },
    // Keep the owner's saved grass per light, even without the editing UI.
    bindGrassLooks(grass) {
      const storageKey = () => ({ day: 'savannaGrassDay', evening: 'savannaGrass', dusk: 'savannaGrassDusk' })[LOOK];
      loadGrassLook = () => {
        let saved = JSON.parse(localStorage.getItem(storageKey()) || 'null');
        if (!saved) {
          const earlier = LOOK === 'dusk' ? localStorage.getItem('savannaGrassDay') : null;
          saved = JSON.parse(earlier || localStorage.getItem('savannaGrass') || '{}');
          if (LOOK !== 'evening') for (const key of ['savFoot', 'savTip', 'lagFoot', 'lagTip', 'bright', 'shadow']) delete saved[key];
        }
        if (Number.isFinite(saved.density) && saved.farDensity === undefined) {
          saved.farDensity = Math.max(0, Math.min(saved.density, grass.defaults.farDensity));
        }
        for (const k of grass.controls) if (!k.temp) k.set(saved[k.key] ?? grass.defaults[k.key]);
      };
      loadGrassLook();
    },
    stats(html) { if ($('performance').open && panel.classList.contains('open')) $('stats').innerHTML = html; },
    benchDone(line) {
      const h = JSON.parse(localStorage.getItem('savannaBench') || '[]'); h.unshift(line); h.length = Math.min(h.length, 5);
      localStorage.setItem('savannaBench', JSON.stringify(h)); showHist();
      benchBtn.disabled = false; benchBtn.textContent = 'Run speed test';
    },
  };
}
