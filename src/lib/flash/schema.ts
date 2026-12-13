/**
 * V-102 vacuum flash drum: inputs, solved result and catalogue types.
 *
 * V-102 sits on S-3 between E-100 and T-101. The cooled reactor effluent is let down through
 * FV-300 into a vertical drum held under vacuum by PIC-105. Unreacted propylene oxide and some
 * methanol flash off overhead (S-6, to the vacuum condenser and PO recovery); the liquid (S-7)
 * gravitates to column feed pump P-101 under LIC-105. A vane inlet device and a knitted wire
 * mesh pad keep liquid out of the vapour.
 */

import type { SpeciesVec } from './thermo';

export type DemisterState = 'mesh' | 'plugged' | 'damaged' | 'none';
export type InletDevice = 'vane' | 'none';

export interface FlashInput {
  /** S-3 feed rate (kg/h). */
  feedFlowKgH: number;
  /** S-3 temperature leaving E-100 (°C). */
  feedTempC: number;
  /** Unreacted propylene oxide in the feed (mol %). The rest keeps the plant's MeOH/water/PG ratio. */
  feedPoMolPct: number;
  /** PIC-105 set point: drum pressure (bar absolute). */
  drumPressureBar: number;
  /** Vacuum system on line. When it trips, the drum pressure rises until nothing flashes. */
  vacuumOn: boolean;
  /** LIC-105 set point (% of the LT-105 range). */
  levelSetPct: number;
  /** Drum inside diameter (m). */
  drumDiameterM: number;
  /** Mist eliminator under the vapour outlet. */
  demister: DemisterState;
  /** Device on the feed nozzle that breaks the jet and spreads the feed. */
  inletDevice: InletDevice;
  /** Foaming tendency of the liquid (%): 0 clean, 100 a stable foam. */
  foamingPct: number;
}

export type FlashRegime = 'subcooled' | 'two_phase' | 'all_vapour';

export type FlashWarningCode =
  | 'NO_FLASH'
  | 'VACUUM_LOST'
  | 'PO_SLIP'
  | 'VAPOUR_OVERLOAD'
  | 'MESH_FLOODING'
  | 'MESH_DAMAGED'
  | 'MESH_PLUGGED'
  | 'FROTH_HIGH'
  | 'NO_DEMISTER'
  | 'CARRY_OVER'
  | 'INLET_MOMENTUM'
  | 'FOAMING'
  | 'LOW_RESIDENCE'
  | 'HIGH_LEVEL'
  | 'LOW_LEVEL'
  | 'NPSH_LOW'
  | 'PV_SATURATED';

export interface FlashWarning {
  code: FlashWarningCode;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

/** One Newton step on the Rachford–Rice equation, for the hand-calculation view. */
export interface RachfordRiceStep {
  iter: number;
  beta: number;
  f: number;
  dfdBeta: number;
}

/** A point on the drum's flash curve: what happens at other drum pressures. */
export interface FlashCurvePoint {
  pressureBar: number;
  tempC: number;
  vapourMolPct: number;
  poRecoveryPct: number;
  meohToVapourPct: number;
  loadFrac: number;
}

export interface FlashCore {
  regime: FlashRegime;
  tempC: number;
  pressureBar: number;
  /** Vapour fraction of the feed (molar). */
  beta: number;
  feed: SpeciesVec;
  vapour: SpeciesVec;
  liquid: SpeciesVec;
  z: SpeciesVec;
  x: SpeciesVec;
  y: SpeciesVec;
  k: SpeciesVec;
  bubbleTempC: number;
  dewTempC: number;
  /** Heat the flash takes from the feed's sensible heat (kW). */
  latentDutyKW: number;
  rrTrace: RachfordRiceStep[];
}

export interface FlashResult {
  inputs: FlashInput;
  core: FlashCore;

  // Streams
  feedKmolH: number;
  feedKgH: number;
  vapourKmolH: number;
  vapourKgH: number;
  liquidKmolH: number;
  liquidKgH: number;
  vapourMolPct: number;
  vapourMassPct: number;
  /** Fraction of the feed PO that leaves overhead (%). */
  poRecoveryPct: number;
  meohToVapourPct: number;
  /** PO still in the liquid to T-101 (kg/h). */
  poToColumnKgH: number;
  /** Drop in temperature through the flash (°C). */
  flashCoolingC: number;
  /** Feed bubble temperature at the drum pressure (°C). */
  feedBubbleAtDrumC: number;
  /** Pressure at which the feed would just start to boil at its own temperature (bar). */
  feedBubblePressureBar: number;

  // Properties
  rhoLKgM3: number;
  rhoVKgM3: number;
  vapourM3s: number;
  liquidM3h: number;

  // Gravity separation and mist elimination
  kSbMs: number;
  vMaxMs: number;
  vapourVelocityMs: number;
  /** Vapour velocity over the Souders–Brown allowable. */
  loadFrac: number;
  /** Minimum drum diameter for this vapour load at 100 % of allowable (m). */
  minDiameterM: number;
  inletMomentumPa: number;
  inletMomentumLimitPa: number;
  /** Liquid lifted to the mist eliminator (kg/h). */
  entrainedKgH: number;
  /** Mist eliminator removal efficiency (0..1). */
  demisterEfficiency: number;
  /** Liquid that leaves with the vapour (kg/h). */
  carryOverKgH: number;
  /** PG lost overhead, as vapour and as droplets (kg/h). */
  pgLossKgH: number;
  /** Pressure drop across the mesh pad (mbar). */
  meshDpMbar: number;
  /** Height of the foam layer above the liquid (m). */
  foamHeightM: number;
  /** Top of the froth above the bottom tangent line (m). */
  frothTopM: number;

  // Liquid section
  levelPct: number;
  levelM: number;
  liquidHoldupM3: number;
  residenceMin: number;
  /** Time to fill from the set point to LAH with the outlet shut (min). */
  surgeToHighMin: number;
  /** Time to drain from the set point to LAL with the feed lost (min). */
  surgeToLowMin: number;

  // Control valves
  pv105OpeningPct: number;
  lv105OpeningPct: number;
  /** Pressure the drum actually runs at (bar abs). Higher than the set point when vacuum is lost. */
  actualPressureBar: number;

  // P-101 suction
  npshaM: number;
  npshrM: number;
  npshMarginRatio: number;

  warnings: FlashWarning[];
  /** Flash curve over drum pressure for the chart. */
  curve: FlashCurvePoint[];
}

/* ---------------------------------------------------------------- catalogues */

export interface FlashComponentRecord {
  id: string;
  tag: string;
  title: string;
  subsystem: 'vessel' | 'internals' | 'feed' | 'vapour' | 'liquid' | 'instrumentation' | 'supports';
  tier: 'core' | 'hydraulic' | 'instrumentation';
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: string[];
  liveValues: Record<string, string | number | boolean>;
}

export interface FlashComponentsCatalog {
  components: FlashComponentRecord[];
}

export interface FlashProvenanceEntry {
  id: string;
  label: string;
  category: string;
  citation: string;
  equation: string;
  scope: string;
}

export interface FlashProvenanceCatalog {
  entries: FlashProvenanceEntry[];
  modelBoundaries: string[];
}

export interface FlashAutopsyClue {
  id: string;
  title: string;
  detail: string;
  targetPartId: string;
}

export interface FlashAutopsyRecoveryCriteria {
  maxPoToColumnKgH?: number;
  maxCarryOverKgH?: number;
  maxLoadFrac?: number;
  minResidenceMin?: number;
  minNpshMarginRatio?: number;
  requireVacuum?: boolean;
  requireDemister?: boolean;
  maxFoamingPct?: number;
  minLevelPct?: number;
  maxLevelPct?: number;
}

export interface FlashAutopsyCase {
  id: string;
  caseNumber: string;
  title: string;
  symptomHeadline: string;
  symptomSummary: string;
  focusPartId: string;
  faultLabel: string;
  faultDiagnosis: string;
  recommendedFix: string;
  provenanceIds: string[];
  faultyInput: Partial<FlashInput>;
  /** A fix that recovers the case; checked by scripts/validate-flash.ts. */
  fixInput: Partial<FlashInput>;
  clues: FlashAutopsyClue[];
  suspects: Array<{ id: string; label: string; correct: boolean }>;
  recovery: FlashAutopsyRecoveryCriteria;
}

export interface FlashAutopsyCatalog {
  cases: FlashAutopsyCase[];
}

/** Design point: the plant's S-3 at 52 °C flashed at 0.15 bar abs. */
export const BASELINE_FLASH_INPUT: FlashInput = {
  feedFlowKgH: 13_504,
  feedTempC: 52,
  feedPoMolPct: 1.14,
  drumPressureBar: 0.15,
  vacuumOn: true,
  levelSetPct: 50,
  drumDiameterM: 1.2,
  demister: 'mesh',
  inletDevice: 'vane',
  foamingPct: 0,
};

export const FLASH_INPUT_LIMITS = {
  feedFlowKgH: [4_000, 24_000],
  feedTempC: [30, 90],
  feedPoMolPct: [0, 8],
  drumPressureBar: [0.1, 1.0],
  levelSetPct: [10, 95],
  drumDiameterM: [0.6, 1.8],
  foamingPct: [0, 100],
} as const;
