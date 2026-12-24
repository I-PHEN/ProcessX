import { z } from 'zod';

export type HxFlowArrangement = 'counter-current' | 'co-current';
export type HxTubePasses = 1 | 2;

export const HeatExchangerInputSchema = z
  .object({
    mHotKgS: z.number().min(2.0).max(20.0),
    tHotInC: z.number().min(80.0).max(160.0),
    mColdKgS: z.number().min(3.0).max(25.0),
    tColdInC: z.number().min(10.0).max(40.0),
    foulingFactor: z.number().min(0.0).max(0.002),
    baffleCount: z.number().int().min(3).max(14),
    baffleCutPct: z.number().min(15.0).max(45.0),
    pluggedTubePct: z.number().min(0.0).max(60.0),
    flowArrangement: z.enum(['counter-current', 'co-current']),
    tubePasses: z.union([z.literal(1), z.literal(2)]),
  })
  .refine((val) => val.tHotInC > val.tColdInC + 10, {
    message: 'Hot toluene inlet must be at least 10 °C above cooling water inlet',
    path: ['tHotInC'],
  });

export type HeatExchangerInput = z.infer<typeof HeatExchangerInputSchema>;

/** Fixed industrial TEMA-AES single-phase toluene cooler geometry (SI metric). */
export const HX_GEOMETRY = {
  unitTag: 'E-100',
  temaType: 'AES',
  shellIdM: 0.368,
  bundleOtlM: 0.338,
  tubeOdM: 0.01905,
  tubeIdM: 0.01575,
  tubePitchM: 0.0254,
  tubePitchLayout: '30-deg triangular',
  tubeLengthM: 4.0,
  totalTubes: 128,
  tubeWallK: 385.0, // Copper C12200 W/(m*K)
  sealingStripPairs: 1,
  shellPressureBar: 4.0,
  tubePressureBar: 3.5,
  targetTHotOutMaxC: 70.0,
} as const;

export const BASELINE_HX_INPUT: HeatExchangerInput = {
  mHotKgS: 7.2,
  tHotInC: 130.0,
  mColdKgS: 12.0,
  tColdInC: 25.0,
  foulingFactor: 0.00015,
  baffleCount: 10,
  baffleCutPct: 25.0,
  pluggedTubePct: 0.0,
  flowArrangement: 'counter-current',
  tubePasses: 2,
};

export type HxWarningCode =
  | 'HIGH_FOULING'
  | 'SHELL_DP_HIGH'
  | 'TUBE_DP_HIGH'
  | 'TEMP_CROSS_PENALTY'
  | 'LOW_REYNOLDS'
  | 'PLUGGED_TUBES'
  | 'COCURRENT_PINCH'
  | 'OFF_SPEC_OUTLET';

export interface HxAxialNode {
  z: number; // Normalized [0..1] from hot inlet / shell front
  zMeters: number;
  tHotC: number;
  tColdC: number;
  tColdPass1C?: number;
  tColdPass2C?: number;
  deltaTC: number;
  localFluxKWm2: number;
}

export interface HxResistanceBreakdown {
  shellFilmPct: number;
  wallPct: number;
  foulingPct: number;
  tubeFilmPct: number;
  rShell: number;
  rWall: number;
  rFouling: number;
  rTube: number;
  rTotal: number;
}

export interface BellDelawareSummary {
  reShell: number;
  prShell: number;
  vShellMs: number;
  crossFlowAreaM2: number;
  baffleSpacingM: number;
  jIdeal: number;
  hIdealWm2K: number;
  Jc: number;
  Jl: number;
  Jb: number;
  Jr: number;
  Js: number;
  bypassFraction: number;
  hoWm2K: number;
  deltaPShellKPa: number;
}

export interface TubeHydraulicsSummary {
  activeTubes: number;
  effectivePasses: 1 | 2;
  tubesPerPass: number;
  reTube: number;
  prTube: number;
  vTubeMs: number;
  frictionFactor: number;
  nuTube: number;
  hiWm2K: number;
  deltaPTubeKPa: number;
}

export interface HxFluidPropertiesSnapshot {
  hotBulkC: number;
  coldBulkC: number;
  rhoHotKgM3: number;
  cpHotJKgK: number;
  muHotPaS: number;
  kHotWmK: number;
  rhoColdKgM3: number;
  cpColdJKgK: number;
  muColdPaS: number;
  kColdWmK: number;
}

export interface HeatExchangerResult {
  inputs: HeatExchangerInput;
  tHotOutC: number;
  tColdOutC: number;
  dutyW: number;
  dutyMW: number;
  dutyHotW: number;
  dutyColdW: number;
  areaCleanM2: number;
  areaActiveM2: number;
  uCleanWm2K: number;
  uOverallWm2K: number;
  foulingCleanlinessPct: number;
  effectiveness: number;
  ntu: number;
  cHotWK: number;
  cColdWK: number;
  cMinWK: number;
  cMaxWK: number;
  cRatio: number;
  lmtdCounterC: number;
  ftCorrection: number;
  effectiveDeltaTC: number;
  deltaTMinApproachC: number;
  energyBalanceErrRel: number;
  rateClosureErrRel: number;
  bellDelaware: BellDelawareSummary;
  tubeSide: TubeHydraulicsSummary;
  resistances: HxResistanceBreakdown;
  properties: HxFluidPropertiesSnapshot;
  axialProfile: HxAxialNode[];
  warnings: HxWarningCode[];
  inSpec: boolean;
  solveTimeMs: number;
}

export interface HxProvenanceEntry {
  id: string;
  label: string;
  category: 'Standard' | 'Correlation' | 'Thermodynamics' | 'Maintenance' | 'Properties';
  citation: string;
  equation: string;
  scope: string;
}

export interface HxProvenanceCatalog {
  entries: HxProvenanceEntry[];
  modelBoundaries: string[];
}

export interface HxComponentRecord {
  id: string;
  tag: string;
  title: string;
  subsystem: 'shell' | 'bundle' | 'head' | 'nozzles' | 'instrumentation' | 'supports';
  tier: 'core' | 'hydraulic' | 'instrumentation';
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: string[];
  liveValues: Record<string, string | number | boolean>;
}

export interface HxComponentsCatalog {
  components: HxComponentRecord[];
}

export interface HxAutopsyRecoveryCriteria {
  maxTHotOutC?: number;
  maxShellDpKPa?: number;
  maxTubeDpKPa?: number;
  minFt?: number;
  maxFoulingSharePct?: number;
  minBypassJcJb?: number;
  requireArrangement?: HxFlowArrangement;
}

export interface HxAutopsyCase {
  id: string;
  caseNumber: string;
  title: string;
  symptomHeadline: string;
  symptomSummary: string;
  focusPartId: string;
  recommendedCameraPreset: string;
  faultLabel: string;
  faultDiagnosis: string;
  recommendedFix: string;
  provenanceIds: string[];
  faultyInput: HeatExchangerInput;
  recoveryExampleInput: HeatExchangerInput;
  clues: Array<{
    id: string;
    title: string;
    hint: string;
    targetPartId: string;
    cameraPreset: string;
    shellMode: 'assembled' | 'cutaway' | 'glass';
    colorMode: 'realistic' | 'temperature' | 'fouling';
  }>;
  recoveryCriteria: HxAutopsyRecoveryCriteria;
}

export interface HxAutopsyCasesCatalog {
  cases: HxAutopsyCase[];
}

export interface HxGuideChapter {
  id: string;
  number: number;
  title: string;
  tagline: string;
  durationHint: string;
  narrative: string;
  targetPartId: string;
  cameraPreset: string;
  shellMode: 'assembled' | 'cutaway' | 'glass';
  colorMode: 'realistic' | 'temperature' | 'fouling';
  flowPath: boolean;
  heatPath: boolean;
  explode: number;
  workbenchTab: 'operate' | 'profile' | 'hydraulics' | 'provenance';
  suggestedInput: Partial<HeatExchangerInput>;
  keyTakeaways: string[];
  provenanceIds: string[];
}

export interface HxGuideChaptersCatalog {
  chapters: HxGuideChapter[];
}
