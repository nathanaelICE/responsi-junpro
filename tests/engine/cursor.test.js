import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pressCursorKey, cursorSelectNext, cursorMove, cycleHUnit, cycleVUnit, cursorSetAs100, cursorReadout,
  cursorTimes, cursorVolts,
} from '../../app/engine/cursor.js';
import { acquire } from '../../app/engine/acquire.js';
import { close, sheetA1, scopeCh, scopeSet } from './helpers.js';

// sheet A2 setup, triggered on the rising mid-crossing (1.5 V) so t = 0 sits at screen centre
const a2 = () => { const b = scopeCh(sheetA1(), 0, { vdiv: 2 }); return scopeSet(b, { tdiv: 0.5e-3, trig: { ...b.scope.trig, level: 1.5 } }); };
const setCursor = (b, patch) => scopeSet(b, { cursor: { ...b.scope.cursor, ...patch } });

test('Cursor key: once → H, twice → V, third → off; Select cycles 1 → 2 → both', () => {
  let b = a2();
  const modes = [];
  for (let i = 0; i < 3; i++) { b = pressCursorKey(b); modes.push(b.scope.cursor.mode); }
  assert.deepEqual(modes, ['h', 'v', 'off']);
  const sels = [];
  for (let i = 0; i < 3; i++) { b = cursorSelectNext(b); sels.push(b.scope.cursor.sel); }
  assert.deepEqual(sels, ['2', 'both', '1']);
});

test('VARIABLE moves the selected cursor(s), clamped to the screen; nothing when off', () => {
  let b = pressCursorKey(a2()); // H, sel 1, h = [3, 7]
  b = cursorMove(b, 1); assert.deepEqual(b.scope.cursor.h, [4, 7]);
  b = cursorMove(cursorSelectNext(cursorSelectNext(b)), 5); assert.deepEqual(b.scope.cursor.h, [9, 10]);
  b = pressCursorKey(b); // V, v = [2, −2]
  b = cursorMove(b, 3); assert.deepEqual(b.scope.cursor.v, [4, 1]);
  const off = setCursor(b, { mode: 'off' });
  assert.equal(cursorMove(off, 1), off);
});

test('units cycle: H S → Hz → % → ° → S; V Base → % → Base', () => {
  let b = a2(); const hu = [];
  for (let i = 0; i < 4; i++) { b = cycleHUnit(b); hu.push(b.scope.cursor.hUnit); }
  assert.deepEqual(hu, ['hz', '%', 'deg', 's']);
  b = cycleVUnit(b); assert.equal(b.scope.cursor.vUnit, '%'); b = cycleVUnit(b); assert.equal(b.scope.cursor.vUnit, 'base');
});

test('sheet A2: V cursors on max and min read 3.5 V, −0.5 V, Δ −4 V', () => {
  const b = setCursor(a2(), { mode: 'v', v: [1.75, -0.25] });
  const r = cursorReadout(b, acquire(b));
  assert.equal(r.mode, 'v');
  close(r.volts[0], 3.5, 1e-12); close(r.volts[1], -0.5, 1e-12); close(r.dv, -4, 1e-12);
  assert.deepEqual(r.reading, { c1: r.volts[0], c2: r.volts[1], delta: r.dv });
  // vertical position moves the zero: same cursor divisions now read 2 V lower
  close(cursorVolts(scopeCh(b, 0, { pos: 1 }))[0], 1.5, 1e-12);
});

test('sheet A2: H cursors one period apart → Δt 1 ms, 1/Δt 1 kHz, voltages taken from the trace', () => {
  let b = setCursor(a2(), { mode: 'h', h: [5, 7] }); // trigger point (t = 0) is at x = 5
  const acq = acquire(b);
  let r = cursorReadout(b, acq);
  close(r.t[0], 0, 1e-15); close(r.t[1], 1e-3, 1e-15); close(r.dt, 1e-3, 1e-15);
  close(r.volts[0], 1.5, 0.01); close(r.volts[1], 1.5, 0.01); close(r.dv, 0, 0.01);
  b = cycleHUnit(b); r = cursorReadout(b, acq);
  assert.equal(r.unit, 'hz'); close(r.reading.delta, 1000, 1e-9);
  assert.equal(cursorReadout(b, { traces: null }).volts[0], null);
  close(cursorTimes(scopeSet(b, { hpos: 1e-3 }))[0], 1e-3, 1e-15);
});

test('sheet A4: Set Cursor Positions As 100% over one period, then half a period reads 180°', () => {
  let b = setCursor(a2(), { mode: 'h', h: [3, 5] }); // 2 div = 1 ms = one period
  close(cursorReadout(b, null).reading.delta, 1e-3, 1e-15);
  b = cursorSetAs100(b);
  close(b.scope.cursor.ref.h[0], -1e-3, 1e-15); close(b.scope.cursor.ref.h[1], 0, 1e-15);
  b = cycleHUnit(cycleHUnit(cycleHUnit(b))); // → °
  b = setCursor(b, { h: [3, 4] });
  const r = cursorReadout(b, acquire(b));
  assert.equal(r.unit, 'deg'); close(r.reading.delta, 180, 1e-9); close(r.reading.c1, 0, 1e-9);
  b = cycleHUnit(cycleHUnit(cycleHUnit(b))); // ° → S → Hz → %
  assert.equal(b.scope.cursor.hUnit, '%'); close(cursorReadout(b, null).reading.delta, 50, 1e-9);
  // reference is physical: changing time/div does not change the 100 % span
  close(scopeSet(b, { tdiv: 0.2e-3 }).scope.cursor.ref.h[1] - b.scope.cursor.ref.h[0], 1e-3, 1e-15);
});

test('% / ° readings are null until a 100 % reference is set; V % uses the V reference', () => {
  let b = setCursor(a2(), { mode: 'h', hUnit: 'deg' });
  assert.equal(cursorReadout(b, null).reading, null);
  b = setCursor(b, { mode: 'v', v: [1.75, -0.25], vUnit: '%' });
  assert.equal(cursorReadout(b, null).reading, null);
  b = cursorSetAs100(b);
  b = setCursor(b, { v: [1.75, 0.75] });
  close(cursorReadout(b, null).reading.delta, 50, 1e-9);
  assert.equal(cursorReadout(setCursor(b, { mode: 'off' }), null), null);
});
