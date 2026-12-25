/**
 * UniversalGibbsAdapter: generates a grounded, tool-calling Gibbs handler directly
 * from any MachineBlockSpec with Show/Try/Teach gates, Visible Math Receipt sources,
 * Autopsy anti-spoiler guards, and Failure Envelope / Stress Mode awareness.
 *
 * Strictly pure TypeScript (no React, R3F, or DOM imports).
 */

import { z } from 'zod';
import { MODE_IDS_FOR_GIBBS } from '@/lib/arena/modes';
import type { LabOverview } from '@/lib/arena/labOverview';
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
import {
  labGibbsRules,
  labStageDeclarations,
  labStatusLabel,
  refuseLabTool,
  runLabStageTool,
  WalkthroughStepSchema,
} from '@/lib/gibbs/labStage';
import { composeGibbsSystemPrompt, GibbsProbesSchema, GibbsProveSchema } from '@/lib/gibbs/learner';
import { canRunTryTool } from '@/lib/gibbs/tryGate';
import { COLOR_MODES_3D } from '@/lib/three/types';
import type { FailureEnvelopeReport, MachineBlockSpec } from './blockSpec';

/** The shared Try gate, under the name the universal adapter has always exported. */
export const canRunUniversalTryTool = canRunTryTool;

/** Concise grounded telemetry brief for any MachineBlockSpec including live failure economics. */
export function buildUniversalMachineBrief<TInput extends Record<string, unknown>, TResult>(
  spec: MachineBlockSpec<TInput, TResult>,
  input: TInput,
  result: TResult,
  failures: FailureEnvelopeReport,
): string {
  const readoutLines = spec.readouts.map((r) => {
    const val = r.getValue(result);
    const range = r.safeRange ? ` [safe ${r.safeRange[0]}–${r.safeRange[1]}]` : '';
    return `- ${r.label}: ${r.format(val)}${r.unit ? ` ${r.unit}` : ''}${range}`;
  });
  const portLines = spec.ports.map((p) => {
    const reading = spec.evaluatePorts(result).find((pr) => pr.portId === p.id);
    if (!reading) return `- ${p.label} (${p.kind}, ${p.direction})`;
    return `- ${p.label} (${p.kind}, ${p.direction}): ${reading.display}`;
  });
  const inputSummary = spec.controls
    .map((c) => `${c.key}=${String(input[c.key])}${c.unit ? ` ${c.unit}` : ''}`)
    .join(', ');

  const lines: string[] = [
    `UNIT: ${spec.id} — ${spec.name} [${spec.industryTags.join(', ')}]`,
    `SUMMARY: ${spec.summary}`,
    `CONTROLS: ${inputSummary}`,
    `LIVE READOUTS:`,
    ...readoutLines,
    `TYPED PORTS:`,
    ...portLines,
    `FAILURE ENVELOPE: severity=${failures.severity}, interlockTripped=${failures.interlockTripped}, estimatedRepairUsd=${failures.totalRepairUsd}, estimatedDowntimeHrs=${failures.totalDowntimeHrs}`,
  ];

  if (failures.consequences.length > 0) {
    lines.push('ACTIVE FAULTS:');
    for (const c of failures.consequences.slice(0, 4)) {
      lines.push(
        `- [${c.severity.toUpperCase()}] ${c.title}: ${c.mechanism} Damage: ${c.damageState} Est. $${c.estimatedRepairUsd} / ${c.estimatedDowntimeHrs} h. Action: ${c.operatorAction}`,
      );
    }
  }

  if (spec.stressPresets.length > 0) {
    lines.push(
      `AVAILABLE STRESS PRESETS: ${spec.stressPresets.map((p) => `${p.id} (${p.label}: ${p.tagline})`).join('; ')}`,
    );
  }
  if (spec.gibbsDomainNotes && spec.gibbsDomainNotes.length > 0) {
    lines.push(`DOMAIN NOTES: ${spec.gibbsDomainNotes.join(' ')}`);
  }

  return lines.join('\n');
}

/** Named solver-truth figures populating the clickable Visible Math Receipt. */
export function buildUniversalReceiptSources<TInput extends Record<string, unknown>, TResult>(
  spec: MachineBlockSpec<TInput, TResult>,
  result: TResult,
  failures: FailureEnvelopeReport,
): ReceiptSource[] {
  const sources: ReceiptSource[] = [];
  for (const r of spec.readouts) {
    const val = r.getValue(result);
    if (!Number.isFinite(val)) continue;
    sources.push({
      label: `${spec.id} ${r.label}`,
      value: val,
      display: `${r.format(val)}${r.unit ? ` ${r.unit}` : ''}`,
    });
  }
  for (const pr of spec.evaluatePorts(result)) {
    if (!Number.isFinite(pr.value)) continue;
    sources.push({
      label: `${spec.id} ${pr.label}`,
      value: pr.value,
      display: pr.display,
    });
  }
  if (failures.totalRepairUsd > 0) {
    sources.push({
      label: `${spec.id} estimated repair cost`,
      value: failures.totalRepairUsd,
      display: `$${failures.totalRepairUsd.toLocaleString()}`,
    });
  }
  if (failures.totalDowntimeHrs > 0) {
    sources.push({
      label: `${spec.id} estimated downtime`,
      value: failures.totalDowntimeHrs,
      display: `${failures.totalDowntimeHrs} h`,
    });
  }
  return sources;
}

export type UniversalGibbsStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'action'; action: Record<string, unknown> }
  | GibbsGroundingEvent
  | { type: 'done'; modelUsed: string; toolsUsed: string[] }
  | { type: 'error'; message: string };

export interface UniversalToolExecutionState<TInput extends Record<string, unknown>> {
  workingInput: TInput;
  baselineInput: TInput;
  allowTryTools: boolean;
  autopsyLocked: boolean;
  /** A guided story is paused for a question: answer it, change nothing. */
  paused?: boolean;
  /** A Prove question is open: he may not work it out or change anything. */
  proving?: boolean;
}

/** The lab's guided story, whatever its readout keys are. */
type AnyLabOverview<TInput extends object, TResult> = LabOverview<TInput, TResult, string>;

export function createUniversalGibbsHandler<TInput extends Record<string, unknown>, TResult>(
  spec: MachineBlockSpec<TInput, TResult>,
  /** Gives Gibbs the shared stage tools (point at a part, play a stop) for this machine. */
  overview?: AnyLabOverview<TInput, TResult>,
  /** For a screen that cannot do all a lab can: the view settings it has, besides moving the camera and naming a part. */
  { viewOptions }: { viewOptions?: readonly string[] } = {},
) {
  const canView = (k: string) => !viewOptions || ['narration', 'cameraPreset', 'selectPartId', ...viewOptions].includes(k);
  const partIds = new Set(spec.partIds);
  const contextSchema = z.object({
    mode: z.enum(['guide', 'lab', 'autopsy', 'quiz']).default('lab'),
    workbenchTab: z.string().max(40).default('operate'),
    drawerOpen: z.boolean().default(false),
    inspectorOpen: z.boolean().default(false),
    input: spec.inputSchema,
    baselineInput: spec.inputSchema.nullable().optional(),
    viewingBaseline: z.boolean().default(false),
    shellMode: z.enum(['assembled', 'cutaway', 'glass']).default('cutaway'),
    colorMode: z.enum(COLOR_MODES_3D).default('realistic'),
    overlays: z
      .object({
        flowPath: z.boolean().default(false),
        heatPath: z.boolean().default(false),
        isolate: z.boolean().default(false),
        ghost: z.boolean().optional(),
        pidTags: z.boolean().optional(),
        explode: z.number().min(0).max(1).default(0),
      })
      .default({ flowPath: false, heatPath: false, isolate: false, explode: 0 }),
    activePresetId: z.string().max(40).default('overview'),
    selectedPartId: z.string().max(60).nullable().default(null),
    probes: GibbsProbesSchema.optional(),
    prove: GibbsProveSchema.nullish(),
    activeAutopsyId: z.string().max(60).nullable().optional(),
    autopsyDiagnosed: z.boolean().optional(),
    cinemaMode: z.boolean().optional(),
    physicsAudio: GibbsPhysicsAudioSchema.optional(),
    walkthroughPaused: z.boolean().optional(),
    walkthroughStep: WalkthroughStepSchema.optional(),
  });

  const requestSchema = z.object({
    equipment: z.literal(spec.slug),
    messages: z
      .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(6000) }))
      .min(1)
      .max(20),
    context: contextSchema,
  });

  const allowedControlKeys = new Set(spec.controls.map((c) => c.key));

  const functionDeclarations = [
    {
      name: 'focus_machine_view',
      description: viewOptions
        ? `Show-tier view tool for ${spec.id}. Move the camera to a view or to one part${viewOptions.map((o) => `, or set ${o}`).join('')}.`
        : `Show-tier view tool for ${spec.id}. Focus camera, select/ghost/isolate a part, adjust teardown explode, switch shell/color/audio overlays.`,
      parameters: {
        type: 'OBJECT',
        properties: Object.fromEntries(Object.entries({
          narration: { type: 'STRING', description: 'Short plain-English caption for the camera/view action.' },
          cameraPreset: { type: 'STRING', enum: [...spec.cameraPresets] },
          selectPartId: { type: 'STRING', enum: [...spec.partIds] },
          shellMode: { type: 'STRING', enum: ['assembled', 'cutaway', 'glass'] },
          colorMode: { type: 'STRING', enum: [...COLOR_MODES_3D] },
          explode: { type: 'NUMBER', description: 'Teardown factor between 0 and 1.' },
          ghost: { type: 'BOOLEAN' },
          isolate: { type: 'BOOLEAN' },
          pidTags: { type: 'BOOLEAN' },
          flowPath: { type: 'BOOLEAN' },
          heatPath: { type: 'BOOLEAN' },
          physicsAudioEnabled: { type: 'BOOLEAN' },
          cinemaMode: { type: 'BOOLEAN' },
          mode: { type: 'STRING', enum: ['guide', 'lab', 'autopsy', 'quiz'], description: MODE_IDS_FOR_GIBBS },
        }).filter(([k]) => canView(k))),
        required: ['narration'],
      },
    },
    {
      name: 'set_machine_controls',
      description: `Try-tier tool: change one or more operating controls on ${spec.id} only when the user explicitly asked to adjust controls.`,
      parameters: {
        type: 'OBJECT',
        properties: {
          narration: { type: 'STRING' },
          patch: {
            type: 'OBJECT',
            description: `Object containing keys from: ${spec.controls.map((c) => c.key).join(', ')}.`,
          },
        },
        required: ['narration', 'patch'],
      },
    },
    {
      name: 'run_stress_test',
      description: `Try-tier tool: apply a safe Break-It stress preset or restore baseline on ${spec.id}. Allowed presetId values: baseline, ${spec.stressPresets.map((p) => p.id).join(', ')}.`,
      parameters: {
        type: 'OBJECT',
        properties: {
          narration: { type: 'STRING' },
          presetId: {
            type: 'STRING',
            enum: ['baseline', ...spec.stressPresets.map((p) => p.id)],
          },
        },
        required: ['narration', 'presetId'],
      },
    },
    ...(overview ? labStageDeclarations(overview) : []),
  ];

  function executeTool(
    name: string,
    args: Record<string, unknown>,
    state: UniversalToolExecutionState<TInput>,
    emit: (ev: UniversalGibbsStreamEvent) => void,
  ): Record<string, unknown> {
    const paused = Boolean(state.paused);
    const refused = refuseLabTool(name, args, { allowTry: state.allowTryTools, paused, proving: state.proving });
    if (refused) return refused;
    if (paused && args.mode !== undefined) {
      return { refused: true, reason: 'A walkthrough is paused. Leaving this mode would end it; answer the question instead.' };
    }
    if (overview) {
      const shown = runLabStageTool(overview, partIds, spec.solve(state.workingInput), name, args, (action) =>
        emit({ type: 'action', action: { ...action } }),
      );
      if (shown) return shown;
    }

    if (name === 'focus_machine_view') {
      const action: Record<string, unknown> = {
        kind: 'machine_view',
        equipment: spec.slug,
        narration: typeof args.narration === 'string' ? args.narration : `Focusing ${spec.id}.`,
      };
      if (typeof args.cameraPreset === 'string' && spec.cameraPresets.includes(args.cameraPreset)) {
        action.cameraPreset = args.cameraPreset;
      }
      if (typeof args.selectPartId === 'string' && spec.partIds.includes(args.selectPartId)) {
        action.selectPartId = args.selectPartId;
      }
      for (const k of ['shellMode', 'colorMode', 'explode', 'ghost', 'isolate', 'pidTags', 'flowPath', 'heatPath', 'physicsAudioEnabled', 'cinemaMode', 'mode'] as const) {
        if (args[k] !== undefined && canView(k)) action[k] = args[k];
      }
      emit({ type: 'action', action });
      return { ok: true, applied: action };
    }

    if (name === 'set_machine_controls' || name === 'run_stress_test') {
      const prevInput = state.workingInput;
      let nextCandidate: Record<string, unknown>;
      let summaryText: string;

      if (name === 'run_stress_test') {
        const presetId = typeof args.presetId === 'string' ? args.presetId : 'baseline';
        if (presetId === 'baseline') {
          nextCandidate = { ...state.baselineInput };
          summaryText = `Restored ${spec.id} to safe baseline`;
        } else {
          const preset = spec.stressPresets.find((p) => p.id === presetId);
          if (!preset) {
            return { error: `Unknown stress preset "${presetId}".` };
          }
          nextCandidate = { ...state.baselineInput, ...preset.patch };
          summaryText = `Stress test: ${preset.label}`;
        }
      } else {
        const rawPatch =
          args.patch && typeof args.patch === 'object' && !Array.isArray(args.patch)
            ? (args.patch as Record<string, unknown>)
            : {};
        nextCandidate = { ...state.workingInput };
        for (const [k, v] of Object.entries(rawPatch)) {
          if (allowedControlKeys.has(k)) {
            nextCandidate[k] = v;
          }
        }
        summaryText = `Updated ${spec.id} controls`;
      }

      const parsed = spec.inputSchema.safeParse(nextCandidate);
      if (!parsed.success) {
        return {
          error: 'Requested control values are outside the solver envelope.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        };
      }

      state.workingInput = parsed.data;
      const result = spec.solve(parsed.data);
      const failures = spec.evaluateFailures(result);
      const readouts: Record<string, string> = {};
      for (const r of spec.readouts) {
        readouts[r.id] = `${r.format(r.getValue(result))}${r.unit ? ` ${r.unit}` : ''}`;
      }

      emit({
        type: 'action',
        action: {
          kind: 'update_machine_controls',
          equipment: spec.slug,
          narration: typeof args.narration === 'string' ? args.narration : summaryText,
          nextInput: parsed.data,
          prevInput,
          summaryText,
        },
      });

      return {
        ok: true,
        summaryText,
        readouts,
        failures: {
          severity: failures.severity,
          interlockTripped: failures.interlockTripped,
          totalRepairUsd: failures.totalRepairUsd,
          totalDowntimeHrs: failures.totalDowntimeHrs,
          summary: failures.summary,
          activeFaults: failures.consequences.map((c) => ({
            code: c.code,
            severity: c.severity,
            title: c.title,
            mechanism: c.mechanism,
          })),
        },
      };
    }

    return { error: `Unknown tool "${name}".` };
  }

  type Context = z.infer<typeof contextSchema>;
  type Messages = z.infer<typeof requestSchema>['messages'];

  const isPaused = (context: Context) => Boolean(context.walkthroughStep || context.walkthroughPaused);

  function startState(context: Context, messages: Messages): UniversalToolExecutionState<TInput> {
    const paused = isPaused(context);
    return {
      workingInput: context.input,
      baselineInput: context.baselineInput ?? spec.baselineInput,
      allowTryTools: canRunUniversalTryTool(messages, paused),
      autopsyLocked: context.mode === 'autopsy' && !context.autopsyDiagnosed,
      paused,
      proving: Boolean(context.prove?.open),
    };
  }

  function buildSystemPrompt(rawContext: z.input<typeof contextSchema>, messages: Messages, extras: GibbsExtras = {}): string {
    const context = contextSchema.parse(rawContext);
    const state = startState(context, messages);
    const initialResult = spec.solve(state.workingInput);
    const initialFailures = spec.evaluateFailures(initialResult);
    const envPrompt = formatGibbsEnvironmentPrompt({
      mode: context.mode,
      workbenchTab: context.workbenchTab,
      drawerOpen: context.drawerOpen,
      inspectorOpen: context.inspectorOpen,
      cinemaMode: context.cinemaMode,
      viewingBaseline: context.viewingBaseline,
      hasBaseline: Boolean(context.baselineInput),
      shellMode: context.shellMode,
      colorMode: context.colorMode,
      activePresetId: context.activePresetId,
      selectedPartId: context.selectedPartId,
      overlays: context.overlays,
      physicsAudio: context.physicsAudio,
    });

    const autopsyGuard = state.autopsyLocked
      ? `\nAUTOPSY GUARD: The operator has NOT diagnosed the active fault yet. Never reveal the fault root cause, hidden parameter, or exact fix — guide them to inspect clues, gauges, and 3D parts.`
      : '';

    const basePrompt = [
      `You are Gibbs, a grounded industrial engineering tutor for ProcessX operating on ${spec.id} (${spec.name}).`,
      `Quote ONLY numbers present in the live telemetry, tool outputs, or user messages.`,
      `When a fault or stress mode is active, explain the physical mechanism and the repair cost / downtime impact clearly and concisely.`,
      envPrompt,
      buildUniversalMachineBrief(spec, state.workingInput, initialResult, initialFailures),
      autopsyGuard,
    ]
      .filter(Boolean)
      .join('\n\n');

    return composeGibbsSystemPrompt(
      `${basePrompt}\n\n${labGibbsRules(context.walkthroughStep)}`,
      extras.learner ?? null,
      context.probes,
      extras.talking,
      context.prove,
    );
  }

  async function run(
    req: z.infer<typeof requestSchema>,
    emit: (ev: UniversalGibbsStreamEvent) => void,
    signal: AbortSignal,
    extras: GibbsExtras = {},
  ): Promise<void> {
    const { context, messages } = req;
    const state = startState(context, messages);
    const systemPrompt = buildSystemPrompt(context, messages, extras);
    const contents: GeminiContent[] = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const turn = await runGibbsTurn({
      apiKey: (process.env.GOOGLE_API_KEY ?? '').trim(),
      models: selectGibbsModels(),
      systemPrompt,
      contents,
      functionDeclarations,
      executeTool: (name, args) => executeTool(name, args, state, emit),
      statusForTool: labStatusLabel,
      onStatus: (text) => emit({ type: 'status', text }),
      groundingText: messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .join('\n'),
      getReceiptSources: () => {
        const latestResult = spec.solve(state.workingInput);
        const latestFailures = spec.evaluateFailures(latestResult);
        return buildUniversalReceiptSources(spec, latestResult, latestFailures);
      },
      signal,
    });

    if ('error' in turn) {
      emit({ type: 'error', message: turn.error });
      return;
    }

    emitTextProgressively(turn.text, (piece) => emit({ type: 'delta', text: piece }));
    emit(groundingEvent(turn));
    emit({ type: 'done', modelUsed: turn.modelUsed, toolsUsed: turn.toolsUsed });
  }

  return {
    label: spec.id,
    schema: requestSchema,
    functionDeclarations,
    executeTool,
    buildSystemPrompt,
    run,
  };
}
