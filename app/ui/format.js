// Number formatting shared by the panels. Display only; the engine works in SI.

const PREFIX = [
  [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'],
];

/** Engineering prefix for |x| (1 ≤ mantissa < 1000). */
export function prefixFor(x) {
  const a = Math.abs(x);
  if (!(a > 0) || !Number.isFinite(a)) return [1, ''];
  for (const p of PREFIX) if (a >= p[0] * (1 - 1e-12)) return p;
  return PREFIX.at(-1);
}

/** x with `sig` significant digits and an SI prefix: si(0.0035,'V') → "3.50mV". */
export function si(x, unit, sig = 3) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '--';
  if (Math.abs(x) < 1e-12) return `${(0).toFixed(Math.max(0, sig - 1))}${unit}`; // float residue reads as 0
  let [m, p] = prefixFor(x);
  let v = x / m;
  // rounding may push 999.6 to "1000"; move to the next prefix
  if (Math.abs(Number(v.toPrecision(sig))) >= 1000 && m < 1e9) { m *= 1000; v = x / m; p = prefixFor(m)[1]; }
  const intDigits = Math.max(1, Math.floor(Math.log10(Math.abs(v))) + 1);
  return `${v.toFixed(Math.max(0, sig - intDigits))}${p}${unit}`.replace('-', '−');
}

/** Compact scale label without trailing zeros: 2 → "2V", 0.2 → "200mV", 2e-4 → "200µs". */
export function scaleLabel(x, unit) {
  const [m, p] = prefixFor(x);
  return `${Number((x / m).toPrecision(4))}${p}${unit}`;
}

/** Scope frequency readout as in the manual's display figure: "F 1000.00Hz", "F 25.0000Hz". */
export function scopeFreq(f) {
  if (f === null || f === undefined) return '';
  if (f < 2) return 'F <2Hz';
  let m = 1, p = '';
  if (f >= 1e7) { m = 1e6; p = 'M'; } else if (f >= 1e4) { m = 1e3; p = 'k'; }
  const v = f / m, intDigits = Math.floor(Math.log10(v)) + 1;
  return `F ${v.toFixed(Math.max(0, 6 - intDigits))}${p}Hz`;
}

/** Horizontal position readout: "0.000s", "−120.0µs". */
export function hposLabel(t) {
  if (Math.abs(t) < 1e-15) return '0.000s';
  return si(t, 's', 4);
}

/** Group digits after the decimal point in threes with commas: "1.00000000" → "1.000,000,00". */
export function groupFraction(str) {
  const i = str.indexOf('.');
  if (i < 0) return str;
  const frac = str.slice(i + 1).replace(/(\d{3})(?=\d)/g, '$1,');
  return `${str.slice(0, i)}.${frac}`;
}

/** Nominal kit value labels: 10000 → "10 kΩ", 1.2e-9 → "1.2 nF". */
export function partLabel(x, unit) {
  const [m, p] = prefixFor(x);
  return `${Number((x / m).toPrecision(3))} ${p}${unit}`;
}
