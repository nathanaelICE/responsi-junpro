// Autoset key and the trigger 50% key.

import { nodeSignals } from './bench.js';
import { channelSignal, withScope, VDIV_STEPS, TDIV_STEPS } from './scope.js';
import { signalStats } from './signal.js';

/** Manual: Autoset does not work below 20 Hz or below 10 mV. */
export const AUTOSET_MIN_FREQ = 20;
export const AUTOSET_MIN_VPP = 0.01;

/**
 * Autoset (Fit Screen mode): for every channel that is ON and carries a usable signal, picks
 * V/div so the waveform (including DC) fits within ±3.6 div and resets its position; sets
 * time/div so at least 2.5 periods of the trigger channel show; trigger source = first usable
 * channel, level = 50 %; horizontal position 0; acquisition back to Run.
 * Never turns channels on. Returns { bench, ok, reason } — on failure bench is unchanged.
 */
export function autoset(bench, nodes = nodeSignals(bench).nodes) {
  const sc = bench.scope;
  if (!sc.ch.some(c => c.on)) return { bench, ok: false, reason: 'no channel is on' };
  const usable = [];
  let reason = 'no signal';
  sc.ch.forEach((c, i) => {
    if (!c.on) return;
    const sig = channelSignal(bench, i, nodes), st = signalStats(sig);
    const vppInput = (st.max - st.min) / c.atten; // at the BNC
    if (!(sig.f0 > 0) || sig.h.length === 0) { reason = 'signal below 20 Hz'; return; }
    if (sig.f0 < AUTOSET_MIN_FREQ) { reason = 'signal below 20 Hz'; return; }
    if (vppInput < AUTOSET_MIN_VPP) { reason = 'signal below 10 mV'; return; }
    usable.push({ i, sig, st });
  });
  if (usable.length === 0) return { bench, ok: false, reason };

  const ch = sc.ch.map((c, i) => {
    const u = usable.find(x => x.i === i);
    if (!u) return c;
    const peak = Math.max(Math.abs(u.st.max), Math.abs(u.st.min));
    const step = VDIV_STEPS.find(s => peak / (s * c.atten) <= 3.6) ?? VDIV_STEPS.at(-1);
    return { ...c, vdiv: Number((step * c.atten).toPrecision(6)), pos: 0 };
  });
  const first = usable[0];
  const tdiv = TDIV_STEPS.find(t => 10 * t >= 2.5 / first.sig.f0) ?? TDIV_STEPS.at(-1);
  const level = (first.st.max + first.st.min) / 2;
  return {
    bench: withScope(bench, { ch, tdiv, hpos: 0, trig: { ...sc.trig, src: first.i, level }, acq: { state: 'run', frozen: null } }),
    ok: true,
    reason: null,
  };
}

/** Trigger 50% key: level = midpoint of the trigger source's displayed waveform. */
export function trigger50(bench, nodes = nodeSignals(bench).nodes) {
  const st = signalStats(channelSignal(bench, bench.scope.trig.src, nodes));
  return withScope(bench, { trig: { ...bench.scope.trig, level: (st.max + st.min) / 2 } });
}
