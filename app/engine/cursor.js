// Cursor key: H Cursor = two vertical lines (time), V Cursor = two horizontal lines (voltage).

import { withScope, DIV_X, DIV_Y } from './scope.js';

const withCursor = (bench, patch) => withScope(bench, { cursor: { ...bench.scope.cursor, ...patch } });

const MODE_NEXT = { off: 'h', h: 'v', v: 'off' };
/** Cursor key: once → H Cursor, twice → V Cursor, a third press → off. */
export const pressCursorKey = bench => withCursor(bench, { mode: MODE_NEXT[bench.scope.cursor.mode] });

const SEL_NEXT = { 1: '2', 2: 'both', both: '1' };
/** H Cursor / V Cursor soft key again, or Select: which cursor the VARIABLE knob moves (1 → 2 → both). */
export const cursorSelectNext = bench => withCursor(bench, { sel: SEL_NEXT[bench.scope.cursor.sel] });

/**
 * VARIABLE knob: move the selected cursor(s) by delta divisions (+ = right for H, up for V).
 * H cursors stay within 0…DIV_X, V cursors within ±DIV_Y/2. No-op when cursors are off.
 */
export function cursorMove(bench, delta) {
  const c = bench.scope.cursor;
  if (c.mode === 'off') return bench;
  const [lo, hi] = c.mode === 'h' ? [0, DIV_X] : [-DIV_Y / 2, DIV_Y / 2];
  const key = c.mode === 'h' ? 'h' : 'v';
  const pos = c[key].map((p, i) => (c.sel === 'both' || c.sel === String(i + 1) ? Math.min(hi, Math.max(lo, p + delta)) : p));
  return withCursor(bench, { [key]: pos });
}

const H_UNITS = ['s', 'hz', '%', 'deg'];
const V_UNITS = ['base', '%'];
/** H Unit soft key: S → Hz → % → ° → S. */
export const cycleHUnit = bench => withCursor(bench, { hUnit: H_UNITS[(H_UNITS.indexOf(bench.scope.cursor.hUnit) + 1) % 4] });
/** V Unit soft key: Base → % → Base. */
export const cycleVUnit = bench => withCursor(bench, { vUnit: V_UNITS[(V_UNITS.indexOf(bench.scope.cursor.vUnit) + 1) % 2] });

/** H cursor times (s, relative to the trigger point; screen centre = horizontal position). */
export function cursorTimes(bench) {
  const { tdiv, hpos, cursor } = bench.scope;
  return cursor.h.map(x => hpos + (x - DIV_X / 2) * tdiv);
}
/** V cursor voltages (displayed volts of the cursor source channel). */
export function cursorVolts(bench) {
  const { ch, cursor } = bench.scope, c = ch[cursor.src];
  return cursor.v.map(y => (y - c.pos) * c.vdiv);
}

/**
 * "Set Cursor Positions As 100%": the current cursor pair becomes the 0 %…100 % (0°…360°)
 * reference for the active cursor type. Stored in physical units (s or V) so it survives
 * scale changes. No-op when cursors are off.
 */
export function cursorSetAs100(bench) {
  const c = bench.scope.cursor;
  if (c.mode === 'off') return bench;
  const ref = c.mode === 'h' ? { ...c.ref, h: cursorTimes(bench) } : { ...c.ref, v: cursorVolts(bench) };
  return withCursor(bench, { ref });
}

function traceVoltAt(acq, src, x) {
  const tr = acq?.traces?.[src];
  if (!tr) return null;
  const p = (x / DIV_X) * (tr.v.length - 1), i = Math.min(tr.v.length - 2, Math.floor(p)), f = p - i;
  return tr.v[i] * (1 - f) + tr.v[i + 1] * f;
}

const relative = (vals, ref, full) => {
  if (!ref || ref[1] === ref[0]) return null;
  const span = ref[1] - ref[0];
  return { c1: ((vals[0] - ref[0]) / span) * full, c2: ((vals[1] - ref[0]) / span) * full, delta: ((vals[1] - vals[0]) / span) * full };
};

/**
 * Readout for the top-left cursor box, or null when cursors are off.
 * H: { mode:'h', unit, t:[t1,t2], dt, volts:[v1,v2] (source trace, null if no trace), dv, dvdt,
 *      reading:{c1,c2,delta} in the H unit }
 *    s  → times and Δt;  hz → times and 1/|Δt|;  % / deg → relative to the stored 100 % pair (null until set).
 * V: { mode:'v', unit, volts:[v1,v2], dv, reading:{c1,c2,delta} } — base → volts; % → relative to the 100 % pair.
 */
export function cursorReadout(bench, acq) {
  const c = bench.scope.cursor;
  if (c.mode === 'off') return null;
  if (c.mode === 'h') {
    const t = cursorTimes(bench), dt = t[1] - t[0];
    const volts = c.h.map(x => traceVoltAt(acq, c.src, x));
    const dv = volts[0] === null ? null : volts[1] - volts[0];
    const dvdt = dv === null || dt === 0 ? null : dv / dt;
    let reading;
    if (c.hUnit === 's') reading = { c1: t[0], c2: t[1], delta: dt };
    else if (c.hUnit === 'hz') reading = { c1: t[0], c2: t[1], delta: dt === 0 ? null : 1 / Math.abs(dt) };
    else reading = relative(t, c.ref.h, c.hUnit === '%' ? 100 : 360);
    return { mode: 'h', unit: c.hUnit, t, dt, volts, dv, dvdt, reading };
  }
  const volts = cursorVolts(bench), dv = volts[1] - volts[0];
  const reading = c.vUnit === 'base' ? { c1: volts[0], c2: volts[1], delta: dv } : relative(volts, c.ref.v, 100);
  return { mode: 'v', unit: c.vUnit, volts, dv, reading };
}
