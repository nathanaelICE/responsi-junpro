// Parsing of what the user types into the answer boxes. Pure; no DOM.
// Accepts Indonesian decimal commas ("0,5"), SI prefixes ("10k", "4k7", "1.2n", "2M"),
// scientific notation ("2e4") and trailing units ("rad/s", "Ω", "V", "%", "°").

const PREFIX = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, R: 1 };
const UNIT_TAIL = /\s*(rad\s*\/\s*s|rad\/det|rad|ohms?|Ω|hz|vpp|v|%|°|deg|x|kali)\s*$/i;

/** One number from user text, or null when it cannot be read. '' → null. */
export function parseNum(text) {
  if (text === null || text === undefined) return null;
  let s = String(text).trim().replace(/−/g, '-').replace(/\s+/g, '');
  if (!s) return null;
  if (s.startsWith('±')) s = s.slice(1);
  for (let i = 0; i < 3; i++) s = s.replace(UNIT_TAIL, '');
  // Both separators: the last one is the decimal point ("1.000,5" Indonesian, "1,000.5" English).
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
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
 * A list of resistor values: separated by spaces, ';', '/', '+', 'dan'/'and', or commas that are
 * not decimal commas (a decimal comma sits right after a digit and is followed by 1-2 digits and
 * then a prefix/unit/end, as in "4,7k").
 * Returns { values: number[], bad: string[] }.
 */
export function parseList(text) {
  const s = String(text ?? '')
    .replace(/\b(dan|and)\b/gi, ' ')
    .replace(/(?<!\d),|,(?!\d{1,2}(?:[pnuµμmkKMRΩ]|ohm|\s|;|$))/g, ' ');
  const tokens = s.split(/[\s;/+&]+/).filter(Boolean);
  const values = [], bad = [];
  for (const t of tokens) {
    const v = parseNum(t);
    if (v === null || !(v > 0)) bad.push(t); else values.push(v);
  }
  return { values, bad };
}

/** Engineering text for a value (used only for the user's own numbers and nominal parts). */
export function eng(v, unit = '') {
  if (v === null || !Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  const [d, p] = a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : a >= 1 || a === 0 ? [1, ''] : a >= 1e-3 ? [1e-3, 'm'] : a >= 1e-6 ? [1e-6, 'µ'] : [1e-9, 'n'];
  return `${+(v / d).toPrecision(3)} ${p}${unit}`.replace(/ $/, '');
}
