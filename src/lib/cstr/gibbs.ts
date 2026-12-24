import { z } from 'zod';
import autopsyCatalogJson from '@/data/cstr/autopsy-cases.json';
import guideCatalogJson from '@/data/cstr/guide-chapters.json';
import quizCatalogJson from '@/data/cstr/quiz-items.json';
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
import { composeGibbsSystemPrompt, GibbsProbesSchema } from '@/lib/gibbs/learner';
import { CSTR_OVERVIEW } from '@/data/cstr/overview';
import {
  labGibbsRules,
  type LabStageAction,
  labStageDeclarations,
  labStatusLabel,
  refuseLabTool,
  runLabStageTool,
  WalkthroughStepSchema,
} from '@/lib/gibbs/labStage';
import { canRunTryTool } from '@/lib/gibbs/tryGate';
import { buildCstrSpatialTargets } from '@/lib/three/spatialRegistry';
import type { ColorMode3D, ShellMode } from '@/lib/three/types';
import {
  compareCstrRuns,
  CSTR_SPEC_MAX_PRESSURE,
  CSTR_SPEC_MAX_TEMP,
  CSTR_SPEC_MIN_CONV,
  CSTR_SPEC_MIN_TEMP,
} from './compare';
import {
  getCstrComponentRecord,
  getCstrProvenanceCatalog,
  normalizeCstrComponentId,
} from './knowledge';
import {
  buildCompactCstrBoundaryIndex,
  buildCompactCstrHardwareIndex,
  retrieveCstrContext,
  trimCstrConversationHistory,
} from './rag';
import {
  type CstrAutopsyCasesCatalog,
  type CstrGuideChaptersCatalog,
  type CstrInput,
  CstrInputSchema,
  type CstrQuizItemsCatalog,
  type CstrResult,
} from './schema';
import { solveCstrSteadyState } from './solver';
import { COLOR_MODES_3D } from '@/lib/three/types';

const autopsyCatalog = autopsyCatalogJson as CstrAutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as CstrGuideChaptersCatalog;
const quizCatalog = quizCatalogJson as CstrQuizItemsCatalog;

const CSTR_PART_IDS = new Set(buildCstrSpatialTargets().map((t) => t.id));

export const CSTR_GIBBS_MODELS = selectGibbsModels();

export const CstrGibbsChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(6000),
});

export const CstrGibbsDirectorBeatContextSchema = z.object({
  scriptId: z.string(),
  chapterTitle: z.string(),
  beatIndex: z.number().int().min(0),
  totalBeats: z.number().int().min(1),
  beatTitle: z.string(),
});

export const CstrGibbsUiContextSchema = z.object({
  mode: z.enum(['guide', 'lab', 'autopsy', 'quiz']),
  workbenchTab: z.enum(['operate', 'van_heerden', 'trends', 'provenance']),
  drawerOpen: z.boolean(),
  inspectorOpen: z.boolean(),
  dynamicMode: z.boolean(),
  dynamicPlaying: z.boolean().optional(),
  simSpeed: z.number().optional(),
  input: CstrInputSchema,
  baselineInput: CstrInputSchema.nullable(),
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
  activeDirectorBeat: CstrGibbsDirectorBeatContextSchema.nullable().optional(),
  walkthroughStep: WalkthroughStepSchema.optional(),
  cinemaMode: z.boolean().optional(),
  physicsAudio: GibbsPhysicsAudioSchema.optional(),
});

export const CstrGibbsRequestSchema = z.object({
  equipment: z.literal('cstr'),
  messages: z.array(CstrGibbsChatMessageSchema).min(1).max(20),
  context: CstrGibbsUiContextSchema,
});

export type CstrGibbsUiContext = z.infer<typeof CstrGibbsUiContextSchema>;
export type CstrGibbsRequest = z.infer<typeof CstrGibbsRequestSchema>;

export interface CstrGibbsSliderDeltaSummary {
  field: string;
  label: string;
  from: string;
  to: string;
}

export interface CstrGibbsDemoBeatAction {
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
  workbenchTab?: 'operate' | 'van_heerden' | 'trends' | 'provenance';
  inputPatch?: Partial<CstrInput>;
}

export type CstrGibbsClientAction =
  | LabStageAction
  | {
      kind: 'update_sliders';
      narration: string;
      prevInput: CstrInput;
      nextInput: CstrInput;
      pinBaselineFirst?: boolean;
      summaryDeltas: CstrGibbsSliderDeltaSummary[];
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
      workbenchTab?: 'operate' | 'van_heerden' | 'trends' | 'provenance';
      focusedProvenanceId?: string;
      drawerOpen?: boolean;
      inspectorOpen?: boolean;
      cinemaMode?: boolean;
      viewingBaseline?: boolean;
      physicsAudioEnabled?: boolean;
    }
  | {
      kind: 'dynamic_control';
      narration: string;
      dynamicMode?: boolean;
      playing?: boolean;
      speed?: number;
      upset?: 'coolant_loss' | 'agitator_trip' | 'feed_surge' | 'reset_steady';
    }
  | {
      kind: 'navigate_mode';
      narration: string;
      mode: 'guide' | 'lab' | 'autopsy' | 'quiz';
      chapterIndex?: number;
      autopsyCaseId?: string;
      quizItemId?: string;
      resetToBaseline?: boolean;
    }
  | {
      kind: 'run_demo';
      narration: string;
      demoTitle: string;
      beats: CstrGibbsDemoBeatAction[];
    };

export interface CstrGibbsSocraticCard {
  prompt: string;
  options: Array<{ id: 'a' | 'b' | 'c'; label: string }>;
  correctOptionId: 'a' | 'b' | 'c';
  explanation: string;
  focusPartId?: string;
  provenanceId?: string;
}

export type CstrGibbsStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'action'; action: CstrGibbsClientAction }
  | { type: 'quiz_card'; card: CstrGibbsSocraticCard }
  | { type: 'delta'; text: string }
  | { type: 'citations'; provenanceIds: string[]; partIds: string[] }
  | GibbsGroundingEvent
  | { type: 'done'; modelUsed: string }
  | { type: 'error'; message: string };

const NUMERIC_BOUNDS: Record<
  | 'feedFlowM3s'
  | 'feedConcMolM3'
  | 'feedTempC'
  | 'coolantFlowKgS'
  | 'coolantInletTempC'
  | 'agitatorRpm'
  | 'jacketFouling'
  | 'tempSetpointC'
  | 'pidKc'
  | 'pidTauISec',
  { min: number; max: number; integer?: boolean; label: string; fmt: (v: number) => string }
> = {
  feedFlowM3s: {
    min: 0.0015,
    max: 0.0080,
    label: 'Feed Flow',
    fmt: (v) => `${(v * 1000).toFixed(2)} L/s`,
  },
  feedConcMolM3: {
    min: 1500,
    max: 5500,
    integer: true,
    label: 'Feed PO Conc',
    fmt: (v) => `${Math.round(v)} mol/m³`,
  },
  feedTempC: { min: 10, max: 45, label: 'Feed Temp', fmt: (v) => `${v.toFixed(1)} °C` },
  coolantFlowKgS: {
    min: 0.05,
    max: 12.0,
    label: 'Coolant Flow',
    fmt: (v) => `${v.toFixed(2)} kg/s`,
  },
  coolantInletTempC: {
    min: 5,
    max: 38,
    label: 'Coolant Inlet',
    fmt: (v) => `${v.toFixed(1)} °C`,
  },
  agitatorRpm: {
    min: 0,
    max: 240,
    integer: true,
    label: 'Agitator Speed',
    fmt: (v) => `${Math.round(v)} RPM`,
  },
  jacketFouling: {
    min: 0,
    max: 0.0020,
    label: 'Jacket Fouling',
    fmt: (v) => `${(v * 1e4).toFixed(1)}e-4`,
  },
  tempSetpointC: {
    min: 45,
    max: 95,
    label: 'PID Setpoint',
    fmt: (v) => `${v.toFixed(1)} °C`,
  },
  pidKc: { min: 0.02, max: 1.8, label: 'PID Gain', fmt: (v) => v.toFixed(2) },
  pidTauISec: {
    min: 8,
    max: 300,
    label: 'PID Integral',
    fmt: (v) => `${v.toFixed(0)} s`,
  },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function summarizeSolvedCstr(solved: CstrResult) {
  return {
    inSpec: solved.inSpec,
    safetyRegime: solved.safety.regime,
    inputs: solved.inputs,
    reactor: {
      tempC: Number(solved.tempC.toFixed(2)),
      conversionPct: Number((solved.conversion * 100).toFixed(1)),
      concMolM3: Number(solved.concMolM3.toFixed(0)),
      tauSec: Math.round(solved.residenceTimeSec),
      damkohler: Number(solved.damkohler.toFixed(2)),
      qGenKW: Number(solved.qGenKW.toFixed(1)),
      qJacketKW: Number(solved.qJacketKW.toFixed(1)),
      qSensibleFeedKW: Number(solved.qSensibleFeedKW.toFixed(1)),
      qEvapKW: Number(solved.safety.qEvapKW.toFixed(1)),
      specLimits: `T ∈ [${CSTR_SPEC_MIN_TEMP}, ${CSTR_SPEC_MAX_TEMP}] °C, X >= ${(CSTR_SPEC_MIN_CONV * 100).toFixed(0)}%, P <= ${CSTR_SPEC_MAX_PRESSURE} bar`,
    },
    roots: solved.roots.map((r) => ({
      label: r.label,
      tempC: Number(r.tempC.toFixed(1)),
      conversionPct: Number((r.conversion * 100).toFixed(1)),
      stable: r.stable,
    })),
    mixing: {
      rpm: Math.round(solved.actualRpm),
      baffles: solved.inputs.bafflesInstalled,
      reynolds: Math.round(solved.mixing.reynolds),
      powerNumber: Number(solved.mixing.powerNumber.toFixed(2)),
      shaftPowerKW: Number(solved.mixing.shaftPowerKW.toFixed(2)),
      blendTime95Sec: Number(solved.mixing.blendTime95Sec.toFixed(1)),
      vortexDepthM: Number(solved.mixing.vortexDepthM.toFixed(2)),
      effectiveMixPct: Number((solved.mixing.effectiveMixFrac * 100).toFixed(0)),
      hotspotDeltaC: Number(solved.mixing.hotspotDeltaC.toFixed(1)),
    },
    heatTransfer: {
      hiWm2K: Math.round(solved.heatTransfer.hiWm2K),
      hoWm2K: Math.round(solved.heatTransfer.hoWm2K),
      uOverallWm2K: Number(solved.heatTransfer.uOverallWm2K.toFixed(0)),
      jacketOutletTempC: Number(solved.jacketOutletTempC.toFixed(1)),
      foulingPct: Number(solved.heatTransfer.resistances.foulingPct.toFixed(1)),
      internalPct: Number(solved.heatTransfer.resistances.internalFilmPct.toFixed(1)),
      tv100OpeningPct: Number(solved.tv100OpeningPct.toFixed(0)),
    },
    safety: {
      vesselPressureBar: Number(solved.safety.vesselPressureBar.toFixed(2)),
      bubblePointC: Number(solved.safety.bubblePointC.toFixed(1)),
      psvLiftPct: Number((solved.safety.psvLiftFrac * 100).toFixed(0)),
      psvVentKgS: Number(solved.safety.psvVentKgS.toFixed(2)),
    },
    warnings: solved.warnings,
  };
}

export function buildCstrGibbsSystemPrompt(
  ctx: CstrGibbsUiContext,
  solved: CstrResult,
  userQuery = '',
  recentUserTurns: string[] = [],
): string {
  const activePart = ctx.selectedPartId
    ? getCstrComponentRecord(ctx.selectedPartId, solved)
    : null;
  const activeChapter = guideCatalog.chapters[ctx.chapterIndex] ?? guideCatalog.chapters[0];
  const activeAutopsy = ctx.activeAutopsyId
    ? autopsyCatalog.cases.find((c) => c.id === ctx.activeAutopsyId) ?? null
    : null;
  const activeQuiz = ctx.activeQuizId
    ? quizCatalog.items.find((q) => q.id === ctx.activeQuizId) ?? null
    : null;

  const ragResult = retrieveCstrContext({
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
    `You are **Gibbs**, ProcessX's LIVE VOICE-FIRST chemical engineering copilot for **R-100 Jacketed Exothermic CSTR** (2.5 m³ ASME VIII 316L SS / SA-516-70 spiral-jacketed reactor; Fogler acid-catalyzed Propylene Oxide hydrolysis PO + H₂O → PG; van Heerden multiplicity, dual Rushton/PBT mixing, Chilton–Drew–Jebens & spiral-jacket heat transfer, API 520 PSV-100 relief, and real-time RK4 + TIC-100 PID control).

## NON-NEGOTIABLE RULES
1. NEVER calculate or invent numbers. Read every value strictly from Live Solver JSON or tool responses.
2. When asked to modify parameters, remove baffles, trip the agitator, trigger runaway/dynamic mode, inspect hardware ("show me the relief valve", "zoom on seal pot"), or run demos, call the matching tool with a crisp 1-sentence \`narration\`.
3. Reply in **2–4 plain spoken sentences** using plain Unicode (\`X_A\`, \`Q_gen\`, \`Q_rem\`, \`h_i\`, \`U\`, \`R_f\`, \`73.5 °C\`). Never emit LaTeX \`$\` delimiters.
4. Model boundaries: ${buildCompactCstrBoundaryIndex()}. 3D tracers, plumes, and crust are solver-driven illustrations, not local CFD.

## HARDWARE IDS & BOUNDS
- P&ID IDs: ${buildCompactCstrHardwareIndex()}.
- Modes: guide (6 chapters), lab, autopsy (6 cases), quiz (8 checks) | Tabs: operate, van_heerden, trends, provenance
- Bounds: feedFlowM3s 0.0015–0.0080 (1.5–8.0 L/s), feedConcMolM3 1500–5500, feedTempC 10–45°C, coolantFlowKgS 0.05–12.0 kg/s, coolantInletTempC 5–38°C, agitatorRpm 0–240, jacketFouling 0–0.0020, bafflesInstalled bool, controlMode manual|auto_pid, tempSetpointC 45–95°C, pidKc 0.02–1.8, pidTauISec 8–300 s, branchPreference ignited|extinguished.`,

    `## LIVE REACTOR SNAPSHOT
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
- Dynamic mode: ${ctx.dynamicMode ? `ON (${ctx.dynamicPlaying ? 'playing' : 'paused'}, ${ctx.simSpeed ?? 10}x)` : 'steady-state'}
- Selected: ${ctx.selectedPartId ?? 'none'}${activePart ? ` (${activePart.tag}: ${JSON.stringify(activePart.liveValues)})` : ''}
- Solver: ${JSON.stringify(summarizeSolvedCstr(solved))}`,
  ];

  if (ctx.baselineInput) {
    const baseSolved = solveCstrSteadyState(ctx.baselineInput);
    const cmp = compareCstrRuns(baseSolved, solved);
    sections.push(
      `## BASELINE DELTAS\nΔT=${cmp.tempDeltaC >= 0 ? '+' : ''}${cmp.tempDeltaC.toFixed(1)}°C, ΔX_A=${cmp.conversionDeltaPct >= 0 ? '+' : ''}${cmp.conversionDeltaPct.toFixed(1)}%, ΔP=${cmp.pressureDeltaBar >= 0 ? '+' : ''}${cmp.pressureDeltaBar.toFixed(2)}bar, ΔU=${cmp.uDeltaWm2K.toFixed(0)}W/m²K`,
    );
  }

  if (ctx.activeDirectorBeat) {
    sections.push(
      `## DIRECTOR STATUS\nBeat ${ctx.activeDirectorBeat.beatIndex + 1}/${ctx.activeDirectorBeat.totalBeats}: "${ctx.activeDirectorBeat.chapterTitle}" — ${ctx.activeDirectorBeat.beatTitle}. Explain briefly and suggest Resume.`,
    );
  }

  if (ctx.mode === 'guide' && activeChapter) {
    sections.push(`## GUIDE\nCh ${activeChapter.number} (${activeChapter.id}): "${activeChapter.title}"`);
  } else if (ctx.mode === 'autopsy' && activeAutopsy) {
    if (ctx.autopsySolved) {
      sections.push(
        `## AUTOPSY (SOLVED)\n${activeAutopsy.caseNumber} "${activeAutopsy.title}" solved! Diagnosis: ${activeAutopsy.faultLabel}. ${activeAutopsy.faultDiagnosis}`,
      );
    } else {
      sections.push(
        `## AUTOPSY (ACTIVE — ANTI-SPOILER GUARD)\n${activeAutopsy.caseNumber}: "${activeAutopsy.title}". Symptom: ${activeAutopsy.symptomHeadline}. Clues seen: ${ctx.revealedClueCount}/${activeAutopsy.clues.length}. Guide via telemetry (van Heerden roots, resistance breakdown, blend time, vortex depth, pressure/PSV lift) WITHOUT revealing root fault or exact fix.`,
      );
    }
  } else if (ctx.mode === 'quiz' && activeQuiz) {
    sections.push(
      `## QUIZ (ACTIVE — DO NOT REVEAL ANSWER LETTER)\n${activeQuiz.topic}: ${activeQuiz.question}`,
    );
  }

  if (ragResult.formatted) {
    sections.push(`## RETRIEVED R-100 KNOWLEDGE (${ragResult.chunks.length} chunks)\n${ragResult.formatted}`);
  }

  return sections.join('\n\n');
}

const CSTR_FUNCTION_DECLARATIONS = [
  {
    name: 'updateReactorInputs',
    description:
      'Update one or more R-100 CSTR operating parameters in real time (feed, coolant, agitator RPM, baffles, fouling, PID mode/tuning, or branch).',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        pinCurrentAsBaselineFirst: { type: 'BOOLEAN' },
        feedFlowM3s: { type: 'NUMBER', description: 'Feed volumetric flow (0.0015..0.0080 m³/s)' },
        feedConcMolM3: { type: 'NUMBER', description: 'PO feed concentration (1500..5500 mol/m³)' },
        feedTempC: { type: 'NUMBER', description: 'Feed inlet temp (10..45 °C)' },
        coolantFlowKgS: { type: 'NUMBER', description: 'Coolant flow (0.05..12.0 kg/s)' },
        coolantInletTempC: { type: 'NUMBER', description: 'Coolant inlet temp (5..38 °C)' },
        agitatorRpm: { type: 'INTEGER', description: 'Agitator RPM (0..240)' },
        jacketFouling: { type: 'NUMBER', description: 'Jacket fouling Rf (0..0.0020 m²·K/W)' },
        bafflesInstalled: { type: 'BOOLEAN', description: 'True if 4 wall baffles installed' },
        controlMode: { type: 'STRING', description: 'manual or auto_pid' },
        tempSetpointC: { type: 'NUMBER', description: 'PID setpoint (45..95 °C)' },
        pidKc: { type: 'NUMBER', description: 'PID gain Kc (0.02..1.8)' },
        pidTauISec: { type: 'NUMBER', description: 'PID integral time (8..300 s)' },
        branchPreference: { type: 'STRING', description: 'ignited or extinguished' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'focusSubComponent',
    description:
      'Focus camera and 3D spatial callout on any R-100 P&ID part (e.g. vessel_shell, cooling_jacket, spiral_baffle, agitator_drive, gearbox, mechanical_seal, seal_pot, impellers, wall_baffles, manway, feed_diptube, feed_valve, psv_relief, n2_blanket, thermowell, pressure_gauge, level_glass, coolant_valve, bottom_valve, product_pump, platform).',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        targetQuery: { type: 'STRING' },
        viewMode: { type: 'STRING', description: 'callout, ghost, or isolate' },
        shellMode: { type: 'STRING', description: 'assembled, cutaway, or glass' },
        workbenchTab: { type: 'STRING', description: 'operate, van_heerden, trends, or provenance' },
      },
      required: ['narration', 'targetQuery'],
    },
  },
  {
    name: 'setViewportMode',
    description:
      'Control shellMode (assembled/cutaway/glass), colorMode (realistic/temperature/conversion/fouling), cameraPreset, flowPath, heatPath, isolate, ghost, pidTags, explode (0..1), or workbenchTab.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        selectPartId: { type: 'STRING' },
        cameraPreset: { type: 'STRING', description: 'overview, internals, drive, jacket, safety, discharge' },
        shellMode: { type: 'STRING' },
        colorMode: { type: 'STRING', description: 'realistic, temperature, conversion, or fouling' },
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
        physicsAudioEnabled: { type: 'BOOLEAN', description: 'Turn live reactor physics audio (agitator, boiling rumble, PSV-100 relief shriek) on or off' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'toggleDynamicSimulation',
    description:
      'Enable/disable Live Dynamic RK4 ODE mode, play/pause, adjust sim speed (1, 10, 30, 60), or inject an upset (coolant_loss, agitator_trip, feed_surge, reset_steady).',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        dynamicMode: { type: 'BOOLEAN' },
        playing: { type: 'BOOLEAN' },
        speed: { type: 'INTEGER' },
        upset: { type: 'STRING', description: 'coolant_loss, agitator_trip, feed_surge, or reset_steady' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'runChoreographedDemo',
    description:
      'Execute a 2-4 beat choreographed walkthrough combining camera framing, cutaway/teardown, overlays, and parameter shifts.',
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
                  feedFlowM3s: { type: 'NUMBER' },
                  feedTempC: { type: 'NUMBER' },
                  coolantFlowKgS: { type: 'NUMBER' },
                  agitatorRpm: { type: 'INTEGER' },
                  jacketFouling: { type: 'NUMBER' },
                  bafflesInstalled: { type: 'BOOLEAN' },
                  controlMode: { type: 'STRING' },
                  tempSetpointC: { type: 'NUMBER' },
                  pidKc: { type: 'NUMBER' },
                  pidTauISec: { type: 'NUMBER' },
                  branchPreference: { type: 'STRING' },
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
    name: 'navigateMode',
    description: 'Switch R-100 arena mode (guide, lab, autopsy, quiz) or open a chapter/case.',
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
    name: 'askSocraticQuiz',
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
  {
    name: 'lookupCstrKnowledge',
    description: 'Retrieve additional R-100 van Heerden, mixing, spiral-jacket, or safety RAG chunks.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING' },
      },
      required: ['query'],
    },
  },
];

function sanitizeCstrInputPatch(
  base: CstrInput,
  args: Record<string, unknown>,
): CstrInput {
  const next: CstrInput = { ...base };
  (Object.keys(NUMERIC_BOUNDS) as Array<keyof typeof NUMERIC_BOUNDS>).forEach((k) => {
    const val = args[k];
    if (typeof val === 'number' && Number.isFinite(val)) {
      const meta = NUMERIC_BOUNDS[k];
      const v = meta.integer ? Math.round(val) : val;
      next[k] = clamp(v, meta.min, meta.max);
    }
  });
  if (typeof args.bafflesInstalled === 'boolean') {
    next.bafflesInstalled = args.bafflesInstalled;
  }
  if (args.controlMode === 'manual' || args.controlMode === 'auto_pid') {
    next.controlMode = args.controlMode;
  }
  if (args.branchPreference === 'ignited' || args.branchPreference === 'extinguished') {
    next.branchPreference = args.branchPreference;
  }
  return CstrInputSchema.parse(next);
}

interface CstrToolState {
  workingInput: CstrInput;
  workingContext: CstrGibbsUiContext;
  touchedParts: string[];
  touchedProvenance: string[];
}

export function executeCstrToolCall(
  name: string,
  rawArgs: Record<string, unknown>,
  state: CstrToolState,
  emit?: (ev: CstrGibbsStreamEvent) => void,
): Record<string, unknown> {
  if (name === 'updateReactorInputs') {
    const prevInput = { ...state.workingInput };
    const nextInput = sanitizeCstrInputPatch(prevInput, rawArgs);
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Updating R-100 operating conditions...';

    const summaryDeltas: CstrGibbsSliderDeltaSummary[] = [];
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
    if (nextInput.bafflesInstalled !== prevInput.bafflesInstalled) {
      summaryDeltas.push({
        field: 'bafflesInstalled',
        label: 'Wall Baffles',
        from: prevInput.bafflesInstalled ? 'Installed' : 'Removed',
        to: nextInput.bafflesInstalled ? 'Installed' : 'Removed',
      });
    }
    if (nextInput.controlMode !== prevInput.controlMode) {
      summaryDeltas.push({
        field: 'controlMode',
        label: 'Control Mode',
        from: prevInput.controlMode,
        to: nextInput.controlMode,
      });
    }
    if (nextInput.branchPreference !== prevInput.branchPreference) {
      summaryDeltas.push({
        field: 'branchPreference',
        label: 'Branch',
        from: prevInput.branchPreference,
        to: nextInput.branchPreference,
      });
    }

    state.workingInput = nextInput;
    state.workingContext = { ...state.workingContext, input: nextInput };

    const solvedPrev = solveCstrSteadyState(prevInput);
    const solvedNext = solveCstrSteadyState(nextInput);
    const cmp = compareCstrRuns(solvedPrev, solvedNext);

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
      newSolvedState: summarizeSolvedCstr(solvedNext),
      deltas: cmp,
    };
  }

  if (name === 'focusSubComponent') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Focusing camera on R-100 hardware...';
    const q = typeof rawArgs.targetQuery === 'string' ? rawArgs.targetQuery.trim() : '';
    const selectPartId = q ? normalizeCstrComponentId(q) : null;
    if (selectPartId) state.touchedParts.push(selectPartId);

    const viewMode =
      rawArgs.viewMode === 'ghost' || rawArgs.viewMode === 'isolate' ? rawArgs.viewMode : 'callout';
    const shellMode =
      rawArgs.shellMode === 'assembled' ||
      rawArgs.shellMode === 'cutaway' ||
      rawArgs.shellMode === 'glass'
        ? rawArgs.shellMode
        : undefined;
    const workbenchTab =
      rawArgs.workbenchTab === 'operate' ||
      rawArgs.workbenchTab === 'van_heerden' ||
      rawArgs.workbenchTab === 'trends' ||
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

    const solved = solveCstrSteadyState(state.workingInput);
    const rec = selectPartId ? getCstrComponentRecord(selectPartId, solved) : null;
    return { applied: Boolean(rec), inspectedPart: rec };
  }

  if (name === 'setViewportMode') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Updating 3D reactor viewport...';
    let selectPartId: string | null | undefined;
    if (typeof rawArgs.selectPartId === 'string') {
      const tr = rawArgs.selectPartId.trim();
      selectPartId = !tr || tr.toLowerCase() === 'none' ? null : normalizeCstrComponentId(tr);
      if (selectPartId) state.touchedParts.push(selectPartId);
    }

    emit?.({
      type: 'action',
      action: {
        kind: 'viewport',
        narration,
        ...(selectPartId !== undefined ? { selectPartId } : {}),
        ...(typeof rawArgs.cameraPreset === 'string'
          ? { cameraPreset: rawArgs.cameraPreset }
          : {}),
        ...(rawArgs.shellMode === 'assembled' ||
        rawArgs.shellMode === 'cutaway' ||
        rawArgs.shellMode === 'glass'
          ? { shellMode: rawArgs.shellMode }
          : {}),
        ...(rawArgs.colorMode === 'realistic' ||
        rawArgs.colorMode === 'temperature' ||
        rawArgs.colorMode === 'conversion' ||
        rawArgs.colorMode === 'fouling'
          ? { colorMode: rawArgs.colorMode }
          : {}),
        ...(typeof rawArgs.flowPath === 'boolean' ? { flowPath: rawArgs.flowPath } : {}),
        ...(typeof rawArgs.heatPath === 'boolean' ? { heatPath: rawArgs.heatPath } : {}),
        ...(typeof rawArgs.isolate === 'boolean' ? { isolate: rawArgs.isolate } : {}),
        ...(typeof rawArgs.ghost === 'boolean' ? { ghost: rawArgs.ghost } : {}),
        ...(typeof rawArgs.pidTags === 'boolean' ? { pidTags: rawArgs.pidTags } : {}),
        ...(typeof rawArgs.explode === 'number' ? { explode: clamp(rawArgs.explode, 0, 1) } : {}),
        ...(rawArgs.workbenchTab === 'operate' ||
        rawArgs.workbenchTab === 'van_heerden' ||
        rawArgs.workbenchTab === 'trends' ||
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
        ...(typeof rawArgs.physicsAudioEnabled === 'boolean'
          ? { physicsAudioEnabled: rawArgs.physicsAudioEnabled }
          : {}),
      },
    });
    return { applied: true };
  }

  if (name === 'toggleDynamicSimulation') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Adjusting dynamic ODE reactor simulation...';
    const upset =
      rawArgs.upset === 'coolant_loss' ||
      rawArgs.upset === 'agitator_trip' ||
      rawArgs.upset === 'feed_surge' ||
      rawArgs.upset === 'reset_steady'
        ? rawArgs.upset
        : undefined;

    emit?.({
      type: 'action',
      action: {
        kind: 'dynamic_control',
        narration,
        ...(typeof rawArgs.dynamicMode === 'boolean' ? { dynamicMode: rawArgs.dynamicMode } : {}),
        ...(typeof rawArgs.playing === 'boolean' ? { playing: rawArgs.playing } : {}),
        ...(typeof rawArgs.speed === 'number' ? { speed: rawArgs.speed } : {}),
        ...(upset ? { upset } : {}),
      },
    });
    return { applied: true, upset: upset ?? null };
  }

  if (name === 'runChoreographedDemo') {
    const narration =
      typeof rawArgs.narration === 'string' && rawArgs.narration.trim()
        ? rawArgs.narration.trim()
        : 'Starting R-100 walkthrough...';
    const demoTitle =
      typeof rawArgs.demoTitle === 'string' && rawArgs.demoTitle.trim()
        ? rawArgs.demoTitle.trim()
        : 'R-100 Live Demo';
    const rawBeats = Array.isArray(rawArgs.beats) ? rawArgs.beats.slice(0, 4) : [];

    let runningInput = { ...state.workingInput };
    const sanitizedBeats: CstrGibbsDemoBeatAction[] = [];

    for (const item of rawBeats) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const title = typeof b.title === 'string' && b.title.trim() ? b.title.trim() : 'Step';
      const beatNarration =
        typeof b.narration === 'string' && b.narration.trim() ? b.narration.trim() : title;
      let targetPartId: string | null | undefined;
      if (typeof b.targetPartId === 'string') {
        const tr = b.targetPartId.trim();
        targetPartId = !tr || tr.toLowerCase() === 'none' ? null : normalizeCstrComponentId(tr);
        if (targetPartId) state.touchedParts.push(targetPartId);
      }

      let patch: Partial<CstrInput> | undefined;
      if (b.inputPatch && typeof b.inputPatch === 'object') {
        const nextFull = sanitizeCstrInputPatch(runningInput, b.inputPatch as Record<string, unknown>);
        patch = { ...nextFull };
        runningInput = nextFull;
      }

      sanitizedBeats.push({
        title,
        narration: beatNarration,
        ...(targetPartId !== undefined ? { targetPartId } : {}),
        ...(typeof b.cameraPreset === 'string' ? { cameraPreset: b.cameraPreset } : {}),
        ...(b.viewMode === 'callout' ||
        b.viewMode === 'ghost' ||
        b.viewMode === 'isolate' ||
        b.viewMode === 'overview'
          ? { viewMode: b.viewMode }
          : {}),
        ...(b.shellMode === 'assembled' ||
        b.shellMode === 'cutaway' ||
        b.shellMode === 'glass'
          ? { shellMode: b.shellMode }
          : {}),
        ...(b.colorMode === 'realistic' ||
        b.colorMode === 'temperature' ||
        b.colorMode === 'conversion' ||
        b.colorMode === 'fouling'
          ? { colorMode: b.colorMode }
          : {}),
        ...(typeof b.flowPath === 'boolean' ? { flowPath: b.flowPath } : {}),
        ...(typeof b.heatPath === 'boolean' ? { heatPath: b.heatPath } : {}),
        ...(typeof b.explode === 'number' ? { explode: clamp(b.explode, 0, 1) } : {}),
        ...(b.workbenchTab === 'operate' ||
        b.workbenchTab === 'van_heerden' ||
        b.workbenchTab === 'trends' ||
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

  if (name === 'navigateMode') {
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
        : `Switching R-100 to ${mode.toUpperCase()} mode...`;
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

  if (name === 'lookupCstrKnowledge') {
    const query = typeof rawArgs.query === 'string' ? rawArgs.query : '';
    const rag = retrieveCstrContext({
      query,
      selectedPartId: state.workingContext.selectedPartId,
      workbenchTab: state.workingContext.workbenchTab,
      maxChars: 1400,
      maxChunks: 4,
    });
    return {
      provenanceTotal: getCstrProvenanceCatalog().entries.length,
      chunks: rag.chunks.map((c) => ({ id: c.id, title: c.title, body: c.body })),
    };
  }

  if (name === 'askSocraticQuiz') {
    const correctOptionId =
      rawArgs.correctOption === 'a' || rawArgs.correctOption === 'b' || rawArgs.correctOption === 'c'
        ? rawArgs.correctOption
        : 'b';
    const card: CstrGibbsSocraticCard = {
      prompt: String(rawArgs.prompt ?? 'Check R-100 concept:'),
      options: [
        { id: 'a', label: String(rawArgs.optionA ?? 'Option A') },
        { id: 'b', label: String(rawArgs.optionB ?? 'Option B') },
        { id: 'c', label: String(rawArgs.optionC ?? 'Option C') },
      ],
      correctOptionId,
      explanation: String(rawArgs.explanation ?? ''),
      ...(typeof rawArgs.focusPartId === 'string'
        ? { focusPartId: normalizeCstrComponentId(rawArgs.focusPartId) }
        : {}),
      ...(typeof rawArgs.provenanceId === 'string' ? { provenanceId: rawArgs.provenanceId } : {}),
    };
    emit?.({ type: 'quiz_card', card });
    return { shown: true };
  }

  return { error: `Unknown tool "${name}"` };
}

function toGeminiConversation(messages: CstrGibbsRequest['messages']): GeminiContent[] {
  return messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
}

export async function streamCstrGibbsTurn(
  req: CstrGibbsRequest,
  emit: (ev: CstrGibbsStreamEvent) => void,
  signal?: AbortSignal,
  extras: GibbsExtras = {},
): Promise<void> {
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) {
    emit({ type: 'error', message: 'GOOGLE_API_KEY is not configured in the server environment.' });
    return;
  }

  const trimmed = trimCstrConversationHistory(req.messages, 6);
  const userTurns = trimmed.filter((m) => m.role === 'user').map((m) => m.content);
  const latestQuery = userTurns[userTurns.length - 1] ?? '';
  const recentTurns = userTurns.slice(0, -1).slice(-2);

  const initialSolved = solveCstrSteadyState(req.context.input);
  const systemPrompt = composeGibbsSystemPrompt(
    `${buildCstrGibbsSystemPrompt(req.context, initialSolved, latestQuery, recentTurns)}\n\n${labGibbsRules(req.context.walkthroughStep)}`,
    extras.learner,
    req.context.probes,
    extras.talking,
  );
  const contents = toGeminiConversation(trimmed);

  const state: CstrToolState = {
    workingInput: { ...req.context.input },
    workingContext: { ...req.context },
    touchedParts: [],
    touchedProvenance: [],
  };

  const gate = {
    allowTry: canRunTryTool(trimmed, Boolean(req.context.walkthroughStep)),
    paused: Boolean(req.context.walkthroughStep),
  };

  const turn = await runGibbsTurn({
    apiKey,
    models: selectGibbsModels(),
    systemPrompt,
    contents,
    functionDeclarations: [...CSTR_FUNCTION_DECLARATIONS, ...labStageDeclarations(CSTR_OVERVIEW)],
    executeTool: (name, args) =>
      refuseLabTool(name, args, gate) ??
      runLabStageTool(CSTR_OVERVIEW, CSTR_PART_IDS, solveCstrSteadyState(state.workingInput), name, args, (action) =>
        emit({ type: 'action', action }),
      ) ??
      executeCstrToolCall(name, args, state, emit),
    statusForTool: labStatusLabel,
    onStatus: (text) => emit({ type: 'status', text }),
    groundingText: userTurns.join('\n'),
    getReceiptSources: (): ReceiptSource[] => {
      const s = solveCstrSteadyState(state.workingInput);
      return [
        { label: 'R-100 reactor temperature', value: s.tempC, display: `${s.tempC.toFixed(1)} °C` },
        { label: 'R-100 PO conversion', value: s.conversion * 100, display: `${(s.conversion * 100).toFixed(1)}%` },
        { label: 'R-100 vessel pressure', value: s.safety.vesselPressureBar, display: `${s.safety.vesselPressureBar.toFixed(2)} bar` },
        { label: 'R-100 jacket duty', value: s.qJacketKW, display: `${s.qJacketKW.toFixed(0)} kW` },
        { label: 'R-100 heat generation', value: s.qGenKW, display: `${s.qGenKW.toFixed(0)} kW` },
      ];
    },
    fallbackText: () => {
      const s = solveCstrSteadyState(state.workingInput);
      return `I lost my thread there. Right now the reactor sits at ${s.tempC.toFixed(1)} °C, converts ${(s.conversion * 100).toFixed(1)}% of the feed, and its jacket carries away ${s.qJacketKW.toFixed(0)} kW. Ask me that again?`;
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
