import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchB1, benchInput, withParts, load, afg, probe, id, byId, allOk, failsWith } from './helpers.js';

const truth = b => ({ w: E.truthCutoff(b).w, g: Math.abs(E.truthGain(b)) });

test('B1 passes with measured ωc1 and K1 (plain gain) within 10 %', () => {
  const b = benchB1(), t = truth(b);
  const items = check('B1', b, { wc1: id(t.w * 1.06), K1: id(t.g * 0.95) });
  allOk(items);
  assert.match(byId(items, 'b').reason, /plain gain/);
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
  failsWith(items, 'b', /far off \(too low\)/);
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

// ---- review fixes: I3 (one K definition), I5 (no percentages), I6 (Indonesian numbers)
test('B1 K1 fails when it uses a different K definition from K3/K4 already entered', () => {
  const b = benchB1(), t = truth(b);
  const items = check('B1', b, { wc1: id(t.w), K1: id(t.g), K3: '10000', wc3: '20000' });
  failsWith(items, 'b', /K1 is entered as the plain gain vo\/vi but K3 is gain × ωc .*one definition for every K/);
});

test('B1 reasons give only a direction and a coarse band, never a percentage', () => {
  const b = benchB1(), t = truth(b);
  const items = check('B1', b, { wc1: id(t.w * 1.2), K1: id(t.g * 0.5) });
  failsWith(items, 'a', /^ωc1 is slightly too high \(tolerance 10%\)$/);
  failsWith(items, 'b', /far off \(too low\)/);
  for (const it of items) assert.doesNotMatch(it.reason.replace(/tolerance \d+%/g, ''), /\d+\s*%/, it.reason);
});

test('B1 reads Indonesian digit grouping ("9.984") and decimal commas, trying both readings', () => {
  const b = benchB1(), t = truth(b);
  const grouped = Math.round(t.w).toString().replace(/(\d)(?=(\d{3})+$)/g, '$1.'); // e.g. "9.984"
  const items = check('B1', b, { wc1: grouped, K1: id(t.g) });
  assert.equal(byId(items, 'a').ok, true, byId(items, 'a').reason);
  assert.match(byId(items, 'a').reason, /read ".*" as/);
  // an English decimal in the same shape still works where that is the sensible reading
  assert.equal(byId(check('B1', b, { wc1: id(t.w), K1: '0.990' }), 'b').ok, true);
});

// ---- final review I2: wrong K measured too close to the cut-off gets the low-frequency hint
test('B1 K1 measured at 1 kHz (near the cut-off) fails with "measure far below ωc"; at 50 Hz a wrong K1 gets no such hint', () => {
  const b = benchB1(), t = truth(b);
  const hi = check('B1', b, { wc1: id(t.w), K1: id(E.truthTransfer(b, 1000).mag) });
  failsWith(hi, 'b', /Measure K as the low-frequency gain: set the AFG to a frequency far below ωc/);
  assert.doesNotMatch(byId(hi, 'b').reason, /\d+ ?Hz/);
  const lo = withParts(benchInput(50), 'rc_lpf', { R1: 10000, C: 10e-9 });
  const r = byId(check('B1', lo, { wc1: id(truth(lo).w), K1: '0,7' }), 'b');
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.reason, /far below ωc/);
});

// ---- final review m3: probe switch vs attenuation setting on the channels used
test('B1 set-up fails when the vout probe is on x10 with the setting at 1X, and names the channel', () => {
  const b = probe(benchB1(), 1, { sw: 10 });
  failsWith(check('B1', b, {}), 'probe', /CH2 probe \(on vout\) is switched to x10 but its Probe attenuation setting is 1X.*CH2 → Probe → Attenuation to 10X/);
  const v = probe(benchB1(), 0, { sw: 10 });
  failsWith(check('B1', v, {}), 'probe', /CH1 probe \(on vin\) is switched to x10/);
  assert.equal(byId(check('B1', E.setAtten(probe(benchB1(), 1, { sw: 10 }), 1, 10), {}), 'probe').ok, true);
});
