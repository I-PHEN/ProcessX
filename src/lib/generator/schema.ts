/** Inputs and results of the generator lab (G-101). Pure TypeScript. */

export interface GeneratorInput {
  /** What the turbine puts into the shaft, MW. */
  shaftMW: number;
  /** Current in the spinning magnet's own coil, % of its design value. */
  fieldPct: number;
  /** Switch to the grid. */
  breaker: 'closed' | 'open';
  /** Water through the air coolers, % of normal, and how warm it arrives. */
  coolingPct: number;
  coolantC: number;
  /** Turns of the magnet's coil that are shorted together, %. */
  shortedPct: number;
  /** Air passages blocked by dust, %. */
  dustPct: number;
}
export const BASELINE_GENERATOR_INPUT: GeneratorInput = { shaftMW: 40, fieldPct: 100, breaker: 'closed', coolingPct: 100, coolantC: 28, shortedPct: 0, dustPct: 0 };
export const GENERATOR_INPUT_LIMITS = {
  shaftMW: [2, 48], fieldPct: [20, 140], coolingPct: [10, 100], coolantC: [8, 42], shortedPct: [0, 30], dustPct: [0, 80],
} as const;

export type GeneratorTrip = 'slip' | 'coils' | 'magnet' | 'unloaded';
export type GeneratorRegime = 'running' | 'leaning' | 'open' | 'tripped';
export interface GeneratorWarning {
  code: 'POLE_SLIP' | 'LEANING' | 'COILS_HOT' | 'COILS_TRIP' | 'MAGNET_HOT' | 'MAGNET_TRIP' | 'OVERLOAD' | 'SHORTED' | 'DUST' | 'SWITCH_OPEN' | 'UNDER_FIELD';
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface GeneratorResult {
  inputs: GeneratorInput;
  regime: GeneratorRegime;
  trip: GeneratorTrip | null;
  powerMW: number;
  /** Help the grid gets to hold up its voltage; below zero it is asking for help. MVAr. */
  supportMVAr: number;
  /** How far the magnet leans ahead of the grid, degrees. 90 is where it lets go. */
  leanDeg: number;
  /** The most power the magnet can hold on to at this field, MW. */
  gripMW: number;
  /** Power it could still take before letting go, % of what it carries. */
  sparePct: number;
  currentKA: number;
  /** While it slips past the grid: the worst rush of current, kA. */
  slipKA: number;
  terminalKV: number;
  coilC: number;
  magnetC: number;
  lossKW: number;
  efficiencyPct: number;
  rpm: number;
  warnings: GeneratorWarning[];
}
