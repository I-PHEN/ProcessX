import { z } from 'zod';
import autopsyCatalogJson from '@/data/heat-exchanger/autopsy-cases.json';
import guideCatalogJson from '@/data/heat-exchanger/guide-chapters.json';
import quizCatalogJson from '@/data/heat-exchanger/quiz-items.json';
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
import { MODE_IDS_FOR_GIBBS } from '@/lib/arena/modes';
import { formatGibbsEnvironmentPrompt } from '@/lib/gibbs/environment';
import { composeGibbsSystemPrompt, GibbsProbesSchema } from '@/lib/gibbs/learner';
import { labGibbsRules, labStatusLabel, refuseLabTool, WalkthroughStepSchema } from '@/lib/gibbs/labStage';
import { canRunTryTool } from '@/lib/gibbs/tryGate';
import type { ColorMode3D, ShellMode } from '@/lib/three/types';
import { compareHeatExchangerRuns, HX_SPEC_MAX_SHELL_DP, HX_SPEC_MAX_TH_OUT, HX_SPEC_MAX_TUBE_DP, HX_SPEC_MIN_FT } from './compare';
import { getHxComponentRecord, getHxProvenanceCatalog, normalizeHxComponentId } from './knowledge';
import {
  buildCompactHxBoundaryIndex,
  buildCompactHxHardwareIndex,
  retrieveHxContext,
  trimHxConversationHistory,
} from './rag';
import {
  type HeatExchangerInput,
  HeatExchangerInputSchema,
  type HeatExchangerResult,
  type HxAutopsyCasesCatalog,
  type HxGuideChaptersCatalog,
  type HxQuizItemsCatalog,
} from './schema';
import { solveHeatExchanger } from './solver';
import { COLOR_MODES_3D } from '@/lib/three/types';

const autopsyCatalog = autopsyCatalogJson as HxAutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as HxGuideChaptersCatalog;
const quizCatalog = quizCatalogJson as HxQuizItemsCatalog;

export const HX_GIBBS_MODELS = selectGibbsModels();

export const HxGibbsChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(6000),
});

export const HxGibbsDirectorBeatContextSchema = z.object({
  scriptId: z.string(),
  chapterTitle: z.string(),
  beatIndex: z.number().int().min(0),
  totalBeats: z.number().int().min(1),
  beatTitle: z.string(),
});

export const HxGibbsUiContextSchema = z.object({
  mode: z.enum(['guide', 'lab', 'autopsy', 'quiz']),
  workbenchTab: z.enum(['operate', 'profile', 'hydraulics', 'provenance']),
  drawerOpen: z.boolean(),
  inspectorOpen: z.boolean(),
  input: HeatExchangerInputSchema,
  baselineInput: HeatExchangerInputSchema.nullable(),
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
  selectedPartId: z.string().nullable(),
  probes: GibbsProbesSchema.optional(),
  chapterIndex: z.number().int().min(0).max(10).default(0),
  activeAutopsyId: z.string().nullable().default(null),
  revealedClueCount: z.number().int().min(0).max(10).default(0),
  autopsySolved: z.boolean().default(false),
  activeQuizId: z.string().nullable().default(null),
  activeDirectorBeat: HxGibbsDirectorBeatContextSchema.nullable().optional(),
  walkthroughStep: WalkthroughStepSchema.optional(),
  cinemaMode: z.boolean().optional(),
});

export const HxGibbsRequestSchema = z.object({
  equipment: z.literal('heat-exchanger').optional(),
  messages: z.array(HxGibbsChatMessageSchema).min(1).max(20),
  context: HxGibbsUiContextSchema,
});

export type HxGibbsUiContext = z.infer<typeof HxGibbsUiContextSchema>;
export type HxGibbsRequest = z.infer<typeof HxGibbsRequestSchema>;

export interface HxGibbsSliderDeltaSummary {
  field: string;
  label: string;
  from: string;
  to: string;
}

export interface HxGibbsDemoBeatAction {
  title: string;
  narration: string;
  targetPartId?: string | null;
  cameraPreset?: string;
  viewMode?: 'callout' | 'ghost' | 'isolate' | 'overview';
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  flowPath?: boolean;
  heatPath?: boolean;
  explode?: number;
  workbenchTab?: 'operate' | 'profile' | 'hydraulics' | 'provenance';
  inputPatch?: Partial<HeatExchangerInput>;
}

export type HxGibbsClientAction =
  | {
      kind: 'update_sliders';
      narration: string;
      prevInput: HeatExchangerInput;
      nextInput: HeatExchangerInput;
      pinBaselineFirst?: boolean;
      summaryDeltas: HxGibbsSliderDeltaSummary[];
    }
  | {
      kind: 'viewport';
      narration: string;
      selectPartId?: string | null;
      cameraPreset?: string;
      shellMode?: ShellMode;
      colorMode?: ColorMode3D;
      flowPath?: boolean;
      heatPath?: boolean;
      isolate?: boolean;
      ghost?: boolean;
      pidTags?: boolean;
      explode?: number;
      workbenchTab?: 'operate' | 'profile' | 'hydraulics' | 'provenance';
      focusedProvenanceId?: string;
      drawerOpen?: boolean;
      inspectorOpen?: boolean;
      cinemaMode?: boolean;
      viewingBaseline?: boolean;
    }
  | {
      kind: 'navigate_mode';
      narration: string;
      mode: 'guide' | 'lab' | 'autopsy' | 'quiz';
      chapterIndex?: number;
      autopsyCaseId?: string;
      quizItemId?: string;
      resetToBaseline?: boolean;
      nextInput?: HeatExchangerInput;
    }
  | {
      kind: 'run_demo';
      narration: string;
      demoTitle: string;
      beats: HxGibbsDemoBeatAction[];
    };

export interface HxGibbsSocraticCard {
  prompt: string;
  options: Array<{ id: 'a' | 'b' | 'c'; label: string }>;
  correctOptionId: 'a' | 'b' | 'c';
  explanation: string;
  focusPartId?: string;
  provenanceId?: string;
}

export type HxGibbsStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'action'; action: HxGibbsClientAction }
  | { type: 'quiz_card'; card: HxGibbsSocraticCard }
  | { type: 'delta'; text: string }
  | { type: 'citations'; provenanceIds: string[]; partIds: string[] }
  | GibbsGroundingEvent
  | { type: 'done'; modelUsed: string }
  | { type: 'error'; message: string };

const NUMERIC_BOUNDS: Record<
  'mHotKgS' | 'tHotInC' | 'mColdKgS' | 'tColdInC' | 'foulingFactor' | 'baffleCount' | 'baffleCutPct' | 'pluggedTubePct',
  { min: number; max: number; integer?: boolean; label: string; fmt: (v: number) => string }
> = {
  mHotKgS: { min: 2, max: 20, label: 'Hot Toluene Flow', fmt: (v) => `${v.toFixed(1)} kg/s` },
  tHotInC: { min: 80, max: 160, label: 'Toluene Inlet T', fmt: (v) => `${v.toFixed(0)} °C` },
  mColdKgS: { min: 3, max: 25, label: 'CW Flow', fmt: (v) => `${v.toFixed(1)} kg/s` },
  tColdInC: { min: 10, max: 40, label: 'CW Inlet T', fmt: (v) => `${v.toFixed(0)} °C` },
  foulingFactor: { min: 0, max: 0.002, label: 'Fouling', fmt: (v) => `${(v * 1e4).toFixed(1)}e-4` },
  baffleCount: { min: 3, max: 14, integer: true, label: 'Baffle Count', fmt: (v) => `${Math.round(v)}` },
  baffleCutPct: { min: 15, max: 45, label: 'Baffle Cut', fmt: (v) => `${v.toFixed(0)}%` },
  pluggedTubePct: { min: 0, max: 60, label: 'Plugged Tubes', fmt: (v) => `${v.toFixed(0)}%` },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function summarizeSolvedHx(solved: HeatExchangerResult) {
  return {
    inSpec: solved.inSpec,
    inputs: solved.inputs,
    thermal: {
      tHotOutC: Number(solved.tHotOutC.toFixed(2)),
      tColdOutC: Number(solved.tColdOutC.toFixed(2)),
      dutyMW: Number(solved.dutyMW.toFixed(3)),
      uCleanWm2K: Number(solved.uCleanWm2K.toFixed(1)),
      uOverallWm2K: Number(solved.uOverallWm2K.toFixed(1)),
      cleanlinessPct: Number(solved.foulingCleanlinessPct.toFixed(1)),
      effectivenessPct: Number((solved.effectiveness * 100).toFixed(1)),
      ntu: Number(solved.ntu.toFixed(2)),
      lmtdCounterC: Number(solved.lmtdCounterC.toFixed(2)),
      ftCorrection: Number(solved.ftCorrection.toFixed(3)),
      minApproachC: Number(solved.deltaTMinApproachC.toFixed(1)),
      specLimits: `tHotOut<=${HX_SPEC_MAX_TH_OUT}°C, dPs<=${HX_SPEC_MAX_SHELL_DP}kPa, dPt<=${HX_SPEC_MAX_TUBE_DP}kPa, Ft>=${HX_SPEC_MIN_FT}`,
    },
    resistancesPct: {
      shell: Number(solved.resistances.shellFilmPct.toFixed(1)),
      wall: Number(solved.resistances.wallPct.toFixed(1)),
      fouling: Number(solved.resistances.foulingPct.toFixed(1)),
      tube: Number(solved.resistances.tubeFilmPct.toFixed(1)),
    },
    bellDelaware: {
      reShell: Math.round(solved.bellDelaware.reShell),
      vShellMs: Number(solved.bellDelaware.vShellMs.toFixed(2)),
      hoWm2K: Number(solved.bellDelaware.hoWm2K.toFixed(1)),
      Jc: Number(solved.bellDelaware.Jc.toFixed(2)),
      Jl: Number(solved.bellDelaware.Jl.toFixed(2)),
      Jb: Number(solved.bellDelaware.Jb.toFixed(2)),
      bypassPct: Number((solved.bellDelaware.bypassFraction * 100).toFixed(1)),
      deltaPShellKPa: Number(solved.bellDelaware.deltaPShellKPa.toFixed(1)),
    },
    tubeSide: {
      activeTubes: solved.tubeSide.activeTubes,
      passes: solved.tubeSide.effectivePasses,
      reTube: Math.round(solved.tubeSide.reTube),
      vTubeMs: Number(solved.tubeSide.vTubeMs.toFixed(2)),
      hiWm2K: Math.round(solved.tubeSide.hiWm2K),
      deltaPTubeKPa: Number(solved.tubeSide.deltaPTubeKPa.toFixed(1)),
    },
    warnings: solved.warnings,
  };
}

export function buildHxGibbsSystemPrompt(
  ctx: HxGibbsUiContext,
  solved: HeatExchangerResult,
  userQuery = '',
  recentUserTurns: string[] = [],
): string {
  const activePart = ctx.selectedPartId ? getHxComponentRecord(ctx.selectedPartId, solved) : null;
  const activeChapter = guideCatalog.chapters[ctx.chapterIndex] ?? guideCatalog.chapters[0];
  const activeAutopsy = ctx.activeAutopsyId
    ? autopsyCatalog.cases.find((c) => c.id === ctx.activeAutopsyId) ?? null
    : null;
  const activeQuiz = ctx.activeQuizId
    ? quizCatalog.items.find((q) => q.id === ctx.activeQuizId) ?? null
    : null;

  const ragResult = retrieveHxContext({
    query: userQuery,
    recentUserTurns,
    selectedPartId: ctx.selectedPartId,
    workbenchTab: ctx.workbenchTab,
    activeWarnings: solved.warnings,
    activeChapterId: ctx.mode === 'guide' ? activeChapter?.id : null,
    maxChars: 1700,
    maxChunks: 5,
  });

  const sections: string[] = [
    `You are **Gibbs**, ProcessX's LIVE VOICE-FIRST chemical engineering copilot for **E-100 TEMA-AES Shell & Tube Cooler** (Hot Toluene 4.0 bar on shell side vs. Cooling Water 3.5 bar in 128 copper tubes; Bell–Delaware + Gnielinski/Darcy + ε–NTU/LMTD).

## NON-NEGOTIABLE RULES
1. NEVER calculate or invent numbers. Read every value strictly from Live Solver JSON or tool responses (\`updateHxSliders\`, \`runWhatIfSimulation\`, \`runChoreographedDemo\`, \`navigateLabMode\`, \`lookupHxKnowledge\`).
2. When asked to change inputs ("foul the tubes", "switch to co-current"), inspect hardware ("show me the baffles"), or run demos, ALWAYS call UI tools immediately with a crisp 1-sentence \`narration\`.
3. Reply in **2–4 punchy spoken sentences (~35–70 words)** using plain Unicode (\`U_o\`, \`R_f\`, \`F_t\`, \`h_o\`, \`ΔPs\`, \`ΔPt\`, \`78.5 °C\`). Never emit LaTeX \`$\` delimiters.
4. Model boundaries: ${buildCompactHxBoundaryIndex()}. Visual streamlines/crust are solver-driven illustrations, not CFD.

## HARDWARE IDS & BOUNDS
- P&ID IDs: ${buildCompactHxHardwareIndex()}.
- Modes: guide (4 chapters), lab, autopsy (4 cases), quiz (5 checks) | Tabs: operate, profile, hydraulics, provenance | Bounds: mHot 2–20, tHotIn 80–160°C, mCold 3–25, tColdIn 10–40°C, Rf 0–0.0020, baffles 3–14, cut 15–45%, plugged 0–60%, arrangement counter-current|co-current, passes 1|2.`,

    `## LIVE EXCHANGER SNAPSHOT
${formatGibbsEnvironmentPrompt({
  mode: ctx.mode,
  workbenchTab: ctx.workbenchTab,
  drawerOpen: ctx.drawerOpen,
  inspectorOpen: ctx.inspectorOpen,
  cinemaMode: ctx.cinemaMode,
  viewingBaseline: ctx.viewingBaseline,
  hasBaseline: Boolean(ctx.baselineInput),
  shellMode: ctx.shellMode,
  colorMode: ctx.colorMode,
  activePresetId: ctx.activePresetId,
  selectedPartId: ctx.selectedPartId,
  overlays: ctx.overlays,
})}
- Selected: ${ctx.selectedPartId ?? 'none'}${activePart ? ` (${activePart.tag}: ${JSON.stringify(activePart.liveValues)})` : ''}
- Solver: ${JSON.stringify(summarizeSolvedHx(solved))}`,
  ];

  if (ctx.baselineInput) {
    const baseSolved = solveHeatExchanger(ctx.baselineInput);
    const cmp = compareHeatExchangerRuns(baseSolved, solved);
    sections.push(
      `## BASELINE DELTAS\nΔQ=${cmp.dutyDeltaMW.toFixed(3)}MW (${cmp.dutyDeltaPct.toFixed(1)}%), ΔTh_out=${cmp.tHotOutDeltaC.toFixed(1)}°C, ΔUo=${cmp.uDeltaWm2K.toFixed(0)}W/m²K, ΔPs_diff=${cmp.shellDpDeltaKPa.toFixed(1)}kPa, ΔPt_diff=${cmp.tubeDpDeltaKPa.toFixed(1)}kPa, ΔFt=${cmp.ftDelta.toFixed(3)}`,
    );
  }

  if (ctx.activeDirectorBeat) {
    sections.push(
      `## DIRECTOR STATUS\nBeat ${ctx.activeDirectorBeat.beatIndex + 1}/${ctx.activeDirectorBeat.totalBeats}: "${ctx.activeDirectorBeat.chapterTitle}" — ${ctx.activeDirectorBeat.beatTitle}. Explain briefly and suggest Resume.`,
    );
  }

  if (ctx.mode === 'guide' && activeChapter) {
    sections.push(
      `## GUIDE\nCh ${activeChapter.number} (${activeChapter.id}): "${activeChapter.title}"`,
    );
  } else if (ctx.mode === 'autopsy' && activeAutopsy) {
    if (ctx.autopsySolved) {
      sections.push(
        `## AUTOPSY (SOLVED)\n${activeAutopsy.caseNumber} "${activeAutopsy.title}" solved! Diagnosis: ${activeAutopsy.faultLabel}. ${activeAutopsy.faultDiagnosis}`,
      );
    } else {
      sections.push(
        `## AUTOPSY (ACTIVE — ANTI-SPOILER GUARD)\n${activeAutopsy.caseNumber}: "${activeAutopsy.title}". Symptom: ${activeAutopsy.symptomHeadline}. Clues seen: ${ctx.revealedClueCount}/${activeAutopsy.clues.length}. Guide via telemetry (resistance pie, Bell–Delaware Jb/Jc, ΔPs vs ΔPt, Ft) WITHOUT revealing root fault or exact fix.`,
      );
    }
  } else if (ctx.mode === 'quiz' && activeQuiz) {
    sections.push(
      `## QUIZ (ACTIVE — DO NOT REVEAL ANSWER LETTER)\n${activeQuiz.topic}: ${activeQuiz.question}`,
    );
  }

  if (ragResult.formatted) {
    sections.push(`## RETRIEVED E-100 KNOWLEDGE (${ragResult.chunks.length} chunks)\n${ragResult.formatted}`);
  }

  return sections.join('\n\n');
}

const HX_FUNCTION_DECLARATIONS = [
  {
    name: 'updateHxSliders',
    description:
      'Modify one or more E-100 operating parameters in real time and update the 3D cutaway, fouling crust, and axial profile.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        pinCurrentAsBaselineFirst: { type: 'BOOLEAN' },
        mHotKgS: { type: 'NUMBER', description: 'Shell-side hot toluene flow (2..20 kg/s)' },
        tHotInC: { type: 'NUMBER', description: 'Hot toluene inlet temp (80..160 °C)' },
        mColdKgS: { type: 'NUMBER', description: 'Tube-side cooling water flow (3..25 kg/s)' },
        tColdInC: { type: 'NUMBER', description: 'Cooling water inlet temp (10..40 °C)' },
        foulingFactor: { type: 'NUMBER', description: 'Fouling resistance Rf (0..0.0020 m2*K/W)' },
        baffleCount: { type: 'INTEGER', description: 'Number of segmental baffles (3..14)' },
        baffleCutPct: { type: 'NUMBER', description: 'Segmental baffle cut % (15..45)' },
        pluggedTubePct: { type: 'NUMBER', description: 'Plugged tube percentage (0..60)' },
        flowArrangement: { type: 'STRING', description: 'counter-current or co-current' },
        tubePasses: { type: 'INTEGER', description: '1 or 2' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'focusSubComponent',
    description:
      'Inspect a specific E-100 part (shell, bundle, baffles, bonnet, rear_head, tubesheet_front, bolts, shell_inlet, shell_outlet, tube_inlet, tube_outlet, ti_201, pi_201) with spatial callout and optional soft ghost/isolate.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        targetQuery: { type: 'STRING' },
        viewMode: { type: 'STRING', description: 'callout, ghost, or isolate' },
        shellMode: { type: 'STRING', description: 'assembled, cutaway, or glass' },
        workbenchTab: { type: 'STRING', description: 'operate, profile, hydraulics, or provenance' },
      },
      required: ['narration', 'targetQuery'],
    },
  },
  {
    name: 'runChoreographedDemo',
    description:
      'Execute a multi-step (2-4 beats) choreographed walkthrough showing physics, 3D teardown, or fouling/hydraulics.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        demoTitle: { type: 'STRING' },
        beats: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              narration: { type: 'STRING' },
              targetPartId: { type: 'STRING' },
              cameraPreset: { type: 'STRING' },
              viewMode: { type: 'STRING' },
              shellMode: { type: 'STRING' },
              colorMode: { type: 'STRING' },
              flowPath: { type: 'BOOLEAN' },
              heatPath: { type: 'BOOLEAN' },
              explode: { type: 'NUMBER' },
              workbenchTab: { type: 'STRING' },
              inputPatch: {
                type: 'OBJECT',
                properties: {
                  mHotKgS: { type: 'NUMBER' },
                  tHotInC: { type: 'NUMBER' },
                  mColdKgS: { type: 'NUMBER' },
                  tColdInC: { type: 'NUMBER' },
                  foulingFactor: { type: 'NUMBER' },
                  baffleCount: { type: 'INTEGER' },
                  baffleCutPct: { type: 'NUMBER' },
                  pluggedTubePct: { type: 'NUMBER' },
                  flowArrangement: { type: 'STRING' },
                  tubePasses: { type: 'INTEGER' },
                },
              },
            },
            required: ['title', 'narration'],
          },
        },
      },
      required: ['narration', 'demoTitle', 'beats'],
    },
  },
  {
    name: 'controlViewportAndEquipment',
    description:
      'Control shellMode, colorMode (realistic, temperature, fouling), cameraPreset, flowPath, heatPath, isolate, ghost, pidTags, explode, or workbenchTab.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        selectPartId: { type: 'STRING' },
        cameraPreset: { type: 'STRING', description: 'overview, bundle, baffles, bonnet, nozzles, teardown' },
        shellMode: { type: 'STRING' },
        colorMode: { type: 'STRING', description: 'realistic, temperature, or fouling' },
        flowPath: { type: 'BOOLEAN' },
        heatPath: { type: 'BOOLEAN' },
        isolate: { type: 'BOOLEAN' },
        ghost: { type: 'BOOLEAN' },
        pidTags: { type: 'BOOLEAN' },
        explode: { type: 'NUMBER' },
        workbenchTab: { type: 'STRING' },
        focusedProvenanceId: { type: 'STRING' },
        drawerOpen: { type: 'BOOLEAN', description: 'Open or close the Workbench drawer' },
        inspectorOpen: { type: 'BOOLEAN', description: 'Open or close the part Inspector' },
        cinemaMode: { type: 'BOOLEAN', description: 'Toggle Full Stage (cinema) view' },
        viewingBaseline: { type: 'BOOLEAN', description: 'Toggle viewing pinned baseline' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'navigateLabMode',
    description: 'Switch E-100 arena mode (guide, lab, autopsy, quiz) or open a specific chapter/case.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        mode: { type: 'STRING', description: MODE_IDS_FOR_GIBBS },
        chapterIndex: { type: 'INTEGER' },
        autopsyCaseId: { type: 'STRING' },
        quizItemId: { type: 'STRING' },
        resetToBaseline: { type: 'BOOLEAN' },
      },
      required: ['narration', 'mode'],
    },
  },
  {
    name: 'runWhatIfSimulation',
    description: 'Run a read-only thermal-hydraulic calculation without changing live UI sliders.',
    parameters: {
      type: 'OBJECT',
      properties: {
        hypothesisLabel: { type: 'STRING' },
        mHotKgS: { type: 'NUMBER' },
        tHotInC: { type: 'NUMBER' },
        mColdKgS: { type: 'NUMBER' },
        tColdInC: { type: 'NUMBER' },
        foulingFactor: { type: 'NUMBER' },
        baffleCount: { type: 'INTEGER' },
        baffleCutPct: { type: 'NUMBER' },
        pluggedTubePct: { type: 'NUMBER' },
        flowArrangement: { type: 'STRING' },
        tubePasses: { type: 'INTEGER' },
      },
      required: ['hypothesisLabel'],
    },
  },
  {
    name: 'lookupHxKnowledge',
    description: 'Retrieve additional E-100 Bell–Delaware, TEMA, Gnielinski, or hardware RAG chunks.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING' },
      },
      required: ['query'],
    },
  },
  {
    name: 'poseSocraticQuestion',
    description: 'Show a 3-option conceptual check card in chat.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' },
        optionA: { type: 'STRING' },
        optionB: { type: 'STRING' },
        optionC: { type: 'STRING' },
        correctOption: { type: 'STRING' },
        explanation: { type: 'STRING' },
        focusPartId: { type: 'STRING' },
        provenanceId: { type: 'STRING' },
      },
      required: ['prompt', 'optionA', 'optionB', 'optionC', 'correctOption', 'explanation'],
    },
  },
];

function sanitizeHxInputPatch(
  base: HeatExchangerInput,
  args: Record<string, unknown>,
): HeatExchangerInput {
  const next: HeatExchangerInput = { ...base };
  (Object.keys(NUMERIC_BOUNDS) as Array<keyof typeof NUMERIC_BOUNDS>).forEach((k) => {
    const val = args[k];
    if (typeof val === 'number' && Number.isFinite(val)) {
      const meta = NUMERIC_BOUNDS[k];
      const v = meta.integer ? Math.round(val) : val;
      next[k] = clamp(v, meta.min, meta.max);
    }
  });
  if (args.flowArrangement === 'co-current' || args.flowArrangement === 'counter-current') {
    next.flowArrangement = args.flowArrangement;
  }
  if (args.tubePasses === 1 || args.tubePasses === 2) {
    next.tubePasses = args.tubePasses;
  }
  if (next.tHotInC <= next.tColdInC + 10) {
    next.tHotInC = clamp(next.tColdInC + 15, 80, 160);
  }
  return HeatExchangerInputSchema.parse(next);
}

interface HxToolState {
  workingInput: HeatExchangerInput;
  workingContext: HxGibbsUiContext;
  touchedParts: string[];
  touchedProvenance: string[];
}

export function executeHxToolCall(
  name: string,
  rawArgs: Record<string, unknown>,
  state: HxToolState,
  emit?: (ev: HxGibbsStreamEvent) => void,
): Record<string, unknown> {
  if (name === 'updateHxSliders') {
    const prevInput = { ...state.workingInput };
    const nextInput = sanitizeHxInputPatch(prevInput, rawArgs);
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Updating E-100 operating conditions...';

    const summaryDeltas: HxGibbsSliderDeltaSummary[] = [];
    (Object.keys(NUMERIC_BOUNDS) as Array<keyof typeof NUMERIC_BOUNDS>).forEach((k) => {
      if (Math.abs(nextInput[k] - prevInput[k]) > 1e-9) {
        const meta = NUMERIC_BOUNDS[k];
        summaryDeltas.push({
          field: k,
          label: meta.label,
          from: meta.fmt(prevInput[k]),
          to: meta.fmt(nextInput[k]),
        });
      }
    });
    if (nextInput.flowArrangement !== prevInput.flowArrangement) {
      summaryDeltas.push({
        field: 'flowArrangement',
        label: 'Arrangement',
        from: prevInput.flowArrangement,
        to: nextInput.flowArrangement,
      });
    }
    if (nextInput.tubePasses !== prevInput.tubePasses) {
      summaryDeltas.push({
        field: 'tubePasses',
        label: 'Tube Passes',
        from: `${prevInput.tubePasses}-pass`,
        to: `${nextInput.tubePasses}-pass`,
      });
    }

    state.workingInput = nextInput;
    state.workingContext = { ...state.workingContext, input: nextInput };

    const solvedPrev = solveHeatExchanger(prevInput);
    const solvedNext = solveHeatExchanger(nextInput);
    const cmp = compareHeatExchangerRuns(solvedPrev, solvedNext);

    emit?.({
      type: 'action',
      action: {
        kind: 'update_sliders',
        narration,
        prevInput,
        nextInput,
        pinBaselineFirst: Boolean(rawArgs.pinCurrentAsBaselineFirst),
        summaryDeltas,
      },
    });

    return {
      applied: true,
      summaryDeltas,
      newSolvedState: summarizeSolvedHx(solvedNext),
      deltas: cmp,
    };
  }

  if (name === 'focusSubComponent') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Focusing camera on exchanger component...';
    const q = typeof rawArgs.targetQuery === 'string' ? rawArgs.targetQuery.trim() : '';
    const selectPartId = q ? normalizeHxComponentId(q) : null;
    if (selectPartId) state.touchedParts.push(selectPartId);

    const viewMode =
      rawArgs.viewMode === 'ghost' || rawArgs.viewMode === 'isolate' ? rawArgs.viewMode : 'callout';
    const shellMode =
      rawArgs.shellMode === 'assembled' || rawArgs.shellMode === 'cutaway' || rawArgs.shellMode === 'glass'
        ? rawArgs.shellMode
        : undefined;
    const workbenchTab =
      rawArgs.workbenchTab === 'operate' ||
      rawArgs.workbenchTab === 'profile' ||
      rawArgs.workbenchTab === 'hydraulics' ||
      rawArgs.workbenchTab === 'provenance'
        ? rawArgs.workbenchTab
        : undefined;

    emit?.({
      type: 'action',
      action: {
        kind: 'viewport',
        narration,
        selectPartId,
        ghost: viewMode === 'ghost',
        isolate: viewMode === 'isolate',
        ...(shellMode ? { shellMode } : {}),
        ...(workbenchTab ? { workbenchTab } : {}),
      },
    });

    const solved = solveHeatExchanger(state.workingInput);
    const rec = selectPartId ? getHxComponentRecord(selectPartId, solved) : null;
    return { applied: Boolean(rec), inspectedPart: rec };
  }

  if (name === 'runChoreographedDemo') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Starting E-100 walkthrough...';
    const demoTitle =
      typeof rawArgs.demoTitle === 'string' && rawArgs.demoTitle.trim()
        ? rawArgs.demoTitle.trim()
        : 'E-100 Live Demo';
    const rawBeats = Array.isArray(rawArgs.beats) ? rawArgs.beats.slice(0, 4) : [];

    let runningInput = { ...state.workingInput };
    const sanitizedBeats: HxGibbsDemoBeatAction[] = [];

    for (const item of rawBeats) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const title = typeof b.title === 'string' && b.title.trim() ? b.title.trim() : 'Step';
      const beatNarration =
        typeof b.narration === 'string' && b.narration.trim() ? b.narration.trim() : title;
      let targetPartId: string | null | undefined;
      if (typeof b.targetPartId === 'string') {
        const tr = b.targetPartId.trim();
        targetPartId = !tr || tr.toLowerCase() === 'none' ? null : normalizeHxComponentId(tr);
        if (targetPartId) state.touchedParts.push(targetPartId);
      }

      let patch: Partial<HeatExchangerInput> | undefined;
      if (b.inputPatch && typeof b.inputPatch === 'object') {
        const nextFull = sanitizeHxInputPatch(runningInput, b.inputPatch as Record<string, unknown>);
        patch = { ...nextFull };
        runningInput = nextFull;
      }

      sanitizedBeats.push({
        title,
        narration: beatNarration,
        ...(targetPartId !== undefined ? { targetPartId } : {}),
        ...(typeof b.cameraPreset === 'string' ? { cameraPreset: b.cameraPreset } : {}),
        ...(b.viewMode === 'callout' || b.viewMode === 'ghost' || b.viewMode === 'isolate' || b.viewMode === 'overview'
          ? { viewMode: b.viewMode }
          : {}),
        ...(b.shellMode === 'assembled' || b.shellMode === 'cutaway' || b.shellMode === 'glass'
          ? { shellMode: b.shellMode }
          : {}),
        ...(b.colorMode === 'realistic' || b.colorMode === 'temperature' || b.colorMode === 'fouling'
          ? { colorMode: b.colorMode }
          : {}),
        ...(typeof b.flowPath === 'boolean' ? { flowPath: b.flowPath } : {}),
        ...(typeof b.heatPath === 'boolean' ? { heatPath: b.heatPath } : {}),
        ...(typeof b.explode === 'number' ? { explode: clamp(b.explode, 0, 1) } : {}),
        ...(b.workbenchTab === 'operate' ||
        b.workbenchTab === 'profile' ||
        b.workbenchTab === 'hydraulics' ||
        b.workbenchTab === 'provenance'
          ? { workbenchTab: b.workbenchTab }
          : {}),
        ...(patch ? { inputPatch: patch } : {}),
      });
    }

    state.workingInput = runningInput;
    state.workingContext = { ...state.workingContext, input: runningInput };
    if (sanitizedBeats.length > 0) {
      emit?.({
        type: 'action',
        action: { kind: 'run_demo', narration, demoTitle, beats: sanitizedBeats },
      });
    }
    return { applied: sanitizedBeats.length > 0, beatCount: sanitizedBeats.length };
  }

  if (name === 'controlViewportAndEquipment') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Updating 3D viewport...';
    let selectPartId: string | null | undefined;
    if (typeof rawArgs.selectPartId === 'string') {
      const tr = rawArgs.selectPartId.trim();
      selectPartId = !tr || tr.toLowerCase() === 'none' ? null : normalizeHxComponentId(tr);
      if (selectPartId) state.touchedParts.push(selectPartId);
    }

    emit?.({
      type: 'action',
      action: {
        kind: 'viewport',
        narration,
        ...(selectPartId !== undefined ? { selectPartId } : {}),
        ...(typeof rawArgs.cameraPreset === 'string' ? { cameraPreset: rawArgs.cameraPreset } : {}),
        ...(rawArgs.shellMode === 'assembled' || rawArgs.shellMode === 'cutaway' || rawArgs.shellMode === 'glass'
          ? { shellMode: rawArgs.shellMode }
          : {}),
        ...(rawArgs.colorMode === 'realistic' || rawArgs.colorMode === 'temperature' || rawArgs.colorMode === 'fouling'
          ? { colorMode: rawArgs.colorMode }
          : {}),
        ...(typeof rawArgs.flowPath === 'boolean' ? { flowPath: rawArgs.flowPath } : {}),
        ...(typeof rawArgs.heatPath === 'boolean' ? { heatPath: rawArgs.heatPath } : {}),
        ...(typeof rawArgs.isolate === 'boolean' ? { isolate: rawArgs.isolate } : {}),
        ...(typeof rawArgs.ghost === 'boolean' ? { ghost: rawArgs.ghost } : {}),
        ...(typeof rawArgs.pidTags === 'boolean' ? { pidTags: rawArgs.pidTags } : {}),
        ...(typeof rawArgs.explode === 'number' ? { explode: clamp(rawArgs.explode, 0, 1) } : {}),
        ...(rawArgs.workbenchTab === 'operate' ||
        rawArgs.workbenchTab === 'profile' ||
        rawArgs.workbenchTab === 'hydraulics' ||
        rawArgs.workbenchTab === 'provenance'
          ? { workbenchTab: rawArgs.workbenchTab }
          : {}),
        ...(typeof rawArgs.focusedProvenanceId === 'string'
          ? { focusedProvenanceId: rawArgs.focusedProvenanceId }
          : {}),
        ...(typeof rawArgs.drawerOpen === 'boolean' ? { drawerOpen: rawArgs.drawerOpen } : {}),
        ...(typeof rawArgs.inspectorOpen === 'boolean' ? { inspectorOpen: rawArgs.inspectorOpen } : {}),
        ...(typeof rawArgs.cinemaMode === 'boolean' ? { cinemaMode: rawArgs.cinemaMode } : {}),
        ...(typeof rawArgs.viewingBaseline === 'boolean' ? { viewingBaseline: rawArgs.viewingBaseline } : {}),
      },
    });
    return { applied: true };
  }

  if (name === 'navigateLabMode') {
    const mode =
      rawArgs.mode === 'guide' ||
      rawArgs.mode === 'lab' ||
      rawArgs.mode === 'autopsy' ||
      rawArgs.mode === 'quiz'
        ? rawArgs.mode
        : 'lab';
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : `Switching E-100 to ${mode.toUpperCase()} mode...`;
    emit?.({
      type: 'action',
      action: {
        kind: 'navigate_mode',
        narration,
        mode,
        ...(typeof rawArgs.chapterIndex === 'number'
          ? { chapterIndex: clamp(Math.round(rawArgs.chapterIndex), 0, guideCatalog.chapters.length - 1) }
          : {}),
        ...(typeof rawArgs.autopsyCaseId === 'string' ? { autopsyCaseId: rawArgs.autopsyCaseId } : {}),
        ...(typeof rawArgs.quizItemId === 'string' ? { quizItemId: rawArgs.quizItemId } : {}),
        ...(rawArgs.resetToBaseline ? { resetToBaseline: true } : {}),
      },
    });
    return { applied: true, mode };
  }

  if (name === 'runWhatIfSimulation') {
    const hypoInput = sanitizeHxInputPatch(state.workingInput, rawArgs);
    const solvedHypo = solveHeatExchanger(hypoInput);
    const solvedCurr = solveHeatExchanger(state.workingInput);
    return {
      hypothesisLabel: String(rawArgs.hypothesisLabel ?? 'What-if case'),
      solved: summarizeSolvedHx(solvedHypo),
      comparisonVsCurrent: compareHeatExchangerRuns(solvedCurr, solvedHypo),
    };
  }

  if (name === 'lookupHxKnowledge') {
    const query = typeof rawArgs.query === 'string' ? rawArgs.query : '';
    const rag = retrieveHxContext({
      query,
      selectedPartId: state.workingContext.selectedPartId,
      workbenchTab: state.workingContext.workbenchTab,
      maxChars: 1400,
      maxChunks: 4,
    });
    return {
      provenanceTotal: getHxProvenanceCatalog().entries.length,
      chunks: rag.chunks.map((c) => ({ id: c.id, title: c.title, body: c.body })),
    };
  }

  if (name === 'poseSocraticQuestion') {
    const correctOptionId =
      rawArgs.correctOption === 'a' || rawArgs.correctOption === 'b' || rawArgs.correctOption === 'c'
        ? rawArgs.correctOption
        : 'b';
    const card: HxGibbsSocraticCard = {
      prompt: String(rawArgs.prompt ?? 'Check E-100 concept:'),
      options: [
        { id: 'a', label: String(rawArgs.optionA ?? 'Option A') },
        { id: 'b', label: String(rawArgs.optionB ?? 'Option B') },
        { id: 'c', label: String(rawArgs.optionC ?? 'Option C') },
      ],
      correctOptionId,
      explanation: String(rawArgs.explanation ?? ''),
      ...(typeof rawArgs.focusPartId === 'string'
        ? { focusPartId: normalizeHxComponentId(rawArgs.focusPartId) }
        : {}),
      ...(typeof rawArgs.provenanceId === 'string' ? { provenanceId: rawArgs.provenanceId } : {}),
    };
    emit?.({ type: 'quiz_card', card });
    return { shown: true };
  }

  return { error: `Unknown tool "${name}"` };
}

function toGeminiConversation(messages: HxGibbsRequest['messages']): GeminiContent[] {
  return messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
}

export async function streamHxGibbsTurn(
  req: HxGibbsRequest,
  emit: (ev: HxGibbsStreamEvent) => void,
  signal?: AbortSignal,
  extras: GibbsExtras = {},
): Promise<void> {
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) {
    emit({ type: 'error', message: 'GOOGLE_API_KEY is not configured in the server environment.' });
    return;
  }

  const trimmed = trimHxConversationHistory(req.messages, 6);
  const userTurns = trimmed.filter((m) => m.role === 'user').map((m) => m.content);
  const latestQuery = userTurns[userTurns.length - 1] ?? '';
  const recentTurns = userTurns.slice(0, -1).slice(-2);

  const initialSolved = solveHeatExchanger(req.context.input);
  const systemPrompt = composeGibbsSystemPrompt(
    `${buildHxGibbsSystemPrompt(req.context, initialSolved, latestQuery, recentTurns)}\n\n${labGibbsRules(req.context.walkthroughStep, false)}`,
    extras.learner,
    req.context.probes,
    extras.talking,
  );
  const contents = toGeminiConversation(trimmed);

  const state: HxToolState = {
    workingInput: { ...req.context.input },
    workingContext: { ...req.context },
    touchedParts: [],
    touchedProvenance: [],
  };

  const paused = Boolean(req.context.walkthroughStep);
  const gate = { allowTry: canRunTryTool(trimmed, paused), paused };

  const turn = await runGibbsTurn({
    apiKey,
    models: selectGibbsModels(),
    systemPrompt,
    contents,
    functionDeclarations: HX_FUNCTION_DECLARATIONS,
    executeTool: (name, args) => refuseLabTool(name, args, gate) ?? executeHxToolCall(name, args, state, emit),
    statusForTool: labStatusLabel,
    onStatus: (text) => emit({ type: 'status', text }),
    groundingText: userTurns.join('\n'),
    getReceiptSources: (): ReceiptSource[] => {
      const s = solveHeatExchanger(state.workingInput);
      return [
        { label: 'E-100 hot outlet temp', value: s.tHotOutC, display: `${s.tHotOutC.toFixed(1)} °C` },
        { label: 'E-100 cold outlet temp', value: s.tColdOutC, display: `${s.tColdOutC.toFixed(1)} °C` },
        { label: 'E-100 heat duty (Q)', value: s.dutyMW, display: `${s.dutyMW.toFixed(2)} MW` },
        { label: 'E-100 overall U', value: s.uOverallWm2K, display: `${s.uOverallWm2K.toFixed(0)} W/(m²·K)` },
      ];
    },
    fallbackText: () => {
      const s = solveHeatExchanger(state.workingInput);
      return `I lost my thread there. Right now the hot side leaves the heat exchanger at ${s.tHotOutC.toFixed(1)} °C, and it moves ${s.dutyMW.toFixed(2)} MW. Ask me that again?`;
    },
    signal,
  });
  if ('error' in turn) {
    if (!signal?.aborted) emit({ type: 'error', message: turn.error });
    return;
  }
  const activeModel = turn.modelUsed;
  const fullReplyText = turn.text;
  emitTextProgressively(fullReplyText, (text) => emit({ type: 'delta', text }));
  emit(groundingEvent(turn));

  emit({
    type: 'citations',
    provenanceIds: [...new Set(state.touchedProvenance)].slice(0, 4),
    partIds: [...new Set(state.touchedParts)].slice(0, 4),
  });
  emit({ type: 'done', modelUsed: activeModel });
}
