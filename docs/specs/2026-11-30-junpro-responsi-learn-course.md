# /learn course `junpro-responsi` — design

Date: 2026-11-30. Exam: Wednesday 2026-12-02.

## Why

The responsi is expected to run as gated checkpoints: the student works alone, calls the
dosen, demonstrates the result and answers questions about it, then receives the next
paper. This is hearsay, consistent with last year's paraf sheet (bank soal pp. 66-69,
`_src/banksoal.txt` lines 2196-2401). The virtual bench (spec 2026-11-18) is parked; there
is no time to build it.

## What

One `/learn` course, key `junpro-responsi`, built with the existing skill. No skill code
changes. Checkpoint behaviour lives in the course content.

### Topic order

| # | Checkpoint | Topics | Tier |
|---|---|---|---|
| 1 | A. Lab equipment (45 pts) | AFG sine + offset + phase; scope display + cursors; AC/DC coupling + x1/x10 probe; two-channel phase; PSU +-2 V + DMM | core |
| 2 | B. Passive filter (25) | first-order RC, cutoff and gain by sweep; inductor load and why it shifts | core |
| 3 | C. Active filter (50) | op-amp gain to spec (0.4a <= b < a), no clipping, supply choice; measure, compare with passive, behaviour at 10 fc | core |
| 4 | D-F. STM32 (30) | ADC on PA7; PWM on PA10 from ADC value; RC filter as DAC + comparison | core |
| 5 | Variants | passive HPF; active band-pass/HPF (Elektronika Unit 3, LM324); time constant from step response; plain gain stage; rectifier + smoothing; GPIO LED/button in assembly or C | extra |

### Each topic holds

- Procedure: button-level steps for TEXIO DCS-1102B and UNI-T UTG932E, from `_src/manuals`.
- 30-second concept answer with the formulas it needs (fc = 1/(2 pi RC), 0.707 / 45 deg at
  fc, op-amp gain ratios, phase = dt/T x 360, percent change, ADC = Vin/3.3 x 4095,
  PWM average = duty x 3.3 V). No derivations, nothing second-order.
- Two or three dosen follow-ups ("why", "what if").
- Debug order for a dead or wrong result.

### Mock checkoff

The exam-level question of each checkpoint is an oral checkoff: the quiz tab plays the
dosen, the student explains what they built, follow-ups come from the topic's bank. The
next checkpoint opens only after a pass. After the core path, B and C checkoffs may hand
out a variant instead of the LPF.

### STM32

This year's SisMik units: 1 = assembly (+ a CubeIDE HAL part), 2 = assembly, 3 = bare-metal
C. None covered ADC or PWM; last year's sheet names STM32CubeIDE. The language on the day
is unknown, so the topics teach the register sequence (RCC enable, GPIO mode, ADC1 /
TIM1 setup) and give a reference program in bare-metal C with the assembly equivalent.
PA10 = TIM1_CH3 (AF1); PA7 = ADC1_IN7. Reference code must be built and emulator- or
board-tested before it is shown as working.

## Sources

Bank soal pp. 66-69; Listrik Dasar Units 1-4 (`_src/onedrive`); Elektronika Unit 3 module
(`~/elektronika`); SisMik Units 1-3 (`~/junpro-sismik`); the two instrument manuals.

## Build order

A-C first so study can start at once, then D-F, then variants.

## Out of scope

Virtual bench, new quiz-tab features, printable sheets.
