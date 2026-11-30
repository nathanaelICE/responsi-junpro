// Whole-bench state and node voltages.

import { add, mul, inv, scale, C } from './complex.js';
import { dcSignal } from './signal.js';
import { defaultAfg, afgEmf, AFG_ROUT } from './afg.js';
import { defaultCircuit, circuitAt, probeAdmittance } from './circuit.js';
import { limitOutput } from './opamp.js';
import { defaultScope } from './scope.js';

/**
 * Probe nodes. afg1 and vin are the same electrical node (AFG CH1 drives the circuit input).
 * vmid is the junction inside a series RLC (see RLC_ORDER); in other circuits it is not connected
 * (reads 0 V, loads nothing).
 */
export const NODES = ['afg1', 'afg2', 'vin', 'vout', 'gnd', 'vmid'];

export function defaultBench(rnd = Math.random) {
  return {
    afg: defaultAfg(rnd),
    circuit: defaultCircuit(rnd),
    probes: [{ node: 'afg1', sw: 1 }, { node: 'afg2', sw: 1 }],
    scope: defaultScope(),
  };
}

const ONE = C(1);

/**
 * Voltages of every probe node as Signals, plus op-amp limit flags.
 * Returns { nodes: { afg1, afg2, vin, vout, gnd, vmid }, flags: { clipped, currentLimited } }.
 */
export function nodeSignals(bench) {
  const { afg, circuit, probes } = bench;
  for (const p of probes) if (!NODES.includes(p.node)) throw new RangeError(`unknown probe node ${p.node}`);
  const e1 = afgEmf(afg, 0), e2 = afgEmf(afg, 1);

  // vin = EMF · 1/(1 + Rs·Yin); vout = vin · H, harmonic by harmonic.
  const at = f => circuitAt(circuit, probes, f);
  const tin = r => inv(add(ONE, scale(r.Yin, AFG_ROUT)));
  const r0 = at(0), t0 = tin(r0).re;
  const vin = { f0: e1.f0, dc: e1.dc * t0, h: [] };
  const vout = { f0: e1.f0, dc: e1.dc * t0 * r0.H.re, h: [] };
  const hasMid = r0.Hmid !== undefined;
  const vmid = hasMid ? { f0: e1.f0, dc: e1.dc * t0 * r0.Hmid.re, h: [] } : dcSignal(0);
  for (const { k, re, im } of e1.h) {
    const r = at(k * e1.f0), x = mul({ re, im }, tin(r)), y = mul(x, r.H);
    vin.h.push({ k, re: x.re, im: x.im });
    vout.h.push({ k, re: y.re, im: y.im });
    if (hasMid) { const m = mul(x, r.Hmid); vmid.h.push({ k, re: m.re, im: m.im }); }
  }

  let out = vout, flags = { clipped: false, currentLimited: false };
  if (r0.active) {
    const YL = circuit.load.on ? f => at(f).YL : null;
    const lim = limitOutput(vout, YL, circuit.rails);
    out = lim.sig;
    flags = { clipped: lim.clipped, currentLimited: lim.currentLimited };
  } else if (circuit.type === 'none') out = vin;

  // CH2 output: 50 Ω into whatever probes sit on it.
  const y2 = f => probes.reduce((y, p) => (p.node === 'afg2' ? add(y, probeAdmittance(p.sw, f)) : y), C(0));
  const t2 = f => inv(add(ONE, scale(y2(f), AFG_ROUT)));
  const afg2 = {
    f0: e2.f0, dc: e2.dc * t2(0).re,
    h: e2.h.map(({ k, re, im }) => ({ k, ...mul({ re, im }, t2(k * e2.f0)) })),
  };

  return { nodes: { afg1: vin, afg2, vin, vout: out, gnd: dcSignal(0), vmid }, flags };
}
