import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as E from '../../app/engine/index.js';

const dir = new URL('../../app/engine/', import.meta.url);

test('engine files are pure: no window/document/localStorage, no Math.random outside rnd defaults', () => {
  for (const f of readdirSync(dir).filter(n => n.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(src, /\b(window|document|localStorage|navigator)\s*[.[]/, f);
    for (const line of src.split('\n').filter(l => l.includes('Math.random'))) {
      assert.match(line, /rnd = Math\.random/, `${f}: ${line.trim()}`);
    }
  }
});

test('index re-exports the documented API', () => {
  const names = [
    'defaultBench', 'nodeSignals', 'acquire', 'measureAll', 'cursorReadout', 'autoset', 'scopeDefault', 'afgPreset',
    'afgSet', 'afgToggleOutput', 'setPart', 'redrawKit', 'cycleCoupling', 'stepVdiv', 'stepTdiv', 'stepAtten', 'setAtten',
    'pressRunStop', 'pressSingle', 'settle', 'trigger50', 'pressCursorKey', 'cursorSelectNext', 'cursorMove',
    'cycleHUnit', 'cycleVUnit', 'cursorSetAs100', 'addMeasurement', 'removeAllMeasurements', 'truthGain',
    'truthCutoff', 'truthPhase', 'truthTransfer',
  ];
  for (const n of names) assert.equal(typeof E[n], 'function', n);
  assert.equal(E.DIV_X, 10); assert.equal(E.DIV_Y, 8);
});

test('a whole bench survives a JSON round trip mid-session (localStorage)', () => {
  let b = E.defaultBench(() => 0.5);
  b = E.afgSet(b, 0, 'on', true, () => 0.5);
  b = E.pressRunStop(b, () => 0.5);
  const back = JSON.parse(JSON.stringify(b));
  assert.deepEqual(back, b);
  assert.deepEqual(E.acquire(back).traces[0].v, E.acquire(b).traces[0].v);
});
