/** Inputs and results of the steam turbine lab (ST-101). Pure TypeScript. */

export interface TurbineInput {
  /** Steam arriving from the boiler. */
  steamBar: number;
  steamC: number;
  /** The governor valve that lets it in, % open. */
  valvePct: number;
  /** Pressure in the condenser below, bar absolute. */
  exhaustBar: number;
  /** grid: tied to the grid, which holds its speed. lost: the generator's switch has opened. */
  load: 'grid' | 'lost';
  governor: 'working' | 'stuck';
  /** Salt baked on to the blades, 0 clean to 100. */
  saltPct: number;
  /** Oil reaching the bearings, % of normal. */
  oilPct: number;
}

export const BASELINE_TURBINE_INPUT: TurbineInput = {
  steamBar: 80, steamC: 510, valvePct: 80, exhaustBar: 0.08, load: 'grid', governor: 'working', saltPct: 0, oilPct: 100,
};
export const TURBINE_INPUT_LIMITS = {
  steamBar: [40, 100], steamC: [360, 560], valvePct: [10, 100], exhaustBar: [0.03, 0.35], saltPct: [0, 100], oilPct: [15, 100],
} as const;

export interface TurbineRow {
  /** After this row of blades. */
  bar: number;
  tempC: number;
  /** Share that is water droplets, %. */
  wetPct: number;
  /** Room one kilogram takes up, m³. */
  m3kg: number;
  workKJkg: number;
}

export type TurbineTrip = 'overspeed' | 'vacuum' | 'bearing';
export type TurbineRegime = 'running' | 'wet' | 'idling' | 'tripped';
export interface TurbineWarning {
  code: 'OVERSPEED' | 'LOAD_LOST' | 'WET_STEAM' | 'POOR_VACUUM' | 'VACUUM_TRIP' | 'BEARING_HOT' | 'BEARING_TRIP' | 'SALT' | 'HOT_STEAM' | 'GOVERNOR_STUCK';
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface TurbineResult {
  inputs: TurbineInput;
  regime: TurbineRegime;
  trip: TurbineTrip | null;
  steamKgS: number;
  /** After the governor valve, at the first row. */
  inletBar: number;
  inletC: number;
  rows: TurbineRow[];
  shaftKW: number;
  /** Out of the generator. */
  powerKW: number;
  /** Work kept, of what a perfect turbine would take from the same steam. */
  efficiencyPct: number;
  exhaustC: number;
  exhaustWetPct: number;
  /** How many times more room the steam takes up on the way out. */
  swell: number;
  exhaustMs: number;
  /** Lost with the speed of the steam that leaves, kW. */
  leavingKW: number;
  /** Now, and the fastest it reached. */
  rpm: number;
  peakRpm: number;
  /** Seconds from losing the grid to that speed. */
  runawayS: number;
  /** The pull on one of the last blades, tonnes. */
  bladePullT: number;
  tipMs: number;
  bearingC: number;
  steamPerMWh: number;
  warnings: TurbineWarning[];
}
