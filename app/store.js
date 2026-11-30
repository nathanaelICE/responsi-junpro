// One store for the whole page. App state is { bench, exam }:
//   bench — the engine bench state (docs/engine-api.md), owned by the instrument panels;
//   exam  — owned by the checklist drawer (app/exam/), opaque here but persisted with bench.

/** createStore(initialState) → { get, set, update, subscribe }. */
export function createStore(initialState) {
  let state = initialState;
  const subs = new Set();
  const set = next => {
    if (next === state) return;
    state = next;
    for (const fn of [...subs]) {
      try { fn(state); } catch (e) { console.error(e); }
    }
  };
  return {
    get: () => state,
    set,
    update: fn => set(fn(state)),
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Fill a saved object from a template: keys missing in `saved` (or of the wrong kind) take the
 * template's value, so a state saved by an older version still has every field the code reads.
 * Template null means "anything goes" (e.g. scope.acq.frozen, cursor.ref.h).
 */
export function fillDefaults(template, saved) {
  if (template === null || template === undefined) return saved === undefined ? template : saved;
  if (Array.isArray(template)) {
    if (!Array.isArray(saved)) return template;
    // fixed-length tuples of objects (afg.ch, scope.ch, probes): fill each element
    if (template.length > 0 && isObj(template[0]) && saved.length === template.length) {
      return template.map((t, i) => fillDefaults(t, saved[i]));
    }
    return saved;
  }
  if (isObj(template)) {
    if (!isObj(saved)) return template;
    const out = { ...saved };
    for (const k of Object.keys(template)) out[k] = fillDefaults(template[k], saved[k]);
    return out;
  }
  // primitives: any saved primitive wins (afg load is 'highz' | 50, so types may differ)
  return saved === undefined || saved === null || typeof saved === 'object' ? template : saved;
}

/** Read { bench, exam } from localStorage; returns null when absent or unreadable. */
export function loadSaved(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return isObj(s) ? s : null;
  } catch {
    return null;
  }
}

/** Persist the whole app state on change (debounced). Returns an unsubscribe function. */
export function persist(store, key, delay = 250) {
  let timer = null;
  const save = () => {
    timer = null;
    try { localStorage.setItem(key, JSON.stringify(store.get())); } catch (e) { console.warn('save failed', e); }
  };
  const unsub = store.subscribe(() => { if (timer === null) timer = setTimeout(save, delay); });
  const flush = () => { if (timer !== null) { clearTimeout(timer); save(); } };
  window.addEventListener('pagehide', flush);
  return () => { unsub(); window.removeEventListener('pagehide', flush); };
}
