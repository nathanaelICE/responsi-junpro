// Truth values for the checklist only. The UI must never display these.

import { abs, arg, add, mul, inv, scale, C } from './complex.js';
import { circuitAt, isActive, probeAdmittance } from './circuit.js';
import { nodeSignals } from './bench.js';
import { AFG_ROUT } from './afg.js';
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
  const high = bench.circuit.type === 'rc_hpf' || bench.circuit.type === 'rlc_hpf';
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

/** Response kind per RLC type (where vout is taken: R, C, L, L+C). */
export const RLC_KIND = { rlc_bpf: 'bandpass', rlc_lpf: 'lowpass', rlc_hpf: 'highpass', rlc_bsf: 'bandstop' };

/** Golden-section search for the maximum of g on [a, b] (g unimodal there). */
function goldenMax(g, a, b, iters = 80) {
  const r = (Math.sqrt(5) - 1) / 2;
  let c = b - r * (b - a), d = a + r * (b - a), gc = g(c), gd = g(d);
  for (let i = 0; i < iters; i++) {
    if (gc > gd) { b = d; d = c; gd = gc; c = b - r * (b - a); gc = g(c); }
    else { a = c; c = d; gc = gd; d = a + r * (b - a); gd = g(d); }
  }
  return (a + b) / 2;
}
/** Bisection on [a, b] for the sign change of g (g(a), g(b) of opposite sign). */
function bisect(g, a, b, iters = 80) {
  const ga = g(a) > 0;
  for (let i = 0; i < iters; i++) { const m = (a + b) / 2; if ((g(m) > 0) === ga) a = m; else b = m; }
  return (a + b) / 2;
}

/**
 * Resonance of a series RLC (types rlc_*), by numeric search on the actual transfer function: actual
 * (toleranced) L and C, the inductor's winding resistance, R, and the loading of the probes where they
 * are now. Checklist only; the UI must never display it.
 * opts.ref: 'vin' (default) → H = vout/vin at the circuit input, i.e. what CH1 on vin and CH2 on vout
 * give; the AFG's 50 Ω is outside this ratio. 'emf' → H = vout/EMF, i.e. vout against the AFG's
 * open-circuit setting with the 50 Ω source resistance in the loop (what CH2 alone shows with a fixed
 * AFG amplitude).
 * Returns null for other types, else { kind, f0, w0, fL, fH, bw, Q, peakGain, gainAtF0, refGain, fPeak, f90, phaseAtF0 }:
 *   kind      'bandpass' (vout across R) | 'lowpass' (across C) | 'highpass' (across L) | 'bandstop' (across L+C);
 *   f0 (Hz), w0 (rad/s): bandpass → max |H|; bandstop → min |H|; lowpass / highpass → maximum series
 *             current (minimum impedance, X_L = X_C; the module's definition of f_o);
 *   f90       lowpass / highpass: where H is at −90° / +90° (nearest f0; null if none). Equal to f0 for
 *             lowpass without probe loading; below it for highpass because of the winding resistance;
 *             null for bandpass / bandstop;
 *   gainAtF0  |H(f0)|; phaseAtF0 its phase (deg);
 *   refGain   the level the −3 dB points are taken from: bandpass the peak (= gainAtF0), bandstop
 *             |H(0)|, lowpass |H(0)|, highpass 1 (vout → vin as ω → ∞);
 *   fL, fH    where |H| = refGain/√2 below / above f0 (bandpass, bandstop; null when not found in
 *             1 mHz…1 GHz, and always null for lowpass / highpass); bw = fH − fL; Q = f0 / bw;
 *             lowpass / highpass: bw null, Q = gainAtF0 / refGain (V_C or V_L at resonance over Vin);
 *   peakGain  max |H| within ±1.5 decades of f0 (bandstop: refGain);
 *   fPeak     where that maximum is, for lowpass / highpass when |H| rises above refGain (else null;
 *             bandpass: f0).
 */
export function truthResonance(bench, { ref = 'vin' } = {}) {
  const kind = RLC_KIND[bench.circuit.type];
  if (!kind) return null;
  const Hf = f => {
    const r = circuitAt(bench.circuit, bench.probes, f);
    return ref === 'emf' ? mul(r.H, inv(add(C(1), scale(r.Yin, AFG_ROUT)))) : r.H;
  };
  const mag = f => abs(Hf(f));
  const { L, C: Cp } = bench.circuit.parts;
  const lfe = Math.log10(1 / (2 * Math.PI * Math.sqrt(L.act * Cp.act)));
  const per = 200, span = 1.5, n = 2 * span * per;
  const grid = Array.from({ length: n + 1 }, (_, i) => lfe - span + i / per);
  const m = grid.map(x => mag(10 ** x));
  let lf0, f90 = null;
  if (kind === 'bandpass' || kind === 'bandstop') {
    const sgn = kind === 'bandpass' ? 1 : -1;
    let k = 0;
    for (let i = 1; i <= n; i++) if (sgn * m[i] > sgn * m[k]) k = i;
    lf0 = goldenMax(x => sgn * mag(10 ** x), grid[Math.max(0, k - 1)], grid[Math.min(n, k + 1)]);
  } else {
    // f0 = maximum series current (X_L = X_C incl. winding resistance): |Yin| without the probes on vin.
    const cur = x => {
      const f = 10 ** x, r = circuitAt(bench.circuit, bench.probes, f);
      const yv = bench.probes.reduce((y, p) => (['vin', 'afg1'].includes(p.node) ? add(y, probeAdmittance(p.sw, f)) : y), C(0));
      return abs(add(r.Yin, scale(yv, -1)));
    };
    const ci = grid.map(cur);
    let k = 0;
    for (let i = 1; i <= n; i++) if (ci[i] > ci[k]) k = i;
    lf0 = goldenMax(cur, grid[Math.max(0, k - 1)], grid[Math.min(n, k + 1)]);
    // f90: Re H changes sign at ∓90° (Im H < 0 for lowpass, > 0 for highpass); the crossing nearest f0.
    const want = kind === 'lowpass' ? -1 : 1;
    const re = x => Hf(10 ** x).re;
    let best = null;
    for (let i = 1; i <= n; i++) {
      if ((re(grid[i - 1]) > 0) === (re(grid[i]) > 0)) continue;
      const x = bisect(re, grid[i - 1], grid[i]);
      if (Math.sign(Hf(10 ** x).im) !== want) continue;
      if (best === null || Math.abs(x - lf0) < Math.abs(best - lf0)) best = x;
    }
    f90 = best === null ? null : 10 ** best;
  }
  const f0 = 10 ** lf0, H0 = Hf(f0), gainAtF0 = abs(H0);
  const refGain = kind === 'bandpass' ? gainAtF0 : kind === 'highpass' ? 1 : mag(TRUTH_QUASI_DC);
  let peakGain = Math.max(...m), fPeak = null;
  if (kind === 'bandpass') { peakGain = gainAtF0; fPeak = f0; }
  else if (kind === 'bandstop') peakGain = refGain;
  else if (peakGain > refGain * (1 + 1e-6)) {
    const k = m.indexOf(peakGain);
    const x = goldenMax(y => mag(10 ** y), grid[Math.max(0, k - 1)], grid[Math.min(n, k + 1)]);
    fPeak = 10 ** x; peakGain = mag(fPeak);
  } else peakGain = Math.max(peakGain, refGain);
  let fL = null, fH = null, bw = null, Q;
  if (kind === 'bandpass' || kind === 'bandstop') {
    const target = refGain / Math.SQRT2;
    const out = x => (kind === 'bandpass' ? mag(10 ** x) < target : mag(10 ** x) > target);
    const edge = dir => {
      for (let x = lf0, i = 0; i < 12 * 50; i++) {
        const y = x + dir / 50;
        if (y < -3 || y > 9) return null;
        if (out(y)) return 10 ** bisect(z => (out(z) ? 1 : -1), x, y);
        x = y;
      }
      return null;
    };
    fL = edge(-1); fH = edge(1);
    bw = fL !== null && fH !== null ? fH - fL : null;
    Q = bw ? f0 / bw : null;
  } else Q = gainAtF0 / refGain;
  return {
    kind, f0, w0: 2 * Math.PI * f0, fL, fH, bw, Q, peakGain, gainAtF0, refGain, fPeak, f90, phaseAtF0: deg(arg(H0)),
  };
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
