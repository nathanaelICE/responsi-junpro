// Bench strip: circuit block between AFG CH1 (vin) and vout, its schematic, nominal component
// pickers, LM741 supply rails, inductor load, and where each scope probe is clipped (+ x1/x10).
// Nominal values only: actual (toleranced) values and any computed cutoff are never shown.

import * as E from '../engine/index.js';
import { partLabel } from './format.js';

const TYPE_LABEL = {
  none: 'No circuit (vout = vin)',
  rc_lpf: 'Passive RC low-pass (R1 series, C to ground)',
  rc_hpf: 'Passive RC high-pass (C series, R1 to ground)',
  active_buffer: 'Active: RC low-pass + LM741 follower',
  active_divider: 'Active: R1, C ∥ R2 + LM741 follower',
  active_noninv: 'Active: RC low-pass + LM741 non-inverting (Rf, Rg)',
  active_inv: 'Active: LM741 inverting, Rf ∥ C feedback',
};
const NODE_LABEL = {
  afg1: 'AFG CH1 output (= vin)',
  afg2: 'AFG CH2 output',
  vin: 'vin (circuit input)',
  vout: 'vout (circuit output)',
  gnd: 'GND / not connected',
};
const RAIL_PRESETS = [[5, -5], [12, -12], [2.5, -2.5], [5, 0]];
// [L (H), winding r (Ω), label]. 5.6 µH per the lead (kit Unit 4); r = 0.5 Ω is a guess for such a small part.
const L_PRESETS = [[5.6e-6, 0.5, '5.6 µH (kit Unit 4)'], [10e-3, 25, '10 mH']];

// ---------------------------------------------------------------- schematic primitives
const ln = (pts, cls = '') => `<polyline class="w ${cls}" points="${pts.map(p => p.join(',')).join(' ')}"/>`;
const dot = (x, y) => `<circle class="dot" cx="${x}" cy="${y}" r="2.6"/>`;
const txt = (x, y, s, cls = '', anchor = 'middle') => `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${s}</text>`;
function body(x1, y1, x2, y2, len, draw) {
  const L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L;
  const a = [(x1 + x2) / 2 - (ux * len) / 2, (y1 + y2) / 2 - (uy * len) / 2];
  const b = [(x1 + x2) / 2 + (ux * len) / 2, (y1 + y2) / 2 + (uy * len) / 2];
  return ln([[x1, y1], a]) + ln([b, [x2, y2]]) + draw(a, ux, uy, -uy, ux);
}
const res = (x1, y1, x2, y2) => body(x1, y1, x2, y2, 36, (a, ux, uy, px, py) => {
  const pts = [a];
  for (let i = 1; i <= 6; i++) {
    const s = i * 6 - 3, k = i % 2 ? 5 : -5;
    pts.push([a[0] + ux * s + px * k, a[1] + uy * s + py * k]);
  }
  pts.push([a[0] + ux * 36, a[1] + uy * 36]);
  return ln(pts, 'part');
});
const cap = (x1, y1, x2, y2) => body(x1, y1, x2, y2, 7, (a, ux, uy, px, py) => {
  const b = [a[0] + ux * 7, a[1] + uy * 7], h = 10;
  return ln([[a[0] - px * h, a[1] - py * h], [a[0] + px * h, a[1] + py * h]], 'part plate')
    + ln([[b[0] - px * h, b[1] - py * h], [b[0] + px * h, b[1] + py * h]], 'part plate');
});
const ind = (x, y1, y2) => body(x, y1, x, y2, 32, a => {
  let d = `M${a[0]},${a[1]}`;
  for (let i = 0; i < 4; i++) d += ` a5,4 0 0 1 0,8`;
  return `<path class="w part" d="${d}"/>`;
});
const gnd = (x, y) => ln([[x - 9, y], [x + 9, y]]) + ln([[x - 6, y + 4], [x + 6, y + 4]]) + ln([[x - 3, y + 8], [x + 3, y + 8]]);
function opamp(x, y, topSign, rails) {
  return `<polygon class="w part" points="${x},${y - 28} ${x},${y + 28} ${x + 55},${y}"/>`
    + txt(x + 7, y - 9, topSign, 'pin', 'start') + txt(x + 7, y + 15, topSign === '+' ? '−' : '+', 'pin', 'start')
    + txt(x + 22, y + 4, 'LM741', 'small', 'middle')
    + ln([[x + 25, y - 14], [x + 25, y - 30]]) + txt(x + 31, y - 30, `${fmtV(rails.vpos)}`, 'small', 'start')
    + ln([[x + 25, y + 14], [x + 25, y + 30]]) + txt(x + 31, y + 36, `${fmtV(rails.vneg)}`, 'small', 'start');
}
const fmtV = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} V`;
const src = (x, y) => `<circle class="w part" cx="${x}" cy="${y}" r="13"/><path class="w part" d="M${x - 7},${y} q3.5,-7 7,0 t7,0"/>`;

/** SVG for the chosen circuit; returns { svg, nodes: {vin:[x,y], vout:[x,y]} }. */
function schematic(circuit) {
  const { type, parts, load, rails } = circuit;
  const nom = n => (n === 'C' ? partLabel(parts.C.nom, 'F') : partLabel(parts[n].nom, 'Ω').replace(' ', ''));
  const lbl = (x, y, n, anchor = 'middle') => txt(x, y, `${n} ${nom(n)}`, 'plabel', anchor);
  const Y = 70;
  let s = src(30, Y) + ln([[30, Y + 13], [30, 140]]) + gnd(30, 140) + txt(30, Y - 20, 'AFG CH1', 'small') + ln([[43, Y], [80, Y]]);
  let vout;
  switch (type) {
    case 'none':
      s += ln([[80, Y], [260, Y]]);
      vout = [260, Y];
      break;
    case 'rc_lpf':
      s += res(80, Y, 180, Y) + lbl(130, Y - 14, 'R1') + dot(200, Y) + ln([[180, Y], [260, Y]])
        + cap(200, Y, 200, 140) + gnd(200, 140) + lbl(212, 108, 'C', 'start');
      vout = [260, Y];
      break;
    case 'rc_hpf':
      s += cap(80, Y, 180, Y) + lbl(130, Y - 16, 'C') + dot(200, Y) + ln([[180, Y], [260, Y]])
        + res(200, Y, 200, 140) + gnd(200, 140) + lbl(212, 108, 'R1', 'start');
      vout = [260, Y];
      break;
    case 'active_buffer':
    case 'active_divider':
    case 'active_noninv': {
      s += res(80, Y, 150, Y) + lbl(115, Y - 14, 'R1') + dot(150, Y) + cap(150, Y, 150, 140) + gnd(150, 140)
        + lbl(136, 110, 'C', 'end') + ln([[150, Y], [250, Y]]);
      if (type === 'active_divider') s += dot(195, Y) + res(195, Y, 195, 140) + gnd(195, 140) + lbl(205, 110, 'R2', 'start');
      // op-amp: + on top (from the filter), − below, out at (305, 80)
      s += opamp(250, 80, '+', rails) + ln([[305, 80], [370, 80]]) + dot(320, 80);
      if (type === 'active_noninv') {
        s += ln([[250, 94], [235, 94], [235, 135]]) + dot(235, 135) + res(235, 135, 320, 135) + txt(278, 152, `Rf ${nom('Rf')}`, 'plabel')
          + ln([[320, 135], [320, 80]]) + res(235, 135, 235, 175) + gnd(235, 175) + lbl(225, 165, 'Rg', 'end');
      } else {
        s += ln([[250, 94], [235, 94], [235, 125], [320, 125], [320, 80]]);
      }
      vout = [370, 80];
      break;
    }
    case 'active_inv': {
      // − on top (from R1), + below to ground, Rf ∥ C above
      s += res(80, Y, 180, Y) + lbl(130, Y - 14, 'R1') + ln([[180, Y], [230, Y], [250, Y]]) + dot(230, Y)
        + opamp(250, 84, '−', rails) + ln([[250, 98], [240, 98], [240, 140]]) + gnd(240, 140)
        + ln([[230, Y], [230, 18]]) + res(230, 18, 320, 18) + txt(275, 12, `Rf ${nom('Rf')}`, 'plabel')
        + dot(230, 40) + dot(320, 40) + cap(230, 40, 320, 40) + txt(224, 44, `C ${nom('C')}`, 'plabel', 'end')
        + ln([[320, 18], [320, 84]]) + ln([[305, 84], [370, 84]]) + dot(320, 84);
      vout = [370, 84];
      break;
    }
    default:
      break;
  }
  s += dot(80, Y) + txt(80, Y + 18, 'vin', 'node') + dot(...vout) + txt(vout[0], vout[1] - 10, 'vout', 'node');
  if (load.on) {
    const x = vout[0] + 55;
    s += ln([vout, [x, vout[1]], [x, vout[1] + 8]]) + ind(x, vout[1] + 8, vout[1] + 60)
      + res(x, vout[1] + 60, x, vout[1] + 100) + gnd(x, vout[1] + 100)
      + txt(x + 10, vout[1] + 38, `L ${partLabel(load.L, 'H')}`, 'plabel', 'start')
      + txt(x + 10, vout[1] + 84, `r ${partLabel(load.r, 'Ω')}`, 'plabel', 'start');
  } else {
    s += ln([vout, [vout[0] + 30, vout[1]]]) + `<circle class="w" cx="${vout[0] + 34}" cy="${vout[1]}" r="4"/>`;
  }
  return { svg: s, nodes: { vin: [80, Y], afg1: [80, Y], vout } };
}

function probeTags(nodes, probes) {
  let s = '';
  const used = {};
  probes.forEach((p, i) => {
    if (p.node === 'gnd') return;
    if (p.node === 'afg2') {
      s += `<g class="ptag ch${i + 1}"><text x="${470}" y="${150 + i * 14}" text-anchor="end">CH${i + 1} probe on AFG CH2 (x${p.sw})</text></g>`;
      return;
    }
    if (!nodes[p.node]) return;
    const [x, y] = nodes[p.node];
    const k = used[`${x},${y}`] = (used[`${x},${y}`] ?? 0) + 1;
    const ty = y - 26 - (k - 1) * 16;
    s += `<g class="ptag ch${i + 1}"><line x1="${x}" y1="${y}" x2="${x}" y2="${ty + 4}"/><rect x="${x - 22}" y="${ty - 10}" width="44" height="13" rx="3"/>`
      + `<text x="${x}" y="${ty}" text-anchor="middle">CH${i + 1} x${p.sw}</text></g>`;
  });
  return s;
}

// ---------------------------------------------------------------- panel
export function mountBench(root, { store, act }) {
  const bench = () => store.get().bench;
  root.classList.add('bench');
  root.innerHTML = `
    <div class="panel-title"><b>Bench</b> circuit block + probes <span>nominal values only</span></div>
    <div class="bench-grid">
      <div class="bench-left">
        <label class="row">Circuit <select data-ctl="type">${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <svg class="schem" viewBox="0 0 480 185" preserveAspectRatio="xMinYMin meet"></svg>
      </div>
      <div class="bench-right">
        <fieldset class="parts"><legend>Components (kit)</legend><div class="parts-list"></div></fieldset>
        <fieldset class="rails"><legend>LM741 supply (pin 7 V+, pin 4 V−)</legend>
          <label>V+ <input type="number" step="0.5" data-ctl="vpos"> V</label>
          <label>V− <input type="number" step="0.5" data-ctl="vneg"> V</label>
          <div class="presets">${RAIL_PRESETS.map(([p, n]) => `<button data-rails="${p},${n}">${n === -p ? `±${p}` : `+${p}/${n}`} V</button>`).join('')}</div>
        </fieldset>
        <fieldset class="load"><legend><label><input type="checkbox" data-ctl="load-on"> Inductor load on vout</label></legend>
          <label>L <input type="number" min="0" step="any" data-ctl="L"> <select data-ctl="L-unit"><option value="1e-6">µH</option><option value="1e-3">mH</option><option value="1">H</option></select></label>
          <label>r <input type="number" min="0" step="any" data-ctl="r"> Ω</label>
          <div class="presets">${L_PRESETS.map(([v, r, t]) => `<button data-lpreset="${v},${r}" title="L ${partLabel(v, 'H')}, r ${r} Ω">${t}</button>`).join('')}</div>
        </fieldset>
        <fieldset class="probes"><legend>Scope probes</legend>
          ${[0, 1].map(i => `<div class="probe-row ch${i + 1}"><span class="ptitle">CH${i + 1} probe</span>
            <select data-ctl="node${i}">${E.NODES.map(n => `<option value="${n}">${NODE_LABEL[n]}</option>`).join('')}</select>
            <button class="sw" data-key="bench.sw${i}" data-ctl="sw${i}"><span>x1</span><span>x10</span></button></div>`).join('')}
        </fieldset>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const svg = $('.schem'), partsList = $('.parts-list');

  $('[data-ctl=type]').addEventListener('change', e => act(b => ({ ...b, circuit: { ...b.circuit, type: e.target.value } })));
  const setRails = (vpos, vneg) => act(b => ({ ...b, circuit: { ...b.circuit, rails: { vpos, vneg } } }));
  $('[data-ctl=vpos]').addEventListener('change', e => { const v = Number(e.target.value); if (Number.isFinite(v)) setRails(v, bench().circuit.rails.vneg); });
  $('[data-ctl=vneg]').addEventListener('change', e => { const v = Number(e.target.value); if (Number.isFinite(v)) setRails(bench().circuit.rails.vpos, v); });
  for (const b of root.querySelectorAll('[data-rails]')) b.addEventListener('click', () => setRails(...b.dataset.rails.split(',').map(Number)));

  const setLoad = patch => act(b => ({ ...b, circuit: { ...b.circuit, load: { ...b.circuit.load, ...patch } } }));
  $('[data-ctl=load-on]').addEventListener('change', e => setLoad({ on: e.target.checked }));
  const lUnit = $('[data-ctl=L-unit]');
  $('[data-ctl=L]').addEventListener('change', e => { const v = Number(e.target.value); if (v > 0) setLoad({ L: v * Number(lUnit.value) }); });
  lUnit.addEventListener('change', () => { const v = Number($('[data-ctl=L]').value); if (v > 0) setLoad({ L: v * Number(lUnit.value) }); });
  $('[data-ctl=r]').addEventListener('change', e => { const v = Number(e.target.value); if (v >= 0) setLoad({ r: v }); });
  for (const b of root.querySelectorAll('[data-lpreset]')) {
    b.addEventListener('click', () => { const [L, r] = b.dataset.lpreset.split(',').map(Number); setLoad({ L, r }); });
  }

  const setProbe = (i, patch) => act(b => ({ ...b, probes: b.probes.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  for (const i of [0, 1]) {
    $(`[data-ctl=node${i}]`).addEventListener('change', e => setProbe(i, { node: e.target.value }));
    $(`[data-ctl=sw${i}]`).addEventListener('click', () => setProbe(i, { sw: bench().probes[i].sw === 10 ? 1 : 10 }));
  }

  partsList.addEventListener('change', e => {
    const name = e.target.dataset.part;
    if (name) act((b, rnd) => E.setPart(b, name, Number(e.target.value), rnd));
  });

  let lastParts = '';
  function render() {
    const { circuit, probes } = bench();
    const active = E.isActive(circuit.type);
    const setVal = (sel, v) => { const el = $(sel); if (document.activeElement !== el && el.value !== String(v)) el.value = v; };
    setVal('[data-ctl=type]', circuit.type);

    const used = E.CIRCUIT_TYPES[circuit.type];
    const key = `${circuit.type}|${used.map(n => circuit.parts[n].nom).join(',')}`;
    if (key !== lastParts) {
      lastParts = key;
      partsList.innerHTML = used.length === 0 ? '<div class="dim">No components in this block.</div>' : used.map(n => {
        const kit = n === 'C' ? E.KIT_C : E.KIT_R, unit = n === 'C' ? 'F' : 'Ω';
        return `<label>${n} <select data-part="${n}">${kit.map(v => `<option value="${v}"${Math.abs(v - circuit.parts[n].nom) < 1e-9 * v ? ' selected' : ''}>${partLabel(v, unit)}</option>`).join('')}</select></label>`;
      }).join('');
    }
    $('.rails').style.display = active ? '' : 'none';
    setVal('[data-ctl=vpos]', circuit.rails.vpos);
    setVal('[data-ctl=vneg]', circuit.rails.vneg);

    $('[data-ctl=load-on]').checked = circuit.load.on;
    const L = circuit.load.L, unit = L >= 1 ? 1 : L >= 1e-3 ? 1e-3 : 1e-6;
    if (document.activeElement !== $('[data-ctl=L]') && document.activeElement !== lUnit) {
      lUnit.value = String(unit === 1 ? '1' : unit === 1e-3 ? '1e-3' : '1e-6');
      $('[data-ctl=L]').value = Number((L / unit).toPrecision(6));
    }
    setVal('[data-ctl=r]', circuit.load.r);

    probes.forEach((p, i) => {
      setVal(`[data-ctl=node${i}]`, p.node);
      $(`[data-ctl=sw${i}]`).classList.toggle('x10', p.sw === 10);
    });

    const sch = schematic(circuit);
    svg.innerHTML = sch.svg + probeTags(sch.nodes, probes);
  }
  return { render };
}
