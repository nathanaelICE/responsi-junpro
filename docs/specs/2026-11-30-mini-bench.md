# Mini bench — cut-down virtual bench for the JunPro responsi

Date 2026-11-30. Exam 2026-12-02. This replaces the 13-task plan
(`docs/plans/2026-11-18-virtual-bench.md`) for now; that plan's task text may be mined for
code but this spec and `docs/plans/2026-11-30-amendments.md` govern.

## Goal

A browser tab where the user practises the knob work of last year's responsi sheet
(`_src/banksoal.txt` lines 2196-2401): set a UNI-T UTG932E generator, read a TEXIO
DCS-1102B scope, and characterise a first-order filter by sweeping. Muscle memory for
key sequences and menu names matters more than visual realism.

## Constraints

- Plain ES modules, HTML, CSS, `<canvas>`. No npm dependencies, no build step, no backend.
- `app/engine/` is pure (no `window`/`document`), runs under Node, tested with
  `node --test`. SI units inside; degrees at the state level.
- Served by `launch.cmd` → `python -m http.server 8770 --bind 127.0.0.1 -d app`, opened as a
  normal browser tab at `http://127.0.0.1:8770/`. Port 8765 is taken; never use it.
- Labels, key names, menu structure, ranges and defaults come from the manual notes named
  in the amendments file. Do not invent menu names; where the notes are silent, keep it
  minimal and list the guess in `docs/engine-api.md` under "Not from the manual".
- All randomness through an injectable `rnd()`.
- The app never displays a computed cutoff or K. Truth values exist only for the checklist.
- Commits end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Do not touch `stm32/`, `_src/`, `docs/plans/2026-11-18-virtual-bench.md`.

## Parts

### 1. Engine (`app/engine/`, `tests/engine/`)

One plain-object bench state (serialisable; `defaultBench()` returns it) holding:

- **afg**: selected channel; `phaseSync` (`independent` | `sync`); two channels each with
  output on/off, wave (sine, square, ramp, dc), frequency, amplitude in Vpp, offset, phase
  in degrees, duty, load setting (`highz` | 50). Factory defaults per the notes
  (sine 1 kHz, 100 mVpp, 0 V, 0°, HighZ, output off).
  - Output model: 50 Ω source. With Load = HighZ the open-circuit output equals the
    displayed amplitude and offset; with Load = 50 Ω the open-circuit output is twice the
    displayed values (the generator assumes a matched load).
  - Phase Sync: with `sync`, CH2 − CH1 phase is exactly the difference of the two Phase
    settings. With `independent` an extra hidden offset (drawn from `rnd()`, redrawn when
    either output is toggled or a frequency changes) is added to CH2, so the user must set
    Sync to get a defined phase. (Modelled guess; the manual only names the setting.)
- **circuit**: the block between the AFG CH1 output (`vin`) and `vout`. Types:
  - `none` (vout = vin),
  - `rc_lpf` (R1 series, C to ground),
  - `rc_hpf` (C series, R1 to ground),
  - `active_buffer` (rc_lpf into an LM741 follower),
  - `active_divider` (R1 series, C ∥ R2 to ground, into an LM741 follower: gain R2/(R1+R2),
    cutoff 1/((R1∥R2)C)),
  - `active_noninv` (rc_lpf into a non-inverting stage, gain 1 + Rf/Rg),
  - `active_inv` (Rin = R1 to the inverting input, Rf ∥ C feedback: gain −Rf/R1, cutoff 1/(Rf C)).
  Nominal component values are chosen from a kit list (E12 resistors 100 Ω-1 MΩ; capacitors
  1.2 nF, 10 nF, 16 nF, 100 nF, 1 µF, 10 µF); each placed component has a hidden actual
  value within tolerance (resistors ±5 %, capacitors ±10 %) drawn from `rnd()` when the
  component is chosen, so measured ≠ calculated.
  - Optional load on `vout`: an inductor (L, winding resistance r) to ground. Passive
    types: solve the loaded network exactly in the frequency domain. Active types: the
    op-amp drives the load through a small output resistance, limited by output current.
  - Probe/scope loading on the probed node: x1 = 1 MΩ ∥ 116 pF (16 pF input + 100 pF cable),
    x10 = 10 MΩ ∥ 12 pF. It shifts passive results slightly; ignore it on op-amp outputs.
  - Op-amp supply rails (default +5 / −5 V, user-settable, may be single-supply with
    V− = 0): the output is clipped to within 1.5 V of each rail; output current limited to
    25 mA. First-order GBW roll-off (1 MHz) may be included as an extra pole; slew rate is
    out of scope.
- **probes**: for each scope channel, which node it is on (`afg1`, `afg2`, `vin`, `vout`,
  `gnd`/none) and the probe's physical x1/x10 switch.
- **scope**: per channel on/off, coupling (dc, ac, gnd), V/div (1 mV-10 V, 1-2-5), vertical
  position, probe attenuation setting (1-2-5 steps, default 1X), invert; time/div (1-2-5),
  horizontal position; trigger (source, slope, level, mode auto | normal, coupling dc);
  run/stop, single; cursor state (off | H | V, which cursor is selected, positions, H unit
  s/Hz/%/°, V unit base/%, the 100 % reference pair); up to eight automatic measurements.
  Screen 10 × 8 divisions.

Functions (names may differ; document the final API in `docs/engine-api.md`):

- Node signals for a bench: periodic signals handled as Fourier components (sine = one
  component; square/ramp = enough harmonics for a clean display), passed through the
  circuit's complex transfer function per harmonic, then time-domain clipping for op-amp
  outputs. DC is the zero-frequency component.
- Scope acquisition: for each enabled channel, what the screen shows (array of points in
  division coordinates) given coupling, probe switch vs attenuation setting, V/div,
  position, time/div, trigger. AC coupling removes the mean. Displayed volts =
  node volts ÷ (probe switch factor) × (attenuation setting). Normal mode with no trigger
  crossing shows no new trace; Auto shows an untriggered (free-running) trace. Trigger
  status string (`Trig'd`, `Auto`, `Trig?`, `Stop`).
- Automatic measurements on the displayed signal: Pk-Pk, Max, Min, Amplitude, Mean, RMS,
  Frequency, Period, Dutycycle, +Width, and two-source Phase (degrees).
- Cursor readouts: for H cursors, time and voltage of the selected source at each cursor,
  Δt, ΔV, and the readout in the chosen H unit (1/Δt in Hz; percent and degrees relative to
  the stored 100 % reference); for V cursors, the two voltages and Δ.
- Autoset (sets V/div, time/div, trigger for enabled channels; does not enable channels;
  fails below 20 Hz) and Default (factory state per the notes).
- Truth helpers for the checklist only: true low-frequency gain, true −3 dB frequency (by
  numeric search on the actual-value transfer function including load and probe), true
  phase between two nodes.

Tests: unit tests for every function above, including the sheet's own cases: 1.5 + 2 sin(2000πt)
gives Max 3.5, Min −0.5, Pk-Pk 4, period 1 ms; AC coupling centres it; x10 probe with 1X
setting reads one tenth; CH2 = 1.5 + 2cos(2000πt + π/2) measures 180° from CH1 with sync;
ideal RC 10 kΩ/1.2 nF has its −3 dB point near 13.3 kHz and the probe loading lowers it;
`active_divider` with R1 = R2 gives gain 0.5 and double the passive cutoff; an op-amp on
±2 V rails clips 1 + 0.8 sin; inductor load across the passive filter collapses the
low-frequency gain.

### 2. UI (`app/index.html`, `app/style.css`, `app/main.js`, `app/store.js`, `app/ui/*`)

One page, three areas: AFG panel, bench strip (circuit block + probe placement), scope panel.

- **AFG panel (UTG932E)**: screen showing the CH1/CH2 tabs (load, on/off), the parameter
  list (Freq, Amp, Offset, Phase), and six soft-key labels; keys Mode (inert), Wave,
  Utility; numeric keypad with "." and "+/-"; unit soft keys after typing a number; knob and
  arrow keys; CH1 / CH2 keys (select the channel, toggle its output, lit when on).
  Wave → Sine / Square / Pulse / Ramp / Arb (inert) / Page Down → DC. Utility → CH1 Setting /
  CH2 Setting (Output, Load) and System (Phase Sync, Preset).
- **Scope panel (DCS-1102B)**: canvas screen with graticule, traces (CH1 yellow, CH2 blue),
  channel zero markers on the left edge, trigger level marker, top bar (trigger status),
  bottom status line (`1 == 2V`, `1ms H 0.000s`, trigger readout, `F 1000.00Hz`), cursor
  readout top-left, measurement strip, seven bottom-menu soft keys and side-menu soft keys.
  Controls: VARIABLE knob + Select; Measure, Cursor, Acquire (inert), Display (inert),
  Utility (inert) keys; Autoset, Run/Stop, Single, Default; horizontal POSITION and SCALE;
  trigger LEVEL, Menu, 50%, Force-Trig; per channel CH key, VOLTS/DIV, POSITION.
  Menus: CH → Coupling (cycles DC/AC/GND), Invert, Probe → Attenuation / Set to 10X;
  Cursor → H Cursor, V Cursor, H Unit, V Unit, Set Cursor Positions As 100%; Measure → Add
  Measurement (V/I, Time, Delay → Phase, Source1/Source2), Remove Measurement → Remove All;
  Trigger Menu → Source, Slope, Level, Mode (Auto/Normal).
  Knobs work by mouse wheel and by click-drag; every control also has a visible label.
- **Bench strip**: circuit type selector with a small schematic (inline SVG) of the chosen
  type; component pickers; op-amp supply rails; inductor-load toggle (L, r); for each scope
  probe a node selector and an x1/x10 switch. Nominal values only; never actual values.
- State lives in one store (`store.js`: get, set/patch, subscribe); persisted to
  `localStorage`; a "Reset bench" button.
- `launch.cmd` starts the server (Python at `%USERPROFILE%\miniconda3\python.exe`, falling
  back to `python`) and opens the tab. `README.md` updated.
- Headless check: `tools/selftest.sh` loads the page in headless Edge or Chrome, runs
  `app/selftest.js` (drives the store through the A1-A4 sequence and asserts the status
  line and a cursor readout) and prints PASS/FAIL; also saves a screenshot to `tools/out/`.

### 3. Checklist (`app/exam/*`, `tests/exam/*`, mounted in a side drawer of the page)

Papers mirroring last year's sheet, each a list of paraf items that tick live from bench
state plus, where the sheet asks for a measured number, an input box:

- A1 AFG signal (type, frequency, amplitude, offset, phase, output on, load HighZ).
- A2 scope: CH1 on the AFG node, DC coupling, 2 V/div, signal steady (triggered); user shows
  cursors: V cursors on max and min (3.5, −0.5, Δ 4 within 5 %), H cursors one period apart.
- A3 (a) AC coupling, x1, 2 V/div; (b) probe switch x10, 200 mV/div.
- A4 both AFG channels set (CH2 phase 180°), Phase Sync = Sync, both scope channels on,
  H unit °, 100 % reference set over one period (within 3 %), cursors showing 180° ± 10°.
- B1 passive LPF built, input 1 + 0.8 sin; user enters measured ωc1 (rad/s) and K1; ticks if
  within 10 % of truth (truth = actual components + probe loading).
- B2/B3 inductor load on; user enters ωc2, K2, %ΔK, %Δω; checks arithmetic consistency and
  10 % agreement with truth where a −3 dB point exists.
- C1 active filter chosen; low-frequency gain within [0.4, 1); output not clipped; user
  enters resistor values (matched against the chosen ones), supply, ωc3, K3.
- C2-C4 load on; ωc4, K4, percent changes; at ω = 10ωc4 the user enters vo/vi and phase,
  checked within 15 % / 10° of truth.

Checker functions are pure (`check(paperId, bench, answers) → [{id, label, ok, reason}]`),
reasons specific ("CH1 coupling is AC; the sheet asks for DC"). Sheet text in Indonesian as
printed on the sheet; reasons in English. A "new kit" button redraws component tolerances.
The drawer exposes `mountChecklist(el, store)`; the page provides `<aside id="checklist">`.

## Out of scope

PSU and multimeter panels (A5), STM32, general MNA solver, LTspice cross-checks, randomised
sheets, notes, history, modulation and sweep modes, FFT, saving waveforms.
