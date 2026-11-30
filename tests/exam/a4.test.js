import test from 'node:test';
import { check, E, benchA4, cursorTo, cursorMode, hUnit, allOk, failsWith } from './helpers.js';

test('A4 passes: CH2 at 180°, Phase Sync, ° calibrated over one period, cursors 180° apart', () => {
  allOk(check('A4', benchA4(), {}));
});

test('A4 fails with Phase Sync left on Independent', () => {
  failsWith(check('A4', benchA4({ sync: false }), {}), 'sync', /Phase Sync is Independent/);
});

test('A4 fails when CH2 phase is typed as 90° (cos not rewritten as a sine)', () => {
  const items = check('A4', benchA4({ ch2Phase: 90 }), {});
  failsWith(items, 'afg2', /CH2 phase is 90°.*rewrite/);
  failsWith(items, 'sync', /not 180° apart/);
});

test('A4 fails when the 100 % reference is not one period, and when the cursor reads 90°', () => {
  let b = benchA4();
  b = cursorTo(b, '2', 7);           // 4 div = 0.8 ms
  b = E.cursorSetAs100(b);
  failsWith(check('A4', b, {}), 'a.ref', /spans 800 µs; one period of v1 is 1 ms/);
  failsWith(check('A4', cursorTo(benchA4(), '2', 4.25), {}), 'b', /Cursor Δ reads 90°/);
});

test('A4 fails without the ° unit or with V cursors', () => {
  failsWith(check('A4', hUnit(benchA4(), 's'), {}), 'a.unit', /H Unit is S/);
  failsWith(check('A4', cursorMode(benchA4(), 'v'), {}), 'b', /Use the H Cursor/);
});
