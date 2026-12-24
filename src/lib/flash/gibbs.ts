import { z } from 'zod';
import autopsyCatalogJson from '@/data/flash/autopsy-cases.json';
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
import { composeGibbsSystemPrompt, GibbsProbesSchema, GibbsProveSchema } from '@/lib/gibbs/learner';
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
import { FLASH_OVERVIEW } from '@/data/flash/overview';
import { COLOR_MODES_3D } from '@/lib/three/types';
import { retrieveFlashContext, retrieveFlashTopics } from './rag';
import {
  BASELINE_FLASH_INPUT,
  FLASH_INPUT_LIMITS,
  type FlashAutopsyCatalog,
  type FlashInput,
  type FlashResult,
} from './schema';
import { solveFlash } from './solver';

const autopsyCatalog = autopsyCatalogJson as FlashAutopsyCatalog;

export const FLASH_GIBBS_MODELS = selectGibbsModels();

export const FLASH_PART_IDS = [
  'shell',
  'skirt',
  'inlet_device',
  'mesh_pad',
  'vortex_breaker',
  'lt105',
  'ti105',
  'pi105',
  'pt105',
  'psv105',
  'pv105',
  'e106',
  'fv300',
  'p101',
  'lv105',
] as const;

export const FLASH_CAMERA_PRESETS = ['overview', 'inlet', 'mesh', 'liquid', 'vacuum'] as const;
export const FLASH_WORKBENCH_TABS = ['operate', 'flash', 'separation', 'provenance'] as const;

const TOPIC_PROVENANCE: Record<string, string[]> = {
  flash_equilibrium: ['rachford_rice', 'modified_raoult'],
  adiabatic_cooling: ['adiabatic_flash'],
  souders_brown: ['souders_brown'],
  mesh_and_inlet: ['mesh_pad', 'inlet_momentum'],
  foam_level_npsh: ['foaming', 'npsh_saturated', 'liquid_holdup'],
};

const L = FLASH_INPUT_LIMITS;

export const FlashInputSchema = z.object({
  feedFlowKgH: z.number().min(0).max(50_000),
  feedTempC: z.number().min(0).max(150),
  feedPoMolPct: z.number().min(0).max(20),
  drumPressureBar: z.number().min(0.05).max(2),
  vacuumOn: z.boolean(),
  levelSetPct: z.number().min(0).max(100),
  drumDiameterM: z.number().min(0.3).max(3),
  demister: z.enum(['mesh', 'plugged', 'damaged', 'none']),
  inletDevice: z.enum(['vane', 'none']),
  foamingPct: z.number().min(0).max(100),
});

export const FlashGibbsUiContextSchema = z.object({
  mode: z.enum(['guide', 'lab', 'autopsy', 'quiz']),
  workbenchTab: z.enum(FLASH_WORKBENCH_TABS),
  drawerOpen: z.boolean(),
  inspectorOpen: z.boolean(),
  input: FlashInputSchema,
  baselineInput: FlashInputSchema.nullable(),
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
  activePresetId: z.string().max(40),
  selectedPartId: z.string().max(40).nullable(),
  probes: GibbsProbesSchema.optional(),
  prove: GibbsProveSchema.nullish(),
  activeAutopsyId: z.string().max(60).nullable().default(null),
  revealedClueCount: z.number().int().min(0).max(10).default(0),
  autopsyDiagnosed: z.boolean().default(false),
  autopsySolved: z.boolean().default(false),
  walkthroughStep: WalkthroughStepSchema.optional(),
  cinemaMode: z.boolean().optional(),
});

export const FlashGibbsRequestSchema = z.object({
  equipment: z.literal('flash-drum'),
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(6000) }))
    .min(1)
    .max(20),
  context: FlashGibbsUiContextSchema,
});

export type FlashGibbsUiContext = z.infer<typeof FlashGibbsUiContextSchema>;
export type FlashGibbsRequest = z.infer<typeof FlashGibbsRequestSchema>;

export type FlashGibbsClientAction =
  | LabStageAction
  | {
      kind: 'update_flash_controls';
      narration: string;
      nextInput: FlashInput;
      prevInput: FlashInput;
      pinBaselineFirst?: boolean;
      summaryText: string;
    }
  | {
      kind: 'flash_view';
      narration: string;
      mode?: 'guide' | 'lab' | 'autopsy' | 'quiz';
      cameraPreset?: (typeof FLASH_CAMERA_PRESETS)[number];
      selectPartId?: string | null;
      shellMode?: 'assembled' | 'cutaway' | 'glass';
      colorMode?: (typeof COLOR_MODES_3D)[number];
      workbenchTab?: (typeof FLASH_WORKBENCH_TABS)[number];
      explode?: number;
      flowPath?: boolean;
      heatPath?: boolean;
      isolate?: boolean;
      ghost?: boolean;
      pidTags?: boolean;
      drawerOpen?: boolean;
      inspectorOpen?: boolean;
      cinemaMode?: boolean;
      viewingBaseline?: boolean;
    }
  | {
      kind: 'compare_flash_baseline';
      narration: string;
      deltaSummary: string;
    };

export interface FlashGibbsCheckCard {
  prompt: string;
  options: Array<{ id: 'a' | 'b' | 'c'; label: string }>;
  correctOptionId: 'a' | 'b' | 'c';
  explanation: string;
  focusPartId?: string;
}

export type FlashGibbsStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'action'; action: FlashGibbsClientAction }
  | { type: 'delta'; text: string }
  | { type: 'quiz_card'; card: FlashGibbsCheckCard }
  | { type: 'citations'; provenanceIds: string[]; partIds: string[] }
  | GibbsGroundingEvent
  | { type: 'done'; modelUsed: string }
  | { type: 'error'; message: string };

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

const r1 = (v: number) => Number(v.toFixed(1));
const r2 = (v: number) => Number(v.toFixed(2));
const r3 = (v: number) => Number(v.toFixed(3));

export function summarizeSolvedFlash(r: FlashResult) {
  return {
    regime: r.core.regime,
    drumPressureBar: r3(r.actualPressureBar),
    drumTempC: r1(r.core.tempC),
    feedTempC: r1(r.inputs.feedTempC),
    flashCoolingC: r1(r.flashCoolingC),
    feedBubblePressureBar: r3(r.feedBubblePressureBar),
    vapourMolPct: r2(r.vapourMolPct),
    vapourKgH: Math.round(r.vapourKgH),
    liquidKgH: Math.round(r.liquidKgH),
    poRecoveryPct: r1(r.poRecoveryPct),
    meohToVapourPct: r1(r.meohToVapourPct),
    poToColumnKgH: Math.round(r.poToColumnKgH),
    vapourMolFractions: { po: r3(r.core.y.po), meoh: r3(r.core.y.meoh), h2o: r3(r.core.y.h2o), pg: r3(r.core.y.pg) },
    kValues: { po: r2(r.core.k.po), meoh: r2(r.core.k.meoh), h2o: r2(r.core.k.h2o), pg: Number(r.core.k.pg.toPrecision(2)) },
    vapourVelocityMs: r2(r.vapourVelocityMs),
    allowableVelocityMs: r2(r.vMaxMs),
    loadPct: Math.round(r.loadFrac * 100),
    minDiameterM: r2(r.minDiameterM),
    inletMomentumPa: Math.round(r.inletMomentumPa),
    inletMomentumLimitPa: r.inletMomentumLimitPa,
    entrainedKgH: r1(r.entrainedKgH),
    demisterEfficiencyPct: r1(r.demisterEfficiency * 100),
    carryOverKgH: r2(r.carryOverKgH),
    pgLossKgH: r2(r.pgLossKgH),
    meshDpMbar: r2(r.meshDpMbar),
    frothTopM: r2(r.frothTopM),
    levelPct: Math.round(r.levelPct),
    residenceMin: r1(r.residenceMin),
    pv105OpeningPct: Math.round(r.pv105OpeningPct),
    lv105OpeningPct: Math.round(r.lv105OpeningPct),
    p101NpshaM: r2(r.npshaM),
    p101NpshrM: r2(r.npshrM),
    p101NpshMarginRatio: r2(r.npshMarginRatio),
    warnings: r.warnings.map((w) => `${w.severity}: ${w.message}`),
  };
}

export function buildFlashGibbsSystemPrompt(ctx: FlashGibbsUiContext, solved: FlashResult, userQuery = ''): string {
  const activeAutopsy = ctx.activeAutopsyId ? autopsyCatalog.cases.find((c) => c.id === ctx.activeAutopsyId) ?? null : null;
  const rag = retrieveFlashContext({
    query: userQuery,
    selectedPartId: ctx.selectedPartId,
    activeWarnings: solved.warnings.map((w) => w.code),
  });

  const sections: string[] = [
    `You are **Gibbs**, ProcessX's engineering tutor for **V-102, the PO vacuum flash drum**. V-102 is a vertical drum, 1.2 m ID by 3.0 m tangent to tangent on a 1.8 m skirt. Cooled reactor effluent S-3 (about 13.5 t/h of water and methanol with propylene glycol and about 1 mol % unreacted propylene oxide) is let down through FV-300 into the drum, held under vacuum by PIC-105 and PV-105 with condenser E-106 and liquid-ring pump VP-106. Vapour S-6 leaves through a mesh pad to PO recovery; liquid S-7 goes through a vortex breaker to column feed pump P-101 and LV-105, on to distillation column T-101. V-102's job is to strip PO before T-101; the limit is 280 kg/h of PO into T-101.

## RULES
1. Never calculate or invent numbers. Every number you say comes from the live snapshot, a tool result or the knowledge notes.
2. When the student asks to see a part, change a control or compare against baseline, call the tool straight away with a one-sentence \`narration\`.
3. Reply in 2 to 4 short spoken sentences (about 35 to 70 words), in plain Unicode (K, β, ρv², m/s, kg/h). Never use LaTeX \`$\` delimiters.`,
    `## LIVE V-102 SNAPSHOT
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
- Controls: ${JSON.stringify(ctx.input)}
- Solved: ${JSON.stringify(summarizeSolvedFlash(solved))}`,
  ];

  if (ctx.mode === 'autopsy' && activeAutopsy) {
    if (ctx.autopsySolved || ctx.autopsyDiagnosed) {
      sections.push(
        `## FAULT CASE (DIAGNOSED)
${activeAutopsy.caseNumber} "${activeAutopsy.title}". Cause: ${activeAutopsy.faultLabel}. ${activeAutopsy.faultDiagnosis} Fix: ${activeAutopsy.recommendedFix}${
          ctx.autopsySolved ? ' The student has confirmed the fix.' : ' Help them make the fix with the controls.'
        }`,
      );
    } else {
      sections.push(
        `## FAULT CASE (ACTIVE: DO NOT SPOIL)
${activeAutopsy.caseNumber} "${activeAutopsy.title}". Symptom: ${activeAutopsy.symptomSummary} Clues seen: ${ctx.revealedClueCount}/${activeAutopsy.clues.length}. Guide the student to read PI-105, TI-105, PV-105, the mesh pad ΔP, the level and the P-101 NPSH. Do not name the fault or the fix, and do not change the controls that would fix it.`,
      );
    }
  }

  if (rag.formatted) sections.push(`## FLASH DRUM KNOWLEDGE\n${rag.formatted}`);
  return sections.join('\n\n');
}

const FLASH_FUNCTION_DECLARATIONS = [
  {
    name: 'update_flash_controls',
    description:
      'Change V-102 operating controls. Use only the arguments the student asked about. Faults (vacuum trip, torn or plugged mesh, no inlet device, foaming) can be set to show their effect.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        pinBaselineFirst: { type: 'BOOLEAN', description: 'Pin the current state as a baseline before changing.' },
        feedFlowKgH: { type: 'NUMBER', description: `S-3 feed, ${L.feedFlowKgH[0]} to ${L.feedFlowKgH[1]} kg/h` },
        feedTempC: { type: 'NUMBER', description: `Feed temperature from E-100, ${L.feedTempC[0]} to ${L.feedTempC[1]} °C` },
        feedPoMolPct: { type: 'NUMBER', description: `Unreacted PO in the feed, ${L.feedPoMolPct[0]} to ${L.feedPoMolPct[1]} mol %` },
        drumPressureBar: { type: 'NUMBER', description: `PIC-105 set point, ${L.drumPressureBar[0]} to ${L.drumPressureBar[1]} bar abs` },
        vacuumOn: { type: 'BOOLEAN', description: 'Vacuum system running' },
        levelSetPct: { type: 'NUMBER', description: `LIC-105 set point, ${L.levelSetPct[0]} to ${L.levelSetPct[1]} %` },
        drumDiameterM: { type: 'NUMBER', description: `Drum ID for a what-if, ${L.drumDiameterM[0]} to ${L.drumDiameterM[1]} m` },
        demister: { type: 'STRING', description: 'mesh, plugged, damaged or none' },
        inletDevice: { type: 'STRING', description: 'vane or none' },
        foamingPct: { type: 'NUMBER', description: 'Foaming tendency 0 to 100 %' },
        resetToDesign: { type: 'BOOLEAN', description: 'Start from the design point before applying the other changes.' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'set_flash_view',
    description:
      'Operate the V-102 interface: move the 3D camera, select/isolate/ghost a part, change shell or colour view, toggle flow/heat/P&ID tags, take the drum apart, open/close workbench or inspector, toggle Full View or baseline comparison, or switch mode (guide/lab/autopsy/quiz).',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        mode: { type: 'STRING', description: MODE_IDS_FOR_GIBBS },
        cameraPreset: { type: 'STRING', description: FLASH_CAMERA_PRESETS.join(', ') },
        selectPartId: { type: 'STRING', description: `${FLASH_PART_IDS.join(', ')}, or none to clear` },
        shellMode: { type: 'STRING', description: 'assembled, cutaway or glass' },
        colorMode: { type: 'STRING', description: 'realistic, temperature or load' },
        workbenchTab: { type: 'STRING', description: FLASH_WORKBENCH_TABS.join(', ') },
        explode: { type: 'NUMBER', description: 'Teardown 0 (assembled) to 1 (head off, mesh pad and vane inlet out)' },
        flowPath: { type: 'BOOLEAN', description: 'Show the vapour and droplet particles' },
        heatPath: { type: 'BOOLEAN', description: 'Show heat/energy markers' },
        isolate: { type: 'BOOLEAN', description: 'Isolate the selected part' },
        ghost: { type: 'BOOLEAN', description: 'Ghost surrounding steel around the selected part' },
        pidTags: { type: 'BOOLEAN', description: 'Show P&ID unit tags' },
        drawerOpen: { type: 'BOOLEAN', description: 'Open or close the Workbench drawer' },
        inspectorOpen: { type: 'BOOLEAN', description: 'Open or close the part Inspector' },
        cinemaMode: { type: 'BOOLEAN', description: 'Toggle Full Stage (cinema) view' },
        viewingBaseline: { type: 'BOOLEAN', description: 'Toggle viewing the pinned baseline' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'compare_flash_baseline',
    description: 'Compare the current V-102 state with the pinned baseline.',
    parameters: { type: 'OBJECT', properties: { narration: { type: 'STRING' } }, required: ['narration'] },
  },
  {
    name: 'lookup_flash_knowledge',
    description: 'Retrieve flash drum knowledge notes (equilibrium, adiabatic cooling, Souders–Brown, mesh pads and inlets, foam, level and NPSH).',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] },
  },
  {
    name: 'ask_check_question',
    description: 'Show the student a 3-option check card about cause and effect on V-102. At most once per reply, after explaining a why or how.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' },
        optionA: { type: 'STRING' },
        optionB: { type: 'STRING' },
        optionC: { type: 'STRING' },
        correctOption: { type: 'STRING', description: 'a, b or c' },
        explanation: { type: 'STRING' },
        focusPartId: { type: 'STRING', description: FLASH_PART_IDS.join(', ') },
      },
      required: ['prompt', 'optionA', 'optionB', 'optionC', 'correctOption', 'explanation'],
    },
  },
];

interface FlashToolState {
  ctx: FlashGibbsUiContext;
  workingInput: FlashInput;
  touchedParts: string[];
  touchedTopics: string[];
}

const isPartId = (v: unknown): v is string => typeof v === 'string' && (FLASH_PART_IDS as readonly string[]).includes(v);

export function sanitizeFlashPatch(base: FlashInput, args: Record<string, unknown>): FlashInput {
  const next: FlashInput = args.resetToDesign === true ? { ...BASELINE_FLASH_INPUT } : { ...base };
  const num = (k: string) => (typeof args[k] === 'number' && Number.isFinite(args[k]) ? (args[k] as number) : undefined);
  const set = (k: keyof typeof L, digits: number) => {
    const v = num(k);
    if (v === undefined) return;
    (next as unknown as Record<string, number>)[k] = Number(clamp(v, L[k][0], L[k][1]).toFixed(digits));
  };
  set('feedFlowKgH', 0);
  set('feedTempC', 1);
  set('feedPoMolPct', 2);
  set('drumPressureBar', 3);
  set('levelSetPct', 0);
  set('drumDiameterM', 2);
  set('foamingPct', 0);
  if (typeof args.vacuumOn === 'boolean') next.vacuumOn = args.vacuumOn;
  if (args.demister === 'mesh' || args.demister === 'plugged' || args.demister === 'damaged' || args.demister === 'none') next.demister = args.demister;
  if (args.inletDevice === 'vane' || args.inletDevice === 'none') next.inletDevice = args.inletDevice;
  return next;
}

export function executeFlashToolCall(
  name: string,
  args: Record<string, unknown>,
  state: FlashToolState,
  emit: (ev: FlashGibbsStreamEvent) => void,
): Record<string, unknown> {
  if (name === 'lookup_flash_knowledge') {
    const topics = retrieveFlashTopics(typeof args.query === 'string' ? args.query : '', 2);
    state.touchedTopics.push(...topics.map((t) => t.id));
    return { notes: topics.map((t) => ({ id: t.id, title: t.title, body: t.body })) };
  }

  if (name === 'ask_check_question') {
    const correctOptionId = args.correctOption === 'a' || args.correctOption === 'b' || args.correctOption === 'c' ? args.correctOption : 'b';
    const card: FlashGibbsCheckCard = {
      prompt: String(args.prompt ?? 'Quick check'),
      options: [
        { id: 'a', label: String(args.optionA ?? 'Option A') },
        { id: 'b', label: String(args.optionB ?? 'Option B') },
        { id: 'c', label: String(args.optionC ?? 'Option C') },
      ],
      correctOptionId,
      explanation: String(args.explanation ?? ''),
      ...(isPartId(args.focusPartId) ? { focusPartId: args.focusPartId } : {}),
    };
    emit({ type: 'quiz_card', card });
    return { shown: true };
  }

  const narration = typeof args.narration === 'string' && args.narration.trim() ? args.narration.trim() : 'Updating V-102.';

  if (name === 'set_flash_view') {
    const mode =
      args.mode === 'guide' || args.mode === 'lab' || args.mode === 'autopsy' || args.mode === 'quiz'
        ? args.mode
        : undefined;
    const preset = (FLASH_CAMERA_PRESETS as readonly string[]).includes(String(args.cameraPreset))
      ? (args.cameraPreset as (typeof FLASH_CAMERA_PRESETS)[number])
      : undefined;
    let part: string | null | undefined;
    if (typeof args.selectPartId === 'string') {
      const tr = args.selectPartId.trim();
      part = !tr || tr.toLowerCase() === 'none' ? null : isPartId(tr) ? tr : undefined;
      if (part) state.touchedParts.push(part);
    }
    const shell = args.shellMode === 'assembled' || args.shellMode === 'cutaway' || args.shellMode === 'glass' ? args.shellMode : undefined;
    const color = (COLOR_MODES_3D as readonly string[]).includes(String(args.colorMode))
      ? (args.colorMode as (typeof COLOR_MODES_3D)[number])
      : undefined;
    const tab = (FLASH_WORKBENCH_TABS as readonly string[]).includes(String(args.workbenchTab))
      ? (args.workbenchTab as (typeof FLASH_WORKBENCH_TABS)[number])
      : undefined;
    const explode = typeof args.explode === 'number' && Number.isFinite(args.explode) ? clamp(args.explode, 0, 1) : undefined;
    emit({
      type: 'action',
      action: {
        kind: 'flash_view',
        narration,
        ...(mode ? { mode } : {}),
        cameraPreset: preset,
        ...(part !== undefined ? { selectPartId: part } : {}),
        shellMode: shell,
        colorMode: color,
        workbenchTab: tab,
        explode,
        flowPath: typeof args.flowPath === 'boolean' ? args.flowPath : undefined,
        heatPath: typeof args.heatPath === 'boolean' ? args.heatPath : undefined,
        isolate: typeof args.isolate === 'boolean' ? args.isolate : undefined,
        ghost: typeof args.ghost === 'boolean' ? args.ghost : undefined,
        pidTags: typeof args.pidTags === 'boolean' ? args.pidTags : undefined,
        drawerOpen: typeof args.drawerOpen === 'boolean' ? args.drawerOpen : undefined,
        inspectorOpen: typeof args.inspectorOpen === 'boolean' ? args.inspectorOpen : undefined,
        cinemaMode: typeof args.cinemaMode === 'boolean' ? args.cinemaMode : undefined,
        viewingBaseline: typeof args.viewingBaseline === 'boolean' ? args.viewingBaseline : undefined,
      },
    });
    return { ok: true, selectedPartId: part ?? null };
  }

  if (name === 'update_flash_controls') {
    const prev = state.workingInput;
    const next = sanitizeFlashPatch(prev, args);
    state.workingInput = next;
    const solved = solveFlash(next);
    emit({
      type: 'action',
      action: {
        kind: 'update_flash_controls',
        narration,
        nextInput: next,
        prevInput: prev,
        pinBaselineFirst: Boolean(args.pinBaselineFirst),
        summaryText: `${solved.actualPressureBar.toFixed(2)} bar, ${solved.core.tempC.toFixed(1)} °C · PO off ${solved.poRecoveryPct.toFixed(0)} % · PO to T-101 ${Math.round(solved.poToColumnKgH)} kg/h · load ${(solved.loadFrac * 100).toFixed(0)} %`,
      },
    });
    return summarizeSolvedFlash(solved);
  }

  const curr = solveFlash(state.workingInput);
  const base = state.ctx.baselineInput ? solveFlash(state.ctx.baselineInput) : null;
  const deltaSummary = base
    ? `ΔPO to T-101 ${(curr.poToColumnKgH - base.poToColumnKgH).toFixed(0)} kg/h, ΔPO recovery ${(curr.poRecoveryPct - base.poRecoveryPct).toFixed(1)} pts, ΔMeOH overhead ${(curr.meohToVapourPct - base.meohToVapourPct).toFixed(1)} pts, Δload ${((curr.loadFrac - base.loadFrac) * 100).toFixed(0)} pts, Δcarry-over ${(curr.carryOverKgH - base.carryOverKgH).toFixed(1)} kg/h`
    : `No baseline pinned. Now ${curr.actualPressureBar.toFixed(2)} bar, ${curr.core.tempC.toFixed(1)} °C, ${Math.round(curr.poToColumnKgH)} kg/h of PO to T-101.`;
  emit({ type: 'action', action: { kind: 'compare_flash_baseline', narration, deltaSummary } });
  return { current: summarizeSolvedFlash(curr), baseline: base ? summarizeSolvedFlash(base) : null, deltaSummary };
}

export async function streamFlashGibbsTurn(
  req: FlashGibbsRequest,
  emit: (ev: FlashGibbsStreamEvent) => void,
  signal?: AbortSignal,
  extras: GibbsExtras = {},
): Promise<void> {
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) {
    emit({ type: 'error', message: 'GOOGLE_API_KEY is not configured' });
    return;
  }

  const solvedInitial = solveFlash(req.context.input);
  const state: FlashToolState = {
    ctx: req.context,
    workingInput: { ...req.context.input },
    touchedParts: [],
    touchedTopics: [],
  };

  const recent = req.messages.slice(-8);
  const userTurns = recent.filter((m) => m.role === 'user').map((m) => m.content);
  const lastUserMsg = userTurns[userTurns.length - 1] ?? '';
  const rag = retrieveFlashContext({
    query: lastUserMsg,
    selectedPartId: req.context.selectedPartId,
    activeWarnings: solvedInitial.warnings.map((w) => w.code),
  });
  const systemPrompt = composeGibbsSystemPrompt(
    `${buildFlashGibbsSystemPrompt(req.context, solvedInitial, lastUserMsg)}\n\n${labGibbsRules(req.context.walkthroughStep)}`,
    extras.learner,
    req.context.probes,
    extras.talking,
    req.context.prove,
  );

  const contents: GeminiContent[] = recent.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const paused = Boolean(req.context.walkthroughStep);
  const gate = { allowTry: canRunTryTool(recent, paused), paused, proving: Boolean(req.context.prove?.open) };
  const partIds = new Set<string>(FLASH_PART_IDS);

  const turn = await runGibbsTurn({
    apiKey,
    models: selectGibbsModels(),
    systemPrompt,
    contents,
    functionDeclarations: [...FLASH_FUNCTION_DECLARATIONS, ...labStageDeclarations(FLASH_OVERVIEW)],
    executeTool: (name, args) =>
      refuseLabTool(name, args, gate) ??
      runLabStageTool(FLASH_OVERVIEW, partIds, solveFlash(state.workingInput), name, args, (action) => emit({ type: 'action', action })) ??
      executeFlashToolCall(name, args, state, emit),
    statusForTool: labStatusLabel,
    onStatus: (text) => emit({ type: 'status', text }),
    groundingText: userTurns.join('\n'),
    getReceiptSources: (): ReceiptSource[] => {
      const s = solveFlash(state.workingInput);
      return [
        { label: 'V-102 drum pressure', value: s.actualPressureBar, display: `${s.actualPressureBar.toFixed(2)} bar` },
        { label: 'V-102 flash temperature', value: s.core.tempC, display: `${s.core.tempC.toFixed(1)} °C` },
        { label: 'V-102 PO overhead recovery', value: s.poRecoveryPct, display: `${s.poRecoveryPct.toFixed(0)}%` },
        { label: 'V-102 PO sent to T-101', value: s.poToColumnKgH, display: `${Math.round(s.poToColumnKgH)} kg/h` },
      ];
    },
    fallbackText: () => {
      const s = solveFlash(state.workingInput);
      return `I lost my thread there. Right now the flash drum holds ${s.actualPressureBar.toFixed(2)} bar and ${s.core.tempC.toFixed(1)} °C, and sends ${s.poRecoveryPct.toFixed(0)}% of the propylene oxide overhead. Ask me that again?`;
    },
    signal,
  });
  if ('error' in turn) {
    if (!signal?.aborted) emit({ type: 'error', message: turn.error });
    return;
  }

  emitTextProgressively(turn.text, (text) => emit({ type: 'delta', text }));
  emit(groundingEvent(turn));

  const parts = [...new Set(state.touchedParts)];
  if (parts.length === 0 && req.context.selectedPartId && isPartId(req.context.selectedPartId)) parts.push(req.context.selectedPartId);
  const topics = [...new Set([...state.touchedTopics, ...rag.relevantTopicIds])];
  const provenanceIds = [...new Set(topics.flatMap((t) => TOPIC_PROVENANCE[t] ?? []))];
  emit({ type: 'citations', provenanceIds: provenanceIds.slice(0, 3), partIds: parts.slice(0, 3) });
  emit({ type: 'done', modelUsed: turn.modelUsed });
}
