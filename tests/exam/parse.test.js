import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNum, parseNums, parseList } from '../../app/exam/index.js';

test('parseNum reads decimal commas, SI prefixes, 4k7, exponents and trailing units', () => {
  const cases = [
    ['0,5', 0.5], ['0.5', 0.5], ['1.000,5', 1000.5], ['1,000.5', 1000.5],['10k', 1e4], ['4k7', 4700], ['4,7k', 4700], ['2M', 2e6],
    ['2m', 2e-3], ['1.2n', 1.2e-9], ['2e4', 2e4], ['1,99E4', 19900], ['9984 rad/s', 9984], ['10 kΩ', 1e4],
    ['−5', -5], ['-5 V', -5], ['±5', 5], ['12,5%', 12.5], ['-84°', -84], ['1 kHz', 1000],
  ];
  for (const [s, v] of cases) assert.ok(Math.abs(parseNum(s) - v) <= 1e-12 * Math.abs(v), `${s} → ${parseNum(s)} (want ${v})`);
  for (const s of ['', '  ', 'abc', '2e', '1.2.3', null, undefined, '5 N']) assert.equal(parseNum(s), null, String(s));
});

test('parseList splits resistor lists but keeps decimal commas', () => {
  assert.deepEqual(parseList('10k 10k').values, [1e4, 1e4]);
  assert.deepEqual(parseList('10k, 4,7k; 1M').values, [1e4, 4700, 1e6]);
  assert.deepEqual(parseList('10k,47k').values, [1e4, 47e3]);
  assert.deepEqual(parseList('10000,4700').values, [1e4, 4700]);
  assert.deepEqual(parseList('10k dan 4k7').values, [1e4, 4700]);
  assert.deepEqual(parseList('10k foo').bad, ['foo']);
});

test('parseNums gives both readings of ambiguous Indonesian/English strings, Indonesian first', () => {
  assert.deepEqual(parseNums('10.000'), [10000, 10]);
  assert.deepEqual(parseNums('9.984 rad/s'), [9984, 9.984]);
  assert.deepEqual(parseNums('1,500'), [1.5, 1500]);
  assert.deepEqual(parseNums('1,5'), [1.5]);
  assert.deepEqual(parseNums('0.500'), [0.5]);
  assert.deepEqual(parseNums('1.000.000'), [1e6]);
  assert.deepEqual(parseNums('1.000,5'), [1000.5]);
  assert.deepEqual(parseNums('abc'), []);
  assert.equal(parseNum('10.000'), 10000);
  assert.deepEqual(parseList('10.000 4.700').cands, [[10000, 10], [4700, 4.7]]);
});
