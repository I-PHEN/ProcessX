import { z } from 'zod';

export type ProvenanceTier = 'literature' | 'eos_correlation' | 'idealization';

export interface ProvenanceEntry {
  id: string;
  label: string;
  tier: ProvenanceTier;
  valueSummary: string;
  source: string;
  validityRange: string;
  notes: string;
}

export interface LimitationEntry {
  id: string;
  phenomenon: string;
  reason: string;
  requiredModel: string;
}

export interface ProvenanceCatalog {
  modelVersion: string;
  mixture: {
    system: string;
    lightKey: { formula: string; name: string; mw: number };
    heavyKey: { formula: string; name: string; mw: number };
  };
  stageConvention: {
    condenser: string;
    trays: string;
    reboiler: string;
    pressureProfile: string;
  };
  entries: ProvenanceEntry[];
  limitations: LimitationEntry[];
}

export interface StaticComponentDef {
  id: string;
  tag: string;
  title: string;
  summary: string;
  detail: string;
  equation: string;
  presetId: string;
  linkedTelemetry: string[];
  provenanceIds: string[];
}

export interface TrayTemplateDef {
  tagPrefix: string;
  titleFormat: string;
  summary: string;
  detail: string;
  equation: string;
  presetId: string;
  linkedTelemetry: string[];
  provenanceIds: string[];
}

export interface ComponentsCatalog {
  components: StaticComponentDef[];
  trayTemplate: TrayTemplateDef;
}

export interface TrayDesignInput {
  columnDiameterM: number;
  traySpacingM: number;
  weirHeightM: number;
  holeAreaFrac: number;
}

export const DEFAULT_TRAY_DESIGN: TrayDesignInput = {
  columnDiameterM: 3.1,
  traySpacingM: 0.6,
  weirHeightM: 0.05,
  holeAreaFrac: 0.08,
};

export const DistillationInputSchema = z
  .object({
    feedFlow: z.number().finite().min(50).max(2000),
    zFeed: z.number().finite().min(0.1).max(0.9),
    feedTempC: z.number().finite().min(20).max(160),
    feedPressureBar: z.number().finite().min(1.0).max(3.0).default(1.3),
    distillateFrac: z.number().finite().min(0.1).max(0.9),
    refluxRatio: z.number().finite().min(0.2).max(8.0),
    stages: z.number().int().min(6).max(20),
    feedStage: z.number().int().min(2),
    columnDiameterM: z.number().finite().min(0.8).max(6.0).optional(),
    traySpacingM: z.number().finite().min(0.2).max(0.9).optional(),
    weirHeightM: z.number().finite().min(0.015).max(0.12).optional(),
    holeAreaFrac: z.number().finite().min(0.04).max(0.18).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.feedStage >= val.stages) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['feedStage'],
        message: `feedStage (${val.feedStage}) must be strictly less than total stages (${val.stages}) because stage ${val.stages} is the partial reboiler.`,
      });
    }
  });

export type DistillationInput = z.infer<typeof DistillationInputSchema>;

export const BASELINE_INPUT: DistillationInput = {
  feedFlow: 500,
  zFeed: 0.45,
  feedTempC: 103,
  feedPressureBar: 1.3,
  distillateFrac: 0.455,
  refluxRatio: 2.5,
  stages: 14,
  feedStage: 7,
  columnDiameterM: DEFAULT_TRAY_DESIGN.columnDiameterM,
  traySpacingM: DEFAULT_TRAY_DESIGN.traySpacingM,
  weirHeightM: DEFAULT_TRAY_DESIGN.weirHeightM,
  holeAreaFrac: DEFAULT_TRAY_DESIGN.holeAreaFrac,
};

export interface StageState {
  stageIndex: number;
  componentId: string;
  section: 'rectifying' | 'feed' | 'stripping' | 'reboiler';
  x: number;
  y: number;
  tempC: number;
  pressureBar: number;
}

export interface PointXY {
  x: number;
  y: number;
}

export interface StaircaseStep {
  stageIndex: number;
  componentId: string;
  x: number;
  y: number;
  /** Vertical drop from operating line/feed to equilibrium curve, then horizontal step to next stage */
  fromY: number;
  toNextY: number;
  section: 'rectifying' | 'feed' | 'stripping' | 'reboiler';
}

export interface McCabeThieleData {
  equilibriumCurve: PointXY[];
  diagonal: [PointXY, PointXY];
  qLine: [PointXY, PointXY];
  rectifyingLine: [PointXY, PointXY];
  strippingLine: [PointXY, PointXY];
  qIntersection: PointXY;
  staircase: StaircaseStep[];
  idealStaircase?: StaircaseStep[];
  idealXD?: number;
  idealXB?: number;
  pinchPoint: PointXY | null;
}

export type WarningCode =
  | 'INFEASIBLE_INTERNAL_FLOWS'
  | 'PINCH_ZONE'
  | 'NEAR_PINCH'
  | 'SUBOPTIMAL_FEED_STAGE'
  | 'MASS_BALANCE_CEILING'
  | 'LOW_REFLUX_MARGIN'
  | 'COLD_FEED_HIGH_DUTY'
  | 'SUPERHEATED_FEED'
  | 'JET_FLOODING'
  | 'NEAR_FLOOD'
  | 'DOWNCOMER_FLOOD'
  | 'TRAY_WEEPING'
  | 'TRAY_DUMPING';

export type HydraulicRegime =
  | 'normal'
  | 'near_flood'
  | 'flooding'
  | 'downcomer_flood'
  | 'weeping'
  | 'dumping'
  | 'infeasible';

export interface SectionHydraulics {
  section: 'rectifying' | 'stripping';
  vaporFlowKmolH: number;
  liquidFlowKmolH: number;
  rhoV: number;
  rhoL: number;
  sigmaNm: number;
  flowParameterFlv: number;
  csbMs: number;
  floodVelocityMs: number;
  netVelocityMs: number;
  holeVelocityMs: number;
  minHoleVelocityMs: number;
  jetFloodFrac: number;
  weirCrestM: number;
  clearLiquidM: number;
  dryDropM: number;
  totalHeadM: number;
  trayDeltaPBar: number;
  downcomerLossM: number;
  downcomerBackupM: number;
  downcomerBackupFrac: number;
  weepRatio: number;
  entrainmentPsi: number;
  stageEfficiency: number;
}

export interface HydraulicsSummary {
  design: {
    columnDiameterM: number;
    traySpacingM: number;
    weirHeightM: number;
    holeAreaFrac: number;
    holeDiameterM: number;
    downcomerAreaFrac: number;
    totalAreaM2: number;
    activeAreaM2: number;
    netAreaM2: number;
    holeAreaM2: number;
    weirLengthM: number;
  };
  rectifying: SectionHydraulics;
  stripping: SectionHydraulics;
  maxJetFloodFrac: number;
  maxDowncomerBackupFrac: number;
  maxWeepRatio: number;
  governingSection: 'rectifying' | 'stripping';
  columnDeltaPBar: number;
  effectiveEfficiency: number;
  efficiencyDegraded: boolean;
  regime: HydraulicRegime;
  regimeLabel: string;
}

export interface SolverWarning {
  code: WarningCode;
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface BalanceDiagnostics {
  overallBalanceError: number;
  componentBalanceError: number;
  energyBalanceError: number;
  maxStageBalanceError: number;
  warnings: SolverWarning[];
}

export interface UtilityEconomics {
  steamCostPerHr: number;
  cwCostPerHr: number;
  annualUtilityK: number;
}

export interface DistillationResult {
  modelVersion: string;
  feasible: boolean;
  pinched: boolean;
  inputs: DistillationInput;
  D: number;
  B: number;
  L: number;
  V: number;
  Lbar: number;
  Vbar: number;
  boilupRatio: number;
  xD: number;
  xB: number;
  yB: number;
  xDMaxMassBalance: number;
  benzeneRecovery: number;
  distillateTpd: number;
  bottomsTpd: number;
  alpha: number;
  q: number;
  Rmin: number;
  Nmin: number;
  optimalFeedStage: number;
  TtopC: number;
  TbotC: number;
  TdewTopC: number;
  TdewBotC: number;
  QcMW: number;
  QrMW: number;
  utilities: UtilityEconomics;
  hydraulics: HydraulicsSummary;
  stages: StageState[];
  mccabeThiele: McCabeThieleData;
  diagnostics: BalanceDiagnostics;
  assumptions: string[];
  limitations: string[];
  provenanceIds: string[];
}

export const CompareRequestSchema = z.object({
  baseline: DistillationInputSchema,
  current: DistillationInputSchema,
});

export interface InputDelta {
  field: keyof DistillationInput;
  label: string;
  unit: string;
  baseline: number;
  current: number;
  delta: number;
}

export interface StageDelta {
  stageIndex: number;
  componentId: string;
  deltaX: number;
  deltaY: number;
  deltaTempC: number;
}

export interface CompareResult {
  baseline: DistillationResult;
  current: DistillationResult;
  changedInputs: InputDelta[];
  deltaXD: number;
  deltaXB: number;
  deltaQcMW: number;
  deltaQrMW: number;
  deltaR: number;
  deltaQ: number;
  deltaRmin: number;
  deltaAnnualUtilityK: number;
  deltaFloodFrac: number;
  deltaColumnDeltaPBar: number;
  deltaEfficiency: number;
  stageDeltas: StageDelta[];
  specStatus: {
    xDTarget: number;
    xBTarget: number;
    xDMet: boolean;
    xBMet: boolean;
    bothMet: boolean;
  };
}

export interface ComponentRecord {
  id: string;
  tag: string;
  title: string;
  summary: string;
  detail: string;
  equation: string;
  presetId: string;
  stageIndex?: number;
  section?: 'rectifying' | 'feed' | 'stripping' | 'reboiler';
  liveValues: Record<string, string | number | boolean>;
  provenance: ProvenanceEntry[];
  assumptions: string[];
  limitations: LimitationEntry[];
}

export interface AutopsyCase {
  id: string;
  number: string;
  title: string;
  severity: 'critical' | 'warning';
  tagline: string;
  plantBrief: string;
  faultyInput: DistillationInput;
  hiddenFaultField: keyof DistillationInput;
  faultOptionId?: string;
  faultLabel: string;
  faultDiagnosis: string;
  recoveryTarget: {
    minXD: number;
    maxXB: number;
    maxQrMW?: number;
    maxFloodFrac?: number;
    maxWeepRatio?: number;
    note: string;
  };
  clues: Array<{
    step: number;
    label: string;
    focusPart: string;
    presetId: string;
    clueText: string;
  }>;
  recommendedFix: Partial<DistillationInput>;
  postMortem: string;
  provenanceIds: string[];
}

export interface AutopsyCasesCatalog {
  baseline: DistillationInput;
  spec: { minXD: number; maxXB: number };
  cases: AutopsyCase[];
}

export interface GuideChapter {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  body: string;
  equation: string;
  cameraPreset: string;
  shellMode: 'assembled' | 'cutaway' | 'glass';
  colorMode: 'realistic' | 'composition' | 'temperature';
  overlays: {
    flowPath: boolean;
    heatPath: boolean;
    explode: number;
  };
  highlightPart: string;
  specOverride?: Partial<DistillationInput>;
  provenanceIds: string[];
}

export interface GuideChaptersCatalog {
  chapters: GuideChapter[];
}
