import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../app/engine/index.js';
import { circuitAt } from '../../app/engine/circuit.js';
import { abs, arg } from '../../app/engine/complex.js';
import { fillDefaults } from '../../app/store.js';

const half = () => 0.5; // actual = nominal
const rel = (a, b, tol, msg = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${msg} ${a} vs ${b} (rel tol ${tol})`);
const noProbes = [{ node: 'gnd', sw: 1 }, { node: 'gnd', sw: 1 }];
const TYPES = ['rlc_bpf', 'rlc_lpf', 'rlc_hpf', 'rlc_bsf'];

/** Series RLC bench with nominal = actual parts; r = winding resistance override (0 → floored to 1 mΩ). */
function rlc(type, { R = 1000, L = 10e-3, C = 100e-9, r, probes = noProbes } = {}) {
  let b = E.defaultBench(half);
  b = E.setPart(b, 'R1', R, half);
  b = E.setPart(b, 'L', L, half);
  b = E.setPart(b, 'C', C, half);
  const parts = r === undefined ? b.circuit.parts : { ...b.circuit.parts, L: { ...b.circuit.parts.L, r } };
  return { ...b, circuit: { ...b.circuit, type, parts }, probes };
}
const H = (b, f) => circuitAt(b.circuit, b.probes, f).H;
const f0Of = (L, C) => 1 / (2 * Math.PI * Math.sqrt(L * C));

test('inductor kit: lab module 3.3 mH plus 5.6 µH…100 mH, each with a nominal winding resistance', () => {
  assert.deepEqual(E.KIT_L, [5.6e-6, 100e-6, 1e-3, 3.3e-3, 10e-3, 100e-3]);
  assert.equal(E.KIT_L_DCR.length, E.KIT_L.length);
  assert.ok(E.KIT_L_DCR.every((r, i) => r > 0 && (i === 0 || r > E.KIT_L_DCR[i - 1])));
  assert.equal(E.TOLERANCE.L, 0.1);
  let b = E.setPart(E.defaultBench(half), 'L', 3.3e-3, () => 1);
  assert.deepEqual({ nom: b.circuit.parts.L.nom, r: b.circuit.parts.L.r }, { nom: 3.3e-3, r: E.inductorDcr(3.3e-3) });
  rel(b.circuit.parts.L.act, 3.3e-3 * 1.1, 1e-12);
  assert.throws(() => E.setPart(b, 'L', 4.7e-3, half), RangeError);
  b = E.redrawKit(b, () => 0);
  rel(b.circuit.parts.L.act, 3.3e-3 * 0.9, 1e-12);
  assert.equal(b.circuit.parts.L.r, E.inductorDcr(3.3e-3));
  for (const t of TYPES) assert.deepEqual(E.CIRCUIT_TYPES[t], ['R1', 'L', 'C']);
  assert.ok(TYPES.every(E.isRlc) && !E.isRlc('rc_lpf') && !TYPES.some(E.isActive));
});

test('ideal parts: f0 = 1/(2π√LC) for every output choice', () => {
  const f0 = f0Of(10e-3, 100e-9);
  for (const t of TYPES) {
    const tr = E.truthResonance(rlc(t, { r: 0 }));
    rel(tr.f0, f0, 1e-6, t);
    rel(tr.w0, 2 * Math.PI * f0, 1e-6, t);
  }
  assert.deepEqual(TYPES.map(t => E.truthResonance(rlc(t)).kind), ['bandpass', 'lowpass', 'highpass', 'bandstop']);
});

test('band-pass (across R): BW = R_total/(2πL), Q = f0/BW, |H| = peak/√2 at fL and fH, phase 0 at f0', () => {
  for (const [R, L, C] of [[1000, 10e-3, 100e-9], [100, 100e-3, 10e-9], [1000, 3.3e-3, 100e-9]]) {
    const b = rlc('rlc_bpf', { R, L, C, r: 0 });
    const tr = E.truthResonance(b);
    rel(tr.bw, (R + 1e-3) / (2 * Math.PI * L), 1e-6, 'bw');
    rel(tr.Q, Math.sqrt(L / C) / (R + 1e-3), 1e-6, 'Q');
    rel(tr.fL * tr.fH, tr.f0 ** 2, 1e-6, 'fL·fH = f0²');
    rel(tr.peakGain, 1, 1e-5, 'peak');
    rel(abs(H(b, tr.fL)), tr.peakGain / Math.SQRT2, 1e-6, '|H(fL)|');
    rel(abs(H(b, tr.fH)), tr.peakGain / Math.SQRT2, 1e-6, '|H(fH)|');
    assert.ok(Math.abs(tr.phaseAtF0) < 1e-3, `${tr.phaseAtF0}`);
    assert.ok(Math.abs(E.truthTransfer(b, tr.fL).phaseDeg - 45) < 1e-3 && Math.abs(E.truthTransfer(b, tr.fH).phaseDeg + 45) < 1e-3);
  }
});

test('winding resistance is in series with R: peak R/(R + r), BW (R + r)/(2πL)', () => {
  const b = rlc('rlc_bpf', { R: 100, L: 10e-3, C: 100e-9 }); // 10 mH → r = 25 Ω
  const r = b.circuit.parts.L.r, tr = E.truthResonance(b);
  assert.equal(r, 25);
  rel(tr.peakGain, 100 / 125, 1e-6);
  rel(tr.bw, 125 / (2 * Math.PI * 10e-3), 1e-6);
});

test('the AFG 50 Ω is outside vout/vin but inside vout/EMF (ref: "emf")', () => {
  const b = rlc('rlc_bpf', { R: 100, L: 10e-3, C: 100e-9 });
  const a = E.truthResonance(b), e = E.truthResonance(b, { ref: 'emf' });
  rel(e.f0, a.f0, 1e-6);
  rel(e.bw, (100 + 25 + E.AFG_ROUT) / (2 * Math.PI * 10e-3), 1e-6);
  rel(e.peakGain, 100 / 175, 1e-6);
});

test('low-pass (across C), high Q: V_C at f0 ≈ Q·Vin, peak slightly below f0', () => {
  const b = rlc('rlc_lpf', { R: 100, L: 100e-3, C: 10e-9, r: 0 });
  const Q = Math.sqrt(100e-3 / 10e-9) / 100, f0 = f0Of(100e-3, 10e-9);
  const tr = E.truthResonance(b);
  rel(tr.gainAtF0, Q, 1e-5);
  rel(tr.Q, Q, 1e-5);
  rel(tr.peakGain, Q / Math.sqrt(1 - 1 / (4 * Q * Q)), 1e-5);
  rel(tr.fPeak, f0 * Math.sqrt(1 - 1 / (2 * Q * Q)), 1e-5);
  rel(tr.f90, f0, 1e-6);
  assert.ok(Math.abs(tr.phaseAtF0 + 90) < 1e-3);
  assert.equal(tr.fL, null); assert.equal(tr.bw, null);
  // low Q: no peak above the DC gain
  assert.equal(E.truthResonance(rlc('rlc_lpf', { R: 1000, L: 3.3e-3, C: 100e-9 })).fPeak, null);
});

test('high-pass (across L): V_L at f0 ≈ Q·Vin; the winding resistance pulls the +90° point below f0', () => {
  const ideal = E.truthResonance(rlc('rlc_hpf', { R: 100, L: 100e-3, C: 10e-9, r: 0 }));
  rel(ideal.gainAtF0, Math.sqrt(100e-3 / 10e-9) / 100, 1e-5);
  rel(ideal.f90, ideal.f0, 1e-5);
  const lab = E.truthResonance(rlc('rlc_hpf', { R: 1000, L: 3.3e-3, C: 100e-9 }));
  rel(lab.f0, f0Of(3.3e-3, 100e-9), 1e-6);
  assert.ok(lab.f90 < 0.9 * lab.f0, `${lab.f90} vs ${lab.f0}`);
  rel(E.truthTransfer(rlc('rlc_hpf', { R: 1000, L: 3.3e-3, C: 100e-9 }), lab.f90).phaseDeg, 90, 1e-6);
});

test('band-stop (across L+C): null at f0 (ideal), same −3 dB bandwidth as the band-pass', () => {
  const b = rlc('rlc_bsf', { R: 1000, L: 10e-3, C: 100e-9, r: 0 });
  const tr = E.truthResonance(b);
  assert.ok(tr.gainAtF0 < 1e-5, `${tr.gainAtF0}`);
  rel(tr.f0, f0Of(10e-3, 100e-9), 1e-6);
  rel(tr.bw, 1000 / (2 * Math.PI * 10e-3), 1e-5);
  rel(abs(H(b, tr.fL)), tr.refGain / Math.SQRT2, 1e-6);
  // with the real winding resistance the null is r/(R + r)
  rel(E.truthResonance(rlc('rlc_bsf', { R: 1000, L: 10e-3, C: 100e-9 })).gainAtF0, 25 / 1025, 1e-6);
});

test('probe loading: an x1 probe on vout (across C) lowers f0, x10 less', () => {
  const p = sw => [{ node: 'vin', sw: 1 }, { node: 'vout', sw }];
  const none = E.truthResonance(rlc('rlc_lpf', { C: 1.2e-9 })).f0;
  const x1 = E.truthResonance(rlc('rlc_lpf', { C: 1.2e-9, probes: p(1) })).f0;
  const x10 = E.truthResonance(rlc('rlc_lpf', { C: 1.2e-9, probes: p(10) })).f0;
  assert.ok(x1 < x10 && x10 < none, `${x1} ${x10} ${none}`);
  rel(x1, f0Of(10e-3, 1.2e-9 + 116e-12), 2e-3);
});

test('vmid: the junction between the first two elements; KVL with vout', () => {
  let b = rlc('rlc_bpf', { R: 1000, L: 10e-3, C: 100e-9, probes: [{ node: 'vin', sw: 1 }, { node: 'gnd', sw: 1 }] });
  b = E.afgSet(b, 0, 'freq', 3000, half);
  b = E.afgToggleOutput(b, 0, half);
  const { nodes } = E.nodeSignals(b);
  const k1 = s => s.h.find(x => x.k === 1);
  const w = 2 * Math.PI * 3000, L = b.circuit.parts.L, R = 1000, C = 100e-9;
  // vout = I R, vmid = I (R + 1/jωC), vin = I (r + jωL + 1/jωC + R)
  const Z = { re: L.r + R, im: w * L.act - 1 / (w * C) };
  const ratio = (a, c) => abs(k1(a)) / abs(k1(c));
  rel(ratio(nodes.vout, nodes.vin), R / Math.hypot(Z.re, Z.im), 1e-9);
  rel(ratio(nodes.vmid, nodes.vin), Math.hypot(R, 1 / (w * C)) / Math.hypot(Z.re, Z.im), 1e-9);
  // a probe on vmid loads the circuit; in a non-RLC circuit vmid is not connected (0 V, no load)
  const onMid = { ...b, probes: [{ node: 'vin', sw: 1 }, { node: 'vmid', sw: 1 }] };
  assert.notEqual(abs(H(onMid, 3000)), abs(H(b, 3000)));
  const rc = { ...b, circuit: { ...b.circuit, type: 'rc_lpf' } };
  const rcMid = { ...rc, probes: [{ node: 'vin', sw: 1 }, { node: 'vmid', sw: 1 }] };
  const s = E.nodeSignals(rcMid).nodes.vmid;
  assert.deepEqual(s, E.dcSignal(0));
  assert.equal(abs(H(rcMid, 3000)), abs(H(rc, 3000)));
  assert.ok(E.NODES.includes('vmid'));
});

test('DC through the series C: zero output for band-pass and high-pass, full for low-pass and band-stop', () => {
  const g = t => abs(H(rlc(t), 0));
  assert.equal(g('rlc_bpf'), 0);
  assert.equal(g('rlc_hpf'), 0);
  rel(g('rlc_lpf'), 1, 1e-12);
  rel(g('rlc_bsf'), 1, 1e-12);
  // and the scope sees it: a DC offset passes to vout only for the low-pass
  let b = rlc('rlc_lpf', { probes: [{ node: 'vin', sw: 10 }, { node: 'vout', sw: 10 }] });
  b = E.afgSet(b, 0, 'offset', 1, half);
  b = E.afgToggleOutput(b, 0, half);
  rel(E.nodeSignals(b).nodes.vout.dc, 1, 1e-3); // the x10 probes' 10 MΩ against R + 50 Ω
  assert.equal(E.nodeSignals({ ...b, circuit: { ...b.circuit, type: 'rlc_bpf' } }).nodes.vout.dc, 0);
});

test('truth helpers: truthResonance null for other types; truthCutoff treats rlc_hpf as a high-pass', () => {
  assert.equal(E.truthResonance(E.defaultBench(half)), null);
  assert.equal(E.truthResonance({ ...rlc('rlc_bpf'), circuit: { ...rlc('rlc_bpf').circuit, type: 'rc_lpf' } }), null);
  const cut = E.truthCutoff(rlc('rlc_hpf', { R: 1000, L: 3.3e-3, C: 100e-9 }));
  assert.ok(cut && cut.firstOrder && cut.f > 1000, JSON.stringify(cut));
  const tp = E.truthTransfer(rlc('rlc_bpf'), E.truthResonance(rlc('rlc_bpf')).f0);
  assert.ok(Math.abs(tp.phaseDeg) < 1e-3 && !tp.limited);
});

test('a bench saved before RLC existed (no parts.L) loads with defaults and solves every RLC type', () => {
  const fresh = E.defaultBench(half);
  const old = JSON.parse(JSON.stringify(fresh));
  delete old.circuit.parts.L;
  old.circuit.type = 'rc_lpf';
  const b = fillDefaults(fresh, old);
  assert.deepEqual(Object.keys(b.circuit.parts).sort(), Object.keys(fresh.circuit.parts).sort());
  assert.equal(b.circuit.parts.L.nom, 3.3e-3);
  for (const t of TYPES) {
    const x = { ...b, circuit: { ...b.circuit, type: t } };
    assert.ok(E.acquire(x, { npts: 16 }));
    assert.ok(E.truthResonance(x).f0 > 0);
  }
  // an old part without the winding resistance field still solves (nominal DCR used)
  const noR = { ...b, circuit: { ...b.circuit, type: 'rlc_bpf', parts: { ...b.circuit.parts, L: { nom: 10e-3, act: 10e-3 } } } };
  rel(E.truthResonance(noR).peakGain, b.circuit.parts.R1.act / (b.circuit.parts.R1.act + 25), 1e-6);
  assert.equal(arg(H(noR, 1)) > 0, true);
});
