// UNI-T UTG932E model: two channels, 50 Ω source, Load setting, Phase Sync.

import { waveSignal, dcSignal } from './signal.js';

export const AFG_ROUT = 50;
export const AFG_WAVES = ['sine', 'square', 'ramp', 'dc'];
const FREQ_MAX = { sine: 30e6, square: 15e6, ramp: 400e3, dc: 30e6 };
const CH_KEYS = ['on', 'wave', 'freq', 'amp', 'offset', 'phase', 'duty', 'load'];

const factoryChannel = () => ({ on: false, wave: 'sine', freq: 1000, amp: 0.1, offset: 0, phase: 0, duty: 50, load: 'highz' });

export function defaultAfg(rnd = Math.random) {
  return { sel: 0, phaseSync: 'independent', hiddenPhase: rnd() * 360, ch: [factoryChannel(), factoryChannel()] };
}

/** Allowed ranges for a channel (amp in displayed Vpp; peakMax bounds |offset| + amp/2). */
export function afgLimits(ch) {
  const hz = ch.load === 'highz';
  return { ampMin: 0.001, ampMax: hz ? 20 : 10, peakMax: hz ? 10 : 5, freqMin: 1e-6, freqMax: FREQ_MAX[ch.wave] };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Pull amp and offset back inside the limits (amp first, then offset). */
function fitLimits(ch) {
  const L = afgLimits(ch), c = { ...ch };
  c.freq = clamp(c.freq, L.freqMin, L.freqMax);
  if (c.wave === 'dc') c.offset = clamp(c.offset, -L.peakMax, L.peakMax);
  else {
    c.amp = clamp(c.amp, L.ampMin, Math.min(L.ampMax, 2 * L.peakMax));
    const room = L.peakMax - c.amp / 2;
    c.offset = clamp(c.offset, -room, room);
  }
  c.duty = clamp(c.duty, 0.01, 99.99);
  c.phase = clamp(c.phase, -360, 360);
  return c;
}

const withChannel = (bench, i, ch, afgPatch = {}) => ({
  ...bench, afg: { ...bench.afg, ...afgPatch, ch: bench.afg.ch.map((c, j) => (j === i ? ch : c)) },
});

/**
 * Set one channel parameter (keys: on, wave, freq, amp, offset, phase, duty, load).
 * Values are clamped to the instrument limits; when the parameter being set cannot fit, the
 * value being set is the one that gives way (offset is clamped before amp is reduced).
 * Turning an output on/off or changing a frequency (also when a wave change clamps it) redraws
 * the hidden independent-phase offset.
 */
export function afgSet(bench, i, key, value, rnd = Math.random) {
  if (!CH_KEYS.includes(key)) throw new RangeError(`unknown AFG key ${key}`);
  if (key === 'wave' && !AFG_WAVES.includes(value)) throw new RangeError(`unknown wave ${value}`);
  if (key === 'load' && value !== 'highz' && value !== 50) throw new RangeError(`load must be 'highz' or 50`);
  const old = bench.afg.ch[i];
  if (old[key] === value) return bench;
  let ch = { ...old, [key]: value };
  if (key === 'amp' && ch.wave !== 'dc') {
    const L = afgLimits(ch);
    ch.amp = clamp(ch.amp, L.ampMin, Math.min(L.ampMax, 2 * (L.peakMax - Math.abs(ch.offset))));
  }
  ch = fitLimits(ch);
  // Any frequency change redraws, including one forced by a wave change clamping the frequency.
  const redraw = key === 'on' || ch.freq !== old.freq;
  return withChannel(bench, i, ch, redraw ? { hiddenPhase: rnd() * 360 } : {});
}

/** CH1/CH2 key on the panel: select the channel and toggle its output. */
export function afgToggleOutput(bench, i, rnd = Math.random) {
  const b = afgSet(bench, i, 'on', !bench.afg.ch[i].on, rnd);
  return { ...b, afg: { ...b.afg, sel: i } };
}

/** Draw a new hidden CH2 phase offset (used in Independent mode). */
export const afgRedrawPhase = (bench, rnd = Math.random) => ({ ...bench, afg: { ...bench.afg, hiddenPhase: rnd() * 360 } });

/** Utility → System → Preset: factory state (outputs off). */
export const afgPreset = (bench, rnd = Math.random) => ({ ...bench, afg: defaultAfg(rnd) });

/**
 * Open-circuit EMF behind AFG_ROUT for channel i (a Signal).
 * HighZ: EMF = displayed values. Load 50 Ω: EMF = 2 × displayed (amp and offset).
 * Independent phase: CH2 gets the hidden offset added.
 */
export function afgEmf(afg, i) {
  const ch = afg.ch[i];
  if (!ch.on) return dcSignal(0);
  const g = ch.load === 50 ? 2 : 1;
  const extra = i === 1 && afg.phaseSync !== 'sync' ? afg.hiddenPhase : 0;
  return waveSignal({ ...ch, amp: ch.amp * g, offset: ch.offset * g, phase: ch.phase + extra });
}
