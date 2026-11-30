// Page wiring: one store { bench, exam }, persisted to localStorage; three instrument areas;
// the checklist drawer (app/exam/, optional) mounted by a guarded dynamic import.

import * as E from './engine/index.js';
import { createStore, fillDefaults, loadSaved, persist } from './store.js';
import { mountAfg } from './ui/afg.js';
import { mountBench } from './ui/bench.js';
import { mountScope } from './ui/scope.js';

const STORAGE_KEY = 'responsi-junpro.mini-bench.v1';
const selftest = new URLSearchParams(location.search).has('selftest');

function initialState() {
  const fresh = { bench: E.defaultBench(), exam: {} };
  if (selftest) return fresh; // the self-test never reads or writes the user's saved bench
  const saved = loadSaved(STORAGE_KEY);
  if (!saved) return fresh;
  try {
    const bench = saved.bench ? fillDefaults(fresh.bench, saved.bench) : fresh.bench;
    E.acquire(bench, { npts: 16 }); // throws on an unknown circuit type / probe node
    const exam = saved.exam && typeof saved.exam === 'object' ? saved.exam : {};
    return { bench, exam };
  } catch (e) {
    console.warn('Saved bench unreadable, starting from the factory state', e);
    return fresh;
  }
}

const store = createStore(initialState());
if (!selftest) persist(store, STORAGE_KEY);

/** Apply a bench reducer (bench, rnd) => bench, then settle (completes an armed Single). */
function act(fn) {
  try {
    store.update(s => {
      const next = E.settle(fn(s.bench, Math.random));
      return next === s.bench ? s : { ...s, bench: next };
    });
  } catch (e) {
    console.error(e);
    notify(`Error: ${e.message}`);
  }
}
/** On-screen message (the scope's message box; falls back to an alert before the panels exist). */
let say = null; // set once the scope panel is mounted
function notify(text) {
  if (say) say(text);
  else alert(text);
}

const ctx = { store, act };
const afg = mountAfg(document.getElementById('afg'), ctx);
const bench = mountBench(document.getElementById('bench'), ctx);
const scope = mountScope(document.getElementById('scope'), ctx);
say = scope.say;
// each panel renders on its own, so one failing panel cannot freeze the others
const renderAll = () => {
  for (const panel of [afg, bench, scope]) {
    try { panel.render(); } catch (e) { console.error(e); notify(`Display error: ${e.message}`); }
  }
};
store.subscribe(renderAll);
renderAll();

document.getElementById('reset-bench').addEventListener('click', () => {
  if (!selftest && !confirm('Reset the whole bench (AFG, circuit, probes, scope) to the factory state? The checklist is kept.')) return;
  store.update(s => ({ ...s, bench: E.defaultBench() }));
  afg.reset();
  scope.reset();
});

// ---- checklist drawer ("Lembar responsi")
const drawer = document.getElementById('checklist');
const toggle = document.getElementById('toggle-checklist');
toggle.addEventListener('click', () => {
  const open = !drawer.classList.contains('open');
  drawer.classList.toggle('open', open);
  document.body.classList.toggle('drawer-open', open);
  toggle.setAttribute('aria-expanded', String(open));
});
import('./exam/index.js')
  .then(m => m.mountChecklist(drawer, store))
  .catch(err => {
    console.info('Checklist not mounted:', err);
    drawer.innerHTML = '<div class="drawer-missing">Checklist not installed (app/exam/ is missing or failed to load).</div>';
  });

// test hook for app/selftest.js and the browser console
window.__bench = { store, E, act, afg, bench, scope };
if (selftest) import('./selftest.js').then(m => m.run(window.__bench));
