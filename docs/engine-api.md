# Mini-bench engine API

Pure ES modules in `app/engine/` (no DOM, run under Node 24). Import everything from
`app/engine/index.js`. Spec: `docs/specs/2026-11-30-mini-bench.md` (part 1).
Tests: `npm test` (Node built-in runner, `tests/engine/*.test.js`).

Conventions

- **Units:** SI everywhere (V, A, s, Hz, Ω, F, H). Angles in **degrees**. AFG amplitude in **Vpp**,
  duty in **%**. Scope screen coordinates in **divisions**.
- **State** is one plain JSON-serialisable object (the *bench*). Nothing in it is a class instance;
  `JSON.parse(JSON.stringify(bench))` round-trips exactly (used for `localStorage`).
- **Reducers** take the whole bench and return a new bench (`(bench, ...args) => bench`); they never
  mutate their input. Anything not covered by a reducer is a plain patch of the documented fields.
- **Randomness** only through an injectable `rnd` argument (default `Math.random`, returns [0, 1)).
- **Hidden values** (`afg.hiddenPhase`, `circuit.parts.*.act`) live in the state but the UI must
  never display them, nor any computed cutoff/gain (`truth*` functions are for the checklist only).

## Bench state

`defaultBench(rnd = Math.random)` returns:

```js
{
  afg: {
    sel: 0,                          // 0 | 1 — selected channel (CH1/CH2 tab highlight)
    phaseSync: 'independent',        // 'independent' | 'sync'   (Utility → System → Phase Sync)
    hiddenPhase: <0…360>,            // deg, HIDDEN: extra CH2 phase in Independent mode
    ch: [ {                          // CH1, CH2 — factory: sine 1 kHz 100 mVpp 0 V 0° HighZ, off
      on: false,                     // output on/off (CH key backlight)
      wave: 'sine',                  // 'sine' | 'square' | 'ramp' | 'dc'
      freq: 1000,                    // Hz, 1 µHz … 30 MHz sine / 15 MHz square / 400 kHz ramp
      amp: 0.1,                      // Vpp as displayed, ≥ 1 mVpp; ≤ 20 (HighZ) / 10 (50 Ω)
      offset: 0,                     // V as displayed; |offset| + amp/2 ≤ 10 (HighZ) / 5 (50 Ω); for 'dc' it IS the level
      phase: 0,                      // deg, −360 … 360
      duty: 50,                      // %, 0.01 … 99.99 (square only)
      load: 'highz',                 // 'highz' | 50   (Utility → CHn Setting → Load)
    }, { …same… } ],
  },
  circuit: {
    type: 'none',                    // see CIRCUIT_TYPES below
    parts: {                         // every part always present; type decides which are used
      R1: { nom: 10000, act: <HIDDEN> },   // nom from KIT_R, act = nom ± 5 %
      R2: { nom: 10000, act },
      Rf: { nom: 10000, act },
      Rg: { nom: 10000, act },
      C:  { nom: 10e-9, act },             // nom from KIT_C, act = nom ± 10 %
      L:  { nom: 3.3e-3, act, r: 10 },     // series-RLC inductor: nom from KIT_L, act = nom ± 10 %, r = nominal winding resistance (Ω, no tolerance)
    },
    load:  { on: false, L: 10e-3, r: 25 }, // inductor on vout to ground: H, Ω (winding resistance)
    rails: { vpos: 5, vneg: -5 },          // V, op-amp supplies; vneg = 0 for single supply
  },
  probes: [                          // physical probe of scope CH1, CH2
    { node: 'afg1', sw: 1 },         // node: 'afg1' | 'afg2' | 'vin' | 'vout' | 'gnd' | 'vmid'; sw: 1 | 10 (probe body switch)
    { node: 'afg2', sw: 1 },
  ],
  scope: {                           // = defaultScope(), the manual's Default table
    ch: [ {
      on: true,                      // CH1 on, CH2 off by default
      coupling: 'dc',                // 'dc' | 'ac' | 'gnd'   status symbols "==" / "~" / ground
      vdiv: 0.1,                     // DISPLAYED V/div = VDIV_STEPS[k] × atten (1 mV…10 V at 1X)
      pos: 0,                        // vertical position, divisions from centre (ground marker), + = up
      atten: 1,                      // probe attenuation SETTING (ATTEN_STEPS, 1mX…1kX), default 1X
      invert: false,
    }, { on: false, …same… } ],
    tdiv: 10e-6,                     // s/div, TDIV_STEPS (5 ns … 100 s)
    hpos: 0,                         // s, time of the screen centre relative to the trigger point
    trig: {
      src: 0,                        // 0 | 1 (CH1 / CH2)
      slope: 'rise',                 // 'rise' | 'fall'
      level: 0,                      // displayed volts of the source channel
      mode: 'auto',                  // 'auto' | 'normal'
      coupling: 'dc',                // always 'dc'
    },
    acq: { state: 'run', frozen: null }, // state: 'run' | 'stop' | 'single' (armed); frozen: see Run/Stop
    cursor: {
      mode: 'off',                   // 'off' | 'h' | 'v'   h = H Cursor = two VERTICAL lines (time)
      sel: '1',                      // '1' | '2' | 'both' — which cursor the VARIABLE knob moves
      src: 0,                        // channel whose voltage the cursors read
      h: [3, 7],                     // H cursor x positions, divisions from the LEFT edge (0…10)
      v: [2, -2],                    // V cursor y positions, divisions from centre (−4…4)
      hUnit: 's',                    // 's' | 'hz' | '%' | 'deg'
      vUnit: 'base',                 // 'base' | '%'
      ref: { h: null, v: null },     // 100 % pair: h = [t1, t2] (s), v = [v1, v2] (V); set by cursorSetAs100
    },
    measure: [],                     // ≤ 8 × { kind, src } or { kind: 'Phase', src, src2 }
  },
}
```

Constants: `CIRCUIT_TYPES` (type → parts used):

| type | parts | network |
|---|---|---|
| `none` | – | vout = vin (same node) |
| `rc_lpf` | R1, C | R1 series, C to ground |
| `rc_hpf` | R1, C | C series, R1 to ground |
| `active_buffer` | R1, C | rc_lpf into an LM741 follower |
| `active_divider` | R1, R2, C | R1 series, C ∥ R2 to ground, follower: K = R2/(R1+R2), ωc = 1/((R1∥R2)C) |
| `active_noninv` | R1, C, Rf, Rg | rc_lpf into a non-inverting stage, K = 1 + Rf/Rg |
| `active_inv` | R1, Rf, C | R1 into the inverting input, Rf ∥ C feedback: K = −Rf/R1, ωc = 1/(Rf C) |
| `rlc_bpf` | R1, L, C | series RLC, vin –L– vmid –C– vout –R1– gnd: vout across R (band-pass) |
| `rlc_lpf` | R1, L, C | series RLC, vin –R1– vmid –L– vout –C– gnd: vout across C (low-pass, resonance peak) |
| `rlc_hpf` | R1, L, C | series RLC, vin –R1– vmid –C– vout –L– gnd: vout across L incl. its r (high-pass) |
| `rlc_bsf` | R1, L, C | series RLC, vin –R1– vout –L– vmid –C– gnd: vout across L+C (band-stop) |

Series RLC: exact phasor solution of the three-element ladder (admittances, so an open C at f = 0 is
exact) with the inductor as r + jωL, probe admittances on vout and vmid, the inductor load (if on) on
vout, and probes on vin loading the AFG's 50 Ω like every other type. The output element always sits
at the grounded end, as a grounded scope probe needs. `vmid` is the junction between the first two
elements (between L and C for `rlc_bsf`); in every other circuit `vmid` is not connected: it reads 0 V
and loads nothing.

`KIT_R` (49 E12 values, 100 Ω … 1 MΩ), `KIT_C` = `[1.2e-9, 10e-9, 16e-9, 100e-9, 1e-6, 10e-6]`,
`KIT_L` = `[5.6e-6, 100e-6, 1e-3, 3.3e-3, 10e-3, 100e-3]` with `KIT_L_DCR` = `[0.5, 1, 3, 10, 25, 200]` Ω
(same index; `inductorDcr(L)` looks one up), `isRlc(type)`, `RLC_OUT` (type → `'R' | 'C' | 'L' | 'LC'`),
`RLC_ORDER` (type → `{ chain, vout, vmid }`), `TOLERANCE = { R: 0.05, C: 0.1, L: 0.1 }`, `PROBE_LOAD = { 1: {R: 1e6, C: 116e-12}, 10: {R: 10e6, C: 12e-12} }`,
`LM741 = { gbw: 1e6, a0: 2e5, rOut: 75, swing: 1.5, iLim: 0.025 }`, `NODES`, `AFG_WAVES`, `AFG_ROUT = 50`,
`DIV_X = 10`, `DIV_Y = 8`, `ADC_DIV = 5`, `VDIV_STEPS` (13 values at 1X), `TDIV_STEPS`, `ATTEN_STEPS`,
`MEASUREMENTS` (kind → unit), `MAX_MEASUREMENTS = 8`, `AUTOSET_MIN_FREQ = 20`, `AUTOSET_MIN_VPP = 0.01`.

Plain patches (no reducer needed): `afg.sel`, `afg.phaseSync`; `circuit.type`, `circuit.load`,
`circuit.rails`; `probes[i]`; `scope.ch[i].on / pos / invert`; `scope.hpos`; `scope.trig.src / slope /
level / mode`; `scope.cursor.src`. (Trigger LEVEL knob push = level 0; POSITION knob push = 0.)
Unknown `circuit.type` or probe node makes `nodeSignals` throw `RangeError`.

## Functions

### Bench and signals

- `defaultBench(rnd?) → bench` — factory AFG (outputs off), circuit `none` with tolerances drawn, probes on afg1/afg2 x1, factory scope.
- `nodeSignals(bench) → { nodes: { afg1, afg2, vin, vout, gnd, vmid }, flags: { clipped, currentLimited } }` — node voltages as Signals (`vmid` = 0 V outside a series RLC). `afg1` and `vin` are the same node. `flags` describe the op-amp output (always false for passive types).
- A **Signal** is `{ f0, dc, h: [{ k, re, im }] }`: x(t) = dc + Σ Re((re + j·im)·e^{j2π k f0 t}); f0 = 0 is pure DC. Helpers: `evalSignal(sig, t)`, `sampleSignal(sig, t0, dt, n) → Float64Array`, `signalStats(sig) → {min, max, mean}`, `waveSignal({wave, freq, amp, offset, phase, duty})`, `dcSignal(v)` (handy for the AFG screen's preview).

### AFG (UTG932E)

- `afgSet(bench, ch, key, value, rnd?) → bench` — key ∈ `on, wave, freq, amp, offset, phase, duty, load`. Clamps to the limits (the value being set gives way; changing load or wave re-fits amp/offset/freq). Throws `RangeError` for an unknown key, wave or load. Toggling `on` or changing `freq` redraws `hiddenPhase` (also when a `wave` change clamps the frequency, e.g. sine 1 MHz → ramp 400 kHz).
- `afgToggleOutput(bench, ch, rnd?) → bench` — the CH1/CH2 key: selects the channel and toggles its output.
- `afgPreset(bench, rnd?) → bench` — Utility → System → Preset (factory AFG, outputs off).
- `afgRedrawPhase(bench, rnd?) → bench` — new hidden Independent-mode phase.
- `afgLimits(ch) → { ampMin, ampMax, peakMax, freqMin, freqMax }` — for the keypad/knob.
- `afgEmf(afg, ch) → Signal` — open-circuit EMF behind 50 Ω (HighZ: = display; Load 50 Ω: 2 × display).

### Circuit

- `setPart(bench, name, nominal, rnd?) → bench` — name ∈ `R1, R2, Rf, Rg, C, L`; nominal must be in `KIT_R` / `KIT_C` / `KIT_L` (else `RangeError`); draws the hidden actual value (L also gets its nominal `r`).
- `redrawKit(bench, rnd?) → bench` — "new kit": redraw every actual value (an inductor keeps its `r`).
- `isActive(type) → boolean`. `outputWindow(rails) → { lo, hi }` (op-amp output range, for the bench strip if wanted).

### Scope state reducers

- `scopeDefault(bench)` — Default key (scope only).
- `cycleCoupling(bench, ch)` — DC → AC → GND → DC.
- `stepVdiv(bench, ch, dir)` — dir +1 = next larger V/div; 1-2-5, 1 mV…10 V × attenuation, stops at the ends.
- `stepTdiv(bench, dir)` — dir +1 = slower (larger s/div).
- `stepAtten(bench, ch, dir)`, `setAtten(bench, ch, atten)` — Probe → Attenuation (VARIABLE) and "Set to 10X" (`setAtten(b, ch, 10)`). V/div and (if this channel is the trigger source) the trigger level scale with it, so the trace stays the same size on screen.
- `stepIndex(steps, value)` — nearest step index (for showing knob position).
- `channelSignal(bench, ch, nodes) → Signal` — what a channel displays, in displayed volts (÷ sw × atten, invert, AC mean removed, GND = 0). Ignores `on`.

### Acquisition, Run/Stop, Single

- `acquire(bench, { npts = 1000, rnd, nodes }?) → acq`:
  ```js
  {
    status: "Trig'd" | 'Auto' | 'Trig?' | 'Stop',   // top-bar trigger status
    triggered: boolean,
    npts, dt,                // s between points; point i is at x = i·DIV_X/(npts−1) div from the left
    t0,                      // s, time of the left edge relative to the trigger point (= hpos − 5·tdiv)
    traces: [ { y: Float64Array /* div from centre, clamped to ±ADC_DIV */, v: Float64Array /* displayed V */, clipped } | null,
              …CH2… ] | null,            // null = no new trace: KEEP DRAWING THE PREVIOUS ONE
    trigFreq: number | null, // Hz of the trigger source (bottom-right "F 1000.00Hz"; show "F <2Hz" below 2 Hz)
    markers: { ground: [div | null, div | null] /* zero markers, null when channel off */, trigLevel: div },
  }
  ```
  Run: triggered → `Trig'd`; not triggered → Auto mode free-runs (`Auto`, random time origin from `rnd` each call, so the trace walks), Normal mode returns `Trig?` with `traces: null`. Armed Single not yet triggered → `Trig?`, `traces: null`. Stop → `Stop`, re-renders the frozen record with the *current* V/div, position, time/div (`traces: null` if nothing was frozen). A trace is `null` when its channel is off. The trigger works on the source channel's input even if that channel is off.
- `pressRunStop(bench, rnd?)` — Run → Stop (freezes the screen into `scope.acq.frozen`); Stop or armed Single → Run.
- `pressSingle(bench)` — arms Single; completes at once if the trigger condition already holds.
- `settle(bench) → bench` — **call after every state change**: completes an armed Single when the trigger condition becomes true. Returns the same object when nothing changes.
- `findTrigger(sig, level, slope) → t | null` — first crossing in one period.

### Autoset and 50%

- `autoset(bench, nodes?) → { bench, ok, reason }` — Fit Screen: for each channel that is on and has a usable signal, V/div so the waveform incl. DC fits ±3.6 div and position 0; time/div ≥ 2.5 periods of the first usable channel; trigger source = that channel, level 50 %; hpos 0; Run. Never turns channels on. Fails (bench unchanged, `ok: false`) with reason `'no channel is on'`, `'signal below 20 Hz'` (includes DC), or `'signal below 10 mV'`.
- `trigger50(bench, nodes?) → bench` — 50% key.

### Measurements

- `addMeasurement(bench, kind, src = 0, src2 = 1)` — kind ∈ `MEASUREMENTS` keys: `Pk-Pk, Max, Min, Amplitude, Mean, RMS, Frequency, Period, Dutycycle, +Width, Phase`. Ignored when 8 are present. `RangeError` on unknown kind.
- `removeAllMeasurements(bench)` — Remove Measurement → Remove All.
- `measureAll(bench, acq) → [{ kind, src, src2?, value, unit, clipped }]` — the measurement strip.
- `measureTrace(acq, kind, src, src2?) → { value, unit, clipped }` — one item. `value` is `null` when not measurable (channel off, no trace, < 2 rising edges on screen for time items — so exactly one period on screen reads `null`, keep a little more than one period, flat signal). `clipped` = the trace hit the ADC range (show the value with a "?" if you like). Units: `V, Hz, s, %, °`. **Phase** = phase of Source2 relative to Source1 in (−180°, 180°], negative when Source2 lags.

### Cursors

- `pressCursorKey(bench)` — off → H → V → off.
- `cursorSelectNext(bench)` — H Cursor / V Cursor soft key again or Select: `'1' → '2' → 'both'`.
- `cursorMove(bench, delta)` — VARIABLE knob, delta in divisions (+ = right / up); clamped to the screen.
- `cycleHUnit(bench)` (S → Hz → % → °), `cycleVUnit(bench)` (Base → %).
- `cursorSetAs100(bench)` — "Set Cursor Positions As 100%" for the active cursor type.
- `cursorTimes(bench) → [t1, t2]`, `cursorVolts(bench) → [v1, v2]` — for drawing labels.
- `cursorReadout(bench, acq) → null | readout`:
  - H: `{ mode: 'h', unit, t: [t1, t2], dt, volts: [v1, v2] (from the source trace; null without one), dv, dvdt, reading: { c1, c2, delta } }`. `reading` per unit: `s` → times and Δt; `hz` → times and 1/|Δt|; `%` / `deg` → positions and Δ relative to the stored 100 % pair (×100 or ×360), `null` until a pair is set.
  - V: `{ mode: 'v', unit, volts: [v1, v2], dv, reading: { c1, c2, delta } }`; `base` → volts; `%` → relative to the V 100 % pair (`null` until set).

### Truth (checklist only)

- `truthTransfer(bench, f) → { re, im, mag, phaseDeg, limited, clipped, currentLimited }` — vout/vin at f with actual parts, load and probe loading (linear). The flags: does the op-amp clip / current-limit when CH1 (its current wave, amplitude, offset) is driven at f (f = 0 → `TRUTH_QUASI_DC` = 1 mHz)? `limited` = either. Always false for passive types. When `limited`, the linear numbers do not describe the bench: use `truthLargeSignal`.
- `truthGain(bench) → number` — K = vout/vin at DC, signed. Linear. Its flags: `truthTransfer(bench, 0).limited` (whose `.re` is the same number). `rc_hpf` → 0 (H(0)); its pass-band gain is `truthCutoff(bench).passbandGain`.
- `truthCutoff(bench) → { f, w, gain0, passbandGain, peakGain, firstOrder, limited, clipped, currentLimited } | null` — −3 dB point by numeric search (Hz and rad/s). Low-pass types: first f where |H| < |H(0)|/√2; `rc_hpf` and `rlc_hpf`: searched downward from 100 MHz (for the series RLC types use `truthResonance`). `passbandGain` = `gain0` = the reference |H| (|H(0)| for low-pass, |H(100 MHz)| for `rc_hpf`). `peakGain` = max |H| before the crossing. `firstOrder = peakGain ≤ TRUTH_PEAK_RATIO · gain0` (1.05); when `false` (e.g. the inductor load resonating with C on the passive filter) **`f` and `w` are `null`** — there is no first-order cutoff. Flags as `truthTransfer(bench, 0)` (pass-band drive, the worst case). `null` for `none` or when no crossing exists in 0.01 Hz…100 MHz.
- `truthLargeSignal(bench, f = afg.ch[0].freq) → { f, ppRatio, edgePhaseDeg, gain, phaseDeg, limited, clipped, currentLimited } | null` — what the bench shows between vin and vout with CH1 (current wave, amplitude, offset) at f, from the same node signals the scope sees (clipping and current limiting included). `ppRatio` = Pk-Pk vout / Pk-Pk vin (what Pk-Pk measurements or V cursors give); `edgePhaseDeg` = vout relative to vin from their rising mid-level crossings (what the Phase measurement gives, same sign convention; `null` if vout is flat); `gain` / `phaseDeg` = the same at the fundamental only. Unlimited with a sine input, `ppRatio = gain = truthTransfer(bench, f).mag` and `edgePhaseDeg = phaseDeg = .phaseDeg`. `null` when CH1 is off, a DC wave, or f ≤ 0. Does not modify the bench (no hidden-phase redraw). One call ≈ one `nodeSignals`.
- `TRUTH_QUASI_DC = 1e-3` (Hz), `TRUTH_PEAK_RATIO = 1.05` — constants used above.
- `truthResonance(bench, { ref = 'vin' }?) → { kind, f0, w0, fL, fH, bw, Q, peakGain, gainAtF0, refGain, fPeak, f90, phaseAtF0 } | null` — series RLC (`rlc_*`) by numeric search on the actual transfer function (actual L and C, the winding resistance r, R, the inductor load if on, and the probes' loading where they are now); `null` for other types. `ref: 'vin'` → H = vout/vin at the circuit input (CH1 on vin, CH2 on vout: the AFG's 50 Ω is outside this ratio); `ref: 'emf'` → H = vout/EMF with the 50 Ω in the loop (vout against a fixed AFG setting).
  - `kind` = `RLC_KIND[type]`: `'bandpass'` (across R), `'lowpass'` (C), `'highpass'` (L), `'bandstop'` (L+C).
  - `f0` (Hz), `w0` (rad/s): bandpass → max |H|; bandstop → min |H|; lowpass / highpass → maximum series current (X_L = X_C including r: the module's f_o, "impedansi minimum, arus maksimum").
  - `gainAtF0` = |H(f0)|, `phaseAtF0` its phase (deg, electrical convention).
  - `refGain` — the level −3 dB is taken from: bandpass the peak (= gainAtF0), bandstop and lowpass |H(0)|, highpass 1.
  - `fL`, `fH` — where |H| = refGain/√2 below / above f0 (bandpass, bandstop; `null` when not found in 1 mHz…1 GHz; always `null` for lowpass / highpass). `bw = fH − fL`, `Q = f0/bw`. Lowpass / highpass: `bw = null`, `Q = gainAtF0/refGain` (V_C or V_L at resonance over vin).
  - `peakGain` — max |H| within ±1.5 decades of the LC frequency (bandstop: refGain); `fPeak` its frequency for lowpass / highpass when |H| rises above refGain (else `null`; bandpass: f0).
  - `f90` — lowpass / highpass: where H is at −90° / +90° (nearest f0). Equals f0 for an unloaded lowpass; for highpass the winding resistance pulls it below f0 (3.3 mH/10 Ω, 1 kΩ, 100 nF: 7.3 kHz vs 8.76 kHz). `null` for bandpass / bandstop.
  - Phase at any frequency: `truthTransfer(bench, f).phaseDeg` (existing helper). About 0.5 ms per call.
- `RLC_KIND` — type → kind, as above.
- `truthPhase(bench, nodeA, nodeB) → deg | null` — phase of B relative to A at the common fundamental (same convention as the Phase measurement), from the actual node signals (includes hidden phase, loading, clipping).
- `wrapDeg(d)` — to (−180, 180].

## How the UI should call this each frame

```js
import * as E from './engine/index.js';

// on every user action:  bench = E.settle(reducerOrPatch(bench))  → store.set(bench)
// to draw (on every state change, and every animation frame while acq.status is 'Auto'):
const { nodes, flags } = E.nodeSignals(bench);
const acq = E.acquire(bench, { nodes, npts: 1000 });
// measured (tests/engine/acquire.test.js, 2 ch × 1000 pts, square wave): ~0.3 ms;
// worst case (clipped op-amp + current-limited load): ~1.5 ms. Budget is 5 ms.
if (acq.traces) lastTraces = acq.traces;                 // traces null → keep showing lastTraces
const meas = E.measureAll(bench, acq.traces ? acq : lastAcq);
const cur = E.cursorReadout(bench, acq.traces ? acq : lastAcq);
```

Drawing: x of point i = `i * E.DIV_X / (acq.npts - 1)` divisions from the left; y = `trace.y[i]`
divisions from the centre (+ up); clip drawing to ±4 div. Ground markers `acq.markers.ground[i]`,
trigger level marker `acq.markers.trigLevel` (in the trigger source's divisions). Status line:
channel `1 == 2V` from `scope.ch[i].coupling` and `.vdiv`; horizontal `1ms H 0.000s` from `tdiv`
and `hpos`; trigger readout from `trig.src`, `trig.slope`, `trig.level`, `DC`; `F …Hz` from
`acq.trigFreq`. H cursor lines at x = `cursor.h[i]`, V cursor lines at y = `cursor.v[i]`.
Knob mapping: VOLTS/DIV → `stepVdiv`, SCALE → `stepTdiv`, VARIABLE → `cursorMove` / `stepAtten`
depending on the open menu; POSITION knobs → plain patches of `pos` (divisions) / `hpos` (seconds,
step suggestion `tdiv / 25`). Autoset: `const r = E.autoset(bench); if (r.ok) bench = r.bench; else
show r.reason`. Default: `E.scopeDefault`. Never display `afg.hiddenPhase`, `parts.*.act`, or any
`truth*` result.

## How the checklist gets truth values

- Measured-number items (ωc, K, vo/vi, phase): compare the user's entry with `truthCutoff(bench).w`,
  `truthGain(bench)`, `truthTransfer(bench, f)` (`f = 10 * truthCutoff(bench).f` for C4; `mag` and
  `phaseDeg`). All use actual (hidden) component values, the inductor load and the probes' loading
  as currently placed, so measure with the probes where the user has them.
- When `truthCutoff(bench).limited` / `truthTransfer(bench, f).limited` is true (op-amp clipped or
  current-limited, e.g. `active_buffer` with the default 10 mH / 25 Ω load), the linear values are
  not what the student sees: compare K and vo/vi with `truthLargeSignal(bench).ppRatio` and the phase
  with `.edgePhaseDeg` (at the AFG's current frequency; pass `f` for another one). There is no
  large-signal cutoff helper: treat ωc as not comparable in that case.
- `truthCutoff(bench).firstOrder === false` → `f`/`w` are `null` (no −3 dB point to compare).
- "Output not clipped" (C1): `nodeSignals(bench).flags.clipped` (and `.currentLimited` with a load).
- "Signal steady (triggered)" (A2): `acquire(bench).status === "Trig'd"` (or `'Stop'` with
  `scope.acq.frozen?.triggered`).
- Phase between AFG channels (A4): `truthPhase(bench, 'afg1', 'afg2')`; 180° ± tolerance means
  `Math.abs(...)` near 180.
- 100 % reference over one period (A4): `scope.cursor.ref.h` is in seconds; compare
  `ref.h[1] − ref.h[0]` with `1 / afg.ch[0].freq`. Cursor ° reading: `cursorReadout(bench, acq).reading.delta`.
- V cursors on max/min (A2): `cursorReadout(bench, acq).volts` / `.dv` in `mode: 'v'`.
- Settings items read the state directly (`afg.ch[0].wave`, `.load`, `scope.ch[0].coupling`,
  `.vdiv`, `probes[0].sw`, …). Displayed V/div is `scope.ch[i].vdiv`.
- "New kit" button: `redrawKit(bench, rnd)`.
- RLC paper: `truthResonance(bench)` with the probes as placed (CH1 on vin, CH2 on vout); f0 for
  lowpass / highpass may be matched against `f0`, `fPeak` or `f90` (all three are what a student can
  reasonably call resonance on the bench); phase and dB at the AFG frequency from `truthTransfer`.

## Decisions

- **Reducers take and return the whole bench** so the store has one shape of update. Plain fields
  without behaviour are patched directly (listed above).
- **afg1 ≡ vin**: the AFG CH1 terminal is wired to the circuit input, so a probe on either name is on
  the same node (a probe on `vin` loads the AFG exactly like one on `afg1`). `gnd` is the "probe on
  ground / not connected" node (0 V).
- **Displayed V/div is stored** (`vdiv`), attenuation separately; V/div range = 1 mV…10 V × attenuation.
- **Positions**: vertical in divisions (so "expand by ground" holds when V/div changes); horizontal
  in seconds; cursors in divisions; the 100 % reference in physical units (s or V).
- **Stop** freezes the channels' displayed Signals and the trigger time in `scope.acq.frozen`
  (serialisable) rather than sample arrays, so V/div/position/time/div changes re-render a stopped
  trace. Normal mode with no trigger cannot freeze anything (`frozen: null`).
- **"No new trace"** is `traces: null`; the UI keeps the previous trace (the engine is stateless
  between frames).
- **Single armed** shows status `Trig?` (the spec's four statuses; the manual's `PrTrig` is not used).
- **Phase sign**: electrical convention (negative = lags) for both the Phase measurement and
  `truthPhase`, so a low-pass output reads about −84° at 10·fc on both.
- **Clipping representation**: a clipped or current-limited op-amp output is re-fitted as a Fourier
  series (1024 samples/period, 200 harmonics, Lanczos-smoothed), so everything downstream (AC
  coupling, trigger, measurements) treats it like any other Signal.
- **Measurements on the screen record** (Gating = Screen, the default) at the requested `npts`.
- **Pulse** is not a separate wave; square with Duty covers it (the UI may map the Pulse key to
  square or leave it inert). Ramp is symmetry 100 % only (no Symmetry parameter in the state).
- Default circuit parts 10 kΩ / 10 kΩ / 10 kΩ / 10 kΩ / 10 nF, series-RLC inductor 3.3 mH (r 10 Ω); default inductor load 10 mH / 25 Ω.

## Not from the manual (modelling guesses)

AFG
- Hidden CH2 phase in Independent mode, uniform 0…360°, redrawn on output toggle and frequency change (spec's guess).
- Phase Sync factory default = Independent (Appendix A is silent).
- Load = 50 Ω doubles the open-circuit output while the displayed values stay (spec); manual does not say how the display reacts.
- HighZ limits 20 Vpp / ±10 V peak, 50 Ω limits 10 Vpp / ±5 V peak; out-of-range entries are clamped (the value being set gives way), amp minimum 1 mVpp at both loads.
- Phase entry range −360…360°.
- Square/ramp built from ≤ 99 Lanczos-smoothed harmonics capped at 30 MHz; square phase 0 starts high at t = 0; ramp rises from −A to +A over the period.
- DC wave level = the `offset` field.

Scope
- ADC range ±5 div around the centre; samples beyond are clamped and flagged `clipped`.
- No noise, no 8-bit quantisation, no bandwidth limit.
- AC coupling = ideal mean removal (no low-frequency corner).
- Trigger uses the source channel's coupling/attenuation/invert, and works even if that channel is off; trigger coupling fixed at DC; no holdoff or noise reject.
- `hpos` = time of the screen centre relative to the trigger; positive moves the waveform left.
- Changing attenuation rescales the displayed V/div and the trigger level so the trace stays put.
- Cursor key third press turns cursors off; default cursor positions (x 3/7 div, y ±2 div); a cursor Source (`cursor.src`) setting; Hz unit shows positions in s and Δ as 1/|Δt|; % and ° read `null` until "Set Cursor Positions As 100%" has been pressed.
- High/Low "Auto": histogram mode when one 1/64-range bin holds ≥ 20 % of samples, else Max/Min.
- Time measurements use mid-level ((max+min)/2) crossings with 10 % hysteresis; Frequency/Period averaged over all whole periods on screen; Phase from the first rising edges.
- Autoset: Fit Screen only (no AC Priority, no Undo); fit ±3.6 div; ≥ 2.5 periods; amplitude limit 10 mV at the BNC (manual says 10 mV on s32 and 30 mV in the FAQ); resets positions, hpos, and returns to Run.
- Stop in Normal mode without a trigger freezes nothing.

Circuit / LM741
- Open-loop gain 2×10⁵ with a single pole giving 1 MHz GBW; open-loop output resistance 75 Ω, closed-loop Rout/(1 + Aβ).
- Current limit symmetric 25 mA, modelled as the op-amp becoming a current source into the load; output then clamped to 1.5 V inside each rail; if the rails are less than 3 V apart the output sits at their midpoint.
- Input common-mode range and slew rate not modelled; op-amp inputs draw no current.
- Probe loading ignored on op-amp outputs (spec); probes on vin/afg1 and on afg2 load the 50 Ω source.
- Inductor has no tolerance; winding resistance floored at 1 mΩ.

Series RLC
- Inductor kit: the lab module's 3.3 mH (Unit 3 Percobaan 2.1 and Unit 2 Percobaan 2.1) plus 5.6 µH, 100 µH, 1 mH, 10 mH, 100 mH. Winding resistances are guesses for small radial/axial chokes: 5.6 µH 0.5 Ω (same as the existing load preset), 100 µH 1 Ω, 1 mH 3 Ω, 3.3 mH 10 Ω, 10 mH 25 Ω (same as the default load), 100 mH 200 Ω. r has no tolerance; L is ±10 %.
- No core loss, no self-capacitance / self-resonance of the inductor, no ESR of the capacitor; r is frequency-independent (no skin effect).
- Element order (output element grounded; vmid between the first two) is a choice; the lab module's Gambar 3 has R, then node A, then L, then C to ground, which is `rlc_lpf` with vmid = node A.
- `vmid` outside a series RLC is "not connected" (0 V, no load) rather than an error, so a probe left there after changing the circuit does not break a saved bench.
- R uses the existing E12 kit (100 Ω…1 MΩ): Unit 2's 1 Ω / 10 Ω transient values are not in it.

UI / checklist (series RLC)
- Bench strip: the inductor-load fieldset is hidden for the RLC types unless the load is on (it is not part of the series RLC; it also keeps the strip no taller with three pickers). The R picker is labelled R (state name R1). The L picker shows "value · r".
- The RLC paper is a practice paper written in the sheet's style for the announced material, not a sheet from past years. It unlocks after A1–A4 (paper field `track: 'rlc'`; `prerequisites(id)` in `papers.js`), and B1 needs A1–A4 only. New kit clears its paraf like B and C.

UI (`app/ui/`, `app/main.js`) — panel behaviour the notes do not describe
- AFG CH1/CH2 key selects the channel and toggles its output in one press (the notes do not say one or two presses). Clicking a channel tab on the AFG screen selects it without toggling; this is a virtual-only convenience (the real screen is not touch).
- AFG Pulse soft key = square wave with the Duty parameter selected (no separate pulse wave). Ramp shows a fixed, greyed "Symmetry 100.0 %" (settable on the real AFG). The DC wave's only parameter row is labelled "Offset" (the manual's DC procedure names no soft key). Wave → Page Down shows DC, Noise (inert), Page Up.
- AFG Utility top page shows only CH1 Setting / CH2 Setting / System. CH Setting soft keys: Output, Inversion, Load, Amp Limit, Upper Limit, Lower Limit (only Output and Load act). Load toggles HighZ ↔ 50Ω (real: 1–999 Ω, 50, 75, HighZ). Phase Sync toggles Independent ↔ Sync directly. System menu is two pages of five keys + Page Down in the manual's table order (Preset on page 2).
- AFG entry: digits commit only with a unit soft key; ◀ is backspace while typing. Knob changes the underlined digit (default steps 100 Hz, 0.1 V, 0.1 V, 1°, 1 %); ◀ ▶ move it. Display formats for Amp/Offset ("4.000 Vpp", "100 mVpp", "1.500 V", "0 mV"); Freq uses the manual's 9-digit comma-grouped form. When a typed value or a Load change is clamped, a message says "… limited to …".
- Knobs: mouse-wheel notch = one detent; touchpad scrolling accumulates, one detent per 100 px; Shift = ×10; drag 10 px per detent; click without drag = push. Clockwise = smaller V/div, faster s/div, cursors right/up, level up, trace up; horizontal POSITION clockwise moves the waveform right. Steps: VARIABLE 0.02 div, vertical POSITION 0.04 div (clamped ±8 div), LEVEL V/div ÷ 25, horizontal POSITION s/div ÷ 25.
- Cursor key: with the cursor menu closed it opens the menu (and turns H cursors on only if cursors were off); with it open it cycles H → V → off. "Set Cursor Positions As 100%" is greyed unless the active unit is % or ° (inferred from the greyed key in the SCOPE_p046 screenshot taken in S).
- Cursor read-out source: follows the channel key last pressed (turning a channel on or opening its menu); turning the source channel off moves it to the other channel if that is on; also settable with a "Source" side key in the Cursor menu. The read-out box starts with the source channel's number and colour.
- Cursor read-out: ΔV is shown as a magnitude (manual s48: 540mV / −480mV / Δ1.02V next to dV/dt −25.5mV/s), Δt keeps the sign of t2 − t1; voltages below V/div ÷ 1000 read 0; % and ° with one decimal; ①/② mark the cursors.
- Status/readout glyphs: GND coupling "⏚", trigger slope "↑"/"↓" for the manual's printed "ƒ" icon, "F" readout with 6 significant digits and a k prefix only from 10 kHz ("F 1000.00Hz" as in the display figure and the spec; the s24 Autoset screenshot shows "F 1.00000kHz"). Measurement value "--" when not measurable, "?" appended when clipped. Top bar "10k pts" is static.
- Measure → Add Measurement shows the manual's full V/I, Time, Delay lists; items the engine does not model are greyed and cannot be added; VARIABLE + Select or a click adds. Remove Measurement → Select Measurement lists the shown items (VARIABLE + Select or click removes one; the UI patches `scope.measure`).
- Autoset: failure messages use the engine reason, except a flat ~0 V input on every channel that is on reads "no signal detected". Undo Autoset (bottom menu after a successful Autoset) restores the scope state from before it (UI-side).
- Force-Trig: with Single armed it completes the acquisition with a free-running capture; in Run with no trigger it shows one free-running frame until a real trigger replaces it.
- Bench strip: inductor presets "5.6 µH (kit Unit 4)" with r = 0.5 Ω (r is a guess) and 10 mH with 25 Ω; rail presets ±5, ±12, ±2.5, +5/0 V.

## Series RLC (2026-11-30, additive)

- `circuit.parts.L = { nom, act, r }` (default 3.3 mH, r 10 Ω). Older saved benches lack it; the
  page's `fillDefaults` adds it on load (tested in `tests/engine/rlc.test.js`).
- New circuit types `rlc_bpf`, `rlc_lpf`, `rlc_hpf`, `rlc_bsf`; new probe node `vmid` (end of `NODES`).
- `circuitAt(...)` results gain `Hmid` (vmid/vin) for the RLC types; `nodeSignals(...).nodes.vmid`.
- New exports: `KIT_L`, `KIT_L_DCR`, `inductorDcr`, `isRlc`, `RLC_OUT`, `RLC_ORDER`, `truthResonance`, `RLC_KIND`; `TOLERANCE.L`.
- `truthCutoff` treats `rlc_hpf` like `rc_hpf` (search from 100 MHz down). Nothing else changed for the existing types.

## Changes after review (2026-11-30)

Additive only, except the one permitted behaviour change marked **changed**. State shape untouched.

- Added `truthLargeSignal(bench, f?)` → `{ f, ppRatio, edgePhaseDeg, gain, phaseDeg, limited, clipped, currentLimited } | null` (review I1).
- Added fields `limited`, `clipped`, `currentLimited` to `truthTransfer(...)` results (I1).
- Added fields `firstOrder`, `passbandGain`, `limited`, `clipped`, `currentLimited` to `truthCutoff(...)` results (I1, I2, M6).
- **Changed:** `truthCutoff(...).f` and `.w` are `null` when `firstOrder` is `false` (peakGain > 1.05 · gain0), where they used to hold a meaningless crossing far above a resonance (I2). Field names unchanged; `null` return for `none` / no crossing unchanged.
- Added constants `TRUTH_QUASI_DC` (1e-3 Hz) and `TRUTH_PEAK_RATIO` (1.05), exported from `index.js`.
- `afgSet`: a `wave` change that clamps the frequency now redraws `hiddenPhase`, like any other frequency change (M7).
- Not changed (M3): Period/Frequency/Phase still need two rising edges of the source on screen. With the trigger at the screen centre and exactly one period on screen there is only one rising and one falling edge; a period from a rising + falling pair is only right at 50 % duty, and reaching beyond the screen would contradict Gating = Screen and need a longer record in `acq`. Documented instead.
