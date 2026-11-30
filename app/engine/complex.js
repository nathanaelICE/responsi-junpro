// Minimal complex arithmetic on plain {re, im} objects.

export const C = (re, im = 0) => ({ re, im });
export const add = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
export const sub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
export const mul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export function div(a, b) {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
}
export const inv = a => div(C(1), a);
export const scale = (a, k) => ({ re: a.re * k, im: a.im * k });
export const abs = a => Math.hypot(a.re, a.im);
export const arg = a => Math.atan2(a.im, a.re);
/** s = jω for frequency f in Hz. */
export const jw = f => ({ re: 0, im: 2 * Math.PI * f });
