import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeExam, latch, isUnlocked, blockingPaper, itemIds, newKit, prerequisites } from '../../app/exam/index.js';
import { E, check, half, afg, probe, patchCh, patchCircuit, byId, allOk, failsWith, benchA1, id } from './helpers.js';
import { mountChecklist } from '../../app/exam/index.js';
import { installFakeDom, fakeStore } from './fake-dom.js';

const doc = installFakeDom();

const LAB = { R1: 1000, L: 3.3e-3, C: 100e-9 }; // lab module Unit 3, Percobaan 2.1

/** Series RLC, CH1 sine 2 Vpp on (x1 on vin), CH2 x1 on vout and on; AFG at the true f0 unless f is given. */
function benchRLC(type = 'rlc_bpf', parts = LAB, f = null) {
  let b = E.defaultBench(half);
  b = patchCircuit(b, { type });
  for (const [k, v] of Object.entries(parts)) b = E.setPart(b, k, v, half);
  b = afg(b, 0, { amp: 2 });
  b = E.afgToggleOutput(b, 0, half);
  b = probe(b, 0, { node: 'vin' });
  b = probe(b, 1, { node: 'vout' });
  b = patchCh(b, 1, { on: true });
  return E.settle(E.afgSet(b, 0, 'freq', f ?? E.truthResonance(b).f0, half));
}
const tr = b => E.truthResonance(b);
const at = (b, f) => E.settle(E.afgSet(b, 0, 'freq', f, half));
const pick = (items, prefix) => items.filter(x => x.id.startsWith(prefix));
const n4 = x => id(x); // Indonesian comma decimal, 4 significant digits

/** Correct answers for a bench (from its truth), typed the way a student would. */
function answersFor(b) {
  const t = tr(b), { L, C } = b.circuit.parts;
  const f0t = 1 / (2 * Math.PI * Math.sqrt(L.nom * C.nom));
  const fL = t.fL, fH = t.fH, bw = fH - fL;
  return {
    r_f0: n4(t.f0), r_g0: n4(t.gainAtF0), r_fL: n4(fL), r_fH: n4(fH), r_bw: n4(bw), r_Q: n4(t.f0 / bw),
    r_ph: '0', r_db: '-3', r_f0t: n4(f0t), r_pct: n4((Math.abs(t.f0 - f0t) / f0t) * 100),
  };
}

test('RLC paper: fixed item ids on any bench', () => {
  const ids = itemIds('RLC');
  assert.deepEqual(ids, ['r1.circ', 'r1.in', 'r1.ch1', 'r1.ch2', 'r2.f0', 'r2.g', 'r3.fL', 'r3.fH', 'r3.bw', 'r3.Q', 'r4.ph', 'r4.db', 'r5.f0t', 'r5.pct']);
  for (const b of [E.defaultBench(half), benchA1(), benchRLC(), benchRLC('rlc_lpf'), benchRLC('rlc_bsf')]) {
    assert.deepEqual(check('RLC', b, {}).map(x => x.id), ids);
  }
});

test('R1 set-up: passes for the lab circuit; fails for a non-RLC circuit and for CH2 on vmid', () => {
  allOk(pick(check('RLC', benchRLC(), {}), 'r1.'));
  failsWith(check('RLC', patchCircuit(benchRLC(), { type: 'rc_lpf' }), {}), 'r1.circ', /Series RLC/);
  failsWith(check('RLC', probe(benchRLC(), 1, { node: 'vmid' }), {}), 'r1.ch2', /move it to vout/);
  failsWith(check('RLC', patchCircuit(benchRLC(), { load: { on: true, L: 10e-3, r: 25 } }), {}), 'r1.circ', /inductor load/);
  failsWith(check('RLC', afg(benchRLC(), 0, { wave: 'square' }), {}), 'r1.in', /sine/);
  // measured items wait for the set-up
  failsWith(check('RLC', probe(benchRLC(), 1, { node: 'gnd' }), answersFor(benchRLC())), 'r2.f0', /Set-up first/);
});

test('R2 f0 and vout/vin: pass at resonance; fail with the AFG off resonance, with rad/s, and far off', () => {
  const b = benchRLC(), a = answersFor(b), t = tr(b);
  allOk(pick(check('RLC', b, a), 'r2.'));
  // right numbers, AFG moved 20 % away: neither ticks
  const off = at(b, t.f0 * 1.2);
  failsWith(check('RLC', off, a), 'r2.f0', /Leave the AFG at resonance/);
  failsWith(check('RLC', off, a), 'r2.g', /Leave the AFG at resonance/);
  failsWith(check('RLC', b, { ...a, r_f0: n4(2 * Math.PI * t.f0) }), 'r2.f0', /rad\/s/);
  failsWith(check('RLC', b, { ...a, r_f0: n4(1.3 * t.f0) }), 'r2.f0', /far off \(too high\)/);
  failsWith(check('RLC', b, { ...a, r_g0: n4(20 * Math.log10(t.gainAtF0) - 0.5) }), 'r2.g', /dB|too low/);
  failsWith(check('RLC', b, { ...a, r_g0: n4(t.gainAtF0 * 0.8) }), 'r2.g', /slightly too low/);
});

test('R2 for vout across C: the peak and the −90° point both count as f0; Q·Vin at resonance', () => {
  const parts = { R1: 100, L: 100e-3, C: 10e-9 };
  const b = benchRLC('rlc_lpf', parts), t = tr(b);
  assert.ok(t.gainAtF0 > 2, `${t.gainAtF0}`);
  allOk(pick(check('RLC', b, { r_f0: n4(t.fPeak), r_g0: n4(t.peakGain) }), 'r2.'));
  allOk(pick(check('RLC', at(b, t.f90), { r_f0: n4(t.f90), r_g0: n4(t.gainAtF0) }), 'r2.'));
});

test('R3 fL, fH, BW, Q: pass; fail on own arithmetic, on Q upside down, and for a low-pass output', () => {
  const b = benchRLC(), a = answersFor(b), t = tr(b);
  allOk(pick(check('RLC', b, a), 'r3.'));
  failsWith(check('RLC', b, { ...a, r_bw: n4((t.fH - t.fL) * 1.3) }), 'r3.bw', /fH − fL = /);
  failsWith(check('RLC', b, { ...a, r_Q: n4((t.fH - t.fL) / t.f0) }), 'r3.Q', /divided BW by f0/);
  failsWith(check('RLC', b, { ...a, r_fL: n4(t.fL * 1.5) }), 'r3.fL', /far off \(too high\)/);
  for (const k of ['r3.fL', 'r3.fH', 'r3.bw', 'r3.Q']) failsWith(check('RLC', benchRLC('rlc_lpf'), a), k, /band-pass/);
  // consistent arithmetic on wrong edges still fails the BW truth check, without giving the number
  const wrong = { ...a, r_fL: n4(t.fL * 0.7), r_fH: n4(t.fH * 1.4), r_bw: n4(t.fH * 1.4 - t.fL * 0.7) };
  failsWith(check('RLC', b, wrong), 'r3.bw', /Consistent with your fL and fH, but (slightly|far off)/);
  // the band-stop also has two −3 dB points
  const bs = benchRLC('rlc_bsf');
  allOk(pick(check('RLC', bs, answersFor(bs)), 'r3.'));
});

test('R4 phase at f0 and attenuation at fL/fH: pass; fail on wrong phase, a ratio for dB, AFG not at an edge', () => {
  const b = benchRLC(), a = answersFor(b), t = tr(b);
  assert.ok(byId(check('RLC', b, a), 'r4.ph').ok);
  failsWith(check('RLC', b, { ...a, r_ph: '30' }), 'r4.ph', /too high/);
  failsWith(check('RLC', at(b, t.f0 * 2), a), 'r4.ph', /not in phase/);
  failsWith(check('RLC', benchRLC('rlc_lpf'), a), 'r4.ph', /across R/);
  // attenuation with the AFG at fH (and at fL), −3 dB or the +3 dB attenuation reading
  for (const f of [t.fH, t.fL]) assert.ok(byId(check('RLC', at(b, f), a), 'r4.db').ok);
  assert.match(byId(check('RLC', at(b, t.fH), { ...a, r_db: '3' }), 'r4.db').reason, /negative/);
  failsWith(check('RLC', at(b, t.fH), { ...a, r_db: '0,707' }), 'r4.db', /ratio/);
  failsWith(check('RLC', b, a), 'r4.db', /not at fL or fH/);
  failsWith(check('RLC', at(b, t.fH), { ...a, r_db: '-6' }), 'r4.db', /too low/);
});

test('R5 theoretical f0 and % difference: pass; fail with ω0, with the wrong arithmetic', () => {
  const b = benchRLC(), a = answersFor(b);
  allOk(pick(check('RLC', b, a), 'r5.'));
  const f0t = 1 / (2 * Math.PI * Math.sqrt(3.3e-3 * 100e-9));
  failsWith(check('RLC', b, { ...a, r_f0t: n4(2 * Math.PI * f0t) }), 'r5.f0t', /rad\/s/);
  failsWith(check('RLC', b, { ...a, r_f0t: n4(f0t * 1.1) }), 'r5.f0t', /slightly too high/i);
  failsWith(check('RLC', b, { ...a, r_pct: '25' }), 'r5.pct', /not 25%/);
  failsWith(check('RLC', patchCircuit(b, { type: 'rc_lpf' }), a), 'r5.f0t', /Build the series RLC/);
});

test('the whole RLC paper ticks with a tolerance draw, and reasons never print a hidden value', () => {
  let b = benchRLC();
  b = E.redrawKit(b, () => 0.9); // L, C, R off nominal
  b = at(b, tr(b).f0);
  const a = answersFor(b), t = tr(b);
  const items = check('RLC', b, a);
  allOk(items.filter(x => x.id !== 'r4.db'));
  assert.ok(byId(check('RLC', at(b, t.fL), a), 'r4.db').ok);
  // wrong entries: reasons mention neither the true f0, fL, fH, BW, Q nor the gain
  const wrong = { r_f0: '1000', r_g0: '0,5', r_fL: '10', r_fH: '99999', r_bw: '99989', r_Q: '0,01', r_ph: '40', r_db: '-10', r_f0t: '1', r_pct: '1' };
  const text = check('RLC', b, wrong).map(x => x.reason).join(' | ');
  for (const v of [t.f0, t.fL, t.fH, t.bw, t.Q, t.gainAtF0]) {
    for (const s of [String(+v.toPrecision(3)), String(+v.toPrecision(4))]) assert.ok(!text.includes(s), `"${s}" leaked in: ${text}`);
  }
});

test('gating: RLC opens after A1–A4; B1 does not wait for RLC; New kit clears RLC paraf', () => {
  assert.deepEqual(prerequisites('RLC'), ['A1', 'A2', 'A3', 'A4']);
  assert.deepEqual(prerequisites('B1'), ['A1', 'A2', 'A3', 'A4']);
  assert.deepEqual(prerequisites('B2'), ['A1', 'A2', 'A3', 'A4', 'B1']);
  const allSigned = paper => Object.fromEntries(itemIds(paper).map(k => [k, true]));
  let ex = normalizeExam({});
  assert.ok(!isUnlocked(ex, 'RLC'));
  assert.equal(blockingPaper(ex, 'B1'), 'A1');
  ex = normalizeExam({ signed: { A1: allSigned('A1'), A2: allSigned('A2'), A3: allSigned('A3'), A4: allSigned('A4') } });
  assert.ok(isUnlocked(ex, 'RLC'));
  assert.ok(isUnlocked(ex, 'B1'));
  assert.ok(!isUnlocked(ex, 'B2'));
  assert.equal(blockingPaper(ex, 'B2'), 'B1');
  ex = latch(ex, 'RLC', check('RLC', benchRLC(), answersFor(benchRLC())));
  assert.ok(Object.keys(ex.signed.RLC).length > 4);
  const s1 = newKit({ bench: benchRLC(), exam: ex }, () => 0.3);
  assert.equal(s1.exam.signed.RLC, undefined);
  assert.ok(s1.exam.signed.A4);
});

test('drawer: RLC tab after A4; a locked B1 names the A paper it waits for, not RLC', () => {
  let store = fakeStore({ bench: benchRLC(), exam: { paper: 'RLC', unlockAll: true } });
  let el = doc.createElement('aside');
  mountChecklist(el, store);
  const tabs = el.byClass('xl-tab').map(t => t.textContent);
  assert.deepEqual(tabs.slice(3, 6), ['A4', 'RLC', 'B1']);
  assert.equal(el.findAll(e => e.tagName === 'INPUT' && e.attrs.id?.startsWith('xl-f-r_')).length, 10);
  store = fakeStore({ bench: benchRLC(), exam: { paper: 'B1' } });
  el = doc.createElement('aside');
  mountChecklist(el, store);
  assert.match(el.byClass('xl-locked')[0].textContent, /selesaikan A1 dulu/);
});
