// UNI-T UTG932E front panel: screen (CH1/CH2 tabs, parameter list, waveform view, six soft-key
// labels), Mode / Wave / Utility keys, knob + direction keys, keypad with "." and "+/-",
// CH1 / CH2 keys. Labels and menu paths follow learn/cache/junpro-responsi/notes/AFG.md.

import * as E from '../engine/index.js';
import { makeKnob, makeKey } from './knob.js';
import { groupFraction } from './format.js';

const WAVE_LABEL = { sine: 'Sine', square: 'Square', ramp: 'Ramp', dc: 'DC' };
const PARAMS = {
  sine: ['freq', 'amp', 'offset', 'phase'],
  square: ['freq', 'amp', 'offset', 'phase', 'duty'],
  ramp: ['freq', 'amp', 'offset', 'phase'],
  dc: ['offset'],
};
const PARAM_LABEL = { freq: 'Freq', amp: 'Amp', offset: 'Offset', phase: 'Phase', duty: 'Duty' };
const UNITS = {
  freq: [['MHz', 1e6], ['kHz', 1e3], ['Hz', 1], ['mHz', 1e-3], ['µHz', 1e-6]],
  amp: [['Vpp', 1], ['mVpp', 1e-3]],
  offset: [['V', 1], ['mV', 1e-3]],
  phase: [['°', 1]],
  duty: [['%', 1]],
};
// knob step = 10^exp (SI); direction keys move the edited digit
const STEP_RANGE = { freq: [-6, 7], amp: [-3, 1], offset: [-3, 0], phase: [-2, 2], duty: [-2, 1] };
const STEP_DEFAULT = { freq: 2, amp: -1, offset: -1, phase: 0, duty: 0 };

const WAVE_ICON = {
  sine: 'M1 8 C4 -2 7 -2 10 8 S16 18 19 8',
  square: 'M1 13 V3 H10 V13 H19 V3',
  ramp: 'M1 13 L19 3 V13',
  dc: 'M1 8 H19',
};
const icon = w => `<svg class="wave-icon" viewBox="0 0 20 16"><path d="${WAVE_ICON[w]}"/></svg>`;

function decimalsFor(v) {
  for (let d = 0; d <= 6; d++) if (Math.abs(v * 10 ** d - Math.round(v * 10 ** d)) < 1e-6) return d;
  return 6;
}

/** Display form of a parameter: { num (string, no grouping), unit, unitExp, group }. */
function display(param, v, stepExp) {
  if (param === 'freq') {
    const [name, m] = UNITS.freq.find(([, m]) => v >= m * (1 - 1e-12)) ?? UNITS.freq.at(-1);
    const x = v / m, intDigits = Math.max(1, Math.floor(Math.log10(x + 1e-12)) + 1);
    return { num: x.toFixed(Math.max(0, 9 - intDigits)), unit: name, unitExp: Math.round(Math.log10(m)), group: true };
  }
  if (param === 'phase') return { num: v.toFixed(Math.max(2, -stepExp)), unit: '°', unitExp: 0 };
  if (param === 'duty') return { num: v.toFixed(Math.max(2, -stepExp)), unit: '%', unitExp: 0 };
  const milli = Math.abs(v) < 1 - 1e-12;
  const unitExp = milli ? -3 : 0, x = v / 10 ** unitExp;
  const unit = param === 'amp' ? (milli ? 'mVpp' : 'Vpp') : (milli ? 'mV' : 'V');
  return { num: x.toFixed(Math.max(decimalsFor(x), unitExp - stepExp, milli ? 0 : 3)), unit, unitExp };
}

/** HTML of a value with the digit at 10^stepExp underlined (knob cursor). */
function valueHtml(param, v, stepExp, showCursor) {
  const d = display(param, v, stepExp);
  let s = d.num.replace('-', '');
  const neg = d.num.startsWith('-');
  const e = stepExp - d.unitExp;
  let dot = s.indexOf('.');
  if (dot < 0) dot = s.length;
  let pad = 0; // leading zeros added so the knob cursor has a digit to sit on (drawn dim)
  if (showCursor) {
    if (e >= 0) { while (dot - 1 - e < 0) { s = `0${s}`; dot++; pad++; } }
    else if (dot === s.length) { s += `.${'0'.repeat(-e)}`; }
    else if (s.length - dot - 1 < -e) { s += '0'.repeat(-e - (s.length - dot - 1)); }
  }
  const idx = e >= 0 ? dot - 1 - e : dot - e;
  let out = neg ? '-' : '', fracCount = 0;
  for (let i = 0; i < s.length; i++) {
    if (i > dot + 1 && d.group && fracCount % 3 === 0) out += ',';
    if (i > dot) fracCount++;
    const c = i < pad ? `<span class="dim">${s[i]}</span>` : s[i];
    out += showCursor && i === idx ? `<u>${c}</u>` : c;
  }
  return `${out} ${d.unit}`;
}

export function mountAfg(root, { store, act, actRnd }) {
  const ui = { page: 'waves', param: 'freq', entry: null, step: { ...STEP_DEFAULT }, chset: 0, msg: '', msgTimer: 0 };
  const bench = () => store.get().bench;
  const sel = () => bench().afg.sel;
  const curCh = () => bench().afg.ch[sel()];

  root.classList.add('afg');
  root.innerHTML = `
    <div class="panel-title"><b>UNI-T</b> UTG932E <span>Function/Arbitrary Waveform Generator · 30MHz 200MSa/s</span></div>
    <div class="afg-body">
      <div class="afg-screen">
        <div class="afg-tabs">
          <div class="afg-tab" data-tab="0"></div><div class="afg-tab" data-tab="1"></div>
        </div>
        <div class="afg-main">
          <div class="afg-params"></div>
          <div class="afg-view"><canvas width="260" height="150"></canvas><div class="afg-list"></div></div>
          <div class="afg-msg"></div>
        </div>
        <div class="afg-soft"></div>
      </div>
      <div class="afg-right">
        <div class="afg-fn"></div>
        <div class="afg-knob"></div>
        <div class="afg-arrows"></div>
        <div class="afg-pad"></div>
        <div class="afg-chkeys"></div>
      </div>
    </div>
    <div class="afg-bnc"><span>CH1 ⦿ → vin</span><span>CH2 ⦿</span><span class="dim">50Ω</span></div>`;

  const $ = s => root.querySelector(s);
  const softEl = $('.afg-soft'), paramsEl = $('.afg-params'), listEl = $('.afg-list'), canvas = $('.afg-view canvas');
  const msgEl = $('.afg-msg');
  const softBtns = [];
  let softActions = [];
  for (let i = 0; i < 6; i++) {
    const b = document.createElement('button');
    b.className = 'soft';
    b.dataset.key = `afg.soft${i + 1}`;
    b.addEventListener('click', () => { softActions[i]?.(); render(); });
    softEl.appendChild(b);
    softBtns.push(b);
  }

  const say = text => {
    ui.msg = text;
    clearTimeout(ui.msgTimer);
    ui.msgTimer = setTimeout(() => { ui.msg = ''; render(); }, 1800);
  };

  // --- keys --------------------------------------------------------------------------
  const fn = $('.afg-fn');
  fn.append(
    makeKey('afg.mode', 'Mode', () => { say('Modulation (Mode) is not modelled'); render(); }),
    makeKey('afg.wave', 'Wave', () => { ui.entry = null; ui.page = 'waves'; render(); }),
    makeKey('afg.utility', 'Utility', () => { ui.entry = null; ui.page = 'utility'; render(); }),
  );
  $('.afg-knob').append(makeKnob({ name: 'afg.knob', label: '', size: 'l', onTurn: n => { knob(n); render(); } }));
  $('.afg-arrows').append(
    makeKey('afg.left', '◀', () => { arrow(-1); render(); }),
    makeKey('afg.right', '▶', () => { arrow(1); render(); }),
  );
  const pad = $('.afg-pad');
  for (const k of ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '+/-']) {
    pad.append(makeKey(`afg.num.${k}`, k, () => { typeKey(k); render(); }, 'num'));
  }
  const chKeys = [0, 1].map(i => makeKey(`afg.ch${i + 1}`, `CH${i + 1}`, () => {
    ui.entry = null;
    act((b, rnd) => E.afgToggleOutput(b, i, rnd));
    fixParam();
    render();
  }, 'chkey'));
  $('.afg-chkeys').append(...chKeys);
  for (const t of root.querySelectorAll('.afg-tab')) {
    // convenience (not on the real instrument): click a tab to select that channel without toggling it
    t.addEventListener('click', () => { act(b => ({ ...b, afg: { ...b.afg, sel: Number(t.dataset.tab) } })); fixParam(); render(); });
  }

  function fixParam() {
    const list = PARAMS[curCh().wave];
    if (!list.includes(ui.param)) ui.param = list[0];
  }

  function setParam(param, value) {
    const i = sel(), before = bench();
    act((b, rnd) => E.afgSet(b, i, param, value, rnd));
    const got = bench().afg.ch[i][param];
    if (Math.abs(got - value) > 1e-9 * Math.max(1, Math.abs(value))) {
      const d = display(param, got, 0);
      say(`${PARAM_LABEL[param]} limited to ${d.group ? groupFraction(d.num) : d.num} ${d.unit}`);
    }
    return before !== bench();
  }

  /** Utility → CHn Setting → Load; says so when the new load's limits clamp Amp or Offset. */
  function setLoad(i, load) {
    const old = bench().afg.ch[i];
    act((b, rnd) => E.afgSet(b, i, 'load', load, rnd));
    const now = bench().afg.ch[i], notes = [];
    for (const p of ['amp', 'offset']) {
      if (Math.abs(now[p] - old[p]) > 1e-12) {
        const d = display(p, now[p], 0);
        notes.push(`${PARAM_LABEL[p]} limited to ${d.num} ${d.unit}`);
      }
    }
    if (notes.length) say(`Load ${load === 50 ? '50Ω' : 'HighZ'}: ${notes.join(', ')}`);
  }

  function typeKey(k) {
    if (!['waves', 'waves2', 'params'].includes(ui.page)) return;
    if (ui.entry === null) ui.entry = '';
    if (k === '+/-') ui.entry = ui.entry.startsWith('-') ? ui.entry.slice(1) : `-${ui.entry}`;
    else if (k === '.') { if (!ui.entry.includes('.')) ui.entry += ui.entry.replace('-', '') === '' ? '0.' : '.'; }
    else if (ui.entry.replace(/[-.]/g, '').length < 12) ui.entry += k;
  }

  function commit(mult) {
    const x = parseFloat(ui.entry);
    ui.entry = null;
    if (!Number.isFinite(x)) return;
    setParam(ui.param, x * mult);
  }

  function arrow(dir) {
    if (ui.entry !== null) {
      if (dir < 0) ui.entry = ui.entry.slice(0, -1); // left = backspace while typing
      return;
    }
    const [lo, hi] = STEP_RANGE[ui.param];
    ui.step[ui.param] = Math.min(hi, Math.max(lo, ui.step[ui.param] - dir));
  }

  function knob(n) {
    if (ui.entry !== null || !['waves', 'waves2', 'params'].includes(ui.page)) return;
    const p = ui.param, v = curCh()[p];
    setParam(p, v + n * 10 ** ui.step[p]);
  }

  // --- soft-key pages ----------------------------------------------------------------
  const chooseWave = (wave, page = 'params', param) => () => {
    ui.entry = null;
    if (wave) act((b, rnd) => E.afgSet(b, sel(), 'wave', wave, rnd));
    if (param) ui.param = param;
    fixParam();
    ui.page = page;
  };
  const inert = what => () => say(`${what} is not modelled`);

  function softKeys() {
    const ch = curCh(), afg = bench().afg;
    if (ui.entry !== null) {
      return UNITS[ui.param].map(([u, m]) => ({ label: u, action: () => commit(m) }));
    }
    switch (ui.page) {
      case 'waves':
        return [
          { label: 'Sine', icon: 'sine', on: ch.wave === 'sine', action: chooseWave('sine') },
          { label: 'Square', icon: 'square', on: ch.wave === 'square', action: chooseWave('square') },
          { label: 'Pulse', icon: 'square', action: chooseWave('square', 'params', 'duty') },
          { label: 'Ramp', icon: 'ramp', on: ch.wave === 'ramp', action: chooseWave('ramp') },
          { label: 'Arb', action: inert('Arb') },
          { label: 'Page<br>Down', action: () => { ui.page = 'waves2'; } },
        ];
      case 'waves2':
        return [
          { label: 'DC', icon: 'dc', on: ch.wave === 'dc', action: chooseWave('dc') },
          { label: 'Noise', action: inert('Noise') },
          {}, {}, {},
          { label: 'Page<br>Up', action: () => { ui.page = 'waves'; } },
        ];
      case 'params': {
        const keys = PARAMS[ch.wave].map(p => ({ label: PARAM_LABEL[p], on: ui.param === p, action: () => { ui.param = p; } }));
        while (keys.length < 6) keys.push({});
        return keys;
      }
      case 'utility':
        return [
          { label: 'CH1<br>Setting', action: () => { ui.chset = 0; ui.page = 'chset'; } },
          { label: 'CH2<br>Setting', action: () => { ui.chset = 1; ui.page = 'chset'; } },
          { label: 'System', action: () => { ui.page = 'system'; } },
          {}, {}, {},
        ];
      case 'chset': {
        const c = afg.ch[ui.chset], i = ui.chset;
        return [
          { label: 'Output', value: c.on ? 'On' : 'Off', action: () => act((b, rnd) => E.afgSet(b, i, 'on', !c.on, rnd)) },
          { label: 'Inversion', value: 'Off', action: inert('Inversion') },
          { label: 'Load', value: c.load === 50 ? '50Ω' : 'HighZ', action: () => setLoad(i, c.load === 50 ? 'highz' : 50) },
          { label: 'Amp Limit', value: 'Off', action: inert('Amp limit') },
          { label: 'Upper<br>Limit', action: inert('Upper limit') },
          { label: 'Lower<br>Limit', action: inert('Lower limit') },
        ];
      }
      case 'system':
        return [
          { label: 'Sync<br>Output', action: inert('Sync output') },
          { label: 'Phase<br>Sync', value: afg.phaseSync === 'sync' ? 'Sync' : 'Independent', action: () => act(b => ({ ...b, afg: { ...b.afg, phaseSync: b.afg.phaseSync === 'sync' ? 'independent' : 'sync' } })) },
          { label: 'Language', action: inert('Language') },
          { label: 'Beep', action: inert('Beep') },
          { label: 'Num<br>Format', action: inert('Num format') },
          { label: 'Page<br>Down', action: () => { ui.page = 'system2'; } },
        ];
      case 'system2':
        return [
          { label: 'Backlight', action: inert('Backlight') },
          { label: 'Screen<br>Lock', action: inert('Screen lock') },
          { label: 'Preset', action: () => { act((b, rnd) => E.afgPreset(b, rnd)); ui.page = 'waves'; ui.param = 'freq'; ui.step = { ...STEP_DEFAULT }; say('Preset: factory setting restored'); } },
          { label: 'Help', action: inert('Help') },
          { label: 'About', action: () => say('UTG932E (virtual bench)') },
          { label: 'Page<br>Up', action: () => { ui.page = 'system'; } },
        ];
      default:
        return [{}, {}, {}, {}, {}, {}];
    }
  }

  // --- render ------------------------------------------------------------------------
  function drawWave(ch, color) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    const mid = H / 2 + 8, A = H * 0.34;
    g.strokeStyle = '#666'; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(20, mid); g.lineTo(W - 20, mid); g.stroke();
    g.setLineDash([]);
    if (ch.wave !== 'dc') {
      g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(40, 14); g.lineTo(W - 40, 14); g.stroke();
      g.beginPath(); g.moveTo(40, 9); g.lineTo(40, 19); g.moveTo(W - 40, 9); g.lineTo(W - 40, 19); g.stroke();
    }
    const sig = E.waveSignal({ ...ch, freq: 1, amp: 2, offset: 0 });
    g.strokeStyle = color; g.lineWidth = 1.6; g.beginPath();
    const N = 200;
    for (let k = 0; k <= N; k++) {
      const v = ch.wave === 'dc' ? Math.sign(ch.offset) * 0.6 : E.evalSignal(sig, k / N);
      const x = 40 + (k / N) * (W - 80), y = mid - v * A;
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  }

  function render() {
    const afg = bench().afg, ch = curCh(), s = sel();
    for (const t of root.querySelectorAll('.afg-tab')) {
      const i = Number(t.dataset.tab), c = afg.ch[i];
      t.className = `afg-tab ch${i + 1}${i === s ? ' sel' : ''}`;
      t.innerHTML = `<b>CH${i + 1}</b><span class="tab-load">${c.load === 50 ? '50Ω' : 'HighZ'}</span>
        <span class="tab-state">${c.on ? icon(c.wave) : 'OFF'}</span>`;
    }
    chKeys.forEach((k, i) => k.classList.toggle('lit', afg.ch[i].on));

    const sysPage = ['utility', 'chset', 'system', 'system2'].includes(ui.page);
    paramsEl.innerHTML = PARAMS[ch.wave].map(p => {
      const selected = p === ui.param && !sysPage;
      let val;
      if (selected && ui.entry !== null) val = `${ui.entry}<span class="caret">_</span>`;
      else val = valueHtml(p, ch[p], ui.step[p], selected);
      return `<div class="prow${selected ? ' sel' : ''}"><span>${PARAM_LABEL[p]}</span><span class="pval">${val}</span></div>`;
    }).join('') + (ch.wave === 'ramp' ? '<div class="prow dim"><span>Symmetry</span><span class="pval">100.0 %</span></div>' : '');

    const color = s === 0 ? '#f2d43a' : '#3fd6e6';
    if (sysPage) {
      canvas.style.display = 'none';
      listEl.style.display = '';
      if (ui.page === 'chset') {
        const c = afg.ch[ui.chset];
        listEl.innerHTML = `<div class="ltitle">CH${ui.chset + 1} Setting</div>
          <div>Output<b>${c.on ? 'On' : 'Off'}</b></div><div>Inversion<b>Off</b></div>
          <div>Load<b>${c.load === 50 ? '50Ω' : 'HighZ'}</b></div><div>Amp Limit<b>Off</b></div>
          <div>Upper Limit<b>+10 V</b></div><div>Lower Limit<b>-10 V</b></div>`;
      } else if (ui.page === 'system' || ui.page === 'system2') {
        listEl.innerHTML = `<div class="ltitle">System</div>
          <div>Sync Output<b>Off</b></div><div>Phase Sync<b>${afg.phaseSync === 'sync' ? 'Sync' : 'Independent'}</b></div>
          <div>Language<b>English</b></div><div>Beep<b>On</b></div><div>Num Format<b>Comma</b></div>`;
      } else {
        listEl.innerHTML = '<div class="ltitle">Utility</div><div>CH1 Setting</div><div>CH2 Setting</div><div>System</div>';
      }
    } else {
      canvas.style.display = '';
      listEl.style.display = 'none';
      drawWave(ch, color);
    }
    root.style.setProperty('--chc', s === 0 ? '#c8321e' : '#1aa6b8');
    msgEl.textContent = ui.msg;
    msgEl.style.display = ui.msg ? '' : 'none';

    const keys = softKeys();
    softActions = keys.map(k => k.action);
    softBtns.forEach((b, i) => {
      const k = keys[i] ?? {};
      b.innerHTML = k.label ? `<span class="t">${k.label}</span>${k.icon ? icon(k.icon) : ''}${k.value ? `<span class="v">${k.value}</span>` : ''}` : '';
      b.classList.toggle('on', !!k.on);
      b.disabled = !k.action;
    });
  }

  return {
    render,
    reset() { Object.assign(ui, { page: 'waves', param: 'freq', entry: null, step: { ...STEP_DEFAULT }, msg: '' }); render(); },
    ui,
  };
}
