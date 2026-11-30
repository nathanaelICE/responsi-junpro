// Review fixes I1, I2, M6 (truth helpers) and M7 (hidden phase on a clamped frequency).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  truthGain, truthCutoff, truthTransfer, truthLargeSignal, TRUTH_PEAK_RATIO,
} from '../../app/engine/truth.js';
import { acquire } from '../../app/engine/acquire.js';
import { measureTrace } from '../../app/engine/measure.js';
import { afgSet } from '../../app/engine/afg.js';
import { defaultBench } from '../../app/engine/bench.js';
import * as E from '../../app/engine/index.js';
import { close, half, afg, sheetB, withCircuit, probes, scopeCh, scopeSet } from './helpers.js';

const LOAD = { on: true, L: 10e-3, r: 25 };
const loaded = b => ({ ...b, circuit: { ...b.circuit, load: LOAD } });

/** Probes on vin/vout, both channels on at 0.5 V/div, 5 periods on screen, triggered on vin. */
function scopeOn(b, f) {
  b = probes(b, { node: 'vin', sw: 1 }, { node: 'vout', sw: 1 });
  for (const i of [0, 1]) b = scopeCh(b, i, { on: true, vdiv: 0.5, pos: 0 });
  return scopeSet(b, { tdiv: 0.5 / f, trig: { ...b.scope.trig, level: 1 } });
}
const measured = b => {
  const acq = acquire(b);
  assert.equal(acq.status, "Trig'd");
  const pp = i => measureTrace(acq, 'Pk-Pk', i).value;
  return { ratio: pp(1) / pp(0), phase: measureTrace(acq, 'Phase', 0, 1).value };
};

test('I1: current-limited active_buffer — linear helpers flag it, truthLargeSignal matches the scope', () => {
  const b = scopeOn(loaded(withCircuit(sheetB(100), 'active_buffer', { R1: 10e3, C: 10e-9 })), 100);
  // the linear numbers stay what they were, now flagged
  close(truthGain(b), 1, 1e-3);
  const t0 = truthTransfer(b, 0);
  assert.equal(t0.re, truthGain(b));
  assert.deepEqual([t0.limited, t0.clipped, t0.currentLimited], [true, false, true]);
  assert.equal(truthTransfer(b, 100).limited, true);
  const cut = truthCutoff(b);
  assert.equal(cut.limited, true); assert.equal(cut.currentLimited, true); assert.equal(cut.firstOrder, true);
  // large-signal truth = what Pk-Pk and Phase read on the scope
  const ls = truthLargeSignal(b), m = measured(b);
  assert.equal(ls.f, 100); assert.equal(ls.limited, true); assert.equal(ls.currentLimited, true);
  close(ls.ppRatio, 0.36, 0.01);
  close(ls.ppRatio, m.ratio, 0.01 * m.ratio, 'Pk-Pk ratio');
  close(ls.edgePhaseDeg, m.phase, 1, 'Phase');
  assert.ok(ls.gain < ls.ppRatio, 'the fundamental alone understates the distorted swing');
});

test('I1: not limited — truthLargeSignal equals the linear transfer and the scope', () => {
  const f = 1000;
  const b = scopeOn(withCircuit(sheetB(f), 'active_divider', { R1: 10e3, R2: 10e3, C: 10e-9 }), f);
  const lin = truthTransfer(b, f), ls = truthLargeSignal(b), m = measured(b);
  assert.equal(lin.limited, false); assert.equal(ls.limited, false);
  close(ls.gain, lin.mag, 1e-9); close(ls.phaseDeg, lin.phaseDeg, 1e-6);
  close(ls.ppRatio, lin.mag, 1e-4); close(ls.edgePhaseDeg, lin.phaseDeg, 0.1);
  close(m.ratio, lin.mag, 0.005); close(m.phase, lin.phaseDeg, 0.5);
  // a light load does not limit either; the f argument retunes CH1 without touching the bench
  const light = { ...b, circuit: { ...b.circuit, load: { on: true, L: 10e-3, r: 1000 } } };
  assert.equal(truthTransfer(light, 0).limited, false);
  assert.equal(truthLargeSignal(light, 50).f, 50);
  assert.equal(light.afg.ch[0].freq, f);
});

test('I1: flags are false for passive types; truthLargeSignal is null without an AC drive', () => {
  const p = loaded(withCircuit(sheetB(), 'rc_lpf', { R1: 10e3, C: 10e-9 }));
  assert.equal(truthTransfer(p, 0).limited, false);
  assert.equal(truthLargeSignal(withCircuit(defaultBench(half), 'rc_lpf')), null); // CH1 off
  assert.equal(truthLargeSignal(afg(withCircuit(defaultBench(half), 'rc_lpf'), 0, { wave: 'dc', offset: 1, on: true })), null);
  assert.equal(truthLargeSignal(sheetB(), 0), null);
  close(truthLargeSignal(sheetB()).ppRatio, 1, 1e-12); // 'none': vout is vin
});

test('I2: inductor-loaded passive LPF resonates — no first-order cutoff (f, w null), peakGain kept', () => {
  const b = withCircuit(sheetB(), 'rc_lpf', { R1: 10e3, C: 10e-9 });
  const plain = truthCutoff(b);
  assert.equal(plain.firstOrder, true); assert.ok(plain.f > 0);
  const cut = truthCutoff(loaded(b));
  assert.equal(cut.firstOrder, false); assert.equal(cut.f, null); assert.equal(cut.w, null);
  close(cut.gain0, 25 / 10025, 1e-6);
  assert.ok(cut.peakGain > 100 * cut.gain0, `${cut.peakGain}`);
  assert.ok(cut.peakGain > TRUTH_PEAK_RATIO * cut.gain0);
  assert.equal(cut.limited, false);
  assert.equal(truthCutoff(sheetB()), null); // 'none' unchanged
});

test('M6: rc_hpf reports its high-frequency pass-band gain; low-pass passbandGain = |K|', () => {
  const hp = withCircuit(sheetB(), 'rc_hpf', { R1: 10e3, C: 10e-9 });
  assert.equal(truthGain(hp), 0); // unchanged: H(0)
  const c = truthCutoff(hp);
  close(c.passbandGain, 1, 1e-6); assert.equal(c.passbandGain, c.gain0);
  // a x1 probe on vout makes a capacitive divider in the pass band: 10 nF / (10 nF + 116 pF)
  const pr = truthCutoff(probes(hp, { node: 'vin', sw: 1 }, { node: 'vout', sw: 1 }));
  close(pr.passbandGain, 10 / 10.116, 1e-3);
  const inv = truthCutoff(withCircuit(sheetB(), 'active_inv', { R1: 10e3, Rf: 4700, C: 10e-9 }));
  close(inv.passbandGain, Math.abs(truthGain(withCircuit(sheetB(), 'active_inv', { R1: 10e3, Rf: 4700, C: 10e-9 }))), 1e-12);
});

test('M7: a wave change that clamps the frequency redraws the hidden phase; one that does not, keeps it', () => {
  let b = afgSet(defaultBench(() => 0.25), 1, 'freq', 1e6, () => 0.5);
  close(b.afg.hiddenPhase, 180, 1e-12);
  const ramp = afgSet(b, 1, 'wave', 'ramp', () => 0.75);
  assert.equal(ramp.afg.ch[1].freq, 400e3);
  close(ramp.afg.hiddenPhase, 270, 1e-12);
  const sq = afgSet(b, 1, 'wave', 'square', () => 0.75); // 1 MHz fits a square: no clamp
  assert.equal(sq.afg.ch[1].freq, 1e6);
  close(sq.afg.hiddenPhase, 180, 1e-12);
});

test('index exports the review additions', () => {
  assert.equal(typeof E.truthLargeSignal, 'function');
  assert.equal(E.TRUTH_PEAK_RATIO, 1.05); assert.equal(E.TRUTH_QUASI_DC, 1e-3);
});
