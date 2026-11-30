import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAPERS, PAPER_IDS, normalizeExam, latch, isComplete, isUnlocked, itemIds, clearSigned, newKit, check,
} from '../../app/exam/index.js';
import { E, benchA1, benchA2V, benchB1, benchC1, load, half } from './helpers.js';

test('papers are the sheet\'s A1–A4, B1, B2/B3, C1, C2–C4 in order', () => {
  // the RLC practice paper sits right after A4 (its own track: see rlc.test.js for the gating)
  assert.deepEqual(PAPER_IDS, ['A1', 'A2', 'A3', 'A4', 'RLC', 'B1', 'B2', 'C1', 'C2']);
  assert.deepEqual(PAPERS.map(p => p.title ?? p.id), ['A1', 'A2', 'A3', 'A4', 'RLC', 'B1', 'B2/B3', 'C1', 'C2–C4']);
});

test('normalizeExam fills defaults from {} and drops junk', () => {
  assert.deepEqual(normalizeExam({}), { paper: 'A1', answers: {}, signed: {}, unlockAll: false, kinds: {} });
  assert.deepEqual(normalizeExam(undefined), normalizeExam({}));
  const n = normalizeExam({ paper: 'B2/B3', answers: { wc1: '1', bad: 3 }, signed: { A1: { a: true, b: 1 }, Z9: { a: true } }, unlockAll: 'yes' });
  assert.deepEqual(n, { paper: 'B2', answers: { wc1: '1' }, signed: { A1: { a: true } }, unlockAll: false, kinds: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(n)), n);
});

test('item ids of each paper do not depend on the bench (gating relies on it)', () => {
  const benches = [E.defaultBench(half), benchA1(), benchA2V(), benchB1(), benchC1(), load(benchC1(), 10e-3, 25)];
  for (const p of PAPER_IDS) {
    for (const b of benches) assert.deepEqual(check(p, b, {}).map(x => x.id), itemIds(p), p);
  }
});

test('latch keeps paraf once earned and returns the same object when nothing is new', () => {
  let ex = normalizeExam({});
  const items = check('A1', benchA1(), {});
  ex = latch(ex, 'A1', items);
  assert.ok(isComplete(ex, 'A1'));
  assert.equal(latch(ex, 'A1', items), ex);
  // the bench changes back: paraf stays
  assert.equal(latch(ex, 'A1', check('A1', E.defaultBench(half), {})), ex);
  assert.ok(!isComplete(clearSigned(ex, 'A1'), 'A1'));
});

test('papers unlock in order; "buka semua" opens everything', () => {
  let ex = normalizeExam({});
  assert.ok(isUnlocked(ex, 'A1'));
  assert.ok(!isUnlocked(ex, 'A2'));
  ex = latch(ex, 'A1', check('A1', benchA1(), {}));
  assert.ok(isUnlocked(ex, 'A2'));
  assert.ok(!isUnlocked(ex, 'A3'));
  assert.ok(isUnlocked({ ...ex, unlockAll: true }, 'C2'));
});

test('new kit redraws the hidden part values through the engine and clears B/C paraf only', () => {
  const ex = normalizeExam({ signed: { A1: { a: true }, B1: { a: true }, C1: { e: true } } });
  let r = 0;
  const rnd = () => ((r = (r * 7 + 3) % 11) / 11);
  const s0 = { bench: benchB1(), exam: ex };
  const s1 = newKit(s0, rnd);
  assert.notDeepEqual(s1.bench.circuit.parts, s0.bench.circuit.parts);
  for (const k of Object.keys(s0.bench.circuit.parts)) assert.equal(s1.bench.circuit.parts[k].nom, s0.bench.circuit.parts[k].nom);
  assert.deepEqual(s1.exam.signed, { A1: { a: true } });
  assert.deepEqual(newKit({ bench: benchB1(), exam: {} }, rnd).exam.paper, 'A1');
});

// ---- final review I3: the drawer records which definition each K item matched
test('recordKinds stores { text, kind } for ticked K items, and normalizeExam keeps valid records', async () => {
  const { recordKinds, checkAnswers } = await import('../../app/exam/index.js');
  let ex = normalizeExam({ answers: { K1: '9884' } });
  const items = [{ id: 'b', ok: true, kKey: 'K1', kind: 'product' }, { id: 'a', ok: true }];
  ex = recordKinds(ex, items);
  assert.deepEqual(ex.kinds, { K1: { text: '9884', kind: 'product' } });
  assert.equal(recordKinds(ex, items), ex);
  assert.deepEqual(checkAnswers(ex)._kinds, ex.kinds);
  assert.deepEqual(normalizeExam({ kinds: { K1: { text: '1', kind: 'gain' }, K9: { text: '1', kind: 'gain' }, K2: { text: 1, kind: 'gain' } } }).kinds, { K1: { text: '1', kind: 'gain' } });
});
