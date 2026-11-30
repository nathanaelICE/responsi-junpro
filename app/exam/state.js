// The checklist's slice of app state (`state.exam`): pure, JSON-serialisable helpers.
//
// exam = {
//   paper: 'A1',               // paper shown in the drawer
//   answers: { wc1: '…', … },  // typed text per field key (one flat object for all papers)
//   signed: { A1: { a: true } },// paraf: items that have ticked at least once (kept like an assistant's signature)
//   unlockAll: false,          // "buka semua": ignore the gating
//   kinds: { K1: { text: '9884', kind: 'product' } }, // K definition each K item matched
// }

import * as E from '../engine/index.js';
import { PAPER_IDS, prerequisites } from './papers.js';
import { check, paperIdOf } from './checks.js';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Fill defaults; tolerates `{}`, `undefined` and junk from an old localStorage. */
export function normalizeExam(exam) {
  const e = isObj(exam) ? exam : {};
  const answers = {};
  if (isObj(e.answers)) for (const [k, v] of Object.entries(e.answers)) if (typeof v === 'string') answers[k] = v;
  const signed = {};
  if (isObj(e.signed)) {
    for (const [p, items] of Object.entries(e.signed)) {
      if (PAPER_IDS.includes(p) && isObj(items)) signed[p] = Object.fromEntries(Object.keys(items).filter(k => items[k] === true).map(k => [k, true]));
    }
  }
  const kinds = {};
  if (isObj(e.kinds)) {
    for (const [k, r] of Object.entries(e.kinds)) {
      if (/^K[1-4]$/.test(k) && isObj(r) && typeof r.text === 'string' && ['gain', 'product', 'either'].includes(r.kind)) kinds[k] = { text: r.text, kind: r.kind };
    }
  }
  return {
    paper: PAPER_IDS.includes(paperIdOf(e.paper)) ? paperIdOf(e.paper) : PAPER_IDS[0],
    answers, signed, unlockAll: e.unlockAll === true, kinds,
  };
}

/** The answers as check() wants them: typed text plus the recorded K definitions (`_kinds`). */
export const checkAnswers = exam => ({ ...exam.answers, _kinds: exam.kinds });

/**
 * Record which K definition each ticked K item matched ({ K1: { text, kind } }), so later papers
 * compare definitions by what was matched rather than by size. Same object when nothing changes.
 */
export function recordKinds(exam, items) {
  let kinds = exam.kinds;
  for (const it of items) {
    if (!it.ok || !it.kKey || !it.kind) continue;
    const text = exam.answers[it.kKey] ?? '';
    const r = kinds[it.kKey];
    if (r && r.text === text && r.kind === it.kind) continue;
    kinds = { ...kinds, [it.kKey]: { text, kind: it.kind } };
  }
  return kinds === exam.kinds ? exam : { ...exam, kinds };
}

/** Item ids of a paper (the list's shape does not depend on the bench, so a default bench is enough). */
const IDS = new Map();
export function itemIds(paperId) {
  if (!IDS.has(paperId)) IDS.set(paperId, check(paperId, E.defaultBench(() => 0.5), {}).map(it => it.id));
  return IDS.get(paperId);
}

/** A paper is complete when every one of its items has been signed (paraf). */
export const isComplete = (exam, paperId) => {
  const s = exam.signed[paperId] ?? {};
  return itemIds(paperId).every(id => s[id]);
};

/**
 * Unlocked: "buka semua", or every prerequisite complete (the earlier papers on the main line, plus
 * earlier papers on the same track: RLC needs A1–A4; B and C do not wait for RLC).
 */
export function isUnlocked(exam, paperId) {
  if (exam.unlockAll) return true;
  return prerequisites(paperId).every(p => isComplete(exam, p));
}
/** The first prerequisite of a paper that is not complete yet, or null. */
export const blockingPaper = (exam, paperId) => prerequisites(paperId).find(p => !isComplete(exam, p)) ?? null;

/** Add paraf for items that are ok now. Returns the same object when nothing new. */
export function latch(exam, paperId, items) {
  const s = exam.signed[paperId] ?? {};
  const fresh = items.filter(it => it.ok && !s[it.id] && it.id !== 'error');
  if (!fresh.length) return exam;
  return { ...exam, signed: { ...exam.signed, [paperId]: { ...s, ...Object.fromEntries(fresh.map(it => [it.id, true])) } } };
}

export const setAnswer = (exam, key, value) => ({ ...exam, answers: { ...exam.answers, [key]: String(value) } });
export const setPaper = (exam, paperId) => ({ ...exam, paper: paperIdOf(paperId) ?? exam.paper });
export const setUnlockAll = (exam, on) => ({ ...exam, unlockAll: !!on });
export const clearSigned = (exam, paperId) => {
  const signed = { ...exam.signed };
  delete signed[paperId];
  return { ...exam, signed };
};

/**
 * "New kit": redraw every component's hidden actual value, and drop the paraf of the RLC, B and C
 * papers (their measured numbers belonged to the old parts). Typed answers are kept.
 */
export function newKit(state, rnd = Math.random) {
  const exam = normalizeExam(state.exam);
  const signed = Object.fromEntries(Object.entries(exam.signed).filter(([p]) => p.startsWith('A')));
  return { ...state, bench: E.redrawKit(state.bench, rnd), exam: { ...exam, signed } };
}
