// Automatic measurements (Measure key) on the acquired screen record.

import { withScope } from './scope.js';
import { wrapDeg } from './truth.js';

/** Measurement kinds (manual names) and their units. */
export const MEASUREMENTS = {
  'Pk-Pk': 'V', Max: 'V', Min: 'V', Amplitude: 'V', Mean: 'V', RMS: 'V',
  Frequency: 'Hz', Period: 's', Dutycycle: '%', '+Width': 's', Phase: '°',
};
export const MAX_MEASUREMENTS = 8;

/** Measure → Add Measurement. Ignored (same bench returned) when eight are already shown. */
export function addMeasurement(bench, kind, src = 0, src2 = 1) {
  if (!(kind in MEASUREMENTS)) throw new RangeError(`unknown measurement ${kind}`);
  const list = bench.scope.measure;
  if (list.length >= MAX_MEASUREMENTS) return bench;
  return withScope(bench, { measure: [...list, kind === 'Phase' ? { kind, src, src2 } : { kind, src }] });
}
export const removeMeasurement = (bench, index) => withScope(bench, { measure: bench.scope.measure.filter((_, i) => i !== index) });
/** Measure → Remove Measurement → Remove All. */
export const removeAllMeasurements = bench => withScope(bench, { measure: [] });

function levels(v) {
  let min = Infinity, max = -Infinity, s = 0, s2 = 0;
  for (const x of v) { if (x < min) min = x; if (x > max) max = x; s += x; s2 += x * x; }
  return { min, max, mean: s / v.length, rms: Math.sqrt(s2 / v.length) };
}

/** High/Low "Auto": histogram mode when the top/bottom is flat (pulses), else Max/Min. */
function highLow(v, min, max) {
  const B = 64, span = max - min;
  if (!(span > 0)) return { high: max, low: min };
  const cnt = new Array(B).fill(0), sum = new Array(B).fill(0);
  for (const x of v) { const b = Math.min(B - 1, Math.floor(((x - min) / span) * B)); cnt[b]++; sum[b] += x; }
  const pick = (from, to, fallback) => {
    let best = from;
    for (let b = from; b < to; b++) if (cnt[b] > cnt[best]) best = b;
    return cnt[best] >= 0.2 * v.length ? sum[best] / cnt[best] : fallback;
  };
  return { high: pick(B / 2, B, max), low: pick(0, B / 2, min) };
}

/** Fractional sample indices of mid-level crossings (10 % hysteresis). */
function crossings(v, min, max) {
  const mid = (min + max) / 2, hy = 0.1 * (max - min), up = [], down = [];
  // interpolated position of the mid crossing between samples j−1 and j
  const at = j => (j > 0 ? j - 1 + (mid - v[j - 1]) / (v[j] - v[j - 1]) : 0);
  let state = v[0] > mid ? 1 : -1;
  for (let k = 1; k < v.length; k++) {
    if (state < 0 && v[k] > mid + hy) {
      let j = k; while (j > 1 && v[j - 1] > mid) j--;
      up.push(at(j)); state = 1;
    } else if (state > 0 && v[k] < mid - hy) {
      let j = k; while (j > 1 && v[j - 1] < mid) j--;
      down.push(at(j)); state = -1;
    }
  }
  return { up, down };
}

function timing(v, dt) {
  const L = levels(v);
  if (!(L.max - L.min > 1e-9 * Math.max(1, Math.abs(L.max)))) return null;
  const { up, down } = crossings(v, L.min, L.max);
  if (up.length < 2) return { up, down, period: null };
  return { up, down, period: ((up.at(-1) - up[0]) / (up.length - 1)) * dt };
}

/**
 * One measurement on an acquisition: { value (number | null when not measurable), unit, clipped }.
 * Phase = phase of src2 relative to src, degrees in (−180, 180], negative = src2 lags.
 */
export function measureTrace(acq, kind, src, src2 = 1) {
  const unit = MEASUREMENTS[kind];
  if (!unit) throw new RangeError(`unknown measurement ${kind}`);
  const tr = acq.traces?.[src];
  if (!tr) return { value: null, unit, clipped: false };
  const v = tr.v, dt = acq.dt, L = levels(v);
  let clipped = tr.clipped, value = null;
  switch (kind) {
    case 'Pk-Pk': value = L.max - L.min; break;
    case 'Max': value = L.max; break;
    case 'Min': value = L.min; break;
    case 'Mean': value = L.mean; break;
    case 'RMS': value = L.rms; break;
    case 'Amplitude': { const hl = highLow(v, L.min, L.max); value = hl.high - hl.low; break; }
    default: {
      const t = timing(v, dt);
      if (!t || t.period === null) break;
      if (kind === 'Period') value = t.period;
      else if (kind === 'Frequency') value = 1 / t.period;
      else if (kind === '+Width' || kind === 'Dutycycle') {
        const d = t.down.find(x => x > t.up[0]);
        if (d === undefined) break;
        const w = (d - t.up[0]) * dt;
        value = kind === '+Width' ? w : (100 * w) / t.period;
      } else if (kind === 'Phase') {
        const tr2 = acq.traces?.[src2];
        if (!tr2) break;
        const t2 = timing(tr2.v, dt);
        if (!t2 || t2.up.length === 0) break;
        clipped = clipped || tr2.clipped;
        const delay = (t2.up[0] - t.up[0]) * dt;
        value = wrapDeg((-360 * delay) / t.period);
      }
    }
  }
  return { value, unit, clipped };
}

/** All configured measurements: [{ kind, src, src2?, value, unit, clipped }]. */
export const measureAll = (bench, acq) =>
  bench.scope.measure.map(m => ({ ...m, ...measureTrace(acq, m.kind, m.src, m.src2) }));
