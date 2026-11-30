import test from 'node:test';
import assert from 'node:assert/strict';
import { check, E, benchC1, benchInput, withParts, load, afg, id, byId, allOk, failsWith } from './helpers.js';

const C1ANS = { wc3: '20000', K3: '0,5' };
/** Active divider with a 10 mH / 1 kΩ load (op-amp not current-limited), AFG at 10·fc4. */
function setup() {
  let b = load(benchC1(), 10e-3, 1000);
  const c = E.truthCutoff(b);
  b = afg(b, 0, { freq: 10 * c.f });
  const H = E.truthTransfer(b, 10 * c.f);
  const wc4 = c.w * 1.02, K4 = c.gain0 * 0.99;
  const ans = {
    ...C1ANS, wc4: id(wc4), K4: id(K4),
    dK_C: id((Math.abs(K4 - 0.5) / 0.5) * 100), dW_C: id((Math.abs(wc4 - 20000) / 20000) * 100),
    fK_C: 'Rout op-amp', fW_C: 'arus beban', g10: id(H.mag * 1.1), ph10: id(H.phaseDeg + 4),
  };
  return { b, ans, H };
}

test('C2–C4 pass with consistent numbers and vo/vi, phase at 10·ωc4', () => {
  const { b, ans } = setup();
  allOk(check('C2–C4', b, ans));
});

test('C4 accepts a lag written as a positive angle, with a note on the sign', () => {
  const { b, ans, H } = setup();
  const it = byId(check('C4', b, { ...ans, ph10: id(-H.phaseDeg) }), '4p');
  assert.equal(it.ok, true);
  assert.match(it.reason, /sign flipped.*negative \(vo lags vi\)/);
});

test('C4 fails on a 30° phase error and on vout/vin given in dB', () => {
  const { b, ans, H } = setup();
  const items = check('C2', b, { ...ans, ph10: id(H.phaseDeg - 30), g10: id(20 * Math.log10(H.mag)) });
  failsWith(items, '4p', /About 30° too low/);
  failsWith(items, '4g', /looks like dB/);
});

test('C4 fails when the AFG is not at 10·ωc4; C2 fails without the load', () => {
  const { b, ans } = setup();
  failsWith(check('C2', afg(b, 0, { freq: 1000 }), ans), '4f', /10 × your ωc4 is/);
  failsWith(check('C2', benchC1(), ans), 'load', /not connected/);
});

test('C2 with the default 25 Ω inductor: op-amp current-limited, ωc4/K4 accepted and the reason says why', () => {
  const b = load(benchC1(), 10e-3, 25);
  const it = byId(check('C2', b, { ...C1ANS, wc4: '21000', K4: '0,4' }), '2a');
  assert.equal(it.ok, true);
  assert.match(it.reason, /current-limited/);
});

test('C4 with a current-limited output compares with the scope Pk-Pk ratio / edge phase, not the linear values', () => {
  // follower driving 10 mH / 25 Ω at 100 Hz: the op-amp current-limits (engine: Pk-Pk ratio ≈ 0.36, edge phase ≈ +36°)
  let b = load(withParts(benchInput(), 'active_buffer', { R1: 10000, C: 10e-9 }), 10e-3, 25);
  b = afg(b, 0, { freq: 100 });
  const L = E.truthLargeSignal(b), lin = E.truthTransfer(b, 100);
  assert.ok(L.currentLimited);
  const ans = { wc4: '62,8', g10: id(L.ppRatio), ph10: id(L.edgePhaseDeg) };
  const ok = check('C4', b, ans);
  assert.equal(byId(ok, '4g').ok, true);
  assert.equal(byId(ok, '4p').ok, true);
  // the linear (small-signal) answers do not describe the distorted screen
  const bad = check('C4', b, { ...ans, g10: id(lin.mag), ph10: id(L.edgePhaseDeg + 30) });
  failsWith(bad, '4g', /too high by about \d+% .*distorted/);
  failsWith(bad, '4p', /About 30° too high/);
});
