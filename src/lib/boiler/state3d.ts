import { BASELINE_BOILER_INPUT, type BoilerResult } from './schema';
import { B101, solveBoiler } from './solver';
import { satProps } from './steam';

/** What the 3D boiler shows. Every field comes from the solver. */
export interface Boiler3dState {
  firingFrac: number;
  /** 0 with enough air; towards 1 as the flame starves and turns sooty orange. */
  sootFrac: number;
  levelPct: number;
  dryFrac: number;
  tubeMetalC: number;
  metalLimitC: number;
  steamTempC: number;
  scaleMm: number;
  steamFrac: number;
  reliefFrac: number;
  foaming: boolean;
  pressureBarG: number;
  feedOpenPct: number;
  stackTempC: number;
  /** Through each line (m³/s), for the Flow arrows. */
  steamM3s: number;
  feedM3s: number;
  blowdownM3s: number;
}

export function resultToBoiler3dState(r: BoilerResult): Boiler3dState {
  return {
    firingFrac: r.firingPct / 100,
    sootFrac: Math.min(1, r.coPpm / 20000),
    levelPct: r.levelPct,
    dryFrac: r.dryTubePct / 100,
    tubeMetalC: r.tubeMetalC,
    metalLimitC: B101.metalLimitC,
    steamTempC: r.steamTempC,
    scaleMm: r.inputs.scaleMm,
    steamFrac: (r.steamKgH + r.reliefKgH) / 10000,
    reliefFrac: Math.min(1, r.reliefKgH / 8000),
    foaming: r.drumTdsPpm > B101.tdsLimitPpm && !r.trip,
    pressureBarG: r.pressureBarG,
    feedOpenPct: Math.min(100, (100 * r.feedKgH) / B101.pumpKgH),
    stackTempC: r.stackTempC,
    steamM3s: r.steamKgH / 3600 / satProps(r.steamTempC).rhoG,
    feedM3s: r.feedKgH / 3.6e6,
    blowdownM3s: r.blowdownKgH / 3.6e6,
  };
}

let _base: Boiler3dState | null = null;
export function baselineBoiler3dState(): Boiler3dState {
  _base ??= resultToBoiler3dState(solveBoiler(BASELINE_BOILER_INPUT));
  return _base;
}
