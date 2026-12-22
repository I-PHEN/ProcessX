/**
 * UniversalGibbsAdapter: generates a grounded, tool-calling Gibbs handler directly
 * from any MachineBlockSpec with Show/Try/Teach gates, Visible Math Receipt sources,
 * Autopsy anti-spoiler guards, and Failure Envelope / Stress Mode awareness.
 *
 * Strictly pure TypeScript (no React, R3F, or DOM imports).
 */

import { z } from 'zod';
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
import { composeGibbsSystemPrompt, GibbsProbesSchema } from '@/lib/gibbs/learner';
import { COLOR_MODES_3D } from '@/lib/three/types';
import type { FailureEnvelopeReport, MachineBlockSpec } from './blockSpec';

const EXPLICIT_TRY_RE =
  /\b(set|change|adjust|turn|raise|lower|increase|decrease|cut|drop|push|ramp|open|close|shut|trip|break|stress|test|simulate|run|restore|reset|apply|load|trigger|kill|plug|foul|starve|deadhead|cavitate|flood|boil|stall|put)\b/i;
const ACCEPT_OFFER_RE = /^(yes|yeah|yep|sure|okay|ok|please|go ahead|do it|try it|show me)\b/i;
const QUESTION_ONLY_RE = /^(what if|tell me|explain|why|how does|describe|show me where|point to)\b/i;

/**
 * Code-enforced Try-tier gate matching the plant Gibbs behavior:
 * Gibbs may only mutate machine inputs when the user explicitly requests a change/stress
 * test or accepts a prior Gibbs offer (and never while a guided walkthrough is paused).
 */
export function canRunUniversalTryTool(
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
  walkthroughPaused = false,
): boolean {
  if (walkthroughPaused) return false;
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) return false;
  const text = lastUser.content.trim();
  if (!text) return false;

  const prevAssistant = [...messages]
    .slice(0, messages.lastIndexOf(lastUser))
    .reverse()
    .find((m) => m.role === 'assistant');
  if (ACCEPT_OFFER_RE.test(text) && prevAssistant && /\?\s*$/.test(prevAssistant.content.trim())) {
    return true;
  }

  if (QUESTION_ONLY_RE.test(text)) return false;
  return EXPLICIT_TRY_RE.test(text);
}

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
}

export function createUniversalGibbsHandler<TInput extends Record<string, unknown>, TResult>(
  spec: MachineBlockSpec<TInput, TResult>,
) {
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
    activeAutopsyId: z.string().max(60).nullable().optional(),
    autopsyDiagnosed: z.boolean().optional(),
    cinemaMode: z.boolean().optional(),
    physicsAudio: GibbsPhysicsAudioSchema.optional(),
    walkthroughPaused: z.boolean().optional(),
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
      description: `Show-tier view tool for ${spec.id}. Focus camera, select/ghost/isolate a part, adjust teardown explode, switch shell/color/audio overlays.`,
      parameters: {
        type: 'OBJECT',
        properties: {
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
          mode: { type: 'STRING', enum: ['guide', 'lab', 'autopsy', 'quiz'] },
        },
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
  ];

  function executeTool(
    name: string,
    args: Record<string, unknown>,
    state: UniversalToolExecutionState<TInput>,
    emit: (ev: UniversalGibbsStreamEvent) => void,
  ): Record<string, unknown> {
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
        if (args[k] !== undefined) action[k] = args[k];
      }
      emit({ type: 'action', action });
      return { ok: true, applied: action };
    }

    if (name === 'set_machine_controls' || name === 'run_stress_test') {
      if (!state.allowTryTools) {
        return {
          refused: true,
          reason:
            'The user did not explicitly ask to change controls yet. Explain what would happen and offer to try it.',
        };
      }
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

  async function run(
    req: z.infer<typeof requestSchema>,
    emit: (ev: UniversalGibbsStreamEvent) => void,
    signal: AbortSignal,
    extras: GibbsExtras = {},
  ): Promise<void> {
    const { context, messages } = req;
    const state: UniversalToolExecutionState<TInput> = {
      workingInput: context.input,
      baselineInput: context.baselineInput ?? spec.baselineInput,
      allowTryTools: canRunUniversalTryTool(messages, Boolean(context.walkthroughPaused)),
      autopsyLocked: context.mode === 'autopsy' && !context.autopsyDiagnosed,
    };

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

    const systemPrompt = composeGibbsSystemPrompt(basePrompt, extras.learner ?? null, context.probes);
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
    run,
  };
}
