import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultAfg, afgEmf, afgSet, afgToggleOutput, afgPreset, afgRedrawPhase, afgLimits,
} from '../../app/engine/afg.js';
import { evalSignal } from '../../app/engine/signal.js';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length]; };
const half = () => 0.5;

test('factory defaults per the manual: sine 1 kHz 100 mVpp 0 V 0° HighZ, output off', () => {
  const a = defaultAfg(half);
  assert.equal(a.sel, 0); assert.equal(a.phaseSync, 'independent');
  for (const ch of a.ch) {
    assert.deepEqual(ch, { on: false, wave: 'sine', freq: 1000, amp: 0.1, offset: 0, phase: 0, duty: 50, load: 'highz' });
  }
});

test('output off → EMF is 0 V', () => {
  const e = afgEmf(defaultAfg(half), 0);
  assert.equal(e.f0, 0); assert.equal(e.dc, 0);
});

test('HighZ: open-circuit EMF equals the displayed settings (sheet A1)', () => {
  let b = { afg: defaultAfg(half) };
  b = afgSet(b, 0, 'amp', 4); b = afgSet(b, 0, 'offset', 1.5); b = afgToggleOutput(b, 0, half);
  const e = afgEmf(b.afg, 0);
  close(evalSignal(e, 0.25e-3), 3.5, 1e-9); close(evalSignal(e, 0.75e-3), -0.5, 1e-9);
});

test('Load 50 Ω: open-circuit EMF is twice the displayed amplitude and offset', () => {
  let b = { afg: defaultAfg(half) };
  b = afgSet(b, 0, 'amp', 2); b = afgSet(b, 0, 'offset', 0.5); b = afgSet(b, 0, 'load', 50);
  b = afgSet(b, 0, 'on', true, half);
  const e = afgEmf(b.afg, 0);
  close(e.dc, 1, 1e-12); close(evalSignal(e, 0.25e-3), 3, 1e-9);
});

test('Phase Sync = sync: CH2 − CH1 phase is exactly the setting difference', () => {
  let b = { afg: { ...defaultAfg(half), phaseSync: 'sync' } };
  b = afgSet(b, 1, 'phase', 90); b = afgSet(b, 0, 'on', true, half); b = afgSet(b, 1, 'on', true, half);
  close(evalSignal(afgEmf(b.afg, 1), 0), 0.05, 1e-12); // 0.05·sin(90°)
});

test('independent: hidden CH2 offset, redrawn on output toggle and frequency change only', () => {
  let b = { afg: defaultAfg(() => 0.25) };
  close(b.afg.hiddenPhase, 90, 1e-12);
  b = afgSet(b, 1, 'on', true, () => 0.5); close(b.afg.hiddenPhase, 180, 1e-12);
  b = afgSet(b, 1, 'amp', 2, () => 0.1); close(b.afg.hiddenPhase, 180, 1e-12);
  b = afgSet(b, 0, 'freq', 2000, () => 0.75); close(b.afg.hiddenPhase, 270, 1e-12);
  b = afgSet(b, 0, 'freq', 2000, () => 0.1); close(b.afg.hiddenPhase, 270, 1e-12); // unchanged value
  b = afgToggleOutput(b, 0, () => 0); close(b.afg.hiddenPhase, 0, 1e-12);
  b = afgRedrawPhase(b, () => 0.5); close(b.afg.hiddenPhase, 180, 1e-12);
  // CH2 sine at phase 0 is shifted by the hidden 180°; CH1 is not
  b = afgSet(b, 1, 'amp', 2);
  close(evalSignal(afgEmf(b.afg, 1), 0.25e-3), -1, 1e-9);
});

test('limits clamp like the instrument: 10 Vpp at 50 Ω, 20 Vpp HighZ, |offset|+Vpp/2 ≤ 5/10 V', () => {
  let b = { afg: defaultAfg(half) };
  assert.deepEqual(afgLimits(b.afg.ch[0]), { ampMin: 0.001, ampMax: 20, peakMax: 10, freqMin: 1e-6, freqMax: 30e6 });
  b = afgSet(b, 0, 'amp', 30); assert.equal(b.afg.ch[0].amp, 20);
  b = afgSet(b, 0, 'offset', 3); assert.equal(b.afg.ch[0].offset, 0); // 0 + 10 already at the limit
  b = afgSet(b, 0, 'amp', 4); b = afgSet(b, 0, 'offset', 9); assert.equal(b.afg.ch[0].offset, 8);
  b = afgSet(b, 0, 'load', 50); assert.equal(b.afg.ch[0].amp, 4); assert.equal(b.afg.ch[0].offset, 3);
  b = afgSet(b, 0, 'wave', 'ramp'); b = afgSet(b, 0, 'freq', 1e6); assert.equal(b.afg.ch[0].freq, 400e3);
  b = afgSet(b, 0, 'duty', 0); assert.equal(b.afg.ch[0].duty, 0.01);
  b = afgSet(b, 0, 'wave', 'dc'); b = afgSet(b, 0, 'offset', -7); assert.equal(b.afg.ch[0].offset, -5);
  assert.throws(() => afgSet(b, 0, 'wave', 'noise'), RangeError);
  assert.throws(() => afgSet(b, 0, 'bogus', 1), RangeError);
});

test('Preset restores factory channels and keeps nothing else', () => {
  let b = { afg: defaultAfg(half), other: 1 };
  b = afgSet(b, 0, 'freq', 5000); b = { ...b, afg: { ...b.afg, phaseSync: 'sync', sel: 1 } };
  const p = afgPreset(b, half);
  assert.deepEqual(p.afg, defaultAfg(half)); assert.equal(p.other, 1);
});

test('reducers do not mutate their input', () => {
  const b = { afg: defaultAfg(half) }, snap = JSON.stringify(b);
  afgSet(b, 0, 'freq', 10); afgToggleOutput(b, 1, half); afgPreset(b, half);
  assert.equal(JSON.stringify(b), snap);
});
