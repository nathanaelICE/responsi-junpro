// Trigger, screen acquisition and the Run/Stop/Single key logic.

import { nodeSignals } from './bench.js';
import { channelSignal, withScope, DIV_X, DIV_Y, ADC_DIV } from './scope.js';
import { sampleSignal, evalSignal } from './signal.js';

/**
 * First edge crossing of `level` within one period, t in [0, T); null if the signal never
 * crosses (DC, flat, or level outside the waveform).
 */
export function findTrigger(sig, level, slope = 'rise') {
  if (!(sig.f0 > 0) || sig.h.length === 0) return null;
  const N = 1024, T = 1 / sig.f0, dt = T / N, v = sampleSignal(sig, 0, dt, N + 1);
  const hit = slope === 'fall' ? (a, b) => a > level && b <= level : (a, b) => a < level && b >= level;
  for (let i = 1; i <= N; i++) {
    if (!hit(v[i - 1], v[i])) continue;
    let a = (i - 1) * dt, b = i * dt;
    for (let j = 0; j < 40; j++) {
      const m = (a + b) / 2, x = evalSignal(sig, m);
      if ((slope === 'fall') === (x > level)) a = m; else b = m;
    }
    const t = (a + b) / 2;
    return T - t < 1e-9 * T ? t - T : t; // a crossing exactly at t = 0 is found at t = T
  }
  return null;
}

/** Displayed signals of both channels plus the trigger search on the source channel. */
function look(bench, nodes) {
  const sigs = [0, 1].map(i => channelSignal(bench, i, nodes));
  const { src, level, slope } = bench.scope.trig;
  const tTrig = findTrigger(sigs[src], level, slope);
  return { sigs, tTrig, trigFreq: tTrig === null ? null : sigs[src].f0 };
}

function freeRunTime(sigs, src, tdiv, rnd) {
  const f0 = sigs[src].f0 > 0 ? sigs[src].f0 : sigs.find(s => s.f0 > 0)?.f0;
  return rnd() * (f0 ? 1 / f0 : DIV_X * tdiv);
}

/**
 * What the screen shows now.
 * opts: { npts = 1000, rnd = Math.random (free-running phase in Auto), nodes (reuse nodeSignals(bench).nodes) }.
 * Returns {
 *   status: "Trig'd" | 'Auto' | 'Trig?' | 'Stop',
 *   triggered, npts, dt (s between points), t0 (time of the left edge relative to the trigger point),
 *   traces: [ { y: Float64Array (divisions, 0 = centre, clamped to ±ADC_DIV), v: Float64Array (displayed volts),
 *               clipped } | null, same for CH2 ] | null  (null = no new trace: keep showing the last one),
 *   trigFreq (Hz of the trigger source, null when not triggered),
 *   markers: { ground: [div|null, div|null], trigLevel: div }
 * }
 * Point i sits at x = i · DIV_X / (npts − 1) divisions from the left edge.
 */
export function acquire(bench, { npts = 1000, rnd = Math.random, nodes } = {}) {
  const sc = bench.scope, { tdiv, hpos, trig } = sc;
  const src = sc.ch[trig.src];
  const base = {
    npts, dt: (DIV_X * tdiv) / (npts - 1), t0: hpos - (DIV_X / 2) * tdiv, trigFreq: null,
    markers: { ground: sc.ch.map(c => (c.on ? c.pos : null)), trigLevel: trig.level / src.vdiv + src.pos },
  };
  let sigs, tTrig, status, triggered;
  if (sc.acq.state === 'stop') {
    const fr = sc.acq.frozen;
    if (!fr) return { ...base, status: 'Stop', triggered: false, traces: null };
    ({ sigs, tTrig, triggered } = fr);
    base.trigFreq = fr.trigFreq;
    status = 'Stop';
  } else {
    const l = look(bench, nodes ?? nodeSignals(bench).nodes);
    ({ sigs, tTrig } = l);
    triggered = tTrig !== null;
    base.trigFreq = l.trigFreq;
    if (triggered) status = "Trig'd";
    else if (sc.acq.state === 'single' || trig.mode === 'normal') return { ...base, status: 'Trig?', triggered: false, traces: null };
    else { status = 'Auto'; tTrig = freeRunTime(sigs, trig.src, tdiv, rnd); }
  }
  const tStart = tTrig + base.t0;
  const traces = sc.ch.map((c, i) => {
    if (!c.on || !sigs[i]) return null;
    const v = sampleSignal(sigs[i], tStart, base.dt, npts), y = new Float64Array(npts);
    let clipped = false;
    for (let k = 0; k < npts; k++) {
      let d = v[k] / c.vdiv + c.pos;
      if (d > ADC_DIV) { d = ADC_DIV; clipped = true; } else if (d < -ADC_DIV) { d = -ADC_DIV; clipped = true; }
      y[k] = d;
      v[k] = (d - c.pos) * c.vdiv;
    }
    return { y, v, clipped };
  });
  return { ...base, status, triggered, traces };
}

/** Freeze what is on screen now (null frozen record when Normal mode has nothing to show). */
function freeze(bench, rnd) {
  const sc = bench.scope, l = look(bench, nodeSignals(bench).nodes);
  const sigs = l.sigs.map((s, i) => (sc.ch[i].on ? s : null));
  if (l.tTrig !== null) return { sigs, tTrig: l.tTrig, triggered: true, trigFreq: l.trigFreq };
  if (sc.trig.mode === 'normal') return null;
  return { sigs, tTrig: freeRunTime(l.sigs, sc.trig.src, sc.tdiv, rnd), triggered: false, trigFreq: null };
}

/** Run/Stop key: Run → Stop (freezes the current screen); Stop or armed Single → Run. */
export function pressRunStop(bench, rnd = Math.random) {
  const run = bench.scope.acq.state === 'run';
  return withScope(bench, { acq: run ? { state: 'stop', frozen: freeze(bench, rnd) } : { state: 'run', frozen: null } });
}

/** Single key: arm a single acquisition; it completes (→ Stop) as soon as the trigger condition is met. */
export const pressSingle = bench => settle(withScope(bench, { acq: { state: 'single', frozen: null } }));

/**
 * Call after every state change. Completes an armed Single acquisition when the trigger
 * condition is now met. Returns the same object when nothing changes.
 */
export function settle(bench) {
  if (bench.scope.acq.state !== 'single') return bench;
  const l = look(bench, nodeSignals(bench).nodes);
  if (l.tTrig === null) return bench;
  const sigs = l.sigs.map((s, i) => (bench.scope.ch[i].on ? s : null));
  return withScope(bench, { acq: { state: 'stop', frozen: { sigs, tTrig: l.tTrig, triggered: true, trigFreq: l.trigFreq } } });
}

/** Screen geometry re-exported for convenience. */
export const SCREEN = { DIV_X, DIV_Y, ADC_DIV };
