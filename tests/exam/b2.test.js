import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchB1, load, id, byId, allOk, failsWith } from './helpers.js';

const base = { wc1: '10000', K1: '0,99', fK_B: 'L dan r induktor', fW_B: 'L, r, R1' };
const pct = (a, b) => id((Math.abs(b - a) / a) * 100);

test('B2/B3 with the default inductor (response peaks): numbers accepted, arithmetic checked', () => {
  const b = load(benchB1(), 10e-3, 25);
  const ans = { ...base, wc2: '5e6', K2: '0,0025', dK_B: pct(0.99, 0.0025), dW_B: pct(10000, 5e6) };
  const items = check('B2/B3', b, ans);
  allOk(items);
  assert.match(byId(items, '2a').reason, /peaks.*not well defined/);
});

test('B2/B3 strict path: a light load keeps a first-order cutoff, compared within 10 %', () => {
  const b = load(benchB1(), 1e-3, 100e3);
  const c = E.truthCutoff(b), g = Math.abs(E.truthGain(b));
  assert.ok(c.peakGain <= 1.05 * c.gain0);
  const wc2 = c.w * 1.04, K2 = g * 0.98;
  allOk(check('B2', b, { ...base, wc2: id(wc2), K2: id(K2), dK_B: pct(0.99, K2), dW_B: pct(10000, wc2) }));
  failsWith(check('B2', b, { ...base, wc2: id(c.w * 1.25), K2: id(K2) }), '2a', /too high by about 25%/);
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
