// Headless self-test (index.html?selftest). Drives the real panel controls (key clicks, knob
// wheel events, bench switches) through last year's sheet items A1-A4, then a series RLC at
// resonance and fH, and checks the scope status line, measurements, cursor readouts and the bench
// strip height. Prints SELFTEST PASS / SELFTEST FAIL into
// #selftest-out and document.title. Never touches the user's saved bench (main.js skips
// localStorage when ?selftest is in the URL).

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const norm = s => s.replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const near = (x, want, tol) => x !== null && x !== undefined && Math.abs(x - want) <= tol;

export async function run(T) {
  const { store, E } = T;
  const realRandom = Math.random;
  const log = [];
  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    log.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  };
  const el = sel => { const e = document.querySelector(sel); if (!e) throw new Error(`missing element ${sel}`); return e; };
  const key = name => el(`[data-key="${name}"]`).click();
  const soft = (panel, label) => {
    const btns = [...document.querySelectorAll(`#${panel} button.soft`)];
    const b = btns.find(x => { const t = x.querySelector('.t'); return t && norm(t.innerHTML) === label; });
    if (!b) throw new Error(`${panel}: soft key "${label}" not shown (shown: ${btns.map(x => norm(x.querySelector('.t')?.innerHTML ?? '')).filter(Boolean).join(' | ')})`);
    if (b.disabled) throw new Error(`${panel}: soft key "${label}" is disabled`);
    b.click();
  };
  const turn = (knob, n, coarse = false) => {
    const k = el(`[data-knob="${knob}"]`);
    for (let i = 0; i < Math.abs(n); i++) {
      k.dispatchEvent(new WheelEvent('wheel', { deltaY: n > 0 ? -100 : 100, shiftKey: coarse, bubbles: true, cancelable: true }));
    }
  };
  const typeNum = s => { for (const c of s) key(`afg.num.${c === '-' ? '+/-' : c}`); };
  const afgEnter = (param, num, unit) => { soft('afg', param); typeNum(num); soft('afg', unit); };
  const screen = () => {
    T.scope.drawNow();
    return {
      ch: el('#sc-st-ch').textContent.replace(/\s+/g, ' ').trim(),
      h: el('#sc-st-h').textContent,
      trig: el('#sc-st-trig').textContent.replace(/\s+/g, ' ').trim(),
      status: el('#sc-trigstat').textContent,
      freq: el('#sc-freq').textContent,
      cursor: el('#sc-cursor').textContent,
      meas: el('#sc-meas').textContent,
    };
  };
  const acqNow = () => { const b = store.get().bench; return E.acquire(b, { nodes: E.nodeSignals(b).nodes, rnd: mulberry32(7) }); };
  const meas = (kind, src = 0) => E.measureTrace(acqNow(), kind, src, 1 - src).value;
  const readout = () => E.cursorReadout(store.get().bench, acqNow());

  try {
    // fresh, seeded bench
    store.update(s => ({ ...s, bench: E.defaultBench(mulberry32(12345)) }));
    T.afg.reset();
    T.scope.reset();
    Math.random = mulberry32(99); // the panels draw hidden AFG phases from Math.random: make them repeatable

    // ---- Autoset with every output off: fails, and says why
    key('scope.autoset');
    let s = screen();
    check('Autoset with all outputs off says "no signal detected"', el('.sc-msg').textContent === 'Autoset failed: no signal detected',
      el('.sc-msg').textContent);

    // ---- A1: AFG CH1 = 1.5 + 2 sin(2000πt): Sine, 1 kHz, 4 Vpp, offset 1.5 V, phase 0°, output on, HighZ
    key('afg.wave'); soft('afg', 'Sine');
    afgEnter('Freq', '1', 'kHz');
    afgEnter('Amp', '4', 'Vpp');
    afgEnter('Offset', '1.5', 'V');
    afgEnter('Phase', '0', '°');
    key('afg.ch1');
    const c1 = store.get().bench.afg.ch[0];
    check('A1 AFG CH1 settings', c1.wave === 'sine' && c1.freq === 1000 && c1.amp === 4 && c1.offset === 1.5 && c1.phase === 0 && c1.on && c1.load === 'highz',
      JSON.stringify(c1));
    check('A1 AFG screen shows Freq 1.000,000,00 kHz', el('#afg .afg-params').textContent.includes('1.000,000,00 kHz'), el('#afg .afg-params').textContent);
    check('A1 CH1 key lit', el('[data-key="afg.ch1"]').classList.contains('lit'));

    // ---- A2: scope CH1 on the AFG node, DC, 2 V/div, steady; cursors on max/min and one period
    turn('scope.vdiv1', -4); // 100 mV → 2 V
    turn('scope.tdiv', -4); // 10 µs → 200 µs
    s = screen();
    check('A2 status line "1 == 2V"', s.ch === '1 == 2V', s.ch);
    check('A2 horizontal "200µs H 0.000s"', s.h === '200µs H 0.000s', s.h);
    check("A2 trigger status Trig'd", s.status === "Trig'd", s.status);
    check('A2 trigger readout "1 ↑ 0.00V DC"', s.trig === '1 ↑ 0.00V DC', s.trig);
    check('A2 frequency readout "F 1000.00Hz"', s.freq === 'F 1000.00Hz', s.freq);
    key('scope.measure'); soft('scope', 'Add Measurement');
    for (const item of ['Max', 'Min', 'Pk-Pk']) { soft('scope', 'V/I'); el(`#scope .sc-popup [data-item="${item}"]`).click(); }
    soft('scope', 'Time'); turn('scope.variable', 1); key('scope.select'); // Frequency → Period
    s = screen();
    check('A2 Max 3.50V / Min −500mV / Pk-Pk 4.00V / Period 1.000ms in the strip',
      ['Max 3.50V', 'Min −500mV', 'Pk-Pk 4.00V', 'Period 1.000ms'].every(t => s.meas.includes(t)), s.meas);
    key('scope.cursor'); key('scope.cursor'); // once → H, twice → V
    check('A2 Cursor key twice → V Cursor', store.get().bench.scope.cursor.mode === 'v');
    turn('scope.variable', -1, true); turn('scope.variable', -2); // cursor 1: 2 → 1.76 div
    soft('scope', 'V Cursor'); // select cursor 2
    turn('scope.variable', 8, true); turn('scope.variable', 7); // cursor 2: −2 → −0.26 div
    let r = readout();
    s = screen();
    check('A2 V cursors on max/min (3.5 V, −0.5 V, Δ within 5 %)',
      near(r.volts[0], 3.5, 0.1) && near(r.volts[1], -0.5, 0.1) && near(Math.abs(r.dv), 4, 0.2), `${r.volts.map(v => v.toFixed(3))} Δ${r.dv.toFixed(3)}`);
    check('A2 V cursor readout box (source CH1, Δ as a magnitude like the manual)',
      s.cursor.startsWith('1 CH1') && s.cursor.includes('① 3.52V') && s.cursor.includes('② −520mV') && s.cursor.includes('Δ4.04V'), JSON.stringify(s.cursor));
    soft('scope', 'H Cursor');
    turn('scope.variable', 5, true); // cursor 2: 7 → 8 div = one period at 200 µs/div
    r = readout();
    s = screen();
    check('A2 H cursors one period apart (Δt 1 ms)', r.mode === 'h' && near(r.dt, 1e-3, 1e-6), `${r.dt}`);
    check('A2 H cursor readout box shows Δ1.00ms and Δ0.00V (no float residue)',
      s.cursor.includes('Δ1.00ms') && s.cursor.includes('Δ0.00V') && s.cursor.includes('dV/dt 0.00V/s'), JSON.stringify(s.cursor));

    // ---- A3: (a) AC coupling, x1, 2 V/div  (b) probe switch x10, 200 mV/div
    key('scope.ch1'); soft('scope', 'Coupling');
    s = screen();
    check('A3a status line "1 ~ 2V"', s.ch === '1 ~ 2V', s.ch);
    check('A3a AC coupling centres the trace (Max ≈ +2 V)', near(meas('Max'), 2, 0.05), `${meas('Max')}`);
    key('bench.sw0');
    turn('scope.vdiv1', 3); // 2 V → 200 mV
    s = screen();
    check('A3b status line "1 ~ 200mV"', s.ch === '1 ~ 200mV', s.ch);
    check('A3b x10 switch with 1X setting reads one tenth (Pk-Pk ≈ 0.4 V)', near(meas('Pk-Pk'), 0.4, 0.01), `${meas('Pk-Pk')}`);
    check('A3b probe tag on the schematic shows x10', el('#bench .schem').textContent.includes('CH1 x10'));

    // ---- A4: CH2 = 1.5 + 2 cos(2000πt + π/2) → phase 180°, Phase Sync, both channels, H unit °
    key('bench.sw0');
    soft('scope', 'Coupling'); soft('scope', 'Coupling'); // AC → GND → DC
    turn('scope.vdiv1', -3);

    // ---- CH1 → Probe → Attenuation (VARIABLE) and Set to 10X: display scale only
    const atten = () => store.get().bench.scope.ch[0].atten;
    soft('scope', 'Probe'); soft('scope', 'Attenuation'); turn('scope.variable', 1);
    s = screen();
    check('Probe → Attenuation, VARIABLE +1 → 2X, V/div follows ("1 == 4V")', atten() === 2 && s.ch === '1 == 4V', `${atten()} ${s.ch}`);
    soft('scope', 'Set to 10X');
    s = screen();
    check('Set to 10X → "1 == 20V", x1 probe reads ten times (Pk-Pk 40 V)', atten() === 10 && s.ch === '1 == 20V' && near(meas('Pk-Pk'), 40, 0.5),
      `${atten()} ${s.ch} ${meas('Pk-Pk')}`);
    turn('scope.variable', -3); // 10X → 5X → 2X → 1X
    s = screen();
    check('Attenuation back to 1X → "1 == 2V"', atten() === 1 && s.ch === '1 == 2V', `${atten()} ${s.ch}`);

    key('afg.ch2');
    key('afg.wave'); soft('afg', 'Sine');
    afgEnter('Freq', '1', 'kHz');
    afgEnter('Amp', '4', 'Vpp');
    afgEnter('Offset', '1.5', 'V');
    afgEnter('Phase', '180', '°');
    const afg = store.get().bench.afg;
    check('A4 AFG CH2 set (sine 1 kHz 4 Vpp 1.5 V 180°, on), Phase Sync still Independent',
      afg.ch[1].on && afg.ch[1].freq === 1000 && afg.ch[1].amp === 4 && afg.ch[1].offset === 1.5 && afg.ch[1].phase === 180 && afg.phaseSync === 'independent',
      JSON.stringify({ ch2: afg.ch[1], sync: afg.phaseSync }));
    key('scope.ch2');
    turn('scope.vdiv2', -4);
    s = screen();
    check('A4 status line "1 == 2V 2 == 2V"', s.ch === '1 == 2V 2 == 2V', s.ch);
    check('pressing CH2 makes it the cursor source (readout names CH2)', store.get().bench.scope.cursor.src === 1 && s.cursor.startsWith('2 CH2'),
      JSON.stringify(s.cursor.slice(0, 12)));
    key('scope.measure'); soft('scope', 'Add Measurement'); soft('scope', 'Delay'); key('scope.select');
    const phInd = meas('Phase');
    s = screen();
    check('A4 Independent: measured phase is not the set 180° (hidden offset)', phInd !== null && !near(Math.abs(phInd), 180, 5), `${phInd} | ${s.meas}`);
    key('afg.utility'); soft('afg', 'System'); soft('afg', 'Phase Sync');
    check('A4 Utility → System → Phase Sync = Sync', store.get().bench.afg.phaseSync === 'sync');
    const ph = meas('Phase');
    s = screen();
    check('A4 Sync: Phase CH1→CH2 ≈ 180° (engine and strip text)', near(Math.abs(ph), 180, 2) && /Phase −?180\.0°/.test(s.meas), `${ph} | ${s.meas}`);
    key('scope.cursor'); // reopens the menu, cursors stay H
    soft('scope', 'H Unit'); soft('scope', 'H Unit'); soft('scope', 'H Unit');
    check('A4 H Unit = °', store.get().bench.scope.cursor.hUnit === 'deg');
    // place both cursors from scratch: cursor 1 → 2.5 div, cursor 2 → 7.5 div (one 1 ms period at 200 µs/div)
    const selCursor = want => { for (let k = 0; k < 3 && store.get().bench.scope.cursor.sel !== want; k++) soft('scope', 'H Cursor'); };
    selCursor('1'); turn('scope.variable', -60, true); turn('scope.variable', 12, true); turn('scope.variable', 5);
    selCursor('2'); turn('scope.variable', 60, true); turn('scope.variable', -12, true); turn('scope.variable', -5);
    const hpos = store.get().bench.scope.cursor.h;
    check('A4 cursors placed at 2.5 and 7.5 div', near(hpos[0], 2.5, 1e-9) && near(hpos[1], 7.5, 1e-9), JSON.stringify(hpos));
    soft('scope', 'Set Cursor Positions As 100%');
    const ref = store.get().bench.scope.cursor.ref.h;
    check('A4 100 % reference = one period', ref && near(ref[1] - ref[0], 1e-3, 1e-6), JSON.stringify(ref));
    turn('scope.variable', -12, true); turn('scope.variable', -5); // cursor 2: 7.5 → 5 div
    r = readout();
    s = screen();
    check('A4 cursors read 180° ± 10°', r.reading && near(Math.abs(r.reading.delta), 180, 10), `${r.reading?.delta}`);
    check('A4 cursor readout box shows Δ180.0°', s.cursor.includes('Δ180.0°'), JSON.stringify(s.cursor));
    check("A4 still Trig'd", s.status === "Trig'd", s.status);

    // ---- Measure → Remove Measurement → Select Measurement: remove one item
    const kinds = () => store.get().bench.scope.measure.map(m => m.kind).join(',');
    check('strip before removal', kinds() === 'Max,Min,Pk-Pk,Period,Phase', kinds());
    key('scope.measure'); soft('scope', 'Remove Measurement'); soft('scope', 'Select Measurement');
    turn('scope.variable', 1); // highlight item 2 (CH1 Min)
    s = screen();
    check('Select Measurement highlights CH1 Min in the list and the strip',
      el('#scope .sc-popup .pi.hi').textContent === 'CH1 Min' && el('#sc-meas .m.hi').textContent.includes('Min'),
      `${el('#scope .sc-popup .pi.hi')?.textContent} / ${el('#sc-meas .m.hi')?.textContent}`);
    key('scope.select');
    s = screen();
    check('Select removes only that item', kinds() === 'Max,Pk-Pk,Period,Phase' && !s.meas.includes('Min'), `${kinds()} | ${s.meas}`);
    el('#scope .sc-popup [data-idx="3"]').click(); // click CH1→CH2 Phase in the list
    check('clicking a list item removes it', kinds() === 'Max,Pk-Pk,Period', kinds());

    // ---- Autoset on live signals (Fit Screen)
    key('scope.autoset');
    s = screen();
    check('Autoset: "1 == 1V 2 == 1V", "500µs H 0.000s", trigger 1 ↑ 1.50V, Trig\'d',
      s.ch === '1 == 1V 2 == 1V' && s.h === '500µs H 0.000s' && s.trig === '1 ↑ 1.50V DC' && s.status === "Trig'd", `${s.ch} | ${s.h} | ${s.trig} | ${s.status}`);

    // ---- Run/Stop and Single
    key('scope.runstop');
    s = screen();
    check('Run/Stop → Stop', s.status === 'Stop' && el('[data-key="scope.runstop"]').classList.contains('stop'), s.status);
    key('scope.runstop');
    key('scope.single');
    s = screen();
    check('Single completes at once on a running signal (Stop)', s.status === 'Stop', s.status);
    key('scope.runstop');

    // ---- Series RLC (lab module Unit 3, Percobaan 2.1: R 1 kΩ, L 3.3 mH, C 100 nF, sine 2 Vpp)
    const change = (sel, value) => { const e = el(sel); e.value = value; e.dispatchEvent(new Event('change', { bubbles: true })); };
    const benchH = () => Math.round(el('#bench').getBoundingClientRect().height);
    const hNone = benchH();
    change('#bench [data-ctl=type]', 'rlc_bpf');
    change('#bench [data-part=R1]', '1000');
    change('#bench [data-part=L]', String(3.3e-3));
    change('#bench [data-part=C]', String(100e-9));
    change('#bench [data-ctl=node0]', 'vin');
    change('#bench [data-ctl=node1]', 'vout');
    const cb = store.get().bench.circuit;
    check('RLC: circuit, parts and probes set from the bench strip',
      cb.type === 'rlc_bpf' && cb.parts.R1.nom === 1000 && cb.parts.L.nom === 3.3e-3 && cb.parts.C.nom === 100e-9
        && store.get().bench.probes.map(p => p.node).join() === 'vin,vout', JSON.stringify({ type: cb.type, p: store.get().bench.probes }));
    const schem = el('#bench .schem').textContent;
    check('RLC schematic: nominal R, L (with r) and C, vmid node, both probe tags',
      ['R 1kΩ', 'L 3.3mH', 'r 10Ω', 'C 100nF', 'vmid', 'CH1 x1', 'CH2 x1'].every(t => schem.includes(t)), schem);
    check('RLC bench strip shows no computed value (no Hz / Q on it)', !/Hz|\bQ\b|f0/.test(el('#bench').textContent), el('#bench').textContent.slice(0, 200));
    const parts = [...document.querySelectorAll('#bench .parts-list label')].map(l => l.textContent.trim().split(/\s/)[0]).join(',');
    check('RLC component pickers R, L, C', parts === 'R,L,C', parts);
    const heights = { none: hNone };
    for (const t of ['rc_lpf', 'active_noninv']) { change('#bench [data-ctl=type]', t); heights[t] = benchH(); } // for the log
    for (const t of ['rlc_lpf', 'rlc_hpf', 'rlc_bsf', 'rlc_bpf']) {
      change('#bench [data-ctl=type]', t);
      heights[t] = benchH();
      const sv = el('#bench .schem').textContent;
      if (!(sv.includes('vmid') && sv.includes('L 3.3mH'))) check(`RLC schematic ${t}`, false, sv);
    }
    check('bench strip is no taller with an RLC circuit than with none', Object.entries(heights).every(([t, h]) => !t.startsWith('rlc') || h <= hNone), JSON.stringify(heights));
    check('vmid probe choice is offered for RLC circuits', !el('#bench [data-ctl=node1] option[value=vmid]').hidden
      && el('#bench [data-ctl=node1] option[value=vmid]').textContent === 'vmid (between L and C)');

    // AFG CH1: sine 2 Vpp, 0 V offset, at the true resonance (the test may read the truth)
    el('#afg .afg-tab[data-tab="0"]').click(); // select CH1 without toggling it (A4 left CH2 selected)
    key('afg.wave'); soft('afg', 'Sine');
    afgEnter('Offset', '0', 'V');
    afgEnter('Amp', '2', 'Vpp');
    const tr = E.truthResonance(store.get().bench);
    afgEnter('Freq', tr.f0.toFixed(1), 'Hz');
    key('scope.autoset');
    s = screen();
    const g = meas('Pk-Pk', 1) / meas('Pk-Pk', 0);
    const ph0 = E.measureTrace(acqNow(), 'Phase', 0, 1).value;
    check("RLC at f0: Trig'd, Pk-Pk ratio ≈ peak gain, phase ≈ 0°", s.status === "Trig'd" && near(g, tr.gainAtF0, 0.03 * tr.gainAtF0) && near(ph0, 0, 3),
      `${s.status} ratio ${g?.toFixed(4)} vs ${tr.gainAtF0.toFixed(4)}, phase ${ph0}`);
    afgEnter('Freq', tr.fH.toFixed(1), 'Hz');
    const gH = meas('Pk-Pk', 1) / meas('Pk-Pk', 0), phH = E.measureTrace(acqNow(), 'Phase', 0, 1).value;
    // ideal −45°; the x1 probe's 116 pF across R adds a little lag at fH, so compare with the truth
    const phHt = E.truthTransfer(store.get().bench, tr.fH).phaseDeg;
    check('RLC at fH: ratio ≈ peak/√2, phase ≈ −45° (as the truth, ±2°)', near(gH, tr.gainAtF0 / Math.SQRT2, 0.03 * tr.gainAtF0) && near(phH, phHt, 2) && near(phHt, -45, 5),
      `${gH?.toFixed(4)} ${phH} vs ${phHt}`);
    const X = await import('./exam/index.js');
    const items = X.check('RLC', store.get().bench, {});
    const r1 = items.filter(x => x.id.startsWith('r1.'));
    check('RLC paper: set-up items (1) tick from the bench', r1.every(x => x.ok), r1.filter(x => !x.ok).map(x => x.reason).join('; '));
    afgEnter('Freq', tr.f0.toFixed(1), 'Hz');
  } catch (e) {
    failed++;
    log.push(`FAIL exception: ${e.message}`);
    console.error(e);
  }

  Math.random = realRandom;
  const verdict = failed ? `SELFTEST FAIL (${failed} failed)` : 'SELFTEST PASS';
  log.push(verdict);
  const out = document.createElement('pre');
  out.id = 'selftest-out';
  out.className = failed ? 'fail' : 'pass';
  out.textContent = log.join('\n');
  document.body.appendChild(out);
  document.title = verdict;
  console.log(log.join('\n'));
  return { failed, log };
}
