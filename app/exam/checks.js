// Pure checkers: check(paperId, bench, answers) → [{ id, label, ok, reason }].
// They read only the bench, the typed answers and the engine's truth helpers. Reasons are in
// English and never let the user back out a truth value: they say only "too high"/"too low",
// "slightly" (within 25 %) or "far off".
// Numbers that come from the sheet itself (3.5 V, 1 kHz, 180°) or from the user's own entries
// and settings may be quoted.

import * as E from '../engine/index.js';
import { parseNum, parseNums, parseList, eng } from './parse.js';

/** Tolerances (see .superpowers/sdd/task-M3-report.md for why each one). */
export const TOL = {
  afgFreqRel: 0.001,   // AFG frequency setting, relative
  afgAmpRel: 0.005,    // AFG amplitude setting, relative
  afgOffsetAbs: 0.01,  // V
  afgPhaseAbs: 0.5,    // deg
  cursorVAbs: 0.2,     // V: Max/Min cursor = 5 % of the 4 V Pk-Pk
  cursorPpRel: 0.05,   // Pk-Pk cursor Δ, relative
  cursorTRel: 0.05,    // period cursor Δt, relative
  ref100Rel: 0.03,     // 100 % reference span vs one period
  cursorDegAbs: 10,    // A4 cursor reading vs 180°
  syncDegAbs: 10,      // A4 true phase vs 180°
  measRel: 0.10,       // measured ωc and K vs truth (B1, B2, C1, C2)
  peakRatio: 1.05,     // peakGain ≤ 1.05 · gain0 → a −3 dB cutoff is well defined
  pctAbs: 0.5,         // %Δ arithmetic: absolute slack in percentage points …
  pctRel: 0.02,        // … or 2 % of the expected value, whichever is larger
  c1GainLo: 0.4,       // 0.4·va ≤ vb
  c1GainHi: 0.995,     // vb < va: a follower (≈ 0.99999) must not pass
  partRel: 0.01,       // resistor values vs the nominal kit values
  railAbs: 0.05,       // V
  c4FreqRel: 0.15,     // AFG ω vs 10 · (user's ωc4)
  c4MagRel: 0.15,      // vout/vin at 10 ωc4
  c4DegAbs: 10,        // phase at 10 ωc4
  slightRel: 0.25,     // reasons: "slightly" below this relative error, else "far off"
  slightDeg: 25,       // same for phase errors, degrees
  periodsMin: 0.8,     // A2 (a): periods on screen (Autoset lands on 5 at 1 kHz)
  periodsMax: 6,
  gainFloor: 0.01,     // a true gain below this is below what a scope can read: ≈0 is right
  lowFreqRel: 0.05,    // |vo/vi| at the AFG frequency within 5 % of the low-f gain = "low enough"
  screenDiv: 4,        // A2 (a): trace must stay within ±4 div
  halfPeriodDeg: 10,   // A4 (b): cursor spacing vs T/2, in degrees of one period
  flatRatio: 1e-3,     // C2/C4: Pk-Pk out / Pk-Pk in below this = flat output
  flatEntry: 0.01,     // C2/C4: an entry below this counts as "zero" for a flat output
  kGainMax: 1.1,       // K above this cannot be a plain gain here → read as gain × ωc
  // RLC practice paper
  rlcF0Rel: 0.05,      // measured f0, and the AFG frequency while items 2 tick
  rlcGainRel: 0.10,    // vout/vin at f0
  rlcEdgeRel: 0.10,    // fL, fH
  rlcBwQRel: 0.15,     // BW and Q vs truth
  arithRel: 0.02,      // BW = fH − fL, Q = f0/BW from the user's own numbers
  rlcPhaseAbs: 10,     // phase at f0 (band-pass): entry, and the true phase at the AFG frequency
  rlcDbAbs: 1,         // attenuation at fL/fH: entry vs truth, and the AFG's distance from −3 dB
  rlcTheoryRel: 0.02,  // f0 = 1/(2π√LC) from the nominal parts
};

const RND = () => 0.5; // acquire() only uses rnd for an untriggered Auto trace, which fails anyway
const AFG_NODES = ['afg1', 'vin'];
const V1_A = { wave: 'sine', freq: 1000, amp: 4, offset: 1.5, phase: 0 };   // 1.5 + 2 sin(2000πt)
const V1_BC = { wave: 'sine', freq: null, amp: 1.6, offset: 1, phase: null }; // 1 + 0.8 sin(ωt)

const item = (id, label, ok, reason) => ({ id, label, ok: !!ok, reason });
const near = (a, b, rel) => Math.abs(a / b - 1) <= rel;
const fmt = (v, d = 3) => String(+Number(v).toPrecision(d));

/**
 * Direction and a coarse band only ("slightly too high" / "far off (too low)"), so the user cannot
 * back out the truth from the reason.
 */
export function offBy(entry, truth) {
  const e = entry / truth - 1;
  if (!Number.isFinite(e)) return entry > truth ? 'far off (too high)' : 'far off (too low)';
  const dir = e > 0 ? 'too high' : 'too low';
  return Math.abs(e) < TOL.slightRel ? `slightly ${dir}` : `far off (${dir})`;
}
/** Same for an angle error in degrees. */
export function degOff(e) {
  const dir = e > 0 ? 'too high (too much lead)' : 'too low (too much lag)';
  return Math.abs(e) < TOL.slightDeg ? `slightly ${dir}` : `far off: ${dir}`;
}

// ---------------------------------------------------------------- AFG

const WAVE_NAME = { sine: 'Sine', square: 'Square', ramp: 'Ramp', dc: 'DC' };

/** Problems with one AFG channel against a wanted signal; [] = matches. Keys: wave freq amp offset phase on load. */
function afgProblems(bench, ch, want, phaseMsg) {
  const c = bench.afg.ch[ch], n = ch + 1, out = [];
  if (c.wave !== want.wave) out.push({ key: 'wave', msg: `CH${n} wave is ${WAVE_NAME[c.wave] ?? c.wave}; the sheet asks for a sine (Wave → Sine)` });
  if (want.freq !== null && !near(c.freq, want.freq, TOL.afgFreqRel)) {
    out.push({ key: 'freq', msg: `CH${n} frequency is ${eng(c.freq, 'Hz')}; 2000πt rad/s is ${eng(want.freq, 'Hz')}` });
  }
  if (!near(c.amp, want.amp, TOL.afgAmpRel)) {
    const peak = want.amp / 2;
    const extra = Math.abs(c.amp - peak) < 1e-9 ? ` (${fmt(peak)} is the peak; the AFG's Amp is peak-to-peak)` : '';
    out.push({ key: 'amp', msg: `CH${n} amplitude is ${eng(c.amp, 'Vpp')}; ${fmt(peak)} sin(…) is ${fmt(want.amp)} Vpp${extra}` });
  }
  if (Math.abs(c.offset - want.offset) > TOL.afgOffsetAbs) {
    out.push({ key: 'offset', msg: `CH${n} offset is ${fmt(c.offset)} V; the sheet's DC term is ${fmt(want.offset)} V` });
  }
  if (want.phase !== null && Math.abs(E.wrapDeg(c.phase - want.phase)) > TOL.afgPhaseAbs) {
    out.push({ key: 'phase', msg: phaseMsg ? phaseMsg(c.phase) : `CH${n} phase is ${fmt(c.phase)}°; a plain sin(2000πt) needs ${want.phase}°` });
  }
  if (!c.on) out.push({ key: 'on', msg: `CH${n} output is off (press the CH${n} key so it lights)` });
  if (c.load !== 'highz') {
    out.push({ key: 'load', msg: `CH${n} Load is 50 Ω, but the scope is high impedance, so the real output is twice the display; Utility → CH${n} Setting → Load → HighZ` });
  }
  return out;
}

const afgItem = (bench, id, label, ch = 0, want = V1_A, phaseMsg) => {
  const p = afgProblems(bench, ch, want, phaseMsg);
  return item(id, label, p.length === 0, p.length ? p.map(x => x.msg).join('; ') : `AFG CH${ch + 1} matches`);
};

// ---------------------------------------------------------------- scope helpers

const chName = i => `CH${i + 1}`;
const NODE_NAME = { afg1: 'AFG CH1 / vin', vin: 'vin', afg2: 'AFG CH2', vout: 'vout', gnd: 'ground (not connected)', vmid: 'vmid (inside the RLC)' };

function probeItem(bench, id, label, ch, nodes, { scale = true } = {}) {
  const p = bench.probes[ch], s = bench.scope.ch[ch];
  if (!nodes.includes(p.node)) return item(id, label, false, `${chName(ch)} probe is on ${NODE_NAME[p.node] ?? p.node}; move it to ${NODE_NAME[nodes[0]]}`);
  if (!s.on) return item(id, label, false, `${chName(ch)} is off on the scope (press the ${chName(ch)} key)`);
  if (scale && p.sw !== s.atten) {
    return item(id, label, false, `${chName(ch)} probe switch is x${p.sw} but the Probe attenuation setting is ${s.atten}X, so the screen does not show the true volts`);
  }
  return item(id, label, true, `${chName(ch)} probe on ${NODE_NAME[p.node]}, channel on`);
}

const vdivIs = (bench, ch, v) => near(bench.scope.ch[ch].vdiv, v, 1e-6);
const vdivText = v => (v >= 1 ? `${fmt(v)} V/div` : `${fmt(v * 1000)} mV/div`);
const COUPLING = { dc: 'DC', ac: 'AC', gnd: 'GND' };

function couplingItem(bench, id, label, ch, want) {
  const c = bench.scope.ch[ch].coupling;
  return item(id, label, c === want, c === want ? `${chName(ch)} coupling is ${COUPLING[c]}`
    : `${chName(ch)} coupling is ${COUPLING[c]}; the sheet asks for ${COUPLING[want]} (press Coupling to cycle DC → AC → GND)`);
}

function vdivItem(bench, id, label, ch, want) {
  const v = bench.scope.ch[ch].vdiv;
  return item(id, label, vdivIs(bench, ch, want), vdivIs(bench, ch, want) ? `${chName(ch)} at ${vdivText(v)}`
    : `${chName(ch)} is at ${vdivText(v)}; the sheet asks for ${vdivText(want)} (VOLTS/DIV)`);
}

function acquisition(bench) {
  const acq = E.acquire(bench, { rnd: RND });
  const steady = acq.status === "Trig'd" || (acq.status === 'Stop' && !!bench.scope.acq.frozen?.triggered);
  return { acq, steady };
}

const STATUS_WHY = {
  Auto: 'the trace is free-running (status Auto, not triggered): put the trigger level inside the signal, e.g. the 50% key',
  'Trig?': 'the scope is waiting for a trigger (Trig?): the trigger level is outside the signal or Single is armed',
  Stop: 'the scope is stopped on an untriggered record; press Run/Stop',
};

// ---------------------------------------------------------------- measured numbers

/**
 * Read a typed answer: { vs, v, raw } or { err } (err = reason text). `vs` holds every sensible
 * reading ("10.000" → [10000, 10]); checks pass when any reading is within tolerance. `v` = vs[0].
 */
function num(answers, key, name) {
  const raw = answers?.[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return { err: `Enter ${name}` };
  const vs = parseNums(raw);
  if (!vs.length) return { err: `Cannot read "${raw}" as a number for ${name}` };
  return { vs, v: vs[0], raw: String(raw).trim() };
}
/** The reading closest (in ratio) to a reference. */
const closest = (vs, ref) => vs.reduce((b, v) => (Math.abs(Math.log(Math.abs(v) / ref)) < Math.abs(Math.log(Math.abs(b) / ref)) ? v : b));
/** " (read "10.000" as 10000)" when the entry had more than one reading. */
const readNote = (a, v) => (a.vs?.length > 1 ? ` (read "${a.raw}" as ${fmt(v, 6)})` : '');

function wcItem(id, label, answers, key, name, truthW) {
  const a = num(answers, key, name);
  if (a.err) return item(id, label, false, a.err);
  const pos = a.vs.filter(v => v > 0);
  if (!pos.length) return item(id, label, false, `${name} must be positive`);
  const hit = pos.find(v => near(v, truthW, TOL.measRel));
  if (hit !== undefined) return item(id, label, true, `${name} within ${TOL.measRel * 100}% of the true cutoff${readNote(a, hit)}`);
  if (pos.some(v => near(v * 2 * Math.PI, truthW, TOL.measRel))) {
    return item(id, label, false, `${name} looks like a frequency in Hz; the sheet asks for ω in rad/s (ω = 2πf)`);
  }
  const v = closest(pos, truthW);
  return item(id, label, false, `${name} is ${offBy(v, truthW)} (tolerance ${TOL.measRel * 100}%)${readNote(a, v)}`);
}

// ---- K: either definition is accepted (the sheet writes K/(s + ωc) but calls K "gain"), but the
// same definition must be used for every K in the session (K1…K4).

const K_WC = { K1: 'wc1', K2: 'wc2', K3: 'wc3', K4: 'wc4' };
const KIND_TEXT = { gain: 'the plain gain vo/vi', product: 'gain × ωc (the K of K/(s + ωc))' };

/**
 * Size rule, used only when a K's own item has not recorded what it matched: every circuit here
 * has a plain gain ≤ 1, so a K above TOL.kGainMax is gain × ωc. 0 / "≈0" fits either definition.
 */
export function kKind(text) {
  const v = parseNum(text);
  if (v === null) return null;
  if (v === 0) return 'either';
  return Math.abs(v) > TOL.kGainMax ? 'product' : 'gain';
}

/**
 * The definition a K uses: `override` (the K item checked in this same paper), else what that K's
 * own item matched when it ticked (answers._kinds[key] = { text, kind }, recorded by the drawer and
 * valid while the text is unchanged), else the size rule. 'either' (≈0) is compatible with both.
 */
export function kindOf(answers, key, override = {}) {
  if (override[key]) return override[key];
  const rec = answers?._kinds?.[key];
  if (rec && rec.text === answers?.[key]) return rec.kind;
  return kKind(answers?.[key]);
}
const concrete = k => k === 'gain' || k === 'product';

/** Reason when `key` (of `kind`) and the other entered Ks use different definitions, else null. */
function kMix(answers, key, kind) {
  if (!concrete(kind)) return null;
  const others = Object.keys(K_WC).filter(k => k !== key && concrete(kindOf(answers, k)) && kindOf(answers, k) !== kind);
  if (!others.length) return null;
  const otherKind = kindOf(answers, others[0]);
  return `${key} is entered as ${KIND_TEXT[kind]} but ${others.join(', ')} ${others.length > 1 ? 'are' : 'is'} ${KIND_TEXT[otherKind]}; use one definition for every K (K1–K4)`;
}

const LOW_HINT = '. Measure K as the low-frequency gain: set the AFG to a frequency far below ωc (K is vo/vi as ω → 0)';

/**
 * K against a reference plain gain `ref` (|vo/vi| at low frequency). The gain × ωc reading is checked
 * through the gain it implies with the user's own ωc, and against ref × truthW when a true cutoff exists.
 * When ref is below TOL.gainFloor (a trace no scope can read), any answer at or below the floor is
 * right, including 0 / "≈0". `lowHint` is appended to failures when the AFG is not far below ωc.
 * Matched items carry { kKey, kind } so the drawer can record which definition this K used.
 */
function kItem(id, label, answers, key, name, ref, truthW, lowHint = '') {
  const a = num(answers, key, name);
  if (a.err) return item(id, label, false, a.err);
  const abs = a.vs.map(Math.abs);
  const sign = a.v < 0 ? ' (sign ignored)' : '';
  const wcs = parseNums(answers?.[K_WC[key]]).filter(v => v > 0);
  const done = (kind, reason) => {
    const mix = kMix(answers, key, kind);
    return mix ? item(id, label, false, mix) : { ...item(id, label, true, reason), kKey: key, kind };
  };
  if (ref < TOL.gainFloor) {
    // A K at or below the floor is ≈0 in either definition. Above it, it can only be gain × ωc with
    // a tiny gain; read it that way unless the other Ks already use the plain gain.
    const others = Object.keys(K_WC).filter(k => k !== key).map(k => kindOf(answers, k)).filter(concrete);
    const allowProduct = !others.includes('gain');
    let kind = null;
    for (const v of abs) {
      if (v <= TOL.gainFloor) { kind = 'either'; break; }
      if (allowProduct && wcs.some(w => v / w <= TOL.gainFloor)) { kind = 'product'; break; }
    }
    if (kind) return done(kind, `Accepted: the true low-frequency gain is below what the scope can resolve, so ≈0 is right${kind === 'product' ? ' (as gain × ωc)' : ''}`);
    if (!allowProduct && abs.some(v => wcs.some(w => v / w <= TOL.gainFloor))) {
      const plain = Object.keys(K_WC).filter(k => k !== key && kindOf(answers, k) === 'gain');
      return item(id, label, false, `far off (too high) as the plain gain: vo/vi at low frequency is below what the scope can resolve (≈0). If you meant gain × ωc, ${plain.join(', ')} must use that definition too (one definition for every K)${lowHint}`);
    }
    return item(id, label, false, `far off (too high): vo/vi at low frequency is below what the scope can resolve (≈0)${lowHint}`);
  }
  const Ks = abs.filter(v => v > 0);
  if (!Ks.length) return item(id, label, false, `${name} is far off (too low)${lowHint}`);
  for (const K of Ks) {
    if (near(K, ref, TOL.measRel)) return done('gain', `${name} matched as ${KIND_TEXT.gain}, within ${TOL.measRel * 100}%${sign}${readNote(a, K)}`);
    if (wcs.some(w => near(K / w, ref, TOL.measRel)) || (truthW > 0 && near(K, ref * truthW, TOL.measRel))) {
      return done('product', `${name} matched as ${KIND_TEXT.product}, within ${TOL.measRel * 100}%${sign}${readNote(a, K)}`);
    }
  }
  const K = Ks[0];
  if (K > TOL.kGainMax) {
    if (!wcs.length && !(truthW > 0)) return item(id, label, false, `${name} looks like gain × ωc; enter ${K_WC[key].replace('wc', 'ωc')} too so the gain it implies can be checked`);
    const implied = wcs.length ? closest(wcs.map(w => K / w), ref) : K / truthW;
    return item(id, label, false, `${name} read as gain × ωc: ${offBy(implied, ref)} (tolerance ${TOL.measRel * 100}%)${readNote(a, K)}${lowHint}`);
  }
  const v = closest(Ks, ref);
  return item(id, label, false, `${name} read as the plain gain vo/vi: ${offBy(v, ref)} (tolerance ${TOL.measRel * 100}%)${readNote(a, v)}${lowHint}`);
}

/** ωc when no first-order cutoff exists: accept any positive entry and say why. */
function lenientItem(id, label, answers, key, name, why) {
  const a = num(answers, key, name);
  if (a.err) return item(id, label, false, a.err);
  if (!a.vs.some(v => Math.abs(v) > 0)) return item(id, label, false, `${name} must not be zero`);
  return item(id, label, true, `Accepted without comparing: ${why}. Check that your %Δ arithmetic below is consistent`);
}

/**
 * %Δ = |new − old| / old × 100 from the user's own numbers. Every reading of ambiguous entries is
 * tried. For %ΔK, both Ks must use the same definition.
 */
function pctItem(id, label, answers, key, name, oldKey, newKey, oldName, newName, override = {}) {
  const a = num(answers, key, name);
  const os = parseNums(answers?.[oldKey]), ns = parseNums(answers?.[newKey]);
  if (!os.length || !ns.length) return item(id, label, false, `Enter ${oldName} and ${newName} first`);
  if (os.every(o => o === 0)) return item(id, label, false, `${oldName} is zero, so ${name} is undefined`);
  if (oldKey in K_WC) {
    const ko = kindOf(answers, oldKey, override), kn = kindOf(answers, newKey, override);
    if (concrete(ko) && concrete(kn) && ko !== kn) return item(id, label, false, `${oldName} is ${KIND_TEXT[ko]} but ${newName} is ${KIND_TEXT[kn]}; use the same definition for both`);
  }
  if (a.err) return item(id, label, false, a.err);
  const pairs = os.filter(o => o !== 0).flatMap(o => ns.map(n => ({ o, n, want: (Math.abs(n - o) / Math.abs(o)) * 100 })));
  const tol = w => Math.max(TOL.pctAbs, TOL.pctRel * w);
  const any = f => pairs.some(p => a.vs.some(v => f(v, p)));
  if (any((v, p) => Math.abs(v - p.want) <= tol(p.want))) return item(id, label, true, `Consistent with your ${oldName} and ${newName}`);
  if (any((v, p) => v < 0 && Math.abs(-v - p.want) <= tol(p.want))) return item(id, label, false, `The sheet's definition takes the absolute value, so ${name} is not negative`);
  if (any((v, p) => Math.abs(v * 100 - p.want) <= tol(p.want))) return item(id, label, false, `${name} looks like a fraction; multiply by 100 for percent`);
  if (any((v, p) => p.n !== 0 && Math.abs(v - (Math.abs(p.n - p.o) / Math.abs(p.n)) * 100) <= tol(p.want))) {
    return item(id, label, false, `You divided by ${newName}; the sheet divides by ${oldName}`);
  }
  const { o, n, want } = pairs[0];
  return item(id, label, false, `From your ${oldName} = ${fmt(o, 4)} and ${newName} = ${fmt(n, 4)}, |${newName} − ${oldName}|/${oldName} × 100 = ${fmt(want, 3)}%, not ${fmt(a.v, 4)}%`);
}

function textItem(id, label, answers, key, hint) {
  const t = String(answers?.[key] ?? '').trim();
  return item(id, label, t.length >= 3, t.length >= 3 ? `Written (not auto-graded). Compare with: ${hint}` : 'Write your answer (not auto-graded)');
}

// ---------------------------------------------------------------- circuit set-up

const TYPE_TEXT = {
  none: 'no filter (vout = vin)', rc_lpf: 'a passive RC low-pass', rc_hpf: 'a passive RC high-pass',
  active_buffer: 'an RC low-pass with a follower', active_divider: 'an RC low-pass with a divider and follower',
  active_noninv: 'an RC low-pass with a non-inverting amplifier', active_inv: 'an inverting active low-pass',
  rlc_bpf: 'a series RLC (vout across R)', rlc_lpf: 'a series RLC (vout across C)',
  rlc_hpf: 'a series RLC (vout across L)', rlc_bsf: 'a series RLC (vout across L+C)',
};

function voutProbeItem(bench, id, label) {
  const i = bench.probes.findIndex((p, k) => p.node === 'vout' && bench.scope.ch[k].on);
  if (i >= 0) {
    // Every channel in use (vin and vout) must show true volts: probe switch = attenuation setting.
    const bad = bench.probes.findIndex((p, k) => bench.scope.ch[k].on && ['vin', 'afg1', 'vout'].includes(p.node) && p.sw !== bench.scope.ch[k].atten);
    if (bad >= 0) {
      const p = bench.probes[bad], at = bench.scope.ch[bad].atten;
      return item(id, label, false, `${chName(bad)} probe (on ${NODE_NAME[p.node]}) is switched to x${p.sw} but its Probe attenuation setting is ${at}X, so ${chName(bad)} does not read true volts and vo/vi comes out wrong; set ${chName(bad)} → Probe → Attenuation to ${p.sw}X (or the switch to x${at})`);
    }
    return item(id, label, true, `${chName(i)} probe on vout`);
  }
  const off = bench.probes.findIndex(p => p.node === 'vout');
  return item(id, label, false, off >= 0 ? `${chName(off)} probe is on vout but the channel is off` : 'No scope probe is on vout, so the output cannot be measured');
}

function loadItem(bench, id, label, want) {
  const on = !!bench.circuit.load?.on;
  return item(id, label, on === want, on === want ? (want ? 'Inductor load connected' : 'No load connected')
    : want ? 'The inductor load is not connected; turn it on in the bench strip' : 'The inductor load is connected; this part is without load (tanpa beban)');
}

// Benches are immutable, so the op-amp flags can be cached per bench object (clipping refits are the slow part).
const FLAGS = new WeakMap();
const flagsAt = bench => {
  if (!FLAGS.has(bench)) FLAGS.set(bench, E.nodeSignals(bench).flags);
  return FLAGS.get(bench);
};

/** Why a first-order K/(s+ωc) is not well defined for the loaded circuit, or null. */
function illDefined(bench, cut) {
  if (!cut) return 'there is no −3 dB point in 0.01 Hz…100 MHz for this load';
  if (cut.peakGain > TOL.peakRatio * cut.gain0 || !(cut.w > 0)) {
    return 'the loaded response rises (peaks) before it falls, so a simple −3 dB cutoff of K/(s + ωc) is not well defined';
  }
  if (E.isActive(bench.circuit.type)) {
    // Newer engines report the pass-band (quasi-DC) limit flags on the cutoff; also check the current drive.
    if (cut.currentLimited || flagsAt(bench).currentLimited) return 'the op-amp output is current-limited by the inductor load (the output is distorted), so a linear K/(s + ωc) is not well defined';
  }
  return null;
}

// ---------------------------------------------------------------- papers

function paperA1(bench) {
  const p = afgProblems(bench, 0, V1_A);
  const by = k => p.find(x => x.key === k);
  const it = (id, label, keys, okText) => {
    const bad = keys.map(by).filter(Boolean);
    return item(id, label, bad.length === 0, bad.length ? bad.map(x => x.msg).join('; ') : okText);
  };
  return [
    it('a', '(a) Jenis Signal', ['wave'], 'Sine'),
    it('b', '(b) Freq.', ['freq'], '1 kHz'),
    it('c', '(c) Amp', ['amp'], '4 Vpp (2 V peak)'),
    it('d', '(d) Offset', ['offset'], '1.5 V'),
    it('e', '(e) Phase', ['phase'], '0°'),
    it('out', 'Output CH1 on, Load HighZ', ['on', 'load'], 'CH1 output on into HighZ'),
  ];
}

/**
 * Why channel `ch`'s trace is not a sensible display, or null: TOL.periodsMin…periodsMax periods
 * across the 10 divisions, and the whole trace inside the ±4 div screen.
 */
function displayProblem(bench, acq, ch) {
  const f = bench.afg.ch[0].freq, tdiv = bench.scope.tdiv;
  const periods = E.DIV_X * tdiv * f;
  const tdivText = eng(tdiv, 's/div');
  if (periods < TOL.periodsMin) return `Less than a whole period on screen at ${tdivText}; turn TIME/DIV (SCALE) up to show more of the wave (about 1–5 periods)`;
  if (periods > TOL.periodsMax) return `${periods > 20 ? `About ${Math.round(periods)}` : 'More than ' + TOL.periodsMax} periods crowd the screen at ${tdivText}; turn TIME/DIV (SCALE) down to show fewer (about 1–5 periods)`;
  const tr = acq.traces?.[ch];
  if (!tr) return `No ${chName(ch)} trace on screen`;
  let hi = -Infinity, lo = Infinity;
  for (const y of tr.y) { if (y > hi) hi = y; if (y < lo) lo = y; }
  if (tr.clipped || hi > TOL.screenDiv + 1e-6) return `The top of the ${chName(ch)} trace is off the screen; adjust ${chName(ch)} POSITION (or VOLTS/DIV)`;
  if (lo < -TOL.screenDiv - 1e-6) return `The bottom of the ${chName(ch)} trace is off the screen; adjust ${chName(ch)} POSITION (or VOLTS/DIV)`;
  return null;
}

function paperA2(bench) {
  const { acq, steady } = acquisition(bench);
  const setup = [
    afgItem(bench, 'afg', 'AFG CH1 menghasilkan v1(t) = 1.5 + 2sin(2000πt)'),
    probeItem(bench, 'probe', 'v1(t) pada osiloskop Channel 1', 0, AFG_NODES),
    couplingItem(bench, 'dc', 'DC Coupling', 0, 'dc'),
    vdivItem(bench, 'vdiv', 'Skala tinggi setiap kotak 2 V', 0, 2),
  ];
  const ready = setup.every(x => x.ok);
  const firstBad = setup.find(x => !x.ok);
  const aLabel = '(a) sinyal murni sinus (stabil, 1–5 periode, di dalam layar)';
  let a;
  if (!steady) a = item('a', aLabel, false, `Not steady: ${STATUS_WHY[acq.status] ?? acq.status}`);
  else if (!ready) a = item('a', aLabel, false, `Set-up first: ${firstBad.reason}`);
  else {
    const why = displayProblem(bench, acq, 0);
    a = item('a', aLabel, !why, why ?? "Steady, triggered sine, whole periods on screen (Trig'd)");
  }

  const cur = E.cursorReadout(bench, acq), c = bench.scope.cursor;
  const needV = () => {
    if (!ready) return `Set-up first: ${firstBad.reason}`;
    if (!cur) return 'Cursors are off: press Cursor, then the V Cursor soft key (two horizontal voltage lines)';
    if (cur.mode !== 'v') return 'These are H Cursors (vertical time lines); press the V Cursor soft key (horizontal voltage lines) to read voltages';
    if (c.src !== 0) return 'The cursor source is CH2; read CH1 (press the CH1 key, or Cursor menu → Source)';
    return null;
  };
  let bmax, bmin, bpp;
  const why = needV();
  if (why) {
    bmax = item('b.max', '(b) Cursor: Maximum', false, why);
    bmin = item('b.min', '(b) Cursor: Minimum', false, why);
    bpp = item('b.pp', '(b) Cursor: Peak-to-Peak', false, why);
  } else {
    const hi = Math.max(...cur.volts), lo = Math.min(...cur.volts), dv = Math.abs(cur.dv);
    const vOff = (v, want, what) => {
      const d = v - want;
      return Math.abs(d) <= TOL.cursorVAbs ? `${what} cursor on the ${what === 'Upper' ? 'maximum' : 'minimum'} (${fmt(v)} V)`
        : `${what} cursor reads ${fmt(v)} V, ${fmt(Math.abs(d), 2)} V ${d > 0 ? 'above' : 'below'} the ${what === 'Upper' ? 'maximum' : 'minimum'} of v1 (${fmt(want)} V)`;
    };
    bmax = item('b.max', '(b) Cursor: Maximum', Math.abs(hi - 3.5) <= TOL.cursorVAbs, vOff(hi, 3.5, 'Upper'));
    bmin = item('b.min', '(b) Cursor: Minimum', Math.abs(lo + 0.5) <= TOL.cursorVAbs, vOff(lo, -0.5, 'Lower'));
    bpp = item('b.pp', '(b) Cursor: Peak-to-Peak', near(dv, 4, TOL.cursorPpRel),
      near(dv, 4, TOL.cursorPpRel) ? `ΔV = ${fmt(dv)} V` : `ΔV = ${fmt(dv)} V; v1's peak-to-peak is 4 V`);
  }

  let per;
  const T = 1 / bench.afg.ch[0].freq;
  if (!ready) per = item('c', '(c) Cursor: Periode', false, `Set-up first: ${firstBad.reason}`);
  else if (!cur) per = item('c', '(c) Cursor: Periode', false, 'Cursors are off: press Cursor, then the H Cursor soft key (two vertical time lines)');
  else if (cur.mode !== 'h') per = item('c', '(c) Cursor: Periode', false, 'These are V Cursors (horizontal voltage lines); the period needs the H Cursor soft key (vertical time lines)');
  else {
    const dt = Math.abs(cur.dt);
    per = item('c', '(c) Cursor: Periode', near(dt, T, TOL.cursorTRel),
      near(dt, T, TOL.cursorTRel) ? `Δt = ${eng(dt, 's')}, one period` : `Δt = ${eng(dt, 's')}; the H cursors should be one period (${eng(T, 's')}) apart`);
  }
  return [...setup, a, bmax, bmin, bpp, per];
}

function paperA3(bench) {
  const p = bench.probes[0], s = bench.scope.ch[0];
  const { acq, steady } = acquisition(bench);
  const unsteady = steady ? null : `not steady: ${STATUS_WHY[acq.status] ?? acq.status}`;
  const base = [
    afgItem(bench, 'afg', 'AFG CH1 menghasilkan v1(t)'),
    probeItem(bench, 'probe', 'v1(t) pada osiloskop Channel 1', 0, AFG_NODES, { scale: false }),
    couplingItem(bench, 'ac', 'AC Coupling', 0, 'ac'),
  ];
  const probs = [];
  const sa = [];
  if (p.sw !== 1) sa.push(`probe switch is x${p.sw}; "tanpa attenuasi" means x1`);
  if (s.atten !== 1) sa.push(`attenuation setting is ${s.atten}X; leave it at 1X`);
  if (!vdivIs(bench, 0, 2)) sa.push(`CH1 is at ${vdivText(s.vdiv)}; the sheet asks for 2 V/div`);
  if (s.coupling !== 'ac') sa.push('coupling is not AC');
  if (unsteady) sa.push(unsteady);
  const sb = [];
  if (p.sw !== 10) sb.push(`probe switch is x${p.sw}; "attenuasi 10 kali" is the x10 position`);
  if (s.atten !== 1) sb.push(`attenuation setting is ${s.atten}X, which scales the x10 probe back up; at 200 mV/div the sheet expects the 1X setting so the screen shows the attenuated (one tenth) signal`);
  if (!vdivIs(bench, 0, 0.2)) sb.push(`CH1 is at ${vdivText(s.vdiv)}; the sheet asks for 200 mV/div`);
  if (s.coupling !== 'ac') sb.push('coupling is not AC');
  if (unsteady) sb.push(unsteady);
  const pre = base.slice(0, 2).find(x => !x.ok);
  probs.push(item('a', '(a) Tanpa attenuasi, 2 V/kotak', !pre && sa.length === 0, pre ? `Set-up first: ${pre.reason}` : sa.length ? sa.join('; ') : "AC, x1, 1X, 2 V/div, steady (Trig'd)"));
  probs.push(item('b', '(b) Attenuasi 10 kali, 200 mV/kotak', !pre && sb.length === 0, pre ? `Set-up first: ${pre.reason}` : sb.length ? sb.join('; ') : "AC, probe x10, 1X setting, 200 mV/div, steady (Trig'd)"));
  return [...base, ...probs];
}

function paperA4(bench) {
  const { acq } = acquisition(bench);
  const ch2PhaseMsg = ph => `CH2 phase is ${fmt(ph)}°; the AFG makes sine waves, so first rewrite 2cos(2000πt + π/2) as a sine and read its phase`;
  const out = [
    afgItem(bench, 'afg1', 'AFG CH1: v1i(t) = 1.5 + 2sin(2000πt)'),
    afgItem(bench, 'afg2', 'AFG CH2: v2i(t) = 1.5 + 2cos(2000πt + π/2)', 1, { ...V1_A, phase: 180 }, ch2PhaseMsg),
  ];
  const tp = E.truthPhase(bench, 'afg1', 'afg2');
  if (bench.afg.phaseSync !== 'sync') {
    out.push(item('sync', 'Phase Sync AFG', false, 'Phase Sync is Independent, so CH2\'s phase relative to CH1 is arbitrary; Utility → System → Phase Sync → Sync'));
  } else {
    const ok = tp !== null && Math.abs(Math.abs(tp) - 180) <= TOL.syncDegAbs;
    out.push(item('sync', 'Phase Sync AFG', ok, ok ? 'Phase Sync on; the two outputs are 180° apart' : 'Phase Sync on, but the two outputs are not 180° apart (check both channels above)'));
  }
  out.push(probeItem(bench, 'p1', 'Channel 1 Osiloskop: v1o(t)', 0, AFG_NODES));
  out.push(probeItem(bench, 'p2', 'Channel 2 Osiloskop: v2o(t)', 1, ['afg2']));

  const c = bench.scope.cursor, T = 1 / bench.afg.ch[0].freq;
  out.push(item('a.unit', '(a) H Cursor dengan satuan derajat (°)', c.hUnit === 'deg',
    c.hUnit === 'deg' ? 'H Unit is °' : `H Unit is ${{ s: 'S', hz: 'Hz', '%': '%' }[c.hUnit] ?? c.hUnit}; set it to ° (Cursor → H Unit)`));
  if (!c.ref.h) {
    out.push(item('a.ref', '(a) Kalibrasi: satu periode = 360°', false, 'No 100 % reference yet: put the two H cursors on the same point of consecutive cycles and press Set Cursor Positions As 100%'));
  } else {
    const span = Math.abs(c.ref.h[1] - c.ref.h[0]);
    out.push(item('a.ref', '(a) Kalibrasi: satu periode = 360°', near(span, T, TOL.ref100Rel),
      near(span, T, TOL.ref100Rel) ? `100 % reference spans one period (${eng(span, 's')})`
        : `The stored 100 % reference spans ${eng(span, 's')}; one period of v1 is ${eng(T, 's')} — redo Set Cursor Positions As 100%`));
  }
  // (b) The cursors must show the AFG's phase difference: everything in (a) right (both channels,
  // Phase Sync, H Unit °, 100 % reference = one period), the cursors physically half a period apart
  // (|Δt| from the time axis, so a wrong reference cannot compensate), and that spacing must match
  // the true CH2−CH1 phase (cursor 1 and cursor 2 on the same point of their own waveform).
  const cur = E.cursorReadout(bench, acq);
  const pre = out.find(x => !x.ok);
  let b;
  if (pre) b = `Fix the items above first: ${pre.reason}`;
  else if (!cur || cur.mode !== 'h') b = 'Use the H Cursor soft key (vertical time lines) with H Unit ° to read the phase';
  else if (!cur.reading) b = 'No 100 % reference set, so the ° reading is blank';
  else {
    const dt = Math.abs(cur.dt), errDeg = Math.abs(dt - T / 2) * 360 * bench.afg.ch[0].freq;
    const d = Math.abs(cur.reading.delta);
    const tied = tp !== null && Math.abs(E.wrapDeg(tp + 360 * bench.afg.ch[0].freq * cur.dt)) <= TOL.halfPeriodDeg;
    if (errDeg > TOL.halfPeriodDeg) b = `The H cursors are ${eng(dt, 's')} apart; for a 180° difference they must be half a period (${eng(T / 2, 's')}) apart — cursor 1 on a CH1 peak, cursor 2 on the next CH2 peak`;
    else if (Math.abs(d - 180) > TOL.cursorDegAbs) b = `Cursor Δ reads ${fmt(d, 4)}°; with the 100 % reference over one period it should read 180°`;
    else if (!tied) b = 'The cursor spacing does not match the phase between the two AFG outputs';
    else b = null;
  }
  out.push(item('b', '(b) Cursor: beda fase di osiloskop = beda fase di AFG', b === null, b ?? `Cursors half a period apart, Δ = ${fmt(Math.abs(cur.reading.delta), 4)}°, matches the AFG's 180°`));
  return out;
}

function inputItem(bench) {
  return afgItem(bench, 'input', 'Input AFG CH1: v1(t) = 1 + 0.8sin(ωt)', 0, V1_BC);
}

function passiveItem(bench) {
  const t = bench.circuit.type;
  return item('lpf', 'Filter pasif LPF orde satu', t === 'rc_lpf', t === 'rc_lpf' ? 'Passive RC low-pass'
    : `The circuit is ${TYPE_TEXT[t] ?? t}; this part asks for a passive first-order low-pass (R series, C to ground)`);
}

function activeItem(bench) {
  const t = bench.circuit.type;
  const ok = E.isActive(t);
  return item('active', 'Filter aktif LPF', ok, ok ? `Active: ${TYPE_TEXT[t]}` : `The circuit is ${TYPE_TEXT[t] ?? t}; this part asks for an active (op-amp) low-pass`);
}

/** Measured items only make sense once the set-up items pass. */
const gate = (setup, items) => {
  const bad = setup.find(x => !x.ok);
  return bad ? items.map(x => ({ ...x, ok: false, reason: `Set-up first: ${bad.reason}` })) : items;
};

/**
 * ωc and K items. Without load (lenient = false) both are compared with the truth. With the
 * inductor load the low-frequency gain still exists, so K is always checked against it:
 *   - passive / not limited: |H(0)| (truthCutoff.gain0, or truthGain);
 *   - op-amp current-limited: the scope's Pk-Pk ratio at 10 Hz (truthLargeSignal), ≈ 0 when flat.
 * Only ωc is accepted unchecked when no first-order cutoff exists.
 */
function measuredPair(bench, answers, ids, keys, names, lenient) {
  const cut = E.truthCutoff(bench);
  const gLin = cut?.gain0 ?? Math.abs(E.truthGain(bench));
  const why = lenient ? illDefined(bench, cut) : (cut?.w > 0 ? null : 'there is no first-order −3 dB point for this circuit');
  const f = bench.afg.ch[0].freq;
  // Is the AFG far enough below the cut-off that |vo/vi| there is the low-frequency gain?
  const hintFor = (ref, atF) => (atF !== null && atF !== undefined && near(atF, ref, TOL.lowFreqRel) ? '' : LOW_HINT);
  if (!why) {
    return [
      wcItem(ids[0], ids[2], answers, keys[0], names[0], cut.w),
      kItem(ids[1], ids[3], answers, keys[1], names[1], gLin, cut.w, hintFor(gLin, E.truthTransfer(bench, f).mag)),
    ];
  }
  const wc = lenientItem(ids[0], ids[2], answers, keys[0], names[0], why);
  const limited = E.isActive(bench.circuit.type) && (cut?.currentLimited || flagsAt(bench).currentLimited);
  if (!limited) return [wc, kItem(ids[1], ids[3], answers, keys[1], names[1], gLin, null, hintFor(gLin, E.truthTransfer(bench, f).mag))];
  const L = typeof E.truthLargeSignal === 'function' ? E.truthLargeSignal(bench, 10) : null;
  if (!L) return [wc, lenientItem(ids[1], ids[3], answers, keys[1], names[1], why)];
  const ref = L.ppRatio >= TOL.flatRatio ? L.ppRatio : 0;
  return [wc, kItem(ids[1], ids[3], answers, keys[1], names[1], ref, null, hintFor(ref, E.truthLargeSignal(bench, f)?.ppRatio))];
}

/** The definition matched by this paper's own K item, for the %ΔK check in the same paper. */
const ownKind = (items, id) => {
  const it = items.find(x => x.id === id);
  return it?.ok && it.kind ? { [it.kKey]: it.kind } : {};
};

function paperB1(bench, answers) {
  const setup = [inputItem(bench), passiveItem(bench), loadItem(bench, 'noload', 'Tanpa beban', false), voutProbeItem(bench, 'probe', 'Probe osiloskop pada vout')];
  const ok = setup.every(x => x.ok);
  const meas = ok ? measuredPair(bench, answers, ['a', 'b', '(a) Frekuensi cut-off ωc1', '(b) gain K1'], ['wc1', 'K1'], ['ωc1', 'K1'], false)
    : [item('a', '(a) Frekuensi cut-off ωc1', false, ''), item('b', '(b) gain K1', false, '')];
  return [...setup, ...gate(setup, meas)];
}

const FACT_B = 'the load impedance r + jωL in parallel with C (the inductor\'s L and its winding resistance r, against R1); the probe loading is a smaller effect';
const FACT_C = 'the op-amp drives the load through a small output resistance, so K and ωc barely move unless the output current limit is reached; the load\'s L and r set that current';

function paperB2(bench, answers) {
  const setup = [inputItem(bench), passiveItem(bench), loadItem(bench, 'load', 'Beban induktor terpasang', true), voutProbeItem(bench, 'probe', 'Probe osiloskop pada vout')];
  const ok = setup.every(x => x.ok);
  const meas = ok ? measuredPair(bench, answers, ['2a', '2b', '2(a) Frekuensi cut-off ωc2', '2(b) gain K2'], ['wc2', 'K2'], ['ωc2', 'K2'], true)
    : [item('2a', '2(a) Frekuensi cut-off ωc2', false, ''), item('2b', '2(b) gain K2', false, '')];
  return [
    ...setup, ...gate(setup, meas),
    pctItem('3a', '3(a) %ΔK', answers, 'dK_B', '%ΔK', 'K1', 'K2', 'K1', 'K2', ownKind(gate(setup, meas), '2b')),
    textItem('3b', '3(b) Faktor yang berpengaruh (K)', answers, 'fK_B', FACT_B),
    pctItem('3c', '3(c) %Δω', answers, 'dW_B', '%Δω', 'wc1', 'wc2', 'ωc1', 'ωc2'),
    textItem('3d', '3(d) Faktor yang berpengaruh (ω)', answers, 'fW_B', FACT_B),
  ];
}

const RES_PARTS = type => (E.CIRCUIT_TYPES[type] ?? []).filter(p => p.startsWith('R'));

function resistorItem(bench, answers) {
  const label = '(b) Resistor yang dipakai';
  const raw = String(answers?.res ?? '').trim();
  if (!raw) return item('res', label, false, 'List the resistors you used');
  const { cands, bad } = parseList(raw);
  if (bad.length) return item('res', label, false, `Cannot read ${bad.map(b => `"${b}"`).join(', ')} as resistor values`);
  const parts = RES_PARTS(bench.circuit.type);
  const noms = parts.map(p => bench.circuit.parts[p].nom);
  const left = [...noms], extra = [];
  for (const vs of cands) {
    let i = -1;
    for (const v of vs) { i = left.findIndex(n => near(v, n, TOL.partRel)); if (i >= 0) break; }
    if (i >= 0) left.splice(i, 1); else extra.push(vs[0]);
  }
  if (!extra.length && !left.length) return item('res', label, true, `Matches the ${parts.length} resistor${parts.length > 1 ? 's' : ''} on the board`);
  const msgs = [];
  if (extra.length) msgs.push(`${extra.map(v => eng(v, 'Ω')).join(', ')} listed but not on the board`);
  if (left.length) msgs.push(`${left.length} resistor${left.length > 1 ? 's' : ''} on the board missing from your list (this circuit uses ${parts.join(', ')})`);
  return item('res', label, false, msgs.join('; '));
}

function supplyItem(bench, answers) {
  const label = '(d) Tegangan power supply';
  const p = num(answers, 'vpos', 'V+'), n = num(answers, 'vneg', 'V−');
  if (p.err || n.err) return item('supply', label, false, p.err ?? n.err);
  const { vpos, vneg } = bench.circuit.rails;
  const msgs = [];
  const hits = (a, want) => a.vs.some(v => Math.abs(v - want) <= TOL.railAbs);
  if (!hits(p, vpos)) msgs.push(`V+ entered as ${fmt(p.v)} V but the op-amp's V+ is set to ${fmt(vpos)} V`);
  if (!hits(n, vneg)) {
    msgs.push(Math.abs(-n.v - vneg) <= TOL.railAbs ? `V− entered as ${fmt(n.v)} V; give it its sign (${fmt(vneg)} V)`
      : `V− entered as ${fmt(n.v)} V but the op-amp's V− is set to ${fmt(vneg)} V`);
  }
  return item('supply', label, msgs.length === 0, msgs.length ? msgs.join('; ') : `V+ ${fmt(vpos)} V, V− ${fmt(vneg)} V`);
}

function c1GainItem(bench) {
  const label = '(a) 0.4va ≤ vb < va';
  const g = E.truthGain(bench);
  if (g < 0) return item('a', label, false, 'The stage inverts, so vb is upside down and 0.4·va ≤ vb cannot hold; use a non-inverting arrangement');
  if (g < TOL.c1GainLo) return item('a', label, false, 'vb is below 0.4·va: the filter attenuates too much');
  if (g >= TOL.c1GainHi) return item('a', label, false, g > 1.0001 ? 'vb is larger than va: the stage amplifies' : 'vb is not below va (the gain is about 1, like a plain follower); the sheet needs vb < va');
  return item('a', label, true, 'vb lies between 0.4·va and va');
}

function clipItem(bench) {
  const label = '(c) vb tidak ter-clip';
  // Clipping is worst in the pass band: check the current setting and the same input at 10 Hz.
  const low = E.afgSet(bench, 0, 'freq', Math.min(bench.afg.ch[0].freq, 10), RND);
  const now = flagsAt(bench), lf = flagsAt(low);
  const { lo, hi } = E.outputWindow(bench.circuit.rails);
  const win = `with V+ = ${fmt(bench.circuit.rails.vpos)} V and V− = ${fmt(bench.circuit.rails.vneg)} V the LM741 output only swings between ${fmt(lo)} V and ${fmt(hi)} V`;
  if (now.currentLimited || lf.currentLimited) return item('clip', label, false, 'The op-amp output is current-limited (25 mA)');
  if (now.clipped) return item('clip', label, false, `vb is clipped: ${win}`);
  if (lf.clipped) return item('clip', label, false, `vb clips at low frequency (in the pass band): ${win}`);
  return item('clip', label, true, 'vb stays inside the op-amp output range');
}

function paperC1(bench, answers) {
  const setup = [inputItem(bench), activeItem(bench), loadItem(bench, 'noload', 'Tanpa beban', false), voutProbeItem(bench, 'probe', 'Probe osiloskop pada vout (vb)')];
  const ok = setup.every(x => x.ok);
  const circuitItems = ok ? [c1GainItem(bench), clipItem(bench), resistorItem(bench, answers)]
    : [item('a', '(a) 0.4va ≤ vb < va', false, ''), item('clip', '(c) vb tidak ter-clip', false, ''), resistorItem(bench, answers)];
  const meas = ok ? measuredPair(bench, answers, ['e', 'f', '(e) Frekuensi cut-off ωc3', '(f) gain K3'], ['wc3', 'K3'], ['ωc3', 'K3'], false)
    : [item('e', '(e) Frekuensi cut-off ωc3', false, ''), item('f', '(f) gain K3', false, '')];
  // (e)/(f) compare with the linear truth, which does not describe a clipped output (M5).
  const clipBad = ok && !circuitItems[1].ok
    ? meas.map(x => ({ ...x, ok: false, reason: `Fix the clipping first (c): ${circuitItems[1].reason}; ωc3 and K3 are only meaningful for an unclipped output` }))
    : meas;
  return [...setup, ...gate(setup, circuitItems.slice(0, 2)), circuitItems[2], supplyItem(bench, answers), ...gate(setup, clipBad)];
}

function c4Items(bench, answers) {
  const w4s = parseNums(answers?.wc4).filter(v => v > 0);
  const f = bench.afg.ch[0].freq, w = 2 * Math.PI * f;
  const out = [];
  if (!w4s.length) {
    out.push(item('4f', '4. AFG pada ω = 10ωc4', false, 'Enter ωc4 first'));
  } else {
    const hit = w4s.find(w4 => near(w, 10 * w4, TOL.c4FreqRel));
    const w4 = hit ?? w4s[0];
    out.push(item('4f', '4. AFG pada ω = 10ωc4', hit !== undefined,
      hit !== undefined ? `AFG ω = 2π·${eng(f, 'Hz')} ≈ 10 × your ωc4`
        : `AFG ω = 2π·${eng(f, 'Hz')} = ${fmt(w, 4)} rad/s; 10 × your ωc4 is ${fmt(10 * w4, 4)} rad/s (f = ${eng((10 * w4) / (2 * Math.PI), 'Hz')})`));
  }
  // Compare with what the bench shows at the AFG's current frequency. When the op-amp clips or
  // current-limits there, the linear transfer does not describe the screen: use the engine's
  // large-signal truth (scope Pk-Pk ratio / edge Phase measurement, or the fundamental; either is
  // accepted). A flat output (op-amp pinned at its current limit) has vo/vi ≈ 0 and no phase.
  const fl = flagsAt(bench);
  const distorted = fl.clipped || fl.currentLimited;
  const large = distorted && typeof E.truthLargeSignal === 'function' ? E.truthLargeSignal(bench, f) : null;
  const flat = !!large && !(large.ppRatio >= TOL.flatRatio);
  const lin = large ? null : E.truthTransfer(bench, f);
  const fin = v => typeof v === 'number' && Number.isFinite(v);
  const mags = (large ? [large.ppRatio, large.gain] : [lin.mag]).filter(fin);
  const phases = (large ? [large.edgePhaseDeg, large.phaseDeg] : [lin.phaseDeg]).filter(fin);
  const lenient = distorted && !large;
  const where = large ? "at the AFG's current frequency (output distorted by the op-amp limit; compared with the scope's Pk-Pk ratio / Phase measurement and with the fundamental)" : "at the AFG's current frequency";
  const FLAT = 'the output is flat because the LM741 is current-limited by the load';
  const g = num(answers, 'g10', 'vout/vin');
  if (flat) {
    if (g.err) out.push(item('4g', '4. vout/vin', false, `${g.err} (${FLAT}, so vout/vin ≈ 0)`));
    else {
      const zero = g.vs.some(v => Math.abs(v) < TOL.flatEntry);
      out.push(item('4g', '4. vout/vin', zero, zero ? `Accepted: ${FLAT}, so vout/vin ≈ 0` : `far off (too high): ${FLAT}, so vout/vin ≈ 0`));
    }
  } else if (g.err) out.push(item('4g', '4. vout/vin', false, g.err));
  else if (lenient || !mags.length) out.push(item('4g', '4. vout/vin', true, 'Accepted without comparing: the op-amp output is clipped or current-limited here, so a linear ratio is not well defined'));
  else if (mags.some(m => g.vs.some(v => near(Math.abs(v), m, TOL.c4MagRel)))) out.push(item('4g', '4. vout/vin', true, `Within ${TOL.c4MagRel * 100}% ${where}`));
  else if (Math.max(...mags) < TOL.gainFloor && g.vs.some(v => Math.abs(v) <= TOL.gainFloor)) {
    out.push(item('4g', '4. vout/vin', true, 'Accepted: vout/vin here is below what the scope can resolve, so ≈0 is right'));
  }
  else if (mags.some(m => g.vs.some(v => v < 0 && near(10 ** (v / 20), m, TOL.c4MagRel)))) out.push(item('4g', '4. vout/vin', false, 'That looks like dB; the sheet asks for the ratio vout/vin'));
  else {
    const v = closest(g.vs.map(Math.abs).filter(x => x > 0).concat([Math.abs(g.v)]), mags[0]);
    out.push(item('4g', '4. vout/vin', false, `${offBy(v, mags[0])} ${where} (tolerance ${TOL.c4MagRel * 100}%)`));
  }

  const p = num(answers, 'ph10', 'the phase');
  const lbl = '4. Beda phase vo terhadap vi';
  if (flat) out.push(item('4p', lbl, true, `Not required: ${FLAT}, so its phase is undefined`));
  else if (p.err) out.push(item('4p', lbl, false, p.err));
  else if (lenient || !phases.length) out.push(item('4p', lbl, true, 'Accepted without comparing: the op-amp output is clipped or current-limited here'));
  else {
    const within = sgn => phases.find(t => p.vs.some(v => Math.abs(E.wrapDeg(sgn * v - t)) <= TOL.c4DegAbs));
    const hit = within(1), flip = within(-1);
    if (hit !== undefined) out.push(item('4p', lbl, true, `Within ${TOL.c4DegAbs}° ${where}`));
    else if (flip !== undefined) out.push(item('4p', lbl, true, `Accepted with the sign flipped: by the electrical convention the phase is ${flip < 0 ? 'negative (vo lags vi)' : 'positive (vo leads vi)'}`));
    else {
      const e = E.wrapDeg(p.v - phases[0]);
      out.push(item('4p', lbl, false, `${degOff(e)} ${where} (tolerance ${TOL.c4DegAbs}°)`.replace(/^./, c => c.toUpperCase())));
    }
  }
  return out;
}

function paperC2(bench, answers) {
  const setup = [inputItem(bench), activeItem(bench), loadItem(bench, 'load', 'Beban induktor pada output filter aktif', true), voutProbeItem(bench, 'probe', 'Probe osiloskop pada vout')];
  const ok = setup.every(x => x.ok);
  const meas = ok ? measuredPair(bench, answers, ['2a', '2b', '2(a) Frekuensi cut-off ωc4', '2(b) gain K4'], ['wc4', 'K4'], ['ωc4', 'K4'], true)
    : [item('2a', '2(a) Frekuensi cut-off ωc4', false, ''), item('2b', '2(b) gain K4', false, '')];
  const c4 = c4Items(bench, answers);
  const c4setup = [inputItem(bench), activeItem(bench), voutProbeItem(bench, 'probe', '')];
  return [
    ...setup, ...gate(setup, meas),
    pctItem('3a', '3(a) %ΔK', answers, 'dK_C', '%ΔK', 'K3', 'K4', 'K3', 'K4', ownKind(gate(setup, meas), '2b')),
    textItem('3b', '3(b) Faktor yang berpengaruh (K)', answers, 'fK_C', FACT_C),
    pctItem('3c', '3(c) %Δω', answers, 'dW_C', '%Δω', 'wc3', 'wc4', 'ωc3', 'ωc4'),
    textItem('3d', '3(d) Faktor yang berpengaruh (ω)', answers, 'fW_C', FACT_C),
    ...gate(c4setup, c4),
  ];
}

// ---------------------------------------------------------------- RLC (practice paper)

const OUT_TEXT = { rlc_bpf: 'R (band-pass)', rlc_lpf: 'C (low-pass)', rlc_hpf: 'L (high-pass)', rlc_bsf: 'L+C (band-stop)' };
/** How to find resonance on the bench, per response kind (no numbers). */
const TUNE = {
  bandpass: 'resonance is where vout is largest and in phase with vin',
  lowpass: 'resonance is where vout lags vin by 90° (vout is near its peak)',
  highpass: 'resonance is near the peak of vout, where vout leads vin by about 90°',
  bandstop: 'resonance is the notch, where vout is smallest',
};
const TWO_EDGES = ['bandpass', 'bandstop'];

const RESONANCE = new WeakMap();
const resonanceOf = bench => {
  if (!RESONANCE.has(bench)) RESONANCE.set(bench, E.truthResonance(bench));
  return RESONANCE.get(bench);
};
/** Frequencies a student may fairly call f0: the series resonance, plus for low/high-pass the peak and the ±90° point. */
function f0Candidates(tr) {
  const c = [tr.f0];
  if (!TWO_EDGES.includes(tr.kind)) for (const f of [tr.fPeak, tr.f90]) if (f > 0) c.push(f);
  return c;
}
const posNums = (answers, key) => parseNums(answers?.[key]).filter(v => v > 0);
const cap1 = s => s.replace(/^./, c => c.toUpperCase());

function rlcSetup(bench) {
  const t = bench.circuit.type, lbl = '1. Untai RLC seri terpasang (R, L, C dari kit)';
  let circ;
  if (!E.isRlc(t)) circ = item('r1.circ', lbl, false, `The circuit is ${TYPE_TEXT[t] ?? t}; choose one of the "Series RLC" circuits in the bench strip`);
  else if (bench.circuit.load?.on) circ = item('r1.circ', lbl, false, 'The inductor load on vout is connected; turn it off (it is not part of the series RLC)');
  else circ = item('r1.circ', lbl, true, `Series RLC, vout across ${OUT_TEXT[t]}`);
  const c = bench.afg.ch[0], why = [];
  if (c.wave !== 'sine') why.push(`CH1 wave is ${WAVE_NAME[c.wave] ?? c.wave}; use a sine (Wave → Sine)`);
  if (!c.on) why.push('CH1 output is off (press the CH1 key so it lights)');
  return [
    circ,
    item('r1.in', '1. Input AFG CH1: sinus', why.length === 0, why.length ? why.join('; ') : 'Sine on AFG CH1, output on'),
    probeItem(bench, 'r1.ch1', '1. Channel 1 osiloskop pada vin', 0, AFG_NODES),
    probeItem(bench, 'r1.ch2', '1. Channel 2 osiloskop pada vout', 1, ['vout']),
  ];
}

/** Part 2: measured f0 and vout/vin there; both need the AFG at resonance when they tick. */
function rlcPart2(bench, answers, tr) {
  const fA = bench.afg.ch[0].freq, cands = f0Candidates(tr);
  const atF0 = cands.some(f => near(fA, f, TOL.rlcF0Rel));
  const notAt = `Leave the AFG at resonance while this is checked: ${eng(fA, 'Hz')} is not within ${TOL.rlcF0Rel * 100}% of f0 (${TUNE[tr.kind]})`;

  let f0;
  const L0 = '2. f0 terukur (AFG pada f0)', a = num(answers, 'r_f0', 'f0');
  const pos = a.err ? [] : a.vs.filter(v => v > 0);
  if (a.err) f0 = item('r2.f0', L0, false, a.err);
  else if (!pos.length) f0 = item('r2.f0', L0, false, 'f0 must be positive');
  else {
    const hit = pos.find(v => cands.some(f => near(v, f, TOL.rlcF0Rel)));
    if (hit === undefined) {
      const v = closest(pos, tr.f0);
      f0 = pos.some(x => cands.some(f => near(x / (2 * Math.PI), f, TOL.rlcF0Rel)))
        ? item('r2.f0', L0, false, 'f0 looks like ω0 in rad/s; enter f0 in Hz (f0 = ω0/2π)')
        : item('r2.f0', L0, false, `f0 is ${offBy(v, tr.f0)} (tolerance ${TOL.rlcF0Rel * 100}%)${readNote(a, v)}`);
    } else f0 = atF0 ? item('r2.f0', L0, true, `Within ${TOL.rlcF0Rel * 100}% of the resonance, AFG at f0${readNote(a, hit)}`) : item('r2.f0', L0, false, notAt);
  }

  let g;
  const L1 = '2. vout/vin pada f0', b = num(answers, 'r_g0', 'vout/vin');
  const refs = [tr.gainAtF0, E.truthTransfer(bench, fA).mag];
  if (tr.fPeak && !TWO_EDGES.includes(tr.kind)) refs.push(tr.peakGain);
  if (b.err) g = item('r2.g', L1, false, b.err);
  else {
    const vs = b.vs.map(Math.abs);
    let ok = refs.some(r => vs.some(v => near(v, r, TOL.rlcGainRel)));
    let why = ok ? `Within ${TOL.rlcGainRel * 100}% of vout/vin at resonance` : null;
    if (!ok && Math.min(...refs) < TOL.gainFloor && vs.some(v => v <= TOL.gainFloor)) { ok = true; why = 'Accepted: vout/vin at the notch is below what the scope can resolve, so ≈0 is right'; }
    if (!ok) {
      if (b.vs.some(v => v < 0 && refs.some(r => near(10 ** (v / 20), r, TOL.rlcGainRel)))) why = 'That looks like dB; this box wants the ratio vout/vin';
      else {
        const v = closest(vs.filter(x => x > 0).concat([Math.abs(b.v) || 1e-12]), refs[0]);
        why = `vout/vin is ${offBy(v, refs[0])} (tolerance ${TOL.rlcGainRel * 100}%)${readNote(b, v)}`;
      }
    }
    g = ok && !atF0 ? item('r2.g', L1, false, notAt) : item('r2.g', L1, ok, why);
  }
  return [f0, g];
}

/** Part 3: fL, fH (10 %), BW and Q (own arithmetic, 15 % of truth). Band-pass / band-stop only. */
function rlcPart3(answers, tr, type) {
  const ids = [['r3.fL', '3. fL'], ['r3.fH', '3. fH'], ['r3.bw', '3. BW = fH − fL'], ['r3.Q', '3. Q = f0/BW']];
  if (!TWO_EDGES.includes(tr.kind)) {
    const why = `fL and fH (−3 dB on both sides of f0) belong to vout across R (band-pass) or across L+C (band-stop); here vout is across ${OUT_TEXT[type]}. Choose the band-pass for part 3`;
    return ids.map(([id, l]) => item(id, l, false, why));
  }
  const edge = ([id, l], key, name, truth) => {
    const a = num(answers, key, name);
    if (a.err) return item(id, l, false, a.err);
    const pos = a.vs.filter(v => v > 0);
    if (!pos.length) return item(id, l, false, `${name} must be positive`);
    if (truth === null) return item(id, l, true, `Accepted without comparing: there is no ${name} in 1 mHz…1 GHz for this circuit`);
    const hit = pos.find(v => near(v, truth, TOL.rlcEdgeRel));
    if (hit !== undefined) return item(id, l, true, `${name} within ${TOL.rlcEdgeRel * 100}% of the true −3 dB point${readNote(a, hit)}`);
    if (pos.some(v => near(v / (2 * Math.PI), truth, TOL.rlcEdgeRel))) return item(id, l, false, `${name} looks like rad/s; enter it in Hz`);
    const v = closest(pos, truth);
    return item(id, l, false, `${name} is ${offBy(v, truth)} (tolerance ${TOL.rlcEdgeRel * 100}%)${readNote(a, v)}`);
  };
  const out = [edge(ids[0], 'r_fL', 'fL', tr.fL), edge(ids[1], 'r_fH', 'fH', tr.fH)];

  // BW from the user's own fL and fH, then against the truth
  const [idB, lB] = ids[2], bw = num(answers, 'r_bw', 'BW');
  const fLs = posNums(answers, 'r_fL'), fHs = posNums(answers, 'r_fH');
  const arith = (v, w) => Math.abs(v - w) <= TOL.arithRel * Math.abs(w);
  if (bw.err) out.push(item(idB, lB, false, bw.err));
  else if (!fLs.length || !fHs.length) out.push(item(idB, lB, false, 'Enter fL and fH first'));
  else {
    const wants = fLs.flatMap(l => fHs.map(h => h - l));
    const mine = bw.vs.find(v => wants.some(w => arith(v, w)));
    if (mine === undefined) {
      const w = wants[0];
      out.push(item(idB, lB, false, bw.vs.some(v => wants.some(x => arith(v, -x))) ? 'BW = fH − fL is positive (fH is the upper frequency)'
        : `From your fL = ${fmt(fLs[0], 4)} and fH = ${fmt(fHs[0], 4)}, fH − fL = ${fmt(w, 4)} Hz, not ${fmt(bw.v, 4)}`));
    } else if (tr.bw === null) out.push(item(idB, lB, true, 'Consistent with your fL and fH (no true bandwidth to compare in 1 mHz…1 GHz)'));
    else {
      out.push(item(idB, lB, near(mine, tr.bw, TOL.rlcBwQRel), near(mine, tr.bw, TOL.rlcBwQRel)
        ? `Consistent with your fL and fH, within ${TOL.rlcBwQRel * 100}% of the true bandwidth`
        : `Consistent with your fL and fH, but ${offBy(mine, tr.bw)} (tolerance ${TOL.rlcBwQRel * 100}%)`));
    }
  }

  // Q from the user's own f0 (part 2) and BW, then against the truth
  const [idQ, lQ] = ids[3], q = num(answers, 'r_Q', 'Q');
  const f0s = posNums(answers, 'r_f0'), bws = posNums(answers, 'r_bw');
  if (q.err) out.push(item(idQ, lQ, false, q.err));
  else if (!f0s.length || !bws.length) out.push(item(idQ, lQ, false, 'Enter f0 (part 2) and BW first'));
  else {
    const wants = f0s.flatMap(f => bws.map(b => f / b));
    const mine = q.vs.find(v => wants.some(w => arith(v, w)));
    if (mine === undefined) {
      let why = `From your f0 = ${fmt(f0s[0], 4)} Hz and BW = ${fmt(bws[0], 4)} Hz, f0/BW = ${fmt(wants[0], 4)}, not ${fmt(q.v, 4)}`;
      if (q.vs.some(v => wants.some(w => arith(v, 1 / w)))) why = 'You divided BW by f0; Q = f0/BW';
      else if (q.vs.some(v => wants.some(w => arith(v, w * 2 * Math.PI) || arith(v, w / (2 * Math.PI))))) why = 'Q mixes rad/s and Hz; use f0 and BW both in Hz';
      out.push(item(idQ, lQ, false, why));
    } else if (tr.Q === null) out.push(item(idQ, lQ, true, 'Consistent with your f0 and BW (no true Q to compare)'));
    else {
      out.push(item(idQ, lQ, near(mine, tr.Q, TOL.rlcBwQRel), near(mine, tr.Q, TOL.rlcBwQRel)
        ? `Consistent with your f0 and BW, within ${TOL.rlcBwQRel * 100}% of the true Q`
        : `Consistent with your f0 and BW, but ${offBy(mine, tr.Q)} (tolerance ${TOL.rlcBwQRel * 100}%)`));
    }
  }
  return out;
}

/** Part 4: phase at f0 (band-pass), attenuation at fL or fH (band-pass / band-stop). */
function rlcPart4(bench, answers, tr, type) {
  const fA = bench.afg.ch[0].freq, H = E.truthTransfer(bench, fA);
  const LP = '4. Beda fase vout–vin pada f0 ≈ 0° (output pada R)';
  let ph;
  const a = num(answers, 'r_ph', 'the phase');
  if (tr.kind !== 'bandpass') ph = item('r4.ph', LP, false, `This item is for vout across R (band-pass), where vout is in phase with vin at resonance; here vout is across ${OUT_TEXT[type]}`);
  else if (a.err) ph = item('r4.ph', LP, false, a.err);
  else if (Math.abs(H.phaseDeg) > TOL.rlcPhaseAbs) ph = item('r4.ph', LP, false, `At the AFG's ${eng(fA, 'Hz')} vout is not in phase with vin: set the AFG to resonance (part 2) and read the phase there`);
  else {
    const hit = a.vs.find(v => Math.abs(E.wrapDeg(v - H.phaseDeg)) <= TOL.rlcPhaseAbs && Math.abs(v) <= TOL.rlcPhaseAbs);
    ph = hit !== undefined ? item('r4.ph', LP, true, `Within ${TOL.rlcPhaseAbs}°: vout in phase with vin at resonance`)
      : item('r4.ph', LP, false, `${cap1(degOff(E.wrapDeg(a.v - H.phaseDeg)))} (tolerance ${TOL.rlcPhaseAbs}°)`);
  }

  const LD = '4. Atenuasi pada fL atau fH ≈ −3 dB';
  let db;
  const d = num(answers, 'r_db', 'the attenuation');
  const rel = 20 * Math.log10(H.mag / tr.refGain), absDb = 20 * Math.log10(H.mag);
  const targets = [rel, absDb];
  if (!TWO_EDGES.includes(tr.kind)) db = item('r4.db', LD, false, `fL and fH belong to vout across R (band-pass) or L+C (band-stop); here vout is across ${OUT_TEXT[type]}`);
  else if (d.err) db = item('r4.db', LD, false, d.err);
  else if (!(Math.abs(rel + 10 * Math.log10(2)) <= TOL.rlcDbAbs)) db = item('r4.db', LD, false, `The AFG (${eng(fA, 'Hz')}) is not at fL or fH: set it to one of the −3 dB frequencies (part 3) while this is checked`);
  else if (d.vs.some(v => targets.some(t => Math.abs(v - t) <= TOL.rlcDbAbs))) db = item('r4.db', LD, true, `Within ${TOL.rlcDbAbs} dB at the AFG frequency`);
  else if (d.vs.some(v => targets.some(t => Math.abs(-v - t) <= TOL.rlcDbAbs))) db = item('r4.db', LD, true, 'Accepted as an attenuation of 3 dB; as A = 20 log10(vout/vin) it is negative');
  else if (d.vs.some(v => v > 0 && v < 1.5 && targets.some(t => Math.abs(20 * Math.log10(v) - t) <= TOL.rlcDbAbs))) db = item('r4.db', LD, false, 'That looks like the ratio vout/vin; this box wants 20 log10(vout/vin) in dB');
  else {
    const e = d.v - rel;
    db = item('r4.db', LD, false, `${Math.abs(e) < 3 ? 'Slightly' : 'Far off:'} too ${e > 0 ? 'high' : 'low'} (tolerance ±${TOL.rlcDbAbs} dB)`);
  }
  return [ph, db];
}

/** Part 5: theoretical f0 from the nominal L and C, and % difference from the measured f0. */
function rlcPart5(bench, answers) {
  const L5 = '5. f0 teoretis = 1/(2π√(LC))';
  let th;
  const a = num(answers, 'r_f0t', 'f0 teoretis');
  if (!E.isRlc(bench.circuit.type)) th = item('r5.f0t', L5, false, 'Build the series RLC first: f0 is computed from the nominal L and C on the board');
  else if (a.err) th = item('r5.f0t', L5, false, a.err);
  else {
    const { L, C } = bench.circuit.parts, ft = 1 / (2 * Math.PI * Math.sqrt(L.nom * C.nom));
    const pos = a.vs.filter(v => v > 0), on = `from L = ${eng(L.nom, 'H')} and C = ${eng(C.nom, 'F')}`;
    const hit = pos.find(v => near(v, ft, TOL.rlcTheoryRel));
    if (hit !== undefined) th = item('r5.f0t', L5, true, `Matches 1/(2π√(LC)) ${on}`);
    else if (pos.some(v => near(v, 2 * Math.PI * ft, TOL.rlcTheoryRel))) th = item('r5.f0t', L5, false, `That is ω0 = 1/√(LC) in rad/s; f0 = ω0/2π in Hz`);
    else if (!pos.length) th = item('r5.f0t', L5, false, 'f0 teoretis must be positive');
    else th = item('r5.f0t', L5, false, `${cap1(offBy(closest(pos, ft), ft))} for 1/(2π√(LC)) ${on} (tolerance ${TOL.rlcTheoryRel * 100}%)`);
  }
  return [th, pctItem('r5.pct', '5. % selisih f0 terukur terhadap f0 teoretis', answers, 'r_pct', '% selisih', 'r_f0t', 'r_f0', 'f0 teoretis', 'f0 terukur')];
}

function paperRLC(bench, answers) {
  const setup = rlcSetup(bench);
  const tr = E.isRlc(bench.circuit.type) ? resonanceOf(bench) : null;
  const blank = ids => ids.map(([id, l]) => item(id, l, false, ''));
  const meas = tr ? [...rlcPart2(bench, answers, tr), ...rlcPart3(answers, tr, bench.circuit.type), ...rlcPart4(bench, answers, tr, bench.circuit.type)]
    : blank([['r2.f0', '2. f0 terukur (AFG pada f0)'], ['r2.g', '2. vout/vin pada f0'], ['r3.fL', '3. fL'], ['r3.fH', '3. fH'],
      ['r3.bw', '3. BW = fH − fL'], ['r3.Q', '3. Q = f0/BW'], ['r4.ph', '4. Beda fase vout–vin pada f0 ≈ 0° (output pada R)'], ['r4.db', '4. Atenuasi pada fL atau fH ≈ −3 dB']]);
  return [...setup, ...gate(setup, meas), ...rlcPart5(bench, answers)];
}

const BUILDERS = { A1: paperA1, A2: paperA2, A3: paperA3, A4: paperA4, RLC: paperRLC, B1: paperB1, B2: paperB2, C1: paperC1, C2: paperC2 };
const ALIAS = { 'B2/B3': 'B2', B3: 'B2', 'C2–C4': 'C2', 'C2-C4': 'C2', C3: 'C2', C4: 'C2' };

/** Canonical paper id ('B2/B3' → 'B2', 'C2-C4' → 'C2'), or null. */
export const paperIdOf = id => (BUILDERS[id] ? id : ALIAS[id] ?? null);

/** Check one paper against the bench and the typed answers. Pure. */
export function check(paperId, bench, answers = {}) {
  const id = paperIdOf(paperId);
  if (!id) throw new RangeError(`unknown paper ${paperId}`);
  try {
    return BUILDERS[id](bench, answers ?? {});
  } catch (e) {
    return [item('error', 'Bench', false, `The bench state cannot be evaluated: ${e.message}`)];
  }
}
