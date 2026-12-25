/** Inputs and results of the cooling tower lab (CT-101). Pure TypeScript. */

export interface CoolingTowerInput {
  /** Heat the power station sends, MW. */
  heatMW: number;
  /** Water going round, kg/s. */
  waterKgS: number;
  airC: number;
  humidityPct: number;
  /** Water let out of the pool on purpose, kg/s: it carries the salt away. */
  drainKgS: number;
  /** Boards set between the legs in frost, closing this share of the way in for the air, %. */
  boardsPct: number;
  /** The slats over the sprays that catch flying drops. */
  catcher: 'in place' | 'missing';
  /** Spray nozzles that are blocked, %. */
  spraysBlockedPct: number;
}
export const BASELINE_COOLING_TOWER_INPUT: CoolingTowerInput = { heatMW: 78, waterKgS: 1900, airC: 27, humidityPct: 70, drainKgS: 7, boardsPct: 0, catcher: 'in place', spraysBlockedPct: 0 };
export const COOLING_TOWER_INPUT_LIMITS = {
  heatMW: [20, 110], waterKgS: [800, 2600], airC: [-15, 42], humidityPct: [15, 100], drainKgS: [0, 20], boardsPct: [0, 90], spraysBlockedPct: [0, 80],
} as const;

export type TowerRegime = 'cooling' | 'struggling' | 'crusted' | 'icing';
export interface TowerWarning {
  code: 'WARM_WATER' | 'VACUUM_TRIP' | 'CRUST' | 'CRUST_COLLAPSE' | 'ICE' | 'DRIFT' | 'SPRAYS' | 'WASTEFUL';
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface CoolingTowerResult {
  inputs: CoolingTowerInput;
  regime: TowerRegime;
  hotC: number;
  coldC: number;
  /** As cold as evaporation can make anything in this air. */
  wetBulbC: number;
  /** How far the cold water stays above that. */
  gapC: number;
  /** Air drawn up by its own lightness, kg/s, and how fast it climbs. */
  airKgS: number;
  airMs: number;
  airOutC: number;
  /** Water gone up as cloud, flown off as drops, and needed to fill up again, kg/s. */
  cloudKgS: number;
  driftKgS: number;
  topUpKgS: number;
  /** Salt in the pool, mg per litre, and next to the sea. */
  saltPpm: number;
  seaShare: number;
  /** Packing closed by crust, %. */
  crustPct: number;
  /** What the turbine makes with this water, against the design day, MW. */
  turbineMW: number;
  condenserBar: number;
  warnings: TowerWarning[];
}
