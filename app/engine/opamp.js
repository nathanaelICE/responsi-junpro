// LM741 figures (amendments §2) and the non-linear output stage: rail clipping + current limit.

import { mapH, sampleSignal, fromSamples, dcSignal } from './signal.js';
import { div, inv } from './complex.js';

export const LM741 = {
  gbw: 1e6, // Hz, unity-gain bandwidth
  a0: 2e5, // open-loop DC gain
  rOut: 75, // Ω, open-loop output resistance (closed-loop: rOut / (1 + Aβ))
  swing: 1.5, // V, output stays this far inside each rail
  iLim: 0.025, // A, output short-circuit current
};

/** Open-loop gain A(f) = a0 / (1 + j f·a0/gbw). */
export const openLoopGain = f => div({ re: LM741.a0, im: 0 }, { re: 1, im: (f * LM741.a0) / LM741.gbw });

/** Output voltage window for supply rails {vpos, vneg}. */
export function outputWindow({ vpos, vneg }) {
  let hi = vpos - LM741.swing, lo = vneg + LM741.swing;
  if (lo > hi) lo = hi = (vpos + vneg) / 2;
  return { lo, hi };
}

const N = 1024, NH = 200;
const peakAbs = v => v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/**
 * Apply the output stage limits to the linear output signal vLin.
 * YL(f): load admittance (null = no load). When the load current would exceed iLim the op-amp
 * becomes a current source: i(t) is clamped and v = ZL{i} (exact for an r + sL load).
 * Then v(t) is clamped to outputWindow(rails). Returns { sig, clipped, currentLimited };
 * sig is vLin itself when nothing limits.
 */
export function limitOutput(vLin, YL, rails) {
  const { lo, hi } = outputWindow(rails);
  if (!(vLin.f0 > 0) || vLin.h.length === 0) {
    let v = vLin.dc, currentLimited = false, clipped = false;
    const y = YL ? YL(0).re : 0;
    if (Math.abs(v * y) > LM741.iLim) { v = (Math.sign(v) * LM741.iLim) / y; currentLimited = true; }
    if (v > hi || v < lo) { v = Math.min(hi, Math.max(lo, v)); clipped = true; }
    return { sig: clipped || currentLimited ? dcSignal(v) : vLin, clipped, currentLimited };
  }
  const f0 = vLin.f0, dt = 1 / f0 / N;
  let sig = vLin, currentLimited = false;
  if (YL) {
    const i = sampleSignal(mapH(vLin, YL), 0, dt, N);
    if (peakAbs(i) > LM741.iLim) {
      currentLimited = true;
      for (let k = 0; k < N; k++) i[k] = Math.min(LM741.iLim, Math.max(-LM741.iLim, i[k]));
      sig = mapH(fromSamples(i, f0, NH, true), f => inv(YL(f)));
    }
  }
  const v = sampleSignal(sig, 0, dt, N);
  let clipped = false;
  for (let k = 0; k < N; k++) {
    if (v[k] > hi) { v[k] = hi; clipped = true; } else if (v[k] < lo) { v[k] = lo; clipped = true; }
  }
  if (clipped) sig = fromSamples(v, f0, NH, true);
  return { sig, clipped, currentLimited };
}
