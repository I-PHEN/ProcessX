/**
 * What every lab's Gibbs shares: the Show / Try / Teach tiers enforced in code, two stage tools
 * (point at a part with live readouts, play one overview stop), the paused-walkthrough rule and the
 * status line. Each lab keeps its own solver tools; this wraps them.
 */
import { z } from 'zod';
import { MAX_STAGE_LABELS } from '@/lib/arena/directorTypes';
import type { LabOverview } from '@/lib/arena/labOverview';
import { formatReadout } from '@/lib/arena/stageReadouts';

/** Set while a guided story is paused for a question. */
export const WalkthroughStepSchema = z.object({
  title: z.string().max(80),
  index: z.number().int().min(1).max(20),
  total: z.number().int().min(1).max(20),
  narration: z.string().max(400),
});
export type WalkthroughStep = z.infer<typeof WalkthroughStepSchema>;

export type LabStageAction =
  | {
      kind: 'lab_stage';
      narration: string;
      partId: string;
      labels: Array<{ at: string; readout: string }>;
      /** Several parts at once, each with its name beside it: they asked to see more than one. */
      named?: Array<{ partId: string; name: string }>;
    }
  | { kind: 'play_overview_stop'; narration: string; stopId: string };

/** Tools that always change the machine. */
const TRY_TOOLS = new Set([
  'updateReactorInputs',
  'toggleDynamicSimulation',
  'updateOperatingSliders',
  'updateHxSliders',
  'update_pump_controls',
  'update_flash_controls',
  'set_machine_controls',
  'run_stress_test',
]);
/** Tools that would throw away a paused story. */
const STORY_BREAKING_TOOLS = new Set(['runChoreographedDemo', 'navigateMode', 'navigateLabMode', 'play_overview_stop']);

/** Look-only tools: what they return adds nothing to say, so his answer can come with them. */
export const SHOW_TOOLS: ReadonlySet<string> = new Set([
  'point_and_pin',
  'focusSubComponent',
  'setViewportMode',
  'controlViewportAndEquipment',
  'set_pump_view',
  'set_flash_view',
  'focus_plant_unit',
  'focus_machine_view',
]);
/** These look around, but with a mode they walk the student out of the story. */
const VIEW_TOOLS_WITH_MODE = new Set(['set_pump_view', 'set_flash_view', 'focus_machine_view']);

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

function changesMachine(name: string, args: Record<string, unknown>): boolean {
  if (TRY_TOOLS.has(name)) return true;
  if (args.resetToBaseline === true) return true;
  if (name === 'runChoreographedDemo' && Array.isArray(args.beats)) {
    return args.beats.some((b) => Object.keys(record(record(b).inputPatch)).length > 0);
  }
  return false;
}

/** Tools that would work out, or play, the answer to an open call. */
const TELLING_TOOLS = new Set(['runWhatIfSimulation', 'runChoreographedDemo', 'play_overview_stop']);

/** Null when the call may go ahead; otherwise what to tell the model instead of running it. */
export function refuseLabTool(
  name: string,
  args: Record<string, unknown>,
  gate: { allowTry: boolean; paused: boolean; proving?: boolean },
): Record<string, unknown> | null {
  if (gate.proving && (changesMachine(name, args) || TELLING_TOOLS.has(name))) {
    return { refused: true, reason: 'They are answering a Prove question on their own. Give no answer and change nothing; ask one question that helps them think.' };
  }
  const leavesStory = STORY_BREAKING_TOOLS.has(name) || (VIEW_TOOLS_WITH_MODE.has(name) && typeof args.mode === 'string');
  if (gate.paused && (changesMachine(name, args) || leavesStory)) {
    return { refused: true, reason: 'A walkthrough is paused. Answer the question; the story resumes when the student taps Resume.' };
  }
  if (!gate.allowTry && changesMachine(name, args)) {
    return { refused: true, reason: 'ask_first: the student has not asked for a change. Say what would happen, then offer: "Want me to try it?"' };
  }
  return null;
}

type AnyOverview = Pick<LabOverview<object, never, string>, 'tag' | 'story'> & { readouts: Record<string, { label: string }> };

export function labStageDeclarations(ov: AnyOverview): Array<Record<string, unknown>> {
  return [
    {
      name: 'point_and_pin',
      description: `Show: glow one part of ${ov.tag}, fade the rest, and pin up to ${MAX_STAGE_LABELS} live readouts on it. Free to use while explaining.`,
      parameters: {
        type: 'OBJECT',
        properties: {
          narration: { type: 'STRING' },
          partId: { type: 'STRING', description: 'A part id of this machine' },
          readouts: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: Object.entries(ov.readouts).map(([k, d]) => `${k} (${d.label})`).join(', '),
          },
        },
        required: ['partId'],
      },
    },
    {
      name: 'play_overview_stop',
      description: `Teach: play one recorded stop of "${ov.story.title}" when the student wants that idea shown.`,
      parameters: {
        type: 'OBJECT',
        properties: {
          narration: { type: 'STRING' },
          stopId: { type: 'STRING', description: ov.story.beats.map((b) => `${b.id} (${b.title})`).join(', ') },
        },
        required: ['stopId'],
      },
    },
  ];
}

/** Runs the two shared tools. Null means the call belongs to the lab's own executor. */
export function runLabStageTool<TInput extends object, TResult, K extends string>(
  ov: LabOverview<TInput, TResult, K>,
  partIds: ReadonlySet<string>,
  result: TResult,
  name: string,
  args: Record<string, unknown>,
  emit: (action: LabStageAction) => void,
): Record<string, unknown> | null {
  const narration = typeof args.narration === 'string' ? args.narration.trim() : '';
  if (name === 'point_and_pin') {
    const partId = String(args.partId ?? '');
    if (!partIds.has(partId)) return { error: `Unknown part "${partId}"`, parts: [...partIds] };
    const asked = Array.isArray(args.readouts) ? args.readouts.map(String) : [];
    const keys = asked.filter((k): k is K => Object.hasOwn(ov.readouts, k)).slice(0, MAX_STAGE_LABELS);
    emit({ kind: 'lab_stage', narration, partId, labels: keys.map((readout) => ({ at: partId, readout })) });
    return { shown: partId, readouts: keys.map((k) => formatReadout(ov.readouts, k, result)) };
  }
  if (name === 'play_overview_stop') {
    const stopId = String(args.stopId ?? '');
    if (!ov.story.beats.some((b) => b.id === stopId)) {
      return { error: `Unknown stop "${stopId}"`, stops: ov.story.beats.map((b) => b.id) };
    }
    emit({ kind: 'play_overview_stop', narration, stopId });
    return { playing: stopId };
  }
  return null;
}

/** Added after a lab's own prompt, so it settles any older "act at once" wording. */
export function labGibbsRules(step?: WalkthroughStep | null, hasStageTools = true): string {
  const tiers = `## HOW YOU ACT (these rules win over anything above)
- You are a calm senior plant engineer. Speak in 2 to 4 plain sentences; go longer only when asked. Say why first, then the number.
- Say what a number means ("the reactor runs at 75 °C"), never raw variable names. Always write numbers in digits with their unit; never spell one out. Pressure is in "bar", never "barg" or "bar g".
- Call each machine by its name ("the reactor", "the column", "the heat exchanger", "the pump", "the flash drum", "the decanter", "the boiler", "the compressor", "the turbine", "the generator", "the cooling tower"), never by its tag, unless the student uses the tag first.
- Show is free while you talk: move the camera, take the machine apart, ghost the rest around a part${hasStageTools ? ', use \`point_and_pin\`' : ''}. When you only show something, write your whole answer in the same reply as that tool call.
- Try means changing a control. Do it only when the student asks for a change or says yes to your offer. For "what if", say what would happen, then offer to try it.
- Teach: ask one check question${hasStageTools ? ', or use \`play_overview_stop\`' : ''}.
- End with one short question or one offer, never both. If the model does not cover something, say so.`;
  if (!step) return tiers;
  return `${tiers}

## WALKTHROUGH PAUSED
The student paused at step ${step.index} of ${step.total}, "${step.title}", to ask you something. You had just said: "${step.narration}"
Answer in at most three short sentences about what they are looking at, then stop. Change nothing, and do not end with a question or an offer: the app itself then asks whether to go back to the story.`;
}

/** A short natural line for the chat while a tool runs. Null shows nothing. */
export function labStatusLabel(name: string, args: Record<string, unknown>): string | null {
  if (name === 'point_and_pin' || name === 'focusSubComponent') return 'Pointing at the part…';
  if (name === 'play_overview_stop' || name === 'runChoreographedDemo') return 'Setting up the walkthrough…';
  if (changesMachine(name, args)) return 'Making the change…';
  if (/lookup/i.test(name)) return 'Checking my notes…';
  if (/whatif|compare/i.test(name)) return 'Working it out…';
  if (/question|quiz/i.test(name)) return 'Preparing a quick check…';
  if (/view/i.test(name)) return 'Moving the view…';
  return null;
}
