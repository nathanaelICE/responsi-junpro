// Exam checklist (task M3). Pure checkers + the drawer UI.
//   check(paperId, bench, answers) → [{ id, label, ok, reason }]   (pure, runs under Node)
//   mountChecklist(el, store)                                         (browser; renders into <aside id="checklist">)
export { check, paperIdOf, offBy, degOff, kKind, kindOf, TOL } from './checks.js';
export { PAPERS, PAPER_IDS, SECTIONS, paperById, prerequisites } from './papers.js';
export { parseNum, parseNums, parseList } from './parse.js';
export {
  normalizeExam, latch, recordKinds, checkAnswers, isComplete, isUnlocked, itemIds, setAnswer, setPaper, setUnlockAll, clearSigned, newKit,
  blockingPaper,
} from './state.js';
export { mountChecklist } from './ui.js';
