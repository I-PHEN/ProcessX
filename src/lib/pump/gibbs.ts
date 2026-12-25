import { z } from 'zod';
import autopsyCatalogJson from '@/data/pump/autopsy-cases.json';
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
import { PUMP_OVERVIEW } from '@/data/pump/overview';
import { COLOR_MODES_3D } from '@/lib/three/types';
import { retrievePumpContext, retrievePumpTopics } from './rag';
import { BASELINE_PUMP_INPUT, type PumpAutopsyCatalog, type PumpInput, type PumpResult } from './schema';
import { PUMP_D_MAX_MM, PUMP_D_MIN_MM, PUMP_SPEED_MAX_RPM, PUMP_SPEED_MIN_RPM, solvePump } from './solver';

const autopsyCatalog = autopsyCatalogJson as PumpAutopsyCatalog;

export const PUMP_GIBBS_MODELS = selectGibbsModels();

export const PUMP_PART_IDS = [
  'casing',
  'impeller',
  'wear_rings',
  'mech_seal',
  'bearing_frame',
  'coupling',
  'motor',
  'vfd',
  'baseplate',
  't100',
  'suction_line',
  'discharge_line',
  'strainer',
  'hv101',
  'pi101',
  'pi102',
  'check_valve',
  'fv100',
  'ft100',
  'p100b',
] as const;

export const PUMP_CAMERA_PRESETS = ['overview', 'impeller', 'suction', 'outlet', 'discharge', 'drive'] as const;
export const PUMP_WORKBENCH_TABS = ['operate', 'curves', 'energy', 'provenance'] as const;

/** Which sources back each knowledge note, so citations open the right entries. */
const TOPIC_PROVENANCE: Record<string, string[]> = {
  pump_curve_system: ['api_610', 'darcy_swamee'],
  npsh_cavitation: ['hi_9_6_1', 'water_props'],
  affinity_energy: ['affinity_laws', 'doe_pumping'],
  low_flow: ['stepanoff_radial', 'iso_10816'],
  faults_mechanical: ['gulich_pumps', 'murakami_gas'],
};

export const PumpInputSchema = z.object({
  speedRpm: z.number().min(0).max(4000),
  impellerDiaMm: z.number().min(150).max(230),
  valveOpeningPct: z.number().min(0).max(100),
  suctionValveOpeningPct: z.number().min(0).max(100),
  tankLevelM: z.number().min(-10).max(20),
  tankPressureKPa: z.number().min(1).max(1000),
  liquidTempC: z.number().min(0).max(150),
  destPressureBarG: z.number().min(-1).max(20),
  staticLiftM: z.number().min(-10).max(60),
  strainerBlockagePct: z.number().min(0).max(100),
  wearRingClearanceMm: z.number().min(0).max(5),
  gasVolPct: z.number().min(0).max(30),
  reverseRotation: z.boolean(),
  pumpsRunning: z.union([z.literal(1), z.literal(2)]),
  dutyPump: z.enum(['A', 'B']).optional(),
});

export const PumpGibbsUiContextSchema = z.object({
  mode: z.enum(['guide', 'lab', 'autopsy', 'quiz']),
  workbenchTab: z.enum(PUMP_WORKBENCH_TABS),
  drawerOpen: z.boolean(),
  inspectorOpen: z.boolean(),
  input: PumpInputSchema,
  baselineInput: PumpInputSchema.nullable(),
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
  physicsAudio: GibbsPhysicsAudioSchema.optional(),
});

export const PumpGibbsRequestSchema = z.object({
  equipment: z.literal('pump'),
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(6000) }))
    .min(1)
    .max(20),
  context: PumpGibbsUiContextSchema,
});

export type PumpGibbsUiContext = z.infer<typeof PumpGibbsUiContextSchema>;
export type PumpGibbsRequest = z.infer<typeof PumpGibbsRequestSchema>;

export type PumpGibbsClientAction =
  | LabStageAction
  | {
      kind: 'update_pump_controls';
      narration: string;
      nextInput: PumpInput;
      prevInput: PumpInput;
      pinBaselineFirst?: boolean;
      summaryText: string;
    }
  | {
      kind: 'pump_view';
      narration: string;
      mode?: 'guide' | 'lab' | 'autopsy' | 'quiz';
      cameraPreset?: (typeof PUMP_CAMERA_PRESETS)[number];
      selectPartId?: string | null;
      shellMode?: 'assembled' | 'cutaway' | 'glass';
      colorMode?: (typeof COLOR_MODES_3D)[number];
      workbenchTab?: (typeof PUMP_WORKBENCH_TABS)[number];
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
      physicsAudioEnabled?: boolean;
    }
  | {
      kind: 'compare_pump_baseline';
      narration: string;
      deltaSummary: string;
    };

export interface PumpGibbsCheckCard {
  prompt: string;
  options: Array<{ id: 'a' | 'b' | 'c'; label: string }>;
  correctOptionId: 'a' | 'b' | 'c';
  explanation: string;
  focusPartId?: string;
}

export type PumpGibbsStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'action'; action: PumpGibbsClientAction }
  | { type: 'delta'; text: string }
  | { type: 'quiz_card'; card: PumpGibbsCheckCard }
  | { type: 'citations'; provenanceIds: string[]; partIds: string[] }
  | GibbsGroundingEvent
  | { type: 'done'; modelUsed: string }
  | { type: 'error'; message: string };

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

const r1 = (v: number) => Number(v.toFixed(1));
const r2 = (v: number) => Number(v.toFixed(2));

export function summarizeSolvedPump(r: PumpResult) {
  return {
    flowM3h: r1(r.flowM3h),
    flowPerPumpM3h: r1(r.flowPerPumpM3h),
    headM: r1(r.headM),
    bepFlowPerPumpM3h: r1(r.bepFlowM3h),
    percentOfBep: Math.round(r.bepRatio * 100),
    region: r.region,
    preferredRangePerPumpM3h: [r1(r.porM3h[0]), r1(r.porM3h[1])],
    minContinuousFlowPerPumpM3h: r1(r.mcsfM3h),
    shutoffHeadM: r1(r.shutoffHeadM),
    pumpEfficiencyPct: r1(r.efficiencyPct),
    efficiencyLostToFaultsPts: r1(r.efficiencyLossPts),
    hydraulicKW: r2(r.hydraulicPowerKW),
    shaftKW: r2(r.shaftPowerKW),
    electricalKW: r2(r.electricalPowerKW),
    motorLoadPct: Math.round(r.motorLoadPct),
    motorCurrentA: r1(r.motorCurrentA),
    valveLossKW: r2(r.valveLossKW),
    valveDpBar: r2(r.valveDpBar),
    annualEnergyMWh: r1(r.annualEnergyMWh),
    annualCostUsd: Math.round(r.annualCostUsd),
    vfdAlternative: r.vfdAlternative
      ? {
          feasible: r.vfdAlternative.feasible,
          speedRpm: Math.round(r.vfdAlternative.speedRpm),
          electricalKW: r2(r.vfdAlternative.electricalPowerKW),
          savingKW: r2(r.vfdAlternative.savingKW),
        }
      : null,
    npshaM: r1(r.npshaM),
    npshrM: r1(r.npshrM),
    npshMarginRatio: r2(r.npshMarginRatio),
    cavitation: r.cavitation,
    vapourPressureKPa: r2(r.vapourPressureKPa),
    suctionPressureBarG: r2(r.suctionPressureBarG),
    dischargePressureBarG: r2(r.dischargePressureBarG),
    strainerDpKPa: r1(r.strainerDpKPa),
    suctionVelocityMs: r2(r.suctionVelocityMs),
    dischargeVelocityMs: r2(r.dischargeVelocityMs),
    extraLeakageM3h: r2(r.extraLeakageM3h),
    radialLoadN: Math.round(r.radialLoadN),
    vibrationMmS: r1(r.vibrationMmS),
    vibrationZone: r.vibrationZone,
    temperatureRiseC: r2(r.temperatureRiseC),
    deadheadMinutesToFlash: r.deadheadMinutesToFlash === null ? null : r1(r.deadheadMinutesToFlash),
    specificSpeedNq: r1(r.specificSpeedNq),
    warnings: r.warnings.map((w) => `${w.severity}: ${w.message}`),
  };
}

export function buildPumpGibbsSystemPrompt(ctx: PumpGibbsUiContext, solved: PumpResult, userQuery = ''): string {
  const activeAutopsy = ctx.activeAutopsyId ? autopsyCatalog.cases.find((c) => c.id === ctx.activeAutopsyId) ?? null : null;
  const rag = retrievePumpContext({
    query: userQuery,
    selectedPartId: ctx.selectedPartId,
    activeWarnings: solved.warnings.map((w) => w.code),
  });

  const sections: string[] = [
    `You are **Gibbs**, ProcessX's engineering tutor for the **P-100 feed pump skid**: an ISO 2858 40-200 end-suction centrifugal pump (P-100A, with standby P-100B) on a 7.5 kW IE3 motor and VFD. It draws water-like feed from tank T-100 through a 3" line, gate valve HV-101 and basket strainer Y-100, and pushes it through check valve NRV-100, flow control valve FV-100 and magmeter FT-100 up to reactor R-100, which needs at least 13.5 m³/h.

## RULES
1. Never calculate or invent numbers. Every number you say comes from the live snapshot, a tool result or the knowledge notes.
2. When the student asks to see a part, change a control or compare against baseline, call the tool straight away with a one-sentence \`narration\`.
3. Reply in 2 to 4 short spoken sentences (about 35 to 70 words), in plain Unicode (NPSHa, Q, H, η, m³/h). Never use LaTeX \`$\` delimiters.`,
    `## LIVE P-100 SNAPSHOT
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
- Controls: ${JSON.stringify(ctx.input)}
- Solved: ${JSON.stringify(summarizeSolvedPump(solved))}`,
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
${activeAutopsy.caseNumber} "${activeAutopsy.title}". Symptom: ${activeAutopsy.symptomSummary} Clues seen: ${ctx.revealedClueCount}/${activeAutopsy.clues.length}. Guide the student to read the gauges, the curves and the NPSH margin. Do not name the fault or the fix, and do not change the controls that would fix it.`,
      );
    }
  }

  if (rag.formatted) sections.push(`## PUMP KNOWLEDGE\n${rag.formatted}`);
  return sections.join('\n\n');
}

const PUMP_FUNCTION_DECLARATIONS = [
  {
    name: 'update_pump_controls',
    description:
      'Change P-100 operating controls. Use only the arguments the student asked about. Faults (strainer, wear rings, gas, reverse rotation) can be set to show their effect.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        pinBaselineFirst: { type: 'BOOLEAN', description: 'Pin the current state as a baseline before changing.' },
        speedRpm: { type: 'NUMBER', description: `VFD speed, ${PUMP_SPEED_MIN_RPM} to ${PUMP_SPEED_MAX_RPM} rpm` },
        impellerDiaMm: { type: 'NUMBER', description: `${PUMP_D_MIN_MM} to ${PUMP_D_MAX_MM} mm` },
        valveOpeningPct: { type: 'NUMBER', description: 'FV-100 opening, 0 to 100 %' },
        suctionValveOpeningPct: { type: 'NUMBER', description: 'HV-101 opening, 2 to 100 %' },
        tankLevelM: { type: 'NUMBER', description: 'T-100 level above pump centreline, -4 to 8 m' },
        tankPressureKPa: { type: 'NUMBER', description: 'T-100 gas space, 40 to 300 kPa abs' },
        liquidTempC: { type: 'NUMBER', description: '5 to 95 °C' },
        destPressureBarG: { type: 'NUMBER', description: 'R-100 pressure, 0 to 4 barg' },
        staticLiftM: { type: 'NUMBER', description: '0 to 25 m' },
        strainerBlockagePct: { type: 'NUMBER', description: '0 to 97 %' },
        wearRingClearanceMm: { type: 'NUMBER', description: '0.3 to 1.5 mm' },
        gasVolPct: { type: 'NUMBER', description: '0 to 12 %' },
        reverseRotation: { type: 'BOOLEAN' },
        pumpsRunning: { type: 'NUMBER', description: '1 or 2' },
        dutyPump: { type: 'STRING', description: 'Which pump runs when only one does: A, or B (the spare)' },
        resetToDesign: { type: 'BOOLEAN', description: 'Start from the design point before applying the other changes.' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'set_pump_view',
    description:
      'Operate the P-100 interface: move the 3D camera, select/isolate/ghost a part, change shell or colour view, toggle flow/heat/P&ID tags, take the pump apart, open/close workbench or inspector, toggle Full View or baseline comparison, switch mode (guide/lab/autopsy/quiz), or turn live physics audio (motor hum & cavitation gravel) on or off.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        mode: { type: 'STRING', description: MODE_IDS_FOR_GIBBS },
        cameraPreset: { type: 'STRING', description: PUMP_CAMERA_PRESETS.join(', ') },
        selectPartId: { type: 'STRING', description: `${PUMP_PART_IDS.join(', ')}, or none to clear` },
        shellMode: { type: 'STRING', description: 'assembled, cutaway or glass' },
        colorMode: { type: 'STRING', description: 'realistic, pressure or npsh' },
        workbenchTab: { type: 'STRING', description: PUMP_WORKBENCH_TABS.join(', ') },
        explode: { type: 'NUMBER', description: 'Teardown 0 (assembled) to 1 (fully apart)' },
        flowPath: { type: 'BOOLEAN', description: 'Show the flow particles' },
        heatPath: { type: 'BOOLEAN', description: 'Show heat/energy markers' },
        isolate: { type: 'BOOLEAN', description: 'Isolate the selected part' },
        ghost: { type: 'BOOLEAN', description: 'Ghost surrounding steel around the selected part' },
        pidTags: { type: 'BOOLEAN', description: 'Show P&ID unit tags' },
        drawerOpen: { type: 'BOOLEAN', description: 'Open or close the Workbench drawer' },
        inspectorOpen: { type: 'BOOLEAN', description: 'Open or close the part Inspector' },
        cinemaMode: { type: 'BOOLEAN', description: 'Toggle Full Stage (cinema) view' },
        viewingBaseline: { type: 'BOOLEAN', description: 'Toggle viewing the pinned baseline' },
        physicsAudioEnabled: { type: 'BOOLEAN', description: 'Turn live synthesized pump & cavitation audio on (true) or off (false)' },
      },
      required: ['narration'],
    },
  },
  {
    name: 'compare_pump_baseline',
    description: 'Compare the current P-100 state with the pinned baseline.',
    parameters: { type: 'OBJECT', properties: { narration: { type: 'STRING' } }, required: ['narration'] },
  },
  {
    name: 'lookup_pump_knowledge',
    description: 'Retrieve pump knowledge notes (curves, NPSH, affinity laws, low-flow damage, mechanical faults).',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] },
  },
  {
    name: 'ask_check_question',
    description: 'Show the student a 3-option check card about cause and effect on P-100. At most once per reply, after explaining a why or how.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' },
        optionA: { type: 'STRING' },
        optionB: { type: 'STRING' },
        optionC: { type: 'STRING' },
        correctOption: { type: 'STRING', description: 'a, b or c' },
        explanation: { type: 'STRING' },
        focusPartId: { type: 'STRING', description: PUMP_PART_IDS.join(', ') },
      },
      required: ['prompt', 'optionA', 'optionB', 'optionC', 'correctOption', 'explanation'],
    },
  },
];

interface PumpToolState {
  ctx: PumpGibbsUiContext;
  workingInput: PumpInput;
  touchedParts: string[];
  touchedTopics: string[];
}

const isPartId = (v: unknown): v is string => typeof v === 'string' && (PUMP_PART_IDS as readonly string[]).includes(v);

export function sanitizePumpPatch(base: PumpInput, args: Record<string, unknown>): PumpInput {
  const next: PumpInput = args.resetToDesign === true ? { ...BASELINE_PUMP_INPUT } : { ...base };
  const num = (k: string) => (typeof args[k] === 'number' && Number.isFinite(args[k]) ? (args[k] as number) : undefined);
  const set = (k: keyof PumpInput, lo: number, hi: number, round = false) => {
    const v = num(k);
    if (v === undefined) return;
    const c = clamp(v, lo, hi);
    (next as unknown as Record<string, number>)[k] = round ? Math.round(c) : c;
  };
  set('speedRpm', PUMP_SPEED_MIN_RPM, PUMP_SPEED_MAX_RPM, true);
  set('impellerDiaMm', PUMP_D_MIN_MM, PUMP_D_MAX_MM, true);
  set('valveOpeningPct', 0, 100, true);
  set('suctionValveOpeningPct', 2, 100, true);
  set('tankLevelM', -4, 8);
  set('tankPressureKPa', 40, 300, true);
  set('liquidTempC', 5, 95, true);
  set('destPressureBarG', 0, 4);
  set('staticLiftM', 0, 25);
  set('strainerBlockagePct', 0, 97, true);
  set('wearRingClearanceMm', 0.3, 1.5);
  set('gasVolPct', 0, 12);
  if (typeof args.reverseRotation === 'boolean') next.reverseRotation = args.reverseRotation;
  const pr = num('pumpsRunning');
  if (pr !== undefined) next.pumpsRunning = pr >= 1.5 ? 2 : 1;
  if (args.dutyPump === 'A' || args.dutyPump === 'B') {
    next.dutyPump = args.dutyPump;
    if (pr === undefined) next.pumpsRunning = 1;
  }
  return next;
}

export function executePumpToolCall(
  name: string,
  args: Record<string, unknown>,
  state: PumpToolState,
  emit: (ev: PumpGibbsStreamEvent) => void,
): Record<string, unknown> {
  if (name === 'lookup_pump_knowledge') {
    const topics = retrievePumpTopics(typeof args.query === 'string' ? args.query : '', 2);
    state.touchedTopics.push(...topics.map((t) => t.id));
    return { notes: topics.map((t) => ({ id: t.id, title: t.title, body: t.body })) };
  }

  if (name === 'ask_check_question') {
    const correctOptionId = args.correctOption === 'a' || args.correctOption === 'b' || args.correctOption === 'c' ? args.correctOption : 'b';
    const card: PumpGibbsCheckCard = {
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

  const narration = typeof args.narration === 'string' && args.narration.trim() ? args.narration.trim() : 'Updating P-100.';

  if (name === 'set_pump_view') {
    const mode =
      args.mode === 'guide' || args.mode === 'lab' || args.mode === 'autopsy' || args.mode === 'quiz'
        ? args.mode
        : undefined;
    const preset = (PUMP_CAMERA_PRESETS as readonly string[]).includes(String(args.cameraPreset))
      ? (args.cameraPreset as (typeof PUMP_CAMERA_PRESETS)[number])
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
    const tab = (PUMP_WORKBENCH_TABS as readonly string[]).includes(String(args.workbenchTab))
      ? (args.workbenchTab as (typeof PUMP_WORKBENCH_TABS)[number])
      : undefined;
    const explode = typeof args.explode === 'number' && Number.isFinite(args.explode) ? clamp(args.explode, 0, 1) : undefined;
    emit({
      type: 'action',
      action: {
        kind: 'pump_view',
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
        physicsAudioEnabled: typeof args.physicsAudioEnabled === 'boolean' ? args.physicsAudioEnabled : undefined,
      },
    });
    return {
      ok: true,
      selectedPartId: part ?? null,
      ...(typeof args.physicsAudioEnabled === 'boolean' ? { physicsAudioEnabled: args.physicsAudioEnabled } : {}),
    };
  }

  if (name === 'update_pump_controls') {
    const prev = state.workingInput;
    const next = sanitizePumpPatch(prev, args);
    state.workingInput = next;
    const solved = solvePump(next);
    emit({
      type: 'action',
      action: {
        kind: 'update_pump_controls',
        narration,
        nextInput: next,
        prevInput: prev,
        pinBaselineFirst: Boolean(args.pinBaselineFirst),
        summaryText: `${solved.flowM3h.toFixed(1)} m³/h at ${solved.headM.toFixed(1)} m · NPSH margin ${solved.npshMarginRatio.toFixed(2)}× · ${solved.electricalPowerKW.toFixed(2)} kW`,
      },
    });
    return summarizeSolvedPump(solved);
  }

  const curr = solvePump(state.workingInput);
  const base = state.ctx.baselineInput ? solvePump(state.ctx.baselineInput) : null;
  const deltaSummary = base
    ? `ΔQ ${(curr.flowM3h - base.flowM3h).toFixed(1)} m³/h, ΔH ${(curr.headM - base.headM).toFixed(1)} m, ΔP_el ${(curr.electricalPowerKW - base.electricalPowerKW).toFixed(2)} kW, ΔNPSH margin ${(curr.npshMarginRatio - base.npshMarginRatio).toFixed(2)}`
    : `No baseline pinned. Now ${curr.flowM3h.toFixed(1)} m³/h at ${curr.headM.toFixed(1)} m, ${curr.electricalPowerKW.toFixed(2)} kW.`;
  emit({ type: 'action', action: { kind: 'compare_pump_baseline', narration, deltaSummary } });
  return { current: summarizeSolvedPump(curr), baseline: base ? summarizeSolvedPump(base) : null, deltaSummary };
}

export async function streamPumpGibbsTurn(
  req: PumpGibbsRequest,
  emit: (ev: PumpGibbsStreamEvent) => void,
  signal?: AbortSignal,
  extras: GibbsExtras = {},
): Promise<void> {
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) {
    emit({ type: 'error', message: 'GOOGLE_API_KEY is not configured' });
    return;
  }

  const solvedInitial = solvePump(req.context.input);
  const state: PumpToolState = {
    ctx: req.context,
    workingInput: { ...req.context.input },
    touchedParts: [],
    touchedTopics: [],
  };

  const recent = req.messages.slice(-8);
  const userTurns = recent.filter((m) => m.role === 'user').map((m) => m.content);
  const lastUserMsg = userTurns[userTurns.length - 1] ?? '';
  const rag = retrievePumpContext({
    query: lastUserMsg,
    selectedPartId: req.context.selectedPartId,
    activeWarnings: solvedInitial.warnings.map((w) => w.code),
  });
  const systemPrompt = composeGibbsSystemPrompt(
    `${buildPumpGibbsSystemPrompt(req.context, solvedInitial, lastUserMsg)}\n\n${labGibbsRules(req.context.walkthroughStep)}`,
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
  const partIds = new Set<string>(PUMP_PART_IDS);

  const turn = await runGibbsTurn({
    apiKey,
    models: selectGibbsModels(),
    systemPrompt,
    contents,
    functionDeclarations: [...PUMP_FUNCTION_DECLARATIONS, ...labStageDeclarations(PUMP_OVERVIEW)],
    executeTool: (name, args) =>
      refuseLabTool(name, args, gate) ??
      runLabStageTool(PUMP_OVERVIEW, partIds, solvePump(state.workingInput), name, args, (action) => emit({ type: 'action', action })) ??
      executePumpToolCall(name, args, state, emit),
    statusForTool: labStatusLabel,
    onStatus: (text) => emit({ type: 'status', text }),
    groundingText: userTurns.join('\n'),
    getReceiptSources: (): ReceiptSource[] => {
      const s = solvePump(state.workingInput);
      return [
        { label: 'P-100 volumetric flow', value: s.flowM3h, display: `${s.flowM3h.toFixed(1)} m³/h` },
        { label: 'P-100 developed head', value: s.headM, display: `${s.headM.toFixed(1)} m` },
        { label: 'P-100 NPSH margin ratio', value: s.npshMarginRatio, display: `${s.npshMarginRatio.toFixed(2)}×` },
        { label: 'P-100 electrical power', value: s.electricalPowerKW, display: `${s.electricalPowerKW.toFixed(2)} kW` },
      ];
    },
    fallbackText: () => {
      const s = solvePump(state.workingInput);
      return `I lost my thread there. Right now the pump delivers ${s.flowM3h.toFixed(1)} m³/h at ${s.headM.toFixed(1)} m of head. Ask me that again?`;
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
