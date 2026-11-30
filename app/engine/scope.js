// TEXIO DCS-1102B state, step tables and the channel/horizontal reducers.

import { dcSignal, scaleSignal } from './signal.js';

export const DIV_X = 10;
export const DIV_Y = 8;
/** The ADC sees ±ADC_DIV divisions around the screen centre; beyond that a trace is clipped. */
export const ADC_DIV = 5;

function steps125(lo, hi) {
  const out = [];
  for (let e = -12; e <= 3; e++) {
    for (const m of [1, 2, 5]) {
      const v = Number((m * 10 ** e).toPrecision(3));
      if (v >= lo * (1 - 1e-9) && v <= hi * (1 + 1e-9)) out.push(v);
    }
  }
  return out;
}
/** V/div at attenuation 1X (manual: 1 mV … 10 V, 1-2-5). Displayed V/div = step × attenuation. */
export const VDIV_STEPS = steps125(1e-3, 10);
/** s/div (manual: 5 ns … 100 s, 1-2-5). */
export const TDIV_STEPS = steps125(5e-9, 100);
/** Probe attenuation setting (manual: 1mX … 1kX, 1-2-5). */
export const ATTEN_STEPS = steps125(1e-3, 1e3);

/** Index of the step nearest to value (log distance). */
export function stepIndex(steps, value) {
  let best = 0;
  for (let i = 1; i < steps.length; i++) {
    if (Math.abs(Math.log(steps[i] / value)) < Math.abs(Math.log(steps[best] / value))) best = i;
  }
  return best;
}
const tidy = x => Number(x.toPrecision(6));

const factoryChannel = on => ({ on, coupling: 'dc', vdiv: 0.1, pos: 0, atten: 1, invert: false });

/** Factory state per the manual's default-settings table (Default key). */
export function defaultScope() {
  return {
    ch: [factoryChannel(true), factoryChannel(false)],
    tdiv: 10e-6,
    hpos: 0,
    trig: { src: 0, slope: 'rise', level: 0, mode: 'auto', coupling: 'dc' },
    acq: { state: 'run', frozen: null },
    cursor: { mode: 'off', sel: '1', src: 0, h: [3, 7], v: [2, -2], hUnit: 's', vUnit: 'base', ref: { h: null, v: null } },
    measure: [],
  };
}

export const withScope = (bench, patch) => ({ ...bench, scope: { ...bench.scope, ...patch } });
export const withChannel = (bench, i, patch) =>
  withScope(bench, { ch: bench.scope.ch.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

/** Default key. */
export const scopeDefault = bench => ({ ...bench, scope: defaultScope() });

const COUPLING_NEXT = { dc: 'ac', ac: 'gnd', gnd: 'dc' };
/** Coupling bottom key: DC → AC → GND → DC. */
export const cycleCoupling = (bench, i) => withChannel(bench, i, { coupling: COUPLING_NEXT[bench.scope.ch[i].coupling] });

/** VOLTS/DIV knob: dir +1 = next larger V/div, −1 = next smaller (range scales with attenuation). */
export function stepVdiv(bench, i, dir) {
  const c = bench.scope.ch[i];
  const k = Math.min(VDIV_STEPS.length - 1, Math.max(0, stepIndex(VDIV_STEPS, c.vdiv / c.atten) + Math.sign(dir)));
  return withChannel(bench, i, { vdiv: tidy(VDIV_STEPS[k] * c.atten) });
}

/** Horizontal SCALE knob: dir +1 = slower (larger s/div). */
export function stepTdiv(bench, dir) {
  const k = Math.min(TDIV_STEPS.length - 1, Math.max(0, stepIndex(TDIV_STEPS, bench.scope.tdiv) + Math.sign(dir)));
  return withScope(bench, { tdiv: TDIV_STEPS[k] });
}

/**
 * Probe → Attenuation. Changes only the display scale: V/div (and the trigger level, if this
 * channel is the trigger source) are rescaled so the trace stays the same size on screen.
 */
export function setAtten(bench, i, atten) {
  const c = bench.scope.ch[i], a = ATTEN_STEPS[stepIndex(ATTEN_STEPS, atten)], g = a / c.atten;
  const b = withChannel(bench, i, { atten: a, vdiv: tidy(c.vdiv * g) });
  const t = b.scope.trig;
  return t.src === i ? withScope(b, { trig: { ...t, level: t.level * g } }) : b;
}
/** VARIABLE knob on Attenuation: one 1-2-5 step. "Set to 10X" is setAtten(bench, i, 10). */
export function stepAtten(bench, i, dir) {
  const k = Math.min(ATTEN_STEPS.length - 1, Math.max(0, stepIndex(ATTEN_STEPS, bench.scope.ch[i].atten) + Math.sign(dir)));
  return setAtten(bench, i, ATTEN_STEPS[k]);
}

/**
 * What channel i displays, in displayed volts, as a Signal:
 * node volts ÷ probe switch × attenuation setting, inverted if Invert is on,
 * AC coupling removes the mean, GND shows 0 V. (Ignores the channel's on/off.)
 */
export function channelSignal(bench, i, nodes) {
  const c = bench.scope.ch[i], probe = bench.probes[i];
  if (c.coupling === 'gnd') return dcSignal(0);
  const sig = nodes[probe.node] ?? dcSignal(0);
  const out = scaleSignal(sig, (c.atten / probe.sw) * (c.invert ? -1 : 1));
  if (c.coupling === 'ac') out.dc = 0;
  return out;
}
