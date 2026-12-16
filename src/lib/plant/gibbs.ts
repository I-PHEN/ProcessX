import { z } from 'zod';
import autopsyCatalogJson from '@/data/plant/autopsy-cases.json';
import {
  emitTextProgressively,
  type GeminiContent,
  type GibbsExtras,
  type GibbsGroundingEvent,
  groundingEvent,
  runGibbsTurn,
} from '@/lib/gibbs/engine';
import { composeGibbsSystemPrompt } from '@/lib/gibbs/learner';
import { retrievePlantContext, retrievePlantTopics } from './rag';
import {
  BASELINE_V102_INPUT,
  type PlantAutopsyCasesCatalog,
  type PlantFocusId,
  type PlantInput,
  PlantInputSchema,
  type PlantResult,
} from './schema';
import { solvePlant } from './solver';
import { COLOR_MODES_3D } from '@/lib/three/types';

const autopsyCatalog = autopsyCatalogJson as PlantAutopsyCasesCatalog;

export const PLANT_GIBBS_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
] as const;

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
});

export const PlantGibbsRequestSchema = z.object({
  equipment: z.literal('plant'),
  messages: z.array(PlantGibbsChatMessageSchema).min(1).max(20),
  context: PlantGibbsUiContextSchema,
});

export type PlantGibbsUiContext = z.infer<typeof PlantGibbsUiContextSchema>;
export type PlantGibbsRequest = z.infer<typeof PlantGibbsRequestSchema>;

export type PlantGibbsClientAction =
  | {
      kind: 'focus_plant_unit';
      narration: string;
      focusedUnit: PlantFocusId;
      cameraPreset?: string;
      shellMode?: 'assembled' | 'cutaway' | 'glass';
      workbenchTab?: 'operate' | 'tanks' | 'streams' | 'autopsy' | 'sources';
    }
  | {
      kind: 'update_plant_controls';
      narration: string;
      nextInput: PlantInput;
      pinBaselineFirst?: boolean;
      summaryText: string;
    }
  | {
      kind: 'compare_plant_baseline';
      narration: string;
      deltaSummary: string;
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
    `You are **Gibbs**, ProcessX's voice-first plant engineering copilot for the **Connected Propylene Glycol Plant** (S-1 Fresh Feed -> R-100 Exothermic CSTR -> S-2 -> E-100 Cooler -> S-3 -> V-102 Vacuum Flash Drum (S-6 PO-rich vapour to recovery) -> S-7 -> T-101 Vacuum Product Recovery Column -> S-4 Distillate & S-5 PG Bottoms). V-102 strips unreacted PO before T-101 and soaks up any vapour E-100 lets through; it can be bypassed, in which case S-3 goes straight to T-101.

## NON-NEGOTIABLE RULES
1. NEVER calculate or invent numbers. Read every value strictly from Live Plant Telemetry or tool outputs.
2. When asked to inspect a unit ("zoom on E-100", "show T-101 flooding"), change unit controls, or compare against baseline, call the plant tools immediately with a brief 1-sentence \`narration\`.
3. Reply in **2–4 punchy spoken sentences (~35–70 words)** using plain Unicode (T_S3, X_A, q, Rf, 68.0 °C). Never use LaTeX \`$\` delimiters.`,

    `## LIVE CONNECTED PLANT SNAPSHOT
- Focused 3D Unit: ${ctx.focusedUnit}, Tab: ${ctx.workbenchTab}, Mode: ${ctx.mode}
- Solved Plant Telemetry: ${JSON.stringify(summarizeSolvedPlant(solved))}`,
  ];

  if (ctx.walkthroughStep) {
    const s = ctx.walkthroughStep;
    sections.push(
      `## WALKTHROUGH PAUSED
The student paused the guided walkthrough "When the cooling water fails" at step ${s.index} of ${s.total}, "${s.title}", to ask you something. What you had just said: "${s.narration}"
Answer their question in at most three short sentences, tied to what they are looking at, then stop. Do not change any plant controls. The walkthrough resumes when they tap Resume.`,
    );
  }

  if (ctx.tanks) {
    sections.push(
      `## TANK FARM (LIVE, DYNAMIC)
T-100 feed tank: LIC-100 fills it through LV-100 to match the S-1 draw by P-100. T-102 product tank: takes S-5 from T-101 after product cooler E-104 (cooling water at design flow; TIC-104 holds the product temperature with TV-104 on a bypass round E-104; TAH-102 at 50 °C); LIC-102 draws it down through P-104 and LV-102 to storage. Levels integrate (in − out)/A; PI loops are SIMC-tuned. Alarms: LAHH 90 %, LAH 80 %, LAL 20 %, LALL 10 %.
Snapshot: ${JSON.stringify(ctx.tanks)}`,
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

const PLANT_FUNCTION_DECLARATIONS = [
  {
    name: 'focus_plant_unit',
    description:
      'Fly 3D Smart-LOD camera to focus R-100, E-100, T-101, or Full Plant overview and optionally open cutaway/glass view or switch workbench tab.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        focusedUnit: { type: 'STRING', description: 'overview, r100, e100, or t101' },
        shellMode: { type: 'STRING', description: 'assembled, cutaway, or glass' },
        workbenchTab: { type: 'STRING', description: 'operate, tanks, streams, autopsy, or sources' },
      },
      required: ['narration', 'focusedUnit'],
    },
  },
  {
    name: 'update_plant_controls',
    description:
      'Adjust R-100, E-100, V-102 or T-101 plant operating parameters simultaneously in the connected train.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        pinBaselineFirst: { type: 'BOOLEAN' },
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
    description: 'Compare current plant KPIs against pinned baseline.',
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
      'Retrieve plant knowledge notes (coupling between units, R-100 multiplicity and relief, E-100 conditioning, T-101 vacuum flooding) when the snapshot does not cover the question.',
    parameters: {
      type: 'OBJECT',
      properties: { query: { type: 'STRING' } },
      required: ['query'],
    },
  },
  {
    name: 'ask_check_question',
    description:
      'Show the student a 3-option check card about cause and effect in the plant. Use after explaining a why/how, at most once per reply.',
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
];

interface PlantToolState {
  ctx: PlantGibbsUiContext;
  workingInput: PlantInput;
  touchedUnits: PlantFocusId[];
  touchedTopics: string[];
}

function executePlantToolCall(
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

  if (name === 'focus_plant_unit') {
    const rawUnit = String(args.focusedUnit ?? 'overview').toLowerCase();
    const focusedUnit: PlantFocusId =
      rawUnit === 'r100' || rawUnit === 'e100' || rawUnit === 't101'
        ? rawUnit
        : 'overview';
    if (focusedUnit !== 'overview') state.touchedUnits.push(focusedUnit);
    const shell =
      args.shellMode === 'assembled' || args.shellMode === 'glass' || args.shellMode === 'cutaway'
        ? args.shellMode
        : undefined;
    const tab =
      args.workbenchTab === 'operate' ||
      args.workbenchTab === 'tanks' ||
      args.workbenchTab === 'streams' ||
      args.workbenchTab === 'autopsy' ||
      args.workbenchTab === 'sources'
        ? args.workbenchTab
        : undefined;

    emit({
      type: 'action',
      action: {
        kind: 'focus_plant_unit',
        narration,
        focusedUnit,
        cameraPreset: focusedUnit,
        shellMode: shell,
        workbenchTab: tab,
      },
    });
    const solved = solvePlant(state.workingInput);
    return { focusedUnit, summary: summarizeSolvedPlant(solved) };
  }

  if (name === 'update_plant_controls') {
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
    return summarizeSolvedPlant(solved);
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

  const solvedInitial = solvePlant(req.context.input);
  const state: PlantToolState = {
    ctx: req.context,
    workingInput: structuredClone(req.context.input),
    touchedUnits: [],
    touchedTopics: [],
  };

  const recent = req.messages.slice(-8);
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
    models: PLANT_GIBBS_MODELS,
    systemPrompt,
    contents,
    functionDeclarations: PLANT_FUNCTION_DECLARATIONS,
    executeTool: (name, args) => executePlantToolCall(name, args, state, emit),
    onStatus: (text) => emit({ type: 'status', text }),
    groundingText: userTurns.join('\n'),
    fallbackText: () => {
      const s = solvePlant(state.workingInput);
      return `Plant now: R-100 at ${s.r100.tempC.toFixed(1)} °C, S-3 leaves E-100 at ${s.streams.s3.tempC.toFixed(1)} °C, T-101 at ${(s.t101.maxFloodFrac * 100).toFixed(0)}% flood.`;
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
