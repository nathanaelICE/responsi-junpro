import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchA2, benchA2V, benchA2H, coupling, vdivTo, cursorTo, patchCh, allOk, byId, failsWith } from './helpers.js';

test('A2 passes: V cursors on max/min, then H cursors one period apart (each paraf earned in its own state)', () => {
  const v = check('A2', benchA2V(), {}), h = check('A2', benchA2H(), {});
  allOk(v.filter(x => x.id !== 'c'));
  allOk(h.filter(x => !x.id.startsWith('b.')));
  assert.deepEqual(v.map(x => x.id), h.map(x => x.id));
  // together they cover every item
  assert.ok(v.every((x, i) => x.ok || h[i].ok));
});

test('A2 fails with AC coupling: coupling item and the cursor items say so', () => {
  const items = check('A2', coupling(benchA2V(), 0, 'ac'), {});
  failsWith(items, 'dc', /CH1 coupling is AC; the sheet asks for DC/);
  failsWith(items, 'b.max', /Set-up first: CH1 coupling is AC/);
});

test('A2 fails at 1 V/div and with a misplaced max cursor', () => {
  failsWith(check('A2', vdivTo(benchA2V(), 0, 1), {}), 'vdiv', /1 V\/div; the sheet asks for 2 V\/div/);
  const off = cursorTo(benchA2V(), '1', 2.0); // 4.0 V instead of 3.5 V
  const items = check('A2', off, {});
  failsWith(items, 'b.max', /0\.5 V above the maximum/);
  failsWith(items, 'b.pp', /ΔV = 4\.5 V/);
  assert.equal(byId(items, 'b.min').ok, true);
});

test('A2 fails when the trace is not triggered (level above the signal) and when the period is wrong', () => {
  let b = { ...benchA2H(), scope: { ...benchA2H().scope, trig: { ...benchA2H().scope.trig, level: 6 } } };
  failsWith(check('A2', E.settle(b), {}), 'a', /free-running \(status Auto/);
  failsWith(check('A2', cursorTo(benchA2H(), '2', 7), {}), 'c', /Δt = 800 µs; the H cursors should be one period \(1 ms\) apart/);
});

test('A2 fails with CH1 off', () => {
  failsWith(check('A2', patchCh(benchA2(), 0, { on: false }), {}), 'probe', /CH1 is off/);
});
