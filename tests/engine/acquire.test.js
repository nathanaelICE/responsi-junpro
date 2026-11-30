import test from 'node:test';
import assert from 'node:assert/strict';
import { acquire, findTrigger, pressRunStop, pressSingle, settle } from '../../app/engine/acquire.js';
import { measureTrace, measureAll, addMeasurement, removeAllMeasurements, MAX_MEASUREMENTS } from '../../app/engine/measure.js';
import { autoset, trigger50 } from '../../app/engine/autoset.js';
import { setAtten, VDIV_STEPS, TDIV_STEPS } from '../../app/engine/scope.js';
import { defaultBench, nodeSignals } from '../../app/engine/bench.js';
import { waveSignal } from '../../app/engine/signal.js';
import { close, half, afg, sheetA1, sheetB, withCircuit, scopeCh, scopeSet, probes } from './helpers.js';

/** Sheet A2 scope setup: CH1 on the AFG node, DC, 2 V/div, 0.5 ms/div. */
const a2 = (b = sheetA1()) => scopeSet(scopeCh(b, 0, { vdiv: 2 }), { tdiv: 0.5e-3 });
const m = (acq, kind, src = 0, src2 = 1) => measureTrace(acq, kind, src, src2).value;
const trig = (b, patch) => scopeSet(b, { trig: { ...b.scope.trig, ...patch } });

test('findTrigger: rising/falling crossing; null when level is outside or signal is DC', () => {
  const s = waveSignal({ wave: 'sine', freq: 1000, amp: 4, offset: 1.5, phase: 0 });
  close(findTrigger(s, 1.5, 'rise'), 0, 1e-9);
  close(findTrigger(s, 1.5, 'fall'), 0.5e-3, 1e-9);
  close(findTrigger(s, 3.5 - 1e-6, 'rise'), 0.25e-3, 2e-6);
  assert.equal(findTrigger(s, 9, 'rise'), null);
  assert.equal(findTrigger(waveSignal({ wave: 'dc', offset: 1 }), 0, 'rise'), null);
});

test("sheet A2: 1.5 + 2 sin(2000πt) → Max 3.5, Min −0.5, Pk-Pk 4, period 1 ms, Trig'd", () => {
  const acq = acquire(a2());
  assert.equal(acq.status, "Trig'd"); assert.equal(acq.triggered, true);
  close(m(acq, 'Max'), 3.5, 0.01); close(m(acq, 'Min'), -0.5, 0.01); close(m(acq, 'Pk-Pk'), 4, 0.01);
  close(m(acq, 'Period'), 1e-3, 1e-6); close(m(acq, 'Frequency'), 1000, 1);
  close(m(acq, 'Mean'), 1.5, 0.01); close(m(acq, 'RMS'), Math.sqrt(1.5 ** 2 + 2), 0.01);
  close(m(acq, 'Amplitude'), 4, 0.02); close(m(acq, 'Dutycycle'), 50, 0.5); close(m(acq, '+Width'), 0.5e-3, 2e-6);
  close(acq.trigFreq, 1000, 1e-9);
  assert.equal(acq.traces[1], null);
  // geometry: trigger (t = 0) at screen centre, point i at x = i·10/(npts−1), y in divisions
  close(acq.t0, -2.5e-3, 1e-15); close(acq.dt, 5e-3 / 999, 1e-15);
  close(acq.traces[0].y[0], acq.traces[0].v[0] / 2, 1e-12);
  assert.deepEqual(acq.markers.ground, [0, null]); close(acq.markers.trigLevel, 0, 0);
});

test('A3(a) AC coupling centres the signal', () => {
  const acq = acquire(scopeCh(a2(), 0, { coupling: 'ac' }));
  close(m(acq, 'Mean'), 0, 0.01); close(m(acq, 'Max'), 2, 0.01); close(m(acq, 'Min'), -2, 0.01);
});

test('A3(b) probe switch x10 with 1X setting reads one tenth; 10X restores it', () => {
  let b = probes(scopeCh(a2(), 0, { coupling: 'ac', vdiv: 0.2 }), { node: 'afg1', sw: 10 }, { node: 'afg2', sw: 1 });
  const acq = acquire(b);
  close(m(acq, 'Pk-Pk'), 0.4, 0.002); assert.equal(acq.traces[0].clipped, false);
  b = setAtten(b, 0, 10); // V/div becomes 2 V, trace size unchanged on screen
  close(m(acquire(b), 'Pk-Pk'), 4, 0.02);
  // forcing 200 mV/div with the 10X setting puts 20 div of signal on screen → clipped
  const clipped = acquire(scopeCh(b, 0, { vdiv: 0.2 }));
  assert.equal(clipped.traces[0].clipped, true); assert.equal(measureTrace(clipped, 'Pk-Pk', 0).clipped, true);
});

test('A4: CH2 = 1.5 + 2cos(2000πt + π/2) measures 180° from CH1 with Phase Sync', () => {
  let b = afg(a2(), 1, { amp: 4, offset: 1.5, phase: 180, on: true });
  b = { ...b, afg: { ...b.afg, phaseSync: 'sync' } };
  b = scopeCh(b, 1, { on: true, vdiv: 2 });
  const acq = acquire(b);
  close(Math.abs(m(acq, 'Phase', 0, 1)), 180, 0.5);
  // Independent: the hidden offset makes it something else
  const ind = acquire({ ...b, afg: { ...b.afg, phaseSync: 'independent', hiddenPhase: 90 } });
  close(m(ind, 'Phase', 0, 1), -90, 0.5);
});

test('Phase sign: a lagging RC output reads negative', () => {
  const fc = 1 / (2 * Math.PI * 10e3 * 10e-9);
  let b = withCircuit(sheetB(fc), 'rc_lpf', { R1: 10e3, C: 10e-9 });
  b = probes(b, { node: 'vin', sw: 10 }, { node: 'vout', sw: 10 });
  b = scopeSet(scopeCh(scopeCh(b, 0, { vdiv: 0.5 }), 1, { on: true, vdiv: 0.5 }), { tdiv: 0.2e-3, trig: { ...b.scope.trig, level: 0.1 } });
  b = setAtten(setAtten(b, 0, 10), 1, 10);
  close(m(acquire(b), 'Phase', 0, 1), -45, 1.5);
});

test('trigger level outside the signal: Normal → Trig? (no new trace), Auto → free-running trace', () => {
  const b = trig(a2(), { level: 9 });
  const auto = acquire(b, { rnd: () => 0.3 });
  assert.equal(auto.status, 'Auto'); assert.equal(auto.triggered, false); assert.ok(auto.traces[0]);
  close(m(auto, 'Pk-Pk'), 4, 0.01);
  assert.notDeepEqual(acquire(b, { rnd: () => 0.3 }).traces[0].v[0], acquire(b, { rnd: () => 0.7 }).traces[0].v[0]);
  const normal = acquire(trig(b, { mode: 'normal' }));
  assert.equal(normal.status, 'Trig?'); assert.equal(normal.traces, null); assert.equal(normal.trigFreq, null);
});

test('DC wave: never triggers; Auto shows the flat line at the level, measurements of time are null', () => {
  const b = scopeCh(afg(defaultBench(half), 0, { wave: 'dc', offset: 2, on: true }), 0, { vdiv: 1 });
  const acq = acquire(b, { rnd: half });
  assert.equal(acq.status, 'Auto'); close(m(acq, 'Mean'), 2, 1e-3); close(m(acq, 'Pk-Pk'), 0, 1e-12);
  assert.equal(m(acq, 'Frequency'), null); assert.equal(m(acq, 'Phase'), null);
  assert.equal(acquire(trig(b, { mode: 'normal' })).status, 'Trig?');
});

test('AFG output off shows 0 V; GND coupling shows 0 V; channel off has no trace', () => {
  const off = acquire(a2(defaultBench(half)), { rnd: half });
  close(m(off, 'Max'), 0, 1e-12); assert.equal(off.status, 'Auto');
  const gnd = acquire(scopeCh(a2(), 0, { coupling: 'gnd' }), { rnd: half });
  close(m(gnd, 'Max'), 0, 1e-12); close(m(gnd, 'Min'), 0, 1e-12);
  const chOff = acquire(scopeCh(a2(), 0, { on: false }));
  assert.equal(chOff.traces[0], null); assert.equal(chOff.status, "Trig'd"); // trigger still sees CH1's input
  assert.deepEqual(measureTrace(chOff, 'Max', 0), { value: null, unit: 'V', clipped: false });
});

test('vertical position shifts the trace and the ground marker; samples beyond ±5 div clip', () => {
  const acq = acquire(scopeCh(a2(), 0, { pos: 1 }));
  assert.deepEqual(acq.markers.ground, [1, null]);
  close(Math.max(...acq.traces[0].y), 1 + 3.5 / 2, 0.01);
  close(m(acq, 'Max'), 3.5, 0.01); // volts are unchanged by position
  const hi = acquire(scopeCh(a2(), 0, { pos: 4 }));
  assert.equal(hi.traces[0].clipped, true); close(m(hi, 'Max'), 2, 1e-9); // (5 − 4) div × 2 V
});

test('Run/Stop freezes the screen; changes to the AFG are not seen until Run', () => {
  let b = pressRunStop(a2(), half);
  assert.equal(b.scope.acq.state, 'stop');
  assert.deepEqual(JSON.parse(JSON.stringify(b)), b); // frozen record is serialisable
  b = afg(b, 0, { amp: 2 });
  const stopped = acquire(b);
  assert.equal(stopped.status, 'Stop'); close(m(stopped, 'Pk-Pk'), 4, 0.01);
  close(m(acquire(scopeCh(b, 0, { vdiv: 1 })), 'Pk-Pk'), 4, 0.01); // rescaling a stopped trace
  b = pressRunStop(b, half);
  assert.equal(b.scope.acq.state, 'run'); close(m(acquire(b), 'Pk-Pk'), 2, 0.01);
});

test('Single: waits (Trig?) until the trigger condition is met, then stops', () => {
  let b = pressSingle(trig(a2(), { level: 9 }));
  assert.equal(b.scope.acq.state, 'single'); assert.equal(acquire(b).status, 'Trig?');
  assert.equal(settle(b), b);
  b = settle(trig(b, { level: 1.5 }));
  assert.equal(b.scope.acq.state, 'stop'); assert.equal(acquire(b).status, 'Stop');
  close(m(acquire(b), 'Max'), 3.5, 0.01);
  const now = pressSingle(a2());
  assert.equal(now.scope.acq.state, 'stop');
});

test('measurement list: up to eight, Remove All, measureAll', () => {
  let b = a2();
  for (let i = 0; i < 10; i++) b = addMeasurement(b, 'Max', 0);
  assert.equal(b.scope.measure.length, MAX_MEASUREMENTS);
  b = removeAllMeasurements(b); assert.deepEqual(b.scope.measure, []);
  b = addMeasurement(addMeasurement(b, 'Pk-Pk', 0), 'Phase', 0, 1);
  assert.deepEqual(b.scope.measure, [{ kind: 'Pk-Pk', src: 0 }, { kind: 'Phase', src: 0, src2: 1 }]);
  const r = measureAll(b, acquire(b));
  close(r[0].value, 4, 0.01); assert.equal(r[0].unit, 'V'); assert.equal(r[1].value, null);
  assert.throws(() => addMeasurement(b, 'Area', 0), RangeError);
});

test('square wave: Amplitude uses the flat top, Dutycycle and +Width follow the duty setting', () => {
  const b = afg(a2(), 0, { wave: 'square', duty: 25, offset: 0 });
  const acq = acquire(trig(b, { level: 0 }));
  close(m(acq, 'Dutycycle'), 25, 1); close(m(acq, '+Width'), 0.25e-3, 1e-5);
  close(m(acq, 'Amplitude'), 4, 0.1);
});

test('Autoset: fits V/div and time/div, sets trigger 50 %, never turns channels on', () => {
  let b = scopeSet(scopeCh(sheetA1(), 0, { vdiv: 0.01, pos: 2 }), { tdiv: 1, hpos: 1e-3 });
  const r = autoset(b);
  assert.equal(r.ok, true);
  const s = r.bench.scope;
  assert.ok(VDIV_STEPS.includes(s.ch[0].vdiv)); assert.equal(s.ch[0].vdiv, 1); assert.equal(s.ch[0].pos, 0);
  assert.ok(TDIV_STEPS.includes(s.tdiv)); assert.equal(s.tdiv, 0.5e-3); assert.equal(s.hpos, 0);
  close(s.trig.level, 1.5, 0.01); assert.equal(s.trig.src, 0);
  assert.equal(s.ch[1].on, false);
  assert.equal(acquire(r.bench).status, "Trig'd");
});

test('Autoset fails below 20 Hz, below 10 mV, and with no channel on (bench unchanged)', () => {
  const slow = afg(sheetA1(), 0, { freq: 10 });
  const r = autoset(slow); assert.equal(r.ok, false); assert.equal(r.bench, slow); assert.match(r.reason, /20 Hz/);
  assert.match(autoset(afg(sheetA1(), 0, { amp: 0.005, offset: 0 })).reason, /10 mV/);
  assert.match(autoset(afg(defaultBench(half), 0, { wave: 'dc', on: true })).reason, /20 Hz/);
  assert.match(autoset(scopeCh(sheetA1(), 0, { on: false })).reason, /no channel/);
});

test('trigger 50% key', () => {
  close(trigger50(a2()).scope.trig.level, 1.5, 0.01);
});

test('performance: node signals + acquisition of two square-wave channels at 1000 points < 5 ms', () => {
  let b = withCircuit(afg(sheetB(1000), 0, { wave: 'square' }), 'rc_lpf', { R1: 10e3, C: 10e-9 });
  b = probes(scopeCh(b, 1, { on: true }), { node: 'vin', sw: 1 }, { node: 'vout', sw: 1 });
  b = scopeSet(b, { tdiv: 0.2e-3 });
  const run = () => { const { nodes } = nodeSignals(b); return acquire(b, { nodes }); };
  for (let i = 0; i < 20; i++) run();
  const n = 100, t = performance.now();
  for (let i = 0; i < n; i++) run();
  const ms = (performance.now() - t) / n;
  console.log(`# full recompute: ${ms.toFixed(3)} ms`);
  assert.ok(ms < 5, `${ms} ms`);
  // worst case: clipped op-amp output with a current-limited load
  let w = withCircuit(afg(sheetB(1000), 0, { wave: 'square' }), 'active_buffer', { R1: 10e3, C: 10e-9 }, { load: { on: true, L: 10e-3, r: 25 } });
  w = probes(scopeCh(w, 1, { on: true }), { node: 'vin', sw: 1 }, { node: 'vout', sw: 1 });
  const runW = () => { const { nodes } = nodeSignals(w); return acquire(w, { nodes }); };
  for (let i = 0; i < 20; i++) runW();
  const t2 = performance.now();
  for (let i = 0; i < n; i++) runW();
  const ms2 = (performance.now() - t2) / n;
  console.log(`# worst case (clip + current limit): ${ms2.toFixed(3)} ms`);
  assert.ok(ms2 < 5, `${ms2} ms`);
});
