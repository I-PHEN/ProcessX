/** Inputs, results and catalogue shapes of the K-101 gas compressor lab. Pure TypeScript. */
import type { SurgeCycle } from './surge';

export interface CompressorInput {
  speedRpm: number;
  /** How far the valve to the pipeline is open. */
  valvePct: number;
  /** Pressure in the pipeline it pushes into, and in the line it draws from (bar absolute). */
  linePressureBar: number;
  suctionPressureBar: number;
  suctionTempC: number;
  /** Ethane and propane in the gas, and hydrogen blended into it (mol %). */
  heaviesPct: number;
  hydrogenPct: number;
  /** auto: the anti-surge controller opens the recycle valve in time. manual: it stays where you leave it. */
  recycleMode: 'auto' | 'manual';
  recycleManualPct: number;
  /** Open area lost in the suction strainer. */
  strainerPct: number;
  /** 0 clean, 100 badly caked wheels. */
  foulingPct: number;
}

export const BASELINE_COMPRESSOR_INPUT: CompressorInput = {
  speedRpm: 12000,
  valvePct: 60,
  linePressureBar: 66,
  suctionPressureBar: 35,
  suctionTempC: 30,
  heaviesPct: 10,
  hydrogenPct: 0,
  recycleMode: 'auto',
  recycleManualPct: 0,
  strainerPct: 0,
  foulingPct: 0,
};

export const COMPRESSOR_INPUT_LIMITS = {
  speedRpm: [9000, 12600],
  valvePct: [0, 100],
  linePressureBar: [48, 84],
  suctionPressureBar: [28, 42],
  suctionTempC: [0, 60],
  heaviesPct: [2, 25],
  hydrogenPct: [0, 30],
  recycleManualPct: [0, 100],
  strainerPct: [0, 90],
  foulingPct: [0, 100],
} as const satisfies Partial<Record<keyof CompressorInput, readonly [number, number]>>;

export type CompressorNumericKey = keyof typeof COMPRESSOR_INPUT_LIMITS;
/** surge: no steady flow exists. stopped: a trip has shut it down. */
export type CompressorRegime = 'stable' | 'recycling' | 'stonewall' | 'surge' | 'stopped';

export interface CompressorWarning {
  code: 'SURGE' | 'NEAR_SURGE' | 'STONEWALL' | 'TRIP_OVERLOAD' | 'MOTOR_HIGH' | 'RECYCLING' | 'RECYCLE_HELD' | 'STRAINER' | 'STRAINER_COLLAPSE' | 'DIRTY';
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

/** All a neighbour needs to know about the gas in a pipe. */
export interface GasStream {
  kgH: number;
  tempC: number;
  bar: number;
  molFractions: Readonly<Record<string, number>>;
}

export interface CompressorResult {
  inputs: CompressorInput;
  regime: CompressorRegime;
  trip: 'overload' | null;
  /** Shaft speed now; zero after a trip. */
  speedRpm: number;
  /** At the wheels' own inlet, after the strainer. */
  suctionBar: number;
  suctionTempC: number;
  suctionRho: number;
  sound1: number;
  /** At the discharge flange. In surge: the mean of the swing. */
  dischargeBar: number;
  /** In surge: the gas that came back and was squeezed a second time. */
  dischargeTempC: number;
  pressureRatio: number;
  /** Gas through the wheels, to the pipeline, and round the recycle (tonnes an hour). In surge: means. */
  throughTph: number;
  deliveredTph: number;
  recycleTph: number;
  inletM3h: number;
  headKJkg: number;
  /** Polytropic. Zero in surge, where one number would mean nothing. */
  efficiencyPct: number;
  /** At this speed and gas: where surge begins and where the gas chokes. */
  surgeM3h: number;
  chokeM3h: number;
  /** The most pressure it can make at this speed and gas. Surge begins right there. */
  edgeBar: number;
  /** How much of the flow could be lost before surge, %. Zero in surge. */
  roomPct: number;
  recycleOpenPct: number;
  strainerDropBar: number;
  gasMw: number;
  shaftKW: number;
  lossKW: number;
  motorKW: number;
  motorLoadPct: number;
  /** Power spent on gas that only goes round (kW at the motor). */
  wastedKW: number;
  coolerKW: number;
  /** Straight from the gas properties, so the balance can be checked. */
  books: { gas: number; suctionH: number; dischargeH: number; headerH: number; cooledH: number };
  /** The two gas ports as whole streams, for the machine on either side. */
  streams: { suction: GasStream; discharge: GasStream };
  surge: SurgeCycle | null;
  warnings: CompressorWarning[];
}

export interface CompressorComponentRecord {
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

export interface CompressorProvenanceCatalog {
  entries: Array<{ id: string; label: string; category: string; citation: string; equation: string; scope: string }>;
  modelBoundaries: string[];
}
