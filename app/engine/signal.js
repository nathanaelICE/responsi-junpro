// Periodic signals as Fourier series.
//
// A Signal is a plain object { f0, dc, h: [{ k, re, im }] } meaning
//   x(t) = dc + Σ Re( (re + j·im) · e^{j·2π·k·f0·t} )
// f0 = 0 means a pure DC level (h is empty). Everything is in volts and seconds.

import { mul } from './complex.js';

const TAU = 2 * Math.PI;
/** Max harmonics for square/ramp (plus the AFG's 30 MHz bandwidth cap). */
export const NH_MAX = 99;
const AFG_BW = 30e6;

export const dcSignal = v => ({ f0: 0, dc: v, h: [] });

/**
 * One AFG channel's waveform. amp in Vpp, offset in V, phase in degrees, duty in %.
 * sine: (amp/2)·sin(ωt + φ) + offset. square: high for the first duty·T of the period.
 * ramp: rises linearly from −amp/2 to +amp/2 over the period (symmetry 100 %).
 * Square/ramp use Lanczos-smoothed harmonics so the edges do not ring.
 */
export function waveSignal({ wave, freq, amp, offset, phase = 0, duty = 50 }, nhMax = NH_MAX) {
  if (wave === 'dc' || !(freq > 0)) return dcSignal(offset);
  const A = amp / 2, ph = (phase * Math.PI) / 180, h = [];
  let dc = offset;
  const push = (k, re, im) => {
    const c = Math.cos(k * ph), s = Math.sin(k * ph);
    h.push({ k, re: re * c - im * s, im: re * s + im * c });
  };
  if (wave === 'sine') push(1, 0, -A);
  else {
    const N = Math.max(1, Math.min(nhMax, Math.floor(AFG_BW / freq)));
    const sigma = k => { const x = (Math.PI * k) / (N + 1); return Math.sin(x) / x; };
    if (wave === 'square') {
      const D = duty / 100;
      dc += A * (2 * D - 1);
      for (let k = 1; k <= N; k++) {
        const a = ((4 * A) / (Math.PI * k)) * Math.sin(Math.PI * k * D) * sigma(k);
        if (Math.abs(a) < 1e-12 * A) continue;
        push(k, a * Math.cos(-Math.PI * k * D), a * Math.sin(-Math.PI * k * D));
      }
    } else if (wave === 'ramp') {
      for (let k = 1; k <= N; k++) push(k, 0, ((2 * A) / (Math.PI * k)) * sigma(k));
    } else throw new RangeError(`unknown wave ${wave}`);
  }
  return { f0: freq, dc, h };
}

export function evalSignal(sig, t) {
  let v = sig.dc;
  const w = TAU * sig.f0 * t;
  for (const { k, re, im } of sig.h) v += re * Math.cos(k * w) - im * Math.sin(k * w);
  return v;
}

/** n samples at t0, t0+dt, … (phasor-rotation recurrence: one sin/cos per harmonic). */
export function sampleSignal(sig, t0, dt, n, out = new Float64Array(n)) {
  out.fill(sig.dc);
  const w = TAU * sig.f0;
  for (const { k, re, im } of sig.h) {
    const a0 = k * w * t0, da = k * w * dt;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    let pr = re * c0 - im * s0, pi = re * s0 + im * c0;
    const rr = Math.cos(da), ri = Math.sin(da);
    for (let i = 0; i < n; i++) {
      out[i] += pr;
      const t = pr * rr - pi * ri;
      pi = pr * ri + pi * rr;
      pr = t;
    }
  }
  return out;
}

/** Pass through a linear transfer function H(f) → {re, im} (DC uses Re H(0)). */
export function mapH(sig, H) {
  return {
    f0: sig.f0,
    dc: sig.dc === 0 ? 0 : sig.dc * H(0).re,
    h: sig.h.map(({ k, re, im }) => ({ k, ...mul({ re, im }, H(k * sig.f0)) })),
  };
}

export const scaleSignal = (sig, g) => ({
  f0: sig.f0, dc: sig.dc * g, h: sig.h.map(({ k, re, im }) => ({ k, re: re * g, im: im * g })),
});

/**
 * Fourier fit of one period sampled at t = i·T/N (i = 0…N−1).
 * smooth = true applies Lanczos σ-factors (tames ringing at the corners of clipped waves).
 */
export function fromSamples(v, f0, nh = 64, smooth = false) {
  const N = v.length;
  let dc = 0;
  for (let i = 0; i < N; i++) dc += v[i];
  dc /= N;
  if (!(f0 > 0) || N < 2) return dcSignal(dc);
  const cos = new Float64Array(N), sin = new Float64Array(N);
  for (let i = 0; i < N; i++) { cos[i] = Math.cos((TAU * i) / N); sin[i] = Math.sin((TAU * i) / N); }
  const K = Math.min(nh, Math.floor((N - 1) / 2)), h = [];
  for (let k = 1; k <= K; k++) {
    let re = 0, im = 0;
    for (let i = 0, m = 0; i < N; i++, m = (m + k) % N) { re += v[i] * cos[m]; im -= v[i] * sin[m]; }
    let g = 2 / N;
    if (smooth) { const x = (Math.PI * k) / (K + 1); g *= Math.sin(x) / x; }
    if (Math.abs(re) + Math.abs(im) > 1e-15) h.push({ k, re: re * g, im: im * g });
  }
  return { f0, dc, h };
}

/** One period sampled with N points starting at t = 0. */
export const samplePeriod = (sig, N) => sampleSignal(sig, 0, sig.f0 > 0 ? 1 / sig.f0 / N : 0, N);

/** Min, max and mean over one period (sampled, N = 512). */
export function signalStats(sig, N = 512) {
  if (!(sig.f0 > 0) || sig.h.length === 0) return { min: sig.dc, max: sig.dc, mean: sig.dc };
  const v = samplePeriod(sig, N);
  let min = Infinity, max = -Infinity;
  for (const x of v) { if (x < min) min = x; if (x > max) max = x; }
  return { min, max, mean: sig.dc };
}
