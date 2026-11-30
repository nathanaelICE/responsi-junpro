import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchA2, coupling, vdivTo, probe, byId, failsWith } from './helpers.js';

const a = () => coupling(benchA2(), 0, 'ac');                          // AC, x1, 1X, 2 V/div
const b = () => vdivTo(probe(a(), 0, { sw: 10 }), 0, 0.2);             // AC, x10, 1X, 200 mV/div

test('A3 (a) and (b) each pass in their own set-up', () => {
  const ia = check('A3', a(), {}), ib = check('A3', b(), {});
  for (const id of ['afg', 'probe', 'ac', 'a']) assert.equal(byId(ia, id).ok, true, id);
  for (const id of ['afg', 'probe', 'ac', 'b']) assert.equal(byId(ib, id).ok, true, id);
  assert.equal(byId(ia, 'b').ok, false);
  assert.equal(byId(ib, 'a').ok, false);
});

test('A3 fails with DC coupling', () => {
  const items = check('A3', benchA2(), {});
  failsWith(items, 'ac', /CH1 coupling is DC; the sheet asks for AC/);
  failsWith(items, 'a', /coupling is not AC/);
});

test('A3 (b) fails when the 10X setting undoes the x10 probe', () => {
  const x = E.setAtten(probe(a(), 0, { sw: 10 }), 0, 10);
  failsWith(check('A3', vdivTo(x, 0, 0.2), {}), 'b', /attenuation setting is 10X/);
});

test('A3 (b) fails at 200 mV/div with the probe still on x1', () => {
  failsWith(check('A3', vdivTo(a(), 0, 0.2), {}), 'b', /probe switch is x1; "attenuasi 10 kali" is the x10 position/);
});

// ---- final review m1: A3 needs a steady (triggered) trace
test('A3 (b) fails while the trace free-runs after Autoset left the trigger level at 1.5 V', () => {
  const r = E.autoset(benchA2());
  const x = E.settle(coupling(vdivTo(probe(r.bench, 0, { sw: 10 }), 0, 0.2), 0, 'ac'));
  failsWith(check('A3', x, {}), 'b', /not steady: the trace is free-running \(status Auto.*50% key/);
  const fixed = E.settle(E.trigger50(x));
  assert.equal(byId(check('A3', fixed, {}), 'b').ok, true, byId(check('A3', fixed, {}), 'b').reason);
});
