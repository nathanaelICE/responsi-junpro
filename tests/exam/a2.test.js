import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchA2, benchA2V, benchA2H, coupling, vdivTo, tdivTo, cursorTo, cursorMode, patchCh, afg, allOk, byId, failsWith } from './helpers.js';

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

// ---- review fixes: I1 (sensible display), M7 (soft-key names), cursor source
test('A2 (a) fails when less than one period or far more than five are on screen', () => {
  failsWith(check('A2', tdivTo(benchA2V(), 10e-6), {}), 'a', /Less than a whole period on screen at 10 µs\/div/);
  failsWith(check('A2', tdivTo(benchA2V(), 50e-3), {}), 'a', /periods crowd the screen at 50 ms\/div/);
});

test('A2 (a) fails when the trace runs off the screen (CH1 position +3.5 div)', () => {
  failsWith(check('A2', E.settle(patchCh(benchA2V(), 0, { pos: 3.5 })), {}), 'a', /top of the CH1 trace is off the screen/);
  failsWith(check('A2', E.settle(patchCh(benchA2V(), 0, { pos: -3.9 })), {}), 'a', /bottom of the CH1 trace is off the screen/);
});

test('A2 cursor reasons name the H Cursor / V Cursor soft keys; cursor source CH2 fails (b)', () => {
  const off = check('A2', cursorMode(benchA2V(), 'off'), {});
  failsWith(off, 'b.max', /V Cursor soft key \(two horizontal voltage lines\)/);
  failsWith(off, 'c', /H Cursor soft key \(two vertical time lines\)/);
  failsWith(check('A2', benchA2H(), {}), 'b.max', /These are H Cursors \(vertical time lines\); press the V Cursor soft key/);
  failsWith(check('A2', benchA2V(), {}), 'c', /These are V Cursors \(horizontal voltage lines\); the period needs the H Cursor soft key/);
  const b = benchA2V();
  const src2 = { ...b, scope: { ...b.scope, cursor: { ...b.scope.cursor, src: 1 } } };
  failsWith(check('A2', src2, {}), 'b.max', /cursor source is CH2; read CH1 \(press the CH1 key, or Cursor menu → Source\)/);
});

// ---- final review m2: Autoset's own result passes A2 (a)
test('A2 (a) passes on Autoset\'s result (5 periods at 1 kHz, also at 1000.5 Hz) after setting 2 V/div', () => {
  for (const f of [1000, 1000.5]) {
    const r = E.autoset(afg(benchA2(), 0, { freq: f }));
    assert.ok(r.ok);
    const b = E.settle(vdivTo(r.bench, 0, 2));
    assert.equal(byId(check('A2', b, {}), 'a').ok, true, `f = ${f}`);
  }
  failsWith(check('A2', tdivTo(benchA2V(), 1e-3), {}), 'a', /^More than 6 periods crowd the screen at 1 ms\/div; turn TIME\/DIV \(SCALE\) down/);
});
