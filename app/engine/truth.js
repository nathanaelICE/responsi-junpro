// Truth values for the checklist only. The UI must never display these.

import { abs, arg } from './complex.js';
import { circuitAt, isActive } from './circuit.js';
import { nodeSignals } from './bench.js';
import { signalStats, sampleSignal } from './signal.js';

const deg = rad => (rad * 180) / Math.PI;
/** Wrap degrees into (−180, 180]. */
export const wrapDeg = d => { const w = ((((d + 180) % 360) + 360) % 360) - 180; return w === -180 ? 180 : w; };

/** Drive frequency used for "DC" (f ≤ 0) when asking whether the op-amp limits: 1 mHz, below every kit cutoff. */
export const TRUTH_QUASI_DC = 1e-3;
/** truthCutoff calls the response first-order only while peakGain ≤ TRUTH_PEAK_RATIO · gain0. */
export const TRUTH_PEAK_RATIO = 1.05;

const linearH = (bench, f) => circuitAt(bench.circuit, bench.probes, f).H;

/** The bench with AFG CH1 retuned to f (no clamping, no hidden-phase redraw: CH2 is untouched). */
const driveAt = (bench, f) => ({
  ...bench, afg: { ...bench.afg, ch: bench.afg.ch.map((c, i) => (i === 0 ? { ...c, freq: f } : c)) },
});

/**
 * Op-amp limit flags when CH1 (current wave, amplitude, offset) is driven at f (f ≤ 0 → TRUTH_QUASI_DC).
 * limited = clipped || currentLimited. Always false for passive types and 'none'.
 */
function limitFlags(bench, f) {
  if (!isActive(bench.circuit.type)) return { limited: false, clipped: false, currentLimited: false };
  const { clipped, currentLimited } = nodeSignals(driveAt(bench, f > 0 ? f : TRUTH_QUASI_DC)).flags;
  return { limited: clipped || currentLimited, clipped, currentLimited };
}

/**
 * vout/vin at f (Hz): actual part values, load and probe loading included (linear, no clipping).
 * { re, im, mag, phaseDeg, limited, clipped, currentLimited } — the flags say whether the op-amp
 * clips / current-limits when CH1 (as currently set) is driven at f (f = 0: at TRUTH_QUASI_DC); when
 * `limited` is true the linear numbers do not describe the bench: use truthLargeSignal instead.
 */
export function truthTransfer(bench, f) {
  const H = linearH(bench, f);
  return { re: H.re, im: H.im, mag: abs(H), phaseDeg: deg(arg(H)), ...limitFlags(bench, f) };
}

/**
 * Low-frequency (DC) gain K = vout/vin at f → 0, signed (negative for active_inv). Linear; the
 * matching flags are truthTransfer(bench, 0).limited (its .re is this same number).
 * rc_hpf: H(0) = 0; its pass-band gain is truthCutoff(bench).passbandGain.
 */
export const truthGain = bench => linearH(bench, 0).re;

/**
 * True −3 dB frequency by numeric search.
 * Low-pass types: first frequency above 0.01 Hz where |H| falls below |H(0)|/√2.
 * rc_hpf: first frequency below 100 MHz where |H| falls below |H(100 MHz)|/√2.
 * Returns null for 'none' or when no crossing exists in 0.01 Hz…100 MHz, else
 * { f (Hz), w (rad/s), gain0 (the reference |H|), passbandGain (= gain0: |H(0)| for low-pass,
 *   |H(100 MHz)| for rc_hpf), peakGain (max |H| between the reference end and the crossing),
 *   firstOrder, limited, clipped, currentLimited }.
 * firstOrder = peakGain ≤ TRUTH_PEAK_RATIO · gain0. When false (e.g. the inductor load resonating
 * with C on the passive filter) the crossing is not a first-order cutoff: f and w are null.
 * The flags are truthTransfer(bench, 0)'s (pass-band drive, the worst case for clipping and for
 * the inductor's current): when limited, the bench does not show this linear cutoff.
 */
export function truthCutoff(bench) {
  if (bench.circuit.type === 'none') return null;
  const high = bench.circuit.type === 'rc_hpf';
  const mag = f => abs(linearH(bench, f));
  const lo = -2, hi = 8, perDecade = 50, n = (hi - lo) * perDecade;
  const fAt = i => 10 ** (high ? hi - i / perDecade : lo + i / perDecade);
  const gain0 = high ? mag(fAt(0)) : mag(0);
  if (!(gain0 > 0)) return null;
  const target = gain0 / Math.SQRT2;
  let peakGain = gain0;
  for (let i = 1; i <= n; i++) {
    const m = mag(fAt(i));
    if (m < target) {
      const flags = limitFlags(bench, 0);
      const base = { gain0, passbandGain: gain0, peakGain };
      if (peakGain > TRUTH_PEAK_RATIO * gain0) return { f: null, w: null, ...base, firstOrder: false, ...flags };
      let a = Math.log10(fAt(i - 1)), b = Math.log10(fAt(i));
      for (let j = 0; j < 60; j++) {
        const c = (a + b) / 2;
        if (mag(10 ** c) < target) b = c; else a = c;
      }
      const f = 10 ** ((a + b) / 2);
      return { f, w: 2 * Math.PI * f, ...base, firstOrder: true, ...flags };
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

/**
 * Time in [0, T) of a rising mid-level ((max+min)/2) crossing, found like the Phase measurement
 * (10 % hysteresis, linear interpolation), on two sampled periods. null for a flat signal.
 */
function risingMid(sig) {
  const N = 1024, T = 1 / sig.f0, dt = T / N, v = sampleSignal(sig, 0, dt, 2 * N);
  let min = Infinity, max = -Infinity;
  for (const x of v) { if (x < min) min = x; if (x > max) max = x; }
  if (!(max - min > 1e-12 * Math.max(1, Math.abs(max)))) return null;
  const mid = (min + max) / 2, hy = 0.1 * (max - min);
  let state = v[0] > mid ? 1 : -1;
  for (let k = 1; k < v.length; k++) {
    if (state > 0 && v[k] < mid - hy) state = -1;
    else if (state < 0 && v[k] > mid + hy) {
      let j = k; while (j > 1 && v[j - 1] > mid) j--;
      const t = (j - 1 + (mid - v[j - 1]) / (v[j] - v[j - 1])) * dt;
      return t % T;
    }
  }
  return null;
}

/**
 * What the bench actually shows between vin and vout when CH1 (current wave, amplitude, offset)
 * runs at f (default: its current frequency), from the same node signals the scope sees, so
 * op-amp clipping and current limiting are included.
 * Returns null when CH1 is off, a DC wave, or f ≤ 0; else
 * { f,
 *   ppRatio      (Pk-Pk vout / Pk-Pk vin — what Pk-Pk measurements or V cursors give),
 *   edgePhaseDeg (vout relative to vin from their rising mid-level crossings, (−180, 180],
 *                 negative = vout lags — what the Phase measurement gives; null if vout is flat),
 *   gain, phaseDeg (|vout|/|vin| and the phase at the fundamental; phaseDeg null if none),
 *   limited, clipped, currentLimited }.
 * Without limiting and with a sine input all of ppRatio/gain and edgePhaseDeg/phaseDeg equal
 * truthTransfer(bench, f).mag / .phaseDeg. When limited they differ: compare with ppRatio and
 * edgePhaseDeg.
 */
export function truthLargeSignal(bench, f = bench.afg.ch[0].freq) {
  const { nodes, flags } = nodeSignals(driveAt(bench, f));
  const { vin, vout } = nodes;
  const h1 = s => s.h.find(x => x.k === 1);
  const a = h1(vin), b = h1(vout) ?? { re: 0, im: 0 };
  if (!(vin.f0 > 0) || !a || !(abs(a) > 0)) return null;
  const si = signalStats(vin), so = signalStats(vout);
  const tIn = risingMid(vin), tOut = vout.f0 === vin.f0 ? risingMid(vout) : null;
  return {
    f: vin.f0,
    ppRatio: (so.max - so.min) / (si.max - si.min),
    edgePhaseDeg: tIn === null || tOut === null ? null : wrapDeg(-360 * (tOut - tIn) * vin.f0),
    gain: abs(b) / abs(a),
    phaseDeg: abs(b) > 0 ? wrapDeg(deg(arg(b) - arg(a))) : null,
    limited: flags.clipped || flags.currentLimited,
    clipped: flags.clipped,
    currentLimited: flags.currentLimited,
  };
}
