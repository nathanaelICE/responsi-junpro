// Shared test helpers (not a test file: the runner only picks up *.test.js).
import assert from 'node:assert/strict';
import { defaultBench } from '../../app/engine/bench.js';
import { afgSet } from '../../app/engine/afg.js';
import { setPart } from '../../app/engine/circuit.js';

export const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
/** rnd() that returns 0.5: tolerance draws give actual = nominal, hidden phase = 180°. */
export const half = () => 0.5;

/** Set several parameters of one AFG channel. */
export function afg(b, i, params) {
  for (const [k, v] of Object.entries(params)) b = afgSet(b, i, k, v, half);
  return b;
}

/** Sheet A1: CH1 = 1.5 + 2 sin(2000πt), output on, HighZ. */
export const sheetA1 = (b = defaultBench(half)) => afg(b, 0, { amp: 4, offset: 1.5, on: true });

/** Sheet B/C input: CH1 = 1 + 0.8 sin(2πft). */
export const sheetB = (f = 1000, b = defaultBench(half)) => afg(b, 0, { amp: 1.6, offset: 1, freq: f, on: true });

export function withCircuit(b, type, parts = {}, extra = {}) {
  b = { ...b, circuit: { ...b.circuit, type, ...extra } };
  for (const [k, v] of Object.entries(parts)) b = setPart(b, k, v, half);
  return b;
}

export const probes = (b, p1, p2) => ({ ...b, probes: [p1, p2] });
export const scopeCh = (b, i, patch) => ({ ...b, scope: { ...b.scope, ch: b.scope.ch.map((c, j) => (j === i ? { ...c, ...patch } : c)) } });
export const scopeSet = (b, patch) => ({ ...b, scope: { ...b.scope, ...patch } });
