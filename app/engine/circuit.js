// The block between AFG CH1 (node vin) and vout: closed-form first-order filters and series RLC
// networks (exact phasor solution of a three-element ladder).

import { C, add, mul, div, inv, scale, jw } from './complex.js';
import { LM741, openLoopGain } from './opamp.js';

const E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
/** Resistor kit: E12, 100 Ω … 1 MΩ. */
export const KIT_R = [...[10, 100, 1000, 10000].flatMap(d => E12.map(m => m * d)), 1e6];
/** Capacitor kit (F). */
export const KIT_C = [1.2e-9, 10e-9, 16e-9, 100e-9, 1e-6, 10e-6];
/** Inductor kit (H) and each one's nominal winding resistance (Ω, same index). 3.3 mH is the lab module's. */
export const KIT_L = [5.6e-6, 100e-6, 1e-3, 3.3e-3, 10e-3, 100e-3];
export const KIT_L_DCR = [0.5, 1, 3, 10, 25, 200];
export const TOLERANCE = { R: 0.05, C: 0.1, L: 0.1 };
const PART_KIND = { R1: 'R', R2: 'R', Rf: 'R', Rg: 'R', C: 'C', L: 'L' };
const KIT = { R: KIT_R, C: KIT_C, L: KIT_L };
/** Nominal winding resistance of a kit inductor (Ω); nearest kit value for anything else. */
export function inductorDcr(L) {
  let best = 0;
  KIT_L.forEach((v, i) => { if (Math.abs(Math.log(v / L)) < Math.abs(Math.log(KIT_L[best] / L))) best = i; });
  return KIT_L_DCR[best];
}

/** Circuit types and the parts each one uses. */
export const CIRCUIT_TYPES = {
  none: [],
  rc_lpf: ['R1', 'C'],
  rc_hpf: ['R1', 'C'],
  active_buffer: ['R1', 'C'],
  active_divider: ['R1', 'R2', 'C'],
  active_noninv: ['R1', 'C', 'Rf', 'Rg'],
  active_inv: ['R1', 'Rf', 'C'],
  // Series RLC, output across: R (band-pass), C (low-pass), L (high-pass), L+C (band-stop).
  rlc_bpf: ['R1', 'L', 'C'],
  rlc_lpf: ['R1', 'L', 'C'],
  rlc_hpf: ['R1', 'L', 'C'],
  rlc_bsf: ['R1', 'L', 'C'],
};
export const isActive = type => type.startsWith('active_');
export const isRlc = type => type.startsWith('rlc_');
/** Which element(s) vout is taken across, per RLC type. */
export const RLC_OUT = { rlc_bpf: 'R', rlc_lpf: 'C', rlc_hpf: 'L', rlc_bsf: 'LC' };
/**
 * Series order from vin to ground per RLC type (the output element sits at the grounded end, as a
 * grounded scope probe needs), and which junction is vout / vmid:
 *   rlc_bpf  vin –L– vmid –C– vout –R– gnd      rlc_lpf  vin –R– vmid –L– vout –C– gnd
 *   rlc_hpf  vin –R– vmid –C– vout –L– gnd      rlc_bsf  vin –R– vout –L– vmid –C– gnd
 */
export const RLC_ORDER = {
  rlc_bpf: { chain: ['L', 'C', 'R'], vout: 2, vmid: 1 },
  rlc_lpf: { chain: ['R', 'L', 'C'], vout: 2, vmid: 1 },
  rlc_hpf: { chain: ['R', 'C', 'L'], vout: 2, vmid: 1 },
  rlc_bsf: { chain: ['R', 'L', 'C'], vout: 1, vmid: 2 },
};

/** Scope probe input as seen by the circuit: x1 = 1 MΩ ∥ 116 pF, x10 = 10 MΩ ∥ 12 pF. */
export const PROBE_LOAD = { 1: { R: 1e6, C: 116e-12 }, 10: { R: 10e6, C: 12e-12 } };
export const probeAdmittance = (sw, f) => C(1 / PROBE_LOAD[sw].R, 2 * Math.PI * f * PROBE_LOAD[sw].C);

/** A placed part: nominal, hidden actual; inductors also carry their nominal winding resistance r (Ω). */
const draw = (name, nom, rnd) => {
  const p = { nom, act: nom * (1 + TOLERANCE[PART_KIND[name]] * (2 * rnd() - 1)) };
  return PART_KIND[name] === 'L' ? { ...p, r: inductorDcr(nom) } : p;
};

export function defaultCircuit(rnd = Math.random) {
  const nominal = { R1: 10e3, R2: 10e3, Rf: 10e3, Rg: 10e3, C: 10e-9, L: 3.3e-3 };
  return {
    type: 'none',
    parts: Object.fromEntries(Object.entries(nominal).map(([k, v]) => [k, draw(k, v, rnd)])),
    load: { on: false, L: 10e-3, r: 25 },
    rails: { vpos: 5, vneg: -5 },
  };
}

/** Choose a kit component for a part (R1, R2, Rf, Rg, C, L); draws its hidden actual value. */
export function setPart(bench, name, nominal, rnd = Math.random) {
  const kind = PART_KIND[name];
  if (!kind) throw new RangeError(`unknown part ${name}`);
  const kit = KIT[kind];
  const nom = kit.find(x => Math.abs(x - nominal) <= 1e-9 * x);
  if (nom === undefined) throw new RangeError(`${name}: ${nominal} is not in the kit`);
  const c = bench.circuit;
  return { ...bench, circuit: { ...c, parts: { ...c.parts, [name]: draw(name, nom, rnd) } } };
}

/** "New kit": redraw every part's hidden actual value. */
export function redrawKit(bench, rnd = Math.random) {
  const c = bench.circuit;
  const parts = Object.fromEntries(Object.entries(c.parts).map(([k, p]) => [k, draw(k, p.nom, rnd)]));
  return { ...bench, circuit: { ...c, parts } };
}

const ONE = C(1), ZERO = C(0);
const isZero = a => a.re === 0 && a.im === 0;
/** Admittance of two admittances in series (0 when both are 0: an open branch). */
const series = (a, b) => { const s = add(a, b); return isZero(s) ? ZERO : div(mul(a, b), s); };
/** Fraction of the voltage across a series admittance a that reaches the node shunted by b. */
const share = (a, b) => { const s = add(a, b); return isZero(s) ? ONE : div(a, s); };

/**
 * Three-element ladder vin –Ya– n1 –Yb– n2 –Yc– gnd with extra shunt admittances Y1 at n1 and Y2 at
 * n2, all as admittances so an open capacitor at f = 0 is just 0. Returns { Yin, v1, v2 } with v1,
 * v2 = node voltage / vin.
 */
function ladder(Ya, Yb, Yc, Y1, Y2) {
  const Yn2 = add(Yc, Y2);
  const Yn1 = add(Y1, series(Yb, Yn2));
  const v1 = share(Ya, Yn1);
  return { Yin: series(Ya, Yn1), v1, v2: mul(v1, share(Yb, Yn2)) };
}

/**
 * Small-signal response at frequency f (Hz), using actual part values.
 * probes: bench.probes ([{node, sw}] — probes on vin/afg1 and, for passive types, vout load the circuit).
 * Returns { Yin, H, Hamp, YL, active }:
 *   Yin  = admittance seen by the AFG at vin (circuit + probes on vin),
 *   H    = vout/vin including load and probes (linear),
 *   Hamp = op-amp output/vin before the load (active types; = H for passive types),
 *   YL   = inductor-load admittance (0 when off),
 *   Hmid = vmid/vin for RLC types (node between the first two elements, or between L and C for
 *          rlc_bsf); undefined for the other types (vmid is then not part of the circuit).
 */
export function circuitAt(circuit, probes, f) {
  const s = jw(f), p = n => circuit.parts[n].act;
  const yAt = nodes => probes.reduce((y, pr) => (nodes.includes(pr.node) ? add(y, probeAdmittance(pr.sw, f)) : y), ZERO);
  const { load } = circuit;
  const YL = load.on ? inv(C(Math.max(load.r, 1e-3), 2 * Math.PI * f * load.L)) : ZERO;
  const yVin = yAt(['afg1', 'vin']);
  const passive = (H, Yc) => ({ Yin: add(Yc, yVin), H, Hamp: H, YL, active: false });
  // L-section: series Zs into shunt Ysh → H = 1/(1 + Zs·Ysh), Yin = Ysh/(1 + Zs·Ysh)
  const lSection = (Zs, Ysh) => { const D = add(ONE, mul(Zs, Ysh)); return { H: inv(D), Yc: div(Ysh, D) }; };
  const yOut = () => add(yAt(['vout']), YL);
  const A = () => openLoopGain(f);
  const active = (Hamp, Yc, beta) => {
    const Ab = mul(A(), beta), Zout = scale(inv(add(ONE, Ab)), LM741.rOut);
    return { Yin: add(Yc, yVin), H: div(Hamp, add(ONE, mul(Zout, YL))), Hamp, YL, active: true };
  };
  const follower = (Hrc, beta) => mul(Hrc, div(A(), add(ONE, mul(A(), beta))));

  switch (circuit.type) {
    case 'none':
      return { Yin: add(yVin, yOut()), H: ONE, Hamp: ONE, YL, active: false };
    case 'rc_lpf': {
      const { H, Yc } = lSection(C(p('R1')), add(mul(s, C(p('C'))), yOut()));
      return passive(H, Yc);
    }
    case 'rc_hpf': {
      const sC = mul(s, C(p('C'))), Ysh = add(C(1 / p('R1')), yOut()), D = add(sC, Ysh);
      return passive(div(sC, D), div(mul(sC, Ysh), D));
    }
    case 'active_buffer':
    case 'active_divider':
    case 'active_noninv': {
      let Ysh = mul(s, C(p('C')));
      if (circuit.type === 'active_divider') Ysh = add(Ysh, C(1 / p('R2')));
      const { H: Hrc, Yc } = lSection(C(p('R1')), Ysh);
      const beta = C(circuit.type === 'active_noninv' ? p('Rg') / (p('Rf') + p('Rg')) : 1);
      return active(follower(Hrc, beta), Yc, beta);
    }
    case 'active_inv': {
      const R1 = C(p('R1')), Zf = div(C(p('Rf')), add(ONE, mul(s, C(p('Rf') * p('C')))));
      const beta = div(R1, add(R1, Zf)), Ab = mul(A(), beta);
      const Hamp = scale(mul(div(Zf, R1), div(Ab, add(ONE, Ab))), -1);
      const Yc = inv(add(R1, div(Zf, add(ONE, A()))));
      return active(Hamp, Yc, beta);
    }
    case 'rlc_bpf':
    case 'rlc_lpf':
    case 'rlc_hpf':
    case 'rlc_bsf': {
      const Lp = circuit.parts.L;
      const Y = {
        R: C(1 / p('R1')),
        C: mul(s, C(p('C'))),
        L: inv(C(Math.max(Lp.r ?? inductorDcr(Lp.nom), 1e-3), 2 * Math.PI * f * Lp.act)),
      };
      const { chain, vout, vmid } = RLC_ORDER[circuit.type];
      const sh = n => (n === vout ? yOut() : yAt(['vmid']));
      const r = ladder(Y[chain[0]], Y[chain[1]], Y[chain[2]], sh(1), sh(2));
      const at = n => (n === 1 ? r.v1 : r.v2);
      return { Yin: add(r.Yin, yVin), H: at(vout), Hamp: at(vout), Hmid: at(vmid), YL, active: false };
    }
    default:
      throw new RangeError(`unknown circuit type ${circuit.type}`);
  }
}
