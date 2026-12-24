import { z } from 'zod';
import autopsyCatalogJson from '@/data/distillation/autopsy-cases.json';
import componentsCatalogJson from '@/data/distillation/components.json';
import guideCatalogJson from '@/data/distillation/guide-chapters.json';
import quizCatalogJson from '@/data/distillation/quiz-items.json';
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
import { formatGibbsEnvironmentPrompt, GibbsPhysicsAudioSchema } from '@/lib/gibbs/environment';
import { DISTILLATION_OVERVIEW } from '@/data/distillation/overview';
import {
  labGibbsRules,
  type LabStageAction,
  labStageDeclarations,
  labStatusLabel,
  refuseLabTool,
  runLabStageTool,
  WalkthroughStepSchema,
} from '@/lib/gibbs/labStage';
import { composeGibbsSystemPrompt, GibbsProbesSchema } from '@/lib/gibbs/learner';
import { canRunTryTool } from '@/lib/gibbs/tryGate';
import { buildDistillationSpatialTargets } from '@/lib/three/spatialRegistry';
import type { ColorMode3D, ShellMode } from '@/lib/three/types';
import { compareDistillationRuns, SPEC_MAX_XB, SPEC_MIN_XD } from './compare';
import { getComponentRecord, getProvenanceCatalog, normalizeComponentId } from './knowledge';
import {
  buildCompactBoundaryIndex,
  buildCompactHardwareIndex,
  retrieveDistillationContext,
  selectRelevantStages,
  trimConversationHistory,
} from './rag';
import {
  type AutopsyCasesCatalog,
  BASELINE_INPUT,
  type ComponentsCatalog,
  DEFAULT_TRAY_DESIGN,
  type DistillationInput,
  DistillationInputSchema,
  type DistillationResult,
  type GuideChaptersCatalog,
  type QuizItemsCatalog,
} from './schema';
import { solveDistillation } from './solver';
import { COLOR_MODES_3D } from '@/lib/three/types';

const componentsCatalog = componentsCatalogJson as ComponentsCatalog;
const autopsyCatalog = autopsyCatalogJson as AutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as GuideChaptersCatalog;
const quizCatalog = quizCatalogJson as QuizItemsCatalog;

export const GIBBS_MODELS = selectGibbsModels();

export const GibbsChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(6000),
});

export const GibbsDirectorBeatContextSchema = z.object({
  scriptId: z.string(),
  chapterTitle: z.string(),
  beatIndex: z.number().int().min(0),
  totalBeats: z.number().int().min(1),
  beatTitle: z.string(),
});

export const GibbsUiContextSchema = z.object({
  mode: z.enum(['guide', 'lab', 'autopsy', 'quiz']),
  workbenchTab: z.enum(['operate', 'mccabe', 'hydraulics', 'provenance']),
  drawerOpen: z.boolean(),
  inspectorOpen: z.boolean(),
  input: DistillationInputSchema,
  baselineInput: DistillationInputSchema.nullable(),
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
  trayExtractEnabled: z.boolean(),
  activePresetId: z.string(),
  selectedPartId: z.string().nullable(),
  probes: GibbsProbesSchema.optional(),
  chapterIndex: z.number().int().min(0).max(10).default(0),
  activeAutopsyId: z.string().nullable().default(null),
  revealedClueCount: z.number().int().min(0).max(10).default(0),
  autopsySolved: z.boolean().default(false),
  activeQuizId: z.string().nullable().default(null),
  activeDirectorBeat: GibbsDirectorBeatContextSchema.nullable().optional(),
  walkthroughStep: WalkthroughStepSchema.optional(),
  cinemaMode: z.boolean().optional(),
  physicsAudio: GibbsPhysicsAudioSchema.optional(),
});

export const GibbsRequestSchema = z.object({
  messages: z.array(GibbsChatMessageSchema).min(1).max(20),
  context: GibbsUiContextSchema,
});

export type GibbsChatMessage = z.infer<typeof GibbsChatMessageSchema>;
export type GibbsUiContext = z.infer<typeof GibbsUiContextSchema>;
export type GibbsRequest = z.infer<typeof GibbsRequestSchema>;

export interface GibbsSliderDeltaSummary {
  field: keyof DistillationInput;
  label: string;
  from: string;
  to: string;
}

export interface GibbsDemoBeatAction {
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
  workbenchTab?: 'operate' | 'mccabe' | 'hydraulics' | 'provenance';
  inputPatch?: Partial<DistillationInput>;
}

export type GibbsClientAction =
  | LabStageAction
  | {
      kind: 'update_sliders';
      narration: string;
      prevInput: DistillationInput;
      nextInput: DistillationInput;
      pinBaselineFirst?: boolean;
      summaryDeltas: GibbsSliderDeltaSummary[];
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
      trayExtractEnabled?: boolean;
      workbenchTab?: 'operate' | 'mccabe' | 'hydraulics' | 'provenance';
      focusedProvenanceId?: string;
      drawerOpen?: boolean;
      inspectorOpen?: boolean;
      cinemaMode?: boolean;
      viewingBaseline?: boolean;
      physicsAudioEnabled?: boolean;
    }
  | {
      kind: 'navigate_mode';
      narration: string;
      mode: 'guide' | 'lab' | 'autopsy' | 'quiz';
      chapterIndex?: number;
      autopsyCaseId?: string;
      quizItemId?: string;
      resetToBaseline?: boolean;
      nextInput?: DistillationInput;
    }
  | {
      kind: 'run_demo';
      narration: string;
      demoTitle: string;
      beats: GibbsDemoBeatAction[];
    };

export interface GibbsSocraticCard {
  prompt: string;
  options: Array<{ id: 'a' | 'b' | 'c'; label: string }>;
  correctOptionId: 'a' | 'b' | 'c';
  explanation: string;
  focusPartId?: string;
  provenanceId?: string;
}

export type GibbsStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'action'; action: GibbsClientAction }
  | { type: 'quiz_card'; card: GibbsSocraticCard }
  | { type: 'delta'; text: string }
  | { type: 'citations'; provenanceIds: string[]; partIds: string[] }
  | GibbsGroundingEvent
  | { type: 'done'; modelUsed: string }
  | { type: 'error'; message: string };

const SLIDER_BOUNDS: Record<
  keyof Omit<DistillationInput, 'feedPressureBar'>,
  { min: number; max: number; integer?: boolean; label: string; fmt: (v: number) => string }
> = {
  refluxRatio: { min: 0.3, max: 7.5, label: 'Reflux Ratio', fmt: (v) => `${v.toFixed(2)} L/D` },
  distillateFrac: {
    min: 0.15,
    max: 0.85,
    label: 'Distillate Split D/F',
    fmt: (v) => `${v.toFixed(3)}`,
  },
  feedTempC: { min: 25, max: 155, label: 'Feed Temp', fmt: (v) => `${Math.round(v)} °C` },
  zFeed: {
    min: 0.15,
    max: 0.75,
    label: 'Feed Benzene',
    fmt: (v) => `${(v * 100).toFixed(0)}%`,
  },
  stages: { min: 6, max: 20, integer: true, label: 'Stages', fmt: (v) => `${Math.round(v)}` },
  feedStage: {
    min: 2,
    max: 19,
    integer: true,
    label: 'Feed Tray',
    fmt: (v) => `Tray ${Math.round(v)}`,
  },
  feedFlow: { min: 100, max: 1200, label: 'Feed Flow', fmt: (v) => `${Math.round(v)} kmol/h` },
  columnDiameterM: {
    min: 1.6,
    max: 4.5,
    label: 'Column Diameter',
    fmt: (v) => `${v.toFixed(2)} m`,
  },
  traySpacingM: {
    min: 0.25,
    max: 0.75,
    label: 'Tray Spacing',
    fmt: (v) => `${v.toFixed(2)} m`,
  },
  weirHeightM: {
    min: 0.025,
    max: 0.1,
    label: 'Weir Height',
    fmt: (v) => `${Math.round(v * 1000)} mm`,
  },
  holeAreaFrac: {
    min: 0.05,
    max: 0.14,
    label: 'Hole Area Ah/Aa',
    fmt: (v) => `${(v * 100).toFixed(1)}%`,
  },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function summarizeSolvedState(
  solved: DistillationResult,
  query = '',
  selectedPartId: string | null = null,
  explicitStages?: number[],
) {
  return {
    feasible: solved.feasible,
    pinched: solved.pinched,
    inputs: {
      F: solved.inputs.feedFlow,
      zF: Number(solved.inputs.zFeed.toFixed(3)),
      TF_C: solved.inputs.feedTempC,
      P_bar: solved.inputs.feedPressureBar,
      DF: Number(solved.inputs.distillateFrac.toFixed(3)),
      refluxRatio: solved.inputs.refluxRatio,
      N: solved.inputs.stages,
      Nf: solved.inputs.feedStage,
      Dc_m: solved.inputs.columnDiameterM ?? DEFAULT_TRAY_DESIGN.columnDiameterM,
      Ts_m: solved.inputs.traySpacingM ?? DEFAULT_TRAY_DESIGN.traySpacingM,
      hw_m: solved.inputs.weirHeightM ?? DEFAULT_TRAY_DESIGN.weirHeightM,
      Ah_Aa: solved.inputs.holeAreaFrac ?? DEFAULT_TRAY_DESIGN.holeAreaFrac,
    },
    streams: {
      D: Number(solved.D.toFixed(1)),
      B: Number(solved.B.toFixed(1)),
      L: Number(solved.L.toFixed(1)),
      V: Number(solved.V.toFixed(1)),
      Lbar: Number(solved.Lbar.toFixed(1)),
      Vbar: Number(solved.Vbar.toFixed(1)),
    },
    compositions: {
      xD_pct: Number((solved.xD * 100).toFixed(2)),
      xB_pct: Number((solved.xB * 100).toFixed(2)),
      xDmax_pct: Number((solved.xDMaxMassBalance * 100).toFixed(2)),
      rec_pct: Number((solved.benzeneRecovery * 100).toFixed(1)),
      spec: `xD>=${(SPEC_MIN_XD * 100).toFixed(0)}%,xB<=${(SPEC_MAX_XB * 100).toFixed(0)}%`,
      specMet: solved.feasible && solved.xD >= SPEC_MIN_XD && solved.xB <= SPEC_MAX_XB,
    },
    thermodynamics: {
      alpha: Number(solved.alpha.toFixed(3)),
      feedThermalQuality_q: Number(solved.q.toFixed(3)),
      Rmin: Number(solved.Rmin.toFixed(3)),
      Nmin: Number(solved.Nmin.toFixed(2)),
      optFeed: solved.optimalFeedStage,
      TtopC: Number(solved.TtopC.toFixed(1)),
      TbotC: Number(solved.TbotC.toFixed(1)),
      Qc_MW: Number(solved.QcMW.toFixed(3)),
      Qr_MW: Number(solved.QrMW.toFixed(3)),
      util_kUSD: Number(solved.utilities.annualUtilityK.toFixed(1)),
    },
    hydraulics: {
      regime: solved.hydraulics.regime,
      gov: solved.hydraulics.governingSection,
      flood_pct: Number((solved.hydraulics.maxJetFloodFrac * 100).toFixed(1)),
      dcBackup_pct: Number((solved.hydraulics.maxDowncomerBackupFrac * 100).toFixed(1)),
      weepRatio: Number(solved.hydraulics.maxWeepRatio.toFixed(2)),
      dp_bar: Number(solved.hydraulics.columnDeltaPBar.toFixed(4)),
      Ea_pct: Number((solved.hydraulics.effectiveEfficiency * 100).toFixed(1)),
      rect: {
        fld: Number((solved.hydraulics.rectifying.jetFloodFrac * 100).toFixed(1)),
        dc: Number((solved.hydraulics.rectifying.downcomerBackupFrac * 100).toFixed(1)),
        weep: Number(solved.hydraulics.rectifying.weepRatio.toFixed(2)),
        uh_ms: Number(solved.hydraulics.rectifying.holeVelocityMs.toFixed(2)),
        uhMin_ms: Number(solved.hydraulics.rectifying.minHoleVelocityMs.toFixed(2)),
        Ea: Number((solved.hydraulics.rectifying.stageEfficiency * 100).toFixed(1)),
      },
      strip: {
        fld: Number((solved.hydraulics.stripping.jetFloodFrac * 100).toFixed(1)),
        dc: Number((solved.hydraulics.stripping.downcomerBackupFrac * 100).toFixed(1)),
        weep: Number(solved.hydraulics.stripping.weepRatio.toFixed(2)),
        uh_ms: Number(solved.hydraulics.stripping.holeVelocityMs.toFixed(2)),
        uhMin_ms: Number(solved.hydraulics.stripping.minHoleVelocityMs.toFixed(2)),
        Ea: Number((solved.hydraulics.stripping.stageEfficiency * 100).toFixed(1)),
      },
    },
    warnings: solved.diagnostics.warnings.map((w) => w.code),
    relevantStages: selectRelevantStages(solved, query, selectedPartId, explicitStages).map((s) => ({
      s: s.stageIndex,
      id: s.componentId,
      sec: s.section,
      x: Number((s.x * 100).toFixed(2)),
      y: Number((s.y * 100).toFixed(2)),
      tC: Number(s.tempC.toFixed(1)),
      pBar: Number(s.pressureBar.toFixed(3)),
    })),
  };
}

export function buildGibbsSystemPrompt(
  ctx: GibbsUiContext,
  solved: DistillationResult,
  userQuery = '',
  recentUserTurns: string[] = [],
): string {
  const provenance = getProvenanceCatalog();
  const activePart = ctx.selectedPartId ? getComponentRecord(ctx.selectedPartId, solved) : null;
  const baselineComparison = ctx.baselineInput
    ? compareDistillationRuns(ctx.baselineInput, ctx.input)
    : null;

  const activeChapter = guideCatalog.chapters[ctx.chapterIndex] ?? guideCatalog.chapters[0];
  const activeAutopsy = ctx.activeAutopsyId
    ? autopsyCatalog.cases.find((c) => c.id === ctx.activeAutopsyId) ?? null
    : null;
  const activeQuiz = ctx.activeQuizId
    ? quizCatalog.items.find((q) => q.id === ctx.activeQuizId) ?? null
    : null;

  const ragResult = retrieveDistillationContext({
    query: userQuery,
    recentUserTurns,
    selectedPartId: ctx.selectedPartId,
    workbenchTab: ctx.workbenchTab,
    activeWarnings: solved.diagnostics.warnings.map((w) => w.code),
    activeChapterId: ctx.mode === 'guide' ? activeChapter?.id : null,
    maxChars: 1800,
    maxChunks: 5,
  });

  const sections: string[] = [
    // Tier 1: Compact Grounding & Hardware/Boundary Cheat-Sheet
    `You are **Gibbs**, ProcessX's LIVE VOICE-FIRST chemical engineering copilot for T-101 Benzene–Toluene sieve-tray distillation (\`${provenance.modelVersion}\`: Peng–Robinson VLE + CMO + Fair flooding / Francis ΔP / Eduljee weeping / Colburn E_a).

## NON-NEGOTIABLE RULES
1. NEVER calculate or invent engineering numbers. Read every number strictly from Live Solver JSON or tool responses (\`updateOperatingSliders\`, \`runWhatIfSimulation\`, \`runChoreographedDemo\`, \`navigateLabMode\`, \`lookupStageOrKnowledge\`).
2. When asked to change parameters, inspect equipment ("show me the inlet valve"), walk through multiple steps ("flood the column and explain"), or switch views, call the matching tool with a crisp 1-sentence \`narration\`.
3. Reply in **2–4 plain spoken sentences** using plain Unicode (\`x_D\`, \`x_B\`, \`Q_c\`, \`Q_r\`, \`103.0 °C\`, \`95.5%\`). Never emit LaTeX \`$\` delimiters or TeX macros. State slider moves (\`from -> to\`) and exact solver outcomes.
4. Model boundaries: Hydraulics (flooding, weeping, tray ΔP) ARE rigorously modeled. Explicitly reject out-of-scope phenomena naming the required model: ${buildCompactBoundaryIndex()}.
5. \`no_cfd\`: rising sieve bubbles, glossy downcomer waterfalls, q-split sparger flow, flood froth, weep rain, and external FLOW pipe streamlines are solver-driven illustrations, not Navier–Stokes CFD.

## HARDWARE IDS & UI BOUNDS
- P&ID IDs: ${buildCompactHardwareIndex(solved.inputs.stages)}. (Use \`focusSubComponent\` for targeted hardware inspection + callout/ghost/isolate; \`runChoreographedDemo\` for 2–4 beat live demos; \`lookupStageOrKnowledge\` if you need extra stage rows or provenance details.)
- Modes: guide (6 chapters), lab, autopsy (6 cases), quiz (8 checks) | Tabs: operate, mccabe, hydraulics, provenance | Bounds: R 0.3–7.5, D/F 0.15–0.85, T_F 25–155°C, zF 15–75%, N 6–20, Nf 2..N-1, F 100–1200, Dc 1.6–4.5m, Ts 0.25–0.75m, hw 25–100mm, Ah/Aa 5–14%.`,

    // Tier 2: Compact Live Telemetry
    `## LIVE COLUMN SNAPSHOT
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
  physicsAudio: ctx.physicsAudio,
})}
- Selected: ${ctx.selectedPartId ?? 'none'}${activePart ? ` (${activePart.tag} — ${activePart.title}: ${JSON.stringify(activePart.liveValues)})` : ''}
- Solver: ${JSON.stringify(summarizeSolvedState(solved, userQuery, ctx.selectedPartId))}`,
  ];

  if (baselineComparison) {
    sections.push(
      `## BASELINE DELTAS\nInputs changed: ${JSON.stringify(baselineComparison.changedInputs)} | ΔxD=${(baselineComparison.deltaXD * 100).toFixed(2)}%, ΔxB=${(baselineComparison.deltaXB * 100).toFixed(2)}%, ΔQc=${baselineComparison.deltaQcMW.toFixed(3)}MW, ΔQr=${baselineComparison.deltaQrMW.toFixed(3)}MW, Δq=${baselineComparison.deltaQ.toFixed(3)}, ΔUtil=$${baselineComparison.deltaAnnualUtilityK.toFixed(1)}k/yr, onSpec=${baselineComparison.specStatus.bothMet}`,
    );
  }

  if (ctx.activeDirectorBeat) {
    sections.push(
      `## ACTIVE GUIDED TOUR BEAT (BARGE-IN CONTEXT)\nTour "${ctx.activeDirectorBeat.chapterTitle}" Beat ${ctx.activeDirectorBeat.beatIndex + 1}/${ctx.activeDirectorBeat.totalBeats}: "${ctx.activeDirectorBeat.beatTitle}". Answer the student's question cleanly using the live state before they resume.`,
    );
  } else if (ctx.mode === 'guide' && activeChapter) {
    sections.push(
      `## ACTIVE GUIDE CH. ${activeChapter.index}/${guideCatalog.chapters.length}\n"${activeChapter.title}" — ${activeChapter.subtitle} (Eq: ${activeChapter.equation}). Use the matching tool if the student asks to test or change anything.`,
    );
  }

  if (ctx.mode === 'autopsy' && activeAutopsy) {
    const visibleClues = activeAutopsy.clues.slice(0, Math.max(0, ctx.revealedClueCount));
    if (ctx.autopsySolved) {
      sections.push(
        `## AUTOPSY SOLVED (Case ${activeAutopsy.number}: ${activeAutopsy.title})\nPost-mortem: ${activeAutopsy.postMortem}`,
      );
    } else {
      sections.push(
        `## AUTOPSY IN PROGRESS (Case ${activeAutopsy.number}: ${activeAutopsy.title})\nBrief: ${activeAutopsy.plantBrief}\nTarget: ${activeAutopsy.recoveryTarget.note}\nClues (${visibleClues.length}/${activeAutopsy.clues.length}): ${JSON.stringify(visibleClues)}\nANTI-SPOILER RULE: Do NOT reveal the hidden root cause or apply the fix via updateOperatingSliders unless explicitly asked to reveal/give up. Coach via observable telemetry clues and runWhatIfSimulation.`,
      );
    }
  }

  if (ctx.mode === 'quiz' && activeQuiz) {
    sections.push(
      `## QUIZ (${activeQuiz.title}): ${activeQuiz.prompt} Hint: ${activeQuiz.hintPrompt}. Guide physically without stating the answer directly unless asked.`,
    );
  }

  // Tier 3: Retrieved RAG Knowledge (strict <= 1800 chars)
  if (ragResult.formatted) {
    sections.push(`## RETRIEVED ENGINEERING CONTEXT (RAG)\n${ragResult.formatted}`);
  }

  return sections.join('\n\n');
}

const GIBBS_FUNCTION_DECLARATIONS = [
  {
    name: 'updateOperatingSliders',
    description:
      'Update one or more distillation column operating sliders live in the UI and recalculate steady-state PR-EOS + McCabe-Thiele + sieve-tray hydraulics.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: {
          type: 'STRING',
          description: '1-sentence spoken status as sliders move.',
        },
        refluxRatio: { type: 'NUMBER', description: 'Reflux ratio R = L/D (0.3 to 7.5)' },
        distillateFrac: { type: 'NUMBER', description: 'Distillate split D/F (0.15 to 0.85)' },
        feedTempC: { type: 'NUMBER', description: 'Feed preheat temp °C (25 to 155)' },
        zFeed: { type: 'NUMBER', description: 'Feed benzene mole frac (0.15 to 0.75)' },
        stages: { type: 'INTEGER', description: 'Stages N incl. reboiler (6 to 20)' },
        feedStage: { type: 'INTEGER', description: 'Feed tray (2 to N-1)' },
        feedFlow: { type: 'NUMBER', description: 'Feed flow F kmol/h (100 to 1200)' },
        columnDiameterM: { type: 'NUMBER', description: 'Column diameter Dc m (1.6 to 4.5)' },
        traySpacingM: { type: 'NUMBER', description: 'Tray spacing Ts m (0.25 to 0.75)' },
        weirHeightM: { type: 'NUMBER', description: 'Weir height hw m (0.025 to 0.100)' },
        holeAreaFrac: { type: 'NUMBER', description: 'Hole area fraction Ah/Aa (0.05 to 0.14)' },
        pinCurrentAsBaselineFirst: { type: 'BOOLEAN' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'focusSubComponent',
    description:
      'Resolve any P&ID tag, hardware name, or natural-language alias ("inlet valve", "FV-101", "steam valve", "PI-102", "tray 7"), zoom the 3D camera tightly onto that part, attach a 3D leader callout, and optionally ghost or isolate surrounding steel.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        targetQuery: { type: 'STRING', description: 'Part ID, P&ID tag, or natural name.' },
        viewMode: { type: 'STRING', description: 'callout (default), ghost, or isolate' },
        shellMode: { type: 'STRING', description: 'Optional: assembled, cutaway, or glass' },
        workbenchTab: { type: 'STRING', description: 'Optional: operate, mccabe, hydraulics, or provenance' },
      },
      required: ['narration', 'targetQuery'],
    },
  },
  {
    name: 'runChoreographedDemo',
    description:
      'Execute a sequential 2 to 4 beat narrated 3D lab walkthrough or fault demonstration ("walk feed pump to overhead", "flood the column and explain what breaks") with automatic camera framing, visuals, slider animations, and verified per-beat solver numbers.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING', description: 'Brief 1-sentence intro.' },
        demoTitle: { type: 'STRING', description: 'Short title for the live demo bar.' },
        beats: {
          type: 'ARRAY',
          description: '2 to 4 sequential beats.',
          items: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              narration: { type: 'STRING', description: 'Short caption text for this beat.' },
              targetPartId: { type: 'STRING' },
              cameraPreset: { type: 'STRING' },
              viewMode: { type: 'STRING', description: 'callout, ghost, isolate, or overview' },
              shellMode: { type: 'STRING' },
              colorMode: { type: 'STRING' },
              flowPath: { type: 'BOOLEAN' },
              heatPath: { type: 'BOOLEAN' },
              explode: { type: 'NUMBER' },
              workbenchTab: { type: 'STRING' },
              inputPatch: {
                type: 'OBJECT',
                properties: {
                  refluxRatio: { type: 'NUMBER' },
                  distillateFrac: { type: 'NUMBER' },
                  feedTempC: { type: 'NUMBER' },
                  zFeed: { type: 'NUMBER' },
                  stages: { type: 'INTEGER' },
                  feedStage: { type: 'INTEGER' },
                  feedFlow: { type: 'NUMBER' },
                  columnDiameterM: { type: 'NUMBER' },
                  traySpacingM: { type: 'NUMBER' },
                  weirHeightM: { type: 'NUMBER' },
                  holeAreaFrac: { type: 'NUMBER' },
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
      'Control 3D shell mode, colormaps, X-Ray FLOW pipes, HEAT markers, isolate, ghost, pidTags, CAD teardown explode, camera preset, or workbench tab.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        selectPartId: { type: 'STRING' },
        cameraPreset: { type: 'STRING', description: 'overview, trays, feed, condenser, reboiler' },
        shellMode: { type: 'STRING', description: 'assembled, cutaway, or glass' },
        colorMode: { type: 'STRING', description: 'realistic, composition, or temperature' },
        flowPath: { type: 'BOOLEAN' },
        heatPath: { type: 'BOOLEAN' },
        isolate: { type: 'BOOLEAN' },
        ghost: { type: 'BOOLEAN' },
        pidTags: { type: 'BOOLEAN' },
        explode: { type: 'NUMBER' },
        trayExtractEnabled: { type: 'BOOLEAN' },
        workbenchTab: { type: 'STRING', description: 'operate, mccabe, hydraulics, or provenance' },
        focusedProvenanceId: { type: 'STRING' },
        drawerOpen: { type: 'BOOLEAN', description: 'Open or close the Workbench drawer' },
        inspectorOpen: { type: 'BOOLEAN', description: 'Open or close the part Inspector' },
        cinemaMode: { type: 'BOOLEAN', description: 'Toggle Full Stage (cinema) view' },
        viewingBaseline: { type: 'BOOLEAN', description: 'Toggle viewing pinned baseline' },
        physicsAudioEnabled: { type: 'BOOLEAN', description: 'Turn live column physics audio (vapor hiss, tray flooding chug, weeping) on or off' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'navigateLabMode',
    description: 'Switch between guide, lab, autopsy, and quiz modes or load chapters/cases.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        mode: { type: 'STRING', description: MODE_IDS_FOR_GIBBS },
        guideChapterNumber: { type: 'INTEGER', description: '1-6 when switching to guide mode' },
        autopsyCaseId: {
          type: 'STRING',
          description:
            'case_01_reflux_collapse .. case_06_tray_weeping',
        },
        quizItemId: { type: 'STRING' },
        resetToDesignPoint: { type: 'BOOLEAN' },
      },
      required: ['narration', 'mode'],
    },
  },
  {
    name: 'runWhatIfSimulation',
    description:
      'Run a hypothetical operating point on the server solver WITHOUT changing live UI sliders.',
    parameters: {
      type: 'OBJECT',
      properties: {
        hypothesisLabel: { type: 'STRING' },
        refluxRatio: { type: 'NUMBER' },
        distillateFrac: { type: 'NUMBER' },
        feedTempC: { type: 'NUMBER' },
        zFeed: { type: 'NUMBER' },
        stages: { type: 'INTEGER' },
        feedStage: { type: 'INTEGER' },
        feedFlow: { type: 'NUMBER' },
        columnDiameterM: { type: 'NUMBER' },
        traySpacingM: { type: 'NUMBER' },
        weirHeightM: { type: 'NUMBER' },
        holeAreaFrac: { type: 'NUMBER' },
      },
      required: ['hypothesisLabel'],
    },
  },
  {
    name: 'lookupStageOrKnowledge',
    description:
      'Fetch additional stage compositions/temperatures/pressures or engineering provenance details from the RAG store when not already in the compact snapshot.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Engineering topic, equation, or P&ID part query.' },
        stageNumbers: {
          type: 'ARRAY',
          items: { type: 'INTEGER' },
          description: 'Specific stage numbers 1..N to inspect.',
        },
      },
    },
  },
  {
    name: 'poseSocraticQuestion',
    description: 'Render an interactive 3-option multiple-choice conceptual question card in the chat.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' },
        optionA: { type: 'STRING' },
        optionB: { type: 'STRING' },
        optionC: { type: 'STRING' },
        correctOption: { type: 'STRING', description: 'a, b, or c' },
        explanation: { type: 'STRING' },
        focusPartId: { type: 'STRING' },
        provenanceId: { type: 'STRING' },
      },
      required: ['prompt', 'optionA', 'optionB', 'optionC', 'correctOption', 'explanation'],
    },
  },
];

function sanitizeInputPatch(
  base: DistillationInput,
  args: Record<string, unknown>,
): DistillationInput {
  const next: DistillationInput = { ...base };

  if (typeof args.stages === 'number' && Number.isFinite(args.stages)) {
    next.stages = clamp(Math.round(args.stages), SLIDER_BOUNDS.stages.min, SLIDER_BOUNDS.stages.max);
  }
  if (typeof args.feedStage === 'number' && Number.isFinite(args.feedStage)) {
    next.feedStage = clamp(Math.round(args.feedStage), 2, Math.max(2, next.stages - 1));
  } else {
    next.feedStage = clamp(next.feedStage, 2, Math.max(2, next.stages - 1));
  }

  if (typeof args.refluxRatio === 'number' && Number.isFinite(args.refluxRatio)) {
    next.refluxRatio = clamp(args.refluxRatio, SLIDER_BOUNDS.refluxRatio.min, SLIDER_BOUNDS.refluxRatio.max);
  }
  if (typeof args.distillateFrac === 'number' && Number.isFinite(args.distillateFrac)) {
    const df = args.distillateFrac > 1 && args.distillateFrac <= 100 ? args.distillateFrac / 100 : args.distillateFrac;
    next.distillateFrac = clamp(df, SLIDER_BOUNDS.distillateFrac.min, SLIDER_BOUNDS.distillateFrac.max);
  }
  if (typeof args.feedTempC === 'number' && Number.isFinite(args.feedTempC)) {
    next.feedTempC = clamp(args.feedTempC, SLIDER_BOUNDS.feedTempC.min, SLIDER_BOUNDS.feedTempC.max);
  }
  if (typeof args.zFeed === 'number' && Number.isFinite(args.zFeed)) {
    const zf = args.zFeed > 1 && args.zFeed <= 100 ? args.zFeed / 100 : args.zFeed;
    next.zFeed = clamp(zf, SLIDER_BOUNDS.zFeed.min, SLIDER_BOUNDS.zFeed.max);
  }
  if (typeof args.feedFlow === 'number' && Number.isFinite(args.feedFlow)) {
    next.feedFlow = clamp(args.feedFlow, SLIDER_BOUNDS.feedFlow.min, SLIDER_BOUNDS.feedFlow.max);
  }
  if (typeof args.columnDiameterM === 'number' && Number.isFinite(args.columnDiameterM)) {
    next.columnDiameterM = clamp(args.columnDiameterM, SLIDER_BOUNDS.columnDiameterM.min, SLIDER_BOUNDS.columnDiameterM.max);
  }
  if (typeof args.traySpacingM === 'number' && Number.isFinite(args.traySpacingM)) {
    next.traySpacingM = clamp(args.traySpacingM, SLIDER_BOUNDS.traySpacingM.min, SLIDER_BOUNDS.traySpacingM.max);
  }
  if (typeof args.weirHeightM === 'number' && Number.isFinite(args.weirHeightM)) {
    next.weirHeightM = clamp(args.weirHeightM, SLIDER_BOUNDS.weirHeightM.min, SLIDER_BOUNDS.weirHeightM.max);
  }
  if (typeof args.holeAreaFrac === 'number' && Number.isFinite(args.holeAreaFrac)) {
    next.holeAreaFrac = clamp(args.holeAreaFrac, SLIDER_BOUNDS.holeAreaFrac.min, SLIDER_BOUNDS.holeAreaFrac.max);
  }

  return DistillationInputSchema.parse(next);
}

export interface ToolExecutionState {
  workingInput: DistillationInput;
  workingContext: GibbsUiContext;
  touchedParts: string[];
  touchedProvenance: string[];
}

export function executeGibbsToolCall(
  name: string,
  rawArgs: Record<string, unknown>,
  state: ToolExecutionState,
  emit?: (ev: GibbsStreamEvent) => void,
): Record<string, unknown> {
  if (name === 'updateOperatingSliders') {
    const prevInput = { ...state.workingInput };
    const nextInput = sanitizeInputPatch(prevInput, rawArgs);
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Updating column operating conditions live...';

    const summaryDeltas: GibbsSliderDeltaSummary[] = [];
    (Object.keys(SLIDER_BOUNDS) as Array<keyof typeof SLIDER_BOUNDS>).forEach((field) => {
      const defVal =
        field in DEFAULT_TRAY_DESIGN
          ? DEFAULT_TRAY_DESIGN[field as keyof typeof DEFAULT_TRAY_DESIGN]
          : 0;
      const fromVal = prevInput[field] ?? defVal;
      const toVal = nextInput[field] ?? defVal;
      if (Math.abs(toVal - fromVal) > 1e-9) {
        const meta = SLIDER_BOUNDS[field];
        summaryDeltas.push({
          field,
          label: meta.label,
          from: meta.fmt(fromVal),
          to: meta.fmt(toVal),
        });
      }
    });

    state.workingInput = nextInput;
    state.workingContext = { ...state.workingContext, input: nextInput };

    const cmp = compareDistillationRuns(prevInput, nextInput);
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
      narration,
      summaryDeltas,
      previousSummary: {
        xD_pct: Number((cmp.baseline.xD * 100).toFixed(2)),
        xB_pct: Number((cmp.baseline.xB * 100).toFixed(2)),
        Qc_MW: Number(cmp.baseline.QcMW.toFixed(3)),
        Qr_MW: Number(cmp.baseline.QrMW.toFixed(3)),
      },
      newSolvedState: summarizeSolvedState(cmp.current, '', state.workingContext.selectedPartId),
      deltasVsPrevious: {
        deltaXD_pctPoints: Number((cmp.deltaXD * 100).toFixed(2)),
        deltaXB_pctPoints: Number((cmp.deltaXB * 100).toFixed(2)),
        deltaQc_MW: Number(cmp.deltaQcMW.toFixed(3)),
        deltaQr_MW: Number(cmp.deltaQrMW.toFixed(3)),
        deltaAnnualUtility_kUSD: Number(cmp.deltaAnnualUtilityK.toFixed(1)),
      },
    };
  }

  if (name === 'focusSubComponent') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Focusing camera on requested equipment...';
    const rawQuery = typeof rawArgs.targetQuery === 'string' ? rawArgs.targetQuery.trim() : '';
    const selectPartId = rawQuery ? normalizeComponentId(rawQuery) : null;
    if (selectPartId) state.touchedParts.push(selectPartId);

    const viewMode =
      rawArgs.viewMode === 'ghost' || rawArgs.viewMode === 'isolate' ? rawArgs.viewMode : 'callout';
    const shellMode =
      rawArgs.shellMode === 'assembled' || rawArgs.shellMode === 'cutaway' || rawArgs.shellMode === 'glass'
        ? rawArgs.shellMode
        : undefined;
    const workbenchTab =
      rawArgs.workbenchTab === 'operate' ||
      rawArgs.workbenchTab === 'mccabe' ||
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

    const solved = solveDistillation(state.workingInput);
    const partRecord = selectPartId ? getComponentRecord(selectPartId, solved) : null;
    return {
      applied: Boolean(partRecord),
      narration,
      viewMode,
      inspectedPart: partRecord
        ? {
            id: partRecord.id,
            tag: partRecord.tag,
            title: partRecord.title,
            equation: partRecord.equation,
            liveValues: partRecord.liveValues,
            provenanceIds: partRecord.provenance.map((p) => p.id),
          }
        : null,
    };
  }

  if (name === 'runChoreographedDemo') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Starting choreographed column walkthrough...';
    const demoTitle =
      typeof rawArgs.demoTitle === 'string' && rawArgs.demoTitle.trim()
        ? rawArgs.demoTitle.trim()
        : 'Gibbs Live Demo';
    const rawBeats = Array.isArray(rawArgs.beats) ? rawArgs.beats.slice(0, 4) : [];

    let runningInput = { ...state.workingInput };
    const sanitizedBeats: GibbsDemoBeatAction[] = [];
    const beatTelemetry: Array<Record<string, unknown>> = [];

    for (const item of rawBeats) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const title = typeof b.title === 'string' && b.title.trim() ? b.title.trim() : 'Step';
      const beatNarration =
        typeof b.narration === 'string' && b.narration.trim()
          ? b.narration.trim()
          : title;

      let targetPartId: string | null | undefined;
      if (typeof b.targetPartId === 'string') {
        const trimmed = b.targetPartId.trim();
        targetPartId =
          !trimmed || trimmed.toLowerCase() === 'none' ? null : normalizeComponentId(trimmed);
        if (targetPartId) state.touchedParts.push(targetPartId);
      }

      const cameraPreset =
        typeof b.cameraPreset === 'string' &&
        ['overview', 'trays', 'feed', 'condenser', 'reboiler'].includes(b.cameraPreset)
          ? b.cameraPreset
          : undefined;
      const viewMode =
        b.viewMode === 'callout' ||
        b.viewMode === 'ghost' ||
        b.viewMode === 'isolate' ||
        b.viewMode === 'overview'
          ? b.viewMode
          : undefined;
      const shellMode =
        b.shellMode === 'assembled' || b.shellMode === 'cutaway' || b.shellMode === 'glass'
          ? b.shellMode
          : undefined;
      const colorMode =
        b.colorMode === 'realistic' || b.colorMode === 'composition' || b.colorMode === 'temperature'
          ? b.colorMode
          : undefined;
      const workbenchTab =
        b.workbenchTab === 'operate' ||
        b.workbenchTab === 'mccabe' ||
        b.workbenchTab === 'hydraulics' ||
        b.workbenchTab === 'provenance'
          ? b.workbenchTab
          : undefined;
      const explode =
        typeof b.explode === 'number' && Number.isFinite(b.explode)
          ? clamp(b.explode, 0, 1)
          : undefined;

      let sanitizedPatch: Partial<DistillationInput> | undefined;
      if (b.inputPatch && typeof b.inputPatch === 'object') {
        const nextFull = sanitizeInputPatch(runningInput, b.inputPatch as Record<string, unknown>);
        const diff: Partial<DistillationInput> = {};
        (Object.keys(SLIDER_BOUNDS) as Array<keyof typeof SLIDER_BOUNDS>).forEach((k) => {
          if (nextFull[k] !== runningInput[k]) {
            diff[k] = nextFull[k];
          }
        });
        if (Object.keys(diff).length > 0) {
          sanitizedPatch = diff;
        }
        runningInput = nextFull;
      }

      const solvedBeat = solveDistillation(runningInput);
      sanitizedBeats.push({
        title,
        narration: beatNarration,
        ...(targetPartId !== undefined ? { targetPartId } : {}),
        ...(cameraPreset ? { cameraPreset } : {}),
        ...(viewMode ? { viewMode } : {}),
        ...(shellMode ? { shellMode } : {}),
        ...(colorMode ? { colorMode } : {}),
        ...(typeof b.flowPath === 'boolean' ? { flowPath: b.flowPath } : {}),
        ...(typeof b.heatPath === 'boolean' ? { heatPath: b.heatPath } : {}),
        ...(explode !== undefined ? { explode } : {}),
        ...(workbenchTab ? { workbenchTab } : {}),
        ...(sanitizedPatch ? { inputPatch: sanitizedPatch } : {}),
      });

      beatTelemetry.push({
        beat: sanitizedBeats.length,
        title,
        targetPartId: targetPartId ?? null,
        xD_pct: Number((solvedBeat.xD * 100).toFixed(2)),
        xB_pct: Number((solvedBeat.xB * 100).toFixed(2)),
        q: Number(solvedBeat.q.toFixed(2)),
        Qr_MW: Number(solvedBeat.QrMW.toFixed(2)),
        flood_pct: Number((solvedBeat.hydraulics.maxJetFloodFrac * 100).toFixed(1)),
        weepRatio: Number(solvedBeat.hydraulics.maxWeepRatio.toFixed(2)),
        Ea_pct: Number((solvedBeat.hydraulics.effectiveEfficiency * 100).toFixed(0)),
        regime: solvedBeat.hydraulics.regime,
      });
    }

    state.workingInput = runningInput;
    state.workingContext = { ...state.workingContext, input: runningInput };

    if (sanitizedBeats.length > 0) {
      emit?.({
        type: 'action',
        action: {
          kind: 'run_demo',
          narration,
          demoTitle,
          beats: sanitizedBeats,
        },
      });
    }

    return {
      applied: sanitizedBeats.length > 0,
      demoTitle,
      beatCount: sanitizedBeats.length,
      beatTelemetry,
    };
  }

  if (name === 'controlViewportAndEquipment') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Adjusting 3D column inspection view...';

    let selectPartId: string | null | undefined;
    if (typeof rawArgs.selectPartId === 'string') {
      const trimmed = rawArgs.selectPartId.trim();
      selectPartId = trimmed.toLowerCase() === 'none' || !trimmed ? null : normalizeComponentId(trimmed);
      if (selectPartId) state.touchedParts.push(selectPartId);
    }

    const shellMode =
      rawArgs.shellMode === 'assembled' || rawArgs.shellMode === 'cutaway' || rawArgs.shellMode === 'glass'
        ? rawArgs.shellMode
        : undefined;
    const colorMode =
      rawArgs.colorMode === 'realistic' ||
      rawArgs.colorMode === 'composition' ||
      rawArgs.colorMode === 'temperature'
        ? rawArgs.colorMode
        : undefined;
    const cameraPreset =
      typeof rawArgs.cameraPreset === 'string' &&
      ['overview', 'trays', 'feed', 'condenser', 'reboiler'].includes(rawArgs.cameraPreset)
        ? rawArgs.cameraPreset
        : undefined;
    const workbenchTab =
      rawArgs.workbenchTab === 'operate' ||
      rawArgs.workbenchTab === 'mccabe' ||
      rawArgs.workbenchTab === 'hydraulics' ||
      rawArgs.workbenchTab === 'provenance'
        ? rawArgs.workbenchTab
        : undefined;
    const focusedProvenanceId =
      typeof rawArgs.focusedProvenanceId === 'string' ? rawArgs.focusedProvenanceId : undefined;
    if (focusedProvenanceId) state.touchedProvenance.push(focusedProvenanceId);

    const explode =
      typeof rawArgs.explode === 'number' && Number.isFinite(rawArgs.explode)
        ? clamp(rawArgs.explode, 0, 1)
        : undefined;

    emit?.({
      type: 'action',
      action: {
        kind: 'viewport',
        narration,
        ...(selectPartId !== undefined ? { selectPartId } : {}),
        ...(cameraPreset ? { cameraPreset } : {}),
        ...(shellMode ? { shellMode } : {}),
        ...(colorMode ? { colorMode } : {}),
        ...(typeof rawArgs.flowPath === 'boolean' ? { flowPath: rawArgs.flowPath } : {}),
        ...(typeof rawArgs.heatPath === 'boolean' ? { heatPath: rawArgs.heatPath } : {}),
        ...(typeof rawArgs.isolate === 'boolean' ? { isolate: rawArgs.isolate } : {}),
        ...(typeof rawArgs.ghost === 'boolean' ? { ghost: rawArgs.ghost } : {}),
        ...(typeof rawArgs.pidTags === 'boolean' ? { pidTags: rawArgs.pidTags } : {}),
        ...(explode !== undefined ? { explode } : {}),
        ...(typeof rawArgs.trayExtractEnabled === 'boolean'
          ? { trayExtractEnabled: rawArgs.trayExtractEnabled }
          : {}),
        ...(workbenchTab ? { workbenchTab } : {}),
        ...(focusedProvenanceId ? { focusedProvenanceId } : {}),
        ...(typeof rawArgs.drawerOpen === 'boolean' ? { drawerOpen: rawArgs.drawerOpen } : {}),
        ...(typeof rawArgs.inspectorOpen === 'boolean' ? { inspectorOpen: rawArgs.inspectorOpen } : {}),
        ...(typeof rawArgs.cinemaMode === 'boolean' ? { cinemaMode: rawArgs.cinemaMode } : {}),
        ...(typeof rawArgs.viewingBaseline === 'boolean' ? { viewingBaseline: rawArgs.viewingBaseline } : {}),
        ...(typeof rawArgs.physicsAudioEnabled === 'boolean'
          ? { physicsAudioEnabled: rawArgs.physicsAudioEnabled }
          : {}),
      },
    });

    const solved = solveDistillation(state.workingInput);
    const effectivePartId = selectPartId !== undefined ? selectPartId : state.workingContext.selectedPartId;
    const partRecord = effectivePartId ? getComponentRecord(effectivePartId, solved) : null;

    return {
      applied: true,
      narration,
      inspectedPart: partRecord
        ? {
            id: partRecord.id,
            tag: partRecord.tag,
            title: partRecord.title,
            equation: partRecord.equation,
            liveValues: partRecord.liveValues,
            provenanceIds: partRecord.provenance.map((p) => p.id),
          }
        : null,
    };
  }

  if (name === 'navigateLabMode') {
    const mode =
      rawArgs.mode === 'guide' ||
      rawArgs.mode === 'lab' ||
      rawArgs.mode === 'autopsy' ||
      rawArgs.mode === 'quiz'
        ? rawArgs.mode
        : state.workingContext.mode;
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : `Switching workspace to ${mode.toUpperCase()} mode...`;

    let nextInput: DistillationInput | undefined;
    let chapterIndex: number | undefined;
    let autopsyCaseId: string | undefined;
    let quizItemId: string | undefined;

    if (mode === 'guide') {
      const idx =
        typeof rawArgs.guideChapterNumber === 'number'
          ? clamp(Math.round(rawArgs.guideChapterNumber) - 1, 0, guideCatalog.chapters.length - 1)
          : state.workingContext.chapterIndex;
      chapterIndex = idx;
      const ch = guideCatalog.chapters[idx];
      if (ch) {
        nextInput = ch.specOverride ? { ...BASELINE_INPUT, ...ch.specOverride } : BASELINE_INPUT;
      }
    } else if (mode === 'autopsy' && typeof rawArgs.autopsyCaseId === 'string') {
      const ac = autopsyCatalog.cases.find((c) => c.id === rawArgs.autopsyCaseId);
      if (ac) {
        autopsyCaseId = ac.id;
        nextInput = ac.faultyInput;
      }
    } else if (mode === 'quiz' && typeof rawArgs.quizItemId === 'string') {
      const qi = quizCatalog.items.find((q) => q.id === rawArgs.quizItemId);
      if (qi) {
        quizItemId = qi.id;
        nextInput = qi.setupInput;
      }
    } else if (mode === 'lab' && rawArgs.resetToDesignPoint) {
      nextInput = BASELINE_INPUT;
    }

    if (nextInput) {
      state.workingInput = nextInput;
    }
    state.workingContext = { ...state.workingContext, mode };

    emit?.({
      type: 'action',
      action: {
        kind: 'navigate_mode',
        narration,
        mode,
        ...(chapterIndex !== undefined ? { chapterIndex } : {}),
        ...(autopsyCaseId ? { autopsyCaseId } : {}),
        ...(quizItemId ? { quizItemId } : {}),
        ...(rawArgs.resetToDesignPoint ? { resetToBaseline: true } : {}),
        ...(nextInput ? { nextInput } : {}),
      },
    });

    const solved = solveDistillation(state.workingInput);
    return {
      applied: true,
      mode,
      narration,
      solvedSummary: summarizeSolvedState(solved),
    };
  }

  if (name === 'runWhatIfSimulation') {
    const hypothesisLabel =
      typeof rawArgs.hypothesisLabel === 'string' && rawArgs.hypothesisLabel.trim()
        ? rawArgs.hypothesisLabel.trim()
        : 'What-if test';
    const hypoInput = sanitizeInputPatch(state.workingInput, rawArgs);
    const cmp = compareDistillationRuns(state.workingInput, hypoInput);
    return {
      hypothesisLabel,
      hypotheticalInputs: hypoInput,
      result: summarizeSolvedState(cmp.current),
      deltasFromCurrent: {
        deltaXD_pctPoints: Number((cmp.deltaXD * 100).toFixed(2)),
        deltaXB_pctPoints: Number((cmp.deltaXB * 100).toFixed(2)),
        deltaQc_MW: Number(cmp.deltaQcMW.toFixed(3)),
        deltaQr_MW: Number(cmp.deltaQrMW.toFixed(3)),
        deltaAnnualUtility_kUSD: Number(cmp.deltaAnnualUtilityK.toFixed(1)),
      },
    };
  }

  if (name === 'lookupStageOrKnowledge') {
    const query = typeof rawArgs.query === 'string' ? rawArgs.query.trim() : '';
    const stageNumbers = Array.isArray(rawArgs.stageNumbers)
      ? rawArgs.stageNumbers.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
      : undefined;
    const solved = solveDistillation(state.workingInput);
    const rag = retrieveDistillationContext({
      query,
      selectedPartId: state.workingContext.selectedPartId,
      workbenchTab: state.workingContext.workbenchTab,
      activeWarnings: solved.diagnostics.warnings.map((w) => w.code),
      maxChars: 1400,
      maxChunks: 5,
    });
    rag.chunks.forEach((c) => {
      if (c.kind === 'provenance') state.touchedProvenance.push(c.id.replace(/^prov:/, ''));
      if (c.kind === 'hardware' && c.id !== 'hw:tray_template') {
        state.touchedParts.push(c.id.replace(/^hw:/, ''));
      }
    });
    return {
      retrievedKnowledge: rag.formatted,
      stages: selectRelevantStages(
        solved,
        query,
        state.workingContext.selectedPartId,
        stageNumbers,
      ).map((s) => ({
        stage: s.stageIndex,
        id: s.componentId,
        section: s.section,
        x_pct: Number((s.x * 100).toFixed(2)),
        y_pct: Number((s.y * 100).toFixed(2)),
        tempC: Number(s.tempC.toFixed(1)),
        pressureBar: Number(s.pressureBar.toFixed(3)),
      })),
    };
  }

  if (name === 'poseSocraticQuestion') {
    const correctRaw = String(rawArgs.correctOption ?? 'a').toLowerCase();
    const correctOptionId: 'a' | 'b' | 'c' =
      correctRaw === 'b' || correctRaw === 'c' ? correctRaw : 'a';
    const focusPartId =
      typeof rawArgs.focusPartId === 'string' && rawArgs.focusPartId.trim()
        ? normalizeComponentId(rawArgs.focusPartId)
        : undefined;
    const provenanceId =
      typeof rawArgs.provenanceId === 'string' && rawArgs.provenanceId.trim()
        ? rawArgs.provenanceId.trim()
        : undefined;
    if (focusPartId) state.touchedParts.push(focusPartId);
    if (provenanceId) state.touchedProvenance.push(provenanceId);

    const card: GibbsSocraticCard = {
      prompt: String(rawArgs.prompt ?? ''),
      options: [
        { id: 'a', label: String(rawArgs.optionA ?? '') },
        { id: 'b', label: String(rawArgs.optionB ?? '') },
        { id: 'c', label: String(rawArgs.optionC ?? '') },
      ],
      correctOptionId,
      explanation: String(rawArgs.explanation ?? ''),
      ...(focusPartId ? { focusPartId } : {}),
      ...(provenanceId ? { provenanceId } : {}),
    };
    emit?.({ type: 'quiz_card', card });
    return {
      renderedQuizCardToStudent: true,
      instruction:
        'An interactive question card is now displayed in the chat UI. Briefly invite the student to test their intuition on the card without giving away the correct option.',
    };
  }

  return { error: `Unknown tool: ${name}` };
}

function toGeminiConversation(messages: GibbsChatMessage[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  for (const m of messages) {
    const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
    const text = m.content.trim();
    if (!text) continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push({ text });
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }
  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Explain the current column state.' }] });
  } else if (contents[0].role !== 'user') {
    contents.unshift({ role: 'user', parts: [{ text: 'Hello Gibbs.' }] });
  }
  return contents;
}

function collectCitations(
  text: string,
  state: ToolExecutionState,
): { provenanceIds: string[]; partIds: string[] } {
  const provCatalog = getProvenanceCatalog();
  const validProvIds = new Set(provCatalog.entries.map((e) => e.id));
  const provSet = new Set<string>(
    state.touchedProvenance.filter((id) => validProvIds.has(id)),
  );
  const partSet = new Set<string>(state.touchedParts);

  const lower = text.toLowerCase();
  for (const entry of provCatalog.entries) {
    if (text.includes(entry.id)) provSet.add(entry.id);
  }
  if (/peng[–-]robinson|\beos\b/.test(lower)) provSet.add('eos_peng_robinson');
  if (/\bcmo\b|constant molar overflow/.test(lower)) provSet.add('cmo_assumption');
  if (/relative volatility|α|alpha/.test(lower)) provSet.add('vle_const_alpha');
  if (/efficiency|equilibrium stage|murphree/.test(lower)) provSet.add('ideal_stages');
  if (/steam|cooling water|utility cost|turton/.test(lower)) provSet.add('utility_turton');
  if (/preheat|heat capacity|sensible/.test(lower)) provSet.add('prop_cp_linear');
  if (/rackett|brock[–-]bird|surface tension|liquid density/.test(lower)) {
    provSet.add('prop_rackett_brock_bird');
  }
  if (/fair|souders[–-]brown|jet flood/.test(lower)) provSet.add('hydraulics_fair_flood');
  if (/francis|weir crest|downcomer backup|tray pressure drop|\bΔP\b/.test(lower)) {
    provSet.add('hydraulics_francis_dp');
  }
  if (/eduljee|weep|dumping|hole velocity/.test(lower)) provSet.add('hydraulics_eduljee_weep');
  if (/colburn|entrainment|efficiency penalty|\bE_a\b/.test(lower)) {
    provSet.add('hydraulics_colburn_eff');
  }

  const partMatches = text.match(
    /\b(tower_shell|feed_pump|pi_102|feed_preheater|ti_101|feed_valve|feed_nozzle|pi_101|condenser|cw_valve_in|cw_valve_out|reflux_drum|lg_101|reflux_pump|reflux_valve|distillate_valve|fi_101|reboiler|steam_valve|lg_102|bottoms_valve|fi_102|tray_\d{2})\b/g,
  );
  if (partMatches) {
    for (const p of partMatches) partSet.add(p);
  }
  if (/\bp-101\b|feed pump/.test(lower)) partSet.add('feed_pump');
  if (/\bpi-102\b/.test(lower)) partSet.add('pi_102');
  if (/\be-101\b|preheater/.test(lower)) partSet.add('feed_preheater');
  if (/\bti-101\b/.test(lower)) partSet.add('ti_101');
  if (/\bfv-101\b|inlet valve|feed valve/.test(lower)) partSet.add('feed_valve');
  if (/\bf-101\b|feed nozzle|sparger/.test(lower)) partSet.add('feed_nozzle');
  if (/\bpi-101\b/.test(lower)) partSet.add('pi_101');
  if (/\be-102\b|condenser/.test(lower)) partSet.add('condenser');
  if (/\bcwv-101\b/.test(lower)) partSet.add('cw_valve_in');
  if (/\bcwv-102\b/.test(lower)) partSet.add('cw_valve_out');
  if (/\bv-101\b|reflux drum/.test(lower)) partSet.add('reflux_drum');
  if (/\blg-101\b/.test(lower)) partSet.add('lg_101');
  if (/\bp-102\b|reflux pump/.test(lower)) partSet.add('reflux_pump');
  if (/\blv-101\b|reflux valve/.test(lower)) partSet.add('reflux_valve');
  if (/\bdv-101\b|distillate valve/.test(lower)) partSet.add('distillate_valve');
  if (/\bfi-101\b/.test(lower)) partSet.add('fi_101');
  if (/\be-103\b|reboiler/.test(lower)) partSet.add('reboiler');
  if (/\bsv-101\b|steam valve/.test(lower)) partSet.add('steam_valve');
  if (/\blg-102\b/.test(lower)) partSet.add('lg_102');
  if (/\bbv-101\b|bottoms valve/.test(lower)) partSet.add('bottoms_valve');
  if (/\bfi-102\b/.test(lower)) partSet.add('fi_102');

  return {
    provenanceIds: [...provSet].slice(0, 4),
    partIds: [...partSet].slice(0, 4),
  };
}

export async function streamGibbsTurn(
  req: GibbsRequest,
  emit: (ev: GibbsStreamEvent) => void,
  signal?: AbortSignal,
  extras: GibbsExtras = {},
): Promise<void> {
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) {
    emit({ type: 'error', message: 'GOOGLE_API_KEY is not configured in the server environment.' });
    return;
  }

  const trimmedHistory = trimConversationHistory(req.messages, 6);
  const userTurns = trimmedHistory.filter((m) => m.role === 'user').map((m) => m.content);
  const latestUserQuery = userTurns[userTurns.length - 1] ?? '';
  const recentUserTurns = userTurns.slice(0, -1).slice(-2);

  const initialSolved = solveDistillation(req.context.input);
  const systemPrompt = composeGibbsSystemPrompt(
    `${buildGibbsSystemPrompt(req.context, initialSolved, latestUserQuery, recentUserTurns)}\n\n${labGibbsRules(req.context.walkthroughStep)}`,
    extras.learner,
    req.context.probes,
    extras.talking,
  );
  const contents = toGeminiConversation(trimmedHistory);

  const state: ToolExecutionState = {
    workingInput: { ...req.context.input },
    workingContext: { ...req.context },
    touchedParts: [],
    touchedProvenance: [],
  };

  const paused = Boolean(req.context.walkthroughStep);
  const gate = { allowTry: canRunTryTool(trimmedHistory, paused), paused };
  // Trays come and go with the design, so the part list follows this request's column.
  const partIds = new Set(
    buildDistillationSpatialTargets({
      stages: req.context.input.stages,
      feedStage: req.context.input.feedStage,
    }).map((t) => t.id),
  );

  const turn = await runGibbsTurn({
    apiKey,
    models: selectGibbsModels(),
    systemPrompt,
    contents,
    functionDeclarations: [...GIBBS_FUNCTION_DECLARATIONS, ...labStageDeclarations(DISTILLATION_OVERVIEW)],
    executeTool: (name, args) =>
      refuseLabTool(name, args, gate) ??
      runLabStageTool(DISTILLATION_OVERVIEW, partIds, solveDistillation(state.workingInput), name, args, (action) =>
        emit({ type: 'action', action }),
      ) ??
      executeGibbsToolCall(name, args, state, emit),
    statusForTool: labStatusLabel,
    onStatus: (text) => emit({ type: 'status', text }),
    groundingText: userTurns.join('\n'),
    getReceiptSources: (): ReceiptSource[] => {
      const s = solveDistillation(state.workingInput);
      return [
        { label: 'T-101 distillate purity (xD)', value: s.xD * 100, display: `${(s.xD * 100).toFixed(2)}%` },
        { label: 'T-101 bottoms light-key (xB)', value: s.xB * 100, display: `${(s.xB * 100).toFixed(2)}%` },
        { label: 'T-101 condenser duty (Qc)', value: s.QcMW, display: `${s.QcMW.toFixed(2)} MW` },
        { label: 'T-101 reboiler duty (Qr)', value: s.QrMW, display: `${s.QrMW.toFixed(2)} MW` },
        { label: 'T-101 peak tray flooding', value: s.hydraulics.maxJetFloodFrac * 100, display: `${(s.hydraulics.maxJetFloodFrac * 100).toFixed(1)}%` },
      ];
    },
    fallbackText: () => {
      const s = solveDistillation(state.workingInput);
      return `I lost my thread there. Right now the column gives ${(s.xD * 100).toFixed(1)}% benzene at the top and ${(s.xB * 100).toFixed(1)}% at the bottom. Ask me that again?`;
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

  const citations = collectCitations(fullReplyText, state);
  emit({ type: 'citations', provenanceIds: citations.provenanceIds, partIds: citations.partIds });
  emit({ type: 'done', modelUsed: activeModel });
}
