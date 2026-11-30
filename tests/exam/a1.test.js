import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchA1, afg, half, allOk, failsWith } from './helpers.js';

test('A1 passes with CH1 = 1.5 + 2 sin(2000πt), output on, HighZ', () => {
  allOk(check('A1', benchA1(), {}));
});

test('A1 fails when the amplitude is typed as the peak (2 Vpp) and says why', () => {
  const items = check('A1', afg(benchA1(), 0, { amp: 2 }), {});
  failsWith(items, 'c', /2 Vpp.*peak-to-peak/);
  assert.ok(items.filter(x => x.id !== 'c').every(x => x.ok));
});

test('A1 fails on a square wave, a phase and a 50 Ω load', () => {
  let b = afg(benchA1(), 0, { wave: 'square', phase: 90, load: 50 });
  const items = check('A1', b, {});
  failsWith(items, 'a', /Square; the sheet asks for a sine/);
  failsWith(items, 'e', /phase is 90°/);
  failsWith(items, 'out', /Load is 50 Ω/);
});

test('A1 fails with the output off (factory state)', () => {
  const items = check('A1', E.defaultBench(half), {});
  failsWith(items, 'out', /output is off/);
  failsWith(items, 'c', /100 mVpp/);
  failsWith(items, 'd', /offset is 0 V/);
});
