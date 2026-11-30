import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KIT_R, KIT_C, CIRCUIT_TYPES, defaultCircuit, setPart, redrawKit, circuitAt, probeAdmittance,
} from '../../app/engine/circuit.js';
import { LM741, outputWindow, limitOutput } from '../../app/engine/opamp.js';
import { abs, arg } from '../../app/engine/complex.js';
import { waveSignal, dcSignal, signalStats, evalSignal } from '../../app/engine/signal.js';

const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
const half = () => 0.5;
const noProbes = [{ node: 'gnd', sw: 1 }, { node: 'gnd', sw: 1 }];
const circ = (type, parts, extra = {}) => {
  let b = { circuit: { ...defaultCircuit(half), type, ...extra } };
  for (const [k, v] of Object.entries(parts)) b = setPart(b, k, v, half);
  return b.circuit;
};
const H = (c, f, probes = noProbes) => circuitAt(c, probes, f).H;

test('kit: E12 resistors 100 Ω…1 MΩ and the six capacitors', () => {
  assert.equal(KIT_R.length, 49); assert.equal(KIT_R[0], 100); assert.equal(KIT_R.at(-1), 1e6);
  assert.ok(KIT_R.includes(4700) && KIT_R.includes(82000) && KIT_R.includes(10000));
  assert.deepEqual(KIT_C, [1.2e-9, 10e-9, 16e-9, 100e-9, 1e-6, 10e-6]);
  assert.deepEqual(Object.keys(CIRCUIT_TYPES),
    ['none', 'rc_lpf', 'rc_hpf', 'active_buffer', 'active_divider', 'active_noninv', 'active_inv',
      'rlc_bpf', 'rlc_lpf', 'rlc_hpf', 'rlc_bsf']);
});

test('setPart draws a hidden actual value within tolerance; rejects values not in the kit', () => {
  let b = { circuit: defaultCircuit(half) };
  b = setPart(b, 'R1', 4700, () => 0); close(b.circuit.parts.R1.act, 4700 * 0.95, 1e-9);
  b = setPart(b, 'C', 1e-6, () => 1); close(b.circuit.parts.C.act, 1e-6 * 1.1, 1e-18);
  assert.equal(b.circuit.parts.R1.nom, 4700);
  assert.throws(() => setPart(b, 'R1', 4800, half), RangeError);
  assert.throws(() => setPart(b, 'C', 4700, half), RangeError);
  assert.throws(() => setPart(b, 'Rx', 4700, half), RangeError);
  const r = redrawKit(b, () => 1);
  close(r.circuit.parts.R2.act, r.circuit.parts.R2.nom * 1.05, 1e-6);
  close(r.circuit.parts.C.act, 1.1e-6, 1e-18);
});

test('none: vout = vin', () => close(abs(H(circ('none', {}), 1e4)), 1, 1e-12));

test('rc_lpf ideal 10 kΩ / 1.2 nF: −3 dB at 13.26 kHz, −45°', () => {
  const c = circ('rc_lpf', { R1: 10e3, C: 1.2e-9 }), fc = 1 / (2 * Math.PI * 10e3 * 1.2e-9);
  close(fc, 13263, 1);
  close(abs(H(c, fc)), Math.SQRT1_2, 1e-9); close(arg(H(c, fc)), -Math.PI / 4, 1e-9);
  close(abs(H(c, 0)), 1, 1e-12);
});

test('probe on vout loads the passive filter (x1 more than x10)', () => {
  const c = circ('rc_lpf', { R1: 10e3, C: 1.2e-9 }), fc = 1 / (2 * Math.PI * 10e3 * 1.2e-9);
  const x1 = abs(H(c, fc, [{ node: 'vout', sw: 1 }, { node: 'gnd', sw: 1 }]));
  const x10 = abs(H(c, fc, [{ node: 'vout', sw: 10 }, { node: 'gnd', sw: 1 }]));
  assert.ok(x1 < x10 && x10 < Math.SQRT1_2, `${x1} ${x10}`);
  close(abs(H(c, 0, [{ node: 'vout', sw: 1 }, { node: 'gnd', sw: 1 }])), 1e6 / (1e6 + 10e3), 1e-9);
  const y = probeAdmittance(10, 1e3); close(y.re, 1e-7, 1e-20); close(y.im, 2 * Math.PI * 1e3 * 12e-12, 1e-20);
});

test('rc_hpf: blocks DC, passes high frequencies', () => {
  const c = circ('rc_hpf', { R1: 10e3, C: 10e-9 });
  assert.equal(abs(H(c, 0)), 0); close(abs(H(c, 1e6)), 1, 1e-3);
  close(abs(H(c, 1 / (2 * Math.PI * 1e-4))), Math.SQRT1_2, 1e-9);
  assert.equal(abs(circuitAt(c, noProbes, 0).Yin), 0);
});

test('active_divider R1 = R2: gain 0.5 and twice the passive cutoff', () => {
  const c = circ('active_divider', { R1: 10e3, R2: 10e3, C: 10e-9 });
  const fcPassive = 1 / (2 * Math.PI * 10e3 * 10e-9);
  close(abs(H(c, 0)), 0.5, 1e-4);
  close(abs(H(c, 2 * fcPassive)), 0.5 * Math.SQRT1_2, 2e-3);
  assert.equal(circuitAt(c, noProbes, 0).active, true);
});

test('active_buffer, active_noninv and active_inv low-frequency gains', () => {
  close(abs(H(circ('active_buffer', { R1: 10e3, C: 10e-9 }), 0)), 1, 1e-4);
  close(abs(H(circ('active_noninv', { R1: 10e3, C: 10e-9, Rf: 10e3, Rg: 4700 }), 0)), 1 + 10e3 / 4700, 1e-3);
  const inv = H(circ('active_inv', { R1: 10e3, Rf: 4700, C: 10e-9 }), 0);
  close(inv.re, -0.47, 1e-4); close(inv.im, 0, 1e-9);
  const fc = 1 / (2 * Math.PI * 4700 * 10e-9);
  close(abs(H(circ('active_inv', { R1: 10e3, Rf: 4700, C: 10e-9 }), fc)), 0.47 * Math.SQRT1_2, 2e-3);
});

test('GBW 1 MHz: a follower is −3 dB near 1 MHz; probes do not load op-amp outputs', () => {
  const c = circ('active_buffer', { R1: 100, C: 1.2e-9 }); // RC corner 1.3 MHz, keep it out of the way
  const g = abs(H(c, 1e6)) / abs(H(circ('rc_lpf', { R1: 100, C: 1.2e-9 }), 1e6));
  close(g, Math.SQRT1_2, 0.01);
  const a = circ('active_divider', { R1: 10e3, R2: 10e3, C: 10e-9 });
  close(abs(H(a, 100, [{ node: 'vout', sw: 1 }, { node: 'gnd', sw: 1 }])), abs(H(a, 100)), 1e-12);
});

test('inductor load across the passive LPF collapses the low-frequency gain to r/(R1+r)', () => {
  const c = circ('rc_lpf', { R1: 10e3, C: 10e-9 }, { load: { on: true, L: 10e-3, r: 25 } });
  close(abs(H(c, 0)), 25 / 10025, 1e-9);
});

test('input admittance includes probes on vin; 50 Ω drop is tiny', () => {
  const c = circ('rc_lpf', { R1: 10e3, C: 10e-9 });
  close(circuitAt(c, noProbes, 0).Yin.re, 0, 1e-15);
  close(circuitAt(c, [{ node: 'vin', sw: 1 }, { node: 'afg1', sw: 1 }], 0).Yin.re, 2e-6, 1e-15);
});

test('LM741 output window: 1.5 V from each rail, collapses to the midpoint when rails are too close', () => {
  assert.deepEqual(outputWindow({ vpos: 5, vneg: -5 }), { lo: -3.5, hi: 3.5 });
  assert.deepEqual(outputWindow({ vpos: 5, vneg: 0 }), { lo: 1.5, hi: 3.5 });
  assert.deepEqual(outputWindow({ vpos: 1, vneg: -1 }), { lo: 0, hi: 0 });
  assert.equal(LM741.gbw, 1e6); assert.equal(LM741.iLim, 0.025);
});

test('limitOutput: ±2 V rails clip 1 + 0.8 sin to the ±0.5 V window', () => {
  const s = waveSignal({ wave: 'sine', freq: 1000, amp: 1.6, offset: 1, phase: 0 });
  const r = limitOutput(s, null, { vpos: 2, vneg: -2 });
  assert.equal(r.clipped, true); assert.equal(r.currentLimited, false);
  const st = signalStats(r.sig);
  close(st.max, 0.5, 0.02); assert.ok(st.min >= 0.19, `min ${st.min}`);
  const ok = limitOutput(s, null, { vpos: 5, vneg: -5 });
  assert.equal(ok.clipped, false); assert.equal(ok.sig, s);
});

test('limitOutput: 25 mA current limit into an inductor load (r = 25 Ω)', () => {
  const YL = f => { const d = 25 * 25 + (2 * Math.PI * f * 10e-3) ** 2; return { re: 25 / d, im: -(2 * Math.PI * f * 10e-3) / d }; };
  const dc = limitOutput(dcSignal(1), YL, { vpos: 5, vneg: -5 });
  assert.equal(dc.currentLimited, true); close(dc.sig.dc, 0.625, 1e-9);
  const s = waveSignal({ wave: 'sine', freq: 100, amp: 1.6, offset: 1, phase: 0 });
  const r = limitOutput(s, YL, { vpos: 5, vneg: -5 });
  assert.equal(r.currentLimited, true);
  // unlimited it would reach 1.8 V; limited it is r·25 mA plus the L·di/dt bump before the limit
  assert.ok(signalStats(r.sig).max < 0.9, `max ${signalStats(r.sig).max}`);
  close(evalSignal(limitOutput(dcSignal(0.5), YL, { vpos: 5, vneg: -5 }).sig, 0), 0.5, 1e-12);
});
