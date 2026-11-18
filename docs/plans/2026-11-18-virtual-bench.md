# Virtual Bench (Responsi Junior Project) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser-based virtual lab bench (TEXIO DCS-1102B scope, UNI-T UTG932E AFG, dual PSU, DMM, filter lab) with randomized exam/practice sheets that auto-mark like the responsi assistant.

**Architecture:** Three layers of plain ES-module JavaScript under `app/`: `engine/` (pure maths: Fourier-series signals → complex MNA circuit solve → op-amp limits → scope acquisition; no DOM), `ui/` (panels that read/write one state store and render with DOM + canvas), `exam/` (seeded sheet generator, pure checker functions, notes, history). No backend; a launcher serves `app/` with `python -m http.server` and opens a normal browser tab.

**Tech Stack:** Vanilla JS (ES2022 modules), HTML/CSS, `<canvas>`; tests with Node 24 built-in runner (`node --test`); LTspice 26 (`C:/Program Files/ADI/LTspice/LTspice.exe`) for cross-check fixtures; Microsoft Edge headless for UI self-tests.

Spec: `docs/specs/2026-11-18-responsi-trainer-design.md`. STM32 kit and printed notes are separate plans (not here).

## Global Constraints

- Repo root: `C:\Users\default.LAPTOP-TTHN82ES\responsi-junpro` (git repo, commit after every task; end commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`).
- **No npm dependencies, no build step, no backend.** `package.json` exists only to set `"type": "module"` and the test script.
- Engine files must not touch `window`/`document`; they must run under Node.
- All randomness goes through an injectable `rnd()` (default `Math.random`) so tests are deterministic.
- Units inside the engine are SI (V, A, s, Hz, Ω, F, H). Angles in **degrees** at the state/UI level, radians inside maths.
- Sheet text is Indonesian (mirrors the real lembar penilaian); UI chrome and reasons may be English/Indonesian mix but reasons must be specific ("CH1 coupling is AC; sheet requires DC").
- Instruments modelled: scope **TEXIO DCS-1102B** (10 × 8 div screen), AFG **UNI-T UTG932E** (2 ch, 50 Ω output, Load High-Z/50 Ω), dual-channel PSU (independent/series), generic DMM. Op-amp **LM324**.
- The app must never display computed ωc/K before the user has recorded a measurement (spec: "BUKAN perhitungan").
- Launch = normal browser tab at `http://127.0.0.1:8765/` (website mode). Python at `%USERPROFILE%\miniconda3\python.exe`.
- Untrusted-data rule: source PDFs live in `_src/` (git-ignored); never execute anything from there.

## File Structure

```
responsi-junpro/
  package.json                 type:module, "test": "node --test tests/"
  launch.cmd                   start server + open tab
  README.md                    how to run / test
  docs/instruments.md          menu/knob reference distilled from the two manuals (Task 1)
  app/
    index.html  style.css  main.js  store.js  kit.json
    selftest.html  selftest.js       headless UI checks
    engine/
      complex.js    complex numbers + linear solve
      signal.js     periodic signals as Fourier components
      afg.js        UTG932E output model
      psu.js        dual PSU terminals + DMM reading
      circuit.js    topologies → netlist → MNA AC solve; LM324 params
      opamp.js      clip / current-limit / slew post-processing
      bench.js      default state + computeNodeSignals(bench)
      truth.js      clean transfer function, cutoff search
      scope.js      acquisition, trigger, quantization, measure, cursors, autoset, steps
    ui/
      labels.js     instrument strings (from docs/instruments.md)
      knob.js       reusable knob control
      scopePanel.js afgPanel.js psuPanel.js dmmPanel.js labPanel.js examPanel.js
    exam/
      rng.js  generator.js  checkers.js  notes.js  history.js
  tests/
    engine/*.test.js  exam/*.test.js
    fixtures/ltspice.json
  tools/
    ltspice/gen_fixtures.py   tools/selftest.sh
```

---

### Task 1: Scaffold + instrument reference from the real manuals

**Files:**
- Create: `package.json`, `README.md`, `docs/instruments.md`, `app/ui/labels.js`, `tests/engine/smoke.test.js`

**Interfaces:**
- Produces: `app/ui/labels.js` exporting `SCOPE` and `AFG` objects (shape below) used by Tasks 8–9. Field names are fixed; string values come from the manuals.

- [ ] **Step 1: Scaffold**

`package.json`:
```json
{ "name": "responsi-junpro", "private": true, "type": "module",
  "scripts": { "test": "node --test tests/" } }
```
`tests/engine/smoke.test.js`:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
test('node test runner works', () => assert.equal(1 + 1, 2));
```
Run: `cd ~/responsi-junpro && npm test` → Expected: `# pass 1`.

- [ ] **Step 2: Research the manuals**

Use WebSearch/WebFetch. Find the TEXIO DCS-1000B series user manual (DCS-1102B; check whether it is a GW Instek GDS-1000B OEM and if so the GDS-1000B manual is acceptable) and the UNI-T UTG900E series user manual (UTG932E). Download PDFs to `_src/manuals/` (git-ignored) and extract text with `pdftotext -layout`.

- [ ] **Step 3: Write `docs/instruments.md`**

Required sections (fill each from the manual, cite page numbers):
1. Scope: front-panel keys list; screen divisions (expect 10×8); V/div range and steps; time/div range and steps; CH menu softkeys and their options (coupling, invert, BW limit, probe attenuation); Cursor menu (how to choose H/V, select cursor 1/2/both, which knob moves them, readout format); Measure menu (available items, how to add); Trigger menu (source, edge/slope, mode Auto/Normal, level knob); Autoset behaviour; Run/Stop.
2. AFG: front-panel keys; how a channel is selected vs its output toggled; how waveform is chosen; how Freq/Amp/Offset/Phase are selected and entered (keypad + unit softkeys); amplitude units available (Vpp/Vrms/dBm); where Load (High-Z/50 Ω) is set; phase-alignment function name and menu path; output limits for High-Z and 50 Ω.
3. A short "differences from our default labels" list.

- [ ] **Step 4: Write `app/ui/labels.js`**

Exact shape (replace string values with the manual's wording if it differs; keep keys):
```js
export const SCOPE = {
  brand: 'TEXIO', model: 'DCS-1102B', divX: 10, divY: 8,
  keys: { ch1: 'CH1', ch2: 'CH2', measure: 'Measure', cursor: 'Cursor', trigger: 'Trigger Menu',
          autoset: 'Autoset', runstop: 'Run/Stop' },
  chMenu: [
    { key: 'coupling', label: 'Coupling', options: ['DC', 'AC', 'GND'] },
    { key: 'invert',   label: 'Invert',   options: ['Off', 'On'] },
    { key: 'bwl',      label: 'BW Limit', options: ['Off', 'On'] },
    { key: 'probeMenu',label: 'Probe',    options: ['x1', 'x10'] },
  ],
  cursorMenu: { source: 'Source', horizontal: 'Horizontal', vertical: 'Vertical',
                selectOptions: ['Cursor 1', 'Cursor 2', 'Both'] },
  measureItems: ['Vpp', 'Vmax', 'Vmin', 'Vavg', 'Vrms', 'Freq', 'Period'],
  trigMenu: { source: 'Source', slope: 'Slope', mode: 'Mode', slopeOptions: ['Rise', 'Fall'], modeOptions: ['Auto', 'Normal'] },
};
export const AFG = {
  brand: 'UNI-T', model: 'UTG932E',
  keys: { ch1: 'CH1', ch2: 'CH2', menu: 'Menu', utility: 'Utility' },
  waves: [ { key: 'sine', label: 'Sine' }, { key: 'square', label: 'Square' },
           { key: 'ramp', label: 'Ramp' }, { key: 'dc', label: 'DC' } ],
  params: [ { key: 'freq', label: 'Freq' }, { key: 'amp', label: 'Ampl' },
            { key: 'offset', label: 'Offset' }, { key: 'phase', label: 'Phase' } ],
  units: { freq: ['MHz', 'kHz', 'Hz'], amp: ['Vpp', 'mVpp', 'Vrms', 'mVrms'], offset: ['V', 'mV'], phase: ['°'] },
  load: { label: 'Load', options: ['High-Z', '50Ω'] },
  align: { label: 'Phase Align', path: 'Utility > ... (from manual)' },
  limits: { highz: { maxVpp: 20, maxAbs: 10 }, ohm50: { maxVpp: 10, maxAbs: 5 }, maxFreq: 30e6 },
};
```
Add a test `tests/engine/labels.test.js`:
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { SCOPE, AFG } from '../../app/ui/labels.js';
test('labels shape', () => {
  assert.equal(SCOPE.divX, 10); assert.ok(SCOPE.chMenu.find(m => m.key === 'coupling'));
  assert.deepEqual(AFG.waves.map(w => w.key), ['sine', 'square', 'ramp', 'dc']);
  assert.ok(AFG.limits.highz.maxVpp > AFG.limits.ohm50.maxVpp);
});
```
Run `npm test` → PASS.

- [ ] **Step 5: README + commit**

`README.md`: one paragraph what it is, `launch.cmd` to run, `npm test` to test, `bash tools/selftest.sh` for UI checks, pointer to spec/plan.
```bash
git add -A && git commit -m "Scaffold project and instrument reference from manuals"
```

---

### Task 2: Complex maths + Fourier signal model

**Files:**
- Create: `app/engine/complex.js`, `app/engine/signal.js`
- Test: `tests/engine/signal.test.js`

**Interfaces:**
- Produces:
  - `complex.js`: `C(re, im=0)`, `add`, `sub`, `mul`, `div`, `abs`, `arg`, `polar(mag, rad)`, `solve(A: Complex[][], b: Complex[]): Complex[]`.
  - `signal.js`: a **Signal** is `Array<{f0:number, dc:number, h:Array<{k:number, X:Complex}>}>`, meaning `x(t) = Σ_comp [dc + Σ_k Re(X·e^{j2π k f0 t})]`. Exports `waveComponent({wave, freq, ampVpp, offset, phaseDeg}, nhMax=99)`, `dcSignal(v)`, `evalAt(sig,t)`, `sample(sig,t0,dt,n): Float64Array`, `applyH(sig, H:(f)=>Complex)`, `scale(sig,g)`, `sum(...sigs)`, `fromPeriodSamples(v: ArrayLike<number>, f0, nh=64)`.

- [ ] **Step 1: Write failing tests** — `tests/engine/signal.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { C, solve, abs } from '../../app/engine/complex.js';
import { waveComponent, evalAt, sample, applyH, scale, fromPeriodSamples, dcSignal } from '../../app/engine/signal.js';
const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('solve 2x2 complex', () => {
  const x = solve([[C(2), C(0, 1)], [C(1), C(1)]], [C(1), C(2)]);
  // check A·x = b
  close(2 * x[0].re - x[1].im, 1, 1e-12); close(2 * x[0].im + x[1].re, 0, 1e-12);
  close(x[0].re + x[1].re, 2, 1e-12);
});
test('sine: 1.5 + 2 sin(2π·1000 t)', () => {
  const s = [waveComponent({ wave: 'sine', freq: 1000, ampVpp: 4, offset: 1.5, phaseDeg: 0 })];
  close(evalAt(s, 0), 1.5, 1e-12); close(evalAt(s, 0.25e-3), 3.5, 1e-9); close(evalAt(s, 0.75e-3), -0.5, 1e-9);
});
test('sine phase 90° equals cosine', () => {
  const s = [waveComponent({ wave: 'sine', freq: 1000, ampVpp: 2, offset: 0, phaseDeg: 90 })];
  close(evalAt(s, 0), 1, 1e-12);
});
test('square approximates ±A', () => {
  const s = [waveComponent({ wave: 'square', freq: 1000, ampVpp: 2, offset: 0, phaseDeg: 0 })];
  close(evalAt(s, 0.25e-3), 1, 0.05); close(evalAt(s, 0.75e-3), -1, 0.05);
});
test('applyH with RC low-pass halves power at fc', () => {
  const fc = 1000, s = [waveComponent({ wave: 'sine', freq: fc, ampVpp: 2, offset: 1, phaseDeg: 0 })];
  const H = f => { const d = 1 + (f / fc) ** 2; return C(1 / d, -(f / fc) / d); };
  const y = applyH(s, H);
  close(y[0].dc, 1, 1e-12); close(abs(y[0].h[0].X), 1 / Math.SQRT2, 1e-12);
});
test('fromPeriodSamples round-trips a sine', () => {
  const s = [waveComponent({ wave: 'sine', freq: 50, ampVpp: 2, offset: 0.3, phaseDeg: 30 })];
  const v = sample(s, 0, 1 / 50 / 256, 256);
  const r = fromPeriodSamples(v, 50, 8);
  for (const t of [0, 1e-3, 7e-3]) close(evalAt(r, t), evalAt(s, t), 1e-9);
});
test('scale and dcSignal', () => { close(evalAt(scale(dcSignal(2), -0.5), 0), -1, 0); });
```
Run `npm test` → FAIL (modules missing).

- [ ] **Step 2: Implement `app/engine/complex.js`**
```js
export const C = (re, im = 0) => ({ re, im });
export const add = (a, b) => C(a.re + b.re, a.im + b.im);
export const sub = (a, b) => C(a.re - b.re, a.im - b.im);
export const mul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
export const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
export const abs = a => Math.hypot(a.re, a.im);
export const arg = a => Math.atan2(a.im, a.re);
export const polar = (m, ph) => C(m * Math.cos(ph), m * Math.sin(ph));
/** Gaussian elimination with partial pivoting. A is n×n Complex, b length n. */
export function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row.map(z => C(z.re, z.im)), C(b[i].re, b[i].im)]);
  for (let c = 0; c < n; c++) {
    let p = c, best = abs(M[c][c]);
    for (let r = c + 1; r < n; r++) { const m = abs(M[r][c]); if (m > best) { best = m; p = r; } }
    if (best < 1e-300) throw new Error('singular matrix');
    if (p !== c) [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      if (M[r][c].re === 0 && M[r][c].im === 0) continue;
      const f = div(M[r][c], M[c][c]);
      for (let k = c; k <= n; k++) M[r][k] = sub(M[r][k], mul(f, M[c][k]));
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s = sub(s, mul(M[r][k], x[k]));
    x[r] = div(s, M[r][r]);
  }
  return x;
}
```

- [ ] **Step 3: Implement `app/engine/signal.js`**
```js
import { C, mul, polar } from './complex.js';
export const dcSignal = v => [{ f0: 0, dc: v, h: [] }];
export function waveComponent({ wave, freq, ampVpp, offset, phaseDeg }, nhMax = 99) {
  const A = ampVpp / 2, ph = phaseDeg * Math.PI / 180;
  if (wave === 'dc' || !(freq > 0)) return { f0: 0, dc: offset, h: [] };
  const h = [];
  if (wave === 'sine') h.push({ k: 1, X: polar(A, ph - Math.PI / 2) });
  else {
    const N = Math.max(1, Math.min(nhMax, Math.floor(30e6 / freq)));
    for (let k = 1; k <= N; k++) {
      let a = 0;
      if (wave === 'square' && k % 2 === 1) a = 4 * A / (Math.PI * k);
      if (wave === 'ramp') a = 2 * A * (k % 2 ? 1 : -1) / (Math.PI * k);
      if (!a) continue;
      const x = Math.PI * k / (N + 1), sigma = Math.sin(x) / x; // Lanczos: tame Gibbs ringing
      h.push({ k, X: polar(a * sigma, k * ph - Math.PI / 2) });
    }
  }
  return { f0: freq, dc: offset, h };
}
export function evalAt(sig, t) {
  let v = 0;
  for (const c of sig) {
    v += c.dc;
    const w = 2 * Math.PI * c.f0 * t;
    for (const { k, X } of c.h) v += X.re * Math.cos(k * w) - X.im * Math.sin(k * w);
  }
  return v;
}
export function sample(sig, t0, dt, n) { const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = evalAt(sig, t0 + i * dt); return o; }
export const applyH = (sig, H) => sig.map(c => ({ f0: c.f0, dc: c.dc === 0 ? 0 : c.dc * H(0).re, h: c.h.map(({ k, X }) => ({ k, X: mul(X, H(k * c.f0)) })) }));
export const scale = (sig, g) => sig.map(c => ({ f0: c.f0, dc: c.dc * g, h: c.h.map(({ k, X }) => ({ k, X: C(X.re * g, X.im * g) })) }));
export const sum = (...sigs) => sigs.flat();
export function fromPeriodSamples(v, f0, nh = 64) {
  const N = v.length; let dc = 0; for (const x of v) dc += x; dc /= N;
  if (!(f0 > 0) || N < 2) return [{ f0: 0, dc, h: [] }];
  const h = [];
  for (let k = 1; k <= nh && k < N / 2; k++) {
    let re = 0, im = 0;
    for (let i = 0; i < N; i++) { const a = 2 * Math.PI * k * i / N; re += v[i] * Math.cos(a); im += v[i] * Math.sin(a); }
    h.push({ k, X: C(2 * re / N, -2 * im / N) });
  }
  return [{ f0, dc, h }];
}
```

- [ ] **Step 4: Run** `npm test` → all PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "Engine: complex solver and Fourier signal model"`

---

### Task 3: AFG model + PSU terminals + DMM

**Files:**
- Create: `app/engine/afg.js`, `app/engine/psu.js`
- Test: `tests/engine/afg_psu.test.js`

**Interfaces:**
- Consumes: `waveComponent`, `scale`, `sum`, `dcSignal` (Task 2).
- Produces:
  - AFG channel state `{on, wave, freq, ampVpp, offset, phaseDeg, load:'highz'|'50', ampUnit:'Vpp'|'Vrms', skewDeg}`; AFG state `{ch:[ch,ch], sel:0|1, aligned:boolean}`.
  - `defaultAfg()`, `afgEmf(ch): Signal|null` (open-circuit EMF behind 50 Ω), `AFG_RS=50`, `afgLimits(ch): string[]`, `afgSetParam(afg, i, key, value, rnd=Math.random): afg` (keys `wave|freq|ampVpp|offset|phaseDeg|load|on|ampUnit`; changing `freq` or `wave` randomizes that channel's `skewDeg` and sets `aligned=false`), `afgAlign(afg)`, `vppToVrms(vpp, wave)`, `vrmsToVpp(vrms, wave)`.
  - PSU state `{mode:'indep'|'series', out:boolean, ch:[{v,ilim},{v,ilim}], tie:{ch1:'neg'|'pos'|'none', ch2:'neg'|'pos'|'none', com:boolean}}`.
  - `defaultPsu()`, `psuTerminals(psu): {v:{psu1p,psu1n,psu2p,psu2n}, group:{[term]: 'gnd'|'c1'|'c2'|'s'}}` — `group` is `'gnd'` when that terminal is referenced to bench ground, otherwise the floating group id.
  - DMM state `{mode:'DCV'|'ACV', pos:nodeId, neg:nodeId}`; `dmmRead(dmm, nodes, groups, rnd=Math.random): {value:number, floating:boolean}` where `nodes` maps node id → Signal and `groups` maps node id → group (`'gnd'` for all circuit nodes).

- [ ] **Step 1: Failing tests**
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { defaultAfg, afgEmf, afgLimits, afgSetParam, afgAlign, vppToVrms } from '../../app/engine/afg.js';
import { defaultPsu, psuTerminals, dmmRead } from '../../app/engine/psu.js';
import { evalAt, dcSignal } from '../../app/engine/signal.js';
const close = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
const zeroRnd = () => 0.5;

test('High-Z load: EMF equals setting', () => {
  let a = defaultAfg();
  a = afgSetParam(a, 0, 'on', true); a = afgSetParam(a, 0, 'ampVpp', 4); a = afgSetParam(a, 0, 'offset', 1.5);
  a = afgAlign(a);
  const e = afgEmf(a.ch[0]); close(evalAt(e, 0.25e-3), 3.5, 1e-9);
});
test('50Ω load setting doubles EMF (shows 2x on high-Z scope)', () => {
  let a = afgSetParam(defaultAfg(), 0, 'on', true); a = afgSetParam(a, 0, 'ampVpp', 2); a = afgSetParam(a, 0, 'load', '50'); a = afgAlign(a);
  close(evalAt(afgEmf(a.ch[0]), 0.25e-3), 2, 1e-9);
});
test('off channel has no EMF', () => assert.equal(afgEmf(defaultAfg().ch[0]), null));
test('freq change breaks alignment, align fixes it', () => {
  let a = afgSetParam(defaultAfg(), 1, 'freq', 2000, () => 0.25);
  assert.equal(a.aligned, false); assert.equal(a.ch[1].skewDeg, 90);
  a = afgAlign(a); assert.equal(a.ch[1].skewDeg, 0); assert.equal(a.aligned, true);
});
test('limits', () => {
  let a = afgSetParam(defaultAfg(), 0, 'ampVpp', 12); a = afgSetParam(a, 0, 'load', '50');
  assert.ok(afgLimits(a.ch[0]).length > 0);
});
test('vrms sine', () => close(vppToVrms(2 * Math.SQRT2, 'sine'), 1, 1e-12));

test('indep PSU: CH1 neg tied → +V, CH2 pos tied → -V', () => {
  const p = { ...defaultPsu(), out: true, ch: [{ v: 2, ilim: 0.1 }, { v: 2, ilim: 0.1 }], tie: { ch1: 'neg', ch2: 'pos', com: false } };
  const t = psuTerminals(p);
  assert.equal(t.v.psu1p, 2); assert.equal(t.v.psu2n, -2); assert.equal(t.group.psu1p, 'gnd'); assert.equal(t.group.psu2n, 'gnd');
});
test('untied channel floats', () => {
  const p = { ...defaultPsu(), out: true, ch: [{ v: 5, ilim: 0.1 }, { v: 0, ilim: 0.1 }] };
  const t = psuTerminals(p); assert.equal(t.group.psu1p, 'c1');
});
test('series mode with COM tied gives ±V', () => {
  const p = { ...defaultPsu(), mode: 'series', out: true, ch: [{ v: 9, ilim: 0.1 }, { v: 9, ilim: 0.1 }], tie: { ch1: 'none', ch2: 'none', com: true } };
  const t = psuTerminals(p); assert.equal(t.v.psu1p, 9); assert.equal(t.v.psu2n, -9);
});
test('DMM DCV across grounded terminal, floating vs gnd is garbage', () => {
  const nodes = { psu1p: dcSignal(2), gnd: [] }, groups = { psu1p: 'gnd', gnd: 'gnd' };
  close(dmmRead({ mode: 'DCV', pos: 'psu1p', neg: 'gnd' }, nodes, groups, zeroRnd).value, 2, 0.01);
  const r = dmmRead({ mode: 'DCV', pos: 'psu1p', neg: 'gnd' }, nodes, { psu1p: 'c1', gnd: 'gnd' }, zeroRnd);
  assert.equal(r.floating, true);
});
```
Run → FAIL.

- [ ] **Step 2: Implement `app/engine/afg.js`**
```js
import { waveComponent } from './signal.js';
export const AFG_RS = 50;
const defCh = () => ({ on: false, wave: 'sine', freq: 1000, ampVpp: 0.1, offset: 0, phaseDeg: 0, load: 'highz', ampUnit: 'Vpp', skewDeg: 0 });
export const defaultAfg = () => ({ ch: [defCh(), defCh()], sel: 0, aligned: true });
export function afgEmf(ch) {
  if (!ch.on) return null;
  const g = ch.load === '50' ? 2 : 1;
  return [waveComponent({ wave: ch.wave, freq: ch.freq, ampVpp: ch.ampVpp * g, offset: ch.offset * g, phaseDeg: ch.phaseDeg + ch.skewDeg })];
}
export function afgLimits(ch) {
  const hz = ch.load === 'highz', maxPP = hz ? 20 : 10, maxAbs = hz ? 10 : 5, e = [];
  if (ch.wave !== 'dc' && ch.ampVpp > maxPP) e.push(`Amplitude max ${maxPP} Vpp at ${hz ? 'High-Z' : '50Ω'}`);
  if (Math.abs(ch.offset) + (ch.wave === 'dc' ? 0 : ch.ampVpp / 2) > maxAbs) e.push(`|Offset| + Vpp/2 must be ≤ ${maxAbs} V`);
  if (ch.freq > 30e6) e.push('Freq max 30 MHz');
  return e;
}
export function afgSetParam(afg, i, key, value, rnd = Math.random) {
  const ch = afg.ch.map(c => ({ ...c }));
  ch[i][key] = value;
  let aligned = afg.aligned;
  if (key === 'freq' || key === 'wave') { ch[i].skewDeg = rnd() * 360; aligned = false; }
  return { ...afg, ch, aligned };
}
export const afgAlign = afg => ({ ...afg, ch: afg.ch.map(c => ({ ...c, skewDeg: 0 })), aligned: true });
const crest = w => (w === 'square' ? 1 : w === 'ramp' ? Math.sqrt(3) : Math.SQRT2);
export const vppToVrms = (vpp, wave) => vpp / 2 / crest(wave);
export const vrmsToVpp = (vrms, wave) => vrms * 2 * crest(wave);
```

- [ ] **Step 3: Implement `app/engine/psu.js`**
```js
import { scale, sum } from './signal.js';
export const defaultPsu = () => ({ mode: 'indep', out: false, ch: [{ v: 0, ilim: 0.5 }, { v: 0, ilim: 0.5 }], tie: { ch1: 'none', ch2: 'none', com: false } });
export function psuTerminals(psu) {
  const v1 = psu.out ? psu.ch[0].v : 0, v2 = psu.out ? psu.ch[1].v : 0;
  if (psu.mode === 'series') {
    const g = psu.tie.com ? 'gnd' : 's';
    return { v: { psu1p: v1, psu1n: 0, psu2p: 0, psu2n: -v2 }, group: { psu1p: g, psu1n: g, psu2p: g, psu2n: g } };
  }
  const one = (v, tie, id) => tie === 'pos' ? { p: 0, n: -v, g: 'gnd' } : { p: v, n: 0, g: tie === 'neg' ? 'gnd' : id };
  const a = one(v1, psu.tie.ch1, 'c1'), b = one(v2, psu.tie.ch2, 'c2');
  return { v: { psu1p: a.p, psu1n: a.n, psu2p: b.p, psu2n: b.n }, group: { psu1p: a.g, psu1n: a.g, psu2p: b.g, psu2n: b.g } };
}
const gauss = rnd => { const u = Math.max(rnd(), 1e-12), w = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w); };
export function dmmRead(dmm, nodes, groups, rnd = Math.random) {
  const gp = groups[dmm.pos] ?? 'gnd', gn = groups[dmm.neg] ?? 'gnd';
  if (gp !== gn && (gp !== 'gnd' || gn !== 'gnd')) return { value: (rnd() - 0.5) * 0.04, floating: true };
  const d = sum(nodes[dmm.pos] ?? [], scale(nodes[dmm.neg] ?? [], -1));
  let value;
  if (dmm.mode === 'DCV') value = d.reduce((s, c) => s + c.dc, 0);
  else value = Math.sqrt(d.reduce((s, c) => s + c.h.reduce((q, { X }) => q + (X.re ** 2 + X.im ** 2) / 2, 0), 0));
  return { value: value * (1 + 0.001 * gauss(rnd)) + 0.0005 * gauss(rnd), floating: false };
}
```
Note: in the floating test `rnd` returns 0.5 so `value` is 0 — fine.

- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `git commit -am "Engine: AFG, PSU and DMM models"` (use `git add -A` first).

---

### Task 4: Circuit topologies + MNA solver + truth functions

**Files:**
- Create: `app/engine/circuit.js`, `app/engine/truth.js`, `app/kit.json`
- Test: `tests/engine/circuit.test.js`

**Interfaces:**
- Consumes: `complex.js`.
- Produces:
  - Circuit state `{topo:'none'|'rc'|'act_noninv'|'act_inv'|'act_div', parts:{R,C,R1,R2,Rf,Rg,Cf}, load:{on:boolean, L:number, rs:number}, rails:{pos:termId, neg:termId}}` (`Rg: null` in `act_noninv` = voltage follower). termId ∈ `'psu1p'|'psu1n'|'psu2p'|'psu2n'|'gnd'`.
  - `LM324` constants object.
  - `buildNetlist(circuit, scopeLoads:[{node, probeSwitch}], afgOn:[bool,bool]): Element[]`. Elements: `{id,t:'R'|'C'|'L',a,b,v,rs?}`, `{id,t:'V',p,n,src}`, `{id,t:'OA',inp,inn,out}`. Real node names: `afg1, afg2, vout, a, n, 0`.
  - `solveAC(net, f, srcId): {v: Map<node,Complex>, i: Map<elemId,Complex>}` (`i` holds current *delivered into the circuit* by each V/OA element).
  - `CIRCUIT_NODES = ['afg1','afg2','vout','a','n']`, `netNodes(net): Set<string>`.
  - `truth.js`: `transferAt(bench, f): Complex` = V(vout)/V(afg1) with AFG1 forced on; `cutoff(bench): {G0, f0peak, fc, wc}` (G0 = max |H| over 1 Hz–1 MHz; fc = first frequency above the peak where |H| = G0/√2, refined by bisection).
- `kit.json` shape: `{ "R": [ohms...], "C": [farads...], "L": [{"L":henry,"rs":ohm,"label":"10 mH"}...], "opamp": "LM324" }`.

- [ ] **Step 1: `app/kit.json`**
```json
{
  "R": [100,150,220,330,470,560,680,820,1000,1200,1500,1800,2200,2700,3300,3900,4700,5600,6800,8200,10000,12000,15000,18000,22000,27000,33000,39000,47000,56000,68000,82000,100000],
  "C": [1e-9,2.2e-9,4.7e-9,10e-9,22e-9,33e-9,47e-9,100e-9,220e-9,470e-9,1e-6,2.2e-6,4.7e-6,10e-6,22e-6,47e-6,100e-6],
  "L": [{"L":1e-3,"rs":5,"label":"1 mH"},{"L":10e-3,"rs":25,"label":"10 mH"},{"L":100e-3,"rs":150,"label":"100 mH"}],
  "opamp": "LM324"
}
```

- [ ] **Step 2: Failing tests** — `tests/engine/circuit.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { buildNetlist, solveAC } from '../../app/engine/circuit.js';
import { abs, arg } from '../../app/engine/complex.js';
const close = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
const rc = { topo: 'rc', parts: { R: 10e3, C: 10e-9 }, load: { on: false, L: 10e-3, rs: 25 }, rails: { pos: 'psu1p', neg: 'psu2n' } };

test('RC: |H| at 1/(2πRC) is 0.707 (×10 probe, tiny loading)', () => {
  const net = buildNetlist(rc, [{ node: 'vout', probeSwitch: 10 }], [true, false]);
  const fc = 1 / (2 * Math.PI * 10e3 * 10e-9);
  const s = solveAC(net, fc, 'afg1');
  const H = abs(s.v.get('vout')) / abs(s.v.get('afg1'));
  close(H, Math.SQRT1_2, 0.01); close(arg(s.v.get('vout')) - arg(s.v.get('afg1')), -Math.PI / 4, 0.02);
});
test('DC solve works (f=0) and inductor load shorts DC', () => {
  const net = buildNetlist({ ...rc, load: { on: true, L: 10e-3, rs: 25 } }, [], [true, false]);
  const s = solveAC(net, 0, 'afg1');
  close(abs(s.v.get('vout')), 25 / (10e3 + 50 + 25), 1e-4);
});
test('act_div gain R2/(R1+R2) and fc from R1||R2', () => {
  const c = { topo: 'act_div', parts: { R1: 10e3, R2: 15e3, C: 10e-9 }, load: { on: false }, rails: rc.rails };
  const net = buildNetlist(c, [], [true, false]);
  const s = solveAC(net, 10, 'afg1');
  close(abs(s.v.get('vout')) / abs(s.v.get('afg1')), 0.6, 0.005);
});
test('act_inv gain -Rf/R1 at low f', () => {
  const c = { topo: 'act_inv', parts: { R1: 10e3, Rf: 4.7e3, Cf: 10e-9 }, load: { on: false }, rails: rc.rails };
  const s = solveAC(buildNetlist(c, [], [true, false]), 10, 'afg1');
  const H = s.v.get('vout'); close(abs(H) / abs(s.v.get('afg1')), 0.47, 0.005); assert.ok(H.re < 0);
});
test('op-amp output current reported', () => {
  const c = { topo: 'act_div', parts: { R1: 1e3, R2: 1e3, C: 1e-9 }, load: { on: true, L: 10e-3, rs: 25 }, rails: rc.rails };
  const s = solveAC(buildNetlist(c, [], [true, false]), 0, 'afg1');
  close(abs(s.i.get('U1')), 0.5 / 25, 0.002);
});
```
(`truth.js` needs `defaultBench` from Task 5 to be exercised, so its test lives in Task 5's `bench.test.js`.)

- [ ] **Step 3: Implement `app/engine/circuit.js`**
```js
import { C, add, sub, div, mul, solve } from './complex.js';
export const LM324 = { A0: 1e5, gbw: 1e6, ro: 50, sr: 0.5e6, ilimSrc: 0.04, ilimSink: 0.02, headHigh: 1.5, headLow: 0.05, vmaxTotal: 32 };
export const CIRCUIT_NODES = ['afg1', 'afg2', 'vout', 'a', 'n'];
const GMIN = 1e-12;
export function buildNetlist(circuit, scopeLoads, afgOn) {
  const net = [], p = circuit.parts ?? {};
  const R = (id, a, b, v) => net.push({ id, t: 'R', a, b, v });
  const Cap = (id, a, b, v) => net.push({ id, t: 'C', a, b, v });
  const OA = (inp, inn) => { net.push({ id: 'U1', t: 'OA', inp, inn, out: 'vout~oa' }); R('Ro', 'vout~oa', 'vout', LM324.ro); };
  if (afgOn[0]) { net.push({ id: 'V1', t: 'V', p: 'afg1~s', n: '0', src: 'afg1' }); R('Rs1', 'afg1~s', 'afg1', 50); }
  if (afgOn[1]) { net.push({ id: 'V2', t: 'V', p: 'afg2~s', n: '0', src: 'afg2' }); R('Rs2', 'afg2~s', 'afg2', 50); }
  switch (circuit.topo) {
    case 'rc': R('R', 'afg1', 'vout', p.R); Cap('C', 'vout', '0', p.C); break;
    case 'act_noninv':
      R('R', 'afg1', 'a', p.R); Cap('C', 'a', '0', p.C); OA('a', 'n');
      if (p.Rg) { R('Rf', 'vout', 'n', p.Rf); R('Rg', 'n', '0', p.Rg); } else R('Rf', 'vout', 'n', 1e-3);
      break;
    case 'act_inv': R('R1', 'afg1', 'n', p.R1); R('Rf', 'n', 'vout', p.Rf); Cap('Cf', 'n', 'vout', p.Cf); OA('0', 'n'); break;
    case 'act_div': R('R1', 'afg1', 'a', p.R1); R('R2', 'a', '0', p.R2); Cap('C', 'a', '0', p.C); OA('a', 'vout'); break;
  }
  if (circuit.topo !== 'none' && circuit.load?.on) net.push({ id: 'L1', t: 'L', a: 'vout', b: '0', v: circuit.load.L, rs: circuit.load.rs ?? 0.01 });
  scopeLoads.forEach(({ node, probeSwitch }, k) => {
    if (!CIRCUIT_NODES.includes(node)) return;
    R(`Rscope${k}`, node, '0', probeSwitch === 10 ? 10e6 : 1e6);
    Cap(`Cscope${k}`, node, '0', probeSwitch === 10 ? 15e-12 : 115e-12);
  });
  return net;
}
export function netNodes(net) {
  const s = new Set();
  for (const e of net) for (const n of [e.a, e.b, e.p, e.n, e.inp, e.inn, e.out]) if (n && n !== '0') s.add(n);
  return s;
}
function admittance(e, f) {
  const w = 2 * Math.PI * f;
  if (e.t === 'R') return C(1 / e.v);
  if (e.t === 'C') return C(0, w * e.v);
  if (e.t === 'L') return div(C(1), C(Math.max(e.rs ?? 0, 1e-3), w * e.v));
  throw new Error('not passive ' + e.t);
}
export function solveAC(net, f, srcId) {
  const names = [...netNodes(net)], idx = new Map(names.map((n, i) => [n, i]));
  const branches = net.filter(e => e.t === 'V' || e.t === 'OA');
  const N = names.length + branches.length;
  const A = Array.from({ length: N }, () => Array.from({ length: N }, () => C(0)));
  const b = Array.from({ length: N }, () => C(0));
  const at = (r, c, z) => { if (r >= 0 && c >= 0) A[r][c] = add(A[r][c], z); };
  const ix = n => (n === '0' ? -1 : idx.get(n));
  names.forEach((_, i) => at(i, i, C(GMIN)));
  for (const e of net) {
    if (e.t === 'V' || e.t === 'OA') continue;
    const y = admittance(e, f), ia = ix(e.a), ib = ix(e.b), ny = C(-y.re, -y.im);
    at(ia, ia, y); at(ib, ib, y); at(ia, ib, ny); at(ib, ia, ny);
  }
  branches.forEach((e, j) => {
    const r = names.length + j;
    if (e.t === 'V') {
      const ip = ix(e.p), inn = ix(e.n);
      at(ip, r, C(1)); at(inn, r, C(-1)); at(r, ip, C(1)); at(r, inn, C(-1));
      b[r] = C(e.src === srcId ? 1 : 0);
    } else {
      const Aol = div(C(LM324.A0), C(1, f * LM324.A0 / LM324.gbw));
      const io = ix(e.out), ip = ix(e.inp), inn = ix(e.inn);
      at(io, r, C(1)); at(r, io, C(1));
      at(r, ip, C(-Aol.re, -Aol.im)); at(r, inn, Aol);
    }
  });
  const x = solve(A, b);
  const v = new Map([['0', C(0)]]); names.forEach((n, i) => v.set(n, x[i]));
  const i = new Map(); branches.forEach((e, j) => { const z = x[names.length + j]; i.set(e.id, C(-z.re, -z.im)); });
  return { v, i };
}
```

- [ ] **Step 4: Implement `app/engine/truth.js`**
```js
import { abs, div } from './complex.js';
import { buildNetlist, solveAC } from './circuit.js';
export function transferAt(bench, f) {
  const loads = bench.scope.ch.filter(c => c.on && c.tip).map(c => ({ node: c.tip, probeSwitch: c.probeSwitch }));
  const s = solveAC(buildNetlist(bench.circuit, loads, [true, false]), f, 'afg1');
  return div(s.v.get('vout'), s.v.get('afg1'));
}
export function cutoff(bench) {
  const g = f => abs(transferAt(bench, f));
  const fs = Array.from({ length: 481 }, (_, k) => 10 ** (k / 80)); // 1 Hz .. 1 MHz
  const gs = fs.map(g);
  let ip = 0; gs.forEach((x, k) => { if (x > gs[ip]) ip = k; });
  const G0 = gs[ip], target = G0 / Math.SQRT2;
  let k = ip; while (k < fs.length && gs[k] >= target) k++;
  if (k >= fs.length) return { G0, f0peak: fs[ip], fc: NaN, wc: NaN };
  let lo = fs[k - 1] ?? fs[0], hi = fs[k];
  for (let it = 0; it < 60; it++) { const m = Math.sqrt(lo * hi); if (g(m) >= target) lo = m; else hi = m; }
  const fc = Math.sqrt(lo * hi);
  return { G0, f0peak: fs[ip], fc, wc: 2 * Math.PI * fc };
}
```

- [ ] **Step 5: Run** `npm test` → PASS.
- [ ] **Step 6: Commit** `git add -A && git commit -m "Engine: circuit topologies, MNA AC solver, truth functions"`

---

### Task 5: Bench composition + op-amp non-idealities

**Files:**
- Create: `app/engine/opamp.js`, `app/engine/bench.js`
- Test: `tests/engine/bench.test.js`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  - `opamp.js`: `applyOpampLimits(v:Float64Array, i:Float64Array, dt:number, rails:{vp,vn}): {v:Float64Array, clipped, currentLimited, slewLimited}` (runs 3 passes over one period for slew, returns last).
  - `bench.js`: `defaultBench()` returning `{afg, psu, scope, dmm, circuit}` (scope from `defaultScope()` of Task 6 — **define `defaultScope` in `scope.js` now as a stub returning the shape below, Task 6 completes it**), `opampRails(bench): {vp, vn, powered:boolean, overvoltage:boolean}`, `computeNodeSignals(bench): {nodes: Record<nodeId, Signal>, groups: Record<nodeId, group>, flags: {clipped, currentLimited, slewLimited, unpowered, overvoltage, adcRange:'ok'|'below'|'above'|null}}`. Node ids include `afg1, afg2, vout, a, n, gnd, psu1p, psu1n, psu2p, psu2n`.
  - Scope state shape (fixed here, used everywhere):
    ```js
    { ch: [ { on, tip:nodeId|null, coupling:'DC'|'AC'|'GND', vdiv /*displayed V/div*/, pos /*div*/,
              probeMenu:1|10, probeSwitch:1|10, invert:false, bwl:false }, {…} ],
      tdiv, hpos /*s*/, trig:{ src:0|1, edge:'rise'|'fall', level /*displayed V*/, mode:'auto'|'normal' },
      run:true, menu:null|'ch1'|'ch2'|'cursor'|'measure'|'trigger',
      cursor:{ mode:'off'|'H'|'V', src:0|1, sel:'1'|'2'|'both', h1:1, h2:-1 /*div*/, x1:3, x2:7 /*div*/ },
      measure:{ slots:[ {ch:0, kind:'Vpp'} ] } }
    ```

- [ ] **Step 1: `defaultScope` stub in `app/engine/scope.js`**
```js
export const defaultScope = () => ({
  ch: [0, 1].map(i => ({ on: i === 0, tip: null, coupling: 'DC', vdiv: 1, pos: 0, probeMenu: 1, probeSwitch: 1, invert: false, bwl: false })),
  tdiv: 0.5e-3, hpos: 0, trig: { src: 0, edge: 'rise', level: 0, mode: 'auto' }, run: true, menu: null,
  cursor: { mode: 'off', src: 0, sel: '1', h1: 1, h2: -1, x1: 3, x2: 7 }, measure: { slots: [] },
});
```

- [ ] **Step 2: Failing tests** — `tests/engine/bench.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { defaultBench, computeNodeSignals, opampRails } from '../../app/engine/bench.js';
import { afgSetParam, afgAlign } from '../../app/engine/afg.js';
import { evalAt } from '../../app/engine/signal.js';
import { cutoff, transferAt } from '../../app/engine/truth.js';
import { abs } from '../../app/engine/complex.js';
const close = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
function withInput(b, { amp = 1.6, off = 1, f = 1000 } = {}) {
  let a = afgSetParam(b.afg, 0, 'on', true); a = afgSetParam(a, 0, 'ampVpp', amp); a = afgSetParam(a, 0, 'offset', off);
  a = afgSetParam(a, 0, 'freq', f); b.afg = afgAlign(a); return b;
}
const powered = b => { b.psu = { ...b.psu, out: true, mode: 'series', ch: [{ v: 9, ilim: 0.5 }, { v: 9, ilim: 0.5 }], tie: { ch1: 'none', ch2: 'none', com: true } };
  b.circuit.rails = { pos: 'psu1p', neg: 'psu2n' }; return b; };

test('bare AFG into scope: afg1 node carries the EMF', () => {
  const b = withInput(defaultBench(), { amp: 4, off: 1.5 });
  b.scope.ch[0].tip = 'afg1';
  const { nodes } = computeNodeSignals(b);
  close(evalAt(nodes.afg1, 0.25e-3), 3.5, 0.01);
});
test('act_div unpowered → vout 0 and flag', () => {
  const b = withInput(defaultBench()); b.circuit = { ...b.circuit, topo: 'act_div', parts: { R1: 10e3, R2: 15e3, C: 10e-9 } };
  const r = computeNodeSignals(b); assert.equal(r.flags.unpowered, true); close(evalAt(r.nodes.vout, 0), 0, 1e-9);
});
test('act_div powered: DC 0.6 V, no clip, adc ok', () => {
  const b = powered(withInput(defaultBench(), { f: 10 })); b.circuit = { ...b.circuit, topo: 'act_div', parts: { R1: 10e3, R2: 15e3, C: 10e-9 } };
  const r = computeNodeSignals(b);
  assert.equal(r.flags.clipped, false); assert.equal(r.flags.adcRange, 'ok');
  close(r.nodes.vout[0].dc, 0.6, 0.01);
});
test('single 5 V supply clips a 1+0.8sin follower at 3.5 V? no — at top only if exceeding', () => {
  const b = withInput(defaultBench(), { amp: 8, off: 2, f: 10 });
  b.psu = { ...b.psu, out: true, ch: [{ v: 5, ilim: 0.5 }, { v: 0, ilim: 0.5 }], tie: { ch1: 'neg', ch2: 'none', com: false } };
  b.circuit = { ...b.circuit, topo: 'act_noninv', parts: { R: 1e3, C: 1e-9, Rf: 0, Rg: null }, rails: { pos: 'psu1p', neg: 'gnd' } };
  const r = computeNodeSignals(b);
  assert.equal(r.flags.clipped, true);
  const t = 0.025; close(evalAt(r.nodes.vout, t), 3.5, 0.15); // top rail 5 − 1.5
});
test('inverting stage gives negative output → adcRange below', () => {
  const b = powered(withInput(defaultBench(), { f: 10 })); b.circuit = { ...b.circuit, topo: 'act_inv', parts: { R1: 10e3, Rf: 6.8e3, Cf: 10e-9 } };
  assert.equal(computeNodeSignals(b).flags.adcRange, 'below');
});
test('inductor load on active output can hit current limit', () => {
  const b = powered(withInput(defaultBench(), { amp: 1.6, off: 2, f: 10 }));
  b.circuit = { ...b.circuit, topo: 'act_div', parts: { R1: 1e3, R2: 1e6, C: 1e-9 }, load: { on: true, L: 1e-3, rs: 5 } };
  assert.equal(computeNodeSignals(b).flags.currentLimited, true);
});
test('cutoff() on RC matches formula', () => {
  const b = defaultBench(); b.circuit = { ...b.circuit, topo: 'rc', parts: { ...b.circuit.parts, R: 10e3, C: 10e-9 } };
  const r = cutoff(b); close(r.fc, 1 / (2 * Math.PI * 10e3 * 10e-9), 30); close(r.G0, 1, 0.01);
  close(r.wc, 2 * Math.PI * r.fc, 1e-6); close(abs(transferAt(b, 10)), 1, 0.01);
});
test('rails', () => { const b = powered(defaultBench()); const r = opampRails(b); assert.equal(r.vp, 9); assert.equal(r.vn, -9); assert.equal(r.powered, true); });
```
Run → FAIL.

- [ ] **Step 3: Implement `app/engine/opamp.js`**
```js
import { LM324 } from './circuit.js';
export function applyOpampLimits(vIn, iIn, dt, { vp, vn }) {
  const hi = vp - LM324.headHigh, lo = vn + LM324.headLow, n = vIn.length;
  let clipped = false, currentLimited = false, slewLimited = false;
  const v = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let x = vIn[k], i = iIn[k];
    const lim = i >= 0 ? LM324.ilimSrc : LM324.ilimSink;
    if (Math.abs(i) > lim) { x *= lim / Math.abs(i); currentLimited = true; }
    if (x > hi) { x = hi; clipped = true; } else if (x < lo) { x = lo; clipped = true; }
    v[k] = x;
  }
  if (n > 1) {
    const step = LM324.sr * dt; let y = v[n - 1];
    const out = new Float64Array(n);
    for (let pass = 0; pass < 3; pass++) for (let k = 0; k < n; k++) {
      const d = v[k] - y;
      if (Math.abs(d) > step) { y += Math.sign(d) * step; if (pass === 2) slewLimited = true; } else y = v[k];
      out[k] = y;
    }
    return { v: out, clipped, currentLimited, slewLimited };
  }
  return { v, clipped, currentLimited, slewLimited };
}
```

- [ ] **Step 4: Implement `app/engine/bench.js`**
```js
import { defaultAfg, afgEmf } from './afg.js';
import { defaultPsu, psuTerminals } from './psu.js';
import { defaultScope } from './scope.js';
import { buildNetlist, solveAC, netNodes, CIRCUIT_NODES, LM324 } from './circuit.js';
import { applyH, dcSignal, sample, fromPeriodSamples, sum } from './signal.js';
import { applyOpampLimits } from './opamp.js';
import { C } from './complex.js';
export const defaultBench = () => ({
  afg: defaultAfg(), psu: defaultPsu(), scope: defaultScope(),
  dmm: { mode: 'DCV', pos: 'psu1p', neg: 'gnd' },
  circuit: { topo: 'none', parts: { R: 10e3, C: 10e-9, R1: 10e3, R2: 15e3, Rf: 10e3, Rg: null, Cf: 10e-9 }, load: { on: false, L: 10e-3, rs: 25 }, rails: { pos: 'psu1p', neg: 'gnd' } },
});
export function opampRails(bench) {
  const t = psuTerminals(bench.psu);
  const val = id => (id === 'gnd' ? 0 : t.group[id] === 'gnd' ? t.v[id] : null);
  const vp = val(bench.circuit.rails.pos), vn = val(bench.circuit.rails.neg);
  const ok = bench.psu.out && vp !== null && vn !== null;
  const span = ok ? vp - vn : 0;
  return { vp, vn, powered: ok && span >= 3 && span <= LM324.vmaxTotal, overvoltage: ok && span > LM324.vmaxTotal };
}
export function computeNodeSignals(bench) {
  const afgOn = bench.afg.ch.map(c => c.on);
  const loads = bench.scope.ch.filter(c => c.on && c.tip).map(c => ({ node: c.tip, probeSwitch: c.probeSwitch }));
  const net = buildNetlist(bench.circuit, loads, afgOn);
  const present = netNodes(net);
  const nodes = {}; for (const n of CIRCUIT_NODES) nodes[n] = [];
  const cache = new Map();
  const solveAt = (src, f) => { const k = src + '|' + f; if (!cache.has(k)) cache.set(k, solveAC(net, f, src)); return cache.get(k); };
  let ioutSig = [];
  const isActive = bench.circuit.topo.startsWith('act');
  [['afg1', 0], ['afg2', 1]].forEach(([src, i]) => {
    const emf = afgEmf(bench.afg.ch[i]); if (!emf) return;
    for (const n of CIRCUIT_NODES) if (present.has(n)) nodes[n] = sum(nodes[n], applyH(emf, f => solveAt(src, f).v.get(n) ?? C(0)));
    if (isActive) ioutSig = sum(ioutSig, applyH(emf, f => solveAt(src, f).i.get('U1') ?? C(0)));
  });
  const flags = { clipped: false, currentLimited: false, slewLimited: false, unpowered: false, overvoltage: false, adcRange: null };
  if (isActive) {
    const rails = opampRails(bench);
    flags.overvoltage = rails.overvoltage;
    if (!rails.powered) { flags.unpowered = true; nodes.vout = []; }
    else {
      const f0 = nodes.vout.find(c => c.f0 > 0)?.f0 ?? 0, N = f0 ? 512 : 1, dt = f0 ? 1 / f0 / N : 0;
      const v = sample(nodes.vout, 0, dt, N), i = sample(ioutSig, 0, dt, N);
      const r = applyOpampLimits(v, i, dt, rails);
      Object.assign(flags, { clipped: r.clipped, currentLimited: r.currentLimited, slewLimited: r.slewLimited });
      nodes.vout = fromPeriodSamples(r.v, f0, 64);
      let mn = Infinity, mx = -Infinity; for (const x of r.v) { mn = Math.min(mn, x); mx = Math.max(mx, x); }
      flags.adcRange = mn < -0.05 ? 'below' : mx > 3.3 ? 'above' : 'ok';
    }
  }
  const t = psuTerminals(bench.psu), groups = { gnd: 'gnd' };
  for (const n of CIRCUIT_NODES) groups[n] = 'gnd';
  for (const [id, v] of Object.entries(t.v)) { nodes[id] = dcSignal(v); groups[id] = t.group[id]; }
  nodes.gnd = [];
  return { nodes, groups, flags };
}
```

- [ ] **Step 5: Run** `npm test` → all PASS including the `cutoff()` test. If the "current limit" test fails, check the sign convention of `i` in `solveAC` (delivered current = −branch unknown).
- [ ] **Step 6: Commit** `git add -A && git commit -m "Engine: bench composition and LM324 limits"`

---

### Task 6: Scope acquisition, measurements, cursors, autoset

**Files:**
- Modify: `app/engine/scope.js` (keep `defaultScope`)
- Test: `tests/engine/scope.test.js`

**Interfaces:**
- Consumes: `computeNodeSignals` output `{nodes, groups}`, signal helpers.
- Produces (all pure):
  - `DIV_X=10`, `DIV_Y=8`, `VDIV_STEPS` (×1 menu: `[2e-3,5e-3,1e-2,2e-2,5e-2,0.1,0.2,0.5,1,2,5,10]`), `TDIV_STEPS` (1-2-5 from `5e-9` to `50`), `stepIndex(steps, value)`, `vdivSteps(probeMenu)`.
  - `channelSignal(chState, nodes, groups, tNow=0): Signal` (displayed volts: × probeMenu/probeSwitch, invert, AC = 10 Hz high-pass, GND = empty, floating node vs ground = 50 Hz 20 mV hum).
  - `findTrigger(sig, level, edge): number|null`.
  - `acquire(scope, nodes, groups, {npts=1000, rnd=Math.random, tNow=0}): {triggered, tStart, dt, traces:[{v:Float64Array, clipTop, clipBot}|null, …]|null}`.
  - `measure(trace, dt, kind): {value, valid, clipped}` kinds `Vpp Vmax Vmin Vavg Vrms Freq Period`.
  - `cursorReadout(scope): null | {mode:'H', v1, v2, dv} | {mode:'V', t1, t2, dt, invdt}`.
  - `autoset(scope, nodes, groups): scope`.

- [ ] **Step 1: Failing tests** — `tests/engine/scope.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { defaultBench, computeNodeSignals } from '../../app/engine/bench.js';
import { afgSetParam, afgAlign } from '../../app/engine/afg.js';
import { acquire, measure, cursorReadout, autoset, findTrigger, channelSignal, TDIV_STEPS, VDIV_STEPS } from '../../app/engine/scope.js';
const close = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
const noNoise = (() => { let s = 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
function bench(amp = 4, off = 1.5, f = 1000) {
  const b = defaultBench();
  let a = afgSetParam(b.afg, 0, 'on', true); a = afgSetParam(a, 0, 'ampVpp', amp); a = afgSetParam(a, 0, 'offset', off); a = afgSetParam(a, 0, 'freq', f);
  b.afg = afgAlign(a); b.scope.ch[0] = { ...b.scope.ch[0], tip: 'afg1', vdiv: 2 }; b.scope.tdiv = 0.5e-3;
  b.scope.trig.level = 1.5; return b;
}
const run = b => { const { nodes, groups } = computeNodeSignals(b); return acquire(b.scope, nodes, groups, { rnd: noNoise }); };

test('DC coupling shows Vmax 3.5, Vmin -0.5, Vpp 4, f 1 kHz', () => {
  const b = bench(), a = run(b), tr = a.traces[0];
  assert.equal(a.triggered, true);
  close(measure(tr, a.dt, 'Vmax').value, 3.5, 0.12); close(measure(tr, a.dt, 'Vmin').value, -0.5, 0.12);
  close(measure(tr, a.dt, 'Vpp').value, 4, 0.2); close(measure(tr, a.dt, 'Freq').value, 1000, 20);
});
test('AC coupling removes the 1.5 V offset', () => {
  const b = bench(); b.scope.ch[0].coupling = 'AC'; b.scope.trig.level = 0;
  const a = run(b); close(measure(a.traces[0], a.dt, 'Vavg').value, 0, 0.1);
});
test('probe switch x10 with menu x1 reads 1/10', () => {
  const b = bench(); b.scope.ch[0] = { ...b.scope.ch[0], probeSwitch: 10, coupling: 'AC', vdiv: 0.2 }; b.scope.trig.level = 0;
  const a = run(b); close(measure(a.traces[0], a.dt, 'Vpp').value, 0.4, 0.03); assert.equal(a.traces[0].clipTop, false);
});
test('probe x10 + menu x10 restores scale; at 0.2 V/div it clips', () => {
  const b = bench(); b.scope.ch[0] = { ...b.scope.ch[0], probeSwitch: 10, probeMenu: 10, coupling: 'AC', vdiv: 0.2 }; b.scope.trig.level = 0;
  const a = run(b); assert.equal(a.traces[0].clipTop, true); assert.equal(measure(a.traces[0], a.dt, 'Vpp').valid, false);
});
test('normal trigger with level outside the signal → not triggered', () => {
  const b = bench(); b.scope.trig = { ...b.scope.trig, level: 9, mode: 'normal' };
  assert.equal(run(b).triggered, false);
});
test('trigger point sits at screen centre', () => {
  const b = bench(); const { nodes, groups } = computeNodeSignals(b);
  const sig = channelSignal(b.scope.ch[0], nodes, groups);
  const t0 = findTrigger(sig, 1.5, 'rise'); assert.ok(t0 !== null);
  const a = acquire(b.scope, nodes, groups, { rnd: noNoise }); close(a.tStart, t0 - 5 * b.scope.tdiv, 1e-9);
});
test('cursor readouts', () => {
  const b = bench(); b.scope.cursor = { ...b.scope.cursor, mode: 'H', h1: 1.75, h2: -0.25 };
  const r = cursorReadout(b.scope); close(r.v1, 3.5, 1e-9); close(r.dv, -4, 1e-9);
  b.scope.cursor = { ...b.scope.cursor, mode: 'V', x1: 5, x2: 7 }; const q = cursorReadout(b.scope);
  close(q.dt, 1e-3, 1e-12); close(q.invdt, 1000, 1e-6);
});
test('autoset fits the signal and picks a sane timebase', () => {
  const b = bench(); b.scope.ch[0].vdiv = 0.01; b.scope.tdiv = 1;
  const { nodes, groups } = computeNodeSignals(b); const s = autoset(b.scope, nodes, groups);
  assert.ok(VDIV_STEPS.includes(s.ch[0].vdiv)); assert.ok(3.5 / s.ch[0].vdiv <= 4);
  assert.ok(TDIV_STEPS.includes(s.tdiv)); assert.ok(10 * s.tdiv >= 2e-3 && 10 * s.tdiv <= 1e-2);
});
```
Run → FAIL.

- [ ] **Step 2: Implement** (append to `app/engine/scope.js`, keep `defaultScope`)
```js
import { C, div } from './complex.js';
import { applyH, scale, sample, dcSignal, waveComponent } from './signal.js';
export const DIV_X = 10, DIV_Y = 8, CODES_PER_DIV = 25;
export const VDIV_STEPS = [2e-3, 5e-3, 1e-2, 2e-2, 5e-2, 0.1, 0.2, 0.5, 1, 2, 5, 10];
export const TDIV_STEPS = (() => { const o = []; for (let e = -9; e <= 1; e++) for (const m of [1, 2, 5]) { const v = +(m * 10 ** e).toPrecision(3); if (v >= 5e-9 && v <= 50) o.push(v); } return o; })();
export const vdivSteps = probeMenu => VDIV_STEPS.map(v => +(v * probeMenu).toPrecision(3));
export const stepIndex = (steps, value) => steps.reduce((bi, s, i) => (Math.abs(Math.log(s / value)) < Math.abs(Math.log(steps[bi] / value)) ? i : bi), 0);
const gauss = rnd => { const u = Math.max(rnd(), 1e-12), w = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w); };
export function channelSignal(ch, nodes, groups) {
  if (!ch.tip || ch.coupling === 'GND') return [];
  let s = (groups?.[ch.tip] ?? 'gnd') !== 'gnd'
    ? [waveComponent({ wave: 'sine', freq: 50, ampVpp: 0.04, offset: 0, phaseDeg: 0 })] // floating terminal: mains hum
    : (nodes[ch.tip] ?? []);
  s = scale(s, (ch.probeMenu / ch.probeSwitch) * (ch.invert ? -1 : 1));
  if (ch.coupling === 'AC') s = applyH(s, f => (f === 0 ? C(0) : div(C(0, f), C(10, f))));
  return s;
}
export function findTrigger(sig, level, edge) {
  const f0 = sig.find(c => c.f0 > 0)?.f0; if (!f0) return null;
  const T = 1 / f0, N = 2048, v = sample(sig, 0, T / N, N + 1);
  for (let i = 1; i <= N; i++) {
    const a = v[i - 1], b = v[i];
    if (edge === 'rise' ? a < level && b >= level : a > level && b <= level) return (i - 1 + (level - a) / (b - a)) * T / N;
  }
  return null;
}
export function acquire(scope, nodes, groups, { npts = 1000, rnd = Math.random, tNow = 0 } = {}) {
  const sigs = scope.ch.map(c => (c.on ? channelSignal(c, nodes, groups) : null));
  const trigSig = sigs[scope.trig.src] ?? [];
  let tTrig = findTrigger(trigSig, scope.trig.level, scope.trig.edge);
  const triggered = tTrig !== null;
  if (!triggered) {
    if (scope.trig.mode === 'normal') return { triggered: false, tStart: 0, dt: 0, traces: null };
    const f0 = sigs.flat().find(c => c && c.f0 > 0)?.f0;
    tTrig = f0 ? rnd() / f0 : 0; // free-running: waveform walks across the screen
  }
  const tStart = tTrig + scope.hpos - (DIV_X / 2) * scope.tdiv, dt = (DIV_X * scope.tdiv) / (npts - 1);
  const traces = scope.ch.map((c, i) => {
    if (!sigs[i]) return null;
    const raw = sample(sigs[i], tStart, dt, npts), v = new Float64Array(npts);
    const sigma = 0.01 * c.vdiv + 0.4e-3 * c.probeMenu;
    let clipTop = false, clipBot = false;
    for (let k = 0; k < npts; k++) {
      let code = Math.round(((raw[k] + sigma * gauss(rnd)) / c.vdiv + c.pos) * CODES_PER_DIV);
      code = Math.max(-128, Math.min(127, code));
      const d = code / CODES_PER_DIV;
      if (d > DIV_Y / 2) clipTop = true; if (d < -DIV_Y / 2) clipBot = true;
      v[k] = (d - c.pos) * c.vdiv;
    }
    return { v, clipTop, clipBot };
  });
  return { triggered, tStart, dt, traces };
}
export function measure(trace, dt, kind) {
  const v = trace.v, n = v.length; let mx = -Infinity, mn = Infinity, s = 0, s2 = 0;
  for (const x of v) { mx = Math.max(mx, x); mn = Math.min(mn, x); s += x; s2 += x * x; }
  const clipped = trace.clipTop || trace.clipBot, mean = s / n;
  const base = { Vmax: mx, Vmin: mn, Vpp: mx - mn, Vavg: mean, Vrms: Math.sqrt(s2 / n) };
  if (kind in base) return { value: base[kind], valid: !clipped, clipped };
  const hyst = 0.1 * (mx - mn), ups = []; let armed = false;
  for (let k = 1; k < n; k++) {
    if (v[k] < mean - hyst) armed = true;
    if (armed && v[k - 1] < mean && v[k] >= mean) { ups.push(k - 1 + (mean - v[k - 1]) / (v[k] - v[k - 1])); armed = false; }
  }
  if (ups.length < 2 || mx - mn < 1e-9) return { value: NaN, valid: false, clipped };
  const T = ((ups.at(-1) - ups[0]) / (ups.length - 1)) * dt;
  return { value: kind === 'Period' ? T : 1 / T, valid: true, clipped };
}
export function cursorReadout(scope) {
  const c = scope.cursor;
  if (c.mode === 'H') { const ch = scope.ch[c.src], v1 = (c.h1 - ch.pos) * ch.vdiv, v2 = (c.h2 - ch.pos) * ch.vdiv; return { mode: 'H', v1, v2, dv: v2 - v1 }; }
  if (c.mode === 'V') { const t1 = (c.x1 - DIV_X / 2) * scope.tdiv + scope.hpos, t2 = (c.x2 - DIV_X / 2) * scope.tdiv + scope.hpos, dt = t2 - t1; return { mode: 'V', t1, t2, dt, invdt: dt ? 1 / Math.abs(dt) : Infinity }; }
  return null;
}
export function autoset(scope, nodes, groups) {
  const s = structuredClone(scope); let f0first = null, trigSrc = null, trigLevel = 0;
  s.ch.forEach((c, i) => {
    if (!c.on || !c.tip) return;
    const sig = channelSignal(c, nodes, groups), f0 = sig.find(x => x.f0 > 0)?.f0;
    const v = f0 ? sample(sig, 0, 1 / f0 / 256, 256) : [sig.reduce((a, x) => a + x.dc, 0)];
    const mx = Math.max(...v), mn = Math.min(...v), peak = Math.max(Math.abs(mx), Math.abs(mn), 1e-3);
    const steps = vdivSteps(c.probeMenu);
    c.vdiv = steps.find(st => peak / st <= 3.5) ?? steps.at(-1); c.pos = 0;
    if (f0 && f0first === null) { f0first = f0; trigSrc = i; trigLevel = (mx + mn) / 2; }
  });
  if (f0first) { s.tdiv = TDIV_STEPS.find(t => 10 * t >= 2.5 / f0first) ?? TDIV_STEPS.at(-1); s.hpos = 0; s.trig = { ...s.trig, src: trigSrc, level: trigLevel, edge: 'rise', mode: 'auto' }; }
  return s;
}
```
Note: `tNow` is reserved for UI frame time; acquisition randomness already comes from `rnd`.

- [ ] **Step 3: Run** `npm test` → all PASS. If `autoset` timebase assertion fails, check `TDIV_STEPS` contains `0.5e-3`/`1e-3` exactly (`toPrecision` normalisation).
- [ ] **Step 4: Commit** `git add -A && git commit -m "Engine: scope acquisition, measurements, cursors, autoset"`

---

### Task 7: LTspice cross-check fixtures

**Files:**
- Create: `tools/ltspice/gen_fixtures.py`, `tests/fixtures/ltspice.json`, `tests/engine/ltspice.test.js`

**Interfaces:**
- Consumes: `transferAt` (Task 4), `defaultBench` (Task 5).
- Fixture shape: `{ "cases": [ { "name", "circuit": <circuit state>, "points": [ {"f": Hz, "mag": V/V, "phaseDeg": deg} ] } ] }` where mag/phase = V(vout)/V(afg1).

- [ ] **Step 1: Write `tools/ltspice/gen_fixtures.py`** (run with `~/miniconda3/python.exe -I`). For each case write a netlist to `tools/ltspice/work/<name>.cir`, run `"C:/Program Files/ADI/LTspice/LTspice.exe" -b <file>`, parse the `.meas` results from `<name>.log` (LTspice 26 logs are plain ASCII `name: ...=value`), emit JSON. Cases (AFG = `V1 s 0 AC 1` + `Rs s afg1 50`; no scope loading):
  1. `rc_10k_10n`: `R afg1 vout 10k`, `C vout 0 10n`.
  2. `rc_10k_10n_L10m`: as 1 plus `L1 vout x 10m` and `RL x 0 25`.
  3. `div_10k_15k_10n_lm324`: `R1 afg1 a 10k`, `R2 a 0 15k`, `C a 0 10n`, `XU1 a vout vcc vee vout LM324` with `Vcc vcc 0 9`, `Vee vee 0 -9`, `.include "C:/Users/default.LAPTOP-TTHN82ES/elektronika/P6 - Unit 3/ltspice/lib/LM324.lib"` (subckt pin order `IN+ IN- VCC VEE OUT`).
  4. `div_..._L10m`: case 3 plus the 10 mH/25 Ω load on `vout`.
  5. `inv_10k_6k8_10n_lm324`: `R1 afg1 n 10k`, `Rf n vout 6.8k`, `Cf n vout 10n`, `XU1 0 n vcc vee vout LM324`.

  Frequencies: 10, 100, 300, 1k, 2k, 3k, 5k, 10k, 30k, 100k Hz. Use `.ac list <freqs>` and for each f two `.meas AC m_<i> FIND mag(V(vout)/V(afg1)) AT=<f>` and `.meas AC p_<i> FIND ph(V(vout)/V(afg1)) AT=<f>`. LTspice prints complex results as `(mag dB,phase°)` text for some expressions: parse with regex `\(([-\d.e+]+)dB,([-\d.e+]+)°\)` when present, else plain number. Convert dB to linear.
- [ ] **Step 2: Run it**: `~/miniconda3/python.exe -I tools/ltspice/gen_fixtures.py` → writes `tests/fixtures/ltspice.json` with 5 cases × 10 points. Open the file and sanity-check case 1 at 1 kHz ≈ 0.85 V/V.
- [ ] **Step 3: Test** `tests/engine/ltspice.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultBench } from '../../app/engine/bench.js';
import { transferAt } from '../../app/engine/truth.js';
import { abs, arg } from '../../app/engine/complex.js';
const fx = JSON.parse(readFileSync(new URL('../fixtures/ltspice.json', import.meta.url)));
for (const c of fx.cases) test(`engine matches LTspice: ${c.name}`, () => {
  const b = defaultBench(); b.circuit = { ...b.circuit, ...c.circuit }; b.scope.ch.forEach(ch => (ch.tip = null));
  for (const p of c.points) {
    const H = transferAt(b, p.f), db = 20 * Math.log10(abs(H) / p.mag);
    const tolDb = c.name.includes('lm324') ? 1.0 : 0.3;
    assert.ok(Math.abs(db) <= tolDb, `${c.name} @${p.f} Hz: ${abs(H)} vs ${p.mag}`);
    let dph = (arg(H) * 180 / Math.PI - p.phaseDeg) % 360; if (dph > 180) dph -= 360; if (dph < -180) dph += 360;
    if (p.mag > 0.05) assert.ok(Math.abs(dph) <= (c.name.includes('lm324') ? 8 : 2), `${c.name} @${p.f} Hz phase ${dph}`);
  }
});
```
`circuit` objects in the fixture must use the engine's state shape, e.g. `{"topo":"act_div","parts":{"R1":10000,"R2":15000,"C":1e-8},"load":{"on":true,"L":0.01,"rs":25}}`.
- [ ] **Step 4: Run** `npm test`. If an LM324 case misses tolerance at ≥30 kHz, the engine's GBW/Ro is off: adjust `LM324.gbw`/`ro` in `circuit.js` toward the TI model (do not loosen tolerances below 10 kHz). Re-run until PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "LTspice cross-check fixtures for the circuit engine"`

---

### Task 8: App shell, store, knob, scope panel, launcher, selftest harness

**Files:**
- Create: `app/index.html`, `app/style.css`, `app/store.js`, `app/main.js`, `app/ui/knob.js`, `app/ui/scopePanel.js`, `app/selftest.html`, `app/selftest.js`, `launch.cmd`, `tools/selftest.sh`

**Interfaces:**
- Consumes: engine (Tasks 2–6), `labels.js` (Task 1).
- Produces:
  - `store.js`: `createStore(initial) → {get(), set(fn: state=>state), subscribe(fn): unsubscribe}`. App state `{bench, log: [], sheet: null, ui: {}}`. `set` must replace objects immutably (panels compare references).
  - `main.js` exports `app = {store, derived()}` where `derived()` memoizes `computeNodeSignals(state.bench)` on the `bench` reference, and mounts panels: `mountScope(el, app)`, `mountAfg(el, app)`, `mountPsu(el, app)`, `mountDmm(el, app)`, `mountLab(el, app)`, `mountExam(el, app)`. Missing panels (later tasks) are mounted only if their module exists — import them all statically once created; until then use placeholder divs.
  - `knob.js`: `makeKnob({label, get(): number, steps?: number[], step?: number, min?, max?, format(v): string, onChange(v)}) → HTMLElement` with `data-knob` attribute set by caller; `.knob-dec`/`.knob-inc` buttons; mouse wheel on the element; drag vertically to turn.
  - Selftest API: `app/selftest.js` exports `steps: Array<{name, run: async (app, $) => void}>`; failures throw. `selftest.html` imports main + steps, runs sequentially, writes `SELFTEST PASS n/n` or `SELFTEST FAIL: <name>: <msg>` into `document.title` and `#selftest-out`.
  - Scope DOM contract: canvas `#scope-canvas`; keys `[data-scope-key="ch1|ch2|measure|cursor|trigger|autoset|runstop"]`; five softkeys `[data-softkey="1".."5"]` whose text = current menu option labels (from `SCOPE` labels); knobs `[data-knob="vdiv1|vdiv2|pos1|pos2|tdiv|hpos|trigLevel|variable"]`; probe body switches `[data-probe-switch="1|2"]`; readouts `#scope-status` (per-channel "CH1 2.00V DC ×1", timebase, trigger), `#cursor-readout`, `#measure-readout`.

- [ ] **Step 1: Write the selftest harness first** — `app/selftest.js`:
```js
const sleep = ms => new Promise(r => setTimeout(r, ms));
const click = el => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
export const steps = [
  { name: 'scope canvas renders', run: async (app, $) => { await sleep(300); if (!$('#scope-canvas')) throw new Error('no canvas'); } },
  { name: 'CH1 menu shows Coupling softkey', run: async (app, $) => {
    click($('[data-scope-key="ch1"]')); await sleep(50);
    const txt = [...document.querySelectorAll('[data-softkey]')].map(e => e.textContent).join('|');
    if (!/Coupling/.test(txt)) throw new Error('softkeys: ' + txt);
  } },
  { name: 'coupling softkey cycles DC→AC', run: async (app, $) => {
    const sk = [...document.querySelectorAll('[data-softkey]')].find(e => /Coupling/.test(e.textContent));
    click(sk); await sleep(50);
    if (app.store.get().bench.scope.ch[0].coupling !== 'AC') throw new Error('coupling=' + app.store.get().bench.scope.ch[0].coupling);
  } },
  { name: 'vdiv1 knob steps 1-2-5', run: async (app, $) => {
    const before = app.store.get().bench.scope.ch[0].vdiv;
    click($('[data-knob="vdiv1"] .knob-inc')); await sleep(30);
    const after = app.store.get().bench.scope.ch[0].vdiv; if (!(after > before)) throw new Error(`${before}→${after}`);
  } },
  { name: 'cursor readout appears in H mode', run: async (app, $) => {
    click($('[data-scope-key="cursor"]')); await sleep(30);
    const sk = [...document.querySelectorAll('[data-softkey]')].find(e => /Horizontal/.test(e.textContent)); click(sk); await sleep(50);
    if (!/ΔV|dV/.test($('#cursor-readout').textContent)) throw new Error('readout: ' + $('#cursor-readout').textContent);
  } },
];
```
`app/selftest.html`:
```html
<!doctype html><html><head><meta charset="utf-8"><title>SELFTEST RUNNING</title><link rel="stylesheet" href="style.css"></head>
<body><div id="app-root"></div><pre id="selftest-out"></pre>
<script type="module">
  import { boot } from './main.js'; import { steps } from './selftest.js';
  const app = boot(document.getElementById('app-root')); const $ = s => document.querySelector(s);
  let n = 0;
  try { for (const s of steps) { await s.run(app, $); n++; } document.title = `SELFTEST PASS ${n}/${steps.length}`; }
  catch (e) { document.title = `SELFTEST FAIL: ${steps[n].name}: ${e.message}`; }
  $('#selftest-out').textContent = document.title;
</script></body></html>
```
`tools/selftest.sh`:
```bash
#!/usr/bin/env bash
# Serve app/ on 8766 and run selftest.html in headless Edge; exit 1 unless PASS.
set -u
cd "$(dirname "$0")/.."
PY="$USERPROFILE/miniconda3/python.exe"
"$PY" -m http.server 8766 --bind 127.0.0.1 -d app >/dev/null 2>&1 & SRV=$!
sleep 1
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
OUT=$("$EDGE" --headless=new --disable-gpu --virtual-time-budget=20000 --dump-dom http://127.0.0.1:8766/selftest.html 2>/dev/null | grep -o 'SELFTEST [A-Z]*[^<]*' | head -1)
kill $SRV 2>/dev/null
echo "$OUT"; [[ "$OUT" == SELFTEST\ PASS* ]]
```
Run `bash tools/selftest.sh` → FAIL (no main.js).

- [ ] **Step 2: `store.js`, `knob.js`, `main.js`, `index.html`, `style.css`**

`app/store.js`:
```js
export function createStore(initial) {
  let state = initial; const subs = new Set();
  return { get: () => state, set(fn) { const next = fn(state); if (next !== state) { state = next; subs.forEach(s => s(state)); } }, subscribe(fn) { subs.add(fn); return () => subs.delete(fn); } };
}
```
`app/ui/knob.js`:
```js
export function makeKnob({ label, get, steps, step = 1, min = -Infinity, max = Infinity, format = v => String(v), onChange }) {
  const el = document.createElement('div'); el.className = 'knob';
  el.innerHTML = `<div class="knob-label"></div><button class="knob-dec" title="turn left">◀</button><div class="knob-face"></div><button class="knob-inc" title="turn right">▶</button><div class="knob-value"></div>`;
  el.querySelector('.knob-label').textContent = label;
  const turn = dir => {
    const v = get(); let nv;
    if (steps) { const i = steps.reduce((bi, s, k) => (Math.abs(s - v) < Math.abs(steps[bi] - v) ? k : bi), 0); nv = steps[Math.max(0, Math.min(steps.length - 1, i + dir))]; }
    else nv = Math.max(min, Math.min(max, +(v + dir * step).toFixed(6)));
    if (nv !== v) onChange(nv);
  };
  el.querySelector('.knob-dec').addEventListener('click', () => turn(-1));
  el.querySelector('.knob-inc').addEventListener('click', () => turn(1));
  el.addEventListener('wheel', e => { e.preventDefault(); turn(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  let y0 = null; const face = el.querySelector('.knob-face');
  face.addEventListener('pointerdown', e => { y0 = e.clientY; face.setPointerCapture(e.pointerId); });
  face.addEventListener('pointermove', e => { if (y0 === null) return; const d = Math.trunc((y0 - e.clientY) / 12); if (d) { turn(Math.sign(d)); y0 = e.clientY; } });
  face.addEventListener('pointerup', () => (y0 = null));
  el.refresh = () => { el.querySelector('.knob-value').textContent = format(get()); };
  el.refresh(); return el;
}
```
`app/main.js`:
```js
import { createStore } from './store.js';
import { defaultBench, computeNodeSignals } from './engine/bench.js';
import { mountScope } from './ui/scopePanel.js';
export function boot(root) {
  root.innerHTML = `<div class="layout">
    <section class="bench"><div id="scope-host"></div>
      <div class="row"><div id="afg-host"></div><div id="psu-host"></div><div id="dmm-host"></div></div></section>
    <aside class="side"><nav class="tabs"><button data-tab="lab">Filter lab</button><button data-tab="exam">Exam / Practice</button></nav>
      <div id="lab-host" data-pane="lab"></div><div id="exam-host" data-pane="exam" hidden></div></aside></div>`;
  const store = createStore({ bench: defaultBench(), log: [], sheet: null, ui: { tab: 'lab' } });
  let memoBench = null, memo = null;
  const app = { store, derived() { const b = store.get().bench; if (b !== memoBench) { memoBench = b; memo = computeNodeSignals(b); } return memo; } };
  const setBench = fn => store.set(s => ({ ...s, bench: fn(s.bench) }));
  app.setBench = setBench;
  root.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    root.querySelectorAll('[data-pane]').forEach(p => (p.hidden = p.dataset.pane !== b.dataset.tab));
  }));
  mountScope(root.querySelector('#scope-host'), app);
  // Tasks 9–12 add: mountAfg, mountPsu, mountDmm, mountLab, mountExam
  window.__app = app; return app;
}
```
`app/index.html`:
```html
<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Responsi Bench</title>
<link rel="stylesheet" href="style.css"></head><body><div id="app-root"></div>
<script type="module">import { boot } from './main.js'; boot(document.getElementById('app-root'));</script></body></html>
```
`app/style.css`: dark bench theme; `.layout` grid `1fr 420px`; `.bench .row` flex; instrument panels as rounded boxes styled like their real colour (scope: dark grey body, blue CH1 key, yellow… use CH1 = yellow trace, CH2 = cyan like GW/TEXIO); `.knob` inline-grid with circular `.knob-face`; `[data-softkey]` stacked vertically to the right of the canvas; readable at 1600×900.

- [ ] **Step 3: `app/ui/scopePanel.js`** — `export function mountScope(host, app)`. Requirements:
  - Body: left canvas `#scope-canvas` 800×640 (10×8 div grid, 80 px/div, centre cross with minor ticks); right column of 5 `[data-softkey]` buttons; below/right the keys (`data-scope-key`), knobs: per channel `vdiv1/2` (steps `vdivSteps(probeMenu)`), `pos1/2` (step 0.04 div, ±4), `tdiv` (`TDIV_STEPS`), `hpos` (step = tdiv/25), `trigLevel` (step = vdiv of trigger source / 25), `variable` (moves cursors: 0.04 div per click; which cursor depends on `cursor.sel`). Probe-body toggles `[data-probe-switch]` (×1/×10) drawn as a little probe icon per channel, plus a tip-node select (`<select data-tip="1|2">` with options: — , afg1 "AFG CH1 out", afg2 "AFG CH2 out", vout, a, n, psu1p, psu1n, psu2p, psu2n). Changing the probe menu option rescales `vdiv` ×10 or ÷10 (scope behaviour).
  - Menus (softkey labels from `SCOPE`): `ch1`/`ch2` key: first press opens that channel's menu and turns the channel on; pressing again while its menu is open turns the channel off. Softkeys cycle `coupling`, `invert`, `bwl`, `probeMenu`. `cursor`: softkeys `Source` (CH1/CH2), `Horizontal`, `Vertical`, `Select` (Cursor 1/Cursor 2/Both), `Off`. `measure`: softkeys add slot `[CH1|CH2] × [Vpp,Vmax,Vmin,Vavg,Vrms,Freq,Period]` (one softkey cycles channel, one cycles kind, one "Add", one "Clear"); max 5 slots. `trigger`: `Source`, `Slope`, `Mode`. `autoset` applies `autoset()`; `runstop` toggles `run` (frozen frame stays).
  - Render loop: `requestAnimationFrame`, max 30 fps; if `run`, `acquire(scope, nodes, groups)`; if not triggered in normal mode keep last frame and show "Trig?" status; draw CH1 yellow `#f5d000`, CH2 cyan `#21c7e0`; draw channel ground markers at `pos`; draw trigger level arrow; draw cursors (dashed) when active; clipped samples are drawn at the screen edge.
  - `#scope-status`: e.g. `CH1 2.00V DC ×1   CH2 off   M 500µs   Trig CH1 ↑ 1.50V Auto`. `#cursor-readout`: H mode `H1 3.50V  H2 −0.50V  ΔV 4.00V`; V mode `T1 …  T2 …  Δt 1.000ms  1/Δt 1.000kHz`. `#measure-readout`: one line per slot, value formatted with SI prefix, `?` suffix when `!valid`.
  - Export a helper `fmtSI(v, unit, digits=3)` from `scopePanel.js` (used by other panels).
- [ ] **Step 4: `launch.cmd`**
```bat
@echo off
cd /d "%~dp0"
set PY=%USERPROFILE%\miniconda3\python.exe
powershell -NoProfile -Command "if (-not (Test-NetConnection 127.0.0.1 -Port 8765 -InformationLevel Quiet -WarningAction SilentlyContinue)) { Start-Process -WindowStyle Hidden -FilePath '%PY%' -ArgumentList '-m','http.server','8765','--bind','127.0.0.1','-d','app' }"
timeout /t 1 >nul
start "" http://127.0.0.1:8765/
```
- [ ] **Step 5: Run** `bash tools/selftest.sh` → `SELFTEST PASS 5/5`. Also take a screenshot for review: `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --window-size=1600,950 --virtual-time-budget=3000 --screenshot=docs/shots/task8.png http://127.0.0.1:8766/` (start the server first as in selftest.sh) and look at it with the Read tool; the grid, softkeys and knobs must be legible.
- [ ] **Step 6: Commit** `git add -A && git commit -m "UI: app shell, store, knob, DCS-1102B scope panel, launcher, selftest"`

---

### Task 9: AFG panel (UTG932E)

**Files:**
- Create: `app/ui/afgPanel.js`
- Modify: `app/main.js` (mount), `app/selftest.js` (append steps), `app/style.css`

**Interfaces:**
- Consumes: `afgSetParam`, `afgAlign`, `afgLimits`, `vppToVrms`, `vrmsToVpp` (Task 3); `AFG` labels; `fmtSI`.
- Produces: `mountAfg(host, app)`; DOM contract: `#afg-display`; keys `[data-afg-key="ch1|ch2|menu|utility"]`; output toggles `[data-afg-out="1|2"]`; 6 softkeys `[data-afg-softkey="1".."6"]`; keypad `[data-afg-num="0".."9|.|-|bksp"]`; knob `[data-knob="afg"]`. Also `app.afgEnter(ch, key, text, unit)` — performs the same key sequence a user would (select channel → select parameter softkey → type digits → press unit softkey) and is used by selftests and nowhere else.

- [ ] **Step 1: Append failing selftest steps** to `app/selftest.js`:
```js
  { name: 'AFG: set CH1 1.5 + 2 sin(2000πt)', run: async (app, $) => {
    app.afgEnter(0, 'freq', '1', 'kHz'); app.afgEnter(0, 'amp', '4', 'Vpp'); app.afgEnter(0, 'offset', '1.5', 'V');
    click($('[data-afg-out="1"]')); await sleep(50);
    const c = app.store.get().bench.afg.ch[0];
    if (!(c.on && c.freq === 1000 && c.ampVpp === 4 && c.offset === 1.5)) throw new Error(JSON.stringify(c));
  } },
  { name: 'AFG: Vrms entry converts', run: async (app, $) => {
    app.afgEnter(0, 'amp', '1.414', 'Vrms'); await sleep(20);
    const c = app.store.get().bench.afg.ch[0]; if (Math.abs(c.ampVpp - 4) > 0.01) throw new Error('ampVpp ' + c.ampVpp);
    app.afgEnter(0, 'amp', '4', 'Vpp');
  } },
  { name: 'AFG: display shows offset', run: async (app, $) => { if (!/1\.5/.test($('#afg-display').textContent)) throw new Error($('#afg-display').textContent); } },
  { name: 'AFG: limit warning', run: async (app, $) => {
    app.afgEnter(0, 'amp', '30', 'Vpp'); await sleep(20);
    if (!/max/i.test($('#afg-display').textContent)) throw new Error('no limit warning'); app.afgEnter(0, 'amp', '4', 'Vpp');
  } },
```
Run `bash tools/selftest.sh` → FAIL at first AFG step.

- [ ] **Step 2: Implement `app/ui/afgPanel.js`** following `docs/instruments.md` §2 for key behaviour and labels. Required behaviour:
  - Display (`#afg-display`) shows both channels: wave, Freq, Ampl (in the channel's `ampUnit`), Offset, Phase, Load, output ON/OFF; the selected parameter of the selected channel is highlighted; while typing, shows the entry buffer.
  - CH key selects channel (per manual; if the manual says the CH key also toggles output, keep output on the separate `[data-afg-out]` buttons and note this in a code comment).
  - `menu` → softkeys = waveforms (from `AFG.waves`); choosing one calls `afgSetParam(..,'wave',..)`. After a waveform is chosen, softkeys = parameters (`AFG.params`). Choosing a parameter, typing digits, then pressing a unit softkey (`AFG.units[param]`) commits: convert to SI (`kHz`×1e3, `mVpp`×1e-3, `Vrms` via `vrmsToVpp`); amplitude stored as Vpp, `ampUnit` updated.
  - Knob `afg` increments the selected parameter at a cursor digit (simple: ±1 % for freq/amp, ±0.01 V offset, ±1° phase).
  - `utility` softkeys: `Load` (toggle High-Z/50Ω for selected channel), `Phase Align` (calls `afgAlign`), labels from `AFG.load`/`AFG.align`.
  - Out-of-limit values (`afgLimits`) are still stored but the display shows the warning text (contains "max") in red and the output is clamped (store the clamped ampVpp/offset at the limit, like the real unit refuses beyond-limit values).
  - Freq/wave changes go through `afgSetParam` so the phase skew randomization applies.
  - Implement `app.afgEnter` inside `mountAfg`.
- [ ] **Step 3: Mount** in `main.js` (`import { mountAfg } from './ui/afgPanel.js'; mountAfg(root.querySelector('#afg-host'), app);`).
- [ ] **Step 4: Run** `bash tools/selftest.sh` → PASS (all steps). Screenshot as in Task 8 to `docs/shots/task9.png`, check legibility.
- [ ] **Step 5: Commit** `git add -A && git commit -m "UI: UTG932E AFG panel"`

---

### Task 10: PSU, DMM and filter-lab panels (+ measurement log)

**Files:**
- Create: `app/ui/psuPanel.js`, `app/ui/dmmPanel.js`, `app/ui/labPanel.js`, `app/exam/recordPoint.js`
- Modify: `app/main.js`, `app/selftest.js`, `app/style.css`
- Test: `tests/exam/recordPoint.test.js`

**Interfaces:**
- Consumes: `psuTerminals`, `dmmRead`, `kit.json`, `acquire`, `measure`, `computeNodeSignals`.
- Produces:
  - `recordPoint(bench, derived, rnd=Math.random): {ok:true, point:{f, vinpp, voutpp, gain, topo, loadOn, partsKey, t}} | {ok:false, reason}` — requires CH1 on with tip `afg1`, CH2 on with tip `vout`, AFG CH1 on; acquires and uses `measure(...,'Vpp')` on both traces; both must be `valid` and span ≥ 1 div (`vpp/vdiv ≥ 1`), else `ok:false` with a reason ("CH2 clipped — increase V/div", "CH2 trace under 1 div — decrease V/div"). `partsKey = JSON.stringify({topo, parts, load})`.
  - Log entries live in `state.log` (array, newest last).
  - DOM: PSU `#psu-v1 #psu-v2 #psu-i1 #psu-i2` (number inputs), `#psu-mode` (indep/series), `#psu-out` (button), `#psu-tie1 #psu-tie2` (select none/neg→GND/pos→GND), `#psu-com` (checkbox, series mode), `#psu-display` (V and A per channel; "CC" when a load would exceed ilim is out of scope — show V only). DMM `#dmm-mode #dmm-pos #dmm-neg #dmm-display`. Lab `#lab-topo` (none/rc/act_noninv/act_inv/act_div), `[data-part="R|C|R1|R2|Rf|Rg|Cf"]` selects filled from kit (Rg includes "∞ (follower)"), `#lab-load` checkbox + `#lab-L` select, `#rail-pos #rail-neg` selects (psu1p, psu1n, psu2p, psu2n, gnd), `#lab-svg` schematic, `#lab-flags` (shows CLIPPING / CURRENT LIMIT / UNPOWERED / ADC RANGE warnings from `derived().flags`), `#record-point` button, `#log-table` (f, Vin pp, Vout pp, gain, gain dB; delete-row buttons; "clear log").

- [ ] **Step 1: Failing unit test** `tests/exam/recordPoint.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { defaultBench, computeNodeSignals } from '../../app/engine/bench.js';
import { afgSetParam, afgAlign } from '../../app/engine/afg.js';
import { recordPoint } from '../../app/exam/recordPoint.js';
function setup() {
  const b = defaultBench(); let a = afgSetParam(b.afg, 0, 'on', true); a = afgSetParam(a, 0, 'ampVpp', 1.6); a = afgSetParam(a, 0, 'offset', 1);
  a = afgSetParam(a, 0, 'freq', 1591.5); b.afg = afgAlign(a);
  b.circuit = { ...b.circuit, topo: 'rc', parts: { R: 10e3, C: 10e-9 } };
  b.scope.ch[0] = { ...b.scope.ch[0], on: true, tip: 'afg1', coupling: 'AC', vdiv: 0.5, probeSwitch: 10, probeMenu: 10 };
  b.scope.ch[1] = { ...b.scope.ch[1], on: true, tip: 'vout', coupling: 'AC', vdiv: 0.5, probeSwitch: 10, probeMenu: 10 };
  b.scope.tdiv = 0.2e-3; b.scope.trig.level = 0; return b;
}
test('records gain ≈ 0.707 at fc', () => {
  const b = setup(), r = recordPoint(b, computeNodeSignals(b));
  assert.equal(r.ok, true); assert.ok(Math.abs(r.point.gain - 0.707) < 0.04, String(r.point.gain));
});
test('refuses when CH2 is not on vout', () => {
  const b = setup(); b.scope.ch[1].tip = 'a'; const r = recordPoint(b, computeNodeSignals(b));
  assert.equal(r.ok, false); assert.match(r.reason, /CH2/);
});
test('refuses clipped trace', () => {
  const b = setup(); b.scope.ch[1].vdiv = 0.02; const r = recordPoint(b, computeNodeSignals(b));
  assert.equal(r.ok, false); assert.match(r.reason, /clip/i);
});
```
Run → FAIL.

- [ ] **Step 2: Implement `app/exam/recordPoint.js`**
```js
import { acquire, measure } from '../engine/scope.js';
export function recordPoint(bench, derived, rnd = Math.random) {
  const [c1, c2] = bench.scope.ch;
  if (!bench.afg.ch[0].on) return { ok: false, reason: 'AFG CH1 output is off' };
  if (!c1.on || c1.tip !== 'afg1') return { ok: false, reason: 'Put CH1 probe on Vin (AFG CH1 out) and turn CH1 on' };
  if (!c2.on || c2.tip !== 'vout') return { ok: false, reason: 'Put CH2 probe on Vout and turn CH2 on' };
  const a = acquire(bench.scope, derived.nodes, derived.groups, { rnd });
  if (!a.traces) return { ok: false, reason: 'Scope not triggered' };
  const m1 = measure(a.traces[0], a.dt, 'Vpp'), m2 = measure(a.traces[1], a.dt, 'Vpp');
  for (const [m, c, n] of [[m1, c1, 'CH1'], [m2, c2, 'CH2']]) {
    if (m.clipped) return { ok: false, reason: `${n} clipped — increase V/div` };
    if (m.value / c.vdiv < 1) return { ok: false, reason: `${n} trace under 1 div — decrease V/div` };
  }
  const { topo, parts, load } = bench.circuit;
  return { ok: true, point: { f: bench.afg.ch[0].freq, vinpp: m1.value, voutpp: m2.value, gain: m2.value / m1.value, topo, loadOn: !!load?.on, partsKey: JSON.stringify({ topo, parts, load }), t: Date.now() } };
}
```
Run `npm test` → PASS.

- [ ] **Step 3: Selftest steps** (append):
```js
  { name: 'PSU: +2 V on CH1 with neg tied, DMM reads it', run: async (app, $) => {
    const set = (sel, v) => { const e = $(sel); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('#psu-v1', '2'); set('#psu-tie1', 'neg'); click($('#psu-out')); set('#dmm-pos', 'psu1p'); set('#dmm-neg', 'gnd'); await sleep(100);
    const v = parseFloat($('#dmm-display').textContent); if (Math.abs(v - 2) > 0.02) throw new Error('dmm ' + $('#dmm-display').textContent);
  } },
  { name: 'Lab: build RC and record a point', run: async (app, $) => {
    const set = (sel, v) => { const e = $(sel); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('#lab-topo', 'rc'); set('[data-part="R"]', '10000'); set('[data-part="C"]', '1e-8');
    app.setBench(b => ({ ...b, scope: { ...b.scope, tdiv: 0.2e-3, trig: { ...b.scope.trig, level: 0 },
      ch: [{ ...b.scope.ch[0], on: true, tip: 'afg1', coupling: 'AC', vdiv: 0.5 }, { ...b.scope.ch[1], on: true, tip: 'vout', coupling: 'AC', vdiv: 0.5 }] } }));
    app.afgEnter(0, 'amp', '1.6', 'Vpp'); app.afgEnter(0, 'offset', '1', 'V'); app.afgEnter(0, 'freq', '1', 'kHz');
    if (!app.store.get().bench.afg.ch[0].on) click($('[data-afg-out="1"]'));
    await sleep(100); click($('#record-point')); await sleep(100);
    if (app.store.get().log.length !== 1) throw new Error('log ' + app.store.get().log.length + ' ' + $('#lab-flags').textContent);
    if ($('#log-table').querySelectorAll('tbody tr').length !== 1) throw new Error('table');
  } },
  { name: 'Lab: inverting stage warns about ADC range', run: async (app, $) => {
    const set = (sel, v) => { const e = $(sel); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('#psu-mode', 'series'); set('#psu-v1', '9'); set('#psu-v2', '9'); $('#psu-com').checked = true; $('#psu-com').dispatchEvent(new Event('change', { bubbles: true }));
    set('#lab-topo', 'act_inv'); set('#rail-pos', 'psu1p'); set('#rail-neg', 'psu2n'); await sleep(100);
    if (!/ADC/.test($('#lab-flags').textContent)) throw new Error('flags: ' + $('#lab-flags').textContent);
    set('#lab-topo', 'rc');
  } },
```
- [ ] **Step 4: Implement the three panels.** PSU and DMM are simple forms bound to `bench.psu` / `bench.dmm` (`change` events → `app.setBench`). DMM display refreshes ~4×/s with `dmmRead(dmm, derived.nodes, derived.groups)`; floating → shows a jittering near-zero value (that is the lesson). Lab panel: topology select shows only the relevant part selects; values formatted `10 kΩ`, `10 nF`; schematic in `#lab-svg` = simple hand-drawn SVG per topology with node labels `Vin(afg1)`, `a`, `n`, `Vout`, rails; inductor drawn when `load.on`. **Never display computed ωc/K** (Global Constraints). `#record-point` → `recordPoint` → push to `state.log` or show reason in `#lab-flags`. Log table also shows, once ≥2 points exist, an interpolated "0.707 crossing between f₁ and f₂" hint *based on recorded points only*.
- [ ] **Step 5: Mount** all three in `main.js`; run `bash tools/selftest.sh` → PASS; `npm test` → PASS; screenshot `docs/shots/task10.png`.
- [ ] **Step 6: Commit** `git add -A && git commit -m "UI: PSU, DMM, filter lab with measurement log"`

---

### Task 11: Exam generator + checkers

**Files:**
- Create: `app/exam/rng.js`, `app/exam/generator.js`, `app/exam/checkers.js`
- Test: `tests/exam/generator.test.js`, `tests/exam/checkers.test.js`

**Interfaces:**
- Consumes: engine, `cutoff`, `transferAt`, `recordPoint` log entries, `cursorReadout`, `acquire`, `measure`.
- Produces:
  - `rng.js`: `mulberry32(seed) → () => number in [0,1)`, `pick(rnd, arr)`.
  - `generator.js`: `makeSheet({seed, mode:'exam'|'practice'}) → Sheet`:
    ```js
    { seed, mode, startedAt: null, durationMin: 120,
      params: { A: { off, amp, f, vdiv2, vdiv3a, vdiv3b, ph4Deg, fn4: 'sin'|'cos' }, A5: { va, vb }, BC: { dc, ac } },
      items: [ { id:'A1', part:'A', points:10, text, subs:[ { id:'a', label, answers?:[{key,label,unit}] , selfCheck?:true } ] }, … ],
      memo: {} }
    ```
    Items/points (last year's): A1 10 (a–e), A2 10 (a,b,c), A3 5 (a,b), A4 15 (a,b), A5 5 (a,b); B1 10 (a,b), B2 10 (a,b), B3 5 (a–d); C1 25 (a–f), C2 10 (a,b), C3 10 (a–d), C4 5 (a: gain, b: phase); D1 10, E1 10, F1 10 (hardware, `selfCheck:true`). Sub points = item points / number of subs.
    Random ranges: `off ∈ {0.5,1,1.5,2}`, `amp ∈ {1,1.5,2,2.5,3}` (sheet shows `v = off + amp·sin(2πf t)` written with ω as e.g. `2000πt`), `f ∈ {500,1000,2000,5000}`, `vdiv2` = smallest of {0.5,1,2} with `(off+amp)/vdiv2 ≤ 3.5`, `vdiv3a` = smallest of {0.5,1,2} with `amp/vdiv3a ≤ 3.5`, `vdiv3b` = smallest of {0.05,0.1,0.2,0.5} with `(amp/10)/vdiv3b ≤ 3.5`, `ph4Deg ∈ {30,45,60,90}`, `fn4 ∈ {sin,cos}`, `va ∈ {-1,-2,-3,-5}`, `vb ∈ {1,2,3,5}`, `BC = pick({dc:1,ac:0.8},{dc:1.2,ac:0.6},{dc:1.5,ac:1})`. Same seed → identical sheet.
    Text strings in Indonesian mirroring the bank-soal wording (e.g. A2: `Tampilkan sinyal v1(t) pada osiloskop Channel 1! Dengan skala tinggi setiap kotak adalah ${vdiv2} V! Menggunakan DC Coupling!`).
  - `checkers.js`: `checkSub(sheet, itemId, subId, ctx) → {pass:boolean, reasons:string[], notes:string[]}` where `ctx = {bench, derived, answers: Record<string, number>, log: LogEntry[]}`. Side effect allowed only on `sheet.memo` (e.g. storing B1's circuit and K/ωc). Answer keys used: `A2.vmax A2.vmin A2.vpp A2.T A4.phase A5.va A5.vb B1.wc B1.K B2.wc B2.K B3.dK B3.dW C1.wc C1.K C2.wc C2.K C3.dK C3.dW C4.gain C4.phase`.
    Rules (tolerances in brackets):
    - A1 a wave=sine & CH1 on; b freq [0.5 %]; c ampVpp = 2·amp [1 %], **fail if `load==='50'`** with reason "Load = 50Ω: a High-Z scope sees 2× the amplitude"; d offset [0.02 V] (same load rule); e phase 0 [1°].
    - A2 a: CH1 on, tip afg1, coupling DC, vdiv = vdiv2 exactly, probeMenu = probeSwitch, not clipped (acquire), AFG matches A1. b: cursor mode H on CH1, `{h1,h2}` volts within `max(0.25·vdiv, 3 %)` of true max & min (true = off±amp), answers vmax/vmin/vpp [3 %]. c: cursor mode V, |Δt| = 1/f [3 %], answer T [3 %] (also accept answer given in ms if it equals T·1000 → reason "unit: write seconds or include ms" but pass).
    - A3 a: AC, probeSwitch 1, probeMenu 1, vdiv = vdiv3a, not clipped, displayed mean ≈ 0 [0.1·vdiv]. b: AC, probeSwitch 10, probeMenu 1, vdiv = vdiv3b, not clipped (the 10× attenuation must be visible on screen).
    - A4 a: CH2 AFG on with amp/off/f as sheet, phase setting ≡ ph4 + (fn4==='cos' ? 90 : 0) mod 360 [1°] (reason when off by 90: "cos needs +90° on a sine-only AFG"), `afg.aligned === true` (reason "run Phase Align after changing frequency"), both scope channels on afg1/afg2 and not clipped, cursor V on one channel spans one period [3 %] ("360°"). b: cursor V Δt between the two channels' matching peaks → phase = |Δt|·f·360 within [5°] of the expected phase difference, answer A4.phase [5°].
    - A5 a: answers va/vb within [2 %] of params AND `dmm.mode==='DCV'` AND some PSU terminal grounded-referenced at va and some at vb (from `psuTerminals`). b: CH1 tip on the va terminal, CH2 on the vb terminal, both DC coupled, not clipped, traces mean within [3 %].
    - B1: topo `rc`, load off, AFG CH1 sine with dc/ac from `BC` (ampVpp = 2·ac, offset = dc) [1 %]; log has ≥3 entries with this circuit's `partsKey` including at least one with gain ≥ 0.707·G0 and one with gain < 0.707·G0 (truth G0 from `cutoff`); a: answer `B1.wc` within [10 %] of truth `wc` — if within 10 % of `fc` instead → fail "this is f in Hz; sheet asks ω in rad/s (×2π)"; b: `B1.K` within [10 %] of `G0·wc` → pass; within [5 %] of `G0` → pass with note "Sheet's K in K/(s+ωc) equals G0·ωc = …; ask the asisten which they want". On pass store `memo.B1 = {parts, G0, wc, K}`.
    - B2: same with `load.on`; truth from `cutoff` on the loaded bench; additionally answers must agree with the user's *own log* [15 %] (first crossing of 0.707·max(logged gain) above the logged peak, log-interpolated). Store `memo.B2`.
    - B3 a/c: `|K2−K1|/K1·100` and `|ωc2−ωc1|/ωc1·100` computed from the user's own B1/B2 answers [0.5 percentage points]; b/d `selfCheck` (always pass after the user ticks; notes = model answer from `notes.js`).
    - C1 a: topo starts `act`, ratio `G0_active / memo.B1.G0 ∈ [0.4, 1)` using `cutoff` truth (fail reasons name the ratio); b selfCheck listing resistors used (notes show them); c: `derived.flags.clipped === false && !currentLimited` at the sheet input; d: powered (`opampRails`), and no `overvoltage`; e/f like B1 with answers `C1.wc`, `C1.K` and log entries for this circuit. Also note (not fail) when `flags.adcRange !== 'ok'`: "ADC (Part D) only reads 0–3.3 V".
    - C2 like B2 for the active circuit; C3 like B3 using C1/C2 answers.
    - C4: log contains a point with f within [5 %] of `10·memo.C1.wc/(2π)`; answer `C4.gain` within [10 %] of `|transferAt|/G0`… **use absolute `|H|`** (ratio vo/vi) [10 %]; `C4.phase` within [8°] of `arg(H)` in degrees (equivalent mod 360; if the user gives +|φ| for a lag → fail "output lags: phase is negative").
    - D1/E1/F1: `selfCheck` only.
- [ ] **Step 1: Failing tests** — `tests/exam/generator.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { makeSheet } from '../../app/exam/generator.js';
test('same seed → same sheet; different seed → different params', () => {
  assert.deepEqual(makeSheet({ seed: 7, mode: 'exam' }).params, makeSheet({ seed: 7, mode: 'exam' }).params);
  const ps = new Set([1, 2, 3, 4, 5, 6].map(s => JSON.stringify(makeSheet({ seed: s, mode: 'exam' }).params)));
  assert.ok(ps.size > 1);
});
test('points match last year: A45 B25 C50 D/E/F30', () => {
  const s = makeSheet({ seed: 1, mode: 'exam' });
  const byPart = p => s.items.filter(i => i.part === p).reduce((a, i) => a + i.points, 0);
  assert.equal(byPart('A'), 45); assert.equal(byPart('B'), 25); assert.equal(byPart('C'), 50);
  assert.equal(byPart('D') + byPart('E') + byPart('F'), 30);
});
test('vdiv choices keep the trace on screen', () => {
  for (let seed = 1; seed < 50; seed++) {
    const { A } = makeSheet({ seed, mode: 'exam' }).params;
    assert.ok((A.off + A.amp) / A.vdiv2 <= 3.5); assert.ok(A.amp / 10 / A.vdiv3b <= 3.5);
  }
});
test('sheet text is Indonesian and contains the signal', () => {
  const s = makeSheet({ seed: 3, mode: 'exam' }); const a1 = s.items.find(i => i.id === 'A1');
  assert.match(a1.text, /Bangkitkan gelombang/); assert.match(a1.text, new RegExp(String(s.params.A.off)));
});
```
`tests/exam/checkers.test.js` — build benches with helpers and assert pass/fail + reason text. Required cases (write each as its own `test`):
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { makeSheet } from '../../app/exam/generator.js';
import { checkSub } from '../../app/exam/checkers.js';
import { defaultBench, computeNodeSignals } from '../../app/engine/bench.js';
import { afgSetParam, afgAlign } from '../../app/engine/afg.js';
import { cutoff } from '../../app/engine/truth.js';
import { recordPoint } from '../../app/exam/recordPoint.js';
const sheet = () => makeSheet({ seed: 11, mode: 'exam' });
const ctxOf = (bench, answers = {}, log = []) => ({ bench, derived: computeNodeSignals(bench), answers, log });
function afg1(b, { amp, off, f, load = 'highz' }) {
  let a = afgSetParam(b.afg, 0, 'on', true); a = afgSetParam(a, 0, 'ampVpp', 2 * amp); a = afgSetParam(a, 0, 'offset', off);
  a = afgSetParam(a, 0, 'freq', f); a = afgSetParam(a, 0, 'load', load); b.afg = afgAlign(a); return b;
}
test('A1 passes with correct AFG', () => {
  const s = sheet(), { A } = s.params, b = afg1(defaultBench(), A);
  for (const sub of 'abcde') assert.equal(checkSub(s, 'A1', sub, ctxOf(b)).pass, true, sub);
});
test('A1c fails on 50Ω load with the doubling reason', () => {
  const s = sheet(), b = afg1(defaultBench(), { ...s.params.A, load: '50' });
  const r = checkSub(s, 'A1', 'c', ctxOf(b)); assert.equal(r.pass, false); assert.match(r.reasons.join(' '), /2×|double/i);
});
test('A2a fails on AC coupling', () => {
  const s = sheet(), b = afg1(defaultBench(), s.params.A);
  b.scope.ch[0] = { ...b.scope.ch[0], on: true, tip: 'afg1', coupling: 'AC', vdiv: s.params.A.vdiv2 };
  const r = checkSub(s, 'A2', 'a', ctxOf(b)); assert.equal(r.pass, false); assert.match(r.reasons.join(' '), /DC/);
});
test('A2b passes with cursors on max/min and right answers', () => {
  const s = sheet(), { A } = s.params, b = afg1(defaultBench(), A);
  b.scope.ch[0] = { ...b.scope.ch[0], on: true, tip: 'afg1', coupling: 'DC', vdiv: A.vdiv2 };
  b.scope.cursor = { ...b.scope.cursor, mode: 'H', src: 0, h1: (A.off + A.amp) / A.vdiv2, h2: (A.off - A.amp) / A.vdiv2 };
  const ans = { 'A2.vmax': A.off + A.amp, 'A2.vmin': A.off - A.amp, 'A2.vpp': 2 * A.amp };
  assert.equal(checkSub(s, 'A2', 'b', ctxOf(b, ans)).pass, true);
});
test('A4a: cos needs +90° on a sine AFG', () => {
  const s = makeSheet({ seed: 11, mode: 'exam' }); s.params.A.fn4 = 'cos'; s.params.A.ph4Deg = 45;
  const b = afg1(defaultBench(), s.params.A);
  let a = afgSetParam(b.afg, 1, 'on', true); a = afgSetParam(a, 1, 'ampVpp', 2 * s.params.A.amp); a = afgSetParam(a, 1, 'offset', s.params.A.off);
  a = afgSetParam(a, 1, 'freq', s.params.A.f); a = afgSetParam(a, 1, 'phaseDeg', 45); b.afg = afgAlign(a);
  const r = checkSub(s, 'A4', 'a', ctxOf(b)); assert.equal(r.pass, false); assert.match(r.reasons.join(' '), /90/);
});
test('A4a: unaligned AFG fails with Phase Align reason', () => {
  const s = sheet(), b = afg1(defaultBench(), s.params.A);
  let a = afgSetParam(b.afg, 1, 'on', true); a = afgSetParam(a, 1, 'freq', s.params.A.f, () => 0.3); b.afg = a; // aligned=false
  assert.match(checkSub(s, 'A4', 'a', ctxOf(b)).reasons.join(' '), /Align/i);
});
test('B1: Hz instead of rad/s is caught; measured log required', () => {
  const s = sheet(), b = defaultBench(); afg1(b, { amp: s.params.BC.ac, off: s.params.BC.dc, f: 1000 });
  b.circuit = { ...b.circuit, topo: 'rc', parts: { ...b.circuit.parts, R: 10e3, C: 10e-9 } };
  const tr = cutoff(b);
  assert.match(checkSub(s, 'B1', 'a', ctxOf(b, { 'B1.wc': tr.wc }, [])).reasons.join(' '), /record|measure|log/i);
  // build a real log around fc
  b.scope.ch[0] = { ...b.scope.ch[0], on: true, tip: 'afg1', coupling: 'AC', vdiv: 0.5 };
  b.scope.ch[1] = { ...b.scope.ch[1], on: true, tip: 'vout', coupling: 'AC', vdiv: 0.5 };
  b.scope.trig.level = 0; const log = [];
  for (const f of [300, 1000, 1600, 3000, 6000]) {
    let a = afgSetParam(b.afg, 0, 'freq', f); b.afg = afgAlign(a); b.scope.tdiv = [0.5e-3, 0.2e-3, 0.1e-3, 50e-6, 20e-6][[300, 1000, 1600, 3000, 6000].indexOf(f)];
    if (f >= 3000) { b.scope.ch[1].vdiv = 0.2; } const r = recordPoint(b, computeNodeSignals(b), () => 0.5); assert.ok(r.ok, r.reason); log.push(r.point);
  }
  assert.equal(checkSub(s, 'B1', 'a', ctxOf(b, { 'B1.wc': tr.wc }, log)).pass, true);
  assert.match(checkSub(s, 'B1', 'a', ctxOf(b, { 'B1.wc': tr.fc }, log)).reasons.join(' '), /rad\/s/);
});
test('C1a: ratio outside [0.4,1) fails', () => {
  const s = sheet(); s.memo.B1 = { G0: 1, wc: 1e4, K: 1e4 };
  const b = defaultBench(); afg1(b, { amp: 0.8, off: 1, f: 100 });
  b.psu = { ...b.psu, out: true, mode: 'series', ch: [{ v: 9, ilim: 0.5 }, { v: 9, ilim: 0.5 }], tie: { ch1: 'none', ch2: 'none', com: true } };
  b.circuit = { ...b.circuit, topo: 'act_div', parts: { ...b.circuit.parts, R1: 10e3, R2: 2.2e3, C: 10e-9 }, rails: { pos: 'psu1p', neg: 'psu2n' } };
  const r = checkSub(s, 'C1', 'a', ctxOf(b)); assert.equal(r.pass, false); assert.match(r.reasons.join(' '), /0\.18|ratio/);
});
test('C1c: clipping fails', () => {
  const s = sheet(); s.memo.B1 = { G0: 1, wc: 1e4, K: 1e4 };
  const b = defaultBench(); afg1(b, { amp: 0.8, off: 1, f: 100 });
  b.psu = { ...b.psu, out: true, ch: [{ v: 3, ilim: 0.5 }, { v: 0, ilim: 0.5 }], tie: { ch1: 'neg', ch2: 'none', com: false } };
  b.circuit = { ...b.circuit, topo: 'act_div', parts: { ...b.circuit.parts, R1: 1e3, R2: 10e3, C: 10e-9 }, rails: { pos: 'psu1p', neg: 'gnd' } };
  assert.equal(checkSub(s, 'C1', 'c', ctxOf(b)).pass, false);
});
```
Run → FAIL.

- [ ] **Step 2: Implement `rng.js`**
```js
export function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];
```
- [ ] **Step 3: Implement `generator.js`** per the interface (texts mirror bank soal pp. 66–69; use `ω` notation like `${off} + ${amp}sin(${2*f}πt)`; B/C input `${dc} + ${ac}sin(ωt)`; D/E/F texts copied from the bank soal with PA7/PA10 and the R = 10 k, C = 100 nF/10 µF recommendation). Answer descriptors per sub (e.g. B1 a → `[{key:'B1.wc', label:'ωc1', unit:'rad/s'}]`).
- [ ] **Step 4: Implement `checkers.js`** per the rules. Structure: `const RULES = { A1: { a: ctx => …, b: … }, … }`; helpers `near(a, b, rel)`, `nearAbs(a,b,tol)`, `angDiff(a,b)` (wrapped to ±180), `onScreen(ctx, chIdx)` (uses `acquire` with a fixed `rnd` and checks `!clipTop && !clipBot`), `peakTimes(sig, f)` for A4b (time of max over one period from `sample`), `logFor(ctx)` (entries whose `partsKey` equals the current circuit's), `logCrossing(entries)` (sorted by f; first adjacent pair where gain falls through 0.707·max; log-interpolated f). `checkSub` = `RULES[item][sub](ctx, sheet)` returning `{pass, reasons, notes}`.
- [ ] **Step 5: Run** `npm test` → PASS.
- [ ] **Step 6: Commit** `git add -A && git commit -m "Exam: seeded sheet generator and per-item checkers"`

---

### Task 12: Exam/practice UI, notes, history

**Files:**
- Create: `app/exam/notes.js`, `app/exam/history.js`, `app/ui/examPanel.js`
- Modify: `app/main.js`, `app/selftest.js`, `app/style.css`
- Test: `tests/exam/history.test.js`

**Interfaces:**
- Consumes: `makeSheet`, `checkSub`, store.
- Produces:
  - `notes.js`: `NOTES: Record<itemId, {steps: string[], concept: string, model?: Record<subId,string>}>` for every item A1…F1. Content requirements (write real content, Indonesian/English mix is fine):
    - A1: steps on the UTG932E (Menu → Sine → Freq 1 kHz → Ampl **4 Vpp** for "2 sin" → Offset 1.5 V → Phase 0 → check Load = High-Z → output ON); concept: amplitude vs Vpp vs Vrms; High-Z vs 50 Ω doubling.
    - A2: CH1 menu → DC; V/div; Cursor → Horizontal on max/min; Vertical for period; concept: DC coupling shows offset; why cursors not Measure.
    - A3: AC coupling = series cap (~10 Hz HPF) removes DC; ×10 probe divides by 10 unless the channel's probe menu compensates; what the sheet's "attenuasi 10 kali" shows.
    - A4: sin vs cos (+90°); AFG Phase Align after frequency changes; Δt→φ = Δt·f·360°; check one period = 360° first.
    - A5: dual PSU independent channels float; tie CH1− to GND for +V, CH2+ to GND for −V (or series mode + COM); DMM DCV; scope DC coupling.
    - B1: choose R, C with fc in a measurable range (e.g. R 10 k, C 10 nF → fc ≈ 1.6 kHz); sweep and find 0.707·G0; ω = 2πf; K = G0·ωc for K/(s+ωc).
    - B2: inductor across output: low-frequency short (DC removed, ωL ≪ R) ⇒ band-pass-like, not first order; factors: inductor DCR, L value, source 50 Ω, scope loading, component tolerance.
    - B3 model answers for (b)/(d).
    - C1: need 0.4·va ≤ vb < va → divider + follower (`act_div`) or non-inverting with input divider; inverting gives negative output (bad for ADC); supply: LM324 output can't reach V+ (−1.5 V headroom), single 5 V supply limits output to ≈3.5 V; with input 1 ± 0.8 V a single +9 V or ±9 V works; check no clipping.
    - C2: active output impedance is low ⇒ loaded response ≈ unloaded until the op-amp current limit (~40 mA source / 20 mA sink) is hit at low frequency.
    - C3 model answers; C4: at ω = 10ωc a first-order LPF gives |H| ≈ G0/√101 ≈ 0.0995·G0 and phase ≈ −84.3° (inverting adds −180°).
    - D1/E1/F1: concept notes for ADC (12-bit, 0–3.3 V, code = V·4095/3.3, sampling, PA7 = ADC1_IN7), PWM (timer ARR/CCR, duty = CCR/ARR, PA10 = TIM1_CH3 AF1), DAC via RC (average of PWM = duty·3.3 V, ripple vs τ trade-off: 10 k/100 nF τ = 1 ms vs 10 k/10 µF τ = 100 ms).
  - `history.js`: `saveResult(storage, {seed, mode, startedAt, finishedAt, score, max, perItem})`, `loadResults(storage): Array` (newest first, max 50), storage key `responsi-history-v1`; `storage` is injected (`localStorage` in the app, a Map-backed shim in tests).
  - `examPanel.js` `mountExam(host, app)`; DOM: `#exam-mode` (exam/practice), `#exam-seed` (number, blank = random), `#exam-start`, `#exam-timer` (counts down from 120:00 in exam mode; turns red under 10 min; at 0 the sheet locks), items `[data-item="A1"]` with sub rows `[data-sub="A1.a"]`, answer inputs `[data-answer="<key>"]`, paraf buttons `[data-paraf="A1.a"]` (call `checkSub` on the **current** bench/log snapshot → render ✓/✗ + reasons in `.paraf-result`; a passed sub stays passed), `selfCheck` subs render a checkbox "I did/said this" and reveal `NOTES[item].model[sub]`; practice mode adds per-item `[data-guide="A1"]` button revealing `NOTES[item].steps` one at a time and the concept text; `#exam-finish` → score summary (per item points earned) + `saveResult`; `#exam-history` list.

- [ ] **Step 1: Failing tests** — `tests/exam/history.test.js`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { saveResult, loadResults } from '../../app/exam/history.js';
import { NOTES } from '../../app/exam/notes.js';
const shim = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
test('history keeps newest first, max 50', () => {
  const st = shim(); for (let i = 0; i < 55; i++) saveResult(st, { seed: i, mode: 'exam', score: i, max: 180 });
  const r = loadResults(st); assert.equal(r.length, 50); assert.equal(r[0].seed, 54);
});
test('every sheet item has notes with steps and concept', () => {
  for (const id of ['A1','A2','A3','A4','A5','B1','B2','B3','C1','C2','C3','C4','D1','E1','F1']) {
    assert.ok(NOTES[id]?.steps?.length > 0, id); assert.ok(NOTES[id].concept.length > 40, id);
  }
});
```
Selftest steps (append):
```js
  { name: 'Exam: start practice sheet seed 5 and paraf A1.a', run: async (app, $) => {
    $('#exam-mode').value = 'practice'; $('#exam-seed').value = '5'; click($('#exam-start')); await sleep(100);
    if (!$('[data-item="A1"]')) throw new Error('no A1');
    const A = app.store.get().sheet.params.A;
    app.afgEnter(0, 'freq', String(A.f), 'Hz'); app.afgEnter(0, 'amp', String(2 * A.amp), 'Vpp'); app.afgEnter(0, 'offset', String(A.off), 'V'); app.afgEnter(0, 'phase', '0', '°');
    if (!app.store.get().bench.afg.ch[0].on) click($('[data-afg-out="1"]'));
    click($('[data-paraf="A1.a"]')); await sleep(50);
    if (!/✓/.test($('[data-sub="A1.a"] .paraf-result').textContent)) throw new Error($('[data-sub="A1.a"] .paraf-result').textContent);
  } },
  { name: 'Exam: guide reveals a step', run: async (app, $) => {
    click($('[data-guide="A1"]')); await sleep(30); if (!/Sine|Menu/i.test($('[data-item="A1"]').textContent)) throw new Error('no guide text');
  } },
```
Run → FAIL.
- [ ] **Step 2: Implement** `notes.js`, `history.js`, `examPanel.js` per interface; mount in `main.js`; sheet lives in `state.sheet` (set via `store.set`), answers in `state.sheet.answers`, paraf results in `state.sheet.results[\`${item}.${sub}\`]`.
- [ ] **Step 3: Run** `npm test` and `bash tools/selftest.sh` → both PASS. Screenshot `docs/shots/task12.png`.
- [ ] **Step 4: Commit** `git add -A && git commit -m "Exam/practice UI with notes and history"`

---

### Task 13: End-to-end walkthrough, launcher shortcut, pin, docs

**Files:**
- Modify: `README.md`, `app/selftest.js`
- External: Desktop shortcut, `~/pinboard/pins.json`

- [ ] **Step 1: E2E selftest** — append a step that runs a complete A1–A3 practice flow through the UI only (AFG via `afgEnter`, scope via knob/softkey clicks, cursors via `[data-knob="variable"]` clicks) and parafs A1.a–e, A2.a–c, A3.a–b, asserting all ✓. Then switch topology to `rc`, record 5 points across fc by changing AFG freq + tdiv knob, enter `B1.wc`/`B1.K` from the log's crossing (computed in the test from `app.store.get().log`, not from `cutoff`) and assert B1.a/b ✓.
- [ ] **Step 2: Run** `bash tools/selftest.sh` → PASS; `npm test` → PASS.
- [ ] **Step 3: Shortcut + pin.** Create a Desktop shortcut "Responsi Bench" → `launch.cmd` (PowerShell `WScript.Shell` `CreateShortcut`, working dir = repo). Add to `~/pinboard/pins.json` (keep existing entries, valid JSON, 2-space indent):
```json
{ "kind": "folder", "name": "Responsi JunPro", "path": "C:\\Users\\default.LAPTOP-TTHN82ES\\responsi-junpro" }
```
and a link pin `{ "kind": "link", "name": "Responsi Bench (run launch.cmd first)", "url": "http://127.0.0.1:8765/" }`.
- [ ] **Step 4: Manual check.** Double-click `launch.cmd`; confirm a normal browser tab opens on `http://127.0.0.1:8765/` and the scope animates. Screenshot `docs/shots/final.png`.
- [ ] **Step 5: README** — sections: Run, Practise (exam vs practice), What the checker looks for, Known simplifications (op-amp limits applied post-linear; inductor = L + DCR; scope probe ground assumed at bench GND; AFG channels never drive the circuit except CH1), Tests.
- [ ] **Step 6: Commit** `git add -A && git commit -m "E2E selftest, launcher shortcut, pin, README"`

---

## Self-review notes

- Spec coverage: bench instruments (T1, T3, T6, T8–T10), engine realism (T2–T7), filter lab + record-point "measured not calculated" (T10, T11), exam/practice + paraf + timer + history + guide (T11–T12), launcher website mode + pin (T8, T13), testing incl. LTspice + checker traps + UI smoke (T7, T11, T8–T13). STM32 kit and markdown guide = separate plans (spec §5–6).
- Known approximations are documented in README (T13) rather than hidden.
