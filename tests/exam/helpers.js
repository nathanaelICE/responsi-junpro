// Bench builders for the checklist tests, using the engine's own reducers (not a *.test.js file).
import assert from 'node:assert/strict';
import * as E from '../../app/engine/index.js';
import { check } from '../../app/exam/index.js';

export const half = () => 0.5;       // tolerance draws give actual = nominal; hidden phase 180°
export const act = (b, f) => E.settle(f(b));

/** Apply reducer steps in order, settling after each like the UI does. */
export const run = (b, ...steps) => steps.reduce((x, f) => E.settle(f(x)), b);

export function afg(b, ch, params) {
  for (const [k, v] of Object.entries(params)) b = E.afgSet(b, ch, k, v, half);
  return b;
}

/** Step V/div of a channel until it equals `v` (displayed). */
export function vdivTo(b, ch, v) {
  for (let i = 0; i < 40 && Math.abs(b.scope.ch[ch].vdiv / v - 1) > 1e-9; i++) b = E.stepVdiv(b, ch, b.scope.ch[ch].vdiv < v ? 1 : -1);
  assert.ok(Math.abs(b.scope.ch[ch].vdiv / v - 1) < 1e-9, `vdiv ${b.scope.ch[ch].vdiv} != ${v}`);
  return b;
}
export function tdivTo(b, t) {
  for (let i = 0; i < 60 && Math.abs(b.scope.tdiv / t - 1) > 1e-9; i++) b = E.stepTdiv(b, b.scope.tdiv < t ? 1 : -1);
  return b;
}
export const patchCh = (b, i, patch) => ({ ...b, scope: { ...b.scope, ch: b.scope.ch.map((c, j) => (j === i ? { ...c, ...patch } : c)) } });
export const probe = (b, i, p) => ({ ...b, probes: b.probes.map((q, j) => (j === i ? { ...q, ...p } : q)) });
export const patchCircuit = (b, patch) => ({ ...b, circuit: { ...b.circuit, ...patch } });
export const coupling = (b, ch, want) => {
  for (let i = 0; i < 3 && b.scope.ch[ch].coupling !== want; i++) b = E.cycleCoupling(b, ch);
  return b;
};
export const hUnit = (b, want) => {
  for (let i = 0; i < 4 && b.scope.cursor.hUnit !== want; i++) b = E.cycleHUnit(b);
  return b;
};
/** Cursor key presses until the mode is `want`. */
export const cursorMode = (b, want) => {
  for (let i = 0; i < 3 && b.scope.cursor.mode !== want; i++) b = E.pressCursorKey(b);
  return b;
};
/** Select cursor `which` ('1' | '2' | 'both') with the soft key. */
export const cursorSel = (b, which) => {
  for (let i = 0; i < 3 && b.scope.cursor.sel !== which; i++) b = E.cursorSelectNext(b);
  return b;
};
/** Move cursor `which` to position `pos` (divisions) with the VARIABLE knob. */
export const cursorTo = (b, which, pos) => {
  b = cursorSel(b, which);
  const key = b.scope.cursor.mode === 'h' ? 'h' : 'v';
  return E.cursorMove(b, pos - b.scope.cursor[key][Number(which) - 1]);
};

/** A1: CH1 = 1.5 + 2 sin(2000πt), output on (key press), HighZ. */
export function benchA1() {
  let b = E.defaultBench(half);
  b = afg(b, 0, { amp: 4, offset: 1.5 });
  return E.afgToggleOutput(b, 0, half);
}

/** A2 set-up: CH1 probe on the AFG, DC, 2 V/div, 200 µs/div (Trig'd at level 0). */
export function benchA2() {
  let b = benchA1();
  b = vdivTo(b, 0, 2);
  b = tdivTo(b, 200e-6);
  return E.settle(b);
}
/** A2 with V cursors on 3.5 V and −0.5 V (y = 1.75 and −0.25 div at 2 V/div). */
export function benchA2V() {
  let b = cursorMode(benchA2(), 'v');
  b = cursorTo(b, '1', 1.75);
  return cursorTo(b, '2', -0.25);
}
/** A2 with H cursors one period (5 div at 200 µs/div) apart. */
export function benchA2H() {
  let b = cursorMode(benchA2(), 'h');
  return cursorTo(b, '2', 8); // [3, 8]
}

/** A4: CH2 = 1.5 + 2cos(2000πt + π/2) = sine at 180°, Phase Sync, both channels on, ° calibrated, Δ = 180°. */
export function benchA4({ sync = true, ch2Phase = 180 } = {}) {
  let b = benchA2();
  b = afg(b, 1, { amp: 4, offset: 1.5, phase: ch2Phase });
  b = E.afgToggleOutput(b, 1, half);
  if (sync) b = { ...b, afg: { ...b.afg, phaseSync: 'sync' } };
  b = patchCh(b, 1, { on: true });
  b = vdivTo(b, 1, 2);
  b = cursorMode(b, 'h');
  b = hUnit(b, 'deg');
  b = cursorTo(b, '2', 8);      // one period: 3 → 8 div
  b = E.cursorSetAs100(b);
  b = cursorTo(b, '2', 5.5);    // half a period → 180°
  return E.settle(b);
}

/** B/C input: CH1 = 1 + 0.8 sin(2πft), output on. */
export function benchInput(f = 1000) {
  let b = E.defaultBench(half);
  b = afg(b, 0, { amp: 1.6, offset: 1, freq: f });
  b = E.afgToggleOutput(b, 0, half);
  b = probe(b, 0, { node: 'vin' });
  b = probe(b, 1, { node: 'vout' });
  return patchCh(b, 1, { on: true });
}

export function withParts(b, type, parts) {
  b = patchCircuit(b, { type });
  for (const [k, v] of Object.entries(parts)) b = E.setPart(b, k, v, half);
  return b;
}

/** B1: passive RC LPF 10 kΩ / 10 nF. */
export const benchB1 = () => withParts(benchInput(), 'rc_lpf', { R1: 10000, C: 10e-9 });
/** C1: R1 = R2 = 10 kΩ divider + follower, 10 nF, ±5 V. */
export const benchC1 = () => withParts(benchInput(), 'active_divider', { R1: 10000, R2: 10000, C: 10e-9 });

export const load = (b, L, r) => patchCircuit(b, { load: { on: true, L, r } });

/** Comma-decimal text of a number (the user types Indonesian style). */
export const id = x => String(+x.toPrecision(4)).replace('.', ',');

export const byId = (items, id) => {
  const it = items.find(x => x.id === id);
  assert.ok(it, `no item ${id} in ${items.map(x => x.id)}`);
  return it;
};
export const allOk = items => {
  const bad = items.filter(x => !x.ok);
  assert.deepEqual(bad.map(x => `${x.id}: ${x.reason}`), []);
};
export const failsWith = (items, id, re) => {
  const it = byId(items, id);
  assert.equal(it.ok, false, `${id} should fail`);
  assert.match(it.reason, re);
};
export { check, E };
