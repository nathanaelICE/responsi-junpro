import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, fakeStore } from './fake-dom.js';
import { mountChecklist, normalizeExam } from '../../app/exam/index.js';
import { E, benchA1, benchB1, half, afg } from './helpers.js';

const doc = installFakeDom();

test('mountChecklist renders A1, adds the stylesheet once, and latches paraf into the store', () => {
  const store = fakeStore({ bench: benchA1(), exam: {} });
  const el = doc.createElement('aside');
  const m = mountChecklist(el, store);
  const links = doc.head.findAll(e => e.tagName === 'LINK');
  assert.equal(links.length, 1);
  assert.match(links[0].href, /\/app\/exam\/checklist\.css$/);
  assert.equal(el.byClass('xl-item').length, 6);
  assert.equal(el.byClass('xl-ok').length, 6);
  assert.deepEqual(normalizeExam(store.get().exam).signed.A1, { a: true, b: true, c: true, d: true, e: true, out: true });
  // A2 unlocked now; the Next button shows
  assert.equal(el.byClass('xl-next')[0].hidden, false);
  // bench breaks: items go red but keep their paraf
  store.update(s => ({ ...s, bench: afg(s.bench, 0, { amp: 2 }) }));
  assert.equal(el.byClass('xl-signed').length, 1);
  mountChecklist(doc.createElement('aside'), fakeStore({ bench: benchA1(), exam: {} })).destroy();
  assert.equal(doc.head.findAll(e => e.tagName === 'LINK').length, 1);
  m.destroy();
  assert.equal(store.subs.size, 0);
});

test('typing an answer goes to the store and the focused input is not replaced on re-render', () => {
  const store = fakeStore({ bench: benchB1(), exam: { paper: 'B1', unlockAll: true } });
  const el = doc.createElement('aside');
  mountChecklist(el, store);
  const inputs = el.findAll(e => e.tagName === 'INPUT' && e.attrs.id?.startsWith('xl-f-'));
  assert.deepEqual(inputs.map(i => i.attrs.id), ['xl-f-wc1', 'xl-f-K1']);
  const wc = inputs[0];
  wc.focus();
  wc.value = '9,9e3';
  wc.dispatch('input');
  assert.equal(store.get().exam.answers.wc1, '9,9e3');
  // a bench change re-renders; the same input element is still mounted and keeps its text
  store.update(s => ({ ...s, bench: E.redrawKit(s.bench, half) }));
  assert.equal(el.findAll(e => e.attrs.id === 'xl-f-wc1')[0], wc);
  assert.equal(wc.value, '9,9e3');
  // an outside change to a non-focused field is shown
  store.update(s => ({ ...s, exam: { ...s.exam, answers: { ...s.exam.answers, K1: '0,99' } } }));
  assert.equal(inputs[1].value, '0,99');
});

test('a locked paper shows the lock note and no inputs are enabled', () => {
  const store = fakeStore({ bench: benchA1(), exam: { paper: 'B1' } });
  const el = doc.createElement('aside');
  mountChecklist(el, store);
  assert.equal(el.byClass('xl-locked').length, 1);
  assert.ok(el.findAll(e => e.tagName === 'INPUT' && e.attrs.id?.startsWith('xl-f-')).every(i => 'disabled' in i.attrs));
});

test('the "New kit" button redraws tolerances through store.update', () => {
  const store = fakeStore({ bench: benchB1(), exam: {} });
  const el = doc.createElement('aside');
  mountChecklist(el, store);
  const before = store.get().bench.circuit.parts;
  const btn = el.findAll(e => e.tagName === 'BUTTON' && e.textContent === 'New kit')[0];
  const orig = Math.random;
  Math.random = () => 0.9;
  try { btn.dispatch('click'); } finally { Math.random = orig; }
  assert.notDeepEqual(store.get().bench.circuit.parts, before);
});

test('each number box shows how it was read, with both readings when ambiguous', () => {
  const store = fakeStore({ bench: benchB1(), exam: { paper: 'B1', unlockAll: true } });
  const el = doc.createElement('aside');
  mountChecklist(el, store);
  const wc = el.findAll(e => e.attrs.id === 'xl-f-wc1')[0];
  wc.value = '10.000';
  wc.dispatch('input');
  assert.equal(el.byClass('xl-read')[0].textContent, 'dibaca: 10000 atau 10');
  wc.value = 'abc';
  wc.dispatch('input');
  assert.equal(el.byClass('xl-read')[0].textContent, 'tidak terbaca sebagai angka');
});

test('the drawer records the K definition when the K item ticks', () => {
  const b = benchB1();
  const t = { w: E.truthCutoff(b).w, g: Math.abs(E.truthGain(b)) };
  const K1 = String(Math.round(t.g * t.w));
  const store = fakeStore({ bench: b, exam: { paper: 'B1', unlockAll: true, answers: { wc1: String(Math.round(t.w)), K1 } } });
  mountChecklist(doc.createElement('aside'), store);
  assert.deepEqual(store.get().exam.kinds, { K1: { text: K1, kind: 'product' } });
});
