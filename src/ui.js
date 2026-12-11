// Screen controls: stats, Settings panel (bottom sheet on phones), Walk / Map button, phone stick. (Interim: to be moved onto the Z Draw menu kit, see QUEUE.md.)
import { DAY } from './world/look.js';
const $ = (id) => document.getElementById(id);

export function createUI(S, on) {
  const touch = matchMedia('(pointer: coarse)').matches;
  document.body.classList.toggle('touch', touch);

  const btn = $('settingsBtn'), panel = $('settings');
  const setOpen = (o) => { panel.classList.toggle('open', o); btn.setAttribute('aria-expanded', o); document.body.classList.toggle('sheet-open', o); };
  btn.addEventListener('click', () => setOpen(!panel.classList.contains('open')));

  for (const row of panel.querySelectorAll('.row[data-key]')) {
    const key = row.dataset.key;
    row.setAttribute('aria-checked', S[key]);
    row.addEventListener('click', () => { S[key] = !S[key]; row.setAttribute('aria-checked', S[key]); on.onToggle(key); });
  }
  const seg = (id, key, cb, parse) => {
    const el = $(id), mark = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', parse(b.dataset.v) === S[key]));
    el.addEventListener('click', (e) => { const v = e.target.dataset.v; if (v === undefined) return; S[key] = parse(v); mark(); cb(S[key]); });
    mark(); return mark;
  };
  const markRes = seg('resSeg', 'res', on.onRes, Number);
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

  // Grass editor: opened from Settings; on phones a low bottom sheet so the grass stays in view
  const ed = $('grassEd');
  const setEd = (o) => { ed.classList.toggle('open', o); document.body.classList.toggle('sheet-open', o || panel.classList.contains('open')); };
  $('grassEdBtn').addEventListener('click', () => { setOpen(false); setEd(true); });
  let edClosed = null;   // set when the rally menu opened the editor: it comes back when the editor closes
  $('grassClose').addEventListener('click', () => { setEd(false); if (edClosed) { const f = edClosed; edClosed = null; f(); } });
  btn.addEventListener('click', () => setEd(false));

  const modeBtn = $('modeBtn');
  return {
    syncRes: () => markRes(),
    openGrassEditor(onClose) { edClosed = onClose; setEd(true); },
    stick: $('stick'), knob: $('knob'), modeBtn,
    onMode(m) {
      modeBtn.textContent = m === 'walk' ? 'Fly' : 'Walk';
    },
    // controls come from createGrass(); values are saved in localStorage 'savannaGrass'
    grassEditor(controls, defaults) {
      // Each light keeps its own grass settings. Midday starts from the Evening ones, without their colours.
      const GKEY = DAY ? 'savannaGrassDay' : 'savannaGrass';
      let saved = JSON.parse(localStorage.getItem(GKEY) || 'null');
      if (!saved) { saved = JSON.parse(localStorage.getItem('savannaGrass') || '{}'); if (DAY) for (const k of ['savFoot', 'savTip', 'lagFoot', 'lagTip', 'bright', 'shadow']) delete saved[k]; }
      const store = () => localStorage.setItem(GKEY, JSON.stringify(Object.fromEntries(controls.filter((k) => !k.temp).map((k) => [k.key, k.get()]))));   // temp = a test switch, never saved
      const fmt = (k, v) => (k.step >= 1 ? String(Math.round(v)) : Number(v).toFixed(2));
      const rows = $('grassRows'), tabs = $('grassTabs'), inputs = [];
      const groups = [...new Set(controls.map((k) => k.group))];
      const panes = {};
      for (const g of groups) {
        const t = document.createElement('button'); t.textContent = g; t.dataset.g = g; tabs.append(t);
        const pane = document.createElement('div'); pane.className = 'edPane'; pane.dataset.g = g; rows.append(pane);
        panes[g] = { pane, swatches: null };
      }
      const show = (g) => {
        tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.g === g));
        rows.querySelectorAll('.edPane').forEach((p) => p.classList.toggle('on', p.dataset.g === g));
        localStorage.setItem('savannaGrassTab', g);
      };
      tabs.addEventListener('click', (e) => { if (e.target.dataset.g) show(e.target.dataset.g); });
      for (const k of controls) {
        if (saved[k.key] !== undefined && !k.temp) k.set(saved[k.key]);
        const P = panes[k.group];
        const inp = document.createElement('input'); inp.type = k.type;
        let refresh;
        if (k.type === 'range') {
          inp.min = k.min; inp.max = k.max; inp.step = k.step;
          const row = document.createElement('label'); row.className = 'edRow';
          const top = document.createElement('span'); top.className = 'edTop';
          const name = document.createElement('span'); name.textContent = k.label;
          const val = document.createElement('span'); val.className = 'val';
          top.append(name, val); row.append(top, inp); P.pane.append(row);
          refresh = () => { inp.value = k.get(); val.textContent = fmt(k, k.get()); };
        } else {
          if (!P.swatches) { P.swatches = document.createElement('div'); P.swatches.className = 'edSwatches'; P.pane.append(P.swatches); }
          const sw = document.createElement('label'); sw.className = 'edSwatch';
          const name = document.createElement('span'); name.textContent = k.label;
          sw.append(inp, name); P.swatches.append(sw);
          refresh = () => { inp.value = k.get(); };
        }
        inp.addEventListener('input', () => { k.set(k.type === 'range' ? Number(inp.value) : inp.value); refresh(); store(); });
        refresh(); inputs.push(refresh);
      }
      show(groups.includes(localStorage.getItem('savannaGrassTab')) ? localStorage.getItem('savannaGrassTab') : groups[0]);
      $('grassReset').addEventListener('click', () => { controls.forEach((k) => k.set(defaults[k.key])); inputs.forEach((f) => f()); localStorage.removeItem('savannaGrass'); });
    },
    stats(html) { $('stats').innerHTML = html; },
    benchDone(line) {
      const h = JSON.parse(localStorage.getItem('savannaBench') || '[]'); h.unshift(line); h.length = Math.min(h.length, 5);
      localStorage.setItem('savannaBench', JSON.stringify(h)); showHist();
      benchBtn.disabled = false; benchBtn.textContent = 'Run speed test';
    },
  };
}
