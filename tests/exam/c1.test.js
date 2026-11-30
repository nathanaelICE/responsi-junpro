import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchC1, benchInput, withParts, patchCircuit, load, id, byId, allOk, failsWith } from './helpers.js';

const answers = b => {
  const c = E.truthCutoff(b);
  return { res: '10k; 10k', vpos: '5', vneg: '-5', wc3: id(c.w * 0.95), K3: id(Math.abs(E.truthGain(b)) * 1.05) };
};

test('C1 passes: divider + follower (gain 0.5), ±5 V, resistors and measurements right', () => {
  const b = benchC1();
  allOk(check('C1', b, answers(b)));
});

test('C1 fails with a plain follower (vb = va) and with the passive filter', () => {
  const f = withParts(benchInput(), 'active_buffer', { R1: 10000, C: 10e-9 });
  failsWith(check('C1', f, answers(f)), 'a', /not below va/);
  failsWith(check('C1', withParts(benchInput(), 'rc_lpf', { R1: 10000, C: 10e-9 }), {}), 'active', /active \(op-amp\)/);
});

test('C1 fails on a single 5 V supply (vb clips) and on a wrong V− entry', () => {
  const b = patchCircuit(benchC1(), { rails: { vpos: 5, vneg: 0 } });
  const items = check('C1', b, answers(benchC1()));
  failsWith(items, 'clip', /clipped: with V\+ = 5 V and V− = 0 V the LM741 output only swings between 1\.5 V and 3\.5 V/);
  failsWith(items, 'supply', /V− entered as -5 V but the op-amp's V− is set to 0 V/);
});

test('C1 fails on a wrong resistor list and on an inverting stage', () => {
  const b = benchC1();
  failsWith(check('C1', b, { ...answers(b), res: '10k 4k7' }), 'res', /4\.7 kΩ listed but not on the board; 1 resistor on the board missing/);
  const inv = withParts(benchInput(), 'active_inv', { R1: 10000, Rf: 4700, C: 10e-9 });
  failsWith(check('C1', inv, {}), 'a', /inverts/);
  assert.equal(byId(check('C1', b, { ...answers(b), res: '10000, 10000' }), 'res').ok, true);
});

test('C1 fails with the load on', () => {
  failsWith(check('C1', load(benchC1(), 10e-3, 1000), answers(benchC1())), 'noload', /tanpa beban/);
});

// ---- review fixes: M1 (upper bound 0.995), M5 (no ωc3/K3 check while clipped)
test('C1 (a) accepts a divider just below va (150 Ω / 10 kΩ, gain ≈ 0.985) but not a follower', () => {
  const b = withParts(benchInput(), 'active_divider', { R1: 150, R2: 10000, C: 10e-9 });
  assert.equal(byId(check('C1', b, {}), 'a').ok, true);
  const f = withParts(benchInput(), 'active_buffer', { R1: 10000, C: 10e-9 });
  failsWith(check('C1', f, {}), 'a', /gain is about 1, like a plain follower/);
});

test('C1 (e)/(f) are not compared with the linear truth while vb clips', () => {
  const b = patchCircuit(benchC1(), { rails: { vpos: 5, vneg: 0 } });
  const items = check('C1', b, answers(benchC1()));
  failsWith(items, 'e', /Fix the clipping first \(c\)/);
  failsWith(items, 'f', /Fix the clipping first \(c\)/);
});
