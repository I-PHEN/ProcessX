import { z } from 'zod';

export type CstrControlMode = 'manual' | 'auto_pid';
export type CstrBranchPreference = 'ignited' | 'extinguished';

export type CstrSafetyRegime =
  | 'extinguished'
  | 'normal'
  | 'elevated'
  | 'runaway'
  | 'boiling'
  | 'relief_venting';

export type CstrWarningCode =
  | 'EXTINGUISHED_BRANCH'
  | 'HIGH_TEMPERATURE'
  | 'THERMAL_RUNAWAY'
  | 'NUCLEATE_BOILING'
  | 'PSV_RELIEF_OPEN'
  | 'AGITATOR_TRIP'
  | 'UNBAFFLED_VORTEX'
  | 'JACKET_FOULING_HIGH'
  | 'VALVE_SATURATED'
  | 'LOW_CONVERSION'
  | 'PID_OSCILLATION';

export const CstrInputSchema = z.object({
  feedFlowM3s: z.number().min(0.0015).max(0.0080),
  feedConcMolM3: z.number().min(1500).max(5500),
  feedTempC: z.number().min(10.0).max(45.0),
  coolantFlowKgS: z.number().min(0.05).max(12.0),
  coolantInletTempC: z.number().min(5.0).max(38.0),
  agitatorRpm: z.number().min(0).max(240),
  jacketFouling: z.number().min(0.0).max(0.0020),
  bafflesInstalled: z.boolean(),
  controlMode: z.enum(['manual', 'auto_pid']),
  tempSetpointC: z.number().min(45.0).max(95.0),
  pidKc: z.number().min(0.02).max(1.8),
  pidTauISec: z.number().min(8.0).max(300.0),
  branchPreference: z.enum(['ignited', 'extinguished']),
});

export type CstrInput = z.infer<typeof CstrInputSchema>;

/**
 * Fixed industrial 1:1 metric ASME Section VIII Div. 1 jacketed CSTR geometry (SI).
 * Heat transfer jacket area (9.20 m²) = 1.416 m OD wetted barrel × 1.58 m jacket height
 * (7.03 m²) + 2:1 bottom ellipsoidal head (2.17 m²) = 9.20 m².
 */
export const CSTR_GEOMETRY = {
  unitTag: 'R-100',
  reactionName: 'Propylene Oxide Hydrolysis (PO + H₂O → PG, 0.05 wt% H₂SO₄)',
  vesselStandard: 'ASME VIII Div. 1 · 316L SS Wetted / SA-516-70 Jacket',
  volumeM3: 2.50,
  tankDiameterM: 1.40,
  tangentHeightM: 1.80,
  headDepthM: 0.35,
  jacketAreaM2: 9.20,
  jacketVolumeM3: 0.42,
  jacketGapM: 0.060,
  spiralPitchM: 0.28,
  wallThicknessM: 0.008,
  wallThermalK: 16.2, // 316L stainless steel W/(m·K)
  impellerDiameterM: 0.48,
  baffleWidthM: 0.12,
  baffleCountNominal: 4,
  normalBlanketPressureBar: 2.0,
  psvSetPressureBar: 3.6,
  psvFullOpenBar: 4.3,
  mawpBar: 4.5,
  designTempMaxC: 150.0,
  specTempMinC: 55.0,
  specTempMaxC: 82.0,
  specMinConversion: 0.78,
  specMaxPressureBar: 3.5,
  /** Lumped reactor + wetted metal thermal capacitance J/K (fluid + 316L shell share) */
  thermalMassCapJPerK: 2.50 * 935 * 2950 + 480 * 500,
  jacketCapJPerK: 0.42 * 997 * 4184 + 310 * 490,
} as const;

export const BASELINE_CSTR_INPUT: CstrInput = {
  feedFlowM3s: 0.0040,
  feedConcMolM3: 3250,
  feedTempC: 20.0,
  coolantFlowKgS: 7.0,
  coolantInletTempC: 14.0,
  agitatorRpm: 120,
  jacketFouling: 0.00010,
  bafflesInstalled: true,
  controlMode: 'manual',
  tempSetpointC: 75.0,
  pidKc: 0.22,
  pidTauISec: 70.0,
  branchPreference: 'ignited',
};

export interface CstrSteadyStateRoot {
  tempC: number;
  conversion: number;
  concMolM3: number;
  qGenKW: number;
  qRemKW: number;
  stable: boolean;
  label: 'extinguished' | 'saddle' | 'ignited';
}

export interface CstrVanHeerdenPoint {
  tempC: number;
  qGenKW: number;
  qRemKW: number;
  conversion: number;
}

export interface CstrMixingSummary {
  rpm: number;
  impellerRps: number;
  reynolds: number;
  froude: number;
  powerNumber: number;
  shaftPowerKW: number;
  motorPowerKW: number;
  torqueNm: number;
  tipSpeedMs: number;
  blendTime95Sec: number;
  vortexDepthM: number;
  vortexDepthNorm: number;
  effectiveMixFrac: number;
  hotspotDeltaC: number;
  bafflesActive: boolean;
  flowRegime: 'stagnant' | 'laminar' | 'transitional' | 'turbulent';
}

export interface CstrHeatTransferSummary {
  hiWm2K: number;
  hoWm2K: number;
  uCleanWm2K: number;
  uOverallWm2K: number;
  uaKWPerK: number;
  jacketVelocityMs: number;
  jacketDpKPa: number;
  jacketOutletTempC: number;
  foulingCleanlinessPct: number;
  resistances: {
    internalFilmPct: number;
    wallPct: number;
    foulingPct: number;
    jacketFilmPct: number;
    rInternal: number;
    rWall: number;
    rFouling: number;
    rJacket: number;
    rTotal: number;
  };
}

export interface CstrSafetySummary {
  regime: CstrSafetyRegime;
  vaporPressureBar: number;
  vesselPressureBar: number;
  bubblePointC: number;
  superheatC: number;
  boilIntensity: number;
  psvLiftFrac: number;
  psvVentKgS: number;
  qEvapKW: number;
}

export interface CstrDynamicState {
  timeSec: number;
  concMolM3: number;
  tempC: number;
  jacketTempC: number;
  measuredTempC: number;
  actualRpm: number;
  tv100Opening: number; // 0..1
  jacketFlowStage1: number; // 0..1 1st-stage spiral-jacket transport lag
  jacketFlowStage2: number; // 0..1 2nd-stage spiral-jacket transport lag
  valveBias: number; // 0..1 bumpless bias
  pidIntegral: number;
  lastErrorC: number;
  lastTempSampleSec: number;
  recentTempsC: number[];
}

export interface CstrDynamicPoint {
  timeSec: number;
  tempC: number;
  jacketTempC: number;
  jacketOutletTempC: number;
  conversionPct: number;
  pressureBar: number;
  tv100Pct: number;
}

export interface CstrResult {
  inputs: CstrInput;
  isDynamicSnapshot: boolean;
  dynamicTimeSec: number;
  tempC: number;
  measuredTempC: number;
  jacketTempC: number;
  jacketOutletTempC: number;
  concMolM3: number;
  conversion: number;
  rateMolM3S: number;
  residenceTimeSec: number;
  damkohler: number;
  adiabaticTempRiseK: number;
  qGenKW: number;
  qRemKW: number;
  qSensibleFeedKW: number;
  qJacketKW: number;
  qShaftKW: number;
  qNetKW: number;
  coolantFlowActualKgS: number;
  tv100OpeningPct: number;
  pidOutputPct: number;
  fv100OpeningPct: number;
  actualRpm: number;
  oscillationAmpC: number;
  mixing: CstrMixingSummary;
  heatTransfer: CstrHeatTransferSummary;
  safety: CstrSafetySummary;
  roots: CstrSteadyStateRoot[];
  activeRootIndex: number;
  vanHeerdenCurve: CstrVanHeerdenPoint[];
  massBalanceRelErr: number;
  energyBalanceRelErr: number;
  warnings: CstrWarningCode[];
  inSpec: boolean;
  solveTimeMs: number;
}

// ---- Catalog JSON Schema Types (Aligned with ProcessX V2 Arena Contract) ----

export interface CstrComponentRecord {
  id: string;
  tag: string;
  title: string;
  subsystem:
    | 'vessel'
    | 'jacket'
    | 'agitator'
    | 'top_head'
    | 'feed_skid'
    | 'coolant_skid'
    | 'discharge'
    | 'safety'
    | 'platform';
  tier: 'core' | 'mixing' | 'instrumentation';
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: string[];
  liveValues: Record<string, string | number | boolean>;
}

export interface CstrComponentsCatalog {
  components: CstrComponentRecord[];
}

export interface CstrProvenanceEntry {
  id: string;
  label: string;
  category: 'Kinetics' | 'Thermodynamics' | 'Heat Transfer' | 'Mixing' | 'Safety' | 'Control' | 'Standard';
  citation: string;
  equation: string;
  scope: string;
}

export interface CstrProvenanceCatalog {
  entries: CstrProvenanceEntry[];
  modelBoundaries: string[];
}

export interface CstrAutopsyRecoveryCriteria {
  minConversion?: number;
  minTempC?: number;
  maxTempC?: number;
  maxPressureBar?: number;
  maxFoulingSharePct?: number;
  minEffectiveMixFrac?: number;
  maxVortexDepthNorm?: number;
  maxOscillationAmpC?: number;
}

export interface CstrAutopsyCase {
  id: string;
  caseNumber: string;
  title: string;
  severity: 'critical' | 'warning' | 'moderate';
  symptomHeadline: string;
  symptomSummary: string;
  focusPartId: string;
  recommendedCameraPreset: string;
  faultLabel: string;
  faultDiagnosis: string;
  recommendedFix: string;
  recommendedDynamicMode?: boolean;
  provenanceIds: string[];
  faultInput: CstrInput;
  recoveryExampleInput: CstrInput;
  clues: Array<{
    id: string;
    title: string;
    hint: string;
    targetPartId: string;
    cameraPreset: string;
    shellMode: 'assembled' | 'cutaway' | 'glass';
    colorMode: 'realistic' | 'temperature' | 'conversion' | 'fouling';
  }>;
  recoveryCriteria: CstrAutopsyRecoveryCriteria;
}

export interface CstrAutopsyCasesCatalog {
  cases: CstrAutopsyCase[];
}

export interface CstrGuideChapter {
  id: string;
  number: number;
  title: string;
  tagline: string;
  durationHint: string;
  narrative: string;
  targetPartId: string;
  cameraPreset: string;
  shellMode: 'assembled' | 'cutaway' | 'glass';
  colorMode: 'realistic' | 'temperature' | 'conversion' | 'fouling';
  flowPath: boolean;
  heatPath: boolean;
  explode: number;
  workbenchTab: 'operate' | 'van_heerden' | 'trends' | 'provenance';
  suggestedInput: Partial<CstrInput>;
  keyTakeaways: string[];
  provenanceIds: string[];
}

export interface CstrGuideChaptersCatalog {
  chapters: CstrGuideChapter[];
}
