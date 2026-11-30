// A very small DOM stand-in, just enough for mountChecklist under Node (not a *.test.js file).

class ClassList {
  constructor(el) { this.el = el; this.set = new Set(); }
  add(...c) { c.forEach(x => this.set.add(x)); }
  remove(...c) { c.forEach(x => this.set.delete(x)); }
  toggle(c, on) { if (on ?? !this.set.has(c)) this.set.add(c); else this.set.delete(c); }
  contains(c) { return this.set.has(c); }
}

export class FakeEl {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.doc = doc; this.children = []; this.parent = null;
    this.attrs = {}; this.listeners = {}; this.classList = new ClassList(this); this.dataset = {};
    this._text = ''; this.value = ''; this.hidden = false; this.checked = false; this.title = '';
  }
  set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList.set].join(' '); }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'hidden') this.hidden = true; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  dispatch(t) { for (const f of this.listeners[t] ?? []) f({ target: this, type: t }); }
  append(...kids) { for (const k of kids) { if (typeof k !== 'string') k.parent = this; this.children.push(k); } }
  replaceChildren(...kids) { this.children = []; this._text = ''; this.append(...kids); }
  focus() { this.doc.activeElement = this; }
  blur() { if (this.doc.activeElement === this) this.doc.activeElement = null; }
  /** Depth-first search with a predicate. */
  findAll(pred, out = []) {
    for (const c of this.children) if (typeof c !== 'string') { if (pred(c)) out.push(c); c.findAll(pred, out); }
    return out;
  }
  byClass(c) { return this.findAll(e => e.classList.contains(c)); }
}

export function installFakeDom() {
  const doc = {
    activeElement: null,
    createElement: tag => new FakeEl(tag, doc),
    querySelector: sel => (sel.startsWith('link') ? doc.head.findAll(e => e.tagName === 'LINK')[0] ?? null : null),
  };
  doc.head = new FakeEl('head', doc);
  globalThis.document = doc;
  // Synchronous frames: render as soon as the store notifies.
  globalThis.requestAnimationFrame = f => { f(); return 0; };
  return doc;
}

/** The store contract of app/store.js: get, set, update, subscribe → unsubscribe. */
export function fakeStore(initial) {
  let state = initial;
  const subs = new Set();
  return {
    get: () => state,
    set(next) { state = next; for (const f of [...subs]) f(state); },
    update(fn) { this.set(fn(state)); },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    subs,
  };
}
