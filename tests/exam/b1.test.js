import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchB1, benchInput, withParts, load, afg, id, byId, allOk, failsWith } from './helpers.js';

const truth = b => ({ w: E.truthCutoff(b).w, g: Math.abs(E.truthGain(b)) });

test('B1 passes with measured ωc1 and K1 (plain gain) within 10 %', () => {
  const b = benchB1(), t = truth(b);
  const items = check('B1', b, { wc1: id(t.w * 1.06), K1: id(t.g * 0.95) });
  allOk(items);
  assert.match(byId(items, 'b').reason, /low-frequency gain/);
});

test('B1 also accepts K1 = gain × ωc1 and says which reading matched', () => {
  const b = benchB1(), t = truth(b);
  const items = check('B1', b, { wc1: id(t.w * 0.97), K1: id(t.g * t.w * 0.97) });
  allOk(items);
  assert.match(byId(items, 'b').reason, /gain × ωc/);
});

test('B1 fails when ωc1 is entered in Hz, and when K1 is 30 % low; reasons never print the truth', () => {
  const b = benchB1(), t = truth(b);
  const items = check('B1', b, { wc1: id(t.w / (2 * Math.PI)), K1: id(t.g * 0.7) });
  failsWith(items, 'a', /looks like a frequency in Hz/);
  failsWith(items, 'b', /too low by about 30%/);
  const text = items.map(x => x.reason).join(' ');
  for (const v of [t.w, t.g, t.w / (2 * Math.PI)]) {
    for (const s of [v.toPrecision(3), v.toPrecision(4), String(+v.toPrecision(3)), String(+v.toPrecision(4))]) {
      assert.ok(!text.includes(s), `${s} in ${text}`);
    }
  }
});

test('B1 fails with the inductor load on, and on an active circuit', () => {
  const t = truth(benchB1()), ans = { wc1: id(t.w), K1: id(t.g) };
  const loaded = check('B1', load(benchB1(), 10e-3, 25), ans);
  failsWith(loaded, 'noload', /inductor load is connected/);
  failsWith(loaded, 'a', /Set-up first/);
  const active = check('B1', withParts(benchInput(), 'active_buffer', { R1: 10000, C: 10e-9 }), ans);
  failsWith(active, 'lpf', /passive first-order low-pass/);
});

test('B1 fails when the input is not 1 + 0.8 sin', () => {
  failsWith(check('B1', afg(benchB1(), 0, { offset: 0 }), {}), 'input', /offset is 0 V; the sheet's DC term is 1 V/);
});
