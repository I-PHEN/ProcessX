/** Inputs, results and catalogue shapes of the B-101 boiler lab. Pure TypeScript. */

export interface BoilerInput {
  /** Steam the plant draws at the set pressure (kg/h). Its valves pass less if pressure falls. */
  steamDemandKgH: number;
  pressureSetBarG: number;
  /** auto: the pressure controller sets the fire. manual: it stays where you leave it. */
  burnerMode: 'auto' | 'manual';
  manualFiringPct: number;
  excessAirPct: number;
  feedwaterTempC: number;
  /** What the feed pumps can still deliver, % of their rating. */
  feedwaterAvailPct: number;
  /** Dissolved solids in the feedwater (ppm by mass). */
  feedTdsPpm: number;
  /** Continuous blowdown, % of the feedwater. */
  blowdownPct: number;
  /** Scale inside the furnace tubes (mm). */
  scaleMm: number;
  reliefBlockedPct: number;
  /** The low-water, high-pressure and combustibles trips are jumpered out. */
  tripsBypassed: boolean;
}

export const BASELINE_BOILER_INPUT: BoilerInput = {
  steamDemandKgH: 10000,
  pressureSetBarG: 10,
  burnerMode: 'auto',
  manualFiringPct: 80,
  excessAirPct: 15,
  feedwaterTempC: 105,
  feedwaterAvailPct: 100,
  feedTdsPpm: 100,
  blowdownPct: 4,
  scaleMm: 0,
  reliefBlockedPct: 0,
  tripsBypassed: false,
};

export const BOILER_INPUT_LIMITS = {
  steamDemandKgH: [2000, 13000],
  pressureSetBarG: [7, 12],
  manualFiringPct: [10, 100],
  excessAirPct: [-20, 80],
  feedwaterTempC: [40, 130],
  feedwaterAvailPct: [0, 100],
  feedTdsPpm: [10, 500],
  blowdownPct: [0, 15],
  scaleMm: [0, 3],
  reliefBlockedPct: [0, 100],
} as const satisfies Partial<Record<keyof BoilerInput, readonly [number, number]>>;

export type BoilerNumericKey = keyof typeof BOILER_INPUT_LIMITS;
export type BoilerTrip = 'low_water' | 'high_pressure' | 'combustibles';

export interface BoilerWarning {
  code:
    | 'TRIP_LOW_WATER' | 'TRIP_HIGH_PRESSURE' | 'TRIP_COMBUSTIBLES'
    | 'TUBES_DRY' | 'TUBE_OVERHEAT' | 'TUBE_HOT' | 'OVERPRESSURE' | 'RELIEF_LIFTING' | 'RELIEF_BLOCKED'
    | 'CO_HIGH' | 'FOAMING' | 'OVERLOAD' | 'TRIPS_BYPASSED';
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

/** Where the fuel's heat goes (kW, higher heating value). The parts add up to the fuel. */
export interface BoilerHeatSplit {
  steam: number;
  blowdown: number;
  dryFlue: number;
  flueMoisture: number;
  unburned: number;
  casing: number;
}

export interface BoilerResult {
  inputs: BoilerInput;
  /** Which trip shut the burner, if any. */
  trip: BoilerTrip | null;
  pressureBarG: number;
  steamTempC: number;
  /** Steam to the plant. */
  steamKgH: number;
  reliefKgH: number;
  feedKgH: number;
  blowdownKgH: number;
  /** Water carried over in the steam, % by mass. */
  moisturePct: number;
  firingPct: number;
  fuelKgH: number;
  fuelKW: number;
  airKgH: number;
  flueKgH: number;
  o2DryPct: number;
  coPpm: number;
  furnaceExitC: number;
  stackTempC: number;
  heat: BoilerHeatSplit;
  /** Fuel (higher heating value) that ends in the steam, %. */
  efficiencyPct: number;
  /** Water in the gauge glass, %. */
  levelPct: number;
  /** Share of the tube surface with no water behind it, %. */
  dryTubePct: number;
  /** After the feed falls short: minutes to the low-water trip, and to an empty glass. Null when it holds. */
  minutesToLowWater: number | null;
  minutesToBareTubes: number | null;
  /** Average and worst heat flux into the wet furnace tubes, kW/m². */
  avgFluxKWm2: number;
  peakFluxKWm2: number;
  /** Temperature lost across the scale at the hottest spot. */
  scaleDropC: number;
  /** Hottest tube metal. */
  tubeMetalC: number;
  /** Steam that flashes at once if cold feed is put back on the dry tubes (kg). */
  quenchSteamKg: number;
  drumTdsPpm: number;
  /** Solids leaving in blowdown and in carried-over water, ppm·kg/h. */
  solidsOutPpmKgH: number;
  reliefCapacityKgH: number;
  warnings: BoilerWarning[];
}

export interface BoilerComponentRecord {
  id: string;
  tag: string;
  title: string;
  tier: 'core' | 'hydraulic' | 'instrumentation';
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: string[];
}

export interface BoilerProvenanceCatalog {
  entries: Array<{ id: string; label: string; category: string; citation: string; equation: string; scope: string }>;
  modelBoundaries: string[];
}
