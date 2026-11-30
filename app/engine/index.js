// Single import point for the UI and the checklist. See docs/engine-api.md.

export { dcSignal, waveSignal, evalSignal, sampleSignal, signalStats } from './signal.js';
export { AFG_ROUT, AFG_WAVES, defaultAfg, afgLimits, afgSet, afgToggleOutput, afgRedrawPhase, afgPreset, afgEmf } from './afg.js';
export {
  KIT_R, KIT_C, TOLERANCE, CIRCUIT_TYPES, PROBE_LOAD, isActive, defaultCircuit, setPart, redrawKit,
  KIT_L, KIT_L_DCR, inductorDcr, isRlc, RLC_OUT, RLC_ORDER,
} from './circuit.js';
export { LM741, outputWindow } from './opamp.js';
export { NODES, defaultBench, nodeSignals } from './bench.js';
export {
  DIV_X, DIV_Y, ADC_DIV, VDIV_STEPS, TDIV_STEPS, ATTEN_STEPS, stepIndex, defaultScope, scopeDefault,
  cycleCoupling, stepVdiv, stepTdiv, setAtten, stepAtten, channelSignal,
} from './scope.js';
export { findTrigger, acquire, pressRunStop, pressSingle, settle } from './acquire.js';
export {
  MEASUREMENTS, MAX_MEASUREMENTS, addMeasurement, removeAllMeasurements, measureTrace, measureAll,
} from './measure.js';
export {
  pressCursorKey, cursorSelectNext, cursorMove, cycleHUnit, cycleVUnit, cursorSetAs100, cursorReadout,
  cursorTimes, cursorVolts,
} from './cursor.js';
export { AUTOSET_MIN_FREQ, AUTOSET_MIN_VPP, autoset, trigger50 } from './autoset.js';
export {
  truthTransfer, truthGain, truthCutoff, truthPhase, truthLargeSignal, wrapDeg, TRUTH_QUASI_DC, TRUTH_PEAK_RATIO,
  truthResonance, RLC_KIND,
} from './truth.js';
