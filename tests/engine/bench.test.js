import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultBench, nodeSignals } from '../../app/engine/bench.js';
import { truthGain, truthCutoff, truthPhase, truthTransfer, wrapDeg } from '../../app/engine/truth.js';
import { evalSignal, signalStats } from '../../app/engine/signal.js';
import { close, half, afg, sheetA1, sheetB, withCircuit, probes } from './helpers.js';

const fcRC = (R, C) => 1 / (2 * Math.PI * R * C);

test('defaultBench is plain, serialisable and deterministic under an injected rnd', () => {
  const b = defaultBench(half);
  assert.deepEqual(JSON.parse(JSON.stringify(b)), b);
  assert.deepEqual(defaultBench(half), b);
  assert.deepEqual(b.probes, [{ node: 'afg1', sw: 1 }, { node: 'afg2', sw: 1 }]);
  assert.equal(b.circuit.type, 'none');
  assert.deepEqual(b.circuit.rails, { vpos: 5, vneg: -5 });
});

test('afg1 node carries the sheet signal (1 MΩ probe on a 50 Ω source)', () => {
  const { nodes } = nodeSignals(sheetA1());
  close(evalSignal(nodes.afg1, 0.25e-3), 3.5, 1e-3); close(evalSignal(nodes.afg1, 0.75e-3), -0.5, 1e-3);
  assert.equal(nodes.vin, nodes.afg1); assert.equal(nodes.vout, nodes.vin);
});

test('output off → all nodes 0 V', () => {
  const { nodes } = nodeSignals(withCircuit(defaultBench(half), 'rc_lpf'));
  for (const n of Object.values(nodes)) assert.equal(evalSignal(n, 1e-4), 0);
});

test('DC wave passes an RC low-pass unchanged (no probe on vout)', () => {
  const b = withCircuit(afg(defaultBench(half), 0, { wave: 'dc', offset: 2, on: true }), 'rc_lpf', { R1: 10e3, C: 10e-9 });
  const { nodes } = nodeSignals(b);
  close(nodes.vout.dc, 2, 1e-3); assert.equal(nodes.vout.f0, 0); // 50 Ω into the 1 MΩ probe on vin
});

test('ideal RC 10 kΩ / 1.2 nF: −3 dB near 13.3 kHz; probe loading lowers it (x1 more than x10)', () => {
  const b = withCircuit(sheetB(), 'rc_lpf', { R1: 10e3, C: 1.2e-9 });
  const ideal = truthCutoff(b);
  close(ideal.f, 13263, 5); close(ideal.w, 2 * Math.PI * ideal.f, 1e-6); close(ideal.gain0, 1, 1e-12);
  const x1 = truthCutoff(probes(b, { node: 'vin', sw: 1 }, { node: 'vout', sw: 1 })).f;
  const x10 = truthCutoff(probes(b, { node: 'vin', sw: 1 }, { node: 'vout', sw: 10 })).f;
  assert.ok(x1 < x10 && x10 < ideal.f, `${x1} ${x10} ${ideal.f}`);
  close(x1, fcRC(10e3, 1.2e-9 + 116e-12), 150); // ≈ 12.1 kHz
});

test('tolerances: measured ≠ calculated once actual values are drawn', () => {
  let b = withCircuit(sheetB(), 'rc_lpf', { R1: 10e3, C: 1.2e-9 });
  b = { ...b, circuit: { ...b.circuit, parts: { ...b.circuit.parts, C: { nom: 1.2e-9, act: 1.2e-9 * 1.08 } } } };
  close(truthCutoff(b).f, 13263 / 1.08, 5);
});

test('active_divider R1 = R2: gain 0.5 and double the passive cutoff', () => {
  const pas = truthCutoff(withCircuit(sheetB(), 'rc_lpf', { R1: 10e3, C: 10e-9 })).f;
  const b = withCircuit(sheetB(), 'active_divider', { R1: 10e3, R2: 10e3, C: 10e-9 });
  close(truthGain(b), 0.5, 1e-4);
  close(truthCutoff(b).f / pas, 2, 0.01);
  const { nodes, flags } = nodeSignals(b);
  assert.equal(flags.clipped, false); close(nodes.vout.dc, 0.5 * 20e3 / 20050, 1e-4); // 50 Ω into a 20 kΩ input
});

test('op-amp on ±2 V rails clips 1 + 0.8 sin (window ±0.5 V)', () => {
  const b = withCircuit(sheetB(100), 'active_buffer', { R1: 10e3, C: 10e-9 }, { rails: { vpos: 2, vneg: -2 } });
  const { nodes, flags } = nodeSignals(b);
  assert.equal(flags.clipped, true);
  const st = signalStats(nodes.vout); close(st.max, 0.5, 0.02);
  const ok = nodeSignals({ ...b, circuit: { ...b.circuit, rails: { vpos: 5, vneg: -5 } } });
  assert.equal(ok.flags.clipped, false); close(signalStats(ok.nodes.vout).max, 1.8, 0.01);
});

test('single supply (V− = 0): a follower cannot go below 1.5 V', () => {
  const b = withCircuit(sheetB(100), 'active_buffer', { R1: 10e3, C: 10e-9 }, { rails: { vpos: 5, vneg: 0 } });
  const { nodes, flags } = nodeSignals(b);
  assert.equal(flags.clipped, true); close(signalStats(nodes.vout).min, 1.5, 0.02);
});

test('inductor load across the passive filter collapses the low-frequency gain', () => {
  const b = withCircuit(sheetB(), 'rc_lpf', { R1: 10e3, C: 10e-9 });
  close(truthGain(b), 1, 1e-12);
  const loaded = { ...b, circuit: { ...b.circuit, load: { on: true, L: 10e-3, r: 25 } } };
  close(truthGain(loaded), 25 / 10025, 1e-9);
  close(nodeSignals(loaded).nodes.vout.dc, 25 / 10025, 1e-4);
});

test('inductor load on an active output: current limit kicks in, flag set', () => {
  const b = withCircuit(sheetB(), 'active_buffer', { R1: 10e3, C: 10e-9 }, { load: { on: true, L: 10e-3, r: 25 } });
  const { nodes, flags } = nodeSignals(b);
  assert.equal(flags.currentLimited, true);
  assert.ok(nodes.vout.dc < 0.7, `dc ${nodes.vout.dc}`);
  const light = { ...b, circuit: { ...b.circuit, load: { on: true, L: 10e-3, r: 1000 } } };
  assert.equal(nodeSignals(light).flags.currentLimited, false);
  close(truthGain(light), 1, 1e-3);
});

test('truthPhase: CH2 = 1.5 + 2cos(2000πt + π/2) is 180° from CH1 with Phase Sync', () => {
  let b = afg(sheetA1(), 1, { amp: 4, offset: 1.5, phase: 180, on: true });
  b = { ...b, afg: { ...b.afg, phaseSync: 'sync' } };
  close(Math.abs(truthPhase(b, 'afg1', 'afg2')), 180, 1e-6);
  // independent: the hidden offset (180° under rnd = 0.5) adds on
  const ind = { ...b, afg: { ...b.afg, phaseSync: 'independent', hiddenPhase: 90 } };
  close(truthPhase(ind, 'afg1', 'afg2'), -90, 1e-6);
});

test('truthPhase / truthTransfer: RC low-pass at fc is −45°, at 10·fc about −84°', () => {
  const fc = fcRC(10e3, 10e-9);
  const b = withCircuit(sheetB(fc), 'rc_lpf', { R1: 10e3, C: 10e-9 });
  close(truthPhase(b, 'vin', 'vout'), -45, 0.01);
  const t = truthTransfer(b, 10 * fc);
  close(t.mag, 1 / Math.hypot(1, 10), 1e-6); close(t.phaseDeg, -84.29, 0.01);
  assert.equal(truthPhase(b, 'vin', 'afg2'), null);
});

test('truth helpers: none has no cutoff; active_inv gain is negative; high-pass cutoff', () => {
  assert.equal(truthCutoff(sheetB()), null);
  close(truthGain(withCircuit(sheetB(), 'active_inv', { R1: 10e3, Rf: 4700, C: 10e-9 })), -0.47, 1e-4);
  close(truthCutoff(withCircuit(sheetB(), 'rc_hpf', { R1: 10e3, C: 10e-9 })).f, fcRC(10e3, 10e-9), 2);
  close(wrapDeg(-180), 180, 0); close(wrapDeg(540), 180, 0); close(wrapDeg(-190), 170, 1e-12);
});
