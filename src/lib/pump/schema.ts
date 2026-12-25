/**
 * P-100 centrifugal feed pump: inputs, solved result and catalogue types.
 *
 * The pump is an ISO 2858 / EN 733 end-suction overhung pump (size 40-200) on a VFD, lifting
 * water-like feed from suction tank T-100 through strainer and isolation valve HV-101, then through
 * check valve, flow control valve FV-100 and 2" line to reactor R-100. A standby twin (P-100B)
 * can run in parallel.
 */

export interface PumpInput {
  /** Motor speed set on the VFD (rpm). Nameplate 2950 rpm at 50 Hz. */
  speedRpm: number;
  /** Impeller diameter after trimming (mm). Casing takes 170 to 219 mm. */
  impellerDiaMm: number;
  /** Discharge flow control valve FV-100 opening (%); 0 is shut. */
  valveOpeningPct: number;
  /** Suction isolation gate valve HV-101 opening (%). Meant to be fully open. */
  suctionValveOpeningPct: number;
  /** Liquid level in T-100 above the pump centreline (m); negative means a suction lift. */
  tankLevelM: number;
  /** Gas-space pressure in T-100 (kPa absolute). */
  tankPressureKPa: number;
  /** Liquid temperature (°C). Sets vapour pressure, density and viscosity. */
  liquidTempC: number;
  /** Pressure in R-100 where the line discharges (bar gauge). */
  destPressureBarG: number;
  /** Height of the R-100 inlet above the pump centreline (m). */
  staticLiftM: number;
  /** Suction strainer blockage (% of open area). */
  strainerBlockagePct: number;
  /** Diametral wear-ring clearance (mm). 0.30 mm new; usually renewed once it has doubled. */
  wearRingClearanceMm: number;
  /** Free gas entrained in the suction (% by volume). */
  gasVolPct: number;
  /** Motor wired backwards: the impeller spins the wrong way. */
  reverseRotation: boolean;
  /** Pumps on line: 1 (see `dutyPump`) or 2 (A and B in parallel). */
  pumpsRunning: 1 | 2;
  /** Which pump works when only one does. The spare has clean parts and its own inlet valve. Unset means A. */
  dutyPump?: 'A' | 'B';
}

export type PumpRegion =
  | 'no_flow'
  | 'deadhead'
  | 'below_mcsf'
  | 'recirculation'
  | 'aor_low'
  | 'por'
  | 'aor_high'
  | 'runout';

export type CavitationState = 'none' | 'incipient' | 'cavitating' | 'breakdown';

export type PumpWarningCode =
  | 'DEADHEAD'
  | 'NO_FLOW'
  | 'BELOW_MCSF'
  | 'SUCTION_RECIRCULATION'
  | 'OUTSIDE_POR'
  | 'RUNOUT'
  | 'NPSH_MARGIN_LOW'
  | 'CAVITATION'
  | 'GAS_BINDING'
  | 'GAS_LOCK'
  | 'REVERSE_ROTATION'
  | 'WORN_WEAR_RINGS'
  | 'STRAINER_BLOCKED'
  | 'SUCTION_THROTTLED'
  | 'MOTOR_OVERLOAD'
  | 'HIGH_VIBRATION'
  | 'FEED_SHORT'
  | 'VALVE_WASTE';

export interface PumpWarning {
  code: PumpWarningCode;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface PumpCurvePoint {
  /** Total flow (m³/h). */
  q: number;
  /** Delivered head with every active fault and cavitation (m). */
  head: number;
  /** Design head at this speed and trim with no faults (m). */
  headDesign: number;
  /** One pump on its own, for parallel operation (m). */
  headSingle: number;
  /** System curve (m). */
  system: number;
  /** Pump efficiency (%). */
  efficiencyPct: number;
  /** NPSH required, 3% head drop (m). */
  npshr: number;
  /** NPSH available at the suction flange (m). */
  npsha: number;
  /** Shaft power per pump (kW). */
  powerKW: number;
}

export interface PumpResult {
  inputs: PumpInput;

  // Fluid
  rhoKgM3: number;
  muPaS: number;
  vapourPressureKPa: number;

  // Operating point
  flowM3h: number;
  flowLs: number;
  /** Flow through each running pump (m³/h). */
  flowPerPumpM3h: number;
  headM: number;
  /** BEP flow of one pump at this speed and trim (m³/h). */
  bepFlowM3h: number;
  bepHeadM: number;
  /** Flow per pump as a fraction of its BEP flow. */
  bepRatio: number;
  region: PumpRegion;
  /** Minimum continuous stable flow per pump (m³/h). */
  mcsfM3h: number;
  /** Preferred operating region per pump (m³/h). */
  porM3h: [number, number];
  shutoffHeadM: number;

  // Efficiency and power
  efficiencyPct: number;
  /** Efficiency lost to faults compared with a healthy pump at the same flow (points). */
  efficiencyLossPts: number;
  hydraulicPowerKW: number;
  shaftPowerKW: number;
  /** Shaft power per pump (kW). */
  shaftPowerPerPumpKW: number;
  motorRatedKW: number;
  motorLoadPct: number;
  motorEfficiencyPct: number;
  electricalPowerKW: number;
  motorCurrentA: number;
  /** Energy lost across FV-100 as electrical input (kW). */
  valveLossKW: number;
  annualEnergyMWh: number;
  annualCostUsd: number;
  /** Same flow with FV-100 wide open and the VFD slowed instead. */
  vfdAlternative: { speedRpm: number; electricalPowerKW: number; savingKW: number; feasible: boolean } | null;

  // Suction side
  npshaM: number;
  npshrM: number;
  npshMarginM: number;
  /** NPSHa / NPSHr. */
  npshMarginRatio: number;
  cavitation: CavitationState;
  /** 0 = none, 1 = full breakdown; drives bubbles and noise. */
  cavitationIntensity: number;
  /** Fractional head lost to cavitation at the operating point. */
  cavitationHeadDrop: number;
  /** Fractional head lost to entrained gas. */
  gasHeadDrop: number;

  // Pressures (bar gauge) and velocities
  suctionPressureBarG: number;
  dischargePressureBarG: number;
  strainerDpKPa: number;
  valveDpBar: number;
  suctionVelocityMs: number;
  dischargeVelocityMs: number;
  suctionFrictionM: number;
  dischargeFrictionM: number;
  valveHeadM: number;
  staticHeadM: number;
  reSuction: number;

  // Mechanical
  /** Internal leakage past the wear rings beyond a new pump's (m³/h). */
  extraLeakageM3h: number;
  radialLoadN: number;
  vibrationMmS: number;
  vibrationZone: 'A' | 'B' | 'C' | 'D';
  /** Liquid temperature rise through the pump (°C). */
  temperatureRiseC: number;
  /** Casing heat-up rate if the pump runs with no flow (°C/min). */
  deadheadHeatingCPerMin: number;
  /** Minutes until the trapped liquid would reach its boiling point when deadheaded. */
  deadheadMinutesToFlash: number | null;

  // Pump character
  specificSpeedNq: number;
  suctionSpecificSpeedUs: number;

  /** Curves for the chart, flow from zero to past runout. */
  curves: PumpCurvePoint[];
  warnings: PumpWarning[];
}

/* ---------------------------------------------------------------- catalogues */

export interface PumpComponentRecord {
  id: string;
  tag: string;
  title: string;
  subsystem: 'casing' | 'rotor' | 'drive' | 'suction' | 'discharge' | 'instrumentation' | 'supports';
  tier: 'core' | 'hydraulic' | 'instrumentation';
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: string[];
  liveValues: Record<string, string | number | boolean>;
}

export interface PumpComponentsCatalog {
  components: PumpComponentRecord[];
}

export interface PumpProvenanceEntry {
  id: string;
  label: string;
  category: string;
  citation: string;
  equation: string;
  scope: string;
}

export interface PumpProvenanceCatalog {
  entries: PumpProvenanceEntry[];
  modelBoundaries: string[];
}

export interface PumpAutopsyClue {
  id: string;
  title: string;
  detail: string;
  targetPartId: string;
}

export interface PumpAutopsyRecoveryCriteria {
  minFlowM3h?: number;
  minNpshMarginRatio?: number;
  maxVibrationMmS?: number;
  minEfficiencyPct?: number;
  maxMotorLoadPct?: number;
  requireForwardRotation?: boolean;
  maxGasVolPct?: number;
  maxStrainerBlockagePct?: number;
  maxWearRingClearanceMm?: number;
  minSuctionValveOpeningPct?: number;
  minBepRatio?: number;
  maxPumpsRunning?: number;
}

export interface PumpAutopsyCase {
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
  faultyInput: Partial<PumpInput>;
  /** A fix that recovers the case; checked by scripts/validate-pump.ts. */
  fixInput: Partial<PumpInput>;
  clues: PumpAutopsyClue[];
  suspects: Array<{ id: string; label: string; correct: boolean }>;
  recovery: PumpAutopsyRecoveryCriteria;
}

export interface PumpAutopsyCatalog {
  cases: PumpAutopsyCase[];
}

/** Design point: P-100A alone, healthy, feeding R-100 at about 4 L/s. */
export const BASELINE_PUMP_INPUT: PumpInput = {
  speedRpm: 2950,
  impellerDiaMm: 209,
  valveOpeningPct: 63,
  suctionValveOpeningPct: 100,
  tankLevelM: 2.5,
  tankPressureKPa: 101.3,
  liquidTempC: 20,
  destPressureBarG: 1.5,
  staticLiftM: 8,
  strainerBlockagePct: 0,
  wearRingClearanceMm: 0.3,
  gasVolPct: 0,
  reverseRotation: false,
  pumpsRunning: 1,
};

/** The spare is doing the work and P-100A stands still. */
export const onSpare = (i: Pick<PumpInput, 'pumpsRunning' | 'dutyPump'>): boolean => i.pumpsRunning === 1 && i.dutyPump === 'B';
