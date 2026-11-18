# Responsi Junior Project trainer: design

Date: 2026-11-18. Exam date: more than a week away (exact date unknown).

## Goal

Train for the Junior Project responsi, a hands-on practical graded per task by an assistant's paraf. Assume this year's format matches last year's sheet (bank soal pp. 66–69, copy in `_src/`):

| Part | Pts | Content |
|---|---|---|
| A. Lab equipment | 45 | AFG `1.5 + 2 sin(2000πt)`; scope DC coupling 2 V/div + cursors (Vmax/Vmin/Vpp/T); AC coupling ×1 at 2 V/div and ×10 at 200 mV/div; two channels with a sin/cos (π/2) shift, phase proven with cursors; PSU −2 V/+2 V on DMM and scope |
| B. Passive 1st-order LPF | 25 | Input `1 + 0.8 sin(ωt)`. Measure ωc1 and K1, then ωc2 and K2 with an inductor load. %ΔK, %Δω and the factors behind them |
| C. Active LPF | 50 | 0.4·va ≤ vb < va; no clipping; choice of resistors and supply. Measure ωc and K unloaded and with the inductor load; %ΔK and %Δω; gain and phase at ω = 10ωc |
| D/E/F. STM32 | 30 | ADC on PA7 → Serial Oscilloscope; PWM on PA10 from the ADC value; RC DAC from the PWM compared with the active-filter output; explain ADC, PWM and DAC |

Success: the user can run every item of a randomized sheet on the real bench quickly, without trap mistakes, and can explain the concepts aloud.

## Lab equipment (to be modelled faithfully)

- Scope: **TEXIO DCS-1102B** (100 MHz, 1 GS/s, 2 ch). Menus come from the official manual; it is believed to be a GW Instek GDS-1000B OEM, to be verified. Probes have a ×1/×10 switch.
- AFG: **UNI-T UTG932E** (30 MHz, 200 MSa/s, 2 ch). Menus come from the UTG900E-series manual.
- DC supply: generic dual-channel (independent/series, common ground).
- Multimeter: generic.
- No photos needed; the manuals are the reference. The user reports any mismatch seen in the lab.

## Components

### 1. Virtual bench (browser app)

- Location `~/responsi-junpro/app/`. Plain HTML/CSS/JS ES modules with no build step and no install. Opened via a tiny local static server (`python -m http.server`), started by a double-click launcher (ES modules don't load from `file://`). The launcher opens it in an **Edge app-mode window** (`msedge --app=http://localhost:<port>/`): own window and taskbar icon, no tabs or address bar. Desktop shortcut and pinboard pin.
- Architecture: three layers (engine → instrument UI → exam/practice). No backend; exam history lives in `localStorage`. Electron packaging is deliberately skipped; the code stays wrapper-agnostic, so it can be added later if a shareable `.exe` is ever wanted.
- **Scope panel (DCS-1102B):**
  - CH1/CH2 menus: coupling DC/AC/GND, probe ×1/×10, invert, bandwidth limit.
  - V/div and time/div knobs, position knobs, trigger (source, edge, level, Auto/Normal), Run/Stop, Autoset.
  - **Cursor** (H/V, ΔV, Δt, 1/Δt) and **Measure** (Vpp, Vmax, Vmin, Vavg, Freq, Period, and phase if the real unit has it).
- **AFG panel (UTG932E):**
  - CH1/CH2 with Wave (sine/square/ramp/DC) and Freq, Ampl (Vpp/Vrms/dBm), Offset and Phase.
  - Output Load High-Z/50 Ω, per-channel output on/off, phase-align command.
  - Typed or knob entry with units, as on the real panel.
- **PSU panel:** two channels, set V and current limit, independent/series, output on/off.
- **DMM panel:** DC V and AC V readout of a chosen node.
- **Probe connection:** the user clicks where each CH probe tip and ground clip, the AFG output and the DMM leads attach (Vin / Vout / GND / PSU terminals).

### 2. Simulation engine (`app/engine/`, pure functions, no DOM)

- **AFG model:** ideal source + 50 Ω output resistance. The Load setting scales the displayed vs actual amplitude, so a 50 Ω setting into High-Z gives 2× on the scope.
- **Circuit model:**
  - Linear AC solve (complex nodal analysis) of the selected topology plus parasitics: AFG 50 Ω, scope input 1 MΩ ∥ 15 pF (×1) or 10 MΩ effective (×10), inductor winding resistance and capacitor tolerance (optional).
  - Periodic input → DC + harmonics → per-harmonic response → time waveform.
  - **LM324 non-idealities** applied to the op-amp output:
    - ~1 MHz GBW (in the linear solve);
    - output swing limits (about Vcc−1.5 V high, about V−+0.05 V low on a single supply);
    - slew 0.5 V/µs;
    - ~40 mA current limit (matters with the inductor load).
- **Filter topologies:**
  1. passive RC LPF;
  2. active non-inverting (RC + follower/gain stage);
  3. active inverting (R1, Rf ∥ Cf);
  4. optional single-supply biasing variant.

  Inductor load across Vout–GND is optional on each.
- **Kit (editable `app/kit.json`):**
  - E12 resistors 100 Ω–100 kΩ;
  - capacitors 1 nF–100 µF (electrolytic polarity flagged);
  - inductors 1 mH, 10 mH and 100 mH with realistic winding resistance;
  - op-amp LM324.
- **Scope model:**
  - sample by sample at the time/div;
  - trigger alignment;
  - AC coupling as a ~10 Hz high-pass;
  - 8-bit quantization relative to V/div;
  - a few mV of noise;
  - probe switch independent of the channel probe menu (a mismatch reads 10× off);
  - clipping off-screen as on the real unit.
- **ADC-range warning:** when the active-filter output leaves 0–3.3 V. This links C to D: an inverting stage gives negative output.

### 3. Filter lab (UI on top of the engine)

- Topology picker with schematic drawing, and value slots filled from kit drop-downs.
- Measurement is done on the virtual scope by sweeping AFG frequency. A **record point** button logs (f, Vin_pp, Vout_pp, Δt) into a table that also derives the gain, the phase and the 0.707 crossing.
- The app never shows the computed ωc and K directly. A reveal button shows the formula value *after* a measurement exists, for comparison.

### 4. Exam mode and practice mode

- **Generator:** a randomized sheet in last year's A/B/C structure with new parameters each time (offset, amplitude, f, phase 30/45/60/90°, V/div, attenuation, filter input).
  - Last year's weights.
  - Timer.
  - Optional fixed seed to replay a sheet.
- **Checkers:** one pure function per item, `(benchState, answers, task) → {pass, reasons[]}`.
  - A1: wave, freq, amp (the "2 sin" amplitude vs Vpp trap), offset, phase.
  - A2: coupling, exact V/div, cursor placement on max/min/period within tolerance.
  - A3: AC coupling and probe/menu consistency.
  - A4: CH1 and CH2 settings, plus the phase derived from cursor Δt.
  - A5: PSU wiring and readout.
  - B/C: typed ωc and K must be backed by recorded points that bracket the 0.707 crossing, and must agree with the simulated truth within tolerance. Answers in Hz when rad/s is asked are flagged. Clipping and the 0.4·va ≤ vb < va condition are checked from the waveform.
  - %ΔK and %Δω are checked numerically. The "factors" items get a model answer for self-check.
- **Results page:** a paraf-style ✓/✗ per item with reasons, plus the score.
- **Practice mode:** the same tasks with **guide me** step-by-step hints and a short concept note per item (why AC coupling removes the offset, why the inductor load breaks the first-order fit, and so on).

### 5. STM32 kit (real hardware: user's BlackPill + clone ST-Link)

- `~/responsi-junpro/stm32/`: CubeIDE projects in **assembly**, matching the SisMik module style.
  - **D:** ADC1 IN7 on PA7, continuous conversion, value stored in a global variable.
  - **E:** TIM1_CH3 PWM on PA10 (AF1), ARR 4095, CCR3 = ADC value (≈3.9 kHz at 16 MHz HSI).
  - **F:** RC DAC wiring card (10 kΩ with 100 nF or 10 µF), with the ripple vs response trade-off worked out.
- **"Serial Oscilloscope":** STM32CubeMonitor plotting the ADC variable over the same ST-Link USB (SWD memory reads; a clone ST-Link has no virtual COM port). CubeIDE Live Expressions serve as a fallback check. A real COM-port path (BlackPill USB CDC, written in C) is out of scope unless the responsi turns out to require it.
- The chip (F401 vs F411) is detected over the ST-Link before writing the startup code.
- Deliverables:
  - a "from an empty project" build card for each of D/E/F;
  - spoken-answer notes for the ADC, PWM and DAC concepts;
  - a wiring diagram: active filter out → PA7, PA10 → RC → scope CH2, active filter → CH1.

### 6. Study notes

`~/responsi-junpro/guide/`: short markdown notes per part (A–F), also surfaced inside the app's practice mode. Sources: Listrik Dasar Units 1 and 4 (OneDrive zip), Elektronika Unit 3 (active filters), the SisMik modules, and the Teldas modules for AFG and scope usage.

## Out of scope (YAGNI)

- Freeform breadboard wiring; the user practises physical builds with real parts.
- STM32 simulation; the user has real hardware.
- Exact pixel replicas of instrument screens. Menus and behaviour matter; graphics stay clean and recognisable.

## Testing

- **Engine:** Node-runnable unit tests (no framework, `node --test`).
  - RC LPF magnitude and phase vs the analytic formula.
  - AFG load doubling.
  - AC-coupling offset removal.
  - Probe mismatch.
  - Op-amp clipping and current limit.
  - LTspice spot checks of the active LPF with and without the inductor load, reusing the Unit 3 LM324 model (`~/elektronika/P6 - Unit 3/ltspice/lib/LM324.lib`), with the results stored as fixtures.
- **Checkers:** each gets a passing bench state and at least two failing states, one per trap.
- **UI:** smoke run in a browser: load the app, do task A1 end to end, take a screenshot.
- **STM32:** build in CubeIDE (headless if possible) and flash via the ST-Link. Verify on hardware: the ADC variable tracks a DC voltage on PA7, and the PA10 duty follows on the scope or by DMM average.

## Open items (do not block the build)

- Confirm the DCS-1102B menu names against the manual; the user reports any lab differences.
- Real kit contents (R/C/L values, op-amp model); `kit.json` gets updated when known.
- Whether this year's responsi needs a real serial program for D.
