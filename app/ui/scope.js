// TEXIO DCS-1102B front panel: screen (graticule canvas, top bar, cursor readout, measurement
// strip, status line, 7 bottom-menu and 5 side-menu soft keys), VARIABLE knob + Select,
// function keys, Autoset / Run/Stop / Single / Default, horizontal, trigger and vertical controls.
// Key names, menus and readout formats follow learn/cache/junpro-responsi/notes/SC.md.

import * as E from '../engine/index.js';
import { makeKnob, makeKey } from './knob.js';
import { si, scaleLabel, scopeFreq, hposLabel } from './format.js';

// Graticule size in CSS pixels; fit() scales it to the window height (10 × 8 div kept).
const GH_MAX = 480, GH_MIN = 240;
let PX = 60, W = E.DIV_X * PX, H = E.DIV_Y * PX;
const CH_COLOR = ['#f4e04d', '#35a9ff'];
const COUPLING_SYM = { dc: '==', ac: '~', gnd: '⏚' };
const CURSOR_STEP = 0.02; // divisions per VARIABLE detent (about one screen pixel)
const POS_STEP = 0.04; // divisions per POSITION detent

// Measure → Add Measurement side-menu groups (manual names). Only items the engine models can be added.
const GROUPS = {
  'V/I': ['Pk-Pk', 'Max', 'Min', 'Amplitude', 'High', 'Low', 'Mean', 'Cycle Mean', 'RMS', 'Cycle RMS', 'Area', 'Cycle Area', 'ROVShoot', 'FOVShoot', 'RPREShoot', 'FPREShoot'],
  Time: ['Frequency', 'Period', 'RiseTime', 'FallTime', '+Width', '−Width', 'Duty Cycle', '+Pulses', '−Pulses', '+Edges', '−Edges'],
  Delay: ['FRR', 'FRF', 'FFR', 'FFF', 'LRR', 'LRF', 'LFR', 'LFF', 'Phase'],
};
const KIND_OF = name => (name === 'Duty Cycle' ? 'Dutycycle' : name);
const modelled = name => KIND_OF(name) in E.MEASUREMENTS;

const fmtRel = (x, unit) => (x === null || x === undefined || !Number.isFinite(x) ? '--' : `${x.toFixed(1)}${unit}`.replace('-', '−'));
const attenLabel = a => `${scaleLabel(a, '')} X`;

function fmtMeas(m) {
  if (m.value === null) return '--';
  let s;
  switch (m.unit) {
    case 'V': s = si(m.value, 'V'); break;
    case 'Hz': s = si(m.value, 'Hz', 5); break;
    case 's': s = si(m.value, 's', 4); break;
    case '%': s = `${m.value.toFixed(2)}%`; break;
    case '°': s = fmtRel(m.value, '°'); break;
    default: s = String(m.value);
  }
  return m.clipped ? `${s}?` : s;
}

export function mountScope(root, { store, act }) {
  const ui = {
    menu: null, side: null, varTarget: null, popup: null, measSrc: [0, 1],
    msg: '', msgTimer: 0, lastAcq: null, trigLineUntil: 0, undoScope: null,
  };
  const bench = () => store.get().bench;

  root.classList.add('scope');
  root.innerHTML = `
    <div class="panel-title"><b>TEXIO</b> DCS-1102B <span>Digital Storage Oscilloscope · 100MHz 2ch</span></div>
    <div class="scope-body">
      <div class="sc-left">
        <div class="sc-screenrow">
          <div class="sc-screen">
            <div class="sc-top"><span class="sc-mem">10k pts</span><span class="sc-membar"><i></i></span><span class="sc-trigstat" id="sc-trigstat"></span></div>
            <div class="sc-grat">
              <canvas></canvas>
              <pre class="sc-cursor" id="sc-cursor"></pre>
              <div class="sc-popup"></div>
              <div class="sc-msg"></div>
              <div class="sc-freq" id="sc-freq"></div>
            </div>
            <div class="sc-meas" id="sc-meas"></div>
            <div class="sc-status"><span class="sc-st-ch" id="sc-st-ch"></span><span class="sc-st-h" id="sc-st-h"></span><span class="sc-st-trig" id="sc-st-trig"></span></div>
            <div class="sc-bottom"></div>
          </div>
          <div class="sc-sidecol"><div class="sc-side"></div><div class="sc-menuoff"></div></div>
        </div>
      </div>
      <div class="sc-controls">
        <div class="ccol">
          <div class="grp grp-var"><div class="sc-varknob"></div><div class="sc-select"></div></div>
          <div class="grp grp-fn"><div class="grp-t">Function</div><div class="sc-fn"></div></div>
          <div class="grp grp-run"><div class="sc-run"></div></div>
        </div>
        <div class="ccol">
          <div class="grp grp-h"><div class="grp-t">HORIZONTAL</div><div class="sc-h"></div></div>
          <div class="grp grp-trig"><div class="grp-t">TRIGGER</div><div class="sc-trig"></div></div>
        </div>
        <div class="ccol">
          <div class="grp grp-v"><div class="grp-t">VERTICAL</div><div class="sc-v"></div></div>
        </div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const canvas = $('.sc-grat canvas'), g = canvas.getContext('2d');
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  function sizeCanvas(gh) {
    PX = gh / E.DIV_Y; W = E.DIV_X * PX; H = gh;
    root.style.setProperty('--gh', `${gh}px`);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  sizeCanvas(GH_MAX);

  /**
   * Scale the graticule to the window: if the whole page fits without scrolling at a graticule of
   * at least 360 px, use that; otherwise make the scope panel alone fit the window (scroll once,
   * then the screen, bottom soft keys, side keys and controls are all visible).
   */
  function fit() {
    const vh = window.innerHeight;
    const gratH = $('.sc-grat').offsetHeight;
    const colH = $('.sc-left').offsetHeight;
    const chrome = root.offsetHeight - root.querySelector('.scope-body').offsetHeight + colH - gratH;
    const top = root.getBoundingClientRect().top + window.scrollY;
    const hdr = document.querySelector('header.top')?.offsetHeight ?? 0; // sticky: covers the top when scrolled
    const ghAll = vh - top - chrome - 14, ghFit = vh - hdr - chrome - 6;
    const gh = Math.floor(Math.max(GH_MIN, Math.min(GH_MAX, ghAll >= 360 ? ghAll : ghFit)) / 8) * 8;
    if (Math.abs(gh - H) >= 1) { sizeCanvas(gh); invalidate(); }
  }
  let fitQueued = false;
  const queueFit = () => { if (!fitQueued) { fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fit(); }); } };
  window.addEventListener('resize', queueFit);
  // the AFG + bench row can change height (drawer open, circuit type); refit when it does
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(queueFit);
    for (const id of ['afg', 'bench']) { const el = document.getElementById(id); if (el) ro.observe(el); }
  }
  queueFit();

  const say = text => {
    ui.msg = text;
    clearTimeout(ui.msgTimer);
    ui.msgTimer = setTimeout(() => { ui.msg = ''; invalidate(); }, 1600);
    invalidate();
  };
  const inert = what => () => say(`${what}: not modelled on this bench`);
  const setMenu = m => { ui.menu = m; ui.side = null; ui.varTarget = null; ui.popup = null; };

  // ------------------------------------------------------------------ soft keys
  const bottomBtns = [], sideBtns = [];
  let bottomActions = [], sideActions = [];
  for (let i = 0; i < 7; i++) {
    const b = document.createElement('button');
    b.className = 'soft';
    b.dataset.key = `scope.bottom${i + 1}`;
    b.addEventListener('click', () => { bottomActions[i]?.(); render(); });
    $('.sc-bottom').appendChild(b);
    bottomBtns.push(b);
  }
  for (let i = 0; i < 5; i++) {
    const b = document.createElement('button');
    b.className = 'soft side';
    b.dataset.key = `scope.side${i + 1}`;
    b.addEventListener('click', () => { sideActions[i]?.(); render(); });
    $('.sc-side').appendChild(b);
    sideBtns.push(b);
  }
  $('.sc-menuoff').append(
    makeKey('scope.menuoff', 'MENU<br>OFF', () => { setMenu(null); render(); }, 'small'),
    makeKey('scope.option', 'OPTION', () => { inert('Option')(); render(); }, 'small'),
  );

  const choice = (opts, cur) => opts.map(([k, l]) => (k === cur ? `<b>${l}</b>` : l)).join(' ');

  function bottomItems() {
    const b = bench(), sc = b.scope;
    switch (ui.menu) {
      case 'ch0': case 'ch1': {
        const i = Number(ui.menu[2]), c = sc.ch[i];
        return [
          { t: 'Coupling', v: choice([['dc', 'DC'], ['ac', 'AC'], ['gnd', 'GND']], c.coupling), a: () => act(x => E.cycleCoupling(x, i)) },
          { t: 'Impedance', v: '1MΩ', a: inert('Impedance (fixed 1 MΩ)') },
          { t: 'Invert', v: choice([[true, 'On'], [false, 'Off']], c.invert), a: () => act(x => patchCh(x, i, { invert: !x.scope.ch[i].invert })) },
          { t: 'Bandwidth', v: 'Full', a: inert('Bandwidth') },
          { t: 'Expand', v: 'By Ground', a: inert('Expand By Center') },
          { t: 'Position', v: `${si(c.pos * c.vdiv, 'V')}<br><small>Set to 0</small>`, a: () => act(x => patchCh(x, i, { pos: 0 })) },
          { t: 'Probe', v: `Voltage<br>${attenLabel(c.atten)}`, on: ui.side === 'probe', a: () => { ui.side = 'probe'; ui.varTarget = null; } },
        ];
      }
      case 'cursor': {
        const c = sc.cursor;
        const selMark = { 1: '①', 2: '②', both: '①②' }[c.sel];
        const can100 = (c.mode === 'h' && (c.hUnit === '%' || c.hUnit === 'deg')) || (c.mode === 'v' && c.vUnit === '%');
        return [
          { t: 'H Cursor', v: c.mode === 'h' ? selMark : '', on: c.mode === 'h', a: () => act(x => (x.scope.cursor.mode === 'h' ? E.cursorSelectNext(x) : patchCursor(x, { mode: 'h' }))) },
          { t: 'V Cursor', v: c.mode === 'v' ? selMark : '', on: c.mode === 'v', a: () => act(x => (x.scope.cursor.mode === 'v' ? E.cursorSelectNext(x) : patchCursor(x, { mode: 'v' }))) },
          { t: 'H Unit', v: choice([['s', 'S'], ['hz', 'Hz'], ['%', '%'], ['deg', '°']], c.hUnit), a: () => act(E.cycleHUnit) },
          { t: 'V Unit', v: choice([['base', 'Base'], ['%', '%']], c.vUnit), a: () => act(E.cycleVUnit) },
          { t: 'Set Cursor<br>Positions<br>As 100%', disabled: !can100, a: () => { act(E.cursorSetAs100); say('Cursor positions set as 100%'); } },
          {}, {},
        ];
      }
      case 'measure':
        return [
          { t: 'Add<br>Measurement', on: ui.side === 'add', a: () => { ui.side = 'add'; ui.popup = null; } },
          { t: 'Remove<br>Measurement', on: ui.side === 'remove', a: () => { ui.side = 'remove'; ui.popup = null; } },
          { t: 'Gating', v: 'Screen', a: inert('Gating') },
          { t: 'Display All', v: 'OFF', a: inert('Display All') },
          { t: 'High-Low', v: 'Auto', a: inert('High-Low') },
          { t: 'Statistics', a: inert('Statistics') },
          { t: 'Reference<br>Levels', a: inert('Reference Levels') },
        ];
      case 'trigger': {
        const t = sc.trig;
        return [
          { t: 'Type', v: 'Edge', a: inert('Trigger types other than Edge') },
          { t: 'Source', v: `CH${t.src + 1}`, on: ui.side === 'trigsrc', a: () => { ui.side = 'trigsrc'; ui.varTarget = null; } },
          { t: 'Coupling', v: 'DC', a: inert('Trigger coupling other than DC') },
          { t: 'Slope', v: choice([['rise', '↑'], ['fall', '↓']], t.slope), a: () => act(x => patchTrig(x, { slope: x.scope.trig.slope === 'rise' ? 'fall' : 'rise' })) },
          { t: 'Level', v: si(t.level, 'V'), on: ui.side === 'triglevel', a: () => { ui.side = 'triglevel'; ui.varTarget = 'triglevel'; } },
          { t: 'Mode', v: t.mode === 'auto' ? 'Auto' : 'Normal', on: ui.side === 'trigmode', a: () => { ui.side = 'trigmode'; ui.varTarget = null; } },
          { t: 'Holdoff', v: '10.0ns', a: inert('Holdoff') },
        ];
      }
      case 'autoset':
        return [
          { t: 'Mode', v: '<b>Fit Screen</b> AC Priority', a: inert('AC Priority mode') },
          { t: 'Undo<br>Autoset', disabled: !ui.undoScope, a: () => { const s = ui.undoScope; ui.undoScope = null; act(x => ({ ...x, scope: s })); } },
          {}, {}, {}, {}, {},
        ];
      default:
        return [{}, {}, {}, {}, {}, {}, {}];
    }
  }

  function sideItems() {
    const b = bench(), sc = b.scope;
    if (ui.menu === 'cursor') {
      // cursor read-out source (engine field cursor.src; not described in the manual)
      return [{ t: 'Source', v: `CH${sc.cursor.src + 1}`, on: true, a: () => act(x => patchCursor(x, { src: 1 - x.scope.cursor.src })) }];
    }
    switch (ui.side) {
      case 'probe': {
        const i = Number(ui.menu[2]), c = sc.ch[i];
        return [
          { t: 'Voltage', v: '<b>Voltage</b> Current', a: inert('Current probe') },
          { t: 'Attenuation', v: `↻ ${attenLabel(c.atten)}`, on: ui.varTarget === 'atten', a: () => { ui.varTarget = 'atten'; } },
          { t: 'Set to 10X', a: () => act(x => E.setAtten(x, i, 10)) },
          { t: 'Deskew', v: '0 s', a: inert('Deskew') },
        ];
      }
      case 'add':
        return [
          { t: 'V/I', on: ui.popup?.group === 'V/I', a: () => openPopup('V/I') },
          { t: 'Time', on: ui.popup?.group === 'Time', a: () => openPopup('Time') },
          { t: 'Delay', on: ui.popup?.group === 'Delay', a: () => openPopup('Delay') },
          { t: 'Source1', v: `CH${ui.measSrc[0] + 1}`, a: () => { ui.measSrc[0] = 1 - ui.measSrc[0]; } },
          { t: 'Source2', v: `CH${ui.measSrc[1] + 1}`, a: () => { ui.measSrc[1] = 1 - ui.measSrc[1]; } },
        ];
      case 'remove':
        return [
          { t: 'Select<br>Measurement', on: ui.popup?.group === 'remove', a: openRemoveList },
          { t: 'Remove All', a: () => { act(E.removeAllMeasurements); say('All measurements removed'); } },
        ];
      case 'trigsrc': {
        const s = sc.trig.src;
        return [
          { t: 'CH1', on: s === 0, a: () => act(x => patchTrig(x, { src: 0 })) },
          { t: 'CH2', on: s === 1, a: () => act(x => patchTrig(x, { src: 1 })) },
          { t: 'EXT', a: inert('EXT trigger') },
          { t: 'AC Line', a: inert('AC Line trigger') },
        ];
      }
      case 'triglevel':
        return [
          { t: 'Level', v: `↻ ${si(sc.trig.level, 'V')}`, on: ui.varTarget === 'triglevel', a: () => { ui.varTarget = 'triglevel'; } },
          { t: 'Set to TTL<br>1.4V', a: () => { act(x => patchTrig(x, { level: 1.4 })); showTrigLine(); } },
          { t: 'Set to ECL<br>−1.3V', a: () => { act(x => patchTrig(x, { level: -1.3 })); showTrigLine(); } },
          { t: 'Set to 50%', a: () => { act(x => E.trigger50(x)); showTrigLine(); } },
        ];
      case 'trigmode':
        return [
          { t: 'Auto', on: sc.trig.mode === 'auto', a: () => act(x => patchTrig(x, { mode: 'auto' })) },
          { t: 'Normal', on: sc.trig.mode === 'normal', a: () => act(x => patchTrig(x, { mode: 'normal' })) },
        ];
      default:
        return [];
    }
  }

  function openPopup(group) {
    const items = GROUPS[group];
    ui.popup = { group, idx: Math.max(0, items.findIndex(modelled)) };
  }
  function popupAdd(name) {
    const p = ui.popup;
    const item = name ?? GROUPS[p.group][p.idx];
    if (!modelled(item)) { say(`${item}: not modelled`); return; }
    const kind = KIND_OF(item), before = bench().scope.measure.length;
    act(x => E.addMeasurement(x, kind, ui.measSrc[0], ui.measSrc[1]));
    if (bench().scope.measure.length === before) say('Eight measurements already shown');
    else say(kind === 'Phase' ? `Added: Phase CH${ui.measSrc[0] + 1}→CH${ui.measSrc[1] + 1}` : `Added: CH${ui.measSrc[0] + 1} ${item}`);
    ui.popup = null;
  }
  // Remove Measurement → Select Measurement: list of the shown items; VARIABLE highlights, Select removes.
  const measName = m => (m.kind === 'Phase' ? `CH${m.src + 1}→CH${m.src2 + 1} Phase` : `CH${m.src + 1} ${m.kind}`);
  function openRemoveList() {
    if (bench().scope.measure.length === 0) { ui.popup = null; say('No measurement to remove'); return; }
    ui.popup = { group: 'remove', idx: 0 };
  }
  function removeAt(i) {
    const list = bench().scope.measure;
    if (!(i >= 0 && i < list.length)) return;
    const name = measName(list[i]);
    // no engine reducer for a single item: plain patch of scope.measure
    act(x => ({ ...x, scope: { ...x.scope, measure: x.scope.measure.filter((_, j) => j !== i) } }));
    say(`Removed: ${name}`);
    const left = bench().scope.measure.length;
    if (left === 0) ui.popup = null;
    else ui.popup.idx = Math.min(i, left - 1);
  }
  function popupMove(n) {
    if (ui.popup.group === 'remove') {
      const len = bench().scope.measure.length;
      ui.popup.idx = Math.max(0, Math.min(len - 1, ui.popup.idx + n));
      return;
    }
    const items = GROUPS[ui.popup.group];
    let i = ui.popup.idx;
    for (let k = 0; k < Math.abs(n); k++) {
      let j = i;
      do { j += Math.sign(n); } while (j >= 0 && j < items.length && !modelled(items[j]));
      if (j < 0 || j >= items.length) break;
      i = j;
    }
    ui.popup.idx = i;
  }

  // ------------------------------------------------------------------ helpers / reducers
  const patchCh = (x, i, p) => ({ ...x, scope: { ...x.scope, ch: x.scope.ch.map((c, j) => (j === i ? { ...c, ...p } : c)) } });
  const patchTrig = (x, p) => ({ ...x, scope: { ...x.scope, trig: { ...x.scope.trig, ...p } } });
  const patchCursor = (x, p) => ({ ...x, scope: { ...x.scope, cursor: { ...x.scope.cursor, ...p } } });
  const repeat = (x, n, f) => { for (let k = 0; k < Math.abs(n); k++) x = f(x, Math.sign(n)); return x; };
  const showTrigLine = () => { ui.trigLineUntil = performance.now() + 1500; setTimeout(invalidate, 1600); };

  function variable(n) {
    const sc = bench().scope;
    if (ui.popup) popupMove(n);
    else if (ui.varTarget === 'atten' && ui.menu?.startsWith('ch')) act(x => repeat(x, Math.sign(n), (y, d) => E.stepAtten(y, Number(ui.menu[2]), d)));
    else if (ui.varTarget === 'triglevel' && ui.menu === 'trigger') turnLevel(n);
    else if (sc.cursor.mode !== 'off') act(x => E.cursorMove(x, n * CURSOR_STEP));
  }
  function select() {
    if (ui.popup?.group === 'remove') removeAt(ui.popup.idx);
    else if (ui.popup) popupAdd();
    else if (bench().scope.cursor.mode !== 'off') act(E.cursorSelectNext);
  }
  function turnLevel(n) {
    act(x => { const t = x.scope.trig; return patchTrig(x, { level: t.level + (n * x.scope.ch[t.src].vdiv) / 25 }); });
    showTrigLine();
  }

  // ------------------------------------------------------------------ controls
  $('.sc-varknob').append(makeKnob({ name: 'scope.variable', label: 'VARIABLE', size: 'm', onTurn: n => { variable(n); render(); } }));
  $('.sc-select').append(makeKey('scope.select', 'Select', () => { select(); render(); }));
  const fnKeys = {
    measure: makeKey('scope.measure', 'Measure', () => { setMenu('measure'); render(); }),
    cursor: makeKey('scope.cursor', 'Cursor', () => {
      if (ui.menu !== 'cursor') { setMenu('cursor'); if (bench().scope.cursor.mode === 'off') act(E.pressCursorKey); }
      else act(E.pressCursorKey);
      render();
    }),
    acquire: makeKey('scope.acquire', 'Acquire', () => { inert('Acquire')(); render(); }),
    display: makeKey('scope.display', 'Display', () => { inert('Display')(); render(); }),
    utility: makeKey('scope.utility', 'Utility', () => {
      say('Utility: not modelled on this bench (Phase Sync is on the AFG: Utility → System → Phase Sync)');
      render();
    }),
  };
  $('.sc-fn').append(...Object.values(fnKeys));

  /** Engine reason, except a flat ~0 V input on every channel that is on reads "no signal detected". */
  function autosetReason(b, reason) {
    if (reason === 'no channel is on') return reason;
    try {
      const { nodes } = E.nodeSignals(b);
      const live = b.scope.ch.some((c, i) => {
        if (!c.on) return false;
        const st = E.signalStats(E.channelSignal(b, i, nodes));
        return Math.max(Math.abs(st.max), Math.abs(st.min)) / c.atten >= E.AUTOSET_MIN_VPP;
      });
      return live ? reason : 'no signal detected';
    } catch {
      return reason;
    }
  }
  const runKeys = {
    autoset: makeKey('scope.autoset', 'Autoset', () => {
      const before = bench(), r = E.autoset(before);
      if (r.ok) { ui.undoScope = before.scope; act(() => r.bench); setMenu('autoset'); ui.lastAcq = null; }
      else say(`Autoset failed: ${autosetReason(before, r.reason)}`);
      render();
    }, 'autoset'),
    run: makeKey('scope.runstop', 'Run/Stop', () => { act((x, rnd) => E.pressRunStop(x, rnd)); render(); }, 'runstop'),
    single: makeKey('scope.single', 'Single', () => { act(x => E.pressSingle(x)); render(); }, 'single'),
    def: makeKey('scope.default', 'Default', () => { act(x => E.scopeDefault(x)); setMenu(null); ui.lastAcq = null; ui.undoScope = null; render(); }),
  };
  $('.sc-run').append(...Object.values(runKeys));

  $('.sc-h').append(
    makeKnob({ name: 'scope.hpos', label: 'POSITION', sub: 'push to zero', size: 's',
      onTurn: n => { act(x => ({ ...x, scope: { ...x.scope, hpos: x.scope.hpos - (n * x.scope.tdiv) / 25 } })); render(); },
      onPush: () => { act(x => ({ ...x, scope: { ...x.scope, hpos: 0 } })); render(); } }),
    makeKnob({ name: 'scope.tdiv', label: 'SCALE', sub: 'TIME/DIV', size: 'm', title: 'clockwise = faster (smaller s/div)',
      onTurn: n => { act(x => repeat(x, -n, (y, d) => E.stepTdiv(y, d))); render(); } }),
  );
  $('.sc-trig').append(
    makeKnob({ name: 'scope.level', label: 'LEVEL', sub: 'push to zero', size: 's',
      onTurn: n => { turnLevel(n); render(); },
      onPush: () => { act(x => patchTrig(x, { level: 0 })); showTrigLine(); render(); } }),
    makeKey('scope.trigmenu', 'Menu', () => { setMenu('trigger'); render(); }),
    makeKey('scope.trig50', '50%', () => { act(x => E.trigger50(x)); showTrigLine(); render(); }),
    makeKey('scope.force', 'Force-Trig', () => { forceTrig(); render(); }),
  );
  const chKeys = [];
  for (const i of [0, 1]) {
    const col = document.createElement('div');
    col.className = `vcol ch${i + 1}`;
    const key = makeKey(`scope.ch${i + 1}`, `CH${i + 1}`, () => {
      const on = bench().scope.ch[i].on, m = `ch${i}`;
      // the cursor read-out source follows the channel key last used (guess, see docs/engine-api.md)
      if (!on) { act(x => patchCursor(patchCh(x, i, { on: true }), { src: i })); setMenu(m); }
      else if (ui.menu !== m) { act(x => patchCursor(x, { src: i })); setMenu(m); }
      else {
        act(x => {
          const y = patchCh(x, i, { on: false });
          return y.scope.cursor.src === i && y.scope.ch[1 - i].on ? patchCursor(y, { src: 1 - i }) : y;
        });
        setMenu(null);
      }
      render();
    }, `chkey ch${i + 1}`);
    chKeys.push(key);
    col.append(
      makeKnob({ name: `scope.pos${i + 1}`, label: 'POSITION', sub: 'push to zero', size: 's',
        onTurn: n => { act(x => patchCh(x, i, { pos: Math.max(-8, Math.min(8, x.scope.ch[i].pos + n * POS_STEP)) })); posMsg(i); render(); },
        onPush: () => { act(x => patchCh(x, i, { pos: 0 })); posMsg(i); render(); } }),
      key,
      makeKnob({ name: `scope.vdiv${i + 1}`, label: 'VOLTS/DIV', size: 'm', title: 'clockwise = smaller V/div',
        onTurn: n => { act(x => repeat(x, -n, (y, d) => E.stepVdiv(y, i, d))); render(); } }),
    );
    $('.sc-v').append(col);
  }
  const posMsg = i => { const c = bench().scope.ch[i]; say(`Position = ${si(c.pos * c.vdiv, 'V')}`); };

  function forceTrig() {
    const b = bench(), sc = b.scope;
    const free = { ...b, scope: { ...sc, trig: { ...sc.trig, mode: 'auto' }, acq: { state: 'run', frozen: null } } };
    if (sc.acq.state === 'single') {
      const stopped = E.pressRunStop(free, Math.random);
      act(x => ({ ...x, scope: { ...x.scope, acq: stopped.scope.acq } }));
    } else if (sc.acq.state === 'run') {
      const acq = E.acquire(free, { npts: 1000 });
      if (acq.traces) ui.lastAcq = acq; // one forced frame; kept until a real trigger replaces it
    }
  }

  // ------------------------------------------------------------------ drawing
  let scheduled = false, autoTimer = 0;
  function invalidate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; draw(); });
  }

  function drawGrid() {
    g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(160,160,160,0.35)'; g.lineWidth = 1;
    g.setLineDash([1, 4]);
    for (let i = 1; i < E.DIV_X; i++) { g.beginPath(); g.moveTo(i * PX + 0.5, 0); g.lineTo(i * PX + 0.5, H); g.stroke(); }
    for (let j = 1; j < E.DIV_Y; j++) { g.beginPath(); g.moveTo(0, j * PX + 0.5); g.lineTo(W, j * PX + 0.5); g.stroke(); }
    g.setLineDash([]);
    g.strokeStyle = 'rgba(190,190,190,0.55)';
    g.strokeRect(0.5, 0.5, W - 1, H - 1);
    const cx = W / 2 + 0.5, cy = H / 2 + 0.5;
    for (let k = 0; k <= E.DIV_X * 5; k++) { const x = (k * PX) / 5 + 0.5; g.beginPath(); g.moveTo(x, cy - 3); g.lineTo(x, cy + 3); g.stroke(); }
    for (let k = 0; k <= E.DIV_Y * 5; k++) { const y = (k * PX) / 5 + 0.5; g.beginPath(); g.moveTo(cx - 3, y); g.lineTo(cx + 3, y); g.stroke(); }
  }
  const yPix = div => H / 2 - div * PX;

  function drawTrace(tr, npts, color) {
    g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath();
    for (let k = 0; k < npts; k++) {
      const x = (k * W) / (npts - 1), y = yPix(tr.y[k]);
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  }

  function marker(x, y, color, label, dir) {
    // dir 'right' = tag on the left edge pointing right; 'left' = on the right edge pointing left
    g.fillStyle = color;
    const yy = Math.max(7, Math.min(H - 7, y));
    g.beginPath();
    if (dir === 'right') { g.moveTo(x, yy - 7); g.lineTo(x + 11, yy - 7); g.lineTo(x + 17, yy); g.lineTo(x + 11, yy + 7); g.lineTo(x, yy + 7); }
    else { g.moveTo(x, yy - 6); g.lineTo(x - 9, yy); g.lineTo(x, yy + 6); }
    g.closePath(); g.fill();
    if (label) { g.fillStyle = '#000'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.fillText(label, x + 6, yy + 4); }
    if (y < 0 || y > H) { g.fillStyle = color; g.font = '10px sans-serif'; g.textAlign = 'left'; g.fillText(y < 0 ? '▲' : '▼', x + 19, yy + 4); }
  }

  function cursorText(r, vres) {
    if (!r) return '';
    const snap = v => (v === null || v === undefined ? v : Math.abs(v) < vres ? 0 : v); // below display resolution → 0
    if (r.mode === 'h') {
      const u = r.unit, rd = r.reading;
      const pos = v => (u === '%' ? fmtRel(v, '%') : u === 'deg' ? fmtRel(v, '°') : si(v, 's'));
      const c1 = rd ? pos(rd.c1) : '--', c2 = rd ? pos(rd.c2) : '--';
      const d = !rd ? '--' : u === 's' ? si(rd.delta, 's') : u === 'hz' ? si(rd.delta, 'Hz') : u === '%' ? fmtRel(rd.delta, '%') : fmtRel(rd.delta, '°');
      // ΔV as a magnitude like the manual (s48: 540mV / −480mV / Δ1.02V with dV/dt −25.5mV/s)
      const dv = snap(r.dv), dvdt = dv === 0 ? 0 : r.dvdt;
      return `① ${c1.padEnd(9)} ${si(snap(r.volts[0]), 'V')}\n② ${c2.padEnd(9)} ${si(snap(r.volts[1]), 'V')}\n`
        + `Δ${d.padEnd(10)} Δ${si(dv === null ? null : Math.abs(dv), 'V')}\ndV/dt ${si(dvdt, 'V/s')}`;
    }
    const rd = r.reading, f = v => (r.unit === '%' ? fmtRel(v, '%') : si(snap(v), 'V'));
    return `① ${rd ? f(rd.c1) : '--'}\n② ${rd ? f(rd.c2) : '--'}\nΔ${rd ? f(Math.abs(rd.delta)) : '--'}`;
  }

  const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function showError(text) {
    // shown at once, no timer and no redraw request, so a persistent error cannot loop
    clearTimeout(ui.msgTimer);
    ui.msg = text;
    const m = $('.sc-msg');
    m.textContent = text;
    m.style.display = '';
  }

  function draw() {
    const b = bench(), sc = b.scope;
    let acq;
    try {
      const { nodes } = E.nodeSignals(b);
      acq = E.acquire(b, { nodes, npts: 1000 });
    } catch (e) {
      console.error(e);
      clearTimeout(autoTimer);
      showError(`Engine error: ${e.message}`);
      return;
    }
    if (ui.msg.startsWith('Engine error')) ui.msg = ''; // recovered
    if (acq.traces) ui.lastAcq = acq;
    const src = acq.traces ? acq : ui.lastAcq;
    const shown = src && { ...src, traces: src.traces.map((t, i) => (sc.ch[i].on ? t : null)) };

    drawGrid();
    if (shown) sc.ch.forEach((c, i) => { if (shown.traces[i]) drawTrace(shown.traces[i], shown.npts, CH_COLOR[i]); });

    // cursors
    const cur = sc.cursor;
    if (cur.mode !== 'off') {
      g.strokeStyle = '#f0a040'; g.lineWidth = 1;
      const isSel = k => cur.sel === 'both' || cur.sel === String(k + 1);
      for (const k of [0, 1]) {
        g.setLineDash(isSel(k) ? [] : [4, 4]);
        g.beginPath();
        if (cur.mode === 'h') { const x = cur.h[k] * PX + 0.5; g.moveTo(x, 0); g.lineTo(x, H); }
        else { const y = yPix(cur.v[k]) + 0.5; g.moveTo(0, y); g.lineTo(W, y); }
        g.stroke();
      }
      g.setLineDash([]);
    }

    // trigger level line while it is being adjusted
    const trSrc = sc.trig.src, trY = yPix(acq.markers.trigLevel);
    if (performance.now() < ui.trigLineUntil) {
      g.strokeStyle = CH_COLOR[trSrc]; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(0, trY); g.lineTo(W, trY); g.stroke(); g.setLineDash([]);
    }
    // ground markers (left), trigger level (right), trigger position (top)
    acq.markers.ground.forEach((m, i) => { if (m !== null) marker(1, yPix(m), CH_COLOR[i], String(i + 1), 'right'); });
    marker(W - 1, trY, CH_COLOR[trSrc], '', 'left');
    const tx = (E.DIV_X / 2 - sc.hpos / sc.tdiv) * PX;
    g.fillStyle = '#ff9a2e';
    const txc = Math.max(6, Math.min(W - 6, tx));
    g.beginPath(); g.moveTo(txc - 6, 0); g.lineTo(txc + 6, 0); g.lineTo(txc, 8); g.closePath(); g.fill();

    // text parts
    const stat = $('#sc-trigstat');
    stat.textContent = acq.status;
    stat.className = `sc-trigstat st-${{ "Trig'd": 'trig', Auto: 'auto', 'Trig?': 'wait', Stop: 'stop' }[acq.status]}`;
    $('.sc-membar i').style.left = `${Math.max(0, Math.min(100, 50 - (sc.hpos / (sc.tdiv * 10)) * 50))}%`;
    $('#sc-st-ch').innerHTML = sc.ch.map((c, i) => (c.on
      ? `<span class="ch${i + 1}"><i>${i + 1}</i> ${COUPLING_SYM[c.coupling]} ${scaleLabel(c.vdiv, 'V')}${c.invert ? ' ↕' : ''}</span>` : '')).join(' ');
    $('#sc-st-h').textContent = `${scaleLabel(sc.tdiv, 's')} H ${hposLabel(sc.hpos)}`;
    $('#sc-st-trig').innerHTML = `<span class="ch${trSrc + 1}"><i>${trSrc + 1}</i></span> ${sc.trig.slope === 'rise' ? '↑' : '↓'} ${si(sc.trig.level, 'V')} DC`;
    $('#sc-freq').textContent = scopeFreq(acq.trigFreq);
    const cs = cur.src, curEl = $('#sc-cursor');
    curEl.className = `sc-cursor src${cs + 1}`;
    curEl.innerHTML = `<span class="csrc ch${cs + 1}"><i>${cs + 1}</i> CH${cs + 1}${sc.ch[cs].on ? '' : ' (off)'}</span>\n`
      + esc(cursorText(E.cursorReadout(b, shown ?? acq), sc.ch[cs].vdiv / 1000));
    $('#sc-cursor').style.display = cur.mode === 'off' ? 'none' : '';
    const meas = E.measureAll(b, shown ?? acq);
    const hiMeas = ui.popup?.group === 'remove' ? ui.popup.idx : -1;
    $('#sc-meas').innerHTML = meas.map((m, k) => (m.kind === 'Phase'
      ? `<span class="m ch${m.src + 1}${k === hiMeas ? ' hi' : ''}"><i>${m.src + 1}</i>→<i class="ch${m.src2 + 1}">${m.src2 + 1}</i> Phase ${fmtMeas(m)}</span>`
      : `<span class="m ch${m.src + 1}${k === hiMeas ? ' hi' : ''}"><i>${m.src + 1}</i> ${m.kind} ${fmtMeas(m)}</span>`)).join('');
    const msg = $('.sc-msg');
    msg.textContent = ui.msg;
    msg.style.display = ui.msg ? '' : 'none';
    ui.lastStatus = acq.status;

    clearTimeout(autoTimer);
    if (acq.status === 'Auto') autoTimer = setTimeout(invalidate, 90); // free-running trace keeps walking
  }

  // ------------------------------------------------------------------ menus / keys render
  function fill(btns, items) {
    btns.forEach((b, i) => {
      const k = items[i] ?? {};
      b.innerHTML = k.t ? `<span class="t">${k.t}</span>${k.v ? `<span class="v">${k.v}</span>` : ''}` : '';
      b.classList.toggle('on', !!k.on);
      b.classList.toggle('dis', !!k.disabled);
      b.disabled = !k.a || !!k.disabled;
    });
    return items.map(k => (k.disabled ? undefined : k.a));
  }

  function renderPopup() {
    const el = $('.sc-popup');
    if (!ui.popup) { el.style.display = 'none'; return; }
    el.style.display = '';
    if (ui.popup.group === 'remove') {
      el.innerHTML = '<div class="pt">Select Measurement</div>'
        + bench().scope.measure.map((m, i) => `<div class="pi${i === ui.popup.idx ? ' hi' : ''}" data-idx="${i}">${measName(m)}</div>`).join('')
        + '<div class="ph">VARIABLE to move, Select to remove (or click)</div>';
      for (const it of el.querySelectorAll('.pi')) it.addEventListener('click', () => { removeAt(Number(it.dataset.idx)); render(); });
      return;
    }
    el.innerHTML = `<div class="pt">${ui.popup.group} · Source1 CH${ui.measSrc[0] + 1}${ui.popup.group === 'Delay' ? ` · Source2 CH${ui.measSrc[1] + 1}` : ''}</div>`
      + GROUPS[ui.popup.group].map((n, i) => `<div class="pi${modelled(n) ? '' : ' dim'}${i === ui.popup.idx ? ' hi' : ''}" data-item="${n}">${n}</div>`).join('')
      + '<div class="ph">VARIABLE to move, Select to add (or click)</div>';
    for (const it of el.querySelectorAll('.pi')) it.addEventListener('click', () => { popupAdd(it.dataset.item); render(); });
  }

  function render() {
    const sc = bench().scope;
    // a channel menu for a channel that is now off closes
    if (ui.menu?.startsWith('ch') && !sc.ch[Number(ui.menu[2])].on) setMenu(null);
    if (ui.popup?.group === 'remove') {
      if (sc.measure.length === 0) ui.popup = null;
      else ui.popup.idx = Math.min(ui.popup.idx, sc.measure.length - 1);
    }
    bottomActions = fill(bottomBtns, bottomItems());
    sideActions = fill(sideBtns, sideItems());
    renderPopup();
    chKeys.forEach((k, i) => k.classList.toggle('lit', sc.ch[i].on));
    runKeys.run.classList.toggle('stop', sc.acq.state === 'stop');
    runKeys.single.classList.toggle('lit', sc.acq.state === 'single');
    fnKeys.cursor.classList.toggle('lit', sc.cursor.mode !== 'off');
    invalidate();
  }

  return {
    render,
    drawNow: () => { render(); draw(); },
    say,
    reset() { setMenu(null); ui.lastAcq = null; ui.undoScope = null; ui.measSrc = [0, 1]; render(); },
    ui,
  };
}
