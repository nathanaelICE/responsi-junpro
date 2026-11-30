// Parsing of what the user types into the answer boxes. Pure; no DOM.
// Accepts Indonesian decimal commas ("0,5"), SI prefixes ("10k", "4k7", "1.2n", "2M"),
// scientific notation ("2e4") and trailing units ("rad/s", "Ω", "V", "%", "°").

const PREFIX = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, R: 1 };
const UNIT_TAIL = /\s*(rad\s*\/\s*s|rad\/det|rad|ohms?|Ω|hz|vpp|v|%|°|deg|x|kali)\s*$/i;

/** Clean user text: trim, unify minus, drop spaces, a leading ±, and trailing units. null for blank. */
function clean(text) {
  if (text === null || text === undefined) return null;
  let s = String(text).trim().replace(/−/g, '-').replace(/\s+/g, '');
  if (!s) return null;
  if (s.startsWith('±')) s = s.slice(1);
  s = s.replace(/^[≈~]/, ''); // "≈0" / "~0" = about zero
  for (let i = 0; i < 3; i++) s = s.replace(UNIT_TAIL, '');
  return s || null;
}

/** One reading of a string that already uses '.' as the only decimal point. */
function readPlain(s) {
  // 4k7 style (prefix letter as the decimal point)
  let m = s.match(/^([+-]?\d+)([pnuµμmkKMR])(\d+)$/);
  if (m) return Number(`${m[1]}.${m[3]}`) * PREFIX[m[2]];
  m = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([pnuµμmkKMR])?$/i);
  if (!m) return null;
  // "e" handled by the number group; a lone trailing letter is a prefix (case-sensitive: m vs M)
  const pre = s.slice(m[1].length);
  const v = Number(m[1]) * (pre ? PREFIX[pre] ?? NaN : 1);
  return Number.isFinite(v) ? v : null;
}

/**
 * Every sensible reading of user text, most likely (Indonesian) first; [] when unreadable.
 * Two readings only when a single separator is followed by exactly three digits:
 *   "10.000" → [10000, 10] (Indonesian digit grouping, or an English decimal point)
 *   "1,500"  → [1.5, 1500] (Indonesian decimal comma, or English digit grouping)
 * "1.000,5" / "1,000.5": the last separator is the decimal point. "1.000.000": grouping only.
 */
export function parseNums(text) {
  const s = clean(text);
  if (s === null) return [];
  const out = [];
  const add = v => { if (v !== null && !out.some(x => Math.abs(x - v) <= 1e-12 * Math.abs(v))) out.push(v); };
  const hasC = s.includes(','), hasD = s.includes('.');
  if (hasC && hasD) {
    add(readPlain(s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')));
    return out;
  }
  const sep = hasC ? ',' : hasD ? '.' : null;
  if (!sep) { add(readPlain(s)); return out; }
  const n = s.split(sep).length - 1;
  const grouped = (sep === '.' ? /^[+-]?[1-9]\d{0,2}(\.\d{3})+([pnuµμmkKMR])?$/ : /^[+-]?[1-9]\d{0,2}(,\d{3})+([pnuµμmkKMR])?$/).test(s);
  const asGroup = () => readPlain(s.split(sep).join(''));
  const asDecimal = () => (n === 1 ? readPlain(s.replace(sep, '.')) : null);
  if (grouped && n > 1) add(asGroup());
  else if (grouped) {
    if (sep === '.') { add(asGroup()); add(asDecimal()); } else { add(asDecimal()); add(asGroup()); }
  } else add(asDecimal());
  return out;
}

/** The most likely reading of user text, or null. '' → null. */
export const parseNum = text => parseNums(text)[0] ?? null;

/**
 * A list of resistor values: separated by spaces, ';', '/', '+', 'dan'/'and', or commas that are
 * not decimal commas (a decimal comma sits right after a digit and is followed by 1-2 digits and
 * then a prefix/unit/end, as in "4,7k").
 * Returns { values: number[] (most likely readings), cands: number[][] (all readings per token), bad: string[] }.
 */
export function parseList(text) {
  const s = String(text ?? '')
    .replace(/\b(dan|and)\b/gi, ' ')
    .replace(/(?<!\d),|,(?!\d{1,2}(?:[pnuµμmkKMRΩ]|ohm|\s|;|$))/g, ' ');
  const tokens = s.split(/[\s;/+&]+/).filter(Boolean);
  const values = [], cands = [], bad = [];
  for (const t of tokens) {
    const vs = parseNums(t).filter(v => v > 0);
    if (!vs.length) bad.push(t); else { values.push(vs[0]); cands.push(vs); }
  }
  return { values, cands, bad };
}

/** Engineering text for a value (used only for the user's own numbers and nominal parts). */
export function eng(v, unit = '') {
  if (v === null || !Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  const [d, p] = a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : a >= 1 || a === 0 ? [1, ''] : a >= 1e-3 ? [1e-3, 'm'] : a >= 1e-6 ? [1e-6, 'µ'] : [1e-9, 'n'];
  return `${+(v / d).toPrecision(3)} ${p}${unit}`.replace(/ $/, '');
}
