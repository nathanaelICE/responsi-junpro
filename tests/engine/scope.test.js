import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultScope, scopeDefault, cycleCoupling, stepVdiv, stepTdiv, setAtten, stepAtten,
  VDIV_STEPS, TDIV_STEPS, ATTEN_STEPS, stepIndex, channelSignal,
} from '../../app/engine/scope.js';
import { defaultBench, nodeSignals } from '../../app/engine/bench.js';
import { close, half, sheetA1, scopeCh, scopeSet, probes } from './helpers.js';

const b0 = () => defaultBench(half);

test('factory scope state per the manual default table', () => {
  const s = defaultScope();
  assert.deepEqual(s.ch[0], { on: true, coupling: 'dc', vdiv: 0.1, pos: 0, atten: 1, invert: false });
  assert.equal(s.ch[1].on, false);
  assert.equal(s.tdiv, 10e-6); assert.equal(s.hpos, 0);
  assert.deepEqual(s.trig, { src: 0, slope: 'rise', level: 0, mode: 'auto', coupling: 'dc' });
  assert.deepEqual(s.acq, { state: 'run', frozen: null });
  assert.equal(s.cursor.mode, 'off'); assert.deepEqual(s.measure, []);
  const changed = scopeCh(scopeSet(b0(), { tdiv: 1e-3 }), 1, { on: true });
  assert.deepEqual(scopeDefault(changed).scope, defaultScope());
  assert.deepEqual(scopeDefault(changed).afg, changed.afg);
});

test('1-2-5 step tables cover the manual ranges', () => {
  assert.equal(VDIV_STEPS[0], 1e-3); assert.equal(VDIV_STEPS.at(-1), 10); assert.equal(VDIV_STEPS.length, 13);
  assert.equal(TDIV_STEPS[0], 5e-9); assert.equal(TDIV_STEPS.at(-1), 100);
  assert.ok(TDIV_STEPS.includes(0.5e-3) && TDIV_STEPS.includes(1e-3) && TDIV_STEPS.includes(10e-6));
  assert.equal(ATTEN_STEPS[0], 1e-3); assert.equal(ATTEN_STEPS.at(-1), 1e3); assert.ok(ATTEN_STEPS.includes(10));
  assert.equal(stepIndex(VDIV_STEPS, 0.19), VDIV_STEPS.indexOf(0.2));
});

test('Coupling key cycles DC → AC → GND → DC', () => {
  let b = b0();
  const seen = [];
  for (let i = 0; i < 4; i++) { b = cycleCoupling(b, 0); seen.push(b.scope.ch[0].coupling); }
  assert.deepEqual(seen, ['ac', 'gnd', 'dc', 'ac']);
});

test('VOLTS/DIV steps 1-2-5 and stops at the range ends', () => {
  let b = scopeCh(b0(), 0, { vdiv: 1 });
  b = stepVdiv(b, 0, +1); assert.equal(b.scope.ch[0].vdiv, 2);
  b = stepVdiv(b, 0, +1); assert.equal(b.scope.ch[0].vdiv, 5);
  b = stepVdiv(b, 0, +1); b = stepVdiv(b, 0, +1); assert.equal(b.scope.ch[0].vdiv, 10);
  b = stepVdiv(scopeCh(b0(), 0, { vdiv: 0.002 }), 0, -1); assert.equal(b.scope.ch[0].vdiv, 0.001);
  b = stepVdiv(b, 0, -1); assert.equal(b.scope.ch[0].vdiv, 0.001);
});

test('time/div steps 1-2-5', () => {
  let b = scopeSet(b0(), { tdiv: 0.5e-3 });
  b = stepTdiv(b, +1); assert.equal(b.scope.tdiv, 1e-3);
  b = stepTdiv(b, -1); b = stepTdiv(b, -1); assert.equal(b.scope.tdiv, 0.2e-3);
});

test('attenuation: 1-2-5 steps, Set to 10X; V/div range and trigger level follow', () => {
  let b = scopeSet(scopeCh(b0(), 0, { vdiv: 2 }), { trig: { ...defaultScope().trig, level: 1.5 } });
  b = stepAtten(b, 0, +1); assert.equal(b.scope.ch[0].atten, 2); assert.equal(b.scope.ch[0].vdiv, 4);
  b = setAtten(b, 0, 10); assert.equal(b.scope.ch[0].atten, 10); assert.equal(b.scope.ch[0].vdiv, 20);
  close(b.scope.trig.level, 15, 1e-12);
  b = stepVdiv(b, 0, +1); assert.equal(b.scope.ch[0].vdiv, 50);
  b = stepVdiv(scopeCh(b, 0, { vdiv: 100 }), 0, +1); assert.equal(b.scope.ch[0].vdiv, 100); // 10 V × 10
});

test('channelSignal: ÷ probe switch × attenuation, invert, AC drops the mean, GND is 0 V', () => {
  const b = sheetA1(), { nodes } = nodeSignals(b);
  close(channelSignal(b, 0, nodes).dc, 1.5, 1e-3);
  close(channelSignal(probes(b, { node: 'afg1', sw: 10 }, b.probes[1]), 0, nodes).dc, 0.15, 1e-4);
  close(channelSignal(setAtten(probes(b, { node: 'afg1', sw: 10 }, b.probes[1]), 0, 10), 0, nodes).dc, 1.5, 1e-3);
  close(channelSignal(scopeCh(b, 0, { invert: true }), 0, nodes).dc, -1.5, 1e-3);
  assert.equal(channelSignal(scopeCh(b, 0, { coupling: 'ac' }), 0, nodes).dc, 0);
  const g = channelSignal(scopeCh(b, 0, { coupling: 'gnd' }), 0, nodes);
  assert.equal(g.dc, 0); assert.equal(g.h.length, 0);
});

test('reducers are pure', () => {
  const b = sheetA1(), snap = JSON.stringify(b);
  cycleCoupling(b, 0); stepVdiv(b, 0, 1); stepTdiv(b, 1); setAtten(b, 0, 10); scopeDefault(b);
  assert.equal(JSON.stringify(b), snap);
});
