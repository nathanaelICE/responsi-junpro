// Truth values for the checklist only. The UI must never display these.

import { abs, arg } from './complex.js';
import { circuitAt } from './circuit.js';
import { nodeSignals } from './bench.js';

const deg = rad => (rad * 180) / Math.PI;
/** Wrap degrees into (−180, 180]. */
export const wrapDeg = d => { const w = ((((d + 180) % 360) + 360) % 360) - 180; return w === -180 ? 180 : w; };

/** vout/vin at f (Hz): actual part values, load and probe loading included (linear, no clipping). */
export function truthTransfer(bench, f) {
  const H = circuitAt(bench.circuit, bench.probes, f).H;
  return { re: H.re, im: H.im, mag: abs(H), phaseDeg: deg(arg(H)) };
}

/** Low-frequency (DC) gain K = vout/vin at f → 0, signed (negative for active_inv). */
export const truthGain = bench => truthTransfer(bench, 0).re;

/**
 * True −3 dB frequency by numeric search.
 * Low-pass types: first frequency above 0.01 Hz where |H| falls below |H(0)|/√2.
 * rc_hpf: first frequency below 100 MHz where |H| falls below |H(100 MHz)|/√2.
 * Returns { f (Hz), w (rad/s), gain0 (the reference |H|), peakGain (max |H| between the reference
 * end and f — larger than gain0 means the response is not a clean first-order one) } or null.
 */
export function truthCutoff(bench) {
  if (bench.circuit.type === 'none') return null;
  const high = bench.circuit.type === 'rc_hpf';
  const mag = f => truthTransfer(bench, f).mag;
  const lo = -2, hi = 8, perDecade = 50, n = (hi - lo) * perDecade;
  const fAt = i => 10 ** (high ? hi - i / perDecade : lo + i / perDecade);
  const gain0 = high ? mag(fAt(0)) : abs(circuitAt(bench.circuit, bench.probes, 0).H);
  if (!(gain0 > 0)) return null;
  const target = gain0 / Math.SQRT2;
  let peakGain = gain0;
  for (let i = 1; i <= n; i++) {
    const m = mag(fAt(i));
    if (m < target) {
      let a = Math.log10(fAt(i - 1)), b = Math.log10(fAt(i));
      for (let j = 0; j < 60; j++) {
        const c = (a + b) / 2;
        if (mag(10 ** c) < target) b = c; else a = c;
      }
      const f = 10 ** ((a + b) / 2);
      return { f, w: 2 * Math.PI * f, gain0, peakGain };
    }
    peakGain = Math.max(peakGain, m);
  }
  return null;
}

/**
 * Phase of node b relative to node a at their common fundamental, degrees in (−180, 180]
 * (electrical convention: negative = b lags a). Uses the actual node signals, so it includes
 * the hidden independent-phase offset, probe loading and clipping. null when either node has
 * no fundamental or the two fundamentals differ.
 */
export function truthPhase(bench, a, b) {
  const { nodes } = nodeSignals(bench);
  const A = nodes[a], B = nodes[b];
  const h1 = s => s.h.find(x => x.k === 1);
  if (!(A.f0 > 0) || A.f0 !== B.f0 || !h1(A) || !h1(B)) return null;
  return wrapDeg(deg(arg(h1(B)) - arg(h1(A))));
}
