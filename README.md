# Responsi JunPro mini bench

A browser tab for practising the knob work of the JunPro responsi (last year's sheet, parts A-C):
a **UNI-T UTG932E** function generator, a **TEXIO DCS-1102B** oscilloscope, and a circuit block
between AFG CH1 and the scope probes: a first-order filter (passive RC or **LM741** active stage,
optional inductor load) or a **series RLC**. A checklist drawer ("Lembar responsi") ticks the sheet's
paraf items from the bench state, plus an RLC practice paper (f0, fL/fH, BW, Q).

Plain HTML + ES modules + `<canvas>`: no build step, no npm dependencies, no backend, no network.

## Run it

Double-click **`launch.cmd`**. It serves `app\` with
`%USERPROFILE%\miniconda3\python.exe -m http.server 8770 --bind 127.0.0.1 -d app` (falls back to
`python`) and opens **http://127.0.0.1:8770/** as a normal tab in the default browser (Edge or Chrome).
Close the minimised "mini bench server" window to stop the server. Port 8765 belongs to another
local tool; this bench always uses 8770.

The bench state is saved in the browser's `localStorage` and restored on reload. **Reset bench**
returns the AFG, circuit, probes and scope to the factory state (the checklist is kept).

## Using the panels

- **AFG (UTG932E)**: `Wave` → Sine / Square / Pulse / Ramp / Arb / Page Down → DC; choose a parameter
  soft key (Freq, Amp, Offset, Phase, Duty), type digits on the keypad ("." and "+/-"), finish with a
  unit soft key (MHz/kHz/Hz/mHz/µHz, Vpp/mVpp, V/mV, °, %). The knob changes the underlined digit;
  ◀ ▶ move it (◀ is backspace while typing). `CH1` / `CH2` select the channel and toggle its output
  (lit = on). `Utility` → CH1 Setting / CH2 Setting (Output, Load HighZ/50Ω) and System
  (Phase Sync, Page Down → Preset). Load 50Ω doubles the open-circuit output (matched-load assumption).
- **Bench strip**: circuit type with schematic, kit component pickers (E12 100 Ω-1 MΩ; 1.2 nF-10 µF;
  inductors 5.6 µH, 100 µH, 1 mH, 3.3 mH, 10 mH, 100 mH, each with its winding resistance r),
  LM741 supply rails (±5 V for the exam; try low rails to see clipping), inductor load (L and its
  winding resistance r; 5.6 µH with r 0.5 Ω is the kit Unit 4 inductor preset), and for each scope probe the node it is clipped to
  and its body x1/x10 switch. Only nominal values are shown; parts carry hidden tolerances.
- **Circuits**: none (vout = vin); passive RC low-pass / high-pass; active LM741 stages (RC + follower,
  divider + follower, non-inverting, inverting with Rf ∥ C); series RLC with vout across R
  (band-pass), C (low-pass with resonance peak), L (high-pass) or L+C (band-stop). In the RLC a probe
  can also go on `vmid`, the junction between the first two elements. The lab module's RLC is
  R 1 kΩ, L 3.3 mH, C 100 nF (Unit 3, Percobaan 2.1).
- **Scope (DCS-1102B)**: knobs turn with the mouse wheel (Shift = ×10), by click-dragging, or with the
  small ‹ › buttons; clicking a POSITION or LEVEL knob pushes it (to zero).
  - `CH1`/`CH2`: first press turns the channel on and opens its menu (Coupling DC→AC→GND, Invert,
    Position/Set to 0, Probe → Attenuation (VARIABLE) / Set to 10X); pressing again with the menu
    open turns the channel off.
  - `Cursor`: once → H Cursor (two vertical lines, time), twice → V Cursor (two horizontal lines,
    voltage). The H Cursor / V Cursor soft key or `Select` cycles cursor 1 / 2 / both; VARIABLE moves
    them. H Unit S/Hz/%/°, V Unit Base/%; **Set Cursor Positions As 100%** (enabled in %, °) stores
    the 0-100 % / 0-360° reference.
  - `Measure` → Add Measurement → V/I, Time, Delay (pick with VARIABLE + Select, or click; Source1 /
    Source2 on the side menu) and Remove Measurement → Select Measurement (VARIABLE highlights an item,
    Select removes it, or click it) / Remove All.
  - Trigger `Menu` → Source, Slope, Level (TTL / ECL / 50%), Mode Auto/Normal; `50%`, `Force-Trig`.
  - `Autoset` (does not turn channels on, fails below 20 Hz), `Run/Stop`, `Single`, `Default`.
  - Not modelled (inert, they say so): Mode/modulation, Arb, Acquire, Display, Utility, Gating,
    Statistics, Holdoff, EXT trigger, AC Priority.

## Checks

```bash
npm test                 # engine (+ checklist) unit tests, Node's built-in runner
bash tools/selftest.sh   # headless Edge/Chrome: drives the UI through sheet items A1-A4 and a series RLC, prints PASS/FAIL
```

The self-test serves `app/` on port 8770 (or reuses a running server), loads
`index.html?selftest` (which never touches the saved bench), and writes `tools/out/selftest.png`
and `tools/out/selftest-dom.html` (git-ignored).

## Layout

- `app/engine/` instrument and circuit model, pure functions (API: `docs/engine-api.md`,
  including the list of modelling guesses "Not from the manual").
- `app/index.html`, `app/style.css`, `app/main.js`, `app/store.js`, `app/ui/` the page and panels.
- `app/exam/` the checklist drawer. `app/selftest.js` + `tools/selftest.sh` the headless check.
- `docs/specs/2026-11-30-mini-bench.md` the spec; `docs/plans/2026-11-30-amendments.md` binding amendments.
- `stm32/` unrelated STM32 ADC→PWM reference programs.
