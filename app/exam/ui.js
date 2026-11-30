// The checklist drawer (browser only). mountChecklist(el, store) renders into <aside id="checklist">.
// The page positions the drawer; this file only styles its contents (checklist.css).

import { PAPERS, SECTIONS, paperById } from './papers.js';
import { check } from './checks.js';
import { parseNums, parseList } from './parse.js';
import { normalizeExam, latch, setAnswer, setPaper, setUnlockAll, clearSigned, newKit, isUnlocked, isComplete, checkAnswers, recordKinds, blockingPaper } from './state.js';

const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return n;
};

function addStylesheet() {
  if (document.querySelector('link[data-checklist-css]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('./checklist.css', import.meta.url).href;
  l.dataset.checklistCss = '';
  document.head.append(l);
}

const paperTitle = p => p.title ?? p.id;
const show = v => String(+v.toPrecision(6));
/** How a typed number was read ("dibaca: 10000 atau 10"), so "10.000" is never silently 10. */
function readText(key, text) {
  if (!String(text).trim()) return '';
  if (key === 'res') {
    const { cands, bad } = parseList(text);
    return bad.length ? `tidak terbaca: ${bad.join(', ')}` : `dibaca: ${cands.map(vs => vs.map(show).join('/')).join(', ')} Ω`;
  }
  const vs = parseNums(text);
  return vs.length ? `dibaca: ${vs.map(show).join(' atau ')}` : 'tidak terbaca sebagai angka';
}

/**
 * Render the checklist into `el` and keep it in sync with `store` ({ get, set, update, subscribe }).
 * Returns { destroy }. Re-renders on store changes (once per animation frame) without replacing
 * the answer inputs, so a focused box keeps its caret.
 */
export function mountChecklist(el, store) {
  addStylesheet();
  const updateExam = fn => store.update(s => ({ ...s, exam: fn(normalizeExam(s?.exam)) }));

  const root = h('div', { class: 'xl' });
  el.replaceChildren(root);
  const unlock = h('input', { type: 'checkbox', onchange: e => updateExam(x => setUnlockAll(x, e.target.checked)) });
  const head = h('header', { class: 'xl-head' },
    h('h2', { text: 'Lembar Penilaian Responsi' }),
    h('div', { class: 'xl-tools' },
      h('label', { class: 'xl-unlock', title: 'Unlock every paper (practice without the gating)' }, unlock, ' buka semua'),
      h('button', { type: 'button', class: 'xl-btn', title: 'Redraw the hidden component tolerances (clears the RLC, B and C paraf)',
        onclick: () => store.update(s => newKit(s)) }, 'New kit')));
  const tabs = h('nav', { class: 'xl-tabs' });
  const tabBtn = new Map();
  for (const p of PAPERS) {
    const b = h('button', { type: 'button', class: 'xl-tab', onclick: () => updateExam(x => setPaper(x, p.id)) }, paperTitle(p));
    tabBtn.set(p.id, b);
    tabs.append(b);
  }
  const body = h('section', { class: 'xl-paper' });
  root.append(head, tabs, body);

  let built = null;           // `${paper}|${unlocked}` of the current body
  let inputs = new Map();     // field key → input/textarea
  let reads = new Map();      // field key → "dibaca: …" span (how the number was read)
  let list = null, status = null, nextBtn = null;

  function buildPaper(p, unlocked, exam) {
    inputs = new Map();
    reads = new Map();
    const idx = PAPERS.indexOf(p);
    const kids = [
      h('h3', { class: 'xl-section', text: SECTIONS[p.section] }),
      h('div', { class: 'xl-meta' }, `No ${p.no} · ${p.poin} poin`),
      p.input ? h('p', { class: 'xl-given', text: p.input }) : null,
      h('div', { class: 'xl-tugas' }, ...p.tugas.map(t => h('p', { text: t }))),
      p.note ? h('p', { class: 'xl-note', text: p.note }) : null,
    ];
    if (p.fields.length) {
      const fs = h('div', { class: 'xl-fields' });
      for (const f of p.fields) {
        const id = `xl-f-${f.key}`;
        const inp = f.text
          ? h('textarea', { id, rows: 2, disabled: !unlocked })
          : h('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', disabled: !unlocked });
        inp.value = exam.answers[f.key] ?? '';
        inp.addEventListener('input', () => updateExam(x => setAnswer(x, f.key, inp.value)));
        inputs.set(f.key, inp);
        const read = f.text ? null : h('span', { class: 'xl-read' });
        if (read) reads.set(f.key, read);
        fs.append(h('label', { class: 'xl-field', for: id, title: f.hint ?? '' },
          h('span', { class: 'xl-flabel', text: f.label }), inp, read,
          f.hint ? h('span', { class: 'xl-hint', text: f.hint }) : null));
      }
      kids.push(fs);
    }
    if (!unlocked) {
      const prev = paperById(blockingPaper(exam, p.id)) ?? PAPERS[idx - 1];
      kids.push(h('p', { class: 'xl-locked', text: `Terkunci: selesaikan ${paperTitle(prev)} dulu (or tick "buka semua").` }));
      list = null; status = null; nextBtn = null;
    } else {
      list = h('ul', { class: 'xl-items' });
      status = h('p', { class: 'xl-status' });
      const next = PAPERS[idx + 1];
      nextBtn = next ? h('button', { type: 'button', class: 'xl-btn xl-next', hidden: true, onclick: () => updateExam(x => setPaper(x, next.id)) }, `Lanjut ke ${paperTitle(next)} →`) : null;
      kids.push(h('h4', { class: 'xl-paraf', text: 'Paraf' }), list, status,
        h('div', { class: 'xl-foot' },
          h('button', { type: 'button', class: 'xl-btn', title: 'Remove the paraf of this paper and earn them again',
            onclick: () => updateExam(x => clearSigned(x, p.id)) }, 'Hapus paraf'),
          nextBtn));
    }
    body.replaceChildren(...kids.filter(Boolean));
  }

  function renderItems(items, signed) {
    list.replaceChildren(...items.map(it => {
      const state = it.ok ? 'ok' : signed[it.id] ? 'signed' : 'bad';
      const mark = { ok: '✓', signed: '✓', bad: '✗' }[state];
      return h('li', { class: `xl-item xl-${state}` },
        h('span', { class: 'xl-mark', 'aria-label': state, text: mark }),
        h('div', { class: 'xl-itext' },
          h('span', { class: 'xl-ilabel', text: it.label }),
          state === 'signed' ? h('span', { class: 'xl-tag', text: 'paraf' }) : null,
          it.reason ? h('span', { class: 'xl-reason', text: it.reason }) : null));
    }));
  }

  function render() {
    const st = store.get() ?? {};
    const exam = normalizeExam(st.exam);
    const p = paperById(exam.paper);
    const unlocked = isUnlocked(exam, p.id);
    unlock.checked = exam.unlockAll;
    for (const q of PAPERS) {
      const b = tabBtn.get(q.id);
      b.classList.toggle('xl-current', q.id === p.id);
      b.classList.toggle('xl-done', isComplete(exam, q.id));
      const open = isUnlocked(exam, q.id);
      b.classList.toggle('xl-lockedtab', !open);
      b.title = open ? '' : 'Terkunci';
    }
    const key = `${p.id}|${unlocked}`;
    if (key !== built) { buildPaper(p, unlocked, exam); built = key; }
    for (const [k, inp] of inputs) {
      const v = exam.answers[k] ?? '';
      if (document.activeElement !== inp && inp.value !== v) inp.value = v;
      const r = reads.get(k);
      if (r) r.textContent = readText(k, v);
    }
    if (!unlocked || !list) return;
    if (!st.bench) { list.replaceChildren(h('li', { class: 'xl-item xl-bad', text: 'No bench state yet.' })); return; }
    const items = check(p.id, st.bench, checkAnswers(exam));
    const latched = recordKinds(latch(exam, p.id, items), items);
    renderItems(items, latched.signed[p.id] ?? {});
    const done = isComplete(latched, p.id);
    status.textContent = done ? `Selesai: semua paraf ${paperTitle(p)} sudah didapat.` : `${items.filter(i => i.ok).length}/${items.length} item OK sekarang.`;
    status.classList.toggle('xl-complete', done);
    if (nextBtn) nextBtn.hidden = !done;
    if (latched !== exam) updateExam(x => recordKinds(latch(x, p.id, items), items));
  }

  let pending = false;
  const raf = globalThis.requestAnimationFrame?.bind(globalThis) ?? (f => setTimeout(f, 16));
  const schedule = () => {
    if (pending) return;
    pending = true;
    raf(() => { pending = false; render(); });
  };
  const unsubscribe = store.subscribe(schedule);
  render();
  return { destroy() { unsubscribe?.(); el.replaceChildren(); } };
}
