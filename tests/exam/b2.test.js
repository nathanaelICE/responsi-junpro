import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchB1, load, id, byId, allOk, failsWith } from './helpers.js';

const base = { wc1: '10000', K1: '0,99', fK_B: 'L dan r induktor', fW_B: 'L, r, R1' };
const pct = (a, b) => id((Math.abs(b - a) / a) * 100);

test('B2/B3 with the default inductor (response peaks): ωc2 unchecked, K2 ≈ 0 accepted (gain below what a scope reads)', () => {
  const b = load(benchB1(), 10e-3, 25);
  assert.ok(E.truthCutoff(b).gain0 < 0.01);
  const ans = { ...base, wc2: '5e6', K2: '0', dK_B: '100', dW_B: pct(10000, 5e6) };
  const items = check('B2/B3', b, ans);
  allOk(items);
  assert.match(byId(items, '2a').reason, /peaks.*not well defined/);
  assert.match(byId(items, '2b').reason, /below what the scope can resolve, so ≈0 is right/);
  for (const K2 of ['≈0', '~0', '0,005', id(E.truthCutoff(b).gain0)]) assert.equal(byId(check('B2', b, { ...ans, K2 }), '2b').ok, true, K2);
});

test('B2 rejects the unloaded K (load never connected in the student\'s head), in either definition', () => {
  const b = load(benchB1(), 10e-3, 25);
  failsWith(check('B2', b, { ...base, wc2: '10000', K2: '0,99' }), '2b', /far off \(too high\).*below what the scope can resolve.*If you meant gain × ωc, K1 must use that definition too/);
  failsWith(check('B2', b, { ...base, K1: '9900', wc2: '10000', K2: '9900' }), '2b', /far off \(too high\)/);
});

test('B2/B3 strict path: a light load keeps a first-order cutoff, compared within 10 %', () => {
  const b = load(benchB1(), 1e-3, 100e3);
  const c = E.truthCutoff(b), g = Math.abs(E.truthGain(b));
  assert.ok(c.peakGain <= 1.05 * c.gain0);
  const wc2 = c.w * 1.04, K2 = g * 0.98;
  allOk(check('B2', b, { ...base, wc2: id(wc2), K2: id(K2), dK_B: pct(0.99, K2), dW_B: pct(10000, wc2) }));
  failsWith(check('B2', b, { ...base, wc2: id(c.w * 1.3), K2: id(K2) }), '2a', /^ωc2 is far off \(too high\) \(tolerance 10%\)$/);
  failsWith(check('B2', b, { ...base, wc2: id(c.w * 1.15), K2: id(K2) }), '2a', /^ωc2 is slightly too high \(tolerance 10%\)$/);
});

test('B3 fails on inconsistent %ΔK and on a negative %Δω', () => {
  const b = load(benchB1(), 10e-3, 25);
  const items = check('B3', b, { ...base, wc2: '5e6', K2: '0,5', dK_B: '60', dW_B: '-49900' });
  failsWith(items, '3a', /\|K2 − K1\|\/K1 × 100 = 49\.5%, not 60%/);
  failsWith(items, '3c', /absolute value/);
});

test('B3 fails when divided by the new value, or given as a fraction; and without the load', () => {
  const b = load(benchB1(), 10e-3, 25);
  const items = check('B2', b, { ...base, wc2: '20000', K2: '0,5', dK_B: '98', dW_B: '1' });
  failsWith(items, '3a', /divided by K2/);
  failsWith(items, '3c', /fraction/);
  failsWith(check('B2', benchB1(), base), 'load', /not connected/);
});

// ---- review fix I3: one K definition across K1..K4
test('B3 %ΔK fails when K1 and K2 use different definitions; K2 says which is which', () => {
  const b = load(benchB1(), 1e-3, 100e3);   // light load: a real cut-off and a readable gain
  const c = E.truthCutoff(b), g = c.gain0;
  const ans = { ...base, wc2: id(c.w), K2: id(g * c.w), dK_B: '50', dW_B: '100' }; // K1 = 0,99 (plain gain)
  const items = check('B2', b, ans);
  failsWith(items, '2b', /K2 is entered as gain × ωc .* but K1 is the plain gain vo\/vi/);
  failsWith(items, '3a', /K1 is the plain gain vo\/vi but K2 is gain × ωc/);
});

// ---- final review I3: definitions come from what each K item matched; ≈0 fits both
test('B3(a) completes with the kit-style tiny gain: K1 = gain × ωc1, K2 = 0,5 = (tiny gain) × ωc2', () => {
  const b = load(benchB1(), 10e-3, 25);                   // loaded gain below the scope floor
  const K1 = '9884', K2 = '0,500';                          // both gain × ωc; K2 is below 1.1 in size
  const ans = { ...base, K1, _kinds: { K1: { text: K1, kind: 'product' } }, wc2: '10000', K2, dK_B: pct(9884, 0.5), dW_B: pct(10000, 10000) };
  const items = check('B2', b, ans);
  assert.equal(byId(items, '2b').ok, true, byId(items, '2b').reason);
  assert.equal(byId(items, '2b').kind, 'product');
  assert.equal(byId(items, '3a').ok, true, byId(items, '3a').reason);
});

test('a K at ≈0 is compatible with either definition in %ΔK', () => {
  const b = load(benchB1(), 10e-3, 25);
  for (const K1 of ['0,99', '9884']) {
    const items = check('B2', b, { ...base, K1, wc2: '10000', K2: '0', dK_B: '100', dW_B: '0' });
    assert.equal(byId(items, '2b').ok, true, K1);
    assert.equal(byId(items, '3a').ok, true, `${K1}: ${byId(items, '3a').reason}`);
  }
});

test('a recorded definition wins over the size rule only while the K text is unchanged', () => {
  const b = load(benchB1(), 1e-3, 100e3);
  const c = E.truthCutoff(b);
  const K2 = id(c.gain0 * c.w);                                         // gain × ωc2 (size says product)
  const rec = { K1: { text: '0,99', kind: 'product' } };                 // pretend K1 matched as product
  assert.equal(byId(check('B2', b, { ...base, wc2: id(c.w), K2, _kinds: rec }), '2b').ok, true);
  const stale = { K1: { text: '0,98', kind: 'product' } };               // recorded for older text
  failsWith(check('B2', b, { ...base, wc2: id(c.w), K2, _kinds: stale }), '2b', /K1 is the plain gain/);
});
