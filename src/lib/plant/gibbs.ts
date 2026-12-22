import { z } from 'zod';
import autopsyCatalogJson from '@/data/plant/autopsy-cases.json';
import {
  emitTextProgressively,
  type GeminiContent,
  type GibbsExtras,
  type GibbsGroundingEvent,
  groundingEvent,
  type ReceiptSource,
  runGibbsTurn,
  selectGibbsModels,
} from '@/lib/gibbs/engine';
import { formatGibbsEnvironmentPrompt, GibbsPhysicsAudioSchema } from '@/lib/gibbs/environment';
import { composeGibbsSystemPrompt } from '@/lib/gibbs/learner';
import { retrievePlantContext, retrievePlantTopics } from './rag';
import {
  BASELINE_PLANT_INPUT,
  BASELINE_V102_INPUT,
  type PlantAutopsyCasesCatalog,
  type PlantFocusId,
  type PlantInput,
  PlantInputSchema,
  type PlantResult,
} from './schema';
import { solvePlant } from './solver';
import { isPlantPartId, type PlantPartId } from './stageAnchors';
import { isPlantChemicalTrack, type PlantChemicalTrackId } from './stageChemicals';
import { formatPlantReadout, isPlantReadoutKey, type PlantReadoutKey } from './stageReadouts';
import { COLOR_MODES_3D, type ColorMode3D } from '@/lib/three/types';

const autopsyCatalog = autopsyCatalogJson as PlantAutopsyCasesCatalog;

export const PLANT_GIBBS_MODELS = selectGibbsModels();

const PLANT_WALKTHROUGH_STOPS = [
  'stop_01_job',
  'stop_02_r100',
  'stop_03_heat',
  'stop_04_e100',
  'stop_05_v102',
  'stop_06_t101',
  'stop_07_your_turn',
] as const;
export type PlantWalkthroughStopId = (typeof PLANT_WALKTHROUGH_STOPS)[number];

export const PlantGibbsChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(6000),
});

const TankContextSchema = z.object({
  levelPct: z.number(),
  setPointPct: z.number(),
  mode: z.enum(['auto', 'manual']),
  tuning: z.enum(['tight', 'standard', 'averaging']),
  valvePct: z.number(),
  inM3h: z.number(),
  outM3h: z.number(),
  tempC: z.number().optional(),
});

export const PlantGibbsUiContextSchema = z.object({
  mode: z.enum(['guide', 'lab', 'autopsy', 'quiz']),
  workbenchTab: z.enum(['operate', 'tanks', 'streams', 'autopsy', 'sources']),
  focusedUnit: z.enum(['overview', 'r100', 'e100', 't101']),
  drawerOpen: z.boolean(),
  input: PlantInputSchema,
  baselineInput: PlantInputSchema.nullable(),
  viewingBaseline: z.boolean(),
  shellMode: z.enum(['assembled', 'cutaway', 'glass']),
  colorMode: z.enum(COLOR_MODES_3D),
  overlays: z.object({
    flowPath: z.boolean(),
    heatPath: z.boolean(),
    isolate: z.boolean(),
    ghost: z.boolean().optional(),
    pidTags: z.boolean().optional(),
    explode: z.number().min(0).max(1),
  }),
  activePresetId: z.string(),
  activeAutopsyId: z.string().nullable().default(null),
  revealedClueCount: z.number().int().min(0).max(10).default(0),
  autopsySolved: z.boolean().default(false),
  /** Live tank farm, rounded: the dynamic part of the plant the steady solve does not hold. */
  tanks: z
    .object({
      plantTimeMin: z.number().min(0),
      speed: z.number().min(0).max(600),
      t100: TankContextSchema,
      t102: TankContextSchema,
      standingAlarms: z.array(z.string().max(24)).max(8),
      e104: z
        .object({
          productOutC: z.number(),
          setPointC: z.number(),
          tv104BypassPct: z.number(),
          dutyKW: z.number(),
          atLimit: z.boolean(),
          cwInService: z.boolean(),
        })
        .optional(),
    })
    .optional(),
  /** Set while the "Start with Gibbs" walkthrough is paused for a question. */
  walkthroughStep: z
    .object({
      title: z.string().max(80),
      index: z.number().int().min(1).max(20),
      total: z.number().int().min(1).max(20),
      narration: z.string().max(400),
    })
    .optional(),
  cinemaMode: z.boolean().optional(),
  physicsAudio: GibbsPhysicsAudioSchema.optional(),
});

export const PlantGibbsRequestSchema = z.object({
  equipment: z.literal('plant'),
  messages: z.array(PlantGibbsChatMessageSchema).min(1).max(20),
  context: PlantGibbsUiContextSchema,
});

export type PlantGibbsUiContext = z.infer<typeof PlantGibbsUiContextSchema>;
export type PlantGibbsRequest = z.infer<typeof PlantGibbsRequestSchema>;

export interface PlantStageActionPatch {
  labels?: Array<{ at: PlantPartId; readout: PlantReadoutKey }>;
  chemicals?: { streams: PlantChemicalTrackId[]; basis?: 'mass' | 'mole' } | null;
  highlightedPartId?: PlantPartId | null;
}

export type PlantGibbsClientAction =
  | {
      kind: 'focus_plant_unit';
      narration: string;
      focusedUnit: PlantFocusId;
      cameraPreset?: string;
      shellMode?: 'assembled' | 'cutaway' | 'glass';
      colorMode?: ColorMode3D;
      flowPath?: boolean;
      heatPath?: boolean;
      pidTags?: boolean;
      explode?: number;
      cinemaMode?: boolean;
      physicsAudioEnabled?: boolean;
      mode?: 'guide' | 'lab' | 'autopsy' | 'quiz';
      stage?: PlantStageActionPatch;
    }
  | {
      kind: 'update_plant_controls';
      narration: string;
      nextInput: PlantInput;
      pinBaselineFirst?: boolean;
      restorePrevious?: boolean;
      summaryText: string;
    }
  | {
      kind: 'compare_plant_baseline';
      narration: string;
      deltaSummary: string;
    }
  | {
      kind: 'play_walkthrough_stop';
      narration: string;
      stopId: PlantWalkthroughStopId;
    };

export interface PlantGibbsCheckCard {
  prompt: string;
  options: Array<{ id: 'a' | 'b' | 'c'; label: string }>;
  correctOptionId: 'a' | 'b' | 'c';
  explanation: string;
  focusPartId?: string;
}

export type PlantGibbsStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'action'; action: PlantGibbsClientAction }
  | { type: 'delta'; text: string }
  | { type: 'quiz_card'; card: PlantGibbsCheckCard }
  | { type: 'citations'; provenanceIds: string[]; partIds: string[] }
  | GibbsGroundingEvent
  | { type: 'done'; modelUsed: string }
  | { type: 'error'; message: string };

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function summarizeSolvedPlant(solved: PlantResult) {
  return {
    overallStatus: solved.overallStatus,
    unitStatus: solved.unitStatus,
    warnings: solved.warnings,
    cascadeChain: solved.cascadeChain,
    pgProdKgH: Number(solved.pgProdKgH.toFixed(1)),
    pgPurityMassPct: Number((solved.pgPurityMassFrac * 100).toFixed(1)),
    streams: {
      s1: {
        T_C: Number(solved.streams.s1.tempC.toFixed(1)),
        massKgH: Number(solved.streams.s1.massFlowKgH.toFixed(0)),
      },
      s2: {
        T_C: Number(solved.streams.s2.tempC.toFixed(1)),
        P_bar: Number(solved.streams.s2.pressureBar.toFixed(2)),
        poKgH: Number((solved.streams.s2.speciesKmolH.po * 58.08).toFixed(1)),
      },
      s3: {
        T_C: Number(solved.streams.s3.tempC.toFixed(1)),
        q: Number(solved.streams.s3.q.toFixed(3)),
        vaporPct: Number((solved.streams.s3.vaporFrac * 100).toFixed(1)),
      },
      s6: {
        massKgH: Number(solved.streams.s6.massFlowKgH.toFixed(0)),
        poKgH: Number((solved.streams.s6.speciesKmolH.po * 58.08).toFixed(1)),
      },
      s7: {
        T_C: Number(solved.streams.s7.tempC.toFixed(1)),
        q: Number(solved.streams.s7.q.toFixed(3)),
        poKgH: Number((solved.streams.s7.speciesKmolH.po * 58.08).toFixed(1)),
        T_bub_C: Number(solved.t101.bubblePointFeedC.toFixed(1)),
      },
      s4: {
        xD_Pct: Number((solved.t101.xD * 100).toFixed(1)),
        poSlipKgH: Number(solved.t101.poSlipOverheadKgH.toFixed(1)),
      },
      s5: {
        T_C: Number(solved.streams.s5.tempC.toFixed(1)),
        xB_Pct: Number((solved.t101.xB * 100).toFixed(2)),
        pgKgH: Number(solved.pgProdKgH.toFixed(1)),
      },
      sVent_KgH: Number(solved.streams.sVent.massFlowKgH.toFixed(1)),
    },
    r100: {
      T_C: Number(solved.r100.tempC.toFixed(1)),
      X_A_Pct: Number((solved.r100.conversion * 100).toFixed(1)),
      P_bar: Number(solved.r100.safety.vesselPressureBar.toFixed(2)),
      qJacketKW: Number(solved.r100.qJacketKW.toFixed(0)),
    },
    v102: solved.v102
      ? {
          inService: true,
          P_bar: Number(solved.v102.actualPressureBar.toFixed(3)),
          T_C: Number(solved.v102.core.tempC.toFixed(1)),
          vacuumOn: solved.v102.inputs.vacuumOn,
          poRecoveryPct: Number(solved.v102.poRecoveryPct.toFixed(1)),
          poToT101KgH: Number(solved.v102.poToColumnKgH.toFixed(0)),
          loadPct: Math.round(solved.v102.loadFrac * 100),
          carryOverKgH: Number(solved.v102.carryOverKgH.toFixed(2)),
          levelPct: Math.round(solved.v102.levelPct),
          p101NpshMargin: Number(solved.v102.npshMarginRatio.toFixed(2)),
        }
      : { inService: false },
    e100: {
      dutyKW: Number(solved.e100.dutyKW.toFixed(0)),
      uOverall: Number(solved.e100.uOverallWm2K.toFixed(0)),
      foulingPct: Number(solved.e100.resistances.foulingPct.toFixed(1)),
      arrangement: solved.e100.flowArrangement,
    },
    t101: {
      maxFloodPct: Number((solved.t101.maxFloodFrac * 100).toFixed(1)),
      rectFloodPct: Number((solved.t101.rectFloodFrac * 100).toFixed(1)),
      stripFloodPct: Number((solved.t101.stripFloodFrac * 100).toFixed(1)),
      regime: solved.t101.hydraulicRegime,
      qcKW: Number(solved.t101.qcKW.toFixed(0)),
      qrKW: Number(solved.t101.qrKW.toFixed(0)),
    },
    massBalanceErrRel: solved.massBalanceErrRel,
    energyBalanceErrRel: solved.energyBalanceErrRel,
  };
}

/** Structured live solver readings for Gibbs's clickable Math Receipt. */
export function buildPlantReceiptSources(solved: PlantResult, ctx?: PlantGibbsUiContext): ReceiptSource[] {
  const r = (key: PlantReadoutKey) => formatPlantReadout(key, solved);
  const sources: ReceiptSource[] = [
    { label: 'R-100 reactor temperature', value: solved.r100.tempC, display: `${solved.r100.tempC.toFixed(1)} °C (${r('r100.tempC').text})` },
    { label: 'R-100 conversion', value: solved.r100.conversion, display: `${(solved.r100.conversion * 100).toFixed(1)} % (${r('r100.conversion').text})` },
    { label: 'R-100 residence time', value: solved.r100.residenceTimeSec, display: r('r100.residenceTimeS').text },
    { label: 'R-100 heat released', value: solved.r100.qGenKW, display: r('r100.heatReleasedKW').text },
    { label: 'R-100 feed warming', value: solved.r100.qSensibleFeedKW, display: r('r100.feedHeatKW').text },
    { label: 'R-100 jacket cooling', value: solved.r100.qJacketKW, display: r('r100.jacketHeatKW').text },
    { label: 'R-100 adiabatic rise', value: solved.r100.adiabaticTempRiseK, display: r('r100.adiabaticRiseK').text },
    { label: 'R-100 pressure', value: solved.r100.safety.vesselPressureBar, display: `${solved.r100.safety.vesselPressureBar.toFixed(2)} bar` },
    { label: 'R-100 coolant flow', value: solved.r100.inputs.coolantFlowKgS, display: `${solved.r100.inputs.coolantFlowKgS.toFixed(1)} kg/s` },
    { label: 'E-100 hot inlet (S-2)', value: solved.e100.tHotInC, display: `${solved.e100.tHotInC.toFixed(1)} °C` },
    { label: 'E-100 hot outlet (S-3)', value: solved.e100.tHotOutC, display: `${solved.e100.tHotOutC.toFixed(1)} °C (${r('e100.hotOutC').text})` },
    { label: 'E-100 cooling duty', value: solved.e100.dutyKW, display: `${solved.e100.dutyKW.toFixed(0)} kW` },
    { label: 'E-100 overall U', value: solved.e100.uOverallWm2K, display: `${solved.e100.uOverallWm2K.toFixed(0)} W/m²·K` },
    { label: 'E-100 fouling share', value: solved.e100.resistances.foulingPct, display: `${solved.e100.resistances.foulingPct.toFixed(1)} %` },
    { label: 'T-101 flooding', value: solved.t101.maxFloodFrac, display: `${(solved.t101.maxFloodFrac * 100).toFixed(1)} %` },
    { label: 'T-101 top purity', value: solved.t101.xD, display: `${(solved.t101.xD * 100).toFixed(1)} %` },
    { label: 'T-101 feed bubble point', value: solved.t101.bubblePointFeedC, display: `${solved.t101.bubblePointFeedC.toFixed(1)} °C` },
    { label: 'T-101 reboiler duty', value: solved.t101.qrKW, display: `${solved.t101.qrKW.toFixed(0)} kW` },
    { label: 'T-101 condenser duty', value: solved.t101.qcKW, display: `${solved.t101.qcKW.toFixed(0)} kW` },
    { label: 'PG product flow (S-5)', value: solved.pgProdKgH, display: `${solved.pgProdKgH.toFixed(0)} kg/h (${r('t101.pgKgH').text})` },
    { label: 'PG product purity', value: solved.pgPurityMassFrac, display: `${(solved.pgPurityMassFrac * 100).toFixed(1)} %` },
    { label: 'S-3 vapour fraction', value: solved.streams.s3.vaporFrac, display: `${(solved.streams.s3.vaporFrac * 100).toFixed(1)} %` },
  ];
  if (solved.v102) {
    sources.push(
      { label: 'V-102 pressure', value: solved.v102.actualPressureBar, display: `${solved.v102.actualPressureBar.toFixed(2)} bar` },
      { label: 'V-102 temperature', value: solved.v102.core.tempC, display: `${solved.v102.core.tempC.toFixed(1)} °C` },
      { label: 'V-102 vapour fraction', value: solved.v102.vapourMolPct, display: `${solved.v102.vapourMolPct.toFixed(1)} %` },
      { label: 'V-102 PO recovery', value: solved.v102.poRecoveryPct, display: `${solved.v102.poRecoveryPct.toFixed(1)} %` },
      { label: 'V-102 vapour load', value: solved.v102.loadFrac, display: `${Math.round(solved.v102.loadFrac * 100)} %` },
    );
  }
  if (ctx?.tanks) {
    sources.push(
      { label: 'T-100 level', value: ctx.tanks.t100.levelPct, display: `${ctx.tanks.t100.levelPct.toFixed(1)} %` },
      { label: 'T-102 level', value: ctx.tanks.t102.levelPct, display: `${ctx.tanks.t102.levelPct.toFixed(1)} %` },
    );
    if (ctx.tanks.e104) {
      sources.push(
        { label: 'E-104 product outlet', value: ctx.tanks.e104.productOutC, display: `${ctx.tanks.e104.productOutC.toFixed(1)} °C` },
        { label: 'E-104 duty', value: ctx.tanks.e104.dutyKW, display: `${ctx.tanks.e104.dutyKW.toFixed(0)} kW` },
      );
    }
  }
  return sources;
}

/** Describes what the student changed away from the baseline plant design, in plain words. */
function describeChangesFromBaseline(input: PlantInput): string[] {
  const b = BASELINE_PLANT_INPUT;
  const changes: string[] = [];
  if (Math.abs(input.r100.coolantFlowKgS - b.r100.coolantFlowKgS) > 0.05) {
    changes.push(`R-100 coolant flow changed from ${b.r100.coolantFlowKgS.toFixed(1)} to ${input.r100.coolantFlowKgS.toFixed(1)} kg/s`);
  }
  if (Math.abs(input.r100.feedTempC - b.r100.feedTempC) > 0.5) {
    changes.push(`R-100 feed temperature changed from ${b.r100.feedTempC.toFixed(0)} to ${input.r100.feedTempC.toFixed(0)} °C`);
  }
  if (Math.abs(input.r100.feedConcMolM3 - b.r100.feedConcMolM3) > 25) {
    changes.push(`R-100 feed PO concentration changed from ${b.r100.feedConcMolM3} to ${input.r100.feedConcMolM3} mol/m³`);
  }
  if (Math.abs(input.r100.agitatorRpm - b.r100.agitatorRpm) > 5) {
    changes.push(`R-100 agitator speed changed from ${b.r100.agitatorRpm} to ${input.r100.agitatorRpm} RPM`);
  }
  if (Math.abs(input.e100.mColdKgS - b.e100.mColdKgS) > 0.1) {
    changes.push(`E-100 cooling water changed from ${b.e100.mColdKgS.toFixed(1)} to ${input.e100.mColdKgS.toFixed(1)} kg/s`);
  }
  if (input.e100.foulingFactor > 1e-6) {
    changes.push(`E-100 fouling added (${input.e100.foulingFactor.toFixed(4)} m²·K/W)`);
  }
  if (input.e100.pluggedTubePct > 0.5) {
    changes.push(`E-100 has ${input.e100.pluggedTubePct.toFixed(0)} % plugged tubes`);
  }
  if (input.e100.flowArrangement !== b.e100.flowArrangement) {
    changes.push(`E-100 switched to ${input.e100.flowArrangement} flow`);
  }
  const v = input.v102 ?? BASELINE_V102_INPUT;
  if (!v.inService) changes.push('V-102 flash drum is bypassed');
  else if (!v.vacuumOn) changes.push('V-102 vacuum system is tripped off');
  else if (Math.abs(v.drumPressureBar - BASELINE_V102_INPUT.drumPressureBar) > 0.02) {
    changes.push(`V-102 pressure set to ${v.drumPressureBar.toFixed(2)} bar`);
  }
  if (Math.abs(input.t101.boilupKmolH - b.t101.boilupKmolH) > 2) {
    changes.push(`T-101 boilup changed from ${b.t101.boilupKmolH} to ${input.t101.boilupKmolH} kmol/h`);
  }
  if (Math.abs(input.t101.topPressureBar - b.t101.topPressureBar) > 0.02) {
    changes.push(`T-101 top pressure changed from ${b.t101.topPressureBar.toFixed(2)} to ${input.t101.topPressureBar.toFixed(2)} bar`);
  }
  return changes;
}

/** Word-based plant brief (Spec 5.2) sharing the exact formatted readouts of the walkthrough. */
export function buildPlantBrief(ctx: PlantGibbsUiContext, solved: PlantResult): string {
  const f = (key: PlantReadoutKey) => formatPlantReadout(key, solved).text;
  const lines: string[] = [
    `Overall plant status: ${solved.overallStatus}. Focused view: ${ctx.focusedUnit} (${ctx.shellMode}, ${ctx.colorMode}).`,
    `- R-100 reactor (${solved.unitStatus.r100}): runs at ${solved.r100.tempC.toFixed(1)} °C (${f('r100.tempC')}) and ${solved.r100.safety.vesselPressureBar.toFixed(2)} bar, converting ${f('r100.conversion')} (${(solved.r100.conversion * 100).toFixed(1)} %) of incoming propylene oxide over ${f('r100.residenceTimeS')} average residence time. The reaction releases ${f('r100.heatReleasedKW')}; warming the cold feed absorbs ${f('r100.feedHeatKW')} and the jacket removes ${f('r100.jacketHeatKW')} (with coolant at ${solved.r100.inputs.coolantFlowKgS.toFixed(1)} kg/s). Left uncooled, it would rise by ${f('r100.adiabaticRiseK')} above the cold feed.`,
    `- E-100 cooler (${solved.unitStatus.e100}, ${solved.e100.flowArrangement}): cools reactor effluent from ${solved.e100.tHotInC.toFixed(1)} °C (${f('e100.hotInC')}) down to ${solved.e100.tHotOutC.toFixed(1)} °C (${f('e100.hotOutC')}) at ${solved.e100.dutyKW.toFixed(0)} kW duty, overall heat-transfer coefficient ${solved.e100.uOverallWm2K.toFixed(0)} W/m²·K, fouling carrying ${solved.e100.resistances.foulingPct.toFixed(1)} % of resistance (S-3 vapour fraction ${(solved.streams.s3.vaporFrac * 100).toFixed(1)} %).`,
    solved.v102
      ? `- V-102 vacuum flash drum (${solved.unitStatus.v102}): in service at ${solved.v102.actualPressureBar.toFixed(2)} bar and ${solved.v102.core.tempC.toFixed(1)} °C (${solved.v102.inputs.vacuumOn ? 'vacuum on' : 'vacuum off'}). Flashes ${f('v102.vapourPct')} (${solved.v102.vapourMolPct.toFixed(1)} %) to vapour, pulling ${solved.v102.poRecoveryPct.toFixed(1)} % of leftover propylene oxide overhead into S-6, at ${Math.round(solved.v102.loadFrac * 100)} % vapour load and ${solved.v102.carryOverKgH.toFixed(1)} kg/h carry-over.`
      : `- V-102 vacuum flash drum: bypassed, so S-3 runs straight into T-101.`,
    `- T-101 recovery column (${solved.unitStatus.t101}): feed enters at ${solved.streams.s7.tempC.toFixed(1)} °C (bubble point ${solved.t101.bubblePointFeedC.toFixed(1)} °C). Top purity is ${(solved.t101.xD * 100).toFixed(1)} % (${f('t101.topPurity')}), flooding is ${(solved.t101.maxFloodFrac * 100).toFixed(1)} % (${f('t101.flooding')}, regime: ${solved.t101.hydraulicRegime}), reboiler ${solved.t101.qrKW.toFixed(0)} kW, condenser ${solved.t101.qcKW.toFixed(0)} kW. Bottoms product stream S-5 makes ${solved.pgProdKgH.toFixed(0)} kg/h (${f('t101.pgKgH')}) of propylene glycol at ${(solved.pgPurityMassFrac * 100).toFixed(1)} % purity.`,
  ];

  const changes = describeChangesFromBaseline(ctx.input);
  lines.push(
    changes.length > 0
      ? `- Changes from baseline design: ${changes.join('; ')}.`
      : `- Changes from baseline design: none (plant is at design conditions).`,
  );

  if (solved.warnings.length > 0) {
    lines.push(`- Active warnings: ${solved.warnings.join(', ')}.`);
  }
  if (solved.cascadeChain.length > 0) {
    lines.push(`- Cascade effects: ${solved.cascadeChain.join(' -> ')}.`);
  }

  return lines.join('\n');
}

/**
 * Code-enforced permission gate for Try tools (Spec 5.3):
 * Changing a control is allowed only when the student explicitly asked to change/restore a control
 * in their latest turn, OR accepted a direct offer from Gibbs's immediately preceding reply.
 * Disabled whenever a walkthrough is paused.
 */
const EXPLICIT_CHANGE_RE =
  /\b(set|change|drop|cut|lower|reduce|raise|increase|turn|switch|bypass|trip|open|close|shut|plug|foul|restore|reset|put it back|undo|revert|simulate|run|make)\b/i;
const HYPOTHETICAL_RE = /^(?:what\s+(?:if|would|happens)|suppose|if\s+i|why\s+(?:does|would|did|is)|how\s+(?:does|would))/i;
const ACCEPTANCE_RE =
  /^(?:yes|yeah|yep|yup|sure|ok|okay|please|go ahead|do it|try it|show me|let'?s do it|let'?s try|sounds good|go for it)\b/i;
const PRIOR_OFFER_RE = /\b(want me to|shall i|would you like me to|should i)\b/i;

export function canRunTryTool(
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
  walkthroughPaused = false,
): boolean {
  if (walkthroughPaused) return false;
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return false;
  const userText = last.content.trim();
  if (!userText) return false;

  // Accepting an explicit offer Gibbs just made in the previous turn.
  const prev = messages[messages.length - 2];
  if (prev?.role === 'assistant' && PRIOR_OFFER_RE.test(prev.content) && ACCEPTANCE_RE.test(userText)) {
    return true;
  }

  // Hypothetical "what if I cut cooling water?" must offer first, not change controls immediately.
  if (HYPOTHETICAL_RE.test(userText)) return false;

  return EXPLICIT_CHANGE_RE.test(userText);
}

export function plantToolStatusLabel(name: string, args: Record<string, unknown>): string | null {
  if (name === 'focus_plant_unit') {
    const unit = String(args.focusedUnit ?? 'overview').toLowerCase();
    const labelMap: Record<string, string> = {
      r100: 'Looking at R-100…',
      e100: 'Looking at E-100…',
      v102: 'Looking at V-102…',
      t101: 'Looking at T-101…',
      t100: 'Looking at T-100…',
      t102: 'Looking at T-102…',
      overview: 'Framing the whole plant…',
    };
    if (Array.isArray(args.chemicalStreams) && args.chemicalStreams.length > 0) {
      return 'Showing chemical flow…';
    }
    if (Array.isArray(args.labels) && args.labels.length > 0) {
      return 'Pinning live readouts…';
    }
    return labelMap[unit] ?? 'Moving the camera…';
  }
  if (name === 'update_plant_controls') {
    return args.restorePrevious ? 'Putting the plant back…' : 'Adjusting plant controls…';
  }
  if (name === 'compare_plant_baseline') return 'Comparing with baseline…';
  if (name === 'lookup_plant_knowledge') return 'Checking plant notes…';
  if (name === 'play_walkthrough_stop') return 'Opening the walkthrough stop…';
  if (name === 'ask_check_question') return 'Preparing a quick check…';
  return null;
}

export function buildPlantGibbsSystemPrompt(
  ctx: PlantGibbsUiContext,
  solved: PlantResult,
  userQuery = '',
): string {
  const activeAutopsy = ctx.activeAutopsyId
    ? autopsyCatalog.cases.find((c) => c.id === ctx.activeAutopsyId) ?? null
    : null;

  const rag = retrievePlantContext({
    query: userQuery,
    focusedUnit: ctx.focusedUnit,
    activeWarnings: solved.warnings,
  });

  const sections: string[] = [
    `You are **Gibbs**, a calm senior plant engineer standing beside the student in ProcessX's **Connected Propylene Glycol Plant** (T-100 Feed Tank -> P-100 Feed Pump -> R-100 Exothermic CSTR -> E-100 Cooler -> V-102 Vacuum Flash Drum -> T-101 Recovery Column -> E-104 Cooler -> T-102 Product Tank).

## PERSONA & SPEAKING STYLE
1. Calm and plain-spoken. Reply in **2–4 sentences** by default; go deeper only when asked ("explain properly").
2. **Why first, then the number.** Say every number in plain words with sensible units (e.g. "the reactor runs at 75 °C", never raw keys like \`T_R100 = 74.57\` or \`qJacketKW\`). Never use LaTeX \`$\` delimiters.
3. End with **either** one quick question back **or** one concrete offer ("Want me to try cutting the cooling water?"), never both.
4. NEVER invent numbers. Use only numbers present in the Plant Brief, tool outputs, or retrieved notes. If the simulation does not model something, say "the model doesn't cover that" instead of guessing.

## TOOL TIERS
- **Show (free while talking):** \`focus_plant_unit\` (fly camera, open cutaway/glass, colour map, point at a part, pin up to 3 live readout labels, show chemical particle streams) and \`lookup_plant_knowledge\`. Never opens the workbench.
- **Try (ask first unless the student explicitly asked you to change a control or said yes to your offer):** \`update_plant_controls\` (reversible with \`restorePrevious: true\`) and \`compare_plant_baseline\`. For "what if I..." questions, explain what would happen and offer to try it before calling \`update_plant_controls\`.
- **Teach:** \`ask_check_question\` or \`play_walkthrough_stop\`.`,

    `## LIVE PLANT BRIEF\n${buildPlantBrief(ctx, solved)}\n\n${formatGibbsEnvironmentPrompt({
      mode: ctx.mode,
      workbenchTab: ctx.workbenchTab,
      drawerOpen: ctx.drawerOpen,
      cinemaMode: ctx.cinemaMode,
      viewingBaseline: ctx.viewingBaseline,
      hasBaseline: Boolean(ctx.baselineInput),
      shellMode: ctx.shellMode,
      colorMode: ctx.colorMode,
      activePresetId: ctx.activePresetId,
      selectedPartId: ctx.focusedUnit,
      overlays: ctx.overlays,
      physicsAudio: ctx.physicsAudio,
    })}`,
  ];

  if (ctx.walkthroughStep) {
    const s = ctx.walkthroughStep;
    sections.push(
      `## WALKTHROUGH PAUSED
The student paused the guided walkthrough "Follow one molecule" at step ${s.index} of ${s.total}, "${s.title}", to ask you something. What you had just said: "${s.narration}"
Answer their question in at most three short sentences, tied to what they are looking at, then stop. Do not change any plant controls. The walkthrough resumes when they tap Resume.`,
    );
  }

  if (ctx.tanks) {
    const t = ctx.tanks;
    const alarmText = t.standingAlarms.length > 0 ? `Standing alarms: ${t.standingAlarms.join(', ')}.` : 'No standing tank alarms.';
    const coolerText = t.e104
      ? ` E-104 product cooler outlet is ${t.e104.productOutC.toFixed(1)} °C (set point ${t.e104.setPointC.toFixed(0)} °C, duty ${t.e104.dutyKW.toFixed(0)} kW, bypass ${t.e104.tv104BypassPct.toFixed(0)} %, cooling water ${t.e104.cwInService ? 'in service' : 'tripped'}).`
      : '';
    sections.push(
      `## TANK FARM (LIVE, DYNAMIC)
Plant clock ${t.plantTimeMin.toFixed(0)} min (${t.speed}x speed). T-100 feed tank: ${t.t100.levelPct.toFixed(1)} % (set point ${t.t100.setPointPct} %, ${t.t100.mode}, valve ${t.t100.valvePct.toFixed(0)} %, in ${t.t100.inM3h.toFixed(1)} m³/h, out ${t.t100.outM3h.toFixed(1)} m³/h). T-102 product tank: ${t.t102.levelPct.toFixed(1)} % (set point ${t.t102.setPointPct} %, ${t.t102.mode}, valve ${t.t102.valvePct.toFixed(0)} %, in ${t.t102.inM3h.toFixed(1)} m³/h, out ${t.t102.outM3h.toFixed(1)} m³/h).${coolerText} ${alarmText} Alarm limits: LAHH 90 %, LAH 80 %, LAL 20 %, LALL 10 %, TAH-102 50 °C.`,
    );
  }

  if (ctx.mode === 'autopsy' && activeAutopsy) {
    if (ctx.autopsySolved) {
      sections.push(
        `## PLANT AUTOPSY (SOLVED)
${activeAutopsy.caseNumber} "${activeAutopsy.title}" solved! Root cause: ${activeAutopsy.faultLabel}. ${activeAutopsy.faultDiagnosis}`,
      );
    } else {
      sections.push(
        `## PLANT AUTOPSY (ACTIVE — ANTI-SPOILER GUARD)
${activeAutopsy.caseNumber}: "${activeAutopsy.title}". Symptom: ${activeAutopsy.symptomSummary}. Clues seen: ${ctx.revealedClueCount}/${activeAutopsy.clues.length}. Guide upstream/downstream stream troubleshooting WITHOUT revealing the hidden fault label or exact recommended fix.`,
      );
    }
  }

  if (rag.formatted) {
    sections.push(`## RETRIEVED PLANT KNOWLEDGE\n${rag.formatted}`);
  }

  return sections.join('\n\n');
}

export const PLANT_FUNCTION_DECLARATIONS = [
  {
    name: 'focus_plant_unit',
    description:
      'Show action (free to use while talking): fly the 3D camera to a unit or the whole plant, optionally open cutaway/glass, switch colour map, point at a part, pin up to 3 live readout labels, or show chemical particle flow.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        focusedUnit: { type: 'STRING', description: 'overview, r100, e100, t101, v102, t100, or t102' },
        shellMode: { type: 'STRING', description: 'assembled, cutaway, or glass' },
        colorMode: { type: 'STRING', description: 'realistic, temperature, composition, or flooding' },
        pointAt: { type: 'STRING', description: 'Optional plant part id such as r100:cooling_jacket or t101:feed_nozzle' },
        labels: {
          type: 'ARRAY',
          description: 'Up to 3 live solver readout pins: { at: partId, readout: readoutKey }',
          items: {
            type: 'OBJECT',
            properties: {
              at: { type: 'STRING' },
              readout: { type: 'STRING' },
            },
          },
        },
        chemicalStreams: {
          type: 'ARRAY',
          description: 'Optional chemical particle tracks: s1, s2, s3, s6, s7, r100, v102_vapour, v102_liquid, t101_top, t101_bottom',
          items: { type: 'STRING' },
        },
        flowPath: { type: 'BOOLEAN', description: 'Toggle flow path overlay' },
        heatPath: { type: 'BOOLEAN', description: 'Toggle heat path overlay' },
        pidTags: { type: 'BOOLEAN', description: 'Toggle P&ID unit badges' },
        explode: { type: 'NUMBER', description: 'Equipment teardown 0 to 1' },
        cinemaMode: { type: 'BOOLEAN', description: 'Toggle Full Stage (cinema) view' },
        physicsAudioEnabled: { type: 'BOOLEAN', description: 'Turn live synthesized plant audio (R-100 PSV shriek, T-101 flooding chug) on or off' },
        mode: { type: 'STRING', description: 'Optional mode switch: lab, autopsy, guide, or quiz' },
      },
      required: ['narration', 'focusedUnit'],
    },
  },
  {
    name: 'update_plant_controls',
    description:
      'Try action (ONLY call if the student explicitly asked to change/restore a control or accepted your offer): adjust R-100, E-100, V-102 or T-101 parameters, or set restorePrevious=true to put the plant back.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        pinBaselineFirst: { type: 'BOOLEAN' },
        restorePrevious: { type: 'BOOLEAN', description: 'Restore the plant inputs from before Gibbs last changed a control' },
        r100CoolantFlowKgS: { type: 'NUMBER' },
        r100FeedTempC: { type: 'NUMBER' },
        r100FeedConcMolM3: { type: 'NUMBER' },
        r100AgitatorRpm: { type: 'NUMBER' },
        r100BranchPreference: { type: 'STRING', description: 'ignited or extinguished' },
        e100ColdFlowKgS: { type: 'NUMBER' },
        e100ColdInletTempC: { type: 'NUMBER' },
        e100FoulingFactor: { type: 'NUMBER' },
        e100PluggedTubePct: { type: 'NUMBER' },
        e100FlowArrangement: { type: 'STRING', description: 'counter-current or co-current' },
        v102InService: { type: 'BOOLEAN', description: 'V-102 in service (false bypasses it)' },
        v102DrumPressureBar: { type: 'NUMBER', description: 'PIC-105 set point, 0.1 to 1.0 bar abs' },
        v102VacuumOn: { type: 'BOOLEAN' },
        v102LevelSetPct: { type: 'NUMBER', description: 'LIC-105 set point, 10 to 95 %' },
        t101BoilupKmolH: { type: 'NUMBER' },
        t101TopPressureBar: { type: 'NUMBER' },
        t101ColumnDiameterM: { type: 'NUMBER' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'compare_plant_baseline',
    description: 'Try action: compare current plant KPIs against pinned baseline.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'lookup_plant_knowledge',
    description:
      'Show/read-only action: retrieve plant knowledge notes (coupling between units, R-100 multiplicity and relief, E-100 conditioning, T-101 vacuum flooding) when the brief does not cover the question.',
    parameters: {
      type: 'OBJECT',
      properties: { query: { type: 'STRING' } },
      required: ['query'],
    },
  },
  {
    name: 'ask_check_question',
    description:
      'Teach action: show the student a 3-option check card about cause and effect in the plant. Use after explaining a why/how, at most once per reply.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' },
        optionA: { type: 'STRING' },
        optionB: { type: 'STRING' },
        optionC: { type: 'STRING' },
        correctOption: { type: 'STRING', description: 'a, b or c' },
        explanation: { type: 'STRING' },
        focusUnit: { type: 'STRING', description: 'r100, e100 or t101' },
      },
      required: ['prompt', 'optionA', 'optionB', 'optionC', 'correctOption', 'explanation'],
    },
  },
  {
    name: 'play_walkthrough_stop',
    description:
      'Teach action: play one recorded stop of the "Follow one molecule" plant story (stop_01_job .. stop_07_your_turn) when the student wants to watch that unit explained.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        stopId: {
          type: 'STRING',
          description: 'stop_01_job, stop_02_r100, stop_03_heat, stop_04_e100, stop_05_v102, stop_06_t101, or stop_07_your_turn',
        },
      },
      required: ['narration', 'stopId'],
    },
  },
];

export interface PlantToolState {
  ctx: PlantGibbsUiContext;
  workingInput: PlantInput;
  touchedUnits: PlantFocusId[];
  touchedTopics: string[];
  /** Enforced in code: true only when the student asked to try/change a control or accepted an offer. */
  allowTryTools?: boolean;
}

export function executePlantToolCall(
  name: string,
  args: Record<string, unknown>,
  state: PlantToolState,
  emit: (ev: PlantGibbsStreamEvent) => void,
): Record<string, unknown> {
  if (name === 'lookup_plant_knowledge') {
    const query = typeof args.query === 'string' ? args.query : '';
    const topics = retrievePlantTopics(query, 2);
    state.touchedTopics.push(...topics.map((t) => t.id));
    return { notes: topics.map((t) => ({ id: t.id, title: t.title, body: t.body })) };
  }

  if (name === 'ask_check_question') {
    const correctOptionId =
      args.correctOption === 'a' || args.correctOption === 'b' || args.correctOption === 'c'
        ? args.correctOption
        : 'b';
    const unit = String(args.focusUnit ?? '').toLowerCase();
    const card: PlantGibbsCheckCard = {
      prompt: String(args.prompt ?? 'Quick check'),
      options: [
        { id: 'a', label: String(args.optionA ?? 'Option A') },
        { id: 'b', label: String(args.optionB ?? 'Option B') },
        { id: 'c', label: String(args.optionC ?? 'Option C') },
      ],
      correctOptionId,
      explanation: String(args.explanation ?? ''),
      ...(unit === 'r100' || unit === 'e100' || unit === 't101' ? { focusPartId: unit } : {}),
    };
    emit({ type: 'quiz_card', card });
    return { shown: true };
  }

  const narration =
    typeof args.narration === 'string' && args.narration.trim()
      ? args.narration.trim()
      : 'Updating connected PG plant view.';

  if (name === 'play_walkthrough_stop') {
    if (state.ctx.walkthroughStep) {
      return { refused: true, reason: 'A walkthrough is already paused; answer the question first so it can resume.' };
    }
    const rawStop = String(args.stopId ?? '').trim();
    const stopId = (PLANT_WALKTHROUGH_STOPS as readonly string[]).includes(rawStop)
      ? (rawStop as PlantWalkthroughStopId)
      : 'stop_01_job';
    emit({
      type: 'action',
      action: { kind: 'play_walkthrough_stop', narration, stopId },
    });
    return { playing: stopId };
  }

  if (name === 'focus_plant_unit') {
    const rawUnit = String(args.focusedUnit ?? 'overview').toLowerCase();
    const focusedUnit: PlantFocusId =
      rawUnit === 'r100' || rawUnit === 'e100' || rawUnit === 't101'
        ? rawUnit
        : 'overview';
    const cameraPreset =
      rawUnit === 'v102' || rawUnit === 't100' || rawUnit === 't102' || rawUnit === 'rack'
        ? rawUnit
        : focusedUnit;
    if (focusedUnit !== 'overview') state.touchedUnits.push(focusedUnit);
    const shell =
      args.shellMode === 'assembled' || args.shellMode === 'glass' || args.shellMode === 'cutaway'
        ? args.shellMode
        : undefined;
    const colorMode =
      typeof args.colorMode === 'string' && (COLOR_MODES_3D as readonly string[]).includes(args.colorMode)
        ? (args.colorMode as ColorMode3D)
        : undefined;

    const validLabels: Array<{ at: PlantPartId; readout: PlantReadoutKey }> = [];
    if (Array.isArray(args.labels)) {
      for (const item of args.labels.slice(0, 3)) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const at = typeof rec.at === 'string' ? rec.at.trim() : '';
        const readout = typeof rec.readout === 'string' ? rec.readout.trim() : '';
        if (isPlantPartId(at) && isPlantReadoutKey(readout)) {
          validLabels.push({ at, readout });
        }
      }
    }
    const validStreams: PlantChemicalTrackId[] = Array.isArray(args.chemicalStreams)
      ? args.chemicalStreams
          .map((s) => String(s).trim())
          .filter((s): s is PlantChemicalTrackId => isPlantChemicalTrack(s))
      : [];
    const rawPointAt = typeof args.pointAt === 'string' ? args.pointAt.trim() : '';
    const pointAt: PlantPartId | null = isPlantPartId(rawPointAt) ? rawPointAt : null;
    const hasStage = validLabels.length > 0 || validStreams.length > 0 || pointAt !== null;

    const rawMode = args.mode === 'guide' || args.mode === 'lab' || args.mode === 'autopsy' || args.mode === 'quiz' ? args.mode : undefined;
    const explode = typeof args.explode === 'number' && Number.isFinite(args.explode) ? clamp(args.explode, 0, 1) : undefined;

    emit({
      type: 'action',
      action: {
        kind: 'focus_plant_unit',
        narration,
        focusedUnit,
        cameraPreset,
        shellMode: shell,
        ...(colorMode ? { colorMode } : {}),
        ...(typeof args.flowPath === 'boolean' ? { flowPath: args.flowPath } : {}),
        ...(typeof args.heatPath === 'boolean' ? { heatPath: args.heatPath } : {}),
        ...(typeof args.pidTags === 'boolean' ? { pidTags: args.pidTags } : {}),
        ...(explode !== undefined ? { explode } : {}),
        ...(typeof args.cinemaMode === 'boolean' ? { cinemaMode: args.cinemaMode } : {}),
        ...(typeof args.physicsAudioEnabled === 'boolean'
          ? { physicsAudioEnabled: args.physicsAudioEnabled }
          : {}),
        ...(rawMode ? { mode: rawMode } : {}),
        ...(hasStage
          ? {
              stage: {
                labels: validLabels,
                chemicals: validStreams.length > 0 ? { streams: validStreams } : null,
                highlightedPartId: pointAt,
              },
            }
          : {}),
      },
    });
    const solved = solvePlant(state.workingInput);
    return { focusedUnit, brief: buildPlantBrief({ ...state.ctx, focusedUnit }, solved) };
  }

  if (name === 'update_plant_controls') {
    if (state.ctx.walkthroughStep) {
      return {
        refused: true,
        reason: 'Try tools are disabled while a walkthrough is paused. Answer the question briefly without changing controls.',
      };
    }
    if (state.allowTryTools === false) {
      return {
        refused: true,
        reason: 'Ask the student first before changing a control. Explain what would happen and offer to try it.',
      };
    }

    if (args.restorePrevious === true) {
      const restored = structuredClone(state.ctx.baselineInput ?? BASELINE_PLANT_INPUT);
      state.workingInput = restored;
      const solved = solvePlant(restored);
      emit({
        type: 'action',
        action: {
          kind: 'update_plant_controls',
          narration,
          nextInput: restored,
          restorePrevious: true,
          summaryText: 'Restored previous plant settings',
        },
      });
      return { restored: true, brief: buildPlantBrief(state.ctx, solved) };
    }

    const next: PlantInput = structuredClone(state.workingInput);
    if (typeof args.r100CoolantFlowKgS === 'number') {
      next.r100.coolantFlowKgS = clamp(args.r100CoolantFlowKgS, 0.05, 12);
    }
    if (typeof args.r100FeedTempC === 'number') {
      next.r100.feedTempC = clamp(args.r100FeedTempC, 10, 45);
    }
    if (typeof args.r100FeedConcMolM3 === 'number') {
      next.r100.feedConcMolM3 = clamp(args.r100FeedConcMolM3, 1500, 5500);
    }
    if (typeof args.r100AgitatorRpm === 'number') {
      next.r100.agitatorRpm = clamp(Math.round(args.r100AgitatorRpm), 0, 240);
    }
    if (args.r100BranchPreference === 'ignited' || args.r100BranchPreference === 'extinguished') {
      next.r100.branchPreference = args.r100BranchPreference;
    }
    if (typeof args.e100ColdFlowKgS === 'number') {
      next.e100.mColdKgS = clamp(args.e100ColdFlowKgS, 1.0, 15.0);
    }
    if (typeof args.e100ColdInletTempC === 'number') {
      next.e100.tColdInC = clamp(args.e100ColdInletTempC, 10, 36);
    }
    if (typeof args.e100FoulingFactor === 'number') {
      next.e100.foulingFactor = clamp(args.e100FoulingFactor, 0, 0.003);
    }
    if (typeof args.e100PluggedTubePct === 'number') {
      next.e100.pluggedTubePct = clamp(args.e100PluggedTubePct, 0, 60);
    }
    if (args.e100FlowArrangement === 'counter-current' || args.e100FlowArrangement === 'co-current') {
      next.e100.flowArrangement = args.e100FlowArrangement;
    }
    if (
      typeof args.v102InService === 'boolean' ||
      typeof args.v102DrumPressureBar === 'number' ||
      typeof args.v102VacuumOn === 'boolean' ||
      typeof args.v102LevelSetPct === 'number'
    ) {
      const v = { ...(next.v102 ?? BASELINE_V102_INPUT) };
      if (typeof args.v102InService === 'boolean') v.inService = args.v102InService;
      if (typeof args.v102DrumPressureBar === 'number') v.drumPressureBar = Number(clamp(args.v102DrumPressureBar, 0.1, 1.0).toFixed(3));
      if (typeof args.v102VacuumOn === 'boolean') v.vacuumOn = args.v102VacuumOn;
      if (typeof args.v102LevelSetPct === 'number') v.levelSetPct = Math.round(clamp(args.v102LevelSetPct, 10, 95));
      next.v102 = v;
    }
    if (typeof args.t101BoilupKmolH === 'number') {
      next.t101.boilupKmolH = clamp(args.t101BoilupKmolH, 140, 520);
    }
    if (typeof args.t101TopPressureBar === 'number') {
      next.t101.topPressureBar = clamp(args.t101TopPressureBar, 0.3, 1.2);
    }
    if (typeof args.t101ColumnDiameterM === 'number') {
      next.t101.columnDiameterM = clamp(args.t101ColumnDiameterM, 1.0, 3.0);
    }

    state.workingInput = next;
    const solved = solvePlant(next);
    const summaryText = `S-2 ${solved.streams.s2.tempC.toFixed(1)}°C -> S-3 ${solved.streams.s3.tempC.toFixed(1)}°C -> T-101 ${(solved.t101.maxFloodFrac * 100).toFixed(0)}% flood`;

    emit({
      type: 'action',
      action: {
        kind: 'update_plant_controls',
        narration,
        nextInput: next,
        pinBaselineFirst: Boolean(args.pinBaselineFirst),
        summaryText,
      },
    });
    return { brief: buildPlantBrief({ ...state.ctx, input: next }, solved), summary: summarizeSolvedPlant(solved) };
  }

  if (state.ctx.walkthroughStep) {
    return { refused: true, reason: 'Try tools are disabled while a walkthrough is paused.' };
  }

  const curr = solvePlant(state.workingInput);
  const base = state.ctx.baselineInput ? solvePlant(state.ctx.baselineInput) : null;
  const deltaSummary = base
    ? `ΔPG ${(curr.pgProdKgH - base.pgProdKgH).toFixed(0)} kg/h, ΔT_S3 ${(curr.streams.s3.tempC - base.streams.s3.tempC).toFixed(1)} °C, ΔFlood ${((curr.t101.maxFloodFrac - base.t101.maxFloodFrac) * 100).toFixed(1)}%`
    : `Current PG ${curr.pgProdKgH.toFixed(0)} kg/h, T_S3 ${curr.streams.s3.tempC.toFixed(1)} °C, T-101 ${(curr.t101.maxFloodFrac * 100).toFixed(0)}% flood`;

  emit({
    type: 'action',
    action: {
      kind: 'compare_plant_baseline',
      narration,
      deltaSummary,
    },
  });
  return { current: summarizeSolvedPlant(curr), deltaSummary };
}

export async function streamPlantGibbsTurn(
  req: PlantGibbsRequest,
  emit: (ev: PlantGibbsStreamEvent) => void,
  signal?: AbortSignal,
  extras: GibbsExtras = {},
): Promise<void> {
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) {
    emit({ type: 'error', message: 'GOOGLE_API_KEY is not configured' });
    return;
  }

  const recent = req.messages.slice(-8);
  const solvedInitial = solvePlant(req.context.input);
  const state: PlantToolState = {
    ctx: req.context,
    workingInput: structuredClone(req.context.input),
    touchedUnits: [],
    touchedTopics: [],
    allowTryTools: canRunTryTool(recent, Boolean(req.context.walkthroughStep)),
  };

  const userTurns = recent.filter((m) => m.role === 'user').map((m) => m.content);
  const lastUserMsg = userTurns[userTurns.length - 1] ?? '';
  const rag = retrievePlantContext({
    query: lastUserMsg,
    focusedUnit: req.context.focusedUnit,
    activeWarnings: solvedInitial.warnings,
  });
  const systemPrompt = composeGibbsSystemPrompt(
    buildPlantGibbsSystemPrompt(req.context, solvedInitial, lastUserMsg),
    extras.learner,
  );

  const contents: GeminiContent[] = recent.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const turn = await runGibbsTurn({
    apiKey,
    models: selectGibbsModels(),
    systemPrompt,
    contents,
    functionDeclarations: PLANT_FUNCTION_DECLARATIONS,
    executeTool: (name, args) => executePlantToolCall(name, args, state, emit),
    statusForTool: plantToolStatusLabel,
    onStatus: (text) => emit({ type: 'status', text }),
    groundingText: userTurns.join('\n'),
    getReceiptSources: () => buildPlantReceiptSources(solvePlant(state.workingInput), state.ctx),
    fallbackText: () => {
      const s = solvePlant(state.workingInput);
      return `The reactor runs at ${s.r100.tempC.toFixed(0)} °C, the cooler outlet leaves at ${s.streams.s3.tempC.toFixed(0)} °C, and the column sits at ${(s.t101.maxFloodFrac * 100).toFixed(0)} % of flooding.`;
    },
    signal,
  });
  if ('error' in turn) {
    if (!signal?.aborted) emit({ type: 'error', message: turn.error });
    return;
  }

  emitTextProgressively(turn.text, (text) => emit({ type: 'delta', text }));
  emit(groundingEvent(turn));

  const units = [...new Set(state.touchedUnits)];
  if (units.length === 0 && req.context.focusedUnit !== 'overview') units.push(req.context.focusedUnit);
  emit({
    type: 'citations',
    provenanceIds: [...new Set([...state.touchedTopics, ...rag.relevantTopicIds])].slice(0, 3),
    partIds: units.slice(0, 3),
  });
  emit({ type: 'done', modelUsed: turn.modelUsed });
}
