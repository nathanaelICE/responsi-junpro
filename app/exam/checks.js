// Pure checkers: check(paperId, bench, answers) → [{ id, label, ok, reason }].
// They read only the bench, the typed answers and the engine's truth helpers. Reasons are in
// English and never print a truth value: they say "too high"/"too low" and by roughly how much.
// Numbers that come from the sheet itself (3.5 V, 1 kHz, 180°) or from the user's own entries
// and settings may be quoted.

import * as E from '../engine/index.js';
import { parseNum, parseList, eng } from './parse.js';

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
  c1GainHi: 0.98,      // vb < va: a follower (≈ 0.99999) must not pass
  partRel: 0.01,       // resistor values vs the nominal kit values
  railAbs: 0.05,       // V
  c4FreqRel: 0.15,     // AFG ω vs 10 · (user's ωc4)
  c4MagRel: 0.15,      // vout/vin at 10 ωc4
  c4DegAbs: 10,        // phase at 10 ωc4
};

const RND = () => 0.5; // acquire() only uses rnd for an untriggered Auto trace, which fails anyway
const AFG_NODES = ['afg1', 'vin'];
const V1_A = { wave: 'sine', freq: 1000, amp: 4, offset: 1.5, phase: 0 };   // 1.5 + 2 sin(2000πt)
const V1_BC = { wave: 'sine', freq: null, amp: 1.6, offset: 1, phase: null }; // 1 + 0.8 sin(ωt)

const item = (id, label, ok, reason) => ({ id, label, ok: !!ok, reason });
const near = (a, b, rel) => Math.abs(a / b - 1) <= rel;
const fmt = (v, d = 3) => String(+Number(v).toPrecision(d));

/** "too high by about 23%" — relative error of entry vs truth without printing the truth. */
export function offBy(entry, truth) {
  const e = entry / truth - 1;
  const pct = Math.round(Math.abs(e) * 100);
  const dir = e > 0 ? 'too high' : 'too low';
  if (!Number.isFinite(e)) return 'not comparable';
  return pct === 0 ? `slightly ${dir}` : `${dir} by about ${pct}%`;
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
const NODE_NAME = { afg1: 'AFG CH1 / vin', vin: 'vin', afg2: 'AFG CH2', vout: 'vout', gnd: 'ground (not connected)' };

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

/** Read a typed answer: { v } or { err } (err = reason text). */
function num(answers, key, name) {
  const raw = answers?.[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return { err: `Enter ${name}` };
  const v = parseNum(raw);
  if (v === null) return { err: `Cannot read "${raw}" as a number for ${name}` };
  return { v };
}

function wcItem(id, label, answers, key, name, truthW) {
  const a = num(answers, key, name);
  if (a.err) return item(id, label, false, a.err);
  if (!(a.v > 0)) return item(id, label, false, `${name} must be positive`);
  if (near(a.v, truthW, TOL.measRel)) return item(id, label, true, `${name} within ${TOL.measRel * 100}% of the true cutoff`);
  if (near(a.v * 2 * Math.PI, truthW, TOL.measRel)) {
    return item(id, label, false, `${name} looks like a frequency in Hz; the sheet asks for ω in rad/s (ω = 2πf)`);
  }
  return item(id, label, false, `${name} is ${offBy(a.v, truthW)} (tolerance ${TOL.measRel * 100}%)`);
}

/**
 * K against the truth. The sheet writes vo/vi = K/(s + ωc) but calls K "gain", so both readings
 * are accepted: the plain low-frequency gain |vo/vi|, or K = gain × ωc (checked through the gain it
 * implies with the user's own ωc, and against gain × true ωc).
 */
function kItem(id, label, answers, key, name, wcKey, gainAbs, truthW) {
  const a = num(answers, key, name);
  if (a.err) return item(id, label, false, a.err);
  const K = Math.abs(a.v);
  if (!(K > 0)) return item(id, label, false, `${name} must not be zero`);
  const sign = a.v < 0 ? ' (sign ignored)' : '';
  if (near(K, gainAbs, TOL.measRel)) return item(id, label, true, `${name} matched as the low-frequency gain vo/vi, within ${TOL.measRel * 100}%${sign}`);
  const wc = parseNum(answers?.[wcKey]);
  const implied = wc > 0 ? K / wc : null;
  if ((implied !== null && near(implied, gainAbs, TOL.measRel)) || near(K, gainAbs * truthW, TOL.measRel)) {
    return item(id, label, true, `${name} matched as gain × ωc (the K of K/(s + ωc)), within ${TOL.measRel * 100}%${sign}`);
  }
  // Neither: report against the reading whose scale is closer.
  const lg = Math.abs(Math.log(K / gainAbs)), lp = Math.abs(Math.log(K / (gainAbs * truthW)));
  if (lp < lg) {
    const off = implied !== null ? offBy(implied, gainAbs) : offBy(K, gainAbs * truthW);
    return item(id, label, false, `${name} read as gain × ωc: ${off} (tolerance ${TOL.measRel * 100}%)`);
  }
  return item(id, label, false, `${name} read as the low-frequency gain vo/vi: ${offBy(K, gainAbs)} (tolerance ${TOL.measRel * 100}%)`);
}

/** When no linear first-order K/(s+ωc) is well defined, accept any positive entry and say why. */
function lenientItem(id, label, answers, key, name, why) {
  const a = num(answers, key, name);
  if (a.err) return item(id, label, false, a.err);
  if (!(Math.abs(a.v) > 0)) return item(id, label, false, `${name} must not be zero`);
  return item(id, label, true, `Accepted without comparing: ${why}. Check that your %Δ arithmetic below is consistent`);
}

/** %Δ = |new − old| / old × 100 from the user's own numbers. */
function pctItem(id, label, answers, key, name, oldKey, newKey, oldName, newName) {
  const a = num(answers, key, name);
  const o = parseNum(answers?.[oldKey]), n = parseNum(answers?.[newKey]);
  if (o === null || n === null) return item(id, label, false, `Enter ${oldName} and ${newName} first`);
  if (o === 0) return item(id, label, false, `${oldName} is zero, so ${name} is undefined`);
  if (a.err) return item(id, label, false, a.err);
  const want = (Math.abs(n - o) / Math.abs(o)) * 100;
  const ok = v => Math.abs(v - want) <= Math.max(TOL.pctAbs, TOL.pctRel * want);
  if (ok(a.v)) return item(id, label, true, `Consistent with your ${oldName} and ${newName}`);
  if (a.v < 0 && ok(-a.v)) return item(id, label, false, `The sheet's definition takes the absolute value, so ${name} is not negative`);
  if (ok(a.v * 100)) return item(id, label, false, `${name} looks like a fraction; multiply by 100 for percent`);
  if (n !== 0 && Math.abs(a.v - (Math.abs(n - o) / Math.abs(n)) * 100) <= Math.max(TOL.pctAbs, TOL.pctRel * want)) {
    return item(id, label, false, `You divided by ${newName}; the sheet divides by ${oldName}`);
  }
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
};

function voutProbeItem(bench, id, label) {
  const i = bench.probes.findIndex((p, k) => p.node === 'vout' && bench.scope.ch[k].on);
  if (i >= 0) return item(id, label, true, `${chName(i)} probe on vout`);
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
  const a = steady
    ? item('a', '(a) sinyal murni sinus (stabil, ter-trigger)', ready, ready ? "Steady, triggered sine (Trig'd)" : `Set-up first: ${firstBad.reason}`)
    : item('a', '(a) sinyal murni sinus (stabil, ter-trigger)', false, `Not steady: ${STATUS_WHY[acq.status] ?? acq.status}`);

  const cur = E.cursorReadout(bench, acq), c = bench.scope.cursor;
  const needV = () => {
    if (!ready) return `Set-up first: ${firstBad.reason}`;
    if (!cur) return 'Cursors are off; press Cursor twice for the V Cursor (two horizontal lines)';
    if (cur.mode !== 'v') return 'This is the H Cursor (time); press Cursor again for the V Cursor (horizontal lines) to read voltages';
    if (c.src !== 0) return 'The cursor source is CH2; read CH1';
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
  else if (!cur) per = item('c', '(c) Cursor: Periode', false, 'Cursors are off; press Cursor once for the H Cursor (two vertical lines)');
  else if (cur.mode !== 'h') per = item('c', '(c) Cursor: Periode', false, 'This is the V Cursor; the period needs the H Cursor (press Cursor until the vertical lines show)');
  else {
    const dt = Math.abs(cur.dt);
    per = item('c', '(c) Cursor: Periode', near(dt, T, TOL.cursorTRel),
      near(dt, T, TOL.cursorTRel) ? `Δt = ${eng(dt, 's')}, one period` : `Δt = ${eng(dt, 's')}; the H cursors should be one period (${eng(T, 's')}) apart`);
  }
  return [...setup, a, bmax, bmin, bpp, per];
}

function paperA3(bench) {
  const p = bench.probes[0], s = bench.scope.ch[0];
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
  const sb = [];
  if (p.sw !== 10) sb.push(`probe switch is x${p.sw}; "attenuasi 10 kali" is the x10 position`);
  if (s.atten !== 1) sb.push(`attenuation setting is ${s.atten}X, which scales the x10 probe back up; at 200 mV/div the sheet expects the 1X setting so the screen shows the attenuated (one tenth) signal`);
  if (!vdivIs(bench, 0, 0.2)) sb.push(`CH1 is at ${vdivText(s.vdiv)}; the sheet asks for 200 mV/div`);
  if (s.coupling !== 'ac') sb.push('coupling is not AC');
  const pre = base.slice(0, 2).find(x => !x.ok);
  probs.push(item('a', '(a) Tanpa attenuasi, 2 V/kotak', !pre && sa.length === 0, pre ? `Set-up first: ${pre.reason}` : sa.length ? sa.join('; ') : 'AC, x1, 1X, 2 V/div'));
  probs.push(item('b', '(b) Attenuasi 10 kali, 200 mV/kotak', !pre && sb.length === 0, pre ? `Set-up first: ${pre.reason}` : sb.length ? sb.join('; ') : 'AC, probe x10, 1X setting, 200 mV/div'));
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
  const cur = E.cursorReadout(bench, acq);
  let b;
  if (!cur || cur.mode !== 'h') b = 'Use the H Cursor (vertical lines) with H Unit ° to read the phase';
  else if (c.hUnit !== 'deg') b = 'H Unit is not °';
  else if (!cur.reading) b = 'No 100 % reference set, so the ° reading is blank';
  else {
    const d = Math.abs(cur.reading.delta);
    b = Math.abs(d - 180) <= TOL.cursorDegAbs ? null : `Cursor Δ reads ${fmt(d, 4)}°; the AFG phase difference is 180° — put cursor 1 on a CH1 peak and cursor 2 on the matching CH2 peak`;
  }
  out.push(item('b', '(b) Cursor: beda fase di osiloskop = beda fase di AFG', b === null, b ?? `Cursor Δ = ${fmt(Math.abs(cur.reading.delta), 4)}°, matches 180°`));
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

const measuredPair = (bench, answers, ids, keys, names, lenient) => {
  const cut = E.truthCutoff(bench);
  const why = lenient ? illDefined(bench, cut) : (cut?.w > 0 ? null : 'there is no first-order −3 dB point for this circuit');
  if (why) {
    return [lenientItem(ids[0], ids[2], answers, keys[0], names[0], why), lenientItem(ids[1], ids[3], answers, keys[1], names[1], why)];
  }
  const g = Math.abs(E.truthGain(bench));
  return [
    wcItem(ids[0], ids[2], answers, keys[0], names[0], cut.w),
    kItem(ids[1], ids[3], answers, keys[1], names[1], keys[0], g, cut.w),
  ];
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
    pctItem('3a', '3(a) %ΔK', answers, 'dK_B', '%ΔK', 'K1', 'K2', 'K1', 'K2'),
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
  const { values, bad } = parseList(raw);
  if (bad.length) return item('res', label, false, `Cannot read ${bad.map(b => `"${b}"`).join(', ')} as resistor values`);
  const parts = RES_PARTS(bench.circuit.type);
  const noms = parts.map(p => bench.circuit.parts[p].nom);
  const left = [...noms], extra = [];
  for (const v of values) {
    const i = left.findIndex(n => near(v, n, TOL.partRel));
    if (i >= 0) left.splice(i, 1); else extra.push(v);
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
  if (Math.abs(p.v - vpos) > TOL.railAbs) msgs.push(`V+ entered as ${fmt(p.v)} V but the op-amp's V+ is set to ${fmt(vpos)} V`);
  if (Math.abs(n.v - vneg) > TOL.railAbs) {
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
  if (g >= TOL.c1GainHi) return item('a', label, false, g > 1.0001 ? 'vb is larger than va: the stage amplifies' : 'vb is not below va (a plain follower passes va unchanged); the sheet needs vb < va');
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
  return [...setup, ...gate(setup, circuitItems.slice(0, 2)), circuitItems[2], supplyItem(bench, answers), ...gate(setup, meas)];
}

function c4Items(bench, answers) {
  const w4 = parseNum(answers?.wc4);
  const f = bench.afg.ch[0].freq, w = 2 * Math.PI * f;
  const out = [];
  if (!(w4 > 0)) {
    out.push(item('4f', '4. AFG pada ω = 10ωc4', false, 'Enter ωc4 first'));
  } else {
    out.push(item('4f', '4. AFG pada ω = 10ωc4', near(w, 10 * w4, TOL.c4FreqRel),
      near(w, 10 * w4, TOL.c4FreqRel) ? `AFG ω = 2π·${eng(f, 'Hz')} ≈ 10 × your ωc4`
        : `AFG ω = 2π·${eng(f, 'Hz')} = ${fmt(w, 4)} rad/s; 10 × your ωc4 is ${fmt(10 * w4, 4)} rad/s (f = ${eng((10 * w4) / (2 * Math.PI), 'Hz')})`));
  }
  // Compare with what the bench shows at the AFG's current frequency. When the op-amp clips or
  // current-limits there, the linear transfer does not describe the screen: use the engine's
  // large-signal truth (scope Pk-Pk ratio / edge Phase measurement, or the fundamental; either is
  // accepted) when it has one, else accept and say why.
  const fl = flagsAt(bench);
  const distorted = fl.clipped || fl.currentLimited;
  const large = distorted && typeof E.truthLargeSignal === 'function' ? E.truthLargeSignal(bench, f) : null;
  const lin = large ? null : E.truthTransfer(bench, f);
  const fin = v => typeof v === 'number' && Number.isFinite(v);
  const mags = (large ? [large.ppRatio, large.gain] : [lin.mag]).filter(fin);
  const phases = (large ? [large.edgePhaseDeg, large.phaseDeg] : [lin.phaseDeg]).filter(fin);
  const lenient = distorted && !large;
  const where = large ? "at the AFG's current frequency (output distorted by the op-amp limit; compared with the scope's Pk-Pk ratio / Phase measurement and with the fundamental)" : "at the AFG's current frequency";
  const g = num(answers, 'g10', 'vout/vin');
  if (g.err) out.push(item('4g', '4. vout/vin', false, g.err));
  else if (lenient || !mags.length) out.push(item('4g', '4. vout/vin', true, 'Accepted without comparing: the op-amp output is clipped or current-limited here, so a linear ratio is not well defined'));
  else if (mags.some(m => near(Math.abs(g.v), m, TOL.c4MagRel))) out.push(item('4g', '4. vout/vin', true, `Within ${TOL.c4MagRel * 100}% ${where}`));
  else if (g.v < 0 && mags.some(m => near(10 ** (g.v / 20), m, TOL.c4MagRel))) out.push(item('4g', '4. vout/vin', false, 'That looks like dB; the sheet asks for the ratio vout/vin'));
  else out.push(item('4g', '4. vout/vin', false, `${offBy(Math.abs(g.v), mags[0])} ${where} (tolerance ${TOL.c4MagRel * 100}%)`));

  const p = num(answers, 'ph10', 'the phase');
  const lbl = '4. Beda phase vo terhadap vi';
  if (p.err) out.push(item('4p', lbl, false, p.err));
  else if (lenient || !phases.length) out.push(item('4p', lbl, true, 'Accepted without comparing: the op-amp output is clipped or current-limited here'));
  else {
    const hit = phases.find(t => Math.abs(E.wrapDeg(p.v - t)) <= TOL.c4DegAbs);
    const flip = phases.find(t => Math.abs(E.wrapDeg(-p.v - t)) <= TOL.c4DegAbs);
    if (hit !== undefined) out.push(item('4p', lbl, true, `Within ${TOL.c4DegAbs}° ${where}`));
    else if (flip !== undefined) out.push(item('4p', lbl, true, `Accepted with the sign flipped: by the electrical convention the phase is ${flip < 0 ? 'negative (vo lags vi)' : 'positive (vo leads vi)'}`));
    else {
      const e = E.wrapDeg(p.v - phases[0]);
      out.push(item('4p', lbl, false, `About ${Math.round(Math.abs(e))}° too ${e > 0 ? 'high (too much lead)' : 'low (too much lag)'} ${where} (tolerance ${TOL.c4DegAbs}°)`));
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
    pctItem('3a', '3(a) %ΔK', answers, 'dK_C', '%ΔK', 'K3', 'K4', 'K3', 'K4'),
    textItem('3b', '3(b) Faktor yang berpengaruh (K)', answers, 'fK_C', FACT_C),
    pctItem('3c', '3(c) %Δω', answers, 'dW_C', '%Δω', 'wc3', 'wc4', 'ωc3', 'ωc4'),
    textItem('3d', '3(d) Faktor yang berpengaruh (ω)', answers, 'fW_C', FACT_C),
    ...gate(c4setup, c4),
  ];
}

const BUILDERS = { A1: paperA1, A2: paperA2, A3: paperA3, A4: paperA4, B1: paperB1, B2: paperB2, C1: paperC1, C2: paperC2 };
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
