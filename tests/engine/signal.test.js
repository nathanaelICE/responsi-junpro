import test from 'node:test';
import assert from 'node:assert/strict';
import { C, add, mul, div, abs, arg } from '../../app/engine/complex.js';
import {
  dcSignal, waveSignal, evalSignal, sampleSignal, mapH, scaleSignal, fromSamples, signalStats,
} from '../../app/engine/signal.js';

const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);

test('complex basics', () => {
  const z = div(mul(C(1, 2), C(3, -1)), C(0, 1));
  const w = mul(z, C(0, 1));
  close(w.re, 5, 1e-12); close(w.im, 5, 1e-12);
  close(abs(C(3, 4)), 5, 0); close(arg(C(0, 1)), Math.PI / 2, 1e-15);
  assert.deepEqual(add(C(1), C(0, 1)), { re: 1, im: 1 });
});

test('sheet signal 1.5 + 2 sin(2000πt)', () => {
  const s = waveSignal({ wave: 'sine', freq: 1000, amp: 4, offset: 1.5, phase: 0 });
  close(evalSignal(s, 0), 1.5, 1e-12);
  close(evalSignal(s, 0.25e-3), 3.5, 1e-9);
  close(evalSignal(s, 0.75e-3), -0.5, 1e-9);
});

test('sine phase 90° is a cosine; phase 180° is inverted', () => {
  const c = waveSignal({ wave: 'sine', freq: 1000, amp: 2, offset: 0, phase: 90 });
  close(evalSignal(c, 0), 1, 1e-12);
  const n = waveSignal({ wave: 'sine', freq: 1000, amp: 2, offset: 0, phase: 180 });
  close(evalSignal(n, 0.25e-3), -1, 1e-9);
});

test('square ±A with 50 % duty; duty shifts the mean', () => {
  const s = waveSignal({ wave: 'square', freq: 1000, amp: 2, offset: 0, phase: 0, duty: 50 });
  close(evalSignal(s, 0.25e-3), 1, 0.05); close(evalSignal(s, 0.75e-3), -1, 0.05);
  const d = waveSignal({ wave: 'square', freq: 1000, amp: 2, offset: 0, phase: 0, duty: 25 });
  close(d.dc, -0.5, 1e-12);
  close(evalSignal(d, 0.125e-3), 1, 0.05); close(evalSignal(d, 0.6e-3), -1, 0.05);
});

test('ramp rises from -A to +A across the period', () => {
  const r = waveSignal({ wave: 'ramp', freq: 1000, amp: 2, offset: 0, phase: 0 });
  close(evalSignal(r, 0.5e-3), 0, 1e-9);
  close(evalSignal(r, 0.25e-3), -0.5, 0.03); close(evalSignal(r, 0.75e-3), 0.5, 0.03);
});

test('dc wave is its offset only', () => {
  const s = waveSignal({ wave: 'dc', freq: 1000, amp: 4, offset: -2, phase: 0 });
  assert.equal(s.f0, 0); assert.equal(s.h.length, 0); close(evalSignal(s, 0.3), -2, 0);
});

test('sampleSignal (recurrence) matches evalSignal', () => {
  const s = waveSignal({ wave: 'square', freq: 1234, amp: 3, offset: 0.2, phase: 37, duty: 30 });
  const v = sampleSignal(s, -1.7e-3, 3.3e-6, 1000);
  for (const i of [0, 1, 499, 999]) close(v[i], evalSignal(s, -1.7e-3 + i * 3.3e-6), 1e-9, `i=${i}`);
});

test('mapH: first-order low-pass at fc halves the power, keeps DC', () => {
  const fc = 1000, s = waveSignal({ wave: 'sine', freq: fc, amp: 2, offset: 1, phase: 0 });
  const y = mapH(s, f => div(C(1), C(1, f / fc)));
  close(y.dc, 1, 1e-12); close(Math.hypot(y.h[0].re, y.h[0].im), Math.SQRT1_2, 1e-12);
});

test('scaleSignal and dcSignal', () => close(evalSignal(scaleSignal(dcSignal(2), -0.5), 0), -1, 0));

test('fromSamples round-trips a sine', () => {
  const s = waveSignal({ wave: 'sine', freq: 50, amp: 2, offset: 0.3, phase: 30 });
  const v = sampleSignal(s, 0, 1 / 50 / 256, 256);
  const r = fromSamples(v, 50, 8);
  for (const t of [0, 1e-3, 7e-3]) close(evalSignal(r, t), evalSignal(s, t), 1e-9);
});

test('signalStats gives min/max/mean over one period', () => {
  const st = signalStats(waveSignal({ wave: 'sine', freq: 1000, amp: 4, offset: 1.5, phase: 0 }));
  close(st.max, 3.5, 1e-3); close(st.min, -0.5, 1e-3); close(st.mean, 1.5, 1e-9);
  assert.deepEqual(signalStats(dcSignal(0.7)), { min: 0.7, max: 0.7, mean: 0.7 });
});
