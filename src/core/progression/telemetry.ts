import type { ActionTelemetry } from '../types/index.ts';

export function createInitialTelemetry(): ActionTelemetry {
  return {
    ratObserveTurns: 0,
    ratWeakpointsFound: 0,
    ratKills: 0,
    cleanKills: 0,
    blocksSucceeded: 0,
    lethalBlocksSurvived: 0,
    rawMeatFeverCycles: 0,
    activeFeverTurns: 0,
    lastBreathDives: 0,
    underwaterStrikes: 0,
    breathlessKills: 0,
    arrowsCaughtOrDodged: 0,
    highPainTurnsEndured: 0,
    crippledWins: 0,
    counterCombos: 0,
    wallsInspected: 0,
    bossDeflected: false,
    ainsharTrialPassed: false,
    ainsharTrialFailed: false,
    ainsharSparCompleted: false,
    mentalChecksPassed: 0,
    strActions: 0,
    agiActions: 0,
    intActions: 0,
  };
}
